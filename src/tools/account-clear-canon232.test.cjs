// П22ISO232: канон явной очистки аккаунта. Живой вид техники, карты по
// аккаунтам (полы карьеры, квесты) и живые карты турниров/сырого сезона
// не переживают явную очистку, выход и смену ключа; обычная смена
// аккаунта историю прежнего сохраняет. Свежий store, дефолты.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const core = require(path.join(SRC, 'career-floor-core.js'));
const floor = require(path.join(SRC, 'career-floor.js'));

const seg = (from, to) => {
  const a = main.indexOf(from);
  const b = main.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return main.slice(a, b);
};
const NEED = [
  'vehiclesView = null',
  'vehiclesError = null',
  'lastVehiclesFetch = 0',
  "setStoreField('careerFloorByAccount', {})",
  'store.settings.questsByAccount = {}',
  'store.settings.questsUnlocked = {}',
  'CareerFloor.clearLoadedCareerMaps232()',
];
const checkSeg = (s, need) => need.every((x) => s.includes(x));

test('П22ISO232 явная очистка/выход/смена ключа гасят вид, карты и живые карты', () => {
  const clear = seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'");
  const logout = seg('async function wgLogout()', 'function wgAuthState()');
  const key = seg('keyChanged = true;', 'if (typeof s.gpuSafeMode');
  for (const [name, s] of [
    ['clear', clear],
    ['logout', logout],
    ['key', key],
  ]) {
    assert.ok(checkSeg(s, NEED), name + ': нет полного канона очистки');
    // seeded: удаление любого пункта канона краснит проверку поименно
    for (const x of NEED)
      assert.strictEqual(checkSeg(s.replace(x, ''), NEED), false, name + ' seeded ' + x);
  }
});

test('П22ISO232 импорт гасит живые карты, обычная смена аккаунта историю сохраняет', () => {
  const imp = seg('П27EW-VO11', 'resetWatchlistView()');
  assert.ok(imp.includes('CareerFloor.clearLoadedCareerMaps232()'));
  assert.ok(imp.includes('vehiclesView = null'));
  const sel = seg('async function selectAccount', 'async function fetchAchSections');
  assert.ok(sel.includes('vehiclesView = null'));
  assert.ok(!sel.includes('clearLoadedCareerMaps232'), 'смена аккаунта живые карты не стирает');
  assert.ok(!sel.includes("setStoreField('careerFloorByAccount', {})"));
  assert.ok(!sel.includes('store.settings.questsByAccount = {}'));
});

test('П22ISO232 живые карты: очистка даёт пустой ответ тому же аккаунту', () => {
  core.noteLoadedTournaments(424242, 'eu', 2969);
  core.noteRawRatedSeason(424242, 'eu', 6893, 4000);
  assert.strictEqual(core.loadedTournaments(424242, 'eu'), 2969);
  assert.deepStrictEqual(core.rawRatedSeason(424242, 'eu'), { battles: 6893, wins: 4000 });
  floor.clearLoadedCareerMaps232();
  assert.strictEqual(core.loadedTournaments(424242, 'eu'), null);
  assert.strictEqual(core.rawRatedSeason(424242, 'eu'), null);
});

test('П22ISO232 канон слияния/пригодности копии: карта полов в списках exe и web', (t) => {
  const bound = main
    .split('\n')
    .filter((l) => l.includes('ACCOUNT_BOUND_SECTIONS =') || l.includes('const boundZDH ='));
  assert.strictEqual(bound.length, 2);
  for (const l of bound) {
    assert.ok(
      l.includes("'snapshotsByAccount', 'careerFloorByAccount', 'careerFloor'"),
      'exe канон без карты полов',
    );
    assert.strictEqual(
      l.replace("'careerFloorByAccount', ", '').includes('careerFloorByAccount'),
      false,
      'seeded',
    );
  }
  if (!fs.existsSync(path.join(WEB, 'blitz-store-backup.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const webBackup = fs.readFileSync(path.join(WEB, 'blitz-store-backup.js'), 'utf8');
  assert.ok(
    webBackup.includes("'snapshotsByAccount', 'careerFloorByAccount', 'careerFloor'"),
    'web канон без карты полов',
  );
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const reset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  for (const x of [
    'store.snapshotsByAccount = {}',
    'store.careerFloorByAccount = {}',
    'store.settings.questsByAccount = {}',
    'store.settings.questsUnlocked = {}',
  ]) {
    assert.ok(reset.includes(x), 'web reset без ' + x);
    assert.strictEqual(reset.replace(x, '').includes(x), false, 'seeded web ' + x);
  }
  const scoped = web.slice(
    web.indexOf('function clearAccountScopedWeb'),
    web.indexOf('function quarantineUnmarkedScopedWeb'),
  );
  assert.ok(!scoped.includes('questsByAccount'), 'web смена аккаунта карту квестов сохраняет');
});
