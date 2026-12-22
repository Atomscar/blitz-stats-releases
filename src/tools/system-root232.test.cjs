'use strict';
/* Доверенный корень Windows (P2 контроля качества 22 Dec 2026
 * 05:20 CET): системный PowerShell/reg.exe/ie4uinit/tasklist
 * строились из непроверенной переменной SystemRoot, план запуска
 * принимал любую папку с вложенной System32 (чужая папка на E: и
 * папка внутри профиля пользователя проходили пробу).
 * Ремонт: корень только формы X:\Windows и не записываем
 * пользователем; план запуска отклоняет чужие папки поименно.
 * Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const {
  trustedSystemRoot,
  system32Dir,
  systemExePath,
  isTrustedPowerShellExe,
} = require('../system-root232.js');
const { buildPowerShellInstallerLaunch } = require('../ota-launch231.js');

const denied = {
  accessSync: () => {
    const e = new Error('denied');
    e.code = 'EACCES';
    throw e;
  },
};
const writable = { accessSync: () => {} };
const missing = {
  accessSync: () => {
    const e = new Error('missing');
    e.code = 'ENOENT';
    throw e;
  },
};

function checkSources(sources) {
  // Ни одно место не строит системный путь прямо из окружения.
  for (const [name, text] of Object.entries(sources)) {
    assert.ok(
      !/process\.env\.SystemRoot\s*\|\|/.test(text),
      `${name}: SystemRoot из окружения без проверки доверенного корня`,
    );
  }
  assert.ok(
    sources['ota-launch231.js'].includes('isTrustedPowerShellExe'),
    'ota-launch231.js: план запуска не проверяет доверенный PowerShell',
  );
  assert.ok(
    sources['main.js'].includes("join(SYSTEM32_DIR, 'reg.exe')"),
    'main.js: reg.exe не от доверенного SYSTEM32_DIR',
  );
}

function readSources() {
  const names = [
    'system-root232.js',
    'main-core230.js',
    'sac230.js',
    'game-detect.js',
    'ota-launch231.js',
    'main.js',
  ];
  const out = {};
  for (const n of names) out[n] = fs.readFileSync(path.join(SRC, n), 'utf8');
  return out;
}

test('П22SYS232: доверенный корень — только настоящий Windows, чужие папки отклонены', () => {
  assert.equal(trustedSystemRoot('C:\\Windows', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot('D:\\Windows', denied), 'D:\\Windows');
  assert.equal(trustedSystemRoot('D:\\Windows.0', denied), 'D:\\Windows.0');
  // Пробы контроля качества: чужая папка на E: и профиль пользователя.
  assert.equal(trustedSystemRoot('E:\\evil', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot('C:\\Users\\buyer\\evil', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot('E:\\Windows\\..\\evil', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot('relative\\Windows', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot('', denied), 'C:\\Windows');
  assert.equal(trustedSystemRoot(undefined, denied), 'C:\\Windows');
  // Подложенная папка записываема владельцем — не система.
  assert.equal(trustedSystemRoot('E:\\Windows', writable), 'C:\\Windows');
  // Папки нет — доверять нечему.
  assert.equal(trustedSystemRoot('D:\\Windows', missing), 'C:\\Windows');
  assert.equal(system32Dir('E:\\evil', denied), 'C:\\Windows\\System32');
  assert.equal(systemExePath('E:\\evil', 'reg.exe', denied), 'C:\\Windows\\System32\\reg.exe');
});

test('П22SYS232: план запуска отклоняет чужой PowerShell с вложенной System32', () => {
  const installer = 'C:\\Users\\buyer\\AppData\\Local\\Temp\\BlitzStats-Setup.exe';
  const good = buildPowerShellInstallerLaunch({
    installerPath: installer,
    attemptId: null,
    powerShellExe: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    systemRootDeps: denied,
  });
  assert.ok(good, 'настоящий системный PowerShell отклонён планом');
  for (const evil of [
    'E:\\evil\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Users\\buyer\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'E:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  ]) {
    const plan = buildPowerShellInstallerLaunch({
      installerPath: installer,
      attemptId: null,
      powerShellExe: evil,
      systemRootDeps: evil.startsWith('E:\\Windows') ? writable : denied,
    });
    assert.equal(plan, null, `чужой PowerShell принят планом: ${evil}`);
    assert.equal(
      isTrustedPowerShellExe(evil, evil.startsWith('E:\\Windows') ? writable : denied),
      false,
    );
  }
});

test('П22SYS232: все системные программы от доверенного корня (sweep)', () => {
  checkSources(readSources());
});

test('П22SYS232 seeded: возврат SystemRoot из окружения ловится', () => {
  const sources = readSources();
  sources['main-core230.js'] = sources['main-core230.js'].replace(
    'system32Dir(process.env.SystemRoot)',
    "path.join(process.env.SystemRoot || 'C:\\\\Windows', 'System32')",
  );
  assert.throws(() => checkSources(sources), /без проверки доверенного корня/);
});

test('П22SYS232 seeded: убранная проверка плана запуска ловится', () => {
  const sources = readSources();
  sources['ota-launch231.js'] = sources['ota-launch231.js'].replaceAll(
    'isTrustedPowerShellExe',
    'isAnyPowerShellExe',
  );
  assert.throws(() => checkSources(sources), /не проверяет доверенный PowerShell/);
});

test('П22SYS232 seeded: reg.exe от окружения ловится', () => {
  const sources = readSources();
  sources['main.js'] = sources['main.js'].replace(
    "join(SYSTEM32_DIR, 'reg.exe')",
    "join(process.env.SystemRoot || 'C:\\\\Windows', 'System32', 'reg.exe')",
  );
  assert.throws(() => checkSources(sources), /без проверки|не от доверенного/);
});
