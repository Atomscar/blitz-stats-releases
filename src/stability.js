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

function normalizeCrashMarker(raw) {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const crashes = (Array.isArray(m.crashes) ? m.crashes : [])
    .filter((t) => typeof t === 'number' && Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b)
    .slice(-20);
  return {
    crashes,
    hwDisablePending: m.hwDisablePending === true,
    hwDisableUsedAt:
      typeof m.hwDisableUsedAt === 'number' && Number.isFinite(m.hwDisableUsedAt)
        ? m.hwDisableUsedAt
        : null,
    // Находка #115 (12 Dec 2026): постоянный безопасный режим графики +
    // boot-маркер. gpuSafeMode переживает перезапуски, пока пользователь
    // сам не выключит его в настройках.
    gpuSafeMode: m.gpuSafeMode === true,
    lastBootAt:
      typeof m.lastBootAt === 'number' && Number.isFinite(m.lastBootAt) ? m.lastBootAt : null,
    cleanExit: m.cleanExit !== false,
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
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  if (!marker.hwDisablePending) return { disable: false, marker };
  marker.hwDisablePending = false;
  marker.hwDisableUsedAt = now;
  return { disable: true, marker };
}

// Записать краш. Возвращает { marker, recentCount, loop } — loop=true,
// когда порог достигнут и следующий запуск пойдёт без ускорения.
function recordCrash(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  marker.crashes.push(now);
  marker.crashes = marker.crashes.filter((t) => now - t <= CRASH_WINDOW_MS).slice(-20);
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
function bootDecision(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  const prevUnstable = marker.lastBootAt != null && !marker.cleanExit && !marker.stableBoot;
  marker.unstableBoots = prevUnstable ? marker.unstableBoots + 1 : 0;
  let autoSafeMode = false;
  if (marker.unstableBoots >= BOOT_LOOP_THRESHOLD && !marker.gpuSafeMode) {
    marker.gpuSafeMode = true;
    autoSafeMode = true;
  }
  marker.lastBootAt = now;
  marker.cleanExit = false;
  marker.stableBoot = false;
  return {
    marker,
    unstableBoots: marker.unstableBoots,
    autoSafeMode,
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
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  marker.crashes = marker.crashes.filter((t) => now - t <= CRASH_WINDOW_MS);
  return marker;
}

// Решение восстановления окна по причине render-process-gone.
// attempts — сколько автоперезагрузок уже было за окно; сверх лимита —
// честный диалог, а не бесконечный цикл перезагрузок.
function recoveryDecision(reason, attempts) {
  const r = String(reason || '');
  const n = typeof attempts === 'number' && attempts > 0 ? Math.floor(attempts) : 0;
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
  const pct = Number(stagingPercentage);
  if (!Number.isFinite(pct)) return true;
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  return rolloutBucketPercent(installSeed) < pct;
}

function parseStagingPercentage(ymlText) {
  const m = String(ymlText || '').match(/^stagingPercentage:\s*(\d+(?:\.\d+)?)\s*$/m);
  if (!m) return null;
  const pct = Number(m[1]);
  return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : null;
}

// ---------- п.28: kill-switch флаги ----------
// flags.json в канале: { "version": 1, "flags": { "name": true |
// { "enabled": bool, "rollout": 0..100 } } }. Сырая фича по умолчанию
// ВЫКЛЮЧЕНА (defaults), включённая фича может быть убита флагом без
// релиза. Офлайн/битый JSON — кэш, нет кэша — defaults (честный фолбэк).
// ПА 2.2.8: реестр флагов и правило удаления — automation.js
// FEATURE_FLAG_REGISTRY; defaults здесь обязаны совпадать с реестром
// (сверяет tools/automation.test.cjs). Сырая фича — false, выпущенная
// рискованная — true, но флаг false убивает её без релиза.
const FLAG_DEFAULTS = {
  deltaUpdate: true,
  crashDumpUpload: false,
  popupModel3d: true,
  aiAdvice: true,
};
const FLAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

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
  const src =
    obj.flags && typeof obj.flags === 'object' && !Array.isArray(obj.flags) ? obj.flags : null;
  if (!src) return null;
  const flags = {};
  for (const name of Object.keys(src)) {
    if (!FLAG_NAME_RE.test(name)) continue;
    const v = src[name];
    if (typeof v === 'boolean') flags[name] = { enabled: v, rollout: null };
    else if (v && typeof v === 'object' && typeof v.enabled === 'boolean') {
      const r = v.rollout == null ? null : Number(v.rollout);
      flags[name] = {
        enabled: v.enabled,
        rollout: r != null && Number.isFinite(r) && r >= 0 && r <= 100 ? r : null,
      };
    }
  }
  return { version: typeof obj.version === 'number' ? obj.version : 1, flags };
}

function evaluateFlag(parsed, name, installSeed, defaults) {
  const defs = defaults || FLAG_DEFAULTS;
  const fallback = defs[name] === true;
  if (!parsed?.flags || !Object.hasOwn(parsed.flags, name)) {
    return fallback;
  }
  const f = parsed.flags[name];
  if (!f.enabled) return false; // kill-switch сильнее rollout и defaults
  if (f.rollout == null) return true;
  return isInRollout(installSeed, f.rollout);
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
  const max = typeof maxLen === 'number' && maxLen > 0 ? maxLen : LOG_LINE_MAX;
  const raw = String(text == null ? '' : text);
  let clean = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0);
    clean += code < 32 && code !== 10 && code !== 9 ? ' ' : code === 127 ? ' ' : ch;
  }
  return clean.length > max ? clean.slice(0, max) + '…' : clean;
}

function formatLogLine(level, scope, text, date) {
  const d = date instanceof Date ? date : new Date();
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
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const k of keys) {
    if (value[k] === undefined) continue;
    parts.push(JSON.stringify(k) + ':' + stableStringify(value[k]));
  }
  return '{' + parts.join(',') + '}';
}

function checksumOf(value) {
  return crypto.createHash('sha256').update(stableStringify(value), 'utf8').digest('hex');
}

// Возвращает копию объекта с _checksum (исходный не трогает).
function withChecksum(obj) {
  const copy = Object.assign({}, obj);
  delete copy._checksum;
  copy._checksum = checksumOf(copy);
  return copy;
}

function verifyChecksum(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return { ok: false, reason: 'not-object' };
  if (typeof obj._checksum !== 'string' || !obj._checksum) return { ok: false, reason: 'legacy' };
  const copy = Object.assign({}, obj);
  const expected = copy._checksum;
  delete copy._checksum;
  return checksumOf(copy) === expected
    ? { ok: true, reason: null }
    : { ok: false, reason: 'mismatch' };
}

// ---------- п.31: краш-дампы ----------
// Отправка только при включённых отчётах И включённом флаге (сырая фича
// выключена по умолчанию). Метаданные — без ника, ключей и путей.
const CRASH_DUMP_MAX_BYTES = 5 * 1024 * 1024;

function crashUploadDecision(opts) {
  const o = opts || {};
  if (!o.reportingEnabled) return { upload: false, reason: 'reporting-off' };
  if (!o.flagEnabled) return { upload: false, reason: 'flag-off' };
  if (!o.endpoint) return { upload: false, reason: 'no-endpoint' };
  if (!(o.size > 0)) return { upload: false, reason: 'empty' };
  if (o.size > CRASH_DUMP_MAX_BYTES) return { upload: false, reason: 'too-large' };
  return { upload: true, reason: null };
}

function crashReportMeta(opts) {
  const o = opts || {};
  return {
    kind: 'crash-dump',
    version: String(o.version || ''),
    platform: String(o.platform || ''),
    arch: String(o.arch || ''),
    reason: sanitizeLogText(o.reason || '', 64),
    size: typeof o.size === 'number' ? o.size : 0,
  };
}

// ---------- п.41: HiDPI размеры окна ----------
// CSS-px контента × масштаб = DIP окна: ceil (round вниз обрезал пиксель
// при дробном масштабе), кламп в workArea с запасом на квантование
// физических пикселей при scaleFactor>1.
function dipWindowSize(contentW, contentH, scale, workArea) {
  const sc = typeof scale === 'number' && scale > 0 ? scale : 1;
  let w = Math.max(160, Math.ceil((contentW || 0) * sc));
  let h = Math.max(28, Math.ceil((contentH || 0) * sc));
  if (workArea && workArea.width > 16) w = Math.min(w, workArea.width - 8);
  if (workArea && workArea.height > 16) h = Math.min(h, workArea.height - 8);
  return { width: w, height: h };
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
  verifyChecksum,
  CRASH_DUMP_MAX_BYTES,
  crashUploadDecision,
  crashReportMeta,
  dipWindowSize,
};
