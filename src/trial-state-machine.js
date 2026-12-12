// КОПИЯ 10.12.2026 из ~/workspace/github-ops13/trial-antiabuse/ (trial-state-machine.js).
// В живом дереве — без правок логики; wiring — в hwid-license.js.
// Blitz Stats — state-машина пробного периода (3 дня), чистая логика, без I/O.
// Использование: main-процесс .exe вызывает evaluateTrial() при запуске,
// после каждой онлайн-проверки и раз в сутки по таймеру. Renderer получает
// только готовый статус и текст (см. trial-state-machine.md) — решения здесь.
//
// Числа (единый источник для триала; расходятся с платной лицензией
// намеренно — см. trial-state-machine.md § «Почему grace триала — 2 дня,
// а лицензии — 14»):
//   TRIAL_DAYS = 3 — длина пробного периода (задание пользователя).
//   TRIAL_OFFLINE_GRACE_DAYS = 2 — офлайн-льгота ПОСЛЕ конца триала:
//     если последняя успешная проверка была до конца триала, а потом
//     интернет пропал, Pro работает ещё до 2 дней. Это льгота для
//     честного пользователя, у которого умер интернет на 3-й день, —
//     НЕ продление триала: онлайн сервер заканчивает триал ровно в endsAt.
//   WARN_AFTER_DAYS = 1 — предупреждение «триал скоро закончится»
//     с последнего дня триала (когда остался <= 1 день).
//   CLOCK_SKEW: часы переведены назад — триал не продлевается:
//     эффективное now = max(now, lastServerTime), где lastServerTime —
//     серверное время последней успешной проверки.
//
// Состояния:
//   NO_TRIAL | TRIAL_ACTIVE | TRIAL_GRACE | TRIAL_EXPIRED |
//   TRIAL_DENIED_DUPLICATE | TRIAL_REVOKED | NETWORK_ERROR
//
// Правила:
//  - Ответ сервера — высший приоритет: expired / revoked / duplicate
//    вступают в силу СРАЗУ при онлайн-ответе, grace их не покрывает.
//  - Нет сети — НЕ блокировка до конца токена: подписанный Ed25519-токен
//    с endsAt — доказательство триала без сервера; после endsAt —
//    ещё до 2 дней grace (см. выше), потом TRIAL_EXPIRED (Free-режим,
//    данные не теряются, Pro возвращается только покупкой).
//  - Поддельный/просроченный токен офлайн — NO_TRIAL, а не grace:
//    grace даётся только валидному токену, выданному сервером.
//  - Триал нельзя «перезапустить» локально: удаление файлов/переустановка
//    не создаёт новый триал — сервер помнит HWID и email (см. trial-server).

const TRIAL_DAYS = 3;
const TRIAL_OFFLINE_GRACE_DAYS = 2;
const WARN_AFTER_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATES = Object.freeze([
  'NO_TRIAL',
  'TRIAL_ACTIVE',
  'TRIAL_GRACE',
  'TRIAL_EXPIRED',
  'TRIAL_DENIED_DUPLICATE',
  'TRIAL_REVOKED',
  'NETWORK_ERROR',
]);

/**
 * evaluateTrial({ now, token, lastSuccessfulCheckAt, lastServerTime, serverAnswer })
 *   now — ms (системные часы); token — null | { validSignature, endsAt, graceEndsAt };
 *   lastSuccessfulCheckAt — ms последней успешной онлайн-проверки (или null);
 *   lastServerTime — серверное время, увиденное при последней проверке (или null);
 *   serverAnswer — null (нет ответа) | { ok:true, endsAt } | { ok:false, reason }.
 * reason сервера: 'expired' | 'revoked' | 'duplicate_hwid' | 'duplicate_email' |
 *   'no_trial' | 'rate_limited' | 'weak_fingerprint'.
 * Возвращает { state, daysLeft, warn, clockSkew, detail, proAllowed }.
 * daysLeft — дней триала осталось (может быть дробным; null, когда неприменимо).
 * proAllowed — разрешены ли Pro-функции в этом состоянии (единственное место,
 * где это решается: UI только читает флаг).
 */
function evaluateTrial(input = {}) {
  // Битое время (NaN/Infinity/строка из повреждённого store) — никогда не Pro:
  // невозможное честно называем сетевой ошибкой, а не активным триалом.
  if (input.now !== undefined && input.now !== null && !Number.isFinite(input.now)) {
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'bad_now',
      proAllowed: false,
    };
  }
  const rawNow = Number.isFinite(input.now) ? input.now : Date.now();
  const lastServerTime = Number.isFinite(input.lastServerTime) ? input.lastServerTime : null;
  const token = input.token || null;
  let ans = input.serverAnswer || null;

  // Часы назад: эффективное время не может быть раньше последнего
  // серверного времени — иначе перевод часов назад продлевал бы триал.
  const clockSkew = lastServerTime !== null && rawNow < lastServerTime;
  // Эффективное время: не раньше серверного якоря и с учётом реально
  // прошедшего времени от локального момента якоря — иначе откат часов
  // замораживал бы триал на issuedAt и растягивал его офлайн.
  let now = rawNow;
  if (lastServerTime !== null) {
    now = Math.max(now, lastServerTime);
    if (Number.isFinite(input.anchorLocalAt)) {
      now = Math.max(now, lastServerTime + Math.max(0, rawNow - input.anchorLocalAt));
    }
  }

  const out = (state, daysLeft, warn, detail, proAllowed) => ({
    state,
    daysLeft,
    warn,
    clockSkew,
    detail,
    proAllowed,
  });

  // 1. Явный ответ сервера — высший приоритет.
  // Исключение: rate_limited — это не вердикт о триале, а «попробуй
  // позже». При валидном токене падаем в офлайн-ветку по токену
  // (пользователя не выкидывает из Pro на минуту из-за лимита);
  // без токена — NETWORK_ERROR, а не NO_TRIAL.
  if (ans && ans.ok === false && ans.reason === 'rate_limited') {
    // ПAN4-230: validSignature — строго boolean true, строка 'false' не Pro.
    if (token && token.validSignature === true) ans = null;
    else return out('NETWORK_ERROR', null, false, 'rate_limited', false);
  }
  if (ans && ans.ok === false) {
    switch (ans.reason) {
      case 'revoked':
        return out('TRIAL_REVOKED', 0, false, 'revoked', false);
      case 'expired':
        return out('TRIAL_EXPIRED', 0, false, 'expired', false);
      case 'duplicate_hwid':
        return out('TRIAL_DENIED_DUPLICATE', 0, false, 'duplicate_hwid', false);
      case 'duplicate_email':
        return out('TRIAL_DENIED_DUPLICATE', 0, false, 'duplicate_email', false);
      case 'no_trial':
        return out('NO_TRIAL', null, false, 'no_trial', false);
      case 'weak_fingerprint':
        return out('NO_TRIAL', null, false, 'weak_fingerprint', false);
      default:
        return out('NETWORK_ERROR', null, false, 'unknown_reason', false);
    }
  }
  if (ans && ans.ok === true) {
    // ПТРИАЛ230: ok:true без валидного подписанного токена — не доказательство
    // триала: неподписанный endsAt из ответа Pro не даёт.
    if (!token || token.validSignature !== true) {
      return out('NETWORK_ERROR', null, false, 'ok_without_valid_token', false);
    }
    const endsAt = cappedEndsAt(token);
    if (endsAt === null) return out('NETWORK_ERROR', null, false, 'ok_without_ends', false);
    if (endsAt <= now) return out('TRIAL_EXPIRED', 0, false, 'check_ok_past_ends', false);
    const daysLeft = (endsAt - now) / DAY_MS;
    return out('TRIAL_ACTIVE', daysLeft, daysLeft <= WARN_AFTER_DAYS, 'check_ok', true);
  }

  // 2. Нет ответа сервера — офлайн-ветка по подписанному токену.
  if (!token || token.validSignature !== true) {
    // Токена нет или подпись не сошлась: grace не даём. Если когда-то
    // была успешная проверка, но токен потерян/подделан — это не триал.
    return out('NO_TRIAL', null, false, token ? 'token_invalid' : 'never_checked', false);
  }
  const endsAt = cappedEndsAt(token);
  if (!Number.isFinite(endsAt)) {
    return out('NO_TRIAL', null, false, 'token_no_expiry', false);
  }
  // ПТРИАЛ230: grace дольше 2 дней (+12ч skew) — невалидный токен
  // целиком, а не обрезанный: graceEndsAt через 10 лет Pro не даёт.
  const graceCap = endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS + 12 * 60 * 60 * 1000;
  if (Number.isFinite(token.graceEndsAt) && token.graceEndsAt > graceCap) {
    return out('NO_TRIAL', null, false, 'token_bad_grace', false);
  }
  const graceEndsAt = Number.isFinite(token.graceEndsAt)
    ? token.graceEndsAt
    : endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS;
  if (graceEndsAt < endsAt) {
    return out('NO_TRIAL', null, false, 'token_bad_grace', false);
  }
  if (now < endsAt) {
    const daysLeft = (endsAt - now) / DAY_MS;
    return out('TRIAL_ACTIVE', daysLeft, daysLeft <= WARN_AFTER_DAYS, 'offline_token_valid', true);
  }
  if (now < graceEndsAt) {
    // Льгота: интернет пропал до конца триала, токен честный, сервер
    // недоступен — Pro живёт до graceEndsAt, потом честно заканчивается.
    // NB: grace НЕ продлевает триал онлайн — при первой же проверке
    // сервер скажет expired, и это состояние закончится сразу.
    const daysLeft = 0;
    return out('TRIAL_GRACE', daysLeft, true, 'offline_grace_after_trial', true);
  }
  return out('TRIAL_EXPIRED', 0, false, 'trial_and_grace_over', false);
}

// Событийная обёртка для main-процесса: какой переход совершить по событию.
// Возвращает новый state; чистая функция, состояние хранит вызывающий код.
// Кап endsAt по issuedAt: триал длиннее TRIAL_DAYS (+12ч skew) невозможен.
function cappedEndsAt(token) {
  if (!token || !Number.isFinite(token.endsAt)) return null;
  // ПAN4-230: без issuedAt длину триала не проверить — endsAt через
  // 10 лет без даты выдачи Pro не даёт.
  if (!Number.isFinite(token.issuedAt)) return null;
  const cap = token.issuedAt + TRIAL_DAYS * DAY_MS + 12 * 60 * 60 * 1000;
  if (token.endsAt > cap) return null;
  if (token.endsAt <= token.issuedAt) return null;
  return token.endsAt;
}

function transition(state, event) {
  // ПТРИАЛ230: отозванный/дубликат — терминальные: CHECK_OK/TRIAL_STARTED
  // их не воскрешают (новый триал возможен только новым серверным токеном
  // через evaluateTrial, а не локальным переходом).
  // ПAN4-230: терминальность полная — и PURCHASED не переводит revoked
  // в NO_TRIAL с последующим локальным TRIAL_STARTED в активный триал;
  // истёкший триал CHECK_OK/TRIAL_STARTED тоже не воскрешают.
  if (state === 'TRIAL_REVOKED' || state === 'TRIAL_DENIED_DUPLICATE') {
    return state;
  }
  if (
    state === 'TRIAL_EXPIRED' &&
    (event === 'CHECK_OK' || event === 'TRIAL_STARTED' || event === 'CHECK_OFFLINE')
  ) {
    return state;
  }
  switch (event) {
    case 'TRIAL_STARTED':
      return 'TRIAL_ACTIVE';
    case 'CHECK_OK':
      return 'TRIAL_ACTIVE';
    case 'CHECK_EXPIRED':
      return 'TRIAL_EXPIRED';
    case 'CHECK_REVOKED':
      return 'TRIAL_REVOKED';
    case 'CHECK_DUPLICATE':
      return 'TRIAL_DENIED_DUPLICATE';
    case 'CHECK_NO_TRIAL':
      return 'NO_TRIAL';
    case 'CHECK_OFFLINE': // сеть пропала — итог решает evaluateTrial() по токену
      return state === 'TRIAL_ACTIVE' ? 'TRIAL_ACTIVE' : state;
    case 'GRACE_EXPIRED':
      return 'TRIAL_EXPIRED';
    case 'PURCHASED':
      return 'NO_TRIAL'; // триал закрыт покупкой Pro (дальше — лицензия)
    default:
      return state;
  }
}

// ---------- 2.3.0 (П11, п.145): JSON-контракт состояний доступа ----------
// Единый сериализуемый контракт для UI/IPC/диагностики: триал и
// лицензия сводятся к одному состоянию. Главный инвариант: неопределён-
// ность (нет сети без валидного токена, битый вход, неизвестный ответ)
// НИКОГДА не даёт Pro — proAllowed:true только при подтверждённом
// сервере либо валидном офлайн-токене в сроке/grace.
const ACCESS_CONTRACT_VERSION = 1;
const ACCESS_STATES = Object.freeze([
  'free',
  'trial_active',
  'trial_grace',
  'trial_expired',
  'trial_duplicate',
  'trial_revoked',
  'license_active',
  'license_offline_grace',
  'license_expired',
  'license_revoked',
  'license_bound_other_pc',
  'unknown',
]);
const ACCESS_PRO_STATES = Object.freeze([
  'trial_active',
  'trial_grace',
  'license_active',
  'license_offline_grace',
]);
const TRIAL_TO_ACCESS = Object.freeze({
  NO_TRIAL: 'free',
  TRIAL_ACTIVE: 'trial_active',
  TRIAL_GRACE: 'trial_grace',
  TRIAL_EXPIRED: 'trial_expired',
  TRIAL_DENIED_DUPLICATE: 'trial_duplicate',
  TRIAL_REVOKED: 'trial_revoked',
  NETWORK_ERROR: 'unknown',
});

// input: { trial: evaluateTrial()-результат|null,
//          license: {state, certainty, daysLeft, reason}|null, now }
// license.state — из ACCESS_STATES (license_*), certainty —
// 'confirmed' (ответ сервера/подписанный токен) | 'offline' |
// 'uncertain'. Приоритет: подтверждённый вердикт лицензии (включая
// жёсткий отказ) > триал > неопределённость. Неподтверждённая
// лицензия Pro не даёт и триал не перекрывает.
function buildAccessContract(input) {
  const inp = input && typeof input === 'object' ? input : {};
  // ПAN4-230: now вне диапазона Date (9e15) — не RangeError в toISOString.
  const now = Number.isFinite(inp.now) && Math.abs(inp.now) <= 8.64e15 ? inp.now : Date.now();
  const lic = inp.license && typeof inp.license === 'object' ? inp.license : null;
  const trial = inp.trial && typeof inp.trial === 'object' ? inp.trial : null;
  const make = (state, certainty, reason, daysLeft, proGate) => ({
    version: ACCESS_CONTRACT_VERSION,
    state: state,
    // ПТРИАЛ230: отрицательные дни — срок вышел, Pro нет, как ни назови состояние.
    // ПAN4-230: явный proAllowed:false источника (триала) не перекрывается
    // самим названием состояния.
    proAllowed:
      ACCESS_PRO_STATES.includes(state) &&
      certainty !== 'uncertain' &&
      proGate !== false &&
      !(Number.isFinite(daysLeft) && daysLeft < 0),
    certainty: certainty,
    reason: reason || null,
    daysLeft: Number.isFinite(daysLeft) ? daysLeft : null,
    checkedAt: new Date(now).toISOString(),
  });
  if (lic && ACCESS_STATES.includes(lic.state) && lic.state.startsWith('license_')) {
    if (lic.certainty === 'confirmed' || lic.certainty === 'offline') {
      return make(lic.state, lic.certainty, lic.reason, lic.daysLeft);
    }
    if (!trial) return make('unknown', 'uncertain', lic.reason || 'license-uncertain', null);
  }
  if (trial && TRIAL_TO_ACCESS[trial.state]) {
    const state = TRIAL_TO_ACCESS[trial.state];
    if (state === 'unknown') return make('unknown', 'uncertain', trial.detail, null);
    // proAllowed триала перепроверяем по состоянию: битый объект с
    // proAllowed:true при истёкшем триале контракт не пропустит.
    const certainty =
      trial.detail === 'offline_token_valid' || trial.detail === 'offline_grace_after_trial'
        ? 'offline'
        : 'confirmed';
    return make(state, certainty, trial.detail, trial.daysLeft, trial.proAllowed === true);
  }
  if (lic) return make('unknown', 'uncertain', lic.reason || 'license-uncertain', null);
  return make('free', 'confirmed', 'no-trial-no-license', null);
}

// Валидация контракта (IPC/диагностика): схема, типы, согласованность
// proAllowed с состоянием и JSON-сериализуемость без потерь.
function validateAccessContract(contract) {
  const errors = [];
  const c = contract;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, errors: ['not-object'] };
  if (c.version !== ACCESS_CONTRACT_VERSION) errors.push('bad-version');
  if (!ACCESS_STATES.includes(c.state)) errors.push('bad-state');
  if (typeof c.proAllowed !== 'boolean') errors.push('bad-proAllowed');
  if (!['confirmed', 'offline', 'uncertain'].includes(c.certainty)) errors.push('bad-certainty');
  if (c.proAllowed === true && !ACCESS_PRO_STATES.includes(c.state))
    errors.push('pro-without-pro-state');
  if (c.proAllowed === true && c.certainty === 'uncertain') errors.push('pro-from-uncertainty');
  if (c.daysLeft !== null && !Number.isFinite(c.daysLeft)) errors.push('bad-daysLeft');
  if (c.proAllowed === true && Number.isFinite(c.daysLeft) && c.daysLeft < 0)
    errors.push('pro-with-negative-days');
  // Строгая схема: лишние поля (секреты в контракте) запрещены.
  const allowed = [
    'version',
    'state',
    'proAllowed',
    'certainty',
    'reason',
    'daysLeft',
    'checkedAt',
  ];
  for (const k of Object.keys(c)) if (!allowed.includes(k)) errors.push('extra-field:' + k);
  // ПAN4-230: reason — только строка/null (объект мог нести секреты),
  // checkedAt — не из далёкого будущего.
  if (c.reason !== null && c.reason !== undefined && typeof c.reason !== 'string')
    errors.push('bad-reason');
  if (typeof c.checkedAt !== 'string' || !Number.isFinite(Date.parse(c.checkedAt)))
    errors.push('bad-checkedAt');
  else if (Date.parse(c.checkedAt) > Date.now() + 24 * 60 * 60 * 1000)
    errors.push('checkedAt-in-future');
  try {
    const round = JSON.parse(JSON.stringify(c));
    if (round.state !== c.state || round.proAllowed !== c.proAllowed)
      errors.push('json-roundtrip-loss');
  } catch {
    errors.push('not-json-serializable');
  }
  return { ok: errors.length === 0, errors: errors };
}

module.exports = {
  TRIAL_DAYS,
  TRIAL_OFFLINE_GRACE_DAYS,
  WARN_AFTER_DAYS,
  DAY_MS,
  STATES,
  evaluateTrial,
  transition,
  ACCESS_CONTRACT_VERSION,
  ACCESS_STATES,
  ACCESS_PRO_STATES,
  buildAccessContract,
  validateAccessContract,
};
