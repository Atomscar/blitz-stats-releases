// property-math.test.cjs — п.25: property-тесты чистой математики
// (fast-check, dev-only, MIT; seed фиксирован — CI воспроизводим).
// WN8, дельты снапшотов/периоды, rollout-бакет, checksum, границы:
// 0 боёв и деление на ноль не дают NaN/Infinity наружу.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let fc;
try {
  fc = require('fast-check');
} catch {
  fc = null;
}
if (!fc) {
  test('25: property-math пропущен — нет fast-check (npm ci в src)', { skip: true }, () => {});
} else {
  const P1 = require('../renderer/p1-features.js');
  const Trend = require('../trend.js');
  const S = require('../stability.js');

  const SEED = 20261212;
  const OPTS = { seed: SEED, numRuns: 500 };
  const nonNeg = fc.integer({ min: 0, max: 100000000 });
  const pos = fc.integer({ min: 1, max: 100000 });

  test('25: WN8 — конечен и неотрицателен при любых неотрицательных входах', () => {
    fc.assert(
      fc.property(pos, nonNeg, nonNeg, nonNeg, nonNeg, pos, (b, dmg, spot, frag, def, winsRaw) => {
        const wins = Math.min(winsRaw, b);
        const expected = {
          battles: 1000,
          damage_dealt: 1500000,
          spotted: 800,
          frags: 900,
          dropped_capture_points: 200,
          wins: 520,
        };
        const average = {
          battles: b,
          damage_dealt: dmg,
          spotted: spot,
          frags: frag,
          dropped_capture_points: def,
          wins,
        };
        const v = P1.calculateWN8(expected, average);
        assert.ok(v === null || (Number.isFinite(v) && v >= 0), 'WN8=' + v);
      }),
      OPTS,
    );
  });

  test('25: WN8 — 0 боёв и нулевые ожидаемые дают null, не NaN', () => {
    fc.assert(
      fc.property(nonNeg, nonNeg, (dmg, wins) => {
        assert.equal(
          P1.calculateWN8(
            {
              battles: 1000,
              damage_dealt: 1,
              spotted: 1,
              frags: 1,
              dropped_capture_points: 1,
              wins: 1,
            },
            {
              battles: 0,
              damage_dealt: dmg,
              spotted: 0,
              frags: 0,
              dropped_capture_points: 0,
              wins,
            },
          ),
          null,
        );
        assert.equal(P1.calculateWN8(null, null), null);
      }),
      OPTS,
    );
  });

  test('25: WN8 монотонна по урону при прочих равных', () => {
    const dmgStep = fc.integer({ min: 1, max: 2000 });
    fc.assert(
      fc.property(dmgStep, dmgStep, (d1, extra) => {
        const expected = {
          battles: 1000,
          damage_dealt: 1500000,
          spotted: 800,
          frags: 900,
          dropped_capture_points: 200,
          wins: 520,
        };
        const base = { battles: 100, spotted: 80, frags: 90, dropped_capture_points: 20, wins: 52 };
        const v1 = P1.calculateWN8(expected, Object.assign({}, base, { damage_dealt: d1 * 100 }));
        const v2 = P1.calculateWN8(
          expected,
          Object.assign({}, base, { damage_dealt: (d1 + extra) * 100 }),
        );
        // В физическом домене (avgDmg <= 4000) WN8 — число, не null.
        assert.ok(v1 !== null && v2 !== null, v1 + ' -> ' + v2);
        assert.ok(v2 >= v1, v1 + ' -> ' + v2);
      }),
      OPTS,
    );
    // За физическими капами — честный null, а не монотонно растущая выдумка:
    // avgDmg 19626 при expected 1500 даёт WN8 >> капа 20000.
    const expected = {
      battles: 1000,
      damage_dealt: 1500000,
      spotted: 800,
      frags: 900,
      dropped_capture_points: 200,
      wins: 520,
    };
    const base = { battles: 100, spotted: 80, frags: 90, dropped_capture_points: 20, wins: 52 };
    assert.equal(
      P1.calculateWN8(expected, Object.assign({}, base, { damage_dealt: 1962600 })),
      null,
    );
  });

  test('25: дельты снапшотов — победы не больше боёв, всё неотрицательно', () => {
    const snap = fc.record({
      day: fc.integer({ min: 1, max: 28 }),
      regularBattles: nonNeg,
      wins: nonNeg,
      damageDealt: nonNeg,
    });
    fc.assert(
      fc.property(fc.array(snap, { maxLength: 12 }), (rows) => {
        const snaps = rows.map((r) => ({
          date: '2026-11-' + String(r.day).padStart(2, '0'),
          regularBattles: r.regularBattles,
          wins: r.wins,
          damageDealt: r.damageDealt,
        }));
        for (const d of Trend.snapshotDeltas(snaps)) {
          assert.ok(d.battles > 0 && d.wins >= 0 && d.wins <= d.battles && d.damage >= 0);
          assert.ok(Number.isFinite(d.battles + d.wins + d.damage));
        }
      }),
      OPTS,
    );
  });

  test('25: rollout монотонна по проценту и детерминирована', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (seed, p1, p2) => {
          const lo = Math.min(p1, p2);
          const hi = Math.max(p1, p2);
          if (S.isInRollout(seed, lo)) assert.equal(S.isInRollout(seed, hi), true);
          assert.equal(S.rolloutBucketPercent(seed), S.rolloutBucketPercent(seed));
          const bucket = S.rolloutBucketPercent(seed);
          assert.ok(bucket >= 0 && bucket <= 100);
        },
      ),
      OPTS,
    );
  });

  test('25: checksum ловит любую порчу числового поля', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1000000, max: 1000000 }),
        fc.integer({ min: 1, max: 1000 }),
        (v, delta) => {
          const obj = S.withChecksum({ battles: v, nested: { wins: v } });
          assert.equal(S.verifyChecksum(obj).ok, true);
          assert.equal(S.verifyChecksum(Object.assign({}, obj, { battles: v + delta })).ok, false);
        },
      ),
      OPTS,
    );
  });
}
