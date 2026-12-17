// section-a4-core4.test.cjs — 2.3.0, распил порция 3:
// section-a4.js 1165->649 одним новым модулем
// section-a4-core4.js (542: п.67 OCR-клиент, п.72 бенчмарк,
// п.73/74 обратная связь, п.75 справка, п.80 deep-link, п.81
// сезон, п.82 i18n-линт дословно; ≤600 и цель ≤550 достигнута,
// псевдо-локализация п.82 осталась в родителе), родитель всё
// ещё >600 — запись grandfathered НЕ убрана, cap снижен
// 1165->649 до факта, baseline не поднят, распил продолжается
// следующими порциями. Известные значения (golden всего API 37
// ключей снят до распила и совпал после, timestamp exportedAt
// исключён), реэкспорт API section-a4 (===, порядок ключей
// прежний, FEEDBACK_KINDS/HELP_ARTICLES — копии-геттеры),
// IPC-реестр subject-first остался в родителе, регистрация в
// упаковке/startup/catch-baseline. Чистый CJS main, не
// UMD/renderer и не подпись/ключи — index.html и minify
// SENSITIVE не трогаются.
// 2.3.0 ужатие: core4 вырос до 572 (тест ≤550 красный) — п.80
// deep-link (70 строк) дословно в section-a4-core6.js (76->151,
// влезает, core7 не нужен; регистрация core6 уже была перед
// core3/core4/родителем в build/asar/startup/catch). После
// biome-формата core4 509 ≤540, API/golden прежние (=== по
// цепочке родитель->core4->core6), baseline не поднят.
// Запуск: node --test tools/section-a4-core4.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const A = require('../section-a4.js'); // родитель первым: BOM-патч JSON.parse
const C = require('../section-a4-core4.js');
const C6 = require('../section-a4-core6.js');

test('п.67 OCR-клиент: фолбэк, полный текст, stop терминальный', async () => {
  const ocr = C.createOcrClient({
    fork: () => {
      throw new Error('no fork');
    },
    fallback: async () => ({ names: ['IS-7', 'E 75'], confidence: 88 }),
    fallbackText: async () => ({ text: 'Победа', truncated: false }),
  });
  assert.deepEqual(await ocr.recognize('x.png', [[{ x: 1, y: 2, w: 3, h: 4 }]]), {
    names: ['IS-7', 'E 75'],
    confidence: 88,
  });
  assert.deepEqual(await ocr.recognizeText('x.png'), { text: 'Победа', truncated: false });
  assert.equal(ocr.running(), false);
  ocr.stop();
  await assert.rejects(ocr.recognize('x.png', []), /OCR client stopped/);
});

test('п.72 бенчмарк и п.73/74 обратная связь: известные значения', () => {
  assert.equal(C.median([3, 1, 2, 4]), 2.5);
  assert.equal(C.median('не массив'), null);
  assert.deepEqual(C.benchVerdict([100, 120, 110], 200), {
    runs: 3,
    medianMs: 110,
    budgetMs: 200,
    ok: true,
  });
  assert.deepEqual(C.benchVerdict([], 200), { runs: 0, medianMs: null, budgetMs: 200, ok: null });
  assert.deepEqual(C.FEEDBACK_KINDS, ['bug', 'idea', 'vote', 'other']);
  assert.deepEqual(C.VOTE_OPTIONS, ['widget', 'stats', 'quests', 'ai', 'site']);
  assert.deepEqual(C.validateFeedback({ kind: 'vote', vote: 'widget' }), {
    ok: true,
    feedback: { kind: 'vote', vote: 'widget', text: '' },
  });
  assert.equal(C.validateFeedback({ kind: 'nope', text: 'x' }).ok, false);
});

test('п.75 справка: поиск и копии статей', () => {
  assert.equal(C.HELP_ARTICLES.length, 8);
  assert.deepEqual(
    C.searchHelp('виджет').map((a) => a.id),
    ['widget', 'session'],
  );
  assert.equal(C.searchHelp('').length, 8);
  const copy = C.searchHelp('ключ')[0];
  copy.title = 'мутация';
  assert.notEqual(C.HELP_ARTICLES[0].title, 'мутация');
});

test('п.80 deep-link и п.81 сезон: известные значения', () => {
  assert.deepEqual(C.DEEP_LINK_TABS, [
    'main',
    'session',
    'vehicles',
    'settings',
    'diagnostics',
    'progress',
    'games', // Ф31
  ]);
  assert.deepEqual(C.parseDeepLink('blitz-stats://tab/session'), {
    action: 'tab',
    tab: 'session',
  });
  assert.deepEqual(C.parseDeepLink('blitz-stats://tank/123'), { action: 'tank', tankId: 123 });
  assert.equal(C.parseDeepLink('blitz-stats://tab/session?x=1'), null);
  assert.equal(C.deepLinkFromArgv(['exe', '--', 'blitz-stats://tab/session']), null);
  assert.deepEqual(C.deepLinkFromArgv(['exe', 'blitz-stats://widget']), { action: 'widget' });
  assert.deepEqual(C.seasonOf('2026-12-13'), { id: 'winter', title: 'Зимний сезон' });
  assert.equal(C.seasonOf('2026-02-31'), null);
  const quests = C.seasonalQuests({ sessionBattles: 30, sessionWins: 16 }, '2026-12-13');
  assert.deepEqual(
    quests.quests.map((q) => [q.id, q.progress, q.done]),
    [
      ['winter-battles-25', 25, true],
      ['winter-wins-15', 15, true],
    ],
  );
});

test('п.82 i18n-линт: плейсхолдеры и лишние ключи', () => {
  assert.deepEqual(C.i18nLint({ ru: { a: 'Привет {name}' }, en: { a: 'Hi {name}' } }), {
    ok: true,
    problems: [],
  });
  assert.equal(C.i18nLint({ ru: { a: 'Привет {name}' }, en: { a: 'Hi' } }).ok, false);
  assert.equal(C.i18nLint({ ru: { a: 'x' }, en: { a: 'y', constructor: 'z' } }).ok, false);
});

test('п.55 IPC-реестр subject-first остался в родителе', () => {
  assert.equal(A.ipcDomain('request-ai-session-analysis'), 'stats');
  assert.equal(A.ipcDomain('request-ai-account-summary'), 'account');
  assert.equal(A.ipcDomain('estate-open'), 'app');
});

test('реэкспорт === и порядок 41 ключа API section-a4', () => {
  /* П25CI-PE06/PE08: +2 ключа */
  assert.equal(A.createOcrClient, C.createOcrClient);
  assert.equal(A.median, C.median);
  assert.equal(A.benchVerdict, C.benchVerdict);
  assert.equal(A.VOTE_OPTIONS, C.VOTE_OPTIONS);
  assert.equal(A.validateFeedback, C.validateFeedback);
  assert.equal(A.searchHelp, C.searchHelp);
  assert.equal(A.DEEP_LINK_TABS, C.DEEP_LINK_TABS);
  assert.equal(A.parseDeepLink, C.parseDeepLink);
  assert.equal(A.deepLinkFromArgv, C.deepLinkFromArgv);
  assert.equal(A.cleanPendingDeepLink, C.cleanPendingDeepLink);
  assert.equal(A.argvFlagBeforeDashDash, C.argvFlagBeforeDashDash);
  assert.equal(A.seasonOf, C.seasonOf);
  assert.equal(A.seasonalQuests, C.seasonalQuests);
  assert.equal(A.i18nLint, C.i18nLint);
  // п.80 в core6: идентичность по всей цепочке реэкспорта.
  assert.equal(C.DEEP_LINK_TABS, C6.DEEP_LINK_TABS);
  assert.equal(C.parseDeepLink, C6.parseDeepLink);
  assert.equal(C.deepLinkFromArgv, C6.deepLinkFromArgv);
  // Копии-геттеры: наружу не сам массив core4.
  assert.deepEqual(A.FEEDBACK_KINDS, C.FEEDBACK_KINDS);
  assert.notEqual(A.FEEDBACK_KINDS, C.FEEDBACK_KINDS);
  assert.deepEqual(A.HELP_ARTICLES, C.HELP_ARTICLES);
  assert.notEqual(A.HELP_ARTICLES, C.HELP_ARTICLES);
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
    'scrubExactLiveSecrets', // Ф31
    'median',
    'benchVerdict',
    'VOTE_OPTIONS',
    'validateFeedback',
    'searchHelp',
    'DEEP_LINK_TABS',
    'parseDeepLink',
    'deepLinkFromArgv',
    'deepLinksFromArgv', // П23S-BD10
    'cleanPendingDeepLink', // П25CI-PE06
    'argvFlagBeforeDashDash', // П25CI-PE08
    'replayPathsFromArgv', // П23S-BD03
    'licensePathsFromArgv',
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
  assert.equal(pkg.build.files.includes('section-a4-core4.js'), true);
  assert.equal(pkg.build.files.includes('section-a4-core6.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a4-core6.js') < pkg.build.files.indexOf('section-a4-core4.js'),
    'ядро core6 перед core4/родителем в build.files',
  );
  assert.ok(
    pkg.build.files.indexOf('section-a4-core3.js') < pkg.build.files.indexOf('section-a4-core4.js'),
  );
  assert.ok(
    pkg.build.files.indexOf('section-a4-core4.js') < pkg.build.files.indexOf('section-a4.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a4-core4.js'), true);
  assert.ok(ordering.indexOf('section-a4-core6.js') < ordering.indexOf('section-a4-core4.js'));
  assert.ok(ordering.indexOf('section-a4-core4.js') < ordering.indexOf('section-a4.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a4-core4.js'"), true);
  assert.ok(startup.indexOf("'section-a4-core6.js'") < startup.indexOf("'section-a4-core4.js'"));
  assert.ok(startup.indexOf("'section-a4-core4.js'") < startup.indexOf("'section-a4.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a4-core4.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a4-core4.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.deepEqual(catchBaseline.files['section-a4-core6.js'], {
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
    fs.readFileSync(path.join(SRC, 'section-a4-core4.js'), 'utf8').split('\n').length - 1;
  assert.ok(
    coreLines <= capFor('section-a4-core4.js', 600),
    'section-a4-core4.js сверх cap: ' + coreLines + ' строк',
  ); // фаза32
  const core6Lines =
    fs.readFileSync(path.join(SRC, 'section-a4-core6.js'), 'utf8').split('\n').length - 1;
  assert.ok(core6Lines <= 600, 'section-a4-core6.js: ' + core6Lines + ' строк');
  const parentLines =
    fs.readFileSync(path.join(SRC, 'section-a4.js'), 'utf8').split('\n').length - 1;
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
  assert.ok(parentLines < 1165, 'родитель уменьшился: ' + parentLines);
});

test('ПLV3-230: второй JSON-документ после примитивного корня — отказ', () => {
  for (const bad of ['123 456', 'true false', 'null null', '{"a":1} 2', '[1] [2]', '"x" "y"']) {
    assert.ok(C6.hasDuplicateJsonKeys(bad), bad); // Ф31: trailing — отказ
  }
  assert.equal(C6.hasDuplicateJsonKeys('123'), false);
  assert.equal(C6.hasDuplicateJsonKeys('{"a":1} '), false);
});
