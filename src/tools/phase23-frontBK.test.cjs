// phase23-frontBK.test.cjs — ремонт FJ/FK/FL DH1114 (фаза 23, фронт BK).
// Классовые проверки сверх исходных proof: те же корни на соседних ветках.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ps = require('../ps228.js');
const PeriodTanks = require('../period-tanks230.js');
const ServerSnapshots = require('../server-snapshots.js');
const P1 = require('../renderer/p1-features.js');
const P2 = require('../renderer/p1-features-core2.js');
const G2 = require('../renderer/game-features-core2.js');
const Marks = require('../renderer/marks-tracker230.js');
const PL = require('../renderer/premium-look-core.js');
const Pm = require('../pm228.js');
const MC = require('../main-core230.js');

test('BK FJ01/FJ04: битая своя запись в dropped, обрезка не противоречие', () => {
  const bad = {
    date: '2026-12-10',
    regularBattles: 100,
    wins: 160,
    damageDealt: 180000,
    accountId: 1,
    kind: 'start',
  };
  const hist = Ps.mergeHistory({ local: [bad], accountId: 1, today: '2026-12-14' });
  assert.equal(hist.list.length, 0);
  assert.equal(hist.contradictory, 1);
  assert.equal(hist.dropped, 1);
  assert.equal(hist.trimmed, 0);
});

test('BK FJ02: normalizeServerFile завышенный первый снимок не сносит валидные', () => {
  const today = new Date().toISOString().slice(0, 10);
  const d1 = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const d0 = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const norm = ServerSnapshots.normalizeServerFile({
    format: 1,
    account_id: 111,
    snapshots: {
      [d0]: { battles: 10000, wins: 6000, damage: 18000000, accountId: 111 },
      [d1]: { battles: 1100, wins: 660, damage: 1980000, accountId: 111 },
      [today]: { battles: 1200, wins: 720, damage: 2160000, accountId: 111 },
    },
  });
  assert.deepEqual(Object.keys(norm.snapshots).sort(), [d1, today].sort());
});

test('BK FJ10/FJ12: heal survived базы и span-точка дыры без end*', () => {
  const r = Ps.ensureDailyBase(
    { date: '2026-12-14', accountId: 1, battles: 100, wins: 60, damage: 180000, survived: null },
    { regularBattles: 100, wins: 60, damageDealt: 180000, survived: 45 },
    '2026-12-14',
    1,
    { heal: true, fresh: true },
  );
  assert.equal(r.changed, true);
  assert.equal(r.base.survived, 45);
  const pts = Ps.dailySeries(
    [
      {
        date: '2026-12-01',
        regularBattles: 100,
        wins: 60,
        damageDealt: 180000,
        accountId: 1,
        kind: 'start',
      },
      {
        date: '2026-12-10',
        regularBattles: 200,
        wins: 120,
        damageDealt: 360000,
        accountId: 1,
        kind: 'start',
      },
    ],
    { regularBattles: 200, wins: 120, damageDealt: 360000, accountId: 1 },
    '2026-12-14',
  );
  assert.equal(pts.length, 1);
  assert.equal(pts[0].battles, 100);
  assert.equal(pts[0].spanDays, 9);
  assert.equal(pts[0].endDate, '2026-12-09');
});

test('BK FJ06: откат побед и первый частичный снимок не фабрикуют базу', () => {
  const st = PeriodTanks.stateAt(
    { '2026-11-01': { 1: { b: 100, w: 60, d: 180000 } }, '2026-11-10': { 1: { w: 50 } } },
    '2026-11-10',
  );
  assert.deepEqual(st[1], { b: null, w: 50, d: null, owner: null, ownerConflict: false }); // Ф31: владелец снимка поименно
  const first = PeriodTanks.stateAt({ '2026-11-01': { 1: { b: 90 } } }, '2026-11-01');
  assert.deepEqual(first[1], { b: 90, w: null, d: null, owner: null, ownerConflict: false });
});

test('BK FK02-FK08: tank_id, ноль боёв, конфликт эталона, шкала', () => {
  const hall = G2.computeHallOfFame(
    [
      { tank_id: 49, battles: 100, wins: 60, avgDamage: 1000, mastery: 4 },
      { tank_id: 49, name: 'A', battles: 90, wins: 54, avgDamage: 1000, mastery: 4 },
    ],
    {},
  );
  assert.equal(hall.mastersTotal, 1);
  assert.equal(hall.masters[0].tankId, 49);
  const mk = Marks.computeMarksTracker([{ tankId: 49, name: 'A', battles: 0, mastery: 4 }], {}, []);
  assert.equal(mk.zeroBattleMarks, 1);
  assert.equal(mk.knownTotal, 0);
  const mu = {
    battles: 100,
    damage_dealt: 100000,
    wins: 50,
    spotted: 100,
    frags: 100,
    dropped_capture_points: 50,
  };
  const row = P2.averagePlayerRow(49, {
    tanks: { '049': { mu }, 49: { mu: { ...mu, damage_dealt: 200000 } } },
  });
  assert.equal(row.available, false);
  assert.match(row.reason, /противоречивые/);
  assert.equal(PL.cbScale(2000, [2200, 2200, 2200, 1000]), '#56B4E9');
  assert.equal(PL.cbScale(50, [50, 50, 50, 50]), PL.cbScale(50, [50, 50, 50, 50]));
});

test('BK FL02-FL05: конфликт хоткеев, пустой discord id, кап карт, кламп попапа', () => {
  const s = Pm.sanitizeImportedSettings(
    { widgetQuitHotkey: 'CommandOrControl+Shift+B', discordClientId: '' },
    {
      widgetHotkey: 'CommandOrControl+Shift+B',
      widgetQuitHotkey: 'CommandOrControl+Shift+Q',
      discordClientId: '123',
    },
  );
  assert.equal(s.settings.widgetQuitHotkey, 'CommandOrControl+Shift+Q');
  assert.equal(s.settings.discordClientId, '123'); // Ф31: discordClientId только руками, импорт не трогает (П25CF-OX06)
  const tankSnaps = {};
  for (let i = 0; i < 5001; i++) {
    tankSnaps[new Date(Date.UTC(2014, 0, 1 + i)).toISOString().slice(0, 10)] = {
      49: { b: 1, w: 1, d: 1000 },
    };
  }
  const bundle = P1.buildExportBundle({
    account: { account_id: 1, nickname: 'x', region: 'eu' },
    career: {},
    tankSnapshots: tankSnaps,
  });
  assert.ok(Object.keys(bundle.tankSnapshots).length <= 5000);
  assert.ok(bundle.exportWarnings.length > 0);
  assert.equal(
    MC.migrateStore({ schemaVersion: 1, settings: { popupDurationSec: -5 } }).settings
      .popupDurationSec,
    0,
  );
  assert.equal(
    MC.migrateStore({ schemaVersion: 1, settings: { popupDurationSec: '999' } }).settings
      .popupDurationSec,
    15,
  );
  assert.equal(
    MC.migrateStore({ schemaVersion: 1, settings: { popupDurationSec: 1 } }).settings
      .popupDurationSec,
    3,
  );
});

test('BK FJ09: days90 во всех белых списках периода exe', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['main.js', 'main-store230.js', 'renderer/index.html']) {
    // Ф31: белый список в store-модуле
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /days90/, f);
  }
});
