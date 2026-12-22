// install-gate-tools.test.cjs — фаза 56 фронт F: release-build #1
// (windows-2025) упал на Gate tools: Expand-Archive в powershell.exe 5.1
// с унаследованным от pwsh 7 PSModulePath падает non-terminating, exit 0,
// распаковки нет, а доклад был общим «не установлен». Тесты закрепляют:
// primary System32 tar.exe, fallback PowerShell без PSModulePath и с
// ErrorAction Stop, успех только по появившемуся бинарю, поименные ошибки.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const gate = require('./install-gate-tools.cjs');

function tmpRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-tools-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function touchBin(root, name, platform) {
  const bin = gate.binaryPath(name, root, platform);
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, 'fake');
  return bin;
}

test('Ф56F: пины Windows-ассетов не сдвинулись (имя zip + SHA-256)', () => {
  assert.deepEqual(gate.GATE_TOOLS.actionlint.assets['win32-x64'], {
    file: 'actionlint_1.7.12_windows_amd64.zip',
    sha256: '6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9',
  });
  assert.deepEqual(gate.GATE_TOOLS.gitleaks.assets['win32-x64'], {
    file: 'gitleaks_8.30.1_windows_x64.zip',
    sha256: 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e',
  });
  assert.match(gate.binaryPath('actionlint', 'C:\\repo\\.tools', 'win32'), /actionlint\.exe$/);
});

test('Ф56F: Expand-Archive команда — ErrorAction Stop, LiteralPath, апостроф удвоен', () => {
  const cmd = gate.expandArchiveCommand("C:\\Users\\O'Brien\\a.zip", "C:\\Users\\O'Brien\\dest");
  assert.match(cmd, /\$ErrorActionPreference = 'Stop'/);
  assert.match(cmd, /Expand-Archive -LiteralPath 'C:\\Users\\O''Brien\\a\.zip'/);
  assert.match(cmd, /-DestinationPath 'C:\\Users\\O''Brien\\dest' -Force -ErrorAction Stop/);
});

test('Ф56F: env без PSModulePath (любой регистр), исходный env не тронут', () => {
  const env = { PSModulePath: 'C:\\Program Files\\PowerShell\\7\\Modules', Path: 'C:\\Windows' };
  const clean = gate.envWithoutPsModulePath(env);
  assert.equal(clean.PSModulePath, undefined);
  assert.equal(clean.Path, 'C:\\Windows');
  assert.equal(env.PSModulePath, 'C:\\Program Files\\PowerShell\\7\\Modules');
  assert.equal(gate.envWithoutPsModulePath({ psmodulepath: 'x', A: '1' }).psmodulepath, undefined);
});

test('Ф56F: win32 zip распаковывает System32 tar.exe, PowerShell не зовётся', (t) => {
  const root = tmpRoot(t);
  const destDir = path.join(root, 'actionlint-1.7.12');
  fs.mkdirSync(destDir, { recursive: true });
  const bin = gate.binaryPath('actionlint', root, 'win32');
  const calls = [];
  const spawn = (cmd, args) => {
    calls.push({ cmd, args });
    fs.writeFileSync(bin, 'fake');
    return { status: 0, stdout: '', stderr: '' };
  };
  const r = gate.unpackArchive(path.join(root, 'a.zip'), destDir, bin, {
    platform: 'win32',
    spawn,
    env: { SystemRoot: 'C:\\Windows', PSModulePath: 'C:\\Program Files\\PowerShell\\7\\Modules' },
    existsSync: (p) => String(p).endsWith('tar.exe') || fs.existsSync(p),
  });
  assert.equal(r.ok, true);
  assert.match(r.via, /tar\.exe/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'C:\\Windows\\System32\\tar.exe');
  assert.deepEqual(calls[0].args.slice(0, 2), ['-xf', path.join(root, 'a.zip')]);
  assert.deepEqual(calls[0].args.slice(2), ['-C', destDir]);
});

test('Ф56F: tar.exe упал — fallback PowerShell без PSModulePath в env', (t) => {
  const root = tmpRoot(t);
  const destDir = path.join(root, 'gitleaks-8.30.1');
  fs.mkdirSync(destDir, { recursive: true });
  const bin = gate.binaryPath('gitleaks', root, 'win32');
  const calls = [];
  const spawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    if (cmd.endsWith('tar.exe')) return { status: 1, stdout: '', stderr: 'tar: broken zip' };
    fs.writeFileSync(bin, 'fake');
    return { status: 0, stdout: '', stderr: '' };
  };
  const r = gate.unpackArchive(path.join(root, 'g.zip'), destDir, bin, {
    platform: 'win32',
    spawn,
    env: { SystemRoot: 'C:\\Windows', PSModulePath: 'C:\\Program Files\\PowerShell\\7\\Modules' },
    existsSync: (p) => String(p).endsWith('tar.exe') || fs.existsSync(p),
  });
  assert.equal(r.ok, true);
  assert.match(r.via, /Expand-Archive/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].cmd, 'powershell');
  assert.ok(calls[1].args.includes('Bypass'));
  assert.match(calls[1].args.at(-1), /ErrorAction Stop/);
  assert.equal(calls[1].opts.env.PSModulePath, undefined, 'PSModulePath не наследуется в 5.1');
  assert.match(r.attempts[0], /status=1/);
  assert.match(r.attempts[0], /tar: broken zip/);
});

test('Ф56F seeded: тихий отказ (status=0 без бинаря) не считается успехом', (t) => {
  const root = tmpRoot(t);
  const destDir = path.join(root, 'actionlint-1.7.12');
  fs.mkdirSync(destDir, { recursive: true });
  const bin = gate.binaryPath('actionlint', root, 'win32');
  // Воспроизведение release-build #1: распаковщик вышел с 0, бинаря нет.
  const spawn = (cmd) =>
    cmd.endsWith('tar.exe')
      ? { status: 0, stdout: '', stderr: '' }
      : {
          status: 1,
          stdout: '',
          stderr: 'MethodCountCouldNotFindBest: ExtractToDirectory',
        };
  const r = gate.unpackArchive(path.join(root, 'a.zip'), destDir, bin, {
    platform: 'win32',
    spawn,
    env: { SystemRoot: 'C:\\Windows' },
    existsSync: (p) => String(p).endsWith('tar.exe') || fs.existsSync(p),
  });
  assert.equal(r.ok, false);
  assert.equal(r.attempts.length, 2);
  assert.match(r.attempts[0], /status=0.*бинарь не появился/);
  assert.match(r.attempts[1], /status=1/);
  assert.match(r.attempts[1], /MethodCountCouldNotFindBest/);
});

test('Ф56F: нет System32 tar.exe — попытка поименно пропущена, работает PowerShell', (t) => {
  const root = tmpRoot(t);
  const destDir = path.join(root, 'actionlint-1.7.12');
  fs.mkdirSync(destDir, { recursive: true });
  const bin = gate.binaryPath('actionlint', root, 'win32');
  const spawn = () => {
    fs.writeFileSync(bin, 'fake');
    return { status: 0, stdout: '', stderr: '' };
  };
  const r = gate.unpackArchive(path.join(root, 'a.zip'), destDir, bin, {
    platform: 'win32',
    spawn,
    env: { SystemRoot: 'E:\\evil' },
    existsSync: (p) => fs.existsSync(p),
  });
  assert.equal(r.ok, true);
  assert.match(r.attempts[0], /tar\.exe.*не найден C:\\Windows\\System32\\tar\.exe/); // П22SYS232 чужой корень отклонён
});

test('Ф56F: checkBinary поименно — нет файла / spawn-error / status / чужая версия / OK', (t) => {
  const root = tmpRoot(t);
  const missing = gate.checkBinary('actionlint', root, 'win32');
  assert.equal(missing.ok, false);
  assert.match(missing.note, /не установлен: нет файла .*actionlint\.exe/);

  const bin = touchBin(root, 'actionlint', 'win32');
  const spawnErr = gate.checkBinary('actionlint', root, 'win32', () => ({
    status: null,
    stdout: '',
    stderr: '',
    error: Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }),
  }));
  assert.equal(spawnErr.ok, false);
  assert.match(spawnErr.note, /не запускается: .*spawn-error=EACCES/);

  const badStatus = gate.checkBinary('actionlint', root, 'win32', () => ({
    status: 2,
    stdout: '',
    stderr: 'boom',
  }));
  assert.match(badStatus.note, /проверка версии упала: .*--version: status=2.*stderr="boom"/);

  const wrong = gate.checkBinary('actionlint', root, 'win32', () => ({
    status: 0,
    stdout: '9.9.9\n',
    stderr: '',
  }));
  assert.match(wrong.note, /чужая версия: нужна 1\.7\.12.*вывел "9\.9\.9"/);

  const ok = gate.checkBinary('actionlint', root, 'win32', () => ({
    status: 0,
    stdout: '1.7.12\n',
    stderr: '',
  }));
  assert.deepEqual(ok, { ok: true, bin, note: '1.7.12' });
});

test('Ф56F seeded: installOne SHA-несовпадение — поименно, архив удалён', async (t) => {
  const root = tmpRoot(t);
  await assert.rejects(
    gate.installOne('actionlint', root, {
      platform: 'win32',
      arch: 'x64',
      downloadFn: async (_url, dest) => fs.writeFileSync(dest, 'not-a-zip'),
    }),
    /actionlint: SHA-256 архива не совпал \(ожидался закреплённый 6e7241b5.*получен [0-9a-f]{64}, размер 9 байт\)/,
  );
  assert.equal(fs.existsSync(path.join(root, 'dl', 'actionlint_1.7.12_windows_amd64.zip')), false);
});

test('Ф56F: installOne уже установлен — без загрузки', async (t) => {
  const root = tmpRoot(t);
  const bin = touchBin(root, 'gitleaks', 'win32');
  const got = await gate.installOne('gitleaks', root, {
    platform: 'win32',
    arch: 'x64',
    spawn: () => ({ status: 0, stdout: '8.30.1\n', stderr: '' }),
    downloadFn: async () => {
      throw new Error('загрузка не должна вызываться');
    },
  });
  assert.equal(got, bin);
});

test('Ф56F: настоящий tar.gz распаковывается tar-веткой (Linux-класс не сломан)', (t) => {
  const root = tmpRoot(t);
  const srcDir = path.join(root, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'actionlint'), '#!/bin/sh\necho 1.7.12\n');
  const archive = path.join(root, 'a.tar.gz');
  const made = spawnSync('tar', ['-czf', archive, '-C', srcDir, 'actionlint'], {
    encoding: 'utf8',
  });
  assert.equal(made.status, 0, made.stderr);
  const destDir = path.join(root, 'actionlint-1.7.12');
  fs.mkdirSync(destDir, { recursive: true });
  const bin = gate.binaryPath('actionlint', root, 'linux');
  const r = gate.unpackArchive(archive, destDir, bin, { platform: 'linux' });
  assert.equal(r.ok, true, r.attempts.join(' | '));
  assert.equal(fs.existsSync(bin), true);
});

test('Ф56F: describeRun и listDirNames дают диагноз, а не общую фразу', (t) => {
  const root = tmpRoot(t);
  fs.writeFileSync(path.join(root, 'README.md'), 'x');
  assert.match(gate.listDirNames(root), /README\.md/);
  assert.match(gate.listDirNames(path.join(root, 'nope')), /каталог не читается/);
  const described = gate.describeRun('tar', {
    status: null,
    signal: 'SIGKILL',
    stdout: '',
    stderr: 'err text',
    error: Object.assign(new Error('spawn tar ENOENT'), { code: 'ENOENT' }),
  });
  assert.match(described, /tar: status=null signal=SIGKILL spawn-error=ENOENT/);
  assert.match(described, /stderr="err text"/);
});
