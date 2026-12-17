// ПО1/ПСД1 (2.3.0): консенсус OCR 2-из-3, pixel-diff ROI, политики
// внешних вызовов и MAD+EWMA аномалии. Запуск: node --test tools/po1-psd1-230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Consensus = requireHere('../ocr-consensus230.js');
const Resilience = requireHere('../resilience230.js');

test('ПО1 консенсус: 2-из-3 согласие — high, спор — low, пусто — none', () => {
  assert.deepEqual(Consensus.consensusField([123, 123, 999]), {
    value: 123,
    confidence: 'high',
    votes: 3,
    agreed: 2,
  });
  const dispute = Consensus.consensusField([123, 999]);
  assert.equal(dispute.confidence, 'low');
  assert.deepEqual(Consensus.consensusField([null, 'x', NaN]), {
    value: null,
    confidence: 'none',
    votes: 0,
    agreed: 0,
  });
  // Один голос проверить нечем — не high.
  assert.equal(Consensus.consensusField([42]).confidence, 'low');
  // Уверенный соперник не даёт high даже при 2-из-3.
  const rival = Consensus.consensusField([
    { value: 10, confidence: 0.4 },
    { value: 10, confidence: 0.4 },
    { value: 99, confidence: 0.99 },
  ]);
  assert.equal(rival.confidence, 'low');
});

test('ПО1 консенсус полей боя по движкам', () => {
  const out = Consensus.consensusNumbers([
    { engine: 'a', credits: 5000, xp: 800 },
    { engine: 'b', credits: 5000, xp: 80 },
    { engine: 'c', credits: 50000, xp: 800 }, // Ф31: именованные движки
  ]);
  assert.equal(out.credits.value, 5000);
  assert.equal(out.credits.confidence, 'high');
  assert.equal(out.xp.value, 800);
  assert.equal(out.xp.confidence, 'high');
});

test('ПО1 pixel-diff ROI: одинаковые кадры, изменение, невалидный вход', () => {
  const frame = { width: 4, height: 2 };
  const a = new Uint8Array(4 * 2 * 4).fill(100);
  const b = new Uint8Array(a);
  assert.equal(Consensus.pixelDiffRoi(a, b, frame).changed, false);
  b[0] = 255;
  const diff = Consensus.pixelDiffRoi(a, b, frame);
  assert.equal(diff.diffPixels, 1);
  assert.equal(diff.changed, true);
  // ROI вне изменённого пикселя — чисто.
  const roi = Consensus.pixelDiffRoi(a, b, frame, { roi: { x: 1, y: 0, width: 3, height: 2 } });
  assert.equal(roi.diffPixels, 0);
  assert.equal(Consensus.pixelDiffRoi(a, b, { width: 0, height: 2 }), null);
  assert.equal(Consensus.pixelDiffRoi(new Uint8Array(3), b, frame), null);
});

test('ПСД1 retry: успех со второй попытки, backoff, отказ без повтора', async () => {
  const sleeps = [];
  let calls = 0;
  const out = await Resilience.withRetry(
    async () => {
      calls++;
      if (calls < 3) throw new Error('boom');
      return 'ok';
    },
    { attempts: 3, baseMs: 100, sleep: async (ms) => sleeps.push(ms), random: () => 0.5 },
  );
  assert.equal(out, 'ok');
  assert.deepEqual(sleeps, [100, 200]);
  let calls2 = 0;
  await assert.rejects(
    Resilience.withRetry(
      async () => {
        calls2++;
        throw new Error('fatal');
      },
      { attempts: 3, shouldRetry: () => false, sleep: async () => {} },
    ),
    /fatal/,
  );
  assert.equal(calls2, 1);
});

test('ПСД1 circuit breaker: open, отказ, half-open проба закрывает', async () => {
  let now = 1000;
  const breaker = Resilience.createCircuitBreaker({
    failureThreshold: 2,
    resetMs: 1000,
    now: () => now,
  });
  await assert.rejects(
    breaker.exec(async () => {
      throw new Error('x');
    }),
  );
  await assert.rejects(
    breaker.exec(async () => {
      throw new Error('x');
    }),
  );
  assert.equal(breaker.state(), 'open');
  await assert.rejects(
    breaker.exec(async () => 'never'),
    (e) => e.code === 'CIRCUIT_OPEN',
  );
  now += 1001;
  assert.equal(await breaker.exec(async () => 'probe-ok'), 'probe-ok');
  assert.equal(breaker.state(), 'closed');
});

test('ПСД1 bulkhead и timeout', async () => {
  const bulk = Resilience.createBulkhead({ limit: 1, queueLimit: 0 });
  let release;
  const first = bulk.exec(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  await assert.rejects(
    bulk.exec(async () => 'x'),
    (e) => e.code === 'BULKHEAD_FULL',
  );
  release('done');
  assert.equal(await first, 'done');
  await assert.rejects(
    Resilience.withTimeout(() => new Promise(() => {}), 20),
    (e) => e.code === 'ETIMEDOUT',
  );
  assert.equal(await Resilience.withTimeout(async () => 7, 1000), 7);
});

test('ПСД1 MAD+EWMA: выброс в спокойном ряде, короткий ряд — пусто', () => {
  const calm = Array.from({ length: 40 }, (_, i) => 100 + (i % 3));
  assert.deepEqual(Resilience.madEwmaAnomalies(calm), []);
  const spiked = calm.concat([100, 101, 5000]);
  const hits = Resilience.madEwmaAnomalies(spiked);
  assert.ok(hits.includes(spiked.length - 1), `hits=${hits}`);
  assert.deepEqual(Resilience.madEwmaAnomalies([1, 2, 99999]), []);
  // Не-числа не становятся нулями и не сдвигают индексы.
  const withHole = calm.slice();
  withHole[5] = null;
  assert.deepEqual(Resilience.madEwmaAnomalies(withHole), []);
});
