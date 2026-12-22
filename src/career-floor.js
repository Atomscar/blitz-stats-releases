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

// Распил 24 (2.3.0): счётчики/эхо/слияние — в career-floor-core.js; здесь applyCareerFloor.
const {
  nonNeg,
  roundRatio,
  pctOf,
  ownerCanonCF,
  regionCanonCF,
  sameAccount,
  CAREER_ECHO_KEYS,
  cleanEcho,
  cleanFloorEcho,
  FLOOR_KEYS,
  sanitizeCounters,
  careerCounters,
  mergeCareerFloor,
  noteLoadedTournaments,
  loadedTournaments,
  noteRawRatedSeason,
  clearLoadedCareerMaps232,
} = require('./career-floor-core.js');
// Применяет пол к карьере. opts: { prev, floor, serverCareer, accountId }. Возвращает { career, floor }: карьера с поднятыми счётчиками и обновлённый пол (с accountId). Пол чужого
// аккаунта не применяется.
function applyCareerFloor(career, opts) {
  // ПDV6-230: снимок opts по полям — бросающий геттер (floor/prev/…)
  // даёт null по полю, а не роняет применение пола.
  const o = {};
  if (opts && typeof opts === 'object') {
    for (const k of [
      'prev',
      'floor',
      'serverCareer',
      'accountId',
      'account_id',
      'ownerAccountId',
      'owner_account_id',
      'tournaments',
      'region',
      'ownerRegion',
      'owner_region',
    ]) {
      /* DH1829D16-ZGP03 все формы владельца opts */
      try {
        o[k] = opts[k];
      } catch (e) {
        o[k] = null;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
  }
  if (!career || typeof career !== 'object' || Array.isArray(career)) {
    return {
      career: null,
      floor: o.floor && typeof o.floor === 'object' ? cleanFloorEcho(o.floor) : null,
    };
  }
  let careerOwner = { given: false, key: null, conflict: false };
  try {
    careerOwner = ownerCanonCF(career); /* DH1829D16-ZGP03 */
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    careerOwner = { given: true, key: null, conflict: true };
  }
  const optsOwner = ownerCanonCF(o);
  const unchangedFloor = () =>
    o.floor && typeof o.floor === 'object' ? cleanFloorEcho(o.floor) : null;
  // Фаза31 unit-триаж: воздержание (конфликт/чужой пол) не возвращает
  // сырую карьеру — NaN/Infinity/секреты входа эхоились наружу в обход
  // cleanEcho. Карьера отдаётся тем же белым эхом, владелец — только
  // валидный канон самой карьеры, иначе null.
  const unchangedCareer = () => {
    const c = cleanEcho(career) || {};
    if ('accountId' in c) c.accountId = careerOwner.key != null ? careerOwner.key : null;
    return c;
  };
  if (careerOwner.conflict || optsOwner.conflict)
    return {
      career: unchangedCareer(),
      floor: unchangedFloor(),
    }; /* DH1829D16-ZGP03 конфликт владельца — пол не применяется */
  if (careerOwner.key != null && optsOwner.key != null && careerOwner.key !== optsOwner.key)
    return {
      career: unchangedCareer(),
      floor: unchangedFloor(),
    }; /* DH1829D16-ZGP03 чужой пол не применяется, владелец не переписывается */
  const careerAccountId = careerOwner.key;
  const accountId = careerAccountId != null ? careerAccountId : optsOwner.key;
  // ПКФ229 identity-fencing: источник пола — только при точном
  // совпадении accountId; неизвестный владелец != совпадение.
  const storedRaw = o.floor && typeof o.floor === 'object' ? o.floor : null;
  // П29TQ29-TQ01: источник пола — пара ID+регион, не только ID: prev/
  // serverCareer/floor чужого региона того же ID карьеру не поднимают;
  // П21LEG legacy без региона — eu, na/asia не усыновляют.
  const targetRegTQ = regionCanonCF(o).key || regionCanonCF(career).key; /* DH1829D16-ZGP03 */
  // biome-ignore format: компактно (ratchet модуля)
  const regionOkTQ = (src) => { const rc = regionCanonCF(src); // П21LEG
    if (rc.conflict) return false;
    return rc.key ? !targetRegTQ || rc.key === targetRegTQ : !rc.given && (!targetRegTQ || targetRegTQ === 'eu');
  };
  const stored = sameAccount(storedRaw, accountId) && regionOkTQ(storedRaw) ? storedRaw : null;
  const prevOwn = sameAccount(o.prev, accountId) && regionOkTQ(o.prev) ? o.prev : null;
  const serverOwn =
    sameAccount(o.serverCareer, accountId) && regionOkTQ(o.serverCareer) ? o.serverCareer : null;
  // JN35-230: счётчики каждого источника читаются один раз — flip-геттер
  // prev.tournamentBattles не даёт второе значение в турникетах ниже.
  const prevCounters = careerCounters(prevOwn);
  let floor = mergeCareerFloor(careerCounters(stored), prevCounters);
  floor = mergeCareerFloor(floor, careerCounters(serverOwn));
  // FR01-230: турниры из store — источник пола; FR02: сырой сезон ниже.
  const tourSrc = o.tournaments && typeof o.tournaments === 'object' ? o.tournaments : null;
  // biome-ignore format: компактно (лимит модуля 600 строк)
  const floorRegion = regionCanonCF(o).key || regionCanonCF(career).key || (tourSrc ? regionCanonCF(tourSrc).key : null); /* DH1829D16-ZGP03 PZ01 пара ID+регион */
  if (tourSrc && sameAccount(tourSrc, accountId) && regionOkTQ(tourSrc))
    noteLoadedTournaments(accountId, floorRegion, tourSrc.tournamentBattles); /* DH1829D16-ZGP03 */
  const c = cleanEcho(career) || {};
  // ПDV6-230: updatedAt из будущего/битый — не факт, честный null.
  // JN33-230: epoch-секунды нормализуются в мс, как lastBattleTime.
  if ('updatedAt' in c && c.updatedAt != null) {
    const rawT = typeof c.updatedAt === 'number' ? c.updatedAt : Date.parse(c.updatedAt);
    const t = Number.isFinite(rawT) && rawT > 0 && rawT < 1e12 ? rawT * 1000 : rawT;
    if (!Number.isFinite(t) || t < Date.UTC(2010, 0, 1) || t > Date.now() + 24 * 60 * 60 * 1000)
      c.updatedAt = null;
    else if (typeof c.updatedAt === 'number') c.updatedAt = t;
  }
  if (accountId != null) c.accountId = accountId;
  else if ('accountId' in c) c.accountId = null;
  const floorNum = (k) => (floor && floor[k] != null ? floor[k] : null);
  const liveNum = (k) => nonNeg(c[k]);
  // biome-ignore format: компактно (лимит модуля 600 строк)
  { const canonSeasonCnt = (v) => nonNeg(typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v); // числовая строка сезона — тот же счётчик, как калибровка
    const seasonB = canonSeasonCnt(c.ratedBattlesSeason), liveB = liveNum('ratedBattles'), floorB = floorNum('ratedBattles') || 0;
    const rawB = seasonB != null ? seasonB : liveB;
    if (rawB != null) { c.ratedBattlesSeason = rawB; const rawW = canonSeasonCnt(seasonB != null ? c.ratedWinsSeason : c.ratedWins); c.ratedWinsSeason = rawW != null && rawW <= rawB ? rawW : null;
      if (seasonB != null || liveB < floorB) noteRawRatedSeason(accountId, floorRegion, rawB, c.ratedWinsSeason); } }
  // Рейтинговая группа — целиком с пола, если живой сезон сбросился
  // (живые rated ниже пола). Производные — из итоговых значений.
  const liveRated = liveNum('ratedBattles') || 0;
  const floorRated = floorNum('ratedBattles') || 0;
  // ПРЕЗ-230 (AG-C05 vs unit C4): равные бои, но победы/поражения/урон пола ВЫШЕ живых — живые счётчики регрессировали при том же числе боёв (wins внутри сезона не убывают: 90→10 при
  // 100 боях — глюк API или новый сезон, догнавший пол по боям). Философия модуля — счётчики только растут (для regular пол побеждает всегда); оставлять живое при равном battles
  // значило: карьера показывает 10, пол навсегда держит 90 и воскрешает их при следующем сбросе. Поэтому группа целиком с пола и в этом случае. Равные бои и живые счётчики не ниже пола
  // — живой сезон, rated остаётся живым. Триггер — именно победы: поражения при росте побед закономерно падают (равные бои), это коррекция вверх, а не регрессия.
  const floorRatedWins = floorNum('ratedWins');
  const liveRatedWins = liveNum('ratedWins');
  // FC07: при равных боях и победах регрессия losses/damage пола —
  // тоже регрессия (пол воскресил бы их при следующем сбросе).
  const floorRatedLosses = floorNum('ratedLosses');
  const liveRatedLosses = liveNum('ratedLosses');
  const floorRatedDamage = floorNum('ratedDamageDealt');
  const liveRatedDamage = liveNum('ratedDamageDealt');
  const ratedRegressed =
    floorRated === liveRated &&
    floorRated > 0 &&
    floorRatedWins != null &&
    (liveRatedWins == null ||
      floorRatedWins > liveRatedWins ||
      (floorRatedWins === liveRatedWins &&
        ((floorRatedLosses != null &&
          (liveRatedLosses == null || floorRatedLosses > liveRatedLosses)) ||
          (floorRatedDamage != null &&
            (liveRatedDamage == null || floorRatedDamage > liveRatedDamage)))));
  if (floorRated > liveRated || ratedRegressed) {
    // Группа целиком с пола: нет побед/урона пола — null, а не цифры
    // живого нового сезона поверх старых боёв (смешанный сезон).
    c.ratedBattles = floorRated;
    const ratedField = (k) => floorNum(k);
    c.ratedWins = ratedField('ratedWins');
    c.ratedLosses = ratedField('ratedLosses');
    c.ratedDamageDealt = ratedField('ratedDamageDealt');
    c.ratedWinrate = pctOf(c.ratedWins, c.ratedBattles);
    c.ratedAvgDamage =
      c.ratedBattles && c.ratedDamageDealt != null
        ? roundRatio(c.ratedDamageDealt, c.ratedBattles, 1)
        : null;
  }

  // Обычные бои — максимум по каждому счётчику (страховка: lifetime
  // только растёт, на практике живой всегда выше пола).
  let regFloored = false;
  const REG_KEYS = [
    'regularBattles',
    'wins',
    'losses',
    'damageDealt',
    'damageReceived',
    'xp',
    'frags',
    'survived',
  ];
  // FC06: max по счётчикам двух когерентных эпох может дать
  // wins+losses>battles (Frankenstein) — тогда группа целиком из
  // когерентной эпохи с большим числом боёв, как merge (CI34).
  const maxOf = (k) => {
    const fv = floorNum(k);
    const lv = liveNum(k);
    return fv == null ? lv : lv == null ? fv : Math.max(fv, lv);
  };
  const mB = maxOf('regularBattles');
  const mW = maxOf('wins');
  const mL = maxOf('losses');
  const franken = mB != null && mW != null && mL != null && mW + mL > mB && floor != null;
  if (franken) {
    const liveB = liveNum('regularBattles') || 0;
    const floorB = floorNum('regularBattles') || 0;
    const pickFloor =
      floorB !== liveB ? floorB > liveB : (floorNum('wins') || 0) >= (liveNum('wins') || 0);
    for (const k of REG_KEYS) {
      const v = pickFloor ? floorNum(k) : liveNum(k);
      if (v != null) {
        if ((liveNum(k) || 0) < v) regFloored = true;
        c[k] = v;
      } else if (pickFloor) c[k] = null;
    }
  } else {
    for (const k of REG_KEYS) {
      const fv = floorNum(k);
      if (fv != null && (liveNum(k) || 0) < fv) {
        c[k] = fv;
        regFloored = true;
      }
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
  // GJ21-230: сырые hits/shots до sanitize (кап 1e9 срезает 1e12 в
  // null раньше EP11) — присутствующий, но невозможный счётчик обязан
  // обнулить hitRate, а не выглядеть отсутствующим.
  // cleanEcho уже применил sanitize, поэтому сырьё — из входа career.
  let hitsIn = null;
  let shotsIn = null;
  let hitsPresent = false;
  let shotsPresent = false;
  try {
    hitsPresent = 'hits' in career && career.hits != null;
    shotsPresent = 'shots' in career && career.shots != null;
    hitsIn = hitsPresent ? nonNeg(career.hits) : null;
    shotsIn = shotsPresent ? nonNeg(career.shots) : null;
  } catch (e) {
    hitsPresent = true;
    shotsPresent = true;
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  // KT18-230: sanitizeCounters больше не мутирует вход — результат
  // применяется явно, иначе невозможные счётчики остались бы в c.
  Object.assign(c, sanitizeCounters(c));
  const b = liveNum('regularBattles');
  const wins = liveNum('wins');
  const dmg = liveNum('damageDealt');
  const dmgIn = liveNum('damageReceived');
  const xp = liveNum('xp');
  const frags = liveNum('frags');
  c.winrate = pctOf(wins, b);
  c.avgDamage = b && dmg != null ? roundRatio(dmg, b, 1) : null;
  c.avgXp = b && xp != null ? roundRatio(xp, b, 1) : null;
  // QC232: нулевой знаменатель при положительном числителе — лучшее
  // значение (Infinity, показ «∞»), как таблица техники; 0/0 — ноль.
  c.damageRatio =
    dmgIn != null && dmg != null && b
      ? dmgIn === 0
        ? dmg > 0
          ? Infinity
          : 0
        : roundRatio(dmg, dmgIn, 100)
      : null;
  c.fragsPerBattle = b && frags != null ? roundRatio(frags, b, 100) : null;
  // methods36-A D3: кросс-полевые инварианты. Известны battles+survived
  // — deaths и survival ПЕРЕСЧИТЫВАЮТСЯ из счётчиков, passthrough из
  // битого store/снимка (survived=0, survival=99, deaths=5 при 100
  // боях) не публикуется как факт.
  const survivedLive = liveNum('survived');
  let deaths = liveNum('deaths');
  if (b != null && survivedLive != null && survivedLive <= b) {
    deaths = b - survivedLive;
  } else {
    if (
      floorNum('regularBattles') != null &&
      floorNum('survived') != null &&
      floorNum('survived') <= floorNum('regularBattles')
    ) {
      const floorDeaths = floorNum('regularBattles') - floorNum('survived');
      deaths = deaths == null ? floorDeaths : Math.max(deaths, floorDeaths);
    }
    if (deaths != null && b != null && deaths > b) deaths = null;
  }
  c.deaths = deaths;
  c.destructionRatio =
    deaths != null && frags != null && b
      ? deaths === 0
        ? frags > 0
          ? Infinity
          : 0
        : roundRatio(frags, deaths, 100)
      : null; // QC232 как коэф. урона выше
  if (b != null && survivedLive != null && survivedLive <= b) {
    c.survival = b > 0 ? pctOf(survivedLive, b) : null;
  } else if (regFloored && floorNum('survived') != null && b) {
    c.survival = pctOf(floorNum('survived'), b);
  }
  // ПАГ4-230 + methods36-A D3: процентные passthrough-поля валидируются
  // (survival/hitRate/ratedWinrate >100 — null, не факт); ratedWinrate
  // при известных rated-счётчиках пересчитывается, ratedAvgDamage —
  // из урона или валидный диапазон, не passthrough мусора.
  for (const k of ['survival', 'hitRate', 'ratedWinrate']) {
    if (k in c) {
      c[k] =
        typeof c[k] === 'number' && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 100 ? c[k] : null;
    }
  }
  {
    const rb = liveNum('ratedBattles');
    const rw = liveNum('ratedWins');
    if (rb != null && rw != null && rw <= rb) c.ratedWinrate = pctOf(rw, rb);
    else if (rb === 0) c.ratedWinrate = null;
    const rd = liveNum('ratedDamageDealt');
    if (rb != null && rb > 0 && rd != null) c.ratedAvgDamage = roundRatio(rd, rb, 1);
    else if ('ratedAvgDamage' in c) {
      c.ratedAvgDamage =
        typeof c.ratedAvgDamage === 'number' &&
        Number.isFinite(c.ratedAvgDamage) &&
        c.ratedAvgDamage >= 0 &&
        c.ratedAvgDamage <= 50000 /* П29TQ29-TQ02 */
          ? c.ratedAvgDamage
          : null;
    }
  }

  // П29TQ29-TQ04: частичный ответ — бои выросли, числитель неизвестен:
  // производная из счётчика пола на новые бои выдумывала поражение/0 урона; честный null (все производные).
  {
    const rawLiveTQ = (k) => {
      try {
        return nonNeg(career[k]);
      } catch {
        return null;
      }
    };
    const floorBTQ = floorNum('regularBattles');
    if (b != null && floorBTQ != null && b > floorBTQ) {
      if (rawLiveTQ('wins') == null && floorNum('wins') != null) c.winrate = null;
      if (rawLiveTQ('damageDealt') == null && floorNum('damageDealt') != null) {
        c.avgDamage = null;
        c.damageRatio = null;
      }
      if (rawLiveTQ('xp') == null && floorNum('xp') != null) c.avgXp = null;
      if (rawLiveTQ('frags') == null && floorNum('frags') != null) {
        c.fragsPerBattle = null;
        c.destructionRatio = null;
      }
      if (rawLiveTQ('survived') == null && floorNum('survived') != null) c.survival = null;
    }
    const floorRatedBTQ = floorNum('ratedBattles');
    const liveRatedBTQ = liveNum('ratedBattles');
    if (liveRatedBTQ != null && floorRatedBTQ != null && liveRatedBTQ > floorRatedBTQ) {
      if (rawLiveTQ('ratedWins') == null && floorNum('ratedWins') != null) c.ratedWinrate = null;
      if (rawLiveTQ('ratedDamageDealt') == null && floorNum('ratedDamageDealt') != null)
        c.ratedAvgDamage = null;
    }
  }
  // ПEP4-230 (EP10/EP11): passthrough-поля валидируются капами и
  // кросс-счётчиками, невозможное — null, не факт.
  {
    const pctField = (k) => {
      if (k in c)
        c[k] =
          typeof c[k] === 'number' && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 100
            ? c[k]
            : null;
    };
    const capField = (k, cap) => {
      if (k in c) {
        const v = nonNeg(c[k]);
        c[k] = v != null && v <= cap ? v : null;
      }
    };
    pctField('accuracy');
    capField('recordDamage', 50000) /* П28LD28-LD02 */;
    capField('recordFrags', 14); // DH1109D16-ZBM06 рекорд фрагов шире 7x7
    capField('recordXp', 10000);
    capField('apiMaxFrags', 14); // DH1109D16-ZBM06 api-рекорд фрагов шире 7x7
    capField('apiMaxXp', 10000);
    capField('ratedMmRating', 20000);
    capField('spotted', 10000000);
    capField('droppedCapture', 10000000);
    // GJ11/GJ12: рекорд ≤ итога; spotted ≤7/бой.
    if (c.recordDamage != null && dmg != null && c.recordDamage > dmg) c.recordDamage = null;
    if (c.recordFrags != null && frags != null && c.recordFrags > frags) c.recordFrags = null;
    if (c.recordXp != null && xp != null && c.recordXp > xp) c.recordXp = null;
    // JN32-230: рекорд ниже среднего невозможен (max >= avg).
    if (b > 0 && dmg != null && c.recordDamage != null && c.recordDamage * b < dmg)
      c.recordDamage = null;
    if (b > 0 && xp != null && c.recordXp != null && c.recordXp * b < xp) c.recordXp = null;
    if (b > 0 && frags != null && c.recordFrags != null && c.recordFrags * b < frags)
      c.recordFrags = null;
    if (b > 0 && xp != null && c.apiMaxXp != null && c.apiMaxXp * b < xp) c.apiMaxXp = null;
    if (b > 0 && frags != null && c.apiMaxFrags != null && c.apiMaxFrags * b < frags)
      c.apiMaxFrags = null;
    if (c.spotted != null && b != null && c.spotted > b * 7) c.spotted = null;
    if ('avgSpotted' in c) {
      // HX18-230: passthrough ровно 7/7 каждый бой — не факт (потолок
      // эксклюзивен); пересчёт из spotted/battles ниже не страдает.
      const avgOk = typeof c.avgSpotted === 'number' && c.avgSpotted >= 0 && c.avgSpotted < 7;
      c.avgSpotted =
        c.spotted != null && b
          ? roundRatio(c.spotted, b, 100)
          : 'spotted' in c
            ? null
            : avgOk
              ? c.avgSpotted
              : null;
    }
    if ('battleTime' in c) {
      const bt =
        typeof c.battleTime === 'number' && Number.isFinite(c.battleTime) && c.battleTime >= 0
          ? c.battleTime
          : null;
      c.battleTime =
        bt != null && bt <= 1000000000 && (b == null || bt <= Math.max(b, 1) * 3600) ? bt : null;
    }
    if ('avgBattleTime' in c) {
      // HX18-230: при известном battleTime среднее пересчитывается из
      // счётчиков (3600 при battleTime=10/100 боёв — противоречие);
      // passthrough-потолок 3600 эксклюзивен, как avgSpotted=7.
      c.avgBattleTime =
        c.battleTime != null && b
          ? roundRatio(c.battleTime, b, 1)
          : 'battleTime' in c
            ? null
            : typeof c.avgBattleTime === 'number' &&
                Number.isFinite(c.avgBattleTime) &&
                c.avgBattleTime >= 0 &&
                c.avgBattleTime < 3600
              ? c.avgBattleTime
              : null;
    }
    for (const k of ['lastBattleTime', 'createdAt']) {
      if (!(k in c) || c[k] == null) continue;
      const raw = c[k];
      let t = null;
      if (typeof raw === 'number' && Number.isFinite(raw)) t = raw < 1e12 ? raw * 1000 : raw;
      else if (typeof raw === 'string') {
        // HX19-230: 2026-02-31 не перекатывается Date.parse на 3 марта.
        const dm = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(raw.trim());
        if (dm) {
          const probe = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3]));
          const calOk =
            probe.getUTCFullYear() === +dm[1] &&
            probe.getUTCMonth() === +dm[2] - 1 &&
            probe.getUTCDate() === +dm[3] &&
            (dm[4] == null || (+dm[4] < 24 && +dm[5] < 60 && (dm[6] == null || +dm[6] < 60)));
          t = calOk ? Date.parse(raw) : null;
        } else t = Date.parse(raw);
      }
      if (
        t == null ||
        !Number.isFinite(t) ||
        t < Date.UTC(2010, 0, 1) ||
        t > Date.now() + 24 * 60 * 60 * 1000
      )
        c[k] = null;
    }
    // 365-дневные: победы не больше боёв, процент из счётчиков.
    const w365 = nonNeg(c.wins365);
    const b365 = nonNeg(c.battles365);
    if ('wins365' in c) c.wins365 = w365 != null && (b365 == null || w365 <= b365) ? w365 : null;
    if ('battles365' in c) c.battles365 = b365;
    if ('winrate365' in c) {
      c.winrate365 =
        w365 != null && b365 != null && b365 > 0 && w365 <= b365
          ? pctOf(w365, b365)
          : w365 != null && b365 != null
            ? null
            : typeof c.winrate365 === 'number' &&
                Number.isFinite(c.winrate365) &&
                c.winrate365 >= 0 &&
                c.winrate365 <= 100
              ? c.winrate365
              : null;
    }
    // EP11: survival против deaths, hitRate/accuracy против hits/shots.
    if (deaths != null && b != null && b > 0 && deaths <= b) {
      const derived = pctOf(b - deaths, b);
      // Противоречащий passthrough — null (EP11), согласный — пересчёт.
      c.survival =
        typeof c.survival === 'number' && Math.abs(c.survival - derived) > 0.51 ? null : derived;
    }
    // GJ21-230: сырьё до sanitize; финальный счётчик — только если и
    // sanitize его пропустил (не воскрешаем срезанное капом 1e9).
    const hitsRaw = hitsIn;
    const shotsRaw = shotsIn;
    // GJ21: shots ≤200/бой, иначе пара и hitRate null.
    const shots =
      shotsRaw != null && nonNeg(c.shots) != null && (b == null || shotsRaw <= b * 200)
        ? shotsRaw
        : null;
    const hits =
      hitsRaw != null &&
      nonNeg(c.hits) != null &&
      (b == null || hitsRaw <= b * 200) &&
      (!shotsPresent || (shots != null && hitsRaw <= shots))
        ? hitsRaw
        : null;
    if ('hits' in c) c.hits = hits;
    if ('shots' in c) c.shots = shots;
    // HX18-230: hitRate и accuracy — одна метрика; противоречащая пара
    // без hits/shots (10 против 90) — обе неизвестны, не два факта.
    if (
      !hitsPresent &&
      !shotsPresent &&
      typeof c.hitRate === 'number' &&
      typeof c.accuracy === 'number' &&
      Math.abs(c.hitRate - c.accuracy) > 0.51
    ) {
      c.hitRate = null;
      c.accuracy = null;
    }
    if (hitsPresent && shotsPresent) {
      const hr = hits != null && shots != null && shots > 0 ? pctOf(hits, shots) : null;
      for (const k of ['hitRate', 'accuracy']) {
        if (k in c)
          c[k] = hr == null || (typeof c[k] === 'number' && Math.abs(c[k] - hr) > 0.51) ? null : hr;
      }
    }
  }

  // FV15: passthrough nickname/ratedLeague/sourceLabel/date —
  // валидируются, объект/скрипт/несуществующая дата не факт.
  if ('nickname' in c) {
    const nick =
      typeof c.nickname === 'string'
        ? [...c.nickname.replace(/\p{Cf}/gu, '')].slice(0, 64).join('').trim()
        : null;
    // Невалидный nickname удаляется: null-объект потребители читают как имя.
    if (nick && /^[\p{L}\p{N}_.\- ]+$/u.test(nick)) c.nickname = nick;
    else delete c.nickname;
  }
  if ('sourceLabel' in c) {
    c.sourceLabel =
      typeof c.sourceLabel === 'string'
        ? [
            ...c.sourceLabel
              .replace(
                /<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g,
                '',
              ) /*DH1304D16-ZDC06*/
              .replace(/\p{Cf}/gu, ''),
          ]
            .slice(0, 128)
            .join('')
            .trim() || null
        : null;
  }
  // П30VI06 + DH2146D16-ZJG01/02/03: вложенная лига сверяется и без
  // плоского ratedLeague, выдуманное место вырезается в любой форме
  // ключа и на любой глубине, лига-синоним только из белого списка.
  {
    const normK = (k) => String(k).toLowerCase().replace(/[-_]/g, '');
    const placeK = new Set(
      'position positionlabel positioninleague place placelabel placeinleague leagueplace leagueposition leaguerank rank ranklabel rankplace rankinleague ratingposition ratingrank clanplace clanrank clanposition placeinclan rankinclan positioninclan'.split(
        ' ',
      ),
    );
    const leagueCanon = {
      бронза: 'Бронза',
      серебро: 'Серебро',
      золото: 'Золото',
      платина: 'Платина',
      бриллиантовая: 'Бриллиантовая',
      алмаз: 'Алмаз',
      bronze: 'Bronze',
      silver: 'Silver',
      gold: 'Gold',
      platinum: 'Platinum',
      diamond: 'Diamond',
    };
    const leagueK = new Set(['league', 'leaguename', 'ratedleague', 'leaguelabel']);
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 8) return;
      if (Array.isArray(node)) {
        for (const x of node) walk(x, depth + 1);
        return;
      }
      for (const k of Object.keys(node)) {
        const nk = normK(k);
        if (placeK.has(nk)) delete node[k];
        else if (leagueK.has(nk))
          node[k] =
            typeof node[k] === 'string' ? leagueCanon[node[k].trim().toLowerCase()] || null : null;
        else walk(node[k], depth + 1);
      }
    };
    for (const viewZHE of ['ratingView', 'clanStats']) walk(c[viewZHE], 0);
    if (typeof c.ratedLeague === 'string')
      c.ratedLeague =
        leagueCanon[c.ratedLeague.trim().toLowerCase()] || null; /* DH2146D16-ZJG04 регистр синка */
    /* DH2146D16-ZJG05: рейтинг строкой — то же число. */
    if (
      typeof c.ratedMmRating === 'string' &&
      /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(c.ratedMmRating.trim())
    )
      c.ratedMmRating = Number(c.ratedMmRating.trim().replace(',', '.'));
    const rvRaw = c.ratingView && typeof c.ratingView === 'object' ? c.ratingView : null;
    if (
      rvRaw &&
      typeof rvRaw.mmRating === 'string' &&
      /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(rvRaw.mmRating.trim())
    )
      rvRaw.mmRating = Number(rvRaw.mmRating.trim().replace(',', '.'));
  }
  if ('ratedLeague' in c || (c.ratingView && typeof c.ratingView === 'object')) {
    const leagues = ['Бронза', 'Серебро', 'Золото', 'Платина', 'Бриллиантовая', 'Алмаз']; // П24AF: Алмаз — legacy-имя из старого store
    const mm = typeof c.ratedMmRating === 'number' ? c.ratedMmRating : null;
    // П26DW-TJ01: ratingView — доверенный источник лиги; калибровка/league=null/битый ratingView лигу из сырого mm не выдумывают.
    const rv =
      c.ratingView != null
        ? c.ratingView
        : career && 'ratingView' in career
          ? career.ratingView
          : null;
    // biome-ignore format: компактно, модуль >600 до NS28; П28NA28-NA02/П28NS28-NS06 лига только из показанного рейтинга, явные 0 и невозможные бои сезона — null
    const calFlatTL = typeof c.ratedCalibrationLeft === 'string' && /^\d+$/.test(c.ratedCalibrationLeft.trim()) ? Number(c.ratedCalibrationLeft.trim()) : c.ratedCalibrationLeft; // П29TL29-TL01 плоская калибровка лигу не даёт
    if (
      (c.ratedCalibrationLeft != null && !(Number.isSafeInteger(calFlatTL) && calFlatTL === 0)) ||
      c.ratedIsRecalibration === true ||
      (c.ratedIsRecalibration != null && typeof c.ratedIsRecalibration !== 'boolean') ||
      (rv && typeof rv === 'object' && (rv.calibrating === true || rv.isRecalibration === true))
    ) {
      c.ratedLeague = null;
      c.ratedMmRating = null;
    } else if (
      c.ratedBattlesSeason != null &&
      !(
        (typeof c.ratedBattlesSeason === 'string' && /^\d+$/.test(c.ratedBattlesSeason.trim())
          ? Number(c.ratedBattlesSeason.trim())
          : c.ratedBattlesSeason) > 0 &&
        (typeof c.ratedBattlesSeason === 'string' && /^\d+$/.test(c.ratedBattlesSeason.trim())
          ? Number(c.ratedBattlesSeason.trim())
          : c.ratedBattlesSeason) <= 1000000 &&
        Number.isSafeInteger(
          typeof c.ratedBattlesSeason === 'string' && /^\d+$/.test(c.ratedBattlesSeason.trim())
            ? Number(c.ratedBattlesSeason.trim())
            : c.ratedBattlesSeason,
        )
      )
    )
      c.ratedLeague = null; // строковый 0/мусор/кап боёв сезона лигу закрывают, как число
    else if (rv != null) {
      // П27GK-XK02/XK03: лига согласована с показанным рейтингом (округлённым, SO06); настоящий низкий 1445 «Бронзу» не теряет.
      if (
        typeof rv === 'object' &&
        rv.calibrating === false &&
        typeof rv.mmRating === 'number' &&
        Number.isFinite(rv.mmRating) &&
        rv.mmRating > 0 &&
        rv.mmRating <= 20000
      ) {
        const m2 = Math.round(rv.mmRating);
        if (mm > 0 && mm <= 20000 && Math.round(mm) !== m2) c.ratedLeague = null;
        else
          c.ratedLeague =
            m2 < 2000
              ? 'Бронза'
              : m2 < 3000
                ? 'Серебро'
                : m2 < 4000
                  ? 'Золото'
                  : m2 < 5000
                    ? 'Платина'
                    : 'Бриллиантовая';
      } else c.ratedLeague = null;
    } else if (mm != null && mm > 1700 && mm <= 20000) {
      // П25BO-230: legacy сырой mm <=1700 без ratingView лигу не даёт
      // (302 — не Бронза, а неотличимый сырой индекс до свежего API).
      c.ratedLeague =
        mm < 2000
          ? 'Бронза'
          : mm < 3000
            ? 'Серебро'
            : mm < 4000
              ? 'Золото'
              : mm < 5000
                ? 'Платина'
                : 'Бриллиантовая';
    } else if (!leagues.includes(c.ratedLeague)) c.ratedLeague = null;
    // П28MY28-MY09: вложенная лига = верхняя, не второй факт.
    if (c.ratingView && typeof c.ratingView === 'object') c.ratingView.league = c.ratedLeague;
  }
  if ('date' in c && c.date != null) {
    const dm =
      typeof c.date === 'string'
        ? /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(c.date.trim())
        : null;
    let dateOk = false;
    if (dm) {
      const probe = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3]));
      dateOk =
        probe.getUTCFullYear() === +dm[1] &&
        probe.getUTCMonth() === +dm[2] - 1 &&
        probe.getUTCDate() === +dm[3] &&
        (dm[4] == null || (+dm[4] < 24 && +dm[5] < 60 && (dm[6] == null || +dm[6] < 60))) &&
        +dm[1] >= 2010 &&
        Date.parse(c.date) <= Date.now() + 24 * 60 * 60 * 1000;
    }
    if (!dateOk) c.date = null;
  }
  // FV16: createdAt после lastBattleTime — противоречие, обе даты
  // неизвестны (какая из них врёт, доказать нельзя).
  {
    const toMs = (v) =>
      typeof v === 'number' && Number.isFinite(v)
        ? v < 1e12
          ? v * 1000
          : v
        : typeof v === 'string' && Number.isFinite(Date.parse(v))
          ? Date.parse(v)
          : null;
    const createdMs = toMs(c.createdAt);
    const lastMs = toMs(c.lastBattleTime);
    if (createdMs != null && lastMs != null && createdMs > lastMs) {
      c.createdAt = null;
      c.lastBattleTime = null;
    }
  }

  // Турниры: максимум из пола, прошлой карьеры и живой (живая всегда
  // null — API не публикует). Нет нигде — честный null.
  const tourCandidates = [floorNum('tournamentBattles')];
  if (prevCounters) tourCandidates.push(prevCounters.tournamentBattles);
  tourCandidates.push(liveNum('tournamentBattles'));
  tourCandidates.push(loadedTournaments(accountId, floorRegion)); // FR01-230: загруженные teams API в итог
  const tourVals = tourCandidates.filter((v) => v != null);
  c.tournamentBattles = tourVals.length ? Math.max.apply(null, tourVals) : null;

  // Итог: обычные + рейтинг + турниры (турниры null = без турниров).
  // Обычные неизвестны, а другие известны — итог неизвестен, не
  // частичная сумма под видом тотала.
  const regTotal = liveNum('regularBattles');
  const ratedTotal = liveNum('ratedBattles');
  const tourTotal = liveNum('tournamentBattles');
  // ПАГ4-230: все составляющие неизвестны — total null, а не 0 боёв.
  // methods36-A D5: ratedBattles неизвестен, но rated-данные есть
  // (победы/поражения/урон) — итог неизвестен, не частичная сумма,
  // где неизвестный rated молча равен 0.
  // ПEP4-230 (EP13): rated неизвестен — total неизвестен, не частичная
  // сумма regular под видом тотала (турниры null = «без турниров»).
  const totalSum =
    regTotal == null || ratedTotal == null ? null : regTotal + ratedTotal + (tourTotal || 0);
  // FC08: сумма вне safe-integer — невозможное, честный null.
  c.totalBattles = totalSum != null && Number.isSafeInteger(totalSum) ? totalSum : null;

  const newFloor = mergeCareerFloor(floor, careerCounters(c));
  let ownFloor =
    newFloor && accountId != null ? Object.assign({ accountId: accountId }, newFloor) : null;
  // FV14: счётчики были, но все невозможны без боёв — пол честно
  // объект с null по полям, а не отсутствующий пол.
  if (!ownFloor && accountId != null && careerCounters(career)) {
    ownFloor = { accountId: accountId };
    for (const k of FLOOR_KEYS) ownFloor[k] = null;
  }
  // ПАГ4-230: чужой пол не применяется и НЕ возвращается как текущий
  // (guardCareer записал бы его обратно и собственный пол нового
  // аккаунта никогда не возник бы). Чужой возвращается отдельно
  // (foreignFloor) — wiring хранит полы по аккаунтам. Владелец
  // текущего аккаунта неизвестен — чужой пол сохраняем как есть.
  // AG-C08: канонический порядок ключей карьеры — повторное применение
  // пола даёт байт-в-байт тот же объект (идемпотентность), а не тот же
  // набор полей в порядке первого появления.
  const orderedCareer = {};
  for (const k of CAREER_ECHO_KEYS) if (k in c) orderedCareer[k] = c[k];
  for (const k of Object.keys(c)) if (!(k in orderedCareer)) orderedCareer[k] = c[k];
  if (storedRaw && !stored) {
    if (accountId != null) {
      return {
        career: orderedCareer,
        floor: ownFloor || { accountId: accountId },
        foreignFloor: cleanFloorEcho(storedRaw),
      };
    }
    return { career: orderedCareer, floor: cleanFloorEcho(storedRaw) };
  }
  return { career: orderedCareer, floor: ownFloor };
}

module.exports = {
  FLOOR_KEYS: FLOOR_KEYS.slice(), // CM20 копия
  careerCounters: careerCounters,
  mergeCareerFloor: mergeCareerFloor,
  applyCareerFloor: applyCareerFloor,
  clearLoadedCareerMaps232: clearLoadedCareerMaps232,
};
