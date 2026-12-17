// BX10-230: self-check-core8.js (валидация периодов) — прямой unit,
// раньше модуль не имел ни одного упоминания в тестах.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPeriodValidators } = require('../self-check-core8.js');

function makeValidators(career) {
  const findings = [];
  const derivedCalls = [];
  const validators = createPeriodValidators({
    add: (code, path) => findings.push({ code, path }),
    percent: () => {},
    nonNegative: () => {},
    derived: (_obj, path, field, want) => derivedCalls.push({ path, field, want }),
    career: career || null,
    pick: (obj, _path, fields, bools) => {
      for (const k of Object.keys(obj)) {
        if (!fields.includes(k) && !bools.includes(k)) delete obj[k];
      }
    },
    validateBattleBlock: (raw) => (raw && typeof raw === 'object' ? { ...raw } : null),
    BATTLE_FIELDS: ['battles', 'wins', 'losses', 'damage', 'winrate', 'avgDamage'],
  });
  return { ...validators, findings, derivedCalls };
}

test('self-check-core8: противоречивая мета периода флажится и чинится', () => {
  const { validatePeriod, findings } = makeValidators();
  const out = validatePeriod(
    { battles: 10, wins: 5, available: false, hasData: true, exact: true, shortHistory: true },
    'dynamics.period',
  );
  assert.equal(out.hasData, false);
  assert.equal(out.exact, false); // exact+shortHistory: exact сбрасывается
  assert.ok(findings.some((f) => f.code === 'period-meta-inconsistent'));
});

test('self-check-core8: дата из будущего и from>to зануляются', () => {
  const { validatePeriod } = makeValidators();
  const out = validatePeriod(
    { battles: 1, date: '2999-01-01', fromDate: '2026-12-10', toDate: '2026-12-01' },
    'dynamics.period',
  );
  assert.equal(out.date, null);
  assert.equal(out.fromDate, null);
  assert.equal(out.toDate, null);
});

test('self-check-core8: bounds — белый список, чужие ключи не едут', () => {
  const { validatePeriod } = makeValidators();
  const out = validatePeriod(
    {
      battles: 1,
      apiKey: 'SECRET',
      bounds: { fromDate: '2026-12-01', toDate: '2026-12-10', exact: true, apiKey: 'SECRET' },
    },
    'dynamics.period',
  );
  assert.equal(out.apiKey, undefined);
  assert.deepEqual(out.bounds, { fromDate: '2026-12-01', toDate: '2026-12-10', exact: true });
});

test('self-check-core8: scrubUnavailable пересчитывает winrate/avgDamage из счётчиков', () => {
  const { scrubUnavailablePeriod } = makeValidators();
  const out = scrubUnavailablePeriod({
    battles: 100,
    wins: 10,
    losses: 90,
    damage: 100000,
    winrate: 99,
    avgDamage: 9999,
    apiKey: 'SECRET',
  });
  assert.equal(out.winrate, 10);
  assert.equal(out.avgDamage, 1000);
  assert.equal(out.apiKey, undefined);
});

test('self-check-core8: scrubUnavailable wins>battles и 0 боёв — честные null', () => {
  const { scrubUnavailablePeriod } = makeValidators();
  const bad = scrubUnavailablePeriod({ battles: 5, wins: 9, winrate: 50 });
  assert.equal(bad.wins, null);
  const zero = scrubUnavailablePeriod({ battles: 0, wins: 0, winrate: 50, avgDamage: 100 });
  assert.equal(zero.winrate, null);
  assert.equal(zero.avgDamage, null);
});
