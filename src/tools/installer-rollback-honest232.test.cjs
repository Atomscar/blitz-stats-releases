'use strict';
/* Честный откат установщика 2.3.2 (контроль качества 22 Dec 2026):
 * переименование staging не удалось и возврат backup тоже не удался,
 * а лог всё равно писал «прежняя папка возвращена из backup»,
 * покупатель видел общее «копирование не удалось», папки установки
 * не было, прежняя версия лежала в backup, и нигде не было сказано,
 * что восстановление — повторный запуск установщика.
 * Ремонт класса: лог и сообщение честны и поименны на каждом пути
 * отката — swap (возвращена / сохранена в backup), swap_failed
 * (прежняя не перемещалась / свежая папка не создана), восстановление
 * backup при повторном запуске (не «чужая папка») и RollbackSwap
 * после swap (backup-restored / backup-kept / no-backup-removed /
 * failed-*). Сообщения — RU/EN/UK, с путём прежней версии и
 * действием покупателя. Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

const MESSAGES = [
  'MsgPrevRestored',
  'MsgSwapRollbackBackupKept',
  'MsgBackupRestoreFailed',
  'MsgSwapFailedPrevKept',
  'MsgSwapFailedFresh',
  'MsgRollbackBackupKept',
  'MsgRollbackNoBackup',
  'MsgRollbackFailed',
];
const L = (n) => '$' + '{' + n + '}'; // NSIS-подстановка, не JS-шаблон
const LANGS = [L('LANG_RUSSIAN'), L('LANG_ENGLISH'), L('LANG_UKRAINIAN')];
const RERUN = {
  [L('LANG_RUSSIAN')]: 'установщик ещё раз',
  [L('LANG_ENGLISH')]: 'setup again',
  [L('LANG_UKRAINIAN')]: 'встановлювач ще раз',
};

function sliceBetween(text, from, to, label) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${label}: нет начала ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `${label}: нет конца ${to}`);
  return text.slice(start, end);
}

function langLine(text, name, lang) {
  const line = text.split('\n').find((l) => l.startsWith(`LangString ${name} ${lang} `));
  assert.ok(line, `installer.nsi: нет ${name} ${lang}`);
  return line;
}

function checkInstaller(text) {
  // Каждое сообщение отката — тремя языками.
  for (const name of MESSAGES) {
    for (const lang of LANGS) langLine(text, name, lang);
  }
  // Главный путь: покупатель видит, где прежняя версия ($BackupDir),
  // что папки установки нет и что повторный запуск её вернёт.
  for (const lang of LANGS) {
    const kept = langLine(text, 'MsgSwapRollbackBackupKept', lang);
    assert.ok(kept.includes('$BackupDir'), `MsgSwapRollbackBackupKept ${lang}: нет $BackupDir`);
    assert.ok(kept.includes('$INSTDIR'), `MsgSwapRollbackBackupKept ${lang}: нет $INSTDIR`);
    assert.ok(
      kept.includes(RERUN[lang]),
      `MsgSwapRollbackBackupKept ${lang}: нет повторного запуска установщика`,
    );
    const restore = langLine(text, 'MsgBackupRestoreFailed', lang);
    assert.ok(restore.includes('$BackupDir'), `MsgBackupRestoreFailed ${lang}: нет $BackupDir`);
    assert.ok(
      restore.includes(RERUN[lang]),
      `MsgBackupRestoreFailed ${lang}: нет повторного запуска установщика`,
    );
  }

  // Swap-откат: возвращённая и сохранённая в backup ветки разведены,
  // общего MsgCopyFailed в swap больше нет, старого сливающего
  // лейбла swap_rollback_keep_backup не осталось.
  assert.ok(
    !text.includes('swap_rollback_keep_backup'),
    'installer.nsi: остался сливающий лейбл swap_rollback_keep_backup',
  );
  const swap = sliceBetween(text, 'swap_rollback:', 'InstallerLogLine fv_swap_done', 'swap');
  assert.ok(!swap.includes('MsgCopyFailed'), 'swap: общее MsgCopyFailed вместо поименного итога');
  const restored = sliceBetween(swap, 'swap_rollback:', 'swap_rollback_backup_kept:', 'restored');
  assert.ok(
    restored.includes('IfErrors swap_rollback_backup_kept'),
    'swap: провал возврата backup не ведёт в backup-kept ветку',
  );
  assert.ok(
    restored.includes('$(MsgPrevRestored)'),
    'swap restored: сообщение не называет возврат прежней версии',
  );
  assert.ok(
    restored.includes('прежняя папка возвращена из backup в $INSTDIR'),
    'swap restored: лог не называет возврат прежней папки',
  );
  const kept = sliceBetween(swap, 'swap_rollback_backup_kept:', 'swap_fresh:', 'backup-kept');
  assert.ok(
    kept.includes('$(MsgSwapRollbackBackupKept)'),
    'swap backup-kept: покупатель не видит, где прежняя версия',
  );
  assert.ok(
    kept.includes('InstallerLogLine fv_swap_rollback_backup_kept'),
    'swap backup-kept: нет поименного лога',
  );
  assert.ok(
    kept.includes('прежняя папка НЕ возвращена'),
    'swap backup-kept: лог не говорит, что папка НЕ возвращена',
  );
  assert.ok(
    !kept.includes('прежняя папка возвращена из backup'),
    'swap backup-kept: лог врёт, что прежняя папка возвращена',
  );
  assert.ok(
    kept.includes('сохранена в $BackupDir'),
    'swap backup-kept: лог не называет $BackupDir',
  );
  assert.ok(
    kept.includes('восстановление — повторный запуск установщика'),
    'swap backup-kept: лог не называет восстановление повторным запуском',
  );

  // swap_failed: прежняя не перемещалась (upgrade) и папка не создана
  // (свежая) — поименно, а не общим копированием.
  const failed = swap.slice(swap.indexOf('swap_failed:'));
  assert.ok(
    failed.includes('$(MsgSwapFailedPrevKept)'),
    'swap_failed: нет сообщения прежняя сохранена',
  );
  assert.ok(
    failed.includes('прежняя папка не перемещалась и сохранена в $INSTDIR'),
    'swap_failed: лог не называет сохранённую прежнюю папку',
  );
  assert.ok(
    failed.includes('$(MsgSwapFailedFresh)'),
    'swap_failed: нет сообщения свежей установки',
  );
  assert.ok(
    failed.includes('InstallerLogLine fv_swap_failed_fresh'),
    'swap_failed: нет поименного лога свежей установки',
  );

  // Восстановление backup при повторном запуске: провал Rename — не
  // «чужая папка», а поименный отказ с путём и повторным запуском.
  assert.equal(
    [...text.matchAll(/IfErrors backup_foreign/g)].length,
    1,
    'backup restore: провал восстановления снова ведёт в backup_foreign',
  );
  const restoreFailed = sliceBetween(
    text,
    'backup_restore_failed:',
    'backup_absent:',
    'backup_restore_failed',
  );
  assert.ok(
    restoreFailed.includes('$(MsgBackupRestoreFailed)'),
    'backup_restore_failed: нет поименного сообщения',
  );
  assert.ok(
    restoreFailed.includes('InstallerLogLine fv_backup_restore_failed'),
    'backup_restore_failed: нет поименного лога',
  );
  assert.ok(
    restoreFailed.includes('восстановление — повторный запуск установщика'),
    'backup_restore_failed: лог не называет восстановление повторным запуском',
  );

  // RollbackSwap: каждый путь называет свой итог в $RollbackOutcome.
  assert.ok(text.includes('Var RollbackOutcome'), 'installer.nsi: нет Var RollbackOutcome');
  const rollbackFn = sliceBetween(text, 'Function RollbackSwap', 'FunctionEnd', 'RollbackSwap');
  for (const outcome of [
    'backup-restored',
    'backup-kept',
    'no-backup-removed',
    'failed-rename-instdir-to-staging',
    'failed-rename-staging-back',
    'failed-no-backup-rename-instdir',
  ]) {
    assert.ok(
      rollbackFn.includes(`StrCpy $RollbackOutcome "${outcome}"`),
      `RollbackSwap: итог ${outcome} не называется`,
    );
  }
  assert.ok(
    rollbackFn.includes('Откат не удался ($RollbackOutcome)'),
    'RollbackSwap: провал отката не называет итог',
  );

  // install_failed_rollback: сообщение и лог по итогу, без общего
  // MsgCopyFailed и без «выполнен откат» при провале.
  const inst = sliceBetween(
    text,
    'install_failed_rollback:',
    'install_writes_done:',
    'install_failed_rollback',
  );
  assert.ok(
    !inst.includes('MsgCopyFailed'),
    'install_failed_rollback: общее MsgCopyFailed вместо итога отката',
  );
  assert.ok(
    !inst.includes('выполнен откат папки'),
    'install_failed_rollback: лог заявляет выполненный откат без итога',
  );
  for (const token of [
    '$RollbackOutcome == "backup-restored"',
    '$(MsgPrevRestored)',
    'fv_install_rollback_restored',
    '$RollbackOutcome == "backup-kept"',
    '$(MsgRollbackBackupKept)',
    'fv_install_rollback_backup_kept',
    '$RollbackOutcome == "no-backup-removed"',
    '$(MsgRollbackNoBackup)',
    'fv_install_rollback_no_backup',
    '$(MsgRollbackFailed)',
    'fv_install_rollback_failed',
    'откат не удался, итог=$RollbackOutcome',
  ]) {
    assert.ok(inst.includes(token), `install_failed_rollback: нет ${token}`);
  }

  // MsgCopyFailed остался только там, где копирование правда упало
  // до swap (staging_failed): прежняя папка там не тронута.
  assert.equal(
    [...text.matchAll(/MessageBox MB_OK\|MB_ICONSTOP "\$\(MsgCopyFailed\)"/g)].length,
    1,
    'MsgCopyFailed: общее сообщение осталось не только в staging_failed',
  );
}

function readInstaller() {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян UTF-8 BOM');
  return raw.toString('utf8');
}

test('честный откат: лог и сообщение поименно на каждом пути', () => {
  checkInstaller(readInstaller());
});

test('честный откат seeded: ложный «возвращена» в backup-kept ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('прежняя папка НЕ возвращена', 'прежняя папка возвращена из backup');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /НЕ возвращена|лог врёт/);
});

test('честный откат seeded: общее сообщение в backup-kept ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('$(MsgSwapRollbackBackupKept)', '$(MsgCopyFailed)');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /MsgCopyFailed|где прежняя версия/);
});

test('честный откат seeded: восстановление backup в backup_foreign ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('IfErrors backup_restore_failed', 'IfErrors backup_foreign');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /backup_foreign/);
});

test('честный откат seeded: убранный итог backup-kept ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    'StrCpy $RollbackOutcome "backup-kept"',
    'StrCpy $RollbackOutcome ""',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /итог backup-kept/);
});

test('честный откат seeded: общее сообщение при провале отката ловится', () => {
  const text = readInstaller();
  const seeded = text.replace('$(MsgRollbackFailed)', '$(MsgCopyFailed)');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /MsgCopyFailed|MsgRollbackFailed/);
});

test('честный откат seeded: убранный повторный запуск по-украински ловится', () => {
  const text = readInstaller();
  const seeded = text.replace(
    'Не видаляйте $BackupDir. Запустіть встановлювач ще раз:',
    'Не видаляйте $BackupDir.',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /повторного запуска/);
});
