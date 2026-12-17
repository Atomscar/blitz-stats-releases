// perf230.js — 2.3.0 пакет П9 (скорость открытия), чистый UMD без DOM:
// окружение инжектится, логика тестируется в Node. п.150 scheduler/yield/
// postTask/срезы; п.152 LoAF + web-vitals; п.153 пайплайн иконок.
// Распил 2.3.0: хелперы/п.150/нормализация п.152 —
// perf230-core.js (грузится перед этим файлом в браузере, в Node
// подключается require ниже), здесь коллектор/LoAF-подписка/
// web-vitals/diagnostics/п.153 иконки и прежний публичный API
// (реэкспорт ===).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./perf230-core.js'));
  else root.Perf230 = factory(root.Perf230Core);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    num,
    round1,
    PRIORITIES,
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
    VITAL_NAMES: VITAL_NAMES_SRC,
    VITAL_CAPS: VITAL_CAPS_SRC,
    VITAL_THRESHOLDS: VITAL_THRESHOLDS_SRC,
  } = Core;
  // LF13: внутренние копии родителя заморожены — экспорт ядра их не трогает.
  const VITAL_NAMES = Object.freeze([...VITAL_NAMES_SRC]);
  const VITAL_CAPS = Object.freeze({ ...VITAL_CAPS_SRC });
  const VITAL_THRESHOLDS = Object.freeze(
    Object.fromEntries(
      Object.entries(VITAL_THRESHOLDS_SRC).map(([k, v]) => [k, Object.freeze([...v])]),
    ),
  );
  function createPerfCollector(opts) {
    const o = opts || {};
    const maxLoaf = Math.min(10000, Math.max(1, num(o.maxLoaf) || 50));
    const maxOpen = Math.min(10000, Math.max(1, num(o.maxOpenSamples) || 100));
    const loaf = [];
    const openSamples = [];
    const vitals = {};
    // YC03/YC04/YC20: измеренность LoAF/vitals, сессионные итоги поверх
    // вытеснения удержанных кадров и сброс при смене аккаунта.
    let loafMeasured = null; // null — неизвестно, true/false — факт подписки
    let vitalsMeasured = null;
    let loafTotalSeen = 0;
    let loafWorstAll = null;
    let loafBlockingAll = 0;
    let loafBlockingKnown = 0;
    return {
      markLoafMeasured(ok) {
        loafMeasured = ok === true;
        return loafMeasured;
      },
      markVitalsMeasured(ok) {
        vitalsMeasured = ok === true;
        return vitalsMeasured;
      },
      reset() {
        loaf.length = 0;
        openSamples.length = 0;
        for (const k of Object.keys(vitals)) delete vitals[k];
        loafTotalSeen = 0;
        loafWorstAll = null;
        loafBlockingAll = 0;
        loafBlockingKnown = 0;
      },
      recordLoaf(entry) {
        const n = normalizeLoaf(entry);
        if (!n) return null;
        loafMeasured = true;
        loafTotalSeen++;
        if (!loafWorstAll || n.durationMs > loafWorstAll.durationMs) loafWorstAll = n;
        if (n.blockingMs != null) {
          loafBlockingAll += n.blockingMs;
          loafBlockingKnown++;
        }
        loaf.push(n);
        while (loaf.length > maxLoaf) loaf.shift();
        return n;
      },
      recordWebVital(metric) {
        const n = normalizeVital(metric);
        if (!n) return null;
        vitalsMeasured = true;
        // YC05-класс в коллекторе: LCP/CLS не уменьшаются поздней записью.
        const prev = vitals[n.name];
        if ((n.name === 'LCP' || n.name === 'CLS') && prev && prev.value > n.value) return prev;
        vitals[n.name] = n;
        return n;
      },
      recordOpen(ms) {
        const v = num(ms);
        // FW-230: астрономический замер — битые данные, не Infinity в
        // summary; честный отказ (null), как cappedMs/vitals выше.
        if (v == null || v < 0 || v > 3600000) return null;
        openSamples.push(v);
        while (openSamples.length > maxOpen) openSamples.shift();
        return v;
      },
      summary() {
        // YC04: worst/blocking/count — сессионные (включая вытесненные),
        // удержанные названы отдельно retained/evicted.
        const worst = loafWorstAll;
        const totalBlocking = loafBlockingAll;
        const blockingKnown = loafBlockingKnown;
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
        const open = { count: openSamples.length, maxMs: round1(maxOpenMs) };
        // ПPERF230: одна сортировка на p50/p75/p95, не три percentile().
        const sortedOpen = openSamples.slice().sort((a, b) => a - b);
        const pick = (pp) =>
          sortedOpen.length
            ? sortedOpen[
                Math.min(
                  sortedOpen.length,
                  Math.max(1, Math.ceil((pp / 100) * sortedOpen.length)),
                ) - 1
              ]
            : null;
        open.p50Ms = round1(pick(50));
        open.p75Ms = round1(pick(75));
        open.p95Ms = round1(pick(95));
        const worstCopy = worst
          ? Object.assign({}, worst, {
              culprit: worst.culprit ? Object.assign({}, worst.culprit) : null,
            })
          : null;
        const loafSum = {
          count: loafTotalSeen,
          retained: loaf.length,
          totalSeen: loafTotalSeen,
          evicted: loafTotalSeen - loaf.length,
          measured: loafMeasured,
          worst: worstCopy,
        };
        loafSum.totalBlockingMs = blockingKnown ? round1(totalBlocking) : null;
        return { open, loaf: loafSum, loafMeasured, vitalsMeasured, vitals: vitalsCopy };
      },
    };
  }
  // Подписка на long-animation-frame; buffered:true забирает кадры,
  // случившиеся до подписки (самое открытие). Нет поддержки — честный
  // {ok:false, reason}, диагностика покажет «не измерено», а не ноль.
  const loafHandles = new WeakMap(); // collector -> handle (идемпотентность)
  const loafSeen = new WeakMap(); // collector -> Set ключей кадров (дедуп доставки)
  function observeLoaf(PerformanceObserverCtor, collector) {
    if (typeof PerformanceObserverCtor !== 'function' || !collector) {
      if (collector && typeof collector.markLoafMeasured === 'function')
        collector.markLoafMeasured(false);
      return { ok: false, reason: 'no-performance-observer' };
    }
    // ПBU-230: повторная подписка того же коллектора — тот же handle,
    // второй observer не создаётся; дубли кадров отсекаются по ключу.
    const canTrack = typeof collector === 'object' || typeof collector === 'function';
    if (canTrack && loafHandles.has(collector)) return loafHandles.get(collector);
    try {
      const po = new PerformanceObserverCtor((list) => {
        let entries = [];
        try {
          entries = list.getEntries() || [];
        } catch (_err) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
          return;
        }
        let seen = canTrack ? loafSeen.get(collector) : null;
        if (canTrack && !seen) {
          seen = new Set();
          loafSeen.set(collector, seen);
        }
        for (const entry of entries) {
          try {
            if (seen && entry && typeof entry === 'object') {
              const key =
                String(entry.startTime) +
                '|' +
                String(entry.duration) +
                '|' +
                String(entry.blockingDuration);
              if (seen.has(key)) continue;
              seen.add(key);
              if (seen.size > 500) seen.delete(seen.values().next().value);
            }
            collector.recordLoaf(entry);
          } catch (_err) {
            /* битый entry пропущен, остальные записаны */ if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_err);
          }
        }
      });
      po.observe({ type: 'long-animation-frame', buffered: true });
      const handle = {
        ok: true,
        disconnect() {
          let ok = true;
          try {
            po.disconnect();
          } catch {
            ok = false;
          }
          // ПEZ2-230: мёртвый handle не остаётся в cache даже при ошибке
          // disconnect — повторный observeLoaf создаёт новый observer.
          if (canTrack) {
            loafHandles.delete(collector);
            loafSeen.delete(collector);
          }
          /* DH2034D16-ZIL05: после disconnect кадров больше не будет —
             измерение не заявляется, диагностика честно понижает
             проверку; повторная подписка снова ставит measured=true. */
          if (typeof collector.markLoafMeasured === 'function') collector.markLoafMeasured(false);
          return ok;
        },
      };
      if (canTrack) loafHandles.set(collector, handle);
      if (typeof collector.markLoafMeasured === 'function') collector.markLoafMeasured(true);
      return handle;
    } catch (err) {
      if (typeof collector.markLoafMeasured === 'function') collector.markLoafMeasured(false);
      return { ok: false, reason: String((err && err.message) || err).slice(0, 120) };
    }
  }
  // web-vitals инжектится (attribution-сборка даёт metric.attribution);
  // модуль сам ничего не require'ит — в renderer нет Node.
  const wiredVitalsPairs = new WeakMap(); // collector -> WeakMap(webVitals -> Set имён)
  function wireWebVitals(webVitals, collector) {
    const wired = [];
    if (!webVitals || !collector) return { ok: false, wired: wired };
    const isObj = (v) => typeof v === 'object' || typeof v === 'function';
    const canTrack = isObj(collector) && isObj(webVitals);
    let done = null;
    if (canTrack) {
      let byCollector = wiredVitalsPairs.get(collector);
      if (!byCollector) {
        byCollector = new WeakMap();
        wiredVitalsPairs.set(collector, byCollector);
      }
      done = byCollector.get(webVitals);
      if (!done) {
        done = new Set();
        byCollector.set(webVitals, done);
      }
    }
    const map = { onLCP: 'LCP', onINP: 'INP', onCLS: 'CLS', onFCP: 'FCP', onTTFB: 'TTFB' };
    let attempted = 0;
    for (const fnName of Object.keys(map)) {
      // GU17-230: бросающий getter onLCP не роняет подписку остальных.
      let fn = null;
      try {
        fn = webVitals[fnName];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      if (typeof fn !== 'function') continue;
      // ПBU-230: уже подписанные метрики не дублируются, а упавшие при
      // прошлой попытке — подписываются повторно (retry недостающих).
      if (done && done.has(map[fnName])) continue;
      attempted++;
      try {
        fn((metric) => collector.recordWebVital(metric));
        wired.push(map[fnName]);
        if (done) done.add(map[fnName]);
      } catch (e) {
        // одна метрика не уронила остальные; отсутствие видно по wired
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    if (attempted === 0 && done && done.size) {
      if (typeof collector.markVitalsMeasured === 'function') collector.markVitalsMeasured(true);
      return { ok: true, wired: Array.from(done), already: true };
    }
    const okWire = wired.length > 0 || !!(done && done.size);
    if (typeof collector.markVitalsMeasured === 'function') collector.markVitalsMeasured(okWire);
    return { ok: okWire, wired: wired };
  }
  // Проверка в форме diagnostics.js CHECK_DEFS: {id,title,status,detail}.
  // Пороги p75 открытия: warn > 1500 мс, fail > 3000 мс (бюджет win32
  // tools/budgets.json startupMedianMs=3000). Нет замеров — skip, не ok.
  function diagnosticsCheck(summary, opts) {
    const o = opts || {};
    // ПАW2-230: перевёрнутые пороги нормализуются (warn — меньший).
    // ПCU-230: отрицательный/нулевой порог — битая настройка, дефолт,
    // а не fail на нормальном открытии.
    const warnRaw = num(o.warnMs) == null || num(o.warnMs) <= 0 ? 1500 : num(o.warnMs);
    const failRaw = num(o.failMs) == null || num(o.failMs) <= 0 ? 3000 : num(o.failMs);
    const warnMs = Math.min(warnRaw, failRaw);
    const failMs = Math.max(warnRaw, failRaw);
    const open = (summary && summary.open) || {};
    let status = 'skip';
    // GU16-230: count — только положительное целое; 0.5 замера нет.
    if (
      Number.isSafeInteger(open.count) &&
      open.count > 0 &&
      num(open.p75Ms) != null &&
      num(open.p75Ms) >= 0
    ) {
      status = open.p75Ms > failMs ? 'fail' : open.p75Ms > warnMs ? 'warn' : 'ok';
    }
    // methods36-C M8: LoAF гейтит сам по себе — заморозка рендера при
    // быстром открытии не зелёная. Худший кадр >1000мс или суммарный
    // blocking >2000мс — fail; >200/>500 — warn.
    const loaf = (summary && summary.loaf) || {};
    // ПEZ2/GU16-230: count — только положительное целое; строка '5' и
    // дробный count без кадров не дают ни ok, ни warn/fail по LoAF.
    const loafCountValid = Number.isSafeInteger(loaf.count) && loaf.count > 0;
    const worstMs = loaf.worst ? num(loaf.worst.durationMs) : null;
    const blockingMs = num(loaf.totalBlockingMs);
    // YC12: кадры без worst/blocking — тяжесть неизвестна, не ok.
    const loafUnknownSeverity = loafCountValid && worstMs == null && blockingMs == null;
    const loafStatus = !loafCountValid
      ? null
      : (worstMs != null && worstMs > 1000) || (blockingMs != null && blockingMs > 2000)
        ? 'fail'
        : (worstMs != null && worstMs > 200) ||
            (blockingMs != null && blockingMs > 500) ||
            loafUnknownSeverity
          ? 'warn'
          : null;
    const rank = { skip: 0, ok: 1, warn: 2, fail: 3 };
    if (loafStatus && rank[loafStatus] > rank[status]) status = loafStatus;
    if (status === 'skip' && loafCountValid && !loafUnknownSeverity) status = 'ok';
    // YC03: LoAF не измерен — проверка не зелёная по умолчанию.
    const loafMeasuredChk = loaf.measured != null ? loaf.measured : summary && summary.loafMeasured;
    if (loafMeasuredChk === false && status === 'ok') status = 'warn';
    // HR17-230: web-vitals гейтят сами по себе — poor LCP/INP/CLS при
    // быстром открытии не зелёные. Rating пересчитываем из значения.
    const vitalsIn = (summary && summary.vitals) || {};
    let vitalStatus = null;
    for (const name of VITAL_NAMES) {
      const v = vitalsIn[name];
      if (!v || typeof v !== 'object') continue;
      const value = num(v.value);
      let rating = null;
      if (
        value != null &&
        value >= 0 &&
        value <= VITAL_CAPS[name] &&
        !(value === 0 && name !== 'CLS')
      ) {
        const th = VITAL_THRESHOLDS[name];
        rating = value <= th[0] ? 'good' : value <= th[1] ? 'needs-improvement' : 'poor';
      }
      // YC11: битое/нулевое значение — нет данных, чужому ярлыку не верим.
      const vs = rating === 'poor' ? 'fail' : rating === 'needs-improvement' ? 'warn' : null;
      if (vs && (!vitalStatus || rank[vs] > rank[vitalStatus])) vitalStatus = vs;
    }
    if (vitalStatus && rank[vitalStatus] > rank[status]) status = vitalStatus;
    // GU16-230: checkedAt принимается только свежий (сутки); протухший
    // штамп 2000 года заменяется текущим временем проверки.
    const tChecked = o.checkedAt ? new Date(o.checkedAt).getTime() : NaN;
    const nowMs = Date.now();
    const checkedAt =
      Number.isFinite(tChecked) &&
      tChecked <= nowMs + 5 * 60 * 1000 &&
      tChecked >= nowMs - 24 * 3600000
        ? new Date(tChecked).toISOString()
        : new Date(nowMs).toISOString();
    const detail = diagnosticsDetail(summary);
    const title = 'Скорость открытия (замер до DOMContentLoaded, LoAF, web-vitals)';
    return { id: 'perf-open', title, status, detail, checkedAt };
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
    const visible = !!(icon && icon.visible === true); // ПCU-230: 'false' строкой — не видимая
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
      if (!prev) {
        byUrl.set(url, Object.assign({}, icon, { url: url }));
      } else {
        // ПBU-230: дедуп не теряет visible и берёт высший приоритет.
        const winner = iconRank(icon) < iconRank(prev) ? icon : prev;
        const visible = prev.visible === true || icon.visible === true;
        byUrl.set(url, Object.assign({}, winner, { url, visible }));
      }
    }
    const sorted = Array.from(byUrl.values())
      .map((icon, i) => ({ icon, i }))
      .sort((a, b) => iconRank(a.icon) - iconRank(b.icon) || a.i - b.i)
      .map((x) => x.icon);
    const decodeNow = [];
    const idle = [];
    for (const icon of sorted) {
      const entry = Object.assign({}, icon, { attrs: iconAttrs(icon) });
      if (iconRank(icon) === 0 || (iconRank(icon) === 1 && icon.visible === true)) {
        decodeNow.push(entry);
      } else {
        idle.push(entry);
      }
    }
    const idleBatches = [];
    for (let i = 0; i < idle.length; i += idleBatch) {
      idleBatches.push(idle.slice(i, i + idleBatch));
    }
    return { decodeNow, idleBatches, total: sorted.length };
  }
  function decodeOne(url, ImageCtor, timeoutMs, setTimeoutFn, clearTimeoutFn) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        // FW-230: таймаут снимается при завершении, а не живёт до
        // срабатывания после успешного decode.
        if (timer != null) {
          const clearFn =
            clearTimeoutFn || (typeof clearTimeout === 'function' ? clearTimeout : null);
          if (clearFn) {
            try {
              clearFn(timer);
            } catch (_err) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
            }
          }
          timer = null;
        }
        resolve(ok);
      };
      // ПАW3-230: decode без разрешения не вешает пайплайн — таймаут.
      // ПEZ2-230: бросающий setTimeout одной иконки не отклоняет весь warmIcons.
      if (setTimeoutFn) {
        try {
          timer = setTimeoutFn(() => done(false), timeoutMs);
        } catch (_err) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_err);
        }
      }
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
    // GU18-230: битый план (idleBatches строкой) — не false-green ok.
    if (
      (plan.decodeNow != null && !Array.isArray(plan.decodeNow)) ||
      (plan.idleBatches != null && !Array.isArray(plan.idleBatches))
    )
      return { decoded: 0, failed: 0, idleBatches: 0, ok: false };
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
          const ok = await decodeOne(
            icon && icon.url,
            ImageCtor,
            decodeTimeoutMs,
            st,
            o.clearTimeout || null,
          );
          if (ok) decoded++;
          else failed++;
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, () => worker()));
    };
    await runBatch(plan.decodeNow || []);
    const batches = plan.idleBatches || [];
    const waitIdle = () =>
      new Promise((resolve) => {
        const viaTimeout = () => {
          try {
            if (st) st(resolve, 50);
            else resolve();
          } catch (_err) {
            resolve();
          }
        };
        try {
          if (ric) ric(() => resolve(), { timeout: 2000 });
          else viaTimeout();
        } catch (_e) {
          viaTimeout();
        }
      });
    for (const batch of batches) {
      await waitIdle();
      await runBatch(batch);
    }
    // HR18-230: все decode упали — не false-green; частичный успех честно ok.
    return { decoded, failed, idleBatches: batches.length, ok: decoded > 0 || failed === 0 };
  }
  return {
    PRIORITIES,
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
    createPerfCollector,
    observeLoaf,
    wireWebVitals,
    diagnosticsDetail,
    diagnosticsCheck,
    iconAttrs,
    planIconPipeline,
    warmIcons,
  };
});
