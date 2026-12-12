'use strict';
// 2.2.9 п.63: eval-набор золотых сценариев совета. Каждый сценарий —
// факты сессии/карьеры и ожидания: локальный совет обязан пройти
// собственную валидацию цифр, не содержать звёздочек и укладываться
// в лимит; выдуманные цифры/общие фразы валидатор обязан резать.
// Запуск: node --test tools/advice-eval229.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const AQ = require('../advice-quality.js');

const GOLDEN = [
  {
    name: 'сильная сессия выше карьеры',
    input: {
      event: { kind: 'battle' },
      lastBattle: { damage: 2500, win: true },
      session: { battles: 12, wins: 8, winrate: 66.67, avgDamage: 2500 },
      career: { winrate: 61.95, avgDamage: 1841 },
      results: [{ win: true }, { win: false }, { win: true }],
    },
  },
  {
    name: 'тильт: три поражения подряд',
    input: {
      event: { kind: 'tilt' },
      lastBattle: { damage: 700, win: false },
      session: { battles: 12, wins: 4, winrate: 33.33, avgDamage: 1200 },
      career: { winrate: 61.95, avgDamage: 1841 },
      results: [{ win: false }, { win: false }, { win: false }],
    },
  },
  {
    name: 'первый бой, сессии ещё нет',
    input: {
      event: { kind: 'battle' },
      lastBattle: { damage: null, win: null },
      session: { battles: 0, wins: 0 },
      career: { winrate: 61.95, avgDamage: 1841 },
      results: [],
    },
  },
  {
    name: 'пустые факты — без выдуманных цифр',
    expectNoDigits: true,
    input: { event: {}, lastBattle: {}, session: {}, career: {}, results: [] },
  },
  {
    name: 'битые факты не рождают цифр',
    expectNoDigits: true,
    input: {
      event: { kind: 'battle' },
      lastBattle: { damage: -500, win: 'maybe' },
      session: { battles: 'x', wins: null, winrate: 200, avgDamage: -1 },
      career: { winrate: 999, avgDamage: 'нет' },
      results: [null, { win: 'draw' }],
    },
  },
];

for (const g of GOLDEN) {
  test('eval: ' + g.name, () => {
    const facts = AQ.adviceFacts(g.input);
    const text = AQ.localAdvice(facts);
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0 && text.length <= AQ.ADVICE_MAX_CHARS, text);
    assert.ok(!text.includes('*'), 'без звёздочек: ' + text);
    assert.ok(!/undefined|NaN/.test(text), text);
    // Без фактов цифр нет честно: локальный совет без цифр, а валидатор
    // внешнего ИИ такой текст режет (no-numbers) — это и есть ожидание.
    if (g.expectNoDigits) {
      assert.ok(!/\d/.test(text), 'без фактов — без цифр: ' + text);
    } else {
      const v = AQ.validateAdvice(text, facts);
      assert.equal(v.ok, true, text + ' -> ' + (v.reason || ''));
    }
  });
}

test('eval: валидатор режет выдуманные цифры и общие фразы', () => {
  const facts = AQ.adviceFacts(GOLDEN[0].input);
  for (const bad of [
    'Ты нанёс 9999 урона, отличный бой!',
    'Продолжай в том же духе, играй лучше!',
    '**Победа** с 2500 урона!',
    'Выводов нет, играй дальше.',
    '',
  ]) {
    assert.equal(AQ.validateAdvice(bad, facts).ok, false, bad);
  }
});
