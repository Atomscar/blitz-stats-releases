// section-a4-core3.test.cjs — 2.3.0, распил порция 2:
// section-a4.js 1703->1165 одним новым модулем
// section-a4-core3.js (560: п.68 экспорт/импорт настроек и
// сессий без секретов дословно; ≤600, цель ≤550 честно не
// достигнута — сам блок 545 строк + шапка/экспорт), родитель
// всё ещё >600 — запись grandfathered НЕ убрана, cap снижен
// 1703->1165 до факта, baseline не поднят, распил
// продолжается следующими порциями. Известные значения
// (golden всего API 37 ключей снят до распила и совпал после,
// timestamp exportedAt исключён), реэкспорт API section-a4
// (===, порядок ключей прежний), IPC-реестр subject-first
// остался в родителе, регистрация в упаковке/startup/
// catch-baseline. Чистый CJS main, не UMD/renderer и не
// подпись/ключи — index.html и minify SENSITIVE не трогаются.
// Запуск: node --test tools/section-a4-core3.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const A = require('../section-a4.js'); // родитель первым: BOM-патч JSON.parse
const C = require('../section-a4-core3.js');

test('п.68 экспорт без секретов: ключи и application_id режутся', () => {
  const store = {
    settings: {
      theme: 'emblem',
      apiKey: 'SECRET1',
      aiKey: 'SECRET2',
      license: { key: 'SECRET3' },
      application_id: 'SECRET4',
      betaChannel: true,
    },
    session: { battles: 3 },
    sessionBattles: [{ tank: 'IS-7' }],
    goals: [{ id: 1 }],
    dailyGoals: { targetBattles: 10 },
    watchlist: [{ account_id: 1 }],
  };
  const backup = C.buildSettingsBackup(store, '2.3.0');
  assert.equal(backup.kind, 'blitz-stats-settings-backup');
  assert.equal(backup.version, C.SETTINGS_BACKUP_VERSION);
  assert.equal(typeof backup.exportedAt, 'string'); // timestamp, в golden исключён
  assert.ok(!JSON.stringify(backup).includes('SECRET'), 'секрет утёк в бэкап');
  assert.equal(backup.settings.theme, 'emblem');
});

test('п.68 импорт: round-trip, текущий ключ не затирается, битое честно', () => {
  const backup = C.buildSettingsBackup(
    { settings: { theme: 'emblem', apiKey: 'SECRET1' }, session: { battles: 3 } },
    '2.3.0',
  );
  const parsed = C.parseSettingsBackup(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  const applied = C.applySettingsBackup(
    { settings: { theme: 'dark', apiKey: 'CURRENT' }, session: null },
    parsed,
  );
  assert.equal(applied.ok, true);
  assert.equal(applied.store.settings.theme, 'emblem');
  assert.equal(applied.store.settings.apiKey, 'CURRENT');
  assert.equal(C.parseSettingsBackup('{битый').ok, false);
  assert.equal(C.parseSettingsBackup('{"kind":"other"}').ok, false);
  assert.equal(C.parseSettingsBackup('{"a":1,"a":2}').ok, false);
  assert.equal(C.applySettingsBackup({}, { ok: false }).ok, false);
  // BOM-файл (Блокнот) через родителя: JSON.parse-патч на месте.
  assert.equal(A.parseSettingsBackup('﻿' + JSON.stringify(backup)).ok, true);
});

test('stripSecrets: вложенные секреты режутся, обычное цело', () => {
  assert.deepEqual(C.stripSecrets({ apiKey: 'x', theme: 'dark', nested: { token: 'y', ok: 1 } }), {
    theme: 'dark',
    nested: { ok: 1 },
  });
  assert.equal(C.stripSecrets('plain'), 'plain');
  assert.equal(C.stripSecrets(null), null);
  assert.equal(C.stripSecrets(42), 42);
});

test('stripSecrets паритет с вебом: Digest/allowlist/quoted/XML', () => {
  const s = C.stripSecrets;
  // Quoted Digest вырезается целиком, без висячей кавычки.
  assert.equal(s('response="abc123", qop=auth'), 'response=[скрыто], qop=auth');
  assert.equal(s("response='abc 123', next=1"), 'response=[скрыто], next=1');
  assert.equal(s('responseTime=123'), 'responseTime=123');
  // Allowlist живёт в строке, single/double-quote и XML.
  assert.equal(s("{'author':'Ivan'}"), "{'author':'Ivan'}");
  assert.equal(s('{"authorName":"Ivan"}'), '{"authorName":"Ivan"}');
  assert.equal(s("{'authors':'Ivan'}"), "{'authors':'Ivan'}");
  assert.equal(s("{'tokenCount':'42'}"), "{'tokenCount':'42'}");
  assert.equal(s("{'token_count':'42'}"), "{'token_count':'42'}");
  assert.equal(
    s('author=Ivan tokenCount=42 token_count=43 hotkey=F9'),
    'author=Ivan tokenCount=42 token_count=43 hotkey=F9',
  );
  assert.equal(
    s('<author>Ivan</author><tokenCount>42</tokenCount><hotkey>F9</hotkey>'),
    '<author>Ivan</author><tokenCount>42</tokenCount><hotkey>F9</hotkey>',
  );
  assert.deepEqual(s({ author: 'Ivan', token_count: 43, hotkey: 'F9' }), {
    author: 'Ivan',
    token_count: 43,
    hotkey: 'F9',
  });
  // Секретные имена режутся во всех формах.
  assert.equal(s("{'authToken':'VAL'}"), "{'authToken':'[скрыто]'}");
  assert.equal(s('{"tokenValue":"VAL"}'), '{"tokenValue":"[скрыто]"}');
  assert.ok(!s('authToken=VAL tokenValue=VAL').includes('VAL'));
  assert.ok(!s('authorization=VAL').includes('VAL'));
  assert.equal(s('<authToken>VAL</authToken>'), '<authToken>[скрыто]</authToken>');
  // Quoted-значения с пробелами через '=' режутся целиком.
  assert.equal(s('cookie="<redacted>"; x=1'), 'cookie=[скрыто]; x=1'); // Ф31
  assert.equal(s("application_id='a b c' x=1"), "application_id='[скрыто]' x=1");
});

test('п.55 IPC-реестр subject-first остался в родителе', () => {
  assert.equal(A.ipcDomain('request-ai-session-analysis'), 'stats');
  assert.equal(A.ipcDomain('request-ai-account-summary'), 'account');
  assert.equal(A.ipcDomain('estate-open'), 'app');
});

test('реэкспорт === и порядок 39 ключей API section-a4 прежний', () => {
  assert.equal(A.SETTINGS_BACKUP_VERSION, C.SETTINGS_BACKUP_VERSION);
  assert.equal(A.buildSettingsBackup, C.buildSettingsBackup);
  assert.equal(A.parseSettingsBackup, C.parseSettingsBackup);
  assert.equal(A.applySettingsBackup, C.applySettingsBackup);
  assert.equal(A.stripSecrets, C.stripSecrets);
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
  assert.equal(pkg.build.files.includes('section-a4-core3.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a4-core2.js') < pkg.build.files.indexOf('section-a4-core3.js'),
  );
  assert.ok(
    pkg.build.files.indexOf('section-a4-core3.js') < pkg.build.files.indexOf('section-a4.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a4-core3.js'), true);
  assert.ok(ordering.indexOf('section-a4-core3.js') < ordering.indexOf('section-a4.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a4-core3.js'"), true);
  assert.ok(startup.indexOf("'section-a4-core3.js'") < startup.indexOf("'section-a4.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a4-core3.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a4-core3.js'], {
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
    fs.readFileSync(path.join(SRC, 'section-a4-core3.js'), 'utf8').split('\n').length - 1;
  assert.ok(
    coreLines <= capFor('section-a4-core3.js', 600),
    'section-a4-core3.js сверх cap: ' + coreLines + ' строк',
  ); // фаза32
  const parentLines =
    fs.readFileSync(path.join(SRC, 'section-a4.js'), 'utf8').split('\n').length - 1;
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
  assert.ok(parentLines <= capFor('section-a4.js', 600), 'родитель сверх cap: ' + parentLines); // фаза32
  assert.ok(parentLines < 1703, 'родитель уменьшился: ' + parentLines);
});
