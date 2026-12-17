// Blitz Stats 2.3.0, пакет «Скорость реплеев 33,5с → бюджет 12с».
//
// Пул воркеров импорта реплеев + ленивый stream-fill. Главный
// процесс только раздаёт файлы и принимает записи: inflate,
// protobuf, досье знаков и поток боя считаются в worker_threads
// (replay-worker230.js, asarUnpack), окно не морозится, а на
// многоядерном ПК импорт идёт настоящим параллелизмом, а не
// конкуренцией async-задач на одном потоке.
//
// Бюджет: импорт = fast-режим (meta + battle_results, знаки уже
// здесь), data.wotreplay распаковывается фоном после импорта
// (fillStreams) и дописывается в ленту — качество то же, ожидание
// пользователя в разы меньше. Уже импортированные файлы
// пропускаются по SHA-256 до парсинга (knownHashes).
//
// Честный fallback: воркер не стартовал/умер (asar, слабый ПК,
// запрет потоков) — тот же разбор в главном процессе пулом
// конкуренции 4, результат идентичен, факт fallback виден в
// возвращаемом stats, а не прячется.
//
// Дозаполнение stream после прерывания (закрыли приложение до
// конца fill) — replay-stream230.js поверх fillStreams отсюда.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WorkerHandlers = require('./replay-worker230.js');
const Source = require('./replay-source230.js'); // П28MU28-MU04 basename на границе

const MAX_WORKERS = 8;
const IDLE_TERMINATE_MS = 60000;

function safeGet(obj, key) {
  try {
    return obj == null ? undefined : obj[key];
  } catch (_e) {
    return undefined;
  }
}
const canonHashZKD = (v) =>
  typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v)
    ? v.toLowerCase()
    : null; /* DH2306D16-ZKD04 хэш любого регистра — один канон */
function canonKnownZKD(raw) {
  const out = new Set();
  const add = (v) => {
    const h = canonHashZKD(v);
    if (h) out.add(h);
  };
  if (raw instanceof Set) {
    try {
      for (const v of raw) add(v);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  } else if (Array.isArray(raw)) {
    const len = safeGet(raw, 'length');
    const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, 1000000) : 0;
    for (let i = 0; i < n; i++) add(safeGet(raw, i));
  }
  return out;
} /* DH2306D16-ZKD04 */
function safeListZKD(arr) {
  if (!Array.isArray(arr)) return [];
  const len = safeGet(arr, 'length');
  const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, 100000) : 0;
  const out = [];
  for (let i = 0; i < n; i++) out.push(safeGet(arr, i));
  return out;
} /* DH2306D16-ZKD06 геттер индекса — свой слот */
function workerCount(opts) {
  const workers = safeGet(opts, 'workers'); // JR30: бросающий getter — авто
  if (Number.isInteger(workers) && workers >= 0) return Math.min(MAX_WORKERS, workers);
  let cores = 2;
  try {
    cores = os.availableParallelism();
  } catch (e) {
    console.error('[replay-import] availableParallelism: ' + e?.message);
  }
  // Слабый ПК (2 ядра): 1 воркер, главное окно отзывчиво. Потолок 8:
  // дальше упираемся в диск/память, а не в CPU.
  return Math.max(1, Math.min(MAX_WORKERS, cores - 1));
}

function workerPath() {
  const local = path.join(__dirname, 'replay-worker230.js');
  const unpacked = local.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  try {
    if (unpacked !== local && fs.existsSync(unpacked)) return unpacked;
  } catch (e) {
    console.error('[replay-import] проверка unpacked-воркера: ' + e?.message);
  }
  return local;
}

// Один пул на процесс, батчи сериализуются цепочкой: knownHashes
// воркера не должны пересекаться между двумя импортами.
let pool = null;
let batchChain = Promise.resolve();
let pendingBatches = 0;
const MAX_PENDING_BATCHES = 16; // ПPERF230: FIFO капится, буферы не копятся без предела
function enqueueBatch(run) {
  if (pendingBatches >= MAX_PENDING_BATCHES) {
    const err = new Error('replay import queue full');
    err.code = 'REPLAY_QUEUE_FULL';
    return Promise.reject(err);
  }
  pendingBatches++;
  const p = batchChain.then(run, run);
  batchChain = p.then(
    () => {
      pendingBatches--;
    },
    () => {
      pendingBatches--;
    },
  );
  return p;
}
let idleTimer = null;
let poolShutdown = false; // JB18-230: shutdown sticky (quit-race)
const TASK_TIMEOUT_MS = 60000; // JB17-230: зависший parser не вешает batchChain

function spawnWorker() {
  const { Worker } = require('node:worker_threads');
  const w = new Worker(workerPath());
  const rec = { w, busy: false, dead: false, pending: null };
  w.on('message', (msg) => {
    const p = rec.pending;
    // JB17b-230: ответ верифицируется по id задачи; чужая/поздняя
    // весть не решает чужую задачу и не сбрасывает pending.
    if (!p || !msg || msg.id !== p.id) return;
    rec.pending = null;
    rec.busy = false;
    if (p.timer) clearTimeout(p.timer);
    if (msg && typeof msg === 'object') msg.__fromWorker = true; // ПPERF230
    p.resolve(msg);
  });
  const die = (err) => {
    if (rec.dead) return;
    rec.dead = true;
    const p = rec.pending;
    rec.pending = null;
    rec.busy = false;
    if (p?.timer) clearTimeout(p.timer);
    if (p) p.reject(err instanceof Error ? err : new Error(String(err)));
  };
  w.on('error', die);
  w.on('exit', (code) => {
    if (code !== 0) die(new Error('replay worker exit ' + code));
    // JB17c-230: exit 0 с pending — reject задачи, не вечный hang lane.
    else die(new Error('replay worker exit 0'));
  });
  // Без unref: ожидание батча — единственная работа процесса, unref
  // дал бы event loop опустеть и импорт молча оборвался бы. Пул
  // гасится idle-таймером и shutdownPool.
  return rec;
}

function ensurePool(count) {
  if (poolShutdown) return []; // JB18-230: после shutdown пул не встаёт сам
  if (!pool) pool = [];
  pool = pool.filter((r) => !r.dead);
  while (pool.length < count) pool.push(spawnWorker());
  // JB12-230: workers уважаются и вниз — используем подмножество пула,
  // лишние воркеры не получают задач (и init-hash'ей) этого батча.
  return pool.slice(0, count);
}

function scheduleIdleTerminate() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const old = pool;
    pool = null;
    idleTimer = null;
    if (old) {
      for (const rec of old) {
        rec.w.terminate().catch((e) => {
          console.error('[replay-import] terminate воркера: ' + e?.message);
        });
      }
    }
  }, IDLE_TERMINATE_MS);
  if (typeof idleTimer.unref === 'function') idleTimer.unref();
}

function runOnWorker(rec, msg, transfer, timeoutMs) {
  return new Promise((resolve, reject) => {
    rec.busy = true;
    // JB17-230: timeout задачи — зависший воркер убивается, задача
    // честно пересчитывается fallback'ом в lane, batchChain живёт.
    const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : TASK_TIMEOUT_MS;
    const timer = setTimeout(() => {
      if (rec.pending && rec.pending.id === msg.id) {
        rec.pending = null;
        rec.busy = false;
        rec.dead = true;
        rec.w.terminate().catch((e) => {
          console.error('[replay-import] terminate зависшего воркера: ' + e?.message);
        });
        reject(new Error('replay worker task timeout'));
      }
    }, limit);
    rec.pending = { id: msg.id, resolve, reject, timer };
    try {
      rec.w.postMessage(msg, transfer);
    } catch (e) {
      clearTimeout(timer);
      rec.busy = false;
      rec.pending = null;
      reject(e);
    }
  });
}

// Задачи [{msg, transfer, fallback}] -> результаты в исходном
// порядке. Упавший воркер не теряет задачу: она честно
// пересчитывается fallback-ом в главном процессе.
async function runTasks(tasks, opts) {
  // JB18-230: idle-terminate прошлого батча не убивает пул в середине
  // текущего (batch >60 с после предыдущего).
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const stats = { workers: 0, fallback: 0 };
  const results = new Array(tasks.length);
  const count = workerCount(opts);
  let workers = [];
  const poolAlive = pool?.some((r) => !r.dead);
  if (count > 0 && (tasks.length > 1 || poolAlive)) {
    try {
      workers = ensurePool(Math.min(count, tasks.length));
      stats.workers = workers.length;
      const known = opts && Array.isArray(opts.knownHashes) ? opts.knownHashes : [];
      for (const rec of workers) rec.w.postMessage({ type: 'init', knownHashes: known });
    } catch (e) {
      console.error('[replay-import] пул воркеров не стартовал, fallback: ' + e?.message);
      workers = [];
      stats.workers = 0;
    }
  }
  let next = 0;
  const lane = async (rec) => {
    while (next < tasks.length) {
      const i = next++;
      const task = tasks[i];
      // JB13/JB16-230: задача без msg (битый item/дубль батча) — только
      // её собственный результат, хорошие файлы батча не теряются.
      if (rec && !rec.dead && task.msg) {
        try {
          results[i] = await runOnWorker(
            rec,
            task.msg,
            task.transfer,
            safeGet(opts, 'taskTimeoutMs'),
          );
          continue;
        } catch (e) {
          console.error('[replay-import] воркер упал на задаче, fallback: ' + e?.message);
        }
      }
      stats.fallback++;
      try {
        results[i] = await task.fallback();
      } catch (e) {
        // JB13-230: упавший fallback одной задачи не губит весь batch.
        console.error('[replay-import] fallback задачи упал: ' + e?.message);
        results[i] = {
          ok: false,
          name: task.msg ? task.msg.name || null : null,
          hash: null,
          stub: null,
          stream: null,
          warnings: ['stream-parse-failed'],
          error: Source.scrubSecretText(String(e?.message)).slice(0, 500), // П28MU28-MU05
        };
      }
    }
  };
  const lanes = workers.length ? workers.map((rec) => lane(rec)) : [lane(null)];
  // Fallback без воркеров — конкуренция 4 async-задач, как раньше:
  // inflate sync блокирует поток, но чтение/ожидание перекрываются.
  if (!workers.length && tasks.length > 1) {
    for (let k = 1; k < Math.min(4, tasks.length); k++) lanes.push(lane(null));
  }
  await Promise.all(lanes);
  if (pool?.length) scheduleIdleTerminate();
  return { results, stats };
}

function toArrayBuffer(buffer) {
  if (buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength) {
    return buffer.buffer;
  }
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

// Быстрый импорт пачки: items [{name, buffer}], knownHashes —
// Set/Array SHA-256 уже импортированных. Результат на файл:
// {ok,name,hash,entry|stub,error,skippedKnown,streamPending,buffer}
// buffer возвращается для ленивого fillStreams (transfer туда-обратно).
function parseBatchFast(items, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const list = safeListZKD(items); /* DH2306D16-ZKD06 */
  // JR31: knownHashes не Set/Array — пустой набор, не синхронный throw.
  const knownRaw = safeGet(o, 'knownHashes');
  const known = canonKnownZKD(knownRaw); /* DH2306D16-ZKD04 */
  const run = async () => {
    // JB13-230: битый item — свой ok:false, не весь batch.
    // ПPERF230: синхронный SHA-256 всей пачки в main убран (113 файлов /
    // 85 МБ = ~95 мс блока event loop); дубликат внутри батча помечается
    // skippedKnown по hash из результата воркера ниже.
    const tasks = list.map((item, i) => {
      let buffer = null;
      try {
        const raw = item && typeof item === 'object' ? item.buffer : undefined;
        buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      } catch (_e) {
        buffer = null;
      }
      let name = null;
      try {
        name = Source.safeReplayBaseName(item && typeof item === 'object' ? item.name : null);
      } catch (_e) {
        name = null; // П25CS-QH10: бросающий геттер — свой ok:false ниже
      }
      if (!buffer) {
        return {
          msg: null,
          transfer: [],
          fallback: async () => ({
            ok: false,
            name: name || null,
            hash: null,
            stub: null,
            error: 'нет данных файла реплея',
          }),
        };
      }
      const ab = toArrayBuffer(buffer);
      return {
        msg: { id: i, mode: 'fast', name: name, buffer: ab },
        transfer: [], // clone, не transfer: fallback при смерти воркера нужен живой буфер
        fallback: async () => {
          const r = await WorkerHandlers.handleFast(buffer, name, known);
          return Object.assign({ buffer: toArrayBuffer(buffer) }, r);
        },
      };
    });
    const { results, stats } = await runTasks(tasks, {
      workers: safeGet(o, 'workers'),
      knownHashes: Array.from(known),
    });
    const seenHashes = new Set();
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      // ПPERF230: дубликат hash внутри батча — skippedKnown, как раньше
      // синхронный дедуп, но без хэширования в main.
      if (r && r.ok && r.hash && !r.skippedKnown) {
        // AE: дубль битого файла — не skippedKnown
        if (seenHashes.has(canonHashZKD(r.hash) || r.hash)) {
          r.skippedKnown = true;
          r.entry = null;
          r.stub = null;
          r.streamPending = false; /* DH2306D16-ZKD05 дубль без записи не заявляет ожидание stream */
        } else seenHashes.add(canonHashZKD(r.hash) || r.hash); /* DH2306D16-ZKD04 */
      }
      // JR32: возвращаемый буфер — копия, мутация не трогает вход
      // вызывающего; буфер воркера уже изолирован structured clone —
      // вторая копия 85 МБ пачки не нужна (ПPERF230).
      if (r?.buffer && !r.__fromWorker)
        r.buffer = Buffer.from(
          r.buffer instanceof ArrayBuffer ? new Uint8Array(r.buffer) : r.buffer,
        );
      if (r) delete r.__fromWorker;
      if (r && r.name == null) {
        try {
          r.name = Source.safeReplayBaseName(list[i]?.name);
        } catch (_e) {
          r.name = null; // П25CS-QH10
        }
      }
      // Путь источника нужен дозаполнению stream после рестарта:
      // вызывающий кладёт его в карту источников, не в ленту.
      if (r) {
        try {
          r.path =
            list[i] && typeof list[i].path === 'string' && list[i].path ? list[i].path : null;
        } catch (_e) {
          r.path = null; // П25CS-QH10: бросающий геттер path — тот же класс
        }
      }
    }
    return { results, stats };
  };
  return enqueueBatch(run);
}

// Ленивый поток боя для уже импортированных записей:
// jobs [{arenaId, buffer, players, ownerName}] -> [{arenaId,
// stream, warnings}] в том же порядке. Фоновая работа: вызывающий
// не обязан ждать её ради ответа пользователю.
function fillStreams(jobs, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const list = safeListZKD(jobs); /* DH2306D16-ZKD06 */
  const run = async () => {
    const tasks = list.map((job, i) => {
      // JB13c-230: битый job — свой stream:null+warning, не весь fill.
      let buffer = null;
      try {
        const raw = job && typeof job === 'object' ? job.buffer : undefined;
        buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      } catch (_e) {
        buffer = null;
      }
      if (!buffer) {
        return {
          msg: null,
          transfer: [],
          fallback: async () => ({
            ok: false,
            stream: null,
            warnings: ['stream-parse-failed'],
          }),
        };
      }
      const ab = toArrayBuffer(buffer);
      // П28MU28-MU09: состав капится до structured clone в воркер.
      const playersRaw = safeGet(job, 'players');
      const players = safeListZKD(playersRaw).slice(
        0,
        64,
      ); /* DH2306D16-ZKD06 бросающий геттер players — свой job, не весь fill */
      const ownerRaw = safeGet(job, 'ownerName');
      const ownerName =
        typeof ownerRaw === 'string' && ownerRaw.length <= 64
          ? ownerRaw
          : null; /* DH2306D16-ZKD06 */
      return {
        msg: { id: i, mode: 'stream', buffer: ab, players, ownerName },
        transfer: [],
        fallback: async () => WorkerHandlers.handleStream(buffer, players, ownerName),
      };
    });
    const { results, stats } = await runTasks(tasks, {
      workers: safeGet(o, 'workers'),
      knownHashes: [],
    });
    return {
      results: results.map((r, i) => ({
        arenaId:
          safeGet(list[i], 'arenaId') != null
            ? safeGet(list[i], 'arenaId')
            : null /* DH2306D16-ZKD06 */,
        hash:
          typeof safeGet(list[i], 'hash') === 'string'
            ? canonHashZKD(safeGet(list[i], 'hash')) || safeGet(list[i], 'hash')
            : null /* DH2306D16-ZKD04/ZKD06 */,
        stream: r && r.stream !== undefined ? r.stream : null,
        warnings: r && Array.isArray(r.warnings) ? r.warnings : ['stream-parse-failed'],
      })),
      stats,
    };
  };
  return enqueueBatch(run);
}

async function shutdownPool() {
  poolShutdown = true; // JB18-230: sticky — quit-race не воскрешает пул
  const old = pool;
  pool = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  if (old) await Promise.all(old.map((rec) => rec.w.terminate()));
}

// П23S-BD02/BD09: одна очередь на все точки входа импорта и очистки
// (drop, диалог, вотчер, argv): параллельные импорты от одного снимка
// ленты теряли бои, clear во время импорта воскресал; state —
// inFlight/cancelRequested для прогресса и отмены.
function createWorkQueue(opts) {
  // DH2219-PT03: кап длины очереди — замыкания повторных импортов с
  // буферами не копятся без предела за блокером; сверх капа честный
  // отказ queue-full (вотчер вернёт файлы в retry, UI покажет ошибку).
  const maxPending =
    opts && Number.isSafeInteger(opts.maxPending) && opts.maxPending > 0 ? opts.maxPending : 32;
  let chain = Promise.resolve();
  let pending = 0;
  let nextId = 0; /* DH1914D16-ZHF05 каждая работа очереди — своя запись с видом и отменой, не общий флаг */
  const entries =
    new Set(); /* DH1914D16-ZHF05 незавершённые записи: импорт и очистка различаются */
  const state = { inFlight: false, cancelRequested: false };
  function enqueue(run, opts) {
    if (pending >= maxPending) {
      const err = new Error('queue-full: очередь импорта реплеев переполнена');
      err.code = 'queue-full';
      return Promise.reject(err);
    }
    pending += 1;
    const entry = {
      id: ++nextId,
      kind: opts && typeof opts.kind === 'string' ? opts.kind : null,
      started: false,
      cancelled: false,
    }; /* DH1914D16-ZHF05 */
    entries.add(entry);
    const start = () => {
      entry.started = true;
      return run(entry);
    }; /* DH1914D16-ZHF05 работа видит свою запись и её отмену */
    const result = chain.then(start, start);
    chain = result.then(
      () => {
        pending -= 1;
        entries.delete(entry);
      },
      () => {
        pending -= 1;
        entries.delete(entry);
      },
    );
    return result;
  }
  function cancelQueued(kind) {
    let cancelled = 0;
    for (const entry of entries) {
      /* DH1914D16-ZHF05 отменяются все стоящие работы этого вида, будущие и чужие виды не трогаются */
      if (!entry.started && entry.kind === kind && !entry.cancelled) {
        entry.cancelled = true;
        cancelled += 1;
      }
    }
    return cancelled;
  }
  function pendingCount(kind) {
    if (kind === undefined) return pending;
    let count = 0;
    for (const entry of entries) if (entry.kind === kind) count += 1; /* DH1914D16-ZHF05 */
    return count;
  }
  return { enqueue, state, pendingCount, cancelQueued, maxPending }; /* DH1914D16-ZHF05 */
}

// П23S-BD03/BD04/BD05: единый импорт по путям (drop, диалог, argv,
// open-file): асинхронный скан и чтение с таймаутом на ресурс
// (синхронные stat/readFileSync на мёртвом UNC вешали main), обрезанное
// сверх лимита считается в ignored. deps: {fs, path, collectAsync,
// importReplays, note}.
function createPathImporter(deps) {
  const d = deps || {};
  async function readReplayFileAsync(p) {
    const withTimeout = (promise) => {
      let t =
        null; /* DH1334D16-ZDL08 таймер снимается после чтения, процесс не живёт лишние 30 с */
      return Promise.race([
        promise,
        new Promise((_resolve, reject) => {
          t = setTimeout(() => reject(new Error('replay read timeout')), 30000);
          if (t && typeof t.unref === 'function') t.unref();
        }),
      ]).finally(() => clearTimeout(t));
    };
    const st = await withTimeout(d.fs.promises.stat(p));
    if (!st.isFile() || st.size > 64 * 1024 * 1024) throw new Error('replay too large/not file');
    const buf = await withTimeout(d.fs.promises.readFile(p));
    // DH1814-MQ07: кап по фактической длине — файл мог вырасти после stat.
    if (!buf || typeof buf.length !== 'number' || buf.length > 64 * 1024 * 1024)
      throw new Error('replay too large/not file');
    return buf;
  }
  async function importReplayFilesList(filePaths) {
    const unreadable = [];
    async function* replayFiles() {
      for (const p of filePaths) {
        try {
          yield { buffer: await readReplayFileAsync(p), name: d.path.basename(p), path: p };
        } catch (e) {
          if (typeof d.note === 'function') d.note(e);
          unreadable.push(d.path.basename(p));
        }
      }
    }
    const res = await d.importReplays(replayFiles(), { total: filePaths.length });
    if (unreadable.length) {
      res.failed = (res.failed || 0) + unreadable.length;
      res.failedNames = (res.failedNames || []).concat(unreadable);
    }
    return res;
  }
  async function importReplayPathsList(paths) {
    // DH1814-MQ10: ведущий пробел в имени файла легален — путь не
    // обрезаем, пустые отсекаем только проверкой.
    const all = (Array.isArray(paths) ? paths : []).filter(
      (x) => typeof x === 'string' && x.trim() && x.length <= 4096,
    );
    const clean = all.slice(0, 1000);
    const excess = all.length - clean.length;
    const collected = await d.collectAsync(clean, d.fs);
    if (!collected.files.length) {
      return {
        ok: false,
        added: 0,
        skipped: 0,
        failed: 0,
        ignored: collected.ignored + excess,
        truncatedDirs: collected.truncatedDirs || 0,
        message: 'Среди перетащенного нет файлов .wotbreplay.',
      };
    }
    const res = await importReplayFilesList(collected.files);
    res.ignored = collected.ignored + excess;
    res.truncatedDirs = collected.truncatedDirs || 0;
    return res;
  }
  return { importReplayFilesList, importReplayPathsList, readReplayFileAsync };
}

// JB19-230: экспорты заморожены, как ipc-модули.
module.exports = Object.freeze({
  parseBatchFast,
  fillStreams,
  workerCount,
  shutdownPool,
  MAX_WORKERS,
  createPathImporter, // П23S-BD03/BD04/BD05
  createWorkQueue, // П23S-BD02/BD09
});
