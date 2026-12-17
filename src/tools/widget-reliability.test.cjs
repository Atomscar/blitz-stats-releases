'use strict';
// ПН (2.2.8): кнопки виджета всегда реагируют, строки конструктора видны.
// Запуск: node --test tools/widget-reliability.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const R = require('../widget-reliability.js');

test('ПН строки: каждая из 14 видна в универсальных видах', () => {
  assert.equal(R.ROW_IDS.length, 14);
  for (const id of R.ROW_IDS) {
    for (const v of ['main', 'session', 'career', 'tanks']) {
      assert.equal(R.rowVisibleInView(id, v), true, id + ' в ' + v);
    }
  }
});

test('ПН строки: фиксированные виды честно не показывают конструктор', () => {
  for (const id of R.ROW_IDS) {
    assert.equal(R.rowVisibleInView(id, 'pre'), false, id + ' pre');
    assert.equal(R.rowVisibleInView(id, 'post'), false, id + ' post');
  }
  assert.equal(R.rowVisibleInView('winrate', 'mini'), true);
  assert.equal(R.rowVisibleInView('damage', 'mini'), true);
  assert.equal(R.rowVisibleInView('accuracy', 'mini'), false);
  assert.equal(R.rowVisibleInView('нет-такой', 'main'), false);
  assert.match(R.constructorHint(), /Вид «Минимум» показывает винрейт и урон из конструктора/); // ПDH1649D16-ZFJ01 содержание, не только слово
  assert.doesNotMatch(
    R.constructorHint(),
    /«Минимум», «До боя» и «После боя» набор цифр фиксированный/,
  );
  assert.match(R.constructorHint(), /В видах «До боя» и «После боя» набор цифр фиксированный/);
});

test('ПН превью: включение строки переключает вид туда, где она видна', () => {
  assert.equal(R.previewViewForRow('accuracy', 'main'), 'main');
  assert.equal(R.previewViewForRow('accuracy', 'tanks'), 'tanks');
  assert.equal(R.previewViewForRow('accuracy', 'mini'), 'main');
  assert.equal(R.previewViewForRow('accuracy', 'post'), 'main');
  assert.equal(R.previewViewForRow('battleDamage', 'pre'), 'session');
  assert.equal(R.previewViewForRow('battleBlocked', 'mini'), 'session');
  assert.equal(R.previewViewForRow('winrate', 'mini'), 'mini');
});

test('ПН клик: перерендер между down/up — сторож восстанавливает действие', () => {
  const rect = { left: 316, right: 340, top: 113, bottom: 137 };
  const intent = R.createIntent('wGear', 328, 125, 1000);
  assert.equal(
    R.decideMouseUp(intent, { x: 328, y: 125, at: 1150, button: 0, rect }),
    'fire-recovered',
  );
});

test('ПН клик: обычный click уже сработал — дубля нет', () => {
  const intent = R.createIntent('wGear', 328, 125, 1000);
  intent.clickFired = true;
  const rect = { left: 316, right: 340, top: 113, bottom: 137 };
  assert.equal(R.decideMouseUp(intent, { x: 328, y: 125, at: 1100, button: 0, rect }), 'already');
});

test('ПН клик: увёл курсор, долгая пауза, чужая кнопка — отмена', () => {
  const rect = { left: 316, right: 340, top: 113, bottom: 137 };
  const intent = R.createIntent('wGear', 328, 125, 1000);
  assert.equal(R.decideMouseUp(intent, { x: 100, y: 125, at: 1100, button: 0, rect }), 'cancel');
  assert.equal(
    R.decideMouseUp(intent, { x: 328, y: 125, at: 1000 + R.INTENT_MAX_MS + 1, button: 0, rect }),
    'cancel',
  );
  assert.equal(R.decideMouseUp(intent, { x: 328, y: 125, at: 1100, button: 2, rect }), 'cancel');
  assert.equal(R.createIntent('wNope', 1, 1, 1), null);
  assert.equal(R.createIntent('wGear', NaN, 1, 1), null);
});

test('ПН hover: blur при курсоре внутри не прячет кнопки', () => {
  assert.equal(R.hoverAfter('blur', true), true);
  assert.equal(R.hoverAfter('blur', false), false);
  assert.equal(R.hoverAfter('mouseleave', true), false);
  assert.equal(R.hoverAfter('mouseout-null', true), false);
  assert.equal(R.hoverAfter('hidden', true), false);
  assert.equal(R.hoverAfter('mousemove', false), true);
  assert.equal(R.hoverAfter('mousedown', false), true);
});

test('ПН диагностика: спасённые и потерянные клики считаются честно', () => {
  const s = R.emptyClickStats();
  assert.equal(R.clickDiagText(s), '');
  R.noteClickEvent(s, { kind: 'recovered', buttonId: 'wGear', reason: 'rerender', at: 5 });
  R.noteClickEvent(s, { kind: 'lost', buttonId: 'wUpd', reason: 'no-click', at: 6 });
  R.noteClickEvent(s, { kind: 'мусор', buttonId: 'wGear' });
  assert.equal(s.recovered, 1);
  assert.equal(s.lost, 1);
  assert.equal(s.lastButton, 'wUpd');
  assert.match(R.clickDiagText(s), /спасено самовосстановлением: 1/);
  assert.match(R.clickDiagText(s), /без реакции: 1/);
});

test('ПН-3 свежий store: бой не меняет вид, автопереключение выключено', () => {
  assert.equal(R.autoSwitchAllowed({}), false);
  assert.equal(R.autoSwitchAllowed({ widgetAutoPhase: false }), false);
  assert.equal(R.effectiveWidgetView('tanks', 'post', {}), 'tanks');
  assert.equal(R.effectiveWidgetView('tanks', 'post', { widgetAutoPhase: false }), 'tanks');
});

test('ПН-3 опция включена явно: автовид поверх ручного, ручной сохранён', () => {
  const on = { widgetAutoPhase: true };
  assert.equal(R.effectiveWidgetView('tanks', 'post', on), 'post');
  assert.equal(R.effectiveWidgetView('tanks', null, on), 'tanks'); // возврат после 45 с
  assert.equal(R.AUTO_VIEW_MS, 45000);
});

test('ПН-3 миграция существующего профиля: один раз выкл, вид не трогаем', () => {
  const before = { widgetAutoPhase: true, widgetScale: 1.25 };
  const m = R.migrateAutoPhase(before);
  assert.equal(m.migrated, true);
  assert.equal(m.wasOn, true);
  assert.equal(m.settings.widgetAutoPhase, false);
  assert.equal(m.settings.widgetScale, 1.25);
  const again = R.migrateAutoPhase(m.settings);
  assert.equal(again.migrated, false);
  // после миграции пользователь включил сам — повторно не выключаем
  const userOn = Object.assign({}, m.settings, { widgetAutoPhase: true });
  assert.equal(R.migrateAutoPhase(userOn).settings.widgetAutoPhase, true);
});

test('ПВИД2-229 клик: mouseup раньше mousedown и rect=Infinity — отмена', () => {
  const rect = { left: 0, top: 0, right: 50, bottom: 50 };
  const intent = R.createIntent('wGear', 10, 10, 5000);
  assert.equal(R.decideMouseUp(intent, { x: 10, y: 10, at: 1000, button: 0, rect }), 'cancel');
  const intent2 = R.createIntent('wGear', 10, 10, 1000);
  assert.equal(
    R.decideMouseUp(intent2, {
      x: 9999,
      y: 9999,
      at: 1100,
      button: 0,
      rect: { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity },
    }),
    'cancel',
  );
  assert.equal(R.pointInRect(10, 10, { left: 0, top: 0, right: 0, bottom: 50 }), false);
});

test('ПВИД2-229 диагностика: счётчики числа, без отрицательных', () => {
  const s = R.noteClickEvent(
    { recovered: '5', lost: -3, lastButton: '', lastReason: '', lastAt: 0 },
    { kind: 'recovered', buttonId: 'wGear', reason: 'x', at: -100 },
  );
  assert.equal(s.recovered, 6);
  assert.equal(s.lost, 0);
  assert.ok(s.lastAt >= 0);
  assert.ok(!R.clickDiagText({ recovered: 0, lost: -3 }).includes('-3'));
  assert.equal(R.clickDiagText({ recovered: '2', lost: 0 }).includes('2'), true);
});

test('ПВИД2-229 вид: мусорный авто/ручной не проходит насквозь', () => {
  assert.equal(R.effectiveWidgetView('session', 'xxx', { widgetAutoPhase: true }), 'session');
  assert.equal(R.effectiveWidgetView('xxx', null, {}), 'main');
  assert.equal(R.effectiveWidgetView('xxx', 'post', { widgetAutoPhase: true }), 'post');
});

test('ПВИД2-229 миграция: guard-строка true не выключает повторно', () => {
  const r = R.migrateAutoPhase({ widgetAutoPhase: true, widgetAutoPhaseMigrated228: 'true' });
  assert.equal(r.migrated, false);
  assert.equal(r.settings.widgetAutoPhase, true);
});

test('ПВИД2-229 hover: mouseout скрывает кнопки при stale pointerInside', () => {
  assert.equal(R.hoverAfter('mouseout', true), false);
  assert.equal(R.hoverAfter('blur', true), true);
});
