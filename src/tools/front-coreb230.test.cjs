// front-coreb230.test.cjs — фронт B (2.3.0): core-цифры, периоды,
// танки, знаки, медали, прогноз, радар, plural. Невозможное — «—»
// (null/пропуск), lifetime не выдаётся за период, знак не понижается,
// устаревший дубль не прячет свежий тотал.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const GameCore = require('../renderer/game-features-core.js');
const GameCore2 = require('../renderer/game-features-core2.js');
const Marks = require('../renderer/marks-tracker230.js');
const P1Core3 = require('../renderer/p1-features-core3.js');
const P1Core4 = require('../renderer/p1-features-core4.js');
const P1Core5 = require('../renderer/p1-features-core5.js');
const SectionA = require('../section-a-core.js');
const Charts = require('../renderer/charts228-core.js');
const PeriodTanks = require('../period-tanks230.js');

test('COREB01-230: momentum — танк без базы не отдаёт lifetime за 7 дней', () => {
  const snap = {
    '2026-12-01': { 1: { b: 100, w: 50, d: 100000 } },
    '2026-12-08': {
      1: { b: 110, w: 55, d: 110000 },
      2: { b: 1000, w: 900, d: 2000000 },
    },
  };
  const rows = GameCore.computeTankMomentum(snap, { days: [7] }).windows[7].rows;
  assert.deepEqual(
    rows.map((r) => r.tankId),
    [1],
  );
  assert.equal(rows[0].battles, 10);
});

test('COREB02-230: зал славы — свежий дубль танка и знак не понижается картой', () => {
  const hall = GameCore2.computeHallOfFame(
    [
      { tankId: 1, name: 'A', battles: 50, wins: 25, damageTotal: 50000, mastery: 4 },
      { tankId: '01', name: 'A свежий', battles: 500, wins: 400, damageTotal: 1000000 },
      { tankId: 2, name: 'B', battles: 100, wins: 60, damageTotal: 200000, mastery: 4 },
    ],
    { '02': 0, 2: 4 },
  );
  assert.equal(hall.byBattles[0].tankId, 1);
  assert.equal(hall.byBattles[0].battles, 500);
  assert.equal(hall.byBattles[0].winrate, 80);
  assert.equal(hall.mastersTotal, 2);
  assert.ok(hall.masters.every((r) => r.mastery === 4));
});

test('COREB03-230: трекер знаков — unknown свежий и старая карта не понижают Мастера', () => {
  const r = Marks.computeMarksTracker(
    [
      { tankId: 1, name: 'A', battles: 500 },
      { tankId: 1, name: 'A', battles: 100, mastery: 4 },
      { tankId: 2, name: 'B', battles: 100, mastery: 4 },
    ],
    { 2: 0, '02': 3 },
    [],
  );
  assert.equal(r.counts.master, 2);
  assert.equal(r.counts.unknown, 0);
  assert.equal(r.counts.none, 0);
  assert.deepEqual(
    r.showcase.map((x) => [x.tankId, x.battles]),
    [
      [1, 500],
      [2, 100],
    ],
  );
});

test('COREB04-230: прогресс знаков — знак монотонно не падает, дубль даты не двоит', () => {
  const r = P1Core4.masteryProgress(
    {
      '2026-12-01': { 49: 3, '049': 4 },
      '2026-12-02': { 49: 1 },
      '2026-12-03': { 49: 2 },
    },
    { 49: 'Танк' },
  );
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].from, 4);
  assert.equal(r.rows[0].to, 4);
  assert.deepEqual(r.rows[0].timeline, [{ date: '2026-12-01', mastery: 4 }]);
});

test('COREB05-230: прогноз — свежая форма больше lifetime не питает прогноз', () => {
  const f = SectionA.forecastTopTanks(
    [{ tankId: 1, name: 'A', battles: 100, wins: 50, avgDamage: 1000 }],
    {
      careerWinrate: 50,
      todayStr: '2026-12-13',
      tankSnapshots: {
        '2026-11-13': { 1: { b: 0, w: 0 } },
        '2026-12-13': { 1: { b: 500, w: 450 } },
      },
    },
  );
  assert.equal(f.rows[0].recentBattles, 0);
  assert.equal(f.rows[0].recentWinrate, null);
  assert.equal(f.rows[0].basis, 'career-tank');
  assert.equal(f.rows[0].forecastWinrate, 50);
});

test('COREB06-230: период vs карьера — счётчики важнее готовых процентов, база regular', () => {
  const r = P1Core5.periodVsCareer(
    { hasData: true, battles: 10, wins: 0, winrate: 100, damage: 0, avgDamage: 20000 },
    {
      totalBattles: 1000,
      regularBattles: 100,
      wins: 50,
      winrate: 99,
      damageDealt: 100000,
      avgDamage: 9999,
    },
  );
  const byLabel = Object.fromEntries(r.rows.map((x) => [x.label, x]));
  // Фаза31: подпись честно называет базу regular — «Бои (обычные)».
  assert.equal(byLabel['Бои (обычные)'].period, 10);
  assert.equal(byLabel['Винрейт'].period, 0);
  assert.equal(byLabel['Винрейт'].career, 50);
  assert.equal(byLabel['Ср. урон'].period, 0);
  assert.equal(byLabel['Ср. урон'].career, 1000);
  const impossible = P1Core5.periodVsCareer(
    { hasData: true, battles: 500, wins: 250, winrate: 50 },
    { totalBattles: 1000, regularBattles: 100, wins: 50, winrate: 50 },
  );
  assert.equal(impossible.rows[0].period, null);
  assert.equal(impossible.rows[1].period, null);
});

test('COREB07-230: Performance Score — усадка по regular-выборке, не по total', () => {
  const career = { winrate: 100, avgDamage: 3000, survival: 100, accuracy: 100 };
  const byRegular = P1Core5.performanceScore({ ...career, regularBattles: 1 });
  const byTotal = P1Core5.performanceScore({
    ...career,
    totalBattles: 100,
    regularBattles: 1,
    battles: 1,
  });
  assert.equal(byTotal.score, byRegular.score);
  assert.ok(byTotal.score < 60);
});

test('COREB08-230: медали — дубль сливается, owned по канону, пустое имя не «Танк»', () => {
  const r = P1Core5.medalsCollection(
    [
      { id: 49, name: '' },
      { id: '049', name: 'Воин' },
      { id: 'warrior', name: 'Warrior', name_ru: 'Воин' },
    ],
    { '049': 3 },
  );
  // Фаза31: 'warrior' — канон той же медали 49 «Воин», а не отдельная
  // медаль: три записи сливаются в одну строку.
  assert.equal(r.total, 1);
  assert.equal(r.owned, 1);
  const numeric = r.rows.find((x) => x.id === 49);
  assert.equal(numeric.name, 'Воин');
  assert.equal(numeric.count, 3);
  assert.equal(
    r.rows.find((x) => x.id === 'warrior'),
    undefined,
  );
  const unnamed = P1Core5.medalsCollection([{ id: 7, name: '' }], {});
  assert.equal(unnamed.rows[0].name, 'Медаль #7');
});

test('COREB09-230: стабильность — битый первый дубль дня не блокирует валидный', () => {
  const daily = [{ date: '2026-12-01', battles: 10, wins: 11, winrate: 50 }];
  for (let i = 2; i <= 5; i++)
    daily.push({ date: '2026-12-0' + i, battles: 10, wins: 5, winrate: 50 });
  daily.push({ date: '2026-12-01', battles: 10, wins: 5, winrate: 50 });
  const r = P1Core5.consistency(daily);
  assert.equal(r.available, true);
  assert.equal(r.days, 5);
});

test('COREB10-230: радар — ноль боёв не рисует худшего игрока из нулей', () => {
  const pts = P1Core3.radarPoints({
    winrate: 0,
    avgDamage: 0,
    survival: 0,
    accuracy: 0,
    frags: 0,
    battles: 0,
  });
  // Фаза31: ZO08 — известные 0 боёв значение оси «Бои», а не отсутствие
  // данных; ставки без выборки по-прежнему null.
  assert.ok(
    pts.filter((p) => p.key !== 'battles').every((p) => p.value === null && p.norm === null),
  );
  assert.equal(pts.find((p) => p.key === 'battles').value, 0);
  assert.match(
    P1Core3.radarSvg(
      { winrate: 0, avgDamage: 0, survival: 0, accuracy: 0, frags: 0, battles: 0 },
      null,
    ),
    /нет данных/,
  );
});

test('COREB11-230: plural — дробное количество в русском «боя», мусор не единица', () => {
  const f = (n) => Charts.plural(n, 'бой', 'боя', 'боёв');
  assert.equal(f(1), 'бой');
  assert.equal(f(1.5), 'боя');
  assert.equal(f(11.5), 'боя');
  assert.equal(f(21.5), 'боя');
  assert.equal(f(5), 'боёв');
  assert.equal(f(true), 'боёв');
  assert.equal(f('1'), 'боёв');
  assert.equal(f(Number.NaN), 'боёв');
});

test('COREB12-230: per-tank период — устаревший current против свежего снимка не факт', () => {
  const r = PeriodTanks.perTankPeriod(
    {
      '2026-11-13': { 1: { b: 100, w: 50, d: 100000 } },
      '2026-12-13': { 1: { b: 200, w: 120, d: 240000 } },
    },
    [{ tankId: 1, name: 'A', battles: 150, wins: 80, damageTotal: 160000 }],
    30,
    '2026-12-13',
  );
  assert.deepEqual(r.rows, []);
  assert.equal(r.totalRows, 0);
});
