// Регрессия: периоды 7/30/90 дней и игровой день 05:00.
// История: «Сегодня», «Цели на день» и снимки считались по календарной
// дате UTC (toISOString) — в 01:00 по Киеву UTC-дата уже «завтра»,
// а в игре день ещё не сменился. С 2.1.10.23 везде gameDay(): игровой
// день начинается в 05:00. Периоды считаются по снимкам (локальные +
// серверные); нет снимка — честное «—», а не 0 и не вся карьера.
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

// Снимки: карьера сегодня минус прирост за период.
function snap(battles, wins, damage, extra) {
  return Object.assign({ battles, wins, damage, accountId: 596244581 }, extra || {});
}
const SNAPSHOTS = {
  '2026-12-03': snap(29109, 18035, 53593769, {
    survived: 13059,
    hits: 83060,
    shots: 99000,
    xp: 14554500,
    frags: 34900,
  }), // 7 дн.: +100 боёв, +60 побед, +1800 ср. урон
  '2026-11-10': snap(28909, 17895, 53203769, {
    survived: 12859,
    hits: 81860,
    shots: 97000,
    xp: 14354500,
    frags: 34700,
  }), // 30 дн.: +300 боёв, +200 побед
  '2026-09-11': snap(28209, 17195, 52023769, {
    survived: 12159,
    hits: 78860,
    shots: 94000,
    xp: 13854500,
    frags: 34000,
  }), // 90 дн.: +1000 боёв, +900 побед
};

describe('БАГ периоды: игровой день 05:00 (локальное время)', () => {
  it('04:59 — ещё вчерашний игровой день', () => {
    expect(C.gameDay(new Date(2026, 11, 10, 4, 59))).toBe('2026-12-09');
  });

  it('05:00 — уже новый игровой день', () => {
    expect(C.gameDay(new Date(2026, 11, 10, 5, 0))).toBe('2026-12-10');
  });

  it('00:30 — вчерашний игровой день (старый UTC-баг давал бы «сегодня»)', () => {
    expect(C.gameDay(new Date(2026, 11, 10, 0, 30))).toBe('2026-12-09');
  });

  it('23:59 — текущий игровой день', () => {
    expect(C.gameDay(new Date(2026, 11, 10, 23, 59))).toBe('2026-12-10');
  });

  it('строка ISO тоже работает', () => {
    expect(C.gameDay('2026-12-10T03:59:00.000Z')).not.toBe(''); // формат YYYY-MM-DD
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDay('2026-12-10T12:00:00.000Z'))).toBe(true);
  });
});

describe('БАГ периоды: игровой день 05:00 Europe/Warsaw', () => {
  it('04:59 CET (03:59Z) — вчерашний игровой день', () => {
    expect(C.gameDayTz('2026-12-10T03:59:00Z', 'Europe/Warsaw')).toBe('2026-12-09');
  });

  it('05:00 CET (04:00Z) — новый игровой день', () => {
    expect(C.gameDayTz('2026-12-10T04:00:00Z', 'Europe/Warsaw')).toBe('2026-12-10');
  });

  it('летнее время CEST: 04:59 (02:59Z) — вчера, 05:00 (03:00Z) — сегодня', () => {
    expect(C.gameDayTz('2026-07-10T02:59:00Z', 'Europe/Warsaw')).toBe('2026-07-09');
    expect(C.gameDayTz('2026-07-10T03:00:00Z', 'Europe/Warsaw')).toBe('2026-07-10');
  });

  it('по умолчанию — Europe/Warsaw', () => {
    expect(C.gameDayTz('2026-12-10T03:59:00Z')).toBe('2026-12-09');
    expect(C.gameDayTz('2026-12-10T04:00:00Z')).toBe('2026-12-10');
  });

  it('невалидный пояс — откат к локальному gameDay, а не падение', () => {
    expect(/^\d{4}-\d{2}-\d{2}$/.test(C.gameDayTz('2026-12-10T12:00:00Z', 'No/Such_Zone'))).toBe(
      true,
    );
  });
});

describe('БАГ периоды: дельты 7/30/90 дней из снимков', () => {
  it('7 дней: +100 боёв, винрейт периода 60,00, ср. урон 1800, exact', () => {
    const d = C.periodDelta(CAREER, SNAPSHOTS, 7, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.exact).toBe(true);
    expect(d.days).toBe(7);
    expect(d.date).toBe('2026-12-03');
    expect(d.battles).toBe(100);
    expect(d.wins).toBe(60);
    expect(d.winrate).toBe(60);
    expect(d.avgDamage).toBe(1800);
    expect(d.survival).toBe(100);
    expect(d.accuracy).toBe(80);
    expect(d.winrateVsCareer).toBe(-1.95); // 60,00 − 61,95
    expect(d.avgDamageVsCareer).toBe(-41); // 1800 − 1841
  });

  it('30 дней: +300 боёв, винрейт периода 66,67', () => {
    const d = C.periodDelta(CAREER, SNAPSHOTS, 30, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.exact).toBe(true);
    expect(d.battles).toBe(300);
    expect(d.wins).toBe(200);
    expect(d.winrate).toBe(66.67);
    expect(d.avgDamage).toBe(1900);
  });

  it('90 дней: +1000 боёв, винрейт периода 90,00', () => {
    const d = C.periodDelta(CAREER, SNAPSHOTS, 90, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.exact).toBe(true);
    expect(d.battles).toBe(1000);
    expect(d.wins).toBe(900);
    expect(d.winrate).toBe(90);
    expect(d.avgDamage).toBe(1750);
  });

  it('дельта — это прирост, а не вся карьера', () => {
    const d = C.periodDelta(CAREER, SNAPSHOTS, 7, TODAY);
    expect(d.battles).not.toBe(CAREER.regularBattles);
    expect(d.winrate).not.toBe(CAREER.winrate);
  });

  it('снимка на целевую дату нет — берётся самый ранний, exact:false и реальное число дней', () => {
    const only = {
      '2026-12-05': snap(29159, 18065, 53683769, {
        survived: 13109,
        hits: 83560,
        shots: 99500,
        xp: 14579500,
        frags: 34950,
      }),
    };
    const d = C.periodDelta(CAREER, only, 7, TODAY); // цель 2026-12-03, снимка нет
    expect(d.hasData).toBe(true);
    expect(d.exact).toBe(false);
    expect(d.date).toBe('2026-12-05');
    expect(d.days).toBe(5); // реальное число дней, а не запрошенные 7
    expect(d.battles).toBe(50);
  });

  it('снимок раньше целевой даты, но не ровно на ней — берётся ближайший снизу, exact:true', () => {
    const snaps = {
      '2026-12-02': snap(29099, 18030, 53575769),
      '2026-12-05': snap(29159, 18065, 53683769),
    };
    const d = C.periodDelta(CAREER, snaps, 7, TODAY); // цель 2026-12-03
    expect(d.exact).toBe(true);
    expect(d.date).toBe('2026-12-02');
    expect(d.battles).toBe(110);
  });
});

describe('БАГ периоды: «нет снимка» → «—», а не 0', () => {
  it('нет снимков вообще → hasData:false', () => {
    expect(C.periodDelta(CAREER, {}, 7, TODAY)).toEqual({ hasData: false });
    expect(C.periodDelta(CAREER, null, 30, TODAY)).toEqual({ hasData: false });
  });

  it('единственный снимок — сегодняшний → hasData:false (прироста нет)', () => {
    const only = { '2026-12-10': snap(29209, 18095, 53773769) };
    expect(C.periodDelta(CAREER, only, 7, TODAY).hasData).toBe(false);
    expect(C.periodDelta(CAREER, only, 30, TODAY).hasData).toBe(false);
  });

  it('dash(): null/undefined/пустота → «—», 0 остаётся нулём', () => {
    expect(C.dash(null)).toBe('—');
    expect(C.dash(undefined)).toBe('—');
    expect(C.dash('')).toBe('—');
    expect(C.dash(0)).toBe(0);
    expect(C.dash(61.95)).toBe(61.95);
  });

  it('старый снимок без сырых счётчиков → survival/accuracy/avgXp — null («—»), а не 0', () => {
    const old = { '2026-12-03': snap(29109, 18035, 53593769) }; // без survived/hits/shots/xp/frags
    const d = C.periodDelta(CAREER, old, 7, TODAY);
    expect(d.hasData).toBe(true);
    expect(d.battles).toBe(100);
    expect(d.winrate).toBe(60);
    expect(d.survival).toBeNull();
    expect(d.accuracy).toBeNull();
    expect(d.avgXp).toBeNull();
    expect(d.fragsPerBattle).toBeNull();
    expect(C.dash(d.survival)).toBe('—');
  });

  it('снимок «больше» карьеры (битые данные) — дельты клампятся в 0, а не уходят в минус', () => {
    const bad = { '2026-12-03': snap(29309, 18195, 53973769) };
    const d = C.periodDelta(CAREER, bad, 7, TODAY);
    expect(d.battles).toBe(0);
    expect(d.wins).toBe(0);
    expect(d.winrate).toBeNull();
  });
});

describe('БАГ периоды: computePeriodDynamics — все периоды сразу', () => {
  it('today/week/month/days90/year посчитаны; today — по базе дня', () => {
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
    const dyn = C.computePeriodDynamics(CAREER, SNAPSHOTS, base, TODAY, 596244581);
    expect(dyn.today.hasData).toBe(true);
    expect(dyn.today.battles).toBe(10);
    expect(dyn.today.wins).toBe(5);
    expect(dyn.today.winrate).toBe(50);
    expect(dyn.week.battles).toBe(100);
    expect(dyn.month.battles).toBe(300);
    expect(dyn.days90.battles).toBe(1000);
    expect(dyn.year.hasData).toBe(true); // годовых снимков нет — берётся самый ранний (90 дней), exact:false
    expect(dyn.year.exact).toBe(false);
  });

  it('year без годовых снимков берёт самый ранний снимок (exact:false)', () => {
    const dyn = C.computePeriodDynamics(CAREER, SNAPSHOTS, null, TODAY, 596244581);
    expect(dyn.year.hasData).toBe(true);
    expect(dyn.year.exact).toBe(false);
    expect(dyn.year.date).toBe('2026-09-11');
    expect(dyn.today.hasData).toBe(false); // базы дня нет
  });

  it('снимки чужого аккаунта не считаются', () => {
    const foreign = { '2026-12-03': snap(29109, 18035, 53593769, { accountId: 111 }) };
    const dyn = C.computePeriodDynamics(CAREER, foreign, null, TODAY, 596244581);
    expect(dyn.week.hasData).toBe(false);
    expect(dyn.month.hasData).toBe(false);
  });

  it('карьеры нет → null', () => {
    expect(C.computePeriodDynamics(null, SNAPSHOTS, null, TODAY, 596244581)).toBeNull();
  });

  it('битая база дня (вчерашняя) → today hasData:false, а не прирост за всю карьеру', () => {
    const base = {
      date: '2026-12-09',
      battles: 100,
      wins: 60,
      damage: 100000,
      accountId: 596244581,
    };
    const dyn = C.computePeriodDynamics(CAREER, SNAPSHOTS, base, TODAY, 596244581);
    expect(dyn.today.hasData).toBe(false);
    expect(dyn.today.battles).toBeUndefined();
  });
});
