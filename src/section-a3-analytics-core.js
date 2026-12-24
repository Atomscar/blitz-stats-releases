// Blitz Stats — раздел А3, ядро аналитики п.44 (распил: section-a3.js
// был ровно 600/600 без запаса): константы событий/очереди, белый
// список свойств, санитизация свойств и записей офлайн-очереди,
// анонимный id, версия и безопасное время. Дословно из section-a3.js;
// клиент createAnalyticsClient и состояние согласия остались там,
// публичный API прежний — реэкспорт оттуда (===).
const { strictInt, validDateStr } = require('./strict-num230.js');

// ---------- п.44: анонимная аналитика (opt-in, свой клиент) ----------
// SDK не тянем: официальный Electron SDK — бета, размер и риск цепочки
// поставок ради 10 событий не оправданы; шлём тот же batch-формат
// напрямую. Правила: выключено по умолчанию; без ключа проекта —
// полное молчание (события даже не копятся); без identify, только
// анонимный локальный UUID; без session replay; свойства чистятся от
// ников/ключей/почты; офлайн-очередь с потолком, сброс пачками.
// ПLR1-230: список событий нельзя расширить снаружи (push — no-op,
// как POPUP_PRESETS): whitelist не обходится мутацией экспорта.
function readonlyEvents(list) {
  // KX14-230 (как readonlyView POPUP_PRESETS): freeze честный —
  // preventExtensions включает режим, в котором defineProperty
  // реально применяется к target; без него trap врал true, и
  // Object.freeze(ANALYTICS_EVENTS) в section-a3.js падал на
  // proxy-инварианте (defineProperty non-configurable '0').
  let freezing = false;
  const view = new Proxy(list, {
    set: () => true,
    deleteProperty: () => true,
    defineProperty: (t, k, desc) => (freezing ? Reflect.defineProperty(t, k, desc) : true),
    preventExtensions: (t) => {
      freezing = true;
      Object.preventExtensions(t);
      return true;
    },
    get: (t, k, r) => {
      if (k === 'push' || k === 'unshift') return () => t.length;
      if (k === 'pop' || k === 'shift') return () => undefined;
      if (k === 'splice') return () => [];
      if (['sort', 'reverse', 'fill', 'copyWithin'].includes(k)) return () => view;
      return Reflect.get(t, k, r);
    },
  });
  return view;
}
const ANALYTICS_EVENTS = readonlyEvents([
  'app_opened',
  'tab_viewed',
  'stats_refreshed',
  'tank_opened',
  'ai_requested',
  'ai_error',
  'widget_toggled',
  'update_installed',
  'page_viewed',
  'download_clicked',
]);
const ANALYTICS_EVENT_SET = new Set(ANALYTICS_EVENTS);
const ANALYTICS_QUEUE_MAX = 200;
const ANALYTICS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // Y04: очередь аналитики живёт 30 дней, как outbox отчётов
const ANALYTICS_BATCH_MAX = 50;
const ANALYTICS_DEFAULT_HOST = 'https://eu.i.posthog.com';
// ПТЕЛ230: белый список свойств и форматов. Свободный текст (label,
// ник, почта, playerId) в аналитику не уходит по построению — раньше
// deny был только по имени ключа, а значение никто не проверял.
// KF23: semver с prerelease/build, но ПLR2-230: только известные
// токены (alpha/beta/rc/dev/preview[.N], build.N/N) — свободный текст
// в prerelease/build ('-nick-secret', '+build.nick') в аналитику не едет.
// П23VF234: сужение токенов осознанное, но ведущие нули — не версия,
// как в строгой форме OTA-сравнения.
const VERSION_RE =
  /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-(?:alpha|beta|rc|dev|preview)(?:\.(0|[1-9]\d{0,5}))?)?(?:\+(?:build\.(0|[1-9]\d{0,5})|(0|[1-9]\d{0,5})))?$/;
const ANALYTICS_PROP_RULES = {
  tab: (v) => (['main', 'vehicles', 'session', 'progress'].includes(v) ? v : undefined),
  widget: (v) => (typeof v === 'boolean' ? v : undefined),
  on: (v) => (typeof v === 'boolean' ? v : undefined),
  tier: (v) => {
    const n = strictInt(v);
    return n != null && n >= 1 && n <= 11 ? n : undefined;
  },
  // П23VF234: нормализация пробелов/v, как диагностика.
  from: (v) => {
    const nv = typeof v === 'string' ? v.trim().replace(/^v/, '') : '';
    return nv.length <= 64 && VERSION_RE.test(nv) ? nv : undefined;
  },
};
function sanitizeAnalyticsProps(props) {
  const out = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  // ПCY31-230: бросающий getter свойства не роняет track.
  for (const k of Object.keys(ANALYTICS_PROP_RULES)) {
    let v;
    try {
      v = props[k];
    } catch (_e) {
      continue;
    }
    if (v === undefined) continue;
    let clean;
    try {
      clean = ANALYTICS_PROP_RULES[k](v);
    } catch (_e) {
      continue;
    }
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// AO45: версия целиком по формату, суффикс-injection не проходит.
// П23VF234: нормализация пробелов/v, как диагностика.
function cleanAppVersion(v) {
  const nv = typeof v === 'string' ? v.trim().replace(/^v/, '') : '';
  return nv.length <= 64 && VERSION_RE.test(nv) ? nv : '';
}
// AO48: битый/бросающий now() не роняет track.
function safeNowMs(nowFn) {
  try {
    const v = nowFn ? nowFn() : Date.now();
    // EO10: конечное, но вне диапазона Date (1e16) — RangeError в
    // toISOString; неправдоподобное время заменяем реальным.
    return typeof v === 'number' && Number.isFinite(v) && v >= 946684800000 && v <= 4102444800000
      ? v
      : Date.now();
  } catch (_e) {
    return Date.now();
  }
}
function anonymousId(v) {
  // ПLR4-230: nil-UUID — общая «личность» всех, не distinct_id;
  // регистр нормализуется, иначе одна личность двоится.
  if (typeof v !== 'string' || !UUID_RE.test(v)) return 'anonymous';
  const lower = v.toLowerCase();
  return lower === '00000000-0000-0000-0000-000000000000' ? 'anonymous' : lower;
}
// Очередь из storage пересобирается той же валидацией, что track:
// отравленная запись (чужое событие/ник в distinct_id/properties)
// не уходит наружу.
function sanitizeQueuedEvent(raw, appVersion, nowMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let event;
  let timestamp;
  let distinctId;
  let properties;
  try {
    // KF24: бросающий getter записи очереди — null, не падение трекинга.
    event = raw.event;
    timestamp = raw.timestamp;
    distinctId = raw.distinct_id;
    properties = raw.properties;
  } catch (_e) {
    return null;
  }
  if (!ANALYTICS_EVENT_SET.has(event)) return null;
  // KF25: только ISO-8601, 'Dec 12 2026' парсером не воскрешаем.
  if (
    typeof timestamp !== 'string' ||
    // ПLR3-230: зона обязательна — без Z/offset время переинтерпретируется
    // локальной TZ машины (TTL/future зависят от часового пояса).
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(
      timestamp,
    )
  ) {
    return null;
  }
  // FY20-230: 2026-02-31 не перекатывается на 3 марта в очереди.
  if (
    typeof timestamp === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(timestamp) &&
    !validDateStr(timestamp.slice(0, 10))
  )
    return null;
  // KW12-230: 24:00/60 мин/сек — rollover, не валидное время события.
  const timeMatch = timestamp.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/i);
  if (timeMatch && (+timeMatch[1] > 23 || +timeMatch[2] > 59 || +(timeMatch[3] || 0) > 59))
    return null;
  // П28MY28-MY12: зона только -12:00..+14:00, как в соседних модулях.
  const offMatch = timestamp.match(/([+-])(\d{2}):?(\d{2})$/);
  if (
    offMatch &&
    (+offMatch[3] > 59 || +offMatch[2] * 60 + +offMatch[3] > (offMatch[1] === '+' ? 840 : 720))
  )
    return null;
  const ts = Date.parse(timestamp);
  if (!Number.isFinite(ts)) return null;
  // Y04: протухшее событие из очереди не отправляется после повторного
  // включения согласия спустя месяцы.
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  if (ts < now - ANALYTICS_TTL_MS) return null;
  if (ts > now + 5 * 60 * 1000) return null; // AO46: событие из будущего
  return {
    event: event,
    distinct_id: anonymousId(distinctId),
    timestamp: new Date(ts).toISOString(),
    properties: Object.assign(sanitizeAnalyticsProps(properties), {
      $lib: 'blitz-stats',
      $geoip_disable: true, // EB13: PostHog не обогащает IP геолокацией
      app_version: cleanAppVersion(appVersion),
    }),
  };
}

module.exports = {
  ANALYTICS_EVENTS,
  ANALYTICS_QUEUE_MAX,
  ANALYTICS_TTL_MS,
  ANALYTICS_BATCH_MAX,
  ANALYTICS_DEFAULT_HOST,
  sanitizeAnalyticsProps,
  cleanAppVersion,
  safeNowMs,
  anonymousId,
  sanitizeQueuedEvent,
};
