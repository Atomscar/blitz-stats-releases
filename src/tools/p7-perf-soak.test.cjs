// p7-perf-soak.test.cjs — п.98+118 (2.3.0): perf/soak бюджеты на
// фикстурах. Soak — ускоренная имитация 8-часового игрового дня:
// поток боёв через дельты/журнал, ассерт плато памяти и времени.
// Честно: это не 8 часов на ПК пользователя, а регрессионный бюджет.
// Запуск: node --test tools/p7-perf-soak.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Lib = require('./p7-lib.cjs');
const Trend = require('../trend.js');

test('98: пересчёт на крайних аккаунтах внутри бюджета', () => {
  const t0 = Date.now();
  for (const kind of Lib.EXTREME_KINDS) {
    const acc = Lib.extremeAccount(kind, 5);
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
  const v = Lib.perfVerdict(
    { deltaComputeMs: ms },
    { deltaComputeMs: Lib.PERF_BUDGETS.deltaComputeMs },
  );
  assert.ok(v.ok, 'пересчёт ' + ms + ' мс при бюджете ' + Lib.PERF_BUDGETS.deltaComputeMs);
});

test('118: soak-имитация 8 часов — время и плато памяти', () => {
  const rng = Lib.seededRng(2026);
  const journal = Lib.createRingJournal(200);
  const snaps = [];
  let battles = 39000;
  let wins = 24000;
  let damage = 70000000;
  const heapBefore = process.memoryUsage().heapUsed;
  const t0 = Date.now();
  for (let i = 0; i < Lib.PERF_BUDGETS.soakBattles; i++) {
    battles += 1;
    if (rng() < 0.58) wins += 1;
    damage += Lib.randInt(rng, 0, 5000);
    journal.push('battle', 'бой ' + i, t0 + i * 15000);
    if (i % 96 === 0) {
      snaps.push({
        date: '2026-12-' + String(1 + ((i / 96) % 28)).padStart(2, '0'),
        regularBattles: battles,
        wins,
        damageDealt: damage,
      });
      Trend.snapshotDeltas(snaps);
    }
  }
  const ms = Date.now() - t0;
  const heapGrowth = Math.max(0, process.memoryUsage().heapUsed - heapBefore);
  assert.equal(journal.snapshot().entries.length, 200, 'журнал не растёт бесконечно');
  const v = Lib.perfVerdict(
    { soakMs: ms, heapGrowthBytes: heapGrowth },
    { soakMs: Lib.PERF_BUDGETS.soakMs, heapGrowthBytes: Lib.PERF_BUDGETS.heapGrowthBytes },
  );
  assert.ok(v.ok, JSON.stringify(v.rows));
});
