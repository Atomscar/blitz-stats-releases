// ocr-utility-core.js — ядро OCR-утилиты (headroom-распил
// ocr-utility.js 600 строк ради запаса ≤560, 13 Dec 2026): валидация
// пути изображения, surrogate-safe обрезка, безопасное поле,
// clamp confidence и валидация ячейки геометрии дословно из
// ocr-utility.js, плюс IL18/IL19/IL23: bounded-очередь и строгий парсер таймаутов.
const { strictNum } = require('./strict-num230.js');
const path = require('node:path');
const fs = require('node:fs');
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff', '.webp', '.pnm'];
function imageMagicOk230(ext, head) {
  const b = (i) => head[i];
  if (ext === '.png')
    return (
      head.length >= 8 &&
      b(0) === 0x89 &&
      b(1) === 0x50 &&
      b(2) === 0x4e &&
      b(3) === 0x47 &&
      b(4) === 0x0d &&
      b(5) === 0x0a &&
      b(6) === 0x1a &&
      b(7) === 0x0a
    );
  if (ext === '.jpg' || ext === '.jpeg')
    return head.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  if (ext === '.bmp') return head.length >= 2 && b(0) === 0x42 && b(1) === 0x4d;
  if (ext === '.tif' || ext === '.tiff')
    return (
      head.length >= 4 &&
      ((b(0) === 0x49 && b(1) === 0x49 && b(2) === 0x2a && b(3) === 0) ||
        (b(0) === 0x4d && b(1) === 0x4d && b(2) === 0 && b(3) === 0x2a))
    );
  if (ext === '.webp')
    return (
      head.length >= 12 &&
      head.toString('latin1', 0, 4) === 'RIFF' &&
      head.toString('latin1', 8, 12) === 'WEBP'
    );
  if (ext === '.pnm')
    return (
      head.length >= 3 &&
      b(0) === 0x50 &&
      b(1) >= 0x31 &&
      b(1) <= 0x37 &&
      (b(2) === 0x20 || b(2) === 0x09 || b(2) === 0x0a || b(2) === 0x0d)
    );
  return false;
} /* ПDH0009D17-ZKV07 сигнатуры всех восьми форматов */
function validatedImagePath(msg) {
  // KJ-230 (KJ19): бросающий getter imagePath — невозможное, честный
  // null; обычный битый путь по-прежнему throw (контракт KJ18).
  let rawIn;
  try {
    rawIn = msg == null ? undefined : msg.imagePath;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return null;
  }
  const raw = typeof rawIn === 'string' ? rawIn : '';
  if (!raw || raw.length > 4096 || /\p{Cc}/u.test(raw)) throw new Error('ocr: нет imagePath');
  // KJ-230 (KJ18): без расширения — не картинка, не «неизвестно».
  if (!IMAGE_EXTS.includes(path.extname(raw).toLowerCase()))
    throw new Error('ocr: неподдерживаемый тип изображения');
  const resolved = path.resolve(__dirname, raw);
  let stat = null;
  let realExt230 = '';
  try {
    stat = fs.statSync(resolved);
    // KJ-230 (KJ18): symlink .png на файл без расширения/не картинку —
    // тип судим по реальному файлу, не по имени ссылки.
    realExt230 = path.extname(fs.realpathSync(resolved)).toLowerCase();
    if (!IMAGE_EXTS.includes(realExt230)) throw new Error('ocr: неподдерживаемый тип изображения');
  } catch (e) {
    stat = null;
    if (e && /неподдерживаемый/.test(e.message)) throw e;
    throw new Error('ocr: файл изображения не найден'); // JR08: и относительный
  }
  // LE29-230: ноль байт — не картинка, а не «пустой OCR».
  if (stat && (!stat.isFile() || stat.size === 0 || stat.size > 64 * 1024 * 1024))
    throw new Error('ocr: файл изображения слишком большой или не файл');
  const head230 = Buffer.alloc(16);
  let headLen230 = 0;
  try {
    const fd230 = fs.openSync(resolved, 'r');
    try {
      headLen230 = fs.readSync(fd230, head230, 0, 16, 0);
    } finally {
      fs.closeSync(fd230);
    }
  } catch (_e) {
    throw new Error('ocr: файл изображения не найден');
  }
  if (!imageMagicOk230(realExt230, head230.subarray(0, headLen230)))
    throw new Error(
      'ocr: неподдерживаемый тип изображения',
    ); /* ПDH0009D17-ZKV07 текст .png в воркер не уезжает */
  return resolved;
}
const MAX_CELL_COORD = 16384;
// GH11: обрезка не делит суррогатную пару (одинокий суррогат в IPC).
function sliceSafe(s, max) {
  // LE27-230: отрицательный/нечисловой max — пусто, а не срез с конца.
  if (typeof s !== 'string' || typeof max !== 'number' || !Number.isFinite(max) || max <= 0)
    return '';
  let out = s.slice(0, Math.floor(max));
  const code = out.charCodeAt(out.length - 1);
  if (code >= 0xd800 && code <= 0xdbff) out = out.slice(0, -1);
  // LE28-230: одинокий суррогат в любом месте (не только хвост
  // среза) в IPC не уходит — GH11-контракт на всю строку.
  if (typeof out.isWellFormed === 'function' && out.isWellFormed()) return out;
  let clean = '';
  for (let i = 0; i < out.length; i++) {
    const c = out.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = out.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        clean += out[i] + out[i + 1];
        i++;
      }
    } else if (c < 0xdc00 || c > 0xdfff) clean += out[i];
  }
  return clean;
}
function safeField(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}
// DM04-230+П28KV28-KX12: confidence tesseract — 0..100; 9999/-500
// не факт и не кламп в максимум/минимум: битое значение — null, как
// digitWordConfidence отвергает >100, а не полная уверенность.
function clampConfidence(v) {
  return Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}
function validCell(cell) {
  if (!cell || typeof cell !== 'object') return null;
  // KJ-230 (KJ19): бросающие getter'ы ячейки — null, не throw.
  const x = strictNum(safeField(cell, 'x'));
  const y = strictNum(safeField(cell, 'y'));
  const w = strictNum(safeField(cell, 'w'));
  const h = strictNum(safeField(cell, 'h'));
  if (x == null || y == null || w == null || h == null) return null;
  if (x < 0 || y < 0 || w <= 0 || h <= 0) return null;
  if (x > MAX_CELL_COORD || y > MAX_CELL_COORD || w > MAX_CELL_COORD || h > MAX_CELL_COORD)
    return null;
  // KJ-230 (KJ20): ячейка шире/выше кадра захвата 1920x1200 невозможна,
  // даже если площадь влезает (16384x126); начало — внутри кадра.
  if (w > 1920 || h > 1200 || x >= 1920 || y >= 1200 || x + w > 1920 || y + h > 1200) return null; // П28MG28-MG08 сырые края, не округлённые
  // LE26-230: ячейка за краем кадра — invalid, а не тихий clamp
  // в чужой регион (OCR читал не то, что просили).
  const left = Math.round(x);
  const top = Math.round(y);
  const width = Math.round(w);
  const height = Math.round(h);
  if (width < 1 || height < 1) return null;
  if (left + width > 1920 || top + height > 1200) return null;
  // LE25-230: площадь капится тем же кадром 1920x1200, что и края
  // (раньше 1920x1080 резал полный кадр 1920x1200).
  if (width * height > 1920 * 1200) return null;
  return {
    left: left,
    top: top,
    width: width,
    height: height,
  };
}
// IP11/IL23-230: единый строгий парсер таймаутов: число или строка
// вида 100 / 1.5e2 (без hex, знака минус, .5, 5.), длина строки
// капится, значение капится OCR-бюджетом; явный 0 — «не ждать»,
// заданный мусор — полный бюджет, отсутствие — fallback.
function parseTimeoutMs(raw, fallback, capMs) {
  // LU10-230: неконечный/отрицательный capMs не даёт NaN-таймер
  // (Node: 1 мс + TimeoutNaNWarning): валидное значение капится
  // пределом таймера, мусор — fallback/предел, а не NaN.
  const TIMER_MAX = 2147483647;
  const cap = Number.isFinite(capMs) && capMs >= 0 ? Math.min(capMs, TIMER_MAX) : null;
  const fbOk = fallback == null || (Number.isFinite(fallback) && fallback >= 0);
  // П28KH28-KP06: fallback капится тем же capMs, что заданное значение.
  if (raw === undefined || raw === null)
    return fbOk && fallback != null
      ? Math.min(fallback, cap != null ? cap : TIMER_MAX)
      : fbOk
        ? fallback
        : cap != null
          ? cap
          : TIMER_MAX;
  let num = null;
  if (typeof raw === 'number') num = raw;
  else if (typeof raw === 'string' && raw.length <= 32) {
    const text = raw.trim();
    if (/^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text)) num = Number(text);
  }
  if (num != null && Number.isFinite(num) && num >= 0)
    return Math.min(num, cap != null ? cap : TIMER_MAX);
  return cap != null ? cap : fbOk && fallback != null ? Math.min(fallback, TIMER_MAX) : TIMER_MAX;
}
function createOcrQueue(maxEntries, timeoutCapMs, hookCapOptMs) {
  // LU11-230: 0<maxEntries<1 — минимум 1, а не мёртвая очередь с
  // лимитом 0, где каждая задача отклоняется queue full.
  const queueLimit =
    Number.isFinite(maxEntries) && maxEntries > 0
      ? Math.min(1024, Math.max(1, Math.floor(maxEntries)))
      : 32; // ПPERF230: кап очереди — замыкания не копятся без предела
  // Последовательная очередь (IL18/IL19-230): явный список вместо
  // цепочки промисов — отмена/queue-таймаут реально снимают ожидающего,
  // размер ограничен, а exec-таймаут OCR-задачи сначала терминирует
  // воркер и только потом запускает следующую (не параллельно на том же
  // воркере, а на пересозданном). Задача без onExecTimeout держит слот
  // до реального завершения (IP01: чужой ресурс не гоняем).
  const hookCapMs =
    Number.isFinite(hookCapOptMs) && hookCapOptMs > 0
      ? Math.min(5000, Math.max(50, hookCapOptMs))
      : 1000; // ПPERF230: терминация воркера — 1 с, не вечность
  const waiting = [];
  const idleWaiters = [];
  let idlePromise = null; // ПPERF230: whenIdle коалесцируется в один промис
  let activeEntry = null;
  let pumpScheduled = false;
  // methods36-D M13c: отмена и коалесценция по ключу запроса. Повторный
  // запрос с тем же ключом, пока первый ждёт в очереди, присоединяется
  // к нему (не встаёт за зомби); cancel(key) снимает ожидающий запрос
  // до старта — воркер его не выполняет, вызывающий получает отказ.
  const pendingByKey = new Map(); // key -> Set<entry>
  function forgetKey(entry) {
    if (!entry.key) return;
    const set = pendingByKey.get(entry.key);
    if (set) {
      set.delete(entry);
      if (!set.size) pendingByKey.delete(entry.key);
    }
  }
  function notifyIdle() {
    if (activeEntry || waiting.length) return;
    idlePromise = null;
    while (idleWaiters.length) idleWaiters.shift()();
  }
  function whenQueueIdle() {
    if (!activeEntry && !waiting.length) return Promise.resolve();
    if (!idlePromise) idlePromise = new Promise((resolve) => idleWaiters.push(resolve));
    return idlePromise;
  }
  function schedulePump() {
    if (pumpScheduled) return;
    pumpScheduled = true;
    queueMicrotask(() => {
      pumpScheduled = false;
      pumpQueue();
    });
  }
  function releaseActive(entry) {
    if (activeEntry === entry) activeEntry = null;
    schedulePump();
    notifyIdle();
  }
  function settleTask(entry, ok, value) {
    clearTimeout(entry.execTimer);
    clearTimeout(entry.queueTimer);
    if (!entry.callerSettled) {
      entry.callerSettled = true;
      if (ok) entry.resolve(value);
      else entry.reject(value);
    }
    // Во время терминации воркера слот держит onExecTimeout, не зомби.
    if (!entry.releasing) releaseActive(entry);
  }
  function onExecTimeout(entry) {
    if (entry.callerSettled || activeEntry !== entry) return;
    entry.callerSettled = true;
    if (!entry.onExecTimeout) {
      entry.reject(new Error('ocr timeout')); // слот — до реального конца
      return;
    }
    entry.releasing = true;
    entry.reject(new Error('ocr timeout'));
    // IP01/IP02-230: следующая задача не стартует, пока recognize реально
    // не завершился, и воркер не терминируется посреди полёта. Ждём
    // реальный settle с капом 1 с (зависший воркер не держит очередь
    // вечно), только потом хук терминации отравленного воркера.
    const grace = new Promise((resolve) => {
      const timer = setTimeout(resolve, 1000);
      if (timer && typeof timer.unref === 'function') timer.unref();
    });
    Promise.race([entry.taskPromise || Promise.resolve(), grace])
      .catch((_e) => {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      })
      .then(() => {
        // ПPERF230: зависший хук терминации не держит очередь вечно —
        // кап 5 с, дальше слот освобождается, воркер пересоздастся.
        let hookTimer = null;
        const hookCap = new Promise((resolve) => {
          hookTimer = setTimeout(resolve, hookCapMs);
          if (hookTimer && typeof hookTimer.unref === 'function') hookTimer.unref();
        });
        let hookPromise;
        try {
          hookPromise = Promise.resolve(entry.onExecTimeout());
        } catch (e) {
          hookPromise = Promise.reject(e);
        }
        return Promise.race([hookPromise, hookCap]).finally(() => clearTimeout(hookTimer));
      })
      .catch((_e) => {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      })
      .then(
        () => releaseActive(entry),
        () => releaseActive(entry),
      );
  }
  function pumpQueue() {
    if (activeEntry || !waiting.length) {
      notifyIdle();
      return;
    }
    const entry = waiting.shift();
    activeEntry = entry;
    entry.started = true;
    forgetKey(entry);
    clearTimeout(entry.queueTimer);
    if (entry.execTimeoutMs != null)
      entry.execTimer = setTimeout(() => onExecTimeout(entry), entry.execTimeoutMs);
    let result;
    try {
      result = entry.task();
    } catch (e) {
      settleTask(entry, false, e);
      return;
    }
    entry.taskPromise = Promise.resolve(result);
    entry.taskPromise.then(
      (v) => settleTask(entry, true, v),
      (e) => settleTask(entry, false, e),
    );
  }
  function removeWaiting(entry) {
    const idx = waiting.indexOf(entry);
    if (idx >= 0) waiting.splice(idx, 1);
  }
  function enqueue(task, opts) {
    const keyRaw = safeField(opts, 'key');
    let key = null;
    try {
      key = keyRaw != null && String(keyRaw) !== '' ? String(keyRaw) : null;
    } catch (_e) {
      key = null;
    }
    // DM06/GH10/GH15/HP17-230: дедлайн ожидания в очереди (см. parseTimeoutMs).
    const queueTimeoutMs = parseTimeoutMs(safeField(opts, 'queueTimeoutMs'), 25, timeoutCapMs);
    const execTimeoutMs = parseTimeoutMs(safeField(opts, 'execTimeoutMs'), null, timeoutCapMs);
    const hook = safeField(opts, 'onExecTimeout');
    // ПCV7-230: коалесценция только той же самой задачи; другая задача с
    // тем же ключом не теряется молча — встаёт в очередь второй.
    if (key && pendingByKey.has(key)) {
      for (const e of pendingByKey.get(key)) {
        if (e.task === task && !e.cancelled) return e.promise;
      }
    }
    // IL18-230: bounded queue — флуд за блокером отклоняется сразу,
    // а не копит тысячи замыканий до queue-таймаута.
    if (waiting.length + (activeEntry ? 1 : 0) >= queueLimit)
      return Promise.reject(new Error('ocr queue full'));
    const entry = {
      task: task,
      key: key,
      cancelled: false,
      started: false,
      callerSettled: false,
      releasing: false,
      execTimeoutMs: execTimeoutMs,
      onExecTimeout: typeof hook === 'function' ? hook : null,
      queueTimer: null,
      execTimer: null,
      promise: null,
      resolve: null,
      reject: null,
    };
    entry.promise = new Promise((resolve, reject) => {
      entry.resolve = resolve;
      entry.reject = reject;
    });
    waiting.push(entry);
    if (key) {
      if (!pendingByKey.has(key)) pendingByKey.set(key, new Set());
      pendingByKey.get(key).add(entry);
    }
    // Дедлайн — только на ожидание старта: протухшая в очереди задача
    // честно отклоняется, снимается из списка и не выполняется позже.
    entry.queueTimer = setTimeout(() => {
      if (entry.started || entry.callerSettled) return;
      entry.cancelled = true;
      entry.callerSettled = true;
      removeWaiting(entry);
      forgetKey(entry);
      entry.reject(new Error('ocr timeout'));
      notifyIdle();
    }, queueTimeoutMs);
    schedulePump();
    return entry.promise;
  }
  function cancelQueued(key) {
    // DM05-230: cancel(null)/cancel('') не снимает чужую задачу.
    // IP10-230: cancel тотален: бросающий toString — false, не throw.
    let keyStr;
    try {
      if (key == null || String(key) === '') return false;
      keyStr = String(key);
    } catch (_e) {
      return false;
    }
    const set = pendingByKey.get(keyStr);
    if (!set?.size) return false;
    let any = false;
    for (const entry of [...set]) {
      if (entry.started) continue;
      entry.cancelled = true;
      entry.callerSettled = true;
      clearTimeout(entry.queueTimer);
      removeWaiting(entry);
      entry.reject(new Error('ocr cancelled'));
      any = true;
    }
    pendingByKey.delete(keyStr);
    notifyIdle();
    return any;
  }
  return { enqueue: enqueue, cancel: cancelQueued, whenIdle: whenQueueIdle };
}
module.exports = {
  validatedImagePath: validatedImagePath,
  sliceSafe: sliceSafe,
  safeField: safeField,
  clampConfidence: clampConfidence,
  validCell: validCell,
  parseTimeoutMs: parseTimeoutMs,
  createOcrQueue: createOcrQueue,
};
