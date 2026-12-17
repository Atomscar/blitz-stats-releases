// health-core230.test.cjs — 2.3.0, распил порция 8: health230.js
// (755->565, baseline 685 не поднят): хелперы и п.73 (дрейф схемы WG
// API) вынесены дословно в health-core230.js (234, UMD-ядро) ради
// ratchet ≤600. Известные значения (golden снят до распила и совпал
// после), реэкспорт API health230 (===), браузерный UMD-путь и
// регистрация в упаковке/startup/catch-baseline.
// Запуск: node --test tools/health-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const C = require('../health-core230.js');
const H = require('../health230.js');

test('распил: хелперы ядра — известные значения', () => {
  assert.equal(C.num(5), 5);
  assert.equal(C.num('5'), null);
  assert.equal(C.num([]), null);
  assert.equal(C.num(true), null);
  assert.equal(C.num(Number.NaN), null);
  assert.equal(C.validDay('2026-02-28'), true);
  assert.equal(C.validDay('2026-02-30'), false);
  assert.equal(C.validDay('28.02.2026'), false);
  assert.equal(C.isObj({}), true);
  assert.equal(C.isObj([]), false);
  assert.equal(C.typeOf(null), 'null');
  assert.equal(C.typeOf([]), 'array');
  assert.deepEqual(C.copyChecks({ a: 'ok', b: 'banana', c: 'warn' }), {
    a: 'ok',
    b: 'fail',
    c: 'warn',
  });
  assert.deepEqual(C.copyChecks(null), {});
  const evil = {};
  Object.defineProperty(evil, 'boom', {
    enumerable: true,
    get() {
      throw new Error('g');
    },
  });
  assert.equal(C.safeGet(evil, 'boom'), undefined);
  assert.equal(C.safeGetStrict(evil, 'boom'), C.GETTER_THROW);
});

test('распил: п.73 отпечаток и дрейф схемы — известные значения', () => {
  assert.deepEqual(
    C.schemaFingerprint({
      a: 1,
      b: 'x',
      c: { d: [1, { e: null }], f: true },
      'a.b': 2,
      '': { g: 1 },
    }),
    {
      '\\e': 'object',
      '\\e.g': 'number',
      a: 'number',
      'a\\.b': 'number',
      b: 'string',
      c: 'object',
      'c.d': 'array',
      'c.d.0': 'number',
      'c.d.1': 'object',
      'c.d.1.e': 'null',
      'c.f': 'boolean',
    },
  );
  assert.equal(C.schemaFingerprint(null), null);
  assert.equal(C.schemaFingerprint([]), null);
  assert.deepEqual(
    C.wgSchemaDrift(
      { battles: 'number', wins: 'number', name: 'string' },
      { battles: 10, name: null, extra: 1 },
    ),
    {
      ok: false,
      level: 'alarm',
      missing: ['wins'],
      typeChanged: [],
      added: ['extra'],
      nulled: ['name'],
    },
  );
  assert.deepEqual(
    C.wgSchemaDrift(
      { 'statistics.all.battles': 'number', 'statistics.all.wins': 'number' },
      { statistics: { all: { battles: '10' } } },
    ),
    {
      ok: false,
      level: 'alarm',
      missing: ['statistics.all.wins'],
      typeChanged: [{ field: 'statistics.all.battles', was: 'number', now: 'string' }],
      added: ['statistics', 'statistics.all'],
      nulled: [],
    },
  );
  assert.equal(C.wgSchemaDrift({ a: 'banana' }, { a: 1 }), null);
  assert.deepEqual(C.wgSchemaDrift({ 'a.b': 'number' }, { 'a.b': 5 }), {
    ok: true,
    level: 'ok',
    missing: [],
    typeChanged: [],
    added: [],
    nulled: [],
  });
});

test('распил: API health230 прежний, реэкспорт === ядру', () => {
  assert.deepEqual(Object.keys(H), [
    'schemaFingerprint',
    'wgSchemaDrift',
    'validateStoreShape',
    'planMigration',
    'selfHealNext',
    'LADDER',
    'healthHistoryAppend',
    'healthTrend',
    'unknownTagStats',
  ]);
  assert.equal(H.schemaFingerprint, C.schemaFingerprint);
  assert.equal(H.wgSchemaDrift, C.wgSchemaDrift);
  // Родительская часть поверх ядра — известные значения из golden.
  assert.deepEqual(
    H.validateStoreShape(
      { schemaVersion: 2, nick: 'x', n: 3 },
      { version: 2, required: { nick: 'string', n: 'number' } },
    ),
    { ok: true, errors: [] },
  );
  // DH0106D17-ZLN46: пустое состояние — не «всё здорово», а give-up:
  // ни одного явного флага, состояние не доказано.
  assert.deepEqual(H.selfHealNext({}, 3), {
    action: 'give-up',
    label: 'состояние самовосстановления не передано — нужна диагностика',
    record: { at: null, action: 'give-up', pending: [] },
  });
  // Явно здоровое состояние (все флаги false) — none.
  const healthy = {};
  for (const step of H.LADDER) healthy[step.when] = false;
  assert.deepEqual(H.selfHealNext(healthy, 3), {
    action: 'none',
    label: 'всё здорово',
    record: null,
  });
});

test('распил: браузерный UMD — ядро грузится перед родителем', () => {
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'health-core230.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'health230.js'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.HealthCore230, 'object');
  assert.equal(typeof sandbox.Health230, 'object');
  assert.equal(sandbox.Health230.schemaFingerprint, sandbox.HealthCore230.schemaFingerprint);
  assert.equal(sandbox.Health230.wgSchemaDrift({ a: 'number' }, { a: 1 }).ok, true);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('health-core230.js'), true);
  assert.ok(pkg.build.files.indexOf('health-core230.js') < pkg.build.files.indexOf('health230.js'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('health-core230.js'), true);
  assert.ok(ordering.indexOf('health-core230.js') < ordering.indexOf('health230.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'health-core230.js'"), true);
  assert.ok(startup.indexOf("'health-core230.js'") < startup.indexOf("'health230.js'"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['health-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('health230.js' in ratchet.grandfathered) || ratchet.grandfathered['health230.js'] > 600,
    'grandfathered только для >600: health230.js',
  ); // фаза32: cap в baseline
  for (const f of ['health230.js', 'health-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});
