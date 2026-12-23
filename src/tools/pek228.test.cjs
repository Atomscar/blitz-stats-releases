// pek228.test.cjs — пакет ПЭК 2.2.8 (экономика аккаунта, запрос
// пользователя 12 Dec 2026 09:05 CET). Фаза 1 — свежий store с
// дефолтами (нет реплеев/журнала/снимков: честное отсутствие, не
// нули); фаза 2 — существующий профиль, известные значения реплеев.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pek = require('../renderer/pek228.js');
const Ps = require('../ps228.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// Игровой день как в main.js (05:00).
function gameDay(ms) {
  const d = new Date(ms);
  d.setHours(d.getHours() - 5);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
const ctx = {
  fmt: (n) => (n == null ? '—' : Math.round(n).toLocaleString('ru-RU')),
  plural: (n, a, b, c) => (n === 1 ? a : n >= 2 && n <= 4 ? b : c),
  esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
};

// Известные бои: сессия с 10:00, сегодня игровой день 2026-12-12.
const T = (h, m) => new Date(2026, 11, 12, h, m || 0).getTime();
const REPLAYS = [
  // вчера, до сессии: IS-7 обычный
  {
    ts: new Date(2026, 11, 11, 20, 0).getTime(),
    tankId: 1,
    tankName: 'IS-7',
    roomType: 'Обычный бой',
    result: 'win',
    credits: 30000,
    xp: 1000,
    freeXp: 50,
    durationSecs: 300,
  },
  // сегодня в сессии
  {
    ts: T(10, 30),
    tankId: 1,
    tankName: 'IS-7',
    roomType: 'Обычный бой',
    result: 'win',
    credits: 40000,
    xp: 1200,
    freeXp: 60,
    durationSecs: 240,
  },
  {
    ts: T(11, 0),
    tankId: 2,
    tankName: 'E 75',
    roomType: 'Рейтинговый бой',
    result: 'loss',
    credits: 10000,
    xp: 500,
    freeXp: null,
    durationSecs: 360,
  },
  // сегодня, но до начала сессии (09:00)
  {
    ts: T(9, 0),
    tankId: 2,
    tankName: 'E 75',
    roomType: 'Обычный бой',
    result: 'win',
    credits: 20000,
    xp: 800,
    durationSecs: null,
  },
  // тренировка — не экономика
  {
    ts: T(11, 30),
    tankId: 1,
    tankName: 'IS-7',
    roomType: 'Тренировочная комната',
    result: 'win',
    credits: 0,
    xp: 0,
    durationSecs: 120,
  },
  // мусор без цифр
  { ts: T(12, 0), tankId: 3, tankName: 'X', credits: null, xp: null },
];
const JOURNAL = [
  {
    at: new Date(T(10, 35)).toISOString(),
    tank: 'IS-7',
    credits: 40000,
    xp: 1200,
    source: 'manual-entry',
  },
  {
    at: new Date(T(11, 5)).toISOString(),
    tank: 'E 75',
    credits: 9000,
    xp: 450,
    source: 'ocr-screenshot',
  },
];
function model(extra) {
  return Pek.economyModel(
    Object.assign(
      {
        replays: REPLAYS,
        journal: JOURNAL,
        sessionStartedAt: T(10, 0),
        today: '2026-12-12',
        gameDayFn: gameDay,
        snapshots: [{ date: '2026-12-05', regularBattles: 1000, xp: 700000 }],
        career: { regularBattles: 1010, xp: 708000 },
        weekFromDate: '2026-12-05',
      },
      extra || {},
    ),
  );
}

// --- Фаза 1: свежий store, дефолты как есть ---
test('ПЭК-1 фаза1: пустой профиль — честное отсутствие, баланс не выдуман', () => {
  const m = Pek.economyModel({
    replays: [],
    journal: [],
    sessionStartedAt: null,
    today: '2026-12-12',
    gameDayFn: gameDay,
    snapshots: [],
    career: null,
  });
  assert.equal(m.available, false);
  assert.equal(m.all.battles, 0);
  assert.equal(m.all.credits, null);
  assert.equal(m.all.creditsPerBattle, null);
  assert.equal(m.snapshotXpWeek, null);
  const out = Pek.economyHtml(ctx, m, '<div>журнал</div>');
  assert.ok(out.includes('Нет данных'), 'честное пустое состояние');
  assert.ok(out.includes('обычным ключом не'), 'подпись про баланс');
  assert.ok(!/>0</.test(out), 'нулей-обманок нет');
});

test('ПЭК-1: таблица полей API — баланс только с токеном, опыт обычным ключом', () => {
  const by = Object.fromEntries(Pek.API_FIELDS.map((f) => [f.field, f.access]));
  assert.equal(by['private.credits (баланс кредитов)'], 'token');
  assert.equal(by['private.gold (баланс золота)'], 'token');
  assert.equal(by['private.free_xp (свободный опыт)'], 'token');
  assert.equal(by['statistics.all.xp (опыт аккаунта)'], 'key');
  assert.equal(by['tanks/stats all.xp (опыт по танку)'], 'key');
  assert.equal(by['кредиты/золото за бой и по танку'], 'none');
  // Приложение не запрашивает private.* баланс без живой проверки.
  assert.ok(!main.includes('private.credits'), 'private.credits не запрашивается');
  assert.ok(!main.includes('private.gold'), 'private.gold не запрашивается');
  assert.ok(!main.includes('private.free_xp'), 'private.free_xp не запрашивается');
});

// --- Фаза 2: известные значения ---
test('ПЭК-2: суммы сессии/дня/всех сходятся, тренировка и мусор исключены', () => {
  const m = model();
  assert.equal(m.available, true);
  // все: 30000+40000+10000+20000
  assert.deepEqual(
    [m.all.battles, m.all.credits, m.all.creditsPerBattle, m.all.xp, m.all.freeXp],
    [4, 100000, 25000, 3500, 110],
  );
  // сессия с 10:00: 40000+10000, опыт 1700
  assert.deepEqual([m.session.battles, m.session.credits, m.session.xp], [2, 50000, 1700]);
  // сегодня: 40000+10000+20000
  assert.deepEqual([m.day.battles, m.day.credits, m.day.xp], [3, 70000, 2500]);
  // фарм-рейт: только бои с длительностью (30000/5 + 40000/4 + 10000/6 мин)
  assert.equal(m.all.creditsPerMinute, Math.round(80000 / 15));
  assert.equal(m.session.creditsPerMinute, Math.round(50000 / 10));
});

test('ПЭК-2: по танкам и режимам суммы сходятся с итогом', () => {
  const m = model();
  const tankSum = m.byTank.reduce((s, r) => s + r.credits, 0);
  const modeSum = m.byMode.reduce((s, r) => s + r.credits, 0);
  assert.equal(tankSum, m.all.credits);
  assert.equal(modeSum, m.all.credits);
  const is7 = m.byTank.find((r) => r.label === 'IS-7');
  assert.deepEqual(
    [is7.battles, is7.credits, is7.creditsPerBattle, is7.xpPerBattle],
    [2, 70000, 35000, 1100],
  );
  const rated = m.byMode.find((r) => r.label === 'Рейтинговый бой');
  assert.deepEqual([rated.battles, rated.credits], [1, 10000]);
});

test('ПЭК-2: журнал помечен источником, не суммируется и не мутирует вход', () => {
  const before = JSON.stringify({ REPLAYS, JOURNAL });
  const m = model();
  assert.equal(JSON.stringify({ REPLAYS, JOURNAL }), before, 'вход не мутирован');
  assert.equal(m.journal.battles, 2);
  // Финализация 2.3.0: bySource — null-prototype объект (proto-safe счётчик,
  // ключи constructor/__proto__ не ломают); deepStrictEqual сверяет прототип,
  // поэтому сравниваем plain-копию, значения те же.
  assert.deepEqual({ ...m.journal.bySource }, { 'manual-entry': 1, 'ocr-screenshot': 1 });
  assert.equal(m.journal.credits, 49000);
  assert.equal(m.all.credits, 100000, 'журнал в итог реплеев не добавлен');
  const out = Pek.economyHtml(ctx, m, '<div id="j">форма журнала</div>');
  assert.ok(out.includes('не суммируется'), 'подпись источника');
  assert.ok(out.includes('форма журнала'), 'журнал внутри одной карточки');
  assert.ok(out.includes('Сессия (реплеи'), 'сессия подписана источником');
  assert.ok(out.includes('По танкам (реплеи)') && out.includes('По режимам (реплеи)'));
});

test('ПЭК-2: опыт по снимкам — дельта известна, старый снимок без xp честно null', () => {
  const m = model();
  assert.deepEqual(
    [m.snapshotXpWeek.xp, m.snapshotXpWeek.battles, m.snapshotXpWeek.xpPerBattle],
    [8000, 10, 800],
  );
  assert.equal(
    Pek.snapshotXp(
      [{ date: '2026-12-05', regularBattles: 1000 }],
      { regularBattles: 1010, xp: 708000 },
      '2026-12-05',
    ),
    null,
  );
  const contra = Pek.snapshotXp(
    [{ date: '2026-12-05', regularBattles: 1000, xp: 900000 }],
    { regularBattles: 1010, xp: 708000 },
    '2026-12-05',
  );
  assert.equal(contra.contradiction, true);
});

test('ПЭК-2: ps228 захватывает xp снимка вперёд, начало дня не сдвигается', () => {
  let list = Ps.recordDay(
    [],
    { regularBattles: 100, wins: 60, damageDealt: 180000, xp: 70000 },
    '2026-12-12',
    42,
    {},
  );
  assert.equal(list[0].xp, 70000);
  list = Ps.recordDay(
    list,
    { regularBattles: 105, wins: 63, damageDealt: 189000, xp: 74000 },
    '2026-12-12',
    42,
    {},
  );
  assert.equal(list[0].xp, 70000, 'начало дня сохранено');
  assert.equal(list[0].endXp, 74000, 'конец дня обновлён');
});

test('ПЭК-2: проводка — одна карточка, дубль rpEcon убран, build.files', () => {
  assert.ok(html.includes('💰 Экономика аккаунта'));
  assert.ok(html.includes('Pek228.economyHtml'));
  assert.ok(!html.includes('rpEcon'), 'дубль кредитов/бой убран');
  assert.ok(
    !html.includes('Экономика боя (распознано'),
    'старая карточка заменена, не продублирована',
  );
  assert.ok(html.includes('<script src="pek228.js"'));
  // ОПТ230: main грузит pek228 лениво (lazyRequire-прокси, настоящий
  // require — при первом обращении Pek228.economyModel внутри
  // обработчика), а не eager require при старте: первый экран модуль
  // не ждёт. Проверяем именно эту проводку, а не форму записи:
  // спецификатор видит pack-completeness (упоминание в комментарии
  // достижимостью не считается, прецедент pack5b), build.files реально
  // покрывает файл тем же матчером с порядком '!'-исключений.
  assert.ok(main.includes("const Pek228 = lazyRequire('./renderer/pek228.js')"));
  const { moduleSpecs, coveredByFiles } = require('./pack-completeness.js');
  assert.ok(moduleSpecs(path.join(root, 'main.js')).includes('./renderer/pek228.js'));
  assert.equal(coveredByFiles('renderer/pek228.js', pkg.build.files), true);
  assert.equal(
    coveredByFiles('renderer/pek228.js', ['renderer/**/*', '!renderer/pek228.js']),
    false,
    'матчер не ослаблен: позднее исключение снимает покрытие',
  );
  assert.ok(main.includes('Pek228.economyModel'));
  assert.ok(main.includes('freeXp: b.freeXp'), 'freeXp реплея сохраняется при импорте');
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/pek228.js покрыт renderer-glob */,
  );
  // Единый источник версии: первая запись changelog.json, не число.
  assert.equal(
    pkg.version,
    JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'))[0].version,
  );
});

test('QC1605-1222: журнал экономики — несуществующие даты не перекатываются в итог', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const journalOf = (entry) => Pek.economyModel({ replays: [], journal: [entry], now }).journal;
  for (const at of [
    '2026-02-31',
    'Feb 31 2026',
    '2026-13-01',
    '2026-02-31T12:00:00Z',
    '2026-02-28T12:00:00',
    'garbage',
  ]) {
    const j = journalOf({ at, credits: 777, xp: 10, source: 'manual-entry' });
    assert.deepEqual([j.battles, j.credits], [0, null], 'битая дата отклонена: ' + at);
  }
  assert.deepEqual(
    (() => {
      const j = journalOf({ at: '2026-02-28', credits: 777, source: 'manual-entry' });
      return [j.battles, j.credits];
    })(),
    [1, 777],
    'честная дата журнала принята',
  );
  assert.equal(journalOf({ ts: 1, credits: 777 }).battles, 0, 'ts эпохи — не бой');
  assert.equal(journalOf({ credits: 777 }).battles, 1, 'legacy без даты считается');
});
