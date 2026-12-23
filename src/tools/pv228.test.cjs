// pv228.test.cjs — пакет ПВ 2.2.8 (дубли и настройки виджета, жалобы
// с реального ПК 12 Dec 2026 08:08–08:12 CET).
// Фаза 1 — свежий store/дефолты; фаза 2 — существующий профиль фикстурой:
// сохранённые вид/раскладка/прозрачность не слетают от переименований.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../widget-layout.js');

// Фронт B 2в: widgetPanelHtml вынесена в renderer/widget-panel230.js.
const html =
  fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8') +
  fs.readFileSync(path.join(__dirname, '..', 'renderer', 'widget-panel230.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

// --- ПВ1: шапка виджета без дублей ---
test('ПВ1: одна кнопка «открыть полное окно», домика-дубля нет', () => {
  assert.ok(!html.includes('id="wHome"'), 'кнопка wHome удалена');
  assert.ok(!html.includes("getElementById('wHome')"), 'обработчик wHome удалён');
  const ci = html.indexOf('const controls = `');
  const controls = html.slice(ci, html.indexOf('`;', ci)); // Ф31: вложенные шаблоны
  assert.equal((controls.match(/id="wFull"/g) || []).length, 1);
  assert.ok(controls.includes('Открыть полное окно'), 'подпись называет действие');
  // Каждая кнопка шапки — с тултипом, называющим действие.
  // П24AA-230: тултип — data-tip (нативный title перекрывал сессию).
  for (const id of ['wCycle', 'wGear', 'wUpd', 'wCard', 'wFull']) {
    // ПЧ: wSizeCycle убрана
    const btn = controls.match(new RegExp('id="' + id + '"[^>]*>'));
    assert.ok(btn, id + ' есть в шапке');
    assert.ok(
      /data-tip="[^"]{8,}"/.test(controls.slice(0, controls.indexOf('id="' + id + '"')) + btn[0]) ||
        /data-tip=/.test(btn[0]),
      id + ' с тултипом',
    );
  }
  // Эмодзи-картинка заменена иконкой в едином стиле.
  assert.ok(!controls.includes('🖼'), 'нет эмодзи в шапке');
});

// --- ПВ2: вид vs пресеты — без дублей названий, настройки не слетают ---
test('ПВ2: названия пресетов не дублируют названия видов', () => {
  const viewLabels = [
    'Основной',
    'Сессия',
    'Карьера',
    'Минимум',
    'Сессия по танкам',
    'До боя',
    'После боя',
  ];
  for (const p of L.PRESETS) {
    assert.ok(!viewLabels.includes(p.label), 'пресет «' + p.label + '» не дублирует вид');
  }
  // id пресетов неизменны — сохранённый активный пресет/профиль жив.
  assert.deepEqual(
    L.PRESETS.map((p) => p.id),
    ['standard', 'compact', 'session', 'stream', 'minimum'],
  );
  // Панель объясняет разницу одной строкой и не зовёт пресеты видом.
  assert.ok(html.includes('Готовые наборы настроек'), 'ряд пресетов переименован');
  assert.ok(html.includes('Что показывает виджет'), 'ряд вида переименован понятно');
  assert.ok(!html.includes('Пресеты раскладки'), 'старого заголовка нет');
});

test('ПВ2 фаза1: дефолты свежего store — вид main, пресет standard совпадает', () => {
  const d = L.defaultLayout();
  assert.equal(d.view, 'main');
  assert.equal(L.matchPreset(d), 'standard');
});

test('ПВ2 фаза2: существующий профиль (вид session + своя раскладка) не слетает', () => {
  const saved = Object.assign(L.defaultLayout(), {
    view: 'session',
    widgetOpacity: 0.5,
    widgetStatsOpacity: 0.8,
    widgetScale: 1.25,
    widgetSize: 'wide',
    widgetRows: L.defaultLayout().widgetRows.map((r) => ({
      id: r.id,
      on: ['damage', 'winrate', 'streak'].includes(r.id),
      sep: r.sep,
    })),
  });
  const norm = L.normalizeLayout(saved, false);
  assert.equal(norm.ok, true);
  assert.equal(norm.layout.view, 'session');
  assert.equal(norm.layout.widgetOpacity, 0.5);
  assert.equal(norm.layout.widgetStatsOpacity, 0.8);
  // ПВ п.7: wide+125% сворачивается в масштаб 1.59 (видимый размер тот же)
  assert.equal(norm.layout.widgetScale, 1.59);
  assert.equal(norm.layout.widgetSize, 'medium');
  // Пресет session по-прежнему находится по id и даёт вид session.
  assert.equal(L.presetById('session').layout.view, 'session');
  assert.equal(L.presetById('minimum').layout.view, 'mini');
});

// --- ПВ3: прозрачность — только плашка, настройки всегда непрозрачны ---
test('ПВ3: панель настроек не зависит от прозрачности виджета', () => {
  assert.ok(!html.includes('--w-op-pct'), 'панель не красится через --w-op-pct');
  const panelCss = html.match(/\.w-settings\{[^}]*\}/)[0];
  assert.ok(!/transparent|color-mix/.test(panelCss), 'фон панели сплошной: ' + panelCss);
});

test('ПВ3: в окне настроек фон применяется только к превью-плашке (#app)', () => {
  const fn = html.match(/function applyWidgetBackground\(op\) \{[\s\S]*?\n\}/)[0];
  assert.ok(fn.includes('IS_WIDGET_SETTINGS'), 'есть ветка окна настроек');
  assert.ok(/#app|getElementById\('app'\)/.test(fn), 'фон ставится на превью #app');
  // Документ окна настроек принудительно непрозрачен.
  assert.ok(
    /IS_WIDGET_SETTINGS[\s\S]{0,400}documentElement\.style\.background = '#0f141c'/.test(fn),
  );
});

test('ПВ3: прозрачность цифр скоуплена плашкой, панель не трогается', () => {
  const fn = html.match(/function applyWidgetStatsOpacity\(op\)\{[\s\S]*?\n\}/)[0];
  assert.ok(fn.includes('#app .w-strip'), 'селектор внутри #app');
  assert.ok(!fn.includes('w-settings'), 'панель не в селекторе');
});

test('ПВ3: подписи слайдеров честные — непрозрачность, 100% = сплошной', () => {
  assert.ok(html.includes('Непрозрачность фона плашки'));
  assert.ok(html.includes('Непрозрачность цифр'));
  assert.ok(!html.includes('Прозрачность фона:'), 'старого перевёрнутого названия нет');
});

test('ПВ3: масштаб меняет только окно виджета, не окно настроек', () => {
  assert.ok(main.includes('widgetWin.webContents.setZoomFactor(zoomXC)')); // Ф31
  assert.ok(!/widgetSettingsWin[^;]*setZoomFactor/.test(main), 'zoom окну настроек не ставится');
});

// --- ПВ4: кнопки шапки гаснут без курсора ---
test('ПВ4: показ кнопок — JS-класс наведения и :focus-visible для клавиатуры, не :hover и не :focus-within', () => {
  assert.ok(
    !/body\.widget:hover \.w-controls/.test(html),
    'нет :hover-показа (залипает в Electron)',
  );
  // DH0804-BJ09 + П234-HOVER: Tab не ходит по невидимым кнопкам, но
  // plain :focus-within держал панель после клика мыши (побег
  // владельца 23 Dec 13:51) — показ только по :focus-visible.
  assert.ok(
    /body\.widget:has\(:focus-visible\) \.w-controls/.test(html),
    'есть :has(:focus-visible) для клавиатуры',
  );
  assert.ok(
    !/body\.widget:focus-within[^{]*\{opacity:1/.test(html),
    'нет plain :focus-within, держащего панель после клика мыши',
  );
  assert.ok(html.includes('html.w-hover'), 'показ по классу w-hover');
});

test('ПВ4: уход курсора, потеря фокуса и уход в игру скрывают кнопки', () => {
  assert.ok(/mouseleave[\s\S]{0,120}setWidgetHover\(false\)/.test(html), 'mouseleave скрывает');
  assert.ok(
    /addEventListener\('blur'[\s\S]{0,200}setWidgetHover\(false\)/.test(html),
    'blur окна скрывает',
  );
  assert.ok(
    /mouseout[\s\S]{0,200}relatedTarget/.test(html),
    'mouseout в никуда (другой монитор/игра) скрывает',
  );
  assert.ok(/mouseenter[\s\S]{0,120}setWidgetHover\(true\)/.test(html), 'mouseenter показывает');
});

test('ПВ4: затухание плавное, при reduced-motion — мгновенное', () => {
  assert.ok(
    /\.w-controls\{[^}]*transition:opacity/.test(html) ||
      /body\.widget \.w-controls\{opacity:0;pointer-events:none;transition:opacity/.test(html),
  );
  assert.ok(
    /prefers-reduced-motion: reduce\)\{body\.widget \.w-controls,[^}]*\{transition:none\}/.test(
      html,
    ),
  );
});

// --- ПВ5: подписи метрик называют то, что показано ---
test('ПВ5: суммарный урон не подписывается «за бой» (сессия 4 боя, ср. 3293, сумма 13171)', () => {
  // main честно: k>1 -> damage=null, totalDamage=сумма. Рендерер обязан
  // подписать сумму как сумму за N боёв, а не «Урон за бой».
  assert.ok(main.includes('damage: k === 1 ? d : null, totalDamage: d'));
  assert.ok(!html.includes("item('damage','Урон за бой', lbDmg"), 'старой подписи суммы нет');
  assert.ok(
    /lbBattles > 1 \? 'Урон за ' \+ lbBattles/.test(html),
    'сумма подписана «Урон за N боёв»',
  );
  assert.ok(html.includes("'Урон за бой'"), 'один бой — честно «Урон за бой»');
  const avg = Math.round(13171 / 4);
  assert.equal(avg, 3293);
});

test('ПВ5: средние за бой подписаны как средние, не как суммы', () => {
  for (const lab of ['Фраги/бой', 'Опыт/бой', 'Засвет/бой']) {
    assert.ok(html.includes("'" + lab + "'"), lab);
  }
  assert.ok(!html.includes("item('frags', 'Фраги',"), 'нет голого «Фраги» для среднего');
  assert.ok(!html.includes("item('xp', 'Опыт',"), 'нет голого «Опыт» для среднего');
  assert.ok(html.includes('Урон посл. боя'), 'счётчики реплея — последний бой, честно');
});

// --- ПВ6: геометрия стабильна между видами и цифрами ---
test('ПВ6: геометрия константна, размер меняет только масштаб пользователя', () => {
  const g = L.widgetGeometry('medium', 'medium', 1);
  assert.deepEqual(g, { w: 480, h: 256 });
  for (const size of ['compact', 'medium', 'wide', 'bogus']) {
    assert.deepEqual(L.widgetGeometry(size, 'large', 1.25), g, size);
  }
});

test('ПВ6/П24AA: ширина фиксированная, высота — по контенту без пустоты', () => {
  // П24AA-230 (owner escape 15:54) отменил фиксированную высоту 256:
  // плашка была огромная пустая, кнопки — у низа. Ширина и потолок
  // высоты по-прежнему константы, сама высота — замер секций.
  assert.ok(html.includes('function wFixedGeometry()'), 'зеркало геометрии в рендерере');
  const rw = html.match(/function reportWidgetWidth\(\) \{[\s\S]*?\n\}/)[0];
  assert.ok(rw.includes('wFixedGeometry()'), 'ширина — фиксированная');
  const rh = html.match(/function reportWidgetHeight\(\) \{[\s\S]*?\n\}/)[0];
  assert.ok(rh.includes('wNaturalContentH()'), 'высота — по контенту');
  assert.ok(!rh.includes('let h = wFixedGeometry().h'), 'не константа 256');
  // Колонки сжимаются с ellipsis: крайние цифры не растягивают плашку.
  assert.ok(
    /\.w-item\{[^}]*flex:1 1 62px;min-width:0/.test(html),
    'ПН: basis 62px — строки переносятся, не исчезают',
  );
  assert.ok(
    /body\.widget \.w-strip\{[^}]*flex-wrap:wrap/.test(html),
    'ПН: плашка переносит включённые строки',
  );
  assert.ok(
    /\.w-tanks\{[^}]*overflow-y:auto/.test(html),
    'список танков скроллится внутри фиксированной высоты',
  );
});

// --- ПВ7: один ползунок размера вместо четырёх управлений ---
test('ПВ7: миграция сворачивает размер/шрифт/масштаб цифр в масштаб, с guard', () => {
  // Существующий профиль: широкий + крупный шрифт + цифры 125% + масштаб 100%
  const before = {
    widgetSize: 'wide',
    widgetFontSize: 'large',
    widgetTextScale: 1.25,
    widgetScale: 1,
  };
  const m = L.migrateSizeControls(before);
  assert.equal(m.migrated, true);
  // 560/440 * 26/22 * 1.25 = 1.88 — видимый размер цифр сохранён
  assert.equal(m.settings.widgetScale, 1.88);
  assert.equal(m.settings.widgetSize, 'medium');
  assert.equal(m.settings.widgetFontSize, 'medium');
  assert.equal(m.settings.widgetTextScale, 1);
  // Guard: повторная миграция ничего не меняет
  const again = L.migrateSizeControls(m.settings);
  assert.equal(again.migrated, false);
  assert.equal(again.settings.widgetScale, 1.88);
  // Дефолты свежего store: масштаб 100% не уезжает
  const fresh = L.migrateSizeControls({
    widgetSize: 'medium',
    widgetFontSize: 'medium',
    widgetTextScale: 1,
    widgetScale: 1,
  });
  assert.equal(fresh.settings.widgetScale, 1);
  // Компактный + мелкий шрифт + масштаб 150%: 0.818*0.727*1.5=0.89
  const c = L.migrateSizeControls({
    widgetSize: 'compact',
    widgetFontSize: 'small',
    widgetTextScale: 1,
    widgetScale: 1.5,
  });
  assert.equal(c.settings.widgetScale, 0.9); // UX 13 Dec: пол масштаба 90%
  // Кламп сверху
  const big = L.migrateSizeControls({
    widgetSize: 'wide',
    widgetFontSize: 'large',
    widgetTextScale: 1.25,
    widgetScale: 2,
  });
  assert.equal(big.settings.widgetScale, 2);
});

test('ПВ7: в панели один ползунок масштаба и быстрые значения того же ползунка', () => {
  assert.ok(!html.includes('id="wSetSizes"'), 'пресетов размера нет');
  assert.ok(!html.includes('id="wSetFonts"'), 'размера шрифта нет');
  assert.ok(!html.includes('id="wSetTextScales"'), 'масштаба цифр нет');
  assert.ok(!html.includes('Ширина плашки</div>'), 'ряда ширины нет');
  assert.ok(html.includes('id="wSetScale"'), 'ползунок масштаба есть');
  assert.ok(html.includes('data-scale-quick'), 'быстрые значения того же ползунка');
  assert.ok(!html.includes('id="inWidgetSize"'), 'в главном окне дубля размера нет');
});

test('ПВ7: пресеты раскладки задают размер только масштабом', () => {
  for (const p of L.PRESETS) {
    assert.equal(p.layout.widgetSize, 'medium', p.id);
    assert.equal(p.layout.widgetFontSize, 'medium', p.id);
    assert.equal(p.layout.widgetTextScale, 1, p.id);
  }
  assert.ok(L.presetById('compact').layout.widgetScale < 1);
  assert.ok(L.presetById('stream').layout.widgetScale > 1);
});

// --- ПВ8: ничего не закреплено насильно ---
const X = require('../widget-extras.js');
test('ПВ8а: средний урон отключается и переживает нормализацию (перезапуск)', () => {
  const rows = L.defaultLayout().widgetRows.map((r) => ({
    ...r,
    on: r.id === 'damage' ? false : r.on,
  }));
  const norm = L.normalizeLayout({ widgetRows: rows }, false);
  assert.equal(norm.layout.widgetRows.find((r) => r.id === 'damage').on, false);
  // Дефолт свежего store — включён
  assert.equal(L.defaultLayout().widgetRows.find((r) => r.id === 'damage').on, true);
  // В UI галочка не серая
  assert.ok(!html.includes('Средний урон всегда показывается'));
  assert.ok(!/data-rowon[^>]*disabled/.test(html));
});

test('ПВ8б: вид «Основной» отключается, листание только по включённым', () => {
  const en = X.normalizeViewsEnabled({
    main: false,
    session: true,
    career: false,
    mini: false,
    tanks: false,
    pre: false,
    post: false,
  });
  assert.equal(en.main, false);
  assert.deepEqual(X.enabledWidgetViews({ widgetViewsEnabled: en }), ['session']);
  assert.equal(X.nextWidgetView('session', { widgetViewsEnabled: en }), 'session');
  assert.ok(!html.includes('Основной вид выключить нельзя'));
});

test('ПВ8б: все виды выключены — честный фолбэк, не ноль видов', () => {
  const allOff = {
    main: false,
    session: false,
    career: false,
    mini: false,
    tanks: false,
    pre: false,
    post: false,
  };
  const views = X.enabledWidgetViews({ widgetViewsEnabled: allOff });
  assert.deepEqual(views, ['main'], 'фолбэк — один вид, виджет не пустой');
  // В панели последний включённый вид нельзя выключить без подсказки
  assert.ok(html.includes('Последний включённый вид'));
});

// --- ПВ9: закрытие окна — все три режима ---
const Pr = require('../pr228.js');
test('ПВ9: режимы закрытия на свежем store и существующем профиле', () => {
  assert.equal(Pr.closeAction('exit', false), 'quit'); // дефолт свежего store
  assert.equal(Pr.closeAction(undefined, false), 'quit');
  assert.equal(Pr.closeAction('tray', false), 'hide');
  assert.equal(Pr.closeAction('ask', false), 'ask');
  assert.equal(Pr.closeAction('ask', true), 'allow'); // уже выходим — не спрашивать повторно
  assert.equal(Pr.closeAction('bogus', false), 'quit');
});

test('ПВ9: диалог «Спрашивать» — выбор применяется, запоминание только по галочке', () => {
  assert.deepEqual(Pr.closeDialogOutcome(0, false, true), { action: 'tray', remember: null }); // Ф31: живой трей
  assert.deepEqual(Pr.closeDialogOutcome(0, true, true), { action: 'tray', remember: 'tray' });
  assert.deepEqual(Pr.closeDialogOutcome(1, false, true), { action: 'quit', remember: null });
  assert.deepEqual(Pr.closeDialogOutcome(1, true, true), { action: 'quit', remember: 'exit' });
  assert.deepEqual(Pr.closeDialogOutcome(2, true, true), { action: 'cancel', remember: null });
  // Ошибка диалога не прячет окно молча
  assert.ok(!main.includes('.catch(() => { mainWin.hide(); })'));
});
