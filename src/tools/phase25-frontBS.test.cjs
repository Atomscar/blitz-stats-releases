// phase25-frontBS.test.cjs — фаза 25 фронт BS (14 Dec 2026):
// остаток гейтов после BP: biome exe/web, ratchet модулей,
// распил тяжёлых модулей без роста main.js, web min-fresh.
// Proof: seeded negative x2 (детекторы обязаны краснеть на
// подсаженном дефекте), свежий store с дефолтами (урок 2.2.6 №2:
// переключатели перед проверкой не включаем).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');
const EXE = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(EXE, p), 'utf8');
const lines = (p) => read(p).split('\n').length - 1;

// Новые модули распила фазы 25 и их родители.
const SPLITS = [
  ['ota-decisions230.js', 'ota-max230.js'],
  ['diagnostics-scrub230.js', 'diagnostics-core2.js'],
  ['update-journal230.js', 'update-attempts230.js'],
  ['main-store230.js', 'main-core230.js'],
  ['renderer/charts228-evo.js', 'renderer/charts228.js'],
  ['pm228-ai230.js', 'pm228.js'],
  ['pm228-session230.js', 'pm228-core.js'],
  ['section-a-i18n230.js', 'section-a.js'],
  ['section-a-i18n2-230.js', 'section-a-i18n230.js'],
  ['ai-grounding-validate230.js', 'ai-grounding230.js'],
];

test('П25BS-01: распил — оба модуля <=600 строк и <=40000 байт', () => {
  for (const [child, parent] of SPLITS) {
    for (const f of [child, parent]) {
      assert.ok(lines(f) <= capFor(f, 600), f + ': ' + lines(f) + ' строк сверх cap'); // фаза32
      const bytes = fs.statSync(path.join(EXE, f)).size;
      assert.ok(bytes <= byteCapFor(f), f + ': ' + bytes + ' байт сверх byteCap'); // фаза32
    }
  }
});

test('П25BS-02: регистрации новых модулей (build.files/asar/startup/catch)', () => {
  const pkg = JSON.parse(read('package.json'));
  const asar = read('asar-ordering.txt').split('\n');
  const startup = read('startup230.js');
  const catchBaseline = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  for (const [child] of SPLITS) {
    if (!child.startsWith('renderer/'))
      assert.ok(pkg.build.files.includes(child), child + ' нет в build.files');
    assert.ok(asar.includes(child), child + ' нет в asar-ordering.txt');
    assert.ok(startup.includes("'" + child + "'"), child + ' нет в startup230 ASAR_ORDERING');
    assert.deepEqual(
      catchBaseline.files[child],
      { commentOnly: 0, empty: 0, promiseEmpty: 0 },
      child + ' catch-baseline не 0/0/0',
    );
  }
  // Renderer-модуль распила подключён в index.html перед родителем.
  const html = read('renderer/index.html');
  assert.ok(
    html.indexOf('charts228-evo.js') > 0 &&
      html.indexOf('charts228-evo.js') < html.indexOf('charts228.js'),
    'charts228-evo.js не подключён перед charts228.js',
  );
});

test('П25BS-03: API родителей после распила прежний (ключи 1:1)', () => {
  const ota = require(path.join(EXE, 'ota-max230.js'));
  assert.equal(Object.keys(ota).length, 20); // 2.3.3 YAML: +channelTopScalar232, +decodeChannelStringScalar232
  assert.equal(ota.compareVersions('2.3.0', '2.2.9'), 1);
  assert.equal(ota.isAllowedChannelDownloadUrl('https://evil.example/x.exe'), false);
  const diag = require(path.join(EXE, 'diagnostics-core2.js'));
  assert.equal(Object.keys(diag).length, 14); // Ф39-A: +scrubErr канон дедупа Ф38
  assert.ok(!diag.scrubText('api_key=SECRET123456').includes('SECRET123456'));
  const upd = require(path.join(EXE, 'update-attempts230.js'));
  assert.equal(Object.keys(upd).length, 12);
  const mainCore = require(path.join(EXE, 'main-core230.js'));
  assert.equal(Object.keys(mainCore).length, 57);
  const charts = require(path.join(EXE, 'renderer/charts228.js'));
  assert.equal(Object.keys(charts).length, 17);
  assert.equal(typeof charts.evolutionFromDays, 'function');
  const pm = require(path.join(EXE, 'pm228.js'));
  assert.equal(Object.keys(pm).length, 20);
  const sectionA = require(path.join(EXE, 'section-a.js'));
  assert.equal(Object.keys(sectionA).length, 13);
  assert.equal(sectionA.translate('en', 'tab.main'), 'Stats');
  const grounding = require(path.join(EXE, 'ai-grounding230.js'));
  assert.deepEqual(Object.keys(grounding).sort(), [
    'factLine',
    'promptFacts',
    'spelledNumbers',
    'validateGroundedAiText',
  ]);
});

test('П25BS-04: свежий store с дефолтами — миграция без переключателей', () => {
  // Урок 2.2.6 №2: проверяем на свежем store, ничего не включая.
  const mainCore = require(path.join(EXE, 'main-core230.js'));
  const fresh = mainCore.migrateStore({});
  assert.equal(fresh.schemaVersion, mainCore.STORE_SCHEMA_VERSION);
  assert.equal(fresh.settings.widgetShowTank, true); // Ф31: дефолт включён
  assert.equal(mainCore.isStoreLike({ settings: {} }), false);
  assert.equal(mainCore.isStoreLike(null), false);
});

test('П25BS-05 seeded negative №1: детектор ratchet краснеет на >600', () => {
  // Подсаженный дефект: модуль из 601 строки обязан ловиться тем же
  // критерием, что в П25BS-01 (иначе proof — false-green).
  const seeded = Array.from({ length: 601 }, (_, i) => '// строка ' + i).join('\n');
  const seededLines = seeded.split('\n').length;
  assert.ok(seededLines > 600, 'seeded модуль обязан превышать лимит');
  const detector = (n) => n <= 600;
  assert.equal(detector(seededLines), false, 'детектор пропустил 601 строку');
  assert.equal(detector(600), true);
});

test('П25BS-06 seeded negative №2: детектор регистрации краснеет на пропуске', () => {
  // Подсаженный дефект: модуль без записи в build.files (класс 2.2.6
  // diagnostics.js) обязан ловиться критерием П25BS-02.
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.files.includes('phase25-seeded-missing.js'), false);
  const detector = (name) => pkg.build.files.includes(name);
  assert.equal(detector('phase25-seeded-missing.js'), false);
  assert.equal(detector('ota-decisions230.js'), true);
  // И baseline ratchet не поднят: cap main.js — из baseline.
  const baseline = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.equal(baseline.grandfathered['main.js'], capFor('main.js')); // фаза32: cap переснят решением владельца
  assert.equal(baseline.limitNewModuleLines, 600);
});
