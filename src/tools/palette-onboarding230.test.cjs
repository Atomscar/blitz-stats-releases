// palette-onboarding230.test.cjs — №55 палитры читаемость + №54
// онбординг id/пример: все 6 палитр и пороговые чернила цифр дают
// контраст >= 4,5:1 к фону своей палитры (светлая — тёмные варианты
// scaleInk, пороги/оттенки шкалы не меняются); кнопки онбординга
// виджета имеют id; превью с чужими цифрами помечено «пример».
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../renderer/coach229.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');

test('№55: все палитры validatePalette ok, все пары >= 4,5:1', () => {
  assert.deepEqual(Object.keys(C.PALETTES).sort(), [
    'emerald',
    'ice',
    'light',
    'military',
    'neon',
    'premium',
  ]);
  for (const [k, p] of Object.entries(C.PALETTES)) {
    const v = C.validatePalette(p);
    assert.equal(v.ok, true, k + ': ' + v.reason);
    for (const [pair, ratio] of Object.entries(v.contrasts))
      assert.ok(ratio >= 4.5, `${k}.${pair} ${ratio}:1 < 4,5:1`);
  }
});

test('№55: пороговые чернила читаемы на каждой палитре (светлая через scaleInk)', () => {
  const inks = ['#b07dff', '#5aa2ff', '#3fce62', '#e8edf3', '#ff6b6b'];
  const lightInks = ['#7c3aed', '#1d4ed8', '#166534', '#1a2430', '#b91c1c'];
  for (const [k, p] of Object.entries(C.PALETTES)) {
    const use = k === 'light' ? lightInks : inks;
    for (const ink of use) assert.ok(C.contrastRatio(ink, p.bg) >= 4.5, `${k} ${ink} на ${p.bg}`);
  }
  // scaleInk в рендерере: светлая палитра виджета и светлая схема
  // получают именно тёмные варианты, тёмная тема не тронута.
  assert.ok(html.includes("document.body.dataset.wpalette==='light'"));
  for (const ink of lightInks) assert.ok(html.includes(ink), ink + ' в scaleInk');
});

test('№54: кнопки онбординга с id, превью-пример помечено', () => {
  // Ф31: id кнопок генерируются из obPref + шаблон id="${bid}"; wObSkip — литерал.
  for (const id of ['wObMain', 'wObSession', 'wObMini', 'wObSkip'])
    assert.ok(html.includes(id), id);
  assert.ok(
    html.includes('id="$' + '{bid}" data-obview="$' + '{id}"'),
    'шаблон кнопки онбординга с id',
  );
  assert.ok(html.includes('data-obview="skip"'), 'обработчик по data-obview сохранён');
  assert.ok(html.includes('пример цифр'), 'превью настроек помечено «пример цифр»');
  assert.ok(html.includes('демо-цифры'), 'PNG-превью fallback помечен демо-цифрами');
});
