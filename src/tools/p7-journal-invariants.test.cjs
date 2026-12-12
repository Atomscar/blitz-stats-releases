// p7-journal-invariants.test.cjs — п.87+84 (2.3.0): кольцевой журнал
// действий (воспроизведение в один клик, секреты скрабятся) и мягкие
// инварианты невозможных цифр (нарушение в диагностику, не краш).
// Запуск: node --test tools/p7-journal-invariants.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Lib = require('./p7-lib.cjs');

test('87: журнал вытесняет старое, snapshot пригоден для репорта', () => {
  const j = Lib.createRingJournal(3);
  for (let i = 0; i < 10; i++) j.push('click', 'кнопка ' + i, 1000 + i);
  const snap = j.snapshot();
  assert.equal(snap.entries.length, 3);
  assert.equal(snap.totalSeen, 10);
  assert.equal(snap.entries[2].detail, 'кнопка 9');
  assert.doesNotThrow(() => JSON.stringify(snap));
});

test('87: секреты не попадают в журнал даже если их передали', () => {
  const j = Lib.createRingJournal(10);
  j.push('refresh', 'url?application_id=0123456789abcdef0123456789abcdef&x=1');
  j.push('activate', 'ключ BS-AAAA-BBBB-CCCC-DDDD введён');
  const text = JSON.stringify(j.snapshot());
  assert.ok(!text.includes('0123456789abcdef'));
  assert.ok(!text.includes('BS-AAAA'));
  assert.ok(text.includes('[скрыто]'));
});

test('84: невозможные цифры — список нарушений, не исключение', () => {
  assert.deepEqual(
    Lib.checkStatsInvariants({ battles: 10, wins: 11, shots: 5, hits: 9 }),
    ['wins>battles', 'hits>shots'],
  );
  assert.deepEqual(Lib.checkStatsInvariants({ battles: 10, wins: 6, damage_dealt: 100 }), []);
  assert.ok(Lib.checkStatsInvariants({ battles: NaN }).length > 0);
  assert.deepEqual(Lib.checkStatsInvariants(null), ['stats: не объект']);
  const sink = [];
  assert.equal(Lib.softAssert(1 > 2, 'один больше двух', sink), false);
  assert.deepEqual(sink, ['один больше двух']);
});
