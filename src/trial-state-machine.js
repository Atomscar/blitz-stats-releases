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

// Распил 2.3.0: ядро триала (константы, evaluateTrial с серверным
// якорем, transition) — в trial-state-machine-core.js дословно; здесь
// JSON-контракт состояний доступа (п.145), API прежний, реэкспорт
// ядра — те же ссылки (===).
const { parseServerTsMs } = require('./server-license-core.js'); // ПDH1646D16-ZFH05 единый строгий разбор момента, модуль уже в build.files
const {
  TRIAL_DAYS,
  TRIAL_OFFLINE_GRACE_DAYS,
  WARN_AFTER_DAYS,
  DAY_MS,
  STATES,
  evaluateTrial,
  transition,
} = require('./trial-state-machine-core.js');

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
  'license_frozen',
  'license_deactivated',
  'license_blocked',
  'license_bound_other_pc',
  'unknown',
]);
const ACCESS_PRO_STATES = Object.freeze([
  'trial_active',
  'trial_grace',
  'license_active',
  'license_offline_grace',
]);
// ПDK5-230 (DK18/DK19): капы контракта доступа. Лицензия — максимум
// ~10 лет дней (план pro-3650), триал — его длина + grace/skew; reason —
// короткая строка, checkedAt — не из 1970 и не из далёкого будущего.
const MAX_CONTRACT_DAYS_LEFT = 3660;
// П28LI28 (LL02): кап дней по состоянию, не общий 3+2+1: активный
// триал не шире его длины, льгота — не шире льготы; +0,5 — допуск
// skew 12ч, как cappedEndsAt/graceCap ядра.
const trialDaysCap = (s) =>
  s === 'trial_active'
    ? TRIAL_DAYS + 0.5
    : s === 'trial_grace'
      ? TRIAL_OFFLINE_GRACE_DAYS + 0.5
      : null;
const MAX_CONTRACT_REASON = 256;
const MIN_CONTRACT_CHECKED_AT = Date.UTC(2020, 0, 1);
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
// DH1804D16-ZGE07: одна нормализация proAllowed для триала и лицензии:
// признанные формы разрешения/запрета, непризнанная — null
// (неопределённость без Pro), отсутствие — undefined.
function normProAllowed230(pa) {
  if (pa === undefined) return undefined;
  if (pa === true || pa === 1) return true;
  if (pa === false || pa === 0) return false;
  if (typeof pa === 'string') {
    const t = pa.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(t))
      return true;
    if (['false', '0', 'no', 'n', 'off', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(t))
      return false;
  }
  return null;
}
function buildAccessContractInner(input) {
  const inp = input && typeof input === 'object' ? input : {};
  // ПAN4-230: now вне диапазона Date (9e15) — не RangeError в toISOString.
  // GX08-230: now из далёкого будущего (2099) не эмитится в checkedAt —
  // контракт обязан проходить собственную валидацию (checkedAt-in-future).
  const nowParsedZFH = parseServerTsMs(inp.now); // ПDH1646D16-ZFH05 секунды/строка/ISO — тот же момент
  const now =
    Number.isFinite(nowParsedZFH) &&
    nowParsedZFH >= MIN_CONTRACT_CHECKED_AT &&
    nowParsedZFH <= Date.now() + 24 * 60 * 60 * 1000
      ? nowParsedZFH
      : Date.now();
  const lic = inp.license && typeof inp.license === 'object' ? inp.license : null;
  const trial = inp.trial && typeof inp.trial === 'object' ? inp.trial : null;
  const make = (rawState, certainty, reason, daysLeft, proGate, perpetual) => {
    // CD-HB06: offline-вердикт не повышается до confirmed: активная
    // лицензия без подтверждения сервера — честный offline_grace.
    const state =
      rawState === 'license_active' && certainty === 'offline' ? 'license_offline_grace' : rawState;
    // M12c: контракт обязан проходить собственную валидацию: дни
    // клампятся в диапазон, pro-состояние без Pro при положительных
    // днях не эмитится (gate закрыт — состояние free/unknown).
    let days = Number.isFinite(daysLeft)
      ? Math.max(0, Math.min(MAX_CONTRACT_DAYS_LEFT, daysLeft))
      : null;
    if (trialDaysCap(state) != null && days != null) days = Math.min(days, trialDaysCap(state));
    const proAllowed =
      ACCESS_PRO_STATES.includes(state) &&
      certainty !== 'uncertain' &&
      proGate !== false &&
      // GC18-230 + П26EC-UB03: активный триал/лицензия с daysLeft=0 —
      // срок вышел; оба grace с 0/null — легитимная льгота (остаток
      // основного срока, льготное окно отдельное).
      !(
        // П28LI28 (LL01): понижение license_active→offline_grace не
        // воскрешает истёкший остаток: ноль судится по исходному
        // состоянию, прямая льгота с нулём по-прежнему легитимна.
        (rawState === 'license_active' ||
          (state !== 'trial_grace' && state !== 'license_offline_grace')) &&
        Number.isFinite(daysLeft) &&
        daysLeft <= 0
      ) &&
      // GX07-230: Pro без daysLeft — не Pro, кроме KA02-230 бессрочной
      // лицензии и grace-состояний.
      !(
        ACCESS_PRO_STATES.includes(state) &&
        daysLeft == null &&
        !perpetual &&
        state !== 'trial_grace' &&
        // DH1804D16-ZGE08: понижение license_active в offline_grace
        // без остатка и без бессрочности льготу не создаёт — отсутствие
        // остатка судится по исходному состоянию, как ноль LL01;
        // прямая льгота с null по-прежнему легитимна.
        (rawState === 'license_active' || state !== 'license_offline_grace')
      ) &&
      !(daysLeft != null && !Number.isFinite(daysLeft)) &&
      !(Number.isFinite(daysLeft) && daysLeft < 0) &&
      !(Number.isFinite(daysLeft) && daysLeft > MAX_CONTRACT_DAYS_LEFT) &&
      !(trialDaysCap(state) != null && Number.isFinite(daysLeft) && daysLeft > trialDaysCap(state));
    // ПJL-230 (JL07): *_active без положительных дней — не active:
    // license_active с daysLeft 0/null раньше проходил собственную
    // валидацию. Grace-состояния с 0/null легитимны (льгота/токен).
    /* П26EC-UB03: Pro-состояние без Pro не эмитится никогда; понижение
       сохраняет офлайн-честность, абсурдные дни — unknown. */
    const effState =
      // П28MH28 (MH08): явная неопределённость активного триала/льготы
      // (и лицензии) — unknown/uncertain, а не подтверждённый free:
      // неопределённость не перекрывает повторный старт/проверку.
      ACCESS_PRO_STATES.includes(state) && certainty === 'uncertain'
        ? 'unknown'
        : ACCESS_PRO_STATES.includes(state) && !proAllowed
          ? state.startsWith('trial_')
            ? certainty === 'offline'
              ? 'trial_expired'
              : 'free'
            : Number.isFinite(daysLeft) && daysLeft > MAX_CONTRACT_DAYS_LEFT
              ? 'unknown'
              : 'license_expired'
          : state;
    // M12c/GC19-230: дни живут только у Pro-состояний. Понижение в
    // free/unknown (и прямые expired/revoked с чужими днями) не несёт
    // daysLeft>0 — иначе собственный validateAccessContract режет
    // контракт как daysLeft-without-pro-state.
    if (!ACCESS_PRO_STATES.includes(effState)) days = null;
    // ПEF-TOPA-230 (№68 M12c): certainty нормализуется под итоговое
    // состояние, как требует validateAccessContract (KA31): free —
    // только confirmed (битый trial NO_TRIAL с detail
    // offline_token_valid давал free+offline и собственный validate
    // резал контракт), license_active — confirmed,
    // license_offline_grace — offline, unknown — uncertain.
    const CERTAINTY_OK = {
      free: ['confirmed'],
      trial_active: ['confirmed', 'offline'],
      trial_grace: ['confirmed', 'offline'],
      trial_expired: ['confirmed', 'offline'],
      trial_duplicate: ['confirmed', 'offline'],
      trial_revoked: ['confirmed', 'offline'],
      license_active: ['confirmed'],
      license_offline_grace: ['offline'],
      license_expired: ['confirmed', 'offline'],
      license_revoked: ['confirmed', 'offline', 'uncertain'],
      license_frozen: ['confirmed', 'offline', 'uncertain'],
      license_deactivated: ['confirmed', 'offline', 'uncertain'],
      license_blocked: ['confirmed', 'offline', 'uncertain'],
      license_bound_other_pc: ['confirmed', 'offline', 'uncertain'],
      unknown: ['uncertain'],
    };
    const okCert = CERTAINTY_OK[effState] || ['confirmed'];
    const effCertainty = okCert.includes(certainty) ? certainty : okCert[0];
    return {
      version: ACCESS_CONTRACT_VERSION,
      state: effState,
      proAllowed: proAllowed,
      certainty: effCertainty,
      // GC19-230: reason — только код из allowlist-формы, не текст с секретом.
      reason: typeof reason === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(reason) ? reason : null,
      daysLeft: days,
      checkedAt: new Date(now).toISOString(),
    };
  };
  if (lic && ACCESS_STATES.includes(lic.state) && lic.state.startsWith('license_')) {
    if (lic.certainty === 'confirmed' || lic.certainty === 'offline') {
      return make(
        lic.state,
        lic.certainty,
        lic.reason,
        lic.daysLeft,
        // DH1804D16-ZGE07: явный запрет лицензии любой формы побеждает
        // состояние, непризнанная форма — без Pro.
        normProAllowed230(lic.proAllowed) === undefined
          ? undefined
          : normProAllowed230(lic.proAllowed) === true,
        lic.perpetual === true,
      );
    }
    if (!trial) return make('unknown', 'uncertain', lic.reason || 'license-uncertain', null);
  }
  if (trial && Object.hasOwn(TRIAL_TO_ACCESS, trial.state)) {
    const state = TRIAL_TO_ACCESS[trial.state];
    if (state === 'unknown') return make('unknown', 'uncertain', trial.detail, null);
    // П28MH28 (MH08): явная неопределённость любого состояния триала —
    // unknown/uncertain: NO_TRIAL/EXPIRED с uncertain не превращается
    // в подтверждённое отсутствие/истечение (free/confirmed).
    if (trial.certainty === 'uncertain') return make('unknown', 'uncertain', trial.detail, null);
    // proAllowed триала перепроверяем по состоянию: битый объект с
    // proAllowed:true при истёкшем триале контракт не пропустит.
    const certainty = ['confirmed', 'offline', 'uncertain'].includes(trial.certainty)
      ? trial.certainty /* П26EC-UB02 явная certainty не теряется */
      : trial.detail === 'offline_token_valid' || trial.detail === 'offline_grace_after_trial'
        ? 'offline'
        : 'confirmed';
    return make(
      state,
      certainty,
      trial.detail,
      trial.daysLeft,
      normProAllowed230(trial.proAllowed) === true /* DH1804D16-ZGE07 */,
    );
  }
  // П29OZ29 (OZ08): прямой free/confirmed из licenseAccessInput —
  // free, не unknown (триал выше уже имел приоритет, если был).
  if (lic && lic.state === 'free' && lic.certainty === 'confirmed')
    return make('free', 'confirmed', lic.reason, null);
  if (lic) return make('unknown', 'uncertain', lic.reason || 'license-uncertain', null);
  return make('free', 'confirmed', 'no-trial-no-license', null);
}

// Валидация контракта (IPC/диагностика): схема, типы, согласованность
// proAllowed с состоянием и JSON-сериализуемость без потерь.
function validateAccessContractInner(contract) {
  const errors = [];
  if (!contract || typeof contract !== 'object' || Array.isArray(contract))
    return { ok: false, errors: ['not-object'] };
  // ПJL-230 (JL15): снимок полей один раз — меняющийся getter не
  // проходит валидацию одним значением, а потребителю отдаёт другое
  // (state читался 9 раз). Дальше валидируется только снимок.
  const allowed = [
    'version',
    'state',
    'proAllowed',
    'certainty',
    'reason',
    'daysLeft',
    'checkedAt',
  ];
  const c = {};
  for (const k of allowed) {
    try {
      c[k] = contract[k];
    } catch {
      c[k] = undefined;
      errors.push('unreadable-field:' + k);
    }
    // ПJL-230 (JL07): строгая схема — поле обязано присутствовать
    // (reason:null легитимен, отсутствующий reason — нет).
    if (!Object.hasOwn(contract, k)) errors.push('missing-field:' + k);
  }
  if (c.version !== ACCESS_CONTRACT_VERSION) errors.push('bad-version');
  if (!ACCESS_STATES.includes(c.state)) errors.push('bad-state');
  if (typeof c.proAllowed !== 'boolean') errors.push('bad-proAllowed');
  if (!['confirmed', 'offline', 'uncertain'].includes(c.certainty)) errors.push('bad-certainty');
  if (c.proAllowed === true && !ACCESS_PRO_STATES.includes(c.state))
    errors.push('pro-without-pro-state');
  if (c.proAllowed === true && c.certainty === 'uncertain') errors.push('pro-from-uncertainty');
  // KA31-230: certainty согласована с состоянием (license_active —
  // только confirmed, offline_grace — только offline, unknown — uncertain).
  const CERTAINTY_BY_STATE = {
    free: ['confirmed'],
    trial_active: ['confirmed', 'offline'],
    trial_grace: ['confirmed', 'offline'],
    trial_expired: ['confirmed', 'offline'],
    trial_duplicate: ['confirmed', 'offline'],
    trial_revoked: ['confirmed', 'offline'],
    license_active: ['confirmed'],
    license_offline_grace: ['offline'],
    license_expired: ['confirmed', 'offline'],
    license_revoked: ['confirmed', 'offline', 'uncertain'],
    license_bound_other_pc: ['confirmed', 'offline', 'uncertain'],
    unknown: ['uncertain'],
  };
  if (CERTAINTY_BY_STATE[c.state] && !CERTAINTY_BY_STATE[c.state].includes(c.certainty))
    errors.push('certainty-state-mismatch');
  if (c.daysLeft !== null && !Number.isFinite(c.daysLeft)) errors.push('bad-daysLeft');
  // ПDK5-230 (DK19): капы daysLeft/reason/checkedAt — контракт с
  // daysLeft=99999, reason на 5000 символов или checkedAt из 1970 битый.
  if (Number.isFinite(c.daysLeft) && Math.abs(c.daysLeft) > MAX_CONTRACT_DAYS_LEFT)
    errors.push('daysLeft-out-of-range');
  if (
    trialDaysCap(c.state) != null &&
    Number.isFinite(c.daysLeft) &&
    c.daysLeft > trialDaysCap(c.state)
  )
    errors.push('trial-daysLeft-out-of-range');
  if (typeof c.reason === 'string' && c.reason.length > MAX_CONTRACT_REASON)
    errors.push('reason-too-long');
  if (c.proAllowed === true && Number.isFinite(c.daysLeft) && c.daysLeft < 0)
    errors.push('pro-with-negative-days');
  // EX05: Pro-состояние с proAllowed:false и положительными днями —
  // противоречивый контракт; отрицательные дни вне expired — тоже.
  if (ACCESS_PRO_STATES.includes(c.state) && c.proAllowed === false)
    errors.push('pro-state-without-pro'); /* П26EC-UB03 при любом остатке */
  if (
    Number.isFinite(c.daysLeft) &&
    c.daysLeft < 0 &&
    c.state !== 'trial_expired' &&
    c.state !== 'license_expired'
  )
    errors.push('negative-daysLeft');
  // GC19-230: reason-секрет и дни у не-Pro состояний — битый контракт.
  if (typeof c.reason === 'string' && !/^[A-Za-z0-9_-]{1,256}$/.test(c.reason))
    errors.push('bad-reason-format');
  if (
    [
      'free',
      'trial_expired',
      'trial_duplicate',
      'trial_revoked',
      'license_expired',
      'license_revoked',
      'license_frozen',
      'license_deactivated',
      'license_blocked',
      'license_bound_other_pc',
      'unknown',
    ].includes(c.state) &&
    Number.isFinite(c.daysLeft) &&
    c.daysLeft > 0
  )
    errors.push('daysLeft-without-pro-state');
  if (
    c.proAllowed === true &&
    ((c.state !== 'trial_grace' &&
      c.state !== 'license_offline_grace' &&
      Number.isFinite(c.daysLeft) &&
      c.daysLeft <= 0) ||
      // KA02-230 + П26EC-UB03: grace и бессрочная лицензия без дней легитимны.
      ((c.daysLeft === null || c.daysLeft === undefined) &&
        c.state !== 'license_active' &&
        c.state !== 'license_offline_grace' &&
        c.state !== 'trial_grace'))
  )
    errors.push('pro-without-days');
  // ПJL-230 (JL07): *_active обязан нести положительные дни при
  // любом proAllowed; grace с 0/null легитимен.
  if (
    (c.state === 'trial_active' ||
      (c.state === 'license_active' && !(c.proAllowed === true && c.daysLeft === null))) &&
    !(Number.isFinite(c.daysLeft) && c.daysLeft > 0)
  )
    errors.push('active-without-days');
  // Строгая схема: лишние поля (секреты в контракте) запрещены.
  for (const k of Object.getOwnPropertyNames(contract))
    if (!allowed.includes(k)) errors.push('extra-field:' + k);
  // ПDV6-230: symbol-поле — тоже лишнее поле строгой схемы (Object.keys его не видит).
  if (Object.getOwnPropertySymbols(contract).length) errors.push('extra-field:symbol');
  // ПAN4-230: reason — только строка/null (объект мог нести секреты),
  // checkedAt — не из далёкого будущего.
  // П28NK28 (NK03): reason:undefined — не null: JSON поле теряет, потребитель получает контракт без поля.
  if (c.reason !== null && typeof c.reason !== 'string') errors.push('bad-reason');
  // ПJL-230 (JL07): checkedAt — строгий ISO с реальным календарём,
  // '13 Dec 2026' Date.parse глотал как валидную дату контракта.
  const isoM =
    typeof c.checkedAt === 'string'
      ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:?\d{2})$/.exec(
          c.checkedAt,
        )
      : null;
  const isoProbe = isoM ? new Date(Date.UTC(2000, +isoM[2] - 1, +isoM[3])) : null;
  if (isoProbe) isoProbe.setUTCFullYear(+isoM[1]);
  // П28LI28 (LL04): смещение зоны только -12:00..+14:00, как
  // parseServerTsMs ядра; +15:00 — битый контракт, не момент.
  const zoneOk =
    isoM &&
    (isoM[7] === 'Z' ||
      (+isoM[7].slice(-2) <= 59 &&
        +isoM[7].slice(1, 3) * 60 + +isoM[7].slice(-2) <= (isoM[7][0] === '+' ? 840 : 720)));
  const isoOk =
    isoM &&
    zoneOk &&
    isoProbe.getUTCFullYear() === +isoM[1] &&
    isoProbe.getUTCMonth() === +isoM[2] - 1 &&
    isoProbe.getUTCDate() === +isoM[3] &&
    +isoM[4] <= 23 &&
    +isoM[5] <= 59 &&
    +isoM[6] <= 59 &&
    Number.isFinite(Date.parse(c.checkedAt));
  if (!isoOk) errors.push('bad-checkedAt');
  else if (Date.parse(c.checkedAt) > Date.now() + 24 * 60 * 60 * 1000)
    errors.push('checkedAt-in-future');
  else if (Date.parse(c.checkedAt) < MIN_CONTRACT_CHECKED_AT) errors.push('checkedAt-too-old');
  try {
    // GX09-230: сериализуется ОРИГИНАЛ, не снимок: прототипный toJSON
    // подменял daysLeft при JSON.stringify у потребителя, а снимок
    // plain-объекта расхождения не видел.
    const round = JSON.parse(JSON.stringify(contract));
    // Сверяются все поля контракта, не только state/proAllowed.
    if (
      round.version !== c.version ||
      round.state !== c.state ||
      round.proAllowed !== c.proAllowed ||
      round.certainty !== c.certainty ||
      (round.reason ?? null) !== (c.reason ?? null) ||
      (round.daysLeft ?? null) !== (c.daysLeft ?? null) ||
      round.checkedAt !== c.checkedAt
    )
      errors.push('json-roundtrip-loss');
  } catch {
    errors.push('not-json-serializable');
  }
  return { ok: errors.length === 0, errors: errors };
}

// ПDV6-230: бросающие геттеры входа не роняют контракт CJ21
// («null/мусор — не throw»): неопределённость никогда не даёт Pro.
function buildAccessContract(input) {
  try {
    return buildAccessContractInner(input);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return {
      version: ACCESS_CONTRACT_VERSION,
      state: 'unknown',
      proAllowed: false,
      certainty: 'uncertain',
      reason: 'input-unreadable',
      daysLeft: null,
      checkedAt: new Date().toISOString(),
    };
  }
}
function validateAccessContract(contract) {
  try {
    return validateAccessContractInner(contract);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return { ok: false, errors: ['input-unreadable'] };
  }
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
