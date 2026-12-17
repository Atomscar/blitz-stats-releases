'use strict';
/*
 * a15-ota-perf-runtime230.cjs — волна A15 OTA/perf/runtime: локальная
 * часть ПОТ1+ПRUN5+ПRUN8 поверх pot1-measure230/desktop-budgets230/
 * har-compat230. ПОТ1: все соседние пары архива установщиков, перепись
 * asar, maximum по коду app-builder-lib, CDC stored-asar. ПRUN5:
 * fail-closed Windows-evidence (нет проб win32 = NOT_MEASURED).
 * ПRUN8: HAR replay через валидатор WG приложения, compat рекурсивно,
 * throttling на реальных payload. Остаток: пара 2.3.0 CI Windows и
 * замеры ПК владельца — NOT_MEASURED, не green.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Pot1 = require('./pot1-measure230.cjs');
const Budgets = require('./desktop-budgets230.cjs');
const Har = require('./har-compat230.cjs');
const Wg = require('../section-a4-core2.js');

const SRC = path.join(__dirname, '..');
const ARCHIVE = path.join(SRC, '..', '..', 'blitz-stats-archive-installers');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const DIST_ASAR = path.join(SRC, '..', 'dist', 'win-unpacked', 'resources', 'app.asar');

// ---------- ПОТ1: все соседние пары реальных установщиков ----------
function parseSetupVersion(name) {
  const m = /^BlitzStats-Setup-(\d+)\.(\d+)\.(\d+)\.exe$/.exec(String(name || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersion(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function listArchiveInstallers(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return { ok: false, problems: ['архив установщиков не прочитать: ' + e.code], rows: [] };
  }
  const rows = [];
  for (const name of names) {
    const version = parseSetupVersion(name);
    if (!version) continue;
    const exePath = path.join(dir, name);
    const blockmapPath = exePath + '.blockmap';
    rows.push({
      name,
      version: version.join('.'),
      versionParts: version,
      exeBytes: fs.statSync(exePath).size,
      blockmapPath: fs.existsSync(blockmapPath) ? blockmapPath : null,
    });
  }
  rows.sort((a, b) => compareVersion(a.versionParts, b.versionParts));
  return {
    ok: rows.length >= 2,
    problems: rows.length >= 2 ? [] : ['пар в архиве меньше двух'],
    rows,
  };
}

function measureArchivePairs(dir) {
  const listed = listArchiveInstallers(dir);
  const problems = [...listed.problems];
  const pairs = [];
  for (let i = 1; i < listed.rows.length; i++) {
    const prev = listed.rows[i - 1];
    const curr = listed.rows[i];
    if (!prev.blockmapPath || !curr.blockmapPath) {
      problems.push(prev.version + '->' + curr.version + ': нет .blockmap пары');
      continue;
    }
    const delta = Pot1.measureBlockmapPair(
      fs.readFileSync(prev.blockmapPath),
      fs.readFileSync(curr.blockmapPath),
    );
    const size = Budgets.sizeDelta(prev.exeBytes, curr.exeBytes);
    pairs.push({
      from: prev.version,
      to: curr.version,
      downloadBytes: delta.downloadBytes,
      downloadPercentOfFull: delta.downloadPercentOfFull,
      changedBlocks: delta.changedBlocks,
      sizeDeltaBytes: size.deltaBytes,
      sizeDeltaPct: size.deltaPct,
      sizeWithinBudget: size.ok,
    });
  }
  if (pairs.length < 2) problems.push('измерено пар: ' + pairs.length + ' — мало для вывода');
  const pcts = pairs.map((p) => p.downloadPercentOfFull).sort((a, b) => a - b);
  const median = pcts.length ? Budgets.percentile(pcts, 50).value : null;
  const worst = pairs.reduce(
    (acc, p) => (acc == null || p.downloadPercentOfFull > acc.downloadPercentOfFull ? p : acc),
    null,
  );
  return {
    ok: problems.length === 0,
    problems,
    installers: listed.rows.length,
    pairs,
    medianDownloadPercent: median,
    worstPair: worst ? worst.from + '->' + worst.to : null,
    maxDownloadPercent: worst ? worst.downloadPercentOfFull : null,
    sizeBudgetViolations: pairs.filter((p) => !p.sizeWithinBudget).map((p) => p.from + '->' + p.to),
  };
}

// ---------- ПОТ1: перепись payload текущего asar ----------
function readAsarHeader(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const headerLen = head.readUInt32LE(12);
    if (!(headerLen > 0) || headerLen > 64 * 1024 * 1024) {
      throw new Error('неправдоподобная длина заголовка asar: ' + headerLen);
    }
    const buf = Buffer.alloc(headerLen);
    fs.readSync(fd, buf, 0, headerLen, 16);
    return JSON.parse(buf.toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}

function asarCensus(asarPath) {
  let header;
  try {
    header = readAsarHeader(asarPath);
  } catch (e) {
    return { ok: false, problems: ['asar не прочитать: ' + e.message], files: 0, bytes: 0 };
  }
  const byExt = {};
  let files = 0;
  let bytes = 0;
  const walk = (node) => {
    for (const [name, entry] of Object.entries(node?.files || {})) {
      if (entry.files) {
        walk(entry);
        continue;
      }
      const size = Number.isSafeInteger(entry.size) ? entry.size : 0;
      const ext = path.extname(name).toLowerCase() || '(без расширения)';
      byExt[ext] = byExt[ext] || { files: 0, bytes: 0 };
      byExt[ext].files++;
      byExt[ext].bytes += size;
      files++;
      bytes += size;
    }
  };
  walk(header);
  const matched = Pot1.PRECOMPRESSED_DEFAULT.filter((ext) => byExt[ext]);
  const matchedBytes = matched.reduce((sum, ext) => sum + byExt[ext].bytes, 0);
  const verdict = Pot1.compressionConfigVerdict({
    target: 'nsis',
    payloadExtensions: Object.keys(byExt),
  });
  return {
    ok: files > 0,
    problems: files > 0 ? [] : ['в asar нет файлов'],
    files,
    bytes,
    extensions: Object.keys(byExt).length,
    preCompressedMatched: matched,
    preCompressedMatchedBytes: matchedBytes,
    verdict,
  };
}

// Вердикт maximum — по строке -mx установленного archive.js.
function archiveJsCheck(srcRoot) {
  const file = path.join(
    srcRoot || SRC,
    'node_modules',
    'app-builder-lib',
    'out',
    'targets',
    'archive.js',
  );
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { ok: false, status: 'NOT_MEASURED', problems: ['archive.js нет: ' + e.code] };
  }
  const pattern = /isZip && options\.compression !== "maximum" \? "7" : "9"/;
  const found = pattern.test(text);
  return {
    ok: found,
    status: found ? 'MEASURED' : 'MISMATCH',
    problems: found
      ? []
      : ['выбор -mx в archive.js не совпал с вердиктом: maximum перепроверить вручную'],
    detail: found
      ? '7z-payload (NSIS): -mx=9 и при normal, и при maximum; maximum меняет только zip 7->9'
      : null,
  };
}

// ---------- ПОТ1: CDC stored-asar ----------
// app-builder-lib режет stored-asar CDC-чанкером 4/8/16 KiB
// (STORED_MEMBER_CHUNKER): границы ресинхронизируются после вставки,
// сдвиг заголовка дельту не убивает. Фиксированные блоки (98-100%)
// к этому режиму неприменимы — замер gear-hash CDC тех же параметров.
const CDC_PARAMS = Object.freeze({ min: 4096, avg: 8192, max: 16384 });
const GEAR = (() => {
  const table = new Uint32Array(256);
  let seed = 0x9e3779b9;
  for (let i = 0; i < 256; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    table[i] = seed;
  }
  return table;
})();

function cdcChunks(buf, params) {
  const p = params || CDC_PARAMS;
  const mask = p.avg - 1;
  const chunks = [];
  let start = 0;
  let hash = 0;
  for (let i = 0; i < buf.length; i++) {
    hash = ((hash << 1) + GEAR[buf[i]]) >>> 0;
    const len = i - start + 1;
    if (len >= p.max || (len >= p.min && (hash & mask) === 0)) {
      chunks.push({ offset: start, size: len, hash });
      start = i + 1;
      hash = 0;
    }
  }
  if (start < buf.length) chunks.push({ offset: start, size: buf.length - start, hash });
  return chunks;
}

function cdcDelta(oldBuf, newBuf, params) {
  const oldChunks = cdcChunks(oldBuf, params);
  const newChunks = cdcChunks(newBuf, params);
  // Идентичность чанка — SHA-256, не gear-hash (ложные совпадения).
  const identity = (buf, c) =>
    c.size +
    ':' +
    crypto
      .createHash('sha256')
      .update(buf.subarray(c.offset, c.offset + c.size))
      .digest('hex');
  const oldHashes = new Set(oldChunks.map((c) => identity(oldBuf, c)));
  let downloadBytes = 0;
  let changed = 0;
  for (const chunk of newChunks) {
    if (!oldHashes.has(identity(newBuf, chunk))) {
      downloadBytes += chunk.size;
      changed++;
    }
  }
  return {
    oldChunks: oldChunks.length,
    newChunks: newChunks.length,
    changedChunks: changed,
    downloadBytes,
    downloadPercentOfFull: Math.round((downloadBytes / newBuf.length) * 10000) / 100,
  };
}

// Замер на текущем asar: правка байта и вставка 32 байт в начало.
function cdcAsarMeasure(asarPath) {
  let buf;
  try {
    buf = fs.readFileSync(asarPath);
  } catch (e) {
    return { ok: false, problems: ['asar не прочитать: ' + e.code] };
  }
  const edited = Buffer.from(buf);
  edited[Math.floor(edited.length / 2)] ^= 0xff;
  const inserted = Buffer.concat([Buffer.alloc(32, 0x20), buf]);
  return {
    ok: true,
    problems: [],
    asarBytes: buf.length,
    params: CDC_PARAMS,
    sameLengthEdit: cdcDelta(buf, edited),
    insertionShift: cdcDelta(buf, inserted),
    detail:
      'CDC 4/8/16 KiB ресинхронизируется после вставки; фиксированные блоки давали 98-100% на той же модели',
  };
}

// ---------- ПRUN5: fail-closed приём Windows-evidence ----------
function evidenceVerdict(evidence) {
  const ev = evidence && typeof evidence === 'object' ? evidence : {};
  const platform = ev.meta?.platform;
  const samples = ev.samples && typeof ev.samples === 'object' ? ev.samples : {};
  const rows = [];
  const notMeasured = [];
  for (const budget of Budgets.DESKTOP_BUDGETS) {
    if (budget.id === 'desktop.sizeDeltaPct') {
      const sd = ev.sizeDelta;
      if (!sd || !Number.isSafeInteger(sd.prevBytes) || !Number.isSafeInteger(sd.currBytes)) {
        notMeasured.push(budget.id);
        rows.push({ id: budget.id, ok: false, status: 'NOT_MEASURED' });
        continue;
      }
      const verdict = Budgets.sizeDelta(sd.prevBytes, sd.currBytes, budget.budget);
      rows.push({ id: budget.id, ok: verdict.ok, status: 'MEASURED', value: verdict.deltaPct });
      continue;
    }
    const list = samples[budget.id];
    if (!Array.isArray(list) || !list.length) {
      notMeasured.push(budget.id);
      rows.push({ id: budget.id, ok: false, status: 'NOT_MEASURED' });
      continue;
    }
    if (budget.where === 'windows' && platform !== 'win32') {
      notMeasured.push(budget.id);
      rows.push({
        id: budget.id,
        ok: false,
        status: 'NOT_MEASURED',
        problems: ['пробы не с win32 (meta.platform=' + String(platform) + ')'],
      });
      continue;
    }
    const verdict = Budgets.budgetVerdict(list, budget);
    rows.push({
      id: budget.id,
      ok: verdict.ok,
      status: 'MEASURED',
      value: verdict.value,
      samples: verdict.samples,
      problems: verdict.problems,
    });
  }
  return {
    ok: rows.every((r) => r.ok),
    notMeasured,
    rows,
    detail: notMeasured.length
      ? 'NOT_MEASURED: ' + notMeasured.join(', ') + ' — зелёным не заявляется'
      : 'все бюджеты измерены',
  };
}

// ---------- ПRUN8: HAR replay через валидатор приложения ----------
const WG_ROUTES = [
  { kind: 'accountInfo', url: 'https://api.worldoftanks.eu/wotb/account/info/' },
  { kind: 'accountList', url: 'https://api.worldoftanks.eu/wotb/account/list/' },
  { kind: 'tanksStats', url: 'https://api.worldoftanks.eu/wotb/tanks/stats/' },
  { kind: 'encyclopediaVehicles', url: 'https://api.worldoftanks.eu/wotb/encyclopedia/vehicles/' },
  { kind: 'wgError', url: 'https://api.worldoftanks.eu/wotb/account/info/' },
];

function buildWgHar() {
  return {
    log: {
      version: '1.2',
      entries: WG_ROUTES.map((route) => ({
        request: {
          method: 'GET',
          url: route.url + '?application_id=FAKEKEY1234567890&account_id=100000001',
          headers: [{ name: 'Authorization', value: 'Bearer FAKE-TOKEN-123456' }],
          queryString: [
            { name: 'application_id', value: 'FAKEKEY1234567890' },
            { name: 'account_id', value: '100000001' },
          ],
          cookies: [{ name: 'session', value: 'FAKE-COOKIE-123456' }],
        },
        response: {
          status: 200,
          headers: [{ name: 'Set-Cookie', value: 'x=FAKE-COOKIE-123456' }],
          content: {
            mimeType: 'application/json',
            text: JSON.stringify(Wg.WG_FIXTURES[route.kind]),
          },
        },
      })),
    },
  };
}

async function wgHarReplay() {
  const raw = buildWgHar();
  const dirtyBefore = Har.scanHarSecrets(raw).length;
  const { har, redactions, problems: scrubProblems } = Har.scrubHar(raw);
  const problems = [...scrubProblems];
  if (dirtyBefore === 0) problems.push('исходный HAR не был грязным — scrub не доказан');
  const residual = Har.scanHarSecrets(har);
  if (residual.length) problems.push('остаток секретов после scrub: ' + residual.join('; '));
  let idx = 0;
  const replay = await Har.replayHar(har, async () => {
    const route = WG_ROUTES[idx++];
    const fixture = Wg.WG_FIXTURES[route.kind];
    const validation = Wg.validateWgResponse(
      route.kind === 'wgError' ? 'error' : route.kind,
      fixture,
    );
    if (!validation.ok) {
      throw new Error(
        'валидатор приложения отклонил ' + route.kind + ': ' + JSON.stringify(validation.errors),
      );
    }
    return { status: 200, json: fixture };
  });
  problems.push(...replay.problems);
  // Негативный контроль: битый WG-ответ валидатор обязан отклонить,
  // иначе replay зелёный впустую.
  const corrupted = JSON.parse(JSON.stringify(Wg.WG_FIXTURES.accountInfo));
  corrupted.data['100000001'].nickname = '';
  const negativeControl = !Wg.validateWgResponse('accountInfo', corrupted).ok;
  if (!negativeControl) problems.push('негативный контроль: битый accountInfo принят валидатором');
  return {
    ok: problems.length === 0,
    problems,
    entries: har.log.entries.length,
    redactions,
    negativeControl,
  };
}

// ---------- ПRUN8: рекурсивный compat-скан ----------
function collectJsFiles(root) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      out.push({ path: dir, text: '', error: e.code });
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') && !entry.name.endsWith('.min.js')) {
        out.push({ path: path.relative(root, full), text: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(root);
  return out;
}

function compatRecursive(roots) {
  const rows = [];
  const problems = [];
  for (const root of roots) {
    const files = collectJsFiles(root);
    const unreadable = files.filter((f) => f.error);
    if (unreadable.length)
      problems.push(root + ': не прочитать ' + unreadable.length + ' каталогов');
    if (files.length < 40) problems.push(root + ': js-файлов всего ' + files.length);
    const verdict = Har.compatScan(files);
    problems.push(...verdict.problems.map((p) => root + '/' + p));
    rows.push({ root, files: files.length, guarded: verdict.guarded.length, ok: verdict.ok });
  }
  return { ok: problems.length === 0, problems, rows, floor: Har.COMPAT_FLOOR };
}

// Throttling на реальных размерах: бандл веба и WG-ответ фикстуры.
function throttlingRealPayloads() {
  const payloads = [];
  const bundle = path.join(WEB, 'web-blitz.min.js');
  if (fs.existsSync(bundle)) {
    payloads.push({ id: 'web-bundle', bytes: fs.statSync(bundle).size });
  }
  payloads.push({
    id: 'wg-account-info',
    bytes: Buffer.byteLength(JSON.stringify(Wg.WG_FIXTURES.accountInfo)),
  });
  payloads.push({
    id: 'wg-tanks-stats',
    bytes: Buffer.byteLength(JSON.stringify(Wg.WG_FIXTURES.tanksStats)),
  });
  // Бюджет модели: даже slow-3g обязан отдать WG-ответ за 10 с,
  // бандл веба — за 30 с (первая загрузка, дальше кэш).
  const wgMatrix = Har.throttlingMatrix(payloads.slice(1), 10000);
  const bundleMatrix = Har.throttlingMatrix(payloads.slice(0, 1), 30000);
  return {
    ok: wgMatrix.ok && bundleMatrix.ok && payloads.length === 3,
    problems: [...wgMatrix.problems, ...bundleMatrix.problems],
    payloads,
    rows: [...bundleMatrix.rows, ...wgMatrix.rows],
    model: true,
  };
}

async function proof() {
  const pairs = measureArchivePairs(ARCHIVE);
  const census = asarCensus(DIST_ASAR);
  const cdc = cdcAsarMeasure(DIST_ASAR);
  const archiveJs = archiveJsCheck(SRC);
  const evidence = evidenceVerdict({});
  const replay = await wgHarReplay();
  const compat = compatRecursive([path.join(SRC, 'renderer'), WEB]);
  const throttling = throttlingRealPayloads();
  const sizeLimit = Budgets.checkSizeLimit(WEB);
  const localOk =
    pairs.ok &&
    census.ok &&
    cdc.ok &&
    archiveJs.ok &&
    replay.ok &&
    compat.ok &&
    throttling.ok &&
    sizeLimit.ok;
  return {
    verdict: localOk ? 'LOCAL_GREEN_WINDOWS_NOT_MEASURED' : 'LOCAL_RED',
    pot1: {
      archivePairs: {
        installers: pairs.installers,
        pairs: pairs.pairs.length,
        medianDownloadPercent: pairs.medianDownloadPercent,
        maxDownloadPercent: pairs.maxDownloadPercent,
        worstPair: pairs.worstPair,
        sizeBudgetViolations: pairs.sizeBudgetViolations,
        problems: pairs.problems,
      },
      asarCensus: {
        files: census.files,
        bytes: census.bytes,
        extensions: census.extensions,
        preCompressedMatched: census.preCompressedMatched,
        preCompressedMatchedBytes: census.preCompressedMatchedBytes,
        verdict: census.verdict?.detail,
        problems: census.problems,
      },
      archiveJs,
      cdcAsar: cdc,
      residual: 'пара установщиков 2.3.0 (CI Windows) NOT_MEASURED',
    },
    prun5: {
      budgets: Budgets.validateDesktopBudgets(),
      sizeLimitWeb: {
        ok: sizeLimit.ok,
        entries: sizeLimit.entries.length,
        problems: sizeLimit.problems,
      },
      windowsEvidence: evidence,
      residual: 'старт p95/private bytes/CPU idle/IPC p99/OCR на Windows NOT_MEASURED',
    },
    prun8: {
      wgHarReplay: replay,
      compat,
      throttling: {
        ok: throttling.ok,
        payloads: throttling.payloads,
        problems: throttling.problems,
      },
      residual: 'живой HAR с ПК владельца и contentTracing на Windows NOT_MEASURED',
    },
  };
}

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'proof') {
    proof()
      .then((result) => {
        console.log(JSON.stringify(result, null, 2));
        process.exit(result.verdict.startsWith('LOCAL_GREEN') ? 0 : 1);
      })
      .catch((e) => {
        console.error('proof упал: ' + e.message);
        process.exit(1);
      });
  } else if (cmd === 'evidence' && process.argv[3]) {
    const verdict = evidenceVerdict(JSON.parse(fs.readFileSync(process.argv[3], 'utf8')));
    console.log(JSON.stringify(verdict, null, 2));
    process.exit(verdict.ok ? 0 : 1);
  } else {
    console.error('usage: node tools/a15-ota-perf-runtime230.cjs proof|evidence <file.json>');
    process.exit(2);
  }
}

module.exports = {
  parseSetupVersion,
  compareVersion,
  listArchiveInstallers,
  measureArchivePairs,
  readAsarHeader,
  asarCensus,
  archiveJsCheck,
  CDC_PARAMS,
  cdcChunks,
  cdcDelta,
  cdcAsarMeasure,
  evidenceVerdict,
  buildWgHar,
  wgHarReplay,
  collectJsFiles,
  compatRecursive,
  throttlingRealPayloads,
  proof,
};
