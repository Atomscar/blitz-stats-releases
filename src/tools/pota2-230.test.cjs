// pota2-230.test.cjs — ПОТА2-230 (2.3.0, пакет 5 electron-testing-deep):
// tamper-тесты OTA только на фикстурах в tmp. Канал и настоящий
// latest.yml НЕ трогаются, сеть не нужна, прод-модули не правятся.
// Оракул независимый: подпись проверяется node:crypto по фикстурному
// ключу, sha512/size считаются от фикстурных байтов установщика,
// ожидаемые отказы заданы спецификацией канала (урок 2.1.15 — полный
// https URL; fail-closed подпись; кэш того же размера с чужим
// содержимым — не кэш; краш-луп — откат в безопасный режим).
// Запуск: node --test tools/pota2-230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');

const DeltaBlockmap = require('../delta-blockmap.js');
const DeltaCache = require('../delta-cache.js');
const Stability = require('../stability.js');
const Pr228 = require('../pr228.js');
const OtaMax230 = require('../ota-max230.js');

const SRC = path.join(__dirname, '..');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-pota2-'));
}

// Фикстурный установщик: детерминированные байты, sha512 от них же.
function fixtureInstaller(size) {
  const data = Buffer.alloc(size || 4096);
  let x = 123456789;
  for (let i = 0; i < data.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (x >> 8) & 0xff;
  }
  return {
    data,
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
    size: data.length,
  };
}

function fixtureYml(inst, overrides) {
  const o = overrides || {};
  const version = o.version || '2.3.0';
  const url =
    o.url ||
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' +
      version +
      '/BlitzStats-Setup-' +
      version +
      '.exe';
  const lines = [
    'version: ' + version,
    'files:',
    '  - url: ' + url,
    '    sha512: ' + (o.sha512 || inst.sha512),
    '    size: ' + (o.size == null ? inst.size : o.size),
    '    blockMapSize: ' + (o.blockMapSize == null ? 512 : o.blockMapSize),
    'path: BlitzStats-Setup-' + version + '.exe',
    'sha512: ' + (o.sha512 || inst.sha512),
    "releaseDate: '2026-12-12T00:00:00.000Z'",
    'releaseNotes: "• фикстура"', // П23SN234
    '',
  ];
  if (o.stagingPercentage != null) lines.splice(1, 0, 'stagingPercentage: ' + o.stagingPercentage);
  return lines.join('\n');
}

function signWithFixtureKey(ymlText) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const sig = crypto.sign(null, Buffer.from(ymlText, 'utf8'), privateKey);
  return { publicKey, privateKey, sigB64: sig.toString('base64') };
}

function verify(publicKey, ymlText, sigB64) {
  try {
    return crypto.verify(
      null,
      Buffer.from(String(ymlText), 'utf8'),
      publicKey,
      Buffer.from(String(sigB64 || ''), 'base64'),
    );
  } catch {
    return false;
  }
}

// ---------- Подпись канала: tamper любого поля ломает проверку ----------

test('ПОТА2: целая фикстура latest.yml + подпись фикстурного ключа — verify true', () => {
  const yml = fixtureYml(fixtureInstaller());
  const { publicKey, sigB64 } = signWithFixtureKey(yml);
  assert.equal(verify(publicKey, yml, sigB64), true);
});

test('ПОТА2: подмена sha512 в latest.yml (та же длина) ломает подпись', () => {
  const inst = fixtureInstaller();
  const yml = fixtureYml(inst);
  const { publicKey, sigB64 } = signWithFixtureKey(yml);
  const evilSha = crypto.createHash('sha512').update('evil installer').digest('base64');
  assert.equal(evilSha.length, inst.sha512.length, 'подмена той же длины — не ловится размером');
  const tampered = yml.split(inst.sha512).join(evilSha);
  assert.equal(verify(publicKey, tampered, sigB64), false);
});

test('ПОТА2: подмена версии/URL/size/staging одним байтом ломает подпись', () => {
  const inst = fixtureInstaller();
  const yml = fixtureYml(inst, { stagingPercentage: 10 });
  const { publicKey, sigB64 } = signWithFixtureKey(yml);
  const variants = [
    yml.replace('version: 2.3.0', 'version: 2.3.1'),
    yml.replace('version: 2.3.0', 'version: 9.9.9'),
    yml.replace('github.com/Atomscar', 'github.com/Evilscar'),
    yml.replace('size: ' + inst.size, 'size: ' + (inst.size + 1)),
    yml.replace('stagingPercentage: 10', 'stagingPercentage: 100'),
    yml.replace('stagingPercentage: 10', 'stagingPercentage: 0'),
    yml + '# комментарий после подписи\n',
    yml.replace('\n', '\r\n'),
  ];
  for (const v of variants) {
    assert.notEqual(v, yml);
    assert.equal(verify(publicKey, v, sigB64), false, JSON.stringify(v.slice(0, 60)));
  }
});

test('ПОТА2: чужая подпись, мусор и обрезанная подпись — отказ, не краш', () => {
  const yml = fixtureYml(fixtureInstaller());
  const mine = signWithFixtureKey(yml);
  const foreign = signWithFixtureKey(yml);
  assert.equal(verify(mine.publicKey, yml, foreign.sigB64), false, 'подпись другого ключа');
  assert.equal(verify(mine.publicKey, yml, ''), false);
  assert.equal(verify(mine.publicKey, yml, '!!!not-base64!!!'), false);
  assert.equal(verify(mine.publicKey, yml, mine.sigB64.slice(0, 20)), false, 'обрезана');
  const flipped = Buffer.from(mine.sigB64, 'base64');
  flipped[0] ^= 0xff;
  assert.equal(verify(mine.publicKey, yml, flipped.toString('base64')), false, 'байт перевёрнут');
});

test('ПОТА2: вшитый в main.js публичный ключ — Ed25519, мусорная подпись не проходит', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const m = main.match(/const LATEST_YML_PUBLIC_KEY_PEM = '([^']+)'/);
  assert.ok(m, 'LATEST_YML_PUBLIC_KEY_PEM найден в main.js');
  // В клиенте — ТОЛЬКО публичный ключ проверки подписи; приватный
  // ключ подписи канала в main.js был бы P0 (подпись канала мог бы
  // подделать любой получатель приложения).
  assert.ok(m[1].includes('BEGIN PUBLIC KEY'), 'вшит именно публичный ключ');
  assert.ok(!main.includes('BEGIN PRIVATE KEY'), 'приватного ключа в main.js нет');
  const pem = m[1].replace(/\\n/g, '\n');
  const key = crypto.createPublicKey(pem);
  assert.equal(key.asymmetricKeyType, 'ed25519');
  const yml = fixtureYml(fixtureInstaller());
  const fixture = signWithFixtureKey(yml);
  // Подпись фикстурного ключа НЕ должна проходить по боевому ключу.
  assert.equal(verify(key, yml, fixture.sigB64), false);
  assert.equal(verify(key, yml, Buffer.alloc(64).toString('base64')), false);
  // Причина bad-signature теперь живёт не литералом в main.js, а в
  // ota-max230.js (OTA-MAX230 вынес проверку подписи из main.js):
  // проверяем поведение продуктового модуля по вшитому ключу, а не
  // наличие строки. Чужая подпись — отказ с причиной bad-signature.
  const verdict = OtaMax230.verifyChannelSignatureText(yml, fixture.sigB64, pem);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'bad-signature');
  const garbage = OtaMax230.verifyChannelSignatureText(
    yml,
    Buffer.alloc(64).toString('base64'),
    pem,
  );
  assert.equal(garbage.ok, false);
  assert.equal(garbage.reason, 'bad-signature');
  // Fail-closed проводка на месте: main.js делегирует проверку
  // подписи в ota-max230 по вшитому ключу, плохая подпись блокирует
  // скачивание (verifyChannelSignature останавливает загрузку).
  assert.ok(
    main.includes(
      'OtaMax230.verifyChannelSignatureText(text, signatureB64, LATEST_YML_PUBLIC_KEY_PEM)',
    ),
    'verifyLatestYmlSignature делегирует в ota-max230 по вшитому ключу',
  );
  assert.ok(
    main.includes('async function verifyChannelSignature()'),
    'verifyChannelSignature в main.js',
  );
  assert.ok(
    main.includes('Скачивание остановлено для безопасности'),
    'fail-closed блокировка скачивания',
  );
});

// ---------- sign-latest-yml.js как процесс: фикстуры в tmp ----------

function runSigner(dir, env, extraArgs) {
  return spawnSync(
    process.execPath,
    [
      path.join(__dirname, 'sign-latest-yml.js'),
      '--latest-yml',
      path.join(dir, 'latest.yml'),
      '--out',
      path.join(dir, 'latest.yml.sig'),
    ].concat(extraArgs || []),
    { encoding: 'utf8', env: Object.assign({}, process.env, env) },
  );
}

test('ПОТА2: sign-latest-yml подписывает фикстуру; tamper после подписи ловится', () => {
  const dir = tmpDir();
  const yml = fixtureYml(fixtureInstaller(), { size: 60000000 });
  fs.writeFileSync(path.join(dir, 'latest.yml'), yml);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  // П26DU-TD06: подписант сверяет ключ с вшитым в main.js рядом с
  // tools/ — фикстура копирует скрипт в tmp и вшивает публичную
  // половину фикстурной пары в tmp/main.js; чужой ключ в реальном
  // дереве отклоняется отдельным тестом ниже.
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.copyFileSync(
    path.join(__dirname, 'sign-latest-yml.js'),
    path.join(dir, 'tools', 'sign-latest-yml.js'),
  );
  // 2.3.4: подписант требует ./yaml-key230.cjs рядом (фаза 38) —
  // фикстура копирует зависимость поименно, как phase57.
  fs.copyFileSync(
    path.join(__dirname, 'yaml-key230.cjs'),
    path.join(dir, 'tools', 'yaml-key230.cjs'),
  );
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(
    path.join(dir, 'main.js'),
    "const LATEST_YML_PUBLIC_KEY_PEM = '" + publicPem.replace(/\n/g, '\\n') + "';\n",
  );
  const r = spawnSync(
    process.execPath,
    [
      path.join(dir, 'tools', 'sign-latest-yml.js'),
      '--latest-yml',
      path.join(dir, 'latest.yml'),
      '--out',
      path.join(dir, 'latest.yml.sig'),
    ],
    {
      encoding: 'utf8',
      env: Object.assign({}, process.env, { BLITZ_CHANNEL_SIGNING_KEY: pem }),
    },
  );
  assert.equal(r.status, 0, r.stderr);
  const sigB64 = fs.readFileSync(path.join(dir, 'latest.yml.sig'), 'utf8').trim();
  assert.equal(verify(publicKey, yml, sigB64), true);
  const tampered = yml.replace('version: 2.3.0', 'version: 2.3.9');
  assert.equal(verify(publicKey, tampered, sigB64), false);
});

test('П26DU-TD06: sign-latest-yml чужим ключом — отказ, подписи нет', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'latest.yml'), fixtureYml(fixtureInstaller()));
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const r = runSigner(dir, {
    BLITZ_CHANNEL_SIGNING_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  assert.notEqual(r.status, 0, 'чужой ключ не подписывает канал');
  assert.equal(fs.existsSync(path.join(dir, 'latest.yml.sig')), false, 'подпись не создана');
});

test('ПОТА2: sign-latest-yml без ключа — exit 2 и подписи нет; RSA-ключ — exit 2', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'latest.yml'), fixtureYml(fixtureInstaller()));
  const env = Object.assign({}, process.env);
  delete env.BLITZ_CHANNEL_SIGNING_KEY;
  const noKey = spawnSync(
    process.execPath,
    [
      path.join(__dirname, 'sign-latest-yml.js'),
      '--latest-yml',
      path.join(dir, 'latest.yml'),
      '--out',
      path.join(dir, 'latest.yml.sig'),
    ],
    { encoding: 'utf8', env },
  );
  assert.equal(noKey.status, 2);
  assert.equal(fs.existsSync(path.join(dir, 'latest.yml.sig')), false, 'подпись не создана');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const r = runSigner(dir, {
    BLITZ_CHANNEL_SIGNING_KEY: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  assert.equal(r.status, 2, 'не Ed25519 — отказ');
});

// ---------- parseLatestYml: tamper-формы канала ----------

test('ПОТА2: parseLatestYml целой фикстуры даёт поля канала как есть', () => {
  const inst = fixtureInstaller();
  const parsed = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { stagingPercentage: 25 }));
  assert.equal(parsed.version, '2.3.0');
  assert.equal(parsed.sha512, inst.sha512);
  assert.equal(parsed.size, inst.size);
  assert.equal(parsed.blockMapSize, 512);
  assert.equal(parsed.stagingPercentage, 25);
  assert.ok(parsed.url.startsWith('https://github.com/'));
});

test('ПОТА2: parseLatestYml — битый sha512/size/staging честно null, не выдумка', () => {
  const inst = fixtureInstaller();
  const badSha = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { sha512: 'не-base64!!' }));
  assert.equal(badSha.sha512, null, 'явный мусор в sha512 — null');
  // CS12: парсер строгий (88 симв.) — короткий sha512 честно null уже здесь.
  const shortSha = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { sha512: 'short' }));
  assert.equal(shortSha.sha512, null);
  assert.equal(DeltaCache.isSha512('short'), false, 'строгий sha512 — 88 симв. с ==');
  assert.equal(DeltaCache.isSha512(inst.sha512), true);
  const zeroSize = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { size: 0 }));
  assert.equal(zeroSize.size, null, 'size 0 — канал размер не назвал');
  const staging101 = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { stagingPercentage: 101 }));
  assert.equal(staging101.stagingPercentage, null, '101% — не процент');
  const staging100 = DeltaBlockmap.parseLatestYml(fixtureYml(inst, { stagingPercentage: 100 }));
  assert.equal(staging100.stagingPercentage, 100);
  const empty = DeltaBlockmap.parseLatestYml('');
  assert.deepEqual([empty.version, empty.url, empty.sha512, empty.size], [null, null, null, null]);
  const garbage = DeltaBlockmap.parseLatestYml('version: [unclosed\nfiles: nope\n');
  assert.equal(garbage.url, null);
  assert.equal(garbage.sha512, null);
});

test('ПОТА2: относительный URL (урок 2.1.15) виден парсеру как не-https', () => {
  const inst = fixtureInstaller();
  const parsed = DeltaBlockmap.parseLatestYml(
    fixtureYml(inst, { url: 'BlitzStats-Setup-2.3.0.exe' }),
  );
  assert.equal(parsed.url, 'BlitzStats-Setup-2.3.0.exe');
  assert.equal(parsed.url.startsWith('https://'), false, 'относительный URL не пройдёт https-гейт');
  assert.throws(
    () => DeltaBlockmap.blockMapUrlFor(parsed.url),
    'blockmap URL из относительного не строится',
  );
  assert.throws(() => DeltaBlockmap.blockMapUrlFor('http://evil.example/x.exe'));
  assert.throws(() => DeltaBlockmap.blockMapUrlFor('file:///etc/passwd'));
});

// ---------- Дельта-кэш: подмена того же размера и битая meta ----------

function fixtureBlockMap(data) {
  const half = Math.floor(data.length / 2);
  const blocks = [data.subarray(0, half), data.subarray(half)];
  const blockMap = {
    version: 2,
    files: [
      {
        name: 'file',
        offset: 0,
        checksums: blocks.map((b) =>
          crypto.createHash('sha256').update(b).digest('base64').slice(0, 24),
        ),
        sizes: blocks.map((b) => b.length),
      },
    ],
  };
  return zlib.gzipSync(JSON.stringify(blockMap));
}

function storeFixtureCache() {
  const dir = tmpDir();
  const inst = fixtureInstaller();
  const srcPath = path.join(dir, 'BlitzStats-Setup-2.3.0.exe');
  fs.writeFileSync(srcPath, inst.data);
  const cacheDir = path.join(dir, 'cache');
  const stored = DeltaCache.storeCache({
    cacheDir,
    version: '2.3.0',
    sha512: inst.sha512,
    size: inst.size,
    installerPath: srcPath,
    blockMapBuffer: fixtureBlockMap(inst.data),
    downloadUrl:
      'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe',
  });
  return { dir, inst, cacheDir, stored };
}

test('ПОТА2: целый дельта-кэш валиден; подмена того же размера — sha512-mismatch', async () => {
  const { inst, cacheDir, stored } = storeFixtureCache();
  const ok = await DeltaCache.validateCache(cacheDir);
  assert.equal(ok.ok, true);
  assert.equal(DeltaCache.cacheFilesPresent(DeltaCache.readCache(cacheDir)), true);
  // Тот же размер, другое содержимое (классика chaos-матрицы).
  const evil = Buffer.alloc(inst.size, 0x41);
  fs.writeFileSync(stored.installerPath, evil);
  const bad = await DeltaCache.validateCache(cacheDir);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'cache-sha512-mismatch');
  assert.equal(
    DeltaCache.cacheFilesPresent(DeltaCache.readCache(cacheDir)),
    false,
    'кэш того же размера с чужим содержимым не рапортуется целым',
  );
});

test('ПОТА2: битый blockmap и обрезанный установщик в кэше — отказ до сети', async () => {
  const a = storeFixtureCache();
  fs.writeFileSync(a.stored.blockMapPath, Buffer.from('not a blockmap at all'));
  const badMap = await DeltaCache.validateCache(a.cacheDir);
  assert.equal(badMap.ok, false);
  const b = storeFixtureCache();
  fs.truncateSync(b.stored.installerPath, b.inst.size - 1);
  const truncated = await DeltaCache.validateCache(b.cacheDir);
  assert.equal(truncated.ok, false);
  assert.equal(truncated.reason, 'cache-size-mismatch');
});

test('ПОТА2: tamper meta кэша — file:// URL, чужая версия, битый sha512 = нет кэша', () => {
  const { cacheDir } = storeFixtureCache();
  const metaPath = path.join(cacheDir, DeltaBlockmap.CACHE_META_NAME);
  const good = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const variants = [
    Object.assign({}, good, { downloadUrl: 'file:///etc/passwd' }),
    Object.assign({}, good, { downloadUrl: 'http://evil.example/x.exe' }),
    Object.assign({}, good, { version: '../evil' }),
    Object.assign({}, good, { version: '2.3.0/../../x' }),
    Object.assign({}, good, { sha512: ' ' }),
    Object.assign({}, good, { size: 'мусор' }),
    Object.assign({}, good, { size: 0 }),
  ];
  for (const v of variants) {
    fs.writeFileSync(metaPath, JSON.stringify(v));
    assert.equal(DeltaCache.readCache(cacheDir), null, JSON.stringify(v).slice(0, 70));
  }
  fs.writeFileSync(metaPath, '{обрезанный json');
  assert.equal(DeltaCache.readCache(cacheDir), null);
  fs.writeFileSync(metaPath, JSON.stringify(good));
  assert.ok(DeltaCache.readCache(cacheDir), 'целая meta снова читается');
});

test('ПОТА2: storeCache сам отвергает чужой sha512 и blockmap не того размера', () => {
  const dir = tmpDir();
  const inst = fixtureInstaller();
  const srcPath = path.join(dir, 'setup.exe');
  fs.writeFileSync(srcPath, inst.data);
  const base = {
    cacheDir: path.join(dir, 'cache'),
    version: '2.3.0',
    sha512: inst.sha512,
    size: inst.size,
    installerPath: srcPath,
    blockMapBuffer: fixtureBlockMap(inst.data),
  };
  const evilSha = crypto.createHash('sha512').update('other').digest('base64');
  assert.throws(() => DeltaCache.storeCache(Object.assign({}, base, { sha512: evilSha })));
  assert.throws(() =>
    DeltaCache.storeCache(
      Object.assign({}, base, { blockMapBuffer: fixtureBlockMap(Buffer.alloc(100)) }),
    ),
  );
  assert.throws(() => DeltaCache.storeCache(Object.assign({}, base, { version: '../x' })));
});

// ---------- Откат при краш-лупе и понижении версии ----------

test('ПОТА2: краш-луп — 3 краша в окне включают откат без ускорения ровно один раз', () => {
  const now = 1700000000000;
  const marker = null;
  let r = Stability.recordCrash(marker, now);
  assert.equal(r.loop, false);
  r = Stability.recordCrash(r.marker, now + 1000);
  assert.equal(r.loop, false, '2 краша — ещё не лупа');
  r = Stability.recordCrash(r.marker, now + 2000);
  assert.equal(r.loop, true, '3-й краш в окне — лупа');
  assert.equal(r.marker.hwDisablePending, true);
  const first = Stability.consumeHwDisable(r.marker, now + 3000);
  assert.equal(first.disable, true, 'следующий запуск — без ускорения (откат)');
  const second = Stability.consumeHwDisable(first.marker, now + 4000);
  assert.equal(second.disable, false, 'откат одноразовый, не вечный');
});

test('ПОТА2: краши старше окна и из будущего лупу не образуют; край окна включительно', () => {
  const now = 1700000000000;
  const w = Stability.CRASH_WINDOW_MS;
  let r = Stability.recordCrash(null, now - w - 1);
  r = Stability.recordCrash(r.marker, now - w - 1);
  r = Stability.recordCrash(r.marker, now);
  assert.equal(r.loop, false, 'давние краши вне окна не считаются');
  assert.equal(r.recentCount, 1);
  // AM22: одна миллисекунда — одно сообщение о краше, не два: край
  // окна проверяем разными метками, обе внутри окна включительно.
  let edge = Stability.recordCrash(null, now - w);
  edge = Stability.recordCrash(edge.marker, now - w + 1);
  edge = Stability.recordCrash(edge.marker, now);
  assert.equal(edge.loop, true, 'краш ровно на границе окна ещё в окне');
  const future = Stability.recordCrash({ crashes: [now + 999999, now + 999999] }, now);
  assert.equal(future.loop, false, 'краши из будущего не держат безопасный режим вечно');
});

test('ПОТА2: boot-лупа — 3 нестабильных бута включают safe mode, стабильные возвращают', () => {
  const now = 1700000000000;
  let marker = { lastBootAt: now - 1000, cleanExit: false, stableBoot: false, unstableBoots: 2 };
  const d = Stability.bootDecision(marker, now);
  assert.equal(d.unstableBoots, 3);
  assert.equal(d.autoSafeMode, true);
  assert.equal(d.disableHw, true, 'откат в программный рендер');
  // Стабильные запуски в авто-режиме возвращают ускорение после порога.
  marker = d.marker;
  let retried = false;
  for (let i = 0; i < Stability.SAFE_MODE_RETRY_STABLE_BOOTS; i++) {
    marker = Stability.markStableBoot(marker);
    const step = Stability.bootDecision(marker, now + (i + 1) * 60000);
    marker = step.marker;
    retried = step.safeModeRetried || retried;
  }
  assert.equal(retried, true, 'после стабильных бутов ускорение пробуется снова');
  assert.equal(marker.gpuSafeMode, false);
});

test('ПОТА2: понижение/равенство версии не предлагается как обновление (stale чистится)', () => {
  const cmp = (a, b) => {
    const pa = String(a)
      .split('.')
      .map((x) => parseInt(x, 10) || 0);
    const pb = String(b)
      .split('.')
      .map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  };
  const downgrade = { updateAvailable: { version: '2.2.9' }, updateStep: 'idle' };
  assert.equal(Pr228.clearStaleUpdateState(downgrade, '2.3.0', cmp), true);
  assert.equal(downgrade.updateAvailable, null, 'откат на старую версию не предлагается');
  const same = { updateAvailable: { version: '2.3.0' }, updateStep: 'idle' };
  Pr228.clearStaleUpdateState(same, '2.3.0', cmp);
  assert.equal(same.updateAvailable, null, 'та же версия — не обновление');
  const newer = { updateAvailable: { version: '2.3.1' }, updateStep: 'idle' };
  assert.equal(Pr228.clearStaleUpdateState(newer, '2.3.0', cmp), false);
  assert.equal(newer.updateAvailable.version, '2.3.1', 'реальное обновление сохраняется');
});
