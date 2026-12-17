// pdk-230.test.cjs — ПDK1–ПDK6 (фронт DK, 2.3.0): строгий ok сервера,
// слабый отпечаток, привязка триал-токена, in-flight по email/deps,
// scout-путь, однодневный период, allowlist вотчлиста, замороженные
// экспорты, капы токена/контракта, postForm-ключ, запись лицензии,
// email-метки, scalar, невидимый ник, hsl-единицы угла.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const net = require(path.join(ROOT, 'net-fetch.js'));
const integ = require(path.join(ROOT, 'integrity.js'));
const hwid = require(path.join(ROOT, 'hwid-license.js'));
const srv = require(path.join(ROOT, 'server-license-v2.js'));
const trial = require(path.join(ROOT, 'trial-client.js'));
const sm = require(path.join(ROOT, 'trial-state-machine.js'));
const setv = require(path.join(ROOT, 'settings-validate.js'));
const ipc = require(path.join(ROOT, 'ipc-validate.js'));
const selfCheck = require(path.join(ROOT, 'self-check.js'));
const Fingerprint = require(path.join(ROOT, 'fingerprint.js'));

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = publicKey.export({ format: 'jwk' });
const jwkStr = JSON.stringify(jwk);
const sign = (payload) => {
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return p + '.' + crypto.sign(null, Buffer.from(p), privateKey).toString('base64url');
};
const now = Date.now();
const DAY = 86400000;
// Фаза31: fingerprint = combinedHash(components) (OZ06), иначе слабый
// отпечаток честно не уходит на сервер и startTrial не делает запрос.
const FP_COMPONENTS = { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) };
const fp = {
  fingerprint: Fingerprint._combinedHash(FP_COMPONENTS),
  components: FP_COMPONENTS,
  available: 3,
};
const licTok = sign({
  typ: 'license',
  aud: 'blitz-stats-license',
  kid: 'ed25519-1',
  iat: now - 1000,
  exp: now + DAY,
  expiresAt: null,
  plan: 'pro',
  fingerprint: fp.fingerprint,
  components: FP_COMPONENTS,
  keyId: '0123456789abcdef', // фаза31: 16 hex (OE08)
});
const store = { get: () => null, set: () => {}, remove: () => {} };

test('ПDK1 ok не-boolean не активирует; слабый fp не уходит на сервер', async () => {
  for (const ok of ['false', 1]) {
    const r = await srv.activateViaServer(
      {
        publicKeyJwk: jwk,
        safeStorage: store,
        fetch: async () => ({ status: 200, json: async () => ({ ok, token: licTok }) }),
      },
      'KEY',
      fp,
    );
    assert.equal(r.ok, false);
  }
  let sent = null;
  const r3 = await srv.activateViaServer(
    {
      publicKeyJwk: jwk,
      safeStorage: store,
      fetch: async (_u, o) => {
        sent = o.body;
        return { status: 200, json: async () => ({ ok: false, reason: 'unknown_key' }) };
      },
    },
    'KEY',
    { fingerprint: 'abc', components: { board: 'RAW-SERIAL-123' } },
  );
  assert.equal(r3.reason, 'weak_fingerprint');
  assert.equal(sent, null);
});

test('ПDK1 бросающий storage при старте не роняет проверку', async () => {
  const r = await srv.checkLicenseAtStartup(
    {
      publicKeyJwk: jwk,
      safeStorage: {
        get: () => {
          throw new Error('disk');
        },
      },
      fetch: async () => ({
        status: 200,
        json: async () => ({ ok: false, reason: 'unknown_key' }),
      }),
    },
    'KEY',
    fp,
  );
  assert.notEqual(r.pro, true);
});

test('ПDK2 триал-токен без fingerprint недействителен', () => {
  const tok = sign({ issuedAt: now - 1000, endsAt: now + 2 * DAY, graceEndsAt: now + 4 * DAY });
  assert.equal(trial.verifyTrialToken(tok, jwkStr, 'f'.repeat(64), now).valid, false);
});

test('ПDK2 startTrial: другой email/deps — собственный запрос и запись', async () => {
  let calls = 0;
  const mkDeps = (s) => ({
    publicKeyJwk: jwkStr,
    storage: s,
    getFingerprint: async () => fp,
    now: () => now,
    fetchImpl: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return {
        status: 200,
        json: async () => ({
          ok: true,
          token: sign({
            typ: 'trial',
            aud: 'blitz-stats-trial',
            plan: 'trial',
            kid: 'ed25519-1',
            issuedAt: now,
            endsAt: now + 3 * DAY,
            graceEndsAt: now + 5 * DAY,
            fingerprint: fp.fingerprint,
            components: FP_COMPONENTS,
          }),
        }),
      };
    },
  });
  const s1 = {};
  const s2 = {};
  const [, r2] = await Promise.all([
    trial.startTrial('one@example.com', mkDeps(s1)),
    trial.startTrial('two@example.com', mkDeps(s2)),
  ]);
  assert.equal(calls, 2);
  assert.ok(s2.trialToken);
  assert.equal(r2.proAllowed, true);
});

test('ПDK2 email с пустой меткой домена отклоняется локально', async () => {
  let calls = 0;
  await trial.startTrial('a@b..c', {
    storage: {},
    getFingerprint: async () => fp,
    fetchImpl: async () => {
      calls++;
      return { status: 409, json: async () => ({ ok: false, reason: 'already_used' }) };
    },
  });
  assert.equal(calls, 0);
});

test('ПDK3 scout-путь, однодневный период, вотчлист, scalar', () => {
  /* П26EE-UH03: scout-канал удалён — неизвестный канал отклоняется с любым путём */
  assert.equal(ipc.validateIpcPayload('scout-battle', ['https://evil.example/x.png']).ok, false);
  assert.equal(ipc.validateIpcPayload('scout-battle', ['../../secret.png']).ok, false);
  assert.equal(ipc.validateIpcPayload('scout-battle', ['C:\\shots\\battle.png']).ok, false);
  assert.equal(ipc.validateIpcPayload('set-custom-period', ['2026-12-01', '2026-12-01']).ok, true);
  assert.equal(
    ipc.validateIpcPayload('save-watchlist', [
      [{ account_id: 1, nickname: 'a', region: 'eu', apiKey: 'SECRET' }],
    ]).ok,
    false,
  );
  assert.equal(ipc.validateIpcPayload('set-widget-display', ['']).ok, false);
  assert.equal(ipc.validateIpcPayload('delete-goal', [-1.5]).ok, false);
});

test('ПDK4 экспорты REGIONS/MANIFEST_EXEMPT не мутируют валидацию', () => {
  setv.REGIONS.push('ru');
  assert.equal(setv.validateRegion('ru'), null);
  integ.MANIFEST_EXEMPT.push('evil.dll');
  assert.equal(integ.MANIFEST_EXEMPT.includes('evil.dll'), false);
  assert.throws(() =>
    integ.parseManifest(
      Buffer.from(
        JSON.stringify({
          app: 'blitz-stats',
          kind: 'integrity-manifest',
          version: '2.3.0',
          generatedAt: 123,
          files: { 'a.js': { size: 1, sha256: 'a'.repeat(64) } },
        }),
      ),
    ),
  );
});

test('ПDK5 капы токена, source и контракта доступа', () => {
  const far = sign({
    iat: now - 1000,
    exp: now + DAY,
    expiresAt: 9e15,
    plan: 'pro-999999',
    fingerprint: fp.fingerprint,
  });
  assert.equal(srv.verifyOfflineToken(far, jwk, now).valid, false);
  assert.notEqual(
    srv.licenseAccessInput({ pro: true, source: 'whatever', daysLeft: 5 }).certainty,
    'confirmed',
  );
  assert.equal(
    sm.buildAccessContract({
      license: { state: 'license_active', certainty: 'confirmed', daysLeft: 99999 },
    }).proAllowed,
    false,
  );
  assert.equal(
    sm.validateAccessContract({
      version: 1,
      state: 'license_active',
      proAllowed: true,
      certainty: 'confirmed',
      reason: 'x'.repeat(5000),
      daysLeft: 99999,
      checkedAt: '1970-01-01T00:00:00.000Z',
    }).ok,
    false,
  );
});

test('ПDK6 postForm-ключ, запись лицензии, ник, hsl turn', async () => {
  const nf = net.createNetFetch({
    http: {
      request: () => {
        throw new Error('must not send');
      },
    },
    https: {
      request: () => {
        throw new Error('must not send');
      },
    },
  });
  await assert.rejects(() => nf.postForm('http://x.test/', { application_id: 'ab cd ef' }));
  assert.equal(
    hwid.buildLocalLicenseRecord({
      key: 'K'.repeat(100000),
      fingerprint: { ...fp, version: { evil: 1 } },
      now,
    }),
    null,
  );
  assert.equal(setv.validateNickname('ab\u034fcd'), null);
  const cTurn = selfCheck.contrastRatio('hsl(0.5turn 100% 50%)', '#ffffff');
  const c180 = selfCheck.contrastRatio('hsl(180 100% 50%)', '#ffffff');
  assert.ok(Math.abs(cTurn - c180) < 0.01);
});
