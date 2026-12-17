// phase24-frontAB.test.cjs — owner escape 14 Dec 2026 15:56–15:57 CET
// (фаза 24, фронт AB): смена на второй аккаунт показала Windows-
// уведомление «Тысячник/Ветеран/Легенда ангара/Десять тысяч побед»,
// квесты 9 из 18, «Пятьдесят тысяч» 36103/50000, даты открытия —
// сегодняшний день. Класс: достижение фанфарит только при наблюдённом
// пересечении у текущего аккаунта; первое наблюдение достигнутой
// вехи — тихий baseline. Seeded negative внутри; proof дважды.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Quests = require(path.join(ROOT, 'quests.js'));
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const web = test.readNeighbour(
  path.join(ROOT, '..', '..', 'blitz-stats-web', 'web-ideas-core2.js'),
);

// Карьера второго аккаунта со скриншота владельца: 36 103 боя всего.
const secondCareer = {
  career: { totalBattles: 36103, regularBattles: 30000, wins: 18000 },
  topTanks: [{ tankId: 1, battles: 1500 }],
  sessionBattles: [],
};

test('П24AB второй аккаунт: вехи ветерана — baseline без уведомления и сегодняшней даты', () => {
  const settings = {
    questsUnlocked: { 'battles-100': 'earlier', 'tank-100': 'earlier' },
    questsLegacyClaimedBy: '596244581',
    questsByAccount: {
      596244581: { unlocked: { 'battles-100': 'earlier' }, seeded: true, observed: {} },
    },
  };
  const qr = Quests.accountQuestRecord(settings, 777001, true);
  assert.equal(qr.seeded, false);
  assert.deepEqual(qr.unlocked, {}); // чужое зеркало не переехало
  const plan = Quests.planUnlocks(secondCareer, qr.unlocked, {
    seeded: qr.seeded,
    observed: qr.observed,
  });
  assert.deepEqual(plan.fresh, []);
  for (const id of ['battles-1000', 'battles-10000', 'battles-25000', 'wins-10000']) {
    assert.ok(plan.baseline.includes(id), id + ' в baseline');
  }
  // Основной аккаунт не тронут сменой.
  assert.deepEqual(settings.questsByAccount['596244581'].unlocked, {
    'battles-100': 'earlier',
  });
});

test('П24AB seeded-запись без observed (состояние до ремонта) не фанфарит повторно', () => {
  const plan = Quests.planUnlocks(secondCareer, {}, { seeded: true, observed: {} });
  assert.deepEqual(plan.fresh, []);
  assert.ok(plan.baseline.length >= 8);
});

test('П24AB наблюдённое пересечение — единственное fresh', () => {
  const before = {
    career: { totalBattles: 999, regularBattles: 999, wins: 600 },
    topTanks: [{ tankId: 1, battles: 90 }],
    sessionBattles: [],
  };
  const observed = Quests.observeQuests(before, {}, {});
  const after = {
    career: { totalBattles: 1000, regularBattles: 1000, wins: 601 },
    topTanks: [{ tankId: 1, battles: 90 }],
    sessionBattles: [],
  };
  const plan = Quests.planUnlocks(
    after,
    { 'battles-100': 'earlier' },
    {
      seeded: true,
      observed,
    },
  );
  assert.deepEqual(plan.fresh, ['battles-1000']);
  assert.deepEqual(plan.baseline, []);
});

test('П24AB неполные данные при baseline не делают позднее прибытие fresh', () => {
  const partial = {
    career: { totalBattles: 500, regularBattles: 500, wins: 300 },
    topTanks: [],
    sessionBattles: [],
  };
  const observed = Quests.observeQuests(partial, {}, {});
  assert.equal(observed['tank-1000'], undefined); // топ не загружен — не наблюдалось
  assert.equal(observed['damage-5000'], undefined); // рекордов нет — не наблюдалось
  const full = {
    career: { totalBattles: 36103, regularBattles: 30000, wins: 18000, recordDamage: 7000 },
    topTanks: [{ tankId: 1, battles: 1500 }],
    sessionBattles: [],
  };
  const plan = Quests.planUnlocks(
    full,
    { 'battles-100': 'earlier' },
    {
      seeded: true,
      observed,
    },
  );
  assert.ok(!plan.fresh.includes('tank-1000'));
  assert.ok(!plan.fresh.includes('damage-5000'));
  assert.ok(plan.baseline.includes('tank-1000'));
});

test('П24AB без аккаунта и чужое legacy — пусто, своё legacy без seeded-фанфар', () => {
  const settings = { questsUnlocked: { 'battles-100': 'earlier' } };
  assert.deepEqual(Quests.accountQuestRecord(settings, '', true, 'eu').unlocked, {});
  assert.equal(Quests.accountQuestRecord(settings, null, true, 'eu').rec, null);
  const foreign = Quests.accountQuestRecord(settings, 42, true, 'eu');
  assert.deepEqual(foreign.unlocked, {});
  assert.equal(foreign.seeded, false);
  const ownSettings = {
    questsUnlocked: { 'battles-100': '2026-01-01T00:00:00.000Z' },
    questsLegacyClaimedBy: '42',
  };
  const own = Quests.accountQuestRecord(ownSettings, 42, true, 'eu'); // Ф31: пара ID+регион;
  assert.equal(own.unlocked['battles-100'], '2026-01-01T00:00:00.000Z');
  assert.equal(own.seeded, false);
});

test('П24AB детектор изоляции зелёный на живом дереве, seeded negative поименно', () => {
  assert.deepEqual(Quests.auditQuestIsolation(main, web), []);
  const oldMain =
    'const claimLegacy = !store.settings.questsLegacyClaimedBy; ' +
    'rec = { unlocked: {}, seeded: claimLegacy }; ' +
    "// страж после await setStoreField('career', null);";
  const problems = Quests.auditQuestIsolation(oldMain, '');
  for (const name of [
    'no-per-account-record',
    'legacy-claim-seeded',
    'no-career-owner-guard',
    'no-observed-guard',
    'pending-celebration-no-account',
    'logout-clear-in-comment',
    'web-no-career-owner-guard',
  ]) {
    assert.ok(problems.includes(name), name + ' в ' + problems.join(','));
  }
  // Модуль уже в упаковке — новый require не добавлялся.
  const pkg = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
  assert.ok(pkg.includes('"quests.js"'));
});
