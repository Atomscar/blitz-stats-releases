'use strict';
/* Фаза 57 фронт L: Build & release #32 (run 50363339167, тег v2.3.0
 * на 225b91a) verify упал одной ошибкой «.blockmap: структура не
 * app-builder v2»: реальный app-builder пишет version СТРОКОЙ "2",
 * а verify требовал число 2. Тот же класс был в клиенте дельты
 * (parseBlockMap/computePlan отклоняли реальный blockmap). Ремонт:
 * принимаются ровно 2 и "2", остальная строгость не ослаблена:
 * 3/"3"/" 2"/"2.0"/мусор отклоняются поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');

const TOOLS = __dirname;
const SRC = path.join(TOOLS, '..');
const Delta = require(path.join(SRC, 'delta-blockmap.js'));

const CHECKSUM = 'AAAAAAAAAAAAAAAAAAAAAAAA'; // 24 симв. base64-алфавита
function blockmap(version) {
  return {
    version,
    files: [{ name: 'BlitzStats-Setup-2.3.0.exe', offset: 0, checksums: [CHECKSUM], sizes: [10] }],
  };
}

test('Ф57-L: клиент дельты принимает version "2" и 2, нормализует в 2', () => {
  for (const version of ['2', 2]) {
    const parsed = Delta.parseBlockMap(blockmap(version));
    assert.equal(parsed.version, 2, String(version));
    assert.equal(parsed.totalSize, 10);
    assert.equal(parsed.blockCount, 1);
  }
  // Реальная форма ассета: gzip JSON, version строкой.
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(blockmap('2')), 'utf8'));
  assert.equal(Delta.parseBlockMap(gz).version, 2);
  assert.equal(Delta.parseBlockMap(JSON.stringify(blockmap('2'))).version, 2);
});

test('Ф57-L seeded: клиент дельты отклоняет 3/"3"/мусор поименно', () => {
  for (const version of [3, '3', ' 2', '2 ', '2.0', 2.5, null, true, undefined, 'v2', '']) {
    assert.throws(
      () => Delta.parseBlockMap(blockmap(version)),
      (e) => e && e.code === 'blockmap-version',
      'version=' + JSON.stringify(version),
    );
  }
});

test('Ф57-L: computePlan принимает карты "2"/2 вперемешку, "3" отклоняет', () => {
  const hand = (version) => ({
    version,
    offset: 0,
    totalSize: 10,
    blockCount: 1,
    checksums: [CHECKSUM],
    sizes: [10],
  });
  for (const [oldV, newV] of [
    ['2', '2'],
    [2, '2'],
    ['2', 2],
    [2, 2],
  ]) {
    const plan = Delta.computePlan(hand(oldV), hand(newV));
    assert.ok(plan && Array.isArray(plan.ops), oldV + '->' + newV);
  }
  for (const [oldV, newV] of [
    ['3', '2'],
    ['2', 3],
    [' 2', '2'],
  ]) {
    assert.throws(
      () => Delta.computePlan(hand(oldV), hand(newV)),
      (e) => e && e.code === 'blockmap-version',
      oldV + '->' + newV,
    );
  }
});

test('Ф57-L: verify принимает version "2" и 2, seeded 3/"3"/мусор — нет', () => {
  const src = fs.readFileSync(path.join(TOOLS, 'verify-release-channel.js'), 'utf8');
  // Голого сравнения только с числом не осталось ни в latest, ни в beta.
  assert.ok(!/bm\.version !== 2 \|\|/.test(src), 'осталось голое bm.version !== 2');
  const accepts = src.match(/\(bm\.version !== 2 && bm\.version !== '2'\)/g) || [];
  assert.ok(accepts.length >= 1, 'нет приёма "2" в verify');
  const helper = src.match(/function blockmapFileEntry[\s\S]*?\n\}/);
  if (helper) {
    // Зеркало: один helper на latest и beta — проверяем саму функцию.
    assert.equal(accepts.length, 1, 'helper один на latest+beta');
    const blockmapFileEntry = new Function(helper[0] + '; return blockmapFileEntry;')();
    for (const version of ['2', 2]) {
      assert.ok(blockmapFileEntry(blockmap(version), true), 'latest ' + version);
      assert.ok(blockmapFileEntry(blockmap(version), false), 'beta ' + version);
    }
    for (const version of [3, '3', ' 2', '2.0', null, true, undefined, '']) {
      assert.equal(blockmapFileEntry(blockmap(version), true), null, 'seeded ' + version);
      assert.equal(blockmapFileEntry(blockmap(version), false), null, 'seeded beta ' + version);
    }
    // Остальная строгость не ослаблена.
    const badOffset = blockmap('2');
    badOffset.files[0].offset = 1;
    assert.equal(blockmapFileEntry(badOffset, true), null, 'offset');
    const badSizes = blockmap('2');
    badSizes.files[0].sizes = [0];
    assert.equal(blockmapFileEntry(badSizes, true), null, 'sizes');
  } else {
    // Desktop: latest и beta — два inline-места, оба принимают "2".
    assert.equal(accepts.length, 2, 'desktop: latest+beta поименно');
  }
});
