// Blitz Stats — тесты целостности файлов + целевого ремонта (пакет 6в).
// Запуск: node --test tools/integrity.test.cjs
// Собирает фейковую установку (exe/dll/locales/resources/app.asar),
// подписывает манифест тестовой Ed25519-парой и проверяет: чистую
// установку, повреждённый и пропавший файлы поименно, подправленный
// манифест, полноту покрытия, лишние файлы, докачку single-range
// запросами с локального сервера, отклонение подменённой докачки и
// честный отказ без Range. Никаких реальных ключей.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Integrity = requireHere('../integrity.js');
const Diag = requireHere('../diagnostics.js');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUB_PEM = publicKey.export({ type: 'spki', format: 'pem' });
const PRIV_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });

const ASAR_FILES = {
  'main.js': '// main\n'.repeat(50),
  'preload.js': '// preload\n'.repeat(20),
  'diagnostics.js': '// diagnostics\n'.repeat(30),
  'integrity.js': '// integrity\n'.repeat(30),
  'package.json': '{"name":"blitz-stats","version":"2.2.7"}\n',
  'renderer/index.html': '<html>Blitz Stats</html>\n'.repeat(40),
  'renderer/toast.html': '<html>toast</html>\n'.repeat(20),
  'assets/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]),
};

async function buildInstall(root, asarOverrides) {
  const appDir = path.join(root, 'app');
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'Blitz Stats.exe'), Buffer.alloc(4096, 0x4d));
  fs.writeFileSync(path.join(appDir, 'ffmpeg.dll'), Buffer.alloc(2048, 0x5a));
  fs.writeFileSync(path.join(appDir, 'locales', 'ru.pak'), 'ru-locale'.repeat(100));
  fs.writeFileSync(path.join(appDir, 'resources', 'app-update.yml'), 'provider: generic\n');
  fs.writeFileSync(path.join(appDir, 'icon.ico'), Buffer.alloc(512, 1));
  fs.writeFileSync(path.join(appDir, 'refresh-taskbar-icon.ps1'), '# ps1\n');
  fs.writeFileSync(path.join(appDir, 'Uninstall.exe'), Buffer.alloc(1024, 2));
  const files = Object.assign({}, ASAR_FILES, asarOverrides || {});
  const entries = Object.keys(files)
    .filter((name) => files[name] !== null)
    .map((name) => {
      const data = Buffer.isBuffer(files[name]) ? files[name] : Buffer.from(files[name]);
      return { path: name, size: data.length, data };
    });
  await Integrity.writeAsar(path.join(appDir, 'resources', 'app.asar'), entries);
  return appDir;
}

async function signInstall(appDir) {
  const shipped = await Integrity.collectShippedFiles(appDir, []);
  const manifest = Integrity.buildManifest('2.2.7', shipped, '2026-12-12T00:00:00.000Z');
  const bytes = Integrity.serializeManifest(manifest);
  const signature = Integrity.signManifest(bytes, PRIV_PEM);
  fs.writeFileSync(path.join(appDir, Integrity.MANIFEST_REL), bytes);
  fs.writeFileSync(path.join(appDir, Integrity.MANIFEST_SIG_REL), signature + '\n');
  return { shipped, manifest, bytes, signature };
}

function verify(appDir, signed, mode) {
  return Integrity.verifyInstall({
    appDir,
    manifest: signed.manifest,
    manifestBytes: signed.bytes,
    signatureB64: signed.signature,
    publicKeyPem: PUB_PEM,
    mode: mode || 'full',
  });
}

function serveFile(filePath, opts) {
  const o = opts || {};
  const data = fs.readFileSync(filePath);
  const server = http.createServer((req, res) => {
    const range = req.headers.range;
    if (!o.ignoreRange && range) {
      const m = String(range).match(/bytes=(\d+)-(\d+)/);
      if (m) {
        const start = Number(m[1]);
        const end = Math.min(Number(m[2]), data.length - 1);
        res.writeHead(206, {
          'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
          'Content-Length': end - start + 1,
        });
        res.end(data.subarray(start, end + 1));
        return;
      }
    }
    res.writeHead(200, { 'Content-Length': data.length });
    res.end(data);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/repair.zip' });
    });
  });
}

test('чистая установка: всё зелёное, манифест покрывает все файлы до одного', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  // Полнота независимо: файлы каталога минус exempt + записи asar.
  const installFiles = Integrity.walkInstallDir(appDir).filter(
    (rel) => Integrity.MANIFEST_EXEMPT.indexOf(rel) === -1,
  );
  const asarIndex = await Integrity.readAsarIndex(path.join(appDir, 'resources', 'app.asar'));
  const expectedTotal = installFiles.length + asarIndex.entries.filter((e) => !e.unpacked).length;
  assert.equal(signed.manifest && Object.keys(signed.manifest.files).length, expectedTotal);
  assert.equal(signed.shipped.length, expectedTotal);
  const progress = [];
  const result = await Integrity.verifyInstall({
    appDir,
    manifest: signed.manifest,
    manifestBytes: signed.bytes,
    signatureB64: signed.signature,
    publicKeyPem: PUB_PEM,
    mode: 'full',
    onProgress: (p) => progress.push(p),
  });
  assert.equal(result.ok, true, JSON.stringify(result.bad));
  assert.equal(result.checked, result.total);
  assert.deepEqual(result.extra, []);
  assert.equal(progress.length, result.total);
  assert.equal(progress[progress.length - 1].done, result.total);
  // Ключевые файлы проверяются первыми.
  assert.equal(progress[0].path, 'Blitz Stats.exe');
  assert.equal(progress[1].path, 'resources/app.asar');
  const detail = Integrity.integrityDetail(result);
  assert.equal(detail.status, 'ok');
  assert.match(detail.detail, new RegExp('Проверено файлов: ' + result.total));
});

test('повреждённый файл пойман поименно; быстрая проверка ключевых — первой', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  // Портим неключевой файл: полная проверка ловит, быстрая — нет
  // (это порядок/приоритет, покрытие полной не сокращается).
  fs.writeFileSync(path.join(appDir, 'locales', 'ru.pak'), 'ПОРЧА'.repeat(100));
  const full = await verify(appDir, signed);
  assert.equal(full.ok, false);
  assert.deepEqual(
    full.bad.map((b) => b.path),
    ['locales/ru.pak'],
  );
  assert.equal(full.bad[0].reason, 'mismatch');
  const key = await verify(appDir, signed, 'key');
  assert.equal(key.ok, true);
  assert.ok(key.checked < key.total);
  // Портим ключевой файл внутри asar.
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir2 = await buildInstall(root2);
  const signed2 = await signInstall(appDir2);
  await buildInstall(root2, { 'main.js': '// ПОДМЕНА\n'.repeat(50) });
  const key2 = await verify(appDir2, signed2, 'key');
  assert.equal(key2.ok, false);
  assert.ok(key2.bad.some((b) => b.path === 'resources/app.asar/main.js'));
});

test('пропавший diagnostics.js (кейс 2.2.6) пойман поименно', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  await buildInstall(root, { 'diagnostics.js': null });
  const result = await verify(appDir, signed);
  assert.equal(result.ok, false);
  const missing = result.bad.find((b) => b.path === 'resources/app.asar/diagnostics.js');
  assert.ok(missing, JSON.stringify(result.bad));
  assert.equal(missing.reason, 'missing');
  const detail = Integrity.integrityDetail(result);
  assert.equal(detail.status, 'fail');
  assert.match(detail.detail, /diagnostics\.js/);
});

test('подправленный манифест: подпись не сходится, проверка честно падает', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const tampered = Buffer.from(
    signed.bytes
      .toString('utf8')
      .replace(/"sha256": "[0-9a-f]{64}"/, '"sha256": "' + '0'.repeat(64) + '"'),
    'utf8',
  );
  const result = await Integrity.verifyInstall({
    appDir,
    manifest: Integrity.parseManifest(tampered),
    manifestBytes: tampered,
    signatureB64: signed.signature,
    publicKeyPem: PUB_PEM,
    mode: 'full',
  });
  assert.equal(result.signature.ok, false);
  assert.equal(result.signature.reason, 'bad-signature');
  assert.equal(result.ok, false);
  assert.equal(Integrity.integrityDetail(result).status, 'fail');
  // Отсутствующая подпись — тоже честный отказ, не «всё хорошо».
  const noSig = Integrity.verifyManifestSignature(signed.bytes, '', PUB_PEM);
  assert.deepEqual(noSig, { ok: false, reason: 'no-signature' });
});

test('лишние файлы в каталоге приложения докладываются, exempt — нет', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  fs.writeFileSync(path.join(appDir, 'evil.dll'), 'чужой');
  fs.mkdirSync(path.join(appDir, 'resources', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'resources', 'sub', 'x.txt'), 'x');
  const result = await verify(appDir, signed);
  assert.deepEqual(result.extra, ['evil.dll', 'resources/sub/x.txt']);
  assert.equal(Integrity.integrityDetail(result).status, 'warn');
});

test('целевой ремонт: битый докачан и заменён, пропавший восстановлен', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const zipPath = path.join(root, 'BlitzStats-Repair-2.2.7.zip');
  const zip = await Integrity.writeRepairZip(zipPath, signed.shipped);
  assert.equal(zip.entries, signed.shipped.length - 1, 'контейнер app.asar в zip не кладётся');
  // Портим внешний файл и убираем diagnostics.js из asar.
  fs.writeFileSync(path.join(appDir, 'locales', 'ru.pak'), 'ПОРЧА'.repeat(100));
  await buildInstall(root, { 'diagnostics.js': null });
  fs.writeFileSync(path.join(appDir, 'locales', 'ru.pak'), 'ПОРЧА'.repeat(100));
  const before = await verify(appDir, signed);
  assert.equal(before.ok, false);
  const paths = before.bad.map((b) => b.path); // контейнер пересобирается из записей
  const { server, url } = await serveFile(zipPath);
  try {
    const stagingDir = path.join(root, 'staging');
    const dl = await Integrity.downloadRepairFiles({
      url,
      paths: paths.filter((p) => p !== 'resources/app.asar'),
      manifest: signed.manifest,
      stagingDir,
    });
    assert.deepEqual(
      dl.downloaded.slice().sort(),
      paths.filter((p) => p !== 'resources/app.asar').sort(),
    );
    assert.ok(dl.downloadedBytes < zip.bytes, 'докачано меньше полного архива');
    const applied = await Integrity.applyRepair({
      appDir,
      stagingDir,
      manifest: signed.manifest,
      paths,
    });
    assert.ok(applied.applied.includes('locales/ru.pak'), 'внешний файл заменён сразу');
    assert.equal(applied.staged.length, 1, 'пересобранный asar ждёт перезапуска');
    assert.match(applied.staged[0].to, /app\.asar$/);
    // Применение при перезапуске (тот же план, что у помощника).
    Integrity.applyStagedPlan(applied.plan);
    const after = await verify(appDir, signed);
    assert.equal(after.ok, true, JSON.stringify(after.bad));
    assert.deepEqual(after.extra, []);
  } finally {
    server.close();
  }
});

test('заблокированный класс (dll) идёт в staging, а не заменяется на ходу', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const zipPath = path.join(root, 'repair.zip');
  await Integrity.writeRepairZip(zipPath, signed.shipped);
  fs.writeFileSync(path.join(appDir, 'ffmpeg.dll'), Buffer.alloc(2048, 0x11));
  const { server, url } = await serveFile(zipPath);
  try {
    const stagingDir = path.join(root, 'staging');
    await Integrity.downloadRepairFiles({
      url,
      paths: ['ffmpeg.dll'],
      manifest: signed.manifest,
      stagingDir,
    });
    const applied = await Integrity.applyRepair({
      appDir,
      stagingDir,
      manifest: signed.manifest,
      paths: ['ffmpeg.dll'],
    });
    assert.deepEqual(applied.applied, []);
    assert.equal(applied.staged.length, 1);
    Integrity.applyStagedPlan(applied.plan);
    const after = await verify(appDir, signed);
    assert.equal(after.ok, true, JSON.stringify(after.bad));
  } finally {
    server.close();
  }
});

test('подменённый при докачке файл отклонён по хэшу манифеста', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  // Архив с подменённым содержимым того же размера.
  const evilData = Buffer.from('X'.repeat(ASAR_FILES['diagnostics.js'].length));
  const zipPath = path.join(root, 'evil.zip');
  await Integrity.writeRepairZip(zipPath, [
    { path: 'resources/app.asar/diagnostics.js', size: evilData.length, data: evilData },
  ]);
  const { server, url } = await serveFile(zipPath);
  try {
    await assert.rejects(
      Integrity.downloadRepairFiles({
        url,
        paths: ['resources/app.asar/diagnostics.js'],
        manifest: signed.manifest,
        stagingDir: path.join(root, 'staging'),
      }),
      (e) => e.code === 'repair-hash-mismatch',
    );
  } finally {
    server.close();
  }
});

test('single-range недоступен: честный отказ для отката на переустановку', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const zipPath = path.join(root, 'repair.zip');
  await Integrity.writeRepairZip(zipPath, signed.shipped);
  const { server, url } = await serveFile(zipPath, { ignoreRange: true });
  try {
    await assert.rejects(
      Integrity.downloadRepairFiles({
        url,
        paths: ['locales/ru.pak'],
        manifest: signed.manifest,
        stagingDir: path.join(root, 'staging'),
      }),
      (e) => e.code === 'range-unavailable',
    );
  } finally {
    server.close();
  }
});

test('отчёт ассистенту: поименно, без личных путей и секретов', () => {
  const text = Integrity.repairReportText({
    version: '2.2.7',
    outcome: 'целевой ремонт применён',
    bad: [{ path: 'resources/app.asar/diagnostics.js', reason: 'missing' }],
    extra: ['evil.dll'],
    downloaded: ['resources/app.asar/diagnostics.js'],
    downloadedBytes: 1234,
    applied: [],
    stagedCount: 1,
  });
  assert.match(text, /diagnostics\.js \[missing\]/);
  assert.match(text, /Докачано целевым ремонтом \(1, 1234 байта\)/ /* П28OH28 */);
  assert.doesNotMatch(text, /Users|home|apiKey|application_id/);
});

test('проверка диагностики «Целостность файлов» со статусом как у остальных', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  await buildInstall(root, { 'diagnostics.js': null });
  const result = await verify(appDir, signed);
  const r = await Diag.runDiagnostics({
    integrityCheck: async () => Integrity.integrityDetail(result),
  });
  const check = r.checks.find((c) => c.id === 'integrity');
  assert.ok(check);
  assert.equal(check.title, 'Целостность файлов');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /diagnostics\.js/);
});

test('make-integrity-manifest: подписывает, самопроверяется, без ключа падает', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const zipPath = path.join(root, 'BlitzStats-Repair-2.2.7.zip');
  const tool = path.join(__dirname, 'make-integrity-manifest.js');
  const out = execFileSync(
    process.execPath,
    [tool, '--app-dir', appDir, '--version', '2.2.7', '--repair-zip', zipPath],
    {
      env: Object.assign({}, process.env, { BLITZ_CHANNEL_SIGNING_KEY: PRIV_PEM }),
      encoding: 'utf8',
    },
  );
  assert.match(out, /самопроверка OK/);
  assert.ok(fs.existsSync(path.join(appDir, Integrity.MANIFEST_REL)));
  assert.ok(fs.existsSync(path.join(appDir, Integrity.MANIFEST_SIG_REL)));
  assert.ok(fs.existsSync(zipPath));
  const manifest = Integrity.parseManifest(
    fs.readFileSync(path.join(appDir, Integrity.MANIFEST_REL)),
  );
  const check = await Integrity.verifyInstall({
    appDir,
    manifest,
    manifestBytes: fs.readFileSync(path.join(appDir, Integrity.MANIFEST_REL)),
    signatureB64: fs.readFileSync(path.join(appDir, Integrity.MANIFEST_SIG_REL), 'utf8'),
    publicKeyPem: PUB_PEM,
    mode: 'full',
  });
  assert.equal(check.ok, true, JSON.stringify(check.bad));
  // Без ключа — exit 2 и понятная ошибка, манифест не перезаписывается молча.
  assert.throws(
    () =>
      execFileSync(process.execPath, [tool, '--app-dir', appDir, '--version', '2.2.7'], {
        env: Object.assign({}, process.env, { BLITZ_CHANNEL_SIGNING_KEY: '' }),
        encoding: 'utf8',
        stdio: 'pipe',
      }),
    (e) => e.status === 2 && /BLITZ_CHANNEL_SIGNING_KEY/.test(String(e.stderr)),
  );
});

test('пересборка официального asar байт-в-байт (шаблон заголовка + integrity-блоки)', async (t) => {
  let asar;
  try {
    asar = requireHere('@electron/asar');
  } catch (_e) {
    t.skip('@electron/asar не установлен в этом дереве');
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const stage = path.join(root, 'stage');
  fs.mkdirSync(path.join(stage, 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(stage, 'main.js'), '// main\n'.repeat(500));
  fs.writeFileSync(path.join(stage, 'diagnostics.js'), '// diag\n'.repeat(300));
  fs.writeFileSync(path.join(stage, 'renderer', 'index.html'), '<html/>\n'.repeat(200));
  const official = path.join(root, 'official.asar');
  await asar.createPackage(stage, official);
  const index = await Integrity.readAsarIndex(official);
  const rebuilt = path.join(root, 'rebuilt.asar');
  await Integrity.writeAsar(
    rebuilt,
    index.entries.map((e) => ({
      path: e.path,
      size: e.size,
      unpacked: e.unpacked,
      executable: e.executable,
      sourcePath: official,
      sourceOffset: index.dataStart + e.offset,
    })),
    { headerTemplate: index.header },
  );
  assert.equal(await Integrity.sha256FileRange(rebuilt), await Integrity.sha256FileRange(official));
});

// Собирает zip с одной записью вручную: заявленные размеры в каталоге
// можно подделать независимо от реального тела (кейс deflate-бомбы).
function craftZip(name, body, claimed) {
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8); // method deflate
  local.writeUInt32LE(claimed.compressed, 18);
  local.writeUInt32LE(claimed.uncompressed, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const cdOffset = 30 + nameBuf.length + body.length;
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(claimed.compressed, 20);
  cd.writeUInt32LE(claimed.uncompressed, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nameBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, nameBuf, body, cd, nameBuf, eocd]);
}

test('deflate-бомба в ремонтном zip отклонена без раздувания памяти', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  // Заявлено 10 байт, тело — deflate 64 МБ нулей (~64 КБ).
  const bomb = zlib.deflateRawSync(Buffer.alloc(64 * 1024 * 1024));
  const zip = craftZip('a.txt', bomb, { compressed: bomb.length, uncompressed: 10 });
  const manifest = { version: '2.2.7', files: { 'a.txt': { size: 10, sha256: '0'.repeat(64) } } };
  const stagingDir = path.join(root, 'staging');
  const fetchRange = async (_url, start, end) => ({
    status: 206,
    buffer: zip.subarray(start, end + 1),
    total: zip.length,
  });
  const rss0 = process.memoryUsage().rss;
  await assert.rejects(
    Integrity.downloadRepairFiles({
      url: 'https://example.invalid/repair.zip',
      paths: ['a.txt'],
      manifest,
      stagingDir,
      fetchRange,
    }),
    (e) => e.code === 'repair-hash-mismatch',
  );
  const rssDelta = process.memoryUsage().rss - rss0;
  assert.ok(
    rssDelta < 32 * 1024 * 1024,
    'память не раздулась на бомбе: +' + Math.round(rssDelta / 1048576) + ' МБ',
  );
  assert.equal(fs.existsSync(path.join(stagingDir, 'a.txt')), false, 'файл бомбы не записан');
});

test('запись с гигантским заявленным сжатым телом отклонена до скачивания тела', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const body = zlib.deflateRawSync(Buffer.alloc(10, 65));
  const zip = craftZip('a.txt', body, { compressed: 500 * 1024 * 1024, uncompressed: 10 });
  const manifest = { version: '2.2.7', files: { 'a.txt': { size: 10, sha256: '0'.repeat(64) } } };
  let bodyRequested = false;
  const fetchRange = async (_url, start, end) => {
    if (start >= 30 + 'a.txt'.length) bodyRequested = true;
    return { status: 206, buffer: zip.subarray(start, end + 1), total: zip.length };
  };
  await assert.rejects(
    Integrity.downloadRepairFiles({
      url: 'https://example.invalid/repair.zip',
      paths: ['a.txt'],
      manifest,
      stagingDir: path.join(root, 'staging'),
      fetchRange,
    }),
    (e) => e.code === 'repair-hash-mismatch',
  );
  assert.equal(bodyRequested, false, 'тело записи не запрашивалось');
});

test('Range-ответ больше запрошенного обрывается, а не копится в память', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(206, { 'Content-Range': 'bytes 0-0/999999999' });
    const chunk = Buffer.alloc(1024 * 1024, 7);
    let sent = 0;
    const timer = setInterval(() => {
      sent += chunk.length;
      if (sent > 64 * 1024 * 1024 || res.destroyed) {
        clearInterval(timer);
        try {
          res.end();
        } catch (_e) {
          void _e; // клиент уже оборвал
        }
        return;
      }
      res.write(chunk);
    }, 5);
    req.on('close', () => clearInterval(timer));
    res.on('error', () => clearInterval(timer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/repair.zip';
    await assert.rejects(
      Integrity.defaultFetchRange(url, 0, 0),
      (e) => e.code === 'range-too-large',
    );
  } finally {
    server.close();
  }
});

test('подготовленный ремонт переживает перезапуск: план сканируется при старте', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const zipPath = path.join(root, 'repair.zip');
  await Integrity.writeRepairZip(zipPath, signed.shipped);
  fs.writeFileSync(path.join(appDir, 'ffmpeg.dll'), Buffer.alloc(2048, 0x11));
  const { server, url } = await serveFile(zipPath);
  try {
    const stagingDir = path.join(root, 'staging');
    await Integrity.downloadRepairFiles({
      url,
      paths: ['ffmpeg.dll'],
      manifest: signed.manifest,
      stagingDir,
    });
    const applied = await Integrity.applyRepair({
      appDir,
      stagingDir,
      manifest: signed.manifest,
      paths: ['ffmpeg.dll'],
    });
    assert.equal(applied.staged.length, 1);
    // «Перезапуск»: состояние в памяти потеряно, план на диске цел.
    const ready = Integrity.scanStagedRepairPlan(stagingDir, '2.2.7');
    assert.equal(ready.state, 'ready');
    assert.equal(ready.plan.files.length, 1);
    // План чужой версии — stale (чистится, кнопка не воскресает).
    assert.equal(Integrity.scanStagedRepairPlan(stagingDir, '2.2.8').state, 'stale');
    // Пропал staged-файл — broken.
    fs.rmSync(applied.staged[0].from);
    assert.equal(Integrity.scanStagedRepairPlan(stagingDir, '2.2.7').state, 'broken');
    // Битый JSON плана — broken, отсутствие плана — none.
    fs.writeFileSync(path.join(stagingDir, 'repair-plan.json'), '{не json');
    assert.equal(Integrity.scanStagedRepairPlan(stagingDir, '2.2.7').state, 'broken');
    fs.rmSync(path.join(stagingDir, 'repair-plan.json'));
    assert.equal(Integrity.scanStagedRepairPlan(stagingDir, '2.2.7').state, 'none');
  } finally {
    server.close();
  }
});

test('скрипт применения: не копирует поверх живого приложения, перезапуск в finally', () => {
  const script = Integrity.buildSwapScript(
    {
      files: [
        {
          from: 'C:\\Users\\u\\AppData\\Roaming\\Blitz Stats\\repair-staging\\apply\\ffmpeg.dll',
          to: 'C:\\Program Files\\Blitz Stats\\ffmpeg.dll',
          rel: 'ffmpeg.dll',
          sha256: 'a'.repeat(64),
        },
      ],
    },
    {
      pid: 4242,
      stagingDir: 'C:\\Users\\u\\AppData\\Roaming\\Blitz Stats\\repair-staging',
      exePath: 'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
    },
  );
  const exitAt = script.indexOf('exit 1');
  const copyAt = script.indexOf('Copy-Item');
  assert.ok(
    exitAt !== -1 && copyAt !== -1 && exitAt < copyAt,
    'guard живого процесса до копирования',
  );
  assert.match(script, /try \{/);
  assert.match(script, /\} catch \{/);
  assert.match(script, /repair-result\.txt/);
  assert.match(script, /\} finally \{\r\n {2}Start-Process explorer\.exe/);
});

test('ПИНТЕГ: пустой манифест и key-режим без ключевых не зелёные', async () => {
  assert.throws(
    () =>
      Integrity.parseManifest(Integrity.serializeManifest(Integrity.buildManifest('2.2.9', []))),
    /пустым списком/,
  );
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const manifest = {
    version: '2.2.9',
    files: { 'locales/ru.pak': { size: 1, sha256: 'a'.repeat(64) } },
  };
  const bytes = Buffer.from(
    JSON.stringify({ app: 'blitz-stats', kind: 'integrity-manifest', ...manifest }),
  );
  const r = await Integrity.verifyInstall({
    appDir: root,
    manifest,
    manifestBytes: bytes,
    signatureB64: Integrity.signManifest(bytes, PRIV_PEM),
    publicKeyPem: PUB_PEM,
    mode: 'key',
  });
  assert.equal(r.ok, false);
  assert.ok(r.issues.includes('no-key-files'));
  assert.equal(Integrity.integrityDetail(r).status, 'fail');
});

test('ПИНТЕГ: срок и монотонность манифеста', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  // DH0106D17-ZLN03: манифест обязан нести ключевые файлы поставки —
  // фикстура настоящая фейковая установка, а не один a.txt.
  const appDir = await buildInstall(root);
  const shipped = await Integrity.collectShippedFiles(appDir, []);
  const manifest = Integrity.buildManifest('2.2.9', shipped, '2026-01-01T00:00:00.000Z', {
    sequence: 5,
    expiresAt: '2026-06-01T00:00:00.000Z',
  });
  const bytes = Integrity.serializeManifest(manifest);
  const base = {
    appDir,
    manifest,
    manifestBytes: bytes,
    signatureB64: Integrity.signManifest(bytes, PRIV_PEM),
    publicKeyPem: PUB_PEM,
    mode: 'full',
  };
  const expired = await Integrity.verifyInstall({ ...base, now: '2026-12-01T00:00:00.000Z' });
  assert.equal(expired.ok, false);
  assert.ok(expired.issues.includes('manifest-expired'));
  const regressed = await Integrity.verifyInstall({
    ...base,
    now: '2026-02-01T00:00:00.000Z',
    lastSeenSequence: 9,
  });
  assert.equal(regressed.ok, false);
  assert.ok(regressed.issues.includes('manifest-sequence-regressed'));
  const fresh = await Integrity.verifyInstall({
    ...base,
    now: '2026-02-01T00:00:00.000Z',
    lastSeenSequence: 5,
    appVersion: '2.2.9',
  });
  assert.equal(fresh.ok, true, JSON.stringify(fresh.issues));
});

test('ПИНТЕГ: симлинк вместо файла манифеста и лишний симлинк видны', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = path.join(root, 'app');
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(root, 'outside.txt'), 'x');
  fs.symlinkSync(path.join(root, 'outside.txt'), path.join(appDir, 'a.txt'));
  fs.symlinkSync(path.join(root, 'outside.txt'), path.join(appDir, 'planted.txt'));
  const manifest = {
    version: '2.2.9',
    files: { 'a.txt': { size: 1, sha256: Integrity.sha256Buffer(Buffer.from('x')) } },
  };
  const bytes = Buffer.from(
    JSON.stringify({ app: 'blitz-stats', kind: 'integrity-manifest', ...manifest }),
  );
  const r = await Integrity.verifyInstall({
    appDir,
    manifest,
    manifestBytes: bytes,
    signatureB64: Integrity.signManifest(bytes, PRIV_PEM),
    publicKeyPem: PUB_PEM,
    mode: 'full',
  });
  assert.equal(r.ok, false);
  assert.equal(r.bad[0].reason, 'symlink');
  assert.deepEqual(r.extra, ['planted.txt']);
});

test('ПИНТЕГ: ремонт только битых, целый файл пропускается', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = path.join(root, 'app');
  const stagingDir = path.join(root, 'staging');
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'good.txt'), 'good!');
  fs.writeFileSync(path.join(stagingDir, 'good.txt'), 'good!');
  const manifest = {
    version: '2.2.9',
    files: { 'good.txt': { size: 5, sha256: Integrity.sha256Buffer(Buffer.from('good!')) } },
  };
  const r = await Integrity.applyRepair({ appDir, stagingDir, manifest, paths: ['good.txt'] });
  assert.deepEqual(r.skipped, ['good.txt']);
  assert.deepEqual(r.applied, []);
  assert.deepEqual(r.staged, []);
});

test('ПИНТЕГ: обрыв посреди staged-применения откатывает уже заменённые', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = path.join(root, 'app');
  const applyDir = path.join(root, 'staging', 'apply');
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(applyDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'a.txt'), 'old-a');
  fs.writeFileSync(path.join(appDir, 'blocker'), 'я файл, не каталог');
  fs.writeFileSync(path.join(applyDir, 'a.txt'), 'new-a');
  fs.writeFileSync(path.join(applyDir, 'b.txt'), 'new-b');
  const plan = {
    version: '2.2.9',
    files: [
      {
        from: path.join(applyDir, 'a.txt'),
        to: path.join(appDir, 'a.txt'),
        rel: 'a.txt',
        sha256: Integrity.sha256Buffer(Buffer.from('new-a')),
        size: 5,
      },
      {
        from: path.join(applyDir, 'b.txt'),
        to: path.join(appDir, 'blocker', 'b.txt'),
        rel: 'blocker/b.txt',
        sha256: Integrity.sha256Buffer(Buffer.from('new-b')),
        size: 5,
      },
    ],
  };
  assert.throws(() => Integrity.applyStagedPlan(plan));
  assert.equal(fs.readFileSync(path.join(appDir, 'a.txt'), 'utf8'), 'old-a', 'первый файл откачен');
  const journal = JSON.parse(
    fs.readFileSync(path.join(root, 'staging', 'repair-journal.json'), 'utf8'),
  );
  assert.equal(journal.state, 'rolled-back');
});

test('ПИНТЕГ: журнал оборванной транзакции восстанавливается', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const to = path.join(root, 'a.txt');
  const backup = to + '.blitz-repair-bak';
  fs.writeFileSync(to, 'half-applied');
  fs.writeFileSync(backup, 'original');
  const journalPath = path.join(root, 'repair-journal.json');
  fs.writeFileSync(
    journalPath,
    JSON.stringify({
      state: 'applying',
      files: [{ rel: 'a.txt', to, backup, existed: true }],
    }),
  );
  const r = Integrity.recoverRepairJournal(journalPath, { appDir: root });
  assert.equal(r.recovered, true);
  assert.equal(fs.readFileSync(to, 'utf8'), 'original');
});

test('ПИНТЕГ: swap-скрипт ре-хэшит, пишет через tmp, pid=0 не ждёт', () => {
  const plan = {
    files: [
      {
        from: 'C:\\s\\apply\\a.exe',
        to: 'C:\\Program Files\\Blitz Stats\\a.exe',
        rel: 'a.exe',
        sha256: 'b'.repeat(64),
        size: 10,
      },
    ],
  };
  const script = Integrity.buildSwapScript(plan, {
    pid: 0,
    stagingDir: 'C:\\s',
    exePath: 'C:\\a.exe',
  });
  assert.match(script, /Get-FileHash/);
  assert.ok(script.includes('b'.repeat(64)));
  assert.match(script, /blitz-repair-tmp/);
  assert.match(script, /blitz-repair-bak/);
  assert.match(script, /ReparsePoint/);
  assert.doesNotMatch(script, /\$pidToWait = 0/);
});

test('ПМУТ230 I5: чужая подпись при целых файлах — отказ без маскировки', async () => {
  // Файлы и манифест целы, подпись — от другого ключа: ok=false
  // обязана давать именно подпись (bad пуст), а не mismatch файла.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const other = crypto.generateKeyPairSync('ed25519');
  const otherPriv = other.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const result = await Integrity.verifyInstall({
    appDir,
    manifest: signed.manifest,
    manifestBytes: signed.bytes,
    signatureB64: Integrity.signManifest(signed.bytes, otherPriv),
    publicKeyPem: PUB_PEM,
    mode: 'full',
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.bad, [], 'файлы целы — маскировки mismatch нет');
  assert.equal(result.signature.ok, false);
  assert.equal(result.signature.reason, 'bad-signature');
});

test('ПМУТ230 I1/I6/I7: пути — .., зарезервированные имена, родитель', () => {
  assert.equal(Integrity.isSafeRelPath('../evil.js'), false);
  assert.equal(Integrity.isSafeRelPath('a/../b.js'), false);
  assert.equal(Integrity.isSafeRelPath('a/..'), false);
  assert.equal(Integrity.isSafeRelPath('COM9.txt'), false);
  assert.equal(Integrity.isSafeRelPath('lpt9'), false);
  assert.equal(Integrity.isSafeRelPath('COM9'), false);
  assert.equal(Integrity.isSafeRelPath('renderer/index.html'), true);
  assert.equal(Integrity.isInsideDir('/a/b', '/a'), false, 'родитель — не внутри');
  assert.equal(Integrity.isInsideDir('/a/b', '/a/b'), false, 'сам каталог — не внутри');
  assert.equal(Integrity.isInsideDir('/a/b', '/a/b/c'), true);
  assert.equal(Integrity.isInsideDir('/a/b', '/a/bc'), false);
  // CT35-230: манифест с путём выхода наружу отклоняется уже при сборке,
  // а рукописный такой манифест — и при разборе.
  assert.throws(
    () => Integrity.buildManifest('2.2.9', [{ path: '../x.js', size: 1, sha256: 'a'.repeat(64) }]),
    /небезопасный путь/,
  );
  const evil = {
    app: 'blitz-stats',
    kind: 'integrity-manifest',
    version: '2.2.9',
    generatedAt: '2026-12-12T00:00:00Z',
    files: { '../x.js': { size: 1, sha256: 'a'.repeat(64) } },
  };
  assert.throws(
    () => Integrity.parseManifest(Integrity.serializeManifest(evil)),
    /небезопасный путь/,
  );
});

test('ПМУТ230 I3/I4: срок ровно now и файл размера 0', () => {
  const now = '2026-06-01T00:00:00.000Z';
  const atExpiry = Integrity.checkManifestFreshness({ version: '2.2.9', expiresAt: now }, { now });
  assert.equal(atExpiry.ok, false, 'ровно срок = истёк');
  assert.ok(atExpiry.issues.includes('manifest-expired'));
  const before = Integrity.checkManifestFreshness(
    { version: '2.2.9', expiresAt: '2026-06-01T00:00:01.000Z' },
    { now },
  );
  assert.equal(before.ok, true);
  // Пустой файл с честным sha256 пустой строки — валидная запись.
  const keyEntries = Integrity.KEY_FILES.map((path) => ({
    path,
    size: 0,
    sha256: Integrity.sha256Buffer(Buffer.alloc(0)),
  }));
  const manifest = Integrity.buildManifest('2.2.9', [
    ...keyEntries,
    { path: 'empty.txt', size: 0, sha256: Integrity.sha256Buffer(Buffer.alloc(0)) },
  ]);
  const parsed = Integrity.parseManifest(Integrity.serializeManifest(manifest));
  assert.equal(parsed.files['empty.txt'].size, 0);
});

test('ПИНТЕГ-E2E230: симлинк-цель ремонта отклоняется целиком, без частичных мутаций', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = path.join(root, 'app');
  const stagingDir = path.join(root, 'staging');
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  fs.writeFileSync(path.join(root, 'victim.txt'), 'good-a');
  fs.symlinkSync(path.join(root, 'victim.txt'), path.join(appDir, 'a.txt'));
  fs.writeFileSync(path.join(appDir, 'b.txt'), 'broken-b');
  fs.writeFileSync(path.join(stagingDir, 'a.txt'), 'good-a');
  fs.writeFileSync(path.join(stagingDir, 'b.txt'), 'good-b');
  const manifest = {
    version: '2.3.0',
    files: {
      'a.txt': { size: 6, sha256: Integrity.sha256Buffer(Buffer.from('good-a')) },
      'b.txt': { size: 6, sha256: Integrity.sha256Buffer(Buffer.from('good-b')) },
    },
  };
  await assert.rejects(
    Integrity.applyRepair({ appDir, stagingDir, manifest, paths: ['a.txt', 'b.txt'] }),
    /симлинк/,
  );
  assert.ok(fs.lstatSync(path.join(appDir, 'a.txt')).isSymbolicLink(), 'ссылка не заменена молча');
  assert.equal(fs.readFileSync(path.join(root, 'victim.txt'), 'utf8'), 'good-a');
  assert.equal(
    fs.readFileSync(path.join(appDir, 'b.txt'), 'utf8'),
    'broken-b',
    'нет частичных мутаций',
  );
});

test('ПИНТЕГ-E2E230: удалённый app.asar пересобирается из докачанных записей', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-'));
  const appDir = await buildInstall(root);
  const signed = await signInstall(appDir);
  const zipPath = path.join(root, 'repair.zip');
  await Integrity.writeRepairZip(zipPath, signed.shipped);
  fs.rmSync(path.join(appDir, 'resources', 'app.asar'));
  const before = await verify(appDir, signed);
  assert.equal(before.ok, false);
  const paths = before.bad.map((b) => b.path);
  const { server, url } = await serveFile(zipPath);
  try {
    const stagingDir = path.join(root, 'staging');
    await Integrity.downloadRepairFiles({
      url,
      paths: paths.filter((p) => p !== 'resources/app.asar'),
      manifest: signed.manifest,
      stagingDir,
    });
    const applied = await Integrity.applyRepair({
      appDir,
      stagingDir,
      manifest: signed.manifest,
      paths,
    });
    assert.equal(applied.staged.length, 1);
    Integrity.applyStagedPlan(applied.plan);
    const after = await verify(appDir, signed);
    assert.equal(after.ok, true, JSON.stringify(after.bad));
  } finally {
    server.close();
  }
});

test('ПИНТЕГ-E2E230: swap-скрипт проверяет родительские junction цели', () => {
  const script = Integrity.buildSwapScript(
    {
      version: '2.3.0',
      files: [
        {
          from: 'C:\\Users\\u\\AppData\\Roaming\\Blitz Stats\\repair-staging\\apply\\locales\\ru.pak',
          to: 'C:\\Program Files\\Blitz Stats\\locales\\ru.pak',
          rel: 'locales/ru.pak',
          sha256: 'a'.repeat(64),
          size: 3,
        },
      ],
    },
    { pid: 1234, stagingDir: 'C:\\Users\\u\\AppData\\Roaming\\Blitz Stats\\repair-staging' },
  );
  assert.ok(
    script.includes("foreach ($par in @('C:\\Program Files\\Blitz Stats\\locales'))"),
    'родитель цели проверяется на ReparsePoint',
  );
  assert.match(script, /путь цели через симлинк\/junction/);
});
