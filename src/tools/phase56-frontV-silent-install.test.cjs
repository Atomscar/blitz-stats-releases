'use strict';
/* Фаза 56 фронт V: release-build #14 (run 50313298928) — installer
 * exit=2 за ~1 с при тихой установке на чистом раннере. Диагноз:
 * установщик запущен промежуточным процессом из PowerShell 7 (шаг
 * CI под pwsh), дочерний Windows PowerShell 5.1 наследовал
 * PSModulePath PowerShell 7, автозагрузка встроенных модулей 5.1
 * ломалась (CommandNotFound), проверка запущенного приложения
 * падала с общим кодом PowerShell 1, а протокол проверки читал 1
 * как «эта копия запущена» — тихий Abort (MessageBox /SD IDCANCEL).
 * Класс шире одной проверки: fallback tasklist и ACL отдавали
 * результат через exit внутри job, который Receive-Job не
 * возвращает (внешний exit получал null, ACL фактически
 * пропускался), а причины Abort в логе установщика не было.
 * Ремонт: PSModulePath закреплён на системных модулях 5.1,
 * WinPSModulePath убран, протокол проверок 10/20/0 (общий 1
 * PowerShell запуском не считается), результат job — значение,
 * каждая ветка отказа перед Abort называет себя в логе поименно.
 * Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function fnBody(text, name) {
  const start = text.indexOf(`Function ${name}\n`);
  assert.ok(start >= 0, `нет Function ${name}`);
  const end = text.indexOf('\nFunctionEnd', start);
  assert.ok(end > start, `нет FunctionEnd у ${name}`);
  return text.slice(start, end);
}

function checkDiagnosticsInit(text, name) {
  const macro = text.slice(
    text.indexOf('!macro InitInstallerDiagnostics'),
    text.indexOf('!macroend', text.indexOf('!macro InitInstallerDiagnostics')),
  );
  assert.ok(
    macro.includes(
      'SetEnvironmentVariableW(w "PSModulePath", w "$WINDIR\\System32\\WindowsPowerShell\\v1.0\\Modules")',
    ),
    `${name}: PSModulePath не закреплён на системных модулях 5.1`,
  );
  assert.ok(
    macro.includes('SetEnvironmentVariableW(w "WinPSModulePath", p 0)'),
    `${name}: WinPSModulePath pwsh не убран`,
  );
}

function checkNoUnguardedJobExit(name, text) {
  assert.ok(
    !text.includes('exit (Receive-Job'),
    `${name}: exit (Receive-Job) без guard null/ошибки job вернулся`,
  );
  for (const line of text.split('\n')) {
    if (!line.includes('nsExec::ExecToStack')) continue;
    const jobPart = line.split('}; if (Wait-Job')[0];
    assert.ok(
      !/\bexit [12]\b/.test(jobPart),
      `${name}: exit внутри job вместо значения (Receive-Job его не вернёт): ${line.slice(0, 80)}`,
    );
  }
}

function checkInstaller(text) {
  checkDiagnosticsInit(text, 'installer.nsi');
  checkNoUnguardedJobExit('installer.nsi', text);
  for (const fn of ['.onInit', 'un.onInit']) {
    const body = fnBody(text, fn);
    assert.ok(
      body.trimStart().startsWith(`Function ${fn}\n  !insertmacro AcquireInstallerMutex`),
      `${fn}: mutex не первое (ПSKILL2)`,
    );
  }
  const mutexMacro = text.slice(
    text.indexOf('!macro AcquireInstallerMutex'),
    text.indexOf('!macroend', text.indexOf('!macro AcquireInstallerMutex')),
  );
  assert.ok(
    mutexMacro.indexOf('!insertmacro InitInstallerDiagnostics') <
      mutexMacro.indexOf('kernel32::CreateMutexW'),
    'диагностика не до CreateMutexW: отказ по mutex не попадёт в лог',
  );
  // ACL: скрипт .ps1 файлом (2.3.3: -Command >1024 обрезался
  // NSIS_MAX_STRLEN), коды exit 10/20/0, отказ fail-closed с логом.
  const acl = text.slice(
    text.indexOf('!macro AclCheckDir'),
    text.indexOf('!macroend', text.indexOf('!macro AclCheckDir')),
  );
  for (const code of ['exit 10', 'exit 20', 'exit 0']) {
    assert.ok(acl.includes(code), `AclCheckDir: нет ${code}`);
  }
  assert.ok(acl.includes('_acl_deny'), 'AclCheckDir: отказ ACL без лога поименно');
  // Проверка запущенного приложения: протокол 10/20/0 в обеих копиях.
  for (const fn of ['CheckAppRunning', 'un.CheckAppRunning']) {
    const body = fnBody(text, fn);
    for (const token of ['{10}', '{20}', '{0}', 'return 20', 'return 0', '$0 == 10']) {
      assert.ok(body.includes(token), `${fn}: нет протокола ${token}`);
    }
    assert.ok(
      !/\$0 (==|!=) 1\b/.test(body),
      `${fn}: общий код PowerShell 1 снова читается как «запущено»`,
    );
    assert.ok(body.includes('_primary'), `${fn}: код PowerShell не пишется в лог`);
    assert.ok(body.includes('_fallback'), `${fn}: код fallback не пишется в лог`);
  }
  // Каждый Abort отказа назван в логе поименно; без лога допустимы
  // только пропуск страницы и валидация папки (не отказ установки).
  const lines = text.split('\n');
  let context = '';
  let failures = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fn = line.match(/^Function (\S+)/);
    if (fn) context = fn[1];
    if (/^Section /.test(line)) context = line.trim();
    if (line.trim() !== 'Abort') continue;
    if (['DesktopShortcutPageCreate', 'SkipDirPage', '.onVerifyInstDir'].includes(context)) {
      continue;
    }
    failures++;
    let logged = false;
    for (let j = i - 1; j >= Math.max(0, i - 8); j--) {
      if (lines[j].trim() === 'Abort') break;
      if (lines[j].includes('!insertmacro InstallerLogLine')) {
        logged = true;
        break;
      }
    }
    assert.ok(
      logged,
      `installer.nsi:${i + 1}: Abort отказа (${context}) без поименной причины в логе`,
    );
  }
  assert.ok(failures >= 21, `installer.nsi: веток отказа с логом ${failures}, ожидалось >= 21`);
}

function checkPortable(text) {
  checkDiagnosticsInit(text, 'portable.nsi');
  checkNoUnguardedJobExit('portable.nsi', text);
  assert.ok(
    fnBody(text, '.onInit').includes('!insertmacro InitInstallerDiagnostics'),
    'portable .onInit: нет диагностики PowerShell',
  );
  for (const token of ['return 10', 'return 20', 'return 0', '$0 == 10', '$1 == 10']) {
    assert.ok(text.includes(token), `portable.nsi: нет протокола ${token}`);
  }
  assert.ok(
    !/\$[01] (==|!=) 1\b/.test(text),
    'portable.nsi: общий код PowerShell 1 снова читается как «запущено»',
  );
  assert.ok(text.includes('fv_portable_check_error'), 'portable: отказ проверки без лога');
}

for (const [name, check] of [
  ['installer.nsi', checkInstaller],
  ['portable.nsi', checkPortable],
]) {
  test(`фронт V: ${name} протокол PowerShell и лог отказов`, () => {
    const raw = fs.readFileSync(path.join(ROOT, name));
    assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${name}: потерян UTF-8 BOM`);
    check(raw.toString('utf8'));
  });
}

test('фронт V seeded: убранный пин PSModulePath ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    'SetEnvironmentVariableW(w "PSModulePath", w "$WINDIR\\System32\\WindowsPowerShell\\v1.0\\Modules")',
    'SetEnvironmentVariableW(w "PSModulePath", p 0)',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /PSModulePath не закреплён/);
});

test('фронт V seeded: протокол {1} вместо {10} ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace('}) {10} elseif', '}) {1} elseif');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /нет протокола \{10\}/);
});

test('фронт V seeded: ACL exit 1 вместо exit 10 ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replaceAll('{ exit 10 }', '{ exit 1 }');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /AclCheckDir: нет exit 10/);
});

test('фронт V seeded: Abort без поименной причины в логе ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(/.*!insertmacro InstallerLogLine fv_running .*\n/, '');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /без поименной причины в логе/);
});

test('фронт V seeded: portable exit 1 внутри job ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const seeded = text.replace('if ($$p) { return 10 }', 'if ($$p) { exit 1 }');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkPortable(seeded), /exit внутри job/);
});
