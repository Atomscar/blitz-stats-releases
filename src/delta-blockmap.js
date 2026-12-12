// delta-blockmap.js — П9 2.2.8: распил delta-update.js (1258 строк) без
// изменения поведения: константы, blockmap, план дельты, latest.yml.

const zlib = require('node:zlib');

const CACHE_META_NAME = 'delta-cache.json';
const MAX_BLOCKMAP_BYTES = 16 * 1024 * 1024;
// Потолки враждебного blockmap (ПДЕЛЬТА, 2.2.8): реальный установщик
// ~760 МБ при блоках ~16 КБ — это ~50 тыс. блоков; лимит в 20 раз выше
// реального, но JSON из миллионов микро-блоков память не съест.
const MAX_BLOCKMAP_BLOCKS = 1000000;
const MAX_CHECKSUM_CHARS = 256;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const DEFAULT_MERGE_GAP_BYTES = 64 * 1024;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_MAX_DOWNLOAD_RATIO = 0.92;

function deltaError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Размер из канала/кэша/опций: число или числовая строка -> целое > 0,
// всё остальное -> null. Строковый size в meta раньше проходил readCache
// и вечно давал size-mismatch в validateCache (мёртвый кэш без лечения).
function coerceSize(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Числовая опция с границами: мусор (NaN/Infinity/строка) -> дефолт,
// дробное -> floor, выход за границы -> clamp. Валидация на границе
// модуля: concurrency/retries/chunk NaN раньше давали дробные Range,
// вечный цикл splitRanges на отрицательном chunk и т.п.
function intOption(value, fallback, min, max) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function formatBytes(n) {
  const raw = Number(n);
  // Отрицательное/Infinity/NaN в UI прогресса — не размер, а мусор
  // входа: честный ноль вместо «-5 Б» / «Infinity МБ».
  const v = Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (v < 1024) return Math.round(v) + ' Б';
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
    // Лимит 16 МБ — и для строки, не только для Buffer: строка в 17,8 МБ
    // раньше принималась и парсилась целиком в память.
    if (Buffer.byteLength(data, 'utf8') > MAX_BLOCKMAP_BYTES) {
      throw deltaError('blockmap-too-large', 'blockmap больше 16 МБ (строка)');
    }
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
  if (file.checksums.length > MAX_BLOCKMAP_BLOCKS) {
    throw deltaError(
      'blockmap-too-large',
      'blockmap: блоков ' + file.checksums.length + ', лимит ' + MAX_BLOCKMAP_BLOCKS,
    );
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
    if (
      typeof file.checksums[i] !== 'string' ||
      !file.checksums[i] ||
      file.checksums[i].length > MAX_CHECKSUM_CHARS
    ) {
      throw deltaError('blockmap-parse', 'blockmap: битый checksum блока #' + i);
    }
    total += size;
    if (!Number.isSafeInteger(total)) {
      throw deltaError('blockmap-parse', 'blockmap: суммарный размер вне безопасного целого');
    }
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
  const mergeGap = intOption(o.mergeGapBytes, DEFAULT_MERGE_GAP_BYTES, 0, 64 * 1024 * 1024);
  if (oldMap.version !== newMap.version) {
    throw deltaError(
      'blockmap-version',
      'версии blockmap различаются (' + oldMap.version + ' и ' + newMap.version + ')',
    );
  }
  // Ключ — checksum+size: дубль checksum с другим размером раньше
  // занимал запись, и подходящий по размеру блок позже не находился —
  // лишняя сеть вместо copy. Размер первым: префикс однозначен.
  const oldByChecksum = new Map();
  let oldOffset = 0;
  for (let i = 0; i < oldMap.checksums.length; i++) {
    const key = oldMap.sizes[i] + ':' + oldMap.checksums[i];
    if (!oldByChecksum.has(key)) {
      oldByChecksum.set(key, { offset: oldOffset, size: oldMap.sizes[i] });
    }
    oldOffset += oldMap.sizes[i];
  }
  const rawOps = [];
  let newOffset = 0;
  let changedBlocks = 0;
  for (let i = 0; i < newMap.checksums.length; i++) {
    const size = newMap.sizes[i];
    const found = oldByChecksum.get(size + ':' + newMap.checksums[i]);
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
  // Дробный chunk давал дробные диапазоны (невалидный Range),
  // отрицательный — бесконечный цикл. Нормализация на границе.
  const rawChunk = Number(chunkBytes);
  const chunk =
    Number.isFinite(rawChunk) && rawChunk > 0
      ? Math.min(1024 * 1024 * 1024, Math.max(1, Math.floor(rawChunk)))
      : DEFAULT_CHUNK_BYTES;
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
  let u;
  try {
    u = new URL(String(installerUrl));
  } catch {
    throw deltaError('bad-url', 'некорректный URL установщика: ' + installerUrl);
  }
  // Query/hash установщика (подписанный токен чужого файла) в URL
  // blockmap не тащим: с ним CDN отдаёт 403/404 и дельта мертва.
  u.search = '';
  u.hash = '';
  u.pathname = u.pathname + '.blockmap';
  return u.toString();
}

// YAML-скаляр: снимаем парные кавычки ('...' с удвоением '' внутри и
// "..."). Кавычки на sha512 — валидный YAML; без снятия сверка sha512
// падала всегда, хотя канал целый. Подпись канала при этом не
// ослабляется: сверяется то же значение, просто без YAML-обёртки.
function unquoteYaml(value) {
  const v = String(value);
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') {
    return v.slice(1, -1);
  }
  return v;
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
    stagingPercentage: null, // 2.2.8 (А2 п.22)
    path: null,
  };
  let inFiles = false;
  let firstFileDone = false;
  for (const line of lines) {
    let m = line.match(/^version:\s*(\S+)\s*$/);
    if (m) out.version = unquoteYaml(m[1]);
    m = line.match(/^stagingPercentage:\s*['"]?(\d+(?:\.\d+)?)['"]?\s*$/);
    if (m) {
      const pct = Number(m[1]);
      out.stagingPercentage = pct >= 0 && pct <= 100 ? pct : null;
    }
    m = line.match(/^path:\s*(\S+)\s*$/);
    if (m) out.path = unquoteYaml(m[1]);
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
      out.url = unquoteYaml(m[1]);
      continue;
    }
    m = line.match(/^\s+sha512:\s*(\S+)\s*$/);
    if (m && out.url && !out.sha512) out.sha512 = unquoteYaml(m[1]);
    m = line.match(/^\s+size:\s*['"]?(\d+)['"]?\s*$/);
    if (m && out.url && out.size == null) out.size = Number(m[1]);
    m = line.match(/^\s+blockMapSize:\s*['"]?(\d+)['"]?\s*$/);
    if (m && out.url && out.blockMapSize == null) out.blockMapSize = Number(m[1]);
  }
  if (!out.sha512) {
    const m = String(text || '').match(/^sha512:\s*(\S+)\s*$/m);
    if (m) out.sha512 = unquoteYaml(m[1]);
  }
  return out;
}

module.exports = {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  MAX_BLOCKMAP_BLOCKS,
  MAX_CHECKSUM_CHARS,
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
};
