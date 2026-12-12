// ПН (2.2.8): надёжность кнопок виджета и видимость строк конструктора.
// Чистый модуль без Electron/DOM: рендерер зеркалит эти правила (sandbox,
// require недоступен), main использует счётчики диагностики. Тесты —
// tools/widget-reliability.test.cjs.
//
// Доказанные причины «кнопки то работают, то не реагируют» (харнесс xvfb,
// реальные mouse-события, 12 Dec 2026):
//  1) blur окна при неподвижном курсоре над кнопкой снимал w-hover ->
//     pointer-events:none, клик уходил в плашку (drag-регион) и съедался.
//  2) перерендер innerHTML между mousedown и mouseup (renderDirect по
//     таймеру совета/метки устаревания) заменял кнопку: click уходил
//     общему предку #app, обработчик кнопки не вызывался.
//  3) кнопки шапки плавали по Y вслед за высотой плашки (top:100%+34px):
//     отложенный рендер сдвига́л кнопку между прицелом и кликом.
// Лечение: делегирование на document + intent-сторож (mousedown намерение,
// mouseup в той же кнопке без click = самовосстановление действия),
// hover не снимается по blur, пока курсор внутри окна, фиксированная
// минимальная высота плашки. Каждый спасённый/потерянный клик — в
// диагностику (счётчики ниже), а не молча.

// --- Строки конструктора: где каждая реально показывается ---
// Универсальные виды: включённая строка обязана быть на плашке.
// Фиксированные виды (mini/pre/post): набор задан видом, конструктор их
// не меняет — это подписано в настройках, превью само переключается.
const ROW_IDS = [
  'winrate',
  'damage',
  'battles',
  'survival',
  'streak',
  'sessionBattles',
  'accuracy',
  'frags',
  'lifetime',
  'xp',
  'spotted',
  'battleDamage',
  'battleAssist',
  'battleBlocked',
];
const UNIVERSAL_VIEWS = ['main', 'session', 'career', 'tanks'];
const FIXED_VIEWS = ['mini', 'pre', 'post'];
const VIEW_LABELS = {
  main: 'Основной',
  session: 'Сессия',
  career: 'Карьера',
  mini: 'Минимум',
  tanks: 'Сессия по танкам',
  pre: 'До боя',
  post: 'После боя',
};
// В «Минимуме» конструктор управляет только этими двумя строками.
const MINI_ROW_IDS = ['winrate', 'damage'];

function rowVisibleInView(rowId, view) {
  if (!ROW_IDS.includes(rowId)) return false;
  if (UNIVERSAL_VIEWS.includes(view)) return true;
  if (view === 'mini') return MINI_ROW_IDS.includes(rowId);
  return false; // pre/post: фиксированный набор вида, строк конструктора нет
}

// Куда переключить превью настроек, чтобы включённая строка стала видна
// сразу: текущий вид уже показывает строку — не трогаем; иначе «Основной»
// (боевые счётчики последнего боя честнее видны в «Сессии»).
function previewViewForRow(rowId, currentView) {
  // ПАQ230: неизвестная строка вид не переключает — превью остаётся,
  // где было (мусорный id не повод прыгать в «Основной»).
  if (!ROW_IDS.includes(rowId)) {
    return UNIVERSAL_VIEWS.concat(FIXED_VIEWS).includes(currentView) ? currentView : 'main';
  }
  if (rowVisibleInView(rowId, currentView)) return currentView;
  if (rowId === 'battleDamage' || rowId === 'battleAssist' || rowId === 'battleBlocked')
    return 'session';
  return 'main';
}

function constructorHint() {
  return 'Строки показываются в видах «Основной», «Сессия», «Карьера» и «Сессия по танкам» — включённая строка видна на плашке и в превью выше, без данных честное «—». В видах «Минимум», «До боя» и «После боя» набор цифр фиксированный, конструктор их не меняет. При включённом tilt-free строки винрейта и серии скрыты даже в универсальных видах — в этом и смысл tilt-free.';
}

// --- Intent-сторож клика ---
// Кнопки шапки, чьё действие обязано срабатывать всегда.
// ПАQ230: ровно кнопки шапки рендерера (W_HEADER_IDS); wSizeCycle/
// wResetSes убраны из шапки (ПЧ) — фантомы в диагностике не нужны.
const HEADER_BUTTON_IDS = ['wCycle', 'wGear', 'wUpd', 'wCard', 'wFull'];
const INTENT_MAX_MS = 1500; // дольше — не клик, а удержание/drag

function createIntent(buttonId, x, y, at) {
  if (!HEADER_BUTTON_IDS.includes(buttonId)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(at)) return null;
  return { buttonId, x, y, at, clickFired: false };
}

function pointInRect(x, y, rect) {
  // ПВИД2-229: rect с Infinity/NaN или нулевой/перевёрнутый — не кнопка:
  // иначе любое отпускание засчитывалось «в кнопке».
  if (!rect || typeof rect !== 'object') return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const { left, top, right, bottom } = rect;
  if (![left, top, right, bottom].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return false;
  }
  if (!(right > left) || !(bottom > top)) return false;
  return x >= left && x <= right && y >= top && y <= bottom;
}

// Решение на mouseup. rect — текущая геометрия той же кнопки (после
// возможного перерендера кнопка новая, но на том же месте).
// 'fire-recovered' — click не пришёл, а намерение и отпускание в кнопке:
// действие выполняет сторож. 'cancel' — пользователь увёл курсор/передумал.
// 'already' — обычный click уже сработал, дубль не нужен.
function decideMouseUp(intent, up) {
  if (!intent || !up) return 'cancel';
  if (intent.clickFired) return 'already';
  if (!Number.isFinite(up.x) || !Number.isFinite(up.y) || !Number.isFinite(up.at)) return 'cancel';
  if (!Number.isFinite(intent.at) || !HEADER_BUTTON_IDS.includes(intent.buttonId)) return 'cancel';
  const heldMs = up.at - intent.at;
  // ПВИД2-229: mouseup раньше mousedown (отрицательная длительность) —
  // не клик, а битые часы/мусорное событие.
  if (heldMs < 0 || heldMs > INTENT_MAX_MS) return 'cancel';
  if (up.button !== undefined && up.button !== 0) return 'cancel';
  // ПАQ230: нажатие ВНЕ кнопки и отпускание внутри — не клик по кнопке.
  if (!pointInRect(intent.x, intent.y, up.rect)) return 'cancel';
  if (!pointInRect(up.x, up.y, up.rect)) return 'cancel';
  return 'fire-recovered';
}

// --- Hover: кнопки видны, пока курсор на виджете ---
// blur НЕ скрывает кнопки, если курсор всё ещё внутри окна: окно виджета
// нефокусируемое (focusable:false), фокус почти всегда у игры, и снятие
// hover по blur делало кнопки некликабельными при неподвижном курсоре.
// Скрывают только реальный уход курсора и скрытие окна.
function hoverAfter(event, pointerInside) {
  if (event === 'mouseenter' || event === 'mousemove' || event === 'mousedown') return true;
  // 'mouseout' сюда приходит только как уход в никуда (relatedTarget
  // == null, рендерер фильтрует переходы между детьми окна); при stale
  // pointerInside кнопки обязаны скрыться (ПВИД2-229).
  if (['mouseleave', 'mouseout', 'mouseout-null', 'hidden'].includes(event)) return false;
  // ПАQ230: строго — строка 'false' из синка не «курсор внутри», а
  // неизвестное событие (focus и пр.) кнопки не воскрешает.
  if (event === 'blur') return pointerInside === true;
  return false;
}

// --- Диагностика неотзывчивости ---
// Счётчики живут в main (diagRuntime), рендерер шлёт события по IPC.
// lost — клик по кнопке без реакции и без самовосстановления (не должно
// случаться; если случилось — честный warn в диагностике).
function emptyClickStats() {
  return { recovered: 0, lost: 0, lastButton: '', lastReason: '', lastAt: 0 };
}

// ПВИД2-229: счётчик из битого store — число, а не строка («5»+1="51")
// и не отрицательное; мусор = 0.
const CLICK_COUNT_MAX = 1000000; // ПАQ230: счётчик кликов не бывает 1e308
function cleanCount(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(CLICK_COUNT_MAX, Math.floor(n)) : 0;
}

function noteClickEvent(stats, ev) {
  const s = stats && typeof stats === 'object' ? stats : emptyClickStats();
  if (!ev || typeof ev !== 'object') return s;
  if (ev.kind !== 'recovered' && ev.kind !== 'lost') return s;
  s.recovered = cleanCount(s.recovered);
  s.lost = cleanCount(s.lost);
  s[ev.kind] = Math.min(CLICK_COUNT_MAX, s[ev.kind] + 1);
  s.lastButton = HEADER_BUTTON_IDS.includes(ev.buttonId) ? ev.buttonId : '';
  s.lastReason = typeof ev.reason === 'string' ? ev.reason.slice(0, 80) : '';
  // ПАQ230: время из будущего дальше суток — битые часы, честно «сейчас».
  const now = Date.now();
  s.lastAt = Number.isFinite(ev.at) && ev.at >= 0 && ev.at <= now + 86400000 ? ev.at : now;
  return s;
}

function clickDiagText(stats) {
  if (!stats || typeof stats !== 'object') return '';
  const recovered = cleanCount(stats.recovered);
  const lost = cleanCount(stats.lost);
  if (!recovered && !lost) return '';
  const parts = [];
  if (recovered) parts.push('кликов кнопок спасено самовосстановлением: ' + recovered);
  if (lost) parts.push('кликов без реакции: ' + lost);
  return parts.join('; ') + '.';
}

// --- Автопереключение вида (часть 3) ---
// Правило: виджет не меняет выбранный пользователем вид самовольно.
// Единственное автопереключение — «После боя» на 45 с — только при
// явно включённой опции widgetAutoPhase (дефолт ВЫКЛ). Автовид живёт
// только в памяти main и НЕ пишется в store: ручной вид переживает
// бой, перезапуск и ручное переключение во время автовида.
const AUTO_VIEW_MS = 45000;

function autoSwitchAllowed(settings) {
  return !!(settings && settings.widgetAutoPhase === true);
}

const WIDGET_VIEWS = ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];

function effectiveWidgetView(manualView, autoView, settings) {
  // ПВИД2-229: мусорный вид не проходит насквозь — авто игнорируется,
  // ручной падает в «Основной».
  const manual = WIDGET_VIEWS.includes(manualView) ? manualView : 'main';
  if (WIDGET_VIEWS.includes(autoView) && autoSwitchAllowed(settings)) return autoView;
  return manual;
}

// Одноразовая миграция существующего профиля: автопереключение вида
// выключается один раз (guard-флаг), выбранный вид не трогаем.
// Пользователь может включить обратно переключателем с честной
// подписью «Сам переключать вид до/после боя».
function migrateAutoPhase(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  // Guard строкой 'true' = уже мигрировано: повтор не выключает
  // включённое пользователем (урок 2.2.6, ПВИД2-229).
  // ПJ-МИГР230: единый migrationDone — true/'true'/1 (guard=1 из синка
  // не повод выключать включённое пользователем повторно).
  if (
    s.widgetAutoPhaseMigrated228 === true ||
    s.widgetAutoPhaseMigrated228 === 1 ||
    (typeof s.widgetAutoPhaseMigrated228 === 'string' &&
      ['true', '1'].includes(s.widgetAutoPhaseMigrated228.trim().toLowerCase()))
  ) {
    return { settings: s, migrated: false };
  }
  const out = Object.assign({}, s, {
    widgetAutoPhase: false,
    widgetAutoPhaseMigrated228: true,
  });
  return { settings: out, migrated: true, wasOn: s.widgetAutoPhase === true };
}

module.exports = {
  ROW_IDS,
  UNIVERSAL_VIEWS,
  FIXED_VIEWS,
  VIEW_LABELS,
  MINI_ROW_IDS,
  rowVisibleInView,
  previewViewForRow,
  constructorHint,
  HEADER_BUTTON_IDS,
  INTENT_MAX_MS,
  createIntent,
  pointInRect,
  decideMouseUp,
  hoverAfter,
  emptyClickStats,
  noteClickEvent,
  clickDiagText,
  AUTO_VIEW_MS,
  WIDGET_VIEWS,
  autoSwitchAllowed,
  effectiveWidgetView,
  migrateAutoPhase,
};
