'use strict';
/* П23RV234 (QC 21:19): подпись кэша вида реплеев без аккаунта.
 * Смена владельца при той же ссылке ленты не отдаёт чужой вид. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23RV234: подпись replayView ключена парой аккаунт+регион', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const fn = main.slice(main.indexOf('function replayView()'));
  const sigLine = fn.slice(0, fn.indexOf('replayViewCache &&'));
  assert.ok(sigLine.includes('store.account?.account_id'), 'подпись без идентификатора аккаунта');
  assert.ok(sigLine.includes('store.account?.region'), 'подпись без региона аккаунта');
  assert.ok(sigLine.includes('П23RV234'), 'метка ремонта отсутствует');
});
