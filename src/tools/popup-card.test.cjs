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
  assert.deepEqual(PC.normalizePopupSettings({}), {
    template: 'always',
    position: 'bottom-right',
    durationSec: 6,
    model: true,
    advice: true,
    popupModel: true,
    popupAdvice: true, // Ф31
  });
  assert.deepEqual(PC.normalizePopupSettings(null), {
    template: 'always',
    position: 'bottom-right',
    durationSec: 6,
    model: true,
    advice: true,
    popupModel: true,
    popupAdvice: true,
  });
  assert.equal(PC.normalizePopupSettings({ battlePopups: false }).template, 'off');
  assert.equal(
    PC.normalizePopupSettings({ battlePopups: false, popupTemplate: 'win' }).template,
    'off',
  );
  assert.equal(PC.normalizePopupSettings({ popupTemplate: 'мусор' }).template, 'always');
  assert.equal(PC.normalizePopupSettings({ popupPosition: 'середина' }).position, 'bottom-right');
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 1 }).durationSec, 3);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 99 }).durationSec, 15);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 'x' }).durationSec, 6);
});

test('шаблон always/off: показ и полное молчание; тест проходит всегда', () => {
  assert.equal(PC.shouldShowPopup({ popupTemplate: 'always' }, { win: false }), true);
  assert.equal(
    PC.shouldShowPopup({ popupTemplate: 'off' }, { win: true, record: true, winStreak: 9 }),
    false,
  );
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
  assert.deepEqual(PC.popupPosition('bottom-right', wa, 360, 172), {
    x: 1920 + 1920 - 360 - 16,
    y: 1040 - 172 - 16,
  });
  assert.deepEqual(PC.popupPosition('bottom-left', wa, 360, 172), { x: 1936, y: 852 });
  assert.deepEqual(PC.popupPosition('top-right', wa, 360, 172), { x: 3464, y: 16 });
  assert.deepEqual(PC.popupPosition('top-left', wa, 360, 172), { x: 1936, y: 16 });
  assert.deepEqual(
    PC.popupPosition('widget-display', wa, 360, 172),
    PC.popupPosition('bottom-right', wa, 360, 172),
  );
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
  const manual = PC.bestSessionTank(
    [],
    [
      { tank: 'ИС-7', damage: 3000, win: true },
      { tank: 'ИС-7', damage: 2000, win: false },
      { tank: 'E 75', damage: 1800, win: true },
      { tank: '', damage: 9000, win: true },
    ],
  );
  assert.equal(manual.name, 'ИС-7');
  assert.equal(manual.avgDamage, 2500);
  assert.equal(manual.winrate, 50);
  assert.equal(PC.bestSessionTank([], []), null);
  assert.equal(PC.bestSessionTank(null, null), null);
});

test('sessionCardData: цифры сида без изменений, пустая сессия честная', () => {
  const d = PC.sessionCardData({
    session: {
      battles: 12,
      wins: 8,
      winrate: 66.67,
      avgDamage: 2500,
      damage: 30000,
      startedAt: '2026-12-12T01:05:00Z',
    },
    nickname: 'KoJlu6pu_B_qpoKyce_',
    sessionTankRows: [{ name: 'ИС-7', battles: 5, wins: 4, winrate: 80, avgDamage: 3100 }],
    generatedAt: '2026-12-12T02:30:00Z', // Ф31: зона
  });
  assert.equal(d.empty, false);
  assert.equal(d.battles, 12);
  assert.equal(d.wins, 8);
  assert.equal(d.winrate, 66.67);
  assert.equal(d.avgDamage, 2500);
  assert.equal(d.bestTank.name, 'ИС-7');
  assert.deepEqual(PC.sessionCardData({ session: { battles: 0, wins: 0 } }), {
    empty: true,
    battles: 0,
  });
  assert.equal(PC.sessionCardData({}).empty, true);
  // ПГ-ЦИФ230: побед больше боёв (битая база) — неизвестно, не clamp 100%
  const clamped = PC.sessionCardData({
    session: { battles: 2, wins: 5, winrate: null, avgDamage: 1000, damage: 2000 },
  });
  assert.equal(clamped.wins, null);
  assert.equal(clamped.winrate, null);
});

test('SVG карточки: цифры сида, дата/время, лучший танк; пустая — без нулей', () => {
  const d = PC.sessionCardData({
    session: {
      battles: 12,
      wins: 8,
      winrate: 66.67,
      avgDamage: 2500,
      damage: 30000,
      startedAt: '2026-12-12T01:05:00Z',
    },
    nickname: 'Test<Nick>',
    sessionTankRows: [{ name: 'ИС-7', battles: 5, wins: 4, winrate: 80, avgDamage: 3100 }],
    generatedAt: '2026-12-12T02:30:00Z', // Ф31: зона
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
  const noTank = PC.renderSessionCardSvg(
    PC.sessionCardData({
      session: {
        battles: 3,
        wins: 1,
        winrate: 33.33,
        avgDamage: 1500,
        damage: 4500,
        startedAt: '2026-12-12T01:05:00Z',
      },
      generatedAt: '2026-12-12T02:30:00Z', // Ф31: зона
    }),
  );
  assert.ok(noTank.includes('не определён'));
});

test('2.2.8 длительность: 0 = не закрывать сам; старые значения сохраняются; модель/совет по умолчанию вкл', () => {
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 0 }).durationSec, 0);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 5 }).durationSec, 5);
  assert.equal(PC.normalizePopupSettings({ popupDurationSec: 12 }).durationSec, 12);
  assert.equal(PC.normalizePopupSettings({}).model, true);
  assert.equal(PC.normalizePopupSettings({ popupModel: false }).model, false);
  assert.equal(PC.normalizePopupSettings({ popupAdvice: false }).advice, false);
  assert.deepEqual(PC.POPUP_DURATION_CHOICES, [3, 5, 8, 12, 0]);
});

test('2.2.8 identifyBattleTank: один кандидат +1 бой; Мастер за бой vs уже Мастер vs нет данных', () => {
  const prev = { 7169: { battles: 50, mastery: 3 }, 881: { battles: 40, mastery: 2 } };
  const gained = PC.identifyBattleTank(prev, {
    7169: { battles: 51, mastery: 4 },
    881: { battles: 40, mastery: 2 },
  });
  assert.deepEqual(gained, {
    tankId: 7169,
    masteryBefore: 3,
    masteryAfter: 4,
    masteryGained: true,
  });
  const already = PC.identifyBattleTank(
    { 7169: { battles: 50, mastery: 4 } },
    { 7169: { battles: 51, mastery: 4 } },
  );
  assert.equal(already.masteryAfter, 4);
  assert.equal(already.masteryGained, false);
  const zero = PC.identifyBattleTank(
    { 9745: { battles: 60, mastery: 0 } },
    { 9745: { battles: 61, mastery: 0 } },
  );
  assert.equal(zero.masteryAfter, 0); // API дал 0 — знака не рисуем
  assert.equal(PC.identifyBattleTank(null, { 1: { battles: 1 } }), null);
  assert.equal(
    PC.identifyBattleTank(prev, {
      7169: { battles: 51, mastery: 4 },
      881: { battles: 41, mastery: 2 },
    }),
    null,
  );
  assert.equal(PC.identifyBattleTank(prev, { 7169: { battles: 53, mastery: 4 } }), null);
  assert.equal(PC.identifyBattleTank(prev, { 7169: { battles: 50, mastery: 4 } }), null);
  const fresh = PC.identifyBattleTank({}, { 5: { battles: 1, mastery: 1 } });
  assert.equal(fresh.tankId, 5);
  assert.equal(fresh.masteryGained, true);
});

test('2.2.8 medalsGained: только прирост счётчиков, без знаков классности, без прошлого снимка — пусто', () => {
  const prev = [
    { id: 'warrior', count: 10 },
    { id: 'markOfMastery', count: 3 },
  ];
  const cur = [
    { id: 'warrior', name: 'Воин', count: 11, image: 'w.png' },
    { id: 'sniper', name: 'Снайпер', count: 1, imageBig: 's.png' },
    { id: 'markOfMastery', count: 4 },
  ];
  const got = PC.medalsGained(prev, cur);
  assert.equal(got.length, 2);
  assert.equal(got[0].name, 'Воин');
  assert.equal(got[1].image, 's.png');
  assert.deepEqual(PC.medalsGained([], cur), []);
  assert.deepEqual(PC.medalsGained(prev, prev), []);
});

test('2.2.8 battleStreak/dailyGoalProgress/vsAveragePills: честные null без данных', () => {
  const h = [
    { battles: 1, wins: 0 },
    { battles: 1, wins: 1 },
    { battles: 1, wins: 1 },
    { battles: 1, wins: 1 },
  ];
  assert.deepEqual(PC.battleStreak(h), { win: true, n: 3 });
  assert.equal(PC.battleStreak([{ battles: 1, wins: 1 }]), null);
  assert.equal(
    PC.battleStreak([
      { battles: 1, wins: 1 },
      { battles: 3, wins: 2 },
    ]),
    null,
  );
  assert.deepEqual(PC.dailyGoalProgress({ battles: 7 }, { targetBattles: 10 }), {
    kind: 'battles',
    cur: 7,
    target: 10,
    pct: 70,
    done: false,
  });
  assert.equal(PC.dailyGoalProgress({ battles: 7 }, {}), null);
  assert.equal(PC.dailyGoalProgress({ battles: 5, winrate: null }, { targetWinrate: 60 }), null);
  assert.deepEqual(
    PC.vsAveragePills({ damage: 2500, frags: 2, xp: 900 }, { damage: 1800, frags: 1.1, xp: 750 }),
    { damage: 700, frags: 0.9, xp: 150 },
  );
  assert.deepEqual(PC.vsAveragePills({ damage: 2500 }, null), {});
  assert.deepEqual(PC.vsAveragePills({}, { damage: 1800 }), {});
});

test('ПН-4 попап не уезжает за экран на маленьком workArea', () => {
  const wa = { x: 1920, y: 0, width: 800, height: 600 };
  assert.deepEqual(PC.popupPosition('bottom-right', wa, 452, 276, 16), {
    x: 1920 + 800 - 452 - 16,
    y: 600 - 276 - 16,
  });
  const tiny = { x: 0, y: 0, width: 400, height: 300 };
  const pos = PC.popupPosition('bottom-right', tiny, 452, 276, 16);
  assert.ok(pos.x >= 0 && pos.y >= 0, 'кламп внутрь: ' + JSON.stringify(pos));
  assert.deepEqual(PC.popupPosition('top-left', wa, 452, 276, 16), { x: 1936, y: 16 });
});
