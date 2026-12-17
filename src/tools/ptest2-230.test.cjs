// ptest2-230.test.cjs — ПТЕСТ2-230 (2.3.0): property-тесты статистики
// и форматов на fast-check (уже в devDependencies — новой зависимости нет).
// Оракулы независимые: ожидаемое считается из спецификации в тесте, не
// повторяет код функции. Границы ровно на пороге (==) — отдельно.
// Неизвестное/невозможное — честный null («—» в UI), не NaN/0/clamp.
// Seed фиксирован и печатается: падение воспроизводимо одной командой.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let fc;
try {
  fc = require('fast-check');
} catch {
  fc = null;
}

const SEED = 20261212;
console.log('[ПТЕСТ2-230] seed=' + SEED + ' fast-check=' + (fc ? 'есть' : 'НЕТ'));

if (!fc) {
  test('ПТЕСТ2-230: пропущен — нет fast-check (npm ci в src)', { skip: true }, () => {});
} else {
  const S = require('../strict-num230.js');
  const Analytics = require('../analytics229.js');
  const Charts = require('../renderer/charts228.js');
  const OPTS = { seed: SEED, numRuns: 1000 };

  // Любое значение вообще: числа, строки-числа, bool, null, массивы, объекты.
  const anything = fc.oneof(
    fc.double(),
    fc.integer(),
    fc.string(),
    fc.boolean(),
    fc.constant(null),
    fc.constant(undefined),
    fc.constant(NaN),
    fc.constant(Infinity),
    fc.constant(-Infinity),
    fc.array(fc.integer(), { maxLength: 3 }),
    fc.record({ valueOf: fc.constant(5) }),
  );

  test('ПТЕСТ2-230: strictNum — оракул: конечное число как есть, всё прочее null', () => {
    fc.assert(
      fc.property(anything, (v) => {
        const expected = typeof v === 'number' && Number.isFinite(v) ? (v === 0 ? 0 : v) : null; // -0 нормализуется
        assert.equal(S.strictNum(v), expected, 'тип входа: ' + typeof v);
      }),
      OPTS,
    );
  });

  test('ПТЕСТ2-230: strictNum не превращает мусор в цифру (5-строка/true/пусто)', () => {
    for (const v of ['5', '5.0', '', ' ', true, false, null, undefined, [], [5], {}, NaN]) {
      assert.equal(S.strictNum(v), null, String(v));
    }
    assert.equal(Object.is(S.strictNum(-0), 0), true); // ПЧИС2-230: -0 -> +0
    assert.equal(S.strictNum(61.95), 61.95);
  });

  test('ПТЕСТ2-230: strictCount — целое >=0 как есть, прочее null; 0 на пороге', () => {
    fc.assert(
      fc.property(anything, (v) => {
        const expected =
          typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? (v === 0 ? 0 : v) : null;
        assert.equal(S.strictCount(v), expected, 'тип входа: ' + typeof v);
      }),
      OPTS,
    );
    assert.equal(S.strictCount(0), 0);
    assert.equal(S.strictCount(-1), null);
    assert.equal(S.strictCount(0.5), null);
  });

  test('ПТЕСТ2-230: strictPct — 0 и 100 на пороге проходят, за порогом null без clamp', () => {
    fc.assert(
      fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), (v) => {
        const expected = v >= 0 && v <= 100 ? (v === 0 ? 0 : v) : null;
        assert.equal(S.strictPct(v), expected, 'вход: ' + v);
      }),
      OPTS,
    );
    assert.equal(S.strictPct(0), 0);
    assert.equal(S.strictPct(100), 100);
    assert.equal(S.strictPct(100.000001), null);
    assert.equal(S.strictPct(-0.000001), null);
    assert.equal(S.strictPct('61.95'), null);
  });

  test('ПТЕСТ2-230: strictPos/strictId — строго больше нуля, id целое', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), (v) => {
        assert.equal(S.strictPos(v), v > 0 && Number.isFinite(v) ? v : null);
        assert.equal(S.strictId(v), Number.isSafeInteger(v) && v > 0 ? v : null);
      }),
      OPTS,
    );
    assert.equal(S.strictPos(0), null);
    assert.equal(S.strictId(0), null);
  });

  test('ПТЕСТ2-230: normalizeId — roundtrip безопасных id, мусор null', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (id) => {
        assert.equal(S.normalizeId(id), id);
        assert.equal(S.normalizeId(String(id)), id);
      }),
      OPTS,
    );
    for (const v of ['0', '01', ' 12', '12 ', '+12', '12x', '1e3', 1.5, 0, -3, true, null]) {
      assert.equal(S.normalizeId(v), null, String(v));
    }
  });

  // ПЧИС2-230 исправлено: normalizeId отклоняет строковый id > 2^53
  // ('9007199254740993' не округляется в ...992),
  // как ipc-validate такой id честно отклоняет. Убрать todo после фикса.
  test('ПТЕСТ2-230: normalizeId отклоняет строковый id > MAX_SAFE_INTEGER', () => {
    assert.equal(S.normalizeId('9007199254740993'), null);
    assert.equal(S.normalizeId('9999999999999999'), null);
  });

  test('ПТЕСТ2-230: validDateStr — оракул календаря incl. високосные', () => {
    const daysInMonth = (y, m) =>
      [
        31,
        (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
      ][m - 1];
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2100 }),
        fc.integer({ min: 0, max: 13 }),
        fc.integer({ min: 0, max: 32 }),
        (y, m, d) => {
          const s = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
          const expected = m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
          assert.equal(S.validDateStr(s), expected, s);
        },
      ),
      OPTS,
    );
    for (const s of ['2026-1-01', '2026/01/01', ' 2026-01-01', '', null, 20260101]) {
      assert.equal(S.validDateStr(s), false, String(s));
    }
  });

  test('ПТЕСТ2-230: bayesShrinkRate — оракул формулы, диапазон [0,100]%', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100000 }),
        fc.integer({ min: 0, max: 100000 }),
        (battles, winsRaw) => {
          const wins = Math.min(winsRaw, battles);
          const r = Analytics.bayesShrinkRate(wins, battles);
          // Независимый оракул: prior 50% весом 30 боёв (спецификация модуля).
          const expectedRate = (wins + 0.5 * 30) / (battles + 30);
          assert.ok(r && Math.abs(r.rate - expectedRate) < 1e-12, JSON.stringify(r));
          assert.ok(r.ratePct >= 0 && r.ratePct <= 100);
          assert.ok(Math.abs(r.ratePct - r.rate * 100) < 1e-9);
        },
      ),
      OPTS,
    );
  });

  test('ПТЕСТ2-230: bayesShrinkRate мета-морфика — победа не снижает, масштаб тянет к факту', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10000 }),
        fc.integer({ min: 0, max: 10000 }),
        (battles, winsRaw) => {
          const wins = Math.min(winsRaw, battles);
          const base = Analytics.bayesShrinkRate(wins, battles).rate;
          if (wins < battles) {
            const more = Analytics.bayesShrinkRate(wins + 1, battles).rate;
            assert.ok(more > base, 'победа снизила оценку');
          }
          // Тот же WR на ×10 боёв — оценка ближе к фактическому WR.
          const scaled = Analytics.bayesShrinkRate(wins * 10, battles * 10).rate;
          const fact = wins / battles;
          assert.ok(Math.abs(scaled - fact) <= Math.abs(base - fact) + 1e-12);
        },
      ),
      OPTS,
    );
  });

  test('ПТЕСТ2-230: bayesShrinkRate — невозможное честно null, не NaN/процент', () => {
    fc.assert(
      fc.property(anything, anything, (w, b) => {
        const r = Analytics.bayesShrinkRate(w, b);
        const valid = Number.isInteger(w) && Number.isInteger(b) && b > 0 && w >= 0 && w <= b;
        if (!valid) assert.equal(r, null, 'типы w/b: ' + typeof w + '/' + typeof b);
        else assert.ok(Number.isFinite(r.ratePct));
      }),
      OPTS,
    );
    assert.equal(Analytics.bayesShrinkRate(0, 0), null);
    assert.equal(Analytics.bayesShrinkRate('60', 100), null);
  });

  test('ПТЕСТ2-230: fmtPct (charts228) — оракул: 0..100 формат, прочее «—»', () => {
    fc.assert(
      fc.property(anything, (v) => {
        const out = Charts.fmtPct(v);
        assert.ok(!out.includes('NaN') && !out.includes('undefined'), out);
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) {
          assert.equal(
            out,
            v > 0 && v < 0.005
              ? '<0,01%'
              : v > 99.995 && v < 100
                ? '99,99%'
                : v.toFixed(2).replace('.', ',') + '%',
          ); // Ф31: честные края
        } else {
          assert.equal(out, '—', 'тип входа: ' + typeof v);
        }
      }),
      OPTS,
    );
    assert.equal(Charts.fmtPct(61.95), '61,95%');
    assert.equal(Charts.fmtPct(100), '100,00%');
    assert.equal(Charts.fmtPct(100.01), '—');
  });

  test('ПТЕСТ2-230: fmtInt/fmtDate — мусор «—», валидное без NaN', () => {
    fc.assert(
      fc.property(anything, (v) => {
        const out = Charts.fmtInt(v);
        assert.ok(!out.includes('NaN') && !out.includes('undefined'), out);
        if (typeof v !== 'number' || !Number.isFinite(v)) assert.equal(out, '—');
      }),
      OPTS,
    );
    assert.equal(Charts.fmtDate('2026-12-12'), '12.12');
    assert.equal(Charts.fmtDateFull('2026-12-12'), '12.12.2026');
  });
}
