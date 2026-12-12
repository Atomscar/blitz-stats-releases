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
  // ПВИД2-229: боевые строки последнего боя — тот же список, что в
  // main.js/renderer/widget-reliability.js (14). Раньше layout знал 11
  // и пресет/профиль/экспорт молча выключали включённые боевые строки.
  'battleDamage',
  'battleAssist',
  'battleBlocked',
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
    { id: 'battleDamage', on: false, sep: false },
    { id: 'battleAssist', on: false, sep: false },
    { id: 'battleBlocked', on: false, sep: false },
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

const WidgetCountup = require('./widget-countup.js'); // пресеты+CountUp вынесены (ratchet)
const PRESETS = WidgetCountup.buildPresets(defaultLayout, rowsWith);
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
// ПВИД2-229: Number(null)=0 и Number('')=0 сжимали виджет вдвое/на 10%
// от битого store. Отсутствующее/мусорное значение = нейтральный 1;
// числовая строка из legacy-store по-прежнему принимается.
function finiteNumOr(v, fallback) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}
function foldSizeControls(scale, size, fontSize, textScale) {
  const ts = Math.min(1.25, Math.max(0.9, finiteNumOr(textScale, 1)));
  // AF21: 'constructor'/'__proto__' из битого store — не факторы:
  // SIZE_FACTOR['constructor'] это функция, масштаб становился NaN.
  const sizeFactor = Object.hasOwn(SIZE_FACTOR, size) ? SIZE_FACTOR[size] : 1;
  const fontFactor = Object.hasOwn(FONT_FACTOR, fontSize) ? FONT_FACTOR[fontSize] : 1;
  const factor = sizeFactor * fontFactor * ts;
  const base = finiteNumOr(scale, 1);
  return Math.min(2, Math.max(0.5, Math.round(base * factor * 100) / 100));
}
// Guard одноразовой миграции: true и строка 'true' (сериализация в
// store) одинаково означают «уже сделано» — повторная миграция не
// должна сбрасывать включённое пользователем (урок 2.2.6, ПВИД2-229).
function migrationDone(v) {
  // ПJ-МИГР230: единый migrationDone — true/'true'/1 во всех миграциях.
  return v === true || v === 1 || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
}
function migrateSizeControls(settings) {
  const s = Object.assign({}, settings || {});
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
function presetById(id) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return null;
  // ПВИД2-229: копия, а не ссылка — правка возвращённого layout не
  // должна портить сам пресет на всю сессию.
  return { id: p.id, label: p.label, hint: p.hint, layout: JSON.parse(JSON.stringify(p.layout)) };
}

function isPlainObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}
const BATTLE_ROW_IDS = ['battleDamage', 'battleAssist', 'battleBlocked'];
function normalizeRowsStrict(rows) {
  if (!Array.isArray(rows)) return null;
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (!isPlainObj(r) || ROW_IDS.indexOf(r.id) < 0 || seen.has(r.id)) return null;
    if (Object.keys(r).some((k) => k !== 'id' && k !== 'on' && k !== 'sep')) return null;
    if (typeof r.on !== 'boolean' || typeof r.sep !== 'boolean') return null;
    seen.add(r.id);
    out.push({ id: r.id, on: r.on, sep: r.sep });
  }
  for (const d of defaultRows()) {
    if (seen.has(d.id)) continue;
    // Частичный список строк в strict — отказ (молчаливый сброс чужих
    // настроек в дефолт), кроме боевых строк: их не было в экспортах
    // до ПВИД2-229, legacy-строка добирается выключенными.
    if (BATTLE_ROW_IDS.indexOf(d.id) < 0) return null;
    out.push(d);
  }
  return out;
}
function normalizeRowsLoose(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const byId = new Map();
  const out = [];
  for (const r of list) {
    if (!isPlainObj(r) || ROW_IDS.indexOf(r.id) < 0) continue;
    const prev = byId.get(r.id);
    if (prev) {
      // ПВИД2-229: дубль в loose-store — последнее явное значение
      // побеждает (как повторная запись настройки), позиция — первая.
      // В strict-импорте дубль по-прежнему отказ целиком.
      prev.on = r.on !== false;
      prev.sep = r.sep === true;
      continue;
    }
    const row = { id: r.id, on: r.on !== false, sep: r.sep === true };
    byId.set(r.id, row);
    out.push(row);
  }
  for (const d of defaultRows()) if (!byId.has(d.id)) out.push(d);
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
    // ПВИД2-229: частичная раскладка в strict — отказ целиком, а не
    // молчаливый сброс отсутствующих ключей в дефолт поверх чужих
    // настроек. Легитимные источники (экспорт, пресет, профиль) всегда
    // несут все ключи.
    for (const k of LAYOUT_KEYS) {
      if (input[k] === undefined) return fail('Неполная раскладка: нет ключа ' + k);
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
    // AF22: null/bool/'' — не 0 (Number(null)=0 делал виджет невидимым);
    // число вне диапазона в loose клампим, мусор — дефолт.
    let n = null;
    if (typeof s[key] === 'number' && Number.isFinite(s[key])) n = s[key];
    else if (
      typeof s[key] === 'string' &&
      s[key].trim() !== '' &&
      Number.isFinite(Number(s[key]))
    ) {
      n = Number(s[key]);
      if (strict) return null;
    }
    if (n == null) return strict ? null : d[key];
    if (n < lo || n > hi) return strict ? null : clampNum(n, lo, hi, d[key]);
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
  else if (typeof s.widgetTextScale === 'number' && TEXT_SCALES.indexOf(s.widgetTextScale) >= 0) {
    out.widgetTextScale = s.widgetTextScale;
  } else if (strict) return fail('Масштаб цифр вне списка: ' + s.widgetTextScale);
  else {
    const n = Math.min(1.25, Math.max(0.9, finiteNumOr(s.widgetTextScale, 1)));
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
    for (const k of VIEWS) {
      if (s.widgetViewsEnabled[k] === undefined) return fail('Неполный список видов виджета');
    }
    out.widgetViewsEnabled = normalizeViewsLoose(s.widgetViewsEnabled);
  } else out.widgetViewsEnabled = normalizeViewsLoose(s.widgetViewsEnabled);
  for (const k of LAYOUT_KEYS) {
    if (out[k] === null || out[k] === undefined) return fail('Битое значение: ' + k);
  }
  // AF24: вид, выключенный в viewsEnabled, не может быть текущим:
  // strict — отказ, loose — первый включённый вид (main в приоритете).
  if (out.widgetViewsEnabled[out.view] === false) {
    if (strict) return fail('Вид виджета выключен в списке видов: ' + out.view);
    out.view =
      VIEWS.find((v) => v === 'main' && out.widgetViewsEnabled[v]) ||
      VIEWS.find((v) => out.widgetViewsEnabled[v]) ||
      'main';
    if (out.widgetViewsEnabled[out.view] === false) out.widgetViewsEnabled[out.view] = true;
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
  // ПВИД2-229: равенство — только двух полных валидных раскладок.
  // Раньше null/мусор нормализовался в дефолт и совпадал со
  // «стандартом» — подсветка активного пресета/профиля врала.
  if (!isPlainObj(a) || !isPlainObj(b)) return false;
  const na = normalizeLayout(a, true);
  const nb = normalizeLayout(b, true);
  if (!na.ok || !nb.ok) return false;
  return JSON.stringify(na.layout) === JSON.stringify(nb.layout);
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
  // AF23: лимит — в кодовых точках (17 emoji = 17 символов, не 34), а
  // lone surrogate — битое имя, отказ.
  if (!n || [...n].length > MAX_PROFILE_NAME) return null;
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(n)) return null;
  // ПВИД2-229: bidi-override/isolate, zero-width и управляющие символы
  // подделывают имя профиля (визуально то же, байты другие) — отказ.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие и bidi-символы в имени профиля запрещены намеренно
  if (/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/.test(n)) {
    return null;
  }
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
  // ПВИД2-229: явный id обязан сохраняться при чтении профилей
  // (normalizeProfiles: строка 1–64, без дублей) — иначе «сохранён»
  // врёт и профиль исчезает. Пустой id генерируем сами, без дубля.
  let pid = id;
  if (pid === undefined || pid === null || pid === '') {
    pid = 'p' + Date.now().toString(36);
    while (profiles.some((p) => p.id === pid)) {
      pid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
  } else if (typeof pid !== 'string' || pid.length > 64) {
    return { ok: false, error: 'Битый идентификатор профиля' };
  } else if (profiles.some((p) => p.id === pid)) {
    return { ok: false, error: 'Профиль с таким идентификатором уже есть' };
  }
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

const { parseCountValue, formatCountValue, countUpText, shouldCountUp, shouldShowSkeleton } =
  WidgetCountup; // CountUp/skeleton — widget-countup.js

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
