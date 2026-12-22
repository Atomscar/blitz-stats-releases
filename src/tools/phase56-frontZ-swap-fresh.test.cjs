'use strict';
/* Фаза 56 фронт Z: release-build #18 (run 50331008994, version=2.3.0,
 * source=branch) — тихая установка на чистом раннере exit=2. Лог
 * установщика поименно: CheckAppRunning код 0, «Staging готов:
 * C:\Program Files\Blitz Stats.blitz-staging», затем «Отказ
 * установщика: swap в C:\Program Files\Blitz Stats не удался, exit 2».
 * После отказа staging существует, но пустая (диагностика содержимого
 * не напечатала), INSTDIR и backup нет.
 * Диагноз: SetOutPath "$StagingDir" перед File /r меняет не только
 * $OUTDIR, но и текущий каталог процесса NSIS. Windows не
 * переименовывает и не удаляет текущий каталог, поэтому Rename
 * "$StagingDir" "$INSTDIR" падал всегда — при свежей установке в
 * swap_failed (RMDir /r при том же cwd снёс содержимое, но оставил
 * пустую staging: подпись лога #18), при upgrade — в swap_rollback.
 * Тот же класс: RollbackSwap после SetOutPath "$INSTDIR",
 * staging_failed/version-mismatch RMDir staging, унаследованный cwd
 * в чистке остатков и в деинсталляторе, portable RMDir распаковки.
 * Ремонт: выход SetOutPath "$WINDIR" (portable — "$TEMP") из папок
 * swap'а до первого Rename/RMDir каждого места класса, поименные
 * фазы swap в $SwapPhase и в логе отказа, закрытие открытого хэндла
 * маркера при провале FileWrite. Откат upgrade не ослаблен.
 * Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const V = (n) => '$' + '{' + n + '}'; // NSIS-подстановка, не JS-шаблон

const SWAP_PHASES = [
  ['open-backup-marker', 'FileOpen $0 "$INSTDIR\\.blitz-stats-backup" w'],
  ['write-backup-marker', 'FileWrite $0 "Blitz Stats backup '],
  ['rename-instdir-to-backup', 'Rename "$INSTDIR" "$BackupDir"'],
  ['rename-staging-to-instdir', 'Rename "$StagingDir" "$INSTDIR"'],
  ['rename-backup-to-instdir-rollback', 'Rename "$BackupDir" "$INSTDIR"'],
  ['rename-staging-to-instdir-fresh', 'Rename "$StagingDir" "$INSTDIR"'],
];

function sliceBetween(text, from, to, label) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${label}: нет начала ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `${label}: нет конца ${to}`);
  return text.slice(start, end);
}

function checkInstaller(text) {
  assert.ok(text.includes('Var SwapPhase'), 'installer.nsi: нет Var SwapPhase');

  // Корень #18: выход из staging после staging_ready и до ветвления
  // swap'а; без него Rename текущего каталога падает при свежей
  // установке и при upgrade.
  const swap = sliceBetween(
    text,
    'InstallerLogLine fv_staging_ready',
    'InstallerLogLine fv_swap_done',
    'swap',
  );
  const leave = swap.indexOf('SetOutPath "$WINDIR"');
  assert.ok(leave >= 0, 'swap: нет SetOutPath "$WINDIR" — Rename текущего каталога staging упадёт');
  assert.ok(
    leave < swap.indexOf('IfFileExists "$INSTDIR" 0 swap_fresh'),
    'swap: SetOutPath "$WINDIR" не до ветвления свежая/upgrade',
  );
  // Копирование по-прежнему идёт в staging: выход — только перед swap.
  assert.ok(
    text.indexOf('SetOutPath "$StagingDir"') < text.indexOf('InstallerLogLine fv_staging_ready'),
    'installer.nsi: SetOutPath staging не до staging_ready — копирование уехало из staging',
  );

  // Каждая фаза swap называется до своей операции; fresh-фаза — до
  // последнего Rename staging в срезе.
  for (const [phase, op] of SWAP_PHASES) {
    const phaseAt = swap.indexOf(`StrCpy $SwapPhase "${phase}"`);
    assert.ok(phaseAt >= 0, `swap: фаза ${phase} не называется`);
    // Операция ищется после фазы: тот же текст Rename есть в комментарии
    // диагноза перед swap'ом и первым вхождением не является.
    const opAt = swap.indexOf(op, phaseAt);
    assert.ok(opAt > phaseAt, `swap: фаза ${phase} не до операции ${op}`);
  }

  // Свежая ветка: один Rename staging->INSTDIR, backup не трогается.
  const fresh = sliceBetween(swap, 'swap_fresh:', 'swap_failed:', 'swap_fresh');
  assert.equal(
    [...fresh.matchAll(/Rename /g)].length,
    1,
    'swap_fresh: Rename не один — свежая установка трогает лишнее',
  );
  assert.ok(
    fresh.includes('Rename "$StagingDir" "$INSTDIR"'),
    'swap_fresh: нет Rename staging в INSTDIR',
  );
  assert.ok(!fresh.includes('$BackupDir'), 'swap_fresh: свежая установка трогает backup');

  // Откат upgrade не ослаблен: backup возвращается, маркер снимается,
  // staging убирается, отказ называется фазой.
  const rollback = sliceBetween(swap, 'swap_rollback:', 'swap_fresh:', 'swap_rollback');
  for (const token of [
    'Rename "$BackupDir" "$INSTDIR"',
    'Delete "$INSTDIR\\.blitz-stats-backup"',
    'RMDir /r "$StagingDir"',
  ]) {
    assert.ok(rollback.includes(token), `swap_rollback: нет ${token} — откат ослаблен`);
  }
  for (const label of ['fv_swap_failed', 'fv_swap_rollback']) {
    const line = text.split('\n').find((l) => l.includes(`InstallerLogLine ${label} `));
    assert.ok(line, `installer.nsi: нет ${label}`);
    for (const token of ['фаза=$SwapPhase', 'StagingDir=$StagingDir', 'BackupDir=$BackupDir']) {
      assert.ok(line.includes(token), `${label}: в логе нет ${token}`);
    }
  }
  // Открытый хэндл маркера backup закрывается до Delete в swap_failed.
  const failed = sliceBetween(
    swap,
    'swap_failed:',
    'InstallerLogLine fv_swap_failed',
    'swap_failed',
  );
  assert.ok(
    failed.indexOf('FileClose $0') >= 0 &&
      failed.indexOf('FileClose $0') < failed.indexOf('Delete "$INSTDIR\\.blitz-stats-backup"'),
    'swap_failed: хэндл маркера не закрывается до Delete',
  );

  // staging_failed: выход из staging и закрытие хэндла маркера до RMDir,
  // иначе пустая staging без маркера блокирует следующий запуск как чужая.
  const stagingFailed = sliceBetween(
    text,
    'staging_failed:',
    'InstallerLogLine fv_copy_failed',
    'staging_failed',
  );
  assert.ok(
    stagingFailed.includes(`${V('If')} $StagingPhase == "write-staging-marker"`) &&
      stagingFailed.includes(`${V('OrIf')} $StagingPhase == "write-install-marker"`),
    'staging_failed: хэндл маркера не закрывается поименно по фазе',
  );
  assert.ok(
    stagingFailed.indexOf('SetOutPath "$WINDIR"') >= 0 &&
      stagingFailed.indexOf('SetOutPath "$WINDIR"') <
        stagingFailed.indexOf('RMDir /r "$StagingDir"'),
    'staging_failed: SetOutPath "$WINDIR" не до RMDir staging',
  );
  // Несовпадение версии: тот же выход до RMDir staging.
  const mismatch = sliceBetween(
    text,
    `${V('AndIf')} $0 != "${V('VERSION_NUMERIC')}.0"`,
    'MessageBox MB_OK|MB_ICONSTOP "$(MsgVersionMismatch)"',
    'version mismatch',
  );
  assert.ok(
    mismatch.indexOf('SetOutPath "$WINDIR"') >= 0 &&
      mismatch.indexOf('SetOutPath "$WINDIR"') < mismatch.indexOf('RMDir /r "$StagingDir"'),
    'version mismatch: SetOutPath "$WINDIR" не до RMDir staging',
  );

  // RollbackSwap: выход из INSTDIR до первого Rename отката.
  const rollbackFn = sliceBetween(text, 'Function RollbackSwap', 'FunctionEnd', 'RollbackSwap');
  // Кодовый Rename с отступом: слово Rename есть и в комментарии выше.
  assert.ok(
    rollbackFn.indexOf('SetOutPath "$WINDIR"') >= 0 &&
      rollbackFn.indexOf('SetOutPath "$WINDIR"') < rollbackFn.indexOf('\n    Rename '),
    'RollbackSwap: SetOutPath "$WINDIR" не до первого Rename — откат из cwd=INSTDIR упадёт',
  );

  // Чистка остатков staging/backup: унаследованный cwd не внутри них.
  const cleanup = sliceBetween(
    text,
    'StrCpy $BackupDir "$INSTDIR.blitz-backup"',
    'IfFileExists "$StagingDir" 0 staging_absent',
    'pre-cleanup',
  );
  assert.ok(
    cleanup.includes('SetOutPath "$WINDIR"'),
    'pre-cleanup: нет выхода из унаследованного cwd до чистки остатков',
  );

  // Деинсталлятор: выход из унаследованного cwd сразу, до проверок и RMDir.
  const uninstall = sliceBetween(text, 'Section "Uninstall"', 'Call un.IsSafeInstDir', 'Uninstall');
  assert.ok(
    uninstall.includes('SetOutPath "$WINDIR"'),
    'Uninstall: нет SetOutPath "$WINDIR" — RMDir текущего каталога INSTDIR упадёт',
  );
}

function checkPortable(text) {
  const extractFailed = sliceBetween(
    text,
    'extract_failed:',
    'extract_ok:',
    'portable extract_failed',
  );
  assert.ok(
    extractFailed.indexOf('SetOutPath "$TEMP"') >= 0 &&
      extractFailed.indexOf('SetOutPath "$TEMP"') < extractFailed.indexOf('RMDir /r "$INSTDIR"'),
    'portable extract_failed: SetOutPath "$TEMP" не до RMDir распаковки',
  );
  // Последнее вхождение: первое — выбор папки распаковки, срез от него
  // захватил бы SetOutPath из extract_failed и seeded не ловился бы.
  const cleanupStart = text.lastIndexOf('StrCpy $ExtractTry 0');
  assert.ok(cleanupStart >= 0, 'portable cleanup: нет StrCpy $ExtractTry 0');
  const cleanup = text.slice(cleanupStart, text.indexOf('cleanup_retry:', cleanupStart));
  assert.ok(
    cleanup.includes('SetOutPath "$TEMP"'),
    'portable cleanup: нет выхода из cwd=INSTDIR до цикла уборки распаковки',
  );
}

function readInstaller() {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян UTF-8 BOM');
  return raw.toString('utf8');
}

test('фронт Z: swap выходит из staging, фазы поименно, откат цел', () => {
  checkInstaller(readInstaller());
});

test('фронт Z: portable выходит из распаковки перед RMDir', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'portable.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'portable.nsi: потерян UTF-8 BOM');
  checkPortable(raw.toString('utf8'));
});

test('фронт Z seeded: убранный выход из staging перед swap ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    '  SetOutPath "$WINDIR"\n  IfFileExists "$INSTDIR" 0 swap_fresh',
    '  IfFileExists "$INSTDIR" 0 swap_fresh',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /Rename текущего каталога staging/);
});

test('фронт Z seeded: убранная fresh-фаза ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    'StrCpy $SwapPhase "rename-staging-to-instdir-fresh"',
    'StrCpy $SwapPhase ""',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /фаза rename-staging-to-instdir-fresh/);
});

test('фронт Z seeded: убранный выход в RollbackSwap ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('  SetOutPath "$WINDIR"\n  ; Откат также:', '  ; Откат также:');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /RollbackSwap: SetOutPath/);
});

test('фронт Z seeded: ослабленный откат upgrade ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    '    Rename "$BackupDir" "$INSTDIR"\n    IfErrors swap_rollback_backup_kept',
    '    IfErrors swap_rollback_backup_kept',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(
    () => checkInstaller(seeded),
    /откат ослаблен|фаза rename-backup-to-instdir-rollback не до операции/,
  );
});

test('фронт Z seeded: убранный выход в деинсталляторе ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    '  SetOutPath "$WINDIR"\n  !insertmacro InstallerLogLine fv_un_section_start',
    '  !insertmacro InstallerLogLine fv_un_section_start',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /Uninstall: нет SetOutPath/);
});

test('фронт Z seeded: убранный выход portable перед уборкой ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const seeded = text.replace('  SetOutPath "$TEMP"\n  cleanup_retry:', '  cleanup_retry:');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkPortable(seeded), /portable cleanup/);
});
