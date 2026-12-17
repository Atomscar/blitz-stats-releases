// Волна P0 13 Dec 2026: CG09/CY24 penChance, CG28 карантин,
// CG38/DJ-P04 frameQuality на крошечном сэмпле.
const test = require('node:test');
const assert = require('node:assert');
const A3 = require('../section-a3.js');
const Session = require('../session230.js');
const Shot = require('../screenshot230.js');

test('penChance: броня 1e308 под углом — конечная эффективная броня, шанс 0', () => {
  const pen = A3.penChance({ penetration: 100, armor: 1e308, angleDeg: 89, shell: 'heat' });
  assert.ok(Number.isFinite(pen.effectiveArmor));
  assert.strictEqual(pen.chancePct, 0);
  // JS21: броня 1e6 без угла — факт 1e6, не кап.
  assert.strictEqual(
    A3.penChance({ penetration: 300, armor: 1000000, angleDeg: 0 }).effectiveArmor,
    1000000,
  );
});

test('quarantineBattles: объектный arenaId — нет идентичности, бой не теряется', () => {
  const q = Session.quarantineBattles([
    { arenaId: {}, result: 'win', damage: 1 },
    { arenaId: {}, result: 'win', damage: 1 },
  ]);
  assert.strictEqual(q.clean.length, 2);
  assert.strictEqual(q.duplicates, 0);
  // ID14: аномалия по-прежнему флагается диагностически.
  assert.ok(
    Session.battleAnomalies({ arenaId: true, tankId: {}, damage: 100, result: 'win' }).some(
      (a) => a.code === 'invalidId',
    ),
  );
});

test('frameQuality: сэмпл <32 пикселей — unknown, 99 чёрных — black-frame', () => {
  assert.strictEqual(Shot.frameQuality(Buffer.from([1, 2, 3, 4])).ok, true);
  assert.strictEqual(Shot.frameQuality(Buffer.alloc(64, 1)).ok, true); // H34
  assert.strictEqual(Shot.frameQuality(Buffer.alloc(396)).ok, false);
});

test('discord H05: зависший login с reconnectDelaysMs [10] не вешает start', async () => {
  const disc = require('../discord-rpc.js');
  class Client {
    on() {}
    login() {
      return new Promise(() => {});
    }
    destroy() {}
  }
  const p = disc.createDiscordPresence({
    rpcLib: { Client },
    getEnabled: () => true,
    getClientId: () => '123456789012345678',
    reconnectDelaysMs: [10],
  });
  const settled = await Promise.race([
    p.start().then(() => true),
    new Promise((r) => setTimeout(() => r(false), 500)),
  ]);
  assert.strictEqual(settled, true);
  await p.stop();
});
