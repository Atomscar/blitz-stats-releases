// П7 А12 (п.135–151): известные значения, свежие дефолты,
// синтетический .wotbreplay по формату существующего парсера.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A12 = require('../section-a12.js');
const A12Main = require('../section-a12-main.js');
const ReplayParser = require('../replay-parser.js');

function varint(n) {
  const out = [];
  let v = BigInt(n);
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}
function field(num, value) {
  return Buffer.concat([varint((num << 3) | 0), varint(value)]);
}
function lenField(num, buf) {
  return Buffer.concat([varint((num << 3) | 2), varint(buf.length), buf]);
}
function strField(num, s) {
  return lenField(num, Buffer.from(s, 'utf8'));
}
function syntheticReplay() {
  const players = [];
  const results = [];
  for (let i = 0; i < 14; i += 1) {
    const accountId = 1000 + i;
    const team = i < 7 ? 1 : 2;
    const info = Buffer.concat([
      strField(1, i === 0 ? 'Me' : 'Player' + i),
      field(3, team),
      strField(5, i === 0 ? 'TEST' : ''),
    ]);
    players.push(lenField(201, Buffer.concat([field(1, accountId), lenField(2, info)])));
    const rInfo = Buffer.concat([
      field(2, 30000),
      field(3, 900),
      field(4, 10),
      field(5, 8),
      field(7, 6),
      field(8, i === 0 ? 2500 : 1000 + i),
      field(9, 300),
      field(10, 200),
      field(18, i === 0 ? 2 : 1),
      field(101, accountId),
      field(103, 7169),
      field(117, 700),
    ]);
    results.push(lenField(301, Buffer.concat([field(1, i), lenField(2, rInfo)])));
  }
  const author = Buffer.concat([
    field(1, 500),
    field(2, 42000),
    field(3, 1100),
    field(4, 10),
    field(5, 8),
    field(7, 6),
    field(8, 2500),
    field(101, 1000),
    field(102, 1),
  ]);
  const pb = Buffer.concat([
    field(1, (0 << 16) | 27),
    field(2, 1765500000),
    field(3, 1),
    field(9, 1),
    lenField(8, author),
    ...players,
    ...results,
  ]);
  // pickle protocol 2: PROTO, LONG1 arena id, BINSTRING pb, TUPLE2, STOP
  const arena = Buffer.from([0x80, 0x02, 0x8a, 0x04, 0x39, 0x30, 0x00, 0x00]);
  const pbHead = Buffer.alloc(5);
  pbHead[0] = 0x54; // BINSTRING: реальный PROTO2 battle_results.dat
  pbHead.writeInt32LE(pb.length, 1);
  const dat = Buffer.concat([arena, pbHead, pb, Buffer.from([0x86, 0x2e])]);
  const meta = Buffer.from(
    JSON.stringify({
      playerName: 'Me',
      mapId: 27,
      mapName: 'Canyon',
      battleDuration: 240,
      playerVehicleName: 'R45_IS-7',
      version: '11.22',
      battleStartTime: 1765500000,
    }),
  );
  return zipStore([
    ['meta.json', meta],
    ['battle_results.dat', dat],
    ['data.wotreplay', Buffer.from([1, 2, 3])],
  ]);
}
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipStore(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(crc32(data), 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

test('свежие дефолты А12: автосброс 06:00, watcher выключен', () => {
  assert.deepStrictEqual(A12.normalizeA12Settings(null), A12.A12_DEFAULTS);
  assert.strictEqual(
    A12.normalizeA12Settings({ sessionAutoResetHour: 99 }).sessionAutoResetHour,
    6,
  );
  assert.strictEqual(A12.normalizeA12Settings({ sessionAutoResetHour: 4 }).sessionAutoResetHour, 4);
});

test('UP-H1: лента реплеев tier 10/11 сохраняется, 12 — null', () => {
  const feed = A12Main.normalizeFeed([
    { id: 't10', tier: 10, damage: 2000 },
    { id: 't11', tier: 11, damage: 2000 },
    { id: 't12', tier: 12, damage: 2000 },
  ]);
  assert.deepStrictEqual(
    feed.map((r) => r.tier),
    [10, 11, null],
  );
  // 12+ не роняет запись целиком: остальные поля факта на месте.
  assert.strictEqual(feed[2].damage, 2000);
});

test('синтетический реплей: парсер даёт урон/ассист/блок/14 игроков/клан', async () => {
  const entry = await ReplayParser.parseReplay(
    new Uint8Array(syntheticReplay()),
    'synthetic.wotbreplay',
  );
  assert.strictEqual(entry.damage, 2500);
  assert.strictEqual(entry.assisted, 500);
  assert.strictEqual(entry.blocked, 700);
  assert.strictEqual(entry.credits, 42000);
  assert.strictEqual(entry.xp, 1100);
  assert.strictEqual(entry.penetrations, 6);
  assert.strictEqual(entry.players.length, 14);
  assert.strictEqual(entry.players[0].clanTag, 'TEST');
  assert.strictEqual(entry.map, 'Canyon');
  const view = A12.replayBattleView(entry);
  assert.strictEqual(view.combined, 3700);
  assert.strictEqual(view.teams[0].players.length, 7);
  assert.strictEqual(view.teams[1].players.length, 7);
  const dedup = A12.dedupReplays([entry], [entry]);
  assert.strictEqual(dedup.added, 0);
  assert.strictEqual(dedup.skipped, 1);
});

test('счётчики: реплеи сессии и честный API-fallback без ассиста', () => {
  const feed = [
    { ts: 2000, damage: 2000, assisted: 300, blocked: 400 },
    { ts: 3000, damage: 1000, assisted: 100, blocked: 200 },
  ];
  const c = A12.battleCounters({ replayFeed: feed, sessionStartedAt: 1000 });
  assert.deepStrictEqual(c.session, { damage: 3000, assisted: 400, blocked: 600, combined: 4000 });
  assert.strictEqual(c.last.damage, 1000);
  const fb = A12.battleCounters({ replayFeed: [], apiSession: { battles: 5, damage: 9000 } });
  assert.strictEqual(fb.source, 'API-дельта');
  assert.strictEqual(fb.session.assisted, null);
  assert.strictEqual(fb.session.blocked, null);
});

test('состав боя: API-цифры, шкала цветов текущая (61,95 синий)', () => {
  assert.strictEqual(A12.winrateBand(61.95), 'blue');
  assert.strictEqual(A12.winrateBand(70), 'purple');
  assert.strictEqual(A12.winrateBand(49.9), 'white');
  const entry = {
    ts: 1000,
    accountId: 1,
    damage: 2000,
    players: [
      { accountId: 1, nickname: 'Me', team: 1, tankId: 10 },
      { accountId: 2, nickname: 'Foe', team: 2, tankId: 11, clanTag: 'ABC' },
    ],
  };
  const roster = A12.rosterView(entry, {
    1: { battles: 100, wins: 62, avgDamage: 1800 },
    2: { battles: 50, wins: 20, avgDamage: 900 },
  });
  assert.strictEqual(roster.teams[0].avgWinrate, 62);
  assert.strictEqual(roster.teams[1].players[0].apiWinrate, 40);
  assert.strictEqual(roster.teams[1].players[0].clanTag, 'ABC');
  const noApi = A12.rosterView(entry, {});
  assert.strictEqual(noApi.teams[0].avgWinrate, null);
});

test('хитлог честный: perOpponent null, без выдуманного времени', () => {
  const h = A12.hitlogView({ damage: 2000, shots: 10, hits: 8, penetrations: 6, frags: 2 });
  assert.strictEqual(h.perOpponent, null);
  assert.ok(h.note.includes('не хранится'));
});

test('сессия/стрики/тильт/фазы/рекорды/история — известные значения', () => {
  const battles = [
    { win: true, damage: 2000, xp: 900, frags: 2, ts: new Date(2026, 11, 11, 20).getTime() },
    { win: false, damage: 500, xp: 300, frags: 0, ts: new Date(2026, 11, 11, 21).getTime() },
    { win: false, damage: 700, xp: 400, frags: 1, ts: new Date(2026, 11, 12, 20).getTime() },
    { win: false, damage: 3000, xp: 1200, frags: 4, ts: new Date(2026, 11, 12, 21).getTime() },
  ];
  const st = A12.streaksTilt(battles);
  assert.deepStrictEqual([st.kind, st.n, st.bestWin, st.bestLoss, st.tilt], ['L', 3, 1, 3, true]);
  assert.deepStrictEqual(A12.sessionRecords(battles), {
    maxDamage: 3000,
    maxXp: 1200,
    maxFrags: 4,
  });
  const days = A12.historyByDays(battles);
  assert.strictEqual(days[0].date, '2026-12-12');
  assert.strictEqual(days[0].winrate, 0);
  assert.strictEqual(days[1].avgDamage, 1250);
  const phases = A12.sessionPhases(battles, 2);
  assert.strictEqual(phases[0].winrate, 50);
  assert.strictEqual(phases[1].avgDamage, 1850);
  const summary = A12.sessionSummary({ battles: 4, wins: 1, avgDamage: 1550 }, battles);
  assert.strictEqual(summary.winrate, 25);
  assert.strictEqual(summary.droppedCapture, null);
});

test('автосброс в настраиваемый час и архив отдельно от счётчика', () => {
  const session = {
    accountId: 42,
    startedAt: new Date(2026, 11, 11, 23, 0).toISOString(),
    battles: 10,
    wins: 6,
    avgDamage: 1900,
  };
  const now = new Date(2026, 11, 12, 7, 0).getTime();
  assert.strictEqual(A12.autoResetDue({ sessionAutoResetHour: 6 }, session, now), true);
  assert.strictEqual(A12.autoResetDue({ sessionAutoResetHour: 8 }, session, now), false);
  const arch = A12.archiveSession([], session, [{ win: true }], now);
  assert.strictEqual(arch.archived, true);
  assert.strictEqual(arch.archive[0].winrate, 60);
  assert.strictEqual(
    A12.sessionVsPrevious(arch.archive, {
      battles: 10,
      wins: 7,
      winrate: 70,
      avgDamage: 2000,
      accountId: 42,
    }).winrateDelta,
    10,
  );
});

test('танки сессии vs карьера, клан, пресеты попапа', () => {
  const rows = A12.sessionTanksVsCareer(
    [{ tankId: 1, name: 'ИС-7', battles: 10, winrate: 70, avgDamage: 2200 }],
    [{ tankId: 1, battles: 500, winrate: 60, avgDamage: 1900 }],
  );
  assert.strictEqual(rows[0].winrateDelta, 10);
  assert.strictEqual(rows[0].avgDamageDelta, 300);
  assert.strictEqual(A12.clanTagView({ replayClanTag: 'ABC' }).source, 'реплей');
  assert.strictEqual(A12.clanTagView({}).tag, null);
  assert.strictEqual(A12.popupPresetById('record').template, 'record');
  assert.strictEqual(A12.popupPresetById('мусор').id, 'standard');
});

test('OCR медалей, прогноз, панель противника, комбинированный', () => {
  const medals = A12.classifyMedalsOcr('Медаль Колобанова и Воин', null);
  assert.deepStrictEqual(medals.medals, ['medalKolobanov', 'warrior']);
  const fc = A12.forecastBattle({ tankId: 1, name: 'ИС-7', battles: 100, avgDamage: 1900 }, [
    { tankId: 1, assisted: 300 },
    { tankId: 1, assisted: 500 },
  ]);
  assert.strictEqual(fc.expectedDamage, 1900);
  assert.strictEqual(fc.expectedAssisted, 400);
  assert.strictEqual(A12.forecastBattle({ battles: 5, avgDamage: 1000 }, []).available, false);
  const panel = A12.enemyPanel(
    { nickname: 'Foe', tankId: 2 },
    { reload: 9.5, viewRange: 260, penetration: 250, armor: { hull: 120, turret: 240 }, hp: 2400 },
  );
  assert.strictEqual(panel.armorTurret, 240);
  assert.strictEqual(panel.penetration, 250);
  const comb = A12.combinedTracker([
    { ts: 1, damage: 2000, assisted: 300, blocked: 400, tankName: 'ИС-7' },
    { ts: 2, damage: 1000, assisted: 100, blocked: 100 },
  ]);
  assert.strictEqual(comb.avgCombined, 1950);
  assert.ok(comb.note.includes('не существует'));
});

test('watcher: нет папки — честный статус; реальная папка — watching и stop', () => {
  const watcher = A12.createReplayWatcher({ fs, log: () => {}, onFiles: () => {} });
  assert.strictEqual(watcher.start('').state, 'no-dir');
  assert.strictEqual(watcher.start('/nonexistent-blitz-replays-xyz').state, 'missing');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-a12-'));
  try {
    assert.strictEqual(watcher.start(dir).state, 'watching');
    assert.strictEqual(watcher.stop().state, 'off');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a12State + self-check производных', () => {
  const state = A12.a12State({
    settings: {},
    session: { battles: 4, wins: 3, avgDamage: 1500, damage: 6000 },
    sessionBattles: [{ win: true, damage: 2000, ts: 1000 }],
    replayFeed: [{ ts: 2000, damage: 2000, assisted: 300, blocked: 400, players: [] }],
    sessionStartedAt: 0,
  });
  assert.strictEqual(state.summary.winrate, 75);
  // AO16: реплей 1 из 4 боёв сессии — сумма сессии не выдумывается:
  // combined сессии null, combined последнего боя честно 2700.
  assert.strictEqual(state.counters.session.combined, null);
  assert.strictEqual(state.counters.last.combined, 2700);
  assert.deepStrictEqual(A12.selfCheckA12(state), { ok: true, problems: [] });
});

test('AO50: вечно меняющийся файл получает failed по лимиту замеров, не висит pending', async () => {
  let tick = 0;
  const mockFs = {
    existsSync: () => true,
    watch: () => ({ close() {}, on() {} }),
    readdirSync: () => ['c.wotbreplay'],
    statSync: () => {
      tick += 1;
      return { size: 100 + tick, mtimeMs: tick };
    },
  };
  const w = A12.createReplayWatcher({
    fs: mockFs,
    debounceMs: 1,
    stableMs: 5,
    batchMs: 1,
    retryMs: 5,
    maxAttempts: 3,
    log: () => {},
    onFiles: async () => ({ failed: [] }),
  });
  w.start('/d');
  try {
    const deadline = Date.now() + 5000;
    while (!w.status().failedFiles.length && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.strictEqual(w.status().failedFiles.length, 1);
    assert.strictEqual(w.status().pending, 0);
  } finally {
    w.stop();
  }
});
