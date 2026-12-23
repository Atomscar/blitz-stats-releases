'use strict';
/* Профили деинсталлятора — из реестра, не угадыванием по папкам
 * (P3 контроля качества 23 Dec 2026 06:01 CET): проход ярлыков брал
 * профили из ProfileList с настоящим ProfileImagePath и известными
 * папками куста, а снос кэша и данных перебирал все папки внутри
 * ProfilesDirectory с жёсткими AppData\Local и AppData\Roaming.
 * Папка-копия рядом с профилями теряла кэш и данные, настоящий
 * профиль вне общей папки и перенаправленные данные не находились.
 * Тот же класс — список переходов wildcard-ом по папкам профилей.
 * Ремонт: кэш, данные и список переходов сносятся в том же проходе
 * по ProfileList и User Shell Folders, что и ярлыки. Живой Windows
 * с профилем вне общей папки — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function checkInstaller(text, label) {
  // Угадывания профилей по папкам не осталось поименно.
  assert.ok(
    !text.includes('"$UninstProfilesDir\\*.*"'),
    label + ': перебор папок ProfilesDirectory для сноса профилей остался',
  );
  assert.ok(
    !text.includes("'*\\AppData\\Roaming\\Microsoft\\Windows\\Recent\\'"),
    label + ': список переходов угадывает профили wildcard-ом по папкам',
  );
  assert.ok(
    !text.includes('BLITZ_PROFILES_DIR'),
    label + ': общая папка профилей всё ещё передаётся сносу остатков',
  );
  // Один проход по реестру: ProfileList, настоящий путь, известные папки.
  for (const needle of [
    "Get-ChildItem 'Registry::HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList'",
    '.ProfileImagePath',
    'User Shell Folders',
    '$$usf.AppData',
    "$$usf.'Local AppData'",
    'BLITZ_WIPE_DATA',
    'BLITZ_UNINST_EXE',
  ]) {
    assert.ok(text.includes(needle), label + ': в проходе профилей нет ' + needle);
  }
  // Кэш — всегда, данные и список переходов — только по согласию.
  assert.ok(
    text.includes("& $$rmTree (Join-Path $$localappdata 'blitz-stats')"),
    label + ': кэш профиля из известной локальной папки не сносится',
  );
  assert.ok(
    text.includes(
      "if ($$env:BLITZ_WIPE_DATA -eq '1') { & $$rmTree (Join-Path $$appdata 'Blitz Stats') }",
    ),
    label + ': данные профиля не gated согласием на снос',
  );
  assert.ok(
    text.includes(
      "if ($$env:BLITZ_WIPE_DATA -eq '1') { foreach ($$pat in @('CustomDestinations\\*.customDestinations-ms','AutomaticDestinations\\*.automaticDestinations-ms'))",
    ),
    label + ': список переходов профиля не gated согласием на снос',
  );
  assert.ok(
    text.includes("Join-Path $$appdata ('Microsoft\\Windows\\Recent\\' + $$pat)"),
    label + ': список переходов берётся не из известной папки профиля',
  );
  // Junction/reparse целью сноса не становится.
  assert.ok(text.includes('ReparsePoint'), label + ': снос дерева профиля без проверки reparse');
  // Согласие передаётся проходу из того же ответа, что вопрос данных.
  assert.ok(
    text.includes('SetEnvironmentVariableW(w "BLITZ_WIPE_DATA", w "$WipeData")'),
    label + ': согласие на снос данных не передаётся проходу профилей',
  );
}

function checkTree(root, label) {
  checkInstaller(
    fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8'),
    label + ' installer.nsi',
  );
  const portable = fs.readFileSync(path.join(root, 'portable.nsi'), 'utf8');
  assert.ok(
    !portable.includes('ProfilesDirectory'),
    label + ' portable.nsi: переносной вариант угадывает профили по папкам',
  );
}

test('деинсталлятор: профили из ProfileList и известных папок, оба дерева', () => {
  checkTree(ROOT, 'своё дерево');
  for (const sibling of [
    path.join(ROOT, '..', 'blitz-stats-exe-v2'),
    path.join(ROOT, '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo'),
  ]) {
    if (
      fs.existsSync(path.join(sibling, 'installer.nsi')) &&
      path.resolve(sibling) !== path.resolve(ROOT)
    ) {
      checkTree(sibling, 'соседнее дерево');
    }
  }
});

test('seeded: возврат перебора папок и снятие согласия краснеют поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const guessed = text.replace(
    '$$list=Get-ChildItem',
    'FindFirst $UninstProfileHandle $UninstProfileName "$UninstProfilesDir\\*.*"\n  $$list=Get-ChildItem',
  );
  assert.notEqual(guessed, text, 'seeded перебор папок не применился');
  assert.throws(
    () => checkInstaller(guessed, 'seeded'),
    /перебор папок ProfilesDirectory/,
    'seeded перебор папок не покраснел поименно',
  );
  const ungated = text.replace(
    "if ($$env:BLITZ_WIPE_DATA -eq '1') { & $$rmTree (Join-Path $$appdata 'Blitz Stats') }",
    "& $$rmTree (Join-Path $$appdata 'Blitz Stats')",
  );
  assert.notEqual(ungated, text, 'seeded снятие согласия не применилось');
  assert.throws(
    () => checkInstaller(ungated, 'seeded'),
    /данные профиля не gated согласием/,
    'seeded снос данных без согласия не покраснел поименно',
  );
});
