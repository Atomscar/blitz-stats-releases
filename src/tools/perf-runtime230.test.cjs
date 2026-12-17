'use strict';
// ПPERF230: скорость/perf/runtime/надёжность — регрессии поиска новых
// дефектов 13 Dec 2026. Свежие фабрики, дефолты, без секретов/сети.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../resilience230.js');
const Ocr = require('../ocr-utility-core.js');
const Atomic = require('../atomic-write.js');
const Perf = require('../renderer/perf230.js');
const ReplayImport = require('../replay-import230.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('breaker: half-open пропускает одну пробу, остальные CIRCUIT_OPEN', async () => {
  let now = 0;
  const cb = R.createCircuitBreaker({ failureThreshold: 1, resetMs: 1000, now: () => now });
  await assert.rejects(
    cb.exec(async () => {
      throw new Error('x');
    }),
  );
  now = 2000;
  let conc = 0;
  let maxConc = 0;
  const probe = () =>
    cb.exec(async () => {
      conc++;
      maxConc = Math.max(maxConc, conc);
      await sleep(20);
      conc--;
      return 1;
    });
  const res = await Promise.allSettled([probe(), probe(), probe()]);
  assert.equal(maxConc, 1);
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(cb.state(), 'closed');
});

test('breaker: stale success не закрывает открытый breaker', async () => {
  const cb = R.createCircuitBreaker({ failureThreshold: 1, resetMs: 100000, now: () => 0 });
  let release;
  const slow = cb.exec(
    () =>
      new Promise((r) => {
        release = () => r('ok');
      }),
  );
  await assert.rejects(
    cb.exec(async () => {
      throw new Error('x');
    }),
  );
  assert.equal(cb.state(), 'open');
  release();
  assert.equal(await slow, 'ok');
  assert.equal(cb.state(), 'open');
});

test('bulkhead: queueLimit капится, FIFO дренаж не квадратичен по построению', async () => {
  const bh = R.createBulkhead({ limit: 1, queueLimit: 100000000 });
  let release;
  const first = bh.exec(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  const queued = [];
  for (let i = 0; i < 5000; i++) queued.push(bh.exec(async () => i).catch(() => -1));
  assert.equal(bh.queued(), 4096);
  release(0);
  await first;
  const done = await Promise.all(queued);
  assert.equal(done.filter((v) => v >= 0).length, 4096);
});

test('retry: jitter и паузы капится, sleep не выходит за 2^31-1', async () => {
  const sleeps = [];
  await assert.rejects(
    R.withRetry(
      async () => {
        throw new Error('x');
      },
      {
        attempts: 3,
        baseMs: 100,
        maxMs: 100000,
        random: () => 100,
        sleep: async (ms) => sleeps.push(ms),
      },
    ),
  );
  assert.deepEqual(sleeps, [125, 250]); // jitter зажат в [0,1], backoff честный
  const sleeps2 = [];
  await assert.rejects(
    R.withRetry(
      async () => {
        throw new Error('x');
      },
      {
        attempts: 2,
        baseMs: 1e12,
        maxMs: 1e12,
        sleep: async (ms) => sleeps2.push(ms),
      },
    ),
  );
  assert.ok(sleeps2[0] <= 300000);
});

test('ocr queue: зависший onExecTimeout освобождает слот по капу', async () => {
  const q = Ocr.createOcrQueue(4, 5000, 100);
  const p1 = q.enqueue(() => new Promise(() => {}), {
    queueTimeoutMs: 1000,
    execTimeoutMs: 10,
    onExecTimeout: () => new Promise(() => {}),
  });
  await assert.rejects(p1, /ocr timeout/);
  const second = await q.enqueue(async () => 2, { queueTimeoutMs: 5000, execTimeoutMs: 1000 });
  assert.equal(second, 2);
});

test('ocr queue: whenIdle коалесцируется в один промис', async () => {
  const q = Ocr.createOcrQueue(4, 5000);
  let release;
  const p = q.enqueue(
    () =>
      new Promise((r) => {
        release = r;
      }),
    {
      queueTimeoutMs: 1000,
      execTimeoutMs: 5000,
    },
  );
  await sleep(10); // задача стартовала (pump — microtask)
  const waiters = Array.from({ length: 100 }, () => q.whenIdle());
  assert.equal(new Set(waiters).size, 1);
  release(1);
  assert.equal(await p, 1);
  await waiters[0];
});

test('atomic: recover не читает гигантский tmp, prune капится порцией', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-perf230-'));
  try {
    const target = path.join(dir, 'store.json');
    fs.writeFileSync(target, '{битый');
    const big = path.join(dir, 'store.json.tmp-1-1-abcdef12');
    const fd = fs.openSync(big, 'w');
    fs.ftruncateSync(fd, 65 * 1024 * 1024);
    fs.closeSync(fd);
    assert.equal(
      Atomic.recoverStaleTmpSync(fs, target, () => true),
      false,
    );
    assert.equal(fs.readFileSync(target, 'utf8'), '{битый');
    for (let i = 0; i < 2100; i++) {
      fs.writeFileSync(path.join(dir, `x.json.tmp-1-${i}-abcdef12`), 'x');
    }
    const removed = Atomic.pruneStaleTmpSync(fs, path.join(dir, 'x.json'));
    assert.ok(removed <= 2000, 'removed=' + removed);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('perf collector: summary p50/p75/p95 известны и стабильны', () => {
  const c = Perf.createPerfCollector({ maxOpenSamples: 10000 });
  for (let i = 1; i <= 100; i++) c.recordOpen(i);
  const open = c.summary().open;
  assert.equal(open.p50Ms, 50);
  assert.equal(open.p75Ms, 75);
  assert.equal(open.p95Ms, 95);
  assert.equal(open.maxMs, 100);
});

test('replay import: дубликат в батче skippedKnown без синхронного хэша в main', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'replay-import230.js'), 'utf8');
  assert.ok(!src.includes("createHash('sha256')"), 'синхронный sha256 пачки вернулся');
  const buf = Buffer.from('не реплей');
  const { results } = await ReplayImport.parseBatchFast(
    [
      { name: 'a.wotbreplay', buffer: buf },
      { name: 'b.wotbreplay', buffer: buf },
    ],
    { workers: 0 },
  );
  assert.equal(results.length, 2);
  // AE: дубль битого файла — не skippedKnown (ошибка не прячется как известная);
  // хэши дублей при этом совпадают, синхронного хэша в main нет (выше).
  assert.equal(results[0].ok, false);
  assert.ok(results[0].hash);
  assert.equal(results[1].hash, results[0].hash);
  assert.notEqual(results[1].skippedKnown, true);
});

test('watch/a4/capture: статические контракты ПPERF230', () => {
  const root = path.join(__dirname, '..');
  const watch = fs.readFileSync(path.join(root, 'section-a12-watch.js'), 'utf8');
  assert.equal((watch.match(/const sig0 = fileSig/g) || []).length, 0);
  assert.ok(watch.includes('replay import timeout'));
  const a4 = fs.readFileSync(path.join(root, 'renderer', 'section-a4-ui.js'), 'utf8');
  assert.ok(a4.includes('nodeType === 1'));
  const a13 = fs.readFileSync(path.join(root, 'section-a13-main.js'), 'utf8');
  assert.ok(a13.includes('desktopCapturer timeout'));
  assert.ok(a13.includes('fs.promises?.writeFile'));
});
