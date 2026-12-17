// p7-journal-invariants.test.cjs — п.87+84 (2.3.0), BX3: НАСТОЯЩИЙ
// журнал приложения (diagnostics.createInputJournal: только формы
// аргументов, секреты в журнал не попадают по построению) и scrub
// диагностики. Раньше тестировался ring-journal из p7-lib, которого
// в приложении нет.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Diagnostics = require('../diagnostics.js');

test('87: журнал приложения вытесняет старое, export пригоден для репорта', () => {
  const j = Diagnostics.createInputJournal({ cap: 3, seed: 42 });
  for (let i = 0; i < 10; i++) j.record('click', 'кнопка ' + i, [i]);
  const entries = j.entries();
  assert.equal(entries.length, 3);
  assert.equal(entries[2].name, 'кнопка 9');
  assert.equal(entries[2].seq, 10);
  const exported = j.exportJournal();
  assert.equal(exported.seed, 42);
  assert.equal(exported.entries.length, 3);
  assert.doesNotThrow(() => JSON.stringify(exported));
  let replayed = 0;
  j.replay(() => {
    replayed += 1;
  });
  assert.equal(replayed, 3);
});

test('87: значения аргументов (секреты) в журнал не попадают — только формы', () => {
  const j = Diagnostics.createInputJournal({ cap: 10, seed: 1 });
  j.record('refresh', 'wg-api', ['application_id=0123456789abcdef0123456789abcdef']);
  j.record('activate', 'license', ['BS-AAAA-BBBB-CCCC-DDDD-EEEEE']);
  const text = JSON.stringify(j.exportJournal());
  assert.ok(!text.includes('0123456789abcdef'));
  assert.ok(!text.includes('BS-AAAA'));
  assert.ok(text.includes('"string"'), 'форма аргумента записана');
  // И scrub диагностики на случай, если секрет всё же попал в текст:
  assert.ok(
    !Diagnostics.scrubText('url?application_id=0123456789abcdef0123456789abcdef&x=1').includes(
      '0123456789abcdef',
    ),
  );
  assert.ok(!Diagnostics.scrubText('ключ BS-AAAA-BBBB-CCCC-DDDD-EEEEE').includes('BS-AAAA-BBBB'));
});

test('84: битый отчёт — список нарушений валидации, не исключение', () => {
  const bad = Diagnostics.validateReport(null);
  assert.ok(Array.isArray(bad) && bad.length > 0);
  assert.ok(bad.includes('kind'));
  const partial = Diagnostics.validateReport({ kind: 'error' });
  assert.ok(partial.includes('error'));
  assert.doesNotThrow(() => Diagnostics.validateReport({ kind: 42, counters: 'x' }));
});
