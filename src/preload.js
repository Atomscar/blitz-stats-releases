// preload.js — Electron 45: preload песочный (окна создают его с
// sandbox: true — поток 3, п.115), но намеренно не использует НИЧЕГО
// из того, что удалено в 45 для песочного preload: ни бинарных буферов,
// ни отложенных вызовов, ни модулей событий/таймеров/адресов. Только
// contextBridge + ipcRenderer — поэтому апгрейд 35 → 45 его не ломает.
// Не добавлять сюда require('fs'/'path'/...), буферы или таймеры — всё
// это живёт в main-процессе (main.js).
// ППРЕЛ230: on*-подписки НЕ возвращают ipcRenderer (иначе renderer получил бы
// invoke/send любого канала в обход белого списка) — возвращают функцию отписки.

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('blitz', {
  getState: () => ipcRenderer.invoke('get-state'),
  refresh: (force) => ipcRenderer.invoke('refresh', force),
  setMode: (m) => ipcRenderer.invoke('set-mode', m),
  setPeriod: (p) => ipcRenderer.invoke('set-period', p),
  setCustomPeriod: (from, to) => ipcRenderer.invoke('set-custom-period', from, to),
  setRecentN: (n) => ipcRenderer.invoke('set-recent-n', n),
  getTankProfile: (tankId) => ipcRenderer.invoke('get-tank-profile', tankId),
  setWidgetView: (v, auto) => ipcRenderer.invoke('set-widget-view', v, auto === true), // ПН-3: auto=true — временный автовид, ручной не перезаписывается
  setMuted: (v) => ipcRenderer.invoke('set-muted', v),
  setWidgetMode: (on) => ipcRenderer.invoke('set-widget-mode', on),
  resetWidgetPosition: () => ipcRenderer.invoke('reset-widget-position'),
  resetWidgetSettings: () => ipcRenderer.invoke('reset-widget-settings'), // ПД: сброс настроек виджета к дефолтам
  resetSession: () => ipcRenderer.invoke('reset-session'),
  recordBattle: (b) => ipcRenderer.invoke('record-battle', b),
  // 2.2.6: идеи — OCR-скаут, сравнение танков, Discord, хоткеи, триал.
  scoutBattle: (p) => ipcRenderer.invoke('scout-battle', p),
  scoutPickImage: () => ipcRenderer.invoke('scout-pick-image'),
  compareTanks: (a, b) => ipcRenderer.invoke('compare-tanks', a, b),
  getTournaments: () => ipcRenderer.invoke('get-tournaments'), // П5 п.102
  getVehicleProfile: (tankId) => ipcRenderer.invoke('get-vehicle-profile', tankId), // П5 п.101
  analyticsEvent: (event, props) => ipcRenderer.invoke('analytics-event', event, props), // 2.2.8 (п.44): opt-in, белый список в main
  getTankDirectory: () => ipcRenderer.invoke('get-tank-directory'), // 2.2.7 (баг 5): полный справочник танков
  discordStatus: () => ipcRenderer.invoke('discord-status'),
  hotkeyStatus: () => ipcRenderer.invoke('hotkey-status'),
  viewHotkeyStatus: () => ipcRenderer.invoke('view-hotkey-status'), // пакет 4б (п.17)
  copyWidgetStats: () => ipcRenderer.invoke('copy-widget-stats'), // пакет 4б (п.21)
  widgetLayout: (payload) => ipcRenderer.invoke('widget-layout', payload), // пакет 5 (п.11): пресеты/профили/экспорт-импорт
  trialStart: (email) => ipcRenderer.invoke('trial-start', email),
  trialStatus: () => ipcRenderer.invoke('trial-status'),
  trialCheck: () => ipcRenderer.invoke('trial-check'),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),
  saveGoal: (g) => ipcRenderer.invoke('save-goal', g),
  deleteGoal: (id) => ipcRenderer.invoke('delete-goal', id),
  checkUpdates: (manual) => ipcRenderer.invoke('check-updates', manual),
  checkApiKey: (k) => ipcRenderer.invoke('check-api-key', k),
  searchPlayers: (q, region) => ipcRenderer.invoke('search-players', q, region),
  searchClans: (q, region) => ipcRenderer.invoke('search-clans', q, region),
  clanMembers: (clanId, region) => ipcRenderer.invoke('clan-members', clanId, region),
  selectAccount: (id, nickname, region) =>
    ipcRenderer.invoke('select-account', id, nickname, region),
  clearAccount: () => ipcRenderer.invoke('clear-account'),
  activateLicense: (key) => ipcRenderer.invoke('activate-license', key),
  deactivateLicense: () => ipcRenderer.invoke('deactivate-license'),
  exportLicense: () => ipcRenderer.invoke('export-license'),
  importLicense: () => ipcRenderer.invoke('import-license'),
  startTracking: () => ipcRenderer.invoke('start-tracking'),
  comparePlayer: (id, nick, region) => ipcRenderer.invoke('compare-player', id, nick, region),
  previewPlayer: (id, nick, region) => ipcRenderer.invoke('preview-player', id, nick, region),
  duoStart: (id, nick, region) => ipcRenderer.invoke('duo-start', id, nick, region),
  duoRefresh: () => ipcRenderer.invoke('duo-refresh'),
  duoReset: () => ipcRenderer.invoke('duo-reset'),
  duoStop: () => ipcRenderer.invoke('duo-stop'),
  getVehicles: (force) => ipcRenderer.invoke('get-vehicles', force),
  setVehiclesColumns: (cols) => ipcRenderer.invoke('set-vehicles-columns', cols), // ПТ колонки таблицы техники
  getSessionTanks: (force) => ipcRenderer.invoke('get-session-tanks', force),
  reloadTopTanks: () => ipcRenderer.invoke('reload-top-tanks'),
  reloadAchievements: () => ipcRenderer.invoke('reload-achievements'),
  markWhatsNewSeen: () => ipcRenderer.invoke('mark-whats-new-seen'),
  wgLogin: (region) => ipcRenderer.invoke('wg-login', region),
  wgLogout: () => ipcRenderer.invoke('wg-logout'),
  setDailyGoals: (g) => ipcRenderer.invoke('set-daily-goals', g),
  exportStats: (format) => ipcRenderer.invoke('export-stats', format),
  exportPng: (dataUrl) => ipcRenderer.invoke('export-png', dataUrl),
  dismissWhatsNew: () => ipcRenderer.invoke('dismiss-whats-new'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  openUpdateDownload: () => ipcRenderer.invoke('open-update-download'),
  openUpdaterLog: () => ipcRenderer.invoke('open-updater-log'),
  openErrorLog: () => ipcRenderer.invoke('open-error-log'), // ПИПЦ230: кнопка в Диагностике
  logRendererError: (data) => ipcRenderer.invoke('log-renderer-error', data),
  refreshTaskbarIcon: () => ipcRenderer.invoke('refresh-taskbar-icon'),
  requestAiAnalysis: (battleId, force) =>
    ipcRenderer.invoke('request-ai-analysis', battleId, force),
  requestAiSessionAnalysis: (force) => ipcRenderer.invoke('request-ai-session-analysis', force),
  requestAiAccountAnalysis: (force) => ipcRenderer.invoke('request-ai-account-analysis', force),
  widgetHeight: (h) => ipcRenderer.invoke('widget-height', h),
  widgetShape: (rects) => ipcRenderer.invoke('widget-shape', rects), // 2.2.9: видимые блоки для shape за флагом
  widgetWidth: (w) => ipcRenderer.invoke('widget-width', w),
  // widget-v2: drag-grip (p.16), view cycle / next display / dock (p.12/15/19),
  // grid snap (p.15); sleep/wake (p.18) — renderer pauses its own timers.
  widgetDragStart: () => ipcRenderer.invoke('widget-drag-start'),
  widgetDragEnd: () => ipcRenderer.invoke('widget-drag-end'),
  moveWidgetNextDisplay: () => ipcRenderer.invoke('move-widget-next-display'),
  toggleWidgetDock: () => ipcRenderer.invoke('toggle-widget-dock'),
  // 2.2.7 (п.4/п.9): отдельное окно настроек виджета + клик по танку в виджете.
  openWidgetSettings: () => ipcRenderer.invoke('open-widget-settings'),
  widgetClickDiag: (ev) => ipcRenderer.invoke('widget-click-diag', ev), // ПН: спасённый/потерянный клик кнопки виджета
  closeWidgetSettings: () => ipcRenderer.invoke('close-widget-settings'),
  openTankCard: (tankId) => ipcRenderer.invoke('open-tank-card', tankId),
  onOpenTankCard: (cb) => {
    const h = (_e, id) => cb(id);
    ipcRenderer.on('open-tank-card', h);
    return () => ipcRenderer.removeListener('open-tank-card', h);
  },
  setWidgetDisplay: (id) => ipcRenderer.invoke('set-widget-display', id),
  snapWidgetToGrid: (cell) => ipcRenderer.invoke('snap-widget-to-grid', cell),
  // 2.2.7 (пакет 1): heartbeat виджета — main шлёт ping, рендерер отвечает pong.
  onWidgetPing: (cb) => {
    const h = (_e, seq) => cb(seq);
    ipcRenderer.on('widget-ping', h);
    return () => ipcRenderer.removeListener('widget-ping', h);
  },
  widgetPong: (seq) => ipcRenderer.invoke('widget-pong', seq),
  onWidgetSleep: (cb) => {
    const h = () => cb();
    ipcRenderer.on('widget-sleep', h);
    return () => ipcRenderer.removeListener('widget-sleep', h);
  },
  onWidgetWake: (cb) => {
    const h = () => cb();
    ipcRenderer.on('widget-wake', h);
    return () => ipcRenderer.removeListener('widget-wake', h);
  },
  onState: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('state', h);
    return () => ipcRenderer.removeListener('state', h);
  },
  onAutoRefreshDeadline: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('auto-refresh-deadline', h);
    return () => ipcRenderer.removeListener('auto-refresh-deadline', h);
  }, // пакет 6г: дедлайн следующего автоцикла из main
  onUpdateProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('update-progress', h);
    return () => ipcRenderer.removeListener('update-progress', h);
  },
  onBattleToast: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('battle-toast', h);
    return () => ipcRenderer.removeListener('battle-toast', h);
  },
  onBattleToastUpdate: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('battle-toast-update', h);
    return () => ipcRenderer.removeListener('battle-toast-update', h);
  }, // 2.2.8: танк/знак/медали/совет следом
  battleToastHover: (hovering) => ipcRenderer.invoke('battle-toast-hover', !!hovering), // 2.2.8: hover-пауза автозакрытия
  openSessionTab: () => ipcRenderer.invoke('open-session-tab'), // 2.2.8: клик по попапу — вкладка «Сессия»
  onOpenSessionTab: (cb) => {
    const h = () => cb();
    ipcRenderer.on('open-session-tab', h);
    return () => ipcRenderer.removeListener('open-session-tab', h);
  },
  onCelebrate: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('blitz-celebrate', h);
    return () => ipcRenderer.removeListener('blitz-celebrate', h);
  }, // конфетти: залп из main-процесса
  closeBattleToast: () => ipcRenderer.invoke('close-battle-toast'),
  testBattlePopup: () => ipcRenderer.invoke('test-battle-popup'), // пакет 4: тестовый показ попапа
  sessionCardPng: (opts) => ipcRenderer.invoke('session-card-png', opts), // пакет 4: карточка сессии PNG (copy/save)
  battleCardPng: (opts) => ipcRenderer.invoke('battle-card-png', opts), // 2.3.0 п.49: карточка боя PNG из реплея
  exportSettings: () => ipcRenderer.invoke('export-settings'), // 2.2.8 п.68
  importSettings: () => ipcRenderer.invoke('import-settings'),
  accountCardPng: (opts) => ipcRenderer.invoke('account-card-png', opts), // п.62
  p6CardPng: (opts) => ipcRenderer.invoke('p6-card-png', opts), // П6 №119/121
  ocrEconomyAdd: (input) => ipcRenderer.invoke('ocr-economy-add', input), // П6 №122
  sendFeedback: (input) => ipcRenderer.invoke('send-feedback', input), // п.73
  onDeepLink: (cb) => {
    const h = (_e, link) => cb(link);
    ipcRenderer.on('deep-link', h);
    return () => ipcRenderer.removeListener('deep-link', h);
  }, // п.80
  // P1 (2.2.5): реплеи, импорт/экспорт пакета, AI-коуч, клан, вотчлист, медали, бета, PDF, отчёт.
  importReplays: () => ipcRenderer.invoke('import-replays'),
  clearReplays: () => ipcRenderer.invoke('clear-replays'),
  importStats: () => ipcRenderer.invoke('import-stats'),
  exportBundle: () => ipcRenderer.invoke('export-bundle'),
  exportCardPdf: () => ipcRenderer.invoke('export-card-pdf'),
  requestAiCoach: (force) => ipcRenderer.invoke('request-ai-coach', force),
  fetchClanStats: (clanId, region) => ipcRenderer.invoke('fetch-clan-stats', clanId, region),
  fetchMedalsFull: () => ipcRenderer.invoke('fetch-medals-full'),
  saveWatchlist: (list) => ipcRenderer.invoke('save-watchlist', list),
  fetchWatchlistStats: () => ipcRenderer.invoke('fetch-watchlist-stats'),
  loadAverages: (force) => ipcRenderer.invoke('load-averages', force),
  setBetaChannel: (on) => ipcRenderer.invoke('set-beta-channel', on),
  sendErrorReport: (text) => ipcRenderer.invoke('send-error-report', text),
  // 2.2.6: постоянная самодиагностика + автоотчёты.
  getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),
  runDiagnostics: () => ipcRenderer.invoke('run-diagnostics'),
  explainDiagnostics: () => ipcRenderer.invoke('explain-diagnostics'), // 2.2.7: «Объясни диагноз»
  checkIntegrity: () => ipcRenderer.invoke('check-integrity'), // пакет 6в: ручная проверка целостности
  repairIntegrity: () => ipcRenderer.invoke('repair-integrity'), // пакет 6в: целевой ремонт
  applyStagedRepair: () => ipcRenderer.invoke('apply-staged-repair'),
});
