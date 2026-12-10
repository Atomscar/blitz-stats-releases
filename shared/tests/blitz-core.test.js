// Порт исходного node-набора shared/blitz-core.test.js (17 тестов,
// запуск: node shared/blitz-core.test.js) на Vitest — тот же набор,
// те же фикстуры, без изменения ожиданий. Новые регрессионные тесты —
// в отдельных файлах tests/*.regression.test.js.
// Фикстура — официальные цифры аккаунта KoJlu6pu_B_qpoKyce_ (ID 596244581):
// 29 209 обычных боёв, 18 095 побед (61,95%), средний урон 1 841,
// точность 83,86%, выживаемость 45,05%; рейтинг: 6 893 боёв.
// Турниры (2 969) API в account/info не отдаёт — buildCareer их не
// выдумывает (tournamentBattles: 0), поэтому totalBattles = 36 102,
// а не 39 071 из профиля. Это честно и задокументировано.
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

describe('blitz-core (порт исходного node-набора)', () => {
  it('buildCareer: официальные цифры аккаунта', () => {
    const c = C.buildCareer(596244581, INFO);
    expect(c.regularBattles).toBe(29209);
    expect(c.ratedBattles).toBe(6893);
    expect(c.totalBattles).toBe(36102); // без турниров — API их не отдаёт
    expect(c.tournamentBattles).toBe(0);
    expect(c.winrate).toBe(61.95);
    expect(c.avgDamage).toBe(1841);
    expect(c.hitRate).toBe(83.86);
    expect(c.survival).toBe(45.05);
    expect(c.ratedWinrate).toBe(60.93);
    expect(c.ratedAvgDamage).toBe(1741);
    expect(c.ratedMmRating).toBe(1234);
    expect(c.updatedAt).toBe(1765400000 * 1000);
    expect(c.survived).toBe(13159);
    expect(c.sourceLabel).toBe('Живые данные Wargaming API');
  });

  it('buildCareer: пустая статистика не падает', () => {
    const c = C.buildCareer(1, { nickname: 'x', statistics: {} });
    expect(c.regularBattles).toBe(0);
    expect(c.winrate).toBeNull();
    expect(c.survival).toBeNull();
  });

  it('apiHost/compareVersions', () => {
    expect(C.apiHost('na')).toBe('api.wotblitz.com');
    expect(C.apiHost('asia')).toBe('api.wotblitz.asia');
    expect(C.apiHost('eu')).toBe('api.wotblitz.eu');
    expect(C.compareVersions('2.1.10.22', '2.1.10.21')).toBe(1);
    expect(C.compareVersions('2.2.4', '2.2.4')).toBe(0);
    expect(C.compareVersions('2.1.9', '2.1.10')).toBe(-1);
  });

  it('parseLatestYml: полный URL ассета', () => {
    const y = C.parseLatestYml(
      "version: '2.2.3'\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.3/BlitzStats-Setup-2.2.3.exe\n    size: 92018910\nreleaseDate: '2026-12-10T00:41:00.000Z'\n",
    );
    expect(y.version).toBe('2.2.3');
    expect(y.size).toBe(92018910);
    expect(y.downloadUrl.startsWith('https://github.com/')).toBe(true);
  });

  it('normalizeTankStatsList/Data: все формы ответа WG', () => {
    expect(C.normalizeTankStatsList(null)).toEqual([]);
    expect(C.normalizeTankStatsList([{ tank_id: 1 }])).toEqual([{ tank_id: 1 }]);
    expect(C.normalizeTankStatsList({ tank_id: 5 })).toEqual([{ tank_id: 5 }]);
    expect(C.normalizeTankStatsList({ 1: { tank_id: 1 }, 2: { tank_id: 2 } })).toHaveLength(2);
    expect(C.normalizeTankStatsData({ data: { 7: [{ tank_id: 1 }] } }, 7)).toHaveLength(1);
    expect(C.normalizeTankStatsData({ data: [] }, 7)).toHaveLength(0);
  });

  it('tankStatsEntry: mastery строкой и null', () => {
    const e = C.tankStatsEntry({
      all: { battles: 10, wins: 6, damage_dealt: 20000 },
      mark_of_mastery: '4',
    });
    expect(e.mastery).toBe(4);
    expect(e.battles).toBe(10);
    const e2 = C.tankStatsEntry({ all: {} });
    expect(e2.mastery).toBe(0);
  });

  it('masteryFromAchievements: степень 1–4, а не «всё Мастер»', () => {
    expect(C.masteryFromAchievements({ markOfMastery: 2 })).toBe(2); // было бы 4 в .exe
    expect(C.masteryFromAchievements({ markOfMastery: 4 })).toBe(4);
    expect(C.masteryFromAchievements({ markOfMasteryI: 3 })).toBe(3);
    expect(C.masteryFromAchievements({ markOfMasteryIII: 1 })).toBe(1);
    expect(C.masteryFromAchievements({})).toBe(0);
    expect(C.masteryFromAchievements(null)).toBe(0);
  });

  it('masteryMapFromAchievementsEntry: три формы ответа', () => {
    expect(
      C.masteryMapFromAchievementsEntry([{ tank_id: 1, achievements: { markOfMastery: 3 } }]),
    ).toEqual({ 1: 3 });
    expect(
      C.masteryMapFromAchievementsEntry({ 2: { achievements: { markOfMastery: 1 } } }),
    ).toEqual({ 2: 1 });
    expect(
      C.masteryMapFromAchievementsEntry({ tank_id: 3, achievements: { markOfMastery: 4 } }),
    ).toEqual({ 3: 4 });
  });

  it('computeTrackingView: дельты, mastery — текущее, unknown-флаг', () => {
    const tracking = {
      startedAt: '2026-12-10T00:00:00.000Z',
      nickname: 'x',
      baseTotal: { battles: 100, wins: 60, damage: 180000 },
      baseTanks: { 1: { battles: 10, wins: 6, damage: 18000, frags: 5 } },
      meta: { 1: { name: 'IS-7', tier: 10, nation: 'ussr', type: 'heavyTank' } },
      fieldsV2: true,
    };
    const cur = {
      1: { battles: 15, wins: 10, damage: 28000, frags: 9, mastery: 3 },
      2: { battles: 3, wins: 1, damage: 3000, mastery: 0 },
    };
    const career = { regularBattles: 105, wins: 64, damageDealt: 190000 };
    const v = C.computeTrackingView(tracking, cur, career);
    expect(v.total.battles).toBe(5);
    expect(v.rows).toHaveLength(2);
    expect(v.rows[0].tankId).toBe(1);
    expect(v.rows[0].stats.frags).toBe(4);
    expect(v.rows[0].stats.mastery).toBe(3);
    expect(v.rows[0].mastery).toBe(3);
    expect(v.rows[0].unknown).toBe(false);
    expect(v.rows[1].unknown).toBe(true); // нет меты — BlitzKit-фолбэк иконки
    expect(v.rows[1].image).toContain('api.blitzkit.app/tanks/2/');
    expect(v.fieldsV2).toBe(true);
  });

  it('computeDuoView/sessionStats/computeDailyProgress/dailyBaseValid', () => {
    const duo = {
      startedAt: 't',
      partner: { nickname: 'p' },
      baseMe: { battles: 100, wins: 60, damage: 100000 },
      basePartner: { battles: 50, wins: 20, damage: 40000 },
    };
    const dv = C.computeDuoView(
      duo,
      { regularBattles: 110, wins: 66, damageDealt: 120000 },
      { regularBattles: 55, wins: 25, damageDealt: 50000 },
    );
    expect(dv.me.battles).toBe(10);
    expect(dv.partner.battles).toBe(5);
    expect(dv.total.battles).toBe(15);
    expect(dv.hasBattles).toBe(true);
    const s = C.sessionStats(
      {
        battles: 3,
        wins: 2,
        damage: 5000,
        baseBattles: 100,
        baseWins: 60,
        baseDamage: 100000,
        startedAt: 't',
      },
      { regularBattles: 103, wins: 62, damageDealt: 106000, avgDamage: 1000 },
    );
    expect(s.battles).toBe(3);
    expect(s.beforeWinrate).toBe(60);
    expect(s.beforeAvgDamage).toBe(1000);
    const dp = C.computeDailyProgress(
      { targetBattles: 10, targetWinrate: 60 },
      { date: '2026-12-10', battles: 100, wins: 60, damage: 100000 },
      { regularBattles: 105, wins: 63, damageDealt: 110000 },
      '2026-12-10',
    );
    expect(dp.battles).toBe(5);
    expect(dp.avgDamage).toBe(2000);
    expect(dp.damage).toBe(10000);
    expect(
      C.dailyBaseValid(
        { date: '2026-12-10', battles: 100, accountId: 7 },
        { regularBattles: 105 },
        '2026-12-10',
        7,
      ),
    ).toBe(true);
    expect(
      C.dailyBaseValid(
        { date: '2026-12-10', battles: 0, accountId: 7 },
        { regularBattles: 105 },
        '2026-12-10',
        7,
      ),
    ).toBe(false);
    expect(
      C.dailyBaseValid(
        { date: '2026-12-10', battles: 100, accountId: 8 },
        { regularBattles: 105 },
        '2026-12-10',
        7,
      ),
    ).toBe(false);
  });

  it('blitzkitTankIcon/normalizeWgImgUrl/wgApiErrorMessage/isInvalidKeyError', () => {
    expect(C.blitzkitTankIcon(7169, 'big')).toBe(
      'https://api.blitzkit.app/tanks/7169/icons/big.webp?v=2',
    );
    expect(
      C.normalizeWgImgUrl(
        'http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/small/warrior.png',
      ),
    ).toBe(
      'https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/warrior.png',
    );
    expect(C.normalizeWgImgUrl('http://x/y.png')).toBe('https://x/y.png');
    expect(C.normalizeWgImgUrl(null)).toBeNull();
    expect(
      C.wgApiErrorMessage(
        { error: { message: 'INVALID_APPLICATION_ID', code: 407, field: 'application_id' } },
        'x',
      ),
    ).toContain('неверный или отозван');
    expect(
      C.wgApiErrorMessage({ error: { message: 'INVALID_FIELDS', field: 'statistics.all' } }, 'x'),
    ).toContain('неверные поля');
    expect(C.isInvalidKeyError({ error: { message: 'INVALID_APPLICATION_ID' } })).toBe(true);
    expect(C.isInvalidKeyError({ error: { message: 'OTHER' } })).toBe(false);
  });

  it('validateServerCareer/buildCareerFromServerFile/keylessSnapshotDateLabel', () => {
    expect(C.validateServerCareer({ regularBattles: 0, wins: 0, date: '2026-12-10' })).toBeNull();
    expect(
      C.validateServerCareer({ regularBattles: 100, wins: 150, date: '2026-12-10' }),
    ).toBeNull();
    expect(C.keylessSnapshotDateLabel('2026-12-10')).toBe('10.12.2026');
    const raw = {
      nickname: 'KoJlu6pu_B_qpoKyce_',
      career: {
        regularBattles: 29209,
        wins: 18095,
        damageDealt: 29209 * 1841,
        survived: 13159,
        frags: 35000,
        hits: 83860,
        shots: 100000,
        xp: 29209 * 500,
        ratedBattles: 6893,
        ratedWins: 4200,
        ratedDamageDealt: 6893 * 1741,
        date: '2026-12-09',
      },
      updated_at: '2026-12-09T03:00:00Z',
    };
    const c = C.buildCareerFromServerFile(raw, 596244581);
    expect(c.winrate).toBe(61.95);
    expect(c.avgDamage).toBe(1841);
    expect(c.keyless).toBe(true);
    expect(c.snapshotDate).toBe('2026-12-09');
    expect(
      C.buildCareerFromServerFile(
        { career: { regularBattles: 5, wins: 9, date: '2026-12-09' } },
        1,
      ),
    ).toBeNull();
  });

  it('cleanAiText/aiNum/humanizeAchName', () => {
    expect(C.cleanAiText('**Жирно** # Заг\n\n\nтекст `код`')).toBe('Жирно # Заг\n\nтекст код');
    expect(C.cleanAiText('## Заголовок\nтекст')).toBe('Заголовок\nтекст');
    expect(C.aiNum(61.95, 2)).toBe('61,95');
    expect(C.aiNum(null)).toBeNull();
    expect(C.humanizeAchName('medalKolobanov')).toBe('Kolobanov');
  });

  it('createWgApi: searchPlayers с моком fetchJson + keyless', async () => {
    const calls = [];
    const api = C.createWgApi({
      fetchJson: async (url) => {
        calls.push(url);
        return JSON.stringify({ status: 'ok', data: [{ account_id: 1, nickname: 'Test' }] });
      },
      requireApiKey: () => ({ ok: true, key: 'K' }),
      keyless: { accountId: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_' },
    });
    const r = await api.searchPlayers('Te', 'eu');
    expect(r.ok).toBe(true);
    expect(r.players[0].nickname).toBe('Test');
    expect(calls[0]).toContain('api.wotblitz.eu/wotb/account/list/');
    expect(calls[0]).toContain('application_id=K');
  });

  it('createWgApi: без ключа — keyless-ник находится, чужой — отказ', async () => {
    const api = C.createWgApi({
      fetchJson: async () => {
        throw new Error('must not be called');
      },
      requireApiKey: () => ({ ok: false, reason: 'no-key', message: 'нет ключа' }),
      keyless: { accountId: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_' },
    });
    const r1 = await api.searchPlayers('KoJlu', 'eu');
    expect(r1.ok).toBe(true);
    expect(r1.keyless).toBe(true);
    const r2 = await api.searchPlayers('SomeoneElse', 'eu');
    expect(r2.ok).toBe(false);
  });

  it('createWgApi: fetchPlayerCareer строит карьеру из buildCareer', async () => {
    const api = C.createWgApi({
      fetchJson: async () => JSON.stringify({ status: 'ok', data: { 596244581: INFO } }),
      requireApiKey: () => ({ ok: true, key: 'K' }),
    });
    const r = await api.fetchPlayerCareer(596244581, 'KoJlu6pu_B_qpoKyce_', 'eu', 'K');
    expect(r.ok).toBe(true);
    expect(r.player.career.winrate).toBe(61.95);
    expect(r.player.career.avgDamage).toBe(1841);
  });

  it('createWgApi: fetchTankMasteryMap — кэш только успеха', async () => {
    let n = 0;
    const api = C.createWgApi({
      fetchJson: async () => {
        n++;
        return JSON.stringify({
          status: 'ok',
          data: { 7: [{ tank_id: 1, achievements: { markOfMastery: 2 } }] },
        });
      },
      requireApiKey: () => ({ ok: true, key: 'K' }),
    });
    const r1 = await api.fetchTankMasteryMap({ account_id: 7, region: 'eu' }, 'K', null);
    expect(r1.map).toEqual({ 1: 2 });
    const r2 = await api.fetchTankMasteryMap({ account_id: 7, region: 'eu' }, 'K', r1.cache);
    expect(n).toBe(1); // второй раз — из кэша
    expect(r2.map).toEqual({ 1: 2 });
  });
});
