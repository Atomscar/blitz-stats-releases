// phase23-frontBO.test.cjs — ремонт DH1144-FV/FW/FX (фаза 23, фронт BO), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ota = require('../ota-max230.js');
const ua = require('../update-attempts-core230.js');
const { wgApiErrorMessage } = require('../main-core230.js');
const { coalesceSearch } = require('../main-core2-230.js');
const validate = require('../renderer/advice-validate230.js').validateRussianAdvice;
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pad = ' Держись за укрытие и не отдавай позицию в начале боя, сохраняй темп до конца боя.'; // Ф31: без сущностей без факта (прочность)

test('FV01: oldStore сверяет ассет с версией, «.exe» не установщик', () => {
  const gh = (v, f) =>
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' + v + '/' + f;
  const decide = (version, downloadUrl) =>
    ota.oldStoreUpdateDecision({
      updateAvailable: { version, downloadUrl },
      currentVersion: '2.3.0',
      compare: ota.compareVersions,
    });
  assert.equal(decide('2.3.1', gh('2.2.9', 'BlitzStats-Setup-2.2.9.exe')).action, 'clear');
  assert.equal(decide('2.3.1', gh('2.3.1', 'BlitzStats-Setup-2.3.1.exe')).action, 'keep-unchecked');
  assert.equal(
    ota.channelAssetMatchesVersion(
      'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/.exe',
      '2.3.1',
    ),
    false,
  );
  assert.match(main, /asset-version-mismatch/);
});

test('FV02-FV04: marker-дубли, retry-статус, строгий semver', () => {
  assert.equal(
    ua.parseInstallerMarker(
      '{"schemaVersion":1,"attemptId":"aaaaaaaa","toVersion":"2.3.0","phase":"failed","phase":"completed"}',
      { attemptId: 'aaaaaaaa' },
    ),
    null,
  );
  assert.equal(ota.downloadErrorRetryable(new Error('connection reset after 403 bytes')), true);
  assert.equal(ota.downloadErrorRetryable({ statusCode: '404' }), false);
  assert.equal(ota.downloadErrorRetryable({ statusCode: 429 }), true);
  assert.equal(ua.cleanVersion('02.3.0'), null);
  assert.equal(ua.cleanVersion('2.3.0-beta'), '2.3.0-beta');
});

test('FV05-FV07: журнал согласован, события и байты, русские режимы', () => {
  const bad = ua.normalizeAttempt({
    attemptId: 'aaaaaaaa',
    startedAt: 1,
    outcome: 'completed',
    phase: 'checking',
    integrity: { ok: false, badCount: 5 },
  });
  assert.equal(bad.outcome, 'partial');
  assert.equal(bad.installKind, 'partial');
  assert.equal(bad.repairAction, 'repair-integrity');
  const bytes = ua.normalizeAttempt({
    attemptId: 'aaaaaaaa',
    startedAt: 1,
    percent: 100,
    bytesDownloaded: 200,
    bytesTotal: 100,
    events: [
      { at: 300, phase: 'completed' },
      { at: 200, phase: 'checking' },
      { at: 300, phase: 'completed' },
    ],
  });
  assert.equal(bytes.bytesDownloaded, null);
  assert.deepEqual(
    bytes.events.map((e) => e.phase),
    ['checking', 'completed'],
  );
  assert.ok(
    !/\bmanual\b|\bportable\b/.test(
      ua.summaryText({ attemptId: 'aaaaaaaa', startedAt: 1, mode: 'portable' }),
    ),
  );
});

test('FV08: YAML-формы stagingPercentage', () => {
  assert.equal(ota.stagingFromYmlText('stagingPercentage: &a 50').pct, 50);
  assert.equal(ota.stagingFromYmlText('stagingPercentage: !!int 0x32').pct, 50);
  assert.equal(ota.stagingFromYmlText('stagingPercentage: 0o62').pct, 50);
  assert.equal(ota.stagingFromYmlText('stagingPercentage: 0xZZ').kind, 'invalid');
});

test('FW04/FW09: факты, а не инструкция/имя танка; отрицательный процент', () => {
  assert.equal(
    validate(
      'Твой винрейт 90%, это отличный результат, продолжай так же.' + pad,
      'по-русски винрейт 61,95%, периоды 7/30/90 ещё не накоплены',
    ).ok,
    false,
  );
  assert.equal(
    validate(
      'Твой средний урон 704, это слабый результат по карьере игрока.' + pad,
      'по-русски лучший танк Объект 704, средний урон 1841',
    ).ok,
    false,
  );
  assert.equal(
    validate(
      'Твой винрейт 61,95%, средний урон 1841, держи темп боя.' + pad,
      'по-русски винрейт 61,95%, средний урон 1841',
    ).ok,
    true,
  );
  assert.equal(validate('Твой винрейт -99%, это странный результат по карьере.' + pad).ok, false);
});

test('FX03/FX05: 402 по полю, coalesce скобок только клан', async () => {
  assert.ok(
    !/Аккаунт не найден/.test(
      wgApiErrorMessage(
        { error: { code: 402, message: 'INVALID_CLAN_ID', field: 'clan_id' } },
        'клан',
      ),
    ),
  );
  assert.match(
    wgApiErrorMessage(
      { error: { code: 402, message: 'INVALID_ACCOUNT_ID', field: 'account_id' } },
      'статистика',
    ),
    /Аккаунт не найден/,
  );
  const map = new Map();
  let calls = 0;
  const fn = async (q) => {
    calls++;
    return q;
  };
  await Promise.all([
    coalesceSearch(map, fn, '[ab]', 'eu', 'k'),
    coalesceSearch(map, fn, 'ab', 'eu', 'k'),
  ]);
  assert.equal(calls, 2);
  const map2 = new Map();
  calls = 0;
  await Promise.all([
    coalesceSearch(map2, fn, '[ABC]', 'eu', 'k', 'clan'),
    coalesceSearch(map2, fn, 'abc', 'eu', 'k', 'clan'),
  ]);
  assert.equal(calls, 1);
});

test('FX01/FX04/FX06-FX08: проводка main', () => {
  assert.match(
    main,
    /region == null \|\| region === '' \? SettingsValidate\.validateRegion\(store\.settings\.region\) \|\| 'eu' : SettingsValidate\.validateRegion\(region\)/, // Ф31: пустой регион — из настроек, мусор не подменяется
  );
  assert.match(main, /d\.meta\.count/);
  assert.match(main, /truncated: truncatedP/); // Ф31: усечение поименно
  assert.ok(!/role: typeof m\.role === 'string' \? m\.role : ''/.test(main));
  assert.ok(
    !/const d = JSON\.parse\(body\);/.test(
      main.slice(
        main.indexOf('async function fetchPlayerCareer'),
        main.indexOf('async function fetchPlayerCareer') + 1400,
      ),
    ),
  );
});
