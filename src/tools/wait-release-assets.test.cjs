// Blitz Stats — тесты ожидания ассетов релиза (2.2.8, пакет П0).
// Запуск: node --test tools/wait-release-assets.test.cjs
// Гонка 2.2.7: smoke/Size limit стартовали от публикации pre-release
// до загрузки ассетов и падали за ~11 с. Логика ожидания проверяется
// на моке GitHub API без сети.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Wait = requireHere('./wait-release-assets.js');

function assetsFor(_version, names) {
  // Реалистичные размеры: 1-байтный ассет wait больше не засчитывает (HE18).
  const sizeOf = (name) =>
    name.endsWith('.exe') ? 90000000 : name.endsWith('.zip') ? 5000000 : 1000;
  return names.map((name) => ({ name: name, size: sizeOf(name), state: 'uploaded' }));
}

test('ожидаемые ассеты: Setup exe + blockmap + Portable + repair zip', () => {
  assert.deepEqual(Wait.expectedAssetNames('2.2.8'), [
    'BlitzStats-Setup-2.2.8.exe',
    'BlitzStats-Setup-2.2.8.exe.blockmap',
    'BlitzStats-Portable-2.2.8.exe', // П25CW-QS04
    'BlitzStats-Repair-2.2.8.zip',
  ]);
  assert.deepEqual(Wait.expectedAssetNames('v2.2.8'), Wait.expectedAssetNames('2.2.8'));
});

test('missingAssets: нет ассетов / догружается / нулевой размер — всё «нет»', () => {
  const expected = Wait.expectedAssetNames('2.2.8');
  assert.deepEqual(Wait.missingAssets([], expected), expected);
  assert.deepEqual(Wait.missingAssets(null, expected), expected);
  const partial = assetsFor('2.2.8', [expected[0]]);
  assert.deepEqual(Wait.missingAssets(partial, expected), [expected[1], expected[2], expected[3]]); // П25CW-QS04 Portable
  const uploading = assetsFor('2.2.8', expected).map((a) => ({ ...a, state: 'starter' }));
  assert.deepEqual(Wait.missingAssets(uploading, expected), expected);
  const zero = expected.map((name) => ({ name: name, size: 0, state: 'uploaded' }));
  assert.deepEqual(Wait.missingAssets(zero, expected), expected);
  assert.deepEqual(Wait.missingAssets(assetsFor('2.2.8', expected), expected), []);
});

test('parseArgs: версия/тег/таймауты', () => {
  const a = Wait.parseArgs(['--version', '2.2.8']);
  assert.equal(a.tag, 'v2.2.8');
  assert.equal(a.timeoutSec, 900);
  const b = Wait.parseArgs(['--tag', 'v2.2.7', '--timeout-sec', '60', '--interval-sec', '5']);
  assert.equal(b.version, '2.2.7');
  assert.equal(b.timeoutSec, 60);
  assert.equal(b.intervalSec, 5);
});

test('waitForAssets: ассеты появляются на третьей попытке — OK, не падение', async () => {
  const expected = Wait.expectedAssetNames('2.2.8');
  const responses = [
    { status: 404, ok: false }, // релиз ещё не создан
    {
      status: 200,
      ok: true,
      json: async () => ({ tag_name: 'v2.2.8', assets: assetsFor('2.2.8', [expected[0]]) }),
    },
    {
      status: 200,
      ok: true,
      json: async () => ({ tag_name: 'v2.2.8', assets: assetsFor('2.2.8', expected) }),
    },
  ];
  let calls = 0;
  let now = 0;
  const res = await Wait.waitForAssets(
    {
      version: '2.2.8',
      tag: 'v2.2.8',
      repo: 'Atomscar/blitz-stats-releases',
      timeoutSec: 900,
      intervalSec: 15,
    },
    {
      fetchFn: async () => responses[Math.min(calls++, responses.length - 1)],
      sleepFn: async (ms) => {
        now += ms;
      },
      nowFn: () => now,
      log: () => {},
    },
  );
  assert.equal(res.ok, true);
  assert.equal(res.attempts, 3);
});

test('waitForAssets: ассетов нет до таймаута — понятная ошибка, не «битый установщик»', async () => {
  let now = 0;
  const res = await Wait.waitForAssets(
    {
      version: '2.2.8',
      tag: 'v2.2.8',
      repo: 'Atomscar/blitz-stats-releases',
      timeoutSec: 30,
      intervalSec: 15,
    },
    {
      fetchFn: async () => ({
        status: 200,
        ok: true,
        json: async () => ({ tag_name: 'v2.2.8', assets: [] }),
      }),
      sleepFn: async (ms) => {
        now += ms;
      },
      nowFn: () => now,
      log: () => {},
    },
  );
  assert.equal(res.ok, false);
  assert.ok(res.message.includes('незавершённая публикация'), res.message);
  assert.ok(res.message.includes('перезапустите workflow'), res.message);
});

// Фаза 57 фронт O: deadlock smoke/prerelease. Stable-релиз до promote
// законно prerelease=true; smoke получает явный --allow-prerelease,
// дефолт строгий, draft не засчитывается и с флагом.
async function waitOnce(release, extraOpts) {
  let now = 0;
  return Wait.waitForAssets(
    {
      version: '2.3.0',
      tag: 'v2.3.0',
      repo: 'Atomscar/blitz-stats-releases',
      timeoutSec: 30,
      intervalSec: 15,
      ...(extraOpts || {}),
    },
    {
      fetchFn: async () => ({ status: 200, ok: true, json: async () => release }),
      sleepFn: async (ms) => {
        now += ms;
      },
      nowFn: () => now,
      log: () => {},
    },
  );
}

function releaseFixture(extra) {
  return {
    tag_name: 'v2.3.0',
    draft: false,
    prerelease: true,
    assets: assetsFor('2.3.0', Wait.expectedAssetNames('2.3.0')),
    ...(extra || {}),
  };
}

test('parseArgs: --allow-prerelease по умолчанию выключен, дубль — ошибка', () => {
  assert.equal(Wait.parseArgs(['--version', '2.3.0']).allowPrerelease, false);
  assert.equal(Wait.parseArgs(['--version', '2.3.0', '--allow-prerelease']).allowPrerelease, true);
  assert.throws(() => Wait.parseArgs(['--allow-prerelease', '--allow-prerelease']), /повторяется/);
});

test('waitForAssets: stable prerelease=true + --allow-prerelease — OK (этап smoke)', async () => {
  const res = await waitOnce(releaseFixture(), { allowPrerelease: true });
  assert.equal(res.ok, true);
  assert.equal(res.version, '2.3.0');
});

test('waitForAssets: stable prerelease=true без флага — красный (дефолт строгий)', async () => {
  const res = await waitOnce(releaseFixture());
  assert.equal(res.ok, false);
  assert.ok(res.message.includes('prerelease'), res.message);
});

test('waitForAssets: draft + --allow-prerelease — красный, draft не засчитывается', async () => {
  const res = await waitOnce(releaseFixture({ draft: true }), { allowPrerelease: true });
  assert.equal(res.ok, false);
});

test('waitForAssets: флаг не ослабляет обратное — beta с prerelease=false красный', async () => {
  const beta = {
    tag_name: 'v2.3.0-beta.1',
    draft: false,
    prerelease: false,
    assets: assetsFor('2.3.0-beta.1', Wait.expectedAssetNames('2.3.0-beta.1')),
  };
  const res = await waitOnce(beta, {
    version: '2.3.0-beta.1',
    tag: 'v2.3.0-beta.1',
    allowPrerelease: true,
  });
  assert.equal(res.ok, false);
  assert.ok(res.message.includes('prerelease'), res.message);
});

// П23WA234 (QC 20:19): шапка обещала вызывающих, которых в дереве
// приложения нет. Сторож: шапка называет workflow зеркала поименно,
// а где workflow рядом есть — вызовы на месте поименно.
test('П23WA234: вызывающие ожидания ассетов названы и на месте', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const header = fs.readFileSync(path.join(__dirname, 'wait-release-assets.js'), 'utf8');
  assert.ok(header.includes('windows-smoke-test.yml'), 'шапка не называет smoke поименно');
  assert.ok(header.includes('size-limit.yml'), 'шапка не называет size-limit поименно');
  const candidates = [
    path.join(__dirname, '..', '..', '.github', 'workflows'),
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'blitz-stats-release-2.2.4',
      'releases-repo',
      '.github',
      'workflows',
    ),
  ];
  const dir = candidates.find((d) => fs.existsSync(path.join(d, 'windows-smoke-test.yml')));
  if (!dir) return;
  const smoke = fs.readFileSync(path.join(dir, 'windows-smoke-test.yml'), 'utf8');
  assert.ok(
    smoke.includes('wait-release-assets.js') && smoke.includes('--allow-prerelease'),
    'smoke не вызывает ожидание ассетов с флагом поименно',
  );
  const size = fs.readFileSync(path.join(dir, 'size-limit.yml'), 'utf8');
  assert.ok(size.includes('wait-release-assets.js'), 'size-limit не вызывает ожидание поименно');
  assert.ok(!size.includes('--allow-prerelease'), 'size-limit ослаблен флагом поименно');
});
