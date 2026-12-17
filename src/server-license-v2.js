// Blitz Stats — клиент серверных лицензий v2 для .exe (main-процесс). СТАТУС: сервер настроен (Worker задеплоен, см. DEPLOY.md пакета blitz-stats-license-server). Сервер — источник истины: PRO — только после успешной проверки на сервере; локальный fallback — только при
// недоступности сети (server_unreachable), а жёсткие отказы (revoked, bound_to_other_pc) fallback НЕ получают.  Что делает модуль: - POST /license/activate|validate|deactivate на Worker; - подписанный Ed25519-токен офлайн: проверка подписи публичным ключом
//     (Node crypto), grace 14 дней, хранение через safeStorage; - экспорт/импорт резервной копии лицензии (.blitz-license, п.90): в файле — только keyId + подписанный токен, НЕ сам ключ; - отпечаток — только из fingerprint.js (hwid-v1); machineId()/machineIdStable()
//     из main.js при включении удаляются (в них MAC/hostname/username — запрет п.585).  Зависимости инжектятся (fetch, safeStorage, fs) — для тестов без Electron. 2.3.0, распил: константы/подпись/POST/привязка — server-license-core.js, экспорт/импорт — server-license-core2-230.js
// дословно; здесь activate/check/validate/deactivate, контракт доступа и API прежним (===).
const TrialSM = require('./trial-state-machine.js'); // П11 п.145: контракт доступа // 2.2.7 (пакет 5а): экспорт лицензии пишется атомарно
const Core = require('./server-license-core.js');
const { USE_SERVER_LICENSE, SERVER_URL, PUBLIC_KEY_JWK, GRACE_MS, DAY_MS } = Core;
const { OFFLINE_TOKEN_KEY, daysLeftUntil, sanitizeServerTime, cleanExpiresAt } = Core;
const { formatLicenseRemaining, resolveKeyExpiry, offlineGraceAllowsLocalBinding } = Core;
const { hasDuplicateJsonKeys, verifyOfflineToken, postJson, parseServerTsMs } = Core;
const { safeStoreRemove, serverAnswer, tokenMatchesPc, tokenKeyMatches, LICENSE_OK_REASONS } = Core; // П28MH28 (MH07)
const { sanitizedComponents, isWeakFp, isPlausibleKey } = Core;
const { exportLicenseFile, importLicenseFile } = require('./server-license-core2-230.js');
// П25CA-OG01: свежий токен из онлайн-ответа судится серверным временем того же ответа, а не локальными часами ПК (скос >12ч раньше давал bad_server_token оплаченному ключу). Нет serverTime — подписанный iat как якорь: подпись и окно exp-iat проверяет verifyOfflineToken, чужой
// и поддельный токен по-прежнему отказ. Сохранённый офлайн-токен здесь не судится — для него локальные часы + якорь в main.
function freshTokenNowMs(data, deps) {
  const st = sanitizeServerTime(data && data.serverTime);
  let payload = null;
  try {
    payload = JSON.parse(
      Buffer.from(String((data && data.token) || '').split('.')[0], 'base64url').toString('utf8'),
    );
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    /* битый токен отклонит verifyOfflineToken */
  }
  // П28JT-KE04: replay старого токена — не свежий ответ: давность окна >366 дн. или iat раньше якоря минус grace (не кап скоса, OG01 ±30 дн. живы).
  const norm = (v) => (Number.isFinite(v) ? (v >= 1e9 && v < 1e11 ? v * 1000 : v) : NaN);
  const iat = norm(payload && payload.iat);
  const exp = norm(payload && payload.exp);
  const anchor = sanitizeServerTime(deps && deps.licenseLastServerTime);
  const anchorEff = anchor === null ? null : Math.min(anchor, Date.now() + 12 * 3600000);
  if (
    (Number.isFinite(exp) && exp < Date.now() - 366 * DAY_MS) ||
    (st !== null && st < Date.now() - 366 * DAY_MS)
  )
    return null;
  if (anchorEff !== null && Number.isFinite(iat) && iat < anchorEff - GRACE_MS) return null;
  // П28OK28 (OK08): st доверяем в окне токена [iat-12ч, exp) (OG01) или
  // рядом с локальными часами; далёкий st вне окна отравлен — судим по iat.
  if (
    st !== null &&
    (!Number.isFinite(iat) ||
      Math.abs(st - Date.now()) <= 43200000 ||
      (st >= iat - 43200000 && (!Number.isFinite(exp) || st < exp)))
  )
    return st;
  if (Number.isFinite(iat) && iat >= Date.UTC(2020, 0, 1) && iat <= Date.UTC(2100, 0, 1))
    return iat;
  return Date.now();
}
function seatFieldsOf(data) {
  // П25CA-OG06: seat из ответа (уже санитизирован serverAnswer) вызывающему.
  const out = {};
  const seatOkZFH =
    data &&
    Number.isSafeInteger(data.seatUsed) &&
    data.seatUsed >= 0 &&
    Number.isSafeInteger(data.seatLimit) &&
    data.seatLimit >= 0 &&
    data.seatUsed <= data.seatLimit; // ПDH1646D16-ZFH03 пара мест согласована и здесь
  if (seatOkZFH) {
    out.seatUsed = data.seatUsed;
    out.seatLimit = data.seatLimit;
  } else if (
    data &&
    Number.isSafeInteger(data.seatUsed) &&
    data.seatUsed >= 0 &&
    !(Number.isSafeInteger(data.seatLimit) && data.seatLimit >= 0)
  )
    out.seatUsed = data.seatUsed;
  else if (
    data &&
    Number.isSafeInteger(data.seatLimit) &&
    data.seatLimit >= 0 &&
    !(Number.isSafeInteger(data.seatUsed) && data.seatUsed >= 0)
  )
    out.seatLimit = data.seatLimit;
  if (data && Number.isSafeInteger(data.resetsLeft) && data.resetsLeft >= 0 && data.resetsLeft <= 2)
    out.resetsLeft = data.resetsLeft; // ПDH1646D16-ZFH03 кап сбросов по обещанию
  return out;
}

// DH2059-J: единый словарь причин сервера. Новая причина воркера обязана попадать сюда и в HARD_DENY_REASONS (hwid-license.js), иначе опечатка в ключе перекрывает активный триал, а покупатель видит общий отказ.
const LICENSE_REASON_MESSAGES = {
  unknown_key: 'Ключ неверный, проверьте и попробуйте ещё раз',
  bad_request:
    'Ключ введён не полностью или с лишними символами: сервер отклонил его формат. Проверьте ключ посимвольно и попробуйте ещё раз.',
  bad_key_checksum:
    'Ключ введён с опечаткой: контрольная часть не совпала. Проверьте ключ посимвольно и попробуйте ещё раз.',
  unknown_status: 'Статус ключа на сервере не распознан. Напишите продавцу.',
  unknown_plan: 'Тариф ключа на сервере не распознан. Напишите продавцу.',
  resets_exhausted:
    'Перенос недоступен: бесплатные сбросы привязки за последние 12 месяцев исчерпаны (окно скользящее, не календарный год). Лицензия на этом ПК сохранена — напишите продавцу, если нужен перенос.' /* DH1806D16-ZGF01 */,
  not_active: 'Ключ сейчас не активен. Напишите продавцу.',
  already_revoked: 'Этот ключ уже аннулирован продавцом.',
  turnstile_failed: 'Проверка безопасности не пройдена. Попробуйте ещё раз.',
  weak_fingerprint:
    'Не удалось определить компьютер. Перезапустите приложение; если не помогло — напишите продавцу.', // ПDH1149D16-ZCD03 подсказка перезапуска
  server_not_configured:
    'Сервер лицензий временно недоступен. Попробуйте позже или напишите продавцу.', // ПDH1149D16-ZCD02
  revoked:
    'Этот ключ аннулирован продавцом. Если у вас есть другой, текущий ключ — введите его; нет текущего — обратитесь к продавцу.',
  bound_to_other_pc:
    'Этот ключ уже активирован на другом ПК. Для переноса деактивируйте ключ на старом ПК кнопкой «Деактивировать» на вкладке «Лицензия» и активируйте тот же ключ на новом (2 бесплатных переноса за 12 месяцев); продавцу напишите, только если старый ПК недоступен.', // П28NW28-NW04
  rate_limited: 'Слишком много попыток. Подождите 10 минут.',
  trial_expired: 'Пробный период закончился.',
  expired: 'Срок действия ключа истёк. Купите новый ключ или продлите текущий у продавца.',
  email_verification_required: 'Нужна проверка email — напишите продавцу.',
  frozen: 'Ключ временно заморожен. Напишите продавцу.', // П28NW28-NW06 причина заморозки не приписывается
  // П25CE-OS04: завершённая деактивация — честное сообщение, не общее.
  deactivated: 'Ключ деактивирован на этом ПК. Для повторной активации введите тот же ключ.',
  already_deactivated:
    'Ключ уже деактивирован на этом ПК. Для повторной активации введите тот же ключ.',
};
function licenseReasonMessage(reason, fallback) {
  // П23CM-HL02: причина от сервера — внешний ключ; прототипные ключи (constructor/__proto__) не должны отдавать функцию/объект.
  return Object.hasOwn(LICENSE_REASON_MESSAGES, reason)
    ? LICENSE_REASON_MESSAGES[reason]
    : fallback || null;
}
// П23CM-HL06: жёсткий вердикт о ключе (pro:false) против неопределённости (pro:null): rate_limited/turnstile_failed/ weak_fingerprint и любая неизвестная причина — не отказ ключа.
const VALIDATE_HARD_REASONS = new Set([
  'unknown_key',
  'bad_request',
  'bad_key_checksum',
  'unknown_status',
  'unknown_plan',
  'resets_exhausted',
  'not_active',
  'already_revoked',
  'revoked',
  'bound_to_other_pc',
  'trial_expired',
  'expired',
  'email_verification_required',
  'frozen',
  // П25CE-OS04: seat освобождён — pro:false, не неопределённость с grace.
  'deactivated',
  'already_deactivated',
]);

/** Активация PRO через сервер. Возвращает { ok, token?, message? }.
 * CJ03: токен НЕ пишет сам модуль — пишет вызывающий после принятия
 * вердикта; поздний ответ после таймаута вызывающего store не трогает. */
async function activateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  if (!isPlausibleKey(key))
    return {
      ok: false,
      reason: 'unknown_key',
      message: 'Ключ неверный, проверьте и попробуйте ещё раз',
    };
  // CJ19: нет отпечатка — честный weak, не server_unreachable/fallback.
  if (isWeakFp(fingerprint))
    return { ok: false, reason: 'weak_fingerprint', message: 'Не удалось определить компьютер.' };
  let data;
  try {
    data = serverAnswer(
      await postJson(deps, '/license/activate', {
        key: key.trim(), // KA06-230
        fingerprint: fingerprint.fingerprint,
        components: sanitizedComponents(fingerprint),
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
    return {
      ok: false,
      reason: data.reason || 'unknown',
      message: licenseReasonMessage(data.reason, 'Не удалось активировать ключ.'),
      keyExpiresAt: cleanExpiresAt(data.expiresAt),
    };
  }
  const freshNow = freshTokenNowMs(data, deps); // П25CA-OG01 + П28JT-KE04
  if (freshNow === null)
    return {
      ok: false,
      reason: 'stale_server_token',
      message: 'Сервер вернул устаревший токен. Попробуйте ещё раз.',
    };
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, freshNow);
  if (!v.valid && v.reason === 'expired')
    return {
      ok: false,
      reason: 'expired',
      message: 'Срок действия ключа истёк. Купите новый ключ или продлите текущий у продавца.',
      keyExpiresAt: v.payload ? v.payload.expiresAt : null,
      daysLeft: 0,
      plan: v.payload ? v.payload.plan : 'pro',
    };
  if (
    !v.valid ||
    !tokenMatchesPc(v.payload, fingerprint) ||
    !tokenKeyMatches(v.payload, key, deps, true) /* П25CL-PO03 */
  )
    return {
      ok: false,
      reason: 'bad_server_token',
      message: 'Сервер вернул повреждённый токен. Попробуйте ещё раз.',
    };
  // Срок ключа — из подписанного токена; ответ сервера только запасной и только конечный (мусор не превращается в бессрочность). GC13-230: срок — только из подписанного токена, не из ответа.
  const keyExpiresAt = v.payload.expiresAt !== undefined ? v.payload.expiresAt : null;
  // ПAN3-230: живой grace токена не продлевает истёкший ключ, план — из подписанного токена, не из неподписанного поля ответа.
  const plan = v.payload.plan || 'pro';
  if (keyExpiresAt !== null && freshNow >= keyExpiresAt) {
    // DH1544-JL09: граница истечения едина (>=), как resolve/format и токен
    return {
      ok: false,
      reason: 'expired',
      message: 'Срок действия ключа истёк. Купите новый ключ или продлите текущий у продавца.',
      keyExpiresAt,
      daysLeft: 0,
      plan,
    };
  }
  return {
    ok: true,
    token: data.token,
    plan,
    keyExpiresAt,
    daysLeft: daysLeftUntil(keyExpiresAt, freshNow),
    serverTime: sanitizeServerTime(data.serverTime),
    ...seatFieldsOf(data),
  };
}

/** Проверка при запуске: сначала офлайн-токен, потом онлайн-валидация.
 * ВАЖНО: expiresAt токена (payload.exp) — это конец 14-дневного офлайн-grace,
 * а НЕ срок ключа. Срок ключа — keyExpiresAt (payload.expiresAt / ответ
 * сервера); для бессрочных ключей — null. */
async function checkLicenseAtStartup(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { source: 'local', pro: null }; // локальный режим — решает main.js
  // ПDK1-230 (DK04): бросающий storage (диск/битый store) — как отсутствие токена, а не исключение из проверки при запуске.
  let stored = null;
  try {
    stored = deps.safeStorage.get(OFFLINE_TOKEN_KEY);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    stored = null;
  }
  // GX03-230: слабый отпечаток (weak/нет компонентов) офлайн-токен не оживляет по одному совпадению общего хэша.
  // П26DX-230 TK11-0326: офлайн-токен при запуске проверяется эффективным
  // временем (серверный якорь с капом now+12ч), не сырыми часами ПК.
  const effNow230 = Math.max(
    Date.now(),
    Math.min(
      sanitizeServerTime(deps && deps.licenseLastServerTime) || 0,
      Date.now() + 12 * 3600000,
    ),
  );
  if (stored && !isWeakFp(fingerprint)) {
    const v = verifyOfflineToken(stored, deps.publicKeyJwk || PUBLIC_KEY_JWK, effNow230);
    if (
      v.valid &&
      tokenMatchesPc(v.payload, fingerprint) &&
      tokenKeyMatches(v.payload, key, deps)
    ) {
      const keyExpiresAt =
        v.payload.expiresAt !== undefined && v.payload.expiresAt !== null
          ? v.payload.expiresAt
          : null;
      // Ключ истёк, а grace ещё жив — Pro нет: grace не продлевает ключ.
      if (keyExpiresAt !== null && effNow230 >= keyExpiresAt) {
        // П26DX-230 TK11-0326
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
        daysLeft: daysLeftUntil(keyExpiresAt, effNow230), // П26DX-230 TK11-0326
      };
    }
  }
  if (!key) return { source: 'none', pro: false };
  if (!isPlausibleKey(key)) return { source: 'none', pro: false, reason: 'unknown_key' };
  if (isWeakFp(fingerprint)) return { source: 'none', pro: null, reason: 'weak_fingerprint' };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/validate', {
        key: key.trim(), // KA06-230
        fingerprint: fingerprint.fingerprint,
        components: sanitizedComponents(fingerprint),
      }),
    );
    // ПDA1046D15-YP01: неопределённость при старте — pro:null, как
    // validateLicenseOnline (HL06), а не жёсткий отказ ключа.
    if (!data) return { source: 'offline_no_token', pro: null, reason: 'server_unreachable' };
    if (data.ok && !data.token) return { source: 'server', pro: null, reason: 'bad_server_token' };
    if (data.ok && data.token) {
      // Подпись и привязка к ПК — ДО сохранения: битый ответ не затирает честный токен и не даёт Pro.
      const freshNow = freshTokenNowMs(data, deps); // П25CA-OG01 + П28JT-KE04
      if (freshNow === null) return { source: 'server', pro: null, reason: 'stale_server_token' };
      const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, freshNow);
      if (!v.valid && v.reason === 'expired')
        return {
          source: 'server',
          pro: false,
          reason: 'expired',
          keyExpiresAt: v.payload ? v.payload.expiresAt : null,
          daysLeft: 0,
        };
      if (
        !v.valid ||
        !tokenMatchesPc(v.payload, fingerprint) ||
        !tokenKeyMatches(v.payload, key, deps, true) /* П25CL-PO03 */
      ) {
        return { source: 'server', pro: null, reason: 'bad_server_token' }; // ПDA1046D15-YP01 как validate
      }
      // GC13-230: срок — только из подписанного токена.
      const keyExpiresAt = v.payload.expiresAt !== undefined ? v.payload.expiresAt : null;
      if (keyExpiresAt !== null && freshNow >= keyExpiresAt) {
        return { source: 'server', pro: false, reason: 'expired', keyExpiresAt, daysLeft: 0 };
      }
      return {
        source: 'server',
        pro: true,
        token: data.token,
        plan: v.payload.plan || 'pro',
        keyExpiresAt,
        daysLeft: daysLeftUntil(keyExpiresAt, freshNow),
        serverTime: sanitizeServerTime(data.serverTime),
        ...seatFieldsOf(data),
      };
    }
    const reasonYP01 =
      typeof data.reason === 'string' ? data.reason.trim().toLowerCase() : data.reason;
    return {
      source: 'server',
      // ПDA1046D15-YP01: rate_limited/turnstile_failed/weak_fingerprint
      // и будущая неизвестная причина — неопределённость, не отказ.
      pro: VALIDATE_HARD_REASONS.has(reasonYP01) ? false : null,
      reason: data.reason || 'unknown',
      keyExpiresAt: cleanExpiresAt(data.expiresAt),
    };
  } catch (_e) {
    // Нет сети и нет живого токена — PRO недоступен, Free-режим, данные целы.
    return { source: 'offline_no_token', pro: null, reason: 'server_unreachable' }; // ПDA1046D15-YP01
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
  if (!isPlausibleKey(key)) return { pro: false, reason: 'unknown_key' };
  if (isWeakFp(fingerprint)) return { pro: null, reason: 'weak_fingerprint' };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/validate', {
        key: key.trim(), // KA06-230
        fingerprint: fingerprint && fingerprint.fingerprint,
        components: sanitizedComponents(fingerprint),
      }),
    );
    if (!data) return { pro: null, reason: 'server_unreachable' };
    // CJ15: ok без токена — та же неопределённость, что в activate.
    if (data.ok && !data.token) return { pro: null, reason: 'bad_server_token' };
    if (data.ok && data.token) {
      const freshNow = freshTokenNowMs(data, deps); // П25CA-OG01 + П28JT-KE04
      if (freshNow === null) return { pro: null, reason: 'stale_server_token' };
      const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, freshNow);
      if (!v.valid && v.reason === 'expired')
        return {
          pro: false,
          reason: 'expired',
          keyExpiresAt: v.payload ? v.payload.expiresAt : null,
          daysLeft: 0,
        };
      if (
        !v.valid ||
        !tokenMatchesPc(v.payload, fingerprint) ||
        !tokenKeyMatches(v.payload, key, deps, true) /* П25CL-PO03 */
      ) {
        return { pro: null, reason: 'bad_server_token' };
      }
      // GC13-230: срок — только из подписанного токена.
      const keyExpiresAt = v.payload.expiresAt !== undefined ? v.payload.expiresAt : null;
      // ПAN3-230: истёкший ключ не даёт Pro даже при живом grace токена.
      if (keyExpiresAt !== null && freshNow >= keyExpiresAt) {
        return { pro: false, reason: 'expired', keyExpiresAt, daysLeft: 0 };
      }
      return {
        source: 'server',
        pro: true,
        token: data.token,
        plan: v.payload.plan || 'pro',
        keyExpiresAt,
        daysLeft: daysLeftUntil(keyExpiresAt, freshNow), // KA03-230: контракт доступа питается этим полем
        serverTime: sanitizeServerTime(data.serverTime),
        ...seatFieldsOf(data),
      };
    }
    const reason = typeof data.reason === 'string' ? data.reason.trim().toLowerCase() : data.reason;
    return {
      // П23CM-HL06: неизвестная/неопределённая причина — pro:null.
      pro: VALIDATE_HARD_REASONS.has(reason) ? false : null,
      reason: data.reason || 'unknown',
      keyExpiresAt: cleanExpiresAt(data.expiresAt),
    };
  } catch (_e) {
    return { pro: null, reason: 'server_unreachable' };
  }
}

/** Деактивация этого ПК через сервер (тратит 1 из 2 сбросов за 12 месяцев). П28NW28-NW05 */
async function deactivateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  if (!isPlausibleKey(key)) return { ok: false, reason: 'unknown_key' };
  if (isWeakFp(fingerprint)) return { ok: false, reason: 'weak_fingerprint' };
  try {
    const data = serverAnswer(
      await postJson(deps, '/license/deactivate', {
        key: key.trim(), // KA06-230
        fingerprint: fingerprint.fingerprint,
        components: sanitizedComponents(fingerprint),
      }),
      'deactivate', // П25CT-QI03
    );
    if (!data) return { ok: false, reason: 'server_unreachable' };
    // EU11-230: противоречивое ok:true+revoked токен не сносит; ответ приводится к {ok, reason, message}, лишние поля вызывающему не уходят.
    const hardReason =
      [
        'revoked',
        'expired',
        'frozen',
        'bound_to_other_pc',
        'unknown_key',
        'bad_key_checksum',
        'unknown_status',
        'unknown_plan',
        'not_active' /* DH1806D16-ZGF01 resets_exhausted — отказ в переносе, не недействительность: токен не сносится */,
        'already_revoked',
        // DH1009-EL08: тот же словарь, что serverAnswer/HARD_DENY.
        'email_verification_required',
        'trial_expired',
      ].includes(data.reason) ||
      // П27FG-VY09: честный ok:false/deactivated — жёсткий вердикт
      // сервера (словарь OS04), офлайн-токен сносится, как при
      // revoked. ok:true/deactivated на этом endpoint — успех ниже,
      // already_deactivated — идемпотентный успех (OE04).
      (data.reason === 'deactivated' && data.ok === false);
    // П25BZ-OE04: already_deactivated — идемпотентный успех даже при ok:false: отвязка уже выполнена, токен удаляется, второй сброс вызывающий по этому результату не списывает (reason назван честно).
    const alreadyDeactivated = data.reason === 'already_deactivated' && !data.contradictory;
    const ok =
      (data.ok === true && !hardReason && data.reason !== 'resets_exhausted') ||
      alreadyDeactivated; /* DH1806D16-ZGF01 противоречивое ok+resets_exhausted деактивацией не является */
    // GX06-230: токен не удалился локально — деактивация не ok, иначе UI врёт, а офлайн-токен продолжает давать Pro. П25CE-OS06: вызывающий различает подтверждённую отвязку и отказ.
    if (ok && !safeStoreRemove(deps))
      return {
        ok: false,
        reason: 'token_remove_failed',
        serverDeactivated: true,
        deactivationReason: data.reason || null,
      };
    // ПJL-230 (JL12): честный жёсткий отказ (unknown_key/revoked/…) при деактивации тоже сносит офлайн-токен — иначе Pro жил офлайн после явной деактивации. Противоречивый ok:true+hard (EU11) и rate_limited/unreachable токен не трогают.
    // KA04-230: unknown_key (опечатка) токен не сносит; revoked/expired — сносит.
    if (
      !ok &&
      hardReason &&
      data.reason !== 'unknown_key' &&
      data.reason !== 'bad_key_checksum' &&
      !data.contradictory &&
      !safeStoreRemove(deps)
    )
      return {
        ok: false,
        reason: 'token_remove_failed',
        serverDeactivated: false,
        deactivationReason: data.reason || null,
      };
    return {
      ok,
      reason: data.reason || null,
      resetsLeft:
        Number.isSafeInteger(data.resetsLeft) && data.resetsLeft >= 0 && data.resetsLeft <= 2
          ? data.resetsLeft
          : null, // ПDH1646D16-ZFH03
      // DH2059-J: честная причина покупателю (resets_exhausted и др.), а не общее «сервер не подтвердил» в main.
      message: alreadyDeactivated
        ? 'Ключ уже был деактивирован на этом ПК — локальный токен удалён.'
        : ok
          ? null
          : licenseReasonMessage(data.reason, null), // П25BZ-OE04
    };
  } catch (_e) {
    return { ok: false, reason: 'server_unreachable' };
  }
}

// П11 п.145: результат проверки лицензии -> вход JSON-контракта доступа. Неопределённость (server_unreachable без токена, битый токен, неизвестная причина) — certainty 'uncertain', Pro не даёт; живой офлайн-токен — 'offline', ответ сервера — 'confirmed'.
function licenseAccessInput(check) {
  const c = {};
  for (const k of ['pro', 'reason', 'source', 'daysLeft']) {
    try {
      c[k] = check == null ? undefined : check[k];
    } catch (_e) {
      c[k] = undefined;
    }
  } /* DH2306D16-ZKE03 бросающий геттер — неопределённость, не бросок */
  const reason =
    typeof c.reason === 'string' ? c.reason.trim().toLowerCase() || null : c.reason || null;
  // EU10/GC25/DH2059-J: pro:true вместе с любой причиной отказа или неопределённости (revoked, bad_server_token, weak_fingerprint, rate_limited и любая будущая причина воркера) — противоречие, а не подтверждённая лицензия. Подтверждение — pro без причины.
  // П28MH28/OK28: ok-причины — единый словарь ядра LICENSE_OK_REASONS (включая trial_active), как в serverAnswer.
  if (c.pro === true && reason && !LICENSE_OK_REASONS.includes(reason)) {
    return {
      state:
        reason === 'expired'
          ? 'license_expired'
          : reason === 'bound_to_other_pc'
            ? 'license_bound_other_pc'
            : ['revoked', 'already_revoked'].includes(reason)
              ? 'license_revoked'
              : reason === 'frozen'
                ? 'license_frozen'
                : ['deactivated', 'already_deactivated'].includes(reason)
                  ? 'license_deactivated'
                  : ['resets_exhausted', 'email_verification_required', 'trial_expired'].includes(
                        reason,
                      )
                    ? 'license_blocked'
                    : 'unknown',
      certainty: 'uncertain',
      reason,
      daysLeft: 0,
    };
  }
  if (c.pro === true) {
    // ПDK5-230 (DK17): confirmed — только ответ сервера, offline — только подписанный офлайн-токен. Неизвестный/отсутствующий source при pro:true — неопределённость, а не подтверждённая лицензия.
    if (c.source !== 'server' && c.source !== 'offline_token') {
      return {
        state: 'unknown',
        certainty: 'uncertain',
        reason: reason || 'license-uncertain',
        daysLeft: null,
      };
    }
    // ПDA1046D15-YP10 (класс): daysLeft числовой строкой — тот же
    // остаток, как в путях сроков; явный null по-прежнему бессрочный.
    const daysLeftYP =
      typeof c.daysLeft === 'string' && /^-?\d+(\.\d+)?$/.test(c.daysLeft.trim())
        ? Number(c.daysLeft.trim())
        : c.daysLeft;
    // ПDA1046D15-YP07: pro:true с daysLeft<=0 — противоречие, а не
    // подтверждённая активная лицензия; uncertain не перекрывает
    // живой триал в контракте.
    if (!Number.isFinite(daysLeftYP) ? c.daysLeft !== null : daysLeftYP <= 0) {
      // П28NW28-NW03 битый/отсутствующий остаток — не подтверждённое истечение
      return {
        state: Number.isFinite(daysLeftYP) ? 'license_expired' : 'unknown',
        certainty: 'uncertain',
        reason: reason || (Number.isFinite(daysLeftYP) ? 'expired' : 'license-uncertain'),
        daysLeft: 0,
      };
    }
    return {
      state: c.source === 'offline_token' ? 'license_offline_grace' : 'license_active',
      certainty: c.source === 'offline_token' ? 'offline' : 'confirmed',
      reason: reason,
      daysLeft: Number.isFinite(daysLeftYP)
        ? Math.min(
            3660,
            Math.max(0, Math.ceil(daysLeftYP)),
          ) /* П26EC-UB10 полдня остатка — не ноль */
        : null,
      perpetual: c.daysLeft === null, // KA02-230: явный null = бессрочный, отсутствие поля — нет
    };
  }
  if (c.pro === false) {
    // KA34/DH2059-J: unknown_key и опечатка bad_key_checksum, а также нераспознанные статус/тариф — подтверждённый отказ лицензии:
    // free, активный триал не перекрыт, локальный fallback запрещён
    // классификацией HARD_DENY_REASONS.
    if (
      reason === 'unknown_key' ||
      reason === 'bad_key_checksum' ||
      reason === 'unknown_status' ||
      reason === 'unknown_plan'
    )
      return { state: 'free', certainty: 'confirmed', reason: reason, daysLeft: null };
    if (reason === 'expired')
      return { state: 'license_expired', certainty: 'confirmed', reason: reason, daysLeft: 0 };
    // DH2249-AL02: already_revoked/not_active — подтверждённый
    // сервером отказ, а не unknown/uncertain.
    if (reason === 'not_active')
      return { state: 'free', certainty: 'confirmed', reason: reason, daysLeft: null };
    // П26EL-VB09: заморозка, деактивация и блокировка — своими
    // именами, не отзывом и не unknown с победой триала.
    if (
      reason === 'frozen' ||
      reason === 'deactivated' ||
      reason === 'already_deactivated' ||
      reason === 'resets_exhausted' ||
      reason === 'email_verification_required' ||
      reason === 'trial_expired'
    )
      return {
        state:
          reason === 'frozen'
            ? 'license_frozen'
            : reason === 'deactivated' || reason === 'already_deactivated'
              ? 'license_deactivated'
              : 'license_blocked',
        certainty: c.source === 'offline_token' ? 'uncertain' : 'confirmed',
        reason: reason,
        daysLeft: null,
      };
    if (reason === 'revoked' || reason === 'already_revoked')
      // GC25-230: отзыв подтверждает только сервер, не офлайн-токен.
      return {
        state: 'license_revoked',
        certainty: c.source === 'offline_token' ? 'uncertain' : 'confirmed',
        reason: reason,
        daysLeft: null,
      };
    if (reason === 'bound_to_other_pc')
      return {
        state: 'license_bound_other_pc',
        // GX21-230: привязка по офлайн-токену — локальное сравнение,
        // не подтверждённый сервером вердикт (как revoked, GC25).
        certainty: c.source === 'offline_token' ? 'uncertain' : 'confirmed',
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
  /* DH0126D17-ZLS04: поля триала снимаются один раз безопасно: бросающий
     геттер (state/proAllowed/daysLeft/…) — неопределённость без Pro,
     а не бросок наружу; spread чужого объекта геттеры не дёргает. */
  let normTrial = null;
  if (trial && typeof trial === 'object') {
    normTrial = {};
    for (const k of ['proAllowed', 'daysLeft', 'state', 'detail', 'reason', 'certainty']) {
      try {
        normTrial[k] = trial[k];
      } catch (_e) {
        normTrial[k] = undefined;
      }
    }
  } else {
    normTrial = trial || null; // DH2059-J: триал в обеих формах
  }
  // DH1804D16-ZGE07: proAllowed судится едино во всех формах триала:
  // явный запрет признанной строковой/числовой формы не перекрывается
  // состоянием, признанное разрешение — разрешение, непризнанная
  // форма — неопределённость без Pro, а не вывод из состояния.
  if (normTrial && typeof normTrial === 'object' && normTrial.proAllowed !== undefined) {
    const pa = normTrial.proAllowed;
    const paNorm =
      pa === true || pa === 1
        ? true
        : pa === false || pa === 0
          ? false
          : typeof pa === 'string' &&
              ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
                pa.trim().toLowerCase(),
              )
            ? true
            : typeof pa === 'string' &&
                [
                  'false',
                  '0',
                  'no',
                  'n',
                  'off',
                  'disabled',
                  'нет',
                  'не',
                  'выкл',
                  'выключено',
                ].includes(pa.trim().toLowerCase())
              ? false
              : null;
    normTrial = { ...normTrial, proAllowed: paNorm };
  }
  // ПDA1046D15-YP10: строка дней нормализуется ДО вывода proAllowed.
  if (
    normTrial &&
    typeof normTrial.daysLeft === 'string' &&
    /^-?\d+(\.\d+)?$/.test(normTrial.daysLeft.trim())
  )
    normTrial = { ...normTrial, daysLeft: Number(normTrial.daysLeft.trim()) };
  const ACCESS_TO_TRIAL = {
    trial_active: 'TRIAL_ACTIVE',
    trial_grace: 'TRIAL_GRACE',
    trial_expired: 'TRIAL_EXPIRED',
    trial_duplicate: 'TRIAL_DENIED_DUPLICATE',
    trial_revoked: 'TRIAL_REVOKED',
    free: 'NO_TRIAL',
    unknown: 'NETWORK_ERROR',
  };
  if (normTrial && typeof normTrial.state === 'string') {
    // П28OK28 (OK07, класс GX01): регистр/пробелы состояния — как причины.
    const s = normTrial.state.trim().toLowerCase();
    normTrial = { ...normTrial, state: Object.hasOwn(ACCESS_TO_TRIAL, s) ? s : s.toUpperCase() };
  }
  // П23CM-HL02: состояние триала — внешний ключ, только hasOwn.
  if (normTrial && Object.hasOwn(ACCESS_TO_TRIAL, normTrial.state)) {
    const state = ACCESS_TO_TRIAL[normTrial.state];
    normTrial = {
      state,
      daysLeft: normTrial.daysLeft,
      detail: normTrial.detail || normTrial.reason || null,
      certainty: normTrial.certainty,
      /* П26EC-UB02 явный proAllowed:false побеждает вывод из состояния */
      proAllowed:
        normTrial.proAllowed === false || normTrial.proAllowed === null /* DH1804D16-ZGE07 */
          ? false
          : normTrial.proAllowed === true ||
            // П23BN-FT02: grace с daysLeft=0 легитимен, активному дни нужны.
            state === 'TRIAL_GRACE' ||
            (state === 'TRIAL_ACTIVE' &&
              Number.isFinite(normTrial.daysLeft) &&
              normTrial.daysLeft > 0),
    };
  }
  // ПDA1046D15-YP10: daysLeft строкой — тот же триал, не free.
  if (
    normTrial &&
    typeof normTrial.daysLeft === 'string' &&
    /^-?\d+(\.\d+)?$/.test(normTrial.daysLeft.trim())
  ) {
    normTrial = { ...normTrial, daysLeft: Number(normTrial.daysLeft.trim()) };
    if (
      normTrial.state === 'TRIAL_ACTIVE' &&
      normTrial.proAllowed === undefined &&
      normTrial.daysLeft > 0
    )
      normTrial = { ...normTrial, proAllowed: true };
  }
  const KNOWN_TRIAL_STATES = [
    // П23CM-HL02: неизвестное состояние — unknown, не free
    'TRIAL_ACTIVE',
    'TRIAL_GRACE',
    'TRIAL_EXPIRED',
    'TRIAL_DENIED_DUPLICATE',
    'TRIAL_REVOKED',
    'NO_TRIAL',
    'NETWORK_ERROR',
  ];
  if (
    normTrial &&
    typeof normTrial.state === 'string' &&
    !KNOWN_TRIAL_STATES.includes(normTrial.state)
  )
    normTrial = { state: 'NETWORK_ERROR', daysLeft: null, proAllowed: false };
  return TrialSM.buildAccessContract({
    license: lic, // ПDH1646D16-ZFH04 причина free (unknown_key и др.) переживает контракт; триал выше по приоритету в buildAccessContract
    trial: normTrial,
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
  offlineGraceAllowsLocalBinding,
  sanitizeServerTime,
  tokenMatchesPc,
  tokenKeyMatches, // П24BA-MC01: main вызывает serverLicense.tokenKeyMatches
  isWeakFp, // DH1009-EL03: гейт слабости для licenseState в main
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
  hasDuplicateJsonKeys, // ПJL-230 (JL13): общий сканер для trial-токена
  parseServerTsMs, // П28JT-KE01/KE02
};
