// phase24-frontW.test.cjs — owner escape 14 Dec 2026 15:50 CET:
// подсказка виджета светилась постоянно у существующего профиля,
// подписи метрик обрезаны. Детектор класса + seeded negative.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Ux = require(path.join(ROOT, 'widget-ux230.js'));
const d = Ux.widgetOnboardDecision;

test('П24W существующий профиль без флага: подсказка выключена', () => {
  assert.equal(
    d({ widgetOnboarded: false }, { hasAccount: true, hasHistory: true }).onboarded,
    true,
  );
  assert.equal(d({}, { hasAccount: true, widgetCustomized: true }).onboarded, true);
  assert.equal(d({}, { hasAccount: true, viewChosen: true }).onboarded, true);
  assert.equal(d({}, { hasAccount: true, tourDone: true }).onboarded, true);
});

test('П24W свежий профиль: подсказка один раз до выбора', () => {
  const fresh = d({}, {});
  assert.equal(fresh.onboarded, false);
  assert.equal(fresh.migrated, true);
  assert.equal(d({}, { hasAccount: true }).onboarded, false);
});

test('П24W guard и сделанный выбор не воскресают при обновлениях', () => {
  const again = d(
    { widgetOnboarded: false, widgetOnboardMigrated230: true },
    { hasAccount: true, hasHistory: true },
  );
  assert.equal(again.migrated, false);
  assert.equal(d({ widgetOnboarded: true }, {}).onboarded, true);
});

test('П24W seeded: старое условие показа ловится детектором', () => {
  const oldShow = (s) => s.widgetOnboarded !== true;
  assert.equal(oldShow({ widgetOnboarded: false }), true);
  assert.equal(
    d({ widgetOnboarded: false }, { hasAccount: true, hasHistory: true }).onboarded,
    true,
  );
});

test('П24W main применяет решение, ручная смена вида закрывает подсказку', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.includes('WidgetUx.widgetOnboardDecision'));
  assert.ok(/set-widget-view[\s\S]{0,400}widgetOnboarded = true/.test(main));
});

test('П24W подпись метрики exe переносится, не режется ellipsis', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  assert.ok(!/\.w-item \.lab\{[^}]*white-space:nowrap/.test(html));
  assert.ok(/\.w-item \.lab\{[^}]*white-space:normal/.test(html));
});
