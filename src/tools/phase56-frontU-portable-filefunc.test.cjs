'use strict';
/* Фаза 56 фронт U: release-build #13 собрал установщик, но portable упал:
 * Invalid command "${GetDiskFreeSpace}" (portable.nsi:384). Такого макроса
 * в FileFunc.nsh нет вообще — include был на месте, свободное место даёт
 * DriveSpace /D=F /S=K. Разбор предупреждений 6000 установщика вскрыл
 * класс шире: апострофы PowerShell внутри одинарной NSIS-строки nsExec
 * без $\' резали аргумент на токены (команда обрывалась на первом
 * апострофе, остальные токены загрязняли стек), а $false/$true без $$
 * давали warning 6000. Этот тест — seeded-структура класса: каждый
 * библиотечный макрос обязан иметь свой !include до использования,
 * каждая строка nsExec — ровно один аргумент, seeded-подмены ловятся. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const FILES = ['installer.nsi', 'portable.nsi'];
const V = (n) => '$' + '{' + n + '}'; // NSIS-подстановка, не JS-шаблон

const LIBRARY_MACROS = {
  // FileFunc.nsh
  Locate: 'FileFunc.nsh',
  GetSize: 'FileFunc.nsh',
  DriveSpace: 'FileFunc.nsh',
  GetDrives: 'FileFunc.nsh',
  GetTime: 'FileFunc.nsh',
  GetFileAttributes: 'FileFunc.nsh',
  GetFileVersion: 'FileFunc.nsh',
  GetExeName: 'FileFunc.nsh',
  GetExePath: 'FileFunc.nsh',
  GetParameters: 'FileFunc.nsh',
  GetOptions: 'FileFunc.nsh',
  GetOptionsS: 'FileFunc.nsh',
  GetRoot: 'FileFunc.nsh',
  GetParent: 'FileFunc.nsh',
  GetFileName: 'FileFunc.nsh',
  GetBaseName: 'FileFunc.nsh',
  GetFileExt: 'FileFunc.nsh',
  BannerTrimPath: 'FileFunc.nsh',
  DirState: 'FileFunc.nsh',
  RefreshShellIcons: 'FileFunc.nsh',
  // WordFunc.nsh
  WordFind: 'WordFunc.nsh',
  WordFindS: 'WordFunc.nsh',
  WordFind2X: 'WordFunc.nsh',
  WordFind2XS: 'WordFunc.nsh',
  WordFind3X: 'WordFunc.nsh',
  WordFind3XS: 'WordFunc.nsh',
  WordReplace: 'WordFunc.nsh',
  WordReplaceS: 'WordFunc.nsh',
  WordAdd: 'WordFunc.nsh',
  WordAddS: 'WordFunc.nsh',
  WordInsert: 'WordFunc.nsh',
  WordInsertS: 'WordFunc.nsh',
  StrFilter: 'WordFunc.nsh',
  StrFilterS: 'WordFunc.nsh',
  VersionCompare: 'WordFunc.nsh',
  VersionConvert: 'WordFunc.nsh',
  // LogicLib.nsh
  If: 'LogicLib.nsh',
  Else: 'LogicLib.nsh',
  ElseIf: 'LogicLib.nsh',
  EndIf: 'LogicLib.nsh',
  AndIf: 'LogicLib.nsh',
  OrIf: 'LogicLib.nsh',
  IfNot: 'LogicLib.nsh',
  ElseIfNot: 'LogicLib.nsh',
  Do: 'LogicLib.nsh',
  Loop: 'LogicLib.nsh',
  ExitDo: 'LogicLib.nsh',
  Errors: 'LogicLib.nsh',
  FileExists: 'LogicLib.nsh',
  // x64.nsh
  RunningX64: 'x64.nsh',
};

function includeFor(name) {
  if (LIBRARY_MACROS[name]) return LIBRARY_MACROS[name];
  if (name.startsWith('NSD_')) return 'nsDialogs.nsh';
  if (name.startsWith('LANG_') || name.startsWith('MUI_')) return 'MUI2.nsh';
  return null;
}

/* Обычные (не $\') одинарные кавычки строки с учётом NSIS-эскейпов:
 * $$ — литерал $, $\' — литерал '; последовательность $$\' — это $$
 * плюс обычная кавычка, рвущая NSIS-строку, а не эскейп кавычки. */
function plainSingleQuotes(line) {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '$' && line[i + 1] === '$') {
      i++;
    } else if (line[i] === '$' && line[i + 1] === '\\' && '\'"`nrt'.includes(line[i + 2] || '')) {
      i += 2;
    } else if (line[i] === "'") {
      count++;
    }
  }
  return count;
}

function checkNsi(name, text) {
  assert.ok(
    !text.includes(V('GetDiskFreeSpace')),
    `${name}: несуществующий макрос GetDiskFreeSpace вернулся`,
  );
  assert.ok(!text.includes('RegOwnsZBB'), `${name}: неиспользуемая Var RegOwnsZBB вернулась`);
  assert.ok(
    !/(?<!\$)\$(false|true|null|env)\b/.test(text),
    `${name}: PowerShell-переменная с одиночным $ (warning 6000)`,
  );
  const includes = new Map();
  for (const m of text.matchAll(/!include\s+"([^"]+)"/g)) {
    if (!includes.has(m[1])) includes.set(m[1], m.index);
  }
  for (const m of text.matchAll(/\$\{([A-Za-z][A-Za-z0-9_.]*)\}/g)) {
    const inc = includeFor(m[1]);
    if (!inc) continue;
    assert.ok(includes.has(inc), `${name}: ${V(m[1])} без !include "${inc}"`);
    assert.ok(
      includes.get(inc) < m.index,
      `${name}: !include "${inc}" после первого использования ${V(m[1])}`,
    );
  }
  for (const m of text.matchAll(/!insertmacro\s+([A-Za-z][A-Za-z0-9_.]*)/g)) {
    const inc = includeFor(m[1]);
    if (!inc) continue;
    assert.ok(includes.has(inc), `${name}: !insertmacro ${m[1]} без !include "${inc}"`);
    assert.ok(includes.get(inc) < m.index, `${name}: !include "${inc}" после !insertmacro ${m[1]}`);
  }
  for (const [i, line] of text.split('\n').entries()) {
    if (!line.includes('nsExec::ExecToStack')) continue;
    assert.equal(
      plainSingleQuotes(line),
      2,
      `${name}:${i + 1}: nsExec аргумент разрезан апострофом PowerShell без $\\'`,
    );
    assert.ok(/'\s*(;.*)?$/.test(line), `${name}:${i + 1}: nsExec строка не закрыта`);
  }
  if (name === 'portable.nsi') {
    assert.equal(
      text.split(`${V('DriveSpace')} "$TEMP" "/D=F /S=K" $0`).length - 1,
      1,
      'portable.nsi: нет ровно одной проверки DriveSpace /D=F /S=K',
    );
    for (const macro of ['GetFileVersion', 'GetParameters', 'DriveSpace']) {
      assert.equal(
        text.split(`!insertmacro ${macro}\n`).length - 1,
        1,
        `portable.nsi: нет ровно одного !insertmacro ${macro}`,
      );
    }
  } else {
    for (const macro of [
      'VersionCompare',
      'GetFileVersion',
      'GetSize',
      'GetTime',
      'GetParameters',
      'GetOptions',
      'GetParent',
    ]) {
      assert.equal(
        text.split(`!insertmacro ${macro}\n`).length - 1,
        1,
        `installer.nsi: нет ровно одного !insertmacro ${macro}`,
      );
    }
  }
}

for (const name of FILES) {
  test(`фронт U: ${name} макросы с include, nsExec одним аргументом`, () => {
    const raw = fs.readFileSync(path.join(ROOT, name));
    assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${name}: потерян UTF-8 BOM`);
    checkNsi(name, raw.toString('utf8'));
  });

  test(`фронт U seeded: ${name} с GetDiskFreeSpace ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const seeded = `${text}\n  ${V('GetDiskFreeSpace')} "$TEMP" $0\n`;
    assert.throws(() => checkNsi(name, seeded), /GetDiskFreeSpace вернулся/);
  });

  test(`фронт U seeded: ${name} без FileFunc.nsh ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const seeded = text.replace('!include "FileFunc.nsh"', '; seeded: include убран');
    assert.notEqual(seeded, text, 'seeded-подмена не применилась');
    assert.throws(() => checkNsi(name, seeded), /без !include "FileFunc\.nsh"/);
  });

  test(`фронт U seeded: ${name} с апострофом nsExec без эскейпа ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const lines = text.split('\n');
    const idx = lines.findIndex((l) => l.includes('nsExec::ExecToStack') && l.includes("$\\'"));
    assert.ok(idx >= 0, 'нет строки nsExec с эскейпом для seeded-подмены');
    lines[idx] = lines[idx].replace("$\\'", "'");
    assert.throws(() => checkNsi(name, lines.join('\n')), /разрезан апострофом/);
  });

  test(`фронт U seeded: ${name} с одиночным $null ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const seeded = text.replace('$$null', '$null');
    assert.notEqual(seeded, text, 'seeded-подмена не применилась');
    assert.throws(() => checkNsi(name, seeded), /одиночным \$/);
  });
}
