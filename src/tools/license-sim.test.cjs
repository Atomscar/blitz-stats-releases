// Blitz Stats — симуляция лицензии, баг 10 (2.2.7).
// Мок-сервер лицензий (node:http) + Ed25519-токен, сгенерированный в тесте.
// Сценарий бага 10: активация -> рестарт (свежие deps, тот же файл
// safeStorage) -> PRO должен появиться без сети (офлайн-токен).
// Запуск: node --test tools/license-sim.test.cjs
// Ограничение: licenseState() живёт в main.js (Electron) и в plain node
// не вызывается — здесь проверяется реальный модуль server-license-v2.js,
// который main.js использует для активации и проверки при запуске.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Lic = requireHere('../server-license-v2.js');
const Fingerprint = requireHere('../fingerprint.js');

const TEST_KEY = 'BS-TEST-0000-1111-2222-3333';
const BAD_KEY = 'BS-BAD-0000-0000-0000-0000';
// GX04: реальный Worker выдаёт keyId=sha256('license-key:'+norm)[:16].
const KEY_ID = crypto
  .createHash('sha256')
  .update('license-key:' + TEST_KEY.toUpperCase().replace(/[^A-Z0-9]/g, ''), 'utf8')
  .digest('hex')
  .slice(0, 16);
// Фаза31: fingerprint = combinedHash(components) (OZ06/ZCD01).
const FP_COMPONENTS = { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) };
const FP = {
  fingerprint: Fingerprint._combinedHash(FP_COMPONENTS),
  components: FP_COMPONENTS,
  available: 3,
};
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// --- Мок-сервер лицензий -----------------------------------------------------
function makeMockServer() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const publicJwk = publicKey.export({ format: 'jwk' });
  function signToken(payload) {
    const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
    const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey);
    return body + '.' + b64url(sig);
  }
  function issueToken() {
    const now = Date.now();
    return signToken({
      typ: 'license',
      aud: 'blitz-stats-license',
      kid: 'ed25519-1',
      keyId: KEY_ID,
      plan: 'pro',
      exp: now + GRACE_MS,
      expiresAt: null,
      iat: now,
      fingerprint: FP.fingerprint,
      components: FP.components,
    });
  }
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch (_e) {
        void _e; // пустое/битое тело — как неизвестный ключ
      }
      const send = (obj) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url === '/license/activate' || req.url === '/license/validate') {
        if (body.key === TEST_KEY) {
          return send({
            ok: true,
            token: issueToken(),
            plan: 'pro',
            expiresAt: null,
            serverTime: Date.now(),
          });
        }
        return send({ ok: false, reason: 'unknown_key' });
      }
      if (req.url === '/license/deactivate') return send({ ok: true });
      res.writeHead(404);
      res.end('{}');
    });
  });
  return { server, publicJwk, signToken, issueToken };
}

// --- safeStorage на временном файле (переживает «рестарт») ------------------
function fileSafeStorage(filePath) {
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_e) {
      return {};
    }
  };
  const write = (o) => fs.writeFileSync(filePath, JSON.stringify(o), 'utf8');
  return {
    get: (k) => {
      const v = read()[k];
      return v === undefined ? null : v;
    },
    set: (k, v) => {
      const o = read();
      o[k] = v;
      write(o);
    },
    remove: (k) => {
      const o = read();
      delete o[k];
      write(o);
    },
  };
}

function readStore(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_e) {
    return {};
  }
}

let mock = null;
let port = 0;
let tmpDir = '';
let storeFile = '';

function makeDeps(fetchImpl) {
  return {
    fetch: fetchImpl,
    safeStorage: fileSafeStorage(storeFile),
    fs,
    publicKeyJwk: mock.publicJwk,
  };
}

// fetch, который переадресует запросы к мок-серверу (SERVER_URL в модуле
// захардкожен на живой Worker — подменяем транспорт, а не модуль).
function forwardingFetch(url, opts) {
  const u = new URL(url);
  return fetch('http://127.0.0.1:' + port + u.pathname, {
    method: opts.method,
    headers: opts.headers,
    body: opts.body,
    signal: opts.signal,
  });
}

function throwingFetch() {
  return Promise.reject(new Error('network must not be used here'));
}

test.before(async () => {
  mock = makeMockServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  port = mock.server.address().port;
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-license-sim-'));
  storeFile = path.join(tmpDir, 'store.json');
});

test.after(async () => {
  await new Promise((resolve) => mock.server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('баг 10: активация -> рестарт -> PRO (офлайн-токен)', async () => {
  // 1. Активация через мок-сервер.
  const deps1 = makeDeps(forwardingFetch);
  const act = await Lic.activateViaServer(deps1, TEST_KEY, FP);
  assert.equal(act.ok, true, 'активация должна пройти');
  assert.equal(act.plan, 'pro', 'план должен быть pro');
  assert.equal(typeof act.token, 'string', 'токен должен вернуться');
  assert.equal(act.token.split('.').length, 2, 'токен вида payload.sig');
  // CJ03: токен пишет вызывающий (main) после принятия вердикта —
  // модуль сам store не трогает (поздний ответ после таймаута).
  deps1.safeStorage.set(Lic.OFFLINE_TOKEN_KEY, act.token);
  const stored = readStore(storeFile)[Lic.OFFLINE_TOKEN_KEY];
  assert.equal(stored, act.token, 'токен должен лечь в safeStorage');
  // Подпись токена проверяется тестовым публичным ключом.
  const v = Lic.verifyOfflineToken(act.token, mock.publicJwk);
  assert.equal(v.valid, true, 'подпись токена должна быть валидна');
  assert.equal(v.payload.plan, 'pro');
  assert.equal(v.payload.keyId, KEY_ID);
  assert.equal(v.payload.expiresAt, null, 'бессрочный ключ: expiresAt null');

  // 2. «Рестарт»: свежие deps, тот же файл хранилища, сеть ЗАПРЕЩЕНА.
  // Если бы токен не сохранился — checkLicenseAtStartup полез бы в сеть
  // и упал бы на throwingFetch. PRO должен появиться из офлайн-токена.
  const deps2 = makeDeps(throwingFetch);
  const afterRestart = await Lic.checkLicenseAtStartup(deps2, TEST_KEY, FP);
  assert.equal(afterRestart.source, 'offline_token', 'источник — офлайн-токен');
  assert.equal(afterRestart.pro, true, 'после рестарта PRO должен появиться');
  assert.equal(afterRestart.plan, 'pro');

  // 3. Онлайн-валидация, когда токена нет (свежая установка после активации
  // на сервере): токен перевыпускается и снова сохраняется.
  deps2.safeStorage.remove(Lic.OFFLINE_TOKEN_KEY);
  assert.equal(readStore(storeFile)[Lic.OFFLINE_TOKEN_KEY], undefined);
  const deps3 = makeDeps(forwardingFetch);
  const viaServer = await Lic.checkLicenseAtStartup(deps3, TEST_KEY, FP);
  assert.equal(viaServer.source, 'server', 'источник — сервер');
  assert.equal(viaServer.pro, true, 'онлайн-валидация даёт PRO');
  deps3.safeStorage.set(Lic.OFFLINE_TOKEN_KEY, viaServer.token);
  assert.equal(
    readStore(storeFile)[Lic.OFFLINE_TOKEN_KEY] !== undefined,
    true,
    'токен снова сохранён',
  );

  // 4. Деактивация убирает токен из хранилища.
  const deact = await Lic.deactivateViaServer(deps3, TEST_KEY, FP);
  assert.equal(deact.ok, true, 'деактивация должна пройти');
  assert.equal(readStore(storeFile)[Lic.OFFLINE_TOKEN_KEY], undefined, 'токен удалён');
});

test('активация: неизвестный ключ и недоступный сервер', async () => {
  const deps = makeDeps(forwardingFetch);
  const bad = await Lic.activateViaServer(deps, BAD_KEY, FP);
  assert.equal(bad.ok, false, 'неизвестный ключ не активируется');
  assert.equal(bad.reason, 'unknown_key');
  assert.equal(typeof bad.message, 'string');

  const dead = makeDeps(throwingFetch);
  const unreach = await Lic.activateViaServer(dead, TEST_KEY, FP);
  assert.equal(unreach.ok, false, 'без сети активация не проходит');
  assert.equal(unreach.reason, 'server_unreachable');
});

test('verifyOfflineToken: подделка, просрочка, мусор', () => {
  const good = mock.issueToken();
  assert.equal(Lic.verifyOfflineToken(good, mock.publicJwk).valid, true);

  // Подделка подписи: меняем символ в середине sig-части (последний
  // символ base64 несёт только padding-биты — его замена подпись не ломает).
  const parts = good.split('.');
  const sigChars = parts[1].split('');
  sigChars[10] = sigChars[10] === 'A' ? 'B' : 'A';
  const tampered = parts[0] + '.' + sigChars.join('');
  const t = Lic.verifyOfflineToken(tampered, mock.publicJwk);
  assert.equal(t.valid, false, 'поддельный токен невалиден');
  assert.equal(t.reason, 'bad_signature');

  // Просроченный токен (подписан, но exp в прошлом).
  const expired = mock.signToken({
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    fingerprint: FP.fingerprint,
    iat: Date.now() - GRACE_MS - 1000,
    keyId: KEY_ID,
    plan: 'pro',
    exp: Date.now() - 1000,
    expiresAt: null,
  });
  const e = Lic.verifyOfflineToken(expired, mock.publicJwk);
  assert.equal(e.valid, false, 'просроченный токен невалиден');
  assert.equal(e.reason, 'token_expired');

  // Мусор вместо токена.
  assert.equal(Lic.verifyOfflineToken('not-a-token', mock.publicJwk).valid, false);
  assert.equal(Lic.verifyOfflineToken(null, mock.publicJwk).valid, false);

  // Токен, подписанный ДРУГИМ ключом, не принимается.
  const other = crypto.generateKeyPairSync('ed25519');
  const otherBody = b64url(
    Buffer.from(JSON.stringify({ keyId: KEY_ID, plan: 'pro', exp: Date.now() + GRACE_MS }), 'utf8'),
  );
  const otherSig = b64url(crypto.sign(null, Buffer.from(otherBody, 'utf8'), other.privateKey));
  assert.equal(
    Lic.verifyOfflineToken(otherBody + '.' + otherSig, mock.publicJwk).valid,
    false,
    'чужая подпись не принимается',
  );
});

test('срок ключа 2.2.7: бессрочный ключ (только живое дерево)', (t) => {
  if (typeof Lic.daysLeftUntil !== 'function' || typeof Lic.formatLicenseRemaining !== 'function') {
    t.skip('в этом дереве нет хелперов срока ключа 2.2.7');
    return;
  }
  assert.equal(Lic.daysLeftUntil(null, Date.now()), null, 'бессрочный — null дней');
  assert.equal(Lic.formatLicenseRemaining(null, Date.now()).kind, 'perpetual');
  assert.equal(
    Lic.resolveKeyExpiry({
      tokenValid: true,
      tokenExpiresAt: null,
      storedExpiresAt: null,
      nowMs: Date.now(),
    }).expired,
    false,
    'бессрочный ключ не истёк',
  );
});
