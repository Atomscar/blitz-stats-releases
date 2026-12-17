// ПЧ 2.2.8: чистка дублей — миграция и отсутствие дублей в UI.
// Фаза 1: свежий store с дефолтами. Фаза 2: существующий профиль со
// значениями удалённых дублей — сворачиваются, вид не ломается.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../dedupe228.js');

// Фронт B 2в: widgetPanelHtml вынесена в renderer/widget-panel230.js.
const html =
  fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8') +
  fs.readFileSync(path.join(__dirname, '..', 'renderer', 'widget-panel230.js'), 'utf8');

test('ПЧ свежий store: дефолты без дублей, миграция только guard', () => {
  const fresh = {
    widgetHoverDim: false,
    widgetHoverDimLevel: 0.6,
    widgetBg: 'dark',
    widgetOpacity: 0.92,
    widgetScale: 1,
  };
  const r = D.migrateDedupe(fresh);
  assert.equal(r.migrated, true);
  assert.equal(r.settings.widgetHoverDim, false);
  assert.equal(r.settings.widgetBg, 'dark');
  assert.equal(r.settings.widgetOpacity, 0.92);
  assert.equal(r.settings.widgetScale, 1);
  assert.equal(r.settings[D.GUARD], true);
});

test('ПЧ существующий профиль: приглушение включено — плашка полная, настройки целы', () => {
  const prof = {
    widgetHoverDim: true,
    widgetHoverDimLevel: 0.45,
    widgetBg: 'tank',
    widgetOpacity: 0.7,
    widgetScale: 1.25,
    widgetStatsOpacity: 0.8,
    popupTemplate: 'record',
    popupDurationSec: 8,
    popupPreset: 'record',
    accent: 'blue',
  };
  const r = D.migrateDedupe(prof);
  assert.equal(r.settings.widgetHoverDim, false);
  assert.equal(D.plateOpacity(), 1);
  // Остальные настройки не сброшены и не пересчитаны.
  assert.equal(r.settings.widgetBg, 'tank');
  assert.equal(r.settings.widgetOpacity, 0.7);
  assert.equal(r.settings.widgetScale, 1.25);
  assert.equal(r.settings.widgetStatsOpacity, 0.8);
  assert.equal(r.settings.popupTemplate, 'record');
  assert.equal(r.settings.popupDurationSec, 8);
  assert.equal(r.settings.accent, 'blue');
});

test('ПЧ существующий профиль: фон «Прозрачный» сворачивается в непрозрачность 0%', () => {
  const r = D.migrateDedupe({ widgetBg: 'transparent', widgetOpacity: 0.92 });
  assert.equal(r.settings.widgetBg, 'dark');
  assert.equal(r.settings.widgetOpacity, 0);
});

test('ПЧ миграция одноразовая: второй вызов ничего не меняет', () => {
  const once = D.migrateDedupe({ widgetBg: 'transparent', widgetOpacity: 0.92 }).settings;
  // Пользователь после миграции сам вернул фон ползунком.
  const user = { ...once, widgetOpacity: 0.85 };
  const twice = D.migrateDedupe(user);
  assert.equal(twice.migrated, false);
  assert.equal(twice.settings.widgetOpacity, 0.85);
});

test('ПЧ UI: приглушения и яркости в настройках виджета нет', () => {
  assert.ok(!html.includes('id="wSetHoverDim"'), 'галочка приглушения убрана');
  assert.ok(!html.includes('id="wSetHoverDimLevel"'), 'ползунок яркости убран');
  assert.ok(!html.includes('Приглушать плашку'), 'подписи приглушения нет');
});

test('ПЧ UI: размер/прозрачность виджета — только в настройках виджета', () => {
  for (const id of ['inWidgetScale', 'inWidgetOpacity', 'inWidgetStatsOpacity']) {
    assert.ok(!html.includes(`id="${id}"`), id + ' в настройках приложения убран');
  }
  for (const id of ['wSetScale', 'wSetOpacity', 'wSetStatsOpacity']) {
    assert.ok(html.includes(`id="${id}"`), id + ' в настройках виджета остался');
  }
  assert.ok(!html.includes('id="wSizeCycle"'), 'кнопка размера в шапке виджета убрана');
});

test('ПЧ UI: быстрых галочек цифр нет — только конструктор строк', () => {
  assert.ok(!html.includes('data-wstat='), 'быстрые галочки убраны');
  assert.ok(html.includes('data-rowon='), 'конструктор строк остался');
});

test('ПЧ UI: одна кнопка сброса сессии, без «Новой сессии» без подтверждения', () => {
  assert.ok(!html.includes('id="btnNewSession"'));
  assert.ok(html.includes('id="btnResetSession"'));
  assert.ok(
    !html.includes('id="wResetSes"'),
    'дубль сброса в плашке убран, остался в меню виджета',
  );
  assert.ok(html.includes('id="wMenuReset"'));
});

test('ПЧ UI: шапка без дублей домой/проблемы, настройки без дублей кнопок', () => {
  assert.ok(!html.includes('id="btnHome"'), 'Главная дублировала логотип и вкладку');
  assert.ok(!html.includes('id="btnReportHeaderExe"'), 'Проблема дублировала Диагностику');
  assert.ok(html.includes('id="btnDiagDot"'));
  for (const id of ['btnReportExe', 'btnReportSettingsExe', 'btnReportBug', 'btnBetaExe']) {
    assert.ok(!html.includes(`id="${id}`), id + ' убран');
  }
  assert.ok(html.includes('id="btnWhatsNewMain"'), 'Что нового в шапке осталось');
  // Фаза31: CC08-230 — «Что нового» в настройках возвращено намеренно
  // (история версий из настроек, как web), ровно одна такая кнопка.
  assert.equal(
    (html.match(/id="btnWhatsNew"/g) || []).length,
    1,
    'Что нового в настройках ровно одна',
  );
  assert.ok(html.includes('id="inBetaChannel"'), 'бета-канал одной галочкой остался');
  const diagLicense = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'diag-license230.js'),
    'utf8',
  );
  const reportForms = (html + diagLicense).split('id="inDiagReport"').length - 1;
  assert.equal(reportForms, 1, 'форма отчёта в диагностике ровно одна (diag-license230.js)');
});

test('ПЧ UI: пресета попапа нет — шаблон и время показа остались', () => {
  assert.ok(!html.includes('id="inPopupPreset"'));
  assert.ok(html.includes('id="inPopupTemplate"'));
  assert.ok(html.includes('id="inPopupDuration"'));
});

test('ПЧ UI: фона «Прозрачный» нет — непрозрачность 0% делает то же', () => {
  assert.ok(!html.includes("['transparent', 'Прозрачный']"));
  assert.ok(html.includes("['tank', 'С картинкой танка']"));
});

test('ПРЕЗ-230 AZ18: воскрешение hoverDim — полный fold, мёртвый ключ — без сброса opacity', () => {
  const r = D.migrateDedupe({
    dedupeMigrated228: true,
    widgetHoverDim: true,
    widgetBg: 'transparent',
    widgetOpacity: 0.8,
  });
  assert.equal(r.settings.widgetHoverDim, false);
  assert.equal(r.settings.widgetBg, 'dark');
  assert.equal(r.settings.widgetOpacity, 0);
  const dead = D.migrateDedupe({
    dedupeMigrated228: true,
    popupPreset: 'x',
    widgetBg: 'transparent',
    widgetOpacity: 0.8,
  });
  assert.equal(dead.settings.widgetOpacity, 0.8);
});
