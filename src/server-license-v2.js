// Blitz Stats — клиент серверных лицензий v2 для .exe (main-процесс).
// СТАТУС: сервер настроен (Worker задеплоен, см. DEPLOY.md пакета
// blitz-stats-license-server). Сервер — источник истины: PRO — только
// после успешной проверки на сервере; локальный fallback — только при
// недоступности сети (server_unreachable), а жёсткие отказы (revoked,
// bound_to_other_pc) fallback НЕ получают.
//
// Что делает модуль:
//   - POST /license/activate|validate|deactivate на Worker;
//   - подписанный Ed25519-токен офлайн: проверка подписи публичным ключом
//     (Node crypto), grace 14 дней, хранение через safeStorage;
//   - экспорт/импорт резервной копии лицензии (.blitz-license, п.90):
//     в файле — только keyId + подписанный токен, НЕ сам ключ;
//   - отпечаток — только из fingerprint.js (hwid-v1); machineId()/machineIdStable()
//     из main.js при включении удаляются (в них MAC/hostname/username — запрет п.585).
//
// Зависимости инжектятся (fetch, safeStorage, fs) — для тестов без Electron.

const crypto = require('node:crypto');
const AtomicWrite = require('./atomic-write.js');
const Fingerprint = require('./fingerprint.js'); // ПAN3-230: token 2-of-3
const TrialSM = require('./trial-state-machine.js'); // П11 п.145: контракт доступа // 2.2.7 (пакет 5а): экспорт лицензии пишется атомарно

const USE_SERVER_LICENSE = true; // 2.2.5: включён; fallback — локальная HWID-привязка (hwid-license.js).
const SERVER_URL = 'https://blitz-stats-licenses.atomscar1.workers.dev'; // живой Worker лицензий
const PUBLIC_KEY_JWK = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: 'jL1r68UXkGGMEADY2uGxpSoNP35H3N4FuqsOD5zCqM0',
}; // публичный ключ (JWK-ОБЪЕКТ, не секрет)
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const OFFLINE_TOKEN_KEY = 'blitz-stats-license-token-v2';
const DAY_MS = 24 * 60 * 60 * 1000;

// --- 2.2.7: срок ключа ---------------------------------------------------------
// Остаток дней до expiresAt: ceil (через 5 часов — «1 день», через 25 часов —
// «2 дня», в прошлом — 0; null — бессрочный). Та же семантика, что на сервере.
function daysLeftUntil(expiresAtMs, nowMs) {
  if (expiresAtMs === null || expiresAtMs === undefined) return null;
  // ПЛИЦ2-230: мусорный срок (Infinity/NaN) — не «бессрочно» (null), а 0.
  if (!Number.isFinite(expiresAtMs)) return 0;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return Math.max(0, Math.ceil((expiresAtMs - now) / DAY_MS));
}
// Серверное время для якоря часов: только конечное и в разумных границах,
// иначе якорь превращается в NaN и сроки «не истекают» (fail-open).
function sanitizeServerTime(v) {
  if (!Number.isFinite(v)) return null;
  // ПЧАС5-230: сохранённый якорь монотонный — после отката часов
  // назад он «из будущего» относительно локального Date.now(), и
  // отбрасывать его нельзя (иначе trial/ключ продлеваются откатом).
  // Верхняя граница абсолютная (2100), а не «now+сутки»: мусор
  // вида 9e15 по-прежнему отбрасывается.
  if (v < Date.UTC(2020, 0, 1) || v > Date.UTC(2100, 0, 1)) return null;
  return v;
}
function saneExpiresAt(v) {
  return v === null || v === undefined ? null : Number.isFinite(v) ? v : undefined;
}
// Готовое состояние остатка для UI:
//   { kind: 'perpetual' } — бессрочный ключ (expiresAt null);
//   { kind: 'active', daysLeft, expiresAt, dateText } — действует;
//   { kind: 'expires_today', daysLeft, expiresAt, dateText } — истекает сегодня;
//   { kind: 'expired', daysLeft: 0, expiresAt, dateText } — срок вышел.
// dateText — 'дд.мм.гггг' (ru-RU). nowMs инжектится для тестов.
function formatLicenseRemaining(expiresAtMs, nowMs) {
  const now = nowMs || Date.now();
  if (expiresAtMs === null || expiresAtMs === undefined) {
    return { kind: 'perpetual', daysLeft: null, expiresAt: null, dateText: null };
  }
  const expiresAt = Number(expiresAtMs);
  if (!Number.isFinite(expiresAt)) {
    // Мусорный срок — честное «неизвестно», а не обещание бессрочности.
    return { kind: 'unknown', daysLeft: null, expiresAt: null, dateText: '—' };
  }
  // ПЛОК4-230: конечный, но вне диапазона Date срок (9e15) — не
  // «Invalid Date» в UI, а честное «неизвестно».
  if (Math.abs(expiresAt) > 8.64e15) {
    return { kind: 'unknown', daysLeft: null, expiresAt: null, dateText: '—' };
  }
  const dateText = new Date(expiresAt).toLocaleDateString('ru-RU');
  if (now > expiresAt) return { kind: 'expired', daysLeft: 0, expiresAt, dateText };
  const daysLeft = daysLeftUntil(expiresAt, now);
  const sameDay = new Date(expiresAt).toDateString() === new Date(now).toDateString();
  if (sameDay) return { kind: 'expires_today', daysLeft, expiresAt, dateText };
  return { kind: 'active', daysLeft, expiresAt, dateText };
}
// Эффективный срок ключа из всех источников (чистая функция, для тестов):
// приоритет — подписанный токен (сервер), запас — сохранённый expiresAt.
// nowMs — эффективное время (max(системные часы, последнее серверное время),
// чтобы перевод часов назад не продлевал ключ — см. trial-state-machine).
// Возвращает { keyExpiresAt, expired }.
function resolveKeyExpiry({ tokenValid, tokenExpiresAt, storedExpiresAt, nowMs }) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  // ПЛИЦ2-230: валидный токен с expiresAt=null — бессрочный, старый
  // storedExpiresAt его не перекрывает.
  const raw =
    tokenValid && tokenExpiresAt !== undefined
      ? tokenExpiresAt
      : storedExpiresAt !== null && storedExpiresAt !== undefined
        ? storedExpiresAt
        : null;
  if (raw === null) return { keyExpiresAt: null, expired: false };
  // Мусорный срок fail-closed: не «бессрочно», а истёк/неизвестен.
  if (!Number.isFinite(raw)) return { keyExpiresAt: null, expired: true };
  return { keyExpiresAt: raw, expired: now > raw };
}

function b64urlToBuffer(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

/** Проверка подписи офлайн-токена публичным ключом Ed25519.
 * nowMs — эффективное время (по умолчанию Date.now()); main-процесс
 * передаёт max(системные часы, последнее серверное время), чтобы перевод
 * часов назад не продлевал токен — см. trial-state-machine CLOCK_SKEW. */
function verifyOfflineToken(token, publicKeyJwk, nowMs) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return { valid: false, reason: 'bad_token' };
    const payload = JSON.parse(b64urlToBuffer(parts[0]).toString('utf8'));
    const key = crypto.createPublicKey({ key: publicKeyJwk, format: 'jwk' });
    const valid = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!valid) return { valid: false, reason: 'bad_signature' };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, reason: 'bad_token' };
    }
    // Санитарные границы claims: exp обязателен и конечен, окно токена —
    // не шире grace+скос, срок ключа конечен или null, план из allowlist.
    const SKEW_MS = 12 * 60 * 60 * 1000;
    if (!Number.isFinite(payload.exp)) {
      return { valid: false, reason: 'bad_token', payload };
    }
    const now0 = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (now0 > payload.exp) return { valid: false, reason: 'token_expired', payload };
    if (!Number.isFinite(payload.iat)) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (payload.exp <= payload.iat || payload.exp - payload.iat > GRACE_MS + SKEW_MS) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // ПЛИЦ2-230: iat из будущего — токен «ещё не выдан», не валиден
    // (допуск только на скос часов сервера).
    if (payload.iat > now0 + SKEW_MS) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (saneExpiresAt(payload.expiresAt) === undefined) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (payload.plan !== undefined && !/^pro(-\d+)?$/.test(String(payload.plan))) {
      return { valid: false, reason: 'bad_token', payload };
    }
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (now > payload.exp) return { valid: false, reason: 'token_expired', payload };
    return { valid: true, payload };
  } catch (_e) {
    return { valid: false, reason: 'bad_token' };
  }
}

async function postJson(deps, path, body, timeoutMs) {
  const ctrl = new AbortController();
  const ms =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : Number.isFinite(deps && deps.timeoutMs) && deps.timeoutMs > 0
        ? deps.timeoutMs
        : 8000;
  let timer = null;
  // ПAN3-230: таймаут покрывает и res.json() — captive-portal, отдавший
  // заголовки и зависший на теле, не вешает валидацию навсегда.
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error('license_timeout'));
    }, ms);
  });
  try {
    return await Promise.race([
      (async () => {
        const res = await deps.fetch(SERVER_URL + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        const data = await res.json();
        return { httpStatus: res.status || 200, data }; // мок без статуса = 200, реальный fetch статус даёт всегда
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
// ПAN3-230: сбой хранилища токена (диск полон) не роняет активацию/
// валидацию исключением — токен просто не сохранится офлайн.
function safeStoreSet(deps, token) {
  try {
    deps.safeStorage.set(OFFLINE_TOKEN_KEY, token);
  } catch {
    /* best-effort: онлайн-вердикт уже получен */
  }
}
function safeStoreRemove(deps) {
  try {
    deps.safeStorage.remove(OFFLINE_TOKEN_KEY);
  } catch {
    /* best-effort */
  }
}
// Ответ сервера доверяем только как plain object; ok:true — только на 2xx.
// 5xx/captive-portal/JSON null — server_unreachable, а не вердикт о ключе.
function serverAnswer(r) {
  const data = r && r.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  // ПЛИЦ2-230: вердикты нашего Worker — 200/201, bad_request — 400,
  // rate_limited — 429. Прочие статусы (403/404 прокси/captive-portal,
  // 5xx) — не вердикт: {ok:false,reason:'revoked'} от прокси ключ не отзывает.
  if (![200, 201, 400, 429].includes(r.httpStatus)) return null;
  if (data.ok === true && !(r.httpStatus >= 200 && r.httpStatus < 300)) return null;
  // ПAN3-230: reason доверяем только с его статуса: 400 — bad_request,
  // не вердикт о ключе (revoked с 400 ключ не отзывает); 429 — всегда
  // rate_limited, какой бы reason ни прислал прокси.
  if (r.httpStatus === 400) return null;
  if (r.httpStatus === 429) return { ok: false, reason: 'rate_limited' };
  return data;
}
// Токен привязан к ПК: fingerprint в подписанном payload сверяется с текущим.
function tokenMatchesPc(payload, fingerprint) {
  const want = payload && payload.fingerprint;
  // ПЛИЦ2-230: fingerprint в токене обязателен — токен без привязки
  // чужому ПК не подходит (импорт чужой резервной копии закрыт).
  if (!want || typeof want !== 'string') return false;
  const have =
    typeof fingerprint === 'string' ? fingerprint : fingerprint && fingerprint.fingerprint;
  if (have && String(have).toLowerCase() === want.toLowerCase()) return true;
  // ПAN3-230: замена одного компонента (диск/плата) не убивает токен:
  // если в подписанном payload есть компоненты, действует правило 2-of-3,
  // а не только точное равенство общего хэша.
  const wantComps = payload && payload.components;
  const haveComps = fingerprint && typeof fingerprint === 'object' && fingerprint.components;
  if (wantComps && haveComps) {
    return Fingerprint.matchFingerprints({ components: wantComps }, { components: haveComps })
      .match;
  }
  if (!have && haveComps) {
    return Fingerprint._combinedHash(haveComps).toLowerCase() === want.toLowerCase();
  }
  return false;
}

/** Активация PRO через сервер. Возвращает { ok, token?, message? }. */
async function activateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  let data;
  try {
    data = serverAnswer(
      await postJson(deps, '/license/activate', {
        key,
        fingerprint: fingerprint.fingerprint,
        components: fingerprint.components,
      }),
    );
  } catch (_e) {
    data = null;
  }
  if (!data) {
    return {
      ok: false,
      reason: 'server_unreachable',
      message: 'Сервер лицензий недоступен. Проверьте интернет и попробуйте ещё раз.',
    };
  }
  if (!data.ok) {
    const messages = {
      unknown_key: 'Ключ неверный, проверьте и попробуйте ещё раз',
      revoked: 'Этот ключ аннулирован продавцом. Обратитесь к продавцу.',
      bound_to_other_pc: 'Этот ключ уже активирован на другом ПК. Для переноса напишите продавцу.',
      rate_limited: 'Слишком много попыток. Подождите 10 минут.',
      trial_expired: 'Пробный период закончился.',
      expired: 'Срок действия ключа истёк. Купите новый ключ или продлите текущий у продавца.',
      email_verification_required: 'Нужна проверка email — напишите продавцу.',
      frozen: 'Ключ временно заморожен из-за подозрительной активности. Напишите продавцу.',
    };
    return {
      ok: false,
      reason: data.reason || 'unknown',
      message: messages[data.reason] || 'Не удалось активировать ключ.',
      keyExpiresAt: data.expiresAt || null,
    };
  }
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  if (!v.valid || !tokenMatchesPc(v.payload, fingerprint))
    return {
      ok: false,
      reason: 'bad_server_token',
      message: 'Сервер вернул повреждённый токен. Попробуйте ещё раз.',
    };
  // Срок ключа — из подписанного токена; ответ сервера только запасной
  // и только конечный (мусор не превращается в бессрочность).
  const fromData = saneExpiresAt(data.expiresAt);
  const keyExpiresAt =
    v.payload.expiresAt !== undefined && v.payload.expiresAt !== null
      ? v.payload.expiresAt
      : fromData === undefined
        ? null
        : fromData;
  // ПAN3-230: живой grace токена не продлевает истёкший ключ, план —
  // из подписанного токена, не из неподписанного поля ответа.
  const plan = v.payload.plan || 'pro';
  if (keyExpiresAt !== null && Date.now() > keyExpiresAt) {
    return {
      ok: false,
      reason: 'expired',
      message: 'Срок действия ключа истёк. Купите новый ключ или продлите текущий у продавца.',
      keyExpiresAt,
      daysLeft: 0,
      plan,
    };
  }
  safeStoreSet(deps, data.token);
  return {
    ok: true,
    token: data.token,
    plan,
    keyExpiresAt,
    daysLeft: daysLeftUntil(keyExpiresAt, Date.now()),
    serverTime: sanitizeServerTime(data.serverTime),
  };
}

/** Проверка при запуске: сначала офлайн-токен, потом онлайн-валидация.
 * ВАЖНО: expiresAt токена (payload.exp) — это конец 14-дневного офлайн-grace,
 * а НЕ срок ключа. Срок ключа — keyExpiresAt (payload.expiresAt / ответ
 * сервера); для бессрочных ключей — null. */
async function checkLicenseAtStartup(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { source: 'local', pro: null }; // локальный режим — решает main.js
  const stored = deps.safeStorage.get(OFFLINE_TOKEN_KEY);
  if (stored) {
    const v = verifyOfflineToken(stored, deps.publicKeyJwk || PUBLIC_KEY_JWK);
    if (v.valid && tokenMatchesPc(v.payload, fingerprint)) {
      const keyExpiresAt =
        v.payload.expiresAt !== undefined && v.payload.expiresAt !== null
          ? v.payload.expiresAt
          : null;
      // Ключ истёк, а grace ещё жив — Pro нет: grace не продлевает ключ.
      if (keyExpiresAt !== null && Date.now() > keyExpiresAt) {
        return {
          source: 'offline_token',
          pro: false,
          reason: 'expired',
          keyExpiresAt,
          daysLeft: 0,
        };
      }
      // Токен живой — PRO сразу, онлайн-проверка фоном (не блокирует запуск).
      return {
        source: 'offline_token',
        pro: true,
        plan: v.payload.plan,
        tokenExpiresAt: v.payload.exp || null,
        keyExpiresAt,
        daysLeft: daysLeftUntil(keyExpiresAt, Date.now()),
      };
    }
  }
  if (!key) return { source: 'none', pro: false };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/validate', {
        key,
        fingerprint: fingerprint.fingerprint,
        components: fingerprint.components,
      }),
    );
    if (!data) return { source: 'offline_no_token', pro: false, reason: 'server_unreachable' };
    if (data.ok && data.token) {
      // Подпись и привязка к ПК — ДО сохранения: битый ответ не затирает
      // честный токен и не даёт Pro.
      const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
      if (!v.valid || !tokenMatchesPc(v.payload, fingerprint)) {
        return { source: 'server', pro: false, reason: 'bad_server_token' };
      }
      const fromData = saneExpiresAt(data.expiresAt);
      const keyExpiresAt =
        v.payload.expiresAt !== undefined && v.payload.expiresAt !== null
          ? v.payload.expiresAt
          : fromData === undefined
            ? null
            : fromData;
      if (keyExpiresAt !== null && Date.now() > keyExpiresAt) {
        return { source: 'server', pro: false, reason: 'expired', keyExpiresAt, daysLeft: 0 };
      }
      safeStoreSet(deps, data.token);
      return {
        source: 'server',
        pro: true,
        plan: v.payload.plan || 'pro',
        keyExpiresAt,
        daysLeft: daysLeftUntil(keyExpiresAt, Date.now()),
        serverTime: sanitizeServerTime(data.serverTime),
      };
    }
    return {
      source: 'server',
      pro: false,
      reason: data.reason || 'unknown',
      keyExpiresAt: data.expiresAt || null,
    };
  } catch (_e) {
    // Нет сети и нет живого токена — PRO недоступен, Free-режим, данные целы.
    return { source: 'offline_no_token', pro: false, reason: 'server_unreachable' };
  }
}

/** Онлайн-валидация без офлайн-токена (ПР п.18): checkLicenseAtStartup
 * при живом токене сеть не трогает, поэтому отзыв ключа не виден до
 * конца 14-дневного grace. Эта проверка ВСЕГДА идёт на сервер:
 * revoked/expired/frozen — жёсткий отказ, сеть недоступна —
 * server_unreachable (grace решает вызывающий). */
async function validateLicenseOnline(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { pro: null, reason: 'server_license_disabled' };
  if (!key) return { pro: false, reason: 'none' };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/validate', {
        key,
        fingerprint: fingerprint && fingerprint.fingerprint,
        components: fingerprint && fingerprint.components,
      }),
    );
    if (!data) return { pro: null, reason: 'server_unreachable' };
    if (data.ok && data.token) {
      const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
      if (!v.valid || !tokenMatchesPc(v.payload, fingerprint)) {
        return { pro: null, reason: 'bad_server_token' };
      }
      const fromData = saneExpiresAt(data.expiresAt);
      const keyExpiresAt =
        v.payload.expiresAt !== undefined && v.payload.expiresAt !== null
          ? v.payload.expiresAt
          : fromData === undefined
            ? null
            : fromData;
      // ПAN3-230: истёкший ключ не даёт Pro даже при живом grace токена.
      if (keyExpiresAt !== null && Date.now() > keyExpiresAt) {
        return { pro: false, reason: 'expired', keyExpiresAt, daysLeft: 0 };
      }
      safeStoreSet(deps, data.token);
      return {
        pro: true,
        token: data.token,
        plan: v.payload.plan || 'pro',
        keyExpiresAt,
        serverTime: sanitizeServerTime(data.serverTime),
      };
    }
    return { pro: false, reason: data.reason || 'unknown', keyExpiresAt: data.expiresAt || null };
  } catch (_e) {
    return { pro: null, reason: 'server_unreachable' };
  }
}

/** Деактивация этого ПК через сервер (тратит 1 из 2 сбросов в год). */
async function deactivateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/deactivate', {
        key,
        fingerprint: fingerprint.fingerprint,
        components: fingerprint.components,
      }),
    );
    if (!data) return { ok: false, reason: 'server_unreachable' };
    if (data.ok === true) safeStoreRemove(deps);
    return data;
  } catch (_e) {
    return { ok: false, reason: 'server_unreachable' };
  }
}

/** Экспорт резервной копии лицензии (.blitz-license, п.90). */
function exportLicenseFile(deps, filePath, keyId, token) {
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'no_token', message: 'Нет токена лицензии для экспорта.' };
  }
  // ПAN3-230: мусор вместо токена не экспортируем как «резервную копию»:
  // с ключом в deps — полная проверка подписи, без него — хотя бы форма
  // (payload-объект с exp/fingerprint и подпись Ed25519 64 байта).
  if (deps && deps.publicKeyJwk) {
    if (!verifyOfflineToken(token, deps.publicKeyJwk).valid) {
      return { ok: false, reason: 'bad_token', message: 'Токен лицензии повреждён или просрочен.' };
    }
  } else {
    const parts = token.split('.');
    let payload = null;
    try {
      payload = parts.length === 2 ? JSON.parse(b64urlToBuffer(parts[0]).toString('utf8')) : null;
    } catch {
      payload = null;
    }
    if (
      !payload ||
      typeof payload !== 'object' ||
      !Number.isFinite(payload.exp) ||
      !payload.fingerprint ||
      !/^[A-Za-z0-9_-]{86,88}={0,2}$/.test(parts[1] || '')
    ) {
      return { ok: false, reason: 'bad_token', message: 'Токен лицензии повреждён или просрочен.' };
    }
  }
  const payload = {
    format: 'blitz-license-v1',
    app: 'Blitz Stats',
    keyId: keyId || null,
    token: token || null, // подписанный офлайн-токен; сам ключ в файл НЕ пишется
    exportedAt: new Date().toISOString(),
    note: 'Резервная копия лицензии. Сам ключ здесь НЕ хранится — при потере ключа запросите повторную отправку на email покупки (страница «Не пришёл ключ»).',
  };
  // ПАТ 2.2.8: stale tmp прежнего прерванного экспорта в папке
  // пользователя чистим точечно (только tmp этого файла, чужие
  // файлы не трогаем); новый экспорт его всё равно supersede'ит.
  AtomicWrite.pruneStaleTmpSync(deps.fs, filePath, { onlyOwn: true });
  // 2.2.7 (пакет 5а): атомарно (tmp+fsync+rename) — обрезанный файл
  // резервной лицензии при падении посреди записи невозможен.
  try {
    AtomicWrite.writeAtomicSync(deps.fs, filePath, JSON.stringify(payload, null, 2));
  } catch (_e) {
    return {
      ok: false,
      reason: 'write_failed',
      message: 'Не удалось записать файл резервной копии.',
    };
  }
  return { ok: true, filePath };
}

/** Импорт .blitz-license: возвращает токен (проверяется при запуске). */
function importLicenseFile(deps, filePath) {
  let data;
  try {
    data = JSON.parse(deps.fs.readFileSync(filePath, 'utf8'));
  } catch (_e) {
    return { ok: false, reason: 'bad_file', message: 'Не удалось прочитать файл резервной копии.' };
  }
  if (!data || typeof data !== 'object' || data.format !== 'blitz-license-v1' || !data.token) {
    return {
      ok: false,
      reason: 'bad_file',
      message: 'Это не файл резервной копии лицензии Blitz Stats.',
    };
  }
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  if (!v.valid)
    return { ok: false, reason: v.reason, message: 'Токен в файле повреждён или просрочен.' };
  // Токен — не bearer: импорт только на тот ПК, которому выдан (deps.fingerprint).
  if (!tokenMatchesPc(v.payload, deps.fingerprint)) {
    return {
      ok: false,
      reason: 'bound_to_other_pc',
      message: 'Эта резервная копия выдана другому компьютеру.',
    };
  }
  const keyExpiresAt =
    v.payload.expiresAt !== undefined && v.payload.expiresAt !== null ? v.payload.expiresAt : null;
  // ПЛИЦ2-230: импорт истёкшего ключа — не ok, токен не сохраняем.
  if (keyExpiresAt !== null && Date.now() > keyExpiresAt) {
    return {
      ok: false,
      reason: 'expired',
      message: 'Срок действия ключа из резервной копии истёк.',
    };
  }
  safeStoreSet(deps, data.token);
  return {
    ok: true,
    // ПAN3-230: keyId — из подписанного токена, не из поля файла.
    keyId: v.payload.keyId || null,
    plan: v.payload.plan,
    expiresAt: v.payload.exp,
    keyExpiresAt,
    daysLeft: daysLeftUntil(keyExpiresAt, Date.now()),
  };
}

// П11 п.145: результат проверки лицензии -> вход JSON-контракта
// доступа. Неопределённость (server_unreachable без токена, битый
// токен, неизвестная причина) — certainty 'uncertain', Pro не даёт;
// живой офлайн-токен — 'offline', ответ сервера — 'confirmed'.
function licenseAccessInput(check) {
  const c = check && typeof check === 'object' ? check : {};
  const reason = c.reason || null;
  if (c.pro === true) {
    return {
      state: c.source === 'offline_token' ? 'license_offline_grace' : 'license_active',
      certainty: c.source === 'offline_token' ? 'offline' : 'confirmed',
      reason: reason,
      daysLeft: Number.isFinite(c.daysLeft) ? c.daysLeft : null,
    };
  }
  if (c.pro === false) {
    if (reason === 'expired')
      return { state: 'license_expired', certainty: 'confirmed', reason: reason, daysLeft: 0 };
    if (reason === 'revoked' || reason === 'frozen')
      return { state: 'license_revoked', certainty: 'confirmed', reason: reason, daysLeft: null };
    if (reason === 'bound_to_other_pc')
      return {
        state: 'license_bound_other_pc',
        certainty: 'confirmed',
        reason: reason,
        daysLeft: null,
      };
    if (reason === 'none' || c.source === 'none')
      return { state: 'free', certainty: 'confirmed', reason: reason, daysLeft: null };
  }
  return {
    state: 'unknown',
    certainty: 'uncertain',
    reason: reason || 'license-uncertain',
    daysLeft: null,
  };
}

// Готовый контракт из проверки лицензии (+ необязательный триал).
function accessContractFromLicense(check, trial, nowMs) {
  const lic = licenseAccessInput(check);
  return TrialSM.buildAccessContract({
    license: lic.state === 'free' ? null : lic, // unknown сохраняет неопределённость
    trial: trial || null,
    now: nowMs,
  });
}

module.exports = {
  USE_SERVER_LICENSE,
  SERVER_URL,
  PUBLIC_KEY_JWK, // ПЛИЦ: публичная часть, нужна main/hwid-license для офлайн-токена
  GRACE_MS,
  DAY_MS,
  OFFLINE_TOKEN_KEY,
  daysLeftUntil,
  sanitizeServerTime,
  tokenMatchesPc,
  formatLicenseRemaining,
  resolveKeyExpiry,
  verifyOfflineToken,
  activateViaServer,
  checkLicenseAtStartup,
  validateLicenseOnline,
  deactivateViaServer,
  exportLicenseFile,
  importLicenseFile,
  licenseAccessInput,
  accessContractFromLicense,
};
