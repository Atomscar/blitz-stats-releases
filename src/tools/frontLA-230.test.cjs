// frontLA-230.test.cjs — пакет LA~2 (32 дефекта): известные значения
// по доменам p6/a13/a3/quests. Полный proof — hidden_files фронта LA.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createP6 } = require('../section-p6-main.js');
const { sanitizeMedals } = require('../section-p6-main-core230.js');
const a13 = require('../section-a13.js');
const a3 = require('../section-a3.js');
const quests = require('../quests.js');

function p6deps(over) {
  return Object.assign(
    {
      log: () => {},
      getStore: () => ({ account: { nickname: 'Me', account_id: 1 }, career: {}, topTanks: [] }),
      computeWn8View: () => null,
      fetchTankStats: async () => ({}),
      tankNameMap: () => ({}),
      getAverages: () => null,
      P1Features: { wn8Overall: () => ({ wn8: null }) },
      SectionP6: {
        compareModel: (_me, _opp, meNick, oppNick) => ({ me: meNick, opp: oppNick }),
        topTanksModel: (t) => t,
        validateRussianAdvice: (t) => ({ ok: true, text: t }),
      },
      gatewayUrl: () => 'https://example.invalid/ai',
      aiInstallId: async () => 'id',
      sha256Hex: () => 'h',
      postJson: async () => ({ status: 200, body: '{"advice":"ok"}' }),
    },
    over || {},
  );
}

test('LA01-07 p6: личность, 429, scrub, медали, капы', async () => {
  const store = { account: { nickname: null, account_id: null }, career: {}, topTanks: [] };
  const p6 = createP6(p6deps({ getStore: () => store }));
  const r = await p6.enrichCompare(
    { player: { nickname: 'Opp', account_id: 2, career: {} }, compare: 'OLD' },
    'k',
  );
  assert.equal(r.stale, true);
  assert.equal(r.compare, null);
  let calls = 0;
  const p429 = createP6(
    p6deps({
      postJson: async () => {
        calls++;
        return { status: 429, body: '{}' };
      },
    }),
  );
  await p429.askGatewayCoach('one');
  await p429.askGatewayCoach('two');
  assert.equal(calls, 1);
  const logs = [];
  let sentUrl = null;
  const pSec = createP6(
    p6deps({
      log: (m) => logs.push(String(m)),
      gatewayUrl: () => 'http://evil.example/ai',
      postJson: async (url) => {
        sentUrl = url;
        throw new Error('application_id=ZZSECRETZZ');
      },
    }),
  );
  await pSec.askGatewayCoach('hello');
  assert.equal(sentUrl, null);
  assert.ok(!logs.join(' ').includes('ZZSECRETZZ'));
  const m = sanitizeMedals({
    rows: [{ image: 'https://127.0.0.1/x.png' }, { image: 'https://cdn.example/x.png?token=t' }],
  });
  assert.ok(m.rows.every((row) => row.image === null));
});

test('LA08-16 a13: reconcile/confidence/дата/калибровка', () => {
  assert.notEqual(a13.reconcilePreliminary({}, { win: true }).status, 'confirmed');
  assert.notEqual(
    a13.reconcilePreliminary({ tank: 'IS-7', medals: ['Воин'] }, { win: true }).status,
    'confirmed',
  );
  assert.equal(
    a13.reconcilePreliminary(
      { win: true, damage: 2000 },
      { win: true, wins: 0, battles: 0, damage: 2000 },
    ).final.damage,
    null,
  );
  assert.equal(
    a13.buildPreliminaryEntry(
      { isResult: true, win: true, damage: 100, confidence: {} },
      '2026-12-13T00:00:00Z',
    ),
    null,
  );
  assert.equal(
    a13.buildPreliminaryEntry({ isResult: true, win: false, frags: 0 }, '2026-12-13T00:00:00Z'),
    null,
  );
  assert.equal(
    a13.buildPreliminaryEntry({ isResult: true, win: true, damage: 100 }, '2026/02/31'),
    null,
  );
  assert.equal(a13.parseTankName('!!! ???', ['--']), null);
});

test('LA17-24 a3: сторож WG, summary, аналитика, tankAverage', async () => {
  assert.equal(a3.checkWgPayload('account/info', { status: 'ok', data: null }, 1).status, 'fail');
  assert.equal(
    a3.checkWgPayload('encyclopedia/vehicles', { status: 'ok', data: {} }, null).status,
    'fail',
  );
  const s = a3.wgFieldCheckSummary([
    {
      endpoint: '@everyone\nINJ',
      status: 'ok',
      issues: [{ path: 'p', kind: 'missing', severity: 'critical' }],
      signature: {},
    },
  ]);
  assert.notEqual(s.status, 'ok');
  assert.ok(!s.detail.includes('@everyone') && !s.detail.includes('\n'));
  const c = a3.createAnalyticsClient({
    enabled: true,
    projectKey: 'k',
    send: () => new Promise(() => {}),
  });
  c.track(a3.ANALYTICS_EVENTS[0], {});
  const done = await Promise.race([
    c.flush().then(() => 'done'),
    new Promise((res) => setTimeout(() => res('hang'), 1000)),
  ]);
  assert.equal(done, 'done');
  const t = a3.tankAverage({ data: { 1: { mu: { b: 1e308, d: 1e308, w: 1e308 } } } }, 1);
  assert.equal(t, null);
});

test('LA25-32 quests: серия, процент, дубли, капы, дата', () => {
  const W = { win: true };
  const qs = quests.evaluateQuests(
    { career: {}, sessionBattles: [W, W, W, { win: true, result: 'loss', damage: 100 }, W, W] },
    {},
  );
  assert.equal(qs.find((q) => q.id === 'streak-5').done, false);
  const qs2 = quests.evaluateQuests(
    { career: { totalBattles: 50000, regularBattles: 1000, survived_battles: 2000, survival: 65 } },
    {},
  );
  assert.equal(qs2.find((q) => q.id === 'survival-60').done, false);
  const qs3 = quests.evaluateQuests(
    {
      career: {},
      sessionBattles: [
        { arenaId: 7, win: true, damage: 0 },
        { arenaId: 7, win: true, damage: 9000 },
      ],
    },
    {},
  );
  assert.equal(qs3.find((q) => q.id === 'damage-5000').progress, 9000);
  const qs4 = quests.evaluateQuests(
    { career: { totalBattles: 9007199254740991, wins: 9007199254740991 } },
    { 'battles-100': '2026-01-01 12:00:00+00:00junk' },
  );
  assert.ok(qs4.find((q) => q.id === 'wins-10000').progress <= 1000000);
  assert.equal(qs4.find((q) => q.id === 'battles-100').unlockedAt, null);
});
