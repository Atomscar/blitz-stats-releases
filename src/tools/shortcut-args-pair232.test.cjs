'use strict';
/* Пара аргументов ярлыка (остаток P3 контроля качества 22 Dec 2026
 * 22:21 CET, класс после ремонта находки 08:00 CET): комментарий у
 * ReadShortcutArgs обещал выражения без якоря конца строки и
 * сохранение пары --hidden + --portable-exe= целиком в любом
 * порядке, но оба выражения якорь $$ сохранили (в скрипте чтения
 * один $): в паре выживал только последний аргумент, --hidden перед
 * чужим флагом терялся вовсе. Ремонт: якоря конца строки в обоих
 * выражениях нет, границы токенов (?<!\S) и (?!\S) сохранены,
 * чужие флаги по-прежнему отбрасываются. Детектор достаёт сами
 * выражения из installer.nsi обоих деревьев и прогоняет логику
 * белого списка на них; seeded-якорь в любом выражении краснеет
 * поименно. Живой Windows с ярлыком с обоими аргументами —
 * критерий buyer-audit следующей версии. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

// Выражение из строки FileWrite: одинарные кавычки PowerShell и
// склейки [char]34 собираются обратно, $$ NSIS — один $ скрипта.
function extractRegex(text, marker, label) {
  const line = text.split(/\r?\n/).find((l) => l.includes('FileWrite') && l.includes(marker));
  assert.ok(line, label + ': строка выражения ' + marker + ' не найдена');
  const parts = [];
  const token = /'([^']*)'|\[char\]34/g;
  let m = token.exec(line);
  while (m !== null) {
    parts.push(m[1] === undefined ? '"' : m[1]);
    m = token.exec(line);
  }
  // У --hidden после выражения в той же строке ещё '--hidden'
  // присваивания: выражение — только первый сегмент в кавычках.
  const joined = marker.startsWith('--hidden') ? parts[0] : parts.join('');
  const source = joined.replace(/\$\$/g, '$');
  assert.ok(
    source.includes(marker.replace('(?<!\\S)', '')),
    label + ': выражение ' + marker + ' не собралось',
  );
  return source;
}

function keepArgs(hiddenSource, portableSource, args) {
  const keep = [];
  if (new RegExp(hiddenSource).test(args)) keep.push('--hidden');
  const m = new RegExp(portableSource).exec(args);
  if (m) {
    const p = m[1] || m[2];
    if (
      /^[A-Za-z]:\\[^<>|*?"]+\.exe$/.test(p) &&
      !/%[^%\\/]+%/.test(p) &&
      !/%[A-Za-z_][A-Za-z0-9_]*(?=[\\/]|$)/.test(p)
    )
      keep.push('--portable-exe="' + p + '"'); // П23PCT232 одинокий % разрешён
  }
  return keep;
}

const QUOTED = '--portable-exe="E:\\My Games\\Blitz Portable.exe"';
const QUOTED_KEEP = '--portable-exe="E:\\My Games\\Blitz Portable.exe"';
const CASES = [
  ['--hidden', ['--hidden'], 'одиночный флаг'],
  [QUOTED, [QUOTED_KEEP], 'одиночный путь с пробелами в кавычках'],
  ['--hidden ' + QUOTED, ['--hidden', QUOTED_KEEP], 'пара: флаг, затем путь'],
  [QUOTED + ' --hidden', ['--hidden', QUOTED_KEEP], 'пара: путь, затем флаг'],
  ['--hidden --inspect=9229', ['--hidden'], 'флаг перед чужим флагом отладки'],
  ['--inspect=9229 --hidden', ['--hidden'], 'флаг после чужого флага отладки'],
  [
    '--portable-exe=E:\\Portable.exe --hidden',
    ['--hidden', '--portable-exe="E:\\Portable.exe"'],
    'пара без кавычек: путь, затем флаг',
  ],
  ['--remote-debugging-port=9229', [], 'только чужой флаг'],
  ['--hiddenx', [], 'флаг без границы токена справа'],
  ['x--hidden', [], 'флаг без границы токена слева'],
  ['--hidden --portable-exe="relative.exe"', ['--hidden'], 'невалидный относительный путь'],
  [
    '--hidden --portable-exe="E:\\100% Blitz\\Blitz Portable.exe"',
    ['--hidden', '--portable-exe="E:\\100% Blitz\\Blitz Portable.exe"'],
    'одинокий процент в папке (П23PCT232)',
  ],
  [
    '--hidden --portable-exe="E:\\%TEMP%\\Blitz Portable.exe"',
    ['--hidden'],
    'подстановка переменной среды (П23PCT232)',
  ],
  ['--hidden --portable-exe="E:\\a.exe"junk', ['--hidden'], 'мусор вплотную после кавычек пути'],
];

function checkInstaller(text, label) {
  const hidden = extractRegex(text, '--hidden(?!\\S)', label);
  const portable = extractRegex(text, '--portable-exe=', label);
  assert.ok(!hidden.endsWith('$'), label + ': выражение --hidden сохранило якорь конца строки');
  assert.ok(
    !portable.endsWith('$'),
    label + ': выражение --portable-exe= сохранило якорь конца строки',
  );
  assert.ok(
    hidden.includes('(?<!\\S)') && hidden.includes('(?!\\S)'),
    label + ': границы токена --hidden потеряны',
  );
  assert.ok(
    portable.includes('(?<!\\S)') && portable.includes('(?!\\S)'),
    label + ': границы токена --portable-exe= потеряны',
  );
  for (const [args, expected, name] of CASES) {
    assert.deepEqual(keepArgs(hidden, portable, args), expected, label + ': ' + name);
  }
}

test('ярлык: пара аргументов целиком в любом порядке, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});

test('seeded: якорь конца строки в любом выражении краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seededHidden = text.replace("'(?<!\\S)--hidden(?!\\S)'", "'(?<!\\S)--hidden(?!\\S)$$'");
  assert.ok(seededHidden !== text, 'seeded: мутация выражения --hidden не применилась');
  assert.throws(
    () => checkInstaller(seededHidden, 'seeded'),
    /выражение --hidden сохранило якорь конца строки/,
    'seeded якорь в выражении --hidden не покраснел поименно',
  );
  const seededPortable = text.replace("(\\S+))(?!\\S)'", "(\\S+))$$'");
  assert.ok(seededPortable !== text, 'seeded: мутация выражения --portable-exe= не применилась');
  assert.throws(
    () => checkInstaller(seededPortable, 'seeded'),
    /выражение --portable-exe= сохранило якорь конца строки/,
    'seeded якорь в выражении --portable-exe= не покраснел поименно',
  );
});
