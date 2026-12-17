// widget-layout-core230.js — 2.3.0 headroom-распил widget-layout.js
// (600 -> <=560): геометрия окна 480x256, сворачивание старых управлений
// размером в масштаб (foldSizeControls), одноразовая миграция размера
// и safeGetLayout вынесены дословно, без изменения поведения.
// API widget-layout прежний: он реэкспортирует WIDGET_GEOMETRY/
// widgetGeometry/foldSizeControls/migrateSizeControls отсюда (===).
const {
  stripLiveCode,
  cssEffectiveDecl,
} = require('./widget-audit-core230.js'); /* DH1806D16-ZGE04 */
function safeGetLayout(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}

// ПВ п.6+п.7: геометрия окна константна (480x256 CSS-px), размер меняет ТОЛЬКО масштаб пользователя (zoom в main): смена вида и цифр
// окно не дёргает, список танков скроллится внутри фиксированной высоты. Аргументы оставлены для совместимости вызовов.
const WIDGET_GEOMETRY = Object.freeze({ w: 480, h: 256 }); // ПBO7-230
function widgetGeometry() {
  return { w: WIDGET_GEOMETRY.w, h: WIDGET_GEOMETRY.h };
}
// ПВ п.7: одно управление размером. Старые четыре (пресет размера, размер шрифта, масштаб цифр, масштаб виджета) сворачиваются в масштаб
// с сохранением видимого размера цифр: размер: 360/440, 440/440, 560/440; шрифт цифр 16/22, 22/22, 26/22; масштаб цифр как есть.
// Одноразово, guard-флаг в settings.
const SIZE_FACTOR = { compact: 360 / 440, medium: 1, wide: 560 / 440 };
const FONT_FACTOR = { small: 16 / 22, medium: 1, large: 26 / 22 };
// ПВИД2-229: Number(null)=0 и Number('')=0 сжимали виджет вдвое/на 10% от битого store. Отсутствующее/мусорное значение = нейтральный 1;
// числовая строка из legacy-store по-прежнему принимается. IH31/IH32-230: числовая строка — только десятичная ('0x2' не число).
function decimalNum(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t))
    return null; /* DH1806D16-ZGU06 экспонента не число настройки везде, как масштаб; запятая — тот же канон ZGE01 */
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function finiteNumOr(v, fallback) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  // ПLY5-230: bigint из синка в допустимом диапазоне — то же число,
  // как guard миграции и флаги видов; огромный bigint — fallback.
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  const n = decimalNum(v);
  return n == null ? fallback : n;
}
function foldSizeControls(scale, size, fontSize, textScale) {
  const tsRaw = finiteNumOr(textScale, 1);
  const ts = Math.min(
    1.25,
    Math.max(0.9, tsRaw > 0 ? tsRaw : 1),
  ); /* ПDH2346D16-ZKP08 масштаб текста 0/отрицательный — нейтральный 1, не пол 90% */
  // AF21: 'constructor'/'__proto__' — не факторы; JT-230: не-строковый ключ нейтрален (toString фактор не подставляет).
  // KS13-230: пресеты из синка с пробелами/регистром — те же пресеты.
  const sizeKey = typeof size === 'string' ? size.trim().toLowerCase() : size;
  const fontKey = typeof fontSize === 'string' ? fontSize.trim().toLowerCase() : fontSize;
  const sizeFactor =
    typeof sizeKey === 'string' && Object.hasOwn(SIZE_FACTOR, sizeKey) ? SIZE_FACTOR[sizeKey] : 1;
  const fontFactor =
    typeof fontKey === 'string' && Object.hasOwn(FONT_FACTOR, fontKey) ? FONT_FACTOR[fontKey] : 1;
  const factor = sizeFactor * fontFactor * ts;
  const baseRaw = finiteNumOr(scale, 1);
  const base = baseRaw > 0 ? baseRaw : 1; /* ПDH2346D16-ZKP08 масштаб 0 — нейтральный 1 */
  return Math.min(2, Math.max(0.9, Math.round(base * factor * 100) / 100)); // UX 13 Dec: пол 90%, не 50%
}
// Guard одноразовой миграции: true и строка 'true' (сериализация в store) одинаково означают «уже сделано» — повторная миграция не
// должна сбрасывать включённое пользователем (урок 2.2.6, ПВИД2-229).
function migrationDone(v) {
  return !(
    v == null ||
    v === false ||
    v === 0 ||
    v === 0n ||
    (typeof v === 'string' &&
      [
        '',
        'false',
        '0',
        'no',
        'n',
        'off',
        'нет',
        'не',
        'выкл',
        'выключено',
        'disabled',
        'disabled',
      ].includes(v.trim().toLowerCase()))
  ); // П28NT28-NT01 единый канон dedupe228
}
function migrateSizeControls(settings) {
  // HF02b-230: снимок без бросающих геттеров (Object.assign их дёргал).
  const s = {};
  let keys = [];
  try {
    // IS30-230: non-enumerable/Symbol ключи settings не теряются.
    keys = [
      ...Object.getOwnPropertyNames(settings || {}),
      ...Object.getOwnPropertySymbols(settings || {}),
    ];
  } catch {
    keys = [];
  } // недоступный store — дефолты
  for (const k of keys) {
    if (k === '__proto__') continue;
    let desc;
    try {
      desc = Object.getOwnPropertyDescriptor(settings, k);
    } catch {
      continue;
    }
    const v = safeGetLayout(settings, k);
    if (v === undefined && !(desc && 'value' in desc)) continue;
    try {
      Object.defineProperty(s, k, {
        value: v,
        enumerable: !!desc?.enumerable,
        writable: true,
        configurable: true,
      });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  if (migrationDone(s.widgetSizeControlsMigratedPv228)) return { migrated: false, settings: s };
  s.widgetScale = foldSizeControls(
    s.widgetScale,
    s.widgetSize,
    s.widgetFontSize,
    s.widgetTextScale,
  );
  s.widgetSize = 'medium';
  s.widgetFontSize = 'medium';
  s.widgetTextScale = 1;
  s.widgetSizeControlsMigratedPv228 = true;
  return { migrated: true, settings: s };
}

// П24AA-230 (owner escape 14 Dec 2026 15:54 CET): высота окна виджета
// по контенту, без пустой плашки. Раньше окно всегда было 256px:
// контент ~90px сверху, пустота ниже, кнопки fixed bottom:8 у самого
// низа — «кнопки очень низко, плашка огромная пустая». Теперь высота =
// сумма натуральных высот секций + резерв зоны кнопок 52px (П24Z),
// потолок 256 (список танков/полный набор метрик прокручиваются
// внутри, резерв кнопок сохраняется), пол 110 (плашка 58 + резерв).
// Меню/панель, открытые пользователем, могут поднять выше потолка.
const WIDGET_CONTROLS_ZONE_PX = 52;
const WIDGET_CONTENT_MIN_H = 110;
const WIDGET_CONTENT_MAX_H = 256;
const WIDGET_INITIAL_H = 142; // плашка 58 + строка сессии 32 + резерв 52
// П28NU28-NU05: десятичные числовые строки высоты — те же числа, как
// NC01; hex/bool/экспонента не геометрия.
const geoNumLayout = (v) =>
  typeof v === 'number'
    ? v
    : typeof v === 'bigint'
      ? v <= 9007199254740991n && v >= -9007199254740991n
        ? Number(v)
        : NaN
      : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
        ? Number(
            v.trim().replace(',', '.'),
          ) /* DH1846D16-ZGU04 десятичная запятая геометрии — тот же канон, что кламп позиции и масштаб */
        : NaN;
function widgetContentHeight(input) {
  const d = input && typeof input === 'object' ? input : {};
  const g = (k) => safeGetLayout(d, k); // П28MK28-MK05: бросающие геттеры — фолбэк
  // ПDH1746D15-NR05: docked/coarse по значению единым словарём (NC07/KP08), не строго ===true.
  const flagOn = (v) =>
    v === true ||
    v === 1 ||
    v === 1n ||
    (typeof v === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        v.trim().toLowerCase(),
      ));
  if (flagOn(g('docked'))) {
    // П28NU28-NU03: док компенсирует масштаб ниже 100% и в модели, как
    // CSS UP05: сенсорная цель не ниже 44 DIP при 90% (88/0,9), обычный
    // док — 24 DIP. Без scale в входе — прежние 88/48 (контроль C06).
    const scaleN = geoNumLayout(g('scale'));
    const comp = Number.isFinite(scaleN) && scaleN > 0 ? Math.min(1, Math.max(0.9, scaleN)) : 1;
    let dockedH = Math.ceil((flagOn(g('coarse')) ? 88 : 48) / comp); // П26DS-SY04 сенсорный док 2 ряда по 44px
    for (const extraRaw of [g('menuBottom'), g('panelBottom'), g('onboardBottom')]) {
      // П28JY-KJ03: док учитывает онбординг, как меню/панель
      const extra = geoNumLayout(extraRaw);
      if (Number.isFinite(extra) && extra > 0) dockedH = Math.max(dockedH, Math.ceil(extra) + 8);
    }
    return Math.min(840, dockedH);
  }
  const secRaw = g('sections');
  const sections = Array.isArray(secRaw) ? secRaw : [];
  let natural = 0;
  let secLen = 0;
  try {
    secLen = sections.length;
  } catch {
    secLen = 0;
  }
  const secCap =
    secLen; /* ПDH2346D16-ZKP05 кап 256 прятал большую секцию за крошечными: сканируем все, ранний выход по потолку ниже */
  for (let i = 0; i < secCap; i++) {
    const h = geoNumLayout(safeGetLayout(sections, i));
    if (Number.isFinite(h) && h > 0) natural += h;
    if (natural >= WIDGET_CONTENT_MAX_H) break; /* DH2106D16-ZIP05 дальше высота не растёт */
  }
  let height = Math.min(
    WIDGET_CONTENT_MAX_H,
    Math.max(WIDGET_CONTENT_MIN_H, Math.ceil(natural) + WIDGET_CONTROLS_ZONE_PX),
  );
  // П28JB-ZR05: онбординг поверх потолка 256, как меню/панель и док.
  for (const extraRaw of [g('menuBottom'), g('panelBottom'), g('onboardBottom')]) {
    const extra = geoNumLayout(extraRaw);
    if (Number.isFinite(extra) && extra > 0) {
      height = Math.max(height, Math.ceil(extra) + 8);
    }
  }
  // DH1624-KI08: чистая модель не выше капа main (840) — menu/panel
  // с астрономическим низом не дают высоту 1e9.
  return Math.min(840, height);
}
// Тултип виджета живёт в резервной зоне кнопок (ниже строки сессии):
// нативный title позиционировался браузером под курсором и перекрывал
// сессию. Высота тултипа капается зоной, верх не выше низа сессии + 4.
function widgetTooltipTop(input) {
  const d = input && typeof input === 'object' ? input : {};
  const g = (k) => safeGetLayout(d, k); // П28MK28-MK05
  const wh = geoNumLayout(g('windowH'));
  const th = geoNumLayout(g('tipH'));
  const sb = geoNumLayout(g('sessionBottom'));
  const windowH = Number.isFinite(wh) && wh > 0 ? wh : WIDGET_INITIAL_H;
  const rawTip = Number.isFinite(th) && th > 0 ? th : 44;
  const tipH = Math.min(Math.max(0, windowH - 8), rawTip); // П28JY-KJ07: не выше CSS-потолка окна, без пола 44
  const sessionBottom = Number.isFinite(sb) ? sb : null;
  const top = Math.max(0, windowH - tipH - 4);
  // П28JB-ZR03 (заменяет П25BO-230): пузырь растёт вверх от резервной
  // зоны; перекрытие строк временно и честно, текст не прячется и не режется.
  const visible = tipH > 0; // П29PU29-PU06: нулевая высота — не видимый пузырь
  return {
    top,
    tipH,
    visible,
    overlapsSession: visible && sessionBottom != null && top < sessionBottom,
  };
}
function auditWidgetLayout(html, mainJs) {
  const problems = [];
  // П27HM-YJ01 + П28NU28-NU07: детектор смотрит живой код, а не
  // комментарии и не строковые литералы (класс П25CE-OT01): маркеры
  // только в мёртвом тексте гейт не зеленеют. Якоря — код и CSS.
  const h = stripLiveCode(html, true);
  const m = stripLiveCode(mainJs, false);
  if (!/(?<![\w$])wNaturalContentH(?![\w$])/.test(h)) problems.push('no-natural-measure'); // DH0206D17-ZLX07 sweep: якорь целиком
  if (/let h = wFixedGeometry\(\)\.h/.test(h)) problems.push('fixed-256-height');
  const controlsInReserve =
    cssEffectiveDecl(h, '.w-controls', 'position', true) === 'fixed' &&
    cssEffectiveDecl(h, '.w-controls', 'right', true) === '8px' &&
    cssEffectiveDecl(h, '.w-controls', 'bottom', true) ===
      '8px'; /* DH1806D16-ZGE04 поздний override резерва виден */
  if (!controlsInReserve) problems.push('controls-not-in-reserve');
  if (cssEffectiveDecl(h, 'html.w-hover body.widget .w-controls', 'opacity', true) !== '1')
    problems.push('hover-controls-hidden'); /* DH1806D16-ZGE04 */
  // Тело renderWidget — до следующей функции верхнего уровня: конец по
  // комментарию-маркеру после резки комментариев не существует.
  const fnBody = (name) => {
    const start = h.indexOf('function ' + name + '(');
    if (start < 0) return '';
    const rest = h.slice(start + 1);
    const next = rest.search(/\n(?:async )?function [A-Za-z_$]/);
    return next >= 0 ? h.slice(start, start + 1 + next) : h.slice(start);
  };
  const rw = fnBody('renderWidget');
  if (!rw || rw.includes(' title="')) problems.push('native-title-in-widget');
  // Якорь тултипа — живой код positionTip: ветка виджета ставит тултип
  // в резервную зону внизу окна, а не подпись-комментарий о ней.
  const tip = fnBody('positionTip');
  if (
    !tip.includes('if (widget)') ||
    !/tipEl\.style\.top = Math\.max\(0, ih - tipH - 4\)/.test(tip)
  )
    problems.push('tooltip-not-anchored');
  if (cssEffectiveDecl(h, 'body.widget #tooltip', 'pointer-events', true) !== 'none')
    problems.push('tooltip-blocks-controls'); /* DH1806D16-ZGE04 */
  // Фаза 31 (17 Dec 2026): прокрутка длинной подсказки (DH2209D16-ZJP04)
  // разрешена только условным auto от 480px, где max-width тултипа слева
  // от резерва кнопок; безусловный auto на узкой плашке перекрывал кнопки
  // (пол ширины 96px). Любой auto вне этого @media — тот же дефект.
  const tipAuto = [...h.matchAll(/body\.widget #tooltip\s*\{[^}]*pointer-events\s*:\s*auto/g)];
  const tipAutoGuarded = [
    ...h.matchAll(
      /@media\s*\(\s*min-width\s*:\s*(\d+)px\s*\)\s*\{\s*body\.widget #tooltip\s*\{\s*pointer-events\s*:\s*auto\s*\}\s*\}/g,
    ),
  ].filter((m) => Number(m[1]) >= 480).length;
  if (tipAuto.length > tipAutoGuarded && !problems.includes('tooltip-blocks-controls'))
    problems.push('tooltip-blocks-controls');
  if (/height: Math\.ceil\(WidgetLayout\.widgetGeometry\([^)]*\)\.h/.test(m))
    problems.push('main-initial-256');
  // П24BE-MO01 + П27HM-YJ01: комментарии main уже вырезаны выше — имя
  // константы в комментарии не считается заданной высотой. Якорь —
  // живая формула начальной высоты от WIDGET_INITIAL_H (форма
  // startHeightEB), а не литерал прежней записи height: Math.ceil(...).
  if (!/Math\.ceil\([^\n]*WIDGET_INITIAL_H/.test(m))
    problems.push('main-no-content-initial-height');
  return problems;
}

module.exports = {
  WIDGET_GEOMETRY,
  widgetGeometry,
  decimalNum,
  finiteNumOr,
  foldSizeControls,
  migrateSizeControls,
  safeGetLayout,
  WIDGET_CONTROLS_ZONE_PX, // П24AA-230
  WIDGET_CONTENT_MIN_H,
  WIDGET_CONTENT_MAX_H,
  WIDGET_INITIAL_H,
  widgetContentHeight,
  widgetTooltipTop,
  auditWidgetLayout,
};
