'use strict';
/* Кнопка по умолчанию разрушительных вопросов деинсталлятора
 * (P2 контроля качества 23 Dec 2026 01:19 CET): все три вопроса
 * «Да/Нет» — удалить данные всех профилей, резервную копию и
 * неполную папку — имели тихий ответ «Нет» (/SD IDNO), но вторая
 * кнопка кнопкой по умолчанию не названа, поэтому Enter выбирал
 * первую, «Да», и необратимо удалял данные. Ремонт: MB_DEFBUTTON2
 * у всех трёх поименно. Проба на весь класс: сканирует все
 * MessageBox установщика и переносной сборки обоих деревьев,
 * каждый вопрос MB_YESNO обязан иметь MB_DEFBUTTON2 и /SD IDNO,
 * новый разрушительный вопрос без безопасного умолчания краснеет.
 * Живой Windows с Enter на вопросе — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function checkScript(text, label) {
  const lines = text.split(/\r?\n/);
  let yesNo = 0;
  lines.forEach((line, i) => {
    if (!/^\s*MessageBox\s/.test(line)) return;
    if (!line.includes('MB_YESNO')) return;
    yesNo += 1;
    const where = label + ' строка ' + (i + 1) + ': ' + line.trim().slice(0, 90);
    assert.ok(
      line.includes('MB_DEFBUTTON2'),
      where + ' — разрушительный вопрос без второй кнопки по умолчанию',
    );
    assert.ok(
      line.includes('/SD IDNO'),
      where + ' — разрушительный вопрос без тихого ответа «Нет»',
    );
  });
  return yesNo;
}

function checkTree(root, label) {
  const installer = fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(root, 'portable.nsi'), 'utf8');
  // Три вопроса поименно: данные, резервная копия, неполная папка.
  for (const [msg, branch] of [
    ['$(MsgDeleteData)', 'un_wipe_data'],
    ['$(MsgDeleteBackup)', 'un_backup_delete'],
    ['$(MsgDeleteBackup)', 'un_incomplete_delete'],
  ]) {
    const line = installer.split(/\r?\n/).find((l) => l.includes(msg) && l.includes(branch));
    assert.ok(line, label + ': вопрос ' + branch + ' не найден');
    assert.ok(
      line.includes('MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION'),
      label + ': у вопроса ' + branch + ' вторая кнопка не по умолчанию',
    );
  }
  assert.equal(
    checkScript(installer, label + ' installer.nsi'),
    3,
    label + ': вопросов Да/Нет в установщике не три',
  );
  checkScript(portable, label + ' portable.nsi');
}

test('деинсталлятор: вторая кнопка по умолчанию у всех трёх вопросов, оба дерева', () => {
  checkTree(ROOT, 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2');
  if (fs.existsSync(path.join(desktop, 'installer.nsi'))) checkTree(desktop, 'desktop');
});

test('seeded: убранная кнопка по умолчанию и новый вопрос краснеют поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    'MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "$(MsgDeleteData)"',
    'MB_YESNO|MB_ICONQUESTION "$(MsgDeleteData)"',
  );
  assert.notEqual(seeded, text, 'seeded-мутация не применилась');
  assert.throws(
    () => checkScript(seeded, 'seeded'),
    /без второй кнопки по умолчанию/,
    'seeded вопрос без безопасной кнопки не покраснел поименно',
  );
  const added =
    text + '\n  MessageBox MB_YESNO|MB_ICONQUESTION "Удалить всё?" /SD IDNO IDYES x IDNO y\n';
  assert.throws(
    () => checkScript(added, 'seeded'),
    /без второй кнопки по умолчанию/,
    'seeded новый разрушительный вопрос не покраснел поименно',
  );
});
