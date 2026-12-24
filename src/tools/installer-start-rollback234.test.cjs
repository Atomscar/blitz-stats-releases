'use strict';
/* ПAM234 (QC 07:59 CET 24 Dec 2026): откат ярлыков «Пуск» был
 * асимметричен снимку. Откат переезда создавал all-users папку,
 * ярлык программы и ярлык удаления безусловно — удалённый
 * пользователем «Пуск» воскресал. Откат с backup all-users «Пуск»
 * не восстанавливал вовсе, хотя успешная секция удаляет его до
 * создания ярлыка рабочего стола и ошибка там уходит в откат.
 * Сторож: снимок различает all-users и per-user поименно (папка,
 * ярлык программы с аргументами, ярлык удаления, чужая цель),
 * оба отката восстанавливают «Пуск» одним макросом ровно по
 * флагам снимка, отсутствие в снимке не создаётся, portable
 * ярлыков не создаёт вовсе. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function readInstaller() {
  const candidates = [
    path.join(__dirname, '..', '..', 'installer.nsi'),
    path.join(__dirname, '..', 'installer.nsi'),
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  assert.ok(file, 'installer.nsi не найден рядом');
  return fs.readFileSync(file, 'utf8');
}

function readPortable() {
  const candidates = [
    path.join(__dirname, '..', '..', 'portable.nsi'),
    path.join(__dirname, '..', 'portable.nsi'),
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  assert.ok(file, 'portable.nsi не найден рядом');
  return fs.readFileSync(file, 'utf8');
}

function segment(text, from, to) {
  const start = text.indexOf(from);
  if (start < 0) return '';
  const end = text.indexOf(to, start + from.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function problems(nsi, portable) {
  const out = [];
  if (!nsi.includes('ПAM234')) out.push('нет тега ремонта ПAM234');
  for (const name of [
    'PrevStartShortcutAll',
    'PrevStartShortcutArgsPerUser',
    'PrevStartUninstallAll',
    'PrevStartUninstallPerUser',
    'PrevStartFolderAll',
    'PrevStartFolderPerUser',
    'ForeignStartPerUser',
  ]) {
    if (!nsi.includes(`Var ${name}`)) out.push(`нет переменной снимка ${name}`);
    if (!nsi.includes(`StrCpy $${name} 1`) && name !== 'PrevStartShortcutArgsPerUser') {
      out.push(`снимок не ставит флаг ${name}`);
    }
  }
  if (!nsi.includes('StrCpy $PrevStartShortcutArgsPerUser $R8')) {
    out.push('снимок не сохраняет аргументы per-user «Пуск» отдельно');
  }
  const macro = segment(nsi, '!macro RestoreStartShortcuts234 DIR', '!macroend');
  if (!macro) out.push('нет макроса восстановления «Пуск» RestoreStartShortcuts234');
  const guards = [
    ['$PrevStartShortcutAll == 1', 'all-users ярлык программы не по флагу снимка'],
    ['$ForeignStartAll != 1', 'чужая цель all-users «Пуск» не охраняется при откате'],
    ['$PrevStartUninstallAll == 1', 'all-users ярлык удаления не по флагу снимка'],
    ['$PrevStartFolderAll == 1', 'all-users папка «Пуск» не по флагу снимка'],
    ['$PrevStartShortcutPerUser == 1', 'per-user ярлык программы не по флагу снимка'],
    ['$PrevStartUninstallPerUser == 1', 'per-user ярлык удаления не по флагу снимка'],
    ['$PrevStartFolderPerUser == 1', 'per-user папка «Пуск» не по флагу снимка'],
    ['$ForeignStartPerUser != 1', 'чужая цель per-user «Пуск» не охраняется при откате'],
    ['"$PrevStartShortcutArgsPerUser"', 'per-user ярлык при откате без своих аргументов'],
    [
      'Delete "$SMPROGRAMS\\${APPNAME}\\${APPNAME}.lnk"',
      'отсутствие all-users в снимке не убирает созданное секцией',
    ],
    ['RMDir "$SMPROGRAMS\\${APPNAME}"', 'папка «Пуск» без снимка не убирается при откате'],
  ];
  for (const [needle, message] of guards) {
    if (!macro.includes(needle)) out.push(message);
  }
  if (macro.includes('$PrevStartShortcut == 1')) {
    out.push('макрос отката пользуется общим флагом вместо поименных all-users/per-user');
  }
  const move = segment(nsi, '!macro RestorePrevRegistration', 'Function RollbackSwap');
  if (!move.includes('!insertmacro RestoreStartShortcuts234 $PrevInstallLocation')) {
    out.push('откат переезда не восстанавливает «Пуск» макросом по снимку');
  }
  if (/CreateShortcut "\$SMPROGRAMS/.test(move)) {
    out.push('откат переезда создаёт ярлык «Пуск» мимо макроса снимка');
  }
  const backup = segment(nsi, 'Function RollbackSwap', 'rollback_restore_staging:');
  if (!backup.includes('!insertmacro RestoreStartShortcuts234 $INSTDIR')) {
    out.push('откат с backup не восстанавливает all-users «Пуск» макросом по снимку');
  }
  if (/CreateShortcut "\$SMPROGRAMS/.test(backup)) {
    out.push('откат с backup создаёт ярлык «Пуск» мимо макроса снимка');
  }
  const successPerUser = segment(
    nsi,
    '; П28LE28-LE04: per-user «Пуск» удаляется',
    'SetShellVarContext all\n  System::Call "shell32::SHChangeNotify',
  );
  if (!successPerUser.includes('${If} $PrevStartShortcutPerUser == 1')) {
    out.push('успешная секция удаляет per-user «Пуск» не по его флагу снимка');
  }
  if (successPerUser.includes('${If} $PrevStartShortcut == 1')) {
    out.push('успешная секция удаляет per-user «Пуск» по общему флагу и сносит чужой');
  }
  if (/CreateShortcut/.test(portable)) {
    out.push('portable начал создавать ярлыки без сторожа восстановления при откате');
  }
  return out;
}

test('ПAM234: откат «Пуск» равен снимку в обоих откатах поименно', () => {
  const nsi = readInstaller();
  const portable = readPortable();
  assert.deepEqual(problems(nsi, portable), [], problems(nsi, portable).join('\n'));
});

test('ПAM234 seeded: каждое проявление асимметрии краснеет поименно', () => {
  const nsi = readInstaller();
  const portable = readPortable();
  const mutations = [
    [
      'откат с backup без восстановления all-users «Пуск»',
      nsi.replace('!insertmacro RestoreStartShortcuts234 $INSTDIR', 'Nop'),
    ],
    [
      'откат переезда без восстановления «Пуск» по снимку',
      nsi.replace('!insertmacro RestoreStartShortcuts234 $PrevInstallLocation', 'Nop'),
    ],
    [
      'all-users ярлык по общему флагу вместо all-users снимка',
      nsi.replace(
        '${If} $PrevStartShortcutAll == 1\n      CreateShortcut',
        '${If} $PrevStartShortcut == 1\n      CreateShortcut',
      ),
    ],
    [
      'чужая цель all-users без охраны при откате',
      nsi.replace(
        '  ${If} $ForeignStartAll != 1\n    ${If} $PrevStartShortcutAll == 1',
        '  ${If} $PrevStartShortcutAll == 1',
      ),
    ],
    [
      'per-user ярлык с чужими аргументами all-users',
      nsi.replace('"$PrevStartShortcutArgsPerUser"', '"$PrevStartShortcutArgs"'),
    ],
    [
      'успешная секция снова удаляет per-user по общему флагу',
      nsi.replace(
        '  ${If} $PrevStartShortcutPerUser == 1\n  ${AndIf} $PrevInstallLocation != ""\n    Delete "$SMPROGRAMS\\${APPNAME}\\${APPNAME}.lnk"',
        '  ${If} $PrevStartShortcut == 1\n  ${AndIf} $PrevInstallLocation != ""\n    Delete "$SMPROGRAMS\\${APPNAME}\\${APPNAME}.lnk"',
      ),
    ],
  ];
  for (const [name, seeded] of mutations) {
    assert.notEqual(seeded, nsi, `seeded-мутация не применилась: ${name}`);
    assert.ok(problems(seeded, portable).length >= 1, `seeded не покраснел: ${name}`);
  }
  assert.ok(
    problems(nsi, `${portable}\nCreateShortcut "$SMPROGRAMS\\x.lnk" "x.exe"\n`).length >= 1,
    'seeded ярлык в portable не покраснел',
  );
});
