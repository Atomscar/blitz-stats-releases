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
  // ПФАЗ230: 1e308 — целое, но невозможный счётчик: суммы totalBattles
  // переполнялись в Infinity; safe-integer — честная граница.
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && Number.isSafeInteger(x)
    ? x
    : null;
}
function nonNeg(x) {
  return num(x);
}
// Валидный accountId: положительный safe-integer или каноническая
// строка цифр (store мог сохранить строкой). NaN/'abc'/0 — не владелец.
function validAccountId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v)) return v;
  return null;
}
function sameAccount(src, accountId) {
  const a = src && typeof src === 'object' ? validAccountId(src.accountId) : null;
  const b = validAccountId(accountId);
  return a != null && b != null && String(a) === String(b);
}
// ПФАЗ230: эхо входа наружу не несёт NaN/Infinity и __proto__-ключей:
// битый store не должен возвращаться вызывающему как «данные».
function cleanEcho(v, depth) {
  // Легитимных чисел карьеры/пола выше 1e15 нет (счётчики, epoch-ms);
  // 1e308 в любом поле — битый store, null, а не цифра в UI.
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= 1e15 ? v : null;
  if (!v || typeof v !== 'object') return v;
  if (depth > 20) return null;
  if (Array.isArray(v)) return v.map((x) => cleanEcho(x, depth + 1));
  const out = {};
  for (const k of Object.keys(v)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = cleanEcho(v[k], depth + 1);
  }
  return out;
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
function sanitizeCounters(out) {
  // ПГ-ЦИФ230: невозможное не персистится в пол: победы/поражения/
  // выжившие больше боёв — null, не clamp и не факт.
  const dropGt = (k, base) => {
    if (out[k] != null && out[base] != null && out[k] > out[base]) out[k] = null;
  };
  dropGt('wins', 'regularBattles');
  dropGt('losses', 'regularBattles');
  dropGt('survived', 'regularBattles');
  dropGt('ratedWins', 'ratedBattles');
  dropGt('ratedLosses', 'ratedBattles');
  if (
    out.wins != null &&
    out.losses != null &&
    out.regularBattles != null &&
    out.wins + out.losses > out.regularBattles
  ) {
    out.wins = null;
    out.losses = null;
  }
  if (
    out.ratedWins != null &&
    out.ratedLosses != null &&
    out.ratedBattles != null &&
    out.ratedWins + out.ratedLosses > out.ratedBattles
  ) {
    out.ratedWins = null;
    out.ratedLosses = null;
  }
  // ПАГ4-230: капы на бой — Frankenstein-пол из другой эпохи
  // (damage/xp/frags при малом числе боёв) не даёт avgDamage=1e6.
  const capPerBattle = (k, base, cap) => {
    if (out[k] == null || out[base] == null) return;
    if (out[base] === 0 ? out[k] > 0 : out[k] / out[base] > cap) out[k] = null;
  };
  capPerBattle('damageDealt', 'regularBattles', 20000);
  capPerBattle('damageReceived', 'regularBattles', 20000);
  capPerBattle('xp', 'regularBattles', 10000);
  capPerBattle('frags', 'regularBattles', 7);
  capPerBattle('ratedDamageDealt', 'ratedBattles', 20000);
  return out;
}
function careerCounters(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  let any = false;
  for (const k of FLOOR_KEYS) {
    const v = nonNeg(c[k]);
    out[k] = v;
    if (v != null) any = true;
  }
  return any ? sanitizeCounters(out) : null;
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
  return sanitizeCounters(out);
}

// Применяет пол к карьере. opts: { prev, floor, serverCareer, accountId }.
// Возвращает { career, floor }: карьера с поднятыми счётчиками и
// обновлённый пол (с accountId). Пол чужого аккаунта не применяется.
function applyCareerFloor(career, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  if (!career || typeof career !== 'object' || Array.isArray(career)) {
    return {
      career: null,
      floor: o.floor && typeof o.floor === 'object' ? cleanEcho(o.floor, 0) : null,
    };
  }
  const accountId =
    validAccountId(career.accountId) != null
      ? validAccountId(career.accountId)
      : validAccountId(o.accountId);
  // ПКФ229 identity-fencing: источник пола — только при точном
  // совпадении accountId; неизвестный владелец != совпадение.
  const storedRaw = o.floor && typeof o.floor === 'object' ? o.floor : null;
  const stored = sameAccount(storedRaw, accountId) ? storedRaw : null;
  const prevOwn = sameAccount(o.prev, accountId) ? o.prev : null;
  const serverOwn = sameAccount(o.serverCareer, accountId) ? o.serverCareer : null;
  let floor = mergeCareerFloor(stored, careerCounters(prevOwn));
  floor = mergeCareerFloor(floor, careerCounters(serverOwn));
  const c = cleanEcho(career, 0);
  if (accountId != null) c.accountId = accountId;
  else if ('accountId' in c) c.accountId = null;
  const floorNum = (k) => (floor && floor[k] != null ? floor[k] : null);
  const liveNum = (k) => nonNeg(c[k]);

  // Рейтинговая группа — целиком с пола, если живой сезон сбросился
  // (живые rated ниже пола). Производные — из итоговых значений.
  const liveRated = liveNum('ratedBattles') || 0;
  const floorRated = floorNum('ratedBattles') || 0;
  // ПРЕЗ-230 (AG-C05 vs unit C4): равные бои, но победы/поражения/урон
  // пола ВЫШЕ живых — живые счётчики регрессировали при том же числе
  // боёв (wins внутри сезона не убывают: 90→10 при 100 боях — глюк
  // API или новый сезон, догнавший пол по боям). Философия модуля —
  // счётчики только растут (для regular пол побеждает всегда);
  // оставлять живое при равном battles значило: карьера показывает
  // 10, пол навсегда держит 90 и воскрешает их при следующем сбросе.
  // Поэтому группа целиком с пола и в этом случае. Равные бои и живые
  // счётчики не ниже пола — живой сезон, rated остаётся живым.
  // Триггер — именно победы: поражения при росте побед закономерно
  // падают (равные бои), это коррекция вверх, а не регрессия.
  const floorRatedWins = floorNum('ratedWins');
  const liveRatedWins = liveNum('ratedWins');
  const ratedRegressed =
    floorRated === liveRated &&
    floorRated > 0 &&
    floorRatedWins != null &&
    (liveRatedWins == null || floorRatedWins > liveRatedWins);
  if (floorRated > liveRated || ratedRegressed) {
    // Группа целиком с пола: нет побед/урона пола — null, а не цифры
    // живого нового сезона поверх старых боёв (смешанный сезон).
    c.ratedBattles = floorRated;
    const ratedField = (k) => {
      return floorNum(k);
    };
    c.ratedWins = ratedField('ratedWins');
    c.ratedLosses = ratedField('ratedLosses');
    c.ratedDamageDealt = ratedField('ratedDamageDealt');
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
    // ПАГ4-230: survived тоже с пола — иначе survived/survival/deaths
    // говорят три разные вещи после подъёма боёв.
    'survived',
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
  sanitizeCounters(c);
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
  // deaths: живое значение, иначе regular-survived, иначе пол;
  // нет данных — null, не выдуманный 0.
  const survivedLive = liveNum('survived');
  let deaths = liveNum('deaths');
  if (deaths == null && b != null && survivedLive != null && survivedLive <= b) {
    deaths = b - survivedLive;
  }
  if (
    floorNum('regularBattles') != null &&
    floorNum('survived') != null &&
    floorNum('survived') <= floorNum('regularBattles')
  ) {
    const floorDeaths = floorNum('regularBattles') - floorNum('survived');
    deaths = deaths == null ? floorDeaths : Math.max(deaths, floorDeaths);
  }
  // ПАГ4-230: deaths>battles невозможно; при известном survived
  // deaths пересчитывается, а не теряется в null.
  if (deaths != null && b != null && deaths > b) {
    deaths = survivedLive != null && survivedLive <= b ? b - survivedLive : null;
  }
  c.deaths = deaths;
  c.destructionRatio =
    deaths != null && deaths > 0 && frags != null ? +(frags / deaths).toFixed(2) : null;
  // Выживаемость — только если обычные счётчики поднимались с пола
  // (иначе живое значение свежее серверного).
  if (regFloored && floorNum('survived') != null && b) {
    c.survival = floorNum('survived') <= b ? +((100 * floorNum('survived')) / b).toFixed(2) : null;
  }
  // ПАГ4-230: процентные passthrough-поля валидируются: survival=150
  // и hitRate=200 — не данные, а null (винрейт пересчитывается выше).
  for (const k of ['survival', 'hitRate']) {
    if (k in c) {
      c[k] =
        typeof c[k] === 'number' && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 100 ? c[k] : null;
    }
  }

  // Турниры: максимум из пола, прошлой карьеры и живой (живая всегда
  // null — API не публикует). Нет нигде — честный null.
  const tourCandidates = [floorNum('tournamentBattles')];
  const prevC = careerCounters(prevOwn);
  if (prevC) tourCandidates.push(prevC.tournamentBattles);
  tourCandidates.push(liveNum('tournamentBattles'));
  const tourVals = tourCandidates.filter((v) => v != null);
  c.tournamentBattles = tourVals.length ? Math.max.apply(null, tourVals) : null;

  // Итог: обычные + рейтинг + турниры (турниры null = без турниров).
  // Обычные неизвестны, а другие известны — итог неизвестен, не
  // частичная сумма под видом тотала.
  const regTotal = liveNum('regularBattles');
  const ratedTotal = liveNum('ratedBattles');
  const tourTotal = liveNum('tournamentBattles');
  // ПАГ4-230: все составляющие неизвестны — total null, а не 0 боёв.
  c.totalBattles = regTotal == null ? null : regTotal + (ratedTotal || 0) + (tourTotal || 0);

  const newFloor = mergeCareerFloor(floor, careerCounters(c));
  const ownFloor =
    newFloor && accountId != null ? Object.assign({ accountId: accountId }, newFloor) : null;
  // ПАГ4-230: чужой пол не применяется и НЕ возвращается как текущий
  // (guardCareer записал бы его обратно и собственный пол нового
  // аккаунта никогда не возник бы). Чужой возвращается отдельно
  // (foreignFloor) — wiring хранит полы по аккаунтам. Владелец
  // текущего аккаунта неизвестен — чужой пол сохраняем как есть.
  if (storedRaw && !stored) {
    if (accountId != null) {
      return {
        career: c,
        floor: ownFloor || { accountId: accountId },
        foreignFloor: cleanEcho(storedRaw, 0),
      };
    }
    return { career: c, floor: cleanEcho(storedRaw, 0) };
  }
  return { career: c, floor: ownFloor };
}

module.exports = {
  FLOOR_KEYS: FLOOR_KEYS,
  careerCounters: careerCounters,
  mergeCareerFloor: mergeCareerFloor,
  applyCareerFloor: applyCareerFloor,
};
