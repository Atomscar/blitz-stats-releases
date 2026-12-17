// p7-perf-soak.test.cjs — п.98+118 (2.3.0), BX6: perf/soak бюджеты на
// настоящем коде: trend.snapshotDeltas (результат АСЕРТИТСЯ, не
// отбрасывается), diagnostics.createInputJournal (плато), агрегаты
// крайних аккаунтов из генератора фикстур. Честно: ускоренная имитация,
// не 8 часов на ПК пользователя.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Trend = require('../trend.js');
const Diagnostics = require('../diagnostics.js');
const Fixtures = require('./p7-fixtures.cjs');

const BUDGETS = {
  deltaComputeMs: 2000,
  soakBattles: 8 * 60 * 4,
  soakMs: 10000,
  heapGrowthBytes: 64 * 1024 * 1024,
};

test('98: пересчёт агрегатов крайних аккаунтов внутри бюджета и сходится', () => {
  const t0 = Date.now();
  for (const kind of Fixtures.EXTREME_KINDS) {
    const acc = Fixtures.extremeAccount(kind, 5);
    let battles = 0;
    let wins = 0;
    for (const t of acc.tanks) {
      battles += t.all.battles;
      wins += t.all.wins;
    }
    assert.equal(battles, acc.statistics.all.battles, kind);
    assert.equal(wins, acc.statistics.all.wins, kind);
  }
  const ms = Date.now() - t0;
  assert.ok(
    ms <= BUDGETS.deltaComputeMs,
    'пересчёт ' + ms + ' мс при бюджете ' + BUDGETS.deltaComputeMs,
  );
});

test('118/BX6: soak-имитация — snapshotDeltas асертится, журнал на плато', () => {
  const rng = Fixtures.seededRng(2026);
  const journal = Diagnostics.createInputJournal({ cap: 200, seed: 2026 });
  const snaps = [];
  let battles = 39000;
  let wins = 24000;
  let damage = 70000000;
  const heapBefore = process.memoryUsage().heapUsed;
  const t0 = Date.now();
  let lastDeltas = [];
  for (let i = 0; i < BUDGETS.soakBattles; i++) {
    battles += 1;
    if (rng() < 0.58) wins += 1;
    damage += Fixtures.randInt(rng, 0, 5000);
    journal.record('battle', 'бой', [i]);
    if (i % 96 === 0) {
      snaps.push({
        date: '2026-12-' + String(1 + ((i / 96) % 28)).padStart(2, '0'),
        regularBattles: battles,
        wins,
        damageDealt: damage,
      });
      lastDeltas = Trend.snapshotDeltas(snaps);
      // BX6: результат проверяется на каждом шаге, мусор в возврате красен.
      assert.ok(Array.isArray(lastDeltas));
      for (const d of lastDeltas) {
        assert.ok(Number.isFinite(d.battles) && d.battles >= 0, 'дельта боёв конечна');
        assert.ok(d.wins <= d.battles, 'дельта wins<=battles');
        assert.ok(Number.isFinite(d.damage) && d.damage >= 0, 'дельта урона конечна');
      }
    }
  }
  const ms = Date.now() - t0;
  const heapGrowth = Math.max(0, process.memoryUsage().heapUsed - heapBefore);
  assert.equal(journal.entries().length, 200, 'журнал не растёт бесконечно');
  assert.ok(lastDeltas.length > 0, 'дельты реально посчитаны');
  assert.ok(ms <= BUDGETS.soakMs, 'soak ' + ms + ' мс при бюджете ' + BUDGETS.soakMs);
  assert.ok(
    heapGrowth <= BUDGETS.heapGrowthBytes,
    'heap +' + heapGrowth + ' при бюджете ' + BUDGETS.heapGrowthBytes,
  );
});
