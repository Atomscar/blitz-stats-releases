// П23PT234 подсказка периода перечисляет все опции поименно (QC 16:39):
// опция 90 дней есть в списке — подсказка обязана называть 90,
// иначе подпись отстаёт от опций. Оба дерева, seeded краснит.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');
function check(html, label) {
  const m = /id="inPeriodTop" data-tip="([^"]+)"/.exec(html);
  assert.ok(m, label + ': подсказка периода не найдена');
  const tip = m[1];
  for (const days of ['7', '30', '60', '90', '365'])
    assert.ok(
      new RegExp('(^|[^0-9])' + days + '([^0-9]|$)').test(tip),
      label + ': подсказка периода не называет ' + days + ' дней: ' + tip,
    );
  return tip;
}
test('П23PT234 подсказка периода называет 7/30/60/90/365 в обоих деревьях', (t) => {
  const exeHtml = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  check(exeHtml, 'exe');
  assert.throws(() => check(exeHtml.replace('7/30/60/90/365', '7/30/60'), 'exe'), /не называет 90/);
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  check(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'), 'web');
});
