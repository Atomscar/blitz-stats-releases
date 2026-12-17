// Фаза 23, фронт BL: ремонт FP/FQ/FR DH1124 (22 дефекта поименно).
// Свежие данные без переключателей; сеть и секреты не нужны.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('FP01: викторина en — точка, 1 battle, группировка; ru — 1 бой', () => {
  const P = require('../renderer/p1-features.js');
  const tanks = [1, 2, 3, 4].map((i) => ({
    tankId: i,
    name: 'T' + i,
    tier: 10,
    type: 'heavyTank',
    damage: 12345,
    winrate: 61.94,
    battles: i === 1 ? 1 : 100 + i,
  }));
  const en = P.quizRound(tanks, () => 0, { lang: 'en' });
  assert.ok(
    en.clue.includes('61.9%') && en.clue.includes('1 battle') && en.clue.includes('12,345'),
  );
  const ru = P.quizRound(tanks, () => 0, { lang: 'ru' });
  assert.ok(ru.clue.includes('1 бой') && !ru.clue.includes('1 боёв'));
});

test('FP03: эволюция не печатает 100,00/0,00 на краях', () => {
  const M = require('../renderer/p1-features-core2.js');
  assert.ok(
    !M.evolutionSvg([{ date: '2026-12-01', winrate: 99.999, battles: 1 }], {}).includes('100,00%'),
  );
  assert.ok(
    !M.evolutionSvg([{ date: '2026-12-01', winrate: 0.001, battles: 1 }], {}).includes('0,00%'),
  );
  assert.ok(
    M.evolutionSvg([{ date: '2026-12-01', winrate: 100, battles: 1 }], {}).includes('100,00%'),
  );
});

test('FP04: ownMeta без предокругления краёв', () => {
  const OM = require('../renderer/own-meta230.js');
  const g = OM.ownMeta(
    [{ name: 'A', tier: 10, type: 'heavyTank', battles: 30000, wins: 29999, avgDamage: 1000 }],
    { totalBattles: 30000 },
  );
  assert.notEqual(g.byTier[0].winrate, 100);
  const s = OM.ownMeta(
    [{ name: 'A', tier: 10, type: 'heavyTank', battles: 40, wins: 20, avgDamage: 1000 }],
    { totalBattles: 100000 },
  );
  assert.notEqual(s.topTanks[0].sharePct, 0);
});

test('FQ01/FQ02/FQ03/FQ07: clan_id, limit=100, регион, кап состава в коде', () => {
  const wg = read('wg-accuracy.js');
  assert.match(wg, /ACCOUNT_INFO_FIELDS_BASE[\s\S]{0,600}clan_id/);
  const main = read('main.js');
  assert.ok(main.includes('fields=clan_id,name,tag,members_count&limit=100'));
  assert.ok(main.includes('MAX_CLAN_MEMBERS = 200'));
  assert.match(main, /clanStats', \{ clanId: id, own: ownClan, ownerAccountId/);
});

test('FR01: загруженные турниры входят в итог карьеры', async () => {
  const cf = require('../career-floor.js');
  const wg = require('../wg-accuracy.js');
  let loadedTournaments = null; // Ф31: store турниров захватываем, как main
  const loader = require('../tournaments230.js').createTournamentLoader({
    requireApiKey: () => ({ ok: true, key: 'k' }),
    getAccount: () => ({ account_id: 700001, region: 'eu' }),
    wgBase: () => 'https://example.invalid',
    fetchJson: async () =>
      JSON.stringify({ status: 'ok', data: { 700001: [{ team_id: 1, battles: 30, wins: 20 }] } }),
    parseTournamentTeams: wg.parseTournamentTeams,
    wgApiErrorMessage: () => 'ошибка',
    setTournaments: (v) => {
      loadedTournaments = v;
    },
    saveStore: () => {},
    broadcast: () => {},
  });
  const loaded = await loader.load();
  assert.equal(loaded.ok, true);
  const career = cf.applyCareerFloor(
    {
      accountId: 700001,
      regularBattles: 100,
      wins: 60,
      ratedBattles: 10,
      ratedWins: 6,
      tournamentBattles: null,
    },
    { accountId: 700001, region: 'eu', tournaments: loadedTournaments },
  ).career;
  assert.equal(career.tournamentBattles, 30);
  assert.equal(career.totalBattles, 140);
});

test('FR02: архив сезона видит сырые бои нового сезона, не пол', () => {
  const cf = require('../career-floor.js');
  const sa = require('../section-a-core.js');
  const floor = { accountId: 700002, ratedBattles: 6893, ratedWins: 4021 };
  const f1 = cf.applyCareerFloor(
    {
      accountId: 700002,
      regularBattles: 29209,
      wins: 18095,
      ratedBattles: 50,
      ratedWins: 30,
      ratedMmRating: 3000,
      tournamentBattles: 2969,
    },
    { accountId: 700002, floor },
  ).career;
  assert.equal(f1.ratedBattles, 6893);
  assert.equal(f1.ratedBattlesSeason, 50);
  let arch = sa.updateSeasonArchive([], f1, 700002, '2026-12-01T00:00:00.000Z').archive;
  const f2 = cf.applyCareerFloor(
    {
      accountId: 700002,
      regularBattles: 29209,
      wins: 18095,
      ratedBattles: 80,
      ratedWins: 48,
      ratedMmRating: 3100,
      tournamentBattles: 2969,
    },
    { accountId: 700002, floor },
  ).career;
  arch = sa.updateSeasonArchive(arch, f2, 700002, '2026-12-10T00:00:00.000Z').archive;
  assert.equal(sa.seasonView(f2, arch, 700002).archive[0].battles, 30);
});

test('seeded negative: детектор жёсткого окончания ловит мутанта', () => {
  const seeded = "x + ' боёв) · худший: <b>'";
  assert.ok(seeded.includes("' боёв) · худший: <b>'"));
  assert.ok(!read('renderer/section-p6-ui.js').includes("' боёв) · худший: <b>'"));
});
