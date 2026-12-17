'use strict';
/* pot1-measure230.test.cjs — ПОТ1: замер пары, известные значения.
 * Запуск: node --test tools/pot1-measure230.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./pot1-measure230.cjs');
const DeltaBlockmap = require('../delta-blockmap.js');

test('ПОТ1: один изменённый блок из десяти = скачивание 10%', () => {
  const a = Buffer.alloc(100000, 65);
  const b = Buffer.from(a);
  b[50000] = 66;
  const r = P.measurePairBuffers(a, b, { chunkBytes: 10000 });
  assert.equal(r.downloadBytes, 10000);
  assert.equal(r.downloadPercentOfFull, 10);
  assert.equal(r.plan.copyBytes, 90000);
  assert.equal(r.plan.changedBlocks, 1);
});

test('ПОТ1: идентичная пара = скачивание 0', () => {
  const a = Buffer.from('blitz-stats'.repeat(5000));
  const r = P.measurePairBuffers(a, Buffer.from(a), { chunkBytes: 4096 });
  assert.equal(r.downloadBytes, 0);
  assert.equal(r.downloadPercentOfFull, 0);
});

test('ПОТ1: blockmap читается парсером приложения, chunk по умолчанию дельты', () => {
  const map = DeltaBlockmap.parseBlockMap(P.blockMapOf(Buffer.alloc(1000, 1)));
  assert.equal(map.totalSize, 1000);
  assert.equal(map.blockCount, 1);
  assert.throws(() => P.blockMapOf(Buffer.alloc(0)), /пустой/);
});

test('ПОТ1: сжатие store/gzip/brotli на сжимаемых данных, известные отношения', () => {
  const rows = P.compressionMeasure(Buffer.alloc(100000, 65));
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by.store.bytes, 100000);
  assert.equal(by.store.ratioPercent, 100);
  assert.ok(by['gzip-9'].bytes < 1000, 'gzip-9: ' + by['gzip-9'].bytes);
  assert.ok(by['brotli-11'].bytes < 1000, 'brotli-11: ' + by['brotli-11'].bytes);
  for (const r of rows) assert.ok(Number.isFinite(r.ms) && r.ms >= 0, r.name);
});
