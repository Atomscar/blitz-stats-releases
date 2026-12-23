// ps228-core.test.cjs — 2.3.0, распил порция 25: ps228.js 902->484
// одним новым модулем ps228-core.js (457: даты/очистка снимка/
// слияние дня и истории/обрезка/запись дня/база дня дословно), оба
// ≤600. Известные значения (golden снят до распила и совпал после,
// sha256 идентичен), реэкспорт API ps228 (===, порядок ключей
// прежний), регистрация в упаковке/startup/catch-baseline; запись
// ps228 (baseline 855, факт 902) убрана из grandfathered, baseline
// не поднят. Чистый CJS main, не UMD/renderer и не подпись/ключи —
// index.html и minify SENSITIVE не трогаются.
// Запуск: node --test tools/ps228-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../ps228-core.js');
const Ps = require('../ps228.js');
const Hist = require('../ps228-history232.js'); // распил 2.3.4: разделы аккаунта

const ID = 123456789;
const snap = (date, battles, wins, damage, extra) =>
  Object.assign(
    {
      date,
      regularBattles: battles,
      wins,
      damageDealt: damage,
      accountId: ID,
      kind: 'start',
      source: 'local',
      xp: battles * 500,
    },
    extra || {},
  );

test('реэкспорт из ps228.js — те же ссылки (===), ключи API прежние', () => {
  for (const key of [
    'KEEP_DAYS',
    'validDate',
    'shiftDate',
    'dayDiff',
    'fmtDate',
    'cleanEntry',
    'mergeDay',
    'mergeHistory',
    'pruneList',
    'recordDay',
    'ensureDailyBase',
  ]) {
    assert.equal(Ps[key], Core[key], key);
  }
  assert.deepEqual(Object.keys(Core), [
    'KEEP_DAYS',
    'validDate',
    'shiftDate',
    'dayDiff',
    'fmtDate',
    'counter',
    'cleanEntry',
    'mergeDay',
    'mergeHistory',
    'pruneList',
    'recordDay',
    'ensureDailyBase',
    'insidePeriodBase',
    'rangeEndObserved',
    'serverSnapshotDate',
    'cloneJson',
    'explicitOwner',
    'explicitRegion',
    'ownerCanonPS',
    'regionCanonPS', // фаза31: экспорт используется продуктом
  ]);
  for (const key of [
    'USER_SECTIONS232',
    'rescueUserSections232',
    'HISTORY_SECTIONS232',
    'ACCOUNT_SECTION_FATE232',
    'cleanHistorySections232',
  ]) {
    assert.equal(Ps[key], Hist[key], key);
  }
  assert.deepEqual(Object.keys(Ps), [
    'KEEP_DAYS',
    'validDate',
    'shiftDate',
    'dayDiff',
    'fmtDate',
    'cleanEntry',
    'mergeDay',
    'mergeHistory',
    'pruneList',
    'recordDay',
    'ensureDailyBase',
    'periodDelta',
    'rangeDelta',
    'dailySeries',
    'archiveAccount',
    'USER_SECTIONS232', // П23US232
    'rescueUserSections232', // П23USL232
    'HISTORY_SECTIONS232', // П23HS232 история аккаунтов
    'ACCOUNT_SECTION_FATE232', // П23HS232 судьба разделов канона
    'cleanHistorySections232', // П23HS232 очистка истории
    'restoreAccount',
    'mergeImported',
    'snapshotStatus',
  ]);
});

test('ядро: даты и очистка снимка — известные значения', () => {
  assert.equal(Core.KEEP_DAYS, 400);
  assert.equal(Core.validDate('2024-02-29'), true);
  assert.equal(Core.validDate('2026-02-29'), false);
  assert.equal(Core.shiftDate('2026-12-31', 1), '2027-01-01');
  assert.equal(Core.shiftDate('2026-12-12', '7'), null);
  assert.equal(Core.dayDiff('2026-12-05', '2026-12-12'), 7);
  assert.equal(Core.fmtDate('2026-12-05'), '05.12.2026');
  assert.deepEqual(Core.cleanEntry(snap('2026-12-11', 100, 60, 190000), ID), {
    date: '2026-12-11',
    regularBattles: 100,
    wins: 60,
    losses: null, // Ф31
    damageDealt: 190000,
    winrate: 60,
    avgDamage: 1900,
    accountId: ID,
    source: 'local',
    kind: 'start',
    firstAt: null,
    lastAt: null,
    endBattles: 100,
    endWins: 60,
    endDamage: 190000,
    xp: 50000,
    endXp: 50000,
    // DH0929-DR03: счётчики выживаемости/точности; старый снимок — null.
    survived: null,
    shots: null,
    hits: null,
    endSurvived: null,
    endShots: null,
    endHits: null,
    frags: null,
    endFrags: null,
    endLosses: null,
    tzOffsetMin: null, // Ф31
  });
  assert.equal(Core.cleanEntry(snap('2026-12-11', 100, 101, 190000), ID), null);
  assert.equal(Core.cleanEntry(snap('2026-12-11', 100, 60, 190000, { accountId: 999 }), ID), null);
});

test('ES25-230: firstAt позже lastAt — запись целиком null, даты не фабрикуются', () => {
  // Интервал невозможен, хотя firstAt не из дня снимка (фильтр дня
  // занулил бы его и замаскировал противоречие).
  assert.equal(
    Core.cleanEntry(
      snap('2026-01-01', 10, 5, 10000, {
        firstAt: '2026-06-01T00:00:00Z',
        lastAt: '2026-01-01T00:00:00Z',
      }),
      ID,
    ),
    null,
  );
  // Тот же класс внутри одного дня и с переставленными соседями.
  assert.equal(
    Core.cleanEntry(
      snap('2026-01-01', 10, 5, 10000, {
        firstAt: '2026-01-01T12:00:00Z',
        lastAt: '2026-01-01T11:00:00Z',
      }),
      ID,
    ),
    null,
  );
  // Равный и прямой интервал — факты, сохраняются как есть.
  const eq = Core.cleanEntry(
    snap('2026-01-01', 10, 5, 10000, {
      firstAt: '2026-01-01T10:00:00Z',
      lastAt: '2026-01-01T10:00:00Z',
    }),
    ID,
  );
  assert.equal(eq.firstAt, '2026-01-01T10:00:00.000Z');
  assert.equal(eq.lastAt, '2026-01-01T10:00:00.000Z');
  // Одна метка не из дня без противоречия — null по полю (JV22),
  // запись и вторая метка живут.
  const far = Core.cleanEntry(
    snap('2026-01-01', 10, 5, 10000, {
      firstAt: '2025-06-01T00:00:00Z',
      lastAt: '2026-01-01T10:00:00Z',
    }),
    ID,
  );
  assert.equal(far.firstAt, null);
  assert.equal(far.lastAt, '2026-01-01T10:00:00.000Z');
  // Getter-safe: бросающий firstAt не роняет очистку, flip date
  // читается один раз.
  const evil = snap('2026-01-01', 10, 5, 10000);
  Object.defineProperty(evil, 'firstAt', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(Core.cleanEntry(evil, ID).firstAt, null);
  let reads = 0;
  const flip = snap('2026-01-01', 10, 5, 10000);
  Object.defineProperty(flip, 'date', {
    get() {
      reads++;
      return reads === 1 ? '2026-01-01' : '2026-02-02';
    },
  });
  assert.equal(Core.cleanEntry(flip, ID).date, '2026-01-01');
  assert.equal(reads, 1);
});

test('ядро: слияние истории, запись дня и база дня', () => {
  const merged = Core.mergeHistory({
    local: [
      snap('2026-12-05', 11700, 7100, 21900000),
      snap('2026-12-12', 12000, 7320, 22800000),
      snap('2026-12-01', 1, 1, 1000, { accountId: 999 }),
    ],
    accountId: ID,
    today: '2026-12-12',
  });
  assert.equal(merged.list.length, 2);
  assert.equal(merged.localCount, 2);
  assert.equal(merged.foreign, 1);
  assert.equal(merged.dropped, 0);
  const recorded = Core.recordDay(
    [snap('2026-12-11', 11993, 7313, 22778608)],
    { regularBattles: 12000, wins: 7320, damageDealt: 22800000, xp: 6000000 },
    '2026-12-12',
    ID,
    { nowIso: '2026-12-12T12:00:00Z' },
  );
  assert.deepEqual(
    recorded.map((e) => [e.date, e.regularBattles, e.endBattles]),
    [
      ['2026-12-11', 11993, 11993],
      ['2026-12-12', 12000, 12000],
    ],
  );
  assert.deepEqual(
    Core.ensureDailyBase(
      null,
      { regularBattles: 12000, wins: 7320, damageDealt: 22800000 },
      '2026-12-12',
      ID,
      { fresh: true, nowIso: '2026-12-12T12:00:00Z' },
    ),
    {
      base: {
        date: '2026-12-12',
        region: null, // П24BA-MB02
        accountId: ID,
        battles: 12000,
        wins: 7320,
        losses: null, // Ф31
        damage: 22800000,
        survived: null, // DH0929-DR03
        shots: null,
        hits: null,
        frags: null,
        xp: null, // Ф31
        provisional: false,
        seededAt: '2026-12-12T12:00:00.000Z',
      },
      changed: true,
    },
  );
  // Период родителя на ядре: 7 дней от снимка границы — свои цифры.
  const period = Ps.periodDelta(
    [snap('2026-12-06', 11750, 7130, 22000000), snap('2026-12-12', 12000, 7320, 22800000)],
    {
      accountId: ID,
      regularBattles: 12000,
      wins: 7320,
      damageDealt: 22800000,
      winrate: 61,
      avgDamage: 1900,
    },
    7,
    '2026-12-12',
  );
  assert.equal(period.exact, false); // Ф31: момент начала дня неизвестен
  assert.equal(period.battles, 250);
  assert.equal(period.wins, 190);
  assert.equal(period.damage, 800000);
  assert.equal(period.winrate, 76);
  assert.equal(period.avgDamage, 3200);
});

test('регистрация: core перед родителем, оба ≤600, baseline честный', () => {
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(lines('ps228.js') <= capFor('ps228.js', 600), 'parent ' + lines('ps228.js'));
  assert.ok(
    lines('ps228-core.js') <= capFor('ps228-core.js', 600),
    'core ' + lines('ps228-core.js'),
  );
  assert.ok(
    lines('ps228-history232.js') <= capFor('ps228-history232.js', 600),
    'history ' + lines('ps228-history232.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('ps228-core.js') >= 0);
  assert.ok(pkg.build.files.indexOf('ps228-core.js') < pkg.build.files.indexOf('ps228.js'));
  assert.ok(
    pkg.build.files.indexOf('ps228-history232.js') > pkg.build.files.indexOf('ps228-core.js'),
  );
  assert.ok(pkg.build.files.indexOf('ps228-history232.js') < pkg.build.files.indexOf('ps228.js'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('ps228-core.js') >= 0);
  assert.ok(ordering.indexOf('ps228-core.js') < ordering.indexOf('ps228.js'));
  assert.ok(ordering.indexOf('ps228-history232.js') > ordering.indexOf('ps228-core.js'));
  assert.ok(ordering.indexOf('ps228-history232.js') < ordering.indexOf('ps228.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'ps228-core.js', 'ps228-history232.js',\n  'ps228.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['ps228-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBaseline.files['ps228-history232.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBaseline.files['ps228.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('ps228.js' in ratchet.grandfathered) || ratchet.grandfathered['ps228.js'] > 600,
    'grandfathered только для >600: ps228.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('ps228-core.js' in ratchet.grandfathered) || ratchet.grandfathered['ps228-core.js'] > 600,
    'grandfathered только для >600: ps228-core.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('ps228-history232.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['ps228-history232.js'] > 600,
    'grandfathered только для >600: ps228-history232.js',
  ); // фаза32: cap в baseline
});
