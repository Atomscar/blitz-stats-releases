// phase24-frontG.test.cjs — ремонт DH1424 IJ/IK/IL (фаза 24, фронт G), exe.
// IJ: края процентов, подпись интервала, словарь исхода, перцентиль,
// броня, посев, slug, канонический id. IK11: '2e1' — не счётчик знаков.
// IK12–IK15: exe renderer догнал web. Seeded negative в конце.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const fresh = require('../freshness230.js');
const career = require('../career-floor-core.js');
const tc = require('../tank-compare-format.js');
const gf = require('../renderer/game-features-core.js');
const an = require('../analytics-core229.js');
const pa = require('../product-aggregates230.js');
const ce = require('../celebrate-core.js');
const countup = require('../widget-countup.js');
const core5 = require('../renderer/p1-features-core5.js');
const core6 = require('../renderer/p1-features-core6.js');

test('IJ01 подпись интервала свежести как в шапке (AZ07)', () => {
  assert.equal(fresh.intervalLabelRu(59999), 'каждую минуту');
  assert.equal(fresh.intervalLabelRu(90000), 'каждые 1,5 мин');
  assert.equal(fresh.intervalLabelRu(1500), 'каждые 1,5 с');
  assert.equal(fresh.intervalLabelRu(5000), 'каждые 5 с');
  assert.equal(fresh.intervalLabelRu(60000), 'каждую минуту');
  assert.equal(fresh.intervalLabelRu(0), 'вручную');
});

test('IJ02/IJ03/IJ04 края процентов не ровно 100/0 при неполном числителе', () => {
  assert.equal(career.pctOf(19999, 20000), 99.99);
  assert.equal(career.pctOf(1, 40000), 0.01);
  assert.equal(career.pctOf(20000, 20000), 100);
  assert.equal(career.pctOf(0, 20000), 0);
  assert.equal(tc.pctTenths(1999, 2000), 99.9);
  assert.equal(tc.pctTenths(1, 4000), 0.1);
  assert.equal(gf.pct2(19999, 20000), 99.99);
  assert.equal(gf.pct2(1, 40000), 0.01);
  assert.equal(gf.pct2(1, 3), 33.33);
});

test('IJ05 словарь исхода аналитики знает русские формы канона', () => {
  assert.equal(an.outcomeOf('победа'), 1);
  assert.equal(an.outcomeOf('Поражение'), 0);
  assert.equal(an.outcomeOf('ничья'), 0.5);
  assert.equal(an.outcomeOf('win'), 1);
  assert.equal(an.outcomeOf('мусор'), null);
});

test('IJ06/IJ07/IJ08/IJ09 ядро product-aggregates', () => {
  assert.equal(pa.specPercentile(3, [1, 2, 3]), 100);
  assert.equal(pa.specPercentile(2, [2, 2, 2]), 50);
  assert.equal(pa.specPercentile(1, [1, 2, 3]), 0);
  assert.equal(pa.effectiveArmor(100, 60), 200);
  assert.equal(pa.effectiveArmor(100, 89.999), null);
  assert.equal(pa.effectiveArmor(1000000000, 60), null);
  const dup = pa.tournamentSeeding([
    { name: 'A', rating: 10 },
    { name: 'A', rating: 9 },
  ]);
  assert.equal(dup.pairs.length, 0);
  assert.equal(dup.bye.name, 'A');
  assert.equal(pa.playerSlug('a_b'), 'a_b');
  assert.equal(pa.playerSlug('a-b'), 'a-b');
  assert.equal(pa.playerSlug('ab'), 'ab');
});

test('IJ10 канонический id огромного целого одной формой', () => {
  assert.equal(ce.canonicalIdKey(1e21), ce.canonicalIdKey('1000000000000000000000'));
  assert.equal(ce.canonicalIdKey('1e21'), ce.canonicalIdKey(1e21));
  assert.equal(ce.canonicalIdKey(1), ce.canonicalIdKey('01'));
  assert.equal(ce.canonicalIdKey(1.5), 'n:1.5');
});

test('IK11 decimals экспонентой — не счётчик знаков, без float-хвоста', () => {
  assert.equal(countup.formatCountValue(61.95, '2e1'), '62');
  assert.equal(countup.formatCountValue(61.95, '2'), '61,95');
  assert.equal(countup.shouldCountUp({ enabled: null, fromText: '1', toText: '2' }), true);
  assert.equal(countup.shouldCountUp({ enabled: 1n, fromText: '1', toText: '2' }), true);
});

test('IK12–IK15 exe renderer догнал web: импорт и медали', () => {
  const base = () => ({
    format: 'blitz-stats-export',
    formatVersion: 1,
    exportedAt: '2026-12-14T10:00:00Z',
    account: { account_id: 596244581, nickname: 'KoJlu6pu' },
    career: { battles: 100, wins: 62 },
  });
  const broken = base();
  broken.sessionBattles = [{ damage: 'x', win: 'yes', at: 'garbage' }];
  assert.equal(
    core6.validateImportBundle(
      broken,
      (d) => d,
      (s) => s,
    ).ok,
    false,
  );
  const goal = base();
  goal.goals = [{ id: 'g1', title: 'Цель', metric: 'avgDamage', target: 20000 }];
  assert.equal(
    core6.validateImportBundle(
      goal,
      (d) => d,
      (s) => s,
    ).ok,
    true,
  );
  const settings = {
    kind: 'blitz-stats-settings-backup',
    exportedAt: '2026-12-14T10:00:00Z',
    settings: { theme: 'dark' },
  };
  assert.equal(
    core6.validateImportBundle(
      settings,
      (d) => d,
      (s) => s,
    ).ok,
    true,
  );
  const medals = core5.medalsCollection(
    [
      { id: 2, name: 'Бета', count: 1, order: 2, image: 'b.png' },
      { id: 1, name: 'Альфа', count: 1, order: 1, image: 'a.png' },
    ],
    {},
  );
  assert.equal(medals.rows[0].name, 'Альфа');
  assert.equal(medals.rows[0].image, null); // Ф31: относительная картинка не доверяется
  assert.equal(medals.rows[0].order, 1);
});

test('seeded negative: заведомо ложные ожидания не проходят', () => {
  assert.notEqual(career.pctOf(19999, 20000), 100);
  assert.notEqual(pa.specPercentile(3, [1, 2, 3]), 66.67);
  assert.notEqual(ce.canonicalIdKey(1e21), 'n:1e+21');
  assert.notEqual(countup.formatCountValue(61.95, '2e1'), '61,95000000000000284217');
});
