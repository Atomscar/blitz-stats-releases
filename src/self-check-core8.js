// self-check-core8.js — валидация периодов динамики самопроверки
// (распил self-check-core7.js 710-><=600, ПLR8-230, 13 Dec 2026):
// cleanPeriodMeta/validatePeriod/scrubUnavailablePeriod вынесены
// дословно фабрикой с deps родителя, поведение и порядок находок
// прежние.
const { isNum, isPlainObj, safeGetSC } = require('./self-check-core2.js');
const { snapshotDayMs } = require('./self-check-core3.js');
const { cloneObj } = require('./self-check-core6.js');

function createPeriodValidators(deps) {
  const { add, percent, nonNegative, derived, career, pick } = deps;
  const { validateBattleBlock, BATTLE_FIELDS } = deps;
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
  return { validatePeriod, scrubUnavailablePeriod };
}

module.exports = { createPeriodValidators };
