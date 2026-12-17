// phase24-frontAI.test.cjs — ремонт DH1609 JZ/KA/KB (фаза 24, фронт AI), exe.
// Сравнение/топ/ранжирование, кланы/достижения, жизненный цикл окон.
// Seeded negative внутри каждого класса проверок.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const ownMeta = require(path.join(ROOT, 'renderer', 'own-meta230.js')).ownMeta;
const pt = require(path.join(ROOT, 'renderer', 'pt228.js'));
const p6 = require(path.join(ROOT, 'renderer', 'section-p6-core.js'));
const lab = require(path.join(ROOT, 'renderer', 'tank-lab229.js'));
const Wave = require(path.join(ROOT, 'renderer', 'desktop-wave103.js'));
const Core3 = require(path.join(ROOT, 'renderer', 'p1-features-core3.js'));
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');

test('JZ01-JZ03 ownMeta: отсутствующее не ноль, строгие типы, дедуп', () => {
  const m = ownMeta(
    [
      { name: 'A', tankId: 1, tier: 10, battles: 100, wins: 50, avgDamage: 1000 },
      { name: 'B', tankId: 2, tier: 10, battles: 100 },
    ],
    { totalBattles: 200 },
  );
  assert.equal(m.byTier[0].winrate, null);
  assert.equal(m.byTier[0].avgDamage, null);
  assert.equal(
    ownMeta([{ tankId: 1, battles: '100', wins: true, avgDamage: '99999' }], {}).ok,
    false,
  );
  assert.equal(ownMeta([{ tankId: 1, battles: 100.5, wins: 50 }], {}).ok, false);
  const dup = ownMeta(
    [
      { name: 'A', tankId: '049', battles: 100, wins: 50, winrate: 50 },
      { name: 'A', tankId: 49, battles: 100, wins: 50, winrate: 50 },
    ],
    { totalBattles: 100 },
  );
  assert.equal(dup.topTanks.length, 1);
  assert.equal(dup.n, 100);
  // Seeded negative: честный ноль побед — цифра, не null.
  const zero = ownMeta(
    [{ name: 'A', tankId: 1, tier: 10, battles: 100, wins: 0, avgDamage: 0 }],
    {},
  );
  assert.equal(zero.byTier[0].winrate, 0);
  assert.equal(zero.byTier[0].avgDamage, 0);
});

test('JZ04/JZ05/JZ10 ratio без боёв, подпись выборки, дополнение дубля', () => {
  assert.equal(
    pt.columnValue(pt.BY_KEY.damageRatio, { battles: 0, damage: 100, damageReceived: 0 }),
    null,
  );
  assert.equal(
    pt.columnValue(pt.BY_KEY.damageRatio, { battles: 10, damage: 100, damageReceived: 0 }),
    Infinity,
  );
  const note = p6.compareModel({}, { regularBattles: 100, wins: 50 }).smallSampleNote;
  assert.doesNotMatch(note, /меньше 30/);
  assert.match(note, /неизвестно/);
  const top = p6.topTanksModel(
    [
      { tankId: 1, name: 'A', battles: 100, wins: 150 },
      { tankId: 1, name: 'A', battles: 90, wins: 45, avgDamage: 1000.6 },
    ],
    5,
  );
  assert.equal(top[0].winrate, 50);
  assert.equal(top[0].avgDamage, 1001);
});

test('JZ08/JZ09 лаборатория: усечение числом, hasSpecs, канон пиров', () => {
  const row = [2000, 50, 400, 400, 250, 10, 2400, 0, 0, 0, 10, 0];
  const specs = {
    tanks: { 1: row, 2: [null, null, null, null, null, null, null, 0, 0, 9, 99, 0] },
  };
  const many = lab.compareMany(specs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 'x', 1], {});
  assert.equal(many.truncatedCount, 1);
  assert.equal(many.dropped, 2);
  assert.equal(many.tanks[1].hasSpecs, false);
  assert.equal(many.tanks[0].hasSpecs, true);
  const weak = [1000, 50, 400, 400, 250, 10, 2400, 0, 0, 0, 10, 0];
  const ranks = lab.specRanks({ tanks: { 49: row, '049': row, 50: weak } }, 49);
  assert.equal(ranks.rows[0].total, 2);
  assert.equal(ranks.rows[0].percentile, 100);
});

test('KA01-KA05 кланы и разделы наград exe', () => {
  for (const k of [
    'action',
    'commemorative',
    'epic',
    'hero',
    'series',
    'stage',
    'group',
    'platoon',
    'step',
    'title',
  ])
    assert.match(html, new RegExp(k + ":'"), k);
  assert.match(html, /Object\.hasOwn\(ACH_SECTION_RU, m\.section\.trim\(\)\.toLowerCase\(\)\)/); // Ф31: канон раздела
  const card = Wave.clanCardModel({
    tag: '  ',
    name: '  ',
    members: 49.6,
    updatedAt: '2999-01-01',
    averages: { avgWinrate: 55, avgDamage: 99999 },
  });
  assert.deepEqual(
    [card.tag, card.name, card.members, card.updatedAt, card.avgDamage],
    ['—', null, null, null, null],
  );
  const dash = Wave.clanDashboardModel(
    {
      tag: 'T',
      members: [1, 2],
      careers: [
        { battles: 100, winrate: 60 },
        { battles: 100, winrate: 60 },
      ],
    },
    [],
  );
  assert.equal(dash.members.length, 1);
  const avg = Core3.clanAverages([
    { nickname: 'Ivan', battles: 100, wins: 60, damage: 100000 },
    { nickname: ' ivan ', battles: 100, wins: 60, damage: 100000 },
    { battles: 100, wins: 60 },
    { battles: 100, wins: 60 },
  ]);
  assert.equal(avg.members, 3); // Ф31: анонимы не сливаются
  assert.ok(!avg.topByWinrate.some((t) => t.nickname === 'Танк'));
  const fn = html.slice(
    html.indexOf('function clanMembersHtml'),
    html.indexOf('function clanPreviewCardHtml'),
  );
  assert.match(fn, /max-height:calc\(420px \/ var\(--ui-zoom,1\)\);overflow-y:auto/); // Ф31: деление на zoom
  assert.match(fn, /Игроки клана \(\$\{fmt\(list\.length\)\}\)/); // Ф31: группировка
});

test('KB04-KB08 жизненный цикл окон exe', () => {
  assert.doesNotMatch(main, /setTimeout\(stopWgAuthServer, 1500\)/);
  assert.match(main, /alwaysOnTop: widgetMode === true/);
  assert.match(main, /win\.on\('blur'/);
  assert.match(main, /function deferPendingDeepLinks/);
  assert.match(main, /if \(quitting\) \{ deferPendingDeepLinks\(\[link\], \{ silent: silent \}\);/); // Ф31: silent поименно
  assert.match(
    main,
    /powerMonitor\.on\('suspend', \(\) => \{ lastWakeAt = 0; clearPowerWakeGraceWF\(\);[\s\S]{0,300}pauseForScreenLock\(\);/, // Ф31: grace сна
  );
  const trayClick = main.slice(
    main.indexOf("tray.on('click'"),
    main.indexOf("tray.on('double-click'"),
  );
  assert.match(trayClick, /widgetSettingsWin\.hide\(\)/);
  const minimize = main.slice(
    main.indexOf("mainWin.on('minimize'"),
    main.indexOf('performance.mark', main.indexOf("mainWin.on('minimize'")),
  );
  assert.match(minimize, /widgetSettingsWin\.hide\(\)/);
  // Seeded negative: проглоченная меткой строка в main не возвращается.
  assert.doesNotMatch(main, /\/\/ DH1609-KB08[^\n]*\}, 260\);/);
});
