// tools/ps228.test.cjs — пакет ПС 2.2.8: снимки и периоды динамики.
// Фикстура с известными датами/цифрами: сегодня 2026-12-12, вчера
// сыграно +7 боёв, 7 побед, 21 392 урона (средний 3 056 — жалоба
// пользователя 08:47 CET). Каждый период обязан дать СВОИ цифры и
// сойтись арифметически.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Ps228 = requireHere('../ps228.js');

const ID = 596244581;
const TODAY = '2026-12-12';
const snap = (date, battles, wins, damage, extra) =>
  Object.assign(
    {
      date,
      regularBattles: battles,
      wins,
      damageDealt: damage,
      accountId: ID,
      kind: 'start',
      source: 'local',
      firstAt: date + 'T04:30:00.000Z', // 05:30 Варшава, первый час дня
      tzOffsetMin: 60, // ПDH0214D16-TM06 пояс снятия снимка
    },
    extra || {},
  );
// Карьера сегодня: 12 000 боёв, 7 320 побед (61,00%), ср. урон 1 900.
const CAREER = {
  accountId: ID,
  regularBattles: 12000,
  wins: 7320,
  damageDealt: 22800000,
  winrate: 61,
  avgDamage: 1900,
};
// Снимки начала дня на границах периодов + каждый день последней недели.
const HISTORY = [
  snap('2025-12-13', 10000, 6000, 18000000), // граница года (сегодня-364)
  snap('2026-09-14', 11200, 6720, 20960000), // граница 90 дней (сегодня-89)
  snap('2026-11-13', 11700, 7140, 22200000), // граница месяца (сегодня-29)
  snap('2026-12-06', 11900, 7260, 22610000), // граница недели (сегодня-6)
  snap('2026-12-07', 11920, 7272, 22648000),
  snap('2026-12-08', 11935, 7281, 22676500),
  snap('2026-12-09', 11950, 7290, 22705000),
  snap('2026-12-10', 11965, 7299, 22733500),
  snap('2026-12-11', 11993, 7313, 22778608), // вчера, до боёв
  snap('2026-12-12', 12000, 7320, 22800000), // сегодня, боёв ещё не было
];

test('ПС периоды: каждый период свои цифры, арифметика сходится', () => {
  const week = Ps228.periodDelta(HISTORY, CAREER, 7, TODAY);
  const month = Ps228.periodDelta(HISTORY, CAREER, 30, TODAY);
  const d90 = Ps228.periodDelta(HISTORY, CAREER, 90, TODAY);
  const year = Ps228.periodDelta(HISTORY, CAREER, 365, TODAY);
  // Неделя: +100 боёв, 60 побед = 60,00%, урон 190 000 / 100 = 1 900.
  assert.deepEqual(
    [week.battles, week.wins, week.winrate, week.avgDamage, week.exact],
    [100, 60, 60, 1900, true],
  );
  assert.equal(week.date, '2026-12-06');
  // Месяц: +300, 180 побед = 60,00%, 600 000 / 300 = 2 000.
  assert.deepEqual(
    [month.battles, month.wins, month.winrate, month.avgDamage, month.exact],
    [300, 180, 60, 2000, true],
  );
  // 90 дней: +800, 600 побед = 75,00%, 1 840 000 / 800 = 2 300.
  assert.deepEqual(
    [d90.battles, d90.wins, d90.winrate, d90.avgDamage, d90.exact],
    [800, 600, 75, 2300, true],
  );
  // Год: +2 000, 1 320 побед = 66,00%, 4 800 000 / 2 000 = 2 400.
  assert.deepEqual(
    [year.battles, year.wins, year.winrate, year.avgDamage, year.exact],
    [2000, 1320, 66, 2400, true],
  );
  // Вчерашние +7 внутри недели/месяца/90/года, периоды вложены.
  assert.ok(
    week.battles < month.battles && month.battles < d90.battles && d90.battles < year.battles,
  );
  // Винрейт периода — из побед/боёв периода, урон — из суммарного.
  for (const p of [week, month, d90, year]) {
    assert.equal(p.winrate, +((100 * p.wins) / p.battles).toFixed(2));
    assert.equal(p.avgDamage, Math.round(p.damage / p.battles));
  }
  // Неделя = сумма дней 06.12–11.12 по дневному ряду (сегодня 0 боёв).
  const days = Ps228.dailySeries(HISTORY, CAREER, TODAY).filter(
    (d) => d.date >= '2026-12-06' && d.date <= '2026-12-11',
  );
  assert.equal(
    days.reduce((s, d) => s + d.battles, 0),
    week.battles,
  );
  assert.equal(
    days.reduce((s, d) => s + d.wins, 0),
    week.wins,
  );
  assert.equal(
    days.reduce((s, d) => s + d.damage, 0),
    week.damage,
  );
  // Точка вчера: ровно жалоба пользователя +7 / 100,00% / 3 056.
  const yesterday = days.find((d) => d.date === '2026-12-11');
  assert.deepEqual(
    [yesterday.battles, yesterday.wins, yesterday.winrate, yesterday.avgDamage],
    [7, 7, 100, 3056],
  );
});

test('ПС один снимок вчера: цифры одинаковые, но база честно подписана', () => {
  const only = [snap('2026-12-11', 11993, 7313, 22778608)];
  for (const days of [7, 30, 90, 365]) {
    const p = Ps228.periodDelta(only, CAREER, days, TODAY);
    assert.equal(p.battles, 7);
    assert.equal(p.winrate, 100);
    assert.equal(p.avgDamage, 3056);
    assert.equal(p.exact, false);
    assert.equal(p.shortHistory, true);
    assert.equal(p.historyDays, 1);
    assert.match(p.baseLabel, /с 11\.12\.2026 · история 1 дн\. — период ещё не накоплен/);
  }
});

test('ПС снимок дня: начало не затирается, конец обновляется, перезапуск не теряет', () => {
  let list = [snap('2026-12-11', 11993, 7313, 22778608)];
  // Утро сегодня: первое наблюдение = начало дня.
  list = Ps228.recordDay(list, CAREER, TODAY, ID, { nowIso: '2026-12-12T08:00:00Z' });
  // Вечер: сыграно ещё 10 боёв — начало дня прежнее, конец вырос.
  const evening = Object.assign({}, CAREER, {
    regularBattles: 12010,
    wins: 7326,
    damageDealt: 22820000,
  });
  list = Ps228.recordDay(list, evening, TODAY, ID, { nowIso: '2026-12-12T19:00:00Z' });
  const todayEntry = list.find((e) => e.date === TODAY);
  assert.equal(todayEntry.regularBattles, 12000, 'начало дня не затёрто вечерним обновлением');
  assert.equal(todayEntry.endBattles, 12010);
  assert.equal(list.filter((e) => e.date === TODAY).length, 1, 'один день — один снимок');
  // Перезапуск: JSON round-trip истории даёт те же периоды.
  const restored = JSON.parse(JSON.stringify(list));
  assert.equal(Ps228.periodDelta(restored, evening, 7, TODAY).battles, 17);
  assert.equal(
    Ps228.dailySeries(restored, evening, TODAY).find((d) => d.date === '2026-12-11').battles,
    7,
    'вчера осталось в истории',
  );
});

test('ПС heal: база из устаревшего кэша не приписывает вчерашние бои сегодня', () => {
  // Свежий store, дефолты: базы нет — создаётся provisional из кэша.
  const staleCareer = {
    accountId: ID,
    regularBattles: 11993,
    wins: 7313,
    damageDealt: 22778608,
  };
  const seeded = Ps228.ensureDailyBase(null, staleCareer, TODAY, ID, { fresh: false });
  assert.equal(seeded.base.provisional, true);
  assert.equal(seeded.base.battles, 11993);
  // Свежий ответ: карьера +7, последний бой вчера (heal=true от main).
  const healed = Ps228.ensureDailyBase(seeded.base, CAREER, TODAY, ID, { fresh: true, heal: true });
  assert.equal(healed.changed, true);
  assert.equal(healed.base.battles, 12000, 'сегодня 0 боёв, вчерашние не в сегодня');
  // Без heal (бои могли быть сегодня) база не двигается.
  const kept = Ps228.ensureDailyBase(seeded.base, CAREER, TODAY, ID, { fresh: true, heal: false });
  assert.equal(kept.changed, false);
  // Снимок дня: тот же heal поднимает начало сегодняшнего дня.
  let list = [snap('2026-12-11', 11993, 7313, 22778608)];
  list = Ps228.recordDay(list, staleCareer, TODAY, ID, {});
  list = Ps228.recordDay(list, CAREER, TODAY, ID, { healStart: true });
  assert.equal(list.find((e) => e.date === TODAY).regularBattles, 12000);
  assert.equal(
    Ps228.dailySeries(list, CAREER, TODAY).find((d) => d.date === '2026-12-11').battles,
    7,
  );
});

test('ПС слияние локального и серверного одного дня без дубля и потерь', () => {
  const local = [
    snap('2026-12-11', 11993, 7313, 22778608),
    snap('2026-12-12', 12000, 7320, 22800000),
  ];
  const server = {
    '2026-12-08': { battles: 11935, wins: 7281, damage: 22676500, accountId: ID },
    '2026-12-11': { battles: 11993, wins: 7313, damage: 22778608, accountId: ID },
  };
  const merged = Ps228.mergeHistory({ local, server, accountId: ID, today: TODAY });
  assert.deepEqual(
    merged.list.map((e) => e.date),
    ['2026-12-08', '2026-12-11', '2026-12-12'],
  );
  assert.equal(merged.list[1].source, 'local+server');
  // Серверный снимок с уроном выше более позднего (битый сид 08.12
  // из реального канала) отбрасывается, а не отравляет период.
  const poisoned = Ps228.mergeHistory({
    local: [snap('2026-12-11', 29209, 18095, 53751136)],
    server: {
      '2026-12-08': { battles: 29209, wins: 18095, damage: 53773769, accountId: ID },
      '2026-12-11': { battles: 29209, wins: 18095, damage: 53751136, accountId: ID },
    },
    accountId: ID,
    today: TODAY,
  });
  assert.deepEqual(
    poisoned.list.map((e) => e.date),
    ['2026-12-11'],
  );
  assert.equal(poisoned.dropped, 1);
});

test('ПС чужой аккаунт снимки не подмешивает; смена аккаунта историю не стирает', () => {
  const foreign = snap('2026-12-01', 5000, 2500, 9000000, { accountId: 596244800 });
  const merged = Ps228.mergeHistory({
    local: HISTORY.concat([foreign]),
    accountId: ID,
    today: TODAY,
  });
  assert.equal(merged.foreign, 1);
  assert.ok(!merged.list.some((e) => e.date === '2026-12-01'));
  // Уход на другой аккаунт и возврат: история на месте.
  const store = { snapshots: HISTORY.slice(), serverSnapshots: null, dailyBase: null };
  Ps228.archiveAccount(store, ID);
  store.snapshots = []; // resetAccountScoped очистил текущий аккаунт
  assert.equal(Ps228.restoreAccount(store, ID), true);
  assert.equal(store.snapshots.length, HISTORY.length);
  assert.equal(Ps228.periodDelta(store.snapshots, CAREER, 7, TODAY).battles, 100);
  // Импорт сливается, а не перезаписывает.
  const imported = Ps228.mergeImported(
    HISTORY,
    { '2026-12-05': { battles: 11880, wins: 7248, damage: 22572000, accountId: ID } },
    ID,
  );
  assert.equal(imported.length, HISTORY.length + 1);
});

test('ПС невозможное — честное null, а не clamp; диапазон считается по датам', () => {
  const bad = [snap('2026-12-06', 11900, 7200, 22610000)]; // побед периода 120 при 100 боях
  const p = Ps228.periodDelta(bad, CAREER, 7, TODAY);
  assert.equal(p.contradiction, true);
  assert.equal(p.winrate, null, 'побед периода больше боёв — винрейт скрыт');
  const range = Ps228.rangeDelta(HISTORY, CAREER, '2026-12-06', '2026-12-11', TODAY);
  assert.deepEqual([range.battles, range.wins, range.exact], [100, 60, true]);
  const rangePast = Ps228.rangeDelta(HISTORY, CAREER, '2026-11-13', '2026-12-05', TODAY);
  assert.equal(rangePast.battles, 200, '11700 -> начало 06.12 (11900)');
});

test('ПС диагностика снимков: честный статус и действие', () => {
  const ok = Ps228.snapshotStatus({
    local: HISTORY,
    server: {},
    accountId: ID,
    today: TODAY,
  });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.total, HISTORY.length);
  assert.match(ok.detail, /локальных 10, серверных 0/);
  const one = Ps228.snapshotStatus({
    local: [HISTORY[8]],
    server: null,
    accountId: ID,
    today: TODAY,
  });
  assert.equal(one.status, 'warn');
  assert.match(one.detail, /История только началась/);
  const stale = Ps228.snapshotStatus({
    local: HISTORY.slice(0, 3),
    server: null,
    accountId: ID,
    today: TODAY,
  });
  assert.equal(stale.status, 'warn');
  assert.match(stale.detail, /Обновите статистику/);
  const offline = Ps228.snapshotStatus({
    local: HISTORY,
    server: null,
    accountId: ID,
    today: TODAY,
    serverState: 'error',
  });
  assert.equal(offline.status, 'ok', 'офлайн при живой локальной истории — не жёлтый');
  assert.match(offline.detail, /по локальным/);
  const empty = Ps228.snapshotStatus({ local: [], server: null, accountId: ID, today: TODAY });
  assert.equal(empty.status, 'warn');
  assert.match(empty.detail, /после первого обновления/);
});
