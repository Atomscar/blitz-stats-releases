// Blitz Stats 2.2.7, пакет 5 (п.11): украшения виджета — чистые функции
// пресетов, экспорта/импорта раскладки одной строкой, профилей, шрифтов
// и CountUp. Без Electron и сети: всё юнит-тестируется
// (tools/widget-layout.test.cjs). Рендерер не может require — там только
// зеркало CountUp/skeleton, остальное делает main через IPC.
//
// Раскладка — БЕЛЫЙ СПИСОК ключей. Ключи/секреты (apiKey, aiKey,
// geminiKey, лицензия, HWID, ник, позиция, монитор, хоткеи,
// click-through, захват экрана, автозапуск) в раскладку НЕ входят и в
// экспортную строку попасть не могут по построению. Пороги цветов цифр
// тоже не входят: цвета цифр не трогаем (решение пользователя 00:52).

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
];
const VIEWS = ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];
// Шрифты — только встроенные OFL из assets/fonts (fonts.css), локально,
// CSP font-src 'self' не ломается. 'default' = как было (Inter).
const FONT_FAMILIES = [
  ['default', 'Как было (Inter)'],
  ['inter', 'Inter'],
  ['onest', 'Onest'],
  ['manrope', 'Manrope'],
  ['jetbrains', 'JetBrains Mono'],
  ['russo', 'Russo One'],
];
const TEXT_SCALES = [0.9, 1, 1.1, 1.25];
const MAX_PROFILES = 12;
const MAX_PROFILE_NAME = 32;
const EXPORT_PREFIX = 'BLITZW1.';
const EXPORT_MAX_LEN = 8192;

function defaultRows() {
  return [
    { id: 'battles', on: true, sep: true },
    { id: 'damage', on: true, sep: true },
    { id: 'winrate', on: true, sep: false },
    { id: 'survival', on: false, sep: false },
    { id: 'streak', on: false, sep: false },
    { id: 'sessionBattles', on: false, sep: false },
    { id: 'accuracy', on: false, sep: false },
    { id: 'frags', on: false, sep: false },
    { id: 'lifetime', on: false, sep: false },
    { id: 'xp', on: false, sep: false },
    { id: 'spotted', on: false, sep: false },
  ];
}
function rowsWith(onIds, order) {
  const on = new Set(onIds);
  const ids = order || defaultRows().map((r) => r.id);
  const seen = new Set(ids);
  const rest = defaultRows()
    .map((r) => r.id)
    .filter((id) => !seen.has(id));
  return ids.concat(rest).map((id, i, arr) => ({
    id: id,
    on: on.has(id) /* ПВ п.8а: средний урон отключаем */,
    sep: on.has(id) && arr.slice(i + 1).some((x) => on.has(x)),
  }));
}
function allViewsEnabled() {
  const out = {};
  for (const v of VIEWS) out[v] = true;
  return out;
}
function defaultLayout() {
  return {
    view: 'main',
    widgetSize: 'medium',
    widgetScale: 1,
    widgetFontSize: 'medium',
    widgetFontFamily: 'default',
    widgetTextScale: 1,
    widgetOpacity: 0.92,
    widgetStatsOpacity: 1,
    widgetAccent: '',
    widgetPalette: '',
    widgetBg: 'dark',
    widgetIcons: false,
    widgetTiltFree: false,
    widgetShowSession: true,
    widgetShowTank: true,
    widgetRows: defaultRows(),
    widgetViewsEnabled: allViewsEnabled(),
    widgetGoalShow: true,
    widgetSparkline: true,
    widgetHoverDim: false,
    widgetHoverDimLevel: 0.6,
    widgetCountUp: true,
  };
}
const LAYOUT_KEYS = Object.keys(defaultLayout());

// Пресеты — готовые раскладки одной кнопкой. Применяются сразу; ручные
// настройки после пресета — обычные настройки, пресет ничего не держит
// (активный пресет определяется точным совпадением, см. matchPreset).
// «Стрим» НЕ скрывает виджет от захвата экрана — это отдельная галочка
// в настройках, пресет её честно не трогает.
const PRESETS = [
  {
    id: 'standard',
    label: 'Обычный набор',
    hint: 'Как при установке: бои, ср. урон, винрейт',
    layout: defaultLayout(),
  },
  {
    id: 'compact',
    label: 'Компактный набор',
    hint: 'Минимум места: винрейт и ср. урон, масштаб 80%',
    layout: Object.assign(defaultLayout(), {
      view: 'mini',
      widgetScale: 0.8,
      widgetRows: rowsWith(['damage', 'winrate']),
      widgetShowSession: false,
      widgetGoalShow: false,
      widgetSparkline: false,
    }),
  },
  {
    id: 'session',
    label: 'Сессионный набор',
    hint: 'Текущая сессия: бои, урон, винрейт, серия, тренд и цель дня',
    layout: Object.assign(defaultLayout(), {
      view: 'session',
      widgetRows: rowsWith(['battles', 'damage', 'winrate', 'streak']),
    }),
  },
  {
    id: 'stream',
    label: 'Набор для стрима',
    hint: 'Крупно и читаемо на записи: масштаб 130%, непрозрачный фон',
    layout: Object.assign(defaultLayout(), {
      view: 'main',
      widgetScale: 1.3,
      widgetFontFamily: 'manrope',
      widgetOpacity: 1,
      widgetAccent: 'blue',
      widgetRows: rowsWith(['battles', 'damage', 'winrate', 'survival', 'accuracy', 'frags']),
    }),
  },
  {
    id: 'minimum',
    label: 'Минимальный набор',
    hint: 'Только винрейт и ср. урон иконками',
    layout: Object.assign(defaultLayout(), {
      view: 'mini',
      widgetScale: 0.75,
      widgetIcons: true,
      widgetRows: rowsWith(['damage', 'winrate']),
      widgetShowSession: false,
      widgetGoalShow: false,
      widgetSparkline: false,
      widgetHoverDim: true,
      widgetHoverDimLevel: 0.6,
    }),
  },
];
// ПВ п.6+п.7: геометрия окна константна (480x256 CSS-px), размер
// меняет ТОЛЬКО масштаб пользователя (zoom в main): смена вида и цифр
// окно не дёргает, список танков скроллится внутри фиксированной
// высоты. Аргументы оставлены для совместимости вызовов.
const WIDGET_GEOMETRY = { w: 480, h: 256 };
function widgetGeometry() {
  return { w: WIDGET_GEOMETRY.w, h: WIDGET_GEOMETRY.h };
}
// ПВ п.7: одно управление размером. Старые четыре (пресет размера,
// размер шрифта, масштаб цифр, масштаб виджета) сворачиваются в
// масштаб с сохранением видимого размера цифр:
//   размер: 360/440, 440/440, 560/440; шрифт цифр 16/22, 22/22, 26/22;
//   масштаб цифр как есть. Одноразово, guard-флаг в settings.
const SIZE_FACTOR = { compact: 360 / 440, medium: 1, wide: 560 / 440 };
const FONT_FACTOR = { small: 16 / 22, medium: 1, large: 26 / 22 };
function foldSizeControls(scale, size, fontSize, textScale) {
  const ts = Number.isFinite(Number(textScale))
    ? Math.min(1.25, Math.max(0.9, Number(textScale)))
    : 1;
  const factor = (SIZE_FACTOR[size] || 1) * (FONT_FACTOR[fontSize] || 1) * ts;
  const base = Number.isFinite(Number(scale)) ? Number(scale) : 1;
  return Math.min(2, Math.max(0.5, Math.round(base * factor * 100) / 100));
}
function migrateSizeControls(settings) {
  const s = Object.assign({}, settings || {});
  if (s.widgetSizeControlsMigratedPv228 === true) return { migrated: false, settings: s };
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
function presetById(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

function isPlainObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}
function normalizeRowsStrict(rows) {
  if (!Array.isArray(rows)) return null;
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (!isPlainObj(r) || ROW_IDS.indexOf(r.id) < 0 || seen.has(r.id)) return null;
    if (typeof r.on !== 'boolean' || typeof r.sep !== 'boolean') return null;
    seen.add(r.id);
    out.push({ id: r.id, on: r.on, sep: r.sep });
  }
  for (const d of defaultRows()) if (!seen.has(d.id)) out.push(d);
  return out;
}
function normalizeRowsLoose(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Set();
  const out = [];
  for (const r of list) {
    if (!isPlainObj(r) || ROW_IDS.indexOf(r.id) < 0 || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, on: r.on !== false, sep: r.sep === true });
  }
  for (const d of defaultRows()) if (!seen.has(d.id)) out.push(d);
  return out;
}
function normalizeViewsLoose(v) {
  const out = {};
  for (const id of VIEWS) out[id] = !(isPlainObj(v) && v[id] === false); // ПВ п.8б: «Основной» отключаем
  return out;
}

// Нормализация раскладки. strict=true (импорт): неизвестный ключ, битый
// тип или значение вне диапазона — отказ целиком, текущие настройки не
// трогаются. strict=false (текущие настройки/store): мусор чинится
// дефолтами, пользовательские значения не сбрасываются.
function normalizeLayout(input, strict) {
  const fail = (error) => ({ ok: false, error: error, layout: null });
  if (!isPlainObj(input)) return fail('Раскладка должна быть объектом');
  if (strict) {
    for (const k of Object.keys(input)) {
      if (LAYOUT_KEYS.indexOf(k) < 0) return fail('Неизвестный ключ раскладки: ' + k);
    }
  }
  const d = defaultLayout();
  const s = input;
  const pickEnum = (key, allowed) => {
    if (s[key] === undefined) return d[key];
    if (allowed.indexOf(s[key]) >= 0) return s[key];
    return strict ? null : d[key];
  };
  const pickBool = (key) => {
    if (s[key] === undefined) return d[key];
    if (typeof s[key] === 'boolean') return s[key];
    return strict ? null : d[key];
  };
  const pickNum = (key, lo, hi, round) => {
    if (s[key] === undefined) return d[key];
    const n = Number(s[key]);
    if (typeof s[key] !== 'number' || !Number.isFinite(n) || n < lo || n > hi) {
      return strict ? null : clampNum(s[key], lo, hi, d[key]);
    }
    return round ? Math.round(n * round) / round : n;
  };
  const out = {};
  out.view = pickEnum('view', VIEWS);
  out.widgetSize = pickEnum('widgetSize', ['compact', 'medium', 'wide']);
  out.widgetScale = pickNum('widgetScale', 0.5, 2, 20);
  out.widgetFontSize = pickEnum('widgetFontSize', ['small', 'medium', 'large']);
  out.widgetFontFamily = pickEnum(
    'widgetFontFamily',
    FONT_FAMILIES.map((f) => f[0]),
  );
  if (s.widgetTextScale === undefined) out.widgetTextScale = d.widgetTextScale;
  else if (TEXT_SCALES.indexOf(Number(s.widgetTextScale)) >= 0) {
    out.widgetTextScale = Number(s.widgetTextScale);
  } else if (strict) return fail('Масштаб цифр вне списка: ' + s.widgetTextScale);
  else {
    const n = clampNum(s.widgetTextScale, 0.9, 1.25, 1);
    out.widgetTextScale = TEXT_SCALES.reduce((best, x) =>
      Math.abs(x - n) < Math.abs(best - n) ? x : best,
    );
  }
  out.widgetOpacity = pickNum('widgetOpacity', 0, 1, 100);
  out.widgetStatsOpacity = pickNum('widgetStatsOpacity', 0, 1, 100);
  out.widgetAccent = pickEnum('widgetAccent', ['', 'orange', 'blue', 'green', 'purple', 'red']);
  out.widgetPalette = pickEnum('widgetPalette', [
    '',
    'premium',
    'military',
    'neon',
    'light',
    'emerald',
    'ice',
  ]);
  out.widgetBg = pickEnum('widgetBg', ['dark', 'transparent', 'tank']);
  for (const k of [
    'widgetIcons',
    'widgetTiltFree',
    'widgetShowSession',
    'widgetShowTank',
    'widgetGoalShow',
    'widgetSparkline',
    'widgetHoverDim',
    'widgetCountUp',
  ]) {
    out[k] = pickBool(k);
  }
  out.widgetHoverDimLevel = pickNum('widgetHoverDimLevel', 0.45, 0.9, 100);
  if (s.widgetRows === undefined) out.widgetRows = d.widgetRows;
  else if (strict) {
    out.widgetRows = normalizeRowsStrict(s.widgetRows);
    if (!out.widgetRows) return fail('Битый список строк виджета');
  } else out.widgetRows = normalizeRowsLoose(s.widgetRows);
  if (s.widgetViewsEnabled === undefined) out.widgetViewsEnabled = d.widgetViewsEnabled;
  else if (strict) {
    if (!isPlainObj(s.widgetViewsEnabled)) return fail('Битый список видов виджета');
    for (const k of Object.keys(s.widgetViewsEnabled)) {
      if (VIEWS.indexOf(k) < 0 || typeof s.widgetViewsEnabled[k] !== 'boolean') {
        return fail('Битый список видов виджета');
      }
    }
    out.widgetViewsEnabled = normalizeViewsLoose(s.widgetViewsEnabled);
  } else out.widgetViewsEnabled = normalizeViewsLoose(s.widgetViewsEnabled);
  for (const k of LAYOUT_KEYS) {
    if (out[k] === null || out[k] === undefined) return fail('Битое значение: ' + k);
  }
  // ПВ п.7: размер/шрифт/масштаб цифр старой раскладки — в масштаб.
  out.widgetScale = foldSizeControls(
    out.widgetScale,
    out.widgetSize,
    out.widgetFontSize,
    out.widgetTextScale,
  );
  out.widgetSize = 'medium';
  out.widgetFontSize = 'medium';
  out.widgetTextScale = 1;
  // Порядок ключей — канонический (как defaultLayout): равенство и
  // экспорт детерминированы.
  const ordered = {};
  for (const k of LAYOUT_KEYS) ordered[k] = out[k];
  return { ok: true, error: null, layout: ordered };
}

// Текущая раскладка из settings + view (store.widgetView).
function layoutFromSettings(settings, view) {
  const s = settings || {};
  const raw = { view: view || 'main' };
  for (const k of LAYOUT_KEYS) {
    if (k !== 'view' && s[k] !== undefined) raw[k] = s[k];
  }
  return normalizeLayout(raw, false).layout;
}
function layoutsEqual(a, b) {
  const na = normalizeLayout(a || {}, false).layout;
  const nb = normalizeLayout(b || {}, false).layout;
  return JSON.stringify(na) === JSON.stringify(nb);
}
function matchPreset(layout) {
  for (const p of PRESETS) if (layoutsEqual(layout, p.layout)) return p.id;
  return null;
}

// ---------- экспорт/импорт одной строкой ----------
// BLITZW1.<base64url(JSON {v:1,layout})>.<fnv1a32 hex>
// Чексумма ловит обрезанную/подправленную строку до применения.
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}
function exportLayoutString(layout) {
  const norm = normalizeLayout(layout || {}, false).layout;
  const payload = Buffer.from(JSON.stringify({ v: 1, layout: norm }), 'utf8').toString('base64url');
  return EXPORT_PREFIX + payload + '.' + fnv1a(payload);
}
function importLayoutString(str) {
  const fail = (error) => ({ ok: false, error: error, layout: null });
  if (typeof str !== 'string') return fail('Строка раскладки пустая');
  const text = str.trim();
  if (!text) return fail('Строка раскладки пустая');
  if (text.length > EXPORT_MAX_LEN) return fail('Строка раскладки слишком длинная');
  if (text.indexOf(EXPORT_PREFIX) !== 0) {
    return fail('Это не строка раскладки Blitz Stats (нет префикса BLITZW1.)');
  }
  const rest = text.slice(EXPORT_PREFIX.length);
  const dot = rest.lastIndexOf('.');
  if (dot <= 0) return fail('Строка раскладки обрезана (нет контрольной суммы)');
  const payload = rest.slice(0, dot);
  const sum = rest.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[0-9a-f]{8}$/.test(sum)) {
    return fail('Строка раскладки повреждена');
  }
  if (fnv1a(payload) !== sum) return fail('Контрольная сумма не сходится — строка повреждена');
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch (_e) {
    return fail('Строка раскладки повреждена (не читается)');
  }
  if (!isPlainObj(parsed) || parsed.v !== 1 || !isPlainObj(parsed.layout)) {
    return fail('Неподдерживаемая версия строки раскладки');
  }
  for (const k of Object.keys(parsed)) {
    if (k !== 'v' && k !== 'layout') return fail('Лишние данные в строке раскладки');
  }
  const norm = normalizeLayout(parsed.layout, true);
  if (!norm.ok) return fail(norm.error);
  return { ok: true, error: null, layout: norm.layout };
}

// ---------- профили ----------
function cleanProfileName(name) {
  if (typeof name !== 'string') return null;
  const n = name.replace(/\s+/g, ' ').trim();
  if (!n || n.length > MAX_PROFILE_NAME) return null;
  return n;
}
function normalizeProfiles(list) {
  const out = [];
  const seenIds = new Set();
  const seenNames = new Set();
  for (const p of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_PROFILES) break;
    if (!isPlainObj(p)) continue;
    const name = cleanProfileName(p.name);
    const id = typeof p.id === 'string' && p.id && p.id.length <= 64 ? p.id : null;
    if (!name || !id || seenIds.has(id) || seenNames.has(name.toLowerCase())) continue;
    seenIds.add(id);
    seenNames.add(name.toLowerCase());
    out.push({ id: id, name: name, layout: normalizeLayout(p.layout || {}, false).layout });
  }
  return out;
}
function addProfile(list, name, layout, id) {
  const profiles = normalizeProfiles(list);
  const clean = cleanProfileName(name);
  if (!clean) return { ok: false, error: 'Название профиля: 1–' + MAX_PROFILE_NAME + ' символов' };
  if (profiles.length >= MAX_PROFILES) {
    return { ok: false, error: 'Профилей уже ' + MAX_PROFILES + ' — удалите лишний' };
  }
  if (profiles.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'Профиль «' + clean + '» уже есть' };
  }
  const pid = typeof id === 'string' && id ? id : 'p' + Date.now().toString(36);
  profiles.push({ id: pid, name: clean, layout: normalizeLayout(layout || {}, false).layout });
  return { ok: true, error: null, profiles: profiles, id: pid };
}
function renameProfile(list, id, name) {
  const profiles = normalizeProfiles(list);
  const clean = cleanProfileName(name);
  if (!clean) return { ok: false, error: 'Название профиля: 1–' + MAX_PROFILE_NAME + ' символов' };
  const target = profiles.find((p) => p.id === id);
  if (!target) return { ok: false, error: 'Профиль не найден' };
  if (profiles.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'Профиль «' + clean + '» уже есть' };
  }
  target.name = clean;
  return { ok: true, error: null, profiles: profiles };
}
function updateProfile(list, id, layout) {
  const profiles = normalizeProfiles(list);
  const target = profiles.find((p) => p.id === id);
  if (!target) return { ok: false, error: 'Профиль не найден' };
  target.layout = normalizeLayout(layout || {}, false).layout;
  return { ok: true, error: null, profiles: profiles };
}
function removeProfile(list, id) {
  const profiles = normalizeProfiles(list);
  const next = profiles.filter((p) => p.id !== id);
  if (next.length === profiles.length) return { ok: false, error: 'Профиль не найден' };
  return { ok: true, error: null, profiles: next };
}
function matchProfile(list, layout) {
  for (const p of normalizeProfiles(list)) {
    if (layoutsEqual(layout, p.layout)) return p.id;
  }
  return null;
}

// ---------- CountUp (зеркало в рендерере) ----------
// Анимируем только чисто числовые значения вида «61,95%», «1 841»,
// «1,23». Серия «В3», время «2:34», «—» не анимируются. Финальное
// значение — всегда точная исходная строка, промежуточные — только
// по пути от старого значения к новому, без выдуманных цифр за
// пределами отрезка.
function parseCountValue(text) {
  if (typeof text !== 'string') return null;
  const m = text.match(/^(\d{1,3}(?:[  ]\d{3})+|\d+)(?:,(\d+))?(%)?$/);
  if (!m) return null;
  const intPart = m[1].replace(/[  ]/g, '');
  const decimals = m[2] ? m[2].length : 0;
  const value = Number(intPart + (m[2] ? '.' + m[2] : ''));
  if (!Number.isFinite(value)) return null;
  return { value: value, decimals: decimals, suffix: m[3] || '' };
}
function formatCountValue(value, decimals, suffix) {
  const fixed = Number(value).toFixed(decimals);
  const parts = fixed.split('.');
  const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return grouped + (decimals ? ',' + parts[1] : '') + (suffix || '');
}
// t: 0..1. При t>=1 возвращает ТОЧНУЮ финальную строку finalText.
function countUpText(fromText, toText, t) {
  const from = parseCountValue(fromText);
  const to = parseCountValue(toText);
  if (!from || !to || from.suffix !== to.suffix || from.decimals !== to.decimals) return toText;
  if (!(t < 1)) return toText;
  if (t <= 0) return fromText;
  const eased = 1 - (1 - t) ** 3;
  const value = from.value + (to.value - from.value) * eased;
  return formatCountValue(value, to.decimals, to.suffix);
}
function shouldCountUp(opts) {
  const o = opts || {};
  if (o.enabled === false) return false;
  if (o.reducedMotion) return false;
  if (o.settingsPreview) return false;
  if (!o.fromText || o.fromText === o.toText) return false;
  const from = parseCountValue(o.fromText);
  const to = parseCountValue(o.toText);
  return !!from && !!to && from.suffix === to.suffix && from.decimals === to.decimals;
}

// Skeleton — только честная загрузка: аккаунт выбран, карьеры ещё нет,
// идёт запрос (или ещё не было ни успешных данных, ни ошибки). Пустая
// сессия «Ожидание боёв...» skeleton-ом НЕ заменяется: там данные уже
// есть, боёв просто не было.
function shouldShowSkeleton(opts) {
  const o = opts || {};
  if (!o.hasAccount || o.hasCareer) return false;
  if (o.loading) return true;
  return !o.hasGoodData && !o.hasError;
}

module.exports = {
  ROW_IDS: ROW_IDS,
  VIEWS: VIEWS,
  FONT_FAMILIES: FONT_FAMILIES,
  TEXT_SCALES: TEXT_SCALES,
  MAX_PROFILES: MAX_PROFILES,
  PRESETS: PRESETS,
  presetById: presetById,
  WIDGET_GEOMETRY: WIDGET_GEOMETRY,
  widgetGeometry: widgetGeometry,
  foldSizeControls: foldSizeControls,
  migrateSizeControls: migrateSizeControls,
  defaultLayout: defaultLayout,
  normalizeLayout: normalizeLayout,
  layoutFromSettings: layoutFromSettings,
  layoutsEqual: layoutsEqual,
  matchPreset: matchPreset,
  exportLayoutString: exportLayoutString,
  importLayoutString: importLayoutString,
  cleanProfileName: cleanProfileName,
  normalizeProfiles: normalizeProfiles,
  addProfile: addProfile,
  renameProfile: renameProfile,
  updateProfile: updateProfile,
  removeProfile: removeProfile,
  matchProfile: matchProfile,
  parseCountValue: parseCountValue,
  formatCountValue: formatCountValue,
  countUpText: countUpText,
  shouldCountUp: shouldCountUp,
  shouldShowSkeleton: shouldShowSkeleton,
};
