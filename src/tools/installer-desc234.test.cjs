'use strict';
/* П23FD234 (QC 17:29): описания типов файлов и приложения были
 * жёсткими русскими строками мимо таблицы сообщений установщика.
 * Сторож: четыре описания — LangString на трёх языках, запись через
 * таблицу, жёстких строк описаний в реестре нет. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const NAMES = ['MsgReplayDesc', 'MsgLicenseDesc', 'MsgAppDesc', 'MsgProtocolDesc'];
const HARD = [
  'RegisterFileAssoc wotbreplay BlitzStats.Replay "Реплей',
  'RegisterFileAssoc blitz-license BlitzStats.License "Резервная',
  '"ApplicationDescription" "Статистика',
  '"URL:Blitz Stats Protocol"',
];

function check(text, label) {
  for (const name of NAMES) {
    for (const lang of ['LANG_RUSSIAN', 'LANG_ENGLISH', 'LANG_UKRAINIAN'])
      assert.ok(
        text.includes('LangString ' + name + ' ${' + lang + '}'),
        label + ': нет ' + name + ' на ' + lang,
      );
    assert.ok(text.includes('$(' + name + ')'), label + ': ' + name + ' не записывается');
  }
  for (const hard of HARD)
    assert.ok(!text.includes(hard), label + ': жёсткое описание мимо таблицы: ' + hard);
  // Сборка 2.3.4 (23 Dec 2026): английское MsgProtocolDesc ссылалось
  // само на себя — makensis падает «LangString is recursive», а тест
  // был зелёным. Значение LangString не несёт $(...) вовсе.
  for (const line of text.split('\n'))
    if (line.startsWith('LangString '))
      assert.ok(!line.includes('$('), label + ': рекурсивный LangString: ' + line);
}

test('П23FD234: описания типов/приложения/протокола через таблицу языков', () => {
  const roots = [path.join(__dirname, '..', '..')];
  const mirror = path.join(
    __dirname,
    '..',
    '..',
    '..',
    'blitz-stats-release-2.2.4',
    'releases-repo',
  );
  const exe = path.join(__dirname, '..', '..', '..', 'blitz-stats-exe-v2');
  for (const r of [mirror, exe]) if (fs.existsSync(path.join(r, 'installer.nsi'))) roots.push(r);
  for (const root of [...new Set(roots)])
    check(fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8'), root);
  const text = fs.readFileSync(path.join(roots[0], 'installer.nsi'), 'utf8');
  assert.throws(
    () =>
      check(
        text.replace('LangString MsgReplayDesc $' + '{LANG_ENGLISH}', 'LangString MsgX'),
        'seeded',
      ),
    /MsgReplayDesc/,
  );
  assert.throws(
    () =>
      check(
        text.replace(
          'LangString MsgProtocolDesc $' + '{LANG_ENGLISH} "URL:Blitz Stats protocol"',
          'LangString MsgProtocolDesc $' + '{LANG_ENGLISH} "$(MsgProtocolDesc)"',
        ),
        'seeded',
      ),
    /рекурсивный LangString/,
  );
});
