// wiring230-core.test.cjs — 2.3.0, headroom-распил:
// wiring230.js 593->473 (healthView/noteDiagnostics +
// KNOWN_CHECK_IDS дословно в ядре), API родителя и порядок
// ключей прежние, golden идентичен до/после. Регистрация ядра
// перед родителем, catch-baseline {0,0,0}, baseline не поднят.
// Запуск: node --test tools/wiring230-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../wiring230-core.js');
const N = require('../wiring230.js');

function mkStore() {
  return {
    settings: { nickname: 'Player', obsOverlayEnabled: false },
    account: { account_id: 42, nickname: 'Player' },
    session: { startedAt: 1765570000000 },
    career: { avgDamage: 1800 },
    sessionBattles: [],
    replayFeed: [],
    schemaVersion: 3,
    healthHistory230: [],
    selfHealAttempts: {},
  };
}
function mkCore(store, saves) {
  return Core.createWiringHealth230({
    store: () => store,
    rawStore: () => store,
    log: () => {},
    deps: {
      saveStore: () => {
        saves.count++;
      },
    },
  });
}

test('ядро: известные значения healthView/noteDiagnostics', () => {
  assert.deepEqual(Object.keys(Core), ['createWiringHealth230']);
  const store = mkStore();
  const saves = { count: 0 };
  const h = mkCore(store, saves);
  assert.deepEqual(Object.keys(h), ['healthView', 'noteDiagnostics']);
  // AU30: дубль cache ok+fail — побеждает fail, self-heal rebuild-cache.
  const view = h.healthView([
    { id: 'cache', status: 'ok' },
    { id: 'cache', status: 'fail' },
    { id: 'store', status: 'ok' },
  ]);
  assert.equal(view.selfHeal.action, 'rebuild-cache');
  assert.deepEqual(view.storeShape, { ok: true, errors: [] });
  // GM16: неизвестный id с fail при прочих ok — give-up, не «всё здорово».
  assert.equal(h.healthView([{ id: 'bogus', status: 'fail' }]).selfHeal.action, 'give-up');
  assert.equal(h.healthView([]).selfHeal.action, 'none');
  assert.equal(h.healthView(null).selfHeal.action, 'none');
  // noteDiagnostics: worst из самих проверок, unknown не пишется.
  assert.equal(
    h.noteDiagnostics({
      checks: [
        { id: 'cache', status: 'ok' },
        { id: 'ai', status: 'warn' },
        { id: 'bogus', status: 'fail' },
      ],
    }),
    true,
  );
  assert.equal(store.healthHistory230.length, 1);
  assert.equal(store.healthHistory230[0].status, 'warn');
  assert.deepEqual(store.healthHistory230[0].checks, { cache: 'ok', ai: 'warn' });
  assert.match(store.healthHistory230[0].day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(saves.count, 1);
  assert.equal(h.noteDiagnostics({ checks: [] }), false);
  assert.equal(h.noteDiagnostics(null), false);
  assert.equal(saves.count, 1);
});

test('родитель: API/порядок ключей прежние, методы — из ядра (===)', () => {
  assert.deepEqual(Object.keys(N), ['createWiring230', 'rolloutStateFromFlagsRaw']);
  const store = mkStore();
  const w = N.createWiring230({ getStore: () => store, saveStore: () => {}, log: () => {} });
  assert.deepEqual(Object.keys(w), [
    'autoUpdateGate',
    'releaseDeferredUpdate',
    'recordSelfHeal',
    'diagAiStoreState',
    'payload',
    'registerCardIpc',
    'diagExtra',
    'sessionStateOnly', // фаза31: экспорт используется продуктом
    'applySettings',
    'rotateToken',
    'syncObs',
    'obsStatus',
    'observe',
    'noteDiagnostics',
    'updatePlan',
    'alerts',
    'battleCard',
  ]);
  const corePath = require.resolve('../wiring230-core.js');
  const parentPath = require.resolve('../wiring230.js');
  const coreMod = require.cache[corePath];
  const parentMod = require.cache[parentPath];
  const marker = { marker: true };
  const sentinel = {
    healthView: () => marker,
    noteDiagnostics: () => 'sentinel-note',
  };
  try {
    coreMod.exports = { createWiringHealth230: () => sentinel };
    delete require.cache[parentPath];
    const Fresh = require('../wiring230.js');
    const fw = Fresh.createWiring230({
      getStore: () => mkStore(),
      saveStore: () => {},
      log: () => {},
    });
    assert.equal(fw.noteDiagnostics, sentinel.noteDiagnostics);
    assert.equal(fw.diagExtra([]).health230, marker);
  } finally {
    coreMod.exports = Core;
    require.cache[parentPath] = parentMod;
  }
});

test('регистрация: ядро перед родителем, оба ≤560, catch 0/0/0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.build.files.indexOf('wiring230-core.js') >= 0 &&
      pkg.build.files.indexOf('wiring230-core.js') < pkg.build.files.indexOf('wiring230.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('wiring230-core.js') >= 0 &&
      ordering.indexOf('wiring230-core.js') < ordering.indexOf('wiring230.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'wiring230-core.js',") >= 0);
  assert.ok(startup.indexOf("'wiring230-core.js',") < startup.indexOf("'wiring230.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['wiring230-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['wiring230.js', 'wiring230-core.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 560), f + ' = ' + lines);
  }
});
