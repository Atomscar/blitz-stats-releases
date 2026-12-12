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
