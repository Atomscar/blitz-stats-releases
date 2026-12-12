// ПВИД229: остатки widget-extras + widget-advice. Строгие счётчики,
// невозможное = null/пропуск, не кламп; ник не подделывает строки;
// бой без результата не поражение; мусорный размер не проходит.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../widget-extras.js');
const A = require('../widget-advice.js');

test('ПВИД229 snap: NaN/Infinity не уходят координатой окну', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1080 };
  const sz = { width: 300, height: 200 };
  assert.ok(Number.isFinite(X.snapToWorkAreaEdges({ x: NaN, y: 100 }, sz, wa).x));
  const r = X.snapToWorkAreaEdges({ x: 900, y: 500 }, sz, wa, Infinity);
  assert.equal(r.snappedX, false);
  assert.equal(r.x, 900);
});

test('ПВИД229 цель дня: дробь/150%/NaN не закрывают цель', () => {
  assert.ok(!X.dailyGoalView({ battles: 10.6 }, { targetBattles: 20 }).label.includes('.'));
  assert.equal(X.dailyGoalView({ battles: 5 }, { targetBattles: 0.5 }), null);
  const over = X.dailyGoalView({ winrate: 150 }, { targetWinrate: 60 });
  assert.equal(over.done, false);
  assert.equal(over.winrate, null);
  const nan = X.dailyGoalView({ winrate: NaN }, { targetWinrate: 60 });
  assert.ok(nan.label.startsWith('—'));
  assert.ok(!nan.title.includes('NaN'));
  assert.equal(X.dailyGoalView({ winrate: 55 }, { targetWinrate: 150 }), null);
});

test('ПВИД229 клик: NaN и отрицательная длительность не клик', () => {
  assert.equal(X.isClickGesture({ x: NaN, y: 0, t: 0 }, { x: 0, y: 0, t: 10 }), false);
  assert.equal(X.isClickGesture({ x: 0, y: 0, t: 1000 }, { x: 1, y: 1, t: 0 }), false);
  assert.equal(X.isClickGesture({ x: 0, y: 0, t: 0 }, { x: 1, y: 1, t: 100 }), true);
});

test('ПВИД229 копируемый текст: ник и невозможные цифры санитизированы', () => {
  const t = X.buildStatsText({
    nickname: 'a\nСессия: 999 боёв',
    career: { totalBattles: -100, winrate: 150, avgDamage: -5 },
  });
  assert.ok(!t.includes('\nСессия: 999'));
  assert.ok(!t.includes('-100') && !t.includes('150%') && !t.includes('-5'));
  assert.ok(
    !X.buildStatsText({ session: { battles: 10, wins: 15, winrate: 150 } }).includes('15 побед'),
  );
  assert.ok(!X.buildStatsText({ streak: { n: 2.5, kind: 'X' } }).includes('2.5'));
});

test('ПВИД229 спарклайн: отрицательные размеры не уходят в SVG', () => {
  assert.equal(X.sparklineSvg([{ win: true }, { win: false }], -56, -18), null);
});

test('ПВИД229 история: неизвестный исход не поражение, рекорд не на минусе', () => {
  const r = A.sessionResults(
    [],
    [
      { battles: 1, wins: 0, at: '2026-12-12T10:00:00Z' },
      { battles: 1, at: '2026-12-12T10:05:00Z' },
    ],
    null,
  );
  // ПГ-СОВ230: неизвестный исход — маркер win:null, рвёт серию тильта
  assert.equal(r.length, 2);
  assert.equal(r[1].win, null);
  const badWins = A.sessionResults([], [{ battles: 1, wins: 2 }], null);
  assert.equal(badWins.length, 1);
  assert.equal(badWins[0].win, null);
  const ev = A.adviceEvent({
    lastBattle: { battles: 1, win: true, damage: -100 },
    results: [
      { win: true, damage: -300 },
      { win: true, damage: -200 },
      { win: true, damage: -100 },
    ],
  });
  assert.equal(ev.sessionRecord, false);
});

test('ПВИД229 размер: мусор не проходит, wide валиден', () => {
  assert.equal(A.effectiveWidgetSize(A.createAutoCompact(), 'huge-invalid'), 'medium');
  assert.equal(A.effectiveWidgetSize(A.createAutoCompact(), 'wide'), 'wide');
});
