'use strict';
/* QC 23 Dec 2026 07:51 CET (P3): страж побочных записей загрузки
 * техники сверял только поколение и идентификатор, регион не
 * сверял — соперник с тем же числовым идентификатором другого
 * региона при сравнении писал противоречия знаков, снимок техники
 * и диагностику знаков как свои, а загрузка знаков любого
 * соперника вытесняла свой кэш знаков и диагностику.
 * Ремонт: пара «идентификатор и регион» с каноном com→na поименно
 * у стража, читателя снимка, писателей диагностики и кэша. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

// Канон своей пары: идентификатор и регион (com = na).
function ownPair(storeAccount, account) {
  const canon = (r) =>
    typeof r === 'string' && r.trim() ? r.trim().toLowerCase().replace(/^com$/, 'na') : null;
  return !!(
    storeAccount &&
    account &&
    String(storeAccount.account_id) === String(account.account_id) &&
    (!canon(storeAccount.region) ||
      !canon(account.region) ||
      canon(storeAccount.region) === canon(account.region))
  );
}

function assertRepair(main, label) {
  // Страж побочных записей: регион поименно, не только идентификатор.
  assert.match(
    main,
    /const isCurrentAccount = \(\) => gen0 === accountGen && masteryDiagOwn232\(account\); \/\* П23MR232/,
    `${label}: страж техники без региона`,
  );
  // Владелец диагностики и кэша: пара с каноном региона.
  assert.match(
    main,
    /function masteryDiagOwn232\(account\) \{[^}]*replace\(\/\^com\$\/, 'na'\)/,
    `${label}: нет канона пары владельца диагностики`,
  );
  // Писатели диагностики принимают аккаунт и молчат для чужого.
  assert.match(
    main,
    /function writeMasteryDiag\(diag, account\) \{ if \(!masteryDiagOwn232\(account\)\) return;/,
    `${label}: сетевая диагностика знаков пишется чужому`,
  );
  assert.match(
    main,
    /function writeMasteryCacheDiag\(diag, account\) \{ if \(!masteryDiagOwn232\(account\)\) return;/,
    `${label}: эхо диагностики знаков пишется чужому`,
  );
  assert.match(
    main,
    /writeMasteryCacheDiag\(\{[^;]*\}, account\);/,
    `${label}: вызов эха без аккаунта`,
  );
  assert.match(
    main,
    /writeMasteryDiag\(\{[^;]*\}, account\);/,
    `${label}: вызов диагностики без аккаунта`,
  );
  // Кэш знаков и флаг успеха — только свой аккаунт: соперник свой
  // кэш не вытесняет.
  assert.match(
    main,
    /if \(ok && masteryDiagOwn232\(account\)\) \{\s*\n\s*tankMasteryCache =/,
    `${label}: кэш знаков вытесняется соперником`,
  );
  assert.match(
    main,
    /if \(masteryDiagOwn232\(account\)\) lastMasteryFetchOk = ok;/,
    `${label}: флаг загрузки знаков чужой`,
  );
  // Снимок техники подписан регионом, читатель сверяет регион.
  assert.match(
    main,
    /lastTankStatsSnapshot = \{ accountId: account\.account_id, region: account\.region \|\| null,/,
    `${label}: снимок техники без региона`,
  );
  assert.match(
    main,
    /lastTankStatsSnapshot\.accountId === acc\.account_id && String\(lastTankStatsSnapshot\.region \|\| ''\)\.toLowerCase\(\)\.replace\(\/\^com\$\/, 'na'\) === String\(acc\.region \|\| ''\)\.toLowerCase\(\)\.replace\(\/\^com\$\/, 'na'\)/,
    `${label}: читатель снимка техники без региона`,
  );
  // E 75 в диагностику топа — только своя пара.
  assert.match(
    main,
    /if \(masteryDiagOwn232\(account\) && store\.lastMasteryDiag\) store\.lastMasteryDiag\.e75stats = e75t/,
    `${label}: e75stats топа пишется без стража пары`,
  );
}

test('QC 07:51: страж техники и диагностика знаков — своя пара с регионом', () => {
  assertRepair(read(path.join(SRC, 'main.js')), 'настольное дерево');
  const mirror = test.mirrorRoot(ROOT);
  if (mirror) assertRepair(read(path.join(mirror, 'src', 'main.js')), 'зеркало');
});

test('QC 07:51: известные значения своей пары', () => {
  const own = { account_id: 123, region: 'eu' };
  assert.equal(ownPair(own, { account_id: 123, region: 'eu' }), true);
  // Соперник с тем же идентификатором другого региона — не свой.
  assert.equal(ownPair(own, { account_id: 123, region: 'na' }), false);
  assert.equal(ownPair(own, { account_id: 456, region: 'eu' }), false);
  assert.equal(
    ownPair({ account_id: 123, region: 'na' }, { account_id: 123, region: 'com' }),
    true,
  );
  assert.equal(ownPair(null, { account_id: 123, region: 'eu' }), false);
  // Seeded: прежний страж только по идентификатору соперника пропускал.
  const oldGuard = (storeAccount, account) =>
    !!storeAccount && storeAccount.account_id === account.account_id;
  assert.equal(oldGuard(own, { account_id: 123, region: 'na' }), true);
});
