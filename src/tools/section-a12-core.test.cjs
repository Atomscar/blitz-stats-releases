// section-a12-core.test.cjs — 2.3.0, распил порция 18:
// section-a12.js 1102->584 одним новым модулем
// section-a12-core.js (591: константы/строгие хелперы +
// п.135–143 дедуп/разбор реплеев, счётчики, состав/хитлог,
// итоги сессии/стрики/тильт, автосброс/архив, время боя,
// рекорды/сравнение с предыдущей дословно), оба ≤600,
// второй не нужен. Известные значения (golden снят до
// распила и совпал после), реэкспорт API section-a12
// (===, порядок ключей прежний), регистрация в
// упаковке/startup/catch-baseline, grandfathered
// section-a12 убрана. Чистый CJS main, не UMD/renderer и
// не подпись/ключи — index.html и minify SENSITIVE не
// трогаются.
// Запуск: node --test tools/section-a12-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a12-core.js');
const A = require('../section-a12.js');

const T = Date.parse('2026-12-01T12:00:00.000Z');
const players = [
  {
    accountId: 1001,
    nickname: 'Me',
    clanTag: 'TEST',
    team: 1,
    tankId: 7169,
    tankName: 'IS-7',
    damage: 2500,
    assisted: 300,
    blocked: 700,
    frags: 2,
    xp: 900,
    credits: 50000,
    shots: 10,
    hits: 8,
  },
  {
    accountId: 2001,
    nickname: 'Foe',
    team: 2,
    tankId: 200,
    tankName: 'Obj',
    damage: 1800,
    assisted: 0,
    blocked: 0,
    frags: 1,
    xp: 700,
    credits: 30000,
    shots: 7,
    hits: 4,
  },
];
const e1 = {
  id: 'r1',
  ts: T,
  accountId: 1001,
  map: 'Mines',
  result: 'win',
  tankId: 7169,
  tankName: 'IS-7',
  damage: 2500,
  assisted: 300,
  blocked: 700,
  penetrations: 6,
  shots: 10,
  hits: 8,
  credits: 50000,
  xp: 900,
  frags: 2,
  survived: true,
  players,
};
const e2 = {
  id: 'r2',
  ts: T - 3600000,
  accountId: 1001,
  result: 'loss',
  tankId: 7169,
  tankName: 'IS-7',
  damage: 1200,
  assisted: 500,
  blocked: 100,
  frags: 0,
  xp: 400,
  players: [{ ...players[0], damage: 1200, assisted: 500, blocked: 100 }], // Ф31: строка владельца сходится
};
const battles = [
  { ts: T, win: true, damage: 2500, xp: 900, frags: 2, tankId: 7169 },
  { ts: T - 3600000, win: false, damage: 1200, xp: 400, frags: 0, tankId: 7169 },
  { at: '2026-11-30T23:00:00.000Z', result: 'loss', damage: 800, xp: 300, frags: 1, tankId: 100 },
  {
    at: '2026-11-30T22:00:00.000Z',
    result: 'defeat',
    damage: 600,
    xp: 200,
    frags: 0,
    tankId: 100,
  },
  { win: 'yes', damage: '5' },
];
const session = {
  battles: 5,
  wins: 3,
  avgDamage: 1600,
  avgXp: 600,
  avgFrags: 1.2,
  avgSpotted: null, // Ф31: spotted не назван
  droppedCapture: 10,
  survival: 60,
  startedAt: new Date(T - 7200000).toISOString(),
};

test('хелперы и ключи: строгие числа, replayKey — известные значения', () => {
  assert.equal(C.count(5), 5);
  assert.equal(C.count('5'), null);
  assert.equal(C.count(null), null);
  assert.equal(C.pos(-1), 0);
  assert.equal(C.posOrNull(0), null);
  assert.equal(C.capCount(1001, 1000), null);
  assert.equal(C.avg(100, 3), 33);
  assert.equal(C.avg(100, 0), null);
  assert.equal(C.pct2(3, 5), 60);
  assert.equal(C.pct2(5, 3), null);
  assert.deepEqual(
    [C.replayKey(e1), C.replayKey({ id: 42 }), C.replayKey({ ts: T }), C.replayKey(null)],
    ['id:r1|1001', 'id:42', 'ts:' + T, null], // Ф31: владелец в ключе
  );
  assert.equal(C.battleTimeMs({ ts: T / 1000 }), T);
  assert.equal(C.battleWin({ result: 'defeat' }), false);
  assert.equal(C.battleWin({ win: 'yes' }), null);
});

test('дедуп и разбор боя: известные значения, мусор не факт', () => {
  const d = C.dedupReplays([e2, e2], [e1, e2, { id: 'r3', ts: T + 1000 }]);
  assert.deepEqual(
    d.feed.map((e) => e.id),
    ['r3', 'r1', 'r2'],
  );
  assert.equal(d.added, 2);
  assert.equal(d.skipped, 2);
  assert.deepEqual(C.dedupReplays(null, null), { feed: [], added: 0, skipped: 0 });
  const v = C.replayBattleView(e1);
  assert.equal(v.combined, 3500);
  assert.equal(v.teams[0].players[0].nickname, 'Me');
  assert.equal(v.teams[1].players[0].nickname, 'Foe');
  assert.equal(C.replayBattleView(null), null);
  assert.equal(C.playerView({ nickname: 123, damage: '5', frags: 99 }).damage, null);
  assert.deepEqual(C.hitlogView(e1), {
    damage: 2500,
    shots: 10,
    hits: 8,
    penetrations: 6,
    frags: 2,
    perOpponent: null,
    note: C.HITLOG_NOTE,
  });
});

test('счётчики и комбинированный: реплеи, частичные, API-дельта', () => {
  const feed = [e1, e2, e1];
  assert.deepEqual(
    C.battleCounters({
      replayFeed: feed,
      sessionStartedAt: T - 7200000,
      apiSession: { battles: 2 },
      accountId: 1001, // Ф31: владелец
    }).session,
    { damage: 3700, assisted: 800, blocked: 800, combined: 5300 },
  );
  const partial = C.battleCounters({
    replayFeed: feed,
    sessionStartedAt: T - 7200000,
    apiSession: { battles: 9, damage: 9999 },
  });
  assert.equal(partial.source, 'API-дельта+реплеи');
  assert.equal(partial.session.assisted, null);
  assert.deepEqual(C.battleCounters({ replayFeed: [], apiSession: { battles: 4, damage: 6400 } }), {
    source: 'API-дельта',
    battles: 4,
    last: null,
    session: { damage: 6400, assisted: null, blocked: null, combined: null },
    note: 'Реплеев сессии нет: урон — дельта API, ассист и блок API не публикует.',
  });
  const combined = C.combinedTracker(feed);
  assert.equal(combined.battles, 2);
  assert.equal(combined.best.combined, 3500);
  assert.equal(combined.note, C.COMBINED_NOTE);
  assert.deepEqual(
    [39, 40, 50, 60, 61.95, 70, 101, '60'].map((x) => C.winrateBand(x)),
    ['red', 'white', 'green', 'blue', 'blue', 'purple', null, null],
  );
  const roster = C.rosterView(e1, { 1001: { battles: 100, wins: 62, avgDamage: 1841 } });
  assert.equal(roster.players[0].apiWinrate, 62);
  assert.equal(roster.players[0].band, 'blue');
  assert.equal(roster.players[1].statsSource, null);
});

test('сессия: итоги, стрики, автосброс, архив, рекорды, vs предыдущая', () => {
  assert.deepEqual(C.sessionSummary(session, battles), {
    accountId: 'unknown', // EZ07-230: владелец summary (неизвестен — честно)
    region: null,
    startedAt: session.startedAt,
    battles: 5,
    wins: 3,
    winrate: 60,
    avgDamage: 1600,
    avgXp: 600,
    avgFrags: 1.2,
    avgSpotted: null, // Ф31: spotted не назван
    droppedCapture: 10,
    survival: 60,
    recordedBattles: 4,
  });
  assert.equal(C.sessionSummary({ battles: 2, wins: 5, winrate: 50 }, []).winrate, null);
  assert.deepEqual(C.streaksTilt(battles), {
    kind: null,
    n: 0,
    bestWin: 1,
    bestLoss: 3,
    tilt: false,
    tiltText: null,
  });
  assert.equal(C.streaksTilt([{ win: false }, { win: false }, { win: false }]).tilt, true);
  assert.equal(C.autoResetDue({}, session, T), false);
  assert.equal(
    C.autoResetDue(
      { sessionAutoResetHour: 6 },
      { startedAt: new Date(T - 86400000).toISOString() },
      T,
    ),
    true,
  );
  assert.equal(C.autoResetDue({}, null, T), false);
  const arch = C.archiveSession([{ battles: 3, battlesList: [1, 2] }], session, battles, T);
  assert.equal(arch.archived, true);
  assert.deepEqual(arch.archive[0].battlesList, []);
  assert.equal(arch.archive[1].archivedAt, T);
  assert.equal(C.archiveSession([], { battles: 0 }, [], T).archived, false);
  assert.deepEqual(C.sessionRecords(battles), { maxDamage: 2500, maxXp: 900, maxFrags: 2 });
  assert.deepEqual(
    C.sessionVsPrevious(
      [
        {
          battles: 4,
          wins: 2,
          winrate: 50,
          avgDamage: 1400,
          accountId: 42,
          archivedAt: Date.now(),
        },
      ],
      { battles: 5, wins: 3, winrate: 60, avgDamage: 1600, accountId: 42 },
    ), // EZ07-230: своя и свежая запись архива
    { prevBattles: 4, winrateDelta: 10, avgDamageDelta: 200 },
  );
  assert.equal(C.sessionVsPrevious([], { winrate: 60 }), null);
});

test('реэкспорт: API section-a12 прежний, moved === core, ключи по порядку', () => {
  assert.deepEqual(Object.keys(C), [
    'COMBINED_NOTE',
    'HITLOG_NOTE',
    'ENEMY_NOTE',
    'count',
    'pos',
    'posOrNull',
    'capCount',
    'avg',
    'pct2',
    'replayKey',
    'dedupReplays',
    'playerView',
    'replayBattleView',
    'battleCounters',
    'dedupeFeedEntries',
    'combinedTracker',
    'winrateBand',
    'rosterView',
    'hitlogView',
    'sessionSummary',
    'streaksTilt',
    'autoResetDue',
    'archiveSession',
    'dayKey',
    'battleTimeMs',
    'battleWin',
    'sessionRecords',
    'sessionVsPrevious',
  ]);
  for (const k of [
    'COMBINED_NOTE',
    'replayKey',
    'dedupReplays',
    'replayBattleView',
    'battleCounters',
    'combinedTracker',
    'winrateBand',
    'rosterView',
    'hitlogView',
    'sessionSummary',
    'streaksTilt',
    'autoResetDue',
    'archiveSession',
    'sessionRecords',
    'sessionVsPrevious',
  ]) {
    assert.equal(A[k], C[k], k);
  }
  assert.deepEqual(Object.keys(A), [
    'A12_DEFAULTS',
    'POPUP_PRESETS',
    'COMBINED_NOTE',
    'normalizeA12Settings',
    'popupPresetById',
    'replayKey',
    'dedupReplays',
    'replayBattleView',
    'createReplayWatcher',
    'battleCounters',
    'combinedTracker',
    'winrateBand',
    'rosterView',
    'hitlogView',
    'sessionSummary',
    'streaksTilt',
    'autoResetDue',
    'archiveSession',
    'historyByDays',
    'sessionPhases',
    'sessionRecords',
    'sessionVsPrevious',
    'sessionTanksVsCareer',
    'clanTagView',
    'classifyMedalsOcr',
    'forecastBattle',
    'enemyPanel',
    'a12State',
    'selfCheckA12',
  ]);
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана, оба ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a12-core.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a12-core.js') < pkg.build.files.indexOf('section-a12.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a12-core.js'), true);
  assert.ok(ordering.indexOf('section-a12-core.js') < ordering.indexOf('section-a12.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a12-core.js'"), true);
  assert.ok(startup.indexOf("'section-a12-core.js'") < startup.indexOf("'section-a12.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a12-core.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a12-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a12.js' in ratchet.grandfathered) || ratchet.grandfathered['section-a12.js'] > 600,
    'grandfathered только для >600: section-a12.js',
  ); // фаза32: cap в baseline
  for (const f of ['section-a12.js', 'section-a12-core.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
  }
});
