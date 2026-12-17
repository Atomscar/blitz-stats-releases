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
const ROW_IDS = Object.freeze([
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
]);
// DG22-230: экспортируемые константы неизменяемы снаружи.
const UNIVERSAL_VIEWS = Object.freeze(['main', 'session', 'career', 'tanks']);
const FIXED_VIEWS = Object.freeze(['mini', 'pre', 'post']);
const VIEW_LABELS = Object.freeze({
  main: 'Основной',
  session: 'Сессия',
  career: 'Карьера',
  mini: 'Минимум',
  tanks: 'Сессия по танкам',
  pre: 'До боя',
  post: 'После боя',
});
// В «Минимуме» конструктор управляет только этими двумя строками.
const MINI_ROW_IDS = Object.freeze(['winrate', 'damage']);

// П29PU29-PU03: rowId синка (регистр/пробелы) — канонический id.
function canonRowId(rowId) {
  // biome-ignore format: лимит модуля 600
  return typeof rowId === 'string' ? ROW_IDS.find((id) => id.toLowerCase() === rowId.trim().toLowerCase()) || rowId : rowId;
}
function rowVisibleInView(rowId, view) {
  const v = typeof view === 'string' ? view.trim().toLowerCase() : view; // П29OP29-OP08 вид синка нормализуется
  rowId = canonRowId(rowId);
  if (!ROW_IDS.includes(rowId)) return false;
  if (UNIVERSAL_VIEWS.includes(v)) return true;
  if (v === 'mini') return MINI_ROW_IDS.includes(rowId);
  return false; // pre/post: фиксированный набор вида, строк конструктора нет
}

// Куда переключить превью настроек, чтобы включённая строка стала видна
// сразу: текущий вид уже показывает строку — не трогаем; иначе «Основной»
// (боевые счётчики последнего боя честнее видны в «Сессии»).
function previewViewForRow(rowId, currentViewRaw) {
  const currentView =
    typeof currentViewRaw === 'string' ? currentViewRaw.trim().toLowerCase() : currentViewRaw; // П29OP29-OP08
  rowId = canonRowId(rowId);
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
  return 'Строки показываются в видах «Основной», «Сессия», «Карьера» и «Сессия по танкам» — включённая строка видна на плашке и в превью выше, без данных честное «—». Вид «Минимум» показывает винрейт и урон из конструктора: выключенные строки убирают эти цифры. В видах «До боя» и «После боя» набор цифр фиксированный. При включённом tilt-free строки винрейта и серии скрыты даже в универсальных видах — в этом и смысл tilt-free.';
}

// --- Intent-сторож клика ---
// Кнопки шапки, чьё действие обязано срабатывать всегда.
// ПАQ230: ровно кнопки шапки рендерера (W_HEADER_IDS); wSizeCycle/
// wResetSes убраны из шапки (ПЧ) — фантомы в диагностике не нужны.
const HEADER_BUTTON_IDS = Object.freeze(['wCycle', 'wGear', 'wUpd', 'wCard', 'wFull', 'wClose']); // П24BJ-NC03: тот же список, что W_HEADER_IDS рендерера, включая закрытие в трей
const INTENT_MAX_MS = 1500; // дольше — не клик, а удержание/drag

function decimalGestureNum(v) {
  return typeof v === 'number'
    ? v
    : typeof v === 'bigint'
      ? v >= -9007199254740991n && v <= 9007199254740991n
        ? Number(v)
        : NaN
      : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
        ? Number(v.trim().replace(',', '.'))
        : NaN;
} /* DH2146D16-ZJE04 координаты/время/rect тем же десятичным каноном, что drag-жест */
function createIntent(buttonId, x, y, at, downRect) {
  if (!HEADER_BUTTON_IDS.includes(buttonId)) return null;
  x = decimalGestureNum(x);
  y = decimalGestureNum(y);
  at = decimalGestureNum(at);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(at)) return null;
  // ПBR3-230: rect кнопки на момент mousedown — кнопка может уехать
  // между down/up (высота плашки), намерение от этого не умирает.
  // FZ11-230: бросающий getter rect — rect отсутствует, не throw.
  const safeRectField = (k) => {
    try {
      return downRect[k];
    } catch {
      return undefined;
    }
  };
  const rawRect =
    downRect && typeof downRect === 'object'
      ? {
          left: decimalGestureNum(safeRectField('left')),
          top: decimalGestureNum(safeRectField('top')),
          right: decimalGestureNum(safeRectField('right')),
          bottom: decimalGestureNum(safeRectField('bottom')),
        }
      : null;
  // GO19-230: битый downRect ({}) — не геометрия: честно null,
  // decideMouseUp откатится к текущему rect кнопки.
  const rect = isValidRect(rawRect) ? rawRect : null;
  return { buttonId, x, y, at, clickFired: false, downRect: rect };
}

function isValidRect(rect) {
  if (!rect || typeof rect !== 'object') return false;
  let left, top, right, bottom;
  try {
    ({ left, top, right, bottom } = rect);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
  return (
    [left, top, right, bottom].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    right > left &&
    bottom > top
  );
}

function pointInRect(x, y, rect) {
  x = decimalGestureNum(x);
  y = decimalGestureNum(y); /* DH2146D16-ZJE04 */
  // ПВИД2-229: rect с Infinity/NaN или нулевой/перевёрнутый — не кнопка:
  // иначе любое отпускание засчитывалось «в кнопке».
  if (!rect || typeof rect !== 'object') return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  let left, top, right, bottom;
  try {
    ({ left, top, right, bottom } = rect);
  } catch {
    return false;
  }
  left = decimalGestureNum(left);
  top = decimalGestureNum(top);
  right = decimalGestureNum(right);
  bottom = decimalGestureNum(bottom);
  if (![left, top, right, bottom].every((v) => Number.isFinite(v))) {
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
  try {
    return decideMouseUpInner(intent, up);
  } catch (_e) {
    // IH21/IH22-230: бросающий getter intent/up — cancel, не throw.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return 'cancel';
  }
}
// JT-230: снимок rect одним чтением полей — меняющийся getter left
// не проходит валидацию одним значением, а проверку точки другим.
function snapRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const out = {
    left: decimalGestureNum(safeField(rect, 'left')),
    top: decimalGestureNum(safeField(rect, 'top')),
    right: decimalGestureNum(safeField(rect, 'right')),
    bottom: decimalGestureNum(safeField(rect, 'bottom')),
  }; /* DH2146D16-ZJE04 */
  return isValidRect(out) ? out : null;
}
function decideMouseUpInner(intent, up) {
  if (!intent || !up) return 'cancel';
  // DG20-230: clickFired 'false' из синка — click ещё не был, спасённый клик не теряется.
  // IH23/IH24-230: 1/'true' из синка — click уже был, второй fire-recovered не нужен.
  const cf = intent.clickFired;
  const intentAtRaw = intent.at;
  if (intent.at !== intentAtRaw) return 'cancel'; // IS07: меняющийся getter at — недоверие
  const intentAt = decimalGestureNum(intentAtRaw); /* DH2146D16-ZJE04 */
  const intentButton = intent.buttonId;
  const intentX = decimalGestureNum(intent.x);
  const intentY = decimalGestureNum(intent.y);
  const intentRect = intent.downRect;
  const upX = decimalGestureNum(up.x);
  const upY = decimalGestureNum(up.y);
  const upAt = decimalGestureNum(up.at);
  const upButton = up.button;
  const upRect = up.rect;
  if (
    [true, 1, 1n].includes(cf) || // П28LS28-LV05: bigint-форма уже сработавшего клика
    (typeof cf === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        cf.trim().toLowerCase(),
      ))
  )
    return 'already';
  if (!Number.isFinite(upX) || !Number.isFinite(upY) || !Number.isFinite(upAt)) return 'cancel';
  if (!Number.isFinite(intentAt) || !HEADER_BUTTON_IDS.includes(intentButton)) return 'cancel';
  const heldMs = upAt - intentAt; // IS07: снимок at один раз
  // ПВИД2-229: mouseup раньше mousedown (отрицательная длительность) —
  // не клик, а битые часы/мусорное событие.
  if (heldMs < 0 || heldMs > INTENT_MAX_MS) return 'cancel';
  if (upButton !== undefined && decimalGestureNum(upButton) !== 0)
    return 'cancel'; /* DH1806D16-ZGE03 + DH2146D16-ZJE04 кнопка ' 0 ' — левая */
  // ПАQ230: нажатие ВНЕ кнопки и отпускание внутри — не клик по кнопке.
  // ПBR3-230: down проверяется по downRect (кнопка могла сдвинуться).
  // GO19-230: невалидный downRect из синка — fallback к текущему.
  const upRectSnap = snapRect(upRect);
  const downRect = snapRect(intentRect) || upRectSnap;
  if (!pointInRect(intentX, intentY, downRect)) return 'cancel';
  if (!pointInRect(upX, upY, upRectSnap)) return 'cancel';
  return 'fire-recovered';
}

// --- Hover: кнопки видны, пока курсор на виджете ---
// blur НЕ скрывает кнопки, если курсор всё ещё внутри окна: окно виджета
// нефокусируемое (focusable:false), фокус почти всегда у игры, и снятие
// hover по blur делало кнопки некликабельными при неподвижном курсоре.
// Скрывают только реальный уход курсора и скрытие окна.
function hoverAfter(event, pointerInside) {
  event =
    typeof event === 'string'
      ? event.trim().toLowerCase()
      : event; /* DH2106D16-ZIP12 событие каноном enum */
  pointerInside =
    pointerInside === true ||
    pointerInside === 1 ||
    pointerInside === 1n ||
    (typeof pointerInside === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        pointerInside.trim().toLowerCase(),
      )); /* DH2106D16-ZIP12 состояние тем же словарём */
  if (
    [
      'mouseenter',
      'mousemove',
      'mousedown',
      'pointerenter',
      'pointermove',
      'pointerdown',
      'touchstart',
    ].includes(event)
  )
    return true; // ПBR3-230
  // 'mouseout' сюда приходит только как уход в никуда (relatedTarget
  // == null, рендерер фильтрует переходы между детьми окна); при stale
  // pointerInside кнопки обязаны скрыться (ПВИД2-229).
  // JQ13-230: pointer/touch аналоги ухода/отмены скрывают так же.
  if (
    [
      'mouseleave',
      'mouseout',
      'mouseout-null',
      'pointerleave',
      'pointerout',
      'pointercancel',
      'touchcancel',
      // П25CW-QR05: pointerup мыши и touchend сами hover не снимают
      // (паритет рендерера): касание прячет отдельным событием после
      // паузы 400 мс, иначе кнопки исчезали бы после каждого клика.
      'touch-hover-off',
      'hidden',
    ].includes(event)
  )
    return false;
  // GO20-230: blur/focus/mouseup и прочие неlisted события hover не
  // меняют: кнопки видны, пока курсор внутри (строка 'false' из
  // синка курсором внутри не считается — строго === true).
  return pointerInside; /* DH2106D16-ZIP12 */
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
  // LG23: bigint-счётчик из синка — то же число, не ноль.
  if (typeof v === 'bigint') return v > 0n ? Math.min(CLICK_COUNT_MAX, Number(v)) : 0;
  // GO24-230: строка счётчика — только десятичная запись: '0x10'
  // и '1e3' из битого store не превращаются в 16/1000.
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())
        ? Number(v.trim())
        : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(CLICK_COUNT_MAX, Math.floor(n)) : 0;
}

function safeField(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return undefined;
  }
}
// LG20/LG21: homoglyph-ключи (t+кириллическая о+ken) и кодированные
// формы (&#61;, %253D, tok%65n) нормализуем до scrub-цепочки, иначе
// значение секрета утекает в диагностику verbatim.
function normalizeReasonEncoding(text) {
  let out = text
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Math.min(0x10ffff, +d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&equals;/gi, '=');
  for (let pass = 0; pass < 2; pass++) {
    out = out.replace(/%([0-9a-f]{2})/gi, (m, h) => {
      const ch = String.fromCharCode(parseInt(h, 16));
      return /[A-Za-z0-9=_%-]/.test(ch) ? ch : m; // %25 -> % для второго прохода
    });
  }
  const homo = {
    '\u0430': 'a',
    '\u0435': 'e',
    '\u043e': 'o',
    '\u0440': 'p',
    '\u0441': 'c',
    '\u0443': 'y',
    '\u0445': 'x',
    '\u0456': 'i',
    '\u0458': 'j',
    '\u04bb': 'h',
    '\u03b1': 'a',
    '\u03b5': 'e',
    '\u03bf': 'o',
    '\u03c1': 'p',
    '\u03c4': 't',
    '\u03c5': 'u',
    '\u03c7': 'x',
  };
  return out.replace(/([^\s=:]{1,64})(\s*[:=])/g, (m, key, sep) => {
    const norm = [...key].map((ch) => homo[ch.toLowerCase()] || ch).join('');
    return /(token|secret|password|passwd|cookie|credential|session|auth|bearer|jwt|api[-_]?key|license[-_]?key|private[-_]?key|application_id|hwid|pwd|key)/i.test(
      norm,
    )
      ? norm + sep
      : m;
  });
}
function noteClickEvent(stats, ev) {
  // ПBR3-230: stats-массив из IPC/store — не объект счётчиков.
  const rawStats =
    stats && typeof stats === 'object' && !Array.isArray(stats) ? stats : emptyClickStats();
  // EH20/IH25-230: frozen/sealed/non-writable stats клонируем снимком —
  // счётчик не теряется молча на записи в read-only свойство.
  let statsExtensible = false;
  try {
    statsExtensible = Object.isExtensible(rawStats);
  } catch {
    statsExtensible = false; // JT-230: бросающий isExtensible — клон
  }
  const needsClone =
    !statsExtensible ||
    ['recovered', 'lost', 'lastButton', 'lastReason', 'lastAt'].some((k) => {
      try {
        const d = Object.getOwnPropertyDescriptor(rawStats, k);
        return d && (d.writable === false || d.get !== undefined || d.set !== undefined); // IS08/09 accessor
      } catch (_e) {
        return true;
      }
    });
  // JT-230: клон frozen stats сохраняет и extra-поля, не только
  // известные счётчики (как миграция IS30).
  const cloneStats = () => {
    const out = {};
    let keys = [];
    try {
      keys = [...Object.getOwnPropertyNames(rawStats), ...Object.getOwnPropertySymbols(rawStats)];
    } catch {
      keys = [];
    }
    for (const k of keys) {
      if (k === '__proto__') continue;
      let desc;
      try {
        desc = Object.getOwnPropertyDescriptor(rawStats, k);
      } catch {
        continue;
      }
      const v = safeField(rawStats, k);
      if (v === undefined && !(desc && 'value' in desc)) continue;
      try {
        Object.defineProperty(out, k, {
          value: v,
          enumerable: !!desc?.enumerable,
          writable: true,
          configurable: true,
        });
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    for (const k of ['recovered', 'lost', 'lastButton', 'lastReason', 'lastAt'])
      if (!(k in out)) out[k] = safeField(rawStats, k);
    return out;
  };
  const s = needsClone ? cloneStats() : rawStats;
  if (!ev || typeof ev !== 'object') return s;
  // IH26-230: снимок полей события — бросающий getter не роняет счётчик.
  const evKind = safeField(ev, 'kind');
  const evButtonId = safeField(ev, 'buttonId');
  const evReason = safeField(ev, 'reason');
  const evAt = safeField(ev, 'at');
  if (evKind !== 'recovered' && evKind !== 'lost') return s;
  s.recovered = cleanCount(s.recovered);
  s.lost = cleanCount(s.lost);
  s[evKind] = Math.min(CLICK_COUNT_MAX, s[evKind] + 1);
  s.lastButton = HEADER_BUTTON_IDS.includes(evButtonId) ? evButtonId : '';
  // ПBR3-230: reason из IPC чистится от секрет-форм перед логом.
  s.lastReason =
    typeof evReason === 'string'
      ? // DG21-230: перевод строки в reason — подделка строки лога
        // ([BOOT] forged); reason всегда одна строка.
        // JT-230: экранированный JSON (\"token\":\"...\") — те же
        // кавычки для scrub, значение не утекает в лог.
        [...normalizeReasonEncoding(evReason.slice(0, 1024)).replace(/\\(["'])/g, '$1')]
          .map((ch) => {
            const code = ch.codePointAt(0);
            // GO21-230: bidi override/isolate и прочие Cf — подделка
            // строки лога, как и перевод строки.
            return code < 32 ||
              (code >= 0x7f && code <= 0x9f) ||
              code === 0x2028 ||
              code === 0x2029 ||
              /\p{Cf}/u.test(ch) ||
              (code >= 0xd800 && code <= 0xdfff)
              ? ' '
              : ch;
          })
          .join('')
          // EH19-230: также форма 'token <значение>' без := и pwd/passwd.
          // FB09: JSON-форма {"token":"..."} — кавычки вокруг ключа/значения.
          // FZ01-230: authorization: Bearer/Basic <значение> целиком.
          .replace(
            /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
            '$1=[скрыто]',
          ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
          .replace(
            /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
            '[скрыто: ключ]',
          ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
          .replace(
            /\bauthorization\b["']?(?:\s*[:=]\s*|\s+-\s+|\s+is\s+)["']?(?:bearer|basic|digest|token)?\s*["']?[^\s&"',}]+/gi,
            'authorization=[скрыто]',
          )
          // FZ03-230: цитированное значение с пробелами целиком.
          .replace(
            /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*[:=]|\s+-|\s+is\b|\s))(?:[A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|cookie|credential|session|auth|bearer|jwt|private[_-]?key|api[_-]?key|license[_-]?key)[A-Za-z0-9_-]{0,64}|application_id|auth|session|phpsessid|jsessionid|sessid|jwt|hwid|pwd|key)\b["']?(?:\s*[:=]\s*|\s+-\s+|\s+is\s+)")[^"]*(")/gi,
            '$1[скрыто]$2',
          )
          .replace(
            /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*[:=]|\s+-|\s+is\b|\s))(?:[A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|cookie|credential|session|auth|bearer|jwt|private[_-]?key|api[_-]?key|license[_-]?key)[A-Za-z0-9_-]{0,64}|application_id|auth|session|phpsessid|jsessionid|sessid|jwt|hwid|pwd|key)\b["']?(?:\s*[:=]\s*|\s+-\s+|\s+is\s+)')[^']*(')/gi,
            '$1[скрыто]$2',
          )
          // JQ09-230: sessionid/PHPSESSID — тоже секрет-ключи.
          // FZ02-230: составные ключи; FZ03: хвост после запятой — часть
          // значения, а не свободный текст (запятая не разделитель).
          .replace(
            /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*[:=]|\s+-|\s+is\b|\s))(?:[A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|cookie|credential|session|auth|bearer|jwt|private[_-]?key|api[_-]?key|license[_-]?key)[A-Za-z0-9_-]{0,64}|application_id|auth|session|phpsessid|jsessionid|sessid|jwt|hwid|pwd|key)\b["']?(?:\s*[:=]\s*|\s+-\s+|\s+is\s+)["']?)[^\s&"'}]+/gi,
            '$1[скрыто]',
          )
          .replace(
            /\b(?!(?:author|token[_-]?count|hotkey)\s)([A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|cookie|credential|session|auth|bearer|jwt|private[_-]?key|api[_-]?key|license[_-]?key)[A-Za-z0-9_-]{0,64}|application_id|auth|session|phpsessid|jsessionid|sessid|jwt|hwid|pwd|authorization|key)(\s+)[^\s&"']+/gi, // KX23-230
            '$1$2[скрыто]',
          )
          .replace(/\b(?:bearer|basic)(?:\s*[:=]\s*|\s+)[^\s"']+/gi, '[скрыто]')
          .replace(
            /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey)%3[da])([A-Za-z0-9_-]{0,64}(?:token|secret|password|session|cookie|bearer|jwt|auth|api[_-]?key)[A-Za-z0-9_-]{0,64}|application_id|auth|phpsessid|jsessionid|sessid|key)%3[da][^\s&"']+/gi,
            '$1%3D[скрыто]',
          )
          // GO22-230: русские ключи секретов (\b с кириллицей не работает).
          .replace(
            /((?:пароль|пароля|секрет|токен|ключ|авторизация|hasło|haslo|passwort)\s*[:=]\s*["']?)[^\s&"'}]+/giu,
            '$1[скрыто]',
          )
          .replace(/((?:пароль|секрет|токен|ключ)\s+)\S+/giu, '$1[скрыто]')
          .slice(0, 80)
      : '';
  // ПАQ230: время из будущего дальше суток — битые часы, честно «сейчас».
  const now = Date.now();
  s.lastAt = Number.isFinite(evAt) && evAt >= 0 && evAt <= now + 86400000 ? evAt : now;
  return s;
}

function clickDiagText(stats) {
  if (!stats || typeof stats !== 'object') return '';
  const recovered = cleanCount(safeField(stats, 'recovered')); // IH27-230
  const lost = cleanCount(safeField(stats, 'lost'));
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
function autoPhaseOn(v) {
  // GO23-230: 'true'/1n из синка — включено
  // biome-ignore format: компактно (лимит строк модуля)
  return (
    v === true ||
    v === 1 || v === 1n ||
    (typeof v === 'string' && ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(v.trim().toLowerCase())) // ПDH1746D15-NR01 словарь KP08
  );
}
function autoSwitchAllowed(settings) {
  try {
    return !!(settings && autoPhaseOn(settings.widgetAutoPhase));
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
const WIDGET_VIEWS = Object.freeze(['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post']);
function effectiveWidgetView(manualView, autoView, settings) {
  // П25BY-OC03: выключенный вид не эффективен (ручной и авто); включённые — ядро.
  // biome-ignore format: компактно (лимит строк модуля)
  const enabled = (() => { try { return require('./widget-extras-core230.js').enabledWidgetViews(settings); } catch (e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); return ['main']; } })();
  const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v); // П28JY-KJ04 формы синка
  const manual = enabled.includes(norm(manualView)) ? norm(manualView) : enabled[0];
  if (enabled.includes(norm(autoView)) && autoSwitchAllowed(settings)) return norm(autoView);
  return manual;
}

// Одноразовая миграция существующего профиля: автопереключение вида
// выключается один раз (guard-флаг), выбранный вид не трогаем.
// Пользователь может включить обратно переключателем с честной
// подписью «Сам переключать вид до/после боя».
function migrateAutoPhase(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  // IH28-230: бросающий getter guard/настройки не роняет миграцию.
  const guard = safeField(s, 'widgetAutoPhaseMigrated228');
  if (
    !(
      guard == null ||
      guard === false ||
      guard === 0 ||
      guard === 0n ||
      (typeof guard === 'string' &&
        ['', 'false', '0', 'no', 'n', 'off', 'нет', 'не', 'выкл', 'выключено', 'disabled'].includes(
          guard.trim().toLowerCase(),
        ))
    )
  ) {
    return { settings: s, migrated: false };
  }
  const out = {};
  // IS30-230: non-enumerable/Symbol ключи не теряются при миграции.
  let keys = [];
  try {
    keys = [...Object.getOwnPropertyNames(s), ...Object.getOwnPropertySymbols(s)];
  } catch (_e) {
    keys = [];
  }
  for (const k of keys) {
    if (k === '__proto__' || k === 'widgetAutoPhase' || k === 'widgetAutoPhaseMigrated228')
      continue;
    let desc;
    try {
      desc = Object.getOwnPropertyDescriptor(s, k);
    } catch (_e) {
      continue;
    }
    const v = safeField(s, k);
    if (v === undefined && !(desc && 'value' in desc)) continue;
    try {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: !!desc?.enumerable,
        writable: true,
        configurable: true,
      });
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  const wasOn = autoPhaseOn(safeField(s, 'widgetAutoPhase'));
  out.widgetAutoPhase = false;
  out.widgetAutoPhaseMigrated228 = true;
  return { settings: out, migrated: true, wasOn: wasOn };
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
