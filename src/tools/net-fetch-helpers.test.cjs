// net-fetch-helpers.test.cjs — 2.3.0, распил порция 7: чистые хелперы
// (константы, ошибки, Retry-After, URL/редиректы, декодеры,
// keepAliveAgent, sanitizeGateError, deadlineFor, humanizeNetError)
// вынесены дословно из net-fetch.js (978->569, факт был выше baseline
// 738) в net-fetch-helpers.js (457) ради ratchet ≤600. Известные
// значения (golden до/после идентичен, sha256 ef501c28…), реэкспорт
// API net-fetch === и регистрация модуля в упаковке.
// Запуск: node --test tools/net-fetch-helpers.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SRC = path.join(__dirname, '..');
const H = require('../net-fetch-helpers.js');
const NF = require('../net-fetch.js');
const NOW = Date.UTC(2026, 11, 13, 5, 0, 0); // Sun 13 Dec 2026

test('распил: константы и реэкспорт API net-fetch ===', () => {
  assert.equal(H.MAX_REDIRECTS, 5);
  assert.equal(H.RETRY_AFTER_CAP_MS, 300000);
  assert.equal(H.FETCH_MAX_BODY_BYTES, 5 * 1024 * 1024);
  assert.equal(H.POST_MAX_BODY_BYTES, 1024 * 1024);
  assert.equal(NF.parseRetryAfterMs, H.parseRetryAfterMs);
  assert.equal(NF.humanizeNetError, H.humanizeNetError);
  assert.equal(NF.MAX_REDIRECTS, H.MAX_REDIRECTS);
  assert.equal(NF.RETRY_AFTER_CAP_MS, H.RETRY_AFTER_CAP_MS);
  assert.deepEqual(Object.keys(NF).sort(), [
    'MAX_REDIRECTS',
    'RETRY_AFTER_CAP_MS',
    'createNetFetch',
    'humanizeNetError',
    'parseRetryAfterMs',
    'resilience',
  ]);
});

test('распил: parseRetryAfterMs — известные значения', () => {
  assert.equal(H.parseRetryAfterMs(null, NOW), null);
  assert.equal(H.parseRetryAfterMs('0', NOW), 0);
  assert.equal(H.parseRetryAfterMs('5', NOW), 5000);
  assert.equal(H.parseRetryAfterMs('99999', NOW), 300000);
  assert.equal(H.parseRetryAfterMs(['5'], NOW), null);
  assert.equal(H.parseRetryAfterMs('Sun, 13 Dec 2026 05:00:30 GMT', NOW), 30000);
  assert.equal(H.parseRetryAfterMs('Mon, 13 Dec 2026 05:00:30 GMT', NOW), null);
  assert.equal(H.parseRetryAfterMs('Sun, 13 Dec 2026 04:00:00 GMT', NOW), 0); // П28NM28-NM10 прошедшая дата — «уже можно», как числовой 0
  assert.equal(H.parseRetryAfterMs('Sunday, 13-Dec-26 05:01:00 GMT', NOW), 60000);
});

test('распил: humanizeNetError — известные значения, секреты не уходят', () => {
  assert.match(H.humanizeNetError('ENOTFOUND x'), /нет соединения/);
  assert.match(H.humanizeNetError('HTTP 429 REQUEST_LIMIT_EXCEEDED'), /ограничил запросы/);
  assert.match(H.humanizeNetError('HTTP 503'), /временно недоступен/);
  assert.equal(H.humanizeNetError('что-то пошло не так'), 'что-то пошло не так');
  assert.match(H.humanizeNetError('ошибка ключ abc123def456'), /нет соединения/);
  assert.match(H.humanizeNetError(Object.create(null)), /нет соединения/);
});

test('распил: ошибки, URL и редиректы — известные значения', () => {
  assert.equal(H.timeoutError().code, 'ETIMEDOUT');
  const rl = H.localRateLimitError();
  // Ф31: дефолт без срока — 22000 (дренаж очереди гейта, комментарий в net-fetch-helpers.js), не 2000.
  assert.deepEqual([rl.code, rl.statusCode, rl.retryAfterMs], ['WG_RATE_LIMIT_LOCAL', 429, 22000]);
  // Ф31: явная отмена — ABORT_ERR, не сетевой ECONNRESET (комментарий ПDH0126D16-TC01).
  assert.equal(H.abortedError().code, 'ABORT_ERR');
  assert.equal(H.parseHttpUrl('https://example.com/a#frag').hash, '');
  assert.throws(() => H.parseHttpUrl('ftp://x/y'), /unsupported url scheme/);
  assert.throws(() => H.parseHttpUrl('https://u:p@example.com/'), /credentials/);
  const cur = new URL('https://example.com/a');
  assert.equal(H.redirectTarget(cur, '/b').pathname, '/b');
  assert.throws(() => H.redirectTarget(cur, 'https://other.example/b'), /cross-origin/);
  assert.throws(() => H.redirectTarget(cur, 'http://example.com/b'), /https downgrade/);
  const err = H.httpError(
    { statusCode: 429, headers: { 'retry-after': '7' } },
    '{"error":{"message":"REQUEST_LIMIT_EXCEEDED"}}',
  );
  assert.deepEqual(
    [err.message, err.statusCode, err.retryAfterMs, err.wgErrorMessage],
    ['HTTP 429 REQUEST_LIMIT_EXCEEDED', 429, 7000, 'REQUEST_LIMIT_EXCEEDED'],
  );
});

test('распил: декодеры, агент, санитайз гейта, дедлайн', async () => {
  assert.deepEqual(H.decodersFor(''), []);
  assert.deepEqual(H.decodersFor('identity'), []);
  assert.throws(() => H.decodersFor('zstd'), /unsupported content-encoding/);
  const [gunzip] = H.decodersFor('gzip');
  const chunks = [];
  gunzip.on('data', (c) => chunks.push(c));
  await new Promise((resolve, reject) => {
    gunzip.on('end', resolve);
    gunzip.on('error', reject);
    gunzip.end(zlib.gzipSync('{"gz":true}'));
  });
  assert.equal(Buffer.concat(chunks).toString('utf8'), '{"gz":true}');
  assert.equal(H.keepAliveAgent({}), undefined);
  const clean = new Error('plain failure');
  assert.equal(H.sanitizeGateError(clean), clean);
  const dirty = new Error('gate https://x/?application_id=secretvalue');
  dirty.code = 'E_GATE';
  const sanitized = H.sanitizeGateError(dirty);
  assert.deepEqual([sanitized.message, sanitized.code], ['rate gate failed', 'E_GATE']);
  const before = Date.now();
  const deadline = H.deadlineFor(5000);
  assert.ok(deadline >= before + 5000 && deadline <= Date.now() + 5000);
  assert.ok(H.deadlineFor(0) >= before + 12000);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('net-fetch-helpers.js'));
  assert.ok(
    fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').includes('net-fetch-helpers.js'),
  );
  assert.ok(
    fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8').includes("'net-fetch-helpers.js'"),
  );
  for (const f of ['net-fetch.js', 'net-fetch-helpers.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ' = ' + lines);
  }
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools/ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    ratchet.grandfathered['net-fetch.js'] === undefined ||
      ratchet.grandfathered['net-fetch.js'] > 600,
    'grandfathered только для >600: net-fetch.js',
  ); // фаза32: cap в baseline
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools/catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['net-fetch-helpers.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});
