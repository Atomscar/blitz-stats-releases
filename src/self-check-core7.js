// self-check-core7.js — вторая часть validateStats самопроверки
// (распил порция 5, финальная, self-check.js 690 строк ради
// ratchet ≤600, 13 Dec 2026): validateBattleBlock, session, daily,
// recentPerf, validatePeriod, scrubUnavailablePeriod и dynamics
// вынесены дословно из self-check.js помощником с общим ctx
// (violations/add/...), без изменения поведения и порядка находок.
// validateStats в self-check.js вызывает помощника в прежнем месте
// после career; танки/duo/снимки/сверка остались в родителе.
const { isNum, isPlainObj, safeGetSC, scrubTrendMessage } = require('./self-check-core2.js');
const { snapshotDayMs } = require('./self-check-core3.js');
const { cloneObj } = require('./self-check-core6.js');
const { createPeriodValidators } = require('./self-check-core8.js');
function validateSessionDynamics(srcRaw, ctx, career) {
  const { add, count, percent, nonNegative, pair } = ctx;
  const { winsLosses, derived, ratioPct, perBattle } = ctx;
  // KE24-230: снимок блоков через safeGetSC — бросающий getter
  // src.session не роняет проверку целиком.
  const src = {
    session: safeGetSC(srcRaw, 'session'),
    daily: safeGetSC(srcRaw, 'daily'),
    recentPerf: safeGetSC(srcRaw, 'recentPerf'),
    dynamics: safeGetSC(srcRaw, 'dynamics'),
  };
  // KE22-230: белые списки блоков — apiKey/nested/note-простыня в
  // sanitized не едут (как уже у career/dynamics); строки скрабятся,
  // объекты в скалярных полях — null, не-bool в bool-полях — null.
  const pick = (obj, path, fields, boolFields, silent) => {
    if (!obj) return obj;
    const allowed = new Set(fields);
    const bools = new Set(boolFields || []);
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) {
        if (!silent) add('raw-field', path + '.' + key, 'сырое поле: ' + path + '.' + key);
        delete obj[key];
      } else if (bools.has(key) && obj[key] != null && typeof obj[key] !== 'boolean') {
        // KV12-230: bool-поле строкой 'false' — не truthy-строка в UI.
        obj[key] = null;
      } else if (obj[key] != null && typeof obj[key] === 'object') {
        obj[key] = null;
      } else if (typeof obj[key] === 'string') {
        obj[key] = scrubTrendMessage(obj[key]).slice(0, 256);
      }
    }
    return obj;
  };
  const BATTLE_FIELDS =
    'battles wins losses damage avgDamage winrate contradiction contradictionNote'.split(' ');
  const capCount = (obj, path, field, max) => {
    if (obj && isNum(obj[field]) && obj[field] > max) {
      add('impossible-record', path + '.' + field, path + '.' + field + ': невозможное значение');
      obj[field] = null;
    }
  };

  const validateBattleBlock = (raw, path) => {
    const obj = cloneObj(raw || null);
    if (!obj) return null;
    count(obj, path, 'battles', true);
    count(obj, path, 'wins', true);
    count(obj, path, 'losses', true);
    // KE23-230: бои блока выше капа карьеры — невозможная цифра.
    capCount(obj, path, 'battles', 1000000);
    capCount(obj, path, 'wins', 1000000);
    capCount(obj, path, 'losses', 1000000);
    nonNegative(obj, path, 'damage');
    capCount(obj, path, 'damage', 15000 * 1000000);
    nonNegative(obj, path, 'avgDamage');
    percent(obj, path, 'winrate');
    pair(obj, path, 'wins', 'battles', 'winrate');
    pair(obj, path, 'losses', 'battles', null);
    winsLosses(obj, path, 'wins', 'losses', 'battles');
    // JO21-230: суммарный урон в физических границах на бой — 1e12
    // при 10 боях не остаётся в sanitized (avgDamage вырезался, а
    // сама невозможная сумма жила).
    if (isNum(obj.damage) && isNum(obj.battles) && obj.damage > 15000 * obj.battles) {
      add('impossible-record', path + '.damage', path + '.damage: больше максимума на бой');
      obj.damage = null;
      obj.avgDamage = null;
    }
    derived(obj, path, 'winrate', ratioPct(obj.wins, obj.battles), 0.011, 2);
    if (obj.damage != null || obj.avgDamage != null) {
      derived(obj, path, 'avgDamage', perBattle(obj.damage, obj.battles), 0.51, 0);
    }
    if (obj.avgDamage != null && obj.avgDamage > 15000) {
      add('impossible-record', path + '.avgDamage', path + '.avgDamage: невозможное значение');
      obj.avgDamage = null;
    }
    return obj;
  };
  const {
    validatePeriod,
    scrubUnavailablePeriod,
    validateSessionExtras,
    validateDailyExtras,
    validatePerTankPeriods,
  } = createPeriodValidators({
    add,
    count,
    percent,
    nonNegative,
    pair,
    derived,
    career,
    pick,
    validateBattleBlock,
    BATTLE_FIELDS,
    capCount,
  });
  const session = validateBattleBlock(src.session, 'session');
  if (session) {
    percent(session, 'session', 'accuracy');
    percent(session, 'session', 'survival');
    for (const f of ['avgFrags', 'avgXp', 'avgSpotted', 'avgBattleTime']) {
      nonNegative(session, 'session', f);
    }
    // AT16: средние за бой в физических границах 7x7.
    for (const [f, max] of [
      ['avgFrags', 7],
      ['avgSpotted', 7],
      ['avgXp', 10000],
      ['avgBattleTime', 900],
    ]) {
      if (session[f] != null && session[f] > max) {
        add('impossible-record', 'session.' + f, 'session.' + f + ': невозможное значение');
        session[f] = null;
      }
    }
    // EQ20/GV15: сессия без боёв (0 или поля нет) — производные ложны.
    if (!(session.battles > 0)) {
      for (const f of [
        'accuracy',
        'survival',
        'avgFrags',
        'avgXp',
        'avgSpotted',
        'avgBattleTime',
      ]) {
        if (session[f] != null) {
          add('derived-without-base', 'session.' + f, 'session.' + f + ': значение без боёв');
          session[f] = null;
        }
      }
    }
    count(session, 'session', 'baseBattles', true);
    count(session, 'session', 'baseWins', true);
    nonNegative(session, 'session', 'baseDamage');
    // KV13-230: капы базы — ДО derived, иначе beforeWinrate живёт
    // без базы после null'а baseBattles.
    capCount(session, 'session', 'baseBattles', 1000000);
    capCount(session, 'session', 'baseWins', 1000000);
    capCount(session, 'session', 'baseDamage', 15000 * 1000000);
    percent(session, 'session', 'beforeWinrate');
    nonNegative(session, 'session', 'beforeAvgDamage');
    pair(session, 'session', 'baseWins', 'baseBattles', 'beforeWinrate');
    derived(
      session,
      'session',
      'beforeWinrate',
      ratioPct(session.baseWins, session.baseBattles),
      0.011,
      2,
    );
    // JO21-230: baseDamage тоже в границах на бой, beforeAvgDamage
    // капится и после derived-пересчёта (1e9 не воскресает).
    if (
      isNum(session.baseDamage) &&
      isNum(session.baseBattles) &&
      session.baseDamage > 15000 * session.baseBattles
    ) {
      add('impossible-record', 'session.baseDamage', 'session.baseDamage: больше максимума на бой');
      session.baseDamage = null;
      session.beforeAvgDamage = null;
    }
    derived(
      session,
      'session',
      'beforeAvgDamage',
      perBattle(session.baseDamage, session.baseBattles),
      0.51,
      0,
    );
    if (session.beforeAvgDamage != null && session.beforeAvgDamage > 15000) {
      add(
        'impossible-record',
        'session.beforeAvgDamage',
        'session.beforeAvgDamage: невозможное значение',
      );
      session.beforeAvgDamage = null;
    }
    // ПLR5-230: before*/baseDamage/baseWins без baseBattles — цифры
    // без базы, не факты (derived ловил только beforeWinrate/AvgDamage).
    if (!(session.baseBattles > 0)) {
      for (const f of [
        'baseWins',
        'baseDamage',
        'beforeWinrate',
        'beforeAvgDamage',
        'beforeSurvival',
        'beforeAccuracy',
        'beforeFrags',
        'beforeAvgXp',
        'beforeSpotted',
        'beforeBattleTime',
      ]) {
        if (session[f] != null) {
          add('derived-without-base', 'session.' + f, 'session.' + f + ': значение без базы боёв');
          session[f] = null;
        }
      }
    }
    percent(session, 'session', 'beforeSurvival');
    percent(session, 'session', 'beforeAccuracy');
    for (const [f, max] of [
      ['beforeFrags', 7],
      ['beforeSpotted', 7],
      ['beforeAvgXp', 10000],
      ['beforeBattleTime', 900],
    ]) {
      nonNegative(session, 'session', f);
      capCount(session, 'session', f, max);
    }
    count(session, 'session', 'droppedCapture', true);
    capCount(session, 'session', 'droppedCapture', 7000000);
    validateSessionExtras(session); // фаза 52: владелец/ничьи/базы/gameDay поименно
    // KV12-230: startedAt — ISO-строка/эпоха в разумном диапазоне,
    // NaN/мусор — null, а не «дата».
    if (session.startedAt != null) {
      const v = session.startedAt;
      const maxMs = Date.now() + 86400000;
      const minMs = Date.UTC(2010, 0, 1);
      let ok = false;
      if (isNum(v)) ok = (v >= minMs && v <= maxMs) || (v >= minMs / 1000 && v <= maxMs / 1000);
      else if (typeof v === 'string') {
        const t = Date.parse(v);
        // ПLR6-230: 2026-02-31 не перекатывается в март, 24:00 — не время.
        const tm = v.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
        const timeOk = !tm || (+tm[1] <= 23 && +tm[2] <= 59 && +(tm[3] || 0) <= 59);
        ok =
          snapshotDayMs(v.slice(0, 10)) != null &&
          timeOk &&
          Number.isFinite(t) &&
          t >= minMs &&
          t <= maxMs;
      }
      if (!ok) {
        add('bad-started-at', 'session.startedAt', 'session.startedAt: невозможная дата начала');
        session.startedAt = null;
      }
    }
    pick(
      session,
      'session',
      BATTLE_FIELDS.concat(
        (
          'accountId region draws accuracy survival avgFrags avgXp avgSpotted avgBattleTime ' +
          'droppedCapture baseBattles baseWins baseDamage baseLosses baseFrags baseXp ' +
          'baseSpotted baseHits baseShots baseSurvived baseBattleTime baseDroppedCapture ' +
          'gameDay beforeWinrate beforeAvgDamage beforeSurvival beforeAccuracy beforeFrags ' +
          'beforeAvgXp beforeSpotted beforeBattleTime startedAt'
        ).split(' '),
      ),
      ['contradiction'],
    );
  }
  const daily = validateBattleBlock(src.daily, 'daily');
  if (daily) {
    validateDailyExtras(daily); // фаза 52: survival/accuracy/avgXp/fragsPerBattle
    percent(daily, 'daily', 'battlesPct');
    percent(daily, 'daily', 'targetWinrate');
    count(daily, 'daily', 'targetBattles', true);
    capCount(daily, 'daily', 'targetBattles', 1000000); // KV13-230: кап до derived
    // AT16: battlesPct пересчитывается из боёв/цели, а не доверяется.
    const wantPct =
      isNum(daily.battles) && isNum(daily.targetBattles) && daily.targetBattles > 0
        ? Math.max(
            daily.battles > 0 && daily.battles < daily.targetBattles
              ? 0.1
              : 0 /* DH1334D16-ZDM03 пересчёт — та же формула с десятыми */,
            Math.min(
              daily.battles >= daily.targetBattles ? 100 : 99.9,
              Math.round((1000 * daily.battles) / daily.targetBattles) / 10,
            ),
          ) // П23BX-GR01
        : null;
    if (daily.battlesPct != null && daily.battlesPct !== wantPct) {
      add(
        'derived-mismatch',
        'daily.battlesPct',
        'daily.battlesPct: не сходится с пересчётом из боёв и цели',
      );
      daily.battlesPct = wantPct;
    } else if (daily.battlesPct == null) {
      daily.battlesPct = wantPct;
    }
    if (
      daily.date != null &&
      (snapshotDayMs(daily.date) == null || snapshotDayMs(daily.date) > Date.now() + 86400000)
    )
      daily.date = null;
    pick(
      daily,
      'daily',
      BATTLE_FIELDS.concat(
        'date survival accuracy avgXp fragsPerBattle targetBattles targetWinrate battlesPct winrateMet'.split(
          ' ',
        ),
      ),
      ['contradiction', 'winrateMet'],
    );
  }
  const recentPerf = validateBattleBlock(src.recentPerf, 'recentPerf');
  if (recentPerf) {
    count(recentPerf, 'recentPerf', 'n', true);
    capCount(recentPerf, 'recentPerf', 'n', 100000);
    count(recentPerf, 'recentPerf', 'available', true);
    capCount(recentPerf, 'recentPerf', 'available', 1000000);
    for (const [f, max] of [
      ['winrateVsCareer', 100],
      ['avgDamageVsCareer', 15000],
    ]) {
      if (recentPerf[f] != null && (!isNum(recentPerf[f]) || Math.abs(recentPerf[f]) > max)) {
        add('impossible-record', 'recentPerf.' + f, 'recentPerf.' + f + ': невозможное значение');
        recentPerf[f] = null;
      }
    }
    // ПLR7-230: n — запрошенный размер окна {50,100,500,1000},
    // battles не больше n и не больше available; дельты пересчитываются
    // из карьеры, а не доверяются сырым полям.
    if (recentPerf.n != null && ![50, 100, 500, 1000].includes(recentPerf.n)) {
      add('recent-perf-inconsistent', 'recentPerf.n', 'recentPerf.n: невозможный размер окна');
      recentPerf.n = null;
    }
    if (
      isNum(recentPerf.battles) &&
      ((isNum(recentPerf.n) && recentPerf.battles > recentPerf.n) ||
        (isNum(recentPerf.available) && recentPerf.battles > recentPerf.available))
    ) {
      add(
        'recent-perf-inconsistent',
        'recentPerf.battles',
        'recentPerf: бои больше окна/доступной истории',
      );
      recentPerf.n = null;
      recentPerf.available = null;
    }
    // ПР11-230: встроенная база recentPerf (careerWinrate/
    // careerAvgDamage из pr228) валидируется как career и служит
    // базой дельт, когда внешний career отсутствует; при живом
    // career авторитетен он, устаревшая дельта — mismatch.
    percent(recentPerf, 'recentPerf', 'careerWinrate');
    nonNegative(recentPerf, 'recentPerf', 'careerAvgDamage');
    capCount(recentPerf, 'recentPerf', 'careerAvgDamage', 20000);
    const baseWr =
      career && isNum(career.winrate)
        ? career.winrate
        : isNum(recentPerf.careerWinrate)
          ? recentPerf.careerWinrate
          : null;
    const baseAvg =
      career && isNum(career.avgDamage)
        ? career.avgDamage
        : isNum(recentPerf.careerAvgDamage)
          ? recentPerf.careerAvgDamage
          : null;
    if (recentPerf.winrateVsCareer != null) {
      derived(
        recentPerf,
        'recentPerf',
        'winrateVsCareer',
        isNum(recentPerf.winrate) && baseWr != null ? recentPerf.winrate - baseWr : null,
        0.011,
        2,
      );
    }
    if (recentPerf.avgDamageVsCareer != null) {
      derived(
        recentPerf,
        'recentPerf',
        'avgDamageVsCareer',
        isNum(recentPerf.avgDamage) && baseAvg != null ? recentPerf.avgDamage - baseAvg : null,
        0.51,
        0,
      );
    }
    pick(
      recentPerf,
      'recentPerf',
      BATTLE_FIELDS.concat(
        'n available careerWinrate careerAvgDamage winrateVsCareer avgDamageVsCareer'.split(' '),
      ),
      ['contradiction'],
    );
  }
  let dynamics = null;
  if (isPlainObj(src.dynamics)) {
    // Белый список ключей динамики: сырой chart/прочее в UI не едет (AT17).
    dynamics = {};
    let dynamicsKeys = [];
    try {
      dynamicsKeys = Object.keys(src.dynamics);
    } catch {
      dynamicsKeys = [];
    }
    for (const key of dynamicsKeys) {
      if (
        [
          'periods',
          'today',
          'week',
          'month',
          'days60',
          'days90',
          'year',
          'custom',
          'snapshotsInfo',
          'perTankPeriods',
        ].includes(key)
      ) {
        dynamics[key] = safeGetSC(src.dynamics, key); // JO22-230
      } else {
        add('raw-dynamics-field', 'dynamics.' + key, 'сырое поле динамики: dynamics.' + key);
      }
    }
    if (Array.isArray(dynamics.periods)) {
      // KE26-230: кап не молчит — периоды за 1000 помечены truncated +
      // нарушением, а не тихо отброшены вместе с невозможными цифрами.
      if (dynamics.periods.length > 1000) {
        dynamics.truncated = true;
        add(
          'periods-truncated',
          'dynamics.periods',
          'dynamics.periods: периодов больше 1000, хвост обрезан',
        );
      }
      dynamics.periods = dynamics.periods
        .slice(0, 1000)
        .map((p, i) =>
          p && safeGetSC(p, 'available') === false
            ? scrubUnavailablePeriod(p)
            : validatePeriod(p, 'dynamics.periods.' + i),
        );
    } else if (dynamics.periods != null) {
      dynamics.periods = null;
    }
    dynamics.perTankPeriods = validatePerTankPeriods(dynamics.perTankPeriods);
    for (const key of ['today', 'week', 'month', 'days60', 'days90', 'year', 'custom']) {
      if (dynamics[key] && safeGetSC(dynamics[key], 'hasData') === false) {
        dynamics[key] = scrubUnavailablePeriod(dynamics[key]);
      } else if (dynamics[key]) {
        dynamics[key] = validatePeriod(dynamics[key], 'dynamics.' + key);
      }
    }
    // EQ28: snapshotsInfo — белый список, а не сырой объект.
    // KE25-230: несвязная информация о снимках — null + нарушение, а
    // не факт: total=1 при local/server=999, first позже last,
    // ageDays=9e15 и serverUpdatedAt='not-a-date' раньше жили как есть.
    if (dynamics.snapshotsInfo != null) {
      const siRaw = isPlainObj(dynamics.snapshotsInfo) ? dynamics.snapshotsInfo : {};
      const si = {};
      for (const k of [
        'total',
        'count',
        'localCount',
        'serverCount',
        'dropped',
        'foreign',
        'firstDate',
        'lastDate',
        'ageDays',
        'serverState',
        'serverUpdatedAt',
        'status',
        'detail',
      ])
        si[k] = safeGetSC(siRaw, k); // JO22-230
      const cnt = (v, max) => (Number.isInteger(v) && v >= 0 && v <= (max || 100000) ? v : null);
      const maxDayMs = Date.now() + 86400000;
      const day = (v) =>
        typeof v === 'string' && snapshotDayMs(v) != null && snapshotDayMs(v) <= maxDayMs
          ? v
          : null;
      const info = {
        total: cnt(si.total),
        count: cnt(si.count),
        localCount: cnt(si.localCount),
        serverCount: cnt(si.serverCount),
        dropped: cnt(si.dropped),
        foreign: cnt(si.foreign),
        firstDate: day(si.firstDate),
        lastDate: day(si.lastDate),
        ageDays: cnt(si.ageDays, 36500),
        serverState:
          typeof si.serverState === 'string'
            ? scrubTrendMessage(si.serverState).slice(0, 32)
            : null,
        serverUpdatedAt: null,
        status: typeof si.status === 'string' ? scrubTrendMessage(si.status).slice(0, 32) : null,
        detail: typeof si.detail === 'string' ? scrubTrendMessage(si.detail).slice(0, 500) : null,
      };
      if (typeof si.serverUpdatedAt === 'string') {
        const rawAt = si.serverUpdatedAt.trim();
        const atMs = Date.parse(rawAt);
        const dayPart = rawAt.slice(0, 10);
        if (
          /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(rawAt) &&
          snapshotDayMs(dayPart) != null &&
          Number.isFinite(atMs) &&
          atMs >= Date.UTC(2010, 0, 1) &&
          atMs <= maxDayMs
        ) {
          info.serverUpdatedAt = scrubTrendMessage(rawAt).slice(0, 32);
        }
      }
      let inconsistent = false;
      if (
        info.total != null &&
        info.localCount != null &&
        info.serverCount != null &&
        (info.localCount > info.total ||
          info.serverCount > info.total ||
          info.total > info.localCount + info.serverCount)
      ) {
        info.total = null;
        info.localCount = null;
        info.serverCount = null;
        inconsistent = true;
      }
      // ПLR9-230: dropped/foreign больше total — не факт.
      if (
        info.total != null &&
        ((info.dropped != null && info.dropped > info.total) ||
          (info.foreign != null && info.foreign > info.total))
      ) {
        if (info.dropped != null && info.dropped > info.total) info.dropped = null;
        if (info.foreign != null && info.foreign > info.total) info.foreign = null;
        inconsistent = true;
      }
      if (info.count != null && info.total != null && info.count !== info.total) {
        info.count = null;
        inconsistent = true;
      }
      if (
        info.firstDate &&
        info.lastDate &&
        snapshotDayMs(info.firstDate) > snapshotDayMs(info.lastDate)
      ) {
        info.firstDate = null;
        info.lastDate = null;
        inconsistent = true;
      }
      if (info.ageDays != null && info.lastDate) {
        const todayMs = Math.floor(Date.now() / 86400000) * 86400000;
        const expected = Math.round((todayMs - snapshotDayMs(info.lastDate)) / 86400000);
        if (Math.abs(info.ageDays - expected) > 1) {
          info.ageDays = null;
          inconsistent = true;
        }
      }
      if (si.ageDays != null && info.ageDays == null) inconsistent = true;
      if (si.serverUpdatedAt != null && info.serverUpdatedAt == null) inconsistent = true;
      if (inconsistent) {
        add(
          'snapshots-info-inconsistent',
          'dynamics.snapshotsInfo',
          'dynamics.snapshotsInfo: несвязная информация о снимках',
        );
      }
      dynamics.snapshotsInfo = info;
    }
  }
  return {
    session,
    daily,
    recentPerf,
    dynamics,
    validateBattleBlock,
  };
}
module.exports = {
  validateSessionDynamics,
};
