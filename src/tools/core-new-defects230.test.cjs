// core-new-defects230.test.cjs — новые классы дефектов core-логики
// 2.3.0 (поиск 13 Dec 2026, дедуп по queue-229/front-registry-230):
// OCR-консенсус, grounding ИИ, tier XI, pickle-опкоды, сессия,
// индекс боя/судья советов. Известные значения + враждебный вход.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Ocr = require('../ocr-consensus230.js');
const Ai = require('../ai-grounding230.js');
const Tier = require('../tier-xi230.js');
const Pickle = require('../replay-pickle230.js');
const Session = require('../session230.js');
const Stats = require('../stats230.js');

test('OCR: соперник с равной уверенностью не даёт high', () => {
  const r = Ocr.consensusField([
    { value: 100, confidence: 0.9 },
    { value: 100, confidence: 0.9 },
    { value: 999, confidence: 0.9 },
  ]);
  assert.equal(r.value, 100);
  assert.equal(r.confidence, 'low');
});

test('OCR: tolerance не цепляет цепочкой и не зависит от порядка', () => {
  const a = Ocr.consensusField([100, 102, 104], { tolerance: 2 });
  const b = Ocr.consensusField([104, 102, 100], { tolerance: 2 });
  assert.equal(a.agreed, 2);
  assert.deepEqual(a, b);
});

test('OCR: __proto__ — обычное поле, прототип не отравлен', () => {
  const e1 = JSON.parse('{"__proto__":5,"credits":10}');
  const e2 = JSON.parse('{"__proto__":5,"credits":10}');
  const out = Ocr.consensusNumbers([e1, e2]);
  assert.equal(Object.hasOwn(out, '__proto__'), true);
  assert.equal(Object.getOwnPropertyDescriptor(out, '__proto__').value.value, 5);
  assert.equal(out.credits.value, 10);
  assert.equal({}.credits, undefined);
});

test('OCR: бросающие геттеры не роняют консенсус', () => {
  const evil = {};
  Object.defineProperty(evil, 'credits', {
    enumerable: true,
    get() {
      throw new Error('boom');
    },
  });
  assert.doesNotThrow(() => Ocr.consensusNumbers([evil, { credits: 7 }, { credits: 7 }]));
  assert.equal(Ocr.consensusNumbers([evil, { credits: 7 }, { credits: 7 }]).credits.value, 7);
  assert.doesNotThrow(() =>
    Ocr.consensusField([
      {
        get value() {
          throw new Error('boom');
        },
      },
      3,
      3,
    ]),
  );
});

test('OCR: экономика боя — отрицательное/дробное не факт', () => {
  const out = Ocr.consensusNumbers([{ credits: -5 }, { credits: -5 }, { xp: 10.5 }, { xp: 10.5 }]);
  assert.equal(out.credits.value, null);
  assert.equal(out.credits.confidence, 'none');
  assert.equal(out.xp.value, null);
});

test('OCR: pixel-diff принимает Uint8ClampedArray (ImageData.data)', () => {
  const a = new Uint8ClampedArray([100, 100, 100, 255]);
  const b = new Uint8ClampedArray([100, 100, 100, 255]);
  const r = Ocr.pixelDiffRoi(a, b, { width: 1, height: 1 });
  assert.notEqual(r, null);
  assert.equal(r.changed, false);
});

const PROMPT = Ai.factLine({
  careerTotal: 39071,
  careerRegular: 29209,
  sessionBattles: 2,
  sessionWins: 0,
  sessionLosses: 2,
  sessionAvgDamage: 2578,
  sessionWinrate: 0,
  lastWin: false,
  lastDamage: 2913,
});

test('ИИ: винрейт сессии и урон последнего боя проверяются по фактам', () => {
  assert.equal(
    Ai.validateGroundedAiText('Винрейт сессии 99%, средний урон сессии 2578.', PROMPT).ok,
    false,
  );
  assert.equal(
    Ai.validateGroundedAiText('Винрейт сессии 0%, средний урон сессии 2578.', PROMPT).ok,
    true,
  );
  assert.equal(
    Ai.validateGroundedAiText('Последний бой урон 99999, средний урон сессии 2578.', PROMPT).ok,
    false,
  );
  assert.equal(
    Ai.validateGroundedAiText('Последний бой урон 2913, средний урон сессии 2578.', PROMPT).ok,
    true,
  );
});

test('ИИ: утверждение без факта в промпте не проходит молча', () => {
  const r = Ai.validateGroundedAiText(
    'Карьера 287 боёв, средний урон сессии 2578.',
    'ФАКТ: сессия_средний_урон=2578.',
  );
  assert.equal(r.ok, false);
});

test('ИИ: честное отрицание исхода не отклоняется', () => {
  const r = Ai.validateGroundedAiText(
    'Последний бой — не победа, а поражение, средний урон сессии 2578.',
    PROMPT,
  );
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
});

test('ИИ: разделитель тысяч не обходит проверку карьеры', () => {
  assert.equal(
    Ai.validateGroundedAiText('Карьера: 39,071 боёв, средний урон сессии 2578.', PROMPT).ok,
    true,
  );
  assert.equal(
    Ai.validateGroundedAiText('Карьера: 287,000 боёв, средний урон сессии 2578.', PROMPT).ok,
    false,
  );
});

test('ИИ: factLine не печатает невозможное и экспоненту', () => {
  const line = Ai.factLine({
    careerTotal: -5,
    sessionBattles: 2,
    sessionWins: 99,
    sessionWinrate: 150,
  });
  assert.doesNotMatch(line, /-5|99|150/);
  assert.equal(Ai.factLine({ careerTotal: 1e21 }), '');
  const ok = Ai.factLine({ careerTotal: 39071, sessionBattles: 2, sessionWins: 1 });
  assert.equal(Ai.promptFacts(ok).careerTotal, 39071);
});

test('XI: невозможные WN8/знаки — «—», валидные проходят', () => {
  const bad = Tier.tierXiRow(
    { name: 'BZ-79', wn8: -9999, mastery: 99, gunMarks: 42 },
    { trustedAverages: true, official: true },
  );
  assert.equal(bad.wn8, '—');
  assert.equal(bad.mastery, '—');
  assert.equal(bad.gunMarks, '—');
  const good = Tier.tierXiRow(
    { name: 'BZ-79', wn8: 2100, mastery: 4, gunMarks: 3 },
    { trustedAverages: true, official: true },
  );
  assert.equal(good.wn8, 2100);
  assert.equal(good.mastery, 4);
  assert.equal(good.gunMarks, 3);
});

test('XI: несуществующая дата не открывает релиз, не-XI не становится XI', () => {
  assert.equal(Tier.update20Readiness({ today: '2027-02-31' }).released, false);
  assert.equal(Tier.update20Readiness({ today: '9999-99-99' }).released, false);
  assert.equal(Tier.update20Readiness({ today: '2027-01-06' }).released, true);
  const row = Tier.tierXiRow({ name: 'IS-7', tier: 10 }, {});
  assert.notEqual(row.tierLabel, 'XI');
});

function binunicode(s) {
  const b = Buffer.from(s, 'utf8');
  const h = Buffer.alloc(5);
  h[0] = 0x58;
  h.writeInt32LE(b.length, 1);
  return Buffer.concat([h, b]);
}

test('pickle: LONG_BINGET (0x6a) читается, memo >= 256 не теряется', () => {
  const parts = [Buffer.from([0x80, 0x02, 0x28])];
  for (let i = 0; i <= 300; i++) {
    parts.push(binunicode('s' + i));
    if (i < 256) parts.push(Buffer.from([0x71, i]));
    else {
      const r = Buffer.alloc(5);
      r[0] = 0x72;
      r.writeUInt32LE(i, 1);
      parts.push(r);
    }
  }
  const lg = Buffer.alloc(5);
  lg[0] = 0x6a;
  lg.writeUInt32LE(300, 1);
  parts.push(lg, Buffer.from([0x74, 0x2e]));
  const v = Pickle.parsePickleTuple(Buffer.concat(parts));
  assert.equal(v.length, 302);
  assert.equal(v[301], 's300');
});

test('pickle: протокол 0 — UNICODE/PUT/GET, BOM не срезается', () => {
  const v = Pickle.parsePickleTuple(Buffer.from('(Vabc\np0\ng0\nt.', 'latin1'));
  assert.deepEqual(v, ['abc', 'abc']);
  const bom = Buffer.concat([
    Buffer.from([0x58, 6, 0, 0, 0]),
    Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]),
    Buffer.from([0x2e]),
  ]);
  assert.equal(Pickle.parsePickleTuple(bom), '﻿abc');
});

test('сессия: ничья с win:false — ничья, не карантин; win:true — конфликт', () => {
  const s = Session.replaySessionSummary([
    { result: 'draw', win: false, damage: 100, tankId: 1, arenaId: 11 },
  ]);
  assert.equal(s.battles, 1);
  assert.equal(s.draws, 1);
  assert.equal(s.quarantined.length, 0);
  const bad = Session.replaySessionSummary([
    { result: 'draw', win: true, damage: 100, tankId: 1, arenaId: 12 },
  ]);
  assert.equal(bad.quarantined.length, 1);
});

test('сессия: невозможные mastery/spotted — карантин, валидные — нет', () => {
  assert.ok(Session.battleAnomalies({ damage: 100, mastery: 99, tankId: 1 }).length > 0);
  assert.ok(Session.battleAnomalies({ damage: 100, mastery: 2.5, tankId: 1 }).length > 0);
  assert.ok(Session.battleAnomalies({ damage: 100, spotted: -3, tankId: 1 }).length > 0);
  assert.ok(Session.battleAnomalies({ damage: 100, spotted: 99, tankId: 1 }).length > 0);
  assert.equal(
    Session.battleAnomalies({ damage: 100, mastery: 4, spotted: 7, tankId: 1 }).length,
    0,
  );
});

test('сессия: дубль с другим mastery в сводке — конфликт, не тихий дедуп', () => {
  const s = Session.replaySessionSummary([
    { result: 'win', damage: 100, tankId: 1, arenaId: 21, mastery: 1 },
    { result: 'win', damage: 100, tankId: 1, arenaId: 21, mastery: 4 },
  ]);
  // Фаза31: конфликт дубля — в карантине обе записи: какая из них
  // правда, неизвестно, доверять первой нельзя.
  assert.equal(s.quarantined.length, 2);
  assert.equal(s.duplicates, 0);
});

test('цифры: дробные фраги не дают очки индекса боя', () => {
  // Фаза31: TJ06 — присутствующее невозможное значение не отсутствующая
  // часть: индекс недоступен целиком, а не перенормирован молча.
  const r = Stats.battleIndex({ damage: 1000, frags: 2.5, win: true, survived: true }, 1000);
  assert.equal(r.ok, false);
  assert.equal(r.index, null);
});

test('цифры: судья советов понимает знак и экспоненту факта', () => {
  const neg = Stats.judgeAdviceOffline(
    'Дельта -5 процентов, держи дистанцию и играй от укрытий каждый бой.',
    [-5],
  );
  assert.equal(neg.checks.grounded, true, JSON.stringify(neg.ungrounded));
  const exp = Stats.judgeAdviceOffline(
    'Средний урон 1e3, держи дистанцию и играй от укрытий каждый бой.',
    [1000],
  );
  assert.equal(exp.checks.grounded, true, JSON.stringify(exp.ungrounded));
});

test('property: консенсус не зависит от перестановки голосов', () => {
  let seed = 23013;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 200; i++) {
    const votes = Array.from({ length: 5 }, () => ({
      value: Math.floor(rnd() * 20) * 10,
      confidence: Math.round(rnd() * 10) / 10,
    }));
    const a = Ocr.consensusField(votes, { tolerance: 15 });
    const b = Ocr.consensusField([...votes].reverse(), { tolerance: 15 });
    assert.deepEqual(a, b);
    assert.ok(a.value === null || Number.isFinite(a.value));
  }
});

test('property: factLine roundtrip случайных возможных счётчиков', () => {
  let seed = 712367;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 100; i++) {
    const battles = Math.floor(rnd() * 50000);
    const wins = Math.floor(rnd() * (battles + 1));
    const line = Ai.factLine({ careerTotal: battles, careerWins: wins });
    const f = Ai.promptFacts(line);
    assert.equal(f.careerTotal, battles);
    assert.equal(f.careerWins, wins);
  }
});

test('pickle: UNICODE протокола 0 с кириллицей и слешем', () => {
  const v = Pickle.parsePickleTuple(
    Buffer.from('(V\\u043f\\u0440\\u0438\\u0432\\u0435\\u0442\np0\nVa\\u005cb\nt.', 'latin1'),
  );
  assert.deepEqual(v, ['привет', 'a\\b']);
});
