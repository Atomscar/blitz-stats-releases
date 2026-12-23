'use strict';
/* QC 23 Dec 2026 12:04 CET: верификатор канала вышел с нулём, не
 * проверив Portable и Repair: запись скачанного файла ждала drain
 * без отклонения по ошибке/закрытию потока, ошибка глушилась пустым
 * обработчиком, event loop опустел — ложно-зелёный гейт канала.
 * Класс: ожидание потока обязано отклоняться поименно по error и
 * close, а не зависать до тихого выхода процесса с нулём. Тесты
 * исполняемые: поток реально уничтожается во время ожидания. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');

// fileSink не экспортируется (скрипт канала запускается целиком),
// поэтому берётся дословно из исходника верификатора и исполняется.
function loadFileSink() {
  const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  const start = src.indexOf('function fileSink');
  const end = src.indexOf('function memorySink');
  assert.ok(start >= 0 && end > start, 'fileSink не найден в verify-release-channel.js');
  return new Function('fs', src.slice(start, end) + '\nreturn fileSink;')(fs);
}

function withTimeout(promise, label) {
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(label + ': ожидание потока зависло (ложно-зелёный выход)')),
      3000,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

test('fileSink: уничтожение потока во время drain отклоняет write поименно', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sink = loadFileSink()(path.join(dir, 'download.bin'), null);
  const pending = sink.write(Buffer.alloc(8 * 1024 * 1024, 1));
  setImmediate(() => sink.abort());
  await assert.rejects(
    withTimeout(pending, 'fileSink.write'),
    /закрыт|прерван|drain|ERR_STREAM_DESTROYED|destroyed/,
  );
});

test('fileSink: ошибка записи отклоняет write/finish, а не глушится', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sink = loadFileSink()(path.join(dir, 'нет-каталога', 'download.bin'), null);
  await assert.rejects(
    withTimeout(sink.write(Buffer.alloc(8 * 1024 * 1024, 1)), 'fileSink.write'),
    /ENOENT/,
  );
});

test('fileSink: finish после abort отклоняется, а не зависает', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sink = loadFileSink()(path.join(dir, 'download.bin'), null);
  await sink.write(Buffer.from('seed'));
  sink.abort();
  await assert.rejects(withTimeout(sink.finish(), 'fileSink.finish'), /закрыт|прерван|drain/);
});

test('fileSink: обычная запись и finish по-прежнему зелёные', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'download.bin');
  const sink = loadFileSink()(file, null);
  await sink.write(Buffer.alloc(1024 * 1024, 7));
  await sink.finish();
  assert.equal(fs.statSync(file).size, 1024 * 1024);
});

test('writeRepairZip: ошибка сжатия во время drain отклоняет сборку поименно', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // zlib заморожен для прямой подмены, поэтому дочерний процесс
  // подменяет модуль при загрузке integrity-core4: deflate пишет
  // false (главный цикл ждёт drain) и умирает с ошибкой.
  const script = [
    "const Module = require('node:module');",
    'const origLoad = Module._load;',
    'Module._load = function (req, ...rest) {',
    '  const m = origLoad.call(this, req, ...rest);',
    "  if (req !== 'node:zlib' && req !== 'zlib') return m;",
    '  return {',
    '    ...m,',
    '    createDeflateRaw: (opts) => {',
    '      const deflate = m.createDeflateRaw(opts);',
    '      const write = deflate.write.bind(deflate);',
    '      deflate.write = (chunk) => {',
    '        write(chunk);',
    "        setImmediate(() => deflate.destroy(new Error('seeded deflate error')));",
    '        return false;',
    '      };',
    '      return deflate;',
    '    },',
    '  };',
    '};',
    'const core4 = require(process.argv[1]);',
    'const data = Buffer.alloc(4096, 3);',
    'core4',
    "  .writeRepairZip(process.argv[2], [{ path: 'a.txt', size: data.length, data }])",
    "  .then(() => console.log('НЕ ОТКЛОНЕНО: сборка зелёная при ошибке сжатия'))",
    "  .catch((e) => console.log('ОТКЛОНЕНО: ' + e.message));",
  ].join('\n');
  const run = spawnSync(
    process.execPath,
    ['-e', script, path.join(__dirname, '..', 'integrity-core4.js'), path.join(dir, 'repair.zip')],
    { encoding: 'utf8', timeout: 10000 },
  );
  assert.match(
    run.stdout || '',
    /ОТКЛОНЕНО: seeded deflate error/,
    'writeRepairZip не отклонился поименно (stdout=' +
      JSON.stringify(run.stdout) +
      ', stderr=' +
      JSON.stringify(run.stderr) +
      ', error=' +
      String(run.error || '') +
      ')',
  );
});

test('writeRepairZip: обычная сборка по-прежнему зелёная', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const core4 = require('../integrity-core4.js');
  const data = Buffer.from('repair-seed'.repeat(100));
  const out = path.join(dir, 'repair.zip');
  const result = await core4.writeRepairZip(out, [{ path: 'a.txt', size: data.length, data }]);
  assert.equal(result.entries, 1);
  assert.ok(fs.statSync(out).size > 0);
});

// Скачивание инструментов релиза (gate-tools/NSIS): обрыв ответа
// посреди pipe обязан отклонять download, а не оставлять ожидание
// finish до тихого выхода с нулём.
for (const tool of ['install-gate-tools.cjs', 'install-nsis.cjs']) {
  test(tool + ': обрыв ответа отклоняет download поименно', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-wait-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const mod = require('./' + tool);
    assert.equal(typeof mod.download, 'function', tool + ': download не экспортируется');
    const originalGet = https.get;
    https.get = (_url, _opts, cb) => {
      const req = new EventEmitter();
      const res = new Readable({ read() {} });
      res.statusCode = 200;
      res.headers = {};
      process.nextTick(() => {
        cb(res);
        res.push(Buffer.alloc(64 * 1024, 1));
        setImmediate(() => res.destroy(new Error('seeded response abort')));
      });
      return req;
    };
    t.after(() => {
      https.get = originalGet;
    });
    await assert.rejects(
      withTimeout(
        mod.download('https://example.invalid/archive.zip', path.join(dir, 'a.zip')),
        tool,
      ),
      /seeded response abort/,
    );
  });
}
