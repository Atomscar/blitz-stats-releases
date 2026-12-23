// widget-layout-base230.js — распил widget-layout.js до капа 560
// (2.3.4, заморозка релиза): константы раскладки, дефолтная раскладка
// и нормализация строк/видов-bool вынесены дословно из
// widget-layout.js, без изменения поведения. API widget-layout
// прежний: он реэкспортирует константы отсюда (===).
const { safeGetLayout } = require('./widget-layout-core230.js');
const { looseBool: looseBoolStrict } = require('./strict-num230.js'); // Ф38-A дедуп loose-bool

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
const VIEWS = Object.freeze(['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post']);
// CSP font-src 'self' не ломается. 'default' = как было (Inter).
const FONT_FAMILIES = Object.freeze(
  [
    ['default', 'Inter'],
    ['onest', 'Onest'],
    ['manrope', 'Manrope'],
    ['jetbrains', 'JetBrains Mono'],
    ['russo', 'Russo One'],
  ].map((f) => Object.freeze(f)),
);
const TEXT_SCALES = Object.freeze([0.9, 1, 1.1, 1.25]);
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
    widgetCustomPalette: null, // DH1549-JP05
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
    widgetColorThresholds: null, // П23BN-FU07: пороги цветов — часть раскладки пресета/профиля
  };
}
const LAYOUT_KEYS = Object.keys(defaultLayout());

function isPlainObj(v) {
  // IH06/IH15/IH16-230: plain object — proto Object.prototype/null; Date и объект только с наследованными ключами раскладкой не
  // являются.
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  try {
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  } catch {
    return false;
  }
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
    // HF01a-230: strict — бросающий геттер строки = отказ, не throw.
    const id = safeGetLayout(r, 'id'),
      on = safeGetLayout(r, 'on'),
      sep = safeGetLayout(r, 'sep');
    // JQ03-230: меняющийся getter строки в strict — отказ.
    if (!['id', 'on', 'sep'].every((k, i) => Object.is(safeGetLayout(r, k), [id, on, sep][i])))
      return null;
    let keys;
    try {
      // JT-230: Symbol/non-enumerable ключи строки — чужие в strict
      keys = [...Object.getOwnPropertyNames(r), ...Object.getOwnPropertySymbols(r)];
    } catch {
      return null;
    }
    if (!isPlainObj(r) || ROW_IDS.indexOf(id) < 0 || seen.has(id)) return null;
    if (keys.some((k) => k !== 'id' && k !== 'on' && k !== 'sep')) return null;
    if (typeof on !== 'boolean' || typeof sep !== 'boolean') return null;
    seen.add(id);
    out.push({ id: id, on: on, sep: sep });
  }
  for (const d of defaultRows()) {
    if (seen.has(d.id)) continue;
    // Частичный список строк в strict — отказ (молчаливый сброс чужих настроек в дефолт), кроме боевых строк: их не было в экспортах до
    // ПВИД2-229, legacy-строка добирается выключенными.
    if (BATTLE_ROW_IDS.indexOf(d.id) < 0) return null;
    out.push(d);
  }
  return out;
}
// ПBO7-230: loose-bool из синка: 'false'/0/'0' — выключено.
function looseBool(v, fallback) {
  const b = looseBoolStrict(v); // Ф38-A дедуп loose-bool
  return b == null ? fallback : b;
}
function normalizeRowsLoose(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const byId = new Map();
  const out = [];
  // LG09: скан ограничен 1000 строками — flood не вешает.
  for (let ri = 0; ri < list.length && ri < 1000; ri++) {
    const r = safeGetLayout(list, String(ri));
    // IH17-230: снимок полей один раз — меняющийся getter id не протаскивает id вне ROW_IDS между проверкой и записью.
    const rid = safeGetLayout(r, 'id');
    const ron = safeGetLayout(r, 'on');
    const rsep = safeGetLayout(r, 'sep');
    const cid =
      typeof rid === 'string'
        ? ROW_IDS.find((x) => x.toLowerCase() === rid.trim().toLowerCase())
        : null; /* DH1846D16-ZGU03 id строки с пробелами и регистром — та же строка, как виды; дубли после канона — последнее явное значение */
    if (!isPlainObj(r) || !cid) continue;
    const prev = byId.get(cid);
    if (prev) {
      // ПВИД2-229: дубль в loose-store — последнее явное значение побеждает (как повторная запись настройки), позиция — первая. В
      // strict-импорте дубль по-прежнему отказ целиком. FB04: отсутствующее поле дубля не сбрасывает явную настройку.
      prev.on = looseBool(ron, prev.on);
      prev.sep = looseBool(rsep, prev.sep);
      continue;
    }
    const row = {
      id: cid,
      on: looseBool(ron, true),
      sep: looseBool(rsep, false),
    };
    byId.set(row.id, row);
    out.push(row);
  }
  for (const d of defaultRows()) if (!byId.has(d.id)) out.push(d);
  return out;
}

module.exports = {
  ROW_IDS,
  VIEWS,
  FONT_FAMILIES,
  TEXT_SCALES,
  MAX_PROFILES,
  MAX_PROFILE_NAME,
  EXPORT_PREFIX,
  EXPORT_MAX_LEN,
  defaultRows,
  rowsWith,
  allViewsEnabled,
  defaultLayout,
  LAYOUT_KEYS,
  isPlainObj,
  clampNum,
  normalizeRowsStrict,
  looseBool,
  normalizeRowsLoose,
};
