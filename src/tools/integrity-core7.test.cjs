// Blitz Stats — тесты integrity-core7.js (распил порция 6 integrity.js
// 617->513, финальный trim ≤560): repairReportText/safeReportField
// вынесены дословно, API родителя прежний (40 ключей, порядок),
// реэкспорт — та же ссылка, запись grandfathered убрана.
// Запуск: node --test tools/integrity-core7.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SRC = path.join(__dirname, '..');
const Core = requireHere('../integrity-core7.js');
const Integrity = requireHere('../integrity.js');

test('реэкспорт из integrity.js — та же ссылка (===), API прежний (40 ключей)', () => {
  assert.deepEqual(Object.keys(Integrity), [
    'MANIFEST_REL',
    'MANIFEST_SIG_REL',
    'ASAR_REL',
    'ASAR_PREFIX',
    'MANIFEST_EXEMPT',
    'KEY_FILES',
    'isSafeRelPath',
    'isAsarEntryPath',
    'isLockedClassPath',
    'sha256Buffer',
    'sha256FileRange',
    'parseAsarHeader',
    'flattenAsarHeader',
    'readAsarIndex',
    'writeAsar',
    'walkInstallDir',
    'collectShippedFiles',
    'buildManifest',
    'serializeManifest',
    'parseManifest',
    'signManifest',
    'verifyManifestSignature',
    'checkManifestFreshness',
    'isInsideDir',
    'verifyInstall',
    'integrityDetail',
    'crc32',
    'writeRepairZip',
    'parseZipCentralDirectory',
    'parseZipEntries',
    'defaultFetchRange',
    'downloadRepairFiles',
    'applyRepair',
    'verifyStagedAsar',
    'scanStagedRepairPlan',
    'verifyStagedRepairPlan',
    'applyStagedPlan',
    'recoverRepairJournal',
    'buildSwapScript',
    'repairReportText',
  ]);
  assert.equal(Integrity.repairReportText, Core.repairReportText);
  // Группа E: + свежесть/cleanReportLine/подпись из core5/core6 (лимиты строк).
  // Ремонт LU-MF: + validateRepairPlan из core3 (628 > 600); публичный
  // API integrity.js выше прежний (40 ключей), помощник наружу не реэкспортируется.
  // Ф39-B: + KEY_FILES/walkInstallDir/parseManifest (madge sweep: циклы
  // integrity<->core5 и core5<->core6 через ленивые require родителя).
  assert.deepEqual(Object.keys(Core).sort(), [
    'KEY_FILES',
    'checkManifestFreshness',
    'cleanReportLine',
    'parseManifest',
    'repairReportText',
    'safeReportField',
    'signManifest',
    'validateRepairPlan',
    'verifyManifestSignature',
    'walkInstallDir',
  ]);
  assert.equal(Integrity.walkInstallDir, Core.walkInstallDir);
  assert.equal(Integrity.parseManifest, Core.parseManifest);
  assert.deepEqual(Integrity.KEY_FILES, Core.KEY_FILES.slice());
  assert.equal(Integrity.validateRepairPlan, undefined);
  assert.equal(Integrity.checkManifestFreshness, Core.checkManifestFreshness);
  assert.equal(Integrity.signManifest, Core.signManifest);
  assert.equal(Integrity.verifyManifestSignature, Core.verifyManifestSignature);
});

test('отчёт: состав, редакция секретов/путей, бросающие getter-ы — без throw', () => {
  const text = Core.repairReportText({
    version: '2.3.0',
    outcome: 'ok',
    bad: [{ path: 'main.js', reason: 'hash' }],
    extra: ['x.js'],
    downloaded: ['a.js'],
    downloadedBytes: 10,
    applied: ['b.js'],
    stagedCount: 1,
    error: 'token=abc123 C:\\Users\\bob\\app mail a@b.com',
  });
  assert.ok(text.includes('Целостность файлов Blitz Stats 2.3.0: ok'));
  assert.ok(text.includes('Битые/пропавшие (1): main.js [hash]'));
  assert.ok(text.includes('Докачано целевым ремонтом (1, 10 байтов): a.js' /* П28OH28 */));
  assert.ok(text.includes('Ждёт применения при перезапуске файлов: 1'));
  assert.ok(!text.includes('abc123'));
  assert.ok(!text.includes('bob'));
  assert.ok(!text.includes('a@b.com'));
  const evil = {};
  Object.defineProperty(evil, 'version', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(typeof Core.repairReportText(evil), 'string');
  assert.equal(Core.safeReportField(evil, 'version'), null);
  assert.equal(typeof Core.repairReportText(null), 'string');
});

test('регистрация: build/asar/startup/catch/minify, ядро перед integrity.js, лимиты строк', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('integrity-core7.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('integrity-core7.js') < pkg.build.files.indexOf('integrity.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('integrity-core7.js') >= 0);
  assert.ok(ordering.indexOf('integrity-core7.js') < ordering.indexOf('integrity.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'integrity-core7.js',") >= 0);
  assert.ok(startup.indexOf("'integrity-core7.js',") < startup.indexOf("'integrity.js',"));
  const minify = fs.readFileSync(path.join(SRC, 'tools', 'minify-stage.js'), 'utf8');
  const sensitive = minify.slice(
    minify.indexOf('const SENSITIVE'),
    minify.indexOf('];', minify.indexOf('const SENSITIVE')),
  );
  assert.ok(sensitive.indexOf("'integrity-core7.js',") >= 0);
  assert.ok(sensitive.indexOf("'integrity-core7.js',") < sensitive.indexOf("'integrity.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['integrity-core7.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('integrity-core7.js') <= capFor('integrity-core7.js', 550),
    'core7=' + lines('integrity-core7.js'),
  );
  assert.ok(
    lines('integrity-core6.js') <= capFor('integrity-core6.js', 550),
    'core6=' + lines('integrity-core6.js'),
  );
  assert.ok(
    lines('integrity.js') <= capFor('integrity.js', 560),
    'integrity=' + lines('integrity.js'),
  );
  assert.ok(
    ratchet.grandfathered['integrity.js'] === undefined ||
      ratchet.grandfathered['integrity.js'] > 600,
    'grandfathered только для >600: integrity.js',
  ); // фаза32: cap в baseline
  assert.ok(
    ratchet.grandfathered['integrity-core7.js'] === undefined ||
      ratchet.grandfathered['integrity-core7.js'] > 600,
    'grandfathered только для >600: integrity-core7.js',
  ); // фаза32: cap в baseline
  assert.ok(ratchet.comment.includes('распил порция 6 integrity (финальный trim)'));
});

test('validateRepairPlan: пустой план, дубль по регистру и небезопасный путь', async () => {
  const manifest = { files: {} };
  assert.deepEqual(await Core.validateRepairPlan([], manifest, '/staging', '/app'), {
    asarPaths: [],
    outsidePaths: [],
  });
  await assert.rejects(
    Core.validateRepairPlan(
      // ASAR_REL staging-файла не требует: второй путь того же
      // fold-ключа обязан упасть как дубль до любых мутаций.
      ['resources/app.asar', 'RESOURCES/APP.ASAR'],
      { files: { 'resources/app.asar': {}, 'RESOURCES/APP.ASAR': {} } },
      '/s',
      '/a',
    ),
    /дублирующийся путь/,
  );
  await assert.rejects(
    Core.validateRepairPlan(['../evil.js'], { files: { '../evil.js': {} } }, '/s', '/a'),
    /небезопасный путь/,
  );
  await assert.rejects(
    Core.validateRepairPlan(['missing.js'], manifest, '/s', '/a'),
    /файла нет в манифесте/,
  );
});
