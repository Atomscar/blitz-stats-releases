// session-state-screenshot.test.cjs — 2.3.0, распил порция 9:
// session-state.js (760->268, baseline 726 не поднят): п.159 редакция
// чёрным прямоугольником + п.162 ротация скриншотов + общие строгие
// хелперы вынесены дословно в session-state-screenshot.js (522) ради
// ratchet ≤600. Известные значения (golden снят до распила и совпал
// после), реэкспорт API session-state (===) и регистрация в
// упаковке/startup/catch-baseline.
// 13 Dec 2026 распил-2: родитель вырос до 591 (>560) — общие хелперы +
// п.159 редакция дословно в session-state-redaction.js (276), родитель
// 345 (ротация п.162), API реэкспорт ===, golden до/после идентичен.
// Запуск: node --test tools/session-state-screenshot.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const N = require('../session-state-screenshot.js');
const R = require('../session-state-redaction.js');
const S = require('../session-state.js');
const NOW = 1765570000000;
const DAY = 24 * 60 * 60 * 1000;

test('распил: строгие хелперы — известные значения', () => {
  assert.equal(N.num(5), 5);
  assert.equal(N.num('5'), null);
  assert.equal(N.num(null), null);
  assert.equal(N.num(true), null);
  assert.equal(N.num(Number.NaN), null);
  assert.equal(N.countOrZero(2, 3), 2);
  assert.equal(N.countOrZero(999, 3), 0);
  assert.equal(N.countOrZero('1', 3), 0);
  assert.equal(N.isObj({}), true);
  assert.equal(N.isObj([]), false);
  assert.equal(N.clamp01(1.5), 1);
  assert.equal(N.clamp01(-0.5), 0);
  const evil = {};
  Object.defineProperty(evil, 'boom', {
    enumerable: true,
    get() {
      throw new Error('g');
    },
  });
  assert.equal(N.safeGet(evil, 'boom'), undefined);
  assert.deepEqual(N.safeArrayItems([1, undefined, 3], 2), [1]);
  assert.deepEqual(N.safeArrayItems('nope'), []);
});

test('распил: п.159 редакция — геометрия, план, пиксели известны', () => {
  assert.equal(N.REDACTION_FILL, '#000000');
  assert.deepEqual(N.normalizeRedactionRect({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }), {
    x: 0.1,
    y: 0.2,
    w: 0.3,
    h: 0.4,
  });
  assert.deepEqual(N.normalizeRedactionRect({ x1: 0.9, y1: 0.8, x2: 0.1, y2: 0.2 }), {
    x: 0.1,
    y: 0.2,
    w: 0.8,
    h: 0.6,
  });
  assert.deepEqual(N.normalizeRedactionRect({ x: -0.5, y: 0.5, w: 1, h: 2 }), {
    x: 0,
    y: 0.5,
    w: 0.5,
    h: 0.5,
  });
  assert.equal(N.normalizeRedactionRect({ x: 0.1, y: 0.1, w: 0.001, h: 0.5 }), null);
  assert.equal(N.normalizeRedactionRect({ x: '0.1', y: 0.1, w: 0.5, h: 0.5 }), null);
  assert.deepEqual(
    N.redactionPlan(
      { width: 1920, height: 1080 },
      [
        { x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
        { x: 0, y: 0, w: 0.001, h: 0.001 },
      ],
      { previewWidth: 480 },
    ),
    {
      // KX09: один rect отклонён — план неполон, ok:true врал бы вызывающему.
      ok: false,
      reason: 'rects-rejected',
      fill: '#000000',
      style: 'black-rect',
      frame: { width: 1920, height: 1080 },
      rectsRel: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }],
      rectsPx: [{ x: 192, y: 108, w: 384, h: 108 }],
      rejected: 1,
      coverageRatio: 0.02,
      coverageIsUpperBound: true,
      preview: {
        width: 480,
        height: 270,
        fill: '#000000',
        rectsPx: [{ x: 48, y: 27, w: 96, h: 27 }],
      },
    },
  );
  assert.equal(N.redactionPlan({ width: 100, height: 50 }, [], {}).reason, 'no-rects');
  assert.equal(
    N.redactionPlan({ width: 100, height: 50 }, [{ x: 0, y: 0, w: 1, h: 1 }], { style: 'blur' })
      .reason,
    'only-solid-black',
  );
  const px = new Uint8ClampedArray(4 * 3 * 4).fill(200);
  const applied = N.applyBlackRectsToRgba(px, 4, 3, [{ x: 1, y: 1, w: 2, h: 1 }]);
  assert.deepEqual(
    Array.from(applied.slice(16, 32)),
    [200, 200, 200, 200, 0, 0, 0, 255, 0, 0, 0, 255, 200, 200, 200, 200],
  );
  assert.equal(px[20], 200); // вход не мутируется
  assert.equal(N.applyBlackRectsToRgba('str', 1, 1, []), null);
  assert.equal(N.applyBlackRectsToRgba(px, 4, 3, 'no'), null);
});

test('распил: п.162 ротация и «удалить все» — известные значения', () => {
  assert.equal(N.SCREENSHOT_RETENTION_DAYS, 7);
  assert.equal(N.SCREENSHOT_MAX_COUNT, 100);
  assert.equal(N.SCREENSHOT_MAX_BYTES, 200 * 1024 * 1024);
  const files = [
    { name: 'fresh.png', path: 'C:\\Shots\\fresh.png', at: NOW - DAY, sizeBytes: 100 },
    { name: 'old.png', path: 'C:\\Shots\\old.png', at: NOW - 8 * DAY, sizeBytes: 100 },
    { name: 'pinned-old.png', at: NOW - 30 * DAY, sizeBytes: 50, pinned: true },
    { name: 'unknown.png', sizeBytes: '1e3' },
    { name: 'future.png', at: NOW + DAY, sizeBytes: 10 },
  ];
  const plan = N.screenshotRotationPlan(files, NOW);
  assert.deepEqual(
    plan.keep.map((k) => [k.file.name, k.reason]),
    [
      ['fresh.png', 'within-retention'],
      ['pinned-old.png', 'pinned'],
      ['future.png', 'future-dated'],
      ['unknown.png', 'unknown-age'],
    ],
  );
  assert.deepEqual(
    plan.remove.map((k) => [k.file.name, k.reason]),
    [['old.png', 'expired']],
  );
  assert.equal(plan.keptCount, 4);
  assert.equal(plan.keptBytes, 1160);
  assert.deepEqual(N.screenshotDeleteAllPlan(files, {}), {
    ok: false,
    reason: 'confirmation-required',
    remove: [],
    count: 0,
  });
  assert.equal(N.screenshotDeleteAllPlan(files, { confirmed: true }).count, 5);
});

test('распил: API session-state прежний, реэкспорт === новому модулю', () => {
  assert.deepEqual(Object.keys(S), [
    'SESSION_STATES',
    'SESSION_EDGES',
    'SESSION_CONFIRMATIONS',
    'SESSION_INSTANT_CONFIDENCE',
    'SESSION_MIN_CONFIDENCE',
    'createSessionState',
    'stepSession',
    'REDACTION_FILL',
    'normalizeRedactionRect',
    'redactionPlan',
    'applyBlackRectsToRgba',
    'SCREENSHOT_RETENTION_DAYS',
    'SCREENSHOT_MAX_COUNT',
    'SCREENSHOT_MAX_BYTES',
    'screenshotRotationPlan',
    'screenshotDeleteAllPlan',
  ]);
  assert.equal(S.normalizeRedactionRect, N.normalizeRedactionRect);
  assert.equal(S.redactionPlan, N.redactionPlan);
  assert.equal(S.applyBlackRectsToRgba, N.applyBlackRectsToRgba);
  assert.equal(S.screenshotRotationPlan, N.screenshotRotationPlan);
  assert.equal(S.screenshotDeleteAllPlan, N.screenshotDeleteAllPlan);
  // Распил-2: хелперы/редакция родителя — те же функции ядра (===).
  assert.equal(N.num, R.num);
  assert.equal(N.countOrZero, R.countOrZero);
  assert.equal(N.isObj, R.isObj);
  assert.equal(N.safeGet, R.safeGet);
  assert.equal(N.clamp01, R.clamp01);
  assert.equal(N.safeArrayItems, R.safeArrayItems);
  assert.equal(N.REDACTION_FILL, R.REDACTION_FILL);
  assert.equal(N.normalizeRedactionRect, R.normalizeRedactionRect);
  assert.equal(N.redactionPlan, R.redactionPlan);
  assert.equal(N.applyBlackRectsToRgba, R.applyBlackRectsToRgba);
  // Родительская часть (п.176 автомат) поверх хелперов — golden.
  let a = S.createSessionState(NOW);
  a = S.stepSession(a, { screen: 'hangar', confidence: 0.6, at: NOW + 1000 });
  assert.equal(a.state, 'unknown');
  assert.equal(a.candidate, 'hangar');
  assert.equal(a.candidateCount, 1);
  a = S.stepSession(a, { screen: 'hangar', confidence: 0.6, at: NOW + 2000 });
  assert.equal(a.state, 'hangar');
  a = S.stepSession(a, { screen: 'dead', confidence: 0.95, at: NOW + 3000 });
  assert.equal(a.state, 'hangar'); // нелегальный прыжок платит +2
  assert.equal(a.candidateCount, 1);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('session-state-redaction.js'), true);
  assert.ok(
    pkg.build.files.indexOf('session-state-redaction.js') <
      pkg.build.files.indexOf('session-state-screenshot.js'),
  );
  assert.equal(pkg.build.files.includes('session-state-screenshot.js'), true);
  assert.ok(
    pkg.build.files.indexOf('session-state-screenshot.js') <
      pkg.build.files.indexOf('session-state.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('session-state-redaction.js'), true);
  assert.ok(
    ordering.indexOf('session-state-redaction.js') <
      ordering.indexOf('session-state-screenshot.js'),
  );
  assert.equal(ordering.includes('session-state-screenshot.js'), true);
  assert.ok(ordering.indexOf('session-state-screenshot.js') < ordering.indexOf('session-state.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'session-state-redaction.js'"), true);
  assert.ok(
    startup.indexOf("'session-state-redaction.js'") <
      startup.indexOf("'session-state-screenshot.js'"),
  );
  assert.equal(startup.includes("'session-state-screenshot.js'"), true);
  assert.ok(
    startup.indexOf("'session-state-screenshot.js'") < startup.indexOf("'session-state.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['session-state-redaction.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBaseline.files['session-state-screenshot.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('session-state.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['session-state.js'] > 600,
    'grandfathered только для >600: session-state.js',
  ); // фаза32: cap в baseline
  for (const f of [
    'session-state.js',
    'session-state-screenshot.js',
    'session-state-redaction.js',
  ]) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
  // Распил-2 цель: родитель ≤560, ядро ≤550.
  const parentLines =
    fs.readFileSync(path.join(SRC, 'session-state-screenshot.js'), 'utf8').split('\n').length - 1;
  assert.ok(parentLines <= 560, 'session-state-screenshot.js: ' + parentLines);
  const coreLines =
    fs.readFileSync(path.join(SRC, 'session-state-redaction.js'), 'utf8').split('\n').length - 1;
  assert.ok(coreLines <= 550, 'session-state-redaction.js: ' + coreLines);
});
