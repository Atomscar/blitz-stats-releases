'use strict';
/* П23UC234 (QC 21:04): флаги согласия на обновление без сторожа.
 * Автозагрузка и автоустановка при выходе выключены поименно, ровно
 * по одному присваиванию; переворот любого краснит. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function check(text) {
  for (const flag of ['autoDownload', 'autoInstallOnAppQuit']) {
    const assigns = text.match(new RegExp('autoUpdater\\.' + flag + '\\s*=', 'g')) || [];
    assert.equal(assigns.length, 1, flag + ': присваиваний не ровно одно');
    assert.ok(text.includes('autoUpdater.' + flag + ' = false;'), flag + ' не выключен поименно');
  }
}

test('П23UC234: обновление только по согласию покупателя', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  check(main);
  assert.throws(() => check(main.replace('autoDownload = false', 'autoDownload = true')));
  assert.throws(() =>
    check(main.replace('autoInstallOnAppQuit = false', 'autoInstallOnAppQuit = true')),
  );
});
