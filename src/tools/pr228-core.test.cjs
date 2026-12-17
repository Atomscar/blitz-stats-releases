// pr228-core.test.cjs — 2.3.0, распил pr228.js 610->493 новым
// pr228-core.js (§1 ник/аккаунт/недавние дословно) + headroom-
// распил 597->534 (§2 залипшее обновление, 64 строки дословно в
// то же ядро 156->223), родитель ≤560, ядро ≤600. Golden снят до
// и совпал после, реэкспорт API pr228 (===, порядок прежний),
// регистрация ядра уже везде (build.files/asar/startup/catch),
// baseline не поднят. Чистый CJS main, не UMD/renderer и не
// подпись/ключи — index.html и minify SENSITIVE не трогаются.
// Запуск: node --test tools/pr228-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../pr228-core.js');
const Pr = require('../pr228.js');

test('реэкспорт из pr228.js — те же ссылки (===), ключи API прежние', () => {
  assert.equal(Pr.exactNickMatch, Core.exactNickMatch);
  assert.equal(Pr.sortPlayersByExact, Core.sortPlayersByExact);
  assert.equal(Pr.pickExactPlayer, Core.pickExactPlayer);
  assert.equal(Pr.normalizeRecent, Core.normalizeRecent);
  assert.equal(Pr.recordRecent, Core.recordRecent);
  assert.equal(Pr.TRANSIENT_UPDATE_STEPS, Core.TRANSIENT_UPDATE_STEPS);
  assert.equal(Pr.clearStaleUpdateState, Core.clearStaleUpdateState);
  assert.equal(Pr.snapshotFailDetail, Core.snapshotFailDetail);
  assert.equal(Pr.snapshotMismatchDetail, Core.snapshotMismatchDetail);
  assert.deepEqual(Object.keys(Core), [
    'exactNickMatch',
    'sortPlayersByExact',
    'pickExactPlayer',
    'normalizeRecent',
    'recordRecent',
    'clearRecent', // фаза31: экспорт используется продуктом
    'TRANSIENT_UPDATE_STEPS',
    'clearStaleUpdateState',
    'snapshotFailDetail',
    'snapshotMismatchDetail',
  ]);
  assert.deepEqual(Object.keys(Pr), [
    'exactNickMatch',
    'sortPlayersByExact',
    'pickExactPlayer',
    'normalizeRecent',
    'recordRecent',
    'clearRecent', // фаза31: экспорт используется продуктом
    'TRANSIENT_UPDATE_STEPS',
    'clearStaleUpdateState',
    'receiverHealthUrl',
    'receiverVerdict',
    'snapshotFailDetail',
    'snapshotMismatchDetail',
    'recentPerfFromHistory',
    'DIAG_MIN_INTERVAL_MS',
    'diagShouldRun',
    'diagHistoryPush',
    'isKnownLegacyExtra',
    'LICENSE_HARD_REASONS',
    'LICENSE_REVOKED_REASONS',
    'LICENSE_HARD_MESSAGES',
    'LICENSE_REVOKE_MESSAGE',
    'applyLicenseValidation',
    'isLicenseRevoked',
    'licenseOutcomeFromChecks',
    'normalizeCloseBehavior', // П23BS-GD01
    'closeAction',
    'closeDialogOutcome',
    'trayClickAction',
    'KNOWN_LEGACY_EXTRAS',
  ]);
});

test('§1 точный ник: подчёркивание — часть ника, автоподмены нет', () => {
  const players = [
    { account_id: 596244800, nickname: 'KoJlu6pu_B_qpoKyce' },
    { account_id: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_' },
  ];
  assert.equal(Core.exactNickMatch(' KoJlu6pu_B_qpoKyce_ ', 'kojlu6pu_b_qpokyce_'), true);
  assert.equal(Core.exactNickMatch('KoJlu6pu_B_qpoKyce', 'KoJlu6pu_B_qpoKyce_'), false);
  assert.equal(Core.exactNickMatch(null, 'x'), false);
  const sorted = Core.sortPlayersByExact(players, 'KoJlu6pu_B_qpoKyce_');
  assert.equal(sorted[0].account_id, 596244581);
  assert.equal(sorted[0].exact, true);
  assert.equal(sorted[1].exact, false);
  assert.equal(Core.pickExactPlayer(players, 'KoJlu6pu_B_qpoKyce_').account_id, 596244581);
  assert.equal(Core.pickExactPlayer([players[0]], 'KoJlu6pu_B_qpoKyce_'), null);
  assert.equal(Core.pickExactPlayer(null, 'x'), null);
});

test('§1 недавние: ID+регион, оба варианта ника, legacy без ID не вытесняет', () => {
  let list = Core.recordRecent([], {
    account_id: 596244800,
    nickname: 'KoJlu6pu_B_qpoKyce',
    region: 'EU',
  });
  list = Core.recordRecent(list, {
    account_id: 596244581,
    nickname: 'KoJlu6pu_B_qpoKyce_',
    region: 'eu',
  });
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], {
    nickname: 'KoJlu6pu_B_qpoKyce_',
    account_id: 596244581,
    region: 'eu',
  });
  // Legacy-запись без ID сохраняет известный ID того же ника.
  list = Core.recordRecent(list, { nickname: 'KoJlu6pu_B_qpoKyce_' });
  assert.equal(list.length, 2);
  assert.equal(list[0].account_id, 596244581);
  const old = Core.normalizeRecent(['KoJlu6pu_B_qpoKyce_', 'KoJlu6pu_B_qpoKyce', 42, '']);
  assert.equal(old.length, 2);
  assert.equal(old[0].account_id, null);
  assert.deepEqual(Core.normalizeRecent(null), []);
  assert.deepEqual(
    Core.normalizeRecent([{ nickname: 'A\u202eB', account_id: '123', region: 'NA' }]),
    [{ nickname: 'AB', account_id: 123, region: 'na' }],
  );
});

test('регистрация: core перед родителем, оба ≤600, baseline честный', () => {
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(lines('pr228.js') <= capFor('pr228.js', 560), 'parent ' + lines('pr228.js'));
  assert.ok(
    lines('pr228-core.js') <= capFor('pr228-core.js', 600),
    'core ' + lines('pr228-core.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('pr228-core.js') >= 0);
  assert.ok(pkg.build.files.indexOf('pr228-core.js') < pkg.build.files.indexOf('pr228.js'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('pr228-core.js') >= 0);
  assert.ok(ordering.indexOf('pr228-core.js') < ordering.indexOf('pr228.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'pr228-core.js',\n  'pr228.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['pr228-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('pr228.js' in ratchet.grandfathered) || ratchet.grandfathered['pr228.js'] > 600,
    'grandfathered только для >600: pr228.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('pr228-core.js' in ratchet.grandfathered) || ratchet.grandfathered['pr228-core.js'] > 600,
    'grandfathered только для >600: pr228-core.js',
  ); // фаза32: cap в baseline
});
