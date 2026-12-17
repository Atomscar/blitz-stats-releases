// fuzz-oracles230.test.cjs — ПФАЗЗ1-230 proof: семантические оракулы
// ловят свои классы (негативные контроли), мутатор со словарём/корпусом
// гоняет IPC-валидацию и pickle-парсер без нарушений оракулов.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Oracles = require('./fuzz-oracles230.cjs');
const Target = require('./jazzer-target230.cjs');

test('ПФАЗЗ1: оракулы ловят NaN/Inf, секрет, выход пути, pollution (негативные контроли)', () => {
  assert.ok(Oracles.oracleFiniteNumbers({ a: [1, NaN] }).includes('non-finite-number'));
  assert.ok(Oracles.oracleFiniteNumbers({ a: Infinity }).includes('non-finite-number'));
  assert.deepEqual(Oracles.oracleFiniteNumbers({ a: [1, 2.5, null, 'x'] }), []);
  const fakeSecret = 'proof-secret-value-0123456789';
  assert.ok(
    Oracles.oracleNoSecretLeak('err ' + fakeSecret, [fakeSecret]).includes(
      'known-secret-in-output',
    ),
  );
  assert.ok(Oracles.oracleNoSecretLeak('x'.repeat(0) + 'a'.repeat(64), []).length > 0);
  assert.equal(Oracles.scrubText('k=' + 'a'.repeat(64)).includes('a'.repeat(64)), false);
  assert.deepEqual(Oracles.oraclePathInsideRoot('../etc/passwd', '/tmp/root'), [
    'path-escapes-root',
  ]);
  assert.deepEqual(Oracles.oraclePathInsideRoot('sub/file.json', '/tmp/root'), []);
  const before = Oracles.snapshotPrototype();
  assert.deepEqual(Oracles.oraclePrototypeClean(before), []);
  assert.ok(Oracles.oraclePrototypeClean('tampered').includes('prototype-polluted'));
});

test('ПФАЗЗ1: 4000 мутаций корпуса (словарь реплеев/IPC) без нарушений оракулов', async () => {
  const dict = Target.loadDictionary();
  assert.ok(dict.length >= 10, 'словарь на месте');
  const corpusDir = path.join(__dirname, 'fuzz-corpus230');
  const seeds = fs
    .readdirSync(corpusDir)
    .filter((f) => f.startsWith('seed-'))
    .map((f) => fs.readFileSync(path.join(corpusDir, f)));
  assert.ok(seeds.length >= 3, 'корпус на месте');
  const rng = Oracles.seededRng(2301);
  for (let i = 0; i < 4000; i++) {
    let data = seeds[i % seeds.length];
    const rounds = 1 + Math.floor(rng() * 4);
    for (let r = 0; r < rounds; r++) data = Oracles.mutateBytes(data, rng, dict);
    await Target.fuzz(data);
  }
  assert.equal({}.polluted, undefined);
});
