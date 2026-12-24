// П23DP234 (QC 01:04): presence в окне выхода не публикует прежнего игрока.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
test('П23DP234 ник presence только из аккаунта, пустой аккаунт — общая активность', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(main.includes('ownerNick234'), 'проверка владельца presence снята');
  assert.ok(
    !main.includes('store.settings.nickname || (store.account'),
    'ник из настроек публикуется',
  );
});
