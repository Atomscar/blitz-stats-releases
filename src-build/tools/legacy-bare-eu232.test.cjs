// legacy-bare-eu232.test.cjs — П21LEG: голая legacy-запись карт по
// аккаунтам без региона — исторический eu (QC 21 Dec 2026 22:59).
// Тот же номер в na/asia запись архива снимков и пола карьеры не
// читает, не переименовывает и не удаляет; eu забирает и мигрирует.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ps228 = require('../ps228.js');
const CareerFloor = require('../career-floor.js');
const Pm228 = require('../pm228.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const snap = (date, battles) => ({
  date,
  regularBattles: battles,
  wins: Math.floor(battles / 2),
  damageDealt: battles * 1000,
  accountId: 111,
});

function bareStore() {
  return {
    snapshots: [],
    snapshotsByAccount: {
      111: {
        snapshots: [snap('2026-12-01', 1000)],
        tankSnapshots: { '2026-12-01': { 5: { battles: 10 } } },
        masterySnapshots: {},
        cmpSnapshots: {},
        archivedAt: 1,
      },
    },
  };
}

test('П21LEG: архив снимков — голая запись только eu', () => {
  for (const reg of ['asia', 'na']) {
    const store = bareStore();
    assert.equal(Ps228.restoreAccount(store, 111, reg), false, reg);
    assert.ok(store.snapshotsByAccount['111'], reg + ': голый ключ цел');
    assert.equal(store.snapshotsByAccount['111:' + reg], undefined, reg);
    assert.deepEqual(store.snapshots, [], reg);
  }
  const eu = bareStore();
  assert.equal(Ps228.restoreAccount(eu, 111, 'eu'), true);
  assert.equal(eu.snapshotsByAccount['111'], undefined);
  assert.equal(eu.snapshotsByAccount['111:eu'].region, 'eu');
  assert.equal(eu.snapshots.length, 1);
});

test('П21LEG: архивация чужого региона голую запись не сливает и не удаляет', () => {
  const store = bareStore();
  store.snapshots = [snap('2026-12-02', 50)];
  store.accountScopedOwnerId = 111;
  store.accountScopedOwnerRegion = 'asia';
  assert.equal(Ps228.archiveAccount(store, 111, 'asia'), true);
  assert.ok(store.snapshotsByAccount['111'], 'eu legacy цел');
  assert.equal(store.snapshotsByAccount['111'].snapshots[0].regularBattles, 1000);
  assert.equal(store.snapshotsByAccount['111:asia'].snapshots.length, 1);
  assert.equal(store.snapshotsByAccount['111:asia'].snapshots[0].regularBattles, 50);
  // eu архивация забирает legacy и мигрирует ключ в пару.
  const eu = bareStore();
  eu.snapshots = [snap('2026-12-02', 1100)];
  eu.accountScopedOwnerId = 111;
  eu.accountScopedOwnerRegion = 'eu';
  assert.equal(Ps228.archiveAccount(eu, 111, 'eu'), true);
  assert.equal(eu.snapshotsByAccount['111'], undefined);
  assert.ok(eu.snapshotsByAccount['111:eu'].snapshots.length >= 1);
});

test('П21LEG: пол карьеры без региона — только eu', () => {
  const career = (region) => ({
    accountId: 111,
    region,
    regularBattles: 100,
    wins: 50,
    damageDealt: 100000,
  });
  const floor = { accountId: 111, regularBattles: 5000, wins: 3000, damageDealt: 9000000 };
  for (const reg of ['asia', 'na']) {
    const r = CareerFloor.applyCareerFloor(career(reg), {
      floor,
      accountId: 111,
      region: reg,
    });
    assert.equal(r.career.regularBattles, 100, reg + ': чужой legacy пол не поднял карьеру');
  }
  const eu = CareerFloor.applyCareerFloor(career('eu'), {
    floor,
    accountId: 111,
    region: 'eu',
  });
  assert.equal(eu.career.regularBattles, 5000);
});

test('П21LEG: смена региона голый пол не удаляет', () => {
  const store = {
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    account: { account_id: 111, region: 'eu' },
    careerFloorByAccount: { 111: { accountId: 111, regularBattles: 5000 } },
  };
  Pm228.resetAccountScoped(store, 111, 'asia');
  assert.ok(store.careerFloorByAccount['111'], 'eu legacy пол цел после входа в asia');
});

test('П21LEG: проводка поименно — main читает и удаляет голый пол только eu', () => {
  const main = read('main.js');
  assert.match(main, /myRegion === 'eu' \|\| !myRegion/);
  assert.match(main, /myRegion === 'eu' && store\.careerFloorByAccount\[myId\]/);
  assert.doesNotMatch(read('pm228.js'), /delete floors\[next\]/);
  assert.doesNotMatch(read('career-floor.js'), /усыновляется первым регионом/);
});
