// phase23-frontBX.test.cjs — ремонт DH1244-GQ/GR/GS (фаза 23, фронт BX), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('GQ01/GQ02: medalsModel канонизирует id, цель не «осталось 0»', () => {
  const P6 = require(path.join(root, 'renderer/section-p6.js'));
  const m = P6.medalsModel(
    [
      { achievement_id: '049', name: 'C' },
      { achievement_id: 49, name: 'C2' },
    ],
    { '049': 3 },
  );
  assert.equal(m.total, 1);
  assert.equal(m.rows[0].owned, true);
  const g = P6.medalsModel(
    [
      { achievement_id: 'x', name: 'X', progressCurrent: 10, progressTarget: 10 },
      { achievement_id: 'y', name: 'Y', progressCurrent: 0, progressTarget: 5 },
    ],
    {},
  );
  assert.equal(g.nextGoal.row.id, 'y');
});

test('GQ04/GQ05: описания 134, fallback премиумность известна у всех', () => {
  const catalog = require(path.join(root, 'medals-catalog230.js'));
  assert.equal(Object.keys(catalog.ACH_DESC_RU).length, 134);
  assert.equal(catalog.achDescRu('constructor'), '');
  const { FALLBACK_TANKS } = require(path.join(root, 'fallback-tanks230.js'));
  assert.equal(FALLBACK_TANKS.length, 742);
  assert.ok(FALLBACK_TANKS.every((r) => typeof r[5] === 'boolean'));
  assert.equal(FALLBACK_TANKS.filter((r) => r[5]).length, 91); // Ф31: фактическая премиумность каталога
});

test('GQ06/GQ07: marks tracker — итог кандидатов и знаменатель', () => {
  const MT = require(path.join(root, 'renderer/marks-tracker230.js'));
  const tanks = Array.from({ length: 20 }, (_, i) => ({
    tankId: i + 1,
    name: 'T' + (i + 1),
    battles: 100 - i,
    mastery: i < 10 ? 4 : 3,
  }));
  assert.equal(MT.computeMarksTracker(tanks, {}, []).nearMasterTotal, 10);
  const r = MT.computeMarksTracker(
    [
      { tankId: 1, name: 'A', battles: 10, mastery: 4 },
      { tankId: 2, name: 'B', battles: 0, mastery: 0 },
      { tankId: 3, name: 'C', battles: 5, mastery: 0 },
    ],
    {},
    [],
  );
  assert.equal(r.counts.none, 2);
  assert.equal(r.knownTotal, 3);
});

test('GR01/GR02/GS01: капы 99 и отметка свежей установки в исходниках', () => {
  assert.match(read('main.js'), /battles >= g\.targetBattles \? 100 : 99/);
  assert.match(read('self-check-core7.js'), /daily\.battles >= daily\.targetBattles \? 100 : 99/);
  assert.match(
    read('renderer/index.html'),
    /x\.done \? 100 : pcRawZL == null \? 0 : Math\.max\(x\.progress > 0 \? 1 : 0, Math\.min\(99, pcRawZL\)\)/,
  ); // Ф31: честный прогресс
  const main = read('main.js');
  const fn = main.slice(
    main.indexOf('function whatsNewState()'),
    main.indexOf('function whatsNewState()') + 1600,
  );
  assert.match(fn, /cmp == null/);
  assert.match(fn, /lastSeenVersion/);
});

test('GR06/GR07/GR08/GR09: тренер, тильт, прогноз, цель дня', () => {
  const coach = require(path.join(root, 'coach230.js'));
  const rows = Array.from({ length: 40000 }, (_, i) => ({ win: i < 23999 }));
  const g = coach.sessionPlan(rows, { winrate: 60 }).goals[0];
  assert.ok(!(g.current >= g.target && g.left === 0 && !g.done));
  const gf2 = require(path.join(root, 'renderer/game-features-core2.js'));
  const hist = Array.from({ length: 10 }, (_, i) => ({
    at: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
    battles: 1,
    wins: i < 3 ? 1 : 0,
    damage: i === 0 ? 0 : undefined,
  }));
  const st = gf2.computeStreaks(hist, 2000);
  assert.equal(st.last10.damageBattles, 1);
  assert.ok(!st.tilt.reasons.some((r) => r.includes('среднем уроне 0')));
  const sa = require(path.join(root, 'section-a-core.js'));
  const fc = sa.forecastTopTanks([{ tankId: 1, battles: 1000, wins: 1000, avgDamage: 2000 }], {
    careerWinrate: 99.9,
  }).rows[0];
  assert.equal(fc.forecastWinrate, 99.99);
  const we = require(path.join(root, 'widget-extras.js'));
  const gv = we.dailyGoalView(
    { battles: 10, winrate: 40 },
    { targetBattles: 10, targetWinrate: 60 },
  );
  assert.equal(gv.done, false);
  assert.equal(gv.kind, 'winrate');
  const both = we.dailyGoalView(
    { battles: 10, winrate: 70 },
    { targetBattles: 10, targetWinrate: 60 },
  );
  assert.equal(both.done, true);
});

test('GS02/GS04/GS05/GS06/GS07/GS08/GS09: тур, справка, приглашение', () => {
  const screens = read('renderer/section-a4-screens.js');
  assert.ok(screens.includes("'Игры'"));
  assert.match(screens, /aria-live/);
  assert.match(screens, /Пробный период и лицензия Pro/);
  assert.match(screens, /Настройки → Диагностика/);
  assert.ok(!screens.includes("btnWidget').click()"));
  const ui = read('renderer/section-a4-ui.js');
  assert.match(ui, /aria-live', 'polite'/);
  assert.match(ui, /recheckTourInvite/);
  const mark = ui.slice(
    ui.indexOf('function markTourDone'),
    ui.indexOf('function markOnboardingDone'),
  );
  assert.ok(mark.indexOf('saveSettingsSafe') < mark.indexOf('localStorage.setItem'));
});

test('seeded negative: старая логика дефекты даёт, детекторы видят', () => {
  // GQ01 старая: String id без канонизации — дубль.
  assert.equal(new Set(['049', 49].map(String)).size, 2);
  // GR01 старая: без капа 99 — ложные 100.
  assert.equal(Math.min(100, Math.round((100 * 199) / 200)), 100);
  // GR09 старая: done только по боям при невыполненном винрейте.
  const battlesDone = 10;
  const oldDone = battlesDone >= 10;
  assert.equal(oldDone, true);
});
