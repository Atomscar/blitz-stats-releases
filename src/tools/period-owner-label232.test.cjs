'use strict';
// P3 01:24 CET: метка владельца базы периода переживает
// материализацию снимков и очистку хранилища во всех формах,
// которые признаёт страж владельца; чужая база — пустота.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const periodPath = path.join(root, 'period-tanks230.js');
const OWNER_KEYS = [
  'accountId',
  'account_id',
  'ownerAccountId',
  'owner_account_id',
  'region',
  'ownerRegion',
  'owner_region',
];
const TODAY = '2026-12-23';
const BASE_DATE = '2026-11-13'; // 40 дней назад
const current = [
  {
    tankId: 1,
    name: 'A',
    battles: 120,
    wins: 70,
    damageTotal: 140000,
    accountId: 111,
    region: 'eu',
  },
];

function snapsWith(label, dayLevel) {
  const row = { b: 100, w: 50, d: 100000 };
  const day = { 1: row };
  if (dayLevel) Object.assign(day, label);
  else Object.assign(row, label);
  return { [BASE_DATE]: day };
}

test('period-owner-label232: чужая база пуста на прямом и производственном пути, все формы метки', () => {
  if (!fs.existsSync(periodPath)) return; // web: периода по танкам нет, сторожит очистка ниже
  const P = require(periodPath);
  const foreign = [
    { accountId: 222 },
    { account_id: 222 },
    { ownerAccountId: 222 },
    { owner_account_id: 222 },
    { region: 'na' },
    { ownerRegion: 'na' },
    { owner_region: 'na' },
    { account_id: '222', owner_region: 'na' },
  ];
  for (const dayLevel of [false, true]) {
    for (const label of foreign) {
      const snaps = snapsWith(label, dayLevel);
      const direct = P.perTankPeriod(snaps, current, 30, TODAY);
      const [prod] = P.perTankPeriods(snaps, current, [30], TODAY);
      assert.equal(direct.rows.length, 0, `прямой ${JSON.stringify(label)} day=${dayLevel}`);
      assert.equal(
        prod.rows.length,
        0,
        `производственный ${JSON.stringify(label)} day=${dayLevel}`,
      );
    }
    // Своя база в snake_case считается на обоих путях.
    const own = snapsWith({ account_id: 111, owner_region: 'eu' }, dayLevel);
    assert.equal(P.perTankPeriod(own, current, 30, TODAY).rows[0].battles, 20);
    assert.equal(P.perTankPeriods(own, current, [30], TODAY)[0].rows[0].battles, 20);
  }
});

test('period-owner-label232: очистка снимков при загрузке сохраняет метку владельца', () => {
  const storePath = path.join(root, 'main-store230.js');
  if (fs.existsSync(storePath)) {
    const { migrateStore } = require(storePath);
    const day = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    const label = {
      accountId: 222,
      account_id: 222,
      ownerAccountId: 222,
      owner_account_id: 222,
      region: 'na',
      ownerRegion: 'na',
      owner_region: 'na',
    };
    const store = migrateStore({
      schemaVersion: 1,
      settings: {},
      tankSnapshots: {
        [day]: { 1: { b: 100, w: 50, d: 100000, ...label }, ...label },
      },
    });
    const row = store.tankSnapshots[day][1];
    assert.ok(row, 'строка снимка пережила очистку');
    for (const k of OWNER_KEYS) assert.equal(row[k], label[k], `метка ${k} сохранена`);
    return;
  }
  // Web: та же очистка в web-blitz.js обязана называть все формы метки.
  const src = fs.readFileSync(path.join(root, 'web-blitz.js'), 'utf8');
  const at = src.indexOf('const cleanSnapZIS');
  assert.ok(at >= 0, 'cleanSnapZIS найден');
  const seg = src.slice(at, at + 3000);
  for (const k of OWNER_KEYS) assert.ok(seg.includes(k), `web cleanSnapZIS сохраняет ${k}`);
});
