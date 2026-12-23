// pm228-session230.js — импорт сессии/целей и честная дельта
// (вынесено из pm228-core.js, фаза 25 BS: 627 строк > 600).
// Дословно; pm228-core.js ре-экспортирует прежний API 1:1.

// П25BY-OB08: распил фазы 25 потерял импорты — периоды/дельты падали
// ReferenceError на известных значениях; strict-* из strict-num230.
const {
  strictCount,
  strictInt,
  strictNum,
  validDateStr,
  strictIsoMs,
  normalizeId,
} = require('./strict-num230.js');
// П28JA-ZQ06 (класс YZ08): кап суммарного урона согласован с капом
// боя продукта 50000 при малом числе боёв, дальше 20000/бой.
// DH0206D17-ZLX13: числовые формы импорта/синка одним каноном
// ('+10', '10.0', '61,5', экспонента; тысячная точка '10.000'
// неоднозначна — не число), как счётчики синка FN01/ZKY01.
function canonNumZLX(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint')
    return v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : null;
  if (
    typeof v !== 'string' ||
    !/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim()) ||
    /^[+-]?0*[1-9]\d*\.000$/.test(v.trim())
  )
    return null;
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function damageCap230(battles) {
  return Math.max(20000 * battles, battles > 0 ? 50000 : 0);
}
// известной формы, иначе блок пропускается целиком (официальная статистика файлом не мутирует — это локальные базы, но мусор в них даёт ложные дельты, поэтому та же честность).
function sanitizeImportedSession(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const numFields = [
    'baseBattles',
    'baseDamage',
    'baseWins',
    'baseLosses', // П25CU-QN03 база поражений переживает импорт
    'baseDraws' /* DH1829D16-ZGP06 база ничьих как остальные исходы */,
    'battles',
    'damage',
    'wins',
    'losses', // П27FD-VW07: собственная экспортная форма sessionStats не теряет поражения
    'draws', // П27FD-VW07: и ничьи
    'baseFrags',
    'baseXp',
    'baseSpotted',
    'baseHits',
    'baseShots',
    'baseSurvived',
    'baseBattleTime',
    'baseDroppedCapture',
  ];
  const out = {};
  for (const f of numFields) {
    // JV10-230: одно чтение поля; бросающий геттер — отказ блока.
    let val;
    try {
      val = v[f];
    } catch (_e) {
      return null;
    }
    if (val == null) continue;
    // DH0206D17-ZLX13 sweep: счётчик импорта строкой — тот же факт,
    // в блок едет каноническое число, не строка.
    const canonVal = canonNumZLX(val);
    if (strictCount(canonVal) == null) return null;
    out[f] = canonVal + 0;
  }
  const pairOk = (a, b) => out[a] == null || out[b] == null || out[a] <= out[b];
  // ПDO18-230: числитель без знаменателя физический кап не проверяет (damage=1e12 без battles, baseFrags без baseBattles проходили). Ненулевой счётчик при отсутствующем/нулевом знаменателе — отказ.
  for (const [num, den] of [
    ['wins', 'battles'],
    ['losses', 'battles'], // П27FD-VW07
    ['draws', 'battles'], // П27FD-VW07
    ['damage', 'battles'],
    ['baseWins', 'baseBattles'],
    ['baseLosses', 'baseBattles'],
    ['baseDraws', 'baseBattles'] /* DH1829D16-ZGP06 */,
    ['baseDamage', 'baseBattles'],
    ['baseFrags', 'baseBattles'],
    ['baseSurvived', 'baseBattles'],
    ['baseXp', 'baseBattles'],
    ['baseSpotted', 'baseBattles'],
    ['baseBattleTime', 'baseBattles'],
    ['baseDroppedCapture', 'baseBattles'],
    ['baseShots', 'baseBattles'], // П28OM28DH-OM02 выстрелы без базы боёв — числитель без знаменателя
    ['baseHits', 'baseShots'],
  ]) {
    if (out[num] != null && out[num] > 0 && (out[den] == null || out[den] === 0)) return null;
  }
  if (!pairOk('wins', 'battles')) return null;
  // П27FD-VW07: поражения/ничьи в пределах боёв и вместе с победами не
  // превышают бои; невозможные значения отклоняют блок целиком, а не
  // теряются молча (losses=99 при 5 боях).
  if (!pairOk('losses', 'battles') || !pairOk('draws', 'battles')) return null;
  if (
    out.battles != null &&
    (out.wins || 0) + (out.losses || 0) + (out.draws || 0) > out.battles &&
    (out.losses != null || out.draws != null)
  )
    return null;
  // П25CD-OQ01 (P1, остаток CM21): base* — карьерная база на начало
  // сессии, battles/wins/damage — бои самой сессии. Сравнивать базу с
  // сессией нельзя: у ветерана baseBattles=29000 при battles=5, и
  // собственная сессия отклонялась как битая. База сверяется только
  // внутри себя (baseWins<=baseBattles и капы ниже), сессия — внутри
  // себя (wins<=battles, кап урона ниже).
  // CM23: физический кап урона на бой.
  if (out.damage != null && out.battles != null && out.damage > damageCap230(out.battles))
    return null;
  if (
    out.baseDamage != null &&
    out.baseBattles != null &&
    out.baseDamage > damageCap230(out.baseBattles)
  )
    return null;
  if (Object.values(out).some((v) => typeof v === 'number' && v > 1e12)) return null;
  // П29QD29-QD06: единый кап боёв импорта exe=web 1e6 (сессия и база).
  if ((out.battles || 0) > 1000000 || (out.baseBattles || 0) > 1000000) return null;
  if (!pairOk('baseWins', 'baseBattles')) return null;
  if (!pairOk('baseLosses', 'baseBattles')) return null; // П25CU-QN03
  if (!pairOk('baseDraws', 'baseBattles')) return null; /* DH1829D16-ZGP06 */
  if (
    out.baseBattles != null &&
    (out.baseLosses != null || out.baseDraws != null) &&
    (out.baseWins || 0) + (out.baseLosses || 0) + (out.baseDraws || 0) > out.baseBattles
  )
    return null; /* DH1829D16-ZGP06 сумма исходов базы */
  if (!pairOk('baseHits', 'baseShots')) return null;
  if (!pairOk('baseSurvived', 'baseBattles')) return null;
  if (out.baseFrags != null && out.baseBattles != null && out.baseFrags > 14 * out.baseBattles)
    /* DH1749D16-ZGB10 физический кап продукта — 14 фрагов за бой */
    return null;
  // ES13: физические капы остальных базовых счётчиков на бой.
  for (const [field, perBattle] of [
    ['baseXp', 10000],
    ['baseSpotted', 14] /* DH1749D16-ZGB10 обнаруженных до 14 за бой */,
    ['baseBattleTime', 900],
    ['baseDroppedCapture', 100],
    ['baseHits', 500],
    ['baseShots', 500],
  ]) {
    if (out[field] != null && out.baseBattles != null && out[field] > perBattle * out.baseBattles)
      return null;
  }
  let startedAtRaw;
  try {
    startedAtRaw = v.startedAt;
  } catch (_e) {
    return null;
  }
  if (typeof startedAtRaw !== 'string') return null;
  // LI10-230: сессия без счётчиков боёв и дата не-ISO ('Jan 1 2020') — мусор импорта, не сессия. CM22: 2026-02-31 не катится в март.
  if (out.battles == null && out.baseBattles == null) return null;
  // П27FD-VW08 (остаток VQ04/NZ02): наивное время без зоны отклоняется,
  // как в strictIsoMs: момент не зависит от часового пояса процесса.
  // Date-only по-прежнему допустим (полночь UTC детерминирована).
  const startedMs = strictIsoMs(startedAtRaw.trim());
  // FY05-230: сессия из 1970 (до Blitz) — битые часы/мусор импорта.
  if (
    !Number.isFinite(startedMs) ||
    startedMs < Date.UTC(2014, 0, 1) ||
    startedMs > Date.now() + 5 * 60 * 1000
  )
    return null;
  out.startedAt = new Date(startedMs).toISOString();
  // П27FD-VW07: идентичность владельца собственной экспортной формы
  // сохраняется канонично (изоляция между аккаунтами при выравнивании);
  // битая идентичность отклоняет блок, отсутствие — legacy без владельца.
  // Все формы владельца и региона одним каноном: чужая сессия не
  // становится legacy без владельца, конфликт форм отклоняет блок.
  let ownerRaws;
  let regionRaws;
  try {
    ownerRaws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => v[k]);
    regionRaws = ['region', 'ownerRegion', 'owner_region'].map((k) => v[k]);
  } catch (_e) {
    return null;
  }
  const ownerGiven = ownerRaws.filter((x) => x != null && x !== '');
  if (ownerGiven.length) {
    const ids = ownerGiven.map((x) => normalizeId(x));
    if (ids.some((x) => x == null) || new Set(ids).size > 1) return null;
    out.accountId = ids[0];
  }
  const regionGiven = regionRaws.filter(
    (x) => x != null && !(typeof x === 'string' && x.trim() === ''),
  );
  if (regionGiven.length) {
    const regs = regionGiven.map((x) =>
      typeof x === 'string' ? x.trim().toLowerCase().replace(/^com$/, 'na') : null,
    );
    if (
      regs.some((x) => !x || !['eu', 'na', 'asia', 'ru'].includes(x) /* DH1906D16-ZHE01 */) ||
      new Set(regs).size > 1
    )
      return null;
    out.region = regs[0];
  }
  let gameDayRaw;
  try {
    gameDayRaw = v.gameDay;
  } catch (_e) {
    return null;
  }
  if (gameDayRaw != null) {
    if (!validDateStr(gameDayRaw)) return null;
    // ПDH0346D16-UN08: граница «не дальше завтра» — по местному
    // календарному дню, не UTC-завтра: в UTC-12 вечером gameDay через
    // два местных дня не валидный день сессии.
    const localTomorrowUN08 = (() => {
      const d = new Date();
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      return (
        t.getFullYear() +
        '-' +
        String(t.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(t.getDate()).padStart(2, '0')
      );
    })();
    if (gameDayRaw > localTomorrowUN08) return null;
    // ES12: gameDay согласован с startedAt (допуск день на часовой пояс/час сброса), а не «2020 + сегодня».
    const startedDay = new Date(startedMs).toISOString().slice(0, 10);
    const diffDays = Math.abs(Date.parse(gameDayRaw) - Date.parse(startedDay)) / 86400000;
    if (!(diffDays <= 1)) return null;
    out.gameDay = gameDayRaw;
  }
  return out;
}
function sanitizeImportedDailyGoals(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null; // ПDH0246D16-TV08 массив — не объект целей
  let b;
  let w;
  try {
    b = v.targetBattles === undefined ? 0 : strictInt(canonNumZLX(v.targetBattles)); // П29RO29-RO06 одна половина legacy — вторая 0, как нулевая пара; DH2114D16-ZIS08 + DH0206D17-ZLX13 формы чисел цели
    w =
      v.targetWinrate === undefined
        ? 0
        : strictNum(canonNumZLX(v.targetWinrate)); /* DH2114D16-ZIS08 + DH0206D17-ZLX13 */
  } catch (_e) {
    return null; // JV10-230
  }
  if (b == null || b < 0 || b > 100000) return null; // ПDH0846-BX08 кап как валидатор
  if (w == null || w < 0 || w > 100) return null;
  return { targetBattles: b, targetWinrate: w };
}

// ---------- clamp'ы П5: честная дельта вместо clamp ----------
// Дельта счётчиков: отрицательная или победы > боёв — противоречие источников (устаревшая база/правка WG). Значение не подрезается: производные null («—» в UI) + флаг contradiction с причиной.
function honestDelta(cur, base) {
  if (cur == null || base == null) return { value: null, contradiction: false };
  const c = strictCount(canonNumZLX(cur)); /* DH0206D17-ZLX13 sweep */
  const b = strictCount(canonNumZLX(base));
  if (c == null || b == null) return { value: null, contradiction: true, reason: 'не счётчик' };
  const d = c - b;
  if (d < 0) return { value: null, contradiction: true, reason: 'счётчик уменьшился' };
  return { value: d, contradiction: false };
}
function deltaView(cur, base) {
  // П28OM28DH-OM07: бросающий геттер — NaN в honestDelta (противоречие), не исключение.
  const get = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return NaN;
    }
  };
  const b = honestDelta(get(cur, 'battles'), get(base, 'battles'));
  const w = honestDelta(get(cur, 'wins'), get(base, 'wins'));
  const lZCG = honestDelta(get(cur, 'losses'), get(base, 'losses'));
  const drZCG = honestDelta(get(cur, 'draws'), get(base, 'draws'));
  const dmg = honestDelta(get(cur, 'damage'), get(base, 'damage'));
  let contradiction =
    b.contradiction ||
    w.contradiction ||
    lZCG.contradiction ||
    drZCG.contradiction ||
    dmg.contradiction; /* DH1206D16-ZCG05 поражения/ничьи дельты — счётчики как победы */
  let wins = w.value;
  let damage = dmg.value;
  const srcPairZB06 = (o) => {
    const bb = strictCount(canonNumZLX(get(o, 'battles')));
    const ww = strictCount(canonNumZLX(get(o, 'wins')));
    const dd = strictCount(canonNumZLX(get(o, 'damage')));
    const ll = strictCount(canonNumZLX(get(o, 'losses')));
    const dr = strictCount(canonNumZLX(get(o, 'draws'))); /* DH0206D17-ZLX13 sweep */
    const outcomeBad =
      bb != null &&
      ((get(o, 'losses') != null && get(o, 'losses') !== '' && ll == null) ||
        (get(o, 'draws') != null && get(o, 'draws') !== '' && dr == null) ||
        (ww || 0) + (ll || 0) + (dr || 0) > bb);
    return {
      winsBad: bb != null && ww != null && ww > bb,
      outcomeBad,
      damageBad: bb != null && dd != null && dd > damageCap230(bb),
    };
  }; /* DH1206D16-ZCG05 совместный кап исходов источника */
  const curSrcZB06 = srcPairZB06(cur);
  const baseSrcZB06 = srcPairZB06(base);
  if (curSrcZB06.winsBad || baseSrcZB06.winsBad) {
    contradiction = true;
    wins = null;
  } /* ПDH0806D16-ZB06 невозможный источник (побед больше боёв) — противоречие, правдоподобная дельта не публикуется */
  if (curSrcZB06.outcomeBad || baseSrcZB06.outcomeBad) {
    contradiction = true;
    wins = null;
  } /* DH1206D16-ZCG05 wins+losses+draws источника больше его боёв */
  if (curSrcZB06.damageBad || baseSrcZB06.damageBad) {
    contradiction = true;
    damage = null;
  } /* ПDH0806D16-ZB06 sweep: урон источника выше физического капа его боёв */
  if (wins != null && b.value != null && wins > b.value) {
    contradiction = true;
    wins = null;
  }
  if (
    b.value != null &&
    (wins || 0) + (lZCG.value || 0) + (drZCG.value || 0) > b.value &&
    (lZCG.value != null || drZCG.value != null)
  ) {
    contradiction = true;
    wins = null;
  } /* DH1206D16-ZCG05 +1 бой не может дать победу и поражение одновременно */
  // 0 боёв при уроне/победах — противоречие, а не тихий 0.
  if (b.value === 0 && ((wins != null && wins > 0) || (damage != null && damage > 0))) {
    contradiction = true;
    wins = wins === 0 ? wins : null;
    damage = damage === 0 ? damage : null;
  }
  // Боёв дельта невозможна — зависимые победы/урон тоже скрыты, а не показаны частично поверх противоречия. LI09-230: и отсутствующая дельта боёв скрывает зависимые цифры.
  if (b.contradiction || b.value == null) {
    wins = null;
    damage = null;
  }
  const battles = b.value;
  // ПCZ2-230: средний урон выше физического потолка — противоречие, а не цифра 99 820 000 из битого счётчика.
  if (battles && damage != null && damage > damageCap230(battles)) {
    // П28JA-ZQ06/YZ08
    contradiction = true;
    damage = null;
  }
  return {
    battles: battles,
    wins: wins,
    damage: damage,
    // П27HI-ZB11: точная дробь без округления — toFixed(4) пересекал
    // границу цвета 60% (59,99996 -> ровно 60); показ округляет pct().
    winrate: battles && wins != null ? (100 * wins) / battles : null,
    avgDamage:
      battles && damage != null
        ? Math.round(damage / battles) === 0 && damage > 0
          ? Number((damage / battles).toPrecision(2))
          : Math.round(damage / battles)
        : null /* DH1814D16-ZGJ03 */,
    contradiction: contradiction,
    note: contradiction ? 'Цифры источников расходятся — значение скрыто, а не подогнано.' : null,
  };
}

module.exports = { sanitizeImportedSession, sanitizeImportedDailyGoals, honestDelta, deltaView };
