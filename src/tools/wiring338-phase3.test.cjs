// Фаза 3 фронт C (338): proof проводки диагностики/безопасности без Windows.
// Регрессионный гейт: краснеет, если проводка в main откатится (обёртка IPC,
// permission deny-all, дефолты свежего store, build.files модулей проводки).
// Не заменяет buyer-audit упакованного exe и ПК владельца.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('338 проводка: обёртка IPC стоит до регистрации карточек и P6', () => {
  const wrap = main.indexOf('ipcMain.handle = (channel, listener)');
  assert.ok(wrap > 0, 'обёртка ipcMain.handle не найдена');
  assert.ok(main.indexOf('registerCardIpc({ ipcMain') > wrap);
  assert.ok(main.indexOf('p6svc().registerIpc()') > wrap);
  // Единственный обработчик до обёртки — widget-pong с ручной проверкой.
  const before = main.slice(0, wrap);
  const early = [...before.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(early, ['widget-pong']);
  assert.ok(before.includes("validateIpcPayload('widget-pong'"));
  assert.ok(before.includes('e.senderFrame'));
});

test('338 проводка: нет ipcMain.on/once мимо обёртки', () => {
  for (const f of ['main.js', 'wiring230.js', 'section-p6-main.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/ipcMain\.(on|once|handleOnce)\(/.test(src), f);
  }
});

test('338 безопасность: senderFrame+payload+permission deny-all в main', () => {
  assert.ok(main.includes('e.senderFrame && e.senderFrame.url'));
  // DH1926D16-ZHM03: точный каталог renderer, не любой file://.
  assert.ok(main.includes('PermissionPolicy230.isLocalOrigin(u)'));
  assert.ok(!main.includes("u.startsWith('file://')"));
  assert.ok(main.includes('IpcValidate.validateIpcPayload(channel, args)'));
  // Фаза23-F №1204: deny-by-default на всех сессиях/партициях через
  // permission-policy230 (allowlist clipboard-sanitized-write file://).
  assert.ok(main.includes("require('./permission-policy230.js')"));
  assert.ok(main.includes("'session-created'"));
  assert.ok(main.includes('installPermissionPolicyOnAll({ app, session })'));
  const policy = require('../permission-policy230.js');
  assert.deepEqual(policy.ALLOWED_PERMISSIONS, ['clipboard-sanitized-write']);
  assert.equal(policy.isPermissionAllowed('media', 'file://'), false);
  const v = require('../ipc-validate.js');
  assert.equal(v.validateIpcPayload('no-such-channel-338', []).ok, false);
  assert.equal(v.validateIpcPayload('get-state', []).ok, true);
});

test('338 свежий store: дефолты без включённых переключателей', () => {
  const Pd = require('../renderer/pd228.js');
  assert.equal(Pd.widgetDefaults().widgetShowTank, true);
  const fresh = main.slice(main.indexOf('let store ='), main.indexOf('let store =') + 3000);
  assert.ok(/errorReporting: false/.test(fresh), 'автоотчёты по умолчанию выключены');
  assert.ok(main.includes('widgetShowTankRepaired226'), 'миграция одноразовая, с guard');
});

test('338 упаковка: модули проводки в build.files', () => {
  const files = pkg.build.files;
  for (const f of [
    'wiring230.js',
    'wiring-diag230.js',
    'wiring230-core.js',
    'health230.js',
    'ipc-validate.js',
    'report-outbox.js',
    'section-p6-main.js',
  ]) {
    assert.ok(
      files.some((x) => x.includes(f)),
      f,
    );
  }
});
