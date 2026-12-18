// pack-asar-required230.test.cjs — фаза 47 фронт A (buyer #36):
// renderer/index.html дал ERR_FILE_NOT_FOUND в упакованном exe, а
// упаковка поименно обязательные файлы не проверяла. Детектор в
// pack-asar обязан падать ДО swap/артефакта, если в stage или в
// готовом asar нет renderer/index.html, renderer/toast.html,
// main.js, preload.js (или файл пуст/unpacked/не читается), а
// Windows-разделители в rel/listPackage не должны ломать проверку.
// Запуск: node --test tools/pack-asar-required230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const asar = require('@electron/asar');
const {
  REQUIRED_ASAR_ENTRIES,
  normalizeAsarEntry,
  assertRequiredStageEntries,
  assertRequiredAsarEntries,
} = require('./pack-asar.js');
const { patternMatches, builderExcluded } = require('./pack-refs.js');

function makeStage(t, omit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-asar-required-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const staged = new Set();
  for (const rel of REQUIRED_ASAR_ENTRIES.concat(['renderer/replay-history230.js'])) {
    if (rel === omit) continue;
    const dest = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, 'content of ' + rel + '\n');
    staged.add(rel);
  }
  return { dir, staged };
}

test('фаза47-A: обязательные файлы поименно — index/toast/main/preload', () => {
  assert.deepEqual(REQUIRED_ASAR_ENTRIES, [
    'renderer/index.html',
    'renderer/toast.html',
    'main.js',
    'preload.js',
  ]);
});

test('фаза47-A: Windows-разделители rel и listPackage нормализуются', () => {
  // Симуляция Windows-путей: rel с обратными слешами обязан
  // совпадать с posix-паттерном build.files, а listPackage на
  // Windows отдаёт \renderer\index.html (path.join).
  assert.equal(patternMatches('renderer\\index.html', 'renderer/**/*'), true);
  assert.equal(patternMatches('renderer/index.html', 'renderer/**/*'), true);
  assert.equal(builderExcluded('renderer\\.gitkeep'), true);
  assert.equal(normalizeAsarEntry('\\renderer\\index.html'), 'renderer/index.html');
  assert.equal(normalizeAsarEntry('/renderer/toast.html'), 'renderer/toast.html');
});

test('фаза47-A: stage без index.html — красный поименно (seeded)', (t) => {
  const { dir, staged } = makeStage(t, 'renderer/index.html');
  assert.throws(
    () => assertRequiredStageEntries(dir, staged),
    /в stage нет обязательных файлов поименно: renderer\/index\.html/,
  );
  const ok = makeStage(t, null);
  assert.doesNotThrow(() => assertRequiredStageEntries(ok.dir, ok.staged));
});

test('фаза47-A: asar с ordering+unpack содержит обязательные packed', async (t) => {
  const { dir } = makeStage(t, null);
  const ordering = path.join(dir, '..', 'ordering-' + path.basename(dir) + '.txt');
  t.after(() => fs.rmSync(ordering, { force: true }));
  fs.writeFileSync(
    ordering,
    REQUIRED_ASAR_ENTRIES.map((rel) => rel.split('/').join(path.sep)).join('\n') + '\n',
  );
  const asarPath = path.join(dir, '..', path.basename(dir) + '.asar');
  t.after(() => {
    fs.rmSync(asarPath, { force: true });
    fs.rmSync(asarPath + '.unpacked', { recursive: true, force: true });
  });
  await asar.createPackageWithOptions(dir.split(path.sep).join('/'), asarPath, {
    ordering,
    unpack: '{*.traineddata,**/renderer/replay-history230.js}',
  });
  const entries = assertRequiredAsarEntries(asarPath);
  assert.ok(entries >= REQUIRED_ASAR_ENTRIES.length);
  const listed = asar.listPackage(asarPath).map(normalizeAsarEntry);
  for (const rel of REQUIRED_ASAR_ENTRIES) assert.ok(listed.includes(rel), rel);
});

test('фаза47-A: asar без index.html — красный поименно до swap (seeded)', async (t) => {
  const { dir } = makeStage(t, 'renderer/index.html');
  const asarPath = path.join(dir, '..', path.basename(dir) + '-seeded.asar');
  t.after(() => fs.rmSync(asarPath, { force: true }));
  await asar.createPackageWithOptions(dir, asarPath, {});
  assert.throws(
    () => assertRequiredAsarEntries(asarPath),
    /в app\.asar нет обязательных файлов поименно: renderer\/index\.html/,
  );
});

test('фаза47-A: unpacked index.html — красный, обязан быть packed', async (t) => {
  const { dir } = makeStage(t, null);
  const asarPath = path.join(dir, '..', path.basename(dir) + '-unpacked.asar');
  t.after(() => {
    fs.rmSync(asarPath, { force: true });
    fs.rmSync(asarPath + '.unpacked', { recursive: true, force: true });
  });
  await asar.createPackageWithOptions(dir, asarPath, {
    unpack: '{*.traineddata,**/renderer/index.html}',
  });
  assert.throws(
    () => assertRequiredAsarEntries(asarPath),
    /обязательный файл помечен unpacked вместо packed в app\.asar: renderer\/index\.html/,
  );
});

test('фаза47-A: детектор в pack-asar стоит до swap asar', () => {
  const src = fs.readFileSync(path.join(__dirname, 'pack-asar.js'), 'utf8');
  const assertAt = src.indexOf('assertRequiredAsarEntries(asarTmpPath)');
  const swapAt = src.indexOf('fs.renameSync(asarTmpPath, asarPath)');
  assert.ok(assertAt > 0, 'вызов детектора по tmp-asar есть');
  assert.ok(swapAt > assertAt, 'детектор раньше swap в app.asar');
  assert.ok(src.includes('assertRequiredStageEntries(STAGE, staged)'), 'stage-детектор есть');
});
