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
  // ПДБЛОК230: '' и true раньше давали 1 (Number('')=0 -> clamp min,
  // Number(true)=1). Опция — только число или числовая строка.
  let n = null;
  if (typeof value === 'number' && Number.isFinite(value)) n = value;
  else if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) n = Number(value);
  if (n == null) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// sha512 канала: реальный — 88 симв. base64 с '=='. Здесь граница
// мягче строгой (кэш проверяет строго в delta-cache): отбрасываем
// явный мусор ('x', пробелы), а не переключаемся молча на другой файл.
function isPlausibleSha512(value) {
  return typeof value === 'string' && /^[A-Za-z0-9+/]{4,}={0,2}$/.test(value);
}

function formatBytes(n) {
  // ПДБЛОК230: невозможное (отрицательное/Infinity/NaN/не-число) —
  // «—», а не честный на вид «0 Б»: 0 байт и мусор входа — разные вещи.
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
  // ПЛОК3-230: промоция на каждой ступени (1023,6 Б — «1 КБ», не
  // «1024 Б») и ГБ вместо «1048576,0 МБ».
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const rounded = unit < 2 ? Math.round(value) : Math.round(value * 10) / 10;
  if (rounded >= 1024 && unit < units.length - 1) {
    unit++;
    return (unit < 2 ? '1' : '1,0') + ' ' + units[unit];
  }
  return (unit < 2 ? String(rounded) : rounded.toFixed(1).replace('.', ',')) + ' ' + units[unit];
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
  if (json && typeof json === 'object' && !Buffer.isBuffer(input) && typeof input !== 'string') {
    // ПДБЛОК230: объект-вход обходил лимит размера буфера/строки.
    let approx = 0;
    try {
      approx = Buffer.byteLength(JSON.stringify(json), 'utf8');
    } catch {
      throw deltaError('blockmap-parse', 'blockmap: объект не сериализуется');
    }
    if (approx > MAX_BLOCKMAP_BYTES) {
      throw deltaError('blockmap-too-large', 'blockmap больше 16 МБ (объект)');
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
  // ПДБЛОК230: version строго 2, offset строго число 0. Раньше version
  // мог отсутствовать (computePlan сравнивал два undefined — равны), а
  // offset '0'/null/false приводился к 0.
  if (json.version !== 2) {
    throw deltaError(
      'blockmap-version',
      'blockmap: version должен быть 2, получен ' + json.version,
    );
  }
  if (file.offset !== 0) {
    throw deltaError('blockmap-offset', 'blockmap: offset должен быть числом 0');
  }
  let total = 0;
  for (let i = 0; i < file.sizes.length; i++) {
    const size = file.sizes[i];
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw deltaError('blockmap-parse', 'blockmap: битый размер блока #' + i);
    }
    if (
      typeof file.checksums[i] !== 'string' ||
      !file.checksums[i] ||
      file.checksums[i].length > MAX_CHECKSUM_CHARS ||
      // AE4b: checksum — base64-алфавит app-builder; мусор вида '!!!'
      // раньше проходил и молча превращал copy-блоки в download.
      !/^[A-Za-z0-9+/=_-]+$/.test(file.checksums[i])
    ) {
      throw deltaError('blockmap-parse', 'blockmap: битый checksum блока #' + i);
    }
    total += size;
    if (!Number.isSafeInteger(total)) {
      throw deltaError('blockmap-parse', 'blockmap: суммарный размер вне безопасного целого');
    }
  }
  return {
    version: 2,
    name: typeof file.name === 'string' && file.name ? file.name.slice(0, 256) : 'file',
    offset: 0,
    // Копии, не алиасы входа: правка исходного объекта не меняет карту.
    checksums: file.checksums.slice(),
    sizes: file.sizes.slice(),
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
  for (const map of [oldMap, newMap]) {
    if (
      !map ||
      !Array.isArray(map.checksums) ||
      !Array.isArray(map.sizes) ||
      map.checksums.length !== map.sizes.length ||
      map.checksums.length === 0 ||
      map.checksums.length > MAX_BLOCKMAP_BLOCKS
    ) {
      throw deltaError('blockmap-parse', 'computePlan: карта без checksums/sizes одной длины');
    }
    // AE4a: карта «из руки» обязана пройти те же проверки, что
    // parseBlockMap: дробные/отрицательные размеры и мусорные checksum
    // раньше давали дробный план и невалидные Range.
    let sum = 0;
    for (let i = 0; i < map.sizes.length; i++) {
      if (!Number.isSafeInteger(map.sizes[i]) || map.sizes[i] <= 0) {
        throw deltaError('blockmap-parse', 'computePlan: битый размер блока #' + i);
      }
      if (
        typeof map.checksums[i] !== 'string' ||
        !map.checksums[i] ||
        map.checksums[i].length > MAX_CHECKSUM_CHARS ||
        !/^[A-Za-z0-9+/=_-]+$/.test(map.checksums[i])
      ) {
        throw deltaError('blockmap-parse', 'computePlan: битый checksum блока #' + i);
      }
      sum += map.sizes[i];
      if (!Number.isSafeInteger(sum)) {
        throw deltaError('blockmap-parse', 'computePlan: суммарный размер вне безопасного целого');
      }
    }
    if (map.totalSize !== sum) {
      throw deltaError('blockmap-parse', 'computePlan: totalSize не равен сумме блоков');
    }
    if (map.blockCount != null && map.blockCount !== map.sizes.length) {
      throw deltaError('blockmap-parse', 'computePlan: blockCount не равен числу блоков');
    }
  }
  if (oldMap.version !== 2 || newMap.version !== 2) {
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
        last.blocks += 1;
      } else {
        rawOps.push({
          kind: 'copy',
          newStart: newOffset,
          newEnd: newOffset + size,
          oldStart: found.offset,
          oldEnd: found.offset + size,
          blocks: 1,
        });
      }
    } else {
      changedBlocks += 1;
      const last = rawOps[rawOps.length - 1];
      if (last && last.kind === 'download') {
        last.newEnd += size;
        last.blocks += 1;
      } else {
        rawOps.push({ kind: 'download', newStart: newOffset, newEnd: newOffset + size, blocks: 1 });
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
      // ПДБЛОК230: copy-просвет, сконвертированный в download, — тоже
      // изменённые блоки; раньше лог дельты их занижал.
      changedBlocks += prev.blocks || 0;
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
    ops: ops.map((op) => {
      const clean = { kind: op.kind, newStart: op.newStart, newEnd: op.newEnd };
      if (op.kind === 'copy') {
        clean.oldStart = op.oldStart;
        clean.oldEnd = op.oldEnd;
      }
      return clean;
    }),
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
  const chunk =
    Number.isSafeInteger(chunkBytes) && chunkBytes > 0
      ? Math.min(1024 * 1024 * 1024, chunkBytes)
      : DEFAULT_CHUNK_BYTES;
  const ranges = [];
  for (const op of Array.isArray(ops) ? ops : []) {
    if (!op || op.kind !== 'download') continue;
    // ПДБЛОК230: дробные/отрицательные границы из невалидных ops не
    // клампятся в «почти верный» Range, а пропускаются как невозможные.
    if (
      !Number.isSafeInteger(op.newStart) ||
      !Number.isSafeInteger(op.newEnd) ||
      op.newStart < 0 ||
      op.newEnd <= op.newStart
    ) {
      continue;
    }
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
    // AE4b: сырой URL в ошибку не кладём — в нём могут быть credentials,
    // а ошибки попадают в логи/отчёты.
    throw deltaError('bad-url', 'некорректный URL установщика');
  }
  // ПДБЛОК230: только https (http — лишь loopback тестового фида,
  // сеть всё равно отрежет http без allowHttp); file:// и прочие
  // схемы — отказ, а не «file://...blockmap». Credentials срезаем:
  // возвращаемый URL попадает в логи.
  const loopback =
    u.protocol === 'http:' &&
    (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
  if (u.protocol !== 'https:' && !loopback) {
    throw deltaError('bad-url', 'нужен https URL установщика');
  }
  // AE4c: blockmap выводится только из .exe установщика; корень сайта
  // раньше давал 'https://example.com/.blockmap'.
  if (!/\.exe$/i.test(u.pathname)) {
    throw deltaError('bad-url', 'URL установщика должен оканчиваться на .exe');
  }
  u.username = '';
  u.password = '';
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
// ПДБЛОК230: BOM срезается; запись files[] собирается целиком
// независимо от порядка полей (sha512/size до url раньше игнорировались
// и парсер молча брал ВТОРОЙ файл); дубли top-level ключей — первый
// побеждает, не последний; size через coerceSize (0/мусор -> null),
// sha512 — только правдоподобный base64, иначе null.
function stripYamlComment(line) {
  // AE3b: YAML-комментарий — '#' в начале или после пробела, вне кавычек.
  // '#' внутри URL (fragment) комментарием не является.
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      return line.slice(0, i).replace(/\s+$/, '');
    }
  }
  return line;
}

function parseLatestYml(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);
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
  let filesSeen = false;
  let entry = null; // текущая запись files[]
  let firstEntry = null; // используется только первая запись
  let entryCount = 0;
  const topSeen = new Set();
  const applyField = (key, value) => {
    if (!entry || entryCount > 1) return;
    // AE3c: первое вхождение поля побеждает, даже если оно битое:
    // дубль sha512 (битый + валидный) раньше молча брал второй.
    if (entry.seen.has(key)) return;
    entry.seen.add(key);
    if (key === 'url') entry.url = unquoteYaml(value);
    else if (key === 'sha512') {
      const v = unquoteYaml(value);
      entry.sha512 = isPlausibleSha512(v) ? v : null;
    } else if (key === 'size') entry.size = coerceSize(unquoteYaml(value));
    else if (key === 'blockMapSize') entry.blockMapSize = coerceSize(unquoteYaml(value));
  };
  const startEntry = () => {
    entryCount += 1;
    entry = { url: null, sha512: null, size: null, blockMapSize: null, seen: new Set() };
    if (entryCount === 1) firstEntry = entry;
  };
  for (const rawLine of lines) {
    const line = stripYamlComment(rawLine);
    if (!line.trim()) continue;
    if (/^files:\s*$/.test(line)) {
      // Дубликат секции files: — первая побеждает, вторая игнорируется.
      inFiles = !filesSeen;
      filesSeen = true;
      entry = null;
      continue;
    }
    if (inFiles && /^\S/.test(line)) {
      inFiles = false;
      entry = null;
    }
    if (inFiles) {
      // AE3a: голый '-' — начало новой записи; её поля не доклеиваются
      // к предыдущей (Franken-запись из двух файлов).
      if (/^\s*-\s*$/.test(line)) {
        startEntry();
        continue;
      }
      let m = line.match(/^\s*-\s+([A-Za-z][A-Za-z0-9]*):\s*(.+?)\s*$/);
      if (m) {
        startEntry();
        applyField(m[1], m[2]);
        continue;
      }
      m = line.match(/^\s+([A-Za-z][A-Za-z0-9]*):\s*(.+?)\s*$/);
      if (m) applyField(m[1], m[2]);
      continue;
    }
    let m = line.match(/^version:\s*(.+?)\s*$/);
    if (m && !topSeen.has('version')) {
      topSeen.add('version');
      out.version = unquoteYaml(m[1]);
    }
    m = line.match(/^stagingPercentage:\s*(.+?)\s*$/);
    if (m && !topSeen.has('stagingPercentage')) {
      topSeen.add('stagingPercentage');
      const v = unquoteYaml(m[1]);
      const pct = /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN;
      out.stagingPercentage = pct >= 0 && pct <= 100 ? pct : null;
    }
    m = line.match(/^path:\s*(.+?)\s*$/);
    if (m && !topSeen.has('path')) {
      topSeen.add('path');
      out.path = unquoteYaml(m[1]);
    }
  }
  let entryShaSeen = false;
  if (firstEntry) {
    out.url = firstEntry.url;
    out.sha512 = firstEntry.sha512;
    out.size = firstEntry.size;
    out.blockMapSize = firstEntry.blockMapSize;
    entryShaSeen = firstEntry.seen.has('sha512');
  }
  return finishLatestYml(out, raw, entryShaSeen);
}

function finishLatestYml(out, raw, entryShaSeen) {
  // Top-level sha512 — только legacy-форма без sha512 в записи files[];
  // битый sha512 записи не «лечится» чужим значением из другой секции.
  if (!out.sha512 && !entryShaSeen) {
    for (const rawLine of raw.split(/\r?\n/)) {
      const m = stripYamlComment(rawLine).match(/^sha512:\s*(.+?)\s*$/);
      if (m) {
        const v = unquoteYaml(m[1]);
        out.sha512 = isPlausibleSha512(v) ? v : null;
        break;
      }
    }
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
  isPlausibleSha512,
};
