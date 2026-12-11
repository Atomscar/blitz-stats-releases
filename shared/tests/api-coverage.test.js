// Дополнительное покрытие API-слоя и граничных веток blitz-core.js.
// Не регрессии по конкретным багам, а добивка покрытия до порога 80%
// по веткам (план §1.1): searchClans/clanMembers/fetchAccountInfo-
// fallback, ветки wgApiErrorMessage, fallback buildCareerFromServerFile.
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
/** @returns {{ ok: true, key: string }} */
const okKey = () => ({ ok: true, key: 'K' });
/** @returns {{ ok: false, reason: string, message: string }} */
const noKey = () => ({ ok: false, reason: 'no-key', message: 'нет ключа' });

describe('граничные ветки: null-входы и пустые виды', () => {
  it('computeTrackingView(null) / computeDuoView(null) → null', () => {
    expect(C.computeTrackingView(null, {}, {})).toBeNull();
    expect(C.computeDuoView(null, {}, {})).toBeNull();
  });

  it('computeTrackingView: танк без прироста боёв в строки не попадает', () => {
    const tracking = {
      startedAt: 't',
      nickname: 'x',
      baseTotal: { battles: 100, wins: 60, damage: 180000 },
      baseTanks: { 1: { battles: 10, wins: 6, damage: 18000 } },
      meta: {},
      fieldsV2: false,
    };
    const v = C.computeTrackingView(
      tracking,
      { 1: { battles: 10, wins: 6, damage: 18000, mastery: 0 } },
      { regularBattles: 100, wins: 60, damageDealt: 180000 },
    );
    expect(v.rows).toEqual([]);
    expect(v.hasBattles).toBe(false);
    expect(v.total.winrate).toBeNull();
  });

  it('dailyBaseValid: нет базы / база больше карьеры → false', () => {
    expect(C.dailyBaseValid(null, { regularBattles: 100 }, '2026-12-10', 7)).toBe(false);
    expect(
      C.dailyBaseValid(
        { date: '2026-12-10', battles: 200, accountId: 7 },
        { regularBattles: 100 },
        '2026-12-10',
        7,
      ),
    ).toBe(false);
  });

  it('aiNum: NaN/Infinity → null; без digits — локальная строка', () => {
    expect(C.aiNum(NaN)).toBeNull();
    expect(C.aiNum(Infinity)).toBeNull();
    expect(C.aiNum(undefined)).toBeNull();
    expect(typeof C.aiNum(5)).toBe('string');
  });

  it('masteryMap: не-объект в значениях пропускается', () => {
    expect(
      C.masteryMapFromAchievementsEntry({
        2: null,
        3: { achievements: { markOfMastery: 1 } },
        4: 'x',
      }),
    ).toEqual({ 3: 1 });
  });

  it('parseLatestYml: пусто / без версии → null; только версия → null-поля', () => {
    expect(C.parseLatestYml('')).toBeNull();
    expect(C.parseLatestYml(null)).toBeNull();
    expect(C.parseLatestYml('foo: bar\n')).toBeNull();
    const y = C.parseLatestYml("version: '2.2.3'\n");
    expect(y.version).toBe('2.2.3');
    expect(y.downloadUrl).toBeNull();
    expect(y.size).toBeNull();
    expect(y.releaseDate).toBe('');
  });

  it('compareVersions: пустые входы → 0 / -1', () => {
    expect(C.compareVersions('', '')).toBe(0);
    expect(C.compareVersions(null, null)).toBe(0);
    expect(C.compareVersions(null, '1')).toBe(-1);
    expect(C.compareVersions('1', null)).toBe(1);
  });

  it('normalizeTankStatsData: нет data → []', () => {
    expect(C.normalizeTankStatsData(null, 7)).toEqual([]);
    expect(C.normalizeTankStatsData({}, 7)).toEqual([]);
    expect(C.normalizeTankStatsData({ data: {} }, 7)).toEqual([]);
  });

  it('normalizeWgImgUrl: не-строка → null; https — как есть', () => {
    expect(C.normalizeWgImgUrl(/** @type {any} */ (123))).toBeNull();
    expect(C.normalizeWgImgUrl('https://x/y.png')).toBe('https://x/y.png');
  });

  it('keylessSnapshotDateLabel: мусор — как есть, пусто — «—»', () => {
    expect(C.keylessSnapshotDateLabel('мусор')).toBe('мусор');
    expect(C.keylessSnapshotDateLabel(null)).toBe('—');
    expect(C.keylessSnapshotDateLabel('')).toBe('—');
  });

  it('humanizeAchName: пусто → «Награда»; cleanAiText: пусто → пусто', () => {
    expect(C.humanizeAchName('')).toBe('Награда');
    expect(C.cleanAiText('')).toBe('');
    expect(C.cleanAiText(null)).toBe('');
  });

  it('isInvalidKeyError: 407 + application_id → true', () => {
    expect(C.isInvalidKeyError({ error: { code: 407, field: 'application_id' } })).toBe(true);
    expect(C.isInvalidKeyError({ error: { code: 407, field: 'other' } })).toBe(false);
    expect(C.isInvalidKeyError({})).toBe(false);
  });
});

describe('граничные ветки: buildCareer', () => {
  it('private.battle_life_time → battleTime и avgBattleTime', () => {
    const info = JSON.parse(JSON.stringify(INFO));
    info.private = { battle_life_time: 29209 * 300 };
    const c = C.buildCareer(596244581, info);
    expect(c.battleTime).toBe(29209 * 300);
    expect(c.avgBattleTime).toBe(300);
  });

  it('без battle_life_time → null', () => {
    const c = C.buildCareer(596244581, INFO);
    expect(c.battleTime).toBeNull();
    expect(c.avgBattleTime).toBeNull();
  });

  it('sessionStats: damageDealt нет — считается из avgDamage', () => {
    const s = C.sessionStats(
      {
        battles: 0,
        wins: 0,
        damage: 0,
        baseBattles: 100,
        baseWins: 60,
        baseDamage: 100000,
        startedAt: 't',
      },
      { regularBattles: 103, wins: 62, avgDamage: 1000 },
    );
    expect(s.battles).toBe(3);
    expect(s.damage).toBe(3000);
    expect(s.wins).toBe(2);
  });

  it('computeDailyProgress: чужая дата базы → 0; база без damage → null', () => {
    const dp = C.computeDailyProgress(
      { targetBattles: 10, targetWinrate: 60 },
      { date: '2026-12-09', battles: 100, wins: 60, damage: 100000 },
      { regularBattles: 105, wins: 63, damageDealt: 110000 },
      '2026-12-10',
    );
    expect(dp.battles).toBe(0);
    expect(dp.winrate).toBeNull();
    const dp2 = C.computeDailyProgress(
      { targetBattles: 0, targetWinrate: 0 },
      { date: '2026-12-10', battles: 100, wins: 60 },
      { regularBattles: 105, wins: 63, damageDealt: 110000 },
      '2026-12-10',
    );
    expect(dp2.battles).toBe(5);
    expect(dp2.damage).toBeNull();
    expect(dp2.avgDamage).toBeNull();
    expect(dp2.battlesPct).toBeNull();
    expect(dp2.winrateMet).toBeNull();
  });

  it('validateServerCareer: не-объект / плохая дата → null', () => {
    expect(C.validateServerCareer(null)).toBeNull();
    expect(C.validateServerCareer('x')).toBeNull();
    expect(
      C.validateServerCareer({ regularBattles: 100, wins: 50, date: '10.12.2026' }),
    ).toBeNull();
    expect(C.validateServerCareer({ regularBattles: 100, wins: 50 })).toBeNull();
  });
});

describe('граничные ветки: wgApiErrorMessage', () => {
  it('REQUEST_LIMIT_EXCEEDED → про ограничение', () => {
    expect(C.wgApiErrorMessage({ error: { message: 'REQUEST_LIMIT_EXCEEDED' } })).toContain(
      'ограничило запросы',
    );
  });

  it('METHOD_NOT_FOUND → про обновление приложения', () => {
    expect(
      C.wgApiErrorMessage({ error: { message: 'METHOD_NOT_FOUND', code: 404 } }, 'x'),
    ).toContain('не поддержало запрос');
  });

  it('INVALID_ACCOUNT_ID / 402 → аккаунт не найден', () => {
    expect(C.wgApiErrorMessage({ error: { message: 'INVALID_ACCOUNT_ID' } })).toContain(
      'Аккаунт не найден',
    );
    expect(C.wgApiErrorMessage({ error: { code: 402 } })).toContain('Аккаунт не найден');
  });

  it('прочая ошибка → «Ошибка Wargaming API: <msg> (код <code>)»', () => {
    expect(C.wgApiErrorMessage({ error: { message: 'SOME_THING', code: 500 } })).toBe(
      'Ошибка Wargaming API: SOME_THING (код 500)',
    );
  });

  it('нет error вообще → «API не вернуло данные»', () => {
    expect(C.wgApiErrorMessage({})).toContain('API не вернуло данные');
    expect(C.wgApiErrorMessage(null)).toContain('API не вернуло данные');
  });
});

describe('граничные ветки: buildCareerFromServerFile — fallback по дням', () => {
  const fakeNorm = (raw) => ({
    accountId: 596244581,
    nickname: 'KoJlu6pu_B_qpoKyce_',
    updatedAt: null,
    snapshots: {
      '2026-12-09': {
        battles: 100,
        wins: 60,
        damage: 180000,
        survived: 50,
        hits: 800,
        shots: 1000,
        xp: 50000,
        frags: 70,
      },
    },
  });

  it('без блока career — карьера из последнего снимка по дням', () => {
    const c = C.buildCareerFromServerFile({ nickname: 'x', snapshots: {} }, 596244581, fakeNorm);
    expect(c.regularBattles).toBe(100);
    expect(c.winrate).toBe(60);
    expect(c.avgDamage).toBe(1800);
    expect(c.keyless).toBe(true);
    expect(c.snapshotDate).toBe('2026-12-09');
    expect(c.ratedBattles).toBe(0);
    expect(c.totalBattles).toBe(100);
  });

  it('нормализатора нет / вернул null / пустые снимки → null', () => {
    expect(C.buildCareerFromServerFile({ snapshots: {} }, 1)).toBeNull();
    expect(C.buildCareerFromServerFile({ snapshots: {} }, 1, () => null)).toBeNull();
    expect(C.buildCareerFromServerFile({ snapshots: {} }, 1, () => ({ snapshots: {} }))).toBeNull();
    expect(C.buildCareerFromServerFile(null, 1, fakeNorm)).toBeNull();
  });
});

describe('граничные ветки: createWgApi — fetchAccountInfo fallback', () => {
  it('первый ответ без статистики → повторный запрос без fields, возвращается полный', async () => {
    const api = C.createWgApi({
      fetchJson: async (url) => {
        if (url.includes('fields='))
          return JSON.stringify({
            status: 'ok',
            data: { 596244581: { nickname: 'x', statistics: {} } },
          });
        return JSON.stringify({ status: 'ok', data: { 596244581: INFO } });
      },
      requireApiKey: okKey,
    });
    const d = await api.fetchAccountInfo(
      { account_id: 596244581, nickname: 'x', region: 'eu' },
      'K',
    );
    expect(d.status).toBe('ok');
    expect(d.data[596244581].statistics.all.battles).toBe(29209);
  });

  it('повторный запрос упал — остаётся первый ответ', async () => {
    const partial = { status: 'ok', data: { 596244581: { nickname: 'x', statistics: {} } } };
    const api = C.createWgApi({
      fetchJson: async (url) => {
        if (url.includes('fields=')) return JSON.stringify(partial);
        throw new Error('Failed to fetch');
      },
      requireApiKey: okKey,
    });
    const d = await api.fetchAccountInfo(
      { account_id: 596244581, nickname: 'x', region: 'eu' },
      'K',
    );
    expect(d).toEqual(partial);
  });

  it('status !== ok — возвращается как есть, без fallback', async () => {
    const api = C.createWgApi({
      fetchJson: async () =>
        JSON.stringify({
          status: 'error',
          error: { message: 'INVALID_APPLICATION_ID', code: 407 },
        }),
      requireApiKey: okKey,
    });
    const d = await api.fetchAccountInfo({ account_id: 1, nickname: 'x', region: 'eu' }, 'K');
    expect(d.status).toBe('error');
  });
});

describe('граничные ветки: createWgApi — searchClans / clanMembers', () => {
  it('searchClans: без ключа / короткий запрос / ok / api-error / сбой сети', async () => {
    const apiNoKey = C.createWgApi({
      fetchJson: async () => {
        throw new Error('no call');
      },
      requireApiKey: noKey,
    });
    expect((await apiNoKey.searchClans('AB', 'eu')).ok).toBe(false);
    const api = C.createWgApi({
      fetchJson: async (url) => {
        if (url.includes('search=%5B%5B')) throw new Error('Failed to fetch');
        if (url.includes('search=ER'))
          return JSON.stringify({ status: 'error', error: { message: 'X' } });
        return JSON.stringify({
          status: 'ok',
          data: [{ clan_id: 1, name: 'Clan', tag: 'CL', members_count: 5 }],
        });
      },
      requireApiKey: okKey,
    });
    expect(await api.searchClans('A', 'eu')).toEqual({
      ok: false,
      reason: 'bad-query',
      message: 'Введите минимум 2 символа названия или тега клана.',
    });
    const r = await api.searchClans('Cl', 'eu');
    expect(r.ok).toBe(true);
    expect(r.clans).toEqual([{ clan_id: 1, name: 'Clan', tag: 'CL', members_count: 5 }]);
    expect((await api.searchClans('ER', 'eu')).ok).toBe(false);
    const netErr = await api.searchClans('[[', 'eu');
    expect(netErr.ok).toBe(false);
    expect(netErr.message).toContain('Не удалось выполнить поиск клана');
  });

  it('clanMembers: ok с сортировкой по нику / клан не найден / api-error / сбой сети', async () => {
    const api = C.createWgApi({
      fetchJson: async (url) => {
        if (url.includes('clan_id=404')) return JSON.stringify({ status: 'ok', data: {} });
        if (url.includes('clan_id=500'))
          return JSON.stringify({ status: 'error', error: { message: 'X' } });
        if (url.includes('clan_id=999')) throw new Error('Failed to fetch');
        return JSON.stringify({
          status: 'ok',
          data: {
            1: {
              members: {
                2: { account_id: 2, account_name: 'Bravo', role: 'commander' },
                1: { account_id: 1, account_name: 'Alpha', role: 'member' },
              },
            },
          },
        });
      },
      requireApiKey: okKey,
    });
    const r = await api.clanMembers(1, 'eu');
    expect(r.ok).toBe(true);
    expect(r.members.map((m) => m.nickname)).toEqual(['Alpha', 'Bravo']);
    expect((await api.clanMembers(404, 'eu')).message).toBe('Клан не найден.');
    expect((await api.clanMembers(500, 'eu')).ok).toBe(false);
    expect((await api.clanMembers(999, 'eu')).ok).toBe(false);
    const apiNoKey = C.createWgApi({
      fetchJson: async () => {
        throw new Error('no call');
      },
      requireApiKey: noKey,
    });
    expect((await apiNoKey.clanMembers(1, 'eu')).ok).toBe(false);
  });
});

describe('граничные ветки: createWgApi — searchPlayers / fetchPlayerCareer ошибки', () => {
  it('searchPlayers: короткий запрос / api-error / сбой сети', async () => {
    const api = C.createWgApi({
      fetchJson: async (url) => {
        if (url.includes('search=ER'))
          return JSON.stringify({ status: 'error', error: { message: 'X' } });
        if (url.includes('search=NE')) throw new Error('Failed to fetch');
        return JSON.stringify({ status: 'ok', data: [] });
      },
      requireApiKey: okKey,
    });
    expect(await api.searchPlayers('A', 'eu')).toEqual({
      ok: false,
      reason: 'bad-query',
      message: 'Введите минимум 2 символа ника.',
    });
    expect((await api.searchPlayers('ER', 'eu')).ok).toBe(false);
    expect((await api.searchPlayers('NE', 'eu')).ok).toBe(false);
    expect((await api.searchPlayers('NE', 'eu')).message).toContain('Не удалось выполнить поиск');
  });

  it('fetchPlayerCareer: неверный id / api-error / нет данных / сбой сети', async () => {
    const apiBad = C.createWgApi({
      fetchJson: async () => {
        throw new Error('no call');
      },
      requireApiKey: okKey,
    });
    expect(await apiBad.fetchPlayerCareer(0, 'x', 'eu', 'K')).toEqual({
      ok: false,
      reason: 'bad-id',
      message: 'Неверный ID аккаунта.',
    });
    const mk = (body) => C.createWgApi({ fetchJson: async () => body, requireApiKey: okKey });
    const e1 = await mk(
      JSON.stringify({ status: 'error', error: { message: 'X' } }),
    ).fetchPlayerCareer(1, 'x', 'eu', 'K');
    expect(e1.ok).toBe(false);
    const e2 = await mk(JSON.stringify({ status: 'ok', data: {} })).fetchPlayerCareer(
      1,
      'x',
      'eu',
      'K',
    );
    expect(e2.ok).toBe(false);
    expect(e2.message).toContain('не вернул статистику');
    const e3 = await mk(JSON.stringify({ status: 'ok', data: { 1: INFO } })).fetchPlayerCareer(
      1,
      'x',
      'eu',
      'K',
    );
    expect(e3.ok).toBe(true);
    const apiThrow = C.createWgApi({
      fetchJson: async () => {
        throw new Error('Failed to fetch');
      },
      requireApiKey: okKey,
    });
    const e4 = await apiThrow.fetchPlayerCareer(1, 'x', 'eu', 'K');
    expect(e4.ok).toBe(false);
    expect(e4.message).toContain('Не удалось загрузить статистику игрока');
  });
});

describe('граничные ветки: fetchJsonRetry без waitFn', () => {
  it('успех с первой попытки — default waitFn создаётся, но не вызывается', async () => {
    const r = await C.fetchJsonRetry(async () => 'ok', 'https://x', 1000);
    expect(r).toBe('ok');
  });

  it('один сбой сети без waitFn — реальная задержка 1 с (default setTimeout)', async () => {
    let calls = 0;
    const t0 = Date.now();
    const r = await C.fetchJsonRetry(
      async () => {
        calls++;
        if (calls === 1) throw new Error('Failed to fetch');
        return 'ok';
      },
      'https://x',
      1000,
    );
    expect(r).toBe('ok');
    expect(calls).toBe(2);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
  }, 10000);
});
