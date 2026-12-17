// phase24-frontAY.test.cjs — фаза 24, фронт AY: ремонт DH1734
// LV/LW/LX (28 дефектов). Значения известные, выдуманные;
// seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

test('LV01-LV08: строгая форма знака, снимки числом, витрина без осиротевших', () => {
  const P1e = require(path.join(ROOT, 'renderer/p1-features.js'));
  const P1w = require(path.join(WEB, 'p1-features.js'));
  const GF = require(path.join(ROOT, 'renderer/game-features.js'));
  const MT = require(path.join(ROOT, 'renderer/marks-tracker230.js'));
  const tank = { tankId: 49, name: 'ТанкА', battles: 100, winrate: 50, mastery: 3 };
  for (const P1 of [P1e, P1w]) {
    const grind = P1.coachPlan({
      career: { winrate: 50 },
      topTanks: [tank],
      masteryByTank: { 49: { m: 3, at: '2026-01-01' } },
    }).grind;
    assert.equal(grind.length, 1);
  }
  assert.equal(GF.computeHallOfFame([{ ...tank, mastery: 0 }], { 49: { m: 4 } }).mastersTotal, 1);
  assert.equal(
    GF.computeHallOfFame([{ battles: 50, mastery: 4 }], {}).masters[0].name,
    'Неизвестный танк',
  );
  const prog = P1e.masteryProgress(
    { '2026-01-01': { 49: { m: 3 } }, '2026-02-01': { 49: { m: 4 } } },
    {},
  );
  assert.equal(prog.improvedCount, 1);
  const bundle = P1e.buildExportBundle({
    account: { account_id: 111, nickname: 'Тест', region: 'eu' },
    masterySnapshots: { '2026-01-01': { 49: { m: 3, at: '2026-01-01' } } },
  });
  assert.equal(bundle.masterySnapshots['2026-01-01'][49], 3);
  assert.notEqual(P1e.validateImportBundle(bundle).ok, false);
  const feed = P1e.milestones({
    career: {},
    topTanks: [
      { tankId: '049', name: 'ТанкА', mastery: 4 },
      { tank_id: 49, name: 'ТанкА', mastery: '4' },
    ],
  }).feed.filter((x) => x.kind === 'master');
  assert.equal(feed.length, 1);
  const r = MT.computeMarksTracker([{ ...tank, mastery: 4 }], { 777: { m: 4 } }, []);
  assert.equal(r.masterShare, null); // Ф31: осиротевший знак — доля неизвестна
  assert.equal(r.showcase.length, 1);
  assert.equal(r.counts.master, 2); // LB01: осиротевший знак не исчезает из counts
  assert.ok(!read(path.join(ROOT, 'main.js')).includes('? store.masteryByTank[id] :'));
  assert.ok(!read(path.join(WEB, 'web-blitz.js')).includes('? store.masteryByTank[id]'));
});

test('LW01-LW12: паритет celebrate/confetti/3d/premium', () => {
  const celExe = require(path.join(ROOT, 'celebrate.js'));
  const celWeb = require(path.join(WEB, 'celebrate.js'));
  const future = [1, 2, 3].map((i) => ({
    result: 'win',
    battles: 1,
    wins: 1,
    id: i,
    at: Date.now() + 2 * 864e5,
  }));
  assert.equal(celExe.currentWinStreak(future), 0);
  assert.equal(celWeb.currentWinStreak(future), 0);
  const dup = [1, 2, 3].map(() => ({ result: 'win', battles: 1, wins: 1, at: 't1' }));
  assert.equal(celExe.currentWinStreak(dup), 1);
  assert.equal(celWeb.currentWinStreak(dup), 1);
  assert.equal(
    read(path.join(ROOT, 'renderer/3d-effects.js')),
    read(path.join(WEB, 'assets/3d-effects.js')),
  );
  assert.ok(read(path.join(WEB, 'assets/confetti.min.js')).includes('slice(0, 4000)'));
  assert.ok(read(path.join(ROOT, 'renderer/confetti.js')).includes('DH1734-LW01'));
  assert.ok(read(path.join(ROOT, 'renderer/premium-look.js')).includes('DH1734-LW12'));
  assert.equal(
    read(path.join(ROOT, 'renderer/premium-look.js')),
    read(path.join(WEB, 'premium-look.js')),
  );
});

test('LX01-LX08: ownMeta строгая обоих деревьев, precache точные URL', () => {
  const ownExe = require(path.join(ROOT, 'renderer/own-meta230.js'));
  global.window = {};
  global.document = {
    addEventListener() {},
    querySelector() {
      return null;
    },
  };
  const webFeat = require(path.join(WEB, 'web-features.js'));
  const rows = [
    { tankId: 1, name: 'A', tier: 10, type: 'HeavyTank', battles: 100, wins: 0, winrate: 100 },
    { tankId: 2, name: 'B', tier: 10, type: 'heavyTank', battles: 100, wins: 50 },
  ];
  for (const m of [ownExe.ownMeta(rows, {}), webFeat.ownMeta(rows, {})]) {
    assert.equal(m.topTanks[0].winrate, 0);
    assert.equal(m.topTanks[1].winrate, 50);
    assert.equal(m.byType.length, 1);
  }
  const mw = read(path.join(WEB, 'functions/_middleware.js'));
  assert.ok(mw.includes('twitter:image:alt'));
  const sw = read(path.join(WEB, 'sw.js'));
  assert.ok(sw.includes("'/site.webmanifest' + q"));
  assert.ok(!read(path.join(WEB, 'buy.html')).includes('href="assets/fonts.css"'));
  const idx = read(path.join(WEB, 'index.html'));
  assert.ok(idx.includes('media="(prefers-color-scheme: light)" content="#eef1f5"')); // Ф31: светлый хром
});

test('seeded negative: заведомо ложное утверждение красное', () => {
  assert.throws(() => assert.equal(1, 2));
});
