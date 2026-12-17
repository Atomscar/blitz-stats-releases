// tools/server-snapshots.test.cjs — единая пара server-snapshots
// (2.2.7, пакет 6, п.13; распил порция 6, 2.3.0).
// Запуск: node --test tools/server-snapshots.test.cjs
// ПАРА файлов (clean первым) обязана быть байт-идентична везде:
// приложение (src-build/server-snapshots-clean.js +
// server-snapshots.js), веб (blitz-stats-web/ та же пара, в
// index.html clean.min грузится раньше snapshots.min) и канал
// (src/ и tools/ репозитория канала — та же пара, Actions
// require-ит tools/server-snapshots.js, clean рядом обязателен).
// Проверяет патч карьеры: раздел career серверного файла сохраняется
// normalizeServerFile, и при сбросе рейтингового сезона (живой
// rated=0) total не падает 39 071 → 32 178 — high-water mark
// career-floor.js берёт рейтинг и турниры из серверной карьеры.
'use strict';

const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const ServerSnapshots = requireHere('../server-snapshots.js');
const CareerFloor = requireHere('../career-floor.js');

const ID = 596244581;
// Официальный baseline 8 Dec 2026 (публичная статистика аккаунта).
const SERVER_FILE = {
  format: 1,
  account_id: ID,
  region: 'eu',
  nickname: 'KoJlu6pu_B_qpoKyce_',
  updated_at: '2026-12-11T19:25:43.143Z',
  snapshots: {
    '2026-12-11': {
      battles: 29209,
      wins: 18095,
      damage: 53770000,
      winrate: 61.95,
      avgDamage: 1841,
      accountId: ID,
    },
  },
  career: {
    date: '2026-12-11',
    totalBattles: 39071,
    regularBattles: 29209,
    wins: 18095,
    ratedBattles: 6893,
    ratedWins: 4200,
    ratedDamageDealt: 12000713,
    tournamentBattles: 2969,
  },
};

test('normalizeServerFile сохраняет раздел career (патч карьеры)', () => {
  const norm = ServerSnapshots.normalizeServerFile(SERVER_FILE);
  assert.ok(norm, 'файл распознан');
  assert.ok(norm.career, 'career не потерян');
  assert.equal(norm.career.totalBattles, 39071);
  assert.equal(norm.career.ratedBattles, 6893);
  assert.equal(norm.career.tournamentBattles, 2969);
  assert.equal(typeof ServerSnapshots.cleanCareer, 'function');
});

test('сброс рейтинга: total 39071 не падает до 32178', () => {
  const norm = ServerSnapshots.normalizeServerFile(SERVER_FILE);
  // Живая карьера после сброса сезона: WG API отдаёт rating.battles=0,
  // турниры не публикует — без пола total был бы 29209 (а с турнирами
  // из прошлого файла 32178, как было на сайте).
  const live = {
    accountId: ID,
    regularBattles: 29209,
    wins: 18095,
    losses: 29209 - 18095,
    damageDealt: 53770000,
    damageReceived: 40000000,
    xp: 25000000,
    frags: 30000,
    ratedBattles: 0,
    ratedWins: 0,
    ratedLosses: 0,
    ratedDamageDealt: 0,
    tournamentBattles: null,
    totalBattles: 29209,
  };
  const out = CareerFloor.applyCareerFloor(live, {
    prev: null,
    floor: null,
    serverCareer: norm.career,
    accountId: ID,
  });
  assert.equal(out.career.ratedBattles, 6893, 'рейтинг поднят с пола серверной карьеры');
  assert.equal(out.career.tournamentBattles, 2969);
  assert.equal(out.career.totalBattles, 39071);
  assert.notEqual(out.career.totalBattles, 32178);
});

test('KEEP_DAYS единый — 400 (365 дней + запас, п.188)', () => {
  assert.equal(ServerSnapshots.KEEP_DAYS, 400);
  // Снимок 365-дневной давности переживает prune по умолчанию.
  // KC03-230: серия — только с известным аккаунтом, анонимные записи
  // двух аккаунтов серией не строятся (остаётся свежий снимок).
  const map = {
    '2025-12-12': { battles: 1, accountId: ID },
    '2026-12-12': { battles: 2, accountId: ID },
  };
  const pruned = ServerSnapshots.pruneSnapshots(map, null, '2026-12-12');
  assert.deepEqual(Object.keys(pruned).sort(), ['2025-12-12', '2026-12-12']);
  const anon = ServerSnapshots.pruneSnapshots(
    { '2025-12-12': { battles: 1 }, '2026-12-12': { battles: 2 } },
    null,
    '2026-12-12',
  );
  assert.deepEqual(Object.keys(anon), ['2026-12-12'], 'KC03: анонимная серия не строится');
  const tooOld = ServerSnapshots.pruneSnapshots(
    {
      '2025-11-01': { battles: 1, accountId: ID },
      '2026-12-12': { battles: 2, accountId: ID },
    },
    null,
    '2026-12-12',
  );
  assert.deepEqual(Object.keys(tooOld), ['2026-12-12']);
});

// --- Распил порция 6: идентичность ПАРЫ + дифференциал exe/веб/канал ---
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function findWorkspace() {
  let dir = __dirname;
  for (let i = 0; i < 8; i++) {
    const ok =
      fs.existsSync(path.join(dir, 'blitz-stats-web', 'server-snapshots-clean.js')) &&
      fs.existsSync(
        path.join(dir, 'blitz-stats-exe-v2', 'src-build', 'server-snapshots-clean.js'),
      ) &&
      fs.existsSync(
        path.join(
          dir,
          'blitz-stats-release-2.2.4',
          'releases-repo',
          'tools',
          'server-snapshots-clean.js',
        ),
      );
    if (ok) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function pairDirs(ws) {
  return {
    exe: path.join(ws, 'blitz-stats-exe-v2', 'src-build'),
    web: path.join(ws, 'blitz-stats-web'),
    channelSrc: path.join(ws, 'blitz-stats-release-2.2.4', 'releases-repo', 'src'),
    channelTools: path.join(ws, 'blitz-stats-release-2.2.4', 'releases-repo', 'tools'),
  };
}

test('пара clean+snapshots байт-идентична в exe/вебе/канале (src+tools)', (t) => {
  const ws = findWorkspace();
  if (!ws)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const dirs = pairDirs(ws);
  for (const name of ['server-snapshots-clean.js', 'server-snapshots.js']) {
    const hashes = Object.entries(dirs).map(([where, dir]) => [
      where,
      crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(dir, name)))
        .digest('hex'),
    ]);
    const unique = new Set(hashes.map(([, h]) => h));
    assert.equal(unique.size, 1, name + ' расходится: ' + JSON.stringify(hashes));
  }
});

test('дифференциал exe/веб/канал по известным значениям 61.95/1841/39071', (t) => {
  const ws = findWorkspace();
  if (!ws)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const dirs = pairDirs(ws);
  const outs = {};
  for (const [where, dir] of Object.entries(dirs)) {
    // require пары: snapshots тянет clean из того же каталога.
    const mod = requireHere(path.join(dir, 'server-snapshots.js'));
    const norm = mod.normalizeServerFile(JSON.parse(JSON.stringify(SERVER_FILE)));
    assert.ok(norm?.career, where + ': career потерян');
    assert.equal(norm.snapshots['2026-12-11'].winrate, 61.95, where + ' winrate');
    assert.equal(norm.snapshots['2026-12-11'].avgDamage, 1841, where + ' avgDamage');
    assert.equal(norm.career.totalBattles, 39071, where + ' totalBattles');
    assert.equal(norm.career.winrate, 61.95, where + ' career winrate');
    outs[where] = JSON.stringify(norm);
  }
  assert.equal(new Set(Object.values(outs)).size, 1, 'выходы exe/веб/канал расходятся');
});

test('группа A 2.3.0: ID02 наследование при +1 бое, DU12 updated_at не теряется', () => {
  const today = new Date().toISOString().slice(0, 10);
  const m = ServerSnapshots.mergeSnapshots(
    { [today]: { battles: 101, accountId: 111 } },
    { [today]: { battles: 100, wins: 60, damage: 100000, survived: 50, accountId: 111 } },
  )[today];
  assert.equal(m.battles, 101);
  assert.equal(m.wins, 60);
  assert.equal(m.damage, 100000);
  const stale = ServerSnapshots.mergeSnapshots(
    { [today]: { battles: 1000, accountId: 111 } },
    { [today]: { battles: 100, wins: 50, damage: 100000, accountId: 111 } },
  )[today];
  assert.ok(!stale || stale.wins == null || stale.battles === 100);
  const norm = ServerSnapshots.normalizeServerFile({
    format: 1,
    account_id: 123,
    updated_at: 1765537200,
    snapshots: { [today]: { battles: 100, wins: 60, damage: 180000, accountId: 123 } },
  });
  assert.equal(norm.updatedAt, '2025-12-12T11:00:00.000Z');
  const spaced = ServerSnapshots.normalizeServerFile({
    format: 1,
    account_id: 123,
    updated_at: '2025-12-12 03:00:00',
    snapshots: { [today]: { battles: 100, wins: 60, damage: 180000, accountId: 123 } },
  });
  assert.equal(spaced.updatedAt, '2025-12-12T03:00:00.000Z');
  // JF08b-230: updated_at старше окна истории (2020 при снимке сегодня)
  // противоречит файлу — null, а не ложная свежесть; DU12 выше цел.
  const ancient = ServerSnapshots.normalizeServerFile({
    format: 1,
    account_id: 123,
    updated_at: '2020-01-01T00:00:00Z',
    snapshots: { [today]: { battles: 100, wins: 60, damage: 180000, accountId: 123 } },
  });
  assert.equal(ancient.updatedAt, null);
});
