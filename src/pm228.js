// pm228.js — пакет ПМ 2.2.8: хвост мега-аудита 12 Dec 2026 (пп.2–9),
// clamp'ы аудита П5 и находки 07:26 (импорт настроек, CSV).
// Чистые функции без Electron/DOM: main.js и section-a4.js только
// вызывают их на границах. Правила директивы 07:21: модуль ≤600 строк,
// невозможное значение — честный null/«—» + флаг противоречия, а не
// clamp, рисующий правдоподобную цифру; ручной/файловый ввод не
// мутирует официальную статистику и не включает consent-переключатели.

const SettingsValidate = require('./settings-validate.js');
const { strictNum, strictInt, strictCount, normalizeId, validDateStr } =
  require('./strict-num230.js');
const Hotkeys = require('./hotkeys.js'); // ПХОТ229: импорт валидируется тем же validateAccelerator
const WidgetLayout = require('./widget-layout.js'); // ПJ-ИМПОРТ230: legacy размер/шрифт сворачиваются в масштаб тем же fold, что миграция

// ---------- п.2: account-scoped reset ----------
// Поля, принадлежащие аккаунту: при смене владельца очищаются целиком,
// иначе чужие счётчики закрепляются полом карьеры и историей.
const ACCOUNT_SCOPED_FIELDS = Object.freeze({
  careerFloor: null,
  serverSnapshots: null,
  battleHistory: [],
  masteryByTank: {},
  masterySnapshots: {},
  tankSnapshots: {},
  achievements: null,
  medalsFull: null,
  replayFeed: [],
  snapshots: [],
  dailyBase: null,
  lastBattle: null,
  maxBattleDamage: 0,
  celebrated: {},
  tracking: null,
  duo: null,
  clanStats: null,
  cmpSnapshots: null,
  preliminaryBattles: [],
  seasonArchive: [],
  sessionArchive: [],
  aiAnalysis: null,
  aiAnalysisError: null,
  aiSessionAnalysis: null,
  aiSessionError: null,
  aiAccountAnalysis: null,
  aiAccountError: null,
  aiCoach: null,
  lastBattleTime: null,
  lastServerSnapsFetchAt: null,
});
function ownerOf(value) {
  if (!value || typeof value !== 'object') return null;
  const id = value.accountId != null ? value.accountId : value.account_id;
  return id == null || id === '' ? null : String(id);
}
// Сброс при выборе аккаунта newId. Владелец известен (метка
// accountScopedOwnerId или прежний store.account) и другой — scoped-
// поля очищаются. Владелец неизвестен (legacy store без метки и без
// аккаунта) — данные усыновляются первым аккаунтом, а не стираются:
// это тот же игрок после выхода/переввода ключа. Поля с собственным
// чужим accountId чистятся всегда, даже при усыновлении.
function emptyScoped(field) {
  const empty = ACCOUNT_SCOPED_FIELDS[field];
  return Array.isArray(empty) ? [] : empty && typeof empty === 'object' ? {} : empty;
}
function scopedOwners(value, out) {
  if (!value || typeof value !== 'object') return out;
  const own = ownerOf(value);
  if (own) out.add(own);
  if (Array.isArray(value)) {
    for (const item of value) scopedOwners(item, out);
  } else {
    for (const item of Object.values(value)) {
      if (item && typeof item === 'object') {
        const o = ownerOf(item);
        if (o) out.add(o);
      }
    }
  }
  return out;
}
// Коллекции истории: чужая метка внутри любой из них доказывает, что
// весь набор scoped-данных чужой (усыновление legacy не должно отдать
// новому аккаунту чужие history/tankSnapshots/season/preliminary).
const SCOPED_COLLECTIONS = [
  'battleHistory',
  'tankSnapshots',
  'masteryByTank',
  'masterySnapshots',
  'replayFeed',
  'snapshots',
  'preliminaryBattles',
  'seasonArchive',
  'sessionArchive',
  'celebrated',
];
function resetAccountScoped(store, newId) {
  const s = store && typeof store === 'object' ? store : {};
  const id = normalizeId(newId);
  if (id == null) return { changed: false, cleared: [] };
  const next = String(id);
  const knownRaw =
    s.accountScopedOwnerId != null
      ? s.accountScopedOwnerId
      : s.account && s.account.account_id != null
        ? s.account.account_id
        : null;
  const knownId = normalizeId(knownRaw);
  const known = knownId != null ? String(knownId) : null;
  const cleared = [];
  const clearAll = () => {
    for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) {
      s[field] = emptyScoped(field);
      cleared.push(field);
    }
  };
  if (known && known !== next) {
    clearAll();
  } else if (!known) {
    const foreignInCollections = SCOPED_COLLECTIONS.some((field) => {
      const owners = scopedOwners(s[field], new Set());
      return [...owners].some((o) => o !== next);
    });
    if (foreignInCollections) {
      clearAll();
    } else {
      // Чистое legacy-усыновление: свои/немеченые данные остаются,
      // помеченные чужие одиночные поля чистятся по одному.
      for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) {
        const owner = ownerOf(s[field]);
        if (owner && owner !== next) {
          s[field] = emptyScoped(field);
          cleared.push(field);
        }
      }
      for (const field of ['snapshots', 'replayFeed', 'preliminaryBattles', 'seasonArchive']) {
        if (!Array.isArray(s[field])) continue;
        const before = s[field].length;
        s[field] = s[field].filter((e) => !ownerOf(e) || ownerOf(e) === next);
        if (s[field].length !== before && !cleared.includes(field)) cleared.push(field);
      }
    }
  }
  s.accountScopedOwnerId = id;
  return { changed: cleared.length > 0, cleared: cleared, adopted: !known };
}

// ---------- п.3: кэш averages, единая схема ----------
// Запись и чтение — одна форма {time, data, fetchedAt, from}.
// Legacy {time, tanks, fetchedAt} читается как data=tanks (старые
// store не теряют кэш), но пишется только новая форма.
const AVERAGES_LIVE_TTL_MS = 7 * 24 * 3600 * 1000;
const AVERAGES_BUNDLED_TTL_MS = 3600 * 1000; // комплектный эталон не блокирует живой дольше часа
function normalizeAveragesCache(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw.tanks;
  if (
    typeof raw.time !== 'string' ||
    !Number.isFinite(Date.parse(raw.time)) ||
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Object.keys(data).length
  )
    return null;
  return {
    time: raw.time,
    data: data,
    fetchedAt: strictNum(raw.fetchedAt) != null && raw.fetchedAt >= 0 ? raw.fetchedAt : 0,
    from: raw.from === 'live' || raw.from === 'bundled' ? raw.from : 'live',
  };
}
function averagesCacheFresh(raw, now) {
  const c = normalizeAveragesCache(raw);
  const nowMs = strictNum(now);
  if (!c || nowMs == null) return null;
  const ttl = c.from === 'bundled' ? AVERAGES_BUNDLED_TTL_MS : AVERAGES_LIVE_TTL_MS;
  return nowMs - c.fetchedAt < ttl ? c : null;
}
function writeAveragesCache(compact, fetchedAt, from) {
  const c = compact && typeof compact === 'object' ? compact : {};
  return {
    time: c.time,
    data: c.tanks,
    fetchedAt: strictNum(fetchedAt) != null && fetchedAt >= 0 ? fetchedAt : 0,
    from: from === 'bundled' ? 'bundled' : 'live',
  };
}
// Bundled не вытесняет живой кэш с тем же или более свежим эталоном.
function bundledMayReplace(raw, bundledTime) {
  const c = normalizeAveragesCache(raw);
  if (!c) return true;
  if (c.from !== 'live') return true;
  const have = new Date(c.time).getTime();
  const offer = new Date(bundledTime).getTime();
  return Number.isFinite(offer) && (!Number.isFinite(have) || offer > have);
}

// ---------- п.4: пустой тик без saveStore/broadcast ----------
// Тик «новых боёв нет» пишет/транслирует только при материальном
// изменении (первый пропуск после обновления, снялась ошибка/офлайн)
// или раз в минуту — чтобы «проверено в HH:MM» не устаревало на экране.
const EMPTY_TICK_BROADCAST_MS = 60 * 1000;
function emptyTickAction(state, now) {
  const s = state || {};
  const material = !s.wasSkipped || s.hadError || s.wasOffline;
  const last = strictNum(s.lastBroadcastAt);
  const nowMs = strictNum(now);
  const stale =
    last == null || last <= 0 || nowMs == null || nowMs - last >= EMPTY_TICK_BROADCAST_MS;
  return { save: material || stale, broadcast: material || stale, material: material };
}

// ---------- clamp'ы П5: честная дельта вместо clamp ----------
// Дельта счётчиков: отрицательная или победы > боёв — противоречие
// источников (устаревшая база/правка WG). Значение не подрезается:
// производные null («—» в UI) + флаг contradiction с причиной.
function honestDelta(cur, base) {
  if (cur == null || base == null) return { value: null, contradiction: false };
  const c = strictCount(cur);
  const b = strictCount(base);
  if (c == null || b == null) return { value: null, contradiction: true, reason: 'не счётчик' };
  const d = c - b;
  if (d < 0) return { value: null, contradiction: true, reason: 'счётчик уменьшился' };
  return { value: d, contradiction: false };
}
function deltaView(cur, base) {
  const b = honestDelta(cur && cur.battles, base && base.battles);
  const w = honestDelta(cur && cur.wins, base && base.wins);
  const dmg = honestDelta(cur && cur.damage, base && base.damage);
  let contradiction = b.contradiction || w.contradiction || dmg.contradiction;
  let wins = w.value;
  if (wins != null && b.value != null && wins > b.value) {
    contradiction = true;
    wins = null;
  }
  const battles = b.value;
  const damage = dmg.value;
  return {
    battles: battles,
    wins: wins,
    damage: damage,
    winrate: battles && wins != null ? +((100 * wins) / battles).toFixed(2) : null,
    avgDamage: battles && damage != null ? Math.round(damage / battles) : null,
    contradiction: contradiction,
    note: contradiction ? 'Цифры источников расходятся — значение скрыто, а не подогнано.' : null,
  };
}
// Доля part/whole в процентах: part > whole — противоречие, не 100%.
// NaN/строка/bool — тоже противоречие, не тихий null без флага.
function honestPct(part, whole) {
  if (part == null || whole == null) return { value: null, contradiction: false };
  const p = strictNum(part);
  const w = strictNum(whole);
  if (p == null || w == null || w < 0) return { value: null, contradiction: true };
  if (w === 0) return { value: null, contradiction: p !== 0 };
  if (p < 0 || p > w) return { value: null, contradiction: true };
  return { value: +((100 * p) / w).toFixed(2), contradiction: false };
}

// ---------- п.5: валидатор цифр длинных ИИ-разборов ----------
// Разрешены числа из промпта (данные + структура ответа), их округления
// и дополнение до 100; малые целые 0–10 — счёт
// советов/боёв. URL и markdown запрещены. Число вне списка = выдумано:
// разбор не показывается и не кэшируется, остаётся локальный.
function extractNumbers(text) {
  const out = [];
  const re = /-?\d+(?:[.,]\d+)?/g;
  let m = re.exec(String(text || ''));
  while (m) {
    out.push({ raw: m[0], value: Number(m[0].replace(',', '.')) });
    m = re.exec(String(text || ''));
  }
  return out;
}
function allowedNumberSet(promptText) {
  const base = extractNumbers(promptText).map((n) => n.value);
  const allowed = new Set(base);
  for (const v of base) {
    allowed.add(Math.round(v));
    allowed.add(Math.round(v * 10) / 10);
    allowed.add(Math.round(v * 100) / 100);
    if (v >= 0 && v <= 100) allowed.add(+(100 - v).toFixed(2));
  }
  // Суммы пар НЕ разрешены: 100 боёв + 50 побед не дают факт «150
  // боёв», а допуск 0.51 не пропускает 62,4 при данных 62,0. Разность
  // двух чисел из данных («урон выше на 109») — честный вывод.
  const uniq = Array.from(new Set(base)).slice(0, 120);
  for (const a of uniq) {
    for (const b of uniq) {
      allowed.add(+(a - b).toFixed(2));
      allowed.add(Math.round(a - b));
    }
  }
  return allowed;
}
function validateAiLongText(text, promptText) {
  const t = String(text || '').trim();
  const reasons = [];
  if (!t) reasons.push('пустой ответ');
  if (/https?:\/\/|www\./i.test(t)) reasons.push('URL в ответе');
  if (/\*\*|__|^#{1,6}\s/m.test(t)) reasons.push('markdown в ответе');
  const allowed = allowedNumberSet(promptText);
  const bad = [];
  for (const n of extractNumbers(t)) {
    const v = n.value;
    if (Number.isInteger(v) && v >= 0 && v <= 10) continue;
    if (allowed.has(v)) continue;
    // Округление модели разрешено только в сторону меньшей точности:
    // целое от разрешённого или 1 знак от разрешённого с 2+ знаками.
    // 62,4 при данных 62,0 округлением не является.
    const isRounding = [...allowed].some(
      (a) =>
        (Number.isInteger(v) && Math.round(a) === v) ||
        (Math.round(v * 10) / 10 === v && Math.round(a * 10) / 10 === v && a !== v),
    );
    if (isRounding) continue;
    bad.push(n.raw);
  }
  if (bad.length) reasons.push('числа не из данных: ' + bad.slice(0, 5).join(', '));
  return { ok: reasons.length === 0, reasons: reasons, badNumbers: bad };
}

// ---------- 07:26 (б): CSV для Excel RU ----------
// BOM (кириллица не кракозябры), разделитель ';', десятичная запятая
// у чисел, нейтрализация формульных префиксов текстовых ячеек (OWASP).
function csvCell(value) {
  if (value == null) return '""';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return '"' + String(value).replace('.', ',') + '"';
  }
  let s = String(value);
  if (/^\s*[=+\-@\t\r|]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function buildCsv(rows) {
  const lines = (rows || []).map((row) => (row || []).map(csvCell).join(';'));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

// ---------- 07:26 (а): импорт настроек — белый список ----------
// Consent-переключатели файл не меняет никогда: канал обновлений,
// автозапуск, отправка отчётов/аналитики, аппаратное ускорение и
// ручной режим обновления (0) включаются только руками в UI.
// Остальное — та же валидация, что save-settings: тип/диапазон/enum,
// мусор пропускается с честным списком, прежнее значение сохраняется.
// ПИМП230: consent-функции файл не включает никогда — только руками
// в UI: детект игры, OCR-попап, вотч реплеев, Discord, речь, ИИ,
// click-through/content-protection виджета, онбординг/тур.
const CONSENT_FIELDS = [
  'betaChannel',
  'betaChannelChoice',
  'autostart',
  'autostartPath',
  'autostartExplicitOffAt',
  'errorReporting',
  'analyticsOptIn',
  'gpuSafeMode',
  'autoDetectGame',
  'autoSessionOnGameLaunch',
  'ocrResultPopup',
  'replayWatch',
  'discordEnabled',
  'speechEnabled',
  'aiEnabled',
  'widgetClickThrough',
  'widgetContentProtection',
  'onboardingDone',
  'tourDone',
];
const BOOL_FIELDS = [
  'ollama',
  'notifyAfterBattle',
  'battlePopups',
  'popupModel',
  'popupAdvice',
  'confetti',
  'colorblind',
  'animatedBg',
  'widgetShowSession',
  'widgetShowTank',
  'widgetLocked',
  'widgetIcons',
  'widgetTiltFree',
  'widgetOnboarded',
  'widgetAutoPhase',
  'widgetDocked',
  'widgetAutoShow',
  'widgetAutoHide',
  'widgetPulse',
  'widgetAiAdvice',
  'widgetTiltWarning',
  'widgetAutoCompact',
  'widgetSnapEdges',
  'widgetGoalShow',
  'widgetSparkline',
  'widgetCountUp',
];
const ENUM_FIELDS = {
  aiProvider: ['pollinations', 'deepseek', 'openrouter'],
  theme: [
    'battle',
    'metal',
    'sunset',
    'classic',
    'emblem',
    'dawn_battle',
    'winter_battle',
    'desert_battle',
    'night_city_ruins',
    'hangar',
    'forest_fog',
    'night_explosions',
    'coast_battle',
    'thunderstorm',
    'mountain_sunset',
    'city_day',
    'autumn_forest',
    'swamp_fog',
    'steppe',
    'industrial',
    'river_bridge',
    'snow_mountains',
    'airfield',
    'castle_ruins',
    'aurora',
  ],
  uiTheme: ['premium', 'military', 'neon', 'light', 'emerald', 'ice'],
  accent: ['orange', 'blue', 'green', 'purple', 'red'],
  widgetAccent: ['', 'orange', 'blue', 'green', 'purple', 'red'],
  uiStyle: ['classic', 'rounded', 'strict'],
  colorScheme: ['dark', 'light'],
  bgFxVariant: ['off', 'sparks', 'fire', 'smoke', 'snow', 'rain', 'aurora'],
  widgetSize: ['compact', 'medium', 'wide'],
  widgetFontSize: ['small', 'medium', 'large'], // ПJ-ИМПОРТ230: после миграции размера сворачиваются в widgetScale (см. конец sanitize)
  widgetBg: ['dark', 'transparent', 'tank'],
  popupTemplate: ['always', 'win', 'record', 'streak', 'off'],
  popupPosition: ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'],
  soundTheme: ['off', 'classic', 'soft', 'arcade'],
  language: ['ru', 'en', 'uk'],
  closeBehavior: ['tray', 'exit', 'ask'],
  sessionModes: ['all', 'regular', 'rated'],
};
// ПJ-ИМПОРТ230: удалённые управления (ПЧ-дубли) импортом не воскресают
// и не числятся applied — честный skipped.
const DEAD_IMPORT_FIELDS = ['popupPreset', 'widgetHoverDimLevel', 'widgetHoverDim'];
const INT_RANGE_FIELDS = new Set(['sessionAutoResetHour', 'popupDurationSec']);
const RANGE_FIELDS = {
  widgetOpacity: [0, 1],
  widgetStatsOpacity: [0, 1],
  speechRate: [0.5, 2],
  popupDurationSec: [0, 120],
  widgetScale: [0.5, 2],
  widgetTextScale: [0.8, 1.4],
  sessionAutoResetHour: [0, 23],
};
const TEXT_FIELDS = { aiModel: 128, widgetDisplay: 64, replayDir: 512, widgetFontFamily: 64 };
const IMPORT_REFRESH_INTERVALS = [1000, 5000, 30000, 60000, 120000, 300000];
function sanitizeImportedSettings(input, current) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = Object.assign({}, current || {});
  const applied = [];
  const skipped = [];
  const skip = (field, reason) => skipped.push({ field: field, reason: reason });
  for (const field of Object.keys(src)) {
    const v = src[field];
    if (DEAD_IMPORT_FIELDS.includes(field)) {
      skip(field, 'управление удалено — значение не применяется');
    } else if (CONSENT_FIELDS.includes(field)) {
      skip(field, 'включается только вручную в настройках');
    } else if (BOOL_FIELDS.includes(field)) {
      if (typeof v === 'boolean') {
        out[field] = v;
        applied.push(field);
      } else skip(field, 'нужен boolean');
    } else if (ENUM_FIELDS[field]) {
      if (typeof v === 'string' && ENUM_FIELDS[field].includes(v)) {
        out[field] = v;
        applied.push(field);
      } else skip(field, 'значение вне списка');
    } else if (RANGE_FIELDS[field]) {
      const r = RANGE_FIELDS[field];
      if (
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= r[0] &&
        v <= r[1] &&
        (!INT_RANGE_FIELDS.has(field) || Number.isInteger(v))
      ) {
        out[field] = v;
        applied.push(field);
      } else skip(field, 'число вне диапазона ' + r[0] + '–' + r[1]);
    } else if (TEXT_FIELDS[field]) {
      const t = SettingsValidate.validateShortText(v, TEXT_FIELDS[field]);
      if (t != null) {
        out[field] = t;
        applied.push(field);
      } else skip(field, 'нужна строка');
    } else if (field === 'nickname') {
      const nick = SettingsValidate.validateNickname(v);
      if (nick) {
        out.nickname = nick;
        applied.push(field);
      } else skip(field, 'невалидный ник');
    } else if (field === 'region') {
      const region = SettingsValidate.validateRegion(v);
      if (region) {
        out.region = region;
        applied.push(field);
      } else skip(field, 'регион вне eu/na/asia');
    } else if (field === 'refreshIntervalMs') {
      if (IMPORT_REFRESH_INTERVALS.includes(v)) {
        out.refreshIntervalMs = v;
        applied.push(field);
      } else skip(field, 'интервал вне списка (ручной режим — только в UI)');
    } else if (field === 'widgetHotkey' || field === 'widgetViewHotkey') {
      // ПХОТ229: тот же validateAccelerator, что в настройках: валидная
      // Ctrl+Shift+, проходит, Shift+B/Cmd+B/мусор — нет. Пустая = выкл.
      if (v === '') {
        out[field] = '';
        applied.push(field);
      } else if (typeof v === 'string' && v.length <= 64) {
        const hv = Hotkeys.validateAccelerator(v);
        if (hv.ok) {
          out[field] = hv.accelerator;
          applied.push(field);
        } else skip(field, 'невалидная горячая клавиша: ' + hv.message);
      } else skip(field, 'невалидная горячая клавиша');
    } else if (field === 'widgetStats') {
      const known = ['winrate', 'damage', 'battles', 'survival'];
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        known.some((k) => typeof v[k] === 'boolean')
      ) {
        const cur = out.widgetStats && typeof out.widgetStats === 'object' ? out.widgetStats : {};
        const curBool = (x, def) =>
          x === true || x === 'true' || x === 1
            ? true
            : x === false || x === 'false' || x === 0
              ? false
              : def;
        out.widgetStats = {
          winrate: typeof v.winrate === 'boolean' ? v.winrate : curBool(cur.winrate, true),
          damage: typeof v.damage === 'boolean' ? v.damage : curBool(cur.damage, true),
          battles: typeof v.battles === 'boolean' ? v.battles : curBool(cur.battles, true),
          survival: typeof v.survival === 'boolean' ? v.survival : curBool(cur.survival, false),
        };
        applied.push(field);
      } else skip(field, 'нужен объект хотя бы с одним известным флагом');
    } else if (field === 'widgetRows') {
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
      const seenRows = new Set();
      const rowsOk =
        Array.isArray(v) &&
        v.length > 0 &&
        v.length <= ROW_IDS.length &&
        v.every((x) => {
          if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
          if (!ROW_IDS.includes(x.id) || seenRows.has(x.id)) return false;
          if (x.on != null && typeof x.on !== 'boolean') return false;
          if (x.sep != null && typeof x.sep !== 'boolean') return false;
          seenRows.add(x.id);
          return true;
        });
      if (rowsOk) {
        out.widgetRows = v.map((x) => ({ id: x.id, on: x.on !== false, sep: x.sep === true }));
        applied.push(field);
      } else skip(field, 'строки виджета вне белого списка или с дублями');
    } else if (
      field === 'widgetViewsEnabled' ||
      field === 'widgetColorThresholds' ||
      field === 'questsUnlocked'
    ) {
      skip(field, 'сложная структура импортом не переносится');
    } else if (field === 'widgetProfiles') {
      skip(field, 'профили виджета импортом не переносятся');
    } else {
      skip(field, 'поле не в белом списке импорта');
    }
  }
  // ПJ-ИМПОРТ230: импорт согласован с normalize — семантика, а не
  // applied-отчёт при мёртвом значении.
  // B1: widgetBg='transparent' = «фона нет»: dark + opacity 0, иначе
  // normalize молча делал dark при opacity 0.8 и вид менялся.
  if (src.widgetBg === 'transparent' && applied.includes('widgetBg')) {
    out.widgetBg = 'dark';
    out.widgetOpacity = 0;
    const oi = applied.indexOf('widgetOpacity');
    if (oi >= 0) {
      applied.splice(oi, 1);
      skip('widgetOpacity', 'transparent означает фон 0% — непрозрачность задана им');
    }
  }
  // B3: размер/шрифт после выполненной миграции размера — мёртвые
  // контролы: сворачиваем в widgetScale тем же fold, что миграция и
  // save-settings, и сбрасываем legacy-значения в medium.
  const sizeGuardDone =
    out.widgetSizeControlsMigratedPv228 === true ||
    out.widgetSizeControlsMigratedPv228 === 1 ||
    out.widgetSizeControlsMigratedPv228 === 'true';
  if (sizeGuardDone && (applied.includes('widgetSize') || applied.includes('widgetFontSize'))) {
    out.widgetScale = WidgetLayout.foldSizeControls(
      typeof out.widgetScale === 'number' ? out.widgetScale : 1,
      applied.includes('widgetSize') ? out.widgetSize : 'medium',
      applied.includes('widgetFontSize') ? out.widgetFontSize : 'medium',
      1,
    );
    out.widgetSize = 'medium';
    out.widgetFontSize = 'medium';
    if (!applied.includes('widgetScale')) applied.push('widgetScale');
  }
  // B5: одна правда попапов — шаблон 'off' выключает тумблер,
  // выключенный тумблер форсит шаблон 'off' (как normalizePopupSettings).
  if (applied.includes('battlePopups') || applied.includes('popupTemplate')) {
    if (out.popupTemplate === 'off') out.battlePopups = false;
    else if (out.battlePopups === false) out.popupTemplate = 'off';
  }
  return { settings: out, applied: applied, skipped: skipped };
}
// Сессия/цели/вотчлист из файла: только числовые/строковые поля
// известной формы, иначе блок пропускается целиком (официальная
// статистика файлом не мутирует — это локальные базы, но мусор в них
// даёт ложные дельты, поэтому та же честность).
function sanitizeImportedSession(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const numFields = [
    'baseBattles',
    'baseDamage',
    'baseWins',
    'battles',
    'damage',
    'wins',
    'baseFrags',
    'baseXp',
    'baseSpotted',
    'baseHits',
    'baseShots',
    'baseSurvived',
    'baseBattleTime',
    'baseDroppedCapture',
  ];
  const out = {};
  for (const f of numFields) {
    if (v[f] == null) continue;
    if (strictCount(v[f]) == null) return null;
    out[f] = v[f];
  }
  const pairOk = (a, b) => out[a] == null || out[b] == null || out[a] <= out[b];
  if (!pairOk('wins', 'battles')) return null;
  if (!pairOk('baseWins', 'baseBattles')) return null;
  if (!pairOk('baseHits', 'baseShots')) return null;
  if (!pairOk('baseSurvived', 'baseBattles')) return null;
  if (out.baseFrags != null && out.baseBattles != null && out.baseFrags > 7 * out.baseBattles)
    return null;
  if (typeof v.startedAt !== 'string') return null;
  const startedMs = Date.parse(v.startedAt);
  if (!Number.isFinite(startedMs) || startedMs > Date.now() + 5 * 60 * 1000) return null;
  out.startedAt = new Date(startedMs).toISOString();
  if (v.gameDay != null) {
    if (!validDateStr(v.gameDay)) return null;
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    if (v.gameDay > tomorrow) return null;
    out.gameDay = v.gameDay;
  }
  return out;
}
function sanitizeImportedDailyGoals(v) {
  if (!v || typeof v !== 'object') return null;
  const b = strictInt(v.targetBattles);
  const w = strictNum(v.targetWinrate);
  if (b == null || b < 0 || b > 1000) return null;
  if (w == null || w < 0 || w > 100) return null;
  return { targetBattles: b, targetWinrate: w };
}

module.exports = {
  ACCOUNT_SCOPED_FIELDS: ACCOUNT_SCOPED_FIELDS,
  resetAccountScoped: resetAccountScoped,
  AVERAGES_LIVE_TTL_MS: AVERAGES_LIVE_TTL_MS,
  AVERAGES_BUNDLED_TTL_MS: AVERAGES_BUNDLED_TTL_MS,
  normalizeAveragesCache: normalizeAveragesCache,
  averagesCacheFresh: averagesCacheFresh,
  writeAveragesCache: writeAveragesCache,
  bundledMayReplace: bundledMayReplace,
  emptyTickAction: emptyTickAction,
  honestDelta: honestDelta,
  deltaView: deltaView,
  honestPct: honestPct,
  validateAiLongText: validateAiLongText,
  buildCsv: buildCsv,
  csvCell: csvCell,
  CONSENT_FIELDS: CONSENT_FIELDS,
  sanitizeImportedSettings: sanitizeImportedSettings,
  sanitizeImportedSession: sanitizeImportedSession,
  sanitizeImportedDailyGoals: sanitizeImportedDailyGoals,
};
