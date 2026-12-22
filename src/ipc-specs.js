// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
// ipc-specs.js — вынесено из ipc-validate.js (ratchet ≤600): таблица
// спецификаций аргументов IPC-каналов (реестр tools/ipc-registry.json).
// API ipc-validate.js не меняется (реэкспорт IPC_SPECS/MAX_BIG_STRING).
const MAX_BIG_STRING = 12 * 1024 * 1024; // export-png dataUrl
const NONE = [];
const BOOL_OPT = ['bool?'];
// Канал -> спецификации аргументов (без event). Покрывает весь реестр
// tools/ipc-registry.json; тест сверяет множества в обе стороны.
const IPC_SPECS = {
  // BF9: push-каналы main->renderer (tools/ipc-registry.json,
  // группа push-main-to-renderer) — раньше отсутствовали в реестре,
  // направление канала нигде не фиксировалось.
  // GQ14-230: push-каналы несут direction — валидатор invoke их не
  // принимает от рендерера, а не маскирует под invoke-спецификации.
  'auto-refresh-deadline': { direction: 'push', args: ['object?'] },
  'battle-toast': { direction: 'push', args: ['object'] },
  'battle-toast-reset': { direction: 'push', args: ['object'] }, // П28MO28-MO01: {keepQueue} сброс тоста при скрытии
  'battle-toast-update': { direction: 'push', args: ['object'] },
  'blitz-celebrate': { direction: 'push', args: ['object'] },
  'deep-link': { direction: 'push', args: ['object'] }, // ПDU2-230: {action,tab/tankId}
  'import-replays-progress': { direction: 'push', args: ['object'] }, // П23S-BD09
  'replay-import-result': { direction: 'push', args: ['object'] }, // П23S-BD03
  state: { direction: 'push', args: ['object'] },
  'update-progress': { direction: 'push', args: ['numberOrObject'] }, // число или {percent,detail}
  'widget-ping': {
    direction: 'push',
    args: [['number', { integer: true, min: 0, max: 1000000000 }]],
  },
  'widget-sleep': { direction: 'push', args: NONE },
  'widget-wake': { direction: 'push', args: NONE },
  // widget
  'close-widget-settings': NONE,
  'hide-widget': NONE, // ПWMAX-230: ✕ плашки
  'copy-widget-stats': NONE,
  'copy-registry': ['object'], // DH0944D16-ZAC03
  'move-widget-by': [
    ['number', { integer: true, min: -200, max: 200 }],
    ['number', { integer: true, min: -200, max: 200 }],
  ], // П28KU28-KW02 шаг клавиатуры
  'move-widget-next-display': NONE,
  'open-widget-settings': NONE,
  'reset-widget-position': NONE,
  'reset-widget-settings': NONE,
  'set-widget-display': ['scalar?'],
  'set-widget-mode': ['bool'],
  'set-widget-view': [
    ['enum', ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post']],
    'bool?',
  ],
  'snap-widget-to-grid': [['number', { integer: true, min: 0, max: 8 }]],
  'toggle-widget-dock': NONE,
  'widget-click-diag': ['object?'],
  'widget-drag-end': NONE,
  'widget-drag-start': NONE,
  'widget-manual-drag-end': ['object?'], // П24X-230: {x,y}|null
  'widget-manual-drag-move': ['object'], // П24X-230: {x,y} экранная точка
  'widget-manual-drag-start': ['object'], // П24X-230
  'widget-height': [['number', { integer: true, min: 1, max: 10000 }], 'object?'], // GQ15-230 + мета режима/сенсора
  'widget-layout': ['object'],
  'widget-menu-focus': ['bool'], // ПZ6-230
  'widget-pong': [['number', { integer: true, min: 0, max: 1000000000 }]], // ПDU6-230: seq обязателен
  'widget-shape': ['widgetShape'],
  'widget-width': [['number', { integer: true, min: 1, max: 10000 }], 'object?'], // GQ15-230 + мета режима/сенсора
  // stats
  'battle-toast-hover': ['bool', ['enum', ['hover', 'focus']]], // П25BP: kind П24AT-LG02 в спецификации, арность=обработчик
  'close-battle-toast': ['battleId?'], // П23CO-HT07: battleId попапа
  'compare-tanks': ['id', 'id'],
  'delete-goal': ['goalId'],
  'duo-refresh': NONE,
  'duo-reset': NONE,
  'duo-start': ['id', 'nickname?', 'region?'], // FU2-230
  'duo-stop': NONE,
  'get-session-tanks': BOOL_OPT,
  'get-state': NONE,
  'get-battle-history': NONE, // П29RW29-RW01 журнал по запросу QG08
  'quit-hotkey-status': NONE, // DH2049-G/P6: канал в реестре, не дрейф
  'get-tank-directory': NONE,
  'get-tank-profile': ['id'],
  'get-tournaments': NONE,
  'get-vehicle-profile': ['id'],
  'get-vehicles': BOOL_OPT,
  'open-session-tab': { direction: 'both', args: ['object?'] }, // invoke+push одно имя; П26EC-UA02 pending попапа
  'open-tank-card': { direction: 'both', args: ['id'] }, // invoke+push одно имя
  'record-battle': ['recordBattle'],
  refresh: BOOL_OPT,
  'find-in-page': ['object'], // фронт L: {text,forward,findNext} или {stop:true}, валидация в keyboard230
  'refresh-taskbar-icon': NONE,
  'reload-top-tanks': NONE,
  'request-ai-session-analysis': BOOL_OPT,
  'request-ai-tank-analysis': ['id', 'bool?'], // ИИ-МАКС230: Техника, домен stats по субъекту
  'reset-session': NONE,
  'save-goal': ['saveGoal'],
  'set-custom-period': [['date'], ['date']],
  'set-daily-goals': ['dailyGoals'],
  'set-mode': [['enum', ['regular', 'rated']]],
  'set-muted': ['bool'],
  'sound-cue-ack': ['object'], // EC06-230
  'set-period': [
    ['enum', ['session', 'today', 'week', 'month', 'days60', 'days90', 'year', 'custom', 'all']],
  ], // П23CO-HT09
  'set-recent-n': [['enum', [50, 100, 500, 1000]]],
  'set-vehicles-columns': ['vehiclesColumns'],
  'start-tracking': NONE,
  'test-battle-popup': NONE,
  'battle-card-png': ['cardOpts?'],
  'session-card-png': ['cardOpts?'],
  // diag
  'explain-diagnostics': NONE,
  'get-diagnostics': NONE,
  'log-renderer-error': ['object'], // ZDP09 пустой payload не ошибка
  'open-error-log': NONE,
  'run-diagnostics': NONE,
  'diag-screenshot': NONE,
  'send-error-report': [['string', 4000]], // GQ16-230: handler режет до 2000
  'send-feedback': ['object'],
  // app
  'analytics-event': [['enum', ['tab_viewed', 'page_viewed', 'download_clicked']], 'object?'],
  'apply-staged-repair': NONE,
  'check-integrity': NONE,
  'discord-status': NONE,
  'dismiss-whats-new': NONE,
  'fetch-medals-full': NONE,
  'hotkey-status': NONE,
  'hotkey-capture': ['bool'], // П23CO-HT08
  'load-averages': BOOL_OPT,
  'mark-whats-new-seen': NONE,
  'ocr-economy-add': ['object'],
  'reload-achievements': NONE,
  'repair-integrity': NONE,
  'save-settings': ['saveSettings'],
  'reset-settings': NONE, // П29RN29-RN01 только главное окно (не в widget/toast списках)
  'view-hotkey-status': NONE,
  // license
  'activate-license': [['string', 256]], // GQ16-230
  'deactivate-license': NONE,
  'export-license': NONE,
  'import-license': ['licensePath?'], // П23CO-HT05: путь drop или диалог без аргумента
  'trial-check': NONE,
  'trial-start': [['string?', 256]], // GQ16-230
  'trial-status': NONE,
  // account
  'account-card-png': ['cardOpts?'],
  'check-api-key': [['string?', 128]], // GQ16-230
  'clan-members': ['id', 'region?'],
  'clear-account': NONE,
  'clear-recent': ['recentChip?'], // DH2114-O8 + П23CO-HT06: один чип или вся история
  'compare-player': ['id', 'nickname?', 'region?'], // FU2-230
  'fetch-clan-stats': ['id', 'region?'],
  'fetch-watchlist-stats': NONE,
  'preview-player': ['id', 'nickname?', 'region?'], // FU2-230
  'request-ai-account-analysis': BOOL_OPT,
  'save-watchlist': [
    'watchlist',
    'id?',
    'region?',
  ] /* DH1804D16-ZGG01 ownerRegion IE02-230 третий аргумент preload/обработчика, арность=обработчик */,
  'search-clans': ['searchQuery', 'region?'], // П27FS-WG04 сырой ввод к нормализации поиска
  'search-players': ['searchQuery', 'region?'], // П27FS-WG04
  'select-account': ['id', 'nickname?', 'region?'] /* П22SEL232 загрузка по ID без ника, ник придёт из account/info */, // FU2-230
  'wg-login': ['region?'],
  'wg-logout': NONE,
  'delete-all-data': NONE,
  // ai
  'request-ai-analysis': ['battleId', 'bool?'],
  'request-ai-coach': BOOL_OPT,
  // update
  'check-updates': BOOL_OPT,
  'download-update': NONE,
  'open-update-download': NONE,
  'open-updater-log': NONE,
  'set-beta-channel': ['bool'],
  // data
  'clear-replays': NONE,
  'delete-replay-entry': [['string', 128], ['string?', 32], 'region?'], // П28NQ28-NQ07: кап границы = кап обработчика 128
  'delete-battle-history-entry': [['string', 80]], // П28NQ28-NQ07: кап границы = кап обработчика 80
  'export-bundle': NONE,
  'export-card-pdf': [
    'pngDataUrl',
    'nickname?',
    'region?',
    'id?',
  ] /* DH0859D16-ZR02: регион/id снимка в имя PDF */,
  'export-png': [
    'pngDataUrl',
    'nickname?',
    'region?',
    'id?',
  ] /* DH0859D16-ZR01: регион/id снимка в имя PNG */,
  'export-replay-selection': ['replaySelectionText'], // П23CO-HT08-класс: канал был вне реестра валидатора
  'export-settings': NONE,
  'export-stats': [['enum', ['json', 'csv']]],
  'print-page': NONE, // П24V-1292
  'import-replays': NONE,
  'detect-replay-dir': NONE, // ПРЕП230: автоопределение папки реплеев
  'pick-replay-dir': NONE, // ПРЕП230: ручной выбор папки (диалог)
  'import-replays-paths': ['array'], // ПРЕП230: drag-and-drop файлов/папок
  'register-drop-paths': ['array'], // П25CQ-PZ05: preload регистрирует пути реальных File из drop
  'cancel-import-replays': NONE, // П23S-BD09
  'import-settings': NONE,
  'import-stats': ['importText?'], // П23CO-HT04: текст drop или диалог без аргумента
  'p6-card-png': ['p6CardOpts?'],
};
// ПDO11-230: реестр глубоко заморожен — подмена IPC_SPECS[channel]
// снаружи не отключает валидацию канала (NONE/BOOL_OPT общие, seen-set).
(function deepFreezeSpecs(v, seen) {
  if (!v || typeof v !== 'object' || seen.has(v)) return;
  seen.add(v);
  for (const k of Object.keys(v)) deepFreezeSpecs(v[k], seen);
  Object.freeze(v);
})(IPC_SPECS, new Set());

// FS19-230: сам объект exports заморожен — IPC_SPECS нельзя подменить
// в require-cache в обход глубокой заморозки таблицы.
module.exports = Object.freeze({ IPC_SPECS, MAX_BIG_STRING });
