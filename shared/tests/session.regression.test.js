// Регрессия: сессия.
// История: сессия — «с начала дня», поэтому с 2.1.10.23 при смене
// ИГРОВОГО дня (05:00) она сбрасывается сама (счётчики и база — заново,
// история боёв НЕ стирается). Танк сессии определяется сам — из прироста
// боёв по tanks/stats против базы сессии; ручного выбора танка нет.
// «Сессия + отслеживание» — один источник: одна база, одни дельты.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

const CAREER = { regularBattles: 29209, wins: 18095, damageDealt: 29209 * 1841, avgDamage: 1841 };

// Локальное время: конструктор new Date(y, m, d, h, min) — пояс машины
// не влияет на логику (игровой день считается от локального времени).
describe('БАГ сессия: автосброс при смене игрового дня (05:00)', () => {
  it('сессия начата в 04:59, сейчас 05:01 — сброс нужен', () => {
    const s = {
      startedAt: new Date(2026, 11, 10, 4, 59).toISOString(),
      baseBattles: 29200,
      battles: 5,
    };
    expect(C.sessionNeedsReset(s, new Date(2026, 11, 10, 5, 1))).toBe(true);
  });

  it('сессия начата в 05:00, сейчас 23:00 того же дня — сброса нет', () => {
    const s = {
      startedAt: new Date(2026, 11, 10, 5, 0).toISOString(),
      baseBattles: 29200,
      battles: 5,
    };
    expect(C.sessionNeedsReset(s, new Date(2026, 11, 10, 23, 0))).toBe(false);
  });

  it('сессия начата вчера в 23:00, сейчас 04:00 — тот же игровой день, сброса нет', () => {
    const s = {
      startedAt: new Date(2026, 11, 9, 23, 0).toISOString(),
      baseBattles: 29200,
      battles: 5,
    };
    expect(C.sessionNeedsReset(s, new Date(2026, 11, 10, 4, 0))).toBe(false);
  });

  it('сессия начата вчера в 23:00, сейчас 05:00 — новый игровой день, сброс нужен', () => {
    const s = {
      startedAt: new Date(2026, 11, 9, 23, 0).toISOString(),
      baseBattles: 29200,
      battles: 5,
    };
    expect(C.sessionNeedsReset(s, new Date(2026, 11, 10, 5, 0))).toBe(true);
  });

  it('сессии нет / нет startedAt — сброса нет (не падает)', () => {
    expect(C.sessionNeedsReset(null, new Date(2026, 11, 10, 6, 0))).toBe(false);
    expect(C.sessionNeedsReset({}, new Date(2026, 11, 10, 6, 0))).toBe(false);
    expect(C.sessionNeedsReset({ startedAt: null }, new Date(2026, 11, 10, 6, 0))).toBe(false);
  });

  it('resetSession: счётчики в 0, база — от текущей карьеры, старт — сейчас', () => {
    const now = new Date(2026, 11, 10, 5, 1);
    const s = C.resetSession(
      { startedAt: '2026-12-09T23:00:00.000Z', battles: 9, wins: 5, damage: 15000 },
      CAREER,
      now,
    );
    expect(s.battles).toBe(0);
    expect(s.wins).toBe(0);
    expect(s.damage).toBe(0);
    expect(s.baseBattles).toBe(29209);
    expect(s.baseWins).toBe(18095);
    expect(s.baseDamage).toBe(29209 * 1841);
    expect(s.startedAt).toBe(now.toISOString());
  });

  it('resetSession без карьеры — база нулевая, а не NaN', () => {
    const s = C.resetSession(null, null, new Date(2026, 11, 10, 5, 1));
    expect(s.baseBattles).toBe(0);
    expect(s.baseWins).toBe(0);
    expect(s.baseDamage).toBe(0);
  });

  it('после сброса sessionStats считает с нуля', () => {
    const s = C.resetSession(null, CAREER, new Date(2026, 11, 10, 5, 1));
    const st = C.sessionStats(s, CAREER);
    expect(st.battles).toBe(0);
    expect(st.winrate).toBeNull();
  });
});

describe('БАГ сессия: автоопределение танка (без ручного выбора)', () => {
  const BASE_TANKS = {
    7169: { battles: 100, wins: 60, damage: 180000, mastery: 4 }, // IS-7
    9745: { battles: 50, wins: 30, damage: 90000, mastery: 4 }, // E 75
    13569: { battles: 20, wins: 10, damage: 30000, mastery: 2 }, // Object 268
  };
  const CUR_TANKS = {
    7169: { battles: 103, wins: 62, damage: 185400, mastery: 4 },
    9745: { battles: 50, wins: 30, damage: 90000, mastery: 4 }, // не играли
    13569: { battles: 21, wins: 11, damage: 31800, mastery: 2 },
    9999: { battles: 2, wins: 1, damage: 3000, mastery: 0 }, // новый танк, в базе его не было
  };
  const BASE = {
    startedAt: '2026-12-10T05:00:00.000Z',
    tanks: BASE_TANKS,
    baseTotal: { battles: 29200, wins: 18090, damage: 53750000 },
    meta: {
      7169: { name: 'IS-7', tier: 10, nation: 'ussr', type: 'heavyTank' },
      13569: { name: 'Object 268', tier: 10, nation: 'ussr', type: 'AT-SPG' },
    },
  };
  const CUR_CAREER = {
    regularBattles: 29206,
    wins: 18094,
    damageDealt: 53750000 + 5400 + 1800 + 3000,
  };

  it('playedTankIds: сыграны IS-7, Object 268 и новый танк; E 75 — нет', () => {
    expect(C.playedTankIds(CUR_TANKS, BASE_TANKS)).toEqual([7169, 9999, 13569]);
  });

  it('playedTankIds: без прироста — пусто', () => {
    expect(C.playedTankIds(BASE_TANKS, BASE_TANKS)).toEqual([]);
    expect(C.playedTankIds({}, BASE_TANKS)).toEqual([]);
  });

  it('computeSessionTanksView: в таблице только сыгранные танки, с дельтами и mastery', () => {
    const v = C.computeSessionTanksView(CUR_TANKS, BASE, CUR_CAREER);
    expect(v.hasBattles).toBe(true);
    expect(v.total.battles).toBe(6);
    expect(v.rows.map((r) => r.tankId)).toEqual([7169, 9999, 13569]); // сортировка по боям
    const is7 = v.rows.find((r) => r.tankId === 7169);
    expect(is7.battles).toBe(3);
    expect(is7.wins).toBe(2);
    expect(is7.winrate).toBe(66.67);
    expect(is7.avgDamage).toBe(1800);
    expect(is7.mastery).toBe(4);
    expect(is7.name).toBe('IS-7');
    expect(is7.unknown).toBe(false);
  });

  it('новый танк без меты — «Неизвестный танк» с иконкой BlitzKit, а не голый id', () => {
    const v = C.computeSessionTanksView(CUR_TANKS, BASE, CUR_CAREER);
    const t = v.rows.find((r) => r.tankId === 9999);
    expect(t.name).toBe('Неизвестный танк');
    expect(t.unknown).toBe(true);
    expect(t.image).toContain('api.blitzkit.app/tanks/9999/');
  });

  it('captureSessionTanksBase: текущий снимок становится базой', () => {
    const b = C.captureSessionTanksBase(BASE_TANKS, CAREER, '2026-12-10T05:00:00.000Z', 596244581);
    expect(b.accountId).toBe(596244581);
    expect(b.startedAt).toBe('2026-12-10T05:00:00.000Z');
    expect(b.tanks).toBe(BASE_TANKS);
    expect(b.baseTotal).toEqual({ battles: 29209, wins: 18095, damage: 53773769 });
  });
});

describe('БАГ сессия: «сессия + отслеживание» — один источник', () => {
  it('computeSessionTanksView и computeTrackingView дают одинаковые дельты по танкам', () => {
    const baseTanks = {
      7169: { battles: 100, wins: 60, damage: 180000 },
      13569: { battles: 20, wins: 10, damage: 30000 },
    };
    const curTanks = {
      7169: { battles: 103, wins: 62, damage: 185400, mastery: 4 },
      13569: { battles: 21, wins: 11, damage: 31800, mastery: 2 },
    };
    const career = { regularBattles: 29204, wins: 18093, damageDealt: 53750000 + 7200 };
    const tracking = {
      startedAt: '2026-12-10T05:00:00.000Z',
      nickname: 'x',
      baseTotal: { battles: 29200, wins: 18090, damage: 53750000 },
      baseTanks,
      meta: {
        7169: { name: 'IS-7', tier: 10, nation: 'ussr', type: 'heavyTank' },
        13569: { name: 'Object 268', tier: 10, nation: 'ussr', type: 'AT-SPG' },
      },
      fieldsV2: true,
    };
    const sessionBase = {
      startedAt: '2026-12-10T05:00:00.000Z',
      tanks: baseTanks,
      baseTotal: tracking.baseTotal,
      meta: tracking.meta,
    };
    const tv = C.computeTrackingView(tracking, curTanks, career);
    const sv = C.computeSessionTanksView(curTanks, sessionBase, career);
    expect(tv.total.battles).toBe(sv.total.battles);
    expect(tv.total.wins).toBe(sv.total.wins);
    expect(tv.total.damage).toBe(sv.total.damage);
    const byId = (rows) =>
      Object.fromEntries(
        rows.map((r) => [r.tankId, { battles: r.battles, wins: r.wins, damage: r.damage }]),
      );
    expect(byId(tv.rows)).toEqual(byId(sv.rows));
  });
});
