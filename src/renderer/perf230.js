// perf230.js — 2.3.0 пакет П9 (скорость открытия), чистый UMD-модуль
// без DOM-зависимостей: окружение (scheduler, Image, PerformanceObserver,
// web-vitals) инжектится, поэтому логика тестируется в Node на известных
// значениях. Подключение — wiring в renderer/index.html (чужой пакет):
//   <script src="perf230.js"></script> до основного скрипта;
//   const perf = Perf230.createPerfCollector();
//   Perf230.observeLoaf(window.PerformanceObserver, perf);
//   Perf230.wireWebVitals(window.webVitalsAttribution, perf);
//   // в диагностику: Perf230.diagnosticsCheck(perf.summary())
// п.150 scheduler.yield/postTask + отклик по pointerdown + рендер срезами;
// п.152 LoAF + web-vitals attribution: p75 открытия и виновник кадра;
// п.153 пайплайн иконок: приоритеты, decode() главной, idle-прогрев.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Perf230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function round1(v) {
    return v == null ? null : Math.round(v * 10) / 10;
  }
  // URL в диагностику — без query/hash: там могут быть токены и ключи.
  function scrubUrl(u) {
    const s = String(u == null ? '' : u).trim();
    if (!s) return '';
    // ПАW2-230: data:-URL целиком не идёт в диагностику (может нести
    // содержимое), userinfo (user:pass@) вырезается — это секрет.
    if (/^data:/i.test(s)) return '';
    const noCreds = s.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');
    const cut = noCreds.search(/[?#]/);
    return (cut === -1 ? noCreds : noCreds.slice(0, cut)).slice(0, 160);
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
    const e = env || {};
    return {
      scheduler:
        e.scheduler !== undefined
          ? e.scheduler
          : typeof scheduler !== 'undefined'
            ? scheduler
            : null,
      setTimeout: e.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null),
    };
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
      e.setTimeout ? new Promise((resolve) => e.setTimeout(resolve, 0)) : Promise.resolve();
    try {
      if (sched && typeof sched.yield === 'function') {
        return Promise.resolve(sched.yield()).catch(fallback);
      }
      if (sched && typeof sched.postTask === 'function') {
        return Promise.resolve(
          sched.postTask(() => undefined, { priority: normPriority(priority) }),
        ).catch(fallback);
      }
    } catch (_err) {
      return fallback();
    }
    return fallback();
  }
  const MAX_TIMEOUT_MS = 2147483647; // 2^31-1: больше setTimeout переполняется в 1 мс
  function postTask(fn, opts) {
    const o = opts || {};
    const e = envOf(o.env);
    const priority = normPriority(o.priority);
    const delay = Math.max(0, num(o.delay) || 0);
    const sched = e.scheduler;
    // ПАW1-230: delay > 2^31-1 режется на чанки через setTimeout,
    // а не переполняется в немедленное выполнение.
    if (sched && typeof sched.postTask === 'function' && delay <= MAX_TIMEOUT_MS) {
      const init = { priority: priority };
      if (delay > 0) init.delay = delay;
      if (o.signal) init.signal = o.signal;
      try {
        return Promise.resolve(sched.postTask(fn, init));
      } catch (_err) {
        // синхронный бросок планировщика — честный fallback ниже
      }
    }
    if (!e.setTimeout) return Promise.resolve().then(fn);
    return new Promise((resolve, reject) => {
      const schedule = (remaining) => {
        e.setTimeout(
          () => {
            if (remaining > MAX_TIMEOUT_MS) {
              schedule(remaining - MAX_TIMEOUT_MS);
              return;
            }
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
      const clockBad = !Number.isFinite(tNow) || !Number.isFinite(sliceStart);
      if (inSlice > 0 && (clockBad ? inSlice >= 50 : shouldYield(sliceStart, budgetMs, tNow))) {
        slices.push(inSlice);
        inSlice = 0;
        await yieldFn();
        sliceStart = now();
      }
      await fn(list[i], i);
      inSlice++;
      if (o.onProgress) o.onProgress(i + 1, list.length);
    }
    if (inSlice > 0) slices.push(inSlice);
    return {
      processed: list.length,
      yields: Math.max(0, slices.length - 1),
      slices: slices,
    };
  }
  // Отклик по pointerdown, а не click: click ждёт отпускания кнопки и
  // добавляет ощутимую задержку. passive:true — не блокируем скролл.
  // Возвращает функцию отписки; без addEventListener — честный null.
  function bindPointerDown(el, handler, opts) {
    if (!el || typeof el.addEventListener !== 'function') return null;
    if (typeof handler !== 'function') return null;
    const o = opts || {};
    const options = { passive: true, once: !!o.once };
    el.addEventListener('pointerdown', handler, options);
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
      .filter((v) => v != null)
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
      if (!s || typeof s !== 'object') continue;
      const dur = num(s.duration);
      if (dur == null || dur < 0) continue; // ПАW2-230: отрицательная длительность — не виновник
      if (!best || dur > best.durationMs) {
        best = {
          name: String(
            s.sourceFunctionName || s.invoker || baseName(s.sourceURL) || 'unknown',
          ).slice(0, 80),
          source: scrubUrl(s.sourceURL),
          durationMs: round1(dur),
          forcedStyleAndLayoutMs: round1(num(s.forcedStyleAndLayoutDuration)),
        };
      }
    }
    return best;
  }
  function normalizeLoaf(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const duration = num(entry.duration);
    if (duration == null || duration < 0) return null;
    return {
      durationMs: round1(duration),
      blockingMs: round1(num(entry.blockingDuration)),
      startMs: round1(num(entry.startTime)),
      renderStartMs: round1(num(entry.renderStart)),
      styleAndLayoutStartMs: round1(num(entry.styleAndLayoutStart)),
      firstUiEventMs: round1(num(entry.firstUIEventTimestamp)),
      culprit: loafCulprit(entry.scripts),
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
  function normalizeVital(metric) {
    if (!metric || typeof metric !== 'object') return null;
    const name = String(metric.name || '').toUpperCase();
    if (!VITAL_NAMES.includes(name)) return null;
    const value = num(metric.value);
    if (value == null || value < 0) return null;
    const attribution = {};
    const src =
      metric.attribution && typeof metric.attribution === 'object' ? metric.attribution : {};
    for (const k of ATTRIBUTION_KEYS) {
      if (src[k] == null) continue;
      if (k === 'url') attribution.url = scrubUrl(src.url);
      else if (typeof src[k] === 'number') attribution[k] = round1(num(src[k]));
      else attribution[k] = String(src[k]).slice(0, 120);
    }
    return {
      name: name,
      value: name === 'CLS' ? Math.round(value * 1000) / 1000 : round1(value),
      rating: ['good', 'needs-improvement', 'poor'].includes(metric.rating) ? metric.rating : null,
      attribution: attribution,
    };
  }
  function createPerfCollector(opts) {
    const o = opts || {};
    const maxLoaf = Math.max(1, num(o.maxLoaf) || 50);
    const maxOpen = Math.max(1, num(o.maxOpenSamples) || 100);
    const loaf = [];
    const openSamples = [];
    const vitals = {};
    return {
      recordLoaf(entry) {
        const n = normalizeLoaf(entry);
        if (!n) return null;
        loaf.push(n);
        while (loaf.length > maxLoaf) loaf.shift();
        return n;
      },
      recordWebVital(metric) {
        const n = normalizeVital(metric);
        if (!n) return null;
        vitals[n.name] = n;
        return n;
      },
      recordOpen(ms) {
        const v = num(ms);
        if (v == null || v < 0) return null;
        openSamples.push(v);
        while (openSamples.length > maxOpen) openSamples.shift();
        return v;
      },
      summary() {
        let worst = null;
        let totalBlocking = 0;
        let blockingKnown = 0;
        for (const e of loaf) {
          if (!worst || e.durationMs > worst.durationMs) worst = e;
          if (e.blockingMs != null) {
            totalBlocking += e.blockingMs;
            blockingKnown++;
          }
        }
        // ПАW2-230: max циклом (Math.max.apply на 200k — RangeError),
        // worst/vitals — копии: мутация снаружи не коррумпирует коллектор.
        let maxOpenMs = null;
        for (const v of openSamples) {
          if (maxOpenMs == null || v > maxOpenMs) maxOpenMs = v;
        }
        const vitalsCopy = {};
        for (const k of Object.keys(vitals)) {
          vitalsCopy[k] = Object.assign({}, vitals[k], {
            attribution: Object.assign({}, vitals[k].attribution),
          });
        }
        return {
          open: {
            count: openSamples.length,
            p50Ms: round1(percentile(openSamples, 50)),
            p75Ms: round1(percentile(openSamples, 75)),
            p95Ms: round1(percentile(openSamples, 95)),
            maxMs: round1(maxOpenMs),
          },
          loaf: {
            count: loaf.length,
            totalBlockingMs: blockingKnown ? round1(totalBlocking) : null,
            worst: worst
              ? Object.assign({}, worst, {
                  culprit: worst.culprit ? Object.assign({}, worst.culprit) : null,
                })
              : null,
          },
          vitals: vitalsCopy,
        };
      },
    };
  }
  // Подписка на long-animation-frame; buffered:true забирает кадры,
  // случившиеся до подписки (самое открытие). Нет поддержки — честный
  // {ok:false, reason}, диагностика покажет «не измерено», а не ноль.
  function observeLoaf(PerformanceObserverCtor, collector) {
    if (typeof PerformanceObserverCtor !== 'function' || !collector) {
      return { ok: false, reason: 'no-performance-observer' };
    }
    try {
      const po = new PerformanceObserverCtor((list) => {
        // ПАW2-230: один битый entry не теряет остальные из callback'а.
        let entries = [];
        try {
          entries = list.getEntries() || [];
        } catch (_err) {
          return;
        }
        for (const entry of entries) {
          try {
            collector.recordLoaf(entry);
          } catch (_err) {
            /* битый entry пропущен, остальные записаны */
          }
        }
      });
      po.observe({ type: 'long-animation-frame', buffered: true });
      return {
        ok: true,
        disconnect() {
          try {
            po.disconnect();
          } catch {
            return false;
          }
          return true;
        },
      };
    } catch (err) {
      return { ok: false, reason: String((err && err.message) || err).slice(0, 120) };
    }
  }
  // web-vitals инжектится (attribution-сборка даёт metric.attribution);
  // модуль сам ничего не require'ит — в renderer нет Node.
  const wiredVitalsPairs = new WeakMap(); // collector -> WeakMap(webVitals -> wired[])
  function wireWebVitals(webVitals, collector) {
    const wired = [];
    if (!webVitals || !collector) return { ok: false, wired: wired };
    // ПАW2-230: повторная подписка той же пары не дублирует callback'и.
    const canTrack =
      (typeof collector === 'object' || typeof collector === 'function') &&
      (typeof webVitals === 'object' || typeof webVitals === 'function');
    if (canTrack) {
      const byCollector = wiredVitalsPairs.get(collector);
      if (byCollector && byCollector.has(webVitals)) {
        return { ok: true, wired: byCollector.get(webVitals).slice(), already: true };
      }
    }
    const map = { onLCP: 'LCP', onINP: 'INP', onCLS: 'CLS', onFCP: 'FCP', onTTFB: 'TTFB' };
    for (const fnName of Object.keys(map)) {
      if (typeof webVitals[fnName] !== 'function') continue;
      try {
        webVitals[fnName]((metric) => collector.recordWebVital(metric));
        wired.push(map[fnName]);
      } catch {
        // одна метрика не уронила остальные; отсутствие видно по wired
      }
    }
    if (canTrack && wired.length) {
      let byCollector = wiredVitalsPairs.get(collector);
      if (!byCollector) {
        byCollector = new WeakMap();
        wiredVitalsPairs.set(collector, byCollector);
      }
      byCollector.set(webVitals, wired.slice());
    }
    return { ok: wired.length > 0, wired: wired };
  }
  // Компактная строка для diagnostics detail (buildReport режет до 1000).
  function diagnosticsDetail(summary) {
    const s = summary || {};
    const open = s.open || {};
    const loaf = s.loaf || {};
    // ПАW2-230: неизвестное — «—», не null/undefined в тексте диагностики.
    const ms = (v) => (num(v) == null ? '—' : num(v) + 'мс');
    const parts = [];
    parts.push(
      open.count
        ? 'открытие p75=' + ms(open.p75Ms) + ' (n=' + open.count + ', max=' + ms(open.maxMs) + ')'
        : 'открытие не измерено',
    );
    if (loaf.count) {
      const worst = loaf.worst || {};
      const culprit = worst.culprit
        ? ', виновник ' + (worst.culprit.name || '—') + ' ' + ms(worst.culprit.durationMs)
        : '';
      parts.push(
        'LoAF: ' +
          loaf.count +
          ', blocking ' +
          ms(loaf.totalBlockingMs) +
          ', худший кадр ' +
          ms(worst.durationMs) +
          culprit,
      );
    } else {
      parts.push('LoAF: длинных кадров не зафиксировано');
    }
    const vitals = s.vitals || {};
    const vParts = VITAL_NAMES.filter((n) => vitals[n]).map(
      (n) =>
        n +
        '=' +
        (num(vitals[n].value) == null ? '—' : vitals[n].value) +
        (vitals[n].rating ? '(' + vitals[n].rating + ')' : ''),
    );
    if (vParts.length) parts.push(vParts.join(' '));
    return parts.join('; ').slice(0, 1000);
  }
  // Проверка в форме diagnostics.js CHECK_DEFS: {id,title,status,detail}.
  // Пороги p75 открытия: warn > 1500 мс, fail > 3000 мс (бюджет win32
  // tools/budgets.json startupMedianMs=3000). Нет замеров — skip, не ok.
  function diagnosticsCheck(summary, opts) {
    const o = opts || {};
    // ПАW2-230: перевёрнутые пороги нормализуются (warn — меньший).
    const warnRaw = num(o.warnMs) == null ? 1500 : num(o.warnMs);
    const failRaw = num(o.failMs) == null ? 3000 : num(o.failMs);
    const warnMs = Math.min(warnRaw, failRaw);
    const failMs = Math.max(warnRaw, failRaw);
    const open = (summary && summary.open) || {};
    let status = 'skip';
    if (open.count && open.p75Ms != null) {
      status = open.p75Ms > failMs ? 'fail' : open.p75Ms > warnMs ? 'warn' : 'ok';
    }
    return {
      id: 'perf-open',
      title: 'Скорость открытия (p75, LoAF, web-vitals)',
      status: status,
      detail: diagnosticsDetail(summary),
      checkedAt: o.checkedAt || new Date().toISOString(),
    };
  }

  // ---------- п.153: пайплайн иконок ----------
  const ICON_PRIORITY_RANK = { critical: 0, high: 1, normal: 2, low: 3 };
  function iconRank(icon) {
    const p = icon && icon.priority;
    return Object.hasOwn(ICON_PRIORITY_RANK, p) ? ICON_PRIORITY_RANK[p] : 2;
  }
  // Атрибуты <img> по приоритету: главная иконка — high/eager, видимые —
  // eager, остальные lazy+low, чтобы не спорить с первым экраном за IO.
  function iconAttrs(icon) {
    const rank = iconRank(icon);
    const visible = !!(icon && icon.visible);
    if (rank === 0) return { fetchpriority: 'high', loading: 'eager', decoding: 'async' };
    if (rank === 1 || visible) {
      return { fetchpriority: 'auto', loading: 'eager', decoding: 'async' };
    }
    return { fetchpriority: 'low', loading: 'lazy', decoding: 'async' };
  }
  // План: decodeNow — critical и видимые high (главная иконка декодируется
  // до показа, без вспышки пустого места); остальные — idle-пакетами.
  // Дедуп по url: побеждает высший приоритет, порядок внутри — стабильный.
  function planIconPipeline(icons, opts) {
    const o = opts || {};
    const idleBatch = Math.max(1, Math.floor(num(o.idleBatch) || 8)); // ПАW3-230: пакеты не больше floor(batch)
    const byUrl = new Map();
    for (const icon of Array.isArray(icons) ? icons : []) {
      if (!icon || !icon.url) continue;
      const url = String(icon.url);
      const prev = byUrl.get(url);
      if (!prev || iconRank(icon) < iconRank(prev)) {
        byUrl.set(url, Object.assign({}, icon, { url: url }));
      }
    }
    const sorted = Array.from(byUrl.values())
      .map((icon, i) => ({ icon: icon, i: i }))
      .sort((a, b) => iconRank(a.icon) - iconRank(b.icon) || a.i - b.i)
      .map((x) => x.icon);
    const decodeNow = [];
    const idle = [];
    for (const icon of sorted) {
      const entry = Object.assign({}, icon, { attrs: iconAttrs(icon) });
      if (iconRank(icon) === 0 || (iconRank(icon) === 1 && icon.visible)) {
        decodeNow.push(entry);
      } else {
        idle.push(entry);
      }
    }
    const idleBatches = [];
    for (let i = 0; i < idle.length; i += idleBatch) {
      idleBatches.push(idle.slice(i, i + idleBatch));
    }
    return { decodeNow: decodeNow, idleBatches: idleBatches, total: sorted.length };
  }
  function decodeOne(url, ImageCtor, timeoutMs, setTimeoutFn) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      // ПАW3-230: decode без разрешения не вешает пайплайн — таймаут.
      if (setTimeoutFn) setTimeoutFn(() => done(false), timeoutMs);
      let img;
      try {
        img = new ImageCtor();
        img.src = url;
        if (typeof img.decode === 'function') {
          // синхронный бросок decode() — failed одной иконки, не reject всего
          Promise.resolve(img.decode()).then(
            () => done(true),
            () => done(false),
          );
        } else {
          img.onload = () => done(true);
          img.onerror = () => done(false);
        }
      } catch (_err) {
        done(false);
      }
    });
  }
  // Исполнение плана: decodeNow сразу и параллельно, idle-пакеты — через
  // requestIdleCallback (timeout 2000: прогрев не голодает вечно),
  // fallback setTimeout. Одна битая иконка не роняет пайплайн — failed++.
  async function warmIcons(plan, opts) {
    const o = opts || {};
    const ImageCtor = o.ImageCtor || (typeof Image !== 'undefined' ? Image : null);
    if (!ImageCtor || !plan) return { decoded: 0, failed: 0, idleBatches: 0, ok: false };
    const ric =
      o.requestIdleCallback ||
      (typeof requestIdleCallback === 'function' ? requestIdleCallback : null);
    const st = o.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
    let decoded = 0;
    let failed = 0;
    // ПАW3-230: кап параллельных decode (<=16) + таймаут одной иконки.
    const concurrency = Math.max(1, Math.min(16, Math.floor(num(o.concurrency) || 16)));
    const decodeTimeoutMs = Math.max(1, Math.min(1000, Math.floor(num(o.decodeTimeoutMs) || 1000)));
    const runBatch = async (batch) => {
      const list = Array.isArray(batch) ? batch : [];
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const icon = list[next++];
          const ok = await decodeOne(icon && icon.url, ImageCtor, decodeTimeoutMs, st);
          if (ok) decoded++;
          else failed++;
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, () => worker()));
    };
    await runBatch(plan.decodeNow || []);
    const batches = plan.idleBatches || [];
    for (const batch of batches) {
      await new Promise((resolve) => {
        if (ric) ric(() => resolve(), { timeout: 2000 });
        else if (st) st(resolve, 50);
        else resolve();
      });
      await runBatch(batch);
    }
    return { decoded: decoded, failed: failed, idleBatches: batches.length, ok: true };
  }

  return {
    PRIORITIES: PRIORITIES,
    normPriority: normPriority,
    yieldToMain: yieldToMain,
    postTask: postTask,
    shouldYield: shouldYield,
    runChunked: runChunked,
    bindPointerDown: bindPointerDown,
    percentile: percentile,
    loafCulprit: loafCulprit,
    normalizeLoaf: normalizeLoaf,
    normalizeVital: normalizeVital,
    createPerfCollector: createPerfCollector,
    observeLoaf: observeLoaf,
    wireWebVitals: wireWebVitals,
    diagnosticsDetail: diagnosticsDetail,
    diagnosticsCheck: diagnosticsCheck,
    iconAttrs: iconAttrs,
    planIconPipeline: planIconPipeline,
    warmIcons: warmIcons,
  };
});
