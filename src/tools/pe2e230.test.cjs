// pe2e230.test.cjs — ПE2E230 (2.3.0): контракт smoke-раннера.
// Сам .exe здесь НЕ запускается (это делает pe2e230-electron-smoke.cjs
// на Windows с Playwright); тест доказывает честность skip: без Windows/
// .exe/Playwright статус skip с причинами и seed, ready — только при
// всех трёх условиях. Фальшивый PASS невозможен.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { checkEnvironment } = require('./pe2e230-electron-smoke.cjs');
const config = require('./playwright.electron230.config.cjs');

test('ПE2E230: конфиг — seed фиксирован, свежий профиль, пороги заданы', () => {
  assert.equal(Number.isInteger(config.seed), true);
  assert.equal(config.freshProfile, true);
  assert.ok(config.profileDirName.includes(' '), 'пробел в пути профиля намеренно');
  assert.ok(/[а-яА-Я]/.test(config.profileDirName), 'кириллица в пути профиля намеренно');
  assert.ok(config.expect.minPreloadKeys >= 100);
  assert.ok(config.timeoutMs >= 30000);
});

test('ПE2E230: без Windows/.exe/Playwright — skip со всеми причинами', () => {
  const env = checkEnvironment({ platform: 'linux', exePath: null, playwright: null });
  assert.equal(env.status, 'skip');
  assert.equal(env.reasons.length, 3);
  assert.equal(env.seed, config.seed);
});

test('ПE2E230: каждое отсутствующее условие по отдельности даёт skip', () => {
  const pw = { name: 'playwright', path: '/x' };
  assert.equal(
    checkEnvironment({ platform: 'darwin', exePath: 'C:/a.exe', playwright: pw }).status,
    'skip',
  );
  assert.equal(
    checkEnvironment({ platform: 'win32', exePath: null, playwright: pw }).status,
    'skip',
  );
  assert.equal(
    checkEnvironment({ platform: 'win32', exePath: 'C:/a.exe', playwright: null }).status,
    'skip',
  );
});

test('ПE2E230: ready только при Windows + .exe + Playwright', () => {
  const env = checkEnvironment({
    platform: 'win32',
    exePath: 'C:/Program Files/Blitz Stats/Blitz Stats.exe',
    playwright: { name: 'playwright', path: '/x' },
  });
  assert.equal(env.status, 'ready');
  assert.deepEqual(env.reasons, []);
});

test('ПE2E230: CLI --check печатает JSON со статусом и seed, exit 0', () => {
  const res = spawnSync(
    process.execPath,
    [path.join(__dirname, 'pe2e230-electron-smoke.cjs'), '--check'],
    { encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(res.status, 0, res.stderr);
  const env = JSON.parse(res.stdout.trim());
  assert.ok(env.status === 'skip' || env.status === 'ready');
  assert.equal(env.seed, config.seed);
  if (env.status === 'skip') assert.ok(env.reasons.length > 0, 'skip без причин запрещён');
  if (process.platform !== 'win32') assert.equal(env.status, 'skip');
});

// Фаза 46 фронт B: seeded proof CDP-запуска упакованного exe и
// cleanup профиля с retry/warning (голый rmSync маскировал EBUSY).
const fs46 = require('node:fs');
const { EventEmitter } = require('node:events');
const { cleanupProfile, launchViaCdp } = require('./pe2e230-electron-smoke.cjs');

test('B46: cleanup профиля — rmSync с retry, EBUSY = warning без throw', () => {
  let seenOpts = null;
  const ok = cleanupProfile('C:/tmp/profile', (_dir, opts) => {
    seenOpts = opts;
  });
  assert.equal(ok.ok, true);
  assert.equal(seenOpts.maxRetries, 10);
  assert.equal(seenOpts.retryDelay, 500);
  assert.equal(seenOpts.recursive, true);
  const warnings = [];
  const bad = cleanupProfile(
    'C:/tmp/profile',
    () => {
      const e = new Error('resource busy');
      e.code = 'EBUSY';
      throw e;
    },
    (msg) => warnings.push(msg),
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'EBUSY');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /WARNING cleanup.*EBUSY/);
});

test('B46: launchViaCdp — spawn exe + remote-debugging-port=0 + connectOverCDP', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.kill = () => {
    child.exitCode = 0;
    child.emit('exit', 0, null);
    return true;
  };
  const page = { url: () => 'file:///app/index.html' };
  const browser = { contexts: () => [{ pages: () => [page] }], close: async () => {} };
  let seen = null;
  let endpoint = null;
  const handle = await launchViaCdp({
    chromium: {
      connectOverCDP: async (ep) => {
        endpoint = ep;
        return browser;
      },
    },
    playwrightName: 'playwright',
    executablePath: 'C:/dist/win-unpacked/Blitz Stats.exe',
    args: ['--user-data-dir=C:/tmp/p'],
    timeoutMs: 5000,
    spawnImpl: (exe, args) => {
      seen = { exe: exe, args: args };
      setImmediate(() =>
        child.stderr.emit(
          'data',
          Buffer.from('DevTools listening on ws://127.0.0.1:54322/devtools/browser/x\n'),
        ),
      );
      return child;
    },
  });
  assert.ok(seen.args.includes('--remote-debugging-port=0'));
  assert.ok(!seen.args.some((a) => a.startsWith('--inspect')), 'Node-инспектор запрещён fuse');
  assert.equal(endpoint, 'http://127.0.0.1:54322');
  assert.equal(handle.page, page);
  await handle.close();
});

test('B46 seeded: exe вышел до CDP — громкая ошибка, не зависание', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.kill = () => true;
  await assert.rejects(
    launchViaCdp({
      chromium: { connectOverCDP: async () => ({}) },
      playwrightName: 'playwright',
      executablePath: 'x.exe',
      timeoutMs: 5000,
      spawnImpl: () => {
        setImmediate(() => {
          child.stderr.emit('data', Buffer.from('boom-pe2e\n'));
          child.exitCode = 1;
          child.emit('exit', 1, null);
        });
        return child;
      },
    }),
    /вышел до CDP.*boom-pe2e/s,
  );
});

test('B46 guard: в pe2e нет инспекторного запуска, есть CDP и retry-cleanup', () => {
  const src = fs46.readFileSync(path.join(__dirname, 'pe2e230-electron-smoke.cjs'), 'utf8');
  assert.ok(!src.includes('_electron'), 'инспекторный запуск запрещён fuse');
  assert.ok(src.includes('connectOverCDP'));
  assert.ok(src.includes('--remote-debugging-port=0'));
  assert.ok(src.includes('maxRetries: 10'));
  assert.ok(!/rmSync\(profileDir/.test(src), 'голое удаление профиля запрещено');
});
