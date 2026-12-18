// ПDT7-230: VERSION установщика — из package.json, target валидируется.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildArgs } = require('./build-makensis.cjs');
const { makePeVersionBuffer } = require('./pe-test-fixture230.cjs');

test('build-makensis: args installer/portable с версией', () => {
  assert.deepEqual(buildArgs('installer', '2.3.0', '/repo'), [
    '-DVERSION=2.3.0',
    path.join('/repo', 'installer.nsi'),
  ]);
  assert.equal(buildArgs('portable', '2.3.0', '/repo')[1], path.join('/repo', 'portable.nsi'));
  assert.throws(() => buildArgs('setup', '2.3.0', '/repo'));
  assert.throws(() => buildArgs('installer', '2.3', '/repo'));
});

test('FH03: prerelease как в .nsi, leading zero и >65535 отклоняются', () => {
  const { buildArgs, parseArgs, parseMakensisVersion } = require('./build-makensis.cjs');
  assert.equal(buildArgs('installer', '2.3.1-beta.1', '/repo')[0], '-DVERSION=2.3.1-beta.1');
  assert.throws(() => buildArgs('installer', '02.3.0', '/repo'));
  assert.throws(() => buildArgs('installer', '2.3.70000', '/repo'));
  assert.throws(() => buildArgs('installer', '2.3.0-gamma.1', '/repo'));
  assert.deepEqual(parseArgs(['node', 'x', 'portable', '--dry-run']), {
    target: 'portable',
    dryRun: true,
  });
  assert.throws(() => parseArgs(['node', 'x', 'installer', '--dryrun']));
  assert.throws(() => parseArgs(['node', 'x', 'installer', 'extra']));
  assert.deepEqual(parseMakensisVersion('v3.11'), [3, 11]);
  assert.deepEqual(parseMakensisVersion('3.09-4'), [3, 9]);
  assert.equal(parseMakensisVersion('нет'), null);
});

test('ПME11: expectedOutFile версионный, verifyArtifact ловит отсутствие/старость/пустоту', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { expectedOutFile, verifyArtifact } = require('./build-makensis.cjs');
  assert.equal(
    expectedOutFile('portable', '2.3.0', '/repo'),
    path.join('/repo', 'BlitzStats-Portable-2.3.0.exe'),
  );
  assert.equal(
    expectedOutFile('installer', '2.3.1-beta.1', '/repo'),
    path.join('/repo', 'BlitzStats-Setup-2.3.1-beta.1.exe'),
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makensis-art-'));
  const file = path.join(dir, 'BlitzStats-Portable-2.3.0.exe');
  assert.throws(() => verifyArtifact(file, Date.now()), /не создал/);
  fs.writeFileSync(file, Buffer.alloc(1024));
  assert.throws(() => verifyArtifact(file, Date.now()), /мал/);
  // DH2024-B8: свежий мусор не-PE отклоняется, PE с версией проходит.
  fs.writeFileSync(
    file,
    Buffer.alloc(51 * 1024 * 1024, 0x41),
  ); /* DH2026D16-ZIG04 пол артефакта >50 МБ */
  assert.throws(() => verifyArtifact(file, Date.now() - 1000), /не PE-exe/);
  const pe = makePeVersionBuffer({ size: 51 * 1024 * 1024 }); /* DH2026D16-ZIG04 */
  fs.writeFileSync(file, pe);
  assert.throws(() => verifyArtifact(file, Date.now() - 1000, '9.9.9'), /не несёт версию/);
  const old = Date.now() - 60_000;
  fs.utimesSync(file, new Date(old), new Date(old));
  assert.throws(() => verifyArtifact(file, Date.now()), /устаревший/);
  const now = Date.now();
  fs.utimesSync(file, new Date(now), new Date(now));
  assert.equal(
    verifyArtifact(file, now - 1000, '2.3.0').size,
    51 * 1024 * 1024,
  ); /* DH2026D16-ZIG04 */
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Ф56O: штатные dll Electron 45 зелёные, чужой dll и подмена красные поименно', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { checkDistTopLevel } = require('./build-makensis.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makensis-top-'));
  const dist = path.join(dir, 'dist', 'win-unpacked');
  fs.mkdirSync(dist, { recursive: true });
  const pe64 = makePeVersionBuffer({ machine: 0x8664 });
  fs.writeFileSync(path.join(dist, 'Blitz Stats_wer.dll'), pe64);
  fs.writeFileSync(path.join(dist, 'dxcompiler.dll'), pe64);
  assert.deepEqual(checkDistTopLevel(dir).shipped.sort(), [
    'Blitz Stats_wer.dll',
    'dxcompiler.dll',
  ]);
  // Чужой dll даже с валидным PE — посторонний, красный поименно.
  fs.writeFileSync(path.join(dist, 'evil.dll'), pe64);
  assert.throws(() => checkDistTopLevel(dir), /посторонние файлы.*evil\.dll/);
  fs.rmSync(path.join(dist, 'evil.dll'));
  // Известное имя с мусором внутри — не доказательство происхождения.
  fs.writeFileSync(path.join(dist, 'dxcompiler.dll'), 'не PE');
  assert.throws(() => checkDistTopLevel(dir), /не PE x64: dxcompiler\.dll/);
  // x86-подмена штатной dll тоже красная.
  fs.writeFileSync(path.join(dist, 'dxcompiler.dll'), makePeVersionBuffer({ machine: 0x14c }));
  assert.throws(() => checkDistTopLevel(dir), /не PE x64: dxcompiler\.dll/);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('Ф56P: Electron-форма VS_VERSION_INFO зелёная, seeded чужая версия красная', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { checkDistExeVersion, peContainsVersion } = require('./build-makensis.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makensis-ver-'));
  const exe = path.join(dir, 'Blitz Stats.exe');
  // Реальная форма electron-builder 26/resedit: ключ VS_VERSION_INFO,
  // FileVersion ровно 2.3.0, ProductVersion 2.3.0.0.
  fs.writeFileSync(
    exe,
    makePeVersionBuffer({ machine: 0x8664, fileVersion: '2.3.0', productVersion: '2.3.0.0' }),
  );
  assert.equal(checkDistExeVersion(exe, '2.3.0'), true);
  // Seeded: чужая версия красная, фактические значения в тексте.
  assert.throws(
    () => checkDistExeVersion(exe, '2.3.1'),
    /не несёт версию 2\.3\.1 \(фактически: FileVersion=2\.3\.0, ProductVersion=2\.3\.0\.0\)/,
  );
  // Прежняя форма ключа VS_VERSIONINFO тоже честная.
  fs.writeFileSync(
    exe,
    makePeVersionBuffer({ machine: 0x8664, versionKey: 'VS_VERSIONINFO', version: '2.3.0.0' }),
  );
  assert.equal(checkDistExeVersion(exe, '2.3.0'), true);
  // Seeded: битый ключ и .1 в ProductVersion гейт не проходят.
  fs.writeFileSync(
    exe,
    makePeVersionBuffer({ machine: 0x8664, versionKey: 'VS_VERSION_INF0', version: '2.3.0.0' }),
  );
  assert.equal(peContainsVersion(exe, '2.3.0'), false);
  assert.throws(() => checkDistExeVersion(exe, '2.3.0'), /version-resource не читается/);
  fs.writeFileSync(
    exe,
    makePeVersionBuffer({ machine: 0x8664, fileVersion: '2.3.0', productVersion: '2.3.0.1' }),
  );
  assert.equal(peContainsVersion(exe, '2.3.0'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Ф56Q: ENOENT makensis называет действие install-nsis, не только факт', () => {
  const { checkMakensisVersion, makensisSpawnErrorMessage } = require('./build-makensis.cjs');
  const enoent = Object.assign(new Error('spawnSync makensis ENOENT'), { code: 'ENOENT' });
  assert.throws(
    () => checkMakensisVersion(() => ({ error: enoent, status: null })),
    /ENOENT.*node tools\/install-nsis\.cjs.*GITHUB_PATH/s,
  );
  assert.match(makensisSpawnErrorMessage(enoent), /NSIS 3\.11/);
  const other = Object.assign(new Error('spawnSync makensis EACCES'), { code: 'EACCES' });
  assert.doesNotMatch(makensisSpawnErrorMessage(other), /install-nsis/);
});
