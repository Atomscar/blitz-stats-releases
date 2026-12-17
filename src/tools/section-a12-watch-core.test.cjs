// section-a12-watch-core.test.cjs — 2.3.0, распил
// section-a12-watch.js 605->529 одним новым модулем
// section-a12-watch-core.js (100: безопасное имя реплея +
// настройки А12 дословно), оба ≤600. Известные значения (golden
// снят до распила и совпал после, sha256 идентичен), реэкспорт
// API section-a12-watch (===, порядок ключей прежний),
// регистрация в упаковке/startup/catch-baseline; записи
// section-a12-watch в grandfathered не было (605 — выше жёсткого
// капа 600), baseline не поднят. Чистый CJS main, не
// UMD/renderer — index.html не трогается.
// Запуск: node --test tools/section-a12-watch-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../section-a12-watch-core.js');
const Watch = require('../section-a12-watch.js');

test('реэкспорт из section-a12-watch.js — те же ссылки (===), ключи API прежние', () => {
  assert.equal(Watch.safeReplayName, Core.safeReplayName);
  assert.equal(Watch.A12_DEFAULTS, Core.A12_DEFAULTS);
  assert.equal(Watch.POPUP_PRESETS, Core.POPUP_PRESETS);
  assert.equal(Watch.normalizeA12Settings, Core.normalizeA12Settings);
  assert.equal(Watch.popupPresetById, Core.popupPresetById);
  assert.deepEqual(Object.keys(Core), [
    'safeReplayName',
    'A12_DEFAULTS',
    'POPUP_PRESETS',
    'normalizeA12Settings',
    'popupPresetById',
    'selectInitialScanCandidates',
    'applyInitialScanPick',
    'createWatchLog',
  ]);
  assert.deepEqual(Object.keys(Watch), [
    'safeReplayName',
    'A12_DEFAULTS',
    'POPUP_PRESETS',
    'normalizeA12Settings',
    'popupPresetById',
    'createReplayWatcher',
  ]);
});

test('safeReplayName: только basename .wotbreplay, без traversal/reserved', () => {
  assert.equal(Core.safeReplayName('a.wotbreplay'), 'a.wotbreplay');
  assert.equal(Core.safeReplayName('A.WOTBREPLAY'), 'A.WOTBREPLAY');
  assert.equal(Core.safeReplayName('console.wotbreplay'), 'console.wotbreplay');
  for (const bad of [
    '',
    null,
    42,
    '.',
    '..',
    'a/b.wotbreplay',
    'a\\b.wotbreplay',
    'C:evil.wotbreplay',
    '.wotbreplay',
    ' .wotbreplay',
    'CON.wotbreplay',
    'com1.wotbreplay',
    'COM1 .wotbreplay',
    'lpt9.x.wotbreplay',
    'a.txt',
    'a.wotbreplay ',
    'a\u202e.wotbreplay',
    'x'.repeat(250) + '.wotbreplay',
  ]) {
    assert.equal(Core.safeReplayName(bad), null, String(bad));
  }
});

test('настройки А12: дефолты свежего store и нормализация', () => {
  assert.deepEqual(Core.normalizeA12Settings(null), {
    replayDir: '',
    replayWatch: false,
    sessionAutoResetHour: 6,
    popupPreset: 'standard',
  });
  assert.deepEqual(
    Core.normalizeA12Settings({
      replayDir: '  D:/replays  ',
      replayWatch: true,
      sessionAutoResetHour: 0,
      sessionModes: 'rated',
      popupPreset: 'compact',
    }),
    {
      replayDir: 'D:/replays',
      replayWatch: true,
      sessionAutoResetHour: 0,
      popupPreset: 'compact',
    },
  );
  // null/'' час — дефолт 06:00, не полночь; мусор — честные дефолты.
  assert.equal(Core.normalizeA12Settings({ sessionAutoResetHour: null }).sessionAutoResetHour, 6);
  assert.equal(Core.normalizeA12Settings({ sessionAutoResetHour: '' }).sessionAutoResetHour, 6);
  assert.equal(Core.normalizeA12Settings({ sessionAutoResetHour: 24 }).sessionAutoResetHour, 6);
  assert.equal(Core.normalizeA12Settings({ sessionAutoResetHour: 23 }).sessionAutoResetHour, 23);
  assert.equal(Core.normalizeA12Settings({ sessionAutoResetHour: 23.9 }).sessionAutoResetHour, 6);
  assert.equal(Core.normalizeA12Settings({ replayDir: 'a\u202eb' }).replayDir, '');
  assert.equal('sessionModes' in Core.normalizeA12Settings({ sessionModes: 'rated' }), false); // MAXE3-230
  assert.equal(Core.normalizeA12Settings({ popupPreset: 'x' }).popupPreset, 'standard');
});

test('константы readonly снаружи, пресеты и popupPresetById', () => {
  Core.A12_DEFAULTS.replayDir = 'HACK';
  assert.equal(Core.A12_DEFAULTS.replayDir, '');
  assert.equal(Core.POPUP_PRESETS.push({ id: 'x' }), 4);
  assert.equal(Core.POPUP_PRESETS.length, 4);
  assert.equal(Core.POPUP_PRESETS.pop(), undefined);
  assert.deepEqual(Core.POPUP_PRESETS.splice(0, 1), []);
  assert.equal(Core.POPUP_PRESETS.length, 4);
  Core.POPUP_PRESETS[0].durationSec = 99;
  assert.equal(Core.POPUP_PRESETS[0].durationSec, 6);
  assert.equal(Core.popupPresetById('compact'), Core.POPUP_PRESETS[1]);
  assert.equal(Core.popupPresetById('nope'), Core.POPUP_PRESETS[0]);
  assert.equal(Core.popupPresetById(null), Core.POPUP_PRESETS[0]);
});

test('регистрация: core перед родителем, оба ≤600, baseline честный', () => {
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('section-a12-watch.js') <= capFor('section-a12-watch.js', 600),
    'parent ' + lines('section-a12-watch.js'),
  );
  assert.ok(
    lines('section-a12-watch-core.js') <= capFor('section-a12-watch-core.js', 600),
    'core ' + lines('section-a12-watch-core.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('section-a12-watch-core.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('section-a12-watch-core.js') <
      pkg.build.files.indexOf('section-a12-watch.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('section-a12-watch-core.js') >= 0);
  assert.ok(
    ordering.indexOf('section-a12-watch-core.js') < ordering.indexOf('section-a12-watch.js'),
  );
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'section-a12-watch-core.js',\n  'section-a12-watch.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a12-watch-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a12-watch.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['section-a12-watch.js'] > 600,
    'grandfathered только для >600: section-a12-watch.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('section-a12-watch-core.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['section-a12-watch-core.js'] > 600,
    'grandfathered только для >600: section-a12-watch-core.js',
  ); // фаза32: cap в baseline
});
