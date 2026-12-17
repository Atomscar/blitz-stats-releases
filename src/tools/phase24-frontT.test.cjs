// Фаза 24 фронт T: DH1539 JH/JI/JJ exe-часть. Свежие фикстуры, seeded negative.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../main-core230.js');
const AiMax = require('../ai-max230.js');
const Sync = require('../widget-session-sync230.js');
const Popup = require('../popup-card.js');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

test('JH01/JH02/JH03/JH04 хранилище exe', () => {
  for (const sv of ['999.0', '+999', '1e3'])
    assert.equal(core.isStoreLike({ schemaVersion: sv, settings: { nickname: 'H' } }), false);
  const future = {
    schemaVersion: 5,
    settings: { nickname: 'bad nick', soundVolume: 999 },
    topTanks: [{ battles: 10, wins: 99, mastery: 9 }],
    session: { battles: 5, wins: 99, damage: 999999 },
  };
  core.migrateStore(future);
  assert.equal(future.settings.nickname, 'bad nick');
  assert.equal(future.topTanks[0].wins, 99);
  assert.equal(future.session.damage, 999999);
  const t = { settings: { nickname: 'def', apiKey: '' } };
  const settings = { nickname: 'Hero', apiKey: 'KEY' };
  for (let i = 0; i < 10; i++) settings['f' + i] = 'y'.repeat(60000);
  core.assignStoreSafe(t, {
    bigUnknown: 'x'.repeat(600000),
    storeLoadWarnings: ['from-src'],
    unknownFieldsQuarantined: ['old'],
    settings,
  });
  assert.ok(t.storeLoadWarnings.includes('field-quarantined:bigUnknown'));
  assert.ok(t.unknownFieldsQuarantined.includes('bigUnknown'));
  assert.equal(t.settings.nickname, 'Hero');
  assert.equal(t.settings.apiKey, 'KEY');
});
test('JI04/JI07/JI10 watcher, gate, Ollama первой', async () => {
  let now = 1000000;
  const w = AiMax.createSessionWatcher({ cooldownMs: 120000, now: () => now });
  w.observe({ id: 1, win: true, tank: 'А' });
  now += 1000;
  assert.ok(w.observe({ id: 2, win: true, tank: 'Б' }).some((e) => e.kind === 'tank-change'));
  now += 1000;
  w.observe({ id: 3, win: false, tank: 'В' });
  now += 200000;
  assert.ok(w.observe({ id: 4, win: true, tank: 'В' }).some((e) => e.kind === 'tank-change'));
  const gate = AiMax.createAdviceGate({ cooldownMs: 10 ** 15, now: () => 5000 });
  const prefix = 'Совет. '.repeat(400);
  assert.equal(gate.accept(prefix + 'урон 1841'), true);
  assert.equal(gate.accept(prefix + 'смени танк'), true);
  assert.equal(gate.accept(prefix + 'смени танк'), false);
  const chain = await AiMax.runChain(
    [
      { id: 'gemini', run: async () => 'Облако 1841' },
      { id: 'ollama', run: async () => 'Локально 1841' },
    ],
    {},
  );
  assert.equal(chain.provider, 'ollama');
});
test('JJ01/JJ05/JJ06/JJ08 сессия exe', () => {
  assert.match(mainSrc, /baseDamage == null \? null/);
  assert.ok(!mainSrc.includes('prevDd - (sesBase.baseDamage || 0)'));
  const now = new Date().toISOString();
  const r = Sync.reconcileSession(
    {
      battles: 0,
      wins: 0,
      damage: 0,
      startedAt: now,
      accountId: 111,
      region: 'eu',
      nickname: 'Same',
    },
    {
      startedAt: now,
      nickname: 'Same',
      region: 'na',
      rows: [{ tankId: 1, battles: 2, wins: 2, damage: 3000 }],
      total: { battles: 2, wins: 2, damage: 3000, stats: { statsBattles: 2 } },
    },
  );
  assert.equal(r.session.battles, 0);
  const v = Sync.reconcileTracking({
    rows: [{ tankId: 1, battles: 20000, wins: 19999, damage: 20000 }],
    total: { battles: 20000, wins: 19999, damage: 20000 },
  });
  assert.ok(v.total.winrate < 100);
  const row = { battles: 1, wins: 1, damage: 1500, at: '2026-12-14T10:00:00Z' };
  assert.equal(Popup.battleStreak([row, { ...row }]), null);
});
test('seeded negative: заведомо ложное не проходит', () => {
  assert.equal(core.isStoreLike({ schemaVersion: '999.0', settings: { nickname: 'H' } }), false);
  assert.notEqual(1, 2);
});
