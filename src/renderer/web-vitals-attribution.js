// Blitz Stats — web-vitals attribution (ПBU-230), своя реализация на
// PerformanceObserver: внешних библиотек и сети нет (CSP connect-src 'none').
// Интерфейс как у web-vitals attribution-сборки: onLCP/onINP/onCLS/onFCP/
// onTTFB(cb), cb получает {name, value, rating, attribution}. Значения
// обновляются по мере поступления записей; коллектор perf230 хранит
// последнее. Нет PerformanceObserver — честно пустой объект без метрик.
((root) => {
  'use strict';
  var api = {};
  root.webVitalsAttribution = api;
  if (typeof PerformanceObserver !== 'function') return;

  function rating(name, value) {
    var t = {
      LCP: [2500, 4000],
      INP: [200, 500],
      CLS: [0.1, 0.25],
      FCP: [1800, 3000],
      TTFB: [800, 1800],
    }[name];
    if (!t || !Number.isFinite(Number(value))) return null;
    return value <= t[0] ? 'good' : value <= t[1] ? 'needs-improvement' : 'poor';
  }
  function emit(cb, name, value, attribution) {
    if (!Number.isFinite(Number(value)) || value < 0) return;
    try {
      cb({ name: name, value: value, rating: rating(name, value), attribution: attribution || {} });
    } catch (_e) {
      /* подписчик упал — измерение не роняет окно */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  function observe(type, cb, opts) {
    var po = null;
    try {
      po = new PerformanceObserver((list) => {
        try {
          cb(list.getEntries() || []);
        } catch (_e) {
          /* битая запись пропущена */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
      });
    } catch (_e) {
      return null; // тип не поддерживается этим Chromium — честно нет метрики
    }
    try {
      po.observe(Object.assign({ type: type, buffered: true }, opts || {}));
    } catch (_e) {
      // GZ21-230: observer создан, но observe бросил — возвращаем его,
      // чтобы disconnect() реально отключал, а не терял объект.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    return po;
  }
  function elName(el) {
    try {
      if (!el?.tagName) return '';
      // YC09 (паритет GN21): id/class с секретными именами или длинными
      // токенами не едут в диагностику.
      var sensitive = function (v) {
        return (
          /(token|secret|api[-_]?key|password|passwd|auth|session|cookie|bearer|jwt|credential)/i.test(
            v,
          ) || /[A-Za-z0-9_-]{24,}/.test(v)
        );
      };
      var s = String(el.tagName).toLowerCase();
      if (el.id && !sensitive(String(el.id))) s += '#' + el.id;
      if (typeof el.className === 'string' && el.className.trim()) {
        var classes = el.className
          .trim()
          .split(/\s+/)
          .filter(function (c) {
            return !sensitive(c);
          })
          .slice(0, 3);
        if (classes.length) s += '.' + classes.join('.');
      }
      return s.slice(0, 120);
    } catch (_e) {
      return '';
    }
  }

  // FK15-230: одна активная подписка на метрику (потребитель один —
  // коллектор perf230): повторный on* заменяет прежнюю, а не плодит
  // второй observer; handle.disconnect() отключает подписку, и даже
  // уже доставленная запись после отключения колбэк не зовёт.
  var subscriptions = {};
  api.measured = {}; // YC18: observer создан — метрика измеряется
  function subscribe(name, cb, start) {
    var prev = subscriptions[name];
    if (prev && prev.cb === cb) return prev.handle;
    if (prev) prev.disconnectObserver();
    var entry = { cb: cb, po: null, handle: null, disconnectObserver: null };
    entry.disconnectObserver = function () {
      entry.dead = true;
      if (entry.po && typeof entry.po.disconnect === 'function') {
        try {
          entry.po.disconnect();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    };
    subscriptions[name] = entry;
    // GZ17-230: handle создаётся ДО start — синхронная доставка и
    // реентерабельная подписка тем же cb получают handle, не null.
    entry.handle = {
      disconnect: function () {
        if (subscriptions[name] === entry) delete subscriptions[name];
        entry.disconnectObserver();
      },
    };
    entry.po = start(function (metric) {
      if (subscriptions[name] === entry) cb(metric);
    });
    api.measured[name] = !!entry.po;
    // HR24-230: реентерабельная подписка другим cb во время синхронной
    // доставки: entry.po ещё не был присвоен при disconnectObserver —
    // отключаем observer сейчас, иначе он висит навсегда.
    if (entry.dead || subscriptions[name] !== entry) entry.disconnectObserver();
    return entry.handle;
  }

  // ПCU-230: URL атрибуции чистится у источника — query/hash/userinfo
  // (там ключи) не выходят из модуля вообще.
  function scrubUrl(u) {
    // GZ19-230: управляющие символы (ANSI/newline) — log injection, режутся.
    var s = String(u == null ? '' : u)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы вырезаются намеренно (log injection)
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim();
    if (!s) return '';
    // YC10 (паритет GN20): только http/https/protocol-relative/relative;
    // userinfo режется до ПОСЛЕДНЕГО @ (пароль с @ не остаётся).
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:/i.test(s)) return '';
    s = s.replace(/^((?:https?:)?\/\/)[^/\s]*@/i, '$1');
    // FK14-230: matrix-параметры (;token=...) режутся так же, как ?#.
    var cut = s.search(/[?#;]/);
    var out = cut === -1 ? s : s.slice(0, cut);
    // HR22-230: секрет в сегменте пути (/token=SECRET/...) редактируется.
    out = out
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)=)((?:[A-Za-z0-9_-]{0,64}(?:token|api[-_]?key|secret|password|passwd|auth|cookie|bearer|jwt|credential|otp|session|key)[A-Za-z0-9_-]{0,64})[^/?#&;=]*=)[^/?#&;]*/gi, // KX20-230
        '$1redacted',
      )
      .replace(/((?:bearer|basic)(?:%20|\+|\s+))[^\s/?#;]+/gi, '$1redacted');
    return out.slice(0, 200);
  }
  api.onTTFB = (cb) =>
    subscribe('TTFB', cb, (fn) =>
      observe('navigation', (entries) => {
        // GZ22-230: первый responseStart=0 не маскирует следующий валидный.
        for (var i = 0; i < entries.length; i++) {
          try {
            var e = entries[i];
            // FK16-230: responseStart=0 — нет данных, а не TTFB=0 «good».
            if (e && e.responseStart > 0 && Number.isFinite(Number(e.responseStart))) {
              emit(fn, 'TTFB', e.responseStart, { navigationType: e.type || '' });
              return;
            }
          } catch (_e) {
            // битая запись не убивает batch
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
      }),
    );
  api.onFCP = (cb) =>
    subscribe('FCP', cb, (fn) =>
      observe('paint', (entries) => {
        entries.forEach((e) => {
          // GZ18-230: бросающий getter записи не убивает весь batch.
          try {
            // ПCU-230: null-запись не убивает весь batch.
            // FK16-230: startTime=0 — нет данных, не FCP=0.
            if (e && e.name === 'first-contentful-paint' && e.startTime > 0)
              emit(fn, 'FCP', e.startTime, {});
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        });
      }),
    );
  api.onLCP = (cb) =>
    subscribe('LCP', cb, (fn) => {
      var best = 0; // YC05 (паритет GN23): LCP монотонна
      return observe('largest-contentful-paint', (entries) => {
        var list = entries.filter(Boolean);
        var e = list[list.length - 1];
        // GZ16-230: отрицательный renderTime не маскирует валидный startTime.
        var value = 0;
        if (e) {
          var times = [e.renderTime, e.loadTime, e.startTime];
          for (var ti = 0; ti < times.length; ti++) {
            if (Number.isFinite(Number(times[ti])) && times[ti] > 0) {
              value = times[ti];
              break;
            }
          }
        }
        // FK16-230: все времена 0 — нет данных, а не LCP=0 «good».
        if (e && value > best) {
          best = value;
          emit(fn, 'LCP', value, {
            element: elName(e.element),
            url: scrubUrl(e.url),
          });
        }
      });
    });
  api.onCLS = (cb) => subscribe('CLS', cb, (fn) => onCLSImpl(fn));
  function onCLSImpl(cb) {
    // YC06 (паритет GN22): пересчёт окон по сортировке — поздние
    // buffered-записи не приписываются чужому окну. YC07-класс: best
    // монотонна и не падает от вытеснения старых сдвигов.
    var shifts = [];
    var best = 0;
    var culprit = '';
    var emitted = false;
    var po = observe('layout-shift', (entries) => {
      var changed = false;
      entries.forEach((e) => {
        try {
          if (!e || e.hadRecentInput) return;
          // HR23-230: строковое десятичное value — число, не конкатенация.
          var rawVal = e.value;
          var val =
            typeof rawVal === 'number'
              ? rawVal
              : typeof rawVal === 'string' && /^\d+(\.\d+)?$/.test(rawVal.trim())
                ? Number(rawVal.trim())
                : NaN;
          // GZ15-230: сдвиг >10 невозможен; overflow глушил CLS навсегда.
          if (!Number.isFinite(val) || val < 0 || val > 10) return;
          var t = Number.isFinite(Number(e.startTime))
            ? e.startTime
            : shifts.length
              ? shifts[shifts.length - 1].t
              : 0;
          var shift = { t: t, value: val, culprit: '' };
          shifts.push(shift);
          changed = true;
          if (Array.isArray(e.sources)) {
            for (var si = 0; si < e.sources.length; si++) {
              var node = e.sources[si]?.node;
              var name = elName(node);
              if (name) {
                shift.culprit = name;
                break;
              }
            }
          }
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      });
      if (!changed) return;
      if (shifts.length > 1000) shifts.splice(0, shifts.length - 1000);
      shifts.sort(function (a, b) {
        return a.t - b.t;
      });
      var winStart = null;
      var winLast = null;
      var winSum = 0;
      var winCulprit = '';
      var winCulpritValue = -1;
      var windowBest = 0;
      var windowCulprit = '';
      shifts.forEach(function (sh) {
        if (winStart == null || sh.t - winLast > 1000 || sh.t - winStart >= 5000) {
          winStart = sh.t;
          winSum = sh.value;
          winCulprit = '';
          winCulpritValue = -1;
        } else winSum += sh.value;
        winLast = sh.t;
        if (sh.culprit && sh.value >= winCulpritValue) {
          winCulprit = sh.culprit;
          winCulpritValue = sh.value;
        }
        // GZ20-230: виновник — из окна, давшего best.
        if (winSum > windowBest) {
          windowBest = winSum;
          windowCulprit = winCulprit;
        }
      });
      if (windowBest > best) {
        best = windowBest;
        culprit = windowCulprit;
      }
      emitted = true;
      emit(cb, 'CLS', best, culprit ? { largestShiftTarget: culprit } : {});
    });
    // YC18: observer жив и сдвигов нет — честный CLS=0, не отсутствие.
    if (po && !emitted) emit(cb, 'CLS', 0, {});
    return po;
  }
  api.onINP = (cb) => subscribe('INP', cb, (fn) => onINPImpl(fn));
  function onINPImpl(cb) {
    // ПCU-230: INP — ~98-й перцентиль взаимодействий (худшее из каждых
    // 50 отбрасывается), не абсолютный worst; длительность взаимодействия
    // — максимум его событий.
    var byInteraction = new Map();
    return observe(
      'event',
      (entries) => {
        var changed = false;
        entries.forEach((e) => {
          if (!e?.interactionId || !Number.isFinite(Number(e.duration)) || e.duration < 0) return;
          var prev = byInteraction.get(e.interactionId);
          if (!prev || e.duration > prev.duration) {
            byInteraction.set(e.interactionId, e);
            changed = true;
          }
        });
        // FK18-230: карта взаимодействий ограничена — старые записи
        // вытесняются, observer не ухудшает INP в долгой сессии.
        while (byInteraction.size > 1000) {
          byInteraction.delete(byInteraction.keys().next().value);
        }
        if (!changed || !byInteraction.size) return false;
        var sorted = Array.from(byInteraction.values()).sort((a, b) => b.duration - a.duration);
        var idx = Math.min(sorted.length - 1, Math.floor(sorted.length / 50));
        var pick = sorted[idx];
        emit(cb, 'INP', pick.duration, {
          interactionTarget: elName(pick.target),
          interactionType: pick.name || '',
        });
        return true;
      },
      { durationThreshold: 40 },
    );
  }
})(typeof window !== 'undefined' ? window : globalThis);
