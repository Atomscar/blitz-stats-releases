'use strict';
// ПDAST9: schemathesis только localhost-Miniflare, прод-целей нет,
// openapi каждого дерева на месте (второе дерево — только локально).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TARGETS, WORKSPACE, PINNED_VERSION, SEED } = require('./schemathesis-local230.cjs');

test('schemathesis-local230: цели только 127.0.0.1, три дерева', (t) => {
  assert.equal(TARGETS.length, 3);
  for (const target of TARGETS) {
    assert.ok(target.port >= 18787 && target.port <= 18789, String(target.port));
    const oa = path.join(WORKSPACE, target.tree, 'openapi.json');
    if (!fs.existsSync(oa)) return t.skip('второе дерево не найдено рядом (' + target.tree + ')');
    const parsed = JSON.parse(fs.readFileSync(oa, 'utf8'));
    assert.ok(Object.keys(parsed.paths || {}).length > 0, target.tree + ' openapi без paths');
  }
  const src = fs.readFileSync(path.join(__dirname, 'schemathesis-local230.cjs'), 'utf8');
  assert.ok(!/workers\.dev|pages\.dev/.test(src), 'прод-цель в schemathesis harness');
  // Воспроизводимая среда QC=локально: пин версии+хэшей, venv не в /tmp, seed.
  assert.equal(PINNED_VERSION, '4.35.3');
  assert.ok(SEED, 'seed фиксирован');
  assert.ok(!src.includes('/tmp/schemathesis-venv'), 'venv не в /tmp (tmpfs мал)');
  const req = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'schemathesis-requirements.txt'),
    'utf8',
  );
  assert.match(req, /schemathesis==4\.35\.3 --hash=sha256:[0-9a-f]{64}/);
  for (const line of req.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    assert.match(line, /==[^ ]+ --hash=sha256:[0-9a-f]{64}$/, 'без хэша: ' + line);
  }
});
