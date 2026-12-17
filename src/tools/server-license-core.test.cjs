// Blitz Stats — тесты server-license-core.js (распил 2.3.0):
// константы/подпись Ed25519/POST/привязка вынесены из
// server-license-v2.js (1105 строк) дословно, API родителя прежний,
// реэкспорты — те же ссылки. Ключи здесь только тестовые, свои.
// Запуск: node --test tools/server-license-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../server-license-core.js');
const L = requireHere('../server-license-v2.js');
const Fingerprint = requireHere('../fingerprint.js');

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const DAY = 86400000;
const KEY = 'BS-AAAA-BBBB-CCCC-DDDD';
const keyId = crypto
  .createHash('sha256')
  .update('license-key:' + KEY.replace(/[^A-Z0-9]/g, ''), 'utf8')
  .digest('hex')
  .slice(0, 16);
// Фаза31: fingerprint фикстуры обязан быть combinedHash(components) —
// несогласованная идентичность честно режется isWeakFp/tokenMatchesPc
// (OZ06/ZCD01), 'a'*64 при чужих компонентах — слабый отпечаток.
const FP_COMPONENTS = { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) };
const FP = {
  fingerprint: Fingerprint._combinedHash(FP_COMPONENTS),
  components: FP_COMPONENTS,
};
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ed25519-1' };
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64url');
  return body + '.' + sig;
}
const base = {
  typ: 'license',
  aud: 'blitz-stats-license',
  kid: 'ed25519-1',
  keyId,
  plan: 'pro-30',
  fingerprint: FP.fingerprint,
  components: FP.components,
  iat: NOW - 3600000,
  exp: NOW + 13 * DAY,
  expiresAt: NOW + 30 * DAY,
};
const token = sign(base);

test('API родителя прежний, реэкспорты из ядра — те же ссылки (===)', () => {
  assert.deepEqual(Object.keys(L), [
    'USE_SERVER_LICENSE',
    'SERVER_URL',
    'PUBLIC_KEY_JWK',
    'GRACE_MS',
    'DAY_MS',
    'OFFLINE_TOKEN_KEY',
    'daysLeftUntil',
    'offlineGraceAllowsLocalBinding',
    'sanitizeServerTime',
    'tokenMatchesPc',
    'tokenKeyMatches', // П24BA-MC01
    'isWeakFp', // DH1009-EL03
    'formatLicenseRemaining',
    'resolveKeyExpiry',
    'verifyOfflineToken',
    'activateViaServer',
    'checkLicenseAtStartup',
    'validateLicenseOnline',
    'deactivateViaServer',
    'exportLicenseFile',
    'importLicenseFile',
    'licenseAccessInput',
    'accessContractFromLicense',
    'hasDuplicateJsonKeys',
    'parseServerTsMs', // П28JT-KE01: используется main/hwid-license/trial-state-machine
  ]);
  for (const k of [
    'USE_SERVER_LICENSE',
    'SERVER_URL',
    'PUBLIC_KEY_JWK',
    'GRACE_MS',
    'DAY_MS',
    'OFFLINE_TOKEN_KEY',
    'daysLeftUntil',
    'offlineGraceAllowsLocalBinding',
    'sanitizeServerTime',
    'tokenMatchesPc',
    'tokenKeyMatches', // П24BA-MC01
    'formatLicenseRemaining',
    'resolveKeyExpiry',
    'verifyOfflineToken',
    'hasDuplicateJsonKeys',
    'parseServerTsMs',
  ]) {
    assert.equal(L[k], Core[k], k);
  }
  assert.equal(L.GRACE_MS, 14 * DAY);
  assert.equal(L.PUBLIC_KEY_JWK.crv, 'Ed25519');
});

test('срок ключа: известные значения daysLeft/format/resolve/grace', () => {
  assert.equal(Core.daysLeftUntil(null, NOW), null);
  assert.equal(Core.daysLeftUntil(NOW + 5 * 3600000, NOW), 1);
  assert.equal(Core.daysLeftUntil(NOW + 25 * 3600000, NOW), 2);
  assert.equal(Core.daysLeftUntil(NOW - 1, NOW), 0);
  assert.equal(Core.formatLicenseRemaining(null, NOW).kind, 'perpetual');
  assert.equal(Core.formatLicenseRemaining(NOW + 30 * DAY, NOW).daysLeft, 30);
  assert.equal(Core.formatLicenseRemaining(NOW - DAY, NOW).kind, 'expired');
  assert.deepEqual(
    Core.resolveKeyExpiry({ tokenValid: true, tokenExpiresAt: NOW + DAY, nowMs: NOW }),
    { keyExpiresAt: NOW + DAY, expired: false },
  );
  assert.equal(
    Core.offlineGraceAllowsLocalBinding(
      { serverVerified: true, lastOnlineCheckAt: NOW - 15 * DAY },
      NOW,
    ),
    false,
  );
});

test('Ed25519-токен: валиден свой, чужая подпись/kid/план/срок — отказ', () => {
  const ok = Core.verifyOfflineToken(token, jwk, NOW);
  assert.equal(ok.valid, true);
  assert.equal(ok.payload.plan, 'pro-30');
  assert.equal(ok.payload.expiresAt, NOW + 30 * DAY);
  const [body, sig] = token.split('.');
  const tampered = body + '.' + (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
  assert.equal(Core.verifyOfflineToken(tampered, jwk, NOW).reason, 'bad_signature');
  assert.equal(Core.verifyOfflineToken(token, L.PUBLIC_KEY_JWK, NOW).reason, 'bad_signature');
  assert.equal(
    Core.verifyOfflineToken(sign({ ...base, kid: 'other-1' }), jwk, NOW).reason,
    'bad_token',
  );
  assert.equal(
    Core.verifyOfflineToken(sign({ ...base, plan: 'pro-9999' }), jwk, NOW).reason,
    'bad_token',
  );
  assert.equal(
    Core.verifyOfflineToken(sign({ ...base, expiresAt: NOW - DAY }), jwk, NOW).reason,
    'expired',
  );
  assert.equal(Core.tokenMatchesPc(base, FP), true);
  assert.equal(Core.tokenMatchesPc(base, 'e'.repeat(64)), false);
  assert.equal(Core.hasDuplicateJsonKeys('{"a":1,"a":2}'), true);
  assert.equal(Core.hasDuplicateJsonKeys('{"a":1}'), false);
  // ПLV3-230: второй JSON-документ после примитивного корня — отказ.
  for (const bad of ['123 456', 'true false', 'null null', '{"a":1} 2', '[1] [2]']) {
    assert.equal(Core.hasDuplicateJsonKeys(bad), true, bad);
  }
  assert.equal(Core.hasDuplicateJsonKeys('123'), false);
});

test('activate/validate: BS-ключ, план и срок из токена, revoked — отказ', async () => {
  const deps = (data) => ({
    publicKeyJwk: jwk,
    fetch: async () => ({ status: 200, json: async () => data }),
  });
  // Токен для живого Date.now() внутри activate: окно grace вокруг сейчас.
  const now = Date.now();
  const live = sign({
    ...base,
    iat: now - 3600000,
    exp: now + 13 * DAY,
    expiresAt: now + 30 * DAY,
  });
  const ok = await L.activateViaServer(deps({ ok: true, token: live, serverTime: now }), KEY, FP);
  assert.equal(ok.ok, true);
  assert.equal(ok.plan, 'pro-30');
  assert.equal(ok.daysLeft, 30);
  const revoked = await L.validateLicenseOnline(deps({ ok: false, reason: 'revoked' }), KEY, FP);
  assert.equal(revoked.pro, false);
  assert.equal(revoked.reason, 'revoked');
  const badKey = await L.activateViaServer(deps({ ok: true, token: live }), 'x'.repeat(300), FP);
  assert.equal(badKey.reason, 'unknown_key');
});
