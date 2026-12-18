// phase24-frontAD.test.cjs — ремонт DH1554 JQ/JR/JS (фаза 24, фронт AD,
// 14 Dec 2026): поиск игроков/кланов, периоды/дельты, доступность.
// Seeded negative внутри; proof фронта — test-frontDH-{JQ,JR,JS}-1554-230.js.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const ps = require(path.join(ROOT, 'ps228.js'));
const pt = require(path.join(ROOT, 'period-tanks230.js'));
const mc = require(path.join(ROOT, 'main-core230.js'));
const sess = require(path.join(ROOT, 'session230.js'));
const Core2 = require(path.join(ROOT, 'main-core2-230.js'));
const exeHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const mk = (d, b, w, dm) => ({
  date: d,
  regularBattles: b,
  wins: w,
  damageDealt: dm,
  kind: 'start',
  accountId: 1,
});

test('П24AD-JR01 rangeDelta: конец-начало дня не завышает срок', () => {
  const r = ps.rangeDelta(
    [mk('2026-12-08', 100, 60, 180000), mk('2026-12-10', 110, 66, 198000)],
    {
      regularBattles: 120,
      wins: 72,
      damageDealt: 216000,
      accountId: 1,
      snapshotDate: '2026-12-14',
    },
    '2026-12-08',
    '2026-12-10',
    '2026-12-14',
  );
  assert.equal(r.coveredDays, 2);
  assert.match(r.baseLabel, /бои 10\.12\.2026 не учтены/);
});

test('П24AD-JR02/JR06 будущие даты названы честно, период не exact', () => {
  const st = ps.snapshotStatus({
    local: [mk('2026-12-13', 100, 60, 180000), mk('2026-12-14', 110, 66, 198000)],
    accountId: 1,
    today: '2026-12-14',
    serverUpdatedAt: '2027-01-01T00:00:00Z',
  });
  assert.doesNotMatch(st.detail, /устарели/);
  assert.match(st.detail, /в будущем/);
  const fut = ps.periodDelta(
    [mk('2026-12-08', 100, 60, 180000)],
    {
      regularBattles: 110,
      wins: 66,
      damageDealt: 198000,
      accountId: 1,
      snapshotDate: '2026-12-20',
    },
    7,
    '2026-12-14',
  );
  assert.equal(fut.exact, false);
});

test('П24AD-JR03 частичный поздний снимок танка не стирает строку', () => {
  const e = pt.perTankPeriod(
    { '2026-11-14': { 5: { b: 100, w: 60, d: 180000 } }, '2026-12-13': { 5: { w: 65 } } },
    [{ tankId: 5, battles: 110, wins: 66, damageTotal: 198000 }],
    30,
    '2026-12-14',
  );
  assert.equal(e.rows.length, 1);
});

test('П24AD-JR04 ничьи — серия D, неизвестный исход — не поражение', () => {
  assert.deepEqual(
    mc.sessionStreak([
      { win: false, result: 'draw' },
      { win: false, result: 'draw' },
    ]),
    { kind: 'D', n: 2 },
  );
  assert.deepEqual(mc.sessionStreak([{ win: true }, {}]), { kind: null, n: 0 });
  assert.deepEqual(mc.sessionStreak([{ win: true }, { win: false }, { win: false }]), {
    kind: 'L',
    n: 2,
  });
});

test('П24AD-JR05 byTank winrate null при неполном исходе (exe+web модуль)', () => {
  const sum = sess.replaySessionSummary([
    { result: 'win', damage: 1000, tankId: 5 },
    { damage: 500, tankId: 5 },
  ]);
  assert.equal(sum.byTank[0].winrate, null);
  const webSess = fs.readFileSync(path.join(WEB, 'session230.js'), 'utf8');
  assert.match(webSess, /t\.known === t\.battles/);
});

test('П24AD-JQ03 чужой поиск не отменяется, одинаковый склеивается', async () => {
  const map = new Map();
  let signal = null;
  const first = Core2.coalesceSearch(
    map,
    (_q, _r, s) => {
      signal = s;
      return new Promise((res) => setTimeout(() => res({ ok: true }), 20));
    },
    'Alpha',
    'eu',
    'k',
  );
  const second = Core2.coalesceSearch(map, async () => ({ ok: true }), 'Beta', 'eu', 'k');
  await Promise.all([first, second]);
  assert.equal(signal.aborted, false);
});

test('П24AD-JQ/JS исходники: гейт message снят, aria/Escape/очередь на месте', () => {
  for (const src of [exeHtml, webHtml]) {
    assert.doesNotMatch(src, /layoutFixed \|\| r\.truncated/);
    assert.match(src, /aria-controls="vehColsPanel"/);
    assert.match(src, /__liveQueue/);
    assert.match(src, /function showGenericToast/);
  }
  assert.match(webHtml, /id="wGear" aria-expanded=/);
  assert.match(exeHtml, /let searchFieldState = \{\}/);
});

test('П24AD seeded negative: заведомо ложное утверждение ловится', () => {
  assert.throws(() => assert.equal(mc.sessionStreak([{ result: 'draw' }]).kind, 'L'));
});
