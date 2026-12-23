'use strict';
/* П23WD234 (QC 20:24): отмена перетаскивания виджета Escape умирала
 * через 20 секунд живого жеста. Сторож: движение продлевает оба
 * сторожевых таймера симметрично поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23WD234: движение жеста продлевает сторож Escape симметрично', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const fn = main.slice(main.indexOf('function armWidgetDragWatchdog230()'));
  const body = fn.slice(0, fn.indexOf('\nfunction disarmWidgetDragEscapeOnly'));
  assert.ok(body.includes('widgetDragEscapeArmed'), 'сторож Escape не продлевается движением');
  assert.ok(body.includes('widgetDragEscapeWatchdog = setTimeout'), 'таймер Escape не освежается');
  assert.ok(body.includes('20000'), 'потолок Escape не 20 секунд от последнего движения');
  const move = main.slice(main.indexOf('DH1026D16-ZAV04 живой жест продлевает'));
  assert.ok(
    move.slice(0, 200).includes('armWidgetDragWatchdog230()') ||
      main.includes('armWidgetDragWatchdog230(); /* DH1026D16-ZAV04 живой жест'),
    'обработчик движения не продлевает сторожа поименно',
  );
});
