// section-a4-core5.test.cjs — 2.3.0, распил порция 4 (финальная):
// section-a4.js 649->588 новым модулем section-a4-core5.js
// (77: п.63 тур первого запуска + п.64 бета-канал sticky
// дословно). В core4 (542) блок не влезал: 542+62+экспорт
// >600; уведомления (48) родителя до ≤600 не доводили
// (649-48=601) — поэтому отдельное ядро, а не core4.
// Родитель ≤590 с запасом — запись grandfathered УБРАНА,
// baseline не поднят. Известные значения (golden всего API 37
// ключей снят до распила и совпал после, timestamp exportedAt
// исключён), реэкспорт API section-a4 (===, порядок ключей
// прежний), IPC-реестр subject-first остался в родителе,
// регистрация в упаковке/startup/catch-baseline. Чистый CJS
// main, не UMD/renderer и не подпись/ключи — index.html и
// minify SENSITIVE не трогаются.
// Запуск: node --test tools/section-a4-core5.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const A = require('../section-a4.js'); // родитель первым: BOM-патч JSON.parse
const C = require('../section-a4-core5.js');

test('п.63 тур: шаги и tourShouldShow известные значения', () => {
  assert.deepEqual(
    C.TOUR_STEPS.map((s) => s.id),
    ['stats', 'session', 'vehicles', 'widget', 'settings'],
  );
  assert.equal(C.TOUR_STEPS[0].title, 'Статистика');
  assert.equal(C.tourShouldShow({}), true);
  assert.equal(C.tourShouldShow(null), true);
  assert.equal(C.tourShouldShow({ tourDone: true }), false);
  assert.equal(C.tourShouldShow({ tourDone: ' TRUE ' }), false);
  assert.equal(C.tourShouldShow({ tourDone: 1 }), false);
  assert.equal(C.tourShouldShow({ widgetOnboarded: 'yes' }), false);
  assert.equal(C.tourShouldShow({ tourDone: 'no' }), true);
});

test('п.64 бета-канал sticky: известные значения', () => {
  assert.equal(C.effectiveBetaChannel({}, '2.3.0'), false);
  assert.equal(C.effectiveBetaChannel({}, '2.3.0-beta.1', true), true);
  assert.equal(C.effectiveBetaChannel({ betaChannelChoice: 'stable' }, '2.3.0-beta'), false);
  assert.equal(C.effectiveBetaChannel({ betaChannelChoice: ' BETA ' }, '2.3.0', true), true);
  assert.equal(C.effectiveBetaChannel({ betaChannel: true }, '2.3.0', true), true);
  assert.equal(C.effectiveBetaChannel({}, '2.3.0-'), false);
  assert.equal(C.effectiveBetaChannel({}, '2.3.0+build'), false);
  assert.equal(C.effectiveBetaChannel(null, null), false);
  assert.equal(C.betaChannelFileName(true, 'win32', 'x64'), 'beta.yml');
  assert.equal(C.betaChannelFileName(false, 'linux', 'arm64'), 'latest-linux-arm64.yml');
  assert.equal(C.betaChannelFileName(true, ' Linux ', ' ARM64 '), 'beta-linux-arm64.yml');
  assert.equal(C.betaChannelFileName(false, 'darwin', 'x64'), 'latest-mac.yml');
  assert.equal(C.betaChannelFileName(true, 'linux', 'x64'), 'beta-linux.yml');
  assert.equal(C.betaChannelFileName(false, null, null), 'latest.yml');
  assert.equal(C.betaChannelFileName(true, 'linux', 'bogus'), 'beta-linux.yml');
  assert.equal(C.betaChannelFileName(false, 'linux', 'ppc64'), 'latest-linux-ppc64.yml'); // ПDH1306D16-ZDC06
});

test('п.55 IPC-реестр subject-first остался в родителе', () => {
  assert.equal(A.ipcDomain('request-ai-session-analysis'), 'stats');
  assert.equal(A.ipcDomain('request-ai-account-summary'), 'account');
  assert.equal(A.ipcDomain('estate-open'), 'app');
});

test('реэкспорт === и порядок 39 ключей API section-a4 прежний', () => {
  assert.equal(A.TOUR_STEPS, C.TOUR_STEPS);
  assert.equal(A.tourShouldShow, C.tourShouldShow);
  assert.equal(A.effectiveBetaChannel, C.effectiveBetaChannel);
  assert.equal(A.betaChannelFileName, C.betaChannelFileName);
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

test('регистрация: build.files/asar/startup/catch, grandfathered убрана', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a4-core5.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a4-core4.js') < pkg.build.files.indexOf('section-a4-core5.js'),
  );
  assert.ok(
    pkg.build.files.indexOf('section-a4-core5.js') < pkg.build.files.indexOf('section-a4.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a4-core5.js'), true);
  assert.ok(ordering.indexOf('section-a4-core4.js') < ordering.indexOf('section-a4-core5.js'));
  assert.ok(ordering.indexOf('section-a4-core5.js') < ordering.indexOf('section-a4.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a4-core5.js'"), true);
  assert.ok(startup.indexOf("'section-a4-core4.js'") < startup.indexOf("'section-a4-core5.js'"));
  assert.ok(startup.indexOf("'section-a4-core5.js'") < startup.indexOf("'section-a4.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a4-core5.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a4-core5.js'], {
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
    fs.readFileSync(path.join(SRC, 'section-a4-core5.js'), 'utf8').split('\n').length - 1;
  assert.ok(
    coreLines <= capFor('section-a4-core5.js', 600),
    'section-a4-core5.js сверх cap: ' + coreLines + ' строк',
  ); // фаза32
  const parentLines =
    fs.readFileSync(path.join(SRC, 'section-a4.js'), 'utf8').split('\n').length - 1;
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
});
