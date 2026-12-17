// phase24-frontM.test.cjs — useful №1275/1276 (фаза 24, фронт M), exe.
// Intl.PluralRules в ядре склонений; cause/AggregateError в scrubObject.
// Seeded negative внутри.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'renderer/p1-features-core.js'));
const Diag = require(path.join(ROOT, 'diagnostics-core2.js'));

test('1275 склонения CLDR: 11/111 many, 21 one, 1,5 few, NaN many', () => {
  const got = [0, 1, 2, 5, 11, 21, 22, 101, 111, 1.5, NaN, Infinity].map((n) =>
    Core.pluralRu(n, 'бой', 'боя', 'боёв'),
  );
  assert.deepEqual(got, [
    'боёв',
    'бой',
    'боя',
    'боёв',
    'боёв',
    'бой',
    'боя',
    'бой',
    'боёв',
    'боя',
    'боёв',
    'боёв',
  ]);
  assert.ok(
    fs
      .readFileSync(path.join(ROOT, 'renderer/p1-features-core.js'), 'utf8')
      .includes('Intl.PluralRules'),
  );
});

test('1276 cause и AggregateError в scrubObject, секрет скрыт, кап 20', () => {
  const root = new Error('корень token=FAKESECRET123');
  root.code = 'ECONNRESET';
  const out = Diag.scrubObject({ error: new Error('обёртка', { cause: root }) }, []);
  assert.equal(out.error.cause.code, 'ECONNRESET');
  assert.ok(!JSON.stringify(out).includes('FAKESECRET123'));
  const agg = new AggregateError(
    Array.from({ length: 100 }, (_, i) => new Error('отказ ' + i)),
    'проверки',
  );
  assert.equal(Diag.scrubObject(agg, []).errors.length, 20);
});

test('1276 цикл и глубина 100 — маркер глубины', () => {
  const cyc = new Error('цикл');
  cyc.cause = cyc;
  assert.ok(JSON.stringify(Diag.scrubObject(cyc, [])).includes('повторная ссылка')); // Ф31: цикл назван точно
  let deep = new Error('дно');
  for (let i = 0; i < 100; i += 1) deep = new Error('уровень ' + i, { cause: deep });
  assert.ok(JSON.stringify(Diag.scrubObject(deep, [])).includes('глубина'));
});

test('seeded negative: сломанное склонение и потеря cause ловятся', () => {
  const brokenPlural = (n) => (n % 10 === 1 ? 'бой' : 'боёв');
  assert.notEqual(brokenPlural(11), Core.pluralRu(11, 'бой', 'боя', 'боёв'));
  const brokenSer = (e) => JSON.stringify({ message: e.message });
  const wrap = new Error('обёртка', { cause: new Error('корень') });
  assert.ok(!brokenSer(wrap).includes('корень'));
});
