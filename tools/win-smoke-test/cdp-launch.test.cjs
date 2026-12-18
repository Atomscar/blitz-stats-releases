// cdp-launch.test.cjs — фаза 46 фронт B: seeded proof CDP-запуска
// упакованного exe (fuse EnableNodeCliInspectArguments=false ломает
// _electron.launch) + статический guard класса по win-smoke местам.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { launchViaCdp } = require('./cdp-launch.js');

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
    child.emit('exit', 0, null);
    return true;
  };
  return child;
}

function fakeChromium(pageUrl) {
  const page = { url: () => pageUrl || 'file:///app/index.html' };
  const context = { pages: () => [page] };
  const browser = {
    contexts: () => [context],
    close: async () => {},
  };
  return {
    page: page,
    chromium: {
      connectOverCDP: async (endpoint) => {
        browser.endpoint = endpoint;
        return browser;
      },
    },
    browser: browser,
  };
}

test('B46: spawn exe + remote-debugging-port=0, connectOverCDP на порт из stderr', async () => {
  const child = fakeChild();
  const fake = fakeChromium();
  let seen = null;
  const promise = launchViaCdp({
    chromium: fake.chromium,
    executablePath: 'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
    args: ['--no-sandbox', '--user-data-dir=C:\\tmp\\p'],
    timeoutMs: 5000,
    spawnImpl: (exe, args) => {
      seen = { exe: exe, args: args };
      setImmediate(() =>
        child.stderr.emit(
          'data',
          Buffer.from('DevTools listening on ws://127.0.0.1:54321/devtools/browser/x\n'),
        ),
      );
      return child;
    },
  });
  const handle = await promise;
  assert.ok(seen.exe.endsWith('Blitz Stats.exe'));
  assert.ok(seen.args.includes('--remote-debugging-port=0'));
  assert.ok(seen.args.includes('--remote-debugging-address=127.0.0.1'));
  assert.ok(!seen.args.some((a) => a.startsWith('--inspect')), 'Node-инспектор запрещён fuse');
  assert.equal(fake.browser.endpoint, 'http://127.0.0.1:54321');
  assert.equal(handle.page, fake.page);
  assert.equal(handle.pages().length, 1);
  await handle.close();
  assert.equal(handle.isExited(), true);
});

test('B46 seeded: процесс вышел до CDP — громкая ошибка с stderr, не зависание', async () => {
  const child = fakeChild();
  await assert.rejects(
    launchViaCdp({
      chromium: fakeChromium().chromium,
      executablePath: 'x.exe',
      timeoutMs: 5000,
      spawnImpl: () => {
        setImmediate(() => {
          child.stderr.emit('data', Buffer.from('boom-startup\n'));
          child.exitCode = 1;
          child.emit('exit', 1, null);
        });
        return child;
      },
    }),
    /вышел до CDP.*boom-startup/s,
  );
});

test('B46 seeded: CDP не поднялся — timeout убивает процесс, не висит', async () => {
  const child = fakeChild();
  await assert.rejects(
    launchViaCdp({
      chromium: fakeChromium().chromium,
      executablePath: 'x.exe',
      timeoutMs: 60,
      spawnImpl: () => child,
    }),
    /CDP не поднялся за 60ms/,
  );
  assert.equal(child.killed, true);
});

test('B46 guard: упакованные места без _electron, dev-места без packaged exe', () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
  for (const name of ['electron-smoke.spec.js', 'test-widget.js', 'visual.spec.js']) {
    const src = read(name);
    assert.ok(!src.includes('_electron'), name + ': _electron запрещён (fuse)');
    assert.ok(src.includes('launchViaCdp'), name + ': нет CDP-запуска');
  }
  // a11y/network-chaos: dev-electron без fuse — args=[APP_DIR], без
  // executablePath/BLITZ_EXE; упакованный exe сюда подставлять нельзя.
  for (const name of ['a11y.spec.js', 'network-chaos.spec.js']) {
    const src = read(name);
    assert.ok(src.includes('args: [APP_DIR]'), name + ': dev-запуск каталога приложения');
    assert.ok(!/executablePath\s*:/.test(src), name + ': executablePath = риск packaged exe');
    assert.ok(!src.includes('BLITZ_EXE'), name + ': BLITZ_EXE запрещён в dev-спеке');
  }
  const cfg = read('playwright.config.js');
  assert.ok(!cfg.includes('_electron'), 'playwright.config.js: _electron в комментарии устарел');
});
