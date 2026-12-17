// frontkj-residual230.test.cjs — KJ-230: известные значения ремонта
// residual-фронта KJ (карантин/сессия/скриншоты/OCR), синтетика.
// Запуск: node --test tools/frontkj-residual230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const core = require('../session-core230.js');
const ss = require('../session-state.js');
const shot = require('../screenshot230.js');
const scout = require('../ocr-scout-core.js');
const util = require('../ocr-utility-core.js');
const NOW = Date.now();

test('KJ01-KJ04 карантин: спор исхода, mastery/tankName, индекс, cap скана', () => {
  const q1 = core.quarantineBattles([{ arenaId: 1, result: 'win', win: false }], { nowMs: NOW });
  const q1b = core.quarantineBattles(
    [
      { arenaId: 1, result: 'win' },
      { arenaId: 1, win: false },
    ],
    {
      nowMs: NOW,
    },
  );
  assert.equal(q1.clean.length, 0);
  assert.equal(q1b.clean.length, 0);
  assert.equal(q1.quarantined[0].reasons[0].code, 'resultWinConflict');
  const q2 = core.quarantineBattles(
    [
      { arenaId: 1, mastery: 4, tankName: 'IS-7' },
      { arenaId: 1, mastery: 1, tankName: 'E 75' },
    ],
    { nowMs: NOW },
  );
  // Фаза31: конфликт дубля arenaId — обе записи в карантине.
  assert.equal(q2.quarantined.length, 2);
  assert.equal(q2.clean.length, 0);
  const q3 = core.quarantineBattles([null, 'x', { arenaId: 2, damage: -5 }], { nowMs: NOW });
  assert.equal(q3.quarantined[0].index, 2);
  let reads = 0;
  const sparse = new Proxy(new Array(200000), {
    get(o, k) {
      if (/^\d+$/.test(String(k))) reads++;
      return o[k];
    },
  });
  core.rowsOf(sparse);
  assert.ok(reads <= 100001, String(reads));
});

test('KJ05-KJ08 сессия: отравленный кредит, since, конец боя, cap transitions', () => {
  const s5 = ss.stepSession(
    {
      state: 'hangar',
      since: null,
      lastAt: NOW - 1000,
      candidate: 'dead',
      candidateCount: 3,
      unknownCount: 0,
      transitions: [],
    },
    { screen: 'dead', confidence: 0.5, at: NOW },
  );
  assert.equal(s5.state, 'hangar');
  const s6 = ss.stepSession(
    {
      state: 'hangar',
      since: NOW,
      lastAt: null,
      candidate: null,
      candidateCount: 0,
      unknownCount: 0,
      transitions: [],
    },
    { screen: 'hangar', confidence: 0.95, at: NOW - 1000 },
  );
  assert.ok(!(s6.since > s6.lastAt));
  const s7 = ss.stepSession(
    {
      state: 'battle',
      since: NOW - 1000,
      lastAt: NOW - 1000,
      battleStartedAt: NOW - 3600000,
      battleEndedAt: NOW - 500,
      transitions: [],
    },
    { screen: 'battle', confidence: 0.95, at: NOW },
  );
  assert.equal(s7.battleEndedAt, null);
  assert.equal(s7.lastBattleDurationMs, null);
  let reads = 0;
  const tr = Array.from({ length: 20000 }, () => ({
    get from() {
      reads++;
      return 'battle';
    },
    to: 'battle',
    at: NOW,
    reason: 'confirmed',
  }));
  ss.stepSession(
    { state: 'hangar', since: NOW - 2000, lastAt: NOW - 1000, transitions: tr },
    { screen: 'hangar', confidence: 0.9, at: NOW },
  );
  assert.ok(reads <= 1000, String(reads));
});

test('KJ09-KJ12 скриншоты: Windows-имена, containment, getter length, cap ротации', () => {
  const d9 = ss.screenshotDeleteAllPlan(
    [{ path: 'C:\\shots\\a.png' }, { path: 'C:\\shots\\a.png.' }, { path: 'C:\\shots\\a.png ' }],
    { confirmed: true },
  );
  assert.equal(d9.count, 1);
  assert.equal(
    ss.screenshotDeleteAllPlan([{ path: 'C:\\Windows\\System32\\important.dll' }], {
      confirmed: true,
    }).ok,
    false,
  );
  assert.doesNotThrow(() =>
    ss.redactionPlan(
      { width: 100, height: 100 },
      new Proxy([], {
        get(o, k) {
          if (k === 'length') throw new Error('boom');
          return o[k];
        },
      }),
    ),
  );
  let reads = 0;
  const files = new Proxy(
    Array.from({ length: 20000 }, (_, i) => ({
      path: 'C:\\s\\' + i + '.png',
      at: NOW,
      sizeBytes: 1,
    })),
    {
      get(o, k) {
        if (/^\d+$/.test(String(k))) reads++;
        return o[k];
      },
    },
  );
  ss.screenshotRotationPlan(files, NOW);
  assert.ok(reads <= 10001, String(reads));
});

test('KJ13-KJ17/KJ21 окно, кадр, scrub, diag prune/имя, размер захвата', () => {
  assert.equal(shot.isGameWindowName('World of Tanks Blitzkrieg'), false);
  assert.equal(shot.isGameWindowName('World of Tanks Blitz (EU)'), true);
  const bmp = new Uint8Array(10000 * 4);
  for (let p = 0; p < 10000; p++) {
    const v = p % 2 ? 255 : 0;
    bmp.set([v, v, v, 255], p * 4);
  }
  assert.equal(shot.frameQuality(bmp).ok, true);
  const scrubbed = shot.scrubScreenshotText(
    'password: "my secret phrase" id 123e4567-e89b-12d3-a456-426614174000 ' +
      'path C:\\Users\\JanKowalski\\shot.png',
  );
  assert.ok(!/secret phrase|123e4567|JanKowalski/.test(scrubbed), scrubbed);
  const prune = shot.diagShotsToPrune(
    [...Array(5).fill('diag-shot-' + NOW + '.png'), 'diag-shot-' + (NOW - 1000) + '.png'],
    NOW,
  );
  assert.equal(prune.length, 0);
  shot.diagShotName(Date.now() + 59000);
  const stamp = Number(/diag-shot-(\d+)\.png/.exec(shot.diagShotName(Date.now()))[1]);
  assert.ok(stamp - Date.now() <= 1000);
  assert.ok(shot.captureSizeFor(1, 10000, 1).width > 1);
});

test('KJ18-KJ20 OCR: расширение/symlink, getter-ы, ячейка шире кадра', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kj-'));
  try {
    const secret = path.join(dir, 'secret-noext');
    fs.writeFileSync(secret, 'synthetic');
    const link = path.join(dir, 'shot.png');
    fs.symlinkSync(secret, link);
    assert.throws(() => util.validatedImagePath({ imagePath: secret }));
    assert.throws(() => util.validatedImagePath({ imagePath: link }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.doesNotThrow(() =>
    scout.validateFrameAspect(1920, 1080, {
      get expectedAspect() {
        throw new Error('x');
      },
    }),
  );
  assert.equal(
    util.validCell({
      get x() {
        throw new Error('x');
      },
    }),
    null,
  );
  assert.equal(
    util.validatedImagePath({
      get imagePath() {
        throw new Error('x');
      },
    }),
    null,
  );
  assert.equal(util.validCell({ x: 0, y: 0, w: 16384, h: 126 }), null);
});
