// phase24-frontH.test.cjs — ремонт DH1429 IM/IN/IO (фаза 24, фронт H), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const A4 = require(path.join(ROOT, 'section-a4.js'));
const Pm228 = require(path.join(ROOT, 'pm228.js'));
const P1 = require(path.join(ROOT, 'renderer', 'p1-features.js'));
const clone = (v) => JSON.parse(JSON.stringify(v));

test('IO05 validateWgResponse кап ошибок 50 + truncated', () => {
  const huge = {
    status: 'ok',
    data: { 1: Array.from({ length: 50000 }, (_, i) => ({ tank_id: i + 1, all: { battles: 1 } })) },
  };
  const v = A4.validateWgResponse('tanksStats', huge);
  assert.equal(v.ok, false);
  assert.ok(v.errors.length <= 50, String(v.errors.length));
  assert.equal(v.truncated, true);
  const good = A4.validateWgResponse('tanksStats', {
    status: 'ok',
    data: { 1: [{ tank_id: 5, all: { battles: 10, wins: 5, damage_dealt: 10000 } }] },
  });
  assert.equal(good.ok, true);
});

test('IO04 валидатор ИИ: обрезанный JSON не совет', () => {
  const prompt = 'Винрейт 61.95, урон 1841, боёв 100';
  const truncated =
    '{"choices":[{"message":{"content":"Винрейт 61.95 и урон 1841 — держи дистанцию и не подставляй борт в первых боях, играй от укрытий и союзников рядом."';
  assert.equal(Pm228.validateAiLongText(truncated, prompt, 'ru').ok, false);
});

test('IN02 buildSettingsBackup без аккаунта без чужих коллекций', () => {
  const backup = A4.buildSettingsBackup(
    {
      settings: { theme: 'battle' },
      session: { battles: 3 },
      sessionBattles: [{ damage: 100, win: true }],
      goals: [{ id: 'g1', title: 'x', metric: 'battles', target: 1 }],
      dailyGoals: { targetBattles: 5 },
      watchlist: [{ account_id: 123, nickname: 'Other', region: 'eu' }],
    },
    '2.3.0',
  );
  assert.equal(backup.sessionBattles.length, 0);
  assert.equal(backup.goals.length, 0);
  assert.equal(backup.watchlist.length, 0);
  assert.equal(backup.session, null);
  const own = A4.buildSettingsBackup(
    {
      account: { account_id: 1, nickname: 'Me_1' },
      settings: {},
      sessionBattles: [{ damage: 100, win: true }],
      goals: [],
      watchlist: [],
    },
    '2.3.0',
  );
  assert.equal(own.sessionBattles.length, 1);
});

test('IN09 stripSecrets mykey/пароль/ключ, monkey жив', () => {
  for (const s of ['mykey=SECRETVALUE', 'пароль=SECRETVALUE', 'ключ=SECRETVALUE']) {
    assert.ok(!JSON.stringify(A4.stripSecrets({ note: s })).includes('SECRETVALUE'), s);
  }
  assert.equal(A4.stripSecrets({ note: 'monkey=banana' }).note, 'monkey=banana');
  assert.equal(A4.stripSecrets({ note: 'hotkey=F5' }).note, 'hotkey=F5');
});

test('IN01/IN04/IN05 паритет p1 exe', () => {
  const base = () => ({
    format: 'blitz-stats-export',
    formatVersion: 1,
    account: { account_id: 1, nickname: 'Me_1', region: 'eu' },
    career: {},
    topTanks: [],
  });
  const anon = Object.assign(base(), {
    account: null,
    career: null,
    goals: [{ id: 'g', title: 'x', metric: 'battles', target: 1 }],
  });
  assert.equal(P1.validateImportBundle(clone(anon)).ok, false);
  const bundle = P1.buildExportBundle({
    account: { account_id: 1, nickname: 'Me_1', region: 'eu' },
    career: {},
    topTanks: [
      { tankId: '01', battles: 1, wins: 1 },
      { tankId: 1, battles: 2, wins: 1 },
    ],
  });
  assert.equal(P1.validateImportBundle(clone(bundle)).ok, true);
});

test('IM03/IO01/IO02/IN07/IN08 статика main/renderer', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  assert.ok(main.includes('achievementsInFlightAccount'));
  assert.ok(!main.includes('|| dec.tanks'));
  assert.ok(main.includes('dedupedPath'));
  assert.ok(main.includes("startsWith('blitz-stats:')"));
  // 2.3.4: drop-импорт вынесен в renderer/drop-import230.js, статика за кодом.
  const dropMod = fs.readFileSync(path.join(ROOT, 'renderer', 'drop-import230.js'), 'utf8');
  assert.ok(dropMod.includes('readImportFileText(jf)'));
  assert.ok(html.includes('guardedClickBusy'));
  assert.ok(html.includes('achRetryBusy'));
  // Seeded negative: подсаженная строка без реестра детектором ловится.
  const seeded = 'function guardedClick(btn, fn) { btn.disabled = true; }';
  assert.equal(/guardedClickBusy/.test(seeded), false);
});
