// phase24-frontAA.test.cjs — owner escape 14 Dec 2026 15:54 CET
// (фаза 24, фронт AA), exe: кнопки настроек виджета очень низко,
// плашка огромная пустая, строка сессии перекрыта тултипом.
// Класс: высота окна по контенту без пустоты, кнопки рядом с
// контентом и всегда видимы при hover, тултип ниже строки сессии.
// Seeded negative внутри; proof запускается дважды.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'widget-layout-core230.js'));
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');

const VIEWS = ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];
const SIZES = ['compact', 'medium', 'wide'];
// Натуральные высоты секций по числу метрик: плашка переносит строки
// (58 за ряд), строка сессии 32, совет/тильт по 24 — модель секций,
// а не константа окна.
function sectionsFor(view, size, metrics) {
  const rowH = size === 'compact' ? 52 : size === 'wide' ? 66 : 58;
  const perRow = size === 'compact' ? 5 : 7;
  const stripRows = Math.max(1, Math.ceil(metrics / perRow));
  const sections = [Math.max(58, stripRows * rowH)]; // .w-strip min-height:58
  if (view === 'main' || view === 'career' || view === 'pre' || view === 'post') {
    sections.push(32); // строка сессии
  }
  if (view === 'tanks') sections.push(8 * 40); // до 8 строк танков
  return sections;
}

test('П24AA матрица: виды × размеры × наборы метрик — высота по контенту', () => {
  for (const view of VIEWS) {
    for (const size of SIZES) {
      for (const metrics of [0, 1, 3, 7, 14]) {
        const sections = sectionsFor(view, size, metrics);
        const natural = sections.reduce((a, b) => a + b, 0);
        const h = Core.widgetContentHeight({ sections });
        const expected = Math.min(256, Math.max(110, natural + 52));
        assert.equal(h, expected, `${view}/${size}/${metrics}`);
        // Пустоты нет: окно не выше контента + резерв кнопок,
        // кроме потолка 256, где контент прокручивается внутри.
        assert.ok(h <= natural + 52 || h === 256, `${view}/${size}/${metrics} пустота`);
        // Кнопки рядом: верх кнопок (h-8-36) не дальше 8px от низа
        // контента, когда окно не у потолка.
        if (h < 256) assert.equal(h - 44 - natural, 8, `${view}/${size}/${metrics} кнопки`);
      }
    }
  }
});

test('П24AA дефолт владельца: плашка+сессия — не 256, кнопки у контента', () => {
  const h = Core.widgetContentHeight({ sections: [58, 32] });
  assert.equal(h, 142);
  assert.equal(Core.WIDGET_INITIAL_H, 142);
  assert.equal(Core.widgetContentHeight({ sections: [58] }), 110);
  assert.equal(Core.widgetContentHeight({ docked: true, sections: [58, 32] }), 48);
  assert.equal(Core.widgetContentHeight({ sections: [] }), 110);
  assert.equal(Core.widgetContentHeight({ sections: [58, 'мусор', -5, Number.NaN] }), 110);
  assert.equal(Core.widgetContentHeight(null), 110);
  // Меню/панель пользователя поднимают выше потолка, контент — нет.
  assert.equal(Core.widgetContentHeight({ sections: [58], menuBottom: 300 }), 308);
  assert.equal(Core.widgetContentHeight({ sections: [58], panelBottom: 800 }), 808);
  assert.equal(Core.widgetContentHeight({ sections: [900] }), 256);
});

test('П24AA+П28JB-ZR03 короткий тултип ниже сессии, длинный целиком вверх', () => {
  for (const windowH of [110, 142, 180, 256]) {
    const sessionBottom = windowH - 52; // сессия — последняя секция
    for (const tipH of [20, 44]) {
      const t = Core.widgetTooltipTop({ windowH, tipH, sessionBottom });
      assert.equal(t.overlapsSession, false, `${windowH}/${tipH}`);
      assert.ok(t.top >= sessionBottom + 4, `${windowH}/${tipH} верх тултипа`);
      assert.ok(t.tipH <= 44);
    }
    // П28JB-ZR03: длинная подсказка не режется на 44px и не прячется —
    // пузырь растёт вверх от резервной зоны, низ закреплён у низа окна.
    const long = Core.widgetTooltipTop({ windowH, tipH: 90, sessionBottom });
    assert.equal(long.visible, true, `${windowH}/90 виден`);
    assert.equal(long.tipH, Math.min(90, windowH - 8), `${windowH}/90 высота`);
    assert.equal(long.top + long.tipH, windowH - 4, `${windowH}/90 низ`);
  }
  assert.equal(Core.widgetTooltipTop(null).overlapsSession, false);
});

test('П24AA детектор гейта зелёный на живом дереве, регистрация без дублей', () => {
  assert.deepEqual(Core.auditWidgetLayout(html, main), []);
  const gates = fs.readFileSync(path.join(__dirname, 'gates.cjs'), 'utf8');
  assert.equal(gates.split("'widget-layout'").length - 1, 1);
  assert.equal(gates.split('widgetLayoutStep').length - 1, 2); // определение + шаг
  // Hover-кнопки: показ по w-hover и фокусу, скрыты без наведения.
  assert.ok(html.includes('html.w-hover body.widget .w-controls{opacity:1'));
  assert.ok(html.includes('body.widget:has(:focus-visible) .w-controls{opacity:1')); // П234-HOVER
  // Модуль уже в упаковке — новый require в main не ломает установщик.
  const pkg = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
  assert.ok(pkg.includes('"widget-layout-core230.js"'));
});

test('П24AA seeded negative: старое состояние детектор отклоняет поименно', () => {
  const oldHtml =
    '.w-controls{position:fixed;right:8px;bottom:8px}' +
    'function wFixedGeometry() { return { w: 480, h: 256 }; }' +
    'let h = wFixedGeometry().h;' +
    'function renderWidget(){ return `<span class="w-item" title="Винрейт: 61,95%"></span>`; }' +
    '// 2.2.7: обратный отсчёт';
  const oldMain = 'height: Math.ceil(WidgetLayout.widgetGeometry().h * scale)';
  const problems = Core.auditWidgetLayout(oldHtml, oldMain);
  for (const name of [
    'no-natural-measure',
    'fixed-256-height',
    'hover-controls-hidden',
    'native-title-in-widget',
    'tooltip-not-anchored',
    'tooltip-blocks-controls',
    'main-initial-256',
    'main-no-content-initial-height',
  ]) {
    assert.ok(problems.includes(name), name + ' в ' + problems.join(','));
  }
});
