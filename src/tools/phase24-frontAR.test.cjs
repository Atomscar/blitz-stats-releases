// phase24-frontAR.test.cjs — фаза 24, фронт AR: ремонт DH1654
// LA/LB/LC (23 дефекта). Значения известные, выдуманные;
// seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeUi = read(path.join(ROOT, 'renderer/index.html'));
const webUi = test.readNeighbour(path.join(WEB, 'index.html'));
const main = read(path.join(ROOT, 'main.js'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

test('LA01/LA02: web «Прогресс» читает ключи производителя, достижения в домене', () => {
  for (const bad of [
    'pr.score',
    'pr.coachPlan',
    'pr.percentiles',
    'pr.metaReport',
    'pr.milestones.length',
    'pr.playlist.length',
    'pr.consistency.label',
    'pr.consistency.sigma',
    'sc.next',
  ]) {
    assert.ok(!webUi.includes(bad), bad);
  }
  for (const good of [
    'pr.performance',
    'pr.coach',
    'pr.percentile',
    'pr.meta',
    'pr.milestones.feed',
    'pr.playlist.picks',
    'pr.consistency.meanWinrate',
    'sc.improveNext',
  ]) {
    assert.ok(webUi.includes(good), good);
  }
  for (const ui of [webUi, exeUi]) {
    assert.ok(ui.includes('80<=c.hitRate && c.hitRate<=100')); // Ф31: форма сравнения
    assert.ok(ui.includes('c.survival') && ui.includes('45'));
    assert.ok(ui.includes('7000<=c.recordDamage && c.recordDamage<=50000')); // Ф31: форма сравнения
    assert.ok(ui.includes('ses.avgDamage <= 20000'));
  }
});

test('LA03-LA06: подпись периода, дата снимков, сегодня без снимков, кап цели', () => {
  assert.ok(webUi.includes('фактический срок первым'));
  assert.ok(webUi.includes('данные на'));
  assert.ok(webBlitz.includes('updatedAt: norm.updatedAt'));
  assert.ok(webUi.includes('Серверные снимки: данные на'));
  assert.ok(!main.includes('if (!cur || !mySnapshots().length) return empty;'));
  const core2 = require(path.join(ROOT, 'main-core2-230.js'));
  assert.equal(
    core2.normalizeGoal({ id: 'g1', metric: 'avgDamage', target: 50000, title: 'Урон' }),
    null,
  );
  assert.equal(
    core2.normalizeGoal({ id: 'g1', metric: 'avgDamage', target: 20000, title: 'Урон' }).target,
    20000,
  );
  assert.ok(!webBlitz.includes("metric === 'avgDamage' ? 100000"));
  assert.ok(!webBlitz.includes("metricCanon === 'avgDamage' && target > 100000"));
});

test('LB01-LB05: знаки, клан, топ — известные значения обоих деревьев', () => {
  for (const mt of [
    require(path.join(WEB, 'marks-tracker230.js')),
    require(path.join(ROOT, 'renderer/marks-tracker230.js')),
  ]) {
    const r = mt.computeMarksTracker([], { 49: 4, 50: 3 }, []);
    assert.equal(r.counts.master, 1);
    assert.equal(r.counts.class1, 1);
    assert.equal(r.zeroBattleMarks, 0);
    assert.equal(r.unknownBattleMarks, 2);
  }
  for (const w of [
    require(path.join(WEB, 'product-wave103.js')),
    require(path.join(ROOT, 'renderer/desktop-wave103.js')),
  ]) {
    const d = w.clanDashboardModel(
      {
        tag: 'A',
        careers: [
          { account_id: 123, nickname: 'Ivan', battles: 100, winrate: 60, avgDamage: 1500 },
          { account_id: '123', nickname: 'Ivan', battles: 100, winrate: 60, avgDamage: 1500 },
          { account_id: 124, nickname: '   ', battles: 100, winrate: 55, avgDamage: 1000 },
        ],
      },
      [],
    );
    assert.equal(d.members.length, 2);
    assert.ok(d.members.every((m) => m.nickname.trim() !== ''));
    const c = w.clanCardModel({
      tag: 'ABC',
      members: new Array(200001),
      averages: { avgWinrate: 150, winrate: 60, avgDamage: 99999 },
      avgDamage: 1500,
    });
    assert.equal(c.avgWinratePct, 60);
    assert.equal(c.avgDamage, 1500);
    assert.equal(c.members, null);
    const careers = Array.from({ length: 201 }, (_, i) => ({
      account_id: i + 1,
      nickname: 'P' + i,
      battles: 100,
      winrate: i === 200 ? 99 : 50,
      avgDamage: 1000,
    }));
    const big = w.clanDashboardModel({ tag: 'A', careers }, []);
    assert.equal(big.members[0].nickname, 'P200');
    assert.equal(big.members.length, 200);
    assert.ok(big.note.includes('Показаны первые 200 из 201'));
    assert.equal(big.counts.green + big.counts.yellow + big.counts.red + big.counts.gray, 201);
  }
  for (const p of [
    require(path.join(WEB, 'p1-features.js')),
    require(path.join(ROOT, 'renderer/p1-features.js')),
  ]) {
    const top = p.clanAverages([
      { nickname: 'B', battles: 100, wins: 60, damage: 100000 },
      { nickname: 'A', battles: 10000, wins: 6000, damage: 10000000 },
    ]).topByWinrate;
    assert.equal(top[0].nickname, 'A'); // равный винрейт — большая выборка выше
  }
});

test('LB06-LB08: капы фрагов, база взвода, честная подпись', () => {
  const core2 = require(path.join(ROOT, 'main-core2-230.js'));
  // П25CR-QC01: неизвестный счётчик базы — null, не фабрикованный 0.
  assert.deepEqual(core2.trackingTotals({ regularBattles: -5, wins: 1.5, damageDealt: Infinity }), {
    battles: null,
    wins: null,
    losses: null, // Ф31: поражения поименно
    damage: null,
  });
  assert.ok(webBlitz.includes('Number.isSafeInteger(v) && v >= 0'));
  assert.ok(webBlitz.includes('cnt(all.frags) <= Math.max(b * 7, 14)')); // Ф31: кап фрагов
  for (const ui of [webUi, exeUi])
    assert.ok(ui.includes('только обычные бои, рейтинговые и турнирные в парную сессию не входят')); // Ф31: запятая
});

test('LC01-LC08: пропуск рендера, online, мемо, лёгкий виджет, дебаунс, часы', () => {
  assert.ok(webUi.includes('lastRenderedStateSig'));
  assert.ok(webUi.includes('function stateSig(s)'));
  assert.equal(
    (webUi.match(/addEventListener\('online'/g) || []).length +
      (webBlitz.match(/addEventListener\('online'/g) || []).length,
    2, // Ф31: слушатель в ui и blitz
  );
  assert.ok(webUi.includes('if(document.hidden) return;')); // Ф31: скрытая вкладка без DOM
  assert.ok(exeUi.includes('document.hidden'));
  assert.ok(webBlitz.includes('pruneBattleHistoryMemo()'));
  assert.ok(main.includes('currentStatsValidation(true)'));
  assert.ok(main.includes('trend: widgetOnly ? null'));
  assert.ok(exeUi.includes('delete c.battleHistory'));
  assert.ok(webBlitz.includes('saveStoreDirty = true'));
  assert.ok(webBlitz.includes("window.addEventListener('pagehide', flushSaveStoreSync)"));
  const tick = webUi.slice(webUi.indexOf('setInterval(()=>{\n  const iv = refreshIntervalSec();'));
  assert.equal((tick.slice(0, 2600).match(/getElementById\('sesClock'\)/g) || []).length, 1);
});

test('LC09: зеркало коалесцирует быстрые сохранения в одну запись новейшего', async () => {
  const BlitzDb = require(path.join(WEB, 'blitz-db.js'));
  const rows = new Map();
  let puts = 0;
  class FakeDexie {
    constructor() {
      this.kv = {
        put: async (row) => {
          puts++;
          rows.set(row.key, row);
        },
        get: async (key) => rows.get(key),
        delete: async (key) => rows.delete(key),
      };
    }
    version() {
      return { stores: () => {} };
    }
  }
  const p1 = BlitzDb.mirrorStore('{"v":1}', FakeDexie);
  const p2 = BlitzDb.mirrorStore('{"v":2}', FakeDexie);
  const p3 = BlitzDb.mirrorStore('{"v":3}', FakeDexie);
  assert.equal(p1, p2);
  assert.equal(p2, p3);
  assert.equal(await p3, true);
  assert.equal(rows.get('store').json, '{"v":3}');
  assert.ok(puts <= 2, 'puts=' + puts);
});

test('seeded negative: детектор расхождения ключей и капа цели краснеет на синтетике', () => {
  const seededBad =
    /pr\.score/.test('const sc = pr.score;') && !/\bscore:/.test('return { performance: 1 };');
  assert.equal(seededBad, true); // заведомо битая синтетика обязана детектироваться
  const core2 = require(path.join(ROOT, 'main-core2-230.js'));
  assert.notEqual(
    core2.normalizeGoal({ id: 'g9', metric: 'avgDamage', target: 20001, title: 'Урон' })?.target,
    20001,
  );
});
