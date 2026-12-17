// confetti-split230.test.cjs — распил 2.3.0 renderer/confetti.js
// 1102->583 + confetti-core.js 588 (ratchet ≤600): ядро — дословные
// defaults/опции/физика/animate/формы в самодостаточной фабрике
// create(env), UMD как у родителя, window.confetti и reduced-motion
// прежние. Критично: воркер получает исходник фабрики перед
// сериализованным main, иначе в воркере нет ConfettiCore.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeCtx() {
  const ctx = {};
  for (const m of [
    'save',
    'restore',
    'translate',
    'rotate',
    'scale',
    'arc',
    'beginPath',
    'closePath',
    'fill',
    'moveTo',
    'lineTo',
    'clearRect',
    'fillRect',
    'drawImage',
    'ellipse',
    'fillText',
  ])
    ctx[m] = () => {};
  ctx.createPattern = () => ({ setTransform: () => {} });
  ctx.isPointInPath = () => false;
  ctx.measureText = () => ({
    actualBoundingBoxRight: 10,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxAscent: 8,
    actualBoundingBoxDescent: 2,
  });
  return ctx;
}

function makeEnv(extra) {
  const state = { reduced: true, created: 0 };
  const queue = new Map();
  let seq = 0;
  let time = 1000;
  const makeCanvas = (w, h) => ({
    width: w,
    height: h,
    style: {},
    setAttribute: () => {},
    getContext: () => makeCtx(),
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    transferControlToOffscreen: () => makeCanvas(w, h),
    transferToImageBitmap: () => ({ width: w, height: h }),
  });
  const body = {
    children: [],
    appendChild(c) {
      this.children.push(c);
    },
    contains(c) {
      return this.children.includes(c);
    },
    removeChild(c) {
      this.children = this.children.filter((x) => x !== c);
    },
  };
  const sandbox = {
    console,
    document: {
      documentElement: { clientWidth: 1024, clientHeight: 768 },
      createElement: () => {
        state.created++;
        return makeCanvas(300, 150);
      },
      body,
    },
    matchMedia: () => ({ matches: state.reduced }),
    requestAnimationFrame: (cb) => {
      const id = ++seq;
      queue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => queue.delete(id),
    setTimeout,
    clearTimeout,
    addEventListener: () => {},
    removeEventListener: () => {},
    ...(extra || {}),
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const pump = () => {
    let guard = 0;
    while (queue.size && guard++ < 500) {
      const cbs = [...queue.values()];
      queue.clear();
      time += 17;
      for (const cb of cbs) cb(time);
    }
  };
  const load = () => {
    vm.runInContext(read('renderer/confetti-core.js'), sandbox);
    vm.runInContext(read('renderer/confetti.js'), sandbox);
    return sandbox.confetti;
  };
  return { sandbox, state, body, makeCanvas, pump, load };
}

test('распил confetti: оба ≤600, регистрация core перед родителем везде', () => {
  for (const f of ['confetti.js', 'confetti-core.js']) {
    const src = read('renderer/' + f);
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
    assert.ok(Buffer.byteLength(src) <= byteCapFor(f), f + ' ≤40000 байт');
  }
  const indexHtml = read('renderer/index.html');
  assert.ok(indexHtml.indexOf('confetti-core.js') < indexHtml.indexOf('confetti.js'));
  const toastHtml = read('renderer/toast.html');
  assert.ok(toastHtml.indexOf('confetti-core.js') < toastHtml.indexOf('confetti.js'));
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = read('asar-ordering.txt').split('\n');
  assert.ok(
    ordering.indexOf('renderer/confetti-core.js') < ordering.indexOf('renderer/confetti.js'),
  );
  const startup = read('startup230.js');
  assert.ok(
    startup.indexOf("'renderer/confetti-core.js'") < startup.indexOf("'renderer/confetti.js'"),
  );
  const catchBaseline = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  assert.deepEqual(catchBaseline.files['renderer/confetti-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    !('confetti.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['confetti.js'] > 600,
    'grandfatheredRenderer только для >600: confetti.js',
  ); // фаза32
});

test('распил confetti: API прежний, reduced-motion по умолчанию уважается', async () => {
  const env = makeEnv();
  const confetti = env.load();
  assert.equal(typeof confetti, 'function');
  // ПDH1439IQ09: dispose — осознанное расширение API (освобождение worker).
  assert.deepEqual(Object.keys(confetti).sort(), [
    'create',
    'dispose',
    'reset',
    'shapeFromPath',
    'shapeFromText',
  ]);
  assert.equal(typeof env.sandbox.ConfettiCore.create, 'function');
  const cannon = confetti.create(env.makeCanvas(800, 600), { resize: false });
  // reduced-motion + дефолт: залпа нет, canvas не создаётся.
  await cannon({ particleCount: 5, ticks: 2 });
  assert.equal(env.state.created, 0);
  // явный opt-out вызывающего — залп идёт даже при reduced-motion.
  const p = cannon({ particleCount: 2, ticks: 2, disableForReducedMotion: false });
  env.pump();
  await p;
  // ОС-настройка выключена — дефолтный залп идёт.
  env.state.reduced = false;
  const p2 = cannon({ particleCount: 2, ticks: 2, shapes: ['square', 'circle', 'star'] });
  env.pump();
  await p2;
  cannon.reset();
  confetti.reset();
});

test('распил confetti: воркер получает ядро и стреляет', async () => {
  let blobParts = null;
  class OffscreenCanvas {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return makeCtx();
    }
    getBoundingClientRect() {
      return { width: this.width, height: this.height };
    }
    transferToImageBitmap() {
      return { width: this.width, height: this.height };
    }
  }
  const env = makeEnv({
    OffscreenCanvas,
    OffscreenCanvasRenderingContext2D: class {},
    Blob: class Blob {
      constructor(parts) {
        blobParts = parts;
      }
    },
    URL: { createObjectURL: () => 'blob:fake' },
    HTMLCanvasElement: (() => {
      class HTMLCanvasElement {}
      HTMLCanvasElement.prototype.transferControlToOffscreen = () => {};
      return HTMLCanvasElement;
    })(),
  });
  // Worker-стаб: исполняет сгенерированный код в отдельном vm —
  // ровно путь сериализации main + встроенной фабрики ядра.
  env.sandbox.Worker = class Worker {
    constructor() {
      this.listeners = new Set();
      const code = blobParts.join('');
      assert.ok(code.startsWith('var ConfettiCore = { create: function confettiCoreFactory'));
      const ws = {
        console,
        document: env.sandbox.document,
        OffscreenCanvas,
        matchMedia: env.sandbox.matchMedia,
        requestAnimationFrame: env.sandbox.requestAnimationFrame,
        cancelAnimationFrame: env.sandbox.cancelAnimationFrame,
        setTimeout,
        clearTimeout,
        postMessage: (msg) => {
          for (const fn of [...this.listeners]) fn({ data: msg });
        },
      };
      ws.self = ws;
      ws.window = ws;
      ws.globalThis = ws;
      this.ws = ws;
      vm.createContext(ws);
      vm.runInContext(code, ws);
    }
    addEventListener(_t, fn) {
      this.listeners.add(fn);
    }
    removeEventListener(_t, fn) {
      this.listeners.delete(fn);
    }
    postMessage(msg) {
      this.ws.onmessage({ data: msg });
    }
  };
  env.state.reduced = false;
  const confetti = env.load();
  const p = confetti({ particleCount: 3, ticks: 2 });
  env.pump();
  await p;
  assert.equal(env.body.children.length, 0, 'canvas убран после залпа воркера');
});
