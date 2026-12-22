// П21UNM232: немеченое хранилище без владельца — одна политика exe и web:
// доказанный тот же владелец сохраняет, недоказанное уходит в карантин
// поименно (не усыновляется чужому, не стирается молча своему), ключ
// празднования несёт владельца ID+регион.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Pm = require('../pm228.js');
const Celebrate = require('../celebrate.js');

function unmarkedStore() {
  return {
    account: null,
    celebrated: { 'goal:1': '2026-12-01T00:00:00.000Z' },
    goals: [{ id: 1, title: 'Цель' }],
    watchlist: [{ accountId: 555, nickname: 'Наблюдаемый' }],
    dailyGoals: { targetBattles: 10, targetWinrate: 60 },
    maxBattleDamage: 9999,
    aiCoach: { text: 'разбор' },
    clanStats: { tag: 'ABC' },
    battleHistory: [{ battles: 1 }],
    session: { baseBattles: 39000 },
  };
}

test('П21UNM232 exe: немеченое без доказательства — карантин, не усыновление', () => {
  const store = unmarkedStore();
  const r = Pm.resetAccountScoped(store, 222, 'asia');
  assert.strictEqual(r.adopted, false);
  for (const f of [
    'celebrated',
    'goals',
    'watchlist',
    'dailyGoals',
    'maxBattleDamage',
    'aiCoach',
    'clanStats',
    'battleHistory',
    'session',
  ]) {
    assert.ok(r.quarantined.includes(f), f);
  }
  assert.deepStrictEqual(store.celebrated, {});
  assert.deepStrictEqual(store.goals, []);
  assert.strictEqual(store.maxBattleDamage, 0);
  const entry = store.accountScopedQuarantine232.entries[0];
  assert.strictEqual(entry.reason, 'unmarked-owner');
  assert.strictEqual(entry.fields.maxBattleDamage, 9999);
  assert.strictEqual(entry.fields.session.baseBattles, 39000);
  assert.strictEqual(store.accountScopedOwnerId, 222);
  assert.strictEqual(store.accountScopedOwnerRegion, 'asia');
});

test('П21UNM232 exe: доказанный тот же владелец сохраняет данные', () => {
  const store = {
    account: null,
    battleHistory: [{ accountId: 222, region: 'eu', battles: 1 }],
    celebrated: { 'goal:1': '2026-12-01T00:00:00.000Z' },
    goals: [{ id: 1 }],
  };
  const r = Pm.resetAccountScoped(store, 222, 'eu');
  assert.strictEqual(r.adopted, true);
  assert.deepStrictEqual(r.quarantined, []);
  assert.strictEqual(store.battleHistory.length, 1);
  assert.strictEqual(store.goals.length, 1);
});

test('П21UNM232 exe: метки чужого владельца — не доказательство, карантин', () => {
  const store = unmarkedStore();
  store.battleHistory = [{ accountId: 111, region: 'eu', battles: 1 }];
  const r = Pm.resetAccountScoped(store, 222, 'eu');
  assert.strictEqual(r.adopted, false);
  assert.ok(r.quarantined.includes('battleHistory'));
  assert.deepStrictEqual(store.battleHistory, []);
});

test('П21UNM232 ключ празднования несёт владельца', () => {
  assert.strictEqual(Celebrate.ownerCelebrationKey(222, 'com', 'goal:1'), 'acc:222:na:goal:1');
  assert.strictEqual(Celebrate.ownerCelebrationKey(222, 'asia', 'goal:1'), 'acc:222:asia:goal:1');
  assert.strictEqual(Celebrate.ownerCelebrationKey(null, 'eu', 'goal:1'), '');
  const celebrated = {};
  const own = Celebrate.ownerCelebrationKey(111, 'eu', 'goal:1');
  assert.ok(Celebrate.claimCelebration(celebrated, 'goal', own));
  // Чужой владелец с тем же событием не глушится занятым ключом.
  const other = Celebrate.ownerCelebrationKey(222, 'eu', 'goal:1');
  assert.strictEqual(Celebrate.isCelebrated(celebrated, 'goal', other), false);
  assert.ok(Celebrate.claimCelebration(celebrated, 'goal', other));
});

test('П21UNM232 паритет web: тот же карантин и ключ владельца в коде сайта', (t) => {
  // Соседнее дерево сайта есть только локально (desktop-раскладка);
  // в mirror/CI его нет — канонический skip из allowlist gates, как
  // остальные паритетные тесты, а не ENOENT-красный прогон.
  const webDir = [
    path.join(__dirname, '..', '..', '..', 'blitz-stats-web'),
    path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js')));
  if (!webDir) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(webDir, 'web-blitz.js'), 'utf8');
  assert.ok(web.includes('function quarantineUnmarkedScopedWeb(acc)'));
  assert.ok(web.includes('accountScopedQuarantine232'));
  assert.ok((web.match(/quarantineUnmarkedScopedWeb\(acc\)/g) || []).length >= 2);
  assert.ok(web.includes('ownerCelebrationKey(store.account?.account_id'));
  const webCelebrate = require(path.join(webDir, 'celebrate.js'));
  assert.strictEqual(
    webCelebrate.ownerCelebrationKey(222, 'asia', 'goal:1'),
    'acc:222:asia:goal:1',
  );
});
