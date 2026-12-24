// П23DU234 (QC 04:19 CET 24 Dec 2026): legacy-взвод без метки
// владельца усыновлялся текущим аккаунтом. Страж изоляции и страж
// обновления считают отсутствие метки недоказанным владельцем.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('П23DU234: взвод без accountId не считается своим', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(
    main.includes("if (!oid && kk === 'duo') return true;"),
    'страж изоляции: duo без метки — в карантин недоказанного',
  );
  assert.ok(
    main.includes(
      '!store.duo.accountId || String(store.account.account_id) !== String(store.duo.accountId)',
    ),
    'страж обновления: отсутствие метки — чужой',
  );
  assert.ok(
    !main.includes('store.duo.accountId || store.account.account_id'),
    'fallback «свой по умолчанию» убран',
  );
  // Свой взвод с меткой по-прежнему пишется с accountId при старте.
  assert.ok(
    main.includes(
      "setStoreField('duo', { startedAt: new Date().toISOString(), accountId: account.account_id,",
    ),
  );
});
