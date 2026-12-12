// delta-update.js — собственный дифференциальный загрузчик обновлений
// (2.2.7, пакет 7). Чистый модуль без Electron: fs/crypto/zlib/http,
// сеть инжектируется (fetchRange), поэтому тестируется в обычном node
// (tools/delta-update.test.cjs). В main.js — только обвязка: подпись
// канала, прогресс в UI, откат на полную загрузку electron-updater.
//
// Почему свой загрузчик, а не штатная дельта electron-updater:
// штатная при generic-провайдере шлёт multi-range запросы, а GitHub
// Releases отвечает на multi-range HTTP 501 (проверено на реальном
// ассете v2.2.6; single-range — HTTP 206, ровно запрошенные байты).
// Поэтому autoUpdater.disableDifferentialDownload остаётся true
// (multi-range в клиенте сознательно выключен), а дельту делает этот
// модуль: по blockmap старой (кэш) и новой версий находятся изменившиеся
// блоки, соседние склеиваются в крупные диапазоны, диапазоны качаются
// параллельными single-range запросами с ретраями, новый установщик
// собирается во временный файл из кэша старого + скачанных блоков и
// сверяется по sha512 из ПОДПИСАННОГО latest.yml (Ed25519, проверка —
// в main.js до вызова сюда). Не сошёлся sha512 / обрыв сети / нет кэша /
// дельта почти равна полной загрузке — честная ошибка с кодом, вызывающий
// код откатывается на полную загрузку штатным путём. Битый файл никогда
// не запускается: при любой ошибке временный файл удаляется.
//
// Кэш: один установщик + его blockmap + метаданные (версия, sha512,
// размер, URL) в каталоге update-cache внутри userData. Кэш наполняется
// после каждой проверенной загрузки обновления (дельтой или полностью),
// поэтому первая ручная установка качает обновление полностью, а со
// следующего обновления работает дельта. Хранится ровно одна версия:
// storeCache после записи новой чистит остальные, pruneCache убирает
// временные файлы и чужие версии при запуске. Кэш не растёт бесконечно.
//
// Честно о границах: blockmap новой версии приходит с того же GitHub,
// что и установщик; подменённый blockmap может только заставить качать
// лишнее или собрать битый файл — sha512 из подписанного latest.yml
// такой файл не пропустит, дальше откат на полную загрузку.

const fs = require('node:fs');
const path = require('node:path');
const {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  MAX_BLOCKMAP_BLOCKS,
  DEFAULT_CHUNK_BYTES,
  DEFAULT_MERGE_GAP_BYTES,
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_DOWNLOAD_RATIO,
  deltaError,
  coerceSize,
  intOption,
  formatBytes,
  parseBlockMap,
  computePlan,
  splitRanges,
  blockMapUrlFor,
  parseLatestYml,
} = require('./delta-blockmap.js');
const { defaultFetchBuffer, defaultFetchRange, fetchRangeChecked } = require('./delta-net.js');
const {
  sha512File,
  isSafeVersion,
  cacheInstallerName,
  cacheBlockMapName,
  readCache,
  cacheFilesPresent,
  pruneCache,
  storeCache,
  validateCache,
} = require('./delta-cache.js');

function writeAll(fd, buffer, position) {
  return new Promise((resolve, reject) => {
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
//   copiedBytes, copyTotal, percent}) — percent от реально качаемых байт.
async function downloadDelta(opts) {
  const o = opts || {};
  if (typeof o.expectedSha512 !== 'string' || !o.expectedSha512) {
    throw deltaError('no-sha512', 'дельта без sha512 из подписанного канала запрещена');
  }
  if (!o.oldInstallerPath || !o.destPath || !o.newUrl) {
    throw deltaError('bad-option', 'дельте нужны oldInstallerPath, destPath и newUrl');
  }
  if (sameFilePath(o.destPath, o.oldInstallerPath)) {
    throw deltaError(
      'dest-is-old-installer',
      'destPath совпадает со старым установщиком — кэш не трогаем',
    );
  }
  const expectedSize = o.expectedSize == null ? null : coerceSize(o.expectedSize);
  if (o.expectedSize != null && expectedSize == null) {
    throw deltaError('bad-option', 'expectedSize должен быть положительным целым');
  }
  const oldMap = parseBlockMap(o.oldBlockMap);
  const newMap = parseBlockMap(o.newBlockMap);
  if (expectedSize != null && newMap.totalSize !== expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap описывает ' + newMap.totalSize + ' байт, канал обещает ' + expectedSize,
    );
  }
  const oldStat = fs.statSync(o.oldInstallerPath);
  if (oldStat.size !== oldMap.totalSize) {
    throw deltaError(
      'cache-size-mismatch',
      'кэш установщика ' + oldStat.size + ' байт, его blockmap описывает ' + oldMap.totalSize,
    );
  }
  const plan = computePlan(oldMap, newMap, { mergeGapBytes: o.mergeGapBytes });
  const rawRatio = Number(o.maxDownloadRatio);
  const maxRatio =
    o.maxDownloadRatio != null && Number.isFinite(rawRatio) && rawRatio >= 0 && rawRatio <= 1
      ? rawRatio
      : DEFAULT_MAX_DOWNLOAD_RATIO;
  if (plan.downloadBytes > plan.newSize * maxRatio) {
    const err = deltaError(
      'delta-not-worth-it',
      'дельта ' +
        formatBytes(plan.downloadBytes) +
        ' из ' +
        formatBytes(plan.newSize) +
        ' — полная загрузка честнее',
    );
    err.plan = plan;
    throw err;
  }
  const ranges = splitRanges(plan.ops, o.chunkBytes);
  const fetchRange = o.fetchRange || defaultFetchRange;
  const sleep = o.sleep || sleepDefault;
  const retries = intOption(o.retries, 3, 0, 10);
  const rawDeadline = Number(o.deadlineMs);
  const deadlineMs = Number.isFinite(rawDeadline) && rawDeadline > 0 ? rawDeadline : 15 * 60 * 1000;
  const deadline = Date.now() + deadlineMs;
  const rawRangeTimeout = Number(o.rangeTimeoutMs);
  const rangeTimeoutMs =
    Number.isFinite(rawRangeTimeout) && rawRangeTimeout > 0 ? rawRangeTimeout : 180000;
  const retryDelayMs = intOption(o.retryDelayMs, 1000, 0, 60000);
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  let copiedBytes = 0;
  let completedBytes = 0;
  let networkBytes = 0;
  const inFlight = new Map();
  const emitProgress = (phase) => {
    if (!onProgress) return;
    let received = completedBytes;
    for (const v of inFlight.values()) received += v;
    const percent =
      plan.downloadBytes === 0
        ? 100
        : Math.min(100, Math.floor((received / plan.downloadBytes) * 100));
    try {
      onProgress({
        phase,
        downloadedBytes: Math.min(received, plan.downloadBytes),
        downloadTotal: plan.downloadBytes,
        networkBytes,
        copiedBytes,
        copyTotal: plan.copyBytes,
        percent,
      });
    } catch (e) {
      /* прогресс не роняет загрузку */
    }
  };

  fs.mkdirSync(path.dirname(o.destPath), { recursive: true });
  let destFd = null;
  let destOpened = false;
  let oldFd = null;
  try {
    destFd = fs.openSync(o.destPath, 'w+');
    destOpened = true;
    fs.ftruncateSync(destFd, plan.newSize);
    oldFd = fs.openSync(o.oldInstallerPath, 'r');
    // 1) Копия неизменённых блоков из кэша.
    for (const op of plan.ops) {
      if (op.kind !== 'copy') continue;
      let done = 0;
      const length = op.newEnd - op.newStart;
      while (done < length) {
        if (Date.now() >= deadline) {
          throw deltaError('deadline', 'дельта не уложилась в отведённое время');
        }
        const piece = Math.min(4 * 1024 * 1024, length - done);
        const buffer = await readExact(oldFd, piece, op.oldStart + done);
        await writeAll(destFd, buffer, op.newStart + done);
        done += piece;
        copiedBytes += piece;
      }
      emitProgress('copy');
    }
    fs.closeSync(oldFd);
    oldFd = null;

    // 2) Изменившиеся диапазоны: параллельные single-range с ретраями.
    let nextRange = 0;
    let firstError = null;
    const worker = async () => {
      while (!firstError) {
        const index = nextRange;
        nextRange += 1;
        if (index >= ranges.length) return;
        const range = ranges[index];
        let attempt = 0;
        for (;;) {
          if (firstError) return;
          attempt += 1;
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) {
            throw deltaError('deadline', 'дельта не уложилась в отведённое время');
          }
          let attemptTimer = null;
          try {
            inFlight.set(index, 0);
            // Попытка не имеет права перескочить общий дедлайн дельты:
            // timeoutMs в сеть + гонка с дедлайном на случай, если
            // fetchRange таймаут игнорирует (капающий/висящий поток).
            // Таймер с владельцем: гасится в finally попытки.
            const attemptPromise = fetchRangeChecked(
              fetchRange,
              o.newUrl,
              range.start,
              range.end - 1,
              {
                allowHttp: o.allowHttp,
                timeoutMs: Math.min(rangeTimeoutMs, remainingMs),
                expectedTotal: plan.newSize,
                onChunk: (delta) => {
                  networkBytes += delta;
                  inFlight.set(index, (inFlight.get(index) || 0) + delta);
                  emitProgress('download');
                },
              },
            );
            const r = await Promise.race([
              attemptPromise,
              new Promise((_resolve, rejectRace) => {
                attemptTimer = setTimeout(
                  () =>
                    rejectRace(deltaError('deadline', 'дельта не уложилась в отведённое время')),
                  remainingMs,
                );
              }),
            ]);
            await writeAll(destFd, r.buffer, range.start);
            inFlight.delete(index);
            completedBytes += range.end - range.start;
            emitProgress('download');
            break;
          } catch (e) {
            inFlight.delete(index);
            const noRetry =
              e.code === 'range-unavailable' ||
              e.code === 'range-mismatch' ||
              e.code === 'range-content-range-missing' ||
              e.code === 'range-total-missing' ||
              e.code === 'range-total-mismatch' ||
              e.code === 'response-too-large' ||
              e.code === 'bad-url' ||
              e.code === 'bad-redirect' ||
              e.code === 'deadline' ||
              e.status === 404 ||
              e.status === 416;
            if (firstError) return;
            if (noRetry || attempt > retries) throw e;
            const retryRemainingMs = deadline - Date.now();
            if (retryRemainingMs <= 0) {
              throw deltaError('deadline', 'дельта не уложилась в отведённое время');
            }
            await sleep(Math.min(retryDelayMs * attempt, retryRemainingMs));
          } finally {
            if (attemptTimer) clearTimeout(attemptTimer);
          }
        }
      }
    };
    const workers = [];
    const concurrency = Math.min(
      intOption(o.concurrency, DEFAULT_CONCURRENCY, 1, 16),
      ranges.length || 1,
    );
    for (let i = 0; i < concurrency; i++) {
      workers.push(
        worker().catch((e) => {
          if (!firstError) firstError = e;
        }),
      );
    }
    await Promise.all(workers);
    if (firstError) throw firstError;

    fs.fsyncSync(destFd);
    fs.closeSync(destFd);
    // 3) Якорь: sha512 из подписанного latest.yml.
    emitProgress('verify');
    const stat = fs.statSync(o.destPath);
    if (stat.size !== plan.newSize) {
      throw deltaError('size-mismatch', 'собранный установщик ' + stat.size + ' байт');
    }
    const gotSha512 = await sha512File(o.destPath);
    if (gotSha512 !== o.expectedSha512) {
      throw deltaError(
        'sha512-mismatch',
        'собранный установщик не сошёлся по sha512 с подписанным каналом',
      );
    }
    return {
      ok: true,
      destPath: o.destPath,
      size: plan.newSize,
      downloadBytes: plan.downloadBytes,
      networkBytes,
      copyBytes: plan.copyBytes,
      changedBlocks: plan.changedBlocks,
      totalBlocks: plan.totalBlocks,
      ranges: ranges.length,
      plan,
    };
  } catch (e) {
    if (destFd != null) {
      try {
        fs.closeSync(destFd);
      } catch (e2) {
        /* уже закрыт */
      }
    }
    if (oldFd != null) {
      try {
        fs.closeSync(oldFd);
      } catch (e2) {
        /* ignore */
      }
    }
    // Удаляем только свой временный файл: если openSync не удался,
    // по destPath мог лежать чужой файл — его не трогаем.
    if (destOpened) {
      try {
        fs.unlinkSync(o.destPath);
      } catch (e2) {
        /* временного файла уже нет */
      }
    }
    throw e;
  }
}

// Скачивание blockmap новой версии с проверкой размера из канала
// (blockMapSize), если канал его несёт.
async function fetchBlockMap(url, opts) {
  const o = opts || {};
  const fetchBuffer = o.fetchBuffer || defaultFetchBuffer;
  const expectedSize = o.expectedSize == null ? null : coerceSize(o.expectedSize);
  if (o.expectedSize != null && expectedSize == null) {
    throw deltaError('bad-option', 'expectedSize blockmap должен быть положительным целым');
  }
  const r = await fetchBuffer(url, {
    timeoutMs: o.timeoutMs || 60000,
    allowHttp: o.allowHttp,
    maxBytes: MAX_BLOCKMAP_BYTES,
  });
  if (r.status !== 200) {
    throw deltaError('blockmap-http-' + r.status, 'blockmap не скачался: HTTP ' + r.status);
  }
  if (expectedSize != null && r.buffer.length !== expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap ' + r.buffer.length + ' байт, канал обещает ' + expectedSize,
    );
  }
  return { buffer: r.buffer, blockMap: parseBlockMap(r.buffer) };
}

module.exports = {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  MAX_BLOCKMAP_BLOCKS,
  DEFAULT_CHUNK_BYTES,
  DEFAULT_MERGE_GAP_BYTES,
  formatBytes,
  parseBlockMap,
  computePlan,
  splitRanges,
  blockMapUrlFor,
  parseLatestYml,
  defaultFetchBuffer,
  defaultFetchRange,
  fetchRangeChecked,
  fetchBlockMap,
  sha512File,
  downloadDelta,
  isSafeVersion,
  cacheInstallerName,
  cacheBlockMapName,
  readCache,
  cacheFilesPresent,
  pruneCache,
  storeCache,
  validateCache,
};
