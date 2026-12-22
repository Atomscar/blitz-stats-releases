// self-check-core6.js — первая половина validateStats самопроверки
// (распил порция 4 self-check.js 1187 строк ради ratchet ≤600,
// 13 Dec 2026): cloneObj, контекст проверок (violations/add/count/
// percent/nonNegative/pair/winsLosses/derived/ratioPct/perBattle)
// и блок career вынесены дословно из self-check.js, без изменения
// поведения и порядка находок. validateStats в self-check.js
// создаёт контекст и вызывает validateCareer в прежнем месте.
const { isNum, isPlainObj, safeGetSC, scrubTrendMessage } = require('./self-check-core2.js');
const { roundTo, snapshotDayMs } = require('./self-check-core3.js');
function cloneObj(v) {
  // 2.2.9 (ПСЕЛФ): массив/строка/число вместо блока — не блок. Раньше
  // career-массив проходил как объект, мутировался проверками и уходил
  // в UI сырым; теперь такой блок честно null («—»).
  // FW15-230: бросающий getter поля — поле отсутствует, не throw.
  if (!isPlainObj(v)) return null;
  const out = {};
  let keys;
  try {
    keys = Object.keys(v);
  } catch {
    return null;
  }
  for (const k of keys) {
    Object.defineProperty(out, k, {
      value: safeGetSC(v, k),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}
function createValidateContext() {
  const violations = [];
  const seen = new Set();
  const add = (code, path, message) => {
    // FW15-230: список нарушений ограничен (50000 сырых полей карьеры
    // не раздувают ответ); сами поля при этом всё равно вырезаются.
    // KE21-230: path/message скрабятся и режутся — сырой ключ вида
    // token=...x5000 не эхоится в нарушениях секретом и простынёй.
    if (violations.length >= 1000) return;
    const safePath = scrubTrendMessage(String(path == null ? '' : path)).slice(0, 128);
    const safeMessage = scrubTrendMessage(String(message == null ? '' : message));
    const key = code + '|' + safePath;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({ code, path: safePath, message: safeMessage });
  };
  const count = (obj, path, field, integer) => {
    if (!obj || obj[field] == null) return null;
    const v = obj[field];
    if (
      !isNum(v) ||
      v < 0 ||
      v > Number.MAX_SAFE_INTEGER ||
      (integer && !Number.isSafeInteger(v))
    ) {
      add('bad-count', path + '.' + field, path + '.' + field + ': невозможный счётчик');
      obj[field] = null;
      return null;
    }
    return v;
  };
  const percent = (obj, path, field) => {
    if (!obj || obj[field] == null) return null;
    const v = obj[field];
    if (!isNum(v) || v < 0 || v > 100) {
      add('bad-percent', path + '.' + field, path + '.' + field + ': процент вне 0–100');
      obj[field] = null;
      return null;
    }
    return v;
  };
  const nonNegative = (obj, path, field) => {
    if (!obj || obj[field] == null) return null;
    const v = obj[field];
    if (v === Infinity && (field === 'damageRatio' || field === 'destructionRatio')) return v; // QC232 решает derived ниже
    if (!isNum(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) {
      add('bad-value', path + '.' + field, path + '.' + field + ': отрицательное значение');
      obj[field] = null;
      return null;
    }
    return v;
  };
  const pair = (obj, path, part, whole, derived) => {
    if (!obj || !isNum(obj[part]) || !isNum(obj[whole])) return;
    if (obj[part] > obj[whole]) {
      add(
        'part-over-whole',
        path + '.' + part,
        path + '.' + part + ' больше, чем ' + path + '.' + whole,
      );
      obj[part] = null;
      if (derived) obj[derived] = null;
    }
  };
  // 2.2.9 (ПСЕЛФ): победы+поражения не могут превышать бои (ничьи —
  // остаток). Раньше проверялись только по отдельности: 8+8 при 10 боях
  // проходило как честная цифра.
  const winsLosses = (obj, path, winsF, lossesF, battlesF) => {
    if (!obj || !isNum(obj[winsF]) || !isNum(obj[lossesF]) || !isNum(obj[battlesF])) return;
    if (obj[winsF] + obj[lossesF] > obj[battlesF]) {
      add('wins-losses-over-battles', path, path + ': победы + поражения больше боёв');
      obj[lossesF] = null;
    }
  };
  const derived = (obj, path, field, expected, tolerance, decimals) => {
    if (!obj) return;
    if (expected != null && expected !== Infinity && !isNum(expected)) expected = null; // QC232
    if (expected == null) {
      if (obj[field] != null) {
        add(
          'derived-without-base',
          path + '.' + field,
          path + '.' + field + ': значение без исходных данных',
        );
        obj[field] = null;
      }
      return;
    }
    const want = expected === Infinity ? Infinity : roundTo(expected, decimals || 0); // QC232
    if (obj[field] == null) {
      obj[field] = want;
      return;
    }
    if (obj[field] !== want && (!isNum(obj[field]) || Math.abs(obj[field] - want) > tolerance)) {
      // QC232
      add(
        'derived-mismatch',
        path + '.' + field,
        path + '.' + field + ': не сходится с пересчётом из исходных счётчиков',
      );
      obj[field] = want;
    }
  };
  const ratioPct = (part, whole) =>
    isNum(part) && isNum(whole) && whole > 0 ? (part / whole) * 100 : null;
  const perBattle = (total, battles) =>
    isNum(total) && isNum(battles) && battles > 0 ? total / battles : null;
  return {
    violations,
    add,
    count,
    percent,
    nonNegative,
    pair,
    winsLosses,
    derived,
    ratioPct,
    perBattle,
  };
}
function validateCareer(raw, ctx) {
  const { add, count, percent, nonNegative, pair, winsLosses, derived, ratioPct, perBattle } = ctx;
  const career = cloneObj(raw || null);
  if (career) {
    for (const f of [
      'totalBattles',
      'regularBattles',
      'ratedBattles',
      'ratedWins',
      'ratedLosses',
      'tournamentBattles',
      'wins',
      'losses',
      'deaths',
      'hits',
      'shots',
      'frags',
      'spotted',
      'xp',
      'recordFrags',
      'wins365',
      'battles365',
      'battles', // GV23
    ]) {
      count(career, 'career', f, true);
    }
    for (const f of [
      'damageDealt',
      'damageReceived',
      'ratedDamageDealt',
      'avgDamage',
      'ratedAvgDamage',
      'avgXp',
      'avgSpotted',
      'fragsPerBattle',
      'damageRatio',
      'destructionRatio',
      'recordDamage',
      'recordXp',
      'battleTime',
      'avgBattleTime',
      'wn8',
    ]) {
      nonNegative(career, 'career', f);
    }
    for (const f of ['winrate', 'ratedWinrate', 'hitRate', 'accuracy', 'survival', 'winrate365']) {
      percent(career, 'career', f);
    }
    // ПСЕЛФ2-230: капы невозможного (7 на 7): рекорд фрагов <=7, рекорд
    // урона/опыта и WN8 в физических границах — иначе null + нарушение.
    const cap = (field, max) => {
      if (career[field] != null && (!isNum(career[field]) || career[field] > max)) {
        add('impossible-record', 'career.' + field, 'career.' + field + ': невозможное значение');
        career[field] = null;
      }
    };
    // CT38-230: абсурдные счётчики карьеры — нарушение, не факт.
    for (const f of [
      'totalBattles',
      'regularBattles',
      'ratedBattles',
      'tournamentBattles',
      'wins',
      'losses',
      'deaths',
      'battles365',
      'wins365',
      'battles', // KE19-230: алиас без regularBattles тоже капится
    ])
      cap(f, 1000000);
    cap('recordFrags', 14); // DH1109D16-ZBM06 рекорд фрагов шире 7x7
    cap('recordDamage', 30000);
    cap('recordXp', 20000);
    cap('wn8', 20000); // QC1732-1222 единый кап WN8, как формула
    cap('avgDamage', 15000);
    cap('ratedAvgDamage', 15000);
    cap('avgXp', 10000);
    cap('avgBattleTime', 900);
    cap('fragsPerBattle', 7);
    cap('avgSpotted', 7);
    // EQ21: абсолютные потолки сумм (бои капаются 1e6 выше).
    cap('damageDealt', 15000 * 1000000);
    cap('damageReceived', 30000 * 1000000);
    cap('ratedDamageDealt', 15000 * 1000000);
    cap('frags', 7 * 1000000);
    cap('spotted', 7 * 1000000);
    cap('xp', 10000 * 1000000);
    cap('shots', 500 * 1000000);
    cap('hits', 500 * 1000000);
    // KV09/KV11-230: абсолютные потолки остальных сумм/рекордов.
    cap('battleTime', 900 * 1000000);
    cap('droppedCapture', 7000000);
    cap('survived', 1000000);
    cap('apiMaxFrags', 14); // DH1109D16-ZBM06 api-рекорд фрагов шире 7x7
    cap('apiMaxXp', 20000);
    cap('ratedMmRating', 20000);
    // GV23: career.battles — алиас regularBattles; расхождение — null.
    if (
      isNum(career.battles) &&
      isNum(career.regularBattles) &&
      career.battles !== career.regularBattles
    ) {
      add(
        'battles-alias-mismatch',
        'career.battles',
        'career.battles не сходится с regularBattles',
      );
      career.battles = null;
    }
    // KV10-230: alias battles без regularBattles — та же база боёв:
    // wins/losses/deaths проверяются и против неё.
    const baseField = career.regularBattles == null ? 'battles' : 'regularBattles';
    const baseBattles = isNum(career[baseField]) ? career[baseField] : null;
    pair(career, 'career', 'wins', baseField, 'winrate');
    pair(career, 'career', 'losses', baseField, null);
    pair(career, 'career', 'deaths', baseField, 'survival');
    pair(career, 'career', 'ratedWins', 'ratedBattles', 'ratedWinrate');
    pair(career, 'career', 'ratedLosses', 'ratedBattles', null);
    pair(career, 'career', 'hits', 'shots', 'hitRate');
    pair(career, 'career', 'wins365', 'battles365', 'winrate365');
    winsLosses(career, 'career', 'wins', 'losses', baseField);
    winsLosses(career, 'career', 'ratedWins', 'ratedLosses', 'ratedBattles');
    // 2.2.9 (ПСЕЛФ): итог не меньше СУММЫ частей, а не каждой по
    // отдельности (120 при 100+50+10 раньше проходил).
    if (isNum(career.totalBattles)) {
      // ПLN10-230: база — regularBattles или его алиас battles.
      const parts = [baseBattles, career.ratedBattles, career.tournamentBattles].filter(isNum);
      const partsSum = parts.reduce((a, b) => a + b, 0);
      if (parts.length && career.totalBattles < partsSum) {
        add(
          'total-under-part',
          'career.totalBattles',
          'career.totalBattles меньше суммы regular+rated+tournament',
        );
        career.totalBattles = null;
      }
    }
    // 2.2.9 (ПСЕЛФ): период 365 дней — часть карьеры, не больше неё.
    if (
      (isNum(career.battles365) && baseBattles != null && career.battles365 > baseBattles) ||
      (isNum(career.wins365) && isNum(career.wins) && career.wins365 > career.wins)
    ) {
      add('period365-over-career', 'career.battles365', 'career: 365 дней больше всей карьеры');
      career.battles365 = null;
      career.wins365 = null;
      career.winrate365 = null;
    }
    // EQ21: суммы в физических границах на бой (7x7), а не только
    // средние: damageDealt 1e12 при 10 боях — невозможная цифра.
    const sumCap = (field, perBattleMax, battlesField) => {
      const b = career[battlesField || baseField];
      // KV11-230: сумма без базы боёв выше абсурдного потолка
      // (физический максимум × 100k боёв) — не факт, а мусор.
      if (
        isNum(career[field]) &&
        !isNum(b) &&
        !battlesField &&
        career[field] > perBattleMax * 100000
      ) {
        add(
          'impossible-record',
          'career.' + field,
          'career.' + field + ': сумма без базы абсурдна',
        );
        career[field] = null;
        return;
      }
      if (isNum(career[field]) && isNum(b) && career[field] > perBattleMax * b) {
        add(
          'impossible-record',
          'career.' + field,
          'career.' + field + ': больше физического максимума на бой',
        );
        career[field] = null;
      }
    };
    sumCap('damageDealt', 15000);
    sumCap('damageReceived', 30000);
    sumCap('ratedDamageDealt', 15000, 'ratedBattles');
    sumCap('frags', 7);
    sumCap('spotted', 7);
    sumCap('xp', 10000);
    sumCap('shots', 500);
    sumCap('hits', 500);
    sumCap('battleTime', 900);
    sumCap('droppedCapture', 100);
    // Рекорд не выше суммы, из которой он взят.
    if (
      isNum(career.recordDamage) &&
      isNum(career.damageDealt) &&
      career.recordDamage > career.damageDealt
    ) {
      add('impossible-record', 'career.recordDamage', 'career.recordDamage: выше суммарного урона');
      career.recordDamage = null;
    }
    if (isNum(career.recordXp) && isNum(career.xp) && career.recordXp > career.xp) {
      add('impossible-record', 'career.recordXp', 'career.recordXp: выше суммарного опыта');
      career.recordXp = null;
    }
    if (isNum(career.recordFrags) && isNum(career.frags) && career.recordFrags > career.frags) {
      add('impossible-record', 'career.recordFrags', 'career.recordFrags: выше суммарных фрагов');
      career.recordFrags = null;
    }
    derived(career, 'career', 'winrate', ratioPct(career.wins, baseBattles), 0.011, 2);
    derived(
      career,
      'career',
      'ratedWinrate',
      ratioPct(career.ratedWins, career.ratedBattles),
      0.011,
      2,
    );
    derived(career, 'career', 'avgDamage', perBattle(career.damageDealt, baseBattles), 0.51, 0);
    derived(
      career,
      'career',
      'ratedAvgDamage',
      perBattle(career.ratedDamageDealt, career.ratedBattles),
      0.51,
      0,
    );
    derived(career, 'career', 'avgXp', perBattle(career.xp, baseBattles), 0.51, 0);
    derived(career, 'career', 'hitRate', ratioPct(career.hits, career.shots), 0.011, 2);
    // 2.2.9 (ПСЕЛФ): производная при ЯВНО нулевой базе — ложная цифра
    // (survival 99% при 0 боёв, accuracy 88% без выстрелов): null.
    // Отсутствующая база — другой случай: значение не проверить, не трогаем.
    if (career.shots === 0) {
      derived(career, 'career', 'accuracy', null, 0.011, 2);
    } else if (career.accuracy != null && career.hitRate != null) {
      derived(career, 'career', 'accuracy', career.hitRate, 0.011, 2);
    }
    if (baseBattles === 0) {
      derived(career, 'career', 'survival', null, 0.011, 2);
    } else if (isNum(career.deaths) && baseBattles != null && baseBattles > 0) {
      derived(career, 'career', 'survival', (1 - career.deaths / baseBattles) * 100, 0.011, 2);
    }
    derived(career, 'career', 'fragsPerBattle', perBattle(career.frags, baseBattles), 0.011, 2);
    derived(career, 'career', 'avgSpotted', perBattle(career.spotted, baseBattles), 0.011, 2);
    if (career.damageDealt == null || career.damageReceived == null) {
      // AT15: ratio без базы — ложная цифра, не «не проверить, не трогаем».
      if (career.damageRatio != null) derived(career, 'career', 'damageRatio', null, 0.011, 2);
    } else if (career.damageReceived === 0) {
      // QC232: нулевой знаменатель — Infinity/0, как таблица техники.
      derived(career, 'career', 'damageRatio', career.damageDealt > 0 ? Infinity : 0, 0.011, 2);
    } else if (
      isNum(career.damageDealt) &&
      isNum(career.damageReceived) &&
      career.damageReceived > 0
    ) {
      derived(
        career,
        'career',
        'damageRatio',
        career.damageDealt / career.damageReceived,
        0.011,
        2,
      );
    }
    if (career.frags == null || career.deaths == null) {
      if (career.destructionRatio != null) {
        derived(career, 'career', 'destructionRatio', null, 0.011, 2);
      }
    } else if (career.deaths === 0) {
      // QC232: нулевой знаменатель — Infinity/0, как таблица техники.
      derived(career, 'career', 'destructionRatio', career.frags > 0 ? Infinity : 0, 0.011, 2);
    } else if (isNum(career.frags) && isNum(career.deaths) && career.deaths > 0) {
      derived(career, 'career', 'destructionRatio', career.frags / career.deaths, 0.011, 2);
    }
    derived(career, 'career', 'winrate365', ratioPct(career.wins365, career.battles365), 0.011, 2);
    // AT18: среднее время боя сходится с battleTime/боями; при явном
    // нуле боёв или времени больше 900с/бой — невозможное.
    if (
      isNum(career.battleTime) &&
      baseBattles != null &&
      baseBattles > 0 &&
      career.battleTime > 900 * baseBattles
    ) {
      add('impossible-record', 'career.battleTime', 'career.battleTime: больше 900с на бой');
      career.battleTime = null;
      career.avgBattleTime = null;
    } else if (career.avgBattleTime != null || career.battleTime != null) {
      derived(
        career,
        'career',
        'avgBattleTime',
        perBattle(career.battleTime, baseBattles),
        0.51,
        0,
      );
    }
    // ПBM28: капы средних применяются и ПОСЛЕ derived-пересчёта —
    // невозможное среднее из счётчиков не воскресает.
    cap('avgDamage', 15000);
    cap('ratedAvgDamage', 15000);
    cap('avgXp', 10000);
    cap('avgBattleTime', 900);
    cap('fragsPerBattle', 7);
    cap('avgSpotted', 7);
    // KE20-230: accountId — положительное целое (или его цифровая
    // строка); -1.5/мусор — null + нарушение, а не «аккаунт».
    if (career.accountId != null) {
      const aid = career.accountId;
      const aidOk =
        (Number.isInteger(aid) && aid > 0 && aid <= 1000000000000) ||
        (typeof aid === 'string' && /^[1-9]\d{0,11}$/.test(aid));
      if (!aidOk) {
        add('bad-account-id', 'career.accountId', 'career.accountId: невозможный id аккаунта');
        career.accountId = null;
      }
    }
    // EQ28: белый список полей карьеры — apiKey и прочий сырой
    // мусор в sanitized/UI не едут.
    const CAREER_FIELDS = new Set(
      (
        'totalBattles regularBattles ratedBattles ratedWins ratedLosses tournamentBattles ' +
        'wins losses deaths hits shots frags spotted xp recordFrags wins365 battles365 ' +
        'damageDealt damageReceived ratedDamageDealt avgDamage ratedAvgDamage avgXp ' +
        'avgSpotted fragsPerBattle damageRatio destructionRatio recordDamage recordXp ' +
        'battleTime avgBattleTime wn8 winrate ratedWinrate hitRate accuracy survival ' +
        'winrate365 survived droppedCapture apiMaxFrags apiMaxXp ratedMmRating ' +
        'lastBattleTime updatedAt accountId battles nickname sourceLabel clanId ' +
        'clanIdKnown ratedBattlesSeason ratedWinsSeason ratedCalibrationLeft ' +
        'ratedCurrentSeason ratedIsRecalibration ratedMmScale ratedLeague ratingView ' +
        'clanStats createdAt region'
      ).split(' '),
    );
    for (const key of Object.keys(career)) {
      if (!CAREER_FIELDS.has(key)) {
        add('raw-career-field', 'career.' + key, 'сырое поле карьеры: career.' + key);
        delete career[key];
      } else if (
        career[key] != null &&
        typeof career[key] === 'object' &&
        key !== 'ratingView' &&
        key !== 'clanStats'
      ) {
        // Фаза 53: объект в скалярном поле — невозможное поименно,
        // не тихий null (nickname-объект молча исчезал).
        add('impossible-record', 'career.' + key, 'career.' + key + ': невозможное значение');
        career[key] = null;
      } else if (typeof career[key] === 'string') {
        career[key] = scrubTrendMessage(career[key]).slice(0, 64);
      }
    }
    // KV09-230: whitelist-поля валидируются как остальные:
    // целое/диапазон/эпоха, а не NaN/Infinity/абсурд в sanitized.
    const badField = (f) => {
      add('impossible-record', 'career.' + f, 'career.' + f + ': невозможное значение');
      career[f] = null;
    };
    for (const [f, max] of [
      ['survived', 1e6],
      ['droppedCapture', 7e6],
      ['apiMaxFrags', 14], // DH1109D16-ZBM06 api-рекорд фрагов шире 7x7
      ['apiMaxXp', 20000],
    ]) {
      const v = career[f];
      if (v != null && (!isNum(v) || !Number.isInteger(v) || v < 0 || v > max)) badField(f);
    }
    if (
      career.ratedMmRating != null &&
      (!isNum(career.ratedMmRating) || career.ratedMmRating < 0 || career.ratedMmRating > 20000)
    )
      badField('ratedMmRating');
    for (const f of ['lastBattleTime', 'updatedAt', 'createdAt']) {
      if (career[f] == null) continue;
      const v = career[f];
      const maxMs = Date.now() + 86400000;
      const minMs = Date.UTC(2010, 0, 1);
      let ok = false;
      if (isNum(v)) ok = (v >= minMs && v <= maxMs) || (v >= minMs / 1000 && v <= maxMs / 1000);
      else if (typeof v === 'string') {
        const t = Date.parse(v);
        // ПLN9-230: несуществующая дата (2026-02-31) не перекатывается
        // Date.parse'ом в март; время 24:00/60 мин — тоже не дата.
        const tm = v.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
        const timeOk = !tm || (+tm[1] <= 23 && +tm[2] <= 59 && +(tm[3] || 0) <= 59);
        ok =
          snapshotDayMs(v.slice(0, 10)) != null &&
          timeOk &&
          Number.isFinite(t) &&
          t >= minMs &&
          t <= maxMs;
      }
      if (!ok) badField(f);
    }
    if (isNum(career.survived) && baseBattles != null && career.survived > baseBattles)
      career.survived = null;
    // JO20-230 + DH0109D17-ZLQ03: выжил + погиб равен боям в обе
    // стороны (каждый бой — выживание или гибель); ноль — заглушка.
    if (
      isNum(career.survived) &&
      isNum(career.deaths) &&
      career.survived > 0 &&
      career.deaths > 0 &&
      baseBattles != null &&
      career.survived + career.deaths !== baseBattles
    ) {
      add(
        'survived-deaths-over-battles',
        'career.survived',
        'career: survived + deaths не равно боям',
      );
      career.survived = null;
      career.survival = null; /* DH0109D17-ZLQ03 производный процент от той же пары не живёт */
    }
  }
  return career;
}
module.exports = {
  cloneObj,
  createValidateContext,
  validateCareer,
};
