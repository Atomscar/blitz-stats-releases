'use strict';
// Пакет AF: проверяемый запуск Node — команда фиксирована,
// shell запрещён, аргументы только строками.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnNodeSync, execNodeSync } = require('./spawn-checked230.cjs');

test('spawnNodeSync: запускает Node, статус и stdout как у spawnSync', () => {
  const r = spawnNodeSync(['-e', 'console.log(40 + 2)'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '42');
  const bad = spawnNodeSync(['-e', 'process.exit(3)'], { encoding: 'utf8' });
  assert.equal(bad.status, 3);
});

test('execNodeSync: stdout строкой, ненулевой статус бросает', () => {
  assert.equal(execNodeSync(['-e', 'console.log("ok")'], { encoding: 'utf8' }).trim(), 'ok');
  assert.throws(() => execNodeSync(['-e', 'process.exit(2)'], { encoding: 'utf8' }));
});

test('проверки: shell, не-строки и не-массив аргументов отклоняются', () => {
  assert.throws(() => spawnNodeSync(['-e', '1'], { shell: true }), /shell запрещён/);
  assert.throws(() => spawnNodeSync(['-e', 42]), /массив строк/);
  assert.throws(() => spawnNodeSync('-e 1'), /массив строк/);
  assert.throws(() => execNodeSync(['-e', '1'], { shell: '/bin/sh' }), /shell запрещён/);
});
