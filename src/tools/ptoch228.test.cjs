// Blitz Stats — ПТОЧ 2.2.8: точность wg-accuracy (находки анализа
// 12 Dec 2026 09:46 CET, тест-доказательство test-wg-accuracy-residual-228.js).
// Все вычисления — на известных значениях; фаза 1 — свежий store с
// дефолтами, фаза 2 — существующий профиль/старый store с фикстурами.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const W = requireHere('../wg-accuracy.js');
const Extra = requireHere('../wg-accuracy-extra.js');
const SectionA = requireHere('../section-a.js');
const PC = requireHere('../popup-card.js');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('ПТОЧ фаза 1 свежий store/дефолты: пусто — честно, лига не выдумывается', () => {
  const store = { account: null, career: null, battleHistory: [] };
  assert.equal(W.ratingView(null).league, null);
  assert.equal(
    W.ratingView({ mm_rating: 0, calibration_battles_left: 7 }).leagueLabel,
    null, // Ф31: mm 0 без боёв сезона — прочерк
  );
  assert.deepEqual(W.sessionStreak(store.battleHistory), { kind: null, count: 0, brokenBy: null });
  assert.equal(W.missedBattlesAggregate([]).battles, 0);
  assert.equal(W.recordsView({}).maxXp, null);
  assert.equal(W.clanStatsView({}), null);
  assert.equal(W.masteryVerdict({}).label, 'неизвестно');
  assert.equal(Extra.num('3'), 3); // хелпер один раз в shared-модуле
});

test('ПТОЧ лига: калибровка — без лиги, границы шкалы точны (П24AF: вход — сырой mm_rating)', () => {
  assert.equal(W.ratedLeague(0, 7), null);
  assert.equal(W.ratedLeague(-65.5, 3), null); // калибровка не завершена, рейтинг был бы 2345
  assert.equal(W.ratedLeague(-65.5, 0), 'Серебро');
  assert.equal(W.ratedLeague(-65.5, null), 'Серебро');
  assert.equal(W.ratedLeague(-155.5, null), 'Бронза'); // П24AF: минус — норма, рейтинг 1445
  assert.equal(W.ratedLeague(-301, null), null); // ниже сырого диапазона
  assert.equal(W.ratedLeague(-100.1, 0), 'Бронза'); // рейтинг 1999
  assert.equal(W.ratedLeague(-100, 0), 'Серебро'); // рейтинг 2000
  assert.equal(W.ratedLeague(200, 0), 'Бриллиантовая'); // рейтинг 5000
  const r = W.ratingView({ mm_rating: -65.5, calibration_battles_left: 3 });
  assert.equal(r.league, null);
  assert.equal(r.leagueComputed, false);
  assert.equal(r.calibrating, true);
  // Дубль в section-a не показывает Бронзу при 0/калибровке.
  assert.equal(SectionA.leagueOf(0), null);
  assert.equal(SectionA.leagueOf(2345, 3), null);
  assert.equal(SectionA.leagueOf(1500, 0).ru, 'Бронза');
  assert.equal(
    SectionA.seasonView({ ratedMmRating: 0, ratingView: { calibrationBattlesLeft: 7 } }, [], 1)
      .league,
    null,
  );
});

test('ПТОЧ клан: нет побед — «—», >100% невозможно, известные значения точны', () => {
  const missing = W.clanStatsView({ statistics: { clan: { battles: 100, damage_dealt: 50000 } } });
  assert.equal(missing.winrate, null);
  assert.equal(missing.wins, null);
  assert.equal(missing.avgDamage, 500);
  const over = W.clanStatsView({
    statistics: { clan: { battles: 10, wins: 11, damage_dealt: 1 } },
  });
  assert.equal(over.winrate, null);
  assert.equal(over.contradiction, 'wins>battles');
  const ok = W.clanStatsView({
    statistics: { clan: { battles: 200, wins: 130, damage_dealt: 360000 } },
  });
  assert.equal(ok.winrate, 65);
  assert.equal(ok.avgDamage, 1800);
  assert.equal(W.clanStatsView({ statistics: { clan: { battles: 0, wins: 0 } } }).winrate, null);
});

test('ПТОЧ мастерство: все значения знака, unknown с сырым, Мастер не выдумывается', () => {
  for (const [mark, label] of [
    [1, 'III класс'],
    [2, 'II класс'],
    [3, 'I класс'],
    [4, 'Мастер'],
  ]) {
    const v = W.masteryVerdict({ statsMark: mark, achMark: mark, achKnown: true });
    assert.equal(v.state, 'has');
    assert.equal(v.label, label);
  }
  assert.equal(W.masteryVerdict({ statsMark: 0, achMark: 0, achKnown: true }).state, 'none');
  for (const bad of [5, -1, 2.5]) {
    const v = W.masteryVerdict({ statsMark: bad, achKnown: false });
    assert.equal(v.state, 'unknown');
    assert.equal(v.mark, null);
    assert.equal(v.raw.stats, bad === 2.5 ? null : bad); // Ф31: дробный знак не сырой факт
    assert.equal(typeof v.label, 'string');
  }
  assert.equal(W.masteryVerdict({ statsMark: 5, achMark: 4, achKnown: true }).state, 'unknown');
  assert.equal(W.masteryVerdict({ statsMark: 0, achMark: null, achKnown: true }).state, 'unknown');
  assert.equal(W.masteryVerdict({ statsMark: 0, achKnown: false }).state, 'unknown');
  // ПК-230: отстающий источник — не противоречие, истина максимум.
  const contra = W.masteryVerdict({ statsMark: 0, achMark: 4, achKnown: true });
  assert.equal(contra.state, 'has');
  assert.equal(contra.mark, 4);
  assert.equal(contra.sourcesDiffer, true);
  const lag = W.masteryVerdict({ statsMark: 4, achMark: 1, achKnown: true, replayMark: 4 });
  assert.equal(lag.state, 'has');
  assert.equal(lag.mark, 4);
  assert.equal(lag.label, 'Мастер');
  // popup-card: mark 5 не превращается в Мастера clamp'ом.
  const id = PC.identifyBattleTank(
    { 1: { battles: 10, mastery: 3, lastBattleTime: 1000 } },
    { 1: { battles: 11, mastery: 5, lastBattleTime: 2000 } }, // Ф31: время
  );
  // Невалидный знак 5 — null («неизвестно»), не 0 и не clamp в Мастера.
  assert.equal(id, null); // Ф31: битый знак танк не подтверждает
});

test('ПТОЧ рекорды: max(api, история), источник и противоречие честны', () => {
  const r = W.recordsView({
    apiMaxXp: 1000,
    apiMaxFrags: 5,
    history: [{ battles: 1, xp: 1500, frags: 7 }],
  });
  assert.equal(r.maxXp, 1500);
  assert.equal(r.maxXpSource, 'history');
  assert.equal(r.maxFrags, 7);
  assert.equal(r.contradiction, true);
  const api = W.recordsView({ apiMaxXp: 2100, history: [{ battles: 1, xp: 1500 }] });
  assert.equal(api.maxXp, 2100);
  assert.equal(api.maxXpSource, 'api');
  assert.equal(api.contradiction, false);
  const empty = W.recordsView({ history: [{ battles: 3, xp: 4000, frags: 9 }] });
  assert.equal(empty.maxXp, null); // агрегат — не рекорд одного боя
  assert.equal(empty.bestSeries, null);
});

test('ПТОЧ серия: агрегат/ничья/смена режима/неизвестное рвут, подряд считается точно', () => {
  const win = { battles: 1, wins: 1 };
  const loss = { battles: 1, wins: 0, losses: 1 }; // ПCV24-230: wins:0 без losses — неизвестно, не поражение
  assert.equal(W.sessionStreak([win, { battles: 5, wins: 0 }, win]).count, 1);
  assert.deepEqual(W.sessionStreak([loss, win, win]), { kind: 'win', count: 2, brokenBy: 'loss' });
  assert.equal(W.sessionStreak([win, { battles: 1, wins: 0, losses: 0, draws: 1 }, win]).count, 1);
  assert.equal(W.sessionStreak([{ battles: 1, wins: 0, losses: 0, draws: 1 }]).kind, 'draw');
  assert.equal(W.sessionStreak([{ battles: 1, wins: 0 }]).kind, 'loss'); // Ф31: 1 бой 0 побед — поражение
  const rated = { battles: 1, wins: 1, mode: 'rated' };
  const regular = { battles: 1, wins: 1, mode: 'regular' };
  assert.equal(W.sessionStreak([regular, rated, rated]).count, 2);
  assert.equal(W.sessionStreak([win, { battles: 1 }]).kind, null);
  assert.equal(W.sessionStreak([{ battles: 3, wins: 3 }]).count, 3); // Ф31: агрегат побед
});

test('ПТОЧ фаза 2 старый store: строковые battles — число, подпись понятна', () => {
  const agg = W.missedBattlesAggregate([{ battles: '3', wins: 2, damage: 3000 }]);
  assert.equal(agg.battles, 3);
  assert.equal(agg.winrate, 66.67);
  assert.equal(agg.avgDamage, 1000);
  assert.match(agg.label, /пропущенные бои/);
  const bad = W.missedBattlesAggregate([{ battles: 3, wins: 4, damage: 3000 }]);
  assert.equal(bad.winrate, null);
  assert.equal(bad.contradiction, 'wins>battles');
  const unknown = W.missedBattlesAggregate([{ battles: 3, damage: 3000 }]);
  assert.equal(unknown.wins, null);
  assert.equal(unknown.winrate, null);
});

test('ПТОЧ возраст данных: будущее — сдвиг часов, дни подписаны', () => {
  const now = 1700100000000;
  const future = W.dataAgeBadge(now + 2 * 3600000, now);
  assert.equal(future.stale, true);
  assert.equal(future.clockSkew, true);
  assert.equal(future.ageMs, null);
  assert.doesNotMatch(future.label, /только что/);
  const small = W.dataAgeBadge(now + 30000, now);
  assert.equal(small.clockSkew, true);
  assert.equal(small.stale, false);
  assert.match(W.dataAgeBadge(now - 72 * 3600000, now).label, /3 дн назад/);
  assert.equal(W.dataAgeBadge(now - 5 * 60000, now).label, 'данные сервера: 5 мин назад');
  assert.equal(W.dataAgeBadge(0, now).ageMs, null);
});

test('ПТОЧ танк боя: без роста времени не утверждается, baseline честен', () => {
  const stale = W.identifyBattleTankByTime(
    { 1: { battles: 10, lastBattleTime: 1000 } },
    { 1: { battles: 11, lastBattleTime: 1000 } },
  );
  assert.equal(stale.tankId, null);
  assert.equal(stale.reason, 'stale-time');
  assert.equal(stale.timeConfirmed, false);
  const noTime = W.identifyBattleTankByTime({ 1: { battles: 10 } }, { 1: { battles: 11 } });
  assert.equal(noTime.tankId, null);
  assert.equal(noTime.reason, 'time-unconfirmed');
  const fresh = W.identifyBattleTankByTime(
    { 1: { battles: 10, lastBattleTime: 1000 } },
    { 1: { battles: 10, lastBattleTime: 1000 }, 2: { battles: 1, lastBattleTime: 2000 } },
  );
  assert.equal(fresh.tankId, null); // Ф31: новый танк без baseline не утверждается
  const absent = W.identifyBattleTankByTime(
    { 1: { battles: 10, lastBattleTime: 1000 } },
    { 1: { battles: 10, lastBattleTime: 1000 }, 2: { battles: 300, lastBattleTime: 2000 } },
  );
  assert.equal(absent.reason, 'baseline-missing');
  assert.equal(absent.tankId, null);
  const ok = W.identifyBattleTankByTime(
    { 1: { battles: 10, lastBattleTime: 1000 } },
    { 1: { battles: 11, lastBattleTime: 2000 } },
  );
  assert.equal(ok.tankId, 1);
  assert.equal(ok.timeConfirmed, true);
});

test('ПТОЧ реплеи: arenaId первичен, разные бои не склеиваются, один не двоится', () => {
  assert.notEqual(
    W.replayDedupKey({ arenaId: '111', timestampSecs: 5, tankId: 1 }),
    W.replayDedupKey({ arenaId: '222', timestampSecs: 5, tankId: 1 }),
  );
  assert.equal(
    W.replayDedupKey({ arenaId: '111', timestampSecs: 5, tankId: 1 }),
    W.replayDedupKey({ arena_id: '111', timestampSecs: 999, tankId: 2 }),
  );
  assert.equal(W.replayDedupKey({ timestamp_secs: 1700003600, tankId: 7169 }), '1700003600|7169');
  assert.equal(W.replayDedupKey({ arenaId: '111' }), 'arena|111');
  assert.equal(W.replayDedupKey({}), null);
});

test('ПТОЧ expected WN8: без двойного счёта, знаменатели честные', () => {
  const dup = W.aggregateExpected(
    [
      { accountId: 9, tankId: 1, battles: 100, wins: 50, damage: 100000, frags: 100 },
      { accountId: 9, tankId: 1, battles: 100, wins: 50, damage: 100000, frags: 100 },
    ],
    {},
  );
  assert.equal(dup[0].players, 1);
  assert.equal(dup[0].battles, 100);
  assert.equal(dup[0].expectedDamage, 1000);
  // Свежий снимок того же игрока побеждает больший по боям (как ПА13).
  const grown = W.aggregateExpected(
    [
      { accountId: 9, tankId: 1, battles: 100, wins: 50, damage: 100000, frags: 100 },
      { accountId: 9, tankId: 1, battles: 120, wins: 66, damage: 144000, frags: 132 },
    ],
    {},
  );
  assert.equal(grown[0].battles, 120);
  assert.equal(grown[0].expectedWinrate, 55);
  // Победы отсутствуют у части выборки — знаменатель только бои с полем.
  const partial = W.aggregateExpected(
    [
      { accountId: 1, tankId: 2, battles: 100, wins: 60, damage: 180000, frags: 100 },
      { accountId: 2, tankId: 2, battles: 100, damage: 200000, frags: 120 },
    ],
    {},
  );
  assert.equal(partial[0].players, 2);
  assert.equal(partial[0].expectedWinrate, 60);
  assert.equal(partial[0].expectedDamage, 1900);
  const impossible = W.aggregateExpected(
    [{ accountId: 1, tankId: 3, battles: 100, wins: 110, damage: 100000, frags: 100 }],
    {},
  );
  assert.equal(impossible[0].expectedWinrate, null);
});

test('ПТОЧ пробник: auth ≠ maintenance, причины и backoff по классу', async () => {
  assert.equal(W.wgErrorKind({ code: 407, message: 'INVALID_APPLICATION_ID' }), 'auth');
  assert.equal(W.wgErrorKind({ code: 407, message: 'INVALID_FIELDS' }), 'api-error');
  assert.equal(
    W.isMaintenanceSignal({ message: 'INVALID_APPLICATION_ID', httpStatus: 503 }),
    false,
  );
  assert.equal(W.probeVerdict({ probeOk: false, probeKind: 'network' }).verdict, 'network');
  assert.equal(W.probeVerdict({ probeOk: false, probeKind: 'rate-limit' }).verdict, 'rate-limit');
  assert.deepEqual(
    [1, 2, 3, 4].map((a) => W.retryPlan('rate-limit', a).delayMs),
    [2000, 8000, 30000, null],
  );
  assert.equal(W.retryPlan('bad-key', 1).retry, false);
  const probe = W.createMaintenanceProber({
    throttleMs: 1,
    buildUrl: () => 'x',
    fetchText: async () =>
      JSON.stringify({ status: 'error', error: { code: 407, message: 'INVALID_APPLICATION_ID' } }),
    onVerdict: () => {},
  });
  assert.equal((await probe('network')).verdict, 'bad-key');
  let calls = 0;
  const probe2 = W.createMaintenanceProber({
    throttleMs: 1,
    buildUrl: () => 'x',
    fetchText: async () => JSON.stringify({ status: 'ok' }),
    onVerdict: () => {
      calls++;
      throw new Error('ui gone');
    },
  });
  assert.equal((await probe2('network')).verdict, 'api-ok');
  assert.equal(calls, 1);
  const probe3 = W.createMaintenanceProber({
    throttleMs: 1,
    buildUrl: () => 'x',
    fetchText: async () => 'not json',
    onVerdict: () => {},
  });
  assert.equal((await probe3('server')).verdict, 'unknown');
});

test('ПТОЧ вызывающие: main/рендерер не обходят честность модуля', () => {
  const main = src('main.js');
  // Распил main.js порция 2 (2.3.0): buildCareer/ratedLeague дословно
  // в main-core2-230.js — вызывающие проверяются по main + core2.
  const mainAll = main + src('main-core2-230.js');
  assert.match(mainAll, /function ratedLeague\(mm, calibrationBattlesLeft/); // Ф31
  assert.match(mainAll, /Math\.max\(c\.recordXp \|\| 0, c\.apiMaxXp\)/);
  assert.match(mainAll, /byTime\.reason === 'no-baseline'/);
  assert.match(mainAll, /WgAccuracy\.replayDedupKey\(\{ arenaId: b\.id/);
  assert.doesNotMatch(
    mainAll,
    /Math\.min\(4, Math\.max\(0, Math\.max\(Number\(x\.mark_of_mastery\)/,
  );
  const html = src('renderer/index.html');
  assert.match(html, /лига: калибровка/);
  assert.match(html, /максимум из официальных данных и истории/);
  const pkg = JSON.parse(src('package.json'));
  assert.ok(pkg.build.files.includes('wg-accuracy-extra.js'));
  assert.ok(
    fs.readFileSync(path.join(__dirname, '..', 'wg-accuracy.js'), 'utf8').split('\n').length - 1 <=
      capFor('wg-accuracy.js', 600),
  ); // фаза32
  assert.ok(
    fs.readFileSync(path.join(__dirname, '..', 'wg-accuracy-extra.js'), 'utf8').split('\n').length -
      1 <=
      capFor('wg-accuracy-extra.js', 600),
  ); // фаза32
});
