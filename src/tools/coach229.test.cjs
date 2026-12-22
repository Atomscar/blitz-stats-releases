// 2.2.9: ИИ-тренер события/кэш, прогноз Platt+Brier, виджет DIP/палитры.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const C = require('../renderer/coach229.js');
const SRC = path.join(__dirname, '..');
const R = (win, damage) => ({ win, damage });

test('события: серия поражений, тренд, рекорд, антиспам', () => {
  const rs = [
    R(true, 1000),
    R(true, 1100),
    R(false, 900),
    R(false, 800),
    R(false, 700),
    R(false, 600),
  ];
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
  cache.set('k1', 'v1', 0);
  cache.set('k2', 'v2', 0);
  assert.equal(cache.get('k1', 10), 'v1');
  cache.set('k3', 'v3', 20);
  assert.equal(cache.get('k2', 30), null);
  assert.equal(cache.get('k1', 5000), null);
  assert.equal(cache.set('empty', '', 0), false);
});

test('прогноз: малая выборка честно null, калибровка Brier считается', () => {
  assert.equal(C.fitPlatt([{ score: 0.6, outcome: 1 }]).ok, false);
  const pairs = [];
  for (let i = 0; i < 100; i++)
    pairs.push({
      score: i % 2 ? 0.8 : 0.2,
      outcome: i % 5 === 0 ? (i % 2 ? 0 : 1) : i % 2 ? 1 : 0,
    });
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
  const pos = C.anchorPosition(
    { x: 960, y: 540 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: 1920, y: 0, width: 1280, height: 720 },
  );
  assert.deepEqual(pos, { x: 2560, y: 360 });
  assert.deepEqual(
    C.clickShape(
      [
        { x: -5, y: 0, width: 50, height: 20 },
        { x: 0, y: 0, width: 0, height: 9 },
      ],
      { width: 100, height: 40 },
    ),
    [{ x: 0, y: 0, width: 45, height: 20 }],
  );
  for (const p of Object.values(C.PALETTES)) assert.equal(C.validatePalette(p).ok, true, p.label);
  assert.equal(
    C.validatePalette({
      bg: '#ffffff',
      text: '#eeeeee',
      accent: '#000000',
      good: '#00aa00',
      bad: '#aa0000',
    }).ok,
    false,
  );
  const applied = C.applyPreset({ widgetScale: 9, custom: 1 }, 'ghost');
  assert.equal(applied.settings.widgetClickThrough, true);
  assert.equal(applied.settings.custom, 1);
  // Пресет не трогает настройки вне своего списка (включая кламп):
  // диапазоны — забота слоя настроек main.
  assert.equal(applied.settings.widgetScale, 9);
  // После «Призрака» любой другой пресет снимает click-through явно.
  assert.equal(C.applyPreset(applied.settings, 'compact').settings.widgetClickThrough, false);
  assert.equal(C.applyPreset(applied.settings, 'streamer').settings.widgetClickThrough, false);
  assert.equal(C.applyPreset({}, 'nope'), null);
});

test('попап: без three.js честный canvas, reduced-motion без вращения', () => {
  assert.equal(C.popupModelPlan({ tankType: 'heavyTank', win: true }).renderer, 'canvas-own');
  assert.equal(C.popupModelPlan({ tankType: 'heavyTank', reducedMotion: true }).rotate, false);
  assert.equal(C.popupModelPlan({ tankType: 'unknown' }).renderer, 'icon');
});

test('модуль в build.files и подключён в index.html', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/coach229.js покрыт renderer-glob */,
  );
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
    C.shapeDecision({
      flagOn: true,
      rects: [{ x: 10, y: 10, width: 100, height: 50 }],
      win,
      scale: 1.5,
    }),
    { action: 'set', rects: [{ x: 12, y: 12, width: 156, height: 81 }] },
  );
  // Нет видимых блоков — виджет целиком не прячем, сброс полным окном.
  assert.equal(C.shapeDecision({ flagOn: true, rects: [], win }).action, 'reset');
  assert.equal(
    C.shapeDecision({ flagOn: true, rects: [{ x: 0, y: 0, width: 0, height: 0 }], win }).action,
    'reset',
  );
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
  // Распил main.js порция 3 (2.3.0): aiExact дословно в main-core3-230.js.
  const core3 = fs.readFileSync(path.join(SRC, 'main-core3-230.js'), 'utf8');
  assert.ok(core3.includes('Coach229.createAiExact'));
  assert.ok(main.includes('Coach229.createShapeApplier'));
  for (const [fn, kind] of [
    ['requestAiAnalysis', 'battle'],
    ['requestAiSessionAnalysis', 'session'],
    ['requestAiAccountAnalysis', 'account'],
  ]) {
    const s = main.slice(main.indexOf('async function ' + fn));
    const lookup = s.indexOf("aiExact.lookup('" + kind + "'");
    // ИИ-МАКС230: сеть — единая цепочка askAiChain (кулдаун Pollinations
    // внутри неё), exact-кэш по-прежнему до сети, store — после ответа.
    const network = s.indexOf('await askAiChain(prompt');
    assert.ok(lookup > 0 && lookup < network, fn);
    // DH2114-M4: store с реальным провайдером ответа.
    assert.ok(s.indexOf('aiExact.store(exact.key, res.text, res.label)') > network, fn);
  }
  // Совет виджета: тот же snapshotHash — ключ кэша, проверка до кулдауна шлюза.
  const widgetAdviceSrc = main.slice(main.indexOf('async function maybeWidgetAdvice'));
  const getRawAt = widgetAdviceSrc.indexOf("aiExact.getRaw('widget-advice:'");
  const cooldownAt = widgetAdviceSrc.indexOf('ADVICE_GATEWAY_COOLDOWN_MS');
  assert.ok(getRawAt >= 0 && cooldownAt >= 0 && getRawAt < cooldownAt);
  assert.ok(
    widgetAdviceSrc.includes("aiExact.store('widget-advice:' + snapshotHash, checked.text)"),
  );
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

test('ПКОУЧ: ничья/неизвестный исход не поражение, порядок по ts', () => {
  const draw = C.sessionEvents(
    [
      { result: 'loss', damage: 900, tank: null },
      { result: 'loss', damage: 800, tank: null },
      { result: 'draw', damage: 1500, tank: null },
    ],
    {},
  );
  // П23CG-HC06: ничья — бой сессии и разрыв серии, не исключение.
  assert.equal(draw.battles, 3);
  assert.equal(draw.winrate, 0);
  assert.equal(draw.streak.win, null);
  assert.ok(!draw.events.some((e) => e.type === 'tilt'));
  assert.equal(C.sessionEvents([{ damage: 1000, tank: null }], {}).battles, 0);
  // Лента не по порядку импорта: серия считается по ts.
  // Фаза31: RN05 — ts вне эпохи Blitz (до 2014) не бой тренера,
  // поэтому фикстура на реальных метках, порядок тот же.
  const baseTs = Date.now() - 100000;
  const shuffled = C.sessionEvents(
    [
      { win: false, damage: 1, ts: baseTs + 3000 },
      { win: true, damage: 1, ts: baseTs + 1000 },
      { win: false, damage: 1, ts: baseTs + 4000 },
      { win: false, damage: 1, ts: baseTs + 2000 },
      { win: false, damage: 1, ts: baseTs + 5000 },
    ],
    {},
  );
  assert.equal(shuffled.streak.length, 4);
  assert.ok(shuffled.events.some((e) => e.type === 'tilt'));
  // Ключ эпизода стабилен при росте серии.
  const k4 = shuffled.events.find((e) => e.type === 'tilt').key;
  const k5 = C.sessionEvents(
    [true, false, false, false, false, false].map((win) => R(win, 1)),
    {},
  ).events.find((e) => e.type === 'tilt').key;
  assert.equal(k4, k5);
});

test('ПКОУЧ: прогноз не инвертируется, потолок 5-95, Brier out-of-sample', () => {
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const rs = Array.from({ length: 50 }, () => R(rnd() < 0.62, 1800));
  const fit = C.fitPlatt(C.walkForwardPairs(rs));
  assert.equal(fit.ok, true);
  assert.ok(fit.a > 0);
  assert.ok(fit.predictPct(0.95) >= 40 && fit.predictPct(0.05) <= 60);
  assert.equal(fit.predictPct(null), null);
  assert.equal(fit.predictPct(''), null);
  assert.ok(fit.brierOos != null && fit.oos === true && fit.holdoutN > 0);
  assert.equal(fit.brier, fit.brierOos);
  const sep = [];
  for (let i = 0; i < 20; i++) {
    sep.push({ score: 0.9, outcome: 1 });
    sep.push({ score: 0.1, outcome: 0 });
  }
  const fSep = C.fitPlatt(sep);
  assert.ok(fSep.predictPct(0.9) <= 95 && fSep.predictPct(0.1) >= 5);
  // currentScore — та же величина, что обучающий score.
  assert.equal(C.currentScore([R(true, 1), R(false, 1)]), 6 / 12);
  assert.equal(C.currentScore([]), null);
});

test('ПКОУЧ: антиспам cooldown для tilt, кэш без коллизий, якорь, палитры, попап', () => {
  assert.equal(
    C.shouldNotify(
      { seenKeys: ['lossstreak-3'], lastAt: 100000 },
      { key: 'lossstreak-4', priority: 90 },
      100100,
      300000,
    ).show,
    false,
  );
  const noTime = C.shouldNotify(
    { seenKeys: [], lastAt: null },
    { key: 'x', priority: 50 },
    null,
    300000,
  );
  assert.ok(noTime.nextState.lastAt > 0);
  const circ = { a: 1 };
  circ.self = circ;
  assert.equal(typeof C.cacheKey(circ), 'string');
  assert.notEqual(C.cacheKey({ x: NaN }), C.cacheKey({ x: null }));
  assert.notEqual(C.cacheKey({ d: new Date(0) }), C.cacheKey({ d: new Date(86400000) }));
  const cache = C.createExactCache({ max: 10, ttlMs: 60000 });
  cache.set('k', 'v');
  assert.equal(cache.get('k', Date.now()), 'v');
  const off = C.createExactCache({ max: 0 });
  assert.equal(off.set('a', '1', 0), false);
  assert.equal(off.stats().size, 0);
  const anch = C.anchorPosition(
    { x: 1920, y: 1080 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: 0, y: 0, width: 1280, height: 720 },
    { width: 440, height: 120 },
  );
  assert.deepEqual(anch, { x: 840, y: 600 });
  assert.equal(
    C.anchorPosition(
      { x: 10, y: 10 },
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 0, y: 0, width: NaN, height: 100 },
    ),
    null,
  );
  assert.equal(
    C.validatePalette({
      bg: '#ffffff',
      text: '#17202e',
      accent: '#ffffff',
      good: '#15803d',
      bad: '#dc2626',
    }).ok,
    false,
  );
  assert.ok(C.contrastRatio(C.PALETTES.light.accent, C.PALETTES.light.bg) >= 4.5);
  assert.deepEqual(C.popupModelPlan({ tankType: 'heavyTank' }).effects, []);
  // Мусорный урон не тянет средний, тренд-шум не событие.
  assert.equal(
    C.sessionEvents([R(true, ''), R(true, -5), R(true, true), R(true, 2000)], {}).avgDamage,
    2000,
  );
  const trend = C.sessionEvents(
    [true, false, true, false, false, true, true, false, true, true].map((win) => R(win, 1000)),
    {},
  );
  assert.ok(!trend.events.some((e) => e.type === 'trend'));
});

test('палитры применимые: paletteCssVars', () => {
  assert.equal(C.paletteCssVars(''), null);
  assert.equal(C.paletteCssVars('мусор'), null);
  const v = C.paletteCssVars('neon');
  assert.equal(v['--w-pal-bg-rgb'], '11,15,30');
  assert.equal(v['--w-pal-accent'], C.PALETTES.neon.accent);
  for (const k of Object.keys(C.PALETTES)) assert.ok(C.paletteCssVars(k), k);
});

test('распил 2.3.0: два core ≤600, API/порядок прежние, реэкспорт ===, регистрация', () => {
  const Core = require('../renderer/coach229-core.js');
  const AiCore = require('../renderer/coach229-ai-core.js');
  assert.deepEqual(Object.keys(C), [
    'sessionEvents',
    'currentScore',
    'shouldNotify',
    'stableStringify',
    'cacheKey',
    'createExactCache',
    'fitPlatt',
    'walkForwardPairs',
    'dipToPhysical',
    'physicalToDip',
    'anchorPosition',
    'clickShape',
    'shapeDecision',
    'createAiExact',
    'createShapeApplier',
    'PALETTES',
    'contrastRatio',
    'validatePalette',
    'sanitizeCustomPalette', // фаза31: экспорт используется продуктом, список ключей обновлён
    'paletteCssVars',
    'WIDGET_PRESETS',
    'applyPreset',
    'popupModelPlan',
  ]);
  assert.equal(Object.isFrozen(C), true);
  assert.equal(C.sessionEvents, Core.sessionEvents);
  assert.equal(C.currentScore, Core.currentScore);
  assert.equal(C.shouldNotify, Core.shouldNotify);
  assert.equal(C.stableStringify, AiCore.stableStringify);
  assert.equal(C.cacheKey, AiCore.cacheKey);
  assert.equal(C.createExactCache, AiCore.createExactCache);
  assert.equal(C.fitPlatt, AiCore.fitPlatt);
  assert.equal(C.walkForwardPairs, AiCore.walkForwardPairs);
  for (const f of ['coach229.js', 'coach229-core.js', 'coach229-ai-core.js']) {
    const src = fs.readFileSync(path.join(SRC, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(html.indexOf('coach229-core.js') < html.indexOf('coach229-ai-core.js'));
  assert.ok(html.indexOf('coach229-ai-core.js') < html.indexOf('coach229.js"'));
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыты renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/coach229-core.js') < ordering.indexOf('renderer/coach229.js'),
  );
  assert.ok(
    ordering.indexOf('renderer/coach229-ai-core.js') < ordering.indexOf('renderer/coach229.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/coach229-core.js'") < startup.indexOf("'renderer/coach229.js'"),
  );
  assert.ok(
    startup.indexOf("'renderer/coach229-ai-core.js'") < startup.indexOf("'renderer/coach229.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  for (const f of ['renderer/coach229-core.js', 'renderer/coach229-ai-core.js'])
    assert.deepEqual(catchBaseline.files[f], { commentOnly: 0, empty: 0, promiseEmpty: 0 });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('coach229.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['coach229.js'] > 600,
    'grandfatheredRenderer только для >600: coach229.js',
  ); // фаза32
  // Браузерные глобалы: core+ai-core+родитель без module, как defer-скрипты.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['coach229-core.js', 'coach229-ai-core.js', 'coach229.js'])
    vm.runInContext(fs.readFileSync(path.join(SRC, 'renderer', f), 'utf8'), ctx);
  assert.equal(typeof ctx.Coach229.sessionEvents, 'function');
  assert.equal(ctx.Coach229.sessionEvents, ctx.Coach229Core.sessionEvents);
  assert.equal(ctx.Coach229.fitPlatt, ctx.Coach229AiCore.fitPlatt);
  assert.equal(
    ctx.Coach229.sessionEvents([{ win: true, damage: 1841, tank: 'IS-7' }], { avgDamage: 1841 })
      .avgDamage,
    1841,
  );
});

test('QC 16:52: несуществующая дата боя не сдвигается в март и не продлевает серию', () => {
  const out = C.sessionEvents(
    [
      { win: false, at: '2026-02-28T12:00:00Z' },
      { win: false, at: '2026-03-01T12:00:00Z' },
      { win: true, at: '2026-02-31T12:00:00Z' },
      { win: true, at: '31 Feb 2026' },
    ],
    {},
  );
  assert.equal(out.battles, 2);
  assert.deepEqual(out.streak, { win: false, length: 2 });
  assert.equal(out.winrate, 0);
  // Настоящий момент с зоной и epoch-секунды (число и строка) — прежний порядок.
  const ok = C.sessionEvents(
    [
      { win: true, at: '2026-03-01T15:00:00+02:00' },
      { win: false, at: 1772280000 },
      { win: false, at: '1772366400' },
    ],
    {},
  );
  assert.equal(ok.battles, 3);
  assert.deepEqual(ok.streak, { win: true, length: 1 });
});
