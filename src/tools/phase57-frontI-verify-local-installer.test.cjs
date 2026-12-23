'use strict';
/* Фаза 57 фронт I: build-release #30 (run 50353374645) verify-release
 * упал exit 2 — workflow передаёт --local-installer, инструмент его не
 * знал. Ремонт классом: флаг в KNOWN_ARGS/usage, локальный файл
 * сверяется по sha512/размеру поименно до сети, отсутствие/пустота —
 * FAIL поименно, HEAD 200 по files[].url и PE/blockmap-проверки в
 * main() сохраняются, скачивание установщика пропускается.
 * Фикстура намеренно не полный канал (размер/подпись красные): вердикт
 * локальной сверки читается поименно из вывода, exit 2 запрещён. */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const TOOL = path.join(__dirname, 'verify-release-channel.js');
const sha512 = (buf) => crypto.createHash('sha512').update(buf).digest('base64');

function fixture(t, { installer, channelSha, channelSize }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontI-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const local = path.join(dir, 'BlitzStats-Setup-2.3.0.exe');
  if (installer !== null) fs.writeFileSync(local, installer);
  const yml = [
    'version: 2.3.0',
    'files:',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe',
    `    sha512: ${channelSha}`,
    `    size: ${channelSize}`,
    '    blockMapSize: 123',
    'path: BlitzStats-Setup-2.3.0.exe',
    `sha512: ${channelSha}`,
    'releaseDate: 2026-12-18T00:00:00.000Z',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'latest.yml'), yml);
  fs.writeFileSync(path.join(dir, 'latest.yml.sig'), Buffer.alloc(64, 1).toString('base64'));
  return { dir, local };
}

function run(dir, local, extra = []) {
  const r = spawnSync(
    process.execPath,
    [
      TOOL,
      '--latest-yml',
      path.join(dir, 'latest.yml'),
      '--latest-sig',
      path.join(dir, 'latest.yml.sig'),
      '--version',
      '2.3.0',
      '--local-installer',
      local,
      ...extra,
    ],
    { encoding: 'utf8', timeout: 30000 },
  );
  return { status: r.status, out: `${r.stdout || ''}\n${r.stderr || ''}` };
}

test('Ф57-I: --local-installer совпадение sha512/размера — OK поименно, не exit 2', (t) => {
  const bytes = Buffer.from('local-installer-bytes'.repeat(64));
  const { dir, local } = fixture(t, {
    installer: bytes,
    channelSha: sha512(bytes),
    channelSize: bytes.length,
  });
  const r = run(dir, local);
  assert.notEqual(r.status, 2, r.out);
  assert.ok(!r.out.includes('неизвестный/дублирующийся аргумент'), r.out);
  assert.ok(r.out.includes(`локальный установщик '${local}': sha512 и размер`), r.out);
});

test('Ф57-I: --local-installer несовпадение sha512 — FAIL поименно (seeded)', (t) => {
  const bytes = Buffer.from('local-installer-bytes'.repeat(64));
  const other = Buffer.from('other-installer-bytes'.repeat(64));
  const { dir, local } = fixture(t, {
    installer: bytes,
    channelSha: sha512(other),
    channelSize: bytes.length,
  });
  const r = run(dir, local);
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(`sha512 локального установщика '${local}' НЕ совпадает`), r.out);
});

test('Ф57-I: --local-installer отсутствует/пустой — FAIL поименно, не молча', (t) => {
  const bytes = Buffer.from('x'.repeat(128));
  const missing = fixture(t, {
    installer: null,
    channelSha: sha512(bytes),
    channelSize: bytes.length,
  });
  const r1 = run(missing.dir, missing.local);
  assert.equal(r1.status, 1, r1.out);
  assert.ok(r1.out.includes(`--local-installer '${missing.local}': файл отсутствует`), r1.out);
  const empty = fixture(t, {
    installer: Buffer.alloc(0),
    channelSha: sha512(bytes),
    channelSize: bytes.length,
  });
  const r2 = run(empty.dir, empty.local);
  assert.equal(r2.status, 1, r2.out);
  assert.ok(r2.out.includes(`--local-installer '${empty.local}': файл пустой`), r2.out);
});

test('Ф57-I: seeded неизвестный аргумент по-прежнему exit 2; HEAD сохранён, скачивание в else', (t) => {
  const bytes = Buffer.from('local-installer-bytes'.repeat(64));
  const { dir, local } = fixture(t, {
    installer: bytes,
    channelSha: sha512(bytes),
    channelSize: bytes.length,
  });
  const r = run(dir, local, ['--local-installer-typo', 'x']);
  assert.equal(r.status, 2, r.out);
  assert.ok(r.out.includes('неизвестный/дублирующийся аргумент'), r.out);
  const src = fs.readFileSync(TOOL, 'utf8');
  assert.ok(src.includes("'--local-installer',"), 'KNOWN_ARGS');
  assert.ok(src.includes('[--local-installer <Setup.exe>]'), 'usage');
  const headAt = src.indexOf('status = await headOk(expectedUrl);');
  const skipAt = src.indexOf('скачивание установщика пропущено');
  const getAt = src.indexOf('const dl = await downloadWithRetry(expectedUrl,'); // канон: GET с ретраями
  const elseAt = src.indexOf('} else {', skipAt);
  assert.ok(
    headAt !== -1 && skipAt > headAt && elseAt > skipAt && getAt > elseAt,
    'HEAD до пропуска, GET только в else',
  );
});
