// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
// diagnostics-core2.js — ядро самодиагностики (распил diagnostics.js 2672 строки, порция 1, 13 Dec 2026): CHECK_STATUSES, чистка секретов
// (scrubText/scrubObject), sha256Hex, отпечаток ошибки, worstStatus/isValidStatus и вердикты fetch/ИИ-шлюза вынесены дословно из
// diagnostics.js, без изменения поведения. diagnostics.js требует этот модуль и реэкспортирует публичную часть прежним API (===);
// isValidStatus/DEVICE_KEY_NAME_RE — внутренние для пары модулей, в публичный API не добавляются.

const crypto = require('node:crypto');
const LiveDiag = require('./live-diag230.js'); // 2.3.0 живая диагностика: пульс

const CHECK_STATUSES = Object.freeze(['ok', 'warn', 'fail', 'skip']);

const { scrubText, scrubObject, DEVICE_KEY_NAME_RE } = require('./diagnostics-scrub230.js');

function sha256Hex(str) {
  return crypto
    .createHash('sha256')
    .update(String(str == null ? '' : str), 'utf8')
    .digest('hex');
}

// ---------- Отпечаток ошибки (пакет 6б) ----------
// Стабильная сигнатура для дедупликации: тип + нормализованное сообщение + верхний фрейм стека. Нормализация убирает то, что меняется от
// повтора к повтору, но не меняет суть бага: числа (счётчики, id, время), содержимое кавычек (имена/значения), секреты (scrubText — заодно
// отпечаток не зависит от значения ключа), пути пользователя и номера строк (сдвиг кода при обновлении не плодит «новую» ошибку). Отпечаток
// живёт только локально: в отчёт он НЕ кладётся — приёмник отклоняет неизвестные поля (строгая схема).
function normalizeErrorMessage(message, liveSecrets) {
  // Вход режется до чистки: шторм не должен гонять scrub по мегабайтам.
  let rawMessage;
  try {
    rawMessage = String(message == null ? '' : message);
  } catch {
    rawMessage = '';
  }
  let out = scrubText(rawMessage.slice(0, 4000), liveSecrets);
  // Суффикс счётчика повторов из buildReport — не часть сути ошибки: иначе очередь не узнала бы дубль отчёта со счётчиком. ПА 2.2.8:
  // суффикс сигнатуры/класса из buildReport — не часть сути ошибки, иначе отпечаток зависел бы от версии и экрана. Он последний в message,
  // поэтому снимается первым, счётчик повторов — вторым.
  out = out.replace(/\s*\[сигнатура: [0-9a-f]{16}; класс: [a-z][a-z-]*\]\s*$/, '');
  out = out.replace(/\s*\[повторов подавлено: \d+\]\s*$/, '');
  // Разные маски секретов ([скрыто: ключ] / [скрыто]) — одна форма, иначе отпечаток зависел бы от того, был ли секрет в liveSecrets.
  out = out
    .replace(/\[скрыто[^\]]*\]/g, '[скрыто]')
    // scrubText на application_id=<живой ключ> даёт «[скрыто] ключ]»: хвост маски тоже не часть сути ошибки.
    .replace(/\[скрыто\](\s+[a-zа-я]+)+\]/gi, '[скрыто]');
  out = out.toLowerCase();
  out = out
    .replace(/'[^']*'/g, "'?'")
    .replace(/"[^"]*"/g, '"?"')
    .replace(/«[^»]*»/g, '«?»')
    .replace(/`[^`]*`/g, '`?`');
  // ИИ-мониторинг 2.3.0: ISO-дата/время целиком — не суть ошибки. Без этого час оставался в сигнатуре (05 vs 06) и одинаковая ошибка в
  // разное время плодила новые кластеры/отчёты вместо дедупа.
  out = out
    .replace(/\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(z|[+-]\d{2}:?\d{2})?/g, '<time>')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, '<time>');
  /* DH0814D16-ZF07 код HTTP/ошибки — суть сбоя, а не счётчик: 500 и 404
     не сливаются в один отпечаток; остальные числа маскируются как раньше. */
  const keepCodeZF07 = (label, digits) =>
    label + ' <code-' + digits.replace(/\d/g, (d) => 'abcdefghij'[+d]) + '>';
  out = out
    .replace(
      /\b(http(?:\/\d(?:\.\d)?)?|status(?: code)?|error code|code|код(?: ошибки)?|ошибка|статус)\s*[:=#]?\s*([1-5]\d\d)\b/g,
      (_m, label, digits) => keepCodeZF07(label, digits),
    )
    .replace(
      /\b([1-5]\d\d)\s+(internal server error|not found|forbidden|unauthorized|bad gateway|service unavailable|too many requests|bad request|conflict|gone|unprocessable entity|gateway timeout|method not allowed|not acceptable|request timeout|length required|precondition failed|payload too large|unsupported media type|not implemented|http version not supported)\b/g,
      (_m, digits, phrase) => keepCodeZF07(phrase, digits),
    );
  out = out.replace(/\b\d+(?:[.,]\d+)?\b/g, '#');
  out = out.replace(/\s+/g, ' ').trim();
  return out.slice(0, 300).replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
}

function topStackFrame(stack, liveSecrets) {
  let rawStack;
  try {
    rawStack = String(stack == null ? '' : stack);
  } catch {
    rawStack = '';
  }
  const lines = rawStack.split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (line?.indexOf('at ') !== 0) continue;
    const clean = scrubText(line, liveSecrets);
    // «at fnName (path/file.js:12:34)» / «at path/file.js:12:34».
    const m = clean.match(/^at\s+(?:([^\s(]+)\s+\()?(.+?)\)?$/);
    if (!m) continue;
    const fn = (m[1] || '').replace(/\d+/g, '#');
    let where = m[2] || '';
    where = where.replace(/:\d+(?::\d+)?$/, ''); // строка:колонка — вон
    const base = where.split(/[\\/]/).filter(Boolean).pop() || '';
    return (fn + ' ' + base.replace(/\d+/g, '#'))
      .trim()
      .slice(0, 160)
      .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
  }
  return '';
}

function errorFingerprint(err, liveSecrets) {
  const e = err || {};
  // KW12-230: бросающие getter'ы name/code/message/stack и toString не роняют отпечаток — поле честно отсутствует.
  const safeGet = (k) => {
    try {
      return e[k];
    } catch {
      return undefined;
    }
  };
  const safeStr = (v, fallback) => {
    try {
      return String(v == null || v === '' ? fallback : v);
    } catch {
      return fallback;
    }
  };
  // JH29-230: регистр name не плодит кластеры, code различает ошибки.
  const name = safeStr(safeGet('name'), 'Error')
    .slice(0, 120)
    .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */
    .toLowerCase();
  const rawCode = safeGet('code');
  const code =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? scrubText(
          String(rawCode)
            .slice(0, 120)
            .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
          liveSecrets,
        ).toLowerCase()
      : '';
  const rawMessage = safeGet('message');
  const message = normalizeErrorMessage(
    rawMessage != null && rawMessage !== '' ? safeStr(rawMessage, '') : safeStr(err, ''),
    liveSecrets,
  );
  const frame = topStackFrame(safeStr(safeGet('stack'), ''), liveSecrets);
  return sha256Hex(name + '|' + code + '|' + message + '|' + frame);
}

// Худший статус набора проверок = пульс живой диагностики: fail > warn > unknown > ok. skip/unknown никогда не зелёный: ok рядом с
// непроверенным — unknown, а не «всё хорошо».
function worstStatus(checks) {
  // П28MI28-MI09: бросающий элемент — битый статус (fail), не throw.
  const raw = Array.isArray(checks) ? checks : [];
  const list = [];
  let rawLen = 0;
  try {
    rawLen = Math.min(raw.length || 0, 10000);
  } catch {
    rawLen = 0;
  }
  for (let i = 0; i < rawLen; i += 1) {
    try {
      const c = raw[i];
      list.push(c && typeof c === 'object' ? { ...c, status: c.status } : c);
    } catch {
      list.push(null);
    }
  }
  // DH0106D17-ZLN32: битый статус — fail монотонно, warn его не маскирует.
  if (list.some((c) => !c || !isValidStatus(c.status))) return 'fail';
  return LiveDiag.pulse(list).state;
}

function isValidStatus(s) {
  return CHECK_STATUSES.includes(s);
}

// ---------- Проверки ----------
// deps инжектит main: now/fetchText (не бросает: HTTP — status>0, таймаут/сеть — {status:0,error}), ключ/аккаунт/кэш/канал/лицензия,
// widget/ui/layout/data/anomaly и секции подсистем 2.3.0 (screenshot/integrity/dataQuality/update/report State). Причина неудачного
// fetchText человеческим текстом (D3): HTTP-статус против таймаута против сети. Текст детерминирован (без времени и формулировок ОС) —
// сигнатура отчёта для дедупа приёмника стабильна.
function fetchFailReason(r) {
  const raw =
    r && typeof r.status === 'string' && /^\d+$/.test(r.status.trim())
      ? Number(r.status)
      : r?.status;
  // JX29-230: HTTP-статус — целое 100..599; 200.5/99999 не факт.
  const code = Number.isInteger(raw) && raw >= 100 && raw <= 599 ? raw : 0;
  if (code) return 'сервер ответил HTTP ' + code;
  if (r && r.error === 'timeout') return 'таймаут — сервер не ответил за 8 секунд';
  // П28LX28-MA09: невалидный статус (200.5/999/строка-мусор) — не доказательство недохода; честно «причина неизвестна». Статус 0/нет статуса — прежняя сеть.
  if (r && r.status != null && r.status !== 0 && r.status !== '0')
    return 'причина неизвестна — корректного HTTP-статуса нет';
  return 'сеть недоступна — запрос не дошёл до сервера';
}

// Вердикт probe ИИ-шлюза (GET /health): та же честность, что у приёмника отчётов, — зелёный только по доказанному здоровью.
function gatewayVerdict(r) {
  // JH35-230: статус строкой '200' — тот же HTTP 200, не fail.
  const code =
    r && typeof r.status === 'number'
      ? r.status
      : r && typeof r.status === 'string' && /^\d+$/.test(r.status.trim())
        ? Number(r.status)
        : 0;
  // JX12-230: 204 без тела здоровье не доказывает (как 200 без ok).
  if (code === 204)
    return {
      status: 'warn',
      detail: 'ИИ-шлюз ответил HTTP 204 без подтверждения здоровья — здоровье не доказано.',
    };
  if (code === 200) {
    let parsed = null;
    try {
      parsed = r.text ? JSON.parse(String(r.text).replace(/^\uFEFF/, '')) : null;
    } catch (_e) {
      parsed = null;
    }
    if (parsed && parsed.ok === true)
      return { status: 'ok', detail: 'ИИ-шлюз отвечает (HTTP 200, ok=true).' };
    if (parsed && parsed.ok === false)
      return { status: 'fail', detail: 'ИИ-шлюз ответил, что нездоров (HTTP 200, ok=false).' };
    return {
      status: 'warn',
      detail: 'ИИ-шлюз ответил HTTP 200 без подтверждения {ok:true} — здоровье не доказано.',
    };
  }
  if (code === 405)
    return {
      status: 'warn',
      detail: 'ИИ-шлюз отвечает (HTTP 405 на проверку), здоровье не доказано.',
    };
  return {
    status: 'fail',
    detail: 'ИИ-шлюз недоступен (' + fetchFailReason(r) + ') — работает локальный разбор.',
  };
}

// П28LK28-LN02: проверка канала обновлений судит файл канала ЭТОГО
// пользователя (beta.yml у бета-канала, latest-linux.yml и т.п. — имя
// из currentUpdateChannelFileName в main), а не всегда latest.yml:
// зелёный stable при мёртвом beta врал в обе стороны. Имя — только из
// allowlist формы updater'а, чужой путь в fetch не уходит.
async function updateChannelCheck(d, fetchText, push, verdict) {
  if (!d.updateBaseUrl) {
    push('update-channel', 'skip', 'Адрес канала обновлений не настроен.');
    return;
  }
  const channelFile = d.updateChannelFileName == null ? 'latest.yml' : d.updateChannelFileName;
  if (!/^(latest|beta)(-linux(-[a-z0-9]+)?|-mac)?\.yml$/.test(channelFile)) {
    push(
      'update-channel',
      'fail',
      'Имя файла канала обновлений некорректно — проверка новых версий не пройдёт.',
    );
    return;
  }
  const base = String(d.updateBaseUrl).replace(/\/$/, '');
  const yml = await fetchText(base + '/' + channelFile, 8000);
  // HG03-230: структурный вердикт тела канала — core7 (паритет web + пин репозитория).
  const chan = verdict(yml?.text);
  const staging = chan.staging;
  if (yml?.ok !== true || typeof yml.text !== 'string' || !chan.version) {
    /* DH0106D17-ZLN33 ok только boolean */
    // GM10: HTML с 'version:' — не канал
    push(
      'update-channel',
      'fail',
      'Канал обновлений недоступен (' +
        (yml && yml.ok === true ? 'ответ без версии' : fetchFailReason(yml)) +
        '; файл ' +
        channelFile +
        ') — проверка новых версий не пройдёт.',
    );
    return;
  }
  if (chan.structuralOk !== true) {
    push(
      'update-channel',
      'fail',
      'Канал (' + channelFile + '): нет .exe нашего репозитория той же версии или sha512.',
    );
    return;
  }
  // П27HT-YP07: подпись проверяется и при staging<100 — поэтапный
  // warn не прячет отсутствующую/битую подпись канала.
  const sig = await fetchText(base + '/' + channelFile + '.sig', 8000);
  // JH11-230: подпись — канонический base64 64 байт (Ed25519), мусорный .sig не даёт ok «подпись есть».
  const sigText = sig && typeof sig.text === 'string' ? sig.text.trim() : '';
  const sigShapeOk = /^[A-Za-z0-9+/]{86}==$/.test(sigText);
  const staged = staging != null && staging < 100;
  // П22CHAN232: криптопроверка здесь же по скачанным yml+подписи, не «при загрузке».
  let cryptoOk = null;
  if (sig && sig.ok === true && sigShapeOk && typeof d.verifyChannelText === 'function') {
    try { const v = d.verifyChannelText(yml.text, sigText); cryptoOk = !!(v && v.ok === true); } catch (_e) { cryptoOk = false; if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); }
  }
  if (cryptoOk === false) { push('update-channel', 'fail', 'Подпись канала обновлений не сошлась криптографически — обновление остановлено.'); return; }
  if (sig && sig.ok === true && sigShapeOk && staged)
    push(
      'update-channel',
      'warn',
      'Канал (' +
        channelFile +
        '): версия выходит поэтапно (staging ' +
        staging +
        '%), подпись есть.',
    );
  else if (sig && sig.ok === true && sigShapeOk)
    push(
      'update-channel',
      'ok',
      'Канал обновлений доступен (' +
        channelFile +
        '), подпись проверена криптографически' + (cryptoOk === true ? ' и сошлась.' : ' при загрузке.')
    );
  else
    push(
      'update-channel',
      'warn',
      'Канал обновлений доступен (' +
        channelFile +
        ')' +
        (staged ? ', версия выходит поэтапно (staging ' + staging + '%)' : '') +
        ', но подпись ' +
        channelFile +
        '.sig отсутствует или не той формы — обновление может не пройти проверку.',
    );
}

// Ф39-A: scrubErr — канон дедупа Ф38 (replay-stream230/section-a12-main);
// дом здесь, а не в diagnostics-scrub230: тот у byteCap, рост запрещён.
function scrubErr(e) {
  let s = '';
  try {
    s = String(e?.message ? e.message : e == null ? '' : e).slice(0, 2000);
  } catch (_e) {
    s = 'неизвестная ошибка';
  }
  return s
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(
      /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*(?:[:=]|->|=>)|\s+is\s|\s))([A-Za-z0-9_-]{0,64}(?:authorization|access[-_]?token|refresh[-_]?token|api[-_]?key|apiToken|token|secret|password|passwd|pwd|hwid|session|application[-_]?id|licen[cs]e[-_]?key|cookie|bearer|jwt|auth|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*["']?|\s+is\s+|\s+)(?:bearer\s+)?[^\s"',;\]}]+/gi, // KX15-230
      '$1=[скрыто]',
    )
    .replace(/\bBearer\s+\S+/gi, 'Bearer [скрыто]')
    .slice(0, 500);
}
module.exports = {
  CHECK_STATUSES,
  updateChannelCheck,
  scrubText,
  scrubObject,
  sha256Hex,
  normalizeErrorMessage,
  topStackFrame,
  errorFingerprint,
  worstStatus,
  isValidStatus,
  fetchFailReason,
  gatewayVerdict,
  DEVICE_KEY_NAME_RE,
  scrubErr, // Ф39-A канон дедупа Ф38
};
