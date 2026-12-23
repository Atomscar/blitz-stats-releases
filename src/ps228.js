// ps228.js — пакет ПС 2.2.8: снимки и периоды. Жалоба 12 Dec 2026 08:47 CET: вчера +7/100,00%/3 056, а все периоды показали одинаковые +7 с 2026-12-11 за 1 день. Причины: 1) база дня
// biome-ignore-all format: компактный модуль (лимит 600 строк), как section-p6-main
// и снимок сеялись в getState() из устаревшей карьеры кэша до свежего запроса — вчерашние бои падали в «сегодня»; 2) снимок дня перезаписывался каждым обновлением (end-of-day); 3) смена аккаунта стирала снимки, импорт перезаписывал историю; 4) серверные снимки
// не broadcast'ились в UI, статус загрузки не сохранялся. Семантика: снимок даты D — счётчики на НАЧАЛО игрового дня D (первое наблюдение) + end* конца дня; начало не затирается обновлениями того же дня. Исключение — heal: свежий ответ доказал, что последний бой
// был до начала сегодняшнего дня, а база ниже карьеры (сид из кэша) — база поднимается до карьеры. Legacy-снимки kind:'legacy', exact не дают. Период N дней = карьера минус снимок начала дня (сегодня-(N-1)); нет снимка на границе — ближайший/самый ранний с
// честной подписью базы. Невозможная дельта — null («—») +
// contradiction (Pm228.deltaView), clamp вместо честности нет.
// Чистые функции без Electron/DOM/сети. ПЭК: снимок хранит xp/endXp (старые — null).
// Даты/очистка/слияние/запись дня/база дня — ps228-core.js,
// реэкспорт ниже (API прежний).

const Pm228 = require('./pm228.js');
const { strictNum, strictInt, strictPct, canonIdValue } = require('./strict-num230.js');
const { KEEP_DAYS, validDate, shiftDate, dayDiff, fmtDate, counter, cleanEntry, mergeDay,
  mergeHistory, pruneList, recordDay, ensureDailyBase, insidePeriodBase, rangeEndObserved,
  cloneJson, explicitOwner, explicitRegion, regionCanonPS } = require('./ps228-core.js'); /* DH1829D16-ZGP04 */
const { mergeImported, snapshotStatus } = require('./ps228-io232.js'); // распил 2.3.4 под baseline, реэкспорт ниже
const { normRegion, USER_SECTIONS232, cleanUserSections232, HISTORY_SECTIONS232, HISTORY_MAP_BYTE_CAP232, cleanHistorySections232, ACCOUNT_SECTION_FATE232, plainMap232, rescueUserSections232, setStoreField, mergeDaySnapsEW } = require('./ps228-history232.js'); // распил 2.3.4: разделы аккаунта, реэкспорт ниже

function deltaFields(cur, base) {
  const pv = Pm228.deltaView(
    { battles: cur.regularBattles, wins: cur.wins, losses: cur.losses != null ? cur.losses : null, damage: cur.damageDealt },
    { battles: base.regularBattles, wins: base.wins, losses: base.losses != null ? base.losses : null, damage: base.damageDealt }, /* DH1206D16-ZCG05 */
  );
  // DH0929-DR03: выживаемость/точность периода из счётчиков снимков; старый снимок без полей — null.
  const d = (a, b) => (counter(a) != null && counter(b) != null && a >= b ? a - b : null);
  const dSurv = d(cur.survived, base.survived), dShots = d(cur.shots, base.shots), dHits = d(cur.hits, base.hits);
  // CD-HA03: неполный числитель не округляется в ровно 100, ненулевой — в 0 (класс FP04/GR08).
  // П27GC-XF12 (остаток TJ03): точный целочисленный half-up, как honestPct/период-танки: float toFixed давал 3/4000=0,07 вместо 0,08.
  const pctEdge = (part, whole) => { if (!Number.isSafeInteger(part) || !Number.isSafeInteger(whole) || whole <= 0 || part < 0 || part > whole) return null; const v = Number((20000n * BigInt(part) + BigInt(whole)) / (2n * BigInt(whole))) / 100; return part < whole && v >= 100 ? 99.99 : part > 0 && v <= 0 ? 0.01 : v; };
  pv.survival = pv.battles && dSurv != null && dSurv <= pv.battles ? pctEdge(dSurv, pv.battles) : null; pv.accuracy = pv.battles > 0 && dShots && dHits != null && dHits <= dShots && dShots <= pv.battles * 1000 && dHits <= pv.battles * 1000 ? pctEdge(dHits, dShots) : null; // П24BM-NN03: кап выстрелов/попаданий на бой периода, иначе точность «—»
  // П25BY-OB06: средний опыт и фраги периода из хранимых счётчиков снимков (xp/frags), капы по точному частному, как web; старый снимок без frags — честный null до накопления, не вечное молчание.
  const dXp = d(cur.xp, base.xp), dFrags = d(cur.frags, base.frags);
  pv.avgXp = pv.battles > 0 && dXp != null && dXp / pv.battles <= 10000 ? Math.round(dXp / pv.battles) : null; pv.fragsPerBattle = pv.battles > 0 && dFrags != null && dFrags / pv.battles <= 14 ? /* DH1746D16-ZFZ02 */ Number((200n * BigInt(dFrags) + BigInt(pv.battles)) / (2n * BigInt(pv.battles))) / 100 : null; // ПDH0304D16-UC02 точный half-up: 107/40=2,675 — 2,68
  const secBadZFZ = (() => { // DH1746D16-ZFZ08 заданный вторичный счётчик вне капа дельты — противоречие периода
    if (pv.battles == null || pv.battles < 0) return false;
    const pairs = [[cur.survived, base.survived, 1], [cur.frags, base.frags, 14], [cur.xp, base.xp, 10000], [cur.shots, base.shots, 1000], [cur.hits, base.hits, 1000]];
    for (const [a, b, cap] of pairs) {
      if (counter(a) == null || counter(b) == null) continue;
      const dd = a - b;
      if (dd < 0 || dd > pv.battles * cap) return true;
    }
    if (counter(cur.hits) != null && counter(base.hits) != null && counter(cur.shots) != null && counter(base.shots) != null && cur.hits - base.hits > cur.shots - base.shots) return true;
    return false;
  })();
  if (secBadZFZ && !pv.contradiction) { pv.contradiction = true; pv.note = 'Вторичные счётчики периода невозможны за это число боёв — цифры источников расходятся, значение скрыто.'; } // DH1746D16-ZFZ08
  // П27FD-VW03 (остаток OD08): противоречие периода гасит все производные одним гейтом, как сессия.
  if (pv.contradiction) pv.winrate = pv.avgDamage = pv.survival = pv.accuracy = pv.avgXp = pv.fragsPerBattle = null;
  return pv;
}

// ПDH0214D16-TM06: первый час дня — по поясу снятия снимка (tzOffsetMin), не текущему; без пояса exact не доказан.
const lateFirstOf = (base) => !base?.firstAt || !Number.isFinite(Date.parse(base.firstAt)) || !Number.isInteger(base.tzOffsetMin) || base.tzOffsetMin < -720 || base.tzOffsetMin > 840 || Date.parse(base.firstAt) < Date.parse(base.date + 'T05:00:00Z') - base.tzOffsetMin * 60000 || Date.parse(base.firstAt) > Date.parse(base.date + 'T06:00:00Z') - base.tzOffsetMin * 60000; // ПDH0314D16-UE01 окно первого наблюдения 05:00–06:00 дня границы: вечер накануне — не exact

// Период последних `days` игровых дней, включая сегодня.
function periodDelta(list, career, days, today) {
  const daysInt = strictInt(days);
  if (
    !career ||
    typeof career !== 'object' ||
    !validDate(today) ||
    daysInt == null ||
    daysInt < 1 ||
    daysInt > 366
  )
    return { hasData: false, days: days };
  days = daysInt;
  // EZ06-230: конец периода — дата карьеры (snapshotDate устаревшей
  // keyless-карьеры/кэша), не сегодня: период не подписывается
  // сегодняшним днём при карьере трёхдневной давности.
  const careerDateFuture = Boolean(career.snapshotDate) && (!validDate(career.snapshotDate) || career.snapshotDate > today); // DH1554-JR06 будущая/битая дата — не exact
  const careerEnd =
    validDate(career.snapshotDate) && career.snapshotDate < today ? career.snapshotDate : today;
  const merged = mergeHistory({ local: list, accountId: career.accountId, region: career.region, today: careerEnd }).list; // DH1714-LM04
  if (!merged.length) return { hasData: false, days: days };
  const boundary = shiftDate(careerEnd, -(days - 1));
  let base = null;
  for (const e of merged) if (e.date <= boundary) base = e;
  let shortHistory = !base;
  // ПCZ1-230: база раньше границы периода включает бои ДО периода —
  // честного ответа за запрошенные N дней нет («—»), а не 195 дней
  // под подписью «7 дней». Короткая история (база внутри периода)
  // по-прежнему показывается с честной подписью.
  // AH9: база до 7 дней раньше границы (серверный снимок 03:00) —
  // честно показываем фактический срок, не отказ и не «ровно N дней».
  if (base && base.date < shiftDate(boundary, -7)) {
    // CE07-230: снимок внутри периода — честный короткий период.
    const inside = insidePeriodBase(merged, boundary, careerEnd);
    if (!inside) {
      const label = 'нет снимка на границе периода (' + fmtDate(boundary) + ')';
      return { hasData: false, days, boundaryDate: boundary, coveredDays: 0, baseLabel: label };
    }
    base = inside;
    shortHistory = true;
  }
  if (!base) base = merged[0];
  const historyDays = Math.max(0, dayDiff(base.date, careerEnd));
  const coveredDays = historyDays + 1;
  const endAboveCareer = (counter(base.endBattles) != null && counter(career.regularBattles) != null && base.endBattles > career.regularBattles) || (counter(base.endWins) != null && counter(career.wins) != null && base.endWins > career.wins) || (counter(base.endLosses) != null && counter(career.losses) != null && base.endLosses > career.losses) || (counter(base.endDamage) != null && counter(career.damageDealt) != null && base.endDamage > career.damageDealt); /* ПDH1246D16-ZCV01 конец дня выше карьеры и по поражениям */ // П24BA-MB04: конец дня базы выше карьеры — противоречие, не exact
  const lateFirst = lateFirstOf(base); /* П29RS29-RS05+ПDH0214D16-TM06 нет метки/пояса — exact не доказан */ const exact = !careerDateFuture && !endAboveCareer && !shortHistory && base.date === boundary && base.kind === 'start' && !lateFirst; // DH1554-JR06 + П24BJ-ND06: exact только при первом наблюдении в первый час игрового дня (05:00–06:00), позднее бои начала дня могли не попасть
  const pv = deltaFields(career, base);
  if (endAboveCareer) { pv.contradiction = true; pv.note = 'Конец дня базы выше карьеры — цифры источников расходятся, значение скрыто.'; pv.battles = pv.wins = pv.damage = pv.winrate = pv.avgDamage = pv.survival = pv.accuracy = pv.avgXp = pv.fragsPerBattle = null; } // П25BY-OB06
  const baseLabel = careerDateFuture ? 'с ' + fmtDate(base.date) + ' · дата карьеры в будущем или битая — конец периода не подтверждён'
    : endAboveCareer ? 'с ' + fmtDate(base.date) + ' · конец дня базы выше карьеры — противоречие источников'
    : pv.contradiction ? 'с ' + fmtDate(base.date) + ' · цифры источников расходятся — значение скрыто' // П27FD-VW03
    : exact ? 'с ' + fmtDate(base.date)
    : shortHistory ? 'с ' + fmtDate(base.date) + ' · история ' + historyDays + ' дн. — период ещё не накоплен'
    : base.date === boundary ? 'с ' + fmtDate(base.date) + (lateFirst ? (base.firstAt && Number.isInteger(base.tzOffsetMin) ? ' · первое наблюдение дня поздно — бои начала дня могли не попасть в период' : base.firstAt ? ' · пояс первого наблюдения неизвестен — точность периода не доказана' : ' · момент первого наблюдения неизвестен — бои начала дня могли не попасть в период') : ' · снимок старого формата')
    : 'с ' + fmtDate(base.date) + ' · за ' + coveredDays + ' дн. (нет снимка на границе периода)';
  return {
    hasData: true,
    days: days,
    date: base.date,
    fromDate: base.date,
    toDate: careerEnd,
    boundaryDate: boundary,
    exact: exact && !pv.contradiction, // П27FD-VW03: спорная дельта не exact
    shortHistory: shortHistory,
    historyDays: historyDays,
    coveredDays: coveredDays,
    baseLabel: baseLabel,
    battles: pv.battles, wins: pv.wins, damage: pv.damage, winrate: pv.winrate, avgDamage: pv.avgDamage, survival: pv.survival, accuracy: pv.accuracy, avgXp: pv.avgXp, fragsPerBattle: pv.fragsPerBattle, // DH0929-DR03 + П25BY-OB06
    // ПCZ2-230: дельты против карьеры считаются из счётчиков карьеры,
    // а не из полей winrate/avgDamage (они могут быть чужими/битыми).
    winrateDelta: (() => {
      const cb = counter(career.regularBattles);
      const cw = counter(career.wins);
      const careerWr = cb && cw != null && cw <= cb ? (100 * cw) / cb : strictPct(career.winrate);
      // П27GC-XF03 класс: дельта из точных дробей одним округлением, округлённый pv.winrate повторно не округляется.
      if (!(pv.winrate != null && pv.battles > 0 && pv.wins != null && careerWr != null)) return null; if (cb && cw != null && cw <= cb) { const numD = 100n * (BigInt(pv.wins) * BigInt(cb) - BigInt(cw) * BigInt(pv.battles)); const denD = BigInt(pv.battles) * BigInt(cb); const absD = numD < 0n ? -numD : numD; const centsD = (200n * absD + denD) / (2n * denD); return Number(numD < 0n ? -centsD : centsD) / 100; } const rawD = (100 * pv.wins) / pv.battles - careerWr; const sD = String(Number(rawD.toFixed(10))); const mD = /^(-?)(\d+)(?:\.(\d+))?$/.exec(sD); if (!mD) return +rawD.toFixed(2); const fD = (mD[3] || '') + '000'; let cD = Number(mD[2]) * 100 + Number(fD.slice(0, 2)); if (fD[2] >= '5') cD += 1; return (mD[1] ? -cD : cD) / 100; // ПDH0304D16-UC02 дельта half-up по точной дроби/десятичной записи, не float-toFixed
    })(),
    avgDamageDelta: (() => {
      const cb = counter(career.regularBattles);
      const cd = counter(career.damageDealt);
      const careerAvg =
        cb && cd != null && cd <= Math.max(cb * 20000, 50000) /* DH0006D17-ZKT02 */
          ? cd / cb
          : strictNum(career.avgDamage) != null &&
              career.avgDamage >= 0 &&
              career.avgDamage <= (cb ? Math.max(20000, 50000 / cb) : 50000) /* DH0006D17-ZKT02 */
            ? career.avgDamage
            : null;
      // П27GC-XF03: точное среднее периода pv.damage/pv.battles, не округлённый pv.avgDamage (двойное округление: точная +0,98 печаталась 0).
      if (!(pv.avgDamage != null && pv.battles > 0 && pv.damage != null && careerAvg != null)) return null;
      if (cb && cd != null && cd <= Math.max(cb * 20000, 50000)) { const numA /* DH0006D17-ZKT02 */ = BigInt(pv.damage) * BigInt(cb) - BigInt(cd) * BigInt(pv.battles); const denA = BigInt(pv.battles) * BigInt(cb); const absA = numA < 0n ? -numA : numA; const roundA = (2n * absA + denA) / (2n * denA); return Number(numA < 0n ? -roundA : roundA); } /* ПDH1246D16-ZCV03 симметричный half-up от нуля по точной дроби: -0,5 даёт -1, как +0,5 даёт +1 */
      const rawA = pv.damage / pv.battles - careerAvg; return Math.sign(rawA) * Math.round(Math.abs(rawA)); /* ПDH1246D16-ZCV03 fallback среднего карьеры тем же симметричным округлением */
    })(),
    contradiction: pv.contradiction,
    contradictionNote: pv.note,
  };
}

function rangeDelta(list, career, fromDate, toDate, today) {
  if (
    !career ||
    !validDate(fromDate) ||
    !validDate(toDate) ||
    fromDate > toDate ||
    !validDate(today)
  ) {
    return { hasData: false };
  }
  const merged = mergeHistory({ local: list, accountId: career.accountId, region: career.region, today: today }).list; // DH1714-LM04
  if (!merged.length) return { hasData: false };
  let base = null;
  for (const e of merged) if (e.date <= fromDate) base = e;
  if (!base) return { hasData: false };
  // ПCZ1-230: база раньше начала диапазона включает чужие дни.
  if (base.date < fromDate) return { hasData: false };
  let end = null;
  let endDate = null;
  let endObserved = false; let endPartialDay = false; let endLegacyNextDay = false; // CE04-230; П24BA-MB03: end* выше начала дня — бои дня частично учтены; П27GC-XF04 legacy следующего дня
  // EZ06-230: живая карьера заканчивается своей датой, не сегодня.
  const careerEnd =
    validDate(career.snapshotDate) && career.snapshotDate < today ? career.snapshotDate : today;
  if (toDate >= careerEnd) {
    end = { regularBattles: career.regularBattles, wins: career.wins, losses: career.losses, damageDealt: career.damageDealt, survived: career.survived, shots: career.shots, hits: career.hits, xp: career.xp, frags: career.frags }; /* ПDH1246D16-ZCV01 конец диапазона несёт поражения */ // П25BY-OB06
    endDate = careerEnd;
    endObserved = true;
  } else {
    const after = merged.find((e) => e.date > toDate);
    const onDay = merged.find((e) => e.date === toDate);
    if (after && after.date === shiftDate(toDate, 1)) {
      // Снимок начала следующего дня = конец запрошенного дня.
      // DH1114-FJ03: legacy мог быть концом своего дня — exact не даёт.
      end = after;
      endDate = toDate;
      endObserved = after.kind === 'start';
      endLegacyNextDay = after.kind !== 'start'; // П27GC-XF04: момент legacy-снимка неизвестен, его счётчики уже включают бои toDate
    } else if (onDay) {
      end = { regularBattles: onDay.endBattles, wins: onDay.endWins, losses: onDay.endLosses, damageDealt: onDay.endDamage, survived: onDay.endSurvived, shots: onDay.endShots, hits: onDay.endHits, xp: onDay.endXp, frags: onDay.endFrags }; /* ПDH1246D16-ZCV01 */ // П25BY-OB06
      endDate = toDate;
      // EZ02-230: конец диапазона дальше даты карьеры не наблюдается.
      // CE04-230: end* из начала дня (legacy) — не exact.
      endObserved = rangeEndObserved(onDay);
      endPartialDay = (onDay.endBattles != null && onDay.endBattles > onDay.regularBattles) || (onDay.endWins != null && onDay.endWins > onDay.wins) || (onDay.endDamage != null && onDay.endDamage > onDay.damageDealt); // П24BA-MB03
    } else return { hasData: false };
  }
  // П31E-FX08: конец раньше базы (карьера устарела раньше начала
  // диапазона) — честный отказ, не инвертированная подпись периода.
  if (endDate < base.date) return { hasData: false };
  const pv = deltaFields(end, base);
  const exact = !pv.contradiction && base.date === fromDate && base.kind === 'start' && endDate === toDate && endObserved && !lateFirstOf(base); // П24BJ-ND06 + П27FD-VW03 + П29RS29-RS05 + ПDH0214D16-TM06
  const endStartOfDay = endDate === toDate && !endObserved && !endPartialDay && !endLegacyNextDay && toDate < careerEnd; // DH1554-JR01 конец-начало дня: бои toDate не учтены; П24BA-MB03 частичный день не обратный интервал; П27GC-XF04 legacy следующего дня — не начало дня
  const covered = Math.max(0, dayDiff(base.date, endDate)) + (endStartOfDay ? 0 : 1);
  // RI04-0026 (остаток MB03): однодневный диапазон, конец которого —
  // начало того же дня без доказанного конца дня: covered=0 и подпись
  // обратным интервалом. Честный отказ вместо hasData с нулём боёв.
  if (covered === 0) return { hasData: false, reason: 'one-day-no-end', note: 'Однодневный период без доказанного конца дня: бои этого дня не учтены снимками, дельта недоступна.' };
  const labelEnd = endStartOfDay ? shiftDate(endDate, -1) : endDate;
  return {
    hasData: true,
    date: base.date,
    fromDate: base.date,
    toDate: endDate,
    days: covered,
    coveredDays: covered,
    exact: exact,
    baseLabel:
      'с ' + fmtDate(base.date) + ' по ' + fmtDate(labelEnd) + (exact ? '' : ' (ближайшие снимки' + (endStartOfDay ? '; бои ' + fmtDate(endDate) + ' не учтены)' : endLegacyNextDay ? '; момент снимка следующего дня неизвестен, его бои могли попасть в период)' : endPartialDay ? '; конец дня не доказан)' : ')')), // П27GC-XF04 подпись сходится с дельтой и coveredDays
    battles: pv.battles, wins: pv.wins, damage: pv.damage, winrate: pv.winrate, avgDamage: pv.avgDamage, survival: pv.survival, accuracy: pv.accuracy, avgXp: pv.avgXp, fragsPerBattle: pv.fragsPerBattle, // DH0929-DR03 + П25BY-OB06
    winrateDelta: null,
    avgDamageDelta: null,
    contradiction: pv.contradiction,
    contradictionNote: pv.note,
  };
}

function dailySeries(list, career, today) {
  const merged = mergeHistory({
    local: list,
    accountId: career ? career.accountId : null, region: career ? career.region : null,
    today: today,
  }).list;
  const points = [];
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const next = merged[i + 1] || null;
    let end = null;
    let spanDays = 1;
    if (next) {
      end = next;
      spanDays = Math.max(1, dayDiff(cur.date, next.date));
    } else if (career && validDate(today) && cur.date <= today) {
      // ПDH0409D16-UV15: будущая/битая snapshotDate карьеры — конец
      // периода не подтверждён (как periodDelta JR06): точка до
      // сегодня молча не тянется и как факт не публикуется.
      if (career.snapshotDate && (!validDate(career.snapshotDate) || career.snapshotDate > today)) continue;
      // EZ06-230: последняя точка — до даты карьеры, не до сегодня.
      const careerEnd =
        validDate(career.snapshotDate) && career.snapshotDate < today
          ? career.snapshotDate
          : today;
      if (cur.date > careerEnd) continue;
      end = { regularBattles: career.regularBattles, wins: career.wins, losses: career.losses, damageDealt: career.damageDealt, survived: career.survived, shots: career.shots, hits: career.hits, xp: career.xp, frags: career.frags }; /* ПDH1246D16-ZCV01 дневная серия несёт поражения */ // П25BY-OB06
      spanDays = Math.max(1, dayDiff(cur.date, careerEnd) + (cur.date === careerEnd ? 0 : 1));
      if (cur.date === careerEnd) spanDays = 1;
    }
    // AH1/AH2 + DH1114-FJ12: конец дня — точка дня, только если боёв
    // интервала за ним не осталось; иначе span-точка всего интервала.
    if (spanDays !== 1 && cur.endBattles != null && cur.endWins != null && cur.endDamage != null && cur.endBattles >= end.regularBattles && cur.endWins >= end.wins && cur.endDamage >= end.damageDealt) {
      end = { regularBattles: cur.endBattles, wins: cur.endWins, losses: cur.endLosses, damageDealt: cur.endDamage, survived: cur.endSurvived, shots: cur.endShots, hits: cur.endHits, xp: cur.endXp, frags: cur.endFrags }; /* ПDH1246D16-ZCV01 */ // П25BY-OB06
      spanDays = 1;
    }
    if (!end) continue;
    const pv = deltaFields(end, cur);
    if (pv.contradiction || !pv.battles) continue;
    points.push({
      date: cur.date,
      battles: pv.battles, wins: pv.wins, damage: pv.damage, winrate: pv.winrate, avgDamage: pv.avgDamage, survival: pv.survival, accuracy: pv.accuracy, avgXp: pv.avgXp, fragsPerBattle: pv.fragsPerBattle, // DH0929-DR03 + П25BY-OB06
      spanDays: spanDays, startDate: cur.date, endDate: shiftDate(cur.date, spanDays - 1), partial: spanDays > 1,
    });
  }
  return points;
}

function archiveAccount(store, ownerId, region) {
  const owner = canonIdValue(ownerId); // ПDH0626D16-XD07
  if (!store || typeof store !== 'object' || owner == null) return false;
  const setField = setStoreField;
  if (
    !store.snapshotsByAccount ||
    typeof store.snapshotsByAccount !== 'object' ||
    Array.isArray(store.snapshotsByAccount)
  ) {
    if (!setField(store, 'snapshotsByAccount', {})) return false;
  }
  if (!rescueUserSections232(store)) return false; // П23USL232 старые разделы вне предела до вытеснения
  const reg = normRegion(region); const key = reg ? String(owner) + ':' + reg : String(owner); // DH1714-LM04
  const prevRaw = store.snapshotsByAccount[key] || (reg === 'eu' && store.snapshotsByAccount[String(owner)] && !normRegion(store.snapshotsByAccount[String(owner)].region) ? store.snapshotsByAccount[String(owner)] : null); // П21LEG голая legacy-запись — исторический eu, na/asia не читают/не сливают/не удаляют
  const prev = prevRaw && typeof prevRaw === 'object' ? prevRaw : {};
  const merged = mergeHistory({
    local: (Array.isArray(prev.snapshots) ? prev.snapshots : []).concat(
      Array.isArray(store.snapshots) ? store.snapshots : [],
    ),
    accountId: owner, region: reg,
    // FY13-230: снимок из 2099 в архив не попадает (кап — завтра).
    today: shiftDate(new Date().toISOString().slice(0, 10), 1),
  }).list;
  // Чужие dailyBase/serverSnapshots под новым владельцем не архивируем:
  // владелец обязан совпадать явно.
  // П24BJ-ND03: серверные снимки и база дня архивируются только при
  // совпадении региона, как снимки: eu-данные в архив na не ложатся.
  const regionOk = (v) => { const rc = regionCanonPS(v); return !rc.conflict && !(rc.given && !rc.key) && (!rc.key || !reg || rc.key === reg); }; /* DH1829D16-ZGP04 ПDH0409D16-UV10 */
  const serverSnapshots = cloneJson(explicitOwner(store.serverSnapshots) === owner && regionOk(store.serverSnapshots) ? store.serverSnapshots : explicitOwner(prev.serverSnapshots) === owner && regionOk(prev.serverSnapshots) ? prev.serverSnapshots : null);
  const dailyBase = cloneJson(explicitOwner(store.dailyBase) === owner && regionOk(store.dailyBase) ? store.dailyBase : explicitOwner(prev.dailyBase) === owner && regionOk(prev.dailyBase) ? prev.dailyBase : null);
  const scopedOwner = canonIdValue(store.accountScopedOwnerId);
  const accountOwner = explicitOwner(store.account); /* DH1829D16-ZGP04 */
  const scopedRegion = normRegion(store.accountScopedOwnerRegion);
  const accountRegion = explicitRegion(store.account); /* DH1829D16-ZGP04 */
  const currentProven =
    (scopedOwner === owner || (scopedOwner == null && accountOwner === owner)) &&
    !(scopedOwner === owner && scopedRegion && reg && scopedRegion !== reg) &&
    !(scopedOwner == null && accountOwner === owner && accountRegion && reg && accountRegion !== reg); // ПDH0626D16-XD06 текущие снимки только при доказанном владельце
  const cmpSnapshots = (() => {
    // BM07 снимки соперников архивируются по аккаунту с капом
    const src =
      currentProven &&
      store.cmpSnapshots &&
      typeof store.cmpSnapshots === 'object' &&
      !Array.isArray(store.cmpSnapshots)
        ? store.cmpSnapshots
        : prev.cmpSnapshots;
    if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
    const dateMs = (k) => { // П26DJ-RY07 валидированная дата + тай-брейк ключом
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(src[k]?.date || ''));
      if (!m) return -Infinity;
      const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
      const dt = new Date(t);
      return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3] ? t : -Infinity;
    };
    const keys = Object.keys(src)
      .sort((a, b) => dateMs(a) - dateMs(b) || String(a).localeCompare(String(b)))
      .slice(-50);
    const out = {};
    keys.forEach((k) => {
      out[k] = cloneJson(src[k]);
    });
    return out;
  })();
  const cleanServerStatusZCO = (v) => v && typeof v === 'object' && !Array.isArray(v) && (v.state === 'ok' || v.state === 'error') ? { state: v.state, at: typeof v.at === 'string' ? v.at.slice(0, 40) : null, updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt.slice(0, 40) : null, count: Number.isSafeInteger(v.count) && v.count >= 0 ? v.count : null } : null; /* ПDH1224D16-ZCO05 статус серверных снимков архивируется с датой данных */
  const serverSnapsStatusZCO = serverSnapshots ? cleanServerStatusZCO(currentProven && explicitOwner(store.serverSnapshots) === owner ? store.serverSnapsStatus : prev.serverSnapsStatus) : null;
  const archiveEntry = {
    region: reg,
    cmpSnapshots: cmpSnapshots, tankSnapshots: mergeDaySnapsEW(prev.tankSnapshots, currentProven ? store.tankSnapshots : null), masterySnapshots: mergeDaySnapsEW(prev.masterySnapshots, currentProven ? store.masterySnapshots : null), // П27EW-VO12 + ПDH0626D16-XD06
    snapshots: merged.slice(-400),
    serverSnapshots: serverSnapshots,
    dailyBase: dailyBase,
    serverSnapsStatus: serverSnapsStatusZCO, /* ПDH1224D16-ZCO05 */
    lastServerSnapsFetchAt: (currentProven ? store.lastServerSnapsFetchAt : null) || prev.lastServerSnapsFetchAt || null,
    archivedAt: Date.now(),
  };
  // П23USL232 разделы — в отдельную карту; неподтверждённый владелец архив не перезаписывает, голая legacy-карта принята eu.
  if (!plainMap232(store.userSectionsByAccount) && !setField(store, 'userSectionsByAccount', {})) return false;
  const secMap232 = store.userSectionsByAccount; const prevSec232 = plainMap232(secMap232[key]) || (reg === 'eu' && plainMap232(secMap232[String(owner)]) && (!normRegion(secMap232[String(owner)].region) || normRegion(secMap232[String(owner)].region) === 'eu') ? plainMap232(secMap232[String(owner)]) : null);
  if (!setField(secMap232, key, { region: reg, userSections: cleanUserSections232(currentProven ? store : prevSec232 && plainMap232(prevSec232.userSections) ? prevSec232.userSections : prev.userSections), archivedAt: Date.now() })) return false;
  if (reg === 'eu' && prevSec232 && prevSec232 === secMap232[String(owner)]) delete secMap232[String(owner)];
  // П23HS232 история — в отдельную карту по паре ID+регион; неподтверждённый владелец прежнюю запись не перезаписывает, голая legacy-карта принята eu.
  if (!plainMap232(store.historySectionsByAccount) && !setField(store, 'historySectionsByAccount', {})) return false;
  const histMap232 = store.historySectionsByAccount; const prevHist232 = plainMap232(histMap232[key]) || (reg === 'eu' && plainMap232(histMap232[String(owner)]) && (!normRegion(histMap232[String(owner)].region) || normRegion(histMap232[String(owner)].region) === 'eu') ? plainMap232(histMap232[String(owner)]) : null);
  if (!setField(histMap232, key, { region: reg, historySections: cleanHistorySections232(currentProven ? store : prevHist232 && plainMap232(prevHist232.historySections) ? prevHist232.historySections : {}, owner, reg), archivedAt: Date.now() })) return false;
  if (reg === 'eu' && prevHist232 && prevHist232 === histMap232[String(owner)]) delete histMap232[String(owner)];
  // П23HS232 байтовый предел тяжёлой карты: старейший чужой аккаунт уходит только под давлением, текущий не вытесняется никогда.
  try { let histBytes232 = JSON.stringify(histMap232).length; while (histBytes232 > HISTORY_MAP_BYTE_CAP232 && Object.keys(histMap232).length > 1) { const victim232 = Object.keys(histMap232).filter((k) => k !== key).sort((a, b) => (Number.isFinite(histMap232[a]?.archivedAt) ? histMap232[a].archivedAt : 0) - (Number.isFinite(histMap232[b]?.archivedAt) ? histMap232[b].archivedAt : 0))[0]; if (!victim232) break; delete histMap232[victim232]; histBytes232 = JSON.stringify(histMap232).length; } } catch (_e) { /* несериализуемая карта пределом не режется */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); }
  if (!setField(store.snapshotsByAccount, key, archiveEntry)) return false;
  // П24BJ-ND03 + П21LEG: legacy принят eu — ключ удаляется, история
  // не восстановится в другой регион; чужой регион ключ не трогает.
  if (reg === 'eu' && prevRaw && prevRaw === store.snapshotsByAccount[String(owner)]) delete store.snapshotsByAccount[String(owner)];
  // ПСКАЛ5-230: cap числа аккаунтов в архиве (LRU по archivedAt,
  // старые записи без метки — по последней дате снимка): переключение
  // аккаунтов (семья/тесты) не растит store без конца (50 аккаунтов ×
  // 400 снимков = 5,2 МБ). Текущий владелец не вытесняется никогда.
  const MAX_ARCHIVED_ACCOUNTS = 5;
  const keys = Object.keys(store.snapshotsByAccount);
  if (keys.length > MAX_ARCHIVED_ACCOUNTS) {
    const stamp = (k) => {
      const entry = store.snapshotsByAccount[k] || {};
      if (typeof entry.archivedAt === 'number') return entry.archivedAt;
      const list = Array.isArray(entry.snapshots) ? entry.snapshots : [];
      const last = list.length ? list[list.length - 1] : null;
      const t = last?.date ? Date.parse(last.date) : 0;
      return Number.isFinite(t) ? t : 0;
    };
    keys
      .filter((k) => k !== key)
      .sort((a, b) => stamp(a) - stamp(b))
      .slice(0, keys.length - MAX_ARCHIVED_ACCOUNTS)
      .forEach((k) => {
        delete store.snapshotsByAccount[k];
      });
    // FY14-230: невытесненный архив — честный false, не false-green.
    if (Object.keys(store.snapshotsByAccount).length > MAX_ARCHIVED_ACCOUNTS) return false;
  }
  return true;
}
function restoreAccount(store, accountId, region) {
  const owner = canonIdValue(accountId); // ПDH0626D16-XD07
  if (!store || typeof store !== 'object' || owner == null) return false;
  const reg = normRegion(region); const byAcc = store.snapshotsByAccount && typeof store.snapshotsByAccount === 'object' ? store.snapshotsByAccount : {};
  const archByKey = reg ? byAcc[String(owner) + ':' + reg] : null; const archLegacy = byAcc[String(owner)];
  const arch = archByKey && typeof archByKey === 'object' ? archByKey
    : archLegacy && typeof archLegacy === 'object' && !Array.isArray(archLegacy) && !regionCanonPS(archLegacy).conflict && !(regionCanonPS(archLegacy).given && !regionCanonPS(archLegacy).key) && (regionCanonPS(archLegacy).key ? regionCanonPS(archLegacy).key === reg : reg === 'eu' || !reg) ? archLegacy : null; /* DH1829D16-ZGP04 П21LEG голая без региона — только eu, явный регион — своему */
  rescueUserSections232(store); // П23USL232 разделы старого архива — в отдельную карту до чтения; голая карта — только eu
  const secMap232 = plainMap232(store.userSectionsByAccount) || {}; const secByKey232 = reg ? plainMap232(secMap232[String(owner) + ':' + reg]) : null; const secLegacy232 = plainMap232(secMap232[String(owner)]);
  const secEntry232 = secByKey232 && plainMap232(secByKey232.userSections) ? secByKey232 : secLegacy232 && plainMap232(secLegacy232.userSections) && !regionCanonPS(secLegacy232).conflict && !(regionCanonPS(secLegacy232).given && !regionCanonPS(secLegacy232).key) && (regionCanonPS(secLegacy232).key ? regionCanonPS(secLegacy232).key === reg : reg === 'eu' || !reg) ? secLegacy232 : null;
  const histMap232 = plainMap232(store.historySectionsByAccount) || {}; const histByKey232 = reg ? plainMap232(histMap232[String(owner) + ':' + reg]) : null; const histLegacy232 = plainMap232(histMap232[String(owner)]);
  const histEntry232 = histByKey232 && plainMap232(histByKey232.historySections) ? histByKey232 : histLegacy232 && plainMap232(histLegacy232.historySections) && !regionCanonPS(histLegacy232).conflict && !(regionCanonPS(histLegacy232).given && !regionCanonPS(histLegacy232).key) && (regionCanonPS(histLegacy232).key ? regionCanonPS(histLegacy232).key === reg : reg === 'eu' || !reg) ? histLegacy232 : null; // П23HS232 голая карта истории — только eu, чужой регион свою историю не получает
  if ((!arch || typeof arch !== 'object') && !secEntry232 && !histEntry232) return false; // П23USL232+П23HS232 снимки вытеснены, а разделы и история возвращаются одни
  const setField = (key, value) => setStoreField(store, key, value); // FY14-230
  const restored = mergeHistory({
    local: (arch && Array.isArray(arch.snapshots) ? arch.snapshots : []).concat(
      Array.isArray(store.snapshots) ? store.snapshots : [],
    ),
    accountId: owner, region: reg,
    today: shiftDate(new Date().toISOString().slice(0, 10), 1),
  }).list;
  // JV20-230: восстановление атомарно — отказ записи одного поля
  // (frozen/non-writable) откатывает уже применённые, а не оставляет
  // store наполовину восстановленным при честном false.
  const planned = arch ? [['snapshots', restored]] : []; // П23USL232 без архива снимков живые снимки не трогаем
  // CM38: чужие существующие заменяются своим архивом.
  const archRegionOk = (v) => { const rc = regionCanonPS(v); return !rc.conflict && !(rc.given && !rc.key) && (!rc.key || !reg || rc.key === reg); }; /* DH1829D16-ZGP04 П24BJ-ND03 + ПDH0409D16-UV10 */
  const restoringServerZCO = !!arch && explicitOwner(arch.serverSnapshots) === owner && archRegionOk(arch.serverSnapshots) && explicitOwner(store.serverSnapshots) !== owner;
  if (restoringServerZCO) {
    planned.push(['serverSnapshots', cloneJson(arch.serverSnapshots)]);
    const stZCO = arch.serverSnapsStatus && typeof arch.serverSnapsStatus === 'object' && !Array.isArray(arch.serverSnapsStatus) && (arch.serverSnapsStatus.state === 'ok' || arch.serverSnapsStatus.state === 'error') ? { state: arch.serverSnapsStatus.state, at: typeof arch.serverSnapsStatus.at === 'string' ? arch.serverSnapsStatus.at.slice(0, 40) : null, updatedAt: typeof arch.serverSnapsStatus.updatedAt === 'string' ? arch.serverSnapsStatus.updatedAt.slice(0, 40) : (typeof arch.serverSnapshots.updatedAt === 'string' ? arch.serverSnapshots.updatedAt.slice(0, 40) : null), count: Number.isSafeInteger(arch.serverSnapsStatus.count) && arch.serverSnapsStatus.count >= 0 ? arch.serverSnapsStatus.count : null } : (typeof arch.serverSnapshots.updatedAt === 'string' ? { state: 'ok', at: null, updatedAt: arch.serverSnapshots.updatedAt.slice(0, 40), count: null } : null); /* ПDH1224D16-ZCO05 дата серверных данных восстанавливается с архивными снимками, устаревание честно */
    if (stZCO) planned.push(['serverSnapsStatus', stZCO]);
  }
  if (arch && explicitOwner(arch.dailyBase) === owner && archRegionOk(arch.dailyBase) && explicitOwner(store.dailyBase) !== owner) {
    planned.push(['dailyBase', cloneJson(arch.dailyBase)]);
  }
  // ПDH0409D16-UV11: tank/mastery/cmp восстанавливаются только из
  // архива владельца: текущие снимки store без доказанного владельца
  // не подмешиваются (изоляция при смене аккаунта), чужие очищаются.
  if (arch) for (const kEW of ['tankSnapshots', 'masterySnapshots'])
    planned.push([kEW, mergeDaySnapsEW(arch[kEW], null)]);
  {
    const archCmp =
      arch?.cmpSnapshots && typeof arch.cmpSnapshots === 'object' && !Array.isArray(arch.cmpSnapshots)
        ? arch.cmpSnapshots
        : {};
    const mergedCmp = Object.assign({}, cloneJson(archCmp));
    const cmpKeys = Object.keys(mergedCmp) /* DH0746D16-WV06 архив — та же валидированная сортировка, что основная копия выше */
      .sort((a, b) => { const msWV = (k) => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(mergedCmp[k]?.date || '')); if (!m) return -Infinity; const tt = Date.UTC(+m[1], +m[2] - 1, +m[3]); const dt = new Date(tt); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3] ? tt : -Infinity; }; return msWV(a) - msWV(b) || String(a).localeCompare(String(b)); })
      .slice(-50);
    const cappedCmp = {};
    cmpKeys.forEach((k) => {
      cappedCmp[k] = mergedCmp[k];
    });
    if (arch) planned.push(['cmpSnapshots', cappedCmp]);
  }
  // ПDH0519-AX7: будущая/битая метка из архива не восстанавливается.
  if (
    arch &&
    !store.lastServerSnapsFetchAt &&
    typeof arch.lastServerSnapsFetchAt === 'number' &&
    arch.lastServerSnapsFetchAt > 0 &&
    arch.lastServerSnapsFetchAt <= Date.now() + 300000
  ) {
    planned.push(['lastServerSnapsFetchAt', arch.lastServerSnapsFetchAt]);
  }
  const sectionsSrc232 = secEntry232 ? secEntry232.userSections : arch && plainMap232(arch.userSections) ? arch.userSections : null;
  if (sectionsSrc232) { const us232 = cleanUserSections232(sectionsSrc232); for (const f232 of USER_SECTIONS232) planned.push([f232, us232[f232]]); } // П23USL232 возврат своих разделов из отдельной карты; старый архив без них честно пуст
  if (histEntry232) { const hs232 = cleanHistorySections232(histEntry232.historySections, owner, reg); for (const f232 of HISTORY_SECTIONS232) planned.push([f232, hs232[f232]]); } // П23HS232 возврат своей истории поименно; старый архив без карты истории честно пуст
  const applied = [];
  for (const [key, value] of planned) {
    let prevValue;
    try {
      prevValue = store[key];
    } catch (_e) {
      prevValue = undefined;
    }
    if (!setField(key, value)) {
      for (const [doneKey, donePrev] of applied.reverse()) setField(doneKey, donePrev);
      return false;
    }
    applied.push([key, prevValue]);
  }
  // П24BJ-ND03 + П21LEG: legacy, восстановленный eu, помечается
  // принятым eu; чужой регион не переименовывает и не удаляет.
  if (arch && reg === 'eu' && arch === archLegacy && !explicitRegion(arch) && store.snapshotsByAccount && typeof store.snapshotsByAccount === 'object') { /* DH1829D16-ZGP04 */
    if (setStoreField(store.snapshotsByAccount, String(owner) + ':' + reg, Object.assign({}, arch, { region: reg }))) delete store.snapshotsByAccount[String(owner)];
  }
  if (reg === 'eu' && secEntry232 && secEntry232 === secLegacy232 && !explicitRegion(secEntry232) && plainMap232(store.userSectionsByAccount) && setStoreField(store.userSectionsByAccount, String(owner) + ':' + reg, Object.assign({}, secEntry232, { region: reg }))) delete store.userSectionsByAccount[String(owner)]; // П23USL232 голая карта принята eu
  if (reg === 'eu' && histEntry232 && histEntry232 === histLegacy232 && !explicitRegion(histEntry232) && plainMap232(store.historySectionsByAccount) && setStoreField(store.historySectionsByAccount, String(owner) + ':' + reg, Object.assign({}, histEntry232, { region: reg }))) delete store.historySectionsByAccount[String(owner)]; // П23HS232 голая карта истории принята eu
  return true;
}

module.exports = {
  KEEP_DAYS: KEEP_DAYS,
  validDate: validDate,
  shiftDate: shiftDate,
  dayDiff: dayDiff,
  fmtDate: fmtDate,
  cleanEntry: cleanEntry,
  mergeDay: mergeDay,
  mergeHistory: mergeHistory,
  pruneList: pruneList,
  recordDay: recordDay,
  ensureDailyBase: ensureDailyBase,
  periodDelta: periodDelta,
  rangeDelta: rangeDelta,
  dailySeries: dailySeries,
  archiveAccount: archiveAccount, USER_SECTIONS232: USER_SECTIONS232, rescueUserSections232: rescueUserSections232, HISTORY_SECTIONS232: HISTORY_SECTIONS232, ACCOUNT_SECTION_FATE232: ACCOUNT_SECTION_FATE232, cleanHistorySections232: cleanHistorySections232, // П23US232+П23USL232+П23HS232
  restoreAccount: restoreAccount,
  mergeImported: mergeImported,
  snapshotStatus: snapshotStatus,
};
