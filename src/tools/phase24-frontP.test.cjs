'use strict';
// Фаза 24 фронт P: DH1519 JB/JC/JD — unit на свежих фикстурах.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Hotkeys = require('../hotkeys.js');
const MedalsOcr = require('../section-a12-medals-core230.js');
const Filter = require('../renderer/tank-filter229.js');
const SectionP6 = require('../renderer/section-p6.js');
const SpecsDiff = require('../renderer/specs-diff230.js');
const { coveredByFiles } = require('./pack-refs.js');
const { insertIntoBuildFiles } = require('./gen-package.cjs');
const makensis = require('./build-makensis.cjs');

test('JC01: ряд AltGr запрещён, дефолт вида Ctrl+Shift+V', () => {
  for (const acc of ['AltGr+E', 'CommandOrControl+Alt+Q', 'AltGr+5', 'AltGr+-'])
    assert.equal(Hotkeys.isValidAccelerator(acc, 'win32'), false, acc);
  assert.equal(Hotkeys.DEFAULT_VIEW_ACCELERATOR, 'CommandOrControl+Shift+V');
  assert.equal(Hotkeys.isValidAccelerator(Hotkeys.DEFAULT_VIEW_ACCELERATOR, 'win32'), true);
  assert.equal(Hotkeys.isValidAccelerator('AltGr+F5', 'win32'), true);
});

test('JB01: OCR медалей по каталожным названиям', () => {
  assert.ok(MedalsOcr.classifyMedalsOcr('Братья по оружию').medals.includes('medalBrothersInArms'));
  assert.ok(MedalsOcr.classifyMedalsOcr('Основной калибр').medals.includes('mainGun'));
  assert.ok(MedalsOcr.classifyMedalsOcr('Дозорный').medals.includes('evileye'));
  const sniper = MedalsOcr.classifyMedalsOcr('Снайпер').medals;
  assert.ok(sniper.includes('camper') && !sniper.includes('sniper'));
  assert.ok(MedalsOcr.classifyMedalsOcr('Стрелок').medals.includes('sniper'));
});

test('JB02/JB07: строгая форма фильтра и gun-marks окна', () => {
  assert.deepEqual(Filter.toggleFilter(null, 'mastery', '4.0').mastery, [4]); // Ф31: 4.0 канон
  assert.deepEqual(Filter.normalizeFilter({ tiers: ['4.0'] }).tiers, []);
  assert.equal(
    Filter.gunMarksWindow([{ baseXp: 100, date: 'Feb 31 2026', roomTypeId: 1 }], 50).battles,
    0,
  );
  assert.equal(
    Filter.gunMarksWindow(
      [
        { baseXp: 100, ts: 0, roomTypeId: 1 },
        { baseXp: 100, ts: 0, roomTypeId: 1 },
      ],
      50,
    ).battles,
    0,
  );
});

test('JB05/JB06: medalsModel тай-брейк и канон id', () => {
  const rows = [
    { id: 'b', name: 'Одна', order: 1, count: 0 },
    { id: 'a', name: 'Одна', order: 1, count: 0 },
    { id: true, name: 'Bool', count: 1 },
    { id: {}, name: 'Obj', count: 1 },
  ];
  assert.deepEqual(
    SectionP6.medalsModel(rows, {}).rows.map((r) => r.id),
    ['a'], // Ф31: одно имя — одна медаль
  );
});

test('JB09: снимок ТТХ строгая дата и id в diff', () => {
  const row = [100, 50, 240, 90, 100, 5, 1080, 0, 1000, 0, 5, 0];
  assert.equal(SpecsDiff.snapshot({ version: '1', tanks: { 1: row } }, '2026-02-31').date, null);
  assert.equal(
    SpecsDiff.diff(
      { date: '2026-01-01', tanks: { abc: [1] } },
      { date: '2026-01-02', tanks: { abc: [2] } },
    ).changed.length,
    0,
  );
});

test('JD03/JD10: glob minimatch и генератор после исключения', () => {
  assert.equal(coveredByFiles('a.js', ['[ab].js']), true);
  assert.equal(coveredByFiles('renderer/x.js', ['renderer']), true);
  assert.equal(coveredByFiles('assets/sub/x.png', ['assets/**.png']), false);
  const text = JSON.stringify({ build: { files: ['main.js', '!foo.js'] } }, null, 2);
  assert.equal(
    coveredByFiles('foo.js', JSON.parse(insertIntoBuildFiles(text, 'foo.js')).build.files),
    true,
  );
});

test('JD05/JD06: AddSize 5% и PE только version-resource', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontp-'));
  try {
    fs.mkdirSync(path.join(dir, 'dist/win-unpacked'), { recursive: true });
    const big = path.join(dir, 'dist/win-unpacked/app.bin');
    fs.writeFileSync(big, '');
    fs.truncateSync(big, 100000 * 1024);
    // П23FS232: AddSize — запас поверх File-копии, вторая копия
    // (106000 при dist 100000) запрещена поименно.
    fs.writeFileSync(path.join(dir, 'installer.nsi'), 'AddSize 106000\n');
    fs.writeFileSync(
      path.join(dir, 'portable.nsi'),
      'AddSize 106000\n$0 < 100000\nMsgPortableNoSpace 100 MB\n',
    );
    assert.throws(() => makensis.checkAddSize(dir), /вторая копия/);
    fs.writeFileSync(
      path.join(dir, 'installer.nsi'),
      'AddSize 1024\nMsgDirTop 100 MB\nMsgDirTop 100 MB\nMsgDirTop 100 MB\n$0 < 101024\nMsgNoSpace 101 MB\nMsgNoSpace 101 MB\nMsgNoSpace 101 MB\n', // П23FS234 тихий порог и тексты отказа
    );
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'src/update-plan.js'),
      'const UNPACKED_RESERVE_BYTES = 100000 * 1024;\n',
    );
    fs.writeFileSync(
      path.join(dir, 'portable.nsi'),
      'AddSize 1024\n$0 < 100000\nMsgPortableNoSpace 100 MB\n',
    );
    assert.equal(makensis.checkAddSize(dir).unpackedKB, 100000);
    const pe = Buffer.alloc(4096);
    pe[0] = 0x4d;
    pe[1] = 0x5a;
    pe.writeUInt32LE(0x80, 0x3c);
    pe[0x80] = 0x50;
    pe[0x81] = 0x45;
    Buffer.from('12.3.0', 'utf16le').copy(pe, 1024);
    const pePath = path.join(dir, 'fake.exe');
    fs.writeFileSync(pePath, pe);
    assert.equal(makensis.peContainsVersion(pePath, '2.3.0'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
