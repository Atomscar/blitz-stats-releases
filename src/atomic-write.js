// atomic-write.js — атомарная запись файлов Blitz Stats (2.2.7, пакет 5а;
// ПАТ 2.2.8: полная запись по bytesWritten, fallback без потери tmp,
// синхронные ретраи без блокирующей паузы, широкая чистка stale tmp,
// восстановление из tmp при старте).
// Чистый модуль без Electron: fs инжектится (в main — настоящий fs,
// в diagnostics/server-license — deps.fs, в тестах — обёртки с EPERM).
//
// Зачем: прямая перезапись store.json (truncate + write) при падении или
// потере питания посреди записи оставляла обрезанный файл, а без fsync
// NTFS при потере питания могла обнулить и store.json, и .bak
// (глубокий анализ 12 Dec 2026 02:06). Паттерн write-file-atomic без
// новой зависимости:
//   1) пишем во временный файл В ТОЙ ЖЕ папке (<path>.tmp-<pid>-<seq>)
//      ЦЕЛИКОМ: writeSync вправе записать меньше буфера, поэтому цикл
//      по возвращённому числу байт до конца (ПАТ, находка 09:06 №1);
//   2) fsync временного файла (данные реально на диске);
//   3) rename поверх целевого — на Windows Node/libuv делает MoveFileEx
//      с REPLACE_EXISTING: замена существующего ЗАКРЫТОГО файла работает
//      штатно (store.json никто не держит открытым, single-instance lock);
//   4) при EPERM/EBUSY/EACCES (антивирус/индексатор держит файл) —
//      ретраи rename, затем честный fallback на прямую запись с
//      уведомлением через opts.onFallback (не молча). Синхронный путь
//      НЕ спит между ретраями (ПАТ №3: Atomics.wait фризил main до
//      ~300 мс на каждое сохранение); ожидание с паузой — только
//      асинхронный путь (setTimeout, event loop свободен). tmp при
//      fallback удаляется ТОЛЬКО после успешной прямой записи и её
//      fsync (ПАТ №2): если прямая запись тоже упала, tmp с целыми
//      новыми данными остаётся для восстановления при старте
//      (recoverStaleTmpSync), а не теряется;
//   5) best-effort fsync папки (POSIX; на Windows открытие папки для
//      fsync не поддерживается — ошибка игнорируется).
// Итог: целевой файл в любой момент — либо старая версия целиком, либо
// новая целиком; обрезанной половины не бывает. Временный файл после
// kill посреди записи может остаться — при следующем старте сначала
// recoverStaleTmpSync() (если целевой файл потерян/бит, а tmp целый),
// затем pruneStaleTmpSync() чистит все stale tmp атомарных писателей
// в папке (store, .bak, очередь диагностики и т.п.; single-instance
// lock гарантирует, что живых писателей в этот момент нет).

const path = require('node:path');
const crypto = require('node:crypto');

let tmpSeq = 0;

// ПАТОМ230: непредсказуемый суффикс + O_EXCL ('wx') при открытии —
// пред-подсаженный симлинк по угаданному имени не перезапишет жертву.
function tmpPathFor(filePath) {
  tmpSeq += 1;
  return (
    filePath + '.tmp-' + process.pid + '-' + tmpSeq + '-' + crypto.randomBytes(8).toString('hex')
  );
}

function sanitizeRetries(value) {
  if (value == null) return 3;
  if (!Number.isFinite(value)) return 3;
  return Math.min(10, Math.max(0, Math.floor(value)));
}

function isRetryableRenameError(e) {
  return !!e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES');
}

function toBuffer(data) {
  // ПАТОМ230: null/undefined/число/объект — честная ошибка, а не текст
  // "null"/"[object Object]" в store-файле.
  if (data == null) return Buffer.alloc(0);
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  throw new TypeError('atomic-write: data должна быть string|Buffer');
}

// Полная синхронная запись буфера: writeSync может записать часть
// (короткая запись — норма для pipe/диска под давлением), поэтому
// дописываем остаток, пока не уйдут все байты. Ноль/мусор в ответе —
// честная ошибка, а не тихий обрезанный файл.
function writeAllSync(fsImpl, fd, buf) {
  let offset = 0;
  while (offset < buf.length) {
    const written = fsImpl.writeSync(fd, buf.subarray(offset));
    if (!(written > 0) || written > buf.length - offset) {
      const e = new Error(
        'atomic-write: writeSync записал ' + written + ' байт из ' + (buf.length - offset),
      );
      e.code = 'EIO';
      throw e;
    }
    offset += written;
  }
  return offset;
}

// То же для FileHandle: handle.write тоже вправе записать часть.
async function writeAllAsync(handle, buf) {
  let offset = 0;
  while (offset < buf.length) {
    const r = await handle.write(buf.subarray(offset));
    const written = r && typeof r.bytesWritten === 'number' ? r.bytesWritten : 0;
    if (!(written > 0) || written > buf.length - offset) {
      const e = new Error(
        'atomic-write: write записал ' + written + ' байт из ' + (buf.length - offset),
      );
      e.code = 'EIO';
      throw e;
    }
    offset += written;
  }
  return offset;
}

function fsyncDirSync(fsImpl, filePath) {
  if (process.platform === 'win32') return;
  let fd = null;
  try {
    fd = fsImpl.openSync(path.dirname(filePath), 'r');
    fsImpl.fsyncSync(fd);
  } catch (_e) {
    // Best-effort: не все ФС/платформы позволяют fsync папки.
  } finally {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (_e) {
        // Закрытие папки после best-effort fsync — ошибка не важна.
      }
    }
  }
}

// ПAP-230: fallback не пишет через симлинк-цель (жертва по ссылке не
// перезаписывается); существующий обычный файл — можно, отсутствующий
// создастся с mode вызывающего, а не 0644 по умолчанию.
function assertFallbackTargetSync(fsImpl, filePath) {
  let st = null;
  try {
    st = fsImpl.lstatSync ? fsImpl.lstatSync(filePath) : null;
  } catch (_e) {
    st = null; // цели ещё нет — fallback её создаст
  }
  if (st?.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой файл — симлинк, прямая запись запрещена');
    e.code = 'ELOOP';
    throw e;
  }
}
async function assertFallbackTargetAsync(fsPromises, filePath) {
  let st = null;
  try {
    st = fsPromises.lstat ? await fsPromises.lstat(filePath) : null;
  } catch (_e) {
    st = null;
  }
  if (st?.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой файл — симлинк, прямая запись запрещена');
    e.code = 'ELOOP';
    throw e;
  }
}
function unlinkQuietSync(fsImpl, p) {
  try {
    fsImpl.unlinkSync(p);
    return true;
  } catch (_e) {
    // Файла уже нет или он занят — следующая стартовая чистка доберёт.
    return false;
  }
}

// Синхронная атомарная запись. data — string|Buffer.
// opts: { retries=3, mode=0o600, onFallback(err) }
// retryDelayMs в синхронном пути НЕ применяется: спать в main нельзя
// (ПАТ №3), ретраи rename идут сразу; кому нужна пауза — async-версия.
// Бросает только если не удалось ни атомарно, ни fallback'ом; при
// провале fallback tmp с новыми данными сохранён (ПАТ №2).
function writeAtomicSync(fsImpl, filePath, data, opts) {
  const o = opts || {};
  const retries = sanitizeRetries(o.retries);
  const buf = toBuffer(data);
  let tmp = tmpPathFor(filePath);
  let fd = null;
  let tmpCreated = false;
  try {
    // 'wx' = O_CREAT|O_EXCL: существующий файл/симлинк не открываем.
    for (let i = 0; ; i++) {
      try {
        fd = fsImpl.openSync(tmp, 'wx', o.mode == null ? 0o600 : o.mode);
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
    writeAllSync(fsImpl, fd, buf);
    fsImpl.fsyncSync(fd);
    fsImpl.closeSync(fd);
    fd = null;
  } catch (e) {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (_e2) {
        // Первичная ошибка записи важнее ошибки закрытия.
      }
    }
    // Запись tmp не завершилась — tmp заведомо неполный, целевой файл
    // не тронут; неполный tmp удаляем, чтобы не принять его за целый.
    // ПAP-230: удаляем только tmp, созданный нами: при EEXIST по
    // подсаженному имени чужой файл не трогаем.
    if (tmpCreated) unlinkQuietSync(fsImpl, tmp);
    throw e;
  }
  let lastErr = null;
  let renameAttempts = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      renameAttempts += 1;
      fsImpl.renameSync(tmp, filePath);
      fsyncDirSync(fsImpl, filePath);
      return { atomic: true, attempts: attempt + 1 };
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      // Без паузы: синхронный sleep блокирует UI и тик 1 с (ПАТ №3).
    }
  }
  // Rename не прошёл (файл держит антивирус и т.п.): честный fallback —
  // прямая запись, как до 2.2.7, но с уведомлением вызывающего и с
  // сохранением tmp до подтверждённого успеха (ПАТ №2): краш/ошибка
  // в любой точке fallback оставляет целую копию новых данных в tmp.
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (_e) {
      // Уведомление не должно ломать саму запись.
    }
  }
  assertFallbackTargetSync(fsImpl, filePath);
  fsImpl.writeFileSync(filePath, buf, { mode: o.mode == null ? 0o600 : o.mode });
  // Данные должны реально лечь на диск, прежде чем tmp перестанет
  // быть единственной целой копией.
  let targetFd = null;
  try {
    targetFd = fsImpl.openSync(filePath, 'r+');
    fsImpl.fsyncSync(targetFd);
  } finally {
    if (targetFd != null) {
      try {
        fsImpl.closeSync(targetFd);
      } catch (_e) {
        // fsync уже сделан; ошибка закрытия данные не теряет.
      }
    }
  }
  unlinkQuietSync(fsImpl, tmp);
  fsyncDirSync(fsImpl, filePath);
  // ПAP-230: attempts — фактическое число rename, не retries+1 при
  // не-retryable ошибке (EXDEV останавливается на первой попытке).
  return { atomic: false, attempts: renameAttempts, fallbackError: lastErr };
}

// Асинхронная версия: fsPromises — fs.promises (или совместимый инжект).
// Паузы между ретраями — setTimeout: event loop и UI свободны.
async function writeAtomicAsync(fsPromises, filePath, data, opts) {
  const o = opts || {};
  const retries = sanitizeRetries(o.retries);
  // ПAP-230: пауза ретрая ограничена сверху — retryDelayMs=60000 не
  // вешает асинхронную запись на минуту.
  const retryDelayMs =
    Number.isFinite(o.retryDelayMs) && o.retryDelayMs >= 0 ? Math.min(o.retryDelayMs, 1000) : 50;
  const buf = toBuffer(data);
  let tmp = tmpPathFor(filePath);
  let handle = null;
  let tmpCreated = false;
  try {
    for (let i = 0; ; i++) {
      try {
        handle = await fsPromises.open(tmp, 'wx', o.mode == null ? 0o600 : o.mode);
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
    await writeAllAsync(handle, buf);
    await handle.sync();
    await handle.close();
    handle = null;
  } catch (e) {
    if (handle) {
      try {
        await handle.close();
      } catch (_e2) {
        // Первичная ошибка записи важнее ошибки закрытия.
      }
    }
    // ПAP-230: как в sync — чужой файл по EEXIST-имени не удаляем.
    if (tmpCreated) {
      try {
        await fsPromises.unlink(tmp);
      } catch (_e2) {
        // Неполный tmp доберёт стартовая чистка.
      }
    }
    throw e;
  }
  let lastErr = null;
  let renameAttempts = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      renameAttempts += 1;
      await fsPromises.rename(tmp, filePath);
      // ПAP-230: паритет со sync — fsync папки после rename.
      await fsyncDirAsync(fsPromises, filePath);
      return { atomic: true, attempts: attempt + 1 };
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
    }
  }
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (_e) {
      // Уведомление не должно ломать саму запись.
    }
  }
  // Как и в sync: tmp живёт до успешной прямой записи + fsync (ПАТ №2).
  await assertFallbackTargetAsync(fsPromises, filePath);
  await fsPromises.writeFile(filePath, buf, { mode: o.mode == null ? 0o600 : o.mode });
  let targetHandle = null;
  try {
    targetHandle = await fsPromises.open(filePath, 'r+');
    await targetHandle.sync();
  } finally {
    if (targetHandle) {
      try {
        await targetHandle.close();
      } catch (_e) {
        // fsync уже сделан; ошибка закрытия данные не теряет.
      }
    }
  }
  try {
    await fsPromises.unlink(tmp);
  } catch (_e) {
    // Целый tmp после успешного fallback безвреден: стартовая чистка.
  }
  await fsyncDirAsync(fsPromises, filePath);
  return { atomic: false, attempts: renameAttempts, fallbackError: lastErr };
}

// Best-effort fsync папки, асинхронный паритет fsyncDirSync.
async function fsyncDirAsync(fsPromises, filePath) {
  if (process.platform === 'win32') return;
  let handle = null;
  try {
    handle = await fsPromises.open(path.dirname(filePath), 'r');
    await handle.sync();
  } catch (_e) {
    // Best-effort: не все ФС/платформы позволяют fsync папки.
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch (_e) {
        // Закрытие папки после best-effort fsync — ошибка не важна.
      }
    }
  }
}

// Чистка карантина битых store: <file>.corrupt-<дата> раньше копились
// навсегда (до 8 МБ каждый). Оставляем последние `keep` и не старше
// maxAgeMs; остальное удаляем. keep=0 — удалить все (честная семантика).
// Best-effort, возвращает число удалённых.
function pruneQuarantineSync(fsImpl, filePath, opts) {
  const o = opts || {};
  // ПАТОМ230: keep=NaN раньше сносил весь карантин включая свежий.
  const keep = Number.isFinite(o.keep) ? Math.max(0, Math.floor(o.keep)) : 3;
  const maxAgeMs =
    Number.isFinite(o.maxAgeMs) && o.maxAgeMs >= 0 ? o.maxAgeMs : 30 * 24 * 60 * 60 * 1000;
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  const dir = path.dirname(filePath);
  const prefix = path.basename(filePath) + '.corrupt-';
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (_e) {
    return 0;
  }
  const entries = [];
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const full = path.join(dir, name);
    let mtime = 0;
    try {
      // ПAP-230: каталог/симлинк .corrupt-* не занимает слот keep —
      // карантин хранит файлы, остальное не считаем и не удаляем.
      const st = fsImpl.lstatSync ? fsImpl.lstatSync(full) : fsImpl.statSync(full);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      mtime = st.mtimeMs;
    } catch (_e) {
      continue;
    }
    entries.push({ full, mtime });
  }
  entries.sort((a, b) => b.mtime - a.mtime);
  let removed = 0;
  entries.forEach((entry, i) => {
    if (i < keep && now - entry.mtime <= maxAgeMs) return;
    if (unlinkQuietSync(fsImpl, entry.full)) removed += 1;
  });
  return removed;
}

// Наш tmp-паттерн: <что угодно>.tmp-<pid>-<seq>. Чужие файлы вида
// notes.tmp-backup или x.tmp-abc-def под него не попадают.
const TMP_NAME_RE = /\.tmp-\d+-\d+(?:-[0-9a-f]{8,})?$/;

function listTmpSync(fsImpl, filePath, onlyOwn) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (_e) {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!TMP_NAME_RE.test(name)) continue;
    if (onlyOwn && !name.startsWith(base + '.tmp-')) continue;
    out.push(path.join(dir, name));
  }
  return out;
}

// Восстановление из tmp при старте (ПАТ №2): если целевой файл потерян
// или бит (isValidContent(utf8) === false), а рядом лежит целый tmp от
// прерванного fallback/kill — самый свежий валидный tmp становится
// целевым файлом. Целый целевой файл никогда не перезатирается.
// Возвращает true, если восстановление произошло. Никогда не бросает.
function recoverStaleTmpSync(fsImpl, filePath, isValidContent) {
  try {
    const validRaw = typeof isValidContent === 'function' ? isValidContent : () => true;
    // ПAP-230: бросающий валидатор на одном кандидате не отменяет
    // восстановление из остальных — такой кандидат просто не валиден.
    const valid = (s) => {
      try {
        return !!validRaw(s);
      } catch (_e) {
        return false;
      }
    };
    let targetMtimeMs = null;
    try {
      targetMtimeMs = fsImpl.statSync(filePath).mtimeMs;
    } catch (_e) {
      targetMtimeMs = null;
    }
    try {
      const current = fsImpl.readFileSync(filePath, 'utf8');
      if (valid(current)) return false;
    } catch (_e) {
      // Целевого файла нет или он нечитаем — пробуем tmp ниже.
    }
    const candidates = listTmpSync(fsImpl, filePath, true)
      .map((full) => {
        let mtimeMs = 0;
        try {
          mtimeMs = fsImpl.statSync(full).mtimeMs;
        } catch (_e) {
          // Без mtime кандидат уйдёт в конец очереди.
        }
        return { full, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const cand of candidates) {
      // ПАТОМ230: симлинк-кандидат не устанавливаем как целевой файл.
      try {
        const lst = fsImpl.lstatSync ? fsImpl.lstatSync(cand.full) : null;
        if (lst && (lst.isSymbolicLink() || !lst.isFile())) continue;
      } catch (_e) {
        continue;
      }
      // ПAP-230: tmp намного старше целевого файла — остаток давней
      // сессии, а не прерванной записи: его установка откатила бы
      // данные. Tmp прерванного fallback лежит рядом по времени с
      // порчей цели (краш-окно), поэтому окно — сутки, не секунды.
      if (targetMtimeMs != null && cand.mtimeMs < targetMtimeMs - 24 * 60 * 60 * 1000) continue;
      let content;
      try {
        content = fsImpl.readFileSync(cand.full, 'utf8');
      } catch (_e) {
        continue;
      }
      if (!valid(content)) continue;
      try {
        fsImpl.renameSync(cand.full, filePath);
        return true;
      } catch (_e) {
        // Rename не прошёл — tmp остаётся, чистка его не тронет раньше
        // следующего старта; вызывающий продолжит с тем, что есть.
        return false;
      }
    }
    return false;
  } catch (_e) {
    return false;
  }
}

// Чистка временных файлов атомарной записи, оставшихся после kill
// посреди записи. По умолчанию — ВСЕ наши tmp в папке целевого файла
// (ПАТ №4: раньше чистился только store.json*, а tmp очереди
// диагностики и других писателей в userData копились навсегда).
// opts.onlyOwn=true — только tmp самого filePath (для экспорта
// лицензии в папку пользователя: чужие файлы там не трогаем).
// Вызывать при старте под single-instance lock — живых писателей нет.
function pruneStaleTmpSync(fsImpl, filePath, opts) {
  const onlyOwn = !!(opts && opts.onlyOwn);
  let removed = 0;
  for (const full of listTmpSync(fsImpl, filePath, onlyOwn)) {
    if (unlinkQuietSync(fsImpl, full)) removed += 1;
  }
  return removed;
}

module.exports = {
  writeAtomicSync,
  writeAtomicAsync,
  pruneQuarantineSync,
  pruneStaleTmpSync,
  recoverStaleTmpSync,
  isRetryableRenameError,
};
