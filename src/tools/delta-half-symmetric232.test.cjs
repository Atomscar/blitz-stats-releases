// Детектор класса «асимметричное округление половины у знаковой дельты»
// (контроль качества 23 Dec 2026 03:54 CET): дельта среднего урона
// сессии против карьеры при точной половине округлялась обычным
// Math.round к плюс бесконечности: -0,5 печаталась нулём без знака,
// +0,5 — плюс единицей. Канон модуля — половина от нуля, как уже
// сделано у дельты процента побед рядом.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const W = require('../wg-accuracy-extra.js');
const Obs = require('../obs-card.js');

function exactDelta(total) {
  return W.sessionVsCareer(
    { battles: 2, wins: 1, winrate: 50, avgDamage: total / 2, damage: total },
    { regularBattles: 100, wins: 50, winrate: 50, avgDamage: 1000, damageDealt: 100000 },
  ).avgDamageDelta;
}
function fallbackDelta(avg) {
  return W.sessionVsCareer(
    { battles: 2, wins: 1, winrate: 50, avgDamage: avg },
    { regularBattles: 100, wins: 50, winrate: 50, avgDamage: 1000 },
  ).avgDamageDelta;
}

// Знаковые дельты поименно: файл и асимметричная форма, которой в нём
// быть не должно. Полный проход класса по приложению; сайт — та же
// пара game-features-core и сравнение в web-blitz.js.
const NAMED = [
  ['wg-accuracy-extra.js', /Math\.round\(sDmgTotal \/ battles - cDmgTotal \/ careerBattles\)/],
  ['renderer/index.html', /const dd=Math\.round\(svc\.avgDamageDelta\)/],
  ['renderer/index.html', /const wd=Math\.round\(svc\.winrateDeltaPct\*100\)\/100/],
  [
    'renderer/game-features-core.js',
    /mRound\(dd \/ db - \(prev\.d \|\| 0\) \/ \(prev\.b \|\| 0\)\)/,
  ],
  ['renderer/replay-analytics229-core.js', /Math\.round\(s\.avgDamage - careerDmg\)/],
  ['obs-card.js', /Math\.round\(dmg - expDmg\)/],
  ['obs-card.js', /Math\.round\(xp - expXp\)/],
  ['renderer/section-p6-core.js', /Math\.round\(\(ea - eb\) \* 100\) \/ 100/],
  ['external-p1-230.js', /Math\.round\(cur\.totalMB - first\.totalMB\)/],
];

function scan(read) {
  const bad = [];
  for (const [file, re] of NAMED) if (re.test(read(file))) bad.push(file);
  return bad;
}

test('дельта урона сессии против карьеры: половины симметрично от нуля', () => {
  assert.equal(exactDelta(1999), -1, 'точный путь: -0,5 даёт -1');
  assert.equal(exactDelta(2001), 1, 'точный путь: +0,5 даёт +1');
  assert.equal(exactDelta(1997), -2, 'точный путь: -1,5 даёт -2');
  assert.equal(exactDelta(2003), 2, 'точный путь: +1,5 даёт +2');
  assert.equal(exactDelta(2000), 0, 'точный путь: равенство — честный ноль');
  assert.equal(fallbackDelta(999.5), -1, 'запасной путь: -0,5 даёт -1');
  assert.equal(fallbackDelta(1000.5), 1, 'запасной путь: +0,5 даёт +1');
  assert.equal(fallbackDelta(1000), 0, 'запасной путь: равенство — честный ноль');
});

test('пилюли боя против среднего: половины симметрично от нуля', () => {
  assert.equal(
    Obs.vsAveragePills({ damage: 999, xp: 499 }, { damage: 999.5, xp: 499.5 }).damage,
    -1,
  );
  assert.equal(
    Obs.vsAveragePills({ damage: 1000, xp: 500 }, { damage: 999.5, xp: 499.5 }).damage,
    1,
  );
  assert.equal(Obs.vsAveragePills({ damage: 999, xp: 499 }, { damage: 999.5, xp: 499.5 }).xp, -1);
  assert.equal(Obs.vsAveragePills({ damage: 1000, xp: 500 }, { damage: 999.5, xp: 499.5 }).xp, 1);
});

test('знаковые дельты поименно без асимметричного Math.round', () => {
  const bad = scan((f) => fs.readFileSync(path.join(SRC, f), 'utf8'));
  assert.deepEqual(bad, [], 'асимметричная половина осталась: ' + bad.join(', '));
});

test('seeded-мутация: асимметричная форма в названном файле красная', () => {
  const read = (f) =>
    f === 'obs-card.js'
      ? 'out.damage = Math.round(dmg - expDmg) || 0;'
      : fs.readFileSync(path.join(SRC, f), 'utf8');
  assert.deepEqual(scan(read), ['obs-card.js']);
});
