// trial-client-core.test.cjs — 2.3.0, распил порция 16:
// trial-client.js 1062->584 одним новым модулем
// trial-client-core.js (529: константы/тексты/подпись/отпечаток/
// POST/хранилище/tombstone дословно), оба ≤600, второй не нужен.
// Известные значения (golden снят до распила и совпал после),
// реэкспорт API trial-client (===), регистрация в
// упаковке/startup/catch-baseline/minify SENSITIVE,
// grandfathered trial-client убрана. Чистый CJS main,
// в renderer не грузился — index.html не трогается.
// 2.3.4: ядро выросло до 832 при потолке 781 — сетевой блок
// (URL Worker/гейт хоста/POST) вынесен в trial-client-net.js
// (177), ядро 623; потолок 781 не поднят, поведение прежнее.
// Запуск: node --test tools/trial-client-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../trial-client-core.js');
const T = require('../trial-client.js');
const N = require('../trial-client-net.js'); // 2.3.4 распил сети

const COMPS = { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) };
// Фаза31: FP = combinedHash(COMPS), иначе несогласованная идентичность
// честно режется как слабый отпечаток (OZ06/ZCD01).
const FP = require('../fingerprint.js')._combinedHash(COMPS);
const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
function makeToken() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'ed25519-1';
  const payload = {
    typ: 'trial',
    aud: 'blitz-stats-trial',
    plan: 'trial',
    kid: 'ed25519-1',
    fingerprint: FP,
    components: COMPS,
    issuedAt: NOW - 86400000,
    endsAt: NOW + 2 * 86400000,
    graceEndsAt: NOW + 4 * 86400000,
  };
  const seg = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign(null, Buffer.from(seg), privateKey).toString('base64url');
  return { jwk, payload, token: seg + '.' + sig };
}
function deps(jwk, extra) {
  return {
    now: () => NOW,
    publicKeyJwk: jwk,
    getFingerprint: async () => ({ fingerprint: FP, components: COMPS, available: 3, weak: false }),
    ...extra,
  };
}

test('ядро: формат срока и тексты — известные значения', () => {
  assert.deepEqual(
    [null, undefined, NaN, -1, 0, 0.01, 0.5, 0.99, 1, 1.1, 2, 3, 5, 11, 21, 1e9].map((v) =>
      C.formatDaysLeft(v),
    ),
    // Фаза31: LL07/NK01 — неизвестный и абсурдный (>TRIAL_DAYS+0.5)
    // остаток срок не обещает: честное «—», не выдуманные дни.
    // 232: подпись не обещает больше фактического остатка —
    // округление вниз, меньше часа честно «меньше часа».
    [
      '—',
      '—',
      '—',
      '0 дней',
      '0 дней',
      'меньше часа',
      '12 часов',
      '23 часа',
      '1 день',
      '1 день',
      '2 дня',
      '3 дня',
      '—',
      '—',
      '—',
      '—',
    ],
  );
  assert.equal(C.TRIAL_UI_TEXTS.activeTitle(2.2), 'Pro · пробный период — осталось 2 дня'); // 232: не обещает 3-й день при остатке 2,2
  assert.equal(
    C.TRIAL_UI_TEXTS.activeWarnTitle(0.5),
    'Pro · пробный период заканчивается — осталось 12 часов',
  );
  assert.equal(C.statusText('TRIAL_ACTIVE', 2).title, 'Pro · пробный период — осталось 2 дня');
  assert.equal(C.statusText('NO_TRIAL', null).title, 'Пробный период не начат');
  assert.equal(C.statusText('X', null).title, 'Не удалось проверить пробный период'); // KO18-230
  assert.equal(Object.isFrozen(C), true);
  assert.equal(Object.isFrozen(C.TRIAL_UI_TEXTS), true);
});

test('ядро: подпись токена — валидный проходит, чужие/битые нет', () => {
  const { jwk, payload, token } = makeToken();
  assert.deepEqual(C.verifyTrialToken(token, jwk, FP, NOW), { valid: true, payload });
  assert.equal(C.verifyTrialToken(token, JSON.stringify(jwk), FP, NOW).valid, true);
  assert.equal(C.verifyTrialToken(token, jwk, 'e'.repeat(64), NOW).valid, false);
  assert.deepEqual(C.verifyTrialToken(null, jwk, FP, NOW), { valid: false, payload: null });
  assert.equal(C.verifyTrialToken('x', jwk, FP, NOW).valid, false);
  assert.equal(C.verifyTrialToken('a'.repeat(5000), jwk, FP, NOW).valid, false);
  assert.equal(C.verifyTrialToken(token, jwk, FP, NOW + 10 * 86400000).valid, true);
});

test('API trial-client прежний: ключи, frozen, реэкспорт ===', () => {
  assert.deepEqual(Object.keys(T), [
    'TRIAL_WORKER_URL',
    'TRIAL_UI_TEXTS',
    'formatDaysLeft',
    'statusText',
    'verifyTrialToken',
    'startTrial',
    'checkTrial',
    'isValidEmail', // П29QL29-QL04
    'getStatus',
  ]);
  assert.equal(Object.isFrozen(T), true);
  assert.equal(T.TRIAL_WORKER_URL, C.TRIAL_WORKER_URL);
  assert.equal(T.TRIAL_UI_TEXTS, C.TRIAL_UI_TEXTS);
  assert.equal(T.formatDaysLeft, C.formatDaysLeft);
  assert.equal(T.statusText, C.statusText);
  assert.equal(T.verifyTrialToken, C.verifyTrialToken);
  // 2.3.4: сеть — реэкспорт из trial-client-net прежним (===).
  assert.equal(C.postTrial, N.postTrial);
  assert.equal(C.TRIAL_WORKER_URL, N.TRIAL_WORKER_URL);
  assert.equal(Object.isFrozen(N), true);
  assert.deepEqual(Object.keys(N), ['TRIAL_WORKER_URL', 'isPrivateTrialHost', 'postTrial']);
  assert.equal(N.isPrivateTrialHost('127.0.0.1'), true);
  assert.equal(N.isPrivateTrialHost('10.0.0.1'), true);
  assert.equal(N.isPrivateTrialHost('localhost'), true);
  assert.equal(N.isPrivateTrialHost('[::1]'), true);
  assert.equal(N.isPrivateTrialHost('blitz-stats-trial.atomscar1.workers.dev'), false);
});

test('родитель: getStatus/check/start — известные значения', async () => {
  const { jwk, token } = makeToken();
  assert.equal(T.getStatus(deps(jwk, { storage: {} })).state, 'NO_TRIAL');
  assert.equal(T.getStatus(deps(jwk, { storage: {} })).detail, 'never_checked');
  const tomb = T.getStatus(
    deps(jwk, { storage: { trialTombstone: { reason: 'revoked', at: NOW } } }),
  );
  assert.equal(tomb.state, 'TRIAL_REVOKED');
  assert.equal(tomb.proAllowed, false);
  const startup = await T.checkTrial(deps(jwk, { storage: {}, startup: true }));
  assert.equal(startup.state, 'NO_TRIAL');
  assert.equal(startup.offline, true);
  const bad = await T.startTrial('not-an-email', deps(jwk, { storage: {} }));
  assert.equal(bad.detail, 'bad_email');
  assert.equal(bad.title, 'Проверьте адрес почты');
  const storage = {};
  let sent = null;
  const ok = await T.startTrial(
    ' User@Example.com ',
    deps(jwk, {
      storage,
      fetchImpl: async (url, opts) => {
        sent = [url, JSON.parse(opts.body)];
        return { status: 200, json: async () => ({ ok: true, token }) };
      },
    }),
  );
  assert.equal(ok.state, 'TRIAL_ACTIVE');
  // Фаза31: OG02 — свежевыданный токен судится по подписанному issuedAt
  // (NOW-1д) как серверному якорю, остаток до endsAt (NOW+2д) равен 3.
  assert.equal(ok.daysLeft, 3);
  assert.equal(ok.proAllowed, true);
  assert.equal(storage.trialToken, token);
  // На сервер — только хэш почты, не сырой адрес.
  // Фаза31: TK10 — медленный scrypt с доменной солью вместо голого
  // SHA-256, как обещает UI; сырой адрес на сервер не уходит.
  assert.equal(
    sent[1].emailHash,
    crypto
      .scryptSync('user@example.com', 'blitz-stats-trial-email-v2', 32, { N: 16384, r: 8, p: 1 })
      .toString('hex'),
  );
  assert.equal(JSON.stringify(sent).includes('User@Example.com'), false);
  const dup = await T.startTrial(
    'u@example.com',
    deps(jwk, {
      storage: {},
      fetchImpl: async () => ({
        status: 409,
        json: async () => ({ ok: false, reason: 'duplicate_hwid' }),
      }),
    }),
  );
  assert.equal(dup.state, 'TRIAL_DENIED_DUPLICATE');
  const weak = await T.startTrial(
    'u@example.com',
    deps(jwk, {
      storage: {},
      getFingerprint: async () => ({ fingerprint: '', components: {}, weak: true }),
    }),
  );
  assert.equal(weak.detail, 'weak_fingerprint');
});

test('регистрация: build.files/asar/startup/catch/minify, grandfathered нет, все три ≤ cap', () => {
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('trial-client-core.js'));
  assert.ok(pkg.build.files.includes('trial-client-net.js'), 'trial-client-net.js в build.files');
  assert.ok(
    pkg.build.files.indexOf('trial-client-net.js') <
      pkg.build.files.indexOf('trial-client-core.js'),
    'trial-client-net.js раньше trial-client-core.js в build.files',
  );
  assert.ok(
    pkg.build.files.indexOf('trial-client-core.js') < pkg.build.files.indexOf('trial-client.js'),
  );
  const asar = read('asar-ordering.txt').split('\n');
  assert.ok(asar.indexOf('trial-client-core.js') >= 0);
  assert.ok(asar.indexOf('trial-client-core.js') < asar.indexOf('trial-client.js'));
  assert.ok(asar.indexOf('trial-client-net.js') >= 0, 'trial-client-net.js в asar-ordering');
  assert.ok(
    asar.indexOf('trial-client-net.js') < asar.indexOf('trial-client-core.js'),
    'trial-client-net.js раньше trial-client-core.js в asar-ordering',
  );
  const startup = read('startup230.js');
  assert.ok(startup.indexOf("'trial-client-core.js'") >= 0);
  assert.ok(startup.indexOf("'trial-client-core.js'") < startup.indexOf("'trial-client.js'"));
  assert.ok(startup.indexOf("'trial-client-net.js'") >= 0, 'trial-client-net.js в startup230');
  assert.ok(
    startup.indexOf("'trial-client-net.js'") < startup.indexOf("'trial-client-core.js'"),
    'trial-client-net.js раньше trial-client-core.js в startup230',
  );
  const catchBase = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  assert.deepEqual(catchBase.files['trial-client-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBase.files['trial-client-net.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    !('trial-client.js' in ratchet.grandfathered) || ratchet.grandfathered['trial-client.js'] > 600,
    'grandfathered только для >600: trial-client.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('trial-client-core.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['trial-client-core.js'] > 600,
    'grandfathered только для >600: trial-client-core.js',
  ); // фаза32: cap в baseline
  assert.ok(read('tools/minify-stage.js').includes("'trial-client-core.js'"));
  assert.ok(
    read('tools/minify-stage.js').includes("'trial-client-net.js'"),
    'trial-client-net.js в SENSITIVE minify-stage',
  );
  assert.ok(
    !('trial-client-net.js' in ratchet.grandfathered),
    'grandfathered нет: trial-client-net.js',
  );
  for (const f of ['trial-client.js', 'trial-client-core.js', 'trial-client-net.js']) {
    const n = read(f).split('\n').length - 1;
    assert.ok(n <= capFor(f, 600), f + ' = ' + n);
  }
});
