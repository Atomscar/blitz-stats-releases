// integrity-core4.js — ремонтный zip + докачка Range + staged-asar (распил порция 3, 2.3.0): API прежний (===), verifyInstall — ленивым require.
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
const zlib = require('node:zlib');
const http = require('node:http');
const https = require('node:https');
const Core2 = require('./integrity-core2.js');
const { bytesWord } = require('./delta-blockmap-core230.js'); // П28OH28
const { ASAR_REL, isSafeRelPath, hasSymlinkComponent } = Core2;
const { repairTmpPath, writeTmpExclusiveSync, sha256Buffer } = Core2;
const { openWriteStream, foldRelPath } = Core2;
// KL/KX-230: verifyStagedAsar живёт в core5 (≤600 строк), здесь реэкспорт ===.
const { verifyStagedAsar } = require('./integrity-core5.js');

// ---------- Ремонтный zip: запись при сборке ----------
// Каждая запись сжимается deflate независимо: клиент докачивает по Range только записи битых файлов, а не весь архив. Локальные заголовки пишутся с data descriptor (размеры — в central directory),
// чтобы сжимать потоком и не держать exe целиком в памяти.
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf, crc) {
  if (!buf || typeof buf.length !== 'number') return (crc || 0) >>> 0;
  let c = (crc || 0) ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function entrySourceStream(entry) {
  if (entry.data) return require('node:stream').Readable.from([entry.data]);
  const src = entry.source;
  if (src.type === 'asar') {
    if (entry.size === 0) return require('node:stream').Readable.from([]);
    return fs.createReadStream(src.asarPath, {
      start: src.dataStart + src.entry.offset,
      end: src.dataStart + src.entry.offset + entry.size - 1,
    });
  }
  return fs.createReadStream(src.fullPath);
}
async function writeRepairZip(outPath, shippedEntries) {
  // Сам app.asar в zip НЕ кладётся: клиент пересобирает его из записей (битые докачиваются по отдельности), а целый asar удвоил бы размер ассета. В манифесте app.asar при этом покрыт как файл.
  if (!Array.isArray(shippedEntries)) throw new Error('repair-zip: нет списка записей');
  // Снимок полей записи один раз (flip-getter не подменяет размер/путь).
  shippedEntries = shippedEntries
    .map(
      (e) =>
        e && {
          path: e.path,
          size: e.size,
          // KX07-230: строка — явный Buffer до CRC/deflate, не битый CRC.
          data: typeof e.data === 'string' ? Buffer.from(e.data, 'utf8') : e.data,
          source: e.source,
        },
    )
    .filter((e) => e && e.path !== ASAR_REL);
  const seenZipPaths = new Set();
  for (const e of shippedEntries) {
    if (!isSafeRelPath(e.path)) throw new Error('repair-zip: небезопасный путь записи ' + e.path);
    // ПAP-230: дубликат пути собственный парсер zip потом отклоняет — отказ при сборке, а не битый ремонтный архив. HI16-230: NFC/NFD — один файл на Windows/macOS (foldRelPath).
    if (seenZipPaths.has(foldRelPath(e.path)))
      throw new Error('repair-zip: дублирующаяся запись ' + e.path);
    seenZipPaths.add(foldRelPath(e.path));
    if (!Number.isSafeInteger(e.size) || e.size < 0)
      // ПDH1226D16-ZCN03 sweep
      throw new Error('repair-zip: размер записи ' + e.path);
    if (e.data != null && !Buffer.isBuffer(e.data) && !(e.data instanceof Uint8Array))
      throw new Error('repair-zip: данные записи не Buffer: ' + e.path);
    if (e.data && e.data.length !== e.size) throw new Error('repair-zip: размер записи ' + e.path);
  }
  // JU28-230: пишем в непредсказуемый tmp рядом и переименовываем только готовый zip: ошибка не оставляет частичный архив по целевому пути (и не портит ранее собранный).
  const tmpPath = repairTmpPath(outPath);
  const out = openWriteStream(tmpPath);
  let pos = 0;
  const write = (chunk) => {
    pos += chunk.length;
    return out.write(chunk);
  };
  const central = [];
  try {
    for (const entry of shippedEntries) {
      const nameBuf = Buffer.from(entry.path, 'utf8');
      const localOffset = pos;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4); // version needed (deflate + descriptor)
      local.writeUInt16LE(0x0808, 6); // UTF-8 names + data descriptor
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt16LE(nameBuf.length, 26);
      await write(local);
      await write(nameBuf);
      let crc = 0;
      let compressed = 0;
      let uncompressed = 0;
      const deflate = zlib.createDeflateRaw({ level: 6 });
      const source = entrySourceStream(entry);
      const pumped = (async () => {
        for await (const chunk of deflate) {
          compressed += chunk.length;
          await write(chunk);
        }
      })();
      for await (const chunk of source) {
        crc = crc32(chunk, crc);
        uncompressed += chunk.length;
        if (!deflate.write(chunk)) {
          await new Promise((resolve) => deflate.once('drain', resolve));
        }
      }
      deflate.end();
      await pumped;
      if (uncompressed !== entry.size) {
        throw new Error('repair-zip: размер ' + entry.path + ' изменился при сборке');
      }
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(compressed, 8);
      descriptor.writeUInt32LE(uncompressed, 12);
      await write(descriptor);
      central.push({ entry, nameBuf, crc, compressed, uncompressed, localOffset });
    }
    const cdStart = pos;
    for (const c of central) {
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt16LE(20, 6);
      head.writeUInt16LE(0x0808, 8);
      head.writeUInt16LE(8, 10);
      head.writeUInt32LE(c.crc, 16);
      head.writeUInt32LE(c.compressed, 20);
      head.writeUInt32LE(c.uncompressed, 24);
      head.writeUInt16LE(c.nameBuf.length, 28);
      head.writeUInt32LE(c.localOffset, 42);
      await write(head);
      await write(c.nameBuf);
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(central.length, 8);
    eocd.writeUInt16LE(central.length, 10);
    eocd.writeUInt32LE(pos - cdStart, 12);
    eocd.writeUInt32LE(cdStart, 16);
    await write(eocd);
    await out.close();
    fs.renameSync(tmpPath, outPath);
  } catch (e) {
    out.ws.destroy();
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch (_e2) {
      /* важнее чистки */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
    }
    throw e;
  }
  return { entries: central.length, bytes: pos };
}
function parseZipCentralDirectory(buf, baseOffset) {
  // buf — хвост архива или весь архив; baseOffset — файловое смещение buf[0] (0 для целого архива). Кандидат EOCD принимается, только если сходится вся геометрия: комментарий ровно до конца буфера,
  // central directory заканчивается ровно там, где начинается EOCD, а заявленное число записей помещается в размер каталога. Иначе фальшивый EOCD, дописанный в хвост/комментарий, уводил бы разбор.
  const base = Number.isInteger(baseOffset) && baseOffset > 0 ? baseOffset : 0;
  // Проход 1 — строгий (комментарий ровно до конца буфера: настоящий хвост файла). Проход 2 — только геометрия: после настоящего EOCD дописан мусор/фальшивый EOCD, настоящий всё равно находится, а
  // фальшивый геометрией не сходится и не выбирается ни в одном.
  for (const strictComment of [true, false]) {
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) !== 0x06054b50) continue;
      const commentLen = buf.readUInt16LE(i + 20);
      if (strictComment && i + 22 + commentLen !== buf.length) continue;
      const count = buf.readUInt16LE(i + 10);
      const countDisk = buf.readUInt16LE(i + 8);
      const cdSize = buf.readUInt32LE(i + 12);
      const cdOffset = buf.readUInt32LE(i + 16);
      if (countDisk !== count) continue;
      // KA24-230: ZIP64-сентинелы и многотомность EOCD не поддерживаются.
      if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) continue;
      if (buf.readUInt16LE(i + 4) !== 0 || buf.readUInt16LE(i + 6) !== 0) continue;
      if (cdOffset + cdSize !== base + i) continue;
      if (count === 0 ? cdSize !== 0 : cdSize < count * 46) continue;
      return { count, cdSize, cdOffset, eocdAt: i };
    }
  }
  throw new Error('repair-zip: не найден конец архива (EOCD)');
}
function parseZipEntries(cdBuf, expectedCount) {
  const entries = new Map();
  if (!cdBuf || typeof cdBuf.length !== 'number' || typeof cdBuf.readUInt32LE !== 'function')
    return entries;
  const seenFold = new Set();
  let p = 0;
  while (p + 46 <= cdBuf.length && cdBuf.readUInt32LE(p) === 0x02014b50) {
    const flags = cdBuf.readUInt16LE(p + 8);
    const method = cdBuf.readUInt16LE(p + 10);
    const crc = cdBuf.readUInt32LE(p + 16);
    const compressed = cdBuf.readUInt32LE(p + 20);
    const uncompressed = cdBuf.readUInt32LE(p + 24);
    const nameLen = cdBuf.readUInt16LE(p + 28);
    const extraLen = cdBuf.readUInt16LE(p + 30);
    const commentLen = cdBuf.readUInt16LE(p + 32);
    const localOffset = cdBuf.readUInt32LE(p + 42);
    const diskStart = cdBuf.readUInt16LE(p + 34);
    if (p + 46 + nameLen + extraLen + commentLen > cdBuf.length) {
      throw new Error('repair-zip: запись каталога выходит за его пределы');
    }
    const name = cdBuf.toString('utf8', p + 46, p + 46 + nameLen);
    // KA24-230: ZIP64-сентинелы (0xffffffff) и disk-number — отказ: наш путь такие архивы не читает, размеры не выдумываем.
    if (
      compressed === 0xffffffff ||
      uncompressed === 0xffffffff ||
      localOffset === 0xffffffff ||
      diskStart !== 0
    ) {
      throw new Error('repair-zip: ZIP64/мультидиск не поддерживается: ' + name);
    }
    // ZIP64 extra field (0x0001) — тот же отказ.
    let x = p + 46 + nameLen; // DH1404D16-ZDV01 проверка после цикла читает x в той же области
    for (; x + 4 <= p + 46 + nameLen + extraLen; ) {
      const fieldId = cdBuf.readUInt16LE(x);
      const fieldSize = cdBuf.readUInt16LE(x + 2);
      if (fieldId === 0x0001) throw new Error('repair-zip: ZIP64 extra: ' + name);
      // KL13-230: malformed extra — отказ, не молчаливая акцептация.
      if (x + 4 + fieldSize > p + 46 + nameLen + extraLen)
        throw new Error('repair-zip: битое extra-поле записи ' + name);
      x += 4 + fieldSize;
    }
    if (extraLen && x !== p + 46 + nameLen + extraLen)
      throw new Error('repair-zip: битое extra-поле записи ' + name);
    // ПРЕМОНТ230: traversal в имени и неподдерживаемый метод сжатия — отказ на разборе каталога, а не при записи файла.
    if (!isSafeRelPath(name)) throw new Error('repair-zip: небезопасное имя записи ' + name);
    // HI17-230: зашифрованная запись (бит 0/6) не распаковывается нашим путём — отказ на разборе, а не мусор вместо файла.
    if (flags & 0x41) throw new Error('repair-zip: зашифрованная запись ' + name);
    if (method !== 0 && method !== 8) {
      throw new Error('repair-zip: неподдерживаемый метод сжатия ' + method + ' записи ' + name);
    }
    if (seenFold.has(foldRelPath(name)))
      throw new Error('repair-zip: дублирующаяся запись ' + name);
    seenFold.add(foldRelPath(name));
    entries.set(name, { name, method, crc, compressed, uncompressed, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  // HI17-230: мусор/обрубок после каталога — каталог не тот, что заявлен.
  if (p !== cdBuf.length) {
    throw new Error('repair-zip: лишние байты после каталога архива');
  }
  if (expectedCount != null && entries.size !== expectedCount) {
    throw new Error(
      'repair-zip: каталог архива неполон (' + entries.size + ' из ' + expectedCount + ')',
    );
  }
  return entries;
}

// ---------- Докачка битых файлов single-range запросами ----------
// Проверено на реальном ассете v2.2.6: GitHub Releases отдаёт single-range (HTTP 206) и НЕ отдаёт multi-range (501). Поэтому каждый кусок — отдельный запрос с одним Range. Ответ 200 вместо
// 206 = range недоступен: честный отказ, дальше — полная переустановка.
function defaultFetchRange(url, start, end) {
  const expected = end - start + 1;
  return new Promise((resolve, reject) => {
    const attempt = (currentUrl, redirectsLeft) => {
      const lib = currentUrl.startsWith('https:') ? https : http;
      const req = lib.get(
        currentUrl,
        { headers: { Range: 'bytes=' + start + '-' + end, 'User-Agent': 'BlitzStats-Repair' } },
        (res) => {
          if (
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location &&
            redirectsLeft > 0
          ) {
            res.resume();
            attempt(new URL(res.headers.location, currentUrl).toString(), redirectsLeft - 1);
            return;
          }
          if (res.statusCode !== 206) {
            // Не 206 — тело не качаем: сервер, игнорирующий Range, отдал бы весь ремонтный zip (~сотни МБ) в память до отказа. Статус честно уходит наверх, отказ — в fetchRangeChecked.
            res.destroy();
            resolve({ status: res.statusCode, buffer: Buffer.alloc(0), total: null });
            return;
          }
          const chunks = [];
          let received = 0;
          let settled = false;
          res.on('data', (c) => {
            received += c.length;
            if (received > expected) {
              // Ответ больше запрошенного диапазона: обрываем, а не копим в RAM до конца загрузки.
              if (!settled) {
                settled = true;
                const err = new Error(
                  'Range-ответ больше запрошенного: уже ' +
                    received +
                    ' ' +
                    bytesWord(received) +
                    ' из ' +
                    expected, // П28OH28
                );
                err.code = 'range-too-large';
                reject(err);
              }
              req.destroy();
              return;
            }
            chunks.push(c);
          });
          res.on('error', (e) => {
            if (!settled) {
              settled = true;
              reject(e);
            }
          });
          res.on('end', () => {
            if (settled) return;
            settled = true;
            const range = String(res.headers['content-range'] || '');
            const m = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i); // П31ZLK05 sweep: total только у согласованного диапазона
            const rStart = m ? Number(m[1]) : null;
            const rEnd = m ? Number(m[2]) : null;
            const rTotal = m ? Number(m[3]) : null;
            const rValid =
              Number.isSafeInteger(rStart) &&
              Number.isSafeInteger(rEnd) &&
              Number.isSafeInteger(rTotal) &&
              rStart <= rEnd &&
              rEnd < rTotal;
            resolve({
              status: res.statusCode,
              buffer: Buffer.concat(chunks),
              total: rValid ? rTotal : null,
            });
          });
        },
      );
      req.setTimeout(60000, () => req.destroy(new Error('repair: таймаут загрузки')));
      req.on('error', reject);
    };
    attempt(url, 5);
  });
}
async function fetchRangeChecked(fetchRange, url, start, end, timeoutMs) {
  let r;
  try {
    // JU24-230: timeoutMs вызывающего честно ограничивает ожидание Range-ответа; зависший fetchRange не вешает ремонт навсегда.
    if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
      let timer = null;
      try {
        r = await Promise.race([
          fetchRange(url, start, end),
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => {
              const err = new Error('Range-запрос превысил таймаут ' + timeoutMs + ' мс');
              err.code = 'range-timeout';
              reject(err);
            }, timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } else {
      r = await fetchRange(url, start, end);
    }
  } catch (e) {
    // IO33-230: вызывающий различает ошибки по code — голый throw из fetchRange получает код, исходный код сохраняется.
    if (e && e.code) throw e;
    const err = new Error('Range-запрос упал: ' + String((e && e.message) || e));
    err.code = 'range-fetch-failed';
    throw err;
  }
  if (
    !r ||
    typeof r !== 'object' ||
    typeof r.status !== 'number' ||
    r.status < 100 ||
    r.status > 599 || // ПDH2254D16-ZKA05 sweep: статус вне 100..599 — битый ответ и в ремонтном Range
    !r.buffer ||
    typeof r.buffer.length !== 'number'
  ) {
    const err = new Error('Range-ответ повреждён');
    err.code = 'range-bad-response';
    throw err;
  }
  if (r.status === 200) {
    const err = new Error('сервер не отдаёт Range (HTTP 200 вместо 206)');
    err.code = 'range-unavailable';
    throw err;
  }
  if (r.status !== 206) {
    const err = new Error('Range-запрос отклонён: HTTP ' + r.status);
    err.code = 'range-http-' + r.status;
    throw err;
  }
  if (r.buffer.length !== end - start + 1) {
    const err = new Error(
      'Range-ответ обрезан: получено ' +
        r.buffer.length +
        ' ' +
        bytesWord(r.buffer.length) +
        ' из ' +
        (end - start + 1), // П28OH28
    );
    err.code = 'range-short';
    throw err;
  }
  return r;
}
// Скачивает только запрошенные записи ремонтного zip в stagingDir (зеркало путей манифеста). Каждый файл сверяется с подписанным манифестом (размер + SHA-256) ДО записи в staging: не сошёлся —
// файл не применяется, ремонт честно падает.
async function downloadRepairFiles(opts) {
  const o = opts || {};
  const fetchRange = o.fetchRange || defaultFetchRange;
  const url = o.url;
  // HI18-230: дубли paths — одно скачивание и один счётчик прогресса.
  const paths = Array.isArray(o.paths) ? Array.from(new Set(o.paths)) : [];
  const manifest = o.manifest || { files: {} };
  // Небезопасный/неизвестный путь — честная ошибка ДО сети, а не молча отброшенный файл при «успешной» докачке остальных.
  const seenFoldPaths = new Set(); // DH1404D16-ZDV05 fold-дубль докачки — отказ до сети
  for (const rel of paths) {
    if (!isSafeRelPath(rel)) throw new Error('repair: небезопасный путь ' + rel);
    if (seenFoldPaths.has(foldRelPath(rel)))
      throw new Error('repair: дублирующийся путь докачки ' + rel); // DH1404D16-ZDV05
    seenFoldPaths.add(foldRelPath(rel));
    if (!Object.hasOwn(manifest.files || {}, rel)) {
      throw new Error('repair: файла нет в манифесте: ' + rel);
    }
    // KX16: форма want (size/sha256) проверяется до сети, не после probe+tail.
    const want = manifest.files[rel];
    const wantSize = want && typeof want === 'object' ? want.size : null;
    const wantSha = want && typeof want === 'object' ? want.sha256 : null;
    if (!Number.isInteger(wantSize) || wantSize < 0 || !/^[0-9a-f]{64}$/.test(wantSha || '')) {
      throw new Error('repair: битая запись манифеста: ' + rel);
    }
  }
  const stagingDir = o.stagingDir;
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  // ПAP-230: докачивать нечего — сеть не трогаем вообще.
  if (!paths.length) return { downloaded: [], downloadedBytes: 0, archiveBytes: 0, entries: 0 };
  // HI19-230: stagingDir/url валидируются ДО сети, а не после скачивания.
  if (typeof stagingDir !== 'string' || !stagingDir) {
    throw new Error('repair: не задан каталог staging');
  }
  if (typeof url !== 'string' || !url) throw new Error('repair: не задан URL ремонтного архива');
  // JU24-230: общий дедлайн докачки из timeoutMs (если задан).
  const deadline =
    typeof o.timeoutMs === 'number' && Number.isFinite(o.timeoutMs) && o.timeoutMs > 0
      ? Date.now() + o.timeoutMs
      : null;
  const remainingMs = () => {
    if (!deadline) return undefined;
    const left = deadline - Date.now();
    if (left <= 0) {
      const err = new Error('докачка ремонта превысила таймаут ' + o.timeoutMs + ' мс');
      err.code = 'range-timeout';
      throw err;
    }
    return left;
  };
  const probe = await fetchRangeChecked(fetchRange, url, 0, 0, remainingMs());
  const total = probe.total;
  if (!total) throw new Error('repair-zip: сервер не сообщил размер архива');
  const tailSize = Math.min(total, 4 * 1024 * 1024 + 65536);
  const tail = await fetchRangeChecked(fetchRange, url, total - tailSize, total - 1, remainingMs());
  const eocd = parseZipCentralDirectory(tail.buffer, total - tailSize);
  let cdBuf;
  const cdStartInTail = eocd.cdOffset - (total - tailSize);
  if (cdStartInTail >= 0) {
    cdBuf = tail.buffer.subarray(cdStartInTail, cdStartInTail + eocd.cdSize);
  } else {
    const cd = await fetchRangeChecked(
      fetchRange,
      url,
      eocd.cdOffset,
      eocd.cdOffset + eocd.cdSize - 1,
      remainingMs(),
    );
    cdBuf = cd.buffer;
  }
  const entries = parseZipEntries(cdBuf, eocd.count);
  const downloaded = [];
  let downloadedBytes = 0;
  for (const rel of paths) {
    const want = manifest.files[rel];
    if (!want) throw new Error('repair: файла нет в манифесте: ' + rel);
    const entry = entries.get(rel);
    if (!entry) throw new Error('repair-zip: нет записи ' + rel);
    if (entry.uncompressed !== want.size) {
      throw new Error('repair-zip: размер записи ' + rel + ' не совпадает с манифестом');
    }
    // Сжатое тело легитимной записи не бывает заметно больше исходного файла (deflate несжимаемого добавляет лишь служебные байты): запись, заявляющая гигабайты сжатого тела для маленького файла,
    // — подмена, качать её нельзя.
    const maxCompressed = want.size + Math.max(65536, Math.ceil(want.size / 100));
    if (entry.compressed > maxCompressed) {
      const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
      err.code = 'repair-hash-mismatch';
      err.path = rel;
      throw err;
    }
    const head = await fetchRangeChecked(
      fetchRange,
      url,
      entry.localOffset,
      entry.localOffset + 29,
      remainingMs(),
    );
    if (head.buffer.readUInt32LE(0) !== 0x04034b50) {
      throw new Error('repair-zip: битый локальный заголовок ' + rel);
    }
    const nameLen = head.buffer.readUInt16LE(26);
    const extraLen = head.buffer.readUInt16LE(28);
    // KL12-230: имя local-header обязано совпадать с central.
    if (nameLen > 0) {
      const nm = await fetchRangeChecked(
        fetchRange,
        url,
        entry.localOffset + 30,
        entry.localOffset + 29 + nameLen,
        remainingMs(),
      );
      if (nm.buffer.toString('utf8') !== entry.name)
        throw new Error('repair-zip: local-имя не совпадает с каталогом: ' + rel);
    } else throw new Error('repair-zip: пустое local-имя: ' + rel);
    const dataStart = entry.localOffset + 30 + nameLen + extraLen;
    let data = Buffer.alloc(0);
    if (entry.compressed > 0) {
      const body = await fetchRangeChecked(
        fetchRange,
        url,
        dataStart,
        dataStart + entry.compressed - 1,
        remainingMs(),
      );
      downloadedBytes += body.buffer.length;
      if (entry.method === 8) {
        try {
          // Лимит от подписанного манифеста: deflate-бомба (заявлено мало, тело раздувается в сотни МБ) отклоняется на границе размера файла, а не после выделения всей памяти (OOM).
          data = zlib.inflateRawSync(body.buffer, {
            maxOutputLength: Math.max(want.size, 1),
          });
        } catch (_e) {
          const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
          err.code = 'repair-hash-mismatch';
          err.path = rel;
          throw err;
        }
      } else if (entry.method === 0) {
        data = body.buffer;
      } else {
        throw new Error('repair-zip: неподдерживаемое сжатие записи ' + rel);
      }
    }
    // KL12-230: CRC central сверяется с данными, не только sha манифеста.
    if (crc32(data) !== entry.crc) throw new Error('repair-zip: CRC записи не сходится: ' + rel);
    if (data.length !== want.size || sha256Buffer(data) !== want.sha256) {
      const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
      err.code = 'repair-hash-mismatch';
      err.path = rel;
      throw err;
    }
    const dest = path.join(stagingDir, rel);
    if (hasSymlinkComponent(stagingDir, dest)) {
      throw new Error('repair: staging-путь проходит через симлинк: ' + rel);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const destTmp = repairTmpPath(dest);
    writeTmpExclusiveSync(destTmp, data);
    fs.renameSync(destTmp, dest);
    downloaded.push(rel);
    if (onProgress) {
      try {
        onProgress({ done: downloaded.length, total: paths.length, path: rel, downloadedBytes });
      } catch (_e) {
        /* прогресс не роняет ремонт */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
  return { downloaded, downloadedBytes, archiveBytes: total, entries: entries.size };
}

// Распил порция 2 (2.3.0): применение ремонта (isLockedClassPath, журнал/откат/восстановление, applyRepair) — в integrity-core3.js дословно; реэкспорт теми же ссылками, API прежний.
const Core3 = require('./integrity-core3.js');
const { isLockedClassPath, writeJournal, rollbackJournalFiles } = Core3;
const { recoverRepairJournal, applyRepair } = Core3;

module.exports = {
  crc32,
  writeRepairZip,
  parseZipCentralDirectory,
  parseZipEntries,
  defaultFetchRange,
  downloadRepairFiles,
  isLockedClassPath,
  writeJournal,
  rollbackJournalFiles,
  recoverRepairJournal,
  applyRepair,
  verifyStagedAsar,
};
