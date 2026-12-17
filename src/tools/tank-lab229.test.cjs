// ПКОН3/ПКОН4 + ПФТ2: конфигуратор, броня, ранги, сравнение-8,
// контейнеры, gun-marks random solo dedup. Свежие данные, без сети.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Lab = require('../renderer/tank-lab229.js');
const TF = require('../renderer/tank-filter229.js');
const Compare = require('../tank-compare.js');
const SRC = path.join(__dirname, '..');
// [hp,speed,view,alpha,pen,reload,dpm,priceType,price,gunType,tier,tankType]
const IS7 = [2550, 50, 260, 490, 260, 13, 2262, 0, 6100000, 0, 10, 0];
const SPECS = {
  tanks: {
    1: IS7,
    2: [2400, 55, 270, 400, 250, 10, 2400, 0, 1, 0, 10, 0],
    3: [2000, 60, 280, 320, 220, 8, 2400, 0, 1, 0, 9, 0],
  },
};

test('конфигуратор: дельты ТТХ и пересчёт ДПМ', () => {
  const b = Lab.applyBuild(IS7, Lab.modsFromPresets(['calibrated', 'rammer']));
  const pen = b.rows.find((r) => r.key === 'penetration');
  assert.equal(pen.base, 260);
  assert.equal(pen.value, 273);
  assert.equal(pen.delta, 13);
  const rel = b.rows.find((r) => r.key === 'reload');
  assert.equal(rel.value, 12.09);
  const dpm = b.rows.find((r) => r.key === 'dpm');
  assert.equal(dpm.value, Math.round((490 * 60) / 12.09));
  assert.match(b.note, /оценка/);
});
test('конфигуратор без модов = база, барабан ДПМ масштабируется процентами', () => {
  const b = Lab.applyBuild(IS7, {});
  assert.ok(b.rows.every((r) => !r.delta));
  const drum = Lab.applyBuild([2000, 50, 260, 400, 250, 20, 2000, 0, 1, 1, 10, 0], { reload: -10 });
  // П28OB28DH-OB01: перезарядка −10% у барабана — ДПМ 2000/0,9=2222,
  // а не прежний с дельтой 0.
  assert.equal(drum.rows.find((r) => r.key === 'dpm').value, 2222);
});
test('броня: приведённая и шанс пробития честная модель', () => {
  assert.equal(Lab.effectiveArmor(100, 60), 200);
  assert.equal(Lab.effectiveArmor(100, 0), 100);
  assert.equal(Lab.penChance(300, 200, 30).chancePct, 100);
  assert.equal(Lab.penChance(100, 200, 30).chancePct, 0);
  assert.equal(Lab.penChance(200, 200, 30).chancePct, 50);
  assert.equal(Lab.penChance(400, 100, 75).ricochet, true);
  assert.equal(Lab.penChance(0, 100, 0), null);
});
test('ранги ТТХ среди уровня', () => {
  const r = Lab.specRanks(SPECS, 1);
  assert.equal(r.peers, 2);
  assert.equal(r.rows.find((x) => x.key === 'hp').rank, 1);
  assert.equal(r.rows.find((x) => x.key === 'reload').rank, 2);
  assert.equal(Lab.specRanks(SPECS, 999), null);
});
test('сравнение до 8: кап, лучшие, нет данных не ноль', () => {
  const cmp = Lab.compareMany(SPECS, [1, 2, 3, 4, 5, 6, 7, 8, 9], { 1: 'ИС-7' });
  assert.equal(cmp.tanks.length, 8);
  assert.equal(cmp.tanks[0].name, 'ИС-7');
  const hp = cmp.rows.find((r) => r.key === 'hp');
  // DH2144-U: среди неизвестных танков «лучший» не объявляется.
  assert.deepEqual(hp.best, []);
  assert.equal(hp.values[3], null);
  const cmpKnown = Lab.compareMany(SPECS, [1, 2], {});
  assert.deepEqual(cmpKnown.rows.find((r) => r.key === 'hp').best, [0]);
  const cmp2 = Compare.compareMany([1, 2], { specs: SPECS, names: { 1: 'ИС-7', 2: 'Объект' } });
  assert.equal(cmp2.tanks.length, 2);
  assert.ok(cmp2.rows.find((r) => r.key === 'hp').best.includes(0));
});
test('контейнеры: математика и честность', () => {
  const r = Lab.containerCalc({ price: 100, count: 10, chancePct: 5, guaranteedEvery: 10 });
  // Hard pity: гарантия достигнута -> шанс 100%, ожидание >= гарантированных.
  assert.equal(r.expected, 1.099);
  assert.equal(r.probAtLeastOnePct, 100);
  assert.equal(r.guaranteed, 1);
  assert.equal(r.totalCost, 1000);
  assert.equal(r.costPerExpected, 910.14);
  assert.equal(Lab.containerCalc({ price: 100, count: 10, chancePct: 10 }).probAtLeastOnePct, 65.1);
  assert.ok(
    Lab.containerCalc({ price: 100, count: 100, chancePct: 1, guaranteedEvery: 50 }).expected >= 2,
  );
  assert.ok(
    Lab.containerCalc({ price: 100, count: 50, chancePct: 0, guaranteedEvery: 50 })
      .costPerExpected != null,
  );
  assert.equal(Lab.containerCalc({ price: '', count: 10, chancePct: 10 }).totalCost, null);
  assert.equal(Lab.subscriptionCalc({ price: '', days: 30 }), null);
  assert.match(r.note, /не подтверждает/);
  assert.equal(Lab.containerCalc({ count: 0, chancePct: 5 }), null);
  assert.equal(Lab.containerCalc({ count: 5, chancePct: 101 }), null);
  assert.equal(Lab.subscriptionCalc({ price: 300, days: 30, battlesPerDay: 10 }).perBattle, 1);
});
test('ПФТ2 gun-marks: random solo, baseXp, dedup, кап, eligibility', () => {
  const feed = [];
  for (let i = 0; i < 50; i++)
    feed.push({
      tankId: 1,
      tankName: 'ИС-7',
      tier: 10,
      baseXp: 800, // xp-алиас с другим значением — конфликт-карантин ZKP01, здесь только baseXp
      ts: 1700000000000 + i * 1000, // эпоха Blitz (П28KB28-KM04)
      roomTypeId: 1,
      platoon: null,
      arenaId: 'a' + i,
    });
  feed.push({
    tankId: 1,
    tier: 10,
    baseXp: 2000,
    ts: 1700000100000,
    roomTypeId: 7,
    platoon: null,
    arenaId: 'rated',
  });
  feed.push({
    tankId: 1,
    tier: 10,
    baseXp: 2000,
    ts: 1700000099000,
    roomTypeId: 1,
    platoon: 42,
    arenaId: 'platoon',
  });
  feed.push({
    tankId: 1,
    tier: 10,
    baseXp: 800,
    ts: 1700000000000,
    roomTypeId: 1,
    platoon: null,
    arenaId: 'a0',
  });
  const gm = TF.gunMarksByTank(feed, 50)[0];
  assert.equal(gm.avgXp, 800);
  assert.equal(gm.battles, 50);
  assert.equal(gm.eligible, true);
  assert.match(gm.note, /взвешенное/);
  assert.match(gm.note, /IX–X/);
  const low = TF.gunMarksByTank(
    [{ tankId: 9, tier: 5, baseXp: 900, ts: 1700000000000, roomTypeId: 1 }],
    50,
  )[0];
  assert.equal(low.eligible, false);
  assert.equal(TF.gunMarksWindow([{ baseXp: 800000, ts: 1700000000000 }]).battles, 0);
  assert.equal(
    TF.retainReplayFeed(
      Array.from({ length: 100 }, (_, i) => ({ tankId: 1, ts: i })),
      60,
      600,
    ).length,
    60,
  );
});
test('ПФТ2 фильтр: unknown mastery, роль без ТТХ, boolean-мусор', () => {
  for (const m of [null, '', false])
    assert.equal(TF.matches({ tier: 10, mastery: m }, { mastery: [0] }), false);
  assert.equal(TF.roleOf({ type: 'heavyTank' }, null), null);
  assert.equal(
    TF.roleOf({ type: 'AT-SPG', tier: 5 }, [1000, 40, 300, 300, 200, 8, 2000, 0, 1, 0, 5, 0]),
    'destroyer',
  );
  assert.deepEqual(TF.normalizeFilter({ tiers: [true], mastery: [true] }), TF.emptyFilter());
  assert.equal(TF.masteryInfo(true), null);
});
test('wiring: main baseXp/retention, parser null, UI lab, build.files', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const parser = fs.readFileSync(path.join(SRC, 'replay-parser.js'), 'utf8');
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  const pkg = fs.readFileSync(path.join(SRC, 'package.json'), 'utf8');
  assert.match(main, /baseXp: b\.baseXp/);
  assert.match(main, /retainReplayFeed\(feed, 60, 600\)/);
  assert.doesNotMatch(parser, /saneTs\(meta && meta\.battleStartTime\) \|\| Date\.now\(\)/);
  assert.match(html, /tankLabHtml/);
  assert.match(html, /tank-lab229\.js/);
  assert.match(pkg, /renderer\/\*\*\/\*/); // CW33: renderer/**/* покрывает tank-lab229.js
});

test('ПЛАБ229: null-ТТХ, угол>=90, тип снаряда, gunType неизвестен', () => {
  const drum = Lab.applyBuild([2000, 50, 260, 400, 250, null, 2000, 0, 1, 2, 10, 0], {});
  const rel = drum.rows.find((r) => r.key === 'reload');
  assert.equal(rel.base, null);
  assert.equal(rel.value, null);
  const specs = { tanks: { 1: [2000, 50, 260, 400, 250, null, 2000, 0, 1, 2, 10, 0], 2: IS7 } };
  assert.equal(Lab.specRanks(specs, 2).rows.find((r) => r.key === 'reload').total, 1);
  const cmp = Lab.compareMany(specs, [1, 2], {});
  const cmpRel = cmp.rows.find((r) => r.key === 'reload');
  assert.equal(cmpRel.values[0], null);
  assert.ok(!cmpRel.best.includes(0));
  assert.equal(Lab.effectiveArmor(100, 90), null);
  assert.equal(Lab.effectiveArmor(100, 120), null);
  assert.match(Lab.penChance(300, 50, 70).note, /типа снаряда/);
  const unk = Lab.applyBuild([1000, 50, 250, 300, 200, 10, 9999, 0, 0, null, 10, 0], {
    reload: -7,
  });
  assert.equal(unk.rows.find((r) => r.key === 'dpm').value, null); // DH1644-KW03: несходящийся ДПМ — не факт и в сборке
});
