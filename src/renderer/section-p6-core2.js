// section-p6-core2.js — распил section-p6-core.js под лимит 600 строк
// (П23P6S232, контроль качества 23 Dec 2026 09:24 CET: ядро выросло до
// 1054 строк при капе 1052): №120 календарь и №121 recap вынесены
// дословно, без изменения поведения. Зависимости от ядра передаются
// поименно фабрике; в браузере грузится ПЕРЕД section-p6-core.js
// (root.SectionP6Core2), в Node ядро требует его само. API прежний:
// calendarModel/recapModel/WEEKDAYS_RU реэкспортируются ядром (===).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.SectionP6Core2 = factory;
})(typeof self !== 'undefined' ? self : this, (deps) => {
  const { num, capNum, capInt, wn8Num, trunc, strOr, pctOf, fmtInt, topTanksModel } = deps;
  // ---------- №120: календарь / тепловая карта ----------
  const WEEKDAYS_RU = [
    'понедельник',
    'вторник',
    'среда',
    'четверг',
    'пятница',
    'суббота',
    'воскресенье',
  ];
  // П27HE-YE01: один строгий календарь для валидации, сдвига и дня
  // недели: год меньше 100 — явная установка (Date.UTC(99,..) дал бы
  // 1999), результат сдвига насыщается на границах YYYY-MM-DD, а не
  // печатает '00-1-12-31' у года 0000.
  function utcDay(y, mo, da) {
    const d = new Date(Date.UTC(2000, mo - 1, da));
    d.setUTCFullYear(y);
    return d;
  }
  function dayKeyValid(s) {
    if (typeof s !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const d = utcDay(+m[1], +m[2], +m[3]);
    return (
      d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
    );
  }
  function shiftDay(s, delta) {
    const p = s.split('-');
    const d = utcDay(+p[0], +p[1], +p[2]);
    d.setUTCDate(d.getUTCDate() + delta);
    const y = d.getUTCFullYear();
    if (Number.isNaN(y) || y < 0) return '0000-01-01';
    if (y > 9999) return '9999-12-31';
    return (
      String(y).padStart(4, '0') +
      '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getUTCDate()).padStart(2, '0')
    );
  }
  function calendarModel(days, todayStr, spanDays) {
    let span = Math.min(182, Math.max(7, Math.round(spanDays) || 84));
    if (!dayKeyValid(todayStr)) return { available: false, note: 'Нет сегодняшней даты.' };
    // П27HE-YE01: окно не уходит раньше 0000-01-01 — ячейки до него не
    // представимы как YYYY-MM-DD и не дублируются насыщением shiftDay.
    const tp = todayStr.split('-');
    const maxSpan =
      Math.floor(
        (utcDay(+tp[0], +tp[1], +tp[2]).getTime() - utcDay(0, 1, 1).getTime()) / 86400000,
      ) + 1;
    if (span > maxSpan) span = Math.max(1, maxSpan);
    const byDate = {};
    // П27HI-ZB06: период между снимками (spanDays/start–end) — не бои
    // дня начала: хранится отдельно, ячейки покрытых дней помечены
    // period, в итоги по дням недели и playedDays не приписывается.
    const periods = [];
    const periodSeen = new Set();
    let invalidDays = 0;
    const invalidDatesZJX =
      new Set(); /* DH2239D16-ZJX05 агрегат дублей сверх капа дня — недостоверная дата */
    const spanStart = shiftDay(todayStr, -(span - 1)); // HD16-230
    // DH-K8: скан входа ограничен последними 2000 записями (окно ≤182 дн.).
    (Array.isArray(days) ? days.slice(-2000) : []).forEach((d) => {
      if (!d || !dayKeyValid(d.date)) return;
      const pStart = dayKeyValid(d.startDate) ? d.startDate : d.date;
      const ordOf = (x) => {
        const q = x.split('-');
        return Math.round(utcDay(+q[0], +q[1], +q[2]).getTime() / 86400000);
      };
      // П28JO-ZY01: без капа 366; конец периода не дальше сегодня.
      const spanIn =
        Number.isInteger(d.spanDays) && d.spanDays > 1
          ? Math.min(d.spanDays, Math.max(1, ordOf(todayStr) - ordOf(pStart) + 1))
          : 1;
      let pEnd = dayKeyValid(d.endDate) && d.endDate >= pStart ? d.endDate : null;
      if (!pEnd && spanIn > 1) pEnd = d.date > pStart ? d.date : shiftDay(pStart, spanIn - 1);
      const pDays = pEnd ? ordOf(pEnd) - ordOf(pStart) + 1 : 1;
      const isPeriod = pDays > 1;
      if (isPeriod) {
        if (pEnd < spanStart || pStart > todayStr) return; // период вне окна
      } else if (d.date < spanStart || d.date > todayStr) return; // вне окна — не invalid
      // ПAA7-230: дробные бои/победы — битые данные, не округляем.
      // ПLZ3-230: явный снимок 0 боёв/0 побед — валидный пустой
      // день, а не битые данные.
      // ПAL-CX04: явный ноль попадает в byDate и отличим от отсутствия
      // снимка; реальный день того же числа ноль перекрывает.
      if (d.battles === 0 && d.wins === 0) {
        if (isPeriod) {
          const zKey = pStart + '|' + pEnd + '|0|0';
          if (!periodSeen.has(zKey)) {
            periodSeen.add(zKey);
            periods.push({
              startDate: pStart,
              endDate: pEnd,
              periodDays: pDays,
              battles: 0,
              wins: 0,
              winrate: null,
              avgDamage: null,
              wn8: null,
              explicitZero: true,
            });
          }
          return;
        }
        if (!byDate[d.date])
          byDate[d.date] = {
            date: d.date,
            battles: 0,
            wins: 0,
            winrate: null,
            avgDamage: null,
            wn8: null,
            explicitZero: true,
          };
        return;
      }
      const b =
        capInt(d.battles, 1000 * pDays) > 0
          ? d.battles
          : null; /* DH2239D16-ZJX05 кап 1000 боёв на день периода, как web HC08, не плоские 100000 */
      const w = Number.isInteger(d.wins) && d.wins >= 0 ? d.wins : null;
      const winsMissingZJX =
        d.wins === undefined ||
        d.wins ===
          null; /* DH2239D16-ZJX04 неизвестные победы не гасят известные бои/винрейт, как web и график */
      const wrFieldZJX =
        typeof d.winrate === 'number' &&
        Number.isFinite(d.winrate) &&
        d.winrate >= 0 &&
        d.winrate <= 100
          ? d.winrate
          : null;
      if (!b || (w == null && !winsMissingZJX) || (w != null && w > b)) {
        invalidDays++;
        return;
      }
      if (!isPeriod && invalidDatesZJX.has(d.date)) return;
      if (isPeriod) {
        const pKey = pStart + '|' + pEnd + '|' + b + '|' + w;
        if (!periodSeen.has(pKey)) {
          periodSeen.add(pKey);
          periods.push({
            startDate: pStart,
            endDate: pEnd,
            periodDays: pDays,
            battles: b,
            wins: w,
            winrate: w != null ? pctOf(w, b) : wrFieldZJX /* DH2239D16-ZJX04 */,
            avgDamage: capNum(d.avgDamage, 20000),
            wn8: wn8Num(d.wn8),
          });
        }
        return;
      }
      const prev = byDate[d.date] && !byDate[d.date].explicitZero ? byDate[d.date] : null;
      if (!prev) {
        byDate[d.date] = {
          date: d.date,
          battles: b,
          wins: w,
          winrate: w != null ? pctOf(w, b) : wrFieldZJX /* DH2239D16-ZJX04 */,
          avgDamage: capNum(d.avgDamage, 20000), // EW22-230
          wn8: wn8Num(d.wn8),
        };
        return;
      }
      // CQ20: dokladny duplikat dnia nie podwaja.
      if (
        prev.battles === b &&
        prev.wins === w &&
        prev.wn8 === wn8Num(d.wn8) &&
        prev.avgDamage === capNum(d.avgDamage, 20000)
      )
        return;
      // ПAA7-230: дубль даты суммируется, а не затирает бои дня;
      // средние — взвешенно, неизвестное у одной части — null.
      const totalB = prev.battles + b;
      if (totalB > 1000) {
        delete byDate[d.date];
        invalidDatesZJX.add(d.date);
        invalidDays++;
        return;
      } /* DH2239D16-ZJX05 */
      const weighted = (a, c) =>
        a != null && c != null
          ? (() => {
              const m = (a * prev.battles + c * b) / totalB;
              return m > 0 && Math.round(m) === 0 ? m : Math.round(m);
            })()
          : null; /* DH2239D16-ZJX06 малое ненулевое среднее не ложный ноль, как UY08 */
      prev.avgDamage = weighted(prev.avgDamage, capNum(d.avgDamage, 20000));
      prev.wn8 = weighted(prev.wn8, wn8Num(d.wn8));
      const wrNewZJX = w != null ? pctOf(w, b) : wrFieldZJX;
      prev.winrate =
        prev.wins != null && w != null
          ? pctOf(prev.wins + w, totalB)
          : prev.winrate != null && wrNewZJX != null
            ? Math.round(((prev.winrate * prev.battles + wrNewZJX * b) / totalB) * 100) / 100
            : null; /* DH2239D16-ZJX04 слияние с неизвестными победами — винрейт по знаменателям частей */
      prev.battles = totalB;
      prev.wins = prev.wins != null && w != null ? prev.wins + w : null;
    });
    const cells = [];
    // ПBJ7-230: дни недели по языку интерфейса через Intl (WEEKDAYS_RU —
    // fallback, если Intl недоступен).
    const weekdayNames = (() => {
      try {
        const locRaw = String(
          (typeof document !== 'undefined' && document.documentElement.lang) || 'ru',
        )
          .trim()
          .toLowerCase()
          .split(/[-_]/)[0];
        const loc =
          locRaw === 'en' ? 'en-US' : locRaw === 'uk' || locRaw === 'ua' ? 'uk-UA' : 'ru-RU'; // ZDF01
        const fmt = new Intl.DateTimeFormat(loc, { weekday: 'long' });
        // 2024-01-01 — понедельник.
        return [0, 1, 2, 3, 4, 5, 6].map((i) => fmt.format(new Date(2024, 0, 1 + i)));
      } catch (_e) {
        return WEEKDAYS_RU;
      }
    })();
    const weekday = weekdayNames.map((name, i) => ({
      index: i,
      name: name,
      battles: 0,
      wins: 0,
      days: 0,
      winrate: null,
    }));
    let totalBattles = 0;
    let totalWins = 0;
    let playedDays = 0;
    // П27HI-ZB06: бои периода — в общий итог один раз и отдельной
    // строкой periodBattles, не в день недели и не в playedDays;
    // покрытые ячейки помечены period с полным интервалом.
    // П28JO-ZY03: период шире окна (начало до окна или конец после
    // сегодня) в итог окна не входит — отдельной строкой
    // widePeriodBattles «бои за весь период»; покрытые дни окна
    // итерируются только по пересечению с окном (без висяка на
    // периоде в тысячи дней).
    let periodBattles = 0;
    let periodWins = 0;
    let wrWinsZJX = 0;
    let wrDenomZJX = 0;
    let winsUnknownZJX = false; /* DH2239D16-ZJX04 знаменатель винрейта — известная часть */
    let widePeriodBattles = 0;
    let periodCoveredDays = 0;
    let overlappedPeriodsWE = 0;
    const periodByDate = {};
    const periodsZJX = periods.filter(
      (per) =>
        !(
          per.explicitZero /* DH2239D16-ZJX01 явный нулевой период не гасит реальный день/период внутри */ &&
          (Object.values(byDate).some(
            (e) => e && e.battles > 0 && e.date >= per.startDate && e.date <= per.endDate,
          ) ||
            periods.some(
              (o) =>
                o !== per &&
                o.battles > 0 &&
                o.startDate <= per.endDate &&
                per.startDate <= o.endDate,
            ))
        ),
    );
    const keptPeriodsWE = (() => {
      const sorted = periodsZJX
        .slice()
        .sort((a, b) =>
          a.startDate < b.startDate
            ? -1
            : a.startDate > b.startDate
              ? 1
              : a.endDate > b.endDate
                ? -1
                : a.endDate < b.endDate
                  ? 1
                  : b.battles - a.battles || b.wins - a.wins,
        );
      const kept = [];
      let lastEnd = '';
      for (const per of sorted) {
        if (lastEnd && per.startDate <= lastEnd) {
          overlappedPeriodsWE++;
          continue;
        }
        kept.push(per);
        lastEnd = per.endDate;
      }
      return kept;
    })();
    keptPeriodsWE.forEach((per) => {
      if (per.startDate < spanStart || per.endDate > todayStr) {
        widePeriodBattles += per.battles;
      } else {
        periodBattles += per.battles;
        periodWins += per.wins || 0;
        if (per.wins != null) {
          wrWinsZJX += per.wins;
          wrDenomZJX += per.battles;
        } else if (per.winrate != null && per.battles > 0) {
          wrWinsZJX += (per.winrate / 100) * per.battles;
          wrDenomZJX += per.battles;
          winsUnknownZJX = true;
        } else if (per.battles > 0) winsUnknownZJX = true;
      }
      const from = per.startDate < spanStart ? spanStart : per.startDate;
      const to = per.endDate > todayStr ? todayStr : per.endDate;
      for (let cd = from; cd <= to; cd = shiftDay(cd, 1)) {
        if (!periodByDate[cd]) periodCoveredDays++;
        periodByDate[cd] = per;
      }
    });
    totalBattles += periodBattles;
    totalWins += periodWins;
    for (let i = span - 1; i >= 0; i--) {
      const date = shiftDay(todayStr, -i);
      let data = byDate[date] || null;
      const per = periodByDate[date] || null;
      if (per && !data) {
        data = {
          date: date,
          battles: per.battles,
          wins: per.wins,
          winrate: per.winrate,
          avgDamage: per.avgDamage,
          wn8: per.wn8,
          explicitZero: !!per.explicitZero,
          period: true,
          periodDays: per.periodDays,
          periodStart: per.startDate,
          periodEnd: per.endDate,
        };
      } else if (per && data) {
        // День внутри периода с собственной записью: бои дня не
        // двоятся с периодом в дне недели — ячейка помечена, а
        // дневной итог ниже пропускается как приписанный.
        data = Object.assign({}, data, {
          period: true,
          periodDays: per.periodDays,
          periodStart: per.startDate,
          periodEnd: per.endDate,
          periodBattles: per.battles,
          periodWins: per.wins,
          periodWinrate: per.winrate /* DH2239D16-ZJX03 подпись периода — числа периода */,
        });
      }
      cells.push({ date: date, data: data });
      if (data && data.battles > 0 && !data.period) {
        playedDays++;
        totalBattles += data.battles;
        totalWins += data.wins || 0;
        if (data.wins != null) {
          wrWinsZJX += data.wins;
          wrDenomZJX += data.battles;
        } else if (data.winrate != null) {
          wrWinsZJX += (data.winrate / 100) * data.battles;
          wrDenomZJX += data.battles;
          winsUnknownZJX = true;
        } else winsUnknownZJX = true;
        const p = date.split('-');
        const wd = (utcDay(+p[0], +p[1], +p[2]).getUTCDay() + 6) % 7;
        weekday[wd].battles += data.battles;
        weekday[wd].wins += data.wins || 0;
        if (data.wins != null) {
          weekday[wd].wrWinsZJX = (weekday[wd].wrWinsZJX || 0) + data.wins;
          weekday[wd].wrDenomZJX = (weekday[wd].wrDenomZJX || 0) + data.battles;
        } else if (data.winrate != null) {
          weekday[wd].wrWinsZJX =
            (weekday[wd].wrWinsZJX || 0) + (data.winrate / 100) * data.battles;
          weekday[wd].wrDenomZJX = (weekday[wd].wrDenomZJX || 0) + data.battles;
        }
        weekday[wd].days++;
      }
    }
    weekday.forEach((w) => {
      w.winrate = w.wrDenomZJX
        ? Math.min(100, Math.max(0, Math.round((w.wrWinsZJX / w.wrDenomZJX) * 10000) / 100))
        : null; /* DH2239D16-ZJX04 */
      if (w.winrate != null && w.wrWinsZJX < w.wrDenomZJX && w.winrate >= 100) w.winrate = 99.99;
      if (w.winrate != null && w.wrWinsZJX > 0 && w.winrate <= 0) w.winrate = 0.01;
    });
    const enough = weekday.filter((w) => w.battles >= 10 && w.winrate != null);
    let best = null;
    let worst = null;
    if (enough.length >= 2) {
      // П27FA-VQ01: лучший/худший день — по точной дроби wins/battles
      // (перекрёстное умножение), округлённый winrate только для печати.
      const sorted = enough
        .slice()
        .sort(
          (x, y) =>
            (y.wrWinsZJX || 0) * (x.wrDenomZJX || 0) - (x.wrWinsZJX || 0) * (y.wrDenomZJX || 0) ||
            y.battles - x.battles,
        ); /* DH2239D16-ZJX04 точная дробь известной части */
      best = sorted[0];
      worst = sorted[sorted.length - 1];
      if (
        (best.wrWinsZJX || 0) * (worst.wrDenomZJX || 0) ===
        (worst.wrWinsZJX || 0) * (best.wrDenomZJX || 0)
      ) {
        best = null;
        worst = null;
      } else {
        // ПDH0304D16-UB03: точная ничья на одном краю — край честно null,
        // как при полной ничьей, а не день с большим числом боёв.
        const second = sorted[1];
        const preLast = sorted[sorted.length - 2];
        if (
          second &&
          (best.wrWinsZJX || 0) * (second.wrDenomZJX || 0) ===
            (second.wrWinsZJX || 0) * (best.wrDenomZJX || 0)
        )
          best = null;
        if (
          preLast &&
          (worst.wrWinsZJX || 0) * (preLast.wrDenomZJX || 0) ===
            (preLast.wrWinsZJX || 0) * (worst.wrDenomZJX || 0)
        )
          worst = null;
      }
    }
    weekday.forEach((w) => {
      w.knownBattles = w.wrDenomZJX || 0; // П23CAL234 знаменатель известной части наружу поименно
      delete w.wrWinsZJX;
      delete w.wrDenomZJX;
    });
    return {
      available: cells.some((c) => c.data),
      spanDays: span,
      cells: cells,
      weekday: weekday,
      bestWeekday: best,
      worstWeekday: worst,
      playedDays: playedDays,
      periodBattles: periodBattles,
      widePeriodBattles: widePeriodBattles, // П28JO-ZY03
      periodDays: periodCoveredDays,
      totalBattles: totalBattles,
      winrateKnownBattles: wrDenomZJX, // П23CAL234 (QC 23:39)
      winrate: !winsUnknownZJX
        ? pctOf(totalWins, totalBattles)
        : wrDenomZJX
          ? (() => {
              let v = Math.round((wrWinsZJX / wrDenomZJX) * 10000) / 100;
              if (wrWinsZJX < wrDenomZJX && v >= 100) v = 99.99;
              if (wrWinsZJX > 0 && v <= 0) v = 0.01;
              return v;
            })()
          : null /* DH2239D16-ZJX04 */,
      invalidDays: invalidDays,
      overlappedPeriods: overlappedPeriodsWE, // ПDH0609D16-WE01
      note:
        'Пустая ячейка — нет снимка за день, а не ноль боёв; явный снимок с нулём подписан «0 боёв». Штриховая ячейка — период между снимками: бои за весь период, по дням неизвестно, в итоги по дням недели не приписываются.' +
        (overlappedPeriodsWE > 0
          ? ' Перекрывающихся периодов не включено в итог повторно: ' +
            overlappedPeriodsWE +
            ', чтобы не двоить бои.'
          : '') +
        (widePeriodBattles > 0
          ? ' Период шире окна: боёв за весь период ' +
            fmtInt(widePeriodBattles) + // ПDH0546D16-VY03 нота календаря с группировкой тысяч
            ', в итог окна не включены.'
          : '') +
        ' WN8 дня не считается: снимки не хранят засвет и фраги по дням.',
    };
  }
  // ---------- №121: recap «Мой путь» ----------
  function recapModel(input) {
    const i = input || {};
    const c = i.career || {};
    const battles = capInt(c.regularBattles, 1000000);
    const created = num(i.createdAt != null ? i.createdAt : c.createdAt);
    const now = num(i.now) || Date.now();
    let years = null;
    // EW23-230: createdAt=1s (1970) to nie lata w grze; Blitz od 2014.
    // ПDH0214D16-TM05: сек/мс одним порогом 1e12; годы по годовщинам.
    const createdMsTM = created && created > 0 ? (created < 1e12 ? created * 1000 : created) : null;
    if (createdMsTM && createdMsTM >= 1388534400000 && createdMsTM <= now) {
      const cD = new Date(createdMsTM);
      let wholeTM = new Date(now).getUTCFullYear() - cD.getUTCFullYear();
      // biome-ignore format: компактно (ratchet строк модуля)
      const annivTM = (yy) => Date.UTC(yy, cD.getUTCMonth(), cD.getUTCDate(), cD.getUTCHours(), cD.getUTCMinutes(), cD.getUTCSeconds(), cD.getUTCMilliseconds());
      if (annivTM(cD.getUTCFullYear() + wholeTM) > now) wholeTM -= 1;
      const prevTM = annivTM(cD.getUTCFullYear() + wholeTM);
      // biome-ignore format: компактно (ratchet строк модуля)
      const y = Math.floor((wholeTM + (now - prevTM) / (annivTM(cD.getUTCFullYear() + wholeTM + 1) - prevTM)) * 10) / 10;
      // П28KY28-LB09: молодой аккаунт — честное «<0.1», не голый 0 лет;
      // создан ровно сейчас — тот же край, не «—» вперемешку с 0.
      years = y > 30 ? null : y === 0 ? '<0.1' : y;
    }
    const top = topTanksModel(i.topTanks, 1)[0] || null;
    const hist = (Array.isArray(i.battleHistory) ? i.battleHistory : []).filter(
      (e) => e && e.battles === 1 && capInt(e.damage, 30000) != null,
    );
    const bestBattle = hist.length ? hist.reduce((m, e) => (e.damage > m.damage ? e : m)) : null;
    const medals = i.medals && typeof i.medals === 'object' ? i.medals : null;
    const mOwned = medals ? capInt(medals.owned != null ? medals.owned : medals.got, 100000) : null;
    const mTotal = medals ? capInt(medals.total, 100000) : null;
    return {
      nickname: trunc(strOr(i.nickname, strOr(c.nickname, 'Игрок')), 32),
      periodLabel: trunc(strOr(i.periodLabel, 'за всё время (официальные данные)'), 80),
      empty: !battles,
      yearsInGame: years,
      battles: battles,
      winrate: pctOf(c.wins, battles),
      totalDamage: battles
        ? capInt(
            c.damageDealt,
            battles === 1 ? 30000 : 20000 * battles,
          ) /* П23CAL234 потолок зависит от боёв */
        : null,
      avgDamage:
        battles &&
        capInt(
          c.damageDealt,
          battles === 1 ? 30000 : 20000 * battles,
        ) /* П23CAL234 потолок зависит от боёв */ != null
          ? c.damageDealt > 0 && Math.round(c.damageDealt / battles) === 0
            ? '<1' /* П23CAL234 ненулевой суммарный не ложный ноль */
            : Math.round(c.damageDealt / battles)
          : null,
      frags: battles ? capInt(c.frags, Math.max(7 * battles, 14)) : null, // DH0109D17-ZLO03
      medalsOwned: mOwned != null && mTotal != null && mOwned > mTotal ? null : mOwned, // EW23-230
      medalsTotal: mTotal,
      bestTank: top,
      bestBattle: bestBattle
        ? {
            damage: bestBattle.damage,
            tank: trunc(strOr(bestBattle.tank, ''), 48) || null,
            // HD15-230: at — только строка/конечное число, не объект.
            at:
              typeof bestBattle.at === 'string'
                ? trunc(bestBattle.at, 64) || null
                : num(bestBattle.at),
          }
        : null,
      recordDamage: capInt(c.recordDamage, 30000),
      note:
        years == null
          ? 'Дата создания аккаунта сервером не отдана в текущих данных — «лет в игре» честно «—».'
          : '',
    };
  }
  return {
    calendarModel: calendarModel,
    recapModel: recapModel,
    WEEKDAYS_RU: WEEKDAYS_RU,
  };
});
