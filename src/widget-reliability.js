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
  if (rowVisibleInView(rowId, currentView)) return currentView;
  if (rowId === 'battleDamage' || rowId === 'battleAssist' || rowId === 'battleBlocked')
    return 'session';
  return 'main';
}

function constructorHint() {
  return 'Строки показываются в видах «Основной», «Сессия», «Карьера» и «Сессия по танкам» — включённая строка видна на плашке и в превью выше, без данных честное «—». В видах «Минимум», «До боя» и «После боя» набор цифр фиксированный, конструктор их не меняет.';
}

// --- Intent-сторож клика ---
// Кнопки шапки, чьё действие обязано срабатывать всегда.
const HEADER_BUTTON_IDS = ['wCycle', 'wGear', 'wUpd', 'wCard', 'wSizeCycle', 'wFull', 'wResetSes'];
const INTENT_MAX_MS = 1500; // дольше — не клик, а удержание/drag

function createIntent(buttonId, x, y, at) {
  if (!HEADER_BUTTON_IDS.includes(buttonId)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(at)) return null;
  return { buttonId, x, y, at, clickFired: false };
}

function pointInRect(x, y, rect) {
  if (!rect) return false;
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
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
  if (up.at - intent.at > INTENT_MAX_MS) return 'cancel';
  if (up.button !== undefined && up.button !== 0) return 'cancel';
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
  if (event === 'mouseleave' || event === 'mouseout-null' || event === 'hidden') return false;
  if (event === 'blur') return !!pointerInside;
  return !!pointerInside;
}

// --- Диагностика неотзывчивости ---
// Счётчики живут в main (diagRuntime), рендерер шлёт события по IPC.
// lost — клик по кнопке без реакции и без самовосстановления (не должно
// случаться; если случилось — честный warn в диагностике).
function emptyClickStats() {
  return { recovered: 0, lost: 0, lastButton: '', lastReason: '', lastAt: 0 };
}

function noteClickEvent(stats, ev) {
  const s = stats && typeof stats === 'object' ? stats : emptyClickStats();
  if (!ev || typeof ev !== 'object') return s;
  if (ev.kind === 'recovered') s.recovered = (s.recovered || 0) + 1;
  else if (ev.kind === 'lost') s.lost = (s.lost || 0) + 1;
  else return s;
  s.lastButton = HEADER_BUTTON_IDS.includes(ev.buttonId) ? ev.buttonId : '';
  s.lastReason = typeof ev.reason === 'string' ? ev.reason.slice(0, 80) : '';
  s.lastAt = Number.isFinite(ev.at) ? ev.at : Date.now();
  return s;
}

function clickDiagText(stats) {
  if (!stats || (!stats.recovered && !stats.lost)) return '';
  const parts = [];
  if (stats.recovered) parts.push('кликов кнопок спасено самовосстановлением: ' + stats.recovered);
  if (stats.lost) parts.push('кликов без реакции: ' + stats.lost);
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

function effectiveWidgetView(manualView, autoView, settings) {
  if (autoView && autoSwitchAllowed(settings)) return autoView;
  return manualView || 'main';
}

// Одноразовая миграция существующего профиля: автопереключение вида
// выключается один раз (guard-флаг), выбранный вид не трогаем.
// Пользователь может включить обратно переключателем с честной
// подписью «Сам переключать вид до/после боя».
function migrateAutoPhase(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  if (s.widgetAutoPhaseMigrated228 === true) return { settings: s, migrated: false };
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
  autoSwitchAllowed,
  effectiveWidgetView,
  migrateAutoPhase,
};
