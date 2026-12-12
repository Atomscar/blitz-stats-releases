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
//     на сервер уходят только SHA-256-хэши компонентов и SHA-256 email.
//     Сам email в запросе есть (иначе сервер не посчитает его хэш),
//     но сервер его НЕ хранит — только хэш (см. privacy-trial.md).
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

function formatDaysLeft(daysLeft) {
  if (daysLeft === null || daysLeft === undefined || !Number.isFinite(daysLeft)) {
    return 'несколько дней';
  }
  if (daysLeft <= 0) return '0 дней';
  if (daysLeft >= 1) {
    const d = Math.ceil(daysLeft);
    if (d === 1) return '1 день';
    if (d >= 2 && d <= 4) return `${d} дня`;
    return `${d} дней`;
  }
  const hours = Math.max(1, Math.ceil(daysLeft * 24));
  if (hours === 1) return '1 час';
  if (hours >= 2 && hours <= 4) return `${hours} часа`;
  return `${hours} часов`;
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
function verifyTrialToken(token, publicKeyJwk) {
  if (!token || typeof token !== 'string') return { valid: false, payload: null };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, payload: null };
  try {
    const payload = JSON.parse(b64urlToBuffer(parts[0]).toString('utf8'));
    const key = crypto.createPublicKey({ key: JSON.parse(publicKeyJwk), format: 'jwk' });
    const ok = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!ok) return { valid: false, payload: null };
    // Санитарные границы дат: подпись защищает от подделки, но битый ответ
    // сервера не должен давать вечный триал или мёртвый grace.
    const { issuedAt, endsAt, graceEndsAt } = payload;
    if (![issuedAt, endsAt, graceEndsAt].every(Number.isFinite)) {
      return { valid: false, payload: null };
    }
    const SKEW_MS = 12 * 60 * 60 * 1000;
    if (endsAt <= issuedAt || endsAt - issuedAt > sm.TRIAL_DAYS * sm.DAY_MS + SKEW_MS) {
      return { valid: false, payload: null };
    }
    if (
      graceEndsAt < endsAt ||
      graceEndsAt - endsAt > sm.TRIAL_OFFLINE_GRACE_DAYS * sm.DAY_MS + SKEW_MS
    ) {
      return { valid: false, payload: null };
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
    const res = await Promise.race([
      fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined,
      }),
      timeout,
    ]);
    return await res.json();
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
        endsAt: verified.payload.endsAt,
        graceEndsAt: verified.payload.graceEndsAt,
      }
    : null;
}
// Битый ok:true (нет валидного подписанного токена): старый токен не затираем,
// Pro — только по ранее сохранённому валидному токену, иначе NETWORK_ERROR.
function badOkAnswer(deps, now, stored) {
  const t = verifyTrialToken(stored.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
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

/**
 * startTrial(email, deps) — начать триал. Возвращает
 * { state, daysLeft, proAllowed, title, subtitle, detail }.
 * Дубликат (тот же ПК или та же почта) — TRIAL_DENIED_DUPLICATE, а не
 * новый триал: сервер — единственный источник истины.
 */
async function startTrial(email, deps = {}) {
  const now = (deps.now || Date.now)();
  const fp = await defaultFingerprint(deps);
  let answer = null;
  let networkOk = true;
  try {
    answer = await postTrial(deps, {
      action: 'start',
      email,
      fingerprint: fp.fingerprint,
      components: fp.components,
    });
  } catch {
    networkOk = false;
  }
  if (!networkOk || !answer) {
    const stored = loadStored(deps);
    const t = verifyTrialToken(stored.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
    const ev = sm.evaluateTrial({
      now,
      token: t.valid
        ? { validSignature: true, endsAt: t.payload.endsAt, graceEndsAt: t.payload.graceEndsAt }
        : null,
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
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
    if (!t.valid) return badOkAnswer(deps, now, loadStored(deps));
    const anchor = serverAnchor(loadStored(deps), t.payload);
    saveStored(deps, {
      trialToken: answer.token,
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
  };
  const storedRefusal = loadStored(deps);
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(verifyTrialToken(storedRefusal.token, deps.publicKeyJwk || PUBLIC_KEY_JWK)),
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
  const verified = verifyTrialToken(stored.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  const tokenInfo = verified.valid
    ? {
        validSignature: true,
        endsAt: verified.payload.endsAt,
        graceEndsAt: verified.payload.graceEndsAt,
      }
    : null;

  if (!networkOk || !answer) {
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
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
    if (!t.valid) return { ...badOkAnswer(deps, now, stored), offline: false };
    const anchor = serverAnchor(stored, t.payload);
    saveStored(deps, {
      trialToken: answer.token,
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
  // Сервер сказал: триала нет / истёк / отозван. Локальный токен при этом
  // НЕ удаляем сразу: если сервер сказал expired, а токен ещё в grace —
  // grace уже не действует (сервер — истина), но токен пригодится как
  // доказательство для поддержки. Хранилище чистится только покупкой.
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfo,
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    serverAnswer: { ok: false, reason: answer.reason },
  });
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
    if (eff - stored.lastServerTime > 5 * 60 * 1000) {
      saveStored(deps, { trialLastServerTime: eff, trialAnchorLocalAt: now });
      stored.lastServerTime = eff;
      stored.anchorLocalAt = now;
    }
  }
  const verified = verifyTrialToken(stored.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  const ev = sm.evaluateTrial({
    now,
    token: verified.valid
      ? {
          validSignature: true,
          endsAt: verified.payload.endsAt,
          graceEndsAt: verified.payload.graceEndsAt,
        }
      : null,
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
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
