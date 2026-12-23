// diag-owner-gen234.test.cjs — П23DG234 (QC 22:49): поколение
// владельца диагностики, прогон/объяснение прежнего отбрасываются.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('П23DG234: поколение владельца диагностики поименно', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(main.includes('diagRuntime.ownerGen = (diagRuntime.ownerGen || 0) + 1'));
  assert.ok(main.includes('diagRuntime.lastRun = null; diagRuntime.lastExplanation = null;'));
  assert.ok(main.includes('ownerGen234'));
  assert.ok(main.includes('explainGen234'));
});
