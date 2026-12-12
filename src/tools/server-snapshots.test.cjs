// tools/server-snapshots.test.cjs — единый server-snapshots.js
// (2.2.7, пакет 6, п.13).
// Запуск: node --test tools/server-snapshots.test.cjs
// Файл обязан быть байт-идентичен в трёх местах: приложение
// (src-build/server-snapshots.js), веб (blitz-stats-web/
// server-snapshots.js) и канал (tools/server-snapshots.js).
// Проверяет патч карьеры: раздел career серверного файла сохраняется
// normalizeServerFile, и при сбросе рейтингового сезона (живой
// rated=0) total не падает 39 071 → 32 178 — high-water mark
// career-floor.js берёт рейтинг и турниры из серверной карьеры.
'use strict';

const test = require('node:test');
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
  const map = { '2025-12-12': { battles: 1 }, '2026-12-12': { battles: 2 } };
  const pruned = ServerSnapshots.pruneSnapshots(map, null, '2026-12-12');
  assert.deepEqual(Object.keys(pruned).sort(), ['2025-12-12', '2026-12-12']);
  const tooOld = ServerSnapshots.pruneSnapshots(
    { '2025-11-01': { battles: 1 }, '2026-12-12': { battles: 2 } },
    null,
    '2026-12-12',
  );
  assert.deepEqual(Object.keys(tooOld), ['2026-12-12']);
});
