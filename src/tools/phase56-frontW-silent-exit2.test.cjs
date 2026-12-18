'use strict';
/* Фаза 56 фронт W: release-build #15 (run 50317643292) — installer
 * exit=2 за ~1 с повторно после фронта V, а шаг тихой установки лог
 * установщика ($TEMP\BlitzStats-Setup-*.log) не печатал: поименная
 * причина осталась на раннере. По коду installer.nsi корень на
 * чистом раннере однозначно не доказывается (mutex Global, первая
 * запись в Program Files при не-elevated процессе и прочие ранние
 * Abort поименно разобраны в отчёте фронта W), поэтому класс чинится
 * видимостью: workflow при любом failure шага печатает логи
 * установщика поименно и кандидатов Program Files, стартовая строка
 * лога называет admin/TEMP/PROGRAMFILES64, а fv_copy_failed —
 * поименную фазу staging вместо общего «копирование не удалось».
 * Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

const STAGING_PHASES = [
  'create-staging-dir',
  'open-staging-marker',
  'write-staging-marker',
  'copy-file-r',
  'staging-exe-missing',
  'copy-icon',
  'copy-refresh-taskbar-icon',
  'write-uninstaller',
  'open-install-marker',
  'write-install-marker',
  'readback-install-marker',
];

function checkWorkflow(text) {
  assert.ok(
    text.includes('function Show-SilentInstallDiagnostics'),
    'release-build.yml: нет функции диагностики тихой установки',
  );
  for (const token of [
    '-Filter "BlitzStats-Setup-*.log"',
    'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
    'C:\\Program Files (x86)\\Blitz Stats\\Blitz Stats.exe',
    'Blitz Stats.blitz-staging',
    'Blitz Stats.blitz-backup',
    'WindowsBuiltInRole]::Administrator',
    'лог установщика:',
    'логов BlitzStats-Setup-*.log не найдено',
  ]) {
    assert.ok(text.includes(token), `release-build.yml: в диагностике нет ${token}`);
  }
  // Каждый throw шага тихой установки предваряется диагностикой:
  // причина видна в логе CI, а не только на раннере.
  const step = text.slice(text.indexOf('Тихая установка и деинсталляция'));
  const throws = [
    ...step.matchAll(
      /throw "(installer failed|installed exe not found|uninstaller not found|uninstaller failed|exe remains after uninstall)/g,
    ),
  ];
  assert.equal(
    throws.length,
    5,
    `шаг тихой установки: throw поименно ${throws.length}, ожидалось 5`,
  );
  for (const m of throws) {
    const before = step.slice(Math.max(0, m.index - 200), m.index);
    assert.ok(
      before.includes('Show-SilentInstallDiagnostics'),
      `throw "${m[1]}" без печати лога установщика перед ним`,
    );
  }
}

function checkInstaller(text) {
  assert.ok(
    text.includes("System::Call 'shell32::IsUserAnAdmin() i.r2'"),
    'installer.nsi: admin процесса не определяется для стартовой строки лога',
  );
  for (const label of ['fv_start_silent', 'fv_start_gui']) {
    const line = text.split('\n').find((l) => l.includes(`InstallerLogLine ${label} `));
    assert.ok(line, `installer.nsi: нет стартовой строки ${label}`);
    for (const token of ['admin=$InstallerAdmin', 'TEMP=$TEMP', 'PROGRAMFILES64=$PROGRAMFILES64']) {
      assert.ok(line.includes(token), `${label}: в стартовой строке нет ${token}`);
    }
  }
  for (const phase of STAGING_PHASES) {
    assert.ok(
      text.includes(`StrCpy $StagingPhase "${phase}"`),
      `installer.nsi: фаза staging ${phase} не называется до операции`,
    );
  }
  const failed = text.split('\n').find((l) => l.includes('InstallerLogLine fv_copy_failed '));
  assert.ok(failed, 'installer.nsi: нет fv_copy_failed');
  for (const token of ['фаза=$StagingPhase', 'admin=$InstallerAdmin', 'StagingDir=$StagingDir']) {
    assert.ok(
      failed.includes(token),
      `fv_copy_failed: нет ${token} — причины снова слиты в одну строку`,
    );
  }
  // Фаза create-staging-dir стоит до CreateDirectory: первая запись
  // в Program Files поименно отделена от File /r.
  assert.ok(
    text.indexOf('StrCpy $StagingPhase "create-staging-dir"') <
      text.indexOf('CreateDirectory "$StagingDir"'),
    'installer.nsi: фаза create-staging-dir не до CreateDirectory',
  );
  assert.ok(
    text.indexOf('StrCpy $StagingPhase "copy-file-r"') <
      text.indexOf('File /r /x .blitz-stats-install'),
    'installer.nsi: фаза copy-file-r не до File /r',
  );
}

test('фронт W: workflow печатает лог установщика при failure', () => {
  const text = fs.readFileSync(
    path.join(ROOT, '.github', 'workflows', 'release-build.yml'),
    'utf8',
  );
  checkWorkflow(text);
});

test('фронт W: installer называет admin и фазу staging в логе', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян UTF-8 BOM');
  checkInstaller(raw.toString('utf8'));
});

test('фронт W seeded: убранная печать лога перед throw ловится', () => {
  const text = fs.readFileSync(
    path.join(ROOT, '.github', 'workflows', 'release-build.yml'),
    'utf8',
  );
  const seeded = text.replace(
    'Show-SilentInstallDiagnostics "installer exit=$($proc.ExitCode)"',
    'Write-Host "installer exit=$($proc.ExitCode)"',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkWorkflow(seeded), /без печати лога установщика/);
});

test('фронт W seeded: убранный фильтр логов установщика ловится', () => {
  const text = fs.readFileSync(
    path.join(ROOT, '.github', 'workflows', 'release-build.yml'),
    'utf8',
  );
  const seeded = text.replace('-Filter "BlitzStats-Setup-*.log"', '-Filter "BlitzStats-*.txt"');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkWorkflow(seeded), /в диагностике нет/);
});

test('фронт W seeded: убранная фаза create-staging-dir ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    'StrCpy $StagingPhase "create-staging-dir"',
    'StrCpy $StagingPhase ""',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /фаза staging create-staging-dir/);
});

test('фронт W seeded: убранный admin из стартовой строки ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace('admin=$InstallerAdmin, TEMP=$TEMP', 'TEMP=$TEMP');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /admin=\$InstallerAdmin/);
});
