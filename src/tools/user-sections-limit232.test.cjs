'use strict';
/* QC 23 Dec 2026 10:51 CET: пользовательские разделы лежали внутри
 * записи архива снимков, а архив ограничен пятью аккаунтами —
 * шестой аккаунт молча вытеснял цели и список наблюдения первого.
 * Ремонт: лёгкие разделы хранятся поименно вне предела снимков
 * (userSectionsByAccount по паре «идентификатор и регион»), предел
 * снимков в пять аккаунтов не ослаблен, явная очистка гасит всё.
 * Полный проход остальных коллекций с общим пределом поименно:
 * careerFloorByAccount и settings.questsByAccount — лёгкие карты
 * по аккаунтам, счётный предел в десять их молча вытеснял, снят
 * (байтовые капы секций остаются и предупреждают поименно). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const USER = ['goals', 'dailyGoals', 'watchlist', 'playlist', 'customPeriod'];
const sections = (n) => ({
  goals: [{ id: 'g-' + n, title: 'Цель ' + n }],
  dailyGoals: { targetBattles: 10 + n, targetWinrate: 55 },
  watchlist: [{ account_id: 9000 + n, region: 'eu', nickname: 'W' + n }],
  playlist: { choice: 'p-' + n, items: [String(n)] },
  customPeriod: { from: '2026-12-01', to: '2026-12-' + String(10 + n) },
});
const empty = {
  goals: [],
  dailyGoals: { targetBattles: 0, targetWinrate: 0 },
  watchlist: [],
  playlist: null,
  customPeriod: null,
};
const pick = (s) => Object.fromEntries(USER.map((f) => [f, s[f]]));

function sixAccounts(ps, pm, label) {
  const store = { snapshots: [], snapshotsByAccount: {} };
  for (let n = 1; n <= 6; n++) {
    Object.assign(store, sections(n));
    store.account = { account_id: 100 + n, region: 'eu' };
    store.accountScopedOwnerId = 100 + n;
    store.accountScopedOwnerRegion = 'eu';
    assert.equal(ps.archiveAccount(store, 100 + n, 'eu'), true, label + ': архив ' + n);
    // archivedAt у всех один миллисекундный тик — порядок вытеснения
    // задаём поименно, как в пробе QC (старейший уходит первым).
    if (store.snapshotsByAccount[100 + n + ':eu'])
      store.snapshotsByAccount[100 + n + ':eu'].archivedAt = n;
  }
  assert.ok(
    Object.keys(store.snapshotsByAccount).length <= 5,
    label + ': предел снимков в пять аккаунтов ослаблен',
  );
  assert.equal(
    store.snapshotsByAccount['101:eu'],
    undefined,
    label + ': снимки первого должны вытесниться пределом',
  );
  // Разделы всех шести живы вне предела снимков поименно.
  for (let n = 1; n <= 6; n++) {
    pm.resetAccountScoped(store, 100 + n, 'eu');
    assert.equal(ps.restoreAccount(store, 100 + n, 'eu'), true, label + ': возврат ' + n);
    assert.deepEqual(pick(store), sections(n), label + ': разделы аккаунта ' + n + ' потеряны');
  }
  // Тот же идентификатор другого региона чужие разделы не получает
  // и европейскую запись не затирает.
  pm.resetAccountScoped(store, 101, 'na');
  ps.restoreAccount(store, 101, 'na');
  assert.deepEqual(pick(store), empty, label + ': na получил разделы eu');
  assert.equal(ps.archiveAccount(store, 101, 'na'), true, label + ': архив na');
  pm.resetAccountScoped(store, 101, 'eu');
  ps.restoreAccount(store, 101, 'eu');
  assert.deepEqual(pick(store), sections(1), label + ': eu затёрт архивом na');
  return store;
}

test('QC 10:51: шесть аккаунтов — разделы вне предела снимков, снимки по-прежнему пять', () => {
  sixAccounts(
    require(path.join(SRC, 'ps228.js')),
    require(path.join(SRC, 'pm228.js')),
    'настольное дерево',
  );
  const mirror = test.mirrorRoot(ROOT);
  if (mirror && fs.existsSync(path.join(mirror, 'src', 'ps228.js')))
    sixAccounts(
      require(path.join(mirror, 'src', 'ps228.js')),
      require(path.join(mirror, 'src', 'pm228.js')),
      'зеркало',
    );
});

test('QC 10:51: старый архив с разделами внутри снимков спасается до вытеснения', () => {
  const ps = require(path.join(SRC, 'ps228.js'));
  const pm = require(path.join(SRC, 'pm228.js'));
  const store = { snapshots: [], snapshotsByAccount: {} };
  for (let n = 1; n <= 6; n++)
    store.snapshotsByAccount[100 + n + ':eu'] = {
      region: 'eu',
      snapshots: [],
      userSections: sections(n),
      archivedAt: n,
    };
  Object.assign(store, sections(6));
  store.account = { account_id: 106, region: 'eu' };
  store.accountScopedOwnerId = 106;
  store.accountScopedOwnerRegion = 'eu';
  assert.equal(ps.archiveAccount(store, 106, 'eu'), true, 'архив шестого поверх старого');
  assert.equal(store.snapshotsByAccount['101:eu'], undefined, 'снимки первого вытеснены');
  pm.resetAccountScoped(store, 101, 'eu');
  assert.equal(ps.restoreAccount(store, 101, 'eu'), true, 'возврат первого');
  assert.deepEqual(pick(store), sections(1), 'разделы старого архива не спасены');
});

test('QC 10:51: seeded — без отдельной карты разделов возврат первого пуст поименно', () => {
  const ps = require(path.join(SRC, 'ps228.js'));
  const pm = require(path.join(SRC, 'pm228.js'));
  const store = sixAccounts(ps, pm, 'seeded-база');
  // Подсаженная прежняя форма: отдельная карта убрана, снимки
  // первого уже вытеснены — разделы вернуть неоткуда.
  delete store.userSectionsByAccount;
  pm.resetAccountScoped(store, 999, 'eu');
  ps.restoreAccount(store, 101, 'eu');
  assert.deepEqual(pick(store), empty, 'seeded: без карты разделов возврат пуст');
});

test('QC 10:51: канон загрузки — разделы спасаются, лёгкие карты без счётного предела', () => {
  const { migrateStore } = require(path.join(SRC, 'main-store230.js'));
  const store = {
    settings: { questsByAccount: {} },
    account: { account_id: 106, region: 'eu' },
    snapshotsByAccount: {},
    careerFloorByAccount: {},
  };
  for (let n = 1; n <= 6; n++)
    store.snapshotsByAccount[100 + n + ':eu'] = {
      region: 'eu',
      snapshots: [],
      userSections: sections(n),
      archivedAt: n,
    };
  for (let n = 1; n <= 11; n++) {
    store.careerFloorByAccount[200 + n + ':eu'] = { accountId: 200 + n, region: 'eu', battles: n };
    store.settings.questsByAccount[200 + n + ':eu'] = { unlocked: { q1: true }, observed: n };
  }
  const out = migrateStore(store);
  assert.ok(Object.keys(out.snapshotsByAccount).length <= 5, 'предел снимков ослаблен каноном');
  for (let n = 1; n <= 6; n++)
    assert.deepEqual(
      out.userSectionsByAccount?.[100 + n + ':eu']?.userSections,
      sections(n),
      'канон потерял разделы аккаунта ' + n,
    );
  assert.equal(Object.keys(out.careerFloorByAccount).length, 11, 'полы карьеры вытеснены счётом');
  assert.equal(
    Object.keys(out.settings.questsByAccount).length,
    11,
    'квесты аккаунтов вытеснены счётом',
  );
});

test('QC 10:51: явная очистка и выход гасят карту разделов поименно, сайт в паритете', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const seg = (from, to) => {
    const a = main.indexOf(from);
    const b = main.indexOf(to, a + 1);
    assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
    return main.slice(a, b);
  };
  const needle = "setStoreField('userSectionsByAccount', {})";
  for (const [name, s] of [
    ['clear', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['logout', seg('async function wgLogout()', 'function wgAuthState()')],
  ]) {
    assert.ok(s.includes(needle), name + ': карта разделов не гасится');
    assert.equal(s.replace(needle, '').includes(needle), false, name + ' seeded');
  }
  // Чистка хранилища главного процесса спасает разделы до вытеснения.
  const prune = seg('function pruneStoreForSize()', 'const deltaCompact');
  assert.ok(
    prune.includes('rescueUserSections232'),
    'prune вытесняет снимки без спасения разделов',
  );
  const webPath = path.join(ROOT, '..', 'blitz-stats-web', 'web-blitz.js');
  if (fs.existsSync(webPath)) {
    const web = fs.readFileSync(webPath, 'utf8');
    assert.ok(web.includes('store.userSectionsByAccount'), 'сайт без отдельной карты разделов');
    const reset = web.slice(
      web.indexOf('function resetAccountState()'),
      web.indexOf('// ---------- Публичный интерфейс'),
    );
    assert.ok(reset.includes('store.userSectionsByAccount = {}'), 'сайт: очистка не гасит разделы');
    assert.equal(
      reset.replace('store.userSectionsByAccount = {}', '').includes('userSectionsByAccount'),
      false,
      'сайт seeded очистка',
    );
    assert.ok(
      !/canonBucketsZKN\(out\.snapshotsByAccount, 5, false\)/.test(web) ||
        web.includes('rescueUserSectionsWeb232'),
      'сайт: канон вытесняет снимки без спасения разделов',
    );
  }
});
