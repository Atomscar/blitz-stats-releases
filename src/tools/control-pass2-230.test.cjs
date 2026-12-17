'use strict';
// П25CR-QE03: контрольный проход 2 в unit-гейте; в CI дерева web
// рядом нет — честный skip с причиной из allowlist gates.
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const WEB = '/home/hatch/workspace/blitz-stats-web';
test('контрольный проход 2 (21 система)', (t) => {
  if (!fs.existsSync(WEB)) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const res = spawnSync(process.execPath, [path.join(__dirname, 'control-pass2-230.cjs')], {
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(res.status, 0, (res.stdout || '') + (res.stderr || ''));
});
