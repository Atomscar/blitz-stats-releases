// 2.2.9: попап после боя (renderer/toast.html) — конфетти, дым,
// count-up и CSS-анимации уважают prefers-reduced-motion, включая
// смену настройки при живом окне попапа. 2.3.0: canvas-вращения
// схематичной 3D-модели больше нет — в попапе картинка танка как в
// виджете сессии (tank-image230.js), вращать нечего.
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

test('попап: картинки танка вместо canvas-модели, вращения нет', () => {
  assert.ok(toast.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
  assert.ok(toast.includes('TankImage230.popupTankVisual'));
  assert.ok(!toast.includes('tankCanvas'));
  assert.ok(!toast.includes('rotTimer'));
  assert.ok(!toast.includes('tank3d-model'));
});

test('попап: конфетти, дым и count-up gated reduced', () => {
  assert.ok(toast.includes('if (reduced) return;')); // maybeConfetti
  assert.ok(toast.includes('disableForReducedMotion: true'));
  assert.ok(toast.includes('isLoss && !reduced ? \'<span class="smoke"'));
  assert.ok(toast.includes('if (!el || to == null || reduced) return;')); // countUp
});

test('попап: смена настройки при живом окне обновляет reduced, закрытие без задержки', () => {
  assert.ok(toast.includes("reducedMq.addEventListener('change'"));
  assert.ok(toast.includes('reduced = !!e.matches;'));
  assert.ok(toast.includes('reduced ? 0 : 350'));
});

test('главное окно: reduced-motion живьём, шапка не двигает #btnSettings', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const fx = fs.readFileSync(path.join(__dirname, '..', 'renderer', '3d-effects.js'), 'utf8');
  // Не снимок при загрузке: функция читает mq.matches при каждом вызове.
  assert.ok(
    index.includes('function w2ReducedMotion(){ return !!(w2ReducedMq && w2ReducedMq.matches); }'),
  );
  assert.ok(!index.includes('const w2ReducedMotion ='));
  assert.ok(fx.includes("reducedMq.addEventListener('change'"));
  assert.ok(fx.includes('if (!isEnabled()) return;'));
  // Огонь «Наверх» проверяет mq в каждом кадре, не только при инициализации.
  // 2.3.4: код огня вынесен в renderer/to-top-fire232.js, статика за кодом.
  const fire = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'to-top-fire232.js'), 'utf8');
  assert.ok(fire.includes('if (fireMq.matches) {'));
  // Стабильная шапка: кнопки не сжимаются, отсчёт фиксированной ширины.
  assert.ok(index.includes('header .btn{flex:none}'));
  assert.ok(index.includes('#cd{display:inline-block;min-width:52px'));
  // Глобальное CSS-правило reduced-motion на месте.
  assert.ok(
    index.includes(
      '@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important',
    ),
  );
});

test('все кнопки: reduced-motion глобально гасит transform интерактива во всех окнах', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  // Hover-подъём primary и :active scale не двигают кнопку при RM.
  assert.ok(
    index.includes(
      'button,.btn,[role="button"],a,input,select,textarea,summary,.theme-tile,.accent-dot{transform:none!important}',
    ),
  );
  assert.ok(index.includes('button,.btn{font-variant-numeric:tabular-nums}'));
  // Tilt карточек танков: живой гейт, не снимок при загрузке.
  assert.ok(index.includes("tiltMq.addEventListener('change', reset)"));
  assert.ok(index.includes('if (tiltMq.matches || !fineMq.matches) { reset(); return; }')); // Ф31
  for (const f of ['toast.html']) {
    // splash.html удалён (мёртвое окно)
    const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf8');
    assert.ok(html.includes('button, [role="button"], a { transform: none !important; }'), f);
    assert.ok(html.includes('animation: none !important; transition: none !important;'), f);
  }
});
