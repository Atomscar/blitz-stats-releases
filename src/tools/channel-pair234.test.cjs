// П23CP234 (QC 00:04): сторож согласованности пары канала поименно.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
test('П23CP234 пара канала в верификаторе поименно', () => {
  const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  for (const needle of ["'--flags'", 'rollout.version', 'currentPct', 'пара канала']) {
    assert.ok(src.includes(needle), 'сторож пары канала снят поименно: ' + needle);
  }
});
