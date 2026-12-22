// Blitz Stats — тесты career-floor-core.js (распил порция 24): строгие
// счётчики/округление, белое эхо со срезом секретов, санитизация и
// слияние полов вынесены из career-floor.js дословно, API родителя
// прежний, реэкспорты — те же ссылки.
// Запуск: node --test tools/career-floor-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../career-floor-core.js');
const CF = requireHere('../career-floor.js');

test('реэкспорт из career-floor.js — те же ссылки (===), API прежний', () => {
  assert.deepEqual(Object.keys(CF).sort(), [
    'FLOOR_KEYS',
    'applyCareerFloor',
    'careerCounters',
    'clearLoadedCareerMaps232',
    'mergeCareerFloor',
  ]);
  assert.equal(CF.clearLoadedCareerMaps232, Core.clearLoadedCareerMaps232);
  assert.equal(CF.careerCounters, Core.careerCounters);
  assert.equal(CF.mergeCareerFloor, Core.mergeCareerFloor);
  // CM20: FLOOR_KEYS родителя — копия, мутация снаружи ядро не трогает.
  assert.notEqual(CF.FLOOR_KEYS, Core.FLOOR_KEYS);
  assert.deepEqual(CF.FLOOR_KEYS, Core.FLOOR_KEYS);
  CF.FLOOR_KEYS.push('HACK');
  assert.equal(Core.FLOOR_KEYS.includes('HACK'), false);
});

test('num/nonNeg: только целый неотрицательный safe-integer', () => {
  assert.equal(Core.num(0), 0);
  assert.equal(Core.num(29209), 29209);
  assert.equal(Core.nonNeg(7), 7);
  for (const bad of [-1, 1.5, '100', true, NaN, Infinity, 1e308, null, undefined, {}]) {
    assert.equal(Core.num(bad), null, String(bad));
  }
});

test('roundRatio/pctOf: точное half-up, невозможное — null', () => {
  assert.equal(Core.pctOf(2675, 100000), 2.68);
  assert.equal(Core.pctOf(18095, 29209), 61.95);
  assert.equal(Core.roundRatio(5, 3, 1), 2);
  assert.equal(Core.roundRatio(1, 8, 100), 0.13);
  assert.equal(Core.pctOf(101, 100), null);
  assert.equal(Core.pctOf(1, 0), null);
  assert.equal(Core.roundRatio(null, 10, 100), null);
  assert.equal(Core.roundRatio(10, 0, 100), null);
});

test('validAccountId/sameAccount: канонический id, чужой не свой', () => {
  assert.equal(Core.validAccountId(596244581), 596244581);
  assert.equal(Core.validAccountId('596244581'), 596244581);
  for (const bad of [0, -1, 1.5, '0123', 'abc', '', NaN, null]) {
    assert.equal(Core.validAccountId(bad), null, String(bad));
  }
  assert.equal(Core.sameAccount({ accountId: '42' }, 42), true);
  assert.equal(Core.sameAccount({ accountId: 43 }, 42), false);
  assert.equal(Core.sameAccount(null, 42), false);
  const evil = {};
  Object.defineProperty(evil, 'accountId', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(Core.sameAccount(evil, 42), false);
});

test('cleanEcho: белый список, секреты срезаны на любой глубине', () => {
  const out = Core.cleanEcho({
    accountId: 42,
    regularBattles: 100,
    apiKey: 'TOP',
    clanStats: { name: 'ABC', token: 'T', nested: { sessionId: 'S', ok: 1 } },
    ratingView: { arr: [1, { cookieValue: 'C', v: 2 }] },
    unknownField: 'drop',
  });
  assert.equal(out.accountId, 42);
  assert.equal(out.regularBattles, 100);
  assert.equal('apiKey' in out, false);
  assert.equal('unknownField' in out, false);
  assert.deepEqual(out.clanStats, { name: 'ABC', nested: { ok: 1 } });
  assert.deepEqual(out.ratingView, { arr: [1, { v: 2 }] });
  assert.equal(Core.cleanEcho(null), null);
  assert.equal(Core.cleanEcho([1]), null);
});

test('cleanFloorEcho: только accountId и счётчики пола', () => {
  assert.deepEqual(
    Core.cleanFloorEcho({ accountId: '42', regularBattles: 100, wins: 'x', apiKey: 'T' }),
    { accountId: 42, regularBattles: 100, wins: null },
  );
  assert.equal(Core.cleanFloorEcho(null), null);
});

test('careerCounters/sanitizeCounters: невозможное — null, не факт', () => {
  const out = Core.careerCounters({
    regularBattles: 100,
    wins: 101,
    losses: 60,
    damageDealt: 3000000,
    survived: 40,
    ratedBattles: 10,
    ratedWins: 8,
    ratedLosses: 8,
    tournamentBattles: 10000001,
  });
  assert.equal(out.wins, null);
  assert.equal(out.damageDealt, null);
  assert.equal(out.ratedWins, null);
  assert.equal(out.ratedLosses, null);
  assert.equal(out.tournamentBattles, null);
  assert.equal(out.survived, 40);
  assert.equal(Core.careerCounters(null), null);
  assert.equal(Core.careerCounters({}), null);
  // KR16-230: фрагмент без фактов — null целиком.
  assert.equal(Core.careerCounters({ damageDealt: 1000 }), null);
  assert.equal(Core.careerCounters({ regularBattles: 99999999, wins: 5 }), null);
});

test('JN30-230: полная карьера невозможна целиком — объект, все поля null', () => {
  const c = Core.careerCounters({
    regularBattles: 20000000,
    wins: 9000000,
    losses: 9000000,
    survived: 9000000,
    damageDealt: 9000000000,
    damageReceived: 9000000000,
    xp: 9000000000,
    frags: 9000000,
    ratedBattles: 20000000,
    ratedWins: 9000000,
    ratedLosses: 9000000,
    ratedDamageDealt: 9000000000,
    tournamentBattles: 20000000,
  });
  // Проверка wins и соседних полей null-safe: объект, не краш.
  assert.deepEqual(c, {
    regularBattles: null,
    wins: null,
    losses: null,
    damageDealt: null,
    damageReceived: null,
    xp: null,
    frags: null,
    survived: null,
    ratedBattles: null,
    ratedWins: null,
    ratedLosses: null,
    ratedDamageDealt: null,
    tournamentBattles: null,
  });
  // Слияние такого объекта пола не фабрикует.
  assert.equal(Core.mergeCareerFloor(c, c), null);
  assert.equal(Core.mergeCareerFloor(c, { regularBattles: 100, wins: 60 }).regularBattles, 100);
  // Getter-safe: бросающий wins и flip ratedBattles читаются один
  // раз, соседние валидные поля живут.
  const evil = { regularBattles: 100, ratedBattles: 10, ratedWins: 6 };
  Object.defineProperty(evil, 'wins', {
    get() {
      throw new Error('boom');
    },
  });
  const safe = Core.careerCounters(evil);
  assert.equal(safe.wins, null);
  assert.equal(safe.regularBattles, 100);
  assert.equal(safe.ratedWins, 6);
  let reads = 0;
  const flip = { regularBattles: 100, wins: 60 };
  Object.defineProperty(flip, 'ratedBattles', {
    get() {
      reads++;
      return reads === 1 ? 10 : 99999999;
    },
  });
  assert.equal(Core.careerCounters(flip).ratedBattles, 10);
  assert.equal(reads, 1);
});

test('mergeCareerFloor: максимум по счётчикам, входы не мутируются', () => {
  const a = { regularBattles: 100, wins: 60, losses: 40, tournamentBattles: 5 };
  const b = { regularBattles: 90, wins: 55, losses: 35, ratedBattles: 10, ratedWins: 6 };
  const merged = Core.mergeCareerFloor(a, b);
  assert.equal(merged.regularBattles, 100);
  assert.equal(merged.wins, 60);
  assert.equal(merged.ratedBattles, 10);
  assert.equal(merged.tournamentBattles, 5);
  assert.deepEqual(a, { regularBattles: 100, wins: 60, losses: 40, tournamentBattles: 5 });
  assert.equal(Core.mergeCareerFloor(null, null), null);
});

test('mergeCareerFloor: Frankenstein-эпохи — замыкание пола DH1404D16-ZDT01', () => {
  // Победы и поражения — lifetime-полы: бои не меньше их суммы,
  // слияние ассоциативно и не зависит от группировки источников.
  const merged = Core.mergeCareerFloor(
    { regularBattles: 100, wins: 90, losses: 10, damageDealt: 100000 },
    { regularBattles: 100, wins: 10, losses: 90, damageDealt: 90000 },
  );
  assert.equal(merged.wins + merged.losses <= merged.regularBattles, true);
  assert.equal(merged.wins, 90);
  assert.equal(merged.losses, 90);
  assert.equal(merged.regularBattles, 180);
});

test('applyCareerFloor родителя: пол поднимает сброшенный сезон', () => {
  const { career, floor } = CF.applyCareerFloor(
    {
      accountId: 596244581,
      regularBattles: 29209,
      wins: 18095,
      losses: 10800,
      ratedBattles: 10,
      ratedWins: 5,
      ratedLosses: 5,
      tournamentBattles: null,
    },
    {
      floor: {
        accountId: 596244581,
        regularBattles: 29209,
        wins: 18095,
        ratedBattles: 6893,
        ratedWins: 4000,
        ratedLosses: 2800,
        tournamentBattles: 2969,
      },
    },
  );
  assert.equal(career.ratedBattles, 6893);
  assert.equal(career.tournamentBattles, 2969);
  assert.equal(career.totalBattles, 39071);
  assert.equal(floor.accountId, 596244581);
});
