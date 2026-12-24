// П23DU234 (QC 04:19 CET 24 Dec 2026): legacy-взвод без метки
// владельца усыновлялся текущим аккаунтом. Страж изоляции и страж
// обновления считают отсутствие метки недоказанным владельцем:
// взвод без метки уходит в карантин поименно, свой с меткой жив,
// повторный выбор себя сессию и взвод не уничтожает.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pm = require('../pm228.js');

const legacyDuo = () => ({
  startedAt: '2026-01-01T00:00:00.000Z',
  partner: { account_id: 999, nickname: 'Partner', region: 'eu' },
  baseMe: { battles: 100, wins: 60, damage: 180000 },
  basePartner: { battles: 50, wins: 25, damage: 75000 },
});
const ownDuo = () => ({ ...legacyDuo(), accountId: 222 });
const ownSession = () => ({
  accountId: 222,
  region: 'eu',
  startedAt: '2026-12-24T00:00:00.000Z',
  baseBattles: 39000,
  battles: 3,
});

test('П23DU234: legacy-взвод при повторном выборе себя — карантин поименно', () => {
  const store = {
    account: { account_id: 222, nickname: 'Me', region: 'eu' },
    accountScopedOwnerId: 222,
    accountScopedOwnerRegion: 'eu',
    duo: legacyDuo(),
    session: ownSession(),
  };
  const r = Pm.resetAccountScoped(store, 222, 'eu');
  assert.deepStrictEqual(r.quarantined, ['duo']);
  assert.strictEqual(store.duo, null);
  const entry = store.accountScopedQuarantine232.entries.at(-1);
  assert.strictEqual(entry.reason, 'unmarked-owner');
  assert.strictEqual(entry.fields.duo.partner.account_id, 999);
  assert.strictEqual(entry.fields.duo.baseMe.battles, 100);
  // Сессия того же владельца повторным выбором не уничтожается.
  assert.strictEqual(store.session.baseBattles, 39000);
});

test('П23DU234: доказанное хранилище не доказывает взвод и клан без метки', () => {
  const store = {
    account: null,
    battleHistory: [{ accountId: 222, region: 'eu', battles: 1 }],
    duo: legacyDuo(),
    clanStats: { tag: 'ABC', members: [{ account_id: 999 }] },
    session: ownSession(),
  };
  const r = Pm.resetAccountScoped(store, 222, 'eu');
  assert.strictEqual(r.adopted, true);
  assert.deepStrictEqual(r.quarantined.sort(), ['clanStats', 'duo']);
  assert.strictEqual(store.duo, null);
  assert.strictEqual(store.clanStats, null);
  assert.strictEqual(store.battleHistory.length, 1);
  assert.strictEqual(store.session.baseBattles, 39000);
});

test('П23DU234: свой взвод с меткой и сессия при повторном выборе себя живы', () => {
  const store = {
    account: { account_id: 222, nickname: 'Me', region: 'eu' },
    accountScopedOwnerId: 222,
    accountScopedOwnerRegion: 'eu',
    duo: ownDuo(),
    clanStats: { tag: 'ABC', ownerAccountId: '222', ownerRegion: 'eu' },
    session: ownSession(),
  };
  const duoRef = store.duo;
  const r = Pm.resetAccountScoped(store, 222, 'eu');
  assert.deepStrictEqual(r.quarantined, []);
  assert.strictEqual(store.duo, duoRef);
  assert.strictEqual(store.clanStats.tag, 'ABC');
  assert.strictEqual(store.session.baseBattles, 39000);
  assert.strictEqual(store.accountScopedQuarantine232, undefined);
});

test('П23DU234: чужой взвод очищается, конфликтная метка — карантин', () => {
  const foreign = {
    account: { account_id: 222, region: 'eu' },
    accountScopedOwnerId: 222,
    accountScopedOwnerRegion: 'eu',
    duo: { ...legacyDuo(), accountId: 111 },
  };
  const rf = Pm.resetAccountScoped(foreign, 222, 'eu');
  assert.strictEqual(foreign.duo, null);
  assert.ok(rf.cleared.includes('duo'));
  assert.deepStrictEqual(rf.quarantined, []);

  const conflict = {
    account: { account_id: 222, region: 'eu' },
    accountScopedOwnerId: 222,
    accountScopedOwnerRegion: 'eu',
    duo: { ...legacyDuo(), accountId: 222, ownerAccountId: 111 },
  };
  const rc = Pm.resetAccountScoped(conflict, 222, 'eu');
  assert.deepStrictEqual(rc.quarantined, ['duo']);
  assert.strictEqual(conflict.duo, null);
});

test('П23DU234: стражи main — обновление, сброс, вид, восстановление prev', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(
    main.includes("if (!oid && kk === 'duo') return true;"),
    'слияние с копией: duo без метки — недоказанный',
  );
  // Обновление и сброс баз: отсутствие метки — чужой, не свой.
  assert.strictEqual(
    main.split(
      '!store.duo.accountId || String(store.account.account_id) !== String(store.duo.accountId)',
    ).length - 1,
    2,
    'страж обновления и страж сброса взвода',
  );
  assert.ok(
    !main.includes('store.duo.accountId || store.account.account_id'),
    'fallback «свой по умолчанию» убран',
  );
  // Вид взвода legacy-форму не показывает.
  assert.ok(main.includes('store.duo.accountId && String(store.account.account_id)'));
  // Восстановление prev после стража изоляции карантин не отменяет:
  // оба пути выбора (поиск и WG-вход) восстанавливают только то,
  // что страж оставил на месте.
  for (const needle of [
    'if (store.duo === prevDuo) setStoreField',
    'if (prevDuo && store.duo === prevDuo) setStoreField',
    'if (store.session === prevSession) setStoreField',
    'if (prevSession && store.session === prevSession) setStoreField',
    'store.tracking === prevTracking',
    'store.tracking === prevTrackingEW',
  ]) {
    assert.ok(main.includes(needle), needle);
  }
  // Свой взвод с меткой по-прежнему пишется с accountId при старте.
  assert.ok(
    main.includes(
      "setStoreField('duo', { startedAt: new Date().toISOString(), accountId: account.account_id,",
    ),
  );
});
