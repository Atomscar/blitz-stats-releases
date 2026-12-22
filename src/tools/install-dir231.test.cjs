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
  // QC 22 Dec 2026 20:39 CET (P3): маска обеих проверок ACL включает
  // 64 DeleteSubdirectoriesAndFiles; InheritOnly-записи названных
  // пользователей не пропускаются (права получат файлы внутри),
  // исключение поименно только CREATOR OWNER S-1-3-0 InheritOnly.
  assert.equal(
    (src.match(/\$\$mask=278 -bor 64 -bor 65536 -bor 262144 -bor 524288/g) || []).length,
    2,
    'маска с удалением детей не в обеих проверках ACL',
  );
  assert.doesNotMatch(
    src,
    /if \(\(\[int\]\$\$r\.PropagationFlags -band 2\) -ne 0\) \{ continue \}/,
    'InheritOnly-запись снова пропускается без проверки прав',
  );
  assert.equal(
    (src.match(/S-1-3-0/g) || []).length >= 2,
    true,
    'исключение CREATOR OWNER InheritOnly не в обеих проверках',
  );
  // Скрипт проверки после ужесточения — в папке плагинов, как строгая
  // проверка, а не в папке, права которой ещё не доказаны.
  assert.ok(
    src.includes('FileOpen $8 "$PLUGINSDIR\\blitz-harden-verify.ps1" w'),
    'скрипт проверки после ужесточения не в папке плагинов',
  );
  assert.ok(
    !src.includes('"$3\\blitz-harden-verify.ps1"'),
    'скрипт проверки после ужесточения снова в проверяемой папке',
  );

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
  // 2.3.2 owner escape 21 Dec 2026: PowerShell Set-Acl/SetOwner упал на
  // реальном E: владельца, CI hardening не исполнял (системный PF).
  // Ужесточение — системный icacls, проверка после — Get-Acl тем же
  // правилом; критерий владельца: обновление само находит прежнюю папку
  // и тихо ставит именно туда, без выбора папки и без предложения C:.
  assert.match(src, /icacls\.exe/);
  assert.match(src, /\/inheritance:r/);
  assert.match(src, /\/setowner \*S-1-5-32-544/);
  assert.match(src, /\(OI\)\(CI\)RX/);
  assert.doesNotMatch(src, /Set-Acl -LiteralPath/);
  assert.doesNotMatch(src, /MsgHardenFailed[^\n]*C:\\\\Program Files/);
  assert.match(src, /S-1-5-32-544/);
  assert.match(src, /S-1-5-32-545/);
  assert.doesNotMatch(src, /ReadAndExecute/);
  assert.match(src, /\(OI\)\(CI\)F/);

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

  // Тихий переезд (QC 21 Dec 2026 14:02 CET): живая зарегистрированная
  // копия, не принятая стражем TryPrevDir (HKCU недоверенный ACL,
  // битый маркер), при тихом OTA//S без явного /D= не должна молча
  // переезжать в C:\Program Files с сиротой на прежнем диске.
  assert.match(src, /Var PrevRegisteredDir/);
  assert.match(src, /Var PrevRegisteredSource/);
  // TryPrevDir записывает живого кандидата до структурного отказа и
  // канонично после него, с кустом поименно.
  assert.match(
    tryPrev,
    /\$PrevRegisteredDir == ""[\s\S]*?FileExists\} "\$0\\Blitz Stats\.exe"[\s\S]*?StrCpy \$PrevRegisteredDir \$0[\s\S]*?StrCpy \$PrevRegisteredSource \$PrevDirSource[\s\S]*?Call IsSafeInstDirStructural/,
  );
  // QC 22 Dec 2026 17:16 CET (P3): вторая запись после структурной
  // проверки обязана быть под тем же условием пустоты, что первая.
  // Без него второй живой кандидат из другого куста/вида реестра
  // перезаписывал первую зарегистрированную папку владельца (HKLM
  // на E:), и страж тихого переезда писал маркер результата во
  // вторую копию. Первая запись побеждает, приоритет HKLM цел.
  assert.match(
    tryPrev,
    /Call IsSafeInstDirStructural[\s\S]*?\$\{If\} \$PrevRegisteredDir == ""\n {2}\$\{AndIf\} \$\{FileExists\} "\$0\\Blitz Stats\.exe"\n {4}StrCpy \$PrevRegisteredDir \$0\n {4}StrCpy \$PrevRegisteredSource \$PrevDirSource\n {2}\$\{EndIf\}/,
  );
  assert.equal(
    (tryPrev.match(/StrCpy \$PrevRegisteredDir \$0/g) || []).length,
    2,
    'записей PrevRegisteredDir в TryPrevDir не ровно две',
  );
  assert.equal(
    (tryPrev.match(/StrCpy \$PrevRegisteredSource \$PrevDirSource/g) || []).length,
    2,
    'записей PrevRegisteredSource в TryPrevDir не ровно две',
  );
  // Приоритет HKLM: первый кандидат поиска прежней папки — HKLM,
  // первый HKCU-кандидат идёт только после первого TryPrevDir.
  const firstHklmSource = src.indexOf('StrCpy $PrevDirSource "HKLM"');
  assert.ok(
    firstHklmSource > 0 && firstHklmSource < src.indexOf('Call TryPrevDir'),
    'первый кандидат прежней папки не HKLM',
  );
  assert.ok(
    src.indexOf('StrCpy $PrevDirSource "HKCU"') > src.indexOf('Call TryPrevDir'),
    'HKCU-кандидат раньше первого HKLM-кандидата',
  );
  const guard = fnBody(src, 'GuardSilentMove');
  // Страж только для тихого пути без принятой прежней папки и без
  // явного /D=: GUI-страница папки и явный путь — согласие пользователя.
  assert.match(guard, /\$PrevFound == 1/);
  assert.match(guard, /\$CmdInstDirExplicit == 1/);
  assert.match(guard, /\$PrevRegisteredDir == ""/);
  assert.match(guard, /IfSilent silent_move_check/);
  // Та же папка, что зарегистрирована, — не переезд.
  assert.match(guard, /\$1 == \$4/);
  // Честный исход: сообщение одним языком, маркер попытки failed,
  // перезапуск только доверенной прежней копии, лог поименно, Abort.
  assert.match(guard, /MsgSilentMoveRefused/);
  assert.match(guard, /StrCpy \$R9 "failed"[\s\S]*?Call WriteUpdateAttemptMarkerTo/);
  assert.match(guard, /\$PrevRelaunchDir != ""[\s\S]*?Call RelaunchPrevCopy/);
  assert.doesNotMatch(guard, /explorer\.exe/);
  assert.match(guard, /fv_silent_move_refused/);
  assert.match(guard, /SetErrorLevel 2\n {2}Abort/);
  // HKCU-безопасность не ослаблена ради ремонта: недоверенный HKCU
  // по-прежнему не принимается в TryPrevDir (мутация 3 ниже).
  // Страж стоит и в .onInit (до страниц), и в секции Install
  // (вторая линия, класс закрыт полным sweep, а не одной точкой).
  const onInit = fnBody(src, '.onInit');
  assert.match(onInit, /Call GuardSilentMove/);
  assert.ok(
    onInit.indexOf('Call GuardSilentMove') > onInit.indexOf('CmdInstDirExplicit == 1'),
    'страж в .onInit обязан быть после поиска прежней папки и /D=',
  );
  const sectionStart = src.indexOf('Section "Install"');
  assert.ok(sectionStart > 0, 'нет секции Install');
  const sectionHead = src.slice(sectionStart, sectionStart + 600);
  assert.match(sectionHead, /Call GuardSilentMove/);
  for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN']) {
    assert.match(src, new RegExp(`LangString MsgSilentMoveRefused \\$\\{${lang}\\}`));
  }

  // Доверие папке перезапуска (QC 21 Dec 2026 14:49 CET, P2): страж
  // честно останавливал тихую установку при непринятой HKCU-папке, но
  // запускал именно её exe: TryPrevDir перезаписывал PrevRelaunchDir
  // кандидатом до яруса ACL, после ранней проверки .onInit.
  assert.match(src, /Var PrevRelaunchSource/);
  assert.match(src, /Var PrevInstallLocationSource/);
  assert.match(src, /Var PrevRelaunchOk/);
  // Порядок в TryPrevDir: downgrade-проверка и ACL-отказ — до записи
  // папки перезапуска; запись только на try_prev_ok, с кустом.
  const relaunchAssign = tryPrev.indexOf('StrCpy $PrevRelaunchDir $0');
  assert.ok(
    relaunchAssign > tryPrev.indexOf('try_prev_ok:'),
    'PrevRelaunchDir пишется до принятия стражем',
  );
  assert.ok(
    tryPrev.indexOf('Call CheckInstalledVersion') < relaunchAssign,
    'downgrade-Abort не должен перезапускать непринятого кандидата',
  );
  assert.ok(
    tryPrev.indexOf('не принята: ACL') < relaunchAssign,
    'ACL-отказ HKCU обязан быть до записи папки перезапуска',
  );
  assert.match(tryPrev, /try_prev_ok:[\s\S]*?StrCpy \$PrevRelaunchSource \$PrevDirSource/);
  // Единый перезапуск: повторная проверка доверия по кусту папки
  // непосредственно перед Exec, отказ поименно в лог, папка очищается.
  const relaunch = fnBody(src, 'RelaunchPrevCopy');
  assert.match(relaunch, /StrCpy \$TrustedPrevSource \$PrevRelaunchSource/);
  assert.ok(
    relaunch.indexOf('Call IsTrustedPrevDir') < relaunch.indexOf('explorer.exe'),
    'Exec прежней копии без повторной проверки доверия',
  );
  assert.match(
    relaunch,
    /\$PrevTrusted == 1[\s\S]*?explorer\.exe[\s\S]*?StrCpy \$PrevRelaunchOk 1/,
  );
  assert.match(relaunch, /fv_relaunch_refused/);
  assert.match(relaunch, /StrCpy \$PrevRelaunchDir ""/);
  // Прямой Exec прежней копии — только внутри RelaunchPrevCopy.
  assert.equal(
    (src.match(/explorer\.exe" "\$PrevRelaunchDir/g) || []).length,
    1,
    'прямой перезапуск PrevRelaunchDir в обход RelaunchPrevCopy',
  );
  // Все пути перезапуска прежней копии идут через центральную проверку:
  // downgrade, страж тихого переезда, OTA-ожидание, отказы секции.
  assert.ok(
    (src.match(/Call RelaunchPrevCopy/g) || []).length >= 10,
    'не все пути перезапуска централизованы',
  );
  assert.doesNotMatch(src, /ota_relaunch_fallback/);
  // Куст папки поименно на каждом источнике: .onInit, снимок, секция.
  assert.match(
    onInit,
    /StrCpy \$PrevRelaunchSource "HKLM"[\s\S]*?StrCpy \$PrevRelaunchSource "HKCU"/,
  );
  assert.match(src, /StrCpy \$PrevInstallLocationSource "\$\{ROOT\}"/);
  assert.match(
    src,
    /StrCpy \$PrevRelaunchDir \$PrevInstallLocation\n {2}StrCpy \$PrevRelaunchSource \$PrevInstallLocationSource/,
  );
  assert.match(
    src,
    /StrCpy \$PrevRelaunchDir \$INSTDIR[\s\S]{0,400}?StrCpy \$PrevRelaunchSource "HKCU"/,
  );
  // Правила имён Windows (QC 21 Dec 2026 22:03 CET): запрещённые
  // символы, второе двоеточие ADS, зарезервированные имена устройств
  // и точка/пробел в конце компонента отклоняются стражем до кнопки
  // «Далее» и до копирования, а не падают на staging с ложным
  // «Копирование файлов не удалось». Прямые косые черты
  // канонизируются в обратные, а не отклоняются как сетевой путь.
  const nameStart = src.indexOf('!macro ValidateInstDirNameFn');
  const nameEnd = src.indexOf('; ПИНСТ230', nameStart);
  assert.ok(nameStart >= 0 && nameEnd > nameStart, 'нет валидатора имени папки');
  const nameBlock = src.slice(nameStart, nameEnd);
  for (const reason of [
    'invalid-name-drive-letter',
    'invalid-name-control-character',
    'invalid-name-forbidden-character',
    'invalid-name-ads-colon',
    'invalid-name-reserved-device',
    'invalid-name-trailing-dot-or-space',
  ]) {
    assert.ok(nameBlock.includes(`"${reason}"`), `нет причины ${reason}`);
  }
  for (const ch of ['<', '>', '|', '?', '*']) {
    assert.ok(nameBlock.includes(`$8 == "${ch}"`), `нет запрещённого символа ${ch}`);
  }
  assert.ok(nameBlock.includes("$8 == '\"'"), 'нет запрещённой кавычки');
  assert.ok(nameBlock.includes('$8 == ":"'), 'нет проверки второго двоеточия ADS');
  // Управляющие символы 0-31 (QC 22 Dec 2026 14:30 CET; побег
  // 2.3.3 22 Dec 2026): прежний CompareStringOrdinal с литеральным
  // пробелом в System::Call отклонял каждый обычный символ — тихая
  // установка exit=2, папка не создана, smoke красный на обеих
  // Windows при зелёном 2.3.2. Механизм заменён корнем:
  // GetStringTypeW(CT_CTYPE1=1), бит C1_CNTRL=32 ровно у
  // управляющих 0-31 (и DEL 127); пробел/':'/'!'/буквы проходят.
  // Fail-closed предустановка $4=0/$9=32 до вызова: незаписанный
  // результат или ошибка API — закрытый отказ поименной причиной.
  // Проверка обязана стоять в цикле символов до его конца.
  assert.ok(
    nameBlock.includes("System::Call 'kernel32::GetStringTypeW(i 1, w r8, i 1, *i .r9) i .r4'"),
    'нет проверки управляющих символов 0-31 через GetStringTypeW',
  );
  assert.ok(
    !nameBlock.includes('kernel32::CompareStringOrdinal'),
    'вызов CompareStringOrdinal вернулся в валидатор имени (побег 2.3.3)',
  );
  assert.match(
    nameBlock,
    /StrCpy \$4 0\n {6}StrCpy \$9 32\n {6}System::Call 'kernel32::GetStringTypeW\(i 1, w r8, i 1, \*i \.r9\) i \.r4'\n {6}IntOp \$9 \$9 & 32\n {6}\$\{If\} \$4 == 0\n {6}\$\{OrIf\} \$9 != 0\n {8}StrCpy \$SafeDirReason "invalid-name-control-character"/,
  );
  assert.ok(
    nameBlock.indexOf('GetStringTypeW') > nameBlock.indexOf('name_char_loop:') &&
      nameBlock.indexOf('GetStringTypeW') < nameBlock.indexOf('name_char_done:'),
    'проверка управляющих символов не внутри цикла символов компонента',
  );
  // Надстрочные COM¹-COM³/LPT¹-LPT³ (QC 22 Dec 2026 16:29 CET):
  // Windows читает их как COM1-COM3/LPT1-LPT3, папку E:\COM¹ создать
  // нельзя — поименно все устройства, а не выборочно COM1/COM9.
  for (const dev of [
    'CON',
    'PRN',
    'AUX',
    'NUL',
    'COM0',
    'COM1',
    'COM2',
    'COM3',
    'COM4',
    'COM5',
    'COM6',
    'COM7',
    'COM8',
    'COM9',
    'COM\u00b9',
    'COM\u00b2',
    'COM\u00b3',
    'LPT0',
    'LPT1',
    'LPT2',
    'LPT3',
    'LPT4',
    'LPT5',
    'LPT6',
    'LPT7',
    'LPT8',
    'LPT9',
    'LPT\u00b9',
    'LPT\u00b2',
    'LPT\u00b3',
  ]) {
    assert.ok(nameBlock.includes(`$8 == "${dev}"`), `нет зарезервированного имени ${dev}`);
  }
  // CONIN$/CONOUT$ в NSIS пишутся с $$, иначе $ съедается как переменная.
  assert.ok(nameBlock.includes('"CONIN$$"'), 'CONIN$ не экранирован для NSIS');
  assert.ok(nameBlock.includes('"CONOUT$$"'), 'CONOUT$ не экранирован для NSIS');
  assert.ok(nameBlock.includes('"CLOCK$$"'), 'CLOCK$ не экранирован для NSIS');
  // Точка/пробел в конце компонента и база до первой точки (CON.txt).
  assert.match(nameBlock, /\$8 == "\."\n {4}\$\{OrIf\} \$8 == " "/);
  assert.match(nameBlock, /name_base_loop/);
  // Прямые косые черты -> обратные до проверок абсолютности.
  assert.match(nameBlock, /\$3 == "\/"[\s\S]*?StrCpy \$3 "\\"/);
  // Оба стража зовут валидатор первым, до канонизации ExpandLongPath:
  // GetFullPathNameW молча срезает точку/пробел в конце компонента.
  const safeBody = fnBody(src, 'IsSafeInstDir');
  assert.ok(
    safeBody.indexOf('Call ValidateInstDirName') >= 0 &&
      safeBody.indexOf('Call ValidateInstDirName') < safeBody.indexOf('ExpandLongPath'),
    'валидатор имени не первый в IsSafeInstDir',
  );
  const unSafeBody = fnBody(src, 'un.IsSafeInstDir');
  assert.ok(
    unSafeBody.indexOf('Call un.ValidateInstDirName') >= 0 &&
      unSafeBody.indexOf('Call un.ValidateInstDirName') < unSafeBody.indexOf('ExpandLongPath'),
    'валидатор имени не первый в un.IsSafeInstDir',
  );
  // Страница папки и секция Install (тихий режим) идут тем же стражем:
  // отказ по имени — MsgSafeDir с причиной до staging/копирования.
  assert.match(verify, /Call IsSafeInstDirStructural/);
  const safeMsgAt = src.indexOf('MessageBox MB_OK|MB_ICONSTOP "$(MsgSafeDir)"');
  assert.ok(safeMsgAt > 0 && safeMsgAt < createStaging, 'отказ по папке не до staging');
  // Тексты страницы и отказа называют недопустимые имена на 3 языках,
  // включая управляющие символы (QC 22 Dec 2026 14:30 CET).
  const controlWord = {
    LANG_RUSSIAN: /управляющие символы/,
    LANG_ENGLISH: /control characters/,
    LANG_UKRAINIAN: /керуючі символи/,
  };
  for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN']) {
    const safeLine = new RegExp(`LangString MsgSafeDir \\$\\{${lang}\\} "([^"]*)"`).exec(src);
    assert.ok(safeLine, `нет MsgSafeDir ${lang}`);
    assert.match(safeLine[1], /CON\/PRN\/AUX\/NUL\/COM1-COM9\/LPT1-LPT9/);
    assert.match(
      safeLine[1],
      /COM¹-COM³\/LPT¹-LPT³/,
      `MsgSafeDir ${lang} без надстрочных устройств`,
    );
    assert.match(safeLine[1], controlWord[lang], `MsgSafeDir ${lang} без управляющих символов`);
    const topLine = new RegExp(`LangString MsgDirTop \\$\\{${lang}\\} "([^"]*)"`).exec(src);
    assert.ok(topLine, `нет MsgDirTop ${lang}`);
    assert.match(topLine[1], /Windows/);
    assert.match(topLine[1], controlWord[lang], `MsgDirTop ${lang} без управляющих символов`);
  }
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
  // Мутация 4: убрать стража тихого переезда из секции Install
  // (вернуть молчаливый переезд на C: при непринятой прежней папке).
  const mutated4 = installer.replace(
    /(fv_section_start[\s\S]*?\n) {2}Call GuardSilentMove[^\n]*/,
    '$1  ; seeded: без GuardSilentMove в секции',
  );
  assert.notEqual(mutated4, installer, 'seeded-мутация 4 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated4));
  // Мутация 5: страж без проверки тишины блокировал бы GUI-выбор папки.
  const mutated5 = installer.replace('IfSilent silent_move_check', 'Goto silent_move_check');
  assert.notEqual(mutated5, installer, 'seeded-мутация 5 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated5));
  // Мутация 6: вернуть перезапись PrevRelaunchDir кандидатом до яруса
  // ACL (дефект QC 14:49 CET: страж запускал непринятый HKCU exe).
  const mutated6 = installer.replace(
    '  Call CheckInstalledVersion\n  Goto try_prev_acl',
    '  StrCpy $PrevRelaunchDir $0\n  Call CheckInstalledVersion\n  Goto try_prev_acl',
  );
  assert.notEqual(mutated6, installer, 'seeded-мутация 6 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated6));
  // Мутация 7: убрать повторную проверку доверия перед Exec прежней копии.
  const mutated7 = installer.replace(
    '  StrCpy $TrustedPrevSource $PrevRelaunchSource\n  StrCpy $0 $PrevRelaunchDir\n  Call IsTrustedPrevDir',
    '  StrCpy $0 $PrevRelaunchDir\n  StrCpy $PrevTrusted 1',
  );
  assert.notEqual(mutated7, installer, 'seeded-мутация 7 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated7));
  // Мутация 8: вернуть PowerShell Set-Acl вместо icacls (побег 21 Dec).
  const mutated8 = installer.replaceAll('icacls.exe', 'powershell.exe Set-Acl -LiteralPath');
  assert.notEqual(mutated8, installer, 'seeded-мутация 8 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated8));
  // Мутация 9: убрать валидатор имени из стража (дефект QC 22:03 CET).
  const mutated9 = installer.replace(
    'Call ValidateInstDirName ; правила имён Windows до канонизации, причина поименна',
    '; seeded: без валидатора имени',
  );
  assert.notEqual(mutated9, installer, 'seeded-мутация 9 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated9));
  // Мутация 10: убрать зарезервированное имя COM1.
  const mutated10 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "COM1"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "COMX"',
  );
  assert.notEqual(mutated10, installer, 'seeded-мутация 10 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated10));
  // Мутация 11: убрать проверку второго двоеточия ADS.
  const mutated11 = installer.replace(
    'StrCpy $SafeDirReason "invalid-name-ads-colon"',
    'StrCpy $SafeDirReason "invalid-name-other"',
  );
  assert.notEqual(mutated11, installer, 'seeded-мутация 11 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated11));
  // Мутация 12: убрать канонизацию прямых косых черт.
  const mutated12 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '    ${If} $3 == "/"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '      ${If} $3 == "\\\\"',
  );
  assert.notEqual(mutated12, installer, 'seeded-мутация 12 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated12));
  // Мутация 13: убрать проверку управляющих символов 0-31
  // (дефект QC 22 Dec 2026 14:30 CET: папка с управляющим символом
  // проходила страж и падала при создании папок с общей причиной).
  const mutated13 = installer.replace(
    "System::Call 'kernel32::GetStringTypeW(i 1, w r8, i 1, *i .r9) i .r4'",
    '; seeded: без проверки управляющих символов',
  );
  assert.notEqual(mutated13, installer, 'seeded-мутация 13 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated13));
  // Мутация 14: маска C1_CNTRL 32 заменена на 0 — бит управляющих
  // никогда не виден, диапазон 0-31 перестал отклоняться.
  const mutated14 = installer.replace('IntOp $9 $9 & 32', 'IntOp $9 $9 & 0');
  assert.notEqual(mutated14, installer, 'seeded-мутация 14 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated14));
  // Мутация 15: убрать надстрочное COM¹ (дефект QC 22 Dec 2026
  // 16:29 CET: E:\COM¹\\Blitz Stats проходила страж с активной
  // «Далее» и падала при создании папок с общей причиной).
  const mutated15 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "COM\u00b9"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "COMX"',
  );
  assert.notEqual(mutated15, installer, 'seeded-мутация 15 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated15));
  // Мутация 16: убрать надстрочное LPT³ — конец списка, не начало.
  const mutated16 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "LPT\u00b3"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "LPTX"',
  );
  assert.notEqual(mutated16, installer, 'seeded-мутация 16 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated16));
  // Мутация 17: убрать CLOCK$ (остаток того же класса: канон
  // JS-валидаторов его знает, установщик — не знал).
  const mutated17 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "CLOCK$$"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '${OrIf} $8 == "CLOCKX"',
  );
  assert.notEqual(mutated17, installer, 'seeded-мутация 17 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated17));
  // Мутация 18: убрать условие пустоты у второй записи
  // PrevRegisteredDir после структурной проверки (дефект QC 22 Dec
  // 2026 17:16 CET: второй живой кандидат перезаписывал первую
  // зарегистрированную папку владельца, маркер уходил во вторую копию).
  const mutated18 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '  ${If} $PrevRegisteredDir == ""\n  ${AndIf} ${FileExists} "$0\\Blitz Stats.exe"\n    StrCpy $PrevRegisteredDir $0\n    StrCpy $PrevRegisteredSource $PrevDirSource\n  ${EndIf}\n  IfFileExists',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '  ${If} ${FileExists} "$0\\Blitz Stats.exe"\n    StrCpy $PrevRegisteredDir $0\n    StrCpy $PrevRegisteredSource $PrevDirSource\n  ${EndIf}\n  IfFileExists',
  );
  assert.notEqual(mutated18, installer, 'seeded-мутация 18 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated18));
  // Мутация 19: первый кандидат прежней папки из HKCU вместо HKLM —
  // приоритет куста владельца потерян, первая запись стала бы чужой.
  const mutated19 = installer.replace(
    'StrCpy $PrevDirSource "HKLM"',
    'StrCpy $PrevDirSource "HKCU"',
  );
  assert.notEqual(mutated19, installer, 'seeded-мутация 19 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated19));
  // Мутация 20: папка под условием пустоты, а куст перезаписывается
  // безусловно вторым кандидатом — сообщение и лог стража назвали бы
  // чужой куст для папки владельца.
  const mutated20 = installer.replace(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '    StrCpy $PrevRegisteredDir $0\n    StrCpy $PrevRegisteredSource $PrevDirSource\n  ${EndIf}\n  IfFileExists',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS дословно
    '    StrCpy $PrevRegisteredDir $0\n  ${EndIf}\n  StrCpy $PrevRegisteredSource $PrevDirSource\n  IfFileExists',
  );
  assert.notEqual(mutated20, installer, 'seeded-мутация 20 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated20));
  // Мутация 21: вернуть механизм побега 2.3.3 — CompareStringOrdinal
  // с литеральным пробелом (тихая установка exit=2, папка не
  // создана, smoke красный на обеих Windows).
  const mutated21 = installer.replace(
    "System::Call 'kernel32::GetStringTypeW(i 1, w r8, i 1, *i .r9) i .r4'",
    'System::Call \'kernel32::CompareStringOrdinal(w r8, i 1, w " ", i 1, i 0) i .r9\'',
  );
  assert.notEqual(mutated21, installer, 'seeded-мутация 21 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated21));
  // Мутация 22: убрать fail-closed предустановку $9=32 — незаписанный
  // результат вызова мог бы пропустить управляющий символ дальше.
  const mutated22 = installer.replace(
    "      StrCpy $9 32\n      System::Call 'kernel32::GetStringTypeW",
    "      System::Call 'kernel32::GetStringTypeW",
  );
  assert.notEqual(mutated22, installer, 'seeded-мутация 22 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated22));
  // Мутация 23: убрать 64 из маски обеих проверок (дефект QC 20:39:
  // явная запись только с удалением детей проходила как доверенная).
  const mutated23 = installer.replaceAll('278 -bor 64 -bor 65536', '278 -bor 65536');
  assert.notEqual(mutated23, installer, 'seeded-мутация 23 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated23));
  // Мутация 24: вернуть пропуск InheritOnly без проверки прав.
  const mutated24 = installer.replace(
    "if (($$sid -eq 'S-1-3-0') -and (([int]$$r.PropagationFlags -band 2) -ne 0)) { continue }",
    'if (([int]$$$$r.PropagationFlags -band 2) -ne 0) { continue }',
  );
  assert.notEqual(mutated24, installer, 'seeded-мутация 24 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated24));
  // Мутация 25: скрипт проверки после ужесточения обратно в папку $3.
  const mutated25 = installer.replace(
    'FileOpen $8 "$PLUGINSDIR\\blitz-harden-verify.ps1" w',
    'FileOpen $8 "$3\\blitz-harden-verify.ps1" w',
  );
  assert.notEqual(mutated25, installer, 'seeded-мутация 25 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated25));
  // Мутация 26: 64 только в одной проверке из двух.
  const mutated26 = installer.replace('278 -bor 64 -bor 65536', '278 -bor 65536');
  assert.notEqual(mutated26, installer, 'seeded-мутация 26 не применилась');
  assert.throws(() => assertInstallDirRepair(mutated26));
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

test('скрипт проверки ACL не пишется в TEMP и удаляется после', () => {
  const nsi = fs.readFileSync(path.join(__dirname, '..', '..', 'installer.nsi'), 'utf8');
  assert.ok(
    !nsi.includes('$TEMP\\blitz-harden-verify.ps1'),
    'предсказуемый скрипт в TEMP запрещён',
  );
  assert.ok(
    nsi.includes('Delete "$PLUGINSDIR\\blitz-harden-verify.ps1"'),
    'скрипт проверки удаляется из папки плагинов',
  );
  assert.ok(
    !nsi.includes('"$3\\blitz-harden-verify.ps1"'),
    'скрипт проверки не пишется в проверяемую папку',
  );
  const seeded = nsi.replace(
    '$PLUGINSDIR\\blitz-harden-verify.ps1',
    '$TEMP\\blitz-harden-verify.ps1',
  );
  assert.ok(seeded.includes('$TEMP\\blitz-harden-verify.ps1'), 'seeded-мутация применилась');
});
