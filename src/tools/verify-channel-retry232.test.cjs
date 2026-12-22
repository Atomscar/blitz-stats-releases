'use strict';
/* P3 QC 22 Dec 2026 21:31 CET: верификатор канала падал на
 * транзиентном закрытии сокета (UND_ERR_SOCKET) при скачивании
 * Portable без повтора и без кода причины, до Repair не доходил.
 * Все скачивания — через downloadWithRetry (3 попытки), HEAD —
 * с повтором, ошибка печатает код причины поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');

test('транзиентные коды и код причины в сообщении', () => {
  assert.ok(src.includes("'UND_ERR_SOCKET'"), 'нет UND_ERR_SOCKET в транзиентных кодах');
  assert.ok(src.includes('код причины:'), 'ошибка не печатает код причины');
  assert.ok(src.includes('isTransientNetError'), 'нет стража транзиентности');
});

test('все скачивания поименно через downloadWithRetry', () => {
  for (const label of [
    'beta Setup',
    'beta .blockmap',
    'Setup',
    '.blockmap',
    'Portable',
    'Repair',
  ]) {
    assert.ok(
      src.includes(`downloadWithRetry(`) && src.includes(`'${label}'`),
      'скачивание без повтора: ' + label,
    );
  }
  const calls = [...src.matchAll(/downloadWithRetry\(/g)].length;
  assert.ok(
    calls >= 7,
    'вызовов downloadWithRetry меньше 7 (определение + 6 скачиваний): ' + calls,
  );
});

test('прямой fetch только внутри повтора и HEAD', () => {
  const fetches = [...src.matchAll(/await fetch\(/g)].length;
  assert.equal(fetches, 2, 'прямых fetch вне downloadWithRetry/headOk: ' + fetches);
  assert.ok(src.includes('повтор скачивания'), 'нет подписи повтора скачивания');
  assert.ok(src.includes('attempt <= 3'), 'повтор не ограничен тремя попытками');
});
