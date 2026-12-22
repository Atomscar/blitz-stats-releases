// Blitz Stats — тесты точности статистики WG (2.2.8, П5, п.88–103).
// Запуск: node --test tools/wg-accuracy.test.cjs
// Все вычисления — на известных значениях; свежий store с дефолтами
// первой фазой (урок 2.2.6 №2: переключатели перед проверкой не трогаем).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const W = requireHere('../wg-accuracy.js');

// Фаза 1: свежий store с дефолтами — модуль не требует настроек и
// честно отвечает «нет данных» на пустом аккаунте.
test('свежий store/дефолты: пустые данные — честные null, не выдумка', () => {
  const store = { account: null, career: null, session: null, battleHistory: [] };
  assert.equal(W.identifyBattleTankByTime(null, {}).tankId, null);
  assert.equal(W.masteryVerdict({}).state, 'unknown');
  assert.equal(W.clanStatsView({}), null);
  assert.equal(W.ratingView(null).position, null);
  assert.equal(W.battleLifeTimeView({ hasToken: false }).available, false);
  assert.equal(W.sessionVsCareer(store.session, store.career), null);
  assert.equal(W.dataAgeBadge(null, 1000).ageMs, null);
});

test('п.88: один танк +1 бой, время выросло — танк боя подтверждён', () => {
  const prev = {
    7169: { battles: 100, lastBattleTime: 1700000000 },
    9745: { battles: 50, lastBattleTime: 1699000000 },
  };
  const cur = {
    7169: { battles: 101, lastBattleTime: 1700003600 },
    9745: { battles: 50, lastBattleTime: 1699000000 },
  };
  const r = W.identifyBattleTankByTime(prev, cur);
  assert.equal(r.tankId, 7169);
  assert.equal(r.timeConfirmed, true);
});

test('п.88: агрегат и несколько танков — честно null с причиной', () => {
  const prev = { 1: { battles: 10 }, 2: { battles: 10 } };
  assert.equal(
    W.identifyBattleTankByTime(prev, { 1: { battles: 13 }, 2: { battles: 10 } }).reason,
    'aggregate',
  );
  assert.equal(
    W.identifyBattleTankByTime(prev, { 1: { battles: 11 }, 2: { battles: 11 } }).reason,
    'ambiguous',
  );
  assert.equal(W.identifyBattleTankByTime(prev, prev).reason, 'no-change');
  assert.equal(W.identifyBattleTankByTime({}, { 1: { battles: 1 } }).reason, 'no-baseline');
});

test('п.89: fields — last_battle_time есть, private только с токеном', () => {
  const f = W.accountInfoFields({});
  assert.ok(f.includes('last_battle_time'));
  assert.ok(!f.includes('private.battle_life_time'));
  assert.ok(W.accountInfoFields({ hasToken: true }).includes('private.battle_life_time'));
  const reduced = W.accountInfoFields({ reduced: true });
  assert.ok(reduced.includes('last_battle_time'));
  assert.ok(!reduced.includes('statistics.clan'));
});

test('п.89: батчинг до 100 id и бюджет опроса 1 с', () => {
  const ids = Array.from({ length: 250 }, (_, i) => i + 1);
  assert.deepEqual(
    W.chunkIds(ids).map((c) => c.length),
    [100, 100, 50],
  );
  const b = W.requestBudget({ intervalMs: 1000, requestsPerCycle: 1 });
  assert.equal(b.perSec, 1);
  assert.equal(b.pctOfLimit, 10);
  assert.equal(b.withinLimit, true);
  // Список А5: опрос 5 с в 2 запроса = 0,4 запр/сек.
  assert.equal(W.requestBudget({ intervalMs: 5000, requestsPerCycle: 2 }).perSec, 0.4);
});

test('п.90: mastery — есть/нет/противоречие/неизвестно', () => {
  assert.deepEqual(
    (({ state, mark }) => ({ state, mark }))(
      W.masteryVerdict({ statsMark: 4, achMark: 4, achKnown: true }),
    ),
    { state: 'has', mark: 4 },
  );
  assert.equal(W.masteryVerdict({ statsMark: 0, achMark: 0, achKnown: true }).state, 'none');
  // E 75: в игре Мастер, tanks/stats даёт 0, achievements — 4.
  const contra = W.masteryVerdict({ statsMark: 0, achMark: 4, achKnown: true });
  // ПК-230: отстающий источник — не конфликт, истина максимум.
  assert.equal(contra.state, 'has');
  assert.equal(contra.sourcesDiffer, true);
  assert.equal(contra.mark, 4);
  assert.deepEqual(contra.raw, {
    stats: 0,
    achievements: 4,
    achievementsKnown: true,
    replay: null,
  });
  // Второй источник не загрузился: 0 в stats — не доказательство «нет».
  assert.equal(W.masteryVerdict({ statsMark: 0, achKnown: false }).state, 'unknown');
  // Реплей (досье 150.21): Master-счётчик > 0 доказывает Мастера при
  // API-нулях (E 75/IS-7/Object 704); replay 0 знак не отменяет.
  assert.equal(
    W.masteryVerdict({ statsMark: 0, achMark: 0, achKnown: true, replayMark: 4 }).mark,
    4,
  );
  assert.equal(
    W.masteryVerdict({ statsMark: 3, achMark: 3, achKnown: true, replayMark: 0 }).mark,
    3,
  );
});

test('п.91: дедуп по (tank_id, battles, last_battle_time)', () => {
  const hist = [{ tankId: 7169, battles: 1, lastBattleTime: 1700003600, wins: 1, damage: 2500 }];
  assert.equal(
    W.isDuplicateBattle(hist, { tankId: 7169, battles: 1, lastBattleTime: 1700003600 }),
    true,
  );
  assert.equal(
    W.isDuplicateBattle(hist, { tankId: 7169, battles: 1, lastBattleTime: 1700007200 }),
    false,
  );
});

test('п.91: агрегат пропущенных, стрик, таймаут 30 мин, сессия vs карьера', () => {
  const hist = [
    { battles: 3, wins: 2, damage: 6000 },
    { battles: 1, wins: 1, damage: 2000 },
    { battles: 1, wins: 0, losses: 1, damage: 1000 },
    { battles: 1, wins: 0, losses: 1, damage: 500 },
  ];
  const agg = W.missedBattlesAggregate(hist);
  assert.equal(agg.battles, 3);
  assert.equal(agg.winrate, 66.67);
  assert.equal(agg.avgDamage, 2000);
  assert.deepEqual(W.sessionStreak(hist), { kind: 'loss', count: 2, brokenBy: 'win' });
  const now = 1700100000000;
  assert.equal(
    W.sessionIdleState({ startedAt: new Date(now - 3600000).toISOString() }, now - 31 * 60000, now)
      .idle,
    true,
  );
  assert.equal(
    W.sessionIdleState({ startedAt: new Date(now).toISOString() }, now - 5 * 60000, now).idle,
    false,
  );
  const vs = W.sessionVsCareer(
    { battles: 12, winrate: 66.67, avgDamage: 2000 },
    { battles: 29209, winrate: 61.95, avgDamage: 1841 },
  );
  assert.equal(vs.winrateDeltaPct, 4.72);
  assert.equal(vs.avgDamageDelta, 159);
});

test('п.92: возраст данных и границы периода по снапшотам', () => {
  const now = 1700100000000;
  assert.equal(W.dataAgeBadge(now - 5 * 60000, now).label, 'данные сервера: 5 мин назад');
  assert.equal(W.dataAgeBadge(now - 2 * 3600000, now).stale, true);
  const snaps = [{ date: '2026-12-01' }, { date: '2026-12-05' }, { date: '2026-12-12' }];
  // П28LY28-MB01: 7 дней включая сегодня — начало 2026-12-06; снимка
  // на границе нет, ближайший раньше (12-05) — exact честно false.
  assert.deepEqual(W.periodBounds(snaps, 7, '2026-12-12'), {
    fromDate: '2026-12-05',
    toDate: '2026-12-12',
    exact: false,
  });
  assert.deepEqual(
    W.periodBounds([...snaps, { date: '2026-12-06', kind: 'start' }], 7, '2026-12-12'), // exact — снимок начала дня
    { fromDate: '2026-12-06', toDate: '2026-12-12', exact: true },
  );
  assert.equal(W.periodBounds(snaps, 30, '2026-12-12'), null); // нет ограничивающего — «—»
});

test('п.93: инвалидация по game_version и tanks_updated_at', () => {
  assert.equal(
    W.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.23', tanksUpdatedAt: 1 },
    ).invalidate,
    true,
  );
  assert.equal(
    W.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.22', tanksUpdatedAt: 2 },
    ).reason,
    'tanks_updated_at',
  );
  assert.equal(
    W.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
    ).invalidate,
    false,
  );
});

test('п.94: рекорды API важнее истории, max_series расшифрован', () => {
  const r = W.recordsView({
    apiMaxXp: 2100,
    apiMaxFrags: null,
    history: [
      { battles: 1, xp: 1500, frags: 6 },
      { battles: 3, xp: 4000, frags: 9 }, // агрегат рекордом не считается
    ],
    achievements: [
      { id: 'medal_warrior', name: 'Воин', maxSeries: 5 },
      { id: 'medal_hero', name: 'Герой', maxSeries: 2 },
    ],
  });
  assert.equal(r.maxXp, 2100);
  assert.equal(r.maxXpSource, 'api');
  assert.equal(r.maxFrags, 6);
  assert.equal(r.maxFragsSource, 'history');
  assert.equal(r.bestSeries.name, 'Воин');
});

test('п.95/96: клан отдельно, рейтинг честно без позиции', () => {
  const clan = W.clanStatsView({
    statistics: { clan: { battles: 200, wins: 130, damage_dealt: 360000 } },
  });
  assert.equal(clan.winrate, 65);
  assert.equal(clan.avgDamage, 1800);
  const rating = W.ratingView({
    mm_rating: -65.5 /* П24AF: сырой индекс, рейтинг 2345 */,
    current_season: 7,
    calibration_battles_left: 3,
    is_recalibration: true,
  });
  assert.equal(rating.league, null); // ПТОЧ: калибровка не завершена — лиги нет
  assert.equal(
    W.ratingView({
      mm_rating: -65.5 /* П24AF: сырой индекс, рейтинг 2345 */,
      calibration_battles_left: 0,
    }).league,
    'Серебро',
  );
  assert.equal(rating.currentSeason, 7);
  assert.equal(rating.calibrationBattlesLeft, 3);
  assert.equal(rating.isRecalibration, true);
  assert.equal(rating.position, null);
  assert.equal(W.ratingView({}).league, null); // межсезонье — не выдумываем
});

test('п.97: пробник различает maintenance и битый ключ, backoff 1→2→5', () => {
  assert.equal(W.isMaintenanceSignal({ httpStatus: 503 }), true);
  assert.equal(W.probeVerdict({ probeOk: true, mainKind: 'auth' }).verdict, 'bad-key');
  assert.equal(W.probeVerdict({ probeOk: false, probeKind: 'server' }).verdict, 'maintenance');
  assert.deepEqual(
    [1, 2, 3, 4].map((a) => W.retryPlan('maintenance', a).delayMs),
    [1000, 2000, 5000, null],
  );
  assert.equal(W.retryPlan('auth', 1).retry, false); // INVALID_APPLICATION_ID не ретраим
});

test('п.98: снапшот сессии и защита от отката счётчиков', () => {
  const snap = W.sessionSnapshot(
    {
      accountId: 424242,
      region: 'eu',
      startedAt: '2026-12-12T06:00:00.000Z',
      gameDay: '2026-12-12',
      baseBattles: 29209,
      baseWins: 18095,
      baseDamage: 53770000,
    },
    { accountId: 424242, regularBattles: 29221, wins: 18103 },
    1700100000000,
  );
  assert.equal(snap.baseBattles, 29209);
  assert.equal(snap.accountId, 424242); // DH1158D22-ZMR01 снимок несёт владельца
  assert.equal(
    W.sessionCounterGuard(snap, {
      accountId: 424242,
      regularBattles: 29221,
      wins: 18103,
      damageDealt: 53790000,
    }).ok,
    true,
  );
  assert.equal(
    W.sessionCounterGuard(snap, {
      accountId: 424242,
      regularBattles: 29000,
      wins: 18095,
      damageDealt: 53770000,
    }).reason,
    'counter-rollback',
  );
  // DH1158D22-ZMR01: чужой и немеченый снимок против меньшего аккаунта — без ложного отката
  assert.equal(
    W.sessionCounterGuard(snap, {
      accountId: 777,
      regularBattles: 100,
      wins: 50,
      damageDealt: 100000,
    }).ok,
    true,
  );
  const unlabeled = { baseBattles: 29209, baseWins: 18095, baseDamage: 53770000 };
  assert.equal(
    W.sessionCounterGuard(unlabeled, {
      accountId: 777,
      regularBattles: 100,
      wins: 50,
      damageDealt: 100000,
    }).ok,
    true,
  );
});

test('п.99: фундамент expected values — план и агрегат с порогом выборки', () => {
  const plan = W.samplingPlan({ accountIds: [1, 2, 2, 3] });
  assert.equal(plan.accounts, 3);
  assert.equal(plan.requests, 1);
  const agg = W.aggregateExpected(
    [
      { tankId: 7169, battles: 100, wins: 62, damage: 184100, frags: 110 },
      { tankId: 9745, battles: 10, wins: 6, damage: 18000, frags: 11 },
    ],
    { minBattlesPerTank: 100 },
  );
  assert.equal(agg[0].expectedDamage, 1841);
  assert.equal(agg[0].expectedWinrate, 62);
  assert.equal(agg[1].expectedDamage, null); // мало боёв — «—», не цифра
});

test('п.100: дедуп реплея по timestamp и сверка с API-diff', () => {
  assert.equal(W.replayDedupKey({ timestamp_secs: 1700003600, tankId: 7169 }), '1700003600|7169');
  assert.equal(W.reconcileReplay({ damage: 2500 }, { damage: 2500 }).ok, true);
  assert.equal(W.reconcileReplay({ damage: 2500 }, { damage: 2400 }).reason, 'damage-mismatch');
});

test('п.101/102: vehicleprofile и турниры на фикстурах', () => {
  const prof = W.parseVehicleProfile(
    {
      data: {
        7169: {
          default_profile: {
            hp: 2400,
            speed_forward: 50,
            gun: { fire_rate: 4.5, reload_time: 13.3 },
            turret: { view_range: 400 },
            engine: { power: 700 },
            weight: 68.5,
          },
          modules: { 11: { type: 'vehicleGun', name: '122 мм' } },
        },
      },
    },
    7169,
  );
  assert.equal(prof.hp, 2400);
  assert.equal(prof.modules[0].name, '122 мм');
  assert.equal(W.parseVehicleProfile({ data: {} }, 1), null);
  const tour = W.parseTournamentTeams(
    {
      data: { 596244581: [{ team_id: 5, name: 'Команда', battles: 2969, wins: 1800 }] },
    },
    596244581,
  );
  assert.equal(tour.tournamentBattles, 2969);
  // FJ03-230: data-массив не привязан к accountId — сумма не утверждается.
  assert.equal(
    W.parseTournamentTeams(
      { data: [{ team_id: 5, name: 'Команда', battles: 2969, wins: 1800 }] },
      596244581,
    ).tournamentBattles,
    null,
  );
  assert.equal(W.parseTournamentTeams({ data: [{ team_id: 5 }] }, 1).tournamentBattles, null);
});

test('п.103: battle_life_time — токен, сессия или честное «нет»', () => {
  const withToken = W.battleLifeTimeView({
    hasToken: true,
    careerBattleTime: 29209 * 300,
    careerBattles: 29209,
  });
  assert.equal(withToken.avgSec, 300);
  assert.equal(withToken.source, 'token');
  const noToken = W.battleLifeTimeView({
    hasToken: false,
    careerBattleTime: 29209 * 300,
    careerBattles: 29209,
    sessionAvgBattleTime: 280,
  });
  assert.equal(noToken.source, 'session'); // без токена карьерное не показываем
  assert.equal(W.battleLifeTimeView({ hasToken: false }).avgSec, null);
});

test('ПРЕЗ-230 ПАИ5/ПАИ6: min=0 enough по победам, флаг vs ноль счётчика', () => {
  assert.equal(
    W.aggregateExpected([{ tankId: 7, battles: 1, wins: 1 }], { minBattlesPerTank: 0 })[0].enough,
    true,
  );
  assert.equal(
    W.aggregateExpected([{ tankId: 7, battles: 10 }], { minBattlesPerTank: 0 })[0].enough,
    false,
  );
  assert.equal(W.sessionStreak([{ battles: 1, win: true, wins: 0 }]).kind, null);
});
