// p7-fixtures.cjs — п.94 (2.3.0): генератор крайних аккаунтов и
// детерминированный RNG. ТОЛЬКО генераторы тестовых данных (BX3):
// реализации под тест живут в коде приложения/CLI, не здесь.
// Запуск: node tools/p7-fixtures.cjs [kind] [--seed N]  (JSON в stdout)
'use strict';

function seededRng(seed) {
  let a = seed >>> 0 || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function extremeAccount(kind, seed) {
  const rng = seededRng(seed || 42);
  const mkTank = (i, battles) => {
    const wins = battles ? Math.floor(battles * (0.35 + rng() * 0.4)) : 0;
    return {
      tank_id: 1000 + i * 17,
      mark_of_mastery: battles > 300 ? 4 : battles > 50 ? randInt(rng, 0, 3) : 0,
      all: {
        battles,
        wins,
        losses: Math.max(0, battles - wins - Math.floor(battles * 0.01)),
        damage_dealt: battles * randInt(rng, 400, 3200),
        frags: Math.floor(battles * (0.3 + rng())),
        survived_battles: Math.floor(battles * rng() * 0.7),
        shots: battles * randInt(rng, 5, 15),
        hits: 0,
      },
    };
  };
  const finish = (tanks) => {
    for (const t of tanks) t.all.hits = Math.floor(t.all.shots * 0.8);
    const all = { battles: 0, wins: 0, losses: 0, damage_dealt: 0, frags: 0 };
    for (const t of tanks) {
      for (const k of Object.keys(all)) all[k] += t.all[k] || 0;
    }
    return { kind, statistics: { all }, tanks };
  };
  if (kind === 'zero') return finish([]);
  if (kind === 'one-battle') return finish([mkTank(0, 1)]);
  if (kind === 'veteran-40k') {
    return finish(Array.from({ length: 120 }, (_, i) => mkTank(i, randInt(rng, 50, 700))));
  }
  if (kind === 'all-tanks-724') {
    return finish(Array.from({ length: 724 }, (_, i) => mkTank(i, randInt(rng, 0, 60))));
  }
  if (kind === 'one-tank-40k') return finish([mkTank(0, 40000)]);
  throw new Error('extremeAccount: неизвестный вид ' + kind);
}
const EXTREME_KINDS = ['zero', 'one-battle', 'veteran-40k', 'all-tanks-724', 'one-tank-40k'];

function main(argv) {
  const kind = argv.find((a) => !a.startsWith('--')) || 'all';
  const seedAt = argv.indexOf('--seed');
  const seed = seedAt >= 0 ? Number(argv[seedAt + 1]) || 42 : 42;
  const kinds = kind === 'all' ? EXTREME_KINDS : [kind];
  const out = kinds.map((k) => extremeAccount(k, seed));
  for (const acc of out) {
    const all = acc.statistics.all;
    if (all.wins > all.battles) throw new Error(acc.kind + ': wins>battles в фикстуре');
  }
  console.log(JSON.stringify(kind === 'all' ? out : out[0], null, 2));
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { main, seededRng, randInt, extremeAccount, EXTREME_KINDS };
