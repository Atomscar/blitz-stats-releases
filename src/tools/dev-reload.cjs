// Dev-reload (п.66): свой watcher вместо electron-reloader (лицензия
// пакета не подтверждена — не ставим). Перезапускает Electron при
// правке main/preload/модулей; renderer перезагружается окном вручную.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const electron = path.join(
  root,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron',
);
let child = null;
let timer = null;
function start() {
  child = spawn(electron, [root], {
    stdio: 'inherit',
    env: Object.assign({}, process.env, { BLITZ_DEV: '1' }),
  });
  child.on('exit', () => {
    child = null;
  });
}
function restart(file) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log('[dev-reload] изменён ' + file + ' — перезапуск');
    if (child) child.kill();
    setTimeout(start, 300);
  }, 250);
}
start();
for (const dir of [root, path.join(root, 'renderer')]) {
  fs.watch(dir, (_event, file) => {
    if (file && /\.(js|html|css)$/.test(file)) restart(file);
  });
}
console.log('[dev-reload] слежу за ' + root);
