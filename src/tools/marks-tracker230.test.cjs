// marks-tracker230.test.cjs — ПКОН1-230 трекер отметок + ADD-H4-230
// профиль стиля: известные значения, мусор не становится цифрой,
// окно 50 режет старые бои и дубли, ярлык стиля только от 20 боёв.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/marks-tracker230.js');
const GF = require('../renderer/game-features.js');

const hist = (n, fn) =>
  Array.from({ length: n }, (_, i) => ({
    at: new Date(Date.now() - (n - i) * 3600e3).toISOString(),
    battles: 1,
    wins: i % 2,
    damage: 1000 + i,
    tank: i % 3 ? 'Танк А' : 'Танк Б',
    xp: 500,
    frags: 1,
    ...(fn ? fn(i) : {}),
  }));

test('ПКОН1: counts/showcase/nearMaster, мусор знака = unknown, дубль танка по max боёв', () => {
  const r = M.computeMarksTracker(
    [
      { tankId: 1, name: 'А', battles: 100 },
      { tankId: 1, name: 'А', battles: 80 },
      { tankId: 2, name: 'Б', battles: 50, mastery: 3 },
      // DH2146D16-ZJG06: '4.0' — тот же Мастер, что '4' и бои '100.0' рядом (прежнее ожидание DH1709-LK01 отменено фронтом ZJG).
      { tankId: 3, name: 'В', battles: 'много', mastery: '4.0' },
      { tankId: -4, name: 'мусор', battles: 10, mastery: 4 },
      null,
    ],
    { 1: { m: 4 }, 2: 3, 9: { m: 9 } },
    [],
  );
  assert.deepEqual(r.counts, { master: 2, class1: 1, class2: 0, class3: 0, none: 0, unknown: 0 });
  assert.equal(r.knownTotal, 2);
  assert.equal(r.masterShare, null); // мастер с битыми боями блокирует долю, не выдумывает её
  assert.deepEqual(r.showcase, [{ tankId: 1, name: 'А', battles: 100, mastery: 4 }]);
  assert.equal(r.nearMaster[0].name, 'Б');
  assert.equal(r.window50.battles, 0);
  assert.equal(r.window50.winrate, null);
});

test('ПКОН1: окно 50 — последние 50, дубли и агрегаты не считаются', () => {
  const h = hist(60);
  h.push({ ...h[59] }); // дубль последнего боя
  h.push({ at: new Date().toISOString(), battles: 5, wins: 3, damage: 9999, tank: 'Агрегат' });
  const r = M.computeMarksTracker([], {}, h);
  assert.equal(r.window50.battles, 50);
  assert.equal(r.window50.wins, 25);
  assert.equal(r.window50.winrate, 50);
  assert.equal(r.window50.avgDamage, 1035); // бои 10..59: 1010..1059
  assert.ok(r.window50.tanks.every((t) => t.name !== 'Агрегат'));
  assert.match(r.note, /n=50/);
});

test('ADD-H4: стиль с n и источником, ярлык только от 20 боёв', () => {
  const small = M.computeStyleProfile(hist(10));
  assert.equal(small.n, 10);
  assert.equal(small.label, null);
  assert.match(small.note, /нужно 20/);
  const big = M.computeStyleProfile(hist(50, () => ({ wins: 1, damage: 2000, frags: 2 })));
  assert.equal(big.winrate, 100);
  assert.equal(big.avgDamage, 2000);
  assert.equal(big.avgFrags, 2);
  assert.equal(big.label, 'результативный');
  assert.match(big.source, /50 боёв/);
  const empty = M.computeStyleProfile(null);
  assert.equal(empty.available, false);
  assert.equal(empty.winrate, null);
});

test('ПКОН1: wiring computeGameFeatures + паритет exe/web байт-в-байт', () => {
  const g = GF.computeGameFeatures({
    topTanks: [{ tankId: 1, name: 'А', battles: 10 }],
    masteryByTank: { 1: 4 },
    battleHistory: hist(3),
  });
  assert.equal(g.marksTracker.counts.master, 1);
  assert.equal(g.styleProfile.n, 3);
  const web = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
  for (const f of ['marks-tracker230.js', 'game-features.js']) {
    assert.equal(
      fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf8'),
      fs.readFileSync(path.join(web, f), 'utf8'),
      f + ' exe == web',
    );
  }
  const exeHtml = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const webHtml = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  assert.ok(exeHtml.includes('Трекер отметок') && exeHtml.includes('marksHtml'));
  assert.ok(webHtml.includes('Трекер отметок') && webHtml.includes('marksHtml'));
  assert.ok(webHtml.includes('marks-tracker230.min.js'), 'web грузит min модуля');
});
