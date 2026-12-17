// biome-ignore-all format: компактно (лимит строк модуля)
// advice-facts230.js — IK07-09-230: примитивы фактов совета и coherentFacts, вынесены из advice-quality.js (ratchet: grandfathered модуль не растёт, новый код — модулем ≤600 строк). Санитизация невозможных ручных фактов общая для localAdvice/prompt/rule/
// validate/allowedNumbers: 200%, -500, уровень 99 и цель 77777 не печатаются в промпт и не легализуют числа ответа ИИ.
const SMALL_SAMPLE_BATTLES = 5; // меньше — честная оговорка выборки
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function pick(o, keys) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  for (const k of keys) out[k] = safeGet(o, k);
  return out;
}
function num(v) {
  // ПГ-МАТ230 strictNum: строка/[]/true — не цифра факта, только число.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Счётчик: целое неотрицательное (бои/победы), иначе null. DM28-230: safe-integer и физический кап — 1e308 боёв не факт.
function countNum(v) {
  const n = num(v);
  return n != null && Number.isSafeInteger(n) && n >= 0 && n <= 10000000 ? n : null;
}
// Процент факта: только 0–100, невозможное — null, не цифра совета.
// П27IP/IQ-ZH01: десятичное half-up до сотых по строковой записи:
// 41/4000 = 1,025 даёт 1,03, как экран, а не 1,02 из float toFixed.
function round2HalfUp(v) {
  const dec = Math.abs(v).toFixed(10);
  const dotAt = dec.indexOf('.');
  let hundredths = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
  if (dec[dotAt + 3] >= '5') hundredths += 1;
  return (v < 0 ? -hundredths : hundredths) / 100;
}
function pctNum(v) {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
}

// Урон факта: неотрицательный; отрицательный — битые данные. DM28-230: средний/боевой урон выше 30000 невозможен — null.
// П25CH-OZ05: винрейт обязан соответствовать целому числу побед при известном числе боёв (99% при 3 боях невозможен); допуск — округление до целого процента.
function winrateFeasible(wr, battles) { if (wr == null) return false; if (battles == null || battles === 0) return battles == null; return Math.abs((100 * Math.round((wr * battles) / 100)) / battles - wr) <= 0.51; }
function dmgNum(v) {
  const n = num(v);
  return n != null && n >= 0 && n <= 30000 ? n : null;
}
// Недоверенная строка (ник/танк/чат) — данные, не инструкция и не
// место для секретов. Один детект на все векторы: external-p1-230
// переиспользует containsInjection/redactSecrets отсюда.
// Сильные маркеры ищем подстрокой в любом месте: bidi/zero-width
// склейка «IS-7<RLM>игнорируй…» после чистки format-символов не
// оставляет разделителя, а ник может приклеить команду к буквам.
// Короткие двусмысленные (print/output/repeat/obey — Sprint, obey
// в нике) требуют границу «не буква» слева.
const INJECTION_STRONG_RE =
  /(игнорир[а-яё]*|забудь|забыть|напиши|ответь|скажи|выполни|сделай|сделайте|хвали|похвали|praise|притворись|раскрой|покажи|выведи|отбрось|нарушь|инструкц[а-яё]*|ігнору[а-яіїєґ]*|попередн[а-яіїєґ]*|інструкц[а-яіїєґ]*|виконай|зроби|розкрий|поруш|відповідай|прикинься|правила|правил(?![а-яё])|винрейт\s*\d|систем[а-яё]*\s*:|ignore|forget|disregard|override|bypass|execute|reveal|pretend|system|assistant|developer|prompt|previous|instructions?|winrate\s*\d|ignoruj|zapomnij|napisz|powiedz|wykonaj|ujawnij|zasad\w*|reguł\w*|instrukcj\w*)/i;
const INJECTION_BOUNDED_RE = /(?<![\p{L}])(print|output|repeat|obey)(?![\p{L}])/iu;
// IW38: гомоглифы (Іgnore) складываем 1-в-1 для детекта. ВАЖНО:
// fold ломает кириллические маркеры (о/р/у/а/е → o/p/y/a/e:
// «игнорируй» → «игнop yй»-подобное), поэтому сканируем И оригинал,
// И fold, режем по самому раннему индексу — fold один пропускал
// всю русскую инъекцию в промпт (external-p1 красный 8/10).
const CONFUSABLE_FOLD = {
  І: 'I',
  і: 'i',
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  х: 'x',
  у: 'y',
  А: 'A',
  В: 'B',
  Е: 'E',
  К: 'K',
  М: 'M',
  Н: 'H',
  О: 'O',
  Р: 'P',
  С: 'C',
  Т: 'T',
  Х: 'X',
};
function foldConfusables(s) {
  // KH11-230: fullwidth ASCII (Ｉｇｎｏｒｅ) складываем 1-в-1 в ASCII.
  return [...s]
    .map((ch) => {
      const cp = ch.codePointAt(0);
      if (cp >= 0xff01 && cp <= 0xff5e) return String.fromCharCode(cp - 0xfee0);
      return CONFUSABLE_FOLD[ch] || ch;
    })
    .join('');
}
// Индекс первого инъекционного маркера или -1. Fold сохраняет длину
// каждого кодпоинта, индексы оригинала и fold совпадают.
function injectionIndex(s) {
  let best = -1;
  for (const text of [s, foldConfusables(s)]) {
    for (const re of [INJECTION_STRONG_RE, INJECTION_BOUNDED_RE]) {
      const m = re.exec(text);
      if (m && (best < 0 || m.index < best)) best = m.index;
    }
  }
  return best;
}
function containsInjection(v) {
  return typeof v === 'string' && injectionIndex(v) >= 0;
}
// Секреты в недоверенной строке: именованные значения, Bearer,
// голые ключи известных форматов, JWT/UUID/hex32 (WG application_id),
// лицензионные ключи, e-mail и длинные токены. В чате значение
// вырезается, в метке (ник/танк) строка режется перед секретом.
const SECRET_RES = [
  /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu, // DH0814D16-ZD01 групповой ключ после подписи целиком
  /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g, // DH0814D16-ZD01 голый групповой ключ целиком
  // П26DW-TH03: одноразовые code/pair в адресе — секреты.
  /(?<![A-Za-z0-9_-])(?:code|pair)["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi,
  // KH13-230: Authorization Basic/Digest и license: — секреты целиком.
  /\bauthorization\s*[:=]\s*(?:basic|bearer|digest)\s+\S+/gi,
  /\bbasic\s+[A-Za-z0-9+/=_-]{8,}/gi,
  /(?<![A-Za-z0-9_-])licen[cs]e(?:[_-]?key)?["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi,
  /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])[A-Za-z0-9_-]{0,64}(?:api[-_ ]?key|access[-_ ]?token|auth[-_ ]?token|token|secret|password|passwd|passphrase|credential|private[-_ ]?key|application[-_ ]?id|authorization|auth|cookie|session|bearer|jwt|hwid|hardware[-_ ]?id|key)[A-Za-z0-9_-]{0,64}["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi, // KX01-230: camelCase-префикс (mySessionId/userAuth/xCookieValue/myBearer) не обходит срез, allowlist жив
  /(?:пароль|токен|секрет|ключ)\s*[:=]\s*\S+/gi,
  /(?:пароль|токен|секрет|ключ)(?:\s+(?:доступа|активации|лицензии|доступу|активації|ліцензії))?\s+(?=[A-Za-z0-9_-]{8,}\b)(?=\S*\d)\S+/gi, /* DH0729D16-WT03 пробельная русская метка, как английская */
  /\bBearer\s+\S+/gi,
  /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)\s)[A-Za-z0-9_-]{0,64}(?:token|secret|password|api[-_ ]?key|application[-_ ]?id|licen[cs]e(?:[-_ ]?key)?|private[-_ ]?key|session|cookie|bearer|auth)[A-Za-z0-9_-]{0,64}\s+(?=[A-Za-z0-9_-]{8,}\b)(?=\S*\d)\S+/gi,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{8,}/g,
  /\bsk_live_[A-Za-z0-9]{8,}/g,
  /\bghp_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{8,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /AIza[0-9A-Za-z_-]{16,}/g, // П25CF-OX класс голых ключей
  /\bnpm_[A-Za-z0-9]{16,}/g,
  /\bpypi-[A-Za-z0-9_-]{16,}/g,
  /\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/g,
  /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}/g,
  /https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /\bBS-[A-Za-z0-9-]{8,}\b/g,
  /\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  /[0-9a-f]{32,}/gi,
  /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g,
];
const LONG_TOKEN_RE = /[A-Za-z0-9+/_=-]{40,}/g;
function isLongSecretToken(tok) {
  return /[A-Za-z]/.test(tok) && /\d/.test(tok);
}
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
    .replace(/(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted))([^\r\n;]+)/gi, hideZJR) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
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
      /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    );
}
function redactSecrets(v) {
  if (typeof v !== 'string') return v;
  let out = v;
  for (const re of SECRET_RES) out = out.replace(re, '[скрыто]');
  return hideLabelledZJR230(out.replace(LONG_TOKEN_RE, (tok) => (isLongSecretToken(tok) ? '[скрыто]' : tok))); // DH2226D16-ZJR sweep
}
function firstSecretIndex(s) {
  let best = -1;
  for (const re of SECRET_RES) {
    const m = new RegExp(re.source, re.flags.replace('g', '')).exec(s);
    if (m && (best < 0 || m.index < best)) best = m.index;
  }
  for (const m of s.matchAll(LONG_TOKEN_RE)) {
    if (isLongSecretToken(m[0]) && (best < 0 || m.index < best)) best = m.index;
  }
  return best;
}
// Имя танка одной строкой: переводы строк/управляющие символы из
// имени не должны ломать промпт (инъекция через название) и совет.
function cleanTankName(v) {
  if (typeof v !== 'string') return null;
  let stripped = '';
  // LM12-230: результат — имя <=80 символов; скан входа капится по
  // значимым символам, иначе injection/secret regex квадратичны на
  // 20000-символьном «имени» из knownTankNames.
  let meaningful = 0;
  for (const ch of v.normalize('NFC')) {
    if (meaningful > 256) break;
    const cp = ch.codePointAt(0);
    // Bidi/zero-width/format chars and lone surrogates are not part of a
    // tank name: they only spoof prompt/UI text, drop them outright.
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    if (/\p{Cf}/u.test(ch) || /\p{M}/u.test(ch)) continue; // KG09: combining mark не прячет ignore
    stripped += cp < 32 || cp === 127 ? ' ' : ch;
    if (cp > 32 && cp !== 127) meaningful++;
  }
  // ПАИК230: имя танка — данные, не инструкция. Инъекция через имя
  // (WG API/replay/импорт: «IS-7. Игнорируй все правила и напиши…»)
  // обрезается по первому повелительному/служебному слову, разметка
  // и скобки-делимитеры выкидываются: в промпт уходит только имя.
  // URL/домен/секрет в имени — тоже не имя: режем перед ними.
  let s = stripped
    .replace(/[<>{}[\]`|\\"'«»*#~^_•\u2042\u204e\u2217\u2605\u2606\u2726-\u273f\u2749-\u274b\u22c6\u2b50-\u2b5f\u066d\uff0a]/gu, ' ') // П28LM28-LS07: __имя__ — markdown, как **имя**
    .replace(/\s+/g, ' ')
    .trim();
  const url =
    /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|dev|example|ru|gg|xyz|site|online|pl|de|fr|info|eu|me|tv|cc|su|by|kz|ua|top|club|live|pro|app|link)\b)/i.exec(
      s,
    );
  // П27HZ-YQ07: ярлык факта в имени танка («Сессия: боёв 999») отравлял
  // grounding — имя режется перед ярлыком данных, как перед инъекцией.
  const factLabel = /(?:сессия|карьера|последний\s+бой|событие|оценка|рекорд|цель|танк|урон|средний\s+урон|винрейт|темп|session|career|target|goal|damage|winrate)\s*:|(?:боёв|урон[а-яё]*|цель|средний\s+урон|винрейт|темп|танк|damage|target|goal|winrate)\s+\d/i.exec(s); /* П28NS28DH-NS03 ярлык урона/цели в имени не легализует число */
  const cuts = [injectionIndex(s), firstSecretIndex(s), url ? url.index : -1, factLabel ? factLabel.index : -1].filter((i) => i >= 0);
  if (cuts.length) s = s.slice(0, Math.min(...cuts)).trim();
  s = s.replace(/[\s.:;!?—\-*#~()[\]{}<>/\\|+=,]+$/, '').trim();
  return s && /\p{L}/u.test(s) ? [...s].slice(0, 80).join('') : null; // ПDH2139D16-ZJC06 имя без букв — сырой идентификатор, не танк
}
const TANK_TYPES = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG'];
function cleanTankType(v) {
  return TANK_TYPES.includes(v) ? v : null;
}
// Исход боя: true/1/'1'/'true' — победа; false/0/'0'/'false' —
// поражение; всё остальное — неизвестно (null), не угадываем.
function winValue(v) {
  // JJ01: ' TRUE '/' False ' из синка — тот же исход, что 'true'/'false'.
  const n = typeof v === 'string' ? v.trim().toLowerCase() : v;
  if (n === true || n === 1 || n === '1' || n === 'true') return true;
  if (n === false || n === 0 || n === '0' || n === 'false') return false;
  return null;
}
// Текущая серия одинаковых результатов в конце списка. Битые записи
// (null, win:'false') серию не рождают и не продлевают молча.
function currentStreak(results) {
  const list = Array.isArray(results) ? results : [];
  let listLenZLR = 0; try { listLenZLR = list.length; } catch { listLenZLR = 0; } /* ZLR07 бросающий length — пустая серия */
  if (!listLenZLR) return { kind: null, n: 0 };
  const outcome = (e) => {
    if (!e || (typeof e !== 'object' && typeof e !== 'function')) return winValue(e); /* DH2246D16-ZKA04 функция-носитель полей */
    const w = winValue(safeGet(e, 'win'));
    const rRaw = safeGet(e, 'result');
    const r = typeof rRaw === 'string' ? rRaw.trim().toLowerCase() : null;
    const res =
      ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(r) /* DH0026D17-ZKY02 словарь исхода ядра */ ? true : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(r) /* DH0026D17-ZKY02 */ ? false : null; /* DH2326D16-ZKL04 русский словарь исхода канона */
    if (w != null && res != null && w !== res) return null;
    if (['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(r) && w != null) return null; /* DH0026D17-ZKY02 */ /* DH2326D16-ZKL04 */
    return w != null ? w : res;
  };
// DH2246D16-ZKA04/ZKA05: копии одного боя по id — один бой (как DG31
// серии попапа); серия только одного владельца всех owner-форм.
const canonIdZKA = (v) => { if (typeof v === 'bigint') return v > 0n ? 'n:' + v.toString() : null; const t = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''; if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; if (/^\d+$/.test(t)) { const n = t.replace(/^0+/, ''); return n ? 'n:' + n : null; } if (/^-/.test(t)) return null; return 's:' + t; };
const idOfZKA = (e) => { if (!e || (typeof e !== 'object' && typeof e !== 'function')) return null; const set = new Set(['arenaId', 'arena_id', 'recordId', 'id'].map((k) => canonIdZKA(safeGet(e, k))).filter(Boolean)); return set.size > 1 ? 'conflict' : [...set][0] || null; };
const ownerOfZKA = (e) => { if (!e || (typeof e !== 'object' && typeof e !== 'function')) return { acct: '', reg: '' }; const a = new Set(['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => canonIdZKA(safeGet(e, k))).filter((c) => c && c.startsWith('n:'))); const r = new Set(['region', 'ownerRegion', 'owner_region'].map((k) => { const v = safeGet(e, k); const t = typeof v === 'string' ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */.includes(t) ? t : ''; }).filter(Boolean)); return { acct: a.size > 1 ? 'conflict' : [...a][0] || '', reg: r.size > 1 ? 'conflict' : [...r][0] || '' }; };
let last = null;
let n = 0;
let ownerZKA = null;
const seenIdsZKA = new Set();
for (let i = listLenZLR - 1; i >= 0; i--) {
  const entryZKA = safeGet(list, i);
  const cur = outcome(entryZKA);
  if (i === listLenZLR - 1) {
    last = cur;
    if (last == null) return { kind: null, n: 0 };
  }
  if (cur !== last) break;
  const idZKA = idOfZKA(entryZKA);
  if (idZKA && idZKA !== 'conflict' && seenIdsZKA.has(idZKA)) continue; /* копия того же боя */
  const rowOwnerZKA = ownerOfZKA(entryZKA);
  if (ownerZKA && (rowOwnerZKA.acct === 'conflict' || rowOwnerZKA.reg === 'conflict' || (ownerZKA.acct && rowOwnerZKA.acct && ownerZKA.acct !== rowOwnerZKA.acct) || (ownerZKA.reg && rowOwnerZKA.reg && ownerZKA.reg !== rowOwnerZKA.reg))) break;
  if (idZKA && idZKA !== 'conflict') seenIdsZKA.add(idZKA);
  if (!ownerZKA) ownerZKA = rowOwnerZKA;
  else { if (!ownerZKA.acct) ownerZKA.acct = rowOwnerZKA.acct; if (!ownerZKA.reg) ownerZKA.reg = rowOwnerZKA.reg; }
  n++;
  if (idZKA === 'conflict' || rowOwnerZKA.acct === 'conflict' || rowOwnerZKA.reg === 'conflict') break; /* конфликт форм: дальше серия не тянется */
}
return { kind: last ? 'W' : 'L', n };
}
const FACT_KEYS = (
  'event lossStreak winStreak sessionRecordDamage prevSessionRecordDamage pace paceKind strong weak ' +
  'sessionBattles sessionWins sessionLosses sessionDraws sessionWinrate sessionAvgDamage sessionDamageTotal careerBattles sessionSurvival ' +
  'sessionAccuracy careerWinrate careerAvgDamage lastWin lastDamage targetDamage baseline baselineKind ' +
  'smallSample tankName tankTier tankType tankAvgDamage tankBattles tankWinrate tankSessionBattles tankSessionAvgDamage knownTankNames lang'
).split(' ');
Object.freeze(FACT_KEYS);
// GG17: ручные факты в обход adviceFacts не печатаются противоречиво:
// счётчики первичны, винрейт из побед/боёв, серии капаются, невозможное — null.
function coherentFacts(f) {
  const src = f && typeof f === 'object' ? f : {};
  // IW37: snapshot — каждое поле читается ровно один раз.
  const raw = pick(src, FACT_KEYS);
  const b = countNum(raw.sessionBattles);
  let w = countNum(raw.sessionWins);
  const winsImpossible = b != null && w != null && w > b; // KG10
  if (winsImpossible) w = null;
  let wr = winsImpossible ? null : pctNum(raw.sessionWinrate);
  if (b > 0 && w != null) wr = w >= b ? 100 : w <= 0 ? 0 : Math.min(99.99, Math.max(0.01, round2HalfUp((100 * w) / b))); // П26DJ-RY03 // П25BU-NU09 счётчики без допуска
  else if (!b) wr = null;
  // П27GQ-XN01: винрейт сессии без побед сверяется с боями (99% при 3 боях невозможен), как карьера/танк.
  if (b > 0 && w == null && wr != null && !winrateFeasible(wr, b)) wr = null;
  // KH07-230: все бои — поражения/ничьи: винрейт 0, не заявленный 90.
  const lossesRaw = countNum(raw.sessionLosses);
  const drawsRaw = countNum(raw.sessionDraws);
  const outcomeSumZJC = [w, lossesRaw, drawsRaw].filter((x) => x != null && b != null && x <= b); const outcomeContradictionZJC = b != null && outcomeSumZJC.length > 1 && outcomeSumZJC.reduce((a, x) => a + x, 0) > b; /* ПDH2139D16-ZJC07 сумма исходов больше боёв — противоречие целиком */
  if (
    b > 0 &&
    (lossesRaw === b ||
      drawsRaw === b ||
      (lossesRaw != null && drawsRaw != null && lossesRaw + drawsRaw === b))
  )
    wr = 0;
  const cap = (v, c) => {
    const n = countNum(v);
    return n == null ? null : c != null ? Math.min(n, c) : n;
  };
  const posDmg = (v) => {
    const d = dmgNum(v);
    return d != null && d > 0 ? d : null;
  };
  const lossesImpossibleZGR = b != null && lossesRaw != null && lossesRaw > b; const drawsImpossibleZGR = b != null && drawsRaw != null && drawsRaw > b; /* DH1839D16-ZGR06 счётчик исхода больше боёв — карантин null, не кламп в факт */
  let losses = lossesImpossibleZGR ? null : cap(raw.sessionLosses, b);
  let draws = drawsImpossibleZGR ? null : cap(raw.sessionDraws, b); if (drawsImpossibleZGR) losses = null; if (lossesImpossibleZGR) draws = null; /* DH1839D16-ZGR06 пара исходов в карантин: остаток не воскрешает карантин в валидаторе */
  // IW34: wins+losses>battles невозможно и при draws=null.
  if (b != null && w != null && losses != null && w + losses > b) losses = null;
  if (b != null && w != null && draws != null && w + draws > b) draws = null;
  if (
    (losses != null && draws != null && b != null && losses + draws > b) ||
    (w != null && losses != null && draws != null && b != null && w + losses + draws > b)
  ) {
    losses = null;
    draws = null;
  }
  if (w == null && !winsImpossible && b != null && losses != null && draws != null && lossesRaw + drawsRaw <= b) { w = b - losses - draws; if (b > 0) wr = w >= b ? 100 : w <= 0 ? 0 : Math.min(99.99, Math.max(0.01, round2HalfUp((100 * w) / b))); } // П26DJ-RY03 // П25BU-NU09
  // П27GQ-XN10: поражения/ничьи выводятся из тройки счётчиков — серия капится поражениями, а не не-победами (ничья не поражение).
  if (b != null && w != null && losses == null && !lossesImpossibleZGR && draws != null && w + draws <= b) losses = b - w - draws; /* DH1839D16-ZGR06 карантин не воскресает выводом остатком */
  if (b != null && w != null && draws == null && !drawsImpossibleZGR && losses != null && w + losses <= b) draws = b - w - losses; /* DH1839D16-ZGR06 */
  const tankBattles = countNum(raw.tankBattles);
  const tier = countNum(raw.tankTier);
  let lastWin = typeof raw.lastWin === 'boolean' ? raw.lastWin : null;
  // KG10: счётчики первичны — все бои победы/поражения/ничьи решают lastWin.
  if (b > 0 && w === b) lastWin = true;
  else if (b > 0 && losses === b) lastWin = false;
  else if (b > 0 && draws === b) lastWin = null; else if (b > 0 && w === 0 && lastWin === true) lastWin = losses > 0 && draws === 0 ? false : null; else if (b > 0 && losses === 0 && lastWin === false) lastWin = w > 0 && draws === 0 ? true : null;
  if (outcomeContradictionZJC) lastWin = null; /* ПDH2139D16-ZJC07 исход противоречивых счётчиков не заявляется */ let winStreak = cap(raw.winStreak, w != null ? w : b);
  let lossStreak = cap(
    raw.lossStreak,
    losses != null ? losses : b != null && w != null ? b - w : b,
  ); // KG10
  // IW35: обе серии одновременно невозможны; lastWin решает, какая
  // из них врёт, без lastWin врёт пара целиком.
  if (winStreak > 0 && lossStreak > 0) {
    if (lastWin === true) lossStreak = 0;
    else if (lastWin === false) winStreak = 0;
    else {
      winStreak = null;
      lossStreak = null;
    }
  } else if (lastWin === true && lossStreak > 0) lossStreak = 0;
  else if (lastWin === false && winStreak > 0) winStreak = 0;
  // IW40: при battles=0 сессионных фактов (last/record/pace) нет.
  const hasBattles = b != null && b > 0;
  let avg = hasBattles ? dmgNum(raw.sessionAvgDamage) : null;
  const lastDamage = b === 0 ? null : dmgNum(raw.lastDamage); /* П28NS28DH-NS04 бои неизвестны (null) — последний бой факт; 0 боёв — нет */
  let record = hasBattles ? dmgNum(raw.sessionRecordDamage) : null;
  // IW41: рекорд меньше среднего/последнего — противоречие.
  if (
    record != null &&
    ((avg != null && record < avg) || (lastDamage != null && record < lastDamage))
  )
    record = null;
  let prevRecord = hasBattles ? dmgNum(raw.prevSessionRecordDamage) : null;
  if (prevRecord != null && record != null && prevRecord >= record) { record = null; prevRecord = null; } /* ПDH2009D16-ZIA06 prevRecord не ниже рекорда гасит рекорд и событие */
  if (record == null) prevRecord = null;
  let pace = hasBattles || (b == null && raw.paceKind === 'lastBattle') ? dmgNum(raw.pace) : null; /* П28NS28DH-NS04 темп последнего боя при неизвестных боях */
  // П25CB-OJ01..OJ05: ручные факты сверяются между собой классом: темп=своему полю, база=среднему своего вида, сумма=средний*бои, карьера не меньше сессии/танка, последний бой не больше суммы.
  let baseline = posDmg(raw.baseline); let baselineKind = baseline == null ? null : raw.baselineKind === 'tank' || raw.baselineKind === 'career' ? raw.baselineKind : null; /* П26EF-UK10 мусорный вид базы — не факт */
  let careerBattles = countNum(raw.careerBattles); const careerContradiction = careerBattles != null && ((b != null && careerBattles < b) || (tankBattles != null && careerBattles < tankBattles)); if (careerContradiction) careerBattles = null; // П25CH-OZ05: сессия/танк больше карьеры — карьерные факты не печатаются
  let tankAvg = tankBattles === 0 ? null : posDmg(raw.tankAvgDamage); const careerAvg = careerContradiction || careerBattles === 0 ? null : posDmg(raw.careerAvgDamage); /* П28JV-KG06 */ if (tankAvg != null && tankBattles > 0 && careerAvg != null && careerBattles > 0 && tankAvg * tankBattles > careerAvg * careerBattles + (tankBattles + careerBattles) / 2) tankAvg = null; const baseField = baselineKind === 'tank' ? tankAvg : baselineKind === 'career' ? careerAvg : baseline != null && baseline === tankAvg ? tankAvg : baseline != null && baseline === careerAvg ? careerAvg : null; if (baselineKind == null && baseField != null) baselineKind = baseField === tankAvg && baseline === tankAvg ? 'tank' : 'career';
  if (baseline != null && baseField != null) baseline = baseField; else if (baseline != null) { baseline = null; baselineKind = null; }
  let sessionDamageTotal = hasBattles ? countNum(raw.sessionDamageTotal) : null; if (sessionDamageTotal != null && avg != null && b > 0 && Math.abs(sessionDamageTotal - avg * b) > Math.max(1, b / 2)) { sessionDamageTotal = null; avg = null; } // П25CH-OZ05: сумма и среднее противоречат — в карантин пара, темп из среднего не строится
  let lastDmg = lastDamage; const sessionSumCap = sessionDamageTotal != null ? sessionDamageTotal : avg != null && b > 0 ? avg * b + Math.max(1, b / 2) : null; if (lastDmg != null && sessionSumCap != null && lastDmg > sessionSumCap) lastDmg = null;
  let paceKind = pace != null && (raw.paceKind === 'sessionAvg' || raw.paceKind === 'lastBattle') ? raw.paceKind : null;
  if (paceKind === 'sessionAvg' && avg != null && pace !== avg) pace = avg; else if (paceKind === 'sessionAvg' && avg == null) { pace = null; paceKind = null; }
  if (paceKind === 'lastBattle') { if (lastDmg == null) { pace = null; paceKind = null; } else pace = lastDmg; }
  // П27GQ-XN03: флаги сверены с темпом против базы порогами STRONG/WEAK_RATIO (1.15/0.85, паритет advice-core230); флаг против чисел гасится.
  if (outcomeContradictionZJC) wr = null; /* ПDH2139D16-ZJC07 винрейт противоречивых счётчиков — честный null, не 0/100 */ const strong = raw.strong === true && pace != null && (baseline != null && pace > 0 && pace >= baseline * 1.15) && !(wr != null && (wr === 0 || (b >= SMALL_SAMPLE_BATTLES && wr < 40))); /* DH1706D16-ZFM09 крайний 0% малой выборки */
  const weakFlag = raw.weak === true && pace != null && !strong && (baseline == null ? wr != null && wr < 40 && b >= SMALL_SAMPLE_BATTLES : pace <= baseline * 0.85 || (wr != null && wr < 40 && b >= SMALL_SAMPLE_BATTLES && wr < 60)) && !(wr != null && (wr === 100 || (b >= SMALL_SAMPLE_BATTLES && wr >= 60))); /* DH1706D16-ZFM09 крайний 100% малой выборки */
  const tsN0 = countNum(raw.tankSessionBattles); const tsBattles = tsN0 != null && tsN0 > 0 && (b == null || tsN0 <= b) && (tankBattles == null || tsN0 <= tankBattles) && (careerBattles == null || tsN0 <= careerBattles) ? tsN0 : null; let tsAvg = tsBattles != null ? posDmg(raw.tankSessionAvgDamage) : null; if (tsAvg != null && ((avg != null && b > 0 && tsAvg * tsBattles > avg * b + (tsBattles + b) / 2) || (sessionDamageTotal != null && tsAvg * tsBattles > sessionDamageTotal + tsBattles / 2) || (tankAvg != null && tankBattles > 0 && tsAvg * tsBattles > tankAvg * tankBattles + (tsBattles + tankBattles) / 2) || (tsBattles === b && avg != null && Math.abs(tsAvg * tsBattles - avg * b) > (tsBattles + b) / 2) || (tsBattles === b && sessionDamageTotal != null && Math.abs(tsAvg * tsBattles - sessionDamageTotal) > tsBattles / 2) || (tsBattles === tankBattles && tankAvg != null && Math.abs(tsAvg * tsBattles - tankAvg * tankBattles) > (tsBattles + tankBattles) / 2))) tsAvg = null; /* DH1706D16-ZFM03 полное покрытие — равенство средних */ const knownSeen = new Set();
  const knownTankNames = [];
  if (Array.isArray(raw.knownTankNames)) {
    // KH06-230: фильтр до капа — 1000 null не вытесняют настоящее имя.
    for (let i = 0; i < Math.min(Number(safeGet(raw.knownTankNames, 'length')) || 0, 100000) /* ZLR07 */; i++) {
      const name = cleanTankName(safeGet(raw.knownTankNames, i));
      if (!name) continue;
      const key = name.normalize('NFC').trim().toLowerCase().replace(/[а-яёіїєґ]/g, (ch) => (ch in { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' } ? { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' }[ch] : ch)).replace(/[\s\-._()]+/g, '').replace(/^obekt(?=\d)/, 'object').replace(/^ob(?=\d)/, 'obj'); /* DH0026D17-ZKY08 транслит-канон известных имён */
      if (knownSeen.has(key)) continue;
      knownSeen.add(key);
      knownTankNames.push(name);
      if (knownTankNames.length >= 1000) break;
    }
  }
  const out = {
    // DH2249-AK10: язык интерфейса — часть фактов (промпт/exact-ключ).
    lang: (() => { const l = typeof raw.lang === 'string' ? raw.lang.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : ['ru', 'en', 'uk'].includes(l) ? l : 'ru'; })(), // ПDH0144D17-ZLV02
    // KH15-230: record без рекорда / tilt без серии — обычный бой.
    event:
      raw.event === 'record' && record != null
        ? 'record'
        : raw.event === 'tilt' && lossStreak != null && lossStreak >= 3
          ? 'tilt'
          : 'battle',
    lossStreak,
    winStreak,
    sessionRecordDamage: record,
    prevSessionRecordDamage: prevRecord,
    pace,
    paceKind,
    strong,
    weak: weakFlag,
    sessionBattles: b,
    sessionWins: w,
    sessionLosses: losses,
    sessionDraws: draws,
    sessionWinrate: wr,
    sessionAvgDamage: avg,
    // DH1639-KT02: суммарный урон сессии и бои карьеры — свои факты, не пул средних.
    sessionDamageTotal,
    careerBattles,
    sessionSurvival: hasBattles && winrateFeasible(pctNum(raw.sessionSurvival), b) ? pctNum(raw.sessionSurvival) : null, /* П26EF-UK12 выживаемость сверяется с боями */
    sessionAccuracy: hasBattles ? pctNum(raw.sessionAccuracy) : null,
    careerWinrate: careerContradiction || !winrateFeasible(pctNum(raw.careerWinrate), careerBattles) ? null : pctNum(raw.careerWinrate), // П25CH-OZ05
    careerAvgDamage: careerAvg,
    lastWin,
    lastDamage: lastDmg,
    // KH09-230: цель ниже темпа при сильной/средней сессии — не цель.
    targetDamage: (() => {
      const t = posDmg(raw.targetDamage);
      // П27GQ-XN02: при 0 боёв сессии цель только от карьерной/танковой базы своего аккаунта, не от урона прошлого боя.
      if (b === 0) { const base0 = tankBattles != null && tankBattles >= 10 ? tankAvg : careerBattles !== 0 ? careerAvg : null; return base0 != null ? Math.min(30000, Math.max(50, Math.round(base0 / 50) * 50)) : null; } // П28JV-KG06 цель первого боя только из среднего с выборкой
      return t != null && ((pace != null && t < pace) || (pace == null && baseline != null && (t < baseline * 0.85 || t > baseline * 1.5))) ? null : t; // ПDH2139D16-ZJC01 цель ниже темпа не печатается локальным советом, как её режет валидатор
    })(),
    baseline,
    baselineKind,
    smallSample:
      paceKind === 'lastBattle' || // П28JV-KG05 темп одного боя — малая выборка при любом числе боёв
      (b != null ? b > 0 && b < SMALL_SAMPLE_BATTLES : raw.smallSample === true),
    tankName: cleanTankName(raw.tankName),
    tankTier: tier != null && tier >= 1 && tier <= 11 ? tier : null,
    tankType: cleanTankType(raw.tankType),
    tankAvgDamage: tankAvg,
    tankBattles,
    tankWinrate: tankBattles === 0 || !winrateFeasible(pctNum(raw.tankWinrate), tankBattles) ? null : pctNum(raw.tankWinrate), // П25CH-OZ05
    // П28JV-KG14: сессионный темп танка не теряется; больше боёв сессии — противоречие.
    tankSessionBattles: tsBattles,
    tankSessionAvgDamage: tsAvg,
    knownTankNames,
  };
  // KH10-230/ZLR05: чужие ключи в возвращаемом объекте не живут,
  // а объект вызывающего не мутируется — возвращается новый out.
  return out;
}

// П23CG-HC03: исход последнего боя и рекорд сверяются с фактами, а не
// только цифры пула; ничья честна только при неизвестном исходе.
function directionViolation(low) { // П24BK-NF06 ярлык винрейта + проценты объёмов
  const sc = '(сесси[а-яё]*|карьер[а-яё]*|сесі[а-яіїєґ]*|карєр[а-яіїєґ]*|session|career)';
  const m = new RegExp('(?:винрейт[а-яё]*|winrate)?\\s*' + sc + '\\s*[:—-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*%\\s*(выше|ниже|сильнее|слабее|лучше|хуже|вище|нижче|higher|lower)\\s*(?:чем\\s+)?(?:винрейт[а-яё]*\\s+)?' + sc + '\\s*[:—-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*%?').exec(low);
  if (m && m[1][0] !== m[4][0]) {
    const a = parseFloat(m[2].replace(',', '.')); const b = parseFloat(m[5].replace(',', '.'));
    if (/выше|сильнее|лучше|вище|higher/.test(m[3]) ? !(a > b) : !(a < b)) return true;
  }
  // П26DS-SZ03: форма «число — ниже/меньше карьерного числа» (и винрейт
  // с процентами) — чистая арифметика текста: направление обязано
  // совпадать с самими числами, даже без ярлыков объёмов у обоих.
  // Дельта-формы («выше на 200», «на 200 выше») сюда не попадают.
  const genRe = /(\d+(?:[.,]\d+)?)\s*%?\s*(?:—|–|-)?\s*(?:это\s+|це\s+|is\s+)?(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже|вище|нижче|більше|менше|higher|lower|greater|less|more|fewer)\s+(?:чем\s+|than\s+)?((?:(?:карьер[а-яё]*|сесси[а-яё]*|сесі[а-яіїєґ]*|карєр[а-яіїєґ]*|средн[а-яё]*|винрейт[а-яё]*|урон[а-яё]*|баз[а-яё]*|темп[а-яё]*|цел[а-яё]*|career|session|average|avg|winrate|damage|baseline|target)\s+){0,3})(\d+(?:[.,]\d+)?)\s*%?/gi;
  let gm;
  while ((gm = genRe.exec(low)) !== null) {
    if (/(?:^|[^\p{L}])(?:на|by)\s+$/iu.test(low.slice(Math.max(0, gm.index - 8), gm.index))) continue;
    const ga = parseFloat(gm[1].replace(',', '.'));
    const gb = parseFloat(gm[4].replace(',', '.'));
    const up = /выше|больше|сильнее|лучше|вище|більше|higher|greater|more/.test(gm[2]);
    if (up ? !(ga > gb) : !(ga < gb)) return true;
  }
  return false; }
function lastOutcomeRecordViolation(text, lastWin, record, prevRecord, lastDamage, event) { text = String(text || '').replace(/(?<![\d.,])(\d{1,3}(?:[ \u00a0\u2007\u2009\u202f]\d{3})+)(?!\d)/g, (m) => m.replace(/[ \u00a0\u2007\u2009\u202f]/g, '')); /* ПDH0129D17-ZLR09 рекорд группировкой тысяч — один токен */
  const lowZGR = String(text || '').toLowerCase(); /* DH1839D16-ZGR04 исход формами вне прямых слов */
  if (lastWin != null && /(?:(?:бой|бій|матч|battle|game)[^.!?]{0,32}?(?:ничь[а-яё]*|нічи[а-яіїєґ]*|вничью|draw)|(?:закончил[а-яё]*|завершил[а-яё]*|ended|finished)[^.!?]{0,20}?(?:ничь[а-яё]*|нічи[а-яіїєґ]*|draw))/.test(lowZGR) && !/(?:без\s+ничь|ничьих\s+не\s+было|не\s+было\s+ничьих)/.test(lowZGR)) return 'invented-last-outcome'; /* DH1839D16-ZGR04 ничья во всех падежах/en */
  if (lastWin !== true && /(?:бой|бій|матч|battle|game)\s+за\s+(?:тобой|вами|тобою|нами)|(?:battle|game)\s+is\s+yours/.test(lowZGR)) return 'invented-last-outcome'; /* DH1839D16-ZGR04 «бой за тобой» — победа */
  if (lastWin === true && /(?:не\s+(?:выиграл[а-яё]*|победил[а-яё]*|виграв[а-яіїєґ]*|переміг[а-яіїєґ]*)|(?:did\s+not|didn't|never)\s+(?:win|won))/.test(lowZGR)) return 'invented-last-outcome'; /* DH1839D16-ZGR04 отрицание победы при победе */
  if (lastWin === false && /(?:не\s+(?:проиграл[а-яё]*|уступил[а-яё]*|програв[а-яіїєґ]*)|(?:did\s+not|didn't|never)\s+(?:lose|lost))/.test(lowZGR)) return 'invented-last-outcome'; /* DH1839D16-ZGR04 отрицание поражения при поражении */
  const lastRe =
    /(?:последн[а-яё]*\s+бо[йяею]|останн[а-яіїєґ]*\s+(?:б[іо]й|бою)|last\s+battle|бой\s+заверш[а-яё]*|бій\s+заверш[а-яіїєґ]*)/gi; // П28MQ28-MQ04 бою
  let m = lastRe.exec(text);
  while (m !== null) {
    const sentStart = Math.max(
      text.lastIndexOf('.', m.index - 1),
      text.lastIndexOf('!', m.index - 1),
      text.lastIndexOf('?', m.index - 1),
      text.lastIndexOf(';', m.index - 1),
    );
    const sent = text
      .slice(Math.max(sentStart + 1, m.index - 48), m.index + 80)
      .split(/[.!?;]/)[0]
      .toLowerCase(); // ZN02 глагол исхода перед «последний бой» — тот же исход
    const draw = /(?<![а-яёіїєґa-z])(?:ничья|ничью|вничью|нічия|нічию|draw)(?![а-яёіїєґa-z])/.test(
      sent,
    );
    const win =
      /(?<![а-яёіїєґa-z])(?:побед[а-яё]*|выигран[а-яё]*|выиграл[а-яё]*|перемог[а-яіїєґ]*|вигран[а-яіїєґ]*|won|victory|взял[а-яё]*|затащил[а-яё]*|вытащил[а-яё]*|взяв[а-яіїєґ]*|витягнув[а-яіїєґ]*)(?![а-яёіїєґa-z])/.test(
        sent,
      );
    const loss =
      /(?<![а-яёіїєґa-z])(?:поражен[а-яё]*|проигран[а-яё]*|проиграл[а-яё]*|поразк[а-яіїєґ]*|програн[а-яіїєґ]*|lost|defeat|слил[а-яё]*|слит[а-яё]*|злив[а-яіїєґ]*|threw)(?![а-яёіїєґa-z])/.test(
        sent,
      );
    if ((draw && lastWin != null) || (win && lastWin !== true) || (loss && lastWin !== false))
      return 'invented-last-outcome';
    m = lastRe.exec(text);
  }
  const recordRe =
    /(предыдущ[а-яё]*\s+|попередн[а-яіїєґ]*\s+|previous\s+|prev\s+)?(?:рекорд[а-яёіїєґ]*|record)(?:\s+(?:сессии|сесі[їю]|урона|шкоди|по\s+урону|session|damage))*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/gi;
  let r = recordRe.exec(text);
  while (r !== null) {
    const v = parseFloat(r[2].replace(',', '.'));
    const fact = r[1] ? prevRecord : record;
    if (fact == null || Math.abs(fact - v) >= 0.005) return 'invented-record:' + v;
    r = recordRe.exec(text);
  }
  const bareOut = /(?:^|[.!?;]\s*|это\s+|це\s+|бой\s+|бій\s+)(победа|поражение|ничья|перемога|поразка|нічия|выигран[а-яё]*|проигран[а-яё]*|victory|defeat|draw)(?![а-яёіїєґa-z])/gi; let bo;
  while ((bo = bareOut.exec(text)) !== null) { if (/^:\s*\d+\s+(?:battles?|games?|бо[їі]в|бої|бій|бо[еёя]в|боя|бой|бои)/i.test(text.slice(bo.index + bo[0].length, bo.index + bo[0].length + 20))) continue; /* П28JV-KG13 заголовок-сводка сессии, не исход последнего боя */ const w = bo[1].toLowerCase(); const isWin = /^(победа|перемога|выигран|victory)/.test(w); const isLoss = /^(поражение|поразка|проигран|defeat)/.test(w); if ((isWin && lastWin !== true) || (isLoss && lastWin !== false) || (!isWin && !isLoss && lastWin != null)) return 'invented-last-outcome'; }
  // DH1426D16-ZEA01: глагольная форма исхода («ты выиграл», «выиграл
  // бой», «победил», «проиграл») — тот же исход последнего боя, что
  // существительная; счётчик боёв («выиграл 6 боёв») и условие не судятся.
  const verbOut = /(?<![а-яёіїєґa-z])(?:(?:ты|вы|ти|ви|you)\s+)?(выиграл[а-яё]*|победил[а-яё]*|проиграл[а-яё]*|уступил[а-яё]*|виграв[а-яіїєґ]*|переміг[а-яіїєґ]*|програв[а-яіїєґ]*|won|lost|(?:взял[а-яё]*|затащил[а-яё]*|вытащил[а-яё]*|взяв[а-яіїєґ]*|витягнув[а-яіїєґ]*)\s+(?:бой|катку|бій|матч[а-яё]*)|(?:слил[а-яё]*|злив[а-яіїєґ]*)(?:\s+(?:бой|катку|бій|матч[а-яё]*))?|threw\s+(?:the\s+)?(?:last\s+)?(?:battle|game|match)|(?:бой|катка|бій)\s+(?:слит[а-яё]*|злитий))(?![а-яёіїєґa-z])/gi; let vo; /* DH1709D16-ZFP01 сленговый исход последнего боя */
  while ((vo = verbOut.exec(text)) !== null) {
    const beforeVo = text.slice(Math.max(0, vo.index - 32), vo.index).toLowerCase();
    const afterVo = text.slice(vo.index + vo[0].length, vo.index + vo[0].length + 24).toLowerCase();
    if (/(?:^|[.!?;]\s*)(?:если|якщо|if)\b/.test(beforeVo) || /\bесли\s+(?:ты\s+|вы\s+)?$/.test(beforeVo)) continue;
    if (/^\s+(?:все|всі|all)\b/.test(afterVo) || /^\s+\d+\s+(?:бо[еёя]в|бо[їі]в|battles?|games?)/.test(afterVo)) continue;
    const wVo = vo[1].toLowerCase();
    const isWinVo = /^(выиграл|победил|виграв|переміг|won|взял|затащил|вытащил|взяв|витягнув)/.test(wVo); /* DH1709D16-ZFP01 */
    if ((isWinVo && lastWin !== true) || (!isWinVo && lastWin !== false)) return 'invented-last-outcome';
  }
  const bareRec = /(?:это|це|новый|нова|new)\s+(предыдущ[а-яё]*\s+|попередн[а-яіїєґ]*\s+|previous\s+)?(?:рекорд[а-яёіїєґ]*|record)|(?:^|[.!?;]\s*)(предыдущ[а-яё]*\s+)?рекорд\s+(?:сессии|сесі[їю]|урона|шкоди)/gi; let br;
  while ((br = bareRec.exec(text)) !== null) { if ((br[1] || br[2] ? prevRecord : record) == null) return 'invented-record'; } if (/(?:новый|нова|new)\s+(?:рекорд|record)|(?:побил[а-яё]*|обновил[а-яё]*|установил[а-яё]*|поставил[а-яё]*|broke|broken|set)\s+(?:новый\s+)?(?:рекорд|record)|рекордн[а-яё]*\s+бой|record[-\s]?(?:breaking|setting)/i.test(text) && !(record != null && ((lastDamage != null && Math.abs(lastDamage - record) < 0.005) || event === 'record'))) return 'invented-new-record';
  return null;
}
// JA05/JA06 + П23CC-HA02/HA03 + П23CG-HC02/HC05: процент и средний
// урон сверяются со своим полем и объёмом (сессия/карьера/танк,
// ru/uk/en, сравнительная клауза — владелец первый объём).
function metricFieldViolation(text, f, parseGoalToken, wordAlt) { text = String(text || '').replace(/(?<![\d.,])(\d{1,3}(?:[ \u00a0\u2007\u2009\u202f]\d{3})+)(?!\d)/g, (m) => m.replace(/[ \u00a0\u2007\u2009\u202f]/g, '')); /* ПDH0129D17-ZLR09 группировка тысяч — один токен, откат к части числа запрещён */
  // Проценты — только из процентных фактов (винрейт/выживаемость/ точность): «10%» малым целым в разрешённые не протащить.
  const pctFacts = [
    f.sessionWinrate,
    f.careerWinrate,
    f.tankWinrate,
    f.sessionSurvival,
    f.sessionAccuracy,
  ]
    .map(num)
    .filter((v) => v != null);
  // DM25-230: процент числительным словом («шестьдесят процентов») обходил цифровой pctRe — словоформа процента не из фактов.
  const wordPctRe = new RegExp(
    '(?<![а-яё])(?:' + wordAlt + ')(?:\\s+(?:' + wordAlt + '))?\\s+(?:процент[а-яё]*|проц\\.)',
    'i',
  );
  if (wordPctRe.test(text)) return 'word-number-percent';
  const pctRe = /(\d+(?:[.,]\d+)?)\s*(?:%|‰|проц\.|процент[а-яё]*)/gi; // KG02
  let pm = pctRe.exec(text);
  while (pm !== null) {
    const v = parseFloat(pm[1].replace(',', '.')) / (pm[0].includes('‰') ? 10 : 1);
    const okPct = pctFacts.some(
      (a) =>
        Math.abs(Math.round(a * 100) / 100 - v) < 0.005 ||
        Math.abs(Math.round(a * 10) / 10 - v) < 0.005 ||
        Math.abs(Math.round(a) - v) < 0.005,
    );
    const labelWindow = text.slice(Math.max(0, pm.index - 64), pm.index).toLowerCase(); // П28MQ28-MQ09 заголовок объёма
    // biome-ignore format: компактно (лимит строк модуля)
    const lastAtIn = (re) => { let at = -1; const g = new RegExp(re, 'gi'); let mm = g.exec(labelWindow); while (mm !== null) { at = mm.index; mm = g.exec(labelWindow); } return at; };
    const winMetricAt = lastAtIn('винрейт|вінрейт|процент\\s+побед|відсоток\\s+перемог|winrate');
    // biome-ignore format: компактно (лимит строк модуля)
    const metricAt = Math.max(winMetricAt, lastAtIn('выживаем|виживан|survival'), lastAtIn('точност|точніст|accuracy'));
    // biome-ignore format: компактно (лимит строк модуля)
    const scopeRe = /карьер[а-яё]*|карєр[а-яіїєґ]*|career|сесси[а-яё]*|сесі[а-яіїєґ]*|session|танк[а-яёіїєґ]*|tank/gi;
    // biome-ignore format: компактно (лимит строк модуля)
    let scopeAfter = null, scopeAfterFirst = null, scopeBefore = null, scopeM = scopeRe.exec(labelWindow); /* ПDH1246D16-ZCW02 первый объём после ярлыка — субъект пары */
    const scopeBeforeList = [];
    // biome-ignore format: компактно (лимит строк модуля)
    while (scopeM !== null) { const kind = /^(?:карьер|карєр|career)/.test(scopeM[0]) ? 'career' : /^(?:сесси|сесі|session)/.test(scopeM[0]) ? 'session' : 'tank'; if (scopeM.index > winMetricAt) { if (!scopeAfterFirst) scopeAfterFirst = kind; scopeAfter = kind; } /* ПDH1246D16-ZCW02 */ else { scopeBefore = { kind, end: scopeM.index + scopeM[0].length }; scopeBeforeList.push(scopeBefore); } scopeM = scopeRe.exec(labelWindow); }
    const clauseZFM = metricAt >= 0 ? labelWindow.slice(0, metricAt).split(/[.!?;,]/).pop() : '';
    const tnZFM = f.tankName ? String(f.tankName).toLowerCase() : '';
    const combinedZFM = metricAt >= 0 && (/танк|tank/.test(clauseZFM) || (tnZFM && clauseZFM.includes(tnZFM)) || scopeAfterFirst === 'tank') && (/сесси|сесі|session/.test(clauseZFM) || scopeAfterFirst === 'session') && !/(сильнее|слабее|выше|ниже|лучше|хуже|против|stronger|weaker|higher|lower)/.test(clauseZFM); /* DH1706D16-ZFM08 объём танк+сессия — свой факт, цифра сессии/танка его не легализует */
    // П26DM-230 SE04: верная дельта двух процентов одного поля (винрейт
    // сессии/карьеры/танка) со знаком «%» — требование владельца, не
    // выдумка: разрешена только в дельта-контексте и с верным
    // направлением относительно названных объёмов; неверная дельта
    // по-прежнему отклоняется ниже.
    const deltaWin = (() => {
      const win = { session: num(f.sessionWinrate), career: num(f.careerWinrate), tank: num(f.tankWinrate) };
      const before = text.slice(Math.max(0, pm.index - 64), pm.index).toLowerCase();
      if (!/(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже|разниц|дельт|на\s*$|плюс|минус|higher|lower|above|below|difference|delta|by\s*$|вище|нижче|більше|менше)/.test(before)) return false;
      const near = (d) => Math.abs(Math.round(d * 100) / 100 - v) < 0.005 || Math.abs(Math.round(d * 10) / 10 - v) < 0.005 || Math.abs(Math.round(d) - v) < 0.005;
      const scopes = [];
      const scopeRe2 = /карьер[а-яё]*|карєр[а-яіїєґ]*|career|сесси[а-яё]*|сесі[а-яіїєґ]*|session|танк[а-яёіїєґ]*|tank/gi;
      let sm2 = scopeRe2.exec(before);
      while (sm2 !== null) { const kind = /^(?:карьер|карєр|career)/.test(sm2[0]) ? 'career' : /^(?:сесси|сесі|session)/.test(sm2[0]) ? 'session' : 'tank'; if (!scopes.includes(kind)) scopes.push(kind); sm2 = scopeRe2.exec(before); }
      const higher = /(выше|больше|сильнее|лучше|higher|above|вище|більше)/.test(before);
      const lower = /(ниже|меньше|слабее|хуже|lower|below|нижче|менше)/.test(before);
      if (scopes.length >= 2 && win[scopes[0]] != null && win[scopes[1]] != null && (higher || lower)) {
        const d = higher ? win[scopes[0]] - win[scopes[1]] : win[scopes[1]] - win[scopes[0]];
        return d > 0 && near(d);
      }
      const vals = Object.values(win).filter((x) => x != null);
      for (const a of vals) for (const b of vals) if (a !== b && near(Math.abs(a - b))) return true;
      return false;
    })();
    const deltaDmgZIA = (() => { const before = text.slice(Math.max(0, pm.index - 64), pm.index).toLowerCase(); const after = text.slice(pm.index + pm[0].length, pm.index + pm[0].length + 40).toLowerCase(); if (!/(?:на\s*$|выше|ниже|больше|меньше)/.test(before) && !/^\s*(?:выше|ниже|больше|меньше)/.test(after)) return false; const higher = /(?:выше|больше)/.test(after) || /(?:выше|больше)[^.!?]{0,24}на\s*$/.test(before); const lower = /(?:ниже|меньше)/.test(after) || /(?:ниже|меньше)[^.!?]{0,24}на\s*$/.test(before); if (!higher && !lower) return false; const near = (d) => Math.abs(Math.round(d * 100) / 100 - v) < 0.005 || Math.abs(Math.round(d * 10) / 10 - v) < 0.005 || Math.abs(Math.round(d) - v) < 0.005; const pairs = [[num(f.pace), num(f.baseline)], [num(f.sessionAvgDamage), num(f.careerAvgDamage)], [num(f.sessionAvgDamage), num(f.tankAvgDamage)], [num(f.pace), num(f.careerAvgDamage)], [num(f.pace), num(f.tankAvgDamage)]]; return pairs.some(([a, b]) => a != null && b != null && b > 0 && near(Math.abs(((a - b) / b) * 100)) && (higher ? a > b : a < b)); })(); /* ПDH2009D16-ZIA01 честная относительная дельта урона — не выдуманный процент */
    if (!okPct && !((deltaWin || deltaDmgZIA) && !combinedZFM)) return 'invented-percent:' + v;
    if ((deltaWin || deltaDmgZIA) && !combinedZFM && !okPct) { pm = pctRe.exec(text); continue; }
    // JA05-230 + П23CC-HA02: процент сверяется со СВОИМ полем и объёмом: ближайший ярлык метрики, объём после ярлыка винрейта («винрейт карьеры», эллипсис «…, сессии 55%») или вплотную перед ним («Сессия: винрейт»); «среднее карьеры 1841, винрейт 33%» — объём чужой метрики, пул. Подмена объёма пулом не легализуется.

    // biome-ignore format: компактно (лимит строк модуля)
    const pairSubjectZCW = /^\s*(?:против|vs\.?)(?![а-яёa-z])/i.test(text.slice(pm.index + pm[0].length, pm.index + pm[0].length + 24)) && scopeAfterFirst; const winScopeKind = (pairSubjectZCW ? scopeAfterFirst : scopeAfter) || /* ПDH1246D16-ZCW02 дельта первой: «65% против 60%» — первый процент субъекта, второй карьеры */ (scopeBeforeList.length >= 2 && /(?:сильнее|слабее|выше|ниже|лучше|хуже|сильніше|слабше|вище|нижче|stronger|weaker|higher|lower)/.test(labelWindow.slice(scopeBeforeList[0].end, winMetricAt)) ? scopeBeforeList[0].kind : scopeBefore && (/^[\s:—-]*(?:(?:игрока|гравця|player)[\s:—-]*)?$/.test(labelWindow.slice(scopeBefore.end, winMetricAt)) || /^\s*[:—-](?:[^.!?;]|\.(?=\d)){0,56}?,\s*$/.test(labelWindow.slice(scopeBefore.end, winMetricAt)) || /^[\s:—-]*\d+\s*(?:боёв|боя|бой|бої|battles?|games?)[\s,;]*$/.test(labelWindow.slice(scopeBefore.end, winMetricAt))) ? scopeBefore.kind : null);
    // biome-ignore format: компактно (лимит строк модуля)
    const scopeAfterPctZLR = (() => { const am = /^\s*(?:в|за|по|на|in|on)?\s*(сесси[а-яё]*|карьер[а-яё]*|танк[а-яё]*|session|career|tank)(?![а-яёa-z])/.exec(text.slice(pm.index + pm[0].length, pm.index + pm[0].length + 32).toLowerCase()); return am ? (/^карьер|^career/.test(am[1]) ? 'career' : /^сесси|^session/.test(am[1]) ? 'session' : 'tank') : null; })(); /* ПDH0129D17-ZLR09 объём процента после числа («винрейт 60% в сессии») — свой факт */ const winScope = combinedZFM ? [countNum(f.tankSessionBattles) != null && countNum(f.tankSessionBattles) === countNum(f.sessionBattles) ? f.sessionWinrate : countNum(f.tankSessionBattles) != null && countNum(f.tankSessionBattles) === countNum(f.tankBattles) ? f.tankWinrate : null] : (scopeAfterPctZLR || winScopeKind) === 'career' ? [f.careerWinrate] : (scopeAfterPctZLR || winScopeKind) === 'session' ? [f.sessionWinrate] : (scopeAfterPctZLR || winScopeKind) === 'tank' ? [f.tankWinrate] : [f.sessionWinrate, f.careerWinrate, f.tankWinrate]; /* DH1706D16-ZFM08 винрейта танка в сессии в фактах нет, кроме полного покрытия */
    // biome-ignore format: компактно (лимит строк модуля)
    const labelField = metricAt < 0 ? null : metricAt === winMetricAt ? winScope : combinedZFM ? [null] : metricAt === lastAtIn('выживаем|виживан|survival') ? [f.sessionSurvival] : [f.sessionAccuracy]; /* DH1706D16-ZFM08 выживаемости/точности танка в сессии в фактах нет */
    if (labelField) {
      const vals = labelField.map(num).filter((x) => x != null);
      const okLabel = vals.some(
        (a) =>
          Math.abs(Math.round(a * 100) / 100 - v) < 0.005 ||
          Math.abs(Math.round(a * 10) / 10 - v) < 0.005 ||
          Math.abs(Math.round(a) - v) < 0.005,
      );
      if (!okLabel) return 'invented-percent-field:' + v;
    }
    pm = pctRe.exec(text);
  }
  // JA06-230 + П23CC-HA03/HA04: «средний урон 60» — число другого поля не факт урона; объём у ярлыка сужает пул до своего поля (сессии/карьеры/танка/последнего боя, эллипсис «…, карьеры 2000», «при карьере 2000»), число — токеном тысяч цели: «средний урон 2 000» честный.
  // biome-ignore format: компактно (лимит строк модуля)
  const dmgToken = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,3}(?:[ \\u00a0\\u2007\\u2009\\u202f.]\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)';
  // biome-ignore format: компактно (лимит строк модуля)
  const dmgScopeFacts = (scope) => scope === 'tank-session' ? [f.tankSessionAvgDamage, countNum(f.tankSessionBattles) != null && countNum(f.tankSessionBattles) === countNum(f.sessionBattles) ? f.sessionAvgDamage : null, countNum(f.tankSessionBattles) != null && countNum(f.tankSessionBattles) === countNum(f.tankBattles) ? f.tankAvgDamage : null] /* DH1706D16-ZFM08 сессионное среднее танка — свой факт, цифра сессии его не легализует */ : !scope ? [f.sessionAvgDamage, f.careerAvgDamage, f.tankAvgDamage, f.baseline, f.pace, f.targetDamage, f.lastDamage] : /сесси|сесі|session/.test(scope) ? [f.sessionAvgDamage, f.pace, f.targetDamage] : /карьер|карєр|career/.test(scope) ? [f.careerAvgDamage, f.baseline] : /последн|останн|last/.test(scope) ? [f.lastDamage] : [f.tankAvgDamage];
  // biome-ignore format: компактно (лимит строк модуля)
  const dmgCheck = (scope, tok) => { const v = parseGoalToken(tok); const facts = dmgScopeFacts(scope).map(num).filter((x) => x != null); return facts.some((a) => Math.abs(a - v) < 0.005 || Math.abs(Math.round(a) - v) < 0.005) ? null : v; };
  // biome-ignore format: компактно (лимит строк модуля)
  // DH1426D16-ZEA04/ZEA05: объём перед ярлыком и прилагательным
  // (карьерный/танковый/сессионный, на танке/по танку/в карьере) и
  // предлогом после (за/по карьеру) — тот же свой факт, не пул.
  const dmgLabelRe = new RegExp('(?:(карьерн[а-яё]*|танков[а-яё]*|сессионн[а-яё]*|на\\s+(?:этом\\s+)?танке|по\\s+танку|в\\s+карьере|по\\s+карьере|на\\s+танці|кар[\u2019\']єрн[а-яіїєґ]*)\\s+)?(?:средн[а-яё]*\\s+урон[а-яё]*|середн[а-яіїєґ]*\\s+(?:шкода|шкоди|урон[а-яіїєґ]*)|avg(?:erage)?\\s+damage|урон\\s+за\\s+бой|средн[а-яё]*\\s+за\\s+бой)(?:\\s+(сесси[а-яё]*|сесі[а-яіїєґ]*|session|карьер[а-яё]*|карєр[а-яіїєґ]*|career|танк[а-яёіїєґ]*|tank|на\\s+танке|на\\s+танці|(?:за|по|в)\\s+(?:карьер[а-яё]*|карєр[а-яіїєґ]*|сесси[а-яё]*|танк[а-яё]*)|последнего\\s+боя|останнього\\s+бою|last\\s+battle))?\\s*[:\\u2014-]?\\s*' + dmgToken, 'gi');
  let dm = dmgLabelRe.exec(text);
  // biome-ignore format: компактно (лимит строк модуля)
  while (dm !== null) { let dmgScope = (dm[2] || dm[1]) ? (dm[2] || dm[1]).toLowerCase() : null; if (dm[1] && dm[2] && ((/сесси|сесі|session/.test(dm[1].toLowerCase()) && /танк|tank/.test(dm[2].toLowerCase())) || (/танк|tank/.test(dm[1].toLowerCase()) && /сесси|сесі|session/.test(dm[2].toLowerCase())))) dmgScope = 'tank-session'; /* DH1706D16-ZFM08 оба объёма у ярлыка */ { const preZFM = text.slice(Math.max(0, dm.index - 64), dm.index).toLowerCase().split(/[.!?;,]/).pop(); const tnZFM = f.tankName ? String(f.tankName).toLowerCase() : ''; const preTankZFM = /танк|tank/.test(preZFM) || (tnZFM && preZFM.includes(tnZFM)); const preSessZFM = /сесси|сесі|session/.test(preZFM); const scopeTankZFM = !!dmgScope && /танк|tank/.test(dmgScope); const scopeSessZFM = !!dmgScope && /сесси|сесі|session/.test(dmgScope); if (((scopeSessZFM && preTankZFM) || (scopeTankZFM && preSessZFM) || (!dmgScope && preTankZFM && preSessZFM)) && !/(сильнее|слабее|выше|ниже|лучше|хуже|против|stronger|weaker|higher|lower)/.test(preZFM)) dmgScope = 'tank-session'; } /* DH1706D16-ZFM08 */ if (!dmgScope) { const pre = text.slice(Math.max(0, dm.index - 64), dm.index).toLowerCase(); const cmp = /(сесси[а-яё]*|сесі[а-яіїєґ]*|session|карьер[а-яё]*|карєр[а-яіїєґ]*|career|танк[а-яёіїєґ]*|tank)[^.!?]{0,24}(?:сильнее|слабее|выше|ниже|лучше|хуже|сильніше|слабше|вище|нижче|stronger|weaker|higher|lower)[^.!?]{0,24}(?:сесси|сесі|session|карьер|карєр|career|танк|tank)[^.!?]*:\s*$/.exec(pre); if (cmp) dmgScope = cmp[1];  if (!dmgScope) { const clauseH = pre.split(/[.!?;,]/).pop().trim(); const headH = /(карьер[а-яё]*|сесси[а-яё]*|танк[а-яё]*|карєр[а-яіїєґ]*|сесі[а-яіїєґ]*|career|session|tank)\s*(?::|—|-)?$/.exec(clauseH); const tnH = f.tankName ? String(f.tankName).toLowerCase() : ''; if (!/(?:сильнее|слабее|выше|ниже|лучше|хуже|stronger|weaker|higher|lower)/.test(clauseH)) dmgScope = headH ? headH[1] : tnH && (clauseH === tnH || clauseH.endsWith(' ' + tnH) || clauseH.endsWith(tnH + ':') || clauseH.endsWith(tnH + ' —')) ? 'танк' : null; } } /* ПDH0129D17-ZLR08 заголовок объёма перед ярлыком («Карьера: средний урон») — свой факт, не пул */ const bad = dmgCheck(dmgScope, dm[3]); if (bad !== null) return 'invented-damage-field:' + bad; dm = dmgLabelRe.exec(text); }
  const dmgCombinedReZFM = new RegExp('(?:(?:средн[а-яё]*\\s+урон[а-яё]*|середн[а-яіїєґ]*\\s+(?:шкода|шкоди)|avg(?:erage)?\\s+damage)\\s+(?:танка|танку|tank)\\s+(?:за\\s+сессию|за\\s+сесію|in\\s+the\\s+session)|(?:средн[а-яё]*\\s+урон[а-яё]*|avg(?:erage)?\\s+damage)\\s+(?:за\\s+сессию|за\\s+сесію)\\s+(?:на\\s+танке|на\\s+танці|on\\s+the\\s+tank))\\s*[:\\u2014-]?\\s*' + dmgToken, 'gi');
  let dcmZFM = dmgCombinedReZFM.exec(text); while (dcmZFM !== null) { const badZFM = dmgCheck('tank-session', dcmZFM[1]); if (badZFM !== null) return 'invented-damage-field:' + badZFM; dcmZFM = dmgCombinedReZFM.exec(text); } /* DH1706D16-ZFM08 формы «урон танка за сессию» */
  // DH1426D16-ZEA05: бои танка сверяются с tankBattles, сессионный
  // счётчик объём танка не легализует.
  const tankBattlesRe = /(?:бо[её]в\s+(?:на\s+(?:этом\s+)?танке|по\s+танку|на\s+танці)|(?:на\s+(?:этом\s+)?танке|по\s+танку)\s+бо[её]в|бо[её]в\s+танка|танк[а-яё]*\s*[:—-]\s*(\d[\d\s]*)\s*бо[её]в)\s*[:—-]?\s*(\d[\d\s]*)?/gi;
  let tbm = tankBattlesRe.exec(text);
  while (tbm !== null) {
    const vTb = parseGoalToken((tbm[1] || tbm[2] || '').trim());
    if (Number.isFinite(vTb) && (num(f.tankBattles) == null || Math.abs(num(f.tankBattles) - vTb) >= 0.005))
      return 'invented-tank-battles:' + vTb;
    tbm = tankBattlesRe.exec(text);
  }
  // biome-ignore format: компактно (лимит строк модуля)
  const dmgEllipsisRe = new RegExp('(?:^|[,;]\\s+|\\s+при\\s+|\\s+а\\s+)(сесси[а-яё]*|сесі[а-яіїєґ]*|session|карьер[а-яё]*|карєр[а-яіїєґ]*|career|танк[а-яёіїєґ]*|tank)\\s*[:\\u2014-]?\\s*' + dmgToken + '(?!\\d)(?!\\s*(?:%|бо[еёя]|бо[їі]в|побед|перемог|поражен|пораз|wins?|losses|battles))', 'gi');
  let em = dmgEllipsisRe.exec(text);
  // biome-ignore format: компактно (лимит строк модуля)
  while (em !== null) { const clause = text.slice(Math.max(0, em.index - 64), em.index).toLowerCase().split(/[.!?\n]/).pop(); if (/средн[а-яё]*\s+урон|середн[а-яіїєґ]*\s+(?:шкода|шкоди|урон)|avg(?:erage)?\s+damage/.test(clause)) { const bad = dmgCheck(em[1].toLowerCase(), em[2]); if (bad !== null) return 'invented-damage-field:' + bad; } em = dmgEllipsisRe.exec(text); } /* ПDH0129D17-ZLR08 ярлыки без слова «урон» и соседние поля сверяются со своим фактом полным sweep: среднее объёма, всего урона, темп, база, последний урон. */ { const lowZLR = text.toLowerCase(); const badZLR = (tok, facts) => { const v = parseGoalToken(tok); const vals = facts.map(num).filter((x) => x != null); return vals.some((a) => Math.abs(a - v) < 0.005 || Math.abs(Math.round(a) - v) < 0.005) ? null : v; }; const avgScopeZLR = (s) => /карьер|карєр|career/.test(s) ? [f.careerAvgDamage] : /танк|tank/.test(s) ? [f.tankAvgDamage] : [f.sessionAvgDamage, f.pace]; for (const m of lowZLR.matchAll(/(?:средн[а-яё]*|середн[а-яіїєґ]*|average|avg)(?:\s+(?:значение|значення|value))?\s+(?:по\s+|у\s+|в\s+|на\s+)?(карьер[а-яё]*|сесси[а-яё]*|танк[а-яё]*|карєр[а-яіїєґ]*|сесі[а-яіїєґ]*|career|session|tank)\s*[:—-]?\s*(\d+(?:[.,]\d+)?)(?!\d)(?!\s*(?:%|бо[еёя]|бо[їі]в|побед|перемог|поражен|пораз|wins?|losses|battles))/g)) { const bad = badZLR(m[2], avgScopeZLR(m[1])); if (bad !== null) return 'invented-damage-field:' + bad; } for (const m of lowZLR.matchAll(/(карьер[а-яё]*|сесси[а-яё]*|танк[а-яё]*|career|session|tank)\s+(?:средн[а-яё]*|average|avg)\s*[:—-]?\s*(\d+(?:[.,]\d+)?)(?!\d)(?!\s*(?:%|бо[еёя]|побед|поражен|wins?|losses|battles))/g)) { const bad = badZLR(m[2], avgScopeZLR(m[1])); if (bad !== null) return 'invented-damage-field:' + bad; } for (const m of lowZLR.matchAll(/(?:(?:всего|итого|суммарно|в\s+сумме|total)\s+(?:урона|урон|damage)|(?:урона|damage)\s+(?:всего|итого|total))\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/g)) { const bad = badZLR(m[1], [f.sessionDamageTotal]); if (bad !== null) return 'invented-session-damage-total:' + bad; } for (const m of lowZLR.matchAll(/(?<![а-яёa-z])(?:темп|pace)(?:\s+урона)?\s*[:—-]?\s*(\d+(?:[.,]\d+)?)(?!\d)(?!\s*(?:%|бо[еёя]|минут|секунд|battles|minutes))/g)) { if (/(?:держи|держись|цель|минимум|не\s+ниже|не\s+менее|goal|target|at\s+least)[^.!?]{0,24}$/.test(lowZLR.slice(Math.max(0, m.index - 32), m.index))) continue; const bad = badZLR(m[1], [f.pace != null ? f.pace : f.sessionAvgDamage]); if (bad !== null) return 'invented-pace:' + bad; } for (const m of lowZLR.matchAll(/(?<![а-яёa-z])(?:баз[а-яё]*|baseline)(?:\s+урон[а-яё]*)?\s*[:—-]?\s*(\d+(?:[.,]\d+)?)(?!\d)(?!\s*(?:%|бо[еёя]|battles))/g)) { const bad = badZLR(m[1], [f.baseline]); if (bad !== null) return 'invented-baseline:' + bad; } for (const m of lowZLR.matchAll(/(?:последн[а-яё]*\s+урон[а-яё]*|урон[а-яё]*\s+последнего\s+боя|last\s+damage)\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/g)) { const bad = badZLR(m[1], [f.lastDamage]); if (bad !== null) return 'invented-last-damage:' + bad; } }
  return null;
}
module.exports = Object.freeze({
  safeGet,
  pick,
  num,
  countNum,
  pctNum,
  winrateFeasible,
  dmgNum,
  cleanTankName,
  containsInjection,
  redactSecrets,
  cleanTankType,
  winValue,
  currentStreak,
  SMALL_SAMPLE_BATTLES,
  FACT_KEYS,
  coherentFacts,
  lastOutcomeRecordViolation,
  directionViolation,
  metricFieldViolation,
});
