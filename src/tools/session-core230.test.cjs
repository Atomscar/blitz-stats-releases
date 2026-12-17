// session-core230.test.cjs — 2.3.0, распил порция 13:
// session230.js 815->397, хелперы + п.110 карантин (REASONS/
// battleAnomalies/quarantineBattles) вынесены дословно в
// session-core230.js (465) ради ratchet ≤600. Известные значения
// (golden снят до распила и совпал после), реэкспорт API
// session230 (===, REASONS — копия), регистрация в упаковке/
// startup/catch-baseline, grandfathered session230 убрана.
// session230 в renderer/index.html не грузился и не грузится:
// UMD-ядро грузится перед родителем, если родитель подключён.
// Запуск: node --test tools/session-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../session-core230.js');
const S = require('../session230.js');
const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);

test('хелперы ядра: строгие известные значения', () => {
  assert.equal(C.num(5), 5);
  assert.equal(C.num('5'), 5); // DA05-230: числовая строка счётчика
  assert.equal(C.num(true), null);
  assert.equal(C.num('мусор'), null);
  assert.equal(C.num(Number.NaN), null);
  assert.equal(C.count(0), 0);
  assert.equal(C.count(-1), null);
  assert.equal(C.count(1.5), null);
  // точное half-up: 1/3 -> 33.33, 2/3 -> 66.67, 6195/10000 -> 61.95
  assert.equal(C.pctExact(1, 3), 33.33);
  assert.equal(C.pctExact(2, 3), 66.67);
  assert.equal(C.pctExact(6195, 10000), 61.95);
  assert.equal(C.pctExact(1, 0), null);
  assert.equal(C.round(2.25, 1), 2.3);
  assert.equal(C.round(-0.01, 1), 0);
  assert.equal(C.normId('001'), '1');
  assert.equal(C.normId(1), '1');
  assert.equal(C.normId('1e3'), '1000');
  assert.equal(C.normId('0'), null);
  assert.equal(C.normId(-5), null);
  assert.equal(C.outcomeOf({ result: ' Victory ' }), 'win');
  assert.equal(C.outcomeOf({ result: 'win', win: false }), null);
  assert.equal(C.outcomeOf({ win: false }), 'loss');
  assert.deepEqual(C.rowsOf([{ a: 1 }, null, 'x', []]), [{ a: 1 }]);
  const thrower = Object.defineProperty({}, 'x', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(C.safeGet(thrower, 'x'), undefined);
  assert.equal(Object.isFrozen(C), true);
});

test('п.110 battleAnomalies: известные коды карантина', () => {
  assert.deepEqual(C.battleAnomalies({ damage: 2000, frags: 2, shots: 10, hits: 8 }, NOW), []);
  assert.deepEqual(C.battleAnomalies(null, NOW), []);
  const bad = C.battleAnomalies(
    {
      damage: -5,
      frags: 20,
      shots: 2,
      hits: 5,
      penetrations: 9,
      accuracy: 150,
      survived: true,
      hitpointsLeft: 0,
      xp: 100,
      baseXp: 900,
      durationSecs: 99999,
      ts: NOW + 864e5 * 30,
    },
    NOW,
  );
  assert.deepEqual(
    bad.map((a) => a.code),
    [
      'negative',
      'hitsGtShots',
      'pensGtHits',
      'pensGtShots',
      'accuracyGt100',
      'accuracyMismatch',
      'survivedHp0',
      'fragsGt14',
      'xpBelowBase',
      'durationAbsurd',
      'futureTs',
    ],
  );
  assert.equal(bad[0].reason, 'отрицательное значение счётчика');
  const bad2 = C.battleAnomalies(
    { tankId: -5, damage: 1.5, accuracy: '80', survived: 'true', ts: '2026-02-31' },
    NOW,
  );
  assert.deepEqual(
    bad2.map((a) => a.code),
    ['fractional', 'invalidAccuracy', 'invalidSurvived', 'invalidId', 'invalidDate'],
  );
  assert.deepEqual(
    C.battleAnomalies({ shots: 0, hits: 0, accuracy: 100 }, NOW).map((a) => a.code),
    ['accuracyMismatch'],
  );
  assert.deepEqual(
    C.battleAnomalies({ survived: false, hitpointsLeft: 5, hitpointsMax: 3 }, NOW).map(
      (a) => a.code,
    ),
    ['deadHpPos', 'hpAboveMax'],
  );
});

test('п.110 quarantineBattles: дедуп-слияние и конфликт дубля', () => {
  const q = C.quarantineBattles(
    [
      { arenaId: 101, tankId: 1, result: 'win', damage: 2000 },
      { arenaId: '0101', tankId: 1, result: 'win', damage: 2000, map: 'Himmelsdorf' },
      { arenaId: 101, tankId: 1, result: 'win', damage: 9999 },
      { arenaId: 102, damage: -1 },
    ],
    { nowMs: NOW },
  );
  // DH1719-LQ01: конфликтный дубль — в карантин обе копии, первая не побеждает.
  assert.equal(q.clean.length, 0);
  assert.equal(q.duplicates, 0); // Ф31: конфликт не дубль
  assert.deepEqual(
    q.quarantined.map((x) => x.reasons[0].code),
    ['dupConflictFields', 'dupConflictFields', 'dupConflictFields', 'negative'],
  );
  assert.deepEqual(C.quarantineBattles(null), { clean: [], quarantined: [], duplicates: 0 });
});

test('распил: API session230 прежний, реэкспорт ===, хелперы не утекают', () => {
  assert.deepEqual(Object.keys(S), [
    'battleAnomalies',
    'quarantineBattles',
    'replaySessionSummary',
    'apiVsReplay',
    'REASONS',
  ]);
  assert.equal(S.battleAnomalies, C.battleAnomalies);
  assert.equal(S.quarantineBattles, C.quarantineBattles);
  assert.deepEqual(S.REASONS, C.REASONS);
  assert.notEqual(S.REASONS, C.REASONS); // копия CM20, как до распила
  for (const k of ['num', 'count', 'pctExact', 'safeGet', 'normId', 'outcomeOf']) {
    assert.equal(k in S, false, k);
  }
  // сводка родителя на ядре: известные значения golden
  const rows = [
    {
      arenaId: 101,
      tankId: 1,
      result: 'win',
      damage: 2000,
      credits: 30000,
      creditsSpent: 1000,
      consumablesCost: 2000,
      repairCost: 3000,
      ammoCost: 4000,
      ts: NOW - 864e5,
    },
    { arenaId: 102, tankId: 1, win: false, damage: 1000, credits: -5000, ts: NOW - 800e5 },
    { arenaId: 103, tankId: 2, result: 'draw', damage: 500, credits: 10000, ts: NOW - 700e5 },
  ];
  const sum = S.replaySessionSummary(rows, { nowMs: NOW });
  assert.deepEqual(
    [sum.battles, sum.wins, sum.losses, sum.draws, sum.winrate],
    [3, 1, 1, 1, 33.33],
  );
  assert.equal(sum.fields.damage.total, 3500);
  assert.equal(sum.economy.grossCredits, 35000);
  assert.equal(sum.economy.netCredits, null); // расходы не по всем боям
  assert.deepEqual(
    sum.byTank.map((t) => [t.tankId, t.battles, t.winrate]),
    [
      [1, 2, 50],
      [2, 1, 0],
    ],
  );
  const one = S.replaySessionSummary([rows[0]], { nowMs: NOW });
  assert.equal(one.economy.netCredits, 20000);
  assert.deepEqual(S.apiVsReplay({ battles: 1, wins: 1, damage: 2000 }, one).ok, true);
});

test('распил: регистрация в упаковке/startup и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('session-core230.js'), true);
  assert.ok(
    pkg.build.files.indexOf('session-core230.js') < pkg.build.files.indexOf('session230.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('session-core230.js'), true);
  assert.ok(ordering.indexOf('session-core230.js') < ordering.indexOf('session230.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'session-core230.js'"), true);
  assert.ok(startup.indexOf("'session-core230.js'") < startup.indexOf("'session230.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('session230.js'), false);
  assert.equal(index.includes('session-core230.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['session-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('session230.js' in ratchet.grandfathered) || ratchet.grandfathered['session230.js'] > 600,
    'grandfathered только для >600: session230.js',
  ); // фаза32: cap в baseline
  for (const f of ['session230.js', 'session-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});

test('HY-P11: 1e21 числом и точной строкой — один бой (coach/session/trend)', () => {
  const Coach = require('../coach230.js');
  const Trend = require('../trend.js');
  const big = '1000000000000000000000'; // точная десятичная запись 1e21
  assert.equal(C.normId(1e21), big);
  assert.equal(C.normId(big), big);
  assert.equal(C.normId('1e21'), big);
  assert.equal(C.normId('9007199254740993'), '9007199254740993');
  assert.notEqual(C.normId('9007199254740993'), C.normId(9007199254740992));
  assert.equal(C.normId(-5), null);
  assert.equal(C.normId('1.5'), null);
  assert.equal(C.normId('15e-1'), null);
  assert.equal(
    Coach.sessionPlan([
      { arenaId: 1e21, win: true },
      { id: big, win: true },
    ]).battles,
    1,
  );
  const q = C.quarantineBattles([
    { arenaId: 1e21, win: true },
    { id: big, win: true },
  ]);
  assert.equal(q.clean.length, 1);
  assert.equal(q.quarantined.length, 0);
  assert.equal(
    Trend.computeTrend({
      todayStr: '2026-12-13',
      minBattles: 2,
      sessionBattles: [
        { arenaId: 1e21, win: true },
        { id: big, win: false },
      ],
    }).status,
    'insufficient',
  );
  // arenaId >safe — не аномалия, tankId >safe — invalidId (ID21).
  assert.equal(C.battleAnomalies({ arenaId: 1e21, win: true }).length, 0);
  assert.equal(
    C.battleAnomalies({ tankId: 1e21, win: true }).some((a) => a.code === 'invalidId'),
    true,
  );
});
