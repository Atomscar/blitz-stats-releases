// mutex-owner232.test.cjs — П22MX232 (контроль качества 06:46 CET
// 23 Dec 2026): предсказуемое имя Global-мьютекса установщика любой
// локальный процесс мог занять заранее и навсегда заблокировать
// установку, тихое обновление и удаление, а сообщение «дождитесь и
// запустите снова» врало. Ремонт: владелец существующего мьютекса
// проверяется поименно (Administrators, SYSTEM или текущий
// пользователь установщика); чужой держатель не абортит, а ведёт к
// запасному имени, исчерпание имён — честное сообщение о чужом
// держателе. Переносная копия после ожидания не абортит навсегда:
// папка распаковки свежая на каждый запуск, запуск продолжается без
// замка с записью в лог.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');

function checkMutexOwner(installer, portable) {
  const problems = [];
  const macroStart = installer.indexOf('!macro AcquireInstallerMutex');
  const macroEnd = installer.indexOf('!macroend', macroStart);
  const macro =
    macroStart >= 0 && macroEnd > macroStart ? installer.slice(macroStart, macroEnd) : '';
  if (!macro) problems.push('макрос AcquireInstallerMutex не найден');
  // Владелец существующего объекта читается поименно.
  if (!macro.includes('advapi32::GetSecurityInfo')) {
    problems.push('владелец мьютекса не читается (GetSecurityInfo)');
  }
  if (!/IsWellKnownSid\(p \$[A-Za-z]+, i 26\)/.test(macro)) {
    problems.push('владелец Administrators (26) не проверяется');
  }
  if (!/IsWellKnownSid\(p \$[A-Za-z]+, i 22\)/.test(macro)) {
    problems.push('владелец SYSTEM (22) не проверяется');
  }
  if (!macro.includes('advapi32::EqualSid')) {
    problems.push('владелец = текущий пользователь не проверяется (EqualSid)');
  }
  // Чужой держатель ведёт к запасному имени, а не к вечному отказу.
  if (!macro.includes('BlitzStats-Setup-SingleInstance-$InstallerMutexTry')) {
    problems.push('запасного имени мьютекса нет');
  }
  if (!/\$InstallerMutexTry > 7/.test(macro)) {
    problems.push('предела запасных имён нет');
  }
  if (!macro.includes('MsgSetupMutexSquatted')) {
    problems.push('честного сообщения о чужом держателе нет');
  }
  // ERROR_ACCESS_DENIED от чужого DACL — тот же класс захвата имени.
  if (!/\$0 == 5/.test(macro)) {
    problems.push('ERROR_ACCESS_DENIED (5) не ведёт к запасному имени');
  }
  // Доверенный держатель по-прежнему абортит с кодом 2.
  if (!macro.includes('MsgSetupRunning') || !macro.includes('SetErrorLevel 2')) {
    problems.push('отказ при доверенном держателе потерян');
  }
  for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN']) {
    if (!installer.includes(`LangString MsgSetupMutexSquatted ${'$'}{${lang}}`)) {
      problems.push(`MsgSetupMutexSquatted нет на ${lang}`);
    }
  }
  // Переносная копия: ожидание не заканчивается вечным Abort.
  if (!portable.includes('fv_portable_mutex_timeout')) {
    problems.push('portable: нет записи о продолжении без замка после ожидания');
  }
  const busyAt = portable.indexOf('MsgPortableExtractBusy');
  const busyBlock = busyAt >= 0 ? portable.slice(busyAt, busyAt + 400) : '';
  if (/MessageBox[\s\S]{0,200}Abort/.test(busyBlock)) {
    problems.push('portable: ожидание мьютекса по-прежнему кончается Abort');
  }
  return problems;
}

test('П22MX232: владелец мьютекса установщика проверяется, чужой держатель не блокирует навсегда', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  assert.deepEqual(checkMutexOwner(installer, portable), []);
});

test('П22MX232 seeded: снятие проверки владельца и запасного имени краснеет поименно', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const noOwner = installer.replaceAll('advapi32::GetSecurityInfo', 'advapi32::SeededRemoved');
  assert.ok(
    checkMutexOwner(noOwner, portable).some((p) => p.includes('GetSecurityInfo')),
    'seeded снятие GetSecurityInfo не покраснело',
  );
  const noFallback = installer.replaceAll(
    'BlitzStats-Setup-SingleInstance-$InstallerMutexTry',
    'BlitzStats-Setup-SingleInstance',
  );
  assert.ok(
    checkMutexOwner(noFallback, portable).some((p) => p.includes('запасного имени')),
    'seeded снятие запасного имени не покраснело',
  );
  const portableAbort = portable.replace('fv_portable_mutex_timeout', 'fv_portable_seeded_removed');
  assert.ok(
    checkMutexOwner(installer, portableAbort).some((p) => p.includes('portable')),
    'seeded снятие продолжения portable не покраснело',
  );
});
