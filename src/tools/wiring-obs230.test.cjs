// wiring-obs230.test.cjs — 2.3.0, распил порция 10:
// wiring230.js (805->501): строки сессии/алерты/cleanLastBattle/
// OBS-жизненный цикл/ротация токена/applySettings вынесены дословно
// в wiring-obs230.js (352) ради ratchet ≤600. Известные значения
// (golden снят до распила и совпал после), API wiring230 прежний,
// instance-методы === функциям фабрики, регистрация в упаковке.
// Запуск: node --test tools/wiring-obs230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const N = require('../wiring-obs230.js');
const Wiring = require('../wiring230.js');
const WiringDiag = require('../wiring-diag230.js');
const START = 1765570000000;

function mkStore() {
  return {
    schemaVersion: 3,
    settings: { nickname: 'Player', obsOverlayEnabled: false, obsPort: 17321 },
    account: { account_id: 42, nickname: 'Player' },
    session: { startedAt: START },
    career: { avgDamage: 1800, updatedAt: START },
    sessionBattles: [
      { win: false, damage: 500, tank: 'ИС-7', at: START - 1000 },
      { win: true, damage: 1000, frags: 1, tank: 'ИС-7', at: START + 1000 },
      { win: true, damage: 1500, frags: 2, tank: 'ИС-7', at: START + 2000 },
      { win: true, damage: 2500, frags: 2, tank: 'ИС-7', at: START + 3000 },
      { win: true, damage: 900, frags: 0, tank: 'E 75' },
    ],
    replayFeed: [
      { win: true, damage: 2500, frags: 2, tankName: 'ИС-7', ts: START + 3000 },
      { win: true, damage: 1500, frags: 2, tankName: 'ИС-7', ts: START + 2000 },
      { win: true, damage: 1000, frags: 1, tankName: 'ИС-7', ts: START + 1000 },
    ],
    lastBattle: {
      win: true,
      tankName: 'ИС-7',
      damage: 2500,
      frags: 2,
      xp: 1200,
      at: START + 3000,
      junk: 'x'.repeat(200),
    },
    lastGoodDataAt: START,
  };
}
function mkObs(store, extra) {
  return N.createObsWiring230(
    Object.assign(
      {
        getStore: () => store,
        saveStore: () => {},
        sessionStats: () => ({ battles: 4, wins: 4, winrate: 100, avgDamage: 1475 }),
        store: () => store,
        settings: () => store.settings,
        setSetting: (k, v) => {
          store.settings[k] = v;
          return store.settings[k] === v;
        },
        log: () => {},
      },
      extra || {},
    ),
  );
}

test('распил: строки сессии и алерты — известные значения', () => {
  const store = mkStore();
  const o = mkObs(store);
  // Бой до старта сессии отрезан, строка без времени остаётся.
  assert.deepEqual(
    o.sessionRows().map((r) => r.damage),
    [1000, 1500, 2500, 900],
  );
  const alerts = o.alerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].type, 'winstreak');
  assert.equal(alerts[0].value, 4);
  assert.equal(alerts[0].title, 'Серия побед: 4 подряд!');
  // Нет sessionBattles — реплеи сессии в хронологическом порядке.
  const store2 = mkStore();
  store2.sessionBattles = [];
  const o2 = mkObs(store2);
  assert.deepEqual(
    o2.sessionRows().map((r) => r.damage),
    [1000, 1500, 2500],
  );
  assert.deepEqual(
    o2.alerts().map((a) => [a.type, a.value]),
    [
      ['record', 2500],
      ['winstreak', 3],
    ],
  );
  // Нет старта сессии — тренерской «сессии» из старых реплеев нет.
  const store3 = mkStore();
  store3.session = {};
  store3.sessionBattles = [];
  assert.deepEqual(mkObs(store3).sessionRows(), []);
  assert.deepEqual(mkObs(store3).alerts(), []);
});

test('распил: cleanLastBattle/dataAgeMs/obsState — известные значения', () => {
  const store = mkStore();
  const o = mkObs(store);
  assert.deepEqual(o.cleanLastBattle(store.lastBattle), {
    win: true,
    tankName: 'ИС-7',
    damage: 2500,
    frags: 2,
    xp: 1200,
    at: START + 3000,
  });
  assert.equal(o.cleanLastBattle(null), null);
  assert.deepEqual(o.cleanLastBattle({ damage: Number.NaN, tank: 'y'.repeat(200) }), {
    damage: null,
    tank: 'y'.repeat(128),
  });
  assert.equal(o.dataAgeMs(store), START);
  assert.ok(Number.isNaN(o.dataAgeMs({})));
  const st = o.obsState();
  assert.equal(st.nickname, 'Player');
  assert.deepEqual(st.session, {
    battles: 4,
    wins: 4,
    winrate: 100,
    avgDamage: 1475,
    // MAXR2-V05: epoch-старт сессии в OBS отдаётся ISO-строкой,
    // как и реальный store (session.startedAt — ISO), не числом.
    startedAt: new Date(START).toISOString(),
  });
  assert.equal(st.updatedAt, '2025-12-12T20:06:40.000Z');
  assert.equal(st.stale, true); // данные 2025 года — честно stale
  assert.deepEqual(o.obsStatus(), {
    enabled: false,
    running: false,
    port: null,
    url: null,
    error: null,
  });
});

test('распил: applySettings/syncObs/rotateToken — известные значения', async () => {
  const store = mkStore();
  const o = mkObs(store);
  assert.deepEqual(await o.syncObs(), {
    enabled: false,
    running: false,
    port: null,
    url: null,
    error: null,
  });
  assert.deepEqual(o.applySettings(null), { ok: false, rejected: ['settings'] });
  assert.deepEqual(
    o.applySettings({
      obsOverlayEnabled: 'yes',
      obsPort: 0,
      updateDeferDuringGame: 1,
      updateMeteredConnection: 'x',
      obsTokenRotate: 'y',
    }),
    {
      ok: false,
      rejected: [
        'obsOverlayEnabled',
        'obsPort',
        'updateDeferDuringGame',
        'updateMeteredConnection',
        'obsTokenRotate',
      ],
    },
  );
  assert.deepEqual(
    o.applySettings({
      obsPort: 18099,
      updateDeferDuringGame: false,
      updateMeteredConnection: true,
    }),
    { ok: true, rejected: [] },
  );
  assert.equal(store.settings.obsPort, 18099);
  assert.equal(store.settings.updateDeferDuringGame, false);
  assert.equal(store.settings.updateMeteredConnection, true);
  const rot = await o.rotateToken();
  assert.deepEqual(rot, { enabled: false, running: false, port: null, url: null, error: null });
  assert.equal(typeof store.settings.obsToken, 'string');
  assert.equal(store.settings.obsToken.length, 48);
  // Битый store через публичный API: честный отказ, не throw/ok:true.
  const wBad = Wiring.createWiring230({ getStore: () => null });
  assert.deepEqual(wBad.applySettings({ obsPort: 18099 }), { ok: false, rejected: ['store'] });
  await assert.rejects(() => wBad.rotateToken(), /хранилище недоступно/);
  // Frozen settings: запись не врёт ok.
  const store4 = mkStore();
  Object.freeze(store4.settings);
  const wFrozen = Wiring.createWiring230({ getStore: () => store4, sessionStats: () => ({}) });
  assert.deepEqual(wFrozen.applySettings({ obsPort: 18100, updateDeferDuringGame: false }), {
    ok: false,
    rejected: ['obsPort', 'updateDeferDuringGame'],
  });
});

test('распил: API wiring230 прежний, instance-методы === фабрике', () => {
  assert.deepEqual(Object.keys(Wiring).sort(), ['createWiring230', 'rolloutStateFromFlagsRaw']);
  assert.equal(Wiring.rolloutStateFromFlagsRaw, WiringDiag.rolloutStateFromFlagsRaw);
  const obsPath = require.resolve('../wiring-obs230.js');
  const wiringPath = require.resolve('../wiring230.js');
  const obsMod = require.cache[obsPath];
  const wiringMod = require.cache[wiringPath];
  const sentinel = {
    sessionRows: () => [],
    alerts: () => ['a'],
    obsStatus: () => ({}),
    syncObs: async () => ({}),
    rotateToken: async () => ({}),
    applySettings: () => ({ ok: true }),
  };
  try {
    obsMod.exports = { createObsWiring230: () => sentinel };
    delete require.cache[wiringPath];
    const Fresh = require('../wiring230.js');
    const w = Fresh.createWiring230({ getStore: () => ({ settings: {} }) });
    assert.equal(w.alerts, sentinel.alerts);
    assert.equal(w.obsStatus, sentinel.obsStatus);
    assert.equal(w.syncObs, sentinel.syncObs);
    assert.equal(w.rotateToken, sentinel.rotateToken);
    assert.equal(w.applySettings, sentinel.applySettings);
    assert.deepEqual(Object.keys(w).sort(), [
      'alerts',
      'applySettings',
      'autoUpdateGate',
      'battleCard',
      'diagAiStoreState',
      'diagExtra',
      'noteDiagnostics',
      'obsStatus',
      'observe',
      'payload',
      'recordSelfHeal',
      'registerCardIpc',
      'releaseDeferredUpdate',
      'rotateToken',
      'sessionStateOnly', // фаза31: экспорт используется продуктом
      'syncObs',
      'updatePlan',
    ]);
  } finally {
    obsMod.exports = N;
    require.cache[wiringPath] = wiringMod;
  }
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('wiring-obs230.js'), true);
  assert.ok(pkg.build.files.indexOf('wiring-obs230.js') < pkg.build.files.indexOf('wiring230.js'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('wiring-obs230.js'), true);
  assert.ok(ordering.indexOf('wiring-obs230.js') < ordering.indexOf('wiring230.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'wiring-obs230.js'"), true);
  assert.ok(startup.indexOf("'wiring-obs230.js'") < startup.indexOf("'wiring230.js'"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['wiring-obs230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('wiring230.js' in ratchet.grandfathered) || ratchet.grandfathered['wiring230.js'] > 600,
    'grandfathered только для >600: wiring230.js',
  ); // фаза32: cap в baseline
  for (const f of ['wiring230.js', 'wiring-obs230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});
