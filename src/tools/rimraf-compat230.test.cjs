'use strict';
// ПTRUFFLE7-230: тест vendored rimraf-compat (замена rimraf@2/glob@7).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const rimraf = require('./vendor/rimraf-compat/index.js');

function makeTree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimraf-compat-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'f.txt'), 'x');
  return dir;
}

test('callback-форма temp: удаляет дерево, cb(null)', async () => {
  const dir = makeTree();
  await new Promise((resolve, reject) => {
    rimraf(dir, (e) => (e ? reject(e) : resolve()));
  });
  assert.equal(fs.existsSync(dir), false);
});

test('promise-форма и несуществующий путь (force)', async () => {
  const dir = makeTree();
  await rimraf(dir);
  assert.equal(fs.existsSync(dir), false);
  await rimraf(dir); // повторно — без ошибки, как rimraf@2
});

test('sync-форма', () => {
  const dir = makeTree();
  rimraf.sync(dir);
  assert.equal(fs.existsSync(dir), false);
});

test('glob-паттерн — громкая ошибка, ничего не удалено', async () => {
  const dir = makeTree();
  await assert.rejects(rimraf(path.join(dir, '*')), /glob-паттерны/);
  assert.throws(() => rimraf.sync(path.join(dir, '*.txt')), /glob-паттерны/);
  assert.equal(fs.existsSync(path.join(dir, 'sub', 'f.txt')), true);
  rimraf.sync(dir);
});
