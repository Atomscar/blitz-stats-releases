'use strict';
/* QC 23 Dec 2026 07:41 CET (P3): снятие кавычек строки удаления
 * срезало последний символ строки, а не закрывающую кавычку —
 * аргумент-путь после кавычек ломал вывод прежней папки во всех
 * пяти копиях, страж тихого переезда прежнюю копию не видел.
 * Ремонт: одна функция режет по закрывающей кавычке. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const installer = read(path.join(ROOT, 'installer.nsi'));

// Симуляция канона: в кавычках — до закрывающей кавычки, аргументы
// после неё отбрасываются; без кавычек — как есть; незакрытая
// кавычка — вся строка без первой кавычки (прежнее поведение).
function unquote(s) {
  if (!s.startsWith('"')) return s;
  const end = s.indexOf('"', 1);
  return end < 0 ? s.slice(1) : s.slice(1, end);
}
function parent(p) {
  const i = p.lastIndexOf('\\');
  return i < 0 ? p : p.slice(0, i);
}

function assertRepair(src, label) {
  // Пять прежних копий «срезать последний символ» убраны поименно.
  assert.ok(
    !/StrCpy \$0 \$0 "" 1\s*\n\s*StrLen \$1 \$0\s*\n\s*IntOp \$1 \$1 - 1/.test(src),
    `${label}: осталась копия срезания последнего символа`,
  );
  // Одна функция канона: ищет закрывающую кавычку поименно.
  const fn = src.match(/Function UnquoteUninstallString232[\s\S]*?\nFunctionEnd/);
  assert.ok(fn, `${label}: нет функции UnquoteUninstallString232`);
  assert.match(fn[0], /StrCpy \$3 \$0 1 \$2/, `${label}: нет посимвольного поиска кавычки`);
  assert.match(fn[0], /StrCpy \$0 \$0 \$2/, `${label}: нет обрезки по закрывающей кавычке`);
  // Все шесть текстовых мест вызывают функцию: четыре кандидата
  // .onInit, снимок прежней регистрации и макрос чистки призраков
  // П23GH234 (разворачивается в четырёх местах чистки).
  assert.equal(
    (src.match(/Call UnquoteUninstallString232/g) || []).length,
    6,
    `${label}: вызовов канона не шесть`,
  );
}

test('QC 07:41: кавычки строки удаления режутся по закрывающей', () => {
  assertRepair(installer, 'настольное дерево');
  const mirror = test.mirrorRoot(ROOT);
  if (mirror) assertRepair(read(path.join(mirror, 'installer.nsi')), 'зеркало');
});

test('QC 07:41: известные значения вывода прежней папки', () => {
  const cases = [
    ['"E:\\Program Files\\Blitz Stats\\Uninstall.exe"', 'E:\\Program Files\\Blitz Stats'],
    [
      '"E:\\Program Files\\Blitz Stats\\Uninstall.exe" /S /D=E:\\Backup\\Blitz Stats',
      'E:\\Program Files\\Blitz Stats',
    ],
    ['"E:\\Blitz Stats\\Uninstall.exe" "E:\\Other\\Arg"', 'E:\\Blitz Stats'],
    ['E:\\Blitz Stats\\Uninstall.exe', 'E:\\Blitz Stats'],
    ['"E:\\Blitz Stats\\Uninstall.exe', 'E:\\Blitz Stats'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(parent(unquote(input)), expected, `вход: ${input}`);
  }
  // Seeded: прежняя логика на аргументе с обратным слешем даёт мусор.
  const old = (s) => s.slice(1, -1);
  assert.notEqual(
    parent(old('"E:\\Program Files\\Blitz Stats\\Uninstall.exe" /D=E:\\Backup\\Blitz Stats')),
    'E:\\Program Files\\Blitz Stats',
  );
});
