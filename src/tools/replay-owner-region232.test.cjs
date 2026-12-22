// replay-owner-region232.test.cjs — П21REG: владелец ленты повторов —
// пара «номер+регион» (QC 21 Dec 2026 22:08). Тот же номер в чужом
// регионе, запись без номера с чужим/битым регионом и конфликт форм
// региона не входят в цифры, карты, взвод и знаки; без номера и без
// региона — legacy свои поименно, одинаково в списке и аналитике.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const TF = require('../renderer/tank-filter229.js');
const GF = require('../renderer/game-features.js');
const A12Main = require('../section-a12-main.js');
const Session230 = require('../session230.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const FEED = [
  {
    arenaId: 1,
    accountId: 111,
    region: 'eu',
    map: 'A',
    mode: 'M',
    result: 'win',
    damage: 100,
    tankId: 5,
    ts: 1766000000000,
    players: [{ accountId: 111, team: 1, platoonId: 0 }],
  },
  {
    arenaId: 2,
    accountId: 111,
    region: 'asia',
    map: 'B',
    mode: 'M',
    result: 'win',
    damage: 100,
    tankId: 5,
    ts: 1766000060000,
    players: [{ accountId: 111, team: 1, platoonId: 0 }],
  },
  {
    arenaId: 3,
    region: 'asia',
    map: 'C',
    mode: 'M',
    result: 'win',
    damage: 100,
    tankId: 5,
    ts: 1766000120000,
    players: [{ accountId: 111, team: 1, platoonId: 0 }],
  },
  {
    arenaId: 4,
    accountId: 111,
    region: 'na',
    map: 'D',
    mode: 'M',
    result: 'win',
    damage: 100,
    tankId: 5,
    masteryDegree: 4,
    ts: 1766000180000,
    players: [{ accountId: 111, team: 1, platoonId: 0 }],
  },
  {
    arenaId: 5,
    accountId: 222,
    region: 'eu',
    map: 'E',
    mode: 'M',
    result: 'win',
    damage: 100,
    tankId: 5,
    ts: 1766000240000,
    players: [{ accountId: 222, team: 1, platoonId: 0 }],
  },
  {
    arenaId: 6,
    map: 'F',
    mode: 'M',
    result: 'loss',
    damage: 50,
    tankId: 5,
    ts: 1766000300000,
    players: [{ accountId: 111, team: 1, platoonId: 0 }],
  },
];

test('П21REG: лента, архив и степени знаков — пара номер+регион', () => {
  assert.deepEqual(
    TF.ownAccountFeed(FEED, 111, 'eu').map((r) => r.map),
    ['A', 'F'],
  );
  assert.deepEqual(
    TF.ownAccountFeed(FEED, { account_id: 111, region: 'eu' }).map((r) => r.map),
    ['A', 'F'],
  );
  assert.equal(TF.replayOwnerState(FEED[1], 111, 'eu'), 'foreign');
  assert.equal(TF.replayOwnerState(FEED[2], 111, 'eu'), 'foreign');
  assert.equal(TF.replayOwnerState(FEED[5], 111, 'eu'), 'legacy');
  assert.equal(TF.replayOwnerState({ accountId: 111, region: 'us' }, 111, 'eu'), 'foreign');
  assert.equal(
    TF.replayOwnerState({ accountId: 111, region: 'eu', ownerRegion: 'asia' }, 111, 'eu'),
    'foreign',
  );
  assert.equal(TF.replayOwnerState({ accountId: 111, region: 'com' }, 111, 'na'), 'own');
  assert.deepEqual(TF.replayDegreeMarks(FEED, FEED, 111, 'eu'), {});
  assert.deepEqual(TF.replayDegreeMarks(FEED, [], 111, 'na'), { 5: 4 });
  assert.deepEqual(TF.ownAccountFeed(FEED, 111, 'xx'), []);
  assert.deepEqual(TF.ownAccountFeed(FEED, -5, 'eu'), []);
});

test('П21REG: карты, режимы и взвод не считают чужой регион', () => {
  const g = GF.computeGameFeatures({ replayBattles: FEED, accountId: 111, region: 'eu' });
  assert.equal(g.mapsModes.battles, 2);
  assert.deepEqual(g.mapsModes.maps.map((m) => m.name).sort(), ['A', 'F']);
  assert.equal(g.platoon.solo.battles, 2);
  assert.equal(g.platoon.unknown, 0);
});

test('П21REG: retention ведро капа — пара, чужой регион не вытесняет свой', () => {
  const many = [];
  for (let i = 0; i < 10; i++) many.push({ accountId: 111, region: 'asia', tankId: 5, ts: i });
  for (let i = 0; i < 10; i++) many.push({ accountId: 111, region: 'eu', tankId: 5, ts: 100 + i });
  const kept = TF.retainReplayFeed(many, 3, 3);
  assert.equal(kept.filter((r) => r.region === 'eu').length, 3);
  assert.equal(kept.filter((r) => r.region === 'asia').length, 3);
});

test('П21REG: проекция A12 регион не срезает, дедуп по паре', () => {
  const feed = A12Main.normalizeFeed([
    { arenaId: 1, accountId: 111, region: 'asia', map: 'B', ts: 1 },
    { arenaId: 1, accountId: 111, region: 'eu', map: 'A', ts: 2 },
    { arenaId: 2, ownerAccountId: 111, ownerRegion: 'eu', map: 'C', ts: 3 },
    { arenaId: 3, accountId: 111, region: 'us', map: 'X', ts: 4 },
  ]);
  assert.deepEqual(
    feed.map((r) => [r.map, r.accountId, r.region]),
    [
      ['B', 111, 'asia'],
      ['A', 111, 'eu'],
      ['C', 111, 'eu'],
      ['X', 111, 'bad'],
    ],
  );
});

test('П21REG: сводка сессии та же пара, legacy поименно', () => {
  const s = Session230.replaySessionSummary(FEED, { accountId: 111, region: 'eu' });
  assert.equal(s.battles, 1); // legacy при чужом аккаунте ленты — воздержание, строже фильтра
  const ownOnly = Session230.replaySessionSummary([FEED[0], FEED[5]], {
    accountId: 111,
    region: 'eu',
  });
  assert.equal(ownOnly.battles, 2); // без чужого legacy своя поименно
});

test('П21REG: проводка поименно — регион доходит до каждого потребителя', () => {
  const main = read('main.js');
  assert.match(
    main,
    /ownAccountFeed\(store\.replayFeed \|\| \[\], store\.account \? store\.account\.account_id : null, store\.account \? store\.account\.region : null\)/,
  );
  assert.match(
    main,
    /ownAccountFeed\(feed, store\.account \? store\.account\.account_id : null, store\.account \? store\.account\.region : null\)/,
  );
  assert.match(main, /replayDegreeMarks\(feed, arch, accountId, markRegion\)/);
  assert.match(main, /legacyOwner: ownerState === 'legacy'/);
  assert.match(main, /region: b\.region \?\? b\.ownerRegion/);
  assert.match(
    read('wiring230.js'),
    /ownAccountFeed\(\s*feed,\s*accountId,\s*isObj\(safeGet\(s, 'account'\)\)/,
  );
  assert.match(read('wiring-obs230-core.js'), /ownAccountFeed\(tailRows\(feedRaw\)/);
  assert.match(
    read('section-a12.js'),
    /ownFeed230\(Array\.isArray\(o\.replayFeed\) \? o\.replayFeed : \[\], o\.accountId, o\.region\)/,
  );
  assert.match(read('section-a12-main.js'), /region: safeField\(account, 'region'\)/);
  assert.match(
    read('renderer/game-features.js'),
    /computeMapModeStats\(feed, get\('accountId'\), get\('region'\)\)/,
  );
  assert.match(
    read('renderer/game-features.js'),
    /computePlatoonSplit\(feed, get\('accountId'\), get\('region'\)\)/,
  );
});
