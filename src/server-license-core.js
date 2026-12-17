// server-license-core.js — 2.3.0, распил server-license-v2.js (1105 строк): константы сервера/публичного ключа, срок ключа,
const crypto = require('node:crypto');
const Fingerprint = require('./fingerprint.js'); // ПAN3-230: token 2-of-3

const USE_SERVER_LICENSE = true; // 2.2.5: включён; fallback — локальная HWID-привязка (hwid-license.js).
const SERVER_URL = 'https://blitz-stats-licenses.atomscar1.workers.dev'; // живой Worker лицензий
const PUBLIC_KEY_JWK = Object.freeze({
  kty: 'OKP',
  crv: 'Ed25519',
  x: 'jL1r68UXkGGMEADY2uGxpSoNP35H3N4FuqsOD5zCqM0',
  // ПЛИЦМАКС-230: kid закреплён — токен с чужим kid (другой сервис тем же ключом / чужая ротация) локально отклоняется, а не только на
  // сервере.
  kid: 'ed25519-1',
}); // KA17-230: заморожен, мутация снаружи не отравляет проверку; публичный ключ (JWK-ОБЪЕКТ, не секрет)
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const OFFLINE_TOKEN_KEY = 'blitz-stats-license-token-v2';
const DAY_MS = 24 * 60 * 60 * 1000;
function safeGetZKE(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
} /* DH2306D16-ZKE03 бросающий геттер — честный отказ */

// --- 2.2.7: срок ключа ---------------------------------------------------------
// Остаток дней до expiresAt: ceil (через 5 часов — «1 день», через 25 часов —
// ПDH0024D16-SG05: момент nowMs строкой/ISO/epoch-секундами — тот же
// момент, что числом мс (единый строгий разбор, как сроки); мусор —
// настоящие часы, nowMs=0 уважаем (CJ24).
function parseNowMs230(nowMs) {
  const parsed = parseServerTsMs(nowMs);
  return Number.isFinite(parsed) ? parsed : Date.now();
}
function daysLeftUntil(expiresAtMs, nowMs) {
  if (expiresAtMs === null || expiresAtMs === undefined) return null;
  // ПDA1046D15-YP06: ISO и числовая строка срока — тот же момент, что
  // число, как resolveKeyExpiry/cleanExpiresAt (класс VY08); boolean и
  // мусор по-прежнему 0, а не бессрочно.
  const parsedMs = parseServerTsMs(expiresAtMs);
  // ПЛИЦ2-230: мусорный срок (Infinity/NaN) — не «бессрочно» (null), а 0.
  if (!Number.isFinite(parsedMs)) return 0;
  const now = parseNowMs230(nowMs); // ПDH0024D16-SG05
  // П26EA-TU04: срок в epoch-секундах — тот же момент, что в мс,
  // как formatLicenseRemaining; не истёкший ключ.
  const expMs = normExpiresAtMs(parsedMs);
  // GX16-230: кап дней — срок 9e15 не даёт 104 млн дней в UI.
  return Math.min(3660, Math.max(0, Math.ceil((expMs - now) / DAY_MS)));
}
// Серверное время для якоря часов: только конечное и в разумных границах, иначе якорь превращается в NaN и сроки «не истекают» (fail-open).
function sanitizeServerTime(v) {
  // П26EN-VA02: серверное время в epoch-секундах — тот же момент,
  // что в мс, как expiresAt; иначе якорь часов молча терялся.
  // П27FG-VY08: ISO и числовая строка — тот же момент, не потеря якоря.
  v = parseServerTsMs(v);
  if (!Number.isFinite(v)) return null;
  // ПЧАС5-230: сохранённый якорь монотонный — после отката часов назад он «из будущего» относительно локального Date.now(), и
  if (v < Date.UTC(2020, 0, 1) || v > Date.UTC(2100, 0, 1)) return null;
  return v;
}
function saneExpiresAt(v) {
  return v === null || v === undefined ? null : Number.isFinite(v) ? v : undefined;
}
// GX22-230: expiresAt из неподписанного ответа — только конечная дата в разумных границах или null; объект/мусор в UI не уезжает.
// П26DQ-SU09: срок в epoch-секундах — тот же момент, что в мс (как
// pr228/OE10), а не истёкший 1970 и не удалённый null.
function normExpiresAtMs(v) {
  return Number.isFinite(v) && v >= 1e9 && v < 1e11 ? v * 1000 : v;
}
// П27FG-VY08: метка из ответа сервера — число мс, epoch-секунды,
// числовая строка секунд/мс или ISO: один момент; мусор/boolean — NaN.
function parseServerTsMs(v) {
  if (typeof v === 'number') return normExpiresAtMs(v);
  if (typeof v !== 'string') return NaN;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return normExpiresAtMs(Number(s));
  // П28JT-KE01: только ISO и календарь без переката (2026-02-31 не
  // 2026-03-03, 24:00 не завтра); locale-дата/мусор — NaN fail-closed.
  // П28LI28 (LL03): дата без времени/зоны — не момент, время с зоной обязательно.
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2})$/.exec(
      s,
    );
  if (!m) return NaN;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const badTime =
    (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) ||
    (m[7] &&
      m[7] !== 'Z' &&
      m[7] !== 'z' &&
      (+m[7].slice(-2) > 59 ||
        +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))); // П28KY28-LB01: время только с зоной -12:00..+14:00, наивное — не срок
  if (
    d.getUTCFullYear() !== +m[1] ||
    d.getUTCMonth() !== +m[2] - 1 ||
    d.getUTCDate() !== +m[3] ||
    badTime
  )
    return NaN;
  return Date.parse(
    s
      .replace(' ', 'T')
      .replace(/t(?=\d{2}:)/, 'T')
      .replace(/z$/, 'Z'),
  ); // DH0814D16-ZD07 строчные t/z — тот же ISO-момент
}
function cleanExpiresAt(v) {
  const ms = parseServerTsMs(v); // П27FG-VY08 ISO/строка срока ответа сервера
  return Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.UTC(2100, 0, 1)
    ? ms
    : null;
}
// Готовое состояние остатка для UI: { kind: 'perpetual' } — бессрочный ключ (expiresAt null);
function formatLicenseRemaining(expiresAtMs, nowMs) {
  const now = parseNowMs230(nowMs); // ПDH0024D16-SG05 // CJ24: nowMs=0 уважаем
  if (expiresAtMs === null || expiresAtMs === undefined) {
    return { kind: 'perpetual', daysLeft: null, expiresAt: null, dateText: null };
  }
  // П28OK28 (OK02, класс YP06): срок строкой/ISO/секундами — тот же
  // момент единым строгим разбором, как daysLeftUntil/resolveKeyExpiry;
  // boolean/мусор — NaN и честный unknown ниже, не бессрочность.
  const expiresAt = parseServerTsMs(expiresAtMs);
  if (!Number.isFinite(expiresAt)) {
    // Мусорный срок — честное «неизвестно», а не обещание бессрочности.
    return { kind: 'unknown', daysLeft: null, expiresAt: null, dateText: '—' };
  }
  // ПЛОК4-230: конечный, но вне диапазона Date срок (9e15) — не «Invalid Date» в UI, а честное «неизвестно».
  if (Math.abs(expiresAt) > 8.64e15) {
    return { kind: 'unknown', daysLeft: null, expiresAt: null, dateText: '—' };
  }
  // ПDH0849-WO06: разумный диапазон срока, как cleanExpiresAt
  // (2020–2100): битый сохранённый срок — unknown, не 2255/1970.
  if (expiresAt < Date.UTC(2020, 0, 1) || expiresAt > Date.UTC(2100, 0, 1)) {
    return { kind: 'unknown', daysLeft: null, expiresAt: null, dateText: '—' };
  }
  const dateText = new Date(expiresAt).toLocaleDateString('ru-RU');
  // П23AV-EA04: ровно момент истечения — уже истёк, как проверка токена (>=).
  if (now >= expiresAt) return { kind: 'expired', daysLeft: 0, expiresAt, dateText };
  const daysLeft = Math.max(0, Math.ceil((expiresAt - now) / DAY_MS)); // DH0814D16-ZD06 подпись не капится 3660 против даты; кап контракта — daysLeftUntil
  const sameDay = new Date(expiresAt).toDateString() === new Date(now).toDateString();
  if (sameDay) return { kind: 'expires_today', daysLeft, expiresAt, dateText };
  return { kind: 'active', daysLeft, expiresAt, dateText };
}
// Эффективный срок ключа из всех источников (чистая функция, для тестов): приоритет — подписанный токен (сервер), запас — сохранённый
// expiresAt.
function resolveKeyExpiry(input) {
  // GX16-230: вызов без аргументов/мусора — не TypeError.
  const tokenValid = safeGetZKE(input, 'tokenValid');
  const tokenExpiresAt = safeGetZKE(input, 'tokenExpiresAt');
  const storedExpiresAt = safeGetZKE(input, 'storedExpiresAt');
  const nowMs = safeGetZKE(input, 'nowMs'); /* DH2306D16-ZKE03 */
  const now = parseNowMs230(nowMs); // ПDH0024D16-SG05
  // ПЛИЦ2-230: валидный токен с expiresAt=null — бессрочный, старый storedExpiresAt его не перекрывает.
  const raw =
    // GC21-230: tokenValid — только строгий boolean true.
    tokenValid === true && tokenExpiresAt !== undefined
      ? tokenExpiresAt
      : storedExpiresAt !== null && storedExpiresAt !== undefined
        ? storedExpiresAt
        : null;
  if (raw === null) return { keyExpiresAt: null, expired: false };
  /* П26EC-UB07: строковый срок разбирается (epoch или ISO), мусорная
     строка и нечисловые типы — fail-closed, не бессрочно. */
  const rawNum = typeof raw === 'string' ? parseServerTsMs(raw) : raw; // П28JT-KE01
  if (typeof rawNum !== 'number' || !Number.isFinite(rawNum))
    // ПDA1046D15-YP03: битый срок — NaN, а не null: null означает
    // бессрочный, и formatLicenseRemaining(null) врал «perpetual» при
    // expired:true; NaN честно даёт kind unknown. Fail-closed цел.
    return { keyExpiresAt: NaN, expired: true };
  const rawMs = normExpiresAtMs(rawNum); // П26DQ-SU09
  // DH1354D16-ZDS05: разумный диапазон срока 2020–2100 единым классом
  // (WO06/DK16): битый срок вне диапазона — не живой, fail-closed.
  if (!Number.isFinite(rawMs) || rawMs < Date.UTC(2020, 0, 1) || rawMs > Date.UTC(2100, 0, 1))
    return { keyExpiresAt: NaN, expired: true };
  return { keyExpiresAt: rawMs, expired: now >= rawMs }; // П23AV-EA04
}

// ПЛИЦМАКС-230: локальная HWID-привязка не обходит офлайн-grace. Запись, подтверждённая сервером (serverVerified), даёт PRO по локальной
function offlineGraceAllowsLocalBinding(lic, nowMs) {
  try {
    return offlineGraceInner(lic, nowMs);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false; // KO14-230: бросающий getter — fail-closed
  }
}
function offlineGraceInner(lic, nowMs) {
  // ПDA1046D15-YP05: отсутствие записи — fail-closed, как пустая
  // запись без якорей (CD-HB05), а не разрешение привязки.
  if (!lic || typeof lic !== 'object') return false;
  const now = parseNowMs230(nowMs); // ПDH0024D16-SG05
  // П26EN-VA06: числовая строка и epoch-секунды — тот же момент,
  // что число мс и ISO; мусорная строка по-прежнему битый якорь.
  const parseTs = parseServerTsMs; // П28JT-KE01 якорь тем же строгим разбором
  // DH2249-AL03: локальный fallback без серверного подтверждения — тот же кап grace (14 дней) от активации/последней онлайн-проверки, а не
  // бессрочный PRO при заблокированном сервере лицензий. Запись совсем без временных якорей (legacy до activatedAt) не сносим молча;
  // присутствующий, но битый якорь — fail-closed.
  // П24BM-NM06: каждый присутствующий якорь валидируется отдельно.
  // Битый якорь — fail-closed, а не молчаливое игнорирование; будущий
  // якорь не перекрывает свежий валидный и сам по себе льготу не даёт.
  const present = [lic.activatedAt, lic.lastOnlineCheckAt].filter((v) => v != null);
  if (lic.serverVerified !== true && present.length === 0) return false; // CD-HB05
  const parsed = present.map(parseTs);
  if (parsed.some((v) => !Number.isFinite(v) || v <= 0)) return false;
  const validAnchors = parsed.filter((v) => v <= now); // П29QL29-QL07 будущий якорь в пределах скоса сам льготу не даёт (NM06)
  if (lic.serverVerified === true) {
    const last = parseTs(lic.lastOnlineCheckAt);
    if (!Number.isFinite(last) || last <= 0) return false;
    // KA05-230: штамп далеко из будущего — яд, а не вечный grace.
    if (last > now + 12 * 60 * 60 * 1000) return false;
    return now - last <= GRACE_MS;
  }
  if (validAnchors.length === 0) return false;
  return now - Math.max(...validAnchors) <= GRACE_MS;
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
function isCanonicalB64url(s) {
  return (
    typeof s === 'string' &&
    /^[A-Za-z0-9_-]+$/.test(s) &&
    b64urlToBuffer(s).toString('base64url') === s
  );
}
function hasDuplicateJsonKeys(text) {
  const stack = [];
  let rootDone = false; // ПLV3-230: второй JSON-документ после корня — отказ
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (rootDone) {
      if (!/\s/.test(ch)) return true; // ПLV3-230
      i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\') j += 2;
        else if (text[j] === '"') break;
        else j++;
      }
      let k = j + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      const top = stack[stack.length - 1];
      if (top && top.obj && text[k] === ':') {
        let key;
        try {
          key = JSON.parse(text.slice(i, j + 1));
        } catch (_e) {
          key = text.slice(i, j + 1);
        }
        if (top.keys.has(key)) return true;
        top.keys.add(key);
      }
      i = j + 1;
      if (!stack.length) rootDone = true; // ПLV3-230: корневая строка
    } else if (ch === '{') {
      stack.push({ obj: true, keys: new Set() });
      i++;
    } else if (ch === '[') {
      stack.push({ obj: false });
      i++;
    } else if (ch === '}' || ch === ']') {
      if (!stack.length) return true; // ПLV3-230: скобка без корня — битый JSON
      stack.pop();
      if (!stack.length) rootDone = true; // ПLV3-230: корень закрыт
      i++;
    } else if (!stack.length && /[A-Za-z0-9+\-.]/.test(ch)) {
      // ПLV3-230: примитивный корень (123/true/null) завершает документ.
      while (i < text.length && /[A-Za-z0-9+\-.]/.test(text[i])) i++;
      rootDone = true;
    } else i++;
  }
  return false;
}
// П25BZ-OE01/OE09: компоненты подписанного токена — только известные
// поля с SHA-256 хэшами (diskAlt капом 8), а общий отпечаток обязан
// равняться combinedHash именно этих компонентов: иначе один токен
// подходит двум ПК (по отпечатку одному, по компонентам другому), а
// сырой серийник уезжает в экспорт резервной копии.
function tokenComponentsWellFormed(components) {
  // ПDH1149D16-ZCD01 форма компонентов без сверки с fingerprint
  try {
    if (components === undefined) return true;
    if (!components || typeof components !== 'object' || Array.isArray(components)) return false;
    const hashRe = /^[0-9a-f]{64}$/i;
    for (const k of Object.keys(components)) {
      if (!['board', 'disk', 'uuid', 'fallback', 'diskAlt'].includes(k)) return false;
      const v = components[k];
      if (k === 'diskAlt') {
        if (!Array.isArray(v) || v.length > 8) return false;
        for (const h of v) if (typeof h !== 'string' || !hashRe.test(h)) return false;
      } else if (v != null && !(typeof v === 'string' && hashRe.test(v))) return false;
    }
    return true;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function tokenComponentsConsistent(fingerprintHash, components) {
  try {
    if (components === undefined) return true;
    if (!components || typeof components !== 'object' || Array.isArray(components)) return false;
    const hashRe = /^[0-9a-f]{64}$/i;
    const clean = {};
    for (const k of Object.keys(components)) {
      if (!['board', 'disk', 'uuid', 'fallback', 'diskAlt'].includes(k)) return false;
      const v = components[k];
      if (k === 'diskAlt') {
        if (!Array.isArray(v) || v.length > 8) return false;
        for (const h of v) if (typeof h !== 'string' || !hashRe.test(h)) return false;
        clean.diskAlt = v.map((h) => h.toLowerCase());
      } else if (v == null) clean[k] = null;
      else if (typeof v === 'string' && hashRe.test(v)) clean[k] = v.toLowerCase();
      else return false;
    }
    if (typeof fingerprintHash !== 'string' || !hashRe.test(fingerprintHash)) return false;
    return Fingerprint._combinedHash(clean).toLowerCase() === fingerprintHash.toLowerCase();
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function verifyOfflineToken(token, publicKeyJwk, nowMs) {
  try {
    // DZ10: кап размера до парсинга; DZ03-05: канонический b64url (padding/мусор/неканонические trailing bits Buffer молча глотал).
    if (typeof token !== 'string' || token.length > 8192) {
      return { valid: false, reason: 'bad_token' };
    }
    const parts = token.split('.');
    if (parts.length !== 2 || !isCanonicalB64url(parts[0]) || !isCanonicalB64url(parts[1])) {
      return { valid: false, reason: 'bad_token' };
    }
    const payloadText = b64urlToBuffer(parts[0]).toString('utf8');
    if (hasDuplicateJsonKeys(payloadText)) return { valid: false, reason: 'bad_token' }; // DZ08
    const payload = JSON.parse(payloadText);
    const key = crypto.createPublicKey({ key: publicKeyJwk, format: 'jwk' });
    const valid = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!valid) return { valid: false, reason: 'bad_signature' };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, reason: 'bad_token' };
    }
    /* DH0126D17-ZLS09: claims токена — allowlist, как компоненты (OE01):
       лишние email/key в подписанном токене не проходят и в экспорт
       резервной копии целиком не уезжают. */
    if (
      Object.keys(payload).some(
        (k) =>
          ![
            'typ',
            'aud',
            'kid',
            'keyId',
            'plan',
            'fingerprint',
            'components',
            'iat',
            'exp',
            'expiresAt',
            'nbf',
            'alg',
          ].includes(k),
      )
    ) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // Санитарные границы claims: exp обязателен и конечен, окно токена — не шире grace+скос, срок ключа конечен или null, план из
    // allowlist.
    const SKEW_MS = 12 * 60 * 60 * 1000;
    // П27FG-VY07: iat/exp/nbf в epoch-секундах — тот же момент, что
    // мс (как expiresAt VA03): нормализуем до всех сравнений.
    if (Number.isFinite(payload.iat)) payload.iat = normExpiresAtMs(payload.iat);
    if (Number.isFinite(payload.exp)) payload.exp = normExpiresAtMs(payload.exp);
    if (Number.isFinite(payload.nbf)) payload.nbf = normExpiresAtMs(payload.nbf);
    if (!Number.isFinite(payload.exp)) {
      return { valid: false, reason: 'bad_token', payload };
    }
    const now0 = parseNowMs230(nowMs); // ПDH0024D16-SG05
    // DZ01/DZ09: typ/aud/kid/keyId/plan/fingerprint обязательны и именно лицензионные (trial-токен тем же ключом не проходит).
    if (
      payload.typ !== 'license' ||
      payload.aud !== 'blitz-stats-license' ||
      typeof payload.kid !== 'string' ||
      !payload.kid ||
      (publicKeyJwk && publicKeyJwk.kid && payload.kid !== publicKeyJwk.kid) ||
      typeof payload.keyId !== 'string' ||
      !/^[0-9a-f]{16}$/.test(payload.keyId) || // П25BZ-OE08 keyId сервера — 16 hex, не 4000 символов
      typeof payload.plan !== 'string' ||
      !payload.plan ||
      typeof payload.fingerprint !== 'string' ||
      // ПJL-230 (JL14): fingerprint токена — SHA-256 хэш, не 'abc': иначе offlineTokenStatus принимал токен с привязкой-строкой.
      !/^[0-9a-f]{64}$/i.test(payload.fingerprint) ||
      (payload.alg !== undefined && payload.alg !== 'Ed25519')
    ) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (now0 >= payload.exp) return { valid: false, reason: 'token_expired', payload }; // DZ11
    if (!Number.isFinite(payload.iat)) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (payload.exp <= payload.iat || payload.exp - payload.iat > GRACE_MS + SKEW_MS) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // П24BM-NM02: скос учитывается один раз: остаток от текущего момента
    // не шире grace+скос. Будущая выдача плюс расширенное окно раньше
    // давали 15 дней офлайна вместо 14.
    if (payload.exp - now0 > GRACE_MS + SKEW_MS) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // ПЛИЦ2-230: iat из будущего — токен «ещё не выдан», не валиден (допуск только на скос часов сервера).
    if (payload.iat > now0 + SKEW_MS) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // П25BZ-OE08: nbf из будущего — токен ещё не действует (тот же скос, что iat).
    if (
      payload.nbf !== undefined &&
      (!Number.isFinite(payload.nbf) || payload.nbf > now0 + SKEW_MS)
    ) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (!tokenComponentsWellFormed(payload.components)) {
      // ПDH1149D16-ZCD01 сырые/чужие компоненты — битый токен
      return { valid: false, reason: 'bad_token', payload };
    }
    // DH1804D16-ZGE03: подписанные компоненты — идентичность только при
    // >=2 уникальных настоящих ядрах; пустой/одноядерный/fallback-only/
    // заглушечный набор не переписывает fingerprint в вычислимую
    // константу, а fingerprint пустого набора без компонентов — та же
    // константа и тоже битый токен.
    if (
      (payload.components !== undefined && Fingerprint.realCoreCount(payload.components) < 2) ||
      payload.fingerprint.toLowerCase() === Fingerprint._combinedHash({})
    ) {
      return { valid: false, reason: 'bad_token', payload };
    }
    if (
      payload.components !== undefined &&
      !tokenComponentsConsistent(payload.fingerprint, payload.components)
    ) {
      payload.fingerprint = Fingerprint._combinedHash(payload.components).toLowerCase(); // ПDH1149D16-ZCD01 дрейф железа: подписанные компоненты — текущая идентичность, старая привязка токен не убивает и двум ПК не служит
    }
    // GC13/GX00-230: expiresAt обязателен в подписанном payload (null = бессрочный): отсутствие поля — битый токен, а не вечный Pro.
    if (payload.expiresAt === undefined || saneExpiresAt(payload.expiresAt) === undefined) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // П26EN-VA03: срок ключа в подписанном токене в epoch-секундах
    // нормализуется в мс до всех сравнений и уходит вызывающему в мс,
    // как остальные пути срока; не «истёк в 1970».
    if (Number.isFinite(payload.expiresAt)) payload.expiresAt = normExpiresAtMs(payload.expiresAt);
    // GC12-230: истёкший срок ключа — токен не валиден, grace его не продлевает.
    if (Number.isFinite(payload.expiresAt) && now0 >= payload.expiresAt) {
      return { valid: false, reason: 'expired', payload };
    }
    // ПDK5-230 (DK16): срок ключа — null (бессрочный) или дата в разумных границах; 9e15 не даёт «104 млн дней» в UI и вечный Pro по битому
    // токену.
    if (
      payload.expiresAt !== null &&
      payload.expiresAt !== undefined &&
      (payload.expiresAt < Date.UTC(2020, 0, 1) || payload.expiresAt > Date.UTC(2100, 0, 1))
    ) {
      return { valid: false, reason: 'bad_token', payload };
    }
    // План — только словарь воркера KNOWN_PLANS; pro-N и trial —
    // только с конечным сроком ключа, бессрочен только pro.
    if (
      !['pro', 'pro-30', 'pro-180', 'pro-365', 'trial'].includes(payload.plan) ||
      (payload.plan !== 'pro' && !Number.isFinite(payload.expiresAt))
    ) {
      return {
        valid: false,
        reason: 'bad_token',
        payload,
      }; /* DH1839D16-ZGQ01 словарь воркера KNOWN_PLANS; pro-N/trial только с конечным сроком, бессрочен только pro */
    }
    const now = parseNowMs230(nowMs); // ПDH0024D16-SG05
    if (now >= payload.exp) return { valid: false, reason: 'token_expired', payload };
    return { valid: true, payload };
  } catch (_e) {
    return { valid: false, reason: 'bad_token' };
  }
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
      // П26EN-VA01: дубли JSON-ключей отклоняются и в text-fallback,
      // как в потоковом reader, а не last-wins.
      if (hasDuplicateJsonKeys(String(text || ''))) throw new Error('response_duplicate_keys');
      /* DH0126D17-ZLS08: символ замены в теле — битый UTF-8, уже
         потерянный при декодировании fetch: недоступность, не unknown. */
      if (String(text || '').includes('\uFFFD')) throw new Error('response_invalid_utf8');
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
  /* DH0126D17-ZLS08: невалидный UTF-8 тела — server_unreachable у
     вызывающего (локальный fallback по недоступности рассматривается),
     а не причина unknown из символа замены. */
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch (_e) {
    throw new Error('response_invalid_utf8');
  }
  if (hasDuplicateJsonKeys(text)) throw new Error('response_duplicate_keys');
  return JSON.parse(text);
}

async function postJson(deps, path, body, timeoutMs) {
  const ctrl = new AbortController();
  const ms = Math.min(
    2147483647, // ПDU-CZAS4-230: потолок setTimeout
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : Number.isFinite(deps && deps.timeoutMs) && deps.timeoutMs > 0
        ? deps.timeoutMs
        : 8000,
  );
  let timer = null;
  // ПAN3-230: таймаут покрывает и res.json() — captive-portal, отдавший заголовки и зависший на теле, не вешает валидацию навсегда.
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
          // ПJL-230 (JL03): ключ/HWID не уезжают по редиректу на чужой хост.
          redirect: 'error',
          signal: ctrl.signal,
        });
        const data = await readBodyCappedJson(res); // П25BW-NQ04
        return { httpStatus: res.status || 200, data }; // мок без статуса = 200, реальный fetch статус даёт всегда
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function safeStoreRemove(deps) {
  try {
    deps.safeStorage.remove(OFFLINE_TOKEN_KEY);
    return true;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
// П28MH28 (MH07) + П28OK28 (OK01): единый словарь ok-причин для
// serverAnswer и licenseAccessInput, включая trial_active: причина
// успеха сервера не превращается в unknown/uncertain в контракте.
const LICENSE_OK_REASONS = Object.freeze([
  'ok',
  'active',
  'valid',
  'activated',
  'license_active',
  'started',
  'success',
  'verified',
  'trial_active', // П28OK28 OK01
]);
// Ответ сервера доверяем только как plain object; ok:true — только на 2xx. 5xx/captive-portal/JSON null — server_unreachable, а не вердикт
// о ключе.
function serverAnswer(r, endpoint) {
  // П26DN-SH03: HTTP 429 — всегда rate_limited, даже при противоречивом
  // ok:true или битом теле: статус даёт сам сервер лицензий, а не
  // captive-portal; вызывающий советует подождать, а не «проверьте
  // интернет» (server_unreachable).
  const httpStatus = safeGetZKE(r, 'httpStatus'); /* DH2306D16-ZKE03 статус одним чтением */
  if (httpStatus === 429) return { ok: false, reason: 'rate_limited' };
  // П25CT-QI03 допустимые ok-причины зависят от endpoint
  const raw = safeGetZKE(r, 'data'); /* DH2306D16-ZKE03 */
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // KA08-230: снимок только известных полей один раз — мегабайтный blob/лишние поля ответа в памяти и у вызывающего не живут,
  const data = {};
  for (const k of [
    'ok',
    'reason',
    'token',
    'expiresAt',
    'serverTime',
    'seatUsed',
    'seatLimit',
    'resetsLeft',
  ]) {
    // П25CL-PO07
    // П25CA-OG06: seat не режется allowlist
    try {
      const v = raw[k];
      if (v !== undefined) data[k] = v; /* DH2306D16-ZKE03 поле одним чтением */
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
  }
  if (typeof data.token !== 'string' || data.token.length > 8192) delete data.token;
  // KO05-230: границы как cleanExpiresAt/sanitizeServerTime: 9e15 не уезжает вызывающему как срок/якорь; null expiresAt — бессрочный.
  if (data.expiresAt !== undefined && data.expiresAt !== null) {
    const clean = cleanExpiresAt(data.expiresAt);
    if (clean === null) delete data.expiresAt;
    else data.expiresAt = clean;
  }
  if (data.serverTime !== undefined) {
    const cleanTime = sanitizeServerTime(data.serverTime);
    if (cleanTime === null) delete data.serverTime;
    else data.serverTime = cleanTime;
  }
  // П25CA-OG06: seat — только целые 0..1000, мусор не факт для диагностики.
  for (const k of ['seatUsed', 'seatLimit', 'resetsLeft']) {
    // П25CL-PO07 та же санитарная проверка
    // П27FG-VY08: числовая строка целого — то же число, мусор выбрасывается.
    if (typeof data[k] === 'string' && /^\d+$/.test(data[k].trim()))
      data[k] = Number(data[k].trim());
    if (
      data[k] !== undefined &&
      !(Number.isSafeInteger(data[k]) && data[k] >= 0 && data[k] <= 1000)
    )
      delete data[k];
  }
  if (
    data.seatUsed !== undefined &&
    data.seatLimit !== undefined &&
    data.seatUsed > data.seatLimit
  ) {
    delete data.seatUsed;
    delete data.seatLimit;
  } // ПDH1646D16-ZFH03 невозможная пара мест не факт
  if (data.resetsLeft !== undefined && data.resetsLeft > 2) delete data.resetsLeft; // ПDH1646D16-ZFH03 обещано 2 переноса за 12 месяцев
  // ПDK1-230 (DK01/DK02): ok — строго boolean. ok:'false'/ok:1 от прокси или битого Worker не вердикт: раньше truthy-строка активировала
  // ключ.
  if (typeof data.ok !== 'boolean') return null;
  // ПЛИЦ2-230: вердикты нашего Worker — 200/201, bad_request — 400, rate_limited — 429. Прочие статусы (403/404 прокси/captive-portal,
  const reasonNormZKR =
    typeof data.reason === 'string'
      ? data.reason.trim().toLowerCase()
      : data.reason; /* ПDH2346D16-ZKR02 пара статус+причина судится по нормализованной причине, как триал */
  const knownPairZCD =
    (httpStatus === 403 && reasonNormZKR === 'turnstile_failed') ||
    (httpStatus === 400 &&
      (reasonNormZKR === 'weak_fingerprint' || reasonNormZKR === 'bad_request')) ||
    (httpStatus === 503 && reasonNormZKR === 'server_not_configured'); // ПDH1149D16-ZCD02/ZCD03 честные причины воркера со своими статусами, не server_unreachable
  if (![200, 201, 400, 429].includes(httpStatus) && !knownPairZCD) return null; // ПDH1149D16-ZCD02 прочий 403/503 портала — по-прежнему не вердикт
  if (data.ok === true && !(httpStatus >= 200 && httpStatus < 300)) return null;
  // GX01-230: reason нормализуется до проверок: 'Revoked'/' REVOKED ' — тот же жёсткий отказ, а не unknown при ok:true.
  if (typeof data.reason === 'string') {
    const normReason = data.reason.trim().toLowerCase();
    if (normReason !== data.reason)
      return serverAnswer(
        { httpStatus: httpStatus, data: { ...data, reason: normReason } },
        endpoint,
      );
  }
  // GC11-230: ok:true + жёсткая причина (revoked/expired/...) — противоречие: вердикт отрицательный, а не активация.
  if (
    data.ok === true &&
    [
      'revoked',
      'expired',
      'frozen',
      'bound_to_other_pc',
      'unknown_key',
      'rate_limited',
      'trial_expired',
      'email_verification_required',
      // CG04-230: словарь DH2059-J/AL целиком: ok:true с любой из этих
      // причин — противоречие с сохранением причины, не unknown.
      'already_revoked',
      'not_active',
      'bad_key_checksum',
      'unknown_status',
      'unknown_plan',
      'resets_exhausted',
      'turnstile_failed',
      'weak_fingerprint',
      'bad_request',
      'server_not_configured', // ПDH1149D16-ZCD02
      // П28MH28 (MH06): deactivated/already_deactivated при ok:true вне
      // endpoint деактивации — жёсткая причина с сохранением имени, а
      // не unknown; на deactivate это успех (okReasons ниже).
      ...(endpoint === 'deactivate' ? [] : ['deactivated', 'already_deactivated']),
    ].includes(data.reason)
  ) {
    // contradictory: исходный ok:true — deactivate по такому ответу токен не удаляет (EU11), в отличие от честного ok:false (JL12).
    return Object.assign({}, data, { ok: false, contradictory: true });
  }
  // ПAN3-230: reason доверяем только с его статуса: 400 — bad_request, не вердикт о ключе (revoked с 400 ключ не отзывает); 429 — всегда
  if (httpStatus === 400 && data.reason !== 'weak_fingerprint' && data.reason !== 'bad_request')
    return null; // явный отказ достижимого воркера по формату ключа — вердикт своим именем, не server_unreachable с локальным fallback
  if (httpStatus === 429) return { ok: false, reason: 'rate_limited' };
  // CJ16/KO16a-230 + П28NK28 (NK06): ok:true с чужой причиной и ok:false с ok-причиной — противоречие unknown, не активация/не reason 'ok'.
  const okReasons = [
    undefined,
    null,
    '',
    ...LICENSE_OK_REASONS, // П28MH28/OK28: тот же словарь, что контракт
    // П25CT-QI03: deactivated/already_deactivated — успех только на
    // endpoint деактивации (П25BZ-OE04); на activate/validate ok:true
    // с такой причиной — противоречие, как прочие жёсткие причины.
    ...(endpoint === 'deactivate' ? ['deactivated', 'already_deactivated'] : []),
  ];
  // П29OZ29 (OZ01): deactivated/already_deactivated при ok:false на
  // deactivate — честный вердикт/идемпотентность (OE04/VY09), не NK06-
  // противоречие; ok:false+reason:'ok' по-прежнему unknown.
  const deactVerdict =
    endpoint === 'deactivate' && ['deactivated', 'already_deactivated'].includes(data.reason);
  if (
    (data.ok === true && !okReasons.includes(data.reason)) ||
    (data.ok === false &&
      !deactVerdict &&
      typeof data.reason === 'string' &&
      data.reason !== '' &&
      okReasons.includes(data.reason))
  ) {
    // NK06
    return Object.assign({}, data, { ok: false, reason: 'unknown', contradictory: true });
  }
  if (
    data.reason !== undefined &&
    (typeof data.reason !== 'string' || !/^[a-z0-9_]{1,64}$/.test(data.reason))
  ) {
    return Object.assign({}, data, { reason: 'unknown' });
  }
  return data;
}
// Токен привязан к ПК: fingerprint в подписанном payload сверяется с текущим.
function tokenMatchesPc(payload, fingerprint) {
  try {
    return tokenMatchesPcInner(payload, fingerprint);
  } catch (e) {
    // GX20-230: бросающий геттер отпечатка — не совпадение, не бросок.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function tokenMatchesPcInner(payload, fingerprint) {
  // DH1009-EL03: слабый отпечаток токен не оживляет даже по точному
  // хэшу (тот же гейт, что checkLicenseAtStartup GX03).
  if (fingerprint && typeof fingerprint === 'object' && isWeakFp(fingerprint)) return false;
  const want = payload && payload.fingerprint;
  // ПЛИЦ2-230: fingerprint в токене обязателен — токен без привязки чужому ПК не подходит (импорт чужой резервной копии закрыт).
  if (!want || typeof want !== 'string' || !/^[0-9a-f]{64}$/i.test(want)) return false;
  if (!tokenComponentsWellFormed(payload && payload.components)) return false; // ПDH1149D16-ZCD01 сырой набор не подходит ни одному ПК
  // DH1804D16-ZGE01/ZGE03: компоненты токена без двух настоящих ядер
  // (пустые, заглушки, fallback-only) не подходят ни одному ПК и по
  // точному хэшу; константа пустого набора — не идентичность.
  if (
    payload &&
    payload.components !== undefined &&
    Fingerprint.realCoreCount(payload.components) < 2
  )
    return false;
  if (want.toLowerCase() === Fingerprint._combinedHash({})) return false;
  const wantEff =
    payload &&
    payload.components !== undefined &&
    !tokenComponentsConsistent(want, payload.components)
      ? Fingerprint._combinedHash(payload.components).toLowerCase()
      : want; // ПDH1149D16-ZCD01 дрейф: эффективная идентичность — компоненты
  const have =
    typeof fingerprint === 'string' ? fingerprint : fingerprint && fingerprint.fingerprint;
  if (have && String(have).toLowerCase() === wantEff.toLowerCase()) return true; // ПDH1149D16-ZCD01
  // ПAN3-230: замена одного компонента (диск/плата) не убивает токен: если в подписанном payload есть компоненты, действует правило 2-of-3,
  const wantComps = payload && payload.components;
  const haveComps = fingerprint && typeof fingerprint === 'object' && fingerprint.components;
  if (wantComps && haveComps) {
    // KO06-230 + DH1804D16-ZGE01: один хэш ×3 и хэши заглушек — не
    // 2-of-3: с обеих сторон >=2 настоящих ядер каноном fingerprint.
    if (Fingerprint.realCoreCount(wantComps) < 2 || Fingerprint.realCoreCount(haveComps) < 2)
      return false;
    return Fingerprint.matchFingerprints({ components: wantComps }, { components: haveComps })
      .match;
  }
  if (!have && haveComps) {
    return Fingerprint._combinedHash(haveComps).toLowerCase() === wantEff.toLowerCase(); // ПDH1149D16-ZCD01
  }
  return false;
}

// GC14-230: токен обязан принадлежать текущему ключу, а не только ПК. keyId сервера = sha256('license-key:'+normKey)[:16]; для ключа
function tokenKeyMatches(payload, key, deps, strictIdentity) {
  void strictIdentity; /* DH2159D16-ZJH06 нестрогий режим владение не доказывает: вывод keyId обязателен всегда */
  /* DH0126D17-ZLS04: бросающие геттеры payload.keyId/deps.expectedKeyId —
     честный отказ одним чтением через safeGetZKE, как соседи ZKE03. */
  const payloadKeyIdZLS = safeGetZKE(payload, 'keyId');
  if (typeof payloadKeyIdZLS !== 'string' || !/^[0-9a-f]{16}$/.test(payloadKeyIdZLS))
    return false; /* DH2159D16-ZJH06 keyId сервера — 16 hex во всех ветках */
  const expectedRaw =
    deps && typeof deps === 'object' ? safeGetZKE(deps, 'expectedKeyId') : undefined;
  if (expectedRaw !== undefined) {
    /* DH2159D16-ZJH06 присутствующий битый expectedKeyId — fail-closed, не сверка мусора с самим собой */
    return (
      typeof expectedRaw === 'string' &&
      /^[0-9a-f]{16}$/.test(expectedRaw) &&
      payloadKeyIdZLS === expectedRaw
    );
  }
  // ПJL-230 (JL02): пустой/null ключ — не доказательство владения: сохранённый токен сам по себе Pro при старте не даёт.
  if (!key || typeof key !== 'string' || !key.trim()) return false;
  const k = key.trim();
  // KA01-230: keyId из экспортного файла — не сам ключ: равенство keyId владение не доказывает, только вывод из BS-ключа ниже.
  // П25BZ-OE03: единый вывод keyId для всех форматов ключа (BS- и
  // legacy из четырёх групп): принятый сервером токен обязан
  // признаваться строгой сверкой при запуске и экспорте, чужой — нет.
  if (!/^[0-9a-f]{16}$/.test(payloadKeyIdZLS)) return false;
  const norm = k.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!norm) return false;
  const derived = crypto
    .createHash('sha256')
    .update('license-key:' + norm, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return derived === payloadKeyIdZLS;
}

const FP_HASH_RE = /^[0-9a-f]{64}$/i;
const FP_COMPONENTS = ['board', 'disk', 'uuid', 'fallback'];
// ПDK1-230 (DK03): на сервер уходят только SHA-256 хэши известных компонентов. Сырой серийник или лишнее поле в components — слабый
function sanitizedComponents(fingerprint) {
  try {
    return sanitizedComponentsInner(fingerprint);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return null;
  }
}
function sanitizedComponentsInner(fingerprint) {
  const src =
    fingerprint && fingerprint.components && typeof fingerprint.components === 'object'
      ? fingerprint.components
      : null;
  if (!src) return {};
  // KO13-230: читаем только известные ключи, каждый ровно один раз (diskAlt — снимок массива один раз); Object.keys по чужому объекту
  const out = {};
  for (const k of FP_COMPONENTS) {
    if (!Object.hasOwn(src, k)) continue;
    const v = src[k];
    if (v == null) out[k] = null;
    // DH1804D16-ZGE01: хэш заглушки на сервер как настоящий компонент
    // не уезжает — слот честно пуст, как в matchFingerprints.
    else if (typeof v === 'string' && FP_HASH_RE.test(v))
      out[k] = Fingerprint.isPlaceholderHash(k, v) ? null : v.toLowerCase();
    else return null;
  }
  // DH0106D17-ZLN53: diskAlt (хэши всех дисков) на сервер не уезжает —
  // primary диска достаточно для 2-of-3, alt остаётся локальному match.
  if (Object.hasOwn(src, 'diskAlt') && !Array.isArray(src.diskAlt)) return null;
  return out;
}
function isWeakFp(fingerprint) {
  try {
    return isWeakFpInner(fingerprint);
  } catch (e) {
    // GX20-230: бросающий геттер отпечатка — слабый отпечаток.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return true;
  }
}
function isWeakFpInner(fingerprint) {
  if (!fingerprint || typeof fingerprint.fingerprint !== 'string') return true;
  // ПDK1-230 (DK03): отпечаток — только SHA-256 (как в trial-client); 'abc' без available/weak раньше уезжал на сервер как есть.
  if (!FP_HASH_RE.test(fingerprint.fingerprint)) return true;
  if (fingerprint.weak === true) return true;
  const comps = sanitizedComponents(fingerprint);
  if (comps === null) return true;
  // EU09-230 + DH1804D16-ZGE01: ядра — только настоящие (заглушки не
  // ядро), независимо от available:99 при пустых компонентах.
  if (Fingerprint.realCoreCount(comps) < 2) return true;
  // П29OZ29 (OZ06): текущий отпечаток обязан быть согласован, как
  // токен (OE01): хэш не от этих компонентов — слабый, точный хэш
  // чужие компоненты не оживляет. DH1804D16-ZGE01: согласованность —
  // по исходному набору или по санитизированному (заглушка вырезана):
  // два настоящих ядра плюс заглушка в старом хэше не слабы.
  return !(
    tokenComponentsConsistent(fingerprint.fingerprint, comps) ||
    tokenComponentsConsistent(fingerprint.fingerprint, fingerprint.components)
  );
}

// ПJL-230 (JL11): ключ — короткая строка (как DK21 в записи): 100 000 символов на сервер не отправляются, отказ локальный.
function isPlausibleKey(key) {
  if (typeof key !== 'string') return false;
  const k = key.trim();
  if (!k || k.length > 256) return false;
  // KO17-230: allowlist символов ключа BS-XXXX: пробел/unicode внутри — локальный отказ формата, а не unknown_key с сервера.
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(k);
}

module.exports = {
  USE_SERVER_LICENSE,
  SERVER_URL,
  PUBLIC_KEY_JWK,
  GRACE_MS,
  DAY_MS,
  OFFLINE_TOKEN_KEY,
  daysLeftUntil,
  sanitizeServerTime,
  cleanExpiresAt,
  formatLicenseRemaining,
  resolveKeyExpiry,
  offlineGraceAllowsLocalBinding,
  b64urlToBuffer,
  hasDuplicateJsonKeys,
  readBodyCappedJson, // Ф38-A дедуп чтения тела с капом
  verifyOfflineToken,
  postJson,
  safeStoreRemove,
  serverAnswer,
  LICENSE_OK_REASONS, // П28MH28 (MH07)
  tokenMatchesPc,
  tokenKeyMatches,
  tokenComponentsConsistent, // П25BZ-OE02 та же проверка для триал-токена
  tokenComponentsWellFormed, // ПDH1149D16-ZCD01 форма компонентов триал-токена
  sanitizedComponents,
  isWeakFp,
  isPlausibleKey,
  parseServerTsMs, // П28JT-KE01 единый строгий разбор меток
};
