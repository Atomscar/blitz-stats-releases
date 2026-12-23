'use strict';
/* П23CS234 (QC 17:39): цветовые шкалы пяти метрик exe и web равны, но
 * равенство копий не закреплено. Сторож извлекает пороги и цвета
 * каждой шкалы из обоих index.html и требует равенство поименно.
 * Web рядом нет (CI) — честный пропуск. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const FUNCS = [
  ['winrate', 'winrateColor', 'winrateColor'],
  ['damage', 'damageColor', 'dmgColor'],
  ['battles', 'battlesColor', 'battlesColor'],
  ['accuracy', 'accColor', 'accColor'],
  ['survival', 'survColor', 'survColor'],
];

function scaleOf(html, fn) {
  const i = html.indexOf('function ' + fn + '(');
  assert.ok(i >= 0, 'функция шкалы не найдена: ' + fn);
  const seg = html.slice(i, html.indexOf('\nfunction ', i + 10));
  const thresholds = [...seg.matchAll(/>=\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  const colors = [...seg.matchAll(/scaleInk\('([^']+)'\)/g)].map((m) => m[1]);
  const tuples = [...seg.matchAll(/\[(\d+(?:\s*,\s*\d+){3})\]/g)].map((m) =>
    m[1].split(',').map((x) => Number(x.trim())),
  );
  return { thresholds, colors, tuples };
}

function webIndex() {
  const candidates = [
    path.join(ROOT, '..', '..', 'blitz-stats-web', 'index.html'),
    path.join(ROOT, '..', '..', '..', 'blitz-stats-web', 'index.html'),
  ];
  return candidates.find((f) => fs.existsSync(f)) || null;
}

test('П23CS234: шкалы пяти метрик exe и web равны поименно', (t) => {
  const exe = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  assert.ok(!exe.includes('Damage: 2500+ purple'), 'устаревший комментарий шкалы на месте');
  const wf = webIndex();
  if (!wf)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const web = fs.readFileSync(wf, 'utf8');
  for (const [name, exeFn, webFn] of FUNCS) {
    const a = scaleOf(exe, exeFn);
    const b = scaleOf(web, webFn);
    const flat = (x) => [...new Set([...x.thresholds, ...x.tuples.flat()])].sort((p, q) => q - p);
    assert.deepEqual(flat(a), flat(b), name + ': пороги шкал разошлись');
    assert.deepEqual(
      [...new Set(a.colors)].sort(),
      [...new Set(b.colors)].sort(),
      name + ': цвета шкал разошлись',
    );
    for (const tuple of a.tuples)
      assert.ok(
        b.tuples.some((x) => x.join() === tuple.join()) ||
          tuple.every((v) => b.thresholds.includes(v)),
        name + ': кортеж порогов exe без пары в web: ' + tuple,
      );
  }
  // Seeded: сдвинутый порог краснит.
  const seeded = scaleOf(
    exe.replace(
      "widgetColorThresholds('winrate', [70, 60, 50, 40])",
      "widgetColorThresholds('winrate', [71, 60, 50, 40])",
    ),
    'winrateColor',
  );
  const flat = (x) => [...new Set([...x.thresholds, ...x.tuples.flat()])].sort((p, q) => q - p);
  assert.notDeepEqual(flat(seeded), flat(scaleOf(web, 'winrateColor')));
});
