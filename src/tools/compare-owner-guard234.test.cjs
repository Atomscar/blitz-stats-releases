'use strict';
/* П24AA234, QC 24 Dec 2026 06:34 CET (P3): страж владельца в
 * сравнении танков был мёртв — обработчик не звал страж чужой
 * карьеры, владельца аккаунта в параметры не передавал, а источник
 * строк топа срезал владельца, поэтому чужая строка топа при чужой
 * карьере подписывалась «Мой средний урон». Ремонт полным проходом
 * прямых читателей топа с подписью «моё»: perTankStats (сравнение),
 * справочник танков (сыгранные бои) и разбор ИИ по танку гасят топ
 * при чужой/недоказанной карьере, как questData; строка сравнения
 * несёт владельца и танк, обработчик передаёт владельца аккаунта —
 * страж модуля жив вторым рубежом. Тест исполняет настоящий код:
 * функции извлечены из main.js, сравнение — настоящий модуль. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const TankCompare = require(path.join(SRC, 'tank-compare.js'));

function slice(from, to) {
  const a = main.indexOf(from);
  assert.ok(a >= 0, `нет маркера ${from}`);
  const b = main.indexOf(to, a);
  assert.ok(b > a, `нет конца ${to}`);
  return main.slice(a, b);
}

const store = { account: null, career: null, topTanks: [], settings: {} };
const wiring = new Function(
  'store',
  'Pe228',
  'FALLBACK_TANK_META',
  'TankSpecs',
  'aiInFlight',
  [
    slice('function careerOwnerMismatch()', '\nfunction questData'),
    slice('function topTankRowCanon230(', '\nfunction tankNameMap()'),
    slice('function getTankDirectory()', "\nipcMain.handle('get-tank-directory'"),
    slice('async function requestAiTankAnalysis(', '\n// ИИ-МАКС230'),
    'return { careerOwnerMismatch, perTankStats, getTankDirectory, requestAiTankAnalysis };',
  ].join('\n'),
);
let directoryTop = null;
const Pe228 = {
  directoryRows: (_meta, _specs, top) => {
    directoryTop = top;
    return top;
  },
};
const api = wiring(store, Pe228, {}, {}, false);

const TOP = [
  {
    tankId: 49,
    name: 'Танк А',
    battles: 100,
    wins: 60,
    damageTotal: 200000,
    survived: 40,
    xp: 90000,
  },
  {
    tankId: 50,
    name: 'Танк Б',
    battles: 50,
    wins: 20,
    damageTotal: 50000,
    survived: 10,
    xp: 30000,
  },
];
function setState(account, career) {
  store.account = account;
  store.career = career;
  store.topTanks = TOP;
  store.settings = {};
}
const OWN_ACC = { account_id: 111, region: 'eu' };
const OWN_CAREER = { accountId: 111, region: 'eu' };

function myDamage() {
  const cmp = TankCompare.compareTanks(49, 50, {
    statsA: api.perTankStats(49),
    statsB: api.perTankStats(50),
    accountId: store.account ? store.account.account_id : null,
    region: store.account ? store.account.region : null,
  });
  const row = cmp.rows.find((r) => r.key === 'myAvgDamage');
  return [row.a, row.b];
}

test('П24AA234 своя карьера: свои цифры в сравнении, справочнике и разборе ИИ', async () => {
  setState(OWN_ACC, OWN_CAREER);
  assert.equal(api.careerOwnerMismatch(), false);
  assert.deepEqual(myDamage(), [2000, 1000]);
  const stats = api.perTankStats(49);
  assert.equal(stats.accountId, 111, 'строка сравнения несёт владельца');
  assert.equal(stats.region, 'eu');
  assert.equal(stats.tankId, 49, 'строка сравнения несёт танк');
  api.getTankDirectory();
  assert.equal(directoryTop.length, 2, 'справочник видит сыгранные танки');
  const ai = await api.requestAiTankAnalysis(49, false);
  assert.equal(ai.reason, 'disabled', 'свой танк доходит до проверки ИИ, а не «нет данных»');
});

test('П24AA234 чужая карьера: чужие цифры не подписываются моими нигде', async () => {
  const foreign = [
    [{ account_id: 111, region: 'eu' }, { accountId: 222, region: 'eu' }, 'чужой id'],
    [
      { account_id: 111, region: 'eu' },
      { accountId: 111, region: 'na' },
      'тот же id, другой регион',
    ],
    [{ account_id: 111, region: 'eu' }, null, 'карьеры нет'],
    [{ account_id: 111, region: 'eu' }, { accountId: 111 }, 'регион карьеры не доказан'],
    [null, OWN_CAREER, 'аккаунта нет'],
  ];
  for (const [acc, career, label] of foreign) {
    setState(acc, career);
    assert.equal(api.careerOwnerMismatch(), true, label);
    assert.equal(api.perTankStats(49), null, `${label}: источник топа молчит`);
    assert.deepEqual(myDamage(), [null, null], `${label}: «Мой средний урон» пуст`);
    api.getTankDirectory();
    assert.deepEqual(directoryTop, [], `${label}: справочник без чужих боёв`);
    const ai = await api.requestAiTankAnalysis(49, false);
    assert.equal(ai.reason, 'no-tank', `${label}: чужие цифры не уходят в разбор ИИ как мои`);
  }
});

test('П24AA234 страж модуля жив: чужая строка при своём владельце отсекается', () => {
  const cmp = TankCompare.compareTanks(49, 50, {
    statsA: {
      tankId: 49,
      accountId: 222,
      region: 'eu',
      battles: 100,
      wins: 60,
      damage_dealt: 200000,
    },
    statsB: {
      tankId: 50,
      accountId: 111,
      region: 'na',
      battles: 50,
      wins: 20,
      damage_dealt: 50000,
    },
    accountId: 111,
    region: 'eu',
  });
  const row = cmp.rows.find((r) => r.key === 'myAvgDamage');
  assert.deepEqual([row.a, row.b], [null, null]);
});

test('П24AA234 обработчик сравнения передаёт владельца аккаунта в модуль', () => {
  const handler = slice("ipcMain.handle('compare-tanks'", '\n});');
  assert.match(handler, /accountId: store\.account \? store\.account\.account_id : null/);
  assert.match(handler, /region: store\.account \? store\.account\.region : null/);
});
