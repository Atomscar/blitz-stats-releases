// Детектор QC 22 Dec 2026 22:35 CET: справка и карточка WN8 называют
// все ступени шкалы ярлыков, включая нижнюю «до 300 — „Очень плохо"».
// Запуск: node --test tools/wn8-scale-labels232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'index.html')));

// Таблица ярлыков — источник истины, ступени берутся из неё, не из текста.
function scaleSteps() {
  const core = fs.readFileSync(path.join(SRC, 'renderer', 'p1-features-core.js'), 'utf8');
  const block = core.match(/WN8_SCALE = \[([\s\S]*?)\];/);
  assert.ok(block, 'WN8_SCALE не найдена в p1-features-core.js');
  const steps = [...block[1].matchAll(/\[\s*([\d.e]+)\s*,\s*'([^']+)'\s*\]/g)].map((m) => [
    Number(m[1]),
    m[2],
  ]);
  assert.equal(steps.length, 10, 'ступеней шкалы должно быть десять');
  return steps;
}

function fragment(steps, i) {
  const [threshold, label] = steps[i];
  // Нижняя ступень: от порога 0 до следующего порога.
  if (threshold === 0) return 'до ' + steps[i - 1][0] + ' — «' + label + '»';
  return threshold + '+ «' + label + '»';
}

const occurrences = (text, frag) => text.split(frag).length - 1;

function checkSurface(file, minCount) {
  const steps = scaleSteps();
  const text = fs.readFileSync(file, 'utf8');
  for (let i = 0; i < steps.length; i++) {
    const frag = fragment(steps, i);
    assert.ok(
      occurrences(text, frag) >= minCount,
      path.basename(file) + ': ступень «' + frag + '» названа меньше ' + minCount + ' раз',
    );
  }
}

test('232 справка приложения называет все ступени шкалы WN8', () => {
  checkSurface(path.join(SRC, 'renderer', 'section-a4-screens.js'), 1);
});

test('232 карточка приложения (доступное имя и подсказка) называет все ступени', () => {
  checkSurface(path.join(SRC, 'renderer', 'index.html'), 2);
});

test('232 справка и карточка сайта называют все ступени шкалы WN8', (t) => {
  if (!WEB) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  checkSurface(path.join(WEB, 'help.html'), 1);
  checkSurface(path.join(WEB, 'index.html'), 2);
});
