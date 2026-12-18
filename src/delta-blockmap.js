// delta-blockmap.js — константы, blockmap, план дельты; latest.yml и
// formatBytes — delta-latest-yml.js (ratchet ≤600), реэкспорт ниже.

const zlib = require('node:zlib');
const { hasDuplicateJsonKeys, bytesWord } = require('./delta-blockmap-core230.js'); // П28OH28

const CACHE_META_NAME = 'delta-cache.json';
const MAX_BLOCKMAP_BYTES = 16 * 1024 * 1024;
// Потолки враждебного blockmap (ПДЕЛЬТА): реальный установщик ~760 МБ
// при блоках ~16 КБ — ~50 тыс. блоков; лимит в 20 раз выше реального.
const MAX_BLOCKMAP_BLOCKS = 1000000;
const MAX_CHECKSUM_CHARS = 256;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const DEFAULT_MERGE_GAP_BYTES = 64 * 1024;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_MAX_DOWNLOAD_RATIO = 0.92;

const DELTA_ERROR_BRAND = Symbol('blitz-delta-error');
function deltaError(code, message) {
  const err = new Error(message);
  err.code = code;
  err.isDeltaError = true; // GS16-230: публичный маркер; бренд ниже — доверенный
  // GK25-230: бренд доверенной ошибки — инжектированный fetch не
  // подделает code/status нашей классификации (delta-net).
  Object.defineProperty(err, DELTA_ERROR_BRAND, { value: true });
  return err;
}
// JM20-230: hook не маскирует ошибку; битый hook — терминальный счётчик hookFailures (повтор = рекурсия).
function noteSwallowedSafe(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_e) {
    noteSwallowedSafe.hookFailures = (noteSwallowedSafe.hookFailures || 0) + 1;
  }
}
function isDeltaError(e) {
  try {
    return (
      !!e && (typeof e === 'object' || typeof e === 'function') && e[DELTA_ERROR_BRAND] === true
    );
  } catch (_e) {
    noteSwallowedSafe(_e);
    return false;
  }
}

// Размер из канала/кэша/опций: число/числовая строка -> целое > 0, иначе null.
// П28LK28-LN03: паритет с js-yaml electron-updater и каноном staging
// (KL04): hex/octal/binary, 100.0, 100., 1e2 — то же число 100, что
// видит updater; дробное/underscore-формы (1_00 у js-yaml — строка) — null.
function coerceSize(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  let n = null;
  if (typeof value === 'number') n = value;
  else {
    const v = value.trim();
    if (/^[+-]?\d+$/.test(v)) n = Number(v);
    else if (
      /^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) ||
      /^[+-]?\d+[eE][+-]?\d+$/.test(v)
    )
      n = Number(v);
    else if (/^[+-]?0x[0-9a-fA-F]+$/.test(v)) n = Number.parseInt(v, 16);
    else if (/^[+-]?0o[0-7]+$/.test(v))
      n =
        Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 8) * (v[0] === '-' ? -1 : 1);
    else if (/^[+-]?0b[01]+$/.test(v))
      n =
        Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 2) * (v[0] === '-' ? -1 : 1);
  }
  return n != null && Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Числовая опция с границами: мусор -> дефолт, дробное -> floor, clamp.
function intOption(value, fallback, min, max) {
  // ПДБЛОК230: '' и true раньше давали 1 (Number('')=0 -> clamp min,
  // Number(true)=1). Опция — только число или числовая строка.
  let n = null;
  if (typeof value === 'bigint')
    return value > BigInt(max) ? max : value < BigInt(min) ? min : Number(value); // JM13-230
  if (typeof value === 'number' && Number.isFinite(value)) n = value;
  else if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) n = Number(value);
  if (n == null) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// sha512 канала: 88 симв. base64 с '=='; граница мягче строгой кэша.
function isPlausibleSha512(value) {
  // FS12-230: канонический последний символ (A/Q/g/w), не любой.
  return typeof value === 'string' && /^[A-Za-z0-9+/]{85}[AQgw]==$/.test(value);
}

// DE08: checksum — base64-алфавит с данными; одни paddingи ('====')
// или padding в середине — мусор, а не адрес блока. FV03: один символ
// '-'/'_' данных не несёт — нужна хотя бы одна буквенно-цифровая позиция.
function isValidBlockChecksum(value) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > MAX_CHECKSUM_CHARS ||
    !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value) ||
    !/[A-Za-z0-9]/.test(value)
  )
    return false;
  // GK15-230: padding возможен только в канонической base64-форме:
  // 'A==' (1 знак данных) не кодирует ни одного байта. Без padding
  // checksum остаётся непрозрачным id app-builder.
  const pad = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  if (!pad) return true;
  const dataLen = value.length - pad;
  return value.length % 4 === 0 && dataLen % 4 === (pad === 1 ? 3 : 2);
}

// JM07-230: length читается один раз, элементы — по индексу: Proxy с
// length-flip не уводит Array.from/iterator в миллионы get'ов за cap.
function snapshotBlockArray(raw, tooLargeCode) {
  if (!Array.isArray(raw)) return null;
  const len = raw.length;
  if (!Number.isSafeInteger(len) || len < 0 || len > MAX_BLOCKMAP_BLOCKS)
    throw deltaError(tooLargeCode, 'blockmap: блоков больше лимита ' + MAX_BLOCKMAP_BLOCKS);
  const out = new Array(len);
  for (let i = 0; i < len; i++) out[i] = raw[i];
  return out;
}
function parseBlockMap(input) {
  let data = input;
  if (Buffer.isBuffer(data)) {
    if (data.length > MAX_BLOCKMAP_BYTES) {
      throw deltaError(
        'blockmap-too-large',
        'blockmap больше 16 МБ: ' + data.length + ' ' + bytesWord(data.length),
      ); // П28OH28
    }
    // gzip magic 1f 8b; electron-updater в кэш пишет gzip, app-builder — тоже.
    if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
      try {
        data = zlib.gunzipSync(data, { maxOutputLength: MAX_BLOCKMAP_BYTES * 4 });
      } catch (e) {
        noteSwallowedSafe(e);
        throw deltaError('blockmap-parse', 'blockmap не распаковывается');
      }
    }
    data = data.toString('utf8');
  }
  let json = data;
  if (typeof data === 'string') {
    data = data.replace(/^\uFEFF/, ''); // IM05a-230: BOM как в latest.yml
    // Лимит 16 МБ — и для строки, не только для Buffer: строка в 17,8 МБ
    // раньше принималась и парсилась целиком в память.
    if (Buffer.byteLength(data, 'utf8') > MAX_BLOCKMAP_BYTES) {
      throw deltaError('blockmap-too-large', 'blockmap больше 16 МБ (строка)');
    }
    // FA04: дубли ключей JSON ({"version":3,"version":2}) маскировали версию.
    if (hasDuplicateJsonKeys(data)) {
      throw deltaError('blockmap-parse', 'blockmap: дублирующиеся ключи JSON');
    }
    try {
      json = JSON.parse(data);
    } catch (e) {
      noteSwallowedSafe(e);
      throw deltaError('blockmap-parse', 'blockmap не JSON');
    }
  }
  // FV05: снимок полей одним чтением каждого: stateful getter sizes[0]
  // (10 при проверке, 999 при slice) давал totalSize != sum(sizes).
  // Для объекта-входа снимок делается ДО оценки размера сериализацией.
  let version;
  let fileName;
  let fileOffset;
  let checksums;
  let sizes;
  try {
    // GK06-08-230: каждое поле читается РОВНО один раз в локальную:
    // stateful getter не подменит files/checksums/sizes после проверок.
    const files =
      json && (typeof json === 'object' || typeof json === 'function') ? json.files : null;
    if (!Array.isArray(files) || files.length !== 1) {
      // length выше — единственное чтение (JM07-230)
      throw deltaError('blockmap-parse', 'blockmap: ожидался ровно один файл в files[]');
    }
    const file = files[0];
    const rawChecksums =
      file && (typeof file === 'object' || typeof file === 'function') ? file.checksums : null; // DH0206D17-ZLY06
    const rawSizes =
      file && (typeof file === 'object' || typeof file === 'function') ? file.sizes : null;
    if (!Array.isArray(rawChecksums) || !Array.isArray(rawSizes)) {
      throw deltaError('blockmap-parse', 'blockmap: нет checksums/sizes');
    }
    version = json.version;
    fileName = file.name;
    fileOffset = file.offset;
    // Потолок блоков — до копирования (JM07-230: снимок по индексу).
    checksums = snapshotBlockArray(rawChecksums, 'blockmap-too-large');
    sizes = snapshotBlockArray(rawSizes, 'blockmap-too-large');
  } catch (e) {
    if (isDeltaError(e)) throw e;
    // Сырой message getter'а наружу не несём (секрет в тексте ошибки).
    throw deltaError('blockmap-parse', 'blockmap: объект не читается');
  }
  // KR05-230: version/offset валидируем ДО оценки размера: BigInt
  // version — blockmap-version, а не blockmap-parse от stringify;
  // имя BigInt игнорируется ('file' ниже), не роняет parse. Ф57-L: app-builder пишет "2".
  if (version !== 2 && version !== '2') {
    throw deltaError(
      'blockmap-version',
      'blockmap: version должен быть 2, получен ' +
        (typeof version === 'string' || typeof version === 'number'
          ? String(version).slice(0, 32)
          : typeof version),
    );
  }
  if (fileOffset !== 0) {
    throw deltaError('blockmap-offset', 'blockmap: offset должен быть числом 0');
  }
  if (
    json &&
    (typeof json === 'object' || typeof json === 'function') &&
    !Buffer.isBuffer(input) &&
    typeof input !== 'string'
  ) {
    // ПДБЛОК230/KR05-230: объект-вход обходил лимит размера; оценка
    // вручную по длинам снимка, без JSON.stringify чужих значений
    // (копия checksum 20 МБ до отбраковки лимитом 256 не аллоцируется).
    let approx = 128 + (typeof fileName === 'string' ? fileName.length * 3 : 32);
    for (let i = 0; i < checksums.length; i++) {
      const c = checksums[i];
      approx += (typeof c === 'string' ? c.length * 3 : 32) + 24;
      if (approx > MAX_BLOCKMAP_BYTES) break;
    }
    if (approx > MAX_BLOCKMAP_BYTES) {
      throw deltaError('blockmap-too-large', 'blockmap больше 16 МБ (объект)');
    }
  }
  if (checksums.length !== sizes.length || checksums.length === 0) {
    throw deltaError('blockmap-parse', 'blockmap: checksums и sizes разной длины или пусты');
  }
  if (checksums.length > MAX_BLOCKMAP_BLOCKS) {
    throw deltaError(
      'blockmap-too-large',
      'blockmap: блоков ' + checksums.length + ', лимит ' + MAX_BLOCKMAP_BLOCKS,
    );
  }
  // ПДБЛОК230: version строго 2, offset строго 0 — проверены выше (KR05).
  let total = 0;
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i];
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw deltaError('blockmap-parse', 'blockmap: битый размер блока #' + i);
    }
    // AE4b/DE08: checksum — base64-алфавит app-builder с данными;
    // мусор вида '!!!'/'====' раньше проходил и молча превращал copy-блоки в download.
    if (!isValidBlockChecksum(checksums[i])) {
      throw deltaError('blockmap-parse', 'blockmap: битый checksum блока #' + i);
    }
    total += size;
    if (!Number.isSafeInteger(total)) {
      throw deltaError('blockmap-parse', 'blockmap: суммарный размер вне безопасного целого');
    }
  }
  // П28NG28-NG09: Cf/C0-контроли в имени (bidi U+202E) — отказ; traversal режется до basename.
  if (typeof fileName === 'string' && /[\p{Cc}\p{Cf}]/u.test(fileName))
    throw deltaError('blockmap-parse', 'blockmap: управляющие символы в имени файла');
  const cleanName = typeof fileName === 'string' ? fileName.split(/[\\/]/).pop() : '';
  const parsed = {
    version: 2,
    // GK16-230: режем по кодовым точкам — суррогатная пара не делится.
    name: cleanName && !/^\.\.?$/.test(cleanName) ? [...cleanName].slice(0, 256).join('') : 'file',
    offset: 0,
    // Снимки, не алиасы входа: правка исходного объекта не меняет карту.
    checksums,
    sizes,
    totalSize: total,
    blockCount: sizes.length,
  };
  // KN13/П28NG28-NG09: storeCache строже parse — исходное имя-путь в кэш не кладём.
  Object.defineProperty(parsed, 'nameWasPath', {
    value:
      typeof fileName !== 'string' ||
      fileName !== cleanName ||
      !cleanName ||
      /^\.\.?$/.test(cleanName),
  }); // ПDH2254D16-ZKA12 обрезка длинного имени — не путь
  return parsed;
}

// План: copy/download в порядке нового файла, покрытие [0, newSize) без
// дыр; короткий copy-просвет (<= mergeGapBytes) уходит в download.
function computePlan(oldMapIn, newMapIn, opts) {
  let mergeGapRaw;
  try {
    mergeGapRaw = opts == null ? undefined : opts.mergeGapBytes;
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-option', 'computePlan: опции не читаются'); // GK11-230
  }
  const mergeGap = intOption(mergeGapRaw, DEFAULT_MERGE_GAP_BYTES, 0, 64 * 1024 * 1024);
  // FV05-класс: снимок каждой карты одним чтением полей — getter,
  // меняющий sizes между проверкой и построением плана, не расходится.
  const snapshotMap = (map) => {
    let snap;
    try {
      // GK09/10-230: поля — одним чтением каждое, бросающий getter —
      // coded deltaError без сырого message.
      const rawChecksums =
        map && (typeof map === 'object' || typeof map === 'function') ? map.checksums : null; // DH0206D17-ZLY06
      const rawSizes =
        map && (typeof map === 'object' || typeof map === 'function') ? map.sizes : null;
      const snapChecksums = snapshotBlockArray(rawChecksums, 'blockmap-parse'); // JM07-230
      const snapSizes = snapshotBlockArray(rawSizes, 'blockmap-parse');
      if (
        !snapChecksums ||
        !snapSizes ||
        snapChecksums.length !== snapSizes.length ||
        snapChecksums.length === 0
      ) {
        throw deltaError('blockmap-parse', 'computePlan: карта без checksums/sizes одной длины');
      }
      snap = {
        version: map.version,
        offset: map.offset,
        totalSize: map.totalSize,
        blockCount: map.blockCount,
        checksums: snapChecksums,
        sizes: snapSizes,
      };
    } catch (e) {
      if (isDeltaError(e)) throw e;
      throw deltaError('blockmap-parse', 'computePlan: карта не читается');
    }
    // AE4a: карта «из руки» обязана пройти те же проверки, что
    // parseBlockMap: дробные/отрицательные размеры и мусорные checksum
    // раньше давали дробный план и невалидные Range.
    let sum = 0;
    for (let i = 0; i < snap.sizes.length; i++) {
      if (!Number.isSafeInteger(snap.sizes[i]) || snap.sizes[i] <= 0) {
        throw deltaError('blockmap-parse', 'computePlan: битый размер блока #' + i);
      }
      if (!isValidBlockChecksum(snap.checksums[i])) {
        throw deltaError('blockmap-parse', 'computePlan: битый checksum блока #' + i);
      }
      sum += snap.sizes[i];
      if (!Number.isSafeInteger(sum)) {
        throw deltaError('blockmap-parse', 'computePlan: суммарный размер вне безопасного целого');
      }
    }
    if (snap.totalSize !== sum) {
      throw deltaError('blockmap-parse', 'computePlan: totalSize не равен сумме блоков');
    }
    if (snap.blockCount != null && snap.blockCount !== snap.sizes.length) {
      throw deltaError('blockmap-parse', 'computePlan: blockCount не равен числу блоков');
    }
    // EG13-230: offset карты «из руки» — как в parseBlockMap, строго 0.
    if (snap.offset != null && snap.offset !== 0) {
      throw deltaError('blockmap-offset', 'computePlan: offset должен быть числом 0');
    }
    return snap;
  };
  const oldMap = snapshotMap(oldMapIn);
  const newMap = snapshotMap(newMapIn);
  if (![2, '2'].includes(oldMap.version) || ![2, '2'].includes(newMap.version)) {
    // KR04/JM16-230: чужой toString не зовём, секрет в message не несём. Ф57-L: "2" ок.
    const label = (v) =>
      typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 32) : typeof v;
    throw deltaError(
      'blockmap-version',
      'версии blockmap различаются (' + label(oldMap.version) + ' и ' + label(newMap.version) + ')',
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
    totalBlocks: newMap.blockCount != null ? newMap.blockCount : newMap.sizes.length,
    downloadOps: ops.filter((op) => op.kind === 'download').length,
  };
}

// Крупные download-диапазоны режутся на куски: параллелизм и цена
// ретрая одного куска ограничены, а не размером всего диапазона.
function splitRanges(ops, chunkBytes) {
  // Дробный chunk давал дробные диапазоны (невалидный Range),
  // отрицательный — бесконечный цикл. Нормализация на границе.
  // IM06b-230: chunkBytes строкой цифр из store — как intOption у
  // прочих опций; дробный/мусор по-прежнему DEFAULT целиком.
  const chunkRaw =
    typeof chunkBytes === 'bigint' // JM13-230
      ? chunkBytes > 1024n * 1024n * 1024n
        ? 1024 * 1024 * 1024
        : Number(chunkBytes)
      : typeof chunkBytes === 'string' && /^\d+$/.test(chunkBytes.trim())
        ? Number(chunkBytes.trim())
        : chunkBytes;
  const chunk =
    Number.isSafeInteger(chunkRaw) && chunkRaw > 0
      ? Math.min(1024 * 1024 * 1024, chunkRaw)
      : DEFAULT_CHUNK_BYTES;
  // IM06a-230: не-массив ops — громкая ошибка, не пустой план.
  if (!Array.isArray(ops)) throw deltaError('plan-bad-op', 'splitRanges: ops не массив');
  // JM08-230: cap по length ДО скана/итератора, элементы — по индексу.
  const opsLen = ops.length;
  if (!Number.isSafeInteger(opsLen) || opsLen < 0 || opsLen > MAX_BLOCKMAP_BLOCKS)
    throw deltaError('plan-too-large', 'splitRanges: операций больше ' + MAX_BLOCKMAP_BLOCKS);
  // DE16: перекрывающиеся/смежные download-ops сначала склеиваются —
  // одни и те же байты не качаются дважды.
  const spans = [];
  for (let opIdx = 0; opIdx < opsLen; opIdx++) {
    const op = ops[opIdx];
    let kind;
    let newStart;
    let newEnd;
    try {
      if (!op || typeof op !== 'object')
        throw deltaError('plan-bad-op', 'splitRanges: операция не объект');
      kind = op.kind;
      // Снимок границ одним чтением (getter не расходится с проверкой).
      newStart = op.newStart;
      newEnd = op.newEnd;
    } catch (e) {
      if (isDeltaError(e)) throw e;
      noteSwallowedSafe(e);
      throw deltaError('plan-bad-op', 'splitRanges: операция не читается'); // GK13-230
    }
    // GK12/IM06a-230: битый op любого kind / неизвестный kind —
    // громкая ошибка, а не молча неполный план.
    if (
      (kind !== 'download' && kind !== 'copy') ||
      !Number.isSafeInteger(newStart) ||
      !Number.isSafeInteger(newEnd) ||
      newStart < 0 ||
      newEnd <= newStart
    ) {
      throw deltaError('plan-bad-op', 'splitRanges: битая операция плана');
    }
    if (kind === 'download') spans.push({ start: newStart, end: newEnd });
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ start: span.start, end: span.end });
  }
  // FV04: потолок числа диапазонов. chunk=1 на 2 МБ давал 2 млн
  // диапазонов (память/сокеты); эффективный chunk укрупняется так,
  // чтобы диапазонов было не больше MAX_BLOCKMAP_BLOCKS. Разрозненных
  // спанов больше потолка — честная ошибка, а не миллион запросов.
  if (merged.length > MAX_BLOCKMAP_BLOCKS) {
    throw deltaError('plan-too-large', 'splitRanges: диапазонов больше ' + MAX_BLOCKMAP_BLOCKS);
  }
  let totalBytes = 0;
  for (const span of merged) totalBytes += span.end - span.start;
  // KR01-230: cap — на итоговое число диапазонов, не на байты: смешанные
  // спаны (999999×1Б + 1×999999Б, chunk=1) давали 1,5 млн диапазонов.
  // Минимальный chunk >= заданного с count <= cap — бинарный поиск.
  const rangeCount = (c) => {
    let n = 0;
    for (const span of merged) {
      n += Math.ceil((span.end - span.start) / c);
      if (n > MAX_BLOCKMAP_BLOCKS) return n;
    }
    return n;
  };
  let effectiveChunk = Math.max(chunk, Math.ceil(totalBytes / MAX_BLOCKMAP_BLOCKS));
  if (rangeCount(effectiveChunk) > MAX_BLOCKMAP_BLOCKS) {
    let lo = effectiveChunk;
    let hi = Math.max(totalBytes, lo + 1);
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (rangeCount(mid) <= MAX_BLOCKMAP_BLOCKS) hi = mid;
      else lo = mid + 1;
    }
    effectiveChunk = lo;
  }
  const ranges = [];
  for (const span of merged) {
    for (let start = span.start; start < span.end; start += effectiveChunk) {
      ranges.push({ start, end: Math.min(span.end, start + effectiveChunk) });
    }
  }
  return ranges;
}

// latest.yml/blockMapUrlFor — delta-latest-yml.js (ratchet ≤600).
const latestYml = require('./delta-latest-yml.js');
const { blockMapUrlFor, parseLatestYml } = latestYml.createLatestYml({
  deltaError,
  coerceSize,
  isPlausibleSha512,
  noteSwallowedSafe,
});
const formatBytes = latestYml.formatBytes; // JM-230: ratchet, тело в delta-latest-yml.js

module.exports = Object.freeze({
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
  bytesWord, // П28OH28
  parseBlockMap,
  computePlan,
  splitRanges,
  blockMapUrlFor,
  parseLatestYml,
  isPlausibleSha512,
  hasDuplicateJsonKeys,
  isDeltaError,
  noteSwallowedSafe,
}); // GK37-230: экспорты не подменяются снаружи
