// p7-differential.test.cjs — п.83+117 (2.3.0), BX5: дифференциальная
// сверка НАСТОЯЩЕГО replay-parser.js против API-агрегата. Бои кодируются
// как protobuf battle_results (поля, которые читает decodeBattleResults),
// парсер декодирует, агрегат из реплеев сравнивается с агрегатом,
// посчитанным независимо из тех же спецификаций боёв в форме API.
// Раньше fromReplays копировал поля API — чистая тавтология.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Replay = require('../replay-parser.js');
const Trend = require('../trend.js');
const Fixtures = require('./p7-fixtures.cjs');

// --- минимальный protobuf-энкодер только для фикстуры ---
function varint(n) {
  let v = BigInt(n);
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return out;
}
function fieldVarint(num, value) {
  return [...varint(num * 8), ...varint(value)];
}
function fieldBytes(num, bytes) {
  return [...varint(num * 8 + 2), ...varint(bytes.length), ...bytes];
}
function encodeBattle({ winnerTeam, team, damage, fragsXp, shots, hits, accountId }) {
  const author = [
    ...fieldVarint(8, damage), // damageDealt
    ...fieldVarint(4, shots),
    ...fieldVarint(5, hits),
    ...fieldVarint(101, accountId),
    ...fieldVarint(102, team),
  ];
  void fragsXp;
  return Uint8Array.from([...fieldVarint(3, winnerTeam), ...fieldBytes(8, author)]);
}

test('83/117/BX5: агрегат из replay-parser == независимый API-агрегат тех же боёв', () => {
  const rng = Fixtures.seededRng(83);
  const battles = Array.from({ length: 120 }, () => {
    const team = Fixtures.randInt(rng, 1, 2);
    const win = rng() < 0.58;
    return {
      winnerTeam: win ? team : 3 - team,
      team,
      damage: Fixtures.randInt(rng, 0, 6000),
      shots: Fixtures.randInt(rng, 0, 30),
      hits: 0,
      accountId: 596244581,
    };
  });
  for (const b of battles) b.hits = Math.floor(b.shots * 0.8);

  // Сторона API: агрегат напрямую из спецификаций (форма statistics.all).
  const api = {
    battles: battles.length,
    wins: battles.filter((b) => b.winnerTeam === b.team).length,
    damage_dealt: battles.reduce((s, b) => s + b.damage, 0),
    shots: battles.reduce((s, b) => s + b.shots, 0),
    hits: battles.reduce((s, b) => s + b.hits, 0),
  };
  // Сторона реплеев: только через настоящий парсер.
  const fromReplays = { battles: 0, wins: 0, damage_dealt: 0, shots: 0, hits: 0 };
  for (const b of battles) {
    const decoded = Replay.decodeBattleResults(encodeBattle(b));
    assert.ok(decoded.author, 'author декодирован');
    assert.equal(decoded.author.accountId, b.accountId);
    fromReplays.battles += 1;
    if (decoded.winnerTeam === decoded.author.team) fromReplays.wins += 1;
    fromReplays.damage_dealt += decoded.author.damageDealt;
    fromReplays.shots += decoded.author.nShots;
    fromReplays.hits += decoded.author.nHits;
  }
  assert.deepEqual(fromReplays, api);
  // Дрейф ловится: один «лишний» урон в реплее ломает равенство.
  const drifted = Replay.decodeBattleResults(
    encodeBattle({ ...battles[0], damage: battles[0].damage + 1 }),
  );
  assert.notEqual(drifted.author.damageDealt, battles[0].damage);
});

test('83/117: дельты снапшотов (trend.js) == полная пересборка на крайних аккаунтах', () => {
  for (const kind of Fixtures.EXTREME_KINDS) {
    const acc = Fixtures.extremeAccount(kind, 123);
    const all = acc.statistics.all;
    assert.ok(all.wins <= all.battles, kind + ': wins<=battles');
    // Снапшоты: старт + 10 шагов; сумма дельт обязана дать итог точно.
    const snaps = [];
    for (let i = 0; i <= 10; i++) {
      snaps.push({
        date: '2026-11-' + String(i + 1).padStart(2, '0'),
        regularBattles: Math.floor((all.battles * i) / 10),
        wins: Math.floor((all.wins * i) / 10),
        damageDealt: Math.floor((all.damage_dealt * i) / 10),
      });
    }
    const deltas = Trend.snapshotDeltas(snaps);
    const sum = (k) => deltas.reduce((s, d) => s + d[k], 0);
    assert.equal(sum('battles'), snaps[10].regularBattles - snaps[0].regularBattles, kind);
    assert.equal(sum('wins'), snaps[10].wins - snaps[0].wins, kind);
    assert.equal(sum('damage'), snaps[10].damageDealt - snaps[0].damageDealt, kind);
    for (const d of deltas) assert.ok(d.wins <= d.battles, kind + ': дельта wins<=battles');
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
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const p7 = fs.readdirSync(here).filter((n) => n.startsWith('p7-'));
  assert.ok(p7.length >= 5, 'p7-файлы на месте: ' + p7.join(','));
  for (const name of p7) {
    const twin = path.join(other, name);
    assert.ok(fs.existsSync(twin), name + ' есть в зеркале');
    assert.equal(sha(path.join(here, name)), sha(twin), name + ' идентичен в обоих деревьях');
  }
});
