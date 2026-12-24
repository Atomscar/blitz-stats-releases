'use strict';
// Фаза 25 фронт CR: DH2246 QC/QD/QE классы, известные значения.
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

test('QC01/QC07 exe: trackingTotals null, dailyProgress кап', () => {
  const core2 = require(path.join(ROOT, 'main-core2-230.js'));
  assert.deepEqual(core2.trackingTotals({ regularBattles: 100, wins: null, damageDealt: null }), {
    battles: 100,
    wins: null,
    losses: null, // Ф31
    damage: null,
  });
  assert.deepEqual(core2.trackingTotals({ regularBattles: 100, wins: 60, damageDealt: 200000 }), {
    battles: 100,
    wins: 60,
    losses: null, // Ф31: поражения не выводятся
    damage: 200000,
  });
  const main = read(path.join(ROOT, 'main.js'));
  assert.match(main, /dayDamage <= Math\.max\(20000 \* battles, 50000\)/); // Ф31
  assert.match(
    main,
    /store\.tracking\.region \|\| ''\)\.trim\(\)\.toLowerCase\(\)\.replace\(\/\^com\$\/, 'na'\) !== String\(store\.account\.region/,
  ); // П23TR234 канон com=na
});

test('QC02-QC06 web: база null, регион, contradiction, before-поля', () => {
  if (!fs.existsSync(WEB)) return;
  const web = read(path.join(WEB, 'web-blitz.js'));
  assert.match(web, /baseWins: c\.wins != null \? c\.wins : null/);
  assert.match(web, /region: acc\.region \|\| null/);
  assert.match(web, /store\.sessionTanksBase\.region/);
  assert.match(web, /function sessionMetricBaseWeb/);
  for (const f of ['beforeSurvival', 'beforeAccuracy', 'beforeFrags', 'beforeAvgXp'])
    assert.ok(web.includes(f), f);
  assert.match(web, /rawDamage > Math\.max\(totalBattles \* 20000, 50000\)/); // Ф31: единый кап
});

test('QD01-QD04/QD07 exe: filler, звёздочки, обрывок, think, scrub', () => {
  const AQ = require(path.join(ROOT, 'advice-quality.js'));
  const WA = require(path.join(ROOT, 'widget-advice.js'));
  const facts = WA.adviceFacts({
    lang: 'ru',
    event: { kind: 'battle' },
    lastBattle: { win: true, damage: 2500, tank: 'E 75' },
    session: { battles: 10, wins: 6, winrate: 60, avgDamage: 2000, survival: 40, accuracy: 80 },
    career: { battles: 1000, winrate: 55, avgDamage: 1800 },
    results: [1, 0, 1],
    tank: { name: 'E 75', tier: 9, avgDamage: 1900, battles: 100 },
  });
  assert.equal(
    AQ.validateAdvice('Держи урон 2000 в следующем бою и не рискуй в начале боя.', facts).ok,
    true,
  );
  assert.equal(
    AQ.validateAdvice('Вывод: урон 2000 держи, риска в начале боя нет.', facts).ok,
    true,
  );
  assert.equal(AQ.validateAdvice('Сделать вывод пока нельзя, урон 2000 держи.', facts).ok, false);
  assert.equal(AQ.validateAdvice('Держи урон 2000 ★ в следующем бою.', facts).ok, false);
  assert.equal(AQ.validateAdvice('Держи урон 2000 в следующем бою, потому что', facts).ok, false);
  const { cleanAiText } = require(path.join(ROOT, 'main-core4-230.js'));
  assert.equal(cleanAiText('★ Совет ☆ урон 2000 ✦ держи').includes('★'), false);
  assert.equal(cleanAiText('<think>рассуждение без конца').includes('рассуждение'), false);
  const p6 = require(path.join(ROOT, 'section-p6-main-core230.js')).sanitizeMedals.helpers;
  for (const s of ['geminiKey=FAKE1', '"aiKey":"FAKE1"', 'licenseKey=FAKE1', 'api_key=FAKE1'])
    assert.equal(p6.scrubSecrets(s).includes('FAKE1'), false, s);
});

test('QE01/QE03/QE04/QE05/QE06/QE11 exe гейты', () => {
  const cfg = JSON.parse(read(path.join(__dirname, 'stryker.config.json')));
  for (const m of cfg.commandRunner.command.matchAll(/(\S+\.test\.cjs)/g))
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
  for (const f of [
    'wiring338-phase5-230.test.cjs',
    'wiring338-phase6-230.test.cjs',
    'control-pass2-230.test.cjs',
    'store-backup-exe.test.cjs',
  ])
    assert.ok(fs.existsSync(path.join(__dirname, f)), f);
  const cov = require(path.join(__dirname, 'coverage-ratchet.cjs'));
  const baseline = JSON.parse(read(path.join(__dirname, 'coverage-baseline.json')));
  assert.ok(
    cov.checkCoverage(cov.parseLcov('SF:only.js\nLF:10\nLH:10\nend_of_record\n'), baseline).length >
      0,
  );
  assert.equal(cov.parseLcov('SF:a.js\nLF:10\nLH:25\nend_of_record\n').percent, 100);
  const gates = require(path.join(__dirname, 'gates.cjs'));
  assert.equal(
    gates.parseUnitTap('# tests 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n').ok,
    false,
  );
  assert.equal(
    gates.parseUnitTap(
      'ok 1 - x # SKIP нет fast-check, но причина другая\n# tests 1\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n',
      Date.parse('2026-12-14T00:00:00Z'),
    ).ok,
    false,
  );
  assert.equal(
    gates.gatesVerdict([{ name: 'prepackage', status: 'OK', note: 'внутренний SKIP=1 (x)' }]).ok,
    false,
  );
});

test('свежий store дефолты не предвключены (widgetShowTank)', () => {
  const main = read(path.join(ROOT, 'main.js'));
  assert.match(main, /s\.widgetShowTank = wsBool\(s\.widgetShowTank, true\)/);
});
