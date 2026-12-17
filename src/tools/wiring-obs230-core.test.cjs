// wiring-obs230-core.test.cjs — 2.3.0, headroom-распил:
// wiring-obs230.js 597->521 (cleanLastBattle/dataAgeMs/
// sessionRows/alerts дословно в ядре), API родителя и порядок
// ключей прежние, golden идентичен до/после. Регистрация ядра
// перед родителем, catch-baseline {0,0,0}.
// Запуск: node --test tools/wiring-obs230-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../wiring-obs230-core.js');
const N = require('../wiring-obs230.js');
const START = 1765570000000;

function mkStore() {
  return {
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
function mkObs(store) {
  return N.createObsWiring230({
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
  });
}

test('ядро: известные значения строк/алертов/cleanLastBattle/dataAgeMs', () => {
  assert.deepEqual(Object.keys(Core), ['createObsRows230']);
  const store = mkStore();
  const rows = Core.createObsRows230({ store: () => store });
  assert.deepEqual(Object.keys(rows), ['sessionRows', 'alerts', 'cleanLastBattle', 'dataAgeMs']);
  assert.deepEqual(
    rows.sessionRows().map((r) => r.damage),
    [1000, 1500, 2500, 900],
  );
  const alerts = rows.alerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].type, 'winstreak');
  assert.equal(alerts[0].value, 4);
  assert.deepEqual(rows.cleanLastBattle(store.lastBattle), {
    win: true,
    tankName: 'ИС-7',
    damage: 2500,
    frags: 2,
    xp: 1200,
    at: START + 3000,
  });
  assert.equal(rows.cleanLastBattle(null), null);
  assert.equal(rows.dataAgeMs(store), START);
  assert.ok(Number.isNaN(rows.dataAgeMs({})));
  const store2 = mkStore();
  store2.sessionBattles = [];
  assert.deepEqual(
    Core.createObsRows230({ store: () => store2 })
      .sessionRows()
      .map((r) => r.damage),
    [1000, 1500, 2500],
  );
});

test('родитель: API/порядок ключей прежние, методы — из ядра (===)', () => {
  assert.deepEqual(Object.keys(N), ['createObsWiring230']);
  const o = mkObs(mkStore());
  assert.deepEqual(Object.keys(o), [
    'sessionRows',
    'alerts',
    'cleanLastBattle',
    'dataAgeMs',
    'obsState',
    'obsStatus',
    'syncObs',
    'rotateToken',
    'applySettings',
  ]);
  const corePath = require.resolve('../wiring-obs230-core.js');
  const parentPath = require.resolve('../wiring-obs230.js');
  const coreMod = require.cache[corePath];
  const parentMod = require.cache[parentPath];
  const sentinel = {
    sessionRows: () => [],
    alerts: () => ['a'],
    cleanLastBattle: () => null,
    dataAgeMs: () => 7,
  };
  try {
    coreMod.exports = { createObsRows230: () => sentinel };
    delete require.cache[parentPath];
    const Fresh = require('../wiring-obs230.js');
    const store = mkStore();
    const w = Fresh.createObsWiring230({
      store: () => store,
      settings: () => store.settings,
      setSetting: () => true,
      log: () => {},
    });
    assert.equal(w.sessionRows, sentinel.sessionRows);
    assert.equal(w.alerts, sentinel.alerts);
    assert.equal(w.cleanLastBattle, sentinel.cleanLastBattle);
    assert.equal(w.dataAgeMs, sentinel.dataAgeMs);
  } finally {
    coreMod.exports = Core;
    require.cache[parentPath] = parentMod;
  }
});

test('регистрация: ядро перед родителем, оба ≤560, catch 0/0/0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.build.files.indexOf('wiring-obs230-core.js') >= 0 &&
      pkg.build.files.indexOf('wiring-obs230-core.js') <
        pkg.build.files.indexOf('wiring-obs230.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('wiring-obs230-core.js') >= 0 &&
      ordering.indexOf('wiring-obs230-core.js') < ordering.indexOf('wiring-obs230.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'wiring-obs230-core.js',") >= 0);
  assert.ok(startup.indexOf("'wiring-obs230-core.js',") < startup.indexOf("'wiring-obs230.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['wiring-obs230-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['wiring-obs230.js', 'wiring-obs230-core.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 560), f + ' = ' + lines);
  }
});
