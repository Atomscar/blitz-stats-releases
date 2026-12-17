// perf230-core.js — 2.3.0, распил renderer/perf230.js (925 строк)
// ради ratchet ≤600: хелперы (num/round1/скраб URL), п.150
// scheduler/yield/postTask/срезы/pointerdown и нормализация
// п.152 (percentile/LoAF/web-vitals) вынесены дословно, без
// изменения поведения. UMD как родитель: в браузере грузится
// ПЕРЕД perf230.js (root.Perf230Core, без defer — как родитель),
// в Node родитель требует его сам и реэкспортирует прежний API
// Perf230 (===); num/round1/VITAL_* — внутренние для пары
// модулей, в публичный API не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Perf230Core = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    // GU13/GU15-230: только число или десятичная строка; '0x64', [100]
    // и [] — не числа (Number([])=0 выдумывал процентиль).
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function round1(v) {
    if (v == null || !Number.isFinite(v)) return null;
    // FW-230: v*10 переполняется в Infinity на астрономических входах.
    if (Math.abs(v) >= 1e15) return v;
    const decSS = Math.abs(v).toFixed(10),
      dotSS = decSS.indexOf('.');
    let tSS = Number(decSS.slice(0, dotSS)) * 10 + Number(decSS[dotSS + 1]);
    if (decSS[dotSS + 2] >= '5') tSS += 1;
    return tSS === 0 ? 0 : (v < 0 ? -tSS : tSS) / 10; // П29SS29-SS03 половина от нуля
  }
  // FW-230: секрет в сегменте пути ('/token=SECRET/app.js') режется так
  // же, как в query: ключ остаётся, значение — redacted.
  function redactSecretPairs(s) {
    return (
      s
        .replace(
          /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)=)((?:[A-Za-z0-9_-]{0,64}(?:token|api[-_]?key|secret|password|passwd|auth|cookie|bearer|jwt|credential|otp|session|key)[A-Za-z0-9_-]{0,64})[^/?#&;=]*=)[^/?#&;]*/gi, // KX20-230
          '$1redacted',
        )
        // GU14-230: Bearer/Basic-токен сегментом пути тоже секрет.
        .replace(/((?:bearer|basic)(?:%20|\+|\s+))[^\s/?#;]+/gi, '$1redacted')
    );
  }
  // URL в диагностику — без query/hash: там могут быть токены и ключи.
  function scrubUrl(u) {
    // ПEZ2-230: tab/newline внутри схемы ('da<TAB>ta:') браузеры
    // вырезают — вырезаем и мы до проверки схемы.
    const s = String(u == null ? '' : u)
      .replace(/[\t\r\n]/g, '')
      .trim()
      // GU14-230: 'https ://user:pass@host' — та же схема с пробелами.
      .replace(/^([a-z][a-z0-9+.-]*)\s*:\s*\/\s*\//i, '$1://');
    if (!s) return '';
    // YC10 (паритет GN20): чужие схемы целиком не едут в диагностику.
    if (
      /^[a-z][a-z0-9+.-]*:/i.test(s) &&
      !/^https?:/i.test(s) &&
      !/^file:/i.test(s) &&
      !/^[a-z]:[\\/]/i.test(s)
    )
      return '';
    // ПBU-230/ПEZ2-230: file: в любом виде (file:\\C:\Users\...) и голый
    // Windows/UNC-путь — только имя файла, путь несёт имя пользователя ОС.
    if (/^file:/i.test(s) || /^[a-z]:[\\/]/i.test(s) || /^\\\\/.test(s)) {
      const bn = s.split(/[?#;]/)[0].split(/[\\/]/).filter(Boolean).pop() || '';
      return bn ? 'file:///' + redactSecretPairs(bn).slice(0, 80) : '';
    }
    // YC10: userinfo режется до ПОСЛЕДНЕГО @ — пароль с @ не остаётся.
    const noCreds = s.replace(/^((?:https?:)?\/\/)[^/\s]*@/i, '$1');
    // ПEZ2-230: ';token=' — матричный параметр, режется как query.
    const cut = noCreds.search(/[?#;]/);
    return redactSecretPairs(cut === -1 ? noCreds : noCreds.slice(0, cut)).slice(0, 160);
  }
  function baseName(u) {
    const s = scrubUrl(u);
    const i = s.lastIndexOf('/');
    return i === -1 ? s : s.slice(i + 1);
  }
  // ---------- п.150: scheduler.yield / postTask / срезы рендера ----------
  const PRIORITIES = ['user-blocking', 'user-visible', 'background'];
  function normPriority(p) {
    return PRIORITIES.includes(p) ? p : 'user-visible';
  }
  function envOf(env) {
    // HR19-230: бросающие gettery env — fallback на глобальные, не throw.
    const e = env || {};
    let sched = null;
    let st = null;
    let ct = null;
    try {
      sched =
        e.scheduler !== undefined
          ? e.scheduler
          : typeof scheduler !== 'undefined'
            ? scheduler
            : null;
    } catch (_err) {
      sched = typeof scheduler !== 'undefined' ? scheduler : null;
    }
    try {
      st = e.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
    } catch (_err) {
      st = typeof setTimeout === 'function' ? setTimeout : null;
    }
    try {
      ct = e.clearTimeout || (typeof clearTimeout === 'function' ? clearTimeout : null);
    } catch (_err) {
      ct = typeof clearTimeout === 'function' ? clearTimeout : null;
    }
    return { scheduler: sched, setTimeout: st, clearTimeout: ct };
  }
  // Отдать главный поток: scheduler.yield() (продолжение сохраняет
  // приоритет задачи) -> postTask -> setTimeout(0). Никогда не бросает
  // синхронно: сбой нативного API — честный fallback, а не краш рендера.
  function yieldToMain(env, priority) {
    const e = envOf(env);
    const sched = e.scheduler;
    // ПАW1-230: fallback и при асинхронном отказе scheduler.yield/
    // postTask, не только при синхронном броске — «никогда не бросает».
    const fallback = () =>
      e.setTimeout
        ? new Promise((resolve) => {
            // ПEZ2-230: бросающий setTimeout не отменяет контракт
            // «никогда не бросает/не отклоняет».
            try {
              e.setTimeout(resolve, 0);
            } catch (_err) {
              resolve();
            }
          })
        : Promise.resolve();
    // DH0944D16-ZAB06: зависший планировщик (не резолвится и не
    // реджектится) не вешает вызывающего: гонка с таймером 50 мс,
    // fallback — тот же setTimeout-путь.
    const raceScheduler = (promise) => {
      const base = Promise.resolve(promise).catch(fallback);
      if (!e.setTimeout) return base;
      let timer = null;
      const timed = new Promise((resolve) => {
        try {
          timer = e.setTimeout(resolve, 50);
        } catch (_err) {
          resolve();
        }
      });
      return Promise.race([base, timed]).finally(() => {
        if (timer != null && e.clearTimeout) {
          try {
            e.clearTimeout(timer);
          } catch (_err) {
            if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_err); /* таймер уже сработал */
          }
        }
      });
    };
    try {
      if (sched && typeof sched.yield === 'function') {
        return raceScheduler(sched.yield({ priority: normPriority(priority) }));
      }
      if (sched && typeof sched.postTask === 'function') {
        return raceScheduler(sched.postTask(() => undefined, { priority: normPriority(priority) }));
      }
    } catch (_err) {
      return fallback();
    }
    return fallback();
  }
  const MAX_TIMEOUT_MS = 2147483647; // 2^31-1: больше setTimeout переполняется в 1 мс
  function postTask(fn, opts) {
    // LF17: бросающий getter opts — rejected promise, не синхронный throw.
    try {
      return postTaskInner(fn, opts);
    } catch (err) {
      return Promise.reject(err);
    }
  }
  function postTaskInner(fn, opts) {
    const o = opts || {};
    const e = envOf(o.env);
    const priority = normPriority(o.priority);
    const delay = Math.max(0, num(o.delay) || 0);
    const sched = e.scheduler;
    // FW-230: уже отменённый signal не запускает задачу ни на одном
    // пути, включая scheduler.postTask.
    if (o.signal && o.signal.aborted) {
      return Promise.reject(o.signal.reason || new Error('AbortError'));
    }
    // ПАW1-230: delay > 2^31-1 режется на чанки через setTimeout,
    // а не переполняется в немедленное выполнение.
    if (sched && typeof sched.postTask === 'function' && delay <= MAX_TIMEOUT_MS) {
      const init = { priority: priority };
      if (delay > 0) init.delay = delay;
      if (o.signal) init.signal = o.signal;
      // Планировщик, игнорирующий signal, всё равно не выполнит fn
      // после отмены.
      let ran = false;
      const guarded = () => {
        if (ran) return undefined;
        if (o.signal && o.signal.aborted) throw o.signal.reason || new Error('AbortError');
        ran = true;
        return fn();
      };
      try {
        const scheduled = Promise.resolve(sched.postTask(guarded, init));
        // DH0944D16-ZAB06: зависший scheduler.postTask не вешает задачу:
        // через delay+50 мс задача выполняется fallback-таймером один
        // раз (ran-гард), позднее срабатывание планировщика — no-op.
        if (!e.setTimeout) return scheduled;
        scheduled.catch((_e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        });
        return new Promise((resolve, reject) => {
          let settled = false;
          let timer = null;
          const done = (fn2, v) => {
            if (settled) return;
            settled = true;
            if (timer != null && e.clearTimeout) {
              try {
                e.clearTimeout(timer);
              } catch (_err) {
                if (globalThis.__blitzNoteSwallowed)
                  globalThis.__blitzNoteSwallowed(_err); /* уже сработал */
              }
            }
            if (o.signal && typeof o.signal.removeEventListener === 'function') {
              try {
                o.signal.removeEventListener('abort', onAbort);
              } catch (_err) {
                if (globalThis.__blitzNoteSwallowed)
                  globalThis.__blitzNoteSwallowed(_err); /* нет слушателя */
              }
            }
            fn2(v);
          };
          const onAbort = () =>
            done(reject, (o.signal && o.signal.reason) || new Error('AbortError'));
          if (o.signal && typeof o.signal.addEventListener === 'function') {
            o.signal.addEventListener('abort', onAbort, { once: true });
          }
          scheduled.then(
            (v) => done(resolve, v),
            (err) => {
              if (ran || (o.signal && o.signal.aborted)) done(reject, err);
              else {
                try {
                  done(resolve, guarded());
                } catch (e2) {
                  done(reject, e2);
                }
              }
            },
          );
          try {
            timer = e.setTimeout(
              () => {
                if (o.signal && o.signal.aborted) return onAbort();
                try {
                  done(resolve, guarded());
                } catch (err) {
                  done(reject, err);
                }
              },
              Math.min(delay + 50, MAX_TIMEOUT_MS),
            );
          } catch (_err) {
            scheduled.then(
              (v) => done(resolve, v),
              (err) => done(reject, err),
            );
          }
        });
      } catch (_err) {
        // синхронный бросок планировщика — честный fallback ниже
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
      }
    }
    if (!e.setTimeout) {
      return Promise.resolve().then(() => {
        if (o.signal && o.signal.aborted) throw o.signal.reason || new Error('AbortError');
        return fn();
      });
    }
    return new Promise((resolve, reject) => {
      let timer = null;
      const cleanup = () => {
        // ПEZ2-230: listener abort снимается и после успеха.
        if (o.signal && typeof o.signal.removeEventListener === 'function') {
          try {
            o.signal.removeEventListener('abort', onAbort);
          } catch (_err) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
          }
        }
      };
      const onAbort = () => {
        cleanup();
        if (timer != null && e.clearTimeout) {
          try {
            e.clearTimeout(timer);
          } catch (_err) {
            if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_err); /* DH0944D16-ZAB07 снятие тем же env */
          }
        }
        reject((o.signal && o.signal.reason) || new Error('AbortError'));
      };
      if (o.signal && typeof o.signal.addEventListener === 'function') {
        o.signal.addEventListener('abort', onAbort, { once: true });
      }
      const schedule = (remaining) => {
        timer = e.setTimeout(
          () => {
            if (o.signal && o.signal.aborted) return onAbort();
            if (remaining > MAX_TIMEOUT_MS) {
              schedule(remaining - MAX_TIMEOUT_MS);
              return;
            }
            cleanup();
            try {
              resolve(fn());
            } catch (err) {
              reject(err);
            }
          },
          Math.min(remaining, MAX_TIMEOUT_MS),
        );
      };
      schedule(delay);
    });
  }
  function shouldYield(sliceStart, budgetMs, nowMs) {
    const budget = num(budgetMs);
    if (budget == null || budget <= 0) return false;
    return nowMs - sliceStart >= budget;
  }
  // Рендер срезами: fn(item, index) по одному; как только срез съел
  // бюджет (по умолчанию 8 мс — половина кадра 60 Гц), отдаём поток.
  // Проверка — ПЕРЕД следующим элементом и только если в срезе уже
  // что-то сделано: один тяжёлый элемент не зацикливает yield'ы.
  async function runChunked(items, fn, opts) {
    const o = opts || {};
    const list = Array.isArray(items) ? items : [];
    const budgetMs = num(o.budgetMs) == null ? 8 : Math.max(1, num(o.budgetMs));
    const now = o.now || (() => Date.now());
    const yieldFn = o.yieldFn || (() => yieldToMain(o.env, o.priority));
    const slices = [];
    let inSlice = 0;
    let sliceStart = now();
    for (let i = 0; i < list.length; i++) {
      // ПАW1-230: битые часы (now()=NaN) не должны держать поток вечно —
      // тогда отдаём поток по счётчику элементов среза.
      const tNow = now();
      const clockBad = !Number.isFinite(tNow) || !Number.isFinite(sliceStart) || tNow < sliceStart; // ПBU-230: часы назад — срез по счётчику
      // ПEZ2-230: жёсткий кап среза — замороженные часы (now всегда одно
      // значение) тоже отдают поток, а не держат его на 500 элементах.
      if (
        inSlice > 0 &&
        (inSlice >= 100 || (clockBad ? inSlice >= 50 : shouldYield(sliceStart, budgetMs, tNow)))
      ) {
        slices.push(inSlice);
        inSlice = 0;
        await yieldFn();
        sliceStart = now();
      }
      await fn(list[i], i);
      inSlice++;
      // ПCU-230: бросающий onProgress не прерывает остальные элементы.
      if (o.onProgress) {
        try {
          o.onProgress(i + 1, list.length);
        } catch (_err) {
          /* прогресс-колбэк не критичен для работы */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_err);
        }
      }
    }
    if (inSlice > 0) slices.push(inSlice);
    return { processed: list.length, yields: Math.max(0, slices.length - 1), slices };
  }
  // Отклик по pointerdown, а не click: click ждёт отпускания кнопки и
  // добавляет ощутимую задержку. passive:true — не блокируем скролл.
  // Возвращает функцию отписки; без addEventListener — честный null.
  function bindPointerDown(el, handler, opts) {
    if (typeof handler !== 'function') return null;
    const o = opts || {};
    const options = { passive: true, once: !!o.once };
    try {
      // HR21-230: бросающие getter/addEventListener — честный null.
      if (!el || typeof el.addEventListener !== 'function') return null;
      el.addEventListener('pointerdown', handler, options);
    } catch (_err) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
      return null;
    }
    return () => {
      if (typeof el.removeEventListener === 'function') {
        el.removeEventListener('pointerdown', handler, options);
      }
    };
  }
  // ---------- п.152: LoAF + web-vitals attribution ----------
  // Процентиль nearest-rank: p75 из [100,200,300,400] = 300 (3-й из 4).
  // Пустой ряд — null, не 0: «не измеряли» не равно «открылось мгновенно».
  function percentile(values, p) {
    const sorted = (Array.isArray(values) ? values : [])
      .map(num)
      .filter((v) => v != null && v >= 0) // ПBU-230: длительности не бывают отрицательными
      .sort((a, b) => a - b);
    if (!sorted.length) return null;
    const pp = num(p);
    if (pp == null) return null; // ПАW2-230: p=NaN — неизвестно, не undefined
    const rank = Math.ceil((Math.min(100, Math.max(0, pp)) / 100) * sorted.length);
    return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
  }
  // Виновник кадра: скрипт с максимальной длительностью внутри LoAF.
  // Имя: sourceFunctionName -> invoker -> basename(sourceURL).
  function loafCulprit(scripts) {
    let best = null;
    for (const s of Array.isArray(scripts) ? scripts : []) {
      // GU17-230: бросающий getter/toString чужой записи — запись битая,
      // не throw из диагностики.
      try {
        if (!s || typeof s !== 'object') continue;
        const dur = num(s.duration);
        if (dur == null || dur < 0 || dur > 3600000) continue; // ПCU-230: кап длительности
        if (!best || dur > best.durationMs) {
          const sourceUrl = typeof s.sourceURL === 'string' ? s.sourceURL : '';
          best = { durationMs: round1(dur), source: scrubUrl(sourceUrl) };
          const nm =
            typeof s.sourceFunctionName === 'string' && s.sourceFunctionName
              ? s.sourceFunctionName
              : typeof s.invoker === 'string' && s.invoker
                ? s.invoker
                : baseName(sourceUrl) || 'unknown';
          best.name = nm.slice(0, 80);
          best.forcedStyleAndLayoutMs = cappedMs(s.forcedStyleAndLayoutDuration, 3600000);
        }
      } catch (_err) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
      }
    }
    return best;
  }
  // ПCU-230: физические капы полей кадра: отрицательное/астрономическое
  // — неизвестно (null), не факт в диагностике.
  function cappedMs(v, hi) {
    const n = num(v);
    return n == null || n < 0 || n > hi ? null : round1(n);
  }
  function normalizeLoaf(entry) {
    try {
      return normalizeLoafInner(entry);
    } catch (_err) {
      // HR20-230: бросающий getter записи — null, не throw.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
      return null;
    }
  }
  function normalizeLoafInner(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const duration = cappedMs(entry.duration, 3600000);
    if (duration == null) return null;
    // LF16: согласованность кадра: blocking/culprit не длиннее кадра,
    // render/style/ui не раньше startTime (иначе null — неизвестно).
    const startMs = cappedMs(entry.startTime, 604800000);
    // YC19: render/style/ui внутри кадра: не раньше start и не позже конца.
    const notBeforeStart = (v) =>
      v == null || (startMs != null && (v < startMs || v > startMs + duration)) ? null : v;
    const blocking = cappedMs(entry.blockingDuration, 3600000);
    const culprit = loafCulprit(entry.scripts);
    if (culprit && culprit.durationMs > duration) culprit.durationMs = duration;
    if (
      culprit &&
      culprit.forcedStyleAndLayoutMs != null &&
      culprit.forcedStyleAndLayoutMs > duration
    )
      culprit.forcedStyleAndLayoutMs = duration;
    return {
      durationMs: duration,
      blockingMs: blocking == null ? null : Math.min(blocking, duration),
      startMs: startMs,
      renderStartMs: notBeforeStart(cappedMs(entry.renderStart, 604800000)),
      styleAndLayoutStartMs: notBeforeStart(cappedMs(entry.styleAndLayoutStart, 604800000)),
      firstUiEventMs: notBeforeStart(cappedMs(entry.firstUIEventTimestamp, 604800000)),
      culprit: culprit,
    };
  }
  const VITAL_NAMES = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'];
  const ATTRIBUTION_KEYS = [
    'element',
    'url',
    'interactionTarget',
    'interactionType',
    'loadState',
    'navigationType',
    'timeToFirstByte',
    'resourceLoadDelay',
    'resourceLoadDuration',
    'elementRenderDelay',
    'inputDelay',
    'processingDuration',
    'presentationDelay',
  ];
  const NUMERIC_ATTRIBUTION = new Set([
    'timeToFirstByte',
    'resourceLoadDelay',
    'resourceLoadDuration',
    'elementRenderDelay',
    'inputDelay',
    'processingDuration',
    'presentationDelay',
  ]); // LF15: числовые поля — числа, строковые — строки
  const VITAL_CAPS = { LCP: 600000, INP: 60000, CLS: 10, FCP: 600000, TTFB: 600000 };
  const VITAL_THRESHOLDS = {
    LCP: [2500, 4000],
    INP: [200, 500],
    CLS: [0.1, 0.25],
    FCP: [1800, 3000],
    TTFB: [800, 1800],
  };
  function normalizeVital(metric) {
    try {
      return normalizeVitalInner(metric);
    } catch (_err) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
      return null;
    }
  }
  function normalizeVitalInner(metric) {
    if (!metric || typeof metric !== 'object') return null;
    const name = String(metric.name || '').toUpperCase();
    if (!VITAL_NAMES.includes(name)) return null;
    const value = num(metric.value);
    // ПCU-230: значение вне физического капа — не метрика (1e308 не
    // становится Infinity/null внутри объекта).
    // HR16-230: 0 для LCP/FCP/TTFB/INP — нет данных, не «good»; CLS 0 валиден.
    if (value == null || value < 0 || value > VITAL_CAPS[name]) return null;
    if (value === 0 && name !== 'CLS') return null;
    const attribution = {};
    const src =
      metric.attribution && typeof metric.attribution === 'object' ? metric.attribution : {};
    for (const k of ATTRIBUTION_KEYS) {
      if (src[k] == null) continue;
      if (k === 'url') attribution.url = scrubUrl(src.url);
      else if (NUMERIC_ATTRIBUTION.has(k)) {
        const part = cappedMs(src[k], 600000);
        attribution[k] = part == null ? null : Math.min(part, value); // YC19: часть не больше метрики
      }
      // LF15: объект в строковом поле — не '[object Object]'
      else if (typeof src[k] !== 'object' && typeof src[k] !== 'function') {
        // FW-230: селекторы element/interactionTarget несут id и
        // значения атрибутов ('#apiKey-…', 'input[value=…]') — значения
        // атрибутов и секретные сегменты в диагностику не попадают.
        attribution[k] = redactSecretPairs(
          String(src[k])
            .replace(/\[[^\]]*=[^\]]*\]/g, '[...]')
            .replace(
              // YC09: session/cookie/bearer/jwt и длинные токены — как GN21.
              /([#.])([a-z0-9_-]*(?:api[-_]?key|token|secret|password|passwd|auth|session|cookie|bearer|jwt|credential|otp|key)[a-z0-9_-]*)/gi,
              '$1redacted',
            )
            .replace(/([#.])([A-Za-z0-9_-]{24,})/g, '$1redacted'),
        ).slice(0, 120);
      }
    }
    // ПCU-230: rating пересчитывается из значения, чужой ярлык не верим.
    const th = VITAL_THRESHOLDS[name];
    const rating = value <= th[0] ? 'good' : value <= th[1] ? 'needs-improvement' : 'poor';
    const val = name === 'CLS' ? Math.round(value * 1000) / 1000 : round1(value);
    // LF14: округление в 0 не обходит HR16 (0 = нет данных, кроме CLS).
    if (val === 0 && name !== 'CLS') return null;
    return { name, value: val, rating, attribution };
  }
  // Компактная строка для diagnostics detail (buildReport режет до 1000).
  function diagnosticsDetail(summary) {
    const s = summary || {};
    const open = s.open || {};
    const loaf = s.loaf || {};
    // ПАW2-230: неизвестное — «—», не null/undefined в тексте диагностики.
    // ПCU-230: счётчики — только неотрицательные целые, имя виновника без
    // переводов строк: newline не инжектит строки в диагностику.
    const ms = (v) => (num(v) == null || num(v) < 0 ? '—' : num(v) + 'мс');
    const cnt = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
    const oneLine = (v) =>
      String(v == null ? '—' : v)
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы вырезаются намеренно
        .replace(/[\r\n\u0000-\u001f]+/g, ' ')
        .slice(0, 80);
    const openCount = cnt(open.count);
    const loafCount = cnt(loaf.count);
    const parts = [];
    // YC02: один замер — не p75; измерено время до DOMContentLoaded без
    // старта Electron/первого кадра/данных, подпись называет это честно.
    parts.push(
      openCount === 1
        ? 'открытие до DOMContentLoaded: один замер ' +
            ms(open.p75Ms) +
            ' (n=1, p75=' +
            (num(open.p75Ms) == null ? '—' : 'не считается по одному замеру') +
            '; без старта Electron и загрузки данных)'
        : openCount
          ? 'открытие до DOMContentLoaded p75=' +
            ms(open.p75Ms) +
            ' (n=' +
            openCount +
            ', max=' +
            ms(open.maxMs) +
            ')'
          : 'открытие не измерено',
    );
    const loafMeasured = loaf.measured != null ? loaf.measured : s.loafMeasured;
    if (loafCount) {
      const worst = loaf.worst || {};
      const culprit = worst.culprit
        ? ', виновник ' + oneLine(worst.culprit.name) + ' ' + ms(worst.culprit.durationMs)
        : '';
      const evicted = cnt(loaf.evicted);
      const loafLine =
        `LoAF: ${loafCount}` +
        (evicted ? ` (удержано ${cnt(loaf.retained)}, вытеснено ${evicted})` : '') +
        `, blocking ${ms(loaf.totalBlockingMs)}`;
      // YC12: кадры есть, тяжесть неизвестна — названо, не «всё хорошо».
      const severity =
        num(worst.durationMs) == null && num(loaf.totalBlockingMs) == null
          ? ', тяжесть не измерена'
          : '';
      parts.push(`${loafLine}, худший кадр ${ms(worst.durationMs)}${culprit}${severity}`);
    } else if (loafMeasured === true) {
      parts.push('LoAF: длинных кадров не зафиксировано');
    } else {
      // YC03: «не измеряли» не равно «длинных кадров не было».
      parts.push('LoAF: не измерено');
    }
    const vitals = s.vitals || {};
    // YC13: единицы (мс у временных, CLS безразмерный) и русский ярлык;
    // rating пересчитывается из значения, чужой ярлык не печатается.
    const ratingRu = { good: 'хорошо', 'needs-improvement': 'средне', poor: 'плохо' };
    const vParts = VITAL_NAMES.filter((n) => vitals[n]).map((n) => {
      const v = vitals[n];
      const raw = num(v.value);
      const valid = raw != null && raw >= 0 && raw <= VITAL_CAPS[n] && !(raw === 0 && n !== 'CLS');
      if (!valid) return `${n}=—`;
      const th = VITAL_THRESHOLDS[n];
      const rating = raw <= th[0] ? 'good' : raw <= th[1] ? 'needs-improvement' : 'poor';
      const unit = n === 'CLS' ? '' : 'мс';
      return `${n}=${raw}${unit} (${ratingRu[rating]})`;
    });
    if (vParts.length) parts.push(vParts.join(' '));
    // YC18: отсутствие INP при измеренных vitals названо, не пустота.
    if (s.vitalsMeasured === true && !vitals.INP)
      parts.push('INP: не измерено (нет взаимодействий от 40мс)');
    return parts.join('; ').slice(0, 1000);
  }
  // LF13: наружу — копии-снимки; мутация экспорта не меняет поведение ядра.
  return {
    num,
    round1,
    PRIORITIES: [...PRIORITIES],
    normPriority,
    yieldToMain,
    postTask,
    shouldYield,
    runChunked,
    bindPointerDown,
    percentile,
    loafCulprit,
    normalizeLoaf,
    normalizeVital,
    diagnosticsDetail,
    VITAL_NAMES: [...VITAL_NAMES],
    VITAL_CAPS: { ...VITAL_CAPS },
    VITAL_THRESHOLDS: Object.fromEntries(
      Object.entries(VITAL_THRESHOLDS).map(([k, v]) => [k, [...v]]),
    ),
  };
});
