// ai-monitoring-core230.js — 2.3.0: чистая часть ИИ-мониторинга
// (константы тяжести, scrub секретов, нормализация/сигнатура ошибки,
// вердикт целостности, поиск утечек, proof-скелет), вынесено из
// ai-monitoring230.js ради ratchet ≤600 строк дословно, без изменения
// поведения. ai-monitoring230.js реэкспортирует публичную часть,
// публичный API ai-monitoring230 не изменился.
const crypto = require('node:crypto');

const MAX_CLUSTERS = 200;
const ANALYZE_COOLDOWN_MS = 30 * 60 * 1000;
const FLAP_WINDOW_MS = 60 * 60 * 1000;
const FLAP_TRANSITIONS = 3;
const PERSISTENT_RUNS = 3;
// Тяжесть класса инцидента (automation.js): целостность/краш — критично,
// ключ/лицензия/обновление — высоко, сеть/API — средне.
const CLASS_SEVERITY = Object.freeze({
  integrity: 'critical',
  crash: 'critical',
  key: 'high',
  licence: 'high',
  update: 'high',
  network: 'medium',
  api: 'medium',
  unknown: 'low',
});
const SEVERITY_RANK = Object.freeze({ critical: 0, high: 1, medium: 2, low: 3, info: 4 });
const CHECK_SEVERITY = Object.freeze({
  integrity: 'critical',
  'offline-assets': 'critical',
  store: 'high',
  licence: 'high',
  'wg-api': 'high',
  'update-channel': 'high',
  internet: 'medium',
  snapshots: 'medium',
  data: 'medium',
  anomalies: 'medium',
  'wg-fields': 'medium',
  'ai-gateway': 'low',
  ai: 'low',
});
const SCREEN_SET = new Set(['main', 'widget', 'settings', 'welcome', 'unknown']);
// KG21: снаружи allowlist неизменяем — только чтение.
const SCREEN_ALLOWLIST = Object.freeze({
  has: (v) => SCREEN_SET.has(v),
  get size() {
    return SCREEN_SET.size;
  },
  [Symbol.iterator]: () => SCREEN_SET[Symbol.iterator](),
});

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function safe(fn, fallback) {
  try {
    return fn();
  } catch (_e) {
    return fallback;
  }
}
function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function cap(text, max) {
  let raw = '';
  try {
    raw = String(text == null ? '' : text);
  } catch {
    raw = '';
  }
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!(max > 0)) return '';
  let out = s.length > max ? s.slice(0, max) : s;
  if (/[\ud800-\udbff]$/.test(out)) out = out.slice(0, -1); // KG22
  return out;
}
// IW23/IW28/IW29: свой scrub поверх инжектированного — класс,
// provider и внешние инциденты не должны нести секрет, даже если
// вызывающий scrub его пропустил или classify вернул мусор.
/* DH2226D16-ZJR01..ZJR06: подписи, которые объектная форма и клиентский
   scrub уже скрывали, а текстовая/серверная — нет: webhook/hookUrl и
   privateKeyPem любым разделителем (включая пробел), ssid/wifiSsid,
   составные гео-имена и gps-пара, homeAddress/birthDate текстом,
   Digest-поля response/cnonce/opaque и пунктуационные разделители
   ~/# у подписей секретов. Статусное слово после подписи — проза
   диагностики, сохраняется. Паритет exe+web+воркер приёмника. */
function hideLabelledZJR230(out) {
  const statusZJR =
    /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|accepted|rejected|locked|blocked|active|inactive|valid|correct|wrong|changed|saved|stored|entered|shown|visible|hidden|enabled|disabled|received|sent|done|complete|completed|pending|timeout|ok|true|false|yes|no|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
  const keepZJR = (v) =>
    statusZJR.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0]
        .replace(/[.,;]+$/, ''),
    );
  const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '[скрыто]');
  return out
    .replace(
      /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi,
      hideZJR,
    ) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
    .replace(
      /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:home|residential|postal|street|mailing)[-_ ]?address)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n;]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    );
}
function scrubSecretsText(text) {
  let t = '';
  try {
    t = String(text == null ? '' : text);
  } catch {
    t = '';
  }
  return hideLabelledZJR230(
    // biome-ignore format: компактная цепочка класса секретов
    t
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3[скрыто]')
      .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|wg|wargaming|api|ssh)){0,2})(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3[скрыто]')
      .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') // ПDH0426D16-UZ02/UZ05 sweep поверхности мониторинга
      .replace(/\bauthorization\s*[:=]\s*(?:basic|bearer|digest)\s+\S+/gi, 'authorization=[скрыто]')
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:api[_-]?key|application[_-]?id|access[_-]?token|apiToken|privateKey|private[_-]?key|secretKey|token|password|secret|auth|bearer|licen[cs]e(?:[_-]?key)?|cookie|session|jwt|hwid|hardware[-_ ]?id|key)[A-Za-z0-9_-]{0,64})["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi, // KX03-230: префиксные ключи и JSON-форма
        '$1=[скрыто]',
      )
      // KH22-230: Basic, token-пробел, пароль — формы секрета.
      .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[скрыто]')
      .replace(/(?:пароль|токен|секрет)\s*[:=]\s*\S+/gi, '[скрыто]')
      .replace(
        /\b(token|secret|password|api[_-]?key|application[_-]?id|licen[cs]e)\s+(?=[A-Za-z0-9_-]{8,}\b)(?=\S*\d)\S+/gi,
        '$1 [скрыто]',
      )
      .replace(/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}\b/g, '[скрыто]')
      .replace(/\b[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\b/g, '[скрыто]')
      .replace(/\bBS-[A-Za-z0-9-]{8,}\b/gi, '[скрыто]'),
  ); // DH2226D16-ZJR sweep
}

// Нормализация для сигнатуры: scrub секретов вызывающего + вырезание
// времён/дат/чисел/путей/hex — одинаковая ошибка в разное время и с
// разными числами даёт один кластер, а не спам новых.
function normalizeForFingerprint(text, scrub) {
  let out =
    typeof scrub === 'function' ? safe(() => scrub(text), String(text || '')) : String(text || '');
  out = scrubSecretsText(out)
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g, '<time>')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, '<time>')
    .replace(/[A-Za-z]:\\[^\s"']+/g, '<path>')
    .replace(/\/(?:home|Users|root|tmp|var|etc|opt|usr)\/[^\s"']+/g, '<path>') // KG36
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b[0-9a-f]{16,}\b/gi, '<hex>')
    .replace(/\b\d+(?:[.,]\d+)?\b/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  return out.slice(0, 300).replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
}

function eventSignature(err, scrub) {
  const e = isObj(err) || err instanceof Error ? err : {};
  const name = cap(normalizeForFingerprint(safe(() => e.name, '') || 'Error', scrub), 80); // KG35
  const message = normalizeForFingerprint(
    safe(() => e.message, '') || safe(() => String(err || ''), ''),
    scrub,
  ); // KG23
  return sha256Hex(name + '|' + message);
}

function severityOf(cls, fatal, count) {
  if (fatal === true) return 'critical'; // KG34: 'false' строкой — не fatal
  const key = typeof cls === 'string' ? cls.trim().toLowerCase() : '';
  const norm = key === 'license' ? 'licence' : key;
  let sev = Object.hasOwn(CLASS_SEVERITY, norm) ? CLASS_SEVERITY[norm] : 'low';
  // Частый повтор поднимает тяжесть на ступень: 50+ одинаковых medium —
  // уже high, а не фон.
  if ((count || 0) >= 50 && sev === 'medium') sev = 'high';
  if ((count || 0) >= 50 && sev === 'low') sev = 'medium';
  return sev;
}

// Статус целостности из integrity.js (main: integrityStateForUi) —
// только чтение статуса, хэши/ремонт здесь не повторяются.
function integrityVerdict(state) {
  const s = isObj(state) ? state : null;
  const badRaw = s ? safeGet(s, 'badCount') : null;
  const bad = Number.isInteger(badRaw) && badRaw >= 0 ? badRaw : null;
  const repairRunning = s ? safeGet(s, 'repairRunning') === true : false;
  const manifestMissing = s ? safeGet(s, 'manifestMissing') === true : false;
  const repairNeedsRestart = s ? safeGet(s, 'repairNeedsRestart') === true : false;
  // IW32: badCount>0 — fail всегда; идущий ремонт его не маскирует
  // в warn (иначе битые файлы выглядят «почти нормой»).
  const rows = [
    [
      bad > 0,
      'fail',
      'Повреждённых или пропавших файлов: ' + bad + (repairRunning ? ' (ремонт идёт)' : '') + '.',
      'Запустите восстановление на экране диагностики — докачаются и заменятся только сломанные файлы, настройки не трогаются.',
    ],
    [
      // JE21: отсутствие манифеста ремонт не маскирует в warn.
      manifestMissing,
      'unknown',
      'Манифест целостности отсутствует — файлы сверить не с чем.',
      'Переустановите приложение поверх с сайта — манифест вернётся, настройки сохранятся.',
    ],
    [
      repairRunning,
      'warn',
      'Идёт ремонт повреждённых файлов.',
      'Дождитесь конца ремонта и не закрывайте приложение.',
    ],
    [
      repairNeedsRestart,
      'warn',
      'Ремонт подготовлен и ждёт перезапуска.',
      'Перезапустите приложение — подготовленные файлы применятся при старте.',
    ],
    // JE21: ok только по доказанному badCount=0; repairDone при
    // неизвестном badCount — не доказательство.
    [bad === 0, 'ok', 'Все файлы совпадают с подписанным манифестом.', ''],
  ];
  const hit = s && rows.find((r) => r[0]);
  if (hit)
    return { state: hit[1], badCount: hit[1] === 'ok' ? 0 : bad, detail: hit[2], action: hit[3] };
  return {
    state: 'unknown',
    badCount: bad,
    detail: 'Целостность файлов ещё не проверялась.',
    action: 'Запустите проверку целостности на экране диагностики.',
  };
}

// Поиск утечек в готовом теле: живые секреты вызывающего + очевидные
// формы (почта, лицензионный ключ, Bearer, application_id=...). Это
// последний рубеж перед сетью, а не замена allowlist/scrub.
const LEAK_RES = [
  /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}\b/,
  /\b[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\b/,
  /\bBS-[A-Za-z0-9-]{8,}\b/i,
  /Bearer\s+[A-Za-z0-9._-]{8,}/i,
  // KH23-230: Basic, license:, hex32, sk-, private_key, пароль, applicationId.
  /\bBasic\s+[A-Za-z0-9+/=_-]{8,}/i,
  /(?<![A-Za-z0-9_-])licen[cs]e(?:[_-]?key)?["']?\s*[:=]\s*["']?[^\s"',;&}]{4,}/i,
  /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/i,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{8,}/,
  /(?<![A-Za-z0-9_-])(?:private[_-]?key|application[_-]?id)["']?\s*[:=]\s*["']?[^\s"',;&}]{4,}/i,
  /(?:пароль|токен|секрет)\s*[:=]\s*\S{4,}/i,
  /["']?(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])[A-Za-z0-9_-]{0,64}(?:application_id|api[_-]?key|apiToken|access[_-]?token|privateKey|secretKey|password|secret|auth|bearer|token|cookie|[A-Za-z0-9]session|session[-_]?id|jwt|hwid|hardware[-_ ]?id|key)[A-Za-z0-9_-]{0,64}["']?\s*[:=]\s*["']?(?!\[скрыто)[^\s"',;&]{4,}/i, // KG25 + KX03-230: префиксные ключи, sessionBattles жив
];
function findSecretLeaks(value, liveSecrets) {
  // IW18/IW19/IW20: JSON.stringify падает на circular/BigInt и
  // экранирует секрет — собираем строки обходом с защитой от
  // циклов/геттеров и проверяем сырую и экранированную формы.
  const parts = [];
  const valuesOnly = []; // KG32
  const seen = new Set();
  let budget = 5000;
  // JE18: недосканированное тело — не «чисто», а блокировка:
  // секрет за depth/капом ключей/бюджета не даёт false-green.
  let scanIncomplete = false;
  let secretKeyPresent = false;
  const SECRET_KEY_RE =
    /^(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)$)[A-Za-z0-9_-]{0,64}(?:application_id|api[_-]?key|apiToken|access[_-]?token|privateKey|secretKey|password|secret|auth|bearer|token|cookie|[A-Za-z0-9]session|session[-_]?id|jwt|hwid|hardware[-_ ]?id|key)[A-Za-z0-9_-]{0,64}$/i; // KX03-230
  const walk = (v, depth, secretKey) => {
    if (budget-- <= 0 || depth > 8) {
      scanIncomplete = true;
      return;
    }
    if (typeof v === 'string') {
      if (v.length > 100000) scanIncomplete = true;
      // JE19: значение под секретным ключом — утечка независимо от
      // длины/flip-getter: ключ в теле отправки недопустим.
      if (secretKey && v && !v.startsWith('[скрыто')) secretKeyPresent = true;
      parts.push(v.slice(0, 100000));
      valuesOnly.push(v.slice(0, 100000));
      // KG19: значение-массив/объект под секретным ключом — та же утечка.
      if (secretKey) parts.push(secretKey + '=' + v.slice(0, 100000));
      return;
    }
    if (typeof v === 'number' || typeof v === 'bigint' || typeof v === 'boolean') {
      if (secretKey) secretKeyPresent = true;
      parts.push(String(v));
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (seen.has(v)) return;
    seen.add(v);
    // KG33: Buffer/Map/Set/Error — содержимое тоже тело утечки.
    if (Buffer.isBuffer(v)) {
      parts.push(v.toString('utf8').slice(0, 100000));
      return;
    }
    if (v instanceof Error) {
      parts.push(String(safeGet(v, 'name') || ''), String(safeGet(v, 'message') || ''));
    }
    if (v instanceof Map || v instanceof Set) {
      try {
        for (const item of v) {
          if (Array.isArray(item)) {
            walk(item[0], depth + 1, secretKey);
            walk(item[1], depth + 1, secretKey);
          } else walk(item, depth + 1, secretKey);
        }
      } catch (_e) {
        return null;
      }
      return;
    }
    let keys = [];
    try {
      keys = Reflect.ownKeys(v); // KG33: non-enumerable и Symbol-ключи
    } catch {
      return null;
    }
    if (keys.length > 1000) scanIncomplete = true;
    for (const k of keys.slice(0, 1000)) {
      const val = safeGet(v, k);
      if (typeof k === 'string') {
        parts.push(k);
        if (typeof val === 'string' || typeof val === 'number' || typeof val === 'bigint') {
          parts.push(k + '=' + String(val).slice(0, 100000));
        }
      } else parts.push(String(k));
      walk(val, depth + 1, typeof k === 'string' && SECRET_KEY_RE.test(k) ? k : secretKey);
    }
  };
  walk(value, 0);
  const body = parts.join('\n');
  const unescaped = body
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\\/g, '\\');
  const leaks = [];
  const secrets = (() => {
    try {
      return Array.isArray(liveSecrets) ? liveSecrets.slice(0, 1000) : [];
    } catch {
      return [];
    }
  })(); /* ZLR07/ZLR08 */
  const compact = valuesOnly.join(''); // KG32: секрет, разрезанный по полям
  const bodyLowZLR = body.toLowerCase();
  const unescapedLowZLR = unescaped.toLowerCase();
  const compactLowZLR = compact.toLowerCase();
  for (const sec of secrets) {
    if (typeof sec !== 'string' || sec.length < 4) continue;
    // ZLR08: живой секрет длиннее капа гибкой формы не строит regex по
    // каждому символу (переполнение стека) и не даёт false-green:
    // точные формы проверяются, гибкая честно помечается неполной.
    if (sec.length > 8192) scanIncomplete = true;
    const esc = JSON.stringify(sec).slice(1, -1);
    const buf = Buffer.from(sec, 'utf8');
    const forms = [
      sec,
      esc,
      buf.toString('base64'),
      buf.toString('base64url'),
      buf.toString('hex'),
    ];
    const core230 = sec.length > 8192 ? '' : sec.replace(/[^A-Za-z0-9]/g, '');
    const flex230 =
      core230.length >= 8 && core230.length <= 256
        ? new RegExp(
            '(?<![A-Za-z0-9])' + core230.split('').join('[\\s\\-_]*') + '(?![A-Za-z0-9])',
            'i',
          )
        : null; /* DH1814D16-ZGI06 ZLR08 кап гибкой формы */
    if (
      forms.some(
        (form) =>
          form &&
          form.length <=
            Math.max(bodyLowZLR.length, unescapedLowZLR.length, compactLowZLR.length) &&
          (bodyLowZLR.includes(form.toLowerCase()) ||
            unescapedLowZLR.includes(form.toLowerCase()) ||
            compactLowZLR.includes(form.toLowerCase())),
      ) ||
      (flex230 && (flex230.test(body) || flex230.test(unescaped)))
    ) {
      /* DH1814D16-ZGI06 */
      leaks.push('live-secret');
    }
  }
  for (const re of LEAK_RES) {
    if (re.test(body) || re.test(unescaped)) leaks.push('pattern:' + re.source.slice(0, 24));
  }
  if (scanIncomplete) leaks.push('scan-incomplete');
  if (secretKeyPresent) leaks.push('secret-key');
  return leaks;
}

// Регрессионный proof-скелет из кластера: детерминированный, без секретов.
function regressionProofSkeleton(cluster) {
  const c = isObj(cluster) ? cluster : {};
  // IW21: fingerprint/class/sample — данные, не код: в скелет
  // попадают только hex-отпечаток, токен класса и JSON-строки.
  const fpRaw = safeGet(c, 'fingerprint');
  const fp = typeof fpRaw === 'string' && /^[0-9a-f]{16,64}$/i.test(fpRaw) ? fpRaw : 'unknown';
  const clsRaw = safeGet(c, 'class');
  const cls =
    typeof clsRaw === 'string' && /^[a-z][a-z0-9_-]{0,40}$/i.test(clsRaw) ? clsRaw : 'unknown';
  const sample = JSON.stringify({
    name: cap(scrubSecretsText(safeGet(c, 'sampleName') || 'Error'), 80),
    message: cap(scrubSecretsText(safeGet(c, 'sampleMessage') || ''), 300),
  });
  return `// Регрессионный proof кластера ${fp.slice(0, 16)} (класс: ${cls}).
'use strict';
const path = require('node:path');
const SRC = process.env.BLITZ_SRC || path.join(__dirname, '..', '..', 'blitz-stats-exe-v2', 'src-build');
const M = require(path.join(SRC, 'ai-monitoring230.js'));
const mon = M.createMonitor({});
const sample = ${sample};
const a = mon.observeError(sample, {});
const b = mon.observeError(sample, {});
let fail = 0;
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fail += 1; }
ok(a.isNew === true, 'кластер создаётся');
ok(b.isNew === false && b.cluster.count === 2, 'повтор дедуплицируется в тот же кластер');
// TODO после фикса причины: сценарий воспроизведения + assert, что ошибка не возникает.
process.exit(fail ? 1 : 0);
`;
}

module.exports = Object.freeze({
  MAX_CLUSTERS,
  ANALYZE_COOLDOWN_MS,
  FLAP_WINDOW_MS,
  FLAP_TRANSITIONS,
  PERSISTENT_RUNS,
  CLASS_SEVERITY,
  SEVERITY_RANK,
  CHECK_SEVERITY,
  SCREEN_ALLOWLIST,
  isObj,
  safe,
  safeGet,
  cap,
  scrubSecretsText,
  normalizeForFingerprint,
  eventSignature,
  severityOf,
  integrityVerdict,
  findSecretLeaks,
  regressionProofSkeleton,
});
