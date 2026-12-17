// preload.js — Electron 45: preload песочный (окна создают его с
// sandbox: true — поток 3, п.115), но намеренно не использует НИЧЕГО
// из того, что удалено в 45 для песочного preload: ни бинарных буферов,
// ни отложенных вызовов, ни модулей событий/таймеров/адресов. Только
// contextBridge + ipcRenderer и веб-таймер setTimeout для IPC-таймаута
// (ПDW-230) — поэтому апгрейд 35 → 45 его не ломает.
// Не добавлять сюда require('fs'/'path'/...), буферы или модули таймеров —
// всё это живёт в main-процессе (main.js).
// ППРЕЛ230: on*-подписки НЕ возвращают ipcRenderer (иначе renderer получил бы
// invoke/send любого канала в обход белого списка) — возвращают функцию отписки.

const { contextBridge, ipcRenderer, webUtils } = require('electron');
// П28NQ28-NQ04: вид окна — снимок query при загрузке preload (до скриптов
// страницы); history.pushState рендерера снимок не меняет.
// biome-ignore format: SL04 regex первого mode в одну строку с && (proof извлекает литерал)
const IS_MAIN_WINDOW_AT_LOAD =
  typeof location !== 'undefined' && /^\?(?:(?!(?:m|%6d)(?:o|%6f)(?:d|%64)(?:e|%65)=)[^&]*&)*(?:m|%6d)(?:o|%6f)(?:d|%64)(?:e|%65)=(?:f|%66)(?:u|%75)(?:l|%6c)(?:l|%6c)(?:&|$)/i.test(location.search || '') &&
  new URLSearchParams(location.search || '').get('mode') === 'full'; // SL04 первый mode, как рендерер
// AC10: on*-подписка с не-функцией — тихий no-op с функцией отписки,
// а не исключение внутри preload при первом же событии.
// ПDU5-230: дедуп подписок (тот же callback на тот же канал — один
// listener) + кап на канал; исключение callback репортится в main
// через log-renderer-error прямо из preload (hook рендерера в
// изолированном мире preload недоступен).

// ПDW-230: каждый invoke — с таймаутом по классу канала. Зависший handler
// main (диалог, сеть без дедлайна, deadlock) раньше вешал await рендерера
// навсегда: кнопки в состоянии загрузки без выхода. Теперь — читаемая
// ошибка, которую ловят guardedClick/catch вызывающих.
const IPC_TIMEOUT_LONG_MS = 75 * 60 * 1000; // П26DY-TP01/П28NL28-NL05: худший download-update = дельта 15 мин + полная 3x15 мин + паузы 35 с + проверка 60 с + 2 подписи по ~65 с ≈ 64,4 мин; IPC не короче бюджета main
const IPC_TIMEOUT_AI_MS = 180 * 1000;
const IPC_TIMEOUT_NET_MS = 270 * 1000; // П26DY-TP02 + ПDH0339D16-UK05: ручной check-updates в очереди за авто ждёт 2×(60 с канал + 64,5 с подпись с повторами TP06) = 249 с; NET не короче худшего пути main
const IPC_TIMEOUT_DEFAULT_MS = 30 * 1000;
const IPC_LONG_CHANNELS = new Set([
  'import-replays',
  'import-replays-paths',
  'pick-replay-dir',
  'import-stats',
  'import-settings',
  'import-license',
  'export-bundle',
  'export-card-pdf',
  'export-stats',
  'print-page', // П24V-1292: диалог печати, пользователь думает
  'export-replay-selection', // П23BC-ET07
  'export-settings',
  'export-license',
  'export-png',
  'account-card-png',
  'battle-card-png',
  'session-card-png',
  'p6-card-png',
  'wg-login',
  'download-update',
  'delete-all-data',
  'check-integrity',
  'repair-integrity',
  'apply-staged-repair',
  'run-diagnostics',
  'diag-screenshot',
  'ocr-economy-add',
  'clear-replays',
  'reset-session', // П26DY-TO02: нативный диалог подтверждения из виджета — пользователь думает дольше 30 с
]);
const IPC_AI_CHANNELS = new Set([
  'request-ai-tank-analysis', // DH2049-G3: та же длинная AI-цепочка, не дефолт 30 с
  'request-ai-analysis',
  'request-ai-session-analysis',
  'request-ai-account-analysis',
  'request-ai-coach',
  'explain-diagnostics',
]);
const IPC_NET_CHANNELS = new Set([
  'refresh',
  'select-account',
  'compare-player',
  'preview-player',
  'search-players',
  'search-clans',
  'clan-members',
  'fetch-clan-stats',
  'duo-start',
  'duo-refresh',
  'get-vehicles',
  'get-session-tanks',
  'reload-top-tanks',
  'reload-achievements',
  'fetch-medals-full',
  'fetch-watchlist-stats',
  'get-tournaments',
  'get-vehicle-profile',
  'get-tank-profile',
  'compare-tanks',
  'check-api-key',
  'activate-license',
  'deactivate-license',
  'trial-start',
  'trial-check',
  'check-updates',
  'load-averages',
  'send-feedback',
  'send-error-report',
  'wg-logout',
  'start-tracking',
  'get-diagnostics',
  'get-battle-history', // П29QG29-QG08 журнал по запросу, не в broadcast
  'refresh-taskbar-icon' /* DH1026D16-ZAT01 бюджет main 20+20+15=55 с длиннее дефолта 30 с */,
]);
function ipcTimeoutMs(channel) {
  if (IPC_LONG_CHANNELS.has(channel)) return IPC_TIMEOUT_LONG_MS;
  if (IPC_AI_CHANNELS.has(channel)) return IPC_TIMEOUT_AI_MS;
  if (IPC_NET_CHANNELS.has(channel)) return IPC_TIMEOUT_NET_MS;
  return IPC_TIMEOUT_DEFAULT_MS;
}
function invokeWithTimeout(channel, ...args) {
  const timeoutMs = ipcTimeoutMs(channel);
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      // П26DR-SP09: язык интерфейса — document.documentElement.lang
      // (рендерер ставит его из настроек); en/uk не получают русский текст.
      let language = 'ru';
      try {
        language = (() => {
          const l = String(
            (typeof document !== 'undefined' &&
              document.documentElement &&
              document.documentElement.lang) ||
              'ru',
          )
            .trim()
            .toLowerCase()
            .split(/[-_]/)[0];
          return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru';
        })(); // ПDH0144D17-ZLV02
      } catch (_e) {
        language = 'ru';
      }
      const seconds = Math.round(timeoutMs / 1000);
      const err = new Error(
        language === 'en'
          ? 'The operation did not respond within ' + seconds + ' s — please try again.'
          : language === 'uk'
            ? 'Операція не відповіла за ' + seconds + ' с — спробуйте ще раз.'
            : 'Операция не ответила за ' + seconds + ' с — попробуйте ещё раз.',
      );
      err.code = 'ipc-timeout';
      err.channel = channel;
      err.timeoutSeconds = seconds;
      reject(err);
    }, timeoutMs);
  });
  let invoked;
  try {
    invoked = ipcRenderer.invoke(channel, ...args);
  } catch (err) {
    // EX19: синхронный throw invoke (неклонебельные аргументы) —
    // rejection вызывающему, а не sync-исключение + осиротевший таймер.
    if (timer !== null) clearTimeout(timer);
    return Promise.reject(err);
  }
  const raced = Promise.race([invoked, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
  // П25CV-QP07: invokeOnce держит запись до реального завершения invoke
  // в main, а не до рендерерного таймаута гонки.
  try {
    Object.defineProperty(raced, '__blitzUnderlying', { value: invoked });
  } catch (_e) {
    reportCallbackError(
      _e,
    ); /* Ф31 catch-sweep: underlying не выставлен — видно в error.log, гонка таймаута работает как раньше */
  }
  return raced;
}

const onEventSubs = new Map(); // channel -> Map<cb, handler>
const REPORT_CHANNEL = 'log-renderer-error';
// IG03/IG16-230: обрезка без lone surrogate на границе.
function truncateSafe(s, max) {
  const cut = s.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}
// IG02-230: message/stack могут быть бросающими getter'ами — извлечение
// ошибки callback'а само не должно ронять handler события.
function safeErrText(err, field, max) {
  let v;
  try {
    v = err != null ? err[field] : undefined;
  } catch (_e) {
    v = undefined;
  }
  if (v == null || v === '') {
    if (field !== 'message') return '';
    try {
      v = String(err);
    } catch (_e) {
      v = 'Ошибка обработчика события';
    }
  }
  try {
    return truncateSafe(String(v), max);
  } catch (_e) {
    return field === 'message' ? 'Ошибка обработчика события' : '';
  }
}
// FU9-230: throttle репортов callback-ошибок в preload: тот же message
// не чаще раза в 10 с (как AC11 в main), шторм событий не плодит IPC.
const reportThrottle = new Map();
function reportCallbackError(err) {
  const message = safeErrText(err, 'message', 500);
  const now = Date.now();
  const last = reportThrottle.get(message);
  if (last !== undefined && now - last >= 0 && now - last < 10000) return; // П29RW29-RW04 sweep откат часов
  if (reportThrottle.size >= 50) reportThrottle.delete(reportThrottle.keys().next().value);
  reportThrottle.set(message, now);
  invokeWithTimeout(REPORT_CHANNEL, {
    type: 'error',
    mode: 'preload',
    message: message, // FU9-230: тот же снимок, что ключ throttle
    stack: safeErrText(err, 'stack', 2000),
  }).then(
    // IG16-230: успешный репорт снимает флаг прежнего провала.
    () => {
      delete globalThis.__blitzPreloadReportFailed;
    },
    (e) => {
      globalThis.__blitzPreloadReportFailed = safeErrText(e, 'message', 500);
    },
  );
}
// IG05-230: каждый подписчик получает свой клон payload — мутация
// первым не видна второму (и исходному объекту события).
function clonePushValue(v) {
  if (!v || typeof v !== 'object') return v;
  try {
    return structuredClone(v);
  } catch (_e) {
    try {
      return JSON.parse(JSON.stringify(v));
    } catch (_e2) {
      return v;
    }
  }
}
// IG15-230: деструктивная операция в полёте не дублируется повторным
// вызовом (двойной клик/повторный invoke) — второй ждёт тот же промис.
const inFlightOnce = new Map();
function invokeOnce(channel, start) {
  const existing = inFlightOnce.get(channel);
  if (existing) return existing;
  const inFlightPromise = start();
  inFlightOnce.set(channel, inFlightPromise);
  const clear = () => {
    if (inFlightOnce.get(channel) === inFlightPromise) inFlightOnce.delete(channel);
  };
  // П25CV-QP07: таймаут рендерера запись не снимает — вторая
  // деструктивная операция поверх живой первой в main не стартует,
  // повтор получает тот же исход; запись живёт до settle invoke.
  const underlying =
    inFlightPromise && inFlightPromise.__blitzUnderlying
      ? inFlightPromise.__blitzUnderlying
      : inFlightPromise;
  underlying.then(clear, clear);
  if (underlying !== inFlightPromise)
    inFlightPromise.then(
      () => {},
      () => {},
    );
  return inFlightPromise;
}
// IG04-230: размер виджета — строго конечное число; '300'/null/true не
// коэрсятся в 300/0/1, а уходят в main как NaN (валидатор отклонит),
// BigInt/Symbol — rejection, а не sync throw.
function strictWidgetSize(v, start) {
  if (typeof v === 'bigint' || typeof v === 'symbol') {
    let language = 'ru';
    try {
      language = (() => {
        const l = String(
          (typeof document !== 'undefined' &&
            document.documentElement &&
            document.documentElement.lang) ||
            'ru',
        )
          .trim()
          .toLowerCase()
          .split(/[-_]/)[0];
        return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru';
      })(); // ПDH0144D17-ZLV02
    } catch (_e) {
      language = 'ru';
    }
    return Promise.reject(
      new TypeError(
        language === 'en'
          ? 'Widget size must be a number'
          : language === 'uk'
            ? 'Розмір віджета має бути числом'
            : 'Размер виджета должен быть числом',
      ),
    ); // П26DR-SP09
  }
  return start(typeof v === 'number' && Number.isFinite(v) ? v : NaN);
}
function onEvent(channel, cb, pick, pickTag) {
  if (typeof cb !== 'function') return () => {};
  let subs = onEventSubs.get(channel);
  // biome-ignore format: ratchet ≤600, инициализация подписок компактно
  if (!subs) { subs = new Map(); onEventSubs.set(channel, subs); }
  // П28NQ28-NQ03: дедуп по callback+форма payload (pickTag), не только callback.
  const tag = pick ? pickTag || 'pick' : '';
  let byTag = subs.get(cb);
  // biome-ignore format: ratchet ≤600, инициализация подписок компактно
  if (!byTag) { byTag = new Map(); subs.set(cb, byTag); }
  const makeOff = (rec) => {
    let done = false; // EX18: unsubscribe идемпотентен на каждый вызов
    return () => {
      if (done) return;
      done = true;
      rec.refs -= 1;
      if (rec.refs <= 0) {
        // ZDP10: слушатель снимается до записи учёта; бросок
        // removeListener не оставляет осиротевший слушатель вне учёта.
        try {
          ipcRenderer.removeListener(channel, rec.h);
        } catch (err) {
          rec.refs = 1;
          done = false;
          throw err;
        }
        byTag.delete(tag);
        if (!byTag.size) subs.delete(cb);
      }
    };
  };
  const existing = byTag.get(tag);
  // biome-ignore format: ratchet ≤600, дедуп компактно
  if (existing) { existing.refs += 1; return makeOff(existing); }
  // EX20+FU8-230: кап отличим флагом capped, возврат — callable noop.
  let total = 0;
  for (const m of subs.values()) total += m.size;
  if (total >= 50) {
    if (!byTag.size) subs.delete(cb); // П28OI28-OI01: отклонённая капой подписка не оставляет пустую запись и не удерживает замыкание
    const cappedOff = () => {};
    cappedOff.capped = true;
    return cappedOff;
  }
  const h = (_e, v) => {
    try {
      // П29QG29-QG08: единственный подписчик получает объект как есть
      // (Electron IPC уже клонировал из main); клон — только при нескольких
      // подписчиках канала, чтобы мутация первого не видна второму (IG05).
      let subsTotalQG = 0;
      for (const mQG of subs.values()) subsTotalQG += mQG.size;
      const payloadQG = pick ? pick(v) : v;
      const result = cb(subsTotalQG > 1 ? clonePushValue(payloadQG) : payloadQG);
      if (result && typeof result.then === 'function') result.then(undefined, reportCallbackError);
    } catch (err) {
      reportCallbackError(err);
    }
  };
  const rec = { h, refs: 1 };
  // ZDP10: живой слушатель раньше записи учёта; бросок ipcRenderer.on
  // мёртвую запись подписки не оставляет.
  ipcRenderer.on(channel, h);
  byTag.set(tag, rec);
  return makeOff(rec);
}
// П25CQ-PZ05 + П26DR-SP07/SP08: дедуп регистрации drop-путей со сроком
// короче provenance main (10 мин): повторный drop позже заново регистрирует.
// Пути одного drop копятся и уходят одним invoke-массивом (кап 600/мин
// на канал не съедает хвост drop из 601+ файлов); flush перед импортом
// сохраняет порядок IPC: регистрация раньше import-*-paths/license.
const registeredDropPaths = new Map(); // path -> expiry timestamp (Date.now)
const pendingDropPaths = [];
let dropFlushScheduled = false;
function flushDropPaths() {
  dropFlushScheduled = false;
  if (!pendingDropPaths.length) return;
  const batch = pendingDropPaths.splice(0, pendingDropPaths.length);
  // П26DY-TO04: main регистрирует не больше 1000 путей за вызов — пакет
  // режется на чанки, а усечение/отказ снимает незарегистрированный
  // хвост из локального дедупа: повторный drop зарегистрирует его заново.
  for (let i = 0; i < batch.length; i += 1000) {
    const chunk = batch.slice(i, i + 1000);
    invokeWithTimeout('register-drop-paths', chunk).then(
      (r) => {
        // ПDH0144D16-TD03: снимаем именно пропущенные по accepted[], счёт registered не префикс.
        if (r && Array.isArray(r.accepted))
          chunk.forEach((p, i) => {
            if (!r.accepted[i]) registeredDropPaths.delete(p);
          });
        else if (
          !r ||
          r.ok === false ||
          r.truncated ||
          (typeof r.registered === 'number' && r.registered < chunk.length)
        )
          for (const p of chunk) registeredDropPaths.delete(p);
      },
      () => {
        for (const p of chunk) registeredDropPaths.delete(p);
      },
    );
  }
}
function queueDropPath(p) {
  const now = Date.now();
  const exp = registeredDropPaths.get(p);
  if (exp !== undefined && exp > now) return;
  registeredDropPaths.set(p, now + 9 * 60 * 1000);
  if (registeredDropPaths.size > 5000) {
    for (const [k, v] of registeredDropPaths) if (v <= now) registeredDropPaths.delete(k);
    if (registeredDropPaths.size > 5000) registeredDropPaths.clear();
    registeredDropPaths.set(p, now + 9 * 60 * 1000);
  }
  pendingDropPaths.push(p);
  if (!dropFlushScheduled) {
    dropFlushScheduled = true;
    queueMicrotask(flushDropPaths);
  }
}
contextBridge.exposeInMainWorld('blitz', {
  getState: () => invokeWithTimeout('get-state'),
  refresh: (force) => invokeWithTimeout('refresh', force === true), // CL9a: строгий boolean
  findInPage: (payload) => invokeWithTimeout('find-in-page', payload), // фронт L: панель Ctrl+F -> main findInPage
  setMode: (m) => invokeWithTimeout('set-mode', m),
  setPeriod: (p) => invokeWithTimeout('set-period', p),
  setCustomPeriod: (from, to) => invokeWithTimeout('set-custom-period', from, to),
  setRecentN: (n) => invokeWithTimeout('set-recent-n', n),
  getTankProfile: (tankId) => invokeWithTimeout('get-tank-profile', tankId),
  setWidgetView: (v, auto) => invokeWithTimeout('set-widget-view', v, auto === true), // ПН-3: auto=true — временный автовид, ручной не перезаписывается
  setMuted: (v) => invokeWithTimeout('set-muted', v === true),
  soundCueAck: (payload) => invokeWithTimeout('sound-cue-ack', payload), // EC06-230
  setWidgetMode: (on) => invokeWithTimeout('set-widget-mode', on === true),
  hideWidget: () => invokeWithTimeout('hide-widget'), // ПWMAX-230: ✕ плашки — скрыть виджет в трей
  resetWidgetPosition: () => invokeWithTimeout('reset-widget-position'),
  resetWidgetSettings: () => invokeWithTimeout('reset-widget-settings'),
  resetSettings: () => invokeWithTimeout('reset-settings'), // ПД + П29RN29-RN01 сброс виджета / главных настроек
  resetSession: () => invokeOnce('reset-session', () => invokeWithTimeout('reset-session')), // JW10-230
  recordBattle: (b) => invokeWithTimeout('record-battle', b),
  // 2.2.6: идеи — OCR-скаут, сравнение танков, Discord, хоткеи, триал.
  /* П26EE-UH03: scout-каналы без потребителя убраны из моста, авто-OCR внутренний */
  compareTanks: (a, b) => invokeWithTimeout('compare-tanks', a, b),
  getTournaments: () => invokeWithTimeout('get-tournaments'), // П5 п.102
  getVehicleProfile: (tankId) => invokeWithTimeout('get-vehicle-profile', tankId), // П5 п.101
  analyticsEvent: (event, props) => invokeWithTimeout('analytics-event', event, props), // 2.2.8 (п.44): opt-in, белый список в main
  getTankDirectory: () => invokeWithTimeout('get-tank-directory'), // 2.2.7 (баг 5): полный справочник танков
  discordStatus: () => invokeWithTimeout('discord-status'),
  hotkeyStatus: () => invokeWithTimeout('hotkey-status'),
  viewHotkeyStatus: () => invokeWithTimeout('view-hotkey-status'), // пакет 4б (п.17)
  quitHotkeyStatus: () => invokeWithTimeout('quit-hotkey-status'), // DH2129-Q
  setHotkeyCapture: (capturing) => invokeWithTimeout('hotkey-capture', capturing === true), // DH0929-DS02
  copyWidgetStats: () => invokeWithTimeout('copy-widget-stats'), // пакет 4б (п.21)
  copyRegistry: (payload) => invokeWithTimeout('copy-registry', payload), // DH0944D16-ZAC03
  widgetLayout: (payload) => invokeWithTimeout('widget-layout', payload), // пакет 5 (п.11): пресеты/профили/экспорт-импорт
  trialStart: (email) => invokeWithTimeout('trial-start', email),
  trialStatus: () => invokeWithTimeout('trial-status'),
  trialCheck: () => invokeWithTimeout('trial-check'),
  saveSettings: (s) => invokeWithTimeout('save-settings', s),
  saveGoal: (g) => invokeWithTimeout('save-goal', g),
  deleteGoal: (id) => invokeWithTimeout('delete-goal', id),
  checkUpdates: (manual) => invokeWithTimeout('check-updates', manual === true),
  checkApiKey: (k) => invokeWithTimeout('check-api-key', k),
  searchPlayers: (q, region) => invokeWithTimeout('search-players', q, region),
  searchClans: (q, region) => invokeWithTimeout('search-clans', q, region),
  clanMembers: (clanId, region) => invokeWithTimeout('clan-members', clanId, region),
  selectAccount: (id, nickname, region) =>
    invokeWithTimeout('select-account', id, nickname, region),
  clearAccount: () => invokeOnce('clear-account', () => invokeWithTimeout('clear-account')), // JW10-230
  clearRecent: (one) => invokeWithTimeout('clear-recent', one), // DH2114-O8 + П23AT-DU06: один чип по {nickname,account_id,region}
  activateLicense: (key) => invokeWithTimeout('activate-license', key),
  deactivateLicense: () => invokeWithTimeout('deactivate-license'),
  exportLicense: () => invokeWithTimeout('export-license'),
  importLicense: (filePath) => {
    flushDropPaths(); // П26DR-SP08
    return invokeWithTimeout('import-license', typeof filePath === 'string' ? filePath : undefined); // П23AV-EB04
  },
  startTracking: () => invokeWithTimeout('start-tracking'),
  comparePlayer: (id, nick, region) => invokeWithTimeout('compare-player', id, nick, region),
  previewPlayer: (id, nick, region) => invokeWithTimeout('preview-player', id, nick, region),
  duoStart: (id, nick, region) => invokeWithTimeout('duo-start', id, nick, region),
  duoRefresh: () => invokeWithTimeout('duo-refresh'),
  duoReset: () => invokeWithTimeout('duo-reset'),
  duoStop: () => invokeWithTimeout('duo-stop'),
  getVehicles: (force) => invokeWithTimeout('get-vehicles', force === true),
  setVehiclesColumns: (cols) => invokeWithTimeout('set-vehicles-columns', cols), // ПТ колонки таблицы техники
  getSessionTanks: (force) => invokeWithTimeout('get-session-tanks', force === true),
  reloadTopTanks: () => invokeWithTimeout('reload-top-tanks'),
  reloadAchievements: () => invokeWithTimeout('reload-achievements'),
  markWhatsNewSeen: () => invokeWithTimeout('mark-whats-new-seen'),
  wgLogin: (region) => invokeWithTimeout('wg-login', region),
  wgLogout: () => invokeWithTimeout('wg-logout'),
  deleteAllData: () => invokeOnce('delete-all-data', () => invokeWithTimeout('delete-all-data')), // Y10 + IG15
  setDailyGoals: (g) => invokeWithTimeout('set-daily-goals', g),
  exportStats: (format) => invokeWithTimeout('export-stats', format),
  printPage: () => invokeWithTimeout('print-page'), // П24V-1292
  exportReplaySelection: (payload) =>
    invokeWithTimeout(
      'export-replay-selection',
      typeof payload === 'string' ? payload.slice(0, 4 * 1024 * 1024) : '',
    ), // П23BC-ET07
  exportPng: (dataUrl, nick, region, accountId) =>
    invokeWithTimeout(
      'export-png',
      dataUrl,
      typeof nick === 'string' ? nick.slice(0, 64) : '',
      ['eu', 'na', 'asia', 'ru'].includes(
        String(region || '')
          .trim()
          .toLowerCase()
          .replace(/^com$/, 'na'),
      )
        ? String(region).trim().toLowerCase().replace(/^com$/, 'na')
        : undefined,
      /^[1-9]\d{0,15}$/.test(String(accountId == null ? '' : accountId).trim())
        ? String(accountId).trim()
        : undefined,
    ) /* DH0859D16-ZR01: снимок аккаунта целиком, мусор региона/id границу IPC не проходит */,
  dismissWhatsNew: () => invokeWithTimeout('dismiss-whats-new'),
  downloadUpdate: () => invokeOnce('download-update', () => invokeWithTimeout('download-update')), // IG15
  openUpdateDownload: () => invokeWithTimeout('open-update-download'),
  openUpdaterLog: () => invokeWithTimeout('open-updater-log'),
  openErrorLog: () => invokeWithTimeout('open-error-log'), // ПИПЦ230: кнопка в Диагностике
  logRendererError: (data) => invokeWithTimeout('log-renderer-error', data),
  // HA18: провал репорта ошибки callback'а виден рендереру, а не
  // только изолированному миру preload (globalThis там недоступен).
  preloadReportFailed: () => globalThis.__blitzPreloadReportFailed || null,
  refreshTaskbarIcon: () =>
    invokeOnce('refresh-taskbar-icon', () =>
      invokeWithTimeout('refresh-taskbar-icon'),
    ) /* DH1026D16-ZAT01 повторный клик не плодит параллельные ie4uinit/PowerShell */,
  requestAiAnalysis: (battleId, force) =>
    invokeWithTimeout('request-ai-analysis', battleId, force === true),
  requestAiSessionAnalysis: (force) =>
    invokeWithTimeout('request-ai-session-analysis', force === true),
  requestAiAccountAnalysis: (force) =>
    invokeWithTimeout('request-ai-account-analysis', force === true),
  widgetHeight: (h, meta) =>
    strictWidgetSize(h, (n) =>
      invokeWithTimeout(
        'widget-height',
        Math.round(n),
        meta && typeof meta === 'object'
          ? { docked: meta.docked === true, coarse: meta.coarse === true }
          : undefined,
      ),
    ), // GQ15+IG04 + режим/сенсор отчёта
  widgetShape: (rects) => invokeWithTimeout('widget-shape', rects), // 2.2.9: видимые блоки для shape за флагом
  widgetWidth: (w, meta) =>
    strictWidgetSize(w, (n) =>
      invokeWithTimeout(
        'widget-width',
        Math.round(n),
        meta && typeof meta === 'object'
          ? { docked: meta.docked === true, coarse: meta.coarse === true }
          : undefined,
      ),
    ), // GQ15+IG04 + режим/сенсор отчёта
  // widget-v2: drag-grip (p.16), view/next display/dock (p.12/15/19), grid snap (p.15), sleep/wake (p.18).
  widgetDragStart: () => invokeWithTimeout('widget-drag-start'),
  widgetMenuFocus: (on) => invokeWithTimeout('widget-menu-focus', on === true), // ПZ6-230: меню виджета — стрелки/Escape
  widgetDragEnd: () => invokeWithTimeout('widget-drag-end'),
  // П24X-230: ручной drag плашки за любое место (экранные точки жеста).
  widgetManualDragStart: (point) => invokeWithTimeout('widget-manual-drag-start', point),
  widgetManualDragMove: (point) => invokeWithTimeout('widget-manual-drag-move', point),
  widgetManualDragEnd: (point) => invokeWithTimeout('widget-manual-drag-end', point),
  moveWidgetBy: (dx, dy) => invokeWithTimeout('move-widget-by', dx, dy), // П28KU28-KW02
  moveWidgetNextDisplay: () => invokeWithTimeout('move-widget-next-display'),
  toggleWidgetDock: () => invokeWithTimeout('toggle-widget-dock'),
  // 2.2.7 (п.4/п.9): отдельное окно настроек виджета + клик по танку в виджете.
  openWidgetSettings: () => invokeWithTimeout('open-widget-settings'),
  widgetClickDiag: (ev) => invokeWithTimeout('widget-click-diag', ev), // ПН: спасённый/потерянный клик кнопки виджета
  closeWidgetSettings: () => invokeWithTimeout('close-widget-settings'),
  openTankCard: (tankId) => invokeWithTimeout('open-tank-card', tankId),
  onOpenTankCard: (cb) => onEvent('open-tank-card', cb),
  setWidgetDisplay: (id) => invokeWithTimeout('set-widget-display', id),
  snapWidgetToGrid: (cell) => invokeWithTimeout('snap-widget-to-grid', cell),
  // 2.2.7 (пакет 1): heartbeat виджета — main шлёт ping, рендерер отвечает pong.
  onWidgetPing: (cb) => onEvent('widget-ping', cb),
  widgetPong: (seq) => invokeWithTimeout('widget-pong', seq),
  onWidgetSleep: (cb) => onEvent('widget-sleep', cb, () => undefined, 'void'),
  onWidgetWake: (cb) => onEvent('widget-wake', cb, () => undefined, 'void'),
  onState: (cb) => onEvent('state', cb),
  // П26DV-TG02: приглашению тура нужны только три признака — pick режет
  // payload до клона, полный structuredClone состояния на broadcast один.
  // biome-ignore format: ratchet ≤600, pick-форма компактно
  onStatePick: (cb) =>
    onEvent('state', cb, (v) => ({
      account: !!(v && v.account),
      tourDone: !!(v && v.tourDone),
      a13: { onboarding: { show: !!(v && v.a13 && v.a13.onboarding && v.a13.onboarding.show) } },
    }), 'state-pick'),
  onAutoRefreshDeadline: (cb) => onEvent('auto-refresh-deadline', cb), // пакет 6г: дедлайн следующего автоцикла из main
  onUpdateProgress: (cb) => onEvent('update-progress', cb),
  onBattleToast: (cb) => onEvent('battle-toast', cb),
  onBattleToastUpdate: (cb) => onEvent('battle-toast-update', cb), // 2.2.8: танк/знак/медали/совет следом
  onBattleToastReset: (cb) =>
    onEvent(
      'battle-toast-reset',
      cb,
      (v) => ({ keepQueue: !!(v && v.keepQueue === true) }),
      'keep-queue',
    ) /* DH0906D16-ZS07 keepQueue белым списком до рендерера */,
  battleToastHover: (hovering, kind) =>
    invokeWithTimeout(
      'battle-toast-hover',
      hovering === true,
      kind === 'focus' ? 'focus' : 'hover',
    ), // 2.2.8 hover-пауза; П24AT-LG02 фокус тем же каналом
  openSessionTab: (pending) => invokeWithTimeout('open-session-tab', pending) /* П26EC-UA02 */, // 2.2.8: клик по попапу — вкладка «Сессия»
  onOpenSessionTab: (cb) => onEvent('open-session-tab', cb, () => undefined, 'void'),
  onCelebrate: (cb) => onEvent('blitz-celebrate', cb), // конфетти: залп из main-процесса
  closeBattleToast: (battleId) => invokeWithTimeout('close-battle-toast', battleId), // П23BZ-GX01: идентичность боя
  testBattlePopup: () => invokeWithTimeout('test-battle-popup'), // пакет 4: тестовый показ попапа
  sessionCardPng: (opts) => invokeWithTimeout('session-card-png', opts), // пакет 4: карточка сессии PNG (copy/save)
  battleCardPng: (opts) => invokeWithTimeout('battle-card-png', opts), // 2.3.0 п.49: карточка боя PNG из реплея
  exportSettings: () => invokeWithTimeout('export-settings'), // 2.2.8 п.68
  importSettings: () => invokeWithTimeout('import-settings'),
  accountCardPng: (opts) => invokeWithTimeout('account-card-png', opts), // п.62
  p6CardPng: (opts) => invokeWithTimeout('p6-card-png', opts), // П6 №119/121
  ocrEconomyAdd: (input) => invokeWithTimeout('ocr-economy-add', input), // П6 №122
  sendFeedback: (input) => invokeWithTimeout('send-feedback', input), // п.73
  onDeepLink: (cb) => onEvent('deep-link', cb), // п.80
  // P1 (2.2.5): реплеи, импорт/экспорт пакета, AI-коуч, клан, вотчлист, медали, бета, PDF, отчёт.
  importReplays: () => invokeWithTimeout('import-replays'),
  // ПРЕП230: откуда брать реплеи — автоопределение папки, ручной
  // выбор папки, drag-and-drop (путь файла даёт webUtils, не File.path).
  detectReplayDir: () => invokeWithTimeout('detect-replay-dir'),
  pickReplayDir: () => invokeWithTimeout('pick-replay-dir'),
  importReplaysPaths: (paths) => {
    flushDropPaths();
    return invokeWithTimeout('import-replays-paths', paths);
  }, // П26DR-SP08
  pathForFile: (file) => {
    try {
      const p = webUtils && file ? webUtils.getPathForFile(file) : '';
      // П25CQ-PZ05: путь реального File из drop регистрируется в main
      // прямо из preload (рендерер канал регистрации не видит и
      // произвольный путь в реестр положить не может).
      // П27HP-ZF02+П28NQ28-NQ04: полный путь — только главному окну по
      // снимку загрузки; узкие окна путь не получают и не регистрируют.
      if (p && IS_MAIN_WINDOW_AT_LOAD) queueDropPath(p); // П26DR-SP07/SP08
      return IS_MAIN_WINDOW_AT_LOAD ? p : '';
    } catch (_e) {
      return '';
    }
  },
  clearReplays: () => invokeOnce('clear-replays', () => invokeWithTimeout('clear-replays')), // JW10-230
  cancelImportReplays: () => invokeWithTimeout('cancel-import-replays'), // П23S-BD09
  onImportReplaysProgress: (cb) => onEvent('import-replays-progress', cb), // П23S-BD09
  onReplayImportResult: (cb) => onEvent('replay-import-result', cb), // П23S-BD03
  deleteReplayEntry: (arenaId, accountId, region) =>
    invokeWithTimeout('delete-replay-entry', arenaId, accountId, region), // П26DM-230 SF0146-SF04
  deleteBattleHistoryEntry: (at) => invokeWithTimeout('delete-battle-history-entry', at),
  importStats: (text) =>
    invokeWithTimeout('import-stats', typeof text === 'string' ? text : undefined), // П23AV-EB04
  exportBundle: () => invokeWithTimeout('export-bundle'),
  // ПAJ-CR02 + П27HD-XR10: ник снимка; main валидирует dataUrl.
  // biome-ignore format: канал на одной строке с invokeWithTimeout — паритет preload/spec
  exportCardPdf: (dataUrl, nickname, region, accountId) =>
    // biome-ignore lint/suspicious/noControlCharactersInRegex: чистка bidi/управляющих из ника
    invokeWithTimeout('export-card-pdf', dataUrl, typeof nickname === 'string' ? [...nickname.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff]/g, '')].slice(0, 64).join('') : '', ['eu', 'na', 'asia', 'ru'].includes(String(region || '').trim().toLowerCase().replace(/^com$/, 'na')) ? String(region).trim().toLowerCase().replace(/^com$/, 'na') : undefined, /^[1-9]\d{0,15}$/.test(String(accountId == null ? '' : accountId).trim()) ? String(accountId).trim() : undefined) /* DH0859D16-ZR02: снимок аккаунта целиком */,
  requestAiCoach: (force) => invokeWithTimeout('request-ai-coach', force === true),
  requestAiTankAnalysis: (tankId, force) =>
    invokeWithTimeout('request-ai-tank-analysis', tankId, force === true), // ИИ-МАКС230
  fetchClanStats: (clanId, region) => invokeWithTimeout('fetch-clan-stats', clanId, region),
  fetchMedalsFull: () => invokeWithTimeout('fetch-medals-full'),
  saveWatchlist: (list, ownerAccountId, ownerRegion) =>
    invokeWithTimeout('save-watchlist', list, ownerAccountId, ownerRegion), // IE02-230
  fetchWatchlistStats: () => invokeWithTimeout('fetch-watchlist-stats'),
  loadAverages: (force) => invokeWithTimeout('load-averages', force === true),
  setBetaChannel: (on) => invokeWithTimeout('set-beta-channel', on === true),
  sendErrorReport: (text) => invokeWithTimeout('send-error-report', text),
  // 2.2.6: постоянная самодиагностика + автоотчёты.
  getDiagnostics: () => invokeWithTimeout('get-diagnostics'),
  getBattleHistory: () => invokeWithTimeout('get-battle-history'), // П29QG29-QG08
  runDiagnostics: () => invokeWithTimeout('run-diagnostics'),
  diagScreenshot: () => invokeWithTimeout('diag-screenshot'),
  explainDiagnostics: () => invokeWithTimeout('explain-diagnostics'), // 2.2.7: «Объясни диагноз»
  checkIntegrity: () => invokeWithTimeout('check-integrity'), // пакет 6в: ручная проверка целостности
  repairIntegrity: () => invokeWithTimeout('repair-integrity'), // пакет 6в: целевой ремонт
  applyStagedRepair: () =>
    invokeOnce('apply-staged-repair', () => invokeWithTimeout('apply-staged-repair')), // П26DR-SP06
});
