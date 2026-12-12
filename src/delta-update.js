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

const { writeAll, readExact, sleepDefault, sameFilePath } = require('./delta-io.js');
//   copiedBytes, copyTotal, percent}) — percent от реально качаемых байт.
async function downloadDelta(opts) {
  const o = opts || {};
  if (typeof o.expectedSha512 !== 'string' || !o.expectedSha512) {
    throw deltaError('no-sha512', 'дельта без sha512 из подписанного канала запрещена');
  }
  // AE5a: формат sha512 проверяем до сети, а не после скачивания всего.
  if (!/^[A-Za-z0-9+/]{86}==$/.test(o.expectedSha512)) {
    throw deltaError('bad-sha512', 'expectedSha512 должен быть sha512 base64 (88 символов)');
  }
  if (!o.oldInstallerPath || !o.destPath || !o.newUrl) {
    throw deltaError('bad-option', 'дельте нужны oldInstallerPath, destPath и newUrl');
  }
  // AE5c: newUrl валидируем всегда, даже при downloadBytes=0 (file://
  // раньше не проверялся, когда качать было нечего).
  {
    let u = null;
    try {
      u = new URL(String(o.newUrl));
    } catch {
      u = null;
    }
    const loopbackHttp =
      u &&
      u.protocol === 'http:' &&
      o.allowHttp === true &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
    if (!u || (u.protocol !== 'https:' && !loopbackHttp)) {
      throw deltaError('bad-url', 'нужен https URL установщика');
    }
  }
  // AE5b: maxDownloadRatio — только число; true/'' раньше приводились
  // Number() к 1/0 и молча меняли порог дельты.
  if (o.maxDownloadRatio != null && typeof o.maxDownloadRatio !== 'number') {
    throw deltaError('bad-option', 'maxDownloadRatio должен быть числом 0..1');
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
  // AE5c: без expectedSize из подписанного канала повторный блок не
  // должен раздувать файл на порядки (copy-амплификация): рост больше
  // чем вдвое + 64 МБ без якоря размера — отказ, полная загрузка честнее.
  if (expectedSize == null && plan.newSize > plan.oldSize * 2 + 64 * 1024 * 1024) {
    throw deltaError(
      'expected-size-required',
      'без expectedSize дельта не раздувает установщик с ' +
        plan.oldSize +
        ' до ' +
        plan.newSize +
        ' байт',
    );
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
        : Math.max(0, Math.min(100, Math.floor((received / plan.downloadBytes) * 100)));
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
    } catch (_e) {
      /* прогресс не роняет загрузку */
    }
  };

  fs.mkdirSync(path.dirname(o.destPath), { recursive: true });
  // AE2b/AE5e: собираем в destPath+'.part', destPath трогаем только
  // rename'ом после сверки sha512. Symlink по destPath раньше урезал/
  // перезаписывал чужой файл; частичная сборка в .part переживает
  // сетевой сбой и второй вызов докачивает только недостающие диапазоны.
  const partPath = o.destPath + '.part';
  const partStatePath = o.destPath + '.part.json';
  if (
    sameFilePath(partPath, o.oldInstallerPath) ||
    sameFilePath(partStatePath, o.oldInstallerPath)
  ) {
    throw deltaError(
      'dest-is-old-installer',
      'временный файл дельты совпадает со старым установщиком',
    );
  }
  try {
    if (fs.lstatSync(o.destPath).isDirectory()) {
      throw deltaError('bad-option', 'destPath — каталог, а не файл');
    }
  } catch (e) {
    if (e && e.code === 'bad-option') throw e;
    /* destPath ещё нет — нормально */
  }
  const completedRanges = new Set();
  {
    // Resume только по целому состоянию: тот же sha512/размер/диапазоны,
    // .part — обычный файл ровно нового размера. Symlink'и сносим, не
    // следуем за ними.
    let resume = false;
    try {
      const partStat = fs.lstatSync(partPath);
      const stateStat = fs.lstatSync(partStatePath);
      if (partStat.isSymbolicLink()) fs.unlinkSync(partPath);
      if (stateStat.isSymbolicLink()) fs.unlinkSync(partStatePath);
      if (
        partStat.isFile() &&
        stateStat.isFile() &&
        partStat.size === plan.newSize &&
        stateStat.size <= 1024 * 1024
      ) {
        const st = JSON.parse(fs.readFileSync(partStatePath, 'utf8'));
        const rangesKey = JSON.stringify(ranges.map((r) => [r.start, r.end]));
        if (
          st &&
          st.expectedSha512 === o.expectedSha512 &&
          st.expectedSize === plan.newSize &&
          JSON.stringify(st.ranges) === rangesKey &&
          Array.isArray(st.completed)
        ) {
          for (const idx of st.completed) {
            if (Number.isSafeInteger(idx) && idx >= 0 && idx < ranges.length) {
              completedRanges.add(idx);
            }
          }
          resume = completedRanges.size > 0;
        }
      }
    } catch (_e) {
      completedRanges.clear();
      resume = false;
    }
    if (!resume) completedRanges.clear();
    completedBytes = 0;
    for (const idx of completedRanges) completedBytes += ranges[idx].end - ranges[idx].start;
  }
  const writePartState = () => {
    try {
      fs.writeFileSync(
        partStatePath,
        JSON.stringify({
          v: 1,
          expectedSha512: o.expectedSha512,
          expectedSize: plan.newSize,
          ranges: ranges.map((r) => [r.start, r.end]),
          completed: [...completedRanges].sort((a, b) => a - b),
        }),
      );
    } catch (_e) {
      /* состояние resume не записалось — следующий вызов начнёт сначала */
    }
  };
  let destFd = null;
  let oldFd = null;
  try {
    destFd = fs.openSync(partPath, completedRanges.size > 0 ? 'r+' : 'w+');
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
        if (completedRanges.has(index)) continue; // AE5e: уже скачан в прошлый раз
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
                  // AE5b: отрицательный/мусорный delta не уводит прогресс
                  // ниже нуля.
                  const d =
                    typeof delta === 'number' && Number.isFinite(delta) && delta > 0 ? delta : 0;
                  networkBytes += d;
                  inFlight.set(index, (inFlight.get(index) || 0) + d);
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
            completedRanges.add(index);
            writePartState();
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
    destFd = null;
    // 3) Якорь: sha512 из подписанного latest.yml.
    emitProgress('verify');
    const stat = fs.statSync(partPath);
    if (stat.size !== plan.newSize) {
      throw deltaError('size-mismatch', 'собранный установщик ' + stat.size + ' байт');
    }
    const gotSha512 = await sha512File(partPath);
    if (gotSha512 !== o.expectedSha512) {
      throw deltaError(
        'sha512-mismatch',
        'собранный установщик не сошёлся по sha512 с подписанным каналом',
      );
    }
    // Целый и сверен: атомарно ставим на destPath. Существующий файл/
    // symlink по destPath заменяем самим rename'ом после unlink ссылки,
    // цель symlink'а не трогаем (AE2b).
    try {
      fs.unlinkSync(partStatePath);
    } catch (_e) {
      /* состояния не было */
    }
    try {
      const destStat = fs.lstatSync(o.destPath);
      if (destStat.isDirectory()) throw deltaError('bad-option', 'destPath — каталог, а не файл');
      fs.unlinkSync(o.destPath);
    } catch (e) {
      if (e && e.code === 'bad-option') throw e;
      /* destPath ещё нет */
    }
    fs.renameSync(partPath, o.destPath);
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
      } catch (_e2) {
        /* уже закрыт */
      }
    }
    if (oldFd != null) {
      try {
        fs.closeSync(oldFd);
      } catch (_e2) {
        /* ignore */
      }
    }
    // destPath при ошибке не трогаем вообще (там мог лежать чужой файл
    // или symlink). .part: битый по sha512/размеру или пустой — удаляем;
    // частично скачанный при сетевом сбое — оставляем для resume (AE5e),
    // финальный sha512 всё равно решает, запускать файл или нет.
    const keepPart =
      completedRanges.size > 0 && e.code !== 'sha512-mismatch' && e.code !== 'size-mismatch';
    if (!keepPart) {
      for (const f of [partPath, partStatePath]) {
        try {
          fs.unlinkSync(f);
        } catch (_e2) {
          /* временного файла уже нет */
        }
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
  // AE5d: null/мусор от fetchBuffer — deltaError с code, не TypeError.
  if (
    !r ||
    typeof r !== 'object' ||
    !Number.isSafeInteger(r.status) ||
    !Buffer.isBuffer(r.buffer)
  ) {
    throw deltaError('blockmap-bad-response', 'fetchBuffer вернул не ответ со статусом и телом');
  }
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
