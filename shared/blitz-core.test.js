// Тесты shared/blitz-core.js — чистый Node, без зависимостей.
// Запуск: node shared/blitz-core.test.js
// Фикстура — официальные цифры аккаунта KoJlu6pu_B_qpoKyce_ (ID 596244581):
// 29 209 обычных боёв, 18 095 побед (61,95%), средний урон 1 841,
// точность 83,86%, выживаемость 45,05%; рейтинг: 6 893 боёв.
// Турниры (2 969) API в account/info не отдаёт — buildCareer их не
// выдумывает (tournamentBattles: 0), поэтому totalBattles = 36 102,
// а не 39 071 из профиля. Это честно и задокументировано.
'use strict';
const assert = require('node:assert');
const C = require('./blitz-core.js');

let n = 0;
function t(name, fn) {
  fn();
  n++;
  console.log('ok ' + n + ' - ' + name);
}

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

t('buildCareer: официальные цифры аккаунта', () => {
  const c = C.buildCareer(596244581, INFO);
  assert.strictEqual(c.regularBattles, 29209);
  assert.strictEqual(c.ratedBattles, 6893);
  assert.strictEqual(c.totalBattles, 36102); // без турниров — API их не отдаёт
  assert.strictEqual(c.tournamentBattles, 0);
  assert.strictEqual(c.winrate, 61.95);
  assert.strictEqual(c.avgDamage, 1841);
  assert.strictEqual(c.hitRate, 83.86);
  assert.strictEqual(c.survival, 45.05);
  assert.strictEqual(c.ratedWinrate, 60.93);
  assert.strictEqual(c.ratedAvgDamage, 1741);
  assert.strictEqual(c.ratedMmRating, 1234);
  assert.strictEqual(c.updatedAt, 1765400000 * 1000);
  assert.strictEqual(c.survived, 13159);
  assert.strictEqual(c.sourceLabel, 'Живые данные Wargaming API');
});

t('buildCareer: пустая статистика не падает', () => {
  const c = C.buildCareer(1, { nickname: 'x', statistics: {} });
  assert.strictEqual(c.regularBattles, 0);
  assert.strictEqual(c.winrate, null);
  assert.strictEqual(c.survival, null);
});

t('apiHost/compareVersions', () => {
  assert.strictEqual(C.apiHost('na'), 'api.wotblitz.com');
  assert.strictEqual(C.apiHost('asia'), 'api.wotblitz.asia');
  assert.strictEqual(C.apiHost('eu'), 'api.wotblitz.eu');
  assert.strictEqual(C.compareVersions('2.1.10.22', '2.1.10.21'), 1);
  assert.strictEqual(C.compareVersions('2.2.4', '2.2.4'), 0);
  assert.strictEqual(C.compareVersions('2.1.9', '2.1.10'), -1);
});

t('parseLatestYml: полный URL ассета', () => {
  const y = C.parseLatestYml(
    "version: '2.2.3'\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.3/BlitzStats-Setup-2.2.3.exe\n    size: 92018910\nreleaseDate: '2026-12-10T00:41:00.000Z'\n",
  );
  assert.strictEqual(y.version, '2.2.3');
  assert.strictEqual(y.size, 92018910);
  assert.ok(y.downloadUrl.startsWith('https://github.com/'));
});

t('normalizeTankStatsList/Data: все формы ответа WG', () => {
  assert.deepStrictEqual(C.normalizeTankStatsList(null), []);
  assert.deepStrictEqual(C.normalizeTankStatsList([{ tank_id: 1 }]), [{ tank_id: 1 }]);
  assert.deepStrictEqual(C.normalizeTankStatsList({ tank_id: 5 }), [{ tank_id: 5 }]);
  assert.strictEqual(C.normalizeTankStatsList({ 1: { tank_id: 1 }, 2: { tank_id: 2 } }).length, 2);
  assert.strictEqual(C.normalizeTankStatsData({ data: { 7: [{ tank_id: 1 }] } }, 7).length, 1);
  assert.strictEqual(C.normalizeTankStatsData({ data: [] }, 7).length, 0);
});

t('tankStatsEntry: mastery строкой и null', () => {
  const e = C.tankStatsEntry({
    all: { battles: 10, wins: 6, damage_dealt: 20000 },
    mark_of_mastery: '4',
  });
  assert.strictEqual(e.mastery, 4);
  assert.strictEqual(e.battles, 10);
  const e2 = C.tankStatsEntry({ all: {} });
  assert.strictEqual(e2.mastery, 0);
});

t('masteryFromAchievements: степень 1–4, а не «всё Мастер»', () => {
  assert.strictEqual(C.masteryFromAchievements({ markOfMastery: 2 }), 2); // было бы 4 в .exe
  assert.strictEqual(C.masteryFromAchievements({ markOfMastery: 4 }), 4);
  assert.strictEqual(C.masteryFromAchievements({ markOfMasteryI: 3 }), 3);
  assert.strictEqual(C.masteryFromAchievements({ markOfMasteryIII: 1 }), 1);
  assert.strictEqual(C.masteryFromAchievements({}), 0);
  assert.strictEqual(C.masteryFromAchievements(null), 0);
});

t('masteryMapFromAchievementsEntry: три формы ответа', () => {
  assert.deepStrictEqual(
    C.masteryMapFromAchievementsEntry([{ tank_id: 1, achievements: { markOfMastery: 3 } }]),
    { 1: 3 },
  );
  assert.deepStrictEqual(
    C.masteryMapFromAchievementsEntry({ 2: { achievements: { markOfMastery: 1 } } }),
    { 2: 1 },
  );
  assert.deepStrictEqual(
    C.masteryMapFromAchievementsEntry({ tank_id: 3, achievements: { markOfMastery: 4 } }),
    { 3: 4 },
  );
});

t('computeTrackingView: дельты, mastery — текущее, unknown-флаг', () => {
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
  assert.strictEqual(v.total.battles, 5);
  assert.strictEqual(v.rows.length, 2);
  assert.strictEqual(v.rows[0].tankId, 1);
  assert.strictEqual(v.rows[0].stats.frags, 4);
  assert.strictEqual(v.rows[0].stats.mastery, 3);
  assert.strictEqual(v.rows[0].mastery, 3);
  assert.strictEqual(v.rows[0].unknown, false);
  assert.strictEqual(v.rows[1].unknown, true); // нет меты — BlitzKit-фолбэк иконки
  assert.ok(v.rows[1].image.includes('api.blitzkit.app/tanks/2/'));
  assert.strictEqual(v.fieldsV2, true);
});

t('computeDuoView/sessionStats/computeDailyProgress/dailyBaseValid', () => {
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
  assert.strictEqual(dv.me.battles, 10);
  assert.strictEqual(dv.partner.battles, 5);
  assert.strictEqual(dv.total.battles, 15);
  assert.strictEqual(dv.hasBattles, true);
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
  assert.strictEqual(s.battles, 3);
  assert.strictEqual(s.beforeWinrate, 60);
  assert.strictEqual(s.beforeAvgDamage, 1000);
  const dp = C.computeDailyProgress(
    { targetBattles: 10, targetWinrate: 60 },
    { date: '2026-12-10', battles: 100, wins: 60, damage: 100000 },
    { regularBattles: 105, wins: 63, damageDealt: 110000 },
    '2026-12-10',
  );
  assert.strictEqual(dp.battles, 5);
  assert.strictEqual(dp.avgDamage, 2000);
  assert.strictEqual(dp.damage, 10000);
  assert.strictEqual(
    C.dailyBaseValid(
      { date: '2026-12-10', battles: 100, accountId: 7 },
      { regularBattles: 105 },
      '2026-12-10',
      7,
    ),
    true,
  );
  assert.strictEqual(
    C.dailyBaseValid(
      { date: '2026-12-10', battles: 0, accountId: 7 },
      { regularBattles: 105 },
      '2026-12-10',
      7,
    ),
    false,
  );
  assert.strictEqual(
    C.dailyBaseValid(
      { date: '2026-12-10', battles: 100, accountId: 8 },
      { regularBattles: 105 },
      '2026-12-10',
      7,
    ),
    false,
  );
});

t('blitzkitTankIcon/normalizeWgImgUrl/wgApiErrorMessage/isInvalidKeyError', () => {
  assert.strictEqual(
    C.blitzkitTankIcon(7169, 'big'),
    'https://api.blitzkit.app/tanks/7169/icons/big.webp?v=2',
  );
  assert.strictEqual(
    C.normalizeWgImgUrl(
      'http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/small/warrior.png',
    ),
    'https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/warrior.png',
  );
  assert.strictEqual(C.normalizeWgImgUrl('http://x/y.png'), 'https://x/y.png');
  assert.strictEqual(C.normalizeWgImgUrl(null), null);
  assert.ok(
    C.wgApiErrorMessage(
      { error: { message: 'INVALID_APPLICATION_ID', code: 407, field: 'application_id' } },
      'x',
    ).includes('неверный или отозван'),
  );
  assert.ok(
    C.wgApiErrorMessage(
      { error: { message: 'INVALID_FIELDS', field: 'statistics.all' } },
      'x',
    ).includes('неверные поля'),
  );
  assert.strictEqual(C.isInvalidKeyError({ error: { message: 'INVALID_APPLICATION_ID' } }), true);
  assert.strictEqual(C.isInvalidKeyError({ error: { message: 'OTHER' } }), false);
});

t('validateServerCareer/buildCareerFromServerFile/keylessSnapshotDateLabel', () => {
  assert.strictEqual(
    C.validateServerCareer({ regularBattles: 0, wins: 0, date: '2026-12-10' }),
    null,
  );
  assert.strictEqual(
    C.validateServerCareer({ regularBattles: 100, wins: 150, date: '2026-12-10' }),
    null,
  );
  assert.strictEqual(C.keylessSnapshotDateLabel('2026-12-10'), '10.12.2026');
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
  assert.strictEqual(c.winrate, 61.95);
  assert.strictEqual(c.avgDamage, 1841);
  assert.strictEqual(c.keyless, true);
  assert.strictEqual(c.snapshotDate, '2026-12-09');
  assert.strictEqual(
    C.buildCareerFromServerFile({ career: { regularBattles: 5, wins: 9, date: '2026-12-09' } }, 1),
    null,
  );
});

t('cleanAiText/aiNum/humanizeAchName', () => {
  assert.strictEqual(C.cleanAiText('**Жирно** # Заг\n\n\nтекст `код`'), 'Жирно # Заг\n\nтекст код');
  assert.strictEqual(C.cleanAiText('## Заголовок\nтекст'), 'Заголовок\nтекст');
  assert.strictEqual(C.aiNum(61.95, 2), '61,95');
  assert.strictEqual(C.aiNum(null), null);
  assert.strictEqual(C.humanizeAchName('medalKolobanov'), 'Kolobanov');
});

(async () => {
  t('createWgApi: searchPlayers с моком fetchJson + keyless', async () => {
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
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.players[0].nickname, 'Test');
    assert.ok(calls[0].includes('api.wotblitz.eu/wotb/account/list/'));
    assert.ok(calls[0].includes('application_id=K'));
  });
  t('createWgApi: без ключа — keyless-ник находится, чужой — отказ', async () => {
    const api = C.createWgApi({
      fetchJson: async () => {
        throw new Error('must not be called');
      },
      requireApiKey: () => ({ ok: false, reason: 'no-key', message: 'нет ключа' }),
      keyless: { accountId: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_' },
    });
    const r1 = await api.searchPlayers('KoJlu', 'eu');
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.keyless, true);
    const r2 = await api.searchPlayers('SomeoneElse', 'eu');
    assert.strictEqual(r2.ok, false);
  });
  t('createWgApi: fetchPlayerCareer строит карьеру из buildCareer', async () => {
    const api = C.createWgApi({
      fetchJson: async () => JSON.stringify({ status: 'ok', data: { 596244581: INFO } }),
      requireApiKey: () => ({ ok: true, key: 'K' }),
    });
    const r = await api.fetchPlayerCareer(596244581, 'KoJlu6pu_B_qpoKyce_', 'eu', 'K');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.player.career.winrate, 61.95);
    assert.strictEqual(r.player.career.avgDamage, 1841);
  });
  t('createWgApi: fetchTankMasteryMap — кэш только успеха', async () => {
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
    assert.deepStrictEqual(r1.map, { 1: 2 });
    const r2 = await api.fetchTankMasteryMap({ account_id: 7, region: 'eu' }, 'K', r1.cache);
    assert.strictEqual(n, 1); // второй раз — из кэша
    assert.deepStrictEqual(r2.map, { 1: 2 });
  });
  console.log('\nALL ' + n + ' TESTS PASSED');
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
