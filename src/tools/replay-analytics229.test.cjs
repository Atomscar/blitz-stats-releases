// replay-analytics229.test.cjs — 2.2.9 реплеи максимум: поток,
// история, карты×режимы×классы, архив, период vs карьера, стиль/тильт.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const RA = require('../renderer/replay-analytics229.js');

const root = path.join(__dirname, '..');
const DAY = 86400000;
const now = Date.UTC(2026, 11, 12, 12);
function battle(i, over) {
  return Object.assign(
    {
      ts: now - i * 3600000,
      map: i % 2 ? 'Mines' : 'Himmelsdorf',
      mode: 'Обычный бой',
      result: i % 3 ? 'win' : 'loss',
      tankId: i % 2 ? 1 : 2,
      tankName: i % 2 ? 'ИС-7' : 'E 75',
      damage: 1000 + i * 10,
      frags: 1,
      xp: 800,
      credits: 30000,
      shots: 10,
      hits: 8,
      penetrations: 6,
      blocked: 200,
      assisted: 100,
      survived: i % 2 === 0,
      durationSecs: 300,
      players: [{ nickname: 'Enemy' + i, team: 2, damage: 500 }],
    },
    over || {},
  );
}
const FEED = Array.from({ length: 30 }, (_, i) => battle(i));

test('агрегат честный: ничья не победа, точность не выше 100', () => {
  const s = RA.aggregate([
    battle(0, { result: 'draw', shots: 5, hits: 9 }),
    battle(1, { result: 'win' }),
  ]);
  // П29RV29-RV02: hits>shots — аномальный бой в карантине, как сводка
  // сессии: не в боях/ничьих/винрейте, назван excludedAnomalous.
  assert.equal(s.draws, 0);
  assert.equal(s.battles, 1);
  assert.equal(s.excludedAnomalous, 1);
  assert.equal(s.winrate, 100);
  assert.equal(s.accuracy, 80);
  assert.equal(RA.aggregate([]).winrate, null);
});

test('история: поиск по карте/танку/нику и сортировка по урону', () => {
  assert.ok(RA.searchHistory(FEED, 'mines ис-7').total > 0);
  assert.equal(RA.searchHistory(FEED, 'Enemy7').total, 1);
  assert.equal(RA.searchHistory(FEED, 'неттакойкарты').total, 0);
  const byDamage = RA.searchHistory(FEED, '', { sort: 'damage', limit: 3 });
  assert.ok(byDamage.rows[0].damage >= byDamage.rows[1].damage);
});

test('карты×режимы×классы и лучшая/худшая карта от 5 боёв', () => {
  const mmc = RA.mapsModesClasses(FEED, { 1: 'heavyTank', 2: 'mediumTank' });
  assert.equal(mmc.classes.length, 2);
  assert.ok(mmc.combos.length >= 2);
  // CA06-230: карты фикстуры равны (обе 66,7%) — «худшей» нет.
  assert.ok(mmc.bestMap && mmc.worstMap === null);
  const unequal = RA.mapsModesClasses(
    [
      ...Array.from({ length: 5 }, (_, i) => battle(i, { map: 'A', result: 'win' })),
      ...Array.from({ length: 5 }, (_, i) => battle(10 + i, { map: 'B', result: 'loss' })),
    ],
    {},
  );
  assert.equal(unequal.bestMap.key, 'A');
  assert.equal(unequal.worstMap.key, 'B');
  assert.ok(mmc.combos[0].key.includes('·'));
});

test('период vs карьера: дельты и флаг малой выборки', () => {
  const periods = RA.periodVsCareer(FEED, { winrate: 50, avgDamage: 1000 }, now);
  const all = periods.find((p) => p.days == null);
  assert.equal(all.battles, 30);
  assert.ok(all.winrateDelta > 0);
  assert.equal(all.enough, true);
  assert.equal(periods[0].label, '7 дн.');
  assert.equal(RA.periodVsCareer([], null, now)[3].winrateDelta, null);
});

test('архив сессий режется по паузе 3 часа', () => {
  const feed = [
    battle(0, { ts: now }),
    battle(1, { ts: now - 3600000 }),
    battle(2, { ts: now - 10 * 3600000 }),
  ];
  const arch = RA.sessionArchive(feed);
  assert.equal(arch.length, 2);
  assert.equal(arch[0].battles, 2);
});

test('стиль/тильт: мало боёв — честно, серия поражений — риск', () => {
  assert.equal(RA.styleTilt(FEED.slice(0, 5)).enough, false);
  const tilted = Array.from({ length: 15 }, (_, i) =>
    battle(15 - i, { result: i >= 11 ? 'loss' : 'win', ts: now - (15 - i) * 600000 }),
  );
  const st = RA.styleTilt(tilted, now);
  assert.equal(st.enough, true);
  assert.ok(st.tiltRisk >= 35);
  assert.ok(st.advice.length > 0);
});

function packet(type, t, payload) {
  const b = Buffer.alloc(12 + payload.length);
  b.writeUInt32LE(payload.length, 0);
  b.writeUInt32LE(type, 4);
  b.writeFloatLE(t, 8);
  payload.copy(b, 12);
  return b;
}
function streamFixture() {
  const header = Buffer.from('xV4\x12' + ' '.repeat(8) + ' HASH\x0711.22.0\n', 'latin1');
  const create = Buffer.alloc(160);
  create.writeUInt32LE(111, 0);
  create.writeUInt16LE(2, 4);
  create.writeUInt8(5, 60);
  create.writeUInt8(2, 61);
  create.write('Me', 62, 'ascii');
  const pos = Buffer.alloc(49);
  pos.writeUInt32LE(111, 0);
  pos.writeFloatLE(100, 12);
  pos.writeFloatLE(10, 16);
  pos.writeFloatLE(-50, 20);
  const hp = (entity, value) => {
    const b = Buffer.alloc(14);
    b.writeUInt32LE(entity, 0);
    b.writeUInt32LE(3, 4);
    b.writeUInt32LE(2, 8);
    b.writeUInt16LE(value, 12);
    return b;
  };
  return Buffer.concat([
    header,
    packet(5, 0.3, create),
    packet(17, 8, Buffer.alloc(0)),
    packet(10, 9, pos),
    packet(10, 11, pos),
    packet(7, 20, hp(111, 1500)),
    packet(7, 25, hp(111, 1100)),
    packet(7, 30, hp(222, 800)),
    packet(7, 35, hp(222, 0)),
    packet(999, 36, Buffer.from([1, 2, 3])),
  ]);
}

test('поток: старт, ХП, смерть, тепловая карта, владелец по нику', () => {
  const s = RA.parseStream(
    new Uint8Array(streamFixture()),
    [
      { nickname: 'Me', team: 1 },
      { nickname: 'Foe', team: 2 },
    ],
    'Me',
  );
  assert.ok(s);
  assert.equal(s.ownerEntity, 111);
  assert.equal(s.startAt, 8);
  assert.equal(s.deaths, 1);
  assert.ok(s.timeline.some((e) => e.kind === 'hp' && e.mine && e.damage === 400));
  assert.equal(s.heatmap.size, 16);
  assert.ok(s.heatmap.grids.mine.reduce((a, b) => a + b, 0) >= 1);
  assert.equal(RA.parseStream(new Uint8Array([1, 2, 3]), [], 'Me'), null);
});

test('карточка боя: хитлог и дельта против среднего на танке', () => {
  const entry = battle(0, { damage: 2000 });
  const card = RA.battleCard(entry, FEED.concat([entry]));
  assert.equal(card.hitlog.accuracy, 80);
  assert.equal(card.hitlog.penRate, 75);
  assert.ok(card.damageDelta > 0);
  assert.equal(RA.battleCard(null, FEED), null);
});

test('analytics бандл и wiring в обоих деревьях проверяется снаружи', () => {
  const a = RA.analytics(FEED, { career: { winrate: 55, avgDamage: 1200 }, now });
  assert.equal(a.total, 30);
  assert.ok(a.latestCard && a.archive.length && a.periods.length === 4);
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(html.includes('replay-analytics229.js'));
  assert.ok(html.includes('replayAnalyticsHtml229'));
  assert.ok(html.includes('inReplaySearch229'));
  assert.ok(main.includes('ReplayAnalytics229.analytics'));
  // require стоит после '; ' в той же строке — это код, не комментарий;
  // страж ниже ловит именно закомментированный вариант.
  assert.ok(
    /(^|; )const ReplayAnalytics229 = (lazyRequire|require)/m.test(main),
    'require не должен быть внутри комментария',
  );
  assert.ok(
    pkg.build.files.includes(
      'renderer/**/*',
    ) /* CW33: renderer/replay-analytics229.js покрыт renderer-glob */,
  );
});

test('ПРЕПЛ2: неизвестный исход/null/дубли/периоды/карты/тильт честные', () => {
  const a = RA.aggregate([
    battle(0, { result: 'win', damage: 2000, credits: 10000, durationSecs: 60 }),
    battle(1, { result: undefined, damage: null, credits: null, durationSecs: null }),
    battle(2, { result: '???', damage: null, credits: null, durationSecs: null }),
  ]);
  assert.equal(a.losses, 0);
  assert.equal(a.winrate, 100);
  assert.equal(a.avgDamage, 2000);
  assert.equal(a.avgCredits, 10000);
  assert.equal(a.damagePerMin, 2000);
  const dup = battle(0, { arenaId: 'A1' });
  assert.equal(RA.sessionArchive([dup, Object.assign({}, dup)])[0].battles, 1);
  assert.equal(
    RA.periodVsCareer([battle(0, { ts: now + 30 * DAY })], { winrate: 150, avgDamage: -5 }, now)[0]
      .battles,
    0,
  );
  assert.equal(
    RA.periodVsCareer([battle(0)], { winrate: 150, avgDamage: -5 }, now)[3].winrateDelta,
    null,
  );
  assert.equal(
    RA.searchHistory([battle(0, { result: 'win' }), battle(1, { result: 'loss' })], 'победа').total,
    1,
  );
  const one = battle(0, { damage: 3000 });
  assert.equal(RA.battleCard(one, [one]).damageDelta, null);
});

test('Ф51-A buyer #40: archive без свойств массива, state проходит IPC push', () => {
  const { validatePushPayload } = require('../ipc-validate.js');
  // 40 сессий с паузой 4 часа: архив режется до 30, total честный.
  const feed = Array.from({ length: 40 }, (_, i) => battle(0, { ts: now - i * 4 * 3600000 }));
  const page = RA.sessionArchivePage(feed);
  assert.equal(page.rows.length, 30);
  assert.equal(page.total, 40);
  assert.equal(page.truncated, true);
  const arch = RA.sessionArchive(feed);
  assert.deepEqual(
    Object.keys(arch).filter((k) => !/^\d+$/.test(k)),
    [],
  );
  const a = RA.analytics(feed, {});
  assert.equal(a.archive.length, 30);
  assert.equal(a.archiveTotal, 40);
  assert.equal(a.archiveTruncated, true);
  assert.deepEqual(
    Object.keys(a.archive).filter((k) => !/^\d+$/.test(k)),
    [],
  );
  // Кэш-хит аналитики — та же чистая форма.
  const a2 = RA.analytics(feed, {});
  assert.deepEqual(
    Object.keys(a2.archive).filter((k) => !/^\d+$/.test(k)),
    [],
  );
  // Легитимный state с total соседним полем — зелёный push.
  assert.equal(validatePushPayload('state', [{ replay: { analytics: a } }]).ok, true);
  const empty = RA.analytics([], {});
  assert.equal(empty.archiveTotal, 0);
  assert.equal(empty.archiveTruncated, false);
  assert.equal(validatePushPayload('state', [{ replay: { analytics: empty } }]).ok, true);
});
