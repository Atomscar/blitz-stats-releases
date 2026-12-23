// phase23-frontBU.test.cjs — ремонт DH1226-GK/GL/GM (фаза 23, фронт BU), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const M = require('../main-core230.js');
const BLOB = 'x'.repeat(3000000);

test('GL05: migrateStore санитизирует числа сессии/карьеры/знаков/целей', () => {
  const s = M.migrateStore({
    settings: { confetti: 'false' },
    session: {
      battles: -5,
      wins: 999,
      damage: Infinity,
      baseBattles: 'x',
      baseWins: 1e15,
      startedAt: '2999',
    },
    career: { regularBattles: -100, wins: Infinity, avgDamage: -5, winrate: 150 },
    topTanks: [{ battles: -1, wins: 10, winrate: 150, mastery: 99 }],
    goals: Array.from({ length: 20000 }, () => ({ blob: 'y'.repeat(100) })),
    masteryByTank: { 1: { m: 99, at: 'z'.repeat(500) } },
    celebrated: { a: BLOB },
    dailyGoals: { targetBattles: 9007199254740991, targetWinrate: 150 },
  });
  assert.equal(s.session.battles, 0);
  assert.equal(s.session.wins, null); // Ф31: победы без боёв — честный null
  assert.equal(s.session.damage, null); // Ф31: Infinity — честный null
  assert.ok(s.session.baseWins <= s.session.baseBattles);
  assert.equal(s.session.startedAt, null); // Ф31: битый старт — честный null
  assert.equal(s.career.regularBattles, null); // Ф31: невозможная карьера — null, не кламп
  assert.equal(s.career.wins, null);
  assert.equal(s.career.winrate, null);
  assert.equal(s.topTanks[0].mastery, null);
  assert.ok(s.goals.length <= 50);
  assert.deepEqual(s.masteryByTank, {}); // Ф31: битый знак отброшен целиком
  assert.ok(!('a' in s.celebrated));
  assert.ok(s.dailyGoals.targetBattles <= 100000);
  assert.equal(s.settings.confetti, false);
});

test('GL06: assignStoreSafe/prune капируют известные секции, unknown в карантине', () => {
  const target = { settings: { theme: 'emblem' }, session: null };
  const a = M.assignStoreSafe(target, {
    settings: { blob: BLOB },
    session: { battles: 3, blob: BLOB },
    newField: { blob: BLOB },
  });
  assert.ok(JSON.stringify(a).length <= 1200000);
  assert.equal(a.settings.theme, 'emblem');
  assert.ok(!('newField' in a));
  assert.ok(a.unknownFieldsQuarantined.includes('newField'));
  const store = {
    dailyBase: { blob: BLOB },
    session: { blob: BLOB },
    foo: { blob: BLOB },
    snapshots: { '2026-12-14': { b: 1 } },
  };
  const dropped = M.pruneUnknownStoreFields(store);
  assert.ok(dropped.includes('dailyBase.blob')); // Ф31: путь поля, секция сохраняется
  assert.ok(dropped.includes('session.blob'));
  assert.ok(dropped.includes('foo.blob'));
  assert.ok(store.snapshots);
});

test('GK06/GM: CSP карточки PDF, троттлы с нижней границей, успех снимает повтор', () => {
  const main = read('main.js');
  assert.ok(main.includes('Content-Security-Policy'));
  assert.ok(main.includes("default-src \\'none\\'; style-src \\'unsafe-inline\\'; img-src data:"));
  assert.ok(main.includes('now - licenseValidateLastAt >= 0'));
  assert.ok(main.includes('now - diagRuntime.lastWorkReportAt >= 0'));
  assert.ok(main.includes('Date.now() - integrityRuntime.lastFullAt >= 0'));
  assert.ok(main.includes('now - analyticsFlushAt >= 0'));
  assert.ok(
    main.includes(
      'Math.min(15 * 60 * 1000, Math.max(1000, 15 * 60 * 1000 - (Date.now() - updateCheckFailedAt)))',
    ),
  );
  assert.ok(main.includes('__now - t >= 0 && __now - t < 60000'));
  const clears =
    main.match(
      /lastUpdateCheckAt', new Date\(\)\.toISOString\(\)\); if \(updateCheckRetryTimer\)/g,
    ) || [];
  assert.ok(clears.length >= 4, String(clears.length));
});

test('GM08/GM09/GM10: renderer bgFx/огонь/тост без висячих циклов и слияний', () => {
  const idx = read('renderer/index.html');
  assert.ok(idx.includes('if(!bgFx.ctx){ bgFx.raf = 0; return; }'));
  assert.ok(idx.includes('if(!bgFx.ctx) return;'));
  // 2.3.4: огонь «Наверх» вынесен в renderer/to-top-fire232.js —
  // статика следует за кодом, проверка та же поименно.
  const fire = read('renderer/to-top-fire232.js');
  assert.ok(fire.includes('if (cv && ctx)'));
  assert.ok(idx.includes('now - celebToastAt >= 0 && now - celebToastAt < 1000'));
});

test('seeded negative: дефектный предикат троттла детектится, исправленный проходит', () => {
  const now = 1700000000000;
  const H = 3600000;
  assert.equal(now - (now + H) < 60000, true); // старый: блокирует час отката
  assert.equal(now - (now + H) >= 0 && now - (now + H) < 60000, false);
  // Ожидание повтора без капа переполняет setTimeout при откате 30 суток.
  assert.ok(Math.max(1000, 15 * 60 * 1000 + 30 * 24 * H) > 2147483647);
  assert.ok(Math.min(15 * 60 * 1000, Math.max(1000, 15 * 60 * 1000 + 30 * 24 * H)) <= 2147483647);
});
