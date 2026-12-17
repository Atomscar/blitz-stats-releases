// С15 (№264): тест шаблона триажа — кластеризация, scrub, пакет+proof.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  scrub,
  normalizeFingerprint,
  clusterReports,
  renderPackages,
} = require('./triage-package.cjs');

test('один дефект с разными цифрами/путями — один кластер', () => {
  const clusters = clusterReports([
    { title: 'OCR timeout 12000 ms', version: '2.3.0' },
    { title: 'ocr timeout 4500 ms', version: '2.3.0', count: 3 },
    { title: 'Widget blank', version: '2.2.9' },
    null,
    { title: '' },
  ]);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].count, 4);
  assert.deepEqual([...clusters[0].versions], ['2.3.0']);
});

test('секреты не попадают в пакет', () => {
  const out = renderPackages([
    {
      title: 'auth failed api_key=supersecretvalue123',
      message: 'Bearer abcdef0123456789abcdef token: xyz',
      version: '2.3.0',
    },
  ]);
  assert.doesNotMatch(out, /supersecretvalue123|abcdef0123456789abcdef|token: xyz/);
  assert.match(out, /\[скрыто\]/);
  assert.equal(scrub('hwid=deadbeefdeadbeef'), 'hwid=[скрыто]');
});

test('пакет содержит критерий и скелет proof; пусто — честно', () => {
  const out = renderPackages([{ fingerprint: 'crash widget', count: 2 }]);
  assert.match(out, /Пакет триажа 1/);
  assert.match(out, /test-triage-proof\.cjs/);
  assert.match(out, /зелёный дважды/);
  assert.match(renderPackages([]), /Кластеров нет/);
  assert.match(renderPackages([{ title: 'x' }], 5), /Кластеров нет/);
});

test('normalizeFingerprint режет пути и числа', () => {
  assert.equal(
    normalizeFingerprint('Error C:\\Users\\Ivan\\app.js line 42'),
    'error [path] line #',
  );
});
