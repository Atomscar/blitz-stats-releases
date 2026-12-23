// update-size-round234.test.cjs — П23SZ234 (QC 22:54): нужное место
// округляется вверх, свободное вниз, малое — «<1», тысячи группируются.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const plan = require('../update-plan.js');
const MB = 1048576;

test('П23SZ234: направление округления подписей размера', () => {
  const v = plan.updateDownloadPlan({
    downloadBytes: Math.round(100.2 * MB),
    freeDiskBytes: Math.round(100.9 * MB),
  });
  assert.equal(v.action, 'blocked');
  assert.ok(v.message.includes('свободно 100 МБ'), v.message);
  assert.ok(!v.message.includes('свободно 101 МБ'), v.message);
  const small = plan.updateDownloadPlan({
    downloadBytes: 200 * MB,
    freeDiskBytes: Math.round(0.5 * MB),
  });
  assert.ok(small.message.includes('свободно <1 МБ'), small.message);
  const grouped = plan.updateDownloadPlan({
    downloadBytes: 7000 * MB,
    freeDiskBytes: 6000 * MB,
  });
  assert.ok(/6\s000 МБ/.test(grouped.message), grouped.message);
});
