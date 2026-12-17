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
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)
const TRIAL_WORKER_URL = 'https://blitz-stats-trial.atomscar1.workers.dev/trial'; // живой Worker триала (с путём /trial!)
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
      (jwk && jwk.kid && payload.kid !== jwk.kid) ||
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
    const futureLimit = opts && opts.allowFutureIssued ? Infinity : SKEW_MS;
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
    if (!(opts && opts.allowFutureIssued) && graceEndsAt - nowRef > graceCapMs)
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
          : expectedFingerprint && expectedFingerprint.fingerprint;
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
      if (!exact && payload.components && expectedFingerprint && expectedFingerprint.components) {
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
  const jwk = (deps && deps.publicKeyJwk) || PUBLIC_KEY_JWK;
  const token = stored && stored.token;
  const first = verifyTrialToken(token, jwk, expectedFingerprint, now);
  if (first.valid) return first;
  const lst = stored && stored.lastServerTime;
  const anchor = stored && stored.anchorLocalAt;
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

function isPrivateTrialHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (
    !host ||
    /* DH0126D17-ZLS05 sweep: метки хоста триала по DNS-правилам, как лицензия. */
    (!host.includes(':') &&
      (host.length > 253 ||
        host.split('.').some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)))) ||
    host === 'localhost' ||
    // EU16/GC-P12-230: reserved TLD (.example/.invalid) не SSRF-класс
    // KA15/KO01 (loopback/private IP ниже) и в проде workerUrl не
    // переопределяется; блокируем только *.localhost.
    /\.localhost$/.test(host) ||
    (!host.includes(':') && !host.includes('.')) /* DH2306D16-ZKE01 одно-меточный хост */ ||
    /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
      host,
    ) /* DH2306D16-ZKE01 */ ||
    host === '::1' ||
    host === '::' ||
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    /^fe[89ab][0-9a-f]:/.test(host) ||
    // KO01b-230: site-local fec0::/10, multicast ff00::/8,
    // documentation 2001:db8::/32, discard 100::/64.
    (host.includes(':') &&
      (/^fe[c-f][0-9a-f]:/.test(host) ||
        /^ff[0-9a-f]{2}:/.test(host) ||
        /^2001:0?db8:/.test(host) ||
        /^0?100:/.test(host)))
  )
    return true;
  // KA15-230: loopback/private/CGNAT/link-local/TEST-NET/benchmark/multicast.
  const privateV4 = (h) =>
    /^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^192\.0\.[02]\.|^198\.51\.100\.|^203\.0\.113\.|^198\.1[89]\.|^(22[4-9]|23\d|24\d|25[0-5])\./.test(
      h,
    );
  // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах (mapped DL04,
  // translated, NAT64 QM06, 6to4, Teredo, ISATAP) — общий разбор с
  // лицензией; local-use NAT64 64:ff9b:1::/48 не публичен целиком.
  if (/^64:ff9b:1:/.test(host)) return true;
  return (
    specialIpv6(host) || privateV4(host) || embeddedIpv4s(host).some(privateV4)
  ); /* ПDH0009D17-ZKX01 паритет гейтов лицензии и триала */
}
// П25BW-NQ04: тело ответа читается потоково с капом 64 КБ до JSON.parse —
// captive-portal/битый прокси с мегабайтами не буферизуется целиком.
const MAX_BODY_BYTES = 65536;
async function readBodyCappedJson(res) {
  const reader =
    res && res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  if (!reader) {
    if (res && typeof res.text === 'function') {
      const text = await res.text();
      if (Buffer.byteLength(String(text || ''), 'utf8') > MAX_BODY_BYTES)
        throw new Error('response_too_large');
      // П27FG-VY03: дубли JSON-ключей отклоняются и в text-fallback,
      // как в потоковом reader и в лицензии (VA01), а не last-wins.
      if (hasDuplicateJsonKeys(String(text || ''))) throw new Error('response_duplicate_keys');
      if (String(text || '').includes('\uFFFD'))
        throw new Error('response_invalid_utf8'); /* DH0126D17-ZLS08 sweep */
      return JSON.parse(text);
    }
    return res.json(); // фейк без тела в тестах; реальный fetch даёт reader
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (!part || part.done) break;
    const chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value || []);
    total += chunk.byteLength;
    if (total > MAX_BODY_BYTES) {
      try {
        reader.cancel().catch((_e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        });
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* отмена best-effort */
      }
      throw new Error('response_too_large');
    }
    chunks.push(Buffer.from(chunk));
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.concat(chunks),
    ); /* DH0126D17-ZLS08 sweep: битый UTF-8 — транспортная недоступность */
  } catch (_e) {
    throw new Error('response_invalid_utf8');
  }
  if (hasDuplicateJsonKeys(text)) throw new Error('response_duplicate_keys');
  return JSON.parse(text);
}

async function postTrial(deps, body) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  const fetchImpl = deps.fetchImpl || fetch;
  const url = deps.workerUrl || TRIAL_WORKER_URL;
  // EU14-230: tylko https bez credentials/query/fragment — HWID i
  let parsedUrl = null;
  try {
    parsedUrl = new URL(url);
  } catch {
    parsedUrl = null;
  }
  if (
    !parsedUrl ||
    parsedUrl.protocol !== 'https:' ||
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash ||
    // KA15-230: HWID/emailHash не уезжают на loopback/приватный/
    // зарезервированный хост, даже по https.
    isPrivateTrialHost(parsedUrl.hostname)
  ) {
    throw new Error('trial_worker_url_not_https');
  }
  const timeoutMs = Math.min(
    2147483647,
    Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0 ? deps.timeoutMs : 10000,
  ); // ПDU-CZAS4-230: потолок setTimeout
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('trial_timeout'));
    }, timeoutMs);
  });
  try {
    // ПAN5-230: таймаут покрывает и res.json() — зависшее тело ответа
    return await Promise.race([
      (async () => {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          // ПJL-230 (JL03): emailHash/HWID не уезжают по редиректу.
          redirect: 'error',
          signal: controller ? controller.signal : undefined,
        });
        let answer = await readBodyCappedJson(res); // П25BW-NQ04
        // HM03-230: бросающий getter answer.token/ok/reason — битый
        if (answer && typeof answer === 'object') {
          const norm = {};
          for (const k of ['ok', 'token', 'reason']) {
            try {
              norm[k] = answer[k];
            } catch {
              norm[k] = undefined;
            }
          }
          answer = norm;
        }
        // KO11-230: не-объект/ok не boolean — не вердикт активации.
        if (
          !answer ||
          typeof answer !== 'object' ||
          Array.isArray(answer) ||
          typeof answer.ok !== 'boolean'
        ) {
          return { ok: false, reason: 'unknown' };
        }
        // ПТРИАЛ230/KO11-230: статус — только целое число; '500'
        // строкой не превращается в 200.
        const status = res && Number.isInteger(res.status) ? res.status : NaN;
        const reasonNormZCD =
          typeof answer.reason === 'string' ? answer.reason.trim().toLowerCase() : ''; // ПDH1149D16-ZCD04 пара статус+причина до allowlist статусов
        const knownPairZCD =
          answer.ok === false &&
          ((status === 403 && reasonNormZCD === 'turnstile_failed') ||
            (status === 503 && reasonNormZCD === 'server_not_configured')); // ПDH1149D16-ZCD04 честные причины воркера, не сетевая ветка
        if (![200, 201, 400, 409, 422, 429].includes(status) && !knownPairZCD) {
          // ПDH1149D16-ZCD04 прочий 403/503 портала — по-прежнему ошибка транспорта
          const e = new Error('trial_http_' + status);
          e.status = status;
          throw e;
        }
        // CJ08: ok:true только на 2xx — 409-replay tombstone не снимает.
        if (answer && answer.ok === true && !(status >= 200 && status < 300)) {
          const e = new Error('trial_http_' + status + '_ok');
          e.status = status;
          throw e;
        }
        // reason — только строка из allowlist-формы.
        // ПJL-230 (JL01): регистр/пробелы нормализуются до allowlist
        // (как GX01 в лицензии): 'REVOKED' — tombstone, не unknown.
        if (answer && typeof answer === 'object' && answer.reason !== undefined) {
          const normReason =
            typeof answer.reason === 'string' ? answer.reason.trim().toLowerCase() : answer.reason;
          if (typeof normReason !== 'string' || !/^[a-z0-9_]{1,64}$/.test(normReason)) {
            answer = Object.assign({}, answer, { reason: 'unknown' });
          } else if (normReason !== answer.reason) {
            answer = Object.assign({}, answer, { reason: normReason });
          }
        }
        return answer;
      })(),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// П26EN-VA08: сохранённая метка триала — число мс, epoch-секунды,
// числовая строка секунд/мс или ISO: один момент, а не null.
function storedTsMs(v) {
  const n = parseServerTsMs(v); // П28JT-KE01 строгий ISO без переката
  return Number.isFinite(n) ? n : null;
}
function loadStored(deps) {
  const s = (deps && deps.storage) || {}; // KA14-230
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
  const t = stored && stored.tombstone;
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
  const s = (deps && deps.storage) || {}; // KA14-230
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
