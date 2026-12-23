'use strict';
// 2.3.0 П9 скорость открытия: п.150,152,153,155,156.
// Тесты на известные значения, запуск: node --test tools/perf230.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const P = require('../renderer/perf230.js');
const S = require('../startup230.js');
const ROOT = path.join(__dirname, '..');

// ---------- п.150 ----------
test('п.150 yieldToMain: scheduler.yield в приоритете, затем postTask, затем таймер', async () => {
  const calls = [];
  await P.yieldToMain({
    scheduler: {
      yield: () => {
        calls.push('yield');
        return Promise.resolve();
      },
      postTask: () => {
        calls.push('postTask');
        return Promise.resolve();
      },
    },
    setTimeout: (fn) => {
      calls.push('timer');
      fn();
    },
  });
  // Ф31: зависший планировщик страхуется гонкой с таймером 50 мс (DH0944D16-ZAB06).
  assert.deepEqual(calls, ['yield', 'timer']);

  calls.length = 0;
  await P.yieldToMain({
    scheduler: {
      postTask: (fn, init) => {
        calls.push('postTask:' + init.priority);
        return Promise.resolve(fn());
      },
    },
    setTimeout: (fn) => {
      calls.push('timer');
      fn();
    },
  });
  assert.deepEqual(calls, ['postTask:user-visible', 'timer']);

  calls.length = 0;
  await P.yieldToMain({
    scheduler: null,
    setTimeout: (fn, ms) => {
      calls.push('timer:' + ms);
      fn();
    },
  });
  assert.deepEqual(calls, ['timer:0']);

  // Нативный yield бросил синхронно — fallback, а не краш рендера.
  calls.length = 0;
  await P.yieldToMain({
    scheduler: {
      yield: () => {
        throw new Error('boom');
      },
    },
    setTimeout: (fn) => {
      calls.push('timer');
      fn();
    },
  });
  assert.deepEqual(calls, ['timer']);
});

test('п.150 postTask: приоритет валидируется, fallback исполняет и пробрасывает ошибку', async () => {
  assert.equal(P.normPriority('background'), 'background');
  assert.equal(P.normPriority('срочно'), 'user-visible');
  assert.equal(P.normPriority(undefined), 'user-visible');
  let seen = null;
  const v = await P.postTask(() => 42, {
    priority: 'мусор',
    env: {
      scheduler: {
        postTask: (fn, init) => {
          seen = init;
          return Promise.resolve(fn());
        },
      },
    },
  });
  assert.equal(v, 42);
  assert.deepEqual(seen, { priority: 'user-visible' });
  await assert.rejects(
    P.postTask(
      () => {
        throw new Error('nope');
      },
      { env: { scheduler: null, setTimeout: (fn) => fn() } },
    ),
    /nope/,
  );
});

test('п.150 runChunked: бюджет 8мс, элемент 3мс — срезы [3,3,3,1], 3 yield', async () => {
  let clock = 0;
  const done = [];
  const res = await P.runChunked(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    (item) => {
      clock += 3;
      done.push(item);
    },
    { budgetMs: 8, now: () => clock, yieldFn: async () => {} },
  );
  assert.deepEqual(done, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(res, { processed: 10, yields: 3, slices: [3, 3, 3, 1] });
  assert.deepEqual(await P.runChunked([], () => {}), { processed: 0, yields: 0, slices: [] });
  assert.equal(P.shouldYield(100, 8, 107), false);
  assert.equal(P.shouldYield(100, 8, 108), true);
  assert.equal(P.shouldYield(100, 0, 9999), false);
});

test('п.150 bindPointerDown: pointerdown+passive, отписка, честный null без элемента', () => {
  const seen = [];
  const el = {
    addEventListener: (type, _fn, opts) => seen.push(['add', type, opts]),
    removeEventListener: (type, _fn, opts) => seen.push(['remove', type, opts]),
  };
  const unbind = P.bindPointerDown(el, () => {});
  assert.equal(typeof unbind, 'function');
  unbind();
  assert.deepEqual(seen, [
    ['add', 'pointerdown', { passive: true, once: false }],
    ['remove', 'pointerdown', { passive: true, once: false }],
  ]);
  assert.equal(
    P.bindPointerDown(null, () => {}),
    null,
  );
  assert.equal(P.bindPointerDown(el, null), null);
});

// ---------- п.152 ----------
test('п.152 percentile nearest-rank: p75 [100,200,300,400]=300, пустой ряд=null', () => {
  assert.equal(P.percentile([400, 100, 300, 200], 75), 300);
  assert.equal(P.percentile([100, 200, 300, 400], 50), 200);
  assert.equal(P.percentile([100, 200, 300, 400], 95), 400);
  assert.equal(P.percentile([], 75), null);
  assert.equal(P.percentile([null, 'x'], 75), null);
});

test('п.152 LoAF: виновник — самый долгий скрипт, query из URL вырезан', () => {
  const c = P.createPerfCollector();
  c.recordLoaf({
    duration: 120.44,
    blockingDuration: 70.2,
    startTime: 500,
    scripts: [
      { sourceFunctionName: 'small', sourceURL: 'file:///app/renderer/a.js', duration: 10 },
      {
        sourceFunctionName: 'renderTanks',
        sourceURL: 'file:///app/renderer/index.html?key=SECRET#x',
        duration: 80.06,
        forcedStyleAndLayoutDuration: 12.34,
      },
    ],
  });
  c.recordLoaf({ duration: 60, blockingDuration: 10, scripts: [] });
  assert.equal(c.recordLoaf({ duration: 'мусор' }), null);
  const s = c.summary();
  assert.equal(s.loaf.count, 2);
  assert.equal(s.loaf.totalBlockingMs, 80.2);
  assert.equal(s.loaf.worst.durationMs, 120.4);
  assert.deepEqual(s.loaf.worst.culprit, {
    name: 'renderTanks',
    source: 'file:///index.html',
    durationMs: 80.1,
    forcedStyleAndLayoutMs: 12.3,
  });
});

test('п.152 web-vitals attribution: известные значения, мусор и чужие метрики отброшены', () => {
  const c = P.createPerfCollector();
  c.recordWebVital({
    name: 'LCP',
    value: 1234.56,
    rating: 'good',
    attribution: { element: 'img.logo', url: 'file:///assets/logo.png?token=SECRET', evil: 'x' },
  });
  c.recordWebVital({ name: 'CLS', value: 0.12345, rating: 'poor' });
  assert.equal(c.recordWebVital({ name: 'FID', value: 10 }), null);
  assert.equal(c.recordWebVital({ name: 'INP', value: -5 }), null);
  const s = c.summary();
  assert.equal(s.vitals.LCP.value, 1234.6);
  assert.deepEqual(s.vitals.LCP.attribution, {
    element: 'img.logo',
    url: 'file:///logo.png',
  });
  assert.equal(s.vitals.CLS.value, 0.123);
});

test('п.152 диагностика: p75 открытия, статусы по порогам, нет замеров — skip', () => {
  const c = P.createPerfCollector();
  for (const ms of [100, 200, 300, 400]) c.recordOpen(ms);
  c.recordLoaf({
    duration: 120,
    blockingDuration: 70,
    scripts: [{ sourceFunctionName: 'renderTanks', duration: 80 }],
  });
  c.recordWebVital({ name: 'LCP', value: 1200, rating: 'good' });
  const check = P.diagnosticsCheck(c.summary(), { checkedAt: '2026-12-12T00:00:00.000Z' });
  assert.equal(check.id, 'perf-open');
  assert.equal(check.status, 'ok');
  assert.equal(
    check.detail,
    'открытие до DOMContentLoaded p75=300мс (n=4, max=400мс); LoAF: 1, blocking 70мс, ' +
      'худший кадр 120мс, виновник renderTanks 80мс; LCP=1200мс (хорошо); ' +
      'INP: не измерено (нет взаимодействий от 40мс)',
  );
  const slow = P.createPerfCollector();
  slow.recordOpen(2000);
  assert.equal(P.diagnosticsCheck(slow.summary()).status, 'warn');
  slow.recordOpen(9000);
  slow.recordOpen(9000);
  slow.recordOpen(9000);
  assert.equal(P.diagnosticsCheck(slow.summary()).status, 'fail');
  const empty = P.diagnosticsCheck(P.createPerfCollector().summary());
  assert.equal(empty.status, 'skip');
  assert.match(empty.detail, /не измерено/);
});

test('п.152 observeLoaf/wireWebVitals: инжект, buffered, честный отказ без поддержки', () => {
  const c = P.createPerfCollector();
  let observed = null;
  class FakePO {
    constructor(cb) {
      this.cb = cb;
    }
    observe(opts) {
      observed = opts;
      this.cb({ getEntries: () => [{ duration: 90, blockingDuration: 40, scripts: [] }] });
    }
    disconnect() {}
  }
  const res = P.observeLoaf(FakePO, c);
  assert.equal(res.ok, true);
  assert.deepEqual(observed, { type: 'long-animation-frame', buffered: true });
  assert.equal(c.summary().loaf.count, 1);
  assert.equal(P.observeLoaf(null, c).ok, false);
  const wired = P.wireWebVitals(
    {
      onLCP: (cb) => cb({ name: 'LCP', value: 900, rating: 'good' }),
      onINP: () => {
        throw new Error('boom');
      },
    },
    c,
  );
  assert.deepEqual(wired, { ok: true, wired: ['LCP'] });
  assert.equal(c.summary().vitals.LCP.value, 900);
});

// ---------- п.153 ----------
test('п.153 план иконок: critical+видимые high — decodeNow, остальные idle-пакетами, дедуп по url', () => {
  const plan = P.planIconPipeline(
    [
      { id: 'tank1', url: 't1.png', priority: 'low' },
      { id: 'logo', url: 'logo.png', priority: 'critical', visible: true },
      { id: 'medal', url: 'medal.png', priority: 'high', visible: true },
      { id: 'tank2', url: 't2.png' },
      { id: 'logo-dup', url: 'logo.png', priority: 'low' },
      { id: 'hidden-high', url: 'hh.png', priority: 'high', visible: false },
      { id: 'no-url' },
    ],
    { idleBatch: 2 },
  );
  assert.equal(plan.total, 5);
  assert.deepEqual(
    plan.decodeNow.map((i) => i.id),
    ['logo', 'medal'],
  );
  assert.deepEqual(
    plan.idleBatches.map((b) => b.map((i) => i.id)),
    [['hidden-high', 'tank2'], ['tank1']],
  );
  assert.deepEqual(plan.decodeNow[0].attrs, {
    fetchpriority: 'high',
    loading: 'eager',
    decoding: 'async',
  });
  assert.deepEqual(P.iconAttrs({ priority: 'low' }), {
    fetchpriority: 'low',
    loading: 'lazy',
    decoding: 'async',
  });
  assert.deepEqual(P.iconAttrs({ visible: true }), {
    fetchpriority: 'auto',
    loading: 'eager',
    decoding: 'async',
  });
});

test('п.153 warmIcons: decode() главной сразу, idle через rIC, битая иконка — failed, не краш', async () => {
  const order = [];
  class FakeImage {
    set src(url) {
      this._url = url;
      order.push('src:' + url);
    }
    decode() {
      order.push('decode:' + this._url);
      return this._url === 'bad.png' ? Promise.reject(new Error('404')) : Promise.resolve();
    }
  }
  const plan = P.planIconPipeline(
    [
      { url: 'logo.png', priority: 'critical' },
      { url: 'bad.png', priority: 'low' },
      { url: 'ok.png', priority: 'low' },
    ],
    { idleBatch: 1 },
  );
  let ricCalls = 0;
  const res = await P.warmIcons(plan, {
    ImageCtor: FakeImage,
    requestIdleCallback: (cb, opts) => {
      ricCalls++;
      assert.deepEqual(opts, { timeout: 2000 });
      cb();
    },
  });
  assert.deepEqual(res, { decoded: 2, failed: 1, idleBatches: 2, ok: true });
  assert.equal(ricCalls, 2);
  assert.deepEqual(order.slice(0, 2), ['src:logo.png', 'decode:logo.png']);
  assert.deepEqual(await P.warmIcons(plan, { ImageCtor: null }), {
    decoded: 0,
    failed: 0,
    idleBatches: 0,
    ok: false,
  });
});

// ---------- п.155 ----------
test('п.155 compile cache: статусы, env-отключение, неподдерживаемый Node, сбой без краша', () => {
  const fake = (status) => ({
    enableCompileCache: (dir) => ({ status: status, directory: dir }),
  });
  assert.deepEqual(S.enableNodeCompileCache({ dir: '/tmp/cc', nodeModule: fake(1), env: {} }), {
    ok: true,
    status: 1,
    statusName: 'ENABLED',
    dir: '/tmp/cc',
    reason: undefined,
  });
  assert.equal(
    S.enableNodeCompileCache({ nodeModule: fake(2), env: {} }).statusName,
    'ALREADY_ENABLED',
  );
  const failed = S.enableNodeCompileCache({
    nodeModule: { enableCompileCache: () => ({ status: 0, message: 'disk full' }) },
    env: {},
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'disk full');
  let called = false;
  const disabled = S.enableNodeCompileCache({
    nodeModule: {
      enableCompileCache: () => {
        called = true;
      },
    },
    env: { NODE_DISABLE_COMPILE_CACHE: '1' },
  });
  assert.equal(disabled.statusName, 'DISABLED');
  assert.equal(called, false);
  assert.equal(S.enableNodeCompileCache({ nodeModule: {}, env: {} }).reason, 'unsupported-node');
  const thrown = S.enableNodeCompileCache({
    nodeModule: {
      enableCompileCache: () => {
        throw new Error('eperm');
      },
    },
    env: {},
  });
  assert.deepEqual([thrown.ok, thrown.statusName, thrown.reason], [false, 'FAILED', 'eperm']);
});

test('п.155 compile cache: реальный node:module принимает каталог (ENABLED/ALREADY_ENABLED)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-cc-'));
  try {
    const res = S.enableNodeCompileCache({ dir: path.join(dir, 'cache'), env: {} });
    assert.equal(res.ok, true);
    assert.ok([1, 2].includes(res.status), 'статус ' + res.status);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- п.156 ----------
test('п.156 asar.ordering: конфиг, файл и список синхронны, все строки реальны и в build.files', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.asar, { ordering: 'asar-ordering.txt' });
  assert.ok(pkg.build.files.includes('startup230.js'));
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/perf230.js покрыт renderer-glob */,
  );
  const text = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  assert.equal(text, S.renderAsarOrdering());
  assert.deepEqual(S.parseAsarOrdering(text), S.ASAR_ORDERING);
  // Распил main.js порции 1-4 (2.3.0): все ядра main (включая core4) —
  // горячими сразу за main.js, index.html следом за startup.
  // Ф31: main-store230.js — горячим сразу за main.js.
  // 2.3.4: main-store-core230.js (распил store) — горячим перед store.
  assert.deepEqual(S.ASAR_ORDERING.slice(0, 11), [
    'package.json',
    'main.js',
    'main-store-core230.js',
    'main-store230.js',
    'main-core230.js',
    'main-core2-230.js',
    'main-core3-230.js',
    'main-core4-230.js',
    'preload.js',
    'startup230.js',
    'renderer/index.html',
  ]);
  const v = S.validateAsarOrdering(S.ASAR_ORDERING, {
    rootDir: ROOT,
    buildFiles: pkg.build.files,
  });
  assert.deepEqual(v, { ok: true, errors: [], count: S.ASAR_ORDERING.length });
  // Валидатор ловит мусор: дубль, отсутствующий файл, файл вне build.files.
  const bad = S.validateAsarOrdering(['package.json', 'main.js', 'main.js', 'nope.js'], {
    rootDir: ROOT,
    buildFiles: pkg.build.files,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 3);
  assert.deepEqual(S.parseAsarOrdering(': a.js\n# comment\nrenderer\\index.html\nc.js\n'), [
    'a.js',
    'renderer/index.html',
    'c.js',
  ]); // AD30: C:/ADS не срезаются, комментарий и backslash нормализуются
});

test('п.156 упакованный asar: ordering реально кладёт горячие файлы первыми', async (t) => {
  let asar;
  try {
    asar = require('@electron/asar');
  } catch (err) {
    t.skip('@electron/asar не установлен: ' + err.message);
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-asar-'));
  try {
    const stage = path.join(dir, 'stage');
    fs.mkdirSync(path.join(stage, 'renderer'), { recursive: true });
    // Имена специально в обратном алфавитном порядке создания.
    fs.writeFileSync(path.join(stage, 'zzz.js'), 'z');
    fs.writeFileSync(path.join(stage, 'renderer', 'index.html'), '<html>');
    fs.writeFileSync(path.join(stage, 'main.js'), 'm');
    fs.writeFileSync(path.join(stage, 'package.json'), '{}');
    const ordering = path.join(dir, 'ordering.txt');
    fs.writeFileSync(
      ordering,
      S.renderAsarOrdering(['package.json', 'main.js', 'renderer/index.html']),
    );
    const out = path.join(dir, 'app.asar');
    await asar.createPackageWithOptions(stage, out, { ordering: ordering });
    const listed = asar
      .listPackage(out)
      .map((p) => p.replace(/\\/g, '/').replace(/^\//, ''))
      .filter((p) => p.includes('.'));
    assert.deepEqual(listed.slice(0, 3), ['package.json', 'main.js', 'renderer/index.html']);
    assert.equal(asar.extractFile(out, 'main.js').toString(), 'm');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('распил 2.3.0: perf230-core ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const Core = require('../renderer/perf230-core.js');
  for (const k of [
    'PRIORITIES',
    'normPriority',
    'yieldToMain',
    'postTask',
    'shouldYield',
    'runChunked',
    'bindPointerDown',
    'percentile',
    'loafCulprit',
    'normalizeLoaf',
    'normalizeVital',
  ])
    assert.equal(P[k], Core[k], k);
  for (const k of ['num', 'round1', 'VITAL_NAMES', 'VITAL_CAPS', 'VITAL_THRESHOLDS'])
    assert.equal(k in P, false, 'внутренние хелперы не в публичном API: ' + k);
  assert.deepEqual(Object.keys(P), [
    'PRIORITIES',
    'normPriority',
    'yieldToMain',
    'postTask',
    'shouldYield',
    'runChunked',
    'bindPointerDown',
    'percentile',
    'loafCulprit',
    'normalizeLoaf',
    'normalizeVital',
    'createPerfCollector',
    'observeLoaf',
    'wireWebVitals',
    'diagnosticsDetail',
    'diagnosticsCheck',
    'iconAttrs',
    'planIconPipeline',
    'warmIcons',
  ]);
  for (const f of ['perf230.js', 'perf230-core.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  const indexHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    indexHtml.indexOf('perf230-core.js') < indexHtml.indexOf('perf230.js'),
    'core грузится перед родителем',
  );
  assert.match(
    indexHtml,
    /<script src="perf230-core\.js"><\/script><script src="perf230\.js"><\/script>/,
    'оба без defer — коллектор LoAF стартует до основного скрипта',
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('renderer/perf230-core.js') < ordering.indexOf('renderer/perf230.js'));
  const startup = fs.readFileSync(path.join(ROOT, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/perf230-core.js'") < startup.indexOf("'renderer/perf230.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['renderer/perf230-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('perf230.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['perf230.js'] > 600,
    'grandfatheredRenderer только для >600: perf230.js',
  ); // фаза32
  // Браузерный глобал: core+родитель без module, как скрипты без defer.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', 'perf230-core.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', 'perf230.js'), 'utf8'), ctx);
  assert.equal(typeof ctx.Perf230.createPerfCollector, 'function');
  assert.equal(ctx.Perf230.normalizeVital, ctx.Perf230Core.normalizeVital);
  assert.equal(ctx.Perf230.percentile([100, 200, 300, 400], 75), 300);
});
