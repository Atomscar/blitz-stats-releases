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
