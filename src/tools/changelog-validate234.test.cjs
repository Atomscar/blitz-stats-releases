'use strict';
/* П23CL234 (QC 18:54): валидатор журнала в гейтах; мутации битой даты,
 * даты из будущего и невыпущенной релизной записи краснеют. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { changelogProblems } = require('./changelog-validate234.cjs');

test('П23CL234: журнал строгий, мутации краснеют поименно', () => {
  const entries = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'changelog.json'), 'utf8'));
  assert.deepEqual(changelogProblems(entries), []);
  assert.deepEqual(changelogProblems(entries, { release: true }), []);
  const bad = structuredClone(entries);
  bad[1].date = 'вчера!!';
  assert.ok(changelogProblems(bad).length);
  const future = structuredClone(entries);
  future[1].date = '2999-01-01';
  assert.ok(changelogProblems(future).some((p) => p.includes('будущего')));
  const unreleased = structuredClone(entries);
  unreleased[0].unreleased = true;
  unreleased[0].date = '';
  assert.ok(changelogProblems(unreleased, { release: true }).length);
});
