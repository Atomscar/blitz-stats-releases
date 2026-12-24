// П23UD234 (QC 04:14 CET 24 Dec 2026): совет деактивировать ключ
// приходил после удаления программы. Вопрос о данных — до первого
// удаления файлов, тихий режим сохраняет данные.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('П23UD234: вопрос о данных раньше удаления файлов установщика', () => {
  const roots = [path.join(__dirname, '..', '..')];
  const desktop = path.join(__dirname, '..', '..', '..', 'blitz-stats-exe-v2');
  if (fs.existsSync(path.join(desktop, 'installer.nsi'))) roots.push(desktop);
  for (const root of roots) {
    const text = fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8');
    const section = text.slice(text.indexOf('Section "Uninstall"'));
    const ask = section.indexOf(
      'MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "$(MsgDeleteData)"',
    );
    assert.ok(ask > 0, root + ': вопрос о данных не найден');
    assert.ok(
      section.slice(ask, ask + 200).includes('/SD IDNO'),
      root + ': тихий режим сохраняет данные без вопросов',
    );
    const firstDelete = section.search(/^\s*(Delete|RMDir)\s/m);
    assert.ok(
      firstDelete === -1 || ask < firstDelete,
      root + ': вопрос о данных после первого удаления файлов',
    );
    assert.equal(
      (section.match(/\$\(MsgDeleteData\)/g) || []).length,
      1,
      root + ': вопрос о данных задаётся ровно один раз',
    );
    assert.ok(
      section.includes('$' + '{If} $WipeData == 1'),
      root + ': исполнение по раннему ответу',
    );
  }
});
