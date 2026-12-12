// psoak230.test.cjs — ПСОАК230 (2.3.0): soak 500 боёв с фиксированным
// seed внутри порогов из psoak230-thresholds.json; детерминизм по seed;
// вердикт ловит нарушение порога; MemLab — честный skip, если пакета
// нет (не фейковый PASS). Запуск: node --test tools/psoak230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const Soak = require('./psoak230.cjs');

test('ПСОАК230: пороги в конфиге — 500+ боёв, seed и все лимиты заданы', () => {
  const t = Soak.loadThresholds();
  assert.ok(t.battles >= 500, 'soak не меньше 500 боёв');
  assert.ok(Number.isInteger(t.seed), 'seed фиксирован в конфиге');
  for (const key of ['maxMs', 'maxHeapGrowthBytes', 'maxStoreBytes', 'maxActiveHandlesGrowth']) {
    assert.ok(typeof t[key] === 'number' && t[key] > 0, key + ' задан положительным');
  }
});

test('ПСОАК230: soak 500 боёв по seed из конфига внутри порогов', () => {
  const t = Soak.loadThresholds();
  const metrics = Soak.runSoak({
    battles: t.battles,
    seed: t.seed,
    snapshotEveryBattles: t.snapshotEveryBattles,
  });
  assert.equal(metrics.battles, t.battles);
  assert.equal(metrics.seed, t.seed);
  const v = Soak.verdict(metrics, t);
  assert.equal(v.ok, true, JSON.stringify(v.rows));
  assert.ok(metrics.snapshots >= 50, 'снимки тренда реально строились');
  assert.ok(metrics.finalWinrate > 40 && metrics.finalWinrate < 75, 'винрейт симуляции вменяем');
});

test('ПСОАК230: один seed — один результат (падение воспроизводимо)', () => {
  const a = Soak.runSoak({ battles: 500, seed: 777 });
  const b = Soak.runSoak({ battles: 500, seed: 777 });
  assert.equal(a.finalWinrate, b.finalWinrate);
  assert.equal(a.storeBytes, b.storeBytes);
  assert.equal(a.snapshots, b.snapshots);
  const c = Soak.runSoak({ battles: 500, seed: 778 });
  assert.notEqual(c.finalWinrate, a.finalWinrate, 'другой seed — другой поток боёв');
});

test('ПСОАК230: вердикт ловит превышение каждого порога ровно на границе', () => {
  const t = Soak.loadThresholds();
  const atLimit = {
    ms: t.maxMs,
    heapGrowthBytes: t.maxHeapGrowthBytes,
    storeBytes: t.maxStoreBytes,
    activeHandlesGrowth: t.maxActiveHandlesGrowth,
  };
  assert.equal(Soak.verdict(atLimit, t).ok, true, 'ровно на пороге — ещё OK');
  for (const key of Object.keys(atLimit)) {
    const over = Object.assign({}, atLimit, { [key]: atLimit[key] + 1 });
    assert.equal(Soak.verdict(over, t).ok, false, key + ' на 1 выше порога — FAIL');
  }
  const nan = Object.assign({}, atLimit, { ms: NaN });
  assert.equal(Soak.verdict(nan, t).ok, false, 'NaN-метрика не проходит молча');
});

test('ПСОАК230: MemLab — доступен с версией или честный skip с причиной', () => {
  const m = Soak.detectMemLab();
  if (m.available) {
    assert.ok(m.version, 'версия MemLab названа');
  } else {
    assert.ok(typeof m.skip === 'string' && m.skip.includes('не установлен'), m.skip);
  }
});
