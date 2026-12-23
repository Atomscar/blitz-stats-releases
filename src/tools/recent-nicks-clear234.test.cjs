'use strict';
/* П23RN234 (QC 20:34, видимое P2): недавние ники с идентификаторами и
 * метка ИИ-шлюза переживали выход, очистку и смену ключа. Сторож: все
 * три пути гасят оба поля поименно, канон держит recentNicks. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23RN234: три пути смены владельца гасят recentNicks и aiPollinationsLastAt', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const marks = main.split('П23RN234').length - 1;
  assert.ok(marks >= 3, `меток П23RN234 в main.js: ${marks}, нужно три пути поименно`);
  assert.ok(main.split("setStoreField('recentNicks', []);").length - 1 >= 3);
  assert.equal(main.split("setStoreField('aiPollinationsLastAt', 0);").length - 1, 3);
  const pm = fs.readFileSync(path.join(__dirname, '..', 'pm228.js'), 'utf8');
  assert.ok(pm.includes('recentNicks: []'), 'канон ACCOUNT_SCOPED_FIELDS без recentNicks');
});
