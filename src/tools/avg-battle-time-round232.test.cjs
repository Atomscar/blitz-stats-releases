// avg-battle-time-round232.test.cjs — контроль качества 22 Dec 2026
// 12:53 CET: среднее время боя танка округляется до ближайшей
// секунды, как карьера и сессия (239,9 с — 4:00, не 3:59);
// прошедшее время (шкала боя, длительность сессии) по-прежнему
// отбрасывает дробную секунду вниз.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const candidates = [
  path.join(__dirname, '..', 'renderer', 'index.html'),
  path.join(__dirname, '..', 'index.html'),
];
const htmlPath = candidates.find((p) => fs.existsSync(p));
const html = fs.readFileSync(htmlPath, 'utf8');

function extract(src, name) {
  const line = src.split('\n').find((l) => l.startsWith(`function ${name}(`));
  assert.ok(line, `функция ${name} найдена`);
  return line;
}
function load(src) {
  const code = ['fmtTime', 'fmtAvgTime', 'fmtDur'].map((n) => extract(src, n)).join('\n');
  return new Function(`${code}\n; return { fmtTime, fmtAvgTime, fmtDur };`)();
}
const F = load(html);

test('среднее 239,9 с (2399 с / 10 боёв) — 4:00, не 3:59', () => {
  assert.equal(F.fmtAvgTime(2399 / 10), '4:00');
  assert.equal(F.fmtAvgTime(239.9), '4:00');
  assert.equal(F.fmtAvgTime(239.5), '4:00');
  assert.equal(F.fmtAvgTime(239.4), '3:59');
  assert.equal(F.fmtAvgTime(0), '0:00');
  assert.equal(F.fmtAvgTime('239.9'), '4:00');
});

test('мусор и выход за потолок — честный прочерк', () => {
  for (const bad of [null, undefined, true, 'мусор', '1e3', NaN, -1, 86400, 86399.6]) {
    assert.equal(F.fmtAvgTime(bad), '—', String(bad));
  }
});

test('прошедшее время по-прежнему отбрасывает дробную секунду', () => {
  assert.equal(F.fmtTime(239.9), '3:59');
  assert.equal(F.fmtDur(239.9), '0:03:59');
  assert.equal(F.fmtDur(3661.9), '1:01:01');
});

test('все поверхности среднего идут через fmtAvgTime (seeded)', () => {
  const checks = [
    (s) => s.includes("col.kind === 'time') text = fmtAvgTime(val)"),
    (s) => !/fmtTime\((c|ses|src)\.avgBattleTime\)/.test(s),
    (s) => s.includes('return fmtTime(Math.round(v))'),
  ];
  for (const check of checks) assert.equal(check(html), true);
  const seededTable = html.replace(
    "col.kind === 'time') text = fmtAvgTime(val)",
    "col.kind === 'time') text = fmtTime(val)",
  );
  assert.equal(checks[0](seededTable), false, 'seeded: таблица снова отбрасывает секунду');
  const seededFloor = html.replace('fmtTime(Math.round(v))', 'fmtTime(Math.floor(v))');
  assert.equal(checks[2](seededFloor), false, 'seeded: округление вниз ловится');
  assert.equal(load(seededFloor).fmtAvgTime(239.9), '3:59', 'seeded даёт старый дефект');
});
