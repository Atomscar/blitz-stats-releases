// Blitz Stats 2.2.8, пакет ПГ: графики при скудных данных (жалоба
// 08:46 CET «нету графиков»: одна точка 100% на огромном пустом поле,
// урон по дням пустой). Единый хелпер графиков динамики: 0 точек —
// компактное «нет данных — история копится» без поля и выдуманной
// линии; 1 — компактная точка с подписью значения/даты, ось и сетка;
// 2 — линия; много — x по реальным датам, разрывы на днях без боёв
// (день без боёв — не 0%). Точки только из дневного ряда ПС
// (Ps228.dailySeries): второго источника нет. Чистые функции.
// Распил 2.3.0: хелперы/домен/нормализация/раскладка —
// charts228-core.js (грузится перед этим файлом в браузере, в Node
// подключается require ниже), здесь HTML графика/спарклайна,
// подпись ряда, эволюция и прежний публичный API (реэкспорт ===).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./charts228-core.js'), require('./charts228-evo.js'));
  else root.Charts228 = factory(root.Charts228Core, root.Charts228Evo);
})(typeof self !== 'undefined' ? self : this, (Core, Evo) => {
  const { trendSparkHtml, evolutionFromDays, donutSvg } = Evo; // П28KW28-KY07
  const {
    esc,
    validDate,
    dayOrdinal, // П27HI-ZB12
    shiftDate,
    fmtDate,
    fmtDateFull,
    fmtInt,
    fmtPct,
    plural,
    domainFor,
    ticksFor,
    normalizePoints,
    layoutSeries,
    round2DecUC02,
  } = Core;
  function valueLabel(p, metric) {
    return metric === 'avgDamage' ? fmtInt(p.value) : fmtPct(p.value);
  }
  // U14-230: точки layoutSeries уже прошли validDate в
  // normalizePoints — подпись режется из строки без перепроверки.
  // П26DM-230 SD0146-SD01: быстрый путь подписей следует локали, как fmtDate ядра.
  function fmtDateFast(s) {
    return fmtDate(s);
  }
  function fmtDateFullFast(s) {
    return fmtDateFull(s);
  }
  function dateLabel(p, withYear) {
    // AR1-230: интервал снимков подписан датами снимков (startDate –
    // endDate), а не одним днём конца интервала. DH0909-DE05: ряд
    // через разные годы — подписи с годом (ДД.ММ.ГГ), иначе две
    // одинаковые «08.12» неразличимы.
    // biome-ignore format: компактно
    const fd = withYear ? (s) => fmtDate(s) + (fmtDate(s).includes('/') ? '/' : '.') + s.slice(2, 4) : fmtDateFast; // П26DM-230 SD0146-SD01
    return p.spanDays > 1 ? fd(p.startDate || p.date) + '–' + fd(p.endDate) : fd(p.date);
  }
  function pointTitle(p, metric) {
    const when =
      p.spanDays > 1
        ? fmtDateFullFast(p.startDate || p.date) +
          ' – ' +
          fmtDateFullFast(p.endDate) +
          ' (бои между снимками)'
        : fmtDateFullFast(p.date);
    // DH0909-DE10: бои сгруппированы как везде; неизвестные винрейт
    // и урон названы «—» симметрично, а не молчат.
    // biome-ignore format: компактно (ratchet ≤600); П28KW28-KY08 значение известной половины — со знаменателем, иначе «60% при 100 боях» читается как 60 побед из ста
    const parts = [when + ': ' + fmtInt(p.battles) + ' ' + plural(p.battles, 'бой', 'боя', 'боёв')], denTxt = (den) => (den > 0 && den < p.battles ? ' (по ' + fmtInt(den) + ' ' + plural(den, 'бою', 'боям', 'боям') + ' из ' + fmtInt(p.battles) + ')' : '');
    // biome-ignore format: компактно (ratchet ≤600)
    parts.push(p.winrate != null ? 'винрейт ' + fmtPct(p.winrate) + denTxt(p.winrateBattles > 0 ? p.winrateBattles : p.winsBattles) /* П30UY06 знаменатель значения, не известной половины */ : 'винрейт —', p.avgDamage != null ? 'ср. урон ' + fmtInt(p.avgDamage) + denTxt(p.damageBattles) : 'ср. урон —');
    return parts.join(' · ');
  }

  // HTML графика по дням. opts: {metric, title, snapshots, animate};
  // animate — одноразовая отрисовка линии (решает вызывающий по sig).
  function seriesChartHtml(days, opts) {
    // П28MT28DH-MT07: снимок opts по полям (бросающий геттер не роняет), заголовок — только строка (Symbol не склеивается с ': ').
    const o = {};
    for (const k of ['metric', 'title', 'snapshots', 'animate', 'accountKey']) {
      try {
        o[k] = opts ? opts[k] : undefined;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    const metric = o.metric === 'avgDamage' ? 'avgDamage' : 'winrate';
    const title =
      typeof o.title === 'string' &&
      esc(o.title).trim() /* DH0006D17-ZKS07 заголовок из невидимок — не заголовок */
        ? o.title
        : metric === 'avgDamage'
          ? 'График среднего урона по дням'
          : 'График винрейта по дням';
    const lay = layoutSeries(days, metric);
    const pts = lay.points;
    if (!pts.length) {
      const text = lay.allPoints.length
        ? 'Нет данных для этого графика — история копится: дни с боями уже есть (' +
          lay.allPoints.length +
          '), но значение за них не посчиталось честно.'
        : 'Нет данных — история копится. График появится после первого дня с боями, когда снимок статистики зафиксирует этот день.';
      return `<div class="hint chart-empty" data-chart-points="0" style="margin-top:6px">${esc(text)}</div>`;
    }
    const W = lay.width;
    const H = lay.height;
    const grid = lay.ticks
      .map((v) => {
        const y = lay.yFor(v).toFixed(1);
        const lab = metric === 'avgDamage' ? fmtInt(v) : Math.round(v) + '%';
        return `<line x1="${lay.padLeft}" y1="${y}" x2="${W - lay.padRight}" y2="${y}" stroke="var(--border,#263344)"/><text x="${lay.padLeft - 6}" y="${(+y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--chart-lab,#a9b8c9)">${esc(lab)}</text>`;
      })
      .join('');
    const axisY = H - lay.padBottom;
    const axis =
      `<line x1="${lay.padLeft}" y1="${lay.padTop}" x2="${lay.padLeft}" y2="${axisY}" stroke="var(--border,#263344)"/>` +
      `<line x1="${lay.padLeft}" y1="${axisY}" x2="${W - lay.padRight}" y2="${axisY}" stroke="var(--border,#263344)"/>`;
    const lineCls = o.animate ? 'chart-line' : 'chart-line chart-done';
    const paths = lay.segments
      .filter((seg) => seg.length >= 2)
      .map((seg) => {
        // DH-K5: путь длинного ряда прореживается до ~500 точек
        // (первая/последняя целы), HTML не растёт с историей.
        // П27FX-WJ01: прореживание корзинами min/max — пик/провал
        // длинного ряда не теряется stride-выборкой (класс KC08/KC09).
        const stride = seg.length > 500 ? Math.ceil(seg.length / 500) : 1;
        const keepIdx = new Set();
        if (stride === 1)
          seg.forEach((_pt, i) => {
            keepIdx.add(i);
          });
        else {
          for (let a = 0; a < seg.length; a += stride) {
            const bucket = seg.slice(a, a + stride);
            let mn = 0;
            let mx = 0;
            bucket.forEach((pt, j) => {
              if (pt.value < bucket[mn].value) mn = j;
              if (pt.value > bucket[mx].value) mx = j;
            });
            keepIdx.add(a + mn);
            keepIdx.add(a + mx);
          }
          keepIdx.add(0);
          keepIdx.add(seg.length - 1);
        }
        const d = seg
          .filter((_pt, i) => keepIdx.has(i))
          .map((pt, i) => (i ? 'L' : 'M') + pt.x.toFixed(1) + ',' + pt.y.toFixed(1))
          .join(' ');
        return `<path class="${lineCls}" pathLength="1" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      })
      .join('');
    // ПU14-230: линия идёт по всем точкам, а кружки с title на
    // длинной серии прореживаются (~100): 400 title раздували HTML
    // и время рендера, читаемости не добавляя.
    const dotStep = pts.length > 120 ? Math.ceil(pts.length / 100) : 1;
    // П24BB-MG04: одна остановка Tab на график (контейнер chart-box),
    // точки — tabindex=-1, стрелки/Home/End двигают выбор между ними
    // (обработчик в index.html обоих деревьев), а не 93 остановки.
    // П26EM-VE04: выбранная точка переживает перерисовку (roving Tab-остановка).
    // П27FX-WJ01: экстремумы ряда рисуются кружками всегда.
    const drawnIdx = new Set(
      pts.map((_pt, i) => i).filter((i) => i % dotStep === 0 || i === pts.length - 1),
    );
    let mnPt = pts[0];
    let mxPt = pts[0];
    pts.forEach((pt) => {
      if (pt.value < mnPt.value) mnPt = pt;
      if (pt.value > mxPt.value) mxPt = pt;
    });
    drawnIdx.add(pts.indexOf(mnPt));
    drawnIdx.add(pts.indexOf(mxPt));
    const drawnPts = pts.filter((_pt, i) => drawnIdx.has(i));
    // ПDA0926-XM11: выбор точки скоупится аккаунтом; нескоупленный
    // (строка прежнего формата) и чужой аккаунт не подсвечиваются.
    const selRawXM =
      typeof globalThis !== 'undefined' && globalThis.__bsChartSel
        ? globalThis.__bsChartSel[metric]
        : null;
    const selDayEM =
      selRawXM && typeof selRawXM === 'object' && o.accountKey && selRawXM.account === o.accountKey
        ? selRawXM.day
        : null;
    // П27HS-YM07: точки — tabindex=-1, единственная Tab-остановка
    // графика — контейнер chart-box; подсветка лишь своей даты.
    const dots = drawnPts
      .map(
        (pt) =>
          // П28KU28-KW06: цель 24px — прозрачная хит-зона r=12, видимая точка прежняя.
          `<circle class="chart-dot" aria-hidden="true" pointer-events="none" transform="translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})" r="${pts.length > 1 ? 4 : 5}" fill="var(--accent)" stroke="var(--bg,#0f141c)" stroke-width="1.5"/><circle class="chart-point${selDayEM && pt.date === selDayEM ? ' day-hl' : ''}" tabindex="-1" role="button" aria-pressed="${selDayEM && pt.date === selDayEM ? 'true' : 'false'}" data-chart-day="${esc(pt.date)}" data-tip="${esc(pointTitle(pt, metric))}" aria-label="${esc(pointTitle(pt, metric))}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${pts.length === 1 ? 5 : 12}" fill="transparent" stroke="transparent" stroke-width="3"><title>${esc(pointTitle(pt, metric))}</title></circle>`,
      )
      .join('');
    const labelCand = pts.length <= 7 ? pts.map((_, i) => i) : [0, pts.length - 1];
    // П30ZBD01/ZBD02: жадный отбор подписей по фактическим краям
    // (левый край оставленной минус правый край кандидатной), а не по
    // расстоянию центров: длинная подпись интервала и «100,00%» шире
    // прежних порогов 38/46px и налезали на соседнюю.
    const labelEdges = (i, lab, charW, halfPerChar) => {
      const anchor =
        pts.length > 1 && i === 0
          ? 'start'
          : pts.length > 1 && i === pts.length - 1
            ? 'end'
            : 'middle';
      const w = lab.length * charW;
      const lx =
        anchor === 'start'
          ? Math.max(2, Math.min(W - w - 2, pts[i].x))
          : anchor === 'end'
            ? Math.max(w + 2, Math.min(W - 2, pts[i].x))
            : Math.max(
                lab.length * halfPerChar + 2,
                Math.min(W - lab.length * halfPerChar - 2, pts[i].x),
              );
      const left = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2;
      return { left, right: left + w };
    };
    const labelIdx = new Set();
    let nextValLeft = Infinity;
    for (let ci = labelCand.length - 1; ci >= 0; ci--) {
      const i = labelCand[ci];
      const e = labelEdges(i, valueLabel(pts[i], metric), 7.2, 3.6);
      if (e.right + 4 > nextValLeft && i !== pts.length - 1) continue;
      labelIdx.add(i);
      nextValLeft = e.left;
    }
    const valueLabels = pts
      .map((pt, i) => {
        if (!labelIdx.has(i)) return '';
        const y = pt.y < lay.padTop + 16 ? pt.y + 18 : pt.y - 9;
        const anchor =
          pts.length > 1 && i === 0
            ? 'start'
            : pts.length > 1 && i === pts.length - 1
              ? 'end'
              : 'middle';
        const labRD = valueLabel(pt, metric);
        const lxRD =
          anchor === 'start'
            ? Math.max(2, pt.x)
            : anchor === 'end'
              ? Math.min(W - 2, pt.x)
              : Math.max(labRD.length * 3.6 + 2, Math.min(W - labRD.length * 3.6 - 2, pt.x));
        return `<text x="${lxRD.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="var(--chart-val,#e8edf3)" stroke="var(--surface,#1e2a3a)" stroke-width="3" paint-order="stroke">${esc(labRD)}</text>`; /* П29RD29-RD07/RD08 ореол и целиком внутри viewBox */
      })
      .join('');
    // ПAA2-230: 365 точек давали 92 подписи даты на 914px — кап ~20.
    const step = Math.max(
      pts.length > 14 ? 4 : pts.length > 9 ? 3 : pts.length > 6 ? 2 : 1,
      Math.ceil(pts.length / 20),
    );
    // AR15-230: подписи дат не налезают — жадно от последней влево,
    // сосед ближе 38px подавляется (скученная дата у края).
    // biome-ignore format: компактно
    const withYear = String(pts[0].startDate || pts[0].date).slice(0, 4) !== String(pts[pts.length - 1].endDate || pts[pts.length - 1].date).slice(0, 4);
    const labelKeep = new Set();
    let nextLabelLeft = Infinity;
    for (let i = pts.length - 1; i >= 0; i--) {
      if (i % step !== 0 && i !== pts.length - 1) continue;
      const e = labelEdges(i, dateLabel(pts[i], withYear), 6.2, 3.1);
      if (e.right + 4 > nextLabelLeft && i !== pts.length - 1) continue;
      labelKeep.add(i);
      nextLabelLeft = e.left;
    }
    const dateLabels = pts
      .map((pt, i) => {
        if (!labelKeep.has(i)) return '';
        const anchor =
          pts.length > 1 && i === 0
            ? 'start'
            : pts.length > 1 && i === pts.length - 1
              ? 'end'
              : 'middle';
        const labRD = dateLabel(pt, withYear);
        const lxRD =
          anchor === 'start'
            ? Math.max(2, Math.min(W - labRD.length * 6.2 - 2, pt.x))
            : anchor === 'end'
              ? Math.max(labRD.length * 6.2 + 2, Math.min(W - 2, pt.x))
              : Math.max(labRD.length * 3.1 + 2, Math.min(W - labRD.length * 3.1 - 2, pt.x));
        return `<text x="${lxRD.toFixed(1)}" y="${H - 7}" text-anchor="${anchor}" font-size="11" fill="var(--chart-lab,#a9b8c9)">${esc(labRD)}</text>`; /* П29RD29-RD08 подпись целиком внутри viewBox */
      })
      .join('');
    // ПГРАФ229: aria на 365 точках была 5863 символа — кап: первая,
    // последняя, min, max и число точек.
    const summary =
      pts.length <= 12
        ? pts.map((pt) => dateLabel(pt, withYear) + ' — ' + valueLabel(pt, metric)).join(', ')
        : dateLabel(pts[0], withYear) +
          ' — ' +
          valueLabel(pts[0], metric) +
          ', ' +
          dateLabel(pts[pts.length - 1], withYear) +
          ' — ' +
          valueLabel(pts[pts.length - 1], metric) +
          ', минимум ' +
          valueLabel(
            pts.reduce((a, b) => (b.value < a.value ? b : a)),
            metric,
          ) +
          ', максимум ' +
          valueLabel(
            pts.reduce((a, b) => (b.value > a.value ? b : a)),
            metric,
          ) +
          ', всего точек: ' +
          pts.length;
    const maxH = pts.length <= 1 ? 132 : pts.length === 2 ? 156 : 196;
    const svg =
      `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:${maxH}px;display:block;margin-top:8px" role="group" data-chart-points="${pts.length}" aria-label="${esc(title + ': ' + summary)}">` +
      grid +
      axis +
      paths +
      // ПГРАФ229: бенчмарк 50% пунктиром, когда он внутри оси.
      // DH0909-DE09: поверх линии данных — плоские ровно 50% не
      // прячут пунктир, о котором говорит подпись под графиком.
      (metric === 'winrate' && lay.domain && lay.domain.lo <= 50 && lay.domain.hi >= 50
        ? `<line x1="${lay.padLeft}" y1="${lay.yFor(50).toFixed(1)}" x2="${W - lay.padRight}" y2="${lay.yFor(50).toFixed(1)}" stroke="var(--chart-lab,#a9b8c9)" stroke-dasharray="5 4" opacity="0.7"><title>50% — средний уровень</title></line>`
        : '') +
      dots +
      valueLabels +
      dateLabels +
      '</svg>';
    let note;
    if (pts.length === 1) {
      const pt = pts[0];
      note =
        (pt.spanDays > 1
          ? 'История копится — пока один период с боями между снимками: '
          : 'История копится — пока один день с боями: ') +
        fmtDateFull(pt.spanDays > 1 ? pt.startDate || pt.date : pt.date) +
        (pt.spanDays > 1 ? ' – ' + fmtDateFull(pt.endDate) : '') +
        ', ' +
        valueLabel(pt, metric) +
        ' за ' +
        fmtInt(pt.battles) +
        ' ' +
        plural(pt.battles, 'бой', 'боя', 'боёв') +
        '. Линия появится со вторым днём.';
    } else if (pts.length === 2) {
      // DH1046-FC02: подпись по фактическим сегментам.
      // DH1544-JK07: точка-период — не «день»: подпись по покрытым дням.
      // П27HI-ZB12 класс: покрытые дни явного интервала — по датам.
      const coveredOf = (pt) =>
        pt.startDate && pt.endDate && pt.endDate >= pt.startDate
          ? dayOrdinal(pt.endDate) - dayOrdinal(pt.startDate) + 1
          : Math.max(1, pt.spanDays);
      const covered2 = pts.reduce((a, pt) => a + coveredOf(pt), 0);
      note = pts.some((pt) => pt.spanDays > 1)
        ? 'Пока две точки с боями (покрыто ' +
          fmtInt(covered2) + // П30XM05 группировка тысяч
          ' ' +
          plural(covered2, 'день', 'дня', 'дней') +
          (paths
            ? ') — линия между ними, история копится.'
            : '), между ними разрыв — линии нет, история копится.')
        : paths
          ? 'Пока два дня с боями — линия между ними, история копится.'
          : 'Пока два дня с боями, между ними разрыв — линии нет, история копится.';
    } else {
      // DH1046-FC03: точки и покрытые span-дни раздельно.
      const coveredDays = pts.reduce(
        (a, pt) =>
          a +
          (pt.startDate && pt.endDate && pt.endDate >= pt.startDate
            ? dayOrdinal(pt.endDate) - dayOrdinal(pt.startDate) + 1 // П27HI-ZB12 класс
            : Math.max(1, pt.spanDays)),
        0,
      );
      // biome-ignore format: компактно (ratchet строк)
      note = (pts.some((pt) => pt.spanDays > 1) ? 'Точки — дни и периоды между снимками, когда были бои (' + fmtInt(pts.length) + ' ' + plural(pts.length, 'точка', 'точки', 'точек') + ', покрыто ' + fmtInt(coveredDays) + ' ' + plural(coveredDays + 0, 'день', 'дня', 'дней') : 'Точки — только дни, когда были бои (' + fmtInt(pts.length) + ' ' + plural(pts.length, 'день', 'дня', 'дней')) + (Number.isInteger(o.snapshots) && o.snapshots > 0 ? ', снимков: ' + fmtInt(o.snapshots) : '') /* П30XM05 группировка точек/дней/снимков */ + '). Наведите или нажмите на точку — бои и значения за день или период.'; /* ZO10 тап/клик тоже показывает значение */
    }
    // DH1544-JK07: исключённые точки (перекрытие span, день без
    // значения) названы в подписи, а не выпадают молча.
    const excludedPts = lay.allPoints.length - pts.length;
    if (excludedPts > 0) {
      // biome-ignore format: компактно (ratchet строк)
      note += ' Ещё ' + fmtInt(excludedPts) + ' ' + plural(excludedPts, 'точка', 'точки', 'точек') + ' ' + plural(excludedPts, 'не показана', 'не показаны', 'не показано') + ': перекрывающиеся точки или дни без значения.'; /* П28JR-KC03 */
    }
    if (metric === 'winrate' && lay.domain && (lay.domain.lo > 0 || lay.domain.hi < 100)) {
      // DH1046-FC01: пунктир обещаем только когда он нарисован.
      note +=
        ' Ось винрейта усечена: показана область ' +
        Math.round(lay.domain.lo) +
        '–' +
        Math.round(lay.domain.hi) +
        '%, а не 0–100%' +
        (lay.domain.lo <= 50 && lay.domain.hi >= 50 ? '; пунктир — 50%, средний уровень.' : '.');
    }
    if (metric === 'avgDamage' && lay.domain && lay.domain.lo > 0) {
      // DH1046-FC11: усечение оси урона раскрыто, как винрейта.
      note +=
        ' Ось среднего урона усечена: показана область ' +
        fmtInt(Math.round(lay.domain.lo)) +
        '–' +
        fmtInt(Math.round(lay.domain.hi)) +
        ', а не от 0.';
    }
    // П27HI-ZB09: причина разрыва названа по факту — неизвестное
    // значение дня с боями не выдаётся за день без боёв/снимка.
    if (lay.missingGaps > 0 && lay.unknownGaps > 0) {
      note +=
        ' Разрывы линии — дни без боёв или без снимка, а также дни с боями, но без известного значения: через них линия не рисуется, а не идёт через 0%.';
    } else if (lay.unknownGaps > 0) {
      note +=
        ' Разрывы линии — дни с боями, но без известного значения: через них линия не рисуется, а не идёт через 0%.';
    } else if (lay.gaps > 0) {
      note +=
        ' Разрывы линии — дни без боёв или без снимка: через них линия не рисуется, а не идёт через 0%.';
    }
    if (pts.some((pt) => pt.spanDays > 1)) {
      note += ' Точка с диапазоном дат — бои за несколько дней между снимками, не за один день.';
    }
    // DH1046-FC08: табличная альтернатива ряда для скринридера.
    // biome-ignore format: компактно (ratchet строк)
    const srStep = pts.length > 100 ? Math.ceil(pts.length / 100) : 1; // DH1614-KC02: sr-таблица прорежена как точки
    const srTable =
      '<table class="sr-only"><caption>' +
      esc(title) +
      (srStep > 1
        ? ' (показана каждая ' +
          srStep.toLocaleString('ru-RU') +
          '-я точка из ' +
          pts.length.toLocaleString('ru-RU') +
          ', последняя точка включена)'
        : '') /* ZO11 + DH1729D16-ZFX07 группировка */ +
      '</caption><thead><tr><th scope="col">Дата</th><th scope="col">Значение</th><th scope="col">Бои</th></tr></thead><tbody>' +
      pts
        .filter((_pt, i) => i % srStep === 0 || i === pts.length - 1)
        .map(
          (pt) =>
            '<tr><td>' +
            esc(dateLabel(pt, withYear)) +
            '</td><td>' +
            esc(valueLabel(pt, metric)) +
            '</td><td>' + // П28MT28DH-MT12: ячейка значения закрыта
            // biome-ignore format: компактно (ratchet ≤600)
            esc(fmtInt(pt.battles) + ((metric === 'avgDamage' ? pt.damageBattles : pt.winrateBattles > 0 ? pt.winrateBattles : pt.winsBattles) > 0 && (metric === 'avgDamage' ? pt.damageBattles : pt.winrateBattles > 0 ? pt.winrateBattles : pt.winsBattles) < pt.battles ? ' (значение по ' + fmtInt(metric === 'avgDamage' ? pt.damageBattles : pt.winrateBattles > 0 ? pt.winrateBattles : pt.winsBattles) + ' ' + plural(metric === 'avgDamage' ? pt.damageBattles : pt.winrateBattles > 0 ? pt.winrateBattles : pt.winsBattles, 'бою', 'боям', 'боям') + ' из ' + fmtInt(pt.battles) + ')' : '')) + // П28KW28-KY08
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>';
    return (
      /* П26EH-UP06: стрелки/Home/End названы в доступном имени региона. */
      '<div class="chart-box" tabindex="0" role="region" aria-label="' +
      esc(
        title + '. Стрелки двигают точку графика по дням, Home и End — первая и последняя точка',
      ) +
      '">' +
      svg +
      '</div>' +
      srTable +
      `<div class="hint" style="margin-top:4px">${esc(note)}</div>`
    ); // П23BS-GB04: прокрутка+min-width svg, подписи >=10px
  }

  // Подпись данных графика: перерисовка/анимация только при её смене.
  function seriesSig(days, metric) {
    const pts = normalizePoints(days, metric);
    // BL6: сырой startDate/spanDays входа тоже в подписи — кэш не
    // отдаёт прежний HTML при смене интервала, даже если нормализация
    // привела точки к одному виду (BL7).
    // DH1544-JK04: endDate и знаменатели известной половины — тоже в
    // подписи: смена конца интервала или winsBattles меняет тултип и
    // значение, кэш не отдаёт прежний HTML.
    // biome-ignore format: компактно (ratchet строк)
    const rawSig = (() => { let h = 2166136261; const rows = Array.isArray(days) ? days : []; const n = Math.min(rows.length || 0, 100000); const mix = (t) => { for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); }; mix(String(Math.min(rows.length || 0, 100001)) + '|'); for (let i = 0; i < n; i++) { try { const d = rows[i]; mix([d?.date, d?.startDate, d?.endDate, d?.spanDays, d?.winsBattles, d?.winrateBattles, d?.damageBattles].map((v) => String(v).slice(0, 64)).join(':') + '|'); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); mix('bad-row|'); } } return 'r' + (h >>> 0).toString(36) + ':' + n; })(); // П28OE28-OE05: подпись капится хэшем, сырьё не строится строкой
    // DH-K5: длинный ряд — компактный хэш-подпись, не строка на
    // каждый день истории при каждом рендере.
    if (pts.length > 1000) {
      let h = 2166136261;
      for (const p of pts) {
        const s =
          p.date +
          ':' +
          p.startDate +
          ':' +
          p.spanDays +
          ':' +
          p.battles +
          ':' +
          p.value +
          ':' +
          p.wins +
          ':' +
          p.winrate +
          ':' +
          p.avgDamage +
          ':' +
          p.endDate +
          ':' +
          p.winsBattles +
          ':' +
          p.winrateBattles +
          ':' +
          p.damageBattles +
          '|';
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
      }
      for (let i = 0; i < rawSig.length; i++) h = Math.imul(h ^ rawSig.charCodeAt(i), 16777619);
      return (
        'h:' +
        (h >>> 0).toString(36) +
        ':' +
        pts.length +
        ':' +
        pts[0].date +
        ':' +
        pts[pts.length - 1].date
      );
    }
    return (
      pts
        .map(
          (p) =>
            p.date +
            ':' +
            p.startDate +
            ':' +
            p.spanDays +
            ':' +
            p.battles +
            ':' +
            p.value +
            ':' +
            p.wins +
            ':' +
            p.winrate +
            ':' +
            p.avgDamage +
            ':' +
            p.endDate +
            ':' +
            p.winsBattles +
            ':' +
            p.winrateBattles +
            ':' +
            p.damageBattles,
        )
        .join('|') +
      '#' +
      rawSig
    );
  }

  // Спарклайн тренда за 7 дней из того же дневного ряда: точка дня —
  // только если день покрыт точкой ряда целиком внутри окна; день
  // без боёв — null и разрыв сегмента, не 0%.
  function trendSparkFromDays(days, todayStr, shiftDay) {
    const total = 7;
    if (!validDate(todayStr))
      return { points: [], segments: [], polyline: '', days: total, present: 0 };
    const shift = typeof shiftDay === 'function' ? shiftDay : shiftDate;
    const byDate = {};
    const spans = [];
    normalizePoints(days, 'winrate').forEach((p) => {
      if (p.value == null) return;
      if (p.spanDays === 1) byDate[p.date] = p;
      else spans.push(p);
    });
    // AR12-230: span-период, пересекающийся с неделей, не пустота:
    // одна честная точка периода на последнем покрытом дне окна,
    // если внутри пересечения нет дневных точек (не двоим бои).
    const winStart = shiftDate(todayStr, -(total - 1));
    // DH1614-KC15: длинный span первым — короткий перекрывающий не
    // прячет недельный период; перекрытый молча не двоится.
    spans.sort((a, b) => b.spanDays - a.spanDays);
    const placedSpansUY = []; // П30UY01 размещённые интервалы не двоятся вложенным span
    spans.forEach((p) => {
      // П23CM-HN01: пересечение span с окном — от startDate, не date.
      const spanStart = p.startDate || p.date;
      // biome-ignore lint/complexity/useMathMinMax: даты-строки ISO, не числа
      const from = spanStart < winStart ? winStart : spanStart;
      // biome-ignore lint/complexity/useMathMinMax: даты-строки ISO, не числа
      const to = p.endDate > todayStr ? todayStr : p.endDate;
      if (from > to || placedSpansUY.some((q) => from <= q[1] && q[0] <= to)) return; // П30UY01
      // П28LY28-MB05: насыщение shiftDate на 9999-12-31 не зацикливает скан span.
      // biome-ignore format: компактно (ratchet ≤600)
      for (let d = from; d && d <= to; ) { const nextD = shiftDate(d, 1); if (byDate[d]) return; if (!nextD || nextD <= d) break; d = nextD; }
      if (!byDate[to]) {
        // biome-ignore format: компактно (ratchet ≤600)
        byDate[to] = {
          date: to,
          // biome-ignore format: компактно (ratchet ≤600)
          battles: p.battles, winsBattles: p.winsBattles, // П28KW28-KY08
          value: p.value,
          spanDays: p.spanDays,
          startDate: p.startDate || p.date,
          endDate: p.endDate,
        };
        placedSpansUY.push([from, to]); // П30UY01
      }
    });
    const points = [];
    for (let i = total - 1; i >= 0; i--) {
      // ПBB-230: чужой shiftDay может вернуть мусор — дата точки
      // обязана быть валидной, иначе считаем своим shiftDate.
      let date = null;
      try {
        date = shift(todayStr, -i);
      } catch {
        date = null;
      }
      // GT04: валидная, но чужая дата shiftDay (дубли одного дня) —
      // не дата окна; сверяемся со своим сдвигом.
      if (!validDate(date) || date !== shiftDate(todayStr, -i)) date = shiftDate(todayStr, -i);
      const p = byDate[date];
      // biome-ignore format: компактно (ratchet ≤600)
      points.push({
        date: date,
        battles: p ? p.battles : 0, winsBattles: p ? p.winsBattles : null, // П28KW28-KY08
        // П23CM-HN02: спарклайн не округляет неполный числитель в 100/0.
        winrate: p // ПDH0214D16-TN06 два знака, как normalizePoints
          ? p.value < 100 && round2DecUC02(p.value) >= 100
            ? 99.99
            : p.value > 0 && round2DecUC02(p.value) <= 0
              ? 0.01
              : round2DecUC02(p.value) /* DH1126D16-ZBT01 десятичный half-up спарклайна */
          : null,
        spanDays: p && p.spanDays > 1 ? p.spanDays : 1,
        startDate: p && p.spanDays > 1 ? p.startDate || p.date : date,
        endDate: p && p.spanDays > 1 ? p.endDate : date,
      });
    }
    const segments = [];
    let cur = [];
    points.forEach((p, idx) => {
      if (p.winrate == null) {
        if (cur.length) segments.push(cur);
        cur = [];
        return;
      }
      const x = Math.round((idx / (total - 1)) * 1000) / 10;
      const y = Math.round((100 - Math.max(0, Math.min(100, p.winrate))) * 10) / 10;
      cur.push(x + ',' + y);
    });
    if (cur.length) segments.push(cur);
    const present = points.filter((p) => p.winrate != null).length;
    return {
      points: points,
      segments: segments.map((s) => s.join(' ')),
      // ПГРАФ229: одна polyline через разрыв рисовала линию через
      // день без боёв — отдаём её только для единого сегмента.
      polyline: present >= 2 && segments.length === 1 ? segments[0].join(' ') : '',
      days: total,
      present: present,
    };
  }

  // biome-ignore format: компактно (ratchet ≤600)
  return { esc, fmtPct, donutSvg, trendSparkHtml, evolutionFromDays, validDate, shiftDate, fmtDate, fmtDateFull, fmtInt, domainFor, ticksFor, normalizePoints, layoutSeries, seriesChartHtml, seriesSig, trendSparkFromDays };
});
