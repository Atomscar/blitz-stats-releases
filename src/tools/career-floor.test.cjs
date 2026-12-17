// Blitz Stats — тесты пола карьеры (2.2.7, баги K + D2).
// Запуск: node --test tools/career-floor.test.cjs
// Проверяет ЖИВЫЕ модули: server-snapshots.js (cleanCareer +
// normalizeServerFile) и career-floor.js (high-water mark).
// Реальные числа владельца (живой серверный снимок 2026-12-11):
// total 39 071 = regular 29 209 + rated 6 893 + tournament 2 969.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const ServerSnapshots = requireHere('../server-snapshots.js');
const CareerFloor = requireHere('../career-floor.js');

const ACCOUNT_ID = 596244581;

// Живой серверный файл snapshots/596244581.json (2026-12-11T20:15:18Z),
// урезанный до нужных полей.
function liveServerFile() {
  return {
    format: 1,
    account_id: ACCOUNT_ID,
    region: 'eu',
    nickname: 'KoJlu6pu_B_qpoKyce_',
    updated_at: '2026-12-11T20:15:18.520Z',
    snapshots: {
      '2026-12-08': {
        battles: 29209,
        wins: 18095,
        damage: 53773769,
        winrate: 61.95,
        avgDamage: 1841,
        survived: 13158,
        hits: 83860,
        shots: 100000,
        xp: 22724602,
        frags: 30100,
        accountId: ACCOUNT_ID,
      },
      '2026-12-11': {
        battles: 29209,
        wins: 18095,
        damage: 53751136,
        winrate: 61.95,
        avgDamage: 1840,
        survived: 13158,
        hits: 195549,
        shots: 233183,
        xp: 22718406,
        frags: 30196,
        accountId: ACCOUNT_ID,
      },
    },
    career: {
      date: '2026-12-11',
      totalBattles: 39071,
      regularBattles: 29209,
      wins: 18095,
      losses: 10940,
      winrate: 61.95,
      avgDamage: 1840,
      damageDealt: 53751136,
      damageReceived: 33380410,
      damageRatio: 1.61,
      survival: 45.05,
      survived: 13158,
      hitRate: 83.86,
      hits: 195549,
      shots: 233183,
      avgXp: 778,
      xp: 22718406,
      avgSpotted: 1.14,
      spotted: 33385,
      frags: 30196,
      fragsPerBattle: 1.03,
      deaths: 16051,
      destructionRatio: 1.88,
      ratedBattles: 6893,
      ratedWins: 4200,
      ratedWinrate: 60.93,
      ratedAvgDamage: 1741,
      ratedDamageDealt: 12000713,
      tournamentBattles: 2969,
      recordDamage: 7160,
      recordFrags: 7,
      recordXp: 2821,
    },
  };
}

// Сырая карьера из buildCareer: API отдаёт только regular + rating,
// tournamentBattles всегда null.
function liveBuildCareer(over) {
  const c = {
    nickname: 'KoJlu6pu_B_qpoKyce_',
    accountId: ACCOUNT_ID,
    totalBattles: 36102,
    regularBattles: 29209,
    ratedBattles: 6893,
    ratedWins: 4200,
    tournamentBattles: null,
    ratedWinrate: 60.93,
    ratedAvgDamage: 1741,
    ratedLosses: 2693,
    ratedDamageDealt: 12000713,
    ratedMmRating: 2345.5,
    ratedLeague: 'Silver',
    wins: 18095,
    losses: 11114,
    winrate: 61.95,
    avgDamage: 1840,
    avgXp: 777,
    battleTime: null,
    avgBattleTime: null,
    updatedAt: null,
    lastBattleTime: null,
    hitRate: 83.86,
    survival: 45.05,
    avgSpotted: 1.14,
    damageDealt: 53751136,
    damageReceived: 33380410,
    damageRatio: 1.61,
    destructionRatio: 1.88,
    frags: 30196,
    deaths: 16051,
    xp: 22718406,
    fragsPerBattle: 1.03,
    recordDamage: null,
    recordFrags: null,
    recordXp: null,
    wins365: null,
    battles365: null,
    winrate365: null,
    sourceLabel: 'Живые данные Wargaming API',
  };
  return Object.assign(c, over || {});
}

test('normalizeServerFile сохраняет раздел career с реальными числами', () => {
  const norm = ServerSnapshots.normalizeServerFile(liveServerFile());
  assert.ok(norm, 'файл нормализуется');
  assert.ok(norm.career, 'раздел career сохранён');
  assert.equal(norm.career.totalBattles, 39071);
  assert.equal(norm.career.regularBattles, 29209);
  assert.equal(norm.career.ratedBattles, 6893);
  assert.equal(norm.career.ratedWins, 4200);
  assert.equal(norm.career.ratedDamageDealt, 12000713);
  assert.equal(norm.career.tournamentBattles, 2969);
  assert.equal(norm.career.survived, 13158);
  assert.equal(Object.keys(norm.snapshots).length, 2, 'снимки на месте');
});

test('cleanCareer отбрасывает мусор, но не роняет файл', () => {
  assert.equal(ServerSnapshots.cleanCareer(null), null);
  assert.equal(ServerSnapshots.cleanCareer({}), null, 'без regularBattles — null');
  assert.equal(
    ServerSnapshots.cleanCareer({ regularBattles: 100, wins: 101 }),
    null,
    'wins > regular — null',
  );
  assert.equal(ServerSnapshots.cleanCareer({ regularBattles: -5 }), null, 'отрицательные — null');
  const file = liveServerFile();
  file.career = { regularBattles: 100, wins: 101 };
  const norm = ServerSnapshots.normalizeServerFile(file);
  assert.ok(norm, 'файл с мусором в career всё равно нормализуется');
  assert.equal(norm.career, null, 'мусорная карьера — null');
  assert.equal(Object.keys(norm.snapshots).length, 2, 'снимки целы');
});

test('пол: реальные данные — total 39071, rated 6893, tournament 2969', () => {
  const norm = ServerSnapshots.normalizeServerFile(liveServerFile());
  const r = CareerFloor.applyCareerFloor(liveBuildCareer(), {
    prev: null,
    floor: null,
    serverCareer: norm.career,
    accountId: ACCOUNT_ID,
  });
  assert.equal(r.career.totalBattles, 39071);
  assert.equal(r.career.regularBattles, 29209);
  assert.equal(r.career.ratedBattles, 6893);
  assert.equal(r.career.ratedWins, 4200);
  assert.equal(r.career.tournamentBattles, 2969);
  assert.equal(r.career.winrate, 61.95, 'винрейт не поплыл');
  assert.equal(r.career.avgDamage, 1840, 'средний урон не поплыл');
  assert.equal(r.career.ratedWinrate, 60.93);
  assert.equal(r.career.ratedAvgDamage, 1741);
  assert.ok(r.floor, 'пол построен');
  assert.equal(r.floor.tournamentBattles, 2969, 'пол помнит турниры');
  assert.equal(r.floor.ratedBattles, 6893, 'пол помнит рейтинг');
});

test('D2: сброс рейтингового сезона (rated API = 0) не роняет total', () => {
  const norm = ServerSnapshots.normalizeServerFile(liveServerFile());
  // 1) нормальная загрузка строит пол.
  const first = CareerFloor.applyCareerFloor(liveBuildCareer(), {
    prev: null,
    floor: null,
    serverCareer: norm.career,
    accountId: ACCOUNT_ID,
  });
  assert.equal(first.career.totalBattles, 39071);
  // 2) сезон сбросился: API вернул rating.battles = 0.
  const reset = CareerFloor.applyCareerFloor(
    liveBuildCareer({
      totalBattles: 29209,
      ratedBattles: 0,
      ratedWins: 0,
      ratedLosses: 0,
      ratedDamageDealt: 0,
      ratedWinrate: null,
      ratedAvgDamage: null,
    }),
    { prev: first.career, floor: first.floor, serverCareer: norm.career, accountId: ACCOUNT_ID },
  );
  assert.equal(reset.career.ratedBattles, 6893, 'рейтинг удержан полом');
  assert.equal(reset.career.ratedWins, 4200);
  assert.equal(reset.career.ratedDamageDealt, 12000713);
  assert.equal(reset.career.ratedWinrate, 60.93, 'винрейт рейтинга пересчитан с пола');
  assert.equal(reset.career.ratedAvgDamage, 1741);
  assert.equal(reset.career.tournamentBattles, 2969, 'турниры на месте');
  assert.equal(reset.career.totalBattles, 39071, 'total не упал');
});

test('без снимка tournamentBattles остаётся null (честное «без турниров»)', () => {
  const r = CareerFloor.applyCareerFloor(liveBuildCareer(), {
    prev: null,
    floor: null,
    serverCareer: null,
    accountId: ACCOUNT_ID,
  });
  assert.equal(r.career.tournamentBattles, null);
  assert.equal(r.career.totalBattles, 36102, 'без турниров — только regular + rated');
});

test('пол только растёт и не применяется к чужому аккаунту', () => {
  const norm = ServerSnapshots.normalizeServerFile(liveServerFile());
  const first = CareerFloor.applyCareerFloor(liveBuildCareer(), {
    prev: null,
    floor: null,
    serverCareer: norm.career,
    accountId: ACCOUNT_ID,
  });
  // Живые данные выросли: +10 боёв, +5 побед — пол растёт вместе с ними.
  const grown = CareerFloor.applyCareerFloor(
    liveBuildCareer({ regularBattles: 29219, wins: 18100, totalBattles: 36112 }),
    { prev: first.career, floor: first.floor, serverCareer: norm.career, accountId: ACCOUNT_ID },
  );
  assert.equal(grown.career.regularBattles, 29219);
  assert.equal(grown.career.totalBattles, 39081, 'рост учтён: 29219+6893+2969');
  assert.equal(grown.floor.regularBattles, 29219, 'пол вырос');
  // Чужой аккаунт: пол не применяется.
  const other = CareerFloor.applyCareerFloor(
    liveBuildCareer({
      accountId: 123,
      regularBattles: 100,
      wins: 50,
      totalBattles: 100,
      ratedBattles: 0,
      ratedWins: 0,
      ratedDamageDealt: 0,
      tournamentBattles: null,
    }),
    { prev: null, floor: first.floor, serverCareer: null, accountId: 123 },
  );
  assert.equal(other.career.totalBattles, 100, 'чужой пол не подмешан');
  assert.equal(other.career.tournamentBattles, null);
});

test('mergeCareerFloor: максимум по каждому счётчику, входы не мутируются', () => {
  const a = { regularBattles: 100, wins: 60, ratedBattles: 10 };
  const b = { regularBattles: 90, wins: 70, ratedBattles: 20, tournamentBattles: 5 };
  const m = CareerFloor.mergeCareerFloor(a, b);
  assert.deepEqual(m, { regularBattles: 100, wins: 70, ratedBattles: 20, tournamentBattles: 5 });
  assert.deepEqual(a, { regularBattles: 100, wins: 60, ratedBattles: 10 }, 'a не мутирован');
  assert.equal(CareerFloor.mergeCareerFloor(null, b).regularBattles, 90);
  assert.equal(CareerFloor.mergeCareerFloor(a, null).wins, 60);
});

test('ПМУТ230 C2/C6: винрейт 100% и нулевые счётчики нового аккаунта', () => {
  // C2: wins == battles — честные 100%, не null.
  const r = CareerFloor.applyCareerFloor(
    { accountId: 1, regularBattles: 5, wins: 5, losses: 0 },
    { accountId: 1 },
  );
  assert.equal(r.career.winrate, 100);
  // C6: 0 — валидный счётчик, не null (новый аккаунт без боёв).
  const c = CareerFloor.careerCounters({ regularBattles: 0, wins: 0 });
  assert.equal(c.regularBattles, 0);
  assert.equal(c.wins, 0);
});

test('ПМУТ230 C4: rated при равенстве боёв и регрессии счётчиков — группа с пола', () => {
  // ПРЕЗ-230: прежняя семантика C4 («равные бои — живой rated») была
  // неверна (конфликт с AG-C05). Победы внутри сезона не убывают:
  // 90→10 при тех же 100 боях — регрессия живого API (или новый сезон,
  // догнавший пол по боям), а не «живой сезон». Философия модуля —
  // счётчики только растут; иначе карьера показывает 10, пол навсегда
  // держит 90 и воскрешает их при следующем сбросе сезона. Группа
  // берётся целиком с пола (не максимум по полям: wins+losses>battles).
  const live = {
    accountId: 1,
    regularBattles: 1000,
    wins: 500,
    ratedBattles: 100,
    ratedWins: 10,
    ratedLosses: 90,
    ratedDamageDealt: 100000,
  };
  const floor = {
    accountId: 1,
    regularBattles: 1000,
    wins: 500,
    ratedBattles: 100,
    ratedWins: 90,
    ratedLosses: 10,
    ratedDamageDealt: 900000,
  };
  const r = CareerFloor.applyCareerFloor(live, { floor, accountId: 1 });
  assert.equal(r.career.ratedBattles, 100);
  assert.equal(r.career.ratedWins, 90, 'регрессия wins при равных боях — пол');
  assert.equal(r.career.ratedLosses, 10, 'группа целиком, не Frankenstein');
  assert.equal(r.career.ratedDamageDealt, 900000);
  // Равные бои и живые счётчики не ниже пола — живой сезон не трогаем.
  const alive = CareerFloor.applyCareerFloor(
    { ...live, ratedWins: 90, ratedLosses: 10, ratedDamageDealt: 950000 },
    { floor, accountId: 1 },
  );
  assert.equal(alive.career.ratedDamageDealt, 950000, 'живой сезон свежее пола');
});

test('ПФАЗ230: мусорный вход не эхоится NaN/Infinity наружу', () => {
  const r = CareerFloor.applyCareerFloor(null, {
    floor: { battles: 'NaN', wins: {}, losses: -Infinity, frags: 1e308 },
  });
  assert.equal(r.career, null);
  assert.equal(r.floor.losses, null);
  assert.equal(r.floor.frags, null);
  const bad = CareerFloor.applyCareerFloor(
    { accountId: NaN, regularBattles: 1e308, wins: Infinity, totalBattles: NaN },
    { accountId: 'abc' },
  );
  assert.equal(bad.career.accountId, null);
  assert.equal(bad.career.regularBattles, null);
  assert.equal(bad.career.wins, null);
  assert.equal(bad.career.totalBattles, null, 'обычные бои неизвестны — итог неизвестен, не 0/NaN');
});

test('ПРЕЗ-230 AG-C08: applyCareerFloor идемпотентен байт-в-байт', () => {
  const r1 = CareerFloor.applyCareerFloor(
    { accountId: 1, regularBattles: 100, wins: 50, ratedBattles: 10, ratedWins: 5, survived: 40 },
    {
      accountId: 1,
      floor: {
        accountId: 1,
        regularBattles: 200,
        wins: 120,
        survived: 90,
        ratedBattles: 100,
        ratedWins: 60,
        tournamentBattles: 7,
      },
    },
  );
  const r2 = CareerFloor.applyCareerFloor(r1.career, {
    accountId: 1,
    floor: r1.floor,
    prev: r1.career,
  });
  assert.equal(JSON.stringify(r1.career), JSON.stringify(r2.career));
});
