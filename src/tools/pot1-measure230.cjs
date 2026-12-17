'use strict';
/*
 * pot1-measure230.cjs — ПОТ1 (2.3.0): замер store-asar дельты и
 * compression на реальной паре артефактов, без выдуманных цифр.
 *
 * Что меряет:
 * 1) Дельта: blockmap v2 пары (chunk = DEFAULT_CHUNK_BYTES дельты
 *    приложения) -> computePlan приложения: сколько байт реально
 *    скачает дельта-обновление против полного файла.
 * 2) Сжатие payload: store (как есть, asar без сжатия) против
 *    gzip-9 / brotli-11 / zstd-19 (если node умеет) с временем.
 *    Это НЕ electron-builder compression:maximum и НЕ NSIS LZMA:
 *    установщик собирается только в CI на Windows (AGENTS.md дерева),
 *    локальный замер даёт порядок выигрыша payload, а решение о
 *    maximum+preCompressed принимается по паре релизных установщиков
 *    из CI — остаток назван в отчёте, конфиг здесь не меняется.
 *
 * Использование:
 *   node tools/pot1-measure230.cjs <old> <new> [--chunk bytes]
 * Выход — JSON: размеры, дельта-план, сжатие, времена.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');
const DeltaBlockmap = require('../delta-blockmap.js');

function blockMapOf(buf, chunkBytes, name) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new Error('пустой артефакт');
  const chunk =
    Number.isSafeInteger(chunkBytes) && chunkBytes > 0
      ? chunkBytes
      : DeltaBlockmap.DEFAULT_CHUNK_BYTES;
  const checksums = [];
  const sizes = [];
  for (let off = 0; off < buf.length; off += chunk) {
    const part = buf.subarray(off, Math.min(buf.length, off + chunk));
    checksums.push(crypto.createHash('sha256').update(part).digest('base64'));
    sizes.push(part.length);
  }
  return { version: 2, files: [{ name: name || 'file', offset: 0, checksums, sizes }] };
}

function timed(fn) {
  const t0 = process.hrtime.bigint();
  const out = fn();
  return { out, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e6) };
}

function compressionMeasure(buf, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const rows = [{ name: 'store', bytes: buf.length, ms: 0 }];
  const gz = timed(() => zlib.gzipSync(buf, { level: 9 }));
  rows.push({ name: 'gzip-9', bytes: gz.out.length, ms: gz.ms });
  // brotli-11 на десятках МБ — минуты CPU: --skip-brotli для быстрого
  // замера, пропуск честно виден отсутствием строки, не нулём.
  if (!o.skipBrotli) {
    const br = timed(() =>
      zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
      }),
    );
    rows.push({ name: 'brotli-11', bytes: br.out.length, ms: br.ms });
  }
  if (typeof zlib.zstdCompressSync === 'function') {
    const zs = timed(() =>
      zlib.zstdCompressSync(buf, {
        params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 },
      }),
    );
    rows.push({ name: 'zstd-19', bytes: zs.out.length, ms: zs.ms });
  }
  for (const r of rows) {
    r.ratioPercent = Math.round((r.bytes / buf.length) * 10000) / 100;
  }
  return rows;
}

function measurePairBuffers(oldBuf, newBuf, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const oldMap = DeltaBlockmap.parseBlockMap(blockMapOf(oldBuf, o.chunkBytes, 'old'));
  const newMap = DeltaBlockmap.parseBlockMap(blockMapOf(newBuf, o.chunkBytes, 'new'));
  const plan = DeltaBlockmap.computePlan(oldMap, newMap);
  const downloadBytes = plan.downloadBytes ?? plan.bytesToDownload ?? null;
  return {
    oldBytes: oldBuf.length,
    newBytes: newBuf.length,
    chunkBytes: o.chunkBytes || DeltaBlockmap.DEFAULT_CHUNK_BYTES,
    oldBlocks: oldMap.blockCount,
    newBlocks: newMap.blockCount,
    plan: {
      copyBytes: plan.copyBytes,
      changedBlocks: plan.changedBlocks,
      totalBlocks: plan.totalBlocks,
      downloadOps: plan.downloadOps,
    },
    downloadBytes,
    downloadPercentOfFull:
      downloadBytes == null ? null : Math.round((downloadBytes / newBuf.length) * 10000) / 100,
    compressionNew: compressionMeasure(newBuf, o),
  };
}

function main(argv) {
  const args = argv.slice(2).filter((a) => !a.startsWith('--'));
  const chunkIdx = argv.indexOf('--chunk');
  const chunkBytes = chunkIdx >= 0 ? Number(argv[chunkIdx + 1]) : undefined;
  if (args.length !== 2) {
    console.error('usage: node tools/pot1-measure230.cjs <old> <new> [--chunk bytes]');
    process.exitCode = 2;
    return;
  }
  const oldBuf = fs.readFileSync(args[0]);
  const newBuf = fs.readFileSync(args[1]);
  const r = measurePairBuffers(oldBuf, newBuf, { chunkBytes });
  console.log(JSON.stringify({ old: args[0], new: args[1], ...r }, null, 2));
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (e) {
    console.error('[pot1-measure] ОШИБКА: ' + e.message);
    process.exitCode = 1;
  }
}

// Реальный .blockmap релиза: gzip-JSON, version может быть строкой "2"
// (electron-builder), парсер приложения ждёт число — нормализуем здесь,
// а не ослабляем парсер дельты.
function parseBlockmapContent(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new Error('пустой blockmap');
  const text =
    buf[0] === 0x1f && buf[1] === 0x8b
      ? zlib.gunzipSync(buf).toString('utf8')
      : buf.toString('utf8');
  const raw = JSON.parse(text);
  return DeltaBlockmap.parseBlockMap({ ...raw, version: Number(raw.version) });
}

function measureBlockmapPair(oldBuf, newBuf) {
  const oldMap = parseBlockmapContent(oldBuf);
  const newMap = parseBlockmapContent(newBuf);
  const plan = DeltaBlockmap.computePlan(oldMap, newMap);
  return {
    oldBytes: oldMap.totalSize,
    newBytes: newMap.totalSize,
    oldBlocks: oldMap.blockCount,
    newBlocks: newMap.blockCount,
    downloadBytes: plan.downloadBytes,
    copyBytes: plan.copyBytes,
    changedBlocks: plan.changedBlocks,
    downloadOps: plan.downloadOps,
    downloadPercentOfFull: Math.round((plan.downloadBytes / newMap.totalSize) * 10000) / 100,
  };
}

// ПОТ1: что реально дают compression maximum и preCompressed в нашем
// NSIS-пути. По коду установленного app-builder-lib (archive.js):
// 7z-payload и при normal, и при maximum идёт с -mx=9 (разница только
// у zip: 7 против 9), поэтому maximum размер NSIS-установщика не
// меняет, а время сборки растит. preCompressedFileExtensions хранит
// файлы с этими расширениями без сжатия: выигрыш только если такие
// файлы есть в payload и уже сжаты; нет расширений — эффекта нет.
const PRECOMPRESSED_DEFAULT = Object.freeze([
  '.avi',
  '.mov',
  '.m4v',
  '.mp4',
  '.m4p',
  '.qt',
  '.mkv',
  '.webm',
  '.vmdk',
]);
function compressionConfigVerdict(input) {
  const i = input && typeof input === 'object' ? input : {};
  const target = typeof i.target === 'string' ? i.target : 'nsis';
  const payloadExt = (Array.isArray(i.payloadExtensions) ? i.payloadExtensions : []).map((e) =>
    String(e).toLowerCase().startsWith('.')
      ? String(e).toLowerCase()
      : '.' + String(e).toLowerCase(),
  );
  const pre = (
    Array.isArray(i.preCompressedExtensions) ? i.preCompressedExtensions : PRECOMPRESSED_DEFAULT
  ).map((e) => String(e).toLowerCase());
  const matched = [...new Set(payloadExt.filter((e) => pre.includes(e)))];
  const isZip = target === 'zip';
  return {
    target,
    normalMx: isZip ? 7 : 9,
    maximumMx: 9,
    maximumChangesSize: isZip,
    preCompressedMatched: matched,
    preCompressedEffect: matched.length ? 'store-matched' : 'none',
    detail: isZip
      ? 'zip: maximum поднимает -mx с 7 до 9, замер пары нужен.'
      : 'NSIS 7z-payload: normal и maximum оба -mx=9, maximum размер не меняет.' +
        (matched.length
          ? ' preCompressed затронет: ' + matched.join(', ') + '.'
          : ' preCompressed расширений в payload нет — эффекта нет.'),
  };
}

module.exports = {
  blockMapOf,
  compressionMeasure,
  measurePairBuffers,
  parseBlockmapContent,
  measureBlockmapPair,
  compressionConfigVerdict,
  PRECOMPRESSED_DEFAULT,
};
