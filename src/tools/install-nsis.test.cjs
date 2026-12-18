// install-nsis.test.cjs — Ф56Q: release-build #10 упал ENOENT, NSIS на
// windows-2025 не предустановлен. Seeded-тесты закреплённой установки:
// пин версии/URL/SHA-256, поименные компоненты, чужая версия, хэш-гейт
// с повторами, GITHUB_PATH, не-Windows отказ поименно.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const nsis = require('./install-nsis.cjs');

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'install-nsis-'));
}

function fakeInstallTree(root, omit) {
  const dir = nsis.nsisDir(root);
  for (const rel of nsis.NSIS_COMPONENTS) {
    if (omit?.includes(rel)) continue;
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'seed');
  }
  return dir;
}

const okSpawn = () => ({ status: 0, stdout: 'v3.11\n', stderr: '' });

test('Ф56Q: пин NSIS 3.11, официальный SourceForge URL и SHA-256', () => {
  assert.equal(nsis.NSIS.version, '3.11');
  assert.equal(nsis.NSIS.file, 'nsis-3.11.zip');
  assert.match(nsis.NSIS.url, /^https:\/\/downloads\.sourceforge\.net\/project\/nsis\//);
  assert.match(nsis.NSIS.sha256, /^[0-9a-f]{64}$/);
  // Сторонних плагинов в списке нет: только штатные Include/Plugins/языки.
  for (const rel of [
    'Include/MUI2.nsh',
    'Include/LogicLib.nsh',
    'Include/FileFunc.nsh',
    'Include/x64.nsh',
    'Include/WordFunc.nsh',
    'Include/nsDialogs.nsh',
    'Plugins/x86-unicode/System.dll',
    'Plugins/x86-unicode/nsExec.dll',
    'Plugins/x86-unicode/nsDialogs.dll',
    'Plugins/x86-unicode/LangDLL.dll',
  ]) {
    assert.ok(nsis.NSIS_COMPONENTS.includes(rel), rel);
  }
});

test('Ф56Q: checkInstalled зелёный на полном дереве, недостача поименна', () => {
  const root = tmpRoot();
  fakeInstallTree(root, ['Plugins/x86-unicode/nsExec.dll', 'Include/nsDialogs.nsh']);
  const bad = nsis.checkInstalled(root, { spawn: okSpawn });
  assert.equal(bad.ok, false);
  assert.match(bad.note, /nsExec\.dll/);
  assert.match(bad.note, /nsDialogs\.nsh/);
  fakeInstallTree(root);
  const good = nsis.checkInstalled(root, { spawn: okSpawn });
  assert.equal(good.ok, true, good.note);
  fs.rmSync(root, { recursive: true, force: true });
});

test('Ф56Q: чужая версия makensis красная поименно', () => {
  const root = tmpRoot();
  fakeInstallTree(root);
  const r = nsis.checkInstalled(root, {
    spawn: () => ({ status: 0, stdout: 'v3.09\n', stderr: '' }),
  });
  assert.equal(r.ok, false);
  assert.match(r.note, /чужая версия/);
  assert.match(r.note, /3\.11/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('Ф56Q: installNsis хэш-гейт, распаковка, компоненты и GITHUB_PATH', async () => {
  const root = tmpRoot();
  const payload = Buffer.from('seed-nsis-zip');
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  const githubPath = path.join(root, 'github-path.txt');
  const bin = await nsis.installNsis({
    root,
    platform: 'win32',
    env: { GITHUB_PATH: githubPath },
    expectedSha256: sha,
    downloadFn: async (_url, dest) => fs.writeFileSync(dest, payload),
    unpackFn: (_archive, destRoot, expectedBin) => {
      fakeInstallTree(destRoot);
      assert.equal(expectedBin, nsis.makensisPath(destRoot));
      return { ok: true, via: 'seed', attempts: ['seed ok'] };
    },
    spawn: okSpawn,
  });
  assert.equal(bin, nsis.makensisPath(root));
  assert.equal(fs.readFileSync(githubPath, 'utf8'), nsis.nsisDir(root) + '\n');
  fs.rmSync(root, { recursive: true, force: true });
});

test('Ф56Q: несовпавший SHA-256 — 3 попытки и поименный отказ', async () => {
  const root = tmpRoot();
  let downloads = 0;
  await assert.rejects(
    nsis.installNsis({
      root,
      platform: 'win32',
      env: {},
      expectedSha256: '0'.repeat(64),
      downloadFn: async (_url, dest) => {
        downloads++;
        fs.writeFileSync(dest, 'truncated');
      },
      spawn: okSpawn,
    }),
    /SHA-256 архива не совпал/,
  );
  assert.equal(downloads, 3);
  fs.rmSync(root, { recursive: true, force: true });
});

test('Ф56Q: уже установленный NSIS не качается повторно, PATH публикуется', async () => {
  const root = tmpRoot();
  fakeInstallTree(root);
  const githubPath = path.join(root, 'github-path.txt');
  const bin = await nsis.installNsis({
    root,
    platform: 'win32',
    env: { GITHUB_PATH: githubPath },
    downloadFn: async () => {
      throw new Error('download не должен вызываться');
    },
    spawn: okSpawn,
  });
  assert.equal(bin, nsis.makensisPath(root));
  assert.match(fs.readFileSync(githubPath, 'utf8'), /nsis-3\.11/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('Ф56Q: не-Windows отказ называет действие, а не молчит', async () => {
  await assert.rejects(
    nsis.installNsis({ platform: 'linux', root: tmpRoot(), env: {} }),
    /Windows NSIS 3\.11.*linux|linux.*NSIS/s,
  );
});
