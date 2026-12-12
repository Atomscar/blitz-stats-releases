// ipc-validate.js — 2.3.0 пакет П13 (п.54): валидаторы payload по
// реестру IPC (tools/ipc-registry.json). Проверка senderFrame уже есть
// в main (обёртка ipcMain.handle); здесь — типы/размеры аргументов
// каждого канала до обработчика: битый payload не доходит до логики,
// а честно отклоняется с причиной. Неизвестный канал — отказ (реестр
// и регистрация сверяются тестом: канал без валидатора не пройдёт).
// Правила мягкие к необязательным аргументам (undefined/null там, где
// обработчик их ждёт), строгие к типу, когда значение пришло, и к
// размеру (шторм мегабайтами через IPC не проходит).
// ПИПК230: канал — только собственный ключ реестра (__proto__/toString
// не спецификация); payload внутри объекта/массива ограничен бюджетом
// узлов/символов/глубины итеративным обходом без выборочной слепоты
// (глубокая вложенность на любом индексе видна, ветвление не даёт
// астрономического обхода в main); диапазоны/целые/enum/непустые
// обязательные строки; лишние аргументы — отказ.

const MAX_STRING = 8192;
const MAX_BIG_STRING = 12 * 1024 * 1024; // export-png dataUrl
const MAX_ARRAY = 5000;
const MAX_OBJECT_KEYS = 200;
const MAX_DEPTH = 8;
const MAX_NODES = 10000; // бюджет узлов вложенного payload
const MAX_PAYLOAD_CHARS = 128 * 1024; // суммарно строки+ключи внутри объекта/массива

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// Итеративный обход с жёстким бюджетом: считает узлы, суммарную длину
// строк и ключей, глубину, длину массивов и число полей — на ВСЁМ
// payload, без срезов «первые 100/200». Бюджет исчерпан — ранний отказ,
// поэтому ветвящаяся структура не превращается в DoS main-процесса, а
// цикл упирается в глубину/бюджет, а не в бесконечный обход.
function payloadBudgetError(root) {
  let nodes = 0;
  let chars = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [v, depth] = stack.pop();
    nodes += 1;
    if (nodes > MAX_NODES) return 'слишком большой объект (бюджет узлов)';
    if (depth > MAX_DEPTH) return 'слишком глубокий объект';
    if (typeof v === 'string') {
      chars += v.length;
      if (chars > MAX_PAYLOAD_CHARS) return 'слишком большой объект (бюджет размера)';
      if (v.includes('\0')) return 'строка содержит NUL';
      continue;
    }
    if (Array.isArray(v)) {
      if (v.length > MAX_ARRAY) return 'массив длиннее ' + MAX_ARRAY;
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], depth + 1]);
      continue;
    }
    if (isObj(v)) {
      const keys = Object.keys(v);
      // ПИПК2-230: __proto__/constructor/prototype в payload — отказ,
      // а не тихий проход к обработчику (prototype pollution на стыках).
      for (const k of keys) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          return 'запрещённый ключ в payload: ' + k;
        }
      }
      if (keys.length > MAX_OBJECT_KEYS) return 'слишком много полей объекта';
      for (let i = keys.length - 1; i >= 0; i--) {
        chars += keys[i].length;
        if (chars > MAX_PAYLOAD_CHARS) return 'слишком большой объект (бюджет размера)';
        stack.push([v[keys[i]], depth + 1]);
      }
    }
    // числа/boolean/null/undefined — лист; BigInt/функции через IPC не
    // сериализуются, но если пришли напрямую — это битый payload.
    if (typeof v === 'bigint' || typeof v === 'function' || typeof v === 'symbol') {
      return 'несериализуемое значение в payload';
    }
  }
  return null;
}
function isCalendarDate(v) {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// Спецификация аргумента: 'bool?' | 'string' | 'string?' | 'id' |
// 'region?' | 'object' | 'object?' | 'array' | 'number' | 'scalar?' |
// ['enum', [...]] | ['string', maxLen] |
// ['number', {min, max, integer}] | ['date'].
// '?' — undefined/null допустимы. Обязательная строка не бывает пустой:
// обработчик ждёт значение (ключ лицензии, режим, ник), пустая — отказ.
function checkArg(spec, value) {
  const optional = typeof spec === 'string' && spec.endsWith('?');
  const kind = Array.isArray(spec) ? spec[0] : optional ? spec.slice(0, -1) : spec;
  if (value === undefined || value === null) {
    return optional || kind === 'any' ? null : 'аргумент обязателен';
  }
  switch (kind) {
    case 'any':
      return payloadBudgetError(value);
    case 'scalar':
      // id дисплея/цели/боя: строка или число, не объект с вложенностью.
      if (typeof value === 'string') {
        return value.length > 256 || value.includes('\0') ? 'слишком длинный id' : null;
      }
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : 'ожидался строковый или числовой id';
    case 'date':
      return isCalendarDate(value) ? null : 'ожидалась календарная дата ГГГГ-ММ-ДД';
    case 'bool':
      return typeof value === 'boolean' ? null : 'ожидался boolean';
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'ожидалось число';
      const rule = Array.isArray(spec) && isObj(spec[1]) ? spec[1] : {};
      if (rule.integer && !Number.isInteger(value)) return 'ожидалось целое число';
      if (rule.min != null && value < rule.min) return 'число меньше допустимого ' + rule.min;
      if (rule.max != null && value > rule.max) return 'число больше допустимого ' + rule.max;
      return null;
    }
    case 'string': {
      const max = Array.isArray(spec) && spec[1] ? spec[1] : MAX_STRING;
      if (typeof value !== 'string') return 'ожидалась строка';
      if (value.includes('\0')) return 'строка содержит NUL';
      if (!optional && value.trim() === '') return 'строка не должна быть пустой';
      return value.length > max ? 'строка длиннее ' + max + ' символов' : null;
    }
    case 'id': {
      // account/tank/clan id: положительное целое числом или строкой цифр.
      if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0
          ? null
          : 'id должен быть положительным целым';
      }
      // Без ведущих нулей и в safe-integer: '0'/'000123'/id > 2^53 — отказ,
      // такой id обработчик всё равно не сможет честно использовать.
      return typeof value === 'string' &&
        /^[1-9]\d{0,15}$/.test(value) &&
        Number.isSafeInteger(Number(value))
        ? null
        : 'id должен быть положительным целым';
    }
    case 'region':
      return typeof value === 'string' && ['eu', 'na', 'asia', 'ru', 'com'].includes(value)
        ? null
        : 'неизвестный регион';
    case 'object':
      if (!isObj(value)) return 'ожидался объект';
      return payloadBudgetError(value);
    case 'array':
      if (!Array.isArray(value)) return 'ожидался массив';
      if (value.length > MAX_ARRAY) return 'массив длиннее ' + MAX_ARRAY;
      return payloadBudgetError(value);
    case 'enum':
      return Array.isArray(spec[1]) && spec[1].includes(value)
        ? null
        : 'значение вне списка допустимых';
    default:
      return 'неизвестная спецификация валидатора';
  }
}

const NONE = [];
const BOOL_OPT = ['bool?'];
// Канал -> спецификации аргументов (без event). Покрывает весь реестр
// tools/ipc-registry.json; тест сверяет множества в обе стороны.
const IPC_SPECS = {
  // widget
  'close-widget-settings': NONE,
  'copy-widget-stats': NONE,
  'move-widget-next-display': NONE,
  'open-widget-settings': NONE,
  'reset-widget-position': NONE,
  'reset-widget-settings': NONE,
  'set-widget-display': ['scalar?'],
  'set-widget-mode': ['bool'],
  'set-widget-view': ['string', 'bool?'],
  'snap-widget-to-grid': ['number?'],
  'toggle-widget-dock': NONE,
  'widget-click-diag': ['object?'],
  'widget-drag-end': NONE,
  'widget-drag-start': NONE,
  'widget-height': [['number', { min: 1, max: 100000 }]],
  'widget-layout': ['object'],
  'widget-pong': ['number?'],
  'widget-shape': ['array'],
  'widget-width': [['number', { min: 1, max: 100000 }]],
  // stats
  'battle-toast-hover': ['bool'],
  'close-battle-toast': NONE,
  'compare-tanks': ['id', 'id'],
  'delete-goal': ['scalar?'],
  'duo-refresh': NONE,
  'duo-reset': NONE,
  'duo-start': ['id', 'string?', 'region?'],
  'duo-stop': NONE,
  'get-session-tanks': BOOL_OPT,
  'get-state': NONE,
  'get-tank-directory': NONE,
  'get-tank-profile': ['id'],
  'get-tournaments': NONE,
  'get-vehicle-profile': ['id'],
  'get-vehicles': BOOL_OPT,
  'open-session-tab': NONE,
  'open-tank-card': ['id'],
  'record-battle': ['object'],
  refresh: BOOL_OPT,
  'refresh-taskbar-icon': NONE,
  'reload-top-tanks': NONE,
  'request-ai-session-analysis': BOOL_OPT,
  'reset-session': NONE,
  'save-goal': ['object'],
  'scout-battle': ['string?'],
  'set-custom-period': [['date'], ['date']],
  'set-daily-goals': ['object'],
  'set-mode': [['enum', ['regular', 'rated']]],
  'set-muted': ['bool'],
  'set-period': [['enum', ['session', 'today', 'week', 'month', 'all', 'custom']]],
  'set-recent-n': [['number', { integer: true, min: 1, max: 100000 }]],
  'set-vehicles-columns': ['array'],
  'start-tracking': NONE,
  'test-battle-popup': NONE,
  'battle-card-png': ['object?'],
  'session-card-png': ['object?'],
  // diag
  'explain-diagnostics': NONE,
  'get-diagnostics': NONE,
  'log-renderer-error': ['object?'],
  'open-error-log': NONE,
  'run-diagnostics': NONE,
  'send-error-report': ['string'],
  'send-feedback': ['object'],
  // app
  'analytics-event': ['string', 'object?'],
  'apply-staged-repair': NONE,
  'check-integrity': NONE,
  'discord-status': NONE,
  'dismiss-whats-new': NONE,
  'fetch-medals-full': NONE,
  'hotkey-status': NONE,
  'load-averages': BOOL_OPT,
  'mark-whats-new-seen': NONE,
  'ocr-economy-add': ['object'],
  'reload-achievements': NONE,
  'repair-integrity': NONE,
  'save-settings': ['object'],
  'scout-pick-image': NONE,
  'view-hotkey-status': NONE,
  // license
  'activate-license': ['string'],
  'deactivate-license': NONE,
  'export-license': NONE,
  'import-license': NONE,
  'trial-check': NONE,
  'trial-start': ['string?'],
  'trial-status': NONE,
  // account
  'account-card-png': ['object?'],
  'check-api-key': ['string?'],
  'clan-members': ['id', 'region?'],
  'clear-account': NONE,
  'compare-player': ['id', 'string?', 'region?'],
  'fetch-clan-stats': ['id', 'region?'],
  'fetch-watchlist-stats': NONE,
  'preview-player': ['id', 'string?', 'region?'],
  'request-ai-account-analysis': BOOL_OPT,
  'save-watchlist': ['array'],
  'search-clans': ['string', 'region?'],
  'search-players': ['string', 'region?'],
  'select-account': ['id', 'string', 'region?'],
  'wg-login': ['region?'],
  'wg-logout': NONE,
  // ai
  'request-ai-analysis': ['scalar?', 'bool?'],
  'request-ai-coach': BOOL_OPT,
  // update
  'check-updates': BOOL_OPT,
  'download-update': NONE,
  'open-update-download': NONE,
  'open-updater-log': NONE,
  'set-beta-channel': ['bool'],
  // data
  'clear-replays': NONE,
  'export-bundle': NONE,
  'export-card-pdf': NONE,
  'export-png': [['string', MAX_BIG_STRING]],
  'export-settings': NONE,
  'export-stats': ['string?'],
  'import-replays': NONE,
  'import-settings': NONE,
  'import-stats': NONE,
  'p6-card-png': ['object?'],
};

function validateIpcPayload(channel, args) {
  // Только собственный ключ реестра: IPC_SPECS['__proto__'] /
  // ['toString'] — наследование Object.prototype, не спецификация.
  const spec =
    typeof channel === 'string' && Object.hasOwn(IPC_SPECS, channel)
      ? IPC_SPECS[channel]
      : undefined;
  if (!spec) {
    return { ok: false, reason: 'unknown-channel', message: 'Неизвестный IPC-канал: ' + channel };
  }
  if (args != null && !Array.isArray(args)) {
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'IPC ' + channel + ': аргументы не массив',
    };
  }
  const list = Array.isArray(args) ? args : [];
  // Лишние аргументы — отказ: канал без аргументов не принимает payload
  // (мегабайтная строка в get-state не должна доходить до обработчика).
  // Хвостовой undefined — не аргумент (preload может передать явно).
  for (let i = spec.length; i < list.length; i++) {
    if (list[i] !== undefined) {
      return {
        ok: false,
        reason: 'invalid-payload',
        message: 'IPC ' + channel + ': лишний аргумент ' + (i + 1),
      };
    }
  }
  // Недостающие обязательные и битые типы — отказ с номером аргумента.
  for (let i = 0; i < spec.length; i++) {
    const err = checkArg(spec[i], list[i]);
    if (err) {
      return {
        ok: false,
        reason: 'invalid-payload',
        message: 'IPC ' + channel + ': аргумент ' + (i + 1) + ' — ' + err,
      };
    }
  }
  // Кросс-проверка периода: начало строго раньше конца (как обработчик).
  if (channel === 'set-custom-period' && !(list[0] < list[1])) {
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'IPC set-custom-period: начало периода должно быть раньше конца',
    };
  }
  return { ok: true };
}

module.exports = {
  IPC_SPECS,
  validateIpcPayload,
  checkArg,
  MAX_STRING,
  MAX_BIG_STRING,
  MAX_NODES,
  MAX_PAYLOAD_CHARS,
};
