// watch-tests.cjs — С5 (2.2.9): watch-тесты по изменённому модулю.
//   npm run test:watch -- <имя-модуля>   один тест-файл в watch-режиме
//   npm run test:watch                   все tools/*.test.cjs в watch-режиме
// Под капотом node --test --watch: перепрогон при сохранении модуля/теста,
// красный тест виден за секунды, а не после пуша и очереди CI.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP_ROOT = path.join(__dirname, '..');
const name = process.argv[2];

let testFiles;
if (name) {
  const rel = path.join('tools', name.replace(/\.test\.cjs$/, '') + '.test.cjs');
  if (!fs.existsSync(path.join(APP_ROOT, rel))) {
    console.error('[test:watch] нет файла ' + rel + ' — проверь имя модуля');
    console.error('[test:watch] создать пакет с тестом: npm run gen:package -- ' + name);
    process.exit(2);
  }
  testFiles = [rel];
} else {
  testFiles = fs
    .readdirSync(__dirname)
    .filter((file) => file.endsWith('.test.cjs'))
    .sort()
    .map((file) => path.join('tools', file));
}

console.log('[test:watch] node --test --watch ' + testFiles.join(' '));
const child = spawn(process.execPath, ['--test', '--watch', ...testFiles], {
  cwd: APP_ROOT,
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code === null ? 1 : code));
