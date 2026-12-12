// Blitz Stats — тесты собственного дифференциального загрузчика (пакет 7).
// Запуск: node --test tools/delta-update.test.cjs
// Локальный single-range сервер-мок (206, как GitHub Releases; multi-range
// не нужен и не используется), синтетические установщики с blockmap в
// формате app-builder, реконструкция байт-в-байт, битый блок ловится
// sha512, обрыв сети — ошибка и удалённый временный файл (откат делает
// main.js), кэш одной версии. Реальная пара установщиков — отдельным
// замером (см. отчёт пакета), здесь только если заданы env-пути.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Delta = requireHere('../delta-update.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-delta-'));
}

// Детерминированный псевдослучайный блок: одинаковый seed — одинаковые байты.
function makeBlock(seed, size) {
  const out = Buffer.alloc(size);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = (x >> 8) & 0xff;
  }
  return out;
}

// Установщик из блоков + blockmap формата app-builder (gzip JSON).
function makeInstaller(blocks) {
  const data = Buffer.concat(blocks);
  const checksums = blocks.map((b) =>
    crypto.createHash('sha256').update(b).digest('base64').slice(0, 24),
  );
  const blockMap = {
    version: 2,
    files: [{ name: 'file', offset: 0, checksums, sizes: blocks.map((b) => b.length) }],
  };
  return {
    data,
    blockMap,
    blockMapBuffer: zlib.gzipSync(JSON.stringify(blockMap)),
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
  };
}

// Сервер как GitHub Releases: single-range -> 206 + Content-Range,
// без Range -> 200 целиком, multi-range -> 501. opts.corrupt(start,end,buf)
// портит байты, opts.failTimes — сколько первых range-запросов оборвать,
// opts.ignoreRange — всегда 200.
function serve(data, opts) {
  const o = opts || {};
  const stats = { rangeRequests: 0, fullRequests: 0, multiRange: 0, bytesSent: 0, ranges: [] };
  let failsLeft = o.failTimes || 0;
  const server = http.createServer((req, res) => {
    const range = req.headers.range;
    if (range && String(range).includes(',')) {
      stats.multiRange += 1;
      res.writeHead(501);
      res.end();
      return;
    }
    if (!o.ignoreRange && range) {
      const m = String(range).match(/bytes=(\d+)-(\d+)/);
      if (m) {
        stats.rangeRequests += 1;
        const start = Number(m[1]);
        const end = Math.min(Number(m[2]), data.length - 1);
        stats.ranges.push([start, end]);
        if (failsLeft > 0) {
          failsLeft -= 1;
          // Обрыв посреди тела: часть байт ушла, сокет умер.
          res.writeHead(206, {
            'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
            'Content-Length': end - start + 1,
          });
          res.write(data.subarray(start, start + Math.floor((end - start + 1) / 2)));
          setImmediate(() => res.socket.destroy());
          return;
        }
        let body = Buffer.from(data.subarray(start, end + 1));
        if (o.corrupt) body = o.corrupt(start, end, body);
        stats.bytesSent += body.length;
        res.writeHead(206, {
          'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
          'Content-Length': body.length,
        });
        res.end(body);
        return;
      }
    }
    stats.fullRequests += 1;
    stats.bytesSent += data.length;
    res.writeHead(200, { 'Content-Length': data.length });
    res.end(data);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        stats,
        url: 'http://127.0.0.1:' + server.address().port + '/BlitzStats-Setup-9.9.9.exe',
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function fixture() {
  // Старый: 40 блоков по 16 КБ. Новый: 3 блока изменены подряд, 1 блок
  // переехал, 2 блока добавлены в конце, остальные те же.
  const oldBlocks = [];
  for (let i = 0; i < 40; i++) oldBlocks.push(makeBlock(1000 + i, 16384));
  const newBlocks = oldBlocks.slice();
  newBlocks[10] = makeBlock(777001, 16384);
  newBlocks[11] = makeBlock(777002, 16384);
  newBlocks[12] = makeBlock(777003, 16384);
  newBlocks[20] = oldBlocks[5]; // переехавший блок — copy из старого offset
  newBlocks.push(makeBlock(888001, 16384), makeBlock(888002, 9000));
  return { oldI: makeInstaller(oldBlocks), newI: makeInstaller(newBlocks) };
}

test('parseBlockMap: gzip и сырой JSON, битый вход отклоняется', () => {
  const { newI } = fixture();
  const parsed = Delta.parseBlockMap(newI.blockMapBuffer);
  assert.equal(parsed.totalSize, newI.data.length);
  assert.equal(parsed.blockCount, 42);
  assert.equal(Delta.parseBlockMap(JSON.stringify(newI.blockMap)).totalSize, newI.data.length);
  assert.throws(() => Delta.parseBlockMap(Buffer.from('not json')), /blockmap/);
  assert.throws(
    () => Delta.parseBlockMap({ version: 2, files: [{ checksums: ['a'], sizes: [1, 2] }] }),
    /blockmap/,
  );
});

test('computePlan: изменившиеся блоки, переезд, склейка соседних', () => {
  const { oldI, newI } = fixture();
  const plan = Delta.computePlan(
    Delta.parseBlockMap(oldI.blockMapBuffer),
    Delta.parseBlockMap(newI.blockMapBuffer),
  );
  // Изменены 3 подряд + 2 в конце = 5 блоков; переехавший блок — copy.
  assert.equal(plan.changedBlocks, 5);
  assert.equal(plan.downloadBytes, 16384 * 4 + 9000);
  assert.equal(plan.copyBytes + plan.downloadBytes, newI.data.length);
  assert.equal(plan.downloadOps, 2); // 3 соседних склеены в один диапазон
  const ranges = Delta.splitRanges(plan.ops, 20000);
  assert.ok(ranges.every((r) => r.end - r.start <= 20000));
  assert.equal(
    ranges.reduce((a, r) => a + (r.end - r.start), 0),
    plan.downloadBytes,
  );
});

test('computePlan: короткий copy-просвет между download склеивается честно', () => {
  const blocks = [];
  for (let i = 0; i < 6; i++) blocks.push(makeBlock(50 + i, 1000));
  const changed = blocks.slice();
  changed[1] = makeBlock(9001, 1000);
  changed[3] = makeBlock(9003, 1000);
  const oldI = makeInstaller(blocks);
  const newI = makeInstaller(changed);
  const plan = Delta.computePlan(
    Delta.parseBlockMap(oldI.blockMapBuffer),
    Delta.parseBlockMap(newI.blockMapBuffer),
    { mergeGapBytes: 2000 },
  );
  assert.equal(plan.downloadOps, 1);
  assert.equal(plan.downloadBytes, 3000); // просвет посчитан в загрузку
  const noMerge = Delta.computePlan(
    Delta.parseBlockMap(oldI.blockMapBuffer),
    Delta.parseBlockMap(newI.blockMapBuffer),
    { mergeGapBytes: 0 },
  );
  assert.equal(noMerge.downloadOps, 2);
  assert.equal(noMerge.downloadBytes, 2000);
});

test('blockMapUrlFor и parseLatestYml: blockMapSize, абсолютный URL релиза', () => {
  const url =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.7/BlitzStats-Setup-2.2.7.exe';
  assert.equal(Delta.blockMapUrlFor(url), url + '.blockmap');
  const yml = [
    'version: 2.2.7',
    'files:',
    '  - url: ' + url,
    '    sha512: abcDEF123+/==',
    '    size: 123456',
    '    blockMapSize: 98765',
    'path: BlitzStats-Setup-2.2.7.exe',
    'sha512: abcDEF123+/==',
    "releaseDate: '2026-12-12T00:00:00.000Z'",
    '',
  ].join('\n');
  const parsed = Delta.parseLatestYml(yml);
  assert.equal(parsed.version, '2.2.7');
  assert.equal(parsed.url, url);
  assert.equal(parsed.sha512, 'abcDEF123+/==');
  assert.equal(parsed.size, 123456);
  assert.equal(parsed.blockMapSize, 98765);
  // Старый канал без blockMapSize парсится честно в null.
  assert.equal(Delta.parseLatestYml(yml.replace(/.*blockMapSize.*\n/, '')).blockMapSize, null);
});

test('downloadDelta: реконструкция байт-в-байт single-range запросами', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'pending', 'new.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const srv = await serve(newI.data);
  const progress = [];
  try {
    const r = await Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: srv.url,
      destPath,
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      allowHttp: true,
      chunkBytes: 20000,
      concurrency: 3,
      onProgress: (p) => progress.push(p),
    });
    assert.equal(r.ok, true);
    assert.ok(fs.readFileSync(destPath).equals(newI.data), 'байт-в-байт');
    assert.equal(await Delta.sha512File(destPath), newI.sha512);
    assert.equal(srv.stats.multiRange, 0, 'multi-range не использовался');
    assert.equal(srv.stats.fullRequests, 0, 'полной загрузки не было');
    assert.equal(srv.stats.bytesSent, r.downloadBytes, 'по сети ушла только дельта');
    assert.ok(r.downloadBytes < newI.data.length / 5, 'дельта заметно меньше полной');
    const last = progress[progress.length - 1];
    assert.equal(last.percent, 100);
    assert.equal(last.downloadTotal, r.downloadBytes);
  } finally {
    await srv.close();
  }
});

test('downloadDelta: битый блок ловится sha512, файл удалён (откат)', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'new.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const srv = await serve(newI.data, {
    corrupt: (start, end, body) => {
      const b = Buffer.from(body);
      b[0] = b[0] ^ 0xff;
      return b;
    },
  });
  try {
    await assert.rejects(
      Delta.downloadDelta({
        oldInstallerPath: oldPath,
        oldBlockMap: oldI.blockMapBuffer,
        newBlockMap: newI.blockMapBuffer,
        newUrl: srv.url,
        destPath,
        expectedSize: newI.data.length,
        expectedSha512: newI.sha512,
        allowHttp: true,
      }),
      (e) => e.code === 'sha512-mismatch',
    );
    assert.equal(fs.existsSync(destPath), false, 'битый файл не остался для запуска');
  } finally {
    await srv.close();
  }
});

test('downloadDelta: обрыв сети посреди — ретраи, потом честная ошибка', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  // Два обрыва: ретраи должны вытянуть.
  const srv = await serve(newI.data, { failTimes: 2 });
  try {
    const r = await Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: srv.url,
      destPath: path.join(dir, 'new.exe'),
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      allowHttp: true,
      retries: 3,
      retryDelayMs: 1,
    });
    assert.equal(r.ok, true);
    assert.ok(fs.readFileSync(path.join(dir, 'new.exe')).equals(newI.data));
  } finally {
    await srv.close();
  }
  // Обрывы без конца: ошибка, временного файла нет.
  const srv2 = await serve(newI.data, { failTimes: 100 });
  try {
    await assert.rejects(
      Delta.downloadDelta({
        oldInstallerPath: oldPath,
        oldBlockMap: oldI.blockMapBuffer,
        newBlockMap: newI.blockMapBuffer,
        newUrl: srv2.url,
        destPath: path.join(dir, 'new2.exe'),
        expectedSize: newI.data.length,
        expectedSha512: newI.sha512,
        allowHttp: true,
        retries: 1,
        retryDelayMs: 1,
        concurrency: 1,
      }),
    );
    assert.equal(fs.existsSync(path.join(dir, 'new2.exe')), false);
  } finally {
    await srv2.close();
  }
});

test('downloadDelta: сервер без Range (200) — отказ, не полная загрузка под видом дельты', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const srv = await serve(newI.data, { ignoreRange: true });
  try {
    await assert.rejects(
      Delta.downloadDelta({
        oldInstallerPath: oldPath,
        oldBlockMap: oldI.blockMapBuffer,
        newBlockMap: newI.blockMapBuffer,
        newUrl: srv.url,
        destPath: path.join(dir, 'new.exe'),
        expectedSize: newI.data.length,
        expectedSha512: newI.sha512,
        allowHttp: true,
      }),
      (e) => e.code === 'range-unavailable',
    );
    assert.equal(fs.existsSync(path.join(dir, 'new.exe')), false);
  } finally {
    await srv.close();
  }
});

test('downloadDelta: дельта почти полная и нет sha512 — честные отказы до сети', async () => {
  const oldI = makeInstaller([makeBlock(1, 16384), makeBlock(2, 16384)]);
  const newI = makeInstaller([makeBlock(3, 16384), makeBlock(4, 16384)]);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  await assert.rejects(
    Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/x.exe',
      destPath: path.join(dir, 'new.exe'),
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
    }),
    (e) => e.code === 'delta-not-worth-it',
  );
  await assert.rejects(
    Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/x.exe',
      destPath: path.join(dir, 'new.exe'),
      expectedSize: newI.data.length,
      expectedSha512: null,
    }),
    (e) => e.code === 'no-sha512',
  );
});

test('downloadDelta: воркер не ретраит после firstError и не перескакивает deadline', async () => {
  const oldBlocks = [1, 2, 3, 4].map((seed) => makeBlock(seed, 16384));
  const newBlocks = oldBlocks.slice();
  newBlocks[0] = makeBlock(101, 16384);
  newBlocks[2] = makeBlock(103, 16384);
  const oldI = makeInstaller(oldBlocks);
  const newI = makeInstaller(newBlocks);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);

  let secondAttempts = 0;
  const timeouts = [];
  await assert.rejects(
    Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/setup.exe',
      destPath: path.join(dir, 'new.exe'),
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      chunkBytes: 16384,
      mergeGapBytes: 0,
      concurrency: 2,
      retries: 5,
      retryDelayMs: 50,
      deadlineMs: 1000,
      rangeTimeoutMs: 180000,
      fetchRange: async (url, start, end, opts) => {
        timeouts.push(opts.timeoutMs);
        if (start === 0) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          const err = new Error('range unavailable');
          err.code = 'range-unavailable';
          throw err;
        }
        secondAttempts += 1;
        throw new Error('temporary network error');
      },
    }),
    (e) => e.code === 'range-unavailable',
  );
  assert.equal(secondAttempts, 1);
  assert.ok(timeouts.every((timeout) => timeout > 0 && timeout <= 1000));
});

test('кэш: одна версия, валидация sha512, прунинг чужих и tmp', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const cacheDir = path.join(dir, 'update-cache');
  const src1 = path.join(dir, 'setup-1.exe');
  const src2 = path.join(dir, 'setup-2.exe');
  fs.writeFileSync(src1, oldI.data);
  fs.writeFileSync(src2, newI.data);
  Delta.storeCache({
    cacheDir,
    installerPath: src1,
    blockMapBuffer: oldI.blockMapBuffer,
    version: '2.2.6',
    sha512: oldI.sha512,
    size: oldI.data.length,
    downloadUrl: 'https://github.com/x/v2.2.6/BlitzStats-Setup-2.2.6.exe',
  });
  let v = await Delta.validateCache(cacheDir);
  assert.equal(v.ok, true);
  assert.equal(v.meta.version, '2.2.6');
  // Следующая версия вытесняет предыдущую: кэш не растёт.
  Delta.storeCache({
    cacheDir,
    installerPath: src2,
    blockMapBuffer: newI.blockMapBuffer,
    version: '2.2.7',
    sha512: newI.sha512,
    size: newI.data.length,
    downloadUrl: 'https://github.com/x/v2.2.7/BlitzStats-Setup-2.2.7.exe',
  });
  const names = fs.readdirSync(cacheDir).sort();
  assert.deepEqual(names, [
    'delta-cache.json',
    'installer-2.2.7.exe',
    'installer-2.2.7.exe.blockmap',
  ]);
  v = await Delta.validateCache(cacheDir);
  assert.equal(v.ok, true);
  assert.equal(v.blockMap.totalSize, newI.data.length);
  // Порча кэша ловится до сети.
  const cached = fs.readFileSync(v.installerPath);
  cached[100] = cached[100] ^ 0xff;
  fs.writeFileSync(v.installerPath, cached);
  v = await Delta.validateCache(cacheDir);
  assert.equal(v.ok, false);
  assert.equal(v.reason, 'cache-sha512-mismatch');
  // tmp-мусор чистится, чужие файлы не трогаются.
  fs.writeFileSync(path.join(cacheDir, 'tmp-installer-123.exe'), 'x');
  fs.writeFileSync(path.join(cacheDir, 'user-file.txt'), 'keep');
  Delta.pruneCache(cacheDir, '2.2.7');
  assert.equal(fs.existsSync(path.join(cacheDir, 'tmp-installer-123.exe')), false);
  assert.equal(fs.existsSync(path.join(cacheDir, 'user-file.txt')), true);
  // pending: собранные установщики старых версий и .delta-tmp после
  // краша не должны накапливаться; текущая версия и чужие файлы живут.
  const pendingDir = path.join(cacheDir, 'pending');
  const pendingNested = path.join(pendingDir, 'nested');
  fs.mkdirSync(pendingNested, { recursive: true });
  for (const name of [
    'BlitzStats-Setup-2.2.5.exe',
    'BlitzStats-Setup-2.2.6.exe',
    'BlitzStats-Setup-2.2.7.exe',
    'BlitzStats-Setup-2.2.8.exe.delta-tmp',
    'user-file.txt',
  ]) {
    fs.writeFileSync(path.join(pendingDir, name), 'x');
  }
  fs.writeFileSync(path.join(pendingNested, 'BlitzStats-Setup-2.2.4.exe'), 'x');
  fs.writeFileSync(path.join(pendingNested, 'BlitzStats-Setup-2.2.7.exe.delta-tmp'), 'x');
  const removed = Delta.pruneCache(cacheDir, '2.2.7');
  assert.deepEqual(fs.readdirSync(pendingDir).sort(), [
    'BlitzStats-Setup-2.2.7.exe',
    'nested',
    'user-file.txt',
  ]);
  assert.deepEqual(fs.readdirSync(pendingNested), []);
  assert.ok(removed.includes(path.join('pending', 'BlitzStats-Setup-2.2.6.exe')));
  assert.ok(removed.includes(path.join('pending', 'BlitzStats-Setup-2.2.8.exe.delta-tmp')));
  // Пустой кэш — честный no-cache (первая ручная установка).
  assert.equal((await Delta.validateCache(path.join(dir, 'empty'))).reason, 'no-cache');
});

test('fetchBlockMap: размер из канала проверяется', async () => {
  const { newI } = fixture();
  const srv = await serve(newI.blockMapBuffer);
  try {
    const ok = await Delta.fetchBlockMap(srv.url, {
      allowHttp: true,
      expectedSize: newI.blockMapBuffer.length,
    });
    assert.equal(ok.blockMap.totalSize, newI.data.length);
    await assert.rejects(
      Delta.fetchBlockMap(srv.url, { allowHttp: true, expectedSize: 123 }),
      (e) => e.code === 'blockmap-size-mismatch',
    );
  } finally {
    await srv.close();
  }
});

// Реальная пара установщиков: только когда пути заданы явно (в CI и
// стейджинге установщиков нет — тест честно пропускается, замер делается
// локально и попадает в отчёт пакета цифрами, а не оценкой).
test('реальные установщики: дельта и реконструкция (env)', async (t) => {
  const oldPath = process.env.BLITZ_DELTA_OLD_INSTALLER;
  const newPath = process.env.BLITZ_DELTA_NEW_INSTALLER;
  if (!oldPath || !newPath) {
    t.skip('BLITZ_DELTA_OLD_INSTALLER/BLITZ_DELTA_NEW_INSTALLER не заданы');
    return;
  }
  const dir = tmpDir();
  const newData = fs.readFileSync(newPath);
  const srv = await serve(newData);
  try {
    const r = await Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: fs.readFileSync(oldPath + '.blockmap'),
      newBlockMap: fs.readFileSync(newPath + '.blockmap'),
      newUrl: srv.url,
      destPath: path.join(dir, 'reconstructed.exe'),
      expectedSize: newData.length,
      expectedSha512: crypto.createHash('sha512').update(newData).digest('base64'),
      allowHttp: true,
    });
    assert.ok(fs.readFileSync(r.destPath).equals(newData));
    console.log(
      'DELTA-MEASURED old=' +
        fs.statSync(oldPath).size +
        ' new=' +
        newData.length +
        ' downloadBytes=' +
        r.downloadBytes +
        ' networkBytes=' +
        srv.stats.bytesSent +
        ' ranges=' +
        r.ranges +
        ' changedBlocks=' +
        r.changedBlocks +
        '/' +
        r.totalBlocks,
    );
  } finally {
    await srv.close();
  }
});
