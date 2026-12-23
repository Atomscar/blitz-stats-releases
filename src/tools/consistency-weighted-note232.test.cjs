// consistency-weighted-note232.test.cjs — П23CW232: среднее и σ стабильности
// взвешены по боям дня, подпись и пояснение в доступном состоянии обязаны
// называть взвешивание и пороги вердикта 8/15; модуль внешнего раздела ≤600.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function noteProblems(note) {
  const problems = [];
  if (!/взвешен/i.test(note || '')) problems.push('пояснение не называет взвешивание по боям');
  if (!/средн/i.test(note || '')) problems.push('пояснение не называет взвешенное среднее');
  if (!/σ\s*≤\s*8/.test(note || '')) problems.push('порог вердикта σ ≤ 8 не назван');
  if (!/σ\s*≤\s*15/.test(note || '')) problems.push('порог вердикта σ ≤ 15 не назван');
  return problems;
}
function uiProblems(html) {
  const problems = [];
  const line =
    String(html)
      .split('\n')
      .find((l) => l.includes('Стабильность (винрейт по дням')) || '';
  if (!line) return ['строка стабильности в интерфейсе не найдена'];
  if (!/взвешенно по боям/.test(line)) problems.push('подпись не называет взвешивание по боям');
  const avail = line.split('consistency.available')[1] || '';
  if (!avail.includes('consistency.note'))
    problems.push('пояснение метода не показывается в доступном состоянии');
  return problems;
}
const lineCount = (text) => String(text).split('\n').length - (String(text).endsWith('\n') ? 1 : 0);

test('П23CW232 проба пяти дней: взвешенная σ 16.37 и метод раскрыт', () => {
  const core5 = require(path.join(ROOT, 'renderer/p1-features-core5.js'));
  const daily = [
    { date: '2026-12-01', battles: 100, wins: 50 },
    { date: '2026-12-02', battles: 3, wins: 3 },
    { date: '2026-12-03', battles: 3, wins: 0 },
    { date: '2026-12-04', battles: 3, wins: 3 },
    { date: '2026-12-05', battles: 3, wins: 0 },
  ];
  const r = core5.consistency(daily);
  assert.equal(r.available, true);
  assert.equal(r.meanWinrate, 50);
  assert.equal(r.stdDev, 16.37); // взвешенно по боям, не 44.72 по дневным %
  assert.deepEqual(noteProblems(r.note), [], r.note);
});

test('П23CW232 интерфейс показывает взвешивание и пояснение метода', () => {
  assert.deepEqual(uiProblems(read('renderer/index.html')), []);
});

test('П23CW232 модуль внешнего раздела в лимите 600 строк', () => {
  const n = lineCount(read('external-p1-230.js'));
  assert.ok(n <= 600, 'external-p1-230.js: ' + n + ' строк при лимите 600');
});

test('П23CW232 seeded: снятие метода, пояснения и рост модуля краснеют поименно', () => {
  assert.ok(noteProblems('Стабильность — стандартное отклонение дневного винрейта.').length >= 3);
  const html = read('renderer/index.html');
  const seededUi = html.replace('взвешенно по боям', 'по дням');
  assert.ok(uiProblems(seededUi).some((p) => p.includes('подпись')));
  assert.ok(lineCount('x\n'.repeat(601)) > 600);
});
