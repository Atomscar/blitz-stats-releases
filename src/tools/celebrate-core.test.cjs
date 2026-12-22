// Blitz Stats — тесты celebrate-core.js (распил celebrate.js 924->545):
// константы/хелперы/ключи/claim/залпы вынесены дословно, API родителя
// прежний, реэкспорт — те же ссылки (===), UMD-ядро грузится перед
// родителем в браузере.
// Запуск: node --test tools/celebrate-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../celebrate-core.js');
const C = requireHere('../celebrate.js');

test('реэкспорт из celebrate.js — те же ссылки (===), порядок ключей прежний', () => {
  assert.deepEqual(Object.keys(C), [
    'BLITZ_CONFETTI_COLORS',
    'CELEBRATION_KINDS',
    'MAX_CELEBRATED_KEYS',
    'isCelebrated',
    'claimCelebration',
    'markCelebratedSilent',
    'reducedMotionOn',
    'burstsFor',
    'currentWinStreak',
    'goalCompletionEvents',
    'newMasterEvents',
    'newAchievementEvents',
    'fireCelebration',
    'canonicalKeyPart', // ПDH0949-YD02: main дедуплицирует pending по канону
    'ownerCelebrationKey', // П21UNM232
    'prepareCelebrationKey', // П22MAIN232 вынос из main под ratchet
    'cleanLabel',
    'unclaimCelebration', // П28NH28DH NH04 снятие фактического claim цели
  ]);
  assert.equal(C.BLITZ_CONFETTI_COLORS, Core.BLITZ_CONFETTI_COLORS);
  assert.equal(C.CELEBRATION_KINDS, Core.CELEBRATION_KINDS);
  assert.equal(C.MAX_CELEBRATED_KEYS, Core.MAX_CELEBRATED_KEYS);
  assert.equal(C.isCelebrated, Core.isCelebrated);
  assert.equal(C.claimCelebration, Core.claimCelebration);
  assert.equal(C.markCelebratedSilent, Core.markCelebratedSilent);
  assert.equal(C.unclaimCelebration, Core.unclaimCelebration); // П28NH28DH NH04
  assert.equal(C.reducedMotionOn, Core.reducedMotionOn);
  assert.equal(C.burstsFor, Core.burstsFor);
  assert.equal(C.canonicalKeyPart, Core.canonicalKeyPart);
  assert.equal(C.cleanLabel, Core.cleanLabel);
  assert.equal(C.ownerCelebrationKey, Core.ownerCelebrationKey);
  assert.equal(C.prepareCelebrationKey, Core.prepareCelebrationKey);
  assert.deepEqual(C.prepareCelebrationKey({}, 'win', 'b1', 1, 'eu'), {
    key: C.ownerCelebrationKey(1, 'eu', 'b1'),
    legacyDuplicate: false,
  });
  assert.deepEqual(C.prepareCelebrationKey({}, 'bad', 'b1', null, 'eu'), {
    key: '',
    legacyDuplicate: false,
  });
  assert.equal(Core.MAX_CELEBRATED_KEYS, 300);
  assert.ok(Object.isFrozen(Core.BLITZ_CONFETTI_COLORS));
});

test('claim/дедупликация: одно событие — один claim, мусор не claim-ится', () => {
  const s = {};
  assert.equal(C.claimCelebration(s, 'win', 'b1', '2026-12-13T00:00:00.000Z'), true);
  assert.equal(C.claimCelebration(s, 'win', 'b1', '2026-12-13T00:01:00.000Z'), false);
  assert.equal(C.isCelebrated(s, 'win', 'b1'), true);
  assert.equal(C.claimCelebration(s, 'bad', 'x'), false);
  assert.equal(C.claimCelebration(s, 'win', ''), false);
  assert.equal(C.claimCelebration(null, 'win', 'x'), false);
  C.markCelebratedSilent(s, 'goal', 'g1', '2026-12-13T00:02:00.000Z');
  assert.equal(C.isCelebrated(s, 'goal', 'g1'), true);
});

test('burstsFor/reducedMotionOn: виды и fail-closed', () => {
  assert.equal(C.burstsFor('win')[0].particleCount, 50);
  assert.equal(C.burstsFor('master')[0].shapes[0], 'star');
  assert.deepEqual(C.burstsFor('bad'), []);
  assert.equal(
    C.reducedMotionOn(() => ({ matches: true })),
    true,
  );
  assert.equal(
    C.reducedMotionOn(() => {
      throw new Error('x');
    }),
    true,
  );
  assert.equal(C.reducedMotionOn(null), false);
});

test('родитель: цели/Мастер/серия/fire на ядре работают как раньше', () => {
  assert.deepEqual(
    C.goalCompletionEvents([{ id: 1, target: 60, metric: 'winrate', title: 'WR' }], {
      winrate: 61.95,
    }).map((e) => e.id),
    [1],
  );
  assert.deepEqual(
    C.newMasterEvents({ 101: { m: 3 } }, [{ tankId: 101, mastery: 4, name: 'IS-7' }]),
    [{ tankId: 101, name: 'IS-7' }],
  );
  assert.equal(
    C.currentWinStreak([
      { battles: 1, wins: 1, at: 1 },
      { result: 'WIN', at: 2 },
    ]),
    2,
  );
  const st = {};
  const emitted = [];
  const r = C.fireCelebration(
    {
      celebrated: st,
      emit: (p) => emitted.push(p),
      nowIso: '2026-12-13T01:00:00.000Z',
    },
    'win',
    'b9',
    'Победа!',
  );
  assert.deepEqual(r, { ok: true, reason: 'fired' });
  assert.equal(emitted.length, 1);
  assert.equal(C.isCelebrated(st, 'win', 'b9'), true);
});

test('UMD в браузере: ядро перед родителем, BlitzCelebrate прежний', () => {
  const sandbox = { console };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  const root = path.join(__dirname, '..');
  vm.runInContext(fs.readFileSync(path.join(root, 'celebrate-core.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'celebrate.js'), 'utf8'), sandbox);
  assert.deepEqual(Object.keys(sandbox.BlitzCelebrate), Object.keys(C));
  assert.equal(sandbox.BlitzCelebrate.burstsFor, sandbox.BlitzCelebrateCore.burstsFor);
  const st = {};
  const r = sandbox.BlitzCelebrate.fireCelebration(
    { celebrated: st, emit: () => {}, nowIso: '2026-12-13T01:00:00.000Z' },
    'win',
    'b1',
    'Победа!',
  );
  // Объект из vm-контекста: deepStrictEqual споткнётся о чужой прототип.
  assert.equal(r.ok, true);
  assert.equal(r.reason, 'fired');
});

test('strict-num целей по main: строка не число, мусорный current без празднования (П25CV-QQ11), процентный домен 0..100', () => {
  // Известные значения strictGoalNum: только конечный Number.
  assert.equal(Core.strictGoalNum(42), 42);
  assert.equal(Core.strictGoalNum(61.95), 61.95);
  assert.equal(Core.strictGoalNum(0), 0);
  assert.equal(Core.strictGoalNum(-5), -5);
  for (const bad of [
    '42',
    '1e3',
    ' 42 ',
    true,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    null,
    undefined,
    {},
    [],
  ])
    assert.equal(Core.strictGoalNum(bad), null, String(bad));
  const ev = (g, career) => C.goalCompletionEvents([g], career).map((e) => e.id);
  const rich = { winrate: 99, avgDamage: 1841, totalBattles: 39071 };
  // Позитив: легальный Number current/карьера в домене метрики.
  assert.deepEqual(ev({ id: 1, metric: 'winrate', target: 60, current: 65 }, { winrate: 10 }), [1]);
  assert.deepEqual(
    ev({ id: 2, metric: 'winrate', target: 60, current: 150 }, { winrate: 10 }),
    [], // CI04/GW-P10: 150% невозможно
  );
  assert.deepEqual(ev({ id: 3, metric: 'Winrate', target: 200, current: 250 }, rich), []); // EF19: регистр не обходит домен
  assert.deepEqual(ev({ id: 4, metric: 'winrate', target: 60 }, { winrate: 150 }), []); // CI04: карьера 150%
  assert.deepEqual(ev({ id: 5, metric: 'winrate', target: 61.9 }, { winrate: 61.95 }), [5]);
  assert.deepEqual(ev({ id: 6, target: 1841 }, rich), [6]);
  // П25CV-QQ11: присутствующий мусорный current — одна правда с прогрессом, празднования нет.
  for (const bad of ['65', '1e3', 'junk', '', true, Number.NaN, Number.POSITIVE_INFINITY, {}, []])
    assert.deepEqual(
      ev({ id: 7, metric: 'winrate', target: 60, current: bad }, rich),
      [],
      String(bad),
    );
  // Но без карьеры мусорный current сам по себе цель не закрывает.
  assert.deepEqual(ev({ id: 70, metric: 'winrate', target: 60, current: 'junk' }, null), []);
  assert.deepEqual(ev({ id: 8, metric: 'winrate', target: 60, current: -5 }, rich), []);
  assert.deepEqual(ev({ id: 9, metric: 'winrate', target: 60, current: 50 }, rich), []);
  // Строковые target/карьера — тоже не числа.
  assert.deepEqual(ev({ id: 10, metric: 'winrate', target: '60', current: 99 }, rich), []);
  assert.deepEqual(ev({ id: 11, target: '1e3' }, rich), []);
  assert.deepEqual(ev({ id: 12, metric: 'winrate', target: 60 }, { winrate: '61.95' }), []);
  assert.deepEqual(ev({ id: 13, metric: 'battles', target: 39071 }, { totalBattles: '39071' }), []);
  // Синк-строки Мастера/серии сохранены (FM25/JN21, syncNum).
  assert.deepEqual(
    C.newMasterEvents({ 101: { m: '3' } }, [{ tankId: '101', mastery: '4', name: 'IS-7' }]),
    [{ tankId: 101, name: 'IS-7' }],
  );
  assert.equal(C.currentWinStreak([{ battles: '1', wins: '1', at: 1 }]), 1);
});
