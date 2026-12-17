// p7-license-time.test.cjs — п.99 (2.3.0): лицензия/триал, подмена
// времени. Часы назад не продлевают триал и офлайн-токен, часы вперёд
// честно заканчивают, grace не продлевает истёкший ключ.
// Запуск: node --test tools/p7-license-time.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Trial = require('../trial-state-machine.js');
const Lic = require('../server-license-v2.js');

const DAY = Trial.DAY_MS;
const T0 = Date.UTC(2026, 11, 12, 12, 0, 0);

test('99: триал — перевод часов назад не продлевает', () => {
  // ПAN4-230: без issuedAt длину триала не проверить — токен обязан его нести.
  const token = { validSignature: true, issuedAt: T0, endsAt: T0 + 3 * DAY };
  const honest = Trial.evaluateTrial({ now: T0 + 2 * DAY, token, lastServerTime: T0 + 2 * DAY });
  assert.equal(honest.state, 'TRIAL_ACTIVE');
  // Часы откатили на неделю, но серверный якорь уже видел T0+4д.
  const cheated = Trial.evaluateTrial({
    now: T0 - 7 * DAY,
    token,
    lastServerTime: T0 + 4 * DAY,
    anchorLocalAt: T0 + 4 * DAY,
  });
  assert.equal(cheated.clockSkew, true);
  assert.notEqual(cheated.state, 'TRIAL_ACTIVE');
});

test('99: триал — grace после конца, потом честный expired; сервер важнее grace', () => {
  const token = { validSignature: true, issuedAt: T0, endsAt: T0 + 3 * DAY };
  const grace = Trial.evaluateTrial({ now: T0 + 4 * DAY, token });
  assert.equal(grace.state, 'TRIAL_GRACE');
  assert.equal(grace.proAllowed, true);
  const over = Trial.evaluateTrial({ now: T0 + 6 * DAY, token });
  assert.equal(over.state, 'TRIAL_EXPIRED');
  assert.equal(over.proAllowed, false);
  const serverSays = Trial.evaluateTrial({
    now: T0 + 4 * DAY,
    token,
    serverAnswer: { ok: false, reason: 'expired' },
  });
  assert.equal(serverSays.state, 'TRIAL_EXPIRED', 'онлайн-вердикт сразу, grace не спасает');
  const badNow = Trial.evaluateTrial({ now: NaN, token });
  assert.equal(badNow.proAllowed, false, 'битое время никогда не Pro');
});

function makeToken(payload, privateKey) {
  const b64 = (buf) =>
    Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = b64(JSON.stringify(payload));
  return body + '.' + b64(crypto.sign(null, Buffer.from(body, 'utf8'), privateKey));
}

test('99: офлайн-токен лицензии — срок, подмена времени, чужая подпись', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  const payload = {
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    fingerprint: 'a'.repeat(64),
    keyId: '0123456789abcdef', // фаза31: keyId сервера — 16 hex (OE08), 'p7' честно режется
    plan: 'pro',
    iat: T0,
    exp: T0 + 14 * DAY,
    expiresAt: null,
  };
  const token = makeToken(payload, privateKey);
  assert.equal(Lic.verifyOfflineToken(token, jwk, T0 + DAY).valid, true);
  assert.equal(Lic.verifyOfflineToken(token, jwk, T0 + 15 * DAY).reason, 'token_expired');
  // Токен с окном шире grace+скос — подделка срока, отклоняется.
  const wide = makeToken(Object.assign({}, payload, { exp: T0 + 90 * DAY }), privateKey);
  assert.equal(Lic.verifyOfflineToken(wide, jwk, T0 + DAY).valid, false);
  const other = crypto.generateKeyPairSync('ed25519');
  const forged = makeToken(payload, other.privateKey);
  assert.equal(Lic.verifyOfflineToken(forged, jwk, T0 + DAY).reason, 'bad_signature');
});

test('99: истёкший ключ не оживает от grace и отката часов', () => {
  const keyExpiresAt = T0 + 10 * DAY;
  assert.deepEqual(
    Lic.resolveKeyExpiry({ tokenValid: true, tokenExpiresAt: keyExpiresAt, nowMs: T0 + 11 * DAY }),
    { keyExpiresAt, expired: true },
  );
  // Эффективное время main = max(часы, серверное): откат не помогает.
  const effective = Math.max(T0 - 30 * DAY, T0 + 11 * DAY);
  assert.equal(
    Lic.resolveKeyExpiry({ tokenValid: true, tokenExpiresAt: keyExpiresAt, nowMs: effective })
      .expired,
    true,
  );
  assert.equal(Lic.daysLeftUntil(keyExpiresAt, T0), 10);
  assert.equal(Lic.formatLicenseRemaining(null, T0).kind, 'perpetual');
  assert.equal(Lic.formatLicenseRemaining(keyExpiresAt, T0 + 11 * DAY).kind, 'expired');
});
