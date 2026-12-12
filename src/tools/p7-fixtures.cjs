// p7-fixtures.cjs — п.94 (2.3.0): генератор крайних аккаунтов.
// 0 боёв / 1 бой / ветеран ~40k / все 724 танка / один танк 40k.
// Запуск: node tools/p7-fixtures.cjs [kind] [--seed N]  (JSON в stdout)
'use strict';
const Lib = require('./p7-lib.cjs');

function main(argv) {
  const kind = argv.find((a) => !a.startsWith('--')) || 'all';
  const seedAt = argv.indexOf('--seed');
  const seed = seedAt >= 0 ? Number(argv[seedAt + 1]) || 42 : 42;
  const kinds = kind === 'all' ? Lib.EXTREME_KINDS : [kind];
  const out = kinds.map((k) => Lib.extremeAccount(k, seed));
  for (const acc of out) {
    const bad = Lib.checkStatsInvariants(acc.statistics.all);
    if (bad.length) throw new Error(acc.kind + ': инварианты нарушены: ' + bad.join(','));
  }
  console.log(JSON.stringify(kind === 'all' ? out : out[0], null, 2));
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { main };
