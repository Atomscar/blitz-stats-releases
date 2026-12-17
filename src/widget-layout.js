// Blitz Stats 2.2.7, пакет 5 (п.11): украшения виджета — чистые функции пресетов, экспорта/импорта раскладки одной строкой, профилей,
// шрифтов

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

const WidgetCountup = require('./widget-countup.js'); // пресеты+CountUp вынесены (ratchet)
const PRESETS = WidgetCountup.buildPresets(defaultLayout, rowsWith);
// ПBO7-230: экспортированные пресеты/геометрия неизменяемы снаружи.
function deepFreeze(v) {
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) deepFreeze(v[k]);
    Object.freeze(v);
  }
  return v;
}
deepFreeze(PRESETS);
// Геометрия/масштаб/миграция размера и safeGetLayout —
// widget-layout-core230.js (headroom-распил, дословно).
const {
  WIDGET_GEOMETRY,
  widgetGeometry,
  decimalNum,
  finiteNumOr,
  foldSizeControls,
  migrateSizeControls,
  safeGetLayout,
} = require('./widget-layout-core230.js');
function presetById(id) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return null;
  // ПВИД2-229: копия, а не ссылка — правка возвращённого layout не должна портить сам пресет на всю сессию.
  return { id: p.id, label: p.label, hint: p.hint, layout: JSON.parse(JSON.stringify(p.layout)) };
}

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
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === 1n) return true; // П29QE29-QE05 bigint синка
  if (v === 0 || v === 0n) return false;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    // П28LS28-LV01: единый словарь string-bool с ядром видов (KP08).
    if (['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(t))
      return true;
    if (['false', '0', 'no', 'n', 'off', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(t))
      return false;
  }
  return fallback;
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
function normalizeViewsLoose(v) {
  const out = {};
  // ПBO7-230 + П27HM-YJ05: те же входы, что ядро enabledWidgetViews, —
  // панель/цикл и раскладка/профиль не расходятся: Map — карта
  // id->флаг, Set/массив/строка — список включённых, регистр и пробелы
  // id и ключей вид не теряют, значения читаются по значению
  // ('false'/0/мусор присутствующий вид не воскрешают).
  if (v instanceof Map) {
    const byId = {};
    try {
      for (const [k, val] of v) {
        if (typeof k !== 'string') continue;
        const id = k.trim().toLowerCase();
        if (VIEWS.indexOf(id) >= 0) byId[id] = val; // дубли регистра — последний, как ядро
      }
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      // Бросающая Map — как отсутствие значений: виды включены.
    }
    for (const id of VIEWS)
      out[id] = Object.hasOwn(byId, id) ? looseBool(byId[id], false) || byId[id] === 1n : true;
    return out;
  }
  if (typeof v === 'string' && looseBool(v, null) !== null) {
    const onZFT = looseBool(v, false); /* DH1726D16-ZFT01 строка-bool — все виды */
    for (const id of VIEWS) out[id] = onZFT;
    return out;
  }
  if (Array.isArray(v) || typeof v === 'string' || v instanceof Set) {
    const list = [];
    let srcArr;
    if (v instanceof Set) {
      try {
        srcArr = [...v].slice(0, 1000);
      } catch {
        srcArr = [];
      }
    } else srcArr = Array.isArray(v) ? v : [v];
    const srcLen = Math.min(srcArr.length, 1000);
    for (let i = 0; i < srcLen && list.length < 1000; i++) {
      const x = safeGetLayout(srcArr, String(i)); // IS11: бросающий элемент
      if (typeof x === 'string') {
        // Кап длинной строки синка, как ядро: flood не вешает раскладку.
        for (const part of x.slice(0, 65536).split(/[\s,;|]+/)) {
          if (part) list.push(part.trim().toLowerCase());
          if (list.length >= 1000) break;
        }
      } else if (x !== undefined) list.push(x);
    }
    for (const id of VIEWS) out[id] = list.includes(id);
    return out;
  }
  // JQ11-230: не-plain объект (класс из синка) — по собственным полям как extras; присутствующее не- объектное (0/false) не воскрешает
  // виды, null — отсутствие (все вкл), скаляр true/1/'true' — все вкл,
  // как ядро. IH18: без `in` (бросающий trap).
  if (v == null || typeof v !== 'object') {
    const on = v == null || looseBool(v, false) || v === 1n;
    for (const id of VIEWS) out[id] = on;
    return out;
  }
  let keys = [];
  try {
    keys = Object.getOwnPropertyNames(v);
  } catch {
    keys = [];
  }
  const keyById = {};
  for (const k of keys) {
    const id = k.trim().toLowerCase();
    if (VIEWS.indexOf(id) >= 0) keyById[id] = k; // дубли регистра — последний, как ядро
  }
  for (const id of VIEWS) {
    if (!Object.hasOwn(keyById, id)) {
      out[id] = true;
      continue;
    }
    let val;
    let threw = false;
    try {
      val = v[keyById[id]];
    } catch {
      threw = true; // бросающий геттер — как отсутствие поля, как ядро
    }
    out[id] = threw ? true : looseBool(val, false) || val === 1n;
  }
  return out;
}

// Нормализация раскладки. strict=true (импорт): неизвестный ключ, битый тип или значение вне диапазона — отказ целиком, текущие
// настройки не трогаются. strict=false (текущие настройки/store): мусор чинится дефолтами, пользовательские значения не сбрасываются.
function normalizeLayout(input, strict) {
  const fail = (error) => ({ ok: false, error: error, layout: null });
  if (!isPlainObj(input)) return fail('Раскладка должна быть объектом');
  if (strict) {
    let inputKeys;
    try {
      // IS29-230: Symbol/non-enumerable ключи — тоже неизвестные в strict.
      inputKeys = [...Object.getOwnPropertyNames(input), ...Object.getOwnPropertySymbols(input)];
    } catch {
      return fail('Раскладка недоступна');
    }
    for (const k of inputKeys) {
      if (LAYOUT_KEYS.indexOf(k) < 0) return fail('Неизвестный ключ раскладки: ' + String(k));
    }
  }
  const d = defaultLayout();
  // FZ10-230: снимок известных ключей — бросающий getter view и т.п. даёт дефолт (loose) / отказ (strict ниже), а не throw.
  const s = {};
  for (const k of LAYOUT_KEYS) s[k] = safeGetLayout(input, k);
  if (strict) {
    // JQ03-230: меняющийся getter не подставляет молча дефолт — второе чтение совпадает со снимком. ПВИД2-229: частичная раскладка в
    // strict — отказ целиком (экспорт/пресет/профиль несут все ключи).
    for (const k of LAYOUT_KEYS)
      if (!Object.is(safeGetLayout(input, k), s[k]))
        return fail('Раскладка меняется при чтении: ' + k);
      else if (s[k] === undefined && k !== 'widgetColorThresholds')
        return fail('Неполная раскладка: нет ключа ' + k); // П23BN-FU07: legacy без порогов
  }
  const pickEnum = (key, allowed) => {
    if (s[key] === undefined) return d[key];
    if (allowed.indexOf(s[key]) >= 0) return s[key];
    // RH04-0026: loose — обрезка и регистр синка; strict — отказ.
    if (!strict && typeof s[key] === 'string') {
      const t = s[key].trim().toLowerCase();
      if (allowed.indexOf(t) >= 0) return t;
    }
    return strict ? null : d[key];
  };
  const pickBool = (key) => {
    if (s[key] === undefined) return d[key];
    if (typeof s[key] === 'boolean') return s[key];
    return strict ? null : looseBool(s[key], d[key]); // ПBO7-230
  };
  const pickNum = (key, lo, hi, round) => {
    if (s[key] === undefined) return d[key];
    // AF22: null/bool/'' — не 0 (Number(null)=0 делал виджет невидимым); число вне диапазона в loose клампим, мусор — дефолт.
    let n = null;
    if (typeof s[key] === 'number' && Number.isFinite(s[key])) n = s[key];
    else if (
      typeof s[key] === 'bigint' &&
      s[key] <= 9007199254740991n &&
      s[key] >= -9007199254740991n
    ) {
      n = Number(s[key]);
      if (strict) return null;
    } /* DH2239D16-ZJW05 bigint loose — то же число, как fold/clampScale/opacityValue; strict — отказ как строке */ else if (
      typeof s[key] === 'string' &&
      decimalNum(s[key]) != null
    ) {
      n = decimalNum(s[key]);
      if (strict) return null;
    }
    if (n == null) return strict ? null : d[key];
    if (n < lo || n > hi) return strict ? null : clampNum(n, lo, hi, d[key]);
    const picked = round ? Math.round(n * round) / round : n;
    return picked === 0 ? (n === 0 ? 0 : n) : picked; // JT-230: -0 нормализуется в +0; ПDH1226D16-ZCO04 ненулевое 0,004% не становится нулём и не спасается в 100%
  };
  const out = {};
  out.view = pickEnum('view', VIEWS);
  out.widgetSize = pickEnum('widgetSize', ['compact', 'medium', 'wide']);
  out.widgetScale = pickNum('widgetScale', 0.5, 2, 100); // П25CL-PN01
  out.widgetFontSize = pickEnum('widgetFontSize', ['small', 'medium', 'large']);
  out.widgetFontFamily = pickEnum(
    'widgetFontFamily',
    FONT_FAMILIES.map((f) => f[0]),
  );
  if (s.widgetTextScale === undefined) out.widgetTextScale = d.widgetTextScale;
  else if (typeof s.widgetTextScale === 'number' && TEXT_SCALES.indexOf(s.widgetTextScale) >= 0) {
    out.widgetTextScale = s.widgetTextScale;
  } else if (strict)
    return fail('Масштаб цифр вне списка'); // IH13/IH14-230: Symbol/Object.create(null) не конкатенируем
  else {
    const nRaw = finiteNumOr(s.widgetTextScale, 1);
    const n = Math.min(1.25, Math.max(0.9, nRaw > 0 ? nRaw : 1)); /* ПDH2346D16-ZKP08 */
    out.widgetTextScale = TEXT_SCALES.reduce((best, x) =>
      Math.abs(x - n) < Math.abs(best - n) ? x : best,
    );
  }
  // LG10: точность 0.0001 — ненулевые 0.0049 не округляются в 0.
  out.widgetOpacity = pickNum('widgetOpacity', 0, 1, 10000);
  out.widgetStatsOpacity = pickNum('widgetStatsOpacity', 0, 1, 10000);
  out.widgetAccent = pickEnum('widgetAccent', ['', 'orange', 'blue', 'green', 'purple', 'red']);
  out.widgetPalette = pickEnum('widgetPalette', [
    '',
    'premium',
    'military',
    'neon',
    'light',
    'emerald',
    'ice',
    'custom',
  ]);
  // DH1549-JP05: своя палитра в раскладке — только валидные #RRGGBB.
  {
    const cp = s.widgetCustomPalette;
    const hexOk = (v) =>
      typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(strict ? v : v.trim());
    const hexCanon = (v) =>
      v
        .trim()
        .toLowerCase()
        .replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3'); // П28OO28DH-OO05 #RGB // ПDH1649D15-NC03 loose: пробелы синка; strict как был
    // П28LS28-LV02/LV03: снимок тройки один раз через safeGet (бросающий/
    // меняющийся геттер — отказ strict/дефолт loose, не throw); лишние
    // вложенные ключи в strict — отказ, как у строк/видов.
    const cpSnap =
      cp && typeof cp === 'object' && !Array.isArray(cp)
        ? {
            bg: safeGetLayout(cp, 'bg'),
            text: safeGetLayout(cp, 'text'),
            accent: safeGetLayout(cp, 'accent'),
          }
        : null;
    let cpExtra = false;
    if (strict && cpSnap) {
      try {
        cpExtra =
          [...Object.getOwnPropertyNames(cp), ...Object.getOwnPropertySymbols(cp)].some(
            (k) => !['bg', 'text', 'accent'].includes(k),
          ) || ['bg', 'text', 'accent'].some((k) => !Object.is(safeGetLayout(cp, k), cpSnap[k]));
      } catch {
        cpExtra = true;
      }
    }
    const cpOk =
      cpSnap && !cpExtra && hexOk(cpSnap.bg) && hexOk(cpSnap.text) && hexOk(cpSnap.accent);
    if (cp == null) out.widgetCustomPalette = null;
    else if (cpOk) {
      // П28NT28-NT03 текст/акцент без контраста подгоняются к фону до 4,5:1, выбор custom применяется
      let bg = hexCanon(cpSnap.bg);
      const lum = (h) => {
        const f = (c) => {
          const q = c / 255;
          return q <= 0.03928 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4;
        };
        const r = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        return 0.2126 * f(r[0]) + 0.7152 * f(r[1]) + 0.0722 * f(r[2]);
      };
      const crTo = (x, b) => (Math.max(lum(x), lum(b)) + 0.05) / (Math.min(lum(x), lum(b)) + 0.05);
      const compBg = (b, u) =>
        '#' +
        [1, 3, 5]
          .map((i) =>
            Math.round(parseInt(b.slice(i, i + 2), 16) * 0.92 + u * 0.08)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      const bgFeasible = (cand) =>
        ['#000000', '#ffffff'].some(
          (fg) =>
            crTo(fg, cand) >= 4.5 &&
            crTo(fg, compBg(cand, 0)) >= 4.5 &&
            crTo(fg, compBg(cand, 255)) >= 4.5,
        ); // ПDH1306D16-ZDB03 хранимый фон — тот же, что применит плашка с альфа-композитом 0,92
      if (!bgFeasible(bg)) {
        const base = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
        for (let k = 1; k <= 255 && !bgFeasible(bg); k++)
          for (const target of [0, 255]) {
            const cand =
              '#' +
              base
                .map((v) =>
                  Math.max(
                    0,
                    Math.min(255, v + Math.sign(target - v) * Math.min(k, Math.abs(target - v))),
                  )
                    .toString(16)
                    .padStart(2, '0'),
                )
                .join('');
            if (bgFeasible(cand)) {
              bg = cand;
              break;
            }
          }
      }
      const fix = (h) => {
        h = hexCanon(h);
        const okFix = (x) =>
          crTo(x, bg) >= 4.5 && crTo(x, compBg(bg, 0)) >= 4.5 && crTo(x, compBg(bg, 255)) >= 4.5;
        if (okFix(h)) return h;
        const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        for (let k = 0.05; k <= 1.001; k += 0.05)
          for (const tg of [0, 255]) {
            const m =
              '#' +
              c
                .map((x) =>
                  Math.round(x + (tg - x) * Math.min(1, k))
                    .toString(16)
                    .padStart(2, '0'),
                )
                .join('');
            if (okFix(m)) return m;
          }
        return crTo('#000000', bg) >= crTo('#ffffff', bg) ? '#000000' : '#ffffff';
      };
      out.widgetCustomPalette = { bg, text: fix(cpSnap.text), accent: fix(cpSnap.accent) };
    } else if (strict) return fail('Битый цвет своей палитры виджета');
    else out.widgetCustomPalette = null;
    if (out.widgetPalette === 'custom' && !out.widgetCustomPalette) {
      if (strict) return fail('Своя палитра без цветов');
      out.widgetPalette = '';
    }
  }
  out.widgetBg = pickEnum('widgetBg', ['dark', 'transparent', 'tank']);
  const legacyTransparent = out.widgetBg === 'transparent'; /* DH2026D16-ZII08 */
  if (out.widgetBg === 'transparent') {
    out.widgetBg = 'dark';
    out.widgetOpacity = 0;
  } // DH1644-KU07: legacy-фон как exe dedupe228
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
  // LG11: hoverDim удалён (ПЧ) — мёртвые ключи не ломают matchPreset.
  out.widgetHoverDim = false;
  out.widgetHoverDimLevel = 0.6;
  if (s.widgetRows === undefined) out.widgetRows = d.widgetRows;
  else if (strict) {
    out.widgetRows = normalizeRowsStrict(s.widgetRows);
    if (!out.widgetRows) return fail('Битый список строк виджета');
  } else out.widgetRows = normalizeRowsLoose(s.widgetRows);
  if (s.widgetViewsEnabled === undefined) out.widgetViewsEnabled = d.widgetViewsEnabled;
  else if (strict) {
    if (!isPlainObj(s.widgetViewsEnabled)) return fail('Битый список видов виджета');
    // HF01b-230: бросающий геттер вида в strict = отказ, не throw.
    let viewKeys;
    try {
      viewKeys = [
        ...Object.getOwnPropertyNames(s.widgetViewsEnabled),
        ...Object.getOwnPropertySymbols(s.widgetViewsEnabled),
      ];
    } catch {
      return fail('Битый список видов виджета');
    }
    // IS06-230: снимок видов один раз — валидация и результат из него.
    const viewsSnap = {};
    for (const k of VIEWS) viewsSnap[k] = safeGetLayout(s.widgetViewsEnabled, k);
    // JQ03-230: меняющийся getter вида в strict — отказ.
    for (const k of VIEWS)
      if (!Object.is(safeGetLayout(s.widgetViewsEnabled, k), viewsSnap[k]))
        return fail('Битый список видов виджета');
    for (const k of viewKeys) {
      if (VIEWS.indexOf(k) < 0 || typeof viewsSnap[k] !== 'boolean') {
        return fail('Битый список видов виджета');
      }
    }
    for (const k of VIEWS) {
      if (viewsSnap[k] === undefined) return fail('Неполный список видов виджета');
    }
    out.widgetViewsEnabled = viewsSnap;
  } else out.widgetViewsEnabled = normalizeViewsLoose(s.widgetViewsEnabled);
  // П23BN-FU07: пороги — null (дефолты) или валидная пара как в saveSettings.
  if (s.widgetColorThresholds == null) out.widgetColorThresholds = null;
  else {
    const th = s.widgetColorThresholds;
    const wr = th && typeof th === 'object' ? safeGetLayout(th, 'winrate') : null;
    const dm = th && typeof th === 'object' ? safeGetLayout(th, 'damage') : null;
    // П28LS28-LV03: лишние вложенные ключи/меняющийся геттер порогов в strict — отказ.
    let thExtra = false;
    if (strict && th && typeof th === 'object') {
      try {
        thExtra =
          [...Object.getOwnPropertyNames(th), ...Object.getOwnPropertySymbols(th)].some(
            (k) => k !== 'winrate' && k !== 'damage',
          ) ||
          !Object.is(safeGetLayout(th, 'winrate'), wr) ||
          !Object.is(safeGetLayout(th, 'damage'), dm);
      } catch {
        thExtra = true;
      }
    }
    const desc = (a) => a[0] > a[1] && a[1] > a[2] && a[2] > a[3];
    // ПDH1649D15-NC04: loose — пороги числовыми строками те же числа (decimalNum, как pickNum); strict — только числа.
    const thNum = (v) =>
      typeof v === 'number'
        ? v
        : !strict && typeof v === 'string'
          ? decimalNum(v)
          : !strict && typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
            ? Number(v)
            : null; /* DH2239D16-ZJW05 пороги bigint loose как pickNum */
    const wrN =
      Array.isArray(wr) && wr.length === 4
        ? [0, 1, 2, 3].map((i) => thNum(safeGetLayout(wr, String(i))))
        : null;
    const dmN =
      Array.isArray(dm) && dm.length === 4
        ? [0, 1, 2, 3].map((i) => thNum(safeGetLayout(dm, String(i))))
        : null;
    const thOk =
      !thExtra &&
      wrN &&
      wrN.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) &&
      desc(wrN) &&
      dmN &&
      dmN.every((v) => Number.isInteger(v) && v >= 0 && v <= 30000) &&
      desc(dmN);
    if (thOk) out.widgetColorThresholds = { winrate: wrN, damage: dmN };
    else if (strict) return fail('Битые пороги цветов виджета');
    else out.widgetColorThresholds = null;
  }
  for (const k of LAYOUT_KEYS) {
    if (
      (out[k] === null && k !== 'widgetColorThresholds' && k !== 'widgetCustomPalette') ||
      out[k] === undefined
    )
      return fail('Битое значение: ' + k); // П23BN-FU07 + DH1549-JP05
  }
  // HF12-230: обе прозрачности 0 в strict-импорте — полностью невидимый виджет; одна нулевая разрешена (фон исчезает, статы видны).
  if (strict && !legacyTransparent && out.widgetOpacity === 0 && out.widgetStatsOpacity === 0)
    /* DH2026D16-ZII08 legacy чинится как loose */
    return fail('Виджет полностью прозрачен: фон и статистика одновременно 0');
  // IH30-230: loose-store с обеими 0 чиним: фон прозрачный, статы видны.
  if ((!strict || legacyTransparent) && out.widgetOpacity === 0 && out.widgetStatsOpacity === 0)
    /* DH2026D16-ZII08 */
    out.widgetStatsOpacity = 1;
  // AF24 + П26DS-SY03: вид, выключенный в viewsEnabled ИЛИ legacy-галочкой
  // (сессия/танки), не может быть текущим: strict — отказ поименно,
  // loose — первый включённый с учётом галочек (main в приоритете).
  const viewLegacyOff = (v) =>
    (v === 'session' && out.widgetShowSession === false) ||
    (v === 'tanks' && out.widgetShowTank === false);
  const viewEnabledLayout = (v) => out.widgetViewsEnabled[v] !== false && !viewLegacyOff(v);
  if (!viewEnabledLayout(out.view)) {
    if (strict)
      return fail(
        viewLegacyOff(out.view)
          ? 'Вид виджета выключен галочкой вида: ' + out.view
          : 'Вид виджета выключен в списке видов: ' + out.view,
      );
    out.view =
      VIEWS.find((v) => v === 'main' && viewEnabledLayout(v)) ||
      VIEWS.find((v) => viewEnabledLayout(v)) ||
      'main';
    if (!viewEnabledLayout(out.view)) {
      out.widgetViewsEnabled[out.view] = true;
      if (out.view === 'session') out.widgetShowSession = true;
      if (out.view === 'tanks') out.widgetShowTank = true;
    }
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
  // Порядок ключей — канонический (как defaultLayout): равенство и экспорт детерминированы.
  const ordered = {};
  for (const k of LAYOUT_KEYS) ordered[k] = out[k];
  return { ok: true, error: null, layout: ordered };
}

// Текущая раскладка из settings + view (store.widgetView).
function layoutFromSettings(settings, view) {
  const raw = { view: view || 'main' };
  // HF02a-230: бросающий геттер настроек — дефолт ключа, не throw.
  for (const k of LAYOUT_KEYS) {
    const v = k !== 'view' ? safeGetLayout(settings, k) : undefined;
    if (v !== undefined) raw[k] = v;
  }
  return normalizeLayout(raw, false).layout;
}
function layoutsEqual(a, b) {
  // ПВИД2-229: равенство — только двух полных валидных раскладок. Раньше null/мусор нормализовался в дефолт и совпадал со «стандартом» —
  // подсветка активного пресета/профиля врала.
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

// Экспорт/импорт и профили — widget-profiles.js (ratchet ≤600).
const {
  exportLayoutString,
  importLayoutString,
  cleanProfileName,
  normalizeProfiles,
  addProfile,
  renameProfile,
  updateProfile,
  removeProfile,
  matchProfile,
} = require('./widget-profiles.js').createWidgetProfiles({
  isPlainObj,
  defaultLayout,
  LAYOUT_KEYS,
  normalizeLayout,
  layoutsEqual,
  MAX_PROFILES,
  MAX_PROFILE_NAME,
  EXPORT_PREFIX,
  EXPORT_MAX_LEN,
});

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
