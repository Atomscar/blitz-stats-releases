// Blitz Stats — тесты integrity-core5.js (распил порция 4 integrity.js
// 1701->1144): проверка установки вынесена дословно, API родителя
// прежний (40 ключей, порядок), реэкспорты — те же ссылки.
// Запуск: node --test tools/integrity-core5.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SRC = path.join(__dirname, '..');
const Core = requireHere('../integrity-core5.js');
const Integrity = requireHere('../integrity.js');

test('реэкспорт из integrity.js — те же ссылки (===), API прежний (40 ключей)', () => {
  assert.equal(Object.keys(Integrity).length, 40);
  assert.equal(Integrity.checkManifestFreshness, Core.checkManifestFreshness);
  assert.equal(Integrity.verifyInstall, Core.verifyInstall);
  assert.equal(Integrity.integrityDetail, Core.integrityDetail);
  assert.equal(Integrity.MANIFEST_REL, Core.MANIFEST_REL);
  assert.equal(Integrity.MANIFEST_SIG_REL, Core.MANIFEST_SIG_REL);
  assert.deepEqual(Integrity.MANIFEST_EXEMPT, [...Core.MANIFEST_EXEMPT]);
  assert.deepEqual(Integrity.KEY_FILES, [...Core.KEY_FILES]);
  assert.deepEqual(Object.keys(Core).sort(), [
    'KEY_FILES',
    'MANIFEST_EXEMPT',
    'MANIFEST_REL',
    'MANIFEST_SIG_REL',
    'checkManifestFreshness',
    'cleanReportLine',
    'integrityDetail',
    'verifyInstall',
    'verifyStagedAsar',
  ]);
  // Группа E: свежесть/cleanReportLine живут в core7, ссылки те же.
  const Core7 = requireHere('../integrity-core7.js');
  assert.equal(Core.checkManifestFreshness, Core7.checkManifestFreshness);
  assert.equal(Core.cleanReportLine, Core7.cleanReportLine);
  assert.equal(Integrity.verifyStagedAsar, Core.verifyStagedAsar);
});

test('константы манифеста: значения, заморозка, копия наружу не мутирует', () => {
  assert.equal(Core.MANIFEST_REL, 'resources/integrity-manifest.json');
  assert.equal(Core.MANIFEST_SIG_REL, 'resources/integrity-manifest.json.sig');
  assert.deepEqual(
    [...Core.MANIFEST_EXEMPT],
    [
      'resources/integrity-manifest.json',
      'resources/integrity-manifest.json.sig',
      'Uninstall.exe',
      '.blitz-stats-install',
      '.blitz-stats-staging', // П25CW-QS01
      '.blitz-stats-backup',
    ], // П25CS-QG01
  );
  assert.equal(Object.isFrozen(Core.MANIFEST_EXEMPT), true);
  assert.equal(Object.isFrozen(Core.KEY_FILES), true);
  assert.equal(Core.KEY_FILES[0], 'Blitz Stats.exe');
  assert.equal(Core.KEY_FILES.length, 10); // фаза 47: + renderer/toast.html (цель loadFile)
  Integrity.MANIFEST_EXEMPT.push('evil.dll');
  assert.equal(Integrity.MANIFEST_EXEMPT.includes('evil.dll'), false);
});

test('checkManifestFreshness: свежий ok, откат sequence и срок — отказ', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  assert.deepEqual(
    Core.checkManifestFreshness(
      { version: '2.3.0', generatedAt: '2026-12-12T00:00:00.000Z', sequence: 5 },
      { now, appVersion: '2.3.0', lastSeenSequence: 5 },
    ),
    { ok: true, issues: [] },
  );
  const regressed = Core.checkManifestFreshness({ sequence: 4 }, { now, lastSeenSequence: 5 });
  assert.equal(regressed.ok, false);
  assert.deepEqual(regressed.issues, ['manifest-sequence-regressed']);
  const expired = Core.checkManifestFreshness(
    { generatedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-02T00:00:00.000Z' },
    { now },
  );
  assert.equal(expired.ok, false);
  assert.deepEqual(expired.issues, ['manifest-expired']);
});

test('integrityDetail: skip без результата, fail без подписи, ok полной проверки', () => {
  assert.equal(Core.integrityDetail(null).status, 'skip');
  // DH0106D17-ZLN48: mode и свежий checkedAt обязательны для ok;
  // фикстуры несут их, чтобы проверялся именно путь подписи.
  assert.equal(
    Core.integrityDetail({
      mode: 'full',
      checkedAt: new Date().toISOString(),
      signature: { ok: false, reason: 'no-signature' },
    }).status,
    'fail',
  );
  const ok = Core.integrityDetail({
    ok: true,
    signature: { ok: true, reason: null },
    issues: [],
    bad: [],
    extra: [],
    total: 12,
    checked: 12,
    mode: 'full',
    checkedAt: new Date().toISOString(),
  });
  assert.equal(ok.status, 'ok');
  assert.ok(ok.detail.includes('12 из 12'));
});

test('verifyInstall: пустой манифест без байтов — честный fail, не зелёный', async () => {
  const r = await Core.verifyInstall({ appDir: SRC, manifest: { files: {} }, mode: 'full' });
  assert.equal(r.ok, false);
  assert.ok(r.issues.includes('empty-manifest'));
  assert.equal(r.signature.ok, false);
  assert.equal(r.total, 0);
  assert.equal(r.checked, 0);
});

test('cleanReportLine: переводы строки и bidi не подделывают строку отчёта', () => {
  assert.equal(Core.cleanReportLine('a\nFAKE ok'), 'a FAKE ok');
  assert.equal(Core.cleanReportLine('a\u202eb'), 'a b');
  assert.equal(Core.cleanReportLine(null), '');
});

test('регистрация: build/asar/startup/catch/minify, ядро перед integrity.js, лимиты строк', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('integrity-core5.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('integrity-core5.js') < pkg.build.files.indexOf('integrity.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('integrity-core5.js') >= 0);
  assert.ok(ordering.indexOf('integrity-core5.js') < ordering.indexOf('integrity.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'integrity-core5.js',") >= 0);
  assert.ok(startup.indexOf("'integrity-core5.js',") < startup.indexOf("'integrity.js',"));
  const minify = fs.readFileSync(path.join(SRC, 'tools', 'minify-stage.js'), 'utf8');
  const sensitive = minify.slice(
    minify.indexOf('const SENSITIVE'),
    minify.indexOf('];', minify.indexOf('const SENSITIVE')),
  );
  assert.ok(sensitive.indexOf("'integrity-core5.js',") >= 0);
  assert.ok(sensitive.indexOf("'integrity-core5.js',") < sensitive.indexOf("'integrity.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['integrity-core5.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('integrity-core5.js') <= capFor('integrity-core5.js', 550),
    'core5=' + lines('integrity-core5.js'),
  );
  assert.ok(
    lines('integrity.js') <= capFor('integrity.js', 1150),
    'integrity=' + lines('integrity.js'),
  );
  assert.ok(
    ratchet.grandfathered['integrity.js'] === undefined ||
      ratchet.grandfathered['integrity.js'] > 600,
    'grandfathered только для >600: integrity.js',
  ); // фаза32: cap в baseline
  assert.ok(
    ratchet.grandfathered['integrity-core5.js'] === undefined ||
      ratchet.grandfathered['integrity-core5.js'] > 600,
    'grandfathered только для >600: integrity-core5.js',
  ); // фаза32: cap в baseline
});
