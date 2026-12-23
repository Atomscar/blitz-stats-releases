// stability-core.js — 2.3.0, распил порция 14: общие строгие
// хелперы (validNow/safeGetStab/safeStringStab), п.22 rollout,
// п.28 kill-switch флаги и п.24 единый формат лога вынесены
// дословно из stability.js (1218 строк при baseline 1033) ради
// ratchet ≤600, без изменения поведения. Одним новым модулем
// 1218 строк в оба ≤600 не влезали, поэтому порция 14 — два
// новых модуля (этот и stability-checksum.js); stability.js
// реэкспортирует публичный API прежним (===, FLAG_DEFAULTS и
// LOG_LEVELS — копии, как раньше). Хелперы — внутренние для
// тройки модулей, в публичный API stability не добавляются.
const crypto = require('node:crypto');
// 2.2.9 (ПСТАБ): NaN/Infinity/строка вместо времени — не время. Раньше
// NaN проходил typeof-проверку и стирал историю крашей фильтром окна.
function validNow(nowMs) {
  // JO13-230: время за 2100 (1e20) — битые часы, не «сейчас»: иначе
  // lastBootAt уезжал за диапазон Date и prevFuture жил вечно.
  return typeof nowMs === 'number' &&
    Number.isFinite(nowMs) &&
    nowMs > 0 &&
    nowMs <= Date.UTC(2100, 0, 1)
    ? nowMs
    : Date.now();
}
// FW09-230: бросающий getter в чистом модуле — не throw вызывающему,
// а отсутствующее значение (битый маркер/флаги/checksum).
function safeGetStab(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
// HI07-230: бросающий toString/Symbol.toPrimitive — не throw из чистой
// функции, а отсутствующее значение (fallback вызывающего).
function safeStringStab(v, fallback) {
  try {
    return String(v);
  } catch {
    return fallback === undefined ? '' : fallback;
  }
}

// ---------- п.22: поэтапный rollout ----------
// electron-updater сам гейтит по stagingPercentage из latest.yml, бакет —
// последние 4 байта UUID из файла .updaterId в userData. Чтобы бакет был
// детерминирован от установки (а не случайный) и НЕ было двойного гейта
// (наш процент поверх процента updater), .updaterId засевается UUID,
// производным от хэша установки, а isInRollout повторяет математику
// updater'а бит-в-бит: percentage = last32 / 0xffffffff < pct/100.
function rolloutUuidForInstall(installSeed) {
  const h = crypto
    .createHash('sha256')
    // DE25: не-строковый seed (0/false) не коллидирует с пустой строкой;
    // строковый seed кодируется как раньше — бакеты установок не едут.
    .update(
      'blitz-rollout:' +
        (typeof installSeed === 'string'
          ? installSeed
          : '\u0000' + typeof installSeed + ':' + safeStringStab(installSeed, '<unprintable>')),
    )
    .digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40; // версия 4
  b[8] = (b[8] & 0x3f) | 0x80; // вариант RFC 4122
  const hex = b.toString('hex');
  return (
    hex.slice(0, 8) +
    '-' +
    hex.slice(8, 12) +
    '-' +
    hex.slice(12, 16) +
    '-' +
    hex.slice(16, 20) +
    '-' +
    hex.slice(20, 32)
  );
}

function rolloutBucketPercent(installSeed) {
  const uuid = rolloutUuidForInstall(installSeed);
  const last32 = parseInt(uuid.slice(24, 32), 16);
  return (last32 / 0xffffffff) * 100;
}

// stagingPercentage: null/undefined/>=100 — все; <=0 — никто;
// иначе детерминированный бакет установки. Невалидное значение —
// честно «все» (как electron-updater при NaN), а не тихий стоп обновлений.
function isInRollout(installSeed, stagingPercentage) {
  if (stagingPercentage == null) return true;
  // 2.2.9 (ПСТАБ): пустая строка — «процент не задан», а не 0%: Number('')
  // равен 0 и молча останавливал обновления всем.
  if (typeof stagingPercentage === 'string' && stagingPercentage.trim() === '') return true;
  // AM08: булев/объект/массив — битый процент, fail closed, не «всем».
  if (typeof stagingPercentage !== 'number' && typeof stagingPercentage !== 'string') {
    return false;
  }
  if (typeof stagingPercentage === 'string') {
    const t = stagingPercentage.trim();
    // AM08: '50abc' — битый процент (fail closed); чистый нечисловой
    // мусор без цифр — прежняя семантика updater (процент не задан).
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
      // DE07: 'Infinity'/'-Infinity'/'NaN' — битый процент, fail closed,
      // а не «процент не задан = всем».
      if (/^[+-]?(infinity|nan)$/i.test(t)) return false;
      return !/^[+-]?[\d.]/.test(t);
    }
  }
  const pct = Number(stagingPercentage);
  if (Number.isNaN(pct)) return false;
  // JO15-230: Infinity числом — битый процент fail-closed, как
  // строка 'Infinity' (DE07), а не «всем».
  if (!Number.isFinite(pct)) return false;
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  // CI17: без seed все установки делили один bucket (all-or-none) —
  // fail closed, пока seed не задан.
  // HI07-230: seed с бросающим toString — нет валидного seed, fail closed.
  let seedText = null;
  try {
    seedText = installSeed == null ? '' : String(installSeed);
    // JO15-230: нестабильный seed (flip-toString 'good-seed' -> '')
    // — не валидный seed: второе чтение обязано совпасть с первым,
    // иначе бакет считался бы от чужого/пустого seed.
    if (installSeed != null && typeof installSeed === 'object') {
      if (String(installSeed) !== seedText) return false;
    }
  } catch {
    return false;
  }
  if (seedText.trim() === '') return false;
  // JO15-230: бакет считается от СНИМКА seed-текста: flip-toString
  // ('good-seed' -> '') раньше обходил CI17 вторым чтением. Для
  // числового/булева seed идентичность типа сохраняется (DE25).
  const bucketSeed =
    typeof installSeed === 'string' ||
    typeof installSeed === 'number' ||
    typeof installSeed === 'boolean' ||
    typeof installSeed === 'bigint' // JX21-230: 123n != '123' и в бакете
      ? installSeed
      : seedText;
  return rolloutBucketPercent(bucketSeed) < pct;
}

function parseStagingPercentage(ymlText) {
  // 2.2.9 (ПСТАБ): стоп rollout обязан переживать YAML-комментарий и
  // кавычки ('stagingPercentage: 0 # stop', '"0"'): раньше строка не
  // матчилась, процент считался незаданным и обновление уходило всем.
  // ПСЕТЬ230: дублирующийся ключ — последний побеждает (семантика YAML),
  // а не первый (0 перед 100 не останавливает rollout молча).
  // AM07: BOM и отступ — валидный YAML, стоп обязан читаться.
  // HI07/HI08-230: бросающий toString — fail closed (0); таб перед
  // ключом читается как отступ, стоп не превращается в «всем».
  let rawText;
  try {
    rawText = String(ymlText || '');
  } catch {
    return 0;
  }
  const text = rawText.replace(/^\ufeff/, '');
  // JX20-230: flow-YAML/JSON {stagingPercentage: 0} на верхнем уровне
  // (глубина скобок 1) — тот же стоп, не «процент не задан = всем».
  if (text.trimStart().startsWith('{')) {
    let depth = 0;
    let flowPct = null;
    let flowSeen = false;
    let flowInvalid = false;
    const flowRe =
      // П26DQ-SS01: тег/якорь перед ключом в flow — тот же ключ.
      /[{,]\s*(?:(?:!!?[^\s{\[\],]+|&[^\s{\[\],]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:\s*(['"]?)([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\1\s*(?=[,}])/g;
    let fm = flowRe.exec(text);
    while (fm) {
      depth = 0;
      for (let i = 0; i < fm.index; i++) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') depth -= 1;
      }
      if (depth === 0) {
        flowSeen = true;
        const v = Number(fm[2]);
        if (Number.isFinite(v) && v >= 0 && v <= 100) flowPct = v;
        else flowInvalid = true;
      }
      fm = flowRe.exec(text);
    }
    if (flowSeen) return flowInvalid && flowPct == null ? 0 : flowPct;
    if (
      /[{,]\s*(?:(?:!!?[^\s{\[\],]+|&[^\s{\[\],]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:/.test(
        text,
      ) &&
      text.trim().startsWith('{')
    )
      return 0; // ключ в flow есть, значение не число — fail closed
  }
  // CI15/CI16 + AM07: top-level ключ может иметь отступ в начале
  // документа (валидный YAML), но вложенный под родителем
  // ('foo:\n  stagingPercentage: 0') — не стоп. Ключ в кавычках,
  // значение .5 / +10 — валидные YAML-числа.
  let pct = null;
  let seen = false;
  let poisoned = false;
  let invalidPresent = false; // FW03-230: ключ есть, значение не число
  const parents = []; // отступы родительских ключей с пустым значением
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^[ \t]*/)[0].length;
    while (parents.length && parents[parents.length - 1] >= indent) parents.pop();
    const m = line.match(
      // EK02-230: пробел перед ':' и float-формы 0. / 0e0 — валидный YAML.
      /^[ \t]*(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:\s*['"]?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)['"]?\s*(?:#.*)?$/, // П26DQ-SS01
    );
    // FW03-230: 'stagingPercentage: abc'/'0%' — ключ задан, но значение
    // битое: раньше null = «не задан» = rollout всем (fail-open).
    // Fail closed: 0, пока канал не починят.
    if (
      parents.length === 0 &&
      /^[ \t]*(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:/.test(line) &&
      !m
    ) {
      // П26DQ-SS01
      invalidPresent = true;
      continue;
    }
    if (m && parents.length === 0) {
      const v = Number(m[1]);
      const valid = Number.isFinite(v) && v >= 0 && v <= 100;
      // AE3c/AM06: первое вхождение битое (150) — поле отравлено,
      // дубль его не лечит (null); битый дубль после валидного стоп
      // не отменяет, побеждает последний валидный.
      if (!seen && !valid) poisoned = true;
      seen = true;
      if (valid && !poisoned) pct = v;
      continue;
    }
    if (/^[ \t]*[^\s:#][^:]*:\s*(?:#.*)?$/.test(line)) parents.push(indent);
  }
  return invalidPresent ? 0 : poisoned ? null : pct;
}

// ---------- п.28: kill-switch флаги ----------
// flags.json в канале: { "version": 1, "flags": { "name": true | { "enabled": bool, "rollout": 0..100 } } }.
// Сырая фича по умолчанию ВЫКЛЮЧЕНА, включённая может быть убита флагом без релиза; офлайн/битый JSON — кэш, нет кэша — defaults.
// ПА 2.2.8: реестр и правило удаления — automation.js FEATURE_FLAG_REGISTRY; defaults обязаны совпадать с реестром (сверяет тест).
// widgetShape (2.2.9): setShape — экспериментальный API, только по флагу из канала.
const FLAG_DEFAULTS = {
  deltaUpdate: true,
  crashDumpUpload: false,
  popupModel3d: true,
  aiAdvice: true,
  widgetShape: false,
};
const FLAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

const FLAG_SCHEMA_VERSION = 1;

// 2.2.9 (ПСТАБ): автор flags.json мог написать строковые формы
// ('false', {enabled: 'false'}). Раньше такая запись молча отбрасывалась
// и kill-switch НЕ убивал фичу (default true). Теперь строковые/числовые
// формы понимаются, а всё непонятное — fail closed: фича выключена,
// а не включена по умолчанию.
function coerceFlagEnabled(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['true', 'yes', 'on', '1'].includes(t)) return true;
    if (['false', 'no', 'off', '0'].includes(t)) return false;
  }
  return null;
}

// Rollout: null/undefined = «без процента». Всё остальное обязано быть
// числом 0..100 (числовая строка допустима): битый rollout (101, 'abc')
// раньше превращался в null и включал фичу ВСЕМ — теперь это kill.
function coerceFlagRollout(v) {
  if (v == null) return { ok: true, rollout: null };
  if (typeof v !== 'number' && typeof v !== 'string') return { ok: false, rollout: null };
  if (typeof v === 'string' && v.trim() === '') return { ok: false, rollout: null };
  // DE09: '0x10'/'1e2' — битые данные (kill), а не 16/100 через Number().
  if (typeof v === 'string' && !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v.trim())) {
    return { ok: false, rollout: null };
  }
  const r = Number(v);
  return Number.isFinite(r) && r >= 0 && r <= 100
    ? { ok: true, rollout: r }
    : { ok: false, rollout: null };
}

function parseFeatureFlags(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  // 2.2.9 (ПСТАБ): будущая/чужая схема флагов не применяется молча:
  // её семантика неизвестна, честный фолбэк — кэш/defaults вызывающего.
  // AM21: version [1]/true — не схема v1 (Number() их пропускал).
  const version = safeGetStab(obj, 'version');
  if (
    version != null &&
    version !== FLAG_SCHEMA_VERSION &&
    version !== String(FLAG_SCHEMA_VERSION)
  ) {
    return null;
  }
  const flagsRaw = safeGetStab(obj, 'flags');
  const src =
    flagsRaw && typeof flagsRaw === 'object' && !Array.isArray(flagsRaw) ? flagsRaw : null;
  if (!src) return null;
  const flags = {};
  let flagNames;
  try {
    flagNames = Object.keys(src);
  } catch {
    return null;
  }
  // JX22-230: кап 1000 флагов; известные defaults — первыми, чтобы
  // kill-switch не потерялся за 50000 чужих имён.
  const flagNameSet = new Set(flagNames);
  const orderedNames = Object.keys(FLAG_DEFAULTS).filter((n) => flagNameSet.has(n));
  for (const n of flagNames) {
    if (orderedNames.length >= 1000) break;
    if (!Object.hasOwn(FLAG_DEFAULTS, n)) orderedNames.push(n);
  }
  let keptFlags = 0;
  for (const name of orderedNames) {
    if (keptFlags >= 1000) break;
    if (!FLAG_NAME_RE.test(name)) continue;
    const v = safeGetStab(src, name);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const enabled = coerceFlagEnabled(safeGetStab(v, 'enabled'));
      const rollout = coerceFlagRollout(safeGetStab(v, 'rollout'));
      flags[name] =
        enabled === true && rollout.ok
          ? { enabled: true, rollout: rollout.rollout }
          : { enabled: false, rollout: null };
    } else {
      flags[name] = { enabled: coerceFlagEnabled(v) === true, rollout: null };
    }
    keptFlags += 1;
  }
  return { version: FLAG_SCHEMA_VERSION, flags };
}

function evaluateFlag(parsed, name, installSeed, defaults) {
  // HI28-230: бросающие геттеры parsed.flags/defaults/flag — fallback
  // или fail closed, не throw из чистой функции.
  const defs = defaults || FLAG_DEFAULTS;
  const fallback = safeGetStab(defs, name) === true;
  // JX30-230: чужая версия схемы в обход parse — как parse: не
  // применяется, действует default, а не kill из непонятной схемы.
  const version = safeGetStab(parsed, 'version');
  if (version != null && version !== FLAG_SCHEMA_VERSION && version !== String(FLAG_SCHEMA_VERSION))
    return fallback;
  const flags = safeGetStab(parsed, 'flags');
  let has = false;
  try {
    has = !!flags && typeof flags === 'object' && Object.hasOwn(flags, name);
  } catch {
    has = false;
  }
  if (!has) return fallback;
  // Та же fail-closed логика и для ручной сборки parsed в обход парсера.
  const f = safeGetStab(flags, name);
  if (!f || typeof f !== 'object' || coerceFlagEnabled(safeGetStab(f, 'enabled')) !== true)
    return false;
  const rollout = coerceFlagRollout(safeGetStab(f, 'rollout'));
  if (!rollout.ok) return false;
  if (rollout.rollout == null) return true;
  return isInRollout(installSeed, rollout.rollout);
}

// ---------- п.24: единый формат лога main+renderer ----------
// Одна строка: ISO [LEVEL] [scope] текст. Уровни нормализуются,
// управляющие символы и переводы строк из renderer не ломают формат
// (одна запись = одна строка), длина ограничена.
const LOG_LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL', 'REJECTION'];
const LOG_LINE_MAX = 4000;

function normalizeLogLevel(level) {
  // JO17-230: ' warn ' из синка — тот же WARN, не деградация в INFO.
  const l = safeStringStab(level || 'INFO', 'INFO')
    .trim()
    .toUpperCase();
  return LOG_LEVELS.includes(l) ? l : 'INFO';
}

function sanitizeLogText(text, maxLen) {
  const max =
    typeof maxLen === 'number' && Number.isFinite(maxLen) && maxLen >= 0
      ? Math.floor(maxLen)
      : LOG_LINE_MAX;
  if (max === 0) return ''; // DE23: явный 0 — не дефолтные 4000
  // JO16-230 + DH1859D16-ZGZ01: скан идёт, пока не набран бюджет
  // чистого текста: флуд невидимок не съедает настоящий текст ошибки.
  // Общий предел скана разумный (невидимый вход не вешает логгер),
  // цикл останавливается, как только чистый текст превысил max.
  const rawFull = safeStringStab(text == null ? '' : text);
  const scanCapZGZ = Math.min(1048576, Math.max(16384, max * 64));
  let scannedZGZ = 0;
  let truncatedZGZ = false;
  let clean = '';
  for (const ch of rawFull) {
    if (clean.length > max || scannedZGZ >= scanCapZGZ) {
      truncatedZGZ = true;
      break;
    }
    scannedZGZ += ch.length;
    const code = ch.codePointAt(0);
    // 2.2.9 (ПСТАБ): одна запись = одна строка по-настоящему: \n/\r/\t
    // тоже пробел (раньше текст мог подделать следующую строку лога).
    // Bidi-управление (U+202A–202E, U+2066–2069, метки направления)
    // вырезается: оно переворачивает видимый текст лога/метаданных.
    if (
      code < 32 ||
      (code >= 127 && code <= 159) ||
      code === 0x061c ||
      // AM24: невидимки ZWSP/BOM/soft-hyphen/word-joiner не проходят.
      code === 0x00ad ||
      code === 0x200b ||
      code === 0xfeff ||
      (code >= 0x2060 && code <= 0x2064) ||
      code === 0x200e ||
      code === 0x200f ||
      // FW04-230: весь Cf (кроме ZWJ/ZWNJ 200C/200D — они соединяют
      // видимый текст), U+2065 и монгольские разделители 180B–180D.
      code === 0x2065 ||
      (code >= 0x180b && code <= 0x180d) ||
      (code !== 0x200c && code !== 0x200d && /\p{Cf}/u.test(ch)) ||
      // EK04-230: U+2028/U+2029 — тоже перевод строки для читателей лога.
      code === 0x2028 ||
      code === 0x2029 ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      clean +=
        code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029 ? ' ' : '';
    } else {
      clean += ch;
    }
  }
  if (clean.length <= max && !truncatedZGZ) return clean;
  if (clean.length <= max) {
    // DH1859D16-ZGZ01: предел скана исчерпан невидимками — одно
    // многоточие при реальной обрезке, не строка из многоточий.
    let cutZGZ = Math.max(0, max - 1);
    const lastZGZ = clean.charCodeAt(cutZGZ - 1);
    if (lastZGZ >= 0xd800 && lastZGZ <= 0xdbff) cutZGZ -= 1;
    return clean.slice(0, cutZGZ) + '…';
  }
  // FW04-230: многоточие входит в кап, а не сверх него (4001 > 4000).
  let cut = Math.max(0, max - 1);
  const lastCode = clean.charCodeAt(cut - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) cut -= 1; // не режем суррогатную пару
  return clean.slice(0, cut) + '…';
}

function formatLogLine(level, scope, text, date) {
  // ПСЕТЬ230: Invalid Date не бросает RangeError в логгере.
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  // FW05-230: скобки в scope подделывали [LEVEL] следующей записи.
  const sc = sanitizeLogText(scope || 'app', 32)
    .replace(/[[\]]/g, '-')
    .replace(/\s+/g, '-');
  return (
    d.toISOString() + ' [' + normalizeLogLevel(level) + '] [' + sc + '] ' + sanitizeLogText(text)
  );
}

module.exports = Object.freeze({
  validNow,
  safeGetStab,
  safeStringStab,
  rolloutUuidForInstall,
  rolloutBucketPercent,
  isInRollout,
  parseStagingPercentage,
  // FD12: наружу копия — мутация экспортированного объекта не меняет
  // внутренние defaults, по которым работает evaluateFlag.
  FLAG_DEFAULTS: Object.freeze(Object.assign({}, FLAG_DEFAULTS)),
  parseFeatureFlags,
  evaluateFlag,
  LOG_LEVELS: Object.freeze(LOG_LEVELS.slice()),
  normalizeLogLevel,
  sanitizeLogText,
  formatLogLine,
});
