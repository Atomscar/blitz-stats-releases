'use strict';
/* Фаза 57 фронт N: Build & release #33 (run 50370313668) verify упал
 * одной ошибкой «.blockmap: checksum блока #0 не сходится»:
 * badBlockmapChecksum считал sha256, а app-builder пишет checksum
 * блока как blake2b с digest_size=18 (base64, ровно 24 символа).
 * Доказано на реальном артефакте: блок #0
 * (+dDxXg2GMhWFv6APw+fXlY9u) и все 6363 checksums Setup сошлись.
 * Node crypto умеет только blake2b512 — в verify чистый JS blake2b-18
 * без зависимостей, один helper на latest и beta. Строгость усилена:
 * checksum ровно 24 символа стандартного base64, padding/url-safe/
 * длиннее/короче отклоняются поименно. Клиент дельты блоки не хэширует
 * (только матчит checksums old/new) и здесь не трогается. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
// Сегмент helper целиком: blockmapFileEntry + blake2b18 +
// badBlockmapChecksum (в обоих деревьях байт-идентичен).
const segment = src.match(/\/\/ Фаза 38:[\s\S]*?(?=const portableName)/);
assert.ok(segment, 'сегмент blockmap-helper не найден');
const { blake2b18, badBlockmapChecksum, blockmapFileEntry } = new Function(
  'fs',
  segment[0] + '; return { blake2b18, badBlockmapChecksum, blockmapFileEntry };',
)(fs);

function digestOf(data, chunkSizes) {
  const hash = blake2b18();
  let off = 0;
  for (const n of chunkSizes || [data.length]) {
    if (off >= data.length) break;
    hash.update(data.subarray(off, off + n));
    off += n;
  }
  if (off < data.length) hash.update(data.subarray(off));
  return hash.digestBase64();
}

// Фикстура из реального артефакта #33, не весь 133 МБ Setup: последний
// блок #6362 (6897 байт, offset 132935974) и его checksum из blockmap.
const REAL_BLOCK_CHECKSUM = '1isy5G078lyxrmmLtyAQDyfn';
const REAL_BLOCK_B64 = [
  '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',
].join('');

test('Ф57-N: blake2b-18 векторы независимого hashlib (digest_size=18)', () => {
  // Векторы посчитаны Python hashlib.blake2b(digest_size=18), не этим кодом.
  assert.equal(digestOf(Buffer.alloc(0)), 'kaGkgagus/PmJi3hHxQtI0lF');
  assert.equal(digestOf(Buffer.from('abc')), 'F0ind9hBQXGzo0cA3QN9lVr1');
  assert.equal(digestOf(Buffer.from('hello world')), 'fBPxTulmCrt827bcdej+rw7F');
  assert.equal(digestOf(Buffer.from('installer-block-bytes')), 'gj9BcbjCrFRYBbtwWiKZ977m');
  // Границы блока компрессии 128 байт: 127/128/129 и точный кратный размер.
  assert.equal(digestOf(Buffer.alloc(127, 97)), 'YRFJGkEw0G8S7TsxgynhD9DK');
  assert.equal(digestOf(Buffer.alloc(128, 97)), 'XU8xZxRbYUhpVOAty1iH04NN');
  assert.equal(digestOf(Buffer.alloc(129, 97)), 'iRHT4JWZwPhCZWgcATi4szVM');
  const pattern = Buffer.alloc(1024);
  for (let i = 0; i < pattern.length; i++) pattern[i] = i % 256;
  assert.equal(digestOf(pattern), '3P4NR83SwzRMxITFwMLEsLIj');
  // Потоковая подача кусками не меняет результат (verify читает по 1 МБ,
  // блоки ~8-32 КБ: куски режутся на границах 128).
  for (const chunks of [[1], [63, 64, 65, 3], [128, 128], [127, 1, 129], [7, 1000, 13]]) {
    assert.equal(digestOf(pattern, chunks), '3P4NR83SwzRMxITFwMLEsLIj', chunks.join(','));
    assert.equal(digestOf(Buffer.alloc(129, 97), chunks), 'iRHT4JWZwPhCZWgcATi4szVM');
  }
});

test('Ф57-N: реальный блок Setup из артефакта сходится, порча байта — FAIL', (t) => {
  const block = Buffer.from(REAL_BLOCK_B64, 'base64');
  assert.equal(block.length, 6897);
  assert.equal(digestOf(block), REAL_BLOCK_CHECKSUM);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-frontN-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'setup.bin');
  fs.writeFileSync(file, block);
  const bf = { checksums: [REAL_BLOCK_CHECKSUM], sizes: [block.length] };
  assert.equal(badBlockmapChecksum(file, bf), -1, 'реальный блок обязан сойтись');
  // Seeded порча одного байта блока — FAIL поименно блоком #0.
  const corrupted = Buffer.from(block);
  corrupted[corrupted.length - 1] ^= 0xff;
  fs.writeFileSync(file, corrupted);
  assert.equal(badBlockmapChecksum(file, bf), 0, 'порча последнего байта не поймана');
  corrupted[0] ^= 0xff;
  corrupted[corrupted.length - 1] ^= 0xff;
  fs.writeFileSync(file, corrupted);
  assert.equal(badBlockmapChecksum(file, bf), 0, 'порча первого байта не поймана');
});

test('Ф57-N seeded: checksum не ровно 24 симв. base64 отклоняется поименно', (t) => {
  const block = Buffer.from(REAL_BLOCK_B64, 'base64');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-frontN-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'setup.bin');
  fs.writeFileSync(file, block);
  const bad = [
    REAL_BLOCK_CHECKSUM.slice(0, 23), // короче 24
    REAL_BLOCK_CHECKSUM + 'A', // длиннее 24 («полный хэш» больше не принимается)
    REAL_BLOCK_CHECKSUM.slice(0, 22) + '==', // padding
    '-' + REAL_BLOCK_CHECKSUM.slice(1), // url-safe алфавит
    '_' + REAL_BLOCK_CHECKSUM.slice(1),
    'A'.repeat(24), // форма верная, значение чужое
    '',
    null,
    42,
  ];
  for (const checksum of bad) {
    const bf = { checksums: [checksum], sizes: [block.length] };
    assert.equal(badBlockmapChecksum(file, bf), 0, 'checksum=' + JSON.stringify(checksum));
  }
  // Структура latest (strictCharset) режет ту же форму до сверки байтов.
  const bm = (checksum) => ({
    version: '2',
    files: [{ name: 'f', offset: 0, checksums: [checksum], sizes: [6897] }],
  });
  assert.ok(blockmapFileEntry(bm(REAL_BLOCK_CHECKSUM), true));
  // 'A'*24 — форма верная (структура пропускает), значение режет сверка
  // байтов выше; остальные seeded режет уже структура latest.
  for (const checksum of bad.filter((c) => c !== 'A'.repeat(24))) {
    assert.equal(blockmapFileEntry(bm(checksum), true), null, 'latest ' + JSON.stringify(checksum));
  }
});

test('Ф57-N: latest и beta идут одним helper, sha256 блока не осталось', () => {
  assert.ok(!/crypto\.createHash\('sha256'\)/.test(src), 'sha256 блока остался в verify');
  assert.equal((src.match(/badBlockmapChecksum\(betaTmp, bf\)/g) || []).length, 1, 'beta helper');
  assert.equal((src.match(/badBlockmapChecksum\(tmp, bf\)/g) || []).length, 1, 'latest helper');
  assert.equal((src.match(/function badBlockmapChecksum/g) || []).length, 1, 'helper один');
  assert.equal((src.match(/function blake2b18/g) || []).length, 1, 'blake2b18 одна');
  assert.match(src, /blockmapFileEntry\(bm, false\)/, 'beta структура тем же helper');
  assert.match(src, /blockmapFileEntry\(bm, true\)/, 'latest структура тем же helper');
});
