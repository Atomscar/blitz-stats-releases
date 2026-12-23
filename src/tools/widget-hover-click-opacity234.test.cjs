'use strict';
/* Побеги владельца 23 Dec 2026 13:50–13:51 CET, класс наведения,
 * кликов и прозрачности виджета: (1) шестерёнка «Настройки виджета»
 * не нажимается при видимой подсказке; (2) панель кнопок не
 * пропадает после ухода мыши; (3) прозрачность виджета не работает.
 * Корни поименно: :focus-within держал панель после клика мышью
 * (известный класс из комментария ПВ п.4, возвращён DH0804/П23CC);
 * drag окна начинался с кнопок шапки и движение >=4px подавляло
 * клик (RH06-0026); шестерёнка молча ничего не делала без модуля
 * WMenu232; подсказка виджета при ширине >=480 получала
 * pointer-events:auto поверх зоны кнопок; hover форсил
 * applyWidgetBackground(1), а scrim-гарантия суммарной альфы >=0,90
 * делала ползунок прозрачности визуально мёртвым на 1–92%.
 * Проба исполняемая: клик каждой кнопки шапки, уход мыши,
 * изменение прозрачности — на извлечённом живом коде index.html. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const MIRROR = path.join(test.mirrorRoot(path.join(SRC, '..')), 'src'); // в зеркале mirrorRoot = корень зеркала, в настольном — соседнее зеркало

function readTree(root) {
  return fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
}

/* Аудит класса: возвращает дефекты поименно, пустой список — чисто. */
function audit(html) {
  const bad = [];
  if (/body\.widget:focus-within[^{]*\{opacity:1/.test(html)) {
    bad.push('панель держит фокус мыши: body.widget:focus-within показывает кнопки');
  }
  if (!/body\.widget:has\(:focus-visible\)[^{]*\.w-controls\{opacity:1/.test(html)) {
    bad.push('клавиатурный показ кнопок отсутствует: нет :has(:focus-visible)');
  }
  if (/@media \(min-width:480px\)\{body\.widget #tooltip\{pointer-events:auto\}/.test(html)) {
    bad.push('подсказка перекрывает кнопки: #tooltip pointer-events:auto в виджете');
  }
  const dragMark = html.indexOf('wDragPending = { id: e.pointerId');
  const dragAt =
    dragMark >= 0 ? html.lastIndexOf("document.addEventListener('pointerdown'", dragMark) : -1;
  const dragSeg = dragAt >= 0 ? html.slice(dragAt, dragMark) : '';
  const excl = (dragSeg.match(/closest\('([^']*)'\)[^\n]*return/) || [])[1] || '';
  if (!/(^|,)\s*button\s*(,|$)/.test(excl)) {
    bad.push('drag окна начинается с кнопки шапки: button нет в исключениях pointerdown');
  }
  if (/if \(globalThis\.WMenu232\) WMenu232\.settings\(null\); return;/.test(html)) {
    bad.push('шестерёнка молчит без WMenu232: нет запасного открытия настроек');
  }
  for (const [id, fn] of [
    ['wMenuSettings', 'settings'],
    ['wMenuNextDisplay', 'nextDisplay'],
    ['wMenuReset', 'reset'],
  ]) {
    const at = html.indexOf("getElementById('" + id + "')");
    const seg = at >= 0 ? html.slice(at, at + 420) : '';
    if (!seg.includes('WMenu232') || !/else|fallback|запасн/.test(seg)) {
      bad.push('пункт меню ' + id + ' молчит без WMenu232 (' + fn + ')');
    }
  }
  const hoverOpaque = (html.match(/applyWidgetBackground\(1\)/g) || []).length;
  if (hoverOpaque) {
    bad.push('наведение форсит непрозрачность: applyWidgetBackground(1) x' + hoverOpaque);
  }
  if (/wHover && wOp > 0 && wOp < 1[^\n]*\? 1 :/.test(html)) {
    bad.push('рендер при наведении подменяет прозрачность единицей');
  }
  if (/needTotal = 0\.9/.test(html)) {
    bad.push('scrim-гарантия альфы 0,90 убивает ползунок прозрачности');
  }
  if (!html.includes('function wScrimAlphas234(')) {
    bad.push('нет исполняемой функции альф scrim wScrimAlphas234');
  }
  return bad;
}

function extract(html, startMark, endMark) {
  const a = html.indexOf(startMark);
  assert.ok(a >= 0, 'не найден маркер: ' + startMark);
  const b = html.indexOf(endMark, a);
  assert.ok(b > a, 'не найден конец сегмента: ' + endMark);
  return html.slice(a, b);
}

test('класс наведения/кликов/прозрачности: аудит обоих деревьев чист', () => {
  for (const [root, label] of [
    [SRC, 'настольное дерево'],
    [MIRROR, 'зеркало'],
  ]) {
    assert.deepEqual(audit(readTree(root)), [], label);
  }
});

test('seeded: каждое перекрытие и обработчик краснеет поименно', () => {
  const html = readTree(SRC);
  const cases = [
    [html + '\nbody.widget:focus-within .w-controls{opacity:1;pointer-events:auto}', /фокус мыши/],
    [
      html.replace(
        'body.widget #tooltip{pointer-events:none;',
        '@media (min-width:480px){body.widget #tooltip{pointer-events:auto}}\nbody.widget #tooltip{pointer-events:none;',
      ),
      /подсказка перекрывает/,
    ],
    [html + '\napplyWidgetBackground(1);', /наведение форсит/],
    [
      html.replace(
        "closest('button, input, select, textarea, a[href], .w-settings, .w-menu, .pd-backdrop')",
        "closest('input, select, textarea, a[href], .w-settings, .w-menu, .pd-backdrop')",
      ),
      /drag окна начинается с кнопки/,
    ],
    [
      html.replace(
        /if \(id === 'wGear'\) \{[^}]*\}/,
        "if (id === 'wGear') { if (globalThis.WMenu232) WMenu232.settings(null); return; }",
      ),
      /шестерёнка молчит/,
    ],
  ];
  for (const [mutated, re] of cases) {
    assert.notEqual(mutated, html, 'seeded-мутация не применилась: ' + re);
    assert.ok(
      audit(mutated).some((d) => re.test(d)),
      'seeded не покраснел поименно: ' + re + ' -> ' + audit(mutated).join('; '),
    );
  }
});

/* Исполняемый клик каждой кнопки шапки на живом wHeaderAction. */
async function clickSweep(html, label, withMenuModule) {
  const seg = extract(html, 'const W_HEADER_IDS', 'function wHeaderButtonAt');
  const calls = [];
  const rec =
    (name, ret) =>
    async (...args) => {
      calls.push([name, ...args]);
      return ret;
    };
  const el = () => ({
    textContent: '',
    title: '',
    setAttribute() {},
    removeAttribute() {},
  });
  const sandbox = {
    console,
    setTimeout: (fn) => {
      fn();
      return 0;
    },
    clearTimeout: () => {},
    Date,
    Promise,
    S: { widgetView: 'main', settings: {} },
    wCycleAt: 0,
    wEnabledViews: () => [
      ['main', 'Основной'],
      ['session', 'Сессия'],
    ],
    wNextViewAfter: () => ['session', 'Сессия'],
    announceLive: () => {},
    renderDirect: () => {},
    noteSwallowedError: () => {},
    isAriaDisabled: () => false,
    setAriaDisabled: () => {},
    widgetSettingsOpen: false,
    document: { getElementById: () => el() },
    window: {
      blitz: {
        setWidgetView: rec('setWidgetView', true),
        refresh: rec('refresh', { ok: true }),
        getSessionTanks: rec('getSessionTanks', true),
        sessionCardPng: rec('sessionCardPng', { ok: true }),
        setWidgetMode: rec('setWidgetMode', true),
        hideWidget: rec('hideWidget', true),
        openWidgetSettings: rec('openWidgetSettings', true),
        widgetClickDiag: rec('widgetClickDiag', true),
      },
    },
  };
  sandbox.globalThis = sandbox;
  if (withMenuModule) {
    sandbox.WMenu232 = {
      settings: async (item) => {
        calls.push(['WMenu232.settings', item]);
        return true;
      },
    };
  }
  sandbox.showGenericToast = (m) => calls.push(['toast', m]);
  vm.createContext(sandbox);
  vm.runInContext(
    seg + '\nglobalThis.__act = wHeaderAction; globalThis.__ids = W_HEADER_IDS;',
    sandbox,
  );
  assert.deepEqual(
    [...sandbox.__ids],
    ['wCycle', 'wGear', 'wUpd', 'wCard', 'wFull', 'wClose'],
    label + ': состав кнопок шапки поименно',
  );
  const want = {
    wCycle: 'setWidgetView',
    wGear: withMenuModule ? 'WMenu232.settings' : 'openWidgetSettings',
    wUpd: 'refresh',
    wCard: 'sessionCardPng',
    wFull: 'setWidgetMode',
    wClose: 'hideWidget',
  };
  for (const id of sandbox.__ids) {
    calls.length = 0;
    await sandbox.__act(id);
    assert.ok(
      calls.some((c) => c[0] === want[id]),
      label +
        ': клик ' +
        id +
        ' не вызвал ' +
        want[id] +
        ' (вызовы: ' +
        JSON.stringify(calls) +
        ')',
    );
  }
}

test('клик каждой кнопки шапки исполняется поименно, шестерёнка и без модуля', async () => {
  const html = readTree(SRC);
  await clickSweep(html, 'с модулем меню', true);
  await clickSweep(html, 'без модуля меню', false);
});

/* Исполняемый уход мыши: живой сегмент hover-обработчиков. */
test('уход мыши скрывает панель: mouseleave/mouseout/pointerleave поименно', () => {
  const html = readTree(SRC);
  const seg = extract(html, 'function setWidgetHover', 'const W_HEADER_IDS');
  const listeners = { doc: {}, root: {}, win: {} };
  const classes = new Set();
  const on = (bag) => (type, fn) => {
    if (!bag[type]) bag[type] = [];
    bag[type].push(fn);
  };
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    Date,
    IS_WIDGET: true,
    IS_WIDGET_SETTINGS: false,
    wHover: false,
    wHoverOffAt: 0,
    wDragActive: false,
    wDragPending: null,
    applyHoverDim: () => {},
    hideTip: () => {},
    wDragFinish: () => {},
    noteSwallowedError: () => {},
    S: { settings: {} },
    window: { addEventListener: on(listeners.win), blitz: {} },
    document: {
      hidden: false,
      documentElement: {
        classList: {
          toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
          contains: (c) => classes.has(c),
        },
        addEventListener: on(listeners.root),
      },
      addEventListener: on(listeners.doc),
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(seg, sandbox);
  const fire = (bag, type, ev) => {
    for (const fn of listeners[bag][type] || []) fn(ev || {});
  };
  for (const [leaveBag, leaveType, ev] of [
    ['root', 'mouseleave', {}],
    ['doc', 'mouseout', { relatedTarget: null }],
    ['root', 'pointerleave', {}],
    ['doc', 'mouseleave', {}],
    ['doc', 'pointerleave', {}],
  ]) {
    fire('root', 'mouseenter');
    assert.ok(classes.has('w-hover'), 'наведение показывает панель');
    fire(leaveBag, leaveType, ev);
    assert.ok(
      !classes.has('w-hover'),
      'уход мыши ' + leaveBag + ':' + leaveType + ' не скрыл панель',
    );
  }
});

/* Исполняемое изменение прозрачности: фон плашки и альфы scrim. */
test('прозрачность исполняется: альфа фона и scrim следуют ползунку', () => {
  const html = readTree(SRC);
  const bgSeg = extract(html, 'function wScrimAlphas234(', 'const widgetStatsOpacityAppliedZM');
  const props = {};
  const sandbox = {
    console,
    IS_WIDGET_SETTINGS: false,
    S: { settings: { widgetBg: 'dark' } },
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      body: { classList: { contains: () => true }, className: 'widget', dataset: {} },
      documentElement: {
        style: {
          background: '',
          setProperty: (k, v) => {
            props[k] = v;
          },
        },
      },
      getElementById: () => null,
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    bgSeg +
      '\nglobalThis.__bg = applyWidgetBackground; globalThis.__scrim = typeof wScrimAlphas234 !== "undefined" ? wScrimAlphas234 : null;',
    sandbox,
  );
  for (const op of [0, 0.2, 0.5, 0.92, 1]) {
    sandbox.__bg(op);
    const plate = props['--w-plate-bg'];
    if (op === 0) assert.equal(plate, 'transparent', '0% — фона нет');
    else {
      assert.ok(
        plate.includes(',' + op + ')'),
        'альфа фона при ползунке ' + op + ' не равна ползунку: ' + plate,
      );
    }
  }
  assert.ok(sandbox.__scrim, 'wScrimAlphas234 отсутствует');
  const total = (op) => {
    const a = sandbox.__scrim(op, 'dark', true);
    return 1 - (1 - op) * (1 - a.strip) * (1 - a.pill);
  };
  assert.equal(total(0), 0, 'scrim при 0% прозрачен');
  assert.ok(
    total(0.2) < 0.55,
    'при 20% суммарная альфа за цифрами ' + total(0.2) + ' — ползунок мёртв',
  );
  assert.ok(
    total(0.5) < 0.85,
    'при 50% суммарная альфа за цифрами ' + total(0.5) + ' — ползунок мёртв',
  );
  assert.ok(total(0.5) > total(0.2) && total(0.92) > total(0.5), 'прозрачность монотонна');
  assert.ok(total(0.92) >= 0.9, 'при дефолте 92% читаемость сохранена: ' + total(0.92));
  const sub = (op) => 1 - (1 - op) * (1 - sandbox.__scrim(op, 'dark', true).sub);
  assert.ok(sub(0.2) < 0.55 && sub(0.5) < 0.85, 'строка сессии следует ползунку');
});

/* Полный проход: все кнопки виджета и настройки прозрачности поименно. */
test('все кнопки виджета и настройки прозрачности на месте поименно', () => {
  const html = readTree(SRC);
  const panel = fs.readFileSync(path.join(SRC, 'renderer', 'widget-panel230.js'), 'utf8');
  for (const id of [
    'wCycle',
    'wGear',
    'wUpd',
    'wCard',
    'wClose',
    'wFull',
    'wGrip',
    'wMenuSettings',
    'wMenuCopy',
    'wMenuNextDisplay',
    'wMenuReset',
  ]) {
    assert.ok(
      html.includes('id="' + id + '"') || html.includes('id=\\"' + id),
      'кнопка ' + id + ' отсутствует',
    );
  }
  assert.ok(html.includes('data-wmenu-view'), 'пункты видов меню отсутствуют');
  assert.ok(html.includes('data-obview'), 'кнопки онбординга отсутствуют');
  assert.ok(panel.includes('id="wSetOpacity"'), 'ползунок непрозрачности фона отсутствует');
  assert.ok(panel.includes('id="wSetStatsOpacity"'), 'ползунок непрозрачности цифр отсутствует');
  assert.ok(panel.includes('id="wSetClose"'), 'кнопка закрытия панели отсутствует');
  for (const mark of [
    "getElementById('wSetOpacity')",
    'saveSettingsCaught({widgetOpacity})',
    'saveSettingsCaught({widgetStatsOpacity})',
    'applyWidgetBackground(val)',
  ]) {
    assert.ok(html.includes(mark), 'настройка прозрачности не связана: ' + mark);
  }
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(
    main.includes('s.widgetOpacity = opacityNum(s.widgetOpacity, 0.92)'),
    'сохранение прозрачности в main',
  );
  assert.ok(
    main.includes("transparent: true, backgroundColor: '#00000000'"),
    'окно виджета прозрачно',
  );
});
