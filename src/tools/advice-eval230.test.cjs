'use strict';
// 2.3.0 п.63: расширение eval-набора советов с 5 до 60+ золотых
// сценариев (аудит: нужно 50–100). Сценарии детерминированно строятся
// сеткой архетипов сессия/бой/тильт/пустые факты; каждый обязан пройти
// собственную валидацию цифр, без звёздочек/NaN, в лимите длины.
// Запуск: node --test tools/advice-eval230.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const AQ = require('../advice-quality.js');

const SCENARIOS = [];
// Архетип A: сессия разной длины/винрейта/урона (4×3×2 = 24).
for (const battles of [3, 10, 20, 40]) {
  for (const wr of [30, 55, 75]) {
    for (const avgDamage of [900, 2400]) {
      const wins = Math.round((battles * wr) / 100);
      SCENARIOS.push({
        // BX17: ожидание содержания по архетипу, не только форма.
        expectMatch:
          avgDamage >= 2400
            ? /2[\s\u00a0]500|Сильн/
            : wr <= 30
              ? /проседает|Не выезжай/
              : /Сессия|Сильн/,
        name: 'сессия ' + battles + ' боёв wr' + wr + ' урон' + avgDamage,
        input: {
          event: { kind: 'battle' },
          lastBattle: { damage: avgDamage, win: wr >= 50 },
          session: { battles, wins, winrate: +((100 * wins) / battles).toFixed(2), avgDamage },
          career: { winrate: 61.95, avgDamage: 1841 },
          results: [{ win: wr >= 50 }, { win: true }, { win: false }],
        },
      });
    }
  }
}
// Архетип B: тильт разной глубины (3) и винстрик (3).
for (const streak of [3, 4, 6]) {
  SCENARIOS.push({
    name: 'тильт ' + streak + ' поражений',
    input: {
      event: { kind: 'tilt' },
      lastBattle: { damage: 600, win: false },
      session: { battles: 15, wins: 5, winrate: 33.33, avgDamage: 1100 },
      career: { winrate: 61.95, avgDamage: 1841 },
      results: Array.from({ length: streak }, () => ({ win: false })),
    },
    expectMatch: /пауз|перерыв/i,
  });
  SCENARIOS.push({
    expectMatch: /Сильная сессия/,
    name: 'винстрик ' + streak,
    input: {
      event: { kind: 'battle' },
      lastBattle: { damage: 2800, win: true },
      session: { battles: 15, wins: 11, winrate: 73.33, avgDamage: 2300 },
      career: { winrate: 61.95, avgDamage: 1841 },
      results: Array.from({ length: streak }, () => ({ win: true })),
    },
  });
}
// Архетип C: крайние/пустые/битые факты (12) — цифр не выдумывать.
const EDGE = [
  { session: { battles: 0, wins: 0 }, career: { winrate: 61.95, avgDamage: 1841 } },
  {
    session: { battles: 1, wins: 1, winrate: 100, avgDamage: 0 },
    career: { winrate: 50, avgDamage: 1000 },
  },
  {
    session: { battles: 1, wins: 0, winrate: 0, avgDamage: 5000 },
    career: { winrate: 50, avgDamage: 1000 },
  },
  { session: {}, career: {} },
  {
    session: { battles: 'x', wins: null, winrate: 200, avgDamage: -1 },
    career: { winrate: 999, avgDamage: 'нет' },
  },
  {
    session: { battles: 100, wins: 100, winrate: 100, avgDamage: 4000 },
    career: { winrate: 40, avgDamage: 800 },
  },
  {
    session: { battles: 100, wins: 0, winrate: 0, avgDamage: 100 },
    career: { winrate: 70, avgDamage: 2500 },
  },
  {
    session: { battles: 7, wins: 7, winrate: 100, avgDamage: 1841 },
    career: { winrate: 61.95, avgDamage: 1841 },
  },
  {
    session: { battles: 7, wins: 0, winrate: 0, avgDamage: 1841 },
    career: { winrate: 61.95, avgDamage: 1841 },
  },
  {
    session: { battles: 50, wins: 31, winrate: 62, avgDamage: 1841 },
    career: { winrate: 61.95, avgDamage: 1841 },
  },
  {
    session: { battles: 2, wins: 1, winrate: 50, avgDamage: 300 },
    career: { winrate: 61.95, avgDamage: 1841 },
  },
  {
    session: { battles: 30, wins: 15, winrate: 50, avgDamage: 1841 },
    career: { winrate: 61.95, avgDamage: 1841 },
  },
];
EDGE.forEach((e, i) => {
  SCENARIOS.push({
    expectMatch: /Сесси|Цель|бой|Победа|Поражение/,
    name: 'крайний случай ' + (i + 1),
    input: Object.assign(
      { event: { kind: 'battle' }, lastBattle: { damage: null, win: null }, results: [] },
      e,
    ),
  });
});
// Архетип D: последний бой слабый/сильный при разной карьере (18).
for (const lastDamage of [0, 700, 3500]) {
  for (const careerWr of [45, 61.95, 68]) {
    for (const win of [true, false]) {
      SCENARIOS.push({
        expectMatch: win ? /Победа|Сильная|Сессия/ : /Поражение|проседает|Не выезжай|Сессия/,
        name: 'бой урон' + lastDamage + ' карьера' + careerWr + (win ? ' победа' : ' поражение'),
        input: {
          event: { kind: 'battle' },
          lastBattle: { damage: lastDamage, win },
          session: { battles: 8, wins: 4, winrate: 50, avgDamage: 1600 },
          career: { winrate: careerWr, avgDamage: 1841 },
          results: [{ win }],
        },
      });
    }
  }
}

test('п.63 eval-набор: не меньше 50 золотых сценариев', () => {
  assert.ok(SCENARIOS.length >= 50, 'сценариев: ' + SCENARIOS.length);
});

for (const g of SCENARIOS) {
  test('eval230: ' + g.name, () => {
    const facts = AQ.adviceFacts(g.input);
    const text = AQ.localAdvice(facts);
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0 && text.length <= AQ.ADVICE_MAX_CHARS, text);
    assert.ok(!text.includes('*'), 'без звёздочек: ' + text);
    assert.ok(!/undefined|NaN/.test(text), text);
    if (g.expectMatch) assert.match(text, g.expectMatch);
    // Совет с цифрами обязан пройти валидатор; без цифр — честно без цифр.
    if (/\d/.test(text)) {
      const v = AQ.validateAdvice(text, facts);
      assert.equal(v.ok, true, text + ' -> ' + (v.reason || ''));
    }
  });
}
