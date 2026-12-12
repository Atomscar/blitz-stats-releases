// diagnostics.js — постоянная самодиагностика + автоотчёты Blitz Stats (2.2.6).
// Чистый модуль без Electron: зависимости (fetch, fs, состояние) приходят
// инжектом, поэтому его можно тестировать в обычном node (см.
// tools/diagnostics.test.cjs). В main.js живёт только тонкая обвязка:
// таймеры, IPC, очередь на диске, глобальные перехватчики ошибок.
//
// Что НЕ должно попасть в отчёт никогда: сырые ключи Wargaming / ИИ /
// лицензии, сырые серийники и HWID (только SHA-256-хэши), email, имена
// пользователей ОС в путях, токены. Чистка — scrubText() ниже, те же
// правила, что redactSecrets в main.js, плюс UUID и ключи лицензии.

const crypto = require('node:crypto');
const AtomicWrite = require('./atomic-write.js');
const Pr228 = require('./pr228.js'); // ПР 2.2.8: health приёмника, снимки, ожидание игры // 2.2.7 (пакет 5а): очередь отчётов пишется атомарно

const ERROR_REPORT_URL_PLACEHOLDER = '__ERROR_REPORT_URL__';
const MAX_QUEUE = 20; // максимум отчётов в локальной очереди
const MAX_REPORT_BYTES = 64 * 1024; // Worker отклоняет тело больше 64 КиБ
const MAX_MASTERY_DIAG_BYTES = 8 * 1024; // диагностика знаков — не больше 8 КиБ
const MAX_LOG_TAIL_LINES = 50;
// 2.2.7 (пакет 6б, находка 03:26): дедупликация error-отчётов.
// Повторяющаяся ошибка (рендер раз в 5 с, rejection в цикле) раньше
// слала отчёт на каждое событие и сжигала дневной лимит приёмника за
// минуты — настоящий краш потом получал 429. Теперь: первый отчёт по
// отпечатку уходит сразу, повторы в течение часа только считаются
// (счётчик уезжает в следующем отчёте), глобальный кап — 10 error-
// отчётов в час, фатальная (новая) ошибка кап и окно обходит.
const ERROR_DEDUP_WINDOW_MS = 60 * 60 * 1000;
const ERROR_REPORT_MAX_PER_HOUR = 10;
const ERROR_DEDUP_MAX_ENTRIES = 200;
// error.log: одинаковая строка — не чаще раза в минуту, с пометкой ×N.
const ERROR_LOG_REPEAT_MS = 60 * 1000;
// Flush очереди после неудачи: backoff 1→2→4→8→15 мин, а не попытка
// на каждое новое событие (раньше каждая ошибка ретраила все 20).
const FLUSH_BACKOFF_BASE_MS = 60 * 1000;
const FLUSH_BACKOFF_MAX_MS = 15 * 60 * 1000;

const CHECK_STATUSES = ['ok', 'warn', 'fail', 'skip'];

// Порядок проверок — он же порядок строк на экране «Диагностика».
const CHECK_DEFS = [
  { id: 'wg-api', title: 'Сервер статистики и ключ' },
  { id: 'internet', title: 'Интернет и приёмник отчётов' },
  { id: 'snapshots', title: 'Снимки статистики' },
  { id: 'cache', title: 'Локальный кэш' },
  { id: 'update-channel', title: 'Канал обновлений' },
  { id: 'licence', title: 'Лицензия и пробный период' },
  { id: 'offline-assets', title: 'Офлайн-файлы' },
  { id: 'integrity', title: 'Целостность файлов' },
  { id: 'widget', title: 'Виджет' },
  { id: 'ui', title: 'Кнопки и вкладки' },
  { id: 'layout', title: 'Раскладка интерфейса' },
  { id: 'data', title: 'Правильность цифр' },
  { id: 'anomalies', title: 'Аномалии в статистике' },
  { id: 'wg-fields', title: 'Поля ответов игрового API' },
  // ПJ-ЗДОР230: словарь диагностики и лестницы самовосстановления один —
  // ai/store реально эмитит диагностика, ветки aiDead/storeBroken живы.
  { id: 'ai', title: 'ИИ-анализ' },
  { id: 'store', title: 'Файл настроек и данных' },
];

// ---------- Чистка секретов ----------
// Те же правила, что redactSecrets в main.js, плюс:
//   - UUID (сырые machine id / SMBIOS UUID) — скрыты;
//   - ключи лицензии XXXX-XXXX-XXXX-XXXX и BS-… — скрыты;
//   - буквальные значения живых секретов из liveSecrets — скрыты.
// Имя секрета — подстрокой (паттерн Sentry): auth/token/secret/password/
// cookie/session/jwt/credential/api-key в любом составном имени, включая
// JSON-форму "имя": "значение" и заголовки x-*-api-key.
const SECRET_NAME_SRC =
  '[A-Za-z0-9_-]*(?:api[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password|passwd|cookie|session|jwt|credential|private[-_]?key)[A-Za-z0-9_-]*' +
  '|application_id|apiKey|aiKey|geminiKey|licenseKey|analyticsKey|discordClientId';
const SECRET_VALUE_RE = new RegExp(
  '["\']?(' +
    SECRET_NAME_SRC +
    ')["\']?\\s*[:=]\\s*(?!\\[скрыто)("[^"]*"|\'[^\']*\'|[^\\s"\',;&]+)',
  'gi',
);
const SECRET_ENCODED_RE = /(token|secret|password|api[-_]?key|access[-_]?token)%3D[^\s&]+/gi;
const HEADER_SECRET_RE = /\b(cookie|authorization|set-cookie)\s*[:=]\s*[^\r\n]+/gi;
const HEX32_RE = /[0-9a-f]{32}/gi;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const BEARER_RE = /(Bearer\s+)[^\s]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LICENSE_KEY_RE = /\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g;
const BS_KEY_RE = /\bBS-[A-Za-z0-9-]{8,}\b/g;
// Голые ключи без подписи (класс форматов gitleaks, свой код): старый/
// ротированный ключ, токен из стектрейса, webhook с токеном в пути.
const BARE_SECRET_RES = [
  /AIza[0-9A-Za-z_-]{30,}/g,
  /\bsk-(?:or-v1-)?[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /\bghp_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g,
  /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, // MAC — класс сырых серийников
];
// Имя пользователя — весь сегмент пути, включая пробелы внутри.
const WIN_USER_RE = /([\\/]Users[\\/])[^\\/\r\n"']+/g;
const HOME_USER_RE = /(\/home\/)[^/\r\n"':]+/g;
const SECRET_KEY_NAME_RE = new RegExp('^(?:' + SECRET_NAME_SRC + ')$', 'i');
// ПСЕКР230: голые key/auth в query и serial/machineId/hwid в объектах.
const BARE_QUERY_SECRET_RE = /([?&](?:key|auth|api[-_]?key|access[-_]?token)=)[^&\s"']+/gi;
const BARE_NAME_SECRET_RE = /\b(key|auth)\s*[:=]\s*(?!\[скрыто)("[^"]*"|'[^']*'|[^\s"',;&]+)/gi;
const DEVICE_KEY_NAME_RE =
  /^(?:serial|serialNum|serialNumber|machineId|machine_id|hwid|hwidHash|uuid|boardSerial|diskSerial)$/i;

function scrubText(text, liveSecrets) {
  let out = String(text == null ? '' : text);
  try {
    const live = Array.isArray(liveSecrets) ? liveSecrets : [];
    for (const v of live) {
      const sec = String(v || '');
      if (sec && sec.length >= 8) {
        out = out.split(sec).join('[скрыто: ключ]');
        // Percent-encoded форма того же секрета в URL/логе.
        try {
          const enc = encodeURIComponent(sec);
          if (enc !== sec) out = out.split(enc).join('[скрыто: ключ]');
        } catch (_e) {
          /* не критично */
        }
      }
    }
  } catch (_e) {
    /* чистка не должна ронять запись */
  }
  out = out.replace(HEADER_SECRET_RE, '$1: [скрыто]');
  out = out.replace(BARE_QUERY_SECRET_RE, '$1[скрыто]');
  out = out.replace(SECRET_VALUE_RE, '$1=[скрыто]');
  out = out.replace(BARE_NAME_SECRET_RE, '$1=[скрыто]');
  out = out.replace(SECRET_ENCODED_RE, '$1%3D[скрыто]');
  out = out.replace(BEARER_RE, '$1[скрыто]');
  out = out.replace(/(Basic\s+)[A-Za-z0-9+/=]+/g, '$1[скрыто]');
  for (const re of BARE_SECRET_RES) out = out.replace(re, '[скрыто: ключ]');
  out = out.replace(LICENSE_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(BS_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(UUID_RE, '[скрыто: id устройства]');
  out = out.replace(HEX32_RE, '[скрыто: похож на ключ]');
  out = out.replace(EMAIL_RE, '[скрыто: email]');
  out = out.replace(WIN_USER_RE, '$1[пользователь]');
  out = out.replace(HOME_USER_RE, '$1[пользователь]');
  return out;
}

// Структурная чистка объекта (masteryDiag и т.п.): секретные ключи
// вырезаются по имени на любой глубине, строки — scrubText. Regex по
// JSON-строке вложенный access_token не ловил.
function scrubObject(value, liveSecrets, depth) {
  const d = depth || 0;
  if (d > 8) return '[скрыто: глубина]';
  if (typeof value === 'string') return scrubText(value, liveSecrets);
  if (Array.isArray(value))
    return value.slice(0, 200).map((v) => scrubObject(v, liveSecrets, d + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      // ПСЕКР230: секрет в самом имени ключа тоже скрывается.
      const keyIsSecret =
        SECRET_KEY_NAME_RE.test(k) ||
        DEVICE_KEY_NAME_RE.test(k) ||
        /(?:secret|token|password|passwd|credential)/i.test(k) ||
        scrubText(k, liveSecrets) !== k;
      const keyNameIsValue =
        scrubText(k, liveSecrets) !== k ||
        (/^[A-Za-z0-9_-]{12,}$/.test(k) && /\d/.test(k) && /(?:secret|token|password)/i.test(k));
      const safeKey = keyNameIsValue ? '[скрыто]' : k;
      out[safeKey] = keyIsSecret ? '[скрыто]' : scrubObject(v, liveSecrets, d + 1);
    }
    return out;
  }
  return value;
}

function sha256Hex(str) {
  return crypto
    .createHash('sha256')
    .update(String(str == null ? '' : str), 'utf8')
    .digest('hex');
}

// ---------- Отпечаток ошибки (пакет 6б) ----------
// Стабильная сигнатура для дедупликации: тип + нормализованное
// сообщение + верхний фрейм стека. Нормализация убирает то, что
// меняется от повтора к повтору, но не меняет суть бага: числа
// (счётчики, id, время), содержимое кавычек (имена/значения), секреты
// (scrubText — заодно отпечаток не зависит от значения ключа), пути
// пользователя и номера строк (сдвиг кода при обновлении не плодит
// «новую» ошибку). Отпечаток живёт только локально: в отчёт он НЕ
// кладётся — приёмник отклоняет неизвестные поля (строгая схема).
function normalizeErrorMessage(message, liveSecrets) {
  // Вход режется до чистки: шторм не должен гонять scrub по мегабайтам.
  let out = scrubText(String(message == null ? '' : message).slice(0, 4000), liveSecrets);
  // Суффикс счётчика повторов из buildReport — не часть сути ошибки:
  // иначе очередь не узнала бы дубль отчёта со счётчиком.
  // ПА 2.2.8: суффикс сигнатуры/класса из buildReport — не часть сути
  // ошибки, иначе отпечаток зависел бы от версии и экрана. Он последний
  // в message, поэтому снимается первым, счётчик повторов — вторым.
  out = out.replace(/\s*\[сигнатура: [0-9a-f]{16}; класс: [a-z]+\]\s*$/, '');
  out = out.replace(/\s*\[повторов подавлено: \d+\]\s*$/, '');
  // Разные маски секретов ([скрыто: ключ] / [скрыто]) — одна форма,
  // иначе отпечаток зависел бы от того, был ли секрет в liveSecrets.
  out = out
    .replace(/\[скрыто[^\]]*\]/g, '[скрыто]')
    // scrubText на application_id=<живой ключ> даёт «[скрыто] ключ]»:
    // хвост маски тоже не часть сути ошибки.
    .replace(/\[скрыто\](\s+[a-zа-я]+)+\]/gi, '[скрыто]');
  out = out.toLowerCase();
  out = out
    .replace(/'[^']*'/g, "'?'")
    .replace(/"[^"]*"/g, '"?"')
    .replace(/«[^»]*»/g, '«?»')
    .replace(/`[^`]*`/g, '`?`');
  out = out.replace(/\b\d+(?:[.,]\d+)?\b/g, '#');
  out = out.replace(/\s+/g, ' ').trim();
  return out.slice(0, 300);
}

function topStackFrame(stack, liveSecrets) {
  const lines = String(stack == null ? '' : stack).split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.indexOf('at ') !== 0) continue;
    const clean = scrubText(line, liveSecrets);
    // «at fnName (path/file.js:12:34)» / «at path/file.js:12:34».
    const m = clean.match(/^at\s+(?:([^\s(]+)\s+\()?(.+?)\)?$/);
    if (!m) continue;
    const fn = (m[1] || '').replace(/\d+/g, '#');
    let where = m[2] || '';
    where = where.replace(/:\d+(?::\d+)?$/, ''); // строка:колонка — вон
    const base = where.split(/[\\/]/).filter(Boolean).pop() || '';
    return (fn + ' ' + base.replace(/\d+/g, '#')).trim().slice(0, 160);
  }
  return '';
}

function errorFingerprint(err, liveSecrets) {
  const e = err || {};
  const name = String(e.name || 'Error').slice(0, 120);
  const message = normalizeErrorMessage(e.message || String(err || ''), liveSecrets);
  const frame = topStackFrame(e.stack || '', liveSecrets);
  return sha256Hex(name + '|' + message + '|' + frame);
}

// Худший статус набора проверок: fail > warn > ok; skip не считается.
function worstStatus(checks) {
  const list = Array.isArray(checks) ? checks : [];
  if (list.some((c) => c && c.status === 'fail')) return 'fail';
  if (list.some((c) => c && c.status === 'warn')) return 'warn';
  // ПОЧЕР230: неизвестный/битый статус рядом с ok — не ok.
  if (list.some((c) => !c || !isValidStatus(c.status))) return 'unknown';
  if (list.some((c) => c && c.status === 'ok')) return 'ok';
  return 'unknown';
}

function isValidStatus(s) {
  return CHECK_STATUSES.includes(s);
}

// ---------- Проверки ----------
// deps:
//   now() -> Date
//   fetchText(url, timeoutMs) -> Promise<{ok, status, text, error}>
//     (не бросает исключений наружу: HTTP-ответ — status>0; таймаут —
//     {ok:false,status:0,error:'timeout'}; сеть недоступна —
//     {ok:false,status:0,error:'network'}; D3: причина не глотается)
//   hasApiKey: boolean, checkApiKey() -> Promise<{ok, kind, message}>
//   lastRefresh: {ok:boolean, at:string} | null
//   accountId: number | null, snapshotBaseUrl: string
//   cacheStat() -> {exists:boolean, mtimeMs:number|null}
//   updateBaseUrl: string
//   licenseState() -> {activated:boolean, trialExpired:boolean, trialDaysLeft:number}
//   offlineFiles: [{path:string, label:string}], existsSync(path) -> boolean
//   widgetState() -> {enabled:boolean, alive:boolean} | null
//   uiSelfCheck() -> Promise<object|null>
//   layoutProbe() -> Promise<{status, counts, issues}|null> (2.2.7)
//   dataValidation() -> {ok, violations, hasData} (2.2.7)
//   anomalyDetection() -> {ok, anomalies, points} (2.2.7)
// Причина неудачного fetchText человеческим текстом (D3): HTTP-статус
// против таймаута против сети. Текст детерминирован (без времени и
// формулировок ОС) — сигнатура отчёта для дедупа приёмника стабильна.
function fetchFailReason(r) {
  if (r && r.status && r.status > 0) return 'сервер ответил HTTP ' + r.status;
  if (r && r.error === 'timeout') return 'таймаут — сервер не ответил за 8 секунд';
  return 'сеть недоступна — запрос не дошёл до сервера';
}

async function runDiagnostics(deps) {
  const d = deps || {};
  const now = typeof d.now === 'function' ? d.now : () => new Date();
  const ranAt = now().toISOString();
  const checks = [];
  const push = (id, status, detail) => {
    const def = CHECK_DEFS.find((x) => x.id === id) || { title: id };
    checks.push({
      id,
      title: def.title,
      status: isValidStatus(status) ? status : 'fail',
      detail: String(detail || ''),
      checkedAt: ranAt,
    });
  };
  const fetchTextRaw =
    typeof d.fetchText === 'function'
      ? d.fetchText
      : async () => ({ ok: false, status: 0, text: '' });
  // ПМ п.8: per-check timeout + общий дедлайн — зависшая проверка не
  // держит диагностику (и runInFlight в main) вечно.
  const deadlineAt = Date.now() + (d.deadlineMs || 180000);
  const timed = (promise, ms, label) => {
    const left = deadlineAt - Date.now();
    if (left <= 0) return Promise.reject(new Error('общий дедлайн диагностики исчерпан'));
    let t = null;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        t = setTimeout(() => reject(new Error(label + ': таймаут проверки')), Math.min(ms, left));
        if (t.unref) t.unref();
      }),
    ]).finally(() => clearTimeout(t));
  };
  const fetchText = (url, ms) => timed(fetchTextRaw(url, ms), (ms || 8000) + 2000, 'сеть');

  // 1. Wargaming API: ключ + доступность. Свежий успешный refresh
  // (< 10 мин) засчитывается без лишнего запроса к WG.
  try {
    if (!d.hasApiKey) {
      push('wg-api', 'warn', 'Ключ Wargaming не введён — живая статистика недоступна.');
    } else if (d.lastRefresh && d.lastRefresh.ok && d.lastRefresh.at) {
      const ageMs = now().getTime() - new Date(d.lastRefresh.at).getTime();
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 10 * 60 * 1000) {
        push(
          'wg-api',
          'ok',
          'Сервер отвечает — последнее обновление ' +
            new Date(d.lastRefresh.at).toLocaleTimeString('ru-RU') +
            '.',
        );
      } else {
        const kc = await timed(checkKey(d), 12000, 'ключ');
        push('wg-api', kc.status, kc.detail);
      }
    } else {
      const kc = await timed(checkKey(d), 12000, 'ключ');
      push('wg-api', kc.status, kc.detail);
    }
  } catch (e) {
    push('wg-api', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // Интернет и приёмник отчётов (ПР п.7): здоровье доказывает
  // GET /health, а не GET /report (приёмник принимает только
  // POST /report, GET честно даёт 404 — раньше это показывалось
  // зелёным «отчёты доходят»). Зелёный — только 200/204 + ok!=false.
  try {
    if (!d.reportUrl) {
      push('internet', 'skip', 'Адрес приёмника отчётов не настроен.');
    } else {
      const r = await fetchText(Pr228.receiverHealthUrl(d.reportUrl), 8000);
      const v = Pr228.receiverVerdict(r.status, r.text);
      push('internet', v.status, v.detail);
    }
  } catch (e) {
    push('internet', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 2. Снимки статистики (периоды 7/30/90/365 дней). ПС: статус
  // честный по всей истории (сколько снимков, даты, локальные/
  // серверные, последний) — deps.snapshotInfo() из ps228.js; живая
  // проверка серверного файла дополняет, а не заменяет её. 404
  // серверных при живой локальной истории — не жёлтый: серверная
  // история ведётся не для всех аккаунтов.
  try {
    const info = typeof d.snapshotInfo === 'function' ? d.snapshotInfo() : null;
    if (!d.accountId) {
      push('snapshots', 'skip', 'Аккаунт не выбран — снимок не к чему привязать.');
    } else if (!d.snapshotBaseUrl) {
      push(
        'snapshots',
        info ? info.status : 'skip',
        info ? info.detail : 'Адрес снимков не настроен.',
      );
    } else {
      const r = await fetchText(
        String(d.snapshotBaseUrl).replace(/\/?$/, '/') + d.accountId + '.json',
        8000,
      );
      if (!r.ok) {
        const reason =
          Pr228.snapshotFailDetail(r.status, d.accountId) ||
          'Не удалось загрузить снимок с сервера (' +
            fetchFailReason(r) +
            ') — периоды считаются по локальным данным.';
        if (info && info.status === 'ok') {
          push('snapshots', 'ok', info.detail + ' ' + reason);
        } else {
          push('snapshots', 'warn', (info ? info.detail + ' ' : '') + reason);
        }
      } else {
        let updatedAt = null;
        let fileAccountId = null;
        try {
          const j = JSON.parse(r.text);
          updatedAt = j.updated_at || j.updatedAt || null;
          fileAccountId = j.account_id != null ? j.account_id : j.accountId;
        } catch (_e) {
          /* не JSON — честно ниже */
        }
        if (fileAccountId != null && Number(fileAccountId) !== Number(d.accountId)) {
          push(
            'snapshots',
            'warn',
            (info ? info.detail + ' ' : '') +
              'Серверный снимок принадлежит другому аккаунту (ID ' +
              fileAccountId +
              ' вместо ' +
              d.accountId +
              ') — не используется, периоды по локальным данным.',
          );
        } else if (!updatedAt) {
          push(
            'snapshots',
            info && info.status === 'ok' ? 'ok' : 'warn',
            (info ? info.detail + ' ' : '') + 'Серверный снимок загружен, но без даты обновления.',
          );
        } else {
          const ageH = (now().getTime() - new Date(updatedAt).getTime()) / 3600000;
          const fresh = Number.isFinite(ageH) && ageH >= 0 && ageH < 48;
          if (info) {
            push(
              'snapshots',
              info.status,
              info.detail +
                (fresh
                  ? ' Серверный снимок свежий — от ' +
                    new Date(updatedAt).toLocaleString('ru-RU') +
                    '.'
                  : ' Серверный снимок устарел — от ' +
                    new Date(updatedAt).toLocaleString('ru-RU') +
                    '; периоды опираются на локальную историю.'),
            );
          } else if (fresh) {
            push(
              'snapshots',
              'ok',
              'Снимок свежий — от ' + new Date(updatedAt).toLocaleString('ru-RU') + '.',
            );
          } else {
            push(
              'snapshots',
              'warn',
              'Снимок устарел — от ' +
                new Date(updatedAt).toLocaleString('ru-RU') +
                '. Периоды 7/30 дней считаются по старым данным.',
            );
          }
        }
      }
    }
  } catch (e) {
    push(
      'snapshots',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 3. Локальный кэш (store.json).
  try {
    const st = typeof d.cacheStat === 'function' ? d.cacheStat() : { exists: false, mtimeMs: null };
    if (!st || !st.exists)
      push('cache', 'warn', 'Локальный кэш не найден — данные загрузятся заново.');
    else
      push(
        'cache',
        'ok',
        'Локальный кэш на месте' +
          (st.mtimeMs ? ' — обновлён ' + new Date(st.mtimeMs).toLocaleString('ru-RU') + '.' : '.'),
      );
  } catch (e) {
    push('cache', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 4. Канал обновлений (latest.yml + подпись).
  try {
    if (!d.updateBaseUrl) {
      push('update-channel', 'skip', 'Адрес канала обновлений не настроен.');
    } else {
      const base = String(d.updateBaseUrl).replace(/\/$/, '');
      const yml = await fetchText(base + '/latest.yml', 8000);
      if (!yml.ok || typeof yml.text !== 'string' || yml.text.indexOf('version:') === -1) {
        push(
          'update-channel',
          'fail',
          'Канал обновлений недоступен (' +
            (yml.ok ? 'ответ без версии' : fetchFailReason(yml)) +
            ') — проверка новых версий не пройдёт.',
        );
      } else {
        const sig = await fetchText(base + '/latest.yml.sig', 8000);
        if (sig.ok) push('update-channel', 'ok', 'Канал обновлений доступен, подпись есть.');
        else
          push(
            'update-channel',
            'warn',
            'Канал обновлений доступен, но подпись latest.yml.sig отсутствует — обновление может не пройти проверку.',
          );
      }
    }
  } catch (e) {
    push(
      'update-channel',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 5. Лицензия и пробный период.
  try {
    const lic = typeof d.licenseState === 'function' ? d.licenseState() : null;
    if (!lic) push('licence', 'skip', 'Состояние лицензии неизвестно.');
    else if (lic.revoked)
      push('licence', 'fail', 'Ключ отозван — PRO отключён. Обратитесь к продавцу.');
    else if (lic.activated) {
      // ПР п.18: время последней онлайн-проверки и остаток офлайн-grace.
      const checked = lic.lastOnlineCheckAt
        ? ' Последняя онлайн-проверка ключа: ' +
          new Date(lic.lastOnlineCheckAt).toLocaleString('ru-RU') +
          ' (проверка каждые 5 минут).'
        : ' Онлайн-проверка ключа ещё не выполнялась.';
      const grace =
        lic.offlineGraceUntil && lic.revokedCheck === 'unavailable'
          ? ' Сети нет: PRO держит офлайн-доступ до ' +
            new Date(lic.offlineGraceUntil).toLocaleString('ru-RU') +
            '.'
          : '';
      push(
        'licence',
        lic.revokedCheck === 'unavailable' ? 'warn' : 'ok',
        'PRO активен на этом ПК.' + checked + grace,
      );
    } else if (lic.trialExpired)
      push('licence', 'fail', 'Пробный период закончился — активируйте приложение ключом.');
    else
      push(
        'licence',
        'ok',
        'Пробный режим — осталось ' +
          (lic.trialDaysLeft != null ? lic.trialDaysLeft : '—') +
          ' дн. полного доступа.',
      );
  } catch (e) {
    push('licence', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 6. Офлайн-файлы (иконки, данные, фоны — без них приложение слепнет).
  try {
    const files = Array.isArray(d.offlineFiles) ? d.offlineFiles : [];
    const existsSync = typeof d.existsSync === 'function' ? d.existsSync : () => false;
    if (!files.length) {
      push('offline-assets', 'skip', 'Список офлайн-файлов не задан.');
    } else {
      const missing = files.filter((f) => !existsSync(f.path)).map((f) => f.label);
      if (!missing.length)
        push('offline-assets', 'ok', 'Офлайн-файлы на месте (' + files.length + ').');
      else if (missing.length === files.length)
        push('offline-assets', 'fail', 'Офлайн-файлы не найдены: ' + missing.join(', ') + '.');
      else push('offline-assets', 'warn', 'Не хватает офлайн-файлов: ' + missing.join(', ') + '.');
    }
  } catch (e) {
    push(
      'offline-assets',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 6б. Целостность файлов (2.2.7, пакет 6в): полная сверка всех
  // поставляемых файлов с подписанным манифестом (integrity.js).
  // Зависимость возвращает {status, detail}; main.js кэширует полный
  // результат на 10 минут для автоматических прогонов, ручной запуск
  // диагностики и кнопка «Проверить целостность» всегда считают заново.
  try {
    if (typeof d.integrityCheck !== 'function') {
      push('integrity', 'skip', 'Проверка целостности недоступна.');
    } else {
      const r = await timed(d.integrityCheck(), 150000, 'целостность');
      if (!r || typeof r !== 'object') {
        push('integrity', 'skip', 'Проверка целостности ещё не выполнялась.');
      } else {
        push('integrity', r.status, r.detail || '');
      }
    }
  } catch (e) {
    push(
      'integrity',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 7. Виджет.
  try {
    const w = typeof d.widgetState === 'function' ? d.widgetState() : null;
    if (!w) push('widget', 'skip', 'Состояние виджета неизвестно.');
    else if (!w.enabled && w.autoShow && w.autoDetect && !w.gameRunning)
      // ПР п.13: авто-виджет включён, просто игра ещё не запущена —
      // честно называем, какой процесс ждём, а не «не включён».
      push(
        'widget',
        'skip',
        'Виджет включится сам при запуске игры: ждём процесс ' +
          (w.gameProcessNames || ['wotblitz.exe']).join(' / ') +
          '. Сейчас игра не запущена.',
      );
    else if (!w.enabled && w.autoShow && !w.autoDetect)
      push(
        'widget',
        'warn',
        'Авто-показ виджета включён, но автодетект игры выключен — виджет сам при игре не включится. Включите автодетект в настройках виджета.',
      );
    else if (!w.enabled) push('widget', 'skip', 'Виджет не включён.');
    else if (w.gaveUp)
      // 2.2.7 (пакет 1): лимит автоматических перезапусков исчерпан —
      // честное предупреждение с причиной, а не молчание.
      push(
        'widget',
        'warn',
        'Виджет падал повторно (' +
          (w.lastReason || 'причина неизвестна') +
          '), автоматический перезапуск остановлен после ' +
          (w.restarts || 0) +
          ' попыток — сверните и разверните виджет.',
      );
    else if (w.alive && w.clicks && w.clicks.lost > 0)
      push(
        'widget',
        'warn',
        'Окно виджета живо, но кликов по кнопкам без реакции: ' +
          w.clicks.lost +
          (w.clicks.recovered ? '; спасено самовосстановлением: ' + w.clicks.recovered : '') +
          '. Если кнопки не реагируют снова — пришлите отчёт из этой вкладки.',
      );
    else if (w.alive)
      push(
        'widget',
        'ok',
        'Окно виджета живо.' +
          (w.restarts ? ' Перезапусков после сбоев: ' + w.restarts + '.' : '') +
          (w.clicks && w.clicks.recovered
            ? ' Кликов кнопок спасено самовосстановлением: ' + w.clicks.recovered + '.'
            : ''),
      );
    else
      push('widget', 'warn', 'Окно виджета не отвечает — попробуйте свернуть и развернуть виджет.');
  } catch (e) {
    push('widget', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // Кнопки и вкладки: самопроверка рендерера через window.__blitzUiSelfCheck.
  // Клики в приложении делегированы (document.addEventListener), поэтому
  // обработчики не проверяются — проверяются наличие критичных кнопок
  // и всех 6 вкладок настроек. Окно не готово — пропуск, а не провал.
  try {
    if (typeof d.uiSelfCheck !== 'function') {
      push('ui', 'skip', 'Самопроверка интерфейса недоступна.');
    } else {
      const u = await timed(d.uiSelfCheck(), 10000, 'интерфейс');
      if (!u || typeof u !== 'object') {
        push('ui', 'skip', 'Самопроверка интерфейса недоступна — окно ещё не готово.');
      } else if (Array.isArray(u.missing) && u.missing.length) {
        push('ui', 'fail', 'В интерфейсе не найдены элементы: ' + u.missing.join(', ') + '.');
      } else if (Array.isArray(u.disabled) && u.disabled.length) {
        push('ui', 'warn', 'Отключены кнопки: ' + u.disabled.join(', ') + '.');
      } else if (u.tabs == null) {
        // ПР п.12: непроверенные вкладки — не зелёный.
        push(
          'ui',
          'warn',
          'Кнопок: ' + (u.buttons || 0) + ', но вкладки настроек проверить не удалось.',
        );
      } else {
        push(
          'ui',
          'ok',
          'Кнопок: ' + (u.buttons || 0) + ', вкладок настроек: ' + u.tabs + ' — мёртвых нет.',
        );
      }
    }
  } catch (e) {
    push('ui', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 10. Раскладка: DOM-пробник главного окна и виджета (2.2.7).
  // Геометрию собирает рендерер, вердикт считает self-check.js.
  try {
    if (typeof d.layoutProbe !== 'function') {
      push('layout', 'skip', 'Пробник раскладки недоступен.');
    } else {
      const layout = await timed(d.layoutProbe(), 10000, 'раскладка');
      if (!layout || typeof layout !== 'object') {
        push('layout', 'skip', 'Пробник раскладки недоступен — окно ещё не готово.');
      } else {
        const c = layout.counts || {};
        const examples = (Array.isArray(layout.issues) ? layout.issues : [])
          .slice(0, 3)
          .map(
            (i) =>
              (i.scope === 'widget' ? 'виджет: ' : 'главное окно: ') + i.label + ' — ' + i.detail,
          )
          .join('; ');
        if (layout.status === 'ok') {
          push('layout', 'ok', 'Наложений, обрезок, мелких целей и низкого контраста не найдено.');
        } else {
          push(
            'layout',
            layout.status === 'fail' ? 'fail' : 'warn',
            'Наложений: ' +
              (c.overlaps || 0) +
              ', обрезок текста: ' +
              (c.clipped || 0) +
              ', целей меньше 24×24: ' +
              (c.smallTargets || 0) +
              ', низкого контраста: ' +
              (c.lowContrast || 0) +
              (examples ? '. Примеры: ' + examples + '.' : '.'),
          );
        }
      }
    }
  } catch (e) {
    push('layout', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 11. Правильность цифр: детерминированные правила self-check.js.
  try {
    if (typeof d.dataValidation !== 'function') {
      push('data', 'skip', 'Проверка цифр недоступна.');
    } else {
      const data = d.dataValidation();
      if (!data || data.hasData === false) {
        push('data', 'skip', 'Аккаунт не выбран — цифр для проверки пока нет.');
      } else if (Array.isArray(data.violations) && data.violations.length) {
        push(
          'data',
          'fail',
          'Невозможных значений: ' +
            data.violations.length +
            '. ' +
            data.violations
              .slice(0, 4)
              .map((v) => v.message)
              .join('; ') +
            '. Такие цифры скрыты, а не показаны как верные.',
        );
      } else {
        push('data', 'ok', 'Винрейты, счётчики и производные значения сходятся между экранами.');
      }
    }
  } catch (e) {
    push('data', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 12. Аномалии: медиана/MAD по снимкам, без ИИ.
  try {
    if (typeof d.anomalyDetection !== 'function') {
      push('anomalies', 'skip', 'Поиск аномалий недоступен.');
    } else {
      const result = d.anomalyDetection();
      const anomalies = result && Array.isArray(result.anomalies) ? result.anomalies : [];
      if (!result || (!anomalies.length && (result.points || 0) < 10)) {
        push(
          'anomalies',
          'skip',
          'Недостаточно снимков для поиска аномалий — история ещё копится.',
        );
      } else if (anomalies.length) {
        push(
          'anomalies',
          'warn',
          anomalies
            .slice(0, 3)
            .map((a) => a.message)
            .join('; ') + '.',
        );
      } else {
        push('anomalies', 'ok', 'Аномалий в снимках за последние 28 дней не найдено.');
      }
    }
  } catch (e) {
    push(
      'anomalies',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 13. Сторож полей WG API (2.2.8 п.50): main проверяет каждый живой
  // ответ account/info и tanks/stats через section-a3.checkWgPayload и
  // отдаёт сюда сводку; пропажа критичного поля = fail, необязательного
  // = warn, сигнатура стабильна для дедупа отчётов.
  try {
    if (typeof d.wgFieldWatch !== 'function') {
      push('wg-fields', 'skip', 'Сторож полей игрового API недоступен.');
    } else {
      const summary = d.wgFieldWatch();
      if (!summary) {
        push('wg-fields', 'skip', 'Ответов игрового API ещё не было — проверять нечего.');
      } else {
        push(
          'wg-fields',
          summary.status,
          summary.detail + (summary.signature ? ' [' + summary.signature + ']' : ''),
        );
      }
    }
  } catch (e) {
    push(
      'wg-fields',
      'fail',
      'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'),
    );
  }

  // 14. ИИ: выключен — skip (локальный разбор работает); последняя
  // ошибка внешнего ИИ — warn, не fail: лестница ai-local-fallback
  // нужна, когда ИИ мёртв целиком (deps.aiState решает по факту).
  try {
    if (typeof d.aiState !== 'function') {
      push('ai', 'skip', 'Состояние ИИ неизвестно.');
    } else {
      const r = d.aiState();
      if (!r || typeof r !== 'object') push('ai', 'skip', 'Состояние ИИ неизвестно.');
      else push('ai', r.status, r.detail || '');
    }
  } catch (e) {
    push('ai', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 15. Store: форма файла настроек/данных (settings — объект, схема —
  // целое число). Битый store — fail: лестница store-restore-backup.
  try {
    if (typeof d.storeState !== 'function') {
      push('store', 'skip', 'Состояние файла данных неизвестно.');
    } else {
      const r = d.storeState();
      if (!r || typeof r !== 'object') push('store', 'skip', 'Состояние файла данных неизвестно.');
      else push('store', r.status, r.detail || '');
    }
  } catch (e) {
    push('store', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  return { ranAt, checks, worst: worstStatus(checks) };
}

async function checkKey(d) {
  // Возвращает {status, detail}: 'ok' — ключ принят, 'fail' — нет.
  if (typeof d.checkApiKey !== 'function')
    return { status: 'warn', detail: 'Проверка ключа недоступна.' };
  const r = await d.checkApiKey();
  if (r && r.ok)
    return {
      status: 'ok',
      detail: r.message || 'Ключ действителен — сервер принял application_id.',
    };
  return { status: 'fail', detail: (r && r.message) || 'Ключ неверный или сервер не отвечает.' };
}

// ---------- Отчёты ----------
// Форма отчёта — та же, что ждёт Worker blitz-stats-error-reports:
// kind, app, version, platform, arch, installId (только SHA-256),
// sentAt, error (только kind=error), diagnostics, counters,
// logTail (только kind=error, максимум 50 строк, чищеные).
function validateReport(report) {
  const problems = [];
  const r = report || {};
  // ПСЕКР230: строгая схема — лишние поля (с секретами) запрещены.
  const allowedTop = [
    'kind',
    'app',
    'version',
    'platform',
    'arch',
    'installId',
    'sentAt',
    'diagnostics',
    'counters',
    'error',
    'logTail',
    'masteryDiag',
  ];
  for (const k of Object.keys(r)) {
    if (!allowedTop.includes(k)) problems.push('extra:' + k);
  }
  if (r.error && typeof r.error === 'object') {
    for (const k of Object.keys(r.error)) {
      if (!['name', 'message', 'stack'].includes(k)) problems.push('extra:error.' + k);
    }
  }
  if (Array.isArray(r.diagnostics)) {
    for (const c of r.diagnostics) {
      if (c && typeof c === 'object') {
        for (const k of Object.keys(c)) {
          if (!['id', 'title', 'status', 'detail', 'checkedAt'].includes(k)) {
            problems.push('extra:diagnostics.' + k);
          }
        }
      }
    }
  }
  if (r.counters && typeof r.counters === 'object' && !Array.isArray(r.counters)) {
    for (const k of Object.keys(r.counters)) {
      if (!['battlesSeen', 'refreshes', 'errors', 'uptimeSec'].includes(k)) {
        problems.push('extra:counters.' + k);
      }
    }
  }
  if (r.kind !== 'error' && r.kind !== 'work') problems.push('kind');
  if (r.app !== 'blitz-stats') problems.push('app');
  if (typeof r.version !== 'string' || !r.version) problems.push('version');
  if (typeof r.platform !== 'string' || !r.platform) problems.push('platform');
  if (typeof r.installId !== 'string' || !/^[0-9a-f]{64}$/.test(r.installId))
    problems.push('installId');
  if (typeof r.sentAt !== 'string' || Number.isNaN(Date.parse(r.sentAt))) problems.push('sentAt');
  if (!Array.isArray(r.diagnostics)) problems.push('diagnostics');
  else {
    for (const c of r.diagnostics) {
      if (!c || typeof c.id !== 'string' || !isValidStatus(c.status)) {
        problems.push('diagnostics[].status');
        break;
      }
    }
  }
  if (!r.counters || typeof r.counters !== 'object' || Array.isArray(r.counters)) {
    problems.push('counters');
  } else if (Object.values(r.counters).some((n) => !Number.isFinite(n))) {
    problems.push('counters.values');
  }
  if (r.arch !== undefined && typeof r.arch !== 'string') problems.push('arch');
  // masteryDiag — необязательное поле: диагностика знаков классности
  // (сырая форма ответа WG). Если есть — только объект, иначе мусор.
  if (
    r.masteryDiag !== undefined &&
    r.masteryDiag !== null &&
    (typeof r.masteryDiag !== 'object' || Array.isArray(r.masteryDiag))
  )
    problems.push('masteryDiag');
  if (r.kind === 'error') {
    if (!r.error || typeof r.error.message !== 'string') problems.push('error');
    if (
      r.logTail !== undefined &&
      (!Array.isArray(r.logTail) || r.logTail.some((l) => typeof l !== 'string'))
    )
      problems.push('logTail');
  }
  return problems;
}

function saneCounter(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
function buildReport(opts) {
  const o = opts || {};
  const liveSecrets = Array.isArray(o.liveSecrets) ? o.liveSecrets : [];
  const scrub = (t) => scrubText(t, liveSecrets);
  const diagnostics = (Array.isArray(o.diagnostics) ? o.diagnostics : []).slice(0, 50).map((c) => ({
    id: scrub((c && c.id) || '').slice(0, 64),
    title: scrub((c && c.title) || '').slice(0, 200),
    status: isValidStatus(c && c.status) ? c.status : 'fail',
    detail: scrub((c && c.detail) || '').slice(0, 1000),
    checkedAt: scrub((c && c.checkedAt) || '').slice(0, 64),
  }));
  const report = {
    kind: o.kind === 'work' ? 'work' : 'error',
    app: 'blitz-stats',
    // ПСЕКР230: чистятся ВСЕ поля, не только error/detail.
    version: scrub(o.version || '').slice(0, 64),
    platform: scrub(o.platform || '').slice(0, 64),
    arch: scrub(o.arch || '').slice(0, 64),
    installId: /^[0-9a-f]{64}$/.test(String(o.installId || '')) ? String(o.installId) : '',
    sentAt: new Date().toISOString(),
    diagnostics,
    counters: {
      battlesSeen: saneCounter(o.counters && o.counters.battlesSeen),
      refreshes: saneCounter(o.counters && o.counters.refreshes),
      errors: saneCounter(o.counters && o.counters.errors),
      uptimeSec: saneCounter(o.counters && o.counters.uptimeSec),
    },
  };
  if (report.kind === 'error') {
    const e = o.error || {};
    // Пакет 6б: счётчик подавленных повторов — в существующее поле
    // message (приёмник отклоняет неизвестные поля, строгая схема;
    // сигнатура work-дедупа приёмника от этого не зависит).
    const repeats = Number.isInteger(o.errorRepeats) && o.errorRepeats > 0 ? o.errorRepeats : 0;
    // ПА 2.2.8: сигнатура+класс суффиксом в message (automation.js
    // signatureSuffix): старый приёмник хранит текстом, новый парсит и
    // кластеризует. Формат валидируется здесь же — мусор не уезжает.
    const sigSuffix =
      typeof o.errorSignatureSuffix === 'string' &&
      /^ \[сигнатура: [0-9a-f]{16}; класс: [a-z]+\]$/.test(o.errorSignatureSuffix)
        ? o.errorSignatureSuffix
        : '';
    const suffixLen = (repeats ? 40 : 0) + sigSuffix.length;
    let message = scrub(e.message || 'неизвестная ошибка').slice(0, 2000 - suffixLen);
    if (repeats) message += ' [повторов подавлено: ' + repeats + ']';
    message += sigSuffix;
    report.error = {
      name: scrub(e.name || 'Error').slice(0, 120),
      message,
      stack: scrub(e.stack || '').slice(0, 8000),
    };
    const tail = Array.isArray(o.logTail) ? o.logTail.slice(-MAX_LOG_TAIL_LINES) : [];
    report.logTail = tail.map((l) => scrub(l).slice(0, 500));
  }
  // Диагностика знаков классности (сырая форма ответа WG) — в каждый
  // отчёт, чтобы ассистент видел сторону API без скриншота от игрока.
  // Чистится той же чисткой (JSON туда-обратно) и урезается до 8 КиБ:
  // сначала выбрасываются batches, потом shape, потом всё поле целиком.
  if (o.masteryDiag && typeof o.masteryDiag === 'object' && !Array.isArray(o.masteryDiag)) {
    let md = null;
    try {
      md = scrubObject(o.masteryDiag, liveSecrets);
    } catch (_e) {
      md = null;
    }
    if (md && typeof md === 'object') {
      if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
        try {
          delete md.batches;
        } catch (_e) {
          /* frozen-объект: урезать не вышло — размер проверится ниже честно */
        }
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
          try {
            delete md.shape;
          } catch (_e) {
            /* frozen-объект: урезать не вышло — размер проверится ниже честно */
          }
        }
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) md = null;
      }
      if (md) report.masteryDiag = md;
    }
  }
  const problems = validateReport(report);
  if (problems.length) return { ok: false, problems };
  // Отчёт не теряется из-за размера: урезаем прогрессивно — хвост лога,
  // стек, detail/число проверок, masteryDiag — пока не влезет в лимит.
  const size = () => Buffer.byteLength(JSON.stringify(report), 'utf8');
  if (size() > MAX_REPORT_BYTES) {
    if (report.logTail) report.logTail = report.logTail.slice(-10);
    if (report.error) report.error.stack = (report.error.stack || '').slice(0, 2000);
  }
  if (size() > MAX_REPORT_BYTES) {
    for (const c of report.diagnostics) c.detail = c.detail.slice(0, 200);
  }
  if (size() > MAX_REPORT_BYTES) report.diagnostics = report.diagnostics.slice(0, 20);
  if (size() > MAX_REPORT_BYTES) {
    for (const c of report.diagnostics) c.detail = c.detail.slice(0, 60);
    if (report.logTail) report.logTail = [];
    if (report.error) report.error.stack = '';
  }
  if (size() > MAX_REPORT_BYTES) delete report.masteryDiag;
  if (size() > MAX_REPORT_BYTES) report.diagnostics = report.diagnostics.slice(0, 5);
  if (size() > MAX_REPORT_BYTES) return { ok: false, problems: ['too-big'] };
  return { ok: true, report };
}

// ---------- Дедупликация error-отчётов (пакет 6б) ----------
// consider(err) решает синхронно (до любого await вызывающего —
// шторм из 100 одновременных ошибок даёт ровно одно «send»):
//   - первый отпечаток — send сразу, repeats=0;
//   - повтор в течение окна (час) — suppress, счётчик растёт;
//   - первый после окна — send, repeats = подавлено за прошлое окно;
//   - глобальный кап: не больше maxPerHour отправок в скользящий час,
//     сверх — suppress (ошибка не теряется: unreported копится, и
//     следующее её появление после освобождения капа уйдёт со счётчиком);
//   - fatal (настоящий краш) обходит и окно, и кап — краш не ждёт час.
// Время инжектится (now: () -> ms) для тестов; часы назад не ломают:
// будущее lastSentAt считается «внутри окна».
class ErrorReportDeduper {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.windowMs = o.windowMs || ERROR_DEDUP_WINDOW_MS;
    this.maxPerHour = o.maxPerHour || ERROR_REPORT_MAX_PER_HOUR;
    this.maxEntries = o.maxEntries || ERROR_DEDUP_MAX_ENTRIES;
    this.entries = new Map(); // fingerprint -> {lastSentAt, unreported, lastSeenAt}
    this.sentAt = []; // моменты отправок за скользящий час (для капа)
    this.suppressedTotal = 0;
  }
  prune(nowMs) {
    this.sentAt = this.sentAt.filter((t) => nowMs - t < this.windowMs);
    for (const [fp, e] of this.entries) {
      if (!e.unreported && e.lastSentAt !== null && nowMs - e.lastSentAt >= this.windowMs) {
        this.entries.delete(fp);
      }
    }
    // Память ограничена: вытесняем давно не виденные (глобальный кап
    // всё равно не даст шторму пройти, даже если отпечаток забыт).
    while (this.entries.size > this.maxEntries) {
      let oldestFp = null;
      let oldestSeen = Infinity;
      for (const [fp, e] of this.entries) {
        if (e.lastSeenAt < oldestSeen) {
          oldestSeen = e.lastSeenAt;
          oldestFp = fp;
        }
      }
      if (oldestFp === null) break;
      this.entries.delete(oldestFp);
    }
  }
  consider(err, opts) {
    const o = opts || {};
    const nowMs = this.now();
    const fingerprint = errorFingerprint(err, o.liveSecrets);
    let entry = this.entries.get(fingerprint);
    if (!entry) {
      entry = { lastSentAt: null, unreported: 0, lastSeenAt: nowMs };
      this.entries.set(fingerprint, entry);
    }
    entry.lastSeenAt = nowMs;
    entry.unreported += 1;
    this.prune(nowMs);
    const withinWindow = entry.lastSentAt !== null && nowMs - entry.lastSentAt < this.windowMs;
    if (!o.fatal && withinWindow) {
      this.suppressedTotal += 1;
      return {
        send: false,
        reason: 'repeat',
        fingerprint,
        repeats: entry.unreported - 1,
        suppressedTotal: this.suppressedTotal,
      };
    }
    // ПОЧЕР230: откаченный отчёт резервирует свой слот капа до повтора —
    // чужая ошибка его место не занимает.
    let reserved = 0;
    for (const [fp, e] of this.entries) {
      if (fp !== fingerprint && e.rollbackPending) reserved += 1;
    }
    if (!o.fatal && this.sentAt.length + reserved >= this.maxPerHour) {
      this.suppressedTotal += 1;
      return {
        send: false,
        reason: 'cap',
        fingerprint,
        repeats: entry.unreported - 1,
        suppressedTotal: this.suppressedTotal,
      };
    }
    const repeats = entry.unreported - 1;
    entry.unreported = 0;
    entry.lastSentAt = nowMs;
    entry.sentSlot = nowMs;
    entry.rollbackPending = false;
    this.sentAt.push(nowMs);
    return {
      send: true,
      reason: o.fatal ? 'fatal' : repeats > 0 ? 'after-window' : 'first',
      fingerprint,
      repeats,
      suppressedTotal: this.suppressedTotal,
    };
  }
  // Откат решения send, если отчёт не удалось даже поставить в очередь:
  // ошибка не считается отправленной и не подавляется на час.
  rollback(fingerprint) {
    const entry = this.entries.get(fingerprint);
    if (entry) {
      entry.lastSentAt = null;
      entry.unreported += 1;
      entry.rollbackPending = true;
      // ПОЧЕР230: снимаем СВОЙ слот капа, а не последний чужой.
      if (entry.sentSlot != null) {
        const idx = this.sentAt.indexOf(entry.sentSlot);
        if (idx !== -1) this.sentAt.splice(idx, 1);
        entry.sentSlot = null;
      }
    }
  }
  stats() {
    const nowMs = this.now();
    this.prune(nowMs);
    return {
      tracked: this.entries.size,
      sentLastHour: this.sentAt.length,
      suppressedTotal: this.suppressedTotal,
    };
  }
  reset() {
    this.entries.clear();
    this.sentAt = [];
    this.suppressedTotal = 0;
  }
}

// ---------- Backoff flush очереди (пакет 6б) ----------
// После неудачной отправки следующая попытка — не раньше чем через
// 1 мин, дальше экспонента до 15 мин. Успех сбрасывает. Retry-After
// приёмника уважается (потолок час — очередь на диске, не потеряется).
class ReportFlushGate {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.baseMs = o.baseMs || FLUSH_BACKOFF_BASE_MS;
    this.maxMs = o.maxMs || FLUSH_BACKOFF_MAX_MS;
    this.failures = 0;
    this.nextAllowedAt = 0;
  }
  retryInMs() {
    return Math.max(0, this.nextAllowedAt - this.now());
  }
  canFlush() {
    return this.retryInMs() === 0;
  }
  noteSuccess() {
    this.failures = 0;
    this.nextAllowedAt = 0;
  }
  noteFailure(retryAfterMs) {
    this.failures += 1;
    let delay = Math.min(this.maxMs, this.baseMs * 2 ** (this.failures - 1));
    if (Number.isFinite(retryAfterMs) && retryAfterMs > delay) {
      delay = Math.min(retryAfterMs, 60 * 60 * 1000);
    }
    // Новый backoff не укорачивает уже назначенный (Retry-After).
    this.nextAllowedAt = Math.max(this.nextAllowedAt, this.now() + delay);
    return this.retryInMs();
  }
  reset() {
    this.noteSuccess();
  }
}

// ---------- Подавление повторов в error.log (пакет 6б) ----------
// Одинаковая (по нормализации: числа/кавычки не в счёт) строка —
// пишется раз в минуту; повторы считаются и помечаются ×N в
// следующей записи или сводной строкой flushExpired(). FATAL не
// подавляется никогда: строка краша обязана быть в логе всегда.
class LogRepeatSuppressor {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.windowMs = o.windowMs || ERROR_LOG_REPEAT_MS;
    this.maxEntries = o.maxEntries || ERROR_DEDUP_MAX_ENTRIES;
    this.entries = new Map(); // key -> {level, msg, windowStart, total, suppressed}
  }
  key(level, msg) {
    return String(level || 'ERROR') + '|' + normalizeErrorMessage(msg);
  }
  consider(level, msg) {
    const lvl = String(level || 'ERROR');
    if (lvl === 'FATAL') return { write: true, suppressed: 0 };
    const nowMs = this.now();
    const key = this.key(lvl, msg);
    const entry = this.entries.get(key);
    if (!entry || nowMs - entry.windowStart >= this.windowMs) {
      const suppressed = entry ? entry.suppressed : 0;
      this.entries.set(key, {
        level: lvl,
        msg: String(msg == null ? '' : msg),
        windowStart: nowMs,
        total: 1,
        suppressed: 0,
      });
      this.prune();
      return { write: true, suppressed };
    }
    entry.total += 1;
    entry.suppressed += 1;
    return { write: false, suppressed: entry.suppressed };
  }
  // Сводки по истёкшим окнам с подавленными повторами: вызывающий
  // пишет их в лог, чтобы счётчик не терялся, если ошибка прекратилась.
  flushExpired() {
    const nowMs = this.now();
    const out = [];
    for (const [key, e] of this.entries) {
      if (nowMs - e.windowStart < this.windowMs) continue;
      if (e.suppressed > 0) {
        out.push({ level: e.level, msg: e.msg, total: e.total, suppressed: e.suppressed });
      }
      this.entries.delete(key);
    }
    return out;
  }
  prune() {
    while (this.entries.size > this.maxEntries) {
      let oldestKey = null;
      let oldestStart = Infinity;
      for (const [key, e] of this.entries) {
        if (e.windowStart < oldestStart) {
          oldestStart = e.windowStart;
          oldestKey = key;
        }
      }
      if (oldestKey === null) break;
      this.entries.delete(oldestKey);
    }
  }
}

// ---------- Очередь отчётов (файл, максимум 20) ----------
// Синхронная запись — очередь должна пережить падение процесса
// (uncaughtException: отчёт пишется на диск ДО выхода).
class ReportQueue {
  constructor(opts) {
    const o = opts || {};
    this.filePath = o.filePath || '';
    this.fs = o.fs || require('node:fs');
    this.max = o.max || MAX_QUEUE;
    this.onCorrupt = typeof o.onCorrupt === 'function' ? o.onCorrupt : null;
    this.items = [];
    this.loaded = false;
    this._generation = 0;
  }
  load() {
    if (this.loaded) return this.items;
    this.loaded = true;
    // ПАТ 2.2.8: целый tmp прерванной записи восстанавливает очередь,
    // если основной файл потерян/бит; остальные stale tmp очереди
    // чистятся здесь же (чужие файлы папки не трогаем — onlyOwn).
    if (this.filePath) {
      AtomicWrite.recoverStaleTmpSync(this.fs, this.filePath, (raw) => {
        try {
          return Array.isArray(JSON.parse(raw));
        } catch (_e) {
          return false;
        }
      });
      AtomicWrite.pruneStaleTmpSync(this.fs, this.filePath, { onlyOwn: true });
    }
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        const raw = this.fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed))
          this.items = parsed.filter((x) => validateReport(x).length === 0).slice(-this.max);
      }
    } catch (e) {
      // ПА 2.2.8: битая очередь — не тишина: вызывающий записывает
      // честное уведомление о самовосстановлении в диагностику.
      this.items = [];
      if (this.onCorrupt) {
        try {
          this.onCorrupt(e);
        } catch (_e2) {
          /* уведомление не должно ронять очередь */
        }
      }
    }
    return this.items;
  }
  saveSync() {
    try {
      if (!this.filePath) return false;
      this.fs.mkdirSync(require('node:path').dirname(this.filePath), { recursive: true });
      // 2.2.7 (пакет 5а): атомарно (tmp+fsync+rename) — падение посреди
      // записи не оставляет обрезанную очередь; fs инжектится как раньше.
      AtomicWrite.writeAtomicSync(this.fs, this.filePath, JSON.stringify(this.items));
      return true;
    } catch (_e) {
      return false;
    }
  }
  size() {
    this.load();
    return this.items.length;
  }
  enqueue(report) {
    this.load();
    if (!report || typeof report !== 'object') return false;
    // Пакет 6б: очередь не копит дубли. Work-отчёт — только последний
    // (старое состояние диагностики никому не нужно, а вытеснял он
    // error-отчёты). Error с тем же отпечатком, что уже в очереди
    // (краш после перезапуска до flush, ручной дубль), заменяет старый
    // свежим — счётчики и хвост лога актуальнее, позиция сохраняется.
    if (report.kind === 'work') {
      this.items = this.items.filter((x) => x.kind !== 'work');
    } else if (report.kind === 'error' && report.error) {
      const fp = errorFingerprint(report.error);
      const idx = this.items.findIndex(
        (x) => x.kind === 'error' && x.error && errorFingerprint(x.error) === fp,
      );
      if (idx !== -1) {
        this.items[idx] = report;
        return this.saveSync();
      }
    }
    this.items.push(report);
    if (this.items.length > this.max) this.items = this.items.slice(-this.max);
    return this.saveSync();
  }
  clear() {
    // ПОЧЕР230: поколение — flush, идущий параллельно, очищенное не вернёт.
    this._generation += 1;
    this.items = [];
    this.loaded = true;
    return this.saveSync();
  }
  // Отправка по одному, по порядку. sendFn(report) ->
  // Promise<boolean | {ok, status, retryAfterMs, permanent}>.
  // Пакет 6б: первая же временная неудача (сеть/429/5xx) ОСТАНАВЛИВАЕТ
  // flush — раньше каждая ошибка ретраила все 20 queued (20 POST на
  // событие при мёртвом приёмнике). Постоянный отказ (400/413/422 —
  // приёмник этот отчёт не примет никогда) выбрасывает только этот
  // отчёт и не блокирует очередь навсегда.
  // Возвращает {sent, kept, dropped, failed, lastStatus, retryAfterMs}.
  async flush(sendFn) {
    // Один flush за раз: параллельный вызов ждёт тот же проход, а не
    // шлёт те же отчёты второй раз.
    if (this._flushPromise) return this._flushPromise;
    this._flushPromise = this._flushOnce(sendFn).finally(() => {
      this._flushPromise = null;
    });
    return this._flushPromise;
  }
  async _flushOnce(sendFn) {
    this.load();
    const empty = {
      sent: 0,
      kept: this.items.length,
      dropped: 0,
      failed: false,
      lastStatus: 0,
      retryAfterMs: 0,
    };
    if (typeof sendFn !== 'function') return empty;
    let sent = 0;
    let dropped = 0;
    let failed = false;
    let lastStatus = 0;
    let retryAfterMs = 0;
    const kept = [];
    let stopped = false;
    const generation = this._generation;
    const snapshot = [...this.items];
    for (const item of snapshot) {
      if (this._generation !== generation) break; // clear во время flush
      if (stopped) {
        kept.push(item);
        continue;
      }
      let res = null;
      try {
        res = await sendFn(item);
      } catch (_e) {
        res = null;
      }
      const ok = res === true || !!(res && res.ok);
      if (ok) {
        sent += 1;
        continue;
      }
      const status = res && Number.isFinite(res.status) ? res.status : 0;
      const permanent =
        !!(res && res.permanent) || status === 400 || status === 413 || status === 422;
      if (permanent) {
        dropped += 1;
        continue;
      }
      failed = true;
      lastStatus = status;
      retryAfterMs = res && Number.isFinite(res.retryAfterMs) ? res.retryAfterMs : 0;
      kept.push(item);
      stopped = true;
    }
    // Добавленное во время flush не теряется при замене списка.
    // ПОЧЕР230: после clear() во время flush kept не воскресает —
    // остаются только добавленные после очистки.
    const added = this.items.filter((x) => !snapshot.includes(x));
    this.items =
      this._generation !== generation
        ? added.slice(-this.max)
        : [...kept, ...added].slice(-this.max);
    this.saveSync();
    return { sent, kept: this.items.length, dropped, failed, lastStatus, retryAfterMs };
  }
}

// ---------- Конвейер error-отчётов (пакет 6б) ----------
// Связка дедупер → очередь → flush с backoff. main.js даёт только
// обвязку (переключатель, сборка отчёта, POST, таймер повтора),
// вся политика — здесь и тестируется без Electron:
//   reportError: consider() синхронно до await — шторм одинаковых
//     ошибок даёт один отчёт; подавленные только считаются.
//   flushQueue: гейт backoff после неудачи; запрос flush во время
//     идущего flush не теряется (повторный проход после завершения),
//     а не как раньше — новый отчёт ждал следующего прогона диагностики.
//   scheduleFlush(delayMs): main ставит таймер; без него очередь
//     дождётся следующего flushQueue (диагностика раз в 5 мин).
function createErrorReportPipeline(opts) {
  const o = opts || {};
  const deduper = o.deduper || new ErrorReportDeduper();
  const queue = o.queue;
  const gate = o.gate || new ReportFlushGate();
  const isEnabled = typeof o.isEnabled === 'function' ? o.isEnabled : () => true;
  const canFlush = typeof o.canFlush === 'function' ? o.canFlush : isEnabled;
  const buildReportFn = o.buildReport;
  const sendReport = o.sendReport;
  const scheduleFlush = typeof o.scheduleFlush === 'function' ? o.scheduleFlush : () => {};
  const onErrorCount = typeof o.onErrorCount === 'function' ? o.onErrorCount : () => {};
  let flushInFlight = false;
  let flushAgain = false;

  async function flushQueue(flushOpts) {
    const force = !!(flushOpts && flushOpts.force);
    if (!queue || !canFlush()) {
      return { sent: 0, kept: queue ? queue.size() : 0, skipped: 'disabled' };
    }
    if (flushInFlight) {
      flushAgain = true;
      return { sent: 0, kept: queue.size(), skipped: 'in-flight' };
    }
    if (!force && !gate.canFlush()) {
      scheduleFlush(gate.retryInMs());
      return { sent: 0, kept: queue.size(), skipped: 'backoff', retryInMs: gate.retryInMs() };
    }
    flushInFlight = true;
    try {
      let result = { sent: 0, kept: queue.size(), failed: false };
      do {
        flushAgain = false;
        result = await queue.flush(sendReport);
        if (result.failed) {
          const delay = gate.noteFailure(result.retryAfterMs);
          if (result.kept > 0) scheduleFlush(delay);
          break;
        }
        gate.noteSuccess();
      } while (flushAgain && queue.size() > 0 && canFlush());
      return result;
    } finally {
      flushInFlight = false;
    }
  }

  async function reportError(err, reportOpts) {
    const ro = reportOpts || {};
    if (!isEnabled()) return { ok: false, reason: 'disabled' };
    onErrorCount();
    // Синхронно, до первого await: параллельный шторм не проскочит.
    const decision = deduper.consider(err, {
      fatal: !!ro.fatal,
      liveSecrets: ro.liveSecrets,
    });
    if (!decision.send) {
      return {
        ok: false,
        suppressed: true,
        reason: decision.reason,
        fingerprint: decision.fingerprint,
        repeats: decision.repeats,
        suppressedTotal: decision.suppressedTotal,
      };
    }
    let report = null;
    try {
      report = await buildReportFn(err, { repeats: decision.repeats });
    } catch (_e) {
      report = null;
    }
    if (!report) {
      deduper.rollback(decision.fingerprint);
      return { ok: false, reason: 'build-failed', fingerprint: decision.fingerprint };
    }
    if (!queue.enqueue(report)) {
      deduper.rollback(decision.fingerprint);
      return { ok: false, reason: 'enqueue-failed', fingerprint: decision.fingerprint };
    }
    // Фатальная ошибка пытается уйти сразу, даже если гейт закрыт
    // недавней неудачей: одна попытка, flush остановится на первой
    // неудаче — шторма из этого не выйдет.
    const flush = await flushQueue({ force: !!ro.fatal });
    return {
      ok: true,
      fingerprint: decision.fingerprint,
      repeats: decision.repeats,
      queued: queue.size() > 0,
      flush,
    };
  }

  return { reportError, flushQueue, deduper, gate, queue };
}

module.exports = {
  ERROR_REPORT_URL_PLACEHOLDER,
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  MAX_MASTERY_DIAG_BYTES,
  ERROR_DEDUP_WINDOW_MS,
  ERROR_REPORT_MAX_PER_HOUR,
  ERROR_LOG_REPEAT_MS,
  FLUSH_BACKOFF_BASE_MS,
  FLUSH_BACKOFF_MAX_MS,
  CHECK_DEFS,
  CHECK_STATUSES,
  scrubText,
  scrubObject,
  sha256Hex,
  normalizeErrorMessage,
  topStackFrame,
  errorFingerprint,
  fetchFailReason,
  worstStatus,
  runDiagnostics,
  buildReport,
  validateReport,
  ReportQueue,
  ErrorReportDeduper,
  ReportFlushGate,
  LogRepeatSuppressor,
  createErrorReportPipeline,
};
