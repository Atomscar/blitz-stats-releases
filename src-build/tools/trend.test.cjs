// Blitz Stats — тесты пакета 6е топ-виджета 2.2.7: честность формы
// за 7 дней (находка 04:26: бои через месячный пропуск снимков
// считались недельной формой ▲ +60% на 110 боях при 10 за неделю).
// Запуск: node --test tools/trend.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Trend = requireHere('../trend.js');
const SelfCheck = requireHere('../self-check.js');

const TODAY = '2026-12-12';
function shift(dateStr, days) {
  const p = dateStr.split('-');
  const x = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
  return x.toISOString().slice(0, 10);
}
function trend(input) {
  return Trend.computeTrend(Object.assign({ todayStr: TODAY, shiftDay: shift }, input));
}
// Снимки из дельт: [[сдвиг даты, бои, победы], ...] поверх базы за -30 дн.
function snapsFromDeltas(deltas, baseShift) {
  let b = 1000;
  let w = 500;
  let dmg = 1500000;
  const snaps = [
    {
      date: shift(TODAY, baseShift == null ? -30 : baseShift),
      regularBattles: b,
      wins: w,
      damageDealt: dmg,
    },
  ];
  deltas.forEach(([at, battles, wins]) => {
    b += battles;
    w += wins;
    dmg += battles * 1800;
    snaps.push({ date: shift(TODAY, at), regularBattles: b, wins: w, damageDealt: dmg });
  });
  return snaps;
}
// Ежедневные снимки без боёв между from..to поверх накопленного итога:
// нужны, чтобы дельта в конце окна была соседней датой, а не разрывом.
function idleDays(snaps, from, to) {
  const last = snaps[snaps.length - 1];
  for (let at = from; at <= to; at++) {
    snaps.push({
      date: shift(TODAY, at),
      regularBattles: last.regularBattles,
      wins: last.wins,
      damageDealt: last.damageDealt,
    });
  }
  return snaps;
}

test('демо из лога 04:26: месячный пропуск не даёт ложной формы ▲ +60%', () => {
  // Снимки 30 дн. назад / вчера / сегодня: 100 боёв за месяц с 30%
  // побед + 10 боёв сегодня с 90%. За 7 дней сыграно 10 — мало данных.
  const r = trend({
    snapshots: [
      { date: shift(TODAY, -30), regularBattles: 1000, wins: 500, damageDealt: 1500000 },
      { date: shift(TODAY, -1), regularBattles: 1100, wins: 530, damageDealt: 1650000 },
      { date: TODAY, regularBattles: 1110, wins: 539, damageDealt: 1672000 },
    ],
  });
  assert.equal(r.status, 'insufficient');
  assert.equal(r.battles, 10); // честное N, не 110
  assert.equal(r.arrow, undefined);
  assert.match(r.message, /Недостаточно данных/);
  assert.match(r.message, /100 боёв через пропуск снимков не приписаны неделе/);
});

test('нормальная неделя: ежедневные снимки считаются верно', () => {
  // База -7, дельты -6..0 по 20 боёв: первая половина окна (-6..-4)
  // 40% побед, вторая (-3..0) 70%.
  const deltas = [];
  for (let at = -6; at <= 0; at++) deltas.push([at, 20, at < -3 ? 8 : 14]);
  const r = trend({ snapshots: snapsFromDeltas(deltas, -7) });
  assert.equal(r.status, 'ok');
  assert.equal(r.battles, 140);
  assert.equal(r.firstBattles, 60);
  assert.equal(r.secondBattles, 80);
  assert.equal(r.winrateFrom, 40);
  assert.equal(r.winrateTo, 70);
  assert.equal(r.winrateDeltaPp, 30);
  assert.equal(r.arrow, '▲');
  assert.equal(r.significant, true);
});

test('окно — ровно 7 дат: 8-я дата не входит (70 боёв, не 80)', () => {
  const deltas = [];
  for (let at = -13; at <= 0; at++) deltas.push([at, 10, 5]);
  const r = trend({ snapshots: snapsFromDeltas(deltas, -14) });
  assert.equal(r.status, 'ok');
  assert.equal(r.battles, 70);
  assert.equal(r.firstBattles, 30);
  assert.equal(r.secondBattles, 40);
});

test('разрыв >36 ч внутри окна не приписывается неделе и половине', () => {
  // -6: 50 боёв; пропуск до -3 (+100 боёв неизвестно когда); -2..0 по 10.
  const r = trend({
    snapshots: snapsFromDeltas(
      [
        [-6, 50, 25],
        [-3, 100, 90],
        [-2, 10, 5],
        [-1, 10, 5],
        [0, 10, 5],
      ],
      -7,
    ),
  });
  assert.equal(r.status, 'ok');
  assert.equal(r.battles, 80); // 100 боёв разрыва исключены, не 180
  assert.equal(r.firstBattles, 50);
  assert.equal(r.secondBattles, 30);
  assert.equal(r.winrateFrom, 50);
  assert.equal(r.winrateTo, 50);
});

test('половины делятся по дате середины окна, не по числу дельт', () => {
  // Одна дельта первой половины на 100 боёв и четыре второй по 10:
  // деление по количеству дало бы первую «половину» из 100+10+10 боёв.
  let snaps = snapsFromDeltas([[-6, 100, 40]], -7);
  snaps = idleDays(snaps, -5, -4);
  const last = snaps[snaps.length - 1];
  let b = last.regularBattles;
  let w = last.wins;
  for (let at = -3; at <= 0; at++) {
    b += 10;
    w += 7;
    snaps.push({ date: shift(TODAY, at), regularBattles: b, wins: w, damageDealt: b * 1800 });
  }
  const r = trend({ snapshots: snaps });
  assert.equal(r.status, 'ok');
  assert.equal(r.firstBattles, 100);
  assert.equal(r.secondBattles, 40);
  assert.equal(r.winrateFrom, 40);
  assert.equal(r.winrateTo, 70);
});

test('стрелка внутри 95% интервала Ньюкомба–Уилсона не показывается', () => {
  // 10+10 боёв, 50% -> 60%: Δ=10 п.п. при ошибке ~22 п.п. — шум.
  let snaps = snapsFromDeltas([[-6, 10, 5]], -7);
  snaps = idleDays(snaps, -5, -1);
  const last = snaps[snaps.length - 1];
  snaps.push({
    date: TODAY,
    regularBattles: last.regularBattles + 10,
    wins: last.wins + 6,
    damageDealt: last.damageDealt + 18000,
  });
  const r = trend({ snapshots: snaps });
  assert.equal(r.status, 'ok');
  assert.equal(r.battles, 20);
  assert.equal(r.winrateDeltaPp, 10);
  assert.ok(r.ciLowPp < 0 && r.ciHighPp > 0, JSON.stringify(r));
  assert.equal(r.arrow, '►');
  assert.equal(r.significant, false);
  assert.equal(r.label, 'мало данных для вывода');
});

test('200+200 боёв с Δ=10 п.п. — стрелка есть', () => {
  let snaps = snapsFromDeltas([[-6, 200, 100]], -7);
  snaps = idleDays(snaps, -5, -1);
  const last = snaps[snaps.length - 1];
  snaps.push({
    date: TODAY,
    regularBattles: last.regularBattles + 200,
    wins: last.wins + 120,
    damageDealt: last.damageDealt + 360000,
  });
  const r = trend({ snapshots: snaps });
  assert.equal(r.status, 'ok');
  assert.equal(r.winrateDeltaPp, 10);
  assert.ok(r.ciLowPp > 0, JSON.stringify(r));
  assert.equal(r.arrow, '▲');
  assert.equal(r.label, 'форма растёт');
});

test('интервал Ньюкомба–Уилсона: контрольные значения', () => {
  const small = Trend.newcombeWilsonPp(5, 10, 6, 10);
  assert.ok(small.lowPp < 0 && small.highPp > 0);
  const big = Trend.newcombeWilsonPp(100, 200, 120, 200);
  assert.ok(big.lowPp > 0 && big.lowPp < 2 && big.highPp > 18 && big.highPp < 21);
  const down = Trend.newcombeWilsonPp(120, 200, 100, 200);
  assert.ok(down.highPp < 0);
  assert.equal(Trend.newcombeWilsonPp(0, 0, 5, 10), null);
});

test('большая выборка без сдвига — «форма стабильна», а не «мало данных»', () => {
  let snaps = snapsFromDeltas([[-6, 1000, 500]], -7);
  snaps = idleDays(snaps, -5, -1);
  const last = snaps[snaps.length - 1];
  snaps.push({
    date: TODAY,
    regularBattles: last.regularBattles + 1000,
    wins: last.wins + 500,
    damageDealt: last.damageDealt + 1800000,
  });
  const r = trend({ snapshots: snaps });
  assert.equal(r.status, 'ok');
  assert.equal(r.arrow, '►');
  assert.equal(r.label, 'форма стабильна');
});

test('бои только в одной половине окна — недостаточно данных', () => {
  let snaps = snapsFromDeltas([], -7);
  snaps = idleDays(snaps, -6, -1);
  const last = snaps[snaps.length - 1];
  snaps.push({
    date: TODAY,
    regularBattles: last.regularBattles + 100,
    wins: last.wins + 90,
    damageDealt: last.damageDealt + 180000,
  });
  const r = trend({ snapshots: snaps });
  assert.equal(r.status, 'insufficient');
  assert.equal(r.battles, 100);
  assert.match(r.message, /только в одной половине окна/);
});

test('days/minBattles из входа уважаются, а не константы', () => {
  const snaps = snapsFromDeltas(
    [
      [-2, 10, 5],
      [-1, 10, 5],
      [0, 10, 5],
    ],
    -3,
  );
  const ok = trend({ snapshots: snaps, days: 3, minBattles: 30 });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.battles, 30);
  assert.equal(ok.windowDays, 3);
  const no = trend({ snapshots: snaps, days: 3, minBattles: 31 });
  assert.equal(no.status, 'insufficient');
  assert.equal(no.minBattles, 31);
  assert.equal(no.windowDays, 3);
});

test('сессионный запасной путь честно помечен session и без стрелки на шуме', () => {
  const sessionBattles = [];
  for (let i = 0; i < 10; i++) sessionBattles.push({ win: i < 5, damage: 1800 });
  for (let i = 0; i < 10; i++) sessionBattles.push({ win: i < 6, damage: 1900 });
  const r = trend({ snapshots: [], sessionBattles });
  assert.equal(r.status, 'ok');
  assert.equal(r.source, 'session');
  assert.equal(r.arrow, '►'); // 50% -> 60% на 10+10 — шум
});

test('игровой день по умолчанию: до 05:00 «сегодня» — вчера, будущее вне окна', () => {
  // 04:30 местного 12-го: игровой день ещё 11-е. Снимок 12-го — будущее.
  const nowMs = new Date(2026, 11, 12, 4, 30).getTime();
  const deltas = [];
  for (let at = -6; at <= 0; at++) deltas.push([at, 10, 5]);
  const snaps = snapsFromDeltas(deltas, -7); // даты вокруг 12-го
  const r = Trend.computeTrend({ snapshots: snaps, nowMs });
  // Окно заканчивается игровым 11-м: дельта 12-го исключена, учтено
  // 6 дельт по 10 (даты 6..11-е), а не 70.
  assert.equal(r.status, 'ok');
  assert.equal(r.battles, 60);
});

test('snapshotDeltas: откат счётчика не база, победы клампятся, мусор отброшен', () => {
  const deltas = Trend.snapshotDeltas([
    { date: '2026-12-10', regularBattles: 100, wins: 50, damageDealt: 100000 },
    { date: '2026-12-11', regularBattles: 90, wins: 45, damageDealt: 90000 }, // откат
    { date: '2026-12-12', regularBattles: 110, wins: 95, damageDealt: 50000 },
    { date: '2026-02-31', regularBattles: 999, wins: 999, damageDealt: 1 },
    { date: 'мусор', regularBattles: 999, wins: 999, damageDealt: 1 },
    null,
  ]);
  assert.equal(deltas.length, 1);
  assert.equal(deltas[0].fromDate, '2026-12-10');
  assert.equal(deltas[0].battles, 10);
  assert.equal(deltas[0].wins, 0); // победы несогласованы — неизвестны (winsKnown=false), не clamp до 100%
  assert.equal(deltas[0].winsKnown, false);
  assert.equal(deltas[0].damage, 0);
  assert.equal(deltas[0].gapDays, 2);
});

test('санитизация self-check не воскрешает стрелку и ловит несходящиеся половины', () => {
  const noisy = SelfCheck.sanitizeTrend({
    status: 'ok',
    source: 'snapshots',
    battles: 20,
    firstBattles: 10,
    firstWins: 5,
    secondBattles: 10,
    secondWins: 6,
    winrateFrom: 50,
    winrateTo: 60,
    winrateDeltaPp: 10,
    avgDamageDelta: 0,
    arrow: '▲',
    label: 'форма растёт',
    text: '▲ +10% — форма растёт',
  });
  assert.equal(noisy.status, 'ok');
  assert.equal(noisy.arrow, '►');
  assert.equal(noisy.label, 'мало данных для вывода');

  const broken = SelfCheck.sanitizeTrend({
    status: 'ok',
    battles: 999,
    firstBattles: 10,
    firstWins: 5,
    secondBattles: 10,
    secondWins: 6,
    winrateFrom: 50,
    winrateTo: 60,
  });
  assert.equal(broken.status, 'insufficient');

  const real = SelfCheck.sanitizeTrend({
    status: 'ok',
    battles: 400,
    firstBattles: 200,
    firstWins: 100,
    secondBattles: 200,
    secondWins: 120,
    winrateFrom: 50,
    winrateTo: 60,
    avgDamageDelta: 10,
  });
  assert.equal(real.arrow, '▲');
  assert.equal(real.significant, true);
});

test('ПМУТ230 T2/T3: границы classifyDelta ровно на пороге', () => {
  // T2: lowPp ровно 0 — интервал накрывает ноль, роста не заявляем.
  const t2 = Trend.classifyDelta(1, { lowPp: 0, highPp: 2 });
  assert.equal(t2.significant, false);
  assert.notEqual(t2.label, 'форма растёт');
  // T3: highPp ровно +5 (и lowPp ровно -5) — ещё «форма стабильна».
  const t3 = Trend.classifyDelta(0, { lowPp: -5, highPp: 5 });
  assert.equal(t3.label, 'форма стабильна');
  assert.equal(t3.significant, false);
  // Чуть шире — уже не стабильность, а мало данных.
  assert.equal(
    Trend.classifyDelta(0, { lowPp: -5, highPp: 5.0001 }).label,
    'мало данных для вывода',
  );
});

test('ПМУТ230 T6: golden newcombeWilsonPp на краю 0 побед', () => {
  // Clamp Wilson low к 0: мутант max(-1,…) сдвигает lowPp.
  // П27HI-ZB10: golden без округления границ.
  assert.deepEqual(Trend.newcombeWilsonPp(0, 10, 5, 10), {
    lowPp: 11.736746745022215,
    highPp: 76.3406909487436,
  });
});

test('ПМУТ230 T5: дельта урона 10000 и 10001 — факт (JD22: кап 2*MAX)', () => {
  const mk = (secondDamage) => {
    const sb = [];
    for (let i = 0; i < 10; i++) sb.push({ win: i % 2 === 0, damage: 1000 });
    for (let i = 0; i < 10; i++) sb.push({ win: i % 2 === 0, damage: secondDamage });
    return trend({ sessionBattles: sb });
  };
  assert.equal(mk(11000).avgDamageDelta, 10000);
  // JD22-230: средний урон половины капится 20000, дельта 10001
  // (1000 -> 11001) — легитимный факт, не выброс; выбросом была бы
  // только дельта шире 2*MAX_AVG_DAMAGE, недостижимая из валидных половин.
  assert.equal(mk(11001).avgDamageDelta, 10001);
});

test('ПФАЗ230: мусор типов — null/пусто, не NaN и не throw', () => {
  assert.equal(Trend.newcombeWilsonPp(1e308, 1e308, {}, 'Infinity'), null);
  assert.equal(Trend.newcombeWilsonPp(11, 10, 5, 10), null, 'побед больше боёв');
  assert.deepEqual(Trend.snapshotDeltas(-0.5), []);
  assert.deepEqual(Trend.snapshotDeltas('мусор'), []);
  const r = trend({ snapshots: 'мусор', sessionBattles: 42, minBattles: Infinity });
  assert.equal(r.status, 'insufficient');
  assert.equal(r.minBattles, 20, 'Infinity minBattles — дефолт, не эхо');
  assert.doesNotMatch(r.message, /Infinity|NaN/);
});

test('QC232-DELTA: санитизация не пересчитывает дельту второй формулой', () => {
  // Половины сессией: модуль тренда и санитизация обязаны дать
  // одинаковые winrateFrom/winrateTo/winrateDeltaPp/text.
  const sess = (w1, b1, w2, b2) => {
    const a = [];
    for (let i = 0; i < b1; i++) a.push({ win: i < w1 });
    for (let i = 0; i < b2; i++) a.push({ win: i < w2 });
    return a;
  };
  const cases = [
    // 999/2000 -> 1000/2000: сырая разница 0,05 п.п.; вторая формула
    // округляла её до «+0,1%» при показываемых 50,0/50,0.
    [999, 2000, 1000, 2000, 50, 50, 0, '► +0,05% — форма стабильна'],
    // Равные половины: ноль без знака, не «+0%».
    [500, 1000, 500, 1000, 50, 50, 0, '► 0% — форма стабильна'],
    // 3/700 -> 20/700: 0,4 + 2,5 = 2,9 сходится; вторая формула
    // печатала 2,4 при тех же винрейтах.
    [3, 700, 20, 700, 0.4, 2.9, 2.5, '▲ +2,5% — форма растёт'],
    // Зеркальные спады — тот же паритет со знаком минус.
    [1000, 2000, 999, 2000, 50, 50, 0, '► -0,05% — форма стабильна'],
    [20, 700, 3, 700, 2.9, 0.4, -2.5, '▼ -2,5% — спад формы'],
  ];
  for (const [w1, b1, w2, b2, from, to, delta, text] of cases) {
    const r = trend({ sessionBattles: sess(w1, b1, w2, b2) });
    assert.equal(r.status, 'ok');
    const s = SelfCheck.sanitizeTrend(r);
    assert.equal(s.status, 'ok');
    for (const surface of [r, s]) {
      assert.equal(surface.winrateFrom, from);
      assert.equal(surface.winrateTo, to);
      assert.equal(surface.winrateDeltaPp, delta);
      assert.equal(surface.text, text);
      // Показываемые цифры сходятся между собой.
      assert.equal(
        Math.round((surface.winrateFrom + surface.winrateDeltaPp) * 10),
        Math.round(surface.winrateTo * 10),
      );
    }
    assert.equal(s.arrow, r.arrow);
    assert.equal(s.label, r.label);
    assert.equal(s.significant, r.significant);
  }
});
