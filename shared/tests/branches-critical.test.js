// Добивка веток критичных функций до 100% (план §1.1: mastery,
// periods, session — 100%). Каждая ветка — осмысленный случай:
// дефолты без аргументов, отсутствующие сырые счётчики, нулевые
// дельты, мусор в снимках. Проверяется скриптом
// scripts/check-critical-coverage.mjs.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

const INFO = {
  nickname: 'KoJlu6pu_B_qpoKyce_',
  updated_at: 1765400000,
  statistics: {
    all: {
      battles: 29209,
      wins: 18095,
      losses: 11114,
      damage_dealt: 29209 * 1841,
      damage_received: 40000000,
      frags: 35000,
      spotted: 30000,
      hits: 83860,
      shots: 100000,
      survived_battles: 13159,
      xp: 29209 * 500,
    },
    rating: { battles: 6893, wins: 4200, losses: 2693, damage_dealt: 6893 * 1741, mm_rating: 1234 },
  },
};
const CAREER = C.buildCareer(596244581, INFO);
const TODAY = '2026-12-10';

describe('ветки: gameDay / gameDayTz без аргументов', () => {
  it('gameDay() — сегодня, формат YYYY-MM-DD', () => {
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDay())).toBe(true);
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDay(null))).toBe(true);
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDay(undefined))).toBe(true);
  });

  it('gameDayTz() — сегодня в Europe/Warsaw', () => {
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDayTz())).toBe(true);
    expect(C.gameDayTz(null, 'Europe/Warsaw')).toBe(C.gameDayTz(new Date(), 'Europe/Warsaw'));
  });
});

describe('ветки: periodDelta — отсутствующие счётчики и нулевые дельты', () => {
  it('career null → пустая карьера, дельты 0, winrate null', () => {
    const d = C.periodDelta(
      null,
      { '2026-12-03': { battles: 100, wins: 60, damage: 180000 } },
      7,
      TODAY,
    );
    expect(d.hasData).toBe(true);
    expect(d.battles).toBe(0);
    expect(d.winrate).toBeNull();
    expect(d.avgDamage).toBeNull();
  });

  it('periodDelta без todayStr — считается от текущего игрового дня', () => {
    const today = C.gameDay();
    const target = new Date(Date.parse(today + 'T00:00:00Z') - 7 * 864e5)
      .toISOString()
      .slice(0, 10);
    const snaps = { [target]: { battles: 29109, wins: 18035, damage: 53593769 } };
    const d = C.periodDelta(CAREER, snaps, 7);
    expect(d.hasData).toBe(true);
    expect(d.exact).toBe(true);
    expect(d.battles).toBe(100);
  });

  it('карьера без сырых счётчиков и винрейта → survival/accuracy/*VsCareer null', () => {
    const bare = { regularBattles: 29209, wins: 18095, damageDealt: 53773769 }; // без winrate/survived/hits/shots/xp/frags
    const snaps = {
      '2026-12-03': {
        battles: 29109,
        wins: 18035,
        damage: 53593769,
        survived: 13059,
        hits: 83060,
        shots: 99000,
        xp: 14554500,
        frags: 34900,
      },
    };
    const d = C.periodDelta(bare, snaps, 7, TODAY);
    expect(d.battles).toBe(100);
    expect(d.winrate).toBe(60);
    expect(d.avgDamage).toBe(1800);
    expect(d.survival).toBeNull();
    expect(d.accuracy).toBeNull();
    expect(d.avgXp).toBeNull();
    expect(d.fragsPerBattle).toBeNull();
    expect(d.winrateVsCareer).toBeNull();
    expect(d.avgDamageVsCareer).toBeNull();
    expect(d.survivalVsCareer).toBeNull();
    expect(d.accuracyVsCareer).toBeNull();
  });

  it('снимок равен карьере (0 боёв за период) → winrate/avgDamage null, accuracy null', () => {
    const snaps = {
      '2026-12-03': {
        battles: 29209,
        wins: 18095,
        damage: 53773769,
        survived: 13159,
        hits: 83860,
        shots: 100000,
        xp: 14604500,
        frags: 35000,
      },
    };
    const d = C.periodDelta(CAREER, snaps, 7, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.battles).toBe(0);
    expect(d.winrate).toBeNull();
    expect(d.avgDamage).toBeNull();
    expect(d.survival).toBeNull(); // db=0
    expect(d.accuracy).toBeNull(); // dShots=0
    expect(d.avgXp).toBeNull();
  });
});

describe('ветки: computePeriodDynamics — фильтр, today без сырых полей', () => {
  it('без todayStr — от текущего игрового дня', () => {
    const today = C.gameDay();
    const target = new Date(Date.parse(today + 'T00:00:00Z') - 7 * 864e5)
      .toISOString()
      .slice(0, 10);
    const snaps = {
      [target]: { battles: 29109, wins: 18035, damage: 53593769, accountId: 596244581 },
    };
    const dyn = C.computePeriodDynamics(CAREER, snaps, null, undefined, 596244581);
    expect(dyn.week.battles).toBe(100);
    expect(dyn.today.hasData).toBe(false);
  });

  it('accountId не задан — чужие снимки НЕ фильтруются (myId null)', () => {
    const snaps = {
      '2026-12-03': { battles: 29109, wins: 18035, damage: 53593769, accountId: 111 },
    };
    const dyn = C.computePeriodDynamics(CAREER, snaps, null, TODAY);
    expect(dyn.week.battles).toBe(100);
  });

  it('snapshots null → все периоды без данных, today — по базе', () => {
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(CAREER, null, base, TODAY, 596244581);
    expect(dyn.today.hasData).toBe(true);
    expect(dyn.today.battles).toBe(10);
    expect(dyn.week.hasData).toBe(false);
    expect(dyn.month.hasData).toBe(false);
    expect(dyn.days90.hasData).toBe(false);
    expect(dyn.year.hasData).toBe(false);
  });

  it('accountId строкой: today считается (dailyBaseValid без проверки id), а снимки фильтруются строго', () => {
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      accountId: 596244581,
    };
    const snaps = {
      '2026-12-03': { battles: 29109, wins: 18035, damage: 53593769, accountId: 596244581 },
    };
    const dyn = C.computePeriodDynamics(CAREER, snaps, base, TODAY, '596244581');
    expect(dyn.today.hasData).toBe(true); // id не проверяется (typeof !== 'number')
    expect(dyn.week.hasData).toBe(false); // 596244581 !== '596244581' — строгое сравнение
  });

  it('today без сырых полей базы → survival/accuracy/avgXp/fragsPerBattle null', () => {
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(CAREER, {}, base, TODAY, 596244581);
    expect(dyn.today.hasData).toBe(true);
    expect(dyn.today.battles).toBe(10);
    expect(dyn.today.winrate).toBe(50);
    expect(dyn.today.avgDamage).toBe(1800);
    expect(dyn.today.damage).toBe(18000);
    expect(dyn.today.survival).toBeNull();
    expect(dyn.today.accuracy).toBeNull();
    expect(dyn.today.avgXp).toBeNull();
    expect(dyn.today.fragsPerBattle).toBeNull();
  });

  it('today: база без damage → avgDamage null, damage 0; выстрелов не было → accuracy null', () => {
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      survived: 13149,
      hits: 83000,
      shots: 100000,
      xp: 14599500,
      frags: 34990,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(CAREER, {}, base, TODAY, 596244581);
    expect(dyn.today.hasData).toBe(true);
    expect(dyn.today.avgDamage).toBeNull(); // db.damage нет
    expect(dyn.today.damage).toBe(0);
    expect(dyn.today.survival).toBe(100);
    expect(dyn.today.accuracy).toBeNull(); // tShots = 0
  });

  it('today: карьера без winrate/avgDamage → *VsCareer null', () => {
    const bare = {
      regularBattles: 29209,
      wins: 18095,
      damageDealt: 53773769,
      survived: 13159,
      hits: 83860,
      shots: 100000,
      xp: 14604500,
      frags: 35000,
    };
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      survived: 13149,
      hits: 83760,
      shots: 99900,
      xp: 14599500,
      frags: 34990,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(bare, {}, base, TODAY, 596244581);
    expect(dyn.today.winrate).toBe(50);
    expect(dyn.today.winrateVsCareer).toBeNull();
    expect(dyn.today.avgDamageVsCareer).toBeNull();
  });

  it('null-снимок пропускается, снимок без accountId — считается', () => {
    const snaps = {
      '2026-12-03': null,
      '2026-12-04': { battles: 29109, wins: 18035, damage: 53593769 },
    };
    const dyn = C.computePeriodDynamics(CAREER, snaps, null, TODAY, 596244581);
    expect(dyn.week.hasData).toBe(true);
    expect(dyn.week.exact).toBe(false);
    expect(dyn.week.date).toBe('2026-12-04');
    expect(dyn.week.days).toBe(6);
  });
});

describe('ветки: sessionStats / computeDailyProgress / dailyBaseValid', () => {
  it('sessionStats(null, null) и ({}, {}) — нули и null, без падения', () => {
    for (const args of [
      [null, null],
      [{}, {}],
    ]) {
      const s = C.sessionStats(args[0], args[1]);
      expect(s.battles).toBe(0);
      expect(s.damage).toBe(0);
      expect(s.wins).toBe(0);
      expect(s.winrate).toBeNull();
      expect(s.avgDamage).toBeNull();
      expect(s.beforeWinrate).toBeNull();
      expect(s.beforeAvgDamage).toBeNull();
    }
  });

  it('sessionStats: новых боёв нет — damage остаётся из сессии, before считается', () => {
    const s = C.sessionStats(
      {
        battles: 5,
        wins: 3,
        damage: 9000,
        baseBattles: 100,
        baseWins: 60,
        baseDamage: 100000,
        startedAt: 't',
      },
      { regularBattles: 100, wins: 60, damageDealt: 100000 },
    );
    expect(s.battles).toBe(5);
    expect(s.damage).toBe(9000);
    expect(s.wins).toBe(3);
    expect(s.avgDamage).toBe(1800);
    expect(s.winrate).toBe(60);
    expect(s.beforeWinrate).toBe(60);
    expect(s.beforeAvgDamage).toBe(1000);
  });

  it('computeDailyProgress: базы нет → 0 боёв, damage null', () => {
    const dp = C.computeDailyProgress(
      { targetBattles: 10, targetWinrate: 60 },
      null,
      CAREER,
      TODAY,
    );
    expect(dp.battles).toBe(0);
    expect(dp.wins).toBe(0);
    expect(dp.winrate).toBeNull();
    expect(dp.damage).toBeNull();
    expect(dp.avgDamage).toBeNull();
  });

  it('computeDailyProgress: карьера без damageDealt → damage null при ненулевых боях', () => {
    const dp = C.computeDailyProgress(
      null,
      { date: TODAY, battles: 100, wins: 60, damage: 100000 },
      { regularBattles: 105, wins: 63 },
      TODAY,
    );
    expect(dp.battles).toBe(5);
    expect(dp.winrate).toBe(60);
    expect(dp.damage).toBeNull();
    expect(dp.avgDamage).toBeNull();
    expect(dp.targetBattles).toBe(0);
  });

  it('dailyBaseValid: без accountId в базе / без accountId в вызове → проверка id пропускается', () => {
    expect(C.dailyBaseValid({ date: TODAY, battles: 100 }, { regularBattles: 105 }, TODAY, 7)).toBe(
      true,
    );
    expect(
      C.dailyBaseValid(
        { date: TODAY, battles: 100, accountId: 7 },
        { regularBattles: 105 },
        TODAY,
        null,
      ),
    ).toBe(true);
    expect(
      C.dailyBaseValid(
        { date: TODAY, battles: 100, accountId: 7 },
        { regularBattles: 105 },
        TODAY,
        undefined,
      ),
    ).toBe(true);
  });
});

describe('ветки: нулевые счётчики и отсутствующие поля (финальная добивка)', () => {
  it('periodDelta: снимок без battles/wins/damage → дельты от нуля', () => {
    const d = C.periodDelta(CAREER, { '2026-12-03': { survived: 5 } }, 7, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.battles).toBe(29209); // нет battles в снимке → 0
    expect(d.wins).toBe(18095);
    expect(d.winrate).toBe(61.95);
    expect(d.survival).toBe(45.03); // (13159-5)/29209
  });

  it('periodDelta: все сырые счётчики 0 → дельты 0, а не null', () => {
    const zero = {
      regularBattles: 29209,
      wins: 18095,
      damageDealt: 53773769,
      winrate: 61.95,
      avgDamage: 1841,
      survived: 0,
      hits: 0,
      shots: 0,
      xp: 0,
      frags: 0,
    };
    const snaps = {
      '2026-12-03': {
        battles: 29109,
        wins: 18035,
        damage: 53593769,
        survived: 0,
        hits: 0,
        shots: 0,
        xp: 0,
        frags: 0,
      },
    };
    const d = C.periodDelta(zero, snaps, 7, TODAY);
    expect(d.battles).toBe(100);
    expect(d.survival).toBe(0);
    expect(d.accuracy).toBeNull(); // dShots = 0
    expect(d.avgXp).toBe(0);
    expect(d.fragsPerBattle).toBe(0);
  });

  it('computePeriodDynamics: карьера {} и база только с датой → today 0 боёв', () => {
    const dyn = C.computePeriodDynamics(
      {},
      {},
      { date: TODAY, accountId: 596244581 },
      TODAY,
      596244581,
    );
    expect(dyn.today.hasData).toBe(true);
    expect(dyn.today.battles).toBe(0);
    expect(dyn.today.wins).toBe(0);
    expect(dyn.today.winrate).toBeNull();
    expect(dyn.today.avgDamage).toBeNull();
    expect(dyn.today.damage).toBe(0);
    expect(dyn.today.survival).toBeNull();
    expect(dyn.today.accuracy).toBeNull();
  });

  it('computePeriodDynamics: нулевые счётчики today → 0, а не null (кроме accuracy)', () => {
    const zero = {
      regularBattles: 29209,
      wins: 18095,
      damageDealt: 53773769,
      winrate: 61.95,
      avgDamage: 1841,
      survived: 0,
      hits: 0,
      shots: 0,
      xp: 0,
      frags: 0,
    };
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      survived: 0,
      hits: 0,
      shots: 0,
      xp: 0,
      frags: 0,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(zero, {}, base, TODAY, 596244581);
    expect(dyn.today.battles).toBe(10);
    expect(dyn.today.survival).toBe(0);
    expect(dyn.today.accuracy).toBeNull(); // выстрелов 0
    expect(dyn.today.avgXp).toBe(0);
    expect(dyn.today.fragsPerBattle).toBe(0);
  });

  it('computePeriodDynamics: карьера без damageDealt → tAvg null, damage 0', () => {
    const bare = {
      regularBattles: 29209,
      wins: 18095,
      survived: 13159,
      hits: 83860,
      shots: 100000,
      xp: 14604500,
      frags: 35000,
    };
    const base = {
      date: TODAY,
      battles: 29199,
      wins: 18090,
      damage: 53755769,
      survived: 13149,
      hits: 83760,
      shots: 99900,
      xp: 14599500,
      frags: 34990,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(bare, {}, base, TODAY, 596244581);
    expect(dyn.today.winrate).toBe(50);
    expect(dyn.today.avgDamage).toBeNull();
    expect(dyn.today.damage).toBe(0);
  });

  it('computeDailyProgress: карьера null; база без battles/wins', () => {
    const dp = C.computeDailyProgress(
      { targetBattles: 10, targetWinrate: 60 },
      { date: TODAY, wins: 60, damage: 100000 },
      null,
      TODAY,
    );
    expect(dp.battles).toBe(0);
    expect(dp.wins).toBe(0);
    const dp2 = C.computeDailyProgress(
      { targetBattles: 10, targetWinrate: 60 },
      { date: TODAY, damage: 100000 },
      CAREER,
      TODAY,
    );
    expect(dp2.battles).toBe(29209); // нет battles в базе → 0
    expect(dp2.wins).toBe(18095);
  });

  it('dailyBaseValid: карьера null и база без battles → true', () => {
    expect(C.dailyBaseValid({ date: TODAY }, null, TODAY, 7)).toBe(true);
    expect(C.dailyBaseValid({ date: TODAY, battles: 0 }, { regularBattles: 0 }, TODAY, 7)).toBe(
      true,
    );
  });

  it('sessionStats: нет ни damageDealt, ни avgDamage — damage 0, а не NaN', () => {
    const s = C.sessionStats(
      { battles: 0, baseBattles: 100, baseWins: 60, baseDamage: 100000, startedAt: 't' },
      { regularBattles: 103, wins: 62 },
    );
    expect(s.battles).toBe(3);
    expect(s.damage).toBe(0);
    expect(s.wins).toBe(2);
    expect(s.avgDamage).toBe(0);
  });

  it('sessionStats: сессия без baseDamage/wins при новых боях', () => {
    const s = C.sessionStats(
      { battles: 0, baseBattles: 100, baseWins: 60, startedAt: 't' },
      { regularBattles: 103, wins: 62, damageDealt: 106000 },
    );
    expect(s.battles).toBe(3);
    expect(s.damage).toBe(106000); // baseDamage нет → 0
    expect(s.wins).toBe(2);
  });

  it('captureSessionTanksBase: карьера null → нулевой baseTotal', () => {
    const b = C.captureSessionTanksBase({ 1: { battles: 1 } }, null, '2026-12-10T05:00:00.000Z', 7);
    expect(b.baseTotal).toEqual({ battles: 0, wins: 0, damage: 0 });
    expect(b.tanks).toEqual({ 1: { battles: 1 } });
  });

  it('computeSessionTanksView: танк без battles/wins/damage → 0 и пропуск/нули', () => {
    const base = { startedAt: 't', tanks: {}, baseTotal: { battles: 0, wins: 0, damage: 0 } };
    const v = C.computeSessionTanksView({ 1: { wins: 5 }, 2: { battles: 5 } }, base, {
      regularBattles: 5,
      wins: 3,
      damageDealt: 9000,
    });
    expect(v.rows.map((r) => r.tankId)).toEqual([2]); // танк без battles пропущен
    expect(v.rows[0].wins).toBe(0);
    expect(v.rows[0].damage).toBe(0);
    expect(v.rows[0].avgDamage).toBe(0);
  });
});

describe('ветки: resetSession / captureSessionTanksBase / playedTankIds / computeSessionTanksView', () => {
  it('resetSession без now — startedAt генерируется, база от карьеры', () => {
    const s = C.resetSession(null, CAREER);
    expect(/^\d{4}-\d{2}-\d{2}T/.test(s.startedAt)).toBe(true);
    expect(s.baseBattles).toBe(29209);
    expect(s.baseDamage).toBe(29209 * 1841);
    expect(s.battles).toBe(0);
  });

  it('resetSession: карьера без damageDealt — baseDamage из avgDamage', () => {
    const s = C.resetSession(
      null,
      { regularBattles: 100, wins: 60, avgDamage: 1500 },
      new Date(2026, 11, 10, 5, 1),
    );
    expect(s.baseDamage).toBe(150000);
  });

  it('captureSessionTanksBase без танков и startedAt — пустая база с generated startedAt', () => {
    const b = C.captureSessionTanksBase(null, CAREER);
    expect(b.tanks).toEqual({});
    expect(/^\d{4}-\d{2}-\d{2}T/.test(b.startedAt)).toBe(true);
    expect(b.baseTotal).toEqual({ battles: 29209, wins: 18095, damage: 53773769 });
    expect(b.accountId).toBeUndefined();
  });

  it('playedTankIds: база null; запись танка null; нет поля battles', () => {
    expect(C.playedTankIds({ 1: { battles: 3 }, 2: { battles: 0 } }, null)).toEqual([1]);
    expect(C.playedTankIds({ 1: null, 2: { battles: 3 } }, {})).toEqual([2]);
    expect(C.playedTankIds({ 1: { wins: 5 } }, {})).toEqual([]);
    expect(C.playedTankIds(null, null)).toEqual([]);
    expect(C.playedTankIds({ 1: { battles: 2 } }, { 1: {} })).toEqual([1]); // у базы нет battles → 0
  });

  it('computeSessionTanksView: base null → база по умолчанию, total от карьеры', () => {
    const v = C.computeSessionTanksView(
      { 1: { battles: 5, wins: 3, damage: 9000, mastery: 0 } },
      null,
      { regularBattles: 10, wins: 6, damageDealt: 18000 },
    );
    expect(v.total.battles).toBe(10);
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0].battles).toBe(5);
    expect(v.startedAt).toBeUndefined();
  });

  it('computeSessionTanksView: curTanks null → пустые строки, total считается', () => {
    const v = C.computeSessionTanksView(
      null,
      { startedAt: 't', tanks: {}, baseTotal: { battles: 0, wins: 0, damage: 0 } },
      { regularBattles: 5, wins: 3, damageDealt: 9000 },
    );
    expect(v.rows).toEqual([]);
    expect(v.total.battles).toBe(5);
    expect(v.hasBattles).toBe(true);
  });

  it('computeSessionTanksView: база без tanks, карьера null → total 0, winrate null', () => {
    const v = C.computeSessionTanksView(
      { 1: { battles: 5, wins: 3, damage: 9000 } },
      { startedAt: 't', baseTotal: { battles: 100, wins: 60, damage: 180000 } },
      null,
    );
    expect(v.total.battles).toBe(0);
    expect(v.total.winrate).toBeNull();
    expect(v.total.avgDamage).toBeNull();
    expect(v.hasBattles).toBe(false);
    expect(v.rows).toHaveLength(1); // строка танка есть, total нулевой
    expect(v.rows[0].battles).toBe(5);
  });
});
