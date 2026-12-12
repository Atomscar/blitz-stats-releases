// Blitz Stats — тесты пакета 4 топ-виджета 2.2.7 (пункты 9–10):
// шаблоны попапа после боя, позиция/длительность, карточка сессии.
// Запуск: node --test tools/popup-card.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const PC = requireHere('../popup-card.js');

test('normalize: свежий store — always/bottom-right/6с; старый battlePopups=false — off', () => {
  assert.deepEqual(PC.normalizePopupSettings({}), { template: 'always', position: 'bottom-right', durationSec: 6 });
  assert.deepEqual(PC.normalizePopupSettings(null), { template: 'always', position: 'bottom-right', durationSec: 6 });
  assert.equal(PC.normalizePopupSettings({ battlePopups: false }).template, 'off');
  assert.equal(PC.normalizePopupSettings({ battlePopups: false, popupTemplate: 'win' }).template, 'off');
  assert.equal(PC.normalizePopupSettings({ popupTemplate: 'мусор' }).template, 'always');
  assert.equal(PC.normalizePopupSettings({ popupPosition: 'середина' }).position, 'bottom-right');
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 1 }).durationSec, 3);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 99 }).durationSec, 15);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 'x' }).durationSec, 6);
});

test('шаблон always/off: показ и полное молчание; тест проходит всегда', () => {
  assert.equal(PC.shouldShowPopup({ popupTemplate: 'always' }, { win: false }), true);
  assert.equal(PC.shouldShowPopup({ popupTemplate: 'off' }, { win: true, record: true, winStreak: 9 }), false);
  assert.equal(PC.shouldShowPopup({ popupTemplate: 'off' }, { test: true }), true);
  assert.equal(PC.shouldShowPopup({}, { win: null, battles: 3 }), true); // дефолт — как раньше
});

test('шаблон win: только победа, агрегат без известного исхода — нет', () => {
  const s = { popupTemplate: 'win' };
  assert.equal(PC.shouldShowPopup(s, { win: true }), true);
  assert.equal(PC.shouldShowPopup(s, { win: false }), false);
  assert.equal(PC.shouldShowPopup(s, { win: null, battles: 3 }), false);
});

test('шаблон record: рекорд наблюдений или сессии, обычный бой — нет', () => {
  const s = { popupTemplate: 'record' };
  assert.equal(PC.shouldShowPopup(s, { win: false, record: true }), true);
  assert.equal(PC.shouldShowPopup(s, { win: false, sessionRecord: true }), true);
  assert.equal(PC.shouldShowPopup(s, { win: true, record: false, sessionRecord: false }), false);
});

test('шаблон streak: серия побед >=3', () => {
  const s = { popupTemplate: 'streak' };
  assert.equal(PC.shouldShowPopup(s, { win: true, winStreak: 2 }), false);
  assert.equal(PC.shouldShowPopup(s, { win: true, winStreak: 3 }), true);
  assert.equal(PC.shouldShowPopup(s, { win: true, winStreak: 7 }), true);
  assert.equal(PC.shouldShowPopup(s, { win: false, winStreak: 0 }), false);
});

test('позиции: четыре угла workArea с отступом, widget-display — правый нижний', () => {
  const wa = { x: 1920, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(PC.popupPosition('bottom-right', wa, 360, 172), { x: 1920 + 1920 - 360 - 16, y: 1040 - 172 - 16 });
  assert.deepEqual(PC.popupPosition('bottom-left', wa, 360, 172), { x: 1936, y: 852 });
  assert.deepEqual(PC.popupPosition('top-right', wa, 360, 172), { x: 3464, y: 16 });
  assert.deepEqual(PC.popupPosition('top-left', wa, 360, 172), { x: 1936, y: 16 });
  assert.deepEqual(PC.popupPosition('widget-display', wa, 360, 172), PC.popupPosition('bottom-right', wa, 360, 172));
});

test('isSessionRecord: выше всех предыдущих; первый бой и равенство — не рекорд', () => {
  assert.equal(PC.isSessionRecord([1200, 2400, 900], 2500), true);
  assert.equal(PC.isSessionRecord([1200, 2400], 2400), false);
  assert.equal(PC.isSessionRecord([1200, 2400], 2000), false);
  assert.equal(PC.isSessionRecord([], 5000), false);
  assert.equal(PC.isSessionRecord([null, 'x'], 5000), false);
  assert.equal(PC.isSessionRecord([1200], 0), false);
});

test('bestSessionTank: по ср. урону из tracking, fallback — ручные записи', () => {
  const rows = [
    { name: 'E 75', battles: 4, wins: 2, winrate: 50, avgDamage: 2100 },
    { name: 'ИС-7', battles: 5, wins: 4, winrate: 80, avgDamage: 3100 },
    { name: 'Пустой', battles: 0, wins: 0, winrate: null, avgDamage: null },
  ];
  const best = PC.bestSessionTank(rows, []);
  assert.equal(best.name, 'ИС-7');
  assert.equal(best.source, 'tracking');
  const manual = PC.bestSessionTank([], [
    { tank: 'ИС-7', damage: 3000, win: true },
    { tank: 'ИС-7', damage: 2000, win: false },
    { tank: 'E 75', damage: 1800, win: true },
    { tank: '', damage: 9000, win: true },
  ]);
  assert.equal(manual.name, 'ИС-7');
  assert.equal(manual.avgDamage, 2500);
  assert.equal(manual.winrate, 50);
  assert.equal(PC.bestSessionTank([], []), null);
  assert.equal(PC.bestSessionTank(null, null), null);
});

test('sessionCardData: цифры сида без изменений, пустая сессия честная', () => {
  const d = PC.sessionCardData({
    session: { battles: 12, wins: 8, winrate: 66.67, avgDamage: 2500, damage: 30000, startedAt: '2026-12-12T01:05:00' },
    nickname: 'KoJlu6pu_B_qpoKyce_',
    sessionTankRows: [{ name: 'ИС-7', battles: 5, wins: 4, winrate: 80, avgDamage: 3100 }],
    generatedAt: '2026-12-12T02:30:00',
  });
  assert.equal(d.empty, false);
  assert.equal(d.battles, 12);
  assert.equal(d.wins, 8);
  assert.equal(d.winrate, 66.67);
  assert.equal(d.avgDamage, 2500);
  assert.equal(d.bestTank.name, 'ИС-7');
  assert.deepEqual(PC.sessionCardData({ session: { battles: 0, wins: 0 } }), { empty: true, battles: 0 });
  assert.equal(PC.sessionCardData({}).empty, true);
  // побед больше боёв (битая база) — кламп, а не винрейт 150%
  const clamped = PC.sessionCardData({ session: { battles: 2, wins: 5, winrate: null, avgDamage: 1000, damage: 2000 } });
  assert.equal(clamped.wins, 2);
  assert.equal(clamped.winrate, 100);
});

test('SVG карточки: цифры сида, дата/время, лучший танк; пустая — без нулей', () => {
  const d = PC.sessionCardData({
    session: { battles: 12, wins: 8, winrate: 66.67, avgDamage: 2500, damage: 30000, startedAt: '2026-12-12T01:05:00' },
    nickname: 'Test<Nick>',
    sessionTankRows: [{ name: 'ИС-7', battles: 5, wins: 4, winrate: 80, avgDamage: 3100 }],
    generatedAt: '2026-12-12T02:30:00',
  });
  const svg = PC.renderSessionCardSvg(d);
  assert.ok(svg.includes('width="1200"') && svg.includes('height="630"'));
  assert.ok(svg.includes('>12<') || svg.includes('12</text>'));
  assert.ok(svg.includes('66,67%'));
  assert.ok(svg.includes('2 500'));
  assert.ok(svg.includes('ИС-7'));
  assert.ok(svg.includes('12.12.2026'));
  assert.ok(svg.includes('Test&lt;Nick&gt;')); // ник экранирован
  assert.ok(!svg.includes('<Nick>'));
  const empty = PC.renderSessionCardSvg({ empty: true });
  assert.ok(empty.includes('нет боёв'));
  assert.ok(!empty.includes('Винрейт'));
  const noTank = PC.renderSessionCardSvg(PC.sessionCardData({
    session: { battles: 3, wins: 1, winrate: 33.33, avgDamage: 1500, damage: 4500, startedAt: '2026-12-12T01:05:00' },
    generatedAt: '2026-12-12T02:30:00',
  }));
  assert.ok(noTank.includes('не определён'));
});
