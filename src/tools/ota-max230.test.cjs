// ota-max230.test.cjs — unit пакета «OTA на максимуме» (2.3.0).
// Полный proof с проводкой main/renderer/NSIS и resume дельты:
// hidden_files/test-ota-max-230.js. Здесь — чистые решения модуля.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const O = require('../ota-max230.js');

test('allowlist: только GitHub-канал Atomscar/blitz-stats-releases', () => {
  assert.equal(
    O.isAllowedChannelDownloadUrl(
      'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe', // П28MS28-MS07 имя установщика обязательно
    ),
    true,
  );
  assert.equal(
    O.isAllowedChannelDownloadUrl(
      'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/BlitzStats-Setup-2.3.0.exe',
    ),
    true,
  );
  for (const u of [
    'https://evil.example/x.exe',
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/evil.exe', // П28MS28-MS07
    'https://github.com/Other/blitz-stats-releases/releases/x.exe',
    'http://github.com/Atomscar/blitz-stats-releases/releases/x.exe',
    'https://github.com:8443/Atomscar/blitz-stats-releases/releases/x.exe',
    'x.exe',
    null,
  ]) {
    assert.equal(O.isAllowedChannelDownloadUrl(u), false, String(u));
  }
});

test('подпись канала: валидная проходит, подмена и мусор — отказ', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const yml = 'version: 2.3.0\n';
  const sig = crypto.sign(null, Buffer.from(yml, 'utf8'), privateKey).toString('base64');
  assert.equal(O.verifyChannelSignatureText(yml, sig + '\n', pub).ok, true);
  assert.equal(O.verifyChannelSignatureText('version: 9.9.9\n', sig, pub).ok, false);
  assert.equal(O.verifyChannelSignatureText(yml, sig + '!!!', pub).ok, false);
  assert.equal(O.verifyChannelSignatureText(yml, '', pub).ok, false);
  assert.equal(O.verifyChannelSignatureText(yml, sig, '').reason, 'no-key');
});

test('stagingPercentage: вне диапазона — invalid, не «всем»/«никому»', () => {
  assert.equal(O.classifyStagingPercentage(null).kind, 'absent');
  assert.equal(O.classifyStagingPercentage(0).pct, 0);
  assert.equal(O.classifyStagingPercentage(100).pct, 100);
  for (const v of [101, -1, 50.5, 'abc', '50abc', NaN, Infinity, true]) {
    assert.equal(O.classifyStagingPercentage(v).kind, 'invalid', String(v));
  }
  assert.equal(O.stagingFromYmlText('version: 2.3.0\n').kind, 'absent');
  assert.equal(O.stagingFromYmlText('stagingPercentage: 0\n').pct, 0);
  assert.equal(O.stagingFromYmlText('stagingPercentage: 150\n').kind, 'invalid');
  assert.equal(
    O.stagingFromYmlText('stagingPercentage: 10\nstagingPercentage: 100\n').kind,
    'invalid',
  );
  assert.equal(O.stagingFromYmlText('foo:\n  stagingPercentage: 0\n').kind, 'absent');
  assert.match(O.stagedRolloutMessage('2.3.0', 10), /поэтапно/);
});

test('прогресс и fallback: честные значения и явная причина', () => {
  assert.equal(O.clampProgressPercent(150), 100);
  assert.equal(O.clampProgressPercent(-5), 0);
  assert.equal(O.clampProgressPercent(NaN), null);
  assert.equal(O.clampProgressPercent('50'), null);
  const msg = O.deltaFallbackMessage({
    reason: 'сбой https://evil.example/x?token=secret',
    version: '2.3.0',
    sizeText: '300 МБ',
  });
  assert.match(msg, /полностью/);
  assert.ok(!msg.includes('evil.example') && !msg.includes('secret'));
});

test('KX26-230: sanitizeReason не течёт составными именами секретов', () => {
  // Пробник пакета секретов 09:00: префикс/суффикс вокруг термина
  // (session/auth/cookie/bearer) во всех формах; значения синтетические.
  const names = ['mySessionId', 'userAuth', 'xCookieValue', 'myBearer'];
  const forms = [
    (n, v) => `fail ${n}=${v} end`,
    (n, v) => `fail ${n}: ${v} end`,
    (n, v) => `{"${n}":"${v}"}`,
    (n, v) => `fail https://example.invalid/x?${n}=${v} end`,
    (n, v) => `{ ${n}: '${v}' }`,
    (n, v) => `<${n}>${v}</${n}>`,
  ];
  names.forEach((n, i) => {
    const v = `SYNTHSECRET${i}XYZ`;
    for (const mk of forms) {
      assert.ok(!O.sanitizeReason(mk(n, v)).includes(v), `${n}: ${mk(n, v)}`);
      assert.ok(!O.deltaFallbackMessage({ reason: mk(n, v) }).includes(v), n);
    }
  });
  assert.ok(!O.sanitizeReason('Authorization: Bearer SYNTHVAL1 end').includes('SYNTHVAL1'));
  // Allowlist: легитимные имена живут во всех формах.
  for (const s of [
    'author=IvanPetrov',
    'tokenCount=12345',
    'hotkey=F9',
    'keyboard=QWERTY',
    'keybind=F9',
    'monkey=George',
    '{"author":"IvanPetrov"}',
    '{"tokenCount":12345}',
    '<author>IvanPetrov</author>',
  ]) {
    const value = s.match(/[=:>]["']?([A-Za-z0-9]+)/)[1];
    assert.ok(O.sanitizeReason(s).includes(value), s);
  }
});

test('гейты: фазы событий, ожидание проверки, ремонт, старый store', () => {
  assert.equal(O.otaEventAccept('update-available', 'check'), true);
  assert.equal(O.otaEventAccept('update-available', 'download'), false);
  assert.equal(O.otaEventAccept('update-downloaded', 'download'), true);
  assert.equal(O.otaEventAccept('error', null), false);
  assert.equal(
    O.downloadGateDecision({ hasUpdate: false, checkInFlight: true }).action,
    'wait-check',
  );
  assert.equal(O.downloadGateDecision({ hasUpdate: true, checkInFlight: false }).action, 'proceed');
  assert.equal(O.repairDecision({ installFailed: false }).action, 'none');
  // Ф31: retry-install только при доказанной паре версий новее текущей
  // (DH1429D16-ZED03); без версий — честная перекачка, не запуск вслепую.
  assert.equal(
    O.repairDecision({ installFailed: true, hasUpdate: true, downloadedVerified: true }).action,
    'redownload',
  );
  assert.equal(
    O.repairDecision({
      installFailed: true,
      hasUpdate: true,
      downloadedVerified: true,
      downloadedVersion: '2.3.1',
      currentVersion: '2.3.0',
    }).action,
    'retry-install',
  );
  assert.equal(O.repairDecision({ installFailed: true, hasUpdate: false }).action, 'manual');
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  assert.equal(
    O.oldStoreUpdateDecision({
      updateAvailable: { version: '2.3.1', downloadUrl: 'https://evil.example/x.exe' },
      currentVersion: '2.3.0',
      compare: cmp,
    }).action,
    'clear',
  );
  assert.equal(
    O.oldStoreUpdateDecision({
      updateAvailable: { version: '2.3.1' },
      currentVersion: '2.3.0',
      compare: cmp,
    }).action,
    'keep-unchecked',
  );
  assert.deepEqual(O.installerLaunchArgs(), ['--updated', '--force-run']);
});
