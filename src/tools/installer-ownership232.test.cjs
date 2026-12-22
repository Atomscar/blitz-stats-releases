'use strict';
/* Владение записями установщика и живая вторая копия (P2 контроля
 * качества 22 Dec 2026 13:33 CET): проверка владения перед
 * перезаписью признавала запись своей, если рядом с exe старой
 * команды лежал маркер установки или Uninstall.exe. Маркер и файл
 * удаления есть у каждой живой копии, поэтому установка второй
 * копии в другую папку уводила у первой ассоциации файлов,
 * протокол, путь запуска по имени и автозапуск, а удаление второй
 * снимало их целиком. Ремонт: своей для перезаписи признаётся
 * только запись именно этой папки установки либо мёртвая запись
 * без живого exe; живая копия в другой папке не трогается.
 * Seeded-структура по обоим деревьям; живой Windows с двумя
 * копиями — отдельный остаток. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const D = '$' + '{LABEL}';

function macroBody(text, name) {
  const start = text.indexOf('!macro ' + name + ' ');
  assert.ok(start >= 0, 'макрос ' + name + ' не найден');
  const end = text.indexOf('!macroend', start);
  assert.ok(end > start, 'макрос ' + name + ' без !macroend');
  return text.slice(start, end);
}

function checkInstaller(text, label) {
  const body = macroBody(text, 'CheckRewriteOurs');
  // Три состояния поименно: эта папка — своя.
  assert.ok(
    body.includes('$' + '{If} $R4 == $INSTDIR'),
    label + ': владение именно этой папки установки не проверяется',
  );
  // Мёртвая запись без живого exe — своя (переезд с удалением
  // старой папки по-прежнему переносит записи).
  assert.match(
    body,
    /IfFileExists "\$R5" \$\{LABEL\}_done 0/,
    label + ': мёртвая запись без exe не признаётся своей',
  );
  // Живая вторая копия своей не признаётся: маркер установки и
  // Uninstall.exe в проверке владения запрещены — они есть у
  // каждой живой копии.
  assert.ok(
    !body.includes('.blitz-stats-install'),
    label + ': живая вторая копия признаётся своей по маркеру установки',
  );
  assert.ok(
    !body.includes('Uninstall.exe'),
    label + ': живая вторая копия признаётся своей по Uninstall.exe',
  );
  // Все места вызова проверки владения на месте поименно:
  // ассоциации, откат снимка, автозапуск HKCU/HKU, протокол
  // HKCU/HKU/HKLM, App Paths.
  for (const call of [
    'CheckRewriteOurs $R2 ' + D,
    'CheckRewriteOurs $R2 ' + D + '_rw',
    'CheckRewriteOurs $R2 rw_hkcu_electron',
    'CheckRewriteOurs $R2 rw_hkcu_app',
    'CheckRewriteOurs $R2 rw_hkcu_proto',
    'CheckRewriteOurs $R2 rw_hku_electron',
    'CheckRewriteOurs $R2 rw_hku_app',
    'CheckRewriteOurs $R2 rw_hku_proto',
    'CheckRewriteOurs $AppPathsOwnsZHH rw_apppath_guard',
    'CheckRewriteOurs $ProtocolOwnsZHH rw_hklm_proto',
  ]) {
    assert.ok(text.includes(call), label + ': вызов владения потерян: ' + call);
  }
  // Деинсталлятор снимает только записи именно удаляемой папки:
  // UnCheckValueOurs сравнивает команду с $INSTDIR и границей
  // каталога, маркера чужой копии там нет.
  const unBody = macroBody(text, 'UnCheckValueOurs');
  assert.match(unBody, /\$R5 == \$INSTDIR/, label + ': деинсталлятор не сверяет папку');
  assert.ok(
    !unBody.includes('.blitz-stats-install'),
    label + ': деинсталлятор признаёт чужую копию своей по маркеру',
  );
  // Запись удаления: живая вторая копия регистрацию не теряет.
  const arpBody = macroBody(text, 'DeleteGhostOrOwnArpKey');
  assert.match(
    arpBody,
    /ElseIfNot\} \$\{FileExists\}/,
    label + ': живая вторая копия теряет регистрацию удаления',
  );
}

test('установщик: владение записями, живая вторая копия, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});

test('seeded: признание живой второй копии по маркеру краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    'IfFileExists "$R5" ' + D + '_done 0',
    'IfFileExists "$R4\\.blitz-stats-install" 0 ' +
      D +
      '_no_marker\n' +
      '    StrCpy $' +
      '{OUTVAR} 1\n' +
      '    Goto ' +
      D +
      '_done\n' +
      '  ' +
      D +
      '_no_marker:\n' +
      '  IfFileExists "$R5" ' +
      D +
      '_done 0',
  );
  assert.notEqual(seeded, text, 'seeded-мутация не применилась');
  assert.throws(
    () => checkInstaller(seeded, 'seeded'),
    /признаётся своей по маркеру/,
    'seeded вторая живая копия не покраснела поименно',
  );
});
