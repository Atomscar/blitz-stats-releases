// tier-xi230.test.cjs — UP-H2/ADD-H3-230: XI без выдуманных ТТХ.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../tier-xi230.js');

test('UP-H2: 9 танков XI, Black Rock — Tank Campaigns, Sierra Picada', () => {
  assert.equal(M.TIER_XI_TANKS.length, 9);
  assert.equal(M.TIER_XI_TANKS.find((t) => t.name === 'Black Rock').obtain, 'tank-campaigns');
  assert.deepEqual([...M.NEW_MAPS], ['Sierra Picada']);
  assert.equal(M.isTierXi({ tier: 11 }), true);
  assert.equal(M.isTierXi({ name: 'Black Rock' }), true);
  assert.equal(M.isTierXi({ tier: 10, name: 'ИС-7' }), false);
});

test('UP-H2: синтетический XI без средних — везде «—», без null-дыр', () => {
  const row = M.tierXiRow({ name: 'Black Rock', wn8: 3000, mastery: 4, gunMarks: 3 }, {});
  assert.equal(row.wn8, '—');
  assert.equal(row.mastery, '—');
  assert.equal(row.gunMarks, '—');
  assert.equal(row.mechanic, '—');
  assert.equal(row.abilities, '—');
  assert.equal(row.chosenAbility, '—');
  assert.equal(row.obtain, 'Tank Campaigns');
  assert.match(row.specsLabel, /предварительно.*не официальные/);
  for (const v of Object.values(row)) assert.notEqual(v, null);
  for (const v of Object.values(row)) assert.notEqual(v, undefined);
});

test('UP-H2: доверенные средние и официальный источник открывают цифры', () => {
  const row = M.tierXiRow(
    { name: 'KR-1', wn8: 2100, mastery: 2, abilities: ['A', 'B', 'C', 'D'], chosenAbility: 'B' },
    { trustedAverages: true, official: true, gameVersion: '2.0' },
  );
  assert.equal(row.wn8, 2100);
  assert.deepEqual(row.abilities, ['A', 'B', 'C']);
  assert.equal(row.chosenAbility, 'B');
  assert.equal(row.armorVersion, '2.0');
  // Выбранная способность не из списка не выдумывается.
  assert.equal(
    M.tierXiRow({ name: 'KR-1', abilities: ['A'], chosenAbility: 'Z' }, {}).chosenAbility,
    '—',
  );
});

test('ADD-H3: прогресс только из API/реплея, иначе «—»', () => {
  assert.equal(M.campaignProgress({ current: 5, target: 10 }).percent, '—');
  assert.equal(M.campaignProgress({ source: 'community', current: 5, target: 10 }).label, '—');
  const api = M.campaignProgress({ source: 'api', current: 1, target: 3 });
  assert.equal(api.label, '1 / 3');
  assert.equal(api.percent, 33.3);
  assert.equal(M.campaignProgress({ source: 'replay', current: 99, target: 10 }).percent, 990); // DH2304-AQ9: выше цели — честный процент
});

test('UP-H2: 6 Jan 2027 будущее — день выхода не закрыт', () => {
  const r = M.update20Readiness({ today: '2026-12-13' });
  assert.equal(r.released, false);
  assert.match(r.status, /не закрыт/);
  assert.ok(r.checklist.some((c) => /Sierra Picada/.test(c)));
  assert.ok(r.checklist.some((c) => /клиент игры не модифицировать/.test(c)));
});

test('DEL-H2/паритет: один контроль на экран, подписи честные', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  for (const id of [
    'btnSaveKey',
    'btnSaveKeyLogin',
    'btnCheckKey',
    'btnCheckKeyLogin',
    'btnSearchClan',
  ]) {
    assert.equal((index.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, id);
  }
  // 1094: архив старых версий подписан для en/uk честно по факту
  // переводов: без перевода — только русский, частично — поименно.
  assert.match(index, /Older versions are shown in Russian only\./);
  assert.match(index, /Older versions without an English translation are shown in Russian/);
  const readme = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8');
  assert.match(readme, /Игры и рейтинги.*только на сайте/);
  assert.match(readme, /Лаборатория\/калькуляторы[\s\S]{0,40}только в приложении/);
});
