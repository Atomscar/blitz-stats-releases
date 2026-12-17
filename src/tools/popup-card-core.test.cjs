// Blitz Stats — тесты popup-card-core.js (распил порция 20): карточка
// сессии вынесена из popup-card.js дословно, API родителя прежний.
// Запуск: node --test tools/popup-card-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../popup-card-core.js');
const PC = requireHere('../popup-card.js');

test('реэкспорт из popup-card.js — те же ссылки (===)', () => {
  assert.equal(PC.bestSessionTank, Core.bestSessionTank);
  assert.equal(PC.sessionCardData, Core.sessionCardData);
  assert.equal(PC.renderSessionCardSvg, Core.renderSessionCardSvg);
  assert.equal(PC.CARD_W, Core.CARD_W);
  assert.equal(PC.CARD_H, Core.CARD_H);
  assert.equal(Core.CARD_W, 1200);
  assert.equal(Core.CARD_H, 630);
});

test('cleanName: управляющие/bidi символы вырезаны, пробелы схлопнуты', () => {
  assert.equal(Core.cleanName('  IS\u202e-7\t\nТанк  '), 'IS-7 Танк');
  assert.equal(Core.cleanName(null), '');
  assert.equal(Core.cleanName(42), '');
});

test('bestSessionTank: дубли агрегируются, ручной fallback честен', () => {
  const best = Core.bestSessionTank(
    [
      { name: 'IS-7', battles: 4, wins: 3, avgDamage: 2500 },
      { name: 'IS-7', battles: 2, wins: 1, damage: 6000 },
      { name: 'E 75', battles: 5, wins: 2, avgDamage: 1800 },
    ],
    null,
    20,
  );
  assert.equal(best.name, 'IS-7');
  assert.equal(best.battles, 6);
  assert.equal(best.avgDamage, 2667);
  assert.equal(Core.bestSessionTank(null, [], 10), null);
});

test('sessionCardData + SVG: реальные цифры, пустая сессия честна', () => {
  const card = Core.sessionCardData({
    nickname: 'Тест<ник>',
    generatedAt: '2026-12-13T05:00:00.000Z',
    session: { battles: 12, wins: 8, avgDamage: 2100, damage: 25200 },
    sessionTankRows: [{ name: 'IS-7', battles: 6, wins: 4, avgDamage: 2667 }],
  });
  assert.equal(card.empty, false);
  assert.equal(card.winrate, 66.67);
  const svg = Core.renderSessionCardSvg(card);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('width="1200"'));
  assert.ok(svg.includes('Тест&lt;ник&gt;'));
  assert.ok(!svg.includes('Тест<ник>'));
  assert.deepEqual(Core.sessionCardData({ session: { battles: 0 } }), {
    empty: true,
    battles: 0,
  });
  assert.ok(Core.renderSessionCardSvg({ empty: true }).includes('В сессии пока нет боёв'));
});
