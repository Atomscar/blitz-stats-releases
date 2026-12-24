'use strict';
// spawn-checked230.cjs — пакет AF: единый проверяемый запуск Node
// из тестов/гейтов вместо разбросанных spawnSync/execFileSync с
// переменной командой (semgrep blitz-no-shell-open-unchecked).
// Команда фиксирована — process.execPath, shell запрещён явно,
// аргументы — только массив строк; опции вызывающего не могут
// включить shell или подменить команду. Поведение как у
// spawnSync/execFileSync(process.execPath, args, opts).
const cp = require('node:child_process');

function checkedArgs(args, opts) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string'))
    throw new TypeError('spawn-checked230: args — массив строк');
  if (opts != null && (typeof opts !== 'object' || Array.isArray(opts)))
    throw new TypeError('spawn-checked230: opts — объект');
  if (opts?.shell) throw new TypeError('spawn-checked230: shell запрещён');
  return { ...opts, shell: false, windowsHide: true };
}

function spawnNodeSync(args, opts) {
  return cp.spawnSync(process.execPath, args, checkedArgs(args, opts));
}

function execNodeSync(args, opts) {
  return cp.execFileSync(process.execPath, args, checkedArgs(args, opts));
}

module.exports = { spawnNodeSync, execNodeSync };
