// resilience230.js — ПСД1 (2.3.0): политики внешних вызовов классом
// cockatiel (retry/circuit breaker/bulkhead/timeout) и аномалии
// MAD+EWMA своим кодом, без новой зависимости в установщик. Чистые
// фабрики: время, сон и случайность инжектятся, всё тестируется node.
// Crash-loop safe mode уже живёт в stability.js (лестница GPU/boot) —
// здесь только недостающие политики и детектор аномалий для диагностики.

function posInt(v, fallback, max) {
  return Number.isInteger(v) && v > 0 ? Math.min(v, max || v) : fallback;
}
function posNum(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}
// DH0944D16-ZAB02/ZAB03: чужие часы и поля чужой ошибки читаются
// безопасно один раз: бросок/NaN/строка-мусор — «неизвестно» (null),
// исходная ошибка не маскируется.
function safeClockMs(nowFn) {
  try {
    const v = nowFn();
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v.trim())) {
      const n = Number(v.trim());
      return Number.isFinite(n) ? n : null;
    }
    return null;
  } catch {
    return null;
  }
}
function safeErrNum(err, key) {
  try {
    const v = err ? err[key] : null;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    // ПDH1546D16-ZEZ02: каноническая числовая строка синка — то же число,
    // что в гейте/санитизации (retryAfterMs '5000' — пол паузы 5000 мс).
    if (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) {
      const n = Number(v.trim());
      return Number.isFinite(n) ? n : null;
    }
    return null;
  } catch {
    return null;
  }
}
function isAbortErr230(err) {
  try {
    const name = err ? err.name : null;
    const code = err ? err.code : null;
    return name === 'AbortError' || code === 'ABORT_ERR' || code === 'ERR_CANCELED';
  } catch {
    return false;
  }
}

// Retry с экспоненциальным backoff и джиттером. shouldRetry(err, attempt)
// решает, повторять ли; sleep/random инжектятся для детерминированных
// тестов. Последняя ошибка пробрасывается как есть (не маскируется).
async function withRetry(fn, opts) {
  const o = opts || {};
  const attempts = posInt(o.attempts, 3, 10);
  // ПPERF230: капы пауз — baseMs=1e12 давал sleep>2^31-1, Node
  // укорачивал таймер до 1 мс и retry превращался в шторм.
  const baseMs = Math.min(60000, posNum(o.baseMs, 200));
  const maxMs = Math.max(baseMs, Math.min(300000, posNum(o.maxMs, 5000)));
  const sleep =
    typeof o.sleep === 'function' ? o.sleep : (ms) => new Promise((r) => setTimeout(r, ms));
  const random = typeof o.random === 'function' ? o.random : Math.random;
  const shouldRetry = typeof o.shouldRetry === 'function' ? o.shouldRetry : () => true;
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      lastErr = e;
      // ПDH1546D16-ZEZ01: отмена — не сеть (класс TC01): AbortError/
      // ABORT_ERR не повторяется независимо от предиката вызывающего.
      if (isAbortErr230(e)) throw e;
      // П29PE29-PE07: бросающий shouldRetry не маскирует исходную ошибку.
      let retryWanted = false;
      try {
        retryWanted = !!(await shouldRetry(e, attempt)); // П29RR29-RR04 async-предикат дожидается
      } catch {
        retryWanted = false;
      }
      if (attempt >= attempts || !retryWanted) throw e;
      const backoff = Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      let rndRaw;
      try {
        rndRaw = random();
      } catch {
        rndRaw = 0.5;
      } // П29PE29-PE07
      const rnd = Number.isFinite(rndRaw) ? Math.min(1, Math.max(0, rndRaw)) : 0.5;
      const jitter = backoff * 0.25 * (rnd * 2 - 1);
      // П25BW-NQ01: Retry-After — пол паузы (кап 5 мин), не шторм в лимит.
      const retryAfterRaw = safeErrNum(e, 'retryAfterMs');
      const retryAfterMs =
        retryAfterRaw != null && retryAfterRaw > 0 ? Math.min(retryAfterRaw, 300000) : 0;
      // П26DU-TC03: Retry-After дольше бюджета паузы (maxMs) — честный
      // отказ сразу с исходной ошибкой, а не сон внутри вызывающего
      // bulkhead: 503 с Retry-After 300 с держал единственную загрузку
      // турниров так же, как 429 до SK04. Раньше срока сервера не
      // повторяем и бюджет вызывающего не превышаем.
      if (retryAfterMs > maxMs) throw e;
      // П29PE29-PE07: бросающий sleep/random-класс не маскирует исходную.
      try {
        await sleep(Math.max(retryAfterMs, Math.max(0, Math.round(backoff + jitter))));
      } catch {
        throw e;
      }
    }
  }
  throw lastErr;
}

// Circuit breaker: closed -> open после failureThreshold подряд ошибок,
// open отклоняет сразу (code CIRCUIT_OPEN) resetMs, затем half-open
// пропускает одну пробу: успех закрывает, ошибка снова открывает.
function createCircuitBreaker(opts) {
  const o = opts || {};
  const threshold = posInt(o.failureThreshold, 5, 1000);
  const resetMs = Math.min(3600000, posNum(o.resetMs, 30000));
  const now = typeof o.now === 'function' ? o.now : Date.now;
  let state = 'closed';
  let failures = 0;
  let openedAt = null;
  let probeInFlight = false;
  let generation = 0; // ПPERF230: stale-результат не трогает новое состояние
  // П28JE-ZO07: сбои помечены порядком старта вызова; устаревший успех
  // гасит только сбои, начавшиеся не позже него, свежие не сбрасывает.
  let callSeq = 0;
  let failureSeqs = [];
  async function exec(fn) {
    let probe = false;
    if (state === 'half-open' || (state === 'open' && probeInFlight)) {
      const err = new Error('circuit-open');
      err.code = 'CIRCUIT_OPEN';
      throw err;
    }
    if (state === 'open') {
      // П23BF-FC07: откат часов (отрицательный возраст) не запирает пробу
      // сверх resetMs — проба разрешена, если часы ушли назад.
      // DH0944D16-ZAB02: битые часы (NaN/бросок/строка) — «неизвестно»:
      // проба не проходит и resetMs не обходится; момент открытия при
      // битых часах фиксируется при первом живом чтении часов.
      const nowMs = safeClockMs(now);
      if (nowMs == null || openedAt == null) {
        if (nowMs != null && openedAt == null) openedAt = nowMs;
        const err = new Error('circuit-open');
        err.code = 'CIRCUIT_OPEN';
        throw err;
      }
      if (nowMs >= openedAt && nowMs - openedAt < resetMs) {
        const err = new Error('circuit-open');
        err.code = 'CIRCUIT_OPEN';
        throw err;
      }
      state = 'half-open';
      probeInFlight = true;
      probe = true;
      generation++;
    }
    const gen = generation;
    const mySeq = ++callSeq; // П28JE-ZO07 порядок старта исхода
    try {
      const out = await fn();
      if (gen === generation) {
        // П25CV-QP05 проба применяется только в своём поколении
        failureSeqs = probe ? [] : failureSeqs.filter((seq) => seq > mySeq);
        failures = failureSeqs.length;
        state = 'closed';
        probeInFlight = false;
        if (probe) generation++;
      }
      return out;
    } catch (e) {
      // MAXR2-X04: не-сетевой отказ (isFailure=false) breaker не открывает.
      // П29PE29-PE06: бросающий классификатор = отказ (проба переоткрывает
      // breaker и сбрасывает probeInFlight), а не вечный half-open;
      // наружу по-прежнему исходная ошибка e.
      let failure = true;
      if (typeof o.isFailure === 'function') {
        try {
          failure = !!(await o.isFailure(e)); // П29RR29-RR04 async-предикат дожидается
        } catch {
          failure = true;
        }
      }
      if (!failure) {
        if (probe && gen === generation) {
          probeInFlight = false;
          state = 'closed';
          failures = 0;
          failureSeqs = [];
          generation++;
        }
        throw e;
      }
      if (probe && gen === generation) {
        probeInFlight = false;
        failures = threshold;
        failureSeqs = Array.from({ length: threshold }, () => mySeq);
        state = 'open';
        openedAt = safeClockMs(now);
        generation++;
      } else if (gen === generation && state === 'closed') {
        failureSeqs.push(mySeq); // П28JE-ZO07
        failures = failureSeqs.length;
        if (failures >= threshold) {
          state = 'open';
          openedAt = safeClockMs(now);
          generation++;
        }
      }
      throw e;
    }
  }
  return {
    exec,
    state: () => state,
    failures: () => failures,
    reset: () => {
      state = 'closed';
      openedAt = null;
      failures = 0;
      failureSeqs = [];
      probeInFlight = false;
      generation++;
    },
  };
}

// Bulkhead: не больше limit одновременных выполнений, очередь капается
// (queueLimit), переполнение — честный отказ BULKHEAD_FULL, не рост памяти.
function createBulkhead(opts) {
  const o = opts || {};
  const limit = posInt(o.limit, 4, 256);
  const queueLimit =
    Number.isInteger(o.queueLimit) && o.queueLimit >= 0 ? Math.min(o.queueLimit, 4096) : 64;
  // DH0944D16-ZAB05: ожидание в очереди ограничивается дедлайном
  // queueTimeoutMs вызывающего (турниры задают явно) и всегда
  // сбрасывается reset() при смене аккаунта/закрытии: зависшая задача
  // не блокирует очередь до перезапуска. Дефолт без дедлайна — иначе
  // таймер очереди держал бы процесс после завершения работы.
  const queueTimeoutMs =
    o.queueTimeoutMs === 0 || o.queueTimeoutMs === Number.POSITIVE_INFINITY
      ? 0
      : Math.min(3600000, posNum(o.queueTimeoutMs, 0));
  let running = 0;
  let generation = 0; /* DH1914D16-ZHF02 поколение bulkhead: reset отменяет и выданный grant до запуска */
  const queue = [];
  let queueHead = 0;
  const queuedCount = () => queue.slice(queueHead).filter((w) => !w.settled).length;
  async function exec(fn, callOpts) {
    const gen = generation; /* DH1914D16-ZHF02 */
    if (running >= limit) {
      if (queuedCount() >= queueLimit) {
        const err = new Error('bulkhead-full');
        err.code = 'BULKHEAD_FULL';
        throw err;
      }
      const callTimeout =
        callOpts &&
        (callOpts.queueTimeoutMs === 0 || callOpts.queueTimeoutMs === Number.POSITIVE_INFINITY)
          ? 0
          : callOpts && posNum(callOpts.queueTimeoutMs, 0)
            ? Math.min(3600000, callOpts.queueTimeoutMs)
            : queueTimeoutMs;
      await new Promise((resolve, reject) => {
        const waiter = { settled: false, timer: null, grant: null, fail: null };
        waiter.grant = () => {
          if (waiter.settled) return false;
          waiter.settled = true;
          if (waiter.timer) clearTimeout(waiter.timer);
          resolve();
          return true;
        };
        waiter.fail = (err) => {
          if (waiter.settled) return false;
          waiter.settled = true;
          if (waiter.timer) clearTimeout(waiter.timer);
          reject(err);
          return true;
        };
        if (callTimeout > 0) {
          waiter.timer = setTimeout(() => {
            const err = new Error('bulkhead-queue-timeout');
            err.code = 'BULKHEAD_QUEUE_TIMEOUT';
            waiter.fail(err);
          }, callTimeout);
          if (callTimeout > 5000 && waiter.timer && typeof waiter.timer.unref === 'function')
            waiter.timer.unref(); /* DH2034D16-ZIL04 длинная очередь (турниры 90 с) не держит процесс при выходе; короткий таймер — ближайшая работа, ref честен */
        }
        queue.push(waiter);
      });
    } else {
      running++;
    }
    try {
      if (gen !== generation) {
        /* DH1914D16-ZHF02 reset после grant, до запуска: задача прежнего поколения не выполняется */
        const err = new Error('bulkhead-reset');
        err.code = 'BULKHEAD_RESET';
        throw err;
      }
      return await fn();
    } finally {
      /* DH2006D16-ZHZ01 задача прежнего поколения слот уже не держит:
         reset его освободил, её завершение не грантит и не уводит
         running в минус. */
      if (gen === generation) {
        let granted = false;
        while (queueHead < queue.length) {
          const next = queue[queueHead++];
          if (next.grant()) {
            granted = true;
            break;
          }
        }
        if (queueHead > 1024 && queueHead * 2 >= queue.length) {
          queue.splice(0, queueHead);
          queueHead = 0;
        }
        if (!granted) running--;
      }
    }
  }
  function reset() {
    generation++; /* DH1914D16-ZHF02 выданные grant-ы прежнего поколения проверят поколение перед запуском */
    const err = new Error('bulkhead-reset');
    err.code = 'BULKHEAD_RESET';
    for (let i = queueHead; i < queue.length; i++) queue[i].fail(err);
    queue.length = 0;
    queueHead = 0;
    running = 0; /* DH2006D16-ZHZ01 зависшая running-задача прежнего поколения очередь нового не блокирует */
  }
  return { exec, running: () => running, queued: queuedCount, reset };
}

// Timeout одной операции: поздний результат не воскрешает вызывающего
// (Promise.race с честной ошибкой ETIMEDOUT; отмена — дело самой операции).
async function withTimeout(fn, timeoutMs) {
  const ms = Math.min(600000, posNum(timeoutMs, 10000));
  let timer = null;
  try {
    return await Promise.race([
      (async () => fn())(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error('timeout');
          err.code = 'ETIMEDOUT';
          reject(err);
        }, ms);
        if (ms > 5000 && timer && typeof timer.unref === 'function')
          timer.unref(); /* DH2034D16-ZIL04 длинный timeout не держит процесс; короткий — ближайшая работа */
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// DH0944D16-ZAC01/ZAC03: единый main-реестр поколений копирования и
// дедлайн записи в буфер для всех main-поверхностей (меню, карточки,
// виджет, клавиатура). Поздняя запись после дедлайна не затирает более
// новую копию: последнее успешное копирование восстанавливается.
// Renderer/тост регистрируют успешные копии через IPC copy-registry,
// смена аккаунта/ротация OBS-токена сбрасывают lastText.
function copyRegistry230() {
  if (!globalThis.__bsCopyRegMain230)
    globalThis.__bsCopyRegMain230 = { gen: 0, lastGen: 0, lastText: null, lastAt: 0 };
  return globalThis.__bsCopyRegMain230;
}
const COPY_REG_TEXT_CAP230 = 1000000; /* ПDH0144D17-ZLW02 кап хранения реестра: до него копия восстанавливается целиком, сверх — честная oversize-метка вместо молчаливой потери */
function noteExternalCopy230(text, owner) {
  if (typeof text !== 'string' || !text) return false;
  const reg = copyRegistry230();
  reg.gen += 1;
  reg.lastGen = reg.gen;
  const keep230 = text.length <= COPY_REG_TEXT_CAP230; /* ПDH0144D17-ZLW02 */
  reg.lastText = keep230 ? text : null;
  reg.lastKind = 'text'; /* DH1119D16-ZBO03 реестр хранит копию любого вида */
  reg.lastPayload = keep230 ? text : null; /* DH1119D16-ZBO03 + ПDH0144D17-ZLW02 */
  reg.lastOversize = !keep230; /* ПDH0144D17-ZLW02 */
  reg.lastUnknown = false; /* ПDH0144D17-ZLW06 */
  reg.lastOwner = typeof owner === 'string' ? owner : null; /* DH1009D16-ZAR02 владелец записи */
  reg.lastAt = Date.now();
  return true;
}
function noteExternalUnknownCopy230(owner) {
  /* ПDH0144D17-ZLW06: нативное копирование без доступного текста (пароль,
     картинка, выделение вне страницы) — поколение отмечается, сам секрет
     в реестр не кладётся; поздняя программная запись его не затирает молча. */
  const reg = copyRegistry230();
  reg.gen += 1;
  reg.lastGen = reg.gen;
  reg.lastText = null;
  reg.lastKind = 'unknown';
  reg.lastPayload = null;
  reg.lastOversize = false;
  reg.lastUnknown = true;
  reg.lastOwner = typeof owner === 'string' ? owner : null;
  reg.lastAt = Date.now();
  return true;
}
function restoreLatestCopy230(clipboard) {
  /* DH1119D16-ZBO03 последняя копия любого вида: текст, картинка, ClipboardItem-набор.
     ПDH0144D17-ZLW03: асинхронная запись набора буфера дожидается вызывающим:
     при промисе возвращается промис честного исхода, отказ не теряется
     необработанным отказом при ложном синхронном true; синхронная запись
     по-прежнему отвечает синхронно true/false. */
  const reg = copyRegistry230();
  if (!clipboard) return false;
  const settle230 = (r) =>
    r && typeof r.then === 'function'
      ? r.then(
          () => true,
          () => false,
        )
      : true;
  try {
    if (reg.lastUnknown || reg.lastOversize) {
      /* ПDH0144D17-ZLW02/ZLW06: саму копию реестр не хранит (сверх капа
         или нативная без текста) — устаревшая поздняя запись убирается
         из буфера, а не остаётся молча вместо последней копии. */
      if (typeof clipboard.clear === 'function') return settle230(clipboard.clear());
      if (typeof clipboard.writeText === 'function') return settle230(clipboard.writeText(''));
      return false;
    }
    if (reg.lastKind === 'text' && reg.lastText && typeof clipboard.writeText === 'function') {
      return settle230(clipboard.writeText(reg.lastText));
    } /* DH1119D16-ZBO03 */
    if (
      reg.lastKind === 'image' &&
      reg.lastPayload != null &&
      typeof clipboard.writeImage === 'function'
    ) {
      return settle230(clipboard.writeImage(reg.lastPayload));
    } /* DH1119D16-ZBO03 */
    if (
      reg.lastKind === 'write' &&
      reg.lastPayload != null &&
      typeof clipboard.write === 'function'
    ) {
      return settle230(clipboard.write(reg.lastPayload));
    } /* DH1119D16-ZBO03 */
  } catch (_e) {
    return false;
  }
  return false;
}
function copyResetSince230(since) {
  // П23CR232: сброс реестра (ротация токена OBS, смена аккаунта, явная
  // очистка) после начала копирования окна — локальный реестр окна
  // прежнюю копию не восстанавливает, main называет сброс поименно.
  const reg = copyRegistry230();
  return typeof since === 'number' && typeof reg.resetAt === 'number' && reg.resetAt > since;
}
function restoreCopy230(text, since, clipboard) {
  // DH1009D16-ZAR02: позднее копирование узкого окна не получает чужой
  // lastText — main сам возвращает в буфер более новую копию.
  const reg = copyRegistry230();
  if (!reg.lastKind) {
    // П23CR232: после сброса восстанавливать нечего — устаревшая поздняя
    // запись убирается из буфера, старая ссылка OBS не возвращается.
    if (!copyResetSince230(since) || !clipboard) return false;
    try {
      const settleReset232 = (r) =>
        r && typeof r.then === 'function'
          ? r.then(
              () => true,
              () => false,
            )
          : true;
      if (typeof clipboard.clear === 'function') return settleReset232(clipboard.clear());
      if (typeof clipboard.writeText === 'function') return settleReset232(clipboard.writeText(''));
    } catch (_e) {
      return false;
    }
    return false;
  }
  if (reg.lastKind === 'text' && reg.lastText === text)
    return false; /* DH1119D16-ZBO03 картинка новее позднего текста — восстанавливается картинка */
  if (!(typeof since === 'number' && reg.lastAt > since)) return false;
  return restoreLatestCopy230(clipboard); /* DH1119D16-ZBO03 */
}
function latestCopy230() {
  const reg = copyRegistry230();
  return {
    gen: reg.gen,
    lastGen: reg.lastGen,
    lastText: reg.lastText,
    lastKind: reg.lastKind || null,
    lastOversize: reg.lastOversize === true /* ПDH0144D17-ZLW02 */,
    lastUnknown: reg.lastUnknown === true /* ПDH0144D17-ZLW06 */,
    lastAt: reg.lastAt,
    resetAt: typeof reg.resetAt === 'number' ? reg.resetAt : 0 /* П23CR232 */,
  }; /* DH1119D16-ZBO03 вид последней копии назван, сама картинка наружу не выдаётся */
}
function resetCopyRegistry230() {
  const reg = copyRegistry230();
  reg.gen += 1;
  reg.lastGen = reg.gen;
  reg.lastText = null;
  reg.lastKind = null; /* DH1119D16-ZBO03 сброс чистит и картинку прежнего аккаунта */
  reg.lastPayload = null; /* DH1119D16-ZBO03 */
  reg.lastOversize = false; /* ПDH0144D17-ZLW02 */
  reg.lastUnknown = false; /* ПDH0144D17-ZLW06 */
  reg.lastOwner = null;
  reg.lastAt = Date.now();
  reg.resetAt = reg.lastAt; /* П23CR232 поколение сброса для окон */
}
async function writeClipboard230(clipboard, kind, payload, opts) {
  const o = opts || {};
  const deadlineMs = Math.min(10000, posNum(o.deadlineMs, kind === 'text' ? 350 : 1500));
  if (kind === 'text' && (typeof payload !== 'string' || !payload)) {
    const err = new Error('copy-empty');
    err.code = 'COPY_EMPTY';
    throw err;
  }
  const reg = copyRegistry230();
  const gen = ++reg.gen;
  const fn =
    kind === 'text'
      ? () => clipboard.writeText(payload)
      : kind === 'image'
        ? () => clipboard.writeImage(payload)
        : () => clipboard.write(payload);
  let timer = null;
  let timedOut = false;
  const record230 = () => {
    reg.lastGen = gen;
    reg.lastKind = kind;
    const keepPayload230 =
      kind !== 'text' ||
      payload.length <=
        COPY_REG_TEXT_CAP230; /* DH2229D16-ZJV06 + ПDH0144D17-ZLW02 кап хранения 1 млн: копия до него восстанавливается, сверх — oversize-метка и очистка устаревшей записи */
    reg.lastPayload = keepPayload230 ? payload : null;
    reg.lastText = kind === 'text' && keepPayload230 ? payload : null;
    reg.lastOversize = kind === 'text' && !keepPayload230; /* ПDH0144D17-ZLW02 */
    reg.lastUnknown = false; /* ПDH0144D17-ZLW06 */
    reg.lastOwner = null;
    reg.lastAt = Date.now();
  }; /* DH1119D16-ZBO03 успешная копия любого вида — последняя в реестре */
  const write = Promise.resolve().then(fn);
  let restorePromise230 =
    null; /* DH1914D16-ZHF01 вызывающий дожидается восстановления, буфер при возврате уже честный */
  write.then(
    () => {
      if (reg.lastGen > gen) {
        /* DH1914D16-ZHF01 поздняя запись в пределах дедлайна тоже не затирает более новую копию или сброс реестра */
        if (!(reg.lastKind === kind && reg.lastPayload === payload)) {
          const restoreStale230 = async (attempt) => {
            /* DH1914D16-ZHF01 восстановление повторяется, если за время него появилась ещё новее копия */
            const seenGen = reg.lastGen;
            let restored = false;
            /* DH2034D16-ZIL03: race-таймер восстановления снимается в
               finally и не держит процесс, как основной таймер записи. */
            const raceDeadlineZIL03 = async (fn230) => {
              let raceTimer230 = null;
              try {
                return await Promise.race([
                  Promise.resolve().then(fn230),
                  new Promise((r) => {
                    raceTimer230 = setTimeout(() => r(false), deadlineMs);
                    if (raceTimer230 && typeof raceTimer230.unref === 'function')
                      raceTimer230.unref();
                  }),
                ]);
              } finally {
                if (raceTimer230) clearTimeout(raceTimer230);
              }
            };
            try {
              restored = await raceDeadlineZIL03(() => restoreLatestCopy230(clipboard));
            } catch (_e) {
              restored = false;
            }
            if (!restored && !reg.lastKind) {
              /* DH1914D16-ZHF01 сброс реестра: прежний текст из буфера убирается, восстанавливать нечего */
              try {
                const clear230 =
                  clipboard && typeof clipboard.clear === 'function'
                    ? () => clipboard.clear()
                    : clipboard && typeof clipboard.writeText === 'function'
                      ? () => clipboard.writeText('')
                      : null; /* DH1914D16-ZHF01 */
                if (clear230)
                  await raceDeadlineZIL03(clear230); /* DH1914D16-ZHF01 + DH2034D16-ZIL03 */
              } catch (_e) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                /* буфер недоступен — реестр уже честно пуст */
              }
            }
            if (
              reg.lastGen > seenGen &&
              attempt < 3 &&
              !(reg.lastKind === kind && reg.lastPayload === payload)
            )
              return restoreStale230(attempt + 1); /* DH1914D16-ZHF01 */
            return undefined;
          };
          restorePromise230 = restoreStale230(0).catch((_e) => {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }); /* DH1914D16-ZHF01 */
        }
      } else if (timedOut) record230(); /* DH1119D16-ZBO03 */
    },
    () => {},
  );
  try {
    await Promise.race([
      write,
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          const err = new Error('clipboard-timeout');
          err.code = 'CLIPBOARD_TIMEOUT';
          reject(err);
        }, deadlineMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (restorePromise230) await restorePromise230; /* DH1914D16-ZHF01 */
  if (gen >= reg.lastGen) record230(); /* DH1119D16-ZBO03 */
  return true;
}

function median(sorted) {
  const n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}

// MAD+EWMA аномалии ряда (№306): минимум наблюдений, модифицированный
// z-score по медиане/MAD и EWMA-отклонение; точка аномальна, только если
// оба сигнала согласны (hold против одиночного шума). Не-числа ряда —
// пропуск наблюдения, не ноль. Возврат индексов аномалий исходного ряда.
function madEwmaAnomalies(series, opts) {
  const o = opts || {};
  const minObs = posInt(o.minObservations, 12, 10000);
  const zThreshold = posNum(o.zThreshold, 3.5);
  const alpha = Math.min(1, Math.max(0.01, posNum(o.alpha, 0.3)));
  const rows = (Array.isArray(series) ? series : [])
    .map((v, i) => ({ v: typeof v === 'number' && Number.isFinite(v) ? v : null, i }))
    .filter((r) => r.v != null);
  if (rows.length < minObs) return [];
  const values = rows.map((r) => r.v);
  const med = median(values.slice().sort((a, b) => a - b));
  const mad = median(values.map((v) => Math.abs(v - med)).sort((a, b) => a - b));
  if (!(mad > 0)) return [];
  let ewma = values[0];
  let ewmaVar = 0;
  const out = [];
  rows.forEach((r, idx) => {
    const z = (0.6745 * (r.v - med)) / mad;
    const dev = r.v - ewma;
    const sigma = Math.sqrt(ewmaVar);
    const ewmaHit = idx >= minObs && sigma > 0 && Math.abs(dev) > zThreshold * sigma;
    if (Math.abs(z) > zThreshold && ewmaHit) out.push(r.i);
    ewmaVar = (1 - alpha) * (ewmaVar + alpha * dev * dev);
    ewma = ewma + alpha * dev;
  });
  return out;
}

module.exports = {
  withRetry,
  createCircuitBreaker,
  createBulkhead,
  withTimeout,
  madEwmaAnomalies,
  safeClockMs,
  safeErrNum,
  copyRegistry230,
  noteExternalCopy230,
  noteExternalUnknownCopy230 /* ПDH0144D17-ZLW06 */,
  latestCopy230,
  resetCopyRegistry230,
  copyResetSince230 /* П23CR232 */,
  restoreCopy230,
  restoreLatestCopy230,
  writeClipboard230,
};
