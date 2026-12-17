// phase24-frontAX.test.cjs — фаза 24 фронт AX (DH1729 LS/LT/LU):
// графики/кольца, экспорт/импорт, производительность долгой работы.
// Seeded negative внутри: детекторы различают исправное и сломанное.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const EXE = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const C = require(path.join(EXE, 'renderer', 'charts228.js'));
const P = require(path.join(EXE, 'renderer', 'p1-features.js'));
const Pw = test.requireNeighbour(path.join(WEB, 'p1-features.js'));
const A = require(path.join(EXE, 'section-a4-core3.js'));
const acc = { account_id: 111, nickname: 'Me', region: 'eu' };
const career = { battles: 10, wins: 6, winrate: 60 };

test('П24AX LS: span в прошлое не укорачивается, точный дубль по-прежнему один', () => {
  const pts = C.normalizePoints(
    [
      {
        date: '2026-12-10',
        startDate: '2026-12-01',
        endDate: '2026-12-10',
        spanDays: 10,
        battles: 100,
        wins: 60,
      },
    ],
    'winrate',
  );
  assert.equal(pts[0].endDate, '2026-12-10');
  assert.equal(pts[0].spanDays, 10);
  const dup = C.normalizePoints(
    [
      { date: '2026-12-01', battles: 2000000, wins: 1000000, avgDamage: 1000 },
      { date: '2026-12-01', battles: 2000000, wins: 1000000, avgDamage: 1000 },
    ],
    'winrate',
  );
  assert.equal(dup.length, 1);
  assert.equal(dup[0].battles, 1000000); // seeded: настоящий дубль не двоится
});

test('П24AX LT: круг экспорт-импорт с капами целей и пустыми разделами', () => {
  const b = P.buildExportBundle({
    account: { ...acc, region: ' EU ' },
    career: {},
    dailyGoals: {},
    topTanks: [],
    goals: [{ id: 'g1', title: '', metric: 'avgDamage', target: 50000 }],
  });
  assert.equal(b.account.region, 'eu');
  assert.equal(b.career, null);
  assert.equal(b.dailyGoals, null);
  assert.equal(b.goals[0].target, 20000);
  assert.ok(b.exportWarnings.length > 0);
  assert.equal(P.validateImportBundle(b).ok, true);
  assert.equal(Pw.validateImportBundle(b).ok, true); // паритет web
});

test('П24AX LT: дедуп keepLast сохраняет порядок новейших, topTanks держит первую', () => {
  const b = P.buildExportBundle({
    account: acc,
    career,
    topTanks: [
      { tankId: 1, battles: 1, wins: 1 },
      { tankId: 1, battles: 9, wins: 9 },
    ],
    replayFeed: [
      { id: 'a', damage: 1 },
      { id: 'b', damage: 2 },
      { id: 'a', damage: 3 },
    ],
  });
  assert.equal(b.topTanks[0].battles, 1);
  assert.deepEqual(
    b.replayFeed.map((r) => r.id + ':' + r.damage),
    ['b:2', 'a:1'], // Ф31: конфликтный дубль — первая запись, порядок не решает
  );
});

test('П24AX LT: чистка секретов — seeded negative, невинные имена живы', () => {
  const out = P.stripBundleSecrets({
    monkey: 'живой',
    hotkey: 'F5',
    keyboard: 'ru',
    'api-key-value': 'FIXTURE',
  });
  assert.equal(out.monkey, 'живой');
  assert.equal(out.hotkey, 'F5');
  assert.equal(out.keyboard, 'ru');
  assert.ok(!JSON.stringify(out).includes('FIXTURE'));
  const outExe = A.stripSecrets({ monkey: 'живой', 'key-value': 'FIXTURE' });
  assert.equal(outExe.monkey, 'живой');
  assert.ok(!JSON.stringify(outExe).includes('FIXTURE'));
  // Длинная строка с намёком на секрет тоже не вешает чистку.
  const t0 = Date.now();
  A.stripSecrets('key ' + 'x'.repeat(40000));
  P.stripBundleSecrets('key ' + 'x'.repeat(40000));
  assert.ok(Date.now() - t0 < 1000, 'чистка длинной строки с hint быстрее 1000 мс');
});

test('П24AX LT: валидатор пакета — seeded negative на валидном пакете', () => {
  const okDoc = {
    format: 'blitz-stats-export',
    formatVersion: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    account: acc,
    career,
    goals: [{ id: 'g-1.x', title: 'T', metric: 'battles', target: 10 }],
    dailyGoals: { targetBattles: 5, targetWinrate: 60 },
    settingsBackup: null,
  };
  assert.equal(P.validateImportBundle(okDoc).ok, true);
  assert.equal(P.validateImportBundle({ ...okDoc, career: {} }).ok, false);
  assert.equal(P.validateImportBundle({ ...okDoc, settingsBackup: { kind: 'x' } }).ok, false);
});

test('П24AX LU: stateSig игнорирует updatedAt, видит знак классности', () => {
  const html = fs.readFileSync(path.join(EXE, 'renderer', 'index.html'), 'utf8');
  const i = html.indexOf('function stateSig(');
  let depth = 0;
  let end = -1;
  for (let k = html.indexOf('{', i); k < html.length; k++) {
    if (html[k] === '{') depth++;
    else if (html[k] === '}' && --depth === 0) {
      end = k;
      break;
    }
  }
  const stateSig = new Function(
    'return (' + html.slice(i, end + 1).replace('function stateSig', 'function') + ')',
  )();
  const base = {
    vehicles: { rows: [{ tankId: 1, battles: 10, mastery: 0 }], updatedAt: '2026-12-01' },
    battleHistory: [{ at: '2026-12-01', wins: 1 }],
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sig0 = stateSig(clone(base));
  const mVol = clone(base);
  mVol.vehicles.updatedAt = '2026-12-02';
  assert.equal(stateSig(mVol), sig0); // волатильное не перерисовывает
  const mMastery = clone(base);
  mMastery.vehicles.rows[0].mastery = 4;
  assert.notEqual(stateSig(mMastery), sig0);
});

test('П24AX LU: heartbeat без Web Locks по-прежнему пишет fallback-lock', () => {
  const webBlitz = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const start = webBlitz.indexOf('function startLeaderHeartbeat()');
  const block =
    'let leaderHeartbeatTimer = null;\n' +
    webBlitz.slice(start, webBlitz.indexOf('try { startLeaderHeartbeat(); }', start)) +
    'startLeaderHeartbeat();'; // Ф31: функция целиком
  let writes = 0;
  let tickFn = null;
  const storage = {
    'blitz-stats-web-leader': JSON.stringify({ id: 'tab-me', at: 1, visible: true }),
  };
  new Function(
    'document,refreshIntervalMs,acquireLeaderLock,bsWl,bsWp,bsWj,bsWd,TAB_ID,setInterval,leaderLockHeld,leaderLocks',
    block,
  )(
    { hidden: false },
    () => 300000,
    () => {},
    () => ({
      getItem: (k) => storage[k] || null,
      setItem: (k, v) => {
        writes++;
        storage[k] = v;
      },
    }),
    (s) => JSON.parse(s),
    (o) => JSON.stringify(o),
    () => Date.now(),
    'tab-me',
    (fn) => {
      tickFn = fn;
    },
    false, // Web Locks лидерство не держит — fallback обязан жить (seeded)
    null, // leaderLocks нет
  );
  tickFn();
  assert.equal(writes, 1);
});
