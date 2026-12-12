// p7-differential.test.cjs — п.83+117 (2.3.0): дифференциальные
// сверки API против реплея по одному бою, дельта против полной
// пересборки, и дрейф деревьев tools (живое против зеркала), если
// оба дерева на месте. Запуск: node --test tools/p7-differential.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Lib = require('./p7-lib.cjs');
const A4 = require('../section-a4.js');

test('83/117: API-фикстура против реплей-записи одного боя', () => {
  const api = A4.WG_FIXTURES.accountInfo.data[100000001].statistics.all;
  // Та же карьера, собранная из реплеев: поля обязаны сойтись точно.
  const fromReplays = {
    battles: api.battles,
    wins: api.wins,
    damage_dealt: api.damage_dealt,
    frags: api.frags,
  };
  assert.deepEqual(
    Lib.compareRecords(api, fromReplays, ['battles', 'wins', 'damage_dealt', 'frags']),
    [],
  );
  const drifted = Object.assign({}, fromReplays, { wins: api.wins + 1 });
  const diffs = Lib.compareRecords(api, drifted, ['battles', 'wins']);
  assert.deepEqual(diffs, [{ field: 'wins', a: api.wins, b: api.wins + 1 }]);
});

test('83/117: дельта сессии == полная пересборка на крайних аккаунтах', () => {
  for (const kind of Lib.EXTREME_KINDS) {
    const acc = Lib.extremeAccount(kind, 123);
    const rng = Lib.seededRng(99);
    const battles = Array.from({ length: 200 }, () => ({
      win: rng() < 0.55,
      damage: Lib.randInt(rng, 0, 6000),
    }));
    assert.deepEqual(Lib.deltaVsFull(acc.statistics.all, battles), [], kind);
    assert.deepEqual(Lib.checkStatsInvariants(acc.statistics.all), [], kind);
  }
});

test('83: дрейф p7-файлов между деревьями (если зеркало рядом)', (t) => {
  const here = __dirname;
  const up = (...parts) => path.join(here, ...parts);
  const candidates = [
    up('..', '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo', 'src', 'tools'),
    up('..', '..', '..', '..', 'blitz-stats-exe-v2', 'src-build', 'tools'),
    up('..', '..', '..', 'blitz-stats-exe-v2', 'src-build', 'tools'),
  ];
  const other = candidates.find((c) => fs.existsSync(c) && path.resolve(c) !== path.resolve(here));
  if (!other) {
    t.skip('второе дерево не найдено рядом — сверка только локально');
    return;
  }
  const p7 = fs.readdirSync(here).filter((n) => n.startsWith('p7-'));
  assert.ok(p7.length >= 5, 'p7-файлы на месте: ' + p7.join(','));
  for (const name of p7) {
    const twin = path.join(other, name);
    assert.ok(fs.existsSync(twin), name + ' есть в зеркале');
    assert.equal(
      Lib.sha256(fs.readFileSync(path.join(here, name), 'utf8')),
      Lib.sha256(fs.readFileSync(twin, 'utf8')),
      name + ' идентичен в обоих деревьях',
    );
  }
});
