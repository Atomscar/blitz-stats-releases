// Blitz Stats — high-water mark для карьеры (2.2.7, баги K + D2).
// Проблема: buildCareer() суммировал сырые сезонные rating.battles
// в totalBattles, а три места записи карьеры перезаписывали store.career
// целиком. При сбросе рейтингового сезона total падал 39 071 → 32 178,
// а турниры (2 969 боёв) вообще не учитывались — WG API их не публикует.
// Источник турниров — серверный снимок snapshots/<id>.json, раздел career
// (см. cleanCareer в server-snapshots.js).
//
// Механизм: пол (floor) — максимум по каждому счётчику за всё время.
// Пол хранится в store.careerFloor (персистентен, работает офлайн) и
// обновляется из трёх источников: прошлой карьеры, серверного снимка
// и свежей карьеры. Счётчики только растут; производные (винрейт,
// средний урон, totalBattles) пересчитываются из итоговых счётчиков.
// totalBattles = regular + rated + tournament; tournamentBattles null,
// если нигде нет данных — честное «без турниров», а не 0.
//
// Чистый модуль без Electron и DOM: тестируется в обычном node
// (см. tools/career-floor.test.cjs).

function num(x) {
  // ПКФ229: строгий счётчик — только целое число >= 0. Строка/bool/
  // дробь/NaN — не данные (null), а не 0 и не «почти число».
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : null;
}
function nonNeg(x) {
  return num(x);
}
function sameAccount(src, accountId) {
  return !!(
    src &&
    typeof src === 'object' &&
    src.accountId != null &&
    accountId != null &&
    String(src.accountId) === String(accountId)
  );
}

// Счётчики, которые только растут (lifetime) — для пола. survived —
// число выживших боёв (для пересчёта выживаемости, когда обычные
// счётчики пришлось поднять с пола).
const FLOOR_KEYS = [
  'regularBattles',
  'wins',
  'losses',
  'damageDealt',
  'damageReceived',
  'xp',
  'frags',
  'survived',
  'ratedBattles',
  'ratedWins',
  'ratedLosses',
  'ratedDamageDealt',
  'tournamentBattles',
];

// Вытаскивает счётчики пола из карьеры (buildCareer или серверный
// career). null — если ни одного счётчика нет.
function careerCounters(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  let any = false;
  for (const k of FLOOR_KEYS) {
    const v = nonNeg(c[k]);
    out[k] = v;
    if (v != null) any = true;
  }
  return any ? out : null;
}

// Слияние двух полов: максимум по каждому счётчику. Ключи, которых нет
// ни в одном из полов, не попадают в результат. Входы не мутируются.
function mergeCareerFloor(a, b) {
  // ПКФ229: санитизация обоих входов — мусор store не отравляет пол.
  const ca = careerCounters(a);
  const cb = careerCounters(b);
  if (!ca) return cb;
  if (!cb) return ca;
  const out = {};
  for (const k of FLOOR_KEYS) {
    const av = ca[k];
    const bv = cb[k];
    if (av == null && bv == null) continue;
    out[k] = av == null ? bv : bv == null ? av : Math.max(av, bv);
  }
  return out;
}

// Применяет пол к карьере. opts: { prev, floor, serverCareer, accountId }.
// Возвращает { career, floor }: карьера с поднятыми счётчиками и
// обновлённый пол (с accountId). Пол чужого аккаунта не применяется.
function applyCareerFloor(career, opts) {
  const o = opts || {};
  if (!career || typeof career !== 'object') return { career: career, floor: o.floor || null };
  const accountId =
    career.accountId != null ? career.accountId : o.accountId != null ? o.accountId : null;
  // ПКФ229 identity-fencing: источник пола — только при точном
  // совпадении accountId; неизвестный владелец != совпадение.
  const storedRaw = o.floor && typeof o.floor === 'object' ? o.floor : null;
  const stored = sameAccount(storedRaw, accountId) ? storedRaw : null;
  const prevOwn = sameAccount(o.prev, accountId) ? o.prev : null;
  const serverOwn = sameAccount(o.serverCareer, accountId) ? o.serverCareer : null;
  let floor = mergeCareerFloor(stored, careerCounters(prevOwn));
  floor = mergeCareerFloor(floor, careerCounters(serverOwn));
  const c = Object.assign({}, career);
  const floorNum = (k) => (floor && floor[k] != null ? floor[k] : null);
  const liveNum = (k) => nonNeg(c[k]);

  // Рейтинговая группа — целиком с пола, если живой сезон сбросился
  // (живые rated ниже пола). Производные — из итоговых значений.
  const liveRated = liveNum('ratedBattles') || 0;
  const floorRated = floorNum('ratedBattles') || 0;
  if (floorRated > liveRated) {
    c.ratedBattles = floorRated;
    c.ratedWins = floorNum('ratedWins') != null ? floorNum('ratedWins') : liveNum('ratedWins');
    c.ratedLosses =
      floorNum('ratedLosses') != null ? floorNum('ratedLosses') : liveNum('ratedLosses');
    c.ratedDamageDealt =
      floorNum('ratedDamageDealt') != null
        ? floorNum('ratedDamageDealt')
        : liveNum('ratedDamageDealt');
    c.ratedWinrate =
      c.ratedBattles && c.ratedWins != null && c.ratedWins <= c.ratedBattles
        ? +((100 * c.ratedWins) / c.ratedBattles).toFixed(2)
        : null;
    c.ratedAvgDamage =
      c.ratedBattles && c.ratedDamageDealt != null
        ? Math.round(c.ratedDamageDealt / c.ratedBattles)
        : null;
  }

  // Обычные бои — максимум по каждому счётчику (страховка: lifetime
  // только растёт, на практике живой всегда выше пола).
  let regFloored = false;
  for (const k of [
    'regularBattles',
    'wins',
    'losses',
    'damageDealt',
    'damageReceived',
    'xp',
    'frags',
  ]) {
    const fv = floorNum(k);
    if (fv != null && (liveNum(k) || 0) < fv) {
      c[k] = fv;
      regFloored = true;
    }
  }
  // Производные обычных боёв — пересчёт из итоговых счётчиков
  // (та же арифметика, что в buildCareer, поэтому без пола значения
  // совпадают один в один).
  // ПКФ229: битые живые счётчики — null в выводе, отсутствующий
  // числитель — null в производной, wins>battles — null, не 150%.
  for (const k of FLOOR_KEYS) {
    if (k in c) c[k] = liveNum(k);
  }
  const b = liveNum('regularBattles');
  const wins = liveNum('wins');
  const dmg = liveNum('damageDealt');
  const dmgIn = liveNum('damageReceived');
  const xp = liveNum('xp');
  const frags = liveNum('frags');
  c.winrate = b && wins != null && wins <= b ? +((100 * wins) / b).toFixed(2) : null;
  c.avgDamage = b && dmg != null ? Math.round(dmg / b) : null;
  c.avgXp = b && xp != null ? Math.round(xp / b) : null;
  c.damageRatio = dmgIn && dmg != null ? +(dmg / dmgIn).toFixed(2) : null;
  c.fragsPerBattle = b && frags != null ? +(frags / b).toFixed(2) : null;
  // deaths: максимум живого и пола (пол: regular - survived).
  let deaths = liveNum('deaths') || 0;
  if (floorNum('regularBattles') != null && floorNum('survived') != null) {
    deaths = Math.max(deaths, floorNum('regularBattles') - floorNum('survived'));
  }
  c.deaths = deaths;
  c.destructionRatio = deaths > 0 && frags != null ? +(frags / deaths).toFixed(2) : null;
  // Выживаемость — только если обычные счётчики поднимались с пола
  // (иначе живое значение свежее серверного).
  if (regFloored && floorNum('survived') != null && b) {
    c.survival = floorNum('survived') <= b ? +((100 * floorNum('survived')) / b).toFixed(2) : null;
  }

  // Турниры: максимум из пола, прошлой карьеры и живой (живая всегда
  // null — API не публикует). Нет нигде — честный null.
  const tourCandidates = [floorNum('tournamentBattles')];
  const prevC = careerCounters(prevOwn);
  if (prevC) tourCandidates.push(prevC.tournamentBattles);
  tourCandidates.push(liveNum('tournamentBattles'));
  const tourVals = tourCandidates.filter((v) => v != null);
  c.tournamentBattles = tourVals.length ? Math.max.apply(null, tourVals) : null;

  // Итог: обычные + рейтинг + турниры.
  c.totalBattles =
    (liveNum('regularBattles') || 0) +
    (liveNum('ratedBattles') || 0) +
    (liveNum('tournamentBattles') || 0);

  const newFloor = mergeCareerFloor(floor, careerCounters(c));
  // Чужой/неизвестный пол не переписываем и владельца не теряем.
  if (storedRaw && !stored) return { career: c, floor: storedRaw };
  return {
    career: c,
    floor: newFloor && accountId != null ? Object.assign({ accountId: accountId }, newFloor) : null,
  };
}

module.exports = {
  FLOOR_KEYS: FLOOR_KEYS,
  careerCounters: careerCounters,
  mergeCareerFloor: mergeCareerFloor,
  applyCareerFloor: applyCareerFloor,
};
