// section-a-core.test.cjs — 2.3.0, распил порция 23:
// section-a.js 907->485 одним новым модулем
// section-a-core.js (448: №6 прогноз топ-танков + №11
// сезонный архив/лиги и validWins дословно), оба ≤600,
// второй не нужен. Известные значения (golden снят до
// распила и совпал после), реэкспорт API section-a
// (===, порядок ключей прежний), регистрация в
// упаковке/startup/catch-baseline, grandfathered
// section-a убрана. Чистый CJS main, не UMD/renderer и
// не подпись/ключи — index.html и minify SENSITIVE не
// трогаются.
// Запуск: node --test tools/section-a-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a-core.js');
const A = require('../section-a.js');

const SNAPS = {
  '2026-11-01': { 1: { b: 80, w: 48 }, 2: { b: 30, w: 18 } },
  '2026-12-12': { 1: { b: 100, w: 62 }, 2: { b: 50, w: 30 } },
};

test('validWins: невозможное — null, не clamp', () => {
  assert.equal(C.validWins(62, 100), 62);
  assert.equal(C.validWins(101, 100), null);
  assert.equal(C.validWins('62', 100), null);
  assert.equal(C.validWins(62.5, 100), null);
  assert.equal(C.validWins(null, 100), null);
});

test('№6 прогноз: известные значения со свежей формой', () => {
  const f = C.forecastTopTanks(
    [
      { tankId: 1, name: 'IS-7', battles: 100, wins: 62, avgDamage: 2100 },
      { tankId: 2, name: 'E 75', battles: 50, wins: 30, avgDamage: 1800 },
      { tankId: 3, battles: 19, wins: 19 },
      { tankId: 4, battles: 100, wins: 101 },
    ],
    { careerWinrate: 61.95, horizon: 10, limit: 6, tankSnapshots: SNAPS, todayStr: '2026-12-12' },
  );
  assert.equal(f.horizon, 10);
  assert.deepEqual(
    f.rows.map((r) => r.tankId),
    [1, 2],
  );
  assert.equal(f.rows[0].forecastWinrate, 63.58);
  assert.equal(f.rows[0].ciLow, 52.2);
  assert.equal(f.rows[0].ciHigh, 71.4);
  assert.equal(f.rows[0].expectedWins, 6.4);
  assert.equal(f.rows[0].recentBattles, 20);
  assert.equal(f.rows[0].recentWinrate, 70);
  assert.equal(f.rows[0].basis, 'recent+career-tank');
  assert.equal(C.FORECAST_MIN_BATTLES, 20);
  assert.deepEqual(C.forecastTopTanks(null).rows, []);
});

test('№6 recentTankForm: дельта окна и честный null', () => {
  assert.deepEqual(C.recentTankForm(SNAPS, 1, '2026-12-12', 30), {
    battles: 20,
    wins: 14,
    winrate: 70,
    from: '2026-11-01',
    to: '2026-12-12',
  });
  assert.equal(C.recentTankForm(SNAPS, null), null);
  assert.equal(C.recentTankForm(null, 1), null);
  assert.equal(C.recentTankForm(SNAPS, 1, 'bad', -1), null);
});

test('№11 лига: пороги, калибровка, мусор — не Бронза', () => {
  assert.equal(C.leagueOf(0), null);
  assert.equal(C.leagueOf('3000'), null);
  assert.equal(C.leagueOf(3500, 5), null);
  assert.deepEqual(C.leagueOf(3950), {
    id: 'Gold',
    ru: 'Золото',
    next: { id: 'Platinum', ru: 'Платина', at: 4000, need: 50 },
    progressPct: 95,
  });
  assert.equal(C.leagueOf(5000).next, null);
});

test('№11 архив: открытие/пик/закрытие, вход не мутируется', () => {
  const career = { ratedMmRating: 3200, ratedBattles: 100, ratedWins: 55, ratedBattlesSeason: 20 };
  const opened = C.updateSeasonArchive([], career, 42, '2026-12-01T00:00:00Z');
  assert.equal(opened.changed, true);
  assert.equal(opened.archive[0].peakMm, 3200);
  const before = JSON.stringify(opened.archive);
  const raised = C.updateSeasonArchive(
    opened.archive,
    { ratedMmRating: 3500, ratedBattles: 130, ratedWins: 72, ratedBattlesSeason: 50 },
    42,
    '2026-12-10T00:00:00Z',
  );
  assert.equal(raised.archive[0].peakMm, 3500);
  assert.equal(JSON.stringify(opened.archive), before);
  const closed = C.updateSeasonArchive(
    raised.archive,
    {},
    42,
    '2026-12-12T00:00:00Z',
  ); /* П25CI-PG09: будущая дата сезон не закрывает */
  assert.equal(closed.archive[0].endedAt, '2026-12-12T00:00:00Z');
  const garbage = C.updateSeasonArchive(raised.archive, { ratedMmRating: 0 }, 42, 'bad');
  assert.equal(garbage.changed, false);
  assert.equal(garbage.archive[0].endedAt, null);
});

test('№11 seasonView: известные значения', () => {
  const archive = [
    {
      accountId: 42,
      startedAt: '2026-11-01T00:00:00Z',
      endedAt: null,
      peakMm: 4100,
      lastMm: 3900,
      ratedBattlesStart: 180,
      ratedBattlesEnd: 220,
      ratedWinsStart: 105,
      ratedWinsEnd: 130,
    },
  ];
  const view = C.seasonView(
    {
      ratedMmRating: 3950.4,
      ratedBattles: 230,
      ratedWins: 136,
      ratedWinrate: 59.13,
      ratedBattlesSeason: 50,
    },
    archive,
    42,
  );
  assert.equal(view.mmRating, 3950);
  assert.equal(view.league.ru, 'Золото');
  assert.equal(view.archive[0].peakLeague, 'Платина');
  assert.equal(view.archive[0].battles, 40);
  assert.equal(view.archive[0].winrate, 62.5);
  assert.equal(view.archive[0].open, true);
});

test('реэкспорт: API section-a прежний, moved === core, ключи по порядку', () => {
  assert.deepEqual(Object.keys(A), [
    'forecastTopTanks',
    'recentTankForm',
    'leagueOf',
    'updateSeasonArchive',
    'seasonView',
    'trendSparkline',
    'parseBattleResultText',
    'normalizeLang',
    'translate',
    'i18nView',
    'I18N',
    'LANGS',
    'FORECAST_MIN_BATTLES',
  ]);
  for (const k of [
    'forecastTopTanks',
    'recentTankForm',
    'leagueOf',
    'updateSeasonArchive',
    'seasonView',
    'FORECAST_MIN_BATTLES',
  ]) {
    assert.equal(A[k], C[k], k);
  }
  assert.equal('validWins' in A, false);
});

test('регистрация: core перед родителем, оба ≤600, baseline честный', () => {
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('section-a.js') <= capFor('section-a.js', 600),
    'parent ' + lines('section-a.js'),
  );
  assert.ok(
    lines('section-a-core.js') <= capFor('section-a-core.js', 600),
    'core ' + lines('section-a-core.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('section-a-core.js') >= 0);
  assert.ok(pkg.build.files.indexOf('section-a-core.js') < pkg.build.files.indexOf('section-a.js'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('section-a-core.js') >= 0);
  assert.ok(ordering.indexOf('section-a-core.js') < ordering.indexOf('section-a.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'section-a-core.js'") < startup.indexOf("'section-a.js'"),
    'section-a-core перед section-a в startup230',
  ); // фаза32: между ними section-a-i18n230.js, порядок сохранён
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a.js' in ratchet.grandfathered) || ratchet.grandfathered['section-a.js'] > 600,
    'grandfathered только для >600: section-a.js',
  ); // фаза32: cap в baseline
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a-core.js'), false);
  const minify = fs.readFileSync(path.join(SRC, 'tools', 'minify-stage.js'), 'utf8');
  assert.equal(minify.includes('section-a-core.js'), false);
  assert.equal(minify.includes("'section-a.js'"), false);
});
