// Пакет 4б (п.15–21): юнит-тесты чистых функций widget-extras.js и
// расширения hotkeys.js (вторая горячая клавиша, внутренний конфликт).
// Запуск: node tools/widget-extras.test.cjs
'use strict';
const assert = require('node:assert');
const X = require('../widget-extras.js');
const Hotkeys = require('../hotkeys.js');

let n = 0;
function ok(cond, msg) {
  n++;
  assert.ok(cond, msg);
}
function eq(a, b, msg) {
  n++;
  assert.deepStrictEqual(a, b, msg);
}

// --- п.16 snap: порог, края, углы, середина не трогается ---
const wa = { x: 0, y: 0, width: 1920, height: 1040 };
const sz = { width: 440, height: 48 };
eq(
  X.snapToWorkAreaEdges({ x: 20, y: 500 }, sz, wa),
  { x: 12, y: 500, snappedX: true, snappedY: false },
  'левый край в пороге',
);
eq(X.snapToWorkAreaEdges({ x: 29, y: 500 }, sz, wa).snappedX, false, 'за порогом 16 не снапит');
eq(X.snapToWorkAreaEdges({ x: 28, y: 500 }, sz, wa).x, 12, 'ровно порог снапит');
eq(
  X.snapToWorkAreaEdges({ x: 1460, y: 975 }, sz, wa),
  { x: 1468, y: 980, snappedX: true, snappedY: true },
  'правый нижний угол',
);
eq(
  X.snapToWorkAreaEdges({ x: 700, y: 500 }, sz, wa),
  { x: 700, y: 500, snappedX: false, snappedY: false },
  'середина экрана не трогается',
);
const wa2 = { x: 1920, y: -200, width: 2560, height: 1400 };
eq(
  X.snapToWorkAreaEdges({ x: 1935, y: -190 }, sz, wa2),
  { x: 1932, y: -188, snappedX: true, snappedY: true },
  'второй монитор со сдвигом',
);
eq(
  X.snapToWorkAreaEdges({ x: 12, y: 12 }, sz, wa),
  { x: 12, y: 12, snappedX: true, snappedY: true },
  'уже в углу — стабильно',
);

// --- п.17 цикл только включённых видов ---
eq(
  X.enabledWidgetViews({}),
  ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'],
  'дефолт — все виды',
);
eq(X.nextWidgetView('post', {}), 'main', 'цикл замыкается');
eq(
  X.nextWidgetView('main', { widgetShowSession: false }),
  'career',
  'сессия выключена галочкой — пропускается',
);
eq(
  X.nextWidgetView('mini', { widgetShowTank: false }),
  'pre',
  'танки выключены галочкой — пропускаются',
);
eq(
  X.nextWidgetView('main', {
    widgetViewsEnabled: {
      session: false,
      career: false,
      mini: false,
      tanks: false,
      pre: false,
      post: false,
    },
  }),
  'main',
  'все кроме основного выключены',
);
eq(X.normalizeViewsEnabled({ main: false }).main, false, 'основной отключается (ПВ п.8б)');
eq(X.nextWidgetView('unknown', {}), 'main', 'неизвестный текущий — с начала');

// --- п.15 приглушение ---
eq(X.hoverDimOpacity({}, {}), 1, 'дефолт выкл — полная яркость');
eq(
  X.hoverDimOpacity({ widgetHoverDim: true, widgetHoverDimLevel: 0.45 }, {}),
  1,
  'ПЧ: приглушение убрано, старое значение игнорируется',
);
eq(X.hoverDimOpacity({ widgetHoverDim: true }, { hover: true }), 1, 'наведение — полная');
eq(X.hoverDimOpacity({ widgetHoverDim: true }, { menuOpen: true }), 1, 'меню открыто — полная');
eq(
  X.hoverDimOpacity({ widgetHoverDim: true, widgetClickThrough: true }, {}),
  1,
  'сквозной режим — не дёргается',
);
eq(X.clampHoverDimLevel(0.1), 0.45, 'пол читаемости');
eq(X.clampHoverDimLevel(2), 0.9, 'потолок');
eq(X.clampHoverDimLevel('мусор'), 0.6, 'мусор — дефолт');

// --- п.18 цель дня ---
eq(
  X.dailyGoalView({ battles: 3 }, { targetBattles: 0, targetWinrate: 0 }),
  null,
  'нет цели — ничего',
);
eq(X.dailyGoalView({ battles: 7 }, { targetBattles: 10 }).label, '7/10', 'цель по боям');
eq(X.dailyGoalView({ battles: 12 }, { targetBattles: 10 }).pct, 100, 'перевыполнение клампится');
ok(X.dailyGoalView({ battles: 10 }, { targetBattles: 10 }).done, 'выполнена');
eq(
  X.dailyGoalView({ winrate: null }, { targetWinrate: 55 }).label,
  '—/55,00%', // формат процента с сотыми и запятой
  'винрейт без боёв — честное тире',
);
ok(
  X.dailyGoalView({ battles: 10, winrate: 60 }, { targetWinrate: 55 }).done,
  'цель по винрейту выполнена (FB14: нужны бои)',
);

// --- п.19 спарклайн ---
eq(
  X.sparklineData([{ win: true }, { win: false }]).winrate,
  50,
  'ПГ: 2 боя — уже линия, не молчание',
);
eq(X.sparklineData([]), null, 'нет боёв — не рисуется');
const five = X.sparklineData([true, true, false, true, false].map((win) => ({ win: win })));
eq(
  five.points.map((p) => p.winrate),
  [100, 100, 66.67, 75, 60],
  'накопленный винрейт по боям',
);
const many = X.sparklineData(Array.from({ length: 40 }, (_, i) => ({ win: i % 2 === 0 })));
eq(many.points.length, 30, 'последние 30 точек');
eq(many.points[29].n, 40, 'значения — от всей сессии, не от окна');
ok(
  X.sparklineSvg([true, false, true, false, true].map((win) => ({ win: win }))).svg.includes(
    'polyline',
  ),
  'svg строится',
);
ok(X.sparklineSvg([{ win: true }]).svg.includes('<circle'), 'ПГ: 1 бой — точка без линии');

// --- п.20 клик по цифре ---
eq(X.gotoViewFor('winrate', 'main', {}), 'session', 'винрейт → сессия');
eq(X.gotoViewFor('damage', 'main', {}), 'tanks', 'урон → сессия по танкам');
eq(X.gotoViewFor('battles', 'main', {}), 'session', 'бои → сессия');
eq(
  X.gotoViewFor('winrate', 'session', {}),
  'tanks',
  'уже в сессии — дальше танки, не мёртвый клик',
);
eq(
  X.gotoViewFor('damage', 'main', { widgetShowTank: false }),
  'session',
  'танки выключены — запасная сессия',
);
eq(X.gotoViewFor('accuracy', 'main', {}), 'career', 'LG13: точность → карьера, не мёртвый клик');
ok(X.isClickGesture({ x: 10, y: 10, t: 0 }, { x: 13, y: 12, t: 200 }), 'малый сдвиг — клик');
ok(!X.isClickGesture({ x: 10, y: 10, t: 0 }, { x: 40, y: 10, t: 200 }), 'большой сдвиг — drag');
ok(
  !X.isClickGesture({ x: 10, y: 10, t: 0 }, { x: 11, y: 10, t: 5000 }),
  'долгое удержание — не клик',
);

// --- п.21 текст статистики ---
const text = X.buildStatsText({
  nickname: 'Me',
  career: { totalBattles: 29209, winrate: 61.95, avgDamage: 1841 },
  session: { battles: 12, wins: 8, winrate: 66.67, avgDamage: 2500 },
  streak: { kind: 'W', n: 3 },
  goal: X.dailyGoalView({ battles: 7 }, { targetBattles: 10 }),
});
ok(
  /Карьера: 29\s209 боёв · винрейт 61,95% · ср\. урон 1\s841/.test(text),
  'карьера в тексте: ' + text,
);
ok(
  /Сессия: 12 боёв · 8 выигрышей · винрейт 66,67% · ср\. урон 2\s500/.test(text),
  'сессия в тексте',
);
ok(text.includes('Серия: 3 выигрыша подряд'), 'серия в тексте');
ok(text.includes('Цель дня: 7/10 (70,00%)'), 'цель в тексте с сотыми');
eq(X.buildStatsText({}), 'Blitz Stats', 'нет данных — честно только заголовок');
ok(
  X.buildStatsText({ session: { battles: 0 } }).includes('боёв ещё не было'),
  'пустая сессия честно',
);
// QC 16:39 22 Dec: числа владельца — обычные бои подписаны и при
// большем итоге всех режимов, на всех трёх языках копируемого текста.
const ownerCareer = { totalBattles: 39071, regularBattles: 29209, winrate: 61.95, avgDamage: 1841 };
ok(
  /Карьера: 29\s209 обычных боёв · винрейт 61,95% · ср\. урон 1\s841 · всего во всех режимах: 39\s071/.test(
    X.buildStatsText({ career: ownerCareer }, 'ru'),
  ),
  'ru: обычные бои не теряют подпись рядом с итогом',
);
ok(
  X.buildStatsText({ career: ownerCareer }, 'en').includes(
    'Career: 29,209 regular battles · winrate 61.95% · avg damage 1,841 · total in all modes: 39,071',
  ),
  'en: regular battles подписаны рядом с total',
);
ok(
  /Кар'єра: 29\s209 звичайних боїв · вінрейт 61,95% · сер\. шкода 1\s841 · усього в усіх режимах: 39\s071/.test(
    X.buildStatsText({ career: ownerCareer }, 'uk'),
  ),
  'uk: звичайні бої підписані поруч з підсумком',
);
ok(
  /29\s209 обычных боёв/.test(
    X.buildStatsText({ career: { ...ownerCareer, totalBattles: 29209 } }, 'ru'),
  ) &&
    !/обычных/.test(
      X.buildStatsText({ career: { totalBattles: 39071, winrate: 61.95, avgDamage: 1841 } }, 'ru'),
    ),
  'равный итог подписан, без regular подпись не выдумывается',
);

// --- п.17 горячие клавиши: вторая комбинация и внутренний конфликт ---
const defs = Hotkeys.defaultHotkeyDefs({}, { toggleWidget: () => {}, cycleWidgetView: () => {} });
eq(
  defs.map((d) => d.id + '=' + d.accelerator),
  ['toggle-widget=CommandOrControl+Shift+B', 'cycle-widget-view=CommandOrControl+Shift+V'],
  'дефолты двух клавиш, конфликта с Ctrl+Shift+B нет',
);
eq(
  Hotkeys.defaultHotkeyDefs(
    { widgetViewHotkey: '' },
    { toggleWidget: () => {}, cycleWidgetView: () => {} },
  ).length,
  1,
  'пустая клавиша вида — выключена',
);
function fakeShortcut() {
  const reg = new Set();
  return {
    reg: reg,
    isRegistered: (a) => reg.has(a),
    register: (a) => {
      if (reg.has(a)) return false;
      reg.add(a);
      return true;
    },
    unregister: (a) => reg.delete(a),
    unregisterAll: () => reg.clear(),
  };
}
const gs = fakeShortcut();
const dup = Hotkeys.registerHotkeys(
  gs,
  [
    { id: 'toggle-widget', accelerator: 'CommandOrControl+Shift+B', action: () => {} },
    { id: 'cycle-widget-view', accelerator: 'Ctrl+Shift+B', action: () => {} },
  ],
  { owned: ['CommandOrControl+Shift+B'] },
);
ok(dup['toggle-widget'].ok, 'первая регистрация жива');
eq(
  dup['cycle-widget-view'].reason,
  'conflict-internal',
  'одинаковая комбинация — честный внутренний конфликт',
);
ok(gs.isRegistered('CommandOrControl+Shift+B'), 'дубль не снял регистрацию первой клавиши');

// П23WR234 прогресс винрейтной цели дня десятыми, как попап и цель по боям.
eq(
  X.dailyGoalView({ battles: 100, wins: 55 }, { targetWinrate: 60 }).pct,
  91.7,
  '55/60 — 91,7 не 92',
);
eq(
  X.dailyGoalView({ battles: 1000, wins: 599 }, { targetWinrate: 60 }).pct,
  99.8,
  '59,9/60 — 99,8 не 99',
);
eq(
  X.dailyGoalView({ battles: 1000, wins: 1 }, { targetWinrate: 60 }).pct,
  0.2,
  'малый винрейт — не ноль',
);
eq(
  X.dailyGoalView({ battles: 100000, wins: 1 }, { targetWinrate: 60 }).pct,
  0.1,
  'нижняя граница 0,1',
);
eq(
  X.dailyGoalView({ battles: 1000, wins: 600 }, { targetWinrate: 60 }).pct,
  100,
  'цель закрыта — 100',
);

console.log('[WEXT-UNIT] PASS ' + n + '/' + n);
