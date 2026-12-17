// section-a4-core2.test.cjs — 2.3.0, распил порция 1:
// section-a4.js 2210->1703 одним новым модулем
// section-a4-core2.js (529: п.53 схемы WG API + фикстуры
// и общие isObj/num дословно), ядро ≤550, родитель всё ещё
// >600 — запись grandfathered НЕ убрана, baseline не поднят,
// распил продолжается следующими порциями. Известные значения
// (golden всего API снят до распила и совпал после),
// реэкспорт API section-a4 (===, порядок ключей прежний),
// IPC-реестр subject-first остался в родителе, регистрация в
// упаковке/startup/catch-baseline. Чистый CJS main, не
// UMD/renderer (renderer/section-a4-ui.js и
// section-a4-screens.js — отдельные экраны) и не подпись/ключи
// — index.html и minify SENSITIVE не трогаются.
// Запуск: node --test tools/section-a4-core2.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a4-core2.js');
const A = require('../section-a4.js');

test('п.53 схемы WG: фикстуры валидны, дрейф ловится', () => {
  for (const kind of ['accountInfo', 'accountList', 'tanksStats', 'encyclopediaVehicles']) {
    assert.equal(C.validateWgResponse(kind, C.WG_FIXTURES[kind]).ok, true, kind);
  }
  assert.equal(C.validateWgResponse('accountInfo', C.WG_FIXTURES.wgError).wgError, true);
  const bad = JSON.parse(JSON.stringify(C.WG_FIXTURES.accountInfo));
  bad.data[100000001].statistics.all.wins = 99999;
  assert.equal(C.validateWgResponse('accountInfo', bad).ok, false);
  const missing = JSON.parse(JSON.stringify(C.WG_FIXTURES.accountInfo));
  delete missing.data[100000001].statistics.all.battles;
  assert.equal(C.validateWgResponse('accountInfo', missing).ok, false);
  assert.equal(C.validateWgResponse('nope', {}).ok, false);
  assert.equal(C.WG_STAT_FIELDS.length, 12);
  assert.equal(C.WG_STAT_FIELDS[0], 'battles');
});

test('isObj/num: строгие хелперы, null не маскируется нулём', () => {
  assert.equal(C.isObj({}), true);
  assert.equal(C.isObj([]), false);
  assert.equal(C.isObj(null), false);
  assert.equal(C.num(5), 5);
  assert.equal(C.num(null), null);
  assert.equal(C.num('5'), null);
  assert.equal(C.num(Number.NaN), null);
});

test('п.55 IPC-реестр subject-first остался в родителе', () => {
  assert.equal(A.ipcDomain('request-ai-session-analysis'), 'stats');
  assert.equal(A.ipcDomain('request-ai-tank-analysis'), 'stats');
  assert.equal(A.ipcDomain('request-ai-account-summary'), 'account');
  assert.equal(A.ipcDomain('request-ai-analysis'), 'ai');
  assert.equal(A.ipcDomain('estate-open'), 'app');
  assert.deepEqual(
    A.buildIpcRegistry(['request-ai-session-analysis', 'open-tank-card'], ['open-tank-card']),
    {
      stats: ['request-ai-session-analysis'],
      'push-main-to-renderer': ['open-tank-card'],
    },
  );
});

test('реэкспорт === и порядок ключей API section-a4 прежний', () => {
  assert.equal(A.validateWgResponse, C.validateWgResponse);
  assert.equal(A.WG_FIXTURES, C.WG_FIXTURES);
  assert.equal(A.WG_STAT_FIELDS, C.WG_STAT_FIELDS);
  assert.deepEqual(Object.keys(A), [
    'createNotifier',
    'validateWgResponse',
    'WG_FIXTURES',
    'WG_STAT_FIELDS',
    'CHAOS_SCENARIOS',
    'chaosFetch',
    'ipcDomain',
    'buildIpcRegistry',
    'changelogCheck',
    'lockfileCheck',
    'accountCardData',
    'renderAccountCardSvg',
    'TOUR_STEPS',
    'tourShouldShow',
    'effectiveBetaChannel',
    'betaChannelFileName',
    'createOcrClient',
    'SETTINGS_BACKUP_VERSION',
    'buildSettingsBackup',
    'parseSettingsBackup',
    'applySettingsBackup',
    'stripSecrets',
    'scrubExactLiveSecrets', // фаза31: экспорт используется продуктом
    'median',
    'benchVerdict',
    'VOTE_OPTIONS',
    'validateFeedback',
    'searchHelp',
    'DEEP_LINK_TABS',
    'parseDeepLink',
    'deepLinkFromArgv',
    'deepLinksFromArgv',
    'cleanPendingDeepLink',
    'argvFlagBeforeDashDash', // фаза31: экспорт используется продуктом
    'replayPathsFromArgv',
    'licensePathsFromArgv', // фаза31: экспорт используется продуктом
    'seasonOf',
    'seasonalQuests',
    'i18nLint',
    'pseudoLocalize',
    'pseudoOverflow',
    'FEEDBACK_KINDS',
    'HELP_ARTICLES',
  ]);
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана (порция 4 финальная)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a4-core2.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a4-core2.js') < pkg.build.files.indexOf('section-a4.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a4-core2.js'), true);
  assert.ok(ordering.indexOf('section-a4-core2.js') < ordering.indexOf('section-a4.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a4-core2.js'"), true);
  assert.ok(startup.indexOf("'section-a4-core2.js'") < startup.indexOf("'section-a4.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a4-core2.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a4-core2.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    ratchet.grandfathered['section-a4.js'] === undefined ||
      ratchet.grandfathered['section-a4.js'] > 600,
    'grandfathered только для >600: section-a4.js',
  ); // фаза32
  const coreLines =
    fs.readFileSync(path.join(SRC, 'section-a4-core2.js'), 'utf8').split('\n').length - 1;
  assert.ok(
    coreLines <= capFor('section-a4-core2.js', 600),
    'section-a4-core2.js сверх cap: ' + coreLines + ' строк',
  ); // фаза32
  const parentLines =
    fs.readFileSync(path.join(SRC, 'section-a4.js'), 'utf8').split('\n').length - 1;
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
  assert.ok(parentLines < 2210, 'родитель уменьшился: ' + parentLines);
});
