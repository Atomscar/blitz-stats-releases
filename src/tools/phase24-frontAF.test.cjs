// phase24-frontAF.test.cjs — owner escape 14 Dec 2026 16:11 CET
// (фаза 24, фронт AF), exe: сезонный рейтинг.
// Владелец: приложение — рейтинг 302, Бронза, рейтинговых 6894,
// винрейт 56,31%, до Серебра 1699; игра — рейтинг 6017,
// Бриллиантовая, место 641/173318, сезон 04.10–01.01, калибровка
// 1445, максимум 6033, динамика +4574, бои сезона 570, победы 326.
// Причина класса: сырой mm_rating API показывался как рейтинг сезона
// и сравнивался с порогами лиг; бои/винрейт карточки были карьерным
// полом, а не сезоном. Seeded negative внутри; proof — дважды.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const W = require(path.join(ROOT, 'wg-accuracy.js'));
const M = require(path.join(ROOT, 'main-core2-230.js'));
const S = require(path.join(ROOT, 'section-a.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('П24AF владелец: mm 301,7 — рейтинг 6017 Бриллиантовая, не 302 Бронза', () => {
  assert.equal(W.displayRating(301.7), 6017);
  assert.equal(W.ratedLeague(301.7, 0), 'Бриллиантовая');
  assert.equal(M.ratedLeague(301.7, 0), 'Бриллиантовая');
  const view = W.ratingView({
    mm_rating: 301.7,
    calibration_battles_left: 0,
    current_season: 74,
  });
  assert.equal(view.mmRating, 6017);
  assert.equal(view.league, 'Бриллиантовая');
  assert.equal(view.position, null); // место API не публикует — не выдумываем
});

test('П24AF калибровка владельца 1445 — Бронза, минус mm норма; в калибровке рейтинга нет', () => {
  assert.equal(W.displayRating(-155.5), 1445);
  assert.equal(W.ratedLeague(-155.5, 0), 'Бронза');
  assert.equal(S.leagueOf(1445).next.need, 555); // до Серебра от 1445, не 1699 от 302
  assert.equal(W.ratedLeague(301.7, 3), null);
  assert.equal(W.ratingView({ mm_rating: 0, calibration_battles_left: 7 }).mmRating, null);
  assert.equal(W.displayRating(-301), null);
  assert.equal(W.displayRating(1701), null);
  assert.equal(W.displayRating('мусор'), null);
  // Границы лиг по отображаемому рейтингу.
  assert.equal(W.ratedLeague(-100.1, 0), 'Бронза'); // 1999
  assert.equal(W.ratedLeague(-100, 0), 'Серебро'); // 2000
  assert.equal(W.ratedLeague(0, 0), 'Золото'); // 3000
  assert.equal(W.ratedLeague(100, 0), 'Платина'); // 4000
  assert.equal(W.ratedLeague(200, 0), 'Бриллиантовая'); // 5000
});

test('П24AF buildCareer: рейтинг сезона и сезонные бои, не сырой mm и не карьера', () => {
  const c = M.buildCareer(596244581, {
    nickname: 'Tester',
    statistics: {
      all: { battles: 29216, wins: 18097, losses: 11119, damage_dealt: 53780000 },
      rating: {
        battles: 570,
        wins: 326,
        losses: 244,
        damage_dealt: 1100000,
        mm_rating: 301.7,
        current_season: 74,
        calibration_battles_left: 0,
      },
    },
  });
  assert.equal(c.ratedMmRating, 6017);
  assert.equal(c.ratedLeague, 'Бриллиантовая');
  assert.equal(c.ratedBattlesSeason, 570);
  assert.equal(c.ratedWinsSeason, 326);
  assert.equal(c.ratingView.mmRating, 6017);
  assert.equal(c.ratingView.position, null);
});

test('П24AF seasonView: бои/винрейт сезона 570/57,19, место — прочерк', () => {
  const career = {
    ratedMmRating: 6017,
    ratedBattles: 6894, // карьерный пол владельца
    ratedWinrate: 56.31,
    ratedBattlesSeason: 570,
    ratedWinsSeason: 326,
    ratingView: { calibrationBattlesLeft: 0, currentSeason: 74 },
  };
  const v = S.seasonView(career, [], 1);
  assert.equal(v.mmRating, 6017);
  assert.equal(v.league.ru, 'Бриллиантовая');
  assert.equal(v.league.next, null);
  assert.equal(v.seasonBattles, 570);
  assert.equal(v.seasonWins, 326);
  assert.equal(v.seasonWinrate, 57.19);
  assert.equal(v.position, null);
  assert.equal(v.currentSeason, 74);
  // Нет сезонного счётчика — честный null, карьера не подставляется.
  const noSeason = S.seasonView({ ratedMmRating: 6017, ratedBattles: 6894 }, [], 1);
  assert.equal(noSeason.seasonBattles, null);
  assert.equal(noSeason.seasonWinrate, null);
});

test('П24AF архив: legacy сырой mm конвертируется, калибровка сезон не закрывает', () => {
  const legacy = [
    {
      accountId: 1,
      startedAt: '2026-10-04T00:00:00Z',
      endedAt: null,
      peakMm: 303.3,
      lastMm: 301.7,
      ratedBattlesStart: 0,
      ratedBattlesEnd: 570,
      ratedWinsStart: 0,
      ratedWinsEnd: 326,
    },
  ];
  const v = S.seasonView({ ratedMmRating: 6017 }, legacy, 1);
  assert.equal(v.archive[0].peakMm, 6033); // максимум владельца
  assert.equal(v.archive[0].lastMm, 6017);
  assert.equal(v.archive[0].peakLeague, 'Бриллиантовая');
  const upd = S.updateSeasonArchive(
    legacy,
    { ratedMmRating: null, ratingView: { calibrating: true, calibrationBattlesLeft: 5 } },
    1,
    '2026-12-14T15:11:00Z',
  );
  assert.equal(upd.archive[0].endedAt, null); // калибровка — не межсезонье
  assert.equal(upd.archive[0].peakMm, 6033);
  assert.equal(upd.archive[0].scale, 'display');
  assert.equal(upd.changed, true); // legacy-конверсия сохраняется
});

test('П24AF seeded negative: детектор ловит возврат сырого mm и карьерных боёв', () => {
  const sources = {
    wg: read('wg-accuracy.js'),
    mainCore: read('main-core2-230.js'),
    sectionA: read('section-a-core.js'),
    renderer: read(path.join('renderer', 'index.html')),
  };
  assert.deepEqual(W.auditSeasonRating(sources), []);
  const badWg = {
    ...sources,
    wg: sources.wg.replace('const r = Math.round(3000 + v * 10);', 'const r = v;'), // Ф31: конверсия в const
  };
  assert.ok(W.auditSeasonRating(badWg).some((p) => p.includes('конверсии')));
  const badMain = {
    ...sources,
    mainCore: sources.mainCore.replace('displayRating(rating.mm_rating)', 'rating.mm_rating'),
  };
  assert.ok(W.auditSeasonRating(badMain).some((p) => p.includes('сырой')));
  const badRenderer = {
    ...sources,
    renderer: sources.renderer.replace(
      'боёв в сезоне: ' + '$' + '{fmt(v.seasonBattles)}',
      'рейтинговых боёв: ' + '$' + '{fmt(v.ratedBattles)}',
    ),
  };
  assert.ok(W.auditSeasonRating(badRenderer).some((p) => p.includes('карьерные')));
  // Гейт зарегистрирован один раз, без дублей.
  const gates = read(path.join('tools', 'gates.cjs'));
  assert.equal(gates.split("'season-rating'").length - 1, 1);
  assert.ok(sources.renderer.includes('место в лиге: —'));
});
