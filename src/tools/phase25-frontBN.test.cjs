// Фаза 25, фронт BN (DH1924 NR/NS/NT): unit на известных значениях.
// Свежие входы, отличные от proof-фикстур; store — свежий, дефолты без
// переключателей (урок 2.2.6: тесты не маскируют дефолтный баг).
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const Lab = require(path.join(SRC, 'renderer', 'tank-lab229.js'));
const OwnMeta = require(path.join(SRC, 'renderer', 'own-meta230.js'));
const Img = require(path.join(SRC, 'renderer', 'tank-image230.js'));
const Filter = test.requireNeighbour(path.join(WEB, 'tank-filter229.js'));
const Marks = test.requireNeighbour(path.join(WEB, 'marks-tracker230.js'));
const Gf = test.requireNeighbour(path.join(WEB, 'game-features.js'));
const MC = require(path.join(SRC, 'main-core230.js'));
const A4 = require(path.join(SRC, 'section-a4-core3.js'));
const BK = test.requireNeighbour(path.join(WEB, 'blitz-store-backup.js'));
const P1 = test.requireNeighbour(path.join(WEB, 'p1-features.js'));
const P7 = require(path.join(SRC, 'tools', 'p7-lib.cjs'));

test('NR01 сам танк в пирах при ключе с пробелами, ранг в границах', () => {
  const specs = {
    tanks: {
      ' 77': [500, 40, 240, 200, 150, 8, 1500, 0, 0, 0, 8, 0],
      77: [3000, 40, 240, 200, 150, 8, 1500, 0, 0, 0, 8, 0],
      78: [1000, 40, 240, 200, 150, 8, 1500, 0, 0, 0, 8, 0],
    },
  };
  const hp = Lab.specRanks(specs, ' 77').rows.find((r) => r.key === 'hp');
  assert.strictEqual(hp.total, 2);
  assert.ok(hp.rank >= 1 && hp.rank <= hp.total);
  assert.ok(hp.percentile >= 0 && hp.percentile <= 100);
});

test('NR02/NR07 битые id не факты, формы одного id совпадают', () => {
  const r = Lab.compareMany({ tanks: {} }, [0, -3, 1.5, '007', 42], {});
  assert.deepStrictEqual(
    r.tanks.map((t) => t.id),
    [7, 42], // Ф31: 007 канон 7
  );
  assert.strictEqual(r.dropped, 3);
  assert.strictEqual(Filter.keepSelected([{ tankId: 9 }], { tiers: [8] }, 0).length, 0);
  assert.strictEqual(Filter.keepSelected([{ tankId: '0009' }], { tiers: [8] }, 9n).length, 1);
});

test('NR03 тип __proto__ и constructor — строковые группы', () => {
  for (const type of ['__proto__', 'constructor', 'toString']) {
    const m = OwnMeta.ownMeta(
      [{ tankId: 2, name: 'B', tier: 9, type, battles: 50, wins: 25, avgDamage: 900 }],
      { totalBattles: 50 },
    );
    assert.strictEqual(typeof m.byType[0].key, 'string');
    assert.strictEqual(m.byType[0].n, 50);
  }
});

test('NR04/NR05/NR08 рекорды, ключ с нулями, знак объектом', () => {
  const rows = Gf.computeTankRecords(
    [
      { battles: 1, tank: 'Z', damage: null, frags: 0, xp: 1 },
      { battles: 1, tank: 'Y', damage: 0, frags: 0, xp: 1 },
    ],
    {},
  ).rows;
  assert.deepStrictEqual(
    rows.map((r) => r.tank),
    ['Y', 'Z'],
  );
  const top = [{ tankId: 6, name: 'C', battles: 10, wins: 5, avgDamage: 500, mastery: 0 }];
  assert.strictEqual(Marks.computeMarksTracker(top, { ' 006 ': { m: '4' } }, []).counts.master, 1);
  assert.strictEqual(Filter.masteryInfo({ m: '3' }).short, 'I');
  assert.strictEqual(Filter.masteryInfo({ m: 9 }), null);
  assert.strictEqual(Filter.matches({ mastery: { m: 0 } }, { mastery: [0] }), true);
});

test('NR06 без id чужой big-файл не картинка и не-XI танка', () => {
  const r = Img.resolveTankImage({ name: 'IS-3', image: 'assets/tanks/big/123.webp' }, {});
  assert.ok(!/big\/123\.webp$/.test(r.src));
});

test('NS01 свежий store: дефолты целы, миграция ничего не сбрасывает', () => {
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.deepStrictEqual(fresh.sessionBattles || [], []);
  const live = MC.migrateStore({
    schemaVersion: 1,
    settings: {},
    sessionBattles: Array.from({ length: 120 }, (_, i) => ({ damage: i, win: 'yes' })),
    goals: [
      { id: 'g', metric: 'battles', target: 5 },
      { id: 'g', metric: 'battles', target: 9 },
    ],
    dailyGoals: { targetBattles: 3, targetWinrate: 55 },
  });
  assert.strictEqual(live.sessionBattles.length, 100);
  assert.strictEqual(live.sessionBattles[99].damage, 119);
  assert.strictEqual(live.goals.length, 1);
  assert.strictEqual(live.dailyGoals.targetBattles, 3);
});

test('NS02/NS08 привязка по нику и круг периода с guard-флагами', () => {
  const doc = {
    kind: 'blitz-stats-settings-backup',
    version: 1,
    account: { account_id: null, nickname: 'Same' },
    settings: { refreshIntervalMigratedTo1s227: true, closeBehaviorMigratedToExit227: true },
    period: 'year',
    periodMigrated221: true,
    session: {
      startedAt: new Date().toISOString(),
      baseBattles: 0,
      battles: 1,
      wins: 1,
      damage: 10,
    },
    sessionBattles: [],
  };
  const applied = A4.applySettingsBackup(
    { account: { account_id: null, nickname: 'same' }, settings: {}, period: 'all', session: null },
    A4.parseSettingsBackup(JSON.stringify(doc)),
  );
  assert.ok(applied.store.session);
  assert.strictEqual(applied.store.period, 'year');
  assert.strictEqual(applied.store.periodMigrated221, true);
  assert.strictEqual(applied.store.settings.refreshIntervalMigratedTo1s227, true);
});

test('NS03/NS04 слияние: свой ник сливается, период session цел', () => {
  const merged = BK.loadWithBackup(
    JSON.stringify({ settings: { nickname: 'N', theme: 'metal' }, period: 'session' }),
    JSON.stringify({
      settings: { nickname: 'N', theme: 'emblem' },
      period: 'all',
      account: { account_id: 7, nickname: 'N' },
    }),
  );
  assert.strictEqual(merged.store.account.account_id, 7);
  assert.strictEqual(merged.store.period, 'session');
});

test('NS05 настоящая лицензия и wgAuth — store, мусор — нет', () => {
  assert.strictEqual(MC.isStoreLike({ license: { keyId: 'abc' } }), true);
  assert.strictEqual(MC.isStoreLike({ wgAuth: { nickname: 'N' } }), true);
  assert.strictEqual(MC.isStoreLike({ license: { foo: 'bar' } }), false);
  assert.strictEqual(MC.isStoreLike({ wgAuth: { foo: 1 } }), false);
});

test('NS06/NS07 tracking в пакете, массив сверх капа — хвост с предупреждением', () => {
  const bundle = P1.buildExportBundle({
    account: { account_id: 1, nickname: 'N' },
    tracking: { accountId: 1, baseTotal: { battles: 1 }, baseTanks: { 5: { battles: 1 } } },
    playlist: { picks: [{ tankId: 5 }] },
  });
  assert.ok(bundle.tracking && bundle.playlist.picks.length === 1);
  const target = { settings: {}, goals: [] };
  MC.assignStoreSafe(target, {
    goals: Array.from({ length: 4000 }, (_, i) => ({ id: 'g' + i, title: 'x'.repeat(80) })),
  });
  assert.ok(target.goals.length > 0 && target.goals.length < 4000);
  assert.strictEqual(target.goals[target.goals.length - 1].id, 'g2482'); // Ф31: кап байтов, голова сохранена
  assert.ok((target.storeLoadWarnings || []).some((w) => w.includes('field-trimmed:goals')));
});

test('NT06 placeholder ключа не находка, настоящий рядом — находка', () => {
  assert.deepStrictEqual(P7.scanText('a.js', 'placeholder="BS-XXXX-XXXX-XXXX-XXXX-XXXX"'), []);
  const hits = P7.scanText('a.js', 'x BS-XXXX-XXXX-XXXX-XXXX y BS-ABCD-1234-EFGH-5678');
  assert.ok(hits.some((h) => h.kind === 'license-key-literal'));
});
