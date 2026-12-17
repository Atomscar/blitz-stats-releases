// delta-update.js — дифференциальный загрузчик обновлений (2.2.7).
// Чистый модуль без Electron, сеть инжектируется (fetchRange), тесты —
// tools/delta-update.test.cjs; в main.js только обвязка и откат на полную загрузку.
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
// Кэш: один установщик + его blockmap + метаданные (версия, sha512,
// размер, URL) в каталоге update-cache внутри userData. Кэш наполняется
// после каждой проверенной загрузки обновления (дельтой или полностью),
// поэтому первая ручная установка качает обновление полностью, а со
// следующего обновления работает дельта. Хранится ровно одна версия:
// storeCache после записи новой чистит остальные, pruneCache убирает
// временные файлы и чужие версии при запуске. Кэш не растёт бесконечно.
// Граница: подменённый blockmap может лишь заставить качать лишнее или
// собрать битый файл — sha512 подписанного latest.yml его не пропустит.

const fs = require('node:fs');
const {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  MAX_BLOCKMAP_BLOCKS,
  DEFAULT_CHUNK_BYTES,
  DEFAULT_MERGE_GAP_BYTES,
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_DOWNLOAD_RATIO,
  deltaError,
  intOption,
  formatBytes,
  parseBlockMap,
  computePlan,
  splitRanges,
  blockMapUrlFor,
  parseLatestYml,
  noteSwallowedSafe,
  bytesWord, // П28OH28
} = require('./delta-blockmap.js');
const {
  defaultFetchBuffer,
  defaultFetchRange,
  fetchRangeChecked,
  fetchBlockMap,
} = require('./delta-net.js');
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

const {
  writeAll,
  writeAllSync,
  readExactSync,
  sleepDefault,
  sleepBounded,
  renameDeltaInstaller, // П23S-BE04
} = require('./delta-io.js');
const {
  validateDeltaOpts,
  readResumeState,
  writeResumeState,
  withDeltaDestLock,
} = require('./delta-opts.js');
const { prepareDeltaPartPaths } = require('./delta-update-core230.js');
async function downloadDeltaInner(opts) {
  const { o, expectedSize } = validateDeltaOpts(opts);
  const oldMap = parseBlockMap(o.oldBlockMap);
  const newMap = parseBlockMap(o.newBlockMap);
  if (expectedSize != null && newMap.totalSize !== expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap описывает ' +
        newMap.totalSize +
        ' ' +
        bytesWord(newMap.totalSize) +
        ', канал обещает ' +
        expectedSize +
        ' ' +
        bytesWord(expectedSize), // П28OH28
    );
  }
  let oldStat = null;
  try {
    oldStat = fs.statSync(o.oldInstallerPath);
  } catch (_e) {
    throw deltaError('cache-missing', 'старый установщик не найден в кэше дельты'); // GS16-230
  }
  if (!oldStat.isFile())
    throw deltaError('cache-missing', 'старый установщик не обычный файл в кэше дельты'); // ПDH2254D16-ZKA11 каталог/FIFO размером с blockmap дельту не собирает
  if (oldStat.size !== oldMap.totalSize) {
    throw deltaError(
      'cache-size-mismatch',
      'кэш установщика ' +
        oldStat.size +
        ' ' +
        bytesWord(oldStat.size) +
        ', его blockmap описывает ' +
        oldMap.totalSize +
        ' ' +
        bytesWord(oldMap.totalSize), // П28OH28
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
        ' ' +
        bytesWord(plan.newSize), // П28OH28
    );
  }
  const ranges = splitRanges(plan.ops, o.chunkBytes);
  const fetchRange = o.fetchRange || defaultFetchRange;
  const sleep = o.sleep || sleepDefault;
  const retries = intOption(o.retries, 3, 0, 10);
  const deadlineMs =
    typeof o.deadlineMs === 'number' && Number.isFinite(o.deadlineMs) && o.deadlineMs > 0
      ? Math.min(o.deadlineMs, 2147483647)
      : 15 * 60 * 1000;
  const deadline = Date.now() + deadlineMs;
  const rangeTimeoutMs =
    typeof o.rangeTimeoutMs === 'number' &&
    Number.isFinite(o.rangeTimeoutMs) &&
    o.rangeTimeoutMs > 0
      ? o.rangeTimeoutMs
      : 180000;
  const retryDelayMs = intOption(o.retryDelayMs, 1000, 0, 60000);
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  let copiedBytes = 0;
  let completedBytes = 0;
  let networkBytes = 0;
  const inFlight = new Map();
  const highWater = { percent: 0, bytes: 0 }; // IM03-230: монотонность
  const emitProgress = (phase) => {
    if (!onProgress) return;
    let received = completedBytes;
    for (const v of inFlight.values()) received += v;
    // IM03-230: 100% — только фаза done после rename; до сверки sha
    // cap 99 (verify/copy/download), re-download resume не откатывает
    // процент/байты назад (high-water в пределах вызова).
    let percent =
      phase === 'done'
        ? 100
        : plan.downloadBytes === 0
          ? 99
          : Math.max(0, Math.min(99, Math.floor((received / plan.downloadBytes) * 100)));
    percent = Math.max(highWater.percent, percent);
    highWater.percent = percent;
    const shownBytes = Math.max(highWater.bytes, Math.min(received, plan.downloadBytes));
    highWater.bytes = shownBytes;
    try {
      onProgress({
        phase,
        downloadedBytes: phase === 'done' ? plan.downloadBytes : shownBytes,
        downloadTotal: plan.downloadBytes,
        networkBytes,
        copiedBytes,
        copyTotal: plan.copyBytes,
        percent,
      });
    } catch (_e) {
      /* прогресс не роняет загрузку */ noteSwallowedSafe(_e);
    }
  };

  const { partPath, partStatePath } = prepareDeltaPartPaths(o);
  const completedRanges = readResumeState(
    fs,
    partPath,
    partStatePath,
    ranges,
    o.expectedSha512,
    plan.newSize,
  );
  // FV29: диапазоны, доверенные resume, помним отдельно: если финальный
  // sha512 не сойдётся, именно их перекачиваем один раз, а не умираем.
  const resumedRanges = new Set(completedRanges);
  completedBytes = 0;
  for (const idx of completedRanges) completedBytes += ranges[idx].end - ranges[idx].start;
  const writePartState = () =>
    writeResumeState(fs, partStatePath, o.expectedSha512, plan.newSize, ranges, completedRanges);
  let destFd = null;
  let oldFd = null;
  try {
    destFd = fs.openSync(partPath, completedRanges.size > 0 ? 'r+' : 'w+');
    fs.ftruncateSync(destFd, plan.newSize);
    oldFd = fs.openSync(o.oldInstallerPath, 'r');
    // 1) Копия неизменённых блоков из кэша. Синхронно кусками с
    // периодическим yield: async fs под нагрузкой съедал короткий
    // deadline до старта сети, а сплошной sync блокировал бы main.
    let lastYieldAt = Date.now();
    for (const op of plan.ops) {
      if (op.kind !== 'copy') continue;
      let done = 0;
      const length = op.newEnd - op.newStart;
      while (done < length) {
        if (Date.now() >= deadline) {
          throw deltaError('deadline', 'дельта не уложилась в отведённое время');
        }
        const piece = Math.min(4 * 1024 * 1024, length - done);
        const buffer = readExactSync(oldFd, piece, op.oldStart + done);
        writeAllSync(destFd, buffer, op.newStart + done);
        done += piece;
        copiedBytes += piece;
        if (Date.now() - lastYieldAt >= 8) {
          lastYieldAt = Date.now();
          await sleepBounded(sleep, 0, deadline);
        }
      }
      emitProgress('copy');
    }
    fs.closeSync(oldFd);
    oldFd = null;

    // EG29-230: deadline покрывает и verify-фазу (fsync/stat/sha512/
    // rename), а не только скачивание.
    const checkDeadline = () => {
      if (Date.now() >= deadline)
        throw deltaError('deadline', 'дельта не уложилась в отведённое время');
    };
    // 2)+3) Скачивание диапазонов и сверка sha512. FV29: битый
    // resume-диапазон (помечен completed, байты чужие) раньше умирал
    // sha512-mismatch без единой попытки перекачки: при первом
    // mismatch доверенные resume-диапазоны перекачиваем и сверяем ещё
    // раз; второй mismatch — честная смерть, как раньше.
    for (let verifyAttempt = 0; ; verifyAttempt++) {
      let nextRange = 0;
      let firstError = null;
      let hasFirstError = false; // GS03-230: throw null — тоже ошибка
      const activeAborts = new Set(); // GS02-230
      const worker = async () => {
        while (!hasFirstError) {
          const index = nextRange;
          nextRange += 1;
          if (index >= ranges.length) return;
          if (completedRanges.has(index)) continue; // AE5e: уже скачан в прошлый раз
          const range = ranges[index];
          let attempt = 0;
          for (;;) {
            if (hasFirstError) return;
            attempt += 1;
            const remainingMs = deadline - Date.now();
            if (remainingMs <= 0) {
              throw deltaError('deadline', 'дельта не уложилась в отведённое время');
            }
            let attemptTimer = null;
            const attemptAbort = new AbortController();
            activeAborts.add(attemptAbort); // GS02-230
            let attemptSettled = false;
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
                  signal: attemptAbort.signal,
                  // DE04: allowlist редиректов доходит до сети.
                  allowedRedirectHosts: o.allowedRedirectHosts,
                  expectedTotal: plan.newSize,
                  onChunk: (delta) => {
                    // ПBN1: после дедлайна/abort прогресс не эмитим —
                    // UI не показывает 100% после ошибки.
                    if (attemptSettled || attemptAbort.signal.aborted || hasFirstError) return;
                    // AE5b: отрицательный/мусорный delta не уводит прогресс
                    // ниже нуля. DE19: аванс капается размером диапазона —
                    // onChunk(999999) на диапазоне 100 Б не даёт 100%/999999.
                    // KR10-230: байты целые — дробный delta не даёт 0,5 Б.
                    const raw =
                      typeof delta === 'number' && Number.isFinite(delta) && delta > 0
                        ? Math.floor(delta)
                        : 0;
                    const room = Math.max(0, range.end - range.start - (inFlight.get(index) || 0));
                    const d = Math.min(raw, room);
                    networkBytes += d;
                    inFlight.set(index, (inFlight.get(index) || 0) + d);
                    emitProgress('download');
                  },
                },
              );
              let r;
              try {
                r = await Promise.race([
                  attemptPromise,
                  new Promise((_resolve, rejectRace) => {
                    attemptTimer = setTimeout(
                      () => {
                        // ПBN1: дедлайн реально отменяет сеть, а не только
                        // гонку: сигнал уходит в fetchRange/delta-net.
                        attemptAbort.abort();
                        rejectRace(
                          deltaError('deadline', 'дельта не уложилась в отведённое время'),
                        );
                      },
                      Math.min(remainingMs, 2147483647),
                    );
                  }),
                ]);
              } catch (raceErr) {
                if (attemptAbort.signal.aborted) {
                  // Дожидаемся фактической остановки попытки (реальная
                  // сеть по abort падает сразу; инжект, игнорирующий
                  // сигнал, не держит нас дольше grace-окна), чтобы
                  // fallback не конкурировал с живой загрузкой.
                  await Promise.race([
                    attemptPromise.catch((e) => {
                      noteSwallowedSafe(e);
                    }),
                    new Promise((res) => setTimeout(res, 1000)),
                  ]);
                }
                throw raceErr;
              } finally {
                attemptSettled = true;
              }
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
              if (hasFirstError) return;
              if (noRetry || attempt > retries) throw e;
              const retryRemainingMs = deadline - Date.now();
              if (retryRemainingMs <= 0) {
                throw deltaError('deadline', 'дельта не уложилась в отведённое время');
              }
              // П26EJ-UV08: Retry-After сервера (429/503) — пол паузы;
              // дольше остатка дедлайна — исходная ошибка сразу.
              const retryAfterRawZAB = (() => {
                try {
                  const v = e ? e.retryAfterMs : null;
                  if (typeof v === 'number' && Number.isFinite(v)) return v;
                  if (
                    typeof v === 'string' &&
                    /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())
                  )
                    return Number(v.trim());
                  return null;
                } catch {
                  return null;
                }
              })(); /* ПDH1546D16-ZEZ02 строковый срок — тот же пол */
              const retryAfterMs =
                retryAfterRawZAB != null && retryAfterRawZAB > 0
                  ? Math.min(Math.ceil(retryAfterRawZAB), 300000)
                  : 0;
              if (retryAfterMs > retryRemainingMs) throw e;
              await sleepBounded(
                sleep,
                Math.min(Math.max(retryDelayMs * attempt, retryAfterMs), retryRemainingMs),
                deadline,
              );
            } finally {
              activeAborts.delete(attemptAbort);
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
            if (hasFirstError) return;
            hasFirstError = true;
            // GS03-230: не-Error (null от sleep) — coded ошибка, не sha-mismatch.
            firstError =
              e && (typeof e === 'object' || typeof e === 'function')
                ? e
                : deltaError('range-bad-response', 'загрузка диапазона не удалась');
            // GS02-230: фатальная ошибка отменяет in-flight sibling'ов.
            for (const c of activeAborts) {
              try {
                c.abort();
              } catch (_e) {
                noteSwallowedSafe(_e);
              }
            }
          }),
        );
      }
      await Promise.all(workers);
      if (hasFirstError) throw firstError;
      checkDeadline();
      fs.fsyncSync(destFd);
      fs.closeSync(destFd);
      destFd = null;
      // 3) Якорь: sha512 из подписанного latest.yml.
      emitProgress('verify');
      checkDeadline();
      const stat = fs.statSync(partPath);
      if (stat.size !== plan.newSize) {
        throw deltaError(
          'size-mismatch',
          'собранный установщик ' + stat.size + ' ' + bytesWord(stat.size),
        ); // П28OH28
      }
      const gotSha512 = await sha512File(partPath);
      checkDeadline();
      if (gotSha512 === o.expectedSha512) break;
      if (verifyAttempt === 0 && resumedRanges.size > 0) {
        for (const idx of resumedRanges) {
          completedRanges.delete(idx);
          completedBytes -= ranges[idx].end - ranges[idx].start;
        }
        resumedRanges.clear();
        writePartState();
        destFd = fs.openSync(partPath, 'r+');
        continue;
      }
      throw deltaError(
        'sha512-mismatch',
        'собранный установщик не сошёлся по sha512 с подписанным каналом',
      );
    }
    // Целый и сверен: атомарно ставим на destPath. FV28: destPath до
    // rename не сносим (rename поверх обычного файла атомарен; сносим
    // только symlink, цель его не трогаем — AE2b), а deadline проверяем
    // до и после сноса состояния, но до rename: истёкший в verify
    // дедлайн оставляет старый dest и resumable .part+.part.json
    // (состояние catch перепишет), а не полуразрушенную пару.
    checkDeadline();
    try {
      fs.unlinkSync(partStatePath);
    } catch (_e) {
      noteSwallowedSafe(_e);
      // KR03-230: пустой каталог на месте состояния после успеха не
      // оставляет дельту мёртвой для следующего запуска.
      try {
        if (fs.lstatSync(partStatePath).isDirectory()) fs.rmdirSync(partStatePath);
      } catch (_e2) {
        noteSwallowedSafe(_e2);
      }
    }
    checkDeadline();
    try {
      const destStat = fs.lstatSync(o.destPath);
      if (destStat.isDirectory()) throw deltaError('bad-option', 'destPath — каталог, а не файл');
      // EG04-230: symlink сносим (цель не трогаем); подменённый после
      // prepare FIFO/устройство rename'ом не затираем — coded отказ.
      if (!destStat.isFile() && !destStat.isSymbolicLink())
        throw deltaError('bad-option', 'destPath — не обычный файл');
      if (destStat.isSymbolicLink()) fs.unlinkSync(o.destPath);
    } catch (e) {
      if (e && e.code === 'bad-option') throw e;
      /* destPath ещё нет */
    }
    fs.renameSync(partPath, o.destPath);
    emitProgress('done'); // IM03-230: 100% только после rename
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
        /* уже закрыт */ noteSwallowedSafe(_e2);
      }
    }
    if (oldFd != null) {
      try {
        fs.closeSync(oldFd);
      } catch (_e2) {
        /* ignore */ noteSwallowedSafe(_e2);
      }
    }
    // destPath при ошибке не трогаем вообще (там мог лежать чужой файл
    // или symlink). .part: битый по sha512/размеру или пустой — удаляем;
    // частично скачанный при сетевом сбое — оставляем для resume (AE5e),
    // финальный sha512 всё равно решает, запускать файл или нет.
    // GS05-230: deadline сохраняет .part для resume и без диапазонов.
    const errCode = e && typeof e === 'object' ? e.code : null;
    const keepPart =
      (completedRanges.size > 0 || errCode === 'deadline') &&
      fs.existsSync(partPath) &&
      errCode !== 'sha512-mismatch' &&
      errCode !== 'size-mismatch';
    if (keepPart && !fs.existsSync(partStatePath) && fs.existsSync(partPath)) {
      // FV28: состояние снесено в verify-фазе, а дедлайн/ошибка
      // остановили rename — пара .part+.part.json снова цела для resume.
      writePartState();
    }
    if (!keepPart) {
      for (const f of [partPath, partStatePath]) {
        try {
          fs.unlinkSync(f);
        } catch (_e2) {
          noteSwallowedSafe(_e2);
          try {
            if (fs.lstatSync(f).isDirectory()) fs.rmdirSync(f); // KR03-230
          } catch (_e3) {
            noteSwallowedSafe(_e3);
          }
        }
      }
    }
    throw e;
  }
}
// GS01-230: один destPath — одна загрузка (lock в delta-opts).
const downloadDelta = (opts) => withDeltaDestLock(opts, (snap) => downloadDeltaInner(snap));

module.exports = Object.freeze({
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  MAX_BLOCKMAP_BLOCKS,
  DEFAULT_CHUNK_BYTES,
  DEFAULT_MERGE_GAP_BYTES,
  formatBytes,
  bytesWord, // П28OH28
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
  renameDeltaInstaller, // П23S-BE04
}); // DH0206D17-ZLY07
