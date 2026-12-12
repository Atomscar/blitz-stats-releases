// plic2-pdiag228.test.cjs — ПЛИЦ2+ПДИАГ 2.2.8 (глубокий анализ 11:06/11:26):
// TDZ revoked, токен привязан к ПК, exp-границы, битые ответы сервера,
// скраббинг секретов во всех формах, очередь/flush/enqueue без потерь.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'server-license-v2.js'));
const D = require(path.join(ROOT, 'diagnostics.js'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = publicKey.export({ format: 'jwk' });
const NOW = Date.now();
const DAY = 86400000;
const sign = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return (
    body + '.' + crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64url')
  );
};
const good = {
  kid: 'ed25519-1',
  keyId: 'abc',
  plan: 'pro-30',
  fingerprint: 'FP_THIS_PC',
  iat: NOW,
  exp: NOW + 14 * DAY,
  expiresAt: NOW + 30 * DAY,
};
const deps = (fetchImpl, stored) => {
  const store = Object.assign({}, stored || {});
  return {
    fetch: fetchImpl,
    publicKeyJwk: jwk,
    fs,
    _store: store,
    safeStorage: {
      get: (k) => store[k] || null,
      set: (k, v) => {
        store[k] = v;
      },
      remove: (k) => {
        delete store[k];
      },
    },
  };
};
const jsonRes = (obj, status) => async () => ({ status: status || 200, json: async () => obj });
const FP = { fingerprint: 'FP_THIS_PC', components: {} };

test('ПЛИЦ2 токен: exp обязателен, конечен, в grace-окне', () => {
  assert.equal(L.verifyOfflineToken(sign({ ...good, exp: undefined }), jwk, NOW).valid, false);
  assert.equal(
    L.verifyOfflineToken(sign({ ...good, exp: NOW + 3650 * DAY }), jwk, NOW).valid,
    false,
  );
  assert.equal(
    L.verifyOfflineToken(sign({ ...good, exp: String(NOW + DAY) }), jwk, NOW).valid,
    false,
  );
  assert.equal(L.verifyOfflineToken(sign(good), jwk, NOW).valid, true);
});

test('ПЛИЦ2 битые ответы и чужой ПК не дают Pro и не затирают токен', async () => {
  let d = deps(jsonRes({ ok: true, token: 'garbage.token', plan: 'pro' }));
  let r = await L.checkLicenseAtStartup(d, 'KEY', FP);
  assert.equal(r.pro, false);
  assert.ok(!d._store[L.OFFLINE_TOKEN_KEY]);
  r = await L.activateViaServer(deps(jsonRes(null)), 'KEY', FP);
  assert.equal(r.ok, false);
  d = deps(
    jsonRes({
      ok: true,
      token: sign({ ...good, fingerprint: 'FP_OTHER' }),
      plan: 'pro-30',
      serverTime: NOW,
    }),
  );
  r = await L.activateViaServer(d, 'KEY', FP);
  assert.equal(r.ok, false);
  d = deps(jsonRes({ ok: false, reason: 'expired' }), {
    [L.OFFLINE_TOKEN_KEY]: sign({ ...good, expiresAt: NOW - DAY, exp: NOW + 13 * DAY }),
  });
  r = await L.checkLicenseAtStartup(d, 'KEY', FP);
  assert.equal(r.pro, false);
});

test('ПЛИЦ2 deactivate 500 не удаляет токен; мусорные сроки fail-closed', async () => {
  const d = deps(jsonRes({ ok: true }, 500), { [L.OFFLINE_TOKEN_KEY]: sign(good) });
  const r = await L.deactivateViaServer(d, 'KEY', FP);
  assert.equal(r.ok, false);
  assert.ok(d._store[L.OFFLINE_TOKEN_KEY]);
  assert.notEqual(L.formatLicenseRemaining('junk', NOW).kind, 'perpetual');
  assert.equal(L.daysLeftUntil(NaN, NOW), 0); // ПЛИЦ2-230: мусорный срок fail-closed, не бессрочно
  assert.equal(
    L.resolveKeyExpiry({
      tokenValid: true,
      tokenExpiresAt: 'junk',
      storedExpiresAt: null,
      nowMs: NOW,
    }).expired,
    true,
  );
  assert.equal(L.sanitizeServerTime('junk'), null);
});

test('ПЛИЦ2 import/export честные отказы, TDZ в main нет', () => {
  const tmp = '/tmp/blitz-lic-' + process.pid + '.blitz-license';
  fs.writeFileSync(tmp, '{broken');
  assert.equal(L.importLicenseFile(deps(null), tmp).ok, false);
  fs.writeFileSync(
    tmp,
    JSON.stringify({
      format: 'blitz-license-v1',
      keyId: 'abc',
      token: sign({ ...good, fingerprint: 'FP_OTHER' }),
    }),
  );
  assert.equal(L.importLicenseFile(deps(null), tmp).ok, false);
  fs.unlinkSync(tmp);
  assert.equal(L.exportLicenseFile(deps(null), tmp, 'abc', null).ok, false);
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const seg = main.slice(
    main.indexOf('function licenseState()'),
    main.indexOf('function licenseState()') + 6000,
  );
  assert.ok(seg.indexOf('const keyFields') < seg.indexOf('...keyFields'));
});

test('ПДИАГ scrub: JSON, голые ключи, заголовки, пути с пробелами', () => {
  const cases = [
    ['{"access_token":"FAKEtokenValue123"}', 'FAKEtokenValue123'],
    ['x-goog-api-key: AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKE12', 'AIzaSyFAKE'],
    ['key sk-or-v1-FAKEFAKEFAKEFAKEFAKEFAKEFAKE end', 'sk-or-v1-FAKE'],
    // nosemgrep: detected-jwt-token -- фиктивный JWT для теста scrub
    ['tok eyJhbGciOiJFZERTQSJ9.eyJwbGFuIjoicHJvIn0.FAKEsignatureFAKE', 'eyJhbGci'],
    ['Authorization: Token FAKEtokenValue123', 'FAKEtokenValue123'],
    ['Cookie: a=FAKEone111; session=FAKEtwo222', 'FAKEtwo222'],
    ['password="correct horse battery"', 'horse'],
    ['https://discord.com/api/webhooks/123456789/FAKEwebhookTokenXYZ', 'FAKEwebhook'],
    ['ghp_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE1234', 'ghp_FAKE'],
    ['C:\\Users\\Ivan Petrov\\AppData\\x.log', 'Petrov'],
    ['redirect?token%3DFAKEtokenValue123%26x%3D1', 'FAKEtokenValue123'],
    ['mac AA:BB:CC:DD:EE:FF seen', 'AA:BB:CC'],
  ];
  for (const [input, secret] of cases) assert.ok(!D.scrubText(input, []).includes(secret), input);
  assert.ok(
    !D.scrubText('u?k=FAKE%20secret%2Fvalue', ['FAKE secret/value']).includes('FAKE%20secret'),
  );
});

test('ПДИАГ buildReport не теряется, counters и masteryDiag чистые', () => {
  const many = Array.from({ length: 100 }, (_, i) => ({
    id: 'c' + i,
    title: 'T',
    status: 'ok',
    detail: 'x'.repeat(2000),
    checkedAt: '',
  }));
  const big = D.buildReport({
    kind: 'error',
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    installId: 'a'.repeat(64),
    diagnostics: many,
    counters: { battlesSeen: Infinity, refreshes: -5, errors: 1.5, uptimeSec: NaN },
    error: { name: 'Error', message: 'boom', stack: 'at x' },
    logTail: [],
    masteryDiag: { access_token: 'FAKEtokenValue123', shape: { ok: 1 } },
  });
  assert.equal(big.ok, true, JSON.stringify(big.problems));
  assert.ok(Object.values(big.report.counters).every((n) => Number.isInteger(n) && n >= 0));
  assert.ok(!JSON.stringify(big.report).includes('FAKEtokenValue123'));
});

test('ПДИАГ очередь: параллельный flush один, битые элементы дропаются', async () => {
  const mem = {
    _d: null,
    existsSync: () => mem._d !== null,
    readFileSync: () => mem._d,
    writeFileSync: (p, d) => {
      mem._d = String(d);
    },
    mkdirSync: () => {},
    renameSync: () => {},
    unlinkSync: () => {},
    openSync: () => 1,
    writeSync: () => 0,
    fsyncSync: () => {},
    closeSync: () => {},
    readdirSync: () => [],
    statSync: () => ({ size: 0, mtimeMs: 0 }),
  };
  const q = new D.ReportQueue({ filePath: '/tmp/q.json', fs: mem });
  q.items = [{ kind: 'error', error: { message: 'only' } }];
  q.loaded = true;
  let sends = 0;
  const send = async () => {
    sends++;
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true };
  };
  await Promise.all([q.flush(send), q.flush(send)]);
  assert.equal(sends, 1);
  mem._d = JSON.stringify([
    { kind: 'error' },
    { nope: 1 },
    {
      kind: 'work',
      app: 'blitz-stats',
      version: '1',
      platform: 'win32',
      installId: 'a'.repeat(64),
      sentAt: new Date().toISOString(),
      diagnostics: [],
      counters: {},
    },
  ]);
  assert.equal(new D.ReportQueue({ filePath: '/tmp/q2.json', fs: mem }).load().length, 1);
});

test('ПДИАГ enqueue упал — не ok и не подавлено', async () => {
  const pipe = D.createErrorReportPipeline({
    queue: {
      enqueue: () => false,
      size: () => 0,
      flush: async () => ({ sent: 0, kept: 0, failed: false }),
    },
    buildReport: async () => ({ kind: 'error', error: { message: 'x' } }),
    sendReport: async () => ({ ok: true }),
  });
  const r1 = await pipe.reportError(new Error('disk full case'));
  const r2 = await pipe.reportError(new Error('disk full case'));
  assert.equal(r1.ok, false);
  assert.notEqual(r2.suppressed, true);
});
