// П23EJ234 (QC 05:49 CET 24 Dec 2026): журнал экономики без
// доказанного владельца пары ID+регион. Ручная запись без аккаунта
// отклоняется поименно, авто-запись без пары не пишется призраком,
// запись без региона не усыновляется другим регионом, лимит 500 —
// по владельцу на записи, загрузке и архиве истории.
// Запуск: node --test tools/economy-owner234.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const P6 = require('../renderer/section-p6.js');
const P6Main = require('../section-p6-main.js');
const { migrateStore } = require('../main-store230.js');
const Ps = require('../ps228.js');

const own = (i, over) => ({
  accountId: 111,
  region: 'eu',
  tank: 'X',
  credits: i,
  xp: 1,
  at: '2026-12-24T00:00:00.000Z',
  ...(over || {}),
});

function manualHandler(store) {
  const handlers = {};
  P6Main.createP6({
    ipcMain: {
      handle: (n, fn) => {
        handlers[n] = fn;
      },
    },
    isPlainObj: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    SectionA: { parseBattleResultText: () => ({}) },
    SectionP6: P6,
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    log: () => {},
  }).registerIpc();
  return (input) => handlers['ocr-economy-add']({}, input);
}

test('ручная запись без аккаунта отклонена поименно и не пишется', () => {
  for (const account of [
    null,
    { account_id: 111, accountId: 222, region: 'eu' },
    { account_id: 111 },
    { account_id: 111, region: 'xx' },
    { region: 'eu' },
  ]) {
    const store = { account, ocrEconomy: [own(1)] };
    const r = manualHandler(store)({ tank: 'X', credits: '100', xp: '10' });
    assert.equal(r.ok, false, JSON.stringify(account));
    assert.equal(r.reason, 'no-account');
    assert.match(r.message, /Сначала выберите аккаунт/);
    assert.equal(store.ocrEconomy.length, 1);
  }
});

test('ручная запись с владельцем пишется парой ID+регион и показывается', () => {
  const store = { account: { account_id: 111, region: 'EU' }, ocrEconomy: [] };
  const r = manualHandler(store)({ tank: 'X', credits: '100', xp: '10' });
  assert.equal(r.ok, true);
  assert.equal(store.ocrEconomy[0].accountId, 111);
  assert.equal(store.ocrEconomy[0].region, 'eu');
  assert.equal(
    P6Main.ownEconomyEntries(store.ocrEconomy, P6Main.economyStoreOwner(store)).length,
    1,
  );
});

test('запись того же номера без региона не показывается другому региону', () => {
  const rows = [own(1), own(2, { region: undefined }), own(3, { region: 'na' }), { credits: 4 }];
  for (const region of ['eu', 'na', 'asia']) {
    const shown = P6Main.ownEconomyEntries(rows, { id: 111, region });
    assert.deepEqual(
      shown.map((e) => e.credits),
      region === 'eu' ? [1] : region === 'na' ? [3] : [],
    );
  }
});

test('авто-владелец: без пары — отказ, чужой регион не усыновляет', () => {
  const cur = { account_id: 111, region: 'eu' };
  assert.equal(P6Main.resolveEconomyOwner({}, null), null);
  assert.equal(P6Main.resolveEconomyOwner({ accountId: 222 }, cur), null);
  assert.equal(P6Main.resolveEconomyOwner({ accountId: 222, region: 'xx' }, cur), null);
  assert.equal(
    P6Main.resolveEconomyOwner({ accountId: 111, account_id: 222, region: 'eu' }, cur),
    null,
  );
  assert.deepEqual(P6Main.resolveEconomyOwner({ accountId: 111 }, cur), { id: 111, region: 'eu' });
  assert.deepEqual(P6Main.resolveEconomyOwner({ accountId: 222, region: 'na' }, cur), {
    id: 222,
    region: 'na',
  });
  assert.deepEqual(P6Main.resolveEconomyOwner({}, cur), { id: 111, region: 'eu' });
  assert.equal(P6Main.appendEconomyEntry([], { credits: 1 }), null);
  assert.equal(P6Main.appendEconomyEntry([], own(1, { region: undefined })), null);
});

test('призрак и чужие не вытесняют свои из полного журнала при записи', () => {
  const full = Array.from({ length: 500 }, (_, i) => own(i));
  const withGhost = full.concat([{ credits: 9999 }, own(8888, { accountId: 222 })]);
  const next = P6Main.appendEconomyEntry(withGhost, own(500));
  const mine = P6Main.ownEconomyEntries(next, { id: 111, region: 'eu' });
  assert.equal(mine.length, 500);
  assert.equal(mine[0].credits, 1);
  assert.equal(mine.at(-1).credits, 500);
  assert.ok(next.some((e) => e.credits === 9999));
  assert.ok(next.some((e) => e.credits === 8888));
});

test('повтор ручной записи после чужой записи дедупится по своей', () => {
  const store = { account: { account_id: 111, region: 'eu' }, ocrEconomy: [] };
  const add = manualHandler(store);
  assert.equal(add({ tank: 'X', credits: '100', xp: '10' }).ok, true);
  store.ocrEconomy.push(own(777, { accountId: 222 }));
  const again = add({ tank: 'X', credits: '100', xp: '10' });
  assert.equal(again.deduped, true);
  assert.equal(P6Main.ownEconomyEntries(store.ocrEconomy, { id: 111, region: 'eu' }).length, 1);
});

test('загрузка store: призраки после своих свои не вытесняют', () => {
  const rows = Array.from({ length: 500 }, (_, i) => own(i)).concat(
    Array.from({ length: 50 }, (_, i) => ({ credits: 9000 + i })),
  );
  const t = migrateStore({
    schemaVersion: 1,
    settings: { nickname: 'Me', region: 'eu' },
    account: { account_id: 111, nickname: 'Me', region: 'eu' },
    ocrEconomy: rows,
  });
  const mine = P6Main.ownEconomyEntries(t.ocrEconomy, { id: 111, region: 'eu' });
  assert.equal(mine.length, 500);
  assert.equal(mine[0].credits, 0);
});

test('архив истории: призрак и запись без региона не усыновляются', () => {
  const rows = Array.from({ length: 500 }, (_, i) => own(i)).concat([
    { credits: 9999 },
    own(8888, { region: undefined }),
    own(7777, { region: 'na' }),
  ]);
  const s = {
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    ocrEconomy: rows,
  };
  assert.equal(Ps.archiveAccount(s, 111, 'eu'), true);
  const hist = s.historySectionsByAccount['111:eu'].historySections.ocrEconomy;
  assert.equal(hist.length, 500);
  assert.equal(hist[0].credits, 0);
  assert.ok(!hist.some((e) => [9999, 8888, 7777].includes(e.credits)));
});

test('main: авто-путь и показ журнала — тот же канон, без общего лимита', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(main.includes('P6Main.resolveEconomyOwner(entry, store.account)'));
  assert.ok(main.includes('P6Main.appendEconomyEntry(store.ocrEconomy'));
  assert.ok(
    main.includes('P6Main.ownEconomyEntries(store.ocrEconomy, P6Main.economyStoreOwner(store))'),
  );
  assert.ok(!main.includes('(!e.region || e.region === store.account.region)'));
});
