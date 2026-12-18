// BX10-230: self-check-core8.js (валидация периодов) — прямой unit,
// раньше модуль не имел ни одного упоминания в тестах.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPeriodValidators } = require('../self-check-core8.js');
const SelfCheck = require('../self-check.js');

function makeValidators(career) {
  const findings = [];
  const derivedCalls = [];
  const validators = createPeriodValidators({
    add: (code, path) => findings.push({ code, path }),
    count: () => {},
    percent: () => {},
    nonNegative: () => {},
    pair: () => {},
    capCount: () => {},
    derived: (_obj, path, field, want) => derivedCalls.push({ path, field, want }),
    career: career || null,
    pick: (obj, _path, fields, bools) => {
      for (const k of Object.keys(obj)) {
        if (!fields.includes(k) && !bools.includes(k)) delete obj[k];
      }
    },
    validateBattleBlock: (raw) => (raw && typeof raw === 'object' ? { ...raw } : null),
    BATTLE_FIELDS: ['battles', 'wins', 'losses', 'damage', 'winrate', 'avgDamage'],
  });
  return { ...validators, findings, derivedCalls };
}

test('self-check-core8: противоречивая мета периода флажится и чинится', () => {
  const { validatePeriod, findings } = makeValidators();
  const out = validatePeriod(
    { battles: 10, wins: 5, available: false, hasData: true, exact: true, shortHistory: true },
    'dynamics.period',
  );
  assert.equal(out.hasData, false);
  assert.equal(out.exact, false); // exact+shortHistory: exact сбрасывается
  assert.ok(findings.some((f) => f.code === 'period-meta-inconsistent'));
});

test('self-check-core8: дата из будущего и from>to зануляются', () => {
  const { validatePeriod } = makeValidators();
  const out = validatePeriod(
    { battles: 1, date: '2999-01-01', fromDate: '2026-12-10', toDate: '2026-12-01' },
    'dynamics.period',
  );
  assert.equal(out.date, null);
  assert.equal(out.fromDate, null);
  assert.equal(out.toDate, null);
});

test('self-check-core8: bounds — белый список, чужие ключи не едут', () => {
  const { validatePeriod } = makeValidators();
  const out = validatePeriod(
    {
      battles: 1,
      apiKey: 'SECRET',
      bounds: { fromDate: '2026-12-01', toDate: '2026-12-10', exact: true, apiKey: 'SECRET' },
    },
    'dynamics.period',
  );
  assert.equal(out.apiKey, undefined);
  assert.deepEqual(out.bounds, { fromDate: '2026-12-01', toDate: '2026-12-10', exact: true });
});

test('self-check-core8: scrubUnavailable пересчитывает winrate/avgDamage из счётчиков', () => {
  const { scrubUnavailablePeriod } = makeValidators();
  const out = scrubUnavailablePeriod({
    battles: 100,
    wins: 10,
    losses: 90,
    damage: 100000,
    winrate: 99,
    avgDamage: 9999,
    apiKey: 'SECRET',
  });
  assert.equal(out.winrate, 10);
  assert.equal(out.avgDamage, 1000);
  assert.equal(out.apiKey, undefined);
});

test('self-check-core8: scrubUnavailable wins>battles и 0 боёв — честные null', () => {
  const { scrubUnavailablePeriod } = makeValidators();
  const bad = scrubUnavailablePeriod({ battles: 5, wins: 9, winrate: 50 });
  assert.equal(bad.wins, null);
  const zero = scrubUnavailablePeriod({ battles: 0, wins: 0, winrate: 50, avgDamage: 100 });
  assert.equal(zero.winrate, null);
  assert.equal(zero.avgDamage, null);
});

// Фаза 52: fresh/trial форма производителей sessionStats(),
// dailyProgress(), computeRecentPerf(), computeDynamics() раньше
// давала ровно 17 ложных raw-field: 13 session + 4 daily. Они не
// блокировали рендер, но резали легитимные поля из sanitized и
// шумели dataIssues. Теперь fresh даёт 0, seeded сырьё/невозможное
// по-прежнему красное поименно.
test('фаза52: fresh/trial self-check 0 нарушений, seeded сырьё режется', () => {
  const today = new Date().toISOString().slice(0, 10);
  const fresh = SelfCheck.validateStats({
    career: null,
    session: {
      accountId: null,
      region: 'eu',
      battles: 0,
      damage: 0,
      wins: 0,
      losses: null,
      draws: null,
      contradiction: false,
      contradictionNote: null,
      avgDamage: null,
      winrate: null,
      startedAt: new Date().toISOString(),
      avgFrags: null,
      avgXp: null,
      avgSpotted: null,
      accuracy: null,
      survival: null,
      avgBattleTime: null,
      droppedCapture: null,
      baseBattles: null,
      baseWins: null,
      baseDamage: null,
      baseLosses: null,
      baseFrags: null,
      baseXp: null,
      baseSpotted: null,
      baseHits: null,
      baseShots: null,
      baseSurvived: null,
      baseBattleTime: null,
      baseDroppedCapture: null,
      gameDay: today,
      beforeWinrate: null,
      beforeAvgDamage: null,
      beforeSurvival: null,
      beforeAccuracy: null,
      beforeFrags: null,
      beforeAvgXp: null,
      beforeSpotted: null,
      beforeBattleTime: null,
    },
    daily: {
      date: today,
      battles: null,
      wins: null,
      winrate: null,
      contradiction: false,
      contradictionNote: null,
      damage: null,
      avgDamage: null,
      survival: null,
      accuracy: null,
      avgXp: null,
      fragsPerBattle: null,
      targetBattles: 0,
      targetWinrate: 0,
      battlesPct: null,
      winrateMet: null,
    },
    recentPerf: {
      n: 100,
      available: 0,
      battles: 0,
      wins: null,
      damage: null,
      winrate: null,
      avgDamage: null,
      careerWinrate: null,
      careerAvgDamage: null,
      winrateVsCareer: null,
      avgDamageVsCareer: null,
    },
    dynamics: {
      periods: [],
      today: { hasData: false },
      week: { hasData: false },
      month: { hasData: false },
      snapshotsInfo: {
        total: 0,
        count: 0,
        localCount: 0,
        serverCount: 0,
        dropped: 0,
        foreign: 0,
        firstDate: null,
        lastDate: null,
        ageDays: null,
        serverState: null,
        serverUpdatedAt: null,
        status: null,
        detail: null,
      },
    },
    topTanks: [],
    tracking: null,
    vehicles: null,
    duo: null,
    clanCareers: [],
    watchlistEntries: [],
    snapshots: [],
  });
  assert.deepEqual(fresh.violations, []);
  assert.equal(fresh.ok, true);
  assert.equal(fresh.sanitized.session.region, 'eu');
  assert.equal(fresh.sanitized.session.gameDay, today);
  assert.ok('survival' in fresh.sanitized.daily);
  assert.ok('fragsPerBattle' in fresh.sanitized.daily);

  const seeded = SelfCheck.validateStats({
    session: {
      accountId: { evil: true },
      region: 'xx',
      battles: 10,
      wins: 5,
      losses: 4,
      draws: 2,
      damage: 10000,
      winrate: 50,
      avgDamage: 1000,
      baseBattles: 10,
      baseWins: 5,
      baseDamage: 10000,
      baseLosses: 11,
      baseFrags: 141,
      baseHits: 101,
      baseShots: 100,
      gameDay: '2026-02-31',
      apiKey: 'SECRET52',
    },
    daily: {
      date: today,
      battles: 10,
      wins: 5,
      damage: 10000,
      winrate: 50,
      avgDamage: 1000,
      survival: 101,
      accuracy: -1,
      avgXp: 10001,
      fragsPerBattle: 15,
      targetBattles: 0,
      targetWinrate: 0,
      battlesPct: null,
      winrateMet: null,
    },
    dynamics: {
      apiKey: 'SECRET52',
      perTankPeriods: [
        {
          days: 30,
          available: true,
          baseDate: today,
          shortHistory: false,
          baseGap: false,
          baseGapDays: 0,
          intradayUnknown: false,
          exact: true,
          truncated: false,
          scopeTruncated: false,
          contradiction: false,
          contradictionTanks: 0,
          excludedNewTanks: 0,
          excludedLifetimeBattles: 0,
          totalRows: 1,
          scope: 'all',
          apiKey: 'SECRET52',
          rows: [
            {
              tankId: 1,
              name: 'Tank',
              battles: 10,
              wins: 11,
              winrate: 200,
              avgDamage: 99999,
              apiKey: 'SECRET52',
            },
          ],
        },
      ],
    },
  });
  const paths = seeded.violations.map((v) => v.path);
  for (const path of [
    'session.accountId',
    'session.region',
    'session.draws',
    'session.baseLosses',
    'session.baseFrags',
    'session.baseHits',
    'session.gameDay',
    'session.apiKey',
    'daily.survival',
    'daily.accuracy',
    'daily.avgXp',
    'daily.fragsPerBattle',
    'dynamics.apiKey',
  ]) {
    assert.ok(paths.includes(path), path + ' в ' + paths.join(','));
  }
  assert.equal(seeded.sanitized.session.accountId, null);
  assert.equal(seeded.sanitized.session.region, null);
  assert.equal(seeded.sanitized.session.draws, null);
  assert.equal(seeded.sanitized.daily.survival, null);
  assert.equal(seeded.sanitized.dynamics.perTankPeriods[0].rows[0].wins, null);
  assert.equal(seeded.sanitized.dynamics.perTankPeriods[0].rows[0].winrate, null);
  assert.equal(seeded.sanitized.dynamics.perTankPeriods[0].rows[0].avgDamage, null);
  assert.ok(!JSON.stringify(seeded.sanitized).includes('SECRET52'));
});
