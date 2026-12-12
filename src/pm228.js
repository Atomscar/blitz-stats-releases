// pm228.js — пакет ПМ 2.2.8: хвост мега-аудита 12 Dec 2026 (пп.2–9),
// clamp'ы аудита П5 и находки 07:26 (импорт настроек, CSV).
// Чистые функции без Electron/DOM: main.js и section-a4.js только
// вызывают их на границах. Правила директивы 07:21: модуль ≤600 строк,
// невозможное значение — честный null/«—» + флаг противоречия, а не
// clamp, рисующий правдоподобную цифру; ручной/файловый ввод не
// мутирует официальную статистику и не включает consent-переключатели.

const SettingsValidate = require('./settings-validate.js');
const Hotkeys = require('./hotkeys.js'); // ПХОТ229: импорт валидируется тем же validateAccelerator

// ---------- п.2: account-scoped reset ----------
// Поля, принадлежащие аккаунту: при смене владельца очищаются целиком,
// иначе чужие счётчики закрепляются полом карьеры и историей.
const ACCOUNT_SCOPED_FIELDS = {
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
};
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
function resetAccountScoped(store, newId) {
  const s = store || {};
  const next = newId == null ? null : String(newId);
  if (!next) return { changed: false, cleared: [] };
  const known =
    s.accountScopedOwnerId != null
      ? String(s.accountScopedOwnerId)
      : s.account && s.account.account_id != null
        ? String(s.account.account_id)
        : null;
  const cleared = [];
  if (known && known !== next) {
    for (const [field, empty] of Object.entries(ACCOUNT_SCOPED_FIELDS)) {
      s[field] = Array.isArray(empty) ? [] : empty && typeof empty === 'object' ? {} : empty;
      cleared.push(field);
    }
  } else {
    for (const field of [
      'careerFloor',
      'serverSnapshots',
      'achievements',
      'dailyBase',
      'tracking',
      'duo',
    ]) {
      const owner = ownerOf(s[field]);
      if (owner && owner !== next) {
        s[field] = ACCOUNT_SCOPED_FIELDS[field];
        cleared.push(field);
      }
    }
    if (Array.isArray(s.snapshots)) {
      const before = s.snapshots.length;
      s.snapshots = s.snapshots.filter((e) => !ownerOf(e) || ownerOf(e) === next);
      if (s.snapshots.length !== before) cleared.push('snapshots');
    }
    if (Array.isArray(s.replayFeed)) {
      const before = s.replayFeed.length;
      s.replayFeed = s.replayFeed.filter((e) => !ownerOf(e) || ownerOf(e) === next);
      if (s.replayFeed.length !== before) cleared.push('replayFeed');
    }
  }
  s.accountScopedOwnerId = Number(next);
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
  if (!raw.time || !data || typeof data !== 'object' || !Object.keys(data).length) return null;
  return {
    time: raw.time,
    data: data,
    fetchedAt: Number.isFinite(raw.fetchedAt) ? raw.fetchedAt : 0,
    from: raw.from === 'live' || raw.from === 'bundled' ? raw.from : 'live',
  };
}
function averagesCacheFresh(raw, now) {
  const c = normalizeAveragesCache(raw);
  if (!c) return null;
  const ttl = c.from === 'bundled' ? AVERAGES_BUNDLED_TTL_MS : AVERAGES_LIVE_TTL_MS;
  return now - c.fetchedAt < ttl ? c : null;
}
function writeAveragesCache(compact, fetchedAt, from) {
  return { time: compact.time, data: compact.tanks, fetchedAt: fetchedAt, from: from };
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
  const stale = !s.lastBroadcastAt || now - s.lastBroadcastAt >= EMPTY_TICK_BROADCAST_MS;
  return { save: material || stale, broadcast: material || stale, material: material };
}

// ---------- clamp'ы П5: честная дельта вместо clamp ----------
// Дельта счётчиков: отрицательная или победы > боёв — противоречие
// источников (устаревшая база/правка WG). Значение не подрезается:
// производные null («—» в UI) + флаг contradiction с причиной.
function honestDelta(cur, base) {
  if (cur == null || base == null) return { value: null, contradiction: false };
  const d = Number(cur) - Number(base);
  if (!Number.isFinite(d)) return { value: null, contradiction: true, reason: 'не число' };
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
function honestPct(part, whole) {
  if (part == null || whole == null || !(whole > 0)) return { value: null, contradiction: false };
  if (part < 0 || part > whole) return { value: null, contradiction: true };
  return { value: +((100 * part) / whole).toFixed(2), contradiction: false };
}

// ---------- п.5: валидатор цифр длинных ИИ-разборов ----------
// Разрешены числа из промпта (данные + структура ответа), их округления,
// разности/суммы пар и дополнение до 100; малые целые 0–10 — счёт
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
    if (v >= 0 && v <= 100) allowed.add(+(100 - v).toFixed(2));
  }
  const uniq = Array.from(new Set(base)).slice(0, 120);
  for (const a of uniq) {
    for (const b of uniq) {
      allowed.add(+(a - b).toFixed(2));
      allowed.add(Math.round(a - b));
      allowed.add(+(a + b).toFixed(2));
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
    const rounded = [v, Math.round(v), Math.round(v * 10) / 10, Math.round(v * 100) / 100];
    if (rounded.some((r) => allowed.has(r))) continue;
    // Процент/значение, округлённое моделью до целого от разрешённого.
    let ok = false;
    for (const a of allowed) {
      if (Math.abs(a - v) < 0.51 && Math.abs(a) < 1000) {
        ok = true;
        break;
      }
    }
    if (!ok) bad.push(n.raw);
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
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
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
const CONSENT_FIELDS = [
  'betaChannel',
  'betaChannelChoice',
  'autostart',
  'autostartPath',
  'autostartExplicitOffAt',
  'errorReporting',
  'analyticsOptIn',
  'gpuSafeMode',
];
const BOOL_FIELDS = [
  'ollama',
  'tourDone',
  'aiEnabled',
  'notifyAfterBattle',
  'battlePopups',
  'popupModel',
  'popupAdvice',
  'discordEnabled',
  'autoDetectGame',
  'autoSessionOnGameLaunch',
  'speechEnabled',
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
  'widgetContentProtection',
  'widgetDocked',
  'widgetClickThrough',
  'widgetAutoShow',
  'widgetAutoHide',
  'widgetPulse',
  'widgetAiAdvice',
  'widgetTiltWarning',
  'widgetAutoCompact',
  'widgetHoverDim',
  'widgetSnapEdges',
  'widgetGoalShow',
  'widgetSparkline',
  'widgetCountUp',
  'replayWatch',
  'ocrResultPopup',
  'onboardingDone',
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
  widgetFontSize: ['small', 'medium', 'large'],
  widgetBg: ['dark', 'transparent', 'tank'],
  popupTemplate: ['always', 'win', 'record', 'streak', 'off'],
  popupPosition: ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'],
  soundTheme: ['off', 'classic', 'soft', 'arcade'],
  language: ['ru', 'en', 'uk'],
  closeBehavior: ['tray', 'exit', 'ask'],
  sessionModes: ['all', 'regular', 'rated'],
  popupPreset: ['standard', 'compact', 'record', 'off'],
};
const RANGE_FIELDS = {
  widgetOpacity: [0, 1],
  widgetStatsOpacity: [0, 1],
  widgetHoverDimLevel: [0, 1],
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
    if (CONSENT_FIELDS.includes(field)) {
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
      if (typeof v === 'number' && Number.isFinite(v) && v >= r[0] && v <= r[1]) {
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
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const cur = out.widgetStats && typeof out.widgetStats === 'object' ? out.widgetStats : {};
        out.widgetStats = {
          winrate: typeof v.winrate === 'boolean' ? v.winrate : cur.winrate !== false,
          damage: typeof v.damage === 'boolean' ? v.damage : cur.damage !== false,
          battles: typeof v.battles === 'boolean' ? v.battles : cur.battles !== false,
          survival: typeof v.survival === 'boolean' ? v.survival : cur.survival === true,
        };
        applied.push(field);
      } else skip(field, 'нужен объект');
    } else if (field === 'widgetRows') {
      if (
        v === null ||
        (Array.isArray(v) &&
          v.length <= 32 &&
          v.every((x) => typeof x === 'string' && x.length <= 32))
      ) {
        out.widgetRows = v;
        applied.push(field);
      } else skip(field, 'нужен список строк');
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
    if (typeof v[f] !== 'number' || !Number.isFinite(v[f]) || v[f] < 0) return null;
    out[f] = v[f];
  }
  if (out.wins != null && out.battles != null && out.wins > out.battles) return null;
  if (typeof v.startedAt === 'string' && !Number.isNaN(Date.parse(v.startedAt)))
    out.startedAt = v.startedAt;
  if (typeof v.gameDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.gameDay))
    out.gameDay = v.gameDay;
  return out.startedAt ? out : null;
}
function sanitizeImportedDailyGoals(v) {
  if (!v || typeof v !== 'object') return null;
  const b = v.targetBattles;
  const w = v.targetWinrate;
  if (typeof b !== 'number' || !(b >= 0 && b <= 1000)) return null;
  if (typeof w !== 'number' || !(w >= 0 && w <= 100)) return null;
  return { targetBattles: Math.round(b), targetWinrate: w };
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
