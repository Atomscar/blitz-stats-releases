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
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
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
    if (b < 0 || w < 0 || w > b || priorRate < 0 || priorRate > 1 || priorWeight < 0) return null;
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
    if (rd <= 0 || vol <= 0 || t <= 0 || !Array.isArray(games)) return null;
    const SCALE = 173.7178;
    const mu = (rating - 1500) / SCALE;
    const phi = rd / SCALE;
    const clean = [];
    for (const g of games) {
      if (!g) return null;
      const gr = strictNum(g.rating);
      const grd = strictNum(g.rd);
      const score = strictNum(g.score);
      if (gr == null || grd == null || score == null || grd <= 0) return null;
      if (score !== 0 && score !== 0.5 && score !== 1) return null;
      clean.push({ mu: (gr - 1500) / SCALE, phi: grd / SCALE, score: score });
    }
    if (!clean.length) {
      const phiNew = Math.sqrt(phi * phi + vol * vol);
      return { rating: rating, rd: phiNew * SCALE, vol: vol, games: 0 };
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
    const phiStar = Math.sqrt(phi * phi + volNew * volNew);
    const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
    const muNew = mu + phiNew * phiNew * deltaSum;
    return { rating: muNew * SCALE + 1500, rd: phiNew * SCALE, vol: volNew, games: clean.length };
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
    if (baseline < 0 || baseline > 1 || drift < 0 || threshold <= 0) return null;
    let sPlus = 0;
    let sMinus = 0;
    let counted = 0;
    let skipped = 0;
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const x = r === true || r === 1 ? 1 : r === false || r === 0 ? 0 : null;
      if (x == null) {
        skipped += 1;
        continue;
      }
      counted += 1;
      sPlus = Math.max(0, sPlus + (x - baseline - drift));
      sMinus = Math.min(0, sMinus + (x - baseline + drift));
      if (sPlus >= threshold || sMinus <= -threshold) {
        return {
          alarm: true,
          direction: sPlus >= threshold ? 'up' : 'down',
          index: i,
          counted: counted,
          skipped: skipped,
          sPlus: sPlus,
          sMinus: sMinus,
        };
      }
    }
    return {
      alarm: false,
      direction: null,
      index: null,
      counted: counted,
      skipped: skipped,
      sPlus: sPlus,
      sMinus: sMinus,
    };
  }

  return { bayesShrinkRate, glicko2, cusumWinShift };
});
