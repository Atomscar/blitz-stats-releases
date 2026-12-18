// self-check-core8.js — валидация периодов динамики самопроверки
// (распил self-check-core7.js 710-><=600, ПLR8-230, 13 Dec 2026):
// cleanPeriodMeta/validatePeriod/scrubUnavailablePeriod вынесены
// дословно фабрикой с deps родителя, поведение и порядок находок
// прежние. Фаза 52: сюда же вынесены session/daily extras и
// perTankPeriods, чтобы core7 остался в ratchet ≤600 без подъёма cap.
const { isNum, isPlainObj, safeGetSC } = require('./self-check-core2.js');
const { snapshotDayMs } = require('./self-check-core3.js');
const { cloneObj } = require('./self-check-core6.js');

function createPeriodValidators(deps) {
  const { add, count, percent, nonNegative, pair, derived, career, pick } = deps;
  const { validateBattleBlock, BATTLE_FIELDS, capCount } = deps;
  const PERIOD_FIELDS = BATTLE_FIELDS.concat(
    (
      'days date fromDate toDate boundaryDate exact shortHistory historyDays ' +
      'coveredDays baseLabel available hasData periodWinrate periodAvgDamage ' +
      'winrateDelta avgDamageDelta bounds'
    ).split(' '),
  );
  const PERIOD_BOOLS = ['contradiction', 'exact', 'shortHistory', 'available', 'hasData'];
  // Мета периода: дни/даты в разумных границах, bounds — свой белый
  // список {fromDate,toDate,exact}, а не сырой вложенный объект.
  const cleanPeriodMeta = (obj, path) => {
    for (const f of ['days', 'historyDays', 'coveredDays']) {
      if (obj[f] != null && (!Number.isInteger(obj[f]) || obj[f] < 0 || obj[f] > 36500)) {
        obj[f] = null;
      }
    }
    // KV15-230: даты периода не из будущего и from<=to, иначе null.
    const maxDayMs = Date.now() + 86400000;
    const dayOk = (v) => snapshotDayMs(v) != null && snapshotDayMs(v) <= maxDayMs;
    for (const f of ['date', 'fromDate', 'toDate', 'boundaryDate']) {
      if (obj[f] != null && !dayOk(obj[f])) obj[f] = null;
    }
    if (obj.fromDate && obj.toDate && snapshotDayMs(obj.fromDate) > snapshotDayMs(obj.toDate)) {
      obj.fromDate = null;
      obj.toDate = null;
    }
    if (obj.bounds != null) {
      const b = isPlainObj(obj.bounds) ? obj.bounds : null;
      const bf = b && dayOk(safeGetSC(b, 'fromDate')) ? safeGetSC(b, 'fromDate') : null;
      const bt = b && dayOk(safeGetSC(b, 'toDate')) ? safeGetSC(b, 'toDate') : null;
      const inverted = bf && bt && snapshotDayMs(bf) > snapshotDayMs(bt);
      obj.bounds = b
        ? {
            fromDate: inverted ? null : bf,
            toDate: inverted ? null : bt,
            exact: typeof safeGetSC(b, 'exact') === 'boolean' ? safeGetSC(b, 'exact') : null,
          }
        : null;
    }
    // ПLR8-230: противоречивая мета периода не живёт как факт.
    let metaBad = false;
    if (obj.available === false && obj.hasData === true) {
      obj.hasData = false;
      metaBad = true;
    }
    if (obj.hasData === false && obj.available === true) {
      obj.available = false;
      metaBad = true;
    }
    if (obj.exact === true && obj.shortHistory === true) {
      obj.exact = false;
      metaBad = true;
    }
    // ПMC1-230: exact сверяется с покрытием и границей: exact при
    // coveredDays<days или boundaryDate!=fromDate — ложное «точно за
    // N дней» при фактическом меньшем покрытии.
    if (
      obj.exact === true &&
      ((Number.isInteger(obj.coveredDays) &&
        Number.isInteger(obj.days) &&
        obj.coveredDays < obj.days) ||
        (obj.boundaryDate && obj.fromDate && obj.boundaryDate !== obj.fromDate))
    ) {
      obj.exact = false;
      metaBad = true;
    }
    // ПLY8-230: bounds.exact сверяется с точностью периода: точные
    // границы при exact=false/shortHistory (и наоборот) — null.
    if (
      obj.bounds &&
      ((obj.bounds.exact === true && (obj.exact === false || obj.shortHistory === true)) ||
        (obj.bounds.exact === false && obj.exact === true))
    ) {
      obj.bounds.exact = null;
      metaBad = true;
    }
    if (obj.fromDate && obj.toDate) {
      const span = Math.round((snapshotDayMs(obj.toDate) - snapshotDayMs(obj.fromDate)) / 86400000);
      if (Number.isInteger(obj.days) && obj.days < span + 1) {
        obj.days = null;
        metaBad = true;
      }
      if (obj.historyDays != null && obj.historyDays !== span) {
        obj.historyDays = null;
        metaBad = true;
      }
      if (obj.coveredDays != null && obj.coveredDays !== span + 1) {
        obj.coveredDays = null;
        metaBad = true;
      }
    }
    if (
      obj.bounds &&
      ((obj.bounds.toDate && obj.toDate && obj.bounds.toDate !== obj.toDate) ||
        (obj.bounds.fromDate &&
          obj.fromDate &&
          snapshotDayMs(obj.bounds.fromDate) > snapshotDayMs(obj.fromDate)))
    ) {
      obj.bounds = null;
      metaBad = true;
    }
    if (metaBad && path)
      add('period-meta-inconsistent', path, path + ': противоречивая мета периода');
  };
  const validatePeriod = (raw, path) => {
    const obj = validateBattleBlock(raw, path);
    if (!obj) return null;
    percent(obj, path, 'periodWinrate');
    nonNegative(obj, path, 'periodAvgDamage');
    // 2.2.9 (ПСЕЛФ): periodWinrate/дельты без базы — ложные цифры.
    // Раньше periodWinrate 95% при 0 боёв и winrateDelta без карьеры
    // проходили в UI как есть.
    if (obj.periodWinrate != null) {
      derived(obj, path, 'periodWinrate', isNum(obj.winrate) ? obj.winrate : null, 0.011, 2);
    }
    if (obj.periodAvgDamage != null) {
      derived(obj, path, 'periodAvgDamage', isNum(obj.avgDamage) ? obj.avgDamage : null, 0.51, 0);
    }
    if (obj.winrateDelta != null) {
      const want =
        career && isNum(obj.winrate) && isNum(career.winrate) ? obj.winrate - career.winrate : null;
      derived(obj, path, 'winrateDelta', want, 0.011, 2);
    }
    if (obj.avgDamageDelta != null) {
      const want =
        career && isNum(obj.avgDamage) && isNum(career.avgDamage)
          ? obj.avgDamage - career.avgDamage
          : null;
      derived(obj, path, 'avgDamageDelta', want, 0.51, 0);
    }
    cleanPeriodMeta(obj, path);
    const bounds = obj.bounds;
    pick(obj, path, PERIOD_FIELDS, PERIOD_BOOLS);
    if (bounds !== undefined) obj.bounds = bounds;
    return obj;
  };
  // Недоступный период (available=false / hasData=false) не флажим как
  // нарушение — данных честно нет, — но невозможные цифры из него в UI
  // не пропускаем: винрейт 200% там раньше жил сырым.
  const scrubUnavailablePeriod = (raw) => {
    const obj = cloneObj(raw);
    if (!obj) return null;
    for (const f of ['battles', 'wins', 'losses']) {
      if (
        obj[f] != null &&
        (!isNum(obj[f]) || obj[f] < 0 || !Number.isInteger(obj[f]) || obj[f] > 1000000)
      ) {
        obj[f] = null;
      }
    }
    if (isNum(obj.wins) && isNum(obj.battles) && obj.wins > obj.battles) obj.wins = null;
    // EQ22: поражения выше боёв, средний урон и дельты — в границах.
    if (isNum(obj.losses) && isNum(obj.battles) && obj.losses > obj.battles) obj.losses = null;
    if (
      isNum(obj.wins) &&
      isNum(obj.losses) &&
      isNum(obj.battles) &&
      obj.wins + obj.losses > obj.battles
    ) {
      obj.losses = null;
    }
    for (const f of ['winrate', 'periodWinrate']) {
      if (obj[f] != null && (!isNum(obj[f]) || obj[f] < 0 || obj[f] > 100 || obj.battles === 0)) {
        obj[f] = null;
      }
    }
    for (const f of ['damage', 'avgDamage', 'periodAvgDamage']) {
      if (obj[f] != null && (!isNum(obj[f]) || obj[f] < 0)) obj[f] = null;
    }
    if (isNum(obj.avgDamage) && obj.avgDamage > 15000) obj.avgDamage = null;
    if (isNum(obj.periodAvgDamage) && obj.periodAvgDamage > 15000) obj.periodAvgDamage = null;
    if (isNum(obj.damage) && isNum(obj.battles) && obj.damage > 15000 * obj.battles)
      obj.damage = null;
    if (obj.battles === 0) {
      obj.avgDamage = null;
      obj.periodAvgDamage = null;
    }
    if (obj.winrateDelta != null && (!isNum(obj.winrateDelta) || Math.abs(obj.winrateDelta) > 100))
      obj.winrateDelta = null;
    if (
      obj.avgDamageDelta != null &&
      (!isNum(obj.avgDamageDelta) || Math.abs(obj.avgDamageDelta) > 15000)
    )
      obj.avgDamageDelta = null;
    if (isNum(obj.damage) && obj.damage > 15000 * 1000000) obj.damage = null;
    // KV14-230: derived недоступного периода пересчитывается из
    // счётчиков (winrate 99 при 10/100 не живёт), без базы — null.
    const wrRaw =
      isNum(obj.wins) && isNum(obj.battles) && obj.battles > 0 && obj.wins <= obj.battles
        ? Number.isSafeInteger(obj.wins) && Number.isSafeInteger(obj.battles)
          ? Number((20000n * BigInt(obj.wins) + BigInt(obj.battles)) / (2n * BigInt(obj.battles))) /
            100
          : Math.round((10000 * obj.wins) / obj.battles) / 100 // ПDH0346D16-UN01
        : null;
    const wr =
      wrRaw == null
        ? null
        : obj.wins < obj.battles && wrRaw >= 100
          ? 99.99
          : obj.wins > 0 && wrRaw <= 0
            ? 0.01
            : wrRaw; // П25BY-OB04 класс
    if (obj.winrate != null || wr != null) obj.winrate = wr;
    if (obj.periodWinrate != null || wr != null) obj.periodWinrate = wr;
    const ad =
      isNum(obj.damage) && isNum(obj.battles) && obj.battles > 0
        ? Math.round(obj.damage / obj.battles)
        : null;
    if (obj.avgDamage != null || ad != null) obj.avgDamage = ad;
    if (obj.periodAvgDamage != null || ad != null) obj.periodAvgDamage = ad;
    cleanPeriodMeta(obj);
    const bounds = obj.bounds;
    // KE22-230: недоступный период тоже белый список (apiKey не едет),
    // но без нарушений — данных честно нет.
    pick(obj, 'dynamics.period', PERIOD_FIELDS, PERIOD_BOOLS, true);
    if (bounds !== undefined) obj.bounds = bounds;
    return obj;
  };
  // Фаза 52: sessionStats() легитимно отдаёт владельца, ничьи, базы
  // вторичных счётчиков и gameDay. Раньше allowlist отставал от
  // производителя: fresh/trial давал 13 ложных raw-field, а поля
  // вырезались из sanitized. Каждое поле валидируется типом,
  // физическим капом и связью с базой боёв, а не просто разрешается.
  const validateSessionExtras = (session) => {
    count(session, 'session', 'draws', true);
    capCount(session, 'session', 'draws', 1000000);
    pair(session, 'session', 'draws', 'battles', null);
    if (
      isNum(session.battles) &&
      isNum(session.wins) &&
      isNum(session.losses) &&
      isNum(session.draws) &&
      session.wins + session.losses + session.draws > session.battles
    ) {
      add(
        'impossible-record',
        'session.draws',
        'session.draws: победы+поражения+ничьи больше боёв',
      );
      session.draws = null;
    }
    for (const [f, max, perBattleMax] of [
      ['baseLosses', 1000000, 1],
      ['baseFrags', 14000000, 14],
      ['baseXp', 10000000000, 10000],
      ['baseSpotted', 14000000, 14],
      ['baseHits', 1000000000, 1000],
      ['baseShots', 1000000000, 1000],
      ['baseSurvived', 1000000, 1],
      ['baseBattleTime', 3600000000, 3600],
      ['baseDroppedCapture', 100000000, 100],
    ]) {
      count(session, 'session', f, true);
      capCount(session, 'session', f, max);
      if (isNum(session[f]) && isNum(session.baseBattles)) {
        if (session[f] > perBattleMax * session.baseBattles) {
          add('impossible-record', 'session.' + f, 'session.' + f + ': невозможное значение');
          session[f] = null;
        }
      } else if (isNum(session[f]) && session[f] > 0 && !(session.baseBattles > 0)) {
        add('derived-without-base', 'session.' + f, 'session.' + f + ': значение без базы боёв');
        session[f] = null;
      }
    }
    pair(session, 'session', 'baseHits', 'baseShots', 'beforeAccuracy');
    if (
      session.accountId != null &&
      !(
        (Number.isSafeInteger(session.accountId) && session.accountId >= 0) ||
        (typeof session.accountId === 'string' && /^\d{1,20}$/.test(session.accountId.trim()))
      )
    ) {
      add('bad-account-id', 'session.accountId', 'session.accountId: невозможный идентификатор');
      session.accountId = null;
    }
    if (session.region != null) {
      const region = typeof session.region === 'string' ? session.region.trim().toLowerCase() : '';
      const canonical = region === 'com' ? 'na' : region;
      if (!region) session.region = null;
      else if (['eu', 'na', 'asia'].includes(canonical)) session.region = canonical;
      else {
        add('bad-region', 'session.region', 'session.region: невозможный регион');
        session.region = null;
      }
    }
    if (
      session.gameDay != null &&
      !(
        typeof session.gameDay === 'string' &&
        snapshotDayMs(session.gameDay) != null &&
        snapshotDayMs(session.gameDay) <= Date.now() + 86400000
      )
    ) {
      add('bad-game-day', 'session.gameDay', 'session.gameDay: невозможный игровой день');
      session.gameDay = null;
    }
  };
  // Фаза 52: dailyProgress() легитимно отдаёт survival/accuracy/
  // avgXp/fragsPerBattle; без них fresh/trial давал ещё 4 из 17.
  const validateDailyExtras = (daily) => {
    percent(daily, 'daily', 'survival');
    percent(daily, 'daily', 'accuracy');
    nonNegative(daily, 'daily', 'avgXp');
    nonNegative(daily, 'daily', 'fragsPerBattle');
    capCount(daily, 'daily', 'avgXp', 10000);
    capCount(daily, 'daily', 'fragsPerBattle', 14);
    if (!(daily.battles > 0)) {
      for (const f of ['survival', 'accuracy', 'avgXp', 'fragsPerBattle']) {
        if (daily[f] != null) {
          add('derived-without-base', 'daily.' + f, 'daily.' + f + ': значение без боёв');
          daily[f] = null;
        }
      }
    }
  };
  // Фаза 52, тот же класс: computeDynamics() отдаёт perTankPeriods,
  // renderer его показывает, а sanitized раньше вырезал блок целиком
  // как raw-dynamics-field. Белый список периода и строки танка,
  // числа/даты/bool проверяются, сырьё и секреты не едут.
  const validatePerTankPeriods = (raw) => {
    if (raw == null) return raw;
    if (!Array.isArray(raw)) {
      add('bad-per-tank-periods', 'dynamics.perTankPeriods', 'dynamics.perTankPeriods: не список');
      return null;
    }
    const int = (v, max) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);
    const bool = (v) => (typeof v === 'boolean' ? v : null);
    const day = (v) =>
      typeof v === 'string' && snapshotDayMs(v) != null && snapshotDayMs(v) <= Date.now() + 86400000
        ? v
        : null;
    return raw.slice(0, 16).map((period, i) => {
      const p = isPlainObj(period) ? period : {};
      const get = (k) => safeGetSC(p, k);
      const rowsRaw = get('rows');
      const rows = (Array.isArray(rowsRaw) ? rowsRaw.slice(0, 1000) : []).map((row) => {
        const r = isPlainObj(row) ? row : {};
        const rg = (k) => safeGetSC(r, k);
        const battles = int(rg('battles'), 1000000);
        const wins = int(rg('wins'), 1000000);
        const winrate = rg('winrate');
        const avgDamage = rg('avgDamage');
        const tankId = rg('tankId');
        const name = rg('name');
        return {
          tankId:
            Number.isSafeInteger(tankId) && tankId >= 0
              ? tankId
              : typeof tankId === 'string' && /^\d{1,20}$/.test(tankId.trim())
                ? tankId.trim()
                : null,
          name: typeof name === 'string' ? name.slice(0, 128) : null,
          battles,
          wins: wins != null && battles != null && wins <= battles ? wins : null,
          winrate: isNum(winrate) && winrate >= 0 && winrate <= 100 ? winrate : null,
          avgDamage: isNum(avgDamage) && avgDamage >= 0 && avgDamage <= 30000 ? avgDamage : null,
        };
      });
      const scope = get('scope');
      if (period != null && !isPlainObj(period)) {
        add(
          'bad-per-tank-period',
          'dynamics.perTankPeriods.' + i,
          'dynamics.perTankPeriods.' + i + ': не объект периода',
        );
      }
      return {
        days: int(get('days'), 36500),
        available: bool(get('available')),
        baseDate: day(get('baseDate')),
        shortHistory: bool(get('shortHistory')),
        baseGap: bool(get('baseGap')),
        baseGapDays: int(get('baseGapDays'), 36500),
        intradayUnknown: bool(get('intradayUnknown')),
        exact: bool(get('exact')),
        truncated: bool(get('truncated')),
        scopeTruncated: bool(get('scopeTruncated')),
        contradiction: bool(get('contradiction')),
        contradictionTanks: int(get('contradictionTanks'), 100000),
        excludedNewTanks: int(get('excludedNewTanks'), 100000),
        excludedLifetimeBattles: int(get('excludedLifetimeBattles'), 100000000),
        totalRows: int(get('totalRows'), 100000),
        scope: scope === 'all' || scope === 'top6' ? scope : null,
        rows,
      };
    });
  };
  return {
    validatePeriod,
    scrubUnavailablePeriod,
    validateSessionExtras,
    validateDailyExtras,
    validatePerTankPeriods,
  };
}

module.exports = { createPeriodValidators };
