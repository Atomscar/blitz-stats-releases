// 2.3.0, факты владельца ПК 13 Dec 2026 15:27 («нету пульсации») и
// 15:29 («не закрылось»): пульсация свечения дельты в виджете и попапе
// после боя + авто-скрытие виджета при закрытии игры.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
// Фронт B 2в: widgetPanelHtml вынесена в renderer/widget-panel230.js.
const index =
  fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8') +
  fs.readFileSync(path.join(root, 'renderer', 'widget-panel230.js'), 'utf8');
const toast = fs.readFileSync(path.join(root, 'renderer', 'toast.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const detect = fs.readFileSync(path.join(root, 'game-detect.js'), 'utf8');
const i18n = fs.readFileSync(path.join(root, 'section-a-i18n230.js'), 'utf8');

test('виджет: пульс плашки и цифр на месте, bg0 его не убивает', () => {
  assert.ok(index.includes('@keyframes wPlatePulseWin'));
  assert.ok(index.includes('@keyframes wPulseWin'));
  // !important box-shadow перекрывает animation: пульс-плашка исключена.
  assert.ok(
    index.includes('body.widget.w-bg0 .w-strip:not(.w-plate-pulse-win):not(.w-plate-pulse-loss)'),
  );
});

test('виджет: дельта-пилюля пульсирует зелёным/красным свечением', () => {
  assert.ok(index.includes('@keyframes wDeltaGlowUp'));
  assert.ok(index.includes('rgba(46,230,107,.8)'));
  assert.ok(index.includes('@keyframes wDeltaGlowDown'));
  assert.ok(
    index.includes(
      '.w-delta-pill.w-pulse-pill.w-delta-up{animation:wDeltaFade 2.6s ease forwards,wDeltaGlowUp 1.3s ease-in-out 2}',
    ),
  );
  // Дельта винрейта — с % (требование владельца, не п.п.).
  assert.ok(index.includes("Math.abs(r).toFixed(2).replace('.', sep) + '%'"));
});

test('попап: две волны пульса и свечение дельта-пилюль', () => {
  assert.ok(toast.includes('pulseWin 2.6s ease-out .25s'));
  assert.ok(toast.includes('@keyframes deltaGlowUp'));
  assert.ok(toast.includes('.delta-pill.up { animation: deltaGlowUp 1.3s ease-in-out 2; }'));
  assert.ok(toast.includes('.delta-pill.down { animation: deltaGlowDown 1.3s ease-in-out 2; }'));
});

test('пульсация не на кнопках, reduced-motion гасит всё', () => {
  for (const src of [index, toast]) {
    assert.ok(!/button[^{]*\{[^}]*animation:[^}]*[Gg]low/.test(src));
    assert.ok(!/\.btn[^{]*\{[^}]*animation:[^}]*[Pp]ulse/.test(src));
  }
  assert.ok(
    index.includes(
      '@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important',
    ),
  );
  assert.ok(toast.includes('*, *::before, *::after { animation: none !important;'));
});

test('закрытие игры: виджет скрывается всегда при включённом авто-скрытии', () => {
  // Раньше: только widgetAutoShown — вручную открытый виджет висел.
  assert.ok(!main.includes('if (widgetAutoShown && store.settings.widgetAutoHide'));
  assert.ok(main.includes('if (widgetMode && store.settings.widgetAutoHide !== false)'));
  assert.ok(main.includes('saveWidgetPos(); widgetWin.hide();'));
  assert.ok(main.includes('widgetSettingsWin.hide()'));
  assert.ok(main.includes('refreshTrayMenu()'));
  // Детект закрытия: два пустых поллинга подряд, не один флап.
  assert.ok(detect.includes('if (emptyPolls < 2) return;'));
  assert.ok(detect.includes('onExit'));
});

test('авто-скрытие выключено: честная подсказка трей/клавиша, трей и хоткей живы', () => {
  // Текст подсказки живёт в i18n-словаре, подпись трея называет и
  // открытие главного окна.
  assert.ok(
    i18n.includes('Виджет остался на экране (авто-скрытие выключено в настройках виджета)'),
  );
  assert.ok(
    i18n.includes('меню трея «Скрыть виджет и открыть главное окно» или горячая клавиша виджета'),
  );
  assert.ok(index.includes('Скрывать виджет при выходе из игры (даже если открыт вручную)'));
  // Трей: пункт скрыть/показать виджет; горячая клавиша: toggle.
  assert.ok(main.includes("widgetMode ? 'tray.hideWidget' : 'tray.widget'"));
  assert.ok(
    main.includes('toggleWidget: () => { if (!isCapturingHotkey) setWidgetMode(!widgetMode); }'),
  ); // захват клавиши не тогглит
  assert.ok(main.includes("ipcMain.handle('hide-widget'"));
});
