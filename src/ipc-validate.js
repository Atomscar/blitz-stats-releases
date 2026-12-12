// ipc-validate.js — 2.3.0 пакет П13 (п.54): валидаторы payload по
// реестру IPC (tools/ipc-registry.json). Проверка senderFrame уже есть
// в main (обёртка ipcMain.handle); здесь — типы/размеры аргументов
// каждого канала до обработчика: битый payload не доходит до логики,
// а честно отклоняется с причиной. Неизвестный канал — отказ (реестр
// и регистрация сверяются тестом: канал без валидатора не пройдёт).
// Правила мягкие к необязательным аргументам (undefined/null там, где
// обработчик их ждёт), строгие к типу, когда значение пришло, и к
// размеру (шторм мегабайтами через IPC не проходит).
'use strict';

const MAX_STRING = 8192;
const MAX_BIG_STRING = 12 * 1024 * 1024; // export-png dataUrl
const MAX_ARRAY = 5000;
const MAX_OBJECT_KEYS = 200;
const MAX_DEPTH = 8;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function depthOf(v, depth) {
  if (depth > MAX_DEPTH) return depth;
  if (Array.isArray(v)) {
    let m = depth;
    for (const x of v.slice(0, 100)) m = Math.max(m, depthOf(x, depth + 1));
    return m;
  }
  if (isObj(v)) {
    let m = depth;
    for (const k of Object.keys(v).slice(0, MAX_OBJECT_KEYS)) {
      m = Math.max(m, depthOf(v[k], depth + 1));
    }
    return m;
  }
  return depth;
}

// Спецификация аргумента: 'bool?' | 'string' | 'string?' | 'id' |
// 'region?' | 'object' | 'object?' | 'array' | 'number' | 'any?' |
// ['enum', [...]] | ['string', maxLen]. '?' — undefined/null допустимы.
function checkArg(spec, value) {
  const optional = typeof spec === 'string' && spec.endsWith('?');
  const kind = Array.isArray(spec) ? spec[0] : optional ? spec.slice(0, -1) : spec;
  if (value === undefined || value === null) {
    return optional || kind === 'any' ? null : 'аргумент обязателен';
  }
  switch (kind) {
    case 'any':
      return depthOf(value, 0) > MAX_DEPTH ? 'слишком глубокий объект' : null;
    case 'bool':
      return typeof value === 'boolean' ? null : 'ожидался boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'ожидалось число';
    case 'string': {
      const max = Array.isArray(spec) && spec[1] ? spec[1] : MAX_STRING;
      if (typeof value !== 'string') return 'ожидалась строка';
      return value.length > max ? 'строка длиннее ' + max + ' символов' : null;
    }
    case 'id': {
      // account/tank/clan id: положительное целое числом или строкой цифр.
      if (typeof value === 'number') {
        return Number.isInteger(value) && value > 0 ? null : 'id должен быть положительным целым';
      }
      return typeof value === 'string' && /^\d{1,20}$/.test(value)
        ? null
        : 'id должен быть положительным целым';
    }
    case 'region':
      return typeof value === 'string' && ['eu', 'na', 'asia', 'ru', 'com'].includes(value)
        ? null
        : 'неизвестный регион';
    case 'object':
      if (!isObj(value)) return 'ожидался объект';
      if (Object.keys(value).length > MAX_OBJECT_KEYS) return 'слишком много полей объекта';
      return depthOf(value, 0) > MAX_DEPTH ? 'слишком глубокий объект' : null;
    case 'array':
      if (!Array.isArray(value)) return 'ожидался массив';
      if (value.length > MAX_ARRAY) return 'массив длиннее ' + MAX_ARRAY;
      return depthOf(value, 0) > MAX_DEPTH ? 'слишком глубокий объект' : null;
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
  'cycle-widget-view': NONE,
  'move-widget-next-display': NONE,
  'open-widget-settings': NONE,
  'reset-widget-position': NONE,
  'reset-widget-settings': NONE,
  'set-widget-display': ['any?'],
  'set-widget-mode': ['bool'],
  'set-widget-view': ['string', 'bool?'],
  'snap-widget-to-grid': ['number?'],
  'toggle-widget-clickthrough': NONE,
  'toggle-widget-dock': NONE,
  'widget-click-diag': ['object?'],
  'widget-drag-end': NONE,
  'widget-drag-start': NONE,
  'widget-height': ['number'],
  'widget-layout': ['object'],
  'widget-pong': ['number?'],
  'widget-shape': ['array'],
  'widget-width': ['number'],
  // stats
  'achievements-refresh': NONE,
  'battle-toast-hover': ['bool'],
  'close-battle-toast': NONE,
  'compare-tanks': ['id', 'id'],
  'delete-goal': ['any?'],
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
  'refresh-tracking': NONE,
  'reload-top-tanks': NONE,
  'request-ai-session-analysis': BOOL_OPT,
  'reset-session': NONE,
  'reset-tracking': NONE,
  'save-goal': ['object'],
  'scout-battle': ['string?'],
  'set-custom-period': ['string', 'string'],
  'set-daily-goals': ['object'],
  'set-mode': ['string'],
  'set-muted': ['bool'],
  'set-period': ['string'],
  'set-recent-n': ['number'],
  'set-tracking-columns': ['array'],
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
  'check-encyclopedia': NONE,
  'check-integrity': NONE,
  'close-window': ['string?'],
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
  'fetch-clan-compare': ['id', 'id', 'region?'],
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
  'request-ai-analysis': ['any?', 'bool?'],
  'request-ai-coach': BOOL_OPT,
  // update
  'check-updates': BOOL_OPT,
  'download-update': NONE,
  'open-update-download': NONE,
  'open-updater-log': NONE,
  'set-beta-channel': ['bool'],
  'verify-latest-signature': [
    ['string', 65536],
    ['string', 65536],
  ],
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
  const spec = IPC_SPECS[channel];
  if (!spec) {
    return { ok: false, reason: 'unknown-channel', message: 'Неизвестный IPC-канал: ' + channel };
  }
  const list = Array.isArray(args) ? args : [];
  // Лишние аргументы не запрещаем (обработчик их игнорирует), недостающие
  // обязательные и битые типы — отказ с номером аргумента.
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
  return { ok: true };
}

module.exports = { IPC_SPECS, validateIpcPayload, checkArg, MAX_STRING, MAX_BIG_STRING };
