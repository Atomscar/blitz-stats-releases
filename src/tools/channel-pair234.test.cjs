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

test('П23CP234 сторож пары подключён в workflow поименно', () => {
  const root = path.join(__dirname, '..', '..');
  if (!fs.existsSync(path.join(root, '.github/workflows/build-release.yml'))) return; // нет workflow рядом — проверка только в зеркале
  const build = fs.readFileSync(path.join(root, '.github/workflows/build-release.yml'), 'utf8');
  const verify = fs.readFileSync(path.join(root, '.github/workflows/channel-verify.yml'), 'utf8');
  for (const [label, text] of [
    ['build-release', build],
    ['channel-verify', verify],
  ]) {
    assert.ok(text.includes('пара канала согласована'), label + ': проверка пары подключена');
    assert.ok(text.includes('flags.json'), label + ': документ флагов назван');
  }
  const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  assert.ok(src.includes('--flags <flags.json>'), 'подсказка использования называет --flags');
});
