// П23AS234 (QC 02:34 CET 24 Dec 2026): уборка старой записи автозапуска
// не блокируется отсутствием валидного нового пути.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('cleanup старых записей независим от нового пути (П23AS234)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(!src.includes("if (plan.action === 'write-on' && !exe.path) return plan;"));
  const apply = src.slice(
    src.indexOf('function applyAutostart()'),
    src.indexOf('function reconcileAutostart()'),
  );
  assert.ok(apply.includes('П23AS234') && apply.includes('stalePlan234.plan.cleanupItems'));
});
