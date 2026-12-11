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
'use strict';

const crypto = require('node:crypto');

const ERROR_REPORT_URL_PLACEHOLDER = '__ERROR_REPORT_URL__';
const MAX_QUEUE = 20; // максимум отчётов в локальной очереди
const MAX_REPORT_BYTES = 64 * 1024; // Worker отклоняет тело больше 64 КиБ
const MAX_MASTERY_DIAG_BYTES = 8 * 1024; // диагностика знаков — не больше 8 КиБ
const MAX_LOG_TAIL_LINES = 50;

const CHECK_STATUSES = ['ok', 'warn', 'fail', 'skip'];

// Порядок проверок — он же порядок строк на экране «Диагностика».
const CHECK_DEFS = [
  { id: 'wg-api', title: 'Wargaming API' },
  { id: 'snapshots', title: 'Снимки статистики' },
  { id: 'cache', title: 'Локальный кэш' },
  { id: 'update-channel', title: 'Канал обновлений' },
  { id: 'licence', title: 'Лицензия и пробный период' },
  { id: 'offline-assets', title: 'Офлайн-файлы' },
  { id: 'widget', title: 'Виджет' },
];

// ---------- Чистка секретов ----------
// Те же правила, что redactSecrets в main.js, плюс:
//   - UUID (сырые machine id / SMBIOS UUID) — скрыты;
//   - ключи лицензии XXXX-XXXX-XXXX-XXXX и BS-… — скрыты;
//   - буквальные значения живых секретов из liveSecrets — скрыты.
const SECRET_VALUE_RE =
  /(application_id|apiKey|api_key|access_token|aiKey|geminiKey|licenseKey)\s*[:=]\s*['"]?[^\s'"&,;]+/gi;
const HEX32_RE = /[0-9a-f]{32}/gi;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const BEARER_RE = /(Bearer\s+)[^\s]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LICENSE_KEY_RE = /\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g;
const BS_KEY_RE = /\bBS-[A-Za-z0-9-]{8,}\b/g;
const WIN_USER_RE = /([\\/]Users[\\/])[^\\/:\s"']+/g;
const HOME_USER_RE = /(\/home\/)[^/\s"':]+/g;

function scrubText(text, liveSecrets) {
  let out = String(text == null ? '' : text);
  try {
    const live = Array.isArray(liveSecrets) ? liveSecrets : [];
    for (const v of live) {
      const s = String(v || '');
      if (s && s.length >= 8) out = out.split(s).join('[скрыто: ключ]');
    }
  } catch (e) {
    /* чистка не должна ронять запись */
  }
  out = out.replace(SECRET_VALUE_RE, '$1=[скрыто]');
  out = out.replace(BEARER_RE, '$1[скрыто]');
  out = out.replace(LICENSE_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(BS_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(UUID_RE, '[скрыто: id устройства]');
  out = out.replace(HEX32_RE, '[скрыто: похож на ключ]');
  out = out.replace(EMAIL_RE, '[скрыто: email]');
  out = out.replace(WIN_USER_RE, '$1[пользователь]');
  out = out.replace(HOME_USER_RE, '$1[пользователь]');
  return out;
}

function sha256Hex(str) {
  return crypto
    .createHash('sha256')
    .update(String(str == null ? '' : str), 'utf8')
    .digest('hex');
}

// Худший статус набора проверок: fail > warn > ok; skip не считается.
function worstStatus(checks) {
  const list = Array.isArray(checks) ? checks : [];
  if (list.some((c) => c && c.status === 'fail')) return 'fail';
  if (list.some((c) => c && c.status === 'warn')) return 'warn';
  if (list.some((c) => c && c.status === 'ok')) return 'ok';
  return 'unknown';
}

function isValidStatus(s) {
  return CHECK_STATUSES.includes(s);
}

// ---------- Проверки ----------
// deps:
//   now() -> Date
//   fetchText(url, timeoutMs) -> Promise<{ok, status, text}> (не бросает
//     исключений наружу — ошибки сети возвращает как {ok:false,status:0})
//   hasApiKey: boolean, checkApiKey() -> Promise<{ok, kind, message}>
//   lastRefresh: {ok:boolean, at:string} | null
//   accountId: number | null, snapshotBaseUrl: string
//   cacheStat() -> {exists:boolean, mtimeMs:number|null}
//   updateBaseUrl: string
//   licenseState() -> {activated:boolean, trialExpired:boolean, trialDaysLeft:number}
//   offlineFiles: [{path:string, label:string}], existsSync(path) -> boolean
//   widgetState() -> {enabled:boolean, alive:boolean} | null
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
  const fetchText =
    typeof d.fetchText === 'function'
      ? d.fetchText
      : async () => ({ ok: false, status: 0, text: '' });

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
          'Wargaming отвечает — последнее обновление ' +
            new Date(d.lastRefresh.at).toLocaleTimeString('ru-RU') +
            '.',
        );
      } else {
        const kc = await checkKey(d);
        push('wg-api', kc.status, kc.detail);
      }
    } else {
      const kc = await checkKey(d);
      push('wg-api', kc.status, kc.detail);
    }
  } catch (e) {
    push('wg-api', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }

  // 2. Снимки статистики (периоды 7/30 дней).
  try {
    if (!d.accountId) {
      push('snapshots', 'skip', 'Аккаунт не выбран — снимок не к чему привязать.');
    } else if (!d.snapshotBaseUrl) {
      push('snapshots', 'skip', 'Адрес снимков не настроен.');
    } else {
      const r = await fetchText(
        String(d.snapshotBaseUrl).replace(/\/?$/, '/') + d.accountId + '.json',
        8000,
      );
      if (!r.ok) {
        push(
          'snapshots',
          'warn',
          'Не удалось загрузить снимок с сервера — периоды считаются по локальным данным.',
        );
      } else {
        let updatedAt = null;
        try {
          const j = JSON.parse(r.text);
          updatedAt = j.updated_at || j.updatedAt || null;
        } catch (e) {
          /* не JSON */
        }
        if (!updatedAt) {
          push('snapshots', 'warn', 'Снимок загружен, но без даты обновления.');
        } else {
          const ageH = (now().getTime() - new Date(updatedAt).getTime()) / 3600000;
          if (Number.isFinite(ageH) && ageH >= 0 && ageH < 48)
            push(
              'snapshots',
              'ok',
              'Снимок свежий — от ' + new Date(updatedAt).toLocaleString('ru-RU') + '.',
            );
          else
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
          'Канал обновлений недоступен — проверка новых версий не пройдёт.',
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
    else if (lic.activated) push('licence', 'ok', 'PRO активен на этом ПК.');
    else if (lic.trialExpired)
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

  // 7. Виджет.
  try {
    const w = typeof d.widgetState === 'function' ? d.widgetState() : null;
    if (!w || !w.enabled) push('widget', 'skip', 'Виджет не включён.');
    else if (w.alive) push('widget', 'ok', 'Окно виджета живо.');
    else
      push('widget', 'warn', 'Окно виджета не отвечает — попробуйте свернуть и развернуть виджет.');
  } catch (e) {
    push('widget', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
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
      detail: r.message || 'Ключ действителен — Wargaming принял application_id.',
    };
  return { status: 'fail', detail: (r && r.message) || 'Ключ неверный или Wargaming не отвечает.' };
}

// ---------- Отчёты ----------
// Форма отчёта — та же, что ждёт Worker blitz-stats-error-reports:
// kind, app, version, platform, arch, installId (только SHA-256),
// sentAt, error (только kind=error), diagnostics, counters,
// logTail (только kind=error, максимум 50 строк, чищеные).
function validateReport(report) {
  const problems = [];
  const r = report || {};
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
  if (!r.counters || typeof r.counters !== 'object') problems.push('counters');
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
    if (r.logTail !== undefined && !Array.isArray(r.logTail)) problems.push('logTail');
  }
  return problems;
}

function buildReport(opts) {
  const o = opts || {};
  const liveSecrets = Array.isArray(o.liveSecrets) ? o.liveSecrets : [];
  const scrub = (t) => scrubText(t, liveSecrets);
  const diagnostics = (Array.isArray(o.diagnostics) ? o.diagnostics : []).map((c) => ({
    id: String(c.id || ''),
    title: String(c.title || ''),
    status: isValidStatus(c.status) ? c.status : 'fail',
    detail: scrub(c.detail || ''),
    checkedAt: String(c.checkedAt || ''),
  }));
  const report = {
    kind: o.kind === 'work' ? 'work' : 'error',
    app: 'blitz-stats',
    version: String(o.version || ''),
    platform: String(o.platform || ''),
    arch: String(o.arch || ''),
    installId: String(o.installId || ''),
    sentAt: new Date().toISOString(),
    diagnostics,
    counters: {
      battlesSeen: Number(o.counters && o.counters.battlesSeen) || 0,
      refreshes: Number(o.counters && o.counters.refreshes) || 0,
      errors: Number(o.counters && o.counters.errors) || 0,
      uptimeSec: Number(o.counters && o.counters.uptimeSec) || 0,
    },
  };
  if (report.kind === 'error') {
    const e = o.error || {};
    report.error = {
      name: scrub(e.name || 'Error').slice(0, 120),
      message: scrub(e.message || 'неизвестная ошибка').slice(0, 2000),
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
      md = JSON.parse(scrub(JSON.stringify(o.masteryDiag)));
    } catch (e) {
      md = null;
    }
    if (md && typeof md === 'object') {
      if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
        try {
          delete md.batches;
        } catch (e) {}
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
          try {
            delete md.shape;
          } catch (e) {}
        }
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) md = null;
      }
      if (md) report.masteryDiag = md;
    }
  }
  const problems = validateReport(report);
  if (problems.length) return { ok: false, problems };
  const bytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
  if (bytes > MAX_REPORT_BYTES) {
    // Урезаем хвост лога и стек до лимита, затем перепроверяем.
    if (report.logTail) report.logTail = report.logTail.slice(-10);
    if (report.error) report.error.stack = (report.error.stack || '').slice(0, 2000);
    if (Buffer.byteLength(JSON.stringify(report), 'utf8') > MAX_REPORT_BYTES) {
      return { ok: false, problems: ['too-big'] };
    }
  }
  return { ok: true, report };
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
    this.items = [];
    this.loaded = false;
  }
  load() {
    if (this.loaded) return this.items;
    this.loaded = true;
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        const raw = this.fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed))
          this.items = parsed.filter((x) => x && typeof x === 'object').slice(-this.max);
      }
    } catch (e) {
      this.items = [];
    }
    return this.items;
  }
  saveSync() {
    try {
      if (!this.filePath) return false;
      this.fs.mkdirSync(require('node:path').dirname(this.filePath), { recursive: true });
      this.fs.writeFileSync(this.filePath, JSON.stringify(this.items), 'utf8');
      return true;
    } catch (e) {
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
    this.items.push(report);
    if (this.items.length > this.max) this.items = this.items.slice(-this.max);
    return this.saveSync();
  }
  clear() {
    this.items = [];
    this.loaded = true;
    return this.saveSync();
  }
  // Отправка по одному: отправленное удаляется, неотправленное остаётся.
  // sendFn(report) -> Promise<boolean>. Возвращает {sent, kept}.
  async flush(sendFn) {
    this.load();
    if (typeof sendFn !== 'function') return { sent: 0, kept: this.items.length };
    let sent = 0;
    const kept = [];
    for (const item of this.items) {
      let ok = false;
      try {
        ok = await sendFn(item);
      } catch (e) {
        ok = false;
      }
      if (ok) sent += 1;
      else kept.push(item);
    }
    this.items = kept.slice(-this.max);
    this.saveSync();
    return { sent, kept: this.items.length };
  }
}

module.exports = {
  ERROR_REPORT_URL_PLACEHOLDER,
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  MAX_MASTERY_DIAG_BYTES,
  CHECK_DEFS,
  CHECK_STATUSES,
  scrubText,
  sha256Hex,
  worstStatus,
  runDiagnostics,
  buildReport,
  validateReport,
  ReportQueue,
};
