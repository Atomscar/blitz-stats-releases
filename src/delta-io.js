// delta-io.js — файловые примитивы дельта-загрузчика (вынесено из
// delta-update.js ради ratchet ≤600): полная запись/чтение по позиции,
// sleep и проверка «один и тот же файл». Чистый модуль без Electron.

const fs = require('node:fs');
const path = require('node:path');
const { deltaError } = require('./delta-blockmap.js');

// ПAR230: позиция/длина — целое >= 0. Отрицательная позиция у fs.write
// значит «текущая позиция fd», NaN — тоже: запись уезжала не туда
// молча. Дробная длина readExact маскировалась под old-file-short.
function validPos(v) {
  return Number.isSafeInteger(v) && v >= 0;
}
function writeAll(fd, buffer, position) {
  return new Promise((resolve, reject) => {
    if (!validPos(position) || !buffer || typeof buffer.length !== 'number') {
      reject(deltaError('invalid-arg', 'writeAll: позиция и буфер должны быть валидны'));
      return;
    }
    let written = 0;
    const step = () => {
      if (written >= buffer.length) {
        resolve();
        return;
      }
      fs.write(fd, buffer, written, buffer.length - written, position + written, (err, n) => {
        if (err) {
          reject(err);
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
    if (!validPos(length) || !validPos(position)) {
      reject(deltaError('invalid-arg', 'readExact: длина и позиция — целые >= 0'));
      return;
    }
    const buffer = Buffer.alloc(length);
    let read = 0;
    const step = () => {
      if (read >= length) {
        resolve(buffer);
        return;
      }
      fs.read(fd, buffer, read, length - read, position + read, (err, n) => {
        if (err) {
          reject(err);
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

const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));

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

module.exports = { writeAll, readExact, sleepDefault, sameFilePath };
