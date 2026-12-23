// phase24-frontZ.test.cjs — owner escape 14 Dec 2026 15:53 CET:
// при полном наборе метрик нельзя было войти в настройки виджета,
// в минимальном виде можно. Детектор класса + seeded negative.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Ux = require(path.join(ROOT, 'widget-ux230.js'));
const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const i18n = fs.readFileSync(path.join(ROOT, 'section-a-i18n230.js'), 'utf8'); // Ф31: словарь вынесен

test('П24Z матрица: все виды, размеры, минимум и полный набор метрик', () => {
  for (const view of Ux.WIDGET_VIEWS) {
    for (const size of Ux.WIDGET_SIZES) {
      for (const metrics of [0, 1, 3, 7, 14]) {
        const a = Ux.widgetControlsAccess({ view, size, metrics });
        assert.equal(a.gearReachable, true, `${view}/${size}/${metrics}`);
        assert.equal(a.zonePx, 52);
        assert.equal(a.contentMaxH, 256 - 52);
        assert.deepEqual(a.paths, ['gear', 'context-menu', 'tray']);
      }
    }
  }
  assert.equal(Ux.widgetControlsAccess({ docked: true, metrics: 14 }).zonePx, 0);
  assert.equal(Ux.widgetControlsAccess({ metrics: 99 }).metrics, 14);
  assert.equal(Ux.widgetControlsAccess({ view: 'мусор', size: 'мусор' }).gearReachable, true);
});

test('П24Z аудит реального дерева чист', () => {
  assert.deepEqual(Ux.auditWidgetControlsAccess(html, main), []);
});

test('П24Z seeded negative: старое состояние детектор отклоняет', () => {
  const oldHtml =
    '#app{height:100vh;overflow:hidden} .w-controls{position:fixed;bottom:8px}' +
    '<button id="wGear"></button>' +
    "document.addEventListener('pointermove', (e) => { wSyncClickThroughZone(e); });";
  const problems = Ux.auditWidgetControlsAccess(oldHtml, 'buildTrayMenu() {}');
  assert.ok(problems.includes('no-controls-reserve'));
  assert.ok(problems.includes('strip-not-capped'));
  assert.ok(problems.includes('no-context-menu-settings'));
  assert.ok(problems.includes('pointermove-no-hover'));
  assert.ok(problems.includes('no-tray-settings'));
});

test('П24Z трей и контекстное меню ведут в настройки, ключи на трёх языках', () => {
  assert.ok(Ux.trayMenuModel(true).includes('widgetSettings'));
  assert.ok(Ux.trayMenuModel(false).includes('widgetSettings'));
  assert.equal((i18n.match(/'tray\.widgetSettings':/g) || []).length, 3);
  // Канон 2.3.2+: связка через renderer/widget-menu232.js (inline только вниз):
  // кнопка в html -> WMenu232.settings -> openWidgetSettings в модуле.
  assert.ok(/wMenuSettings[\s\S]{0,300}WMenu232\.settings/.test(html));
  const wmenu = fs.readFileSync(path.join(ROOT, 'renderer/widget-menu232.js'), 'utf8');
  assert.ok(/settings: wMenuSettings232/.test(wmenu));
  assert.ok(/wMenuSettings232[\s\S]{0,400}openWidgetSettings/.test(wmenu));
  assert.ok(html.includes('<script src="widget-menu232.js"></script>'));
  assert.ok(/tray\.widgetSettings[\s\S]{0,200}createWidgetSettingsWindow/.test(main));
});

test('П24Z тултип плашки не перекрывает кнопки, hover восстанавливается', () => {
  assert.ok(!html.includes('title="Перетаскивайте за любую область'));
  assert.ok(/pointermove[\s\S]{0,160}setWidgetHover\(true\)/.test(html));
  assert.ok(/mousemove[\s\S]{0,120}setWidgetHover\(true\)/.test(html));
});
