// Blitz Stats 2.2.8, пакет ПГ: графики при скудных данных (жалоба
// 08:46 CET «нету графиков»: одна точка 100% на огромном пустом поле,
// урон по дням пустой). Единый хелпер графиков динамики: 0 точек —
// компактное «нет данных — история копится» без поля и выдуманной
// линии; 1 — компактная точка с подписью значения/даты, ось и сетка;
// 2 — линия; много — x по реальным датам, разрывы на днях без боёв
// (день без боёв — не 0%). Точки только из дневного ряда ПС
// (Ps228.dailySeries): второго источника нет. Чистые функции.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Charts228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  function validDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    const p = s.split('-');
    const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return (
      d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2]
    );
  }
  function dayOrdinal(s) {
    const p = String(s).split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }
  function shiftDate(s, days) {
    const p = String(s).split('-');
    const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
    const pad = (v) => String(v).padStart(2, '0');
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function fmtDate(s) {
    if (!validDate(s)) return String(s || '—');
    const p = s.split('-');
    return p[2] + '.' + p[1];
  }
  function fmtDateFull(s) {
    if (!validDate(s)) return String(s || '—');
    const p = s.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }
  function fmtInt(v) {
    return isNum(v) ? Math.round(v).toLocaleString('ru-RU') : '—';
  }
  function fmtPct(v) {
    // ПРЕНД-H230: процент вне 0..100 — невозможное, честное «—» (не 150,00%).
    return isNum(v) && v >= 0 && v <= 100 ? v.toFixed(2).replace('.', ',') + '%' : '—';
  }
  function plural(n, one, few, many) {
    const m10 = Math.abs(n) % 10;
    const m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // Честный масштаб оси Y. Винрейт: окно не уже 20 п.п. (одна точка
  // 100% не прижимается к потолку пустого поля, рост 61→62 не
  // выглядит скачком через весь график), границы внутри 0..100,
  // сдвиг окна вместо обрезки. Урон: окно не уже 400 и не уже 40%
  // значения одной точки; ноль допустим и не ломает масштаб.
  function domainFor(values, metric) {
    const vals = (values || []).filter(isNum);
    if (!vals.length) return null;
    let lo = Math.min.apply(null, vals);
    let hi = Math.max.apply(null, vals);
    if (metric === 'winrate') {
      lo = Math.max(0, Math.min(100, lo));
      hi = Math.max(0, Math.min(100, hi));
      const span = Math.max(20, hi - lo + 4);
      const mid = (lo + hi) / 2;
      lo = mid - span / 2;
      hi = mid + span / 2;
      if (lo < 0) {
        hi -= lo;
        lo = 0;
      }
      if (hi > 100) {
        lo -= hi - 100;
        hi = 100;
      }
      lo = Math.max(0, Math.floor(lo));
      hi = Math.min(100, Math.ceil(hi));
      if (hi - lo < 10) hi = Math.min(100, lo + 10);
      if (hi - lo < 10) lo = Math.max(0, hi - 10);
    } else {
      // ПГРАФ229: окно 40% значения — только одна точка; для многих
      // оно сплющивало динамику (10000–10100 → ось 8000–12100).
      // ПAA2-230: hi=MAX_VALUE переполнял hi в Infinity (mid+span/2),
      // а hi-lo при крайних значениях — тоже; считаем в половинках
      // и держим границы конечными.
      const diff = hi / 2 - lo / 2;
      let span =
        vals.length === 1
          ? Math.max(400, hi * 0.4)
          : Math.max(400, diff * 2 + Math.max(100, diff * 0.6));
      if (!Number.isFinite(span)) span = Number.MAX_VALUE;
      const mid = lo / 2 + hi / 2;
      lo = mid - span / 2;
      hi = mid + span / 2;
      if (!Number.isFinite(hi)) hi = Number.MAX_VALUE;
      if (!Number.isFinite(lo)) lo = 0;
      if (lo < 0) {
        hi = Math.min(Number.MAX_VALUE, hi - lo);
        lo = 0;
      }
      // Округление до 50 — только где оно не переполняет double.
      if (Math.abs(lo) < 1e15) lo = Math.max(0, Math.floor(lo / 50) * 50);
      else lo = Math.max(0, lo);
      if (Math.abs(hi) < 1e15) hi = Math.ceil(hi / 50) * 50;
      if (hi <= lo) hi = Math.min(Number.MAX_VALUE, lo + 400);
      if (hi <= lo) lo = Math.max(0, hi - 400);
    }
    return { lo: lo, hi: hi };
  }

  // 3–5 «круглых» делений сетки внутри домена, включая края, когда
  // они круглые: ось подписана, масштаб не прячется.
  function ticksFor(domain, metric) {
    // ПAA2-230: перевёрнутая/NaN-домена — пусто, а не [50]/[NaN].
    if (!domain || !isNum(domain.lo) || !isNum(domain.hi) || domain.hi < domain.lo) return [];
    if (domain.hi === domain.lo) return [domain.lo];
    const span = domain.hi - domain.lo;
    const steps =
      metric === 'winrate' ? [5, 10, 20, 25, 50] : [50, 100, 200, 250, 500, 1000, 2000, 5000];
    let step = steps[steps.length - 1];
    for (const s of steps) {
      if (span / s <= 5) {
        step = s;
        break;
      }
    }
    // ПГРАФ229: домен шире таблицы шагов (урон 0–200000) — шаг
    // удваиваем, иначе 41 подпись вместо читаемых ≤8.
    while (span / step > 5 && Number.isFinite(step * 2)) step *= 2;
    const ticks = [];
    const first = Math.ceil(domain.lo / step) * step;
    for (let v = first; v <= domain.hi + 1e-9 && ticks.length < 12; v += step) {
      // ПAA2-230: v*100 при v~1e308 переполнялся в Infinity.
      const t = Math.abs(v) < 1e15 ? Math.round(v * 100) / 100 : v;
      if (Number.isFinite(t)) ticks.push(t);
      if (!(v + step > v)) break;
    }
    // Края добавляем, только если не слипаются с соседним делением
    // (2400 рядом с 2500 на скриншоте ПГ читались как одна подпись).
    if (!ticks.length || ticks[0] - domain.lo >= step * 0.45) ticks.unshift(domain.lo);
    if (domain.hi - ticks[ticks.length - 1] >= step * 0.45) ticks.push(domain.hi);
    return ticks;
  }

  // Нормализация точек дневного ряда: только валидные даты и бои > 0;
  // значение метрики может быть null (урон дня неизвестен) — такая
  // точка не рисуется и рвёт линию, а не становится нулём.
  function normalizePoints(days, metric) {
    const byKey = new Map();
    const seenExact = new Set();
    (Array.isArray(days) ? days : []).forEach((d) => {
      if (!d || !validDate(d.date)) return;
      // ПГРАФ229: дробные бои/победы — битые данные, не округляем
      // их в существование (10,6 боёв не бывает).
      if (!Number.isInteger(d.battles) || d.battles <= 0) return;
      const battles = d.battles;
      const wins = Number.isInteger(d.wins) && d.wins >= 0 && d.wins <= battles ? d.wins : null;
      // Одна правда о винрейте: победы известны — пересчитываем из
      // них (поле winrate может противоречить wins/battles); нет —
      // берём поле, только если оно само валидно (0..100).
      const winrate =
        wins != null
          ? Math.round((10000 * wins) / battles) / 100
          : isNum(d.winrate) && d.winrate >= 0 && d.winrate <= 100
            ? d.winrate
            : null;
      // ПBB-230: средний урон боя выше 20000 невозможен (тот же
      // потолок, что в game-features); 1e308 не утекает в Infinity.
      const avgDamage =
        isNum(d.avgDamage) && d.avgDamage >= 0 && d.avgDamage <= 20000 ? d.avgDamage : null;
      // spanDays капим годом: 36500 растягивал график до 2126 года.
      const spanDays =
        Number.isInteger(d.spanDays) && d.spanDays >= 1 ? Math.min(366, d.spanDays) : 1;
      // Точный дубль строки — та же запись, не вторые бои; разные
      // строки одной даты мержатся суммой боёв/побед ниже.
      const exact =
        d.date + '|' + spanDays + '|' + battles + '|' + wins + '|' + winrate + '|' + avgDamage;
      if (seenExact.has(exact)) return;
      seenExact.add(exact);
      const key = d.date + '|' + spanDays;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, {
          date: d.date,
          endDate: shiftDate(d.date, spanDays - 1),
          spanDays: spanDays,
          battles: battles,
          wins: wins,
          winrate: winrate,
          avgDamage: avgDamage,
        });
        return;
      }
      const mergedBattles = prev.battles + battles;
      const mergedWins = prev.wins != null && wins != null ? prev.wins + wins : null;
      prev.winrate =
        mergedWins != null
          ? Math.round((10000 * mergedWins) / mergedBattles) / 100
          : prev.winrate != null && winrate != null
            ? Math.round(
                ((prev.winrate * prev.battles + winrate * battles) / mergedBattles) * 100,
              ) / 100
            : null;
      prev.avgDamage =
        prev.avgDamage != null && avgDamage != null
          ? Math.round(
              prev.avgDamage * (prev.battles / mergedBattles) +
                avgDamage * (battles / mergedBattles),
            )
          : null;
      prev.battles = mergedBattles;
      prev.wins = mergedWins;
    });
    const out = Array.from(byKey.values()).map((p) => {
      const value = metric === 'avgDamage' ? p.avgDamage : p.winrate;
      return Object.assign({}, p, { value: isNum(value) ? value : null });
    });
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.spanDays - b.spanDays));
    return out;
  }

  // Раскладка: x по реальным датам (пропуск дней виден расстоянием,
  // а не сжимается), сегменты линии рвутся на непокрытых днях и на
  // точках без значения метрики. Высота компактна при 1–2 точках.
  function layoutSeries(days, metric) {
    const m = metric === 'avgDamage' ? 'avgDamage' : 'winrate';
    const all = normalizePoints(days, m);
    const pts = all.filter((p) => p.value != null);
    const W = 980; // широкая карточка: без letterbox-полей по бокам
    const H = pts.length <= 1 ? 118 : pts.length === 2 ? 140 : 176;
    const PL = 52;
    const PR = 14;
    const PT = 18;
    const PB = 26;
    if (!pts.length) {
      return {
        metric: m,
        points: [],
        allPoints: all,
        width: W,
        height: H,
        domain: null,
        ticks: [],
        segments: [],
        gaps: 0,
      };
    }
    const domain = domainFor(
      pts.map((p) => p.value),
      m,
    );
    const firstOrd = Math.min.apply(
      null,
      pts.map((p) => dayOrdinal(p.date)),
    );
    // ПAA2-230: конец оси — максимум endDate, а не последний по дате
    // старт: перекрывающийся span уводил x за viewBox (1157 > 980).
    const lastOrd = Math.max.apply(
      null,
      pts.map((p) => dayOrdinal(p.endDate)),
    );
    const xFor = (p) => {
      if (pts.length === 1) return PL + (W - PL - PR) / 2;
      const mid = (dayOrdinal(p.date) + dayOrdinal(p.endDate)) / 2;
      const span = Math.max(1, lastOrd - firstOrd);
      return PL + ((mid - firstOrd) / span) * (W - PL - PR);
    };
    const yFor = (v) => PT + (1 - (v - domain.lo) / (domain.hi - domain.lo || 1)) * (H - PT - PB);
    const placed = pts.map((p) =>
      Object.assign({}, p, {
        x: Math.max(PL, Math.min(W - PR, xFor(p))),
        y: yFor(p.value),
      }),
    );
    // Перекрывающиеся спаны: центр раннего спана правее следующей
    // точки — x обязан расти по порядку точек и влезать в поле.
    // ПBB-230: шаг +1 возможен, только пока точек не больше ширины
    // поля; при 2000 днях он уводил первую точку в x=-1033. Длинная
    // история честно делит x (точки сливаются), но не выходит за поле.
    if (placed.length - 1 <= W - PR - PL) {
      for (let i = 1; i < placed.length; i++) {
        if (placed[i].x <= placed[i - 1].x) placed[i].x = placed[i - 1].x + 1;
      }
      for (let i = placed.length - 1; i >= 0; i--) {
        const cap = W - PR - (placed.length - 1 - i);
        if (placed[i].x > cap) placed[i].x = cap;
      }
    }
    const segments = [];
    let gaps = 0;
    let cur = [placed[0]];
    for (let i = 1; i < placed.length; i++) {
      const prev = placed[i - 1];
      const coveredUntil = dayOrdinal(prev.endDate);
      const nextStart = dayOrdinal(placed[i].date);
      // Соседние покрытые дни соединяем; день без боёв/снимка между
      // точками — честный разрыв, линия через него не дорисовывается.
      if (nextStart > coveredUntil + 1) {
        gaps++;
        segments.push(cur);
        cur = [placed[i]];
      } else {
        cur.push(placed[i]);
      }
    }
    segments.push(cur);
    return {
      metric: m,
      points: placed,
      allPoints: all,
      width: W,
      height: H,
      padLeft: PL,
      padRight: PR,
      padTop: PT,
      padBottom: PB,
      domain: domain,
      ticks: ticksFor(domain, m),
      segments: segments,
      gaps: gaps,
      yFor: yFor,
    };
  }

  function valueLabel(p, metric) {
    return metric === 'avgDamage' ? fmtInt(p.value) : fmtPct(p.value);
  }
  function dateLabel(p) {
    return p.spanDays > 1 ? fmtDate(p.date) + '–' + fmtDate(p.endDate) : fmtDate(p.date);
  }
  function pointTitle(p, metric) {
    const when =
      p.spanDays > 1
        ? fmtDateFull(p.date) + ' – ' + fmtDateFull(p.endDate) + ' (бои между снимками)'
        : fmtDateFull(p.date);
    const parts = [when + ': ' + p.battles + ' ' + plural(p.battles, 'бой', 'боя', 'боёв')];
    if (p.winrate != null) parts.push('винрейт ' + fmtPct(p.winrate));
    if (p.avgDamage != null) parts.push('ср. урон ' + fmtInt(p.avgDamage));
    if (metric === 'avgDamage' && p.avgDamage == null) parts.push('ср. урон —');
    return parts.join(' · ');
  }

  // HTML графика по дням. opts: {metric, title, snapshots, animate};
  // animate — одноразовая отрисовка линии (решает вызывающий по sig).
  function seriesChartHtml(days, opts) {
    const o = opts || {};
    const metric = o.metric === 'avgDamage' ? 'avgDamage' : 'winrate';
    const title =
      o.title ||
      (metric === 'avgDamage' ? 'График среднего урона по дням' : 'График винрейта по дням');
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
        const d = seg
          .map((pt, i) => (i ? 'L' : 'M') + pt.x.toFixed(1) + ',' + pt.y.toFixed(1))
          .join(' ');
        return `<path class="${lineCls}" pathLength="1" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      })
      .join('');
    const dots = pts
      .map(
        (pt) =>
          `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${pts.length === 1 ? 5 : 4}" fill="var(--accent)" stroke="var(--bg,#0f141c)" stroke-width="1.5"><title>${esc(pointTitle(pt, metric))}</title></circle>`,
      )
      .join('');
    const labelIdx = new Set(pts.length <= 7 ? pts.map((_, i) => i) : [0, pts.length - 1]);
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
        return `<text x="${pt.x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="var(--chart-val,#e8edf3)">${esc(valueLabel(pt, metric))}</text>`;
      })
      .join('');
    // ПAA2-230: 365 точек давали 92 подписи даты на 914px — кап ~20.
    const step = Math.max(
      pts.length > 14 ? 4 : pts.length > 9 ? 3 : pts.length > 6 ? 2 : 1,
      Math.ceil(pts.length / 20),
    );
    const dateLabels = pts
      .map((pt, i) => {
        if (i % step !== 0 && i !== pts.length - 1) return '';
        const anchor =
          pts.length > 1 && i === 0
            ? 'start'
            : pts.length > 1 && i === pts.length - 1
              ? 'end'
              : 'middle';
        return `<text x="${pt.x.toFixed(1)}" y="${H - 7}" text-anchor="${anchor}" font-size="11" fill="var(--chart-lab,#a9b8c9)">${esc(dateLabel(pt))}</text>`;
      })
      .join('');
    // ПГРАФ229: aria на 365 точках была 5863 символа — кап: первая,
    // последняя, min, max и число точек.
    const summary =
      pts.length <= 12
        ? pts.map((pt) => dateLabel(pt) + ' — ' + valueLabel(pt, metric)).join(', ')
        : dateLabel(pts[0]) +
          ' — ' +
          valueLabel(pts[0], metric) +
          ', ' +
          dateLabel(pts[pts.length - 1]) +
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
      `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:${maxH}px;display:block;margin-top:8px" role="img" data-chart-points="${pts.length}" aria-label="${esc(title + ': ' + summary)}">` +
      grid +
      axis +
      // ПГРАФ229: бенчмарк 50% пунктиром, когда он внутри оси.
      (metric === 'winrate' && lay.domain && lay.domain.lo <= 50 && lay.domain.hi >= 50
        ? `<line x1="${lay.padLeft}" y1="${lay.yFor(50).toFixed(1)}" x2="${W - lay.padRight}" y2="${lay.yFor(50).toFixed(1)}" stroke="var(--chart-lab,#a9b8c9)" stroke-dasharray="5 4" opacity="0.7"><title>50% — средний уровень</title></line>`
        : '') +
      paths +
      dots +
      valueLabels +
      dateLabels +
      '</svg>';
    let note;
    if (pts.length === 1) {
      const pt = pts[0];
      note =
        'История копится — пока один день с боями: ' +
        fmtDateFull(pt.date) +
        (pt.spanDays > 1 ? ' – ' + fmtDateFull(pt.endDate) : '') +
        ', ' +
        valueLabel(pt, metric) +
        ' за ' +
        pt.battles +
        ' ' +
        plural(pt.battles, 'бой', 'боя', 'боёв') +
        '. Линия появится со вторым днём.';
    } else if (pts.length === 2) {
      note = 'Пока два дня с боями — линия между ними, история копится.';
    } else {
      note =
        'Точки — только дни, когда были бои (' +
        pts.length +
        ' ' +
        plural(pts.length, 'день', 'дня', 'дней') +
        (Number.isInteger(o.snapshots) && o.snapshots > 0 ? ', снимков: ' + o.snapshots : '') +
        '). Наведите на точку — бои и значения за день.';
    }
    if (metric === 'winrate' && lay.domain && (lay.domain.lo > 0 || lay.domain.hi < 100)) {
      note +=
        ' Ось винрейта усечена: показана область ' +
        Math.round(lay.domain.lo) +
        '–' +
        Math.round(lay.domain.hi) +
        '%, а не 0–100%; пунктир — 50%, средний уровень.';
    }
    if (lay.gaps > 0) {
      note +=
        ' Разрывы линии — дни без боёв или без снимка: через них линия не рисуется, а не идёт через 0%.';
    }
    if (pts.some((pt) => pt.spanDays > 1)) {
      note += ' Точка с диапазоном дат — бои за несколько дней между снимками, не за один день.';
    }
    return svg + `<div class="hint" style="margin-top:4px">${esc(note)}</div>`;
  }

  // Подпись данных графика: перерисовка/анимация только при её смене.
  function seriesSig(days, metric) {
    return normalizePoints(days, metric)
      .map(
        (p) =>
          p.date +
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
          p.avgDamage,
      )
      .join('|');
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
    normalizePoints(days, 'winrate').forEach((p) => {
      if (p.spanDays === 1 && p.value != null) byDate[p.date] = p;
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
      if (!validDate(date)) date = shiftDate(todayStr, -i);
      const p = byDate[date];
      points.push({
        date: date,
        battles: p ? p.battles : 0,
        winrate: p ? Math.round(p.value * 10) / 10 : null,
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

  // HTML спарклайна тренда: ось 0/50/100 подписана, масштаб честный
  // фиксированный; 0/1 точка — компактно с подписью.
  function trendSparkHtml(sp) {
    // ПГРАФ229: сырьё в HTML не печатаем — 150% и undefined боёв
    // становятся честным отсутствием точки.
    const points = (sp && Array.isArray(sp.points) ? sp.points : []).map((pt) => ({
      date: pt && validDate(pt.date) ? pt.date : null,
      battles: pt && Number.isInteger(pt.battles) && pt.battles >= 0 ? pt.battles : null,
      winrate: pt && isNum(pt.winrate) && pt.winrate >= 0 && pt.winrate <= 100 ? pt.winrate : null,
    }));
    const present = points.filter((pt) => pt && pt.winrate != null);
    // ПAA2-230: подпись — по реальному числу дней, не всегда «7 дней».
    const dayCount = points.length || 7;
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
    const xFor = (i) =>
      PL + (points.length <= 1 ? (W - PL - PR) / 2 : (i * (W - PL - PR)) / (points.length - 1));
    const yFor = (v) => PT + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - PT - PB);
    const grid = [0, 50, 100]
      .map(
        (v) =>
          `<line x1="${PL}" y1="${yFor(v).toFixed(1)}" x2="${W - PR}" y2="${yFor(v).toFixed(1)}" stroke="var(--border,#263344)"${v === 50 ? ' stroke-dasharray="3 3"' : ''}/><text x="${PL - 4}" y="${(yFor(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="var(--chart-lab,#a9b8c9)">${v}%</text>`,
      )
      .join('');
    const segs = [];
    let cur = [];
    points.forEach((pt, i) => {
      if (!pt || pt.winrate == null) {
        if (cur.length) segs.push(cur);
        cur = [];
        return;
      }
      cur.push([xFor(i), yFor(pt.winrate)]);
    });
    if (cur.length) segs.push(cur);
    const lines = segs
      .filter((seg) => seg.length >= 2)
      .map(
        (seg) =>
          `<polyline points="${seg.map((c) => c[0].toFixed(1) + ',' + c[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
      )
      .join('');
    const dots = points
      .map((pt, i) =>
        !pt || pt.winrate == null
          ? ''
          : `<circle cx="${xFor(i).toFixed(1)}" cy="${yFor(pt.winrate).toFixed(1)}" r="2.6" fill="var(--accent)"><title>${esc(fmtDateFull(pt.date) + ': ' + fmtPct(pt.winrate) + (pt.battles != null ? ' (' + pt.battles + ' ' + plural(pt.battles, 'бой', 'боя', 'боёв') + ')' : ''))}</title></circle>`,
      )
      .join('');
    const label =
      present.length === 1
        ? 'Винрейт по дням, ' +
          dayWord +
          ' — пока один день: ' +
          fmtPct(present[0].winrate) +
          ' (' +
          fmtDate(present[0].date) +
          '), история копится'
        : 'Винрейт по дням, ' + dayWord;
    return (
      `<div style="margin-top:6px"><svg viewBox="0 0 ${W} ${H}" style="width:190px;height:44px;display:block" role="img" data-chart-points="${present.length}" aria-label="${esc(label)}">` +
      grid +
      lines +
      dots +
      `</svg><div class="hint">${esc(label)}</div></div>`
    );
  }

  // Эволюция из дневного ряда ПС (вместо второго источника из сырых
  // снимков с датой следующего снимка): итоги периода считаются из
  // тоталов дней, а не средним дневных процентов.
  function evolutionFromDays(days) {
    const pts = normalizePoints(days, 'winrate');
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
    let skippedOverlap = 0;
    pts.forEach((p) => {
      // ПГРАФ229: точка внутри уже покрытого спана — подмножество
      // его боёв, второй раз не считаем. ПAA2-230: частично
      // перекрывающийся span тоже не суммируем (хвост нельзя
      // честно выделить из агрегата), но и `to` не тянем до его
      // конца — раньше трекер заявлял период до 14.01 при боях
      // только первого спана.
      if (dayOrdinal(p.date) <= coveredUntil) {
        skippedOverlap++;
        return;
      }
      countedDays++;
      if (p.endDate > to) to = p.endDate;
      coveredUntil = Math.max(coveredUntil, dayOrdinal(p.endDate));
      battles += p.battles;
      // Неизвестные победы — не поражения: знаменатель винрейта
      // только бои дней с известными wins (как уже для урона).
      if (p.wins != null) {
        wins += p.wins;
        winsBattles += p.battles;
      }
      if (p.avgDamage != null) {
        // Взвешенное среднее долями: произведение avgDamage*battles
        // переполнялось в Infinity на крайних значениях.
        const nextDamageBattles = damageBattles + p.battles;
        damageAvg =
          damageAvg == null
            ? p.avgDamage
            : damageAvg * (damageBattles / nextDamageBattles) +
              p.avgDamage * (p.battles / nextDamageBattles);
        damageBattles = nextDamageBattles;
      }
    });
    return {
      available: true,
      points: pts,
      tracker: {
        from: pts[0].date,
        to: to,
        days: countedDays,
        battles: battles,
        wins: wins,
        // ПBB-230: знаменатели рядом с wins/battles, иначе потребитель
        // делит wins на все бои и получает другой винрейт.
        winsBattles: winsBattles,
        damageBattles: damageBattles,
        winrate: winsBattles ? Math.round((10000 * wins) / winsBattles) / 100 : null,
        avgDamage: damageBattles && damageAvg != null ? Math.round(damageAvg) : null,
      },
      note:
        (pts.length === 1
          ? 'История копится — пока один день с боями; линия эволюции появится со вторым днём.'
          : 'Точки — только дни, когда были бои; разрывы — дни без боёв или без снимка.') +
        (skippedOverlap ? ' Перекрывающиеся периоды в итоги повторно не суммируются.' : ''),
    };
  }

  return {
    esc: esc,
    validDate: validDate,
    shiftDate: shiftDate,
    fmtDate: fmtDate,
    fmtDateFull: fmtDateFull,
    fmtInt: fmtInt,
    fmtPct: fmtPct,
    domainFor: domainFor,
    ticksFor: ticksFor,
    normalizePoints: normalizePoints,
    layoutSeries: layoutSeries,
    seriesChartHtml: seriesChartHtml,
    seriesSig: seriesSig,
    trendSparkFromDays: trendSparkFromDays,
    trendSparkHtml: trendSparkHtml,
    evolutionFromDays: evolutionFromDays,
  };
});
