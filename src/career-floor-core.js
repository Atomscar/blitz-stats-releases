// biome-ignore-all lint/complexity/noUselessLoneBlockStatements: блоки-компакты под biome-ignore format/ratchet cap.
// career-floor-core.js: вынесено из career-floor.js дословно — строгие
// счётчики и half-up округление, валидация accountId, белое эхо
// карьеры/пола со срезом секретов, санитизация счётчиков и слияние
// полов (mergeCareerFloor). Чистый модуль.
// Родитель career-floor.js (applyCareerFloor) реэкспортирует
// careerCounters/mergeCareerFloor отсюда теми же ссылками (===),
// FLOOR_KEYS — копией (CM20).
function num(x) {
  // ПКФ229: строгий счётчик — только целое число >= 0. Строка/bool/
  // дробь/NaN — не данные (null), а не 0 и не «почти число».
  // ПФАЗ230: 1e308 — целое, но невозможный счётчик: суммы totalBattles
  // переполнялись в Infinity; safe-integer — честная граница.
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && Number.isSafeInteger(x)
    ? x
    : null;
}
function nonNeg(x) {
  return num(x);
}
// methods36-A D4: точное half-up округление отношения целых счётчиков
// BigInt-арифметикой: float toFixed округлял границу .xx5 вниз
// (2675/100000 = 2.675% -> 2.67 вместо 2.68), цифры не сходились с
// ручным пересчётом. roundRatio(n, d, scale) = round(n/d * scale)/scale.
function roundRatio(n, d, scale) {
  // KT14-230: только целые счётчики и положительный целый scale:
  // дробь/отрицательное/scale<=0 — null, не throw BigInt и не NaN.
  if (num(n) == null || num(d) == null || d <= 0 || num(scale) == null || scale <= 0) return null;
  const numB = BigInt(n) * BigInt(scale);
  const denB = BigInt(d);
  const q = numB / denB;
  const r = numB % denB;
  return Number(r * 2n >= denB ? q + 1n : q) / scale;
}
function pctOf(part, whole) {
  if (num(part) == null || num(whole) == null || whole <= 0 || part > whole) return null;
  const n = BigInt(part) * 10000n;
  const d = BigInt(whole);
  const q = n / d;
  const pct = Number((n % d) * 2n >= d ? q + 1n : q) / 100;
  // IJ02-230 (остаток FP04/GR08): неполный числитель не округляется
  // в ровно 100 при поражении и в ровно 0 при победе.
  if (part < whole && pct >= 100) return 99.99;
  if (part > 0 && pct <= 0) return 0.01;
  return pct;
}
// Валидный accountId: положительный safe-integer или каноническая
// строка цифр (store мог сохранить строкой). NaN/'abc'/0 — не владелец.
/* DH1829D16-ZGP03: один канон владельца карьеры — ID из четырёх
   форм, регион из трёх; конфликт форм — воздержание, не первый. */
function ownerCanonCF(v) {
  if (!v || typeof v !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => v[k])
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const keys = new Set(raws.map((x) => validAccountId(x)).filter((x) => x != null));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => validAccountId(x) != null) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => validAccountId(x) != null)),
  };
}
function regionCanonCF(v) {
  if (!v || typeof v !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['region', 'ownerRegion', 'owner_region']
    .map((k) => v[k])
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const norm = (x) => {
    const r = typeof x === 'string' ? x.trim().toLowerCase() : '';
    return r === 'com'
      ? 'na'
      : ['eu', 'na', 'asia', 'ru'].includes(r)
        ? r
        : null; /* DH1906D16-ZHE01 */
  };
  const keys = new Set(raws.map(norm).filter(Boolean));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => norm(x)) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => norm(x))),
  };
}

function validAccountId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) && String(n) === v ? n : null;
  } // CM02
  return null;
}
function sameAccount(src, id) {
  /* DH1829D16-ZGP03: владелец источника из всех форм; конфликт или
     неизвестный владелец — не совпадение (identity-fencing). */
  try {
    const target = validAccountId(id);
    if (target == null || !src || typeof src !== 'object') return false;
    const oc = ownerCanonCF(src);
    return !oc.conflict && oc.key != null && oc.key === target;
  } catch {
    return false;
  }
}
// CW-D07..D10: эхо входа — белый список полей карьеры, а не копия всего
// объекта: apiKey/token/произвольные поля битого store наружу не
// возвращаются. Вложенные ratingView/clanStats чистятся рекурсивно с
// бюджетом узлов (CW-D08: разделяемый DAG не взрывается экспоненциально
// при сериализации), секретные ключи режутся на любой глубине, а
// бросающий getter пропускается, а не роняет модуль (CW-D10).
const CAREER_ECHO_KEYS_INTERNAL = new Set(
  (
    'accountId nickname totalBattles regularBattles wins losses damageDealt damageReceived ' +
    'xp frags survived ratedBattles ratedWins ratedLosses ratedDamageDealt tournamentBattles ' +
    'winrate avgDamage avgXp damageRatio fragsPerBattle deaths destructionRatio survival ' +
    'hitRate accuracy ratedWinrate ratedAvgDamage ratedMmRating ratedLeague ratingView ' +
    'clanStats battleTime avgBattleTime updatedAt lastBattleTime hits shots spotted ' +
    'droppedCapture avgSpotted recordDamage recordFrags recordXp apiMaxFrags apiMaxXp ' +
    'wins365 battles365 winrate365 createdAt sourceLabel date ratedBattlesSeason ratedWinsSeason clanId clanIdKnown region ratedCalibrationLeft ratedCurrentSeason ratedIsRecalibration ratedMmScale ratedAvgDamageSeason '
  ).split(' '),
);
// KR15-230: whitelist эха нельзя расширить снаружи (add('apiKey')
// открывал эхо секрета): экспортируется readonly-вид, cleanEcho
// ходит по внутреннему Set.
const CAREER_ECHO_KEYS = new Proxy(CAREER_ECHO_KEYS_INTERNAL, {
  get: (t, k) => {
    if (k === 'add' || k === 'delete' || k === 'clear')
      return k === 'add' ? () => CAREER_ECHO_KEYS : () => false;
    const v = Reflect.get(t, k, t);
    return typeof v === 'function' ? v.bind(t) : v;
  },
  set: () => true,
  deleteProperty: () => true,
  defineProperty: () => true,
});
// FC09: вложенные auth/session/cookie/bearer/authorization — секреты.
// HX16-230: camelCase-секреты (sessionId/cookieValue/jwt) тоже режутся.
// KR12-230: application_id (ключ WG), pwd, wgKey — секреты.
// KR13-230: без флага i у [A-Z]: author/authority/authentic/cookies
// не «секреты» и из эха не пропадают.
function isSecretKey(k) {
  const lower = k.toLowerCase();
  if (
    /(api[-_]?key|application[-_]?id|access[-_]?key|oauth|token|secret|password|passwd|passphrase|credential|license|hwid|private[-_]?key|authorization|bearer|jwt)/.test(
      lower,
    )
  )
    return true;
  if (/(^|[-_])(auth|session|cookie|pwd|pass|key)([-_]|$)/.test(lower)) return true;
  // camelCase-сегменты: mySessionId/userAuth/xCookieValue/wgKey.
  if (/(^|[a-z0-9])(Auth|Session|Cookie|Bearer|Jwt|Pwd)([A-Z0-9]|$)/.test(k)) return true;
  if (/^[a-z0-9]+Key([A-Z0-9]|$)/.test(k)) return true;
  if (/^(auth|session|cookie|bearer|jwt|pwd)[A-Z0-9]/.test(k)) return true;
  return false;
}
// KR12/KR14-230: секрет в значении строки (sourceLabel с
// ?application_id=…) вырезается; bidi/control не эхоятся (spoofing
// ника / инъекция в лог).
function cleanEchoString(v) {
  // LQ07-230: кап ДО spread/filter — 1M-строка не аллоцирует массив
  // кодовых точек целиком. Головы 16K хватает на 512 видимых после
  // чистки и на редакцию секрета, чьё значение за границей 512.
  const head = v.slice(0, 16384);
  const noCtl = [...head]
    .filter((ch) => {
      const c = ch.codePointAt(0);
      return !(
        c < 32 ||
        (c >= 127 && c <= 159) ||
        (c >= 0xd800 && c <= 0xdfff) ||
        (c >= 0x200b && c <= 0x200f) ||
        (c >= 0x202a && c <= 0x202e) ||
        (c >= 0x2060 && c <= 0x206f) ||
        c === 0xfeff ||
        c === 0x00ad ||
        c === 0x061c
      );
    })
    .join('');
  // LQ04-230: все формы меток секрета в значении — license/sessionId/
  // hwid/auth/cookie/jwt/oauth/passphrase/credential/private-key и
  // префиксные варианты (myLicenseKey, user_session_id), формы
  // label=value, label: value, "label":"value", label value.
  // Allowlist живёт: author/authority/tokenCount/hotkey/keyboard/
  // keybind/monkey — не секреты, их значения не режутся.
  const redacted = noCtl
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(
      /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:api[_-]?key|application[_-]?id|access[_-]?token|access[_-]?key|apiToken|token|password|passwd|passphrase|secret|auth|bearer|license|cookie|session|jwt|hwid|hardware[-_ ]?id|oauth|credential|private[-_]?key|authorization|pwd|wg[_-]?key)[A-Za-z0-9_-]{0,64})["']?(\s*[:=]\s*|\s+)("[^"]*"|'[^']*'|[^\s&"',}]+)/gi,
      '$1=<redacted>',
    )
    .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '<redacted>');
  return [...redacted].slice(0, 512).join('');
}
function cleanEchoValue(v, depth, budget) {
  if (budget.nodes-- <= 0) return null;
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= 1e15 ? v : null;
  if (typeof v === 'string') return cleanEchoString(v); // ПEP4-230 (EP14) кодовые точки
  // HX17-230: bigint/symbol/function не эхоятся (JSON.stringify падал).
  if (typeof v === 'boolean' || v === null) return v;
  if (!v || typeof v !== 'object') return null;
  if (depth > 8) return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? new Date(v.getTime()) : null;
  if (Array.isArray(v)) {
    const out = [];
    for (const x of v.slice(0, 100)) {
      try {
        out.push(cleanEchoValue(x, depth + 1, budget));
      } catch {
        out.push(null);
      }
    }
    return out;
  }
  if (v instanceof Map || v instanceof Set) return null;
  const out = {};
  let keys;
  try {
    keys = Object.keys(v);
  } catch {
    return null;
  }
  for (const k of keys.slice(0, 100)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (isSecretKey(k)) continue;
    try {
      out[k] = cleanEchoValue(v[k], depth + 1, budget);
    } catch (e) {
      /* getter битый — поле пропускаем */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(e);
    }
  }
  return out;
}
// KT16-230: диапазоны числовых полей эха карьеры, как капы
// sanitizeCounters: winrate 9999, totalBattles 1e12 и avgDamage -5
// не возвращаются фактами. [min, max, целое?]. Строковые/датные
// поля (nickname/date/updatedAt/...) и вложенные объекты здесь не
// трогаем; не-число в числовом поле — null, не passthrough.
const ECHO_NUM_RANGES = Object.fromEntries(
  (
    'totalBattles:0,30000000,1 regularBattles:0,10000000,1 ratedBattles:0,10000000,1 ' +
    'tournamentBattles:0,10000000,1 battles365:0,10000000,1 wins:0,10000000,1 ' +
    'losses:0,10000000,1 ratedWins:0,10000000,1 ratedLosses:0,10000000,1 ' +
    'wins365:0,10000000,1 survived:0,10000000,1 deaths:0,30000000,1 ' +
    'damageDealt:0,200000000000,1 damageReceived:0,200000000000,1 ' +
    'ratedDamageDealt:0,200000000000,1 xp:0,100000000000,1 frags:0,70000000,1 ' +
    'hits:0,1000000000,1 shots:0,1000000000,1 spotted:0,150000000,1 ' +
    'droppedCapture:0,1000000000,1 battleTime:0,1000000000000,1 recordFrags:0,15,1 ' +
    'apiMaxFrags:0,15,1 winrate:0,100,0 ratedWinrate:0,100,0 ' +
    'winrate365:0,100,0 survival:0,100,0 hitRate:0,100,0 accuracy:0,100,0 ' +
    'avgDamage:0,50000,0 ratedAvgDamage:0,50000,0 recordDamage:0,50000,0 avgXp:0,10000,0 ' +
    'recordXp:0,10000,0 apiMaxXp:0,10000,0 avgBattleTime:0,86400,0 damageRatio:0,100,0 ' +
    'destructionRatio:0,100,0 fragsPerBattle:0,15,0 avgSpotted:0,15,0 ' +
    'ratedMmRating:0,100000,0 battles:0,10000000,1 mmRating:0,20000,0 ' +
    'calibrationBattlesLeft:0,1000,1 currentSeason:0,10000,1 ' +
    'ratedBattlesSeason:0,10000000,1 ratedWinsSeason:0,10000000,1 ratedCalibrationLeft:0,1000,1 ratedCurrentSeason:0,10000,1 ratedAvgDamageSeason:0,50000,0 '
  )
    .split(' ')
    .filter(Boolean)
    .map((e) => {
      const [k, rest] = e.split(':');
      return [k, rest.split(',').map(Number)];
    }),
);
// LQ05-230: диапазоны и отношения действуют и во вложенных
// ratingView/clanStats (winrate 9999/avgDamage -5 не факты), а
// wins+losses>battles и hits>shots невозможны на любом уровне.
// П28ON28DH-ON03 класс LX01/KD07: производное поле сверяется со счётчиками с точностью своей записи
// (33,33 при 1/3 честно); противоречие/край (100 при поражении, 0 при победе) — null, не факт.
// biome-ignore format: компактно (лимит модуля 600 строк)
function reconcileDerived(out) { const B = out.regularBattles != null ? 'regularBattles' : 'battles'; const specs = [['winrate','wins',B,100,100],['avgDamage','damageDealt',B,1,20000],['avgXp','xp',B,1,10000],['fragsPerBattle','frags',B,1,15],['survival','survived',B,100,100],['avgSpotted','spotted',B,1,15],['avgBattleTime','battleTime',B,1,86400],['hitRate','hits','shots',100,100],['accuracy','hits','shots',100,100],['ratedWinrate','ratedWins','ratedBattles',100,100],['ratedAvgDamage','ratedDamageDealt','ratedBattles',1,20000],['winrate365','wins365','battles365',100,100],['damageRatio','damageDealt','damageReceived',1,100],['destructionRatio','frags','deaths',1,100]];
  for (const [f, nk, dk, scale, cap] of specs) { if (!(f in out) || out[f] == null) continue; const v = out[f]; const n = out[nk]; const d = out[dk]; const capDynZLC = (f === 'avgDamage' || f === 'ratedAvgDamage') && typeof out[dk] === 'number' && out[dk] > 0 ? Math.max(cap, 50000 / out[dk]) : cap; /* DH0029D17-ZLC06 среднее одного боя до 50000 */ if (v === Infinity && (f === 'damageRatio' || f === 'destructionRatio')) { if (!(num(n) > 0 && num(d) === 0)) out[f] = null; continue; } /* QC232 */ if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > capDynZLC) { out[f] = null; continue; } if (n == null && d == null) continue; if ((f === 'damageRatio' || f === 'destructionRatio') && num(n) != null && num(d) === 0) { if (v !== (n > 0 ? Infinity : 0)) out[f] = null; continue; } /* QC232 0/0 — ноль */ if (num(n) == null || num(d) == null || d === 0 || (scale === 100 && n > d)) { out[f] = null; continue; } const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v)); const dec = decM230 ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0)) : 10; /* DH1926D16-ZHL02 */ const edge = scale === 100 && ((n < d && v >= 100) || (n > 0 && v <= 0)); if (edge || Math.abs(v - (n / d) * scale) > 0.5 * 10 ** -dec + 1e-9) out[f] = null; } return out; }
function applyEchoRanges(out) {
  for (const k of Object.keys(ECHO_NUM_RANGES)) {
    if (!(k in out) || out[k] == null) continue;
    const range = ECHO_NUM_RANGES[k];
    /* DH2146D16-ZJG05: числовая строка синка — то же число, как
       калибровка/сезон рядом; запятая — десятичная, мусор — null ниже. */
    if (typeof out[k] === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(out[k].trim()))
      out[k] = Number(out[k].trim().replace(',', '.'));
    const n = out[k];
    if (n === Infinity && (k === 'damageRatio' || k === 'destructionRatio')) continue; // QC232
    if (
      typeof n !== 'number' ||
      !Number.isFinite(n) ||
      n < range[0] ||
      n > range[1] ||
      (range[2] && !Number.isSafeInteger(n))
    )
      out[k] = null;
  }
  const dropGt = (k, base) => {
    if (out[k] != null && out[base] != null && out[k] > out[base]) out[k] = null;
  };
  for (const [k, base] of [
    ['wins', 'regularBattles'],
    ['wins', 'battles'],
    ['losses', 'regularBattles'],
    ['losses', 'battles'],
    ['survived', 'regularBattles'],
    ['ratedWins', 'ratedBattles'],
    ['ratedLosses', 'ratedBattles'],
    ['wins365', 'battles365'],
    ['hits', 'shots'],
  ])
    dropGt(k, base);
  const dropSum = (a, b, base) => {
    if (out[a] != null && out[b] != null && out[base] != null && out[a] + out[b] > out[base]) {
      out[a] = null;
      out[b] = null;
    }
  };
  dropSum('wins', 'losses', 'regularBattles');
  dropSum('wins', 'losses', 'battles');
  dropSum('ratedWins', 'ratedLosses', 'ratedBattles');
  // DH1404D16-ZDT04: связи счётчиков сверяются на любом уровне эха:
  // итог равен сумме составляющих, смерти/сезон/рекорды не больше
  // своих знаменателей, суммы на бой — капы sanitizeCounters.
  dropGt('deaths', 'regularBattles');
  dropGt('deaths', 'battles');
  dropSum('survived', 'deaths', 'regularBattles');
  dropSum('survived', 'deaths', 'battles');
  dropGt('ratedWinsSeason', 'ratedBattlesSeason');
  dropGt('recordDamage', 'damageDealt');
  dropGt('recordFrags', 'frags');
  dropGt('recordXp', 'xp');
  dropGt('apiMaxFrags', 'frags');
  dropGt('apiMaxXp', 'xp');
  {
    const parts = ['regularBattles', 'ratedBattles', 'tournamentBattles'];
    const known = parts.filter((k) => out[k] != null);
    if (out.totalBattles != null && known.length) {
      const sum = known.reduce((acc, k) => acc + out[k], 0);
      if (known.length === parts.length ? out.totalBattles !== sum : out.totalBattles < sum)
        out.totalBattles = null;
    }
    const perBattle = [
      ['damageDealt', 'regularBattles', 20000, 50000],
      ['damageReceived', 'regularBattles', 20000, 0],
      ['xp', 'regularBattles', 10000, 0],
      ['frags', 'regularBattles', 7, 14],
      ['spotted', 'regularBattles', 7, 0],
      ['ratedDamageDealt', 'ratedBattles', 20000, 50000],
    ]; /* DH0029D17-ZLC06 пол одного боя: урон 50000, фраги 14 */
    for (const [k, base, cap, floor] of perBattle) {
      const b = out[base] != null ? out[base] : base === 'regularBattles' ? out.battles : null;
      if (out[k] != null && b != null && out[k] > Math.max(cap * b, b > 0 ? floor : 0))
        out[k] = null;
    }
  }
  // biome-ignore format: компактно (600 строк); П28MY28 подмножество<=целого, 0 боёв — не факты, рейтинг округляется
  { for (const k of ['ratedMmRating', 'mmRating']) if (out[k] != null) out[k] = Math.round(out[k]); if (out.battles365 != null && out.regularBattles != null && out.battles365 > out.regularBattles) { out.battles365 = null; out.wins365 = null; out.winrate365 = null; } if (out.wins365 != null && out.wins != null && out.wins365 > out.wins) { out.wins365 = null; out.winrate365 = null; } if (out.ratedBattlesSeason != null && out.ratedBattles != null && out.ratedBattlesSeason > out.ratedBattles) { out.ratedBattlesSeason = null; out.ratedWinsSeason = null; } if (out.ratedWinsSeason != null && out.ratedWins != null && out.ratedWinsSeason > out.ratedWins) out.ratedWinsSeason = null; }
  // biome-ignore format: компактно (лимит модуля 600 строк)
  { if (out.regularBattles === 0) for (const k of ['hitRate', 'accuracy', 'avgSpotted', 'avgBattleTime', 'winrate365', 'survival', 'recordDamage', 'recordFrags', 'recordXp', 'spotted', 'droppedCapture', 'battleTime']) if (k in out) out[k] = null; if (out.droppedCapture != null && out.regularBattles != null && out.droppedCapture > out.regularBattles * 100) out.droppedCapture = null; }
  reconcileDerived(out); // П28ON28DH-ON03, вложенные — рекурсией ниже
  for (const k of ['ratingView', 'clanStats']) {
    const nested = out[k];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) applyEchoRanges(nested);
  }
  return out;
}
// LQ06-230: даты эха только правдоподобные (epoch сек/мс или строгая
// ISO с реальным календарём, не будущее и не мусор).
function cleanEchoDate(v) {
  let t = null;
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) t = v < 1e12 ? v * 1000 : v;
  else if (typeof v === 'string') {
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        v,
      );
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (
      d.getUTCFullYear() !== +m[1] ||
      d.getUTCMonth() !== +m[2] - 1 ||
      d.getUTCDate() !== +m[3] ||
      (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) ||
      (m[7] &&
        m[7] !== 'Z' &&
        (+m[7].slice(-2) > 59 ||
          +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))) // П28KY28-LB07 время только с зоной -12:00..+14:00, 24:00 не завтра
    )
      return null;
    t = Date.parse(v);
  } else return null;
  if (!Number.isFinite(t) || t < Date.UTC(2010, 0, 1) || t > Date.now() + 86400000) return null;
  return v;
}
function cleanEcho(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const budget = { nodes: 500 };
  const out = {};
  for (const k of CAREER_ECHO_KEYS_INTERNAL) {
    let val;
    try {
      if (!(k in v)) continue;
      val = v[k];
    } catch {
      continue;
    }
    try {
      out[k] = cleanEchoValue(val, 1, budget);
    } catch (e) {
      /* пропускаем битое поле */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(e);
    }
  }
  for (const k of ['ratedCalibrationLeft', 'ratedCurrentSeason'])
    if (typeof out[k] === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(out[k].trim()))
      out[k] = Number(out[k].trim());
  applyEchoRanges(out);
  // LQ06-230: типы — accountId только валидный, nickname/sourceLabel
  // только строки, ratingView/clanStats только объекты, даты выше.
  if ('accountId' in out) out.accountId = validAccountId(out.accountId);
  for (const k of ['nickname', 'sourceLabel'])
    if (k in out && typeof out[k] !== 'string') out[k] = null;
  if ('region' in out) {
    const r = typeof out.region === 'string' ? out.region.trim().toLowerCase() : '';
    out.region = r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
  }
  if ('ratedIsRecalibration' in out && typeof out.ratedIsRecalibration !== 'boolean')
    out.ratedIsRecalibration = null;
  if ('ratedMmScale' in out && out.ratedMmScale !== 'display') out.ratedMmScale = null;
  for (const k of ['ratingView', 'clanStats'])
    if (k in out && (!out[k] || typeof out[k] !== 'object' || Array.isArray(out[k]))) out[k] = null;
  for (const k of ['updatedAt', 'createdAt', 'lastBattleTime', 'date'])
    if (k in out && out[k] != null) out[k] = cleanEchoDate(out[k]);
  /* DH1906D16-ZHE02/ZHE03 + DH2146D16-ZJG01/02/03/04: место API не
     публикует в любой форме ключа (snake/kebab/camel, любая глубина),
     лига — только канон белого списка в любом регистре и под любым
     синонимом ключа (league/leagueName/ratedLeague), вложенно тоже. */
  const normKeyZJG = (k) => String(k).toLowerCase().replace(/[-_]/g, '');
  const placeKeysZJG = new Set(
    'position positionlabel positioninleague place placelabel placeinleague leagueplace leagueposition leaguerank rank ranklabel rankplace rankinleague ratingposition ratingrank clanplace clanrank clanposition placeinclan rankinclan positioninclan'.split(
      ' ',
    ),
  );
  const leagueCanonZJG = {
    бронза: 'Бронза',
    серебро: 'Серебро',
    золото: 'Золото',
    платина: 'Платина',
    бриллиантовая: 'Бриллиантовая',
    алмаз: 'Алмаз',
    bronze: 'Bronze',
    silver: 'Silver',
    gold: 'Gold',
    platinum: 'Platinum',
    diamond: 'Diamond',
  };
  const leagueKeysZJG = new Set(['league', 'leaguename', 'ratedleague', 'leaguelabel']);
  const walkZJG = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const x of node) walkZJG(x, depth + 1);
      return;
    }
    for (const k of Object.keys(node)) {
      const nk = normKeyZJG(k);
      if (placeKeysZJG.has(nk)) delete node[k];
      else if (leagueKeysZJG.has(nk))
        node[k] =
          typeof node[k] === 'string' ? leagueCanonZJG[node[k].trim().toLowerCase()] || null : null;
      else walkZJG(node[k], depth + 1);
    }
  };
  walkZJG(out, 0);
  return out;
}
// Пол эхоится ещё уже: только accountId + счётчики пола.
function cleanFloorEcho(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  try {
    if ('accountId' in v) out.accountId = validAccountId(v.accountId);
  } catch {
    out.accountId = null;
  }
  for (const k of FLOOR_KEYS_INTERNAL) {
    try {
      if (k in v) out[k] = nonNeg(v[k]);
    } catch {
      out[k] = null;
    }
  }
  // JN31-230: эхо пола санитизируется как сам пол — невозможное
  // (wins без боёв, tournament 1e12) не возвращается фактом.
  return sanitizeCounters(out);
}
// Счётчики, которые только растут (lifetime) — для пола. survived —
// число выживших боёв (для пересчёта выживаемости, когда обычные
// счётчики пришлось поднять с пола).
const FLOOR_KEYS_INTERNAL = Object.freeze([
  'regularBattles',
  'wins',
  'losses',
  'damageDealt',
  'damageReceived',
  'xp',
  'frags',
  'survived',
  'ratedBattles',
  'ratedWins',
  'ratedLosses',
  'ratedDamageDealt',
  'tournamentBattles',
]);
// LQ09-230: экспортируемый FLOOR_KEYS — копия, не внутренний
// замороженный список: push('apiKey') снаружи не расширяет пол и не
// впускает секрет в careerCounters (ходит по внутреннему списку).
const FLOOR_KEYS = FLOOR_KEYS_INTERNAL.slice();
// Вытаскивает счётчики пола из карьеры (buildCareer или серверный
// career). null — если ни одного счётчика нет.
function sanitizeCounters(input) {
  // KT18-230: вход вызывающего не мутируется — работаем с копией,
  // результат только возвращаемым значением.
  // LQ08-230: массив/не-объект — null, не {0:1,1:2}; счётчики пола
  // только строгие целые >=0 (строка/отрицательное/дробь — null).
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  let out;
  try {
    out = Object.assign({}, input);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return null;
  }
  for (const k of FLOOR_KEYS_INTERNAL) if (k in out && out[k] != null) out[k] = num(out[k]);
  // FV13: бои выше физического lifetime-капа — не факт (tournament
  // 1e12 давал total 1e12). 10 млн боёв за жизнь невозможно.
  for (const k of ['regularBattles', 'ratedBattles', 'tournamentBattles']) {
    if (out[k] != null && out[k] > 10000000) out[k] = null;
  }
  // ПГ-ЦИФ230: невозможное не персистится в пол: победы/поражения/
  // выжившие больше боёв — null, не clamp и не факт.
  const dropGt = (k, base) => {
    // JN28-JN30-230: счётчик без боёв (или бои выше капа -> null) не
    // факт: floor wins/survived склеивались с чужими боями в winrate.
    if (out[k] != null && (out[base] == null || out[k] > out[base])) out[k] = null;
  };
  dropGt('wins', 'regularBattles');
  dropGt('losses', 'regularBattles');
  dropGt('survived', 'regularBattles');
  dropGt('ratedWins', 'ratedBattles');
  dropGt('ratedLosses', 'ratedBattles');
  if (
    out.wins != null &&
    out.losses != null &&
    out.regularBattles != null &&
    out.wins + out.losses > out.regularBattles
  ) {
    out.wins = null;
    out.losses = null;
  }
  if (
    out.ratedWins != null &&
    out.ratedLosses != null &&
    out.ratedBattles != null &&
    out.ratedWins + out.ratedLosses > out.ratedBattles
  ) {
    out.ratedWins = null;
    out.ratedLosses = null;
  }
  // ПАГ4-230: капы на бой — Frankenstein-пол из другой эпохи
  // (damage/xp/frags при малом числе боёв) не даёт avgDamage=1e6.
  const capPerBattle = (k, base, cap, floor) => {
    /* DH0029D17-ZLC06 пол одного боя */
    if (out[k] == null) return;
    // FV14: счётчик без боёв не персистится в пол как факт — позже
    // он склеился бы с чужими боями в Frankenstein-среднее.
    if (out[base] == null) {
      out[k] = null;
      return;
    }
    if (out[base] === 0 ? out[k] > 0 : out[k] > Math.max(cap * out[base], floor || 0))
      out[k] = null; /* DH0029D17-ZLC06 */
  };
  capPerBattle('damageDealt', 'regularBattles', 20000, 50000);
  capPerBattle('damageReceived', 'regularBattles', 20000);
  capPerBattle('xp', 'regularBattles', 10000);
  capPerBattle('frags', 'regularBattles', 7, 14);
  capPerBattle('ratedDamageDealt', 'ratedBattles', 20000, 50000);
  return reconcileDerived(out); // П28ON28DH-ON03
}
function careerCounters(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  let any = false;
  for (const k of FLOOR_KEYS_INTERNAL) {
    // ПDV6-230: бросающий геттер счётчика — null по полю, не throw.
    let v = null;
    try {
      v = nonNeg(c[k]);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    out[k] = v;
    if (v != null) any = true;
  }
  if (!any) return null;
  const clean = sanitizeCounters(out);
  if (FLOOR_KEYS_INTERNAL.some((k) => clean[k] != null)) return clean;
  // JN30-230: полная карьера заявлена (regular+rated бои — пара,
  // без которой totalBattles не существует), но каждый счётчик
  // невозможен (бои выше капа, wins/losses/survived/урон без боёв):
  // объект с честным null по каждому полю — проверка wins/
  // ratedWins и соседних полей не падает на null-целиком.
  // KR16-230: фрагмент без фактов (только damage, только regular
  // выше капа) — по-прежнему null целиком, пола из него нет.
  if (out.regularBattles != null && out.ratedBattles != null) return clean;
  return null;
}
// Слияние двух полов: максимум по каждому счётчику. Ключи, которых нет
// ни в одном из полов, не попадают в результат. Входы не мутируются.
function mergeCareerFloor(a, b) {
  // ПКФ229: санитизация обоих входов — мусор store не отравляет пол.
  const ca = careerCounters(a);
  const cb = careerCounters(b);
  if (!ca) return cb;
  if (!cb) return ca;
  const out = {};
  for (const k of FLOOR_KEYS_INTERNAL) {
    const av = ca[k];
    const bv = cb[k];
    if (av == null && bv == null) continue;
    out[k] = av == null ? bv : bv == null ? av : Math.max(av, bv);
  }
  // DH1404D16-ZDT01: замыкание пола — бои не меньше побед+поражений
  // (и выживших): max с замыканием ассоциативен, группировка
  // источников цифру не меняет. Эпоха ниже — только за lifetime-капом.
  const closure = Object.assign({}, out);
  let closureOverCap = false;
  for (const [bKey, wKey, lKey] of [
    ['regularBattles', 'wins', 'losses'],
    ['ratedBattles', 'ratedWins', 'ratedLosses'],
  ]) {
    if (closure[wKey] == null || closure[lKey] == null) continue;
    const need = closure[wKey] + closure[lKey];
    if (need > 10000000) closureOverCap = true;
    else if (closure[bKey] == null || closure[bKey] < need) closure[bKey] = need;
  }
  if (
    closure.survived != null &&
    (closure.regularBattles == null || closure.survived > closure.regularBattles)
  ) {
    if (closure.survived > 10000000) closureOverCap = true;
    else closure.regularBattles = closure.survived;
  }
  if (!closureOverCap) {
    const closed = sanitizeCounters(closure);
    return FLOOR_KEYS_INTERNAL.some((k) => closed[k] != null) ? closed : null;
  }
  const merged = sanitizeCounters(Object.assign({}, out));
  // CI34: max-по-счётчикам двух когерентных эпох дал невозможную сумму
  // (wins+losses>battles) и sanitize занулил обе стороны. Тогда берём
  // когерентную эпоху целиком: больше боёв, при равенстве — больше побед.
  // ПDO4-230: та же логика для rated-группы — раньше Frankenstein
  // ratedWins+ratedLosses>ratedBattles просто терял винрейт (null/null).
  // KT17-230 + П25DG-RO09: когерентная эпоха решает только бои/победы/
  // поражения; survived — максимум независимо от эпохи (ассоциативно). Монотонные lifetime-суммы (урон/xp/фраги) — максимум
  // независимо от эпохи побед: выбор эпохи по победам откатывал
  // пол урона 1900000 -> 100000. Капы на бой в sanitizeCounters
  // по-прежнему отрезают невозможную сумму при выбранных боях.
  const groups = [
    {
      franken:
        (out.wins != null && merged.wins == null) || (out.losses != null && merged.losses == null),
      score: (c) => [c.regularBattles || 0, c.wins || 0, c.damageDealt || 0],
      // П25DG-RO09: survived — монотонный максимум вне когерентной эпохи (как суммы KT17), иначе группировка слияния меняет цифру.
      keys: ['regularBattles', 'wins', 'losses'],
    },
    {
      franken:
        (out.ratedWins != null && merged.ratedWins == null) ||
        (out.ratedLosses != null && merged.ratedLosses == null),
      score: (c) => [c.ratedBattles || 0, c.ratedWins || 0, c.ratedDamageDealt || 0],
      keys: ['ratedBattles', 'ratedWins', 'ratedLosses'],
    },
  ];
  if (!groups.some((g) => g.franken))
    // KR16-230: слияние без фактов — null, не {}.
    return FLOOR_KEYS_INTERNAL.some((k) => merged[k] != null) ? merged : null;
  // Группы независимы: когерентная эпоха каждой — по её ключам,
  // прочие счётчики (tournament, суммы, не-Frankenstein группа) —
  // max как раньше (out уже максимум по каждому счётчику).
  const coherent = Object.assign({}, out);
  for (const g of groups) {
    if (!g.franken) continue;
    const sa = g.score(ca);
    const sb = g.score(cb);
    const pick = sa[0] !== sb[0] ? (sa[0] > sb[0] ? ca : cb) : sa[1] >= sb[1] ? ca : cb;
    for (const k of g.keys) {
      if (pick[k] != null) coherent[k] = pick[k];
      else delete coherent[k];
    }
  }
  const coherentClean = sanitizeCounters(coherent);
  return FLOOR_KEYS_INTERNAL.some((k) => coherentClean[k] != null) ? coherentClean : null;
}
// FR01/FR02-230: живые карты турниров и сырого сезона в процессе,
// ключ ID+регион; персистентность — store.tournaments и пол карьеры.
const loadedTournamentsByAccount = new Map();
const rawRatedSeasonByAccount = new Map();
// П23CO-HR03: кап LRU.
const MAX_CAREER_FLOOR_ACCOUNTS = 512;
// П29PZ29DH2106-PZ01: ключ — пара ID+регион (com=na), коррекция вниз заменяет, не max.
const canonFloorRegion = (r) => {
  const t = typeof r === 'string' ? r.trim().toLowerCase() : '';
  const c = t === 'com' ? 'na' : t;
  return ['eu', 'na', 'asia', 'ru'].includes(c) ? c : null;
};
const floorKey = (accountId, region) => {
  const id = validAccountId(accountId);
  const reg = canonFloorRegion(region);
  return id == null || reg == null ? null : reg + ':' + id;
};
function noteLoadedTournaments(accountId, region, tournamentBattles) {
  const key = floorKey(accountId, region);
  const v = nonNeg(tournamentBattles);
  if (key == null || v == null || v > 10000000) return null;
  loadedTournamentsByAccount.delete(key);
  loadedTournamentsByAccount.set(key, v);
  while (loadedTournamentsByAccount.size > MAX_CAREER_FLOOR_ACCOUNTS)
    loadedTournamentsByAccount.delete(loadedTournamentsByAccount.keys().next().value);
  return v;
}
function restoreLoadedTournaments(accountId, region, tournamentBattles) {
  const key = floorKey(accountId, region);
  if (key == null) return null;
  if (tournamentBattles == null) {
    loadedTournamentsByAccount.delete(key);
    return null;
  }
  return noteLoadedTournaments(accountId, region, tournamentBattles);
} // WN11 откат отметки при save-failed
function loadedTournaments(accountId, region) {
  const key = floorKey(accountId, region);
  return key == null ? null : (loadedTournamentsByAccount.get(key) ?? null);
}
function noteRawRatedSeason(accountId, region, battles, wins) {
  const key = floorKey(accountId, region);
  const b = nonNeg(battles);
  if (key == null || b == null || b > 10000000) return null;
  const w = nonNeg(wins);
  const value = { battles: b, wins: w != null && w <= b ? w : null };
  rawRatedSeasonByAccount.delete(key);
  rawRatedSeasonByAccount.set(key, value);
  while (rawRatedSeasonByAccount.size > MAX_CAREER_FLOOR_ACCOUNTS)
    rawRatedSeasonByAccount.delete(rawRatedSeasonByAccount.keys().next().value);
  return value;
}
function rawRatedSeason(accountId, region) {
  const key = floorKey(accountId, region);
  const v = key == null ? null : rawRatedSeasonByAccount.get(key);
  return v ? { battles: v.battles, wins: v.wins } : null;
}
// biome-ignore format: компактно (лимит модуля)
function clearLoadedCareerMaps232() { loadedTournamentsByAccount.clear(); rawRatedSeasonByAccount.clear(); } // П22ISO232 явная очистка/выход/смена ключа; обычная смена аккаунта не зовёт
module.exports = {
  num: num,
  nonNeg: nonNeg,
  roundRatio: roundRatio,
  pctOf: pctOf,
  validAccountId: validAccountId,
  ownerCanonCF: ownerCanonCF,
  regionCanonCF: regionCanonCF,
  sameAccount: sameAccount,
  CAREER_ECHO_KEYS: CAREER_ECHO_KEYS,
  cleanEcho: cleanEcho,
  cleanFloorEcho: cleanFloorEcho,
  FLOOR_KEYS: FLOOR_KEYS,
  sanitizeCounters: sanitizeCounters,
  careerCounters: careerCounters,
  mergeCareerFloor: mergeCareerFloor,
  noteLoadedTournaments: noteLoadedTournaments,
  loadedTournaments: loadedTournaments,
  restoreLoadedTournaments: restoreLoadedTournaments, // WN11
  noteRawRatedSeason: noteRawRatedSeason,
  rawRatedSeason: rawRatedSeason,
  clearLoadedCareerMaps232: clearLoadedCareerMaps232,
};
