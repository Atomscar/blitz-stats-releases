// КОПИЯ 10.12.2026 из ~/workspace/github-ops13/trial-antiabuse/ (trial-client.js).
// В живом дереве — без правок логики; wiring — в hwid-license.js.
// Blitz Stats — клиент пробного периода для .exe (только main-процесс).
// Версия схемы: trial-v1. Ноль зависимостей, только node:crypto и fetch.
// НЕ вызывать из renderer: renderer получает только готовый статус и текст.
//
// Что делает модуль:
//   startTrial(email) — первый запуск триала: отпечаток (fingerprint.js,
//     порог 2 из 3) + email → сервер; сохраняет подписанный Ed25519-токен.
//   checkTrial() — при каждом запуске: спрашивает сервер, действует ли
//     триал; офлайн — проверяет подпись сохранённого токена.
//   getStatus() — чистое решение: Pro разрешён или нет (см.
//     trial-state-machine.js evaluateTrial) + готовый русский текст для UI.
//
// Что модуль НЕ делает (намеренно):
//   - НЕ решает по локальным файлам, действует ли триал: локальные файлы
//     — только кэш токена; истина — сервер. Удаление файлов, переустановка
//     приложения или Windows триал НЕ обнуляют: при следующем запуске
//     checkTrial() найдёт запись по тому же отпечатку и вернёт тот же
//     endsAt (или duplicate_hwid при попытке начать заново).
//   - НЕ отправляет сырые серийники, MAC, hostname, имя пользователя:
//     на сервер уходят только SHA-256-хэши компонентов и SHA-256 email
//     (ПТРИАЛ230: сырой email ПК не покидает, как обещает UI; сервер
//     обязан принимать emailHash — см. остаток в отчёте фронта F).
//   - НЕ хранит приватных ключей: публичный ключ Ed25519 вшит ниже
//     (живой продакшен-JWK, не секрет).
//
// Зависимости инжектятся для тестов (deps): getFingerprint, fetchImpl,
// storage { get, set }, publicKeyJwk, now(). Без deps модуль пытается
// require('./fingerprint.js') и использует глобальный fetch.

const crypto = require('node:crypto');
const sm = require('./trial-state-machine');

const TRIAL_WORKER_URL = 'https://blitz-stats-trial.atomscar1.workers.dev/trial'; // живой Worker триала (с путём /trial!)
const PUBLIC_KEY_JWK =
  '{"kty":"OKP","crv":"Ed25519","x":"jL1r68UXkGGMEADY2uGxpSoNP35H3N4FuqsOD5zCqM0"}'; // публичный ключ (JSON-СТРОКА, не секрет)

// --- тексты UI (русский, точные формулировки) ------------------------------
const TRIAL_UI_TEXTS = Object.freeze({
  // Экран начала триала (когда триала ещё не было).
  startTitle: 'Попробуйте Pro бесплатно — 3 дня',
  startSubtitle:
    'Полный доступ ко всем Pro-функциям на 3 дня. Карта не нужна, оплата не списывается.',
  startEmailLabel: 'Электронная почта',
  startEmailHint:
    'Один пробный период — на один компьютер и одну почту. Почта нужна, чтобы триал нельзя было перезапустить с другого адреса.',
  startButton: 'Начать пробный период',
  startPrivacyShort:
    'Отправляются только хэши: отпечаток компьютера и адрес почты превращаются в необратимые хэши (SHA-256) на вашем компьютере. Сырые серийные номера, MAC-адрес, имя компьютера и имя пользователя не отправляются. Подробнее — в Политике конфиденциальности.',
  // Триал активен.
  activeTitle: (daysLeft) => `Pro · пробный период — осталось ${formatDaysLeft(daysLeft)}`,
  activeSubtitle:
    'Все Pro-функции включены. После окончания триала приложение вернётся в бесплатный режим — данные и настройки останутся.',
  activeWarnTitle: (daysLeft) =>
    `Pro · пробный период заканчивается — осталось ${formatDaysLeft(daysLeft)}`,
  activeWarnSubtitle:
    'Успейте оценить Pro. Купить можно в любой момент — триал не продлевается автоматически и ничего не списывает.',
  // Офлайн-льгота после конца триала (grace 2 дня, честно названа льготой).
  graceTitle: 'Pro · пробный период закончился, но интернет недоступен',
  graceSubtitle:
    'Даём ещё до 2 дней Pro, пока нет связи с сервером. Подключитесь к интернету — триал уже закончился, и Pro перейдёт в бесплатный режим.',
  // Триал закончился.
  expiredTitle: 'Пробный период закончился',
  expiredSubtitle:
    'Спасибо, что попробовали Pro! Бесплатные функции работают как раньше, а Pro-функции — статистика, советы и виджет — закрыты до покупки.',
  buyButton: 'Купить Pro',
  // Повторный триал отклонён сервером.
  duplicateTitle: 'Пробный период уже был использован',
  duplicateSubtitle:
    'На этом компьютере или с этой почтой пробный период уже брали. Один компьютер и одна почта — один пробный период, переустановка приложения его не обнуляет.',
  // Прочие состояния.
  revokedTitle: 'Пробный период аннулирован',
  revokedSubtitle:
    'Если вы считаете это ошибкой — напишите в поддержку, указав адрес почты, с которой начинали триал.',
  noTrialTitle: 'Пробный период не начат',
  noTrialSubtitle: 'Начните бесплатный пробный период на 3 дня или купите Pro сразу.',
  networkTitle: 'Не удалось проверить пробный период',
  networkSubtitle:
    'Проверьте интернет — приложение повторит проверку автоматически. Ваши данные на месте.',
  weakFingerprintTitle: 'Не удалось определить компьютер',
  weakFingerprintSubtitle:
    'Триал привязывается к компьютеру, а его не удалось опознать. Перезапустите приложение; если не помогло — напишите в поддержку.',
});

function pluralRu(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
function formatDaysLeft(daysLeft) {
  if (daysLeft === null || daysLeft === undefined || !Number.isFinite(daysLeft)) {
    return 'несколько дней';
  }
  if (daysLeft <= 0) return '0 дней';
  if (daysLeft >= 1) {
    const d = Math.ceil(daysLeft);
    return `${d} ${pluralRu(d, 'день', 'дня', 'дней')}`;
  }
  const hours = Math.max(1, Math.ceil(daysLeft * 24));
  // ПЛОК4-230: 0,99 дня — это «1 день», а не «24 часа».
  if (hours >= 24) return '1 день';
  return `${hours} ${pluralRu(hours, 'час', 'часа', 'часов')}`;
}

function statusText(state, daysLeft) {
  switch (state) {
    case 'TRIAL_ACTIVE':
      return daysLeft !== null && daysLeft <= sm.WARN_AFTER_DAYS
        ? {
            title: TRIAL_UI_TEXTS.activeWarnTitle(daysLeft),
            subtitle: TRIAL_UI_TEXTS.activeWarnSubtitle,
          }
        : { title: TRIAL_UI_TEXTS.activeTitle(daysLeft), subtitle: TRIAL_UI_TEXTS.activeSubtitle };
    case 'TRIAL_GRACE':
      return { title: TRIAL_UI_TEXTS.graceTitle, subtitle: TRIAL_UI_TEXTS.graceSubtitle };
    case 'TRIAL_EXPIRED':
      return { title: TRIAL_UI_TEXTS.expiredTitle, subtitle: TRIAL_UI_TEXTS.expiredSubtitle };
    case 'TRIAL_DENIED_DUPLICATE':
      return { title: TRIAL_UI_TEXTS.duplicateTitle, subtitle: TRIAL_UI_TEXTS.duplicateSubtitle };
    case 'TRIAL_REVOKED':
      return { title: TRIAL_UI_TEXTS.revokedTitle, subtitle: TRIAL_UI_TEXTS.revokedSubtitle };
    case 'NETWORK_ERROR':
      return { title: TRIAL_UI_TEXTS.networkTitle, subtitle: TRIAL_UI_TEXTS.networkSubtitle };
    case 'NO_TRIAL':
    default:
      return { title: TRIAL_UI_TEXTS.noTrialTitle, subtitle: TRIAL_UI_TEXTS.noTrialSubtitle };
  }
}

// --- проверка подписи токена (Ed25519, WebCrypto-формат Worker) -------------
function b64urlToBuffer(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

/**
 * verifyTrialToken(token, publicKeyJwk) → { valid, payload }.
 * Токен: base64url(JSON payload).base64url(Ed25519-подпись).
 * Проверяется подпись И наличие endsAt/graceEndsAt. Подпись неверна —
 * токен не существует (никакого grace для подделки).
 */
function verifyTrialToken(token, publicKeyJwk, expectedFingerprint, nowMs, opts) {
  if (!token || typeof token !== 'string') return { valid: false, payload: null };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, payload: null };
  try {
    const payload = JSON.parse(b64urlToBuffer(parts[0]).toString('utf8'));
    // ПAN5-230: ключ — и JSON-строка, и JWK-объект (как в server-license).
    const jwk = typeof publicKeyJwk === 'string' ? JSON.parse(publicKeyJwk) : publicKeyJwk;
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!ok) return { valid: false, payload: null };
    // Санитарные границы дат: подпись защищает от подделки, но битый ответ
    // сервера не должен давать вечный триал или мёртвый grace.
    const { issuedAt, endsAt, graceEndsAt } = payload;
    if (![issuedAt, endsAt, graceEndsAt].every(Number.isFinite)) {
      return { valid: false, payload: null };
    }
    const SKEW_MS = 12 * 60 * 60 * 1000;
    // ПAN5-230: сохранённый токен «из будущего» ещё не выдан — не действует.
    // Исключение — свежий ответ сервера (allowFutureIssued): issuedAt там
    // серверное время, а часы ПК могли откатить назад; якорь serverAnchor
    // не даст триалу растянуться, длина токена капится ниже как обычно.
    const nowRef = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (!(opts && opts.allowFutureIssued) && issuedAt > nowRef + SKEW_MS) {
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
    // ПТРИАЛ230: токен с fingerprint привязан к ПК. Без ожидаемого
    // отпечатка или при несовпадении — невалиден (чужая копия не работает).
    // Токены без fingerprint (старый формат сервера) принимаются как раньше.
    // ПAN5-230: fingerprint:'' — битая привязка, а не «без привязки для
    // любого ПК»; привязка обязана быть SHA-256 хэшем.
    if ('fingerprint' in payload || 'hwidHash' in payload) {
      const boundTo = payload.fingerprint || payload.hwidHash;
      if (typeof boundTo !== 'string' || !/^[0-9a-f]{64}$/i.test(boundTo)) {
        return { valid: false, payload: null };
      }
      const expectedHash =
        typeof expectedFingerprint === 'string'
          ? expectedFingerprint
          : expectedFingerprint && expectedFingerprint.fingerprint;
      const exact = !!expectedHash && String(expectedHash).toLowerCase() === boundTo.toLowerCase();
      // ПAN5-230: замена 1 компонента переживается по 2-of-3, если
      // компоненты есть и в токене, и у текущего ПК.
      let byComponents = false;
      if (!exact && payload.components && expectedFingerprint && expectedFingerprint.components) {
        try {
          byComponents = require('./fingerprint.js').matchFingerprints(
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

// --- клиент ----------------------------------------------------------------
function defaultFingerprint(deps) {
  if (deps.getFingerprint) return deps.getFingerprint();
  try {
    // eslint-disable-next-line global-require
    const fp = require('./fingerprint.js');
    return fp.getFingerprint();
  } catch {
    return { fingerprint: '', components: {}, available: 0, weak: true };
  }
}

async function postTrial(deps, body) {
  const fetchImpl = deps.fetchImpl || fetch;
  const url = deps.workerUrl || TRIAL_WORKER_URL;
  const timeoutMs = Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0 ? deps.timeoutMs : 10000;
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
    // (captive-portal) не вешает checkTrial/startTrial навсегда.
    return await Promise.race([
      (async () => {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller ? controller.signal : undefined,
        });
        const answer = await res.json();
        // ПТРИАЛ230: HTTP-статус — часть вердикта. 5xx/403/404 (прокси,
        // captive-portal, битый воркер) — не вердикт о триале.
        const status = res && Number.isFinite(res.status) ? res.status : 200;
        if (![200, 201, 400, 409, 422, 429].includes(status)) {
          const e = new Error('trial_http_' + status);
          e.status = status;
          throw e;
        }
        return answer;
      })(),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadStored(deps) {
  const s = deps.storage || {};
  const get = (k) => (typeof s.get === 'function' ? s.get(k, null) : s[k] || null);
  const num = (v) => (Number.isFinite(v) ? v : null);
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
// и никогда назад (high-water mark): откат часов ПК триал не растягивает.
function serverAnchor(stored, payload) {
  const prev = Number.isFinite(stored?.lastServerTime) ? stored.lastServerTime : 0;
  return Math.max(prev, payload.issuedAt);
}
function tokenInfoOf(verified) {
  return verified?.valid
    ? {
        validSignature: true,
        issuedAt: verified.payload.issuedAt,
        endsAt: verified.payload.endsAt,
        graceEndsAt: verified.payload.graceEndsAt,
      }
    : null;
}
// ПТРИАЛ230 tombstone: серверный revoked/expired фиксируется локально и
// токен удаляется — офлайн-запуск отозванный триал не воскрешает.
// Снимается только новым валидным серверным токеном (answer.ok).
function tombstoneResult(stored) {
  const t = stored && stored.tombstone;
  if (!t || typeof t !== 'object') return null;
  if (t.reason !== 'revoked' && t.reason !== 'expired') return null;
  const state = t.reason === 'revoked' ? 'TRIAL_REVOKED' : 'TRIAL_EXPIRED';
  return {
    state,
    daysLeft: 0,
    warn: false,
    clockSkew: false,
    detail: t.reason,
    proAllowed: false,
    ...statusText(state, 0),
  };
}
function applyTombstone(deps, reason, now) {
  if (reason !== 'revoked' && reason !== 'expired') return;
  saveStored(deps, {
    trialToken: null,
    trialTombstone: { reason, at: now },
  });
}
// Битый ok:true (нет валидного подписанного токена): старый токен не затираем,
// Pro — только по ранее сохранённому валидному токену, иначе NETWORK_ERROR.
function badOkAnswer(deps, now, stored) {
  const tomb = tombstoneResult(stored);
  if (tomb) return tomb;
  const t = verifyTrialToken(
    stored.token,
    deps.publicKeyJwk || PUBLIC_KEY_JWK,
    deps.expectedFingerprint || stored.fingerprint,
    now,
  );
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
  const s = deps.storage || {};
  if (typeof s.set === 'function') {
    for (const [k, v] of Object.entries(patch)) s.set(k, v);
  } else {
    Object.assign(s, patch);
  }
}

// ПAN5-230: слабый отпечаток (нет хэша / <2 ядерных компонентов)
// решается локально — пустой HWID на сервер не отправляем.
function isWeakFingerprint(fp) {
  if (!fp || typeof fp.fingerprint !== 'string' || !/^[0-9a-f]{64}$/i.test(fp.fingerprint))
    return true;
  if (fp.weak === true) return true;
  if (Number.isFinite(fp.available) && fp.available < 2) return true;
  return false;
}
// Офлайн-решение по сохранённому токену (общий путь weak/bad_email/сети).
function storedOfflineResult(deps, now, stored, expectedFingerprint, detail) {
  const tomb = tombstoneResult(stored);
  if (tomb) return detail ? { ...tomb, detail } : tomb;
  const t = verifyTrialToken(
    stored.token,
    deps.publicKeyJwk || PUBLIC_KEY_JWK,
    expectedFingerprint || stored.fingerprint,
    now,
  );
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(t),
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt: stored.anchorLocalAt,
    serverAnswer: null,
  });
  return { ...ev, ...statusText(ev.state, ev.daysLeft), ...(detail ? { detail } : {}) };
}

/**
 * startTrial(email, deps) — начать триал. Возвращает
 * { state, daysLeft, proAllowed, title, subtitle, detail }.
 * Дубликат (тот же ПК или та же почта) — TRIAL_DENIED_DUPLICATE, а не
 * новый триал: сервер — единственный источник истины.
 */
async function startTrial(email, deps = {}) {
  const now = (deps.now || Date.now)();
  const fp = await defaultFingerprint(deps);
  if (isWeakFingerprint(fp)) {
    const stored = loadStored(deps);
    const offline = storedOfflineResult(deps, now, stored, null, 'weak_fingerprint');
    if (
      offline.proAllowed ||
      offline.state === 'TRIAL_REVOKED' ||
      offline.state === 'TRIAL_EXPIRED'
    )
      return { ...offline, serverReason: 'weak_fingerprint' };
    return {
      state: 'NO_TRIAL',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'weak_fingerprint',
      proAllowed: false,
      title: TRIAL_UI_TEXTS.weakFingerprintTitle,
      subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
      serverReason: 'weak_fingerprint',
    };
  }
  let answer = null;
  let networkOk = true;
  try {
    // ПТРИАЛ230/ПСЕКР230: как обещает UI — на сервер уходит только
    // SHA-256 хэш нормализованного email, сырой адрес не покидает ПК.
    const emailHash = crypto
      .createHash('sha256')
      .update(
        String(email || '')
          .trim()
          .toLowerCase(),
        'utf8',
      )
      .digest('hex');
    answer = await postTrial(deps, {
      action: 'start',
      email: emailHash,
      emailHash,
      fingerprint: fp.fingerprint,
      components: fp.components,
    });
  } catch {
    networkOk = false;
  }
  if (!networkOk || !answer) {
    const stored = loadStored(deps);
    const tomb = tombstoneResult(stored);
    if (tomb) return { ...tomb, detail: 'network_error_start' };
    const t = verifyTrialToken(
      stored.token,
      deps.publicKeyJwk || PUBLIC_KEY_JWK,
      fp.fingerprint || stored.fingerprint,
      now,
    );
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: stored.lastCheckAt,
      lastServerTime: stored.lastServerTime,
      anchorLocalAt: stored.anchorLocalAt,
      serverAnswer: null,
    });
    const text = statusText(ev.state, ev.daysLeft);
    return { ...ev, ...text, detail: 'network_error_start' };
  }
  if (answer.ok) {
    // Сначала подпись и форма, только потом сохранение: битый ok:true
    // не затирает хороший токен и не даёт Pro.
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, fp, now, {
      allowFutureIssued: true,
    });
    if (!t.valid) return badOkAnswer(deps, now, loadStored(deps));
    // ПAN5-230: ok:true с уже прошедшим endsAt токен не сохраняет и
    // tombstone не снимает — иначе офлайн-grace воскрешал истёкший триал.
    if (t.payload.endsAt <= now) {
      const tomb = tombstoneResult(loadStored(deps));
      if (tomb) return tomb;
      return {
        state: 'TRIAL_EXPIRED',
        daysLeft: 0,
        warn: false,
        clockSkew: false,
        detail: 'check_ok_past_ends',
        proAllowed: false,
        ...statusText('TRIAL_EXPIRED', 0),
      };
    }
    const anchor = serverAnchor(loadStored(deps), t.payload);
    saveStored(deps, {
      trialToken: answer.token,
      trialTombstone: null,
      trialFingerprint: fp.fingerprint || null,
      trialLastCheckAt: now,
      trialLastServerTime: anchor,
      trialAnchorLocalAt: now,
    });
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: now,
      lastServerTime: anchor,
      serverAnswer: { ok: true, endsAt: t.payload.endsAt },
    });
    const text = statusText(ev.state, ev.daysLeft);
    return { ...ev, ...text };
  }
  // Сервер отказал (дубликат / плохой email / слабый отпечаток):
  // локальный токен, если был, НЕ трогаем — отказ не стирает старый триал.
  const reasonMap = {
    duplicate_hwid: 'duplicate_hwid',
    duplicate_email: 'duplicate_email',
    bad_email: 'no_trial',
    weak_fingerprint: 'weak_fingerprint',
    rate_limited: 'rate_limited',
    revoked: 'revoked',
    expired: 'expired',
  };
  applyTombstone(deps, answer.reason, now);
  const storedRefusal = loadStored(deps);
  // ПAN5-230: bad_email/weak_fingerprint — не вердикт о существующем
  // триале: активный сохранённый триал не гасится ошибкой ввода.
  if (answer.reason === 'bad_email' || answer.reason === 'weak_fingerprint') {
    const offline = storedOfflineResult(deps, now, storedRefusal, fp, answer.reason);
    if (offline.proAllowed) {
      const note =
        answer.reason === 'bad_email'
          ? {
              title: 'Проверьте адрес почты',
              subtitle: 'Похоже, в адресе опечатка. Исправьте его и попробуйте ещё раз.',
            }
          : {
              title: TRIAL_UI_TEXTS.weakFingerprintTitle,
              subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
            };
      return { ...offline, ...note, serverReason: answer.reason };
    }
  }
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(
      verifyTrialToken(
        storedRefusal.token,
        deps.publicKeyJwk || PUBLIC_KEY_JWK,
        fp.fingerprint || storedRefusal.fingerprint,
        now,
      ),
    ),
    lastSuccessfulCheckAt: storedRefusal.lastCheckAt,
    lastServerTime: storedRefusal.lastServerTime,
    anchorLocalAt: storedRefusal.anchorLocalAt,
    serverAnswer: { ok: false, reason: reasonMap[answer.reason] || 'unknown' },
  });
  // bad_email — это не «нет триала», а ошибка ввода: честно называем её.
  const text =
    answer.reason === 'bad_email'
      ? {
          title: 'Проверьте адрес почты',
          subtitle: 'Похоже, в адресе опечатка. Исправьте его и попробуйте ещё раз.',
        }
      : answer.reason === 'weak_fingerprint'
        ? {
            title: TRIAL_UI_TEXTS.weakFingerprintTitle,
            subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
          }
        : statusText(ev.state, ev.daysLeft);
  return { ...ev, ...text, serverReason: answer.reason };
}

/**
 * checkTrial(deps) — проверка при запуске. Онлайн — сервер решает;
 * офлайн — подписанный токен (до endsAt, потом grace 2 дня).
 * Возвращает то же, что startTrial, плюс поле offline (bool).
 */
async function checkTrial(deps = {}) {
  const now = (deps.now || Date.now)();
  const stored = loadStored(deps);
  const fp = await defaultFingerprint(deps);
  // ПAN5-230: слабый отпечаток — офлайн-решение без отправки пустого HWID.
  if (isWeakFingerprint(fp)) {
    return { ...storedOfflineResult(deps, now, stored, null), offline: true };
  }
  let answer = null;
  let networkOk = true;
  try {
    answer = await postTrial(deps, {
      action: 'check',
      fingerprint: fp.fingerprint,
      components: fp.components,
    });
  } catch {
    networkOk = false;
  }
  const verified = verifyTrialToken(
    stored.token,
    deps.publicKeyJwk || PUBLIC_KEY_JWK,
    fp.fingerprint ? fp : stored.fingerprint,
    now,
  );
  const tokenInfo = tokenInfoOf(verified);

  if (!networkOk || !answer) {
    const tomb = tombstoneResult(stored);
    if (tomb) return { ...tomb, offline: true };
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfo,
      lastSuccessfulCheckAt: stored.lastCheckAt,
      lastServerTime: stored.lastServerTime,
      anchorLocalAt: stored.anchorLocalAt,
      serverAnswer: null,
    });
    const text = statusText(ev.state, ev.daysLeft);
    return { ...ev, ...text, offline: true };
  }
  if (answer.ok) {
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, fp, now, {
      allowFutureIssued: true,
    });
    if (!t.valid) return { ...badOkAnswer(deps, now, stored), offline: false };
    // ПAN5-230: ok:true с прошедшим endsAt не сохраняет токен и не
    // снимает tombstone (офлайн-grace истёкший триал не воскрешает).
    if (t.payload.endsAt <= now) {
      const tomb = tombstoneResult(stored);
      if (tomb) return { ...tomb, offline: false };
      return {
        state: 'TRIAL_EXPIRED',
        daysLeft: 0,
        warn: false,
        clockSkew: false,
        detail: 'check_ok_past_ends',
        proAllowed: false,
        ...statusText('TRIAL_EXPIRED', 0),
        offline: false,
      };
    }
    const anchor = serverAnchor(stored, t.payload);
    saveStored(deps, {
      trialToken: answer.token,
      trialTombstone: null,
      trialFingerprint: fp.fingerprint || null,
      trialLastCheckAt: now,
      trialLastServerTime: anchor,
      trialAnchorLocalAt: now,
    });
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: now,
      lastServerTime: anchor,
      serverAnswer: { ok: true, endsAt: t.payload.endsAt },
    });
    const text = statusText(ev.state, ev.daysLeft);
    return { ...ev, ...text, offline: false };
  }
  // ПТРИАЛ230: серверный revoked/expired — tombstone + удаление токена,
  // иначе следующий офлайн-запуск воскрешал отозванный триал в Pro.
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfo,
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    serverAnswer: { ok: false, reason: answer.reason },
  });
  applyTombstone(deps, answer.reason, now);
  const text = statusText(ev.state, ev.daysLeft);
  return { ...ev, ...text, offline: false, serverReason: answer.reason };
}

/** getStatus(deps) — локальное решение без сети (для UI между проверками). */
function getStatus(deps = {}) {
  const now = (deps.now || Date.now)();
  const stored = loadStored(deps);
  // High-water ratchet: якорь продвигается за реально прошедшим временем
  // (не чаще раза в 5 минут записи), чтобы перевод часов вперёд-назад
  // не возвращал уже прошедшее время триала.
  if (stored.lastServerTime !== null && stored.anchorLocalAt !== null) {
    const eff = stored.lastServerTime + Math.max(0, now - stored.anchorLocalAt);
    // ПAN5-230: ratchet с капом — мгновенный скачок часов за пределы
    // grace токена (+12ч скос) якорь не двигает: после коррекции часов
    // триал не убит навсегда. Реальное истечение и так видит raw now.
    const anchorToken = verifyTrialToken(
      stored.token,
      deps.publicKeyJwk || PUBLIC_KEY_JWK,
      deps.expectedFingerprint || stored.fingerprint,
      stored.lastServerTime,
    );
    const cap = anchorToken.valid ? anchorToken.payload.graceEndsAt + 12 * 60 * 60 * 1000 : null;
    if (eff - stored.lastServerTime > 5 * 60 * 1000 && (cap === null || eff <= cap)) {
      saveStored(deps, { trialLastServerTime: eff, trialAnchorLocalAt: now });
      stored.lastServerTime = eff;
      stored.anchorLocalAt = now;
    }
  }
  const tomb = tombstoneResult(stored);
  if (tomb) return tomb;
  // ПAN5-230: токен сверяется с текущим ПК (expectedFingerprint),
  // а не с сохранённым trialFingerprint — копия store на чужом ПК не Pro.
  const verified = verifyTrialToken(
    stored.token,
    deps.publicKeyJwk || PUBLIC_KEY_JWK,
    deps.expectedFingerprint || stored.fingerprint,
    now,
  );
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(verified),
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt: stored.anchorLocalAt,
    serverAnswer: null,
  });
  return { ...ev, ...statusText(ev.state, ev.daysLeft) };
}

module.exports = {
  TRIAL_WORKER_URL,
  TRIAL_UI_TEXTS,
  formatDaysLeft,
  statusText,
  verifyTrialToken,
  startTrial,
  checkTrial,
  getStatus,
};
