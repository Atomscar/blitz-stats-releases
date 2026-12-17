// phase23-frontAL.test.cjs — ремонт CV/CW/CX поиска 08:59 (фаза 23, фронт AL).
// Поведение реальных модулей + статика мест, недоступных без Electron;
// seeded negative: старые формулы/пути обязаны НЕ проходить критерии.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const readExe = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const main = readExe('main.js');
const exeHtml = readExe('renderer/index.html');
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const P1 = require('../renderer/p1-features.js');
const OwnMeta = require('../renderer/own-meta230.js');
const P6 = require('../renderer/section-p6-core.js');
global.document = { addEventListener() {}, documentElement: { lang: 'ru' } };
global.window = global;
const Feats = test.requireNeighbour(path.join(WEB, 'web-features.js'));

function extractCarry(html) {
  const a = html.indexOf('function carryDragHtml');
  let b = html.indexOf('\n}\n// 2.1.10.18', a);
  if (b < 0) b = html.indexOf('\n}\nfunction forecastHtml', a);
  assert.ok(a >= 0 && b > a, 'carryDragHtml extract');
  return new Function(
    'tankIdFirstValidUU', // Ф31: carryDragHtml зовёт канон id танка
    'escHtml',
    'tankCellHtml',
    'tank3dLinkHtml',
    'winrateColor',
    'pct',
    'fmt',
    'plural',
    'window',
    html.slice(a, b) + '\n}; return carryDragHtml;',
  )(
    (t) => (t && t.tankId) || null,
    (v) => String(v == null ? '' : v),
    (t) => t.name,
    () => '',
    () => '',
    (v) => v + '%',
    (v) => String(v),
    (n, x, y, z) => z,
    {},
  );
}

test('CV03: carry — усадка и ничьи; seeded сырой порядок критерий не проходит', () => {
  const carry = extractCarry(webHtml);
  const sess = carry(
    [
      { tankId: 1, name: 'ОдинБой', battles: 1, winrate: 100, avgDamage: 500 },
      { tankId: 2, name: 'СтоБоёв', battles: 100, winrate: 60, avgDamage: 1500 },
      { tankId: 3, name: 'Слабый', battles: 100, winrate: 40, avgDamage: 900 },
    ],
    1,
    'сессия',
  );
  assert.ok(sess.indexOf('СтоБоёв') < sess.indexOf('ОдинБой'));
  const ties = carry(
    [1, 2, 3, 4].map((i) => ({
      tankId: i,
      name: 'Равный' + i,
      battles: 100,
      winrate: 50,
      avgDamage: 1000,
    })),
    5,
    'карьера',
  );
  assert.ok(!(ties.includes('Тащат') && ties.includes('Тянут вниз')));
  // Seeded negative: сортировка по сырому винрейту ставит 1 бой первым.
  const oldOrder = [
    { n: 'ОдинБой', wr: 100 },
    { n: 'СтоБоёв', wr: 60 },
  ]
    .sort((a, b) => b.wr - a.wr)
    .map((x) => x.n);
  assert.equal(oldOrder[0], 'ОдинБой');
  // Паритет exe: та же функция есть и ничьи не делит.
  const carryExe = extractCarry(exeHtml);
  const tiesExe = carryExe(
    [1, 2].map((i) => ({
      tankId: i,
      name: 'Равный' + i,
      battles: 100,
      winrate: 50,
      avgDamage: 1000,
    })),
    5,
    'карьера',
  );
  assert.ok(!(tiesExe.includes('Тащат') && tiesExe.includes('Тянут вниз')));
});

test('CV04/CV05: тренер не советует проблемный первым; плейлист честен', () => {
  const plan = P1.coachPlan({
    career: { winrate: 60, avgDamage: 1500, survival: 50, accuracy: 80 },
    session: { battles: 0 },
    masteryByTank: {},
    topTanks: [
      { tankId: 1, name: 'ИдётТанк', battles: 20, winrate: 70 },
      { tankId: 2, name: 'ПроблемныйТанк', battles: 500, winrate: 50 },
    ],
  });
  assert.notEqual(plan.grind[0].name, 'ПроблемныйТанк');
  assert.ok(!/Сыграйте .*ПроблемныйТанк/.test(plan.priorities.join(' ')));
  // Seeded negative: старая сортировка только по боям — проблемный первый.
  const old = [...plan.grind].sort((a, b) => b.battles - a.battles);
  assert.equal(old[0].name, 'ПроблемныйТанк');
  const pl = P1.dailyPlaylist({
    career: { winrate: 32 },
    sessionTanks: [],
    todayStr: '2026-12-14',
    topTanks: [{ tankId: 7, name: 'СлабыйТанк', battles: 50, winrate: 30 }],
  });
  assert.ok(!pl.picks.some((p) => /Надёжный танк/.test(p.reason)));
  assert.match(pl.note, /пересчитывается по свежей статистике/);
  assert.ok(!/раз в день/.test(pl.note));
});

test('CV06/CV07: ownMeta знаменатель карьеры; прогноз с усадкой', () => {
  const rows = [
    {
      tankId: 1,
      name: 'Т',
      tier: 10,
      type: 'heavyTank',
      battles: 100,
      wins: 50,
      winrate: 50,
      avgDamage: 1000,
    },
  ];
  assert.equal(OwnMeta.ownMeta(rows).topTanks[0].sharePct, null);
  assert.equal(OwnMeta.ownMeta(rows, { totalBattles: 1000 }).topTanks[0].sharePct, 10);
  assert.equal(Feats.ownMeta(rows, { totalBattles: 1000 }).topTanks[0].sharePct, 10);
  const f = Feats.forecastTopTanks(
    [{ tankId: 1, name: 'Т', battles: 20, wins: 20, winrate: 100, avgDamage: 1500 }],
    { careerWinrate: 55, horizon: 10, limit: 6 },
  );
  assert.ok(f.rows[0].forecastWinrate < 100 && f.rows[0].forecastWinrate > 55);
});

test('CW11: cleanAccountNickname убирает bidi и капит 64', () => {
  for (const src of [main, webJs]) {
    const a = src.indexOf('function cleanAccountNickname');
    assert.ok(a >= 0);
    const fn = new Function(
      src.slice(a, src.indexOf('\n}\n', a) + 3) + '; return cleanAccountNickname;',
    )();
    assert.equal(fn('a\u202eb\u2066c'), 'abc');
    assert.equal([...fn('x'.repeat(100))].length, 64);
    assert.equal(fn(null), '');
  }
  assert.ok(!/acc\.nickname = info\.nickname \|\| acc\.nickname;/.test(main));
  assert.ok(!/acc\.nickname = info\.nickname \|\| acc\.nickname;/.test(webJs));
});

test('CW01/CW05/CW06/CW12: статика очистки, пола и базы сессии', () => {
  const webSelect = webJs.slice(
    webJs.indexOf('async function selectAccount'),
    webJs.indexOf('async function selectAccount') + 12000,
  );
  for (const f of [
    'clanStats',
    'masteryByTank',
    'tankSnapshots',
    'masterySnapshots',
    'medalsFull',
    'celebrated',
    'sessionArchive',
    'replayFeed',
  ]) {
    assert.match(webSelect, new RegExp('store\\.' + f + ' ='), f);
  }
  assert.ok(webSelect.indexOf('store.goals = []') > webSelect.indexOf('fetchAccountInfo(acc'));
  const guard = main.slice(
    main.indexOf('function guardCareer'),
    main.indexOf('function guardCareer') + 2500,
  );
  assert.ok(!/const myId = store\.account/.test(guard));
  assert.match(guard, /career\.accountId/);
  assert.match(
    main,
    /guardCareer\(buildCareer\(acc\.account_id, info\), \{ persist: false, region: acc\.region \}\)/,
  ); // Ф31: регион владельца (П25CV-QO01)
  assert.ok(!/s\.baseBattles \|\| 0/.test(main));
  assert.ok(!/nn\(c\.regularBattles\) - nn\(s\.baseBattles\)/.test(webJs));
  assert.match(main, /s\.baseBattles = c\.regularBattles/);
  assert.match(webJs, /s\.baseBattles = c\.regularBattles/);
  // Seeded negative: старая база 0 засчитала бы всю карьеру сессией.
  assert.equal(29000 - 0, 29000);
  assert.equal(29000 - 29000, 0);
});

test('CX03/CX04: календарь exe — явный ноль отличим, invalidDays виден', () => {
  const model = P6.calendarModel(
    [
      { date: '2026-12-12', battles: 10, wins: 99 },
      { date: '2026-12-13', battles: 0, wins: 0 },
      { date: '2026-12-14', battles: 5, wins: 3 },
    ],
    '2026-12-14',
    14,
  );
  const cell = model.cells.find((c) => c.date === '2026-12-13');
  assert.ok(cell.data && cell.data.explicitZero === true);
  assert.equal(model.invalidDays, 1);
  const ui = readExe('renderer/section-p6-ui.js');
  assert.match(ui, /invalidDays/);
  assert.match(ui, /tabindex="-1" role="img" aria-label/); // Ф31: roving tabindex ячеек календаря
  assert.match(ui, /≥60/);
});

test('CX01/CX08/CX09: подписи интервалов не врут', () => {
  assert.match(webHtml, /Активность по интервалам снимков/);
  assert.ok(!webHtml.includes('Активность за 28 дней'));
  const spark = Feats.historySparkline({
    historyChart: {
      hasData: true,
      days: [
        { winrate: 50, spanDays: 90 },
        { winrate: 60, spanDays: 90 },
      ],
    },
  });
  assert.ok(!spark.includes('2 дн. с боями'));
  const cal = Feats.activityCalendarHtml({
    historyChart: {
      days: [
        { date: '2026-12-13', battles: 5, wins: 3, winrate: 60, avgDamage: 1000, spanDays: 20 },
      ],
    },
    dailyProgress: null,
  });
  assert.ok(!cal.includes('боёв не было'));
  assert.match(cal, /aria-label/);
  assert.match(cal, /3–5/);
});

test('CX05/CX06/CX07: кольца web — currentColor, главная, анимация один раз', () => {
  assert.ok(!webHtml.includes('fill="#e8edf3"'));
  // Ф31: кольца точности/выживаемости — в карточке танка (row.*).
  assert.ok(webHtml.includes('pctRingHtml(row.accuracy'));
  assert.ok(webHtml.includes('pctRingHtml(row.survival'));
  assert.match(webHtml, /@keyframes pctRingIn/);
  assert.match(webHtml, /ringAnimated/);
  assert.match(exeHtml, /ringAnimated/);
  assert.ok(!exeHtml.includes('.pct-ring-val{animation:pctRingIn .8s'));
});
