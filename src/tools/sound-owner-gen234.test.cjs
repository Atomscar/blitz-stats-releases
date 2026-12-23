// П23SG234 (QC 23:34): летящий звуковой сигнал прежнего аккаунта —
// поколение владельца звука, метка не воскресает после смены.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
function check(html) {
  for (const needle of [
    'let soundOwnerGen234 = 0',
    'const gen234 = soundOwnerGen234',
    'soundOwnerGen234++',
    "if (gen234 !== soundOwnerGen234) return { battle: 'defer', update: null }",
    'if (pendingBattleCueId === st.lastBattle.id) pendingBattleCueId = 0',
    'pendingCue.resolve(false); pendingCue = null',
  ]) {
    assert.ok(html.includes(needle), 'поколение звука снято поименно: ' + needle);
  }
}
test('П23SG234 поколение владельца звука поименно', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  check(html);
  assert.throws(() => check(html.replace('soundOwnerGen234++', 'soundOwnerGen234')));
  assert.throws(() => check(html.replace("battle: 'defer'", 'battle: true')));
});
