// widget-palette-choice230.test.cjs — П24U owner escape 14 Dec 2026:
// «ПАЛИТРА ПЛАШКИ» в настройках виджета не выбиралась (Ледяная
// оставалась выбранной). Класс: прямые onclick кнопок панели умирали
// при перерисовке панели между mousedown и mouseup. Лечение —
// делегирование на document + сторож намерения (как кнопки шапки).
// Тест гоняет реальный блок делегирования из renderer/index.html на
// фейковом DOM: все палитры кликабельны, выбор сохраняется и
// подсвечивается, перерендер между down/up выбор не теряет, увод
// курсора и мусорное значение выбора не делают (seeded negative).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const panel = fs.readFileSync(path.join(root, 'renderer', 'widget-panel230.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const Coach = require('../renderer/coach229.js');

const PALETTES = ['', 'premium', 'military', 'neon', 'light', 'emerald', 'ice', 'custom']; // DH1549-JP05 своя палитра

function extractBlock(src) {
  const start = src.indexOf('const W_CHOICE_ROWS = {');
  const end = src.indexOf('function bindWidgetPanel() {');
  assert.ok(start > 0 && end > start, 'блок делегирования П24U найден');
  return src.slice(start, end);
}

function fakeButton(row, attr, value, rect) {
  const classes = new Set();
  return {
    row,
    dataset: { [attr]: value },
    attrs: {},
    classList: {
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    closest(sel) {
      if (sel.includes('#' + row)) return this;
      return null;
    },
    getBoundingClientRect: () => rect,
  };
}

// Фейковый DOM: ряды кнопок можно пересоздать (перерисовка панели).
function harness() {
  const listeners = { mousedown: [], mouseup: [], click: [] };
  const saved = [];
  let renders = 0;
  const rect = { left: 0, top: 0, right: 100, bottom: 30 };
  let rows = {};
  const buildRows = () => {
    rows = {
      wSetPalettes: PALETTES.map((v) => fakeButton('wSetPalettes', 'wpaletteSet', v, rect)),
      wSetAccents: ['', 'orange'].map((v) => fakeButton('wSetAccents', 'accent', v, rect)),
      wSetBgs: ['dark', 'tank'].map((v) => fakeButton('wSetBgs', 'bg', v, rect)),
    };
  };
  buildRows();
  const document = {
    addEventListener: (type, fn) => listeners[type].push(fn),
    getElementById: () => null,
    querySelectorAll: (sel) => {
      const m = /^#(\w+) button$/.exec(sel);
      return m ? [...(rows[m[1]] || [])] : [];
    },
  };
  const ctx = vm.createContext({
    document,
    window: {},
    S: { settings: {} },
    Coach229: Coach,
    announceLive: () => {},
    saveSettingsCaught: async (patch) => saved.push({ ...patch }),
    renderDirect: () => renders++,
    setTimeout,
    Date,
    console,
  });
  vm.runInContext(extractBlock(html), ctx);
  const fire = (type, ev) => {
    for (const fn of listeners[type]) fn(ev);
  };
  const evOn = (btn, x = 50, y = 15) => ({
    button: 0,
    clientX: x,
    clientY: y,
    target: { closest: (sel) => btn.closest(sel) },
  });
  const evPanel = () => ({
    button: 0,
    clientX: 50,
    clientY: 15,
    target: { closest: () => null },
  });
  return {
    saved,
    fire,
    evOn,
    evPanel,
    rows: () => rows,
    rerender: buildRows,
    renders: () => renders,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('П24U: все палитры кликабельны, выбор сохраняется и подсвечивается', async () => {
  const h = harness();
  for (const v of PALETTES) {
    const btn = h.rows().wSetPalettes.find((b) => b.dataset.wpaletteSet === v);
    h.fire('mousedown', h.evOn(btn));
    h.fire('mouseup', h.evOn(btn));
    h.fire('click', h.evOn(btn));
    await tick();
    // П26DL-230: custom сохраняется вместе с показанной тройкой цветов.
    // Объект из vm-контекста: сравниваем по JSON, не по прототипу.
    assert.deepEqual(
      JSON.parse(JSON.stringify(h.saved.at(-1))),
      v === 'custom'
        ? {
            widgetPalette: 'custom',
            widgetCustomPalette: { bg: '#101827', text: '#eef3fa', accent: '#f7c948' },
          }
        : { widgetPalette: v },
      'сохранена палитра ' + v,
    );
    const on = h.rows().wSetPalettes.filter((b) => b.classList.contains('on'));
    assert.equal(on.length, 1, 'подсвечена ровно одна');
    assert.equal(on[0].dataset.wpaletteSet, v);
    assert.equal(on[0].attrs['aria-pressed'], 'true');
  }
  assert.equal(h.saved.length, PALETTES.length, 'один клик — одно сохранение, без дублей сторожа');
});

test('П24U: перерисовка панели между mousedown и mouseup выбор не теряет', async () => {
  const h = harness();
  const btn = h.rows().wSetPalettes.find((b) => b.dataset.wpaletteSet === 'emerald');
  h.fire('mousedown', h.evOn(btn));
  h.rerender(); // broadcast пересоздал DOM панели, click уйдёт предку
  h.fire('mouseup', h.evPanel());
  h.fire('click', h.evPanel());
  await tick();
  assert.deepEqual(h.saved, [{ widgetPalette: 'emerald' }], 'сторож восстановил выбор');
});

test('П24U seeded negative: увод курсора, мусор и чужие клики не сохраняют', async () => {
  const h = harness();
  const btn = h.rows().wSetPalettes.find((b) => b.dataset.wpaletteSet === 'neon');
  // Увёл курсор с кнопки до отпускания — отмена, не выбор.
  h.fire('mousedown', h.evOn(btn));
  h.fire('mouseup', { ...h.evPanel(), clientX: 500, clientY: 500 });
  await tick();
  assert.deepEqual(h.saved, [], 'drag-off не выбирает');
  // Мусорное значение вне белого списка не сохраняется.
  const bad = fakeButton('wSetPalettes', 'wpaletteSet', 'hacked', {
    left: 0,
    top: 0,
    right: 100,
    bottom: 30,
  });
  h.fire('click', h.evOn(bad));
  await tick();
  assert.deepEqual(h.saved, [], 'мусорная палитра отклонена');
  // Клик мимо рядов ничего не делает.
  h.fire('click', h.evPanel());
  await tick();
  assert.deepEqual(h.saved, []);
});

test('П24U: акцент и фон — тот же класс, тот же механизм', async () => {
  const h = harness();
  const acc = h.rows().wSetAccents.find((b) => b.dataset.accent === 'orange');
  h.fire('click', h.evOn(acc));
  const bg = h.rows().wSetBgs.find((b) => b.dataset.bg === 'tank');
  h.fire('mousedown', h.evOn(bg));
  h.rerender();
  h.fire('mouseup', h.evPanel());
  await tick();
  assert.deepEqual(h.saved, [{ widgetAccent: 'orange' }, { widgetBg: 'tank' }]);
});

test('П24U: прямых onclick на рядах выбора не осталось (класс не вернётся)', () => {
  for (const row of ['#wSetPalettes button', '#wSetAccents button', '#wSetBgs button']) {
    assert.ok(!html.includes(`querySelectorAll('${row}').forEach`), row + ' без прямого onclick');
  }
  assert.ok(html.includes("document.addEventListener('click'"), 'делегирование на document');
});

test('П24U: значения панели = палитры Coach229 = белый список main', () => {
  assert.deepEqual(Object.keys(Coach.PALETTES).sort(), PALETTES.slice(1, -1).sort());
  for (const v of PALETTES.slice(1, -1)) {
    assert.ok(panel.includes(`['${v}',`), 'кнопка палитры ' + v + ' в панели');
    assert.ok(Coach.paletteCssVars(v), 'палитра ' + v + ' применяется (CSS-переменные)');
  }
  assert.ok(panel.includes("['custom',"), 'кнопка своей палитры в панели');
  assert.ok(
    Coach.paletteCssVars('custom', { bg: '#101827', text: '#eef3fa', accent: '#f7c948' }),
    'своя палитра применяется при валидном контрасте',
  );
  assert.ok(panel.includes("['', 'Как было']"), 'кнопка сброса палитры');
  assert.equal(Coach.paletteCssVars(''), null, 'пустая палитра — как было');
  assert.ok(
    main.includes(
      "wsEnum(s.widgetPalette, ['', 'premium', 'military', 'neon', 'light', 'emerald', 'ice', 'custom'], '')",
    ),
    'main принимает все значения панели',
  );
});
