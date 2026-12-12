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

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const http = require('node:http');
const https = require('node:https');

const CACHE_META_NAME = 'delta-cache.json';
const MAX_BLOCKMAP_BYTES = 16 * 1024 * 1024;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const DEFAULT_MERGE_GAP_BYTES = 64 * 1024;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_MAX_DOWNLOAD_RATIO = 0.92;

function deltaError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' КБ';
  return (v / (1024 * 1024)).toFixed(1).replace('.', ',') + ' МБ';
}

// ---------- Blockmap ----------
// Формат app-builder: gzip JSON {version:2, files:[{name, offset,
// checksums:[...], sizes:[...]}]}. Блоки — content-defined chunks
// (~16 КБ в среднем у наших установщиков); checksum+size однозначно
// адресуют блок в старом файле.
function parseBlockMap(input) {
  let data = input;
  if (Buffer.isBuffer(data)) {
    if (data.length > MAX_BLOCKMAP_BYTES) {
      throw deltaError('blockmap-too-large', 'blockmap больше 16 МБ: ' + data.length + ' байт');
    }
    // gzip magic 1f 8b; electron-updater в кэш пишет gzip, app-builder — тоже.
    if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
      try {
        data = zlib.gunzipSync(data, { maxOutputLength: MAX_BLOCKMAP_BYTES * 4 });
      } catch (e) {
        throw deltaError('blockmap-parse', 'blockmap не распаковывается: ' + e.message);
      }
    }
    data = data.toString('utf8');
  }
  let json = data;
  if (typeof data === 'string') {
    try {
      json = JSON.parse(data);
    } catch (e) {
      throw deltaError('blockmap-parse', 'blockmap не JSON: ' + e.message);
    }
  }
  if (!json || !Array.isArray(json.files) || json.files.length !== 1) {
    throw deltaError('blockmap-parse', 'blockmap: ожидался ровно один файл в files[]');
  }
  const file = json.files[0];
  if (!file || !Array.isArray(file.checksums) || !Array.isArray(file.sizes)) {
    throw deltaError('blockmap-parse', 'blockmap: нет checksums/sizes');
  }
  if (file.checksums.length !== file.sizes.length || file.checksums.length === 0) {
    throw deltaError('blockmap-parse', 'blockmap: checksums и sizes разной длины или пусты');
  }
  if (Number(file.offset || 0) !== 0) {
    throw deltaError('blockmap-offset', 'blockmap: offset != 0 не поддерживается');
  }
  let total = 0;
  for (let i = 0; i < file.sizes.length; i++) {
    const size = file.sizes[i];
    if (!Number.isInteger(size) || size <= 0) {
      throw deltaError('blockmap-parse', 'blockmap: битый размер блока #' + i);
    }
    if (typeof file.checksums[i] !== 'string' || !file.checksums[i]) {
      throw deltaError('blockmap-parse', 'blockmap: битый checksum блока #' + i);
    }
    total += size;
  }
  return {
    version: json.version,
    name: file.name || 'file',
    offset: 0,
    checksums: file.checksums,
    sizes: file.sizes,
    totalSize: total,
    blockCount: file.sizes.length,
  };
}

// План: операции copy (из старого файла) и download (single-range из
// нового) в порядке нового файла, покрывающие [0, newSize) без дыр.
// Соседние download склеиваются; короткий copy-просвет между двумя
// download (<= mergeGapBytes) дешевле скачать, чем делать лишний запрос,
// поэтому он тоже уходит в download — и честно считается в downloadBytes.
function computePlan(oldMap, newMap, opts) {
  const o = opts || {};
  const mergeGap = o.mergeGapBytes == null ? DEFAULT_MERGE_GAP_BYTES : o.mergeGapBytes;
  if (oldMap.version !== newMap.version) {
    throw deltaError(
      'blockmap-version',
      'версии blockmap различаются (' + oldMap.version + ' и ' + newMap.version + ')',
    );
  }
  const oldByChecksum = new Map();
  let oldOffset = 0;
  for (let i = 0; i < oldMap.checksums.length; i++) {
    const checksum = oldMap.checksums[i];
    if (!oldByChecksum.has(checksum)) {
      oldByChecksum.set(checksum, { offset: oldOffset, size: oldMap.sizes[i] });
    }
    oldOffset += oldMap.sizes[i];
  }
  const rawOps = [];
  let newOffset = 0;
  let changedBlocks = 0;
  for (let i = 0; i < newMap.checksums.length; i++) {
    const size = newMap.sizes[i];
    const found = oldByChecksum.get(newMap.checksums[i]);
    if (found && found.size === size) {
      const last = rawOps[rawOps.length - 1];
      if (last && last.kind === 'copy' && last.oldEnd === found.offset) {
        last.newEnd += size;
        last.oldEnd += size;
      } else {
        rawOps.push({
          kind: 'copy',
          newStart: newOffset,
          newEnd: newOffset + size,
          oldStart: found.offset,
          oldEnd: found.offset + size,
        });
      }
    } else {
      changedBlocks += 1;
      const last = rawOps[rawOps.length - 1];
      if (last && last.kind === 'download') {
        last.newEnd += size;
      } else {
        rawOps.push({ kind: 'download', newStart: newOffset, newEnd: newOffset + size });
      }
    }
    newOffset += size;
  }
  // Склейка через короткий copy-просвет.
  const ops = [];
  for (const op of rawOps) {
    const prev = ops[ops.length - 1];
    const prevPrev = ops[ops.length - 2];
    if (
      op.kind === 'download' &&
      prev &&
      prev.kind === 'copy' &&
      prevPrev &&
      prevPrev.kind === 'download' &&
      prev.newEnd - prev.newStart <= mergeGap
    ) {
      prevPrev.newEnd = op.newEnd;
      ops.pop();
    } else {
      ops.push(Object.assign({}, op));
    }
  }
  let downloadBytes = 0;
  let copyBytes = 0;
  for (const op of ops) {
    if (op.kind === 'download') downloadBytes += op.newEnd - op.newStart;
    else copyBytes += op.newEnd - op.newStart;
  }
  if (downloadBytes + copyBytes !== newMap.totalSize) {
    throw deltaError('plan-size', 'план не покрывает новый файл целиком');
  }
  return {
    ops,
    downloadBytes,
    copyBytes,
    newSize: newMap.totalSize,
    oldSize: oldMap.totalSize,
    changedBlocks,
    totalBlocks: newMap.blockCount,
    downloadOps: ops.filter((op) => op.kind === 'download').length,
  };
}

// Крупные download-диапазоны режутся на куски: параллелизм и цена
// ретрая одного куска ограничены, а не размером всего диапазона.
function splitRanges(ops, chunkBytes) {
  const chunk = chunkBytes || DEFAULT_CHUNK_BYTES;
  const ranges = [];
  for (const op of ops) {
    if (op.kind !== 'download') continue;
    for (let start = op.newStart; start < op.newEnd; start += chunk) {
      ranges.push({ start, end: Math.min(op.newEnd, start + chunk) });
    }
  }
  return ranges;
}

// URL blockmap выводится из files[].url: установщик и blockmap лежат
// рядом ассетами одного релиза GitHub, канал latest.yml при этом читается
// с raw.githubusercontent.com — относительный путь тут не при чём,
// абсолютный URL установщика уже несёт адрес релиза.
function blockMapUrlFor(installerUrl) {
  const u = new URL(String(installerUrl));
  u.pathname = u.pathname + '.blockmap';
  return u.toString();
}

// Разбор latest.yml канала: только поля, нужные дельте и сверке с
// подписанным каналом. Первый files[] — установщик.
function parseLatestYml(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = {
    version: null,
    url: null,
    sha512: null,
    size: null,
    blockMapSize: null,
    path: null,
  };
  let inFiles = false;
  let firstFileDone = false;
  for (const line of lines) {
    let m = line.match(/^version:\s*(\S+)\s*$/);
    if (m) out.version = m[1].replace(/^['"]|['"]$/g, '');
    m = line.match(/^path:\s*(\S+)\s*$/);
    if (m) out.path = m[1].replace(/^['"]|['"]$/g, '');
    if (/^files:\s*$/.test(line)) {
      inFiles = true;
      continue;
    }
    if (inFiles && /^\S/.test(line)) inFiles = false;
    if (!inFiles || firstFileDone) continue;
    m = line.match(/^\s*-\s+url:\s*(\S+)\s*$/);
    if (m) {
      if (out.url) {
        firstFileDone = true;
        continue;
      }
      out.url = m[1].replace(/^['"]|['"]$/g, '');
      continue;
    }
    m = line.match(/^\s+sha512:\s*(\S+)\s*$/);
    if (m && out.url && !out.sha512) out.sha512 = m[1];
    m = line.match(/^\s+size:\s*(\d+)\s*$/);
    if (m && out.url && out.size == null) out.size = Number(m[1]);
    m = line.match(/^\s+blockMapSize:\s*(\d+)\s*$/);
    if (m && out.url && out.blockMapSize == null) out.blockMapSize = Number(m[1]);
  }
  if (!out.sha512) {
    const m = String(text || '').match(/^sha512:\s*(\S+)\s*$/m);
    if (m) out.sha512 = m[1];
  }
  return out;
}

// ---------- Сеть: один Range, редиректы GitHub, общий дедлайн ----------
// Возвращает {status, buffer, total, contentRange}. Range-заголовок
// сохраняется при редиректах (GitHub Releases 302 -> подписанный CDN).
// Тело больше maxBytes — ошибка, а не молчаливая обрезка. onChunk(delta)
// зовётся на каждый кусок тела для честного прогресса.
function defaultFetchBuffer(url, opts) {
  const o = opts || {};
  const timeoutMs = o.timeoutMs || 180000;
  const maxBytes = o.maxBytes == null ? Infinity : o.maxBytes;
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };
    const attempt = (currentUrl, redirectsLeft) => {
      let u;
      try {
        u = new URL(currentUrl);
      } catch (e) {
        fail(deltaError('bad-url', 'некорректный URL: ' + currentUrl));
        return;
      }
      if (u.protocol !== 'https:' && !(o.allowHttp && u.protocol === 'http:')) {
        fail(deltaError('bad-url', 'нужен https URL: ' + currentUrl));
        return;
      }
      const headers = { 'User-Agent': 'BlitzStats-Delta', Accept: '*/*' };
      if (o.rangeStart != null) {
        headers.Range = 'bytes=' + o.rangeStart + '-' + o.rangeEnd;
      }
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.get(currentUrl, { headers }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            fail(deltaError('too-many-redirects', 'слишком много редиректов: ' + url));
            return;
          }
          attempt(new URL(res.headers.location, currentUrl).toString(), redirectsLeft - 1);
          return;
        }
        // Тело буферизуется только у ожидаемого статуса: 200 на Range-
        // запрос (сервер игнорирует Range и шлёт файл целиком) и ошибки
        // не должны съедать память/трафик до проверки статуса вызывающим.
        const expectedStatus = o.rangeStart != null ? 206 : 200;
        if (res.statusCode !== expectedStatus) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({
              status: res.statusCode,
              buffer: Buffer.alloc(0),
              total: null,
              contentRange: null,
            });
          }
          return;
        }
        const chunks = [];
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > maxBytes) {
            req.destroy(deltaError('response-too-large', 'ответ больше лимита ' + maxBytes));
            return;
          }
          chunks.push(chunk);
          if (o.onChunk) {
            try {
              o.onChunk(chunk.length);
            } catch (e) {
              /* прогресс не роняет загрузку */
            }
          }
        });
        res.on('error', fail);
        res.on('aborted', () => fail(deltaError('response-aborted', 'ответ оборван сервером')));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          const range = String(res.headers['content-range'] || '');
          const m = range.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/);
          resolve({
            status: res.statusCode,
            buffer: Buffer.concat(chunks),
            total: m && m[3] !== '*' ? Number(m[3]) : null,
            contentRange: m ? { start: Number(m[1]), end: Number(m[2]) } : null,
          });
        });
      });
      const left = deadline - Date.now();
      if (left <= 0) {
        req.destroy(
          deltaError('timeout', 'таймаут загрузки ' + Math.round(timeoutMs / 1000) + ' с'),
        );
      } else {
        req.setTimeout(left, () =>
          req.destroy(
            deltaError('timeout', 'таймаут загрузки ' + Math.round(timeoutMs / 1000) + ' с'),
          ),
        );
      }
      req.on('error', fail);
    };
    attempt(String(url), 5);
  });
}

function defaultFetchRange(url, start, endInclusive, opts) {
  const o = opts || {};
  return defaultFetchBuffer(url, {
    rangeStart: start,
    rangeEnd: endInclusive,
    timeoutMs: o.timeoutMs,
    allowHttp: o.allowHttp,
    maxBytes: endInclusive - start + 1,
    onChunk: o.onChunk,
  });
}

// Один диапазон с проверками: 200 вместо 206 = Range недоступен (честный
// отказ, не «скачаем всё и притворимся»), обрезанный ответ и чужой
// Content-Range — ошибки, а не данные.
async function fetchRangeChecked(fetchRange, url, start, endInclusive, opts) {
  const o = opts || {};
  const r = await fetchRange(url, start, endInclusive, o);
  if (r.status === 200) {
    throw deltaError('range-unavailable', 'сервер не отдаёт Range (HTTP 200 вместо 206)');
  }
  if (r.status !== 206) {
    const err = deltaError('range-http-' + r.status, 'Range-запрос отклонён: HTTP ' + r.status);
    err.status = r.status;
    throw err;
  }
  if (!r.buffer || r.buffer.length !== endInclusive - start + 1) {
    throw deltaError(
      'range-short',
      'Range-ответ обрезан: ' +
        (r.buffer ? r.buffer.length : 0) +
        ' из ' +
        (endInclusive - start + 1) +
        ' байт',
    );
  }
  if (r.contentRange && (r.contentRange.start !== start || r.contentRange.end !== endInclusive)) {
    throw deltaError(
      'range-mismatch',
      'Content-Range не совпал: ' +
        r.contentRange.start +
        '-' +
        r.contentRange.end +
        ', ждали ' +
        start +
        '-' +
        endInclusive,
    );
  }
  if (o.expectedTotal != null && r.total != null && r.total !== o.expectedTotal) {
    throw deltaError(
      'range-total-mismatch',
      'размер файла на сервере ' + r.total + ', в подписанном канале ' + o.expectedTotal,
    );
  }
  return r;
}

function sha512File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
  });
}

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
  if (!o.expectedSha512) {
    throw deltaError('no-sha512', 'дельта без sha512 из подписанного канала запрещена');
  }
  const oldMap = parseBlockMap(o.oldBlockMap);
  const newMap = parseBlockMap(o.newBlockMap);
  if (o.expectedSize != null && newMap.totalSize !== o.expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap описывает ' + newMap.totalSize + ' байт, канал обещает ' + o.expectedSize,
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
  const maxRatio = o.maxDownloadRatio == null ? DEFAULT_MAX_DOWNLOAD_RATIO : o.maxDownloadRatio;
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
  const retries = o.retries == null ? 3 : o.retries;
  const deadline = Date.now() + (o.deadlineMs || 15 * 60 * 1000);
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
  const destFd = fs.openSync(o.destPath, 'w+');
  let oldFd = null;
  try {
    fs.ftruncateSync(destFd, plan.newSize);
    oldFd = fs.openSync(o.oldInstallerPath, 'r');
    // 1) Копия неизменённых блоков из кэша.
    for (const op of plan.ops) {
      if (op.kind !== 'copy') continue;
      let done = 0;
      const length = op.newEnd - op.newStart;
      while (done < length) {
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
          try {
            inFlight.set(index, 0);
            const r = await fetchRangeChecked(fetchRange, o.newUrl, range.start, range.end - 1, {
              allowHttp: o.allowHttp,
              // Попытка не имеет права перескочить общий дедлайн дельты.
              timeoutMs: Math.min(o.rangeTimeoutMs || 180000, remainingMs),
              expectedTotal: plan.newSize,
              onChunk: (delta) => {
                networkBytes += delta;
                inFlight.set(index, (inFlight.get(index) || 0) + delta);
                emitProgress('download');
              },
            });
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
              e.code === 'range-total-mismatch' ||
              e.code === 'response-too-large' ||
              e.code === 'bad-url' ||
              e.status === 404 ||
              e.status === 416;
            if (firstError) return;
            if (noRetry || attempt > retries) throw e;
            const retryRemainingMs = deadline - Date.now();
            if (retryRemainingMs <= 0) {
              throw deltaError('deadline', 'дельта не уложилась в отведённое время');
            }
            await sleep(Math.min((o.retryDelayMs || 1000) * attempt, retryRemainingMs));
          }
        }
      }
    };
    const workers = [];
    const concurrency = Math.max(
      1,
      Math.min(o.concurrency || DEFAULT_CONCURRENCY, ranges.length || 1),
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
    const gotSha512 = await sha512File(o.destPath);
    if (gotSha512 !== o.expectedSha512) {
      throw deltaError(
        'sha512-mismatch',
        'собранный установщик не сошёлся по sha512 с подписанным каналом',
      );
    }
    const stat = fs.statSync(o.destPath);
    if (stat.size !== plan.newSize) {
      throw deltaError('size-mismatch', 'собранный установщик ' + stat.size + ' байт');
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
    try {
      fs.closeSync(destFd);
    } catch (e2) {
      /* уже закрыт */
    }
    if (oldFd != null) {
      try {
        fs.closeSync(oldFd);
      } catch (e2) {
        /* ignore */
      }
    }
    try {
      fs.unlinkSync(o.destPath);
    } catch (e2) {
      /* временного файла уже нет */
    }
    throw e;
  }
}

// Скачивание blockmap новой версии с проверкой размера из канала
// (blockMapSize), если канал его несёт.
async function fetchBlockMap(url, opts) {
  const o = opts || {};
  const fetchBuffer = o.fetchBuffer || defaultFetchBuffer;
  const r = await fetchBuffer(url, {
    timeoutMs: o.timeoutMs || 60000,
    allowHttp: o.allowHttp,
    maxBytes: MAX_BLOCKMAP_BYTES,
  });
  if (r.status !== 200) {
    throw deltaError('blockmap-http-' + r.status, 'blockmap не скачался: HTTP ' + r.status);
  }
  if (o.expectedSize != null && r.buffer.length !== o.expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap ' + r.buffer.length + ' байт, канал обещает ' + o.expectedSize,
    );
  }
  return { buffer: r.buffer, blockMap: parseBlockMap(r.buffer) };
}

// ---------- Кэш установщика для следующей дельты ----------
function isSafeVersion(version) {
  return /^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(String(version || ''));
}
function cacheInstallerName(version) {
  return 'installer-' + version + '.exe';
}
function cacheBlockMapName(version) {
  return 'installer-' + version + '.exe.blockmap';
}

function readCache(cacheDir) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(cacheDir, CACHE_META_NAME), 'utf8'));
    if (!meta || !isSafeVersion(meta.version) || !meta.sha512 || !meta.size) return null;
    return {
      meta,
      installerPath: path.join(cacheDir, cacheInstallerName(meta.version)),
      blockMapPath: path.join(cacheDir, cacheBlockMapName(meta.version)),
    };
  } catch (e) {
    return null;
  }
}

// Чистка: временные файлы всегда; установщики/blockmap чужих версий —
// если keepVersion задан. Подкаталог pending чистится рекурсивно:
// *.delta-tmp всегда (остатки краша), собранные установщики — все,
// кроме keepVersion. Иначе pending держал бы hardlink каждой версии
// навсегда и кэш рос примерно на размер установщика с обновлением.
// Чужие файлы пользователя не трогаем: только наши имена
// installer-*.exe(.blockmap), tmp-* и pending/BlitzStats-Setup-*.exe.
function pruneCache(cacheDir, keepVersion) {
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(cacheDir);
  } catch (e) {
    return removed;
  }
  for (const name of names) {
    const isTmp = name.startsWith('tmp-');
    const m = name.match(/^installer-(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?)\.exe(\.blockmap)?$/);
    if (!isTmp && !m) continue;
    if (m && keepVersion && m[1] === keepVersion) continue;
    try {
      fs.unlinkSync(path.join(cacheDir, name));
      removed.push(name);
    } catch (e) {
      /* занят — попробуем в следующий раз */
    }
  }

  const pendingDir = path.join(cacheDir, 'pending');
  const prunePending = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        prunePending(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const isDeltaTmp = entry.name.endsWith('.delta-tmp');
      const m = entry.name.match(/^BlitzStats-Setup-(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?)\.exe$/);
      if (!isDeltaTmp && !m) continue;
      if (m && keepVersion && m[1] === keepVersion) continue;
      try {
        fs.unlinkSync(full);
        removed.push(path.relative(cacheDir, full));
      } catch (e) {
        /* занят — попробуем в следующий раз */
      }
    }
  };
  prunePending(pendingDir);
  return removed;
}

// Положить проверенный установщик в кэш. Сначала blockmap и установщик
// (hardlink, если тот же том; иначе копия), метаданные — последними
// атомарной заменой: краш посередине оставляет старый целый кэш.
// После записи чужие версии чистятся — в кэше ровно одна версия.
function storeCache(opts) {
  const o = opts || {};
  if (!isSafeVersion(o.version)) throw deltaError('bad-version', 'битая версия кэша: ' + o.version);
  if (!o.sha512 || !o.size) throw deltaError('bad-cache', 'кэшу нужны sha512 и размер');
  fs.mkdirSync(o.cacheDir, { recursive: true });
  const stamp = process.pid + '-' + Date.now();
  const installerDest = path.join(o.cacheDir, cacheInstallerName(o.version));
  const blockMapDest = path.join(o.cacheDir, cacheBlockMapName(o.version));
  if (o.blockMapBuffer) {
    const tmp = path.join(o.cacheDir, 'tmp-blockmap-' + stamp);
    fs.writeFileSync(tmp, o.blockMapBuffer);
    fs.renameSync(tmp, blockMapDest);
  }
  if (path.resolve(o.installerPath) !== path.resolve(installerDest)) {
    const tmp = path.join(o.cacheDir, 'tmp-installer-' + stamp + '.exe');
    try {
      fs.linkSync(o.installerPath, tmp);
    } catch (e) {
      fs.copyFileSync(o.installerPath, tmp);
    }
    try {
      fs.renameSync(tmp, installerDest);
    } catch (e) {
      // Windows: rename поверх существующего может отказать.
      try {
        fs.unlinkSync(installerDest);
      } catch (e2) {
        /* не было */
      }
      fs.renameSync(tmp, installerDest);
    }
  }
  const meta = {
    version: o.version,
    sha512: o.sha512,
    size: o.size,
    downloadUrl: o.downloadUrl || null,
    cachedAt: new Date().toISOString(),
  };
  const metaTmp = path.join(o.cacheDir, 'tmp-meta-' + stamp + '.json');
  fs.writeFileSync(metaTmp, JSON.stringify(meta, null, 2) + '\n');
  try {
    fs.renameSync(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  } catch (e) {
    try {
      fs.unlinkSync(path.join(o.cacheDir, CACHE_META_NAME));
    } catch (e2) {
      /* не было */
    }
    fs.renameSync(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  }
  pruneCache(o.cacheDir, o.version);
  return { meta, installerPath: installerDest, blockMapPath: blockMapDest };
}

// Проверка кэша перед дельтой: метаданные, размеры, blockmap и (по
// умолчанию) sha512 самого установщика — битый кэш ловится до сети,
// а не после скачивания блоков.
async function validateCache(cacheDir, opts) {
  const o = opts || {};
  const cache = readCache(cacheDir);
  if (!cache) return { ok: false, reason: 'no-cache' };
  try {
    const stat = fs.statSync(cache.installerPath);
    if (stat.size !== cache.meta.size) {
      return { ok: false, reason: 'cache-size-mismatch', cache };
    }
    const blockMapBuffer = fs.readFileSync(cache.blockMapPath);
    const blockMap = parseBlockMap(blockMapBuffer);
    if (blockMap.totalSize !== cache.meta.size) {
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    if (o.verifySha512 !== false) {
      const got = await sha512File(cache.installerPath);
      if (got !== cache.meta.sha512) return { ok: false, reason: 'cache-sha512-mismatch', cache };
    }
    return {
      ok: true,
      meta: cache.meta,
      installerPath: cache.installerPath,
      blockMapPath: cache.blockMapPath,
      blockMap,
      blockMapBuffer,
    };
  } catch (e) {
    return { ok: false, reason: 'cache-unreadable: ' + e.message, cache };
  }
}

module.exports = {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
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
  pruneCache,
  storeCache,
  validateCache,
};
