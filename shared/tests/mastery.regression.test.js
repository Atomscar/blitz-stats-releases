// Регрессия: знаки классности (mastery) — баг «все танки — Мастер».
// История: на сайте 2.1.10.22 степень уже считалась 1–4, а в .exe ещё
// было старое «> 0 → Мастер»; закэшированные топ-танки без метки версии
// показывали неверный «M» из кэша ≤2.1.10.21 (скриншот 10.12.2026).
// Канон: значение markOfMastery 1–4 = СТЕПЕНЬ, >4 = счётчик Мастера.
// ID танков — из TANK_META_TABLE (web-blitz.js): IS-7 = 7169,
// E 75 = 9745, Object 268 = 13569.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

// Реальный ответ tanks/achievements для трёх танков из регрессии.
const ACH_ENTRY = [
  { tank_id: 7169, achievements: { markOfMastery: 4 } }, // IS-7 — Мастер
  { tank_id: 9745, achievements: { markOfMastery: 4 } }, // E 75 — Мастер
  { tank_id: 13569, achievements: { markOfMastery: 2 } }, // Object 268 — II степень, НЕ Мастер
];

describe('БАГ mastery: IS-7 = 4 Мастер, E 75 = 4 Мастер, Object 268 ≠ 4', () => {
  it('карта знаков по трём танкам регрессии', () => {
    expect(C.masteryMapFromAchievementsEntry(ACH_ENTRY)).toEqual({ 7169: 4, 9745: 4, 13569: 2 });
  });

  it('IS-7 и E 75 — именно 4 (Мастер), а не «есть знак»', () => {
    const m = C.masteryMapFromAchievementsEntry(ACH_ENTRY);
    expect(m[7169]).toBe(4);
    expect(m[9745]).toBe(4);
  });

  it('Object 268 — 2 (II степень), а не 4', () => {
    const m = C.masteryMapFromAchievementsEntry(ACH_ENTRY);
    expect(m[13569]).toBe(2);
    expect(m[13569]).not.toBe(4);
  });

  it('Object 268 через ключи I/II/III: markOfMasteryII → 2', () => {
    expect(C.masteryFromAchievements({ markOfMasteryII: 1 })).toBe(2);
    expect(
      C.masteryMapFromAchievementsEntry([{ tank_id: 13569, achievements: { markOfMasteryII: 5 } }]),
    ).toEqual({ 13569: 2 });
  });
});

describe('БАГ mastery: значение 1–4 = степень, >4 = счётчик Мастера', () => {
  it.each([
    [1, 1], // III степень
    [2, 2], // II степень
    [3, 3], // I степень
    [4, 4], // Мастер
  ])('markOfMastery %s → степень %s', (v, expected) => {
    expect(C.masteryFromAchievements({ markOfMastery: v })).toBe(expected);
  });

  it('>4 — счётчик получений Мастера, а не степень 5+: 5 → 4, 7 → 4, 12 → 4', () => {
    expect(C.masteryFromAchievements({ markOfMastery: 5 })).toBe(4);
    expect(C.masteryFromAchievements({ markOfMastery: 7 })).toBe(4);
    expect(C.masteryFromAchievements({ markOfMastery: 12 })).toBe(4);
  });

  it('старый баг «> 0 → Мастер» мёртв: 1, 2, 3 — не Мастер', () => {
    for (const v of [1, 2, 3]) {
      expect(C.masteryFromAchievements({ markOfMastery: v })).not.toBe(4);
    }
  });

  it('ключи I/II/III: приоритет I > II > III', () => {
    expect(C.masteryFromAchievements({ markOfMasteryI: 2 })).toBe(3);
    expect(C.masteryFromAchievements({ markOfMasteryII: 1 })).toBe(2);
    expect(C.masteryFromAchievements({ markOfMasteryIII: 1 })).toBe(1);
    expect(C.masteryFromAchievements({ markOfMasteryII: 1, markOfMasteryIII: 1 })).toBe(2);
    expect(
      C.masteryFromAchievements({ markOfMasteryI: 1, markOfMasteryII: 1, markOfMasteryIII: 1 }),
    ).toBe(3);
  });

  it('markOfMastery главнее ключей I/II/III', () => {
    expect(C.masteryFromAchievements({ markOfMastery: 1, markOfMasteryI: 4 })).toBe(1);
  });

  it('строка от API/моков приводится через Number: "3" → 3, "4" → 4', () => {
    expect(C.masteryFromAchievements({ markOfMastery: '3' })).toBe(3);
    expect(C.masteryFromAchievements({ markOfMastery: '4' })).toBe(4);
  });

  it('мусор → 0, а не Мастер: 0, -1, "abc", null, {}, нет записи', () => {
    expect(C.masteryFromAchievements({ markOfMastery: 0 })).toBe(0);
    expect(C.masteryFromAchievements({ markOfMastery: -1 })).toBe(0);
    expect(C.masteryFromAchievements({ markOfMastery: 'abc' })).toBe(0);
    expect(C.masteryFromAchievements({})).toBe(0);
    expect(C.masteryFromAchievements(null)).toBe(0);
    expect(C.masteryFromAchievements(undefined)).toBe(0);
    expect(C.masteryFromAchievements('x')).toBe(0);
  });
});

describe('БАГ mastery: все формы ответа WG (tanks/achievements)', () => {
  it('массив записей', () => {
    expect(C.masteryMapFromAchievementsEntry(ACH_ENTRY)).toEqual({ 7169: 4, 9745: 4, 13569: 2 });
  });

  it('объект по tank_id', () => {
    expect(
      C.masteryMapFromAchievementsEntry({
        7169: { achievements: { markOfMastery: 4 } },
        13569: { achievements: { markOfMastery: 2 } },
      }),
    ).toEqual({ 7169: 4, 13569: 2 });
  });

  it('объект по tank_id со своим tank_id внутри записи', () => {
    expect(
      C.masteryMapFromAchievementsEntry({
        7169: { tank_id: 7169, achievements: { markOfMastery: 4 } },
      }),
    ).toEqual({ 7169: 4 });
  });

  it('одиночный объект с tank_id', () => {
    expect(
      C.masteryMapFromAchievementsEntry({ tank_id: 9745, achievements: { markOfMastery: 4 } }),
    ).toEqual({ 9745: 4 });
  });

  it('танк без знака (0) в карту не попадает — иначе «—» превратился бы в 0', () => {
    expect(
      C.masteryMapFromAchievementsEntry([
        { tank_id: 1, achievements: { markOfMastery: 0 } },
        { tank_id: 2, achievements: {} },
        { tank_id: 3 },
      ]),
    ).toEqual({});
  });

  it('пустые/битые входы → пустая карта, а не падение', () => {
    expect(C.masteryMapFromAchievementsEntry(null)).toEqual({});
    expect(C.masteryMapFromAchievementsEntry(undefined)).toEqual({});
    expect(C.masteryMapFromAchievementsEntry([])).toEqual({});
    expect(C.masteryMapFromAchievementsEntry({})).toEqual({});
    expect(C.masteryMapFromAchievementsEntry([{ achievements: { markOfMastery: 4 } }])).toEqual({});
  });
});

describe('БАГ mastery: сбой запроса не кэширует пустую карту', () => {
  const ACC = { account_id: 7, region: 'eu' };
  const okBody = JSON.stringify({
    status: 'ok',
    data: { 7: [{ tank_id: 7169, achievements: { markOfMastery: 4 } }] },
  });

  function apiWith(fetchJson) {
    return C.createWgApi({ fetchJson, requireApiKey: () => ({ ok: true, key: 'K' }) });
  }

  it('сбой без кэша → пустая карта, а кэш остаётся null (следующий заход попробует снова)', async () => {
    const api = apiWith(async () => {
      throw new Error('Failed to fetch');
    });
    const r = await api.fetchTankMasteryMap(ACC, 'K', null);
    expect(r.map).toEqual({});
    expect(r.cache).toBeNull();
  });

  it('сбой ПОСЛЕ успеха → старая карта жива, старый кэш не затирается', async () => {
    let fail = false;
    const api = apiWith(async () => {
      if (fail) throw new Error('Failed to fetch');
      return okBody;
    });
    const r1 = await api.fetchTankMasteryMap(ACC, 'K', null);
    expect(r1.map).toEqual({ 7169: 4 });
    fail = true;
    const stale = { ...r1.cache, at: Date.now() - 3600001 }; // кэш протух — будет запрос
    const r2 = await api.fetchTankMasteryMap(ACC, 'K', stale);
    expect(r2.map).toEqual({ 7169: 4 }); // старая карта, а не {}
    expect(r2.cache).toEqual(stale); // кэш не переписан пустым
  });

  it('статус не-ok → тоже не кэшируется', async () => {
    const api = apiWith(async () =>
      JSON.stringify({ status: 'error', error: { message: 'INVALID_APPLICATION_ID', code: 407 } }),
    );
    const r = await api.fetchTankMasteryMap(ACC, 'K', null);
    expect(r.map).toEqual({});
    expect(r.cache).toBeNull();
  });

  it('битый JSON → не кэшируется', async () => {
    const api = apiWith(async () => '{не json');
    const r = await api.fetchTankMasteryMap(ACC, 'K', null);
    expect(r.map).toEqual({});
    expect(r.cache).toBeNull();
  });

  it('протухший кэш (>1 ч) → повторный запрос, свежий кэш', async () => {
    let n = 0;
    const api = apiWith(async () => {
      n++;
      return okBody;
    });
    const old = { accountId: 7, at: Date.now() - 3600001, map: { 7169: 4 } };
    const r = await api.fetchTankMasteryMap(ACC, 'K', old);
    expect(n).toBe(1);
    expect(r.map).toEqual({ 7169: 4 });
    expect(r.cache.at).toBeGreaterThan(old.at);
  });

  it('чужой аккаунт в кэше → запрос заново, а не чужие знаки', async () => {
    let n = 0;
    const api = apiWith(async () => {
      n++;
      return okBody;
    });
    const r = await api.fetchTankMasteryMap(ACC, 'K', {
      accountId: 999,
      at: Date.now(),
      map: { 1: 1 },
    });
    expect(n).toBe(1);
    expect(r.map).toEqual({ 7169: 4 });
  });
});
