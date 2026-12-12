// Blitz Stats — тесты пакета П6 (№119–123, 132–134). Фикстуры, без
// сети и ключей; первая фаза — пустые/дефолтные данные.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P6 = require('../renderer/section-p6.js');

test('П6 дефолты: пустые данные — честные null/«—», не нули-обманки', () => {
  const cmp = P6.compareModel({}, {});
  assert.equal(cmp.rows.find((r) => r.key === 'winrate').me, null);
  assert.equal(P6.calendarModel([], '2026-12-12', 28).available, false);
  assert.equal(P6.recapModel({}).empty, true);
  assert.equal(P6.medalsModel([], {}).available, false);
  assert.equal(P6.economyModel([]).available, false);
  assert.equal(P6.sparklineModel([null, null]).available, false);
});

test('№119 сравнение: пересчёт из тоталов, дельта и победитель', () => {
  const me = {
    regularBattles: 1000,
    wins: 619,
    damageDealt: 1841000,
    survived: 450,
    hits: 838,
    shots: 1000,
    xp: 800000,
    wn8: 2600,
  };
  const opp = {
    regularBattles: 500,
    wins: 250,
    damageDealt: 700000,
    survived: 200,
    hits: 700,
    shots: 1000,
    xp: 350000,
    wn8: null,
  };
  const m = P6.compareModel(me, opp, 'Me', 'Opp');
  const wr = m.rows.find((r) => r.key === 'winrate');
  assert.equal(wr.me, 61.9);
  assert.equal(wr.opp, 50);
  assert.equal(wr.delta, 11.9);
  assert.equal(wr.winner, 'me');
  assert.equal(m.rows.find((r) => r.key === 'avgDamage').me, 1841);
  assert.equal(m.rows.find((r) => r.key === 'wn8').delta, null);
  assert.match(m.wn8Note, /честное/);
  // невозможное: побед больше боёв — null, не clamp до 100%
  const bad = P6.compareModel({ regularBattles: 10, wins: 11 }, {});
  assert.equal(bad.rows.find((r) => r.key === 'winrate').me, null);
  const top = P6.topTanksModel([
    { tankId: 1, name: 'ИС-7', battles: 100, wins: 62, damageTotal: 220000 },
    { tankId: 2, name: 'E 75', battles: 200, wins: 120, damageTotal: 400000 },
  ]);
  assert.equal(top[0].name, 'E 75');
  assert.equal(top[0].winrate, 60);
  assert.equal(top[0].avgDamage, 2000);
  assert.match(P6.compareSvg(m), /Me vs Opp/);
  assert.match(P6.compareSvg(P6.compareModel({}, {}, '<b>', 'x')), /&lt;b&gt;/);
});

test('№120 календарь: пустые ячейки, день недели, невозможный день', () => {
  // 2026-12-07 понедельник, 2026-12-08 вторник (проверено календарно).
  const days = [
    { date: '2026-12-07', battles: 20, wins: 14, avgDamage: 2000 },
    { date: '2026-12-08', battles: 20, wins: 8, avgDamage: 1200 },
    { date: '2026-12-09', battles: 5, wins: 6, avgDamage: 1 },
  ];
  const cal = P6.calendarModel(days, '2026-12-12', 7);
  assert.equal(cal.cells.length, 7);
  assert.equal(cal.cells.filter((c) => !c.data).length, 5);
  assert.equal(cal.invalidDays, 1);
  assert.equal(cal.totalBattles, 40);
  assert.equal(cal.winrate, 55);
  assert.equal(cal.bestWeekday.name, 'понедельник');
  assert.equal(cal.bestWeekday.winrate, 70);
  assert.equal(cal.worstWeekday.name, 'вторник');
  assert.equal(cal.cells.find((c) => c.date === '2026-12-07').data.wn8, null);
  assert.match(cal.note, /не ноль/);
});

test('№121 recap: годы, тоталы, лучший танк/бой, период подписан', () => {
  const now = Date.UTC(2026, 11, 12);
  const r = P6.recapModel({
    nickname: 'Player',
    now,
    createdAt: Math.floor(Date.UTC(2020, 11, 12) / 1000),
    career: { regularBattles: 1000, wins: 620, damageDealt: 1800000, frags: 900 },
    topTanks: [{ tankId: 1, name: 'ИС-7', battles: 300, wins: 190, damageTotal: 660000 }],
    medals: { owned: 40, total: 80 },
    battleHistory: [
      { battles: 1, damage: 3000, tank: 'ИС-7' },
      { battles: 3, damage: 9000, tank: 'Агрегат' },
    ],
  });
  assert.ok(Math.abs(r.yearsInGame - 6) < 0.1);
  assert.equal(r.winrate, 62);
  assert.equal(r.totalDamage, 1800000);
  assert.equal(r.bestTank.name, 'ИС-7');
  assert.equal(r.bestBattle.damage, 3000); // агрегат рекордом не считается
  assert.match(P6.recapSvg(r), /Мой путь/);
  const noDate = P6.recapModel({ career: { regularBattles: 10, wins: 5, damageDealt: 10000 } });
  assert.equal(noDate.yearsInGame, null);
  assert.match(noDate.note, /честно/);
});

test('№123 медали: фильтр, ближайшая цель, редкость только честная', () => {
  const all = [
    { achievement_id: 'warrior', name: 'Воин', order: 1 },
    { achievement_id: 'sniper', name: 'Снайпер', order: 2, progressCurrent: 9, progressTarget: 10 },
    { achievement_id: 'raider', name: 'Рейдер', order: 3, progressCurrent: 1, progressTarget: 10 },
  ];
  const m = P6.medalsModel(all, { warrior: 3 }, 'missing');
  assert.equal(m.owned, 1);
  assert.equal(m.got, 1);
  assert.equal(m.total, 3);
  assert.equal(m.pct, 33.3);
  assert.equal(m.rows.length, 2);
  assert.equal(m.nextGoal.row.id, 'sniper');
  assert.equal(m.nextGoal.kind, 'progress');
  assert.equal(m.allRows[0].rarity, null);
  assert.match(m.rarityNote, /не публикует/);
  const noProg = P6.medalsModel(
    all.map((a) => ({ achievement_id: a.achievement_id, name: a.name, order: a.order })),
    { warrior: 1 },
  );
  assert.equal(noProg.nextGoal.kind, 'next-in-list');
});

test('№122 экономика: журнал, фарм-рейт, кредиты/мин только с длительностью', () => {
  const v = P6.validateEconomyEntry(
    { text: 'Победа кредиты 30 000 опыт 900', tank: 'ИС-7', durationMin: 10 },
    { credits: 30000, xp: 900, damage: 2500, win: true },
    '2026-12-12T00:00:00.000Z',
  );
  assert.equal(v.ok, true);
  assert.equal(v.entry.source, 'ocr-screenshot');
  assert.equal(v.entry.note, 'Распознано со скриншота');
  assert.equal(P6.validateEconomyEntry({}, {}).ok, false);
  assert.equal(P6.validateEconomyEntry({ credits: 2000000 }, {}).ok, false);
  const e = P6.economyModel([
    v.entry,
    { tank: 'ИС-7', credits: 10000, xp: 500, durationMin: null },
    { tank: 'E 75', credits: 20000, xp: 700, durationMin: 5 },
  ]);
  assert.equal(e.battles, 3);
  assert.equal(e.avgCredits, 20000);
  const is7 = e.rows.find((r) => r.tank === 'ИС-7');
  assert.equal(is7.creditsPerBattle, 20000);
  assert.equal(is7.creditsPerMinute, 3000); // только бой с длительностью: 30000/10
  assert.equal(e.rows.find((r) => r.tank === 'E 75').creditsPerMinute, 4000);
});

test('№133 спарклайн: пробелы рвут линию, масштаб по min/max', () => {
  const s = P6.sparklineModel([50, 60, null, 40, 55], 220, 44);
  assert.equal(s.available, true);
  assert.equal(s.segments.length, 2);
  assert.equal(s.min, 40);
  assert.equal(s.max, 60);
});

test('№134 меню: выделение/картинка/editable, Inspect только dev', () => {
  assert.deepEqual(
    P6.contextMenuModel({ selectionText: '61,95%' }, false).map((i) => i.id),
    ['copy-selection'],
  );
  assert.deepEqual(
    P6.contextMenuModel({ mediaType: 'image', srcURL: 'file:///x.png' }, true).map((i) => i.id),
    ['copy-image', 'save-image', 'inspect'],
  );
  assert.deepEqual(
    P6.contextMenuModel({}, false).map((i) => i.id),
    ['copy-page-stats'],
  );
  assert.ok(!P6.contextMenuModel({ isEditable: true }, false).some((i) => i.id === 'inspect'));
});

test('№132 русский совет: кириллица, без разметки, длина', () => {
  assert.equal(
    P6.validateRussianAdvice('Держись рядом с союзниками и не выезжай первым под фокус.').ok,
    true,
  );
  assert.equal(
    P6.validateRussianAdvice('Stay with your team and do not rush alone into focus fire.').ok,
    false,
  );
  assert.equal(P6.validateRussianAdvice('**Совет:** держись рядом с союзниками всегда.').ok, false);
  assert.equal(P6.validateRussianAdvice('Коротко.').ok, false);
});
