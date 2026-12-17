/* Blitz Stats — 3D-эффекты: pointer-логика (3D-features, 10.12.2026).
   Vanilla JS, без зависимостей, без setInterval, один пассивный
   pointermove на document + один rAF. Без мыши/при reduced-motion —
   скрипт ничего не делает (enabled === false).
   Экспорт: window.Blitz3D { enabled, init, destroy }. */
(() => {
  // GZ12-230: повторная загрузка скрипта не плодит второй набор
  // слушателей, который destroy первой копии не снимет.
  if (window.Blitz3D && window.Blitz3D.__blitz3dSingleton) return;
  var MAX_TILT = 7; /* градусов, карточки статистики */
  var MAX_PX = 4,
    MAX_PY = 3; /* px, параллакс иконки танка */

  var fineMq = null;
  var reducedMq = null;
  try {
    fineMq = window.matchMedia('(hover: hover) and (pointer: fine)');
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  try {
    reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch (_e) {
    // ПEZ1-230: ошибка reduced-motion — fail-closed, не fail-open.
    reducedMq = { matches: true, addEventListener: null, removeEventListener: null };
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // 2.2.9: reduced-motion — живьём, не снимок при загрузке: включили
  // после старта (ОС/эмуляция дыма) — tilt сразу гаснет и сбрасывается,
  // элементы перестают двигаться под курсором.
  // ПАW7-230: pointer:fine тоже живьём — мышь/дock после старта включают эффекты.
  function isEnabled() {
    // GZ13-230: бросающий getter matches — эффекты выключены, не краш.
    try {
      return !!(fineMq && fineMq.matches) && !(reducedMq && reducedMq.matches);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return false;
    }
  }
  function clamp05(v) {
    return Math.max(-0.5, Math.min(0.5, v));
  }

  var lastTilt = null,
    lastRow = null,
    rafId = 0,
    pendingEvent = null;

  function setVar(el, name, value) {
    // ПEZ1-230: элемент без style / бросающий setProperty не роняет rAF.
    try {
      if (el && el.style && typeof el.style.setProperty === 'function')
        el.style.setProperty(name, value);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  function resetTilt(el) {
    if (!el) return;
    setVar(el, '--rx', '0deg');
    setVar(el, '--ry', '0deg');
    setVar(el, '--gx', '50%');
    setVar(el, '--gy', '50%');
  }
  function resetRow(el) {
    if (!el) return;
    setVar(el, '--px', '0px');
    setVar(el, '--py', '0px');
  }

  function applyEvent(e) {
    try {
      var t = e.target && e.target.closest ? e.target.closest('.tilt-3d') : null;
      if (t !== lastTilt) {
        resetTilt(lastTilt);
        lastTilt = t;
      }
      if (t) {
        var r = t.getBoundingClientRect();
        // ПCU-230: NaN/Infinity в rect — не пишем NaNdeg/NaN% в CSS vars.
        if (
          r &&
          Number.isFinite(r.width) &&
          Number.isFinite(r.height) &&
          Number.isFinite(r.left) &&
          Number.isFinite(r.top) &&
          r.width > 0 &&
          r.height > 0 &&
          Number.isFinite(e.clientX) &&
          Number.isFinite(e.clientY)
        ) {
          // ПАW7-230: кламп к rect и NaN-защита — tilt не больше MAX_TILT.
          var nx = clamp05((e.clientX - r.left) / r.width - 0.5); /* -0.5 .. 0.5 */
          var ny = clamp05((e.clientY - r.top) / r.height - 0.5);
          setVar(t, '--ry', (nx * 2 * MAX_TILT).toFixed(2) + 'deg');
          setVar(t, '--rx', (-ny * 2 * MAX_TILT).toFixed(2) + 'deg');
          setVar(t, '--gx', ((nx + 0.5) * 100).toFixed(1) + '%');
          setVar(t, '--gy', ((ny + 0.5) * 100).toFixed(1) + '%');
        }
      }
      // П26DV-TG01: строки .tank[data-tilt] ведёт встроенный bindTankTilt
      // (tilt+блик+параллакс в одном rAF и одном rect), модуль их не трогает.
      var row = e.target && e.target.closest ? e.target.closest('.tank:not([data-tilt])') : null;
      if (row !== lastRow) {
        resetRow(lastRow);
        lastRow = row;
      }
      if (row) {
        var rr = row.getBoundingClientRect();
        if (
          rr &&
          Number.isFinite(rr.width) &&
          Number.isFinite(rr.left) &&
          Number.isFinite(rr.top) &&
          rr.width > 0 &&
          Number.isFinite(e.clientX) &&
          Number.isFinite(e.clientY)
        ) {
          var px = clamp05((e.clientX - rr.left) / rr.width - 0.5) * 2 * MAX_PX;
          var py = 0;
          if (Number.isFinite(rr.height) && rr.height > 0)
            py = clamp05((e.clientY - rr.top) / rr.height - 0.5) * 2 * MAX_PY;
          setVar(row, '--px', px.toFixed(1) + 'px');
          setVar(row, '--py', py.toFixed(1) + 'px');
        }
      }
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }

  function onMove(e) {
    if (!isEnabled()) return;
    pendingEvent = e;
    if (rafId) return;
    // FW-230: без requestAnimationFrame применяем сразу, не бросаем
    // ReferenceError из обработчика pointermove.
    if (typeof requestAnimationFrame !== 'function') {
      pendingEvent = null;
      applyEvent(e);
      return;
    }
    try {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        // GZ14-230: выключили между pointermove и кадром — старый
        // event не применяется; уже применённый наклон сбрасывается.
        if (!isEnabled()) {
          pendingEvent = null;
          if (lastTilt || lastRow) onLeave();
          return;
        }
        if (pendingEvent) applyEvent(pendingEvent);
        pendingEvent = null;
      });
    } catch (_e) {
      rafId = 0;
      pendingEvent = null;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      applyEvent(e);
    }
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

  // FW-230: регистрация по одному с учётом успеха: бросок одного
  // addEventListener не оставляет init «готовым» наполовину и не
  // блокирует повторный init — он дорегистрирует только недостающее,
  // без дублей уже зарегистрированных.
  var registered = {};
  function addOnce(key, target, type, fn, opts) {
    if (registered[key]) return true;
    try {
      target.addEventListener(type, fn, opts);
      registered[key] = true;
      return true;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return false;
    }
  }
  function addOnceFn(key, register) {
    if (registered[key]) return true;
    try {
      register();
      registered[key] = true;
      return true;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return false;
    }
  }
  function init() {
    if (init.done) return;
    var ok = true;
    ok = addOnce('doc:pointermove', document, 'pointermove', onMove, { passive: true }) && ok;
    ok = addOnce('doc:pointerleave', document, 'pointerleave', onLeave, { passive: true }) && ok;
    ok = addOnce('doc:pointercancel', document, 'pointercancel', onLeave, { passive: true }) && ok;
    ok = addOnce('doc:visibilitychange', document, 'visibilitychange', onLeave) && ok;
    ok = addOnce('doc:blur', document, 'blur', onLeave) && ok;
    // ПEZ1-230: blur окна приходит в window, не в document; scroll тоже
    // сбрасывает tilt — карточка не остаётся наклонённой.
    if (typeof window.addEventListener === 'function') {
      ok = addOnceFn('win:blur', () => window.addEventListener('blur', onLeave)) && ok;
      ok =
        addOnceFn('win:scroll', () =>
          window.addEventListener('scroll', onLeave, { passive: true, capture: true }),
        ) && ok;
    }
    if (reducedMq && reducedMq.addEventListener) {
      ok =
        addOnceFn('mq:reduced', () => reducedMq.addEventListener('change', onReducedChange)) && ok;
    }
    if (fineMq && fineMq.addEventListener) {
      ok = addOnceFn('mq:fine', () => fineMq.addEventListener('change', onReducedChange)) && ok;
    }
    init.done = ok;
  }
  init.done = false;

  // ПРЕНД-H230: teardown — все слушатели снимаются, rAF отменяется,
  // наклоны сбрасываются; init после destroy работает снова.
  function destroy() {
    // GZ11-230: бросок одного removeEventListener не блокирует
    // остальные снятия, отмену rAF и повторный init.
    var removals = [
      () => document.removeEventListener('pointermove', onMove),
      () => document.removeEventListener('pointerleave', onLeave),
      () => document.removeEventListener('pointercancel', onLeave),
      () => document.removeEventListener('visibilitychange', onLeave),
      () => document.removeEventListener('blur', onLeave),
      () => document.removeEventListener('DOMContentLoaded', init),
    ];
    if (typeof window.removeEventListener === 'function') {
      removals.push(() => window.removeEventListener('blur', onLeave));
      removals.push(() => window.removeEventListener('scroll', onLeave, { capture: true }));
    }
    if (reducedMq && reducedMq.removeEventListener)
      removals.push(() => reducedMq.removeEventListener('change', onReducedChange));
    if (fineMq && fineMq.removeEventListener)
      removals.push(() => fineMq.removeEventListener('change', onReducedChange));
    removals.forEach((fn) => {
      try {
        fn();
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    });
    if (rafId && typeof cancelAnimationFrame === 'function') {
      try {
        cancelAnimationFrame(rafId);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    rafId = 0;
    pendingEvent = null;
    onLeave();
    registered = {};
    init.done = false;
    // DH-K10: destroy до готовности документа не убивает авто-init —
    // слушатель DOMContentLoaded регистрируется заново.
    if (document.readyState === 'loading') {
      try {
        document.addEventListener('DOMContentLoaded', init);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }

  window.Blitz3D = {
    __blitz3dSingleton: true,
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
