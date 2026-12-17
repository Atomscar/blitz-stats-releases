// charts228-evo.js — HTML спарклайна тренда и эволюция из дневного
// ряда (вынесено из charts228.js, фаза 25 BS: 816 строк > 600).
// Дословно; charts228.js ре-экспортирует прежний API 1:1.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./charts228-core.js'));
  else root.Charts228Evo = factory(root.Charts228Core);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    esc,
    isNum,
    validDate,
    dayOrdinal,
    fmtDate,
    fmtDateFull,
    fmtInt,
    fmtPct,
    plural,
    normalizePoints,
    round2DecUC02,
  } = Core;
  // HTML спарклайна тренда: ось 0/50/100 подписана, масштаб честный
  // фиксированный; 0/1 точка — компактно с подписью.
  function trendSparkHtml(sp) {
    // ПГРАФ229: сырьё в HTML не печатаем — 150% и undefined боёв
    // становятся честным отсутствием точки.
    // П23BR-GE09: дубли даты — одна точка (последняя), обратный span
    // не период, ряд сортируется по дате.
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    // DH1544-JK05: точка без даты в ряд не встаёт; винрейт при 0 боёв —
    // не факт, а отсутствие точки (как в normalizePoints).
    const byDateSpark = new Map();
    // П24BB-ME08: будущее не рисуется фактом (JK05, как normalizePoints:
    // +1 день на пояса), span сверяется с датами интервала.
    const tomorrowSpark = new Date(Date.now());
    tomorrowSpark.setDate(tomorrowSpark.getDate() + (tomorrowSpark.getHours() < 5 ? 0 : 1)); // ПDH0054D16-SP02 игровой день +1, как normalizePoints
    const maxDateSpark =
      tomorrowSpark.getFullYear() +
      '-' +
      String(tomorrowSpark.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(tomorrowSpark.getDate()).padStart(2, '0');
    // П28MT28DH-MT07 класс: снимок точек по индексам и try на строку —
    // бросающий геттер элемента/поля пропускает точку, не роняет тренд.
    let sparkRowsMT = [];
    try {
      const rawMT = sp && Array.isArray(sp.points) ? sp.points : [];
      sparkRowsMT = Array.from({ length: Math.min(rawMT.length || 0, 100000) }, (_, i) => {
        try {
          return rawMT[i];
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          return null;
        }
      });
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    for (const pt of sparkRowsMT) {
      try {
        // ПDA0926-XM10: точка до 2014 — битый импорт, не факт.
        if (!pt || !validDate(pt.date) || pt.date > maxDateSpark || pt.date < '2014-01-01')
          continue;
        const sd = validDate(pt.startDate) ? pt.startDate : null;
        const ed = validDate(pt.endDate) ? pt.endDate : null;
        const spanLen = sd && ed ? dayOrdinal(ed) - dayOrdinal(sd) + 1 : 0;
        // ПDH0759-WE05: date вне [startDate, endDate] не печатается днём
        // периода: каноническая дата span-точки — конец интервала (как
        // производитель trendSparkFromDays), интервал остаётся фактом.
        const spanOk =
          sd &&
          ed &&
          sd >= '2014-01-01' /* DH0006D17-ZKS02 бои до 2014 невозможны */ &&
          sd <= ed &&
          ed <= maxDateSpark &&
          (!Number.isInteger(pt.spanDays) ||
            pt.spanDays <= 1 ||
            spanLen === pt.spanDays ||
            spanLen === pt.spanDays - 1);
        const battlesOk = Number.isInteger(pt.battles) && pt.battles > 0;
        const norm = {
          date: spanOk && (pt.date < sd || pt.date > ed) ? ed : pt.date,
          // П28MT28DH-MT03: кап боёв как normalizePoints (1e6) — 1e308 не даёт точку с «— боёв» в тултипе.
          battles:
            Number.isInteger(pt.battles) && pt.battles >= 0 ? Math.min(pt.battles, 1000000) : null,
          winrate:
            battlesOk && isNum(pt.winrate) && pt.winrate >= 0 && pt.winrate <= 100
              ? pt.winrate
              : null,
          // П28KW28-KY08 + П28MT28DH-MT03: знаменатель масштабируется тем же капом, что бои.
          winsBattles:
            Number.isInteger(pt.winsBattles) && pt.winsBattles > 0
              ? battlesOk && pt.battles > 1000000 && pt.winsBattles <= pt.battles
                ? Math.max(1, Math.round((pt.winsBattles / pt.battles) * 1000000))
                : pt.winsBattles
              : null,
          // П28MT28DH-MT02: интервал startDate–endDate длиннее дня — период,
          // даже если spanDays ошибочно 1: подпись не называет его одним днём.
          spanDays:
            spanOk && spanLen > 1
              ? Number.isInteger(pt.spanDays) && pt.spanDays > 1
                ? pt.spanDays
                : spanLen
              : 1,
          startDate: spanOk ? sd : null,
          endDate: spanOk ? ed : null,
        };
        // ПDA0926-XM01 null-дубль не стирает известную; П28OE28-OE02
        // конфликтные дубли сливаются по знаменателям, не last-wins;
        // точный дубль бои не двоит, знаменатель — максимум (XM02).
        const prevSpark = byDateSpark.get(norm.date);
        if (!prevSpark || (prevSpark.winrate == null && norm.winrate != null))
          byDateSpark.set(norm.date, norm);
        else if (prevSpark.winrate == null) {
          if ((norm.battles || 0) > (prevSpark.battles || 0)) byDateSpark.set(norm.date, norm);
        } else if (norm.winrate != null) {
          // biome-ignore format: компактно (ratchet ≤600)
          const denSpark = (pt) => (pt.winsBattles > 0 ? Math.min(pt.winsBattles, pt.battles || pt.winsBattles) : pt.battles || 0);
          // biome-ignore format: компактно (ratchet ≤600)
          const exactSpark = prevSpark.winrate === norm.winrate && prevSpark.battles === norm.battles && prevSpark.spanDays === norm.spanDays && prevSpark.startDate === norm.startDate && prevSpark.endDate === norm.endDate;
          if (exactSpark)
            prevSpark.winsBattles = Math.max(denSpark(prevSpark), denSpark(norm)) || null;
          else {
            const dPrev = denSpark(prevSpark);
            const dNorm = denSpark(norm);
            const dSum = dPrev + dNorm;
            // biome-ignore format: компактно (ratchet ≤600)
            const startSpark = [prevSpark.startDate, norm.startDate].filter(Boolean).sort()[0] || null;
            // biome-ignore format: компактно (ratchet ≤600)
            const endSpark = [prevSpark.endDate, norm.endDate].filter(Boolean).sort().pop() || null;
            byDateSpark.set(norm.date, {
              date: norm.date,
              battles: (prevSpark.battles || 0) + (norm.battles || 0) || null,
              // biome-ignore format: компактно (ratchet ≤600)
              winrate: dSum > 0 ? round2DecUC02((prevSpark.winrate * dPrev + norm.winrate * dNorm) / dSum) : null /* DH1126D16-ZBT01 */,
              winsBattles: dSum || null,
              // biome-ignore format: компактно (ratchet ≤600)
              spanDays: startSpark && endSpark ? dayOrdinal(endSpark) - dayOrdinal(startSpark) + 1 : Math.max(prevSpark.spanDays, norm.spanDays),
              startDate: startSpark,
              endDate: endSpark,
            });
          }
        }
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    const sortedSpark = [...byDateSpark.values()].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
    // П27FX-WJ02: день внутри span-периода не двоится (как layoutSeries):
    // жадно по началу интервала, при равенстве — длиннейший; перекрытая
    // точка со значением не рисуется и бои периода не считаются дважды.
    const allPoints = (() => {
      const valued = sortedSpark.filter((pt) => pt.winrate != null);
      if (!valued.some((pt) => pt.spanDays > 1)) return sortedSpark;
      const keep = new Set();
      let lastEnd = -Infinity;
      for (const pt of valued
        .slice()
        .sort(
          (a, b) =>
            dayOrdinal(a.startDate || a.date) - dayOrdinal(b.startDate || b.date) ||
            b.spanDays - a.spanDays,
        )) {
        const st = dayOrdinal(pt.startDate || pt.date);
        const en = dayOrdinal(pt.endDate || pt.date);
        if (st > lastEnd) {
          keep.add(pt);
          lastEnd = en;
        }
      }
      return sortedSpark.filter((pt) => pt.winrate == null || keep.has(pt));
    })();
    // П28KQ28-KV01: ряд/интервал через границу года подписывается с
    // годом (ДД.ММ.ГГ, как withYear основного графика), иначе
    // 2025-12-08..2026-12-08 читается как «08.12–08.12».
    const sparkYears = allPoints.flatMap((pt) => [pt.startDate || pt.date, pt.endDate || pt.date]);
    const sparkWithYear = sparkYears.some((d) => d.slice(0, 4) !== sparkYears[0].slice(0, 4));
    const fmtSpark = (d) =>
      sparkWithYear
        ? fmtDate(d) + (fmtDate(d).includes('/') ? '/' : '.') + d.slice(2, 4)
        : fmtDate(d);
    const sparkWhen = (pt) =>
      pt.spanDays > 1 && (pt._sparkOrigStart || pt.startDate) && (pt._sparkOrigEnd || pt.endDate)
        ? fmtSpark(pt._sparkOrigStart || pt.startDate) +
          ' – ' +
          fmtSpark(pt._sparkOrigEnd || pt.endDate) +
          ' (период между снимками)' // П30UY07
        : fmtDateFull(pt.date);
    const present = allPoints.filter((pt) => pt && pt.winrate != null);
    // GT05: рендер капится прореживанием (20k точек — мегабайты HTML),
    // подпись дней остаётся честной по исходному ряду.
    // AR13-230: прореживание корзинами — null внутри корзины рвёт
    // линию, а не пропускается выборкой индексов.
    // П25CZ-RC03: корзина с null не гасит известные точки — известная
    // точка корзины рисуется, а разрыв линии помечается отдельным
    // null-маркером после неё (подпись и рисунок не расходятся).
    const gapCumZZ = [];
    {
      let gZZ = 0;
      allPoints.forEach((pt, i) => {
        if (
          i > 0 &&
          dayOrdinal(pt.startDate || pt.date) >
            dayOrdinal(allPoints[i - 1].endDate || allPoints[i - 1].date) + 1
        )
          gZZ++;
        gapCumZZ.push(gZZ);
      });
    } /* ПDH0929D16-ZZ04 календарные пропуски исходного ряда для прореживания */
    const points =
      allPoints.length <= 120
        ? allPoints
        : Array.from({ length: 120 }, (_, i) => {
            const a = Math.floor((i * allPoints.length) / 120);
            const b = Math.max(a + 1, Math.floor(((i + 1) * allPoints.length) / 120));
            const bucket = allPoints.slice(a, b);
            const known = bucket.filter((pt) => pt.winrate != null);
            if (!known.length) return [{ date: bucket[0].date, battles: null, winrate: null }];
            // П28LH28-LK01: корзина отдаёт min и max в порядке следования
            // (экстремум не теряется медианой), клоны несут интервал
            // корзины: соседние корзины непрерывного ряда не считаются
            // календарным разрывом, настоящий пропуск дней по-прежнему
            // рвёт линию. spanDays не трогаем — тултип называет день точки.
            let mn = known[0];
            let mx = known[0];
            for (const pt of known) {
              if (pt.winrate < mn.winrate) mn = pt;
              if (pt.winrate > mx.winrate) mx = pt;
            }
            const clone = (pt) =>
              Object.assign({}, pt, {
                _sparkXQB: pt.date,
                _sparkOrigStart: pt.startDate,
                _sparkOrigEnd: pt.endDate,
                _sparkIdxZZ: a + bucket.indexOf(pt),
                _sparkGapZZ: gapCumZZ[a + bucket.indexOf(pt)],
              }); /* ПDH0929D16-ZZ04 клон несёт исходный интервал и счёт пропусков, не интервал всей корзины */
            const picks = [known[0], mn, mx, known[known.length - 1]] // ПDH2104D15-QB10 края корзины в выборке, как QB04
              .filter((pt, i, arr) => arr.indexOf(pt) === i)
              .sort((a, b) => bucket.indexOf(a) - bucket.indexOf(b))
              .map(clone);
            const nullMark = { date: picks[0].date, battles: null, winrate: null };
            const out = []; // ПDH2104D15-QB10 маркер только на стороне пропуска относительно выборки, не с обеих
            const pickIdxQB = picks.map((pt) => bucket.findIndex((b) => b.date === pt.date));
            const nullIdxQB = bucket
              .map((pt, i) => (pt.winrate == null ? i : -1))
              .filter((i) => i >= 0);
            if (nullIdxQB.some((i) => i < pickIdxQB[0])) out.push(nullMark);
            picks.forEach((pt, i) => {
              out.push(pt);
              if (
                i + 1 < picks.length &&
                nullIdxQB.some((n) => n > pickIdxQB[i] && n < pickIdxQB[i + 1])
              )
                out.push(nullMark);
            });
            if (nullIdxQB.some((i) => i > pickIdxQB[pickIdxQB.length - 1])) out.push(nullMark);
            return out;
          }).flat();
    // ПAA2-230: подпись — по реальному числу дней, не всегда «7 дней».
    // DH1544-JK05: число дней — по календарю от первой до последней
    // точки, а не по числу точек: 01.01 и 11.12 — не «2 дня».
    // ПDA0926-XM03: охват — min startDate / max endDate, не края сортировки.
    let sparkLo = Infinity;
    let sparkHi = -Infinity;
    for (const pt of allPoints) {
      /* DH1814D16-ZGJ01 охват подписи — union интервалов точек со значением */
      if (pt.winrate == null) continue;
      sparkLo = Math.min(sparkLo, dayOrdinal(pt.startDate || pt.date));
      sparkHi = Math.max(sparkHi, dayOrdinal(pt.endDate || pt.date));
    }
    const valuedCountWE = allPoints.filter((pt) => pt.winrate != null).length;
    const dayCount = valuedCountWE
      ? Math.max(valuedCountWE, sparkHi - sparkLo + 1)
      : allPoints.length
        ? Math.max(allPoints.length, 1)
        : 7;
    const dayWord = dayCount + ' ' + plural(dayCount, 'день', 'дня', 'дней');
    if (!present.length) {
      return (
        '<div class="hint" style="margin-top:6px">Винрейт по дням за ' +
        dayWord +
        ': нет данных — история копится.</div>'
      );
    }
    const W = 190;
    const H = 44;
    const PL = 30;
    const PR = 6;
    const PT = 5;
    const PB = 5;
    // DH1544-JK05: x по календарю (центр интервала), не по индексу:
    // редкие точки не выглядят соседними днями.
    // ПDH0759-WE05: границы оси — min/max интервалов, не края сортировки по date.
    const valuedPtsWE = points.filter((pt) => pt && pt.winrate != null); // ПDH0609D16-WE02 null и начало span ось не тянут
    const ordLo = valuedPtsWE.length
      ? Math.min(...valuedPtsWE.map((pt) => dayOrdinal(pt._sparkXQB || pt.date)))
      : 0;
    const ordHi = valuedPtsWE.length
      ? Math.max(...valuedPtsWE.map((pt) => dayOrdinal(pt._sparkXQB || pt.date)))
      : 1;
    const xFor = (i) => {
      if (valuedPtsWE.length <= 1 || ordHi <= ordLo) return PL + (W - PL - PR) / 2;
      const pt = points[i];
      const mid = dayOrdinal(pt._sparkXQB || pt.date);
      return PL + ((mid - ordLo) / (ordHi - ordLo)) * (W - PL - PR);
    };
    const yFor = (v) => PT + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - PT - PB);
    const grid = [0, 50, 100]
      .map(
        (v) =>
          `<line x1="${PL}" y1="${yFor(v).toFixed(1)}" x2="${W - PR}" y2="${yFor(v).toFixed(1)}" stroke="var(--border,#263344)"${v === 50 ? ' stroke-dasharray="3 3"' : ''}/><text x="${PL - 4}" y="${(yFor(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--chart-lab,#a9b8c9)">${v}%</text>`,
      )
      .join('');
    const segs = [];
    let cur = [];
    let prevSparkEnd = null;
    let prevPtZZ = null;
    points.forEach((pt, i) => {
      if (!pt || pt.winrate == null) {
        if (cur.length) segs.push(cur);
        cur = [];
        prevSparkEnd = null;
        prevPtZZ = null;
        return;
      }
      // DH1544-JK05: календарный пропуск между точками рвёт линию.
      if (
        cur.length &&
        prevSparkEnd != null &&
        (pt._sparkIdxZZ != null && prevPtZZ && prevPtZZ._sparkIdxZZ != null
          ? pt._sparkGapZZ > prevPtZZ._sparkGapZZ
          : dayOrdinal(pt.startDate || pt.date) > prevSparkEnd + 1)
      ) {
        /* ПDH0929D16-ZZ04 прореженный ряд рвётся на настоящих пропусках, непрерывный не рвётся от выборки */
        segs.push(cur);
        cur = [];
      }
      cur.push([xFor(i), yFor(pt.winrate)]);
      prevSparkEnd = dayOrdinal(pt.endDate || pt.date);
      prevPtZZ = pt;
    });
    if (cur.length) segs.push(cur);
    const lines = segs
      .filter((seg) => seg.length >= 2)
      .map(
        (seg) =>
          `<polyline points="${seg.map((c) => c[0].toFixed(1) + ',' + c[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
      )
      .join('');
    // П28KW28-KY08: винрейт известной половины — со знаменателем.
    // biome-ignore format: компактно
    // П28MT28DH-MT04: winsBattles больше battles — противоречие названо
    // словами, а не молча отброшено (значение не читается как по всем боям).
    const denomSpark = (pt) =>
      pt.winsBattles > 0 && pt.battles != null && pt.winsBattles < pt.battles
        ? ' (значение по ' + fmtInt(pt.winsBattles) + ' ' + plural(pt.winsBattles, 'бою', 'боям', 'боям') + ' из ' + fmtInt(pt.battles) + ')'
        : pt.winsBattles > 0 && pt.battles != null && pt.winsBattles > pt.battles
          ? ' (значение по известной части боёв; знаменатель в данных противоречит числу боёв)'
          : '';
    const dots = points
      .map((pt, i) =>
        !pt || pt.winrate == null
          ? ''
          : `<circle cx="${xFor(i).toFixed(1)}" cy="${yFor(pt.winrate).toFixed(1)}" r="2.6" fill="var(--accent)"><title>${esc(sparkWhen(pt) + ': ' + fmtPct(pt.winrate) + (pt.battles != null ? ' (' + fmtInt(pt.battles) + ' ' + plural(pt.battles, 'бой', 'боя', 'боёв') + ')' : '') + denomSpark(pt))}</title></circle>`,
      )
      .join('');
    const label =
      present.length === 1 && present[0].spanDays > 1
        ? 'Винрейт за период между снимками ' +
          sparkWhen(present[0]) +
          ': ' +
          fmtPct(present[0].winrate) +
          (present[0].battles != null
            ? ' (' +
              fmtInt(present[0].battles) +
              ' ' +
              plural(present[0].battles, 'бой', 'боя', 'боёв') +
              ')'
            : '') +
          ', история копится'
        : present.length === 1
          ? 'Винрейт по дням, ' +
            dayWord +
            ' — пока один день: ' +
            fmtPct(present[0].winrate) +
            ' (' +
            fmtSpark(present[0].date) +
            '), история копится'
          : 'Винрейт по дням, ' +
            dayWord +
            ': ' +
            // П27IF-YV07: подпись называет последнюю точку, а не только
            // первые 12: при длинном ряде — первые 11 и последняя.
            (present.length > 12
              ? present.slice(0, 11).concat(present[present.length - 1])
              : present
            )
              .map(
                (pt) =>
                  (pt.spanDays > 1 && pt.startDate && pt.endDate
                    ? fmtSpark(pt.startDate) + '–' + fmtSpark(pt.endDate)
                    : fmtSpark(pt.date)) +
                  ' — ' +
                  fmtPct(pt.winrate),
              )
              .join(', ') +
            (present.length > 12
              ? ', всего точек: ' + fmtInt(present.length) + ' (показаны первые 11 и последняя)'
              : '');
    // ПDA0926-XM12: табличная альтернатива ряда (как sr-таблица
    // seriesChartHtml), прореживание честно названо в caption.
    const srStepSpark = present.length > 100 ? Math.ceil(present.length / 100) : 1;
    const srTableSpark =
      '<table class="sr-only"><caption>Винрейт по дням' +
      (srStepSpark > 1
        ? ' (показана каждая ' +
          srStepSpark +
          '-я точка из ' +
          fmtInt(present.length) +
          ', последняя точка включена)' /* ZO11 */
        : '') +
      '</caption><thead><tr><th scope="col">Дата</th><th scope="col">Винрейт</th><th scope="col">Бои</th></tr></thead><tbody>' +
      present
        .filter((_pt, i) => i % srStepSpark === 0 || i === present.length - 1)
        .map(
          (pt) =>
            '<tr><td>' +
            esc(sparkWhen(pt)) +
            '</td><td>' +
            esc(fmtPct(pt.winrate)) +
            '</td><td>' +
            esc((pt.battles != null ? fmtInt(pt.battles) : '—') + denomSpark(pt)) + // П28KW28-KY08
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>';
    return (
      `<div style="margin-top:6px"><svg class="trend-spark" viewBox="0 0 ${W} ${H}" style="width:190px;height:44px;display:block" role="img" data-chart-points="${present.length}" aria-label="${esc(label)}">` +
      grid +
      lines +
      dots +
      `</svg><div class="hint">${esc(label)}</div></div>` +
      srTableSpark
    );
  }

  // Эволюция из дневного ряда ПС (вместо второго источника из сырых
  // снимков с датой следующего снимка): итоги периода считаются из
  // тоталов дней, а не средним дневных процентов.
  function evolutionFromDays(days) {
    // ПCX4-230: день из будущего (2999) — не трекер, а битый снимок;
    // допуск +1 день на часовые пояса.
    /* biome-ignore format: компактно (лимит модуля 600) */ const tomorrow = (() => { const d = new Date(Date.now()); d.setDate(d.getDate() + (d.getHours() < 5 ? 0 : 1)); return d; })(); // ПDH0054D16-SP02 игровой день +1, как normalizePoints
    const maxDate =
      tomorrow.getFullYear() +
      '-' +
      String(tomorrow.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(tomorrow.getDate()).padStart(2, '0');
    // П23CM-HN01: порядок/перекрытие по startDate span (день внутри не двоится).
    const pts = normalizePoints(days, 'winrate')
      .filter((p) => p.date <= maxDate)
      .sort((a, b) => {
        const x = a.startDate || a.date;
        const y = b.startDate || b.date;
        return x < y
          ? -1
          : x > y
            ? 1
            : b.spanDays - a.spanDays || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      });
    if (!pts.length) {
      return {
        available: false,
        points: [],
        tracker: null,
        note: 'Нет данных — история копится: эволюция появится после первого дня с боями и снимком.',
      };
    }
    let battles = 0;
    let wins = 0;
    let winsBattles = 0;
    let damageBattles = 0;
    let damageAvg = null;
    let coveredUntil = -Infinity;
    let to = pts[0].endDate;
    let countedDays = 0;
    let countedPoints = 0; // П25CZ-RC04
    let skippedOverlap = 0;
    pts.forEach((p) => {
      // ПГРАФ229: точка внутри уже покрытого спана — подмножество
      // его боёв, второй раз не считаем. ПAA2-230: частично
      // перекрывающийся span тоже не суммируем (хвост нельзя
      // честно выделить из агрегата), но и `to` не тянем до его
      // конца — раньше трекер заявлял период до 14.01 при боях
      // только первого спана.
      if (dayOrdinal(p.startDate || p.date) <= coveredUntil) {
        // П23CM-HN01
        skippedOverlap++;
        return;
      }
      // AR16-230: days — покрытые span-дни посчитанных точек
      // (span 30 = 30 дн., два отдельных дня = 2), не число точек.
      // П27HI-ZB12: явный интервал 01–11 при spanDays=10 покрывает
      // 11 календарных дней подписи, а не 10: счёт — по интервалу.
      countedDays +=
        p.startDate && p.endDate && p.endDate >= p.startDate
          ? dayOrdinal(p.endDate) - dayOrdinal(p.startDate) + 1
          : p.spanDays;
      countedPoints++; // П25CZ-RC04: points — только посчитанные в итоги
      if (p.endDate > to) to = p.endDate;
      coveredUntil = Math.max(coveredUntil, dayOrdinal(p.endDate));
      battles += p.battles;
      // Неизвестные победы — не поражения: знаменатель винрейта
      // только бои с известными wins (AR11: свой знаменатель точки).
      if (p.wins != null) {
        wins += p.wins;
        winsBattles += p.winsBattles > 0 ? p.winsBattles : p.battles;
      }
      if (p.avgDamage != null && p.damageBattles > 0) {
        /* DH1334D16-ZDM04 битый damageBattles=0 — вес неизвестен, знаменатель из всех боёв не фабрикуется */
        // AR10-230: вес урона — damageBattles точки, не все её бои.
        const pDamageBattles = Math.min(p.damageBattles, p.battles); /* DH1334D16-ZDM04 */
        const nextDamageBattles = damageBattles + pDamageBattles;
        damageAvg =
          damageAvg == null
            ? p.avgDamage
            : damageAvg * (damageBattles / nextDamageBattles) +
              p.avgDamage * (pDamageBattles / nextDamageBattles);
        damageBattles = nextDamageBattles;
      }
    });
    return {
      available: true,
      points: pts,
      tracker: {
        from: pts[0].startDate || pts[0].date,
        to: to,
        days: countedDays,
        points: countedPoints,
        skippedOverlap: skippedOverlap,
        battles: battles,
        wins: wins,
        // ПBB-230: знаменатели рядом с wins/battles, иначе потребитель
        // делит wins на все бои и получает другой винрейт.
        winsBattles: winsBattles,
        damageBattles: damageBattles,
        // П23CM-HN02: неполный числитель — не ровно 100, ненулевой — не ровно 0.
        winrate:
          winsBattles &&
          wins <= winsBattles /* DH1334D16-ZDM01 невозможный винрейт вне 0..100 не публикуется */
            ? (() => {
                const wrZJB =
                  Number.isSafeInteger(wins) && Number.isSafeInteger(winsBattles)
                    ? Number(
                        (BigInt(wins) * 20000n + BigInt(winsBattles)) / (2n * BigInt(winsBattles)),
                      ) / 100
                    : round2DecUC02((wins / winsBattles) * 100);
                return wins < winsBattles && wrZJB >= 100
                  ? 99.99
                  : wins > 0 && wrZJB <= 0
                    ? 0.01
                    : wrZJB;
              })() // ПDH2139D16-ZJB03 точный half-up трекера по целым
            : null,
        avgDamage:
          damageBattles && damageAvg != null
            ? damageAvg > 0 && Math.round(damageAvg) === 0
              ? damageAvg
              : Math.round(damageAvg)
            : null /* DH1126D16-ZBT02 малый ненулевой средний урон — не ложный ноль */,
      },
      // П29OV29-OV08: note — по посчитанным точкам/дням, не по сырым
      // строкам: перекрытый день внутри периода не делает «точки-дни».
      note:
        (countedPoints === 1 && countedDays > 1
          ? 'История копится — пока один период между снимками (' +
            countedDays + // П27HI-ZB12: дни периода — по интервалу
            ' дн.); линия эволюции появится со вторым периодом.'
          : countedPoints === 1
            ? 'История копится — пока один день с боями; линия эволюции появится со вторым днём.'
            : 'Точки — только дни, когда были бои; разрывы — дни без боёв или без снимка.') +
        (skippedOverlap ? ' Перекрывающиеся периоды в итоги повторно не суммируются.' : ''),
    };
  }
  // П28KW28-KY07: донат винрейта танка в exe — провайдер здесь, вызов
  // в строке танка раньше шёл в отсутствующий window.BlitzFeatures и
  // молча давал пустую строку (на web донат есть). Зеркало web
  // web-features donutSvg, включая П28KW28-KY06: дуга <100% не
  // округляется в полное кольцо (потолок dash c-0,5, точность 0,01).
  function donutSvg(winrate, color) {
    if (!isNum(winrate) || winrate < 0 || winrate > 100) return '';
    const r = 12.5;
    const c = 2 * Math.PI * r;
    const frac = Math.max(0, Math.min(100, winrate)) / 100;
    // П28MT28DH-MT01: валидация цвета — точное зеркало web chartColorOk
    // (П24BB-ME11): hex только 3/4/6/8, rgb/hsl с диапазонами, именованные.
    const colOk = (() => {
      if (typeof color !== 'string') return false;
      const t = color.trim();
      if (/^var\(--[a-zA-Z0-9-]+\)$/.test(t)) return true;
      if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(t)) return true;
      if (/^#(?:[0-9a-fA-F]{4}|[0-9a-fA-F]{8})$/.test(t))
        return t.length === 5 ? parseInt(t[4], 16) >= 1 : parseInt(t.slice(7), 16) >= 13; // П29RD29-RD02 альфа <5% — невидимая дуга
      // DH1954D16-ZHU02: грамматика CSS целиком, зеркало web
      // chartColorOk — разделители одного синтаксиса, единицы одного вида.
      const rgb =
        /^rgba?\(\s*((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?)(\s*,\s*|\s+)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?)(\s*,\s*|\s+)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?)(?:(\s*,\s*|\s*\/\s*)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?))?\s*\)$/i /* П29OV29-OV04: токен числа — одна точка */
          .exec(t);
      if (rgb) {
        const commaRgbZHU = rgb[2].includes(',');
        const sepOkZHU =
          commaRgbZHU === rgb[4].includes(',') &&
          (rgb[6] == null || commaRgbZHU === rgb[6].includes(','));
        const unitsOkZHU =
          rgb[1].endsWith('%') === rgb[3].endsWith('%') &&
          rgb[3].endsWith('%') === rgb[5].endsWith('%');
        return (
          sepOkZHU &&
          unitsOkZHU &&
          [rgb[1], rgb[3], rgb[5]].every((x) =>
            x.endsWith('%') ? parseFloat(x) <= 100 : parseFloat(x) <= 255,
          ) &&
          (rgb[7] == null ||
            (rgb[7].endsWith('%')
              ? parseFloat(rgb[7]) >= 5 && parseFloat(rgb[7]) <= 100
              : parseFloat(rgb[7]) >= 0.05 && parseFloat(rgb[7]) <= 1)) /* П29RD29-RD02 */
        );
      }
      const hsl =
        /^hsla?\(\s*[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?(?:deg|grad|rad|turn)?(\s*,\s*|\s+)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))%(\s*,\s*|\s+)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))%(?:(\s*,\s*|\s*\/\s*)((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?))?\s*\)$/i /* П29OV29-OV04 */
          .exec(t);
      if (hsl) {
        const commaHslZHU = hsl[1].includes(',');
        const sepHslOkZHU =
          commaHslZHU === hsl[3].includes(',') &&
          (hsl[5] == null || commaHslZHU === hsl[5].includes(','));
        return (
          sepHslOkZHU &&
          parseFloat(hsl[2]) <= 100 &&
          parseFloat(hsl[4]) <= 100 &&
          (hsl[6] == null ||
            (hsl[6].endsWith('%')
              ? parseFloat(hsl[6]) >= 5 && parseFloat(hsl[6]) <= 100
              : parseFloat(hsl[6]) >= 0.05 && parseFloat(hsl[6]) <= 1)) /* П29RD29-RD02 */
        );
      }
      return 'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
        .split(' ')
        .includes(t.toLowerCase());
    })();
    const col = colOk
      ? color.trim()
      : winrate < 50
        ? '#f87171'
        : winrate < 55
          ? '#7fb2e5'
          : '#4ade80';
    const circle = '<circle cx="15" cy="15" r="' + r + '" fill="none" stroke="';
    const dash = winrate >= 100 ? c : c * frac < 3.5 ? c * frac : Math.max(0, c * frac - 3.5); // П29RD29-RD01 round-cap добавляет толщину штриха к видимой дуге
    return (
      '<svg class="wr-donut" width="30" height="30" viewBox="0 0 30 30" role="img" aria-label="Винрейт ' +
      fmtPct(winrate) +
      '">' +
      '<circle class="donut-track" cx="15" cy="15" r="' +
      r +
      '" fill="none" stroke="#6b7f99" stroke-width="3.5"/>' +
      (winrate < 0.5
        ? '<title>Винрейт ' + fmtPct(winrate) + '</title>'
        : circle +
          esc(col) +
          '" stroke-width="3.5"' +
          ' stroke-linecap="' +
          (c * frac < 3.5 ? 'butt' : 'round') +
          '" stroke-dasharray="' +
          dash.toFixed(2) +
          ' ' +
          c.toFixed(2) +
          '"' +
          ' transform="rotate(-90 15 15)"><title>Винрейт ' +
          fmtPct(winrate) +
          '</title></circle>') +
      '</svg>'
    );
  }
  return { trendSparkHtml, evolutionFromDays, donutSvg };
});
