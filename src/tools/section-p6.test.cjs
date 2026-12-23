// Blitz Stats — тесты пакета П6 (№119–123, 132–134). Фикстуры, без
// сети и ключей; первая фаза — пустые/дефолтные данные.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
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
  assert.equal(P6.validateEconomyEntry({ credits: 200000000 }, {}).ok, false); // Ф31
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
  // DH2114-M1: английский совет при английском промпте честен; при
  // русском промпте английский ответ отклоняется.
  assert.equal(
    P6.validateRussianAdvice(
      'Stay with your team and do not rush alone into focus fire.',
      'Answer in English, battles 100, winrate 60%.',
    ).ok,
    true,
  );
  assert.equal(
    P6.validateRussianAdvice(
      'Stay with your team and do not rush alone into focus fire.',
      'Отвечай по-русски, боёв 100, винрейт 60%.',
    ).ok,
    false,
  );
  assert.equal(P6.validateRussianAdvice('**Совет:** держись рядом с союзниками всегда.').ok, false);
  assert.equal(P6.validateRussianAdvice('Коротко.').ok, false);
});

test('распил: section-p6-core и core2 ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const Core = require('../renderer/section-p6-core.js');
  const root = path.join(__dirname, '..');
  for (const k of [
    'esc',
    'fmtInt',
    'fmtPct',
    'compareModel',
    'topTanksModel',
    'calendarModel',
    'recapModel',
    'WEEKDAYS_RU',
  ])
    assert.equal(P6[k], Core[k], k);
  for (const k of ['safeStr', 'num', 'intNum', 'capInt', 'trunc', 'strOr'])
    assert.equal(k in P6, false, 'внутренние хелперы не в публичном API: ' + k);
  assert.deepEqual(Object.keys(P6), [
    'esc',
    'fmtInt',
    'fmtPct',
    'compareModel',
    'topTanksModel',
    'calendarModel',
    'recapModel',
    'medalsModel',
    'validateEconomyEntry',
    'economyModel',
    'strictAtMs',
    'sparklineModel',
    'contextMenuModel',
    'validateRussianAdvice',
    'compareSvg',
    'recapSvg',
    'WEEKDAYS_RU',
  ]);
  for (const f of ['section-p6.js', 'section-p6-core.js', 'section-p6-core2.js']) {
    const src = fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  const indexHtml = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    indexHtml.indexOf('advice-validate230.js') < indexHtml.indexOf('section-p6-core2.js') &&
      indexHtml.indexOf('section-p6-core2.js') < indexHtml.indexOf('section-p6-core.js') &&
      indexHtml.indexOf('section-p6-core.js') < indexHtml.indexOf('section-p6.js') &&
      indexHtml.indexOf('section-p6.js') < indexHtml.indexOf('section-p6-ui.js'),
    'advice → core → родитель → UI, прежний порядок загрузки',
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/section-p6-core2.js') <
      ordering.indexOf('renderer/section-p6-core.js') &&
      ordering.indexOf('renderer/section-p6-core.js') < ordering.indexOf('renderer/section-p6.js'),
  );
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/section-p6-core2.js'") <
      startup.indexOf("'renderer/section-p6-core.js'") &&
      startup.indexOf("'renderer/section-p6-core.js'") <
        startup.indexOf("'renderer/section-p6.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['renderer/section-p6-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBaseline.files['renderer/section-p6-core2.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  // П23P6S232: ядро распилено под 600 — поблажка и byteCap сняты поименно.
  assert.ok(!('section-p6-core.js' in ratchet.grandfatheredRenderer), 'core без grandfathered');
  assert.ok(!('renderer/section-p6-core.js' in ratchet.byteCaps), 'core без byteCap');
  assert.ok(!('section-p6-core2.js' in ratchet.grandfatheredRenderer), 'core2 без grandfathered');
  assert.ok(
    !('section-p6.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['section-p6.js'] > 600,
    'grandfatheredRenderer только для >600: section-p6.js',
  ); // фаза32
  // Браузерный глобал: advice+core+родитель без module, как defer-скрипты.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of [
    'advice-validate230.js',
    'section-p6-core2.js',
    'section-p6-core.js',
    'section-p6.js',
  ])
    vm.runInContext(fs.readFileSync(path.join(root, 'renderer', f), 'utf8'), ctx);
  assert.equal(typeof ctx.SectionP6Core2, 'function');
  assert.equal(typeof ctx.SectionP6.compareModel, 'function');
  assert.equal(ctx.SectionP6.calendarModel, ctx.SectionP6Core.calendarModel);
  assert.equal(ctx.SectionP6.recapModel, ctx.SectionP6Core.recapModel);
  assert.equal(ctx.SectionP6.compareModel, ctx.SectionP6Core.compareModel);
  assert.equal(ctx.SectionP6.WEEKDAYS_RU, ctx.SectionP6Core.WEEKDAYS_RU);
  assert.equal(ctx.SectionP6.fmtPct(61.95), '61,95%');
  assert.equal(
    ctx.SectionP6.validateRussianAdvice('Держись рядом с союзниками и не выезжай первым.').ok,
    true,
  );
});

test('QC1605-1222: журнал П6 — строгая дата при записи и чтении', () => {
  for (const at of ['2026-02-31', 'Feb 31 2026', '2026-13-01', '2026-02-28T12:00:00']) {
    const e = P6.economyModel([{ at, tank: 'X', credits: 777, xp: 10 }]);
    assert.deepEqual([e.battles, e.avgCredits], [0, null], 'битая дата отклонена: ' + at);
    const v = P6.validateEconomyEntry({ credits: 777 }, {}, at);
    assert.notEqual(v.entry.at, at, 'битая дата не записывается: ' + at);
  }
  const honest = P6.economyModel([
    { at: '2026-02-28T12:00:00.000Z', tank: 'X', credits: 777, xp: 10 },
  ]);
  assert.deepEqual([honest.battles, honest.avgCredits], [1, 777], 'честная запись принята');
  assert.equal(
    P6.validateEconomyEntry({ credits: 777 }, {}, '2026-02-28T12:00:00.000Z').entry.at,
    '2026-02-28T12:00:00.000Z',
  );
  assert.equal(P6.strictAtMs('2026-02-31T12:00:00Z'), null);
});

test('QC1732-1222: единый кап WN8 0..20000 — модель сравнения и календарь', () => {
  const cov = { coverageBattles: 100, totalBattles: 100, coveragePct: 100 };
  const m = P6.compareModel(
    { regularBattles: 100, wins: 60, wn8: 15000, wn8Coverage: cov },
    { regularBattles: 100, wins: 50, wn8: 2000, wn8Coverage: cov },
    'Me',
    'Opp',
  );
  const row = m.rows.find((r) => r.key === 'wn8');
  assert.deepEqual([row.me, row.opp, row.delta, row.winner], [15000, 2000, 13000, 'me']);
  const edge = P6.compareModel({ wn8: 20000 }, { wn8: 20001 });
  const edgeRow = edge.rows.find((r) => r.key === 'wn8');
  assert.deepEqual([edgeRow.me, edgeRow.opp], [20000, null], 'край капа включительно, выше — null');
  const neg = P6.compareModel({ wn8: -1 }, { wn8: 2000 });
  assert.equal(
    neg.rows.find((r) => r.key === 'wn8').me,
    null,
    'формула отрицательных не производит',
  );
  const cal = P6.calendarModel(
    [{ date: '2026-12-07', battles: 20, wins: 14, avgDamage: 2000, wn8: 15000 }],
    '2026-12-12',
    7,
  );
  assert.equal(cal.cells.find((c) => c.date === '2026-12-07').data.wn8, 15000);
});
