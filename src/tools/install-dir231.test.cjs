'use strict';
/* Ремонт 2.3.1, owner escape 20 Dec 2026: OTA-обновление поверх
 * установки на несистемном диске (E:\Program Files\Blitz Stats
 * владельца) показывало страницу папки, OK в обзоре и «Далее» были
 * серыми для любой папки вне C:\Program Files, включая новую пустую
 * E:\Blitz-Stats. Здесь: ярусы доверия прежней папки, ужесточение
 * ACL staging до копирования, структурные запреты, один язык
 * страницы папки. Живой Windows — отдельный proof (buyer-audit /
 * release-build), здесь не имитируется. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const MIRROR = test.mirrorRoot(ROOT);
const read = (p) => fs.readFileSync(p, 'utf8');
const installer = read(path.join(ROOT, 'installer.nsi'));

function fnBody(src, name) {
  const start = src.indexOf(`Function ${name}\n`);
  assert.ok(start >= 0, `нет функции ${name}`);
  const end = src.indexOf('\nFunctionEnd', start);
  assert.ok(end > start, `нет FunctionEnd у ${name}`);
  return src.slice(start, end);
}

function assertInstallDirRepair(src) {
  // Структурный режим: ACL-решение отделено от структурных запретов.
  assert.match(src, /Var SafeDirAclMode/);
  assert.match(
    src,
    /Function IsSafeInstDirStructural[\s\S]*?StrCpy \$SafeDirAclMode 1[\s\S]*?Call IsSafeInstDir[\s\S]*?StrCpy \$SafeDirAclMode 0/,
  );
  const safe = fnBody(src, 'IsSafeInstDir');
  // Структурные запреты на месте поименно: корень/UNC, длина, reparse,
  // профиль и его поддерево, системные папки, ProgramData, Users.
  for (const reason of [
    'not-absolute-or-unc',
    'too-short-or-too-long',
    'reparse-ancestor',
    'system-or-user-folder',
    'programdata-or-commonfiles-or-users',
    'profile-subtree',
    'windows-or-system-subtree',
    'acl-untrusted-or-unavailable',
  ]) {
    assert.ok(safe.includes(`"${reason}"`), `нет причины отказа ${reason}`);
  }
  assert.match(safe, /\$SafeDirAclMode == 1[\s\S]*?Goto isafe_acl_done/);
  // Строгий ACL-страж не снесён: AclCheckDir с прежней маской и SID.
  assert.match(src, /!macro AclCheckDir/);
  assert.match(src, /\$\$mask=278 -bor 65536 -bor 262144 -bor 524288/);

  // TryPrevDir: структура -> exe+маркер -> ярус ACL. HKLM вне
  // системного Program Files принимается с ужесточением, HKCU — нет.
  const tryPrev = fnBody(src, 'TryPrevDir');
  assert.match(tryPrev, /Call IsSafeInstDirStructural/);
  assert.match(tryPrev, /Blitz Stats\.exe/);
  assert.match(tryPrev, /\.blitz-stats-install/);
  assert.match(tryPrev, /Call CheckSystemPF/);
  assert.match(tryPrev, /\$PrevDirSource == "HKLM"[\s\S]*?try_prev_harden/);
  assert.match(tryPrev, /StrCpy \$InstDirNeedsHarden 1/);
  assert.ok(
    tryPrev.indexOf('IsSafeInstDirStructural') < tryPrev.indexOf('CheckSystemPF'),
    'структура обязана проверяться до яруса ACL',
  );
  // Каждый вызов TryPrevDir в .onInit поименно знает свой куст.
  const tryCalls = (src.match(/Call TryPrevDir/g) || []).length;
  const sources = (src.match(/StrCpy \$PrevDirSource "(HKLM|HKCU)"/g) || []).length;
  assert.equal(sources, tryCalls, 'источник куста не у каждого TryPrevDir');
  assert.ok(tryCalls >= 8, 'поиск прежней папки по кустам/видам сокращён');

  // IsTrustedPrevDir: те же ярусы для снимка/перезапуска.
  const trusted = fnBody(src, 'IsTrustedPrevDir');
  assert.match(trusted, /Call IsSafeInstDirStructural/);
  assert.match(trusted, /\$TrustedPrevSource == "HKLM"/);
  assert.match(src, /StrCpy \$TrustedPrevSource "\$\{ROOT\}"/);

  // Страница папки: валидация структуры, не ACL — OK/«Далее» для
  // папки на несистемном диске не серые, причина отказа поименна.
  const verify = fnBody(src, '.onVerifyInstDir');
  assert.match(verify, /Call IsSafeInstDirStructural/);
  assert.doesNotMatch(verify, /Call IsSafeInstDir\n/);
  assert.match(verify, /\$SafeDirReason/);

  // Секция Install: структура + вычисление ужесточения, staging
  // ужесточается до маркера/копирования, отказ — до swap.
  assert.match(
    src,
    /Call IsSafeInstDirStructural\n {2}\$\{If\} \$SafeDir == 0\n {4}MessageBox MB_OK\|MB_ICONSTOP "\$\(MsgSafeDir\)"/,
  );
  assert.match(
    src,
    /Call CheckSystemPF\n {2}\$\{If\} \$InSystemPF == 1\n {4}StrCpy \$InstDirNeedsHarden 0/,
  );
  const createStaging = src.indexOf('CreateDirectory "$StagingDir"');
  const hardenStaging = src.indexOf('!insertmacro HardenDirAcl staging_harden');
  const copyFiles = src.indexOf('File /r /x .blitz-stats-install');
  assert.ok(createStaging > 0 && hardenStaging > createStaging, 'нет ужесточения staging');
  assert.ok(hardenStaging < copyFiles, 'ужесточение обязано быть до копирования файлов');
  assert.match(src, /fv_harden_failed/);
  assert.match(src, /!insertmacro HardenDirAcl instdir_harden[\s\S]*?Goto install_failed_rollback/);

  // Ужесточение: владелец Administrators, защищённый DACL, Users
  // только чтение/исполнение, проверка после, путь через окружение.
  assert.match(src, /!macro HardenDirAcl/);
  assert.match(src, /BLITZ_HARDEN_DIR/);
  assert.match(src, /SetOwner\(\$\$admins\)/);
  assert.match(src, /SetAccessRuleProtection\(\$\$true,\$\$false\)/);
  assert.match(src, /S-1-5-32-544/);
  assert.match(src, /S-1-5-32-545/);
  assert.match(src, /ReadAndExecute/);
  assert.match(src, /FullControl/);

  // Один язык страницы папки и ярлыка, честные причины, примеры E:.
  assert.match(src, /!define MUI_DIRECTORYPAGE_TEXT_TOP "\$\(MsgDirTop\)"/);
  for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN']) {
    assert.match(src, new RegExp(`LangString MsgDirTop \\$\\{${lang}\\}`));
    assert.match(src, new RegExp(`LangString MsgHardenFailed \\$\\{${lang}\\}`));
    assert.match(src, new RegExp(`LangString MsgDesktopShortcutLabel \\$\\{${lang}\\}`));
  }
  assert.doesNotMatch(src, /MUI_DIRECTORYPAGE_TEXT_TOP "[^"]* \/ /);
  assert.doesNotMatch(src, /NSD_CreateLabel[^"]*"[^"]* \/ Desktop shortcut/);
  const dirTopRu = /LangString MsgDirTop \$\{LANG_RUSSIAN\} "([^"]*)"/.exec(src);
  assert.ok(dirTopRu, 'нет русского текста страницы папки');
  assert.match(dirTopRu[1], /E:\\\\Blitz-Stats/);
  assert.match(dirTopRu[1], /корень диска/);
  assert.match(dirTopRu[1], /профиля пользователя/);
  assert.match(dirTopRu[1], /junction/);
  // MsgSafeDir называет причину поименно на всех языках.
  assert.equal((src.match(/LangString MsgSafeDir [^\n]*\$SafeDirReason/g) || []).length, 3);
}

test('2.3.1: прежняя папка на несистемном диске, ярусы доверия, ужесточение ACL', () => {
  assertInstallDirRepair(installer);
});

test('2.3.1 seeded: старый отказ (строгий ACL в TryPrevDir/странице) красен', () => {
  // Мутация 1: вернуть строгий ACL первым шагом TryPrevDir, как 2.3.0.
  const mutated1 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    'Call IsSafeInstDirStructural\n  ${If} $SafeDir == 0\n    Return\n  ${EndIf}\n  IfFileExists "$0\\Blitz Stats.exe"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    'Call IsSafeInstDir\n  ${If} $SafeDir == 0\n    Return\n  ${EndIf}\n  IfFileExists "$0\\Blitz Stats.exe"',
  );
  assert.notEqual(mutated1, installer, 'seeded-мутация 1 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated1));
  // Мутация 2: убрать ужесточение staging (ACL просто снесён).
  const mutated2 = installer.replace(
    '!insertmacro HardenDirAcl staging_harden',
    '; seeded: без ужесточения',
  );
  assert.notEqual(mutated2, installer, 'seeded-мутация 2 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated2));
  // Мутация 3: HKCU доверяется как HKLM.
  const mutated3 = installer.replace('$PrevDirSource == "HKLM"', '$PrevDirSource != ""');
  assert.notEqual(mutated3, installer, 'seeded-мутация 3 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated3));
});

test('2.3.1: зеркало installer.nsi байт-в-байт как desktop (кроме src/)', () => {
  const fd = '$' + '{__FILEDIR__}';
  const normalize = (t) => t.split(`${fd}\\src-build\\`).join(`${fd}\\src\\`);
  assert.equal(
    normalize(read(path.join(MIRROR, 'installer.nsi'))),
    normalize(installer),
    'installer.nsi зеркала разошёлся с desktop',
  );
});
