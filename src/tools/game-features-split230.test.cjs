// game-features-split230.test.cjs — распил порции 1-3
// renderer/game-features.js 1599->1080 (порция 1, game-features-core.js
// 550: NO_DATA/UPDATE_2_0, хелперы, процентиль, динамика, карты/режимы)
// ->600 (порция 2, game-features-core2.js 497: взвод/соло, стрики/тильт,
// сравнение ТТХ, зал славы, рекорды дословно в UMD-ядре после core)
// ->557 (порция 3 headroom ≤560: adoptTankTotals/dedupeTankRows дословно
// в существующий core2 497->543, нового модуля нет, API 17 и golden
// f4b904ed прежние; web-паритет тем же блоком в web core2).
// В рендерер тройка не грузится (main require, ПРЕНД-C10), в браузере
// ядра обязаны идти перед родителем. Родитель ≤560: запись
// grandfatheredRenderer убрана, действует общий лимит.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const lineCount = (rel) => read(rel).split('\n').length - 1;

const API_KEYS = [
  'NO_DATA',
  'UPDATE_2_0',
  'MAX_TIER',
  'TILT',
  'normalCdf',
  'percentileApprox',
  'percentileForTanks',
  'computeTankMomentum',
  'computeMapModeStats',
  'computePlatoonSplit',
  'computeStreaks',
  'compareTankSpecs',
  'computeHallOfFame',
  'computeTankRecords',
  'computeMarksTracker',
  'computeStyleProfile',
  'computeDailySessionsLog',
  'loadReplayFeed',
  'computeGameFeatures',
];

test('распил game-features порция 3: core ≤550, core2/родитель ≤560, запись убрана', () => {
  assert.ok(
    lineCount('renderer/game-features-core.js') <= capFor('renderer/game-features-core.js', 550),
    'core ≤550 строк',
  );
  assert.ok(
    lineCount('renderer/game-features-core2.js') <= capFor('renderer/game-features-core2.js', 560),
    'core2 ≤560 строк',
  );
  const parentLines = lineCount('renderer/game-features.js');
  assert.ok(
    parentLines <= capFor('renderer/game-features.js', 560),
    'родитель ≤560 (headroom): ' + parentLines,
  );
  const ratchet = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    !('game-features.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['game-features.js'] > 600,
    'grandfatheredRenderer только для >600: game-features.js',
  ); // фаза32
  assert.ok(
    ratchet.comment.includes('порция 1 renderer/game-features.js 1599->1080'),
    'запись порции 1 в comment',
  );
  assert.ok(
    ratchet.comment.includes('порция 2 renderer/game-features.js 1080->600'),
    'запись порции 2 в comment',
  );
  assert.ok(
    ratchet.comment.includes('порция 3 renderer/game-features.js 600->557'),
    'запись порции 3 в comment',
  );
});

test('распил game-features порция 2: регистрация ядер перед родителем', () => {
  const indexHtml = read('renderer/index.html');
  assert.ok(
    indexHtml.includes(
      'game-features-core.js + game-features-core2.js + game-features.js в рендерер не грузятся',
    ),
    'index.html: честный комментарий ПРЕНД-C10 про тройку',
  );
  assert.ok(
    !indexHtml.includes('<script src="game-features'),
    'script-тегов тройки в рендерере нет',
  );
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'ядра покрыты renderer-glob build.files');
  const ordering = read('asar-ordering.txt').split('\n');
  assert.ok(
    ordering.indexOf('renderer/game-features-core.js') <
      ordering.indexOf('renderer/game-features-core2.js') &&
      ordering.indexOf('renderer/game-features-core2.js') <
        ordering.indexOf('renderer/game-features.js'),
    'asar-ordering: core < core2 < родитель',
  );
  const startup = read('startup230.js');
  assert.ok(
    startup.indexOf("'renderer/game-features-core.js'") <
      startup.indexOf("'renderer/game-features-core2.js'") &&
      startup.indexOf("'renderer/game-features-core2.js'") <
        startup.indexOf("'renderer/game-features.js'"),
    'startup230: core < core2 < родитель',
  );
  const catchBaseline = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  for (const f of ['renderer/game-features-core.js', 'renderer/game-features-core2.js']) {
    assert.deepEqual(catchBaseline.files[f], { commentOnly: 0, empty: 0, promiseEmpty: 0 }, f);
  }
});

test('распил game-features порция 2: блоки в ядрах, в родителе определений нет', () => {
  const core = read('renderer/game-features-core.js');
  const core2 = read('renderer/game-features-core2.js');
  const parent = read('renderer/game-features.js');
  for (const name of [
    'isNum',
    'canonId',
    'cleanReplayName',
    'percentileForTanks',
    'computeTankMomentum',
    'groupStats',
    'computeMapModeStats',
  ]) {
    assert.ok(core.includes('function ' + name + '('), name + ' определён в ядре');
    assert.ok(!parent.includes('function ' + name + '('), name + ' не определён в родителе');
  }
  for (const name of [
    'computePlatoonSplit',
    'computeStreaks',
    'compareTankSpecs',
    'computeHallOfFame',
    'computeTankRecords',
  ]) {
    assert.ok(core2.includes('function ' + name + '('), name + ' определён в core2');
    assert.ok(!parent.includes('function ' + name + '('), name + ' не определён в родителе');
  }
  assert.ok(core2.includes('var TILT ='), 'TILT определён в core2');
  for (const name of ['adoptTankTotals', 'dedupeTankRows']) {
    assert.ok(core2.includes('var ' + name + ' ='), name + ' определён в core2 (порция 3)');
    assert.ok(!parent.includes('var ' + name + ' ='), name + ' не определён в родителе');
  }
  assert.ok(
    parent.includes('adoptTankTotals, dedupeTankRows } = Core2'),
    'родитель берёт adopt/dedupe деструктуризацией из core2',
  );
  assert.ok(parent.includes("require('./game-features-core.js')"), 'Node: родитель требует core');
  assert.ok(parent.includes("require('./game-features-core2.js')"), 'Node: родитель требует core2');
  assert.ok(
    parent.includes('root.GameFeaturesCore') && parent.includes('root.GameFeaturesCore2'),
    'браузер: родитель берёт root.GameFeaturesCore/Core2',
  );
  assert.ok(
    core2.includes('root.GameFeaturesCore2 = factory(root.GameFeaturesCore)'),
    'core2 публикует root.GameFeaturesCore2, берёт core',
  );
});

test('распил game-features порция 2: API 19 ключей (ПКОН1-230: +marksTracker/styleProfile) и порядок прежние, реэкспорт ===', () => {
  const GF = require('../renderer/game-features.js');
  const Core = require('../renderer/game-features-core.js');
  const Core2 = require('../renderer/game-features-core2.js');
  assert.deepEqual(Object.keys(GF), API_KEYS);
  assert.equal(GF.NO_DATA, Core.NO_DATA);
  assert.equal(GF.UPDATE_2_0, Core.UPDATE_2_0);
  assert.equal(GF.MAX_TIER, 11);
  assert.equal(GF.TILT, Core2.TILT, 'TILT === core2.TILT');
  assert.ok(Object.isFrozen(GF.NO_DATA), 'NO_DATA заморожен, как до распила');
  // safeExport-обёртки родителя не тождественны ядру, но считают то же.
  const replays = [
    { map: 'Рудники', mode: 'regular', result: 'win', damage: 1000 },
    { map: 'Рудники', mode: 'regular', result: 'loss', damage: 500 },
    { map: 'Рудники', mode: 'regular', result: 'win', damage: 1500 },
  ];
  assert.deepEqual(GF.computeMapModeStats(replays), Core.computeMapModeStats(replays));
  assert.equal(GF.normalCdf(0), Core.normalCdf(0));
  assert.deepEqual(
    GF.percentileApprox(1950, 1581.5, 614.82, 200),
    Core.percentileApprox(1950, 1581.5, 614.82, 200),
  );
  // Порция 3: известные значения adopt/dedupe из core2 (golden f4b904ed).
  assert.deepEqual(
    Core2.dedupeTankRows([
      { tankId: '049', battles: 1 },
      { tankId: 49, battles: 3 },
      { tankId: null, battles: 2 },
    ]).map((r) => r.battles),
    [3, 2],
    'dedupe: по tankId остаётся строка с большим числом боёв, без ID — в конце',
  );
  const day = { battles: 1, wins: 0, winsKnown: true, damage: 0, damageBattles: 0 };
  Core2.adoptTankTotals(day, [
    { battles: 2, wins: 1, winsKnown: true, damage: 3000, damageKnown: true },
    { battles: 1, wins: 1, winsKnown: true, damage: 1000, damageKnown: true },
  ]);
  assert.deepEqual(day, { battles: 3, wins: 2, winsKnown: true, damage: 4000, damageBattles: 3 });
  const partial = { battles: 1, wins: 1, winsKnown: true, damage: 900, damageBattles: 1 };
  Core2.adoptTankTotals(partial, [{ battles: 2, wins: 0, winsKnown: false, damageKnown: false }]);
  assert.deepEqual(
    partial,
    { battles: 2, wins: 1, winsKnown: true, damage: 900, damageBattles: 1 },
    'adopt: частично известные строки не затирают известные суммы дня',
  );
});

test('распил game-features порция 2: браузер — ядра перед родителем, без ядер падение', () => {
  const sandbox = { console };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('renderer/game-features-core.js'), sandbox);
  vm.runInContext(read('renderer/game-features-core2.js'), sandbox);
  vm.runInContext(read('renderer/marks-tracker230.js'), sandbox); // ПКОН1-230
  vm.runInContext(read('renderer/game-features.js'), sandbox);
  assert.deepEqual(Object.keys(sandbox.GameFeatures), API_KEYS);
  assert.equal(sandbox.GameFeatures.MAX_TIER, 11);
  const bare = { console };
  bare.self = bare;
  vm.createContext(bare);
  assert.throws(
    () => vm.runInContext(read('renderer/game-features.js'), bare),
    'родитель без ядер обязан падать (порядок загрузки)',
  );
  const noCore2 = { console };
  noCore2.self = noCore2;
  vm.createContext(noCore2);
  vm.runInContext(read('renderer/game-features-core.js'), noCore2);
  assert.throws(
    () => vm.runInContext(read('renderer/game-features.js'), noCore2),
    'родитель без core2 обязан падать (порядок загрузки)',
  );
});

test('группа A 2.3.0: R30 mapMode truncated и avgDamage без урона боя', () => {
  const GF = require('../renderer/game-features.js');
  const feed = Array.from({ length: 12 }, (_, i) => ({
    map: 'M' + (i % 2),
    mode: 'regular',
    result: i % 3 ? 'win' : 'loss',
    damage: i === 0 ? undefined : 1000 + i * 100,
  }));
  const r = GF.computeMapModeStats(feed);
  assert.equal(r.truncated, false);
  assert.equal(r.maps[0].damageBattles, 5);
  assert.equal(r.maps[0].avgDamage, 1600);
});

test('U05-230: momentum carry-forward внутри окна, старый танк без строки, isValidDay арифметика', () => {
  const Core = require('../renderer/game-features-core.js');
  assert.equal(Core.isValidDay('2024-02-29'), true);
  assert.equal(Core.isValidDay('2023-02-29'), false);
  assert.equal(Core.isValidDay('1900-02-29'), false);
  assert.equal(Core.isValidDay('2000-02-29'), true);
  assert.equal(Core.isValidDay('2026-04-31'), false);
  assert.equal(Core.isValidDay('2026-13-01'), false);
  assert.equal(Core.isValidDay('2026-00-10'), false);
  // Танк 1: база 30д назад, вход 10д назад (не в последний день) —
  // carry-forward внутри окна обязан дать строку. Танк 2: последний
  // вход раньше базы — db=0, строки нет. Танк 3: '049'/'49' один танк.
  const snap = {
    '2026-11-01': {
      1: { b: 100, w: 50, d: 100000 },
      2: { b: 100, w: 50, d: 100000 },
      '049': { b: 100, w: 50, d: 100000 },
    },
    '2026-11-21': { 1: { b: 110, w: 56, d: 120000 }, 49: { b: 110, w: 56, d: 120000 } },
    '2026-12-01': { 9: { b: 3, w: 1, d: 3000 } },
  };
  const m = Core.computeTankMomentum(snap, { days: [30] });
  const ids = m.windows[30].rows.map((r) => r.tankId).sort((a, b) => a - b);
  assert.deepEqual(ids, [1, 49]);
  assert.equal(m.windows[30].rows.find((r) => r.tankId === 1).battles, 10);
});
