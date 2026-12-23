'use strict';
/* QC 23 Dec 2026 10:04 CET: цели, цели дня, список наблюдения и
 * плейлист сбрасывались при смене аккаунта, но в архив аккаунта
 * не писались — возврат первого аккаунта молча терял настроенное.
 * Ремонт: пользовательские разделы архивируются и восстанавливаются
 * по паре «идентификатор и регион», как снимки; полный проход
 * канона — каждый раздел классифицирован поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const USER = ['goals', 'dailyGoals', 'watchlist', 'playlist', 'customPeriod'];

const sections = (tag) => ({
  goals: [{ id: 'g-' + tag, title: 'Цель ' + tag }],
  dailyGoals: { targetBattles: tag === 'a' ? 20 : 7, targetWinrate: 55 },
  watchlist: [{ account_id: tag === 'a' ? 9001 : 9002, region: 'eu', nickname: 'W' + tag }],
  playlist: { choice: 'p-' + tag, items: [tag] },
  customPeriod: { from: '2026-12-01', to: tag === 'a' ? '2026-12-10' : '2026-12-11' },
});
const empty = {
  goals: [],
  dailyGoals: { targetBattles: 0, targetWinrate: 0 },
  watchlist: [],
  playlist: null,
  customPeriod: null,
};
const pick = (s) => Object.fromEntries(USER.map((f) => [f, s[f]]));

function roundtrip(ps, pm, label) {
  const store = {
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    snapshots: [],
    snapshotsByAccount: {},
    ...sections('a'),
  };
  // Смена 111/eu -> 222/eu: прежнее в архив, у второго пусто.
  assert.equal(ps.archiveAccount(store, 111, 'eu'), true, label + ': архив первого');
  pm.resetAccountScoped(store, 222, 'eu');
  ps.restoreAccount(store, 222, 'eu');
  assert.deepEqual(pick(store), empty, label + ': второй получил чужие разделы');
  Object.assign(store, sections('b'));
  store.account = { account_id: 222, region: 'eu' };
  // Возврат 222 -> 111: свои разделы первого вернулись целиком.
  assert.equal(ps.archiveAccount(store, 222, 'eu'), true, label + ': архив второго');
  pm.resetAccountScoped(store, 111, 'eu');
  ps.restoreAccount(store, 111, 'eu');
  assert.deepEqual(pick(store), sections('a'), label + ': разделы первого не вернулись');
  // Тот же идентификатор, другой регион — чужая пара, пусто;
  // архив na европейскую запись не затирает.
  assert.equal(ps.archiveAccount(store, 111, 'eu'), true, label + ': повторный архив eu');
  pm.resetAccountScoped(store, 111, 'na');
  ps.restoreAccount(store, 111, 'na');
  assert.deepEqual(pick(store), empty, label + ': регион na получил разделы eu');
  assert.equal(ps.archiveAccount(store, 111, 'na'), true, label + ': архив na');
  pm.resetAccountScoped(store, 111, 'eu');
  ps.restoreAccount(store, 111, 'eu');
  assert.deepEqual(pick(store), sections('a'), label + ': eu затёрт архивом na');
  // Неподтверждённый текущий владелец архив не перезаписывает.
  const foreign = {
    account: { account_id: 333, region: 'eu' },
    accountScopedOwnerId: 333,
    accountScopedOwnerRegion: 'eu',
    snapshots: [],
    snapshotsByAccount: store.snapshotsByAccount,
    userSectionsByAccount: store.userSectionsByAccount, // П23USL232 разделы в отдельной карте
    ...sections('b'),
  };
  ps.archiveAccount(foreign, 111, 'eu');
  const back = {
    snapshots: [],
    snapshotsByAccount: store.snapshotsByAccount,
    userSectionsByAccount: store.userSectionsByAccount, // П23USL232
  };
  ps.restoreAccount(back, 111, 'eu');
  assert.deepEqual(pick(back), sections('a'), label + ': чужие разделы перезаписали архив');
  // Старый архив без пользовательских разделов честно пуст.
  const legacy = {
    snapshots: [],
    snapshotsByAccount: { '444:eu': { region: 'eu', snapshots: [] } },
    ...empty,
  };
  ps.restoreAccount(legacy, 444, 'eu');
  assert.deepEqual(pick(legacy), empty, label + ': старый архив выдумал разделы');
}

test('QC 10:04: пользовательские разделы переживают смену аккаунта туда-обратно', () => {
  roundtrip(
    require(path.join(SRC, 'ps228.js')),
    require(path.join(SRC, 'pm228.js')),
    'настольное дерево',
  );
  const mirror = test.mirrorRoot(ROOT);
  if (mirror && fs.existsSync(path.join(mirror, 'src', 'ps228.js')))
    roundtrip(
      require(path.join(mirror, 'src', 'ps228.js')),
      require(path.join(mirror, 'src', 'pm228.js')),
      'зеркало',
    );
});

test('QC 10:04: полный проход канона и путей смены поименно', () => {
  const pm = require(path.join(SRC, 'pm228.js'));
  const canon = Object.keys(pm.ACCOUNT_SCOPED_FIELDS);
  for (const f of USER) assert.ok(canon.includes(f), 'канон без ' + f);
  // 2.3.4: канон разделов вынесен при распиле в ps228-history232.js —
  // полный проход читает оба файла поименно, набор тот же.
  const psSrc =
    fs.readFileSync(path.join(SRC, 'ps228.js'), 'utf8') +
    fs.readFileSync(path.join(SRC, 'ps228-history232.js'), 'utf8');
  assert.match(psSrc, /П23US232/, 'нет канона пользовательских разделов в архиве');
  for (const f of USER) assert.ok(psSrc.includes("'" + f + "'"), 'архив без ' + f);
  // Явная очистка вотчлиста после восстановления в путях выбора
  // стёрла бы восстановленный свой список: остаются только
  // выход/явная очистка (одна строка), не пути смены.
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const clears = main.match(/setStoreField\('watchlist', \[\]\); resetWatchlistView\(\)/g) || [];
  assert.equal(clears.length, 1, 'вотчлист чистят после restore в путях смены: ' + clears.length);
  // Сайт: тот же набор и оба пути смены (выбор и keyless).
  const webPath = path.join(ROOT, '..', 'blitz-stats-web', 'web-blitz.js');
  if (fs.existsSync(webPath)) {
    const web = fs.readFileSync(webPath, 'utf8');
    assert.match(web, /П23US232/, 'сайт без канона пользовательских разделов');
    for (const f of USER) assert.ok(web.includes("'" + f + "'"), 'сайт без ' + f);
    assert.ok(
      (web.match(/archiveUserSectionsWeb\(/g) || []).length >= 3,
      'сайт: архив не на обоих путях',
    );
    assert.ok(
      (web.match(/restoreUserSectionsWeb\(/g) || []).length >= 3,
      'сайт: восстановление не на обоих путях',
    );
  }
});

test('QC 10:04: seeded — архив без разделов возврат не восстанавливает', () => {
  const ps = require(path.join(SRC, 'ps228.js'));
  const pm = require(path.join(SRC, 'pm228.js'));
  // Прежняя запись архива: только снимки, разделов нет.
  const store = {
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    snapshots: [],
    snapshotsByAccount: { '111:eu': { region: 'eu', snapshots: [] } },
    ...empty,
  };
  pm.resetAccountScoped(store, 222, 'eu');
  ps.restoreAccount(store, 111, 'eu');
  assert.deepEqual(pick(store), empty, 'seeded: без записи разделов возврат пуст');
});
