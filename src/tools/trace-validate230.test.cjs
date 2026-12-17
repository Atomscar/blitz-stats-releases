// trace-validate230.test.cjs — ПФАЗЗ7-230 proof: трассы по
// Quint/Alloy модели валидны, поддельные ловятся, файлы моделей на месте.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Trace = require('./trace-validate230.cjs');

test('ПФАЗЗ7: 500 трасс лицензии/store по модели + негативный контроль', () => {
  const result = Trace.selfTest();
  assert.equal(result.ok, true, JSON.stringify(result.bad));
  assert.ok(result.forgedBad.includes('revoked-with-seat'));
  assert.ok(result.forgedBad.includes('revoked-resurrected'));
});

test('ПФАЗЗ7: Quint и Alloy модели на месте с инвариантами/check', () => {
  const dir = path.join(__dirname, 'models230');
  const qnt = fs.readFileSync(path.join(dir, 'license-store.qnt'), 'utf8');
  const als = fs.readFileSync(path.join(dir, 'license-store.als'), 'utf8');
  assert.ok(qnt.includes('val inv'));
  assert.ok(als.includes('check NoSeatLeak'));
  assert.ok(als.includes('check MonotonicStore'));
  assert.ok(als.includes('check RevokedAbsorbing'));
  assert.ok(als.includes('check TrialExpiredAbsorbing'));
  assert.ok(qnt.includes('keyState == Active implies seats == 1'));
});

test('ПФАЗЗ7: паритет действий JS-зеркала и Quint-модели', () => {
  const qnt = fs.readFileSync(path.join(__dirname, 'models230', 'license-store.qnt'), 'utf8');
  const actions = [...qnt.matchAll(/action (\w+) =/g)]
    .map((m) => m[1])
    .filter((a) => a !== 'init' && a !== 'step');
  assert.deepEqual(actions.sort(), Object.keys(Trace.TRANSITIONS).sort());
});

test('ПФАЗЗ7: нелегальное действие при легальных состояниях ловится переигрыванием', () => {
  const trace = [
    { action: 'init', state: { ...Trace.INITIAL } },
    // deactivate из Fresh невозможен, хотя состояние само по себе легально.
    { action: 'deactivate', state: { ...Trace.INITIAL } },
  ];
  assert.ok(Trace.validateTrace(trace).includes('illegal-action:deactivate'));
  const lying = [
    { action: 'init', state: { ...Trace.INITIAL } },
    { action: 'migrate', state: { ...Trace.INITIAL, storeVersion: 3 } },
  ];
  assert.ok(Trace.validateTrace(lying).some((b) => b.startsWith('state-mismatch:migrate')));
  assert.ok(Trace.validateTrace([]).includes('empty-trace'));
});

test('ПФАЗЗ7/A15: исчерпывающий BFS достижимых состояний без нарушений', () => {
  const proof = Trace.exhaustiveProof();
  assert.equal(proof.ok, true, JSON.stringify(proof.bad));
  assert.ok(proof.states > 50, 'состояний: ' + proof.states);
  assert.ok(proof.edges > proof.states, 'рёбер: ' + proof.edges);
});
