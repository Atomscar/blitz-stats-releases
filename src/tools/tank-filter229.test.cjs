// tank-filter229.test.cjs — 2.2.9 ПФТ: фильтр I–XI/нации/классы/роли,
// все знаки классности, gun-marks окно 50. Свежий store: фильтр пуст.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const TF = require('../renderer/tank-filter229.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const ROWS = [
  { tankId: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 },
  { tankId: 2, name: 'E 75', tier: 9, nation: 'germany', type: 'heavyTank', mastery: 3 },
  { tankId: 3, name: 'Объект 704', tier: 9, nation: 'ussr', type: 'AT-SPG', mastery: 2 },
  { tankId: 4, name: 'ЛТГ', tier: 7, nation: 'ussr', type: 'lightTank', mastery: 1 },
  { tankId: 5, name: 'КР-1', tier: 11, nation: 'ussr', type: 'heavyTank', mastery: 0 },
  { tankId: 6, name: 'M48', tier: 10, nation: 'usa', type: 'mediumTank', mastery: 0 },
];
const SPECS = {
  1: [2550, 50, 260, 460],
  2: [1900, 40, 260, 400],
  3: [1500, 40, 260, 640],
  4: [900, 68, 280, 180],
  5: [2800, 45, 260, 500],
  6: [2000, 48, 270, 390],
};
const specOf = (r) => SPECS[r.tankId] || null;

test('свежий фильтр пуст и пропускает всех, включая XI', () => {
  assert.equal(TF.isActive(TF.emptyFilter()), false);
  assert.equal(TF.applyFilter(ROWS, TF.emptyFilter(), specOf).length, 6);
  assert.equal(TF.ROMAN[11], 'XI');
});

test('уровни I–XI кнопками: мультивыбор ИЛИ внутри, И между группами', () => {
  let f = TF.toggleFilter(TF.emptyFilter(), 'tiers', 9);
  f = TF.toggleFilter(f, 'tiers', 11);
  assert.deepEqual(
    TF.applyFilter(ROWS, f, specOf).map((r) => r.tankId),
    [2, 3, 5],
  );
  f = TF.toggleFilter(f, 'nations', 'ussr');
  assert.deepEqual(
    TF.applyFilter(ROWS, f, specOf).map((r) => r.tankId),
    [3, 5],
  );
  f = TF.toggleFilter(f, 'tiers', 9);
  assert.deepEqual(f.tiers, [11]);
});

test('нации, классы и роли по ТТХ', () => {
  assert.equal(TF.roleOf(ROWS[0], specOf(ROWS[0])), 'assault');
  assert.equal(TF.roleOf(ROWS[2], specOf(ROWS[2])), 'destroyer');
  assert.equal(TF.roleOf(ROWS[3], specOf(ROWS[3])), 'scout');
  assert.equal(TF.roleOf({ type: 'mediumTank' }, [0, 60]), 'cavalry');
  assert.equal(TF.roleOf({ type: 'heavyTank' }, [0, 35]), 'positional');
  const f = { nations: ['ussr'], types: ['heavyTank'], roles: ['assault'] };
  assert.deepEqual(
    TF.applyFilter(ROWS, f, specOf).map((r) => r.tankId),
    [1, 5],
  );
});

test('все знаки I II III Master + без знака, иконки из комплекта', () => {
  for (const v of [1, 2, 3, 4]) {
    const info = TF.masteryInfo(v);
    assert.ok(info && info.icon.endsWith('.webp'), 'знак ' + v);
    assert.ok(
      fs.existsSync(path.join(root, 'assets/offline/achievements/wikia', info.icon)),
      info.icon,
    );
  }
  assert.equal(TF.masteryInfo(3).short, 'I');
  assert.equal(TF.masteryInfo(1).short, 'III');
  assert.equal(TF.masteryInfo(0), null);
  assert.equal(TF.masteryInfo(5), null);
  assert.deepEqual(
    TF.applyFilter(ROWS, { mastery: [4, 3] }, specOf).map((r) => r.tankId),
    [1, 2],
  );
  assert.deepEqual(
    TF.applyFilter(ROWS, { mastery: [0] }, specOf).map((r) => r.tankId),
    [5, 6],
  );
});

test('выбранный танк не сбрасывается фильтром (сравнение/Tankopedia)', () => {
  const kept = TF.keepSelected(ROWS, { tiers: [11] }, 1, specOf);
  assert.deepEqual(
    kept.map((r) => r.tankId),
    [1, 5],
  );
  const kept2 = TF.keepSelected(ROWS, { tiers: [11] }, 5, specOf);
  assert.deepEqual(
    kept2.map((r) => r.tankId),
    [5],
  );
});

test('старый vehFilter и мусор нормализуются честно', () => {
  assert.deepEqual(TF.normalizeFilter({ nation: 'usa', tier: '10', type: 'mediumTank' }), {
    tiers: [10],
    nations: ['usa'],
    types: ['mediumTank'],
    roles: [],
    mastery: [],
  });
  assert.deepEqual(TF.normalizeFilter({ tiers: [99, 'x', 9, 9], nations: ['mars'] }).tiers, [9]);
  assert.deepEqual(TF.normalizeFilter(null), TF.emptyFilter());
});

test('gun-marks окно 50: средний XP, выпадающий бой, нужный XP', () => {
  const battles = [];
  // П28KB28-KM04: бой до эпохи Blitz (2014) вне окна — фикстура с реальным ts.
  for (let i = 1; i <= 60; i++) battles.push({ xp: i * 10, ts: 1700000000000 + i * 1000 });
  const w = TF.gunMarksWindow(battles.slice().reverse());
  assert.equal(w.battles, 50);
  assert.equal(w.totalBattles, 60);
  assert.equal(w.full, true);
  assert.equal(w.avgXp, 355); // среднее 110..600
  assert.equal(w.droppingXp, 110);
  assert.equal(w.neededNextXp, 110);
  assert.equal(w.lastXp, 600);
  const partial = TF.gunMarksWindow(battles.slice(0, 3));
  assert.equal(partial.full, false);
  assert.equal(partial.neededNextXp, null);
  assert.equal(partial.avgXp, 20);
  assert.equal(TF.gunMarksWindow([{ xp: null }, { baseXp: 500, ts: 1700000000000 }]).avgXp, 500);
  assert.equal(TF.gunMarksWindow([]).avgXp, null);
});

test('gun-marks по танкам из ленты реплеев', () => {
  const feed = [
    { tankId: 1, tankName: 'ИС-7', xp: 800, ts: 1700000002000 },
    { tankId: 1, tankName: 'ИС-7', xp: 1000, ts: 1700000003000 },
    { tankId: 2, tankName: 'E 75', xp: 700, ts: 1700000001000 },
    { tankId: null, xp: 999, ts: 1700000004000 },
  ]; // ts эпохи Blitz (П28KB28-KM04), не 1..4
  const rows = TF.gunMarksByTank(feed);
  assert.equal(rows[0].tankId, 1);
  assert.equal(rows[0].avgXp, 900);
  assert.equal(rows.length, 2);
});

test('wiring: модуль подключён, в build.files, фильтр во всех трёх местах', () => {
  assert.ok(html.includes('tank-filter229.js'));
  assert.ok(
    pkg.build.files.includes(
      'renderer/**/*',
    ) /* CW33: renderer/tank-filter229.js покрыт renderer-glob */,
  );
  assert.ok(html.includes('tankFilterBarHtml'), 'панель фильтра');
  assert.ok(html.includes('data-tf-group'), 'кнопки фильтра');
  assert.ok(html.includes('gunMarksHtml'), 'gun-marks трекер в UI');
  assert.ok(main.includes('gunMarks'), 'gun-marks из main в state');
});

test('качество-230: кнопки уровней I–XI, gun-marks только свой аккаунт', () => {
  assert.deepEqual(TF.TIERS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const feed = [
    { tankId: 1, baseXp: 800, ts: 1, accountId: 111 },
    { tankId: 1, baseXp: 2000, ts: 2, accountId: 222 },
    { tankId: 1, baseXp: 900, ts: 3 },
  ];
  assert.equal(TF.ownAccountFeed(feed, 111).length, 2);
  assert.equal(TF.ownAccountFeed(feed, null).length, 3);
  assert.match(TF.gunMarksWindow(feed).note, /IX–XI/);
});

test('распил 2.3.0: core ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const Core = require('../renderer/tank-filter229-core.js');
  // DH2046D16-ZIO01: константы ядра наружу только копиями через
  // геттеры (мутация не отравляет фильтр) — deepEqual, не ===;
  // функции по-прежнему реэкспорт ===.
  for (const k of ['ROMAN', 'TIERS', 'NATIONS', 'TYPES', 'ROLES', 'MASTERY', 'TIER_XI_TANKS']) // фаза32: TIER_XI_TANKS тоже копия-геттер ZIO01
    assert.deepEqual(TF[k], Core[k], k);
  assert.equal(TF.ROMAN[12], 'XII'); // справочник до XV, кнопки TIERS I–XI
  for (const k of [
    'MAX_TIER',
    'masteryInfo',
    'roleOf',
    'emptyFilter',
    'normalizeFilter',
    'toggleFilter',
    'isActive',
    'matches',
    'applyFilter',
    'keepSelected',
  ])
    assert.equal(TF[k], Core[k], k);
  assert.equal('strictNum' in TF, false, 'внутренние хелперы не в публичном API');
  for (const f of ['tank-filter229.js', 'tank-filter229-core.js']) {
    const src = fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  assert.ok(
    html.indexOf('tank-filter229-core.js') < html.indexOf('tank-filter229.js'),
    'core грузится перед родителем',
  );
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/tank-filter229-core.js') <
      ordering.indexOf('renderer/tank-filter229.js'),
  );
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/tank-filter229-core.js'") <
      startup.indexOf("'renderer/tank-filter229.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['renderer/tank-filter229-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('tank-filter229.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['tank-filter229.js'] > 600,
    'grandfatheredRenderer только для >600: tank-filter229.js',
  ); // фаза32
  // Браузерный глобал: core+родитель без module, как defer-скрипты.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(path.join(root, 'renderer', 'tank-filter229-core.js'), 'utf8'),
    ctx,
  );
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'tank-filter229.js'), 'utf8'), ctx);
  assert.equal(typeof ctx.TankFilter229.applyFilter, 'function');
  assert.deepEqual(ctx.TankFilter229.TIERS, ctx.TankFilter229Core.TIERS); // фаза32: копия-геттер ZIO01
  assert.equal(ctx.TankFilter229.applyFilter(ROWS, { tiers: [10], nations: ['ussr'] }).length, 1);
});
