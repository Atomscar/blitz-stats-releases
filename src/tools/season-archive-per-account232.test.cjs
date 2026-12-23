'use strict';
/* QC 23 Dec 2026 08:41 CET: предел архива сезонов был 24 записи
 * суммарно на все аккаунты — обновление одного аккаунта молча
 * выбрасывало самый старый сезон другого (12+12, у второго
 * оставалось 11), хотя архив по замыслу переживает смену аккаунта
 * туда-обратно. Ремонт: предел 24 на пару «идентификатор и
 * регион» поименно, чужие сезоны обрезка не трогает, открытый
 * сезон не выбрасывается. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');

function closed(accountId, region, n, year0) {
  return Array.from({ length: n }, (_, i) => ({
    scale: 'display',
    accountId,
    region,
    startedAt: `${year0 + i}-01-01T00:00:00.000Z`,
    endedAt: `${year0 + i}-06-01T00:00:00.000Z`,
    peakMm: 5000,
    lastMm: 5000,
  }));
}
const career = (accountId, region) => ({
  accountId,
  region,
  ratedMmRating: 6000,
  ratedBattlesSeason: 10,
  ratedWinsSeason: 6,
});
const NOW = '2026-12-23T07:41:00.000Z';
const count = (list, id, region) =>
  list.filter((e) => e.accountId === id && e.region === region).length;

function assertBehaviour(mod, label) {
  // Проба контроля: 12 закрытых второго + 12 закрытых первого,
  // одно обновление первого открывает его сезон — второй цел.
  const archive = [...closed(222, 'eu', 12, 2000), ...closed(111, 'eu', 12, 2000)];
  const out = mod.updateSeasonArchive(archive, career(111, 'eu'), 111, NOW, 'eu');
  assert.equal(
    count(out.archive, 222, 'eu'),
    12,
    `${label}: сезон второго аккаунта выброшен чужим обновлением`,
  );
  assert.equal(count(out.archive, 111, 'eu'), 13, `${label}: свой открытый сезон не добавлен`);
  // Свой предел работает: 24 своих закрытых + открытие — своих 24,
  // самый старый свой ушёл, чужие 12 целы.
  const full = [...closed(222, 'eu', 12, 2000), ...closed(111, 'eu', 24, 2000)];
  const out2 = mod.updateSeasonArchive(full, career(111, 'eu'), 111, NOW, 'eu');
  assert.equal(count(out2.archive, 111, 'eu'), 24, `${label}: предел на аккаунт не держится`);
  assert.equal(
    count(out2.archive, 222, 'eu'),
    12,
    `${label}: чужие сезоны пострадали от своего предела`,
  );
  assert.ok(
    !out2.archive.some((e) => e.accountId === 111 && e.startedAt.startsWith('2000-')),
    `${label}: выброшен не самый старый свой сезон`,
  );
  // Тот же идентификатор, другой регион — отдельная пара.
  const regions = [...closed(111, 'na', 12, 2000), ...closed(111, 'eu', 12, 2000)];
  const out3 = mod.updateSeasonArchive(regions, career(111, 'eu'), 111, NOW, 'eu');
  assert.equal(count(out3.archive, 111, 'na'), 12, `${label}: сезоны другого региона выброшены`);
  assert.equal(count(out3.archive, 111, 'eu'), 13, `${label}: свой сезон региона не открыт`);
  // Открытый сезон другого аккаунта обрезка не выбрасывает даже
  // при переполнении его пары закрытыми.
  const otherOpen = [
    ...closed(222, 'eu', 24, 2000),
    {
      scale: 'display',
      accountId: 222,
      region: 'eu',
      startedAt: '1999-01-01T00:00:00.000Z',
      endedAt: null,
      peakMm: 5000,
      lastMm: 5000,
    },
    ...closed(111, 'eu', 12, 2000),
  ];
  const out4 = mod.updateSeasonArchive(otherOpen, career(111, 'eu'), 111, NOW, 'eu');
  assert.ok(
    out4.archive.some((e) => e.accountId === 222 && !e.endedAt),
    `${label}: открытый сезон другого аккаунта выброшен`,
  );
  assert.equal(
    count(out4.archive, 222, 'eu'),
    24,
    `${label}: предел пары другого аккаунта не держится`,
  );
}

test('QC 08:41: предел архива сезонов — на пару аккаунт+регион, чужие целы', () => {
  assertBehaviour(require(path.join(SRC, 'section-a-core.js')), 'настольное дерево');
  const mirror = test.mirrorRoot(ROOT);
  if (mirror) assertBehaviour(require(path.join(mirror, 'src', 'section-a-core.js')), 'зеркало');
});

test('QC 08:41: seeded — прежний общий предел чужой сезон выбрасывал', () => {
  // Прежняя логика: keep 24 свежих суммарно.
  const list = [...closed(222, 'eu', 12, 1990), ...closed(111, 'eu', 13, 2000)];
  const keep = new Set(
    [...list].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))).slice(0, 24),
  );
  const trimmed = list.filter((e) => keep.has(e));
  assert.equal(count(trimmed, 222, 'eu'), 11, 'seeded: прежний предел обязан терять чужой сезон');
  // Источник называет предел на пару поименно.
  const src = fs.readFileSync(path.join(SRC, 'section-a-core.js'), 'utf8');
  assert.match(src, /П23SA232 предел 24 — на пару/, 'нет канона предела на пару');
});
