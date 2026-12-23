// phase44-frontA-biome.test.cjs — фаза 44, фронт A: biome warnings.
// Seeded: семантика замен noArguments/useArrowFunction/noCommaOperator/
// noAdjacentSpacesInRegex/useMathMinMax сохранена, ложные классы не тронуты.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('Ф44A pickNum rest: альтернативы, cap, ноль-placeholder, мусор', () => {
  const src = read('quests.js');
  const start = src.indexOf('function pickNum(');
  const end = src.indexOf('\n}\n', start);
  assert.ok(start > 0 && end > start);
  const pickNum = new vm.Script(src.slice(start, end + 2) + '\npickNum;').runInThisContext();
  assert.equal(pickNum(50000, '50000', 42000), 42000); // битая строка не касует живую
  assert.equal(pickNum(null, 0, 50000), 50000); // 0 — placeholder
  assert.equal(pickNum(null, 0, 0), 0);
  assert.equal(pickNum(7, 8, 5), 5); // cap отсекает невозможное
  assert.equal(pickNum(null), null);
  assert.equal(pickNum(null, -1, 2.5, '3', null), null);
});

test('Ф44A обёртки game-features: все аргументы доходят через rest', () => {
  const gf = require('../renderer/game-features.js');
  assert.ok(Math.abs(gf.normalCdf(0) - 0.5) < 1e-6);
  const pct = gf.percentileApprox(1500, 1200, 300, 100); // 4 аргумента через safeExport+p1Fn
  assert.equal(pct.z, 1);
  assert.equal(pct.percentile, 84);
});

test('Ф44A server-snapshots стрелки: cleanInstant и secondaryRaw как раньше', () => {
  const snap = require('../server-snapshots.js');
  const base = {
    battles: 100,
    wins: 60,
    damage: 150000,
    survived: 40,
    hits: 800,
    shots: 1000,
    xp: 90000,
    frags: 120,
    secondaryRaw: { hits: 900, shots: 1000 },
  };
  const ok = snap.cleanEntry({
    ...base,
    firstAt: '2026-12-01T10:00:00Z',
    lastAt: '2026-12-02T10:00:00+03:00',
  });
  assert.equal(ok.firstAt, '2026-12-01T10:00:00.000Z');
  assert.equal(ok.lastAt, '2026-12-02T07:00:00.000Z');
  assert.deepEqual(ok.secondaryRaw, { hits: 900 }); // shots совпал с текущим — не сырой
  const bad = snap.cleanEntry({
    ...base,
    firstAt: '2026-12-01T10:00:00',
    lastAt: '2026-13-02T10:00:00Z',
  });
  assert.equal(bad.firstAt, null); // без зоны — не момент
  assert.equal(bad.lastAt, null); // 13-й месяц — мусор
});

test('Ф44A Math.max с NaN-гардом равен тернарнику на всех числах', () => {
  const table = [
    [5, 5],
    [0, 0],
    [-5, 0],
    [NaN, 0],
    [Infinity, Infinity],
    [-Infinity, 0],
    [0.5, 0.5],
  ];
  for (const [d, expected] of table) assert.equal(Math.max(d || 0, 0), expected, String(d));
  assert.ok(read('main.js').includes('battles: Math.max(diffBattles || 0, 0)'));
});

test('Ф44A regex {2} равен двум буквальным пробелам', () => {
  const src = 'if (averagesLoading) return averagesLoading;\n  averagesLoading = 1;';
  assert.ok(/if \(averagesLoading\) return averagesLoading;\n {2}averagesLoading/.test(src));
  assert.ok(
    !/if \(averagesLoading\) return averagesLoading;\n {2}averagesLoading/.test(
      'if (averagesLoading) return averagesLoading;\n averagesLoading = 1;',
    ),
  );
  assert.ok(
    /function canonicalBattleId\(idRaw\)\{[\s\S]*?\n {2}\}/.test(
      'function canonicalBattleId(idRaw){ return 1;\n  }',
    ),
  );
});

test('Ф44A arguments не осталось в затронутых файлах, параметры названы', () => {
  for (const f of [
    'main.js',
    'quests.js',
    'renderer/confetti.js',
    'renderer/game-features-core.js',
    'renderer/game-features.js',
    'renderer/index.html',
    'renderer/toast.html',
  ]) {
    assert.ok(!/\barguments\b/.test(read(f)), f);
  }
  const main = read('main.js');
  assert.ok(main.includes('function getState(opts) {'));
  assert.ok(main.includes('function wgValidToken(acc) {'));
  assert.ok(main.includes('function setWidgetMode(on, optsIn) {'));
  assert.ok(read('renderer/toast.html').includes('function maybeConfetti(d, masteryOnly){'));
});

test('Ф44A ложный useMathMinMax по датам-строкам не тронут', () => {
  const core = read('renderer/section-p6-core2.js'); // канон после распила section-p6
  assert.ok(core.includes('const from = per.startDate < spanStart ? spanStart : per.startDate;'));
  assert.ok(core.includes('const to = per.endDate > todayStr ? todayStr : per.endDate;'));
  assert.ok(!/Math\.max\(per\.startDate/.test(core + read('renderer/section-p6-core.js')));
  assert.ok(Number.isNaN(Math.max('2026-12-18', '2026-12-01'))); // Math.max по строкам — NaN
});
