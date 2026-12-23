'use strict';
/* П23SI234 (QC 21:09): сторож второго запуска видел только наличие
 * обработчика. Каждая ветка поименно: скрытый запуск без показа,
 * выход с отложенным намерением, битая ссылка, откладывание до
 * готовности, выход из виджета, восстановление и фокус, импорт. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function handlerOf(main) {
  const start = main.indexOf("app.on('second-instance'");
  assert.ok(start >= 0, 'обработчик second-instance не найден');
  const end = main.indexOf('// Версия — из package.json', start);
  return main.slice(start, end);
}
function check(h) {
  const branches = [
    ['битая ссылка без показа', 'hasRawLink && links.length === 0'],
    ['выход откладывает намерение', 'if (quitting)'],
    ['выход откладывает показ', 'deferPendingLaunch()'],
    ['скрытый запуск без показа', "argvFlagBeforeDashDash(argv, '--hidden')"],
    ['скрытая ссылка тихо', 'handleDeepLink(link, { silent: true })'],
    ['до готовности откладывание', 'if (!app.isReady())'],
    ['отложенный показ', 'pendingShowOnReady = true'],
    ['выход из виджета', 'if (widgetMode) setWidgetMode(false)'],
    ['пересоздание окна', 'if (!mainWin || mainWin.isDestroyed()) createMainWindow()'],
    ['восстановление свёрнутого', 'if (mainWin.isMinimized()) mainWin.restore()'],
    ['показ окна', 'mainWin.show()'],
    ['фокус окна', 'mainWin.focus()'],
    ['импорт реплея', 'importReplayPathsList(replayPaths)'],
    ['импорт лицензии', 'importLicensePathsSequential(licensePaths)'],
    ['порядок ссылок', '300 + i * 150'],
  ];
  for (const [name, needle] of branches) {
    assert.ok(h.includes(needle), 'ветка второго запуска снята: ' + name);
  }
  assert.ok(h.includes("argvFlagBeforeDashDash(argv, '--hidden')"), 'скрытая ветка снята');
  const hiddenAt = h.indexOf("argvFlagBeforeDashDash(argv, '--hidden')");
  const showAt = h.indexOf('mainWin.show()');
  assert.ok(hiddenAt >= 0 && hiddenAt < showAt, 'скрытая ветка не раньше показа');
}

test('П23SI234: ветки второго запуска поименно', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const h = handlerOf(main);
  check(h);
  assert.throws(() => check(h.replaceAll("argvFlagBeforeDashDash(argv, '--hidden')", 'false')));
  assert.throws(() => check(h.replaceAll('mainWin.restore()', 'mainWin.focus()')));
});
