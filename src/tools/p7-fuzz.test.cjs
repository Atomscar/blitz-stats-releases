// p7-fuzz.test.cjs — п.116 (2.3.0): фаззинг хранилища и IPC.
// Тысячи битых входов: разбор store и валидация IPC не падают,
// прототип не загрязняется, неизвестные каналы отклоняются.
// Запуск: node --test tools/p7-fuzz.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Lib = require('./p7-lib.cjs');
const Settings = require('../settings-validate.js');
const Stability = require('../stability.js');

const registry = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'ipc-registry.json'), 'utf8'),
);

test('116: 3000 битых входов store/IPC — без падений и загрязнения прототипа', () => {
  const inputs = Lib.fuzzInputs(3000, 116);
  let parsed = 0;
  let rejected = 0;
  for (const input of inputs) {
    const store = Lib.parseStoreSafe(input);
    if (store.ok) parsed += 1;
    const ipc = Lib.validateIpcPayload(
      input && typeof input === 'object' && 'channel' in input ? input : { channel: input },
      registry,
    );
    if (!ipc.ok) rejected += 1;
    assert.doesNotThrow(() => Settings.validateNickname(input));
    assert.doesNotThrow(() => Stability.verifyChecksum(input));
    assert.doesNotThrow(() => Lib.checkStatsInvariants(input));
  }
  assert.ok(parsed > 0 && rejected > 0, 'корпус реально смешанный');
  assert.equal({}.polluted, undefined, '__proto__ из фаззинга не сработал');
});

test('116: валидный IPC-канал проходит, мусорный и огромный — нет', () => {
  const known = Object.values(registry)[0][0];
  assert.deepEqual(Lib.validateIpcPayload({ channel: known, payload: { a: 1 } }, registry), {
    ok: true,
  });
  assert.equal(Lib.validateIpcPayload({ channel: 'rm-rf', payload: {} }, registry).ok, false);
  assert.equal(
    Lib.validateIpcPayload({ channel: known, payload: 'x'.repeat(2 * 1024 * 1024) }, registry).ok,
    false,
  );
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(Lib.validateIpcPayload({ channel: known, payload: cyclic }, registry).ok, false);
});
