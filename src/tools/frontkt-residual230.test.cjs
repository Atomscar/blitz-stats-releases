// frontkt-residual230.test.cjs — KT-230: известные значения ремонта
// residual-фронта KT (числа/статистика), синтетика. Невозможное —
// null, не 0 и не фабрикованная дельта; официальные цифры владельца
// 61.95/1841/39071 проходят как контроль.
// Запуск: node --test tools/frontkt-residual230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const ids = require('../wg-accuracy-ids.js');
const veh = require('../wg-accuracy-vehicle.js');
const maint = require('../wg-accuracy-maintenance.js');
const per = require('../period-tanks230.js');
const tr = require('../trend-stats.js');
const cf = require('../career-floor-core.js');

test('KT контроль: известные значения владельца целы', () => {
  assert.equal(ids.pct2(18095, 29209), 61.95);
  assert.equal(cf.pctOf(18095, 29209), 61.95);
  assert.equal(cf.roundRatio(53773769, 29209, 1), 1841); // 1841*29209 точно
  const echo = cf.cleanEcho({
    totalBattles: 39071,
    regularBattles: 29209,
    wins: 18095,
    winrate: 61.95,
    // Фаза31: avgDamage сверяется с damageDealt/regularBattles
    // (reconcileDerived) — без счётчика урона среднее не факт.
    damageDealt: 1841 * 29209,
    avgDamage: 1841,
  });
  assert.equal(echo.totalBattles, 39071);
  assert.equal(echo.winrate, 61.95);
  assert.equal(echo.avgDamage, 1841);
});

test('KT01-KT03 ids: lowercase ISO, naive timestamp, wrReachable экспонента', () => {
  const k = ids.battleEntryKey({ tankId: 7, battles: 1, lastBattleTime: '2026-01-01T12:00:00Z' });
  assert.equal(ids.isoDatePrefixValid('2026-01-01t12:00:00z'), true);
  assert.equal(
    ids.battleEntryKey({ tankId: 7, battles: 1, lastBattleTime: '2026-01-01t12:00:00z' }),
    k,
  );
  assert.equal(
    ids.battleEntryKey({ tankId: 7, battles: 1, lastBattleTime: '2026-01-01T12:00:00' }),
    null,
  );
  assert.equal(ids.wrReachable(1e-7, 1), false);
  assert.equal(ids.wrReachable(50, 1), false);
  assert.equal(ids.wrReachable(66.67, 12), true);
});

test('KT04-KT06 vehicle: snapshot modules, alias side, целые ТТХ', () => {
  let calls = 0;
  const entry = { tank_id: 7, default_profile: { hp: 1000 } };
  Object.defineProperty(entry, 'modules', {
    get() {
      calls++;
      return calls === 1 ? { 1: { type: 'gun', name: 'G' } } : null;
    },
  });
  assert.equal(veh.parseVehicleProfile({ data: { 7: entry } }, 7).hp, 1000);
  const armor = veh.parseVehicleProfile(
    {
      data: {
        7: {
          tank_id: 7,
          default_profile: {
            hp: 1500,
            armor: { hull: { front: 100, sides: 'x', side: 50, rear: 40 } },
          },
        },
      },
    },
    7,
  );
  assert.equal(armor.armor.hull.sides, 50);
  const frac = veh.parseVehicleProfile(
    {
      data: {
        7: {
          tank_id: 7,
          default_profile: {
            hp: 1500,
            turret: { view_range: 280.5 },
            engine: { power: 750.5 },
            weight: 50000.5,
            armor: { hull: { front: 100.5 } },
          },
        },
      },
    },
    7,
  );
  assert.equal(frac.viewRange, null);
  assert.equal(frac.enginePower, null);
  assert.equal(frac.weight, null);
  assert.equal(frac.armor.hull, null);
});

test('KT07-KT08 maintenance: пробельный URL и getter status — не сеть', async () => {
  const pWs = maint.createMaintenanceProber({
    buildUrl: () => '   ',
    fetchText: async () => {
      throw new Error('ENOTFOUND');
    },
    throttleMs: 0,
  });
  assert.equal((await pWs('auth')).verdict, 'unknown');
  const pGetter = maint.createMaintenanceProber({
    buildUrl: () => 'https://example.invalid',
    fetchText: async () => ({
      get status() {
        throw new Error('x');
      },
      error: null,
    }),
    throttleMs: 0,
  });
  assert.equal((await pGetter('maintenance')).verdict, 'unknown');
});

test('KT09 period: невозможная база carry-forward не фабрикует дельту', () => {
  const snaps = {
    '2026-01-01': { 7: { b: 10, w: 10, d: 200000 } },
    '2026-01-15': { 7: { b: 5 } },
  };
  // Фаза31: снимок несёт владельца поименно (изоляция аккаунтов):
  // без метки owner null, конфликта владельца нет.
  assert.deepEqual(per.stateAt(snaps, '2026-01-15')['7'], {
    b: 5,
    w: null,
    d: null,
    owner: null,
    ownerConflict: false,
  });
  const rows = per.perTankPeriod(
    snaps,
    [{ tankId: 7, battles: 15, wins: 12, damageTotal: 300000, name: 'X' }],
    30,
    '2026-02-14',
  ).rows;
  assert.equal(rows[0].winrate, null);
  assert.equal(rows[0].avgDamage, null);
});

test('KT10-KT13 trend: невалидная строка, scrub, даты', () => {
  const subset = tr.aggregate([
    { battles: 10, wins: 5, damage: 20000 },
    { battles: 'x', wins: 5, damage: 20000 },
  ]);
  assert.equal(subset.battles, null);
  assert.equal(subset.winrate, null);
  const ins = tr.insufficient(
    'x\ntoken=SYNTHETIC123',
    1,
    20,
    30,
    'key=SYNTHETIC456 Authorization: Bearer SYNTHETIC789',
  );
  assert.equal(/SYNTHETIC/.test(ins.source + ' ' + ins.message), false);
  assert.equal(/\n/.test(ins.source), false);
  assert.equal(tr.dayDiff('bad', '2026-01-01'), null);
  assert.equal(tr.dayDiff('2026-02-31', '2026-03-01'), null);
  assert.notEqual(tr.dayKey(tr.gameDayKey(-62167219200000)), '');
});

test('KT14-KT18 career: roundRatio, секреты, эхо, merge, мутация', () => {
  assert.equal(cf.roundRatio(1, 2, 2.5), null);
  assert.equal(cf.roundRatio(1, 2, 0), null);
  assert.equal(cf.roundRatio(-5, 10, 100), null);
  assert.equal(cf.pctOf(1.5, 10), null);
  const echo = cf.cleanEcho({
    accountId: 1,
    ratingView: {
      mySessionId: 'SYN1',
      userAuth: 'SYN2',
      xCookieValue: 'SYN3',
      myBearer: 'SYN4',
      sessionId: 'SYN5',
    },
  });
  assert.equal(/SYN[1-5]/.test(JSON.stringify(echo)), false);
  const echo2 = cf.cleanEcho({
    accountId: 1,
    winrate: 9999,
    totalBattles: 1000000000000,
    avgDamage: -5,
  });
  assert.equal(echo2.winrate, null);
  assert.equal(echo2.totalBattles, null);
  assert.equal(echo2.avgDamage, null);
  const merged = cf.mergeCareerFloor(
    { regularBattles: 100, wins: 90, losses: 10, damageDealt: 100000 },
    { regularBattles: 100, wins: 10, losses: 90, damageDealt: 1900000 },
  );
  assert.equal(merged.damageDealt, 1900000);
  assert.equal(merged.wins, 90);
  const inp = { regularBattles: 100, wins: 150 };
  assert.equal(cf.sanitizeCounters(inp).wins, null);
  assert.equal(inp.wins, 150);
});
