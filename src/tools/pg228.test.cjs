// tools/pg228.test.cjs — пакет ПГ 2.2.8: графики при скудных данных.
// Фаза 1 — свежий store/дефолты покупателя: снимков нет, дневной ряд
// пуст (0 точек). Фаза 2 — фикстуры 1/2/много точек на известных
// значениях, включая жалобу: вчера +7 боёв, 100,00%, ср. урон 3 056.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Charts = requireHere('../renderer/charts228.js');
const Ps228 = requireHere('../ps228.js');
const SelfCheck = requireHere('../self-check.js');
const WidgetExtras = requireHere('../widget-extras.js');
const SectionP6 = requireHere('../renderer/section-p6.js');
// section-p6-ui — браузерный IIFE (root.SectionP6Ui), в Node грузим
// тем же путём, что рендерер: выполнение файла ставит глобал.
const SectionP6Ui = requireHere('../renderer/section-p6-ui.js').SectionP6Ui;
const P1 = requireHere('../renderer/p1-features.js');

const ID = 596244581;
const TODAY = '2026-12-12';
// Жалоба пользователя: вчера 7 боёв, все победы, урон 21 392 (3 056/бой).
const ONE_DAY = [
  { date: '2026-12-11', battles: 7, wins: 7, winrate: 100, avgDamage: 3056, spanDays: 1 },
];
const TWO_DAYS = [
  { date: '2026-12-10', battles: 10, wins: 6, winrate: 60, avgDamage: 1900, spanDays: 1 },
  { date: '2026-12-11', battles: 7, wins: 7, winrate: 100, avgDamage: 3056, spanDays: 1 },
];
const MANY = [
  { date: '2026-12-01', battles: 20, wins: 12, winrate: 60, avgDamage: 1800, spanDays: 1 },
  { date: '2026-12-02', battles: 20, wins: 11, winrate: 55, avgDamage: 1700, spanDays: 1 },
  // 03–05.12 без боёв/снимка: честный разрыв, не точка 0%.
  { date: '2026-12-06', battles: 20, wins: 13, winrate: 65, avgDamage: 2000, spanDays: 1 },
  { date: '2026-12-07', battles: 20, wins: 12, winrate: 60, avgDamage: 1900, spanDays: 1 },
];

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('ПГ фаза 1, свежий store: 0 точек — компактное «нет данных», без поля и линии', () => {
  // Дневной ряд ПС из пустой истории покупателя.
  const days = Ps228.dailySeries([], null, TODAY);
  assert.deepEqual(days, []);
  for (const metric of ['winrate', 'avgDamage']) {
    const html = Charts.seriesChartHtml(days, { metric });
    assert.match(html, /Нет данных — история копится/);
    assert.match(html, /data-chart-points="0"/);
    assert.ok(!html.includes('<svg'), metric + ': пустого поля-графика нет');
    assert.ok(!html.includes('<circle'), metric + ': выдуманной точки нет');
  }
  // Мусор/битые точки не становятся графиком.
  const junk = Charts.seriesChartHtml(
    [
      { date: '2026-02-31', battles: 5, wins: 5, winrate: 100 },
      { date: '2026-12-11', battles: 0, wins: 0, winrate: 0 },
      null,
    ],
    { metric: 'winrate' },
  );
  assert.match(junk, /data-chart-points="0"/);
  // Спарклайн тренда и эволюция на пустой истории — честно, компактно.
  const sp = Charts.trendSparkFromDays([], TODAY);
  assert.equal(sp.present, 0);
  assert.match(Charts.trendSparkHtml(sp), /нет данных — история копится/);
  assert.equal(Charts.evolutionFromDays([]).available, false);
});

test('ПГ 1 точка 100%/3 056: компактно, подпись значения и даты, ось и сетка', () => {
  const wr = Charts.seriesChartHtml(ONE_DAY, { metric: 'winrate', snapshots: 2 });
  assert.match(wr, /data-chart-points="1"/);
  assert.match(wr, /max-height:132px/, 'высота компактная, поле не растянуто');
  assert.match(wr, /100,00%/);
  assert.match(wr, /11\.12/);
  assert.match(wr, /История копится — пока один день с боями: 11\.12\.2026, 100,00% за 7 боёв/);
  assert.ok(!wr.includes('<path'), 'линии из одной точки нет');
  // Ф31: точка + хит-зона 24px (П28KU28-KW06) — два circle.
  assert.equal((wr.match(/<circle/g) || []).length, 2);
  // Сетка подписана минимум тремя делениями, домен не уже 20 п.п.
  const lay = Charts.layoutSeries(ONE_DAY, 'winrate');
  assert.ok(lay.domain.hi - lay.domain.lo >= 20);
  assert.equal(lay.domain.hi, 100);
  assert.ok(lay.ticks.length >= 3);
  // Средний урон того же дня — не пустой (вторая половина жалобы).
  const dmg = Charts.seriesChartHtml(ONE_DAY, { metric: 'avgDamage', snapshots: 2 });
  assert.match(dmg, /data-chart-points="1"/);
  assert.match(dmg, /3\s056/);
  assert.match(dmg, /История копится — пока один день/);
});

test('ПГ 2 точки: линия между ними, подписи значений и дат', () => {
  const html = Charts.seriesChartHtml(TWO_DAYS, { metric: 'winrate' });
  assert.match(html, /data-chart-points="2"/);
  assert.match(html, /max-height:156px/);
  assert.equal((html.match(/<path/g) || []).length, 1);
  assert.match(html, /60,00%/);
  assert.match(html, /100,00%/);
  assert.match(html, /10\.12/);
  assert.match(html, /11\.12/);
  assert.match(html, /Пока два дня с боями/);
  const lay = Charts.layoutSeries(TWO_DAYS, 'winrate');
  assert.ok(lay.points[1].y < lay.points[0].y, 'рост винрейта идёт вверх, ось не перевёрнута');
});

test('ПГ много точек: разрыв на днях без боёв, x по датам, без регрессий', () => {
  const html = Charts.seriesChartHtml(MANY, { metric: 'winrate', snapshots: 6 });
  assert.match(html, /data-chart-points="4"/);
  assert.match(html, /max-height:196px/);
  // Два сегмента: 01–02.12 и 06–07.12; через пропуск линия не идёт.
  assert.equal((html.match(/<path/g) || []).length, 2);
  assert.match(html, /Разрывы линии — дни без боёв или без снимка/);
  assert.ok(!html.includes('>0%<') || html.includes('60,00%'), 'точки 0% за пропуск нет');
  const lay = Charts.layoutSeries(MANY, 'winrate');
  assert.equal(lay.gaps, 1);
  // Пропуск 4 дней шире соседнего шага в 1 день.
  const step1 = lay.points[1].x - lay.points[0].x;
  const stepGap = lay.points[2].x - lay.points[1].x;
  assert.ok(stepGap > step1 * 3, 'расстояние по датам честное');
});

test('ПГ крайние значения не ломают масштаб', () => {
  const zero = [{ date: '2026-12-11', battles: 5, wins: 0, winrate: 0, avgDamage: 0, spanDays: 1 }];
  const lay0 = Charts.layoutSeries(zero, 'winrate');
  assert.equal(lay0.domain.lo, 0);
  assert.ok(lay0.domain.hi >= 20);
  assert.match(Charts.seriesChartHtml(zero, { metric: 'winrate' }), /0,00%/);
  const layD0 = Charts.layoutSeries(zero, 'avgDamage');
  assert.equal(layD0.domain.lo, 0);
  assert.ok(layD0.domain.hi >= 400);
  const big = [
    { date: '2026-12-10', battles: 10, wins: 5, winrate: 50, avgDamage: 0, spanDays: 1 },
    { date: '2026-12-11', battles: 10, wins: 10, winrate: 100, avgDamage: 12000, spanDays: 1 },
  ];
  const layBig = Charts.layoutSeries(big, 'avgDamage');
  assert.ok(layBig.domain.hi >= 12000);
  assert.ok(
    layBig.points.every((p) => p.y >= layBig.padTop && p.y <= layBig.height - layBig.padBottom),
  );
  // Невозможный винрейт не рисуется, а не clamp-ится в 100.
  const bad = [{ date: '2026-12-11', battles: 5, wins: 9, winrate: 180, avgDamage: 1000 }];
  assert.match(Charts.seriesChartHtml(bad, { metric: 'winrate' }), /data-chart-points="0"/);
});

test('ПГ точка за несколько дней подписана диапазоном, урон null рвёт линию', () => {
  const span = [
    { date: '2026-12-08', battles: 30, wins: 18, winrate: 60, avgDamage: null, spanDays: 3 },
    { date: '2026-12-11', battles: 7, wins: 7, winrate: 100, avgDamage: 3056, spanDays: 1 },
  ];
  const wr = Charts.seriesChartHtml(span, { metric: 'winrate' });
  assert.match(wr, /08\.12–10\.12/);
  assert.match(wr, /бои за несколько дней между снимками/);
  assert.equal((wr.match(/<path/g) || []).length, 1, 'покрытые дни без разрыва');
  const dmg = Charts.seriesChartHtml(span, { metric: 'avgDamage' });
  assert.match(dmg, /data-chart-points="1"/, 'день без урона не стал нулём');
  assert.ok(!dmg.includes('<path'));
});

test('ПГ спарклайн тренда из дневного ряда: вчера остаётся вчера', () => {
  const sp = Charts.trendSparkFromDays(ONE_DAY, TODAY);
  assert.equal(sp.present, 1);
  const byDate = Object.fromEntries(sp.points.map((p) => [p.date, p]));
  assert.equal(byDate['2026-12-11'].winrate, 100);
  assert.equal(byDate['2026-12-12'].winrate, null, 'сегодня без боёв — не 0%');
  const html = Charts.trendSparkHtml(sp);
  assert.match(html, /data-chart-points="1"/);
  assert.match(html, /пока один день: 100,00% \(11\.12\)/);
  assert.ok(!html.includes('<polyline'), 'линии из одной точки нет');
  const sp2 = Charts.trendSparkFromDays(TWO_DAYS, TODAY);
  assert.match(Charts.trendSparkHtml(sp2), /<polyline/);
  // Разрыв: день без боёв между точками рвёт сегменты.
  const gapDays = [
    TWO_DAYS[0],
    { date: '2026-12-12', battles: 4, wins: 2, winrate: 50, avgDamage: 1500, spanDays: 1 },
  ];
  assert.equal(Charts.trendSparkFromDays(gapDays, TODAY).segments.length, 2);
});

test('ПГ эволюция из дневного ряда: итоги из тоталов, не среднее процентов', () => {
  const ev = Charts.evolutionFromDays(MANY);
  assert.equal(ev.available, true);
  assert.equal(ev.tracker.battles, 80);
  assert.equal(ev.tracker.wins, 48);
  assert.equal(ev.tracker.winrate, 60);
  assert.equal(ev.tracker.avgDamage, 1850);
  const one = Charts.evolutionFromDays(ONE_DAY);
  assert.equal(one.tracker.winrate, 100);
  assert.match(one.note, /пока один день/);
});

test('ПГ sanitizeHistoryChart сохраняет spanDays и урон для разрывов', () => {
  const out = SelfCheck.sanitizeHistoryChart({
    days: [
      { date: '2026-12-08', battles: 30, wins: 18, avgDamage: 1900, spanDays: 3 },
      { date: '2026-12-11', battles: 7, wins: 7, avgDamage: 3056, spanDays: 1 },
    ],
    snapshots: 2,
  });
  assert.equal(out.days[0].spanDays, 3);
  assert.equal(out.days[0].winrate, 60);
  assert.equal(out.days[1].avgDamage, 3056);
});

test('ПГ подпись данных стабильна: тот же ряд — тот же HTML и sig', () => {
  const a = Charts.seriesChartHtml(MANY, { metric: 'winrate', snapshots: 6 });
  const b = Charts.seriesChartHtml(MANY, { metric: 'winrate', snapshots: 6 });
  assert.equal(a, b, 'перерисовка 1 с без изменения данных не меняет график');
  assert.equal(Charts.seriesSig(MANY, 'winrate'), Charts.seriesSig(MANY.slice(), 'winrate'));
  assert.notEqual(Charts.seriesSig(MANY, 'winrate'), Charts.seriesSig(TWO_DAYS, 'winrate'));
});

test('ПГ контраст подписей графиков и календаря ≥ 4.5:1', () => {
  // Тёмная тема: подписи осей/значений на поверхности карточки.
  assert.ok(contrast('#a9b8c9', '#1e2a3a') >= 4.5, 'ось тёмная');
  assert.ok(contrast('#e8edf3', '#1e2a3a') >= 4.5, 'значения тёмная');
  // Светлая тема: var(--chart-lab)/var(--chart-val) из index.html.
  assert.ok(contrast('#43566b', '#ffffff') >= 4.5, 'ось светлая');
  assert.ok(contrast('#1a2430', '#ffffff') >= 4.5, 'значения светлая');
  // Календарь: белый текст на затемнённых ячейках, пустая ячейка.
  for (const bg of ['#1e7a34', '#2563eb', '#c92a2a']) {
    assert.ok(contrast('#ffffff', bg) >= 4.5, 'календарь ' + bg);
  }
  assert.ok(contrast('#9fb0c3', '#1a2230') >= 4.5, 'пустой день календаря');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.match(indexHtml, /--chart-lab:#a9b8c9/);
  assert.match(indexHtml, /--chart-lab:#43566b/);
});

test('ПГ календарь: 1 день не растягивает 12 недель пустых ячеек', () => {
  const cal = SectionP6.calendarModel(
    ONE_DAY.map((d) => ({ ...d, wins: 7 })),
    TODAY,
    84,
  );
  assert.equal(cal.available, true);
  assert.equal(cal.cells.length, 84);
  const ctx = {
    esc: (v) => String(v),
    fmt: (v) => String(v),
    pct: (v) => String(v) + '%',
    plural: (n, a, b, c) => (n === 1 ? a : b),
  };
  const html = SectionP6Ui.calendarHtml(ctx, cal);
  const cellCount = (html.match(/border-radius:6px/g) || []).length;
  assert.ok(cellCount <= 14, 'показано недель с данными + запас, ячеек: ' + cellCount);
  assert.match(html, /11\.12\.2026: 7/); // Ф31: полная дата в aria-label ячейки
  const empty = SectionP6Ui.calendarHtml(ctx, SectionP6.calendarModel([], TODAY, 84));
  assert.match(empty, /Нет данных — история копится/);
  assert.ok(!empty.includes('display:grid'));
});

test('ПГ спарклайн виджета: 1 бой — точка, 2 — линия, 0 — нет', () => {
  assert.equal(WidgetExtras.sparklineSvg([]), null);
  const one = WidgetExtras.sparklineSvg([{ win: true }]);
  assert.ok(one && one.svg.includes('<circle'));
  assert.ok(!one.svg.includes('<polyline'), 'линии из одного боя нет');
  assert.equal(one.data.winrate, 100);
  const two = WidgetExtras.sparklineSvg([{ win: true }, { win: false }]);
  assert.ok(two.svg.includes('<polyline'));
  assert.equal(two.data.winrate, 50);
});

test('ПГ sparklineModel и радар: одна точка и отсутствующие оси честно', () => {
  const one = SectionP6.sparklineModel([null, 62, null], 220, 44);
  assert.equal(one.available, true);
  assert.equal(one.min, 62);
  assert.equal(one.max, 62);
  assert.equal(SectionP6.sparklineModel([null, null]).available, false);
  const radar = P1.radarSvg(P1.radarPoints({ winrate: 61.95 }), null);
  assert.match(radar, /нет данных|не хватает/i);
  assert.ok(!radar.includes('<polygon points="160'), 'отсутствующие оси не рисуются нулём');
});

test('ПГ дневной ряд ПС питает графики: фикстура снимков → 1 точка вчера', () => {
  const snap = (date, battles, wins, damage) => ({
    date,
    regularBattles: battles,
    wins,
    damageDealt: damage,
    accountId: ID,
    kind: 'start',
    source: 'local',
  });
  const career = { accountId: ID, regularBattles: 12000, wins: 7320, damageDealt: 22800000 };
  const days = Ps228.dailySeries(
    [snap('2026-12-11', 11993, 7313, 22778608), snap('2026-12-12', 12000, 7320, 22800000)],
    career,
    TODAY,
  );
  assert.equal(days.length, 1);
  assert.equal(days[0].date, '2026-12-11');
  assert.equal(days[0].winrate, 100);
  assert.equal(days[0].avgDamage, 3056);
  assert.match(Charts.seriesChartHtml(days, { metric: 'avgDamage' }), /3\s056/);
});

test('ПГРАФ229 остатки charts228: честные цифры, дубли, ось, спарклайн', () => {
  const d = (date, o) =>
    Object.assign({ date, battles: 10, wins: 6, winrate: 60, avgDamage: 1500 }, o || {});
  // Неизвестные победы — не поражения; wins>battles и минус-урон не проходят.
  assert.equal(
    Charts.evolutionFromDays([d('2026-12-01'), d('2026-12-02', { wins: null, winrate: null })])
      .tracker.winrate,
    60,
  );
  assert.ok(
    Charts.evolutionFromDays([d('2026-12-01', { wins: 15, winrate: 150 })]).tracker.winrate <= 100,
  );
  assert.equal(
    Charts.evolutionFromDays([d('2026-12-01', { avgDamage: -500 })]).tracker.avgDamage,
    null,
  );
  // Точный дубль не двоит бои; разные строки даты мержатся в спарклайне.
  assert.equal(Charts.evolutionFromDays([d('2026-12-01'), d('2026-12-01')]).tracker.battles, 10);
  const spDup = Charts.trendSparkFromDays(
    [d('2026-12-12', { wins: 1, winrate: 10 }), d('2026-12-12', { wins: 9, winrate: 90 })],
    '2026-12-12',
  );
  assert.equal(spDup.points[6].battles, 20);
  assert.equal(spDup.points[6].winrate, 50);
  // Перекрывающийся спан: to покрывает длинный спан, бои не двоятся.
  const ov = Charts.evolutionFromDays([d('2026-12-01', { spanDays: 10 }), d('2026-12-05')]).tracker;
  assert.ok(ov.to >= '2026-12-10');
  assert.equal(ov.battles, 10);
  // Одна правда: график согласен с wins/battles; polyline не склеивает разрыв.
  assert.equal(
    Charts.normalizePoints([d('2026-12-01', { wins: 0, winrate: 60 })], 'winrate')[0].value,
    0,
  );
  assert.equal(
    Charts.trendSparkFromDays([d('2026-12-10'), d('2026-12-12')], '2026-12-12').polyline,
    '',
  );
  const badHtml = Charts.trendSparkHtml({
    points: [{ date: '2026-12-12', winrate: 150, battles: undefined }],
  });
  assert.ok(!badHtml.includes('150') && !badHtml.includes('undefined'));
  assert.notEqual(
    Charts.seriesSig([d('2026-12-01')], 'winrate'),
    Charts.seriesSig([d('2026-12-01', { wins: 9, avgDamage: 9999 })], 'winrate'),
  );
  assert.ok(Charts.ticksFor({ lo: 0, hi: 200000 }, 'avgDamage').length <= 8);
  const dom = Charts.domainFor([10000, 10100], 'avgDamage');
  assert.ok(dom.hi - dom.lo <= 1000);
  const days = Array.from({ length: 365 }, (_, i) => d(Charts.shiftDate('2026-01-01', i)));
  const aria = Charts.seriesChartHtml(days, {}).match(/aria-label="([^"]*)"/)[1];
  assert.ok(aria.length < 1000);
  assert.equal(
    Charts.normalizePoints([d('2026-12-01', { battles: 10.6, wins: 6.6 })], 'winrate').length,
    0,
  );
  assert.ok(
    Charts.normalizePoints([d('2026-12-01', { spanDays: 36500 })], 'winrate')[0].endDate <
      '2028-01-01',
  );
  assert.match(
    Charts.seriesChartHtml([d('2026-12-01'), d('2026-12-02', { wins: 6, winrate: 62 })], {}),
    /Ось винрейта усечена/,
  );
});

test('распил 2.3.0: charts228-core ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const Core = requireHere('../renderer/charts228-core.js');
  const root = path.join(__dirname, '..');
  for (const k of [
    'esc',
    'validDate',
    'shiftDate',
    'fmtDate',
    'fmtDateFull',
    'fmtInt',
    'fmtPct',
    'domainFor',
    'ticksFor',
    'normalizePoints',
    'layoutSeries',
  ])
    assert.equal(Charts[k], Core[k], k);
  for (const k of ['isNum', 'plural', 'dayOrdinal'])
    assert.equal(k in Charts, false, 'внутренние хелперы не в публичном API: ' + k);
  // Ф31: donutSvg из charts228-evo (П28KW28-KY07), порядок ключей родителя.
  assert.deepEqual(Object.keys(Charts), [
    'esc',
    'fmtPct',
    'donutSvg',
    'trendSparkHtml',
    'evolutionFromDays',
    'validDate',
    'shiftDate',
    'fmtDate',
    'fmtDateFull',
    'fmtInt',
    'domainFor',
    'ticksFor',
    'normalizePoints',
    'layoutSeries',
    'seriesChartHtml',
    'seriesSig',
    'trendSparkFromDays',
  ]);
  for (const f of ['charts228.js', 'charts228-core.js']) {
    const src = fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  const indexHtml = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    indexHtml.indexOf('charts228-core.js') < indexHtml.indexOf('charts228.js'),
    'core грузится перед родителем',
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/charts228-core.js') < ordering.indexOf('renderer/charts228.js'),
  );
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/charts228-core.js'") < startup.indexOf("'renderer/charts228.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['renderer/charts228-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('charts228.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['charts228.js'] > 600,
    'grandfatheredRenderer только для >600: charts228.js',
  ); // фаза32
  // Браузерный глобал: core+родитель без module, как defer-скрипты.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'charts228-core.js'), 'utf8'), ctx);
  // ПDA0926-XM/GP: evo-модуль распила грузится между core и родителем, как в index.html.
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'charts228-evo.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'charts228.js'), 'utf8'), ctx);
  assert.equal(typeof ctx.Charts228.seriesChartHtml, 'function');
  assert.equal(ctx.Charts228.layoutSeries, ctx.Charts228Core.layoutSeries);
  assert.match(ctx.Charts228.seriesChartHtml(ONE_DAY, { metric: 'winrate' }), /100,00%/);
  assert.equal(ctx.Charts228.fmtPct(150), '—');
});
