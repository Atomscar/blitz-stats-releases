// 2.2.9: попап после боя (renderer/toast.html) — canvas-вращение,
// конфетти, дым, count-up и CSS-анимации уважают prefers-reduced-motion,
// включая смену настройки при живом окне попапа.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const toast = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'toast.html'), 'utf8');

test('попап: CSS-анимации выключены при reduced-motion', () => {
  const media = toast.slice(toast.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(media.includes('#toast, #toast.win, #toast.loss { animation: none; }'));
  assert.ok(media.includes('.smoke, .mastery .rays { display: none; }'));
  assert.ok(media.includes('.goalbar i { transition: none; }'));
});

test('попап: canvas вращается только без reduced-motion, статический кадр есть всегда', () => {
  assert.ok(toast.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
  const draw = toast.slice(toast.indexOf('function drawModel'));
  assert.ok(draw.indexOf('draw();') < draw.indexOf('if (!reduced)'));
  assert.ok(draw.includes('rotTimer = setInterval'));
});

test('попап: конфетти, дым и count-up gated reduced', () => {
  assert.ok(toast.includes('if (reduced) return;')); // maybeConfetti
  assert.ok(toast.includes('disableForReducedMotion: true'));
  assert.ok(toast.includes("isLoss && !reduced ? '<span class=\"smoke\""));
  assert.ok(toast.includes('if (!el || to == null || reduced) return;')); // countUp
});

test('попап: смена настройки при живом окне останавливает вращение, закрытие без задержки', () => {
  assert.ok(toast.includes("reducedMq.addEventListener('change'"));
  assert.ok(toast.includes('if (reduced) stopRot();'));
  assert.ok(toast.includes('reduced ? 0 : 350'));
});
