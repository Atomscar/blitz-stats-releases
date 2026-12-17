// widget-drag230.js — ручное перетаскивание плашки виджета за любое
// свободное место (П24X-230, owner escape 14 Dec 2026 15:51 CET).
// Чистые правила без Electron: зоны click-through, жест клик/drag,
// позиция по экранной дельте, snap только после отпускания и
// детектор класса для гейта widget-drag. Вынесено из widget-ux230.js
// (лимит модуля 600 строк), API реэкспортируется оттуда.

// Зоны окна: вся видимая плашка (полоса цифр, строка сессии, танки,
// совет, тильт, устаревание, онбординг, кнопки, ручка, меню) всегда
// принимает клики — за любое её место виджет перетаскивается вручную
// (owner escape 14 Dec 2026 15:51 CET). Сквозной режим пропускает
// клики только по пустому резерву окна вне плашки, в том числе при
// фоне 0%: цифры видны — значит, за них можно тянуть.
const {
  stripLiveCode,
  cssEffectiveDecl,
  stripConditionalCss,
} = require('./widget-audit-core230.js'); /* DH2106D16-ZIP01 */ /* DH1806D16-ZGE04 */
const INTERACTIVE_SELECTORS = Object.freeze([
  '.w-controls',
  '.w-grip',
  '.w-strip',
  '.w-sub',
  '.w-tanks',
  '.w-advice',
  '.w-tilt',
  '.w-stale',
  '.w-onboard',
  '.w-delta-row',
  '.w-skel-note',
  '.w-settings',
  '.w-menu',
  'button',
  'input',
  'select',
  'textarea',
  'a[href]',
]);

// П28JJ-ZT06: единый разбор флага по значению, как autoPhaseOn
// widget-reliability: 'true'/1/'yes'/'on' из синка/импорта — включено,
// а не «не закреплено». Все флаги модуля — только через flagOn.
// П28MK28-MK05: бросающий геттер входа — честный фолбэк, не исключение.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function flagOn(v) {
  // ПDH1746D15-NR01: единый словарь string-bool продукта (KP08), как виды/попап.
  return (
    v === true ||
    v === 1 ||
    v === 1n ||
    (typeof v === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        v.trim().toLowerCase(),
      ))
  );
}

// П28OM28DH-OM06: присутствующий мусорный флаг блокировки — флаг есть
// (fail-closed, как flagBlocks синка сессии); явное выключение — нет.
function flagBlocks(v) {
  if (flagOn(v)) return true;
  if (typeof v === 'string')
    return ![
      'false',
      '0',
      'no',
      'n',
      'off',
      '',
      'disabled',
      'нет',
      'не',
      'выкл',
      'выключено',
    ].includes(v.trim().toLowerCase());
  return v != null && v !== false && v !== 0 && v !== 0n;
}

function ignoreMouseForZone(clickThrough, overInteractive) {
  if (!flagOn(clickThrough)) return false;
  // П29PU29-PU07: присутствующий мусор зоны — fail-closed (плашка
  // кликабельна), как locked/manualDragActive через flagBlocks.
  return !flagBlocks(overInteractive);
}

// Ручное перетаскивание плашки (П24X-230): -webkit-app-region: drag
// не покрывал цифры-ссылки (.w-goto были no-drag), ручку (no-drag без
// перемещения окна) и строки под плашкой в сквозном режиме — владелец
// не мог тянуть виджет ни за какое место. Теперь жест ведёт рендерер
// pointer-событиями, окно двигает main по экранной дельте; клик без
// движения остаётся кликом (переход по цифре, карточка танка).
const DRAG_THRESHOLD_PX = 4;

function dragGestureDecision(input) {
  const d = input && typeof input === 'object' ? input : {};
  const btn = safeGet(d, 'button');
  const btnNum =
    typeof btn === 'number'
      ? btn
      : typeof btn === 'bigint' && btn <= 9007199254740991n && btn >= -9007199254740991n
        ? Number(btn)
        : typeof btn === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(btn.trim())
          ? Number(btn.trim().replace(',', '.'))
          : NaN; /* DH2239D16-ZJW07 левая кнопка десятичным каноном ' 0 '/'+0'/'00', как decideMouseUp */
  if (btnNum !== 0 || flagBlocks(safeGet(d, 'locked'))) return 'ignore';
  const dxv = safeGet(d, 'dx');
  const dyv = safeGet(d, 'dy');
  const deltaNum = (v) =>
    typeof v === 'number' && Number.isFinite(v)
      ? v
      : typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
        ? Number(v)
        : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
          ? Number(v.trim().replace(',', '.'))
          : 0; /* DH1846D16-ZGU07 смещение жеста десятичным каноном, как кнопка строкой; мусор не двигает окно */
  const dx = deltaNum(dxv);
  const dy = deltaNum(dyv);
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX ? 'drag' : 'pending';
}

function manualDragPos(session, point) {
  const bounded = (v) => {
    const n =
      typeof v === 'number'
        ? v
        : typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
          ? Number(v)
          : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
            ? Number(v.trim().replace(',', '.'))
            : NaN; /* DH1846D16-ZGU07 sweep: координаты жеста тем же каноном */
    return Number.isFinite(n) && Math.abs(n) <= 200000 ? n : null;
  };
  const ss = safeGet(session, 'startScreen');
  const sp = safeGet(session, 'startPos');
  const sx = bounded(safeGet(ss, 'x'));
  const sy = bounded(safeGet(ss, 'y'));
  const wx = bounded(safeGet(sp, 'x'));
  const wy = bounded(safeGet(sp, 'y'));
  const px = bounded(safeGet(point, 'x'));
  const py = bounded(safeGet(point, 'y'));
  if (sx === null || sy === null || wx === null || wy === null || px === null || py === null) {
    return null;
  }
  // П25CE-OT09: результат ограничен разумным объединением дисплеев:
  // входы по 200000 давали x=600000 и окно терялось вне всех экранов
  // (позиция сохранялась на drag-end). 100000 px — с запасом на
  // много мониторов 8K, обычный drag по двум мониторам не ужимается.
  const clamp = (v) =>
    Math.max(
      -200000,
      Math.min(200000, Math.round(v)),
    ); /* DH2026D16-ZII01 единый кап геометрии 200000 */
  return { x: clamp(wx + (px - sx)), y: clamp(wy + (py - sy)) };
}

// Прилипание к 9 точкам и краям — только после отпускания: посреди
// ручного drag (пауза с зажатой кнопкой) окно не телепортируется
// из-под курсора, а без движения snap позицию не трогает.
function snapAfterDragDecision(input) {
  const d = input && typeof input === 'object' ? input : {};
  return (
    !flagBlocks(safeGet(d, 'manualDragActive')) && // П28OM28DH-OM06
    !flagBlocks(safeGet(d, 'locked')) &&
    flagOn(safeGet(d, 'moved'))
  );
}

// Детектор класса П24X-230 для гейта: плашка обязана тащиться за
// любое свободное место ручным жестом. Возвращает список проблем;
// пустой список — класс закрыт. Seeded negative в unit-тесте фронта X
// кормит сюда сломанные фикстуры и требует поименных проблем.
function auditWidgetDrag(html, mainJs, preloadJs, validator) {
  // П28MK28-MK04
  const problems = [];
  // П25CE-OT01 + П28NU28-NU07: детектор смотрит живой код, а не
  // комментарии и не строковые литералы: зоны и обработчики только в
  // /* */, <!-- -->, // или JS-строках — не живые, гейт не зеленеет.
  const h = stripLiveCode(html, true);
  const m = stripLiveCode(mainJs, false);
  const pre = stripLiveCode(preloadJs, false);
  // П25CE-OT01: CSS-правила разбираются как правила: групповые
  // селекторы через запятую, пробелы вокруг двоеточия и скобок —
  // '.w-strip, .w-sub { -webkit-app-region: drag; }' тот же drag,
  // что компактная запись без пробелов.
  const appRegionRules = [];
  for (const rule of stripConditionalCss(h).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    /* DH2106D16-ZIP01 */
    const decl = /-webkit-app-region\s*:\s*(drag|no-drag)\b/.exec(rule[2]);
    if (!decl) continue;
    for (const sel of rule[1].split(',')) {
      appRegionRules.push({ sel: sel.trim().replace(/\s+/g, ' '), value: decl[1] });
    }
  }
  const selectorHits = (sel, target) =>
    sel === target ||
    sel.endsWith(' ' + target) ||
    sel.endsWith('>' + target) ||
    sel.startsWith(target + '.') ||
    sel.startsWith(target + '#') ||
    sel.startsWith(target + ':') ||
    sel.startsWith(target + '[');
  const hasRegion = (target, value) =>
    appRegionRules.some((r) => r.value === value && selectorHits(r.sel, target));
  if (hasRegion('.w-strip', 'drag')) problems.push('strip-app-region-drag');
  if (hasRegion('body.widget #app', 'drag')) problems.push('app-app-region-drag');
  if (hasRegion('.w-item.w-goto', 'no-drag')) problems.push('goto-no-drag');
  if (hasRegion('.w-grip', 'no-drag')) problems.push('grip-no-drag');
  /* DH1806D16-ZGE04: поздний override того же селектора в drag мёртвый no-drag не зеленеет */
  if (cssEffectiveDecl(h, '.w-item.w-goto', '-webkit-app-region', true) === 'drag')
    problems.push('goto-app-region-drag-override');
  if (cssEffectiveDecl(h, '.w-grip', '-webkit-app-region', true) === 'drag')
    problems.push('grip-app-region-drag-override');
  // DH0206D17-ZLX07: якоря-идентификаторы целиком, не подстрокой
  // (widgetManualDragStartFAKE — не обработчик перетаскивания).
  const hasIdent = (text, name) => new RegExp('(?<![\\w$])' + name + '(?![\\w$])').test(text);
  if (!hasIdent(h, 'widgetManualDragStart')) problems.push('renderer-no-manual-drag');
  if (!hasIdent(h, 'wDragSuppressClickUntil')) problems.push('renderer-no-click-suppress');
  // RH05-0026: зоны разбираются из живого списка hitSel обработчика,
  // а не подстрокой по файлу: селекторы в CSS зону не доказывают.
  const hitSelMatch = /(?:const|let|var)\s+hitSel\s*=\s*(['"`])([^'"`]*)\1/.exec(
    h,
  ); /* DH2106D16-ZIP17 кавычки живого списка не смысл */
  const liveZones = hitSelMatch
    ? hitSelMatch[2]
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
  if (!hitSelMatch) problems.push('zone-hitsel-missing');
  for (const sel of INTERACTIVE_SELECTORS) {
    if (!liveZones.includes(sel)) problems.push('zone-missing-' + sel);
  }
  if (/bg0\s*\?/.test(h)) problems.push('zone-bg0-click-through'); // П28NU28-NU07: строка селектора вырезана, якорь — живой тернарный bg0
  for (const ch of [
    'widget-manual-drag-start',
    'widget-manual-drag-move',
    'widget-manual-drag-end',
  ]) {
    if (!new RegExp('ipcMain\\.handle\\(\\s*[\'"`]' + ch + '[\'"`]').test(m))
      problems.push('main-missing-' + ch); /* DH2106D16-ZIP17 */
  }
  if (!hasIdent(m, 'widgetManualDrag')) problems.push('main-no-manual-session'); // DH0206D17-ZLX07
  // П27GT-WV07: детектор смотрит тело обработчика конца жеста целиком
  // (до следующего ipcMain.handle), а не первые 900 символов: длинные
  // комментарии поколения жеста не делают здоровый main красным, а
  // saveWidgetPos() в чужом обработчике ниже проблему не маскирует.
  const dragEndMatch = /ipcMain\.handle\(\s*['"`]widget-manual-drag-end['"`]/.exec(
    m,
  ); /* DH2106D16-ZIP17 */
  const dragEndAt = dragEndMatch ? dragEndMatch.index : -1;
  const dragEndNext = dragEndAt >= 0 ? m.indexOf('ipcMain.handle(', dragEndAt + 10) : -1;
  const dragEndBody =
    dragEndAt >= 0 ? m.slice(dragEndAt, dragEndNext > dragEndAt ? dragEndNext : undefined) : '';
  if (!/(?<![\w$])saveWidgetPos\s*\(\s*\)/.test(dragEndBody)) {
    // DH0206D17-ZLX07
    problems.push('main-no-save-on-drag-end');
  }
  if (!hasIdent(pre, 'widgetManualDragMove')) problems.push('preload-no-manual-drag'); // DH0206D17-ZLX07
  // П28MK28-MK04: контракт payload рендерер→preload→валидатор→main:
  // реальные формы жеста с seq обязаны проходить валидатор IPC, иначе
  // детектор красный (false-green MK01). validator — функция
  // validateIpcPayload или исходник ipc-validate.js; без аргумента
  // берётся настоящий соседний модуль.
  const forms = [
    ['widget-manual-drag-start', { x: 100, y: 100, seq: 1 }],
    ['widget-manual-drag-move', { x: 140, y: 120, seq: 1 }],
    ['widget-manual-drag-end', { x: 140, y: 120, seq: 1 }],
    ['widget-manual-drag-end', { cancelled: true, seq: 1 }],
  ];
  let validate = typeof validator === 'function' ? validator : null;
  if (!validate && typeof validator !== 'string') {
    try {
      validate = require('./ipc-validate.js').validateIpcPayload;
    } catch {
      validate = null;
    }
  }
  if (validate) {
    const ok = forms.every(([ch, payload]) => {
      try {
        const r = validate(ch, [payload]);
        return !!(r && r.ok);
      } catch {
        return false;
      }
    });
    if (!ok) problems.push('drag-payload-seq-rejected');
    // Seeded-контракт: лишнее поле по-прежнему отказ, не «всё разрешено».
    try {
      const bad = validate('widget-manual-drag-start', [{ x: 1, y: 2, seq: 1, evil: 1 }]);
      if (bad && bad.ok) problems.push('drag-payload-extra-field-allowed');
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      /* отказ исключением — тоже отказ */
    }
  } else if (typeof validator === 'string') {
    const vs = stripLiveCode(validator, false);
    for (const ch of [
      'widget-manual-drag-start',
      'widget-manual-drag-move',
      'widget-manual-drag-end',
    ]) {
      const m2 = new RegExp('[\'"`]' + ch + '[\'"`]\\s*:\\s*\\[([^\\]]*)\\]').exec(
        vs,
      ); /* DH2106D16-ZIP17 */
      if (!m2 || !/'seq'/.test(m2[1])) problems.push('drag-payload-seq-not-allowlisted-' + ch);
    }
  } else problems.push('drag-payload-contract-unverified');
  if (
    /(?<![\w$])seq\s*:\s*wDragCurrentSeq(?![\w$])/.test(h) &&
    !/(?<![\w$])point\.seq(?![\w$])/.test(m)
  )
    // DH0206D17-ZLX07
    problems.push('main-ignores-drag-seq');
  return problems;
}

module.exports = {
  INTERACTIVE_SELECTORS,
  DRAG_THRESHOLD_PX,
  flagOn,
  ignoreMouseForZone,
  dragGestureDecision,
  manualDragPos,
  snapAfterDragDecision,
  auditWidgetDrag,
};
