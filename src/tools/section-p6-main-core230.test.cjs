// section-p6-main-core230.test.cjs — 2.3.0, headroom-распил:
// section-p6-main.js 599->545 (sanitizeMedals дословно в ядре),
// API createP6 и порядок ключей прежние, golden p6State/медалей
// идентичен до/после. Регистрация ядра перед родителем.
// Запуск: node --test tools/section-p6-main-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../section-p6-main-core230.js');
const { createP6 } = require('../section-p6-main.js');

test('sanitizeMedals: известные значения белого списка', () => {
  assert.deepEqual(Object.keys(Core), ['sanitizeMedals']);
  assert.equal(Core.sanitizeMedals(null), null);
  assert.equal(Core.sanitizeMedals([]), null);
  const out = Core.sanitizeMedals({
    available: true,
    total: 10,
    owned: 3,
    got: 3,
    missing: 7,
    pct: 30,
    filter: 'owned',
    rows: [
      {
        id: 'warrior',
        name: 'Воин',
        image: 'https://example.com/m.png',
        order: 1,
        count: 5,
        owned: true,
        rarity: 12.5,
        progress: { current: 5, target: 10, remaining: 5 },
        junk: 'drop-me',
      },
      { id: 7, image: 'javascript:alert(1)', count: -1, owned: 'yes' },
      null,
    ],
    allRows: [],
    nextGoal: null,
    rarityNote: 'редкая',
  });
  assert.equal(out.available, true);
  assert.equal(out.filter, 'owned');
  assert.equal(out.rows.length, 2);
  assert.equal(out.rows[0].name, 'Воин');
  assert.equal(out.rows[0].junk, undefined);
  assert.deepEqual(out.rows[0].progress, { current: 5, target: 10, remaining: 5 });
  assert.equal(out.rows[1].id, null);
  assert.equal(out.rows[1].image, null);
  assert.equal(out.rows[1].count, null);
  assert.equal(out.rows[1].owned, false);
});

test('createP6: API/порядок прежние, p6State отдаёт медали ядра', () => {
  const store = {
    account: { nickname: 'Player_1', account_id: 42, region: 'eu' },
    career: {},
    topTanks: [],
    battleHistory: [],
    ocrEconomy: [],
    medalsFull: {
      accountId: 42,
      region: 'eu',
      collection: { available: true, total: 1, rows: [{ id: 'a', name: 'A' }] },
    },
  };
  const p6 = createP6({
    log: () => {},
    getStore: () => store,
    historyChartData: () => ({ days: [] }),
    gameDayStr: () => '2026-12-01',
    SectionP6: {
      calendarModel: () => null,
      recapModel: (x) => ({ medals: x.medals }),
      economyModel: () => null,
    },
  });
  assert.deepEqual(Object.keys(p6), [
    'enrichCompare',
    'p6State',
    'askGatewayCoach',
    'attachContextMenu',
    'runMenuItem', // фаза31: экспорт используется продуктом
    'registerIpc',
  ]);
  assert.equal(p6.p6State(null).medals.rows[0].name, 'A');
});

test('регистрация: ядро перед родителем, оба ≤560, catch 0/0/0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.build.files.indexOf('section-p6-main-core230.js') >= 0 &&
      pkg.build.files.indexOf('section-p6-main-core230.js') <
        pkg.build.files.indexOf('section-p6-main.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('section-p6-main-core230.js') >= 0 &&
      ordering.indexOf('section-p6-main-core230.js') < ordering.indexOf('section-p6-main.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'section-p6-main-core230.js',") >= 0);
  assert.ok(
    startup.indexOf("'section-p6-main-core230.js',") < startup.indexOf("'section-p6-main.js',"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-p6-main-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['section-p6-main.js', 'section-p6-main-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 560), f + ' = ' + lines);
  }
});
