// sessionstate-settings-230.test.cjs — ПСЕС230 (2.3.0): остатки
// session-state + settings-validate. Полный proof —
// test-sessionstate-settings-residual-230.js (29 PASS / 0 FAIL);
// здесь ключевые регрессии в gates, известными значениями.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../session-state.js');
const V = require('../settings-validate.js');

const NOW = 1765570000000;

test('ПСЕС230: строгий num — null/\'\'/true не epoch и не 1.0', () => {
  const p = S.screenshotRotationPlan([{ name: 'x.png', at: null, sizeBytes: 10 }], NOW);
  assert.equal(p.remove.length, 0);
  assert.equal(p.keep[0].reason, 'unknown-age');
  assert.equal(
    S.screenshotRotationPlan([{ name: 'x.png', at: '', sizeBytes: 10 }], NOW).remove.length,
    0,
  );
  const a = S.stepSession(S.createSessionState(NOW), {
    screen: 'hangar',
    confidence: 0.95,
    at: null,
  });
  assert.equal(a.lastAt, null);
  assert.notEqual(a.since, 0);
  const b = S.stepSession(
    Object.assign(S.createSessionState(NOW), { state: 'hangar', lastAt: NOW }),
    { screen: 'loading', confidence: true, at: NOW + 1 },
  );
  assert.equal(b.state, 'hangar');
  assert.equal(
    S.screenshotRotationPlan([{ name: 'a.png', at: NOW, sizeBytes: 1 }], NOW, { maxCount: '' })
      .remove.length,
    0,
  );
});

test('ПСЕС230: нелегальный прыжок и битый candidateCount', () => {
  const jump = S.stepSession(
    Object.assign(S.createSessionState(NOW), { state: 'hangar', lastAt: NOW }),
    { screen: 'dead', confidence: 0.95, at: NOW + 1 },
  );
  assert.equal(jump.state, 'hangar');
  const str = S.stepSession(
    Object.assign(S.createSessionState(NOW), {
      state: 'hangar',
      lastAt: NOW,
      candidate: 'loading',
      candidateCount: '1',
    }),
    { screen: 'loading', confidence: 0.6, at: NOW + 1 },
  );
  assert.equal(str.state, 'hangar');
  let a = Object.assign(S.createSessionState(NOW), { state: 'hangar', lastAt: NOW + 10 });
  a = S.stepSession(a, { screen: 'loading', confidence: 0.6, at: NOW + 5 });
  a = S.stepSession(a, { screen: 'hangar', confidence: 0.9, at: NOW + 11 });
  assert.ok(!a.ignored);
});

test('ПСЕС230: редакция не отдаёт незакрытый кадр', () => {
  const single = S.redactionPlan({ width: 100, height: 100 }, { x: 0, y: 0, w: 0.5, h: 0.5 });
  assert.equal(single.ok, false);
  const data = new Uint8ClampedArray(4 * 4 * 4).fill(200);
  assert.equal(S.applyBlackRectsToRgba(data, 4, 4, { x: 0, y: 0, w: 4, h: 4 }), null);
  const neg = S.applyBlackRectsToRgba(new Uint8ClampedArray(8 * 4).fill(200), 8, 1, [
    { x: -2, y: 0, w: 4, h: 1 },
  ]);
  assert.equal(neg[0], 0);
  assert.equal(neg[2 * 4], 200);
  const frac = S.applyBlackRectsToRgba(new Uint8ClampedArray(8 * 4).fill(200), 8, 1, [
    { x: 0.9, y: 0, w: 1.1, h: 1 },
  ]);
  assert.equal(frac[2 * 4], 0);
  const dup = S.redactionPlan({ width: 100, height: 100 }, [
    { x: 0, y: 0, w: 1, h: 1 },
    { x: 0, y: 0, w: 1, h: 1 },
  ]);
  assert.ok(dup.coverageRatio <= 1);
  const preview = S.redactionPlan({ width: 1920, height: 1080 }, [{ x: 0, y: 0, w: 0.5, h: 0.5 }], {
    previewWidth: 1e9,
  });
  assert.ok(preview.preview.width <= 4096);
});

test('ПСЕС230: ротация — будущее, дубли, pinned в итогах', () => {
  const future = S.screenshotRotationPlan(
    [
      { name: 'future.png', at: NOW + 365 * 864e5, sizeBytes: 10 },
      { name: 'fresh.png', at: NOW - 1000, sizeBytes: 10 },
    ],
    NOW,
    { maxCount: 1 },
  );
  assert.ok(future.keep.some((k) => k.file.name === 'fresh.png'));
  const f = { name: 'a.png', at: NOW - 1000, sizeBytes: 10 };
  const dup = S.screenshotRotationPlan([f, f], NOW, { maxCount: 1 });
  assert.ok(!(dup.keep.some((k) => k.file === f) && dup.remove.some((r) => r.file === f)));
  const pinned = S.screenshotRotationPlan(
    [{ name: 'p.png', at: NOW, sizeBytes: 50, pinned: true }],
    NOW,
  );
  assert.equal(pinned.keptCount, 1);
  assert.equal(pinned.keptBytes, 50);
});

test('ПСЕС230: ник и короткий текст без подделок отображения', () => {
  assert.equal(V.validateNickname('Play\u202Eer'), null);
  assert.equal(V.validateNickname('Play\u200Ber'), null);
  assert.equal(V.validateNickname('Player_1'), 'Player_1');
  const v = V.validateShortText('model\nINJECTED\rline', 128);
  assert.ok(v === null || !/[\n\r]/.test(v));
  const cut = V.validateShortText('a'.repeat(127) + '\u{1F600}', 128);
  assert.ok(!/[\uD800-\uDBFF]$/.test(cut));
});
