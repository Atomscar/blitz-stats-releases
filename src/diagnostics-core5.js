// diagnostics-core5.js — конвейер error-отчётов, монитор порядка
// событий и журнал входных событий (распил diagnostics.js,
// порция 3, 13 Dec 2026): блок дословно, без изменения
// поведения; API родителя прежний (===).
const DiagCore2 = require('./diagnostics-core2.js'); // распил порция 1: scrub
const { scrubText } = DiagCore2;
const DiagCore3 = require('./diagnostics-core3.js'); // распил порция 2: дедуп/гейт
const { ErrorReportDeduper, ReportFlushGate } = DiagCore3;

// ---------- Конвейер error-отчётов (пакет 6б) ----------
// Связка дедупер → очередь → flush с backoff. main.js даёт только
// обвязку (переключатель, сборка отчёта, POST, таймер повтора),
// вся политика — здесь и тестируется без Electron:
//   reportError: consider() синхронно до await — шторм одинаковых
//     ошибок даёт один отчёт; подавленные только считаются.
//   flushQueue: гейт backoff после неудачи; запрос flush во время
//     идущего flush не теряется (повторный проход после завершения),
//     а не как раньше — новый отчёт ждал следующего прогона диагностики.
//   scheduleFlush(delayMs): main ставит таймер; без него очередь
//     дождётся следующего flushQueue (диагностика раз в 5 мин).
function createErrorReportPipeline(opts) {
  const o = opts || {};
  const deduper = o.deduper || new ErrorReportDeduper();
  const queue = o.queue;
  const gate = o.gate || new ReportFlushGate();
  const guardBool = (fn) => () => {
    try {
      return !!fn();
    } catch (_e) {
      return false; // GM31: бросающий guard — выключено, не reject
    }
  };
  const isEnabled = guardBool(typeof o.isEnabled === 'function' ? o.isEnabled : () => true);
  const canFlush = guardBool(typeof o.canFlush === 'function' ? o.canFlush : isEnabled);
  const buildReportFn = o.buildReport;
  const sendReport = o.sendReport;
  const scheduleFlushRaw = typeof o.scheduleFlush === 'function' ? o.scheduleFlush : () => {};
  const scheduleFlush = (ms) => {
    try {
      scheduleFlushRaw(ms);
    } catch (_e) {
      /* таймер не роняет flush */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const onErrorCountRaw = typeof o.onErrorCount === 'function' ? o.onErrorCount : () => {};
  const onErrorCount = () => {
    try {
      onErrorCountRaw();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const safeSize = () => {
    try {
      return queue && typeof queue.size === 'function' ? queue.size() : 0;
    } catch (_e) {
      return 0;
    }
  };
  // KW09-230: бросающий rollback не уходит наружу ни на одном пути.
  const safeRollback = (fp) => {
    try {
      deduper.rollback(fp);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  };
  // DH1009-EN01: бросающий/битый gate — кодированный отказ/backoff,
  // не исключение наружу после enqueue (как KD17/KD19/KW09).
  const gateCanFlush = () => {
    try {
      return typeof gate.canFlush === 'function' ? !!gate.canFlush() : true;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return false;
    }
  };
  const gateRetryInMs = () => {
    try {
      const v = typeof gate.retryInMs === 'function' ? gate.retryInMs() : null;
      return Number.isFinite(v) && v >= 0 ? Math.min(v, 3600000) : 60000;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return 60000;
    }
  };
  const gateNoteFailure = (retryAfterMs) => {
    try {
      const v = typeof gate.noteFailure === 'function' ? gate.noteFailure(retryAfterMs) : null;
      return Number.isFinite(v) && v >= 0 ? Math.min(v, 3600000) : gateRetryInMs();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return gateRetryInMs();
    }
  };
  const gateNoteSuccess = () => {
    try {
      if (typeof gate.noteSuccess === 'function') gate.noteSuccess();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const reportInFlight230 =
    new Map(); /* DH1914D16-ZHF03 подавленный дубль дожидается исхода первого вызова того же fingerprint */
  let flushInFlight = false;
  let flushAgain = false;
  let flushAgainForce = false;

  async function flushQueue(flushOpts) {
    const force = !!flushOpts?.force;
    if (!queue || !canFlush()) {
      return { sent: 0, kept: safeSize(), skipped: 'disabled' };
    }
    if (flushInFlight) {
      flushAgain = true;
      if (force) flushAgainForce = true;
      return { sent: 0, kept: safeSize(), skipped: 'in-flight' };
    }
    if (!force && !gateCanFlush()) {
      const retryInMs = gateRetryInMs();
      scheduleFlush(retryInMs);
      return { sent: 0, kept: safeSize(), skipped: 'backoff', retryInMs };
    }
    flushInFlight = true;
    try {
      let result = { sent: 0, kept: safeSize(), failed: false };
      let passForce = force;
      do {
        flushAgain = false;
        flushAgainForce = false;
        // KD19-230: бросающий flush — временная неудача с backoff, а не
        // исключение наружу: отчёт уже в очереди и не потерян.
        try {
          result = await queue.flush(sendReport, passForce ? { force: true } : undefined);
        } catch (_e) {
          result = { sent: 0, kept: safeSize(), dropped: 0, failed: true, retryAfterMs: null };
        }
        if (!result || typeof result !== 'object')
          result = { sent: 0, kept: safeSize(), failed: true, retryAfterMs: null };
        if (result.failed) {
          const delay = gateNoteFailure(result.retryAfterMs);
          if (result.kept > 0) scheduleFlush(delay);
          // DQ-F09-230: force-flush, запрошенный во время прохода
          // (фатальный путь), не теряется из-за неудачи первого:
          // выполняется ещё один проход.
          if (flushAgainForce && safeSize() > 0 && canFlush()) {
            passForce = true;
            continue;
          }
          break;
        }
        gateNoteSuccess();
        passForce = flushAgainForce;
      } while (flushAgain && safeSize() > 0 && canFlush());
      return result;
    } finally {
      flushInFlight = false;
    }
  }

  async function reportError(err, reportOpts, internal230) {
    const ro = reportOpts || {};
    if (!isEnabled()) return { ok: false, reason: 'disabled' };
    if (!(internal230 && internal230.retried))
      onErrorCount(); /* DH1914D16-ZHF03 повтор подавленного дубля — та же ошибка, счётчик не двоится */
    // Синхронно, до первого await: параллельный шторм не проскочит.
    let decision;
    try {
      decision = deduper.consider(err, {
        fatal: ro.fatal === true,
        liveSecrets: ro.liveSecrets,
      });
    } catch (_e) {
      return { ok: false, reason: 'dedup-failed' };
    }
    // ПMC3-230: форма decision валидируется: null/мусор от дедупера —
    // кодированный отказ, не TypeError наружу.
    let decisionSend;
    try {
      decisionSend =
        decision && typeof decision === 'object' && typeof decision.send === 'boolean'
          ? decision.send
          : null;
    } catch (_e) {
      decisionSend = null;
    }
    if (decisionSend === null) return { ok: false, reason: 'dedup-failed' };
    if (!decisionSend) {
      const flight230 = reportInFlight230.get(decision.fingerprint); /* DH1914D16-ZHF03 */
      if (flight230 && !(internal230 && internal230.retried)) {
        /* DH1914D16-ZHF03 дубль подавлен в расчёте на первый вызов: при его провале с rollback повторяет сам, а не теряется */
        const outcome230 = await flight230.promise;
        if (outcome230 && outcome230.covered === false)
          return reportError(err, ro, { retried: true }); /* DH1914D16-ZHF03 */
      }
      return {
        ok: false,
        suppressed: true,
        reason: decision.reason,
        fingerprint: decision.fingerprint,
        repeats: decision.repeats,
        suppressedTotal: decision.suppressedTotal,
      };
    }
    let covered230 = false; /* DH1914D16-ZHF03 отчёт реально в очереди/у приёмника — подавленные дубли покрыты */
    let resolveFlight230 = null; /* DH1914D16-ZHF03 */
    if (decision.fingerprint != null && !reportInFlight230.has(decision.fingerprint)) {
      /* DH1914D16-ZHF03 */
      const flight230 = { promise: null, resolve: null };
      flight230.promise = new Promise((r) => {
        flight230.resolve = r;
      });
      reportInFlight230.set(decision.fingerprint, flight230);
      resolveFlight230 = () => {
        /* DH1914D16-ZHF03 */
        if (reportInFlight230.get(decision.fingerprint) === flight230)
          reportInFlight230.delete(decision.fingerprint);
        flight230.resolve({ covered: covered230 });
      };
    }
    try {
      return await reportErrorPrimary230(err, ro, decision, () => {
        covered230 = true;
      }); /* DH1914D16-ZHF03 */
    } finally {
      if (resolveFlight230) resolveFlight230(); /* DH1914D16-ZHF03 */
    }
  }

  async function reportErrorPrimary230(err, ro, decision, markCovered230) {
    let report = null;
    try {
      report = await buildReportFn(err, { repeats: decision.repeats });
    } catch (_e) {
      report = null;
    }
    if (!report) {
      safeRollback(decision.fingerprint);
      return { ok: false, reason: 'build-failed', fingerprint: decision.fingerprint };
    }
    // JH34-230: opt-out во время build — не очередь; без queue — не throw.
    if (!isEnabled()) {
      safeRollback(decision.fingerprint);
      return { ok: false, reason: 'disabled', fingerprint: decision.fingerprint };
    }
    if (!queue || typeof queue.enqueue !== 'function') {
      safeRollback(decision.fingerprint);
      return { ok: false, reason: 'no-queue', fingerprint: decision.fingerprint };
    }
    // KD17/KD18-230: бросающий enqueue — как enqueue-failed с rollback:
    // иначе исключение наружу, а ошибка подавлена дедупером на час и
    // отчёт потерян.
    let enqueued = false;
    try {
      enqueued = !!queue.enqueue(report);
    } catch (_e) {
      enqueued = false;
    }
    if (!enqueued) {
      safeRollback(decision.fingerprint);
      return { ok: false, reason: 'enqueue-failed', fingerprint: decision.fingerprint };
    }
    // DH0106D17-ZLN44: covered только после исхода flush — permanent-
    // drop не покрывает подавленный дубль, он повторит сам.
    // Фатальная ошибка пытается уйти сразу, даже если гейт закрыт
    // недавней неудачей: одна попытка, flush остановится на первой
    // неудаче — шторма из этого не выйдет.
    const flush = await flushQueue({ force: ro.fatal === true });
    /* DH1506D16-ZEL05 постоянный отказ приёмника выбросил запись:
       отчёта ни в очереди, ни у приёмника — не ok и не «в очереди». */
    if (flush && flush.dropped > 0 && !(flush.sent > 0) && safeSize() === 0) {
      safeRollback(decision.fingerprint); /* DH0106D17-ZLN44 дубль сможет повторить */
      return {
        ok: false,
        reason: 'permanent-dropped',
        fingerprint: decision.fingerprint,
        repeats: decision.repeats,
        queued: false,
        flush,
      };
    }
    markCovered230(); /* DH0106D17-ZLN44 отчёт в очереди или у приёмника */
    return {
      ok: true,
      fingerprint: decision.fingerprint,
      repeats: decision.repeats,
      queued: safeSize() > 0,
      flush,
    };
  }

  return { reportError, flushQueue, deduper, gate, queue };
}

// ---------- methods36-D M18a: runtime event-order monitors ----------
// Автомат-монитор порядка событий с реальных ПК (не snapshot-check):
//  - install-after-verify: 'installer-launched' без предшествующего
//    'installer-verified' той же версии — нарушение;
//  - popup-once: второй 'battle-popup' с тем же battleId — нарушение;
//  - session-after-battle-end: 'session-recorded' без 'battle-ended'
//    с тем же battleId — нарушение.
// Монитор только наблюдает и копит нарушения (cap), поведение не меняет.
function createEventOrderMonitor(opts) {
  // KD08-230: абсурдный cap капается.
  const cap = opts && Number.isInteger(opts.cap) && opts.cap > 0 ? Math.min(opts.cap, 10000) : 50;
  const verified = new Set();
  const popupSeen = new Set();
  const battleEnded = new Set();
  const sessionSeen = new Set(); // KD21-230
  const violations = [];
  let seq = 0;
  function note(kind, detail) {
    // DH1009-EN03: предкап до scrub — мегабайтный detail не гоняется целиком.
    let rawDetail = '';
    try {
      rawDetail = String(detail || '').slice(0, 2000);
    } catch {
      rawDetail = '';
    }
    const scrubbedDetail = scrubText(rawDetail);
    violations.push({
      seq: ++seq,
      kind,
      detail: scrubbedDetail.slice(0, 200).replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */, // GM29
      at: Date.now(),
    });
    if (violations.length > cap) violations.splice(0, violations.length - cap);
  }
  function observe(event, data) {
    const d = data && typeof data === 'object' ? data : {};
    // KD20-230: battleId — только строка/конечное число. Объект через
    // String() давал '[object Object]' и разные бои коллидировали как
    // один popup-twice; невалидный id — честное missing, не чужой бой.
    let rawId;
    try {
      rawId = d.battleId;
    } catch (_e) {
      rawId = null;
    }
    const id =
      typeof rawId === 'string' && rawId.trim()
        ? rawId.trim().slice(0, 200) // DH1009-EN03: кап id в множествах
        : typeof rawId === 'number' && Number.isFinite(rawId)
          ? String(rawId)
          : null;
    // KW10-230: бросающий getter version — отсутствующая версия.
    let rawVersion;
    try {
      rawVersion = d.version;
    } catch (_e) {
      rawVersion = null;
    }
    const version =
      typeof rawVersion === 'string' && rawVersion.trim()
        ? rawVersion.trim().slice(0, 200) // DH1009-EN03
        : null;
    switch (event) {
      case 'installer-verified':
        if (version) verified.add(version);
        else note('install-verify-empty-version', version);
        break;
      case 'installer-launched':
        if (!(version && verified.has(version))) note('install-before-verify', version);
        break;
      case 'battle-ended':
        if (id) battleEnded.add(id);
        break;
      case 'battle-popup':
        if (!id)
          note('popup-missing-battle-id', id); // GM29
        else if (popupSeen.has(id)) note('popup-twice', id);
        if (id) popupSeen.add(id);
        break;
      case 'session-recorded':
        if (!id) note('session-missing-battle-id', id);
        else if (!battleEnded.has(id)) note('session-before-battle-end', id);
        // KD21-230: повторная запись того же боя в сессию — нарушение
        // (двойной учёт боя), раньше монитор молчал.
        else if (sessionSeen.has(id)) note('session-recorded-twice', id);
        // DH1009-EN02: ранняя запись (до battle-ended) легитимную
        // повторную после конца боя в twice не превращает.
        if (id && battleEnded.has(id)) sessionSeen.add(id);
        break;
      default:
        break;
    }
    // Капы множеств: монитор живёт весь сеанс, память не растёт.
    // JH33-230: cap 100000 — дубль popup после 1100 боёв всё ещё
    // нарушение (eviction на 1000 его прятал); сеанс столько не живёт.
    for (const s of [verified, popupSeen, battleEnded, sessionSeen]) {
      if (s.size > 100000) {
        const it = s.values();
        for (let i = 0; i < 50000; i++) s.delete(it.next().value);
      }
    }
    return violations.length;
  }
  return {
    observe,
    violations: () => violations.map((v) => ({ ...v })), // GM30 копии
    reset: () => {
      verified.clear();
      popupSeen.clear();
      battleEnded.clear();
      sessionSeen.clear();
      violations.length = 0;
    },
  };
}

// ---------- methods36-D M26a: record-replay input journal ----------
// Журнал входных событий для детерминированного воспроизведения бага:
// seq + время + вид + канал/метод + ТИПЫ аргументов (не значения:
// секреты и персональные данные в журнал не попадают) + seed RNG.
// Экспорт — JSON-совместимый объект; replay() отдаёт события по порядку.
function seedRng(seed) {
  // KD22-230: seed 0 — валидный seed LCG, а не алиас seed 1: экспорт
  // журнала с seed=0 воспроизводился чужим RNG.
  let s = (Number.isInteger(seed) ? seed : 1) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function createInputJournal(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const cap = Number.isInteger(o.cap) && o.cap > 0 ? Math.min(o.cap, 10000) : 500; // KD08-230
  // KD22-230: экспортируемый seed — тот же uint32, что ест seedRng.
  const seed = Number.isInteger(o.seed) ? o.seed >>> 0 : 23036;
  const startedAt = Date.now();
  const entries = [];
  let seq = 0;
  function argShape(args) {
    return (Array.isArray(args) ? args : [])
      .slice(0, 8)
      .map((a) => (a === null ? 'null' : Array.isArray(a) ? 'array' : typeof a));
  }
  // KD23-230: бросающий toString/valueOf не роняет журнал.
  const safeText = (v, fallback) => {
    try {
      return String(v == null || v === '' ? fallback : v);
    } catch (_e) {
      return fallback;
    }
  };
  function record(kind, name, args) {
    let shapes = [];
    try {
      shapes = argShape(args);
    } catch (_e) {
      shapes = [];
    }
    // DH1009-EN03: предкап до scrub; EU26-230: kind/name scrub'ятся.
    const kindRaw = safeText(kind, 'event').slice(0, 200);
    const nameRaw = safeText(name, '').slice(0, 600);
    entries.push({
      seq: ++seq,
      atMs: Date.now() - startedAt,
      kind: scrubText(kindRaw)
        .slice(0, 40)
        .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
      name: scrubText(nameRaw)
        .slice(0, 120)
        .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
      args: shapes,
    });
    if (entries.length > cap) entries.splice(0, entries.length - cap);
    return seq;
  }
  const copyEntries = () => entries.map((e) => ({ ...e, args: e.args.slice() }));
  return {
    record,
    seed,
    entries: copyEntries, // GM30
    exportJournal: () => ({ version: 1, seed, startedAt, entries: copyEntries() }),
    replay: (fn) => copyEntries().forEach(fn),
  };
}

module.exports = {
  createErrorReportPipeline,
  createEventOrderMonitor,
  createInputJournal,
  seedRng,
};
