'use strict';
/* Подпись качества прогноза следующего боя (P3 контроля качества
 * 23 Dec 2026 01:29 CET): когда обучающая часть ленты не даёт
 * вневыборочной оценки (первые бои — одни поражения), карточка
 * тренера всё равно печатала «Brier посчитан out-of-sample …
 * ниже базового — прогноз лучше среднего» при прочерках вместо
 * обеих оценок. Ремонт: подпись качества и сравнение с базовым
 * только при посчитанной вневыборочной оценке; без неё подпись
 * прямо говорит, что качество вне обучающей ленты не проверялось,
 * а карточка сегмент Brier не печатает. Сайт этого прогноза не
 * несёт, класс — только приложение, оба дерева. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const C = require('../renderer/coach229.js');
const R = (win) => ({ win, damage: 1000 });

function checkNote(fit, label) {
  assert.equal(fit.ok, true, label + ': прогноз не построился');
  if (fit.oos) {
    assert.ok(fit.brier != null, label + ': oos заявлен, а Brier пуст');
    assert.ok(fit.brierBase != null, label + ': oos заявлен, а базовый пуст');
    assert.ok(
      fit.note.includes('Brier посчитан out-of-sample'),
      label + ': посчитанная оценка не названа в подписи',
    );
    assert.ok(
      fit.note.includes('ниже базового'),
      label + ': сравнение с базовым потеряно при посчитанной оценке',
    );
    return;
  }
  assert.equal(fit.brier, null, label + ': без oos Brier не пуст');
  assert.equal(fit.brierBase, null, label + ': без oos базовый не пуст');
  assert.ok(
    fit.note.includes('качество прогноза вне обучающей ленты не проверялось'),
    label + ': подпись не говорит прямо, что качество не проверялось: ' + fit.note,
  );
  for (const lie of [
    'Brier посчитан',
    'ниже базового',
    'прогноз лучше среднего',
    'против базового',
  ]) {
    assert.ok(
      !fit.note.includes(lie),
      label + ': подпись обещает посчитанную проверку («' + lie + '»), которой нет',
    );
  }
}

function checkCard(html, label) {
  const line = html.split(/\r?\n/).find((l) => l.includes('const forecast=fit.ok?'));
  assert.ok(line, label + ': карточка прогноза в index.html не найдена');
  const brierAt = line.indexOf('Brier out-of-sample');
  assert.ok(brierAt >= 0, label + ': сегмент Brier карточки не найден');
  const gateAt = Math.max(line.indexOf('fit.oos?'), line.indexOf('fit.brier!=null?'));
  assert.ok(
    gateAt >= 0 && gateAt < brierAt,
    label + ': сегмент Brier карточки печатается без условия посчитанной оценки',
  );
}

test('прогноз: без вневыборочной оценки подпись честная, с оценкой — числа и сравнение', () => {
  // Производственный путь ленты: 80 поражений, затем 20 побед.
  const feed = [
    ...Array.from({ length: 80 }, () => R(false)),
    ...Array.from({ length: 20 }, () => R(true)),
  ];
  const fit = C.fitPlatt(C.walkForwardPairs(feed));
  assert.equal(fit.oos, false, 'лента 80/20: вневыборочная оценка неожиданно посчиталась');
  assert.ok(fit.predictPct(C.currentScore(feed)) != null, 'лента 80/20: прогноз потерян');
  checkNote(fit, 'лента 80 поражений и 20 побед');
  const feed2 = [
    ...Array.from({ length: 90 }, () => R(false)),
    ...Array.from({ length: 30 }, () => R(true)),
  ];
  const fit2 = C.fitPlatt(C.walkForwardPairs(feed2));
  assert.equal(fit2.oos, false, 'лента 90/30: вневыборочная оценка неожиданно посчиталась');
  checkNote(fit2, 'лента 90 поражений и 30 побед');
  // Обычная лента: оценка считается числами, подпись и сравнение на месте.
  const normal = Array.from({ length: 120 }, (_, i) => R(i % 2 === 0));
  const fitNormal = C.fitPlatt(C.walkForwardPairs(normal));
  assert.equal(fitNormal.oos, true, 'обычная лента: вневыборочная оценка не посчиталась');
  checkNote(fitNormal, 'обычная лента');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  checkCard(html, 'карточка тренера');
});

test('seeded: ложная подпись и безусловный сегмент Brier краснеют поименно', () => {
  assert.throws(
    () =>
      checkNote(
        {
          ok: true,
          oos: false,
          brier: null,
          brierBase: null,
          note: 'Brier посчитан out-of-sample: ниже базового — прогноз лучше среднего.',
        },
        'seeded',
      ),
    /подпись не говорит прямо|обещает посчитанную проверку/,
    'seeded ложная подпись не покраснела поименно',
  );
  assert.throws(
    () =>
      checkCard("  const forecast=fit.ok?'Brier out-of-sample — против базового —.':'';", 'seeded'),
    /без условия посчитанной оценки/,
    'seeded безусловный сегмент Brier не покраснел поименно',
  );
});
