// p7-property.test.cjs — п.79 (2.3.0): property-расширение поверх
// property-math: парсер реплеев на случайных байтах, store-дельты,
// валидаторы настроек, кольцевой журнал. fast-check если есть,
// иначе тот же объём на детерминированном RNG (seed фиксирован).
// Запуск: node --test tools/p7-property.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Lib = require('./p7-lib.cjs');
const Replay = require('../replay-parser.js');
const Trend = require('../trend.js');
const Settings = require('../settings-validate.js');
let fc = null;
try {
  fc = require('fast-check');
} catch (e) {
  fc = null;
}
const RUNS = 300;

function forEachCase(gen, fn) {
  if (fc) {
    fc.assert(
      fc.property(gen.fc, (v) => {
        fn(v);
      }),
      { seed: 20261212, numRuns: RUNS },
    );
  } else {
    const rng = Lib.seededRng(20261212);
    for (let i = 0; i < RUNS; i++) fn(gen.rng(rng));
  }
}
const bytesGen = {
  fc: fc ? fc.uint8Array({ maxLength: 512 }) : null,
  rng: (rng) => {
    const n = Lib.randInt(rng, 0, 512);
    return Uint8Array.from({ length: n }, () => Lib.randInt(rng, 0, 255));
  },
};

test('79: парсер реплеев на случайных байтах — честная ошибка, не зависание/краш', async () => {
  const cases = [];
  forEachCase(bytesGen, (b) => cases.push(b));
  for (const b of cases) {
    await assert.rejects(
      () => Replay.parseReplay(b, 'fuzz.wotbreplay'),
      (e) => e instanceof Error && typeof e.message === 'string' && e.message.length > 0,
    );
  }
});

test('79: pickle-парсер на случайных байтах не уходит в бесконечный цикл', () => {
  forEachCase(bytesGen, (b) => {
    try {
      const v = Replay.parsePickleTuple(b);
      assert.ok(v === null || typeof v !== 'function');
    } catch (e) {
      assert.ok(e instanceof Error);
    }
  });
});

test('79: дельты снапшотов монотонны и конечны при любом порядке входа', () => {
  const gen = {
    fc: fc
      ? fc.array(
          fc.record({
            day: fc.integer({ min: 1, max: 28 }),
            battles: fc.integer({ min: 0, max: 50000 }),
            wins: fc.integer({ min: 0, max: 50000 }),
            dmg: fc.integer({ min: 0, max: 90000000 }),
          }),
          { maxLength: 20 },
        )
      : null,
    rng: (rng) =>
      Array.from({ length: Lib.randInt(rng, 0, 20) }, () => ({
        day: Lib.randInt(rng, 1, 28),
        battles: Lib.randInt(rng, 0, 50000),
        wins: Lib.randInt(rng, 0, 50000),
        dmg: Lib.randInt(rng, 0, 90000000),
      })),
  };
  forEachCase(gen, (rows) => {
    const snaps = rows.map((r) => ({
      date: '2026-11-' + String(r.day).padStart(2, '0'),
      regularBattles: r.battles,
      wins: Math.min(r.wins, r.battles),
      damageDealt: r.dmg,
    }));
    for (const d of Trend.snapshotDeltas(snaps)) {
      assert.ok(d.battles > 0 && d.wins >= 0 && d.wins <= d.battles);
      assert.ok(Number.isFinite(d.damage) && d.damage >= 0);
    }
  });
});

test('79: валидаторы настроек на любом входе возвращают вердикт, не throw', () => {
  const gen = {
    fc: fc ? fc.anything() : null,
    rng: (rng) => Lib.fuzzInputs(1, Lib.randInt(rng, 1, 99999))[0],
  };
  forEachCase(gen, (v) => {
    // Контракт модуля: нормализованная строка или null (мусор), не throw.
    for (const fn of [Settings.validateNickname, Settings.validateRegion]) {
      const r = fn(v);
      assert.ok(r === null || (typeof r === 'string' && r.length <= 64), String(r));
    }
  });
});

test('79/87: кольцевой журнал никогда не превышает ёмкость, seq растёт', () => {
  const gen = {
    fc: fc
      ? fc.tuple(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 500 }))
      : null,
    rng: (rng) => [Lib.randInt(rng, 1, 50), Lib.randInt(rng, 0, 500)],
  };
  forEachCase(gen, ([cap, pushes]) => {
    const j = Lib.createRingJournal(cap);
    for (let i = 0; i < pushes; i++) j.push('act' + i, 'detail', i);
    const snap = j.snapshot();
    assert.ok(snap.entries.length <= cap);
    assert.equal(snap.totalSeen, pushes);
    for (let i = 1; i < snap.entries.length; i++) {
      assert.ok(snap.entries[i].seq > snap.entries[i - 1].seq);
    }
  });
});
