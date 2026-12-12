// stability.js — чистая логика стабильности Blitz Stats 2.2.8 (раздел А2,
// п.18/19/22/24/28/31/37/41). Без Electron: время, id и данные приходят
// аргументами, всё тестируется обычным node (tools/stability.test.cjs).
// Секреты сюда не попадают: модуль работает с хэшами, флагами и метаданными.
const crypto = require('node:crypto');
// ---------- п.18/19: краш-лестница рендерера/GPU ----------
// Маркер renderer-crash-loop.json в userData: { crashes: [ms...],
// hwDisablePending: bool, hwDisableUsedAt: ms|null }.
// Лестница: 1-2 краша за окно — обычная перезагрузка окна; >=3 за 10 мин —
// следующий запуск ОДИН раз без аппаратного ускорения (белая полоса/GPU);
// если и без ускорения краши продолжаются — ускорение остаётся выключенным
// до чистого запуска без крашей (hwDisablePending выставляется заново).
const CRASH_WINDOW_MS = 10 * 60 * 1000;
const CRASH_LOOP_THRESHOLD = 3;
const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_BACKOFF_MS = [1000, 3000, 8000];
// 2.2.9 (ПСТАБ): NaN/Infinity/строка вместо времени — не время. Раньше
// NaN проходил typeof-проверку и стирал историю крашей фильтром окна.
function validNow(nowMs) {
  return typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
}
function normalizeCrashMarker(raw) {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  // AM22: одна и та же миллисекунда — одно сообщение о краше, не три.
  const crashes = [
    ...new Set(
      (Array.isArray(m.crashes) ? m.crashes : []).filter(
        (t) => typeof t === 'number' && Number.isFinite(t) && t > 0,
      ),
    ),
  ]
    .sort((a, b) => a - b)
    .slice(-20);
  return {
    crashes,
    hwDisablePending: m.hwDisablePending === true,
    hwDisableUsedAt:
      typeof m.hwDisableUsedAt === 'number' &&
      Number.isFinite(m.hwDisableUsedAt) &&
      m.hwDisableUsedAt > 0
        ? m.hwDisableUsedAt
        : null,
    // Находка #115 (12 Dec 2026): постоянный безопасный режим графики +
    // boot-маркер. gpuSafeMode переживает перезапуски, пока пользователь
    // сам не выключит его в настройках.
    gpuSafeMode: m.gpuSafeMode === true,
    // 2.2.9 (ПСТАБ): авто-режим обязан сам попробовать вернуть ускорение
    // после стабильных запусков, ручной выбор пользователя — нет.
    // Legacy-маркер без флага при включённом режиме считаем авто: иначе
    // старые установки навсегда останутся в программном рендере. Ручное
    // включение идёт через readCrashMarker (нормализация при выключенном
    // режиме даёт auto=false) и потому переживает стабильные запуски.
    gpuSafeModeAuto:
      m.gpuSafeMode === true && (typeof m.gpuSafeModeAuto === 'boolean' ? m.gpuSafeModeAuto : true),
    stableSafeBoots:
      typeof m.stableSafeBoots === 'number' &&
      Number.isFinite(m.stableSafeBoots) &&
      m.stableSafeBoots > 0
        ? Math.floor(m.stableSafeBoots)
        : 0,
    // AM09: отрицательный/нулевой lastBootAt — не время прошлого бута.
    lastBootAt:
      typeof m.lastBootAt === 'number' && Number.isFinite(m.lastBootAt) && m.lastBootAt > 0
        ? m.lastBootAt
        : null,
    // 2.2.9 (ПСТАБ): отсутствие cleanExit при известном lastBootAt — это
    // «неизвестно», а не «чисто»: раньше битый/старый маркер маскировал
    // нестабильный запуск и лестница не срабатывала.
    cleanExit: m.cleanExit === true,
    stableBoot: m.stableBoot === true,
    unstableBoots:
      typeof m.unstableBoots === 'number' && Number.isFinite(m.unstableBoots) && m.unstableBoots > 0
        ? Math.floor(m.unstableBoots)
        : 0,
  };
}
// Старт приложения: нужно ли в ЭТОМ запуске отключить ускорение.
// Одноразовость: pending потребляется здесь же (usedAt), следующий
// запуск снова с ускорением, пока новые краши не выставят pending опять.
function consumeHwDisable(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  if (!marker.hwDisablePending) return { disable: false, marker };
  // AM23: pending без свежего краша в окне протух (давний/битый маркер) —
  // ускорение не отключаем по археологии.
  const fresh = marker.crashes.some((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  if (!fresh) {
    marker.hwDisablePending = false;
    return { disable: false, marker };
  }
  marker.hwDisablePending = false;
  marker.hwDisableUsedAt = now;
  return { disable: true, marker };
}
// Записать краш. Возвращает { marker, recentCount, loop } — loop=true,
// когда порог достигнут и следующий запуск пойдёт без ускорения.
function recordCrash(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  // AM22: повторное сообщение той же миллисекунды не второй краш.
  if (!marker.crashes.includes(now)) marker.crashes.push(now);
  // Краши из будущего (часы уехали назад) не держим: они вечно попадали
  // бы в окно и навсегда включали безопасный режим.
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS).slice(-20);
  const loop = marker.crashes.length >= CRASH_LOOP_THRESHOLD;
  if (loop) marker.hwDisablePending = true;
  return { marker, recentCount: marker.crashes.length, loop };
}
const BOOT_STABLE_MS = 2 * 60 * 1000;
const BOOT_LOOP_THRESHOLD = 3;
// Старт приложения (находка #115): предыдущий запуск не завершился
// чисто и не прожил 2 мин стабильно — нестабильный бут. Три подряд —
// приложение САМО переходит в программный рендер (gpuSafeMode), а не
// показывает белое окно вечно. Возвращает маркер для записи: текущий
// бут помечен cleanExit=false/stableBoot=false до отметок ниже.
const SAFE_MODE_RETRY_STABLE_BOOTS = 3;
function bootDecision(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  const prevKnown = marker.lastBootAt != null && marker.lastBootAt <= now;
  const prevUnstable = prevKnown && !marker.cleanExit && !marker.stableBoot;
  marker.unstableBoots = prevUnstable ? marker.unstableBoots + 1 : 0;
  // 2.2.9 (ПСТАБ): авто-безопасный режим не вечен. Предыдущий запуск
  // прожил стабильно (stableBoot) — считаем; после нескольких таких
  // этот запуск пробует аппаратное ускорение снова. Если снова упадёт,
  // лестница включит режим обратно. Ручной режим не трогаем.
  let safeModeRetried = false;
  // AM09: stableSafeBoots >= порога в маркере невозможен при живой лестнице
  // (она бы уже попробовала HW и сбросила счётчик) — битый счётчик в ноль,
  // а не мгновенный retry по 999.
  if (marker.stableSafeBoots >= SAFE_MODE_RETRY_STABLE_BOOTS) marker.stableSafeBoots = 0;
  if (marker.gpuSafeMode && marker.gpuSafeModeAuto) {
    if (prevKnown && marker.stableBoot && !prevUnstable) {
      marker.stableSafeBoots += 1;
      if (marker.stableSafeBoots >= SAFE_MODE_RETRY_STABLE_BOOTS) {
        marker.gpuSafeMode = false;
        marker.gpuSafeModeAuto = false;
        marker.stableSafeBoots = 0;
        safeModeRetried = true;
      }
    } else if (prevUnstable) {
      marker.stableSafeBoots = 0;
    }
  } else {
    marker.stableSafeBoots = 0;
  }
  let autoSafeMode = false;
  if (marker.unstableBoots >= BOOT_LOOP_THRESHOLD && !marker.gpuSafeMode) {
    marker.gpuSafeMode = true;
    marker.gpuSafeModeAuto = true;
    marker.stableSafeBoots = 0;
    autoSafeMode = true;
  }
  marker.lastBootAt = now;
  marker.cleanExit = false;
  marker.stableBoot = false;
  return {
    marker,
    unstableBoots: marker.unstableBoots,
    autoSafeMode,
    safeModeRetried,
    disableHw: marker.gpuSafeMode,
  };
}
// Прожили 2 мин без краша — бут стабилен, счётчик нестабильных сброшен.
function markStableBoot(rawMarker) {
  const marker = normalizeCrashMarker(rawMarker);
  marker.stableBoot = true;
  marker.unstableBoots = 0;
  return marker;
}

function markCleanExit(rawMarker) {
  const marker = normalizeCrashMarker(rawMarker);
  marker.cleanExit = true;
  marker.unstableBoots = 0;
  return marker;
}

// Диалог «перезапустить без ускорения»: 2+ GPU-краша за 5 мин или
// 2 краша главного окна подряд (recentCount считает вызывающий).
function gpuDialogDecision(recentCount, alreadySafeMode) {
  if (alreadySafeMode) return { dialog: false, reason: 'already-safe' };
  return recentCount >= 2
    ? { dialog: true, reason: 'gpu-crash-loop' }
    : { dialog: false, reason: null };
}

// Чистый запуск без крашей дольше окна — счётчик сбрасывается, чтобы
// давняя серия не отключала ускорение вечно.
function pruneCrashMarker(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  return marker;
}

// Решение восстановления окна по причине render-process-gone.
// attempts — сколько автоперезагрузок уже было за окно; сверх лимита —
// честный диалог, а не бесконечный цикл перезагрузок.
function recoveryDecision(reason, attempts) {
  // 2.2.9 (ПСТАБ): варианты регистра/разделителей от Electron и обёрток
  // ('Crashed', 'cleanExit', 'abnormal_exit') — та же причина, а не
  // неизвестная: раньше 'Crashed' уходил в диалог вместо перезагрузки.
  const r = String(reason || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
  const n =
    typeof attempts === 'number' && Number.isFinite(attempts) && attempts > 0
      ? Math.floor(attempts)
      : 0;
  if (r === 'clean-exit' || r === 'killed') return { action: 'ignore', delayMs: 0 };
  if (
    r === 'crashed' ||
    r === 'oom' ||
    r === 'abnormal-exit' ||
    r === 'launch-failed' ||
    r === 'integrity-failure'
  ) {
    if (n >= RECOVERY_MAX_ATTEMPTS) return { action: 'dialog', delayMs: 0 };
    return {
      action: 'reload',
      delayMs: RECOVERY_BACKOFF_MS[Math.min(n, RECOVERY_BACKOFF_MS.length - 1)],
    };
  }
  return { action: 'dialog', delayMs: 0 };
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
    .update('blitz-rollout:' + String(installSeed || ''))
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
      return !/^[+-]?[\d.]/.test(t);
    }
  }
  const pct = Number(stagingPercentage);
  if (Number.isNaN(pct)) return false;
  if (!Number.isFinite(pct)) return pct > 0;
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  return rolloutBucketPercent(installSeed) < pct;
}

function parseStagingPercentage(ymlText) {
  // 2.2.9 (ПСТАБ): стоп rollout обязан переживать YAML-комментарий и
  // кавычки ('stagingPercentage: 0 # stop', '"0"'): раньше строка не
  // матчилась, процент считался незаданным и обновление уходило всем.
  // ПСЕТЬ230: дублирующийся ключ — последний побеждает (семантика YAML),
  // а не первый (0 перед 100 не останавливает rollout молча).
  // AM07: BOM и отступ — валидный YAML, стоп обязан читаться.
  const text = String(ymlText || '').replace(/^\ufeff/, '');
  const all = [
    ...text.matchAll(/^[ \t]*stagingPercentage:\s*['"]?(-?\d+(?:\.\d+)?)['"]?\s*(?:#.*)?$/gm),
  ];
  // AM06: битый дубль (101) не касует прежний валидный стоп; побеждает
  // последний валидный процент, ни одного валидного — null.
  let pct = null;
  for (const m of all) {
    const v = Number(m[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 100) pct = v;
  }
  return pct;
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
  if (
    obj.version != null &&
    obj.version !== FLAG_SCHEMA_VERSION &&
    obj.version !== String(FLAG_SCHEMA_VERSION)
  ) {
    return null;
  }
  const src =
    obj.flags && typeof obj.flags === 'object' && !Array.isArray(obj.flags) ? obj.flags : null;
  if (!src) return null;
  const flags = {};
  for (const name of Object.keys(src)) {
    if (!FLAG_NAME_RE.test(name)) continue;
    const v = src[name];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const enabled = coerceFlagEnabled(v.enabled);
      const rollout = coerceFlagRollout(v.rollout);
      flags[name] =
        enabled === true && rollout.ok
          ? { enabled: true, rollout: rollout.rollout }
          : { enabled: false, rollout: null };
    } else {
      flags[name] = { enabled: coerceFlagEnabled(v) === true, rollout: null };
    }
  }
  return { version: FLAG_SCHEMA_VERSION, flags };
}

function evaluateFlag(parsed, name, installSeed, defaults) {
  const defs = defaults || FLAG_DEFAULTS;
  const fallback = defs[name] === true;
  if (!parsed?.flags || !Object.hasOwn(parsed.flags, name)) {
    return fallback;
  }
  // Та же fail-closed логика и для ручной сборки parsed в обход парсера.
  const f = parsed.flags[name];
  if (!f || typeof f !== 'object' || coerceFlagEnabled(f.enabled) !== true) return false;
  const rollout = coerceFlagRollout(f.rollout);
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
  const l = String(level || 'INFO').toUpperCase();
  return LOG_LEVELS.includes(l) ? l : 'INFO';
}

function sanitizeLogText(text, maxLen) {
  const max =
    typeof maxLen === 'number' && Number.isFinite(maxLen) && maxLen > 0
      ? Math.floor(maxLen)
      : LOG_LINE_MAX;
  const raw = String(text == null ? '' : text);
  let clean = '';
  for (const ch of raw) {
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
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      clean += code < 32 || (code >= 127 && code <= 159) ? ' ' : '';
    } else {
      clean += ch;
    }
  }
  if (clean.length <= max) return clean;
  let cut = max;
  const lastCode = clean.charCodeAt(cut - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) cut -= 1; // не режем суррогатную пару
  return clean.slice(0, cut) + '…';
}

function formatLogLine(level, scope, text, date) {
  // ПСЕТЬ230: Invalid Date не бросает RangeError в логгере.
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const sc = sanitizeLogText(scope || 'app', 32).replace(/\s+/g, '-');
  return (
    d.toISOString() + ' [' + normalizeLogLevel(level) + '] [' + sc + '] ' + sanitizeLogText(text)
  );
}

// ---------- п.37: checksum снапшотов/store ----------
// Канонический JSON (ключи сортируются рекурсивно) + SHA-256. Проверка
// отличает «нет checksum» (старый файл, legacy) от «checksum не сошлась»
// (порча) — вызывающий решает: legacy принимать, порчу — из .bak.
function stableStringify(value) {
  // 2.2.9 (ПСТАБ): не-JSON значения кодируются голыми токенами, которых
  // JSON-значение дать не может: [undefined] != [], NaN != null,
  // Infinity/-0/bigint различимы. Для обычных JSON-данных кодировка
  // байт-в-байт прежняя — checksum существующих store не ломается.
  const encode = (v, ancestors) => {
    if (v === undefined) return 'undefined';
    if (typeof v === 'number') {
      if (Number.isNaN(v)) return 'NaN';
      if (v === Infinity) return 'Infinity';
      if (v === -Infinity) return '-Infinity';
      if (Object.is(v, -0)) return '-0';
      return JSON.stringify(v);
    }
    if (typeof v === 'bigint') return String(v) + 'n';
    if (typeof v === 'function') return 'function';
    if (typeof v === 'symbol') return 'symbol';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (v instanceof Date) return 'Date(' + v.getTime() + ')';
    // AM19: RegExp не равен {}.
    if (v instanceof RegExp) return 'RegExp(' + v.source + '/' + v.flags + ')';
    if (ancestors.has(v)) return 'Circular';
    // ПСЕТЬ230: Map/Set не равны {} — кодируем содержимое с типом.
    if (v instanceof Map) {
      ancestors.add(v);
      try {
        const parts = [...v.entries()]
          .map(([k, val]) => encode(k, ancestors) + '=>' + encode(val, ancestors))
          .sort();
        return 'Map{' + parts.join(',') + '}';
      } finally {
        ancestors.delete(v);
      }
    }
    if (v instanceof Set) {
      ancestors.add(v);
      try {
        const parts = [...v.values()].map((val) => encode(val, ancestors)).sort();
        return 'Set{' + parts.join(',') + '}';
      } finally {
        ancestors.delete(v);
      }
    }
    ancestors.add(v);
    try {
      if (Array.isArray(v)) {
        const parts = [];
        for (let i = 0; i < v.length; i += 1) {
          parts.push(i in v ? encode(v[i], ancestors) : 'hole');
        }
        return '[' + parts.join(',') + ']';
      }
      const keys = Object.keys(v).sort();
      const parts = [];
      for (const k of keys) {
        parts.push(JSON.stringify(k) + ':' + encode(v[k], ancestors));
      }
      return '{' + parts.join(',') + '}';
    } finally {
      ancestors.delete(v);
    }
  };
  return encode(value, new Set());
}

function checksumOf(value) {
  return crypto.createHash('sha256').update(stableStringify(value), 'utf8').digest('hex');
}

// Возвращает копию объекта с _checksum (исходный не трогает).
// ПСКАЛ2-230: checksum v2 — SHA-256 от компактного JSON в порядке
// ключей записи (порядок ключей JSON.parse сохраняет, _checksum
// пишется последним и при проверке удаляется — строка воспроизводится
// байт-в-байт). Рекурсивная сортировка ключей stableStringify по
// всему store на каждое сохранение стоила ~секунду при большом store;
// v2 использует нативный JSON.stringify. Старые файлы (checksum без
// префикса v2:) проверяются прежним путём — verifyChecksum ниже.
function checksumV2(copy) {
  // ПРЕЗ-230: без replacer-функции. Replacer вызывался на каждый узел
  // store и отключал быстрый путь JSON.stringify (U02: сериализация
  // сохранения). Различение «weird» значений (NaN/-0/Date/Map/
  // undefined) для checksum ФАЙЛА не нужно и вредно: на диск они всё
  // равно пишутся трансформированными (NaN->null, Date->ISO), а
  // verifyChecksum работает по распарсенному файлу — checksum обязана
  // считаться от той же JSON-формы, что ляжет на диск, иначе целый
  // файл выглядел бы битым. Для обычных JSON-данных строка байт-в-байт
  // та же, что с replacer: существующие v2-файлы проверяются как раньше.
  // Цикл/BigInt: JSON.stringify бросает — канонический stableStringify.
  let json = null;
  try {
    json = JSON.stringify(copy);
  } catch {
    json = null;
  }
  const text = json == null ? stableStringify(copy) : json;
  return 'v2:' + crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}
function withChecksum(obj) {
  const copy = Object.assign({}, obj);
  delete copy._checksum;
  copy._checksum = checksumV2(copy);
  return copy;
}

// ПРЕЗ-230: сериализация с checksum ОДНИМ проходом JSON.stringify.
// Раньше main делал stringify внутри withChecksum + второй stringify
// результата — двойная цена на каждое сохранение store. Здесь хэш
// считается от компактного JSON без _checksum, а сам _checksum
// вставляется последним ключом: verifyChecksum после JSON.parse
// удаляет его и воспроизводит исходную строку байт-в-байт.
function serializeWithChecksum(obj) {
  const copy = Object.assign({}, obj);
  delete copy._checksum;
  let json = null;
  try {
    json = JSON.stringify(copy);
  } catch {
    json = null;
  }
  if (json == null || json[0] !== '{') return JSON.stringify(withChecksum(obj));
  const checksum = 'v2:' + crypto.createHash('sha256').update(json, 'utf8').digest('hex');
  return json === '{}'
    ? '{"_checksum":"' + checksum + '"}'
    : json.slice(0, -1) + ',"_checksum":"' + checksum + '"}';
}

function verifyChecksum(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return { ok: false, reason: 'not-object' };
  if (typeof obj._checksum !== 'string' || !obj._checksum) return { ok: false, reason: 'legacy' };
  const copy = Object.assign({}, obj);
  const expected = copy._checksum;
  delete copy._checksum;
  let actual = null;
  try {
    actual = expected.startsWith('v2:') ? checksumV2(copy) : checksumOf(copy);
  } catch {
    actual = null; // циклический/битый объект — mismatch, а не падение
  }
  return actual === expected ? { ok: true, reason: null } : { ok: false, reason: 'mismatch' };
}

// ---------- п.31: краш-дампы ----------
// Отправка только при включённых отчётах И включённом флаге (сырая фича
// выключена по умолчанию). Метаданные — без ника, ключей и путей.
const CRASH_DUMP_MAX_BYTES = 5 * 1024 * 1024;

function crashUploadDecision(opts) {
  const o = opts || {};
  // 2.2.9 (ПСТАБ): согласие — только строго true. Строка 'false'
  // truthy и раньше разрешала загрузку краш-дампа без согласия.
  if (o.reportingEnabled !== true) return { upload: false, reason: 'reporting-off' };
  if (o.flagEnabled !== true) return { upload: false, reason: 'flag-off' };
  if (typeof o.endpoint !== 'string' || !o.endpoint) {
    return { upload: false, reason: 'no-endpoint' };
  }
  if (typeof o.size !== 'number' || !Number.isFinite(o.size) || o.size <= 0) {
    return { upload: false, reason: 'empty' };
  }
  if (o.size > CRASH_DUMP_MAX_BYTES) return { upload: false, reason: 'too-large' };
  // ПСЕТЬ230: краш-дампы — только по https.
  if (!o.endpoint.startsWith('https://')) {
    return { upload: false, reason: 'endpoint-not-https' };
  }
  return { upload: true, reason: null };
}

// Метаданные уходят на сервер: только короткий токен без путей, переводов
// строк и bidi (версия вида '2.2.8\nC:\\Users\\name' не пройдёт).
function crashMetaToken(v) {
  const first = sanitizeLogText(v == null ? '' : v, 64).split(/[\s\\/]+/)[0] || '';
  return first.replace(/[^A-Za-z0-9._+-]/g, '').slice(0, 32);
}

function crashReportMeta(opts) {
  const o = opts || {};
  return {
    kind: 'crash-dump',
    version: crashMetaToken(o.version),
    platform: crashMetaToken(o.platform),
    arch: crashMetaToken(o.arch),
    // ПСЕКР230: reason без путей (C:\Users\<имя>) и секретов.
    reason: sanitizeLogText(
      String(o.reason || '')
        // AM11: путь с пробелами (C:\Users\John Doe\x) режется целиком
        // до конца строки, секрет после двоеточия — как после '='.
        .replace(/[A-Za-z]:\\.*$/g, '<path>')
        .replace(/\\\\[^\s\\]+\\.*$/g, '<path>')
        .replace(/\/(?:home|Users)\/[^\s]*/g, '<path>')
        .replace(/\b(token|key|password|secret|auth|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=<redacted>')
        .replace(/\bbearer\s+\S+/gi, 'bearer <redacted>')
        .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<redacted>'),
      64,
    ),
    size:
      typeof o.size === 'number' && Number.isFinite(o.size) && o.size > 0 ? Math.floor(o.size) : 0,
  };
}

// ---------- п.41: HiDPI размеры окна ----------
// CSS-px контента × масштаб = DIP окна: ceil (round вниз обрезал пиксель
// при дробном масштабе), кламп в workArea с запасом на квантование
// физических пикселей при scaleFactor>1.
function dipWindowSize(contentW, contentH, scale, workArea) {
  // 2.2.9 (ПСТАБ): Infinity/NaN в масштабе или контенте не должны давать
  // бесконечное окно; крошечная workArea не должна сжимать окно ниже
  // пригодного минимума (раньше 20px workArea давала окно 12px).
  const sc =
    typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? Math.min(scale, 4) : 1;
  const cw =
    typeof contentW === 'number' && Number.isFinite(contentW) && contentW > 0 ? contentW : 0;
  const ch =
    typeof contentH === 'number' && Number.isFinite(contentH) && contentH > 0 ? contentH : 0;
  let w = Math.max(160, Math.ceil(cw * sc));
  let h = Math.max(28, Math.ceil(ch * sc));
  if (workArea && Number.isFinite(workArea.width) && workArea.width > 0) {
    w = Math.min(w, Math.max(100, Math.floor(workArea.width) - 8));
  }
  if (workArea && Number.isFinite(workArea.height) && workArea.height > 0) {
    h = Math.min(h, Math.max(28, Math.floor(workArea.height) - 8));
  }
  // AM18: без workArea окно тоже имеет потолок (16384 — предел текстуры).
  return { width: Math.min(w, 16384), height: Math.min(h, 16384) };
}

module.exports = {
  CRASH_WINDOW_MS,
  CRASH_LOOP_THRESHOLD,
  RECOVERY_MAX_ATTEMPTS,
  normalizeCrashMarker,
  consumeHwDisable,
  recordCrash,
  pruneCrashMarker,
  recoveryDecision,
  BOOT_STABLE_MS,
  BOOT_LOOP_THRESHOLD,
  SAFE_MODE_RETRY_STABLE_BOOTS,
  bootDecision,
  markStableBoot,
  markCleanExit,
  gpuDialogDecision,
  rolloutUuidForInstall,
  rolloutBucketPercent,
  isInRollout,
  parseStagingPercentage,
  FLAG_DEFAULTS,
  parseFeatureFlags,
  evaluateFlag,
  LOG_LEVELS,
  normalizeLogLevel,
  sanitizeLogText,
  formatLogLine,
  stableStringify,
  checksumOf,
  withChecksum,
  serializeWithChecksum,
  verifyChecksum,
  CRASH_DUMP_MAX_BYTES,
  crashUploadDecision,
  crashReportMeta,
  dipWindowSize,
};
