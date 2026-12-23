// Фаза 23 фронт F (№1204): deny-by-default разрешения Electron на всех
// сессиях/партициях; allowlist — только clipboard-sanitized-write file://.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Policy = require('../permission-policy230.js');

function fakeSession() {
  return {
    handlers: {},
    setProxy() {},
    setPermissionRequestHandler(fn) {
      this.handlers.request = fn;
    },
    setPermissionCheckHandler(fn) {
      this.handlers.check = fn;
    },
    setDevicePermissionHandler(fn) {
      this.handlers.device = fn;
    },
    setDisplayMediaRequestHandler(fn) {
      this.handlers.display = fn;
    },
  };
}

test('permission: deny-by-default request+check, clipboard только рендерер приложения (DH1619-KH04)', () => {
  const ses = fakeSession();
  assert.equal(Policy.installPermissionPolicy(ses), true);
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'usb', 'unknown']) {
    let req = null;
    ses.handlers.request(
      null,
      p,
      (v) => {
        req = v;
      },
      { requestingUrl: 'file:///app/index.html' },
    );
    assert.equal(req, false, p);
    assert.equal(ses.handlers.check(null, p, 'file://', {}), false, p);
  }
  let clip = null;
  const rendererUrl =
    'file://' + path.join(__dirname, '..', 'renderer', 'index.html').replace(/\\/g, '/');
  ses.handlers.request(
    null,
    'clipboard-sanitized-write',
    (v) => {
      clip = v;
    },
    { requestingUrl: rendererUrl },
  );
  assert.equal(clip, true);
  assert.equal(
    ses.handlers.check(null, 'clipboard-sanitized-write', 'file://', {
      requestingUrl: rendererUrl,
    }),
    true,
  );
  // DH1619-KH04: чужой локальный файл и голый file:// — отказ.
  assert.equal(
    ses.handlers.check(null, 'clipboard-sanitized-write', 'file://', {
      requestingUrl: 'file:///C:/Users/Public/evil.html',
    }),
    false,
  );
  assert.equal(ses.handlers.check(null, 'clipboard-sanitized-write', 'file://', {}), false);
  assert.equal(
    ses.handlers.check(null, 'clipboard-sanitized-write', 'https://eu.wargaming.net', {}),
    false,
  );
  assert.equal(ses.handlers.device({ deviceType: 'hid' }), false);
  let display = 'unset';
  ses.handlers.display({}, (v) => {
    display = v;
  });
  assert.equal(display, null);
  assert.equal(Policy.installPermissionPolicy(ses), false, 'идемпотентно');
});

test('permission: все партиции + session-created + build.files', () => {
  const made = {};
  const app = {
    listeners: {},
    on(ev, fn) {
      this.listeners[ev] = fn;
    },
  };
  const session = {
    defaultSession: fakeSession(),
    fromPartition(name) {
      if (!made[name]) made[name] = fakeSession();
      return made[name];
    },
  };
  Policy.installPermissionPolicyOnAll({ app, session });
  assert.ok(session.defaultSession.handlers.request);
  assert.ok(made['persist:wg-auth'].handlers.request);
  assert.ok(made['electron-updater'].handlers.request);
  const future = fakeSession();
  app.listeners['session-created'](future);
  assert.ok(future.handlers.check);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('permission-policy230.js'));
  assert.deepEqual(Policy.ALLOWED_PERMISSIONS, ['clipboard-sanitized-write']);
});

test('П23PX234: сбой прокси — неуспех и доустановка поименно (QC 23:24)', async () => {
  const throwing = fakeSession();
  throwing.setProxy = () => {
    throw new Error('proxy boom');
  };
  assert.equal(Policy.installPermissionPolicy(throwing), false, 'бросок прокси не успех');
  throwing.setProxy = () => {};
  assert.equal(Policy.installPermissionPolicy(throwing), true, 'повтор доустанавливает');
  const missing = fakeSession();
  delete missing.setProxy;
  assert.equal(Policy.installPermissionPolicy(missing), false, 'нет setProxy не успех');
  missing.setProxy = () => {};
  assert.equal(Policy.installPermissionPolicy(missing), true, 'повтор доустанавливает');
  const rejecting = fakeSession();
  rejecting.setProxy = () => Promise.reject(new Error('proxy reject'));
  Policy.installPermissionPolicy(rejecting);
  await new Promise((r) => setImmediate(r));
  rejecting.setProxy = () => {};
  assert.equal(
    Policy.installPermissionPolicy(rejecting),
    true,
    'отклонённый промис снимает метку, повтор доустанавливает',
  );
});
