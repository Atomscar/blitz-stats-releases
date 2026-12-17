// p7-fuzz.test.cjs — п.116 (2.3.0), BX4: фаззинг НАСТОЯЩЕЙ валидации
// приложения: ipc-validate.js (каналы/аргументы), settings-validate.js,
// stability.js (checksum/crash-marker). Корпус генерируется здесь
// (seed фиксирован), реализации под тест — только код приложения.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IpcValidate = require('../ipc-validate.js');
const Settings = require('../settings-validate.js');
const Stability = require('../stability.js');
const Fixtures = require('./p7-fixtures.cjs');

function fuzzInputs(count, seed) {
  const rng = Fixtures.seededRng(seed);
  const atoms = [
    null,
    undefined,
    true,
    false,
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    '',
    'x',
    'KoJlu6pu',
    '__proto__',
    'constructor',
    [],
    [1, 'a', null],
    {},
    { a: 1 },
    { channel: 'state' },
    'x'.repeat(9000),
    '{"__proto__":{"polluted":1}}',
    '2026-12-12',
    -0,
    2 ** 53,
  ];
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = atoms[Fixtures.randInt(rng, 0, atoms.length - 1)];
    const b = atoms[Fixtures.randInt(rng, 0, atoms.length - 1)];
    out.push(i % 3 === 0 ? a : i % 3 === 1 ? [a, b] : { v: a, w: [b] });
  }
  return out;
}

test('116/BX4: 3000 битых входов через ipc-validate/settings/stability — без падений', () => {
  const channels = Object.keys(IpcValidate.IPC_SPECS);
  assert.ok(channels.length > 10, 'реестр каналов на месте');
  const rng = Fixtures.seededRng(116);
  let accepted = 0;
  let rejected = 0;
  for (const input of fuzzInputs(3000, 116)) {
    const channel =
      rng() < 0.7
        ? channels[Fixtures.randInt(rng, 0, channels.length - 1)]
        : String(input && input.channel ? input.channel : input);
    let verdict;
    assert.doesNotThrow(() => {
      verdict = IpcValidate.validateIpcPayload(channel, [input]);
    });
    assert.equal(typeof verdict.ok, 'boolean');
    if (verdict.ok) accepted += 1;
    else rejected += 1;
    assert.doesNotThrow(() => Settings.validateNickname(input));
    assert.doesNotThrow(() => Settings.validateRegion(input));
    assert.doesNotThrow(() => Settings.validateShortText(input));
    assert.doesNotThrow(() => Stability.verifyChecksum(input));
    assert.doesNotThrow(() => Stability.normalizeCrashMarker(input));
    assert.doesNotThrow(() => Stability.parseFeatureFlags(input));
  }
  assert.ok(accepted > 0 && rejected > 0, 'корпус реально смешанный: ' + accepted + '/' + rejected);
  assert.equal({}.polluted, undefined, '__proto__ из фаззинга не сработал');
});

test('116/BX4: валидный канал проходит, мусорный/огромный/циклический — нет', () => {
  const noArgChannel = Object.keys(IpcValidate.IPC_SPECS).find(
    (k) => IpcValidate.IPC_SPECS[k].length === 0,
  );
  assert.ok(noArgChannel, 'есть канал без аргументов');
  assert.deepEqual(IpcValidate.validateIpcPayload(noArgChannel, []), { ok: true });
  assert.equal(IpcValidate.validateIpcPayload('rm-rf', []).ok, false);
  assert.equal(IpcValidate.validateIpcPayload('__proto__', []).ok, false);
  assert.equal(
    IpcValidate.validateIpcPayload(noArgChannel, ['x'.repeat(2 * 1024 * 1024)]).ok,
    false,
  );
  const cyclic = {};
  cyclic.self = cyclic;
  const anyChannel = Object.keys(IpcValidate.IPC_SPECS)[0];
  assert.equal(IpcValidate.validateIpcPayload(anyChannel, [cyclic]).ok, false);
  // Мутация-сторож BX4: если validateIpcPayload станет () => ({ok:true}),
  // этот тест обязан покраснеть (раньше фаззился helper, не приложение).
  assert.equal(IpcValidate.validateIpcPayload(null, null).ok, false);
});
