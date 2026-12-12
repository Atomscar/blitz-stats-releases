// analytics229.js — 2.2.9 п.66–68: байесовская усадка, Glicko-2, CUSUM.
// Чистые функции на ленте боёв; trend.js реэкспортирует API.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Analytics229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ---- 2.2.9 п.66–68: байесовская усадка, Glicko-2, CUSUM ----
  // Чистые функции на ленте боёв; UI-подключение — отдельным пакетом,
  // здесь только честная математика с тестами на известных значениях.
  // Невозможное/битое — null, а не выдуманная цифра.
  function strictNum(v) {
    // ПФАЗ230/ПЧИС230: строка/bool/null/массив — не число (Number('50')
    // и Number([5]) маскировали битый store под данные); невозможное — null.
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  // п.66: усадка винрейта к априорному уровню — 3/3 побед не «100%»,
  // а оценка, притянутая к prior пропорционально весу priorWeight боёв.
  function bayesShrinkRate(wins, battles, opts) {
    const w = strictNum(wins);
    const b = strictNum(battles);
    const o = opts || {};
    const priorRate = o.priorRate == null ? 0.5 : strictNum(o.priorRate);
    const priorWeight = o.priorWeight == null ? 30 : strictNum(o.priorWeight);
    if (w == null || b == null || priorRate == null || priorWeight == null) return null;
    if (
      b <= 0 ||
      w < 0 ||
      w > b ||
      // ПАГ6-230: счётчики — safe-integer в разумном пределе:
      // battles=1e308 не даёт rate=100%.
      !Number.isSafeInteger(w) ||
      !Number.isSafeInteger(b) ||
      b > 1e9 ||
      priorRate < 0 ||
      priorRate > 1 ||
      priorWeight < 0 ||
      priorWeight > 1e6
    )
      return null;
    if (b + priorWeight === 0) return null;
    const rate = (w + priorRate * priorWeight) / (b + priorWeight);
    return {
      rate: rate,
      ratePct: rate * 100,
      wins: w,
      battles: b,
      priorRate: priorRate,
      priorWeight: priorWeight,
    };
  }
  // п.67: Glicko-2 (Glickman), один рейтинговый период.
  // player/games: {rating, rd, vol?}; score 1/0.5/0. Нет игр — RD растёт.
  function glicko2(player, games, tau) {
    const p = player || {};
    const rating = strictNum(p.rating);
    const rd = strictNum(p.rd);
    const vol = p.vol == null ? 0.06 : strictNum(p.vol);
    const t = tau == null ? 0.5 : strictNum(tau);
    if (rating == null || rd == null || vol == null || t == null) return null;
    if (
      rd <= 0 ||
      rd > 350 ||
      vol <= 0 ||
      vol > 1 ||
      t <= 0 ||
      t > 2 ||
      Math.abs(rating) > 10000 ||
      !Array.isArray(games)
    )
      return null;
    const SCALE = 173.7178;
    const mu = (rating - 1500) / SCALE;
    const phi = rd / SCALE;
    const clean = [];
    for (const g of games) {
      if (!g) return null;
      const gr = strictNum(g.rating);
      const grd = strictNum(g.rd);
      const score = strictNum(g.score);
      if (
        gr == null ||
        grd == null ||
        score == null ||
        grd <= 0 ||
        grd > 350 ||
        Math.abs(gr) > 10000
      )
        return null;
      if (score !== 0 && score !== 0.5 && score !== 1) return null;
      clean.push({ mu: (gr - 1500) / SCALE, phi: grd / SCALE, score: score });
    }
    if (!clean.length) {
      const phiNew = Math.sqrt(phi * phi + vol * vol);
      return { rating: rating, rd: Math.min(350, phiNew * SCALE), vol: vol, games: 0 };
    }
    const gPhi = (ph) => 1 / Math.sqrt(1 + (3 * ph * ph) / (Math.PI * Math.PI));
    let vInv = 0;
    let deltaSum = 0;
    for (const g of clean) {
      const e = 1 / (1 + Math.exp(-gPhi(g.phi) * (mu - g.mu)));
      vInv += gPhi(g.phi) * gPhi(g.phi) * e * (1 - e);
      deltaSum += gPhi(g.phi) * (g.score - e);
    }
    if (!(vInv > 0)) return null;
    const v = 1 / vInv;
    const delta = v * deltaSum;
    // Новая волатильность: итерация Illinois (шаг 5 алгоритма Glickman).
    const a = Math.log(vol * vol);
    const f = (x) => {
      const ex = Math.exp(x);
      const num = ex * (delta * delta - phi * phi - v - ex);
      const den = 2 * (phi * phi + v + ex) * (phi * phi + v + ex);
      return num / den - (x - a) / (t * t);
    };
    let A = a;
    let B;
    if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
    else {
      let k = 1;
      while (f(a - k * t) < 0 && k < 100) k += 1;
      B = a - k * t;
    }
    let fA = f(A);
    let fB = f(B);
    for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i += 1) {
      const C = A + ((A - B) * fA) / (fB - fA);
      const fC = f(C);
      if (fC * fB <= 0) {
        A = B;
        fA = fB;
      } else {
        fA = fA / 2;
      }
      B = C;
      fB = fC;
    }
    const volNew = Math.exp(A / 2);
    if (!Number.isFinite(volNew) || volNew <= 0 || volNew > 1) return null;
    const phiStar = Math.sqrt(phi * phi + volNew * volNew);
    const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
    const muNew = mu + phiNew * phiNew * deltaSum;
    const outRating = muNew * SCALE + 1500;
    const outRd = phiNew * SCALE;
    if (!Number.isFinite(outRating) || !Number.isFinite(outRd)) return null;
    return { rating: outRating, rd: outRd, vol: volNew, games: clean.length };
  }
  // п.68: двухсторонний CUSUM сдвига винрейта от baseline.
  // drift k — допустимый шум на бой, threshold h — порог тревоги.
  function cusumWinShift(results, opts) {
    if (!Array.isArray(results)) return null;
    const o = opts || {};
    const baseline = o.baseline == null ? 0.5 : strictNum(o.baseline);
    const drift = o.drift == null ? 0.1 : strictNum(o.drift);
    const threshold = o.threshold == null ? 2 : strictNum(o.threshold);
    if (baseline == null || drift == null || threshold == null) return null;
    if (baseline <= 0 || baseline >= 1 || drift < 0 || drift >= 0.5 || threshold <= 0) return null;
    // Объекты с ts сортируем хронологически: порядок импорта/ленты
    // (newest-first) не должен переворачивать вывод.
    const rows = results.map((r, i) => {
      let x = null;
      let ts = null;
      if (r && typeof r === 'object') {
        const w = r.win != null ? r.win : r.result;
        x =
          w === true || w === 1 || w === 'win' || w === 'victory'
            ? 1
            : w === false || w === 0 || w === 'loss' || w === 'defeat'
              ? 0
              : null;
        const tRaw = r.ts != null ? r.ts : r.at;
        ts =
          strictNum(tRaw) != null
            ? strictNum(tRaw)
            : typeof tRaw === 'string' && Number.isFinite(Date.parse(tRaw))
              ? Date.parse(tRaw)
              : null;
      } else {
        x =
          r === true || r === 1 || r === 'win' || r === 'victory'
            ? 1
            : r === false || r === 0 || r === 'loss' || r === 'defeat'
              ? 0
              : null;
      }
      return { x: x, ts: ts, i: i };
    });
    // ПАГ6-230: сортируем только когда метка есть у всех учтённых
    // боёв: смешанные ts/no-ts не переставляют порядок (no-ts не
    // уезжают в конец через Infinity).
    const countedRows = rows.filter((r) => r.x != null);
    if (countedRows.length && countedRows.every((r) => r.ts != null))
      rows.sort((a, b) => (a.ts == null ? 0 : a.ts) - (b.ts == null ? 0 : b.ts) || a.i - b.i);
    let sPlus = 0;
    let sMinus = 0;
    let counted = 0;
    let skipped = 0;
    let lastAlarm = null;
    for (const row of rows) {
      if (row.x == null) {
        skipped += 1;
        continue;
      }
      counted += 1;
      sPlus = Math.max(0, sPlus + (row.x - baseline - drift));
      sMinus = Math.min(0, sMinus + (row.x - baseline + drift));
      if (sPlus >= threshold || sMinus <= -threshold) {
        // Restart после сигнала: древний alarm не выдаём за текущий,
        // возвращаем последний и его возраст в боях.
        lastAlarm = {
          alarm: true,
          direction: sPlus >= threshold ? 'up' : 'down',
          index: counted - 1,
          countedAtAlarm: counted,
          sPlus: sPlus,
          sMinus: sMinus,
        };
        sPlus = 0;
        sMinus = 0;
      }
    }
    if (!counted) return null;
    if (lastAlarm)
      return {
        alarm: true,
        direction: lastAlarm.direction,
        index: lastAlarm.index,
        ageBattles: counted - lastAlarm.countedAtAlarm,
        counted: counted,
        skipped: skipped,
        // ПАГ6-230: sPlus/sMinus — текущее состояние после alarm,
        // значения в момент alarm — отдельно (AtAlarm).
        sPlus: sPlus,
        sMinus: sMinus,
        sPlusAtAlarm: lastAlarm.sPlus,
        sMinusAtAlarm: lastAlarm.sMinus,
      };
    return {
      alarm: false,
      direction: null,
      index: null,
      ageBattles: null,
      counted: counted,
      skipped: skipped,
      sPlus: sPlus,
      sMinus: sMinus,
    };
  }

  // 2.2.9 ПАН1/ПР1/ПСД1: честная аналитика без внешних библиотек.
  function cleanNums(a) {
    if (!Array.isArray(a)) return null;
    const o = [];
    for (const v of a) {
      const n = strictNum(v);
      if (n == null) return null;
      o.push(n);
    }
    return o;
  }
  function bhFdr(pvals, q) {
    const p = cleanNums(pvals);
    const qq = q == null ? 0.05 : strictNum(q);
    if (!p || qq == null || qq <= 0 || qq >= 1 || p.some((x) => x < 0 || x > 1)) return null;
    const idx = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    let k = -1;
    idx.forEach(([v], r) => {
      if (v <= ((r + 1) / p.length) * qq) k = r;
    });
    const rej = new Array(p.length).fill(false);
    for (let r = 0; r <= k; r++) rej[idx[r][1]] = true;
    return { reject: rej, threshold: k < 0 ? null : idx[k][0], q: qq };
  }
  function conformalInterval(residuals, pred, alpha) {
    const r = cleanNums(residuals);
    const pr = strictNum(pred);
    const al = alpha == null ? 0.1 : strictNum(alpha);
    if (!r || r.length < 10 || pr == null || al == null || al <= 0 || al >= 1) return null;
    const s = r.map(Math.abs).sort((a, b) => a - b);
    const rank = Math.ceil((s.length + 1) * (1 - al));
    if (rank > s.length) return null; // запрошенное покрытие недостижимо при этом n
    const half = s[rank - 1];
    if (!Number.isFinite(pr - half) || !Number.isFinite(pr + half)) return null;
    return {
      lo: pr - half,
      hi: pr + half,
      half: half,
      n: r.length,
      alpha: al,
      coverage: rank / (s.length + 1),
    };
  }
  // ППЕРФ230: Mann-Kendall/Theil-Sen — O(n^2) пар. При n=1000 это
  // ~500 тыс. наклонов и сотни мс синхронно (слабый ПК — секунды
  // зависания). Длинный ряд равномерно даунсэмплится до 200 точек
  // (первая и последняя сохраняются); наклон считается по ИСХОДНЫМ
  // индексам, поэтому slope остаётся «на один шаг исходного ряда»,
  // а не на шаг выборки. Результат честно подписан: downsampled,
  // sampledN и sampleNote — UI обязан показать подпись, а не
  // выдавать оценку за точный расчёт по всем точкам.
  const MK_MAX_POINTS = 200;
  const MK_MAX_INPUT = 100000;
  function mannKendallTheilSen(series) {
    const all = cleanNums(series);
    if (!all || all.length < 3 || all.length > MK_MAX_INPUT) return null;
    let x = all;
    let idx = null;
    if (all.length > MK_MAX_POINTS) {
      x = [];
      idx = [];
      for (let k = 0; k < MK_MAX_POINTS; k++) {
        const i = Math.round((k * (all.length - 1)) / (MK_MAX_POINTS - 1));
        idx.push(i);
        x.push(all[i]);
      }
    }
    let s = 0;
    const n = x.length;
    // Float64Array + нативная сортировка: без push и компаратора на
    // каждой паре — медиана наклонов заметно дешевле на слабом ПК.
    const slopes = new Float64Array((n * (n - 1)) / 2);
    let si = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        s += Math.sign(x[j] - x[i]);
        slopes[si++] = (x[j] - x[i]) / ((idx ? idx[j] : j) - (idx ? idx[i] : i));
      }
    slopes.sort();
    const m = slopes.length;
    const slope = m % 2 ? slopes[(m - 1) / 2] : (slopes[m / 2 - 1] + slopes[m / 2]) / 2;
    const tieCounts = {};
    for (const v of x) tieCounts[v] = (tieCounts[v] || 0) + 1;
    const tieTerm = Object.values(tieCounts).reduce((acc, t) => acc + t * (t - 1) * (2 * t + 5), 0);
    const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
    const z = s === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(varS);
    if (!Number.isFinite(slope) || !Number.isFinite(z)) return null;
    return {
      s: s,
      z: z,
      slope: slope,
      direction:
        slope > 0 || (slope === 0 && s > 0)
          ? 'up'
          : slope < 0 || (slope === 0 && s < 0)
            ? 'down'
            : 'flat',
      n: all.length,
      sampledN: n,
      downsampled: !!idx,
      sampleNote: idx ? 'Оценка по ' + n + ' равномерно выбранным точкам из ' + all.length : null,
    };
  }
  function kaplanMeier(events) {
    if (!Array.isArray(events) || !events.length) return null;
    const rows = [];
    for (const e of events) {
      if (!e) return null;
      const t = strictNum(e.t);
      if (t == null || t < 0 || typeof e.died !== 'boolean') return null;
      rows.push({ t: t, died: e.died });
    }
    rows.sort((a, b) => a.t - b.t);
    let surv = 1;
    const curve = [];
    let i = 0;
    while (i < rows.length) {
      const t = rows[i].t;
      const atRisk = rows.length - i;
      let deaths = 0;
      let j = i;
      while (j < rows.length && rows[j].t === t) {
        if (rows[j].died) deaths++;
        j++;
      }
      if (deaths) surv *= 1 - deaths / atRisk;
      curve.push({ t: t, survival: surv, atRisk: atRisk, deaths: deaths });
      i = j;
    }
    return { curve: curve, median: (curve.find((c) => c.survival <= 0.5) || {}).t ?? null };
  }
  function sprtTilt(results, opts) {
    if (!Array.isArray(results)) return null;
    const o = opts || {};
    const p0 = o.p0 == null ? 0.55 : strictNum(o.p0);
    const p1 = o.p1 == null ? 0.4 : strictNum(o.p1);
    const alpha = o.alpha == null ? 0.05 : strictNum(o.alpha);
    const beta = o.beta == null ? 0.1 : strictNum(o.beta);
    // ПАГ6-230: alpha+beta>=1 — вырожденные границы (upper<0):
    // первый бой любого исхода давал 'tilt'. Отклоняем.
    if (
      [p0, p1, alpha, beta].some((v) => v == null || v <= 0 || v >= 1) ||
      p1 >= p0 ||
      alpha + beta >= 1
    )
      return null;
    const upper = Math.log((1 - beta) / alpha);
    const lower = Math.log(beta / (1 - alpha));
    let llr = 0;
    let n = 0;
    let decided = null;
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      // ПАГ6-230: объектная форма {win}/{result} — как в cusum/quests;
      // ничья пропускается, а не считается поражением.
      const w = r && typeof r === 'object' ? (r.win != null ? r.win : r.result) : r;
      const x =
        w === true || w === 1 || w === 'win' || w === 'victory'
          ? 1
          : w === false || w === 0 || w === 'loss' || w === 'defeat'
            ? 0
            : null;
      if (x == null) continue;
      n++;
      llr += x ? Math.log(p1 / p0) : Math.log((1 - p1) / (1 - p0));
      // ПАГ6-230: первое пересечение границы — решение и его индекс,
      // но n считает все учтённые бои серии (потребитель видит объём
      // данных, а не точку остановки).
      if (!decided && llr >= upper) decided = { decision: 'tilt', index: i, llr: llr };
      else if (!decided && llr <= lower) decided = { decision: 'ok', index: i, llr: llr };
    }
    if (decided)
      return {
        decision: decided.decision,
        index: decided.index,
        n: n,
        llr: llr,
        llrAtDecision: decided.llr,
      };
    return { decision: 'continue', index: null, n: n, llr: llr };
  }
  function madAnomalies(series, threshold) {
    const x = cleanNums(series);
    const th = threshold == null ? 3.5 : strictNum(threshold);
    if (!x || x.length < 5 || th == null || th <= 0) return null;
    const med = (a) => {
      const s = [...a].sort((p, q) => p - q);
      const m = s.length;
      return m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
    };
    const median = med(x);
    const mad = med(x.map((v) => Math.abs(v - median)));
    const scale = mad === 0 ? x.reduce((acc, v) => acc + Math.abs(v - median), 0) / x.length : mad;
    if (!Number.isFinite(scale) || !Number.isFinite(median)) return null;
    if (scale === 0) return { median: median, mad: 0, anomalies: [] };
    const anomalies = [];
    // ПАГ6-230: при mad=0 fallback meanAD маскирует одиночный выброс
    // на постоянном фоне при малом n (max z = 0,6745*n < 3,5 при
    // n<=5 при любом выбросе). Порог зависит от n, плюс отклонение
    // обязано быть существенным относительно медианы — 101 на фоне
    // сотен аномалией не становится.
    const thEff = mad === 0 ? Math.min(th, 0.6745 * x.length * 0.9) : th;
    x.forEach((v, i) => {
      const z = (0.6745 * (v - median)) / scale;
      const material = mad !== 0 || median === 0 || Math.abs(v - median) >= 0.5 * Math.abs(median);
      if (material && Math.abs(z) > thEff) anomalies.push({ index: i, value: v, z: z });
    });
    return { median: median, mad: mad, anomalies: anomalies };
  }

  function radarPercentiles(values, refs) {
    if (!values || !refs) return null;
    const out = {};
    for (const k of Object.keys(values)) {
      const v = strictNum(values[k]);
      const r = cleanNums(refs[k]);
      if (v == null || !r || !r.length) return null;
      out[k] = (r.filter((x) => x <= v).length / r.length) * 100;
    }
    return out;
  }
  function hexbinCounts(points, size) {
    if (!Array.isArray(points)) return null;
    const s = size == null ? 1 : strictNum(size);
    if (s == null || s <= 0) return null;
    const map = new Map();
    for (const p of points) {
      if (!p) return null;
      const x = strictNum(p.x);
      const y = strictNum(p.y);
      if (x == null || y == null) return null;
      const col = Math.round(x / (s * 1.5));
      const row = Math.round((y - (col % 2 ? s * 0.866 : 0)) / (s * 1.732));
      if (!Number.isFinite(col) || !Number.isFinite(row)) return null;
      const key = col + ',' + row;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return [...map.entries()]
      .map(([k, count]) => {
        const [col, row] = k.split(',').map(Number);
        return { col: col, row: row, count: count };
      })
      .sort((a, b) => b.count - a.count);
  }
  function spreadsheetXml(rows) {
    if (!Array.isArray(rows)) return null;
    const esc = (v) =>
      Array.from(String(v == null ? '' : v))
        .filter((ch) => {
          const code = ch.codePointAt(0);
          return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
        })
        .join('')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    let body = '';
    for (const r of rows) {
      if (!Array.isArray(r)) return null;
      body +=
        '<Row>' +
        r
          .map((c) => {
            const n = typeof c === 'number' && Number.isFinite(c);
            return (
              '<Cell><Data ss:Type="' + (n ? 'Number' : 'String') + '">' + esc(c) + '</Data></Cell>'
            );
          })
          .join('') +
        '</Row>';
    }
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Blitz Stats"><Table>' +
      body +
      '</Table></Worksheet></Workbook>'
    );
  }
  // ПФАЗ230: JSON.parse('{"a":1e999}') даёт Infinity — невозможное
  // число становится null, а не протекает в расчёты/UI. Ключи
  // __proto__/constructor/prototype вырезаются: результат могут
  // мержить в store, и polluted-ключ не должен доехать до merge.
  function sanitizeJsonValue(v, depth) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (!v || typeof v !== 'object') return v;
    if (depth > 100) return null;
    if (Array.isArray(v)) return v.map((x) => sanitizeJsonValue(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = sanitizeJsonValue(v[k], depth + 1);
    }
    return out;
  }
  function jsonRepairLite(text) {
    if (typeof text !== 'string') return null;
    try {
      return sanitizeJsonValue(JSON.parse(text), 0);
    } catch (_e) {
      /* битый JSON — честный null ниже, не выдумка */
    }
    // Сканируем вне строк: скобки/запятые внутри строк не трогаем.
    let out = '';
    const stack = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        out += c;
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') {
        inStr = true;
        out += c;
        continue;
      }
      if (c === '{' || c === '[') stack.push(c);
      if (c === '}' || c === ']') stack.pop();
      if (c === ',') {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === '}' || text[j] === ']') continue;
      }
      out += c;
    }
    let t = out.trim();
    while (stack.length) t += stack.pop() === '[' ? ']' : '}';
    try {
      return sanitizeJsonValue(JSON.parse(t), 0);
    } catch (_e) {
      return null;
    }
  }
  return {
    bayesShrinkRate,
    glicko2,
    cusumWinShift,
    bhFdr,
    conformalInterval,
    mannKendallTheilSen,
    kaplanMeier,
    sprtTilt,
    madAnomalies,
    radarPercentiles,
    hexbinCounts,
    spreadsheetXml,
    jsonRepairLite,
  };
});
