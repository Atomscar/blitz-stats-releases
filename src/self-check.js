// self-check.js — детерминированная самопроверка Blitz Stats (2.2.7).
// Правила первыми, LLM последней: этот модуль НЕ ходит в сеть и не
// зависит от Electron. Он проверяет цифры перед показом, ищет аномалии
// в снимках робастной статистикой, анализирует геометрию DOM, которую
// собрал рендерер, и готовит очищенный пакет для кнопки
// «Объясни диагноз». Сетевой вызов шлюза живёт только в main.js.
// Распил порция 1 (13 Dec 2026): блок «Объясни диагноз» + общие
// хелперы isNum/isPlainObj/safeGetSC и scrubTrendMessage — в
// self-check-core2.js дословно. Порция 2 (13 Dec 2026): аномалии
// (медиана/MAD) + roundTo/median/mad — в self-check-core3.js,
// санитизация производных — в self-check-core4.js, всё дословно.
// Порция 3 (13 Dec 2026): раскладка (NAMED_COLORS/parseRgb/
// luminance/contrastRatio/analyzeLayout) — в self-check-core5.js
// дословно; здесь проверка данных, публичный API прежний,
// реэкспорт ===.
// Порция 4 (13 Dec 2026): контекст проверок + блок career
// validateStats — в self-check-core6.js дословно, порядок находок
// прежний; здесь остальные блоки, публичный API прежний.
// Порция 5, финальная (13 Dec 2026): session/daily/recentPerf/
// dynamics validateStats — в self-check-core7.js дословно
// помощником с общим ctx, порядок находок прежний.
// Пакет 6е: стрелка тренда пересчитывается тем же интервалом
// Ньюкомба–Уилсона, что в trend.js, а не порогом ±0,5 п.п. — иначе
// санитизация воскрешала бы стрелку на шуме малой выборки.
const {
  isNum,
  isPlainObj,
  safeGetSC,
  scrubTrendMessage,
  buildDiagnosticPackage,
  diagnosticSignature,
  localExplanation,
  validateExplanation,
  parseExplanation,
  explainPrompt,
} = require('./self-check-core2.js');
const { snapshotDayMs, detectAnomalies } = require('./self-check-core3.js');
const {
  sanitizeHistoryChart,
  sanitizeQuests,
  sanitizeFarm,
  sanitizeTrend,
} = require('./self-check-core4.js');
const { analyzeLayout, contrastRatio } = require('./self-check-core5.js');
const { cloneObj, createValidateContext, validateCareer } = require('./self-check-core6.js');
const { validateSessionDynamics } = require('./self-check-core7.js');
const { validateCareerExtras } = require('./self-check-core8.js'); // фаза 53: легитимные поля buildCareer
// ---------- 1. Проверка данных ----------
function validateStats(input) {
  // FW15-230: снимок известных ключей через safeGet — бросающий
  // getter career/session/... не роняет проверку целиком.
  const src = {};
  if (isPlainObj(input)) {
    for (const k of [
      'career',
      'session',
      'daily',
      'recentPerf',
      'dynamics',
      'topTanks',
      'tracking',
      'sessionTanks',
      'vehicles',
      'duo',
      'clanCareers',
      'watchlistEntries',
      'snapshots',
    ]) {
      src[k] = safeGetSC(input, k);
    }
  }
  const ctx = createValidateContext();
  const { violations, add, count, percent, nonNegative, pair } = ctx;
  const { winsLosses, derived, ratioPct, perBattle } = ctx;
  const career = validateCareerExtras(validateCareer(src.career, ctx), ctx);
  const { session, daily, recentPerf, dynamics, validateBattleBlock } = validateSessionDynamics(
    src,
    ctx,
    career,
  );
  // GV16/EQ28: белые списки строк/блоков — сырые поля (apiKey/evil)
  // в sanitized не едут, как уже у career/dynamics.
  const pickFields = (obj, path, fields) => {
    if (!obj) return obj;
    const allowed = new Set(fields);
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) {
        add('raw-field', path + '.' + key, path + '.' + key + ': сырое поле');
        delete obj[key];
      } else if (
        obj[key] != null &&
        typeof obj[key] === 'object' &&
        !'stats rows total me partner partnerInfo'.split(' ').includes(key)
      ) {
        obj[key] = null;
      } else if (typeof obj[key] === 'string') {
        obj[key] = scrubTrendMessage(obj[key]).slice(0, 256);
      }
    }
    return obj;
  };
  // QC2359: нижняя граница пересечения побед и выживаний поименно.
  const winSurvivedLower = (obj, path) => {
    if (
      isNum(obj.winSurvived) &&
      isNum(obj.wins) &&
      isNum(obj.survived) &&
      isNum(obj.battles) &&
      obj.winSurvived < obj.wins + obj.survived - obj.battles
    ) {
      add(
        'impossible-record',
        path + '.winSurvived',
        path + '.winSurvived: меньше нижней границы пересечения побед и выживаний',
      );
      obj.winSurvived = null;
    }
  };
  const TANK_ROW_FIELDS = (
    'tankId tank_id id name tankName unknown tier nation type image imageLarge ' +
    'battles wins losses damage damageTotal avgDamage winrate mastery masteryState ' +
    'masteryRaw masteryVer spotted frags droppedCapture survived winSurvived xp ' +
    'shots hits capture battleTime lastBattleTime accuracy survival avgXp ' +
    'detailMissing contradiction stats accountId account_id nickname region clanTag wn8'
  ).split(' ');
  const STATS_FIELDS = (
    'battles wins losses survived winSurvived shots hits damage frags spotted xp ' +
    'capture droppedCapture battleTime'
  ).split(' ');
  const BATTLE_FIELDS = (
    'battles wins losses damage winrate avgDamage contradiction contradictionNote ' + 'stats'
  ).split(' ');
  const validateTankRow = (raw, path) => {
    const row = cloneObj(raw || null);
    if (!row) return row;
    count(row, path, 'battles', true);
    count(row, path, 'wins', true);
    count(row, path, 'losses', true);
    nonNegative(row, path, 'damage');
    nonNegative(row, path, 'damageTotal');
    nonNegative(row, path, 'avgDamage');
    percent(row, path, 'winrate');
    pair(row, path, 'wins', 'battles', 'winrate');
    pair(row, path, 'losses', 'battles', null);
    winsLosses(row, path, 'wins', 'losses', 'battles');
    derived(row, path, 'winrate', ratioPct(row.wins, row.battles), 0.011, 2);
    const totalDamage = row.damageTotal != null ? row.damageTotal : row.damage;
    if (totalDamage != null || row.avgDamage != null) {
      derived(row, path, 'avgDamage', perBattle(totalDamage, row.battles), 0.51, 0);
    }
    // ПBM29: средний урон строки танка в физических границах.
    if (row.avgDamage != null && row.avgDamage > 15000) {
      add('impossible-record', path + '.avgDamage', path + '.avgDamage: невозможное значение');
      row.avgDamage = null;
    }
    // Фаза 53: строка клана производителя несёт account_id/region/
    // survival/accuracy, строка танка — avgXp; белый список резал
    // account_id как raw-field, а проценты/avgXp не проверялись.
    percent(row, path, 'survival');
    percent(row, path, 'accuracy');
    nonNegative(row, path, 'avgXp');
    if (isNum(row.avgXp) && row.avgXp > 10000) {
      add('impossible-record', path + '.avgXp', path + '.avgXp: невозможное значение');
      row.avgXp = null;
    }
    for (const f of ['accountId', 'account_id']) {
      if (
        row[f] != null &&
        !(
          (Number.isSafeInteger(row[f]) && row[f] > 0 && row[f] <= 1e12) ||
          (typeof row[f] === 'string' && /^[1-9]\d{0,11}$/.test(row[f].trim()))
        )
      ) {
        add('bad-account-id', path + '.' + f, path + '.' + f + ': невозможный идентификатор');
        row[f] = null;
      }
    }
    if (row.region != null) {
      const region = typeof row.region === 'string' ? row.region.trim().toLowerCase() : '';
      const canonical = region === 'com' ? 'na' : region;
      if (!region) row.region = null;
      else if (['eu', 'na', 'asia'].includes(canonical)) row.region = canonical;
      else {
        add('bad-region', path + '.region', path + '.region: невозможный регион');
        row.region = null;
      }
    }
    if (
      row.mastery != null &&
      (!Number.isInteger(row.mastery) || row.mastery < 0 || row.mastery > 4)
    ) {
      add('bad-mastery', path + '.mastery', path + '.mastery: знак классности вне 0–4');
      row.mastery = null;
    }
    if (isPlainObj(row.stats)) {
      row.stats = Object.assign({}, row.stats);
      for (const f of ['battles', 'wins', 'losses', 'survived', 'winSurvived', 'shots', 'hits']) {
        count(row.stats, path + '.stats', f, true);
      }
      nonNegative(row.stats, path + '.stats', 'damage');
      pair(row.stats, path + '.stats', 'wins', 'battles', null);
      pair(row.stats, path + '.stats', 'losses', 'battles', null);
      winsLosses(row.stats, path + '.stats', 'wins', 'losses', 'battles');
      pair(row.stats, path + '.stats', 'survived', 'battles', null);
      pair(row.stats, path + '.stats', 'winSurvived', 'survived', null);
      winSurvivedLower(row.stats, path + '.stats'); // QC2359
      pair(row.stats, path + '.stats', 'hits', 'shots', null);
      pickFields(row.stats, path + '.stats', STATS_FIELDS);
    } else if (row.stats != null) row.stats = null;
    return pickFields(row, path, TANK_ROW_FIELDS);
  };
  // 2.2.9 (ПСЕЛФ): не-массив вместо списка танков не пробрасывается
  // сырым в UI (объект с winrate 200 раньше жил как есть).
  let topTanks = Array.isArray(src.topTanks)
    ? src.topTanks.map((r, i) => validateTankRow(r, 'topTanks.' + i))
    : null;
  if (topTanks) {
    // AT17: дубли tankId и сумма боёв/побед топа выше карьеры — битые
    // данные, а не два одинаковых танка в топе.
    const seenTankIds = new Set();
    topTanks = topTanks.filter((row) => {
      const id = row && (row.tankId != null ? row.tankId : row.tank_id);
      if (id == null) return true;
      if (seenTankIds.has(id)) {
        add('duplicate-tank', 'topTanks.' + id, 'topTanks: дубль танка ' + id);
        return false;
      }
      seenTankIds.add(id);
      return true;
    });
    if (career) {
      const sumBattles = topTanks.reduce((a, r) => a + (r && isNum(r.battles) ? r.battles : 0), 0);
      const sumWins = topTanks.reduce((a, r) => a + (r && isNum(r.wins) ? r.wins : 0), 0);
      if (isNum(career.regularBattles) && sumBattles > career.regularBattles) {
        add('rows-over-total', 'topTanks.battles', 'topTanks: сумма боёв больше карьеры');
      }
      if (isNum(career.wins) && sumWins > career.wins) {
        add('rows-over-total', 'topTanks.wins', 'topTanks: сумма побед больше карьеры');
      }
    }
  }
  const validateTankBlock = (raw, path) => {
    if (!isPlainObj(raw)) return null;
    const obj = cloneObj(raw);
    if (Array.isArray(obj.rows)) {
      obj.rows = obj.rows.map((r, i) => validateTankRow(r, path + '.rows.' + i));
    }
    if (obj.total && typeof obj.total === 'object') {
      obj.total = validateBattleBlock(obj.total, path + '.total');
      if (raw.total && isPlainObj(raw.total.stats) && obj.total) {
        obj.total.stats = Object.assign({}, raw.total.stats);
        for (const f of ['battles', 'wins', 'losses', 'survived', 'winSurvived', 'shots', 'hits']) {
          count(obj.total.stats, path + '.total.stats', f, true);
        }
        nonNegative(obj.total.stats, path + '.total.stats', 'damage');
        pair(obj.total.stats, path + '.total.stats', 'wins', 'battles', null);
        winSurvivedLower(obj.total.stats, path + '.total.stats'); // QC2359
        pair(obj.total.stats, path + '.total.stats', 'hits', 'shots', null);
        pickFields(obj.total.stats, path + '.total.stats', STATS_FIELDS);
      }
      pickFields(obj.total, path + '.total', BATTLE_FIELDS);
    } else if (obj.total != null) obj.total = null;
    if (Array.isArray(obj.rows) && obj.total) {
      const sums = { battles: 0, wins: 0, damage: 0 };
      let complete = true;
      for (const row of obj.rows) {
        if (!row || !isNum(row.battles) || !isNum(row.wins) || !isNum(row.damage)) {
          complete = false;
          break;
        }
        sums.battles += row.battles;
        sums.wins += row.wins;
        sums.damage += row.damage;
      }
      if (complete) {
        for (const f of ['battles', 'wins', 'damage']) {
          if (isNum(obj.total[f]) && sums[f] > obj.total[f]) {
            add(
              'rows-over-total',
              path + '.rows.' + f,
              path + ': сумма по танкам больше итога (' + f + ')',
            );
          }
        }
      }
    }
    if (obj.rows != null && !Array.isArray(obj.rows)) obj.rows = null;
    return pickFields(
      obj,
      path,
      'startedAt nickname rows total hasBattles contradiction updatedAt fieldsV2 detailMissing'.split(
        ' ',
      ),
    );
  };
  const tracking = validateTankBlock(src.tracking, 'tracking');
  const sessionTanks = validateTankBlock(src.sessionTanks, 'sessionTanks');
  const vehicles = validateTankBlock(src.vehicles, 'vehicles');
  let duo = null;
  if (isPlainObj(src.duo)) {
    duo = cloneObj(src.duo);
    for (const key of ['me', 'partner', 'total']) {
      if (duo[key])
        duo[key] = pickFields(
          validateBattleBlock(duo[key], 'duo.' + key),
          'duo.' + key,
          BATTLE_FIELDS,
        );
    }
    if (isPlainObj(duo.partnerInfo)) {
      duo.partnerInfo = pickFields(
        cloneObj(duo.partnerInfo),
        'duo.partnerInfo',
        'account_id accountId nickname region'.split(' '),
      );
    } else if (duo.partnerInfo != null) duo.partnerInfo = null;
    pickFields(
      duo,
      'duo',
      'startedAt partnerInfo me partner total hasBattles updatedAt'.split(' '),
    );
  }
  const clanCareers = Array.isArray(src.clanCareers)
    ? src.clanCareers.map((r, i) => validateTankRow(r, 'clanCareers.' + i))
    : null;
  const watchlistEntries = Array.isArray(src.watchlistEntries)
    ? src.watchlistEntries.map((r, i) => validateTankRow(r, 'watchlistEntries.' + i))
    : null;
  // Накопительные счётчики снимков не убывают; последний снимок не может
  // быть выше текущей карьеры.
  const snapshots = (Array.isArray(src.snapshots) ? src.snapshots : []).filter(isPlainObj);
  // 2.2.9 (ПСЕЛФ): порядок входа — не хронология. Убывание проверяем
  // только когда у всех снимков есть валидные даты (сортируем по ним);
  // без дат обратный порядок давал ложный counter-decreased.
  const allDated =
    snapshots.length > 0 && snapshots.every((snap) => snapshotDayMs(snap.date) != null);
  const orderedSnapshots = allDated
    ? snapshots.slice().sort((a, b) => snapshotDayMs(a.date) - snapshotDayMs(b.date))
    : snapshots;
  let prev = null;
  const snapMax = { regularBattles: null, wins: null, damageDealt: null };
  for (const snap of orderedSnapshots) {
    const cur = {
      regularBattles: snap.regularBattles != null ? snap.regularBattles : snap.battles,
      wins: snap.wins,
      damageDealt: snap.damageDealt != null ? snap.damageDealt : snap.damage,
    };
    for (const f of ['regularBattles', 'wins', 'damageDealt']) {
      if (cur[f] != null && (!isNum(cur[f]) || cur[f] < 0 || !Number.isInteger(cur[f]))) {
        add('bad-snapshot-count', 'snapshots.' + f, 'snapshots.' + f + ': невозможный счётчик');
      } else if (allDated && prev && isNum(cur[f]) && isNum(prev[f]) && cur[f] < prev[f]) {
        add(
          'counter-decreased',
          'snapshots.' + f,
          'snapshots.' + f + ': накопительный счётчик уменьшился',
        );
      }
      if (isNum(cur[f]) && (snapMax[f] == null || cur[f] > snapMax[f])) snapMax[f] = cur[f];
    }
    if (isNum(cur.regularBattles) && isNum(cur.wins) && cur.wins > cur.regularBattles) {
      add('snapshot-wins-over-battles', 'snapshots.wins', 'snapshots: побед больше боёв');
    }
    prev = cur;
  }
  if (career && snapshots.length) {
    const pairs = [
      ['regularBattles', career.regularBattles],
      ['wins', career.wins],
      ['damageDealt', career.damageDealt],
    ];
    for (const [field, careerValue] of pairs) {
      if (isNum(snapMax[field]) && isNum(careerValue) && snapMax[field] > careerValue) {
        add(
          'snapshot-over-career',
          'snapshots.' + field,
          'snapshots.' + field + ': снимок выше текущей карьеры',
        );
      }
    }
  }
  // Сверка между экранами: сессия/день/периоды — часть карьеры.
  if (career) {
    const blocks = [
      ['session', session],
      ['daily', daily],
      ['recentPerf', recentPerf],
    ];
    if (dynamics) {
      for (const key of ['today', 'week', 'month', 'days60', 'days90', 'year', 'custom']) {
        if (dynamics[key] && dynamics[key].hasData !== false) {
          blocks.push(['dynamics.' + key, dynamics[key]]);
        }
      }
      if (Array.isArray(dynamics.periods)) {
        dynamics.periods.forEach((p, i) => {
          if (p && p.available !== false) blocks.push(['dynamics.periods.' + i, p]);
        });
      }
    }
    for (const [path, block] of blocks) {
      if (!block) continue;
      if (
        isNum(block.battles) &&
        isNum(career.regularBattles) &&
        block.battles > career.regularBattles
      ) {
        add('block-over-career', path + '.battles', path + ': боёв больше, чем в карьере');
        block.battles = null;
        block.winrate = null;
        block.avgDamage = null;
      }
      if (isNum(block.wins) && isNum(career.wins) && block.wins > career.wins) {
        add('block-over-career', path + '.wins', path + ': побед больше, чем в карьере');
        block.wins = null;
        block.winrate = null;
      }
      if (isNum(block.damage) && isNum(career.damageDealt) && block.damage > career.damageDealt) {
        add('block-over-career', path + '.damage', path + ': урона больше, чем в карьере');
        block.damage = null;
        block.avgDamage = null;
      }
    }
  }
  return {
    ok: violations.length === 0,
    violations,
    sanitized: {
      career,
      session,
      daily,
      recentPerf,
      dynamics,
      topTanks,
      tracking,
      sessionTanks,
      vehicles,
      duo,
      clanCareers,
      watchlistEntries,
    },
  };
}

module.exports = {
  validateStats,
  detectAnomalies,
  analyzeLayout,
  contrastRatio,
  buildDiagnosticPackage,
  diagnosticSignature,
  localExplanation,
  validateExplanation,
  parseExplanation,
  explainPrompt,
  sanitizeHistoryChart,
  sanitizeQuests,
  sanitizeFarm,
  sanitizeTrend,
};
