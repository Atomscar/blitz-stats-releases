// server-snapshots-clean.test.cjs — 2.3.0, распил порция 6: чистая
// валидация (хелперы, cleanLabel, cleanEntry, cleanCareer) вынесена
// дословно из server-snapshots.js (903->516, факт был выше baseline
// 750) в server-snapshots-clean.js (435) ради ratchet ≤600. Известные
// значения (golden снят до распила, sha256 b841a16b…), реэкспорт API
// server-snapshots и регистрация модуля в упаковке.
// Запуск: node --test tools/server-snapshots-clean.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../server-snapshots-clean.js');
const S = require('../server-snapshots.js');
const ID = 596244581;
const ENTRY = {
  battles: 29209,
  wins: 18095,
  damage: 53770000,
  survived: 13158,
  hits: 100,
  shots: 120,
  xp: 25000000,
  frags: 30000,
  accountId: ID,
};

test('распил: cleanEntry — известные значения, мусор — null', () => {
  assert.deepEqual(C.cleanEntry(ENTRY, ID), {
    battles: 29209,
    wins: 18095,
    losses: null, // Ф31
    damage: 53770000,
    winrate: 61.95,
    avgDamage: 1841,
    survived: 13158,
    hits: 100,
    shots: 120,
    xp: 25000000,
    frags: 30000,
    accountId: ID,
    firstAt: null,
    lastAt: null,
    region: null,
    tzOffsetMin: null,
    tzOffsetEndMin: null, // Ф31
  });
  assert.equal(C.cleanEntry({ ...ENTRY, wins: 99999 }, ID), null);
  assert.equal(C.cleanEntry({ ...ENTRY, battles: 1.5 }, ID), null);
  assert.equal(C.cleanEntry({ ...ENTRY, accountId: 1 }, ID), null);
  assert.equal(C.cleanEntry(null, ID), null);
  const zero = C.cleanEntry({ battles: 0, wins: 0, damage: 0 }, ID);
  assert.deepEqual([zero.winrate, zero.avgDamage, zero.survived], [null, null, null]);
  const capped = C.cleanEntry({ ...ENTRY, survived: 99999, hits: 999, shots: 10 }, ID);
  assert.deepEqual([capped.survived, capped.hits, capped.shots], [null, null, 10]);
});

test('распил: cleanCareer — пересчёт из счётчиков, известные значения', () => {
  const career = C.cleanCareer(
    {
      date: '2026-12-11',
      totalBattles: 39071,
      regularBattles: 29209,
      wins: 18095,
      losses: 11000,
      damageDealt: 53770000,
      damageReceived: 40000000,
      survived: 13158,
      hits: 100,
      shots: 120,
      xp: 25000000,
      spotted: 20000,
      frags: 30000,
      deaths: 16000,
      ratedBattles: 6893,
      ratedWins: 4200,
      ratedDamageDealt: 12000713,
      tournamentBattles: 2969,
      recordDamage: 9000,
      recordFrags: 9,
      recordXp: 3000,
      accountId: ID,
    },
    ID,
  );
  assert.deepEqual(
    [
      career.totalBattles,
      career.winrate,
      career.avgDamage,
      career.damageRatio,
      career.survival,
      career.hitRate,
      career.ratedWinrate,
      career.ratedAvgDamage,
      career.destructionRatio,
    ],
    [39071, 61.95, 1841, 1.34, null, 83.33, 60.93, 1741, null], // Ф31: survived/deaths не сходятся,
  );
  assert.equal(C.cleanCareer({ regularBattles: 10, winrate: 150 }, ID), null);
  assert.equal(C.cleanCareer(null, ID), null);
  const zero = C.cleanCareer({ regularBattles: 0, wins: 0 }, ID);
  assert.deepEqual([zero.winrate, zero.avgDamage, zero.recordDamage], [null, null, null]);
});

test('распил: cleanLabel и хелперы — известные значения', () => {
  assert.deepEqual(
    [
      C.cleanLabel('  Player_1  ', 64),
      C.cleanLabel('<b>x</b>', 64),
      C.cleanLabel('a\u200bb\u202ec', 64),
      C.cleanLabel('', 64),
      C.cleanLabel(42, 64),
      C.cleanLabel('abcdef', 3),
      C.cleanLabel('+2+2', 64),
    ],
    ['Player_1', 'bxb', 'abc', null, null, 'abc', '2+2'],
  );
  assert.deepEqual(
    [C.strictNum(5), C.strictNum('5'), C.strictNum(null), C.count(-0), C.count(1.5)],
    [5, null, null, 0, null],
  );
  assert.deepEqual(
    [C.accountIdOf(ID), C.accountIdOf('596244581'), C.accountIdOf(0), C.accountIdOf('01')],
    [ID, ID, null, null],
  );
  assert.deepEqual(
    [
      C.isCalendarDate('2026-12-11'),
      C.isCalendarDate('2026-02-31'),
      C.datePlusDays('2026-12-31', 1),
    ],
    [true, false, '2027-01-01'],
  );
  assert.equal(
    C.safeProp(
      Object.defineProperty({}, 'x', {
        get() {
          throw new Error('boom');
        },
      }),
      'x',
    ),
    undefined,
  );
});

test('распил: API server-snapshots прежний, реэкспорт — те же функции', () => {
  assert.equal(S.cleanEntry, C.cleanEntry);
  assert.equal(S.cleanCareer, C.cleanCareer);
  assert.equal(S.cleanLabel, C.cleanLabel);
  assert.deepEqual(Object.keys(S).sort(), [
    'BASE_URL',
    'KEEP_DAYS',
    'buildEntry',
    'cleanCareer',
    'cleanEntry',
    'cleanLabel',
    'fromExeEntry',
    'mergeSnapshots',
    'normalizeServerFile',
    'pruneSnapshots',
    'toExeEntry',
    'urlFor',
  ]);
  assert.equal(S.KEEP_DAYS, 400);
  assert.equal(
    S.urlFor(ID),
    'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots/596244581.json',
  );
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('server-snapshots.js') <= capFor('server-snapshots.js', 600),
    'server-snapshots ' + lines('server-snapshots.js'),
  );
  assert.ok(
    lines('server-snapshots-clean.js') <= capFor('server-snapshots-clean.js', 600),
    'server-snapshots-clean ' + lines('server-snapshots-clean.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('server-snapshots-clean.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('server-snapshots-clean.js'), 'нет в asar-ordering');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'server-snapshots-clean.js'"), 'нет в ASAR_ORDERING startup230');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['server-snapshots.js'] === undefined ||
      baseline.grandfathered['server-snapshots.js'] > 600,
    'grandfathered только для >600: server-snapshots.js',
  ); // фаза32
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['server-snapshots-clean.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});
