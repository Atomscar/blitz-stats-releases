// delta-io.js — файловые примитивы дельта-загрузчика (вынесено из
// delta-update.js ради ratchet ≤600): полная запись/чтение по позиции,
// sleep и проверка «один и тот же файл». Чистый модуль без Electron.

const fs = require('node:fs');
const crypto = require('node:crypto'); /* DH1426D16-ZDZ04 */
const path = require('node:path');
const { deltaError, isDeltaError, noteSwallowedSafe } = require('./delta-blockmap.js');

// ПAR230: позиция/длина — целое >= 0. Отрицательная позиция у fs.write
// значит «текущая позиция fd», NaN — тоже: запись уезжала не туда
// молча. Дробная длина readExact маскировалась под old-file-short.
function validPos(v) {
  return Number.isSafeInteger(v) && v >= 0;
}
const MAX_READ = 512 * 1024 * 1024;
// FV26: позиция+длина за пределами разумного файла установщика —
// invalid-arg, а не sparse-файл на 9 ПБ (writeAll на MAX_SAFE_INTEGER).
const MAX_FILE_BYTES = 16 * 1024 * 1024 * 1024;
function validSpan(position, length) {
  return validPos(position) && validPos(length) && position + length <= MAX_FILE_BYTES;
}
function validBuffer(b) {
  return (Buffer.isBuffer(b) || b instanceof Uint8Array) && Number.isSafeInteger(b.length);
}
// EG12-230: fd валидируем до записи, включая пустой буфер: битый fd —
// deltaError invalid-arg, а не тихий ok / сырой ERR_INVALID_ARG_TYPE.
// FV27: вид fd тоже проверяем — обычный файл (не каталог/сокет) и
// режим доступа под операцию: read-only fd на пустой записи и
// каталог на чтении 0 байт раньше давали тихий ok.
function validFd(fd, need) {
  if (!Number.isSafeInteger(fd) || fd < 0) return false;
  let stat;
  try {
    stat = fs.fstatSync(fd);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  // Режим доступа fd виден в /proc/self/fdinfo (Linux): младшие 2 бита
  // flags — 0 RDONLY, 1 WRONLY, 2 RDWR. На Windows /proc нет: там
  // пустую запись дополнительно пробуем настоящим write в writeAll.
  try {
    const info = fs.readFileSync('/proc/self/fdinfo/' + fd, 'utf8');
    const m = info.match(/^flags:\s*0*([0-7]+)$/m);
    if (m) {
      const flags = parseInt(m[1], 8);
      const mode = flags & 3;
      if (need === 'w' && mode === 0) return false;
      if (need === 'r' && mode === 1) return false;
      // GA01-230: O_APPEND (02000) игнорирует позицию записи — positional
      // writeAll уезжал в конец файла вместо отказа.
      if (need === 'w' && flags & 0o2000) return false;
    }
  } catch (_e) {
    // Нет /proc (Windows) — вид файла уже проверен, доступ проверит
    // сама операция; молча не считаем это валидным доступом в логах.
    noteSwallowedSafe(_e);
  }
  return true;
}
function wrapFdError(err) {
  if (err && (err.code === 'EBADF' || err.code === 'EISDIR' || err.code === 'ERR_INVALID_ARG_TYPE'))
    return deltaError('invalid-arg', 'delta-io: невалидный fd');
  return err;
}
function writeAll(fd, buffer, position) {
  return new Promise((resolve, reject) => {
    if (!validBuffer(buffer) || !validFd(fd, 'w') || !validSpan(position, buffer.length)) {
      reject(deltaError('invalid-arg', 'writeAll: fd, позиция и буфер должны быть валидны'));
      return;
    }
    let written = 0;
    const step = () => {
      if (written >= buffer.length) {
        // FV27: пустая запись — настоящий write-пробник: read-only fd
        // обязан дать EBADF, а не тихий ok (на Windows нет /proc).
        if (buffer.length === 0) {
          fs.write(fd, buffer, 0, 0, position, (err) => {
            if (err) reject(wrapFdError(err));
            else resolve();
          });
          return;
        }
        resolve();
        return;
      }
      fs.write(fd, buffer, written, buffer.length - written, position + written, (err, n) => {
        if (err) {
          reject(wrapFdError(err));
          return;
        }
        if (!n) {
          reject(deltaError('write-stalled', 'запись в файл не продвигается'));
          return;
        }
        written += n;
        step();
      });
    };
    step();
  });
}

function readExact(fd, length, position) {
  return new Promise((resolve, reject) => {
    if (
      !validFd(fd, 'r') ||
      !validPos(length) ||
      length > MAX_READ ||
      !validSpan(position, length)
    ) {
      reject(deltaError('invalid-arg', 'readExact: fd, длина и позиция — целые >= 0'));
      return;
    }
    const buffer = Buffer.alloc(length);
    let read = 0;
    const step = () => {
      if (read >= length) {
        if (length === 0) {
          fs.read(fd, buffer, 0, 0, position, (err) => {
            if (err) reject(wrapFdError(err));
            else resolve(buffer);
          });
          return;
        }
        resolve(buffer);
        return;
      }
      fs.read(fd, buffer, read, length - read, position + read, (err, n) => {
        if (err) {
          reject(wrapFdError(err));
          return;
        }
        if (!n) {
          reject(deltaError('old-file-short', 'старый установщик короче, чем обещает blockmap'));
          return;
        }
        read += n;
        step();
      });
    };
    step();
  });
}

// Синхронные варианты для copy-фазы дельты: async fs под нагрузкой
// съедал весь короткий deadline ещё до старта сети (BN1c флейк).
function readExactSync(fd, length, position) {
  if (!validFd(fd, 'r') || !validPos(length) || length > MAX_READ || !validSpan(position, length)) {
    throw deltaError('invalid-arg', 'readExactSync: fd, длина и позиция — целые >= 0');
  }
  const buffer = Buffer.alloc(length);
  if (length === 0) {
    try {
      fs.readSync(fd, buffer, 0, 0, position);
    } catch (e) {
      throw wrapFdError(e);
    }
    return buffer;
  }
  let read = 0;
  while (read < length) {
    let n;
    try {
      n = fs.readSync(fd, buffer, read, length - read, position + read);
    } catch (e) {
      throw wrapFdError(e);
    }
    if (!n) throw deltaError('old-file-short', 'старый установщик короче, чем обещает blockmap');
    read += n;
  }
  return buffer;
}
function writeAllSync(fd, buffer, position) {
  if (!validBuffer(buffer) || !validFd(fd, 'w') || !validSpan(position, buffer.length)) {
    throw deltaError('invalid-arg', 'writeAllSync: fd, позиция и буфер должны быть валидны');
  }
  if (buffer.length === 0) {
    try {
      fs.writeSync(fd, buffer, 0, 0, position);
    } catch (e) {
      throw wrapFdError(e);
    }
    return;
  }
  let written = 0;
  while (written < buffer.length) {
    let n;
    try {
      n = fs.writeSync(fd, buffer, written, buffer.length - written, position + written);
    } catch (e) {
      throw wrapFdError(e);
    }
    if (!n) throw deltaError('write-stalled', 'запись в файл не продвигается');
    written += n;
  }
}

const sleepDefault = (ms) =>
  new Promise((r) => {
    // CR14: Infinity/>2^31-1 nie spi 1ms (hot-loop); clamp do max timera.
    // EG09-230: не-число/NaN — 0, а не максимальный таймер на 24,8 дня.
    const n =
      typeof ms !== 'number' || Number.isNaN(ms)
        ? 0
        : ms === Infinity
          ? 2147483647
          : Number.isFinite(ms)
            ? ms
            : 0;
    setTimeout(r, Math.min(2147483647, Math.max(0, n)));
  });

// Один и тот же файл под двумя именами: путь (на Windows без учёта
// регистра и хвостовых точек/пробелов — ОС их срезает) или dev+ino
// (hardlink кэша). destPath == oldInstallerPath раньше усекал старый
// установщик openSync('w+'), а catch его удалял — кэш уничтожался.
function sameFilePath(a, b) {
  // ПAR230: пустой/не-строковый путь — не файл: null==null и ''==''
  // раньше резолвились в cwd и считались «один файл».
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const norm = (value) => {
    let resolved = path.resolve(String(value));
    if (process.platform === 'win32') {
      resolved = resolved
        .split(path.sep)
        .map((part) => part.replace(/[. ]+$/, ''))
        .join(path.sep)
        .toLowerCase();
    }
    return resolved;
  };
  if (norm(a) === norm(b)) return true;
  try {
    const statA = fs.statSync(a);
    const statB = fs.statSync(b);
    return statA.ino !== 0 && statA.dev === statB.dev && statA.ino === statB.ino;
  } catch {
    return false; // одного из файлов нет — это не один файл
  }
}

// Сборка нового установщика дельтой. destPath — временный файл; при
// успехе он целый и сверен по sha512, при любой ошибке удалён.
// opts: {oldInstallerPath, oldBlockMap, newBlockMap, newUrl, destPath,
//   expectedSize, expectedSha512, concurrency, chunkBytes, mergeGapBytes,
//   retries, retryDelayMs, sleep, fetchRange, allowHttp, rangeTimeoutMs,
//   deadlineMs, maxDownloadRatio, onProgress}
// onProgress({phase, downloadedBytes, downloadTotal, networkBytes,

// FV30: сон, ограниченный общим дедлайном: инжектированный sleep,
// который никогда не резолвится, не вешает retry/copy-yield навсегда.
function sleepBounded(sleep, ms, deadline) {
  // GA03-230: не-функция sleep — deltaError с code, не сырой TypeError.
  if (typeof sleep !== 'function')
    return Promise.reject(deltaError('invalid-arg', 'sleepBounded: sleep должен быть функцией'));
  // IF16-230: falsy/сырой throw инжектированного sleep — coded
  // deltaError, а не null/строка без code в классификации вызывающего.
  const runSleep = () =>
    Promise.resolve()
      .then(() => sleep(ms))
      .catch((e) => {
        // JM19-230: только бренд, не подделываемый isDeltaError:true.
        if (isDeltaError(e)) throw e;
        throw deltaError('sleep-failed', 'sleep дельты завершился ошибкой');
      });
  // GA02-230: NaN/нечисловой deadline — нет дедлайна, а не мгновенный
  // отказ таймера на 1 мс.
  if (typeof deadline !== 'number' || Number.isNaN(deadline)) {
    return runSleep();
  }
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return Promise.reject(deltaError('deadline', 'дельта не уложилась в отведённое время'));
  }
  let timer = null;
  return Promise.race([
    runSleep(),
    new Promise((_resolve, reject) => {
      timer = setTimeout(
        () => reject(deltaError('deadline', 'дельта не уложилась в отведённое время')),
        Math.min(remaining, 2147483647),
      );
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// П23S-BE04: rename собранной дельты — ретраи с паузой при
// EPERM/EBUSY/EACCES (антивирус сканирует свежий exe), готовый dest
// не сносится до замены: сначала ретраи, потом dest в сторону с
// откатом при сбое; окончательный сбой убирает tmpDest сразу.
async function renameDeltaInstaller(fsImpl, tmpDest, dest, note) {
  const noteErr = typeof note === 'function' ? note : () => {};
  let renamed = false;
  let lastErr = null;
  for (let attempt = 0; attempt < 5 && !renamed; attempt++) {
    try {
      fsImpl.renameSync(tmpDest, dest);
      renamed = true;
    } catch (e) {
      lastErr = e;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code) || attempt === 4) break;
      await sleepDefault(200 * (attempt + 1));
    }
  }
  if (!renamed) {
    // DH1426D16-ZDZ04: backup — непредсказуемое имя без сноса чужого
    // файла по предсказуемому dest+'.prev-tmp' (класс FA07/KN09):
    // свободное имя выбирается по existsSync, чужой файл не трогается.
    let backupDest = null;
    for (let i = 0; i < 16 && !backupDest; i++) {
      const cand = dest + '.prev-tmp-' + crypto.randomBytes(8).toString('hex');
      let taken = true;
      try {
        taken = fsImpl.existsSync(cand);
      } catch (e) {
        noteErr(e);
      }
      if (!taken) backupDest = cand;
    }
    let movedAside = false;
    try {
      if (!backupDest) throw lastErr || new Error('delta rename failed');
      fsImpl.renameSync(dest, backupDest);
      movedAside = true;
      fsImpl.renameSync(tmpDest, dest);
      renamed = true;
      try {
        fsImpl.unlinkSync(backupDest);
      } catch (e) {
        noteErr(e);
      }
    } catch (e) {
      lastErr = e;
      if (movedAside && !fsImpl.existsSync(dest)) {
        try {
          fsImpl.renameSync(backupDest, dest);
        } catch (e2) {
          noteErr(e2);
        }
      }
    }
  }
  if (!renamed) {
    try {
      fsImpl.unlinkSync(tmpDest);
    } catch (e) {
      noteErr(e);
    }
    throw lastErr || new Error('delta rename failed');
  }
  return true;
}

module.exports = Object.freeze({
  // HL09-230
  writeAll,
  readExact,
  writeAllSync,
  readExactSync,
  sleepDefault,
  sleepBounded,
  sameFilePath,
  renameDeltaInstaller, // П23S-BE04
});
