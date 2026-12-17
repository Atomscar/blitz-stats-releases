// ПDT7-230: VERSION установщика — из package.json, target валидируется.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildArgs } = require('./build-makensis.cjs');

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
  const pe = Buffer.alloc(51 * 1024 * 1024); /* DH2026D16-ZIG04 */
  pe[0] = 0x4d;
  pe[1] = 0x5a; // MZ
  pe.writeUInt32LE(0x80, 0x3c);
  pe.write('PE\0\0', 0x80, 'latin1');
  // DH1519-JD06: версия — настоящий RT_VERSION ресурс, не подстрока.
  pe.writeUInt16LE(1, 0x80 + 6); // одна секция
  pe.writeUInt16LE(240, 0x80 + 20); // размер optional header PE32+
  const opt = 0x80 + 24;
  pe.writeUInt16LE(0x20b, opt);
  pe.writeUInt32LE(0x1000, opt + 112 + 16); // data directory ресурсов
  pe.writeUInt32LE(0x200, opt + 112 + 20);
  const sect = opt + 240;
  pe.writeUInt32LE(0x200, sect + 8);
  pe.writeUInt32LE(0x1000, sect + 12);
  pe.writeUInt32LE(0x200, sect + 16);
  pe.writeUInt32LE(0x400, sect + 20);
  const resDir = (off, name, target) => {
    pe.writeUInt16LE(1, off + 14);
    pe.writeUInt32LE(name, off + 16);
    pe.writeUInt32LE(target, off + 20);
  };
  resDir(0x400, 16, 0x80000018); // RT_VERSION
  resDir(0x418, 1, 0x80000030);
  resDir(0x430, 0x409, 0x48);
  const parts = [Buffer.from('VS_VERSIONINFO\0', 'utf16le')];
  let len = parts[0].length;
  for (const key of ['FileVersion', 'ProductVersion']) {
    const kb = Buffer.from(key + '\0', 'utf16le');
    parts.push(kb);
    len += kb.length;
    const pad = (4 - (len % 4)) % 4;
    if (pad) parts.push(Buffer.alloc(pad));
    len += pad;
    const vb = Buffer.from('2.3.0.0\0', 'utf16le');
    parts.push(vb);
    len += vb.length;
  }
  const versionData = Buffer.concat(parts);
  versionData.copy(pe, 0x500);
  pe.writeUInt32LE(0x1100, 0x448);
  pe.writeUInt32LE(versionData.length, 0x44c);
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
