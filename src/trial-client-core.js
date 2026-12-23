// trial-client-core.js — 2.3.0, распил порция 16: константы,
// UI-тексты, форматирование срока, проверка подписи токена,
// отпечаток, POST на Worker, хранилище и tombstone вынесены
// дословно из trial-client.js (1062 строки) ради ratchet ≤600,
// без изменения поведения. Одним новым модулем оба ≤600
// влезают, второй не нужен. trial-client.js реэкспортирует
// публичный API прежним (===); внутренние хелперы — только для
// пары модулей, в публичный API не добавляются.
const crypto = require('node:crypto');
const sm = require('./trial-state-machine');
// KO-230 ratchet: UI-тексты/statusText — в trial-state-machine-core.
const { TRIAL_UI_TEXTS, formatDaysLeft, statusText } = require('./trial-state-machine-core.js');
// ПJL-230 (JL13): тот же сканер дублей JSON-ключей, что лицензия
// (DZ08), без второй копии; server-license раньше в startup/asar.
const { hasDuplicateJsonKeys } = require('./server-license-v2.js');
const {
  tokenComponentsConsistent,
  tokenComponentsWellFormed,
  parseServerTsMs,
} = require('./server-license-core.js'); // ПDH1149D16-ZCD01
// 2.3.4: сеть триала (URL Worker, гейт хоста, POST) — в
// trial-client-net.js, здесь реэкспорт прежним (===).
const { TRIAL_WORKER_URL, postTrial } = require('./trial-client-net.js');
const PUBLIC_KEY_JWK =
  '{"kty":"OKP","crv":"Ed25519","x":"jL1r68UXkGGMEADY2uGxpSoNP35H3N4FuqsOD5zCqM0","kid":"ed25519-1"}'; // публичный ключ (JSON-СТРОКА, не секрет); kid закреплён (ПЛИЦМАКС-230)
function b64urlToBuffer(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

// verifyTrialToken → {valid,payload}: подпись Ed25519 + endsAt/graceEndsAt.
function verifyTrialToken(token, publicKeyJwk, expectedFingerprint, nowMs, opts) {
  if (!token || typeof token !== 'string') return { valid: false, payload: null };
  // EX13: кап длины — подписанный токен на 500 КБ не парсится каждый раз.
  if (token.length > 4096) return { valid: false, payload: null };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, payload: null };
  // EX12: только каноническая base64url-форма сегментов: доклеенный
  for (const part of parts) {
    if (!/^[A-Za-z0-9_-]+$/.test(part)) return { valid: false, payload: null };
    if (b64urlToBuffer(part).toString('base64url') !== part) return { valid: false, payload: null };
  }
  try {
    const payloadText = b64urlToBuffer(parts[0]).toString('utf8');
    // ПJL-230 (JL13): дубли JSON-ключей в payload — не last-wins.
    if (hasDuplicateJsonKeys(payloadText)) return { valid: false, payload: null };
    const payload = JSON.parse(payloadText);
    // ПAN5-230: ключ — и JSON-строка, и JWK-объект (как в server-license).
    const jwk = typeof publicKeyJwk === 'string' ? JSON.parse(publicKeyJwk) : publicKeyJwk;
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!ok) return { valid: false, payload: null };
    /* DH0126D17-ZLS09 sweep: claims триал-токена — тот же allowlist, что
       лицензия: лишние email/key в подписанном токене не проходят. */
    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      Object.keys(payload).some(
        (k) =>
          ![
            'typ',
            'aud',
            'kid',
            'plan',
            'alg',
            'fingerprint',
            'hwidHash',
            'components',
            'issuedAt',
            'endsAt',
            'graceEndsAt',
            'exp',
            'nbf',
          ].includes(k),
      )
    ) {
      return { valid: false, payload: null };
    }
    // DZ02: typ/aud/kid/plan именно триальные; DZ12: fingerprint и
    if (
      payload.typ !== 'trial' ||
      payload.aud !== 'blitz-stats-trial' ||
      payload.plan !== 'trial' ||
      typeof payload.kid !== 'string' ||
      !payload.kid ||
      (jwk?.kid && payload.kid !== jwk.kid) ||
      (payload.alg !== undefined && payload.alg !== 'Ed25519') ||
      (payload.fingerprint &&
        payload.hwidHash &&
        String(payload.fingerprint).toLowerCase() !== String(payload.hwidHash).toLowerCase())
    ) {
      return { valid: false, payload: null };
    }
    // П27FG-VY07: epoch-секунды в подписанном токене — тот же момент,
    // что миллисекунды (как expiresAt лицензии VA03): нормализуем все
    // временные claims до проверок и отдаём вызывающему в мс.
    const normSec = (v) => (Number.isFinite(v) && v >= 1e9 && v < 1e11 ? v * 1000 : v);
    payload.issuedAt = normSec(payload.issuedAt);
    payload.endsAt = normSec(payload.endsAt);
    payload.graceEndsAt = normSec(payload.graceEndsAt);
    if (payload.exp !== undefined)
      payload.exp = normSec(
        payload.exp,
      ); /* DH1839D16-ZGQ02 claims exp/nbf — тем же разбором секунд */
    if (payload.nbf !== undefined) payload.nbf = normSec(payload.nbf); /* DH1839D16-ZGQ02 */
    const { issuedAt, endsAt, graceEndsAt } = payload;
    if (![issuedAt, endsAt, graceEndsAt].every(Number.isFinite)) {
      return { valid: false, payload: null };
    }
    const SKEW_MS = 12 * 60 * 60 * 1000;
    // ПAN5-230: сохранённый токен «из будущего» ещё не выдан — не действует.
    const nowRef = Number.isFinite(nowMs) ? nowMs : Date.now();
    // CJ09: свежий ответ капится 14д (откат часов ПК переживается,
    // П25CA-OG02: свежий подписанный ответ сервера не капится скосом
    // локальных часов (часы назад >14д раньше убивали только что выданный
    // триал): окно endsAt-issuedAt и привязка к ПК ниже — настоящие
    // границы, плюс разумные пределы дат. Сохранённый токен из будущего
    // по-прежнему не действует (кап SKEW_MS без allowFutureIssued).
    if (issuedAt < Date.UTC(2020, 0, 1) || issuedAt > Date.UTC(2100, 0, 1)) {
      return { valid: false, payload: null };
    }
    const futureLimit = opts?.allowFutureIssued ? Infinity : SKEW_MS;
    if (issuedAt > nowRef + futureLimit) {
      return { valid: false, payload: null };
    }
    if (endsAt <= issuedAt || endsAt - issuedAt > sm.TRIAL_DAYS * sm.DAY_MS + SKEW_MS) {
      return { valid: false, payload: null };
    }
    if (
      graceEndsAt < endsAt ||
      graceEndsAt - endsAt > sm.TRIAL_OFFLINE_GRACE_DAYS * sm.DAY_MS + SKEW_MS
    ) {
      return { valid: false, payload: null };
    }
    // П24BM-NM02: скос один раз — остаток с льготой от текущего момента
    // не шире 3+2 дня плюс скос (allowFutureIssued судит evaluateTrial).
    const graceCapMs = (sm.TRIAL_DAYS + sm.TRIAL_OFFLINE_GRACE_DAYS) * sm.DAY_MS + SKEW_MS;
    if (!opts?.allowFutureIssued && graceEndsAt - nowRef > graceCapMs)
      return { valid: false, payload: null };
    if (
      (payload.exp !== undefined &&
        (!Number.isFinite(payload.exp) || Math.abs(payload.exp - graceEndsAt) > SKEW_MS)) ||
      (payload.nbf !== undefined &&
        (!Number.isFinite(payload.nbf) ||
          payload.nbf > Math.max(nowRef, opts?.allowFutureIssued ? issuedAt : 0) + SKEW_MS))
    )
      return {
        valid: false,
        payload: null,
      }; /* DH1839D16-ZGQ02 exp воркера = graceEndsAt: exp в прошлом при живой льготе и nbf из будущего — несогласованный токен; истёкший целиком судит evaluateTrial */
    // ПТРИАЛ230: токен привязан к ПК. Без ожидаемого отпечатка или при
    // ПDK2-230 (DK05): привязка обязательна — токен без fingerprint/
    // ПAN5-230: fingerprint:'' — битая привязка, а не «без привязки для
    {
      // KO08-230: присутствующий fingerprint обязан быть 64-hex;
      // fallback на hwidHash — только при отсутствии поля.
      const boundTo =
        payload.fingerprint !== undefined && payload.fingerprint !== null
          ? payload.fingerprint
          : payload.hwidHash;
      if (typeof boundTo !== 'string' || !/^[0-9a-f]{64}$/i.test(boundTo)) {
        return { valid: false, payload: null };
      }
      // П25BZ-OE02: отпечаток и компоненты одного токена согласованы,
      // компоненты — только хэши известных полей (как лицензия OE01/OE09).
      if (!tokenComponentsWellFormed(payload.components)) {
        // ПDH1149D16-ZCD01 сырые компоненты — битый токен
        return { valid: false, payload: null };
      }
      // DH1804D16-ZGE03: компоненты токена — идентичность только при
      // >=2 настоящих ядрах; пустой/одноядерный/fallback-only набор и
      // константа пустого набора без компонентов — битый токен, а
      // слабый ожидаемый отпечаток (weak-флаг или <2 настоящих ядер в
      // компонентах) триал не оживляет ни в одной форме.
      const FingerprintZGE = require('./fingerprint.js');
      if (
        (payload.components !== undefined &&
          FingerprintZGE.realCoreCount(payload.components) < 2) ||
        boundTo.toLowerCase() === FingerprintZGE._combinedHash({})
      ) {
        return { valid: false, payload: null };
      }
      if (
        expectedFingerprint &&
        typeof expectedFingerprint === 'object' &&
        (expectedFingerprint.weak === true ||
          (expectedFingerprint.components &&
            typeof expectedFingerprint.components === 'object' &&
            Object.keys(expectedFingerprint.components).length > 0 &&
            FingerprintZGE.realCoreCount(expectedFingerprint.components) < 2))
      ) {
        return { valid: false, payload: null };
      }
      const boundEffZCD =
        payload.components !== undefined && !tokenComponentsConsistent(boundTo, payload.components)
          ? require('./fingerprint.js')._combinedHash(payload.components).toLowerCase()
          : boundTo; // ПDH1149D16-ZCD01 дрейф/серверная идентичность: эффективная привязка — подписанные компоненты
      const expectedHash =
        typeof expectedFingerprint === 'string'
          ? expectedFingerprint
          : expectedFingerprint?.fingerprint;
      // П29OZ29 (OZ06): текущий отпечаток с компонентами, не сходя-
      // щимися с его хэшем, токен не оживляет даже по точному хэшу.
      if (
        expectedFingerprint &&
        typeof expectedFingerprint === 'object' &&
        expectedFingerprint.components &&
        Object.keys(expectedFingerprint.components).length > 0 &&
        !tokenComponentsConsistent(expectedHash, expectedFingerprint.components)
      ) {
        return { valid: false, payload: null };
      }
      const exact =
        !!expectedHash && String(expectedHash).toLowerCase() === boundEffZCD.toLowerCase(); // ПDH1149D16-ZCD01
      // ПAN5-230: замена 1 компонента переживается по 2-of-3, если
      let byComponents = false;
      if (!exact && payload.components && expectedFingerprint?.components) {
        try {
          // DH1009-EL07 + DH1804D16-ZGE03: один хэш x3 и заглушки —
          // не 2-of-3, настоящие ядра каноном fingerprint.
          byComponents =
            require('./fingerprint.js').realCoreCount(payload.components) >= 2 &&
            require('./fingerprint.js').realCoreCount(expectedFingerprint.components) >= 2 &&
            require('./fingerprint.js').matchFingerprints(
              { components: payload.components },
              { components: expectedFingerprint.components },
            ).match;
        } catch {
          byComponents = false;
        }
      }
      if (!exact && !byComponents) return { valid: false, payload: null };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, payload: null };
  }
}

// DH1354D16-ZDS01: сохранённый токен судится эффективным временем
// серверного якоря (как getStatus), а не сырыми часами ПК: часы позади
// сервера при выдаче не гасят живой триал в check/start/badOk. Якорь
// правдоподобен по канону evaluateTrial (скос до 90 дней).
function verifyStoredTrialToken(deps, stored, expectedFingerprint, now) {
  const jwk = deps?.publicKeyJwk || PUBLIC_KEY_JWK;
  const token = stored?.token;
  const first = verifyTrialToken(token, jwk, expectedFingerprint, now);
  if (first.valid) return first;
  const lst = stored?.lastServerTime;
  const anchor = stored?.anchorLocalAt;
  if (
    Number.isFinite(lst) &&
    Number.isFinite(anchor) &&
    Number.isFinite(now) &&
    lst >= Date.UTC(2020, 0, 1) &&
    anchor >= Date.UTC(2020, 0, 1) &&
    Math.abs(anchor - lst) <= 90 * 86400000
  ) {
    for (const cand of [lst + Math.max(0, now - anchor), lst]) {
      if (cand === now) continue;
      const v = verifyTrialToken(token, jwk, expectedFingerprint, cand);
      if (v.valid) return v;
    }
  }
  return first;
}

// --- клиент ----------------------------------------------------------------
// EX14: битое now() (NaN/мусор) не отравляет якорь времени в store.
function safeNow(deps) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  try {
    const v = (deps.now || Date.now)();
    return Number.isFinite(v) && v >= Date.UTC(2020, 0, 1) && v <= Date.UTC(2100, 0, 1)
      ? v
      : Date.now();
  } catch {
    return Date.now();
  }
}
// HM02/HM06-230: отпечаток нормализуется в plain-объект безопасными
function normalizeFingerprint(fp) {
  const weakFp = { fingerprint: '', components: {}, available: 0, weak: true };
  if (!fp || typeof fp !== 'object') return weakFp;
  try {
    const weakRaw = fp.weak;
    const weak =
      weakRaw === true ||
      weakRaw === 1 ||
      (typeof weakRaw === 'string' &&
        ['true', '1', 'yes', 'on'].includes(weakRaw.trim().toLowerCase()));
    const compsIn = fp.components;
    const components = {};
    if (compsIn && typeof compsIn === 'object') {
      const keys = Object.keys(compsIn);
      if (keys.length > 16) return weakFp;
      for (const k of keys) components[k] = compsIn[k];
    }
    // KO04-230: пустой/огромный fingerprint — weak; available считаем
    // по уникальным core-компонентам, не верим available:99.
    const fingerprint = typeof fp.fingerprint === 'string' ? fp.fingerprint.slice(0, 128) : '';
    // DH1804D16-ZGE01: available/weak — по настоящим ядрам, заглушки
    // здоровым отпечатком не считаются.
    const core = require('./fingerprint.js').realCoreCount(components);
    return {
      fingerprint,
      components,
      available: core,
      // П29OZ29 (OZ06): хэш обязан сходиться с компонентами (OE01 класс).
      weak:
        weak ||
        !/^[0-9a-f]{64}$/i.test(fingerprint) ||
        core < 2 ||
        (Object.keys(components).length > 0 && !tokenComponentsConsistent(fingerprint, components)),
    };
  } catch {
    return weakFp;
  }
}
async function defaultFingerprint(deps) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  // ПJL-230 (JL09): зависший getFingerprint — слабый отпечаток по
  // таймауту (deps.timeoutMs или 10 c), а не вечный pending checkTrial.
  const timeoutMs = Math.min(
    2147483647,
    Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0 ? deps.timeoutMs : 10000,
  );
  const withTimeout = async (fn) => {
    let timer = null;
    try {
      return await Promise.race([
        (async () => fn())(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('fingerprint_timeout')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  // EX15: бросающий getFingerprint (WMI) — слабый отпечаток и
  if (deps.getFingerprint) {
    try {
      return normalizeFingerprint(await withTimeout(() => deps.getFingerprint()));
    } catch {
      return { fingerprint: '', components: {}, available: 0, weak: true };
    }
  }
  try {
    // eslint-disable-next-line global-require
    const fp = require('./fingerprint.js');
    return normalizeFingerprint(await withTimeout(() => fp.getFingerprint()));
  } catch {
    return { fingerprint: '', components: {}, available: 0, weak: true };
  }
}

// П26EN-VA08: сохранённая метка триала — число мс, epoch-секунды,
// числовая строка секунд/мс или ISO: один момент, а не null.
function storedTsMs(v) {
  const n = parseServerTsMs(v); // П28JT-KE01 строгий ISO без переката
  return Number.isFinite(n) ? n : null;
}
function loadStored(deps) {
  const s = deps?.storage || {}; // KA14-230
  // CJ14: ошибка storage — null, не throw из getStatus.
  const get = (k) => {
    try {
      return typeof s.get === 'function' ? s.get(k, null) : s[k] || null;
    } catch {
      return null;
    }
  };
  const num = storedTsMs; // П26EN-VA08
  return {
    token: get('trialToken'),
    tombstone: get('trialTombstone'),
    fingerprint: get('trialFingerprint'),
    lastCheckAt: num(get('trialLastCheckAt')),
    lastServerTime: num(get('trialLastServerTime')),
    anchorLocalAt: num(get('trialAnchorLocalAt')),
  };
}

// Якорь времени — подписанное серверное issuedAt, никогда локальные часы
function serverAnchor(stored, payload) {
  // KO10-230: NaN/null не отравляют якорь.
  const prevRawZFH = storedTsMs(stored?.lastServerTime);
  const prev = Number.isFinite(prevRawZFH) ? prevRawZFH : 0;
  const issuedRawZFH = parseServerTsMs(payload?.issuedAt);
  const issued =
    Number.isFinite(issuedRawZFH) &&
    issuedRawZFH >= Date.UTC(2020, 0, 1) &&
    issuedRawZFH <= Date.UTC(2100, 0, 1)
      ? issuedRawZFH
      : 0;
  if (!issued) return prev;
  const graceRawZFH = parseServerTsMs(payload?.graceEndsAt);
  const endsRawZFH = parseServerTsMs(payload?.endsAt);
  const windowEndZFH = Number.isFinite(graceRawZFH)
    ? graceRawZFH
    : Number.isFinite(endsRawZFH)
      ? endsRawZFH + 2 * 86400000
      : issued + 5 * 86400000;
  if (prev > windowEndZFH + 12 * 3600000) return issued; // ПDH1646D16-ZFH07 отравленный якорь лечится подписанной выдачей
  return Math.max(prev, issued);
}
function tokenInfoOf(verified) {
  const p = verified?.valid ? verified.payload : null;
  return p && typeof p === 'object'
    ? {
        validSignature: true,
        issuedAt: p.issuedAt,
        endsAt: p.endsAt,
        graceEndsAt: p.graceEndsAt,
      }
    : null;
}
// ПТРИАЛ230 tombstone: серверный revoked/expired фиксируется локально и
function tombstoneResult(stored) {
  const t = stored?.tombstone;
  if (!t || typeof t !== 'object') return null;
  let reason;
  let at;
  try {
    reason = t.reason; // HM04-230: бросающий getter — нет tombstone
    at = t.at;
  } catch {
    return null;
  }
  if (typeof reason === 'string') reason = reason.trim().toLowerCase();
  at = storedTsMs(at); // П26EN-VA08 секунды/строка — тот же момент
  // KO15b-230: tombstone без валидного at — не терминальный вердикт.
  if (!Number.isFinite(at) || at < Date.UTC(2020, 0, 1) || at > Date.now() + 366 * 86400000)
    // П26EL-VB05 откат часов (до года) надгробие не воскрешает, яд 2099 — не вердикт
    return null;
  const states = {
    revoked: 'TRIAL_REVOKED',
    expired: 'TRIAL_EXPIRED',
    duplicate_hwid: 'TRIAL_DENIED_DUPLICATE',
    duplicate_email: 'TRIAL_DENIED_DUPLICATE',
    already_used: 'TRIAL_DENIED_DUPLICATE',
    no_trial: 'NO_TRIAL',
    hardware_changed: 'TRIAL_DENIED_DUPLICATE', // П25CT-QI01 тот же словарь жёстких причин
  };
  if (!Object.hasOwn(states, reason)) return null;
  const state = states[reason];
  return {
    state,
    daysLeft: 0,
    warn: false,
    clockSkew: false,
    detail: reason,
    proAllowed: false,
    ...statusText(state, 0, reason), // П28NW28-NW01 detail в текст
  };
}
// EX16: запись в store best-effort на путях вердикта: бросающий
function saveStoredSafe(deps, patch) {
  try {
    const r = saveStored(deps, patch);
    // HM05-230: async storage.set — rejection не unhandled и не
    if (r && typeof r.then === 'function')
      return Promise.resolve(r).then(
        () => true,
        (e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          return false;
        },
      );
    return true;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function applyTombstone(deps, reason, now, hardCheckVerdict) {
  // CJ06/CJ07: в checkTrial duplicate/no_trial — тоже жёсткий вердикт.
  // KA12-230: duplicate-вердикт старта тоже tombstone, иначе
  // getStatus воскрешает Pro после TRIAL_DENIED_DUPLICATE.
  const hard = hardCheckVerdict
    ? [
        'revoked',
        'expired',
        'duplicate_hwid',
        'duplicate_email',
        'already_used',
        'no_trial',
        'hardware_changed',
      ] // П25CT-QI01
    : ['revoked', 'expired', 'duplicate_hwid', 'duplicate_email', 'already_used'];
  const normReason = typeof reason === 'string' ? reason.trim().toLowerCase() : reason;
  if (!hard.includes(normReason)) return; // KO15a-230: 'REVOKED' = revoked
  return saveStoredSafe(deps, {
    trialToken: null,
    trialTombstone: { reason: normReason, at: Number.isFinite(now) ? now : Date.now() },
  });
}
// Битый ok:true (нет валидного подписанного токена): старый токен не затираем,
function badOkAnswer(deps, now, stored, expectedFingerprint) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KO10-230
  stored = stored && typeof stored === 'object' ? stored : {};
  const tomb = tombstoneResult(stored);
  if (tomb) return tomb;
  // П23CM-HL01: битый ok:true не оживляет токен без текущего ПК.
  const expected = expectedFingerprint || deps.expectedFingerprint;
  const weak = weakExpectedResult(stored, expected);
  if (weak) return { ...weak, detail: 'bad_server_answer' };
  const t = verifyStoredTrialToken(deps, stored, expected, now); /* DH1354D16-ZDS01 */
  if (!t.valid) {
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'bad_server_answer',
      proAllowed: false,
      ...statusText('NETWORK_ERROR', null),
    };
  }
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(t),
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt: stored.anchorLocalAt,
    serverAnswer: null,
  });
  return { ...ev, ...statusText(ev.state, ev.daysLeft), detail: 'bad_server_answer' };
}
function saveStored(deps, patch) {
  const s = deps?.storage || {}; // KA14-230
  if (typeof s.set === 'function') {
    // CJ13: атомарно насколько возможно — при ошибке откатываем уже
    const entries = Object.entries(patch);
    const prev = entries.map(([k]) => {
      try {
        return typeof s.get === 'function' ? s.get(k, null) : null;
      } catch {
        return null;
      }
    });
    const rollback = () =>
      entries.forEach(([k], i) => {
        try {
          const r = s.set(k, prev[i]);
          if (r && typeof r.catch === 'function')
            r.catch((e) => {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
            });
        } catch (e) {
          /* откат best-effort */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(e);
        }
      });
    const pending = [];
    // KO03-230: async set может приземлиться ПОСЛЕ rollback — откат
    // повторяем после settle всех pending, частичный patch не живёт.
    const rollbackAfterPending = () => {
      if (pending.length) Promise.allSettled(pending).then(() => rollback());
    };
    try {
      for (const [k, v] of entries) {
        const r = s.set(k, v);
        if (r && typeof r.then === 'function') pending.push(Promise.resolve(r));
      }
    } catch (e) {
      rollback();
      rollbackAfterPending();
      throw e;
    }
    if (pending.length)
      return Promise.all(pending).catch((e) => {
        rollback();
        rollbackAfterPending();
        throw e;
      });
  } else {
    Object.assign(s, patch);
  }
}

// DH1009-EL02: без текущего не слабого отпечатка токен сам с собой не сверяется.
function weakExpectedResult(stored, expected) {
  const ok =
    (typeof expected === 'string' && /^[0-9a-f]{64}$/i.test(expected)) ||
    (expected && typeof expected === 'object' && !normalizeFingerprint(expected).weak);
  if (!stored.token || ok) return null;
  if (tombstoneResult(stored)) return tombstoneResult(stored);
  return {
    state: 'NETWORK_ERROR',
    daysLeft: null,
    warn: false,
    clockSkew: false,
    detail: 'weak_fingerprint',
    proAllowed: false,
    offline: true,
    ...statusText('NETWORK_ERROR', null, 'weak_fingerprint'),
  };
}
module.exports = Object.freeze({
  TRIAL_WORKER_URL,
  PUBLIC_KEY_JWK,
  TRIAL_UI_TEXTS,
  formatDaysLeft,
  statusText,
  verifyTrialToken,
  verifyStoredTrialToken,
  safeNow,
  defaultFingerprint,
  postTrial,
  loadStored,
  serverAnchor,
  tokenInfoOf,
  tombstoneResult,
  saveStoredSafe,
  applyTombstone,
  badOkAnswer,
  saveStored,
  weakExpectedResult,
});
