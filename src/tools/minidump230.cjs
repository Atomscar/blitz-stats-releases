'use strict';
/*
 * minidump230.cjs — ПRUN1-230: символикация minidump, локальная часть.
 * Настоящий парсер MDMP (заголовок, каталог потоков, SystemInfo,
 * ModuleList с CodeView RSDS GUID/age, Exception, ThreadList) +
 * раскладка Breakpad-символов + evidence manifest с SHA-256.
 * Сам minidump-stackwalk (rust-minidump) в дерево не вендорится и
 * локально отсутствует: без его вывода вердикт НЕ зелёный
 * (fail-closed), а не имитация символикации. Символы чужой версии
 * Electron запрещены. Секреты/пути пользователя в выводе чистятся.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

const STREAM = { THREAD_LIST: 3, MODULE_LIST: 4, MEMORY_LIST: 5, EXCEPTION: 6, SYSTEM_INFO: 7 };
const MAX_STREAMS = 256;
const MAX_MODULES = 4096;
const MAX_THREADS = 4096;

function u32(buf, off) {
  return off + 4 <= buf.length ? buf.readUInt32LE(off) : null;
}
function u64(buf, off) {
  return off + 8 <= buf.length ? buf.readBigUInt64LE(off) : null;
}
function hex64(v) {
  return v == null ? null : '0x' + v.toString(16);
}

// MINIDUMP_STRING: u32 длина в байтах + UTF-16LE без терминатора в длине.
function readMinidumpString(buf, rva) {
  const len = u32(buf, rva);
  if (len == null || len > 65536 || rva + 4 + len > buf.length) return null;
  return buf.toString('utf16le', rva + 4, rva + 4 + len).replace(/\0+$/, '');
}

// Breakpad debug_id: GUID (первые три поля little-endian) без дефисов
// + age в hex, всё верхним регистром: XXXXXXXX XXXX XXXX XXXX XXXXXXXXXXXX + age.
function breakpadDebugId(guidBytes, age) {
  if (!Buffer.isBuffer(guidBytes) || guidBytes.length !== 16) return null;
  if (!Number.isInteger(age) || age < 0) return null;
  const d1 = guidBytes.readUInt32LE(0).toString(16).padStart(8, '0');
  const d2 = guidBytes.readUInt16LE(4).toString(16).padStart(4, '0');
  const d3 = guidBytes.readUInt16LE(6).toString(16).padStart(4, '0');
  const rest = guidBytes.subarray(8, 16).toString('hex');
  return (d1 + d2 + d3 + rest + age.toString(16)).toUpperCase();
}

function parseCvRecord(buf, size, rva) {
  if (!size || size < 24 || rva + size > buf.length) return null;
  const sig = buf.toString('ascii', rva, rva + 4);
  if (sig !== 'RSDS') return { signature: sig, debugId: null, pdbPath: null };
  const guid = buf.subarray(rva + 4, rva + 20);
  const age = buf.readUInt32LE(rva + 20);
  const pdbPath = buf.toString('utf8', rva + 24, rva + size).replace(/\0+$/, '');
  return { signature: sig, age, pdbPath, debugId: breakpadDebugId(guid, age) };
}

function parseModules(buf, stream, problems) {
  const modules = [];
  const count = u32(buf, stream.rva);
  if (count == null) {
    problems.push('ModuleList: нет счётчика модулей');
    return modules;
  }
  if (count > MAX_MODULES) {
    problems.push('ModuleList: модулей больше капа ' + MAX_MODULES + ': ' + count);
    return modules;
  }
  // MINIDUMP_MODULE = 108 байт.
  for (let i = 0; i < count; i++) {
    const off = stream.rva + 4 + i * 108;
    if (off + 108 > buf.length || off + 108 > stream.rva + stream.size) {
      problems.push('ModuleList: модуль ' + i + ' выходит за поток/файл');
      break;
    }
    const cvSize = buf.readUInt32LE(off + 76);
    const cvRva = buf.readUInt32LE(off + 80);
    const cv = parseCvRecord(buf, cvSize, cvRva);
    modules.push({
      base: hex64(u64(buf, off)),
      size: buf.readUInt32LE(off + 8),
      checksum: buf.readUInt32LE(off + 12),
      timestamp: buf.readUInt32LE(off + 16),
      name: readMinidumpString(buf, buf.readUInt32LE(off + 20)),
      pdbPath: cv ? cv.pdbPath : null,
      debugId: cv ? cv.debugId : null,
      cvSignature: cv ? cv.signature : null,
    });
  }
  return modules;
}

function parseSystemInfo(buf, stream) {
  const r = stream.rva;
  if (stream.size < 32 || r + 32 > buf.length) return null;
  return {
    processorArch: buf.readUInt16LE(r),
    processorLevel: buf.readUInt16LE(r + 2),
    processorRevision: buf.readUInt16LE(r + 4),
    numberOfProcessors: buf.readUInt8(r + 6),
    productType: buf.readUInt8(r + 7),
    majorVersion: buf.readUInt32LE(r + 8),
    minorVersion: buf.readUInt32LE(r + 12),
    buildNumber: buf.readUInt32LE(r + 16),
    platformId: buf.readUInt32LE(r + 20),
    csdVersion: readMinidumpString(buf, buf.readUInt32LE(r + 24)),
  };
}

function parseException(buf, stream) {
  const r = stream.rva;
  // ThreadId + alignment + MINIDUMP_EXCEPTION (code/flags/record/address/params).
  if (stream.size < 168 || r + 168 > buf.length) return null;
  return {
    threadId: buf.readUInt32LE(r),
    code:
      '0x' +
      buf
        .readUInt32LE(r + 8)
        .toString(16)
        .padStart(8, '0'),
    flags: buf.readUInt32LE(r + 12),
    address: hex64(u64(buf, r + 24)),
    numberParameters: buf.readUInt32LE(r + 32),
  };
}

function parseThreads(buf, stream, problems) {
  const count = u32(buf, stream.rva);
  if (count == null) {
    problems.push('ThreadList: нет счётчика потоков');
    return [];
  }
  if (count > MAX_THREADS) {
    problems.push('ThreadList: потоков больше капа ' + MAX_THREADS + ': ' + count);
    return [];
  }
  const threads = [];
  // MINIDUMP_THREAD = 48 байт.
  for (let i = 0; i < count; i++) {
    const off = stream.rva + 4 + i * 48;
    if (off + 48 > buf.length || off + 48 > stream.rva + stream.size) {
      problems.push('ThreadList: поток ' + i + ' выходит за поток/файл');
      break;
    }
    threads.push({
      threadId: buf.readUInt32LE(off),
      suspendCount: buf.readUInt32LE(off + 4),
      teb: hex64(u64(buf, off + 16)),
      stackStart: hex64(u64(buf, off + 24)),
      stackBytes: buf.readUInt32LE(off + 32),
      contextBytes: buf.readUInt32LE(off + 40),
    });
  }
  return threads;
}

function parseMinidump(buf) {
  const problems = [];
  if (!Buffer.isBuffer(buf) || buf.length < 32) {
    return { ok: false, problems: ['файл короче заголовка MDMP (32 байта)'], modules: [] };
  }
  if (buf.readUInt32LE(0) !== 0x504d444d) {
    return { ok: false, problems: ['сигнатура не MDMP — это не minidump'], modules: [] };
  }
  const numStreams = buf.readUInt32LE(8);
  const dirRva = buf.readUInt32LE(12);
  if (numStreams === 0 || numStreams > MAX_STREAMS) {
    problems.push('число потоков вне 1..' + MAX_STREAMS + ': ' + numStreams);
  }
  if (dirRva + numStreams * 12 > buf.length) {
    problems.push('каталог потоков выходит за файл');
    return { ok: false, problems, modules: [] };
  }
  const streams = [];
  const byType = new Map();
  for (let i = 0; i < Math.min(numStreams, MAX_STREAMS); i++) {
    const off = dirRva + i * 12;
    const entry = {
      type: buf.readUInt32LE(off),
      size: buf.readUInt32LE(off + 4),
      rva: buf.readUInt32LE(off + 8),
    };
    if (entry.rva + entry.size > buf.length) {
      problems.push('поток типа ' + entry.type + ' выходит за файл');
      continue;
    }
    streams.push(entry);
    if (!byType.has(entry.type)) byType.set(entry.type, entry);
  }
  const modules = byType.has(STREAM.MODULE_LIST)
    ? parseModules(buf, byType.get(STREAM.MODULE_LIST), problems)
    : [];
  if (!byType.has(STREAM.MODULE_LIST)) problems.push('нет ModuleList — символицировать нечего');
  if (!modules.length && byType.has(STREAM.MODULE_LIST)) {
    problems.push('ModuleList пуст');
  }
  return {
    ok: problems.length === 0,
    problems,
    version: buf.readUInt32LE(4),
    timestamp: buf.readUInt32LE(20),
    flags: hex64(u64(buf, 24)),
    streams: streams.map((s) => s.type),
    systemInfo: byType.has(STREAM.SYSTEM_INFO)
      ? parseSystemInfo(buf, byType.get(STREAM.SYSTEM_INFO))
      : null,
    exception: byType.has(STREAM.EXCEPTION)
      ? parseException(buf, byType.get(STREAM.EXCEPTION))
      : null,
    threads: byType.has(STREAM.THREAD_LIST)
      ? parseThreads(buf, byType.get(STREAM.THREAD_LIST), problems)
      : [],
    modules,
  };
}

// Раскладка, которую ждёт minidump-stackwalk --symbols-path:
// <symbols>/<имя.pdb>/<debug_id>/<имя.pdb>.sym
function symbolLayout(modules) {
  const entries = [];
  const problems = [];
  for (const m of Array.isArray(modules) ? modules : []) {
    const pdbBase = m.pdbPath ? String(m.pdbPath).split(/[\\/]/).pop() : null;
    if (!pdbBase || !m.debugId) {
      problems.push('модуль без PDB/debug_id, символы не подобрать: ' + (m.name || m.base || '?'));
      continue;
    }
    entries.push({
      module: m.name,
      pdb: pdbBase,
      debugId: m.debugId,
      relativePath: pdbBase + '/' + m.debugId + '/' + pdbBase + '.sym',
    });
  }
  return { entries, problems };
}

// Чистка вывода stackwalk перед evidence: имена пользователей в путях
// и ключи вида application_id=... не уезжают в bundle.
function scrubStackwalk(text) {
  return String(text == null ? '' : text)
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s]+/gi, '$1<user>')
    .replace(/\/(home|Users)\/[^/\s]+/g, '/$1/<user>')
    .replace(
      /\b(application_id|access_token|token|api[_-]?key|key|hwid|license[_-]?key)=[^\s&"']+/gi,
      '$1=<redacted>',
    )
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, '$1 <redacted>')
    .replace(/\b(authorization|cookie|x-api-key)\s*[:=]\s*[^\s"']+/gi, '$1=<redacted>');
}

// Breakpad .sym первая строка: MODULE <os> <arch> <debug_id> <pdb>.
// Файл с верным путём, но чужим debug_id — символы чужой сборки,
// символикация ими врёт; сверяем содержимое, не только имя/хэш.
function symModuleDebugId(text) {
  const first = String(text == null ? '' : text).split(/\r?\n/, 1)[0] || '';
  const m = first.match(/^MODULE\s+\S+\s+\S+\s+([0-9A-Fa-f]+)\s+(\S+)\s*$/);
  return m ? { debugId: m[1].toUpperCase(), pdb: m[2] } : null;
}

// Фаза 38: сверка версий Electron дампа/пакета — одна на
// evidenceManifest и prun230 symbolicationPlan.
function electronVersionProblems(o) {
  const problems = [];
  if (!o.electronVersion) problems.push('версия Electron дампа неизвестна');
  if (!o.packageElectronVersion) problems.push('версия Electron пакета неизвестна');
  if (
    o.electronVersion &&
    o.packageElectronVersion &&
    String(o.electronVersion) !== String(o.packageElectronVersion)
  ) {
    problems.push(
      'символы чужой версии Electron: дамп ' +
        o.electronVersion +
        ', пакет ' +
        o.packageElectronVersion,
    );
  }
  return problems;
}

// Evidence bundle: дамп + stackwalk + версия Electron одним набором.
// ok только при совпадении версий и непустом stackwalk, упоминающем
// хотя бы один модуль дампа; иначе честно не зелёный.
function evidenceManifest(opts) {
  const o = opts || {};
  const problems = [];
  const parsed = Buffer.isBuffer(o.dumpBuf)
    ? parseMinidump(o.dumpBuf)
    : { ok: false, problems: ['нет байтов minidump'], modules: [] };
  problems.push(...parsed.problems);
  problems.push(...electronVersionProblems(o));
  const layout = symbolLayout(parsed.modules);
  problems.push(...layout.problems);
  // Символы обязаны физически лежать в evidence bundle, а не только
  // числиться раскладкой: каждый .sym из layout — в symbolFiles с
  // SHA-256. Нет файла или хэш не hex64 = красный, не «потом доложим».
  const symbolFiles = Array.isArray(o.symbolFiles) ? o.symbolFiles : [];
  const byPath = new Map(symbolFiles.map((f) => [String(f?.path), f]));
  for (const entry of layout.entries) {
    const f = byPath.get(entry.relativePath);
    if (!f) problems.push('символ не в evidence bundle: ' + entry.relativePath);
    else if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || '')))
      problems.push('символ без SHA-256 в bundle: ' + entry.relativePath);
    else if (String(f.debugId || '').toUpperCase() !== entry.debugId)
      problems.push(
        'MODULE debug_id .sym не совпадает с дампом (символы чужой сборки): ' + entry.relativePath,
      );
  }
  const stackwalk = scrubStackwalk(o.stackwalkText);
  if (!stackwalk.trim()) {
    problems.push('нет вывода minidump-stackwalk — символикация не выполнена');
  } else if (
    parsed.modules.length &&
    !parsed.modules.some((m) => m.name && stackwalk.includes(String(m.name).split(/[\\/]/).pop()))
  ) {
    problems.push('stackwalk не упоминает ни одного модуля дампа — вывод не от этого дампа');
  }
  return {
    ok: problems.length === 0,
    problems,
    electronVersion: o.electronVersion || null,
    dumpSha256: Buffer.isBuffer(o.dumpBuf)
      ? crypto.createHash('sha256').update(o.dumpBuf).digest('hex')
      : null,
    dumpBytes: Buffer.isBuffer(o.dumpBuf) ? o.dumpBuf.length : 0,
    exception: parsed.exception || null,
    systemInfo: parsed.systemInfo || null,
    threadCount: Array.isArray(parsed.threads) ? parsed.threads.length : 0,
    symbols: layout.entries,
    symbolFiles: symbolFiles.map((f) => ({
      path: String(f.path),
      sha256: String(f.sha256),
      debugId: f.debugId || null,
    })),
    files: [
      'minidump.dmp',
      'stackwalk.txt',
      'electron-version.txt',
      'manifest.json',
      ...layout.entries.map((e) => 'symbols/' + e.relativePath),
    ],
    // A15, проверено настоящим minidump-stackwalk 0.26.0:
    // --symbols-path — путь к ФАЙЛУ .sym (можно несколько), не к
    // каталогу; каталог-раскладка — Tecken для --symbols-url.
    command:
      'minidump-stackwalk ' +
      layout.entries.map((e) => '--symbols-path symbols/' + e.relativePath).join(' ') +
      ' minidump.dmp > stackwalk.txt' +
      ' (rust-minidump, символы Electron ровно версии дампа)',
  };
}

function collectSymbolFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(require('node:path').join(d, e.name), r);
      else if (e.name.endsWith('.sym')) {
        const bytes = fs.readFileSync(require('node:path').join(d, e.name));
        const mod = symModuleDebugId(bytes.toString('utf8', 0, Math.min(bytes.length, 4096)));
        out.push({
          path: r,
          sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          debugId: mod ? mod.debugId : null,
        });
      }
    }
  };
  walk(dir, '');
  return out;
}

// Запись evidence bundle на диск одним набором: дамп, scrubbed
// stackwalk, версия Electron, .sym по раскладке, manifest.json.
// Красный манифест bundle не зеленит: файлы пишутся для разбора,
// ok=false и problems честно в manifest.json. Пути символов —
// только относительные из layout (без выхода за каталог bundle).
function writeEvidenceBundle(dir, opts) {
  const o = opts || {};
  const path = require('node:path');
  const symbolFiles = (Array.isArray(o.symbolFiles) ? o.symbolFiles : []).map((f) => ({
    ...f,
    debugId:
      f.debugId ||
      (Buffer.isBuffer(f.bytes)
        ? (symModuleDebugId(f.bytes.toString('utf8', 0, Math.min(f.bytes.length, 4096))) || {})
            .debugId || null
        : null),
    sha256:
      f.sha256 ||
      (Buffer.isBuffer(f.bytes) ? crypto.createHash('sha256').update(f.bytes).digest('hex') : null),
  }));
  const manifest = evidenceManifest({ ...o, symbolFiles });
  fs.mkdirSync(dir, { recursive: true });
  if (Buffer.isBuffer(o.dumpBuf)) fs.writeFileSync(path.join(dir, 'minidump.dmp'), o.dumpBuf);
  fs.writeFileSync(path.join(dir, 'stackwalk.txt'), scrubStackwalk(o.stackwalkText));
  fs.writeFileSync(path.join(dir, 'electron-version.txt'), String(o.electronVersion || '—') + '\n');
  for (const f of symbolFiles) {
    if (!Buffer.isBuffer(f.bytes)) continue;
    const rel = String(f.path).replace(/\\/g, '/');
    if (rel.includes('..') || path.isAbsolute(rel)) continue;
    const dest = path.join(dir, 'symbols', ...rel.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.bytes);
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

if (require.main === module) {
  const cmd = process.argv[2];
  if ((cmd === 'inspect' || cmd === 'manifest') && process.argv[3]) {
    let buf;
    try {
      buf = fs.readFileSync(process.argv[3]);
    } catch (e) {
      console.error('не прочитать дамп: ' + e.message);
      process.exit(2);
    }
    const out =
      cmd === 'inspect'
        ? parseMinidump(buf)
        : evidenceManifest({
            dumpBuf: buf,
            electronVersion: process.argv[4] || null,
            packageElectronVersion: process.argv[5] || null,
            stackwalkText: process.argv[6] ? fs.readFileSync(process.argv[6], 'utf8') : '',
            symbolFiles: process.argv[7] ? collectSymbolFiles(process.argv[7]) : [],
          });
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.ok ? 0 : 1);
  } else {
    console.error(
      'usage: node tools/minidump230.cjs inspect <dump> | manifest <dump> <electronVer> <pkgVer> [stackwalk.txt] [symbolsDir]',
    );
    process.exit(2);
  }
}

module.exports = {
  STREAM,
  parseMinidump,
  breakpadDebugId,
  symbolLayout,
  scrubStackwalk,
  symModuleDebugId,
  evidenceManifest,
  electronVersionProblems,
  collectSymbolFiles,
  writeEvidenceBundle,
};
