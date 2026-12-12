/* Blitz Stats — 3D-эффекты: pointer-логика (3D-features, 10.12.2026).
   Vanilla JS, без зависимостей, без setInterval, один пассивный
   pointermove на document + один rAF. Без мыши/при reduced-motion —
   скрипт ничего не делает (enabled === false).
   Экспорт: window.Blitz3D { enabled, init, destroy }. */
(() => {
  var MAX_TILT = 7; /* градусов, карточки статистики */
  var MAX_PX = 4,
    MAX_PY = 3; /* px, параллакс иконки танка */

  var fineMq = null;
  var reducedMq = null;
  try {
    fineMq = window.matchMedia('(hover: hover) and (pointer: fine)');
    reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch (_e) {
    /* matchMedia недоступен — эффекты выключены */
  }
  // 2.2.9: reduced-motion — живьём, не снимок при загрузке: включили
  // после старта (ОС/эмуляция дыма) — tilt сразу гаснет и сбрасывается,
  // элементы перестают двигаться под курсором.
  // ПАW7-230: pointer:fine тоже живьём — мышь/дock после старта включают эффекты.
  function isEnabled() {
    return !!(fineMq && fineMq.matches) && !(reducedMq && reducedMq.matches);
  }
  function clamp05(v) {
    return Math.max(-0.5, Math.min(0.5, v));
  }

  var lastTilt = null,
    lastRow = null,
    rafId = 0,
    pendingEvent = null;

  function resetTilt(el) {
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    // ПАW7-230: glow тоже в центр, не остаётся в старом месте.
    el.style.setProperty('--gx', '50%');
    el.style.setProperty('--gy', '50%');
  }
  function resetRow(el) {
    if (!el) return;
    el.style.setProperty('--px', '0px');
    el.style.setProperty('--py', '0px');
  }

  function applyEvent(e) {
    var t = e.target && e.target.closest ? e.target.closest('.tilt-3d') : null;
    if (t !== lastTilt) {
      resetTilt(lastTilt);
      lastTilt = t;
    }
    if (t) {
      var r = t.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        // ПАW7-230: кламп к rect и NaN-защита — tilt не больше MAX_TILT.
        var nx = clamp05((e.clientX - r.left) / r.width - 0.5); /* -0.5 .. 0.5 */
        var ny = clamp05((e.clientY - r.top) / r.height - 0.5);
        t.style.setProperty('--ry', (nx * 2 * MAX_TILT).toFixed(2) + 'deg');
        t.style.setProperty('--rx', (-ny * 2 * MAX_TILT).toFixed(2) + 'deg');
        t.style.setProperty('--gx', ((nx + 0.5) * 100).toFixed(1) + '%');
        t.style.setProperty('--gy', ((ny + 0.5) * 100).toFixed(1) + '%');
      }
    }
    var row = e.target && e.target.closest ? e.target.closest('.tank') : null;
    if (row !== lastRow) {
      resetRow(lastRow);
      lastRow = row;
    }
    if (row) {
      var rr = row.getBoundingClientRect();
      if (rr.width > 0 && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        var px = clamp05((e.clientX - rr.left) / rr.width - 0.5) * 2 * MAX_PX;
        var py = 0;
        if (rr.height > 0) py = clamp05((e.clientY - rr.top) / rr.height - 0.5) * 2 * MAX_PY;
        row.style.setProperty('--px', px.toFixed(1) + 'px');
        row.style.setProperty('--py', py.toFixed(1) + 'px');
      }
    }
  }

  function onMove(e) {
    if (!isEnabled()) return;
    pendingEvent = e;
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (pendingEvent) applyEvent(pendingEvent);
      pendingEvent = null;
    });
  }
  function onLeave() {
    // ПАW7-230: pending rAF отменяется — старый pointermove не
    // воскрешает tilt после ухода курсора / включения reduced-motion.
    pendingEvent = null;
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = 0;
    resetTilt(lastTilt);
    lastTilt = null;
    resetRow(lastRow);
    lastRow = null;
  }

  function onReducedChange() {
    if (!isEnabled()) onLeave();
  }

  function init() {
    if (init.done) return;
    init.done = true;
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave, { passive: true });
    document.addEventListener('blur', onLeave);
    if (reducedMq && reducedMq.addEventListener) {
      reducedMq.addEventListener('change', onReducedChange);
    }
    if (fineMq && fineMq.addEventListener) {
      fineMq.addEventListener('change', onReducedChange);
    }
  }
  init.done = false;

  // ПРЕНД-H230: teardown — все слушатели снимаются, rAF отменяется,
  // наклоны сбрасываются; init после destroy работает снова.
  function destroy() {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('blur', onLeave);
    document.removeEventListener('DOMContentLoaded', init);
    if (reducedMq && reducedMq.removeEventListener) {
      reducedMq.removeEventListener('change', onReducedChange);
    }
    if (fineMq && fineMq.removeEventListener) {
      fineMq.removeEventListener('change', onReducedChange);
    }
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = 0;
    pendingEvent = null;
    onLeave();
    init.done = false;
  }

  window.Blitz3D = {
    get enabled() {
      return isEnabled();
    },
    init: init,
    destroy: destroy,
    teardown: destroy,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
