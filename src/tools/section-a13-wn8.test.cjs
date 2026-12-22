// section-a13-wn8.test.cjs — 2.3.0, распил порция 17:
// section-a13.js 1132->562 одним новым модулем
// section-a13-wn8.js (586: пара OCR↔API/TTL, захват кадра,
// онбординг п.153, собственная таблица expected WN8 п.155
// дословно), оба ≤600, второй не нужен. Известные значения
// (golden снят до распила и совпал после), реэкспорт API
// section-a13 (===, порядок ключей прежний), регистрация в
// упаковке/startup/catch-baseline, grandfathered section-a13
// убрана. Чистый CJS main, не UMD/renderer и не подпись/ключи —
// index.html и minify SENSITIVE не трогаются.
// Запуск: node --test tools/section-a13-wn8.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const W = require('../section-a13-wn8.js');
const A = require('../section-a13.js');

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

test('пара/TTL: expire и pick — известные значения', () => {
  assert.equal(W.PRELIMINARY_TTL_MS, 30 * 60 * 1000);
  const list = [
    { status: 'preliminary', at: '2026-12-01T11:00:00.000Z' },
    { status: 'preliminary', at: '2026-12-01T11:50:00.000Z' },
    { status: 'confirmed', at: '2026-12-01T10:00:00.000Z' },
    { status: 'preliminary', at: 'bad' },
  ];
  assert.equal(W.expirePreliminary(list, NOW), 2);
  assert.deepEqual(list[0], {
    status: 'expired',
    at: '2026-12-01T11:00:00.000Z',
    preliminary: false,
    expiredReason: 'старше 30 минут без пары из API',
  });
  assert.equal(list[1].status, 'preliminary');
  assert.equal(list[3].expiredReason, 'нет времени записи');
  assert.equal(W.expirePreliminary(list, 0), 0);
  const apiAt = '2026-12-01T11:55:00.000Z';
  const entry = [{ status: 'preliminary', at: '2026-12-01T11:56:00.000Z', tank: 'ИС-7' }];
  assert.deepEqual(W.pickPreliminaryForApi(entry, { battles: 1, at: apiAt, tank: 'ИС-7' }), {
    index: 0,
    action: 'pair',
  });
  assert.deepEqual(W.pickPreliminaryForApi(entry, { battles: 3, at: apiAt }), {
    index: 0,
    action: 'expire-aggregate',
  });
  assert.equal(
    W.pickPreliminaryForApi([{ ...entry[0], tank: 'E 75' }], {
      battles: 1,
      at: apiAt,
      tank: 'ИС-7',
    }),
    null,
  );
  assert.equal(W.pickPreliminaryForApi([], { battles: 1 }), null);
});

test('захват: источник, подпись кадра, решение — известные значения', () => {
  const src = (id, empty) => ({ display_id: id, thumbnail: { isEmpty: () => empty } });
  assert.equal(W.pickCaptureSource([src(1, false), src(2, false)], 2).display_id, 2);
  assert.equal(W.pickCaptureSource([src(1, false), src(2, false)], 3), null);
  assert.equal(W.pickCaptureSource([src(1, true)], null), null);
  assert.equal(W.pickCaptureSource([src(7, false)], null).display_id, 7);
  assert.equal(W.frameSignature(Buffer.from([1, 2, 3, 4, 5])), '5:bfe534e8');
  assert.equal(W.frameSignature('abc'), 's3:ae1e997d');
  assert.equal(W.frameSignature(new Uint16Array([256, 2])), '4:830ca1f');
  assert.equal(W.frameSignature([0, 256]), null);
  assert.equal(W.frameSignature(null), null);
  assert.equal(W.CAPTURE_COOLDOWN_MS, 90000);
  assert.equal(W.CAPTURE_INTERVAL_MS, 2000);
  assert.deepEqual(W.captureDecision({ enabled: true, gameRunning: true }, NOW), {
    capture: true,
    reason: 'можно снимать экран результатов',
  });
  assert.equal(W.captureDecision({ enabled: false, gameRunning: true }, NOW).capture, false);
  assert.equal(W.captureDecision({ enabled: true, gameRunning: false }, NOW).capture, false);
  assert.equal(
    W.captureDecision({ enabled: true, gameRunning: true, inFlight: true }, NOW).capture,
    false,
  );
  // DH0644-VK06: кулдаун не блокирует захват изменённого кадра (быстрый
  // следующий бой), тот же экран отсекает дедуп в a13-main.
  assert.deepEqual(
    W.captureDecision({ enabled: true, gameRunning: true, lastSuccessAt: NOW - 1000 }, NOW),
    {
      capture: true,
      cooldown: true,
      reason: 'можно снимать экран результатов (кулдаун: тот же экран отсечёт дедуп)',
    },
  );
  assert.equal(W.captureDecision({ enabled: true, gameRunning: true }, 0).capture, false);
});

test('онбординг п.153: шаги и ник — известные значения', () => {
  assert.deepEqual(W.onboardingState({}, null, null), {
    show: true,
    step: 'nickname',
    steps: 3,
    index: 1,
  });
  assert.deepEqual(W.onboardingState({ nickname: 'Player_1' }, null, null), {
    show: true,
    step: 'stats',
    steps: 3,
    index: 2,
    nickname: 'Player_1',
  });
  assert.deepEqual(
    W.onboardingState(
      { nickname: 'Player_1', onboardingStarted: true },
      { account_id: 5, nickname: 'Player_1' },
      null,
    ),
    { show: true, step: 'widget', steps: 3, index: 3, nickname: 'Player_1' },
  );
  assert.equal(W.onboardingState({ onboardingDone: true }, null, null).step, 'done');
  assert.equal(W.onboardingState({ nickname: 'Veteran_1' }, { account_id: 5 }, null).veteran, true);
  assert.deepEqual(W.normalizeOnboardingNickname('Player_1'), {
    ok: true,
    nickname: 'Player_1',
    layoutFixed: false,
    message: '',
  });
  assert.equal(W.normalizeOnboardingNickname('x').ok, false);
  assert.equal(W.normalizeOnboardingNickname('bad nick!').ok, false);
  assert.equal(W.normalizeOnboardingNickname(5).ok, false);
});

test('WN8 п.155: таблица, формула, сэмплы — известные значения', () => {
  const samples = [];
  for (let i = 0; i < 40; i++)
    samples.push({
      tankId: 1,
      accountId: i,
      battles: 100,
      wins: 55,
      damage: 150000,
      frags: 100,
      spotted: 100,
      droppedCapture: 50,
    });
  samples.push({
    tankId: 1,
    accountId: 0,
    battles: 50,
    wins: 20,
    damage: 1,
    frags: 1,
    spotted: 1,
    droppedCapture: 1,
  });
  assert.equal(W.dedupeSamples(samples).length, 39);
  assert.equal(W.EXPECTED_FIELD_COVERAGE, 0.8);
  assert.deepEqual(
    [W.EXPECTED_MIN_BATTLES, W.EXPECTED_MIN_PLAYERS, W.EXPECTED_MIN_PLAYERS_ANY],
    [100, 30, 5],
  );
  const table = W.buildExpectedTable(samples);
  assert.equal(table.totalPlayers, 39);
  assert.equal(table.approximate, false);
  assert.equal(table.usable, true);
  assert.deepEqual(table.tanks['1'].expected, {
    damage: 1500,
    frags: 1,
    winrate: 55,
    spotted: 1,
    droppedCapture: 0.5,
  });
  const avg = { damage: 1500, frags: 1, spotted: 1, droppedCapture: 0.5, winrate: 0.55 };
  assert.equal(W.wn8FromAverages(avg, avg), 1565);
  assert.equal(W.wn8FromAverages({ ...avg, damage: 3000 }, avg), 3090.6410256410254);
  assert.equal(W.wn8FromAverages({ damage: 1 }, avg), null);
  assert.deepEqual(
    W.wn8ForTankOwn(
      {
        tankId: 1,
        battles: 100,
        wins: 55,
        damage: 150000,
        frags: 100,
        spotted: 100,
        droppedCapture: 50,
      },
      table,
    ),
    { wn8: 1565, approximate: false, reason: null },
  );
  assert.equal(
    W.wn8ForTankOwn(
      {
        tankId: 999,
        battles: 100,
        wins: 55,
        damage: 150000,
        frags: 100,
        spotted: 100,
        droppedCapture: 50,
      },
      table,
    ).wn8,
    null,
  );
  assert.deepEqual(
    W.samplesFromStore({
      account: { account_id: 42, region: 'eu' },
      accountScopedOwnerId: 42,
      accountScopedOwnerRegion: 'eu',
      topTanks: [
        {
          tankId: 1,
          battles: 100,
          wins: 55,
          damageTotal: 150000,
          frags: 100,
          spotted: 100,
          droppedCapture: 50,
        },
        { tankId: 'x', battles: 1 },
      ],
      expectedSamples: [
        {
          tankId: 2,
          accountId: 7,
          battles: 100,
          wins: 50,
          damage: 100000,
          frags: 80,
          spotted: 90,
          droppedCapture: 40,
        },
        { bad: 1 },
      ],
    }),
    [
      {
        tankId: 1,
        accountId: 42,
        battles: 100,
        wins: 55,
        damage: 150000,
        frags: 100,
        spotted: 100,
        droppedCapture: 50,
      },
      {
        tankId: 2,
        accountId: 7,
        battles: 100,
        wins: 50,
        damage: 100000,
        frags: 80,
        spotted: 90,
        droppedCapture: 40,
      },
    ],
  );
});

test('API section-a13 прежний: ключи, порядок, реэкспорт ===', () => {
  assert.deepEqual(Object.keys(W), [
    'expirePreliminary',
    'pickPreliminaryForApi',
    'PRELIMINARY_TTL_MS',
    'pickCaptureSource',
    'frameSignature',
    'dedupeSamples',
    'EXPECTED_FIELD_COVERAGE',
    'captureDecision',
    'CAPTURE_COOLDOWN_MS',
    'CAPTURE_INTERVAL_MS',
    'onboardingState',
    'normalizeOnboardingNickname',
    'buildExpectedTable',
    'wn8FromAverages',
    'wn8ForTankOwn',
    'samplesFromStore',
    'EXPECTED_MIN_BATTLES',
    'EXPECTED_MIN_PLAYERS',
    'EXPECTED_MIN_PLAYERS_ANY',
  ]);
  for (const k of Object.keys(W)) assert.equal(A[k], W[k], k);
  const keys = Object.keys(A);
  assert.equal(keys.length, 49); // Ф31
  assert.deepEqual(keys.slice(16, 31), [
    'detectResultScreen',
    'parseResultScreen',
    'parseMedals',
    'parseTankName',
    'preliminaryFingerprint',
    'canonicalMedalGroup', // Ф31
    'buildPreliminaryEntry',
    'ocrCalibration',
    'wilsonLowerBound',
    'normalizeOcrConfidence',
    'digitWordConfidence',
    'OCR_CONFIDENCE_THRESHOLD',
    'reconcilePreliminary',
    'apiWin',
    'expirePreliminary',
  ]);
  assert.deepEqual(keys.slice(31), Object.keys(W).slice(1)); // Ф31
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана, оба ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a13-wn8.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a13-wn8.js') < pkg.build.files.indexOf('section-a13.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a13-wn8.js'), true);
  assert.ok(ordering.indexOf('section-a13-wn8.js') < ordering.indexOf('section-a13.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a13-wn8.js'"), true);
  assert.ok(startup.indexOf("'section-a13-wn8.js'") < startup.indexOf("'section-a13.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a13.js'), false);
  assert.equal(index.includes('section-a13-wn8.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a13-wn8.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a13.js' in ratchet.grandfathered) || ratchet.grandfathered['section-a13.js'] > 600,
    'grandfathered только для >600: section-a13.js',
  ); // фаза32: cap в baseline
  for (const f of ['section-a13.js', 'section-a13-wn8.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
  }
});
