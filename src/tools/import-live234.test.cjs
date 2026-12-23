// П23LS234 (QC 00:19): импорт пакета и настроек закрывает живые
// поверхности прежнего владельца; владелец празднования — ID+регион.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const CLOSE =
  'hideBattleToast(); pendingCelebrations = []; toastPreliminaryShown = null; closeAllAccountToastsZAK();';
test('П23LS234 импорт: оба пути импорта закрывают тосты, попап и очередь', () => {
  const bundle = main.slice(
    main.indexOf('function importStatsText'),
    main.indexOf("ipcMain.handle('import-stats'"),
  );
  assert.ok(bundle.includes(CLOSE), 'импорт пакета: набор закрытия на месте');
  assert.ok(
    bundle.indexOf(CLOSE) > bundle.indexOf('storePrimarySaveError()'),
    'закрытие только после подтверждённой записи',
  );
  const settings = main.slice(
    main.indexOf("ipcMain.handle('import-settings'"),
    main.indexOf('async function renderSvgImage'),
  );
  assert.ok(settings.includes(CLOSE), 'импорт настроек: набор закрытия на месте');
});
test('П23LS234 празднование: владелец — пара ID и регион, доставка сверяет оба', () => {
  assert.ok(main.includes('accountRegion: store.account?.region'), 'регион пишется в очередь');
  assert.ok(
    main.includes('String(item.accountRegion) !== curRegion234'),
    'доставка сверяет регион поименно',
  );
});
