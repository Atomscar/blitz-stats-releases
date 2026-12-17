// Blitz Stats — тесты integrity-core2.js (распил порция 1 integrity.js
// 2993->2518): фундамент путей/tmp/sha256/asar вынесен дословно, API
// родителя прежний, реэкспорты — те же ссылки.
// Запуск: node --test tools/integrity-core2.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../integrity-core2.js');
const Integrity = requireHere('../integrity.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-core2-test-'));
}

test('реэкспорт из integrity.js — те же ссылки (===), API прежний (40 ключей)', () => {
  assert.deepEqual(Object.keys(Integrity), [
    'MANIFEST_REL',
    'MANIFEST_SIG_REL',
    'ASAR_REL',
    'ASAR_PREFIX',
    'MANIFEST_EXEMPT',
    'KEY_FILES',
    'isSafeRelPath',
    'isAsarEntryPath',
    'isLockedClassPath',
    'sha256Buffer',
    'sha256FileRange',
    'parseAsarHeader',
    'flattenAsarHeader',
    'readAsarIndex',
    'writeAsar',
    'walkInstallDir',
    'collectShippedFiles',
    'buildManifest',
    'serializeManifest',
    'parseManifest',
    'signManifest',
    'verifyManifestSignature',
    'checkManifestFreshness',
    'isInsideDir',
    'verifyInstall',
    'integrityDetail',
    'crc32',
    'writeRepairZip',
    'parseZipCentralDirectory',
    'parseZipEntries',
    'defaultFetchRange',
    'downloadRepairFiles',
    'applyRepair',
    'verifyStagedAsar',
    'scanStagedRepairPlan',
    'verifyStagedRepairPlan',
    'applyStagedPlan',
    'recoverRepairJournal',
    'buildSwapScript',
    'repairReportText',
  ]);
  for (const k of [
    'isSafeRelPath',
    'isAsarEntryPath',
    'sha256Buffer',
    'sha256FileRange',
    'parseAsarHeader',
    'flattenAsarHeader',
    'readAsarIndex',
    'writeAsar',
    'isInsideDir',
  ]) {
    assert.equal(Integrity[k], Core[k], k);
  }
  assert.equal(Integrity.ASAR_REL, Core.ASAR_REL);
  assert.equal(Integrity.ASAR_PREFIX, Core.ASAR_PREFIX);
});

test('пути: безопасные проходят, traversal/зарезервированные/ADS — нет', () => {
  assert.equal(Core.isSafeRelPath('renderer/index.html'), true);
  assert.equal(Core.isSafeRelPath('../evil.js'), false);
  assert.equal(Core.isSafeRelPath('a/../b.js'), false);
  assert.equal(Core.isSafeRelPath('CON'), false);
  assert.equal(Core.isSafeRelPath('aux.txt'), false);
  assert.equal(Core.isSafeRelPath('a.txt:ads'), false);
  assert.equal(Core.isAsarEntryPath('resources/app.asar/main.js'), true);
  assert.equal(Core.isAsarEntryPath('resources/app.asar/../main.js'), false);
  assert.equal(Core.isInsideDir('/a/b', '/a/b/c'), true);
  assert.equal(Core.isInsideDir('/a/b', '/a/b'), false);
  assert.equal(Core.isInsideDir('/a/b', '/a/bc'), false);
  assert.equal(Core.foldRelPath('CAFÉ.JS'), 'café.js');
});

test('sha256: буфер, файл целиком и срез, честные ошибки среза', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'a.bin');
  fs.writeFileSync(file, Buffer.from('0123456789'));
  assert.equal(
    Core.sha256Buffer(Buffer.from('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(Core.sha256FileSync(file), await Core.sha256FileRange(file));
  assert.equal(await Core.sha256FileRange(file, 2, 3), Core.sha256Buffer(Buffer.from('234')));
  assert.equal(await Core.sha256FileRange(file, 0, 0), Core.sha256Buffer(Buffer.alloc(0)));
  await assert.rejects(Core.sha256FileRange(file, 8, 5), /выходит за конец/);
  await assert.rejects(Core.sha256FileRange(file, -1, 5), /недопустимый срез/);
});

test('asar: запись, индекс, заголовок и пересборка байт-в-байт', async () => {
  const dir = tmpdir();
  const asarPath = path.join(dir, 'app.asar');
  const entries = [
    { path: 'main.js', size: 11, data: Buffer.from('// main.js\n') },
    { path: 'renderer/index.html', size: 7, data: Buffer.from('<html/>') },
    { path: 'empty.txt', size: 0, data: Buffer.alloc(0) },
  ];
  const written = await Core.writeAsar(asarPath, entries);
  assert.equal(written.entries, 3);
  const index = await Core.readAsarIndex(asarPath);
  assert.deepEqual(
    index.entries.map((e) => e.path),
    ['empty.txt', 'main.js', 'renderer/index.html'],
  );
  const header = Core.parseAsarHeader(fs.readFileSync(asarPath));
  assert.equal(header.dataStart, index.dataStart);
  assert.deepEqual(
    Core.flattenAsarHeader(header.header).map((e) => e.path),
    index.entries.map((e) => e.path),
  );
  const rebuilt = path.join(dir, 'rebuilt.asar');
  await Core.writeAsar(
    rebuilt,
    index.entries.map((e) => ({
      path: e.path,
      size: e.size,
      unpacked: e.unpacked,
      executable: e.executable,
      sourcePath: asarPath,
      sourceOffset: index.dataStart + e.offset,
    })),
    { headerTemplate: index.header },
  );
  assert.equal(await Core.sha256FileRange(rebuilt), await Core.sha256FileRange(asarPath));
  assert.throws(() => Core.parseAsarHeader(Buffer.alloc(4)), /слишком мал/);
});

test('tmp/backup: эксклюзивная запись не перезаписывает пред-подсаженный файл', () => {
  const dir = tmpdir();
  const target = path.join(dir, 'a.txt');
  fs.writeFileSync(target, 'original');
  const tmp = Core.repairTmpPath(target);
  Core.writeTmpExclusiveSync(tmp, 'new');
  assert.equal(fs.readFileSync(tmp, 'utf8'), 'new');
  assert.throws(() => Core.writeTmpExclusiveSync(tmp, 'evil'), /EEXIST/);
  const backup = target + '.blitz-repair-bak';
  Core.makeBackupSync(target, backup);
  assert.equal(fs.readFileSync(backup, 'utf8'), 'original');
  assert.equal(Core.isRepairBackupPath(backup, target), true);
  assert.equal(Core.isRepairBackupPath(path.join(dir, 'other.bak'), target), false);
  assert.equal(Core.pathEndsWithRel('/x/app/locales/ru.pak', 'locales/ru.pak'), true);
  assert.equal(Core.pathEndsWithRel('/x/app/ru.pak', 'locales/ru.pak'), false);
});

test('симлинк-компоненты видны, обычные пути — нет', () => {
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, 'real'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'real', 'a.txt'), 'x');
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'));
  assert.equal(Core.hasSymlinkComponent(dir, path.join(dir, 'real', 'a.txt')), false);
  assert.equal(Core.hasSymlinkComponent(dir, path.join(dir, 'link', 'a.txt')), true);
  assert.equal(Core.lstatSafe(path.join(dir, 'нет.txt')), null);
  assert.ok(Core.lstatSafe(path.join(dir, 'real', 'a.txt')).isFile());
});

test('ПLV3-230: второй JSON-документ после примитивного корня — отказ', () => {
  for (const bad of ['123 456', 'true false', 'null null', '{"a":1} 2', '[1] [2]', '"x" "y"']) {
    assert.equal(Core.hasDuplicateJsonKeys(bad), true, bad);
  }
  assert.equal(Core.hasDuplicateJsonKeys('123'), false);
  assert.equal(Core.hasDuplicateJsonKeys('{"a":1} '), false);
});
