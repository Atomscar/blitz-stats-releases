// Blitz Stats — тесты integrity-core6.js (распил порция 5 integrity.js
// 1144->617): манифест/staged-ремонт вынесены дословно, API родителя
// прежний (40 ключей, порядок), реэкспорты — те же ссылки.
// Запуск: node --test tools/integrity-core6.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SRC = path.join(__dirname, '..');
const Core = requireHere('../integrity-core6.js');
const Integrity = requireHere('../integrity.js');

test('реэкспорт из integrity.js — те же ссылки (===), API прежний (40 ключей)', () => {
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
  for (const key of Object.keys(Core)) assert.equal(Integrity[key], Core[key], key);
  assert.deepEqual(Object.keys(Core).sort(), [
    'applyStagedPlan',
    'buildManifest',
    'parseManifest',
    'scanStagedRepairPlan',
    'serializeManifest',
    'signManifest',
    'verifyManifestSignature',
    'verifyStagedRepairPlan',
  ]);
});

test('манифест: сборка/сериализация/парсинг/подпись — roundtrip, порча — отказ', () => {
  const sha = crypto.createHash('sha256').update('main').digest('hex');
  // DH0106D17-ZLN03: частичный манифест не собирается — фикстура несёт
  // все ключевые файлы поставки плюс проверяемый main.js.
  const keyEntries = Integrity.KEY_FILES.map((path) => ({ path, size: 4, sha256: sha }));
  const manifest = Core.buildManifest(
    '2.3.0',
    [...keyEntries, { path: 'main.js', size: 4, sha256: sha }],
    '2026-12-12T00:00:00.000Z',
  );
  const bytes = Core.serializeManifest(manifest);
  const parsed = Core.parseManifest(bytes);
  assert.equal(parsed.version, '2.3.0');
  assert.equal(parsed.files['main.js'].sha256, sha);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const signature = Core.signManifest(bytes, priv);
  assert.equal(Core.verifyManifestSignature(bytes, signature, pub).ok, true);
  const tampered = Buffer.from(bytes.toString('utf8').replace('2.3.0', '2.3.1'), 'utf8');
  assert.equal(Core.verifyManifestSignature(tampered, signature, pub).ok, false);
  assert.throws(() => Core.buildManifest('2.3.0', [], '2026-12-12T00:00:00.000Z'));
});

test('staged-ремонт: нет плана — none, битый план — broken, план без хэша — throw', () => {
  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'core6-'));
  assert.equal(Core.scanStagedRepairPlan(stagingDir, '2.3.0').state, 'none');
  assert.equal(Core.scanStagedRepairPlan('', '2.3.0').state, 'broken');
  assert.throws(() => Core.applyStagedPlan({ files: [{ rel: 'main.js', from: 'x', to: 'y' }] }));
});

test('регистрация: build/asar/startup/catch/minify, ядро перед integrity.js, лимиты строк', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('integrity-core6.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('integrity-core6.js') < pkg.build.files.indexOf('integrity.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('integrity-core6.js') >= 0);
  assert.ok(ordering.indexOf('integrity-core6.js') < ordering.indexOf('integrity.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'integrity-core6.js',") >= 0);
  assert.ok(startup.indexOf("'integrity-core6.js',") < startup.indexOf("'integrity.js',"));
  const minify = fs.readFileSync(path.join(SRC, 'tools', 'minify-stage.js'), 'utf8');
  const sensitive = minify.slice(
    minify.indexOf('const SENSITIVE'),
    minify.indexOf('];', minify.indexOf('const SENSITIVE')),
  );
  assert.ok(sensitive.indexOf("'integrity-core6.js',") >= 0);
  assert.ok(sensitive.indexOf("'integrity-core6.js',") < sensitive.indexOf("'integrity.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['integrity-core6.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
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
    ratchet.grandfathered['integrity-core6.js'] === undefined ||
      ratchet.grandfathered['integrity-core6.js'] > 600,
    'grandfathered только для >600: integrity-core6.js',
  ); // фаза32: cap в baseline
});
