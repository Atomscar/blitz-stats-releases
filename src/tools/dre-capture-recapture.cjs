// dre-capture-recapture.cjs — methods36-C M27: DRE (defect removal
// efficiency) срезы origin×severity×фаза×компонент, phase-containment,
// capture-recapture оценка остатка N=n1*n2/m и seeded canary-дефекты.
// Входы машинно записываются (JSON), стоп-критерий «по остатку»
// применим: residualUpperBound при заданных n1/n2/m.
'use strict';

function dreSlices(defects) {
  const rows = Array.isArray(defects) ? defects : [];
  const slices = {};
  const bump = (key) => {
    slices[key] = (slices[key] || 0) + 1;
  };
  let removedBeforeRelease = 0;
  let escaped = 0;
  for (const d of rows) {
    if (!d || typeof d !== 'object') continue;
    bump([d.origin || '?', d.severity || '?', d.phase || '?', d.component || '?'].join('|'));
    if (d.phase === 'release' || d.escaped) escaped += 1;
    else removedBeforeRelease += 1;
  }
  const total = removedBeforeRelease + escaped;
  return {
    slices,
    total,
    removedBeforeRelease,
    escaped,
    dre: total ? removedBeforeRelease / total : null,
    phaseContainment: total ? removedBeforeRelease / total : null,
  };
}

// Capture-recapture (Lincoln-Petersen + Chapman поправка):
// два независимых поиска нашли n1 и n2 дефектов, пересечение m.
// Оценка полного числа N=n1*n2/m, остаток = N - (n1+n2-m).
function captureRecapture(n1, n2, m) {
  if (![n1, n2, m].every((v) => Number.isFinite(v) && v >= 0) || m === 0) {
    return { ok: false, reason: 'нужны n1,n2>=0 и пересечение m>0' };
  }
  const estimate = ((n1 + 1) * (n2 + 1)) / (m + 1) - 1; // Chapman
  const found = n1 + n2 - m;
  const residual = Math.max(0, estimate - found);
  // Верхняя граница ~95%: дисперсия Chapman.
  const variance = ((n1 + 1) * (n2 + 1) * (n1 - m) * (n2 - m)) / ((m + 1) ** 2 * (m + 2));
  const residualUpperBound = Math.max(
    0,
    estimate + 1.96 * Math.sqrt(Math.max(0, variance)) - found,
  );
  return { ok: true, n1, n2, m, estimate, found, residual, residualUpperBound };
}

// Seeded canary: детерминированный набор известных дефектов, который
// поиск обязан найти; доля найденных — чувствительность метода.
function seededCanary(seed, count) {
  let s = (Number.isInteger(seed) ? seed : 23036) >>> 0 || 1;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const kinds = ['null-deref', 'off-by-one', 'race', 'rounding', 'fail-open', 'leak'];
  return Array.from({ length: count || 10 }, (_, i) => ({
    id: 'canary-' + i,
    kind: kinds[Math.floor(next() * kinds.length)],
    component: 'canary',
    severity: 'major',
    origin: 'seeded canary',
    phase: 'test',
  }));
}

function canarySensitivity(canaries, foundIds) {
  const found = new Set(foundIds || []);
  const list = Array.isArray(canaries) ? canaries : [];
  if (!list.length) return null;
  return list.filter((c) => found.has(c.id)).length / list.length;
}

if (require.main === module) {
  const [n1, n2, m] = process.argv.slice(2).map(Number);
  console.log(JSON.stringify(captureRecapture(n1, n2, m), null, 2));
}

module.exports = { dreSlices, captureRecapture, seededCanary, canarySensitivity };
