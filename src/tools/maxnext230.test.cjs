// maxnext230.test.cjs — MAX-next (2.3.0): MAXF E2/E3 срез state,
// MAXC2 Electron freshness, DEL-H1/H2 дубли, ПLEARN1/2/7, UP-H3, ADD-H1.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Slice = require('../state-slice230.js');
const PeriodTanks = require('../period-tanks230.js');
const Gates = require('./maxnext-gates230.cjs');
const Ledger = require('./defect-ledger230.cjs');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));

test('MAXF: widget/widget-settings получают срез, main — полный, unknown — пустой', () => {
  const full = {
    career: { winrate: 60 },
    session: { battles: 3 },
    settings: { widgetOpacity: 0.9, hasApiKey: true, discordClientId: 'x' },
    diagnostics: {},
    license: {},
    aiSettings: {},
    watchlist: [],
    clan: {},
    replay: {},
    v230: {},
    topTanks: [],
    vehicles: {
      rows: [{ tankId: 7, name: 'IS-7', battles: 10, wins: 6, winrate: 60, damage: 20000 }],
    },
  };
  for (const kind of ['widget', 'widget-settings']) {
    const s = Slice.sliceStateForWindow(full, kind);
    for (const k of [
      'diagnostics',
      'license',
      'aiSettings',
      'watchlist',
      'clan',
      'replay',
      'v230',
      'vehicles',
    ]) {
      assert.equal(k in s, false, kind + ' не должен получать ' + k);
    }
    assert.equal(s.settings.widgetOpacity, 0.9);
    assert.equal('hasApiKey' in s.settings, false);
    assert.equal('discordClientId' in s.settings, false);
    assert.equal(s.topTanks[0].name, 'IS-7');
    assert.equal(s.topTanks[0].damageTotal, 20000);
  }
  assert.equal(Slice.sliceStateForWindow(full, 'main'), full);
  assert.deepEqual(Slice.sliceStateForWindow(full, 'unknown'), {});
  assert.match(main, /sliceStateForWindow\(s, 'widget'\)/);
  assert.match(main, /sliceStateForWindow\(s, 'widget-settings'\)/);
  assert.match(main, /sliceStateForWindow\(getState\(\), kind\)/);
  assert.ok(pkg.build.files.includes('state-slice230.js'));
});

test('MAXC2: Electron freshness — текущий зелёный, старый/протухшая таблица красные', () => {
  const ver = pkg.devDependencies.electron;
  assert.equal(Gates.electronFreshness(ver, Gates.ELECTRON_TABLE, '2026-12-13').ok, true);
  const old = Gates.electronFreshness('35.0.0', Gates.ELECTRON_TABLE, '2026-12-13');
  assert.equal(old.ok, false);
  assert.match(old.action, /обнов/i);
  const stale = Gates.electronFreshness(ver, Gates.ELECTRON_TABLE, '2027-06-01');
  assert.equal(stale.ok, false);
  assert.match(stale.action, /таблиц/i);
  assert.match(fs.readFileSync(path.join(__dirname, 'gates.cjs'), 'utf8'), /electron-freshness/);
});

test('DEL-H1/H2: дубль-id только классифицированные ветки, welcome свои обработчики', () => {
  assert.equal((index.match(/id="btnWidget"/g) || []).length, 1);
  assert.deepEqual(Gates.auditDuplicateIds(index).unclassified, []);
  assert.deepEqual(
    Gates.auditDuplicateIds('<button id="x">a</button><button id="x">b</button>').unclassified,
    ['x'],
  );
  assert.ok(index.includes('id="btnSaveKeyLogin"') && index.includes("case 'btnSaveKey'"));
  // KX29-230 контроль: неквотированные/разнесённые дубли по-прежнему
  // красные, JS-объявления id в скрипте — не дубль-id, третья копия
  // классифицированного id — снова неклассифицированный дубль.
  assert.deepEqual(Gates.auditDuplicateIds('<div id=y></div><span id=y></span>').unclassified, [
    'y',
  ]);
  assert.deepEqual(
    Gates.auditDuplicateIds('<div id = \'z\'></div><span id= "z"></span>').unclassified,
    ['z'],
  );
  assert.deepEqual(
    Gates.auditDuplicateIds(
      '<script>function a(){const id = Number(x);}function b(){const id = Number(y);' +
        'const id2 = t.foo;let id3 = r && r.id;}</script>',
    ).duplicates,
    [],
  );
  assert.deepEqual(
    Gates.auditDuplicateIds(
      '<button id="btnCheckUpd">a</button><button id="btnCheckUpd">b</button>' +
        '<button id="btnCheckUpd">c</button>',
    ).unclassified,
    ['btnCheckUpd'],
  );
});

test('ПLEARN1/2/7: fingerprint, метрики ledger, anti-gaming ratchet', () => {
  const a = Ledger.defectFingerprint({ module: 'm', fn: 'f', cls: 'defect', input: 'id=123 "x"' });
  const b = Ledger.defectFingerprint({ module: 'm', fn: 'f', cls: 'defect', input: 'id=999 "y"' });
  assert.equal(a, b);
  const m = Ledger.ledgerMetrics({
    defects: [
      { id: 'A', cls: 'defect', fingerprint: a },
      { id: 'B', cls: 'duplicate-of', fingerprint: a },
      { id: 'C', cls: 'proof-bug', fingerprint: 'z' },
      { id: 'D', cls: 'defect', fingerprint: 'y', reopened: true, badFix: true },
    ],
  });
  assert.equal(m.uniqueDefects, 2);
  assert.equal(m.rejectionRatio, 0.5);
  assert.equal(m.reopenRate, 0.5);
  assert.equal(Ledger.ledgerMetrics({ defects: [] }).rejectionRatio, null);
  const bad = Gates.antiGamingCheck({
    baselineBefore: { 'main.js': 100 },
    baselineAfter: { 'main.js': 120 },
    thresholdsBefore: { escape: 0.05 },
    thresholdsAfter: { escape: 0.1 },
    snapshotsChanged: ['s.json'],
    snapshotReason: '',
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.length >= 3);
  assert.equal(
    Gates.antiGamingCheck({
      baselineBefore: { 'main.js': 100 },
      baselineAfter: { 'main.js': 90 },
      factNow: { 'main.js': 90 },
      snapshotsChanged: ['s.json'],
      snapshotReason: 'причина обновления снапшота названа',
    }).ok,
    true,
  );
});

test('UP-H3: per-tank периоды по снимкам, малая выборка — WR null', () => {
  const snaps = {
    '2026-09-01': { 7: { b: 100, w: 60, d: 200000 }, 8: { b: 50, w: 20, d: 50000 } },
    '2026-11-13': { 7: { b: 130, w: 78, d: 260000 } },
  };
  const cur = [
    { tankId: 7, name: 'IS-7', battles: 140, wins: 84, damageTotal: 294000 },
    { tankId: 8, name: 'E 75', battles: 52, wins: 21, damageTotal: 57200 },
  ];
  const [p30] = PeriodTanks.perTankPeriods(snaps, cur, [30], '2026-12-13');
  const is7 = p30.rows.find((r) => r.tankId === 7);
  assert.deepEqual([is7.battles, is7.winrate, is7.avgDamage], [10, 60, 3400]);
  assert.equal(p30.rows.find((r) => r.tankId === 8).winrate, null);
  assert.ok(pkg.build.files.includes('period-tanks230.js'));
  assert.match(index, /Танки за период/);
});

test('ADD-H1: карты/режимы с avgDamage и порогом, Sierra Picada по имени', () => {
  assert.match(index, /rpMaps[\s\S]{0,400}avgDamage/);
  assert.match(index, /винрейт — от 3 боёв/);
  const RP = require('../replay-parser.js');
  assert.equal(RP.mapName(null, 'sierra_picada'), 'Sierra Picada');
});
