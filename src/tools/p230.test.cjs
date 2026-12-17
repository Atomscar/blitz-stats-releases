'use strict';
// 2.3.0 П2+П3+П6: п.7,8,12,42,69,70,73,74,76,77,78,110.
// Тесты на известные значения, запуск: node --test tools/p230.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../session230.js');
const C = require('../coach230.js');
const H = require('../health230.js');

const ROWS = [
  {
    arenaId: '1',
    result: 'win',
    damage: 2000,
    frags: 2,
    xp: 1000,
    credits: 30000,
    assisted: 500,
    blocked: 300,
    shots: 10,
    hits: 8,
    penetrations: 6,
    survived: true,
    hitpointsLeft: 500,
    durationSecs: 300,
    tankId: 10,
  },
  {
    arenaId: '2',
    result: 'loss',
    damage: 1000,
    frags: 1,
    xp: 500,
    credits: -5000,
    assisted: 100,
    blocked: 900,
    shots: 5,
    hits: 3,
    penetrations: 2,
    survived: false,
    hitpointsLeft: 0,
    durationSecs: 200,
    tankId: 10,
  },
  {
    arenaId: '3',
    result: 'win',
    damage: 3000,
    frags: 3,
    xp: 1500,
    credits: 40000,
    assisted: null,
    blocked: 0,
    shots: 12,
    hits: 10,
    penetrations: 9,
    survived: true,
    hitpointsLeft: 100,
    durationSecs: 400,
    tankId: 20,
  },
];

test('п.7 сводка сессии одним объектом: известные суммы и coverage', () => {
  const s = S.replaySessionSummary(ROWS);
  assert.equal(s.battles, 3);
  assert.equal(s.wins, 2);
  assert.equal(s.winrate, 66.67);
  assert.equal(s.fields.damage.total, 6000);
  assert.equal(s.fields.damage.avg, 2000);
  assert.equal(s.assist.total, 600);
  assert.equal(s.assist.known, 2); // null не стал нулём
  assert.equal(s.assist.coverage, 0.667);
  assert.equal(s.block.total, 1200);
  assert.equal(s.fields.xp.total, 3000);
  assert.equal(s.survival, 66.67);
  assert.equal(s.byTank[0].tankId, 10);
  assert.equal(s.byTank[0].winrate, 50);
});

test('п.42 экономика: без расходов прибыль null, с полными — точная', () => {
  const noExp = S.replaySessionSummary(ROWS);
  assert.equal(noExp.economy.grossCredits, 65000);
  assert.equal(noExp.economy.netCredits, null);
  assert.equal(noExp.economy.complete, false);
  const withExp = S.replaySessionSummary(
    ROWS.map((r) =>
      Object.assign({}, r, {
        repairCost: 5000,
        ammoCost: 1000,
        creditsSpent: 0,
        consumablesCost: 0,
      }),
    ),
  );
  assert.equal(withExp.economy.expenses, 18000);
  assert.equal(withExp.economy.netCredits, 47000);
  assert.equal(withExp.economy.netPerBattle, 15666.7);
});

test('п.110 карантин: невозможное с причиной, рекорд не прячется', () => {
  const bad = [
    { arenaId: 'a', result: 'win', damage: -5 },
    { arenaId: 'b', result: 'win', shots: 3, hits: 5 },
    { arenaId: 'c', result: 'win', survived: true, hitpointsLeft: 0 },
    { arenaId: 'd', result: 'win', damage: 12000, frags: 7 }, // рекорд — чист
    { arenaId: 'd', result: 'loss', damage: 10 }, // дубль с другим итогом
    { arenaId: 'd', result: 'win', damage: 12000 }, // обычный дубль
  ];
  const q = S.quarantineBattles(bad, { nowMs: 1700000000000 });
  // Ф31: спорный id карантинится целиком, порядок не решает (DH1719-LQ01):
  // рекордная копия того же arenaId не прячется и не побеждает молча.
  assert.equal(q.clean.length, 0);
  assert.equal(q.quarantined.length, 6);
  assert.equal(q.duplicates, 0);
  assert.deepEqual(
    q.quarantined.map((x) => x.reasons[0].code),
    [
      'negative',
      'hitsGtShots',
      'survivedHp0',
      'dupConflictFields',
      'dupConflict',
      'dupConflictFields',
    ],
  );
  // Рекорд сам по себе чист.
  assert.equal(S.quarantineBattles([bad[3]], { nowMs: 1700000000000 }).clean[0].damage, 12000);
  assert.ok(q.quarantined[0].reasons[0].reason.length > 0);
  const s = S.replaySessionSummary(bad, { nowMs: 1700000000000 });
  assert.equal(s.battles, 0);
  assert.equal(s.quarantined.length, 6);
});

test('п.8 API↔реплей: противоречия, api-gap знака, неизвестное не тревога', () => {
  const ok = S.apiVsReplay({ battles: 3, wins: 2, damage: 6050, xp: 3000 }, ROWS);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.contradictions, []);
  const bad = S.apiVsReplay({ battles: 4, wins: 2, damage: 9000 }, ROWS);
  assert.equal(bad.ok, false);
  assert.deepEqual(
    bad.contradictions.map((c) => c.field),
    ['battles', 'damage'],
  );
  assert.deepEqual(bad.unknown, ['xp']);
  const gap = S.apiVsReplay({ battles: 3, wins: 2, masteryByTank: { 10: 0, 20: 4 } }, ROWS, {
    replayMastery: { 10: 4, 20: 3 },
  });
  assert.equal(gap.contradictions[0].severity, 'api-gap');
  assert.equal(gap.contradictions[1].severity, 'high');
  assert.equal(gap.ok, false); // high есть; чистый api-gap ok=true:
  const onlyGap = S.apiVsReplay({ masteryByTank: { 10: 0 } }, ROWS, { replayMastery: { 10: 4 } });
  assert.equal(onlyGap.ok, true);
});

test('п.12 анти-тильт: серия, перерыв по разрыву, цели', () => {
  const t0 = 1700000000000;
  const losses = [0, 1, 2].map((i) => ({ win: false, damage: 800, ts: t0 + i * 600000 }));
  const tilt = C.sessionPlan(losses, { battles: 10 });
  assert.equal(tilt.lossStreak, 3);
  assert.equal(tilt.action, 'break');
  const withGap = C.sessionPlan(
    [
      { win: false, ts: t0 },
      { win: false, ts: t0 + 600000 },
      { win: true, ts: t0 + 600000 + 20 * 60000 },
    ],
    {},
  );
  assert.equal(withGap.sinceBreak, 1);
  assert.equal(withGap.action, 'continue');
  const done = C.sessionPlan(
    [
      { win: true, damage: 2000 },
      { win: true, damage: 2000 },
    ],
    { battles: 2, winrate: 50, avgDamage: 1500 },
  );
  assert.equal(done.action, 'goal-done');
  assert.ok(done.goals.every((g) => g.done));
});

test('п.69 типы боёв: известные правила и кластеры', () => {
  assert.equal(C.classifyBattle({ damage: 3000, result: 'win', frags: 3 }, 1800), 'carry');
  assert.equal(C.classifyBattle({ damage: 500, assisted: 900 }, 1800), 'support');
  assert.equal(C.classifyBattle({ damage: 800, blocked: 1500 }, 1800), 'anchor');
  assert.equal(C.classifyBattle({ damage: 400, result: 'loss' }, 1800), 'collapse');
  assert.equal(C.classifyBattle({ damage: 1800, result: 'win' }, 1800), 'solid');
  assert.equal(C.classifyBattle({ damage: 1800 }, null), 'unknown');
  const cl = C.clusterBattles(ROWS, 2000);
  assert.equal(
    cl.reduce((s, x) => s + x.battles, 0),
    3,
  );
  assert.equal(cl.find((x) => x.type === 'carry').battles, 1);
  assert.equal(cl.find((x) => x.type === 'quiet').battles, 1);
});

test('п.70 BH: q-значения на известном примере', () => {
  // p=[0.01,0.04,0.03,0.005], m=4 -> q=[0.02,0.04,0.04,0.02]
  assert.deepEqual(C.bhAdjusted([0.01, 0.04, 0.03, 0.005]), [0.02, 0.04, 0.04, 0.02]);
  assert.deepEqual(C.bhAdjusted([0.03]), [0.03]); // одно сравнение не меняется
  assert.equal(C.bhAdjusted([2]), null);
  const v = C.significanceVerdicts(
    [
      { label: 'a', p: 0.001 },
      { label: 'b', p: 0.4 },
    ],
    0.05,
  );
  assert.equal(v[0].significant, true);
  assert.equal(v[1].significant, false);
});

test('п.73 дрейф схемы WG: пропажа/тип — тревога, новое поле — заметка', () => {
  const base = H.schemaFingerprint({ battles: 10, wins: 6, nickname: 'x' });
  assert.deepEqual(base, { battles: 'number', nickname: 'string', wins: 'number' });
  assert.equal(H.wgSchemaDrift(base, { battles: 11, wins: 7, nickname: 'x' }).level, 'ok');
  assert.equal(
    H.wgSchemaDrift(base, { battles: 11, wins: 7, nickname: 'x', extra: 1 }).level,
    'note',
  );
  const alarm = H.wgSchemaDrift(base, { battles: '11', nickname: 'x' });
  assert.equal(alarm.level, 'alarm');
  assert.deepEqual(alarm.missing, ['wins']);
  assert.equal(alarm.typeChanged[0].field, 'battles');
  assert.equal(H.wgSchemaDrift(base, { battles: null, wins: 1, nickname: 'x' }).level, 'note');
});

test('п.74 миграции: цепочка, одноразовость, откат при падении', () => {
  const migs = [
    { from: 1, to: 2, apply: (s) => Object.assign(s, { b: 2 }) },
    { from: 2, to: 3, apply: (s) => Object.assign(s, { c: 3 }) },
  ];
  const store = { schemaVersion: 1, a: 1 };
  const r = H.planMigration(store, 3, migs);
  assert.equal(r.ok, true);
  assert.equal(r.store.schemaVersion, 3);
  assert.equal(r.store.c, 3);
  assert.equal(store.c, undefined); // исходный не тронут
  assert.ok(r.backup.json.includes('"schemaVersion":1'));
  assert.equal(H.planMigration(r.store, 3, migs).migrated, false);
  const boom = H.planMigration(store, 2, [
    {
      from: 1,
      to: 2,
      apply: () => {
        throw new Error('boom');
      },
    },
  ]);
  assert.equal(boom.ok, false);
  assert.equal(boom.store, store); // откат — исходный целиком
  assert.ok(boom.reason.includes('boom'));
  assert.equal(H.planMigration(store, 5, migs).ok, false); // нет цепочки до 5
  assert.deepEqual(
    H.validateStoreShape({ a: 'x' }, { required: { a: 'number', b: 'string' } }).errors.length,
    2,
  );
});

test('п.76 лестница самовосстановления: порядок, кап, give-up', () => {
  // Ф31: ни одного явного флага — состояние не доказано, не «всё здорово» (DH0106D17-ZLN46).
  assert.equal(H.selfHealNext({}).action, 'give-up');
  assert.equal(H.selfHealNext({ cacheBroken: false, widgetDead: false }).action, 'none');
  assert.equal(H.selfHealNext({ cacheBroken: true, widgetDead: true }).action, 'rebuild-cache');
  assert.equal(
    H.selfHealNext({ cacheBroken: true, widgetDead: true, attempts: { 'rebuild-cache': 3 } })
      .action,
    'widget-recreate',
  );
  assert.equal(
    H.selfHealNext({ cacheBroken: true, attempts: { 'rebuild-cache': 3 } }).action,
    'give-up',
  );
});

test('п.77 история здоровья: день-дедуп, кап, тренд', () => {
  const fmtDay = (d) =>
    String(d.getFullYear()).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0');
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  let hist = [];
  // Ф31: ok без checks — warn (DH0106D17-ZLN19); доказанный ok несёт checks.
  hist = H.healthHistoryAppend(hist, {
    day: fmtDay(yesterday),
    status: 'ok',
    checks: { files: 'ok' },
  });
  hist = H.healthHistoryAppend(hist, { day: fmtDay(today), status: 'warn' });
  hist = H.healthHistoryAppend(hist, { day: fmtDay(today), status: 'ok', checks: { files: 'ok' } });
  hist = H.healthHistoryAppend(hist, { day: 'bad', status: 'ok' });
  assert.equal(hist.length, 2);
  const trend = H.healthTrend(hist);
  assert.equal(trend.counts.ok, 2);
  assert.equal(trend.streakOkDays, 2);
  assert.equal(H.healthTrend([]), null);
});

test('п.78 неизвестные теги: счётчик, топ, версии', () => {
  const st = H.unknownTagStats([
    { gameVersion: '11.0', unknownTags: [42, 42, 7] },
    { gameVersion: '11.1', unknownTags: [42] },
    { gameVersion: '11.1', unknownTags: [] },
    {},
  ]);
  assert.equal(st.replays, 4);
  assert.equal(st.withUnknown, 2);
  assert.equal(st.rate, 0.5);
  // ПDI2-230 DI12: дубль тега в одном реплее считается один раз.
  assert.deepEqual(st.top[0], { tag: '42', count: 2 });
  assert.equal(st.byVersion['11.0'], 1);
  assert.equal(H.unknownTagStats([]).rate, null);
  // ПРЕЗ-230 (AI22): числовой тег — реальный protobuf field number;
  // мусор (null/undefined/объект/0/отрицательный/дробь) отбрасывается.
  const garbage = H.unknownTagStats([
    { gameVersion: '11.2', unknownTags: [123, null, undefined, {}, 0, -1, 1.5] },
    null,
  ]);
  assert.equal(garbage.replays, 1);
  assert.equal(garbage.totalTags, 1);
  assert.deepEqual(garbage.top, [{ tag: '123', count: 1 }]);
});

test('ПМУТ230 K3/K5: границы coach ровно на пороге', () => {
  // K3: ratio ровно 0.4 при поражении — quiet, не collapse.
  assert.equal(C.classifyBattle({ damage: 400, win: false }, 1000), 'quiet');
  assert.equal(C.classifyBattle({ damage: 399, win: false }, 1000), 'collapse');
  // K5: q ровно на уровне — значимо, и текст согласован с флагом.
  const v = C.significanceVerdicts([{ p: 0.05 }], 0.05)[0];
  assert.equal(v.q, 0.05);
  assert.equal(v.significant, true);
  assert.match(v.verdict, /^значимо/);
});
