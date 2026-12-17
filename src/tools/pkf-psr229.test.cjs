// ПКФ229 + ПСР229: строгие счётчики, identity-fencing пола, невозможное = null.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CF = require('../career-floor.js');
const F = require('../farm.js');
const TC = require('../tank-compare.js');
const Q = require('../quests.js');

test('ПКФ229: чужой prev/server/пол не применяется, владелец пола сохраняется', () => {
  const r = CF.applyCareerFloor(
    { accountId: 2, regularBattles: 100, wins: 50 },
    { prev: { accountId: 1, regularBattles: 29209, wins: 18095 }, accountId: 2 },
  );
  assert.equal(r.career.regularBattles, 100);
  const r2 = CF.applyCareerFloor(
    { regularBattles: 100, wins: 50 },
    { floor: { accountId: 1, regularBattles: 29209, wins: 18095 } },
  );
  assert.equal(r2.career.regularBattles, 100);
  assert.equal(String(r2.floor.accountId), '1');
  const m = CF.mergeCareerFloor(
    { wins: NaN, regularBattles: '99999' },
    { wins: 10, regularBattles: 100 },
  );
  assert.equal(m.wins, 10);
  assert.equal(m.regularBattles, 100);
  const bad = CF.applyCareerFloor(
    { accountId: 1, regularBattles: 100, wins: 150 },
    { accountId: 1 },
  );
  assert.equal(bad.career.winrate, null);
  const miss = CF.applyCareerFloor({ accountId: 1, regularBattles: 100 }, { accountId: 1 });
  assert.equal(miss.career.winrate, null);
  assert.equal(miss.career.avgDamage, null);
});

test('ПКФ229 farm: unknown != 0, дубли и дроби отброшены, minBattles=0 честен', () => {
  const rows = F.rankFarmTanks(
    [
      { tank_id: 1, battles: 100, xp: null, wins: null, damage_dealt: null },
      { tank_id: 2, battles: 100, xp: 50000, wins: 50, damage_dealt: 100000 },
      { tank_id: 2, battles: 100, xp: 50000, wins: 50, damage_dealt: 100000 },
      { tank_id: 1.5, battles: 20.5, xp: 20500, wins: 10, damage_dealt: 20000 },
    ],
    20,
  );
  assert.deepEqual(
    rows.map((x) => x.tankId),
    [2],
  );
  assert.equal(
    F.rankFarmTanks([{ tank_id: 1, battles: 5, xp: 5000, wins: 3, damage_dealt: 5000 }], 0).length,
    1,
  );
});

test('ПСР229 compare: невозможное не печатается и не выигрывает', () => {
  const a = TC.blitzkitAverage(
    { data: { 1: { mu: { b: 100, d: 200000, w: 150, f: 100, x: 50000 } } } },
    1,
  );
  assert.equal(a.winrate, null);
  const r = TC.compareTanks(1, 2, {
    specs: {
      tanks: {
        1: [2000, 50, 260, 400, 250, -5, 2000, 0, 0, 99, 10, 0],
        2: [1800, 60, 270, 320, 230, 7, 1800, 0, 0, 0, 10, 0],
      },
    },
    statsA: { battles: 100 },
  });
  const row = (k) => r.rows.find((x) => x.key === k);
  assert.equal(row('reload').a, null);
  assert.equal(row('gunType').a, null);
  assert.equal(row('myWinrate').a, null);
  assert.equal(TC.compareMany([1, 1, 2], { specs: { tanks: {} } }).tanks.length, 2);
});

test('ПСР229 quests: невозможный прогресс не открывает, будущее не факт', () => {
  const q = (d, id, u) => Q.evaluateQuests(d, u).find((x) => x.id === id);
  assert.equal(q({ career: { all: { totalBattles: 0, wins: 10000 } } }, 'wins-10000').done, false);
  assert.equal(
    q({ career: { all: { totalBattles: 2000, survival: 150 } } }, 'survival-60').done,
    false,
  );
  assert.equal(q({ sessionBattles: 'x'.repeat(50) }, 'session-50').done, false);
  assert.equal(Q.winStreak([{ win: 'false' }]), 0);
  assert.equal(q({ topTanks: [null, { tankId: 1, battles: 500 }] }, 'tank-500').done, true); // Ф31
  const fut = q({ career: { all: { totalBattles: 10 } } }, 'battles-100', {
    'battles-100': '2999-01-01T00:00:00Z',
  });
  assert.equal(fut.unlockedAt, null);
  assert.equal(fut.baseline, false); // ПГ-ЦИФ230: будущая/битая запись — не достижение
  assert.equal(fut.done, false);
});
