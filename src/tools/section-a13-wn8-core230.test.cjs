// section-a13-wn8-core230.test.cjs — 2.3.0, headroom-распил:
// section-a13-wn8.js 599->526 (онбординг п.153 + isObj дословно
// в ядре), API родителя === и порядок ключей прежние, golden WN8
// (1565 на своих средних) идентичен до/после. Регистрация ядра
// перед родителем.
// Запуск: node --test tools/section-a13-wn8-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../section-a13-wn8-core230.js');
const W = require('../section-a13-wn8.js');
const A = require('../section-a13.js');

test('онбординг: известные значения, реэкспорт ===', () => {
  assert.deepEqual(Object.keys(Core), [
    'screenOwnerVerdict',
    'translitTankName', // фаза31: экспорт используется продуктом
    'parseTankName', // П26DS-SZ07 headroom из section-a13.js
    'ownTankLabelFrom',
    'detectResultScreen', // EY02-230 headroom из section-a13.js
    'preliminaryFingerprint',
    'canonicalMedalGroup', // фаза31: экспорт используется продуктом
    'entryTimeMs',
    'apiBattleTimeMs',
    'isObj',
    'onboardingState',
    'normalizeOnboardingNickname',
  ]); // группа E: время пары OCR-API переехало в core (лимит строк)
  assert.equal(W.onboardingState, Core.onboardingState);
  assert.equal(W.normalizeOnboardingNickname, Core.normalizeOnboardingNickname);
  assert.equal(A.onboardingState, Core.onboardingState);
  assert.equal(A.parseTankName, Core.parseTankName); // П26DS-SZ07 реэкспорт ===
  assert.deepEqual(Core.onboardingState({}, null, null), {
    show: true,
    step: 'nickname',
    steps: 3,
    index: 1,
  });
  assert.deepEqual(Core.onboardingState({ nickname: 'Player_1' }, null, null), {
    show: true,
    step: 'stats',
    steps: 3,
    index: 2,
    nickname: 'Player_1',
  });
  assert.equal(Core.onboardingState({ onboardingDone: 'true' }, null, null).step, 'done');
  assert.equal(
    Core.onboardingState({ nickname: 'Veteran_1' }, { account_id: 5 }, null).veteran,
    true,
  );
  assert.deepEqual(Core.normalizeOnboardingNickname('Player_1'), {
    ok: true,
    nickname: 'Player_1',
    layoutFixed: false,
    message: '',
  });
  assert.equal(Core.normalizeOnboardingNickname('bad nick!').ok, false);
  assert.equal(Core.isObj({}), true);
  assert.equal(Core.isObj([]), false);
});

test('WN8 golden: свои средние = 1565, API/порядок прежние', () => {
  const avg = { damage: 1800, frags: 1.1, spotted: 0.9, droppedCapture: 0.4, winrate: 0.55 };
  assert.equal(W.wn8FromAverages(avg, avg), 1565);
  assert.equal(W.wn8FromAverages({ ...avg, damage: 3000 }, avg), 2582.094017094017);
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
});

test('регистрация: ядро перед родителем, оба ≤560, catch 0/0/0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.build.files.indexOf('section-a13-wn8-core230.js') >= 0 &&
      pkg.build.files.indexOf('section-a13-wn8-core230.js') <
        pkg.build.files.indexOf('section-a13-wn8.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('section-a13-wn8-core230.js') >= 0 &&
      ordering.indexOf('section-a13-wn8-core230.js') < ordering.indexOf('section-a13-wn8.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'section-a13-wn8-core230.js',") >= 0);
  assert.ok(
    startup.indexOf("'section-a13-wn8-core230.js',") < startup.indexOf("'section-a13-wn8.js',"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a13-wn8-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['section-a13-wn8.js', 'section-a13-wn8-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 560), f + ' = ' + lines);
  }
});
