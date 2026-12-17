// Blitz Stats — достижения не отзываются + тихий baseline (2.2.8, П4б).
// Запуск: node --test tools/quests.test.cjs
// Первая фаза — свежий store с дефолтами (unlocked={}, seeded=false),
// переключатели перед проверкой не трогаем (урок 2.2.6 №2).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Q = requireHere('../quests.js');
const SelfCheck = requireHere('../self-check.js');

const veteran = {
  career: {
    all: {
      totalBattles: 39071,
      wins: 18095,
      recordDamage: 9000,
      recordFrags: 7,
      survival: 45,
      hitRate: 83.9,
    },
  },
  topTanks: [{ battles: 2000 }],
  sessionBattles: [],
};

test('свежий store: ветеран при первом запуске — baseline без фанфар', () => {
  const unlocked = {}; // дефолт свежего store
  const plan = Q.planUnlocks(veteran, unlocked, { seeded: false });
  assert.ok(plan.baseline.length > 3, 'вехи ветерана уходят в baseline');
  assert.deepEqual(plan.fresh, [], 'фанфар при первом запуске нет');
  assert.deepEqual(Q.newlyUnlocked(veteran, unlocked), [], 'старый вызов тоже без потока');
  // Baseline помечается честно: без выдуманной сегодняшней даты.
  plan.baseline.forEach((id) => {
    unlocked[id] = Q.BASELINE_MARK;
  });
  const done = Q.evaluateQuests(veteran, unlocked).filter((q) => q.done);
  assert.ok(done.length >= plan.baseline.length);
  done.forEach((q) => {
    assert.equal(q.unlockedAt, null, q.id + ': дата не выдумана');
    assert.equal(q.baseline, true, q.id + ': помечено baseline');
  });
});

test('достижение после baseline — новое, с фанфарами', () => {
  const unlocked = {};
  Q.planUnlocks(veteran, unlocked, { seeded: false }).baseline.forEach((id) => {
    unlocked[id] = Q.BASELINE_MARK;
  });
  const later = {
    career: {
      all: {
        totalBattles: 50000,
        wins: 30000,
        recordDamage: 9000,
        recordFrags: 7,
        survival: 45,
        hitRate: 83.9,
      },
    },
    topTanks: [{ battles: 2000 }],
    sessionBattles: [],
  };
  const plan = Q.planUnlocks(later, unlocked, {
    seeded: true,
    observed: { 'battles-50000': 25000 },
  }); // DH1009D16-ZAS01 fresh — только наблюдённое пересечение
  assert.deepEqual(plan.baseline, []);
  assert.ok(plan.fresh.includes('battles-50000'), 'новая веха после baseline — fresh');
});

test('прогресс упал после получения — достижение и дата на месте', () => {
  const unlocked = {
    'session-30': '2026-12-12T00:00:00Z',
    'streak-10': '2026-12-12T00:00:00Z',
    'accuracy-85': '2026-12-12T00:00:00Z',
  };
  const after = {
    career: { all: { totalBattles: 5000, hitRate: 84.9 } },
    topTanks: [],
    sessionBattles: [],
  };
  for (const q of Q.evaluateQuests(after, unlocked).filter((x) => unlocked[x.id])) {
    assert.equal(q.done, true, q.id + ' не отозвано');
    assert.equal(q.unlockedAt, unlocked[q.id], q.id + ': исходная дата сохранена');
    assert.equal(q.isNew, false);
  }
  // Второй слой: санитизация тоже не отзывает.
  for (const q of SelfCheck.sanitizeQuests(Q.evaluateQuests(after, unlocked)).filter(
    (x) => unlocked[x.id],
  )) {
    assert.equal(q.done, true, 'sanitize ' + q.id);
    assert.equal(q.unlockedAt, unlocked[q.id], 'sanitize дата ' + q.id);
  }
});

test('санитизация битых данных не отзывает полученное', () => {
  const out = SelfCheck.sanitizeQuests([
    { id: 'a', target: 100, progress: -50, done: true, unlockedAt: '2026-01-01' },
    { id: 'b', target: 30, progress: 0, done: true, unlockedAt: 'мусор' },
    { id: 'c', target: 30, progress: 0, done: true, unlockedAt: 12345 },
    { id: 'd', target: 30, progress: 0, done: false, baseline: true, unlockedAt: null },
    { id: 'e', target: 30, progress: 5, done: false, unlockedAt: null },
  ]);
  assert.equal(out[0].done, true);
  assert.equal(out[0].unlockedAt, '2026-01-01');
  assert.equal(out[1].done, true, 'битая дата не отзывает достижение');
  assert.equal(out[1].unlockedAt, null);
  assert.equal(out[2].done, true);
  assert.equal(out[2].unlockedAt, null);
  assert.equal(out[3].done, true, 'baseline переживает санитизацию');
  assert.equal(out[3].baseline, true);
  assert.equal(out[4].done, false, 'неполученное не открывается само');
});

test('ПГ-ЦИФ230: битая запись в unlocked — не достижение навсегда', () => {
  const data = { career: { all: { totalBattles: 10 } }, topTanks: [], sessionBattles: [] };
  const q = Q.evaluateQuests(data, { 'battles-100': 'не-дата' }).find(
    (x) => x.id === 'battles-100',
  );
  assert.equal(q.done, false);
  assert.equal(q.unlockedAt, null);
  assert.equal(q.baseline, false);
});
