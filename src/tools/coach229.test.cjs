// 2.2.9: ИИ-тренер события/кэш, прогноз Platt+Brier, виджет DIP/палитры.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../renderer/coach229.js');
const SRC = path.join(__dirname, '..');
const R = (win, damage) => ({ win, damage });

test('события: серия поражений, тренд, рекорд, антиспам', () => {
  const rs = [R(true, 1000), R(true, 1100), R(false, 900), R(false, 800), R(false, 700), R(false, 600)];
  const out = C.sessionEvents(rs, { avgDamage: 1800 });
  assert.ok(out.events.some((e) => e.type === 'tilt'));
  assert.equal(out.streak.length, 4);
  const ev = out.events[0];
  const first = C.shouldNotify({}, ev, 100000);
  assert.equal(first.show, true);
  assert.equal(C.shouldNotify(first.nextState, ev, 200000).reason, 'duplicate');
  assert.equal(C.sessionEvents([], null).events.length, 0);
  assert.equal(C.sessionEvents([{ win: 'yes' }], null).battles, 0);
});

test('точный кэш: порядок ключей не важен, значение важно, TTL и LRU', () => {
  assert.equal(C.cacheKey({ a: 1, b: [2, 3] }), C.cacheKey({ b: [2, 3], a: 1 }));
  assert.notEqual(C.cacheKey({ a: 1 }), C.cacheKey({ a: 2 }));
  const cache = C.createExactCache({ max: 2, ttlMs: 1000 });
  cache.set('k1', 'v1', 0); cache.set('k2', 'v2', 0);
  assert.equal(cache.get('k1', 10), 'v1');
  cache.set('k3', 'v3', 20);
  assert.equal(cache.get('k2', 30), null);
  assert.equal(cache.get('k1', 5000), null);
  assert.equal(cache.set('empty', '', 0), false);
});

test('прогноз: малая выборка честно null, калибровка Brier считается', () => {
  assert.equal(C.fitPlatt([{ score: 0.6, outcome: 1 }]).ok, false);
  const pairs = [];
  for (let i = 0; i < 100; i++) pairs.push({ score: i % 2 ? 0.8 : 0.2, outcome: i % 5 === 0 ? (i % 2 ? 0 : 1) : (i % 2 ? 1 : 0) });
  const fit = C.fitPlatt(pairs);
  assert.equal(fit.ok, true);
  assert.ok(fit.brier < fit.brierBase);
  assert.ok(fit.predictPct(0.8) > fit.predictPct(0.2));
  assert.ok(fit.bins.length >= 2);
  const wf = C.walkForwardPairs(Array.from({ length: 40 }, (_, i) => R(i % 2 === 0, 1000)));
  assert.equal(wf.length, 35);
});

test('виджет: DIP, якорь, shape, палитры контраст, пресеты whitelist', () => {
  assert.equal(C.dipToPhysical(100, 1.5), 150);
  assert.equal(C.physicalToDip(150, 1.5), 100);
  assert.equal(C.dipToPhysical(100, 0), null);
  const pos = C.anchorPosition({ x: 960, y: 540 }, { x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 0, width: 1280, height: 720 });
  assert.deepEqual(pos, { x: 2560, y: 360 });
  assert.deepEqual(C.clickShape([{ x: -5, y: 0, width: 50, height: 20 }, { x: 0, y: 0, width: 0, height: 9 }], { width: 100, height: 40 }),
    [{ x: 0, y: 0, width: 45, height: 20 }]);
  for (const p of Object.values(C.PALETTES)) assert.equal(C.validatePalette(p).ok, true, p.label);
  assert.equal(C.validatePalette({ bg: '#ffffff', text: '#eeeeee', accent: '#000000', good: '#00aa00', bad: '#aa0000' }).ok, false);
  const applied = C.applyPreset({ widgetScale: 9, custom: 1 }, 'ghost');
  assert.equal(applied.settings.widgetClickThrough, true);
  assert.equal(applied.settings.custom, 1);
  assert.ok(applied.settings.widgetScale <= 1.6);
  assert.equal(C.applyPreset({}, 'nope'), null);
});

test('попап: без three.js честный canvas, reduced-motion без вращения', () => {
  assert.equal(C.popupModelPlan({ tankType: 'heavyTank', win: true }).renderer, 'canvas-own');
  assert.equal(C.popupModelPlan({ tankType: 'heavyTank', reducedMotion: true }).rotate, false);
  assert.equal(C.popupModelPlan({ tankType: 'unknown' }).renderer, 'icon');
});

test('модуль в build.files и подключён в index.html', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/coach229.js'));
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  assert.ok(html.includes('coach229.js'));
  assert.ok(html.includes('coach229Html'));
});

test('shape: флаг выкл — none/reset полным окном, вкл — блоки x масштаб с запасом', () => {
  const win = { width: 480, height: 256 };
  assert.deepEqual(C.shapeDecision({ flagOn: false, wasActive: false, rects: [], win }), {
    action: 'none',
    rects: [],
  });
  assert.deepEqual(C.shapeDecision({ flagOn: false, wasActive: true, rects: [], win }), {
    action: 'reset',
    rects: [{ x: 0, y: 0, width: 480, height: 256 }],
  });
  // Блок 10,10 100x50 CSS при масштабе 1.5: 15,15 150x75 DIP + запас 3 DIP.
  assert.deepEqual(
    C.shapeDecision({ flagOn: true, rects: [{ x: 10, y: 10, width: 100, height: 50 }], win, scale: 1.5 }),
    { action: 'set', rects: [{ x: 12, y: 12, width: 156, height: 81 }] },
  );
  // Нет видимых блоков — виджет целиком не прячем, сброс полным окном.
  assert.equal(C.shapeDecision({ flagOn: true, rects: [], win }).action, 'reset');
  assert.equal(C.shapeDecision({ flagOn: true, rects: [{ x: 0, y: 0, width: 0, height: 0 }], win }).action, 'reset');
  assert.equal(C.shapeDecision({ flagOn: true, rects: [], win: null }).action, 'none');
});

test('shape за флагом: default выкл, реестр и safe-mode согласованы', () => {
  const Stability = require('../stability.js');
  const Automation = require('../automation.js');
  assert.equal(Stability.FLAG_DEFAULTS.widgetShape, false);
  assert.equal(Stability.evaluateFlag(null, 'widgetShape', 'seed'), false);
  const reg = Automation.FEATURE_FLAG_REGISTRY.find((f) => f.name === 'widgetShape');
  assert.ok(reg && reg.defaultOn === false);
  assert.ok(Automation.SAFE_MODE_DISABLED_FLAGS.includes('widgetShape'));
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(SRC, 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  assert.ok(main.includes("flagEnabled('widgetShape')"));
  assert.ok(main.includes("ipcMain.handle('widget-shape'"));
  assert.ok(preload.includes("'widget-shape'"));
  assert.ok(html.includes('reportWidgetShape'));
  assert.ok(html.includes('.w-controls')); // кнопки hover достижимы и при shape
});

test('exact-кэш ИИ подключён в сетевые вызовы до кулдауна, force обходит', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./renderer/coach229.js')"));
  assert.ok(main.includes('Coach229.createAiExact'));
  assert.ok(main.includes('Coach229.createShapeApplier'));
  for (const [fn, kind] of [
    ['requestAiAnalysis', 'battle'],
    ['requestAiSessionAnalysis', 'session'],
    ['requestAiAccountAnalysis', 'account'],
  ]) {
    const s = main.slice(main.indexOf('async function ' + fn));
    const lookup = s.indexOf("aiExact.lookup('" + kind + "'");
    const cooldown = s.indexOf("reason: 'cooldown'");
    const network = s.indexOf('await postJson(base');
    assert.ok(lookup > 0 && lookup < cooldown && cooldown < network, fn);
    assert.ok(s.indexOf('aiExact.store(exact.key, cleanText)') > network, fn);
  }
  // Совет виджета: тот же snapshotHash — ключ кэша, проверка до кулдауна шлюза.
  const adv = main.slice(main.indexOf('async function maybeWidgetAdvice'));
  assert.ok(adv.indexOf("aiExact.getRaw('widget-advice:'") < adv.indexOf('ADVICE_GATEWAY_COOLDOWN_MS'));
  assert.ok(adv.includes("aiExact.store('widget-advice:' + snapshotHash, checked.text)"));
});

test('createAiExact: force обходит, тот же промпт — попадание, другой — промах', () => {
  let now = 1000;
  const exact = C.createAiExact({ sha256Hex: (s) => 'h:' + s, now: () => now });
  const first = exact.lookup('battle', 'pollinations', 'm1', 'промпт', false);
  assert.equal(first.text, null);
  exact.store(first.key, 'разбор');
  assert.equal(exact.lookup('battle', 'pollinations', 'm1', 'промпт', false).text, 'разбор');
  assert.equal(exact.lookup('battle', 'pollinations', 'm1', 'промпт', true).text, null);
  assert.equal(exact.lookup('battle', 'pollinations', 'm2', 'промпт', false).text, null);
  assert.equal(exact.lookup('session', 'pollinations', 'm1', 'промпт', false).text, null);
  now += 7 * 3600 * 1000; // TTL 6 часов истёк
  assert.equal(exact.lookup('battle', 'pollinations', 'm1', 'промпт', false).text, null);
});

test('createShapeApplier: флаг выкл не трогает окно, вкл ставит, выкл сбрасывает', () => {
  const calls = [];
  const win = {
    isDestroyed: () => false,
    getBounds: () => ({ width: 480, height: 256 }),
    setShape: (rects) => calls.push(rects),
  };
  let flag = false;
  const applier = C.createShapeApplier({ getWin: () => win, flagOn: () => flag, scale: () => 1 });
  applier.setRects([{ x: 0, y: 0, width: 480, height: 90 }]);
  assert.equal(calls.length, 0);
  flag = true;
  applier.apply();
  assert.deepEqual(calls[0], [{ x: 0, y: 0, width: 480, height: 92 }]);
  assert.equal(applier.isActive(), true);
  flag = false;
  applier.apply();
  assert.deepEqual(calls[1], [{ x: 0, y: 0, width: 480, height: 256 }]);
  assert.equal(applier.isActive(), false);
});
