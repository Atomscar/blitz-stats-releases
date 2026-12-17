// Blitz Stats 2.3.0 (фронт BX10): unit-тесты поставляемых модулей
// widget-ux230.js, widget-session-sync230.js и freshness230.js —
// известные значения и мусор на входе, без выдуманных цифр.
// Запуск: node --test tools/widget-freshness230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const UX = requireHere('../widget-ux230.js');
const SYNC = requireHere('../widget-session-sync230.js');
const FRESH = requireHere('../freshness230.js');

test('widget-ux230: clampScale держит масштаб в [MIN,MAX], мусор — 1', () => {
  assert.equal(UX.clampScale(1), 1);
  assert.equal(UX.clampScale(0.1), UX.MIN_SCALE);
  assert.equal(UX.clampScale(99), UX.MAX_SCALE);
  assert.equal(UX.clampScale('x'), 1);
  assert.equal(UX.clampScale(Number.NaN), 1);
});

test('widget-ux230: effectiveSizes при масштабе 1 — базовые размеры окна', () => {
  const s = UX.effectiveSizes(1);
  assert.equal(s.scale, 1);
  assert.deepEqual(s.windowDip, { w: UX.WINDOW_W, h: UX.WINDOW_H });
  assert.ok(s.buttonDip >= UX.MIN_BUTTON_DIP);
  assert.equal(UX.readableAt(1), true);
});

test('widget-ux230: clampPosToWorkArea не выпускает окно за рабочую область', () => {
  const pos = UX.clampPosToWorkArea(
    { x: -100, y: 99999 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    { w: 480, h: 256 },
  );
  assert.equal(pos.x, 0);
  assert.ok(pos.y >= 0 && pos.y + 256 <= 1080, 'окно целиком внутри рабочей области');
});

test('widget-session-sync230: rowsTotals суммирует известные строки', () => {
  const t = SYNC.rowsTotals([
    { battles: 2, wins: 1, damage: 3000 },
    { battles: 1, wins: 0, damage: 1000 },
  ]);
  // П29RH29-RH03: потери/ничьи и их известность + missingBattles в итоге;
  // без полей losses/draws известность честно false, не выдуманный ноль-факт.
  assert.deepEqual(t, {
    battles: 3,
    wins: 1,
    losses: 0,
    draws: 0,
    lossesKnown: false,
    drawsKnown: false,
    damage: 4000,
    contradiction: false,
    rows: 2,
    missingBattles: 0,
  });
});

test('widget-session-sync230: мусор не становится цифрами-фактами', () => {
  assert.deepEqual(SYNC.rowsTotals(null), {
    battles: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    lossesKnown: true,
    drawsKnown: true,
    damage: 0,
    contradiction: false,
    rows: 0,
    missingBattles: 0,
  });
  const t = SYNC.rowsTotals([{ battles: -1, wins: 5, damage: 'x' }]);
  assert.equal(t.battles, 0);
  assert.equal(t.damage, 0);
  const plan = SYNC.pushPlan({});
  assert.equal(plan.immediate, false);
  assert.ok(plan.pollBackupMs > 0);
});

test('freshness230: интервал зажимается в [1с, 5мин], ручной режим — 0', () => {
  assert.equal(FRESH.effectiveIntervalMs(500), 1000);
  assert.equal(FRESH.effectiveIntervalMs(5000), 5000);
  assert.equal(FRESH.effectiveIntervalMs(999999), 300000);
  assert.equal(FRESH.effectiveIntervalMs(0), 0);
  assert.equal(FRESH.effectiveIntervalMs('x'), 0);
  assert.equal(FRESH.intervalLabelRu(5000), 'каждые 5 с');
});

test('freshness230: порог устаревания и backoff ограничены сверху', () => {
  assert.equal(FRESH.staleThresholdMs(5000), 90000);
  assert.ok(FRESH.staleThresholdMs(300000) <= 600000);
  assert.equal(FRESH.recoveryDelayMs(99), 60000);
  assert.ok(FRESH.recoveryDelayMs(0) > 0);
});
