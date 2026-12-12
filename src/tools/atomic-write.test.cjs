// atomic-write.test.cjs — пакет 5а (2.2.7): атомарная запись store.
// Главный тест: kill -9 процесса посреди записи большого файла —
// целевой файл всегда либо старая версия целиком, либо новая целиком,
// никогда обрезанная половина. Плюс EPERM-ретраи, честный fallback,
// чистка карантина corrupt-* и stale tmp.
// Проверяется ЖИВОЙ модуль ../atomic-write.js.
// Запуск: node --test tools/atomic-write.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const AtomicWrite = require('../atomic-write.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-atomic-test-'));
}

test('sync+async: содержимое целое, tmp не остаётся', async () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  const r1 = AtomicWrite.writeAtomicSync(fs, p, '{"v":1}');
  assert.equal(r1.atomic, true);
  assert.equal(fs.readFileSync(p, 'utf8'), '{"v":1}');
  const r2 = await AtomicWrite.writeAtomicAsync(fs.promises, p, '{"v":2}');
  assert.equal(r2.atomic, true);
  assert.equal(fs.readFileSync(p, 'utf8'), '{"v":2}');
  assert.deepEqual(fs.readdirSync(d), ['store.json'], 'временных файлов не осталось');
  fs.rmSync(d, { recursive: true, force: true });
});

test('EPERM на rename: ретраи, затем успех атомарно', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, 'old');
  let renameCalls = 0;
  const flakyFs = Object.assign({}, fs, {
    renameSync: (a, b) => {
      renameCalls += 1;
      if (renameCalls <= 2) {
        const e = new Error('EPERM: operation not permitted');
        e.code = 'EPERM';
        throw e;
      }
      return fs.renameSync(a, b);
    },
  });
  const r = AtomicWrite.writeAtomicSync(flakyFs, p, 'new', { retryDelayMs: 1 });
  assert.equal(r.atomic, true);
  assert.equal(r.attempts, 3);
  assert.equal(fs.readFileSync(p, 'utf8'), 'new');
  fs.rmSync(d, { recursive: true, force: true });
});

test('EPERM навсегда: честный fallback на прямую запись + уведомление', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, 'old');
  const busyFs = Object.assign({}, fs, {
    renameSync: () => {
      const e = new Error('EBUSY: resource busy');
      e.code = 'EBUSY';
      throw e;
    },
  });
  let fallbackErr = null;
  const r = AtomicWrite.writeAtomicSync(busyFs, p, 'new', {
    retryDelayMs: 1,
    onFallback: (e) => {
      fallbackErr = e;
    },
  });
  assert.equal(r.atomic, false, 'fallback честно помечен неатомарным');
  assert.equal(fallbackErr && fallbackErr.code, 'EBUSY', 'вызывающий уведомлён, не молча');
  assert.equal(fs.readFileSync(p, 'utf8'), 'new', 'данные всё равно записаны');
  assert.deepEqual(fs.readdirSync(d), ['store.json'], 'tmp убран и при fallback');
  fs.rmSync(d, { recursive: true, force: true });
});

test('kill -9 посреди записи: store всегда целый (старый или новый)', async () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  // Две полные версии с контрольной суммой внутри: обрезанный файл
  // не пройдёт ни JSON.parse, ни проверку длины/метки.
  const mk = (tag) => JSON.stringify({ tag, payload: tag.repeat(2 * 1024 * 1024) });
  const versions = [mk('A'), mk('B')];
  fs.writeFileSync(p, versions[0]);
  const childSrc =
    "const fs=require('node:fs');" +
    'const AW=require(' +
    JSON.stringify(path.join(__dirname, '..', 'atomic-write.js')) +
    ');' +
    'const p=' +
    JSON.stringify(p) +
    ';' +
    'const mk=(t)=>JSON.stringify({tag:t,payload:t.repeat(2*1024*1024)});' +
    'let i=0; for(;;){ AW.writeAtomicSync(fs,p,mk(i%2?"B":"A")); i++; }';
  for (let round = 0; round < 6; round++) {
    const child = spawn(process.execPath, ['-e', childSrc], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 60 + round * 47)); // разные фазы записи
    child.kill('SIGKILL');
    await new Promise((r) => child.on('exit', r));
    const content = fs.readFileSync(p, 'utf8');
    const parsed = JSON.parse(content); // обрезанный JSON бросил бы здесь
    assert.ok(
      content === versions[0] || content === versions[1],
      'раунд ' + round + ': файл — целая версия ' + parsed.tag + ', длина ' + content.length,
    );
  }
  // После kill мог остаться tmp — стартовая чистка его убирает.
  const removed = AtomicWrite.pruneStaleTmpSync(fs, p);
  assert.ok(removed >= 0);
  assert.deepEqual(fs.readdirSync(d), ['store.json'], 'после чистки только store.json');
  fs.rmSync(d, { recursive: true, force: true });
});

test('kill -9 посреди async-записи: файл целый', async () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  const mk = (tag) => JSON.stringify({ tag, payload: tag.repeat(2 * 1024 * 1024) });
  const versions = [mk('A'), mk('B')];
  fs.writeFileSync(p, versions[0]);
  const childSrc =
    "const fs=require('node:fs');" +
    'const AW=require(' +
    JSON.stringify(path.join(__dirname, '..', 'atomic-write.js')) +
    ');' +
    'const p=' +
    JSON.stringify(p) +
    ';' +
    'const mk=(t)=>JSON.stringify({tag:t,payload:t.repeat(2*1024*1024)});' +
    '(async()=>{let i=0; for(;;){ await AW.writeAtomicAsync(fs.promises,p,mk(i%2?"B":"A")); i++; }})();';
  for (let round = 0; round < 4; round++) {
    const child = spawn(process.execPath, ['-e', childSrc], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 80 + round * 53));
    child.kill('SIGKILL');
    await new Promise((r) => child.on('exit', r));
    const content = fs.readFileSync(p, 'utf8');
    JSON.parse(content);
    assert.ok(
      content === versions[0] || content === versions[1],
      'async раунд ' + round + ': целая версия',
    );
  }
  AtomicWrite.pruneStaleTmpSync(fs, p);
  fs.rmSync(d, { recursive: true, force: true });
});

test('карантин corrupt-*: последние 3, старше 30 дней удаляются', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, '{}');
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  // 5 свежих (1..5 дней) + 1 древний (40 дней, но самый новый по mtime не он).
  for (let i = 1; i <= 5; i++) {
    const f = p + '.corrupt-2026-12-' + String(i).padStart(2, '0');
    fs.writeFileSync(f, 'x'.repeat(100));
    const t = new Date(now - i * day);
    fs.utimesSync(f, t, t);
  }
  const ancient = p + '.corrupt-2026-10-01';
  fs.writeFileSync(ancient, 'x');
  const t40 = new Date(now - 40 * day);
  fs.utimesSync(ancient, t40, t40);
  const removed = AtomicWrite.pruneQuarantineSync(fs, p, { now });
  assert.equal(removed, 3, 'удалены 2 лишних свежих + 1 древний');
  const left = fs.readdirSync(d).filter((f) => f.includes('.corrupt-'));
  assert.equal(left.length, 3, 'осталось 3 карантинных файла');
  assert.ok(fs.existsSync(p), 'сам store не тронут');
  fs.rmSync(d, { recursive: true, force: true });
});

test('stale tmp чистятся, чужие файлы не трогаются', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, '{}');
  fs.writeFileSync(p + '.bak', '{}');
  fs.writeFileSync(p + '.tmp-123-1', 'partial');
  fs.writeFileSync(p + '.bak.tmp-123-2', 'partial');
  fs.writeFileSync(path.join(d, 'other.txt'), 'keep');
  const removed = AtomicWrite.pruneStaleTmpSync(fs, p);
  assert.equal(removed, 2);
  assert.deepEqual(fs.readdirSync(d).sort(), ['other.txt', 'store.json', 'store.json.bak']);
  fs.rmSync(d, { recursive: true, force: true });
});
