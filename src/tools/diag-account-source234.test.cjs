// П23SNAP234: побег владельца 23 Dec 2026 13:47 CET — диагностика
// «Снимки статистики: аккаунт не выбран», хотя аккаунт выбран.
// Корни поименно: (1) migrateStore нуллила account_id старых форм
// (accountId/id/'+id'/'id.0') и не восстанавливала аккаунт из
// settings.accountId (источник веба); (2) проверка snapshots
// переиспользулась (reused, интервал 30 мин) через смену аккаунта —
// skip «не выбран» жил после выбора. Проверка не скрывается:
// чинятся источник аккаунта и инвалидация reused по паре id+регион.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const { migrateStore } = requireHere('../main-store230.js');
const Diag = requireHere('../diagnostics.js');

const ID = 596244581;
const oldStore = (account, settings) => ({
  schemaVersion: 1,
  settings: { nickname: 'Me', region: 'eu', ...(settings || {}) },
  account,
});

test('П23SNAP234 старый store: алиас accountId не теряет выбранный аккаунт', () => {
  const t = migrateStore(oldStore({ accountId: ID, nickname: 'Me', region: 'eu' }));
  assert.equal(t.account.account_id, ID);
  assert.equal(t.account.region, 'eu');
});

test('П23SNAP234 старый store: алиас id не теряет выбранный аккаунт', () => {
  const t = migrateStore(oldStore({ id: ID, nickname: 'Me', region: 'eu' }));
  assert.equal(t.account.account_id, ID);
});

test('П23SNAP234 старый store: строковые формы +id и id.0 каноничны', () => {
  for (const raw of ['+' + ID, ID + '.0', ' ' + ID + ' ']) {
    const t = migrateStore(oldStore({ account_id: raw, nickname: 'Me', region: 'eu' }));
    assert.equal(t.account.account_id, ID, 'форма ' + JSON.stringify(raw));
  }
});

test('П23SNAP234 старый store: аккаунт только в settings.accountId восстанавливается', () => {
  const t = migrateStore(oldStore(null, { accountId: ID }));
  assert.equal(t.account?.account_id, ID);
  assert.equal(t.account.nickname, 'Me');
  assert.equal(t.account.region, 'eu');
});

test('П23SNAP234 старый store: account без id + settings.accountId той же пары восстанавливается', () => {
  const t = migrateStore(oldStore({ nickname: 'Me', region: 'eu' }, { accountId: String(ID) }));
  assert.equal(t.account.account_id, ID);
});

test('П23SNAP234 конфликт алиасов id — честный null, не угадайка', () => {
  const t = migrateStore(
    oldStore({ account_id: ID, accountId: 111, nickname: 'Me', region: 'eu' }),
  );
  assert.equal(t.account.account_id, null);
});

test('П23SNAP234 очищенный аккаунт не воскресает из settings', () => {
  const t = migrateStore(oldStore(null, { nickname: '', accountId: null }));
  assert.equal(t.account, null);
});

test('П23SNAP234 регион com каноничен в паре id+регион', () => {
  const t = migrateStore(oldStore({ accountId: ID, nickname: 'Me', region: 'COM' }));
  assert.equal(t.account.account_id, ID);
  assert.equal(t.account.region, 'na');
});

async function runSnapshots(over) {
  const fetched = [];
  const now = new Date();
  const deps = {
    now: () => now,
    accountId: null,
    accountKey: ':',
    snapshotBaseUrl: 'https://example.com/snapshots',
    snapshotInfo: () => ({ status: 'ok', detail: 'Локальная история снимков есть.' }),
    fetchText: async (url) => {
      fetched.push(url);
      return { ok: false, status: 404, text: '' };
    },
    sacState: () => ({ status: 'skip', detail: 'нет' }),
    ...(over || {}),
  };
  const r = await Diag.runDiagnostics(deps);
  return { check: r.checks.find((c) => c.id === 'snapshots'), fetched, now };
}

test('П23SNAP234 reused skip «не выбран» не переживает выбор аккаунта', async () => {
  const first = await runSnapshots();
  assert.equal(first.check.status, 'skip');
  assert.match(first.check.detail, /Аккаунт не выбран/);
  const second = await runSnapshots({
    accountId: ID,
    accountKey: ID + ':eu',
    schedule: { dueIds: [], previousChecks: [first.check] },
  });
  assert.notEqual(second.check.reused, true, 'snapshots переиспользован через выбор аккаунта');
  assert.doesNotMatch(second.check.detail, /Аккаунт не выбран/);
  assert.ok(
    second.fetched.some((u) => u.includes('/' + ID + '.json')),
    'снимок запрошен для выбранного id: ' + second.fetched.join(','),
  );
});

test('П23SNAP234 seeded расхождение источников: другой id+регион краснеет поименно (reused запрещён)', async () => {
  const first = await runSnapshots({ accountId: 111, accountKey: '111:eu' });
  const second = await runSnapshots({
    accountId: 222,
    accountKey: '222:na',
    schedule: { dueIds: [], previousChecks: [first.check] },
  });
  assert.notEqual(second.check.reused, true, 'snapshots чужого аккаунта переиспользован');
  assert.ok(second.fetched.some((u) => u.includes('/222.json')));
});

test('П23SNAP234 тот же id+регион: reused разрешён и сеть не дёргается', async () => {
  const first = await runSnapshots({ accountId: ID, accountKey: ID + ':eu' });
  const second = await runSnapshots({
    accountId: ID,
    accountKey: ID + ':eu',
    schedule: { dueIds: [], previousChecks: [first.check] },
  });
  assert.equal(second.check.reused, true);
  assert.equal(second.fetched.length, 0);
});

test('П23SNAP234 legacy previousChecks без метки аккаунта не переиспользуются', async () => {
  const legacy = {
    id: 'snapshots',
    status: 'skip',
    detail: 'Аккаунт не выбран — снимок не к чему привязать.',
    checkedAt: new Date().toISOString(),
  };
  const second = await runSnapshots({
    accountId: ID,
    accountKey: ID + ':eu',
    schedule: { dueIds: [], previousChecks: [legacy] },
  });
  assert.notEqual(second.check.reused, true);
  assert.doesNotMatch(second.check.detail, /Аккаунт не выбран/);
});

test('П23SNAP234 проводка main: diagDeps читает тот же источник, что веб (account + settings.accountId)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const diagDeps = main.slice(
    main.indexOf('function diagDeps'),
    main.indexOf('async function runDiagnosticsNow'),
  );
  assert.match(
    diagDeps,
    /currentAccountIdentity\(\)/,
    'diagDeps не через единый источник аккаунта',
  );
  assert.match(main, /function currentAccountIdentity\(\)/, 'нет единого источника аккаунта');
  const helper = main.slice(
    main.indexOf('function currentAccountIdentity()'),
    main.indexOf('function currentAccountIdentity()') + 1200,
  );
  assert.match(helper, /settings\??\.accountId/, 'единый источник не видит settings.accountId');
  assert.match(helper, /accountId/, 'единый источник не видит алиас accountId');
});

test('П23SNAP234 проводка main: выбор аккаунта пишет settings.accountId и гасит reused snapshots', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const writes = main.match(/store\.settings\.accountId = acc\.account_id/g) || [];
  assert.ok(
    writes.length >= 2,
    'selectAccount и linkWgAccount пишут settings.accountId: ' + writes.length,
  );
  assert.match(
    main,
    /function diagAccountChanged\(\)/,
    'нет инвалидации диагностики при смене аккаунта',
  );
  const calls = main.match(/diagAccountChanged\(\)/g) || [];
  assert.ok(
    calls.length >= 3,
    'diagAccountChanged зовётся при выборе/входе/очистке: ' + calls.length,
  );
});
