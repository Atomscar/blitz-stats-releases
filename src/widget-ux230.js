// widget-ux230.js — UX виджета после факта владельца 13 Dec 2026 («Я не могу ничего сделать»: крошечный виджет, микроскопические кнопки, сквозной клик блокировал управление). Чистые
// правила, без Electron: минимальный читаемый масштаб, крупные цели клика, зоны click-through, честные N/A-метрики, кламп в экран, сброс. Масштаб виджета — zoom рендерера; DIP-размер =
// CSS-px * масштаб, физический пиксель = DIP * DPI-фактор Windows (1 / 1.25 / 1.5 / 2).

// П28MK28-MK05: бросающий геттер входа чистой геометрии — честный
// фолбэк, не исключение (как safeGet соседних модулей виджета).
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
const MIN_SCALE = 0.9; // ниже цифры и кнопки нечитаемы (было 0.5)
const MAX_SCALE = 2;
const BUTTON_CSS_PX = 36; // 36 * 0.9 = 32.4 DIP даже на минимуме
const MIN_BUTTON_DIP = 32;
const BASE_VAL_PX = 22; // цифра статистики
const BASE_LAB_PX = 13; // подпись метрики
const MANY_VAL_PX = 14; // много строк: всё равно читаемо
const MANY_LAB_PX = 12;
const WINDOW_W = 480;
const WINDOW_H = 256;
// П26DY-TN06: реальные масштабы Windows, включая 175/225/250/300/350/400.
const DPI_FACTORS = Object.freeze([1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4]);
// П25CW-QR03: строка — только десятичная запись (канон IS23): '0x2'/'0b1'/'1e0' из синка не масштаб и не непрозрачность.
// biome-ignore format: компактно (лимит строк модуля)
function decimalWidgetNum(v) { return typeof v === 'number' ? v : typeof v === 'bigint' ? (v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : NaN) : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN; } /* DH1806D16-ZGE01 запятая как main-core, hex/экспонента не число */ /* ПDH0806D16-ZA05 bigint синка — то же число в безопасном диапазоне, огромный — честный NaN */
function canonDisplayId(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v === 0 ? 0 : v) : null;
  if (typeof v !== 'string') return String(v);
  const t = v.trim();
  const m = /^([+-]?\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
  if (m) {
    try {
      return BigInt(m[1]).toString();
    } catch {
      return t;
    }
  }
  return t;
} // П29OP29-OP07 '01'===1 один монитор
function clampScale(v) {
  const n = decimalWidgetNum(v);
  if (!Number.isFinite(n) || n <= 0)
    return 1; /* ПDH2346D16-ZKP08 масштаб 0/отрицательный — нейтральный 1, не пол 90% */
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(n * 100) / 100 /* П25CL-PN01 */));
}

// Эффективные размеры при масштабе пользователя и DPI Windows. Читаемость меряем в DIP (логических px): DPI Windows только добавляет физических пикселей, текст не мельче.
function effectiveSizes(scale, dpi) {
  const s = clampScale(scale);
  // П26DY-TN06: пользовательский масштаб Windows (100–500%) — как есть,
  // мусор/вне диапазона — честный откат к 1, а не молчаливый DPI 1 при 175%.
  const dpiNum = decimalWidgetNum(dpi);
  const d =
    Number.isFinite(dpiNum) && dpiNum >= 0.75 && dpiNum <= 5 ? Math.round(dpiNum * 100) / 100 : 1;
  return {
    scale: s,
    dpi: d,
    windowDip: { w: Math.ceil(WINDOW_W * s), h: Math.ceil(WINDOW_H * s) },
    buttonDip: BUTTON_CSS_PX * s,
    buttonPhys: BUTTON_CSS_PX * s * d,
    valDip: BASE_VAL_PX * s,
    labDip: BASE_LAB_PX * s,
    manyValDip: MANY_VAL_PX * s,
    manyLabDip: MANY_LAB_PX * s,
  };
}

function readableAt(scale, dpi) {
  const e = effectiveSizes(scale, dpi);
  return (
    e.buttonDip >= MIN_BUTTON_DIP &&
    e.valDip >= 18 &&
    e.labDip >= 11 &&
    e.manyValDip >= 12 &&
    e.manyLabDip >= 10.5 &&
    e.windowDip.w >= 432
  );
}

// П24X-230: зоны, жест и детектор перетаскивания — widget-drag230.js,
// реэкспорт в module.exports ниже сохраняет API родителя.
const WidgetDrag = require('./widget-drag230.js');
const {
  stripLiveCode,
  cssEffectiveDecl,
} = require('./widget-audit-core230.js'); /* DH1806D16-ZGE04 */
const INTERACTIVE_SELECTORS = WidgetDrag.INTERACTIVE_SELECTORS;
const ignoreMouseForZone = WidgetDrag.ignoreMouseForZone;
const flagOn = WidgetDrag.flagOn; // ПDH1649D15-NC07/NC08 единый флаг по значению

// Честная метрика: нет данных — строки нет, а не «N/A» спам.
// 0 — настоящее значение (ГП 0% при простое честен), не прячем.
function metricVisible(v) {
  if (v == null) return false;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') {
    const t = v.trim().replace(/%+$/, '').trim(); // П28OM28DH-OM04 суффикс % пустую метрику не оживляет
    return (
      /\d/.test(t) &&
      !/^(n\/a|na|—|–|−+|-+|\+|\.{2,}|…+|null|undefined|nan|[+-]?infinity)$/i.test(t)
    ); /* DH1846D16-ZGU01 видимость только при цифре: «.%», «%,», «∞» без цифр — пустой маркер */ /* DH1806D16-ZGE05 плюс и многоточие без цифр — пустой маркер */ /* DH1726D16-ZFT03 типографский минус и среднее тире — пустые маркеры */
  }
  return false;
}

function visibleMetrics(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((m) => m && typeof m === 'object' && metricVisible(safeGet(m, 'value')));
}

// Виджет не уезжает за экран: позиция клампится в workArea целиком,
// окно шире экрана прижимается левым/верхним краем (достижимо).
function clampPosToWorkArea(pos, size, wa) {
  // П28LD28-LD07: workArea/размер ограничены пределом 200000, как snap (FZ08): астрономическая workArea — не экран.
  const num = (v, fb) => {
    const n = decimalWidgetNum(v);
    return Number.isFinite(n) && Math.abs(n) <= 200000 ? n : fb;
  }; // ПDH1649D15-NC01 числовые строки синка
  const dim = (o, a, b, fb) => {
    const v = num(safeGet(o, a), NaN);
    return Number.isFinite(v) ? v : num(safeGet(o, b), fb);
  }; /* DH2146D16-ZJE02 единый словарь w/width и h/height */
  const w = Math.max(0, dim(size, 'w', 'width', WINDOW_W));
  const h = Math.max(0, dim(size, 'h', 'height', WINDOW_H));
  const ax = num(safeGet(wa, 'x'), 0);
  const ay = num(safeGet(wa, 'y'), 0);
  const aw = Math.max(0, dim(wa, 'width', 'w', 1920));
  const ah = Math.max(0, dim(wa, 'height', 'h', 1040));
  const x = Math.max(ax, Math.min(ax + Math.max(0, aw - w), num(safeGet(pos, 'x'), ax + 12)));
  const y = Math.max(ay, Math.min(ay + Math.max(0, ah - h), num(safeGet(pos, 'y'), ay + 12)));
  const bound = (v) => Math.max(-200000, Math.min(200000, Math.round(v)));
  return { x: bound(x), y: bound(y) };
}

// Сброс позиции и размера: масштаб 100%, правый верхний угол, сквозной режим выкл (иначе сброс не спасает из ловушки), остальные настройки пользователя не трогаем.
function resetPositionSize(settings, wa, contentW) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const size = effectiveSizes(1, 1).windowDip;
  // ПDH1649D15-NC06: размер workArea ограничен 200000, смещение монитора сохраняется как есть (правый верхний угол именно того монитора); числовые строки — как NC01.
  const axN = decimalWidgetNum(safeGet(wa, 'x'));
  const ayN = decimalWidgetNum(safeGet(wa, 'y'));
  const awRaw = decimalWidgetNum(safeGet(wa, 'width'));
  const ahRaw = decimalWidgetNum(safeGet(wa, 'height'));
  const awN = Number.isFinite(awRaw) ? awRaw : decimalWidgetNum(safeGet(wa, 'w'));
  const ahN = Number.isFinite(ahRaw)
    ? ahRaw
    : decimalWidgetNum(safeGet(wa, 'h')); /* DH2146D16-ZJE02 */
  const ax = Number.isFinite(axN) ? axN : 0;
  const ay = Number.isFinite(ayN) ? ayN : 0;
  const aw = Number.isFinite(awN) && awN > 0 && awN <= 200000 ? awN : 1920;
  const ah = Number.isFinite(ahN) && ahN > 0 && ahN <= 200000 ? ahN : 1040;
  // П23AQ-DK06: позиция — от фактической ширины контента (много метрик шире базовых 480); ширина неизвестна вызывающему — консервативный запас широкого контента, иначе правый край
  // уезжает за экран.
  const cwN = decimalWidgetNum(contentW);
  const knownW = Number.isFinite(cwN) && cwN > 0 && cwN <= 200000 ? Math.ceil(cwN) : 700;
  const reserveW = Math.max(size.w, knownW);
  const boundPos = (v) => Math.max(-200000, Math.min(200000, Math.round(v))); // П29OP29-OP06 астрономическое смещение капится, как clampPosToWorkArea
  const pos = {
    x: boundPos(Math.max(ax, Math.min(ax + Math.max(0, aw - reserveW), ax + aw - reserveW - 12))),
    y: boundPos(Math.max(ay, Math.min(ay + Math.max(0, ah - size.h), ay + 12))),
  };
  const out = {}; /* DH2106D16-ZIP03 снимок всех own-ключей: Symbol и non-enumerable не теряются */
  let sKeys = [];
  try {
    sKeys = Reflect.ownKeys(s);
  } catch {
    sKeys = [];
  }
  for (const k of sKeys) {
    if (k === '__proto__') continue;
    let desc = null;
    try {
      desc = Object.getOwnPropertyDescriptor(s, k);
    } catch {
      desc = null;
    }
    try {
      Object.defineProperty(out, k, {
        value: safeGet(s, k),
        enumerable: desc ? desc.enumerable : true,
        writable: true,
        configurable: true,
      });
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* DH2106D16-ZIP03 битый дескриптор не роняет сброс */
    }
  }
  Object.assign(out, {
    widgetScale: 1,
    widgetClickThrough: false,
    widgetLocked: false,
    widgetDocked: false,
    widgetGridCell: null,
  });
  /* ПDH0406D16-UQ08: спасение возвращает видимость при нулевой непрозрачности. */
  const opN = decimalWidgetNum(out.widgetOpacity);
  out.widgetOpacity =
    Number.isFinite(opN) && opN > 0 && opN <= 1
      ? opN
      : 0.92; /* ПDH0806D16-ZA03 строковая непрозрачность синка сохраняется сбросом, нулевая/битая спасается */
  const opSN = decimalWidgetNum(out.widgetStatsOpacity);
  out.widgetStatsOpacity =
    Number.isFinite(opSN) && opSN > 0 && opSN <= 1 ? opSN : 1; /* ПDH0806D16-ZA03 */
  return { settings: out, pos };
}

// Модель меню трея (порядок и состав): левый клик — развернуть
// главное окно, правый — это меню. Выход и сброс всегда есть.
function trayMenuModel(widgetVisible) {
  return [
    'show',
    flagOn(widgetVisible) ? 'hideWidget' : 'widget', // ПDH1649D15-NC08 'false' — скрыт
    'resetWidget',
    'widgetSettings', // П24Z-230: трей ведёт в настройки виджета всегда
    'refresh',
    'nextView',
    'nextDisplay',
    'tiltFree',
    'autostart',
    'closeWindow',
    'checkUpdates',
    'quit',
  ];
}

// Фронт L фазы 23: дословно из main.js (main не растёт сверх ratchet).
// ПВ п.7: плотность раскладки производна от единственного масштаба.
function derivedSizeName(clampedScale) {
  const sc =
    clampScale(
      clampedScale,
    ); /* DH2106D16-ZIP04 отсутствие/мусор — medium, запятая — тот же масштаб */
  // DH1126-FM02: пол масштаба 0,9 — compact достижим на минимуме.
  return sc <= 0.9 ? 'compact' : sc >= 1.2 ? 'wide' : 'medium';
}
function opacityValue(settings) {
  const v = safeGet(settings, 'widgetOpacity');
  // П24BJ-NC01: числовая строка из синка — выбор пользователя, не 0.92.
  const n = decimalWidgetNum(v); // П25CW-QR03
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.92;
}
// p.15: explicit monitor choice (widgetDisplay = display id as string);
// '' = the display the widget is currently on, else primary.
function displayWorkArea(deps) {
  // П28MK28-MK06: узкие guard-ы по шагам — бросающий widgetDisplay или
  // битая запись дисплея не подменяют реальные дисплеи выдуманной
  // областью; catch-фолбэк 1920x1040 только когда дисплеев нет вовсе.
  const d = deps && typeof deps === 'object' ? deps : {};
  const screen = safeGet(d, 'screen');
  const settings = safeGet(d, 'settings');
  const widgetWin = safeGet(d, 'widgetWin');
  const note = (e) => {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  };
  const waOf = (disp) => {
    // ПDH1649D15-NC06: размер >200000 — не экран; NC01: числовые строки нормализуются
    const wa = safeGet(disp, 'workArea');
    const raw = [
      safeGet(wa, 'x'),
      safeGet(wa, 'y'),
      safeGet(wa, 'width') ?? safeGet(wa, 'w'),
      safeGet(wa, 'height') ?? safeGet(wa, 'h'),
    ]; /* DH2146D16-ZJE02 */
    const vals = raw.map((v) => decimalWidgetNum(v));
    if (
      !(
        vals.every(Number.isFinite) &&
        Math.abs(vals[0]) <= 200000 &&
        Math.abs(vals[1]) <= 200000 &&
        vals[2] > 0 &&
        vals[2] <= 200000 &&
        vals[3] > 0 &&
        vals[3] <= 200000
      )
    )
      return null; /* DH2239D16-ZJW03 смещение капится как размер */
    return raw.every((v) => typeof v === 'number') &&
      typeof safeGet(wa, 'width') === 'number' &&
      typeof safeGet(wa, 'height') === 'number'
      ? wa
      : {
          x: vals[0],
          y: vals[1],
          width: vals[2],
          height: vals[3],
        }; /* DH2239D16-ZJW04 w/h нормализуются в width/height, числовая область — тот же объект (JG-05) */
  };
  let displays = [];
  try {
    const all = screen.getAllDisplays();
    if (Array.isArray(all)) displays = all;
  } catch (e) {
    note(e);
  }
  const prefRaw = safeGet(settings, 'widgetDisplay');
  const pref = typeof prefRaw === 'string' ? prefRaw.trim() : prefRaw;
  // ПDH0246D16-TW02: actualFirst — workArea фактического монитора окна
  // (snap/высота/размер), предпочитаемый только фолбэк; без флага прежняя
  // семантика явных переездов (сброс/сетка на выбранный монитор).
  const actualFirst = flagOn(safeGet(d, 'actualFirst')); /* DH2026D16-ZII09 флаг по значению */
  const prefWorkArea = () => {
    if (pref == null || pref === '') return null; // П28JG-ZQ03 id 0
    for (const disp of displays) {
      const id = safeGet(disp, 'id');
      if (id != null && canonDisplayId(id) === canonDisplayId(pref) && waOf(disp))
        return waOf(disp); // П29OP29-OP07
    }
    return null;
  };
  if (!actualFirst) {
    const pw = prefWorkArea();
    if (pw) return pw;
  }
  try {
    if (widgetWin && !widgetWin.isDestroyed()) {
      const b = widgetWin.getBounds();
      const bx = decimalWidgetNum(safeGet(b, 'x'));
      const by = decimalWidgetNum(safeGet(b, 'y'));
      const bw0 = decimalWidgetNum(safeGet(b, 'width'));
      const bh0 = decimalWidgetNum(safeGet(b, 'height'));
      const bw = Number.isFinite(bw0) ? bw0 : decimalWidgetNum(safeGet(b, 'w'));
      const bh = Number.isFinite(bh0)
        ? bh0
        : decimalWidgetNum(safeGet(b, 'h')); /* DH2239D16-ZJW04 */
      if ([bx, by, bw, bh].every(Number.isFinite)) {
        // П23S-BC06: дисплей — по ЦЕНТРУ окна; центр в дыре — макс. пересечение.
        const cx = bx + bw / 2;
        const cy = by + bh / 2;
        let found = null;
        let bestArea = 0;
        for (const disp of displays) {
          const bd = safeGet(disp, 'bounds');
          const gx = decimalWidgetNum(safeGet(bd, 'x'));
          const gy = decimalWidgetNum(safeGet(bd, 'y'));
          const gw0 = decimalWidgetNum(safeGet(bd, 'width'));
          const gh0 = decimalWidgetNum(safeGet(bd, 'height'));
          const gw = Number.isFinite(gw0) ? gw0 : decimalWidgetNum(safeGet(bd, 'w'));
          const gh = Number.isFinite(gh0)
            ? gh0
            : decimalWidgetNum(safeGet(bd, 'h')); /* DH2239D16-ZJW04 bounds w/h — тот же монитор */
          if (
            ![gx, gy, gw, gh].every(Number.isFinite) ||
            Math.abs(gx) > 200000 ||
            Math.abs(gy) > 200000 ||
            gw <= 0 ||
            gw > 200000 ||
            gh <= 0 ||
            gh > 200000
          )
            continue;
          if (cx >= gx && cx < gx + gw && cy >= gy && cy < gy + gh) {
            found = disp;
            break;
          }
          const ix = Math.max(0, Math.min(bx + bw, gx + gw) - Math.max(bx, gx));
          const iy = Math.max(0, Math.min(by + bh, gy + gh) - Math.max(by, gy));
          if (ix * iy > bestArea) {
            bestArea = ix * iy;
            found = disp;
          }
        }
        if (found && waOf(found)) return waOf(found);
      }
    }
  } catch (e) {
    note(e);
  }
  if (actualFirst) {
    const pw = prefWorkArea();
    if (pw) return pw;
  }
  try {
    const prim = screen.getPrimaryDisplay();
    if (waOf(prim)) return waOf(prim);
  } catch (e) {
    note(e);
  }
  for (const disp of displays) if (waOf(disp)) return waOf(disp);
  return { x: 0, y: 0, width: 1920, height: 1040 };
}

// П23S-BC02/BC03/BC04/BC08: спасение окон при отключении монитора/ смене DPI. Развёрнутое окно не трогаем (ОС переразвернёт сама), свёрнутому правим только normal bounds без показа,
// минимумы пересчитываем от текущей workArea до клампа, докламповая геометрия главного окна запоминается в state и восстанавливается при возврате монитора, тост ужимается под workArea
// (toastPos уже с размером). П23AQ-DK01: прямоугольник целиком виден в объединении workArea (окно шире одного монитора на границе двух не ужимается спасением).
function rectCoveredByUnion(b, displays) {
  // П28MK28-MK05: все поля — safeGet, бросающий геттер = битый вход.
  const bx = decimalWidgetNum(safeGet(b, 'x'));
  const by = decimalWidgetNum(
    safeGet(b, 'y'),
  ); /* DH1924D16-ZHI06 строковые/bigint координаты тем же каноном, что клампы */
  const bw = decimalWidgetNum(safeGet(b, 'width'));
  const bh = decimalWidgetNum(safeGet(b, 'height'));
  if (
    ![bx, by, bw, bh].every(Number.isFinite) ||
    bw <= 0 ||
    bh <= 0 ||
    bx + bw <= bx ||
    by + bh <= by
  )
    return false; // П28JG-ZQ01 не вакуумно
  let rest = [{ x: bx, y: by, width: bw, height: bh }];
  for (const d of Array.isArray(displays) ? displays : []) {
    const rawWa = safeGet(d, 'workArea');
    const waW0 = decimalWidgetNum(safeGet(rawWa, 'width'));
    const waH0 = decimalWidgetNum(safeGet(rawWa, 'height'));
    const wa = {
      x: decimalWidgetNum(safeGet(rawWa, 'x')),
      y: decimalWidgetNum(safeGet(rawWa, 'y')),
      width: Number.isFinite(waW0) ? waW0 : decimalWidgetNum(safeGet(rawWa, 'w')),
      height: Number.isFinite(waH0) ? waH0 : decimalWidgetNum(safeGet(rawWa, 'h')),
    }; /* DH2239D16-ZJW04 */
    if (
      ![wa.x, wa.y, wa.width, wa.height].every(Number.isFinite) ||
      Math.abs(wa.x) > 200000 ||
      Math.abs(wa.y) > 200000 ||
      wa.width <= 0 ||
      wa.height <= 0 ||
      wa.width > 200000 ||
      wa.height > 200000
    )
      /* DH2239D16-ZJW03 */
      continue; // П28JG-ZQ02
    const next = [];
    for (const r of rest) {
      const ix = Math.max(r.x, wa.x);
      const iy = Math.max(r.y, wa.y);
      const ix2 = Math.min(r.x + r.width, wa.x + wa.width);
      const iy2 = Math.min(r.y + r.height, wa.y + wa.height);
      if (ix >= ix2 || iy >= iy2) {
        next.push(r);
        continue;
      }
      if (r.x < ix) next.push({ x: r.x, y: r.y, width: ix - r.x, height: r.height });
      if (ix2 < r.x + r.width)
        next.push({ x: ix2, y: r.y, width: r.x + r.width - ix2, height: r.height });
      if (r.y < iy) next.push({ x: ix, y: r.y, width: ix2 - ix, height: iy - r.y });
      if (iy2 < r.y + r.height)
        next.push({ x: ix, y: iy2, width: ix2 - ix, height: r.y + r.height - iy2 });
    }
    rest = next;
    if (!rest.length) return true;
  }
  return rest.length === 0;
}
// П23AQ-DK02: displaced-геометрия — на каждое спасаемое окно, не
// только главное; ключ — само окно (state вызывающего может быть новым).
// П26EM-VG01/VG02: сохранённая геометрия целиком видима, но уже
// проектного минимума (смена DPI): размер поднимается до минимума и
// позиция переклампливается, иначе Electron расширит окно за край.
function raiseSavedGeometryToMin(saved, displays, minW, minH) {
  const sv = {
    x: decimalWidgetNum(safeGet(saved, 'x')),
    y: decimalWidgetNum(safeGet(saved, 'y')),
    width: decimalWidgetNum(safeGet(saved, 'width')),
    height: decimalWidgetNum(safeGet(saved, 'height')),
  }; /* DH1924D16-ZHI06 */
  if (![sv.x, sv.y, sv.width, sv.height].every(Number.isFinite)) return null;
  if (!rectCoveredByUnion(sv, displays)) return null;
  const minWN = decimalWidgetNum(minW);
  const minHN = decimalWidgetNum(minH); /* DH1924D16-ZHI06 */
  const width = Math.max(sv.width, Number.isFinite(minWN) && minWN > 0 ? minWN : 0);
  const height = Math.max(sv.height, Number.isFinite(minHN) && minHN > 0 ? minHN : 0);
  if (width === sv.width && height === sv.height) return { x: sv.x, y: sv.y, width, height };
  const raised = { x: sv.x, y: sv.y, width, height };
  if (rectCoveredByUnion(raised, displays)) return raised;
  const was = (Array.isArray(displays) ? displays : [])
    .map((d) => {
      const w = safeGet(d, 'workArea');
      const waW0 = decimalWidgetNum(safeGet(w, 'width'));
      const waH0 = decimalWidgetNum(safeGet(w, 'height'));
      const wa = w
        ? {
            x: decimalWidgetNum(safeGet(w, 'x')),
            y: decimalWidgetNum(safeGet(w, 'y')),
            width: Number.isFinite(waW0) ? waW0 : decimalWidgetNum(safeGet(w, 'w')),
            height: Number.isFinite(waH0) ? waH0 : decimalWidgetNum(safeGet(w, 'h')),
          }
        : null;
      return wa &&
        [wa.x, wa.y, wa.width, wa.height].every(Number.isFinite) &&
        Math.abs(wa.x) <= 200000 &&
        Math.abs(wa.y) <= 200000 &&
        wa.width > 0 &&
        wa.width <= 200000 &&
        wa.height > 0 &&
        wa.height <= 200000
        ? wa
        : null; /* DH2239D16-ZJW03/ZJW04 */
    }) /* DH1924D16-ZHI06 */
    .filter(Boolean);
  // Предпочтение — дисплей сохранённой позиции: среди дисплеев,
  // куда поднятый размер влезает, выбирается с наибольшим
  // пересечением с сохранённой геометрией, а не первый по списку.
  const overlapOf = (wa) => {
    const ox = Math.min(sv.x + sv.width, wa.x + wa.width) - Math.max(sv.x, wa.x);
    const oy = Math.min(sv.y + sv.height, wa.y + wa.height) - Math.max(sv.y, wa.y);
    return ox > 0 && oy > 0 ? ox * oy : 0;
  };
  const fit =
    was
      .filter((wa) => wa.width >= width && wa.height >= height)
      .sort((a, b) => overlapOf(b) - overlapOf(a))[0] ||
    was.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!fit) return raised;
  const w = Math.min(width, fit.width);
  const h = Math.min(height, fit.height);
  return {
    x: Math.round(Math.max(fit.x, Math.min(sv.x, fit.x + Math.max(0, fit.width - w)))),
    y: Math.round(Math.max(fit.y, Math.min(sv.y, fit.y + Math.max(0, fit.height - h)))),
    width: w,
    height: h,
  };
}
// П26EM-VG07: порядок вытеснения posByDisplay — по метке визита, а не
// по числовому id (целочисленные ключи Object.keys сортирует по числу).
function rememberPosByDisplay(byDisplay, displayId, pos, cap) {
  /* ПDH1109D15-YY05: id 0 — настоящий монитор (проверка на null/пустую
     строку, не falsy); неконечные координаты в карту не пишутся
     (NaN в JSON store становился null и убивал предпочтение). */
  // ПDH1649D15-NC05: id — только конечное число или непустая строка; true/NaN/объект ключей-призраков не пишут.
  const idOk =
    (typeof displayId === 'number' && Number.isFinite(displayId)) ||
    (typeof displayId === 'string' && displayId.trim() !== '');
  if (!byDisplay || typeof byDisplay !== 'object' || !idOk || !pos) return byDisplay;
  const px = decimalWidgetNum(safeGet(pos, 'x'));
  const py = decimalWidgetNum(safeGet(pos, 'y')); // NC01 строки; П28MK28-MK05
  if (
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    Math.abs(px) > 200000 ||
    Math.abs(py) > 200000
  )
    return byDisplay; // П28LD28-LD07 астрономическая позиция — не монитор
  const limit = Number.isInteger(cap) && cap > 0 ? cap : 16;
  const tOf = (k) => {
    const tv = safeGet(safeGet(byDisplay, k), 't');
    return typeof tv === 'number' && Number.isFinite(tv) ? tv : 0;
  };
  let mapKeys = [];
  try {
    mapKeys = Object.keys(byDisplay);
  } catch {
    return byDisplay;
  }
  let maxT = 0;
  for (const k of mapKeys) if (tOf(k) > maxT) maxT = tOf(k);
  if (maxT > 0 && maxT + 1 === maxT) {
    /* DH2239D16-ZJW06 метка переполнена (1e308): перенумеровать по порядку визита, свежая запись не вытесняет себя */
    const ranked = mapKeys.slice().sort((a, b) => tOf(a) - tOf(b) || Number(a) - Number(b));
    ranked.forEach((k, i) => {
      const e = safeGet(byDisplay, k);
      if (e && typeof e === 'object') {
        try {
          e.t = i + 1;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(
              _e,
            ); /* замороженная запись — ниже свежую всё равно не вытесняем */
        }
      }
    });
    maxT = 0;
    for (const k of mapKeys) if (tOf(k) > maxT && tOf(k) < 1e15) maxT = tOf(k);
    if (maxT + 1 === maxT) maxT = ranked.length;
  }
  // П28LD28-LD07: собственное свойство: __proto__/constructor позицию сохраняет.
  const canonKey = canonDisplayId(displayId);
  const stuckAliases = [];
  for (const k of mapKeys)
    if (k !== canonKey && canonDisplayId(k) === canonKey) {
      try {
        delete byDisplay[k];
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* замороженная запись */
      }
      if (Object.prototype.hasOwnProperty.call(byDisplay, k)) stuckAliases.push(k);
    }
  const entry = { x: Math.round(px), y: Math.round(py), t: maxT + 1 };
  if (stuckAliases.length) {
    /* DH2146D16-ZJE01: non-configurable алиас не удаляется — новая
       позиция пишется в сам алиас, канонический дубль не плодится;
       непишущийся алиас честно оставляет прежнюю единственную запись. */
    let wrote = false;
    for (const k of stuckAliases) {
      try {
        byDisplay[k] = entry;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* непишущийся алиас */
      }
      if (safeGet(byDisplay, k) === entry) wrote = true;
    }
    if (!wrote) return byDisplay;
    for (const k of stuckAliases.slice(1)) {
      try {
        byDisplay[k] = entry;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* второй алиас тем же значением */
      }
    }
  } else
    try {
      Object.defineProperty(byDisplay, canonKey, {
        value: entry,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } catch {
      return byDisplay;
    }
  let keys = [];
  try {
    keys = Object.keys(byDisplay);
  } catch {
    return byDisplay;
  }
  keys.sort((a, b) => tOf(a) - tOf(b) || Number(a) - Number(b));
  const freshKeys = new Set([
    canonKey,
    ...stuckAliases,
  ]); /* DH2239D16-ZJW06 только что посещённый монитор не кандидат на вытеснение */
  const evictable = keys.filter((k) => !freshKeys.has(k));
  for (const k of evictable.slice(0, Math.max(0, keys.length - limit))) {
    try {
      delete byDisplay[k];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e); /* замороженная запись */
    }
  }
  return byDisplay;
}
const displacedByWin = new WeakMap();
// П26EJ-UX04: геометрия — программный кламп спасения (displaced),
// а не ручной переезд: вызывающий не персистит её поверх ручной.
function isDisplacedClamped(win, bounds) {
  const entry = win ? displacedByWin.get(win) : null;
  if (!entry || !entry.clamped || !bounds) return false;
  const c = entry.clamped;
  return (
    Math.abs(bounds.x - c.x) <= 2 &&
    Math.abs(bounds.y - c.y) <= 2 &&
    Math.abs(bounds.width - c.width) <= 2 &&
    Math.abs(bounds.height - c.height) <= 2
  );
}
function rescueWindows(deps) {
  try {
    return rescueWindowsInner(deps);
  } catch (e) {
    const n = safeGet(deps, 'note');
    if (typeof n === 'function') {
      try {
        n(e);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* note не роняет */
      }
    }
    return safeGet(deps, 'state') || {};
  }
} /* DH2146D16-ZJE06 бросающие deps — честный отказ без броска */
function rescueWindowsInner(deps) {
  const d = deps && typeof deps === 'object' ? deps : {};
  const noteFn = safeGet(d, 'note');
  const note =
    typeof noteFn === 'function'
      ? (e) => {
          try {
            noteFn(e);
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_e); /* note не роняет спасение */
          }
        }
      : () => {};
  const state = safeGet(d, 'state') || {};
  let displays;
  try {
    displays = safeGet(
      d,
      'screen',
    ).getAllDisplays(); /* DH2146D16-ZJE06 отсутствующий screen — честный отказ, как ensureWidgetVisible */
  } catch (e) {
    note(e);
    return state;
  }
  if (!Array.isArray(displays) || !displays.length) return state;
  const mainWin = d.mainWin;
  // Восстановление вытесненной геометрии любого окна, когда она снова целиком видна (в т.ч. в объединении мониторов, DK01); пользователь сам двинул окно после ужатия — displaced не
  // воскресает.
  const restoreDisplaced = (win, isMain, minW, minH) => {
    // biome-ignore format: DH1534-JG01 минимум своего окна; П25CZ-RD06 полноэкранное не трогаем, уплотнено (лимит ≤600)
    if (!win || win.isDestroyed() || win.isMaximized() || (typeof win.isFullScreen === 'function' && win.isFullScreen())) return;
    let entry = displacedByWin.get(win);
    if (!entry && isMain && state.displacedBounds)
      entry = { orig: state.displacedBounds, clamped: null };
    if (!entry) return;
    const cur = win.isMinimized() && win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    // П26DP-SN06: квантование к физическим пикселям при DPI 125/150%
    // сдвигает окно на 1-2 DIP без пользователя — это не ручной
    // переезд и displaced-возврат не отменяет.
    const nearBounds = (a, b) =>
      a &&
      b &&
      Math.abs(a.x - b.x) <= 2 &&
      Math.abs(a.y - b.y) <= 2 &&
      Math.abs(a.width - b.width) <= 2 &&
      Math.abs(a.height - b.height) <= 2;
    if (entry.clamped && !nearBounds(cur, entry.clamped)) {
      displacedByWin.delete(win);
      if (isMain) state.displacedBounds = null;
      return;
    }
    const b = entry.orig && {
      x: decimalWidgetNum(safeGet(entry.orig, 'x')),
      y: decimalWidgetNum(safeGet(entry.orig, 'y')),
      width: decimalWidgetNum(safeGet(entry.orig, 'width')),
      height: decimalWidgetNum(safeGet(entry.orig, 'height')),
    }; /* DH1924D16-ZHI06 displaced из store строками — числами в setBounds */
    if (
      !b ||
      ![b.x, b.y, b.width, b.height].every(Number.isFinite) ||
      !rectCoveredByUnion(b, displays)
    )
      return;
    if (isMain) {
      state.programmaticUntil = Date.now() + 1000;
      state.programmaticBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    }
    try {
      const fit = displays.find(
        (x) =>
          b.x >= x.workArea.x &&
          b.y >= x.workArea.y &&
          b.x + b.width <= x.workArea.x + x.workArea.width &&
          b.y + b.height <= x.workArea.y + x.workArea.height,
      );
      const wa = fit ? fit.workArea : d.screen.getDisplayMatching(b).workArea;
      win.setMinimumSize(Math.min(minW || 900, wa.width), Math.min(minH || 600, wa.height)); // DH1534-JG01
    } catch (e) {
      note(e);
    }
    win.setBounds(b);
    displacedByWin.delete(win);
    if (isMain)
      state.displacedBounds =
        null; /* DH2126D16-ZIX03 displaced снимается только после успешного setBounds, бросок геометрию не стирает */
    if (isMain && typeof d.log === 'function')
      d.log('main window geometry restored to its display (' + d.reason + ')');
  };
  // П23BS-GD05: бросок одного окна (setBounds/getBounds) не прерывает
  // спасение остальных при отключении монитора.
  const safeWin = (fn) => {
    try {
      fn();
    } catch (e) {
      note(e);
    }
  };
  safeWin(() => restoreDisplaced(mainWin, true, 900, 600));
  safeWin(() => restoreDisplaced(d.widgetSettingsWin, false, 560, 480)); // DH1534-JG01
  safeWin(() => restoreDisplaced(d.wgAuthWindow, false, 320, 240)); // DH1534-JG01
  const clampWin = (win, minW, minH, isMain) => {
    if (!win || win.isDestroyed()) return;
    if (win.isMaximized() || (typeof win.isFullScreen === 'function' && win.isFullScreen())) return; // П23S-BC03 + П25CZ-RD06 полноэкранное не ужимаем под workArea
    const b = win.isMinimized() && win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    const wa = d.screen.getDisplayMatching(b).workArea;
    try {
      win.setMinimumSize(Math.min(minW, wa.width), Math.min(minH, wa.height)); // П23S-BC04
    } catch (e) {
      note(e);
    }
    if (rectCoveredByUnion(b, displays)) return; // DK01: целиком видно — не трогаем
    // П26DP-SN05: размер режется по дисплею назначения, а не по
    // ближайшему малому: если хоть один живой дисплей вмещает окно
    // целиком, размер сохраняется и окно переезжает на него.
    const centerDist = (x) =>
      (b.x + b.width / 2 - (x.x + x.width / 2)) ** 2 +
      (b.y + b.height / 2 - (x.y + x.height / 2)) ** 2;
    const fitWa = displays
      .map((x) => x && x.workArea)
      .filter((x) => x && x.width >= b.width && x.height >= b.height)
      .sort((a2, b2) => centerDist(a2) - centerDist(b2))[0];
    const w = fitWa ? b.width : Math.min(b.width, wa.width);
    const h = fitWa ? b.height : Math.min(b.height, wa.height);
    const c = fitWa
      ? {
          x: Math.round(Math.max(fitWa.x, Math.min(fitWa.x + fitWa.width - w, b.x))),
          y: Math.round(Math.max(fitWa.y, Math.min(fitWa.y + fitWa.height - h, b.y))),
        }
      : d.clampNearest({ x: b.x, y: b.y }, w, h, displays);
    if (c && (c.x !== b.x || c.y !== b.y || w !== b.width || h !== b.height)) {
      const clamped = { x: c.x, y: c.y, width: w, height: h };
      if (!displacedByWin.has(win))
        displacedByWin.set(win, {
          orig: { x: b.x, y: b.y, width: b.width, height: b.height },
          clamped: null,
        });
      if (isMain) {
        if (!state.displacedBounds)
          state.displacedBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
        state.programmaticUntil = Date.now() + 1000;
        state.programmaticBounds = clamped;
      }
      win.setBounds(clamped);
      displacedByWin.get(win).clamped =
        clamped; /* DH2126D16-ZIX03 clamped только после успешного setBounds: бросок не выдаёт непереехавшее окно за ужатое */
    }
  };
  // П26EM-VG10: ОС уже переставила настройки на живой монитор до
  // спасения — ручная геометрия из store запоминается как displaced.
  safeWin(() => {
    const win = d.widgetSettingsWin;
    const savedRaw = d.settingsSavedBounds;
    const saved = savedRaw && {
      x: decimalWidgetNum(safeGet(savedRaw, 'x')),
      y: decimalWidgetNum(safeGet(savedRaw, 'y')),
      width: decimalWidgetNum(safeGet(savedRaw, 'width')),
      height: decimalWidgetNum(safeGet(savedRaw, 'height')),
    }; /* DH1924D16-ZHI06 */
    if (!win || win.isDestroyed() || win.isMaximized() || displacedByWin.has(win)) return;
    if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return;
    if (rectCoveredByUnion(saved, displays)) return;
    const cur = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    if (!rectCoveredByUnion(cur, displays)) return;
    displacedByWin.set(win, {
      orig: { x: saved.x, y: saved.y, width: saved.width, height: saved.height },
      clamped: { x: cur.x, y: cur.y, width: cur.width, height: cur.height },
    });
  });
  safeWin(() => clampWin(mainWin, 900, 600, true)); // П23BS-GD05
  safeWin(() => clampWin(d.widgetSettingsWin, 560, 480, false));
  safeWin(() => clampWin(d.wgAuthWindow, 320, 240, false)); // ПAJ-CP03: окно входа спасается тоже
  if (d.widgetWin && !d.widgetWin.isDestroyed()) {
    try {
      const wa = d.widgetWorkArea();
      d.widgetWin.setMinimumSize(
        Math.min(d.widgetMinW || 432, wa.width),
        Math.min(d.widgetMinH || 48, wa.height),
      ); /* DH0814D16-ZE07 минимум дока от вызывающего, не плоские 48 */
    } catch (e) {
      note(e);
    }
  }
  if (d.toastWin && !d.toastWin.isDestroyed()) {
    safeWin(() => {
      const p = d.toastPos();
      try {
        d.toastWin.setMinimumSize(p.width, p.height);
      } catch (e) {
        note(e);
      }
      d.toastWin.setBounds({ x: p.x, y: p.y, width: p.width, height: p.height });
    }); // П23BS-GD05
  }
  return state;
}

// П23S-BC01: виджет вытеснило с отключённого монитора — displaced-id запоминается, при возврате монитора позиция восстанавливается из widgetPosByDisplay; программный переезд идёт через
// moveProgrammatic (флаг гасит saveWidgetPos, предпочтение монитора не перезаписывается).
function ensureWidgetVisible(deps) {
  try {
    return ensureWidgetVisibleInner(deps);
  } catch (e) {
    const n = safeGet(deps, 'note');
    if (typeof n === 'function') {
      try {
        n(e);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* note не роняет показ */
      }
    }
    return false;
  }
} // ПDH1649D15-NC09 бросок перемещения/клампа — честный false
function ensureWidgetVisibleInner(deps) {
  // П28MK28-MK05: бросающие геттеры deps/getBounds — честный false,
  // показ окна в setWidgetMode не падает до show.
  const d = deps && typeof deps === 'object' ? deps : {};
  const noteFn = safeGet(d, 'note');
  const note = (e) => {
    if (typeof noteFn === 'function') {
      try {
        noteFn(e);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* note не роняет */
      }
    }
  };
  const win = safeGet(d, 'widgetWin');
  try {
    if (!win || win.isDestroyed()) return false;
  } catch (e) {
    note(e);
    return false;
  }
  let displays;
  try {
    displays = safeGet(d, 'screen').getAllDisplays();
  } catch (e) {
    note(e);
    return false;
  }
  if (!Array.isArray(displays) || !displays.length) return false;
  let b;
  try {
    b = win.getBounds();
  } catch (e) {
    note(e);
    return false;
  }
  const bv = {
    x: decimalWidgetNum(safeGet(b, 'x')),
    y: decimalWidgetNum(safeGet(b, 'y')),
    width: decimalWidgetNum(safeGet(b, 'width')),
    height: decimalWidgetNum(safeGet(b, 'height')),
  }; /* DH1924D16-ZHI06 */
  if (![bv.x, bv.y, bv.width, bv.height].every(Number.isFinite)) return false;
  b = bv;
  const state = safeGet(d, 'state') || {};
  const applyMove = (c, verb) => {
    d.moveProgrammatic(c.x, c.y);
    d.setPos(c);
    d.save();
    if (typeof d.log === 'function') {
      try {
        d.log('widget position ' + verb + ' (' + d.reason + ') x=' + c.x + ' y=' + c.y);
      } catch (e) {
        if (typeof d.note === 'function') d.note(e);
      }
    }
    return true;
  };
  // П23AQ-DK03: workArea того же монитора временно уменьшилась
  // (разрешение/DPI/RDP) — докламповая позиция возвращается при её
  // восстановлении, если пользователь сам виджет не двигал.
  // П25DC-RJ03: программный резерв 2 DIP applyWidgetSettings сдвигает
  // окно от точки клампа на <=2 DIP — это не ручной переезд; допуск
  // больше резерва, иначе возврат после ужатия мёртв у нижнего края.
  const nearLanding = (p, q) => p && q && Math.abs(p.x - q.x) <= 2 && Math.abs(p.y - q.y) <= 2;
  if (state.shrunkPos) {
    const cur = { x: b.x, y: b.y };
    if (state.shrunkClamped && !nearLanding(cur, state.shrunkClamped)) {
      state.shrunkPos = null;
      state.shrunkClamped = null;
      state.shrunkArea = null;
    } else {
      const back = safeGet(d, 'clampNearest')(state.shrunkPos, b.width, b.height, displays);
      // П24AT-LG03: восстановление — только когда сохранённая позиция
      // снова целиком покрыта объединением workArea (clampNearest —
      // тождество). Рост суммарной площади другого монитора сам по
      // себе виджет за экран не уводит; displaced-состояние живёт.
      if (back && back.x === state.shrunkPos.x && back.y === state.shrunkPos.y) {
        const target = state.shrunkPos;
        state.shrunkPos = null;
        state.shrunkClamped = null;
        state.shrunkArea = null;
        state.id = '';
        if (target.x !== b.x || target.y !== b.y)
          return applyMove(target, 'restored after workArea shrink');
        return false;
      }
    }
  }
  if (state.id != null && state.id !== '') {
    /* DH2026D16-ZII06 id монитора 0 — настоящий */
    const disp = displays.find(
      (x) => canonDisplayId(safeGet(x, 'id')) === canonDisplayId(state.id),
    ); // П29OP29-OP07
    const posMap = safeGet(d, 'posByDisplay') || {};
    const saved =
      posMap[canonDisplayId(state.id)] ||
      posMap[Object.keys(posMap).find((k) => canonDisplayId(k) === canonDisplayId(state.id))];
    if (disp && saved) {
      // П24AZ-LY04: ручная расстановка после вытеснения отменяет возврат,
      // как shrunkPos. Признаки ручного переезда: позиция не равна точке
      // приземления клампа (shrunkClamped или кламп сохранённой позиции на
      // оставшиеся мониторы) и предпочитаемый монитор больше не вытеснивший
      // (drag пишет widgetDisplay; пустое предпочтение — тоже не он).
      // Не тронутый виджет сохраняет pref=вытеснивший и восстанавливается.
      const others = displays.filter(
        (x) => canonDisplayId(safeGet(x, 'id')) !== canonDisplayId(state.id),
      ); // П29OP29-OP07
      const landing =
        state.shrunkClamped ||
        (others.length ? safeGet(d, 'clampNearest')(saved, b.width, b.height, others) : null);
      if (
        landing &&
        !nearLanding(b, landing) &&
        canonDisplayId(safeGet(d, 'prefDisplayId') || '') !== canonDisplayId(state.id)
      ) {
        // П29OP29-OP07
        // П25DC-RJ03: тот же допуск резерва 2 DIP
        state.id = '';
        state.shrunkPos = null;
        state.shrunkClamped = null;
        state.shrunkArea = null;
        return false;
      }
      const c =
        typeof safeGet(d, 'clampForDisplay') === 'function'
          ? safeGet(d, 'clampForDisplay')(saved, b.width, b.height, displays, disp)
          : safeGet(d, 'clampNearest')(saved, b.width, b.height, displays); // стык мониторов при возврате не телепортируется
      if (c) {
        state.id = '';
        state.shrunkPos = null;
        state.shrunkClamped = null;
        state.shrunkArea = null;
        if (c.x !== b.x || c.y !== b.y) return applyMove(c, 'restored to its display');
        return false;
      }
      // П23BS-GD06: clamp сохранённой позиции вернул null — displaced-id
      // НЕ стираем (повторный вызов ещё может восстановить) и падаем в
      // ручной кламп текущей позиции в workArea вернувшегося монитора,
      // а не оставляем виджет за экраном навсегда.
      const waRaw = safeGet(disp, 'workArea') || safeGet(disp, 'bounds');
      const wa = waRaw
        ? {
            x: decimalWidgetNum(safeGet(waRaw, 'x')),
            y: decimalWidgetNum(safeGet(waRaw, 'y')),
            width: decimalWidgetNum(safeGet(waRaw, 'width')),
            height: decimalWidgetNum(safeGet(waRaw, 'height')),
          }
        : null; /* DH1924D16-ZHI06 */
      if (wa && [wa.x, wa.y, wa.width, wa.height].every(Number.isFinite)) {
        const fx = Math.min(Math.max(b.x, wa.x), wa.x + Math.max(0, wa.width - b.width));
        const fy = Math.min(Math.max(b.y, wa.y), wa.y + Math.max(0, wa.height - b.height));
        if (fx !== b.x || fy !== b.y)
          return applyMove({ x: fx, y: fy }, 'clamped into returned display (saved clamp null)');
      }
      return false;
    }
    if (disp) state.id = '';
  }
  // П26EM-VG09: предпочитаемый монитор отключён, а ОС уже переставила
  // виджет на живой — displaced запоминается и без клампа спасения.
  if (
    (state.id == null || state.id === '') /* DH2026D16-ZII06 */ &&
    safeGet(d, 'prefDisplayId') != null &&
    safeGet(d, 'prefDisplayId') !== '' && // П28JG-ZQ03 id 0
    !displays.some(
      (x) => canonDisplayId(safeGet(x, 'id')) === canonDisplayId(safeGet(d, 'prefDisplayId')),
    ) && // П29OP29-OP07
    ((safeGet(d, 'posByDisplay') || {})[canonDisplayId(safeGet(d, 'prefDisplayId'))] ||
      (safeGet(d, 'posByDisplay') || {})[
        Object.keys(safeGet(d, 'posByDisplay') || {}).find(
          (k) => canonDisplayId(k) === canonDisplayId(safeGet(d, 'prefDisplayId')),
        )
      ])
  ) {
    state.id = canonDisplayId(safeGet(d, 'prefDisplayId'));
    if (!state.shrunkClamped) state.shrunkClamped = { x: b.x, y: b.y };
  }
  // ПDH0126D16-TA03: перезапуск при ужатой workArea — in-memory
  // shrunkPos потерян, но исходная позиция монитора цела в
  // posByDisplay (кламп писал только widgetPos). Ручной переезд
  // posByDisplay обновляет, поэтому расхождение >2 DIP при целом
  // покрытии сохранённой позиции и виджете на том же мониторе —
  // точка приземления клампа, возвращаем исходную.
  if (
    !state.shrunkPos &&
    (state.id == null || state.id === '') &&
    safeGet(d, 'prefDisplayId') != null /* DH2026D16-ZII06 */ &&
    safeGet(d, 'prefDisplayId') !== ''
  ) {
    const prefId = canonDisplayId(safeGet(d, 'prefDisplayId'));
    const disp = displays.find((x) => canonDisplayId(safeGet(x, 'id')) === prefId);
    const posMap = safeGet(d, 'posByDisplay') || {};
    const savedRaw =
      posMap[prefId] || posMap[Object.keys(posMap).find((k) => canonDisplayId(k) === prefId)];
    const saved = savedRaw && {
      x: decimalWidgetNum(safeGet(savedRaw, 'x')),
      y: decimalWidgetNum(safeGet(savedRaw, 'y')),
    }; /* DH1924D16-ZHI06 позиция из store строками сравнивается числами */
    const waRaw = disp ? safeGet(disp, 'workArea') || safeGet(disp, 'bounds') : null;
    const wa = waRaw
      ? {
          x: decimalWidgetNum(safeGet(waRaw, 'x')),
          y: decimalWidgetNum(safeGet(waRaw, 'y')),
          width: decimalWidgetNum(safeGet(waRaw, 'width')),
          height: decimalWidgetNum(safeGet(waRaw, 'height')),
        }
      : null; /* DH1924D16-ZHI06 */
    if (
      disp &&
      saved &&
      Number.isFinite(saved.x) &&
      Number.isFinite(saved.y) &&
      wa &&
      [wa.x, wa.y, wa.width, wa.height].every(Number.isFinite) &&
      b.x + b.width / 2 >= wa.x &&
      b.x + b.width / 2 <= wa.x + wa.width &&
      b.y + b.height / 2 >= wa.y &&
      b.y + b.height / 2 <= wa.y + wa.height &&
      !nearLanding(b, saved)
    ) {
      const back = safeGet(d, 'clampNearest')(saved, b.width, b.height, displays);
      if (back && back.x === saved.x && back.y === saved.y)
        return applyMove({ x: saved.x, y: saved.y }, 'restored after workArea shrink (restart)');
    }
  }
  const c = safeGet(d, 'clampNearest')({ x: b.x, y: b.y }, b.width, b.height, displays);
  if (c && (c.x !== b.x || c.y !== b.y)) {
    if (
      safeGet(d, 'prefDisplayId') != null &&
      safeGet(d, 'prefDisplayId') !== '' &&
      !displays.some(
        (x) => canonDisplayId(safeGet(x, 'id')) === canonDisplayId(safeGet(d, 'prefDisplayId')),
      ) // П29OP29-OP07
    ) {
      // П28JG-ZQ03
      state.id = canonDisplayId(safeGet(d, 'prefDisplayId'));
    }
    if (!state.shrunkPos) {
      state.shrunkPos = { x: b.x, y: b.y };
      state.shrunkArea = displays.reduce(
        (sum, x) =>
          sum +
          (safeGet(x, 'workArea')
            ? (safeGet(safeGet(x, 'workArea'), 'width') || 0) *
              (safeGet(safeGet(x, 'workArea'), 'height') || 0)
            : 0),
        0,
      );
    }
    state.shrunkClamped = { x: c.x, y: c.y };
    return applyMove(c, 'clamped into visible area from x=' + b.x + ' y=' + b.y + ' to');
  }
  return false;
}

// П24W: подсказка «Виджет готов — что показывать?» — только первый
// запуск свежего профиля. Существующий профиль (аккаунт + история,
// пройденный тур, кастомный виджет или уже выбранный вид) без флага
// widgetOnboarded видел её вечно при каждом обновлении (owner escape
// 14 Dec 2026 15:50 CET). Решение одноразовое: guard
// widgetOnboardMigrated230, повторные запуски его не пересматривают;
// выбор/пропуск/ручная смена вида ставят widgetOnboarded=true навсегда.
function widgetOnboardDecision(settings, profile) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const p = profile && typeof profile === 'object' ? profile : {};
  if (flagOn(safeGet(s, 'widgetOnboarded')))
    return { onboarded: true, migrated: false, reason: 'done' }; // ПDH1649D15-NC02, П28NU28-NU06 единый словарь KP08
  const mig = safeGet(s, 'widgetOnboardMigrated230');
  if (
    !(
      mig == null ||
      mig === false ||
      mig === 0 ||
      mig === 0n ||
      (typeof mig === 'string' &&
        ['', 'false', '0', 'no', 'n', 'off', 'нет', 'не', 'выкл', 'выключено', 'disabled'].includes(
          mig.trim().toLowerCase(),
        ))
    )
  ) {
    // П28NT28-NT01
    // П27FT-WI03
    return { onboarded: false, migrated: false, reason: 'fresh-pending' };
  }
  // П26DL-230: настроенный виджет/пройденный тур/выбранный вид —
  // существующий профиль и без аккаунта (аккаунт очищен или ещё не
  // выбран): подсказка не светится вечно. Свежие дефолты — все false.
  const established = // П28NU28-NU06: признаки профиля тем же словарём, не ===true
    (flagOn(safeGet(p, 'hasAccount')) && flagOn(safeGet(p, 'hasHistory'))) ||
    flagOn(safeGet(p, 'tourDone')) ||
    flagOn(safeGet(p, 'onboardingDone')) ||
    flagOn(safeGet(p, 'widgetCustomized')) ||
    flagOn(safeGet(p, 'viewChosen'));
  return {
    onboarded: established,
    migrated: true,
    reason: established ? 'existing-profile' : 'fresh-profile',
  };
}

// П24Z-230 (owner escape 14 Dec 2026 15:53 CET): при полном наборе
// метрик владелец не мог войти в настройки виджета, в минимальном
// виде мог. Класс: зона кнопок (36px + отступы) резервируется внизу
// окна при любом виде/размере/числе метрик (0..14), контент плашки
// ограничен высотой окна минус зона и прокручивается внутри, а не
// налезает на кнопки; путей в настройки три — шестерёнка, контекстное
// меню виджета и трей. Детектор auditWidgetControlsAccess ловит
// возврат старого состояния (нет резерва/пунктов меню/hover).
const CONTROLS_ZONE_PX = BUTTON_CSS_PX + 16;
const WIDGET_VIEWS = Object.freeze(['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post']);
const WIDGET_SIZES = Object.freeze(['compact', 'medium', 'wide']);
const MAX_METRICS = 14;
function widgetControlsAccess(input) {
  const d = input && typeof input === 'object' ? input : {};
  const g = (k) => safeGet(d, k); // П28MK28-MK05
  const normEnum = (v, allowed, fb) => {
    const t = typeof v === 'string' ? v.trim().toLowerCase() : v;
    return allowed.includes(t) ? t : fb;
  }; // ПDH1649D15-NC07 формы синка
  const view = normEnum(g('view'), WIDGET_VIEWS, 'main');
  const size = normEnum(g('size'), WIDGET_SIZES, 'medium');
  const mvN = decimalWidgetNum(g('metrics'));
  const metrics = Math.min(MAX_METRICS, Math.max(0, Math.round(Number.isFinite(mvN) ? mvN : 0)));
  const whN = decimalWidgetNum(g('windowH'));
  const windowH = Number.isFinite(whN) && whN > 0 && whN <= 200000 ? whN : WINDOW_H;
  const docked = flagOn(g('docked'));
  const zonePx = docked ? 0 : CONTROLS_ZONE_PX;
  /* DH2146D16-ZJE05: зона кнопок выше окна — шестерёнка недостижима,
     модель не обещает доступ при нулевом контенте; пути меню/трея целы. */
  const gearReachable = docked || windowH >= zonePx;
  return {
    view,
    size,
    metrics,
    docked,
    zonePx,
    contentMaxH: Math.max(0, windowH - zonePx),
    gearReachable,
    paths: gearReachable ? ['gear', 'context-menu', 'tray'] : ['context-menu', 'tray'],
  };
}
function auditWidgetControlsAccess(html, main) {
  const problems = [];
  // П27HM-YJ02 + П28NU28-NU07: детектор смотрит живой код, а не
  // комментарии и не строковые литералы (класс П25CE-OT01): резерв,
  // шестерёнка, меню, hover и трей только в мёртвом тексте гейт не
  // зеленеют — это детектор owner escape «в настройки не войти».
  const h = stripLiveCode(html, true);
  const m = stripLiveCode(main, false);
  if (cssEffectiveDecl(h, '#app', 'padding-bottom') !== '52px')
    /* DH1806D16-ZGE04 каскад, не наличие */
    problems.push('no-controls-reserve');
  if (
    cssEffectiveDecl(h, '.w-strip', 'max-height') !== 'calc(100vh-52px)' ||
    cssEffectiveDecl(h, '.w-strip', 'overflow-y') !== 'auto'
  )
    problems.push('strip-not-capped');
  if (!/id="wGear"|['"]wGear['"]/.test(h)) problems.push('no-gear'); // П28NU28-NU07: живой id/обработчик, не строка-фикстура
  if (!/id="wMenuSettings"|['"]wMenuSettings['"]/.test(h))
    problems.push('no-context-menu-settings');
  if (!/pointermove[\s\S]{0,160}setWidgetHover\(true\)/.test(h))
    problems.push('pointermove-no-hover');
  if (
    !/['"`]tray\.widgetSettings['"`]/.test(m) ||
    !/(?<![\w$])createWidgetSettingsWindow(?![\w$])/.test(m)
  )
    /* DH2106D16-ZIP17 + DH0206D17-ZLX07 sweep */
    problems.push('no-tray-settings');
  return problems;
}

module.exports = {
  rectCoveredByUnion /* П26EC-UC02 */,
  raiseSavedGeometryToMin, // П26EM-VG01/VG02
  rememberPosByDisplay, // П26EM-VG07
  widgetOnboardDecision,
  CONTROLS_ZONE_PX, // П24Z-230
  WIDGET_VIEWS, // П24Z-230
  WIDGET_SIZES, // П24Z-230
  MAX_METRICS, // П24Z-230
  widgetControlsAccess, // П24Z-230
  auditWidgetControlsAccess, // П24Z-230 детектор гейта
  MIN_SCALE,
  MAX_SCALE,
  BUTTON_CSS_PX,
  MIN_BUTTON_DIP,
  BASE_VAL_PX,
  BASE_LAB_PX,
  MANY_VAL_PX,
  MANY_LAB_PX,
  WINDOW_W,
  WINDOW_H,
  DPI_FACTORS,
  INTERACTIVE_SELECTORS,
  DRAG_THRESHOLD_PX: WidgetDrag.DRAG_THRESHOLD_PX,
  clampScale,
  effectiveSizes,
  readableAt,
  ignoreMouseForZone,
  dragGestureDecision: WidgetDrag.dragGestureDecision, // П24X-230
  manualDragPos: WidgetDrag.manualDragPos, // П24X-230
  snapAfterDragDecision: WidgetDrag.snapAfterDragDecision, // П24X-230
  auditWidgetDrag: WidgetDrag.auditWidgetDrag, // П24X-230 детектор гейта
  metricVisible,
  visibleMetrics,
  clampPosToWorkArea,
  resetPositionSize,
  trayMenuModel,
  derivedSizeName,
  opacityValue,
  displayWorkArea,
  rescueWindows, // П23S-BC02/BC03/BC04/BC08
  isDisplacedClamped, // П26EJ-UX04
  ensureWidgetVisible, // П23S-BC01
  canonDisplayId, // П29RV29-RV03 единый канон id монитора для main
};
