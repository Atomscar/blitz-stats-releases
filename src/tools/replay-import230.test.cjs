// Unit пакета «Скорость реплеев 12с»: пул воркеров, хэш-скип,
// fallback без воркеров, ленивый stream на мусоре — честные отказы.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const root = path.join(__dirname, '..');
const RI = require(path.join(root, 'replay-import230.js'));
const Source = require(path.join(root, 'replay-source230.js'));

test('workerCount: слабый ПК 1 воркер, потолок 8, явный 0 = fallback', () => {
  assert.equal(RI.workerCount({ workers: 0 }), 0);
  assert.equal(RI.workerCount({ workers: 99 }), 8);
  const auto = RI.workerCount({});
  assert.ok(auto >= 1 && auto <= 8, 'auto workers в [1,8]: ' + auto);
});

test('известный SHA-256 пропускает парсинг даже мусорного файла', async () => {
  const buffer = Buffer.from('not a replay at all');
  const hash = Source.contentHash(buffer);
  const { results } = await RI.parseBatchFast([{ name: 'x.wotbreplay', buffer }], {
    knownHashes: new Set([hash]),
    workers: 0,
  });
  assert.equal(results[0].skippedKnown, true);
  assert.equal(results[0].entry, null);
});

test('мусорный файл: ok=false с причиной, не тишина и не краш', async () => {
  const { results, stats } = await RI.parseBatchFast(
    [{ name: 'bad.wotbreplay', buffer: Buffer.from('PK garbage') }],
    { knownHashes: new Set(), workers: 0 },
  );
  assert.equal(stats.workers, 0);
  assert.equal(results[0].ok, false);
  assert.ok(results[0].error, 'причина отказа обязательна');
  assert.ok(results[0].hash, 'хэш для карантина обязателен');
});

test('fillStreams на мусоре: stream null + предупреждение', async () => {
  const { results } = await RI.fillStreams(
    [{ arenaId: '1', buffer: Buffer.from('garbage'), players: [], ownerName: null }],
    { workers: 0 },
  );
  assert.equal(results[0].stream, null);
  assert.ok(results[0].warnings.length >= 1);
});

test('пустые батчи не падают', async () => {
  const a = await RI.parseBatchFast([], {});
  const b = await RI.fillStreams([], {});
  assert.deepEqual(a.results, []);
  assert.deepEqual(b.results, []);
  await RI.shutdownPool();
});

test('волна 103: jsonSizeCapped не завышает поток из мелких чисел', () => {
  const Worker = require(path.join(root, 'replay-worker230.js'));
  // Регрессия 99/100: реальный stream JSON 28713, прежняя оценка
  // 24/число давала >65536 и валидный бой терял stream.
  const timeline = Array.from({ length: 3000 }, (_, i) => ({ t: i % 160, hp: 100 + (i % 900) }));
  const value = { packets: 54113, timeline };
  const actual = JSON.stringify(value).length;
  assert.ok(actual < 65536, 'фикстура под капом: ' + actual);
  const est = Worker.jsonSizeCapped(value, 65536);
  assert.ok(est <= actual, 'оценка не выше реальной: ' + est + ' <= ' + actual);
  assert.ok(est <= 65536, 'валидный поток не отклоняется оценкой');
});

test('волна 103: jsonSizeCapped ранний выход, цикл и разделяемая ссылка', () => {
  const Worker = require(path.join(root, 'replay-worker230.js'));
  const big = { s: 'x'.repeat(70000) };
  assert.ok(Worker.jsonSizeCapped(big, 65536) > 65536);
  const cyclic = { a: 1 };
  cyclic.self = cyclic;
  assert.equal(Worker.jsonSizeCapped(cyclic, 65536), 65537);
  const shared = { hp: 500 };
  const dag = { a: shared, b: shared };
  assert.ok(Worker.jsonSizeCapped(dag, 65536) <= JSON.stringify(dag).length);
  assert.equal(Worker.jsonSizeCapped(null, 10), 4);
  assert.ok(Worker.jsonSizeCapped({ a: undefined, b: [undefined] }, 65536) <= 65536);
});
