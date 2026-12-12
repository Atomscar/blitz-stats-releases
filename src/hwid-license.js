// Blitz Stats — привязка лицензий к железу (HWID), wiring 2.2.5.
// НОВЫЙ файл (10.12.2026). Собирает готовые модули в полный цикл:
//   fingerprint.js (hwid-v1, 2 из 3, только SHA-256) +
//   server-license-v2.js (Worker + Ed25519, офлайн-токен 14 дней) +
//   trial-client.js / trial-state-machine.js (триал 3 дня, 409 при повторе).
// Только main-процесс. Renderer получает готовый статус через licenseState().
//
// РЕЖИМЫ (честно, без тихих подмен):
//   Сервер настроен (SERVER_URL и публичный ключ Ed25519 вшиты, Worker
//   задеплоен) — решение принимает сервер; локальная проверка — только
//   офлайн-токен (grace 14 дней) до следующей онлайн-проверки.
//   Сервер НЕ настроен (сейчас: плейсхолдеры __LICENSE_SERVER_URL__ и
//   __ED25519_PUBLIC_KEY_JWK__) — активация идёт локально, но уже
//   привязанной к HWID (2 из 3), а не к machineId с MAC/hostname.
//   Локальный режим переживает переустановку приложения (store в userData),
//   но НЕ переживает удаление userData — это закрывает только сервер
//   (см. hwid-WIRING.md). Никаких сырых серийников, MAC, hostname,
//   имени пользователя здесь нет и быть не должно: только SHA-256 хэши.
//   Проверка — тестом tools/hwid-wiring.test.mjs (grep по исходникам).
//
// Сбросы привязки: 2 за скользящие 12 мес (схема hwid-binding).
// Локально деактивация НЕ блокируется при исчерпанных сбросах (иначе
// пользователя можно запереть без ключа вообще); лимит enforced
// сервером при следующей активации, а счётчик здесь — для честного UI.

const fingerprint = require('./fingerprint.js');
const serverLicense = require('./server-license-v2.js');

const RESETS_PER_YEAR = 2;
const RESET_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const GRACE_DAYS = 14; // офлайн-токен платной лицензии
const TRIAL_GRACE_DAYS = 2; // офлайн-льгота триала после endsAt

function isPlaceholder(s) {
  // ПЛИЦ: публичный ключ — JWK-ОБЪЕКТ {kty:'OKP',crv:'Ed25519',x:'...'},
  // а не строка: прежняя проверка отвергала его всегда, isServerConfigured()
  // был вечно false и жёсткие отказы сервера падали в локальную активацию.
  if (s && typeof s === 'object') {
    // ПAN2-230: x — ровно 32 байта Ed25519 в base64url (43 символа,
    // допустим паддинг '='); мусорная длина/алфавит — не ключ.
    return !(
      s.kty === 'OKP' &&
      s.crv === 'Ed25519' &&
      typeof s.x === 'string' &&
      /^[A-Za-z0-9_-]{43}={0,1}$/.test(s.x) &&
      !s.x.startsWith('__')
    );
  }
  if (!s || typeof s !== 'string') return true;
  if (s.startsWith('__') && s.endsWith('__')) return true;
  // ПЛИЦ2-230: сервер лицензий/триала — только https. http://-URL
  // настроенным не считается (токены/ключи по открытому каналу не ходят).
  if (s.includes('://') && !s.startsWith('https://')) return true;
  // ПAN2-230: 'https://' без хоста — не настроенный сервер.
  if (s.startsWith('https://')) {
    try {
      if (!new URL(s).hostname) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** Сервер лицензий настроен (адрес + публичный ключ), а не плейсхолдеры. */
function isServerConfigured() {
  return !isPlaceholder(serverLicense.SERVER_URL) && !isPlaceholder(serverLicense.PUBLIC_KEY_JWK);
}

/** Сервер триала настроен (адрес Worker), а не плейсхолдер. */
function isTrialServerConfigured(trialClient) {
  return !!trialClient && !isPlaceholder(trialClient.TRIAL_WORKER_URL);
}

// ---------- Кэш отпечатка (считается один раз, переиспользуется) ----------
let cachedFingerprint = null;
let fingerprintPromise = null;
let fingerprintGen = 0;
let weakCachedAt = 0;

async function refreshFingerprint(force) {
  // ПЛИЦ: weak-кэш не живёт всю сессию — повторная попытка не чаще раза в
  // минуту (WMI мог ожить); здоровый кэш по-прежнему один на сессию.
  const weakStale =
    cachedFingerprint && cachedFingerprint.available < 2 && Date.now() - weakCachedAt > 60000;
  if (cachedFingerprint && !force && !weakStale) return cachedFingerprint;
  if (fingerprintPromise && !force && !weakStale) return fingerprintPromise;
  const gen = ++fingerprintGen;
  fingerprintPromise = fingerprint
    .getFingerprint()
    .then((fp) => {
      if (gen === fingerprintGen) {
        cachedFingerprint = fp;
        if (fp.available < 2) weakCachedAt = Date.now();
      }
      return fp;
    })
    .catch(() => {
      const weak = {
        version: 'hwid-v1',
        fingerprint: '',
        components: {},
        available: 0,
        weak: true,
        source: 'unavailable',
      };
      if (gen === fingerprintGen) {
        cachedFingerprint = weak;
        weakCachedAt = Date.now();
      }
      return weak;
    });
  return fingerprintPromise;
}

function getCachedFingerprint() {
  return cachedFingerprint;
}

/** Короткий ID ПК для логов/поддержки: первые 12 hex общего хэша. */
function shortPcId(fp) {
  const f = fp || cachedFingerprint;
  return fingerprint.shortId(f ? f.fingerprint : '');
}

// ---------- Локальная запись лицензии, привязанная к HWID ----------
function buildLocalLicenseRecord({ key, fingerprint: fp, now } = {}) {
  // ПЛИЦ: нулевой отпечаток не привязывает и не активирует.
  // ПЛИЦ2-230: weak-привязка запрещена — нужно >=2 ядерных компонента
  // (board/disk/uuid); один компонент или board+fallback не привязывают.
  // ПAN2-230: ключ обязателен, отпечаток и компоненты — только SHA-256
  // хэши (64 hex): сырые серийники в запись лицензии не попадают никогда,
  // компоненты копируются, а не делятся по ссылке с вызывающим.
  if (!key || typeof key !== 'string' || !key.trim()) return null;
  if (!fp || !fp.available) return null;
  const isHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
  if (!isHash(fp.fingerprint)) return null;
  const src = fp.components && typeof fp.components === 'object' ? fp.components : {};
  const components = {};
  for (const n of ['board', 'disk', 'uuid', 'fallback']) {
    if (src[n] == null) components[n] = null;
    else if (isHash(src[n])) components[n] = src[n].toLowerCase();
    else return null;
  }
  // ПРЕЗ-230: diskAlt (хэши всех фиксированных дисков) сохраняется в
  // привязке: добавление диска не ломает локальный match. Мусор в
  // diskAlt — не повод ронять привязку, просто отбрасывается.
  if (Array.isArray(src.diskAlt)) {
    const alt = [...new Set(src.diskAlt.filter(isHash).map((h) => h.toLowerCase()))].slice(0, 8);
    if (alt.length > 1) components.diskAlt = alt;
  }
  const core = ['board', 'disk', 'uuid'].filter((n) => components[n]).length;
  if (core < 2) return null;
  const at = new Date(now || Date.now());
  return {
    key,
    status: 'active',
    hwidComponents: components,
    hwidHash: fp.fingerprint.toLowerCase(),
    hwidVersion: fp.version,
    activatedAt: at.toISOString(),
    onlineChecked: false,
    revokedCheck: 'pending',
    serverVerified: false,
    source: 'local-hwid',
  };
}

/**
 * Совпадает ли сохранённая привязка с текущим ПК?
 * { state: 'match' | 'mismatch' | 'pending' | 'no-binding' }
 * pending — отпечаток ещё не посчитан (запуск): лицензию НЕ отключаем,
 * UI помечает проверку как ожидающую, broadcast после кэша пересчитает.
 */
function checkLocalBinding(license, currentFp) {
  if (!license || !license.hwidComponents) return { state: 'no-binding' };
  if (
    !currentFp ||
    !currentFp.components ||
    currentFp.available === 0 ||
    !Object.values(currentFp.components).some(Boolean)
  )
    return { state: 'pending' }; // ПЛИЦ: available>0 при пустых components — несогласованный кэш, не mismatch
  const r = fingerprint.matchFingerprints({ components: license.hwidComponents }, currentFp);
  return r.match
    ? { state: 'match', matchedCount: r.matchedCount, reason: r.reason }
    : { state: 'mismatch', matchedCount: r.matchedCount, reason: r.reason };
}

/**
 * Миграция старой привязки machineId → HWID. Вызывается на запуске,
 * только если старый отпечаток совпал с текущим ПК (legacyMatches).
 * Возвращает новую запись или null (не мигрировать). Поля machineId /
 * machineIdStable в новой записи НЕТ — MAC/hostname больше не хранятся.
 */
function migrateLegacyLicense(license, currentFp, legacyMatches) {
  if (!license || license.hwidComponents) return null;
  // ПAN2-230: мигрирует только активная запись — revoked/expired
  // не воскресают как active через смену формата привязки.
  if (license.status !== 'active') return null;
  if (!legacyMatches) return null;
  if (!currentFp || currentFp.available === 0) return null;
  const rec = buildLocalLicenseRecord({
    key: license.key,
    fingerprint: currentFp,
    now: Date.parse(license.activatedAt || '') || undefined,
  });
  if (!rec) return null; // ПЛИЦ2-230: weak/пустой отпечаток — не бросаем
  // ПAN2-230: срок ключа переживает миграцию — истёкший ключ не
  // становится бессрочным от смены формата записи.
  if (license.expiresAt !== undefined) rec.expiresAt = license.expiresAt;
  rec.migratedFrom = 'machineId';
  rec.revokedCheck = license.revokedCheck || 'pending';
  rec.onlineChecked = !!license.onlineChecked;
  return rec;
}

// ---------- Сбросы привязки: 2 за скользящие 12 мес ----------
function resetsLeft(resetLog, now) {
  const t = now || Date.now();
  const log = Array.isArray(resetLog) ? resetLog : []; // ПЛИЦ: битый store не роняет
  const recent = log.filter((ts) => {
    const ms = Date.parse(ts);
    // Будущие timestamp (битые часы/store) квоту не едят.
    return Number.isFinite(ms) && ms <= t && t - ms < RESET_WINDOW_MS;
  });
  return Math.max(0, RESETS_PER_YEAR - recent.length);
}

/** Записать сброс (деактивацию). Локально не блокирует: лимит — на сервере. */
function recordReset(resetLog, now) {
  const t = now || Date.now();
  // ПAN2-230: лог не растёт вечно — записи вне окна сбросов и мусор
  // отбрасываются, длина капится (квота считается по окну, не по логу).
  const kept = (Array.isArray(resetLog) ? resetLog : []).filter((ts) => {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) && ms <= t && t - ms < RESET_WINDOW_MS;
  });
  const log = [...kept.slice(-99), new Date(t).toISOString()];
  return { left: resetsLeft(log, t), log };
}

// ---------- Триал: повторный запуск с того же железа ----------
/**
 * storedTrialHwid: { hash, components } из store.trialHwid.
 * Возвращает решение; 'hardware-changed-keep' и 'same-pc' ОБА означают
 * «новый триал НЕ начинать, действует исходный endsAt». Локально триал
 * никогда не перезапускается: сервер (после деплоя) ответит 409.
 */
function trialReuseDecision(storedTrialHwid, currentFp) {
  if (!storedTrialHwid || !storedTrialHwid.hash) return { decision: 'no-binding' };
  if (!currentFp || currentFp.available === 0) return { decision: 'unknown-keep' };
  if (
    storedTrialHwid.hash &&
    currentFp.fingerprint &&
    storedTrialHwid.hash === currentFp.fingerprint
  ) {
    return { decision: 'same-pc' };
  }
  const r = fingerprint.matchFingerprints(
    { components: storedTrialHwid.components || {} },
    currentFp,
  );
  return r.match ? { decision: 'same-pc' } : { decision: 'hardware-changed-keep' };
}

// ---------- Активация: когда серверный отказ — fallback на локальную ----------
const FALLBACK_REASONS = new Set([
  'server_unreachable', // нет сети / Worker недоступен
  'server_license_disabled', // флаг выключен (не должно случаться при true)
  // ПЛИЦ2-230: bad_server_token НЕ fallback — битый/подменённый ответ
  // сервера не уводит в локальную активацию в обход вердикта.
  'not_configured', // SERVER_URL / ключ — плейсхолдеры
]);

/** Этот отказ сервера — повод для локальной HWID-активации, а не ошибка. */
function isFallbackReason(reason) {
  return FALLBACK_REASONS.has(reason);
}

/** Жёсткие отказы сервера: fallback ЗАПРЕЩЁН, ключ не активируется. */
const HARD_DENY_REASONS = new Set([
  'unknown_key',
  'revoked',
  'bound_to_other_pc',
  'rate_limited',
  'trial_expired',
  'expired', // 2.2.7: срок ключа вышел — локальная привязка не продлевает ключ
  'email_verification_required',
  'frozen',
]);

function isHardDenyReason(reason) {
  return HARD_DENY_REASONS.has(reason);
}

// ---------- Офлайн-токен (Ed25519, grace 14 дней) ----------
function offlineTokenStatus(token, publicKeyJwk, fingerprint) {
  // ПAN2-230: подпись без привязки к этому ПК — не Pro: токен чужого
  // ПК (копия .blitz-license) здесь не проходит, без отпечатка — тоже.
  const v = serverLicense.verifyOfflineToken(token, publicKeyJwk || serverLicense.PUBLIC_KEY_JWK);
  if (!v.valid) return v;
  if (!fingerprint || !serverLicense.tokenMatchesPc(v.payload, fingerprint)) {
    return { valid: false, reason: 'bound_to_other_pc', payload: v.payload };
  }
  return v;
}

module.exports = {
  RESETS_PER_YEAR,
  RESET_WINDOW_MS,
  GRACE_DAYS,
  TRIAL_GRACE_DAYS,
  isPlaceholder,
  isServerConfigured,
  isTrialServerConfigured,
  refreshFingerprint,
  getCachedFingerprint,
  shortPcId,
  buildLocalLicenseRecord,
  checkLocalBinding,
  migrateLegacyLicense,
  resetsLeft,
  recordReset,
  trialReuseDecision,
  isFallbackReason,
  isHardDenyReason,
  offlineTokenStatus,
};
