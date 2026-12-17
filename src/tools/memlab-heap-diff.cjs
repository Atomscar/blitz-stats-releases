// memlab-heap-diff.cjs — methods36-D M25a: MemLab-style heap-diff.
// Сценарий: open/close окна/панели xN, heap snapshot до и после,
// diff по конструкторам: рост detached DOM и retainers после закрытия
// = утечка. Работает с V8 heap snapshot JSON (Chrome DevTools format:
// snapshot.meta.node_fields + nodes + strings) и с упрощёнными
// счётчиками {constructorName: count} для unit-тестов.
// CLI: node tools/memlab-heap-diff.cjs before.heapsnapshot after.heapsnapshot
'use strict';
const fs = require('node:fs');

function countByConstructor(snapshot) {
  const counts = new Map();
  if (!snapshot || typeof snapshot !== 'object') return counts;
  // Упрощённый формат счётчиков.
  if (!snapshot.snapshot && !snapshot.nodes) {
    for (const [k, v] of Object.entries(snapshot)) {
      if (Number.isFinite(v)) counts.set(k, v);
    }
    return counts;
  }
  const meta = snapshot.snapshot && snapshot.snapshot.meta;
  const fields = (meta && meta.node_fields) || [];
  const typeIdx = fields.indexOf('type');
  const nameIdx = fields.indexOf('name');
  const types = (meta && meta.node_types && meta.node_types[typeIdx]) || [];
  const nodes = snapshot.nodes || [];
  const strings = snapshot.strings || [];
  const stride = fields.length || 1;
  for (let i = 0; i + stride <= nodes.length; i += stride) {
    const type = types[nodes[i + typeIdx]] || '';
    const name = strings[nodes[i + nameIdx]] || '';
    // Detached DOM в V8 snapshot помечен именем вида "Detached <div>".
    const key = type === 'object' || name.startsWith('Detached') ? name : type + ':' + name;
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function diffSnapshots(before, after, opts) {
  const minGrowth = opts && Number.isFinite(opts.minGrowth) ? opts.minGrowth : 1;
  const b = countByConstructor(before);
  const a = countByConstructor(after);
  const growth = [];
  let detachedBefore = 0;
  let detachedAfter = 0;
  for (const [name, count] of a) {
    if (name.startsWith('Detached')) detachedAfter += count;
    const delta = count - (b.get(name) || 0);
    if (delta >= minGrowth) growth.push({ name, before: b.get(name) || 0, after: count, delta });
  }
  for (const [name, count] of b) if (name.startsWith('Detached')) detachedBefore += count;
  growth.sort((x, y) => y.delta - x.delta);
  return {
    growth,
    detachedDom: {
      before: detachedBefore,
      after: detachedAfter,
      delta: detachedAfter - detachedBefore,
    },
    leakSuspects: growth.filter(
      (g) => g.name.startsWith('Detached') || /Listener|Observer|Timer/.test(g.name),
    ),
  };
}

// Сценарий open/close xN: takeSnapshot — async () => snapshot JSON,
// open/close — действия с окном/панелью. GC между снимками —
// ответственность вызывающего (expose-gc / DevTools collectGarbage).
async function runOpenCloseScenario({ open, close, takeSnapshot, cycles, minGrowth }) {
  const n = Number.isInteger(cycles) && cycles > 0 ? cycles : 50;
  const before = await takeSnapshot();
  for (let i = 0; i < n; i++) {
    await open(i);
    await close(i);
  }
  const after = await takeSnapshot();
  return { cycles: n, ...diffSnapshots(before, after, { minGrowth }) };
}

if (require.main === module) {
  const [beforePath, afterPath] = process.argv.slice(2);
  if (!beforePath || !afterPath) {
    console.error(
      'usage: node tools/memlab-heap-diff.cjs <before.heapsnapshot> <after.heapsnapshot>',
    );
    process.exit(2);
  }
  const before = JSON.parse(fs.readFileSync(beforePath, 'utf8'));
  const after = JSON.parse(fs.readFileSync(afterPath, 'utf8'));
  const diff = diffSnapshots(before, after);
  console.log(JSON.stringify(diff, null, 2));
  process.exit(diff.detachedDom.delta > 0 ? 1 : 0);
}

module.exports = { countByConstructor, diffSnapshots, runOpenCloseScenario };
