'use strict';
/* product-perf-wave230.test.cjs — ПОТ1/MAXC5/ПRUN8 волна A-product/perf:
 * реальная пара blockmap, вердикт compression, секции диагностики.
 * Свежий store/дефолты: чистые функции + runDiagnostics без dep
 * (detail не меняется) и с dep (упавший путь назван). Секретов нет. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Pot1 = require('./pot1-measure230.cjs');
const WinEnv = require('../win-env230.js');
const Tracing = require('../content-tracing230.js');
const Diagnostics = require('../diagnostics.js');

const SRC = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function blockmapBuf(chunks, gzip) {
  const crypto = require('node:crypto');
  const map = {
    version: '2',
    files: [
      {
        name: 'file',
        offset: 0,
        checksums: chunks.map((c) => crypto.createHash('sha256').update(c).digest('base64')),
        sizes: chunks.map((c) => c.length),
      },
    ],
  };
  const json = Buffer.from(JSON.stringify(map));
  return gzip ? zlib.gzipSync(json) : json;
}

test('ПОТ1: реальный формат blockmap (gzip, version строкой), известные значения', () => {
  const a = Buffer.alloc(10000, 65);
  const b = Buffer.alloc(10000, 66);
  const oldBuf = blockmapBuf([a, a, a, a], true);
  const newBuf = blockmapBuf([a, a, b, a], false);
  const r = Pot1.measureBlockmapPair(oldBuf, newBuf);
  assert.equal(r.oldBytes, 40000);
  assert.equal(r.downloadBytes, 10000);
  assert.equal(r.downloadPercentOfFull, 25);
  assert.throws(() => Pot1.parseBlockmapContent(Buffer.alloc(0)), /пустой/);
});

test('ПОТ1: compression maximum/preCompressed вердикт по механизму builder', () => {
  const nsis = Pot1.compressionConfigVerdict({
    target: 'nsis',
    payloadExtensions: ['.exe', '.dll', '.asar', '.pak'],
  });
  assert.equal(nsis.normalMx, 9);
  assert.equal(nsis.maximumMx, 9);
  assert.equal(nsis.maximumChangesSize, false);
  assert.equal(nsis.preCompressedEffect, 'none');
  const withVideo = Pot1.compressionConfigVerdict({
    target: 'nsis',
    payloadExtensions: ['mp4', '.exe'],
  });
  assert.deepEqual(withVideo.preCompressedMatched, ['.mp4']);
  const zip = Pot1.compressionConfigVerdict({ target: 'zip', payloadExtensions: [] });
  assert.equal(zip.maximumChangesSize, true);
  const measured = JSON.parse(read('tools/pot1-real-pair-2026-12-13.json'));
  assert.equal(measured.installerBlockmapDelta.downloadPercentOfFull, 3.41);
  assert.ok(measured.storeAsarDelta.chunkSweep.every((x) => x.downloadPercentOfFull >= 98));
});

test('MAXC5: proxySection называет упавший путь, хост прокси не в detail', () => {
  const ok = WinEnv.proxySection({
    renderer: { ok: true },
    main: { ok: true },
    updater: { ok: true },
    decision: 'proxy',
  });
  assert.equal(ok.status, null);
  assert.match(ok.detail, /системный прокси\/PAC задан/);
  const bad = WinEnv.proxySection({
    renderer: { ok: true },
    main: { ok: false },
    updater: { ok: true },
    decision: 'error',
  });
  assert.equal(bad.status, 'warn');
  assert.deepEqual(bad.failed, ['main']);
  assert.match(bad.detail, /главный процесс/);
});

test('ПRUN8: tracingSection честно про доступность и кап', () => {
  const yes = Tracing.tracingSection({ available: true });
  assert.match(yes.detail, /contentTracing доступен/);
  assert.match(yes.detail, /scrub/);
  const no = Tracing.tracingSection(null);
  assert.equal(no.available, false);
  assert.match(no.detail, /недоступен/);
});

test('MAXC5/ПRUN8: диагностика с dep называет путь, без dep не меняется', async () => {
  const base = await Diagnostics.runDiagnostics({});
  const internetBase = base.checks.find((c) => c.id === 'internet');
  assert.doesNotMatch(internetBase.detail, /resolveProxy/);
  const withDeps = await Diagnostics.runDiagnostics({
    proxyState: () => ({
      renderer: { ok: true },
      main: { ok: false },
      updater: { ok: true },
      decision: 'error',
    }),
    tracingState: () => ({ available: true }),
  });
  const internet = withDeps.checks.find((c) => c.id === 'internet');
  assert.match(internet.detail, /главный процесс/);
  const memory = withDeps.checks.find((c) => c.id === 'memory');
  assert.match(memory.detail, /contentTracing доступен/);
});

test('гигиена: main не вырос, модули ≤600, wiring на месте, без пустых catch', () => {
  const main = read('main.js');
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main не вырос сверх cap'); // фаза32
  assert.match(main, /resolveProxy\('https:\/\/raw\.githubusercontent\.com\/'\)/);
  assert.match(main, /proxyState:/);
  assert.match(main, /tracingState:/);
  for (const rel of ['win-env230.js', 'content-tracing230.js', 'diagnostics.js']) {
    const src = read(rel);
    assert.ok(src.split('\n').length - 1 <= capFor(rel, 600), rel + ' сверх cap'); // фаза32
    assert.doesNotMatch(src, /catch\s*(\([^)]*\))?\s*\{\s*\}/, rel);
  }
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('win-env230.js'));
  assert.ok(pkg.build.files.includes('content-tracing230.js'));
});
