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
    '    sha512: ' + 'a'.repeat(85) + 'A==',
    '    size: 123456',
    '    blockMapSize: 98765',
    'path: BlitzStats-Setup-2.2.7.exe',
    'sha512: ' + 'a'.repeat(85) + 'A==',
    "releaseDate: '2026-12-12T00:00:00.000Z'",
    '',
  ].join('\n');
  const parsed = Delta.parseLatestYml(yml);
  assert.equal(parsed.version, '2.2.7');
  assert.equal(parsed.url, url);
  assert.equal(parsed.sha512, 'a'.repeat(85) + 'A==');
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
    // QC 22 Dec 14:51: ненулевой путь — потолок 99 до done прежний.
    assert.ok(
      progress.filter((p) => p.phase !== 'done').every((p) => p.percent <= 99),
      'до завершения сборки процент не выше 99',
    );
  } finally {
    await srv.close();
  }
});

test('QC1451 нулевая дельта: 0 из 0 — процент неизвестен, не 99, подпись сборки из кэша', async () => {
  // Кэш уже содержит тот же установщик: план — ноль байт к
  // скачиванию, вся сборка локальная. Seeded-детектор: возврат 99
  // при 0/0 в emitProgress обязан красить этот тест.
  const blocks = [makeBlock(4242, 16384), makeBlock(4243, 9000)];
  const same = makeInstaller(blocks);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'new.exe');
  fs.writeFileSync(oldPath, same.data);
  const progress = [];
  let fetches = 0;
  const r = await Delta.downloadDelta({
    oldInstallerPath: oldPath,
    oldBlockMap: same.blockMapBuffer,
    newBlockMap: same.blockMapBuffer,
    newUrl: 'https://example.invalid/BlitzStats-Setup-9.9.9.exe',
    destPath,
    expectedSize: same.data.length,
    expectedSha512: same.sha512,
    fetchRange: async () => {
      fetches += 1;
      throw new Error('сеть при нулевой дельте не нужна');
    },
    onProgress: (p) => progress.push(p),
  });
  assert.equal(r.downloadBytes, 0);
  assert.equal(fetches, 0, 'по сети ничего не качалось');
  assert.ok(fs.readFileSync(destPath).equals(same.data), 'собран из кэша байт-в-байт');
  const beforeDone = progress.filter((p) => p.phase !== 'done');
  assert.ok(beforeDone.length >= 2, 'были события сборки и проверки');
  assert.ok(
    beforeDone.every((p) => p.downloadedBytes === 0 && p.downloadTotal === 0),
    'скачано 0 из 0 на всех этапах до завершения',
  );
  assert.ok(
    beforeDone.every((p) => p.percent === null),
    'процент без знаменателя неизвестен (null), а не 99: ' + JSON.stringify(beforeDone),
  );
  assert.ok(
    beforeDone.some((p) => p.phase === 'copy'),
    'этап сборки из кэша назван copy',
  );
  assert.ok(
    beforeDone.some((p) => p.phase === 'verify'),
    'этап проверки назван verify',
  );
  assert.equal(progress[progress.length - 1].percent, 100, '100 — только завершённая сборка');
  // Неизвестный процент обязан доходить до интерфейса, а не
  // отклоняться IPC-валидатором молча.
  const { validatePushPayload } = requireHere('../ipc-validate.js');
  assert.equal(
    validatePushPayload('update-progress', [
      { percent: null, detail: 'Сборка обновления 9.9.9 из кэша: скачивать ничего не нужно' },
    ]).ok,
    true,
    'percent=null проходит IPC',
  );
  assert.equal(
    validatePushPayload('update-progress', [{ percent: '99', detail: 'x' }]).ok,
    false,
    'строковый процент по-прежнему отклоняется',
  );
  // Подписи этапов в main/renderer: сборка и проверка не называются
  // скачиванием, шаг assembling существует на обеих сторонах.
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(
    mainSrc.includes("'Сборка обновления ' + upd.version + ' из кэша: '"),
    'main: подпись сборки',
  );
  assert.ok(
    mainSrc.includes("'Проверка собранного обновления ' + upd.version"),
    'main: подпись проверки',
  );
  assert.ok(mainSrc.includes("setUpdateStep('assembling'"), 'main: шаг assembling');
  assert.ok(
    mainSrc.includes('p.total === 0 ? null'),
    'main: полная загрузка при total=0 — процент неизвестен',
  );
  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(rendererSrc.includes("updStep === 'assembling'"), 'renderer: шаг assembling');
  assert.ok(rendererSrc.includes('Собираю обновление из кэша'), 'renderer: подпись сборки');
  assert.ok(rendererSrc.includes('процент неизвестен'), 'renderer: неизвестный процент назван');
});

test('downloadDelta: битый блок ловится sha512, файл удалён (откат)', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'new.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const srv = await serve(newI.data, {
    corrupt: (_start, _end, body) => {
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
      fetchRange: async (_url, start, _end, opts) => {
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

// ---------- ПДЕЛЬТА (2.2.8): остаточные дефекты delta-update ----------
// Фаза 1 — свежий кэш/дефолты и враждебные входные данные; фаза 2 —
// существующий профиль (meta старого формата, удалённые файлы кэша).
// Доказательство аудита: test-delta-update-residual-228.js (13 FAIL -> 0).

test('ПДЕЛЬТА фаза1 formatBytes: известные значения, мусор не в UI', () => {
  assert.equal(Delta.formatBytes(0), '0 Б');
  assert.equal(Delta.formatBytes(512), '512 Б');
  assert.equal(Delta.formatBytes(2048), '2,0 КБ'); // фаза31: ZLV04 — КБ с десятыми, как старшие единицы
  assert.equal(Delta.formatBytes(5 * 1024 * 1024), '5,0 МБ');
  for (const bad of [-5, Infinity, -Infinity, NaN, 'x', null, undefined]) {
    assert.equal(Delta.formatBytes(bad), '—', String(bad)); // ПДБЛОК230: мусор — не «0 Б»
  }
});

test('ПДЕЛЬТА фаза1 splitRanges: дробный/отрицательный/NaN chunk не ломает диапазоны', () => {
  const ops = [{ kind: 'download', newStart: 0, newEnd: 10 }];
  for (const chunk of [2.5, 0.5, -5, 0, NaN, Infinity, 'x']) {
    const ranges = Delta.splitRanges(ops, chunk);
    assert.ok(ranges.length >= 1, String(chunk));
    assert.ok(ranges.every((r) => Number.isInteger(r.start) && Number.isInteger(r.end)));
    assert.equal(
      ranges.reduce((a, r) => a + (r.end - r.start), 0),
      10,
    );
    assert.equal(ranges[0].start, 0);
    assert.equal(ranges[ranges.length - 1].end, 10);
  }
  // ПДБЛОК230: дробный chunk невалиден целиком -> DEFAULT, один диапазон.
  assert.deepEqual(
    Delta.splitRanges(ops, 2.5).map((r) => r.end - r.start),
    [10],
  );
});

test('ПДЕЛЬТА фаза1 blockMapUrlFor: query/hash не утекают, битый URL — код', () => {
  assert.equal(
    Delta.blockMapUrlFor('https://example.com/Setup.exe?token=SECRET#frag'),
    'https://example.com/Setup.exe.blockmap',
  );
  assert.equal(
    Delta.blockMapUrlFor('https://example.com/Setup.exe'),
    'https://example.com/Setup.exe.blockmap',
  );
  assert.throws(
    () => Delta.blockMapUrlFor('not a url'),
    (e) => e.code === 'bad-url',
  );
});

test('ПДЕЛЬТА фаза1 parseLatestYml: кавычки sha512/version/size снимаются', () => {
  const yml = [
    "version: '2.2.8'",
    'files:',
    '  - url: "https://x/Setup.exe"',
    "    sha512: '" + 'b'.repeat(85) + "Q=='",
    "    size: '100'",
    '    blockMapSize: "50"',
    "path: 'Setup.exe'",
    "sha512: 'top=='",
    '',
  ].join('\n');
  const parsed = Delta.parseLatestYml(yml);
  assert.equal(parsed.version, '2.2.8');
  assert.equal(parsed.url, 'https://x/Setup.exe');
  assert.equal(parsed.sha512, 'b'.repeat(85) + 'Q==');
  assert.equal(parsed.size, 100);
  assert.equal(parsed.blockMapSize, 50);
  assert.equal(parsed.path, 'Setup.exe');
  const topOnly = Delta.parseLatestYml('version: 2.2.8\nsha512: "' + 'c'.repeat(85) + 'g=="\n');
  assert.equal(topOnly.sha512, 'c'.repeat(85) + 'g=='); // короткий 'top==' — не правдоподобный sha512 (CS12: строгие 88 симв.)
});

test('ПДЕЛЬТА фаза1 parseBlockMap: лимиты строки/блоков/checksum/суммы', () => {
  const bm = (checksums, sizes) => ({
    version: 2,
    files: [{ name: 'f', offset: 0, checksums, sizes }],
  });
  const bigString = JSON.stringify(bm(['x'.repeat(17 * 1024 * 1024)], [10]));
  assert.throws(
    () => Delta.parseBlockMap(bigString),
    (e) => e.code === 'blockmap-too-large',
  );
  const many = Delta.MAX_BLOCKMAP_BLOCKS + 1;
  assert.throws(
    () => Delta.parseBlockMap(bm(new Array(many).fill('a'), new Array(many).fill(1))),
    (e) => e.code === 'blockmap-too-large',
  );
  assert.throws(() => Delta.parseBlockMap(bm(['x'.repeat(300)], [10])), /checksum/);
  assert.throws(
    () => Delta.parseBlockMap(bm(['a', 'b'], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER])),
    /blockmap/,
  );
  assert.throws(() => Delta.parseBlockMap(bm(['a'], [1.5])), /blockmap/);
  assert.throws(() => Delta.parseBlockMap(bm(['a'], [-1])), /blockmap/);
  assert.equal(Delta.parseBlockMap(bm(['a'], [10])).totalSize, 10);
});

test('ПДЕЛЬТА фаза1 computePlan: дубль checksum+size, mergeGap мусор', () => {
  const bm = (checksums, sizes) => ({
    version: 2,
    files: [{ name: 'f', offset: 0, checksums, sizes }],
  });
  const plan = Delta.computePlan(
    Delta.parseBlockMap(bm(['a', 'a'], [5, 10])),
    Delta.parseBlockMap(bm(['a'], [10])),
  );
  assert.equal(plan.downloadBytes, 0);
  assert.equal(plan.ops[0].kind, 'copy');
  assert.equal(plan.ops[0].oldStart, 5);
  const planNaN = Delta.computePlan(
    Delta.parseBlockMap(bm(['a', 'b', 'c'], [100, 100, 100])),
    Delta.parseBlockMap(bm(['x', 'b', 'y'], [100, 100, 100])),
    { mergeGapBytes: NaN },
  );
  assert.equal(planNaN.downloadBytes + planNaN.copyBytes, 300);
});

test('ПДЕЛЬТА фаза1 isSafeVersion: строгая форма, хвостовые точки/дефисы нет', () => {
  // Фаза31: ZKZ03 — грамматика канала только alpha|beta|rc.<число>;
  // '2.2.8-rc-1' и '2.2.8-1' честно небезопасны (ниже в bad).
  for (const ok of ['2.2.8', '10.0.1', '2.2.8-beta.1', '2.2.8-rc.1', '2.2.8-alpha.0']) {
    assert.equal(Delta.isSafeVersion(ok), true, ok);
  }
  for (const bad of [
    '2.2.8-.',
    '2.2.8-',
    '2.2.8..1',
    '2.2',
    'v2.2.8',
    '2.2.8/../x',
    '',
    '2.2.8 ',
    ' 2.2.8',
    '2.2.8+build',
    '2.2.8-rc-1',
    '2.2.8-1',
    null,
    undefined,
    228,
    '1.2.3-' + 'a'.repeat(70),
  ]) {
    assert.equal(Delta.isSafeVersion(bad), false, String(bad));
  }
});

test('ПДЕЛЬТА фаза1 fetchRangeChecked: 206 только с корректным Content-Range', async () => {
  const good = async () => ({
    status: 206,
    buffer: Buffer.alloc(4),
    total: 100,
    contentRange: { start: 0, end: 3 },
  });
  assert.equal(
    (await Delta.fetchRangeChecked(good, 'https://x/f', 0, 3, { expectedTotal: 100 })).status,
    206,
  );
  const noRange = async () => ({
    status: 206,
    buffer: Buffer.alloc(4),
    total: 100,
    contentRange: null,
  });
  await assert.rejects(
    Delta.fetchRangeChecked(noRange, 'https://x/f', 0, 3, { expectedTotal: 100 }),
    (e) => e.code === 'range-content-range-missing',
  );
  const noTotal = async () => ({
    status: 206,
    buffer: Buffer.alloc(4),
    total: null,
    contentRange: { start: 0, end: 3 },
  });
  await assert.rejects(
    Delta.fetchRangeChecked(noTotal, 'https://x/f', 0, 3, { expectedTotal: 100 }),
    (e) => e.code === 'range-total-missing',
  );
  const wrongSlice = async () => ({
    status: 206,
    buffer: Buffer.alloc(4),
    total: 100,
    contentRange: { start: 4, end: 7 },
  });
  await assert.rejects(
    Delta.fetchRangeChecked(wrongSlice, 'https://x/f', 0, 3, { expectedTotal: 100 }),
    (e) => e.code === 'range-mismatch',
  );
  const wrongTotal = async () => ({
    status: 206,
    buffer: Buffer.alloc(4),
    total: 99,
    contentRange: { start: 0, end: 3 },
  });
  await assert.rejects(
    Delta.fetchRangeChecked(wrongTotal, 'https://x/f', 0, 3, { expectedTotal: 100 }),
    (e) => e.code === 'range-total-mismatch',
  );
  await assert.rejects(
    Delta.fetchRangeChecked(good, 'https://x/f', 3, 0, {}),
    (e) => e.code === 'bad-range',
  );
});

function rawServer(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        server,
        url: 'http://127.0.0.1:' + server.address().port + '/f',
        close: () => new Promise((r) => server.close(r)),
      }),
    );
  });
}

test('ПДЕЛЬТА фаза1 defaultFetchBuffer: slow-drip режется абсолютным дедлайном', async () => {
  const srv = await rawServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    let n = 0;
    const iv = setInterval(() => {
      res.write('x');
      if (++n >= 20) {
        clearInterval(iv);
        res.end();
      }
    }, 50);
    req.on('close', () => clearInterval(iv));
  });
  try {
    const t0 = Date.now();
    await assert.rejects(
      Delta.defaultFetchBuffer(srv.url, { allowHttp: true, timeoutMs: 150, maxBytes: 100 }),
      (e) => e.code === 'timeout',
    );
    assert.ok(Date.now() - t0 < 5000, 'elapsed ' + (Date.now() - t0));
  } finally {
    await srv.close();
  }
});

test('ПДЕЛЬТА фаза1 defaultFetchBuffer: битый Location/петля/чужая схема — ошибка, не crash', async () => {
  const badLoc = await rawServer((_req, res) => {
    res.writeHead(302, { Location: 'http://[::1' });
    res.end();
  });
  try {
    await assert.rejects(
      Delta.defaultFetchBuffer(badLoc.url, { allowHttp: true, timeoutMs: 1000 }),
      (e) => e.code === 'bad-redirect',
    );
  } finally {
    await badLoc.close();
  }
  const loop = await rawServer((_req, res) => {
    res.writeHead(302, { Location: '/f' });
    res.end();
  });
  try {
    await assert.rejects(
      Delta.defaultFetchBuffer(loop.url, { allowHttp: true, timeoutMs: 2000 }),
      (e) => e.code === 'too-many-redirects',
    );
  } finally {
    await loop.close();
  }
  const toFile = await rawServer((_req, res) => {
    res.writeHead(302, { Location: 'file:///etc/passwd' });
    res.end();
  });
  try {
    await assert.rejects(
      Delta.defaultFetchBuffer(toFile.url, { allowHttp: true, timeoutMs: 1000 }),
      (e) => e.code === 'bad-url',
    );
  } finally {
    await toFile.close();
  }
});

test('ПДЕЛЬТА фаза1 defaultFetchBuffer: лимит тела и мусор опций', async () => {
  const srv = await rawServer((_req, res) => {
    res.writeHead(200, { 'Content-Length': 1000 });
    res.end(Buffer.alloc(1000, 65));
  });
  try {
    await assert.rejects(
      Delta.defaultFetchBuffer(srv.url, { allowHttp: true, maxBytes: 10 }),
      (e) => e.code === 'response-too-large',
    );
    await assert.rejects(
      Delta.defaultFetchBuffer(srv.url, { allowHttp: true, maxBytes: -1 }),
      (e) => e.code === 'bad-option',
    );
    const ok = await Delta.defaultFetchBuffer(srv.url, {
      allowHttp: true,
      timeoutMs: NaN,
      maxBytes: 2000,
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.buffer.length, 1000);
  } finally {
    await srv.close();
  }
});

test('ПДЕЛЬТА фаза1 downloadDelta: dest==old (путь и hardlink) — отказ, кэш цел', async () => {
  const { oldI, newI } = fixture();
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const base = {
    oldInstallerPath: oldPath,
    oldBlockMap: oldI.blockMapBuffer,
    newBlockMap: newI.blockMapBuffer,
    newUrl: 'https://example.invalid/x.exe',
    expectedSize: newI.data.length,
    expectedSha512: newI.sha512,
    fetchRange: async () => {
      throw new Error('no net');
    },
  };
  await assert.rejects(
    Delta.downloadDelta({ ...base, destPath: oldPath }),
    (e) => e.code === 'dest-is-old-installer',
  );
  assert.ok(fs.readFileSync(oldPath).equals(oldI.data));
  const linkPath = path.join(dir, 'link.exe');
  try {
    fs.linkSync(oldPath, linkPath);
  } catch (_e) {
    // ФС без hardlink — путь уже проверен; ошибка видна диагностике.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  if (fs.existsSync(linkPath)) {
    await assert.rejects(
      Delta.downloadDelta({ ...base, destPath: linkPath }),
      (e) => e.code === 'dest-is-old-installer',
    );
    assert.ok(fs.readFileSync(oldPath).equals(oldI.data));
  }
  // dest — существующий каталог: ошибка, каталог не удалён (не наш файл).
  const destDir = path.join(dir, 'dest-dir');
  fs.mkdirSync(destDir);
  await assert.rejects(Delta.downloadDelta({ ...base, destPath: destDir }));
  assert.ok(fs.statSync(destDir).isDirectory());
  assert.ok(fs.readFileSync(oldPath).equals(oldI.data));
});

test('ПДЕЛЬТА фаза1 downloadDelta: мусор опций нормализуется, сборка цела', async () => {
  const blocks = [1, 2, 3, 4].map((seed) => makeBlock(seed, 1000));
  const changed = blocks.slice();
  changed[1] = makeBlock(777, 1000);
  const oldI = makeInstaller(blocks);
  const newI = makeInstaller(changed);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const result = await Delta.downloadDelta({
    oldInstallerPath: oldPath,
    oldBlockMap: oldI.blockMapBuffer,
    newBlockMap: newI.blockMapBuffer,
    newUrl: 'https://example.invalid/x.exe',
    destPath: path.join(dir, 'new.exe'),
    expectedSize: String(newI.data.length),
    expectedSha512: newI.sha512,
    chunkBytes: 2.5,
    concurrency: Infinity,
    retries: NaN,
    retryDelayMs: -5,
    mergeGapBytes: NaN,
    maxDownloadRatio: 0.9,
    fetchRange: async (_url, start, end) => ({
      status: 206,
      buffer: Buffer.from(newI.data.subarray(start, end + 1)),
      total: newI.data.length,
      contentRange: { start, end },
    }),
  });
  assert.ok(fs.readFileSync(result.destPath).equals(newI.data));
  // ПBN8: ratio вне 0..1 — не нормализация, а честный bad-option.
  await assert.rejects(
    Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/x.exe',
      destPath: path.join(dir, 'new2.exe'),
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      maxDownloadRatio: 7,
      fetchRange: async () => {
        throw new Error('no net');
      },
    }),
    (e) => e.code === 'bad-option',
  );
});

test('ПДЕЛЬТА фаза1 downloadDelta: висящий fetchRange режется общим дедлайном', async () => {
  const blocks = [1, 2, 3, 4].map((seed) => makeBlock(seed, 1000));
  const changed = blocks.slice();
  changed[0] = makeBlock(555, 1000);
  const oldI = makeInstaller(blocks);
  const newI = makeInstaller(changed);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'new.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const t0 = Date.now();
  await assert.rejects(
    Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/x.exe',
      destPath,
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      deadlineMs: 250,
      fetchRange: () => new Promise(() => {}),
    }),
    (e) => e.code === 'deadline',
  );
  assert.ok(Date.now() - t0 < 5000, 'elapsed ' + (Date.now() - t0));
  assert.equal(fs.existsSync(destPath), false);
  assert.ok(fs.readFileSync(oldPath).equals(oldI.data));
});

test('ПДЕЛЬТА фаза2 существующий профиль: meta size строкой лечится, мусор — null', async () => {
  const { oldI } = fixture();
  const dir = tmpDir();
  const cacheDir = path.join(dir, 'update-cache');
  const src = path.join(dir, 'setup.exe');
  fs.writeFileSync(src, oldI.data);
  Delta.storeCache({
    cacheDir,
    installerPath: src,
    blockMapBuffer: oldI.blockMapBuffer,
    version: '2.2.7',
    sha512: oldI.sha512,
    size: String(oldI.data.length),
    downloadUrl: 'https://example.com/Setup.exe',
  });
  assert.equal(Delta.readCache(cacheDir).meta.size, oldI.data.length);
  assert.equal(Delta.cacheFilesPresent(Delta.readCache(cacheDir)), true);
  // Meta, записанная старым кодом/руками: size строкой.
  const metaPath = path.join(cacheDir, 'delta-cache.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  meta.size = String(oldI.data.length);
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  assert.equal(Delta.readCache(cacheDir).meta.size, oldI.data.length);
  assert.equal((await Delta.validateCache(cacheDir)).ok, true);
  // Мусорный size — кэш инвалидируется, не вечный мёртвый.
  meta.size = 'abc';
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  assert.equal(Delta.readCache(cacheDir), null);
  meta.size = oldI.data.length;
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  // Удалённые файлы при живой meta: cacheFilesPresent честно false
  // (populate/adopt в main.js переписывают кэш, а не делают return).
  const cache = Delta.readCache(cacheDir);
  fs.unlinkSync(cache.blockMapPath);
  assert.equal(Delta.cacheFilesPresent(Delta.readCache(cacheDir)), false);
  fs.unlinkSync(cache.installerPath);
  assert.equal(Delta.cacheFilesPresent(Delta.readCache(cacheDir)), false);
  assert.equal(Delta.cacheFilesPresent(null), false);
  assert.throws(
    () =>
      Delta.storeCache({
        cacheDir,
        installerPath: src,
        version: '2.2.7',
        sha512: oldI.sha512,
        size: 'x',
      }),
    (e) => e.code === 'bad-cache',
  );
});

test('ПДЕЛЬТА фаза2 fetchBlockMap: expectedSize строкой ок, мусор — bad-option', async () => {
  const { newI } = fixture();
  const fetchBuffer = async () => ({ status: 200, buffer: newI.blockMapBuffer });
  const ok = await Delta.fetchBlockMap('https://x/f.blockmap', {
    fetchBuffer,
    expectedSize: String(newI.blockMapBuffer.length),
  });
  assert.equal(ok.blockMap.totalSize, newI.data.length);
  await assert.rejects(
    Delta.fetchBlockMap('https://x/f.blockmap', { fetchBuffer, expectedSize: 'x' }),
    (e) => e.code === 'bad-option',
  );
});

test('ПМУТ230 D1/D4/D5/D6: границы blockmap ровно на пороге', () => {
  const BlockMap = requireHere('../delta-blockmap.js');
  // D1: copy-просвет ровно mergeGap склеивается, на байт шире — нет.
  const mk = (checksums) =>
    Delta.parseBlockMap(
      JSON.stringify({
        version: 2,
        files: [{ name: 'f', offset: 0, checksums, sizes: [10, 10, 10] }],
      }),
    );
  const merged = Delta.computePlan(mk(['a', 'b', 'c']), mk(['x', 'b', 'y']), {
    mergeGapBytes: 10,
  });
  assert.equal(merged.downloadOps, 1);
  assert.equal(merged.downloadBytes, 30);
  const split = Delta.computePlan(mk(['a', 'b', 'c']), mk(['x', 'b', 'y']), {
    mergeGapBytes: 9,
  });
  assert.equal(split.downloadOps, 2);
  assert.equal(split.downloadBytes, 20);
  // D4: размер 0 — не валидный размер установщика.
  assert.equal(BlockMap.coerceSize(0), null);
  assert.equal(BlockMap.coerceSize(1), 1);
  // D5: ровно 1024 — уже килобайты.
  assert.equal(Delta.formatBytes(1023), '1023 Б');
  assert.equal(Delta.formatBytes(1024), '1,0 КБ'); // фаза31: ZLV04
  // D6: intOption округляет вниз.
  assert.equal(BlockMap.intOption(2.9, 4, 1, 16), 2);
});

test('ПМУТ230 D2: дельта ровно на maxDownloadRatio принимается', async () => {
  const dir = tmpDir();
  const run = async (changedSize, keepSize) => {
    const oldI = makeInstaller([makeBlock(1, changedSize), makeBlock(2, keepSize)]);
    const newI = makeInstaller([makeBlock(3, changedSize), makeBlock(2, keepSize)]);
    const oldPath = path.join(dir, 'old-' + changedSize + '.exe');
    fs.writeFileSync(oldPath, oldI.data);
    return Delta.downloadDelta({
      oldInstallerPath: oldPath,
      oldBlockMap: oldI.blockMapBuffer,
      newBlockMap: newI.blockMapBuffer,
      newUrl: 'https://example.invalid/x.exe',
      destPath: path.join(dir, 'new-' + changedSize + '.exe'),
      expectedSize: newI.data.length,
      expectedSha512: newI.sha512,
      maxDownloadRatio: 0.5,
      fetchRange: async (_url, start, end) => ({
        status: 206,
        buffer: Buffer.from(newI.data.subarray(start, end + 1)),
        total: newI.data.length,
        contentRange: { start, end },
      }),
    });
  };
  // downloadBytes 500 из 1000 при ratio 0.5 — ровно порог, не отказ.
  const okRun = await run(500, 500);
  assert.equal(okRun.downloadBytes, 500);
  // На байт больше порога — честный отказ delta-not-worth-it.
  await assert.rejects(run(501, 499), (e) => e.code === 'delta-not-worth-it');
});

// EG04/KR02/KR09-230 (группа C): dest-symlink, квадрат writeResumeState,
// тихая битая meta кэша.
test('EG04: destPath-symlink заменяется проверенным файлом, цель цела', async () => {
  const dir = tmpDir();
  const oldI = makeInstaller([makeBlock(1, 400), makeBlock(2, 400)]);
  const newI = makeInstaller([makeBlock(3, 400), makeBlock(2, 400)]);
  const oldPath = path.join(dir, 'old.exe');
  fs.writeFileSync(oldPath, oldI.data);
  const victim = path.join(dir, 'victim.txt');
  fs.writeFileSync(victim, 'VICTIM-ORIGINAL');
  const dest = path.join(dir, 'new.exe');
  fs.symlinkSync(victim, dest);
  const r = await Delta.downloadDelta({
    oldInstallerPath: oldPath,
    oldBlockMap: oldI.blockMapBuffer,
    newBlockMap: newI.blockMapBuffer,
    newUrl: 'https://example.invalid/x.exe',
    destPath: dest,
    expectedSize: newI.data.length,
    expectedSha512: newI.sha512,
    fetchRange: async (_url, start, end) => ({
      status: 206,
      buffer: Buffer.from(newI.data.subarray(start, end + 1)),
      total: newI.data.length,
      contentRange: { start, end },
    }),
  });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'VICTIM-ORIGINAL');
  assert.equal(fs.lstatSync(dest).isSymbolicLink(), false);
  assert.ok(fs.readFileSync(dest).equals(newI.data));
});

test('KR02: writeResumeState не перечитывает план на каждой записи', () => {
  const { writeResumeState } = requireHere('../delta-opts-core230.js');
  const dir = tmpDir();
  let reads = 0;
  const ranges = [];
  for (let i = 0; i < 1000; i++) {
    const o = {};
    Object.defineProperty(o, 'start', {
      get() {
        reads++;
        return i * 10;
      },
    });
    Object.defineProperty(o, 'end', {
      get() {
        reads++;
        return i * 10 + 10;
      },
    });
    ranges.push(o);
  }
  for (let k = 0; k < 10; k++) {
    assert.equal(
      writeResumeState(fs, path.join(dir, 's.part.json'), 'sha', 10000, ranges, new Set([0])),
      true,
    );
  }
  assert.ok(reads <= 2000, 'reads=' + reads);
});

test('KR09: битая meta кэша отмечается noteSwallowed, не тишина', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'delta-cache.json'), '{bad json');
  let notes = 0;
  globalThis.__blitzNoteSwallowed = () => {
    notes++;
  };
  try {
    assert.equal(Delta.readCache(dir), null);
    assert.ok(notes >= 1, 'notes=' + notes);
  } finally {
    delete globalThis.__blitzNoteSwallowed;
  }
});

test('LE05-230: destPath symlink на каталог — отказ prepare, на файл/битый — ок', () => {
  const { prepareDeltaPartPaths } = requireHere('../delta-update-core230.js');
  const dir = tmpDir();
  const old = path.join(dir, 'old.exe');
  fs.writeFileSync(old, 'OLD');
  const realDir = path.join(dir, 'realdir');
  fs.mkdirSync(realDir);
  const destDirLink = path.join(dir, 'setup-dir.exe');
  fs.symlinkSync(realDir, destDirLink);
  assert.throws(
    () => prepareDeltaPartPaths({ destPath: destDirLink, oldInstallerPath: old }),
    (e) => e && e.code === 'bad-option',
  );
  const victim = path.join(dir, 'victim.exe');
  fs.writeFileSync(victim, 'IMPORTANT');
  const destFileLink = path.join(dir, 'setup-file.exe');
  fs.symlinkSync(victim, destFileLink);
  const okFile = prepareDeltaPartPaths({ destPath: destFileLink, oldInstallerPath: old });
  assert.equal(okFile.partPath, destFileLink + '.part');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'IMPORTANT');
  const destBroken = path.join(dir, 'setup-broken.exe');
  fs.symlinkSync(path.join(dir, 'no-such-target.exe'), destBroken);
  const okBroken = prepareDeltaPartPaths({ destPath: destBroken, oldInstallerPath: old });
  assert.equal(okBroken.partPath, destBroken + '.part');
});

test('П23DL234: процент не залипает на 99 на границе копирования и скачивания', async () => {
  // QC 03:39: монотонный максимум общий на фазы давал 99 весь этап
  // скачивания. Сторож исполняет последовательность фаз настоящим
  // загрузчиком: полное копирование — 99, первые байты скачивания —
  // своя доля, середина — своя, 100 только после сборки.
  const oldBlocks = [];
  for (let i = 0; i < 20; i++) oldBlocks.push(makeBlock(31000 + i, 16384));
  const newBlocks = oldBlocks.slice();
  newBlocks[18] = makeBlock(777101, 16384);
  newBlocks[19] = makeBlock(777102, 16384);
  const oldI = makeInstaller(oldBlocks);
  const newI = makeInstaller(newBlocks);
  const dir = tmpDir();
  const oldPath = path.join(dir, 'old.exe');
  const destPath = path.join(dir, 'new.exe');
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
      chunkBytes: 4096,
      concurrency: 1,
      onProgress: (p) => progress.push(p),
    });
    assert.equal(r.ok, true);
    const copy = progress.filter((p) => p.phase === 'copy');
    const download = progress.filter((p) => p.phase === 'download');
    assert.ok(copy.length >= 1 && download.length >= 2, 'обе фазы названы поименно');
    assert.equal(copy[copy.length - 1].percent, 99, 'полное копирование — потолок 99');
    assert.equal(copy[copy.length - 1].copiedBytes, copy[copy.length - 1].copyTotal);
    const first = download[0];
    assert.ok(first.downloadedBytes > 0 && first.downloadedBytes < first.downloadTotal);
    assert.equal(
      first.percent,
      Math.max(1, Math.min(99, Math.floor((first.downloadedBytes / first.downloadTotal) * 100))),
      'первые байты скачивания дают свою долю, а не 99 копирования',
    );
    for (let i = 1; i < download.length; i++)
      assert.ok(download[i].percent >= download[i - 1].percent, 'монотонность внутри фазы');
    assert.equal(progress[progress.length - 1].percent, 100, '100 только после сборки');
  } finally {
    await srv.close();
  }
});
