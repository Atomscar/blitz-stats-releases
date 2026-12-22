'use strict';
/* Отложенное удаление без защиты переустановленной копии (P2
 * контроля качества 22 Dec 2026 09:34 CET): деинсталлятор удаляет
 * занятые файлы с /REBOOTOK, а установщик список отложенных
 * удалений системы (PendingFileRenameOperations) не проверял —
 * сценарий «удалил, поставил заново в ту же папку, перезагрузился»
 * сносил файлы новой установки. Ремонт: установщик до копирования
 * вычищает из списка только свои пути (INSTDIR и соседи
 * staging/backup/incomplete), чужие записи не трогает, при
 * невозможности честно останавливается тремя языками с просьбой
 * перезагрузиться. Сообщение о неполном удалении различает
 * запланированный остаток и настоящий; тихая деинсталляция при
 * нужной перезагрузке сообщает лог + код 3010. Seeded-структура
 * по обоим деревьям; живой Windows — отдельный остаток. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const L = (n) => '$' + '{' + n + '}';
const LANGS = [L('LANG_RUSSIAN'), L('LANG_ENGLISH'), L('LANG_UKRAINIAN')];

function langLine(text, name, lang) {
  return text.split('\n').find((l) => l.startsWith(`LangString ${name} ${lang} `));
}

function checkInstaller(text, label) {
  // Сообщения тремя языками поименно.
  for (const lang of LANGS) {
    const pending = langLine(text, 'MsgPendingDeleteReboot', lang);
    assert.ok(pending, `${label}: MsgPendingDeleteReboot ${lang} нет`);
    assert.ok(
      pending.includes('$INSTDIR'),
      `${label}: MsgPendingDeleteReboot ${lang} не называет папку`,
    );
    const scheduled = langLine(text, 'MsgNotFullyRemovedReboot', lang);
    assert.ok(scheduled, `${label}: MsgNotFullyRemovedReboot ${lang} нет`);
    assert.ok(
      !/вручную|manually|вручну/i.test(scheduled),
      `${label}: запланированный остаток зовёт удалять вручную (${lang})`,
    );
  }
  // Список отложенных удалений читается и чистится только по своим путям.
  assert.match(
    text,
    /PendingFileRenameOperations/,
    label + ': список отложенных удалений не читается',
  );
  assert.match(text, /Session Manager/, label + ': ключ Session Manager не назван');
  for (const sibling of ['.blitz-staging', '.blitz-backup', '.blitz-incomplete']) {
    assert.ok(
      text.includes(sibling),
      label + ': сосед ' + sibling + ' не защищён от отложенного удаления',
    );
  }
  // Чужие записи сохраняются: запись назад только отфильтрованного
  // списка, тип значения проверяется до записи.
  assert.match(
    text,
    /RegistryValueKind\]::MultiString/,
    label + ': тип MultiString не проверяется',
  );
  assert.match(
    text,
    /DeleteValue\(\$\\'PendingFileRenameOperations/,
    label + ': пустой остаток не снимается',
  );
  // Гейт установщика: вызов в секции Install до копирования файлов.
  const section = text.slice(text.indexOf('Section "Install"'));
  const guardAt = section.indexOf('Call GuardPendingDeletes');
  assert.ok(guardAt >= 0, label + ': GuardPendingDeletes не вызывается в секции Install');
  const firstFileAt = section.indexOf('File /r');
  assert.ok(
    firstFileAt === -1 || guardAt < firstFileAt,
    label + ': гейт отложенных удалений после копирования',
  );
  assert.match(text, /Function GuardPendingDeletes/, label + ': функции GuardPendingDeletes нет');
  // Отказ честный: сообщение + код, а не молчаливое продолжение.
  const guard = text.slice(text.indexOf('Function GuardPendingDeletes'));
  const guardBody = guard.slice(0, guard.indexOf('FunctionEnd'));
  assert.match(guardBody, /MsgPendingDeleteReboot/, label + ': отказ не называет причину');
  assert.match(guardBody, /SetErrorLevel 2/, label + ': отказ без кода 2');
  assert.match(guardBody, /Abort/, label + ': отказ не останавливает установку');
  // Деинсталлятор: запланированный остаток назван запланированным.
  assert.match(
    text,
    /Function un\.PendingDeleteForInstDir/,
    label + ': un-проверки отложенного остатка нет',
  );
  const unSection = text.slice(text.indexOf('Section "Uninstall"'));
  assert.match(
    unSection,
    /Call un\.PendingDeleteForInstDir/,
    label + ': остаток не различается при удалении папки',
  );
  assert.match(
    unSection,
    /MsgNotFullyRemovedReboot/,
    label + ': запланированный остаток не назван',
  );
  // Тихая деинсталляция: нужная перезагрузка — лог + код 3010.
  assert.match(unSection, /IfRebootFlag/, label + ': флаг перезагрузки не читается');
  assert.match(
    unSection,
    /SetErrorLevel 3010/,
    label + ': тихая деинсталляция не сообщает код 3010',
  );
}

test('установщик: отложенные удаления, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});
