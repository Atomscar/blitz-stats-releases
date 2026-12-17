// ptrial228.test.cjs — ПТРИАЛ 2.2.8: якорь триала на подписанном server
// issuedAt, битый ok:true не даёт Pro и не затирает токен, таймаут fetch,
// санитарные границы дат, formatDaysLeft без NaN/Infinity.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const tc = require(path.join(ROOT, 'trial-client.js'));
const sm = require(path.join(ROOT, 'trial-state-machine.js'));
const Fingerprint = require(path.join(ROOT, 'fingerprint.js'));
// Фаза31: fingerprint = combinedHash(components) (OZ06/ZCD01).
const FP_COMPONENTS = { board: 'a'.repeat(64), disk: 'b'.repeat(64), uuid: 'c'.repeat(64) };
const FP_HASH = Fingerprint._combinedHash(FP_COMPONENTS);
const DAY = 86400000;
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = JSON.stringify(publicKey.export({ format: 'jwk' }));
const sign = (payload) => {
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return p + '.' + crypto.sign(null, Buffer.from(p, 'utf8'), privateKey).toString('base64url');
};
const storage = (init) => {
  const m = Object.assign({}, init);
  return {
    m,
    get: (k, d) => (k in m ? m[k] : d),
    set: (k, v) => {
      m[k] = v;
    },
  };
};
// EU13-230: komponenty to hashe rdzenia, nie puste {} przy available:3.
const fp = async () => ({
  fingerprint: FP_HASH,
  components: FP_COMPONENTS,
  available: 3,
});
const NOW = 1800000000000;

test('ПТРИАЛ откат часов до старта не растягивает триал офлайн', async () => {
  const token = sign({
    typ: 'trial',
    aud: 'blitz-stats-trial',
    plan: 'trial',
    kid: 'ed25519-1',
    issuedAt: NOW,
    endsAt: NOW + 3 * DAY,
    graceEndsAt: NOW + 5 * DAY,
    fingerprint: FP_HASH,
    components: FP_COMPONENTS,
  });
  const st = storage();
  await tc.startTrial('a@b.co', {
    getFingerprint: fp,
    storage: st,
    publicKeyJwk: jwk,
    now: () => NOW - 10 * DAY,
    // KO11-230: настоящий fetch всегда несёт status; mock без него —
    // битый ответ, а не успешный старт (якорь тогда честно не пишется).
    fetchImpl: async () => ({
      status: 200,
      json: async () => ({ ok: true, trial: { endsAt: NOW + 3 * DAY }, token }),
    }),
  });
  assert.equal(st.m.trialLastServerTime, NOW);
  const off = tc.getStatus({ storage: st, publicKeyJwk: jwk, now: () => NOW - 6 * DAY });
  assert.notEqual(off.state, 'TRIAL_ACTIVE');
});

test('ПТРИАЛ битый ok:true не затирает хороший токен', async () => {
  const good = sign({
    typ: 'trial',
    aud: 'blitz-stats-trial',
    plan: 'trial',
    kid: 'ed25519-1',
    issuedAt: NOW - DAY,
    endsAt: NOW + 2 * DAY,
    graceEndsAt: NOW + 4 * DAY,
    fingerprint: FP_HASH,
    components: FP_COMPONENTS,
  });
  const st = storage({
    trialToken: good,
    trialLastServerTime: NOW - DAY,
    trialAnchorLocalAt: NOW - DAY,
  });
  await tc.checkTrial({
    getFingerprint: fp,
    storage: st,
    publicKeyJwk: jwk,
    now: () => NOW,
    fetchImpl: async () => ({
      status: 200,
      json: async () => ({ ok: true, endsAt: NOW + 2 * DAY, token: 'bad.bad' }),
    }),
  });
  assert.equal(st.m.trialToken, good);
  const r = await tc.startTrial('a@b.co', {
    getFingerprint: fp,
    storage: storage(),
    publicKeyJwk: jwk,
    now: () => NOW,
    fetchImpl: async () => ({ status: 200, json: async () => ({ ok: true, token: 'garbage' }) }),
  });
  assert.equal(r.proAllowed, false);
});

test('ПТРИАЛ evaluate: ok без будущего endsAt и NaN now не дают Pro', () => {
  assert.equal(
    sm.evaluateTrial({ now: NOW, token: null, serverAnswer: { ok: true, endsAt: NOW - DAY } })
      .proAllowed,
    false,
  );
  assert.equal(
    sm.evaluateTrial({ now: NOW, token: null, serverAnswer: { ok: true, endsAt: null } })
      .proAllowed,
    false,
  );
  assert.equal(
    sm.evaluateTrial({
      now: NaN,
      token: { validSignature: true, endsAt: NOW + DAY, graceEndsAt: NOW + 3 * DAY },
      lastServerTime: 'junk',
    }).proAllowed,
    false,
  );
});

test('ПТРИАЛ токен: инверсия grace и 10-летний триал отклоняются', () => {
  assert.equal(
    tc.verifyTrialToken(sign({ issuedAt: NOW, endsAt: NOW + 3 * DAY, graceEndsAt: NOW + DAY }), jwk)
      .valid,
    false,
  );
  assert.equal(
    tc.verifyTrialToken(
      sign({ issuedAt: NOW, endsAt: NOW + 3650 * DAY, graceEndsAt: NOW + 3652 * DAY }),
      jwk,
    ).valid,
    false,
  );
});

test('ПТРИАЛ formatDaysLeft честен на мусоре', () => {
  assert.doesNotMatch(tc.formatDaysLeft(NaN), /NaN/);
  assert.doesNotMatch(tc.formatDaysLeft(Infinity), /Infinity/);
  assert.notEqual(tc.formatDaysLeft(-2), '1 час');
});

test('ПТРИАЛ rate_limited при валидном токене сохраняет Pro, fetch с таймаутом', async () => {
  const good = sign({
    typ: 'trial',
    aud: 'blitz-stats-trial',
    plan: 'trial',
    kid: 'ed25519-1',
    issuedAt: NOW - DAY,
    endsAt: NOW + 2 * DAY,
    graceEndsAt: NOW + 4 * DAY,
    fingerprint: FP_HASH,
    components: FP_COMPONENTS,
  });
  const st = storage({
    trialToken: good,
    trialLastServerTime: NOW - DAY,
    trialAnchorLocalAt: NOW - DAY,
  });
  const r = await tc.startTrial('a@b.co', {
    getFingerprint: fp,
    storage: st,
    publicKeyJwk: jwk,
    now: () => NOW,
    fetchImpl: async () => ({
      status: 429,
      json: async () => ({ ok: false, reason: 'rate_limited' }),
    }),
  });
  assert.equal(r.proAllowed, true);
  const hung = await Promise.race([
    tc
      .checkTrial({
        getFingerprint: fp,
        storage: storage(),
        publicKeyJwk: jwk,
        now: () => NOW,
        timeoutMs: 150,
        fetchImpl: () => new Promise(() => {}),
      })
      .then(() => 'resolved'),
    new Promise((res) => setTimeout(() => res('hung'), 3000)),
  ]);
  assert.equal(hung, 'resolved');
});

test('ПМУТ230 L1/L2/L3/L5/L6: границы триала ровно в срок', () => {
  const token = {
    validSignature: true,
    issuedAt: NOW,
    endsAt: NOW + 3 * DAY,
    graceEndsAt: NOW + 5 * DAY,
  };
  // L1: now ровно endsAt офлайн — уже grace, не active.
  assert.equal(sm.evaluateTrial({ now: token.endsAt, token }).state, 'TRIAL_GRACE');
  // L2: now ровно graceEndsAt — истёк, Pro нет.
  const l2 = sm.evaluateTrial({ now: token.graceEndsAt, token });
  assert.equal(l2.state, 'TRIAL_EXPIRED');
  assert.equal(l2.proAllowed, false);
  // L6: graceEndsAt == endsAt — валидный токен, до срока active.
  const l6 = sm.evaluateTrial({
    now: NOW,
    token: {
      validSignature: true,
      issuedAt: NOW - 2 * DAY,
      endsAt: NOW + DAY,
      graceEndsAt: NOW + DAY,
    },
  });
  assert.equal(l6.state, 'TRIAL_ACTIVE');
  assert.equal(l6.proAllowed, true);
  // L5: сервер ok, endsAt подписанного токена ровно now — истёк.
  const l5 = sm.evaluateTrial({
    now: NOW,
    token: {
      validSignature: true,
      issuedAt: NOW - 2 * DAY,
      endsAt: NOW,
      graceEndsAt: NOW + 2 * DAY,
    },
    serverAnswer: { ok: true, endsAt: NOW },
  });
  assert.equal(l5.state, 'TRIAL_EXPIRED');
  assert.equal(l5.proAllowed, false);
  // L3: daysLeft ровно 1 — предупреждение включено.
  const l3 = sm.evaluateTrial({
    now: NOW,
    token: {
      validSignature: true,
      issuedAt: NOW - 2 * DAY,
      endsAt: NOW + DAY,
      graceEndsAt: NOW + 3 * DAY,
    },
    serverAnswer: { ok: true, endsAt: NOW + DAY },
  });
  assert.equal(l3.state, 'TRIAL_ACTIVE');
  assert.equal(l3.daysLeft, 1);
  assert.equal(l3.warn, true);
});
