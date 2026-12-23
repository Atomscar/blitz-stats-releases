// П23QP232: недоставленные тосты достижения не теряются при слиянии
// алиасов записи квестов одного владельца (контроль качества 09:19 CET).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../quests.js');

test('алиас с ведущими нулями: pending сливается в каноническую запись', () => {
  const s = {
    questsByAccount: {
      '123:eu': { unlocked: {}, observed: {}, seeded: true, questNotifyPending: ['battles-100'] },
      '00123:eu': {
        unlocked: {},
        observed: {},
        seeded: true,
        questNotifyPending: ['tank-100', 'battles-100'],
      },
    },
  };
  const qr = Q.accountQuestRecord(s, 123, true, 'eu');
  assert.deepEqual(Object.keys(s.questsByAccount), ['123:eu']);
  assert.deepEqual([...qr.rec.questNotifyPending].sort(), ['battles-100', 'tank-100']);
});

test('голая legacy-запись рядом с региональной: pending сохраняется', () => {
  const s = {
    questsByAccount: {
      '123:eu': { unlocked: {}, observed: {}, seeded: true },
      123: { unlocked: {}, observed: {}, seeded: true, questNotifyPending: ['streak-5'] },
    },
  };
  const qr = Q.accountQuestRecord(s, 123, true, 'eu');
  assert.deepEqual(Object.keys(s.questsByAccount), ['123:eu']);
  assert.deepEqual(qr.rec.questNotifyPending, ['streak-5']);
});

test('только алиасы: pending всех алиасов сливается без дублей и мусора', () => {
  const s = {
    questsByAccount: {
      '00123:eu': {
        unlocked: {},
        observed: {},
        seeded: true,
        questNotifyPending: ['frags-7', 'мусор-нет-такого', 42],
      },
      '000123:EU': {
        unlocked: {},
        observed: {},
        seeded: true,
        questNotifyPending: ['frags-7', 'damage-5000'],
      },
    },
  };
  const qr = Q.accountQuestRecord(s, 123, true, 'eu');
  assert.deepEqual(Object.keys(s.questsByAccount), ['123:eu']);
  assert.deepEqual([...qr.rec.questNotifyPending].sort(), ['damage-5000', 'frags-7']);
});

test('чужая запись pending не отдаёт и не трогается', () => {
  const s = {
    questsByAccount: {
      '123:eu': { unlocked: {}, observed: {}, seeded: true },
      '456:eu': { unlocked: {}, observed: {}, seeded: true, questNotifyPending: ['tank-500'] },
      '00123:na': { unlocked: {}, observed: {}, seeded: true, questNotifyPending: ['tank-1000'] },
    },
  };
  const qr = Q.accountQuestRecord(s, 123, true, 'eu');
  assert.equal(qr.rec.questNotifyPending, undefined);
  assert.deepEqual(s.questsByAccount['456:eu'].questNotifyPending, ['tank-500']);
  assert.deepEqual(s.questsByAccount['00123:na'].questNotifyPending, ['tank-1000']);
});
