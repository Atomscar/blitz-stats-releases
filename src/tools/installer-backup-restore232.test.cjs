'use strict';
/* Восстановление backup при существующей папке без exe (P2 контроля
 * качества 22 Dec 2026 08:46 CET): ветка восстановления срабатывала
 * по отсутствию exe, но не проверяла отсутствие самой папки
 * установки. Rename backup на существующую папку Windows не
 * выполняет, обещанный повторный запуск детерминированно повторял
 * тот же отказ — восстановление зацикливалось навсегда.
 * Ремонт: пустая папка убирается RMDir без /r, доказанно наша
 * неполная (маркер) уезжает в incomplete с возвратом файлов
 * пользователя, чужая непустая не трогается и отказ называет её
 * препятствием тремя языками. RollbackSwap без папки установки и
 * деинсталлятор incomplete — тот же класс. Seeded-структура. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const L = (n) => '$' + '{' + n + '}';
const LANGS = [L('LANG_RUSSIAN'), L('LANG_ENGLISH'), L('LANG_UKRAINIAN')];

function sliceBetween(text, from, to, label) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${label}: нет начала ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `${label}: нет конца ${to}`);
  return text.slice(start, end);
}

function checkInstaller(text) {
  for (const lang of LANGS) {
    const line = text
      .split('\n')
      .find((l) => l.startsWith(`LangString MsgBackupRestoreBlocked ${lang} `));
    assert.ok(line, `MsgBackupRestoreBlocked ${lang}: нет сообщения`);
    assert.ok(line.includes('$BackupDir'), `MsgBackupRestoreBlocked ${lang}: нет $BackupDir`);
    assert.ok(line.includes('$INSTDIR'), `MsgBackupRestoreBlocked ${lang}: препятствие не названо`);
  }
  const restore = sliceBetween(
    text,
    'IfFileExists "$INSTDIR\\Blitz Stats.exe" backup_stale',
    'backup_stale:',
    'backup restore',
  );
  // Существующая папка без exe различается поименно до Rename backup.
  assert.ok(
    restore.includes('IfFileExists "$INSTDIR" 0 backup_restore_rename'),
    'restore: отсутствие папки установки не различается',
  );
  assert.ok(
    restore.includes('RMDir "$INSTDIR"'),
    'restore: пустая папка установки не убирается RMDir без /r',
  );
  assert.ok(
    !restore.includes('RMDir /r "$INSTDIR"'),
    'restore: папка установки удаляется рекурсивно без доказательства',
  );
  assert.ok(
    restore.includes('"$INSTDIR\\.blitz-stats-install"'),
    'restore: неполная папка не доказывается маркером установки',
  );
  assert.ok(
    restore.includes('Rename "$INSTDIR" "$IncompleteDir"'),
    'restore: наша неполная папка не уезжает в incomplete',
  );
  assert.ok(
    restore.includes('Goto backup_restore_blocked'),
    'restore: чужая непустая папка не ведёт в поименный отказ',
  );
  assert.ok(
    restore.includes('Call MoveBackExtras'),
    'restore: файлы пользователя из incomplete не возвращаются',
  );
  const blocked = sliceBetween(text, 'backup_restore_blocked:', 'backup_absent:', 'blocked');
  assert.ok(blocked.includes('$(MsgBackupRestoreBlocked)'), 'blocked: нет сообщения');
  assert.ok(blocked.includes('fv_backup_restore_blocked'), 'blocked: нет поименного лога');
  assert.ok(
    blocked.includes('мешает существующая папка $INSTDIR'),
    'blocked: лог не называет препятствие',
  );
  // RollbackSwap: папки установки может не быть.
  const rollback = sliceBetween(text, 'Function RollbackSwap', 'FunctionEnd', 'RollbackSwap');
  assert.ok(
    rollback.includes('IfFileExists "$INSTDIR" 0 rollback_backup_only'),
    'RollbackSwap: отсутствие папки установки при backup не различается',
  );
  assert.ok(
    rollback.includes('rollback_no_backup_absent'),
    'RollbackSwap: нет ветки нет backup и нет папки',
  );
  // Swap-откат: пустая папка не мешает возврату backup.
  const swap = sliceBetween(text, 'swap_rollback:', 'swap_rollback_backup_kept:', 'swap');
  assert.ok(swap.includes('RMDir "$INSTDIR"'), 'swap rollback: пустая папка не убирается');
  // Деинсталлятор: incomplete только по маркеру и с вопросом.
  const un = sliceBetween(text, 'un_backup_done:', 'un_incomplete_done:', 'uninstaller');
  assert.ok(
    un.includes('"$IncompleteDir\\.blitz-stats-install"'),
    'uninstaller: incomplete не доказывается маркером',
  );
  assert.ok(un.includes('MsgDeleteBackup'), 'uninstaller: incomplete удаляется без вопроса');
}

function readInstaller() {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян BOM');
  return raw.toString('utf8');
}

test('П22BKP232: восстановление backup не зацикливается на папке без exe', () => {
  checkInstaller(readInstaller());
});

test('П22BKP232 seeded: убранный RMDir пустой папки ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('        RMDir "$INSTDIR"\n', '');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /пустая папка/);
});

test('П22BKP232 seeded: рекурсивное удаление папки установки ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('        RMDir "$INSTDIR"\n', '        RMDir /r "$INSTDIR"\n');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /рекурсивно|пустая папка/);
});

test('П22BKP232 seeded: убранный маркер неполной папки ловится', () => {
  const text = readInstaller();
  const seeded = text.replaceAll('"$INSTDIR\\.blitz-stats-install"', '"$INSTDIR\\whatever"');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /маркером установки/);
});

test('П22BKP232 seeded: отказ без названного препятствия ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('$(MsgBackupRestoreBlocked)', '$(MsgBackupRestoreFailed)');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /нет сообщения/);
});

test('П22BKP232 seeded: RollbackSwap без ветки отсутствующей папки ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    'IfFileExists "$INSTDIR" 0 rollback_backup_only',
    'IfFileExists "$INSTDIR" 0 rollback_failed',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /отсутствие папки установки при backup/);
});
