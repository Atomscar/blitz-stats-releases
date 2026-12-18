// atomic-write.js — атомарная запись файлов Blitz Stats (2.2.7, пакет 5а; ПАТ 2.2.8: полная запись по bytesWritten, fallback без потери
// tmp, синхронные ретраи без блокирующей паузы, широкая чистка stale tmp, восстановление из tmp при старте). Чистый модуль без Electron: fs
// инжектится (в main — настоящий fs, в diagnostics/server-license — deps.fs, в тестах — обёртки с EPERM). Зачем: прямая перезапись
// store.json (truncate + write) при падении или потере питания посреди записи оставляла обрезанный файл, а без fsync NTFS при потере
// питания могла обнулить и store.json, и .bak (глубокий анализ 12 Dec 2026 02:06). Паттерн write-file-atomic без новой зависимости: 1)
// пишем во временный файл В ТОЙ ЖЕ папке (<path>.tmp-<pid>-<seq>) ЦЕЛИКОМ: writeSync вправе записать меньше буфера, поэтому цикл по
// возвращённому числу байт до конца (ПАТ, находка 09:06 №1); 2) fsync временного файла (данные реально на диске); 3) rename поверх целевого
// — на Windows Node/libuv делает MoveFileEx с REPLACE_EXISTING: замена существующего ЗАКРЫТОГО файла работает штатно (store.json никто не
// держит открытым, single-instance lock); 4) при EPERM/EBUSY/EACCES (антивирус/индексатор держит файл) — ретраи rename, затем честный
// fallback на прямую запись с уведомлением через opts.onFallback (не молча). Синхронный путь НЕ спит между ретраями (ПАТ №3: Atomics.wait
// фризил main до ~300 мс на каждое сохранение); ожидание с паузой — только асинхронный путь (setTimeout, event loop свободен). tmp при
// fallback удаляется ТОЛЬКО после успешной прямой записи и её fsync (ПАТ №2): если прямая запись тоже упала, tmp с целыми новыми данными
// остаётся для восстановления при старте (recoverStaleTmpSync), а не теряется; 5) best-effort fsync папки (POSIX; на Windows открытие папки
// для fsync не поддерживается — ошибка игнорируется). Итог: целевой файл в любой момент — либо старая версия целиком, либо новая целиком;
// обрезанной половины не бывает. Временный файл после kill посреди записи может остаться — при следующем старте сначала
// recoverStaleTmpSync() (если целевой файл потерян/бит, а tmp целый), затем pruneStaleTmpSync() чистит все stale tmp атомарных писателей в
// папке (store, .bak, очередь диагностики и т.п.; single-instance lock гарантирует, что живых писателей в этот момент нет).

const path = require('node:path');
// Распил порция 22 + headroom ≤560 (2.3.0): хелперы, stale-tmp/ карантин и sync-fallback — в atomic-write-core.js дословно.
const {
  tmpPathFor,
  modeOf,
  sanitizeRetries,
  isRetryableRenameError,
  toBuffer,
  writeAllSync,
  writeAllAsync,
  fsyncDirSync,
  fsyncDirAsync,
  assertFallbackTargetSync,
  assertFallbackTargetAsync,
  fallbackWriteSync,
  unlinkQuietSync,
  pruneQuarantineSync,
  pruneStaleTmpSync,
  recoverStaleTmpSync,
  snapshotOpts,
  resolveSymlinkTargetSync, // ПDH0144D16-TD06
  resolveSymlinkTargetAsync,
} = require('./atomic-write-core.js');

// Синхронная атомарная запись. data — string|Buffer. opts: { retries=3, mode=0o600, onFallback(err), onSyncRetryWait(ms) } retryDelayMs в синхронном пути НЕ
// применяется: спать в main нельзя (ПАТ №3), ретраи rename идут сразу; кому нужна пауза — async-версия. Бросает только если не удалось ни
// атомарно, ни fallback'ом; при провале fallback tmp с новыми данными сохранён (ПАТ №2).
function assertFilePath(filePath) {
  // EK14-230: null/число/путь с NUL — ошибка до создания tmp в CWD.
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0')) {
    const e = new TypeError('atomic-write: filePath должен быть непустой строкой');
    e.code = 'bad-path';
    throw e;
  }
}
// NM2238-C F2: реестр поколений: sync-запись во время pending async помечает async устаревшим и сохраняет свой буфер для отката, если
// поздний async rename всё же приземлится поверх.
const syncGenByPath = new Map();
const pendingAsyncByPath = new Map();
const lastSyncWhilePending = new Map();
// П31ZLW-ZLW01/ZLW02: pending-записи async регистрируются синхронно
// в момент вызова, до resolve симлинка; sync-запись помечает запись,
// даже если async ещё не знает разрешённый путь (алиас-симлинк
// разрешается тем же fs, что у sync-писателя).
const pendingEntriesZLW = new Set();
const MAX_SYNC_GEN_PATHS = 512; // ПAJ-CQ01: реестр поколений капирован
function noteSyncWrite(filePath, buf, fsImpl) {
  const key = canonPathKey(filePath);
  const gen = (syncGenByPath.get(key) || 0) + 1;
  syncGenByPath.delete(key); // LRU: свежий путь — в конец
  if (syncGenByPath.size >= MAX_SYNC_GEN_PATHS) {
    // Вытесняем старые, но не пути с pending async: их поколение
    // ещё нужно для отката позднего rename (NM2238-C).
    for (const oldKey of syncGenByPath.keys()) {
      if (syncGenByPath.size < MAX_SYNC_GEN_PATHS) break;
      if (!pendingAsyncByPath.get(oldKey)) syncGenByPath.delete(oldKey);
    }
  }
  syncGenByPath.set(key, gen);
  if (pendingAsyncByPath.get(key)) lastSyncWhilePending.set(key, Buffer.from(buf));
  for (const entry of pendingEntriesZLW) {
    if (entry.key === key || entry.resolvedKey === key) {
      entry.syncBuf = Buffer.from(buf);
      continue;
    }
    if (fsImpl && entry.resolvedKey == null) {
      try {
        if (canonPathKey(resolveSymlinkTargetSync(fsImpl, entry.originalPath)) === key)
          entry.syncBuf = Buffer.from(buf);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
}
// П26DJ-RZ03: единый канонический ключ реестров: на Windows регистр,
// хвостовые точки/пробелы сегментов и ADS — тот же файл (как delta-opts).
// П31ZLW-ZLW15: Windows-семантика — только на Windows или для явного
// drive-пути. На case-sensitive томе (Linux/WSL/NTFS с чувствительным
// каталогом) a.json и A.json — разные файлы, ключ их не склеивает.
function canonPathKey(filePath) {
  const raw = String(filePath);
  const winSemantics = process.platform === 'win32' || /^[A-Za-z]:[\\/]/.test(raw);
  if (!winSemantics) return path.resolve(raw);
  let s = path.resolve(raw).replace(/\\/g, '/');
  s = s.replace(/^([A-Za-z]:)(?![/])/, '$1/');
  const drive = /^[A-Za-z]:/.test(s) ? s.slice(0, 2) : '';
  const rest = drive ? s.slice(2) : s;
  const segs = rest.split('/').map((seg, i, arr) => {
    let x = seg.replace(/[. ]+$/, '');
    if (i === arr.length - 1) x = x.split(':')[0].replace(/[. ]+$/, '');
    return x;
  });
  return (drive + segs.join('/')).toLowerCase();
}
// П31ZLW-ZLW04: бросающий геттер opts — честный отказ до записи,
// а не молча отключённый seqGuard/дефолтный mode.
function assertOptsOkZLW(o) {
  if (o?.__getterError) {
    const e = new TypeError(
      'atomic-write: opts.' + o.__getterError + ' недоступен (геттер бросил)',
    );
    e.code = 'bad-opts';
    throw e;
  }
}
// П31ZLW-ZLW06: rename не заменяет молча FIFO/сокет/устройство/каталог
// обычным файлом (fallback и recover это уже отклоняли). Симлинк сюда
// не попадает: цель разрешена resolveSymlinkTarget* до записи.
function assertRenameTargetSyncZLW(fsImpl, filePath) {
  if (!fsImpl || typeof fsImpl.lstatSync !== 'function') return;
  let st;
  try {
    st = fsImpl.lstatSync(filePath);
  } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw e;
  }
  if (st && !st.isFile() && !st.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой путь — не обычный файл, rename запрещён');
    e.code = 'EINVAL';
    throw e;
  }
}
async function assertRenameTargetAsyncZLW(fsPromises, filePath) {
  if (!fsPromises || typeof fsPromises.lstat !== 'function') return;
  let st;
  try {
    st = await fsPromises.lstat(filePath);
  } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw e;
  }
  if (st && !st.isFile() && !st.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой путь — не обычный файл, rename запрещён');
    e.code = 'EINVAL';
    throw e;
  }
}
function writeAtomicSync(fsImpl, filePath, data, opts) {
  assertFilePath(filePath);
  const o = snapshotOpts(opts);
  assertOptsOkZLW(o); // П31ZLW-ZLW04 до любой записи
  filePath = resolveSymlinkTargetSync(fsImpl, filePath); // ПDH0144D16-TD06 ссылка сохраняется, пишется цель
  assertRenameTargetSyncZLW(fsImpl, filePath); // П31ZLW-ZLW06 FIFO/сокет не заменяем
  const retries = sanitizeRetries(o.retries);
  const buf = toBuffer(data);
  let tmp = tmpPathFor(filePath);
  let fd = null;
  let tmpCreated = false;
  try {
    // 'wx' = O_CREAT|O_EXCL: существующий файл/симлинк не открываем.
    for (let i = 0; ; i++) {
      try {
        fd = fsImpl.openSync(tmp, 'wx', modeOf(o));
        tmpCreated = true;
        break;
      } catch (e) {
        if (e && e.code === 'EEXIST' && i < 5) {
          tmp = tmpPathFor(filePath);
          continue;
        }
        throw e;
      }
    }
    // IB12-230: mode форсится fchmod, umask 777 не делает файл 000.
    if (typeof fsImpl.fchmodSync === 'function') fsImpl.fchmodSync(fd, modeOf(o));
    // П26EL-VB06: инжектированный fs без writeSync (memFs тестов/
    // экспорта лицензии) пишет в собственный только что созданный
    // tmp через writeFileSync; реальный fs всегда имеет writeSync.
    if (typeof fsImpl.writeSync === 'function') writeAllSync(fsImpl, fd, buf);
    else if (typeof fsImpl.writeFileSync === 'function') fsImpl.writeFileSync(tmp, buf);
    else throw new TypeError('atomic-write: fs без writeSync и writeFileSync');
    fsImpl.fsyncSync(fd);
    fsImpl.closeSync(fd);
    fd = null;
  } catch (e) {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (_e2) {
        // Первичная ошибка записи важнее ошибки закрытия.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
      }
    }
    // Запись tmp не завершилась — tmp заведомо неполный, целевой файл не тронут; неполный tmp удаляем, чтобы не принять его за целый.
    // ПAP-230: удаляем только tmp, созданный нами: при EEXIST по подсаженному имени чужой файл не трогаем.
    if (tmpCreated) unlinkQuietSync(fsImpl, tmp);
    throw e;
  }
  // methods36-D M35b: seqGuard проверяется НЕПОСРЕДСТВЕННО перед rename (и перед fallback-записью): устаревший снимок не приземляется
  // поверх свежего синхронного сброса.
  const seqGuardOk = () => {
    if (typeof o.seqGuard !== 'function') return true;
    try {
      return !!o.seqGuard();
    } catch (_e) {
      return false;
    }
  };
  let lastErr = null;
  let renameAttempts = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (!seqGuardOk()) {
      unlinkQuietSync(fsImpl, tmp);
      return { atomic: false, aborted: true, attempts: renameAttempts };
    }
    try {
      assertRenameTargetSyncZLW(fsImpl, filePath); // П31ZLW-ZLW06 подмена цели во время записи tmp
      renameAttempts += 1;
      fsImpl.renameSync(tmp, filePath);
      fsyncDirSync(fsImpl, filePath);
      noteSyncWrite(filePath, buf, fsImpl);
      return { atomic: true, attempts: renameAttempts }; // FQ08-230
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      // Без паузы: синхронный sleep блокирует UI и тик 1 с (ПАТ №3).
      // Ф56R: шов только сообщает запрошенное ожидание ретрая (0 мс) и
      // поведение не меняет: тест меряет число/длительности пауз, а не
      // wall-clock всей записи (fsync под нагрузкой CI дал ложные 130 мс
      // при нулевом сне, unit #81). Возврат сна обязан обновить это
      // значение — тогда тест краснеет детерминированно.
      if (typeof o.onSyncRetryWait === 'function') {
        try {
          o.onSyncRetryWait(0);
        } catch (_e) {
          // Наблюдатель не должен ломать саму запись.
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    }
  }
  // Rename не прошёл (файл держит антивирус и т.п.): честный fallback — прямая запись, как до 2.2.7, но с уведомлением вызывающего и с
  // сохранением tmp до подтверждённого успеха (ПАТ №2): краш/ошибка в любой точке fallback оставляет целую копию новых данных в tmp.
  // EK15-230: guard до уведомления — о несостоявшемся fallback не врём.
  if (!seqGuardOk()) {
    unlinkQuietSync(fsImpl, tmp);
    return { atomic: false, aborted: true, attempts: renameAttempts };
  }
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (_e) {
      // Уведомление не должно ломать саму запись.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  if (!seqGuardOk()) {
    unlinkQuietSync(fsImpl, tmp);
    return { atomic: false, aborted: true, attempts: renameAttempts };
  }
  let fallbackSt;
  try {
    fallbackSt = assertFallbackTargetSync(fsImpl, filePath);
  } catch (e) {
    // IB10-230: assert отклонил цель (симлинк/FIFO) — tmp не копим: recover такую цель всё равно не установит.
    unlinkQuietSync(fsImpl, tmp);
    throw e;
  }
  const fsyncError = fallbackWriteSync(fsImpl, filePath, buf, o, fallbackSt);
  if (!fsyncError) unlinkQuietSync(fsImpl, tmp);
  fsyncDirSync(fsImpl, filePath);
  // ПAP-230: attempts — фактическое число rename, не retries+1 при не-retryable ошибке (EXDEV останавливается на первой попытке).
  noteSyncWrite(filePath, buf, fsImpl);
  return {
    atomic: false,
    attempts: renameAttempts,
    fallbackError: lastErr,
    ...(fsyncError ? { fsyncError } : {}),
  };
}

// Асинхронная версия: fsPromises — fs.promises (или совместимый инжект). Паузы между ретраями — setTimeout: event loop и UI свободны.
// ПDO1-230: seqGuard проверялся перед await rename — await отдавал управление, новее запись ложилась в цель, затем старый rename её
// затирал. Защита в три слоя (только при seqGuard, прочие писатели не меняются): 1) сериализация guarded-записей одного файла в процессе
// (mutex): новее guarded-писатель ждёт, старый видит guard=false и уходит; 2) двухшаговый rename tmp -> staging -> цель с пере-проверкой
// guard между шагами: чужая/прямая запись во время первого rename не затирается; 3) hardlink-бэкап цели перед финальным rename (fallback —
// снимок readFile): guard упал во время финального rename/fallback — откат, но только если в цели всё ещё наш буфер (новее запись, уже
// лёгшая поверх, не трогаем).
const guardedWriteChains = new Map();
// П25DA-RE03: поколение асинхронного писателя по порядку вызовов и
// новейший приземлившийся буфер пути. Таймаут цепочки (200 мс) отпускает
// следующего писателя параллельно; устаревший rename, приземлившийся
// после нового, откатывается к новейшему буферу и отвечает aborted,
// а не успехом поверх новой записи.
const asyncLandedByPath = new Map();
// П31ZLW-ZLW01: глобальный счётчик вызовов — порядок задаётся моментом
// вызова, а не моментом завершения resolve/цепочки; сравнения
// приземлившихся писателей одного разрешённого пути корректны и для
// разных алиасов-симлинков одной цели.
let asyncCallSeqZLW = 0;
async function writeAtomicAsync(fsPromises, filePath, data, opts) {
  // П31ZLW-ZLW01/ZLW02/ZLW03: всё до первого await — синхронно в
  // момент вызова: снимок opts и буфера, поколение, pending, цепочка.
  // Медленный resolve симлинка больше не инвертирует порядок вызовов,
  // sync-flush во время resolve попадает в pending, мутация буфера
  // вызывающим после вызова запись не меняет.
  assertFilePath(filePath);
  const o = snapshotOpts(opts); // JO02-230: guard снимком, не flip-getter
  assertOptsOkZLW(o); // П31ZLW-ZLW04
  const buf = toBuffer(data); // П31ZLW-ZLW03 снимок в момент вызова
  const originalPath = filePath;
  const key = canonPathKey(filePath);
  asyncCallSeqZLW += 1;
  const asyncSeq = asyncCallSeqZLW;
  const genAtStart = syncGenByPath.get(key) || 0;
  const entry = { key, resolvedKey: null, originalPath, syncBuf: null };
  pendingEntriesZLW.add(entry);
  const pendingKeys = new Set([key]);
  pendingAsyncByPath.set(key, (pendingAsyncByPath.get(key) || 0) + 1);
  let pendingReleased = false;
  const releasePending = () => {
    if (pendingReleased) return;
    pendingReleased = true;
    pendingEntriesZLW.delete(entry);
    for (const k of pendingKeys) {
      const n = (pendingAsyncByPath.get(k) || 1) - 1;
      if (n <= 0) {
        pendingAsyncByPath.delete(k);
        lastSyncWhilePending.delete(k);
        asyncLandedByPath.delete(k); // П25DA-RE03: писателей не осталось
      } else pendingAsyncByPath.set(k, n);
    }
  };
  // П24BB-MF06: сериализация одного пути — для ВСЕХ асинхронных
  // писателей, не только guarded.
  const prev = guardedWriteChains.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((r) => {
    release = r;
  });
  const chain = prev.then(
    () => mine,
    () => mine,
  ); // ППЕРФ230: rejection предыдущего писателя не отравляет цепочку
  guardedWriteChains.set(key, chain);
  try {
    filePath = await resolveSymlinkTargetAsync(fsPromises, filePath); // ПDH0144D16-TD06
    const resolvedKey = canonPathKey(filePath);
    entry.resolvedKey = resolvedKey;
    let genAtResolve = genAtStart;
    if (resolvedKey !== key) {
      pendingKeys.add(resolvedKey);
      pendingAsyncByPath.set(resolvedKey, (pendingAsyncByPath.get(resolvedKey) || 0) + 1);
      genAtResolve = syncGenByPath.get(resolvedKey) || 0;
    }
    // JO05-230: зависший предыдущий guarded-писатель не отравляет цепочку навсегда: ждём ограниченно, дальше идём сами.
    await Promise.race([prev, new Promise((r) => setTimeout(r, 200).unref?.())]);
    return await writeAtomicAsyncRaw(fsPromises, filePath, buf, o, {
      genKey: resolvedKey,
      genAtStart: genAtResolve,
      releasePending,
      asyncSeq,
      entry,
    });
  } finally {
    releasePending();
    release();
    if (guardedWriteChains.get(key) === chain) guardedWriteChains.delete(key);
  }
}
async function writeAtomicAsyncRaw(fsPromises, filePath, data, opts, genCtx) {
  assertFilePath(filePath);
  const o = snapshotOpts(opts);
  assertOptsOkZLW(o); // П31ZLW-ZLW04
  const retries = sanitizeRetries(o.retries);
  // ПAP-230: пауза ретрая ограничена сверху — retryDelayMs=60000 не вешает асинхронную запись на минуту.
  const retryDelayMs =
    Number.isFinite(o.retryDelayMs) && o.retryDelayMs >= 0 ? Math.min(o.retryDelayMs, 1000) : 50;
  const buf = toBuffer(data);
  const { genKey, genAtStart, releasePending, asyncSeq, entry } = genCtx;
  // П31ZLW-ZLW02: sync-запись, приземлившаяся после нашего вызова
  // (в т.ч. во время resolve), новее нас — её буфер для отката.
  const syncSupersededBufZLW = () => {
    if (entry?.syncBuf) return entry.syncBuf;
    if ((syncGenByPath.get(genKey) || 0) !== genAtStart && lastSyncWhilePending.has(genKey))
      return lastSyncWhilePending.get(genKey);
    return null;
  };
  // DH2226D16-ZJQ02: откат к прежнему/новейшему буферу — тем же
  // атомарным путём (tmp в той же папке + fsync + rename), а не прямым
  // writeFile по цели: сбой посреди отката не обрезает целевой файл,
  // цель остаётся прежней версией целиком.
  const restoreAtomicAsync = async (restoreBuf) => {
    let restoreTmp = tmpPathFor(filePath);
    let restoreHandle = null;
    let restoreCreated = false;
    try {
      if (typeof fsPromises.open === 'function') {
        for (let i = 0; ; i++) {
          try {
            restoreHandle = await fsPromises.open(restoreTmp, 'wx', modeOf(o));
            restoreCreated = true;
            break;
          } catch (e) {
            if (e && e.code === 'EEXIST' && i < 5) {
              restoreTmp = tmpPathFor(filePath);
              continue;
            }
            throw e;
          }
        }
        if (typeof restoreHandle.chmod === 'function') await restoreHandle.chmod(modeOf(o));
        await writeAllAsync(restoreHandle, restoreBuf);
        await restoreHandle.sync();
        await restoreHandle.close();
        restoreHandle = null;
      } else if (typeof fsPromises.writeFile === 'function') {
        // Инжектированный fs без open: пишем в tmp, не в цель.
        for (let i = 0; ; i++) {
          try {
            await fsPromises.writeFile(restoreTmp, restoreBuf, { mode: modeOf(o), flag: 'wx' });
            restoreCreated = true;
            break;
          } catch (e) {
            if (e && e.code === 'EEXIST' && i < 5) {
              restoreTmp = tmpPathFor(filePath);
              continue;
            }
            throw e;
          }
        }
        if (typeof fsPromises.chmod === 'function') await fsPromises.chmod(restoreTmp, modeOf(o));
      } else {
        throw new TypeError('atomic-write: fs без open и writeFile');
      }
      await assertRenameTargetAsyncZLW(fsPromises, filePath); // П31ZLW-ZLW06
      await fsPromises.rename(restoreTmp, filePath);
      restoreCreated = false;
      await fsyncDirAsync(fsPromises, filePath);
    } catch (e) {
      if (restoreHandle) {
        try {
          await restoreHandle.close();
        } catch (_e2) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        }
      }
      if (restoreCreated) {
        try {
          await fsPromises.unlink(restoreTmp);
        } catch (_e2) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        }
      }
      throw e;
    }
  };
  // П25DA-RE03: наш буфер лёг в цель. Если новее писатель (большее
  // поколение) уже приземлялся, мы устарели: восстанавливаем новейший
  // буфер (цикл — если за время отката приземлился ещё новее) и
  // честно отвечаем aborted. Иначе фиксируем себя как новейшего.
  const settleAsyncLanded = async () => {
    let landed = asyncLandedByPath.get(genKey);
    if (!landed || landed.seq <= asyncSeq) {
      asyncLandedByPath.set(genKey, { seq: asyncSeq, buf: Buffer.from(buf) });
      return false;
    }
    let restoredSeq = 0;
    while (landed && landed.seq > asyncSeq && landed.seq !== restoredSeq) {
      restoredSeq = landed.seq;
      try {
        await restoreAtomicAsync(landed.buf);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      landed = asyncLandedByPath.get(genKey);
    }
    return true;
  };
  // NM2238-C F2: снимок цели на старте; если цель изменилась, пока мы писали tmp (поздний async .bak после sync-flush), наш буфер устарел и
  // rename откатывал бы точку восстановления — abort вместо затирания.
  let targetAtStart;
  try {
    const st = typeof fsPromises.stat === 'function' ? await fsPromises.stat(filePath) : null;
    targetAtStart = st ? { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size } : undefined;
  } catch (e) {
    targetAtStart = e && e.code === 'ENOENT' ? null : undefined;
    if (targetAtStart === undefined && globalThis.__blitzNoteSwallowed)
      globalThis.__blitzNoteSwallowed(e);
  }
  const targetChanged = async () => {
    if (targetAtStart === undefined || typeof fsPromises.stat !== 'function') return false;
    try {
      const st = await fsPromises.stat(filePath);
      return (
        !targetAtStart ||
        st.ino !== targetAtStart.ino ||
        st.mtimeMs !== targetAtStart.mtimeMs ||
        st.size !== targetAtStart.size
      );
    } catch (e) {
      if (e && e.code === 'ENOENT') return targetAtStart !== null;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return false;
    }
  };
  let tmp = tmpPathFor(filePath);
  let handle = null;
  let tmpCreated = false;
  try {
    if (typeof fsPromises.open === 'function') {
      for (let i = 0; ; i++) {
        try {
          handle = await fsPromises.open(tmp, 'wx', modeOf(o));
          tmpCreated = true;
          break;
        } catch (e) {
          if (e && e.code === 'EEXIST' && i < 5) {
            tmp = tmpPathFor(filePath);
            continue;
          }
          throw e;
        }
      }
      if (typeof handle.chmod === 'function') await handle.chmod(modeOf(o)); // IB12-230
      await writeAllAsync(handle, buf);
      await handle.sync();
      await handle.close();
      handle = null;
    } else if (typeof fsPromises.writeFile === 'function') {
      // П31ZLW-ZLW14: паритет с sync VB06 — инжектированный fs без
      // open пишет в собственный tmp через writeFile ('wx'), а не
      // падает «open is not a function» при доступных writeFile/rename.
      for (let i = 0; ; i++) {
        try {
          await fsPromises.writeFile(tmp, buf, { mode: modeOf(o), flag: 'wx' });
          tmpCreated = true;
          break;
        } catch (e) {
          if (e && e.code === 'EEXIST' && i < 5) {
            tmp = tmpPathFor(filePath);
            continue;
          }
          throw e;
        }
      }
      if (typeof fsPromises.chmod === 'function') await fsPromises.chmod(tmp, modeOf(o));
    } else {
      throw new TypeError('atomic-write: fs без open и writeFile');
    }
  } catch (e) {
    if (handle) {
      try {
        await handle.close();
      } catch (_e2) {
        // Первичная ошибка записи важнее ошибки закрытия.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
      }
    }
    // ПAP-230: как в sync — чужой файл по EEXIST-имени не удаляем.
    if (tmpCreated) {
      try {
        await fsPromises.unlink(tmp);
      } catch (_e2) {
        // Неполный tmp доберёт стартовая чистка.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
      }
    }
    throw e;
  }
  const hasGuard = typeof o.seqGuard === 'function';
  const seqGuardOk = () => {
    if (!hasGuard) return true;
    try {
      return !!o.seqGuard();
    } catch (_e) {
      return false;
    }
  };
  // ПDO1-230: состояние двухшагового rename и отката.
  let srcPath = tmp;
  let staged = false;
  const staging = tmpPathFor(filePath);
  let backupPath = null;
  let backupSnapshot = null;
  let targetAbsent = false;
  let backupTried = false;
  const unlinkQuiet = async (p) => {
    if (!p) return;
    try {
      await fsPromises.unlink(p);
    } catch (_e) {
      /* стартовая чистка */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const cleanupBackup = async () => {
    if (backupPath) await unlinkQuiet(backupPath);
    backupPath = null;
    backupSnapshot = null;
  };
  const abortGuarded = async (renameAttempts) => {
    await unlinkQuiet(srcPath);
    srcPath = null;
    await cleanupBackup();
    return { atomic: false, aborted: true, attempts: renameAttempts };
  };
  // П31ZLW-ZLW16: снимок отката капится 64 МиБ, как recover: размер
  // проверяется stat-ом ДО чтения, раздувшаяся цель целиком в память
  // не читается. Снимка нет — guarded fallback честно не пишет (FQ04).
  const readCappedSnapshotZLW = async () => {
    if (typeof fsPromises.stat === 'function') {
      const st = await fsPromises.stat(filePath);
      if (st && Number.isFinite(st.size) && st.size > 64 * 1024 * 1024) return null;
    }
    const current = await fsPromises.readFile(filePath);
    const snap = Buffer.isBuffer(current) ? current : Buffer.from(current);
    return snap.length > 64 * 1024 * 1024 ? null : snap;
  };
  const takeBackup = async () => {
    if (!hasGuard || backupTried) return;
    backupTried = true;
    if (typeof fsPromises.link === 'function') {
      const candidate = tmpPathFor(filePath);
      try {
        await fsPromises.link(filePath, candidate);
        backupPath = candidate;
        return;
      } catch (e) {
        if (e && e.code === 'ENOENT') {
          targetAbsent = true;
          return;
        }
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    if (typeof fsPromises.readFile === 'function') {
      try {
        backupSnapshot = await readCappedSnapshotZLW();
      } catch (e) {
        if (e && e.code === 'ENOENT') targetAbsent = true;
        else if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
  };
  // Откат после того, как наш буфер уже лёг в цель, а guard упал: восстанавливаем прежнее содержимое, только если в цели всё ещё наш буфер
  // (новее запись поверх не затираем). Снимок содержимого для fallback: hardlink-бэкап прямая запись (truncate того же inode) переписывает
  // вместе с целью.
  const takeBackupSnapshot = async () => {
    if (!hasGuard || backupSnapshot || targetAbsent) return;
    if (typeof fsPromises.readFile !== 'function') return;
    try {
      backupSnapshot = await readCappedSnapshotZLW(); // П31ZLW-ZLW16
    } catch (e) {
      if (e && e.code === 'ENOENT') targetAbsent = true;
      else if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  };
  const rollbackGuarded = async (preferSnapshot) => {
    if (typeof fsPromises.readFile !== 'function') {
      await cleanupBackup();
      return;
    }
    let current = null;
    try {
      // П31ZLW-ZLW16 sweep: цель размером не с наш буфер — не наша,
      // целиком не читаем (чужой раздувшийся файл не в память).
      if (typeof fsPromises.stat === 'function') {
        const st = await fsPromises.stat(filePath);
        if (st && Number.isFinite(st.size) && st.size !== buf.length) {
          await cleanupBackup();
          return;
        }
      }
      const raw = await fsPromises.readFile(filePath);
      current = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    if (!current?.equals(buf)) {
      await cleanupBackup();
      return;
    }
    try {
      if (preferSnapshot && backupSnapshot) {
        await restoreAtomicAsync(backupSnapshot);
      } else if (backupPath) {
        await fsPromises.rename(backupPath, filePath);
        backupPath = null;
      } else if (backupSnapshot) {
        await restoreAtomicAsync(backupSnapshot);
      } else if (targetAbsent) {
        await unlinkQuiet(filePath);
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    await cleanupBackup();
    await fsyncDirAsync(fsPromises, filePath);
  };
  let lastErr = null;
  let renameAttempts = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (!seqGuardOk()) return abortGuarded(renameAttempts);
    if (syncSupersededBufZLW()) return abortGuarded(renameAttempts); // П31ZLW-ZLW02
    if (await targetChanged()) return abortGuarded(renameAttempts);
    try {
      if (hasGuard && !staged) {
        renameAttempts += 1;
        await fsPromises.rename(srcPath, staging);
        srcPath = staging;
        staged = true;
        if (!seqGuardOk()) return abortGuarded(renameAttempts);
        await takeBackup();
        if (!seqGuardOk()) return abortGuarded(renameAttempts);
      }
      await assertRenameTargetAsyncZLW(fsPromises, filePath); // П31ZLW-ZLW06
      renameAttempts += 1;
      await fsPromises.rename(srcPath, filePath);
      srcPath = null;
      // NM2238-C F2: sync-запись успела, пока rename висел, — откат к её буферу, наш устаревший не остаётся в цели.
      const syncBufZLW = syncSupersededBufZLW();
      if (syncBufZLW) {
        try {
          await restoreAtomicAsync(syncBufZLW);
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
        await cleanupBackup();
        releasePending();
        return { atomic: false, aborted: true, attempts: renameAttempts };
      }
      if (hasGuard && !seqGuardOk()) {
        await rollbackGuarded();
        return { atomic: false, aborted: true, attempts: renameAttempts };
      }
      if (await settleAsyncLanded()) {
        await cleanupBackup();
        await fsyncDirAsync(fsPromises, filePath);
        return { atomic: false, aborted: true, attempts: renameAttempts };
      }
      await cleanupBackup();
      // ПAP-230: паритет со sync — fsync папки после rename.
      await fsyncDirAsync(fsPromises, filePath);
      return { atomic: true, attempts: renameAttempts }; // FQ08-230: фактические rename
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
    }
  }
  // EK15-230: guard до уведомления, как в sync.
  if (!seqGuardOk()) return abortGuarded(renameAttempts);
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (_e) {
      // Уведомление не должно ломать саму запись.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  // Как и в sync: tmp живёт до успешной прямой записи + fsync (ПАТ №2).
  if (!seqGuardOk()) return abortGuarded(renameAttempts);
  // FQ04-230: наш hardlink-бэкап из staged-фазы не должен провоцировать assertFallback на unlink цели (nlink>1): снимаем и пересоздадим
  // ниже.
  if (hasGuard && backupPath) {
    await cleanupBackup();
    backupTried = false;
  }
  let fallbackSt;
  try {
    fallbackSt = await assertFallbackTargetAsync(fsPromises, filePath);
  } catch (e) {
    await unlinkQuiet(srcPath); // IB10-230
    srcPath = null;
    throw e;
  }
  // ПDO1-230: бэкап и пере-проверка guard непосредственно перед прямой записью; guard упал во время writeFile — откат ниже.
  await takeBackup();
  await takeBackupSnapshot();
  if (!seqGuardOk()) return abortGuarded(renameAttempts);
  if (syncSupersededBufZLW()) return abortGuarded(renameAttempts); // П31ZLW-ZLW02
  // FQ04-230: guard есть, а снимка для отката нет (readFile упал, hardlink-бэкап прямая запись перепишет вместе с целью) — не пишем вовсе,
  // а не «aborted, но новые данные в цели».
  if (hasGuard && fallbackSt && !backupSnapshot && !targetAbsent)
    return abortGuarded(renameAttempts);
  // GF02-230: hardlink-бэкап делает nlink цели = 2, и handle-проверка IB11 ниже считает цель подменённой (ELOOP) — guarded fallback умирал
  // всегда, когда rename не прошёл. Откат в fallback идёт по снимку содержимого (truncate переписал бы hardlink вместе с целью), поэтому
  // ссылку снимаем перед прямой записью.
  if (backupPath && backupSnapshot) {
    await unlinkQuiet(backupPath);
    backupPath = null;
  }
  // IB11-230: как sync — запись через handle, не writeFile по пути.
  let fsyncError = null;
  const C = fsPromises.constants || {};
  if (typeof fsPromises.open === 'function' && C.O_RDWR != null) {
    const nofollow = C.O_NOFOLLOW || 0;
    let targetHandle = null;
    try {
      targetHandle = fallbackSt
        ? await fsPromises.open(filePath, C.O_RDWR | nofollow)
        : await fsPromises.open(filePath, C.O_WRONLY | C.O_CREAT | C.O_EXCL | nofollow, modeOf(o));
      const fst = await targetHandle.stat();
      if (!fst.isFile() || fst.nlink > 1 || (fallbackSt?.ino && fst.ino !== fallbackSt.ino)) {
        const e = new Error('atomic-write: цель подменена после проверки, запись запрещена');
        e.code = 'ELOOP';
        throw e;
      }
      if (typeof targetHandle.chmod === 'function') await targetHandle.chmod(modeOf(o));
      await targetHandle.truncate(0);
      await writeAllAsync(targetHandle, buf);
      try {
        await targetHandle.sync();
      } catch (_e) {
        fsyncError = _e; // GF02-230
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    } finally {
      if (targetHandle) {
        try {
          await targetHandle.close();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    }
  } else {
    if (fallbackSt && typeof fsPromises.chmod === 'function') {
      await fsPromises.chmod(filePath, modeOf(o));
    }
    await fsPromises.writeFile(filePath, buf, { mode: modeOf(o) });
  }
  if (hasGuard && !seqGuardOk()) {
    await rollbackGuarded(true);
    await unlinkQuiet(srcPath);
    return { atomic: false, aborted: true, attempts: renameAttempts };
  }
  // П28MR28-MR01 класс: sync во время async-fallback — откат к её
  // буферу, как после rename, а не успех поверх свежей записи.
  const syncBufFallbackZLW = syncSupersededBufZLW();
  if (syncBufFallbackZLW) {
    try {
      await restoreAtomicAsync(syncBufFallbackZLW);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    await cleanupBackup();
    await unlinkQuiet(srcPath);
    releasePending();
    return { atomic: false, aborted: true, attempts: renameAttempts };
  }
  if (await settleAsyncLanded()) {
    await cleanupBackup();
    await unlinkQuiet(srcPath);
    await fsyncDirAsync(fsPromises, filePath);
    return { atomic: false, aborted: true, attempts: renameAttempts };
  }
  await cleanupBackup();
  if (!fsyncError) {
    try {
      await fsPromises.unlink(srcPath);
    } catch (_e) {
      // Целый tmp после успешного fallback безвреден: стартовая чистка.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  await fsyncDirAsync(fsPromises, filePath);
  return {
    atomic: false,
    attempts: renameAttempts,
    fallbackError: lastErr,
    ...(fsyncError ? { fsyncError } : {}),
  };
}

module.exports = {
  writeAtomicSync,
  writeAtomicAsync,
  pruneQuarantineSync,
  pruneStaleTmpSync,
  recoverStaleTmpSync,
  isRetryableRenameError,
};
