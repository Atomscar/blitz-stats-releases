// QC13:11-232: ремонт blockmap на месте при установщике-симлинке в кэше.
// Раньше storeCache хэшировал сквозь ссылку и рапортовал complete при
// мёртвом кэше (cacheFilesPresent ложный, validateCache отказывал).
// Теперь симлинк заменяется проверенной копией, complete — только после
// повторной проверки читателями; журнал main.js — только по факту проверки.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createRequire } = require('node:module');
const requireHere = createRequire(__filename);
const Delta = requireHere('../delta-cache.js');

function fixture() {
  const data = Buffer.alloc(4096, 7);
  const blockMap = {
    version: 2,
    files: [
      {
        name: 'file',
        offset: 0,
        checksums: [crypto.createHash('sha256').update(data).digest('base64').slice(0, 24)],
        sizes: [data.length],
      },
    ],
  };
  return {
    data,
    blockMapBuffer: zlib.gzipSync(JSON.stringify(blockMap)),
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
  };
}

test('QC13:11-232 симлинк установщика в кэше заменяется настоящим файлом, кэш жив', async () => {
  const f = fixture();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-delta-symlink-'));
  const cacheDir = path.join(dir, 'update-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const outside = path.join(dir, 'outside.exe');
  fs.writeFileSync(outside, f.data);
  const dest = path.join(cacheDir, 'installer-2.3.2.exe');
  fs.symlinkSync(outside, dest);
  const stored = Delta.storeCache({
    cacheDir,
    installerPath: dest,
    blockMapBuffer: f.blockMapBuffer,
    version: '2.3.2',
    sha512: f.sha512,
    size: f.data.length,
    downloadUrl: 'https://github.com/x/v2.3.2/BlitzStats-Setup-2.3.2.exe',
  });
  assert.equal(stored.complete, true);
  const st = fs.lstatSync(dest);
  assert.equal(st.isSymbolicLink(), false, 'симлинк обязан быть заменён настоящим файлом');
  assert.equal(st.isFile(), true);
  assert.equal(Delta.cacheFilesPresent(Delta.readCache(cacheDir)), true);
  const v = await Delta.validateCache(cacheDir);
  assert.equal(v.ok, true);
  // Цель ссылки не тронута.
  assert.deepEqual(fs.readFileSync(outside), f.data);
});

test('QC13:11-232 журнал main.js пишет восстановлен только после validateCache', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const at = main.indexOf('blockmap восстановлен из релиза');
  assert.ok(at > 0);
  const before = main.slice(Math.max(0, at - 400), at);
  assert.match(before, /validateCache\(cacheDir\)/);
  assert.match(before, /healedCache\.ok/);
});
