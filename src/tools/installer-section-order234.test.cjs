'use strict';
/* П24SO234 (QC 05:44 CET 24 Dec 2026): порядок шагов секции установщика.
 * Структурная валидация папки стояла после очистки отложенных удалений
 * (запись HKLM PendingFileRenameOperations) и проверки места: явная
 * недопустимая папка из командной строки сначала получала побочный
 * эффект отмены отложенных удалений под ней или чужую причину нехватки
 * места, и только потом настоящий отказ. Пустой результат DriveSpace в
 * установщике и переносной сборке молча пропускал проверку места.
 * Ремонт: валидация первым шагом секции после GuardSilentMove, до
 * GuardPendingDeletes и DriveSpace, на всех путях входа в секцию;
 * пустой DriveSpace — поименная строка лога и названное решение
 * продолжать. Полный проход класса: деинсталлятор валидирует папку до
 * проверки отложенных удалений, маркера и любых удалений. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const L = (n) => '$' + '{' + n + '}'; // NSIS ${...} без ложного template-placeholder
const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');

function sectionOf(text, name) {
  const start = text.indexOf(`Section "${name}"`);
  assert.ok(start >= 0, `секция ${name} не найдена`);
  const end = text.indexOf('SectionEnd', start);
  assert.ok(end > start, `конец секции ${name} не найден`);
  return text.slice(start, end);
}

function assertOrder(section, steps, label) {
  let prev = -1;
  let prevName = 'начало секции';
  for (const step of steps) {
    const at = section.indexOf(step);
    assert.ok(at >= 0, `${label}: шаг «${step}» не найден`);
    assert.ok(at > prev, `${label}: шаг «${step}» стоит до «${prevName}», порядок секции нарушен`);
    prev = at;
    prevName = step;
  }
}

// Пустой DriveSpace: ветка ${Else} сразу за проверкой порога несёт
// поименную строку лога о неизвестном месте и решение продолжать,
// без Abort внутри ветки.
function assertUnknownSpace(text, driveCall, logLabel, label) {
  const at = text.indexOf(driveCall);
  assert.ok(at >= 0, `${label}: вызов DriveSpace не найден`);
  const block = text.slice(at, at + 1600);
  const elseAt = block.indexOf(L('Else'));
  assert.ok(elseAt >= 0, `${label}: пустой DriveSpace без ветки Else молча пропускается`);
  const elseBlock = block.slice(elseAt, block.indexOf(L('EndIf'), elseAt));
  assert.ok(
    elseBlock.includes(`InstallerLogLine ${logLabel} `),
    `${label}: пустой DriveSpace без поименной строки ${logLabel}`,
  );
  assert.ok(
    elseBlock.includes('место считается неизвестным'),
    `${label}: неизвестное место не названо неизвестным поименно`,
  );
  assert.ok(
    elseBlock.includes('продолжается'),
    `${label}: решение продолжать при неизвестном месте не названо`,
  );
  assert.ok(!elseBlock.includes('Abort'), `${label}: ветка неизвестного места прерывает работу`);
}

function checkInstaller(text) {
  const section = sectionOf(text, 'Install');
  // Валидация папки ровно одна в секции и первым шагом после стража
  // тихого переезда: до очистки отложенных удалений (единственный
  // clean-вызов PendingFileRenameOperations) и до проверки места,
  // поэтому отказ по недопустимой папке реестр отложенных удалений
  // не меняет и чужую причину нехватки места не получает.
  assert.equal(
    (section.match(/Call IsSafeInstDirStructural/g) || []).length,
    1,
    'installer: структурная валидация секции не ровно одна',
  );
  assertOrder(
    section,
    [
      'Call GuardSilentMove',
      'Call IsSafeInstDirStructural',
      'InstallerLogLine fv_safe_dir ',
      'Call GuardPendingDeletes',
      L('DriveSpace') + ' "$INSTDIR" "/D=F /S=K" $0',
      'File /r',
    ],
    'installer секция Install',
  );
  // Каноническая папка пишется обратно до шагов, которым папка нужна
  // доверенной; CheckSystemPF по-прежнему получает кандидат из $0.
  const validateAt = section.indexOf('Call IsSafeInstDirStructural');
  const writeBackAt = section.indexOf('StrCpy $INSTDIR $0', validateAt);
  assert.ok(
    writeBackAt > validateAt && writeBackAt < section.indexOf('Call GuardPendingDeletes'),
    'installer: канонический INSTDIR не записан обратно до очистки отложенных удалений',
  );
  assert.ok(
    section.includes('StrCpy $0 $INSTDIR\n  Call CheckSystemPF'),
    'installer: CheckSystemPF без кандидата в $0 после переноса валидации',
  );
  // Отказ валидации сохраняет OTA-перезапуск прежней копии и код 2.
  const refuse = section.slice(validateAt, section.indexOf('Call GuardPendingDeletes'));
  assert.ok(refuse.includes('Call RelaunchPrevCopy'), 'installer: отказ папки без OTA-перезапуска');
  assert.ok(refuse.includes('SetErrorLevel 2'), 'installer: отказ папки без кода выхода 2');
  assertUnknownSpace(
    text,
    L('DriveSpace') + ' "$INSTDIR" "/D=F /S=K" $0',
    'fv_space_unknown',
    'installer',
  );
  // Деинсталлятор тем же классом: валидация папки до проверки
  // отложенных удалений, маркера, вопроса о данных и любых удалений.
  const uninstall = sectionOf(text, 'Uninstall');
  assertOrder(
    uninstall,
    ['Call un.IsSafeInstDir', 'InstallerLogLine fv_un_bad_dir ', 'Call un.PendingDeleteForInstDir'],
    'installer секция Uninstall',
  );
  const unValidateAt = uninstall.indexOf('Call un.IsSafeInstDir');
  for (const step of ['Delete /REBOOTOK', 'DeleteRegKey', 'RMDir']) {
    // Только настоящая инструкция в начале строки, не слово в комментарии.
    const m = new RegExp(`^\\s*${step.replace('/', '\\/')}\\b`, 'm').exec(uninstall);
    const at = m ? m.index : -1;
    assert.ok(at === -1 || at > unValidateAt, `installer Uninstall: «${step}» до валидации папки`);
  }
}

function checkPortable(text) {
  assertUnknownSpace(
    text,
    L('DriveSpace') + ' "$TEMP" "/D=F /S=K" $0',
    'fv_portable_space_unknown',
    'portable',
  );
  const section = sectionOf(text, 'Run');
  assertOrder(
    section,
    [
      L('DriveSpace') + ' "$TEMP" "/D=F /S=K" $0',
      'InstallerLogLine fv_portable_space_unknown ',
      'File /r',
    ],
    'portable секция Run',
  );
}

test('П24SO234 порядок секции: валидация папки до очистки отложенных удалений и места', () => {
  checkInstaller(installer);
  checkPortable(portable);
});

test('П24SO234 seeded: очистка до валидации и молчаливый пустой DriveSpace краснеют поименно', () => {
  // Мутация порядка: GuardPendingDeletes перед валидацией именно в
  // секции Install (первый Call GuardSilentMove в файле — в .onInit).
  const sectionAt = installer.indexOf('Section "Install"');
  const swapped =
    installer.slice(0, sectionAt) +
    installer
      .slice(sectionAt)
      .replace('Call GuardSilentMove', 'Call GuardSilentMove\n  Call GuardPendingDeletes');
  assert.notEqual(swapped, installer, 'seeded-мутация порядка не применилась');
  assert.throws(
    () => checkInstaller(swapped),
    /порядок секции нарушен|не ровно одна/,
    'seeded очистка до валидации не покраснела поименно',
  );
  // Мутация неизвестного места: убрана поименная строка установщика.
  const silentInstaller = installer.replace('InstallerLogLine fv_space_unknown ', 'DetailPrint ');
  assert.notEqual(silentInstaller, installer, 'seeded-мутация лога места не применилась');
  assert.throws(
    () => checkInstaller(silentInstaller),
    /fv_space_unknown/,
    'seeded молчаливый пустой DriveSpace установщика не покраснел поименно',
  );
  // Мутация неизвестного места переносной сборки.
  const silentPortable = portable.replace(
    'InstallerLogLine fv_portable_space_unknown ',
    'DetailPrint ',
  );
  assert.notEqual(silentPortable, portable, 'seeded-мутация лога portable не применилась');
  assert.throws(
    () => checkPortable(silentPortable),
    /fv_portable_space_unknown/,
    'seeded молчаливый пустой DriveSpace portable не покраснел поименно',
  );
});
