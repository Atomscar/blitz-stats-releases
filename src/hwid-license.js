// Blitz Stats — привязка лицензий к железу (HWID), wiring 2.2.5. НОВЫЙ файл (10.12.2026). Собирает готовые модули в полный цикл: fingerprint.js (hwid-v1, 2 из 3, только SHA-256) + server-license-v2.js (Worker + Ed25519, офлайн-токен 14 дней) +
//   trial-client.js / trial-state-machine.js (триал 3 дня, 409 при повторе). Только main-процесс. Renderer получает готовый статус через licenseState().  РЕЖИМЫ (честно, без тихих подмен): Сервер настроен (SERVER_URL и публичный ключ Ed25519 вшиты, Worker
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
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)

// ПDH0929-WX03 (фронт GU): бросающий геттер входного объекта — честный
// отказ, а не бросок наружу (класс GX20-230/ПDH2249QH-QH10, соседи
// isWeakFp/tokenMatchesPc/onboardingState уже так укреплены).
function safeGet230(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
// Компоненты привязки копируются поимённо через safeGet230: вложенные
// бросающие геттеры и diskAlt не роняют сверку и не делятся по ссылке.
function safeComponents230(c) {
  if (!c || typeof c !== 'object') return {};
  const out = {};
  for (const n of ['board', 'disk', 'uuid', 'fallback']) {
    const v = safeGet230(c, n);
    if (v !== undefined) out[n] = v;
  }
  const alt = safeGet230(c, 'diskAlt');
  if (Array.isArray(alt)) {
    // DH1804D16-ZGE06: фильтр валидных хэшей и дедуп до капа 8, скан
    // ограничен 1024; бросающий элемент не теряет остальные.
    const clean = [];
    let altLen = 0;
    try {
      altLen = Math.min(alt.length >>> 0, 1024);
    } catch {
      altLen = 0;
    }
    for (let i = 0; i < altLen && clean.length < 8; i++) {
      let h;
      try {
        h = alt[i];
      } catch {
        continue;
      }
      if (typeof h === 'string' && /^[0-9a-f]{64}$/i.test(h)) {
        const low = h.toLowerCase();
        if (!clean.includes(low)) clean.push(low);
      }
    }
    out.diskAlt = clean;
  }
  return out;
}

const RESETS_PER_YEAR = 2;
const RESET_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const GRACE_DAYS = 14; // офлайн-токен платной лицензии
const TRIAL_GRACE_DAYS = 2; // офлайн-льгота триала после endsAt

function isSmallOrderEd25519(bytes) {
  const p = (1n << 255n) - 19n;
  const mod = (a) => ((a % p) + p) % p;
  const pow = (a, e) => {
    let r = 1n;
    let b = mod(a);
    while (e > 0n) {
      if (e & 1n) r = (r * b) % p;
      b = (b * b) % p;
      e >>= 1n;
    }
    return r;
  };
  let y = 0n;
  for (let i = 31; i >= 0; i -= 1) y = (y << 8n) | BigInt(bytes[i]);
  const sign = y >> 255n;
  y &= (1n << 255n) - 1n;
  if (y >= p) return true;
  const d = mod(-121665n * pow(121666n, p - 2n));
  const y2 = (y * y) % p;
  const xx = mod((y2 - 1n) * pow(mod(d * y2 + 1n), p - 2n));
  let x = pow(xx, (p + 3n) / 8n);
  if (mod(x * x - xx) !== 0n) x = (x * pow(2n, (p - 1n) / 4n)) % p;
  if (mod(x * x - xx) !== 0n) return true;
  if ((x & 1n) !== sign) x = p - x;
  if (x === 0n && sign === 1n) return true;
  const add = (P, Q) => {
    const t = mod(d * P[0] * Q[0] * P[1] * Q[1]);
    return [
      mod((P[0] * Q[1] + Q[0] * P[1]) * pow(mod(1n + t), p - 2n)),
      mod((P[1] * Q[1] + P[0] * Q[0]) * pow(mod(1n - t), p - 2n)),
    ];
  };
  let R = [x, y];
  R = add(R, R);
  R = add(R, R);
  R = add(R, R);
  return R[0] === 0n && R[1] === 1n;
} /* ПDH2346D16-ZKR06 [8]P=identity или точка не на кривой — ключом подписи быть не может */
function isPlaceholder(s, opts) {
  /* DH2159D16-ZJH02 назначение адреса задаёт допустимый путь */
  // ПЛИЦ: публичный ключ — JWK-ОБЪЕКТ {kty:'OKP',crv:'Ed25519',x:'...'}, а не строка: прежняя проверка отвергала его всегда, isServerConfigured() был вечно false и жёсткие отказы сервера падали в локальную активацию.
  if (s && typeof s === 'object') {
    // ПDH0929-WX03: поля JWK читаются один раз через safeGet230.
    const jwkD = safeGet230(s, 'd');
    const jwkUse = safeGet230(s, 'use');
    const jwkKeyOps = safeGet230(s, 'key_ops');
    const jwkAlg = safeGet230(s, 'alg');
    const jwkKty = safeGet230(s, 'kty');
    const jwkCrv = safeGet230(s, 'crv');
    const jwkX = safeGet230(s, 'x');
    const jwkKid = safeGet230(s, 'kid'); /* DH2159D16-ZJH01 */
    // EU08-230: JWK z polem d to material prywatny, nie klucz publiczny.
    if (jwkD !== undefined)
      return true; /* DH2159D16-ZJH01 присутствующий d (и null) — не публичный ключ */
    if (
      jwkKid !== undefined &&
      (typeof jwkKid !== 'string' ||
        !jwkKid.trim() ||
        jwkKid !== jwkKid.trim() ||
        /[\p{Cc}\p{Cf}]/u.test(jwkKid))
    )
      return true; /* DH2159D16-ZJH01 битый kid; ПDH0009D17-ZKX02 пробелы/контроли kid — не настроен, сверка дословная */
    // GC04-230: JWK для шифрования (use=enc) — не ключ подписи.
    if (jwkUse !== undefined && jwkUse !== 'sig') return true;
    if (jwkKeyOps !== undefined && !(Array.isArray(jwkKeyOps) && jwkKeyOps.includes('verify')))
      return true;
    // GX12-230: alg:'none'/чужой алгоритм — не ключ подписи Ed25519.
    if (jwkAlg !== undefined && jwkAlg !== 'EdDSA') return true;
    // ПAN2-230: x — ровно 32 байта Ed25519 в base64url (43 символа,
    // допустим паддинг '='); мусорная длина/алфавит — не ключ.
    if (
      jwkKty !== 'OKP' ||
      jwkCrv !== 'Ed25519' ||
      typeof jwkX !== 'string' ||
      !/^[A-Za-z0-9_-]{43}={0,1}$/.test(jwkX) ||
      jwkX.startsWith('__') ||
      // CJ25: нулевой JWK (все байты 0) — не настроенный сервер.
      /^A{43}={0,1}$/.test(jwkX)
    )
      return true;
    // KA35-230: x канонический base64url 32 байт (последний символ
    // несёт 2 бита: 'B' в хвосте — не ключ, а мусор).
    const xBytes = Buffer.from(jwkX.replace(/=$/, ''), 'base64url');
    if (xBytes.length !== 32 || xBytes.toString('base64url') !== jwkX.replace(/=$/, ''))
      return true;
    return isSmallOrderEd25519(
      xBytes,
    ); /* ПDH2346D16-ZKR06 точка малого порядка — не настроенный сервер */
  }
  if (!s || typeof s !== 'string') return true;
  if (s.startsWith('__') && s.endsWith('__')) return true;
  // GC04-230: строка сервера — только валидный https URL публичного
  // хоста; голый мусор ('not-a-url'), loopback и порт 0 — плейсхолдер.
  if (!s.startsWith('https://')) return true;
  try {
    const u = new URL(s);
    // CJ25: credentials в URL — не настроенный сервер.
    // EU08-230: query/fragment w URL serwera — nie skonfigurowany.
    if (!u.hostname || u.username || u.password || u.search || u.hash) return true;
    // KA16-230 + DH2159D16-ZJH02: путь лицензионного сервера — только
    // корень (postJson добавит /license/...); /trial допустим лишь
    // для триал-Worker через opts.allowTrialPath.
    const allowTrialPathZJH =
      safeGet230(opts, 'allowTrialPath') === true; /* DH2306D16-ZKE03 геттер opts */
    if (u.pathname !== '/' && !(allowTrialPathZJH && u.pathname === '/trial')) return true;
    if (u.port === '0') return true;
    // ПJL-230 (JL08): 'localhost.' — тот же loopback (точка корня DNS).
    const host = u.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .replace(/\.$/, '');
    // GX12-230: IPv6 loopback/ULA/link-local и вложенные приватные
    // IPv4 — плейсхолдер, как и приватный IPv4. П28MH28 (MH09): формы
    // вложенного адреса (mapped/translated/NAT64/6to4/Teredo/ISATAP)
    // разбирает общий embedded-ipv4-230, как в триале.
    const privateV4 = (h) =>
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^0\./.test(h) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
      // KA16-230: TEST-NET 1/2/3, benchmark 198.18/15, 192.0.0/24,
      // multicast/reserved 224/4 — не публичный сервер.
      /^192\.0\.2\./.test(h) ||
      /^198\.51\.100\./.test(h) ||
      /^203\.0\.113\./.test(h) ||
      /^198\.(1[89])\./.test(h) ||
      /^192\.0\.0\./.test(h) ||
      /^(22[4-9]|23\d|24\d|25[0-5])\./.test(h) ||
      h === '0.0.0.0' ||
      h === '255.255.255.255';
    const dnsLabelsBadZLS =
      !host.includes(':') &&
      (host.length > 253 ||
        host
          .split('.')
          .some(
            (l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l),
          )); /* DH0126D17-ZLS05 метки хоста по DNS-правилам: пустые, с дефисом по краям и с подчёркиванием — не настроенный сервер */
    if (
      dnsLabelsBadZLS ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      (!host.includes(':') &&
        !host.includes(
          '.',
        )) /* DH2306D16-ZKE01 одно-меточный хост не публичен, IPv6 судит private-гейт */ ||
      /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
        host,
      ) /* DH2306D16-ZKE01 mDNS/внутренние суффиксы */ ||
      // ПJL-230 (JL08): зарезервированные example/test/invalid —
      // плейсхолдер при любом пути (example.com/some/path), а путь
      // /trial живого trial-Worker плейсхолдером не является.
      host === 'example.com' ||
      host.endsWith('.example.com') ||
      host === 'example.net' ||
      host.endsWith('.example.net') ||
      host === 'example.org' ||
      host.endsWith('.example.org') ||
      host.endsWith('.example') ||
      host.endsWith('.test') ||
      host.endsWith('.invalid') ||
      host === '::1' ||
      host === '::' ||
      // П25CU-QM06: документационный 2001:db8::/32 и local-use NAT64
      // 64:ff9b:1::/48 — не публичный сервер; well-known NAT64
      // 64:ff9b::/96 судим по вложенному IPv4 ниже.
      /^2001:0?db8:/.test(host) ||
      /^64:ff9b:1:/.test(host) ||
      /^f[cd][0-9a-f]{2}:/.test(host) ||
      /^fe[89ab][0-9a-f]:/.test(host) ||
      privateV4(host) ||
      specialIpv6(host) /* ПDH0009D17-ZKX01 специальные IPv6 — не публичный сервер  */ ||
      embeddedIpv4s(host).some(privateV4) // П28MH28 (MH09) + QM06 NAT64
    )
      return true;
  } catch {
    return true;
  }
  return false;
}

/** Сервер лицензий настроен (адрес + публичный ключ), а не плейсхолдеры. */
function isServerConfigured() {
  return !isPlaceholder(serverLicense.SERVER_URL) && !isPlaceholder(serverLicense.PUBLIC_KEY_JWK);
}

/** Сервер триала настроен (адрес Worker), а не плейсхолдер. */
function isTrialServerConfigured(trialClient) {
  return (
    !!trialClient &&
    !isPlaceholder(safeGet230(trialClient, 'TRIAL_WORKER_URL'), { allowTrialPath: true })
  ); /* DH2159D16-ZJH02 /trial — путь именно триал-Worker */
}

// ---------- Кэш отпечатка (считается один раз, переиспользуется) ----------
let cachedFingerprint = null;
let fingerprintPromise = null;
let fingerprintInFlight = false; /* DH0126D17-ZLS03 один in-flight запрос железа */
let fingerprintGen = 0;
let weakCachedAt = 0;
let fingerprintHistory230 = []; /* DH0106D17-ZLN25 история дрейфа в проде */
let fingerprintDrift230 = null;
// DH0106D17-ZLN25: weightedDrift/driftVelocity/appendFingerprintHistory
// подключены к refreshFingerprint, а не мёртвый механизм.
function noteFingerprintDrift230(prev, current, history, nowMs) {
  const hist = fingerprint.appendFingerprintHistory(history || [], current, nowMs);
  const drift = prev ? fingerprint.weightedDrift(prev, current, hist, nowMs) : null;
  return { history: hist, drift };
}
function getFingerprintDrift() {
  return fingerprintDrift230 ? { ...fingerprintDrift230 } : null;
}

// ПJL-230 (JL10): кэш отдаётся копией — мутация возвращённого
// отпечатка (available/fingerprint/components) не отравляет кэш
// и shortPcId на всю сессию.
function cloneFingerprint(fp) {
  if (!fp || typeof fp !== 'object') return fp;
  const fpCompsZKE = safeGet230(fp, 'components');
  const components =
    fpCompsZKE && typeof fpCompsZKE === 'object'
      ? {
          ...safeComponents230(fpCompsZKE),
        } /* DH2306D16-ZKE04 клон diskAlt капом скана/8, геттеры не дёргаются spread */
      : fpCompsZKE;
  const outFp = {};
  for (const k of [
    'version',
    'fingerprint',
    'available',
    'weak',
    'source',
    'diskCount',
    'diskAltTruncated',
  ]) {
    const v = safeGet230(fp, k);
    if (v !== undefined) outFp[k] = v;
  }
  outFp.components = components;
  return outFp; /* DH2306D16-ZKE03 */
}

async function refreshFingerprint(force) {
  // ПЛИЦ: weak-кэш не живёт всю сессию — повторная попытка не чаще раза в
  // минуту (WMI мог ожить); здоровый кэш по-прежнему один на сессию.
  // DH0106D17-ZLN23: weak по ядрам (1 ядро+fallback, available=2) тоже
  // перечитывается, а не кэшируется на всю сессию.
  const weakStale =
    cachedFingerprint &&
    (cachedFingerprint.weak === true || cachedFingerprint.available < 2) &&
    Date.now() - weakCachedAt > 60000;
  /* DH0126D17-ZLS03: идущее чтение железа разделяют все вызывающие,
     включая force и слабый устаревший кэш: второго чтения нет, все
     получают один свежий отпечаток, main не пишет устаревший поверх. */
  if (fingerprintInFlight && fingerprintPromise) return fingerprintPromise.then(cloneFingerprint);
  if (cachedFingerprint && !force && !weakStale) return cloneFingerprint(cachedFingerprint);
  const gen = ++fingerprintGen;
  fingerprintInFlight = true;
  fingerprintPromise = fingerprint
    .getFingerprint()
    .then((fp) => {
      if (gen === fingerprintGen) {
        fingerprintInFlight = false;
        const prev230 = cachedFingerprint;
        cachedFingerprint = fp;
        if (fp.weak === true || fp.available < 2) weakCachedAt = Date.now();
        try {
          const noted230 = noteFingerprintDrift230(prev230, fp, fingerprintHistory230);
          fingerprintHistory230 = noted230.history;
          fingerprintDrift230 = noted230.drift;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e); /* дрейф advisory, refresh не роняет */
        }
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
        fingerprintInFlight = false;
        cachedFingerprint = weak;
        weakCachedAt = Date.now();
      }
      return weak;
    });
  return fingerprintPromise.then(cloneFingerprint);
}

function getCachedFingerprint() {
  return cloneFingerprint(cachedFingerprint);
}

/** Короткий ID ПК для логов/поддержки: первые 12 hex общего хэша. */
function shortPcId(fp) {
  const f = fp || cachedFingerprint;
  // ПDH0929-WX03: бросающий геттер fingerprint — пустой ID, не бросок.
  return fingerprint.shortId(f ? safeGet230(f, 'fingerprint') : '');
}

// ---------- Локальная запись лицензии, привязанная к HWID ----------
function buildLocalLicenseRecord(input = {}) {
  // ПDA1046D15-YP04: поля входа и отпечатка читаются один раз через
  // safeGet230 (класс WX03) — бросающий геттер даёт честный null.
  const key = safeGet230(input, 'key');
  const fp = safeGet230(input, 'fingerprint');
  const now = safeGet230(input, 'now');
  const fpVersion = safeGet230(fp, 'version');
  const fpAvailable = safeGet230(fp, 'available');
  const fpHash = safeGet230(fp, 'fingerprint');
  const fpComponents = safeGet230(fp, 'components');
  // ПЛИЦ: нулевой отпечаток не привязывает и не активирует.
  // ПЛИЦ2-230: weak-привязка запрещена — нужно >=2 ядерных компонента
  // (board/disk/uuid). ПAN2-230: ключ обязателен, компоненты — только
  // SHA-256 хэши, сырые серийники в запись не попадают, копия по значению.
  if (!key || typeof key !== 'string' || !key.trim()) return null;
  // ПDK6-230 (DK21) + П28OK28 (OK04, класс KO17): ключ в запись — тот
  // же allowlist, что isPlausibleKey: bidi/пробел/unicode/контроли и
  // 100 000 символов в store лицензии не пишем. version отпечатка —
  // только короткая строка ('hwid-v1'), объект в запись не попадает.
  const keyTrimmed = key.trim();
  if (keyTrimmed.length > 256 || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(keyTrimmed)) return null;
  if (fp && fpVersion != null && fpVersion !== 'hwid-v1')
    return null; /* ПDH0009D17-ZKX03 чужая версия схемы в запись не пишется */
  // П28OK28 (OK03): available — только целое >=2, как требует привязка
  // 2-из-3; -1/'2'/true/0.5/Infinity здоровым отпечатком не считаются.
  if (
    !fp ||
    !Number.isSafeInteger(fpAvailable) ||
    fpAvailable < 2 ||
    fpAvailable > 4 ||
    safeGet230(fp, 'weak') === true
  )
    return null; /* ПDH2346D16-ZKR03 weak/available>4 — несогласованный отпечаток, привязка не строится */
  const isHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
  if (!isHash(fpHash)) return null;
  const src = fpComponents && typeof fpComponents === 'object' ? fpComponents : {};
  const components = {};
  for (const n of ['board', 'disk', 'uuid', 'fallback']) {
    const compVal = safeGet230(src, n);
    if (compVal == null) components[n] = null;
    else if (isHash(compVal)) components[n] = compVal.toLowerCase();
    else return null;
  }
  // ПРЕЗ-230: diskAlt (хэши всех фиксированных дисков) сохраняется в
  // привязке: добавление диска не ломает локальный match. Мусор в
  // diskAlt — не повод ронять привязку, просто отбрасывается.
  const diskAltRaw = safeGet230(src, 'diskAlt');
  if (Array.isArray(diskAltRaw)) {
    const alt = [];
    const altLenRaw = safeGet230(diskAltRaw, 'length');
    const altLen =
      Number.isSafeInteger(altLenRaw) && altLenRaw > 0
        ? Math.min(altLenRaw, 1024)
        : 0; /* DH2306D16-ZKE04 скан ограничен 1024 */
    for (let i = 0; i < altLen && alt.length < 8; i++) {
      const h = safeGet230(diskAltRaw, i);
      if (isHash(h) && !fingerprint.isPlaceholderHash('disk', h)) {
        const low = h.toLowerCase();
        if (!alt.includes(low)) alt.push(low);
      }
    } /* DH2306D16-ZKE04 */
    if (alt.length >= 1) components.diskAlt = alt;
  }
  // EU05-230 + DH1804D16-ZGE01: один хэш в трёх слотах и хэши заглушек
  // — не привязка: нужны >=2 настоящих ядер каноном fingerprint;
  // hwidHash обязан быть combinedHash этих компонентов.
  if (fingerprint.realCoreCount(components) < 2) return null;
  if (fingerprint._combinedHash(components) !== fpHash.toLowerCase()) return null;
  // CJ22/GX15-230: битый/экстремальный/будущий now — не RangeError и
  // не activatedAt из 2099: неправдоподобное время заменяется текущим.
  const rawAtMs = legacyTsMs(now); // П28JT-KE02 секунды/строка — тот же момент
  const atMs =
    Number.isFinite(rawAtMs) && rawAtMs >= Date.UTC(2020, 0, 1) && rawAtMs <= Date.now() + 86400000
      ? rawAtMs
      : Date.now();
  const at = new Date(atMs);
  return {
    key: keyTrimmed,
    status: 'active',
    hwidComponents: components,
    hwidHash: fpHash.toLowerCase(),
    hwidVersion: typeof fpVersion === 'string' ? fpVersion : 'hwid-v1',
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
  // ПDH0929-WX03: вход санитизируется поимённо; нечитаемая привязка —
  // no-binding/pending ниже, а не бросок и не «чужой ПК».
  const storedRaw = safeGet230(license, 'hwidComponents');
  if (!license || !storedRaw || typeof storedRaw !== 'object') return { state: 'no-binding' };
  const storedVersion230 = safeGet230(license, 'hwidVersion');
  if (storedVersion230 != null && storedVersion230 !== 'hwid-v1')
    return {
      state: 'mismatch',
      matchedCount: 0,
      reason: 'hwid-version',
    }; /* ПDH0009D17-ZKX03 чужая схема не даёт match */
  const currentVersion230 = safeGet230(currentFp, 'version');
  if (currentVersion230 != null && currentVersion230 !== 'hwid-v1')
    return {
      state: 'pending',
      reason: 'hwid-version',
    }; /* ПDH0009D17-ZKX03 отпечаток чужой схемы — ПК не определён */
  const storedComponents = safeComponents230(storedRaw);
  const currentComponentsRaw = safeGet230(currentFp, 'components');
  const currentAvailable = safeGet230(currentFp, 'available');
  const currentFpSafe = {
    available: currentAvailable,
    fingerprint: safeGet230(currentFp, 'fingerprint'),
    components: safeComponents230(currentComponentsRaw),
  };
  if (
    !currentFp ||
    !currentComponentsRaw ||
    typeof currentComponentsRaw !== 'object' ||
    // П28OK28 (OK03): битый available (не целое >=2) — pending без Pro,
    // а не match по компонентам при несогласованном отпечатке.
    !Number.isSafeInteger(currentAvailable) ||
    currentAvailable < 2 ||
    currentAvailable > 4 ||
    safeGet230(currentFp, 'weak') ===
      true /* ПDH2346D16-ZKR03 weak/available>4 — pending, не match */ ||
    !Object.values(currentFpSafe.components).some(Boolean)
  )
    return { state: 'pending' }; // ПЛИЦ: available>0 при пустых components — несогласованный кэш, не mismatch
  // GC08-230: привязка из одного ядерного компонента — не match,
  // деградированная запись из импорта/ручной правки Pro не даёт.
  // DH1804D16-ZGE01: сохранённая привязка из заглушек — слабая, как
  // одноядерная, а не match по общим для миллионов ПК хэшам.
  if (fingerprint.realCoreCount(storedComponents) < 2)
    return { state: 'mismatch', matchedCount: 0, reason: 'weak-binding' };
  const r = fingerprint.matchFingerprints({ components: storedComponents }, currentFpSafe);
  if (r.match) return { state: 'match', matchedCount: r.matchedCount, reason: r.reason };
  // П24BI-NB01: частичное чтение без противоречий (совпал хотя бы один
  // читаемый ядерный компонент, ни один читаемый не противоречит) —
  // «не удалось определить ПК» (pending), а не mismatch «чужой ПК».
  const core = ['board', 'disk', 'uuid'];
  const readable = core.filter(
    (n) =>
      typeof currentFpSafe.components[n] === 'string' &&
      currentFpSafe.components[n] &&
      !fingerprint.isPlaceholderHash(n, currentFpSafe.components[n]) /* DH1804D16-ZGE01 */,
  );
  // П25CT-QI07: противоречие по диску — тем же правилом пересечения
  // множеств {primary} ∪ diskAlt, что и совпадение в matchFingerprints:
  // прежний диск в diskAlt обеих сторон — не чужой ПК.
  const diskSet = (c) =>
    new Set(
      [c && c.disk, ...(c && Array.isArray(c.diskAlt) ? c.diskAlt.slice(0, 8) : [])]
        .filter(
          (v) =>
            typeof v === 'string' &&
            /^[0-9a-f]{64}$/i.test(v) &&
            !fingerprint.isPlaceholderHash('disk', v) /* DH1804D16-ZGE01 */,
        )
        .map((v) => v.toLowerCase()),
    );
  const storedDisks = diskSet(storedComponents);
  const currentDisks = diskSet(currentFpSafe.components);
  const diskIntersects = [...storedDisks].some((h) => currentDisks.has(h));
  const contradictions = readable.filter(
    (n) =>
      typeof storedComponents[n] === 'string' &&
      !fingerprint.isPlaceholderHash(n, storedComponents[n]) /* DH1804D16-ZGE01 */ &&
      storedComponents[n].toLowerCase() !== currentFpSafe.components[n].toLowerCase() &&
      !(n === 'disk' && diskIntersects),
  );
  // П25CE-OS05: ядро не прочиталось вовсе (только fallback) и
  // противоречий нет — ПК определить нельзя: pending без Pro, а не
  // mismatch «чужой ПК». Читаемое противоречие по ядру — mismatch.
  if (contradictions.length === 0 && (r.matchedCount >= 1 || readable.length === 0))
    return { state: 'pending', matchedCount: r.matchedCount, reason: 'degraded-partial' };
  return { state: 'mismatch', matchedCount: r.matchedCount, reason: r.reason };
}

/**
 * Миграция старой привязки machineId → HWID. Вызывается на запуске,
 * только если старый отпечаток совпал с текущим ПК (legacyMatches).
 * Возвращает новую запись или null (не мигрировать). Поля machineId /
 * machineIdStable в новой записи НЕТ — MAC/hostname больше не хранятся.
 */
// П26EN-VA04/VA05: одна нормализация меток legacy-записи и сбросов:
// число мс, epoch-секунды, числовая строка секунд/мс и ISO — один
// момент; мусор — NaN, а не свежее время и не потерянная квота.
function legacyTsMs(v) {
  if (v instanceof Date) return v.getTime();
  return serverLicense.parseServerTsMs(v); // П28JT-KE01 строгий ISO без переката
}
function migrateLegacyLicense(license, currentFp, legacyMatches) {
  // ПDA1046D15-YP04: все поля записи читаются один раз через
  // safeGet230 (класс WX03) — бросающий геттер даёт честный null.
  const licHwidComponents = safeGet230(license, 'hwidComponents');
  const licStatus = safeGet230(license, 'status');
  const licActivatedAt = safeGet230(license, 'activatedAt');
  const licKey = safeGet230(license, 'key');
  const licExpiresAt = safeGet230(license, 'expiresAt');
  const licRevokedCheck = safeGet230(license, 'revokedCheck');
  const licOnlineChecked = safeGet230(license, 'onlineChecked');
  const licServerVerified = safeGet230(license, 'serverVerified');
  const licLastOnlineCheckAt = safeGet230(license, 'lastOnlineCheckAt');
  if (!license || licHwidComponents) return null;
  // ПAN2-230: мигрирует только активная запись — revoked/expired
  // не воскресают как active через смену формата привязки.
  // DH1804D16-ZGE09: статус нормализуется как в licenseState main
  // (регистр/пробелы), жёсткие статусы от этого не воскресают.
  if (typeof licStatus !== 'string' || licStatus.trim().toLowerCase() !== 'active') return null;
  if (legacyMatches !== true)
    return null; /* DH2306D16-ZKE07 строковый bool не подтверждает совпадение */
  if (!currentFp || safeGet230(currentFp, 'available') === 0) return null;
  // EU07-230: aktywacja z dalekiej przyszlosci nie migruje jako fakt.
  const activatedMs = legacyTsMs(licActivatedAt); // П26EN-VA05
  // П27FG-VY06: присутствующая битая или неправдоподобно будущая дата
  // активации блокирует миграцию fail-closed, как битый срок ключа
  // (OE05), а не заменяется свежим «сейчас» с полной офлайн-льготой.
  if (
    licActivatedAt != null &&
    (!Number.isFinite(activatedMs) ||
      activatedMs < Date.UTC(2020, 0, 1) ||
      activatedMs > Date.now() + 12 * 60 * 60 * 1000)
  )
    return null;
  const rec = buildLocalLicenseRecord({
    key: licKey,
    fingerprint: currentFp,
    now:
      Number.isFinite(activatedMs) && activatedMs <= Date.now() + 86400000
        ? activatedMs
        : undefined,
  });
  if (!rec) return null; // ПЛИЦ2-230: weak/пустой отпечаток — не бросаем
  // ПAN2-230: срок ключа переживает миграцию — истёкший ключ не
  // становится бессрочным от смены формата записи.
  // EU07-230: tylko walidna data; smieci expiresAt nie kopiuje sie.
  // AN09: в store expiresAt — число ms (main.js), не только ISO-строка;
  // нормализуем оба формата в ms, иначе истёкший ключ бессрочен.
  // П25BZ-OE05: срок fail-closed. Присутствующий битый срок блокирует
  // миграцию (не делает ключ бессрочным); секунды нормализуются в ms,
  // как ms и ISO. Отсутствие срока (null/undefined) — бессрочная запись.
  if (licExpiresAt != null) {
    const expiresMs = legacyTsMs(licExpiresAt); // П26EN-VA05
    if (
      !Number.isFinite(expiresMs) ||
      expiresMs < Date.UTC(2020, 0, 1) ||
      expiresMs > Date.UTC(2100, 0, 1)
    )
      return null;
    rec.expiresAt = expiresMs;
  }
  rec.migratedFrom = 'machineId';
  rec.revokedCheck =
    typeof licRevokedCheck === 'string' &&
    ['pending', 'ok', 'revoked', 'unavailable'].includes(licRevokedCheck)
      ? licRevokedCheck
      : 'pending';
  rec.onlineChecked = licOnlineChecked === true;
  // ПJL-230 (JL04): серверное подтверждение и штамп последней
  // онлайн-проверки переживают миграцию — иначе offline-grace
  // serverVerified-записи становился бессрочным (offlineGrace
  // без serverVerified разрешает локальную привязку всегда).
  rec.serverVerified = licServerVerified === true;
  if (rec.serverVerified) {
    rec.source = 'server';
    const lastMs = legacyTsMs(licLastOnlineCheckAt); // П26EN-VA05
    // Битый/отсутствующий штамп — null: grace fail-closed, не вечный.
    rec.lastOnlineCheckAt =
      Number.isFinite(lastMs) && lastMs >= Date.UTC(2020, 0, 1) && lastMs <= Date.UTC(2100, 0, 1)
        ? new Date(lastMs).toISOString()
        : null;
  }
  return rec;
}

// ---------- Сбросы привязки: 2 за скользящие 12 мес ----------
function parseNowMs(now) {
  // EU06-230: zly now (string-smiec) nie rzuca i nie daje pelnej kwoty.
  // GX15-230: экстремальный now (9e15) вне диапазона Date — текущее время.
  const sane = (v) =>
    Number.isFinite(v) && v >= Date.UTC(2020, 0, 1) && v <= Date.UTC(2100, 0, 1) ? v : null;
  // П28JT-KE02: аргумент now нормализуется как метки лога (VA04):
  // число мс, epoch-секунды, числовая строка и ISO — один момент.
  return sane(legacyTsMs(now)) ?? Date.now();
}
// GX13-230: timestamp сброса — ISO-строка, число ms или Date.
// GX14-230: будущий сброс ест квоту (GC09), но неправдоподобно далёкий
// (9999 год) — отравленный store, а не вечная блокировка квоты.
function resetTsMs(ts) {
  // П26DX-230 TK09-0326 + П26EN-VA04: секунды и числовые строки
  // секунд/мс нормализуются в мс — такие сбросы едят квоту и не
  // теряются при записи лога.
  return legacyTsMs(ts);
}
function resetCounts(ts, t) {
  const ms = resetTsMs(ts);
  return (
    // П26DX-230 TK09-0326 + П30UX02: окно симметрично — сброс «из
    // будущего» в пределах окна (откат часов) ест квоту и не стирается
    // из журнала; далёкое будущее за окном — отравленная запись.
    Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && Math.abs(ms - t) < RESET_WINDOW_MS
  );
}
function resetsLeft(resetLog, now, keyHash) {
  /* DH1806D16-ZGF02 журнал привязан к ключу */
  if (
    keyHash != null &&
    keyHash !== '' &&
    !(typeof keyHash === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(keyHash))
  )
    return 0; /* ПDH2346D16-ZKR05 присутствующий битый keyHash — fail-closed, не полная квота */
  const t = parseNowMs(now);
  const log = Array.isArray(resetLog) ? resetLog : []; // ПЛИЦ: битый store не роняет
  // GX-P9/GX13-230: каждая запись лога — отдельный сброс и ест квоту,
  // даже с тем же timestamp (будущие и числовые тоже); авторитет
  // квоты — сервер, локальный подсчёт fail-safe в сторону исчерпания.
  // DH1354D16-ZDS04: сканируется весь журнал с ранним выходом на
  // исчерпании квоты — недавние сбросы в начале длинного журнала не
  // теряются капом хвоста (OZ07).
  let recent = 0;
  const logLenRaw = safeGet230(log, 'length');
  const logLen =
    Number.isSafeInteger(logLenRaw) && logLenRaw > 0
      ? Math.min(logLenRaw, 100000)
      : 0; /* DH2306D16-ZKE06 геттер индекса/кап скана */
  for (let li = 0; li < logLen; li++) {
    const entry = safeGet230(log, li); /* DH2306D16-ZKE06 */
    const ts =
      entry instanceof Date
        ? entry
        : entry && typeof entry === 'object'
          ? safeGet230(entry, 'at')
          : entry; /* DH2159D16-ZJH03 Date-запись ест квоту, как обещал GX13; DH1839D16-ZGQ05 */
    if (
      keyHash &&
      !(entry && typeof entry === 'object' && safeGet230(entry, 'keyHash') === keyHash)
    )
      continue; /* DH1806D16-ZGF02 чужие и legacy-записи без ключа текущему ключу не считаются; DH1839D16-ZGQ05 */
    if (resetCounts(ts, t)) recent += 1;
    if (recent >= RESETS_PER_YEAR) break;
  }
  return Math.max(0, RESETS_PER_YEAR - recent);
}

/** Записать сброс (деактивацию). Локально не блокирует: лимит — на сервере. */
function recordReset(resetLog, now, keyHash) {
  /* DH1806D16-ZGF02 */
  const t = parseNowMs(now);
  // ПAN2-230: лог не растёт вечно — записи вне окна сбросов и мусор
  // отбрасываются, длина капится (квота считается по окну, не по логу).
  // GX-P9/GX13-230: дубли timestamp не схлопываем (см. resetsLeft).
  const rawLog = Array.isArray(resetLog) ? resetLog : [];
  // DH1354D16-ZDS04: весь журнал, но в памяти только последние 99
  // считающихся записей — недавние в начале не стираются мусором хвоста.
  const kept = [];
  const keptByKey =
    new Map(); /* DH1839D16-ZGQ04 кап 99 — на каждый ключ отдельно: чужие сбросы не вытесняют считающиеся сбросы другого ключа */
  const rawLenRaw = safeGet230(rawLog, 'length');
  const rawLen =
    Number.isSafeInteger(rawLenRaw) && rawLenRaw > 0
      ? Math.min(rawLenRaw, 100000)
      : 0; /* DH2306D16-ZKE06 */
  for (let li = 0; li < rawLen; li++) {
    const entry = safeGet230(rawLog, li); /* DH2306D16-ZKE06 */
    const ts =
      entry instanceof Date
        ? entry
        : entry && typeof entry === 'object'
          ? safeGet230(entry, 'at')
          : entry;
    if (!resetCounts(ts, t)) continue;
    const khRaw = entry && typeof entry === 'object' ? safeGet230(entry, 'keyHash') : null;
    const kh =
      typeof khRaw === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(khRaw)
        ? khRaw
        : null; /* DH2306D16-ZKE06 keyHash только хэш-форма, хвост ключа не сохраняется */
    const cleanEntry = kh
      ? { at: new Date(resetTsMs(ts)).toISOString(), keyHash: kh }
      : new Date(
          resetTsMs(ts),
        ).toISOString(); /* DH2306D16-ZKE06 лишние поля записи журнала не сохраняются */
    const bucket = kh || '';
    const list = keptByKey.get(bucket) || [];
    list.push(cleanEntry);
    if (list.length > 99) list.shift();
    keptByKey.set(bucket, list);
  }
  for (const list of keptByKey.values()) kept.push(...list); /* DH1839D16-ZGQ04 */
  /* DH2206D16-ZJL08 общий кап журнала 1000: ротация ключей не растит
     store без потолка; остаются самые свежие записи. */
  const tsOf = (entry) => {
    const ts =
      entry instanceof Date
        ? entry
        : entry && typeof entry === 'object'
          ? safeGet230(entry, 'at')
          : entry;
    const ms =
      resetTsMs(
        ts,
      ); /* DH2306D16-ZKE05 числовая строка/секунды тем же разбором, что resetsLeft, не Date.parse в эпоху 0 */
    return Number.isFinite(ms) ? ms : 0;
  };
  const capped = kept
    .map((entry, i) => ({ entry, i, ts: tsOf(entry) }))
    .sort((a, b) => b.ts - a.ts || b.i - a.i)
    .slice(0, 999)
    .sort((a, b) => a.ts - b.ts || a.i - b.i)
    .map((x) => x.entry);
  const at = new Date(t).toISOString();
  const cleanKeyHash =
    typeof keyHash === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(keyHash) ? keyHash : null;
  /* DH0126D17-ZLS06: присутствующий битый keyHash запись не создаёт:
     без тега она загрязняла общий legacy-пул, хотя resetsLeft с тем
     же битым keyHash честно даёт ноль. Без ключа (legacy) — как раньше. */
  const log =
    keyHash != null && keyHash !== '' && !cleanKeyHash
      ? capped
      : [...capped, cleanKeyHash ? { at, keyHash: cleanKeyHash } : at]; /* DH2306D16-ZKE06 */
  return { left: resetsLeft(log, t, keyHash), log };
}

// ---------- Триал: повторный запуск с того же железа ----------
/**
 * storedTrialHwid: { hash, components } из store.trialHwid.
 * Возвращает решение; 'hardware-changed-keep' и 'same-pc' ОБА означают
 * «новый триал НЕ начинать, действует исходный endsAt». Локально триал
 * никогда не перезапускается: сервер (после деплоя) ответит 409.
 */
function trialReuseDecision(storedTrialHwid, currentFp) {
  // ПDH0929-WX03: бросающие геттеры — no-binding/unknown-keep (триал
  // не перезапускается), а не бросок наружу.
  const storedHash = safeGet230(storedTrialHwid, 'hash');
  const storedCompsZFH = safeComponents230(safeGet230(storedTrialHwid, 'components'));
  const hasCompsZFH = ['board', 'disk', 'uuid'].some(
    (n) => typeof storedCompsZFH[n] === 'string' && /^[0-9a-f]{64}$/i.test(storedCompsZFH[n]),
  ); // ПDH1646D16-ZFH06 компоненты без хэша — доказательство прежнего ПК
  const storedHashOkZJH =
    typeof storedHash === 'string' &&
    /^[0-9a-f]{64}$/i.test(storedHash) &&
    !/^0{64}$/.test(storedHash); /* DH2159D16-ZJH07 мусорный хэш — не доказательство прежнего ПК */
  if (!storedTrialHwid || typeof storedTrialHwid !== 'object' || (!storedHashOkZJH && !hasCompsZFH))
    return { decision: 'no-binding' };
  const currentAvailable = safeGet230(currentFp, 'available');
  // П28OK28 (OK03 класс): нечитаемый/нецелый available — ПК не
  // определён: unknown-keep, триал по битому отпечатку не решается.
  if (
    !currentFp ||
    !Number.isSafeInteger(currentAvailable) ||
    currentAvailable < 1 ||
    currentAvailable > 4 ||
    safeGet230(currentFp, 'weak') === true
  )
    return {
      decision: 'unknown-keep',
    }; /* ПDH2346D16-ZKR03 weak/available>4 — ПК не определён, не same-pc */
  const currentFingerprint = safeGet230(currentFp, 'fingerprint');
  // DH1804D16-ZGE02: точный хэш пары заглушек — не тот же ПК: если
  // компоненты известны и настоящих ядер нет ни с одной стороны,
  // same-pc по общему хэшу заглушек не выносится.
  const storedRealCores = fingerprint.realCoreCount(storedCompsZFH);
  const currentRealCores = fingerprint.realCoreCount(
    safeComponents230(safeGet230(currentFp, 'components')),
  );
  if (
    typeof storedHash === 'string' &&
    typeof currentFingerprint === 'string' &&
    // ПJL-230 (JL16): хэш в верхнем регистре — тот же ПК.
    storedHash.toLowerCase() === currentFingerprint.toLowerCase() &&
    !(hasCompsZFH && storedRealCores === 0) &&
    currentRealCores > 0
  ) {
    return { decision: 'same-pc' };
  }
  const r = fingerprint.matchFingerprints(
    { components: safeComponents230(safeGet230(storedTrialHwid, 'components')) },
    {
      available: currentAvailable,
      fingerprint: currentFingerprint,
      components: safeComponents230(safeGet230(currentFp, 'components')),
    },
  );
  if (r.match) return { decision: 'same-pc' };
  // П29OZ29 (OZ05): слабая привязка (одно ядро, частичное чтение) при
  // полном текущем отпечатке того же ПК: известное ядро совпало и
  // противоречий нет — same-pc, привязка усиливается в main (TK08);
  // порог 2-of-3 лицензии в matchFingerprints не ослабляется.
  const storedComps = safeComponents230(safeGet230(storedTrialHwid, 'components'));
  const currentComps = safeComponents230(safeGet230(currentFp, 'components'));
  const hashOk = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
  const storedCore = ['board', 'disk', 'uuid'].filter(
    (n) =>
      hashOk(storedComps[n]) &&
      !fingerprint.isPlaceholderHash(n, storedComps[n]) /* DH1804D16-ZGE02 */,
  );
  const diskSetZFL = (c) =>
    new Set(
      [c?.disk, ...(c && Array.isArray(c.diskAlt) ? c.diskAlt.slice(0, 8) : [])]
        .filter((h) => hashOk(h) && !fingerprint.isPlaceholderHash('disk', h)) /* DH1804D16-ZGE02 */
        .map((h) => h.toLowerCase()),
    ); /* ПDH1649D16-ZFL01 пересечение обеих сторон, как QI07 */
  const storedDisksZFL = diskSetZFL(storedComps);
  const currentDisksZFL = diskSetZFL(currentComps);
  const diskIntersectsZFL = [...storedDisksZFL].some((h) => currentDisksZFL.has(h));
  const contradiction = storedCore.some(
    (n) =>
      hashOk(currentComps[n]) &&
      !fingerprint.isPlaceholderHash(n, currentComps[n]) /* DH1804D16-ZGE02 */ &&
      storedComps[n].toLowerCase() !== currentComps[n].toLowerCase() &&
      !(n === 'disk' && diskIntersectsZFL),
  );
  if (storedCore.length === 1 && r.matchedCount >= 1 && !contradiction)
    return { decision: 'same-pc' };
  return { decision: 'hardware-changed-keep' };
}

// ---------- Активация: когда серверный отказ — fallback на локальную ----------
const FALLBACK_REASONS = new Set([
  'timeout', // ПЛИЦ: сервер не ответил вовремя — как недоступность, не вердикт
  'server_unreachable', // нет сети / Worker недоступен
  'server_license_disabled', // флаг выключен (не должно случаться при true)
  // ПЛИЦ2-230: bad_server_token НЕ fallback — битый/подменённый ответ
  // сервера не уводит в локальную активацию в обход вердикта.
  'not_configured', // SERVER_URL / ключ — плейсхолдеры
  'server_not_configured', // DH0126D17-ZLS01 воркер 503: сервер не настроен на его стороне — тот же локальный HWID-fallback, что not_configured, не жёсткий отказ
]);

// ПJL-230 (JL08): reason нормализуется (регистр/пробелы), как GX01
// в server-license: ' Revoked '/' Timeout ' — те же вердикты.
function normReason(reason) {
  return typeof reason === 'string' ? reason.trim().toLowerCase() : reason;
}

/** Этот отказ сервера — повод для локальной HWID-активации, а не ошибка. */
function isFallbackReason(reason) {
  return FALLBACK_REASONS.has(normReason(reason));
}

/** Жёсткие отказы сервера: fallback ЗАПРЕЩЁН, ключ не активируется. */
const HARD_DENY_REASONS = new Set([
  'unknown_key',
  'bad_request', // явный отказ воркера по формату ключа — не повод для локального fallback
  // DH2059-J: новые причины воркера — жёсткий отказ без локального
  // fallback; опечатка в ключе не перекрывает активный триал.
  'bad_key_checksum',
  'unknown_status',
  'unknown_plan',
  'resets_exhausted',
  'not_active',
  'already_revoked',
  'revoked',
  'bound_to_other_pc',
  'rate_limited',
  'trial_expired',
  'expired', // 2.2.7: срок ключа вышел — локальная привязка не продлевает ключ
  'email_verification_required',
  'frozen',
  // П25CE-OS04/OS07: завершённая деактивация — прямой вердикт
  // сервера, локальный fallback его не перекрывает.
  'deactivated',
  'already_deactivated',
]);

function isHardDenyReason(reason) {
  return HARD_DENY_REASONS.has(normReason(reason));
}

// ---------- Офлайн-токен (Ed25519, grace 14 дней) ----------
function offlineTokenStatus(token, publicKeyJwk, fingerprint, anchorMs, expectedKeyId) {
  // ПAN2-230: подпись без привязки к этому ПК — не Pro: токен чужого
  // ПК (копия .blitz-license) здесь не проходит, без отпечатка — тоже.
  // GX05-230: серверный якорь времени и ожидаемый keyId — параметры:
  // откат часов не продлевает токен, токен чужого ключа не проходит.
  const v = serverLicense.verifyOfflineToken(
    token,
    publicKeyJwk || serverLicense.PUBLIC_KEY_JWK,
    anchorMs,
  );
  if (!v.valid) return v;
  if (
    expectedKeyId !== undefined &&
    expectedKeyId !== null &&
    (typeof expectedKeyId !== 'string' ||
      !expectedKeyId.trim() ||
      !v.payload ||
      v.payload.keyId !== expectedKeyId)
  ) {
    return {
      valid: false,
      reason: 'key_mismatch',
      payload: v.payload,
    }; /* DH1839D16-ZGQ03 присутствующий нестроковый/пустой expectedKeyId — fail-closed, не «сверка не нужна» */
  }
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
  getFingerprintDrift /* DH0106D17-ZLN25 */,
  noteFingerprintDrift230,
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
