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

// Фаза 53 фронт B: fixture buyer #42 давал violations=43 и
// diagnostics ui/layout/data fail. Поименно: 32 dynamics
// survival/accuracy/avgXp/fragsPerBattle (легитимные поля
// computeDynamics, валидатор отставал), career nickname/
// sourceLabel (легитимные buildCareer; тем же sweep живая карьера
// давала 15 ложных raw-career-field), career avgXp/hitRate/
// avgSpotted и clanCareers avgDamage derived-without-base
// (fixture без тоталов — починен честно формой производителя),
// clanCareers account_id (легитимное поле производителя клана).
// ui:fail — реестр самопроверки не знал btnWhatsNew (case есть) и
// data-ui-zoom-btn (обработчик есть). layout:fail — sr-only
// считался обрезкой, refreshMeta цель 16px.
test('фаза53: fixture-форма производителей 0 нарушений, seeded режется поименно', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const fixture = require('./buyer-audit-fixture230.cjs');
  const store = fixture.fixtureStore(new Date().toISOString());
  const today = new Date().toISOString().slice(0, 10);
  const period = (days) => ({
    days,
    coveredDays: 1,
    available: true,
    date: today,
    exact: false,
    shortHistory: true,
    historyDays: 0,
    baseLabel: 'история ещё не накоплена',
    battles: 0,
    wins: 0,
    damage: 0,
    winrate: null,
    avgDamage: null,
    survival: null,
    accuracy: null,
    winrateDelta: null,
    avgDamageDelta: null,
    periodWinrate: null,
    periodAvgDamage: null,
    contradiction: false,
  });
  const week = {
    hasData: true,
    days: 7,
    battles: 10,
    wins: 6,
    losses: 4,
    damage: 18000,
    winrate: 60,
    avgDamage: 1800,
    survival: 50,
    accuracy: 80,
    avgXp: 700,
    fragsPerBattle: 1.1,
    contradiction: false,
    contradictionNote: null,
  };
  const clean = SelfCheck.validateStats({
    career: store.career,
    clanCareers: store.clanStats.careers,
    dynamics: {
      periods: [7, 30, 60, 90, 365].map(period),
      today: { ...period(1), hasData: true, exact: true, shortHistory: false },
      week,
      month: week,
      days60: week,
      days90: week,
      year: week,
      custom: { hasData: false, survival: 101, avgXp: 99999 },
    },
  });
  assert.deepEqual(clean.violations, []);
  assert.equal(clean.sanitized.career.nickname, 'BuyerAudit');
  assert.equal(clean.sanitized.career.sourceLabel, 'Синтетический профиль buyer-audit');
  assert.equal(clean.sanitized.career.ratingView.position, null);
  assert.equal(clean.sanitized.clanCareers[0].account_id, 900000001);
  assert.equal(clean.sanitized.clanCareers[0].avgDamage, 1800);
  assert.equal(clean.sanitized.dynamics.week.survival, 50);
  assert.equal(clean.sanitized.dynamics.week.fragsPerBattle, 1.1);
  // Недоступный период: невозможное молча null, не факт и не raw-field.
  assert.equal(clean.sanitized.dynamics.custom.survival, null);
  assert.equal(clean.sanitized.dynamics.custom.avgXp, null);

  const seeded = SelfCheck.validateStats({
    career: {
      ...store.career,
      nickname: { evil: true },
      sourceLabel: 42,
      clanId: -1,
      clanIdKnown: 'yes',
      ratedBattlesSeason: 5,
      ratedWinsSeason: 6,
      ratedCalibrationLeft: 1001,
      ratedMmScale: 'raw',
      ratedLeague: 'Алмазная',
      region: 'xx',
      ratingView: { ...store.career.ratingView, position: 641, apiKey: 'SECRET53' },
      clanStats: { battles: 10, wins: 5, winrate: 99, avgDamage: 99999, contradiction: 'invented' },
    },
    clanCareers: [
      {
        account_id: { evil: true },
        region: 'xx',
        nickname: 'Seeded',
        battles: 10,
        wins: 5,
        winrate: 50,
        avgDamage: 1800,
        survival: 101,
        accuracy: -1,
      },
    ],
    dynamics: {
      week: { ...week, survival: 101, accuracy: -1, avgXp: 10001, fragsPerBattle: 15 },
      month: { ...week, battles: 0, wins: 0, losses: 0, damage: 0, winrate: null, avgDamage: null },
    },
  });
  const paths = seeded.violations.map((v) => v.path);
  for (const p of [
    'career.nickname',
    'career.sourceLabel',
    'career.clanId',
    'career.clanIdKnown',
    'career.ratedWinsSeason',
    'career.ratedCalibrationLeft',
    'career.ratedMmScale',
    'career.ratedLeague',
    'career.region',
    'career.ratingView.position',
    'career.ratingView.apiKey',
    'career.clanStats.winrate',
    'career.clanStats.avgDamage',
    'career.clanStats.contradiction',
    'clanCareers.0.account_id',
    'clanCareers.0.region',
    'clanCareers.0.survival',
    'clanCareers.0.accuracy',
    'clanCareers.0.avgDamage',
    'dynamics.week.survival',
    'dynamics.week.accuracy',
    'dynamics.week.avgXp',
    'dynamics.week.fragsPerBattle',
    'dynamics.month.survival',
    'dynamics.month.avgXp',
  ]) {
    assert.ok(paths.includes(p), p + ' в ' + paths.join(','));
  }
  assert.equal(seeded.sanitized.career.nickname, null);
  assert.equal(seeded.sanitized.career.ratingView.position, null);
  assert.equal(seeded.sanitized.clanCareers[0].account_id, null);
  assert.equal(seeded.sanitized.dynamics.week.survival, null);
  assert.ok(!JSON.stringify(seeded.sanitized).includes('SECRET53'));

  // ui/layout корни статически: реестр = case кнопок, actionAttrs =
  // data-действия обработчика, sr-only не собирается пробником,
  // refreshMeta цель не меньше 24px.
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const registry = [
    ...html.match(/SETTINGS_HANDLED_BUTTONS = \[(.*?)\];/s)[1].matchAll(/'([^']+)'/g),
  ].map((m) => m[1]);
  const seg = html.slice(
    html.indexOf('function bindSettingsModal'),
    html.indexOf('window.__blitzUiSelfCheck'),
  );
  const btnCases = [...seg.matchAll(/case '(btn[^']+)':/g)].map((m) => m[1]);
  assert.deepEqual(
    btnCases.filter((c) => !registry.includes(c)),
    [],
  );
  assert.deepEqual(
    registry.filter((r) => !btnCases.includes(r)),
    [],
  );
  const actionAttrs = [...html.match(/actionAttrs = \[(.*?)\];/s)[1].matchAll(/'([^']+)'/g)].map(
    (m) => m[1],
  );
  const datasetActions = [
    ...new Set([...seg.matchAll(/t\.dataset\.(\w+Btn|settab|bgfx)/g)].map((m) => m[1])),
  ];
  assert.deepEqual(
    datasetActions.filter((a) => !actionAttrs.includes(a)),
    [],
  );
  assert.ok(html.includes('closest(\'[aria-hidden="true"],.sr-only\')'));
  assert.ok(/#refreshMeta\{[^}]*min-height:24px/.test(html));
  // Ф53: clanStats карьеры теперь доходит до wgAccuracy; настройки
  // не падают на tournaments=null (guard в обоих местах).
  const diagLic = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'diag-license230.js'),
    'utf8',
  );
  assert.equal(diagLic.split('w.tournaments?.teams?.length > 50').length - 1, 2);
  // Ф53: ui-вердикт при закрытых настройках (settingsButtons из
  // detached DOM больше buttons главного окна) — ok, не вечный warn;
  // мёртвая кнопка по-прежнему fail поименно.
  const { uiCheckVerdict } = require('../report-guard230.js');
  const uiBase = {
    buttons: 29,
    tabs: 6,
    disabled: [],
    missing: [],
    dead: [],
    unchecked: [],
    settingsButtons: 97,
    handlerAlive: true,
  };
  assert.equal(uiCheckVerdict(uiBase).status, 'ok');
  assert.equal(uiCheckVerdict({ ...uiBase, dead: ['btnWhatsNew'] }).status, 'fail');
  assert.equal(uiCheckVerdict({ ...uiBase, settingsButtons: 10001 }).status, 'warn');
});
