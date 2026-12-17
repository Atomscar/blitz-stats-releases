// Blitz Stats — раздел А4, ядро 3: п.68 экспорт/импорт настроек и сессий без секретов; API прежний — реэкспорт из section-a4.js (===).
// biome-ignore-all format: уплотнённое ядро (лимит 600 строк, ratchet)
const Pm228 = require('./pm228.js'); // ПМ 07:26: белый список импорта настроек
const { isObj, num } = require('./section-a4-core2.js'); // распил порция 1: общие хелперы
const { hasDuplicateJsonKeys, normalizeImportText, shrinkBackupDoc } = require('./section-a4-core6.js');
// __proto__ и прочие ключи — данные, не прототип (KF05).
function defData(out, k, value) { Object.defineProperty(out, k, { value, enumerable: true, writable: true, configurable: true }); }
// ---------- п.68: экспорт/импорт настроек и сессий (без секретов) ----------
const SETTINGS_BACKUP_VERSION = 1;
// П27FT-WI02 (остаток ПDH0359TW-TW05): канонический ключ идентичности
// аккаунта — safe integer >0 или цифровая строка с ведущими нулями;
// прочие типы ([123] и родня) своим аккаунтом не являются.
// П27FT-WI03: loose-bool канон guard-флагов миграций.
function guardOn230(v) { return !(v==null||v===false||v===0||v===0n||(typeof v==='string'&&['','false','0','no','n','off','нет','не','выкл','выключено', 'disabled'].includes(v.trim().toLowerCase()))); } // П28NT28-NT01
function canonAccountId230(v) {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return v;
  if (typeof v === 'string' && /^\d{1,16}$/.test(v.trim())) {
    const n = Number(v.trim());
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  return null;
}
// П25DG-RN02/RN03: обрезка боёв — только после сортировки по времени боя (epoch-сек/мс/строка/ISO), битая метка — самая старая; порядок входа не решает, какие бои новейшие.
// П29RP29: белый список колонок и канон базы дня/celebrated — как web QF (RP01-RP04).
const QF_COLS_RP = 'mastery battles wins losses winrate avgDamage damage avgDamageReceived damageRatio accuracy survival winSurvival avgXp xp fragsPerBattle frags deaths kdRatio spottedPerBattle spotted shotsPerBattle capturePerBattle droppedPerBattle avgBattleTime'.split(' ');
function cleanColsRP(v) { if (!Array.isArray(v)) return null; const seen = new Set(); const out = []; for (const k of v.slice(0, 64)) if (typeof k === 'string' && QF_COLS_RP.includes(k) && !seen.has(k)) { seen.add(k); out.push(k); } return out.slice(0, 24); }
function cleanDailyBaseRP(v) { if (!isObj(v)) return null; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v.date === 'string' ? v.date : ''); if (!m) return null; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3] || dt.getTime() > Date.now() + 864e5) return null; if (!Number.isInteger(v.battles) || v.battles < 0 || v.battles > 1e6) return null; const out = { date: v.date, battles: v.battles }; let dropped = 0; const aid = canonAccountId230(v.accountId != null ? v.accountId : v.account_id); if (aid != null) out.accountId = aid; else if (v.accountId != null || v.account_id != null) dropped++; const reg = typeof v.region === 'string' ? v.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (reg && ['eu', 'na', 'asia', 'ru'].includes(reg)) out.region = reg; else if (v.region != null) dropped++; for (const k of ['wins', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags']) { if (v[k] === undefined) continue; if (v[k] === null) out[k] = null; else if (Number.isInteger(v[k]) && v[k] >= 0 && v[k] <= (k === 'wins' || k === 'survived' ? v.battles : k === 'frags' ? 7 * v.battles : k === 'xp' ? 1e4 * v.battles : 5e4 * Math.max(1, v.battles))) out[k] = v[k]; else dropped++; } if (v.provisional === true) out.provisional = true; else if (v.provisional !== undefined) dropped++; for (const k of Object.keys(v)) if (!['date', 'battles', 'accountId', 'account_id', 'region', 'wins', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags', 'provisional'].includes(k)) dropped++; return { out, dropped }; }
function cleanCelebratedRP(v) { const entries = []; let total = 0; if (isObj(v)) for (const [k, val] of Object.entries(v)) { total++; if (total > 1000) continue; const ms = typeof val === 'number' && Number.isFinite(val) ? (val > 0 && val < 1e11 ? val * 1000 : val) : typeof val === 'string' && val.length <= 64 ? Date.parse(val) : NaN; if (k && k.length < 120 && k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1) && ms <= Date.now() + 86400000) entries.push([k, new Date(ms).toISOString(), ms]); } entries.sort((a, b) => a[2] - b[2]); const out = {}; for (const e of entries.slice(-300)) defData(out, e[0], e[1]); return { out, total, valid: entries.length, kept: Math.min(entries.length, 300) }; }
function battleAtMs230(b) { try { const v = b && typeof b === 'object' ? b.at : null; if (typeof v === 'number' && Number.isFinite(v)) return v > 0 && v < 1e11 ? v * 1000 : v; if (typeof v === 'string' && v.trim()) { const t = v.trim(); if (/^-?\d+(\.\d+)?$/.test(t)) { const n = Number(t); return n > 0 && n < 1e11 ? n * 1000 : n; } const ms = Date.parse(t); return Number.isFinite(ms) ? ms : -Infinity; } } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } return -Infinity; }
function sortBattlesByAt230(arr) { return arr.map((b, i) => [battleAtMs230(b), i, b]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1])).map((x) => x[2]); }
// ПСЕКР230: WG-ключ под его настоящим именем (application_id) и производные тоже режутся.
const SECRET_KEY_RE = /(apiKey|aiKey|geminiKey|analyticsKey|license|licence|hwid|token|password|passwd|passcode|secret|wgAuth|discordClientId|application_?id|api_?key|client_?id|clientSecret|credential|private|access_?key|wg_?key|cookie|bearer|oauth|authorization|authHeader|recovery|backupCodes|twoFactor|2fa|appId|seed|jwt|keystore|csrf|webhook|session_?id|sessionKey|(^|_)auth(_|$)|authToken|authCode|seedPhrase|mnemonic|(^|_)key(_|$)|^key$|(^|_)(code|pair)($|_))/i; // П26DW-TH03
// Невинные имена не теряем: allowlist только точные имена; authorName/authors/token_count — данные, authToken/tokenValue режутся.
const SECRET_ALLOW_RE = /^(token_?count|licensePlate|author|author[_-]?name|authors|monkey|hockey|donkey|turkey|hotkey|hotkeys|widgetHotkey|widgetViewHotkey|widgetQuitHotkey|keyboard|keybind|keybinds|hash_?rate)$/i; // П25CU-QN01 настоящие имена горячих клавиш
function isSecretKey(k) {
  const key = String(k);
  if (SECRET_ALLOW_RE.test(key)) return false;
  if (SECRET_KEY_RE.test(key)) return true;
  if (/(?:Pass|[_-]pass)$/.test(key)) return true; // П25DI-RU06: smtpPass/ftpPass/db_pass — секреты (compass не трогаем)
  const n = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['rating','league','place','ratingvalue','leaguename','placeinleague','leagueplace','rankplace','email'].includes(n)) return true; // П28NT28DH-NT01 выдуманный рейтинг и email не экспортируются, ratedMmRating цел
  // AT01: *Key любого вида (sshKey/masterKey/encryptionKey), PIN и
  // сид-фраза — секреты, а не поля экспорта.
  return ( n.includes('keyvalue') || ['recentnicknames','recentnicks','errorreporting','ageconfirmed','consentat','consentversion','replaydir','autostartpath','backupcode','analyticsid','aiinstallid','diaginstallid'].includes(n) /* П25DB-RE06 */ || // П24AX-LT02/LT03: приватное и key-value режутся как в пакете
    n === 'pass' ||
    n === 'pwd' ||
    n.endsWith('key') ||
    // KW02-230: keys/sshKeys/encryptionKeys, salt и hash — секреты.
    n.endsWith('keys') ||
    n.includes('salt') ||
    n.includes('hash') ||
    n.includes('checksum') || // ПDA1046D15-YN05 паритет scrubObject
    n.includes('fingerprint') ||
    n === 'pin' ||
    n.endsWith('pincode') ||
    n === 'otp' ||
    n.startsWith('otp') ||
    n.includes('passphrase') ||
    n.includes('totp') ||
    n.includes('seedphrase') ||
    n.includes('mnemonic') ||
    n.includes('authcode') ||
    // EO15: коды подтверждения/доступа — секреты экспорта.
    n.includes('verificationcode') ||
    n.includes('accesscode') ||
    n.includes('confirmationcode') ||
    n.includes('securitycode') ||
    n.includes('logincode') ||
    n.includes('onetimecode') ||
    // JS01-230: userAuth/authValue/signature/hmac — секреты экспорта
    // (author уже в allowlist выше и сюда не доходит).
    n === 'auth' ||
    (n.startsWith('auth') && !n.startsWith('author')) ||
    n.endsWith('auth') ||
    n.includes('signature') ||
    n.includes('hmac') ||
    n === 'sid' || n === 'xsrf' || n.includes('magiclink') || n.includes('clientassertion') || n.includes('codeverifier') || /^(?:sid|xsrf)(?:value|token|key|secret|code)$/.test(n) || n.includes('keymaterial') || n.includes('securityanswer') || n.includes('phonenumber') || n.includes('passportnumber') || n.includes('emailaddress') || n.includes('ssid') || n.includes('hookurl') || n.includes('latitude') || n.includes('longitude') || n.includes('homeaddress') || n.includes('birthdate') || n.includes('privatekeypem') // DH2226D16-ZJR объект не слабее текста // DH1459-IW03 + П28MS28-MS02 паритет scrub/среза
  );
}
const SECRET_IN_STRING_RE =
  /([?&#](?!(?:author|token[_-]?count|hotkey)=)[A-Za-z0-9_-]{0,64}(?:application_id|applicationId|api[_-]?key|access[_-]?token|refresh[_-]?token|id_token|token|client[_-]?secret|authorization|password|session|cookie|bearer|jwt|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|seed|webhook|secret|auth|code|pair)[A-Za-z0-9_-]{0,64}=)[^&#\s"']+/gi; // KX18-230
// ПDA1046D15-YN02/YN03/YN04/YN07: контейнер и YAML-блок после метки,
// секрет сегментом пути URL (паритет scrub YI03) и PII свободного
// текста экспорта (email/телефон/путь пользователя, паритет scrub).
const SECRET_LABEL_SRC230 = '(?:[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|application[_-]?id|client[_-]?id|seed|otp|pin)[A-Za-z0-9_-]{0,64}|key|пароль|токен|секрет)';
const SECRET_CONTAINER_RE230 = new RegExp('(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["\']?\\s*[:=])(' + SECRET_LABEL_SRC230 + ')(["\']?\\s*[:=]\\s*)(\\[(?:[^[\\]]|\\[[^\\]]*\\])*\\]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})', 'gi');
const SECRET_YAML_RE230 = new RegExp('(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["\']?\\s*:)(' + SECRET_LABEL_SRC230 + ')(["\']?\\s*:\\s*)[|>]\\s*(?:[+-]?\\d*)?[ \\t]*(?:\\r?\\n(?:[ \\t]+[^\\r\\n]*(?:\\r?\\n|$))+)', 'gi');
const SECRET_PATH_RE230 = /(\/(?!(?:author|token[_-]?count|hotkey)\/)[A-Za-z0-9_-]{0,64}(?:token|reset|verify|verification|magic|confirm|activate|activation|invite|password[-_]?reset|reset[-_]?password|(?:api|private|license)[_-]?key|(?:access|refresh)[_-]?token|secret|auth|cookie|bearer|jwt|pass(?:word|wd|code)|(?:security|access)[_-]?code|magic[-_]?link|key|session|hwid|otp|pin|csrf|signature)[A-Za-z0-9_-]{0,64}\/)[^/?#\s"']+/gi;
function normalizeSecretNameForms(str) { /* П24AX-LT04: percent/entity только при %/& — без квадратичного отката */ /* ПDA1046D15-YN01: диакритика/невидимки в имени секрета — к ASCII-корню до NFKC, как scrub */ const folded = str.replace(/([A-Za-z])\p{M}+/gu, '$1').replace(/(?<=[A-Za-z])[\u034f\u115f\u1160\u17b4\u17b5\u2800\u3164\uffa0]+(?=[A-Za-z:=])/g, '').replace(/[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff\u0100-\u017f]+/g, (w) => /[A-Za-z]/.test(w) && [...w].some((ch) => ch.codePointAt(0) > 127) ? w.normalize('NFD').replace(/\p{M}/gu, '') : w); let out = folded.normalize('NFKC'); if (/[\u200b-\u200d\ufeff]/.test(out)) out = out.replace(/[\u200b-\u200d\ufeff]/g, ''); if (out.includes('&')) out = out.replace(/&(?:#0*61|#x0*3d|equals);/gi, '=').replace(/&(?:#0*58|#x0*3a|colon);/gi, ':'); if (!out.includes('%')) return out; return out.replace(/[A-Za-z0-9_-]*(?:%[0-9A-Fa-f]{2}[A-Za-z0-9_-]*)+/g, (run) => /[A-Za-z]/.test(run.replace(/%[0-9A-Fa-f]{2}/g, '')) ? run.replace(/%([0-9A-Fa-f]{2})/g, (m, hex) => { const ch = String.fromCharCode(parseInt(hex, 16)); return /[A-Za-z0-9_-]/.test(ch) ? ch : m; }) : run); }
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
    .replace(/(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi, hideZJR) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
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
function stripSecrets(value, depth, state) {
  const d = depth || 0;
  if (d > 200) return null; // ПCY05-230: глубина 40 не режется молча
  if (typeof value === 'bigint') return String(value); // ПCY03-230
  if (typeof value === 'string') { const normShadow = normalizeSecretNameForms(value); if (normShadow !== value) { const cs = stripSecrets(normShadow, d + 1, state); if (typeof cs === 'string' && cs.includes('[скрыто]')) return cs; } // DH1649-KZ01
    // DY04: userinfo-регулярки квадратичны на длинной строке без '://'
    // (схема [a-z][a-z0-9+.-]* откатывается на каждой позиции) — только
    // при наличии '://' и с ограниченной длиной схемы/userinfo.
    let str = value.replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{12,}\b/g, (m) => /(secret|token|password|passwd|apikey|credential|privatekey)/i.test(m.replace(/[-_]/g, '')) ? '[скрыто]' : m) /* ПDH0929D16-ZY03 */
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
      .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]'); // ПDH0426D16-UZ02/UZ05 sweep экспорта настроек
    str = str.replace(/(?<![\p{L}\d_-])((?:код\s+)?(?:2fa|two[-_ ]?factor|mfa|totp|otp)(?:[-_ ]?code)?)(\s*[:=]\s*|\s+is\s+|\s+)(\d{4,12})(?!\d)/giu, '$1$2[скрыто]'); /* ПDH0129D17-ZLS04 подписанный код 2FA в свободном тексте экспорта настроек, паритет web-пакета */
    str = str.replace(/(?<![\p{L}\d_-])((?:backup|activation|recovery|redeem|gift|invite|promo|bonus)[-_ ]?codes?)(\s*[:=]\s*|\s+)(?!(?:enabled|disabled|required|missing|invalid|expired|скрыто|redacted)(?![\p{L}\d]))([A-Za-z0-9][A-Za-z0-9_-]{3,})/giu, '$1$2[скрыто]'); /* ПDH0129D17-ZLS06 backup/activation/recovery-коды подписью */
    str = hideLabelledZJR230(str); // DH2226D16-ZJR sweep
    if (str.includes('://')) {
      str = str
        .replace(
          /([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@:"']{1,256}:[^\s/@"']{1,512}@/gi,
          '$1[скрыто]@',
        )
        .replace(/([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@:"']{1,512}@/gi, '$1[скрыто]@');
    }
    // Паритет с вебом (blitz-db.js): XML-форма <apiKey>значение</apiKey>
    // режется, <author>/<tokenCount>/<hotkey> — данные (тот же точный
    // allowlist); сегменты имени ограничены {0,64} от backtracking.
    if (str.includes('<')) {
      str = str
        .replace(
          /<(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)(?:\s|\/?>))([A-Za-z0-9_-]{0,64}(?:api[_-]?key|token|secret|password|passwd|passphrase|credential|authorization|auth|bearer|jwt|key|pin|seed|salt|cookie|session|hwid|otp|csrf|signature|hmac|encryption|recovery|private[_-]?key|license[_-]?key|application[_-]?id)[A-Za-z0-9_-]{0,64})(?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*(?:\/>|>[^<]*<\/\1\s*>|>[\s\S]{0,8192}?<\/\1\s*>|>)/gi,
          '<$1>[скрыто]</$1>',
        )
        // KF03: <apiKey value="…"/> и <x apiKey="…"/> — атрибут тоже секрет.
        .replace(
          /(<(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)[A-Za-z0-9_-]{0,64}(?:api[_-]?key|token|secret|password|credential|auth|bearer|jwt|key|seed|cookie|session|hwid|csrf|private[_-]?key|license[_-]?key|webhook)[A-Za-z0-9_-]{0,64}\s[^>]*?\bvalue\s*=\s*)("[^"]*"|'[^']*')/gi,
          (_m, h, q) => h + q[0] + '[скрыто]' + q[0],
        )
        .replace(
          /(\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)[A-Za-z0-9_-]{0,64}(?:api[_-]?key|token|secret|password|credential|auth|bearer|jwt|key|seed|cookie|session|hwid|csrf|private[_-]?key|license[_-]?key|webhook)[A-Za-z0-9_-]{0,64}\s*=\s*)("[^"]*"|'[^']*')/gi,
          (_m, h, q) => h + q[0] + '[скрыто]' + q[0],
        );
    }
    // KF04: голые Basic/JWT/PEM без имени поля — тоже секреты.
    if (/basic|eyJ|BEGIN/i.test(str)) {
      str = str
        .replace(/-----BEGIN[^-]*-----[\s\S]*?(?:-----END[^-]*-----|$)/gi, '[скрыто]')
        .replace(/\bBasic\s+[A-Za-z0-9+/=_-]{4,}/gi, 'Basic [скрыто]')
        .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто]');
    }
    return (
      str.replace(/(?<![\p{L}])((?:(?:my|the|your|our|мой|ваш|наш|твой)\s+)?(?:password|passwd|passphrase|passcode|secret|token|api\s+key|access\s+token|license\s+key|licence\s+key|пароль|токен|секрет|ключ(?:\s+(?:wg|wargaming|api|лицензии|активации))?|пинкод|пин|pin))(\s+(?:is|—|–|-)\s+|\s*[—–]\s*)([^\r\n]+)/giu, (m, label, sep, val) => /^(?:\[)?скрыто\b/i.test(val.trim()) || /^(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long|same|different|new|old|current|correct|accepted|rejected|locked|blocked|forgotten|saved|stored|entered|typed|shown|not|no|yes|true|false|here|there|this|that|good|bad|valid|active|inactive|enabled|disabled|optional|mandatory|secure|safe|private|public|personal|unique|random|generated|temporary|permanent|нужен|нужна|нужно|требуется|неверный|неверна|неверно|истёк|истек|изменён|изменен|сброшен|пустой|пуст|неизвестен|скрыт|виден|сильный|слабый|короткий|длинный|новый|старый|текущий|правильный|сохранён|сохранен|введён|введен|нет|да|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|это|этот|эта)(?![\p{L}])/iu.test(val.trim()) ? m : label + sep + '[скрыто]') /* П29PC29-PC01 фразовая подпись секрета: password is/пароль —/the token is, проза без значения цела */.replace(/(?<![\p{L}])((?:wg|wargaming)\s+key)(\s+)([^\s,;"'&]+)/giu, (m, label, sep, val) => /^(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long|same|different|new|old|current|correct|accepted|rejected|locked|blocked|forgotten|saved|stored|entered|typed|shown|not|no|yes|true|false|here|there|this|that|good|bad|valid|active|inactive|enabled|disabled|optional|mandatory|secure|safe|private|public|personal|unique|random|generated|temporary|permanent|нужен|нужна|нужно|требуется|неверный|неверна|неверно|истёк|истек|изменён|изменен|сброшен|пустой|пуст|неизвестен|скрыт|виден|сильный|слабый|короткий|длинный|новый|старый|текущий|правильный|сохранён|сохранен|введён|введен|нет|да|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|это|этот|эта)(?![\p{L}])/iu.test(val) ? m : label + sep + '[скрыто]') /* П29PC29-PC01 WG key <значение> без разделителя */
        .replace(SECRET_CONTAINER_RE230, '$1$2[скрыто]')
        .replace(SECRET_YAML_RE230, '$1$2[скрыто]\n')
        .replace(SECRET_PATH_RE230, '$1[скрыто]')
        .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]') /* П28OG28DH-OG03 кап email: без квадратичного отката на длинном токене */
        .replace(/\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|\+\d{1,3}[ -]?\(\d{2,4}\)(?:[ -]\d{2,4}){1,3}\b|\+\d{9,15}\b/g, '[скрыто: телефон]')
        .replace(/(^|[\\/\s"'(])((?:Users|Profiles|Documents and Settings)[\\/]+)[^\\/\r\n"']+/gi, '$1$2[пользователь]')
        .replace(/([\\/]+)[^\\/\r\n"']+([\\/]+AppData(?=[\\/]|$))/gi, '$1[пользователь]$2')
        .replace(/(\/home\/)[^/\r\n"':]+/g, '$1[пользователь]')
        .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}|https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}|\bglpat-[A-Za-z0-9_-]{8,}|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bnpm_[A-Za-z0-9]{16,}|\bpypi-[A-Za-z0-9_-]{16,}|\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/gi, '[скрыто]') // П25CF-OX03
        .replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi, '[скрыто]') .replace(/https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]+/gi, '[скрыто]') .replace(/(\\"[A-Za-z0-9_-]{0,64}(?:api[_-]?key|token|secret|password|passwd|auth|cookie|session|bearer|jwt|csrf|hwid|webhook|seed|credential|private[_-]?key|license[_-]?key|application[_-]?id|client[_-]?secret)[A-Za-z0-9_-]{0,64}\\"\s*:\s*\\")[^"\\]*(\\")/gi, '$1[скрыто]$2') // П24AX-LT03: экранированный JSON внутри строки
        .replace(/\bBS-[A-Za-z0-9-]{8,}\b|\b[A-Z0-9]{4}(?:[-_. ][A-Z0-9]{4}){3,4}\b|\b(?:[A-Z0-9]{20}|(?=[A-Z0-9]*\d)[A-Z0-9]{21,})\b/gi, '[скрыто]') // П25CU-QM01 + П28OG28DH-OG01 голый токен 21+ с цифрой BS+5 групп+голая форма
        .replace(/\b(api[_-]?key|access[_-]?token|token|secret|password|cookie|session|auth|bearer|jwt|credential|webhook|sid|xsrf|key)\s*,\s*(?:(?=[^\s,;"'&]*\d)[^\s,;"'&]+|[A-Za-z0-9_-]{20,})/gi, '$1=[скрыто]') // DH1459-IW01 запятая: токен-подобное значение
        // auth\w*/token\w*: authToken/authorization/tokenValue режутся,
        // author/authorName/authors/tokenCount/token_count — нет.
        .replace(
          /("(?:api[_-]?key|application_?id|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passphrase|secret|token(?!_?count")\w*|authorization|cookie|signature|hmac|auth(?!or(?:[_-]?name|s)?")\w*|otp\w*|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|session[_-]?id|webhook|seed)"\s*:\s*")[^"]*(")/gi,
          '$1[скрыто]$2',
        )
        .replace(
          // KW01-230: числовой JSON и wgKey/clientId
          /("(?:api[_-]?key|wg[_-]?key|client[_-]?id|application_?id|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passphrase|secret|token(?!_?count")\w*|authorization|cookie|signature|hmac|auth(?!or(?:[_-]?name|s)?")\w*|otp\w*|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|session[_-]?id|webhook|seed|salt|hash|keys)"\s*:\s*)(?:"[^"]*"|-?\d[\d.eE+-]*|true|false|null)/gi,
          '$1"[скрыто]"',
        )
        // JS04-230: single-quote «JSON» — тот же секрет, другие кавычки.
        .replace(
          /('(?:api[_-]?key|application_?id|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passphrase|secret|token(?!_?count')\w*|authorization|cookie|signature|hmac|auth(?!or(?:[_-]?name|s)?')\w*|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|session[_-]?id|webhook|seed)'\s*:\s*')[^']*(')/gi,
          '$1[скрыто]$2',
        )
        // JS03-230 + паритет с вебом: Digest response=/signature=/hmac= —
        // значение в кавычках вырезается целиком (с пробелами, без
        // висячей кавычки), без кавычек — до пробела/запятой/';'.
        .replace(
          /\b(response|signature|hmac)(\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
          '$1$2[скрыто]',
        )
        // Паритет с вебом: cookie="a b"/application_id='a b' и прочие
        // секретные имена с quoted-значением через '=' или ':' режутся
        // целиком; точный allowlist author/tokenCount/hotkey живёт,
        // hotkeyApiKey по подстроке не проходит.
        .replace(
          /((?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybind|keybinds)["'`]?\s*[:=])[A-Za-z0-9_-]{0,64}(?:application[_-]?id|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passphrase|secret|token|authorization|cookie|bearer|jwt|signature|hmac|auth|otp|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|webhook|seed|session)[A-Za-z0-9_-]{0,64}["'`]?\s*[:=]\s*(?:(?:bearer|token|basic)\s+)?)("[^"]*"|'[^']*')/gi,
          // Кавычка значения сохраняется: single-quote форма не
          // превращается в double-quote при повторном проходе.
          (_m, head, quoted) => head + quoted[0] + '[скрыто]' + quoted[0],
        )
        .replace(
          /\bAuthorization:\s*(?:Bearer|Token|Basic)\s+[^\s,;"']+/gi,
          'Authorization: [скрыто]',
        )
        .replace(/\bCookie:\s*[^\n]+/gi, 'Cookie: [скрыто]')
        .replace(SECRET_IN_STRING_RE, '$1[скрыто]')
        // KW01-230 + фаза 14 (338): key= режется и в query (?key=),
        // и голой формой в тексте; monkey/hotkey — данные (граница
        // слова слева не даёт съесть их хвост).
        .replace(/(?<![A-Za-z0-9_-])(key\s*[:=;|]\s*)[^&#\s"']+/gi, '$1[скрыто]')
        .replace(
          /\b(password|passwd|passcode|pass|pwd|application_?id|session_?id|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|webhook|seed|api[_-]?key|wg[_-]?key|client[_-]?id|access[_-]?token|refresh[_-]?token|client[_-]?secret|id_token|token(?!_?count\b)\w*|secret|authorization|auth(?!or(?:[_-]?name|s)?\b)\w*|cookie|salt|hash|sid|xsrf|magic[_-]?link|one[_-]?time[_-]?code|client[_-]?assertion|code[_-]?verifier)\s*[:=;|]\s*(?:(?:Bearer|Token|Basic)\s+)?[^\s,;"'&]+/gi, // П25DI-RU03: значение останавливается на &, соседние параметры URL целы
          '$1=[скрыто]',
        )
        // KX18-230: префиксные ключи plain-формы (mySessionId=, userAuth=,
        // xCookieValue=, myBearer=), allowlist author/tokenCount/hotkey жив.
        .replace(
          /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybind|keybinds)["'`]?\s*[:=])([A-Za-z0-9_-]{0,64}(?:application[_-]?id|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passphrase|secret|token|authorization|cookie|bearer|jwt|signature|hmac|auth|otp|private[_-]?key|license(?:[_-]?key)?|hwid|csrf|webhook|seed|session)[A-Za-z0-9_-]{0,64})["'`]?\s*[:=]\s*(?:(?:bearer|token|basic)\s+)?(?!(?:\[)?скрыто)[^\s,;"'&]+/gi,
          '$1=[скрыто]',
        )
        .replace(/Bearer\s+[^\s,;"']+/gi, 'Bearer [скрыто]') // ФF-230: короткий токен — тоже токен
        .replace(/(ключ\s+(?:WG|Wargaming)\s*[:=]\s*)[^\s,;"'&]+/gi, '$1[скрыто]') // П24BG-MT07
        .replace(/\b(token|api[_-]?key|secret|password|license(?:[_-]?key)?)\s+(?=[^\s,;"']*\d)[^\s,;"']+/gi, '$1 [скрыто]') // П24BG-MT07 пробельная форма
        // DH1429-IN09: mykey/*key и русские метки пароль/ключ, паритет web;
        // monkey/hotkey/keyboard/keybind — данные (allowlist).
        .replace(
          /(?<![A-Za-z0-9_-])(?!(?:monkey|hockey|donkey|turkey|hotkey|hotkeys|keyboard|keybind|keybinds)\s*[:=])([A-Za-z0-9_-]{0,64}key|пароль|ключ)(\s*[:=]\s*)[^\s,;"'&]+/gi,
          '$1$2[скрыто]',
        )
        // П25BX-NY04: многословные русские подписи секретов.
        .replace(
          /((?:ключ\s+лицензии|код\s+(?:подтверждения|доступа|безопасности)|(?:мой|ваш|наш|твой)\s+(?:токен|пароль|ключ|секрет|код)|токен|секрет|пинкод)\s*[:=]\s*)[^\s,;"'&]+/gi,
          '$1[скрыто]',
        )
        // П25DI-RU02: те же многословные подписи, что скрывает диагностика
        // (PZ01), чистятся и экспортом; пробельная форма без разделителя —
        // только токеноподобное значение (цифра или длина), проза цела.
        .replace(
          /(?<![\p{L}])(ключ\s+(?:лицензии|активации|wg|wargaming|api)|лицензионный\s+ключ|токен\s+доступа|код\s+активации|код\s+подтверждения|одноразовый\s+код|seed[ -]phrase|mnemonic[ -]phrase|recovery[ -]phrase|activation\s+(?:code|key)|пароль\s+пользователя|(?:мой|ваш|наш|твой)\s+(?:ключ|токен|секрет|пароль)|ключ|токен|секрет|пароль)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n]+)/giu, /* П28OG28DH-OG02 пробельные подписи */
          (m, label, sep, val) => {
            if (/[:=]|->|=>|\bis\b/.test(sep) || /^["']/.test(val)) return label + ' [скрыто]';
            const v = val.trim();
            const first = v.split(/\s+/)[0];
            return /\d/.test(first) || first.length >= 16 || (/phrase/.test(label) && v.split(/\s+/).length >= 3)
              ? label + ' [скрыто]'
              : m;
          },
        )
        // П25DI-RU06: подпись вида smtpPass/ftpPass/db_pass в строке.
        .replace(
          /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{1,64}(?:Pass|[_-]pass))(["']?\s*[:=]\s*["']?|\s+)(?!(?:\[)?скрыто)([^\s,;"'&]+)/g,
          (m, name, sep, val) =>
            /[:=]/.test(sep) || /\d/.test(val) || val.length >= 16 ? name + '=[скрыто]' : m,
        )
        // П26DT-SX09: многословные подписи и русские метки с [:=]/is —
        // паритет пакетной чистки: application id, ключ API,
        // license key is, токен:, pin:.
        .replace(
          /(?<![\p{L}])(application\s+id|api\s+key|access\s+token|refresh\s+token|client\s+secret|private\s+key|license\s+key|licence\s+key|ключ\s+api|ключ\s+wg|ключ\s+wargaming|токен|пинкод|пин|pin)(["']?\s*(?:[:=]|\bis\b)\s*["']?|\s+)([^\s,;"'&]+)/giu, /* П28OG28DH-OG02 my api key <значение> */
          (m, label, sep, val) =>
            ((/\bis\b/i.test(sep) && !/\d/.test(val) && val.length < 12) || (!/[:=]|\bis\b/i.test(sep) && !/\d/.test(val) && val.length < 16))
              ? m
              : label + sep + '[скрыто]',
        )
    );
  }
  // KF10: невозможное — null, не NaN/Infinity/Symbol/function как есть.
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (!value || typeof value !== 'object') {
    return typeof value === 'symbol' || typeof value === 'function' ? null : value;
  }
  if (value instanceof RegExp) return null;
  // ПCY04-230: Map/Date/Set не теряются молча в {}.
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  // JS02-230: бинарное (Buffer/TypedArray/ArrayBuffer) в экспорт не
  // едет: байты секрета как {"0":83,...} — та же утечка, только цифрами.
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return null;
  // AT02/HB02-230: цикл/общие ссылки (включая Map/Set) не дают
  // экспоненциальный обход: активный предок -> null, завершённый
  // объект переиспользуется из мемо.
  const st = state || { memo: new WeakMap(), active: new Set() };
  if (st.active.has(value)) return null;
  if (st.memo.has(value)) return st.memo.get(value);
  if (value instanceof Map || value instanceof Set) {
    st.active.add(value);
    let outColl;
    if (value instanceof Map) {
      outColl = {};
      for (const [k, v] of value) {
        // KF05: объектный ключ не становится '[object Object]',
        // __proto__ — данные через defineProperty, не прототип.
        if (typeof k !== 'string' && typeof k !== 'number') continue;
        const key = String(k);
        if (isSecretKey(key)) continue;
        defData(outColl, key, stripSecrets(v, d + 1, st));
      }
    } else {
      outColl = Array.from(value).map((v) => (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~+/=-]{11,}$/.test(v) ? '[скрыто]' : stripSecrets(v, d + 1, st))); // ПDA1046D15-YN06 голая токеноподобная строка Set
    }
    st.active.delete(value);
    st.memo.set(value, outColl);
    return outColl;
  }
  st.active.add(value);
  let out;
  if (Array.isArray(value)) {
    out = []; // KW05-230: getter элемента -> null, не падение экспорта
    for (let i = 0; i < value.length; i++) { // П24BG-MT04: массив не режется молча (капы — у производителей/импорта)
      // MAXR2-T5
      let v = null;
      try {
        v = value[i];
      } catch (_e) {
        v = null;
      } // KW05: getter -> null
      out.push(stripSecrets(v, d + 1, st));
    }
  } else {
    out = {};
    for (const k of Object.keys(value)) {
      if (isSecretKey(k)) continue;
      let v;
      try {
        v = value[k];
      } catch (_e) {
        continue; // EO17: бросающий getter пропускает поле, не весь экспорт
      }
      if (typeof v === 'symbol' || typeof v === 'function' || v === undefined) continue;
      // ПCY43-230: __proto__ — собственный ключ данных, не прототип.
      defData(out, k, stripSecrets(v, d + 1, st));
    }
  }
  st.active.delete(value);
  st.memo.set(value, out);
  return out;
}
// П27EQ-DH-VI07: экспорт «без ключей» не несёт живой секрет и в свободном тексте (цель с вставленным ключом): значения секретных полей исходного store вырезаются дословно из всего документа.
function collectLiveSecretValues230(root) { const out = new Set(); const seen = new WeakSet(); let budgetWX = 500000; const walk = (v, key, d) => { if (budgetWX-- <= 0 || d > 64 || v == null) return; /* DH0746D16-WX09 глубокий секрет собирается, бюджет против раздувания */ if (typeof v === 'string') { if (key && isSecretKey(key) && !/^(recentnicknames|recentnicks)$/.test(String(key).toLowerCase().replace(/[^a-z0-9]/g, '')) && v.length >= 4 /* DH1519D16-ZEO03 ники недавних — приватные, не секреты: дословный скраб собственный ник не прячет */ && !/^(true|false|null|none|undefined)$/i.test(v)) out.add(v); /* ПDH0929D16-ZY09 */ return; } if (typeof v !== 'object' || seen.has(v)) return; seen.add(v); try { if (Array.isArray(v)) v.forEach((x) => { walk(x, key, d + 1); }) /* П28NO28 biome useIterableCallbackReturn */; else Object.keys(v).forEach((k) => { try { walk(v[k], k, d + 1); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } }); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } }; walk(root, '', 0); return [...out].sort((a, b) => b.length - a.length); }
function cleanExportWarningZT(w) {
  const raw = String(w).replace(/[\uE000\uE001]/g, '');
  const m = /^(settingsBackup\.(?:sessionBattles|session)|sessionBattles|sessionTanksBase|session):/.exec(raw);
  if (!m) return stripSecrets(raw, 0);
  const rest = stripSecrets(raw.slice(m[0].length), 0);
  return m[1] + ':' + (typeof rest === 'string' ? rest : '');
} /* DH0906D16-ZT04 собственный session-префикс не секрет, остаток чистится как раньше */
function scrubExactLiveSecrets230(value, liveSecretSource) { return scrubExactSecrets230(value, collectLiveSecretValues230(liveSecretSource), 0); } /* ПDH0929D16-ZY03 дословная чистка живых секретов экспортов статистики/выборки */
function scrubExactSecrets230(value, secrets, d) { if (!secrets.length || d > 200) return value; if (typeof value === 'string') { let out = value; const encodedFormsZMC = (sec) => { try { if (typeof sec !== 'string' || sec.length < 4 || sec.length > 4096) return []; const bytes = new TextEncoder().encode(sec); let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); }); const b64 = btoa(bin); const url = b64.replace(/\+/g, '-').replace(/\//g, '_'); const dbl = btoa(b64); const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''); return [...new Set([b64, b64.replace(/=+$/, ''), url, url.replace(/=+$/, ''), dbl, dbl.replace(/=+$/, ''), hex, encodeURIComponent(sec)])].filter((f) => f && f !== sec && f.length >= 8); } catch (_e) { return []; } }; /* DH0204D17-ZMC05 обратимые кодировки живого секрета */ const formsZMC = [...new Set(secrets.flatMap((sec) => [sec, ...encodedFormsZMC(String(sec))]))].sort((a, b) => String(b).length - String(a).length); for (const sec of formsZMC) { if (/^[0-9a-f]{8,}$/.test(String(sec))) out = out.replace(new RegExp(String(sec), 'gi'), '[скрыто]'); else if (out.includes(sec)) out = out.split(sec).join('[скрыто]'); } return out; } /* DH0204D17-ZMC05 */ if (Array.isArray(value)) return value.map((x) => scrubExactSecrets230(x, secrets, d + 1)); if (value && typeof value === 'object') { const out = {}; for (const k of Object.keys(value)) defData(out, scrubExactSecrets230(k, secrets, d + 1), scrubExactSecrets230(value[k], secrets, d + 1)); return out; } return value; }
function buildSettingsBackup(store, appVersion) {
  const rawStoreOP = store || {}; const droppedTopOP = (() => { try { return isObj(rawStoreOP) ? Object.keys(rawStoreOP).filter((k) => { try { void rawStoreOP[k]; return false; } catch (_e) { return true; } }) : []; } catch (_e) { return ['store']; } })(); const s = rawStoreOP && typeof rawStoreOP === 'object' ? stripSecrets(rawStoreOP, 0) : {}; // П28OP28-OP04 снимок store: бросающий геттер пропускает поле, не роняет экспорт; живые секреты ниже — из исходного store
  // DH1429-IN02: без аккаунта сессия/цели/вотчлист прежнего игрока не едут.
  const hasAcc = !!(s.account && (s.account.account_id != null || s.account.nickname));
  // П28MR28-MR02 (остаток IN02/JW06): чужие разделы/строки под своим
  // аккаунтом не едут; watchlist — другие игроки намеренно.
  const ownCanonMR = hasAcc ? canonAccountId230(s.account.account_id) : null; const ownRegMR = hasAcc && typeof s.account.region === 'string' ? s.account.region.trim().toLowerCase().replace(/^com$/, 'na') : '';
  const alienMR = (r) => { if (!isObj(r)) return false; const rids = [r.accountId, r.account_id, r.ownerAccountId, r.owner_account_id].filter((v) => v != null && v !== ''); if (rids.some((v) => ownCanonMR == null || canonAccountId230(v) !== ownCanonMR)) return true; return [r.region, r.ownerRegion, r.owner_region].some((v) => { const rr = typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null; return v != null && String(v).trim() !== '' && (!['eu', 'na', 'asia', 'ru'].includes(rr) || !!(ownRegMR && rr !== ownRegMR)); }); };
  const battlesAllMR = hasAcc && Array.isArray(s.sessionBattles) ? s.sessionBattles.filter((b) => !alienMR(b)) : []; const battles = sortBattlesByAt230(battlesAllMR).slice(-100); // KW03 + П25DA-RE04
  const goalsMR = hasAcc && Array.isArray(s.goals) ? s.goals.filter((g) => !alienMR(g)) : []; const sessionMR = hasAcc && !alienMR(s.session) ? s.session || null : null; const dailyGoalsMR = hasAcc && !alienMR(s.dailyGoals) ? s.dailyGoals || null : null;
  // DH2219-PU03: обрезки файла настроек названы предупреждениями.
  const exportWarnings = droppedTopOP.length ? ['недоступные для чтения поля store опущены при экспорте: ' + droppedTopOP.slice(0, 8).join(', ') + (droppedTopOP.length > 8 ? ' и ещё ' + (droppedTopOP.length - 8).toLocaleString('ru-RU') : '')] : []; // П28OP28-OP04 + DH1729D16-ZFX06 остаток назван
  if (hasAcc && Array.isArray(s.sessionBattles) && battlesAllMR.length < s.sessionBattles.length) exportWarnings.push('sessionBattles: отброшено боёв чужого аккаунта ' + (s.sessionBattles.length - battlesAllMR.length).toLocaleString('ru-RU')); if (hasAcc && Array.isArray(s.goals) && goalsMR.length < s.goals.length) exportWarnings.push('goals: отброшено целей чужого аккаунта ' + (s.goals.length - goalsMR.length).toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */
  if (hasAcc && s.session && sessionMR === null) exportWarnings.push('session: сессия чужого аккаунта отброшена'); if (hasAcc && s.dailyGoals && dailyGoalsMR === null) exportWarnings.push('dailyGoals: цели дня чужого аккаунта отброшены');
  const futureBattlesZBU = battlesAllMR.filter((b) => battleAtMs230(b) > Date.now() + 86400000).length; if (futureBattlesZBU) exportWarnings.push('sessionBattles: боёв с будущей датой ' + futureBattlesZBU.toLocaleString('ru-RU') + /* DH2349D16-ZKR04 */ ' — дата таких боёв не восстановится при импорте'); /* DH1129D16-ZBU06 */
  if (battlesAllMR.length > battles.length)
    exportWarnings.push('sessionBattles обрезан до ' + battles.length.toLocaleString('ru-RU') + ' из ' + battlesAllMR.length.toLocaleString('ru-RU')); /* DH1729D16-ZFX07 группировка */
  if (goalsMR.length > 50)
    exportWarnings.push('goals обрезан до 50 из ' + goalsMR.length.toLocaleString('ru-RU')); /* DH2349D16-ZKR04 группировка тысяч */
  const watchDedupZY = (() => { if (!hasAcc || !Array.isArray(s.watchlist)) return []; const seenIdZY = new Set(); const seenNameZY = new Set(); return s.watchlist.filter((w) => { if (!w || typeof w !== 'object') return true; const regZY = typeof w.region === 'string' ? w.region.trim().toLowerCase().replace(/^com$/, 'na') : ''; const widZY = w.account_id != null ? w.account_id : w.accountId; const canonWidZY = canonAccountId230(widZY); const nameZY = typeof w.nickname === 'string' && w.nickname.trim() ? regZY + ':' + w.nickname.trim().toLowerCase() : null; const idZY = widZY != null ? regZY + ':' + (canonWidZY != null ? canonWidZY : widZY) : null; /* DH1129D16-ZBU05 */ if ((idZY && seenIdZY.has(idZY)) || (nameZY && seenNameZY.has(nameZY))) return false; if (idZY) seenIdZY.add(idZY); if (nameZY) seenNameZY.add(nameZY); return true; }); })(); /* ПDH0929D16-ZY02 дубль watchlist дедупится на экспорте, как цели/бои, собственный файл импортируется пакетным путём */
  if (hasAcc && Array.isArray(s.watchlist) && watchDedupZY.length < s.watchlist.length)
    exportWarnings.push('watchlist: отброшено дублей ' + (s.watchlist.length - watchDedupZY.length).toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */
  if (watchDedupZY.length > 10)
    exportWarnings.push('watchlist обрезан до 10 из ' + watchDedupZY.length.toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */
  /* DH0746D16-WX03 записи вотчлиста, которые импорт отбросит (нет целого account_id, пустой ник, битый регион), названы при экспорте */
  if (hasAcc && Array.isArray(s.watchlist)) { const badWatchWX = watchDedupZY.slice(0, 10).filter((w) => { if (!isObj(w)) return true; const wid = canonAccountId230(w.account_id != null ? w.account_id : w.accountId); /* DH1129D16-ZBU05 */ const nick = typeof w.nickname === 'string' ? w.nickname : w.name; const reg = typeof w.region === 'string' ? w.region.trim().toLowerCase().replace(/^com$/, 'na') : w.region; return !(Number.isSafeInteger(wid) && wid > 0) || !(typeof nick === 'string' && nick.trim()) || (w.region != null && !['eu', 'na', 'asia'].includes(reg)); }).length; if (badWatchWX) exportWarnings.push('watchlist: записей без валидного account_id/ника/региона ' + badWatchWX.toLocaleString('ru-RU') + /* DH2349D16-ZKR04 */ ' — обратный импорт их отбросит'); }
  const colsRP = Array.isArray(s.vehiclesColumns) ? cleanColsRP(s.vehiclesColumns) : null; if (Array.isArray(s.vehiclesColumns) && colsRP.length < new Set(s.vehiclesColumns).size) exportWarnings.push('vehiclesColumns: отброшено неизвестных/лишних колонок ' + (new Set(s.vehiclesColumns).size - colsRP.length).toLocaleString('ru-RU') + /* DH2349D16-ZKR04 */ ' (белый список, кап 24)'); // П29RP29-RP02/RP04
  const dailyRP = hasAcc && s.dailyBase && !alienMR(s.dailyBase) ? cleanDailyBaseRP(s.dailyBase) : null; if (hasAcc && s.dailyBase && !alienMR(s.dailyBase) && (!dailyRP || dailyRP.dropped)) exportWarnings.push(dailyRP ? 'dailyBase: отброшено невалидных полей ' + dailyRP.dropped.toLocaleString('ru-RU') : /* DH2349D16-ZKR04 */ 'dailyBase: битая база дня не экспортирована'); // П29RP29-RP01
  const celRP = hasAcc ? cleanCelebratedRP(s.celebrated) : null; if (celRP && celRP.total > celRP.kept) exportWarnings.push('celebrated: отброшено записей ' + (celRP.total - celRP.kept).toLocaleString('ru-RU') + /* DH2349D16-ZKR04 */ ' (битые/кап 300)'); // П29RP29-RP04
  const doc = {
    kind: 'blitz-stats-settings-backup',
    version: SETTINGS_BACKUP_VERSION,
    // KF09: версия — только строка и без секретов, объект с toString не едет.
    appVersion: typeof appVersion === 'string' ? stripSecrets(appVersion.slice(0, 64), 0) : '',
    exportedAt: new Date().toISOString(),
    // П24BG-MT01: привязка к аккаунту — чужая сессия/цели не заменят свои.
    account: hasAcc ? stripSecrets({ account_id: s.account.account_id != null ? (canonAccountId230(s.account.account_id) != null ? canonAccountId230(s.account.account_id) : s.account.account_id) : null, nickname: typeof s.account.nickname === 'string' ? Array.from(s.account.nickname).slice(0, 64).join('') : null /* П28NO28-NO04 кап по кодовым точкам, не суррогатным парам */, region: typeof s.account.region === 'string' ? s.account.region.slice(0, 16) : null }, 0) : null,
    // П27FK-WC07 (остаток ПDH1629KN-KN04): questsByAccount в экспорте —
    // только запись своего аккаунта (id+регион, com канонизируется в
    // na, голый legacy-id своего аккаунта сохраняется); ключи чужих
    // аккаунтов и вся карта без аккаунта в файл не уезжают, как недавние
    // ники и идентификаторы аналитики.
    settings: (() => {
      const clean = stripSecrets(isObj(s.settings) ? s.settings : {}, 0);
      if (clean && typeof clean === 'object' && isObj(clean.questsByAccount)) {
        const ownCanon = hasAcc ? canonAccountId230(s.account.account_id) : null;
        const ownId = ownCanon != null ? String(ownCanon) : '';
        const ownRegRaw = hasAcc && typeof s.account.region === 'string' ? s.account.region.trim().toLowerCase() : '';
        const ownReg = ownRegRaw === 'com' ? 'na' : ownRegRaw;
        const kept = {}; let droppedQuestsZFN = 0;
        for (const k of Object.keys(clean.questsByAccount)) {
          // WI02: legacy-ключ «00123:eu» — свой аккаунт, едет каноническим.
          const km = /^(\d{1,16})(?::([a-z]+))?$/.exec(k);
          const kCanon = km ? canonAccountId230(km[1]) : null;
          // П28KC28-KN01: голая legacy-запись — eu, na/asia её не уносят.
          if (ownId && kCanon != null && String(kCanon) === ownId && (km[2] ? km[2] === ownReg : ownReg === 'eu'))
            defData(kept, km[2] ? ownId + ':' + ownReg : ownId, clean.questsByAccount[k]);
          else droppedQuestsZFN += 1;
        }
        if (droppedQuestsZFN) exportWarnings.push('questsByAccount: отброшено записей не своего аккаунта ' + droppedQuestsZFN.toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */ /* DH1706D16-ZFN06 чужие квесты названы числом */
        clean.questsByAccount = kept;
      }
      // П28KC28-KN05: зеркало questsUnlocked без имени владельца в
      // экспорт не едет: без аккаунта — пусто, как questsByAccount;
      // метка legacy-владельца чужого аккаунта зеркало тоже не
      // оправдывает, а сама метка без аккаунта не экспортируется.
      if (clean && typeof clean === 'object') {
        const claimedKC28 =
          typeof clean.questsLegacyClaimedBy === 'string'
            ? /^\s*(\d+)\s*(?::\s*(eu|na|asia|com)\s*)?$/i.exec(clean.questsLegacyClaimedBy)
            : null;
        const ownCanonKC28 = hasAcc ? canonAccountId230(s.account.account_id) : null;
        const ownRegKC28 =
          hasAcc && typeof s.account.region === 'string'
            ? s.account.region.trim().toLowerCase().replace(/^com$/, 'na')
            : '';
        const claimedOwnKC28 =
          claimedKC28 &&
          ownCanonKC28 != null &&
          String(canonAccountId230(claimedKC28[1])) === String(ownCanonKC28) &&
          ((claimedKC28[2] || 'eu').toLowerCase().replace(/^com$/, 'na') === ownRegKC28 ||
            !ownRegKC28);
        if (!hasAcc || (claimedKC28 && !claimedOwnKC28)) clean.questsUnlocked = {};
        if (!hasAcc || (clean.questsLegacyClaimedBy != null && !claimedOwnKC28))
          delete clean.questsLegacyClaimedBy;
      }
      // П28NT28-NT05: экспорт не кладёт null-служебные значения и consent-false — импорт собственного файла без пугающих skipped.
      if (clean && typeof clean === 'object') { for (const k of ['popupPreset', 'widgetHoverDim', 'widgetHoverDimLevel', 'sessionModes', 'accountId', 'onboardingStarted', 'keyStorage', 'diagInstallId']) delete clean[k]; if (clean.crashDumpConsent !== false) delete clean.crashDumpConsent; if (clean.aiProvider === 'pollinations') delete clean.aiProvider; if (clean.autoDetectGame === true) delete clean.autoDetectGame; if (clean.autoSessionOnGameLaunch === true) delete clean.autoSessionOnGameLaunch; if (clean.uiZoom === null) delete clean.uiZoom; if (clean.betaChannelChoice === null) delete clean.betaChannelChoice; if (clean.autostartExplicitOffAt === null) delete clean.autostartExplicitOffAt; /* ПDH0306D16-UD01 дефолты свежих настроек не едут в собственный экспорт как skipped */ /* П29TK29-TK04 false едет, true файл не включает */ /* П29RO29-RO05 служебные/consent-ключи собственный импорт не применяет — в экспорт не едут */ /* П28NV28-NV11 мёртвые ключи не едут в собственный экспорт */ if (clean.widgetRows === null) delete clean.widgetRows; if (clean.widgetViewsEnabled === null) delete clean.widgetViewsEnabled; for (const k of 'betaChannel autostart errorReporting analyticsOptIn gpuSafeMode ocrResultPopup replayWatch discordEnabled speechEnabled aiEnabled widgetClickThrough ollama obsOverlayEnabled widgetContentProtection onboardingDone tourDone'.split(' ')) if (clean[k] === true) delete clean[k]; } /* П29TK29-TK04 consent-false едет в файле: импорт применяет false и выключает ручное включение, а не молча оставляет; consent-true не едет и файлом не включается */
      // П29PN29-PN05: экспорт канонизирует тему тем же белым списком,
      // что импорт (pm228 ENUM theme): легаси dark/light и удалённые
      // фоны едут как emblem, собственный файл импортируется без skipped.
      if (clean && typeof clean === 'object' && 'theme' in clean) {
        const themeCanon = typeof clean.theme === 'string' ? clean.theme.trim().toLowerCase() : '';
        clean.theme = 'battle metal sunset classic emblem dawn_battle winter_battle desert_battle night_city_ruins hangar forest_fog night_explosions coast_battle thunderstorm mountain_sunset city_day autumn_forest swamp_fog steppe industrial river_bridge snow_mountains airfield castle_ruins aurora'.split(' ').includes(themeCanon) ? themeCanon : 'emblem';
      }
      return clean;
    })(),
    session: stripSecrets(sessionMR, 0),
    sessionBattles: stripSecrets(battles, 0),
    goals: stripSecrets(goalsMR.slice(0, 50), 0), // DH2219-PU03 кап как cleanSettingsBackup
    dailyGoals: stripSecrets(dailyGoalsMR, 0),
    watchlist: stripSecrets(watchDedupZY.slice(0, 10).map((w) => { if (!w || typeof w !== 'object') return w; const canonWidZBU = canonAccountId230(w.account_id != null ? w.account_id : w.accountId); const outW = { ...w }; if (canonWidZBU != null) { outW.account_id = canonWidZBU; delete outW.accountId; } if (typeof w.region === 'string') outW.region = w.region.trim().toLowerCase().replace(/^com$/, 'na'); return outW; }), 0), /* DH1129D16-ZBU05 id/регион каноном */
    // п.154: раскладка виджета живёт вне settings (вид/позиция по
    // мониторам) — раньше в экспорт не попадала и терялась при переносе.
    // П25BN-NS08: период и его guard едут в файле настроек, иначе круг
    // экспорт-импорт на свежем store теряет период и повторяет миграцию.
    period: ['session', 'today', 'week', 'month', 'days60', 'days90', 'year', 'custom', 'all'].includes(s.period) ? s.period : 'all',
    periodMigrated221: guardOn230(s.periodMigrated221), // П27FT-WI03
    // П25CF-OW04: даты произвольного периода и режим едут в файле.
    customPeriod: (() => { const cp = s.customPeriod; const dayOk = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return false; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; }; return cp && typeof cp === 'object' && !Array.isArray(cp) && dayOk(cp.from) && dayOk(cp.to) && cp.from <= cp.to && cp.to <= (() => { const n = new Date(); n.setHours(n.getHours() - 5); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })() /* DH1006D16-ZAP04 граница конца периода — игровой день 05:00 */ ? { from: cp.from, to: cp.to } : null; })(), // ПDH0054D16-SP01 будущий период в собственный экспорт не едет
    mode: ['regular', 'rated'].includes(s.mode) ? s.mode : 'regular',
    // П29QF29: предпочтения и локальные данные вне settings едут в файле
    // настроек; аккаунтные (dailyBase/celebrated/рекорды) — только со своим
    // аккаунтом, чужая база дня не едет.
    vehiclesColumns: colsRP ? stripSecrets(colsRP, 0) : null, // П29RP29-RP02
    dailyBase: dailyRP ? stripSecrets(dailyRP.out, 0) : null, // П29RP29-RP01
    muted: typeof s.muted === 'boolean' ? s.muted : false,
    recentN: [50, 100, 500, 1000].includes(s.recentN) ? s.recentN : 100,
    celebrated: celRP ? stripSecrets(celRP.out, 0) : {}, // П29RP29-RP04
    maxBattleDamage: hasAcc && Number.isInteger(s.maxBattleDamage) && s.maxBattleDamage >= 0 && s.maxBattleDamage <= 50000 ? s.maxBattleDamage : null,
    maxBattleFrags: hasAcc && Number.isInteger(s.maxBattleFrags) && s.maxBattleFrags >= 0 && s.maxBattleFrags <= 15 ? s.maxBattleFrags : null,
    maxBattleXp: hasAcc && Number.isInteger(s.maxBattleXp) && s.maxBattleXp >= 0 && s.maxBattleXp <= 30000 ? s.maxBattleXp : null,
    widgetLayout: stripSecrets({
      widgetView: typeof s.widgetView === 'string' ? s.widgetView : 'main',
      widgetPos: isObj(s.widgetPos) ? s.widgetPos : null,
      widgetPosByDisplay: isObj(s.widgetPosByDisplay) ? s.widgetPosByDisplay : {},
    }),
  };
  // П30UL05: разделы, которые импорт пропустит поименно, названы уже при экспорте — круг экспорт→импорт не теряет молча.
  if (sessionMR && !Pm228.sanitizeImportedSession(sessionMR)) exportWarnings.push('session: битая сессия не восстановится при импорте');
  if (dailyGoalsMR && !Pm228.sanitizeImportedDailyGoals(dailyGoalsMR)) exportWarnings.push('dailyGoals: цели дня вне диапазона не восстановятся при импорте');
  if (s.widgetView !== undefined && !['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(s.widgetView)) exportWarnings.push('widgetView: неизвестный вид виджета не восстановится при импорте');
  const sanePosUL = (v) => isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y);
  if (s.widgetPos != null && !sanePosUL(s.widgetPos)) exportWarnings.push('widgetPos: битая позиция виджета не восстановится при импорте');
  if (s.widgetPosByDisplay != null && !isObj(s.widgetPosByDisplay)) exportWarnings.push('widgetPosByDisplay: позиции мониторов не объект и не восстановятся при импорте');
  else if (isObj(s.widgetPosByDisplay)) { const posBadUL = Object.entries(s.widgetPosByDisplay).filter(([, v]) => !sanePosUL(v)).length; const posExtraUL = Math.max(0, Object.keys(s.widgetPosByDisplay).length - 16); if (posBadUL || posExtraUL) exportWarnings.push('widgetPosByDisplay: не восстановится позиций мониторов ' + (posBadUL + posExtraUL).toLocaleString('ru-RU') + /* DH2349D16-ZKR04 */ ' (битые/сверх 16)'); }
  if (s.period !== undefined && s.period !== doc.period) exportWarnings.push('period: неизвестный период заменён на all при экспорте');
  if (s.customPeriod != null && doc.customPeriod === null) exportWarnings.push('customPeriod: битые или будущие даты периода не экспортированы');
  if (doc.period === 'custom' && !doc.customPeriod) { doc.period = 'all'; exportWarnings.push('period: custom без валидных дат заменён на all при экспорте'); } /* DH2114D16-ZIS01 экспорт не несёт custom без дат */
  if (s.mode !== undefined && s.mode !== doc.mode) exportWarnings.push('mode: неизвестный режим заменён на regular при экспорте');
  if (s.muted !== undefined && typeof s.muted !== 'boolean') exportWarnings.push('muted: небулев muted заменён на false при экспорте');
  if (s.recentN !== undefined && s.recentN !== doc.recentN) exportWarnings.push('recentN: неизвестный recentN заменён на 100 при экспорте');
  for (const fUL of ['maxBattleDamage', 'maxBattleFrags', 'maxBattleXp']) if (hasAcc && s[fUL] != null && doc[fUL] === null) exportWarnings.push(fUL + ': битый локальный рекорд не экспортирован');
  if (exportWarnings.length) doc.exportWarnings = exportWarnings;
  return scrubExactSecrets230(shrinkBackupDoc(doc), collectLiveSecretValues230(rawStoreOP) /* П28OP28-OP04 */, 0); // KW04-230 + П27EQ-DH-VI07
}

function parseSettingsBackup(text) {
  // Лимит — в байтах, не символах: 3М кириллицы = 6МБ.
  const byteLen =
    typeof text === 'string'
      ? typeof Buffer !== 'undefined'
        ? Buffer.byteLength(text, 'utf8')
        : text.length * 2
      : Infinity;
  if (typeof text !== 'string' || byteLen > 5 * 1024 * 1024) {
    return { ok: false, message: 'Файл слишком большой или не текст.' };
  }
  const normText = normalizeImportText(text);
  const dupCheck = hasDuplicateJsonKeys(normText); if (dupCheck === 'depth') return { ok: false, message: 'В файле настроек слишком глубокая вложенность JSON — импорт отклонён.' }; // П24AX-LT12
  if (dupCheck === 'trailing') return { ok: false, message: 'После JSON в файле настроек есть лишние данные — импорт отклонён.' }; // П24BG-MT09
  if (dupCheck) return { ok: false, message: 'В файле настроек дублируются ключи JSON — импорт отклонён.' };
  let doc;
  try {
    doc = JSON.parse(normText);
  } catch (_e) {
    return { ok: false, message: 'Файл — не JSON. Нужен файл экспорта настроек Blitz Stats.' };
  }
  if (!isObj(doc) || doc.kind !== 'blitz-stats-settings-backup') {
    // EE02-230: пакет веба называем честно, подсказываем правильный импорт.
    if (isObj(doc) && doc.format === 'blitz-stats-export')
      return { ok: false, message: 'Это пакет экспорта Blitz Stats — импортируйте его через «Импорт пакета», а не «Импорт настроек».' };
    return { ok: false, message: 'Это не файл настроек Blitz Stats.' };
  }
  if (doc.version !== SETTINGS_BACKUP_VERSION) {
    const vLabel =
      typeof doc.version === 'number' || typeof doc.version === 'string'
        ? String(doc.version).slice(0, 32)
        : 'неизвестная';
    return { ok: false, message: 'Версия файла настроек не поддерживается: ' + vLabel };
  }
  if (doc.exportedAt != null) {
    const expMs = (() => { if (typeof doc.exportedAt !== 'string') return NaN; const s = doc.exportedAt.trim(); const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(s); if (!m) return NaN; const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3])); d.setUTCFullYear(+m[1]); if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) || (m[7] && m[7] !== 'Z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))) return NaN; return Date.parse(s.replace(' ', 'T')); })(); // П28KY28-LB06 exportedAt настроек — строгий момент с зоной, не locale/наивное
    if (!Number.isFinite(expMs) || expMs > Date.now() + 86400000 || expMs < Date.UTC(2000, 0, 1)) {
      return { ok: false, message: 'В файле настроек битая дата экспорта.' };
    }
  }
  if (doc.appVersion != null && typeof doc.appVersion !== 'string') return { ok: false, message: 'В файле настроек битая версия приложения.' }; /* ПDH2009D16-ZIB06 паритет метаданных */
  if (!isObj(doc.settings)) return { ok: false, message: 'В файле нет настроек.' };
  // Отсутствующее поле (undefined) != пустое/null в файле: пустое честно
  // очищает store при восстановлении, отсутствующее — не трогает.
  const has = (k) => Object.hasOwn(doc, k);
  // AT05: поле есть, но битое — не тихий ok: отброшенное называется.
  const skipped = [];
  const skipBad = (field, valid) => {
    if (has(field) && !valid) skipped.push({ field: field, reason: 'битый тип поля в файле' });
  };
  skipBad('session', doc.session === null || isObj(doc.session));
  skipBad('sessionBattles', Array.isArray(doc.sessionBattles));
  skipBad('goals', Array.isArray(doc.goals));
  skipBad('dailyGoals', doc.dailyGoals === null || isObj(doc.dailyGoals));
  skipBad('watchlist', Array.isArray(doc.watchlist));
  skipBad('widgetLayout', isObj(doc.widgetLayout));
  // П29QF29: битые новые поля называются пропуском, не тихим ok.
  skipBad('vehiclesColumns', doc.vehiclesColumns === null || Array.isArray(doc.vehiclesColumns));
  skipBad('dailyBase', doc.dailyBase === null || isObj(doc.dailyBase));
  skipBad('muted', typeof doc.muted === 'boolean');
  skipBad('recentN', [50, 100, 500, 1000].includes(doc.recentN));
  skipBad('celebrated', isObj(doc.celebrated));
  skipBad('maxBattleDamage', doc.maxBattleDamage === null || (Number.isInteger(doc.maxBattleDamage) && doc.maxBattleDamage >= 0 && doc.maxBattleDamage <= 50000));
  skipBad('maxBattleFrags', doc.maxBattleFrags === null || (Number.isInteger(doc.maxBattleFrags) && doc.maxBattleFrags >= 0 && doc.maxBattleFrags <= 15));
  skipBad('maxBattleXp', doc.maxBattleXp === null || (Number.isInteger(doc.maxBattleXp) && doc.maxBattleXp >= 0 && doc.maxBattleXp <= 30000));
  for (const k of Object.keys(doc)) if (!['kind', 'version', 'appVersion', 'exportedAt', 'account', 'accountId', 'settings', 'session', 'sessionBattles', 'goals', 'dailyGoals', 'watchlist', 'period', 'periodMigrated221', 'customPeriod', 'mode', 'widgetLayout', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp', 'exportWarnings'].includes(k)) skipped.push({ field: k.slice(0, 64), reason: 'неизвестное поле файла настроек пропущено (возможно, файл из более новой версии)' }); // П29RP29-RP07
  const futureAppZBU = typeof doc.appVersion === 'string' && /^(\d+)\.(\d+)\.(\d+)/.exec(doc.appVersion.trim()); if (futureAppZBU && (Number(futureAppZBU[1]) > 2 || (Number(futureAppZBU[1]) === 2 && Number(futureAppZBU[2]) > 3))) skipped.push({ field: 'appVersion', reason: 'файл из более новой версии приложения (' + doc.appVersion.slice(0, 32) + '): часть данных может не примениться' }); /* DH1129D16-ZBU07 */
  const fld = (k, ok, empty) => (!has(k) ? undefined : ok ? stripSecrets(doc[k], 0) : empty); const exportWarningsRO = Array.isArray(doc.exportWarnings) ? doc.exportWarnings.filter((w) => typeof w === 'string' && w.trim()).slice(0, 50).map((w) => cleanExportWarningZT(w.slice(0, 512))) /* DH0906D16-ZT04 */.filter((w) => typeof w === 'string' && w.trim()) : []; // П29RO29-RO03 предупреждения экспорта не теряются при импорте, чистка как пакет
  // KW03-230: хвост боёв до stripSecrets.
  const battlesIn = Array.isArray(doc.sessionBattles)
    ? stripSecrets(sortBattlesByAt230(doc.sessionBattles).slice(-5000), 0)
    : undefined;
  return {
    ok: true,
    skipped: skipped.length > 100 ? skipped.slice(0, 99).concat([{ field: 'skipped', reason: 'ещё ' + (skipped.length - 99).toLocaleString('ru-RU') + ' ' + ((skipped.length - 99) % 10 === 1 && (skipped.length - 99) % 100 !== 11 ? 'пропущенное поле' : (skipped.length - 99) % 10 >= 2 && (skipped.length - 99) % 10 <= 4 && ((skipped.length - 99) % 100 < 12 || (skipped.length - 99) % 100 > 14) ? 'пропущенных поля' : 'пропущенных полей') + ' не показано поименно (всего ' + skipped.length.toLocaleString('ru-RU') + ')' /* DH1729D16-ZFX03 */ }]) : skipped, exportWarnings: exportWarningsRO, /* DH1129D16-ZBU08 */
    doc: { exportedAt: typeof doc.exportedAt === 'string' ? doc.exportedAt.slice(0, 40) : '', exportWarnings: exportWarningsRO,
      account: isObj(doc.account) ? stripSecrets(doc.account, 0) : null, // П24BG-MT01
      settings: stripSecrets(doc.settings, 0),
      session: fld('session', isObj(doc.session), null),
      sessionBattles: has('sessionBattles') ? battlesIn : undefined,
      goals: fld('goals', Array.isArray(doc.goals), undefined),
      dailyGoals: fld('dailyGoals', isObj(doc.dailyGoals), null),
      watchlist: fld('watchlist', Array.isArray(doc.watchlist), undefined),
      period: doc.period,
      periodMigrated221: doc.periodMigrated221,
      customPeriod: doc.customPeriod,
      mode: doc.mode,
      widgetLayout: isObj(doc.widgetLayout) ? stripSecrets(doc.widgetLayout, 0) : null,
      // П29QF29: отсутствие поля != null (локальное не стирается).
      vehiclesColumns: has('vehiclesColumns') ? (Array.isArray(doc.vehiclesColumns) ? stripSecrets(doc.vehiclesColumns.slice(0, 64), 0) : doc.vehiclesColumns === null ? null : undefined) : undefined, // П29RP29-RP04 кап и потеря называются в apply, битый тип локальное не стирает
      dailyBase: has('dailyBase') ? (isObj(doc.dailyBase) ? stripSecrets(doc.dailyBase, 0) : doc.dailyBase === null ? null : undefined) : undefined, // П29RP29 битый тип локальное не стирает
      muted: has('muted') && typeof doc.muted === 'boolean' ? doc.muted : undefined,
      recentN: has('recentN') && [50, 100, 500, 1000].includes(doc.recentN) ? doc.recentN : undefined,
      celebrated: has('celebrated') ? (isObj(doc.celebrated) ? stripSecrets(doc.celebrated, 0) : undefined) : undefined,
      maxBattleDamage: has('maxBattleDamage') ? doc.maxBattleDamage : undefined,
      maxBattleFrags: has('maxBattleFrags') ? doc.maxBattleFrags : undefined,
      maxBattleXp: has('maxBattleXp') ? doc.maxBattleXp : undefined,
    },
  };
}
// Чистое применение: текущий store не мутируется; секреты текущего
// store сохраняются (импорт их не затирает), откат = прежний объект.
function applySettingsBackup(store, parsed) {
  const readParsedOP = (k) => { try { return parsed?.[k]; } catch (_e) { return null; } }; const parsedDocOP = readParsedOP('doc'); const parsedSkippedOP = readParsedOP('skipped'); // П28OP28-OP04 геттеры parsed не роняют импорт
  if (!readParsedOP('ok')) return { ok: false, message: readParsedOP('message') || 'Битый файл.' };
  // AT04: циклический/общий store не роняет импорт JSON.stringify —
  // клон с WeakMap сохраняет структуру, оригинал не мутируется.
  const cloneValue = (v, seen, droppedOP, pathOP) => { // П28OP28-OP04 пропущенные геттеры называются поименно
    if (!v || typeof v !== 'object') return v;
    // ПCY44-230: клон не разделяет Date/Set/Map с оригиналом (rollback).
    if (v instanceof Date) return new Date(v.getTime());
    if (seen.has(v)) return seen.get(v);
    // KF06: цикл через Set/Map — placeholder в seen до обхода детей.
    if (v instanceof Set) {
      const outSet = [];
      seen.set(v, outSet);
      for (const x of v) outSet.push(cloneValue(x, seen, droppedOP, pathOP));
      return outSet;
    }
    if (v instanceof Map) {
      const outMap = {};
      seen.set(v, outMap);
      for (const [k, val] of v) {
        if (typeof k !== 'string' && typeof k !== 'number') continue;
        defData(outMap, String(k), cloneValue(val, seen, droppedOP, pathOP));
      }
      return outMap;
    }
    if (
      !Array.isArray(v) &&
      Object.getPrototypeOf(v) !== Object.prototype &&
      Object.getPrototypeOf(v) !== null
    )
      return v;
    const out = Array.isArray(v) ? [] : {};
    seen.set(v, out);
    for (const k of Object.keys(v)) {
      let child;
      try {
        child = v[k];
      } catch (_e) {
        if (droppedOP) droppedOP.push(pathOP ? pathOP + '.' + k : k); // П28OP28-OP04
        continue; // KF07: бросающий getter пропускает поле, не весь импорт
      }
      defData(out, k, cloneValue(child, seen, droppedOP, pathOP ? pathOP + '.' + k : k));
    }
    return out;
  };
  const droppedCurOP = []; const droppedDocOP = []; let cur; let doc; try { cur = isObj(store) ? cloneValue(store, new WeakMap(), droppedCurOP, '') : {}; doc = isObj(parsedDocOP) ? cloneValue(parsedDocOP, new WeakMap(), droppedDocOP, '') : {}; } catch (_e) { return { ok: false, message: 'Данные импорта недоступны для чтения — импорт отклонён, текущие настройки не изменены.' }; } if (droppedCurOP.includes('settings') || droppedDocOP.includes('settings')) return { ok: false, message: 'Настройки недоступны для чтения — импорт отклонён, текущие настройки не изменены.' }; /* П28OP28-OP04 снимок store/doc: геттер settings — честный отказ, не тихая затирка */ const next = cloneValue(cur, new WeakMap());
  const secrets = {};
  for (const k of Object.keys(isObj(cur.settings) ? cur.settings : {})) {
    if (isSecretKey(k)) secrets[k] = cur.settings[k];
  }
  const clean = Pm228.sanitizeImportedSettings(
    doc.settings || {},
    isObj(cur.settings) ? cur.settings : {},
  );
  next.settings = Object.assign({}, clean.settings, secrets);
  const skipped = clean.skipped.concat(Array.isArray(parsedSkippedOP) ? cloneValue(parsedSkippedOP, new WeakMap(), droppedDocOP, 'skipped') : []); for (const wRO of (Array.isArray(readParsedOP('exportWarnings')) ? readParsedOP('exportWarnings') : [])) if (typeof wRO === 'string' && /^celebrated:/.test(wRO)) skipped.push({ field: 'celebrated', reason: 'предупреждение экспорта: ' + wRO });
  // П29RO29-RO07 потеря на экспорте названа и в skipped импорта
  if (droppedCurOP.length || droppedDocOP.length) skipped.push({ field: 'settings', reason: 'недоступные для чтения поля пропущены: ' + [...droppedCurOP, ...droppedDocOP].slice(0, 8).join(', ') + ([...droppedCurOP, ...droppedDocOP].length > 8 ? ' и ещё ' + ([...droppedCurOP, ...droppedDocOP].length - 8).toLocaleString('ru-RU') : '') }); /* DH1729D16-ZFX06 */
  // П24BG-MT01: разделы аккаунта (сессия/бои/цели/вотчлист) применяются
  // только при совпадении привязки файла с текущим аккаунтом; файл без
  // привязки поверх своих данных их не заменяет, пропуск называется.
  const curAccId = isObj(cur.account) ? cur.account.account_id : null;
  const docAccId = isObj(doc.account) ? doc.account.account_id : doc.accountId;
  // П25BN-NS02: привязка сравнивает ник, когда идентификаторов нет;
  // текущая идентичность без сравнимой привязки в файле — разделы
  // аккаунта поверх своих данных не применяются, пропуск назван ниже.
  // Свежий store без идентичности по-прежнему восстанавливается.
  const nickOf = (a) =>
    isObj(a) && typeof a.nickname === 'string' && a.nickname.trim() && a.nickname.trim() !== '[скрыто]' && a.nickname.trim() !== '[redacted]' /* ПDH1224D16-ZCM02 плейсхолдер — не идентичность */
      ? a.nickname.trim().toLowerCase()
      : null;
  const curNick = nickOf(cur.account);
  const docNick = nickOf(doc.account);
  // П25CF-OW05: идентичность — id/ник ПЛЮС регион, где известен с обеих сторон.
  const regionOf = (a) => {
    /* П26EE-UG02: com — канон na, ru участвует в привязке, как пакетный путь */
    if (!isObj(a) || typeof a.region !== 'string') return null;
    const r = a.region.trim().toLowerCase().replace(/^com$/, 'na');
    return ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
  };
  const curRegion = regionOf(cur.account);
  const docRegion = regionOf(doc.account);
  // Неподдерживаемый регион аккаунта файла (ru и мусор) — честный отказ
  // целиком, как пакетный путь (ZS01): аккаунт ru в store не создаётся,
  // иначе его собственный экспорт обратным импортом отклонялся.
  const rawDocRegion =
    isObj(doc.account) && typeof doc.account.region === 'string'
      ? doc.account.region.trim().toLowerCase().replace(/^com$/, 'na')
      : null;
  if (rawDocRegion && !['eu', 'na', 'asia'].includes(rawDocRegion))
    return {
      ok: false,
      message:
        'Файл настроек — аккаунта неподдерживаемого региона (' +
        rawDocRegion.slice(0, 16).toUpperCase() +
        '). Поддерживаются EU, NA и Asia; импорт отклонён, чтобы не смешать статистику.',
    };
  const regionOk = !curRegion || !docRegion || curRegion === docRegion;
  const curCanonId = canonAccountId230(curAccId);
  const docCanonId = canonAccountId230(docAccId);
  const boundOk =
    regionOk &&
    (curAccId != null && docAccId != null
      ? curCanonId != null && docCanonId != null && docCanonId === curCanonId
      : curNick && docNick
        ? curNick === docNick
        : curAccId == null && !curNick && docCanonId != null && !!docRegion); /* DH1054D16-ZBK02 свежий store: только полная идентичность id+регион, ник без id регион eu не выдумывает */
  const alienFileZY = docCanonId != null || !!docNick; const incompleteFileZBK02 = curAccId == null && !curNick && alienFileZY && !(docCanonId != null && docRegion); const boundReasonZY = incompleteFileZBK02 ? 'файл настроек с неполной идентичностью аккаунта (нет id или региона) — раздел не применён' : alienFileZY ? 'файл настроек чужого аккаунта — раздел не применён' : 'файл настроек без привязки к аккаунту — раздел не применён'; /* DH1054D16-ZBK02 */ /* ПDH0929D16-ZY12 чужая привязка названа чужой, анонимный файл — без привязки */
  if (!boundOk) for (const f of ['session', 'sessionBattles', 'goals', 'dailyGoals', 'watchlist', 'dailyBase', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp']) /* П29QF29 */ if (doc[f] !== undefined) skipped.push({ field: f, reason: boundReasonZY });
  // П28NO28-NO01 (остаток NS02/OW05): identity-поля внутри settings —
  // данные аккаунта, не общие настройки: при несовпавшей привязке ник/
  // регион/регион поиска/зеркало квестов чужого игрока поверх своего
  // аккаунта не ложатся, текущие значения сохраняются, пропуск назван
  // поименно и поле уходит из applied; тема и прочие общие применяются.
  if (!boundOk) for (const f of ['nickname', 'region', 'searchRegion', 'questsUnlocked', 'questsByAccount']) { const ai = clean.applied.indexOf(f); if (ai < 0) continue; clean.applied.splice(ai, 1); if (isObj(cur.settings) && Object.hasOwn(cur.settings, f)) next.settings[f] = cloneValue(cur.settings[f], new WeakMap()); else delete next.settings[f]; skipped.push({ field: f, reason: boundReasonZY.replace('раздел', 'поле аккаунта') }); /* ПDH0929D16-ZY12 */ }
  // П27HB-XP01: свежий store без владельца + разделы аккаунта из файла —
  // владелец из файла записывается вместе с разделами, иначе чужая
  // сессия/цели наследуются следующим выбранным аккаунтом как свои.
  const freshNoOwner = curAccId == null && !curNick;
  if (boundOk && freshNoOwner && docCanonId != null && docRegion) { /* DH1054D16-ZBK02 */
    next.account = {
      account_id: docCanonId,
      nickname: isObj(doc.account) && typeof doc.account.nickname === 'string' && doc.account.nickname.trim() !== '[скрыто]' && doc.account.nickname.trim() !== '[redacted]' ? Array.from(doc.account.nickname.trim()).slice(0, 64).join('') : null, /* ПDH1224D16-ZCM02 */ // П28NO28-NO04
      region: docRegion, /* DH1054D16-ZBK02 регион только из файла */
    };
  }
  if (boundOk && isObj(next.settings.questsByAccount) /* П29PC29-PC02 только запись владельца привязки, чужие названы пропуском */ && clean.applied.includes('questsByAccount')) { const ownIdPC = docCanonId != null ? docCanonId : curCanonId; const ownRegPC = docRegion || curRegion; const keptPC = {}; let alienPC = 0; for (const k of Object.keys(next.settings.questsByAccount)) { const km = /^(\d{1,16})(?::([a-z]+))?$/.exec(k); const kReg = km && km[2] ? km[2].replace(/^com$/, 'na') : 'eu'; if (ownIdPC != null && km && canonAccountId230(km[1]) === ownIdPC && (!ownRegPC || kReg === ownRegPC)) defData(keptPC, km[2] ? ownIdPC + ':' + kReg : String(ownIdPC), next.settings.questsByAccount[k]); else alienPC++; } next.settings.questsByAccount = keptPC; if (alienPC) skipped.push({ field: 'questsByAccount', reason: 'записи квестов чужих аккаунтов не применены: ' + alienPC }); }
  const sessionRaw = Pm228.sanitizeImportedSession(doc.session);
  // П28JN-ZX03 + П28MR28-MR03 (остаток MG01/ZX03): владелец внутри
  // файла — каноном пакетного валидатора; чужие не применяются.
  const sessionOwnerId = docCanonId != null ? docCanonId : curCanonId;
  const ownerRegionMR = docRegion || curRegion;
  const alienMR3 = (r) => { if (!isObj(r)) return false; const rids = [r.accountId, r.account_id, r.ownerAccountId, r.owner_account_id].filter((v) => v != null && v !== ''); if (rids.some((v) => sessionOwnerId == null || canonAccountId230(v) !== sessionOwnerId)) return true; return [r.region, r.ownerRegion, r.owner_region].some((v) => { const rr = typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null; return v != null && String(v).trim() !== '' && (!['eu', 'na', 'asia', 'ru'].includes(rr) || !!(ownerRegionMR && rr !== ownerRegionMR)); }); };
  const session = sessionRaw && !alienMR3(doc.session) && !alienMR3(sessionRaw) ? sessionRaw : null;
  if (doc.session && !session) skipped.push({ field: 'session', reason: 'битая или чужая сессия в файле' });
  const applied = clean.applied.length ? ['settings'] : []; // EE05-230: пустой/полностью пропущенный settings — не false-green
  if (boundOk && session) {
    next.session = session;
    applied.push('session');
  } else if (boundOk && doc.session === null) {
    next.session = null; // null в файле — сброс, а не воскрешение старой
    applied.push('session');
  }
  if (boundOk && Array.isArray(doc.sessionBattles)) {
    // ПСЕКР230: битые записи чистятся по полям (win:'yes', tank:{}, at:'garbage'
    // не импортируются как есть).
    const seenRecordIds = new Set(); // KW17-230: Set dedupe
    const posBattleIdA4 = (v) => { const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim().replace(/^0+(?=\d)/, '')) : v; return Number.isSafeInteger(n) && n > 0 ? n : null; }; // П28LT28-LW04
    const alienBattlesMR = doc.sessionBattles.filter((b) => alienMR3(b)).length; // П28MR28-MR03
    if (alienBattlesMR) skipped.push({ field: 'sessionBattles', reason: 'бои чужого аккаунта не применены: ' + alienBattlesMR });
    const badDateBattlesZBU = doc.sessionBattles.filter((b) => isObj(b) && !alienMR3(b) && b.at != null && !(battleAtMs230(b) <= Date.now() + 86400000 && battleAtMs230(b) >= Date.UTC(2014, 0, 1))).length; if (badDateBattlesZBU) skipped.push({ field: 'sessionBattles', reason: 'боёв с будущей или битой датой: ' + badDateBattlesZBU + ' — дата не применена' }); /* DH1129D16-ZBU06 */
    // П29PN29-PN01: исход боя канонизируется одной формой result+win
    // (win/victory, loss/defeat, draw, win:boolean; ничья с win:false
    // согласована, противоречие — честный unknown, не молчаливая потеря).
    const canonOutcomePN = (b) => {
      const raw = typeof b.result === 'string' ? b.result.trim().toLowerCase() : '';
      const byResult = ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(raw) /* DH0026D17-ZKY02 словарь исхода ядра */ ? 'win' : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(raw) /* DH0026D17-ZKY02 */ ? 'loss' : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(raw) ? 'draw' : null; /* DH0026D17-ZKY02 */
      const byFlag = b.win === true ? 'win' : b.win === false ? 'loss' : null;
      const result = byResult && byFlag && byResult !== byFlag && !(byResult === 'draw' && b.win === false) ? null : byResult || byFlag;
      return { result, win: result === 'win' ? true : result === 'loss' ? false : null };
    };
    let dupBattlesZFN = 0; let mappedBattlesZFN = 0; const cleanedBattles = sortBattlesByAt230(doc.sessionBattles)
      .slice(-50000)
      .filter((b) => {
        try {
          return isObj(b) && !alienMR3(b) && Number.isFinite(b.damage) && b.damage >= 0 && b.damage <= 100000;
        } catch (_e) {
          return false;
        }
      })
      .map((b) => ({
        // HB24-230: дата из далёкого будущего — не время боя.
        // П25DI-RU04: epoch-секунды/миллисекунды (число и строка) — тот же
        // момент, что ISO (battleAtMs230), а не пустая дата молча.
        at: (() => {
          const ms = battleAtMs230(b);
          return Number.isFinite(ms) && ms <= Date.now() + 86400000 && ms >= Date.UTC(2014, 0, 1)
            ? new Date(ms).toISOString()
            : null;
        })(),
        damage: Math.round(b.damage),
        ...canonOutcomePN(b), // П29PN29-PN01
        tank: typeof b.tank === 'string' ? b.tank.slice(0, 64) : null,
        tankId:
          Number.isInteger(b.tankId) && b.tankId > 0 && b.tankId <= 999999999 ? b.tankId : null,
        // Невозможное за бой (фраги 999, xp 1e9) — null, не импорт как есть.
        frags: Number.isInteger(b.frags) && b.frags >= 0 && b.frags <= 7 ? b.frags : null,
        xp: Number.isFinite(b.xp) && b.xp >= 0 && b.xp <= 20000 ? Math.floor(b.xp) : null,
        credits:
          Number.isFinite(b.credits) && b.credits >= 0 && b.credits <= 500000
            ? Math.floor(b.credits)
            : null,
        recordId: typeof b.recordId === 'string' ? b.recordId.slice(0, 64) : typeof b.recordId === 'number' && Number.isFinite(b.recordId) ? String(b.recordId) : null,
        arenaId: posBattleIdA4(b.arenaId), id: posBattleIdA4(b.id), // П28LT28-LW04
      })).filter((b, i, arr) => { mappedBattlesZFN = arr.length; return true; })
      // JS23-230+KW17-230 + П25DG-RN03: один recordId — новейшая копия (разворот: первая с конца), dedupe через Set.
      // П28LT28-LW07: равный at конфликтного дубля решает канон строки.
      .map((b) => ({ b, atMs: b.at ? Date.parse(b.at) : 0, key: JSON.stringify(b) }))
      .sort((x, y) => x.atMs - y.atMs || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
      .map((e) => e.b)
      .reverse()
      .filter((b) => {
        const keys = [b.recordId ? 'r' + b.recordId : null, b.arenaId ? 'a' + b.arenaId : null, b.id ? 'i' + b.id : null].filter(Boolean); // П28LT28-LW04
        if (keys.some((k) => seenRecordIds.has(k))) { dupBattlesZFN += 1; return false; } /* DH1706D16-ZFN05 дубли считаются отдельно от капа */
        keys.forEach((k) => { seenRecordIds.add(k); });
        return true;
      })
      .reverse()
      .slice(-100); // П25DA-RE04: единый канон 100 (загрузка/запись/экспорт), не 5000 с молчаливой потерей при перезапуске
    if (doc.sessionBattles.length > cleanedBattles.length) { const capTrimZFN = Math.max(0, mappedBattlesZFN - dupBattlesZFN - 100); const otherZFN = Math.max(0, doc.sessionBattles.length - mappedBattlesZFN - alienBattlesMR); skipped.push({ field: 'sessionBattles', reason: capTrimZFN > 0 ? 'бои сессии обрезаны до 100 новейших из ' + doc.sessionBattles.length + ' (канон store — 100)' + (dupBattlesZFN ? '; отброшено дублей ' + dupBattlesZFN : '') + (otherZFN ? '; прочих отброшено ' + otherZFN : '') : 'бои сессии: отброшено дублей ' + dupBattlesZFN + (otherZFN ? ', прочих ' + otherZFN : '') + ', осталось ' + cleanedBattles.length + ' из ' + doc.sessionBattles.length + ' (кап 100 не срабатывал)' }); } /* DH1706D16-ZFN05 причина потери поименно числами */
    // EE01-230: все записи битые (не явный []) — локальные бои целы.
    if (cleanedBattles.length > 0 || doc.sessionBattles.length === 0) { next.sessionBattles = cleanedBattles; applied.push('sessionBattles'); }
  }
  if (boundOk && Array.isArray(doc.goals)) {
    // Белый список полей цели: сырые поля (apiKey и т.п.) и отрицательный
    // target в store не импортируются (AT03).
    const alienGoalsMR = doc.goals.filter((g) => alienMR3(g)).length; // П28MR28-MR03
    if (alienGoalsMR) skipped.push({ field: 'goals', reason: 'цели чужого аккаунта не применены: ' + alienGoalsMR });
    const cleanedGoalsRaw = doc.goals
      .map((g) => {
        if (!isObj(g) || alienMR3(g) || typeof g.id !== 'string' || !g.id.trim()) return null;
        const metricCanon =
          typeof g.metric === 'string'
            ? { avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' }[
                g.metric.trim().toLowerCase()
              ]
            : undefined; /* П26EE-UG11: метрика регистронезависима, как валидатор пакета */
        if (g.metric != null && !metricCanon) {
          skipped.push({
            field: 'goals',
            reason: 'неизвестная метрика цели: ' + String(g.metric).slice(0, 32),
          });
          return null;
        }
        const metric = metricCanon || 'avgDamage';
        const target = num(g.target);
        const cap =
          metric === 'battles'
            ? 1000000
            : metric === 'avgDamage'
              ? 20000 // П24AX-LT09: единый кап avgDamage
              : 100 /* ПDH0846-BX08 один кап создания/импорта */;
        if (target == null || target <= 0 || target > cap) return null;
        // HB24-230: цель в боях — целое число боёв, не 1.5.
        if (metric === 'battles' && !Number.isInteger(target)) return null;
        const id = g.id.trim(); if (id.length > 64) return null; // П25CV-QQ12
        if (!/^[A-Za-z0-9._-]+$/.test(id)) return null; // ПDH0846-BX11 id без кавычек/пробелов на всех путях
        return {
          id: id,
          title: typeof g.title === 'string' ? Array.from(g.title).slice(0, 120).join('') : '', // П25CU-QN11 кап по кодовым точкам
          metric: metric,
          target: target,
        };
      })
      .filter(Boolean);
    // П28NO28-NO03: конфликтный дубль id решает канон строки (меньшая
    // JSON-строка, как dedupCap пакета), не порядок файла; конфликт назван.
    const cleanedGoals = (() => { const byId = new Map(); let conflict = false; for (const g of cleanedGoalsRaw) { const prev = byId.get(g.id); if (!prev) byId.set(g.id, g); else { if (JSON.stringify(prev) !== JSON.stringify(g)) conflict = true; if (JSON.stringify(g) < JSON.stringify(prev)) byId.set(g.id, g); } } if (conflict) skipped.push({ field: 'goals', reason: 'конфликт дублей целей: оставлена детерминированная копия, остальные отброшены' }); return [...byId.values()].slice(0, 50); })();
    if (doc.goals.length > cleanedGoals.length) { const dupGoalsZFN = Math.max(0, cleanedGoalsRaw.length - cleanedGoals.length - Math.max(0, cleanedGoalsRaw.length - 50)); const capGoalsZFN = Math.max(0, cleanedGoalsRaw.length - dupGoalsZFN - 50); const badGoalsZFN = Math.max(0, doc.goals.length - cleanedGoalsRaw.length - alienGoalsMR); skipped.push({ field: 'goals', reason: 'цели: отброшено дублей ' + dupGoalsZFN + ', битых ' + badGoalsZFN + ', обрезано до капа 50: ' + capGoalsZFN + ', осталось ' + cleanedGoals.length + ' из ' + doc.goals.length }); } /* DH1706D16-ZFN05 класс причин числами */
    // EE01-230: все цели битые — локальные не стираем.
    if (cleanedGoals.length > 0 || doc.goals.length === 0) { next.goals = cleanedGoals; applied.push('goals'); }
  }
  const dailyGoalsAlienMR = alienMR3(doc.dailyGoals); // П28MR28-MR03
  const dailyGoals = dailyGoalsAlienMR ? null : Pm228.sanitizeImportedDailyGoals(doc.dailyGoals);
  if (dailyGoalsAlienMR)
    skipped.push({ field: 'dailyGoals', reason: 'цели дня чужого аккаунта не применены' });
  else if (doc.dailyGoals && !dailyGoals)
    skipped.push({ field: 'dailyGoals', reason: 'цели дня вне диапазона' });
  if (boundOk && dailyGoals) {
    next.dailyGoals = dailyGoals;
    applied.push('dailyGoals');
  } else if (boundOk && doc.dailyGoals === null) {
    next.dailyGoals = { targetBattles: 0, targetWinrate: 0 };
    applied.push('dailyGoals');
  }
  if (boundOk && Array.isArray(doc.watchlist)) {
    // Белый список вотчлиста в форме store {account_id,nickname,region}:
    // пустой ник/битый id/сырые поля не импортируются (AT03).
    const cleanedWatchlistRaw = doc.watchlist
      .map((w) => {
        if (!isObj(w)) return null;
        const accountId = canonAccountId230(w.account_id != null ? w.account_id : w.accountId); /* DH1129D16-ZBU05 */
        const nickname = typeof w.nickname === 'string' ? w.nickname : w.name;
        // JS24-230: id >2^53 уже округлён парсером — не импортируем чужой.
        if (!Number.isSafeInteger(accountId) || accountId <= 0) return null;
        if (typeof nickname !== 'string' || !nickname.trim()) return null;
        const nick = Array.from(nickname.trim()).slice(0, 64).join(''); // KF08 + П28NO28-NO04 кап по кодовым точкам
        const regionRaw = typeof w.region === 'string' ? w.region.trim().toLowerCase() : w.region;
        const region = regionRaw === 'com' ? 'na' : regionRaw; // П25DI-RU05: com — канон na, как пакетный путь
        if (w.region != null && !['eu', 'na', 'asia'].includes(region)) {
          skipped.push({
            field: 'watchlist',
            reason: 'неизвестный регион: ' + String(w.region).slice(0, 16),
          });
          return null;
        }
        return {
          account_id: accountId,
          nickname: nick,
          region: ['eu', 'na', 'asia'].includes(region) ? region : 'eu',
        };
      })
      .filter(Boolean);
    // П28NO28-NO03: конфликтный дубль account_id — канон строки, не порядок файла; конфликт назван.
    const cleanedWatchlist = (() => { const byId = new Map(); let conflict = false; for (const w of cleanedWatchlistRaw) { const wkeyOG = w.region + ':' + w.account_id; const prev = byId.get(wkeyOG); if (!prev) byId.set(wkeyOG, w); else { if (JSON.stringify(prev) !== JSON.stringify(w)) conflict = true; if (JSON.stringify(w) < JSON.stringify(prev)) byId.set(wkeyOG, w); } /* П28OG28DH-OG05 идентичность вотчлиста — пара регион+ID, com уже канонизирован в na */ } if (conflict) skipped.push({ field: 'watchlist', reason: 'конфликт дублей вотчлиста: оставлена детерминированная копия, остальные отброшены' }); return [...byId.values()].slice(0, 10); })();
    if (doc.watchlist.length > cleanedWatchlist.length) { const dupWatchZFN = Math.max(0, cleanedWatchlistRaw.length - cleanedWatchlist.length - Math.max(0, cleanedWatchlistRaw.length - 10)); const capWatchZFN = Math.max(0, cleanedWatchlistRaw.length - dupWatchZFN - 10); const badWatchZFN = Math.max(0, doc.watchlist.length - cleanedWatchlistRaw.length); skipped.push({ field: 'watchlist', reason: 'вотчлист: отброшено дублей ' + dupWatchZFN + ', битых ' + badWatchZFN + ', обрезано до капа 10: ' + capWatchZFN + ', осталось ' + cleanedWatchlist.length + ' из ' + doc.watchlist.length }); } /* DH1706D16-ZFN05 класс причин числами */
    // EE01-230: весь вотчлист битый — локальный не стираем.
    if (cleanedWatchlist.length > 0 || doc.watchlist.length === 0) { next.watchlist = cleanedWatchlist; applied.push('watchlist'); }
  }
  if (isObj(doc.widgetLayout)) {
    const wl = doc.widgetLayout;
    let widgetApplied = false; // KW16-230: false-green applied
    // Неизвестный вид виджета не применяется: старый сохраняется.
    if (['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(wl.widgetView)) { // DH1114-FL01: канон VIEWS
      next.widgetView = wl.widgetView;
      widgetApplied = true;
    } else if (wl.widgetView !== undefined)
      skipped.push({ field: 'widgetView', reason: 'неизвестный вид виджета' });
    // ПСЕКР230: позиция за экраном (1e9) сбрасывается к 0, а не теряет виджет.
    const sanePos = (v) => {
      if (!isObj(v) || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
      const coord = (n) => (n >= -10000 && n <= 20000 ? Math.round(n) : 0);
      return { x: coord(v.x), y: coord(v.y) };
    };
    const pos = sanePos(wl.widgetPos);
    if (pos || wl.widgetPos === null) {
      next.widgetPos = pos;
      widgetApplied = true;
    } else if (wl.widgetPos !== undefined)
      skipped.push({ field: 'widgetPos', reason: 'битая позиция виджета в файле' });
    if (wl.widgetPosByDisplay !== undefined && wl.widgetPosByDisplay !== null && !isObj(wl.widgetPosByDisplay)) skipped.push({ field: 'widgetPosByDisplay', reason: 'позиции мониторов в файле не объект' }); // DH1649-KZ03
    if (wl.widgetPosByDisplay === null) {
      next.widgetPosByDisplay = {};
      widgetApplied = true;
    }
    if (isObj(wl.widgetPosByDisplay)) {
      const byDisplay = {}; const posEntries = Object.entries(wl.widgetPosByDisplay); // DH1649-KZ03: битые/обрезанные сверх 16 — в skipped поименно, не молча ok
      for (const [k, v] of posEntries.slice(0, 16)) { const p2 = sanePos(v); if (p2) defData(byDisplay, String(k).slice(0, 64), p2); else skipped.push({ field: 'widgetPosByDisplay.' + String(k).slice(0, 64), reason: 'битая позиция монитора в файле' }); }
      if (posEntries.length > 16) skipped.push({ field: 'widgetPosByDisplay', reason: 'позиций мониторов больше 16: лишние ' + (posEntries.length - 16) + ' отброшены' });
      if (Object.keys(byDisplay).length || !Object.keys(wl.widgetPosByDisplay).length) {
        next.widgetPosByDisplay = byDisplay;
        widgetApplied = true;
      }
    }
    if (widgetApplied) applied.push('widgetLayout');
  }
  // П25BN-NS08: период канона девяти значений и его guard применяются
  // из файла; битый период назван пропуском, текущий не затирается.
  const cpPairZIS = (() => { const cp = doc.customPeriod; const dayOk = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return false; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; }; const gd = (() => { const n = new Date(); n.setHours(n.getHours() - 5); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })(); const valid = (cp) => cp && typeof cp === 'object' && !Array.isArray(cp) && dayOk(cp.from) && dayOk(cp.to) && cp.from <= cp.to && cp.to <= gd; return doc.period === 'custom' && !(doc.customPeriod !== undefined ? valid(cp) : valid(next.customPeriod)); })(); /* DH2114D16-ZIS01 пара period/customPeriod валидируется вместе */
  if (doc.period !== undefined) {
    if (cpPairZIS) skipped.push({ field: 'period', reason: 'custom без валидных дат в файле — текущий период и даты сохранены' }); /* DH2114D16-ZIS01 */
    else if (
      ['session', 'today', 'week', 'month', 'days60', 'days90', 'year', 'custom', 'all'].includes(
        doc.period,
      )
    ) {
      next.period = doc.period;
      if (doc.periodMigrated221 !== undefined)
        next.periodMigrated221 = guardOn230(doc.periodMigrated221); // П27FT-WI03
      applied.push('period');
    } else skipped.push({ field: 'period', reason: 'неизвестный период в файле настроек' });
  }
  if (doc.periodMigrated221 !== undefined && !applied.includes('period')) { next.periodMigrated221 = guardOn230(doc.periodMigrated221); applied.push('periodMigrated221'); } // П29RP29-RP08 guard без period не теряется
  // П25CU-QN07: mode и customPeriod валидируются независимо от period —
  // файл без period не теряет их молча, битые названы в skipped.
  if (doc.customPeriod !== undefined) {
    const cp = doc.customPeriod;
    const dayOk = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return false; const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; };
    if (cp === null && doc.period === 'custom') skipped.push({ field: 'customPeriod', reason: 'custom без дат в файле — валидный период цели сохранён' }); /* DH2114D16-ZIS01 явный null при custom не очистка */
    else if (cp === null) { next.customPeriod = null; applied.push('customPeriod'); }
    else if (cp && typeof cp === 'object' && !Array.isArray(cp) && dayOk(cp.from) && dayOk(cp.to) && cp.from <= cp.to && cp.to <= (() => { const n = new Date(); n.setHours(n.getHours() - 5); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })() /* DH1006D16-ZAP04 граница конца периода — игровой день 05:00 */) { next.customPeriod = { from: cp.from, to: cp.to }; applied.push('customPeriod'); } // ПDH0054D16-SP01: будущий конец периода файл не применяет (граница ручного ввода), пропуск назван ниже
    else skipped.push({ field: 'customPeriod', reason: 'битые или будущие даты произвольного периода в файле' }); // ПDH0054D16-SP01
  }
  if (doc.mode !== undefined) {
    if (['regular', 'rated'].includes(doc.mode)) { next.mode = doc.mode; applied.push('mode'); }
    else skipped.push({ field: 'mode', reason: 'неизвестный режим боёв в файле' });
  }
  // П29QF29: предпочтения применяются всегда, аккаунтные — только при
  // совпадении привязки; формы валидируются белым списком, битое — skipped.
  if (doc.vehiclesColumns !== undefined && doc.vehiclesColumns !== null) { /* ПDH2009D16-ZIB01 */
    const colsQF = cleanColsRP(doc.vehiclesColumns); // П29RP29-RP02 белый список как web
    if ((Array.isArray(doc.vehiclesColumns) && doc.vehiclesColumns.length === 0) || (colsQF && colsQF.length)) { next.vehiclesColumns = Array.isArray(doc.vehiclesColumns) && doc.vehiclesColumns.length === 0 ? null : colsQF; /* ПDH2009D16-ZIB01 null QF = отсутствует */ applied.push('vehiclesColumns'); if (Array.isArray(doc.vehiclesColumns) && colsQF.length < new Set(doc.vehiclesColumns).size) skipped.push({ field: 'vehiclesColumns', reason: 'отброшено неизвестных/лишних колонок ' + (new Set(doc.vehiclesColumns).size - colsQF.length) + ' (белый список, кап 24)' }); } // П29RP29-RP04
    else skipped.push({ field: 'vehiclesColumns', reason: 'битый выбор колонок техники в файле' });
  }
  if (doc.muted !== undefined) { if (typeof doc.muted === 'boolean') { next.muted = doc.muted; applied.push('muted'); } else skipped.push({ field: 'muted', reason: 'небулев muted в файле' }); }
  if (doc.recentN !== undefined) { if ([50, 100, 500, 1000].includes(doc.recentN)) { next.recentN = doc.recentN; applied.push('recentN'); } else skipped.push({ field: 'recentN', reason: 'неизвестный recentN в файле' }); }
  if (boundOk && doc.dailyBase !== undefined && doc.dailyBase !== null) { /* ПDH2009D16-ZIB01 */
    const dbQF = doc.dailyBase;
    const dbCleanRP = dbQF && !alienMR3(dbQF) ? cleanDailyBaseRP(dbQF) : null; // П29RP29-RP01 реальная дата, не будущее, wins<=battles, урон>=0
    if (dbCleanRP) { next.dailyBase = dbCleanRP.out; /* ПDH2009D16-ZIB01 */ applied.push('dailyBase'); if (dbCleanRP && dbCleanRP.dropped) skipped.push({ field: 'dailyBase', reason: 'отброшено невалидных полей базы дня ' + dbCleanRP.dropped }); }
    else skipped.push({ field: 'dailyBase', reason: 'битая или чужая база дня в файле' });
  }
  if (boundOk && doc.celebrated !== undefined) {
    if (isObj(doc.celebrated)) { const celRP2 = cleanCelebratedRP(doc.celebrated); if (celRP2.total > 0 && celRP2.valid === 0) skipped.push({ field: 'celebrated', reason: 'все записи celebrated в файле битые — локальные сохранены' }); else { next.celebrated = celRP2.out; applied.push('celebrated'); if (celRP2.total > celRP2.kept) skipped.push({ field: 'celebrated', reason: 'записи celebrated отброшены/обрезаны: ' + (celRP2.total - celRP2.kept) + ' из ' + celRP2.total + ' (битые или сверх капа 300)' }); } } // П29RP29-RP03/RP04 + П29RO29-RO07
    else skipped.push({ field: 'celebrated', reason: 'битый celebrated в файле' });
  }
  for (const [fieldQF, capQF] of [['maxBattleDamage', 50000], ['maxBattleFrags', 15], ['maxBattleXp', 30000]]) {
    if (!boundOk || doc[fieldQF] === undefined || doc[fieldQF] === null) continue; /* ПDH2009D16-ZIB01 */
    if (Number.isInteger(doc[fieldQF]) && doc[fieldQF] >= 0 && doc[fieldQF] <= capQF) { next[fieldQF] = doc[fieldQF]; applied.push(fieldQF); } /* ПDH2009D16-ZIB01 null рекорд = отсутствует */
    else skipped.push({ field: fieldQF, reason: 'битый локальный рекорд в файле' });
  }
  return {
    ok: true, exportWarnings: Array.isArray(readParsedOP('exportWarnings')) ? readParsedOP('exportWarnings') : Array.isArray(doc.exportWarnings) ? doc.exportWarnings : [], // П29RO29-RO03
    store: next,
    applied: applied,
    appliedFields: clean.applied,
    skipped: (() => { const dedupZBU = skipped.filter((x, i) => skipped.findIndex((y) => y.field === x.field && (y.reason === x.reason || ['maxBattleDamage', 'maxBattleFrags', 'maxBattleXp'].includes(x.field))) === i); return dedupZBU.length > 100 ? dedupZBU.slice(0, 99).concat([{ field: 'skipped', reason: 'ещё ' + (dedupZBU.length - 99).toLocaleString('ru-RU') + ' ' + ((dedupZBU.length - 99) % 10 === 1 && (dedupZBU.length - 99) % 100 !== 11 ? 'пропущенное поле' : (dedupZBU.length - 99) % 10 >= 2 && (dedupZBU.length - 99) % 10 <= 4 && ((dedupZBU.length - 99) % 100 < 12 || (dedupZBU.length - 99) % 100 > 14) ? 'пропущенных поля' : 'пропущенных полей') + ' не показано поименно (всего ' + dedupZBU.length.toLocaleString('ru-RU') + ')' /* DH1729D16-ZFX03 */ }]) : dedupZBU; })(), /* DH1129D16-ZBU08 кап с итогом */
  };
}

module.exports = {
  SETTINGS_BACKUP_VERSION,
  buildSettingsBackup,
  parseSettingsBackup,
  applySettingsBackup,
  stripSecrets,
  scrubExactLiveSecrets230,
};
