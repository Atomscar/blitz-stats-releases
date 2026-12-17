// stats230.test.cjs — ПАН1/ПР1/ПИ1/ПКОН1-4 числовая часть (2.3.0):
// известные значения, невозможное — null («—»), мусор не бросает и
// не отдаёт NaN/Infinity. Запуск: node --test tools/stats230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../stats230.js');

test('ПАН1 describeStats: известные значения, пусто — null', () => {
  const d = S.describeStats([1, 2, 3, 4]);
  assert.deepEqual(
    [d.n, d.mean, d.median, d.q1, d.q3, d.min, d.max],
    [4, 2.5, 2.5, 1.75, 3.25, 1, 4],
  );
  assert.equal(d.stdev, 1.291);
  assert.equal(d.mad, 1);
  assert.equal(S.describeStats([]).mean, null);
  assert.equal(S.describeStats([NaN, Infinity, '5', null]).n, 0);
  assert.equal(S.describeStats([7]).stdev, null);
});

test('ПАН1 peltEras: сдвиг 0->10 найден, константа и короткий ряд — честно', () => {
  const xs = [...Array(10).fill(0), ...Array(10).fill(10)];
  const r = S.peltEras(xs);
  assert.equal(r.ok, true);
  assert.deepEqual(r.changepoints, [10]);
  assert.deepEqual(
    r.eras.map((e) => e.mean),
    [0, 10],
  );
  const flat = S.peltEras(Array(20).fill(5));
  assert.deepEqual(flat.changepoints, []);
  assert.equal(flat.eras[0].mean, 5);
  assert.equal(S.peltEras([1, 2, 3]).ok, false);
  assert.equal(S.peltEras(null).ok, false);
});

test('ПР1 bootstrapMastery: константа даёт 100/0%, детерминирован', () => {
  const xs = Array(20).fill(1000);
  assert.equal(S.bootstrapMastery(xs, 900, 10).probPct, 100);
  assert.equal(S.bootstrapMastery(xs, 1100, 10).probPct, 0);
  const a = S.bootstrapMastery([800, 900, 1000, 1100, 1200, 850, 950, 1050, 1150, 1000], 1000, 20);
  const b = S.bootstrapMastery([800, 900, 1000, 1100, 1200, 850, 950, 1050, 1150, 1000], 1000, 20);
  assert.deepEqual(a, b);
  assert.ok(a.ciLow < 1000 && a.ciHigh > 1000);
  assert.equal(S.bootstrapMastery([1, 2], 100, 10).probPct, null);
  assert.equal(S.bootstrapMastery(xs, NaN, 10).ok, false);
});

test('ПКОН2 battleIndex: известные значения, нет базы — null', () => {
  assert.equal(
    S.battleIndex({ damage: 2000, frags: 5, win: true, survived: true }, 1000).index,
    100,
  );
  assert.equal(
    S.battleIndex({ damage: 1000, frags: 0, win: false, survived: false }, 1000).index,
    25,
  );
  // Без фрагов/выживания перенормировка: (25+15)/65 = 61.54.
  assert.equal(S.battleIndex({ damage: 1000, win: true }, 1000).index, 61.54);
  assert.equal(S.battleIndex({ damage: 1000, win: true }, 0).index, null);
  assert.equal(S.battleIndex({ damage: 1e308, win: true }, 1000).ok, false);
});

test('ПКОН1 карты/режимы и архив сессий: известные значения', () => {
  const rows = [
    { map: 'Химки', mode: 'Случайный', win: true, damage: 2000 },
    { map: 'Химки', mode: 'Случайный', win: false, damage: 1000 },
    { map: 'Химки', mode: 'Случайный', win: true, damage: 1500 }, // CA05-230: винрейт от 3 боёв
    { map: '', mode: null, win: true, damage: 'много' },
  ];
  const r = S.mapsModesBreakdown(rows);
  assert.deepEqual(r.maps.groups, [
    {
      name: 'Химки',
      battles: 3,
      winrate: 66.67,
      knownOutcomes: 3,
      damageKnown: 3,
      avgDamage: 1500,
    },
  ]); // DH1719-LQ03 покрытие в группе
  assert.equal(r.maps.unknown, 0); // П29RV29-RV02 damage:'много' — аномальный бой вне карт и unknown, как карантин
  const arc = S.sessionArchiveSummary([
    { battles: 20, wins: 14, at: '2026-12-12' },
    { battles: 10, wins: 4 },
    { battles: 'x', wins: 1 },
  ]);
  assert.equal(arc.battles, 30);
  assert.equal(arc.winrate, 60);
  assert.equal(arc.best.winrate, 70);
  assert.equal(S.sessionArchiveSummary([]).winrate, null);
});

test('ПКОН2 скрим и ПКОН4 турниры: известные значения, мусор — null', () => {
  const scrim = S.scrimSummary([
    { win: true, map: 'А' },
    { win: true, map: 'А' },
    { win: false, map: 'Б' },
    { result: 'draw', map: 'Б' },
    { win: true, map: 'Б' },
  ]);
  assert.deepEqual(
    [scrim.wins, scrim.losses, scrim.draws, scrim.winrate, scrim.bestWinStreak],
    [3, 1, 1, 60, 2], // DH1349-HU01: ничья в знаменателе, 3/5
  );
  const tour = S.tournamentSummary([
    { name: 'Кубок', place: 2, battles: 10, wins: 7 },
    { name: null, place: 'x', battles: 5, wins: 9 },
  ]);
  assert.equal(tour.podiums, 1);
  assert.equal(tour.bestPlace, 2);
  assert.equal(tour.items[0].winrate, 70);
  assert.equal(tour.items[1].place, null);
  assert.equal(tour.items[1].winrate, null); // wins > battles — невозможно
});

test('ПКОН3 журнал ТТХ: дельты в %, добавленное/убранное — null', () => {
  const j = S.specChangeJournal(
    { hp: 2000, speed: 50, old: 1 },
    { hp: 2200, speed: 50, view: 260 },
  );
  assert.equal(j.changed, 3);
  assert.equal(j.changes.find((c) => c.field === 'hp').deltaPct, 10);
  assert.equal(j.changes.find((c) => c.field === 'view').before, null);
  assert.equal(j.changes.find((c) => c.field === 'old').after, null);
  assert.equal(S.specChangeJournal(null, null).changed, 0);
});

test('ПИ1 офлайн-судья и autoeval: заземлённые цифры проходят, выдуманные — нет', () => {
  const ok = S.judgeAdviceOffline(
    'Сессия 61.95% при уроне 1841: держи дистанцию и целься в слабые зоны.',
    [61.95, 1841],
  );
  assert.equal(ok.pass, true);
  assert.equal(ok.score, 100);
  const bad = S.judgeAdviceOffline(
    '**Винрейт 99%**, урон NaN — играй как всегда, всё отлично.',
    [61.95],
  );
  assert.equal(bad.pass, false);
  assert.ok(bad.ungrounded.includes('99'));
  const sum = S.autoevalSummary([
    {
      name: 'хороший',
      text: 'Урон 1841 выше среднего: держи дистанцию и добивай подбитых.',
      facts: [1841],
    },
    { name: 'плохой', text: 'Винрейт 99% гарантирую, играй смело всегда.', facts: [] },
  ]);
  assert.equal(sum.n, 2);
  assert.equal(sum.passRate, 50);
  assert.deepEqual(sum.failed, ['плохой']);
  assert.equal(S.autoevalSummary([]).passRate, null);
});

test('ПФАЗ230: мусор на входе всех функций — без throw и NaN/Infinity', () => {
  const G = [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    1e308,
    '50',
    true,
    [],
    {},
    [1e308],
    { damage: 1e308 },
  ];
  const scan = (v) => {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), 'нефинитное число наружу');
    else if (typeof v === 'string')
      assert.ok(!/\bNaN\b|Infinity/.test(v), 'NaN/Infinity в строке: ' + v);
    else if (v && typeof v === 'object') Object.values(v).forEach(scan);
  };
  for (const g of G) {
    scan(S.describeStats(g));
    scan(S.peltEras(g));
    scan(S.bootstrapMastery(g, g, g));
    scan(S.battleIndex(g, g));
    scan(S.mapsModesBreakdown(g));
    scan(S.sessionArchiveSummary(g));
    scan(S.scrimSummary(g));
    scan(S.tournamentSummary(g));
    scan(S.specChangeJournal(g, g));
    scan(S.judgeAdviceOffline(g, g));
    scan(S.autoevalSummary(g));
  }
});

test('проводка: stats230 в build.files, wiring отдаёт эпохи и индекс', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('stats230.js'), 'stats230.js в build.files');
  const wiring = fs.readFileSync(path.join(__dirname, '..', 'wiring230.js'), 'utf8');
  assert.ok(wiring.includes("require('./stats230.js')"));
  assert.ok(wiring.includes('damageEras') && wiring.includes('lastBattleIndex'));
});
