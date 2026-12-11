// Blitz Stats 2.2.6 — Electron main process. Written from scratch.
// Two windows: framed full window + frameless always-on-top widget window.
// OTA: electron-updater, ЕДИНСТВЕННЫЙ канал — GitHub
// (DIRECT_UPDATE_BASE = https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main,
// electron-updater appends /latest.yml). Канал Muse-discovery УДАЛЁН
// полностью (dev-security P0, дек 2026): вместе с ним ушло скрытое окно
// Chromium с webSecurity:false/sandbox:false, которое рендерило чужую
// страницу и выполняло в ней JS, и 25-секундное ожидание при проверке
// обновлений. Проверка отозванных ключей идёт напрямую через
// REVOKED_KEYS_URL (тот же GitHub-канал).
// Only the installed NSIS build can self-update; the portable .exe offers
// a manual download instead. No API key is embedded in this code:
// live Wargaming data needs a key the user enters once in Settings.
'use strict';
// 2.2.6 (D-M1, R-PERF-02): отсчёт запуска — от загрузки модуля.
const { performance } = require('node:perf_hooks');
performance.mark('blitz-start');
// 2.2.6 smoke #9 (11 Dec 2026): ранний лог запуска — если Playwright снова
// зависнет на electron.launch, в логе будет видно, дошёл ли main.js до старта.
try { console.log('[BOOT] Blitz Stats main.js start pid=' + process.pid + ' platform=' + process.platform); } catch (e) {}
const { app, BrowserWindow, ipcMain, dialog, globalShortcut, Tray, Menu, nativeImage, shell, screen, safeStorage, crashReporter, session } = require('electron'); // safeStorage — шифрование ключей (dev-security P0)
const path = require('path');
const fs = require('fs');
const https = require('https');
const Celebrate = require('./celebrate.js'); // конфетти: чистая логика событий (залпы, дедупликация)
const P1Features = require('./renderer/p1-features.js'); // п.304: WN8/процентили/«средний игрок» — общий модуль с сайтом, без зависимостей
const GameFeatures = require('./game-features.js'); // 2.2.5 (P1): streaks/tilt, карты/режимы из реплеев, hall of fame — общий модуль с сайтом
const TankSpecs = require('./tank-specs.js'); // 2.2.5 (P1): базовые ТТХ 724 танков из файлов игры 11.22 — Tankopedia-лайт
// 2.2.6 (D-M1, R-PERF-01): тяжёлые модули — ЛЕНИВЫЕ: первый экран
// (окно + сохранённая статистика из store) не ждёт ни один из них.
// lazyRequire возвращает прокси: require происходит при первом
// обращении к свойству модуля, дальше — тот же объект. Поведение при
// ошибке загрузки — как раньше при top-level require (исключение),
// только отложенное до первого использования.
function lazyRequire(modulePath) {
  let mod = null;
  return new Proxy({}, {
    get(_t, prop) {
      if (!mod) mod = require(modulePath);
      return mod[prop];
    }
  });
}
const ReplayParser = lazyRequire('./replay-parser.js'); // 2.2.5 (P1, п.59–60): чистый парсер .wotbreplay (порт wotbreplay-parser, MIT) — карты/режимы/взвод/кредиты только из реплеев
// 2.2.6 (D-M1, Q02): Discord — ОПЦИОНАЛЬНЫЙ модуль: если файл
// повреждён/недоступен, приложение работает без Rich Presence,
// а не падает при запуске. Заглушка повторяет интерфейс
// discord-rpc.js (createDiscordPresence + DISCORD_SETUP):
// status() возвращает те же поля {enabled, hasClientId, installed,
// connected}, что и настоящий модуль (рендерер читает hasClientId /
// installed, renderer/index.html:2908,3101), а opts.getEnabled /
// getClientId учитываются — иначе в fallback-пути UI всегда показывал
// бы «Client ID не задан», даже когда он задан. installed=false —
// честно: библиотека в этом пути недоступна. DISCORD_SETUP — та же
// инструкция, что в discord-rpc.js.
let DiscordRPC;
try { DiscordRPC = require('./discord-rpc.js'); } catch (e) { DiscordRPC = { DISCORD_SETUP: ['1. Открой сайт Discord для разработчиков и нажми «New Application».', '2. Имя — «Blitz Stats». Сохрани, скопируй Application ID (это Client ID).', '3. Слева «Rich Presence» → «Art Assets»: загрузи картинку-логотип (ключ: blitz_logo, до 300 ассетов бесплатно).', '4. Вставь Client ID в настройки Blitz Stats (поле «Discord Client ID») и включи Rich Presence.', '5. Discord должен быть запущен на том же ПК. Без Discord статус просто не показывается — ошибки нет.'].join('\n'), createDiscordPresence: (opts) => { const o = opts || {}; const getEnabled = o.getEnabled || (() => false); const getClientId = o.getClientId || (() => ''); return { status: () => ({ enabled: !!getEnabled(), hasClientId: !!String(getClientId() || '').trim(), installed: false, connected: false }), update: () => ({ ok: false, reason: 'not-installed' }), start: async () => ({ ok: false, reason: 'not-installed' }), stop: async () => ({ ok: true, already: true }) }; } }; try { console.log('[discord] модуль недоступен, Rich Presence отключён: ' + (e && e.message)); } catch (e2) {} } // 2.2.6 (№3): Discord Rich Presence — без Client ID честно отключён
const Hotkeys = require('./hotkeys.js'); // 2.2.6 (№4): горячие клавиши виджета, по умолчанию Ctrl+Shift+B
const GameDetect = require('./game-detect.js'); // 2.2.6 (№5): автодетект игры, только список процессов
const OcrScout = lazyRequire('./ocr-scout.js'); // 2.2.6 (№2): OCR-скаут, движок — tesseract.js (см. ocrEngine ниже)
const Quests = lazyRequire('./quests.js'); // 2.2.6 (№13): свои достижения/квесты
const Trend = require('./trend.js'); // 2.2.6 (№14): тренд формы за 7 дней, минимум 20 боёв
const TankCompare = lazyRequire('./tank-compare.js'); // 2.2.6 (№15): сравнение танков лоб в лоб
const Farm = lazyRequire('./farm.js'); // 2.2.6 (№24): фарм по опыту; кредиты за бой API не отдаёт
const TrialClient = lazyRequire('./trial-client.js'); // 2.2.6: серверный триал (trial-state-machine.js внутри); сервер пока не настроен — честный отказ, локальный триал не тронут
const BlitzkitAverages = require('./blitzkit-averages.json'); // 2.2.6 (№15): средние BlitzKit для сравнения
const http = require('http');
const crypto = require('crypto');
const Diagnostics = require('./diagnostics.js'); // 2.2.6: постоянная самодиагностика + автоотчёты (чистый модуль, без Electron)
const ServerSnapshots = require('./server-snapshots.js'); // 2.2.3: серверные снимки периодов (без ключа — только публичная статистика из канала)
const { spawn } = require('child_process'); // 2.1.11: explicit installer launch (see performQuitAndInstall)
const os = require('os');
const { autoUpdater } = require('electron-updater');

// 2.2.6 (D-M1, Q02): тестовый режим (любой BLITZ_TEST_*) — диалоги
// об ошибках и перезагрузке в нём не показываются, чтобы автотесты
// под xvfb не висели в ожидании клика.
function isTestMode() { try { return Object.keys(process.env).some((k) => k.indexOf('BLITZ_TEST') === 0); } catch (e) { return false; } }
// 2.2.6 (D-M1, Q02): было ли создано хоть одно окно — для диалога
// «Приложение не запустилось» (ставится в createMainWindow /
// createWidgetWindow; объявляется здесь, до обработчиков падений).
let anyWindowCreated = false;

// 2.2.5: single-instance lock — повторный запуск (клик по значку на
// панели задач, второй запуск .exe) НЕ открывает вторую копию, а
// возвращает существующее окно. Без этого в режиме виджета клик по
// значку открывал приложение второй раз (тот же класс багов, что
// падение smoke-теста 2.2.4). Второй экземпляр завершается сразу.
// 2.2.6 (S2): лок запрашивается ЗДЕСЬ, до загрузки store.json и до
// любых сайд-эффектов верхнего уровня (миграции store, trialStartedAt,
// clearStaleUpdateAvailable — все они делают saveStore()). Раньше
// лок был почти в конце файла, ПОСЛЕ всего этого: второй экземпляр
// успевал записать store.json и только потом завершался — гонка
// записи с первым экземпляром. app.quit() до app.ready — тот же приём,
// что был и раньше, просто раньше по файлу: для первого экземпляра
// ничего не меняется, для второго — ноль записей на диск.
// Обработчик 'second-instance' регистрируется здесь же; его тело
// трогает mainWin/widgetMode/setWidgetMode только по событию —
// к тому моменту модуль уже полностью выполнен (объявления let ниже),
// а в патологическом случае события во время выполнения модуля
// try/catch внутри обработчика проглотит ошибку, и окно всё равно
// создастся обычным путём при app.whenReady.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  // 2.2.6 smoke #11 (11 Dec 2026): второй экземпляр обязан выйти
  // МГНОВЕННО и детерминированно. app.quit() до 'ready' ненадёжен:
  // выход может отложиться до ready, а зависший второй экземпляр
  // выглядит в дыме ровно как зависший первый: процесс жив, inspector
  // подключён, окна нет, DevTools молчит. process.exit(0) — сразу.
  // Проверка на Linux/xvfb: второй экземпляр и так выходит за ~3 с,
  // но на Windows-раннере это надо гарантировать, а не надеяться.
  try { console.log('[BOOT] second instance, exiting (lock held by another instance)'); } catch (e) {}
  process.exit(0);
} else {
  try { console.log('[BOOT] single-instance lock acquired'); } catch (e) {}
  app.on('second-instance', () => {
    try {
      if (widgetMode) setWidgetMode(false);
      // 2.2.6 (S1): если главное окно уничтожено, а виджет жив (или
      // виджета нет вовсе), — пересоздать главное окно вместо того,
      // чтобы молча завершить второй экземпляр, ничего не показав.
      if (!mainWin || mainWin.isDestroyed()) createMainWindow();
      if (mainWin && !mainWin.isDestroyed()) {
        if (mainWin.isMinimized()) mainWin.restore();
        mainWin.show();
        try { mainWin.moveTop(); } catch (e) { /* old Electron */ }
        mainWin.focus();
      }
    } catch (e) { /* ignore */ }
  });
}

// Версия — из package.json (app.getVersion()), а не захардкоженный литерал:
// иначе проверки обновлений и «Что нового» расходятся с тегом релиза.
const APP_VERSION = app.getVersion();

// ---------- Песочница (поток 3, п.115) ----------
// app.enableSandbox() — все renderer'ы песочные; окна ниже задают
// sandbox: true явно. preload.js использует только contextBridge +
// ipcRenderer и в песочнице работает (см. шапку preload.js).
// WG-окно входа грузит удалённую страницу Wargaming без preload —
// песочница ему не мешает, навигация в нём — по allowlist ниже.
// ТОЛЬКО Windows: app.enableSandbox() перебивает даже флаг --no-sandbox
// (доказано A/B 10 Dec 2026: с ним под root в Linux — 73 FATAL
// 'Running as root without --no-sandbox' и краш-луп Utility-процесса,
// без него — 0). Приложение — только для Windows, а дымовые тесты
// гоняются в Linux под root с --no-sandbox; per-window sandbox: true
// при этом всё равно действует.
// 2.2.6 smoke #9 (11 Dec 2026): app.enableSandbox() ОТКЛЮЧЁН на Windows.
// Причина: с ним Playwright electron.launch виснет 180 с на GitHub
// Windows-раннерах (процесс стартует, debugger подключается, но окно так
// и не появляется — 0/18 комбинаций); на Linux, где песочница не
// включалась, тот же тест проходит 18/18. Прямой запуск на реальном ПК
// работает и с песочницей, и без неё. Per-window sandbox: true в окнах
// остаётся — изоляция рендереров сохраняется. Включить обратно — только
// через BLITZ_ENABLE_SANDBOX=1, после зелёного дыма с песочницей.
if (process.env.BLITZ_ENABLE_SANDBOX === '1' && process.platform === 'win32') { try { app.enableSandbox(); } catch (e) { /* старые версии Electron */ } }

// ---------- error.log + непойманные ошибки (dev-security P0) ----------
// Реализует пакет github-ops2/error-reports (exe-error-log-addendum.md,
// фрагменты 1–4: error.log, IPC log-renderer-error/open-error-log,
// перехват в renderer) — НЕ применять тот пакет поверх: имена и формат
// те же, дублирования не будет. Плюс обработчики main-процесса
// (uncaughtException/unhandledRejection), которых в пакете ops2
// сознательно не было: здесь они логируют и НЕ делают вид, что всё
// в порядке — uncaughtException после записи в лог завершает процесс
// с кодом 1 (поведение при падении то же, что и раньше, только теперь
// не молча: причина остаётся в error.log), а unhandledRejection только
// пишется в лог — отклонённый промис не должен ронять приложение.
// error.log пишется ВСЕГДА: это локальный файл на ПК игрока, никуда сам
// не отправляется. Отчёт о падении уходит через нашу самодиагностику
// (enqueueErrorReportSync ниже) на собственный приёмник отчётов.
const errorLogPath = path.join(app.getPath('userData'), 'error.log');
const ERROR_LOG_MAX_BYTES = 200 * 1024; // ротация: больше 200 КБ не растём
// Делегирует redactSecrets (патч 03): одно правило чистки на все логи.
function redactForErrorLog(text) { return redactSecrets(text); }
function logAppError(level, msg) {
  const line = new Date().toISOString() + ' [' + (level || 'ERROR') + '] ' + redactForErrorLog(msg);
  try {
    fs.mkdirSync(path.dirname(errorLogPath), { recursive: true });
    try {
      const st = fs.statSync(errorLogPath);
      if (st.size > ERROR_LOG_MAX_BYTES) {
        // Ротация: оставляем последний ~100 КБ, старое отрезаем.
        const raw = fs.readFileSync(errorLogPath, 'utf8');
        fs.writeFileSync(errorLogPath, raw.slice(-100 * 1024));
      }
    } catch (e) { /* файла ещё нет — создастся при записи */ }
    fs.appendFileSync(errorLogPath, line + '\n');
  } catch (e) { /* лог не должен ронять приложение */ }
  try { console.log('[app-error] ' + redactForErrorLog(msg)); } catch (e2) { /* ignore */ }
}
process.on('uncaughtException', (err) => {
  try { logAppError('FATAL', 'uncaughtException: ' + ((err && err.stack) || (err && err.message) || String(err))); } catch (e) { /* лог недоступен */ }
  // 2.2.6: автоотчёт о падении — синхронно в очередь на диск, чтобы
  // отчёт ушёл при следующем запуске (процесс сейчас завершится).
  try { enqueueErrorReportSync(err); } catch (e) { /* отчёт не должен ронять выход */ }
  try { console.error('[fatal] uncaughtException — подробности в error.log'); } catch (e) { /* ignore */ }
  // 2.2.6 (D-M1, Q02): падение ДО первого окна — пользователь иначе
  // видит только молча закрывшееся приложение. Честный диалог с
  // указанием, где подробности (error.log). В тестах не показывается.
  // Отложенная запись store.json при этом сбрасывается на диск синхронно.
  try { if (typeof flushSaveStoreSync === 'function') flushSaveStoreSync(); } catch (e) { /* ignore */ }
  try { if (!anyWindowCreated && !isTestMode()) dialog.showErrorBox('Blitz Stats', 'Приложение не запустилось, подробности в error.log'); } catch (e) { /* диалог не должен ронять выход */ }
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  try {
    const r = reason || 'неизвестная ошибка промиса';
    logAppError('REJECTION', 'unhandledRejection: ' + ((r && r.stack) || (r && r.message) || String(r)));
    // 2.2.6: автоотчёт — в очередь и попытка отправки (приложение живёт).
    enqueueErrorReport(r instanceof Error ? r : new Error(String(r && r.message ? r.message : r))).catch(() => {});
  } catch (e) { /* перехватчик не должен ронять приложение */ }
});

// ---------- crashReporter + падения процессов (поток 3, п.124) ----------
// crashReporter: краши пишутся локально (Crashpad в userData), никуда
// не отправляются (uploadToServer: false). Вместе с error.log это даёт
// след краша, даже когда main-процесс умер молча.
try { crashReporter.start({ uploadToServer: false }); } catch (e) { /* crashReporter недоступен */ }
app.on('render-process-gone', (_e, _wc, details) => {
  try { logAppError('FATAL', 'render-process-gone: reason=' + (details && details.reason) + ' exitCode=' + (details && details.exitCode)); } catch (e2) {}
  // 2.2.6 (D-M1, R-PERF-03): crashed/oom — не только запись в лог:
  // предлагаем перезагрузить окно (данные уже в store.json, перезагрузка
  // их не теряет). Остальные причины (clean-exit, killed и т.п.) —
  // штатные, диалог не нужен. В тестах диалог не показывается.
  try {
    const reason = details && details.reason;
    if ((reason === 'crashed' || reason === 'oom') && _wc && typeof _wc.isDestroyed === 'function' && !_wc.isDestroyed() && !isTestMode()) {
      dialog.showMessageBox({ type: 'error', title: 'Blitz Stats — окно перестало отвечать', message: 'Окно приложения завершилось (' + (reason === 'oom' ? 'не хватило памяти' : 'сбой рендера') + ').', detail: 'Нажмите «Перезагрузить окно», чтобы восстановить интерфейс. Данные сохранены.', buttons: ['Перезагрузить окно', 'Закрыть'], defaultId: 0 }).then((r) => { if (r.response === 0) { try { _wc.reload(); } catch (e) {} } }).catch(() => {});
    }
  } catch (e) { /* диалог не должен ронять приложение */ }
});
app.on('child-process-gone', (_e, details) => { try { logAppError('FATAL', 'child-process-gone: type=' + (details && details.type) + ' reason=' + (details && details.reason)); } catch (e2) {} });

// ---------- Защита окон: навигация, внешние ссылки, права (п.115/117/289) ----------
// hardenWebContents: локальные окна (loadFile) никогда не навигируют
// и не открывают новые окна; WG-окно входа навигирует только по allowlist
// (домены Wargaming + локальный callback 127.0.0.1). Ссылки из UI наружу
// больше не открываются вообще: адреса показываются обычным текстом.
// Наружу ведёт только openDownloadUrl ниже (наш GitHub-канал обновлений).
function isAllowedAuthNavigation(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true; // локальный callback входа
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'api.worldoftanks.eu' || h === 'api.worldoftanks.com' || h === 'api.worldoftanks.asia' ||
      h.endsWith('.worldoftanks.eu') || h.endsWith('.worldoftanks.com') || h.endsWith('.worldoftanks.asia') ||
      h === 'wargaming.net' || h.endsWith('.wargaming.net');
  } catch (e) { return false; }
}
function hardenWebContents(wc, kind) {
  if (!wc || typeof wc.on !== 'function') return;
  try {
    wc.on('will-navigate', (e, url) => {
      if (kind === 'wg-auth' && isAllowedAuthNavigation(url)) return;
      e.preventDefault();
      try { logAppError('ERROR', 'will-navigate заблокирован (' + kind + '): ' + String(url).slice(0, 160)); } catch (e2) {}
    });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  } catch (e) { /* защита окон не должна ронять создание окна */ }
}
// Allowlist ручной загрузки установщика (п.119): только GitHub-канал.
// downloadUrl строится из latest.yml нашего репозитория, но если канал
// скомпрометирован, браузер не должен открывать произвольный адрес.
function isAllowedDownloadUrl(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'raw.githubusercontent.com' && u.pathname.startsWith('/Atomscar/blitz-stats-releases/')) return true;
    if (u.hostname === 'github.com' && u.pathname.startsWith('/Atomscar/blitz-stats-releases/releases/')) return true;
    return false;
  } catch (e) { return false; }
}
function openDownloadUrl(url) {
  if (isAllowedDownloadUrl(url)) { shell.openExternal(url); return true; }
  try { logAppError('ERROR', 'openExternal отклонён (не GitHub-канал): ' + String(url).slice(0, 120)); } catch (e) {}
  return false;
}

// 2.2.6 (D-M1, п.16): русское склонение — тот же алгоритм, что
// plural() в renderer/index.html и renderer/toast.html
// (1 победа / 2 победы / 5 побед; 1 новая медаль / 2 новые медали /
// 5 новых медалей).
function plural(n, one, few, many) { n = Math.abs(Math.round(Number(n) || 0)); const a = n % 100, b = a % 10; if (a > 10 && a < 20) return many; if (b > 1 && b < 5) return few; if (b === 1) return one; return many; }

// ---------- Medal icons (2.2.1, 1:1 с сайта web 2.1.9.4) ----------
// Запасные иконки наград — настоящие картинки медалей из файлов игры.
// Цепочка показа: картинка WG из энциклопедии (normalizeAchImage переписывает
// её в локальный путь) -> локальная запасная (ACH_IMG_FALLBACK ниже) ->
// локальный SVG-силуэт медали. Сети здесь нет вообще (11 дек 2026,
// «всё наше, без внешних ссылок»). «Совместной победы» (jointVictory)
// и «Мстителя» (avenger) нет нигде — для них честная ★.
function localAchPath(kind, file) {
  try {
    const p = path.join(__dirname, 'assets', 'offline', 'achievements', kind, file);
    return fs.existsSync(p) ? '../assets/offline/achievements/' + kind + '/' + file : null;
  } catch (e) { return null; }
}
// 2.2.6: запасные иконки наград — ТОЛЬКО локальные файлы из комплекта
// (assets/offline/achievements/: wikia/<id>.webp — картинки из файлов игры,
// wg/<имя>.png — статика Wargaming). Сетевых адресов здесь больше нет:
// вики (static.wikia.nocookie.net) и статика WG как запасной адрес удалены
// 11 дек 2026 («всё наше, без внешних ссылок»). Цепочка показа: картинка
// WG из энциклопедии (нормализованная в локальный путь) -> эта запасная ->
// локальный SVG-силуэт медали (achImgErr) — сеть не нужна вообще.
// Для «Мастера» (markOfMastery) — wikia/markOfMastery.webp: раньше здесь
// стоял Ace_Tanker.png, но это ДРУГАЯ награда («Танкист-ас»), а не знак
// классности «Мастер». «Совместной победы» (jointVictory) и «Мстителя»
// (avenger) нет нигде — для них честная ★ (в таблице их нет).
const ACH_IMG_FALLBACK = {
  'markOfMastery': '../assets/offline/achievements/wikia/markOfMastery.webp',
  'markOfMasteryI': '../assets/offline/achievements/wikia/markOfMasteryI.webp',
  'markOfMasteryII': '../assets/offline/achievements/wikia/markOfMasteryII.webp',
  'markOfMasteryIII': '../assets/offline/achievements/wikia/markOfMasteryIII.webp',
  'warrior': '../assets/offline/achievements/wikia/warrior.webp',
  'mainGun': '../assets/offline/achievements/wikia/mainGun.webp',
  'supporter': '../assets/offline/achievements/wikia/supporter.webp',
  'camper': '../assets/offline/achievements/wikia/camper.webp',
  'evileye': '../assets/offline/achievements/wikia/evileye.webp',
  'steelwall': '../assets/offline/achievements/wikia/steelwall.webp',
  'defender': '../assets/offline/achievements/wikia/defender.webp',
  'invader': '../assets/offline/achievements/wikia/invader.webp',
  'scout': '../assets/offline/achievements/wikia/scout.webp',
  'heroesOfRassenay': '../assets/offline/achievements/wikia/heroesOfRassenay.webp',
  'medalLafayettePool': '../assets/offline/achievements/wikia/medalLafayettePool.webp',
  'medalRadleyWalters': '../assets/offline/achievements/wikia/medalRadleyWalters.webp',
  'medalKolobanov': '../assets/offline/achievements/wikia/medalKolobanov.webp',
  'medalNikolas': '../assets/offline/achievements/wikia/medalNikolas.webp',
  'medalOskin': '../assets/offline/achievements/wikia/medalOskin.webp',
  'medalLehvaslaiho': '../assets/offline/achievements/wikia/medalLehvaslaiho.webp',
  'medalHalonen': '../assets/offline/achievements/wikia/medalHalonen.webp',
  'medalDeLanglade': '../assets/offline/achievements/wikia/medalDeLanglade.webp',
  'medalTarcay': '../assets/offline/achievements/wikia/medalTarcay.webp',
  'medalBrunoPietro': '../assets/offline/achievements/wikia/medalBrunoPietro.webp',
  'medalBillotte': '../assets/offline/achievements/wikia/medalBillotte.webp',
  'medalFadin': '../assets/offline/achievements/wikia/medalFadin.webp',
  'huntsman': '../assets/offline/achievements/wikia/huntsman.webp',
  'bombardier': '../assets/offline/achievements/wikia/bombardier.webp',
  'ironMan': '../assets/offline/achievements/wikia/ironMan.webp',
  'sturdy': '../assets/offline/achievements/wikia/sturdy.webp',
  'lucky': '../assets/offline/achievements/wikia/lucky.webp',
  'cadet': '../assets/offline/achievements/wikia/cadet.webp',
  'firstBlood': '../assets/offline/achievements/wikia/firstBlood.webp',
  'firstVictory': '../assets/offline/achievements/wikia/firstVictory.webp',
  'diehard': '../assets/offline/achievements/wikia/diehard.webp',
  'invincible': '../assets/offline/achievements/wikia/invincible.webp',
  'kamikaze': '../assets/offline/achievements/wikia/kamikaze.webp',
  'raider': '../assets/offline/achievements/wikia/raider.webp',
  'handOfDeath': '../assets/offline/achievements/wikia/handOfDeath.webp',
  'mousebane': '../assets/offline/achievements/wikia/mousebane.webp',
  'pattonValley': '../assets/offline/achievements/wikia/pattonValley.webp',
  'hunter': '../assets/offline/achievements/wikia/hunter.webp',
  'lionOfSinai': '../assets/offline/achievements/wikia/lionOfSinai.webp',
  'sinaiLion': '../assets/offline/achievements/wikia/sinaiLion.webp',
  'masterGunner': '../assets/offline/achievements/wikia/masterGunner.webp',
  'sharpshooter': '../assets/offline/achievements/wikia/sharpshooter.webp',
  'mechanicEngineer': '../assets/offline/achievements/wikia/mechanicEngineer.webp',
  'tankExpert': '../assets/offline/achievements/wikia/tankExpert.webp',
  'mechanicEngineer0': '../assets/offline/achievements/wikia/mechanicEngineer0.webp',
  'mechanicEngineer1': '../assets/offline/achievements/wikia/mechanicEngineer1.webp',
  'mechanicEngineer2': '../assets/offline/achievements/wikia/mechanicEngineer2.webp',
  'mechanicEngineer3': '../assets/offline/achievements/wikia/mechanicEngineer3.webp',
  'mechanicEngineer4': '../assets/offline/achievements/wikia/mechanicEngineer4.webp',
  'mechanicEngineer5': '../assets/offline/achievements/wikia/mechanicEngineer5.webp',
  'mechanicEngineer6': '../assets/offline/achievements/wikia/mechanicEngineer6.webp',
  'mechanicEngineer7': '../assets/offline/achievements/wikia/mechanicEngineer7.webp',
  'expert0': '../assets/offline/achievements/wikia/expert0.webp',
  'expert1': '../assets/offline/achievements/wikia/expert1.webp',
  'expert2': '../assets/offline/achievements/wikia/expert2.webp',
  'expert3': '../assets/offline/achievements/wikia/expert3.webp',
  'expert4': '../assets/offline/achievements/wikia/expert4.webp',
  'expert5': '../assets/offline/achievements/wikia/expert5.webp',
  'expert6': '../assets/offline/achievements/wikia/expert6.webp',
  'expert7': '../assets/offline/achievements/wikia/expert7.webp',
  'sniper': '../assets/offline/achievements/wikia/sniper.webp',
  'beasthunter': '../assets/offline/achievements/wg/beasthunter.png',
  'armorPiercer': '../assets/offline/achievements/wg/armorPiercer.png',
  'titleSniper': '../assets/offline/achievements/wg/titleSniper.png',
  'sinai': '../assets/offline/achievements/wg/sinai.png',
  'medalOrlik': '../assets/offline/achievements/wg/medalOrlik.png',
  'medalKay': '../assets/offline/achievements/wg/medalKay1.png',
  'medalCarius': '../assets/offline/achievements/wg/medalCarius1.png',
  'medalEkins': '../assets/offline/achievements/wg/medalEkins1.png',
  'medalKnispel': '../assets/offline/achievements/wg/medalKnispel1.png',
  'medalPoppel': '../assets/offline/achievements/wg/medalPoppel1.png',
  'medalPopel': '../assets/offline/achievements/wg/medalPoppel1.png',
  'medalAbrams': '../assets/offline/achievements/wg/medalAbrams1.png',
  'medalLeClerc': '../assets/offline/achievements/wg/medalLeClerc1.png',
  'medalLeclerc': '../assets/offline/achievements/wg/medalLeClerc1.png',
  'medalLavrinenko': '../assets/offline/achievements/wg/medalLavrinenko1.png',
  'tankExpert0': '../assets/offline/achievements/wg/tankExpert0.png',
  'tankExpert1': '../assets/offline/achievements/wg/tankExpert1.png',
  'tankExpert2': '../assets/offline/achievements/wg/tankExpert2.png',
  'tankExpert3': '../assets/offline/achievements/wg/tankExpert3.png',
  'tankExpert4': '../assets/offline/achievements/wg/tankExpert4.png',
  'tankExpert5': '../assets/offline/achievements/wg/tankExpert5.png',
  'tankExpert6': '../assets/offline/achievements/wg/tankExpert6.png',
  'tankExpert7': '../assets/offline/achievements/wg/tankExpert7.png',
  'mechanicEngineer8': '../assets/offline/achievements/wg/mechanicEngineer8.png',
};

// Канал обновлений — GitHub (DIRECT_UPDATE_BASE ниже). Muse-канал
// удалён полностью (dev-security P0): страница Blitz Stats Updates
// больше не используется.
// Direct raw-file base for latest.yml: the PERMANENT GitHub feed —
// https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main
// (repo created by the user 2026-12-09, public, branch main). The file
// latest.yml lives at the repo root and is updated IN PLACE by pushing
// a new commit to the same path, so this URL never changes and never
// expires. electron-updater appends /latest.yml to it. The installer
// binary itself cannot be pushed through the GitHub connector (push_files:
// UTF-8 only, 16 MiB max, no binaries; create_or_update_file: text only;
// no create-release tool; gh auth is forbidden by the connector guide),
// so files[].url inside latest.yml is the ABSOLUTE direct URL of the
// current installer (remote-storage, 48h) — it is refreshed with every
// release together with latest.yml. Full permanence for the installer
// needs a GitHub Release (user drags the .exe into a release once on
// github.com) — the app already switches to the github provider by
// itself when the channel feed carries githubOwner/githubRepo.
const DIRECT_UPDATE_BASE = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main';
// Revoked license keys live in this file at the channel root (seller edits
// it in the repo; the app fetches it with a plain GET). GitHub raw is the
// same channel as OTA — единственный канал обновлений и проверки ключей
// (Muse-discovery удалён, dev-security P0).
const REVOKED_KEYS_URL = DIRECT_UPDATE_BASE + '/revoked.json';
const FULL_W = 1120, FULL_H = 780;
// Widget 2.1.7: a narrow horizontal strip (like a system-monitor bar),
// not a tall card. Width fits 3 stats + controls; height is set by content.
// 2.1.8: three sizes (compact/medium/wide) + background opacity, both
// remembered in settings and applied live to the widget window.
const WIDGET_H = 48;
const WIDGET_SIZES = { compact: 360, medium: 440, wide: 560 };
function widgetWidth() { return WIDGET_SIZES[(store.settings && store.settings.widgetSize) || 'medium'] || 440; }
// ---------- widget-v2: pure helpers (no Electron deps, unit-tested) ----------
// p.8: scale 0.5..2.0 (step 0.05 in the UI). p.9: ordered widget rows.
// p.11: tilt-free hides winrate + streak. p.15: 9-cell snap grid.
// p.19: session streak from the last battles (W/L order, newest last).
const WIDGET_SCALE_MIN = 0.5, WIDGET_SCALE_MAX = 2.0;
function clampWidgetScale(v) {
  const n = Number(v);
  if (!isFinite(n)) return 1;
  return Math.min(WIDGET_SCALE_MAX, Math.max(WIDGET_SCALE_MIN, Math.round(n * 20) / 20));
}
function scaledWidgetSize(baseW, baseH, scale) {
  const s = clampWidgetScale(scale);
  return { w: Math.max(160, Math.round(baseW * s)), h: Math.max(28, Math.round(baseH * s)) };
}
const WIDGET_ROW_DEFS = [
  { id: 'winrate', label: 'Винрейт', icon: '🎯' },
  { id: 'damage', label: 'Ср. урон', icon: '💥' },
  { id: 'battles', label: 'Бои', icon: '⚔️' },
  { id: 'survival', label: 'Выжив.', icon: '🛡️' },
  { id: 'streak', label: 'Серия', icon: '🔥' },
  { id: 'sessionBattles', label: 'Бои сессии', icon: '⏱️' }
];
const WIDGET_ROW_IDS = WIDGET_ROW_DEFS.map((d) => d.id);
function defaultWidgetRows() {
  return [
    { id: 'battles', on: true, sep: true },
    { id: 'damage', on: true, sep: true },
    { id: 'winrate', on: true, sep: false },
    { id: 'survival', on: false, sep: false },
    { id: 'streak', on: false, sep: false },
    { id: 'sessionBattles', on: false, sep: false }
  ];
}
function normalizeWidgetRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Set();
  const out = [];
  for (const r of list) {
    if (!r || typeof r.id !== 'string' || !WIDGET_ROW_IDS.includes(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, on: r.on !== false, sep: r.sep === true });
  }
  for (const d of defaultWidgetRows()) if (!seen.has(d.id)) out.push(d);
  return out;
}
function visibleWidgetRows(rows, tiltFree) {
  const list = normalizeWidgetRows(rows);
  return list.filter((r) => r.on && !(tiltFree && (r.id === 'winrate' || r.id === 'streak')));
}
// 9-cell grid: 0..8 = TL,TC,TR, ML,MC,MR, BL,BC,BR inside a workArea.
function widgetGridPos(wa, w, h, cell) {
  const c = Math.max(0, Math.min(8, cell | 0));
  const col = c % 3, row = Math.floor(c / 3), m = 12;
  const x = col === 0 ? wa.x + m : col === 1 ? wa.x + Math.round((wa.width - w) / 2) : wa.x + wa.width - w - m;
  const y = row === 0 ? wa.y + m : row === 1 ? wa.y + Math.round((wa.height - h) / 2) : wa.y + wa.height - h - m;
  return { x, y };
}
function nearestGridCell(wa, w, h, x, y, threshold) {
  let best = -1, bestD = Infinity;
  for (let c = 0; c < 9; c++) {
    const p = widgetGridPos(wa, w, h, c);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return bestD <= threshold ? best : -1;
}
function clampWidgetPos(p, w, h, displays) {
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return null;
  for (const d of displays) {
    const wa = d.workArea;
    if (p.x >= wa.x - w + 40 && p.x <= wa.x + wa.width - 40 && p.y >= wa.y - h + 20 && p.y <= wa.y + wa.height - 20) {
      return { x: Math.max(wa.x, Math.min(wa.x + wa.width - w, p.x)), y: Math.max(wa.y, Math.min(wa.y + wa.height - h, p.y)) };
    }
  }
  return null;
}
// Streak: consecutive equal results at the end of the battle list.
// battles: [{win:boolean}] oldest..newest. -> {kind:'W'|'L'|null, n:0}
function sessionStreak(battles) {
  if (!Array.isArray(battles) || !battles.length) return { kind: null, n: 0 };
  const last = !!battles[battles.length - 1].win;
  let n = 0;
  for (let i = battles.length - 1; i >= 0; i--) {
    if (!!battles[i].win !== last) break;
    n++;
  }
  return { kind: last ? 'W' : 'L', n };
}
function widgetOpacity() { const v = (store.settings && store.settings.widgetOpacity); return (typeof v === 'number' && v >= 0 && v <= 1) ? v : 0.92; }
function widgetDisplayWorkArea() {
  // p.15: explicit monitor choice (widgetDisplay = display id as string);
  // '' = the display the widget is currently on, else primary.
  try {
    const displays = screen.getAllDisplays();
    if (store.settings && store.settings.widgetDisplay) {
      const d = displays.find((x) => String(x.id) === String(store.settings.widgetDisplay));
      if (d) return d.workArea;
    }
    if (widgetWin && !widgetWin.isDestroyed()) {
      const b = widgetWin.getBounds();
      const d = displays.find((x) => b.x >= x.bounds.x && b.x < x.bounds.x + x.bounds.width && b.y >= x.bounds.y && b.y < x.bounds.y + x.bounds.height);
      if (d) return d.workArea;
    }
    return screen.getPrimaryDisplay().workArea;
  } catch (e) { return { x: 0, y: 0, width: 1920, height: 1040 }; }
}
function applyWidgetSettings() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  // p.19: content protection for streamers (WDA_EXCLUDEFROMCAPTURE).
  try { widgetWin.setContentProtection(!!(store.settings && store.settings.widgetContentProtection)); } catch (e) { /* old Electron */ }
  // p.8: lock = window not movable (drag handle/grip disabled too).
  try { widgetWin.setMovable(!(store.settings && store.settings.widgetLocked)); } catch (e) { /* ignore */ }
  // p.8: scale 50-200% — window size AND renderer zoom move together.
  try { widgetWin.webContents.setZoomFactor(clampWidgetScale(store.settings && store.settings.widgetScale)); } catch (e) { /* ignore */ }
  // 2.2.0: фон виджета — rgba в рендерере (applyWidgetOpacity), а не
  // setOpacity всего окна: setOpacity тускнил и цифры тоже, а ниже 0.5
  // окно становилось почти невидимым. Окно всегда непрозрачное.
  try {
    const [x, y] = widgetWin.getPosition();
    // The strip is resizable:false for the user, but setSize() is ignored
    // on a non-resizable window (compact stayed 440 in the xvfb test) —
    // briefly allow resizing, apply the size, lock it again.
    widgetWin.setResizable(true);
    // 2.2.6: высота — от ПОСЛЕДНЕГО ИЗМЕРЕННОГО контента (CSS-px × scale),
    // а не от текущей высоты окна: curH уже содержит масштаб, и каждый
    // вызов умножал её заново (48→72→108→162… при 1.5x). Панель настроек
    // и список танков сессии попадают сюда через lastWidgetCssH — их
    // высоту сообщает рендерер (reportWidgetHeight учитывает низ панели).
    // Ширина — max(размер по настройке, измеренный контент) × scale:
    // сброс к базовому размеру обрезал бы автоширину 2.2.5, а рендерер
    // не пересообщает неизменную CSS-ширину (dedupe), и окно осталось бы
    // узким. В доке ширина всегда 120 × scale.
    const sc = clampWidgetScale(store.settings && store.settings.widgetScale);
    const docked = !!(store.settings && store.settings.widgetDocked);
    const baseW = docked ? 120 : widgetWidth();
    const contentW = docked ? baseW : Math.max(baseW, lastWidgetCssW || 0);
    const contentH = Math.max(WIDGET_H, lastWidgetCssH);
    widgetWin.setSize(Math.max(160, Math.round(contentW * sc)), Math.max(28, Math.round(contentH * sc)));
    widgetWin.setResizable(false);
    widgetWin.setPosition(x, y);
  } catch (e) { /* ignore */ }
}

const REGIONS = { eu: 'EU', na: 'NA', asia: 'Asia' };
function apiHost(region) { return region === 'na' ? 'api.wotblitz.com' : region === 'asia' ? 'api.wotblitz.asia' : 'api.wotblitz.eu'; }

// ---------- 2.2.4: игровой день (05:00 местного времени) ----------
// Wargaming Blitz: игровой день начинается в 05:00 местного времени.
// «Сегодня», база дня, снимки и сессия раньше считались по UTC
// (toISOString().slice(0, 10)): с 00:00 до 05:00 «сегодня» уже
// переключалось, а бои до 05:00 попадали в «завтра». Единая функция
// gameDayStr() — везде вместо UTC-даты; gameDayShift() — сдвиг дня.
const GAME_DAY_HOUR = 5;
function gameDayStr(ms) {
  const d = new Date(ms == null ? Date.now() : ms);
  d.setHours(d.getHours() - GAME_DAY_HOUR);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function gameDayShift(dateStr, days) {
  const p = String(dateStr || '').split('-');
  const d = new Date(+p[0] || 1970, (+p[1] || 1) - 1, +p[2] || 1);
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// 2.2.4: сессия живёт один игровой день. При смене игрового дня
// (например, приложение открыто с вечера, а игрок сел играть после
// 05:00) сессия сбрасывается сама: база = текущая карьера, счёт 0.
// Вызывается из getState() и в начале refreshStats().
function maybeResetSessionForGameDay() {
  if (!store.session || !store.career) return false;
  const today = gameDayStr();
  const sessDay = store.session.gameDay || (store.session.startedAt ? gameDayStr(new Date(store.session.startedAt).getTime()) : null);
  if (!store.session.gameDay) store.session.gameDay = sessDay || today;
  if (sessDay === today) return false;
  const c = store.career;
  store.session = { startedAt: new Date().toISOString(), gameDay: today, baseBattles: c.regularBattles || 0, baseDamage: (c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0)), baseWins: c.wins || 0, battles: 0, damage: 0, wins: 0 };
  store.sessionBattles = [];
  store.lastBattle = null;
  store.aiAnalysis = null; store.aiAnalysisError = null; store.aiSessionAnalysis = null; store.aiSessionError = null;
  return true;
}

const storePath = path.join(app.getPath('userData'), 'store.json');
let store = { schemaVersion: 1, settings: { apiKey: '', nickname: '', region: 'eu', aiProvider: 'pollinations', aiKey: '', geminiKey: '', ollama: false, betaChannel: false, aiEnabled: true, aiModel: '', refreshIntervalMs: 5000, theme: 'battle', accent: 'orange', uiStyle: 'classic', colorScheme: 'dark', colorblind: false, bgFxVariant: 'off', animatedBg: false, widgetSize: 'medium', widgetOpacity: 0.92, widgetStatsOpacity: 1, widgetStats: { winrate: true, damage: true, battles: true, survival: false }, widgetFontSize: 'medium', widgetAccent: '', widgetBg: 'dark', widgetShowSession: true, widgetShowTank: false, notifyAfterBattle: true, battlePopups: true, discordEnabled: false, discordClientId: '', widgetHotkey: 'CommandOrControl+Shift+B', autoDetectGame: true, autoSessionOnGameLaunch: true, speechEnabled: false, speechRate: 1, questsUnlocked: {}, confetti: true, soundTheme: 'off', errorReporting: true,
    widgetScale: 1, widgetLocked: false, widgetRows: null, widgetIcons: false, widgetTiltFree: false, widgetOnboarded: false, widgetAutoPhase: false, widgetDisplay: '', widgetContentProtection: false, widgetDocked: false, autostart: false, closeBehavior: 'tray' }, account: null, career: null, topTanks: [], achievements: null, achMeta: null, achSections: null, session: null, sessionBattles: [], goals: [], widgetView: 'main', widgetPos: null, mode: 'regular', period: 'all', muted: false, lastFetchAt: null, lastUpdateCheckAt: null, lastUpdateCheckMessage: '', updateAvailable: null, updateInstallFailed: false, taskbarIconRefreshedVersion: null, trialStartedAt: null, license: null, tracking: null, battleHistory: [], lastBattle: null, maxBattleDamage: 0, celebrated: {}, masteryByTank: {}, dailyGoals: { targetBattles: 0, targetWinrate: 0 }, dailyBase: null, updateNotifiedVersion: null, lastSeenVersion: null, previousAppVersion: null, snapshots: [], lastApiError: null, refreshRetryAt: null, refreshRetryAttempt: 0, lastBattleTime: null, lastBattleTimeCheckedAt: null, lastRefreshSkipped: false, lastGoodDataAt: null, aiAnalysis: null, aiAnalysisError: null, aiSessionAnalysis: null, aiSessionError: null, aiAccountAnalysis: null, aiAccountError: null, aiLastAt: null, recentNicks: [], serverSnapshots: null, lastServerSnapsFetchAt: null, cmpSnapshots: null, customPeriod: null, recentN: 100, encycloInfo: null, averagesCache: null, averagesMeta: null, tankSnapshots: {}, masterySnapshots: {}, watchlist: [], clanStats: null, medalsFull: null, aiCoach: null, replayFeed: [] };
let storeRestoredFromBak = false; // deep-gap §2.3.1: восстановлено из store.json.bak
try {
  const raw = fs.readFileSync(storePath, 'utf8');
  store = Object.assign(store, JSON.parse(raw));
} catch (e) {
  // Битый store.json (обрыв записи, сбой диска): пробуем store.json.bak,
  // битый файл уходит в карантин store.json.corrupt-<дата>, а не стирается.
  // Если жива и копия — первый запуск с дефолтами, приложение не падает.
  try {
    const bak = JSON.parse(fs.readFileSync(storePath + '.bak', 'utf8'));
    if (bak && typeof bak === 'object' && !Array.isArray(bak)) {
      store = Object.assign(store, bak);
      storeRestoredFromBak = true;
      try { fs.renameSync(storePath, storePath + '.corrupt-' + new Date().toISOString().replace(/[:.]/g, '-')); } catch (e2) {}
      try { fs.writeFileSync(storePath, JSON.stringify(store, null, 2)); } catch (e2) {}
    }
  } catch (e2) { /* нет живой копии */ }
}
// ---------- п.271: версионирование схемы store (schemaVersion + мигратор) ----------
// Текущая схема — 1. Старый store.json без schemaVersion считается схемой 0.
// Миграции идут строго по порядку 0 -> 1 -> ...; неизвестная будущая версия
// НЕ стирается: приложение работает с ней как есть, а мигратор только
// помечает её текущей после проверки полей (fail-open, данные важнее).
// v0 -> v1: старые галочки settings.widgetStats -> строки конструктора
// виджета settings.widgetRows (один раз; дальше строки — источник правды).
const STORE_SCHEMA_VERSION = 1;
function migrateStore(s) {
  try {
    const from = (typeof s.schemaVersion === 'number' && isFinite(s.schemaVersion)) ? Math.floor(s.schemaVersion) : 0;
    if (from < 1) {
      if (s.settings && s.settings.widgetStats && typeof s.settings.widgetStats === 'object' && !Array.isArray(s.settings.widgetRows)) {
        const st = s.settings.widgetStats;
        const def = defaultWidgetRows();
        s.settings.widgetRows = def.map((r) => ({ id: r.id, on: (typeof st[r.id] === 'boolean') ? st[r.id] : r.on, sep: false }));
      }
    }
    // 2.2.6: дефолты новых настроек (только если ключа нет — выбор пользователя не затирается).
    if (s.settings && typeof s.settings === 'object') {
      const d = { discordEnabled: false, discordClientId: '', widgetHotkey: 'CommandOrControl+Shift+B', autoDetectGame: true, autoSessionOnGameLaunch: true, speechEnabled: false, speechRate: 1, questsUnlocked: {} };
      for (const k of Object.keys(d)) if (s.settings[k] === undefined) s.settings[k] = d[k];
    }
    // Будущие миграции — сюда же, по порядку версий.
    s.schemaVersion = STORE_SCHEMA_VERSION;
  } catch (e) { try { s.schemaVersion = STORE_SCHEMA_VERSION; } catch (e2) {} }
  return s;
}
store = migrateStore(store);
// ---------- safeStorage для ключей (dev-security P0, async — Electron 45+) ----------
// Ключ WG API (settings.apiKey) и ключ ИИ (settings.aiKey) больше НЕ
// хранятся открытым текстом в store.json. Схема:
//   - в ПАМЯТИ: как раньше, открытый текст (все 50+ мест читают
//     store.settings.apiKey / aiKey — их не трогаем);
//   - на ДИСКЕ (store.json): только settings.apiKeyEnc / aiKeyEnc =
//     'enc:v1:' + base64(шифртекст) — на Windows это DPAPI, ключ привязан
//     к пользователю и машине; файл настроек, отправленный кому-то, ключ
//     не раскрывает.
//   - Шифрование ТОЛЬКО асинхронное: в Electron 45 синхронные вызовы
//     шифрования deprecated, а в 46 их уже нет — здесь нет ни одного
//     синхронного вызова safeStorage (см. check-electron45.js).
//   - saveStore() синхронен (его зовут 100+ мест), а шифрование — нет:
//     поэтому шифртекст считается ЗАРАНЕЕ и кэшируется (refreshKeyEncs):
//     при старте (миграция) и при каждой смене ключа в save-settings.
//     saveStore() пишет готовый кэш и никогда не ждёт шифрования.
// Миграция без потери: при первом запуске после обновления открытый
// текст из старого store.json остаётся в памяти и при первом же
// saveStore() уходит на диск уже зашифрованным. Если расшифровать
// сохранённое значение не удалось (другой пользователь Windows,
// сброшено хранилище ОС) — ключ НЕ стирается с диска: blob остаётся,
// ставится флаг keyDecryptFailed, а в UI показывается «введите ключ
// заново». Лицензионный ключ здесь НЕ шифруется (он проверяется
// локально по контрольной сумме, это отдельный механизм) и wgAuth
// access_token — тоже: он живёт максимум 14 дней и продлевается,
// его шифрование — следующим шагом, не в этом патче.
const KEY_ENC_PREFIX = 'enc:v1:';
let keyDecryptFailed = false;
let keyEncFailed = false; // шифрование ключа отказало при рабочем хранилище (см. saveStore)
let vaultAvailable = null; // null — проба ещё не завершена, true/false — её итог
let vaultProbePromise = null;
let cachedApiEnc = ''; // шифртекст для текущего apiKey (память, не диск)
let cachedApiEncKey = null; // открытый ключ, для которого посчитан cachedApiEnc
let cachedAiEnc = '';
let cachedAiEncKey = null;
function probeKeyVault() {
  // Доступность хранилища — одной пробной асинхронной операцией при
  // старте. Синхронная проверка доступности здесь намеренно не
  // вызывается: чекер Electron 45 считает её блокером наравне с
  // синхронным шифрованием, а проба — честный сигнал и на Windows
  // (DPAPI), и на Linux без связки ключей (там проба просто не проходит).
  if (vaultProbePromise) return vaultProbePromise;
  vaultProbePromise = (async () => {
    try {
      if (!safeStorage || typeof safeStorage.encryptStringAsync !== 'function') { vaultAvailable = false; return false; }
      await safeStorage.encryptStringAsync('__blitz-vault-probe__');
      vaultAvailable = true; return true;
    } catch (e) { vaultAvailable = false; return false; }
  })();
  return vaultProbePromise;
}
async function encryptKeyValue(plain) {
  try {
    if (!plain) return '';
    if (!(await probeKeyVault())) return null;
    const buf = await safeStorage.encryptStringAsync(String(plain));
    return KEY_ENC_PREFIX + Buffer.from(buf).toString('base64');
  } catch (e) { return null; }
}
async function decryptKeyValue(stored) {
  try {
    if (!stored || String(stored).indexOf(KEY_ENC_PREFIX) !== 0) return null;
    if (!(await probeKeyVault())) return null;
    return await safeStorage.decryptStringAsync(Buffer.from(String(stored).slice(KEY_ENC_PREFIX.length), 'base64'));
  } catch (e) { return null; }
}
async function refreshKeyEncs() {
  // Пересчитать кэш шифртекстов под текущие ключи в памяти. Зовётся
  // при старте и ДО saveStore() везде, где ключи меняются (save-settings).
  try {
    const s = store.settings || {};
    const vault = await probeKeyVault();
    if (vault) {
      if (s.apiKey) {
        const enc = await encryptKeyValue(s.apiKey);
        if (enc) { cachedApiEnc = enc; cachedApiEncKey = s.apiKey; keyEncFailed = false; }
        else { keyEncFailed = true; }
      } else if (!keyDecryptFailed) { cachedApiEnc = ''; cachedApiEncKey = ''; }
      if (s.aiKey) {
        const enc = await encryptKeyValue(s.aiKey);
        if (enc) { cachedAiEnc = enc; cachedAiEncKey = s.aiKey; keyEncFailed = false; }
        else { keyEncFailed = true; }
      } else if (!keyDecryptFailed) { cachedAiEnc = ''; cachedAiEncKey = ''; }
    }
    if (store.settings) {
      // Битый blob при keyDecryptFailed НЕ затираем: пока ключ не введён
      // заново, сохранённый шифртекст остаётся на диске (та же гарантия,
      // что была в синхронной версии, — иначе миграция молча стирала бы
      // blob ещё до первого saveStore()).
      if (!(keyDecryptFailed && !s.apiKey)) store.settings.apiKeyEnc = cachedApiEnc;
      if (!(keyDecryptFailed && !s.aiKey)) store.settings.aiKeyEnc = cachedAiEnc;
    }
  } catch (e) { /* шифрование никогда не роняет работу */ }
}
const keysReadyPromise = (async function migrateStoredKeys() {
  try {
    if (!store.settings || typeof store.settings !== 'object') store.settings = {};
    const s = store.settings;
    const vault = await probeKeyVault();
    if (typeof s.apiKeyEnc === 'string' && s.apiKeyEnc.indexOf(KEY_ENC_PREFIX) === 0) {
      const dec = vault ? await decryptKeyValue(s.apiKeyEnc) : null;
      if (dec != null && dec !== '') { s.apiKey = dec; }
      else { keyDecryptFailed = true; s.apiKey = ''; try { logAppError('ERROR', 'safeStorage: не удалось расшифровать ключ WG API (другой пользователь Windows / сброшено хранилище ОС). Ключ нужно ввести заново.'); } catch (e) {} }
    }
    if (typeof s.aiKeyEnc === 'string' && s.aiKeyEnc.indexOf(KEY_ENC_PREFIX) === 0) {
      const dec = vault ? await decryptKeyValue(s.aiKeyEnc) : null;
      if (dec != null && dec !== '') { s.aiKey = dec; }
      else { keyDecryptFailed = true; s.aiKey = ''; try { logAppError('ERROR', 'safeStorage: не удалось расшифровать ключ ИИ. Ключ нужно ввести заново.'); } catch (e) {} }
    }
    // Ключи из старого plaintext store.json уже в памяти — шифруем их
    // в кэш сейчас, чтобы первый же saveStore() записал шифртексты.
    await refreshKeyEncs();
    s.keyStorage = vault ? 'safeStorage' : 'plaintext';
  } catch (e) { /* миграция никогда не роняет запуск */ }
})();
// 2.2.4: хранилище под контролем — store.json растёт (снимки, история
// боёв, кэш метаданных танков). Лимит 8 МБ: при превышении сначала
// урезаются старые данные (снимки и история старше 90 дней), и только
// если не помогло — ошибка становится ВИДИМОЙ (storeSaveError в
// getState -> баннер в UI), а не глотается молча, как раньше.
const STORE_SIZE_LIMIT_BYTES = 8 * 1024 * 1024;
let lastSaveError = null; // {at, message} — последняя ошибка сохранения store.json
// 2.2.6 (D-M1-fix, п.280): сериализация store в JSON для диска —
// отдельно от планирования записи. Тот же код, что был в saveStore():
// ключи на диск — только зашифрованными (safeStorage, dev-security P0),
// в памяти — открытый текст; при ошибке — null + lastSaveError.
// Нужна flushSaveStoreSync(): синхронный сброс при падении обязан
// писать СВЕЖЕЕ состояние из памяти, а не только отложенный
// pendingSaveJson (которого может не быть, если saveStore() не
// вызывался после последнего изменения).
function serializeStoreForDisk() {
  // dev-security P0: на диск ключи уходят только зашифрованными (см. блок
  // safeStorage выше). В памяти — открытый текст, как раньше. Шифртексты
  // берутся из кэша (refreshKeyEncs) — сериализация синхронна и никогда
  // не ждёт асинхронного шифрования.
  const s = store.settings || {};
  const memApiKey = s.apiKey || '';
  const memAiKey = s.aiKey || '';
  let diskApiEnc = s.apiKeyEnc || '';
  let diskAiEnc = s.aiKeyEnc || '';
  let wrote = false;
  try {
    if (store.settings) {
      if (vaultAvailable === true) {
        store.settings.keyStorage = 'safeStorage';
        // Свежий кэш — только для того ключа, для которого он посчитан.
        // Ключ сменился, а refresh ещё не отработал: пишем СТАРЫЙ blob
        // (он расшифруется в старый ключ), а не открытый текст нового —
        // следующий saveStore после refresh запишет свежий шифртекст.
        // Шифрование отказало при рабочем хранилище (keyEncFailed):
        // как и раньше — лучше открытый текст на диске, чем потеря
        // ключа; режим честно фиксируется как plaintext.
        if (memApiKey && cachedApiEncKey === memApiKey && cachedApiEnc) diskApiEnc = cachedApiEnc;
        else if (memApiKey && keyEncFailed) { store.settings.keyStorage = 'plaintext'; diskApiEnc = ''; diskAiEnc = ''; }
        else if (!memApiKey) diskApiEnc = (keyDecryptFailed && diskApiEnc) ? diskApiEnc : '';
        if (memAiKey && cachedAiEncKey === memAiKey && cachedAiEnc) diskAiEnc = cachedAiEnc;
        else if (memAiKey && keyEncFailed) { store.settings.keyStorage = 'plaintext'; diskApiEnc = ''; diskAiEnc = ''; }
        else if (!memAiKey) diskAiEnc = (keyDecryptFailed && diskAiEnc) ? diskAiEnc : '';
        if (store.settings.keyStorage === 'plaintext') {
          store.settings.apiKeyEnc = '';
          store.settings.aiKeyEnc = '';
        } else {
          store.settings.apiKeyEnc = diskApiEnc;
          store.settings.aiKeyEnc = diskAiEnc;
          store.settings.apiKey = '';
          store.settings.aiKey = '';
        }
      } else if (vaultAvailable === false) {
        // safeStorage недоступен (Linux без связки ключей и т.п.):
        // честный fallback — открытый текст + флаг keyStorage=plaintext.
        store.settings.keyStorage = 'plaintext';
        store.settings.apiKeyEnc = '';
        store.settings.aiKeyEnc = '';
        diskApiEnc = '';
        diskAiEnc = '';
      } else {
        // Проба хранилища ещё не завершена (самый ранний saveStore при
        // старте): не гадаем — ключи в JSON стираются, старые blob'ы
        // сохраняются, keyStorage не трогаем. Следующий saveStore после
        // пробы запишет свежие шифртексты.
        store.settings.apiKeyEnc = diskApiEnc;
        store.settings.aiKeyEnc = diskAiEnc;
        store.settings.apiKey = '';
        store.settings.aiKey = '';
      }
    }
    let json = JSON.stringify(store, null, 2);
    if (Buffer.byteLength(json, 'utf8') > STORE_SIZE_LIMIT_BYTES) { pruneStoreForSize(); json = JSON.stringify(store, null, 2); }
    wrote = true;
    return json;
  } catch (e) { console.error('save store failed', e); lastSaveError = { at: new Date().toISOString(), message: String((e && e.message) || e) }; return null; }
  finally {
    if (store.settings) {
      store.settings.apiKey = memApiKey;
      store.settings.aiKey = memAiKey;
      if (wrote) { store.settings.apiKeyEnc = diskApiEnc; store.settings.aiKeyEnc = diskAiEnc; }
    }
  }
}
function saveStore() {
  // 2.2.6 (D-M1, п.280): JSON готовится синхронно здесь же (как
  // раньше), а на диск уходит с debounce 500 мс (trailing) и
  // АСИНХРОННО — частые saveStore() (каждый broadcast, каждый тик)
  // больше не дёргают диск синхронно и не тормозят UI. На диск
  // всегда уходит ПОСЛЕДНЯЯ версия (pendingSaveJson перезатирается).
  // Возврат true — «ЗАПЛАНИРОВАНО», а не «записано» (тест 2.2.4:
  // saveStore() === true). Честный компромисс: при падении процесса
  // или потере питания в окне до ~500 мс (+ очередь записи) последнее
  // изменение теряется; при старте битый store.json восстанавливается
  // из .bak (см. загрузку store выше). Перед выходом — синхронный
  // сброс flushSaveStoreSync() (before-quit / падение). Сохранения,
  // которые НЕЛЬЗЯ терять (активация/деактивация лицензии), делают
  // flushSaveStoreSync() сразу после saveStore().
  const json = serializeStoreForDisk();
  if (json == null) return false;
  pendingSaveJson = json;
  scheduleStoreWrite();
  return true;
}
// 2.2.6 (D-M1, п.280): отложенная запись store.json — debounce +
// async. Цепочка saveStoreChain сериализует записи, чтобы две
// асинхронные записи не пересеклись. Бэкап (.bak) — та же логика, что
// была в синхронной версии: копия ПОСЛЕДНЕГО ХОРОШЕГО состояния до
// перезаписи, битый текущий файл хорошую копию не перезатирает.
const STORE_WRITE_DEBOUNCE_MS = 500;
let saveStoreTimer = null;
let pendingSaveJson = null;
let saveStoreChain = Promise.resolve();
let saveStoreWritePending = false;
// 2.2.6 (D-M1-fix, п.280): порядковый номер записей store.json.
// Каждая запланированная запись получает свой seq; синхронный сброс
// (flushSaveStoreSync) тоже двигает счётчик. Асинхронная запись с
// устаревшим seq НЕ пишет на диск: её снимок старше, чем уже
// записанное синхронно состояние, — иначе при падении (uncaught-
// Exception → flush → process.exit(1)) in-flight запись старого
// снимка могла бы приземлиться ПОСЛЕ синхронной и откатить/обрезать
// store.json. Проверка — дважды: в начале и сразу перед финальным
// writeFile (после .bak-фазы); остаточное окно — только уже идущий
// вызов writeFile, его отменить нельзя (см. flushSaveStoreSync).
let storeWriteSeq = 0;
function writeStoreFileSync(json) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  try {
    if (fs.existsSync(storePath)) {
      const __cur = fs.readFileSync(storePath, 'utf8');
      JSON.parse(__cur);
      fs.writeFileSync(storePath + '.bak', __cur);
    }
  } catch (e) { /* бэкап никогда не роняет сохранение */ }
  fs.writeFileSync(storePath, json);
}
async function writeStoreFileAsync(json, seq) {
  if (seq != null && seq !== storeWriteSeq) return; // снимок уже superseded — не пишем
  await fs.promises.mkdir(path.dirname(storePath), { recursive: true });
  try {
    const __cur = await fs.promises.readFile(storePath, 'utf8');
    JSON.parse(__cur);
    await fs.promises.writeFile(storePath + '.bak', __cur);
  } catch (e) { /* бэкап никогда не роняет сохранение */ }
  if (seq != null && seq !== storeWriteSeq) return; // синхронный сброс успел раньше — не затираем свежее
  await fs.promises.writeFile(storePath, json);
}
function scheduleStoreWrite() {
  if (saveStoreTimer) return; // trailing debounce: таймер уже идёт, свежая версия уйдёт с ним
  saveStoreTimer = setTimeout(() => {
    saveStoreTimer = null;
    const json = pendingSaveJson; pendingSaveJson = null;
    if (json == null) return;
    const seq = ++storeWriteSeq;
    saveStoreWritePending = true;
    saveStoreChain = saveStoreChain.then(async () => {
      try { await writeStoreFileAsync(json, seq); lastSaveError = null; }
      catch (e) { console.error('save store failed', e); lastSaveError = { at: new Date().toISOString(), message: String((e && e.message) || e) }; }
    }).catch(() => {}).finally(() => { saveStoreWritePending = false; });
  }, STORE_WRITE_DEBOUNCE_MS);
}
// Синхронный сброс отложенной записи — для before-quit и падений
// (uncaughtException): процесс завершается, ждать event loop нельзя.
// 2.2.6 (D-M1-fix, п.280): сброс пишет СВЕЖЕЕ состояние из памяти
// (serializeStoreForDisk), а не только pendingSaveJson, и СНАЧАЛА
// двигает storeWriteSeq — in-flight асинхронная запись старого
// снимка, ещё не дошедшая до writeFile, пропускается и не затирает
// свежее. Остаточное окно, которое закрыть нельзя без атомарного
// rename (на Windows rename поверх открытого файла падает):
// асинхронный writeFile, УЖЕ идущий в момент падения, может
// приземлиться после синхронного. Тогда store.json — либо старый
// снимок, либо обрезанный; старт восстанавливает его из .bak
// (см. загрузку store выше) — теряются только последние изменения,
// не всё состояние.
function flushSaveStoreSync() {
  try {
    if (saveStoreTimer) { clearTimeout(saveStoreTimer); saveStoreTimer = null; }
    storeWriteSeq++; // инвалидировать in-flight асинхронную запись (см. выше)
    let json = serializeStoreForDisk(); // всегда свежее из памяти
    if (json == null) json = pendingSaveJson; // fallback: последний снимок
    pendingSaveJson = null;
    if (json == null) return;
    try { writeStoreFileSync(json); lastSaveError = null; }
    catch (e) { console.error('save store failed', e); lastSaveError = { at: new Date().toISOString(), message: String((e && e.message) || e) }; }
  } catch (e) { /* сброс не должен ронять выход */ }
}
// Асинхронный сброс — ждёт и отложенную, и уже идущую запись.
async function flushSaveStoreAsync() {
  try {
    if (saveStoreTimer) { clearTimeout(saveStoreTimer); saveStoreTimer = null; }
    if (pendingSaveJson != null) {
      const json = pendingSaveJson; pendingSaveJson = null;
      const seq = ++storeWriteSeq;
      saveStoreWritePending = true;
      saveStoreChain = saveStoreChain.then(async () => {
        try { await writeStoreFileAsync(json, seq); lastSaveError = null; }
        catch (e) { console.error('save store failed', e); lastSaveError = { at: new Date().toISOString(), message: String((e && e.message) || e) }; }
      }).catch(() => {}).finally(() => { saveStoreWritePending = false; });
    }
    await saveStoreChain;
  } catch (e) { /* сброс не должен ронять выход */ }
}
function pruneStoreForSize() {
  try {
    const cutoff400 = gameDayShift(gameDayStr(), -400);
    const cutoff90 = gameDayShift(gameDayStr(), -90);
    if (Array.isArray(store.snapshots)) store.snapshots = store.snapshots.filter((x) => x && x.date >= cutoff400).slice(-400);
    if (Array.isArray(store.battleHistory)) store.battleHistory = store.battleHistory.filter((e) => e && e.at && gameDayStr(new Date(e.at).getTime()) >= cutoff90).slice(-500);
    if (Array.isArray(store.sessionBattles)) store.sessionBattles = store.sessionBattles.slice(-100);
  } catch (e) { /* обрезка никогда не роняет сохранение */ }
}
// 2.2.5: обрезка старых данных — снимки старше 400 дней и история
// боёв старше 120 дней не хранятся (см. также recordSnapshot: не
// больше 400 снимков). Вызывается из getState() — дёшево, раз в день
// реально что-то удаляет.
// 2.2.5: снимки — 400 дней (было 120 в 2.2.4): окно «365 дней» иначе
// недостижимо. Размер всё равно мал: 400 записей ≈ 60 КБ против
// лимита store.json 8 МБ. История боёв — по-прежнему 120 дней.
const SNAPSHOT_KEEP_DAYS = 400;
const BATTLE_HISTORY_KEEP_DAYS = 120;
const BATTLE_HISTORY_MAX_ENTRIES = 2000;
function pruneOldData() {
  try {
    let changed = false;
    const cutoff = gameDayShift(gameDayStr(), -BATTLE_HISTORY_KEEP_DAYS);
    const cutoffSnaps = gameDayShift(gameDayStr(), -SNAPSHOT_KEEP_DAYS);
    if (Array.isArray(store.snapshots) && store.snapshots.length > SNAPSHOT_KEEP_DAYS) { store.snapshots = store.snapshots.slice(-SNAPSHOT_KEEP_DAYS); changed = true; }
    if (Array.isArray(store.snapshots)) { const before = store.snapshots.length; store.snapshots = store.snapshots.filter((x) => x && x.date >= cutoffSnaps); if (store.snapshots.length !== before) changed = true; }
    if (Array.isArray(store.battleHistory)) {
      const before = store.battleHistory.length;
      store.battleHistory = store.battleHistory.filter((e) => e && e.at && gameDayStr(new Date(e.at).getTime()) >= cutoff);
      if (store.battleHistory.length > BATTLE_HISTORY_MAX_ENTRIES) store.battleHistory = store.battleHistory.slice(-BATTLE_HISTORY_MAX_ENTRIES);
      if (store.battleHistory.length !== before) changed = true;
    }
    return changed;
  } catch (e) { return false; }
}

// ---------- 2.2.1: нормализация настроек виджета + миграции store ----------
// Настройки виджета 2.2.1 (см. шестерёнку виджета): недостающие ключи
// добираются значениями по умолчанию, битые — чинятся. Вызывается при
// запуске (migrateStore221), в getState и при сохранении настроек.
const WIDGET_STATS_DEFAULT = { winrate: true, damage: true, battles: true, survival: false };
function normalizeWidgetSettings() {
  if (!store.settings || typeof store.settings !== 'object') store.settings = {};
  const s = store.settings;
  const ws = (s.widgetStats && typeof s.widgetStats === 'object') ? s.widgetStats : {};
  s.widgetStats = { winrate: ws.winrate !== false, damage: ws.damage !== false, battles: ws.battles !== false, survival: ws.survival === true };
  if (!['small', 'medium', 'large'].includes(s.widgetFontSize)) s.widgetFontSize = 'medium';
  if (typeof s.widgetAccent !== 'string' || !['', 'orange', 'blue', 'green', 'purple', 'red'].includes(s.widgetAccent)) s.widgetAccent = '';
  if (!['dark', 'transparent', 'tank'].includes(s.widgetBg)) s.widgetBg = 'dark';
  if (typeof s.widgetShowSession !== 'boolean') s.widgetShowSession = true;
  if (typeof s.widgetShowTank !== 'boolean') s.widgetShowTank = false;
  // widget-v2: scale / lock / rows / icons / tilt-free / onboarding /
  // autostart / close behaviour / display / content protection / dock.
  s.widgetScale = clampWidgetScale(s.widgetScale);
  if (typeof s.widgetLocked !== 'boolean') s.widgetLocked = false;
  // Legacy widgetStats toggles (pre-v2) migrate once into widgetRows.
  if (!Array.isArray(s.widgetRows) && s.widgetStats && typeof s.widgetStats === 'object') {
    const ws = s.widgetStats;
    s.widgetRows = defaultWidgetRows().map((r) => ({ ...r, on: r.id === 'survival' ? ws.survival === true : ws[r.id] !== false }));
  }
  s.widgetRows = normalizeWidgetRows(s.widgetRows);
  if (typeof s.widgetIcons !== 'boolean') s.widgetIcons = false;
  if (typeof s.widgetTiltFree !== 'boolean') s.widgetTiltFree = false;
  if (typeof s.widgetOnboarded !== 'boolean') s.widgetOnboarded = false;
  if (typeof s.widgetAutoPhase !== 'boolean') s.widgetAutoPhase = false;
  if (typeof s.widgetDisplay !== 'string') s.widgetDisplay = '';
  if (typeof s.widgetContentProtection !== 'boolean') s.widgetContentProtection = false;
  if (typeof s.widgetDocked !== 'boolean') s.widgetDocked = false;
  if (typeof s.autostart !== 'boolean') s.autostart = false;
  if (!['tray', 'exit', 'ask'].includes(s.closeBehavior)) s.closeBehavior = 'tray';
  return s;
}
// Миграции при запуске 2.2.1 (однократно, best-effort — никогда не роняют запуск):
// 1) период по умолчанию — «Всё время»: сохранённый период прошлой сессии
//    (session/today/...) не переживает перезапуск;
// 2) застоявшаяся ошибка обновления из 2.2.0 («Please check update first»):
//    если последняя проверка сказала, что версия последняя, — стираем её;
// 3) награды из кэша 2.2.0 без fbImage — доставить запасные иконки;
// 4) настройки виджета 2.2.1 — добрать недостающие ключи.
function migrateStore221() {
  let migrated = false;
  try {
    if (store.period !== 'all') { store.period = 'all'; migrated = true; }
    if (store.lastUpdaterError && (store.lastUpdateCheckMessage || '').indexOf('У вас последняя версия') === 0) { store.lastUpdaterError = null; migrated = true; }
    if (store.achievements && Array.isArray(store.achievements.list)) {
      for (const a of store.achievements.list) { if (a && !a.fbImage && ACH_IMG_FALLBACK[a.id]) { a.fbImage = ACH_IMG_FALLBACK[a.id]; migrated = true; } }
    }
    const wsBefore = JSON.stringify(store.settings && store.settings.widgetStats);
    normalizeWidgetSettings();
    if (JSON.stringify(store.settings && store.settings.widgetStats) !== wsBefore) migrated = true;
    if (migrated) saveStore();
  } catch (e) { /* миграция никогда не роняет запуск */ }
  return migrated;
}
migrateStore221();
// ---------- 2.2.2: миграции store ----------
// 1) «Показывать текущий танк» теперь по умолчанию ВЫКЛ — и у тех, у
//    кого она была включена по умолчанию в 2.2.1: отдельного флага
//    «включено явно» в 2.2.1 не было, поэтому сбрасываем всем. Галочка
//    теперь открывает/закрывает вид «Сессия по танкам» (танк остался
//    только там), а из строки под плашкой название танка убрано совсем.
//    Кто хочет вид по танкам — включает галочку обратно в шестерёнке.
// 2) Имена медалей: энциклопедия WG отдаёт их с техническим ID в
//    скобках («Решающий вклад» (medalCrucialContribution)) — чистим
//    закэшированные имена в achMeta и в списке наград.
// 3) widgetOpacity: если в store лежит строка/мусор вместо числа —
//    чиним в 0.92, чтобы прозрачность не падала в значение по умолчанию
//    молча (см. также normalizeWidgetSettings).
function migrateStore222() {
  let migrated = false;
  try {
    if (store.settings && store.settings.widgetShowTank !== false) { store.settings.widgetShowTank = false; migrated = true; }
    if (store.achMeta && typeof store.achMeta === 'object') {
      for (const m of Object.values(store.achMeta)) {
        if (m && typeof m.name === 'string') { const cn = cleanAchName(m.name); if (cn !== m.name) { m.name = cn; migrated = true; } }
      }
    }
    if (store.achievements && Array.isArray(store.achievements.list)) {
      for (const a of store.achievements.list) {
        if (a && typeof a.name === 'string') { const cn = cleanAchName(a.name); if (cn !== a.name) { a.name = cn; migrated = true; } }
      }
    }
    if (store.settings && typeof store.settings.widgetOpacity !== 'number') { store.settings.widgetOpacity = 0.92; migrated = true; }
    if (migrated) saveStore();
  } catch (e) { /* миграция никогда не роняет запуск */ }
  return migrated;
}
migrateStore222();
// ---------- 2.2.5: миграция store ----------
// 2.2.5: снимки — 400 дней (было 120): окно «365 дней» достижимо;
// история боёв — по-прежнему 120 дней.
// 1) у сессии появляется gameDay (игровой день старта): у старых
//    сохранений вычисляется из startedAt — автосброс при смене дня
//    работает с первого запуска 2.2.4;
// 2) снимки старше 400 дней и история боёв старше 120 дней удаляются
//    один раз при запуске (дальше их режет pruneOldData в getState).
// 3) закэшированные топ-танки без метки masteryVer посчитаны версиями
//    ≤2.2.3, где баг раздувал любой знак до «Мастера» (все танки — «M»,
//    см. web 2.1.10.22/2.1.10.23). Такие строки лишаем mastery (честное
//    «—») — при рабочем ключе следующая загрузка топа пересчитает знаки
//    за секунды; без ключа неверный «M» не показывается.
function migrateStore224() {
  let migrated = false;
  try {
    if (store.session && !store.session.gameDay && store.session.startedAt) { store.session.gameDay = gameDayStr(new Date(store.session.startedAt).getTime()); migrated = true; }
    if (pruneOldData()) migrated = true;
    if (Array.isArray(store.topTanks)) { for (const r of store.topTanks) if (r && typeof r === 'object' && r.mastery != null && !r.masteryVer) { r.mastery = null; migrated = true; } }
    if (migrated) saveStore();
  } catch (e) { /* миграция никогда не роняет запуск */ }
  return migrated;
}
migrateStore224();
// No built-in account: a fresh install starts empty. Upgrades from 2.0.0
// drop the old built-in baseline too — the user picks an account by search.
if (!store.account) { store.career = null; store.topTanks = []; }
if (!store.trialStartedAt) { store.trialStartedAt = new Date().toISOString(); saveStore(); }
// 2.2.5: триал привязывается к HWID при запуске (startup-блок ниже:
// refreshHwidFingerprint → bindTrialToHwid); повторный триал с того же
// железа сервер отклонит 409 (см. hwid-WIRING.md).

// ---------- Updater log (2.1.11) ----------
// 2.1.9 -> 2.1.10 OTA failed on real Windows with NO visible error: the
// app showed the download, closed, and nothing happened — no installer
// window, no error, and on relaunch it was still 2.1.9. electron-updater
// only logs to the console, which the user never sees, so the failure left
// no trace at all. Every updater step now goes to updater.log in the app
// data folder (%APPDATA%/Blitz Stats/updater.log) so the user can send it
// to the seller. The log is also the logger electron-updater itself uses.
const updaterLogPath = path.join(app.getPath('userData'), 'updater.log');
function updaterLogLine(level, msg) {
  // updater.log игрок шлёт продавцу — секреты вычищаются ДО записи (и из console тоже).
  const clean = redactSecrets(msg);
  const line = new Date().toISOString() + ' [' + level + '] ' + clean;
  try { fs.mkdirSync(path.dirname(updaterLogPath), { recursive: true }); fs.appendFileSync(updaterLogPath, line + '\n'); } catch (e) { /* log must never crash the app */ }
  try { console.log('[updater] ' + clean); } catch (e) { /* ignore */ }
}
function logUpdater(msg) { updaterLogLine('INFO', String(msg)); }
function fmtLogArg(a) { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { return String(a); } }
const updaterLogger = {
  info: (...a) => updaterLogLine('INFO', a.map(fmtLogArg).join(' ')),
  warn: (...a) => updaterLogLine('WARN', a.map(fmtLogArg).join(' ')),
  error: (...a) => updaterLogLine('ERROR', a.map(fmtLogArg).join(' ')),
  debug: (...a) => updaterLogLine('DEBUG', a.map(fmtLogArg).join(' '))
};
// ---------- redactSecrets (dev-security P0) ----------
// Единая чистка секретов для ВСЕХ логов: updater.log (его игрок шлёт
// продавцу), error.log, console. Правила:
//   - буквальные значения живых ключей (WG apiKey, aiKey, лицензионный
//     ключ, wgAuth access_token) — если они вдруг попали в текст;
//   - application_id=/apiKey:/access_token=... — значение скрыто;
//   - Authorization: Bearer ... — скрыто;
//   - 32 hex подряд (application_id и похожие) — скрыто.
//   - email и имя пользователя ОС в путях (C:\Users\<имя>, /home/<имя>)
//     — скрыто (поток 3, п.292). Никнейм и account_id НЕ маскируются —
//     они нужны для отладки по скриншотам игрока.
// Чистка никогда не роняет запись: всё внутри try/catch, а вызовы идут
// только в местах записи в лог, а не в горячих путях. Ключ в URL query
// (application_id=... в каждом запросе к WG) убрать нельзя — так требует
// сам API Wargaming; зато URL с ключом никогда не пишется в лог
// (fetchJson/postForm не логируют URL, см. проверку в тестах).
const SECRET_VALUE_RE = /(application_id|apiKey|api_key|access_token|aiKey|licenseKey)\s*[:=]\s*['"]?[^\s'"&,;]+/gi;
const HEX32_RE2 = /[0-9a-f]{32}/gi;
const BEARER_RE = /(Bearer\s+)[^\s]+/gi;
function redactSecrets(text) {
  let out = String(text == null ? '' : text);
  try {
    const live = [];
    if (store && store.settings) {
      if (store.settings.apiKey) live.push(String(store.settings.apiKey));
      if (store.settings.aiKey) live.push(String(store.settings.aiKey));
    }
    if (store && store.license && store.license.key) live.push(String(store.license.key));
    if (store && store.wgAuth && store.wgAuth.access_token) live.push(String(store.wgAuth.access_token));
    for (const v of live) { if (v && v.length >= 8) out = out.split(v).join('[скрыто: ключ]'); }
  } catch (e) { /* чистка не должна ронять запись (store ещё в TDZ и т.п.) */ }
  out = out.replace(SECRET_VALUE_RE, '$1=[скрыто]');
  out = out.replace(BEARER_RE, '$1[скрыто]');
  out = out.replace(HEX32_RE2, '[скрыто: похож на ключ]');
  // Поток 3, п.292: PII в диагностике.
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[скрыто: email]');
  out = out.replace(/([\\/]Users[\\/])[^\\/:\s"']+/g, '$1[пользователь]');
  out = out.replace(/(\/home\/)[^/\s"':]+/g, '$1[пользователь]');
  return out;
}
// licenseState() отдаёт полный ключ (он нужен рендереру для маскированного
// показа maskKey(lic.key)) — в логи он попадать не должен никогда.
function licenseStateForLog() {
  try { const s = licenseState(); return Object.assign({}, s, { key: s.key ? '[скрыто: ключ]' : '' }); }
  catch (e) { return { activated: false, key: '' }; }
}

// ---------- Постоянная самодиагностика + автоотчёты (2.2.6) ----------
// Адрес приёмника отчётов — ЖИВОЙ (развёрнут 11 Dec 2026 ~11:40 CET):
// https://blitz-stats-error-reports.atomscar1.workers.dev/report
// (см. patch/live-values.md в пакете blitz-stats-error-reports).
// Если приёмник недоступен — отчёты копятся локально (максимум 20)
// и уходят при следующем прогоне диагностики.
// Галочка «Отправлять отчёты об ошибках разработчику»
// (store.settings.errorReporting, по умолчанию вкл): когда ВЫКЛ —
// не отправляется и не копится вообще ничего, очередь очищается.
const ERROR_REPORT_URL = 'https://blitz-stats-error-reports.atomscar1.workers.dev/report';
const DIAG_INTERVAL_MS = 5 * 60 * 1000; // самодиагностика каждые 5 минут
const diagRuntime = {
  startedAt: Date.now(),
  installId: null,
  lastRun: null,
  history: [],
  counters: { battlesSeen: 0, refreshes: 0, errors: 0 },
  queue: null,
  timer: null,
  runInFlight: false,
  flushInFlight: false,
  rerunTimer: null,
};
function diagEndpointSet() { return typeof ERROR_REPORT_URL === 'string' && !!ERROR_REPORT_URL && ERROR_REPORT_URL !== Diagnostics.ERROR_REPORT_URL_PLACEHOLDER && ERROR_REPORT_URL.indexOf('http') === 0; }
function diagReportingEnabled() { return !!(store && store.settings && store.settings.errorReporting !== false); }
function diagQueue() {
  if (!diagRuntime.queue) {
    diagRuntime.queue = new Diagnostics.ReportQueue({ filePath: path.join(app.getPath('userData'), 'reports-queue.json') });
  }
  return diagRuntime.queue;
}
function diagLiveSecrets() {
  const out = [];
  try {
    if (store.settings.apiKey) out.push(store.settings.apiKey);
    if (store.settings.aiKey) out.push(store.settings.aiKey);
    if (store.settings.geminiKey) out.push(store.settings.geminiKey);
    if (store.license && store.license.key) out.push(store.license.key);
    if (store.wgAuth && store.wgAuth.access_token) out.push(store.wgAuth.access_token);
  } catch (e) { /* ignore */ }
  return out;
}
async function diagInstallId() {
  // Только SHA-256-хэш отпечатка — сырые серийники/HWID никогда не покидают ПК.
  if (diagRuntime.installId) return diagRuntime.installId;
  try {
    const fp = require('./fingerprint.js');
    const r = await fp.getFingerprint();
    if (r && typeof r.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(r.fingerprint)) { diagRuntime.installId = r.fingerprint; return r.fingerprint; }
  } catch (e) { /* отпечаток недоступен — fallback ниже */ }
  try { diagRuntime.installId = Diagnostics.sha256Hex(app.getPath('userData')); } catch (e) { diagRuntime.installId = Diagnostics.sha256Hex('blitz-stats-install'); }
  return diagRuntime.installId;
}
async function diagFetchText(url, timeoutMs) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'BlitzStats/' + APP_VERSION } });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text: text || '' };
  } catch (e) { return { ok: false, status: 0, text: '' }; }
  finally { clearTimeout(to); }
}
function diagErrorLogTail() {
  try {
    if (!fs.existsSync(errorLogPath)) return [];
    const raw = fs.readFileSync(errorLogPath, 'utf8');
    return raw.split('\n').filter(Boolean).slice(-50);
  } catch (e) { return []; }
}
function diagOfflineBase() {
  try {
    const a = path.join(__dirname, 'assets', 'offline');
    if (fs.existsSync(a)) return a;
    return path.join(app.getAppPath(), 'assets', 'offline');
  } catch (e) { return path.join(__dirname, 'assets', 'offline'); }
}
function diagDeps() {
  const off = diagOfflineBase();
  return {
    now: () => new Date(),
    fetchText: diagFetchText,
    hasApiKey: !!(store.settings && store.settings.apiKey),
    checkApiKey: () => checkApiKey(store.settings.apiKey),
    lastRefresh: (store.lastFetchAt && !store.lastApiError) ? { ok: true, at: store.lastFetchAt } : null,
    accountId: store.account ? store.account.account_id : null,
    snapshotBaseUrl: 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots',
    cacheStat: () => {
      try {
        const p = path.join(app.getPath('userData'), 'store.json');
        if (!fs.existsSync(p)) return { exists: false, mtimeMs: null };
        return { exists: true, mtimeMs: fs.statSync(p).mtimeMs };
      } catch (e) { return { exists: false, mtimeMs: null }; }
    },
    updateBaseUrl: DIRECT_UPDATE_BASE,
    licenseState: () => { try { return licenseState(); } catch (e) { return null; } },
    offlineFiles: [
      { path: path.join(off, 'data', 'averages.pb'), label: 'averages.pb' },
      { path: path.join(off, 'tanks', 'big', '609.webp'), label: 'иконка танка' },
      { path: path.join(off, 'backgrounds'), label: 'фоны' },
    ],
    existsSync: (p) => { try { return fs.existsSync(p); } catch (e) { return false; } },
    widgetState: () => {
      if (!widgetMode) return { enabled: false, alive: false };
      try { return { enabled: true, alive: !!(widgetWin && !widgetWin.isDestroyed() && !widgetWin.webContents.isDestroyed()) }; } catch (e) { return { enabled: true, alive: false }; }
    },
  };
}
async function runDiagnosticsNow(reason) {
  if (diagRuntime.runInFlight) return diagRuntime.lastRun;
  diagRuntime.runInFlight = true;
  try {
    const result = await Diagnostics.runDiagnostics(diagDeps());
    diagRuntime.lastRun = result;
    try { console.log('[diagnostics] run reason=' + (reason || '') + ' worst=' + result.worst + ' checks=' + result.checks.map((c) => c.id + ':' + c.status).join(',')); } catch (e) { /* ignore */ }
    diagRuntime.history.unshift({ ranAt: result.ranAt, worst: result.worst, failed: result.checks.filter((c) => c.status === 'fail').map((c) => c.id) });
    if (diagRuntime.history.length > 10) diagRuntime.history = diagRuntime.history.slice(0, 10);
    try { store.diagHistory = diagRuntime.history; } catch (e) { /* ignore */ }
    broadcast();
    // Рабочий отчёт — на каждом прогоне диагностики (раз в 5 мин + запуск),
    // чтобы ассистент видел и здоровые приложения, а не только падения.
    await sendWorkReport();
    await flushDiagQueue();
    return result;
  } catch (e) { try { logAppError('ERROR', 'diagnostics failed: ' + (e && e.message ? e.message : e)); } catch (e2) { /* ignore */ } return diagRuntime.lastRun; }
  finally { diagRuntime.runInFlight = false; }
}
function scheduleDiagRerun() {
  // После refresh/battle — лёгкий перезапуск, не чаще раза в 5 секунд
  // (таймер один; WG-проверка внутри переиспользует свежий refresh).
  try {
    if (diagRuntime.rerunTimer) return;
    diagRuntime.rerunTimer = setTimeout(() => {
      diagRuntime.rerunTimer = null;
      runDiagnosticsNow('after-refresh').catch(() => {});
    }, 5000);
  } catch (e) { /* ignore */ }
}
function diagNoteRefresh(ok) { try { if (ok) diagRuntime.counters.refreshes += 1; } catch (e) {} scheduleDiagRerun(); }
function diagNoteBattle() { try { diagRuntime.counters.battlesSeen += 1; } catch (e) {} scheduleDiagRerun(); }
function diagCounters() {
  return { battlesSeen: diagRuntime.counters.battlesSeen, refreshes: diagRuntime.counters.refreshes, errors: diagRuntime.counters.errors, uptimeSec: Math.floor((Date.now() - diagRuntime.startedAt) / 1000) };
}
async function diagSendReport(report) {
  if (!diagReportingEnabled() || !diagEndpointSet()) return false;
  try {
    const res = await fetch(ERROR_REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report), signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch (e) { return false; }
}
async function flushDiagQueue() {
  if (!diagReportingEnabled() || !diagEndpointSet() || diagRuntime.flushInFlight) return { sent: 0, kept: diagQueue().size() };
  diagRuntime.flushInFlight = true;
  try { return await diagQueue().flush(diagSendReport); }
  catch (e) { return { sent: 0, kept: diagQueue().size() }; }
  finally { diagRuntime.flushInFlight = false; }
}
async function sendWorkReport() {
  if (!diagReportingEnabled() || !diagRuntime.lastRun) return false;
  const built = Diagnostics.buildReport({
    kind: 'work', version: APP_VERSION, platform: process.platform, arch: process.arch,
    installId: await diagInstallId(), diagnostics: diagRuntime.lastRun.checks, counters: diagCounters(),
    masteryDiag: store.lastMasteryDiag || null,
    liveSecrets: diagLiveSecrets(),
  });
  if (!built.ok) return false;
  const sent = await diagSendReport(built.report);
  // Не ушёл (нет приёмника или нет сети) — в очередь, уйдёт позже.
  if (!sent) diagQueue().enqueue(built.report);
  return sent;
}
async function enqueueErrorReport(err) {
  // Выключено галочкой — не копим и не отправляем вообще ничего.
  if (!diagReportingEnabled()) return false;
  try { diagRuntime.counters.errors += 1; } catch (e) {}
  try {
    const e = err || {};
    const built = Diagnostics.buildReport({
      kind: 'error', version: APP_VERSION, platform: process.platform, arch: process.arch,
      installId: await diagInstallId(),
      error: { name: e.name || 'Error', message: e.message || String(err || 'неизвестная ошибка'), stack: e.stack || '' },
      diagnostics: diagRuntime.lastRun ? diagRuntime.lastRun.checks : [],
      counters: diagCounters(), logTail: diagErrorLogTail(), masteryDiag: store.lastMasteryDiag || null, liveSecrets: diagLiveSecrets(),
    });
    if (!built.ok) { try { logAppError('ERROR', 'error report invalid: ' + (built.problems || []).join(',')); } catch (e2) {} return false; }
    diagQueue().enqueue(built.report);
    flushDiagQueue().catch(() => {});
    return true;
  } catch (e) { return false; }
}
function enqueueErrorReportSync(err) {
  // Синхронный путь для uncaughtException: процесс сейчас завершится,
  // ждать event loop нельзя — только запись очереди на диск.
  if (!diagReportingEnabled()) return false;
  try { diagRuntime.counters.errors += 1; } catch (e) {}
  try {
    const e = err || {};
    const installId = diagRuntime.installId || Diagnostics.sha256Hex(app.getPath('userData'));
    const built = Diagnostics.buildReport({
      kind: 'error', version: APP_VERSION, platform: process.platform, arch: process.arch,
      installId,
      error: { name: e.name || 'Error', message: e.message || String(err || 'неизвестная ошибка'), stack: e.stack || '' },
      diagnostics: diagRuntime.lastRun ? diagRuntime.lastRun.checks : [],
      counters: diagCounters(), logTail: diagErrorLogTail(), masteryDiag: store.lastMasteryDiag || null, liveSecrets: diagLiveSecrets(),
    });
    if (!built.ok) return false;
    return diagQueue().enqueue(built.report);
  } catch (e) { return false; }
}
function diagStateForUi() {
  const last = diagRuntime.lastRun;
  return {
    worst: last ? last.worst : 'unknown',
    lastRunAt: last ? last.ranAt : null,
    checks: last ? last.checks : [],
    history: diagRuntime.history || [],
    enabled: diagReportingEnabled(),
    endpointSet: diagEndpointSet(),
    queued: diagQueue().size(),
  };
}
function startDiagnostics() {
  try {
    if (diagRuntime.timer) return;
    // Первый прогон — через 15 с после запуска, чтобы не тормозить старт.
    setTimeout(() => { runDiagnosticsNow('launch').catch(() => {}); }, 15000);
    diagRuntime.timer = setInterval(() => { runDiagnosticsNow('interval').catch(() => {}); }, DIAG_INTERVAL_MS);
  } catch (e) { /* ignore */ }
}

// ---------- Taskbar icon cache refresh (2.1.15) ----------
// The icon file itself has been the new logo-4 (orange 3D tank + BLITZ)
// since 2.1.8 — verified byte-for-byte inside the app exe, the Setup and
// the shortcuts. The OLD icon users still see on the taskbar is NOT in
// the build: a pinned taskbar shortcut is stored separately
// (%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar)
// and Windows caches its icon at pin time; reinstalling never refreshes
// it, and the taskbar shows the shortcut's icon, not the window's. So the
// app now refreshes the Windows icon cache itself: once on the first
// launch after a version change, and on demand from a Settings button.
// ie4uinit.exe -show (Windows 10/11) asks Explorer to rebuild the icon
// cache. Best-effort: any failure is only logged to updater.log, the app
// never crashes over it. If the old icon survives, the user must unpin
// the app from the taskbar and pin it again — the button says so.
const TASKBAR_ICON_HINT = 'Если значок на панели задач всё ещё старый — открепите приложение от панели задач и закрепите его заново: Windows запоминает значок закреплённого ярлыка при закреплении и не обновляет его сама.';
function runCmdLogged(cmd, args, timeoutMs) {
  // Best-effort spawn with a timeout: resolves {ok, code} and never hangs
  // the caller (a detached child whose 'exit' never fires must not block).
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok, code) => { if (settled) return; settled = true; resolve({ ok, code }); };
    try {
      // nosemgrep justification (detect-child-process): cmd is only 'ie4uinit.exe' from fixed production callers, or BLITZ_TEST_ICON_CMD — a local self-test env var set by the operator running the app. No user/remote input reaches the command; args are fixed literals.
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }); // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
      const to = setTimeout(() => finish(false, 'timeout'), timeoutMs || 20000);
      child.on('error', (e) => { clearTimeout(to); finish(false, 'spawn-error: ' + (e.message || e)); });
      child.on('exit', (code) => { clearTimeout(to); finish(code === 0, code); });
      try { child.unref(); } catch (e) { /* ignore */ }
    } catch (e) { finish(false, 'throw: ' + (e.message || e)); }
  });
}
function refreshTaskbarIcon(reason) {
  // 2.2.1: ie4uinit -show из 2.1.15 не сработал — Windows запоминает значок
  // закреплённого ярлыка панели задач ОТДЕЛЬНО (файл .lnk в
  // %APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar),
  // и перестройка кэша его не трогает. Поэтому теперь три шага:
  // 1) ie4uinit -ClearIconCache (сброс кэша, Win10 1903+/11),
  // 2) ie4uinit -show (перестройка кэша),
  // 3) пересоздание закреплённого ярлыка: новый файл .lnk с тем же именем
  // и явным IconLocation=<exe>,0 — проводник берёт новый значок.
  // Ярлык пересоздаётся, только если он уже есть и ведёт на наш exe;
  // откреплять приложение мы не вправе — если ярлыка нет, ничего не делаем.
  // Сам значок в сборке — новый (оранжевый 3D-танк с BLITZ, лого-4) с 2.1.8.
  return (async () => {
    const done = (result) => {
      try { logUpdater('taskbar icon refresh' + (reason ? ' (' + reason + ')' : '') + ': ' + result.message); } catch (e) { /* ignore */ }
      return result;
    };
    try {
      const testCmd = process.env.BLITZ_TEST_ICON_CMD;
      if (!testCmd && process.platform !== 'win32') { return done({ ok: false, reason: 'not-windows', shortcut: 'skipped', message: 'Пропущено: обновление кэша значков работает только на Windows (эта система: ' + process.platform + ').' }); }
      if (testCmd) {
        const r = await runCmdLogged(testCmd, []);
        return done({ ok: r.ok, reason: r.ok ? 'test-cmd-ok' : 'test-cmd-failed', shortcut: 'skipped-test', message: r.ok ? 'Кэш значков Windows обновлён (тестовый вызов). ' + TASKBAR_ICON_HINT : 'Не удалось обновить кэш значков Windows (тестовый вызов, код ' + r.code + '). ' + TASKBAR_ICON_HINT });
      }
      const clear = await runCmdLogged('ie4uinit.exe', ['-ClearIconCache']);
      const show = await runCmdLogged('ie4uinit.exe', ['-show']);
      let shortcut = 'not-found';
      try {
        const exe = app.getPath('exe').replace(/'/g, "''");
        const ps = [
          "$ErrorActionPreference='SilentlyContinue';",
          "$sh=New-Object -ComObject WScript.Shell;",
          "$dir=Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar';",
          "$exe='" + exe + "';",
          "Get-ChildItem $dir -Filter *.lnk | ForEach-Object {",
          "  $sc=$sh.CreateShortcut($_.FullName);",
          "  if ($sc.TargetPath -eq $exe) {",
          "    $t=$sc.TargetPath; $a=$sc.Arguments; $w=$sc.WorkingDirectory;",
          "    Remove-Item $_.FullName -Force;",
          "    $n=$sh.CreateShortcut($_.FullName); $n.TargetPath=$t; $n.Arguments=$a; $n.WorkingDirectory=$w; $n.IconLocation=$exe+',0'; $n.Save();",
          "    Write-Output 'RECREATED';",
          "  }",
          "}"
        ].join(' ');
        const out = await new Promise((resolve) => {
          try {
            const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true });
            let buf = '';
            if (child.stdout) child.stdout.on('data', (d) => { buf += String(d); });
            let settled = false;
            const fin = (v) => { if (settled) return; settled = true; resolve(v); };
            const to = setTimeout(() => fin(buf), 15000);
            child.on('error', () => { clearTimeout(to); fin(''); });
            child.on('close', () => { clearTimeout(to); fin(buf); });
          } catch (e) { resolve(''); }
        });
        if (String(out).includes('RECREATED')) shortcut = 'recreated';
      } catch (e) { shortcut = 'failed'; }
      const cacheOk = clear.ok || show.ok;
      const msg = (cacheOk ? 'Кэш значков Windows обновлён' : 'Не удалось обновить кэш значков Windows') +
        (shortcut === 'recreated' ? ' · закреплённый ярлык панели задач пересоздан с новым значком.' : shortcut === 'not-found' ? ' · закреплённого ярлыка на панели задач нет — закрепите приложение, чтобы значок обновился.' : shortcut === 'failed' ? ' · не удалось пересоздать закреплённый ярлык.' : '') +
        ' ' + TASKBAR_ICON_HINT;
      return done({ ok: cacheOk, reason: cacheOk ? 'ok' : 'ie4uinit-failed', shortcut, message: msg });
    } catch (e) { return done({ ok: false, reason: 'throw', shortcut: 'failed', message: 'Не удалось обновить кэш значков Windows: ' + (e.message || e) + '. ' + TASKBAR_ICON_HINT }); }
  })();
}
function maybeRefreshTaskbarIconOnVersionChange() {
  try {
    if (store.taskbarIconRefreshedVersion === APP_VERSION) return;
    // First launch of a new version: the saved lastVersion differs (or
    // this is a first run, lastSeenVersion === null). Same version again
    // (lastSeenVersion already APP_VERSION) means nothing changed — skip.
    if (store.lastSeenVersion === APP_VERSION) { store.taskbarIconRefreshedVersion = APP_VERSION; saveStore(); return; }
    const from = store.lastSeenVersion || 'first-run';
    // 2.2.6 (13c, rollback): фиксируем версию, с которой обновились, —
    // это единственное место, где «старая версия» известна достоверно
    // на старте (lastSeenVersion — последняя подтверждённая версия).
    // Сам откат (запуск старого установщика / возврат канала) в
    // приложении НЕ реализован — см. отчёт потока B: нужен сохранённый
    // старый установщик (installer.nsi его не сохраняет) и возврат
    // latest.yml в CI. Запись previousAppVersion — задел для этого
    // и честная диагностика («обновился с X на Y»).
    if (from !== 'first-run' && from !== APP_VERSION) store.previousAppVersion = from;
    refreshTaskbarIcon('version-change ' + from + ' -> ' + APP_VERSION).then(() => { store.taskbarIconRefreshedVersion = APP_VERSION; saveStore(); }).catch(() => { try { store.taskbarIconRefreshedVersion = APP_VERSION; saveStore(); } catch (e) { /* ignore */ } });
  } catch (e) { try { logUpdater('taskbar icon refresh on version change failed: ' + (e.message || e)); } catch (e2) { /* ignore */ } }
}

// ---------- Changelog (2.1.7; с 2.2.6 — отдельный changelog.json, п.99) ----------
// CHANGELOG больше не встроен в main.js: 82+ КБ текста не тащатся в
// память при каждом запуске, а грузятся лениво — только когда открывается
// «Что нового» (тот же приём, что changelog.json на сайте, п.99).
// Источник правды — changelog.json рядом с main.js; правится через
// tools/sync-changelog-json.js (проверка + нормализация) или
// tools/bump-version.sh (новая запись при подъёме версии).
// В сборке changelog.json попадает в asar через build.files в package.json.
// Если файл не читается (повреждён/нет в сборке) — честная короткая
// встроенная запись, а не падение приложения и не пустота.
let CHANGELOG_CACHE = null;
function loadChangelog() {
  if (CHANGELOG_CACHE) return CHANGELOG_CACHE;
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'changelog.json'), 'utf8');
    const data = JSON.parse(raw);
    // 2.2.6 (D-M1-fix, п.99/#294): валидный JSON, но НЕ массив ({}),
    // — та же честная запись-заглушка, что при битом файле, а не
    // пустое «Что нового».
    if (!Array.isArray(data)) throw new Error('changelog.json: expected array');
    CHANGELOG_CACHE = data;
  } catch (e) { CHANGELOG_CACHE = [{ version: APP_VERSION, date: '', items: ['История изменений недоступна — файл changelog.json не найден или повреждён.'] }]; }
  return CHANGELOG_CACHE;
}
// "Что нового" показывается один раз после обновления на новую версию.
function whatsNewState() {
  const changelog = loadChangelog();
  const current = changelog.find((c) => c.version === APP_VERSION) || null;
  return {
    show: store.lastSeenVersion !== APP_VERSION && !!current,
    current,
    history: changelog
  };
}

// ---------- Licensing ----------
// Key format XXXX-XXXX-XXXX-XXXX, alphabet without ambiguous chars.
// Last group is a checksum of the first 12 chars (SHA-256, mapped to the alphabet).
// No ready-made keys are stored in this code; keys are issued by Muse with tools/generate-key.js.
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TRIAL_DAYS = 3;
function keyChecksum(first12) {
  const h = crypto.createHash('sha256').update(first12 + '|BLITZ-STATS-KEY-V1').digest();
  let out = '';
  for (let i = 0; i < 4; i++) out += KEY_ALPHABET[h[i] % KEY_ALPHABET.length];
  return out;
}
function normalizeKey(k) { return String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function validateKeyFormat(k) {
  const n = normalizeKey(k);
  // Any wrong key gets the same clear message (shown in red by the UI).
  if (n.length !== 16) return { ok: false, message: 'Ключ неверный, проверьте и попробуйте ещё раз' };
  if (n.slice(12) !== keyChecksum(n.slice(0, 12))) return { ok: false, message: 'Ключ неверный, проверьте и попробуйте ещё раз' };
  return { ok: true, key: n.slice(0, 4) + '-' + n.slice(4, 8) + '-' + n.slice(8, 12) + '-' + n.slice(12, 16) };
}
function machineId() {
  const ifaces = os.networkInterfaces();
  let mac = '';
  for (const list of Object.values(ifaces)) for (const i of (list || [])) { if (i && i.mac && i.mac !== '00:00:00:00:00:00') { mac = i.mac; break; } if (mac) break; }
  return crypto.createHash('sha256').update(os.hostname() + '|' + os.userInfo().username + '|' + mac + '|blitz-stats-pc').digest('hex').slice(0, 16);
}
// 2.2.3: СТАБИЛЬНЫЙ отпечаток машины — без MAC: MAC меняется при
// смене сетевого адаптера/VPN, и старый machineId тогда «терял» ПК —
// лицензия вдруг считалась чужой, а пробный период давно истёк.
// Стабильные компоненты: hostname + пользователь + модель CPU +
// объём памяти. Привязка ключа — к стабильному отпечатку; MAC
// остаётся записанным как второй сигнал, но сам по себе не решает.
function machineIdStable() {
  let cpu = '';
  try { cpu = (os.cpus()[0] && os.cpus()[0].model) || ''; } catch (e) { /* ignore */ }
  return crypto.createHash('sha256').update(os.hostname() + '|' + os.userInfo().username + '|' + cpu + '|' + os.totalmem() + '|blitz-stats-pc').digest('hex').slice(0, 16);
}
// ---- Серверные лицензии v2 (поток 7, 10.12.2026) + HWID 2.2.5 ----
// Флаг USE_SERVER_LICENSE=true с 2.2.5, но сервер пока НЕ настроен
// (плейсхолдеры в server-license-v2.js): отказ сервера ведёт в fallback —
// локальную привязку к HWID (hwid-license.js, fingerprint.js hwid-v1,
// 2 из 3, только SHA-256). После деплоя Worker сервер — источник истины:
// PRO — только после успешной проверки на сервере (п.24).
// machineId()/machineIdStable() (MAC/hostname/username — запрет п.585)
// больше НЕ пишутся в новые записи; старые мигрируются на HWID при
// запуске (migrateLegacyHwidBinding) и только потом удаляются.
const serverLicense = require('./server-license-v2.js');
const hwidLicense = require('./hwid-license.js'); // 2.2.5: привязка к железу (см. hwid-WIRING.md)
// 2.2.5: кэш отпечатка HWID — licenseState() синхронный, а getFingerprint()
// асинхронный; отпечаток считается один раз фоном при запуске (refreshHwidFingerprint)
// и переиспользуется. Пока кэш пуст, licenseState() НЕ отключает лицензию
// (verdict 'pending'), а broadcast() после готовности кэша пересчитывает UI.
let cachedHwidFingerprint = null;
async function refreshHwidFingerprint() {
  cachedHwidFingerprint = await hwidLicense.refreshFingerprint();
  return cachedHwidFingerprint;
}
function getCachedHwidFingerprint() {
  return cachedHwidFingerprint || hwidLicense.getCachedFingerprint();
}
// 2.2.5: миграция старой привязки machineId → HWID. Только если старый
// отпечаток совпал с текущим ПК; поля machineId/machineIdStable удаляются.
function migrateLegacyHwidBinding() {
  try {
    const lic = store.license;
    if (!lic || !lic.key || lic.status !== 'active' || lic.hwidComponents) return false;
    const fp = getCachedHwidFingerprint();
    if (!fp || fp.available === 0) return false;
    const legacyMatch = (lic.machineId === machineId()) ||
      (lic.machineIdStable && lic.machineIdStable === machineIdStable());
    const migrated = hwidLicense.migrateLegacyLicense(lic, fp, legacyMatch);
    if (!migrated) return false;
    store.license = migrated;
    saveStore();
    return true;
  } catch (e) { return false; }
}
// 2.2.5: триал привязывается к HWID: при первом запуске запоминаем
// отпечаток; при смене железа триал НЕ перезапускается (исходный endsAt).
function bindTrialToHwid(fp) {
  try {
    const cur = fp || getCachedHwidFingerprint();
    if (!cur || cur.available === 0) return;
    if (!store.trialHwid) {
      store.trialHwid = { hash: cur.fingerprint, components: cur.components, boundAt: new Date().toISOString() };
      saveStore();
      return;
    }
    // Повторная привязка не нужна: решение trialReuseDecision — всегда
    // «действует исходный триал», новый не начинается (см. hwid-license.js).
  } catch (e) { /* never block startup */ }
}
let serverLicenseToken = null; // офлайн-токен Ed25519 (только память)
async function persistServerLicenseToken(token) {
  try {
    serverLicenseToken = token || null;
    store.serverLicenseTokenEnc = token ? (await encryptKeyValue(token)) || '' : '';
    saveStore();
  } catch (e) { /* токен в памяти остаётся, диск — best-effort */ }
}
function serverLicenseDeps() {
  return {
    fetch: globalThis.fetch,
    publicKeyJwk: serverLicense.PUBLIC_KEY_JWK,
    safeStorage: {
      get: () => serverLicenseToken,
      set: (k, v) => { persistServerLicenseToken(v); },
      remove: () => { persistServerLicenseToken(null); },
    },
    fs: require('node:fs'),
  };
}
async function getServerFingerprint() {
  // 2.2.5: единый кэш отпечатка (hwid-license.js) вместо свежего чтения
  // железа при каждом вызове.
  return refreshHwidFingerprint();
}
// 2.2.5: локальная активация с привязкой к железу (fallback, пока сервер
// лицензий не настроен, или когда он недоступен). Формат ключа проверяется
// локальной контрольной суммой; привязка — hwid-v1 (2 из 3 компонента,
// только SHA-256). Тот же ключ на другом ПК — отказ, как раньше.
async function activateLicenseLocalHwid(keyInput, fp) {
  const v = validateKeyFormat(keyInput);
  if (!v.ok) {
    store.activationMsg = { text: v.message, kind: 'error', at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, message: v.message };
  }
  const cur = fp || await getServerFingerprint();
  if (!cur || cur.available === 0) {
    store.activationMsg = { text: 'Не удалось определить отпечаток этого ПК — активация невозможна. Перезапустите приложение и попробуйте ещё раз.', kind: 'error', at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, message: 'Не удалось определить отпечаток этого ПК.' };
  }
  // Тот же ключ уже активен, но на другом ПК — отказ. Legacy-записи
  // (machineId) проверяются старым способом — до их миграции на HWID.
  const lic = store.license;
  if (lic && lic.key === v.key && lic.status === 'active') {
    let samePc;
    if (lic.hwidComponents) {
      const st = hwidLicense.checkLocalBinding(lic, cur).state;
      samePc = st === 'match' || st === 'pending';
    } else {
      samePc = (lic.machineId === machineId()) ||
        (lic.machineIdStable && lic.machineIdStable === machineIdStable());
    }
    if (!samePc) {
      store.activationMsg = { text: 'Этот ключ уже активирован на другом ПК. Для переноса на новый ПК напишите продавцу — он аннулирует старый ключ и выдаст новый.', kind: 'error', at: new Date().toISOString() };
      saveStore(); broadcast();
      return { ok: false, message: 'Этот ключ уже активирован на другом ПК. Для переноса на новый ПК напишите продавцу — он аннулирует старый ключ и выдаст новый.' };
    }
  }
  store.license = hwidLicense.buildLocalLicenseRecord({ key: v.key, fingerprint: cur });
  store.activationMsg = { text: hwidLicense.isServerConfigured()
    ? 'Ключ активирован на этом ПК (сервер лицензий временно недоступен — привязка по железу, онлайн-проверка повторится позже)'
    : 'Ключ активирован на этом ПК (привязка по железу)', kind: 'ok', at: new Date().toISOString() };
  saveStore(); flushSaveStoreSync(); // 2.2.6 (D-M1-fix, п.280): активация — на диск СРАЗУ, а не через debounce: падение в окне 500 мс не должно терять ключ
  broadcast();
  checkRevokedInBackground(v.key);
  return { ok: true, message: 'Активация успешна! Полный доступ открыт бессрочно на этом ПК.' };
}
async function activateLicenseViaServer(keyInput) {
  const fp = await getServerFingerprint();
  // 2.2.6 (D-M1, п.103): запрос проверки ключа — с таймаутом 8 с.
  // Висящий сервер больше не держит UI на «Проверяю ключ…»: по
  // таймауту — как недоступность сервера, т.е. локальный fallback
  // (isFallbackReason не знает 'timeout' — обрабатываем явно).
  const r = await Promise.race([
    serverLicense.activateViaServer(serverLicenseDeps(), keyInput, fp),
    new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'timeout', message: 'Сервер лицензий не ответил за 8 секунд — проверьте интернет.' }), 8000))
  ]);
  if (!r.ok) {
    // 2.2.5: сервер недоступен или не настроен (плейсхолдеры до деплоя
    // Worker) — fallback на ЛОКАЛЬНУЮ привязку к HWID, а не ошибка.
    // Жёсткие отказы сервера (revoked, bound_to_other_pc и т.п.)
    // fallback НЕ получают: ключ не активируется.
    if (r.reason === 'timeout' || hwidLicense.isFallbackReason(r.reason) || !hwidLicense.isServerConfigured()) {
      return activateLicenseLocalHwid(keyInput, fp);
    }
    store.activationMsg = { text: r.message || 'Не удалось активировать ключ.', kind: 'error', at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, message: r.message || 'Не удалось активировать ключ.' };
  }
  store.license = { key: keyInput, status: 'active', serverVerified: true, activatedAt: new Date().toISOString(), onlineChecked: true, revokedCheck: 'ok' };
  store.activationMsg = { text: 'Ключ активирован (проверено на сервере)', kind: 'ok', at: new Date().toISOString() };
  saveStore(); flushSaveStoreSync(); // 2.2.6 (D-M1-fix, п.280): активация — на диск СРАЗУ (см. локальный путь выше)
  broadcast();
  return { ok: true, message: 'Активация успешна! Полный доступ открыт бессрочно на этом ПК.' };
}
(async function loadServerLicenseToken() {
  try {
    const enc = store.serverLicenseTokenEnc;
    if (!enc) return;
    const dec = await decryptKeyValue(enc);
    if (dec) serverLicenseToken = dec;
  } catch (e) { /* токен недоступен — Free-режим до онлайн-проверки */ }
})();
function licenseState() {
  const lic = store.license;
  const trialStart = new Date(store.trialStartedAt || Date.now()).getTime();
  const trialDaysLeft = Math.max(0, TRIAL_DAYS - Math.floor((Date.now() - trialStart) / 86400000));
  const trialExpired = (Date.now() - trialStart) > TRIAL_DAYS * 86400000;
  // 2.2.5: для UI — короткий ID ПК (первые 12 hex хэша, не обратим)
  // и остаток бесплатных сбросов привязки (2 за 12 мес).
  const hwidShortId = (lic && lic.hwidHash) ? String(lic.hwidHash).slice(0, 12) : (getCachedHwidFingerprint() ? hwidLicense.shortPcId(getCachedHwidFingerprint()) : '');
  const resetsLeft = hwidLicense.resetsLeft(store.licenseResets || [], Date.now());
  if (serverLicense.USE_SERVER_LICENSE && serverLicenseToken) {
    const v = serverLicense.verifyOfflineToken(serverLicenseToken, serverLicense.PUBLIC_KEY_JWK);
    if (v.valid) {
      return { activated: true, key: (lic && lic.key) || '', trialDaysLeft, trialExpired: false, revokedCheck: 'ok', activatedAt: (lic && lic.activatedAt) || null, onlineChecked: true, serverEnabled: true, serverVerified: true, hwidShortId, resetsLeft, hwidBound: true };
    }
  }
  // 2.2.5: привязка к железу — сначала HWID (2 из 3), legacy machineId —
  // только для записей до миграции. 'pending' (отпечаток ещё считается) —
  // лицензию НЕ отключаем.
  if (lic && lic.key && lic.status === 'active' && lic.hwidComponents) {
    const verdict = hwidLicense.checkLocalBinding(lic, getCachedHwidFingerprint());
    if (verdict.state === 'match' || verdict.state === 'pending') {
      return { activated: true, key: lic.key, trialDaysLeft, trialExpired: false, revokedCheck: lic.revokedCheck || 'unavailable', activatedAt: lic.activatedAt || null, onlineChecked: !!lic.onlineChecked, serverEnabled: serverLicense.USE_SERVER_LICENSE, hwidShortId, resetsLeft, hwidBound: true, hwidPending: verdict.state === 'pending' };
    }
  }
  if (lic && lic.key && lic.status === 'active' && (lic.machineId === machineId() || (lic.machineIdStable && lic.machineIdStable === machineIdStable()))) {
    return { activated: true, key: lic.key, trialDaysLeft, trialExpired: false, revokedCheck: lic.revokedCheck || 'unavailable', activatedAt: lic.activatedAt || null, onlineChecked: !!lic.onlineChecked, serverEnabled: serverLicense.USE_SERVER_LICENSE, hwidShortId, resetsLeft, hwidBound: false };
  }
  return { activated: false, key: '', trialDaysLeft, trialExpired, revokedCheck: (lic && lic.revokedCheck) || null, activatedAt: null, onlineChecked: false, serverEnabled: serverLicense.USE_SERVER_LICENSE, hwidShortId, resetsLeft, hwidBound: false };
}
async function activateLicense(keyInput) {
  // Серверные лицензии v2 (поток 7): при включённом флаге локальная
  // проверка формата НЕ выполняется — решение принимает только сервер.
  if (serverLicense.USE_SERVER_LICENSE) return activateLicenseViaServer(keyInput);
  // 2.1.7: activation is FAST and never hangs. The old flow awaited the
  // online revoked-keys check (раньше — через Muse-discovery: plain GET +
  // скрытый Chromium-рендер до 25 с; удалено, теперь только прямой GET
  // REVOKED_KEYS_URL) BEFORE answering — the UI sat on
  // "Проверяю ключ..." with no progress, and on a slow/offline channel
  // it looked frozen (the key did activate eventually). New flow:
  //   1) local checksum check (instant) — a wrong key fails right away;
  //   2) the licence is saved and the app activates IMMEDIATELY, the
  //      result is stored in store.activationMsg (state, not a DOM node
  //      a re-render could wipe) and broadcast at once;
  //   3) the revoked-keys check runs in the BACKGROUND with a 5 s
  //      timeout (best-effort): if the key turns out revoked, the
  //      licence is deactivated and the UI says so; if the channel is
  //      unreachable, activation stands and the check repeats later
  //      (on the next update check, which already re-checks revocation).
  const v = validateKeyFormat(keyInput);
  if (!v.ok) {
    store.activationMsg = { text: v.message, kind: 'error', at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, message: v.message };
  }
  // 2.2.5: локальная активация — только с привязкой к HWID
  // (activateLicenseLocalHwid); machineId с MAC/hostname больше не пишется.
  return activateLicenseLocalHwid(keyInput);
}
async function checkRevokedInBackground(key) {
  // Best-effort, 5 s: a slow channel must never block the UI again.
  // TEST ONLY: BLITZ_TEST_REVOKED=1 forces the revoked outcome without
  // any network (verifies the background deactivation path under xvfb).
  try {
    let revoked = null;
    if (process.env.BLITZ_TEST_REVOKED) {
      await new Promise((r) => setTimeout(r, 200));
      revoked = process.env.BLITZ_TEST_REVOKED === '1';
    } else {
      revoked = await Promise.race([
        isKeyRevoked(key),
        new Promise((resolve) => setTimeout(() => resolve(null), 8000))
      ]);
    }
    if (!store.license || store.license.key !== key) return; // key changed meanwhile
    if (revoked === true) {
      store.license.status = 'revoked';
      store.license.revokedCheck = 'revoked';
      store.activationMsg = { text: 'Этот ключ аннулирован продавцом. Обратитесь к продавцу.', kind: 'error', at: new Date().toISOString() };
    } else if (revoked === false) {
      store.license.onlineChecked = true;
      store.license.revokedCheck = 'ok';
    } else {
      store.license.revokedCheck = 'unavailable';
    }
    saveStore(); broadcast();
  } catch (e) {
    // Any failure here must never touch the activation: the key stays
    // active, the check just stays 'pending' and retries later.
    try { if (store.license && store.license.key === key && store.license.revokedCheck === 'pending') { store.license.revokedCheck = 'unavailable'; saveStore(); broadcast(); } } catch (e2) { /* ignore */ }
  }
}
async function deactivateLicense() {
  // Серверные лицензии v2 (поток 7): при включённом флаге сначала
  // отвязка на сервере (тратит 1 из 2 сбросов в год), потом локальная очистка.
  if (serverLicense.USE_SERVER_LICENSE && store.license && store.license.key) {
    try {
      const fp = await getServerFingerprint();
      await serverLicense.deactivateViaServer(serverLicenseDeps(), store.license.key, fp);
    } catch (e) { /* сервер недоступен — локальная деактивация всё равно выполняется */ }
  }
  // 2.2.5: деактивация тратит 1 из 2 бесплатных сбросов привязки за 12 мес
  // (счётчик — для честного UI; лимит enforced сервером при активации).
  if (store.license && store.license.key && store.license.status === 'active') {
    try { store.licenseResets = hwidLicense.recordReset(store.licenseResets || [], Date.now()).log; } catch (e) { /* счётчик не блокирует деактивацию */ }
  }
  store.license = null;
  store.activationMsg = { text: 'Лицензия деактивирована. Приложение вернулось в пробный режим.', kind: 'info', at: new Date().toISOString() };
  saveStore(); flushSaveStoreSync(); // 2.2.6 (D-M1-fix, п.280): деактивация — на диск СРАЗУ, как активация
  broadcast();
  return { ok: true };
}
if (!store.session) store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: 0, baseDamage: 0, baseWins: 0, battles: 0, damage: 0, wins: 0 };

let mainWin = null, widgetWin = null, widgetMode = false, tray = null, quitting = false;
// 2.2.6: последний размер контента виджета в CSS-пикселях, как его
// измерил рендерер (reportWidgetHeight/reportWidgetWidth). Окно виджета
// живёт в DIP, а контент — в CSS-пикселях при zoomFactor=scale, поэтому
// физический размер = CSS * scale. Раньше applyWidgetSettings считал
// высоту от текущего размера окна (max(48,curH)*sc) и при каждом вызове
// умножал уже умноженное (48→72→108→162… при 1.5x), а обработчики
// widget-height/widget-width ставили CSS-пиксели как DIP — зуммированный
// контент обрезался (панель настроек 780px при 1.5x получала 780 DIP
// вместо 1170).
let lastWidgetCssH = WIDGET_H, lastWidgetCssW = null;
// widget-v2 p.13: --hidden (from autostart) = start minimised to tray.
const startHidden = process.argv.includes('--hidden');
// 2.1.8 OTA FIX: electron-updater's quitAndInstall() ends with app.quit(),
// and app.quit() emits 'before-quit' BEFORE any window 'close' handler
// runs. 2.1.7 never set `quitting` on that path (only the tray «Выйти»
// menu did), so the main window's close handler vetoed the quit, the app
// only hid to the tray, and the NSIS installer never ran — exactly the
// user's 2.1.6 -> 2.1.7 symptom. Setting quitting here makes every quit
// path (updater, tray, Alt+F4, OS) close the windows for real.
let saveFlushOnQuitDone = false;
app.on('before-quit', (e) => {
  quitting = true;
  // 2.2.6 (D-M1, п.280): перед выходом — дождаться отложенной записи
  // store.json, иначе последние изменения потеряются. Один раз:
  // повторный before-quit после preventDefault проходит сразу.
  // Страховка 3 с — зависший сброс не должен вешать выход.
  if (saveFlushOnQuitDone) return;
  if (pendingSaveJson != null || saveStoreWritePending) {
    e.preventDefault();
    saveFlushOnQuitDone = true;
    Promise.race([flushSaveStoreAsync(), new Promise((r) => setTimeout(r, 3000))]).then(() => { app.quit(); }).catch(() => { try { app.quit(); } catch (e2) {} });
  }
});
app.on('will-quit', () => { // 2.2.6: снять хоткеи, остановить вотчер игры и Discord, завершить OCR-движок
  try { Hotkeys.unregisterAllHotkeys(globalShortcut); } catch (e) {}
  try { if (gameWatcher) gameWatcher.stop(); } catch (e) {}
  try { discordPresence.stop(); } catch (e) {}
  try { if (ocrWorkerPromise) ocrWorkerPromise.then((w) => { try { w.terminate(); } catch (e2) {} }).catch(() => {}); } catch (e) {}
});
let lastApiFetch = 0, apiInFlight = false, updateDownloading = false;
// ---------- How often stats are refreshed (2.1.7, выбор интервала — 2.1.10) ----------
// Wargaming does NOT publish an exact refresh rate for account statistics
// (the Developer Room guide has a "Cache" section but no number; the FTR
// architecture article says the dossier is exported after every battle,
// so the underlying data moves per battle, but the PUBLIC API serves
// cached data). Third-party stats sites cache account/info for 10-15
// minutes (statbits: 600 s, wows-numbers: 15 min). Polling every 5 s
// therefore cannot show anything new — it only burns the 10 req/s
// standalone limit and can trip REQUEST_LIMIT_EXCEEDED. We poll once a
// minute by default: fast enough to catch a finished battle within a
// minute, slow enough to never hit the limit. The UI also shows WG's own
// updated_at (when the server last refreshed this account) so the user
// can see whether the data is fresh. Manual "Обновить" bypasses the
// throttle.
// 2.1.10: the interval is a setting (30 s / 1 min / 2 min / 5 min /
// manually). 0 = manual only: no automatic timer, refresh happens only
// on the «Обновить» button. The choice is remembered in
// settings.refreshIntervalMs and applied immediately (the timer is
// re-scheduled in save-settings). Throttles still floor at 30 s so an
// automatic tick can never hammer the API faster than that.
const API_REFRESH_MS = 5000; // default; the live value is refreshIntervalMs()
const REFRESH_INTERVALS = [5000, 30000, 60000, 120000, 300000, 0];
function refreshIntervalMs() {
  const v = (store.settings && store.settings.refreshIntervalMs);
  return REFRESH_INTERVALS.includes(v) ? v : 5000;
}
function refreshIntervalLabel() {
  const v = refreshIntervalMs();
  return v === 0 ? 'вручную' : v === 5000 ? '5 секунд' : v === 30000 ? '30 секунд' : v === 120000 ? '2 минуты' : v === 300000 ? '5 минут' : '1 минута';
}
// Throttle floor for automatic (non-forced) refreshes: in manual mode
// there is no timer at all, but a stray auto call still waits 30 s.
function currentRefreshMs() { const v = refreshIntervalMs(); return v === 0 ? 30000 : v; }
let refreshTimer = null;
// 2.2.5 (п.101/281): независимые обновления цикла — параллельно через
// Promise.allSettled (было три вызова без await и без замера). Замер цикла —
// в lastRefreshCycleMs (состояние, для UI/диагностики). При лимите WG
// автообновление ставится на паузу до autoRefreshPausedUntil.
let lastRefreshCycleMs = null;
let autoRefreshPausedUntil = 0;
function scheduleAutoRefresh() {
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
  const ms = refreshIntervalMs();
  if (ms === 0) return; // manual mode: only the «Обновить» button refreshes
  refreshTimer = setInterval(() => {
    if (Date.now() < autoRefreshPausedUntil) return;
    const t0 = Date.now();
    Promise.allSettled([refreshStats(false), refreshTracking(false), refreshDuo(false)]).then(() => {
      lastRefreshCycleMs = Date.now() - t0;
      if (lastRefreshCycleMs > 10000) console.log('[perf] refresh cycle slow: ' + lastRefreshCycleMs + ' ms');
    });
  }, ms);
}

// Shows the result of an update check (tray menu / app menu).
function showUpdateCheckResult(r) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('state', getState());
  if (r.update) {
    const detail = r.update.portable
      ? 'Портативная версия не обновляется сама — откройте окно приложения и нажмите «Скачать установщик».'
      : 'Откройте окно приложения и нажмите «Обновить и перезапустить».';
    dialog.showMessageBox({ type: 'info', title: 'Blitz Stats', message: 'Доступна версия ' + r.update.version, detail });
  } else if (r.message) {
    dialog.showMessageBox({ type: 'info', title: 'Blitz Stats', message: r.message });
  }
}

// ---------- widget-v2 p.13: autostart (built-in setLoginItemSettings) ----------
// No new dependency: Electron's own API. --hidden is honoured at startup
// (see startHidden / createMainWindow): the app starts minimised to tray.
function applyAutostart() {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!(store.settings && store.settings.autostart),
      path: process.execPath,
      args: ['--hidden']
    });
    return true;
  } catch (e) { return false; }
}

// ---------- System tray ----------
// widget-v2 p.12/p.15: tray menu is rebuilt (refreshTrayMenu) so the
// checkmarks always show the live state; quick actions, no new windows.
function cycleWidgetView() {
  const views = ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];
  const cur = store.widgetView || 'main';
  const next = views[(views.indexOf(cur) + 1) % views.length];
  store.widgetView = next; saveStore(); broadcast(); return next;
}
function moveWidgetToNextDisplay() {
  try {
    const displays = screen.getAllDisplays();
    if (displays.length < 2 || !widgetWin || widgetWin.isDestroyed()) return false;
    const cur = widgetWin.getBounds();
    let idx = displays.findIndex((d) => cur.x >= d.bounds.x && cur.x < d.bounds.x + d.bounds.width);
    if (idx < 0) idx = 0;
    const next = displays[(idx + 1) % displays.length];
    const sz = widgetWin.getSize();
    const pos = widgetGridPos(next.workArea, sz[0], sz[1], 2);
    widgetWin.setPosition(pos.x, pos.y);
    store.settings.widgetDisplay = String(next.id); store.widgetPos = pos; saveStore(); broadcast();
    return true;
  } catch (e) { return false; }
}
function buildTrayMenu() {
  const s = store.settings || {};
  return Menu.buildFromTemplate([
    { label: 'Показать Blitz Stats', click: () => { setWidgetMode(false); if (mainWin) { mainWin.show(); mainWin.focus(); } } },
    { label: widgetMode ? 'Скрыть виджет' : 'Виджет', click: () => setWidgetMode(!widgetMode) },
    { type: 'separator' },
    { label: 'Обновить данные', click: () => { refreshStats(true); } },
    { label: 'Следующий вид виджета', click: () => { cycleWidgetView(); } },
    { label: 'На другой монитор', click: () => { moveWidgetToNextDisplay(); }, enabled: (() => { try { return screen.getAllDisplays().length > 1; } catch (e) { return false; } })() },
    { label: 'Tilt-free (скрыть винрейт)', type: 'checkbox', checked: s.widgetTiltFree === true, click: (item) => { store.settings.widgetTiltFree = !!item.checked; saveStore(); broadcast(); refreshTrayMenu(); } },
    { label: 'Запускать с Windows', type: 'checkbox', checked: s.autostart === true, click: (item) => { store.settings.autostart = !!item.checked; applyAutostart(); saveStore(); broadcast(); refreshTrayMenu(); } },
    { label: 'Закрытие окна (X)', submenu: [
      { label: 'Сворачивать в трей', type: 'radio', checked: (s.closeBehavior || 'tray') === 'tray', click: () => { store.settings.closeBehavior = 'tray'; saveStore(); refreshTrayMenu(); } },
      { label: 'Выходить из приложения', type: 'radio', checked: s.closeBehavior === 'exit', click: () => { store.settings.closeBehavior = 'exit'; saveStore(); refreshTrayMenu(); } },
      { label: 'Спрашивать каждый раз', type: 'radio', checked: s.closeBehavior === 'ask', click: () => { store.settings.closeBehavior = 'ask'; saveStore(); refreshTrayMenu(); } }
    ] },
    { type: 'separator' },
    { label: 'Проверить обновления', click: async () => { showUpdateCheckResult(await checkForUpdates(true)); } },
    { type: 'separator' },
    { label: 'Выйти', click: () => { quitting = true; app.quit(); } }
  ]);
}
function refreshTrayMenu() {
  if (!tray) return;
  try { tray.setContextMenu(buildTrayMenu()); } catch (e) { /* ignore */ }
  try { tray.setToolTip(store.account ? ('Blitz Stats — ' + store.account.nickname + ' · ' + (store.career ? store.career.winrate + '% побед' : 'статистика загружается')) : 'Blitz Stats — аккаунт не выбран'); } catch (e) { /* ignore */ }
}
function createTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  const trayIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(trayIcon);
  tray.setToolTip(store.account ? ('Blitz Stats — ' + store.account.nickname + ' · ' + (store.career ? store.career.winrate + '% побед' : 'статистика загружается')) : 'Blitz Stats — аккаунт не выбран');
  const menu = buildTrayMenu();
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (widgetMode) { setWidgetMode(false); return; }
    if (mainWin && !mainWin.isDestroyed()) { if (mainWin.isVisible()) mainWin.hide(); else { mainWin.show(); mainWin.focus(); } }
  });
}

// ---------- Application menu (Russian, replaces Electron's default File/Edit/View/Window/Help) ----------
function buildAppMenu() {
  const showFull = () => { setWidgetMode(false); if (mainWin && !mainWin.isDestroyed()) { mainWin.show(); mainWin.focus(); } };
  const checkNow = async () => { showUpdateCheckResult(await checkForUpdates(true)); };
  const template = [
    { label: 'Файл', submenu: [
      { label: 'Показать Blitz Stats', click: showFull },
      { label: 'Виджет', click: () => setWidgetMode(true) },
      { type: 'separator' },
      { label: 'Проверить обновления', click: checkNow },
      { type: 'separator' },
      { label: 'Выйти', click: () => { quitting = true; app.quit(); } }
    ] },
    { label: 'Правка', submenu: [
      { label: 'Отменить', role: 'undo' },
      { label: 'Повторить', role: 'redo' },
      { type: 'separator' },
      { label: 'Вырезать', role: 'cut' },
      { label: 'Копировать', role: 'copy' },
      { label: 'Вставить', role: 'paste' },
      { label: 'Выделить всё', role: 'selectAll' }
    ] },
    { label: 'Вид', submenu: [
      { label: 'Перезагрузить окно', click: (_i, win) => { if (win && !win.isDestroyed()) win.reload(); } },
      { label: 'Во весь экран', click: (_i, win) => { if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen()); } },
      { type: 'separator' },
      { label: 'Виджет', click: () => setWidgetMode(true) },
      { label: 'Полная версия', click: () => setWidgetMode(false) }
    ] },
    { label: 'Окно', submenu: [
      { label: 'Свернуть', role: 'minimize' },
      { label: 'Показать / скрыть', click: () => { if (mainWin && !mainWin.isDestroyed()) { if (mainWin.isVisible()) mainWin.hide(); else showFull(); } } }
    ] },
    { label: 'Справка', submenu: [
      { label: 'Проверить обновления', click: checkNow },
      { label: 'О приложении', click: () => dialog.showMessageBox({ type: 'info', title: 'Blitz Stats', message: 'Blitz Stats ' + APP_VERSION, detail: 'Статистика World of Tanks Blitz: винрейт, средний урон, сессия и виджет.\n© 2026 Atomscar. Все права защищены.\nИконки интерфейса: Lucide 1.89.0 (ISC; часть — Feather, MIT).' }) }
    ] }
  ];
  // The menu is fully Russian, top level and every submenu. It is set
  // both as the application menu AND explicitly on the main window
  // (win.setMenu): on Windows the application menu alone is normally
  // enough, but 2.1.6 screenshots still showed the English default
  // (File/Edit/View/Window/Help) — the explicit window menu makes sure
  // the Russian menu is attached even if the application menu is ever
  // reset. buildAppMenu is also called again after the main window is
  // created (see app.whenReady).
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  if (mainWin && !mainWin.isDestroyed()) { try { mainWin.setMenu(menu); } catch (e) { /* menu is best-effort */ } }
  return menu;
}

function careerStats() { return store.career; }
function sessionStats() {
  const s = store.session;
  const c = store.career || {};
  const apiBattles = Math.max(0, (c.regularBattles || 0) - (s.baseBattles || 0));
  const battles = Math.max(s.battles || 0, apiBattles);
  let damage = s.damage || 0;
  if (apiBattles > 0) {
    // 2.2.3: урон сессии — по точному damageDealt, а не по округлённому
    // avgDamage × бои: округление среднего (±0,5 на бой) на 29 тыс. боёв
    // даёт ошибку до ±14 тыс. урона — сессия показывала 2 814 вместо
    // честных 2 500 при тех же 12 боях. avgDamage — только запасной путь
    // для старых сохранений без damageDealt.
    const curDamage = (c.damageDealt != null) ? c.damageDealt : ((c.avgDamage || 0) * (c.regularBattles || 0));
    damage = Math.max(damage, curDamage - (s.baseDamage || 0));
  }
  // 2.2.6: побед не может быть больше боёв сессии (устаревшая база /
  // правка данных WG даёт винрейт сессии >100%).
  const wins = Math.min(Math.max(s.wins || 0, (c.wins || 0) - (s.baseWins || 0)), battles);
  // 2.1.10: the session base (career BEFORE the session) travels with
  // the stats, so the renderer and the AI analysis can show «Сессия vs
  // карьера»: winrate/avg damage were X → became Y. No other «before»
  // values exist — the base stores only battles/wins/damage, so accuracy
  // and survival deltas are never invented (see sessionVsCareerText).
  const baseBattles = s.baseBattles || 0, baseWins = s.baseWins || 0, baseDamage = s.baseDamage || 0;
  return { battles, damage, wins, avgDamage: battles ? Math.round(damage / battles) : null, winrate: battles ? +(100 * wins / battles).toFixed(2) : null, startedAt: s.startedAt,
    baseBattles, baseWins, baseDamage,
    beforeWinrate: baseBattles ? +(100 * baseWins / baseBattles).toFixed(2) : null,
    beforeAvgDamage: baseBattles ? Math.round(baseDamage / baseBattles) : null };
}
function dailyProgress() {
  const g = store.dailyGoals || { targetBattles: 0, targetWinrate: 0 };
  const base = store.dailyBase, c = store.career || {};
  const today = gameDayStr();
  const battles = (base && base.date === today) ? Math.max(0, (c.regularBattles || 0) - (base.battles || 0)) : 0;
  // 2.2.6: побед не может быть больше боёв дня (устаревшая база дня).
  const wins = (base && base.date === today) ? Math.min(Math.max(0, (c.wins || 0) - (base.wins || 0)), battles) : 0;
  const winrate = battles ? +(100 * wins / battles).toFixed(2) : null;
  // 2.1.10: средний урон и урон за день — для карточек периода «Сегодня».
  // База дня старше одного дня не считается; у базы без damage (старые
  // сохранения) средний урон за день неизвестен — честно null, не 0.
  const dayDamage = (base && base.date === today && base.damage != null && c.damageDealt != null) ? Math.max(0, c.damageDealt - base.damage) : null;
  return {
    date: today, battles, wins, winrate,
    damage: dayDamage,
    avgDamage: (battles && dayDamage != null) ? Math.round(dayDamage / battles) : null,
    targetBattles: g.targetBattles || 0, targetWinrate: g.targetWinrate || 0,
    battlesPct: g.targetBattles ? Math.min(100, Math.round(100 * battles / g.targetBattles)) : null,
    winrateMet: g.targetWinrate ? (winrate != null && winrate >= g.targetWinrate) : null
  };
}
// ---------- Account dynamics (2.1.8, периоды по снимкам — 2.1.10) ----------
// The WG API returns lifetime totals only — no history. So the app records
// ONE local snapshot per day on each successful stats refresh (date,
// regular battles, wins, damage, winrate, avg damage; max 400 days) and
// computes deltas against the nearest snapshot on/before today-7/30/90/365.
// A period with no snapshot is honestly unavailable ('—'), never invented.
// 2.1.10: each period entry now carries BOTH the delta vs career
// (winrate/avgDamage = change in career points, as before — the Dynamics
// table) AND the period's own stats (periodWinrate/periodAvgDamage =
// winrate and avg damage OF the battles played in that period). The
// top-level today/week/month objects expose the period stats for the
// main cards: «7 дней»/«30 дней» show what was played IN the period,
// never the career. Snapshots carry accountId (missing = own, like web);
// someone else's snapshots never count.
function recordSnapshot() {
  const c = store.career; if (!c) return;
  const today = gameDayStr();
  const list = store.snapshots || (store.snapshots = []);
  const entry = { date: today, regularBattles: c.regularBattles || 0, wins: c.wins || 0, damageDealt: c.damageDealt || 0, winrate: (c.winrate == null ? null : c.winrate), avgDamage: (c.avgDamage == null ? null : c.avgDamage), accountId: store.account ? store.account.account_id : null };
  const i = list.findIndex((x) => x.date === today);
  if (i >= 0) list[i] = entry; else list.push(entry);
  if (list.length > SNAPSHOT_KEEP_DAYS) list.splice(0, list.length - SNAPSHOT_KEEP_DAYS);
  const cutoffSnaps = gameDayShift(today, -SNAPSHOT_KEEP_DAYS);
  for (let i = list.length - 1; i >= 0; i--) { if (!list[i] || !list[i].date || list[i].date < cutoffSnaps) list.splice(i, 1); }
  // 2.2.5 (P1, п.72): потанковые снимки + снимки знаков — для эволюции
  // по танкам и прогресса знаков во времени (копятся с сегодняшнего дня).
  recordTankSnapshots();
}
// Snapshots of the current account only, oldest first.
// 2.2.3: локальные снимки + серверные (раз в сутки из канала
// Atomscar/blitz-stats-releases/snapshots/<id>.json). Серверные — в форме
// веба (battles/damage), переводим в форму приложения; локальный снимок
// за ту же дату свежее — он главнее. Нет серверных — только локальные.
function mySnapshots() {
  const list = store.snapshots || [];
  const myId = store.account ? store.account.account_id : null;
  const local = list.filter((x) => x && (!x.accountId || !myId || x.accountId === myId)).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const srv = (store.serverSnapshots && store.serverSnapshots.snapshots) || {};
  const srvId = store.serverSnapshots ? store.serverSnapshots.accountId : null;
  if (!Object.keys(srv).length) return local;
  if (srvId != null && myId != null && String(srvId) !== String(myId)) return local; // чужие серверные снимки не считаются
  const byDate = {};
  for (const d of Object.keys(srv).sort()) {
    const e = ServerSnapshots.toExeEntry(d, srv[d]);
    if (e) byDate[d] = e;
  }
  for (const s of local) byDate[s.date] = s;
  return Object.keys(byDate).sort().map((d) => byDate[d]);
}
// Фоновая загрузка серверных снимков для текущего аккаунта: не чаще
// раза в час, ошибки молча (остаёмся на локальных). Ключ тут не нужен
// и не используется — файл снимков публичный.
let serverSnapsFetching = false;
let lastServerSnapsFailAt = 0; // 2.2.6: метка неудачной загрузки снимка — без неё каждый getState() (а значит, каждый ре-рендер) повторял запрос к каналу при 404/битом файле; backoff 60 с, как у web 2.1.11.3
async function maybeFetchServerSnapshots() {
  const acc = store.account;
  if (!acc || !acc.account_id) return;
  const now = Date.now();
  if (serverSnapsFetching) return;
  if (store.lastServerSnapsFetchAt && (now - store.lastServerSnapsFetchAt) < 3600000) return;
  if (now - lastServerSnapsFailAt < 60 * 1000) return; // 2.2.6: неудача — не дёргать канал на каждый getState()
  serverSnapsFetching = true;
  try {
    const text = await fetchJson(ServerSnapshots.urlFor(acc.account_id), 10000);
    const norm = ServerSnapshots.normalizeServerFile(JSON.parse(text));
    if (norm && String(norm.accountId) === String(acc.account_id)) {
      store.serverSnapshots = { accountId: acc.account_id, fetchedAt: new Date().toISOString(), snapshots: norm.snapshots };
      store.lastServerSnapsFetchAt = now;
      saveStore();
    } else {
      lastServerSnapsFailAt = Date.now();
    }
  } catch (e) { lastServerSnapsFailAt = Date.now(); /* нет серверных снимков — остаёмся на локальных */ }
  finally { serverSnapsFetching = false; }
}
// 2.1.9.3 (web): a daily base is valid only for today, for this account,
// never above the career and never zero while the career is non-zero
// (a zero base made «Сегодня» equal the whole career).
function dailyBaseValid(base, c, todayStr) {
  if (!base || base.date !== todayStr) return false;
  const myId = store.account ? store.account.account_id : null;
  if (base.accountId && myId && base.accountId !== myId) return false;
  const cb = (c && c.regularBattles) || 0, bb = base.battles || 0;
  if (bb === 0 && cb > 0) return false;
  if (bb > cb) return false;
  return true;
}
// First load of the day snapshots lifetime totals as the day base, so
// «Сегодня» counts only battles played after the app was first opened
// today — 0 when the player has not played yet. A broken (zero / чужой /
// stale) base heals itself to the current career. Returns true when the
// base was (re)set.
function ensureDailyBase() {
  const c = store.career;
  if (!c || !store.account) return false;
  const today = gameDayStr();
  if (dailyBaseValid(store.dailyBase, c, today)) return false;
  store.dailyBase = { date: today, accountId: store.account.account_id, battles: c.regularBattles || 0, wins: c.wins || 0, damage: c.damageDealt || 0 };
  saveStore();
  return true;
}
// Period stats from snapshots: what was played IN the last `days` days.
// Nearest snapshot on/before the target date wins (exact); if there is
// none yet (the app is used fewer days than the period), the earliest
// snapshot is used honestly — with its real date and real covered days
// (exact: false) — never the career. A snapshot from today covers 0 days,
// so it yields no period data at all: hasData false, not 0.
function snapshotDelta(days) {
  const cur = store.career;
  if (!cur) return { hasData: false };
  const list = mySnapshots();
  if (!list.length) return { hasData: false };
  const todayStr = gameDayStr();
  const target = gameDayShift(todayStr, -days);
  let best = null, exact = true;
  for (const s of list) { if (s.date <= target && (!best || s.date > best.date)) best = s; }
  if (!best) { best = list[0]; exact = false; }
  const daysCovered = Math.max(0, Math.round((new Date(todayStr) - new Date(best.date)) / 86400000));
  if (daysCovered === 0) return { hasData: false };
  // 2.2.6: clamp at 0 — a snapshot HIGHER than the career (stale snapshot,
  // WG-side correction, transient low career read) used to yield negative
  // battles/wins/damage and a fake winrate (negative/negative, e.g.
  // 122.62% — see BLITZ_TEST_DYNAMICS stale-snapshot case). Same clamp
  // as snapshotRangeDelta; winrate/avgDamage stay null when db is 0.
  const db = Math.max(0, (cur.regularBattles || 0) - (best.regularBattles || 0));
  // 2.2.6 (06:06): побед не может быть больше боёв периода — снимок с
  // заниженными победами (WG поправил данные) давал винрейт 120%+ в
  // карточках периодов. Тот же класс, что в session/daily/tracking.
  const dw = Math.min(Math.max(0, (cur.wins || 0) - (best.wins || 0)), db);
  const dd = Math.max(0, (cur.damageDealt || 0) - (best.damageDealt || 0));
  // 2.2.6: winrate/avgDamage — показатели ЗА период; winrateDelta/
  // avgDamageDelta — период МИНУС карьера (как на сайте, 2.1.10.15):
  // ячейка «Винрейт: 83.62% (+21.68% к карьере)» читается именно так.
  // Раньше delta была изменением карьеры (61.95−61.9=+0.08) — та же
  // подпись показывала другое число, чем сайт, а periods[] отдавал
  // в досье ИИ +0.08% вместо реальных 83.62% за период.
  const pWr = db ? +(100 * dw / db).toFixed(2) : null;
  const pAvg = db ? Math.round(dd / db) : null;
  return { hasData: true, date: best.date, days: exact ? days : daysCovered, exact,
    battles: db, wins: dw, damage: dd,
    winrate: pWr,
    avgDamage: pAvg,
    winrateDelta: (pWr != null && cur.winrate != null) ? +(pWr - cur.winrate).toFixed(2) : null,
    avgDamageDelta: (pAvg != null && cur.avgDamage != null) ? pAvg - cur.avgDamage : null };
}
// 2.2.6 (D-M1, R-WG-03(1)): пропуск между снимками — если между двумя
// соседними снимками больше 36 ч (пропущен минимум один полный день),
// период считается по СТАРОМУ снимку, а разница молча приписывается
// периоду. Честно отдаём самый большой такой пропуск в getState()
// (S.snapshotGap), чтобы UI показал «данные с <дата>, пропуск <N> дн.»
// вместо молчаливого вычитания. null — пропусков нет.
function computeSnapshotGap() {
  try {
    const list = mySnapshots();
    let worst = null;
    for (let i = 1; i < list.length; i++) {
      const prev = new Date(list[i - 1].date).getTime();
      const cur = new Date(list[i].date).getTime();
      if (!Number.isFinite(prev) || !Number.isFinite(cur) || cur <= prev) continue;
      const gapMs = cur - prev;
      if (gapMs > 36 * 3600 * 1000) {
        const daysMissing = Math.max(1, Math.round(gapMs / 86400000) - 1);
        if (!worst || gapMs > worst.gapMs) worst = { gapMs, from: list[i - 1].date, to: list[i].date, daysMissing };
      }
    }
    return worst ? { from: worst.from, to: worst.to, daysMissing: worst.daysMissing } : null;
  } catch (e) { return null; }
}
// 2.2.5 (п.56): Recent Performance — последние N одиночных боёв из
// журнала боёв этого ПК (battleHistory, battles===1) против карьеры.
const RECENT_OPTIONS = [50, 100, 500, 1000];
function computeRecentPerf(n) {
  const want = RECENT_OPTIONS.includes(n) ? n : 100;
  const c = store.career;
  const singles = (Array.isArray(store.battleHistory) ? store.battleHistory : []).filter((e) => e && e.battles === 1);
  const last = singles.slice(-want);
  const battles = last.length;
  const wins = last.reduce((s, e) => s + (e.wins ? 1 : 0), 0);
  const damage = last.reduce((s, e) => s + (Number(e.damage) || 0), 0);
  const winrate = battles ? +(100 * wins / battles).toFixed(2) : null;
  const avgDamage = battles ? Math.round(damage / battles) : null;
  return { n: want, available: singles.length, battles, wins, winrate, avgDamage,
    winrateVsCareer: (winrate != null && c && c.winrate != null) ? +(winrate - c.winrate).toFixed(2) : null,
    avgDamageVsCareer: (avgDamage != null && c && c.avgDamage != null) ? avgDamage - c.avgDamage : null };
}
function computeDynamics() {
  const cur = store.career;
  const empty = { periods: [], today: { hasData: false }, week: { hasData: false }, month: { hasData: false } };
  if (!cur || !mySnapshots().length) return empty;
  // periods[] — показатели ЗА период (battles/wins = прирост,
  // winrate/avgDamage = винрейт и средний урон за период) плюс
  // winrateDelta/avgDamageDelta = период МИНУС карьера (как на сайте,
  // 2.1.10.15) и periodWinrate/periodAvgDamage — те же значения
  // под явными именами для досье ИИ. 7 days is a column now too
  // («За неделю», as on the web).
  const periods = [7, 30, 60, 90, 365].map((days) => {
    const d = snapshotDelta(days);
    if (!d.hasData) return { days, available: false };
    return { days, available: true, date: d.date, exact: d.exact, battles: d.battles, wins: d.wins, winrate: d.winrate, avgDamage: d.avgDamage, winrateDelta: d.winrateDelta, avgDamageDelta: d.avgDamageDelta, periodWinrate: d.winrate, periodAvgDamage: d.avgDamage };
  });
  // «Сегодня» — прирост с начала дня по (уже чиненной в getState) базе дня.
  const todayStr = gameDayStr();
  let today = { hasData: false };
  const db = store.dailyBase;
  if (dailyBaseValid(db, cur, todayStr)) {
    const dp = dailyProgress();
    today = { hasData: true, date: todayStr, days: 0, exact: true, battles: dp.battles, wins: dp.wins, damage: Math.max(0, (cur.damageDealt || 0) - (db.damage || 0)), winrate: dp.winrate, avgDamage: dp.battles ? Math.round(Math.max(0, (cur.damageDealt || 0) - (db.damage || 0)) / dp.battles) : null,
      winrateDelta: null, avgDamageDelta: null };
  }
  // 2.2.5 (п.70): 60 дней и произвольный период (custom — из
  // store.customPeriod {from, to}).
  const cp = (store.customPeriod && typeof store.customPeriod.from === 'string' && typeof store.customPeriod.to === 'string')
    ? snapshotRangeDelta(store.customPeriod.from, store.customPeriod.to) : { hasData: false };
  return { periods, today, week: snapshotDelta(7), month: snapshotDelta(30), days60: snapshotDelta(60), days90: snapshotDelta(90), year: snapshotDelta(365), custom: cp };
}
// 2.2.5 (п.70): произвольный период — прирост между снимками на две
// даты (ближайший снимок на дату или раньше; поздняя граница «сегодня»
// — текущая карьера; exact:false, если точной даты нет).
function snapshotRangeDelta(fromDate, toDate) {
  const cur = store.career;
  if (!cur || !fromDate || !toDate || fromDate >= toDate) return { hasData: false };
  const list = mySnapshots();
  if (!list.length) return { hasData: false };
  const todayStr = gameDayStr();
  let from = null, to = null;
  for (const s of list) { if (s.date <= fromDate && (!from || s.date > from.date)) from = s; if (s.date <= toDate && (!to || s.date > to.date)) to = s; }
  if (!from) return { hasData: false };
  let b, bDate;
  if (toDate >= todayStr) { b = { regularBattles: cur.regularBattles || 0, wins: cur.wins || 0, damageDealt: cur.damageDealt || 0 }; bDate = todayStr; }
  else if (to) { b = to; bDate = to.date; }
  else return { hasData: false };
  const daysCovered = Math.max(0, Math.round((new Date(bDate) - new Date(from.date)) / 86400000));
  if (daysCovered === 0) return { hasData: false };
  const db = Math.max(0, (b.regularBattles || 0) - (from.regularBattles || 0));
  // 2.2.6 (06:06): тот же clamp, что в snapshotDelta — иначе произвольный
  // период показывает винрейт 150% при заниженных победах в снимке.
  const dw = Math.min(Math.max(0, (b.wins || 0) - (from.wins || 0)), db);
  const dd = Math.max(0, (b.damageDealt || 0) - (from.damageDealt || 0));
  return { hasData: true, date: from.date, toDate: bDate, days: daysCovered, exact: (from.date === fromDate && bDate === toDate),
    battles: db, wins: dw, damage: dd,
    winrate: db ? +(100 * dw / db).toFixed(2) : null,
    avgDamage: db ? Math.round(dd / db) : null,
    winrateDelta: null, avgDamageDelta: null };
}
// ---------- Карточка танка и свежесть энциклопедии (2.2.5) ----------
// Проверенные негативы (10.12.2026, п.16/58/63/57): BlitzKit
// Performance — публичного endpoint нет (tankaverages.json кэшируется
// внутри BlitzKit при сборке); WN8 — достоверной таблицы ожидаемых
// значений для Blitz нет, поэтому не показывается; взвод vs соло —
// API раздельный винрейт не даёт, только медаль jointVictory.
const TANK_PROFILE_FIELDS = 'tank_id,name,tier,nation,type,images,default_profile.hp,default_profile.speed_forward,default_profile.shells.damage,default_profile.shells.penetration,default_profile.gun.fire_rate,default_profile.gun.reload_time,default_profile.gun.move_down_arc,default_profile.gun.move_up_arc,default_profile.gun.aim_time,default_profile.gun.dispersion,default_profile.turret.view_range,default_profile.engine.power,default_profile.weight,default_profile.armor.hull,default_profile.armor.turret';
const tankProfileCache = {};
function blitzkitTankIconExe(id) { return '../assets/offline/tanks/big/' + id + '.webp'; } // 2.2.6: локальный файл вместо CDN BlitzKit (та же картинка big.webp, в комплекте)
async function fetchTankProfile(tankId) {
  const id = Number(tankId);
  if (!isFinite(id)) return { tankId: id, hasData: false };
  if (tankProfileCache[id]) return tankProfileCache[id];
  const p = { tankId: id, hasData: false };
  tankProfileCache[id] = p;
  try {
    const k = requireApiKey();
    if (!k.ok || !store.account) return p;
    const body = await fetchJson('https://' + apiHost(store.account.region) + '/wotb/encyclopedia/vehicles/?application_id=' + encodeURIComponent(k.key) + '&tank_id=' + id + '&fields=' + TANK_PROFILE_FIELDS, 12000);
    const d = JSON.parse(body);
    const v = d && d.status === 'ok' && d.data ? d.data[id] : null;
    if (!v || !v.name) return p;
    const dp = v.default_profile || {};
    const shells = dp.shells || {};
    const gun = dp.gun || {};
    const turret = dp.turret || {};
    const engine = dp.engine || {};
    const armor = dp.armor || {};
    const dmg = (shells.damage != null ? Number(shells.damage) : null);
    const fr = (gun.fire_rate != null ? Number(gun.fire_rate) : null);
    const rl = (gun.reload_time != null ? Number(gun.reload_time) : null);
    const dpm = (dmg != null && fr) ? Math.round(dmg * fr) : (dmg != null && rl) ? Math.round(dmg * 60 / rl) : null;
    const out = { tankId: id, hasData: true, name: v.name, tier: v.tier || null,
      nation: v.nation || '', type: v.type || '',
      image: (v.images && (v.images.big || v.images.normal)) || blitzkitTankIconExe(id),
      hp: (dp.hp != null ? Number(dp.hp) : null),
      speed: (dp.speed_forward != null ? Number(dp.speed_forward) : null),
      damage: dmg, penetration: (shells.penetration != null ? Number(shells.penetration) : null),
      dpm, fireRate: fr, reload: rl,
      depression: (gun.move_down_arc != null ? Number(gun.move_down_arc) : null),
      elevation: (gun.move_up_arc != null ? Number(gun.move_up_arc) : null),
      aimTime: (gun.aim_time != null ? Number(gun.aim_time) : null),
      dispersion: (gun.dispersion != null ? Number(gun.dispersion) : null),
      viewRange: (turret.view_range != null ? Number(turret.view_range) : null),
      enginePower: (engine.power != null ? Number(engine.power) : null),
      weight: (dp.weight != null ? Number(dp.weight) : null),
      armorHull: armor.hull || null, armorTurret: armor.turret || null };
    tankProfileCache[id] = out;
    return out;
  } catch (e) { return p; }
}
let encycloInfoInFlight = null;
async function fetchEncyclopediaInfo() {
  const now = Date.now();
  const cur = store.encycloInfo || null;
  if (cur && cur.checkedAt && now - cur.checkedAt < 24 * 3600 * 1000) return cur;
  if (encycloInfoInFlight) return encycloInfoInFlight;
  encycloInfoInFlight = (async () => {
    try {
      const k = requireApiKey();
      if (!k.ok || !store.account) return cur;
      const body = await fetchJson('https://' + apiHost(store.account.region) + '/wotb/encyclopedia/info/?application_id=' + encodeURIComponent(k.key), 10000);
      const d = JSON.parse(body);
      const info = d && d.status === 'ok' && d.data ? d.data : null;
      if (!info || !info.game_version) return cur;
      const next = { gameVersion: info.game_version, tanksUpdatedAt: info.tanks_updated_at || null, checkedAt: now };
      if (cur && cur.gameVersion && next.gameVersion !== cur.gameVersion) store.tankMeta = {};
      store.encycloInfo = next; saveStore();
      return next;
    } catch (e) { return cur; } finally { encycloInfoInFlight = null; }
  })();
  return encycloInfoInFlight;
}
// ---------- График винрейта по дням (2.2.0, как веб 2.1.10.11) ----------
// По накопленным снимкам (store.snapshots — массив по дням): одна точка
// на день — прирост боёв/побед между соседними снимками. Точка ставится
// только если за день были бои (battles > 0). Меньше двух снимков —
// hasData false, рендерер честно пишет «пока нет данных».
function historyChartData() {
  const list = mySnapshots();
  const days = [];
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1], cur = list[i];
    const b = (cur.regularBattles || 0) - (prev.regularBattles || 0);
    if (b <= 0) continue;
    // 2.2.6: clamp — устаревший снимок / правка данных WG может дать
    // отрицательный прирост побед/урона (винрейт дня −50%) или побед
    // больше боёв (винрейт 200%). Побед не может быть больше боёв дня.
    const w = Math.min(Math.max(0, (cur.wins || 0) - (prev.wins || 0)), b);
    const dmg = Math.max(0, (cur.damageDealt || 0) - (prev.damageDealt || 0));
    days.push({ date: cur.date, battles: b, wins: w, winrate: +(100 * w / b).toFixed(2), avgDamage: Math.round(dmg / b) });
  }
  return { hasData: days.length > 0, days: days.slice(-30), snapshots: list.length };
}

// ---------- 2.2.6: подключение идей (discord/hotkeys/game-detect/ocr/quests/trend/compare/farm/trial) ----------
// Все модули — отдельные файлы в src-build/; здесь только wiring к store/IPC/UI.
// Discord: без Client ID — честный отказ, без падения. OCR: движок tesseract.js
// (локально, скриншот никуда не уходит). Game-detect: только список процессов.
let hotkeyStatus = null; // {ok, accelerator} | {ok:false, reason, message} — для настроек
let gameWatcher = null;
let ocrWorkerPromise = null; // ленивый tesseract worker (rus+eng)

function questData() {
  return { career: store.career, topTanks: store.topTanks, sessionBattles: store.sessionBattles, maxBattleDamage: store.maxBattleDamage };
}
function checkQuestsAndNotify() {
  try {
    const unlocked = store.settings.questsUnlocked || {};
    const fresh = Quests.newlyUnlocked(questData(), unlocked);
    if (!fresh.length) return;
    const all = Quests.evaluateQuests(questData(), unlocked);
    fresh.forEach((id) => { store.settings.questsUnlocked[id] = new Date().toISOString(); });
    saveStore();
    console.log('[quests] unlocked: ' + fresh.join(', '));
    if (store.settings.battlePopups !== false) {
      try {
        const titles = fresh.map((id) => { const q = all.find((x) => x.id === id); return q ? (q.icon + ' ' + q.title) : id; });
        const { Notification } = require('electron');
        if (Notification.isSupported()) new Notification({ title: '🏆 Новое достижение Blitz Stats', body: titles.join('\n') }).show();
      } catch (e) { /* уведомления — best effort */ }
    }
  } catch (e) { console.log('[quests] check failed: ' + (e && e.message)); }
}
function currentSessionTankName() {
  try {
    const sb = store.sessionBattles || [];
    for (let i = sb.length - 1; i >= 0; i--) if (sb[i] && sb[i].tank) return String(sb[i].tank);
    if (store.lastBattle && store.lastBattle.tank) return String(store.lastBattle.tank);
  } catch (e) {}
  return '';
}
const discordPresence = DiscordRPC.createDiscordPresence({
  log: (m) => { try { console.log(m); } catch (e) {} },
  getEnabled: () => !!store.settings.discordEnabled,
  getClientId: () => store.settings.discordClientId || '',
});
function updateDiscordPresence() {
  if (!store.settings.discordEnabled) return;
  try {
    const ses = sessionStats();
    discordPresence.update({ nickname: store.settings.nickname || (store.account && store.account.nickname) || '', tankName: currentSessionTankName(), session: ses, startedAt: store.session && store.session.startedAt });
  } catch (e) { /* Discord — best effort, не роняет broadcast */ }
}
async function restartDiscordPresence() {
  try { await discordPresence.stop(); } catch (e) {}
  try { await discordPresence.start(); } catch (e) {}
}
function applyWidgetHotkey() {
  try {
    const res = Hotkeys.registerHotkeys(globalShortcut, Hotkeys.defaultHotkeyDefs(store.settings, { toggleWidget: () => setWidgetMode(!widgetMode) }));
    hotkeyStatus = res['toggle-widget'] || null;
    if (hotkeyStatus && !hotkeyStatus.ok) console.log('[hotkeys] ' + (hotkeyStatus.message || hotkeyStatus.reason));
  } catch (e) { hotkeyStatus = { ok: false, reason: 'register-failed', message: String(e && e.message || e) }; }
}
function startGameWatcher() {
  if (gameWatcher) return;
  try {
    gameWatcher = GameDetect.createGameWatcher({
      pollMs: 5000,
      onLaunch: (ev) => {
        if (!store.settings.autoDetectGame) return;
        console.log('[game-detect] игра запущена: ' + (ev && ev.processName));
        if (store.settings.autoSessionOnGameLaunch) { try { const r = startTracking(); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
      },
      onExit: (ev) => {
        if (!store.settings.autoDetectGame) return;
        try {
          const ses = sessionStats();
          console.log('[game-detect] игра закрыта, длилась ' + (ev && ev.durationMin) + ' мин; сессия: ' + ses.battles + ' боёв');
          if (store.settings.battlePopups !== false) {
            const { Notification } = require('electron');
            if (Notification.isSupported()) new Notification({ title: 'Blitz Stats — итоги сессии', body: 'Игра закрыта (' + (ev && ev.durationMin) + ' мин). Сессия: ' + ses.battles + ' боёв, ' + (ses.winrate == null ? '—' : ses.winrate + '% WR') + ', ' + (ses.avgDamage == null ? '—' : ses.avgDamage + ' ср. урона') }).show();
          }
        } catch (e) {}
      },
      log: (m) => { try { console.log(m); } catch (e) {} },
    });
    gameWatcher.start();
  } catch (e) { console.log('[game-detect] watcher не запустился: ' + (e && e.message)); }
}
// OCR-движок (№2): tesseract.js, локально. Один worker на приложение,
// распознавание по ячейкам геометрии ростера (rectangle — без кропа картинки).
// 2.2.6: traineddata (rus/eng) лежат РЯДОМ с main.js (в asar — корень app.asar),
// поэтому langPath — локальный, без CDN, а cacheMethod 'none' — чтобы
// tesseract не писал кэш traineddata в CWD и не читал его оттуда.
// gzip:false — наши .traineddata обычные, не .gz (по умолчанию tesseract.js
// v7 ищет именно .gz и падает с ENOENT). errorHandler — чтобы ошибка
// загрузки OCR не роняла всё приложение через uncaughtException.
async function ocrEngine(imagePath, geometry) {
  const Tesseract = require('tesseract.js');
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => { const w = await Tesseract.createWorker(['rus', 'eng'], undefined, { langPath: __dirname, cacheMethod: 'none', gzip: false, errorHandler: (e) => { try { console.error('[ocr] worker error:', e); } catch (err) {} } }); return w; })().catch((e) => { ocrWorkerPromise = null; throw e; });
  }
  const worker = await ocrWorkerPromise;
  const names = [];
  for (const row of geometry) {
    for (const cell of [row.left, row.right]) {
      const r = await worker.recognize(imagePath, { rectangle: { left: cell.x, top: cell.y, width: cell.w, height: cell.h } });
      const line = String((r && r.data && r.data.text) || '').split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
      names.push(line);
    }
  }
  return { names };
}
function pngDimensions(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
  } catch (e) {}
  return null;
}
async function exactNicknameLookup(nick) {
  const k = requireApiKey(); if (!k.ok) return null;
  try {
    const body = await fetchJson('https://' + apiHost(store.settings.region || 'eu') + '/wotb/account/list/?application_id=' + encodeURIComponent(k.key) + '&search=' + encodeURIComponent(nick) + '&type=exact&limit=5', 10000);
    const d = JSON.parse(body);
    if (!d || d.status !== 'ok') return null;
    const list = (d.data || []).filter((p) => String(p.nickname || '').toLowerCase() === String(nick).toLowerCase());
    return list.length === 1 ? { account_id: list[0].account_id, nickname: list[0].nickname } : null;
  } catch (e) { return null; }
}
async function fetchScoutStats(ids) {
  const k = requireApiKey(); if (!k.ok) return {};
  try {
    const body = await fetchJson('https://' + apiHost(store.settings.region || 'eu') + '/wotb/account/info/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + ids.join(','), 12000);
    const d = JSON.parse(body);
    if (!d || d.status !== 'ok' || !d.data) return {};
    const out = {};
    ids.forEach((id) => {
      const info = d.data[id] || d.data[String(id)];
      const all = info && info.statistics && info.statistics.all;
      if (all && all.battles) out[id] = { battles: all.battles, winrate: +(100 * (all.wins || 0) / all.battles).toFixed(1), avgDamage: Math.round((all.damage_dealt || 0) / all.battles) };
    });
    return out;
  } catch (e) { return {}; }
}
// Скаут боя (№2): OCR -> точные совпадения (account/list type=exact) ->
// статистика доверенных (account/info). resolveNicknames модуля — синхронный,
// поэтому карта точных совпадений строится заранее (асинхронно).
async function scoutBattle(imagePath) {
  if (!imagePath || typeof imagePath !== 'string') return { ok: false, reason: 'no-image', message: 'Выбери скриншот экрана загрузки боя (PNG/JPG).' };
  const dims = pngDimensions(imagePath);
  const width = (dims && dims.width) || 1920, height = (dims && dims.height) || 1080;
  let ocrOut;
  try { ocrOut = await ocrEngine(imagePath, OcrScout.rosterGeometry(width, height, false)); }
  catch (e) { return { ok: false, reason: 'ocr-failed', message: 'OCR не смог прочитать скриншот: ' + (e && e.message || e) }; }
  const names = (ocrOut && ocrOut.names) || [];
  if (names.length < 14) return { ok: false, reason: 'bad-geometry', message: 'OCR вернул меньше 14 строк (' + names.length + ') — скриншот не похож на экран загрузки 7×7.' };
  const byLower = new Map();
  for (const raw of names) {
    const clean = OcrScout.cleanNickname(raw);
    if (!clean || byLower.has(clean.toLowerCase())) continue;
    const found = await exactNicknameLookup(clean);
    if (found) byLower.set(clean.toLowerCase(), found);
  }
  const resolved = OcrScout.resolveNicknames(names, (nick) => byLower.get(String(nick).toLowerCase()) || null);
  const trustedIds = resolved.filter((r) => r.status === 'trusted').map((r) => r.accountId);
  const statsById = trustedIds.length ? await fetchScoutStats(trustedIds) : {};
  const players = resolved.map((r) => {
    const st = (r.accountId != null && statsById[r.accountId]) || null;
    return { team: r.team, row: r.row, nickname: r.nickname, status: r.status, reason: r.reason || null, winrate: st ? st.winrate : null, avgDamage: st ? st.avgDamage : null, battles: st ? st.battles : null };
  });
  return { ok: true, players, strength: OcrScout.teamStrength(resolved, statsById), trustedCount: trustedIds.length, totalRows: 14 };
}
function perTankStats(tankId) {
  const t = (store.topTanks || []).find((x) => x && Number(x.tankId) === Number(tankId));
  if (!t) return null;
  return { battles: t.battles || 0, wins: t.wins || 0, damage_dealt: t.damageTotal || 0, survived_battles: t.survived || 0, xp: t.xp || 0 };
}
function tankNameMap() {
  const names = {};
  try { Object.keys(FALLBACK_TANK_META || {}).forEach((id) => { if (FALLBACK_TANK_META[id] && FALLBACK_TANK_META[id].name) names[id] = FALLBACK_TANK_META[id].name; }); } catch (e) {}
  (store.topTanks || []).forEach((t) => { if (t && t.tankId && t.name) names[String(t.tankId)] = t.name; });
  return names;
}
function farmState() {
  const perTank = (store.topTanks || []).map((t) => ({ tank_id: t.tankId, battles: t.battles || 0, xp: t.xp || 0, wins: t.wins || 0, damage_dealt: t.damageTotal || 0 }));
  return { note: Farm.FARM_NOTE, topByXp: Farm.rankFarmTanks(perTank, 20), credits: Farm.creditsPerBattle() };
}
function trialDeps() {
  return {
    getFingerprint: () => getServerFingerprint(),
    fetchImpl: globalThis.fetch,
    storage: {
      get: (k, def) => (store[k] != null ? store[k] : (def != null ? def : null)),
      set: (k, v) => { store[k] = v; saveStore(); },
    },
  };
}
function trialClientStatus() {
  try {
    const configured = hwidLicense.isTrialServerConfigured(TrialClient);
    const st = TrialClient.getStatus(trialDeps());
    return Object.assign({ configured }, st);
  } catch (e) {
    return { configured: false, state: 'NO_TRIAL', proAllowed: false, daysLeft: null, title: 'Пробный период не начат', subtitle: 'Начните бесплатный пробный период на 3 дня или купите Pro сразу.' };
  }
}
// 2.2.6 (D-M1-fix, R-PERF-01): ленивые модули (lazyRequire) бросают
// при ПЕРВОМ обращении, если файл битый, — а farmState() /
// Quests.evaluateQuests() вызываются внутри getState() на КАЖДОМ
// broadcast(). broadcast() — второй рубеж: он оборачивает getState()
// в try/catch (см. ниже), так что бросающий getState() пропустил бы
// лишь одно обновление UI, а не ронял бы broadcast. Эти обёртки —
// защита вглубь: при битом quests.js/farm.js состояние всё равно
// уходит рендереру (quests: [], farm без топа), а не теряется целиком,
// и защищены другие вызовы getState() вне broadcast() (например,
// в showUpdateCheckResult (:1783–1784), где getState() вызывается
// напрямую без try). Фолбэки — той же формы, что ждёт рендерер,
// с записью в консоль, а не молча.
function safeQuests() {
  try { return Quests.evaluateQuests(questData(), store.settings.questsUnlocked || {}); }
  catch (e) { try { console.error('[quests] evaluate failed, quests hidden: ' + ((e && e.message) || e)); } catch (e2) {} return []; }
}
function safeFarmState() {
  try { return farmState(); }
  catch (e) { try { console.error('[farm] farmState failed, farm hidden: ' + ((e && e.message) || e)); } catch (e2) {} return { note: '', topByXp: [], credits: null }; }
}
function safeTankCompareAttribution() {
  try { return TankCompare.ATTRIBUTION || ''; } catch (e) { return ''; }
}

function getState() {
  // 2.1.10: heal the daily base and take today's snapshot on load, even
  // without a fresh API call — otherwise «Сегодня» and the 7/30-day
  // periods have no starting point until the next refresh (same fix as
  // web 2.1.9.2/2.1.9.3). Both run at most once a day (valid base /
  // existing snapshot short-circuit), so getState stays cheap.
  // 2.2.4: автосброс сессии при смене игрового дня — до ensureDailyBase,
  // чтобы сброс не опирался на базу прошлого дня; обрезка старых
  // снимков/истории; рекорды из истории боёв.
  maybeResetSessionForGameDay();
  if (pruneOldData()) saveStore();
  applyBattleRecords();
  ensureDailyBase();
  if (store.career) {
    const todayStr = gameDayStr();
    const list = store.snapshots || [];
    if (!list.some((x) => x && x.date === todayStr)) { recordSnapshot(); saveStore(); }
  }
  maybeFetchServerSnapshots(); // 2.2.3: серверные снимки — фоном, не чаще раза в час
  return {
    version: APP_VERSION, schemaVersion: store.schemaVersion || 1, account: store.account || null, career: careerStats(), session: sessionStats(),
    sessionBattles: store.sessionBattles.slice(-30), topTanks: store.topTanks || [], achievements: store.achievements || null, percentiles: computePercentileView(), averagesMeta: store.averagesMeta || null,
    settings: { nickname: store.settings.nickname, region: store.settings.region, hasApiKey: !!store.settings.apiKey, keyStorage: (store.settings && store.settings.keyStorage) || 'plaintext', hasAiKey: !!((store.settings && store.settings.aiKey) || ''), keyDecryptFailed: !!keyDecryptFailed, theme: store.settings.theme || 'battle', refreshIntervalMs: refreshIntervalMs(), refreshIntervalLabel: refreshIntervalLabel(), accent: store.settings.accent || 'orange', uiStyle: store.settings.uiStyle || 'classic', colorScheme: store.settings.colorScheme || 'dark', colorblind: !!store.settings.colorblind, bgFxVariant: store.settings.bgFxVariant || 'off', animatedBg: !!store.settings.animatedBg, widgetSize: store.settings.widgetSize || 'medium', widgetOpacity: (typeof store.settings.widgetOpacity === 'number') ? store.settings.widgetOpacity : 0.92, widgetStatsOpacity: (typeof store.settings.widgetStatsOpacity === 'number') ? store.settings.widgetStatsOpacity : 1, widgetStats: (store.settings.widgetStats && typeof store.settings.widgetStats === 'object') ? store.settings.widgetStats : { winrate: true, damage: true, battles: true, survival: false }, widgetFontSize: store.settings.widgetFontSize || 'medium', widgetAccent: store.settings.widgetAccent || '', widgetBg: store.settings.widgetBg || 'dark', widgetShowSession: store.settings.widgetShowSession !== false, widgetShowTank: store.settings.widgetShowTank !== false, notifyAfterBattle: store.settings.notifyAfterBattle !== false, battlePopups: store.settings.battlePopups !== false, discordEnabled: !!store.settings.discordEnabled, discordClientId: store.settings.discordClientId || '', widgetHotkey: store.settings.widgetHotkey || 'CommandOrControl+Shift+B', autoDetectGame: store.settings.autoDetectGame !== false, autoSessionOnGameLaunch: store.settings.autoSessionOnGameLaunch !== false, speechEnabled: !!store.settings.speechEnabled, speechRate: (typeof store.settings.speechRate === 'number') ? store.settings.speechRate : 1, confetti: store.settings.confetti !== false, soundTheme: store.settings.soundTheme || 'off',
      widgetScale: clampWidgetScale(store.settings.widgetScale), widgetLocked: store.settings.widgetLocked === true, widgetRows: normalizeWidgetRows(store.settings.widgetRows), widgetIcons: store.settings.widgetIcons === true, widgetTiltFree: store.settings.widgetTiltFree === true, widgetOnboarded: store.settings.widgetOnboarded === true, widgetAutoPhase: store.settings.widgetAutoPhase === true, widgetDisplay: store.settings.widgetDisplay || '', widgetContentProtection: store.settings.widgetContentProtection === true, widgetDocked: store.settings.widgetDocked === true, autostart: store.settings.autostart === true, closeBehavior: store.settings.closeBehavior || 'tray',
      errorReporting: store.settings.errorReporting !== false,
      widgetDisplays: (() => { try { return screen.getAllDisplays().map((d) => ({ id: String(d.id), label: d.label || ('Монитор ' + d.id), bounds: d.bounds, workArea: d.workArea })); } catch (e) { return []; } })() },
    mode: store.mode, period: store.period, widgetView: store.widgetView, muted: store.muted,
    lastFetchAt: store.lastFetchAt, lastUpdateCheckAt: store.lastUpdateCheckAt || null,
    lastUpdateCheckMessage: store.lastUpdateCheckMessage || '', goals: store.goals, updateAvailable: store.updateAvailable,
    updateChecked: updateCheckedThisSession, // 2.2.3: была ли успешная проверка обновлений в этой сессии
    diagnostics: diagStateForUi(), // 2.2.6: самодиагностика — худший статус, проверки, история
    errorReporting: { enabled: diagReportingEnabled(), endpointSet: diagEndpointSet(), queued: diagQueue().size() },
    portable: isPortable(), updateDownloaded,
    updateStep: store.updateStep || 'idle', updateStepDetail: store.updateStepDetail || '', // 2.2.6 (13b): честный шаг OTA для UI
    license: licenseState(),
    activationMsg: store.activationMsg || null,
    tracking: store.tracking ? (trackingView || { startedAt: store.tracking.startedAt, nickname: store.tracking.nickname, rows: [], total: { battles: 0, wins: 0, damage: 0, winrate: null, stats: { battles: 0, wins: 0, damage: 0 } }, hasBattles: false, updatedAt: null, fieldsV2: !!store.tracking.fieldsV2 }) : null,
    trackingColumns: store.trackingColumns || DEFAULT_TRACKING_COLUMNS,
    // 2.2.0: «Сессия по танкам» — то же отслеживание, в форме как на сайте
    // (rows/total/hasBattles/updatedAt), плюс ошибка загрузки для превью
    // экспорта и график винрейта по дням из снимков.
    sessionTanks: store.tracking ? (trackingView ? { startedAt: trackingView.startedAt, nickname: trackingView.nickname, rows: trackingView.rows, total: Object.assign({}, trackingView.total, { avgDamage: trackingView.total.battles ? Math.round(trackingView.total.damage / trackingView.total.battles) : null }), hasBattles: trackingView.hasBattles, updatedAt: trackingView.updatedAt } : { startedAt: store.tracking.startedAt, nickname: store.tracking.nickname, rows: [], total: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null }, hasBattles: false, updatedAt: null }) : null,
    sessionTanksError: sessionTanksError,
    historyChart: historyChartData(),
    topTanksError: topTanksError,
    topTanksAttempted: topTanksAttempted,
    vehicles: vehiclesView,
    vehiclesError: vehiclesError,
    storeRestoredFromBak: storeRestoredFromBak,
    dynamics: computeDynamics(),
    lastApiError: store.lastApiError || null,
    refreshRetryAt: store.refreshRetryAt || null,
    refreshRetryAttempt: store.refreshRetryAttempt || 0,
    lastRefreshCycleMs: lastRefreshCycleMs,
    // 2.2.6 (D-M1, п.102/103; исправлено D-M1-fix): офлайн-состояние WG и последняя ошибка.
    // lastGoodDataAt — epoch ms последнего успешного замера WG (null —
    // ни разу); offline — true, пока WG недоступен; lastError — null,
    // если ошибок не было (kind/messageRu — из classifyError, через
    // recordApiError: newKind/messageRu в store.lastApiError; at — epoch ms).
    lastGoodDataAt: store.lastGoodDataAt || null,
    offline: wgOffline,
    lastError: store.lastApiError ? { kind: apiErrorNewKind(store.lastApiError), messageRu: store.lastApiError.messageRu || store.lastApiError.message || '', at: store.lastApiError.at ? Date.parse(store.lastApiError.at) : null } : null,
    // 2.2.6 (D-M1, п.283): исход последней проверки обновлений:
    // state 'idle'|'checking'|'no-update'|'update-available'|'failed',
    // detail — русское пояснение/причина, checkedAt — ISO последней
    // попытки проверки (null — не проверялось в этой сессии).
    updateCheck: { state: updateCheckState.state, detail: updateCheckState.detail, checkedAt: updateCheckState.checkedAt },
    updateDownloadAttempt: updateDownloadAttempt, // 2.2.6 (D-M1, R-OTA-05): текущая попытка скачивания 1–3 (0 — не скачивается)
    snapshotGap: computeSnapshotGap(), // 2.2.6 (D-M1, R-WG-03(1)): пропуск между снимками {from, to, daysMissing} (даты 'YYYY-MM-DD'), null — пропусков нет
    autoRefreshPausedUntil: autoRefreshPausedUntil || null,
    lastBattleTime: store.lastBattleTime || null,
    lastRefreshSkipped: !!store.lastRefreshSkipped,
    storeSaveError: lastSaveError,
    updateInstallFailed: !!store.updateInstallFailed,
    lastUpdaterError: store.lastUpdaterError || null,
    updaterLogPath,
    errorLogPath,
    aiAnalysis: store.aiAnalysis || null,
    aiAnalysisError: store.aiAnalysisError || null,
    aiSessionAnalysis: store.aiSessionAnalysis || null,
    aiSessionError: store.aiSessionError || null,
    aiAccountAnalysis: store.aiAccountAnalysis || null,
    aiAccountError: store.aiAccountError || null,
    aiSettings: { provider: (store.settings && store.settings.aiProvider) || 'pollinations', hasKey: !!((store.settings && store.settings.aiKey) || ''), enabled: (store.settings && store.settings.aiEnabled) !== false, hasGeminiKey: !!((store.settings && store.settings.geminiKey) || ''), ollama: !!(store.settings && store.settings.ollama), betaChannel: !!(store.settings && store.settings.betaChannel) },
    widgetSize: (store.settings && store.settings.widgetSize) || 'medium',
    widgetOpacity: (store.settings && typeof store.settings.widgetOpacity === 'number') ? store.settings.widgetOpacity : 0.92,
    duo: store.duo ? (duoView || { startedAt: store.duo.startedAt, partnerInfo: store.duo.partner, me: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null }, partner: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null }, total: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null }, hasBattles: false, updatedAt: null }) : null,
    battleHistory: (store.battleHistory || []).slice(-30),
    // 2.2.5: Recent Performance, произвольный период, свежесть
    // энциклопедии и взводные победы (медаль jointVictory, п.57).
    recentPerf: computeRecentPerf(store.recentN || 100),
    recentN: RECENT_OPTIONS.includes(store.recentN) ? store.recentN : 100,
    customPeriod: store.customPeriod || null,
    encyclo: store.encycloInfo || null,
    platoonWins: (() => { try { const list = (store.achievements && store.achievements.list) || []; const it = list.find((x) => x && x.id === 'jointVictory'); return it ? it.count : null; } catch (e) { return null; } })(),
    lastBattle: store.lastBattle || null,
    dailyGoals: store.dailyGoals || { targetBattles: 0, targetWinrate: 0 },
    dailyProgress: dailyProgress(),
    wgAuth: wgAuthState(),
    recentNicks: (store.recentNicks || []).slice(0, 5),
    whatsNew: whatsNewState(),
    // 2.2.5 (P1): вкладка «Прогресс», вотчлист, клан, медали, AI-коуч, реплеи.
    progress: computeProgressView(),
    watchlist: Array.isArray(store.watchlist) ? store.watchlist : [],
    watchlistView: watchlistView || { entries: [], updatedAt: null },
    clan: store.clanStats || null,
    medalsFull: store.medalsFull || null,
    aiCoach: store.aiCoach || null,
    replay: replayView(),
    hasGeminiKey: !!((store.settings && store.settings.geminiKey) || ''),
    ollama: !!(store.settings && store.settings.ollama),
    betaChannel: !!(store.settings && store.settings.betaChannel),
    streamerUrl: P1Features.streamerEmbedUrl('https://blitz-stats.pages.dev/', {}),
    slogan: P1Features.SLOGAN,
    lestaNote: P1Features.LESTA_NOTE,
    widgetMode,
    quests: safeQuests(),
    trend: Trend.computeTrend({ snapshots: store.snapshots, sessionBattles: store.sessionBattles }),
    farm: safeFarmState(),
    trialClient: trialClientStatus(),
    discord: discordPresence.status(),
    hotkeyStatus: hotkeyStatus
  };
}
let broadcastCount = 0; // 2.2.3: счётчик рассылок состояния (диагностика производительности)
function broadcast() {
  broadcastCount++;
  // 2.2.6 (D-M1-fix, R-PERF-01): getState() без try здесь ронял бы
  // весь broadcast (а внутри refreshStats — маскировался бы под ошибку
  // API). Ленивые места внутри getState() уже обёрнуты (safeQuests /
  // safeFarmState), это — второй рубеж: UI просто не обновляется раз,
  // а не умирает.
  let s;
  try { s = getState(); } catch (e) { try { console.error('[broadcast] getState failed: ' + ((e && e.message) || e)); } catch (e2) {} return; }
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('state', s); if (widgetWin && !widgetWin.isDestroyed() && widgetWin.isVisible()) widgetWin.webContents.send('state', s); refreshTrayMenu(); try { updateDiscordPresence(); } catch (e) {} try { checkQuestsAndNotify(); } catch (e) {} }

// 2.1.11.1 (п.163): глобальный лимитер WG API — не больше 10 запросов
// в любую секунду (rolling window, все регионы api.wotblitz.*).
// Тот же гейт, что в web-blitz.js: без него пачки энциклопедии/
// достижений давали до 14 запросов в секунду (поймано тестом stream4 163).
const WG_REQ_TIMES = [];
const WG_MAX_PER_SEC = 10;
let WG_LAST_START = 0; // 2.1.11.1: минимум 100 мс между стартами (см. web).
function isWgUrl(url) { return String(url).indexOf('api.wotblitz.') !== -1; }
async function wgRateGate() {
  for (;;) {
    const now = Date.now();
    while (WG_REQ_TIMES.length && WG_REQ_TIMES[0] <= now - 1000) WG_REQ_TIMES.shift();
    if (WG_REQ_TIMES.length >= WG_MAX_PER_SEC) {
      const waitMs = WG_REQ_TIMES[0] + 1000 - Date.now() + 1;
      await new Promise((r) => setTimeout(r, waitMs > 0 ? waitMs : 1));
      continue;
    }
    const gapMs = WG_LAST_START + 110 - now; // 2.1.11.2 (п.163): 110 мс — запас под лаг диспетчеризации, см. web-blitz.js
    if (gapMs > 0) { await new Promise((r) => setTimeout(r, gapMs)); continue; }
    WG_REQ_TIMES.push(Date.now()); WG_LAST_START = Date.now(); return;
  }
}
async function fetchJson(url, timeoutMs, _depth) {
  const depth = _depth || 0; // 2.2.6: предел глубины редиректов — петля редиректов раньше крутилась бы до таймаута каждого хопа
  if (isWgUrl(url)) await wgRateGate();
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { headers: { 'User-Agent': 'BlitzStats/' + APP_VERSION } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (depth >= 5) { reject(new Error('too many redirects (>' + 5 + ')')); return; }
        // 2.2.6: относительный Location резолвится против текущего URL —
        // раньше он шёл в lib.get как есть, и http.get бросал синхронное
        // исключение ВНЕ executor'а промиса (в колбэке ответа) — это
        // uncaughtException, а не reject, т.е. падение всего приложения.
        let next;
        try { next = new URL(res.headers.location, url).toString(); } catch (e) { reject(new Error('bad redirect location: ' + res.headers.location)); return; }
        fetchJson(next, timeoutMs, depth + 1).then(resolve, reject); return;
      }
      if (res.statusCode !== 200) {
        // 2.2.6 (D-M1, R-WG-02): Retry-After (секунды или HTTP-дата)
        // цепляется к ошибке — scheduleStatsRetry его учтёт (мин. 1 с).
        const err = new Error('HTTP ' + res.statusCode);
        err.statusCode = res.statusCode;
        const ra = res.headers && res.headers['retry-after'];
        if (ra != null) {
          const secs = Number(ra);
          if (Number.isFinite(secs)) err.retryAfterMs = Math.max(1000, secs * 1000);
          else { const d = Date.parse(String(ra)); if (Number.isFinite(d)) err.retryAfterMs = Math.max(1000, d - Date.now()); }
        }
        reject(err); return;
      }
      let body = ''; res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 5 * 1024 * 1024) req.destroy(new Error('too large')); });
      res.on('end', () => resolve(body));
    });
    req.setTimeout(timeoutMs || 12000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// POST with application/x-www-form-urlencoded body (WG auth/logout and
// auth/prolongate are POST methods; a GET with query params is ignored by
// WG for them — the 2.1.7 GET logout never reached the server).
function postForm(url, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    const lib = String(url).startsWith('https') ? https : http;
    const data = new URLSearchParams(params).toString();
    const u = new URL(url);
    const req = lib.request({ method: 'POST', hostname: u.hostname, port: u.port || (String(url).startsWith('https') ? 443 : 80), path: u.pathname + u.search, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(data), 'User-Agent': 'BlitzStats/' + APP_VERSION } }, (res) => {
      if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); return; }
      let body = ''; res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 1024 * 1024) req.destroy(new Error('too large')); });
      res.on('end', () => resolve(body));
    });
    req.setTimeout(timeoutMs || 12000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(data); req.end();
  });
}

// ---------- Wargaming search: players, clans, account stats ----------
function requireApiKey() {
  const k = (store.settings.apiKey || '').trim();
  if (!k) return { ok: false, reason: 'no-key', message: 'Введите ключ Wargaming API — без него поиск и статистика недоступны. Ключ вводится один раз в настройках и хранится только на этом ПК.' };
  return { ok: true, key: k };
}
async function searchPlayers(nickname, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  const q = String(nickname || '').trim();
  if (q.length < 2) return { ok: false, reason: 'bad-query', message: 'Введите минимум 2 символа ника.' };
  try {
    const body = await fetchJson('https://' + apiHost(region) + '/wotb/account/list/?application_id=' + encodeURIComponent(k.key) + '&search=' + encodeURIComponent(q) + '&type=startswith&limit=20', 10000);
    const d = JSON.parse(body);
    if (d.status !== 'ok') return { ok: false, reason: 'api-error', message: 'Ошибка API: ' + (d.error ? d.error.message : 'неизвестная ошибка') };
    return { ok: true, players: (d.data || []).map((pl) => ({ account_id: pl.account_id, nickname: pl.nickname })) };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось выполнить поиск: ' + (e.message || 'ошибка сети') }; }
}
async function searchClans(query, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  const q = String(query || '').trim();
  if (q.length < 2) return { ok: false, reason: 'bad-query', message: 'Введите минимум 2 символа названия или тега клана.' };
  try {
    const body = await fetchJson('https://' + apiHost(region) + '/wotb/clans/list/?application_id=' + encodeURIComponent(k.key) + '&search=' + encodeURIComponent(q) + '&fields=clan_id,name,tag,members_count&limit=20', 10000);
    const d = JSON.parse(body);
    if (d.status !== 'ok') return { ok: false, reason: 'api-error', message: 'Ошибка API: ' + (d.error ? d.error.message : 'неизвестная ошибка') };
    return { ok: true, clans: (d.data || []).map((cl) => ({ clan_id: cl.clan_id, name: cl.name, tag: cl.tag, members_count: cl.members_count })) };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось выполнить поиск клана: ' + (e.message || 'ошибка сети') }; }
}
async function clanMembers(clanId, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  try {
    // 2.1.8: `members` is an EXTRA field of clans/info — it is returned
    // only with extra=members. 2.1.7 asked fields=members without the
    // extra, so WG returned no members at all and the «Игроки» button
    // showed an empty list. No `fields` here: one clan is a small payload.
    const body = await fetchJson('https://' + apiHost(region) + '/wotb/clans/info/?application_id=' + encodeURIComponent(k.key) + '&clan_id=' + encodeURIComponent(clanId) + '&extra=members', 10000);
    const d = JSON.parse(body);
    if (d.status !== 'ok' || !d.data || !d.data[clanId]) return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'клан') };
    const members = d.data[clanId].members;
    if (members == null) return { ok: false, reason: 'api-error', message: 'Клан не вернул состав — попробуйте ещё раз.' };
    const arr = Array.isArray(members) ? members : Object.values(members);
    const list = arr.map((m) => ({ account_id: m.account_id, nickname: m.account_name, role: m.role })).sort((a, b) => (a.nickname || '').localeCompare(b.nickname || ''));
    return { ok: true, members: list };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить игроков клана: ' + (e.message || 'ошибка сети') }; }
}
// 2.2.5 (п.10/12/13): лига рейтинговых боёв из mm_rating.
// Шкала лиг Blitz: Bronze <2000, Silver 2000–2999, Gold 3000–3999,
// Platinum 4000–4999, Diamond ≥5000. mm_rating null — null: это
// «межсезонье» (вне сезона API поле не отдаёт). Прогресс калибровки
// API не публикует — не вычисляется и не показывается.
function ratedLeague(mm) {
  const v = Number(mm);
  if (mm == null || !isFinite(v)) return null;
  if (v < 2000) return 'Bronze';
  if (v < 3000) return 'Silver';
  if (v < 4000) return 'Gold';
  if (v < 5000) return 'Platinum';
  return 'Diamond';
}
const RATED_LEAGUE_RU = { Bronze: 'Бронза', Silver: 'Серебро', Gold: 'Золото', Platinum: 'Платина', Diamond: 'Алмаз' };
function buildCareer(id, info) {
  const all = (info.statistics && info.statistics.all) || {};
  const rating = (info.statistics && info.statistics.rating) || {};
  const b = all.battles || 0;
  return {
    nickname: info.nickname, accountId: id,
    totalBattles: b + (rating.battles || 0), regularBattles: b,
    ratedBattles: rating.battles || 0, ratedWins: rating.wins || 0, tournamentBattles: null, // 2.2.4: турниры API не публикует — честно null («не публикуется»), а не 0
    // Rated winrate / avg damage ARE published by the API (statistics.rating
    // has wins, battles AND damage_dealt) — 2.1.7 wrongly showed dashes.
    // mm_rating is the matchmaking rating number; league/division names are
    // NOT published, so they are never shown.
    ratedWinrate: rating.battles ? +(100 * (rating.wins || 0) / rating.battles).toFixed(2) : null,
    ratedAvgDamage: (rating.battles && rating.damage_dealt) ? Math.round(rating.damage_dealt / rating.battles) : null,
    ratedLosses: rating.losses || 0, ratedDamageDealt: rating.damage_dealt || 0,
    ratedMmRating: (rating.mm_rating == null ? null : rating.mm_rating),
    ratedLeague: ratedLeague(rating.mm_rating),
    wins: all.wins || 0, losses: all.losses || 0,
    winrate: b ? +(100 * (all.wins || 0) / b).toFixed(2) : null,
    avgDamage: b ? Math.round((all.damage_dealt || 0) / b) : null,
    avgXp: b ? Math.round((all.xp || 0) / b) : null,
    // Total battle lifetime (seconds) lives in the PRIVATE section
    // (private.battle_life_time, needs access_token — WG OpenID path only).
    // It is NOT a top-level account/info field: requesting it in `fields`
    // broke all of 2.1.7 (INVALID_FIELDS). Read it defensively wherever WG
    // puts it; null when absent (the UI shows '—').
    battleTime: (info.private && info.private.battle_life_time) || info.battle_life_time || null,
    avgBattleTime: (((info.private && info.private.battle_life_time) || info.battle_life_time) && b) ? Math.round(((info.private && info.private.battle_life_time) || info.battle_life_time) / b) : null,
    // updated_at (unix seconds) is when WG last refreshed this account's
    // data on its side — the honest "freshness" signal for the UI. Null
    // when the API does not return it.
    updatedAt: info.updated_at ? info.updated_at * 1000 : null,
    lastBattleTime: info.last_battle_time ? info.last_battle_time * 1000 : null, // 2.2.4: время последнего боя — для лёгкого предзапроса в refreshStats
    hitRate: all.shots ? +(100 * (all.hits || 0) / all.shots).toFixed(2) : null,
    survival: all.survived_battles ? +(100 * all.survived_battles / b).toFixed(2) : null,
    avgSpotted: b ? +((all.spotted || 0) / b).toFixed(2) : null,
    damageDealt: all.damage_dealt || 0, damageReceived: all.damage_received || 0,
    damageRatio: all.damage_received ? +((all.damage_dealt || 0) / all.damage_received).toFixed(2) : null,
    destructionRatio: (b - (all.survived_battles || 0)) > 0 ? +((all.frags || 0) / (b - (all.survived_battles || 0))).toFixed(2) : null, frags: all.frags || 0, deaths: b - (all.survived_battles || 0),
    xp: all.xp || 0, // 2.2.3: суммарный опыт — для дельты опыта во всплывающем окне после боя
    fragsPerBattle: b ? +((all.frags || 0) / b).toFixed(2) : null,
    recordDamage: null, recordFrags: null, recordXp: null, // 2.2.4: API рекорды за бой не публикует — реальные значения ставит applyBattleRecords() из истории боёв
    wins365: null, battles365: null, winrate365: null,
    sourceLabel: 'Живые данные Wargaming API'
  };
}
// ---------- 2.2.4: рекорды за бой — из истории боёв ----------
// API Wargaming рекорды за бой НЕ публикует (recordDamage/recordFrags/
// recordXp в buildCareer всегда null), а maxBattleDamage обновлялся
// только при ровно 1 бое за цикл опроса. Теперь рекорды считаются из
// battleHistory: берутся только записи об ОДНОМ бое (battles === 1 —
// у агрегата «k боёв» урон/фраги/опыт одного боя неизвестны, и
// приписывать ему суммарные цифры — враньё). Фраги/опыт одиночного
// боя refreshStats теперь пишет в запись истории из дельт карьеры;
// ручные записи дают null — честно. maxBattleDamage — максимум урона
// одиночного боя из той же истории (авто + вручную записанные).
// Агрегат k > 1 рекорд дать не может: максимум, что из него известно,
// — средний урон, а не рекорд.
function computeBattleRecords() {
  let dmg = null, frags = null, xp = null;
  for (const e of (store.battleHistory || [])) {
    if (!e || (e.battles || 0) !== 1) continue;
    if (e.damage != null && (dmg == null || e.damage > dmg)) dmg = e.damage;
    if (e.frags != null && (frags == null || e.frags > frags)) frags = e.frags;
    if (e.xp != null && (xp == null || e.xp > xp)) xp = e.xp;
  }
  if (store.maxBattleDamage) dmg = Math.max(dmg || 0, store.maxBattleDamage);
  return { recordDamage: dmg, recordFrags: frags, recordXp: xp };
}

// ---------- Конфетти (canvas-confetti 1.9.3, ISC, вендорный renderer/confetti.js) ----------
// Main-процесс: дедупликация по ключу в store.celebrated (переживает перезапуск),
// залп — в рендерере по IPC 'blitz-celebrate' (там DOM + библиотека).
// reduced-motion проверяет рендерер перед залпом (у main нет DOM).
// Канон: github-ops13/animations/shared/celebrate.js.
function sendCelebrationToRenderer(detail) {
  try { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('blitz-celebrate', detail); } catch (e) {}
}
function queueCelebration(kind, key, label) {
  try {
    if (Celebrate.CELEBRATION_KINDS.indexOf(kind) < 0) return { ok: false, reason: 'bad-kind' };
    // 2.2.5: настройка «Конфетти» (по умолчанию вкл). Выключенное конфетти
    // не мешает статистике: событие не claim'ится, тост/уведомление — как обычно.
    if (store.settings && store.settings.confetti === false) return { ok: false, reason: 'disabled' };
    if (!store.celebrated || typeof store.celebrated !== 'object') store.celebrated = {};
    if (!Celebrate.claimCelebration(store.celebrated, kind, key)) return { ok: false, reason: 'duplicate' };
    saveStore();
    sendCelebrationToRenderer({ kind, key: String(key), label: label || '', bursts: Celebrate.burstsFor(kind), colors: Celebrate.BLITZ_CONFETTI_COLORS.slice() });
    return { ok: true, reason: 'fired' };
  } catch (e) { return { ok: false, reason: 'error' }; }
}
// 2.2.6: текущее значение цели — по ЕЁ метрике (как goalCurrent в
// рендерере с 2.2.3). Раньше main сравнивал ВСЕ цели со средним уроном
// карьеры (g.current нигде не ставится): цель «Винрейт 65%» праздновалась
// сразу при создании (1841 >= 65) и больше никогда, а цель «Бои 40 000»
// не праздновалась вообще (1841 < 40000). Явный g.current (импорт) —
// приоритет, как раньше.
function goalCurrentValue(g, c) {
  if (!c) return null;
  if (g && g.current != null) return Number(g.current);
  const m = (g && g.metric) || 'avgDamage';
  if (m === 'winrate') return c.winrate;
  if (m === 'survival') return c.survival;
  if (m === 'accuracy') return c.hitRate;
  if (m === 'battles') return c.totalBattles;
  return c.avgDamage;
}
// Цели: какие закрыты прямо сейчас (current — по метрике цели, см. выше).
function checkGoalCelebrations() {
  if (!store.career) return;
  (store.goals || []).forEach((g) => {
    if (!g || !g.id || !(g.target > 0)) return;
    const cur = goalCurrentValue(g, store.career);
    if (Number.isFinite(cur) && cur >= Number(g.target)) queueCelebration('goal', 'goal:' + g.id, g.title || 'Цель');
  });
}
// Мастер: записать живой знак и отпраздновать ТОЛЬКО апгрейд 1–3 -> 4.
// Впервые увиденный Мастер — не событие (неизвестно, когда знак получен).
// 2.2.6: v === 0 — тоже валидное значение, а не «нет данных»: единственный
// вызов — из fetchTopTanks ПОСЛЕ успешного ответа tanks/stats, поэтому
// явный 0 из API СБРАСЫВАЕТ закэшированный знак (раньше кэш обновлялся
// только при v > 0, и устаревший Мастер переживал сбросы API). На
// неудачных/пустых ответах noteMastery вообще не вызывается —
// сброс по ошибке сети невозможен.
function noteMastery(tankId, m, name) {
  const id = Number(tankId), v = Number(m);
  if (!Number.isFinite(id) || !Number.isFinite(v) || v < 0 || v > 4) return;
  if (!store.masteryByTank || typeof store.masteryByTank !== 'object') store.masteryByTank = {};
  const prev = store.masteryByTank[id];
  if (!prev || prev.m !== v) store.masteryByTank[id] = { m: v, at: new Date().toISOString() };
  if (v === 4 && prev && Number(prev.m) > 0 && Number(prev.m) < 4) queueCelebration('master', 'tank:' + id, name || ('Танк ' + id));
}
function applyBattleRecords() {
  const c = store.career;
  if (!c) return;
  const r = computeBattleRecords();
  if (r.recordDamage != null) c.recordDamage = Math.max(c.recordDamage || 0, r.recordDamage);
  if (r.recordFrags != null) c.recordFrags = Math.max(c.recordFrags || 0, r.recordFrags);
  if (r.recordXp != null) c.recordXp = Math.max(c.recordXp || 0, r.recordXp);
}
async function fetchTopTanks(account, key, genOpt) {
  // 2.2.6 RACE: параллельные загрузки топа (ручная «↻» + автообновление /
  // смена аккаунта) делили общий флаг topTanksLastError и писали в
  // store.topTanks без порядка: медленный старый ответ затирал свежий
  // список, ошибка старого вызова отравляла свежий успех, а noteMastery
  // откатывал кэш знаков. Поколение (generation): каждый вызов получает
  // номер; применяют результат и пишут флаг/кэш только если вызов всё
  // ещё новейший. genOpt — номер от вызывающего (reloadTopTanks /
  // selectAccount / linkWgAccount), иначе fetchTopTanks берёт новый сам.
  const gen = (genOpt != null ? genOpt : ++topTanksGen);
  topTanksAttempted = true;
  if (gen === topTanksGen) topTanksLastError = null; // 2.2.6: сброс перед каждой загрузкой
  try {
    // NOTE: the Blitz per-tank endpoint is /wotb/tanks/stats/ — NOT
    // /wotb/account/tanks/ (that is the PC WoT method; Blitz answers it
    // with 404 METHOD_NOT_FOUND, which used to make top tanks always empty).
    const body = await fetchJson('https://' + apiHost(account.region) + '/wotb/tanks/stats/?application_id=' + encodeURIComponent(key) + '&account_id=' + account.account_id + '&fields=tank_id,mark_of_mastery,all.battles,all.wins,all.damage_dealt,all.spotted,all.frags,all.dropped_capture_points,all.survived_battles,all.xp,all.shots,all.hits', 12000);
    const d = JSON.parse(body);
    // 2.2.6: ответ WG со status !== 'ok' (INVALID_FIELDS, лимит запросов,
    // неверный ключ) — это ОШИБКА, а не «у аккаунта нет танков»: без этой
    // проверки d.data пуст и список молча возвращался пустым, а UI
    // показывал «боёв на танках нет» при живых боях в карьере
    // (сайт проверяет статус с 2.1.8.5, здесь проверки не было).
    if (!d || d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'статистика танков'));
    const raw = (d.data && d.data[account.account_id]) || [];
    // 2.1.9: tanks/stats sometimes returns null entries or entries
    // without tank_id (see web 2.1.8.3 — the sort below used to throw on
    // a null entry and the whole top list silently came back empty).
    // Filter them out before any work on the list.
    const list = (Array.isArray(raw) ? raw : []).filter((x) => x && x.tank_id != null);
    // 2.1.8: entries carry `all`, not `statistics` (same INVALID_FIELDS bug
    // as tracking — the old shape made tanks/stats fail and top tanks empty).
    list.sort((a, b) => (((b.all || b.statistics) || {}).battles || 0) - (((a.all || a.statistics) || {}).battles || 0));
    const top = list.slice(0, 6);
    if (!top.length) return [];
    // 2.1.9: names/nation/class via fetchTankMeta (shared with tracking
    // and the Vehicles tab): fallback table for tanks the WG encyclopedia
    // does not know (e.g. 7169 = IS-7), retry chain for silently dropped
    // ids, and an honest 'Неизвестный танк' label when meta truly does
    // not exist — the tank must NOT disappear from the list.
    const names = await fetchTankMeta(account, key, top.map((x) => x.tank_id));
    // 2.2.4: знаки из второго источника (tanks/achievements) — максимум
    // с mark_of_mastery (см. web 2.1.10.20/2.1.10.21): tanks/stats иногда
    // даёт 0 при живом знаке в игре. Контроль: E 75 — «Мастер».
    const masteryMap = await fetchTankMasteryMap(account, key);
    // 2.2.6: e75stats — mark_of_mastery E 75 из tanks/stats, в диагностику знаков.
    try { const e75t = top.find((x) => Number(x.tank_id) === 9745); if (store.lastMasteryDiag) store.lastMasteryDiag.e75stats = e75t ? (Number(e75t.mark_of_mastery) || 0) : null; } catch (e) { /* ignore */ }
    // 2.2.6 RACE: устаревший ответ не мапит в список (иначе noteMastery
    // внутри map откатил бы кэш знаков к старым значениям) — вызывающий
    // по своему поколению тоже отбросит результат.
    if (gen !== topTanksGen) return [];
    const isOwnAccount = store.account && Number(account.account_id) === Number(store.account.account_id);
    return top.map((x) => { const st = (x.all || x.statistics) || {}; const m = names[String(x.tank_id)] || {}; const mastery = Math.min(4, Math.max(0, Math.max(Number(x.mark_of_mastery) || 0, masteryMap[x.tank_id] || 0))); if (isOwnAccount) noteMastery(x.tank_id, mastery, m.name || 'Неизвестный танк'); return { tankId: Number(x.tank_id), name: m.name || 'Неизвестный танк', unknown: !m.name, tier: m.tier || '', nation: m.nation || '', type: m.type || '', image: m.image || '', imageLarge: m.imageLarge || '', battles: st.battles || 0, winrate: st.battles ? +(100 * (st.wins || 0) / st.battles).toFixed(2) : null, avgDamage: st.battles && st.damage_dealt ? Math.round(st.damage_dealt / st.battles) : null, mastery, masteryVer: APP_VERSION, damageTotal: st.damage_dealt || 0, wins: st.wins || 0, spotted: st.spotted || 0, frags: st.frags || 0, droppedCapture: st.dropped_capture_points || 0, survived: st.survived_battles || 0, xp: st.xp || 0, shots: st.shots || 0, hits: st.hits || 0 }; });
  } catch (e) { if (gen === topTanksGen) topTanksLastError = e.message || 'ошибка сети'; return []; }
}
// 2.2.0: перезагрузка топ танков из UI (кнопка «↻» в пустом состоянии /
// при ошибке) — fetchTopTanks глотает ошибки сам, поэтому честная ошибка
// здесь — только когда нет аккаунта/ключа; пустой список после повтора
// означает «у аккаунта нет боёв на танках», а не сбой.
let topTanksError = null;
let topTanksLastError = null; // 2.2.6: ошибка ПОСЛЕДНЕЙ загрузки топа (fetchTopTanks глотает ошибки сам и возвращает [] — без этого флага reloadTopTanks не отличил бы сбой сети от «нет боёв» и затирал хороший список пустым)
let topTanksAttempted = false; // 2.2.6: fetchTopTanks вызывался хоть раз (ручная или auto-загрузка)
let topTanksGen = 0; // 2.2.6 RACE: поколение загрузки топа — результат применяет только новейший вызов, устаревшие отбрасываются (см. fetchTopTanks)
let accountGen = 0; // 2.2.6 RACE: поколение выбора аккаунта — карьеру/сессию пишет только новейший selectAccount/linkWgAccount; устаревшие отбрасываются (см. selectAccount)
async function reloadTopTanks() {
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  const k = requireApiKey(); if (!k.ok) return k;
  try {
    const gen = ++topTanksGen;
    const next = await fetchTopTanks(store.account, k.key, gen);
    // 2.2.6 RACE: пока этот вызов ждал ответа, стартовала более новая
    // загрузка — её результат новее; этот отбрасываем молча (ok:true,
    // stale:true — рендерер не показывает ложную ошибку, а новая
    // загрузка сама доложит свой результат).
    if (gen !== topTanksGen) return { ok: true, stale: true };
    // 2.2.6: при ошибке загрузки ХРАНИМ старый список и показываем
    // честную ошибку (раньше store.topTanks = [] затирал хороший топ-6,
    // а topTanksError оставался null — UI врал «боёв на танках нет»).
    if (topTanksLastError) { topTanksError = topTanksLastError; saveStore(); broadcast(); return { ok: false, message: 'Не удалось загрузить топ танков: ' + topTanksError }; }
    store.topTanks = next;
    topTanksError = null; saveStore(); broadcast();
    return { ok: true };
  } catch (e) { topTanksError = e.message || 'ошибка сети'; saveStore(); broadcast(); return { ok: false, message: 'Не удалось загрузить топ танков: ' + topTanksError }; }
}
// 2.1.9: account/info with a one-shot no-fields retry (same fix as web
// 2.1.8.6). WG sometimes answers the filtered request with the account
// but WITHOUT statistics.all — buildCareer then yields null winrate and
// null avg damage even though the account exists and has battles. The
// retry drops the fields filter (and the extra param); if it returns a
// full statistics.all, the full answer wins. On any failure of the retry
// the first answer is kept — partial data beats a crash.
async function fetchAccountInfo(acc, key, tokenOverride) {
  const tok = tokenOverride || wgValidToken();
  const base = 'https://' + apiHost(acc.region) + '/wotb/account/info/?application_id=' + encodeURIComponent(key) + '&account_id=' + acc.account_id + '&extra=statistics.rating' + (tok ? '&access_token=' + encodeURIComponent(tok) : '');
  const body = await fetchJson(base + '&fields=' + ACCOUNT_INFO_FIELDS + (tok ? ',private.battle_life_time' : ''), 12000);
  const d = JSON.parse(body);
  if (d.status !== 'ok') return d;
  const info = d.data && d.data[acc.account_id];
  if (info && (!info.statistics || !info.statistics.all || info.statistics.all.battles == null)) {
    try {
      const body2 = await fetchJson(base, 12000);
      const d2 = JSON.parse(body2);
      const info2 = d2.data && d2.data[acc.account_id];
      if (d2.status === 'ok' && info2 && info2.statistics && info2.statistics.all) return d2;
    } catch (e) { /* keep the first answer — partial data beats a crash */ }
  }
  return d;
}
// 2.1.9: search history — up to 5 last nicknames, most recent first.
// Recorded on every successful account pick (search, clan member, ID load
// with a nickname). Shown as chips under the search fields.
function recordRecentNick(nick) {
  if (!nick || typeof nick !== 'string') return;
  const n = nick.trim(); if (!n) return;
  const list = (store.recentNicks || []).filter((x) => String(x).toLowerCase() !== n.toLowerCase());
  list.unshift(n);
  store.recentNicks = list.slice(0, 5);
}
async function selectAccount(accountId, nickname, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  const acc = { account_id: Number(accountId), nickname: nickname || '', region: region || 'eu' };
  if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Неверный ID аккаунта.' };
  // 2.2.6 RACE: два быстрых выбора аккаунта подряд — побеждает только
  // последний вызванный; медленный ответ первого не пишет карьеру/сессию
  // поверх уже выбранного второго (см. проверку gen ниже).
  const gen = ++accountGen;
  try {
    // 2.1.9: fetchAccountInfo retries once without the fields filter when
    // WG returns the account without statistics.all (partial answer),
    // so the new player loads with full winrate/avg damage.
    const d = await fetchAccountInfo(acc, k.key);
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.2.6 RACE: пока ждали account/info, выбрали другой аккаунт — этот ответ устарел
    if (d.status !== 'ok' || !d.data || !d.data[acc.account_id]) { recordApiError('account/info', d, null); return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'статистика аккаунта') }; }
    const info = d.data[acc.account_id];
    acc.nickname = info.nickname || acc.nickname;
    store.account = acc;
    topTanksError = null; // новый аккаунт — старая ошибка топа прошлого аккаунта не показывается (ошибка новой загрузки — в topTanksLastError ниже)
    store.duo = null; duoView = null; // new account -> old duo bases are invalid
    // 2.1.9: reset the view on account change (same fix as web 2.1.8.6):
    // a leftover mode ('rated') or period ('session'/'today') from the
    // previous player made the new player's winrate and avg damage show
    // as dashes — those views are computed from rated/session battles the
    // freshly picked account does not have yet, even though the career
    // battles number loaded fine. A new player always opens on
    // 'Обычные бои' + 'Всё время' — career stats visible at once.
    store.mode = 'regular'; store.period = 'all';
    store.settings.region = acc.region;
    store.settings.nickname = acc.nickname;
    recordRecentNick(acc.nickname);
    store.career = buildCareer(acc.account_id, info);
    if (store.career.lastBattleTime) store.lastBattleTime = store.career.lastBattleTime;
    store.lastRefreshSkipped = false;
    recordSnapshot();
    store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: store.career.regularBattles, baseDamage: (store.career.damageDealt != null ? store.career.damageDealt : (store.career.avgDamage || 0) * store.career.regularBattles), baseWins: store.career.wins, battles: 0, damage: 0, wins: 0 };
    store.sessionBattles = [];
    store.lastFetchAt = new Date().toISOString(); lastApiFetch = Date.now();
    // 2.2.6 (D-M1, п.101): топ танков и старт отслеживания — независимые
    // WG-запросы, идут параллельно (rate gate всё равно разводит их).
    // 2.2.6 RACE: топ привязан к поколению — если до ответа стартовала
    // более новая загрузка (повторная смена аккаунта / ручная «↻»), этот
    // результат устарел и не пишется в store (иначе танки прошлого
    // аккаунта встали бы поверх новых).
    const topGen = ++topTanksGen;
    const [topTanks] = await Promise.all([
      fetchTopTanks(acc, k.key, topGen),
      (async () => { try { await startTracking(); } catch (e) { /* session tab offers a manual start */ } })()
    ]);
    if (topGen === topTanksGen) {
      store.topTanks = topTanks;
      // 2.2.6: ошибка загрузки топа — в topTanksError, чтобы UI показал
      // честное «не удалось загрузить» вместо «боёв на танках нет».
      if (topTanksLastError) topTanksError = topTanksLastError;
    }
    // 2.1.10: the per-tank session table IS the tracking — one base, one
    // table (see sessionHtml). Start it right here, from the same live
    // data as the session itself, so «Сессия по танкам» never lags the
    // session and can never disagree with it. Best-effort: if the
    // tanks/stats call fails, tracking stays null and the Session tab
    // offers a manual start instead of a stale table.
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.2.6 RACE: пока грузили топ, выбрали другой аккаунт — не сохраняем и не транслируем чужое состояние
    loadAchievements(false).catch(() => {});
    saveStore(); broadcast();
    return { ok: true, account: acc };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить статистику: ' + (e.message || 'ошибка сети') }; }
}
// ---------- Achievements / medals (2.1.9) ----------
// WG API check (official reference, 2026-12-09):
// - wotb/account/achievements EXISTS: {achievements: {id: count},
//   max_series: {id: value}} — earned medals + best series.
// - wotb/encyclopedia/achievements EXISTS: {achievement_id, name,
//   description, condition, image, image_big, section, order}.
// - wotb/encyclopedia/info fields=achievement_sections gives names.
// - Statistics for 30/90/365 days do NOT exist in the public API:
//   account/info returns only statistics.all / .clan / .rating (lifetime).
//   The windowed win rates from the Feb 2026 in-game profile are not
//   published. The Dynamics block (local daily snapshots) stays the only
//   honest source for 30/90/365 — and the UI says so.

// Medal image URL normalizer (2.1.9, переписан 11 дек 2026 — «всё наше»):
// энциклопедия WG отдаёт image/image_big как http-адреса, protocol-relative
// // адреса или голые относительные пути. Теперь всё это переписывается
// ТОЛЬКО в локальный файл комплекта (assets/offline/achievements/wg/<имя>.png,
// renderer грузит его из asar без сети). Если локального файла нет (новая
// медаль из живой энциклопедии) — null: рендерер покажет локальную запасную
// (ACH_IMG_FALLBACK) или ★. Сетевых адресов картинок здесь больше нет.
function normalizeAchImage(u) {
  if (!u || typeof u !== 'string') return null;
  let v = u.trim();
  if (!v) return null;
  if (v.startsWith('data:') || v.startsWith('blob:')) return v;
  let p = v;
  if (p.startsWith('//')) p = p.slice(2);
  else if (/^https?:\/\//i.test(p)) p = p.replace(/^https?:\/\/[^/]+/i, '');
  const m = p.match(/^\/static\/[^/]+\/wotb?\/encyclopedia\/achievement\/(?:big|small)\/([^/?#]+)$/);
  if (m) return localAchPath('wg', m[1]);
  return null;
}
// Имя награды без технического ID (2.2.2): энциклопедия WG отдаёт
// русские имена с ID в скобках — «Решающий вклад»
// (medalCrucialContribution), «Братья по оружию»
// (medalBrothersInArms) — всего у 127 из 139 наград имя такое. В
// приложении показывается только русское имя, без скобок. Срезается
// только хвостовой (...) из латинских букв/цифр/подчёркиваний;
// осмысленные скобки (например, «Участник сезона «Новый старт»» —
// там скобки вокруг ID, а не вокруг слов) тоже уходят только если
// внутри один идентификатор. (function declaration — hoisted,
// используется и миграцией 2.2.2 выше.)
function cleanAchName(name) {
  if (!name || typeof name !== 'string') return name;
  return name.replace(/\s*\([A-Za-z0-9_]+\)\s*$/, '').trim();
}
async function fetchAchSections(key, region) {
  // 2.2.3: названия разделов наград («Боевые», «Особые») — отдельным
  // запросом encyclopedia/info; раньше он жил только на свежем пути
  // fetchAchievementsMeta, а при закэшированной метаданные ранний return
  // его пропускал — разделы навсегда оставались {}, и в интерфейсе
  // светился сырой id «battle · 3» вместо «Боевые · 3».
  if (store.achSections && Object.keys(store.achSections).length) return store.achSections;
  try {
    const ib = await fetchJson('https://' + apiHost(region) + '/wotb/encyclopedia/info/?application_id=' + encodeURIComponent(key) + '&language=ru&fields=achievement_sections', 10000);
    const id = JSON.parse(ib);
    if (id.status === 'ok' && id.data && id.data.achievement_sections) {
      const secs = {};
      for (const [kk, v] of Object.entries(id.data.achievement_sections)) secs[kk] = { name: (v && v.name) || kk, order: (v && typeof v.order === 'number' ? v.order : 999) };
      store.achSections = secs;
      saveStore();
    }
  } catch (e) { /* section names are cosmetic — ids are a fine fallback */ }
  return store.achSections || {};
}
async function fetchAchievementsMeta(key, region) {
  if (store.achMeta && Object.keys(store.achMeta).length) {
    // Repair cached entries saved before normalization (2.1.9): a stale
    // relative/http URL in the cache would stay broken forever otherwise.
    let fixed = false;
    for (const m of Object.values(store.achMeta)) {
      const ni = normalizeAchImage(m.image), nb = normalizeAchImage(m.imageBig);
      if (ni !== m.image || nb !== m.imageBig) { m.image = ni; m.imageBig = nb; fixed = true; }
      const fb = ACH_IMG_FALLBACK[m.id] || null;
      if (m.fbImage !== fb) { m.fbImage = fb; fixed = true; }
      const fbn = null; // 2.2.6: сетевой запасной адрес удалён — только локальные файлы
      if (m.fbNetImage !== fbn) { m.fbNetImage = fbn; fixed = true; }
      if (typeof m.name === 'string') { const cn = cleanAchName(m.name); if (cn !== m.name) { m.name = cn; fixed = true; } }
    }
    if (fixed) saveStore();
    await fetchAchSections(key, region);
    return store.achMeta;
  }
  const body = await fetchJson('https://' + apiHost(region) + '/wotb/encyclopedia/achievements/?application_id=' + encodeURIComponent(key) + '&language=ru&fields=achievement_id,name,description,condition,image,image_big,section,order', 15000);
  const d = JSON.parse(body);
  if (d.status !== 'ok' || !d.data) throw new Error(wgApiErrorMessage(d, 'энциклопедия наград'));
  const raw = Array.isArray(d.data) ? d.data : Object.values(d.data);
  const meta = {};
  for (const a of raw) { if (a && a.achievement_id) meta[a.achievement_id] = { id: a.achievement_id, name: cleanAchName(a.name || a.achievement_id), description: a.description || '', condition: a.condition || '', image: normalizeAchImage(a.image), imageBig: normalizeAchImage(a.image_big), fbImage: ACH_IMG_FALLBACK[a.achievement_id] || null, fbNetImage: null, section: a.section || 'other', order: (typeof a.order === 'number' ? a.order : 999) }; }
  store.achMeta = meta;
  await fetchAchSections(key, region); // 2.2.3: единый путь — было дублирование запроса разделов
  saveStore();
  return meta;
}
async function loadAchievements(force) {
  const acc = store.account;
  if (!acc) return { ok: false, reason: 'no-account' };
  const k = requireApiKey(); if (!k.ok) return k;
  const cur = store.achievements;
  if (!force && cur && cur.accountId === acc.account_id && cur.fetchedAt && Date.now() - cur.fetchedAt < 30 * 60 * 1000) return { ok: true, cached: true };
  try {
    const meta = await fetchAchievementsMeta(k.key, acc.region);
    const body = await fetchJson('https://' + apiHost(acc.region) + '/wotb/account/achievements/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + encodeURIComponent(acc.account_id), 12000);
    const d = JSON.parse(body);
    if (d.status !== 'ok' || !d.data || !d.data[acc.account_id]) throw new Error(wgApiErrorMessage(d, 'награды'));
    const row = d.data[acc.account_id];
    // WG's own client library spells the field 'achievments' in one place
    // and the reference says 'achievements' — accept either.
    const earned = row.achievements || row.achievments || {};
    const maxSeries = row.max_series || {};
    const secs = store.achSections || {};
    const secOrder = (sid) => (secs[sid] && typeof secs[sid].order === 'number') ? secs[sid].order : 999;
    const prevAchIds = (store.achievements && Array.isArray(store.achievements.list)) ? store.achievements.list.map((a) => String(a.id)) : [];
    const list = Object.entries(earned).map(([id, count]) => {
      const m = meta[id] || { id, name: id, description: '', condition: '', image: null, imageBig: null, section: 'other', order: 999 };
      return { id, name: m.name, description: m.description, condition: m.condition, image: m.image, imageBig: m.imageBig, fbImage: m.fbImage || ACH_IMG_FALLBACK[id] || null, fbNetImage: null, section: m.section, order: m.order, count: parseInt(count, 10) || 0, maxSeries: (maxSeries[id] != null ? (parseInt(maxSeries[id], 10) || null) : null) };
    }).filter((a) => a.count > 0);
    list.sort((a, b) => (secOrder(a.section) - secOrder(b.section)) || (a.order - b.order));
    store.achievements = { accountId: acc.account_id, list, total: list.reduce((sum, a) => sum + a.count, 0), kinds: list.length, sections: secs, fetchedAt: Date.now(), error: null };
    // Конфетти: новая медаль — только id, которых не было в прошлом снимке.
    // Первый снимок — не событие (все медали pre-existing).
    if (prevAchIds.length) { const freshAch = list.filter((a) => prevAchIds.indexOf(String(a.id)) < 0); if (freshAch.length) queueCelebration('achievement', 'ach:' + freshAch.map((a) => String(a.id)).sort().join(','), freshAch.length === 1 ? (freshAch[0].name || 'Новая медаль') : freshAch.length + ' ' + plural(freshAch.length, 'новая медаль', 'новые медали', 'новых медалей')); }
    saveStore(); broadcast();
    return { ok: true };
  } catch (e) {
    store.achievements = { accountId: acc.account_id, list: [], total: 0, kinds: 0, sections: store.achSections || {}, fetchedAt: Date.now(), error: (e.message || 'ошибка сети') };
    saveStore(); broadcast();
    return { ok: false, reason: 'api-error', message: 'Не удалось загрузить награды: ' + (e.message || 'ошибка сети') };
  }
}
// 2.2.5 (п.282/103): проверка ключа WG — лёгкий запрос encyclopedia/info,
// таймаут 8 с. Вид ошибки — честный, как в классификаторе.
async function checkApiKey(key) {
  const k = String(key || '').trim();
  if (!k) return { ok: false, kind: 'no-key', message: 'Ключ пустой — введите application_id из кабинета разработчика Wargaming.' };
  try {
    const body = await fetchJson('https://' + apiHost(store.settings.region || 'eu') + '/wotb/encyclopedia/info/?application_id=' + encodeURIComponent(k) + '&language=ru', 8000);
    const d = JSON.parse(body);
    if (d && d.status === 'ok') return { ok: true, kind: 'ok', message: 'Ключ действителен — Wargaming принял application_id.' + (d.data && d.data.game_version ? ' Версия игры: ' + d.data.game_version + '.' : '') };
    const emsg = d && d.error ? String(d.error.message || '') : '';
    if (emsg === 'INVALID_APPLICATION_ID') return { ok: false, kind: 'bad-key', message: 'Ключ неверный или отозван — проверьте его в кабинете разработчика Wargaming.' };
    if (emsg === 'REQUEST_LIMIT_EXCEEDED') return { ok: false, kind: 'rate-limit', message: 'Wargaming временно ограничил запросы — подождите минуту и проверьте снова.' };
    return { ok: false, kind: 'api-error', message: 'Wargaming ответил ошибкой: ' + (emsg || 'неизвестная ошибка') + '.' };
  } catch (e) {
    const kind = classifyApiError(e, null);
    return { ok: false, kind, message: kind === 'no-network' ? 'Нет сети — проверьте интернет-соединение и попробуйте снова.' : 'Не удалось проверить ключ: ' + (e.message || 'ошибка сети') };
  }
}
async function refreshStats(force) {
  const now = Date.now();
  const lic = licenseState();
  if (!lic.activated && lic.trialExpired) return { ok: false, reason: 'trial-expired', message: 'Пробный период (3 дня) закончился. Активируйте приложение ключом, чтобы снова включить живое обновление и сессию.' };
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Аккаунт не выбран — найдите игрока по нику или клану.' };
  if (apiInFlight) return { ok: false, reason: 'already-fetching' };
  if (!force && now - lastApiFetch < currentRefreshMs()) return { ok: false, reason: 'throttled', message: 'Данные свежие — следующая проверка через ' + Math.max(1, Math.ceil((currentRefreshMs() - (now - lastApiFetch)) / 1000)) + ' с.' };
  const k = requireApiKey(); if (!k.ok) return k;
  apiInFlight = true;
  try {
    const acc = store.account;
    const accGen = accountGen; // 2.2.6 RACE: смена аккаунта во время обновления — карьера старого аккаунта не пишется поверх нового (см. проверки ниже)
    // Keep the OpenID token alive (prolongate when < 24 h left) and send
    // it with the refresh, so private.* fields come back too.
    // 2.2.6 (D-M1, п.101): лёгкий предзапрос НЕ зависит от токена —
    // запускаем его ПАРАЛЛЕЛЬНО с prolongate, а не после него.
    const lightFetch = fetchJson('https://' + apiHost(acc.region) + '/wotb/account/info/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + acc.account_id + '&fields=last_battle_time,updated_at', 8000).catch(() => null);
    await maybeProlongateToken();
    // 2.2.4: лёгкий предзапрос — сначала last_battle_time (один
    // маленький ответ вместо полного account/info). Если время
    // последнего боя не изменилось с прошлого полного замера и
    // карьера уже есть — новых боёв не было, полный запрос не нужен:
    // помечаем проверку выполненной и выходим. Полный запрос —
    // только когда last_battle_time изменился или неизвестен (первый
    // замер, аккаунт без боёв). Сбой лёгкого запроса не блокирует
    // обновление — идём полным путём, как раньше.
    try {
      const lightBody = await lightFetch;
      if (!lightBody) throw new Error('light fetch failed');
      const light = JSON.parse(lightBody);
      const lbt = (light && light.status === 'ok' && light.data && light.data[acc.account_id]) ? light.data[acc.account_id].last_battle_time : null;
      if (lbt != null) {
        const lbtMs = lbt * 1000;
        store.lastBattleTimeCheckedAt = Date.now();
        if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id) return { ok: true, stale: true }; // 2.2.6 RACE: аккаунт сменился, пока ждали лёгкий ответ — чужие метки «нет новых боёв» не пишем
        if (store.career && store.lastBattleTime != null && lbtMs === store.lastBattleTime) {
          store.lastFetchAt = new Date().toISOString(); lastApiFetch = now;
          store.lastRefreshSkipped = true;
          store.lastGoodDataAt = Date.now(); wgOffline = false; // 2.2.6 (D-M1, п.102/103): WG ответил — данные свежи, офлайн снят
          store.lastApiError = null; clearStatsRetry();
          saveStore(); broadcast();
          return { ok: true, skipped: true, reason: 'no-new-battles' };
        }
      }
    } catch (e) { /* лёгкий запрос не удался — полный путь ниже */ }
    // 2.1.9: fetchAccountInfo retries once without the fields filter when
    // WG returns the account without statistics.all (partial answer) —
    // same self-healing as selectAccount, so a refresh can never leave
    // the career with null winrate/avg damage while battles load.
    let data;
    try { data = await fetchAccountInfo(acc, k.key); } catch (e) { if (e instanceof SyntaxError) { recordApiError('account/info', null, new Error('API вернуло непонятный ответ (не JSON)')); throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'); } throw e; }
    if (data.status !== 'ok' || !data.data || !data.data[acc.account_id]) {
      // 2.1.8: never a generic phrase — the real WG code/message is logged
      // (store.lastApiError) and shown in the UI.
      recordApiError('account/info', data, null);
      throw new Error(wgApiErrorMessage(data, 'статистика'));
    }
    // 2.2.6 RACE: пока ждали account/info, пользователь выбрал другой
    // аккаунт — карьера старого не должна затирать новый и плодить
    // ложные «бои после боя» в журнале.
    if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id) return { ok: true, stale: true };
    const prev = store.career;
    store.career = buildCareer(acc.account_id, data.data[acc.account_id]);
    // Daily snapshot for the Dynamics block (see recordSnapshot).
    recordSnapshot();
    // ---------- Post-battle detection (2.1.7, идеи 1/3/6) ----------
    // The API only returns lifetime totals, so a finished battle is
    // detected by diffing totals against the previous fetch: regular
    // battles went up by k, wins by w, damage by d. When k === 1 the
    // numbers ARE that one battle (damage + win/loss known exactly);
    // when k > 1 it is an aggregate entry ("k боёв"). No data is
    // invented: the tank is unknown for auto-detected battles ('—');
    // manual records (record-battle) may carry a tank name.
    if (prev && prev.regularBattles != null) {
      const k = (store.career.regularBattles || 0) - (prev.regularBattles || 0);
      if (k > 0) {
        // 2.2.6: побед не может быть больше боёв прироста (устаревший
        // prev-снимок / правка данных WG даёт w > k и ложную победу).
        const w = Math.min(Math.max(0, (store.career.wins || 0) - (prev.wins || 0)), k);
        const d = Math.max(0, (store.career.damageDealt || 0) - (prev.damageDealt || 0));
        // 2.2.4: «замечено позже» — прирост, обнаруженный после долгой
        // паузы (приложение было закрыто или опросы пропускались):
        // эти бои сыграны раньше, чем их заметили, — в журнале они
        // помечаются late, а не притворяются только что сыгранными.
        // Фраги/опыт одиночного боя — из дельт карьеры (для рекордов).
        const gapMs = lastApiFetch ? (now - lastApiFetch) : 0;
        const late = gapMs > 10 * 60 * 1000;
        const entry = { at: new Date().toISOString(), battles: k, damage: d, wins: w, source: 'api', tank: '', late: late || undefined,
          frags: (k === 1 && prev.frags != null) ? Math.max(0, (store.career.frags || 0) - prev.frags) : null,
          xp: (k === 1 && prev.xp != null) ? Math.max(0, (store.career.xp || 0) - prev.xp) : null };
        store.battleHistory = (store.battleHistory || []).concat([entry]);
        pruneOldData();
        let record = false;
        if (k === 1) {
          if (d > (store.maxBattleDamage || 0)) { store.maxBattleDamage = d; record = true; queueCelebration('record', 'dmg:' + d + ':' + entry.at, d.toLocaleString('ru-RU') + ' урона за бой'); }
        }
        // 2.2.5: конфетти при победе и сериях побед (вехи 3/5/10). Только
        // одиночный бой (k===1): у агрегата неизвестно, когда именно были
        // победы, — залп «задним числом» не стреляем.
        if (k === 1 && w === 1) queueCelebration('win', 'win:' + entry.at, 'Победа!');
        if (k === 1) { const st = Celebrate.currentWinStreak(store.battleHistory); if (st === 3 || st === 5 || st === 10) queueCelebration('streak', 'streak:' + st + ':' + entry.at, st + ' ' + plural(st, 'победа', 'победы', 'побед') + ' подряд!'); }
        applyBattleRecords();
        store.lastBattle = { id: Date.now(), at: entry.at, battles: k, damage: k === 1 ? d : null, totalDamage: d, win: k === 1 ? (w === 1) : null, wins: w, record };
        notifyAfterBattle(store.lastBattle); // 2.2.3: OS-уведомление после боя
        // 2.2.3: всплывающее окно после боя — фраги/опыт из дельт
        // карьеры, винрейт сессии до/после — из тех же дельт и базы
        // сессии. Дельта считается только когда у прошлого замера есть
        // значение (старые сохранения без xp дают null, а не бред).
        const sesBase = store.session || {};
        const tb0 = Math.max(sesBase.battles || 0, (prev.regularBattles || 0) - (sesBase.baseBattles || 0));
        // 2.2.6: побед не может быть больше боёв сессии до/после боя
        // (устаревшая база с недоучтёнными победами давала в попапе
        // винрейт сессии 1650% — тот же класс, что sessionStats()).
        const tw0 = Math.min(Math.max(sesBase.wins || 0, (prev.wins || 0) - (sesBase.baseWins || 0)), tb0);
        const tb1 = Math.max(sesBase.battles || 0, (store.career.regularBattles || 0) - (sesBase.baseBattles || 0));
        const tw1 = Math.min(Math.max(sesBase.wins || 0, (store.career.wins || 0) - (sesBase.baseWins || 0)), tb1);
        // 2.2.5: дельта ср. урона сессии — та же логика, что sessionStats(),
        // но с карьерой ДО боя (prev) и ПОСЛЕ (store.career): урон сессии
        // до = max(накопленный, damageDealt_до − база), после — аналогично.
        const prevDd = (prev.damageDealt != null) ? prev.damageDealt : ((prev.avgDamage || 0) * (prev.regularBattles || 0));
        const curDd = (store.career.damageDealt != null) ? store.career.damageDealt : ((store.career.avgDamage || 0) * (store.career.regularBattles || 0));
        const dmg0 = Math.max(sesBase.damage || 0, prevDd - (sesBase.baseDamage || 0));
        const dmg1 = Math.max(sesBase.damage || 0, curDd - (sesBase.baseDamage || 0));
        showBattleToast({ win: store.lastBattle.win, battles: k, damage: store.lastBattle.damage, totalDamage: d, tank: '', record, frags: (prev.frags != null ? Math.max(0, (store.career.frags || 0) - prev.frags) : null), xp: (prev.xp != null ? Math.max(0, (store.career.xp || 0) - prev.xp) : null), sesWinrateBefore: tb0 ? +(100 * tw0 / tb0).toFixed(2) : null, sesWinrateAfter: tb1 ? +(100 * tw1 / tb1).toFixed(2) : null, sesAvgDamageBefore: tb0 ? Math.round(dmg0 / tb0) : null, sesAvgDamageAfter: tb1 ? Math.round(dmg1 / tb1) : null });
        // External AI analysis for a fresh single battle (fire-and-forget;
        // local analysis always works, external is best-effort).
        if (k === 1) maybeAiAnalyze(store.lastBattle);
      }
    }
    // ---------- Daily goals base (2.1.7, идея 4) ----------
    // First fetch of the day snapshots lifetime totals; progress today =
    // current totals minus that snapshot. The base is reset when the
    // calendar day changes.
    const today = gameDayStr();
    if (!store.dailyBase || store.dailyBase.date !== today) {
      store.dailyBase = { date: today, accountId: store.account ? store.account.account_id : null, battles: store.career.regularBattles || 0, wins: store.career.wins || 0, damage: store.career.damageDealt || 0 };
    }
    if (store.career.lastBattleTime) store.lastBattleTime = store.career.lastBattleTime;
    store.lastRefreshSkipped = false;
    store.lastFetchAt = new Date().toISOString(); lastApiFetch = now;
    store.lastGoodDataAt = Date.now(); wgOffline = false; // 2.2.6 (D-M1, п.102/103): успешный замер — свежие данные, офлайн снят
    // Success clears the last error and any pending retry.
    store.lastApiError = null; clearStatsRetry();
    saveStore(); broadcast();
    checkGoalCelebrations(); // конфетти при закрытии цели — один раз, по ключу
    diagNoteRefresh(true); // 2.2.6: самодиагностика — счётчик + перезапуск после обновления
    return { ok: true };
  } catch (e) {
    // 2.2.6 (D-M1, п.103; исправлено D-M1-fix): офлайн ставится ТОЛЬКО
    // внутри recordApiError и только для network/timeout/server.
    // Безусловный wgOffline=true здесь же ставил баннер «Нет соединения»
    // при ЛЮБОЙ ошибке — плохой ключ, лимит, парс-ошибка и даже локальный
    // баг в showBattleToast/recordSnapshot ниже по try — до следующего
    // успешного замера. Остаточный риск: локальный баг внутри try тоже
    // попадёт в recordApiError и, как неизвестная ошибка, даст kind
    // 'server' → офлайн; честно отделить его от сетевой ошибки здесь
    // нельзя без перестройки try-блока.
    // Network-level failure (fetchJson threw): record it too, with the
    // real message, and retry once automatically when it looks transient.
    if (!store.lastApiError || (store.lastApiError && Date.now() - new Date(store.lastApiError.at).getTime() > 5000)) recordApiError('account/info', null, e);
    if (store.lastApiError && apiErrorNewKind(store.lastApiError) === 'rate-limit') autoRefreshPausedUntil = Date.now() + 30000;
    if (store.lastApiError && store.lastApiError.retryable) scheduleStatsRetry();
    return { ok: false, reason: 'api-error', message: 'Не удалось обновить: ' + (e.message || 'ошибка сети') + (store.lastFetchAt ? '. Показаны данные от ' + new Date(store.lastFetchAt).toLocaleTimeString('ru-RU') + '.' : '. Сохранённых данных пока нет.') };
  } finally { apiInFlight = false; }
}

// ---------- Tracking (как на BlitzStars) ----------
// "Начать отслеживание" делает снапшот статистики танков и карьеры из
// живых данных Wargaming API; дальше показывается разница с этого момента:
// таблица по танкам (бои, победы, % побед, урон) + строка "Всего" сверху.
// Если боёв после старта нет — пустая таблица с пояснением, а не голые нули.
let trackingView = null; // last computed delta view (in-memory; base persists in store.tracking)
let sessionTanksError = null; // last refreshTracking failure (shown in the Session tab / export preview)
let lastTrackingFetch = 0, trackingInFlight = false;

// Wargaming API error -> clear Russian explanation. d.error is
// {field, message, code, value}; known codes are mapped, unknown ones are
// shown verbatim so the user (or support) sees the real reason.
//
// CAREFUL (fixed in 2.1.7): Wargaming reuses code 407 for SEVERAL different
// errors — INVALID_APPLICATION_ID *and* REQUEST_LIMIT_EXCEEDED (and
// ACCOUNT_ID_LIST_LIMIT_EXCEEDED) all come back as code 407. The code
// alone NEVER proves a bad key; only the message (or field) does. The old
// code checked `code === '407'` first, so every rate-limit error was
// reported as "key invalid" — while the main stats (account/info,
// requested a moment earlier with the SAME key) loaded fine. The old
// limit branch below it was dead code: execution never reached it.
// Rule: message first (limit, then invalid key), code only as a fallback
// for messages we do not recognise — and those are shown verbatim,
// never relabelled as a key problem.
function wgApiErrorMessage(d, what) {
  const e = (d && d.error) || {};
  const code = e.code != null ? String(e.code) : '';
  const msg = String(e.message || '');
  const field = String(e.field || '');
  if (msg === 'REQUEST_LIMIT_EXCEEDED' || /LIMIT/i.test(msg)) return 'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова.';
  if (msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id')) return 'Ключ Wargaming API неверный или отозван — проверьте ключ в настройках (кабинет разработчика Wargaming).';
  if (msg === 'INVALID_ACCOUNT_ID' || code === '402') return 'Аккаунт не найден в Wargaming API — выберите аккаунт заново через поиск по нику.';
  if (msg === 'METHOD_NOT_FOUND' || code === '404') return 'API не поддержало запрос (' + (what || 'статистика') + ') — обновите приложение до последней версии.';
  if (msg === 'INVALID_FIELDS' || msg === 'INVALID_FIELD') return 'Wargaming API отклонило запрос: неверные поля (' + (field || what || 'статистика') + ') — обновите приложение до последней версии.';
  if (msg) return 'Ошибка Wargaming API: ' + msg + (code ? ' (код ' + code + ')' : '');
  return 'API не вернуло данные (' + (what || 'статистика') + ').';
}
// Last WG API failure, kept in state so the UI (and one user screenshot)
// shows the TRUE cause instead of a generic phrase. {at, method, code,
// message, retryable}. Set by recordApiError; cleared on the next success.
// 2.2.4: вид ошибки — «нет сети» / «API лежит» / «ключ неверный» /
// «лимит» — определяется по сути, а не одной фразой. kind попадает в
// store.lastApiError и показывается в UI вместе с баннером
// «Показаны данные от HH:MM».
function classifyApiError(err, data) {
  const e = (data && data.error) || {};
  const msg = String(e.message || '');
  const code = String(e.code || '');
  if (msg === 'INVALID_APPLICATION_ID' || (code === '407' && String(e.field || '') === 'application_id')) return 'bad-key';
  if (msg === 'REQUEST_LIMIT_EXCEEDED' || /LIMIT/i.test(msg)) return 'rate-limit';
  // 2.2.6 (D-M1-fix, п.102): HTTP-статус — явно, а не catch-all.
  // fetchJson кладёт статус в err.statusCode и в текст 'HTTP NNN'.
  // Раньше 429 шёл в api-down, а 404/401 и любая неизвестная ошибка —
  // в no-network («Нет сети» при JSON-парсе или 404).
  const m = String((err && err.message) || '');
  const httpStatus = (err && typeof err.statusCode === 'number') ? err.statusCode : (function () { const mm = /HTTP (\d{3})/i.exec(m); return mm ? parseInt(mm[1], 10) : 0; })();
  if (err instanceof SyntaxError || /не JSON|непонятный ответ|Unexpected token|is not valid JSON/i.test(m)) return 'api-error'; // парс — не сеть
  if (httpStatus === 429) return 'rate-limit';
  if (httpStatus === 401 || httpStatus === 403) return 'bad-key';
  if (httpStatus >= 500) return 'api-down';
  if (httpStatus >= 400) return 'api-error'; // 404 и прочие 4xx — ошибка API, не «нет сети»
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|timeout|ERR_NETWORK|ENETUNREACH|EHOSTUNREACH/i.test(m)) return 'no-network';
  if (data && data.status && data.status !== 'ok') return 'api-error';
  if (err) return 'api-error'; // неизвестная ошибка — НЕ «нет сети», а ошибка API
  return 'api-error';
}
const API_ERROR_KIND_TEXT = { 'no-network': 'Нет сети — проверьте интернет', 'api-down': 'Сервер Wargaming временно недоступен', 'bad-key': 'Ключ Wargaming API неверный или отозван', 'rate-limit': 'Wargaming API временно ограничило запросы', 'api-error': 'Ошибка Wargaming API' };
// 2.2.6 (D-M1, п.102; переписано D-M1-fix): ЕДИНЫЙ классификатор
// ошибок WG/сети для UI: {kind, messageRu}. kind: network (нет сети) /
// timeout (таймаут) / auth (ключ неверный/отозван) / rate-limit
// (лимит WG) / server (сервер WG недоступен или вернул ошибку) /
// parse (не JSON) / not-found (404 — метод/ресурс API не найден).
// Рендерер показывает только messageRu (renderer/index.html:2148),
// kind нигде не ветвится — новый kind 'not-found' безопасен.
// Порядок важен: HTTP-статус проверяется ДО сетевых паттернов и ДО
// catch-all, иначе 429/404/401 снова падали бы в network/server.
// Неизвестная ошибка — 'server', а не 'network': «Нет сети» без
// сетевой причины — ложь.
function classifyError(err, data) {
  const m = String((err && err.message) || '');
  if (err instanceof SyntaxError || /не JSON|непонятный ответ|Unexpected token|is not valid JSON/i.test(m)) return { kind: 'parse', messageRu: 'API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.' };
  const httpStatus = (err && typeof err.statusCode === 'number') ? err.statusCode : (function () { const mm = /HTTP (\d{3})/i.exec(m); return mm ? parseInt(mm[1], 10) : 0; })();
  if (httpStatus === 429) return { kind: 'rate-limit', messageRu: API_ERROR_KIND_TEXT['rate-limit'] };
  if (httpStatus === 401 || httpStatus === 403) return { kind: 'auth', messageRu: API_ERROR_KIND_TEXT['bad-key'] };
  if (httpStatus === 404) return { kind: 'not-found', messageRu: 'API не поддержало запрос (статистика) — обновите приложение до последней версии.' };
  if (httpStatus >= 500) return { kind: 'server', messageRu: API_ERROR_KIND_TEXT['api-down'] };
  if (httpStatus >= 400) return { kind: 'server', messageRu: data ? wgApiErrorMessage(data, 'статистика') : API_ERROR_KIND_TEXT['api-error'] };
  const e = (data && data.error) || {};
  const wmsg = String(e.message || '');
  const wcode = String(e.code || '');
  if (wmsg === 'INVALID_APPLICATION_ID' || (wcode === '407' && String(e.field || '') === 'application_id')) return { kind: 'auth', messageRu: API_ERROR_KIND_TEXT['bad-key'] };
  if (wmsg === 'REQUEST_LIMIT_EXCEEDED' || /LIMIT/i.test(wmsg)) return { kind: 'rate-limit', messageRu: API_ERROR_KIND_TEXT['rate-limit'] };
  if (wmsg === 'METHOD_NOT_FOUND' || wcode === '404') return { kind: 'not-found', messageRu: 'API не поддержало запрос (статистика) — обновите приложение до последней версии.' };
  if (/timeout|ETIMEDOUT/i.test(m)) return { kind: 'timeout', messageRu: 'Wargaming API не ответил вовремя — проверьте интернет и попробуйте ещё раз.' };
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|ERR_NETWORK|ENETUNREACH|EHOSTUNREACH/i.test(m)) return { kind: 'network', messageRu: API_ERROR_KIND_TEXT['no-network'] };
  if (data && data.status && data.status !== 'ok') return { kind: 'server', messageRu: wgApiErrorMessage(data, 'статистика') };
  return { kind: 'server', messageRu: data ? wgApiErrorMessage(data, 'статистика') : (API_ERROR_KIND_TEXT['api-error'] + (m ? ': ' + m : '')) };
}
// Перевод старого kind из store.lastApiError в новый словарь
// classifyError (для S.lastError в getState).
function mapApiErrorKindToNew(kind) {
  if (kind === 'no-network') return 'network';
  if (kind === 'bad-key') return 'auth';
  if (kind === 'rate-limit') return 'rate-limit';
  return 'server';
}
// Новый kind из записи store.lastApiError: свежие записи несут
// newKind/messageRu из recordApiError; старые (с прошлых версий,
// без newKind) — через mapApiErrorKindToNew.
function apiErrorNewKind(rec) {
  if (!rec) return null;
  if (rec.newKind) return rec.newKind;
  return mapApiErrorKindToNew(rec.kind);
}
// 2.2.6 (D-M1, п.102/103): офлайн-состояние WG — true после неудачного
// замера (сеть/сервер), false после успешного. Только in-memory:
// после перезапуска офлайн определяется первым замером.
let wgOffline = false;
function recordApiError(method, data, err) {
  const e = (data && data.error) || {};
  const kind = classifyApiError(err, data);
  const ce = classifyError(err, data); // 2.2.6 (D-M1-fix, п.102): ЕДИНЫЙ классификатор — kind/messageRu для UI берутся отсюда
  const msg = data ? wgApiErrorMessage(data, 'статистика') : (API_ERROR_KIND_TEXT[kind] + ': ' + (err && err.message ? err.message : 'ошибка сети'));
  const retryable = (ce.kind === 'network' || ce.kind === 'timeout' || ce.kind === 'server' || ce.kind === 'rate-limit');
  store.lastApiError = { at: new Date().toISOString(), method, kind, newKind: ce.kind, code: (e.code != null ? String(e.code) : (err && err.code ? String(err.code) : '')), message: msg, messageRu: ce.messageRu, retryable, retryAfterMs: (err && err.retryAfterMs) || null }; // 2.2.6 (D-M1, R-WG-02): Retry-After от WG — для scheduleStatsRetry
  // 2.2.6 (D-M1, п.103; исправлено D-M1-fix): офлайн — ТОЛЬКО когда
  // WG реально недоступен (нет сети / таймаут / сервер). Плохой ключ,
  // лимит, парс-ошибка и 404 офлайн НЕ ставят: иначе баннер «Нет
  // соединения» залипал бы до следующего успешного замера.
  if (ce.kind === 'network' || ce.kind === 'timeout' || ce.kind === 'server') wgOffline = true; // сбрасывается успешным замером
  saveStore();
}
// 2.2.4: повторы с экспоненциальной задержкой — 1 с, 4 с, 16 с
// (попытки 1/2/3). После третьей неудачи повторы останавливаются до
// следующего ручного/автообновления: бесконечный цикл повторов при
// мёртвой сети только долбит API. Счётчик — в store.refreshRetryAttempt,
// время следующей попытки — в store.refreshRetryAt (UI показывает
// «Повторная попытка в HH:MM:SS · попытка N/3»). Повтор идёт с
// force=true, иначе троттлинг refreshStats (по умолчанию 60 с)
// душил бы retry через 1 с — так было и со старым retry через 15 с.
const STATS_RETRY_DELAYS_MS = [1000, 4000, 16000];
const WG_RATE_LIMIT_DELAYS_MS = [2000, 8000, 30000]; // п.281: только для лимита WG
// 2.2.6 (D-M1, R-WG-02): джиттер ±30% — повторы не бьют в WG синхронно
// (толпа клиентов после сбоя иначе ложится на API одной волной).
function jitteredDelay(ms) { return Math.max(100, Math.round(ms * (0.7 + Math.random() * 0.6))); }
let refreshRetryTimer = null;
function scheduleStatsRetry() {
  if (refreshRetryTimer) return;
  // п.281: при лимите WG — задержки 2→8→30 с; при сети/сбое сервера — 1→4→16 с.
  // 2.2.6 (D-M1, R-WG-02): Retry-After от WG важнее расписания (мин. 1 с);
  // итоговая задержка — с джиттером ±30%.
  const delays = (store.lastApiError && apiErrorNewKind(store.lastApiError) === 'rate-limit') ? WG_RATE_LIMIT_DELAYS_MS : STATS_RETRY_DELAYS_MS;
  const attempt = (store.refreshRetryAttempt || 0) + 1;
  if (attempt > delays.length) { store.refreshRetryAttempt = 0; store.refreshRetryAt = null; saveStore(); broadcast(); return; }
  const baseDelay = (store.lastApiError && store.lastApiError.retryAfterMs) || delays[attempt - 1];
  const delay = jitteredDelay(baseDelay);
  store.refreshRetryAttempt = attempt;
  store.refreshRetryAt = new Date(Date.now() + delay).toISOString();
  saveStore(); broadcast();
  refreshRetryTimer = setTimeout(async () => {
    refreshRetryTimer = null; store.refreshRetryAt = null;
    try { await refreshStats(true); } catch (e) { /* refreshStats reports itself */ }
  }, delay);
}
function clearStatsRetry() {
  if (refreshRetryTimer) { clearTimeout(refreshRetryTimer); refreshRetryTimer = null; }
  if (store.refreshRetryAt || store.refreshRetryAttempt) { store.refreshRetryAt = null; store.refreshRetryAttempt = 0; saveStore(); }
}
// Per-tank statistics fields (2.1.8): the full set the tracking columns,
// the Vehicles tab and top tanks need. `deaths` is NOT a WG field — it is
// derived as battles - survived_battles. `battle_life_time` IS a valid
// TOP-LEVEL per-tank field here (tanks/stats entries carry it next to
// `all`, unlike account/info where it lives in private).
// 2.1.8 FIX — the container is `all`, NOT `statistics`: /wotb/tanks/stats/
// returns [{tank_id, all: {battles, wins, ...}, battle_life_time, ...}].
// 2.1.7 requested statistics.* (a shape from account/info), so WG answered
// INVALID_FIELDS (code 407) for Tracking, Vehicles AND Top Tanks — even the
// MIN fallback had statistics.* in it, so it could never succeed. Entries
// are still read defensively as t.all || t.statistics (old mocks/tests).
const TANK_STATS_FIELDS_FULL = 'tank_id,battle_life_time,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_NO_TIME = 'tank_id,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_MIN = 'tank_id,mark_of_mastery,all.battles,all.wins,all.damage_dealt';
function tankStatsEntry(t) {
  const st = (t && (t.all || t.statistics)) || {};
  const num = (v) => (v == null ? undefined : v);
  return {
    battles: st.battles || 0, wins: st.wins || 0, damage: st.damage_dealt || 0,
    losses: num(st.losses), damageReceived: num(st.damage_received),
    frags: num(st.frags), survived: num(st.survived_battles),
    winSurvived: num(st.win_and_survived), shots: num(st.shots),
    hits: num(st.hits), xp: num(st.xp), capture: num(st.capture_points),
    droppedCapture: num(st.dropped_capture_points),
    battleTime: num(t.battle_life_time != null ? t.battle_life_time : st.battle_time),
    // 2.1.9: знак классности (mastery) — top-level поле tanks/stats:
    // 0 = нет знака, 1 = III класс, 2 = II класс, 3 = I класс, 4 = Мастер.
    // 2.2.4: значение приводим через Number() — API/моки могут отдать
    // строковое «4», а сортировка и сравнение максимума ждут число.
    mastery: (t.mark_of_mastery != null ? Math.min(4, Math.max(0, Number(t.mark_of_mastery) || 0)) : null) // 2.2.5 (п.187): знак — только 0–4
  };
}
async function fetchTankStats(account, key) {
  // Blitz per-tank endpoint is /wotb/tanks/stats/ — /wotb/account/tanks/
  // does not exist in Blitz (404 METHOD_NOT_FOUND) and used to break all
  // tracking with a generic "API не вернул статистику танков".
  // Same key and same account_id as the main stats (account/info) — the
  // only difference is the method: per-tank numbers live only here.
  // Retries: once after 2s on REQUEST_LIMIT_EXCEEDED (WG throttles
  // standalone keys at 10 req/s per IP, so a burst can be throttled even
  // with a perfectly valid key); on INVALID_FIELDS the field set is
  // reduced and the fetch retried instead of failing tracking.
  // 2.2.6 (D-M1, п.101): второй источник знаков (tanks/achievements)
  // НЕ зависит от tanks/stats — запускаем его ПАРАЛЛЕЛЬНО, а не после
  // разбора ответа. .catch — чтобы зависший промис не стал
  // unhandledRejection при ошибке основного запроса.
  const masteryPromise = fetchTankMasteryMap(account, key).catch(() => ({}));
  let fields = TANK_STATS_FIELDS_FULL;
  for (let attempt = 0; attempt < 4; attempt++) {
    const body = await fetchJson('https://' + apiHost(account.region) + '/wotb/tanks/stats/?application_id=' + encodeURIComponent(key) + '&account_id=' + account.account_id + '&fields=' + fields, 15000);
    let d;
    try { d = JSON.parse(body); } catch (e) { throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'); }
    if (!d || d.status !== 'ok') {
      const emsg = d && d.error ? String(d.error.message || '') : '';
      const ecode = d && d.error && d.error.code != null ? String(d.error.code) : '';
      if ((emsg === 'INVALID_FIELDS' || emsg === 'INVALID_FIELD' || ecode === '422') && fields !== TANK_STATS_FIELDS_MIN) {
        fields = fields === TANK_STATS_FIELDS_FULL ? TANK_STATS_FIELDS_NO_TIME : TANK_STATS_FIELDS_MIN;
        continue;
      }
      if (emsg === 'REQUEST_LIMIT_EXCEEDED' && attempt < 3) { await new Promise((r) => setTimeout(r, jitteredDelay(WG_RATE_LIMIT_DELAYS_MS[attempt] || 30000))); continue; }
      throw new Error(wgApiErrorMessage(d, 'статистика танков'));
    }
    const entry = d.data ? d.data[account.account_id] : undefined;
    if (entry == null) {
      // WG returns data[account_id] === null when the account has no tank
      // statistics yet (same meaning as an empty list). The account itself
      // was already proven to exist by account/info — the main stats load
      // fine — so null here means "no tank data", NOT "account missing":
      // tracking starts with an empty snapshot instead of an error.
      return {};
    }
    const list = Array.isArray(entry) ? entry : [];
    // Empty list is a VALID state (account exists, no tank battles yet):
    // tracking starts with an empty snapshot instead of an error.
    // 2.1.9: null entries / entries without tank_id are skipped (web
    // 2.1.8.3) — a single null entry used to throw here and fail the
    // whole tanks/stats fetch (tracking, Vehicles tab, top tanks).
    const out = {};
    for (const t of list) { if (!t || t.tank_id == null) continue; out[t.tank_id] = tankStatsEntry(t); }
    // 2.2.4: знаки из второго источника (tanks/achievements) — максимум
    // с mark_of_mastery (см. web 2.1.10.20/2.1.10.21): tanks/stats иногда
    // даёт 0 при живом знаке в игре (E 75 — «Мастер» в игре, 0 в stats).
    // Слияние — здесь же, поэтому «Техника», сессия и отслеживание
    // получают тот же знак, что и «Топ танков».
    const masteryMap = await masteryPromise;
    // 2.2.6: e75stats — mark_of_mastery E 75 из tanks/stats (ДО слияния
    // со вторым источником), в диагностику знаков.
    try { if (store.lastMasteryDiag) store.lastMasteryDiag.e75stats = (out[9745] ? (Number(out[9745].mastery) || 0) : null); } catch (e) { /* ignore */ }
    for (const [id, m] of Object.entries(masteryMap)) if (out[id] && m > (Number(out[id].mastery) || 0)) out[id].mastery = m;
    return out;
  }
  throw new Error('Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова.');
}
// 2.2.4: ВТОРОЙ источник знаков классности — /wotb/tanks/achievements/
// (перенос web 2.1.10.20/2.1.10.21/2.1.10.22 в приложение).
// tanks/stats иногда отдаёт mark_of_mastery=0, хотя в игре у танка есть
// знак (проверено по скриншоту: E 75 — в игре «Мастер», а tanks/stats
// даёт 0).
// 2.1.10.22 (ГЛАВНОЕ): значение markOfMastery — это СТЕПЕНЬ 1–4
// (1=3-я, 2=2-я, 3=1-я, 4=Мастер), а НЕ «есть знак = Мастер» и НЕ счётчик.
// Старый код читал «любое значение > 0» как Мастер (4) — поэтому ВСЕ
// танки с любым знаком показывали «M» (тот же баг, что на сайте:
// Об. 268, E 100, T30, WT auf Pz. IV, Cromwell B — «Мастер», хотя в
// игре у них 1-я/2-я/3-я степень). Теперь 1–4 берётся как степень
// напрямую; значение > 4 — это счётчик получений Мастера, тоже 4.
// Отдельные ключи markOfMasteryI/II/III (если API отдаёт их как
// счётчики) по-прежнему читаются как 3/2/1. Берётся максимум из двух
// источников; ошибка второго источника не роняет загрузку танков.
// Кэш — час на аккаунт, чтобы не дёргать API при каждом автообновлении.
// Дыры с сайта, уже исправленные там и перенесённые сюда:
// (1) ответ бывает трёх видов — массив записей (документировано в SDK),
// объект по tank_id (ключи — id танков, у записей tank_id нет) и
// одиночный объект; раньше объект по tank_id молча выбрасывался целиком.
// (2) НЕ кэшируем неудачу: раньше пустая карта кэшировалась на час —
// один сбой (сеть, лимит запросов), и все знаки пропадали до часа, хотя
// повторный запрос уже вернул бы их. Кэшируется только успешный ответ;
// при ошибке остаётся старая хорошая карта, а если её нет — следующая
// загрузка танков пробует второй источник заново.
// (3) значения приводятся через Number() — строковые «1» тоже работают.
function masteryFromAchievements(ach) {
  if (!ach || typeof ach !== 'object') return 0;
  const n = (k) => { const v = Number(ach[k]); return Number.isFinite(v) ? v : 0; };
  // 2.1.10.22: markOfMastery 1–4 — это СТЕПЕНЬ (документация WG),
  // а не «есть знак = Мастер». Старое «> 0 → 4» раздувало любой знак
  // до Мастера (баг 2.1.10.21: все танки в «Топ танков» — «M»).
  const m = n('markOfMastery');
  if (m >= 1 && m <= 4) return m;
  if (m > 4) return 4; // счётчик получений Мастера (если API отдаёт счёт)
  // Отдельные ключи по степеням — как счётчики получений (запасной путь).
  if (n('markOfMasteryI') > 0) return 3;
  if (n('markOfMasteryII') > 0) return 2;
  if (n('markOfMasteryIII') > 0) return 1;
  return 0;
}
let tankMasteryCache = null; // {accountId, at, map} — только УСПЕШНЫЙ ответ
// 2.2.6: диагностика знаков — пишется при КАЖДОМ обращении (и при
// попадании в кэш — отдельно, как на сайте 2.1.10.27): store.lastMasteryDiag
// (сетевой запрос) и store.lastMasteryDiagCache (эхо кэша). Данные уходят
// в автоотчёты разработчику (см. diagnostics.js) — скриншот от игрока
// больше не нужен: форма сырого ответа API видна в отчёте. В диагностике
// нет ключа и нет значений ответа — только форма (ключи первой записи),
// счётчики и вердикт для E 75.
function masteryDiagShape(d, entry) {
  try {
    let first = null;
    if (Array.isArray(entry)) first = entry[0] || null;
    else if (entry && typeof entry === 'object') {
      if (entry.tank_id != null) first = entry;
      else { const vals = Object.values(entry); first = vals.find((v) => v && typeof v === 'object') || null; }
    }
    if (!first || typeof first !== 'object') return null;
    const keys = Object.keys(first).slice(0, 8);
    return (Array.isArray(d && d.data) ? 'массив' : 'объект') + ': ' + keys.join(',') + (first.achievements ? ' [+achievements]' : ' [НЕТ achievements]');
  } catch (e) { return null; }
}
function writeMasteryDiag(diag) { try { store.lastMasteryDiag = diag; } catch (e) { /* ignore */ } }
function writeMasteryCacheDiag(diag) { try { store.lastMasteryDiagCache = diag; } catch (e) { /* ignore */ } }
async function fetchTankMasteryMap(account, key) {
  const now = Date.now();
  if (tankMasteryCache && tankMasteryCache.accountId === account.account_id && now - tankMasteryCache.at < 3600000) {
    // Попадание в кэш — это эхо, а не живой ответ: пишем его отдельно,
    // сетевую диагностику НЕ перезатираем (как на сайте 2.1.10.27 B).
    writeMasteryCacheDiag({ ver: APP_VERSION, at: new Date().toISOString(), ok: true, cached: true, cachedAt: new Date().toISOString(), entries: Object.keys(tankMasteryCache.map).length, withMark: Object.keys(tankMasteryCache.map).length, e75: (tankMasteryCache.map[9745] || 0), e75stats: store.lastMasteryDiag ? store.lastMasteryDiag.e75stats : null, failedBatches: 0, retriedNoFields: false, rateLimited: false, shape: null, batches: [], error: null });
    return tankMasteryCache.map;
  }
  const map = {};
  let ok = false;
  let entries = 0;
  let shape = null;
  let lastErr = null;
  try {
    const body = await fetchJson('https://' + apiHost(account.region) + '/wotb/tanks/achievements/?application_id=' + encodeURIComponent(key) + '&account_id=' + account.account_id, 15000);
    const d = JSON.parse(body);
    if (d && d.status === 'ok' && d.data) {
      ok = true;
      const entry = d.data[account.account_id];
      const list = [];
      if (Array.isArray(entry)) list.push(...entry);
      else if (entry && typeof entry === 'object') {
        // Одиночный объект-запись (у самого entry есть tank_id) — это одна
        // запись, а не карта по tank_id: ключи tank_id/account_id/
        // achievements НЕЛЬЗЯ разбирать как id танков.
        if (entry.tank_id != null) list.push(entry);
        else for (const [k, v] of Object.entries(entry)) {
          if (!v || typeof v !== 'object') continue;
          list.push(v.tank_id != null ? v : Object.assign({ tank_id: Number(k) }, v));
        }
      }
      entries = list.length;
      shape = masteryDiagShape(d, entry);
      for (const t of list) {
        if (!t || t.tank_id == null || isNaN(Number(t.tank_id))) continue;
        const m = masteryFromAchievements(t.achievements);
        if (m) map[t.tank_id] = m;
      }
    } else {
      lastErr = (d && d.error && (d.error.message || d.error.code)) || ('status=' + (d && d.status));
    }
  } catch (e) { lastErr = (e && e.message) || 'ошибка сети'; }
  // Диагностика сетевого запроса — всегда, и при ошибке тоже.
  writeMasteryDiag({ ver: APP_VERSION, at: new Date().toISOString(), ok, cached: false, entries, withMark: Object.keys(map).length, e75: (map[9745] || 0), e75stats: null, failedBatches: 0, retriedNoFields: false, rateLimited: false, shape, batches: [], error: ok ? null : String(lastErr || 'неизвестная ошибка') });
  if (ok) tankMasteryCache = { accountId: account.account_id, at: now, map };
  return map;
}
// Tank encyclopedia meta (name/tier/nation/class/icon). Cached in
// store.tankMeta (persisted in store.json) so every tank's icon is fetched
// once and reused by tracking, top tanks and the Vehicles tab; only tank
// ids missing from the cache are requested. Icons are the OFFICIAL
// Wargaming encyclopedia images: BlitzKit serves its own custom renders
// from its own CDN (api.blitzkit.app) with no verifiable stable public
// per-tank URL, so the official source is used instead — same tank image,
// not a placeholder. Best-effort: rows still show without icons on error.
// 2.1.9: reserve tank metadata for tanks the WG encyclopedia does not
// know at all (same table as web 2.1.8.7). Systemic cause: the encyclopedia
// only lists vehicles in the CURRENT RELEASED game data on WG's API side —
// vehicles in testing, newly added but not yet published to the API,
// removed or event-only are absent, while tanks/stats still returns their
// battle stats. Source: BlitzKit public tank definitions
// (https://api.blitzkit.app/definitions/tanks.pb, game 11.22.0.1379),
// decoded 2026-12-09 — ALL 742 tanks: [tank_id, English name (matches WG
// encyclopedia names), tier, nation, class, dev_name]. Icon URL = WG
// glossary CDN hd_thumbnail/<dev_name>.png — the SAME URL the WG
// encyclopedia returns in images.preview (verified: Blasteroid
// GB63_TOG_II_BP, Ke-Ni Otsu Ke_Ni_B, Pz. 38H H39_captured, IS-7).
// Icon coverage verified by HTTP check 2026-12-09: 547 of 742 files exist
// on the CDN; the other 195 are the newest tanks (BZ-75, Rinoceronte,
// Type 63, WZ-131...) whose icons WG has not published yet — BlitzStars
// has no image for them either. The renderer swaps a broken icon for the
// built-in placeholder (onerror), and the URL stays in the table so the
// icon appears automatically once WG publishes it. Add new entries here
// ONLY from a verified source, never from a guess.
// 2.1.9: reserve tank metadata for tanks the WG encyclopedia does not
// know at all (same table as web 2.1.8.7). Systemic cause: the encyclopedia
// only lists vehicles in the CURRENT RELEASED game data on WG's API side —
// vehicles in testing, newly added but not yet published to the API,
// removed or event-only are absent, while tanks/stats still returns their
// battle stats. Source: BlitzKit public tank definitions
// (https://api.blitzkit.app/definitions/tanks.pb, game 11.22.0.1379),
// decoded 2026-12-09 — ALL 742 tanks: [tank_id, English name (matches WG
// encyclopedia names), tier, nation, class]. Icons: BlitzKit per-tank
// renders big.webp — теперь локально в комплекте
// (assets/offline/tanks/big/<id>.webp); проверено 2026-12-09: 742 из 742,
// INCLUDING the
// newest tanks (BZ-75, Rinoceronte, Type 63, WZ-131) whose icons WG's own
// glossary CDN has not published yet (547 of 742 there; BlitzStars has
// no image for them either). The renderer swaps a broken icon for the
// built-in placeholder (onerror). Add new entries here ONLY from a
// verified source, never from a guess.
// 2.1.9: BlitzKit SMALL icons are dark silhouettes by design (a
// monochrome contour); the BIG ones are full-colour 3D renders. Verified
// 2026-12-09: big icons exist for ALL 742 tanks (incl. the newest
// BZ-75 / Rinoceronte), so the app always uses 'big' for display — the
// user saw dark silhouettes (R. Otsu, Vz. 55, B-C Bourrasque, Medium I,
// NC-31, ...) exactly because the small icon was used before.
// 2.2.6: иконки лежат в комплекте (assets/offline/tanks/big/<id>.webp) —
// тот же big.webp, но локально, без CDN BlitzKit (11 дек 2026).
function blitzkitTankIcon(id, size) {
  return '../assets/offline/tanks/big/' + id + '.webp';
}
const FALLBACK_TANKS = [[1,"T-34",5,"ussr","mediumTank"],[17,"Pz. IV G",5,"germany","mediumTank"],[33,"T14",5,"usa","heavyTank"],[49,"Type 59",8,"china","mediumTank"],[81,"Medium I",1,"uk","mediumTank"],[113,"Vindicator UM",7,"other","AT-SPG"],[257,"SU-85",5,"ussr","AT-SPG"],[289,"M3 Stuart",2,"usa","lightTank"],[321,"D2",3,"france","heavyTank"],[337,"Medium II",2,"uk","mediumTank"],[353,"Chi-Ni",2,"japan","mediumTank"],[385,"Progetto 65",10,"european","mediumTank"],[513,"IS",7,"ussr","heavyTank"],[529,"Tiger I",7,"germany","heavyTank"],[545,"T1",1,"usa","lightTank"],[577,"FT",1,"france","lightTank"],[593,"Sherman Firefly",6,"uk","mediumTank"],[609,"R. Otsu",1,"japan","lightTank"],[625,"Strv 74A2",6,"other","mediumTank"],[641,"Standard B",9,"european","mediumTank"],[769,"BT-7",3,"ussr","lightTank"],[785,"Pz. 35 (t)",2,"germany","lightTank"],[801,"M6",6,"usa","heavyTank"],[817,"WZ-111",8,"china","heavyTank"],[849,"Matilda",4,"uk","heavyTank"],[865,"Ha-Go",1,"japan","lightTank"],[881,"Edelweiss",7,"other","mediumTank"],[897,"P.44 Pantera",8,"european","mediumTank"],[1025,"BT-2",2,"ussr","lightTank"],[1041,"StuG III G",5,"germany","AT-SPG"],[1057,"M4 Sherman",5,"usa","mediumTank"],[1073,"T-34-1",7,"china","mediumTank"],[1089,"B1",4,"france","heavyTank"],[1105,"Cromwell",6,"uk","mediumTank"],[1121,"Chi-Ri",7,"japan","mediumTank"],[1137,"Predator UM",7,"other","heavyTank"],[1153,"P.43 ter",7,"european","mediumTank"],[1297,"Panther",7,"germany","mediumTank"],[1313,"M4A3E8",6,"usa","mediumTank"],[1329,"NC-31",1,"china","lightTank"],[1361,"Churchill Mk. VI",6,"uk","heavyTank"],[1377,"Chi-Nu",5,"japan","mediumTank"],[1393,"Nameless",7,"other","heavyTank"],[1409,"P.43 bis",6,"european","mediumTank"],[1537,"T-28 mod. 1940",4,"ussr","mediumTank"],[1553,"Jg.Pz. IV",6,"germany","AT-SPG"],[1569,"T20",7,"usa","mediumTank"],[1585,"T-34-2",8,"china","mediumTank"],[1601,"D1",2,"france","lightTank"],[1617,"Sherman V",5,"uk","mediumTank"],[1633,"Chi-He",4,"japan","mediumTank"],[1649,"Helsing",7,"other","AT-SPG"],[1665,"Lago",4,"european","mediumTank"],[1809,"Hetzer",4,"germany","AT-SPG"],[1825,"M2 Light",1,"usa","lightTank"],[1841,"WZ-120",9,"china","mediumTank"],[1857,"B-C 25 t AP",9,"france","lightTank"],[1889,"Chi-To",6,"japan","mediumTank"],[1905,"O-47",8,"other","mediumTank"],[1921,"Strv m/42",5,"european","mediumTank"],[2049,"A-20",4,"ussr","lightTank"],[2065,"Pz. II",1,"germany","lightTank"],[2097,"WZ-111 1-4",9,"china","heavyTank"],[2129,"Crusader",5,"uk","lightTank"],[2145,"Chi-Ha",3,"japan","mediumTank"],[2161,"WZ Blaze",7,"other","AT-SPG"],[2177,"14TP",3,"european","lightTank"],[2305,"SU-152",7,"ussr","AT-SPG"],[2321,"VK 36.01 H",6,"germany","heavyTank"],[2353,"VAE Type B",1,"china","lightTank"],[2369,"FCM 36 Pak 40",3,"france","AT-SPG"],[2385,"Medium III",3,"uk","mediumTank"],[2401,"Ke-Ni",3,"japan","lightTank"],[2433,"10TP",2,"european","lightTank"],[2561,"T-34-85",6,"ussr","mediumTank"],[2577,"VK 30.01 H",5,"germany","heavyTank"],[2593,"T30",9,"usa","AT-SPG"],[2609,"Type 64",6,"china","lightTank"],[2625,"ARL 44",6,"france","heavyTank"],[2657,"STA-1",8,"japan","mediumTank"],[2689,"Vickers Mk. F",1,"european","lightTank"],[2817,"KV-1S",6,"ussr","heavyTank"],[2849,"T34",8,"usa","heavyTank"],[2865,"WZ-110",8,"china","heavyTank"],[2881,"AMX 40",4,"france","mediumTank"],[2897,"Churchill I",5,"uk","heavyTank"],[2913,"Ke-Ho",4,"japan","lightTank"],[2945,"Progetto 46",8,"european","mediumTank"],[3073,"T-46",3,"ussr","lightTank"],[3089,"L.Tr.",1,"germany","lightTank"],[3105,"M3 Lee",4,"usa","mediumTank"],[3121,"M5A1 Stuart",4,"china","lightTank"],[3137,"AMX 50 100",8,"france","heavyTank"],[3153,"Black Prince",7,"uk","heavyTank"],[3201,"50TP prototyp",9,"european","heavyTank"],[3329,"MS-1 mod. 1",1,"ussr","lightTank"],[3345,"Pz. 38 (t)",3,"germany","lightTank"],[3361,"T1 Heavy",5,"usa","heavyTank"],[3377,"WZ-131",7,"china","lightTank"],[3425,"Type 61",9,"japan","mediumTank"],[3457,"Emil I",8,"european","heavyTank"],[3585,"SU-100",6,"ussr","AT-SPG"],[3601,"Pz.Jäg. I",2,"germany","AT-SPG"],[3633,"IS-2",7,"china","heavyTank"],[3649,"B-C 25 t",10,"france","lightTank"],[3681,"STB-1",10,"japan","mediumTank"],[3697,"Lupus",7,"other","heavyTank"],[3713,"Strv 74",6,"european","mediumTank"],[3857,"JPanther",7,"germany","AT-SPG"],[3873,"T29",7,"usa","heavyTank"],[3889,"WZ-132",8,"china","lightTank"],[3905,"AMX 50 120",9,"france","heavyTank"],[3921,"Caernarvon",8,"uk","heavyTank"],[3937,"Ho-Ri",10,"japan","AT-SPG"],[3953,"T 55A",9,"other","mediumTank"],[3969,"Leo",7,"european","mediumTank"],[4113,"VK 30.02 D",7,"germany","mediumTank"],[4145,"WZ-121",10,"china","mediumTank"],[4193,"Ho-Ri T.II",9,"japan","AT-SPG"],[4209,"WarDuck",1,"other","mediumTank"],[4225,"Emil II",9,"european","heavyTank"],[4353,"T-44",8,"ussr","mediumTank"],[4369,"Pz. III",3,"germany","mediumTank"],[4385,"T32",8,"usa","heavyTank"],[4401,"Chi-Ha",3,"china","mediumTank"],[4417,"AMX M4 mle. 54",10,"france","heavyTank"],[4433,"Conqueror",9,"uk","heavyTank"],[4449,"IS-2 Pravda SP",7,"japan","heavyTank"],[4465,"Hafen",7,"other","mediumTank"],[4481,"Kranvagn",10,"european","heavyTank"],[4609,"T-26",1,"ussr","lightTank"],[4657,"Type T-34",5,"china","mediumTank"],[4689,"Churchill VII",6,"uk","heavyTank"],[4705,"Firefly Saunders SP",6,"japan","mediumTank"],[4721,"Gravedigger",7,"other","heavyTank"],[4737,"EMIL 1951",8,"european","heavyTank"],[4881,"Pz. III A",3,"germany","lightTank"],[4897,"M2 Medium",3,"usa","mediumTank"],[4913,"59-16",6,"china","lightTank"],[4929,"AMX 13 90",8,"france","lightTank"],[4945,"Valentine Mk. IX",4,"uk","lightTank"],[4961,"Ho-Ri T.I",8,"japan","AT-SPG"],[4977,"Scavenger",5,"other","mediumTank"],[4993,"P.43/06 ann.",6,"european","mediumTank"],[5121,"AT-1",2,"ussr","AT-SPG"],[5137,"Tiger II",8,"germany","heavyTank"],[5153,"M5 Stuart",3,"usa","lightTank"],[5169,"Type 58",6,"china","mediumTank"],[5185,"AMX 13 75",7,"france","lightTank"],[5201,"Cruiser I",2,"uk","lightTank"],[5217,"Chi-To SPG",7,"japan","AT-SPG"],[5233,"Smasher",7,"other","heavyTank"],[5249,"Pudel",6,"european","mediumTank"],[5377,"IS-3",8,"ussr","heavyTank"],[5393,"Leopard",5,"germany","lightTank"],[5409,"M7",4,"usa","mediumTank"],[5425,"WZ-113",10,"china","heavyTank"],[5441,"AMX 30 1er prot.",9,"france","mediumTank"],[5457,"Comet",7,"uk","mediumTank"],[5473,"Mitsu 108",5,"japan","heavyTank"],[5489,"Y5 T-34",5,"other","mediumTank"],[5505,"TVP T 50/51",10,"european","mediumTank"],[5665,"T2 Medium",2,"usa","mediumTank"],[5681,"121B",10,"china","mediumTank"],[5713,"Centurion 7/1",9,"uk","mediumTank"],[5729,"Ju-Nu",6,"japan","heavyTank"],[5745,"Y5 Firefly",6,"other","mediumTank"],[5761,"Škoda T 50",9,"european","mediumTank"],[5889,"KV-3",7,"ussr","heavyTank"],[5921,"Pershing",8,"usa","mediumTank"],[5937,"59-Patton",9,"china","mediumTank"],[5953,"AMX 38",2,"france","mediumTank"],[5969,"Centurion I",8,"uk","mediumTank"],[5985,"Ju-To",7,"japan","heavyTank"],[6001,"Y5 ELC bis",7,"other","mediumTank"],[6017,"TVP VTU",8,"european","mediumTank"],[6145,"IS-4",10,"ussr","heavyTank"],[6161,"Luchs",4,"germany","lightTank"],[6177,"T18",2,"usa","AT-SPG"],[6193,"T-34-3",9,"china","mediumTank"],[6209,"AMX 50 B",10,"france","heavyTank"],[6225,"FV215b",10,"uk","heavyTank"],[6241,"Chi-Se",8,"japan","heavyTank"],[6257,"M4/FL10",7,"other","mediumTank"],[6273,"T-34/100",7,"european","mediumTank"],[6401,"SU-76",3,"ussr","AT-SPG"],[6417,"Pz. III/IV",5,"germany","mediumTank"],[6433,"T82",3,"usa","AT-SPG"],[6449,"WZ-113G FT",10,"china","AT-SPG"],[6465,"AMX 12 t",6,"france","lightTank"],[6481,"Covenanter",4,"uk","lightTank"],[6497,"Type 68",9,"japan","heavyTank"],[6529,"Škoda T 25",6,"european","mediumTank"],[6657,"T-43",7,"ussr","mediumTank"],[6673,"Marder II",3,"germany","AT-SPG"],[6689,"T49 A",7,"usa","lightTank"],[6705,"LT vz. 38",2,"china","lightTank"],[6721,"BDR G1 B",5,"france","heavyTank"],[6753,"Type 71",10,"japan","heavyTank"],[6785,"Škoda T 27",9,"european","mediumTank"],[6913,"SU-85B",4,"ussr","AT-SPG"],[6929,"Maus",10,"germany","heavyTank"],[6945,"Wolverine",5,"usa","AT-SPG"],[6961,"WZ-120-1G FT",8,"china","AT-SPG"],[6977,"AMX M4 45",7,"france","heavyTank"],[6993,"Cruiser II",1,"uk","lightTank"],[7009,"Type 57",8,"japan","heavyTank"],[7025,"Vulcan",7,"other","heavyTank"],[7041,"Turbo",6,"european","mediumTank"],[7169,"IS-7",10,"ussr","heavyTank"],[7185,"VK 30.01 P",6,"germany","mediumTank"],[7201,"Jackson",6,"usa","AT-SPG"],[7217,"WZ-112-2",8,"china","heavyTank"],[7249,"FV4202",10,"uk","mediumTank"],[7265,"Ferrum",6,"japan","heavyTank"],[7281,"Lycan",7,"other","heavyTank"],[7297,"60TP Lewandowskiego",10,"european","heavyTank"],[7425,"ISU-152",8,"ussr","AT-SPG"],[7441,"VK 45.02 B",9,"germany","heavyTank"],[7473,"T-34-2G FT",7,"china","AT-SPG"],[7505,"Cruiser IV",3,"uk","mediumTank"],[7521,"Type 5 Ka-Ri",8,"japan","AT-SPG"],[7537,"Nightmare",5,"other","AT-SPG"],[7553,"50TP Tyszkiewicza",9,"european","heavyTank"],[7697,"Ferdinand",8,"germany","AT-SPG"],[7713,"T40",4,"usa","AT-SPG"],[7729,"WZ-131G FT",6,"china","AT-SPG"],[7745,"FT AC",2,"france","AT-SPG"],[7761,"Cruiser III",2,"uk","mediumTank"],[7777,"Type 63",8,"japan","heavyTank"],[7793,"Annihilator",7,"other","heavyTank"],[7809,"53TP Markowskiego",8,"european","heavyTank"],[7937,"T-54",9,"ussr","mediumTank"],[7953,"Jagdtiger",9,"germany","AT-SPG"],[7985,"WZ-111-1G FT",8,"china","AT-SPG"],[8001,"Lorraine 40 t",8,"france","mediumTank"],[8017,"Valentine AT",3,"uk","AT-SPG"],[8033,"Type 5 Heavy",10,"japan","heavyTank"],[8049,"Spike",5,"other","mediumTank"],[8065,"40TP Habicha",6,"european","heavyTank"],[8193,"Obj. 704",9,"ussr","AT-SPG"],[8209,"Pz. 38 nA",4,"germany","lightTank"],[8225,"T28",8,"usa","AT-SPG"],[8241,"WZ-111G FT",9,"china","AT-SPG"],[8257,"UE 57",3,"france","AT-SPG"],[8273,"UC 2-pdr",2,"uk","AT-SPG"],[8289,"Type 95 Ji-Ro",8,"japan","AT-SPG"],[8305,"Titan H-Nd",7,"other","heavyTank"],[8321,"45TP Habicha",7,"european","heavyTank"],[8465,"Panther II",8,"germany","mediumTank"],[8497,"WZ-111 5A",10,"china","heavyTank"],[8513,"AMX 30 B",10,"france","mediumTank"],[8529,"AT 15",8,"uk","AT-SPG"],[8561,"Titan T24 57",6,"other","lightTank"],[8577,"Lansen C",8,"european","mediumTank"],[8737,"T95",9,"usa","AT-SPG"],[8753,"M41D",7,"china","lightTank"],[8785,"AT 2",5,"uk","AT-SPG"],[8801,"O-I Experimental",5,"japan","heavyTank"],[8817,"Titan Mk. I",5,"other","lightTank"],[8833,"Spark",6,"european","mediumTank"],[8961,"KV-13",7,"ussr","mediumTank"],[8993,"M46 Patton",9,"usa","mediumTank"],[9009,"Ox",6,"china","mediumTank"],[9041,"Alecto",4,"uk","AT-SPG"],[9057,"Type 5 H Zetsu",10,"japan","heavyTank"],[9073,"Titan-54d",8,"other","mediumTank"],[9089,"Škoda T 56",8,"european","heavyTank"],[9217,"IS-6",8,"ussr","heavyTank"],[9249,"T25 AT",7,"usa","AT-SPG"],[9297,"FV215b 183",10,"uk","AT-SPG"],[9313,"Type 4 Heavy",9,"japan","heavyTank"],[9329,"Titan-150",6,"other","heavyTank"],[9345,"Svear",7,"european","mediumTank"],[9489,"E 100",10,"germany","heavyTank"],[9505,"M103",9,"usa","heavyTank"],[9521,"WZ-122 TM",8,"china","mediumTank"],[9553,"AT 8",6,"uk","AT-SPG"],[9569,"O-Ni",7,"japan","heavyTank"],[9601,"CS-52 LIS",7,"european","mediumTank"],[9745,"E 75",9,"germany","heavyTank"],[9761,"Chaffee",6,"usa","lightTank"],[9777,"WZ-114",9,"china","heavyTank"],[9793,"SAu 40",4,"france","AT-SPG"],[9809,"Churchill GC",6,"uk","AT-SPG"],[9825,"O-Ho",8,"japan","heavyTank"],[9841,"Rover",6,"other","lightTank"],[9857,"Škoda T 45",7,"european","heavyTank"],[9985,"SU-101",8,"ussr","AT-SPG"],[10001,"VK 28.01",6,"germany","lightTank"],[10017,"M4A3E2",6,"usa","mediumTank"],[10033,"WZ-132A",9,"china","lightTank"],[10049,"S35 CA",5,"france","AT-SPG"],[10065,"AT 7",7,"uk","AT-SPG"],[10081,"O-I",6,"japan","heavyTank"],[10097,"Medjay",5,"other","heavyTank"],[10113,"Carro 45t",10,"european","mediumTank"],[10241,"SU-100M1",7,"ussr","AT-SPG"],[10257,"E 50",9,"germany","mediumTank"],[10273,"M8A1",4,"usa","AT-SPG"],[10289,"WZ-132-1",10,"china","lightTank"],[10337,"Kame",9,"japan","mediumTank"],[10353,"Pharaoh",7,"other","heavyTank"],[10369,"Minotauro",10,"european","AT-SPG"],[10497,"KV-2",6,"ussr","heavyTank"],[10513,"VK 45.02 A",8,"germany","heavyTank"],[10529,"T67",5,"usa","AT-SPG"],[10545,"Wind",6,"china","lightTank"],[10609,"Magnate",7,"other","mediumTank"],[10625,"CC 1 Mk. 2",9,"european","AT-SPG"],[10753,"ST-I",9,"ussr","heavyTank"],[10769,"Tiger (P)",7,"germany","heavyTank"],[10785,"T110E5",10,"usa","heavyTank"],[10801,"Panlong",6,"china","AT-SPG"],[10817,"AMX AC 46",7,"france","AT-SPG"],[10865,"Fixer",8,"other","mediumTank"],[10881,"SMV CC-64",8,"european","AT-SPG"],[11009,"KV-4",8,"ussr","heavyTank"],[11025,"St. Emil",7,"germany","AT-SPG"],[11041,"T25/2",7,"usa","AT-SPG"],[11057,"114 SP2",10,"china","heavyTank"],[11073,"Foch",9,"france","AT-SPG"],[11121,"Regressor",9,"other","heavyTank"],[11137,"SMV CC-56",7,"european","AT-SPG"],[11265,"T-150",6,"ussr","heavyTank"],[11281,"Kpz 70",10,"germany","heavyTank"],[11297,"T28 Prot.",8,"usa","AT-SPG"],[11313,"Type 58 50-08",7,"china","mediumTank"],[11377,"Basilisk",7,"other","mediumTank"],[11393,"Bassotto",6,"european","AT-SPG"],[11521,"IS-8",9,"ussr","heavyTank"],[11537,"JPanther II",8,"germany","AT-SPG"],[11553,"Hellcat",6,"usa","AT-SPG"],[11569,"BZ-58-2",9,"china","heavyTank"],[11585,"ARL V39",6,"france","AT-SPG"],[11633,"Forest Witch",7,"other","heavyTank"],[11649,"Semovente M41",5,"european","AT-SPG"],[11777,"KV-1",5,"ussr","heavyTank"],[11793,"Nashorn",6,"germany","AT-SPG"],[11809,"T23E3",7,"usa","mediumTank"],[11825,"BZ-75",10,"china","heavyTank"],[11889,"Nebulon",8,"other","mediumTank"],[11905,"Shadowhunter",6,"european","mediumTank"],[12033,"SU-122-54",9,"ussr","AT-SPG"],[12049,"Jg.Pz. E 100",10,"germany","AT-SPG"],[12065,"T95E2",8,"usa","mediumTank"],[12081,"BZ-68",9,"china","heavyTank"],[12097,"AMX AC 48",8,"france","AT-SPG"],[12145,"Glacier",9,"other","mediumTank"],[12161,"Strv K",10,"european","heavyTank"],[12305,"E 50 M",10,"germany","mediumTank"],[12321,"T6E1 Grizzly",4,"usa","mediumTank"],[12337,"BZ-58",7,"china","heavyTank"],[12417,"Bisonte C45",8,"european","heavyTank"],[12545,"K-91",9,"ussr","heavyTank"],[12593,"BZ-166",8,"china","heavyTank"],[12657,"Titan Charioteer",8,"other","AT-SPG"],[12673,"Tornvagn",9,"european","heavyTank"],[12849,"116-F3",10,"china","heavyTank"],[12913,"Groundtank",8,"other","heavyTank"],[12929,"TNH T Vz. 51",9,"european","heavyTank"],[13073,"Pz. II G",3,"germany","lightTank"],[13089,"T110E4",10,"usa","AT-SPG"],[13105,"BZ-176",9,"china","heavyTank"],[13169,"AC Wedge",4,"other","heavyTank"],[13185,"Vz. 55",10,"european","heavyTank"],[13329,"D.W. 2",4,"germany","heavyTank"],[13345,"T26E4",8,"usa","mediumTank"],[13425,"AC Highlander",5,"other","heavyTank"],[13441,"Aeonix",6,"european","mediumTank"],[13569,"Obj. 268",10,"ussr","AT-SPG"],[13617,"Type 59 spc",8,"china","mediumTank"],[13681,"AC Ocelote",6,"other","heavyTank"],[13697,"TNH 105/1000",8,"european","heavyTank"],[13825,"T-62A",10,"ussr","mediumTank"],[13841,"Indien-Pz.",8,"germany","mediumTank"],[13857,"T110E3",10,"usa","AT-SPG"],[13873,"BZ-74-1",9,"china","heavyTank"],[13889,"Foch 155",10,"france","AT-SPG"],[13937,"AC Rebelde",7,"other","heavyTank"],[13953,"Vz. 44-1",7,"european","heavyTank"],[14097,"VK 30.01 D",6,"germany","mediumTank"],[14113,"M48 Patton",10,"usa","mediumTank"],[14129,"BZT-70",10,"china","heavyTank"],[14145,"AMX ELC bis",5,"france","lightTank"],[14193,"Silencer",7,"other","AT-SPG"],[14209,"Škoda P-JS",6,"european","heavyTank"],[14337,"Obj. 263",10,"ussr","AT-SPG"],[14385,"WZ-120G FT",9,"china","AT-SPG"],[14449,"Swindler",8,"other","lightTank"],[14465,"DS PZInż",5,"european","mediumTank"],[14609,"Leopard 1",10,"germany","mediumTank"],[14625,"T69",8,"usa","mediumTank"],[14705,"Fänrik",9,"other","heavyTank"],[14721,"Strv 81",8,"european","mediumTank"],[14865,"Leopard PT A",9,"germany","mediumTank"],[14881,"T57 Heavy",10,"usa","heavyTank"],[14961,"Mutant",7,"other","mediumTank"],[14977,"CS-63",10,"european","mediumTank"],[15137,"T21",6,"usa","lightTank"],[15217,"AC Forger",6,"other","heavyTank"],[15233,"CS-59",9,"european","mediumTank"],[15393,"T54E1",9,"usa","mediumTank"],[15409,"ZQ-90",8,"china","mediumTank"],[15441,"Chieftain",8,"uk","heavyTank"],[15473,"Endurance",7,"other","lightTank"],[15489,"CS-53",8,"european","mediumTank"],[15617,"Obj. 907",10,"ussr","mediumTank"],[15649,"T71",7,"usa","lightTank"],[15697,"Chieftain Mk. 6",10,"uk","heavyTank"],[15729,"TSL-7 Defender",8,"other","mediumTank"],[15745,"CS-44",7,"european","mediumTank"],[15889,"VK 30.02 M",6,"germany","mediumTank"],[15905,"M60",10,"usa","mediumTank"],[15937,"R35",1,"france","mediumTank"],[15953,"FV201 (A45)",7,"uk","heavyTank"],[15985,"Toxique",8,"other","mediumTank"],[16001,"B.U.G.I.",6,"european","mediumTank"],[16145,"Pz.Sfl. IVc",5,"germany","AT-SPG"],[16193,"M4A1 Rev.",8,"france","mediumTank"],[16241,"Rammer",7,"other","heavyTank"],[16257,"Outcast",6,"european","heavyTank"],[16401,"WT auf Pz. IV",9,"germany","AT-SPG"],[16449,"AMX 13 57",7,"france","lightTank"],[16497,"E-10",7,"other","heavyTank"],[16513,"ShPTK-TVP 100",8,"european","AT-SPG"],[16641,"MT-25",6,"ussr","lightTank"],[16657,"Rhm.-B. WT",8,"germany","AT-SPG"],[16673,"T37",6,"usa","lightTank"],[16705,"AMX M4 49",8,"france","heavyTank"],[16753,"DTH-STR",8,"other","AT-SPG"],[16769,"SMV Vipera",8,"european","AT-SPG"],[16897,"Obj. 140",10,"ussr","mediumTank"],[17009,"KV-JR",9,"other","heavyTank"],[17025,"Progetto CC55 mod. 54",8,"european","heavyTank"],[17169,"Pz. IV A",3,"germany","mediumTank"],[17217,"Eraser BP44",6,"france","heavyTank"],[17233,"Conway",9,"uk","AT-SPG"],[17265,"Souleater",8,"other","AT-SPG"],[17281,"Progetto C50 mod. 66",9,"european","heavyTank"],[17425,"Pz. IV D",4,"germany","mediumTank"],[17473,"AMX Defender",8,"france","lightTank"],[17489,"Charioteer",8,"uk","AT-SPG"],[17521,"Lightbringer",7,"other","heavyTank"],[17537,"Carro d'assalto P.88",7,"european","heavyTank"],[17729,"Somua SM",9,"france","heavyTank"],[17745,"FV217 Badger",10,"uk","AT-SPG"],[17777,"Titan Strife",8,"other","heavyTank"],[17793,"Rinoceronte",10,"european","heavyTank"],[17953,"M41 Bulldog",7,"usa","lightTank"],[17985,"Bretagne Panther",6,"france","mediumTank"],[18001,"FV4005",10,"uk","AT-SPG"],[18033,"Hazard I",7,"other","mediumTank"],[18049,"Lion",10,"european","mediumTank"],[18177,"T-54 ltwt.",8,"ussr","lightTank"],[18209,"T49",8,"usa","lightTank"],[18241,"B-C Bourrasque",8,"france","mediumTank"],[18257,"Challenger",7,"uk","AT-SPG"],[18289,"Quetzal",8,"other","heavyTank"],[18305,"SDP 40 Zadymka",5,"european","AT-SPG"],[18433,"LTTB",7,"ussr","lightTank"],[18449,"Ru 251",8,"germany","lightTank"],[18497,"Lorraine Fearless",8,"france","mediumTank"],[18513,"Chimera",8,"uk","mediumTank"],[18545,"Argonaut",9,"other","AT-SPG"],[18561,"SDP 44 Burza",6,"european","AT-SPG"],[18689,"T-70/57",3,"ussr","lightTank"],[18753,"AMX CDA 105",8,"france","AT-SPG"],[18769,"Action X",8,"uk","heavyTank"],[18801,"mau5Tank",9,"other","mediumTank"],[18817,"SDP 57 Gowika",7,"european","AT-SPG"],[18945,"ISU-130",8,"ussr","AT-SPG"],[18961,"SP I C",7,"germany","lightTank"],[18977,"T95E6",10,"usa","heavyTank"],[19009,"AMXmas",6,"france","lightTank"],[19025,"Defender Mk. 1",8,"uk","mediumTank"],[19057,"Destiny",9,"other","heavyTank"],[19073,"SDP 58 Kilana",8,"european","AT-SPG"],[19217,"Grille 15",10,"germany","AT-SPG"],[19233,"Chrysler K",8,"usa","heavyTank"],[19265,"Charles",6,"france","AT-SPG"],[19281,"Super Conqueror",10,"uk","heavyTank"],[19313,"Prowler",8,"other","heavyTank"],[19329,"SDP 60 Gonkiewicza",9,"european","AT-SPG"],[19473,"Krupp-38(D)",5,"germany","mediumTank"],[19489,"T28 Defender",8,"usa","AT-SPG"],[19521,"B-C 25 t Avenir",9,"france","lightTank"],[19537,"Vickers Light",10,"uk","lightTank"],[19569,"AC Sterope",9,"other","heavyTank"],[19585,"NC 70 Błyskawica",10,"european","AT-SPG"],[19713,"Loza's Sherman",6,"ussr","mediumTank"],[19729,"Tiger 131",6,"germany","heavyTank"],[19745,"T26E5",8,"usa","heavyTank"],[19777,"A.P. AMX 30",8,"france","mediumTank"],[19793,"Vickers CR",9,"uk","lightTank"],[19825,"AC Atlas",10,"other","heavyTank"],[19841,"SDP wz 66 Grom",8,"european","AT-SPG"],[19969,"T-22 medium",10,"ussr","mediumTank"],[19985,"Skorpion G",8,"germany","AT-SPG"],[20001,"T92E1",9,"usa","lightTank"],[20033,"Char Futur 4",9,"france","mediumTank"],[20049,"FV301",8,"uk","lightTank"],[20081,"AC Celeno",9,"other","heavyTank"],[20097,"Felice",10,"european","heavyTank"],[20257,"Sheridan",10,"usa","lightTank"],[20289,"Pirate",6,"france","AT-SPG"],[20305,"Centurion Mk. 5/1",8,"uk","mediumTank"],[20337,"AC Taygete",8,"other","heavyTank"],[20481,"Obj. 252U",8,"ussr","heavyTank"],[20497,"VK 100.01 (P)",8,"germany","heavyTank"],[20513,"T54E2",8,"usa","heavyTank"],[20545,"Renault G1",5,"france","heavyTank"],[20561,"Turtle Mk. I",8,"uk","AT-SPG"],[20593,"AC Pleione",8,"other","heavyTank"],[20737,"SU-130PM",8,"ussr","AT-SPG"],[20753,"Mäuschen",9,"germany","heavyTank"],[20769,"T25 Pilot 1",8,"usa","mediumTank"],[20801,"Lorraine 50 t",9,"france","heavyTank"],[20817,"Explorer",6,"uk","mediumTank"],[20849,"FVE Defender",9,"other","mediumTank"],[20993,"T-2020",9,"ussr","heavyTank"],[21009,"Panzer 58",8,"germany","mediumTank"],[21025,"T26E3 Eagle 7",7,"usa","mediumTank"],[21057,"Projet Murat",10,"france","mediumTank"],[21073,"Dreadnought",6,"uk","AT-SPG"],[21105,"AC-07V Merope",7,"other","heavyTank"],[21249,"Thunder",6,"ussr","heavyTank"],[21265,"VK 168.01 (P)",9,"germany","heavyTank"],[21281,"Rudolph",6,"usa","mediumTank"],[21313,"AMX 13 M24",7,"france","mediumTank"],[21329,"GSOR 1008",8,"uk","AT-SPG"],[21361,"Herdbreaker",9,"other","mediumTank"],[21505,"T-44-85",7,"ussr","mediumTank"],[21521,"E 75 TS",9,"germany","heavyTank"],[21569,"ERAC 105 Proto",8,"france","mediumTank"],[21585,"Blasteroid",6,"uk","heavyTank"],[21617,"Biter",8,"other","mediumTank"],[21761,"STG",8,"ussr","mediumTank"],[21777,"VK 90.01 (P)",10,"germany","heavyTank"],[21793,"Sheridan Missile",10,"usa","lightTank"],[21825,"Projet Louis",9,"france","mediumTank"],[21841,"Caliban",8,"uk","heavyTank"],[21889,"56TP",8,"european","heavyTank"],[22033,"Agent",6,"germany","lightTank"],[22049,"Magnus",6,"usa","heavyTank"],[22081,"ELC AMX-901",8,"france","lightTank"],[22097,"Churchill VIII",6,"uk","heavyTank"],[22129,"AC Teichos",10,"other","mediumTank"],[22145,"Bofors Triton",8,"european","mediumTank"],[22273,"Obj. 260",10,"ussr","heavyTank"],[22305,"AE Phase I",9,"usa","heavyTank"],[22337,"Sentinelle",8,"france","heavyTank"],[22353,"Churchill W",6,"uk","heavyTank"],[22385,"Titan JPanther II",8,"other","AT-SPG"],[22401,"Ambassador",9,"european","mediumTank"],[22529,"LT-432",8,"ussr","lightTank"],[22545,"Kanonenjagdpanzer",9,"germany","AT-SPG"],[22561,"TS-5",8,"usa","AT-SPG"],[22609,"Caernarvon Defender",8,"uk","heavyTank"],[22641,"Convoyer",8,"other","heavyTank"],[22657,"Toro",9,"european","heavyTank"],[22785,"Triumphant",6,"ussr","mediumTank"],[22801,"Icebreaker",6,"germany","heavyTank"],[22817,"M-VI-Yoh",10,"usa","heavyTank"],[22849,"Brennos",8,"france","heavyTank"],[22865,"Charlemagne",8,"uk","heavyTank"],[22913,"Donnola",9,"european","lightTank"],[23041,"T-34 shielded",5,"ussr","mediumTank"],[23057,"Kunze Panzer",7,"germany","lightTank"],[23073,"M-V-Yoh",9,"usa","heavyTank"],[23105,"M47 Chevalier",10,"france","mediumTank"],[23121,"Cobra",9,"uk","mediumTank"],[23169,"Husarz",9,"european","heavyTank"],[23297,"Object 244",6,"ussr","heavyTank"],[23313,"Kpz 50 t",10,"germany","mediumTank"],[23329,"M-III-Yoh",8,"usa","heavyTank"],[23377,"FV1066 Senlac",8,"uk","lightTank"],[23425,"Zmije",10,"european","AT-SPG"],[23553,"MS-1",2,"ussr","lightTank"],[23569,"Pz. IV Gargoyle",5,"germany","mediumTank"],[23585,"M-VII-Yoh",7,"usa","heavyTank"],[23617,"Lorraine 120 Alby",9,"france","AT-SPG"],[23633,"A25 Harry Hopkins I",5,"uk","mediumTank"],[23681,"TBT",9,"european","heavyTank"],[23809,"Object 84",9,"ussr","lightTank"],[23825,"Steyr WT",7,"germany","AT-SPG"],[23841,"Super Hellcat",7,"usa","AT-SPG"],[23889,"FV4201 Chieftain Proto",9,"uk","heavyTank"],[24065,"LTG",7,"ussr","lightTank"],[24081,"U-Panzer",6,"germany","mediumTank"],[24097,"BLTZ9000",6,"usa","mediumTank"],[24145,"GSOR Fearless",8,"uk","AT-SPG"],[24177,"LEY-1 Defender",8,"other","lightTank"],[24321,"T-100 LT",10,"ussr","lightTank"],[24337,"M48A2 Räumpanzer",8,"germany","mediumTank"],[24401,"Vickers MBT",9,"uk","mediumTank"],[24433,"Morbid",7,"other","mediumTank"],[24577,"Object 268/4",10,"ussr","AT-SPG"],[24593,"Keiler",8,"germany","heavyTank"],[24609,"Concept 1B",10,"usa","heavyTank"],[24657,"A46 Different",7,"uk","lightTank"],[24689,"星际猎人",9,"other","AT-SPG"],[24849,"Kryos",6,"germany","AT-SPG"],[24865,"Scepter",8,"usa","heavyTank"],[24913,"Nemesis",8,"uk","mediumTank"],[24945,"Titan AMX",8,"other","heavyTank"],[25089,"Object 752",9,"ussr","heavyTank"],[25105,"Barkhan",6,"germany","heavyTank"],[25121,"M46 Jaguar",9,"usa","mediumTank"],[25169,"GSOR the TANK",10,"uk","heavyTank"],[25201,"Relic D3",9,"other","AT-SPG"],[25345,"Object 274a",8,"ussr","mediumTank"],[25361,"WT Ritter",9,"germany","AT-SPG"],[25377,"T77",8,"usa","heavyTank"],[25601,"IS-2 shielded",7,"ussr","heavyTank"],[25617,"HWK 30",8,"germany","lightTank"],[25633,"M-IV-Y",8,"usa","heavyTank"],[25857,"Obj. 777 II",10,"ussr","heavyTank"],[25873,"Elefant",8,"germany","AT-SPG"],[25889,"Ranger",6,"usa","lightTank"],[25937,"Mark I Male",1,"uk","heavyTank"],[26113,"Object 452K",9,"ussr","heavyTank"],[26129,"Epsilon",6,"germany","AT-SPG"],[26145,"High Score",5,"usa","mediumTank"],[26193,"Cutter",8,"uk","lightTank"],[26369,"ST-62 Ver. 2",8,"ussr","mediumTank"],[26385,"Tiger Frontline",7,"germany","heavyTank"],[26401,"Enforcer",6,"usa","AT-SPG"],[26625,"T-34-85 Breakthrough",7,"ussr","mediumTank"],[26641,"Kpz 07 RH",8,"germany","mediumTank"],[26657,"ASTRON Rex",8,"usa","mediumTank"],[26881,"Obj. 590",8,"ussr","mediumTank"],[26897,"Kpz. Pr.68 (P)",8,"germany","mediumTank"],[26913,"Frosty",6,"usa","lightTank"],[27137,"K-2",8,"ussr","heavyTank"],[27153,"Aufkl. Panther",7,"germany","lightTank"],[27169,"Cyborg",6,"usa","heavyTank"],[27393,"Obj. Kust",8,"ussr","AT-SPG"],[27409,"Projekt Kpz. 07P(E)",9,"germany","heavyTank"],[27425,"TL-7-120",9,"usa","heavyTank"],[27665,"Schwarzpanzer 58",8,"germany","mediumTank"],[27681,"Pawlack Tank",6,"usa","heavyTank"],[27921,"Erich Konzept I",9,"germany","mediumTank"],[27937,"T49 Fearless",8,"usa","lightTank"],[28177,"LKpz.70 K",9,"germany","lightTank"],[28193,"TS-60",9,"usa","AT-SPG"],[28417,"KV-4 KTTS",8,"ussr","AT-SPG"],[28433,"HWK 12",9,"germany","lightTank"],[28449,"T42",7,"usa","mediumTank"],[28673,"IS-8 Taurus",9,"ussr","heavyTank"],[28689,"Rhm. Pzw.",10,"germany","lightTank"],[28705,"XM66F",10,"usa","AT-SPG"],[28945,"Waffen F1.0",10,"germany","AT-SPG"],[28961,"Sherman Easy 8",7,"usa","mediumTank"],[29201,"Tiger-Maus",9,"germany","heavyTank"],[29217,"MBT-B",9,"usa","heavyTank"],[29457,"VK 19.02“闪送宝”",8,"germany","lightTank"],[29473,"ATAC",9,"usa","lightTank"],[29713,"KJPZ TIII Jäger",9,"germany","AT-SPG"],[29985,"SPHT",10,"usa","heavyTank"],[30481,"Kpz 70 Missile",10,"germany","heavyTank"],[30753,"XM57",9,"usa","AT-SPG"],[31009,"Jezevec",8,"usa","mediumTank"],[51201,"KV-220 T",5,"ussr","heavyTank"],[51457,"Matilda IV",5,"ussr","mediumTank"],[51473,"Pz. V/IV",5,"germany","mediumTank"],[51489,"T2 Light",2,"usa","lightTank"],[51713,"Churchill III",5,"ussr","heavyTank"],[51729,"Pz. II J",3,"germany","lightTank"],[51745,"Ram II",5,"usa","mediumTank"],[51809,"Ke-Ni Otsu",3,"japan","lightTank"],[51985,"Pz. S35",3,"germany","mediumTank"],[52065,"Hetzer Kamesan SP",4,"japan","AT-SPG"],[52225,"BT-SV",3,"ussr","lightTank"],[52241,"Pz. B2",4,"germany","heavyTank"],[52257,"M4A2E4",5,"usa","mediumTank"],[52481,"Valentine II",4,"ussr","lightTank"],[52497,"Pz. 38H",2,"germany","lightTank"],[52513,"M6A2E1",7,"usa","heavyTank"],[52561,"Tortoise",9,"uk","AT-SPG"],[52737,"M3 Light",3,"ussr","lightTank"],[52769,"Locust",3,"usa","lightTank"],[52993,"A-32",4,"ussr","mediumTank"],[53025,"M6A2E1 EXP",8,"usa","heavyTank"],[53249,"KV-5",8,"ussr","heavyTank"],[53505,"T-127",3,"ussr","lightTank"],[53537,"T1E6",2,"usa","lightTank"],[53585,"Matilda BP",5,"uk","mediumTank"],[53761,"SU-85I",5,"ussr","AT-SPG"],[53841,"TOG II*",6,"uk","heavyTank"],[54097,"AT 15A",7,"uk","AT-SPG"],[54273,"SU-76I",3,"ussr","AT-SPG"],[54289,"Löwe",8,"germany","heavyTank"],[54353,"Excelsior",5,"uk","heavyTank"],[54529,"Tetrarch",2,"ussr","lightTank"],[54545,"T-25",5,"germany","mediumTank"],[54785,"SU-100Y",6,"ussr","AT-SPG"],[54801,"T-15",3,"germany","lightTank"],[54865,"Light VIC",2,"uk","lightTank"],[55057,"Pz. IV hydr.",5,"germany","mediumTank"],[55073,"T7 Car",2,"usa","lightTank"],[55297,"SU-122-44",7,"ussr","AT-SPG"],[55313,"JgTig.8,8 cm",8,"germany","AT-SPG"],[55889,"Cromwell B",6,"uk","mediumTank"],[56097,"Fury",6,"usa","mediumTank"],[56577,"LTP",3,"ussr","lightTank"],[56609,"T28 HTC",7,"usa","AT-SPG"],[57105,"Dicker Max",6,"germany","AT-SPG"],[57361,"Pz. IV S.",6,"germany","mediumTank"],[57617,"Panther/M10",7,"germany","mediumTank"],[58641,"VK 72.01 K",10,"germany","heavyTank"],[58881,"IS-5",8,"ussr","heavyTank"],[59137,"IS-2 (1945)",7,"ussr","heavyTank"],[59649,"ISU-122S",7,"ussr","AT-SPG"],[59665,"Großtraktor",3,"germany","heavyTank"],[59905,"T-54 mod. 1",8,"ussr","mediumTank"],[60161,"IS-2Sh",8,"ussr","heavyTank"],[60177,"Panther 8,8",8,"germany","mediumTank"],[60417,"IS-3 Defender",8,"ussr","heavyTank"],[60929,"BT-7 art.",3,"ussr","lightTank"],[62737,"leKpz M 41 90 mm",8,"germany","lightTank"],[62977,"T-44-100",8,"ussr","mediumTank"],[62993,"VK 45.03",7,"germany","heavyTank"],[63553,"AMX CDC",8,"france","mediumTank"],[63585,"Tiger Kuromorimine SP",6,"japan","heavyTank"],[63601,"Dracula",7,"other","mediumTank"],[63841,"Pz. IV Ankou SP",5,"japan","mediumTank"],[64001,"T-34-85 Rudy",7,"ussr","mediumTank"],[64017,"Tankenstein",7,"germany","heavyTank"],[64065,"FCM 50 t",8,"france","mediumTank"],[64081,"Mk I* Heavy Tank",1,"uk","heavyTank"],[64257,"T-34-85 Victory",6,"ussr","mediumTank"],[64273,"JgTig.8,8 cm (2015)",8,"germany","AT-SPG"],[64337,"AC IV Sentinel",6,"uk","mediumTank"],[64529,"E 25",7,"germany","AT-SPG"],[64561,"112 Glacial",8,"china","heavyTank"],[64593,"Angry Connor",5,"uk","AT-SPG"],[64769,"IS-6 Fearless",8,"ussr","heavyTank"],[64801,"T34 (1776)",8,"usa","heavyTank"],[64849,"AC 1 Sentinel",4,"uk","mediumTank"],[65329,"Type 62",7,"china","lightTank"],[65377,"Chi-Nu Kai",5,"japan","mediumTank"]];
const FALLBACK_TANK_META = {};
for (const r of FALLBACK_TANKS) {
  FALLBACK_TANK_META[String(r[0])] = { name: r[1], tier: r[2], nation: r[3], type: r[4], image: blitzkitTankIcon(r[0], 'big'), imageLarge: blitzkitTankIcon(r[0], 'big') };
}
async function fetchTankMeta(account, key, tankIds) {
  // 2.2.5 (п.191): фоновая проверка свежести энциклопедии (раз в сутки).
  fetchEncyclopediaInfo().catch(() => {});
  const cache = store.tankMeta || (store.tankMeta = {});
  const out = {};
  const missing = [];
  let cacheRepaired = false; // 2.1.9: small.webp -> big.webp в старом кэше
  // 2.2.4: нация — из ОДНОГО источника (энциклопедия WG). Запасная
  // таблица (FALLBACK_TANK_META) — только fallback, и её записи в
  // кэше НЕ авторитетны: при следующем запросе метаданных они
  // перепроверяются в энциклопедии, и если энциклопедия вернула
  // танк — её нация/имя/тип заменяют запасные. То же — для записей
  // без метки источника (сохранения до 2.2.4).
  for (const id of (tankIds || [])) {
    const k = String(id);
    // 2.1.9: a cached entry without a name ('Неизвестный танк' from older
    // versions) is stale — drop it and re-resolve via the reserve table
    // below, otherwise the bad cache would show the tank as unknown
    // forever (and block the table step). Also backfill a missing icon.
    if (cache[k] && cache[k].name && cache[k].name !== 'Неизвестный танк' && cache[k].source === 'encyclopedia') {
      out[k] = cache[k];
      // 2.1.9: чиним кэш старых версий (главная причина силуэта ИС-7):
      // там могла остаться иконка small.webp — монохромный силуэт. В
      // 2.1.8.7 резервная база писала в кэш small.webp, а 2.1.8.8 меняла
      // только новые адреса, не трогая уже сохранённые. Заменяем на
      // цветную big.webp и переписываем кэш, иначе силуэт вечен.
      for (const f of ['image', 'imageLarge']) {
        if (out[k][f] && String(out[k][f]).includes('/icons/small.webp')) {
          out[k][f] = String(out[k][f]).replace('/icons/small.webp', '/icons/big.webp');
          cache[k][f] = out[k][f]; cacheRepaired = true;
        }
      }
      if (!out[k].image) { out[k].image = blitzkitTankIcon(k, 'big'); out[k].imageLarge = out[k].imageLarge || blitzkitTankIcon(k, 'big'); }
    } else { delete cache[k]; missing.push(k); }
  }
  // 2.1.9: WG encyclopedia FIRST — it is live and authoritative (names,
  // icons). Only ids the API does not return fall back to the reserve
  // table (BlitzKit game data 11.22.0.1379 — all 742 tanks, incl. the
  // ones the encyclopedia never lists).
  async function fetchMetaBatch(ids, withFields) {
    const eb = await fetchJson('https://' + apiHost(account.region) + '/wotb/encyclopedia/vehicles/?application_id=' + encodeURIComponent(key) + '&tank_id=' + ids.join(',') + (withFields ? '&fields=tank_id,name,tier,nation,type,images' : ''), 15000);
    const ed = JSON.parse(eb);
    if (!ed || ed.status !== 'ok') return;
    for (const v of (ed.data ? Object.values(ed.data) : [])) {
      if (!v || v.tank_id == null) continue; // 2.1.9: null in the encyclopedia
      const im = v.images || {};
      // Encyclopedia images are {preview, normal} in Blitz (no small/big).
      const meta = { name: v.name || 'Неизвестный танк', tier: v.tier || '', nation: v.nation || '', type: v.type || '', source: 'encyclopedia', image: im.preview || im.normal || im.small || im.big || blitzkitTankIcon(v.tank_id, 'big'), imageLarge: im.normal || im.preview || im.big || im.small || blitzkitTankIcon(v.tank_id, 'big') };
      cache[String(v.tank_id)] = meta; out[String(v.tank_id)] = meta;
    }
  }
  for (let i = 0; i < missing.length; i += 50) {
    try { await fetchMetaBatch(missing.slice(i, i + 50), true); } catch (e) { /* retry below */ }
  }
  // Reserve table: fills whatever the encyclopedia did not return
  // (removed/test/event tanks). Written into the cache, so the API is
  // not re-asked for them on the next load.
  let stillMissing = missing.filter((id) => !cache[id] && !out[id]);
  for (const k of stillMissing) {
    if (FALLBACK_TANK_META[k]) { const m = Object.assign({}, FALLBACK_TANK_META[k], { source: 'fallback' }); out[k] = m; cache[k] = m; }
  }
  // 2.1.9: systemic cause of whole groups of tanks without metadata — one
  // failed encyclopedia batch (network, limit, truncated answer) silently
  // stripped metadata from dozens of tanks at once, with no re-fetch.
  // Re-fetch the remaining ones (only ids NOT in the reserve table —
  // those are genuinely new to the API side): smaller batches first,
  // then one full request without the fields limit.
  stillMissing = missing.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (let i = 0; i < stillMissing.length; i += 25) {
      try { await fetchMetaBatch(stillMissing.slice(i, i + 25), true); } catch (e) { /* retry below */ }
    }
    stillMissing = missing.filter((id) => !cache[id] && !out[id]);
  }
  if (stillMissing.length) {
    // 2.2.6 (D-M1, R-WG-02): последний полный запрос — тоже чанками
    // ≤100 id (раньше весь остаток шёл одним запросом).
    for (let i = 0; i < stillMissing.length; i += 100) {
      try { await fetchMetaBatch(stillMissing.slice(i, i + 100), false); } catch (e) { /* retry below */ }
    }
  }
  // 2.1.9: last chance — one id at a time. A batch encyclopedia request
  // sometimes silently drops single ids (one "bad" id in the batch), while
  // a single request returns the same tank. Capped at 25 requests at a
  // time so the WG limit is not hit. If even the single request returns
  // nothing, the tank truly is not in the encyclopedia: the renderer
  // honestly writes 'Неизвестный танк' + 'ID <id> · нет данных в
  // энциклопедии', while the tank's battles/winrate/damage still show —
  // those are known from tanks/stats.
  stillMissing = missing.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (const id of stillMissing.slice(0, 25)) {
      try { await fetchMetaBatch([id], false); } catch (e) { /* meta truly missing — honest label in the renderer */ }
    }
  }
  // 2.1.9: ids in NO source (future tanks from a new update, or a bad
  // id) still get a BlitzKit icon attempt — if the tank exists, the
  // picture loads; if not, onerror shows the placeholder silhouette.
  // Not written to the cache, so a future table update can resolve them
  // by name. The name stays empty so the renderer keeps the honest
  // 'Неизвестный танк' label (unknown flag = !name).
  stillMissing = missing.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (const id of stillMissing) {
      out[id] = { name: '', tier: '', nation: '', type: '', source: 'none', image: blitzkitTankIcon(id, 'big'), imageLarge: blitzkitTankIcon(id, 'big') };
    }
  }
  if (missing.length || cacheRepaired) saveStore();
  return out;
}
function trackingTotals(career) {
  return { battles: (career && career.regularBattles) || 0, wins: (career && career.wins) || 0, damage: (career && career.damageDealt) || 0 };
}
// Per-field delta: undefined when either side lacks the value (field not
// returned by the API, or snapshot taken before 2.1.7 requested it) —
// the renderer shows '—' for those instead of inventing a number.
function deltaField(cur, base) {
  if (cur == null || base == null) return undefined;
  return Math.max(0, cur - base);
}
const TRACK_STAT_KEYS = ['losses', 'damageReceived', 'frags', 'survived', 'winSurvived', 'shots', 'hits', 'xp', 'capture', 'droppedCapture', 'battleTime'];
// All selectable tracking-table columns (36 metrics, as on BlitzStars).
// Values are computed in the renderer from the per-row/per-total `stats`
// deltas; a metric the API cannot provide (WN8 — no open Blitz
// expected-values table exists, so it must not be invented) shows '—'.
// 'deaths' is derived: battles - survived (the API has no deaths field).
const TRACK_COLUMN_KEYS = ['battles', 'wins', 'winrate', 'damage', 'damageReceived', 'frags', 'deaths', 'lossrate', 'shots', 'hits', 'survival', 'winSurvival', 'xp', 'battleTime', 'misses', 'deathRate', 'capture', 'totalDamage', 'totalDamageReceived', 'droppedCapture', 'totalFrags', 'totalDeaths', 'losses', 'totalShots', 'totalHits', 'survived', 'winSurvived', 'totalXp', 'totalBattleTime', 'damageRatio', 'kdRatio', 'accuracy', 'inaccuracy', 'totalMisses', 'deathsTotal'];
function computeTrackingView(curTanks, career) {
  const t = store.tracking; if (!t) return null;
  // 2.2.6: побед не может быть больше боёв (устаревшая база трекинга).
  const totalBattles = Math.max(0, ((career && career.regularBattles) || 0) - (t.baseTotal.battles || 0));
  const total = { battles: totalBattles, wins: Math.min(Math.max(0, ((career && career.wins) || 0) - (t.baseTotal.wins || 0)), totalBattles), damage: Math.max(0, ((career && career.damageDealt) || 0) - (t.baseTotal.damage || 0)) };
  total.winrate = total.battles ? +(100 * total.wins / total.battles).toFixed(2) : null;
  const rows = [];
  const totalStats = { battles: total.battles, wins: total.wins, damage: total.damage };
  for (const [id, cur] of Object.entries(curTanks || {})) {
    const base = (t.baseTanks && t.baseTanks[id]) || { battles: 0, wins: 0, damage: 0 };
    const b = Math.max(0, (cur.battles || 0) - (base.battles || 0));
    if (!b) continue;
    const w = Math.min(Math.max(0, (cur.wins || 0) - (base.wins || 0)), b);
    const dmg = Math.max(0, (cur.damage || 0) - (base.damage || 0));
    const meta = (t.meta && t.meta[id]) || {};
    const stats = { battles: b, wins: w, damage: dmg };
    for (const k of TRACK_STAT_KEYS) {
      let dv = deltaField(cur[k], base[k]);
      // 2.2.6: дельты не могут превышать свой знаменатель (устаревшая база
      // трекинга): survived/winSurvived/losses <= боёв, hits <= выстрелов;
      // иначе рендерер показывает выживаемость 125%, точность 155%,
      // lossrate 110% и отрицательные смерти.
      if (dv !== undefined) {
        if (k === 'survived' || k === 'winSurvived' || k === 'losses') dv = Math.min(dv, b);
        if (k === 'winSurvived' && stats.survived != null) dv = Math.min(dv, stats.survived);
        if (k === 'hits' && stats.shots != null) dv = Math.min(dv, stats.shots);
      }
      stats[k] = dv;
      if (dv !== undefined) totalStats[k] = (totalStats[k] || 0) + dv;
    }
    rows.push({ tankId: Number(id), name: meta.name || 'Неизвестный танк', unknown: !meta.name, tier: meta.tier || '', nation: meta.nation || '', type: meta.type || '', image: meta.image || '', imageLarge: meta.imageLarge || '', battles: b, wins: w, winrate: +(100 * w / b).toFixed(2), damage: dmg, avgDamage: b ? Math.round(dmg / b) : null, mastery: (cur.mastery != null ? cur.mastery : null), stats });
  }
  rows.sort((a, b) => b.battles - a.battles);
  total.stats = totalStats;
  // fieldsV2: this snapshot was taken with the full 2.1.7 field set, so
  // the new per-tank metrics are real deltas. Snapshots from older
  // versions lack them — the renderer shows '—' for those columns.
  return { startedAt: t.startedAt, nickname: t.nickname, rows, total, hasBattles: total.battles > 0, updatedAt: new Date().toISOString(), fieldsV2: !!t.fieldsV2 };
}
async function startTracking() {
  if (!store.account) return { ok: false, message: 'Сначала выберите аккаунт — найдите игрока по нику или клану.' };
  const k = requireApiKey(); if (!k.ok) return k;
  try {
    const tanks = await fetchTankStats(store.account, k.key);
    const career = store.career || {};
    store.tracking = { startedAt: new Date().toISOString(), accountId: store.account.account_id, nickname: store.account.nickname, baseTotal: trackingTotals(career), baseTanks: tanks, meta: await fetchTankMeta(store.account, k.key, Object.keys(tanks)), fieldsV2: true };
    trackingView = computeTrackingView(tanks, career);
    lastTrackingFetch = Date.now();
    saveStore(); broadcast();
    return { ok: true };
  } catch (e) { return { ok: false, message: 'Не удалось начать отслеживание: ' + (e.message || 'ошибка сети') }; }
}
async function refreshTracking(force) {
  // 2.2.1: кнопка «Обновить» в «Сессии по танкам» ничего не делала, когда
  // отслеживание ещё не было начато (store.tracking == null — например,
  // tanks/stats не сработал при выборе аккаунта): возвращалось
  // {ok:false, reason:'no-tracking'} БЕЗ message, а сообщение о результате
  // на вкладке «Сессия» вообще не показывалось. Теперь обновление само
  // начинает отслеживание, если его нет, — как кнопка «Показать».
  if (!store.tracking) {
    trackingView = null; sessionTanksError = null;
    if (!store.account) return { ok: false, reason: 'no-tracking', message: 'Сначала выберите аккаунт — найдите игрока по нику или клану.' };
    const st = await startTracking();
    if (!st.ok) return { ok: false, reason: 'no-tracking', message: st.message || 'Не удалось начать отслеживание сессии по танкам.' };
    return { ok: true, view: trackingView, started: true };
  }
  if (trackingInFlight) return { ok: false, reason: 'already-fetching' };
  const now = Date.now();
  if (!force && now - lastTrackingFetch < currentRefreshMs()) return { ok: true, view: trackingView };
  if (!store.account || store.account.account_id !== store.tracking.accountId) { sessionTanksError = 'Аккаунт сменился — начните отслеживание заново.'; return { ok: false, reason: 'account-changed', message: sessionTanksError }; }
  const k = requireApiKey(); if (!k.ok) return k;
  trackingInFlight = true;
  try {
    const tanks = await fetchTankStats(store.account, k.key);
    const missing = Object.keys(tanks).filter((id) => !(store.tracking.meta && store.tracking.meta[id]) && ((tanks[id].battles || 0) > ((store.tracking.baseTanks[id] || {}).battles || 0)));
    if (missing.length) Object.assign(store.tracking.meta, await fetchTankMeta(store.account, k.key, missing));
    trackingView = computeTrackingView(tanks, store.career || {});
    sessionTanksError = null;
    lastTrackingFetch = now; saveStore(); broadcast();
    return { ok: true, view: trackingView };
  } catch (e) { sessionTanksError = 'Не удалось обновить отслеживание: ' + (e.message || 'ошибка сети'); return { ok: false, reason: 'api-error', message: sessionTanksError }; }
  finally { trackingInFlight = false; }
}
function resetTracking() { store.tracking = null; trackingView = null; sessionTanksError = null; saveStore(); broadcast(); return { ok: true }; }

// ---------- Vehicles tab (Техника, 2.1.7) ----------
// Full per-tank table: battles, wins, winrate, damage, accuracy, survival,
// XP — from tanks/stats + encyclopedia meta (name/tier/nation/class/icon).
// Cached in memory (45s) and refreshed on demand when the tab opens.
const DEFAULT_TRACKING_COLUMNS = ['battles', 'winrate', 'wins', 'damage'];
let vehiclesView = null;
let vehiclesError = null; // last fetchVehicles failure (shown in the tab)
let lastVehiclesFetch = 0, vehiclesInFlight = false;
async function fetchVehicles(force) {
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  if (vehiclesInFlight) return { ok: false, reason: 'already-fetching' };
  const now = Date.now();
  if (!force && vehiclesView && now - lastVehiclesFetch < currentRefreshMs()) return { ok: true, view: vehiclesView };
  const k = requireApiKey(); if (!k.ok) return k;
  vehiclesInFlight = true;
  try {
    // 2.1.8: one overall 90 s timeout. Before, tanks/stats retries
    // (~66 s) + sequential meta batches (~60 s) could hang the tab for
    // ~2 minutes with no progress and no error — the «вечная загрузка».
    const load = (async () => {
      const tanks = await fetchTankStats(store.account, k.key);
      const ids = Object.keys(tanks);
      const meta = await fetchTankMeta(store.account, k.key, ids);
      return { tanks, meta, ids };
    })();
    const { tanks, meta, ids } = await Promise.race([
      load,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Превышено время ожидания (90 сек) — Wargaming API не ответил вовремя. Проверьте сеть и нажмите «Загрузить технику» ещё раз.')), 90000))
    ]);
    const rows = ids.map((id) => {
      const s = tanks[id];
      const m = meta[id] || {};
      const b = s.battles || 0;
      return {
        // 2.1.9: no meta at all (tank not in the WG encyclopedia) — honest
        // 'Неизвестный танк' + unknown flag (the renderer adds the
        // 'ID <id> · нет данных в энциклопедии' note); battles/winrate/
        // damage are still shown — they are known from tanks/stats.
        tankId: Number(id), name: m.name || 'Неизвестный танк', unknown: !m.name, tier: m.tier || '', nation: m.nation || '', type: m.type || '',
        image: m.image || '', imageLarge: m.imageLarge || '',
        battles: b, wins: s.wins || 0,
        winrate: b ? +(100 * (s.wins || 0) / b).toFixed(2) : null,
        avgDamage: b && s.damage ? Math.round(s.damage / b) : null,
        damage: s.damage || 0,
        accuracy: s.shots ? +(100 * (s.hits || 0) / s.shots).toFixed(2) : null,
        survival: b && s.survived != null ? +(100 * s.survived / b).toFixed(2) : null,
        avgXp: b && s.xp ? Math.round(s.xp / b) : null,
        frags: s.frags || 0,
        mastery: (s.mastery != null ? s.mastery : null)
      };
    }).sort((a, b) => b.battles - a.battles);
    vehiclesView = { rows, updatedAt: new Date().toISOString() };
    vehiclesError = null;
    lastVehiclesFetch = now; saveStore(); broadcast();
    return { ok: true, view: vehiclesView };
  } catch (e) { vehiclesError = e.message || 'ошибка сети'; saveStore(); broadcast(); return { ok: false, reason: 'api-error', message: 'Не удалось загрузить технику: ' + vehiclesError }; }
  finally { vehiclesInFlight = false; }
}

// ---------- п.304: «средний игрок на этом танке» (BlitzKit averages) ----------
// Источник — копия averages.pb BlitzKit на нашем сайте
// (blitz-stats.pages.dev/assets/averages.pb; данные — BlitzKit, с атрибуцией).
// Логика/формулы — p1-features.js (общий модуль с сайтом, зеркало
// web-blitz.js loadAverages/computePercentileView). Кэш — 7 дней
// в store.averagesCache (компактная форма). Процентиль — приближение:
// BlitzKit публикует среднее и разброс, но не само распределение.
// Без averages — честно {available:false}, цифры не выдумываются.
const AVERAGES_TTL_MS = 7 * 24 * 3600 * 1000;
const BLITZKIT_AVERAGES_URL = 'https://blitz-stats.pages.dev/assets/averages.pb';
let averagesMem = null, averagesLoading = null;
function averagesToCompact(dec) {
  const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
  const r4 = (v) => (v == null ? null : Math.round(v * 10000) / 10000);
  const tanks = {};
  Object.keys(dec.tanks || {}).forEach((id) => {
    const e = dec.tanks[id] || {};
    const m = e.mu || {}, g = e.sigma || {};
    tanks[String(id)] = { mu: { b: r2(m.battles), d: r2(m.damage_dealt), w: r2(m.wins), s: r2(m.spotted), f: r2(m.frags), c: r2(m.dropped_capture_points), x: r2(m.xp), v: r2(m.survived_battles), h: r2(m.hits), t: r2(m.shots) }, sg: { d: r4(g.damage_dealt), w: r4(g.wins) } };
  });
  return { time: dec.time ? new Date(dec.time).toISOString() : null, tanks };
}
function averagesFromCompact(doc) {
  if (!P1Features || !P1Features.averagesFromJson) return null;
  const av = P1Features.averagesFromJson(doc);
  return av && av.ok ? av : null;
}
async function fetchArrayBufferMain(url, timeoutMs) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.arrayBuffer();
  } finally { clearTimeout(t); }
}
// 2.2.6: комплектный averages.pb из офлайн-ассетов
// (assets/offline/data/averages.pb — BlitzKit, та же версия, что и живой
// запрос). Возвращает averagesMem с from:'bundled' и кладёт расшифровку
// в store.averagesCache (дальше работает обычный 7-дневный кэш),
// либо null, если файла нет или он не декодируется.
function loadBundledAverages(now) {
  if (!P1Features || !P1Features.decodeAveragesPb) return null;
  try {
    const buf = fs.readFileSync(path.join(__dirname, 'assets', 'offline', 'data', 'averages.pb'));
    const dec = P1Features.decodeAveragesPb(new Uint8Array(buf));
    if (!dec || !dec.time || !Object.keys(dec.tanks || {}).length) return null;
    const compact = averagesToCompact(dec);
    const av = averagesFromCompact({ time: compact.time, data: compact.tanks });
    averagesMem = { time: dec.time, tanks: (av && av.tanks) || dec.tanks, from: 'bundled', fetchedAt: now };
    store.averagesCache = { time: compact.time, data: compact.tanks, fetchedAt: now };
    store.averagesMeta = { time: new Date(dec.time).toISOString(), source: 'BlitzKit averages (bundled)', from: 'bundled', tanks: Object.keys(dec.tanks).length, fetchedAt: new Date(now).toISOString() };
    saveStore(); broadcast();
    return averagesMem;
  } catch (e) { return null; }
}
async function loadAverages(force) {
  const now = Date.now();
  if (!force && averagesMem && (now - averagesMem.fetchedAt) < AVERAGES_TTL_MS) return averagesMem;
  if (averagesLoading) return averagesLoading;
  averagesLoading = (async () => {
    // 1) свежий кэш в store.
    if (!force) {
      const raw = store.averagesCache;
      if (raw && raw.time && raw.tanks && Object.keys(raw.tanks).length && (now - (raw.fetchedAt || 0)) < AVERAGES_TTL_MS) {
        const av = averagesFromCompact(raw);
        if (av) { averagesMem = { time: av.time, tanks: av.tanks, from: 'cache', fetchedAt: raw.fetchedAt || now }; return averagesMem; }
      }
    }
    // 1.5) комплектный averages.pb (2.2.6, офлайн-ассеты): первый запуск
    // после установки уже показывает процентили/WN8 без сети. Файл лежит
    // в asar (assets/offline/data/averages.pb); живой запрос всё равно
    // обновит кэш при следующей загрузке, когда сеть есть.
    // force=true — принудительное обновление: комплектный файл не
    // подменяет живой запрос, он пробуется только после его падения (ниже).
    if (!force) {
      const bundled = loadBundledAverages(now);
      if (bundled) return bundled;
    }
    // 2) живой averages.pb.
    try {
      const buf = await fetchArrayBufferMain(BLITZKIT_AVERAGES_URL, 15000);
      const dec = P1Features.decodeAveragesPb(new Uint8Array(buf));
      if (dec.time && Object.keys(dec.tanks).length) {
        const compact = averagesToCompact(dec);
        const av = averagesFromCompact({ time: compact.time, data: compact.tanks });
        averagesMem = { time: dec.time, tanks: (av && av.tanks) || dec.tanks, from: 'live', fetchedAt: now };
        store.averagesCache = { time: compact.time, data: compact.tanks, fetchedAt: now };
        store.averagesMeta = { time: new Date(dec.time).toISOString(), source: 'BlitzKit averages', from: 'live', tanks: Object.keys(dec.tanks).length, fetchedAt: new Date(now).toISOString() };
        saveStore(); broadcast();
        return averagesMem;
      }
    } catch (e) { /* нет сети — запасной вариант ниже */ }
    // 2.5) комплектный файл — после падения живого запроса (в т.ч.
    // при force=true без сети): лучше комплектного эталона, чем
    // протухшего кэша, нет ничего свежее.
    const bundledAfterLive = loadBundledAverages(now);
    if (bundledAfterLive) return bundledAfterLive;
    // 3) протухший кэш — лучше, чем ничего.
    const raw2 = store.averagesCache;
    if (raw2 && raw2.time && raw2.tanks) {
      const av = averagesFromCompact(raw2);
      if (av) { averagesMem = { time: av.time, tanks: av.tanks, from: 'cache-stale', fetchedAt: raw2.fetchedAt || now }; return averagesMem; }
    }
    return null;
  })();
  try { return await averagesLoading; } finally { averagesLoading = null; }
}
function maybeLoadAverages() { loadAverages(false).catch(() => {}); }
// Процентили и «средний игрок» по танкам (п.77/304) — зеркало сайта.
function computePercentileView() {
  if (!P1Features || !averagesMem || !averagesMem.tanks) return { available: false, rows: [], note: 'Средние BlitzKit ещё загружаются.' };
  const rows = (vehiclesView && Array.isArray(vehiclesView.rows) && vehiclesView.rows.length)
    ? vehiclesView.rows : (Array.isArray(store.topTanks) ? store.topTanks : []);
  const out = [];
  rows.forEach((t) => {
    if (!t || !(t.battles >= 10)) return;
    const avg = averagesMem.tanks[String(t.tankId)];
    if (!avg || !avg.mu) return;
    const exp = P1Features.expectedPerBattle(avg.mu);
    if (!exp) return;
    const rb = P1Features.rankBar(t.avgDamage, exp.damage, avg.sigma ? avg.sigma.damage_dealt : null, t.battles);
    const avgRow = P1Features.averagePlayerRow(t.tankId, averagesMem);
    out.push({ tankId: t.tankId, name: t.name, battles: t.battles, winrate: t.winrate, avgDamage: t.avgDamage,
      expDamage: exp ? Math.round(exp.damage) : null, expWinrate: exp ? Math.round(exp.winrate * 100) / 100 : null,
      percentileDamage: rb.available ? rb.percentile : null, band: rb.available ? rb.band : null,
      avgRow: avgRow.available ? avgRow : null });
  });
  out.sort((a, b) => (b.percentileDamage || 0) - (a.percentileDamage || 0));
  return { available: out.length > 0, rows: out.slice(0, 20),
    note: 'Процентиль — приближение: BlitzKit публикует среднее и разброс, но не само распределение. Минимум 10 боёв на танке.' };
}

// ---------- P1 «Прогресс» (2.2.5, п.59–60, 65–69, 71–83, 89, 176–178, 262–269, 272–277, 284–288, 302–308, 314–321) ----------
// Зеркало веба (web-blitz.js), адаптированное под хранилище .exe:
// snapshots — массив {date, regularBattles, wins, damageDealt}, а не объект;
// экспорт — через диалог сохранения, а не скачивание; AI — через postJson.
// ---------- Потанковые снимки и снимки знаков (п.72) ----------
function pruneTankSnapshots(snaps) {
  if (!snaps || typeof snaps !== 'object') return {};
  const keys = Object.keys(snaps).sort();
  if (keys.length <= 400) return snaps;
  const out = {};
  keys.slice(-400).forEach((k) => { out[k] = snaps[k]; });
  return out;
}
function recordTankSnapshots() {
  try {
    const d = gameDayStr();
    const rows = (vehiclesView && Array.isArray(vehiclesView.rows) && vehiclesView.rows.length)
      ? vehiclesView.rows : (Array.isArray(store.topTanks) ? store.topTanks : []);
    if (!rows.length) return;
    store.tankSnapshots = pruneTankSnapshots(store.tankSnapshots || {});
    store.masterySnapshots = pruneTankSnapshots(store.masterySnapshots || {});
    const day = {};
    const mday = {};
    rows.forEach((t) => {
      if (!t || t.tankId == null || !(t.battles > 0)) return;
      day[String(t.tankId)] = { b: t.battles || 0, w: t.wins || 0, d: t.damageTotal != null ? t.damageTotal : (t.damage || 0) };
      const m = (store.masteryByTank && store.masteryByTank[String(t.tankId)] != null)
        ? store.masteryByTank[String(t.tankId)] : (t.mastery || 0);
      mday[String(t.tankId)] = m;
    });
    if (Object.keys(day).length) store.tankSnapshots[d] = day;
    if (Object.keys(mday).length) store.masterySnapshots[d] = mday;
  } catch (e) { /* снимки не должны ронять обновление */ }
}
function tankJournalDays() {
  const snaps = store.tankSnapshots || {};
  const dates = Object.keys(snaps).sort();
  const out = {};
  const names = {};
  (Array.isArray(store.topTanks) ? store.topTanks : []).forEach((t) => { if (t) names[String(t.tankId)] = t.name; });
  if (vehiclesView && Array.isArray(vehiclesView.rows)) vehiclesView.rows.forEach((t) => { if (t) names[String(t.tankId)] = t.name; });
  let prev = null;
  dates.forEach((d) => {
    const cur = snaps[d] || {};
    if (prev) {
      const rows = [];
      Object.keys(cur).forEach((id) => {
        const c = cur[id] || {}, p = prev[id] || { b: 0, w: 0, d: 0 };
        const db = (c.b || 0) - (p.b || 0);
        if (db <= 0) return;
        // 2.2.6 (06:06): победы — не больше боёв дня, урон — не меньше 0
        // (устаревший потанковый снимок давал винрейт 120% и урон −10000).
        const dw = Math.min(Math.max(0, (c.w || 0) - (p.w || 0)), db);
        const dd = Math.max(0, (c.d || 0) - (p.d || 0));
        rows.push({ tankId: Number(id), name: names[id] || ('Танк #' + id), battles: db, wins: dw,
          winrate: db ? +((100 * dw / db).toFixed(2)) : null,
          damage: dd, avgDamage: Math.round(dd / db) });
      });
      if (rows.length) out[d] = rows;
    }
    prev = cur;
  });
  return out;
}
// Снимки в форме веба {date: {battles, wins, damage}} — для evolutionFromSnapshots.
function snapshotsAsWebObject() {
  const out = {};
  (mySnapshots() || []).forEach((e) => {
    if (!e || !e.date) return;
    out[e.date] = { battles: e.regularBattles || 0, wins: e.wins || 0, damage: e.damageDealt || 0 };
  });
  return out;
}
// WN8 общий + по танкам топа (только если averages загружены и есть spotted).
function computeWn8View() {
  if (!P1Features || !averagesMem || !averagesMem.tanks) return { available: false, reason: 'Средние BlitzKit ещё загружаются — WN8 появится сам, когда файл averages.pb будет получен.' };
  const rows = (vehiclesView && Array.isArray(vehiclesView.rows) && vehiclesView.rows.length)
    ? vehiclesView.rows : (Array.isArray(store.topTanks) ? store.topTanks : []);
  const tanks = rows.map((t) => ({
    tankId: t.tankId, name: t.name, battles: t.battles || 0, wins: t.wins || 0,
    damage: t.damageTotal != null ? t.damageTotal : (t.damage || 0),
    spotted: t.spotted != null ? t.spotted : null, frags: t.frags != null ? t.frags : null,
    droppedCapture: t.droppedCapture != null ? t.droppedCapture : null
  }));
  const overall = P1Features.wn8Overall(tanks, averagesMem);
  const perTank = (Array.isArray(store.topTanks) ? store.topTanks : []).slice(0, 6).map((t) => {
    const avg = averagesMem.tanks[String(t.tankId)];
    const r = P1Features.wn8ForTank({ battles: t.battles || 0, wins: t.wins || 0, damage: t.damageTotal != null ? t.damageTotal : ((t.avgDamage || 0) * (t.battles || 0)), spotted: t.spotted != null ? t.spotted : null, frags: t.frags, droppedCapture: t.droppedCapture }, avg);
    const exp = avg ? P1Features.expectedPerBattle(avg.mu) : null;
    return { tankId: t.tankId, name: t.name, battles: t.battles || 0, wn8: r.wn8, label: r.label, reason: r.reason || null, expDamage: exp ? Math.round(exp.damage) : null, expWinrate: exp ? exp.winrate : null };
  });
  return { available: overall.wn8 != null, overall, perTank,
    source: 'BlitzKit averages (blitz-stats.pages.dev/assets/averages.pb), expected ' + (averagesMem.time ? new Date(averagesMem.time).toISOString().slice(0, 10) : '—'),
    from: averagesMem.from,
    reason: overall.wn8 == null ? (overall.reason || 'нет данных для WN8') : null };
}
// ---------- Прогресс: один объект для вкладки «Прогресс» (п.65–83) ----------
function computeProgressView() {
  if (!P1Features) return null;
  const c = store.career || {};
  const career = { winrate: c.winrate, avgDamage: c.avgDamage, survival: c.survival, accuracy: c.hitRate != null ? c.hitRate : c.accuracy,
    totalBattles: c.totalBattles, regularBattles: c.regularBattles, recordDamage: c.recordDamage,
    recordFrags: c.recordFrags, recordXp: c.recordXp, lastBattleTime: store.lastBattleTime || c.lastBattleTime };
  const topTanks = Array.isArray(store.topTanks) ? store.topTanks : [];
  const masteryByTank = store.masteryByTank || {};
  const ses = (typeof sessionStats === 'function') ? sessionStats() : null;
  const dyn = (typeof computeDynamics === 'function') ? computeDynamics() : null;
  const periodKey = store.period === 'week' ? 'week' : store.period === 'month' ? 'month' : store.period === 'custom' ? 'custom' : store.period === 'today' ? 'today' : 'month';
  const period = dyn ? dyn[periodKey] : null;
  const hist = (typeof historyChartData === 'function') ? historyChartData() : null;
  const sessionTanks = (trackingView && Array.isArray(trackingView.rows)) ? trackingView.rows : [];
  const coachInput = { career, topTanks, masteryByTank, session: ses };
  let game = null;
  if (GameFeatures) {
    try {
      const playerTanks = {};
      const rows = (vehiclesView && Array.isArray(vehiclesView.rows) && vehiclesView.rows.length) ? vehiclesView.rows : topTanks;
      rows.forEach((t) => { if (t && t.tankId != null) playerTanks[String(t.tankId)] = { battles: t.battles || 0, wins: t.wins || 0, damage: t.damageTotal != null ? t.damageTotal : (t.damage || 0) }; });
      let averagesByTank = null;
      if (averagesMem && averagesMem.tanks) {
        averagesByTank = {};
        Object.keys(averagesMem.tanks).forEach((id) => {
          const avg = averagesMem.tanks[id];
          const exp = P1Features.expectedPerBattle(avg.mu);
          if (exp) averagesByTank[id] = { expDmg: exp.damage, expWr: exp.winrate, sigmaDmg: avg.sigma ? avg.sigma.damage_dealt : null, sigmaWr: avg.sigma ? avg.sigma.wins * 100 : null };
        });
      }
      const replayBattles = (store.replayFeed || []).map((r) => ({ map: r.map, mode: r.mode, result: r.result, damage: r.damage, frags: r.frags, credits: r.credits, platoon: r.platoon, tankId: r.tankId, tankName: r.tankName, date: r.date, accountId: store.account ? store.account.account_id : null, players: Array.isArray(r.players) ? r.players.map((p) => ({ accountId: p.accountId, nickname: p.name, platoonId: p.platoonId, team: p.team })) : [] }));
      game = GameFeatures.computeGameFeatures({
        tankSnapshots: store.tankSnapshots || {}, playerTanks, averagesByTank,
        replayBattles, accountId: store.account ? store.account.account_id : null,
        battleHistory: store.battleHistory || [], careerAvgDamage: career.avgDamage,
        topTanks, masteryByTank, journalDays: tankJournalDays(),
        sessionTanksToday: sessionTanks.length ? { rows: sessionTanks } : null,
        gameDayFn: (ms) => gameDayStr(ms), todayStr: gameDayStr()
      });
    } catch (e) { game = null; }
  }
  return {
    evolution: P1Features.evolutionFromSnapshots(snapshotsAsWebObject()),
    performance: P1Features.performanceScore(career),
    coach: P1Features.coachPlan(coachInput),
    milestones: P1Features.milestones({ career, topTanks, lastBattleTime: store.lastBattleTime }),
    masteryProgress: P1Features.masteryProgress(store.masterySnapshots || {}, topTanks.reduce((o, t) => { if (t) o[String(t.tankId)] = t.name; return o; }, {})),
    playlist: P1Features.dailyPlaylist({ career, topTanks, sessionTanks, todayStr: gameDayStr() }),
    consistency: P1Features.consistency(hist && hist.days ? hist.days : []),
    periodVsCareer: P1Features.periodVsCareer(period, career),
    wn8: computeWn8View(),
    percentile: computePercentileView(),
    game,
    meta: TankSpecs ? P1Features.metaReport(TankSpecs) : { available: false, note: 'нет таблицы ТТХ' },
    periodKey
  };
}
// ---------- Клан: средние, топ, сравнение кланов (п.66) ----------
let clanStatsInFlight = false;
async function fetchClanStats(clanId, region) {
  const id = Number(clanId);
  if (!isFinite(id)) return { ok: false, message: 'Неверный id клана.' };
  if (clanStatsInFlight) return { ok: false, reason: 'already-fetching' };
  const k = requireApiKey(); if (!k.ok) return k;
  clanStatsInFlight = true;
  try {
    const mem = await clanMembers(id, region || store.settings.region || 'eu');
    if (!mem.ok) return mem;
    const ids = mem.members.map((m) => m.account_id);
    const careers = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const body = await fetchJson('https://' + apiHost(region || store.settings.region || 'eu') + '/wotb/account/info/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + chunk.join(',') + '&fields=nickname,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt,statistics.all.survived_battles,statistics.all.shots,statistics.all.hits', 15000);
      const d = JSON.parse(body);
      if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'статистика участников клана'));
      Object.keys(d.data || {}).forEach((aid) => {
        const info = d.data[aid];
        if (!info) return;
        const all = (info.statistics && info.statistics.all) || {};
        const b = all.battles || 0;
        careers.push({ account_id: Number(aid), nickname: info.nickname, battles: b, wins: all.wins || 0, damage: all.damage_dealt || 0,
          winrate: b ? +(100 * (all.wins || 0) / b).toFixed(2) : null,
          avgDamage: b ? Math.round((all.damage_dealt || 0) / b) : null,
          survival: b && all.survived_battles != null ? +(100 * all.survived_battles / b).toFixed(2) : null,
          accuracy: all.shots ? +(100 * (all.hits || 0) / all.shots).toFixed(2) : null });
      });
    }
    const avg = P1Features.clanAverages(careers);
    store.clanStats = { clanId: id, members: mem.members, careers, averages: avg, updatedAt: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: true, stats: store.clanStats };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить статистику клана: ' + (e.message || 'ошибка сети') }; }
  finally { clanStatsInFlight = false; }
}
async function fetchClanCompare(clanIdA, clanIdB, region) {
  const a = await fetchClanStats(clanIdA, region);
  if (!a.ok) return a;
  const b = await fetchClanStats(clanIdB, region);
  if (!b.ok) return b;
  return { ok: true, compare: P1Features.clanCompare(a.stats.averages, b.stats.averages), a: a.stats, b: b.stats };
}
// ---------- Полная коллекция медалей (п.265) ----------
let medalsInFlight = false;
async function fetchMedalsFull() {
  if (medalsInFlight) return { ok: false, reason: 'already-fetching' };
  const k = requireApiKey(); if (!k.ok) return k;
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  medalsInFlight = true;
  try {
    const [allBody, ownBody] = await Promise.all([
      fetchJson('https://' + apiHost(store.account.region) + '/wotb/encyclopedia/achievements/?application_id=' + encodeURIComponent(k.key) + '&fields=achievement_id,name', 15000),
      fetchJson('https://' + apiHost(store.account.region) + '/wotb/account/achievements/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + store.account.account_id, 15000)
    ]);
    const all = JSON.parse(allBody);
    const own = JSON.parse(ownBody);
    if (all.status !== 'ok') throw new Error(wgApiErrorMessage(all, 'энциклопедия медалей'));
    if (own.status !== 'ok') throw new Error(wgApiErrorMessage(own, 'медали аккаунта'));
    const allList = Object.values(all.data || {}).map((a) => ({ achievement_id: a.achievement_id, name: a.name }));
    const ownedRaw = (own.data && own.data[store.account.account_id] && own.data[store.account.account_id].achievements) || {};
    const owned = {};
    Object.keys(ownedRaw).forEach((id) => { owned[String(id)] = Number(ownedRaw[id]) || 0; });
    const coll = P1Features.medalsCollection(allList, owned);
    store.medalsFull = { collection: coll, updatedAt: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: true, medals: store.medalsFull };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить коллекцию медалей: ' + (e.message || 'ошибка сети') }; }
  finally { medalsInFlight = false; }
}
// ---------- Watchlist: друзья/клан (п.74) ----------
let watchlistView = null;
let watchlistInFlight = false;
function saveWatchlist(list) {
  const v = P1Features.watchlistValidate((list || []).map((e) => ({ accountId: e.account_id != null ? e.account_id : e.accountId, name: e.nickname || e.name, region: e.region })));
  if (!v.ok) return { ok: false, message: v.error };
  store.watchlist = (Array.isArray(list) ? list : []).slice(0, 10).map((e) => ({ account_id: Number(e.account_id != null ? e.account_id : e.accountId), nickname: String(e.nickname || e.name || ''), region: e.region || store.settings.region || 'eu' })).filter((e) => isFinite(e.account_id) && e.nickname);
  saveStore(); broadcast();
  return { ok: true, watchlist: store.watchlist };
}
async function fetchWatchlistStats() {
  const list = Array.isArray(store.watchlist) ? store.watchlist : [];
  if (!list.length) { watchlistView = { entries: [], updatedAt: null }; return { ok: true, view: watchlistView }; }
  if (watchlistInFlight) return { ok: false, reason: 'already-fetching' };
  const k = requireApiKey(); if (!k.ok) return k;
  watchlistInFlight = true;
  try {
    const byRegion = {};
    list.forEach((e) => { (byRegion[e.region] = byRegion[e.region] || []).push(e.account_id); });
    const entries = [];
    for (const region of Object.keys(byRegion)) {
      const ids = byRegion[region];
      const body = await fetchJson('https://' + apiHost(region) + '/wotb/account/info/?application_id=' + encodeURIComponent(k.key) + '&account_id=' + ids.join(',') + '&fields=nickname,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt', 15000);
      const d = JSON.parse(body);
      if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'статистика watchlist'));
      Object.keys(d.data || {}).forEach((aid) => {
        const info = d.data[aid];
        if (!info) return;
        const all = (info.statistics && info.statistics.all) || {};
        const b = all.battles || 0;
        const base = list.find((e) => String(e.account_id) === String(aid)) || {};
        entries.push({ account_id: Number(aid), nickname: info.nickname, region: base.region || region, battles: b,
          wins: all.wins || 0, winrate: b ? +(100 * (all.wins || 0) / b).toFixed(2) : null,
          avgDamage: b ? Math.round((all.damage_dealt || 0) / b) : null });
      });
    }
    watchlistView = { entries: P1Features.watchlistSort(entries), updatedAt: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: true, view: watchlistView };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить watchlist: ' + (e.message || 'ошибка сети') }; }
  finally { watchlistInFlight = false; }
}
// ---------- Импорт/экспорт данных (п.89) ----------
function buildExportBundleDoc() {
  return P1Features.buildExportBundle({ appVersion: APP_VERSION, account: store.account, career: store.career,
    topTanks: store.topTanks, battleHistory: store.battleHistory, snapshots: snapshotsAsWebObject(),
    tankSnapshots: store.tankSnapshots, masterySnapshots: store.masterySnapshots,
    goals: store.goals, dailyGoals: store.dailyGoals, watchlist: store.watchlist, playlist: null, replayFeed: store.replayFeed || [] });
}
function importStatsText(text) {
  let doc;
  try { doc = JSON.parse(String(text || '')); } catch (e) { return { ok: false, message: 'Файл — не JSON. Выберите файл экспорта Blitz Stats (.json).' }; }
  const v = P1Features.validateImportBundle(doc);
  if (!v.ok) return { ok: false, message: v.error };
  if (v.account && store.account && String(v.account.account_id) !== String(store.account.account_id))
    return { ok: false, message: 'Файл экспорта — другого аккаунта (' + v.account.nickname + '). Импорт чужого аккаунта запрещён, чтобы не смешать статистику.' };
  const d = v.data;
  if (d.career) store.career = d.career;
  if (d.topTanks.length) store.topTanks = d.topTanks;
  if (d.battleHistory.length) store.battleHistory = d.battleHistory;
  if (d.snapshots) {
    // Пакет хранит снимки в форме веба {date:{battles,wins,damage}} — переводим в форму .exe.
    if (Array.isArray(d.snapshots)) store.snapshots = d.snapshots;
    else if (d.snapshots && Object.keys(d.snapshots).length) {
      store.snapshots = Object.keys(d.snapshots).sort().map((date) => { const s = d.snapshots[date] || {}; return { date, regularBattles: s.battles || 0, wins: s.wins || 0, damageDealt: s.damage || 0, accountId: v.account ? v.account.account_id : null }; });
    }
  }
  if (d.tankSnapshots && Object.keys(d.tankSnapshots).length) store.tankSnapshots = d.tankSnapshots;
  if (d.masterySnapshots && Object.keys(d.masterySnapshots).length) store.masterySnapshots = d.masterySnapshots;
  if (d.goals.length) store.goals = d.goals;
  if (d.dailyGoals) store.dailyGoals = d.dailyGoals;
  if (d.watchlist.length) store.watchlist = d.watchlist;
  if (d.replayFeed && d.replayFeed.length) store.replayFeed = d.replayFeed;
  if (v.account && !store.account) store.account = v.account;
  saveStore(); broadcast();
  return { ok: true, account: v.account };
}
// ---------- AI-коуч (п.68): Gemini → DeepSeek → Pollinations → Ollama → локально ----------
async function askGeminiCoach(prompt, key) {
  try {
    const r = await postJson('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(key), { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 600 } }, { 'Content-Type': 'application/json' }, 25000);
    if (r.status !== 200) return null;
    const d = JSON.parse(r.body);
    const text = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts && d.candidates[0].content.parts[0] && d.candidates[0].content.parts[0].text;
    return text ? String(text).trim() : null;
  } catch (e) { return null; }
}
async function askOllamaCoach(prompt) {
  try {
    const r = await postJson('http://localhost:11434/api/generate', { model: 'qwen3:4b', prompt, stream: false, options: { num_predict: 600 } }, { 'Content-Type': 'application/json' }, 60000);
    if (r.status !== 200) return null;
    const d = JSON.parse(r.body);
    return d && d.response ? String(d.response).trim() : null;
  } catch (e) { return null; }
}
async function askOnlineAiCoach(prompt) {
  const gk = (store.settings.geminiKey || '').trim();
  if (gk) { const t = await askGeminiCoach(prompt, gk); if (t) return { text: t, via: 'gemini' }; }
  const dk = (store.settings.aiKey || '').trim();
  if (dk) {
    try {
      const r = await postJson(AI_PROVIDERS.deepseek.base, { model: AI_PROVIDERS.deepseek.model, messages: [{ role: 'user', content: prompt }], max_tokens: 600 }, { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + dk }, 30000);
      if (r.status === 200) { const d = JSON.parse(r.body); const t = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content; if (t) return { text: String(t).trim(), via: 'deepseek' }; }
    } catch (e) { /* дальше по цепочке */ }
  }
  try {
    const r = await postJson(AI_PROVIDERS.pollinations.base, { model: AI_PROVIDERS.pollinations.model, messages: [{ role: 'user', content: prompt }], max_tokens: 600 }, { 'Content-Type': 'application/json' }, 60000);
    if (r.status === 200) { const d = JSON.parse(r.body); const t = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content; if (t) return { text: String(t).trim(), via: 'pollinations' }; }
  } catch (e) { /* дальше по цепочке */ }
  if (store.settings.ollama) { const t3 = await askOllamaCoach(prompt); if (t3) return { text: t3, via: 'ollama' }; }
  return null;
}
async function getAiCoach(force) {
  const c = store.career || {};
  const plan = P1Features.coachPlan({ career: { winrate: c.winrate, avgDamage: c.avgDamage, survival: c.survival, accuracy: c.hitRate != null ? c.hitRate : c.accuracy },
    topTanks: store.topTanks || [], masteryByTank: store.masteryByTank || {}, session: (typeof sessionStats === 'function') ? sessionStats() : null });
  if (!force && store.aiCoach && Date.now() - new Date(store.aiCoach.at).getTime() < 5 * 60 * 1000) return { ok: true, plan, ai: store.aiCoach.ai || null, provider: store.aiCoach.provider || 'Локальный план (без ИИ)' };
  const prompt = P1Features.coachPrompt({ career: { winrate: c.winrate, avgDamage: c.avgDamage, survival: c.survival, accuracy: c.hitRate != null ? c.hitRate : c.accuracy, totalBattles: c.totalBattles },
    topTanks: store.topTanks || [], masteryByTank: store.masteryByTank || {}, session: (typeof sessionStats === 'function') ? sessionStats() : null });
  const online = await askOnlineAiCoach(prompt);
  const ai = online ? cleanAiText(online.text) : null;
  const provider = online ? (online.via === 'gemini' ? 'Gemini (свой бесплатный ключ)' : online.via === 'deepseek' ? 'DeepSeek (свой ключ)' : online.via === 'pollinations' ? 'Pollinations (бесплатно, без ключа)' : 'Ollama (локально)') : 'Локальный план (онлайн-ИИ недоступен)';
  store.aiCoach = { plan, ai, provider, at: new Date().toISOString() };
  saveStore(); broadcast();
  return { ok: true, plan, ai, provider };
}
// ---------- Реплеи .wotbreplay (п.59–60, ТОЛЬКО .exe) ----------
// Карты, режимы, взвод и кредиты — только из реплеев: API их не отдаёт.
// Парсер — чистый порт wotbreplay-parser (MIT, строгий pickle-whitelist:
// GLOBAL/REDUCE/BUILD запрещены — чужой реплей не исполняет код).
async function importReplays(buffers) {
  const feed = Array.isArray(store.replayFeed) ? store.replayFeed : [];
  const seen = new Set(feed.map((r) => String(r.arenaId || '') + '|' + String(r.date || '')));
  let added = 0, skipped = 0, failed = 0;
  for (const item of (buffers || [])) {
    try {
      // parseReplay — async, возвращает запись боя напрямую (map/mode/
      // result/damage/credits/...); при битом файле — reject.
      const b = await ReplayParser.parseReplay(item.buffer, item.name);
      if (!b || b.id == null) { failed++; continue; }
      const date = b.ts ? new Date(b.ts).toISOString() : new Date().toISOString();
      const key = String(b.id || '') + '|' + date;
      if (key && seen.has(key)) { skipped++; continue; }
      seen.add(key);
      const me = Array.isArray(b.players) ? b.players.find((p) => String(p.accountId) === String(b.accountId)) : null;
      const entry = { arenaId: b.id || null, date,
        map: b.map || null, mode: b.mode || b.roomType || null, result: b.result || null,
        tankId: b.tankId || null, tankName: b.tankName || null, damage: b.damage || 0, frags: b.frags || 0,
        credits: b.credits != null ? b.credits : null, xp: b.xp || 0, platoon: me && me.platoonId != null ? me.platoonId : null,
        players: Array.isArray(b.players) ? b.players.map((p) => ({ accountId: p.accountId, name: p.nickname, tankId: p.tankId, platoonId: p.platoonId, damage: p.damage, frags: p.frags, team: p.team })) : [] };
      feed.unshift(entry);
      added++;
    } catch (e) { failed++; }
  }
  store.replayFeed = feed.slice(0, 200);
  saveStore(); broadcast();
  return { ok: true, added, skipped, failed, total: store.replayFeed.length };
}
function clearReplays() { store.replayFeed = []; saveStore(); broadcast(); return { ok: true }; }
function replayView() {
  const feed = Array.isArray(store.replayFeed) ? store.replayFeed : [];
  const economy = P1Features.economyFromReplays(feed.map((r) => ({ credits: r.credits, tankId: r.tankId, tankName: r.tankName })));
  let game = null;
  if (GameFeatures) {
    try {
      game = GameFeatures.computeGameFeatures({ tankSnapshots: {}, playerTanks: {}, averagesByTank: null,
        replayBattles: feed.map((r) => ({ map: r.map, mode: r.mode, result: r.result, damage: r.damage, frags: r.frags, credits: r.credits, platoon: r.platoon, tankId: r.tankId, tankName: r.tankName, date: r.date, accountId: store.account ? store.account.account_id : null, players: Array.isArray(r.players) ? r.players.map((p) => ({ accountId: p.accountId, nickname: p.name, platoonId: p.platoonId, team: p.team })) : [] })),
        accountId: store.account ? store.account.account_id : null, battleHistory: [], careerAvgDamage: (store.career && store.career.avgDamage) || null,
        topTanks: store.topTanks || [], masteryByTank: {}, journalDays: {}, sessionTanksToday: null,
        gameDayFn: (ms) => gameDayStr(ms), todayStr: gameDayStr() });
    } catch (e) { game = null; }
  }
  return { feed: feed.slice(0, 50), total: feed.length, economy, maps: game && game.mapsModes ? game.mapsModes.maps : null, modes: game && game.mapsModes ? game.mapsModes.modes : null, platoon: game && game.platoon ? game.platoon : null,
    note: 'Карты, режимы, взвод и кредиты — только из импортированных реплеев .wotbreplay. API Wargaming их не отдаёт.' };
}
// ---------- Бета-канал (п.178) и подпись latest.yml Ed25519 (п.288) ----------
// Бета-канал: autoUpdater.channel = 'beta', и electron-updater 6.8.11
// читает beta.yml вместо latest.yml (GenericProvider.getLatestVersion ->
// util.getChannelFilename(channel) = `${channel}.yml`; суффикс платформы
// добавляется в Provider.getCustomChannelName: beta-linux.yml на Linux,
// beta-mac.yml на macOS, beta.yml на Windows). Имя 'latest-beta*.yml'
// updater НЕ читает и НЕ запрашивает — такой файл в канале не нужен.
// Публичный ключ Ed25519 для проверки подписи канала — ВСТРОЕН
// (2.2.6): пара сгенерирована для канала, приватный ключ — только
// в CI релизов (tools/sign-latest-yml.js — и в src-build/tools/,
// и в staging-дереве репозитория релизов); сюда вписан ТОЛЬКО
// публичный ключ (пара заменена 11.12.2026 — старая потеряна).
// Пока ключа не было — проверка честно пропускалась
// (verifyLatestYmlSignature -> {reason:'no-key'}).
// С ключом: плохая подпись и ошибка загрузки подписи БЛОКИРУЮТ
// скачивание (fail closed, см. downloadAndInstallUpdate).
// ВАЖНО ДЛЯ РЕЛИЗА: <yml>.sig обязан существовать в канале (рядом
// с канальным yml) к моменту, когда версия с этим ключом пойдёт
// к пользователям, — иначе fail-closed заблокирует ВСЕ обновления:
// stable — latest.yml.sig (Linux: latest-linux.yml.sig),
// beta — beta.yml.sig (Linux: beta-linux.yml.sig). Файлы
// latest-beta*.yml НЕ подписываются — их никто не читает.
const LATEST_YML_PUBLIC_KEY_PEM = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAWgm15B56pWlO/pwuMsah9A1HIjKEfmkKvQN9zrgmJAo=\n-----END PUBLIC KEY-----';
function verifyLatestYmlSignature(text, signatureB64) {
  if (!LATEST_YML_PUBLIC_KEY_PEM) return { ok: false, reason: 'no-key', message: 'Публичный ключ подписи канала не настроен — проверка подписи пропущена (механика готова, ключ — у владельца).' };
  try {
    const key = crypto.createPublicKey(LATEST_YML_PUBLIC_KEY_PEM);
    const ok = crypto.verify(null, Buffer.from(String(text || ''), 'utf8'), key, Buffer.from(String(signatureB64 || ''), 'base64'));
    return { ok, reason: ok ? null : 'bad-signature' };
  } catch (e) { return { ok: false, reason: 'verify-error', message: String(e && e.message ? e.message : e) }; }
}
// Имя канального yml — ОДНО место истины (B1, 2.2.6): имя, которое
// проверяет verifyChannelSignature(), ДОЛЖНО совпадать с именем,
// которое читает electron-updater, иначе проверка — фикция
// (раньше verifier проверял несуществующий latest-beta*.yml, а updater
// читал beta*.yml — бета-обновления блокировались fail-closed с ошибкой
// про не тот файл, а при появлении latest-beta.yml скачивание шло бы
// по НЕпроверенному beta.yml). Поэтому имя выводится ИЗ ЖИВОГО
// autoUpdater.channel ровно так же, как это делает сам updater
// 6.8.11 (Provider.getCustomChannelName + util.getChannelFilename):
//   channel = autoUpdater.channel || 'latest' — в нашей сборке
//   build.publish НЕ задаёт channel, а autoUpdater.channel всегда
//   выставляется из store.settings.betaChannel (загрузка настроек
//   ниже и setBetaChannel), так что дефолт 'latest' — тот же, что
//   и getDefaultChannelName() у updater'а;
//   имя = channel + суффиксПлатформы + '.yml',
//   суффикс: '-linux' (+ '-<arch>' для не-x64) на Linux,
//   '-mac' на macOS, '' на Windows.
// Итог: stable — latest.yml / latest-linux.yml / latest-mac.yml;
// beta — beta.yml / beta-linux.yml / beta-mac.yml. CI ДОЛЖЕН
// сгенерировать И подписать beta.yml (+ beta-linux.yml, если есть
// Linux-сборка): beta.yml.sig рядом с beta.yml в корне канала;
// stable при этом НЕ меняется (latest.yml / latest.yml.sig как раньше).
function betaChannelName(on) { return on ? 'beta' : 'latest'; }
function updateChannelFileName(channel, platform, arch) {
  const base = (typeof channel === 'string' && channel) ? channel : 'latest';
  const suffix = platform === 'linux' ? ('-linux' + (arch === 'x64' ? '' : '-' + arch)) : platform === 'darwin' ? '-mac' : '';
  return base + suffix + '.yml';
}
function currentUpdateChannelFileName() {
  let channel = null;
  try { channel = autoUpdater.channel; } catch (e) { channel = null; }
  return updateChannelFileName(channel, process.platform, process.arch);
}
function setBetaChannel(on) {
  store.settings.betaChannel = !!on;
  try { autoUpdater.channel = betaChannelName(store.settings.betaChannel); } catch (e) { /* updater ещё не готов */ }
  saveStore(); broadcast();
  return { ok: true, betaChannel: store.settings.betaChannel };
}

// ---------- External AI post-battle analysis (2.1.8) ----------
// Free default: Pollinations Classic (text.pollinations.ai) — a public,
// documented, no-key OpenAI-compatible endpoint. Verified live 2026-12-09:
// GET /models answers (model openai-fast / GPT-6 Luna), POST /openai works;
// anonymous limits are 1 request per 45 s and 100 replies/day per IP
// (HTTP 402 FREE_LIMIT when exhausted — the app then says so honestly and
// keeps the local analysis). No key is ever embedded: a shared key would be
// exhausted/abused by all buyers at once.
// Optional own key (Settings): DeepSeek (api.deepseek.com) or OpenRouter
// (openrouter.ai, :free models exist) — the user enters THEIR OWN key, it
// stays on their PC and is sent only to that provider. Where to get one
// for free is explained in the Settings UI.
// Local rules-based analysis ALWAYS works and is always shown; the external
// one is an optional extra, clearly labelled with its source. Prompts carry
// only battle numbers (result, damage, averages, tank if known) — no
// account ids, no keys, no personal data.
const AI_PROVIDERS = {
  pollinations: { label: 'Pollinations (бесплатно, без ключа)', base: 'https://text.pollinations.ai/openai', model: 'openai', needsKey: false },
  deepseek: { label: 'DeepSeek (свой ключ)', base: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat', needsKey: true },
  openrouter: { label: 'OpenRouter (свой ключ)', base: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-oss-20b:free', needsKey: true }
};
function postJson(url, obj, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const lib = String(url).startsWith('https') ? https : http;
    const data = JSON.stringify(obj);
    const u = new URL(url);
    const req = lib.request({ method: 'POST', hostname: u.hostname, port: u.port || (String(url).startsWith('https') ? 443 : 80), path: u.pathname + u.search, headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'User-Agent': 'BlitzStats/' + APP_VERSION }, headers || {}) }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 1024 * 1024) req.destroy(new Error('too large')); });
      res.on('end', () => resolve({ status: res.statusCode || 0, body }));
    });
    req.setTimeout(timeoutMs || 60000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(data); req.end();
  });
}
let aiInFlight = false;
let aiLastRequestAt = 0;
// Full dossier for the AI (2.1.9): everything the model may cite —
// career, session, session tanks, best/worst tank, 30/90/365 dynamics,
// last battles, medals. The prompts demand that every conclusion and
// every piece of advice name a concrete number from this text.
// ---------- «Сессия vs карьера» (2.1.10) ----------
// What the session ADDED to the career, from real numbers only: the
// session base (store.session.base*) IS the career before the session,
// the current career is after it. Winrate was X% → became Y% (delta in
// percentage points), avg damage was A → became B (delta). Accuracy and
// survival have no «before» values — the base stores only battles/wins/
// damage — so they are never claimed here; the text says so by omission
// (no invented deltas). With 0 session battles there is nothing to add.
function sessionVsCareerText() {
  const c = store.career || {};
  const ses = sessionStats();
  if (!ses.battles) return 'Сессии пока нет (0 боёв) — оцени карьеру.';
  const beforeWr = ses.beforeWinrate, beforeDmg = ses.beforeAvgDamage;
  let t = 'За сессию к общей статистике добавилось: ' + ses.battles + ' боёв, ' + ses.wins + ' побед, ' + (ses.damage || 0) + ' урона.';
  if (beforeWr != null && c.winrate != null) {
    const d = +(c.winrate - beforeWr).toFixed(2);
    t += ' Винрейт карьеры был ' + beforeWr + '% → стал ' + c.winrate + '% (' + (d >= 0 ? '+' : '') + d + '%).';
  }
  if (beforeDmg != null && c.avgDamage != null) {
    const d = c.avgDamage - beforeDmg;
    t += ' Средний урон карьеры был ' + beforeDmg + ' → стал ' + c.avgDamage + ' (' + (d >= 0 ? '+' : '') + d + ').';
  }
  t += ' Точность и выживаемость сессии отдельно не считаются — API не отдаёт их за сессию, только за карьеру (точность ' + (c.hitRate != null ? c.hitRate + '%' : '—') + ', выживаемость ' + (c.survival != null ? c.survival + '%' : '—') + ').';
  return t;
}
function aiContextText(){
  const c = store.career || {};
  const ses = sessionStats();
  const parts = [];
  parts.push('Карьера: боёв ' + (c.regularBattles || 0) + ', побед ' + (c.wins || 0) + ', винрейт ' + (c.winrate != null ? c.winrate + '%' : '—') + ', средний урон ' + (c.avgDamage || '—') + ', выживаемость ' + (c.survival != null ? c.survival + '%' : '—') + ', точность ' + (c.hitRate != null ? c.hitRate + '%' : '—') + ', фрагов за бой ' + (c.fragsPerBattle != null ? c.fragsPerBattle : '—') + ', засветов за бой ' + (c.avgSpotted != null ? c.avgSpotted : '—') + ', средний опыт ' + (c.avgXp || '—') + ', рекорды: урон ' + (c.recordDamage || '—') + ', фраги ' + (c.recordFrags || '—') + ', опыт ' + (c.recordXp || '—') + '.');
  if (c.ratedBattles) parts.push('Рейтинговые бои: боёв ' + c.ratedBattles + ', винрейт ' + (c.ratedWinrate != null ? c.ratedWinrate + '%' : '—') + ', средний урон ' + (c.ratedAvgDamage || '—') + ', MM-рейтинг ' + (c.ratedMmRating || '—') + (c.ratedLeague ? ' (лига ' + (RATED_LEAGUE_RU[c.ratedLeague] || c.ratedLeague) + ')' : '') + '.');
  parts.push('Сессия: боёв ' + (ses.battles || 0) + ', побед ' + (ses.wins || 0) + ', винрейт ' + (ses.winrate != null ? ses.winrate + '%' : '—') + ', средний урон ' + (ses.avgDamage || '—') + '.');
  // 2.1.10: the session's contribution to the career, in numbers.
  parts.push('Сессия vs карьера: ' + sessionVsCareerText());
  const tr = trackingView;
  if (tr && tr.rows && tr.rows.length) {
    const top = tr.rows.slice(0, 5).map((r) => (r.name || 'Танк') + ': ' + r.battles + ' боёв, винрейт ' + (r.winrate != null ? r.winrate.toFixed(1) + '%' : '—') + ', урон ' + (r.damage || 0)).join('; ');
    parts.push('Танки сессии: ' + top + '.');
  }
  const tt = store.topTanks || [];
  if (tt.length) {
    const played = tt.filter((t) => (t.battles || 0) >= 5);
    const best = played.slice().sort((a, b) => (b.winrate || 0) - (a.winrate || 0))[0];
    const worst = played.slice().sort((a, b) => (a.winrate || 0) - (b.winrate || 0))[0];
    if (best) parts.push('Лучший танк (от 5 боёв): ' + best.name + ' — винрейт ' + (best.winrate != null ? best.winrate.toFixed(1) + '%' : '—') + ', средний урон ' + (best.avgDamage || '—') + ', боёв ' + best.battles + '.');
    if (worst && worst !== best) parts.push('Худший танк (от 5 боёв): ' + worst.name + ' — винрейт ' + (worst.winrate != null ? worst.winrate.toFixed(1) + '%' : '—') + ', средний урон ' + (worst.avgDamage || '—') + ', боёв ' + worst.battles + '.');
  }
  const dyn = computeDynamics();
  if (dyn && dyn.periods) {
    // 2.2.6: досье несёт винрейт/средний урон ЗА период (periodWinrate),
    // а не изменение карьеры (+0.08% вместо реальных 83.62% за период —
    // ИИ не мог сказать, что месяц сыгран лучше карьеры).
    const ds = dyn.periods.filter((pp) => pp.available).map((pp) => 'за ' + (pp.days === 365 ? 'год' : pp.days + ' дн.') + ': боёв ' + (pp.battles > 0 ? '+' : '') + pp.battles + ', винрейт за период ' + (pp.periodWinrate != null ? pp.periodWinrate.toFixed(2) + '%' : '—') + ' (карьера ' + (c.winrate != null ? c.winrate + '%' : '—') + '), средний урон за период ' + (pp.periodAvgDamage != null ? pp.periodAvgDamage : '—')).join('; ');
    if (ds) parts.push('Динамика: ' + ds + '.');
  }
  const hist = (store.battleHistory || []).slice(-5);
  if (hist.length) parts.push('Последние бои: ' + hist.map((h) => (h.wins ? 'победа' : 'поражение') + ', урон ' + (h.damage || 0)).join('; ') + '.');
  const ach = store.achievements;
  if (ach && ach.kinds) parts.push('Медалей: всего ' + ach.total + ', видов ' + ach.kinds + '.');
  return parts.join(' ');
}
// 2.2.3: чистим ответ ИИ от markdown — звёздочек, решёток, лишних
// пробелов. Модель и так проинструктирована отвечать без них, но
// страховка на стороне приложения гарантирует чистый текст в любом
// случае (пользователь: «без звёздочек форматирования»).
function cleanAiText(t) {
  let s = String(t || '');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
  s = s.replace(/__([^_]+)__/g, '$1');
  s = s.replace(/(^|\n)\s*#{1,6}\s*/g, '$1');
  s = s.replace(/(^|\n)\s*\*\s+/g, '$1• ');
  s = s.replace(/\*/g, '');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
async function requestAiAnalysis(battleId, force) {
  if (aiInFlight) return { ok: false, reason: 'busy', message: 'Разбор ИИ уже идёт — подождите.' };
  const lb = store.lastBattle;
  if (!lb || (battleId && lb.id !== battleId)) return { ok: false, reason: 'no-battle', message: 'Нет боя для разбора.' };
  if (!force && store.aiAnalysis && store.aiAnalysis.battleId === lb.id) return { ok: true, cached: true };
  const settings = store.settings || {};
  if (settings.aiEnabled === false) return { ok: false, reason: 'disabled', message: 'Внешний ИИ выключен в настройках — работает локальный разбор.' };
  const providerKey = settings.aiProvider || 'pollinations';
  const provider = AI_PROVIDERS[providerKey] || AI_PROVIDERS.pollinations;
  const apiKey = (settings.aiKey || '').trim();
  if (provider.needsKey && !apiKey) return { ok: false, reason: 'no-key', message: 'Для ' + provider.label + ' нужен ваш ключ — введите его в настройках (раздел «Разбор после боя»). Локальный разбор работает без ключа.' };
  // Pollinations free tier: 1 request per 45 s per IP.
  const now = Date.now();
  const lastAt = Math.max(aiLastRequestAt, store.aiLastAt ? new Date(store.aiLastAt).getTime() : 0);
  if (providerKey === 'pollinations' && !apiKey && now - lastAt < 45000) {
    const wait = Math.ceil((45000 - (now - lastAt)) / 1000);
    return { ok: false, reason: 'cooldown', message: 'Бесплатный ИИ (Pollinations): подождите ' + wait + ' сек между запросами (лимит — 1 запрос в 45 сек). Локальный разбор уже показан.' };
  }
  const c = store.career || {};
  const ses = sessionStats();
  const prompt = 'Ты — тренер по World of Tanks Blitz. Разбери последний бой и сессию игрока СТРОГО по цифрам ниже. Каждый вывод и каждый совет обязан опираться на конкретную цифру из данных и называть её. Запрещены общие фразы без цифр: «играйте аккуратнее», «старайтесь выживать», «тренируйтесь», «нужно играть лучше», «выводов нет». Если данных мало — скажи, каких именно цифр не хватает, и разбери то, что есть. Отвечай по-русски, простым текстом БЕЗ символов markdown (без **, без #, без звёздочек). Структура ответа: 1) Разбор последнего боя — 2-3 предложения с цифрами. 2) Сессия — что происходит сейчас, с цифрами. 3) Сильные стороны — с цифрами. 4) Слабые места — с цифрами. 5) Что делать в следующих 3-5 боях — 3 конкретных действия, каждое с цифрой-целью (например, «держать средний урон не ниже X»). 6) Сессия vs карьера — что сессия добавила к общей статистике: используй готовые цифры «Сессия vs карьера» из данных ниже, не считай сам; укажи, как изменились винрейт и средний урон карьеры. Не выдумывай карту, фраги и танк противника — их нет в данных. Данные. Последний бой: ' +
    'результат: ' + (lb.win === true ? 'победа' : lb.win === false ? 'поражение' : 'неизвестно') + ', ' +
    'боёв зафиксировано: ' + (lb.battles || 1) + ', урон за бой: ' + (lb.damage != null ? lb.damage : 'неизвестен') + ', ' +
    'танк: ' + (lb.tank || 'неизвестен') + '. ' + aiContextText();
  aiInFlight = true;
  try {
    const base = process.env.BLITZ_TEST_AI_URL || provider.base;
    const model = (providerKey === 'openrouter' && (settings.aiModel || '').trim()) ? settings.aiModel.trim() : provider.model;
    const headers = {};
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
    if (providerKey === 'openrouter') headers['HTTP-Referer'] = 'https://blitz-stats.pages.dev';
    const r = await postJson(base, { model, messages: [{ role: 'system', content: 'Ты — тренер по World of Tanks Blitz. Отвечай по-русски, коротко и по делу. Без символов markdown (без **, без #, без звёздочек).' }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 900 }, headers, 60000);
    aiLastRequestAt = Date.now(); store.aiLastAt = new Date().toISOString();
    let text = '';
    try {
      const d = JSON.parse(r.body);
      text = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || d.text || '';
      if (!text && d.error) throw new Error('AI: ' + (d.error.message || d.error.code || 'ошибка'));
    } catch (e) {
      if (e.message && e.message.indexOf('AI: ') === 0) throw e;
      text = String(r.body || '').trim();
    }
    if (r.status === 402) {
      const msg = 'Бесплатный дневной лимит ИИ исчерпан (Pollinations: 100 разборов в день с одного IP) — попробуйте завтра или введите свой ключ DeepSeek/OpenRouter в настройках. Локальный разбор работает.';
      store.aiAnalysisError = { battleId: lb.id, message: msg, at: new Date().toISOString() };
      saveStore(); broadcast();
      return { ok: false, reason: 'limit', message: msg };
    }
    if (r.status === 401 || r.status === 403) {
      const msg = 'Ключ ИИ отклонён провайдером (' + provider.label + ', HTTP ' + r.status + ') — проверьте ключ в настройках. Локальный разбор работает.';
      store.aiAnalysisError = { battleId: lb.id, message: msg, at: new Date().toISOString() };
      saveStore(); broadcast();
      return { ok: false, reason: 'bad-key', message: msg };
    }
    if (r.status === 429) {
      const msg = 'ИИ временно ограничил запросы (429) — попробуйте ещё раз через минуту. Локальный разбор работает.';
      store.aiAnalysisError = { battleId: lb.id, message: msg, at: new Date().toISOString() };
      saveStore(); broadcast();
      return { ok: false, reason: 'rate-limit', message: msg };
    }
    if (r.status < 200 || r.status >= 300 || !text) {
      const msg = 'Внешний ИИ не ответил (HTTP ' + (r.status || '—') + ') — показан локальный разбор.';
      store.aiAnalysisError = { battleId: lb.id, message: msg, at: new Date().toISOString() };
      saveStore(); broadcast();
      return { ok: false, reason: 'api-error', message: msg };
    }
    store.aiAnalysis = { battleId: lb.id, text: cleanAiText(text), provider: provider.label, at: new Date().toISOString() };
    store.aiAnalysisError = null;
    saveStore(); broadcast();
    return { ok: true };
  } catch (e) {
    const msg = 'Внешний ИИ недоступен (' + (e.message || 'ошибка сети') + ') — показан локальный разбор.';
    store.aiAnalysisError = { battleId: lb.id, message: msg, at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, reason: 'network', message: msg };
  } finally { aiInFlight = false; }
}

async function requestAiSessionAnalysis(force) {
  if (aiInFlight) return { ok: false, reason: 'busy', message: 'Разбор ИИ уже идёт — подождите.' };
  const ses = sessionStats();
  if (!ses.battles && !(store.career && store.career.regularBattles)) return { ok: false, reason: 'no-data', message: 'Нет данных для разбора сессии — сыграйте бой или выберите аккаунт.' };
  if (!force && store.aiSessionAnalysis && store.aiSessionAnalysis.sessionStartedAt === (store.session && store.session.startedAt)) return { ok: true, cached: true };
  const settings = store.settings || {};
  if (settings.aiEnabled === false) return { ok: false, reason: 'disabled', message: 'Внешний ИИ выключен в настройках — работает локальный разбор.' };
  const providerKey = settings.aiProvider || 'pollinations';
  const provider = AI_PROVIDERS[providerKey] || AI_PROVIDERS.pollinations;
  const apiKey = (settings.aiKey || '').trim();
  if (provider.needsKey && !apiKey) return { ok: false, reason: 'no-key', message: 'Для ' + provider.label + ' нужен ваш ключ — введите его в настройках. Локальный разбор работает без ключа.' };
  const now = Date.now();
  const lastAt = Math.max(aiLastRequestAt, store.aiLastAt ? new Date(store.aiLastAt).getTime() : 0);
  if (providerKey === 'pollinations' && !apiKey && now - lastAt < 45000) {
    const wait = Math.ceil((45000 - (now - lastAt)) / 1000);
    return { ok: false, reason: 'cooldown', message: 'Бесплатный ИИ (Pollinations): подождите ' + wait + ' сек между запросами (лимит — 1 запрос в 45 сек).' };
  }
  const prompt = 'Ты — тренер по World of Tanks Blitz. Разбери СЕССИЮ игрока СТРОГО по цифрам ниже. Каждый вывод и каждый совет обязан опираться на конкретную цифру из данных и называть её. Запрещены общие фразы без цифр: «играйте аккуратнее», «старайтесь выживать», «тренируйтесь», «нужно играть лучше», «выводов нет». Если данных мало — скажи, каких именно цифр не хватает, и разбери то, что есть. Отвечай по-русски, простым текстом БЕЗ символов markdown (без **, без #, без звёздочек). Структура ответа: 1) Сессия сейчас — 2-3 предложения с цифрами. 2) Сильные стороны сессии — с цифрами. 3) Слабые места сессии — с цифрами. 4) Какие танки тащат, а какие тянут вниз — с цифрами по танкам. 5) Что делать в следующих 3-5 боях — 3 конкретных действия, каждое с цифрой-целью. 6) Сессия vs карьера — что сессия добавила к общей статистике: используй готовые цифры «Сессия vs карьера» из данных ниже, не считай сам; укажи, как изменились винрейт и средний урон карьеры. Не выдумывай карту, фраги и танк противника — их нет в данных. Данные: ' + aiContextText();
  aiInFlight = true;
  try {
    const base = process.env.BLITZ_TEST_AI_URL || provider.base;
    const model = (providerKey === 'openrouter' && (settings.aiModel || '').trim()) ? settings.aiModel.trim() : provider.model;
    const headers = {};
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
    if (providerKey === 'openrouter') headers['HTTP-Referer'] = 'https://blitz-stats.pages.dev';
    const r = await postJson(base, { model, messages: [{ role: 'system', content: 'Ты — тренер по World of Tanks Blitz. Отвечай по-русски, коротко и по делу. Без символов markdown (без **, без #, без звёздочек). Каждый совет — с конкретной цифрой из данных.' }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 900 }, headers, 60000);
    aiLastRequestAt = Date.now(); store.aiLastAt = new Date().toISOString();
    let text = '';
    try {
      const d = JSON.parse(r.body);
      text = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || d.text || '';
      if (!text && d.error) throw new Error('AI: ' + (d.error.message || d.error.code || 'ошибка'));
    } catch (e) {
      if (e.message && e.message.indexOf('AI: ') === 0) throw e;
      text = String(r.body || '').trim();
    }
    const fail = (reason, msg) => { store.aiSessionError = { message: msg, at: new Date().toISOString() }; saveStore(); broadcast(); return { ok: false, reason, message: msg }; };
    if (r.status === 402) return fail('limit', 'Бесплатный дневной лимит ИИ исчерпан (Pollinations: 100 разборов в день с одного IP) — попробуйте завтра или введите свой ключ DeepSeek/OpenRouter в настройках.');
    if (r.status === 401 || r.status === 403) return fail('bad-key', 'Ключ ИИ отклонён провайдером (' + provider.label + ', HTTP ' + r.status + ') — проверьте ключ в настройках.');
    if (r.status === 429) return fail('rate-limit', 'ИИ временно ограничил запросы (429) — попробуйте ещё раз через минуту.');
    if (r.status < 200 || r.status >= 300 || !text) return fail('api-error', 'Внешний ИИ не ответил (HTTP ' + (r.status || '—') + ') — показан локальный разбор.');
    store.aiSessionAnalysis = { text: cleanAiText(text), provider: provider.label, at: new Date().toISOString(), sessionStartedAt: (store.session && store.session.startedAt) || null };
    store.aiSessionError = null;
    saveStore(); broadcast();
    return { ok: true };
  } catch (e) {
    const msg = 'Внешний ИИ недоступен (' + (e.message || 'ошибка сети') + ') — показан локальный разбор.';
    store.aiSessionError = { message: msg, at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, reason: 'network', message: msg };
  } finally { aiInFlight = false; }
}
// 2.2.3: разбор АККАУНТА внешним ИИ — отдельный блок (карьера:
// сильные и слабые стороны, танки, динамика, рекорды). Первичен
// внешний онлайн-ИИ (Pollinations бесплатно без ключа); локальный
// разбор — только запасной, когда онлайн недоступен. Ключ пользователя
// никуда не встраивается: свой ключ — только для DeepSeek/OpenRouter,
// хранится на ПК и отправляется только своему провайдеру.
async function requestAiAccountAnalysis(force) {
  if (aiInFlight) return { ok: false, reason: 'busy', message: 'Разбор ИИ уже идёт — подождите.' };
  const c = store.career || {};
  if (!c.regularBattles) return { ok: false, reason: 'no-data', message: 'Нет данных для разбора аккаунта — выберите аккаунт и обновите статистику.' };
  const sig = (c.regularBattles || 0) + ':' + (c.damageDealt || 0);
  if (!force && store.aiAccountAnalysis && store.aiAccountAnalysis.careerSig === sig) return { ok: true, cached: true };
  const settings = store.settings || {};
  if (settings.aiEnabled === false) return { ok: false, reason: 'disabled', message: 'Внешний ИИ выключен в настройках — работает локальный разбор.' };
  const providerKey = settings.aiProvider || 'pollinations';
  const provider = AI_PROVIDERS[providerKey] || AI_PROVIDERS.pollinations;
  const apiKey = (settings.aiKey || '').trim();
  if (provider.needsKey && !apiKey) return { ok: false, reason: 'no-key', message: 'Для ' + provider.label + ' нужен ваш ключ — введите его в настройках. Локальный разбор работает без ключа.' };
  const now = Date.now();
  const lastAt = Math.max(aiLastRequestAt, store.aiLastAt ? new Date(store.aiLastAt).getTime() : 0);
  if (providerKey === 'pollinations' && !apiKey && now - lastAt < 45000) {
    const wait = Math.ceil((45000 - (now - lastAt)) / 1000);
    return { ok: false, reason: 'cooldown', message: 'Бесплатный ИИ (Pollinations): подождите ' + wait + ' сек между запросами (лимит — 1 запрос в 45 сек).' };
  }
  const prompt = 'Ты — тренер по World of Tanks Blitz. Разбери АККАУНТ игрока СТРОГО по цифрам ниже. Каждый вывод и каждый совет обязан опираться на конкретную цифру из данных и называть её. Запрещены общие фразы без цифр: «играйте аккуратнее», «старайтесь выживать», «тренируйтесь», «нужно играть лучше», «выводов нет». Если данных мало — скажи, каких именно цифр не хватает, и разбери то, что есть. Отвечай по-русски, простым текстом БЕЗ символов markdown (без звёздочек, без решёток, без жирного). Структура ответа: 1) Карьера в целом — 2-3 предложения с цифрами. 2) Сильные стороны — с цифрами. 3) Слабые места — с цифрами. 4) Какие танки тащат, а какие тянут вниз — с цифрами по танкам. 5) Динамика за 7/30/90 дней — с цифрами, если есть. 6) Что делать в следующих 10 боях — 3 конкретных действия, каждое с цифрой-целью. Не выдумывай карту, фраги за бой и танк противника — их нет в данных. Данные: ' + aiContextText();
  aiInFlight = true;
  try {
    const base = process.env.BLITZ_TEST_AI_URL || provider.base;
    const model = (providerKey === 'openrouter' && (settings.aiModel || '').trim()) ? settings.aiModel.trim() : provider.model;
    const headers = {};
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
    if (providerKey === 'openrouter') headers['HTTP-Referer'] = 'https://blitz-stats.pages.dev';
    const r = await postJson(base, { model, messages: [{ role: 'system', content: 'Ты — тренер по World of Tanks Blitz. Отвечай по-русски, коротко и по делу. Без символов markdown (без звёздочек, без решёток). Каждый совет — с конкретной цифрой из данных.' }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 1000 }, headers, 60000);
    aiLastRequestAt = Date.now(); store.aiLastAt = new Date().toISOString();
    let text = '';
    try {
      const d = JSON.parse(r.body);
      text = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || d.text || '';
      if (!text && d.error) throw new Error('AI: ' + (d.error.message || d.error.code || 'ошибка'));
    } catch (e) {
      if (e.message && e.message.indexOf('AI: ') === 0) throw e;
      text = String(r.body || '').trim();
    }
    const fail = (reason, msg) => { store.aiAccountError = { message: msg, at: new Date().toISOString() }; saveStore(); broadcast(); return { ok: false, reason, message: msg }; };
    if (r.status === 402) return fail('limit', 'Бесплатный дневной лимит ИИ исчерпан (Pollinations: 100 разборов в день с одного IP) — попробуйте завтра или введите свой ключ DeepSeek/OpenRouter в настройках.');
    if (r.status === 401 || r.status === 403) return fail('bad-key', 'Ключ ИИ отклонён провайдером (' + provider.label + ', HTTP ' + r.status + ') — проверьте ключ в настройках.');
    if (r.status === 429) return fail('rate-limit', 'ИИ временно ограничил запросы (429) — попробуйте ещё раз через минуту.');
    if (r.status < 200 || r.status >= 300 || !text) return fail('api-error', 'Внешний ИИ не ответил (HTTP ' + (r.status || '—') + ') — показан локальный разбор.');
    store.aiAccountAnalysis = { text: cleanAiText(text), provider: provider.label, at: new Date().toISOString(), careerSig: sig };
    store.aiAccountError = null;
    saveStore(); broadcast();
    return { ok: true };
  } catch (e) {
    const msg = 'Внешний ИИ недоступен (' + (e.message || 'ошибка сети') + ') — показан локальный разбор.';
    store.aiAccountError = { message: msg, at: new Date().toISOString() };
    saveStore(); broadcast();
    return { ok: false, reason: 'network', message: msg };
  } finally { aiInFlight = false; }
}
function maybeAiAnalyze(lastBattle) {
  // Auto-request once per fresh single battle, in the background. The
  // local analysis is already on screen; this only adds the external one.
  try {
    if (!lastBattle || !lastBattle.id) return;
    if (store.aiAnalysis && store.aiAnalysis.battleId === lastBattle.id) return;
    if ((store.settings || {}).aiEnabled === false) return;
    requestAiAnalysis(lastBattle.id, false).catch(() => {});
  } catch (e) { /* never break the refresh path */ }
}

// Valid WG OpenID token for the CURRENT account (null when absent or
// expired). The token is what unlocks private.* fields in account/info.
function wgValidToken() {
  const a = store.wgAuth;
  if (!a || !a.access_token) return null;
  if (store.account && a.account_id && Number(a.account_id) !== Number(store.account.account_id)) return null;
  if (a.expires_at && a.expires_at * 1000 < Date.now() + 60000) return null; // expiring within a minute: treat as gone
  return a.access_token;
}
// account/info URL. With a valid OpenID token the request also carries
// access_token AND private.battle_life_time (total battle lifetime — the
// only private field the app uses, for average battle time). Without a
// token the field is NOT requested: a top-level battle_life_time broke
// all of 2.1.7, and private.* without a token is rejected too.
function accountInfoUrl(acc, key, tokenOverride) {
  // tokenOverride: fresh token from the login redirect, not stored yet.
  const tok = tokenOverride || wgValidToken();
  const fields = ACCOUNT_INFO_FIELDS + (tok ? ',private.battle_life_time' : '');
  return 'https://' + apiHost(acc.region) + '/wotb/account/info/?application_id=' + encodeURIComponent(key) + '&account_id=' + acc.account_id + '&extra=statistics.rating&fields=' + fields + (tok ? '&access_token=' + encodeURIComponent(tok) : '');
}
// Prolongate the OpenID token when it is about to expire (< 24 h left):
// auth/prolongate issues a fresh token for up to 14 more days, so a
// logged-in player is almost never asked to log in again. Best-effort:
// on any failure the old token keeps working until it really expires.
async function maybeProlongateToken() {
  const a = store.wgAuth;
  if (!a || !a.access_token || !a.expires_at) return;
  if (a.expires_at * 1000 - Date.now() > 24 * 3600 * 1000) return;
  const appId = wgAuthAppId(); if (!appId) return;
  try {
    const expiresAt = Math.floor(Date.now() / 1000) + 14 * 24 * 3600;
    const body = await postForm('https://' + wotApiHost(a.region || 'eu') + '/wot/auth/prolongate/', { application_id: appId, access_token: a.access_token, expires_at: String(expiresAt) }, 10000);
    const d = JSON.parse(body);
    if (d.status === 'ok' && d.data && d.data.access_token) {
      store.wgAuth = { access_token: d.data.access_token, account_id: d.data.account_id || a.account_id, nickname: a.nickname, expires_at: d.data.expires_at || expiresAt, region: a.region };
      saveStore(); broadcast();
    }
  } catch (e) { /* keep the old token until it expires */ }
}

// ---------- Wargaming OpenID login (2.1.7, дополнительный вариант) ----------
// "Войти через Wargaming" — вход через WG ID (OpenID): окно браузера с
// сайтом Wargaming, после входа WG перенаправляет на локальный адрес
// приложения с access_token, и аккаунт привязывается сам — без поиска
// по нику. Старый вход (API-ключ + поиск) остаётся и работает как раньше.
//
// HOW IT NEEDS AN application_id: auth/login требует application_id.
// Отдельный application_id «с правами на авторизацию» НЕ нужен —
// подходит любой обычный application_id из кабинета разработчика WG
// (официальный гайд Developer Room: приложения бывают Server и
// Standalone; для десктопа — Standalone, проверяется только сам
// application_id). В коде НЕТ вшитого ключа (см. комментарий в шапке:
// "No API key is embedded") — поэтому для входа используется ключ, уже
// сохранённый пользователем в настройках (его собственный
// application_id). Если ключа нет, вход через Wargaming недоступен, и
// приложение честно говорит об этом. Полностью без ключа вход заработает,
// только когда разработчик вшит свой application_id в константу
// WG_AUTH_APP_ID ниже (создать Standalone-приложение в кабинете
// разработчика WG и вставить его ID сюда).
//
// 2.1.8 ROOT CAUSE (проверено живым запросом 2026-12-09): методы
// авторизации живут на хосте WORLD OF TANKS, а не Blitz:
//   api.wotblitz.eu/wotb/auth/login/  -> METHOD_NOT_FOUND (код 404)
//   api.worldoftanks.eu/wot/auth/login/ -> работает (с неверным ключом
//   возвращает INVALID_APPLICATION_ID 407 — то есть endpoint реальный и
//   проверяет application_id первым). 2.1.7 открывала окно на мёртвый
//   метод, поэтому вход НЕ МОГ завершиться вообще — окно показывало
//   страницу ошибки WG. WG ID (OpenID) един для всех игр WG, поэтому
//   токен, выданный через wot/auth/login, подходит и для wotb/account/info.
//   То же касается logout/prolongate: они тоже только на wot-хосте и
//   только POST (GET с параметрами WG игнорирует).
// redirect_uri: WG не сверяет его со списком зарегистрированных адресов
// (в документации — просто «URL, куда перенаправить после входа»), так
// что локальный loopback-адрес http://127.0.0.1:<port>/ — стандартный
// приём для десктопных приложений. expires_at — максимум 2 недели от
// текущего момента (документация WG), поэтому запрашиваем ровно 14 дней;
// display=popup — компактная вёрстка для окна входа.
const WG_AUTH_APP_ID = '';
function wgAuthAppId() { return (WG_AUTH_APP_ID || '').trim() || (store.settings.apiKey || '').trim() || null; }
// Хост методов авторизации WG по региону (НЕ Blitz-хост api.wotblitz.*).
function wotApiHost(region) { return region === 'na' ? 'api.worldoftanks.com' : region === 'asia' ? 'api.worldoftanks.asia' : 'api.worldoftanks.eu'; }
let wgAuthServer = null, wgAuthWindow = null, wgAuthPort = 0;
function wgAuthLoginUrl(region, redirectUri) {
  const appId = wgAuthAppId();
  const expiresAt = Math.floor(Date.now() / 1000) + 14 * 24 * 3600; // максимум по документации WG: 2 недели
  return 'https://' + wotApiHost(region || 'eu') + '/wot/auth/login/?application_id=' + encodeURIComponent(appId) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&expires_at=' + expiresAt + '&display=popup';
}
function stopWgAuthServer() {
  try { if (wgAuthServer) wgAuthServer.close(); } catch (e) { /* already closed */ }
  wgAuthServer = null;
}
async function linkWgAccount(auth, region) {
  // auth: {access_token, account_id, nickname, expires_at} from WG redirect.
  // Loads public stats with the effective application_id (+access_token),
  // same data as selectAccount — no nickname search needed.
  const appId = wgAuthAppId();
  if (!appId) return { ok: false, reason: 'no-app-id', message: 'Нет application_id для входа. Введите ключ Wargaming API в настройках — он же используется как application_id для входа через Wargaming.' };
  const acc = { account_id: Number(auth.account_id), nickname: auth.nickname || '', region: region || store.settings.region || 'eu' };
  if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Wargaming не вернул ID аккаунта. Попробуйте ещё раз.' };
  const gen = ++accountGen; // 2.2.6 RACE: то же поколение, что у selectAccount — вход через WG и выбор по нику не перетирают друг друга
  try {
    const body = await fetchJson(accountInfoUrl(acc, appId, auth.access_token), 12000);
    const d = JSON.parse(body);
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.2.6 RACE: пока ждали account/info, выбрали другой аккаунт
    if (d.status !== 'ok' || !d.data || !d.data[acc.account_id]) return { ok: false, reason: 'api-error', message: 'API не вернул статистику этого аккаунта.' };
    const info = d.data[acc.account_id];
    acc.nickname = info.nickname || acc.nickname;
    store.account = acc;
    topTanksError = null; // новый аккаунт — старая ошибка топа прошлого аккаунта не показывается (ошибка новой загрузки — в topTanksLastError ниже)
    store.settings.region = acc.region;
    store.settings.nickname = acc.nickname;
    store.career = buildCareer(acc.account_id, info);
    if (store.career.lastBattleTime) store.lastBattleTime = store.career.lastBattleTime;
    store.lastRefreshSkipped = false;
    store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: store.career.regularBattles, baseDamage: (store.career.damageDealt != null ? store.career.damageDealt : (store.career.avgDamage || 0) * store.career.regularBattles), baseWins: store.career.wins, battles: 0, damage: 0, wins: 0 };
    store.sessionBattles = [];
    store.duo = null; duoView = null;
    store.wgAuth = { access_token: auth.access_token, account_id: acc.account_id, nickname: acc.nickname, expires_at: auth.expires_at || null, region: acc.region };
    store.lastFetchAt = new Date().toISOString(); lastApiFetch = Date.now();
    // 2.2.6 RACE: топ привязан к поколению (см. selectAccount) — устаревший
    // ответ прошлой загрузки не пишется в store.topTanks.
    const topGen = ++topTanksGen;
    const linkTop = await fetchTopTanks(acc, appId, topGen);
    if (topGen === topTanksGen) {
      store.topTanks = linkTop;
      // 2.2.6: ошибка загрузки топа — в topTanksError (см. selectAccount).
      if (topTanksLastError) topTanksError = topTanksLastError;
    }
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.2.6 RACE: пока грузили топ, выбрали другой аккаунт
    loadAchievements(false).catch(() => {});
    saveStore(); broadcast();
    return { ok: true, account: acc };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить статистику: ' + (e.message || 'ошибка сети') }; }
}
function handleWgAuthCallback(query) {
  // Called with the parsed query of the WG redirect. Returns a result
  // object; the HTTP handler turns it into the success/error page.
  if (!query || query.status !== 'ok' || !query.access_token || !query.account_id) {
    // WG error redirect carries status=error (+message/code). iOS Game
    // Center accounts without a linked email/social cannot log in at all
    // (документация WG) — WG отклонит вход именно так.
    const reason = (query && query.status === 'error') ? ('Wargaming отклонил вход' + (query.message ? ': ' + query.message : '. Попробуйте ещё раз.')) : 'Вход не завершён: Wargaming не вернул токен.';
    return Promise.resolve({ ok: false, reason: 'wg-error', message: reason });
  }
  const region = (query.region || store.settings.region || 'eu');
  return linkWgAccount({ access_token: query.access_token, account_id: query.account_id, nickname: query.nickname || '', expires_at: query.expires_at ? Number(query.expires_at) : null }, region);
}
async function startWgLogin(region) {
  const appId = wgAuthAppId();
  if (!appId) return { ok: false, reason: 'no-app-id', message: 'Для входа через Wargaming нужен application_id: введите свой ключ Wargaming API в настройках (он же — application_id), либо попросите разработчика вшить application_id приложения. Старый вход по ключу и поиску по нику работает как раньше.' };
  if (wgAuthServer) return { ok: false, reason: 'already-running', message: 'Окно входа уже открыто — завершите вход в нём.' };
  const http = require('http');
  const reg = region || store.settings.region || 'eu';
  // TEST ONLY: BLITZ_TEST_WG_AUTH serves a mock WG login page (no real
  // browser login). Value: 'success' (default) = auto-redirect with a
  // fake token; 'error' = WG error redirect; 'cancel' = a page that never
  // redirects, so the test can close the window (cancel path).
  const testMode = String(process.env.BLITZ_TEST_WG_AUTH || '');
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = null;
    const finish = (r) => {
      if (settled) return; settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      try { if (wgAuthWindow && !wgAuthWindow.isDestroyed()) wgAuthWindow.close(); } catch (e) { /* already closed */ }
      wgAuthWindow = null;
      setTimeout(stopWgAuthServer, 1500);
      resolve(r);
    };
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/mock-login') {
          if (testMode === 'cancel') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<html><body><h1>Mock WG login (cancel test)</h1><p>Эта страница никуда не перенаправляет.</p></body></html>');
            return;
          }
          const cb = testMode === 'error'
            ? 'http://127.0.0.1:' + wgAuthPort + '/?status=error&message=AUTH_CANCELLED&region=' + reg
            : 'http://127.0.0.1:' + wgAuthPort + '/?status=ok&access_token=<redacted>&account_id=596244581&nickname=TestPlayer&expires_at=' + (Math.floor(Date.now() / 1000) + 3600) + '&region=' + reg;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body><h1>Mock WG login</h1><a id="login" href="' + cb + '">Login as TestPlayer</a><script>document.getElementById("login").click();</script></body></html>');
          return;
        }
        const q = Object.fromEntries(u.searchParams.entries());
        const r = await handleWgAuthCallback(q);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(r.ok
          ? '<html><body><h1>Вход выполнен: ' + (store.account ? store.account.nickname : '') + '</h1><p>Можно закрыть это окно и вернуться в Blitz Stats.</p><script>window.close();</script></body></html>'
          : '<html><body><h1>Не удалось войти</h1><p>' + (r.message || '') + '</p></body></html>');
        finish(r);
      } catch (e) {
        try { res.writeHead(500); res.end('error'); } catch (e2) { /* ignore */ }
        finish({ ok: false, reason: 'callback-error', message: 'Ошибка обработки ответа Wargaming: ' + (e.message || e) });
      }
    });
    server.on('error', (e) => finish({ ok: false, reason: 'server-error', message: 'Не удалось открыть локальный адрес для входа: ' + (e.message || e) }));
    server.listen(0, '127.0.0.1', () => {
      wgAuthServer = server;
      wgAuthPort = server.address().port;
      const redirectUri = 'http://127.0.0.1:' + wgAuthPort + '/';
      const url = testMode ? redirectUri + 'mock-login' : wgAuthLoginUrl(reg, redirectUri);
      wgAuthWindow = new BrowserWindow({
        width: 900, height: 700, show: true, title: 'Вход через Wargaming',
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
      });
      wgAuthWindow.loadURL(url);
      hardenWebContents(wgAuthWindow.webContents, 'wg-auth');
      // 2.1.8 FIX: closing the window without logging in used to hang the
      // renderer forever (the promise only resolved on a callback, and a
      // dead setInterval stubbed the wait). Now cancel resolves at once.
      wgAuthWindow.on('closed', () => { wgAuthWindow = null; finish({ ok: false, reason: 'cancelled', message: 'Вход отменён: окно входа закрыто до завершения авторизации.' }); });
    });
    // 10-minute login timeout: the promise must never hang forever.
    timeoutId = setTimeout(() => finish({ ok: false, reason: 'timeout', message: 'Время входа истекло (10 минут). Попробуйте ещё раз.' }), 10 * 60 * 1000);
  });
}
async function wgLogout() {
  // Best-effort server-side logout, then drop the local token + account.
  try {
    const a = store.wgAuth;
    const appId = wgAuthAppId();
    // 2.1.8: logout — POST на wot-хост (см. комментарий выше). 2.1.7 делала
    // GET на несуществующий wotb-метод — токен на сервере не удалялся.
    if (a && a.access_token && appId) await postForm('https://' + wotApiHost(a.region || 'eu') + '/wot/auth/logout/', { application_id: appId, access_token: a.access_token }, 8000).catch(() => {});
  } catch (e) { /* logout is best-effort */ }
  store.wgAuth = null;
  store.account = null; store.career = null; store.topTanks = []; topTanksAttempted = false; topTanksError = null; store.achievements = null; store.tracking = null; trackingView = null; store.duo = null; duoView = null; vehiclesView = null;
  saveStore(); broadcast();
  return { ok: true };
}
function wgAuthState() {
  const a = store.wgAuth;
  if (!a || !a.access_token) return null;
  if (a.expires_at && a.expires_at * 1000 < Date.now()) return null; // expired, treated as logged out
  return { nickname: a.nickname || '', account_id: a.account_id, expires_at: a.expires_at || null, region: a.region || '' };
}
// Shared fetch: another player's career via account/info with the SAME
// API key the main stats use (requireApiKey) — no separate key, no
// separate account. Used by player comparison and by the duo session.
// 2.1.8: NO battle_life_time here. In 2.1.7 it was added to the fields list
// and broke EVERY account/info call (refresh, select, compare, duo): WG
// returns battle_life_time only inside the private section (needs
// access_token), so a top-level field request is rejected with
// INVALID_FIELDS (code 407) and the whole response is status:'error'.
// 2.1.6 worked live with exactly this list minus updated_at. Rating
// losses/damage_dealt/mm_rating are real statistics.rating fields (WG
// spec) — they power the rated-mode winrate / avg damage / MM-rating.
const ACCOUNT_INFO_FIELDS = 'nickname,updated_at,statistics.all.battles,statistics.all.wins,statistics.all.losses,statistics.all.damage_dealt,statistics.all.damage_received,statistics.all.frags,statistics.all.spotted,statistics.all.hits,statistics.all.shots,statistics.all.survived_battles,statistics.all.xp,statistics.rating.battles,statistics.rating.wins,statistics.rating.losses,statistics.rating.damage_dealt,statistics.rating.mm_rating';
async function fetchPlayerCareer(accountId, nickname, region, key) {
  const acc = { account_id: Number(accountId), nickname: nickname || '', region: region || 'eu' };
  if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Неверный ID аккаунта.' };
  try {
    const body = await fetchJson('https://' + apiHost(acc.region) + '/wotb/account/info/?application_id=' + encodeURIComponent(key) + '&account_id=' + acc.account_id + '&extra=statistics.rating&fields=' + ACCOUNT_INFO_FIELDS, 12000);
    const d = JSON.parse(body);
    if (d.status !== 'ok') return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'статистика игрока') };
    if (!d.data || !d.data[acc.account_id]) return { ok: false, reason: 'api-error', message: 'API не вернул статистику этого игрока.' };
    const info = d.data[acc.account_id];
    return { ok: true, player: { account_id: acc.account_id, nickname: info.nickname || acc.nickname, region: acc.region, career: buildCareer(acc.account_id, info) } };
  } catch (e) { return { ok: false, reason: 'api-error', message: 'Не удалось загрузить статистику игрока: ' + (e.message || 'ошибка сети') }; }
}
// "Сравнить игроков": me (current account, already in store) vs another
// player by nickname. The renderer searches the nickname first
// (searchPlayers) and passes the picked account_id here.
async function comparePlayer(accountId, nickname, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Сначала выберите свой аккаунт — найдите себя по нику или клану.' };
  const r = await fetchPlayerCareer(accountId, nickname, region || store.settings.region || 'eu', k.key);
  if (!r.ok) return r;
  // 2.2.3: недельная дельта соперника — при каждом сравнении сохраняем
  // снимок соперника; при следующем сравнении показываем прирост с
  // прошлого замера. Без снимка — честно «нет снимка», цифры не
  // выдумываются. Сравнение клана за неделю невозможно честно: нужна
  // история снимков по КАЖДОМУ участнику, а API отдаёт только текущие
  // цифры — поэтому дельта только для соперников, которых сравнивали.
  const snaps = store.cmpSnapshots || {};
  const key = String(r.player.account_id);
  const prev = snaps[key] || null;
  const c = r.player.career || {};
  snaps[key] = { date: gameDayStr(), battles: c.regularBattles || 0, wins: c.wins || 0, damage: c.damageDealt || 0 };
  store.cmpSnapshots = snaps; saveStore();
  r.prevSnap = prev;
  return r;
}
// 2.1.9: «Просмотр» игрока клана — та же загрузка карьеры, но БЕЗ
// требования выбранного основного аккаунта: на экране входа аккаунта
// ещё нет, а посмотреть чужую статистику надо уже там. comparePlayer
// по-прежнему требует свой аккаунт (сравнение — «я против него»).
async function previewPlayer(accountId, nickname, region) {
  const k = requireApiKey(); if (!k.ok) return k;
  return fetchPlayerCareer(accountId, nickname, region || store.settings.region || 'eu', k.key);
}

// ---------- Duo session (парная сессия / взвод) ----------
// Tracks TWO players at once since the start: me + a partner picked by
// nickname. Same delta idea as the solo session — career totals minus the
// snapshot taken at start — computed live for both sides, plus a platoon
// total. Partner totals are re-fetched from account/info on every refresh.
let duoView = null; // last computed duo view (in-memory; base persists in store.duo)
let lastDuoFetch = 0, duoInFlight = false;
function duoSideTotals(career, base) {
  const battles = Math.max(0, ((career && career.regularBattles) || 0) - ((base && base.battles) || 0));
  // 2.2.6: побед не может быть больше боёв (устаревшая база парной сессии).
  const wins = Math.min(Math.max(0, ((career && career.wins) || 0) - ((base && base.wins) || 0)), battles);
  const damage = Math.max(0, ((career && career.damageDealt) || 0) - ((base && base.damage) || 0));
  return { battles, wins, damage, winrate: battles ? +(100 * wins / battles).toFixed(2) : null, avgDamage: battles ? Math.round(damage / battles) : null };
}
function computeDuoView(partnerCareer) {
  const d = store.duo; if (!d) return null;
  const me = duoSideTotals(store.career || {}, d.baseMe);
  const partner = duoSideTotals(partnerCareer || {}, d.basePartner);
  const totalBattles = me.battles + partner.battles;
  const totalWins = me.wins + partner.wins;
  const totalDamage = me.damage + partner.damage;
  const total = { battles: totalBattles, wins: totalWins, damage: totalDamage, winrate: totalBattles ? +(100 * totalWins / totalBattles).toFixed(2) : null, avgDamage: totalBattles ? Math.round(totalDamage / totalBattles) : null };
  return { startedAt: d.startedAt, partnerInfo: d.partner, me, partner, total, hasBattles: totalBattles > 0, updatedAt: new Date().toISOString() };
}
async function startDuoSession(partnerId, partnerNick, region) {
  if (!store.account) return { ok: false, reason: 'no-account', message: 'Сначала выберите свой аккаунт — найдите себя по нику или клану.' };
  const k = requireApiKey(); if (!k.ok) return k;
  const r = await fetchPlayerCareer(partnerId, partnerNick, region || store.settings.region || 'eu', k.key);
  if (!r.ok) return r;
  const me = store.career || {};
  store.duo = {
    startedAt: new Date().toISOString(),
    accountId: store.account.account_id,
    partner: { account_id: r.player.account_id, nickname: r.player.nickname, region: r.player.region },
    baseMe: trackingTotals(me), basePartner: trackingTotals(r.player.career)
  };
  duoView = computeDuoView(r.player.career);
  lastDuoFetch = Date.now();
  saveStore(); broadcast();
  return { ok: true, view: duoView };
}
async function refreshDuo(force) {
  if (!store.duo) { duoView = null; return { ok: false, reason: 'no-duo' }; }
  if (duoInFlight) return { ok: false, reason: 'already-fetching' };
  const now = Date.now();
  if (!force && now - lastDuoFetch < currentRefreshMs()) return { ok: true, view: duoView };
  if (!store.account || store.account.account_id !== (store.duo.accountId || store.account.account_id)) return { ok: false, reason: 'account-changed', message: 'Аккаунт сменился — начните парную сессию заново.' };
  const k = requireApiKey(); if (!k.ok) return k;
  duoInFlight = true;
  try {
    const r = await fetchPlayerCareer(store.duo.partner.account_id, store.duo.partner.nickname, store.duo.partner.region, k.key);
    if (!r.ok) return { ok: false, reason: 'api-error', message: 'Не удалось обновить парную сессию: ' + (r.message || 'ошибка сети') };
    duoView = computeDuoView(r.player.career);
    lastDuoFetch = now; saveStore(); broadcast();
    return { ok: true, view: duoView };
  } finally { duoInFlight = false; }
}
function resetDuoSession() {
  if (!store.duo) return { ok: false, reason: 'no-duo', message: 'Парная сессия не начата.' };
  const d = store.duo;
  const me = store.career || {};
  // Re-snapshot both bases at "now"; partner totals are re-fetched lazily
  // on the next refresh (their base is reset from the last known career).
  d.startedAt = new Date().toISOString();
  d.baseMe = trackingTotals(me);
  if (duoView && duoView.partner) {
    // last known partner career totals = base + session delta so far
    const p = duoView.partner;
    d.basePartner = { battles: (d.basePartner.battles || 0) + (p.battles || 0), wins: (d.basePartner.wins || 0) + (p.wins || 0), damage: (d.basePartner.damage || 0) + (p.damage || 0) };
  }
  duoView = computeDuoView(null);
  lastDuoFetch = 0;
  saveStore(); broadcast();
  return { ok: true, view: duoView };
}
function stopDuoSession() { store.duo = null; duoView = null; saveStore(); broadcast(); return { ok: true }; }

// ---------- OTA ----------
// Единственный канал обновлений — GitHub (DIRECT_UPDATE_BASE, см. также
// app-update.yml, запечённый electron-builder). Muse-discovery удалён
// полностью (dev-security P0): никакого URL страницы канала, никакого
// скрытого окна с webSecurity:false, никакого 25-секундного рендера
// чужой страницы. Проверка отозванных ключей — напрямую через
// REVOKED_KEYS_URL (isKeyRevoked ниже), без discovery.
//

// Best-effort revoked-keys check. Returns true (revoked), false (not
// revoked) or null (could not check — the caller keeps the activation and
// stays silent, it never alarms the user).
async function isKeyRevoked(key) {
  // 1) GitHub channel revoked.json — direct, fast, plain GET.
  // TEST ONLY: BLITZ_TEST_REVOKED_URL points at a local test server.
  try {
    const url = process.env.BLITZ_TEST_REVOKED_URL || REVOKED_KEYS_URL;
    const body = await fetchJson(url, 6000);
    const d = JSON.parse(body);
    if (d && Array.isArray(d.revokedKeys)) {
      // Поток 3, п.293: в канале — только SHA-256 хеши ключей, сырых
      // ключей в revoked.json нет. Сравнение по хешу; сырое значение
      // тоже проверяется для обратной совместимости (если продавец
      // по старой инструкции внёс сырой ключ — он всё равно сработает).
      const hash = crypto.createHash('sha256').update(String(key)).digest('hex');
      return d.revokedKeys.includes(hash) || d.revokedKeys.includes(key);
    }
  } catch (e) { /* GitHub недоступен — проверка невозможна, не тревожим пользователя */ }
  return null;
}

// ---------- OTA via electron-updater (generic provider, latest.yml) ----------
// The feed is the DIRECT raw-file base URL (DIRECT_UPDATE_BASE, also baked
// into resources/app-update.yml by electron-builder). electron-updater
// appends /latest.yml and parses it as YAML. The channel page is never
// read for updates: its /s/ link serves viewer HTML and its raw HTML does
// not contain the feed JSON (proven by real Windows errors in 2.1.1/2.1.2),
// so any discovery based on it always ends in "channel not ready".
// Version comparison is semver.gt inside electron-updater (strict SemVer).
// Only the installed NSIS build self-updates; the portable .exe (which runs
// from the OS temp dir) offers a manual download instead.
function isPortable() {
  try {
    const tmp = os.tmpdir().toLowerCase();
    return process.execPath.toLowerCase().startsWith(tmp);
  } catch (e) { return false; }
}
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = false;
// 2.2.6 (D-M1, R-OTA-03): даунгрейд ЗАПРЕЩЁН. После 2.2.1 версии
// перенумеруются в 1.0.0 — 1.0.0 ставится ТОЛЬКО вручную, updater
// никогда не должен предлагать её как «обновление» поверх 2.2.x.
autoUpdater.allowDowngrade = false;
autoUpdater.logger = updaterLogger; // 2.1.11: every updater step goes to updater.log, not just the console
// 2.1.11: differential download OFF. A differentially rebuilt installer
// is one more thing that can silently fail (wrong blockmap -> bad file ->
// NSIS never starts, no error). A full 91 MB download is slower but can
// be verified byte-for-byte (sha512 in latest.yml) before launch.
autoUpdater.disableDifferentialDownload = true;
logUpdater('updater configured: version=' + APP_VERSION + ' differentialDownload=OFF');
let updateDownloaded = false;
let pendingInstall = false;
// 2.1.13: SINGLE-LAUNCH GUARD. Why it exists (proven on real Windows,
// OTA 2.1.11 -> 2.1.12): the update installed fine, but the installer
// window opened TWICE. Root cause, in code: downloadAndInstallUpdate()
// sets pendingInstall=true and awaits autoUpdater.downloadUpdate() — but
// inside electron-updater the 'update-downloaded' event is dispatched
// BEFORE that promise resolves (BaseUpdater.executeDownload: done() ->
// dispatchUpdateDownloaded() -> only then does doDownloadUpdate return).
// So the event handler below fires performQuitAndInstall() fire-and-
// forget, and a microtask later downloadAndInstallUpdate() calls
// performQuitAndInstall() AGAIN — while the first call is still awaiting
// verifyInstallerFile(). Both calls then find the same installer, both
// verify it, both spawn it, and only then (1.5 s later) does the app
// quit — two installer windows. There was no guard anywhere: no flag,
// and the old autoUpdater.quitAndInstall() had its own internal
// quitAndInstallCalled guard, which the 2.1.11 explicit-launch rewrite
// bypassed entirely.
// The guard: installLaunched is set SYNCHRONOUSLY (no await between
// check and set — JS is single-threaded, so concurrent calls cannot
// both pass) in launchInstallerExplicitly() before the first spawn
// attempt, and checked in every install path. A repeat call does
// nothing and reports install-already-launched (NOT a failure: no
// manual-install dialog, no updateInstallFailed). The ONLY release:
// if every launch method failed (spawn + openPath), nothing was
// actually launched, so the flag is cleared and a later retry is
// allowed — a failed launch can never double-launch.
let installLaunched = false;
let updateCheckInFlight = null;
// 2.2.6 (D-M1, п.283): исход последней проверки обновлений (для
// getState().updateCheck): state 'idle'|'checking'|'no-update'|
// 'update-available'|'failed', detail — пояснение/причина,
// checkedAt — ISO последней попытки. updateCheckFailedAt — момент
// последней НЕудачной проверки (backoff 15 мин для автопроверок).
let updateCheckState = { state: 'idle', detail: '', checkedAt: null };
let updateCheckFailedAt = 0;
// 2.2.6 (D-M1, R-OTA-05): номер текущей попытки скачивания 1–3
// (0 — скачивание не идёт); UI показывает честную попытку.
let updateDownloadAttempt = 0;
// 2.2.3: «Обновить сейчас» — только после проверки, подтвердившей
// обновление В ЭТОЙ сессии. Сохранённый updateAvailable из прошлой
// сессии НЕ даёт кнопке права называться «Обновить сейчас» до первой
// проверки после запуска (автопроверка идёт через 8 с; раньше — только
// «Проверить обновления»). Флаг ставится только при УСПЕШНОЙ проверке:
// провалившаяся проверка обновление не подтверждает. downloadAndInstall-
// Update всё равно перепроверяет перед скачиванием — это второй рубеж.
let updateCheckedThisSession = false;
// Base URL the provider resolves relative file URLs against: the DIRECT
// raw-file base (see DIRECT_UPDATE_BASE). In tests it is the
// BLITZ_TEST_FEED_URL override.
let feedBaseUrl = DIRECT_UPDATE_BASE;

function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1; }
  return 0;
}
// A stored update is STALE when its version is not newer than the running
// app. It can only be a leftover from the previous version: e.g. 2.1.5
// found 2.1.6 and saved updateAvailable, the user updated, and 2.1.6
// still carries "2.1.6 available" in store.json — the app then offers to
// "update" to the version it already runs (reported bug: installed 2.1.6
// showed "Доступна новая версия 2.1.6!"). electron-updater itself compares
// correctly (semver.eq -> not available), so a stale value can only get
// on screen via this persisted state — no check ever cleared it, and the
// 'update-available' event handler stored it without its own version
// check. A value NEWER than the installed version is kept: it is real,
// e.g. a banner shown while offline after a failed check.
function clearStaleUpdateAvailable() {
  const v = store.updateAvailable && store.updateAvailable.version;
  if (v && compareVersions(v, APP_VERSION) <= 0) {
    store.updateAvailable = null; saveStore(); broadcast();
    return true;
  }
  return false;
}
clearStaleUpdateAvailable(); // drop leftovers before the first window paints
// ---------- Integrity check (2.2.3) ----------
// integrity.json (рядом с app.asar, генерируется при упаковке) хранит
// sha256 ключевых файлов СБОРКИ. При запуске сверяем файлы внутри asar
// с манифестом: ловит случайную порчу и правку «на коленке». Честно:
// манифест лежит рядом и тоже правится, а опытный взломщик обойдёт
// любую клиентскую проверку — это рубеж против случайности и любителей,
// а не 100% защита. Несовпадение — предупреждение + запись в лог,
// приложение продолжает работу (ложное срабатывание не должно
// кирпичить ПК). В dev-исходниках манифеста нет — проверка пропускается.
let integrityChecked = false;
function verifyAppIntegrity() {
  if (integrityChecked) return;
  integrityChecked = true;
  try {
    if (!app.isPackaged && !process.env.BLITZ_TEST_INTEGRITY_MANIFEST) return;
    const manifestPath = process.env.BLITZ_TEST_INTEGRITY_MANIFEST || path.join(process.resourcesPath, 'integrity.json');
    if (!fs.existsSync(manifestPath)) return;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const bad = [];
    for (const [rel, hash] of Object.entries(manifest.files || {})) {
      try {
        const buf = fs.readFileSync(path.join(__dirname, rel));
        const got = crypto.createHash('sha256').update(buf).digest('hex');
        if (got !== hash) bad.push(rel);
      } catch (e) { bad.push(rel + ' (unreadable)'); }
    }
    if (bad.length) {
      const msg = 'Файлы приложения изменены или повреждены: ' + bad.join(', ') + '. Переустановите Blitz Stats с официального установщика.';
      logUpdater('integrity FAILED: ' + bad.join(', '));
      try { dialog.showMessageBox({ type: 'warning', title: 'Blitz Stats — проверка целостности', message: msg, buttons: ['Понятно'], defaultId: 0 }).catch(() => {}); } catch (e) { /* ignore */ }
      if (process.env.BLITZ_TEST_INTEGRITY_MANIFEST) console.log('[TEST] integrity result=', JSON.stringify({ ok: false, bad }));
    } else {
      logUpdater('integrity OK: ' + Object.keys(manifest.files || {}).length + ' files');
      if (process.env.BLITZ_TEST_INTEGRITY_MANIFEST) console.log('[TEST] integrity result=', JSON.stringify({ ok: true, files: Object.keys(manifest.files || {}).length }));
    }
  } catch (e) { /* never block startup */ }
}
// ---------- Quiet update notification (2.1.7) ----------
// Automatic checks run on launch and every 6 hours (see app-ready). When
// one finds a NEWER version, the banner appears (as before) plus ONE quiet
// OS notification — once per version, never again until a newer version
// shows up. No modal, no forced restart, no sound.
const { Notification } = require('electron');
function notifyUpdateAvailable(upd) {
  if (!upd || !upd.version) return;
  if (store.updateNotifiedVersion === upd.version) return; // already told once
  store.updateNotifiedVersion = upd.version; saveStore();
  try {
    if (Notification.isSupported()) {
      new Notification({
        title: 'Blitz Stats — доступна новая версия ' + upd.version,
        body: 'Нажмите «Обновить и перезапустить» в приложении, когда будет удобно.',
        silent: true
      }).show();
    }
  } catch (e) { /* notifications are best-effort */ }
  if (process.env.BLITZ_TEST_AUTOUPDATE) console.log('[TEST] notifyUpdateAvailable version=', upd.version);
}
// ---------- Post-battle OS notification (2.2.3) ----------
// After a battle is detected (auto, by API diff) or recorded manually,
// show ONE quiet OS notification with the result — the in-app «После
// боя» card + sound already exist; the OS notification reaches the user
// when the app is in the tray. Off via Настройки → Остальное →
// «Уведомления после боя» (default ON). Silent: no double sound.
function notifyAfterBattle(b) {
  if (!b || store.settings.notifyAfterBattle === false) return;
  try {
    if (!Notification.isSupported()) return;
    let title = 'Blitz Stats — бой окончен';
    let body = '';
    if (b.battles === 1) {
      title = 'Blitz Stats — ' + (b.win === true ? 'Победа' : b.win === false ? 'Поражение' : 'Бой окончен');
      body = 'Урон ' + (b.damage != null ? b.damage.toLocaleString('ru-RU') : '—') + (b.tank ? ' · ' + b.tank : '') + (b.record ? ' · 🏆 Новый рекорд урона за бой!' : '');
    } else if (b.battles > 1) {
      body = b.battles + ' боёв · побед ' + (b.wins || 0) + ' · урон ' + (b.totalDamage != null ? b.totalDamage.toLocaleString('ru-RU') : '—');
    } else return;
    new Notification({ title, body, silent: true }).show();
  } catch (e) { /* notifications are best-effort */ }
}
function sendUpdateProgress(pct) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('update-progress', pct);
  if (widgetWin && !widgetWin.isDestroyed()) widgetWin.webContents.send('update-progress', pct);
}
function updateInfoToState(info) {
  const files = info.files || [];
  const f = files.find((x) => /\.exe$/i.test(String(x.url || ''))) || files[0] || {};
  // 2.2.6 (O6): URL из канала валидируется СТРОГО — только абсолютный
  // https. Относительный url раньше молча резолвился против feedBaseUrl
  // (raw.githubusercontent.com) — ровно баг 2.1.15, который ловился
  // только на этапе скачивания (404). Теперь относительный/http/пустой
  // URL — это ошибка канала: downloadUrl=null + urlError, а вызывающие
  // места обязаны это обработать громко, а не предлагать обновление
  // с битым адресом и не говорить «у вас последняя версия».
  const rawUrl = String(f.url || info.path || '');
  let downloadUrl = null;
  let urlError = null;
  if (/^https:\/\//i.test(rawUrl)) {
    try { downloadUrl = new URL(rawUrl).toString(); }
    catch (e) { urlError = 'Некорректный URL обновления в канале: ' + rawUrl; }
  } else if (rawUrl) {
    urlError = 'Относительный или не-https URL обновления в канале: ' + rawUrl + ' (требуется абсолютный https — см. баг 2.1.15)';
  } else {
    urlError = 'В канале нет URL установщика для версии ' + (info.version || '?');
  }
  if (urlError) { logUpdater('updateInfoToState URL REJECTED: ' + urlError); try { console.error('[updater] ' + urlError); } catch (e) { /* ignore */ } }
  return {
    version: info.version,
    downloadUrl,
    urlError,
    releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
    publishedAt: info.releaseDate || '',
    portable: isPortable(),
    // 2.1.11: kept so the downloaded installer can be verified (size +
    // sha512) BEFORE it is launched — a bad file must never be run.
    sha512: (f && f.sha512) || info.sha512 || null,
    size: (f && f.size) || null
  };
}
autoUpdater.on('update-available', (info) => {
  const upd = updateInfoToState(info);
  // 2.2.6 (O6): битый URL канала — не повод молча стирать ранее
  // сохранённое хорошее обновление (clearStaleUpdateAvailable ниже):
  // фиксируем ошибку честно и выходим, оставив старое значение.
  if (upd.urlError) { store.lastUpdaterError = upd.urlError; store.lastUpdateCheckMessage = upd.urlError; saveStore(); broadcast(); return; }
  // Defence in depth: never banner a version that is not NEWER than the
  // installed one, whatever the feed or the event says (see
  // clearStaleUpdateAvailable — equal version must mean "latest", never
  // an update offer).
  if (upd.downloadUrl && compareVersions(upd.version, APP_VERSION) > 0) { store.updateAvailable = upd; saveStore(); broadcast(); notifyUpdateAvailable(upd); }
  else clearStaleUpdateAvailable();
});
autoUpdater.on('update-not-available', () => {
  if (store.updateAvailable) { store.updateAvailable = null; saveStore(); broadcast(); }
});
autoUpdater.on('download-progress', (p) => sendUpdateProgress(Math.round(p.percent || 0)));
autoUpdater.on('update-downloaded', () => {
  updateDownloaded = true; broadcast();
  logUpdater('update-downloaded: version=' + ((store.updateAvailable && store.updateAvailable.version) || '?') + ' pendingInstall=' + pendingInstall + ' installLaunched=' + installLaunched + ' installerPath=' + findDownloadedInstaller());
  // 2.1.13: this event fires BEFORE downloadUpdate()'s promise resolves
  // (see installLaunched comment above), so downloadAndInstallUpdate()
  // will call performQuitAndInstall() again a moment later — the guard
  // inside it makes that second call a no-op instead of a second window.
  if (pendingInstall) { pendingInstall = false; if (!installLaunched) performQuitAndInstall(); }
});
autoUpdater.on('error', (e) => {
  updateDownloading = false;
  pendingInstall = false; // 2.2.6: иначе после ошибки апдейтера повторный «Обновить» думал бы, что установка уже ждёт
  const msg = e && e.message ? e.message : String(e);
  logUpdater('updater ERROR: ' + msg);
  store.lastUpdaterError = msg; setUpdateStep('failed', msg); saveStore(); broadcast();
  console.error('[updater] error:', msg);
});

// 2.2.5 (п.300/207): зеркало OTA-канала как fallback — ПОДГОТОВЛЕНО, НЕ
// ВКЛЮЧЕНО. Список пуст: второго публичного адреса нет (п.549 запрещает
// зеркало сайта; Vercel-проект удалён). При наступлении триггеров из
// R2-плана (веб-репо, docs/stream8/R2-PLAN.md) сюда вписывается ОДИН
// generic-URL зеркала (R2 + свой домен), и проверка попробует его после
// падения GitHub. GitHub остаётся основным каналом и ручной ссылкой
// «Скачать с GitHub» в UI.
const OTA_FEED_FALLBACKS = [];
let updateCheckRetryTimer = null; // п.283: один ретрай через 15 мин при сбое
// 2.2.6 (O7): таймаут для промисов electron-updater. checkForUpdates() и
// downloadUpdate() без таймаута могли висеть вечно — updateCheckInFlight /
// updateDownloading залипали, и кнопка обновления умирала молча.
// Таймаут НЕ отменяет саму операцию внутри electron-updater (отмены там
// нет): зависшая проверка/загрузка продолжает жить фоном, но наши флаги
// сбрасываются, и пользователь получает честную ошибку + рабочую кнопку
// повтора. Повторный downloadUpdate() присоединяется к уже идущей
// загрузке electron-updater (он возвращает тот же downloadPromise),
// поэтому таймаут не плодит параллельных загрузок.
// 2.2.6 (13b): честный статус каждого шага OTA для рендерера —
// store.updateStep ('idle'|'checking'|'downloading'|'verifying'|
// 'installing'|'failed') + updateStepDetail. Идёт в getState() через
// существующий канал 'state' (без правок preload): UI уже показывает
// lastUpdateCheckMessage/lastUpdaterError, а шаг даёт состояние
// «что происходит прямо сейчас» и никогда не залипает в прошлом шаге:
// каждый выход из check/download/install ставит шаг явно.
function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ': таймаут ' + Math.round(ms / 1000) + ' с')), ms); });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}
const UPDATE_CHECK_TIMEOUT_MS = 60 * 1000; // проверка канала — 60 с
const UPDATE_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000; // ~300 МБ на медленной линии, НА ПОПЫТКУ (до ~45 мин + паузы всего); повтор присоединяется к идущей загрузке (см. выше)
function setUpdateStep(step, detail) {
  store.updateStep = step;
  store.updateStepDetail = detail || '';
  if (detail) store.lastUpdateCheckMessage = detail;
  // Без broadcast(): вызывающие места сами делают saveStore()/broadcast()
  // после смены состояния; на старте шага (checking/downloading) они
  // дополнительно зовут broadcast() явно, чтобы UI увидел шаг сразу.
}
async function checkForUpdates(manual) {
  if (updateCheckInFlight) return updateCheckInFlight;
  updateCheckInFlight = (async () => {
    try {
      // 2.2.6 (D-M1, п.283): автопроверка после неудачи — не раньше
      // чем через 15 мин (backoff). Ручная «проверить сейчас» — всегда.
      if (!manual && updateCheckFailedAt && Date.now() - updateCheckFailedAt < 15 * 60 * 1000) {
        // 2.2.6 (D-M1-fix, п.283): эта ветка тоже ставит зеркало
        // updateCheckState (раньше оно оставалось от прошлого терми-
        // нального значения, а «каждая ветка ставит состояние» было
        // неправдой). Состояние — 'failed' с честной причиной: проверка
        // не выполнялась, она отложена. И цепочка ретраев не умирает:
        // если таймер ретрая сработал чуть раньше окна backoff (или
        // ручная неудачная проверка сдвинула updateCheckFailedAt),
        // перепланируем ретрай на остаток окна.
        updateCheckState = { state: 'failed', detail: 'Проверка обновлений временно отложена после неудачи — следующая автоматическая попытка через 15 минут (или нажмите «Проверить обновления»).', checkedAt: new Date().toISOString() };
        if (!updateCheckRetryTimer) {
          const waitMs = Math.max(1000, 15 * 60 * 1000 - (Date.now() - updateCheckFailedAt));
          updateCheckRetryTimer = setTimeout(() => { updateCheckRetryTimer = null; checkForUpdates(false); }, waitMs);
        }
        return { ok: false, reason: 'check-backoff', message: 'Проверка обновлений временно отложена после неудачи — попробуйте позже или нажмите «Проверить обновления».' };
      }
      updateCheckState = { state: 'checking', detail: 'Проверка обновлений…', checkedAt: new Date().toISOString() };
      // Any check attempt first drops a stale banner (see above): even if
      // this check then fails on network, an equal-or-older stored version
      // must not stay on screen.
      clearStaleUpdateAvailable();
      setUpdateStep('checking', 'Проверка обновлений…'); broadcast();
      if (store.updateInstallFailed) { store.updateInstallFailed = false; saveStore(); broadcast(); }
      // TEST ONLY: override the feed with a local latest.yml server.
      // forceDevUpdateConfig is required because electron-updater refuses
      // to check when the app is not packaged (dev runs from source).
      if (process.env.BLITZ_TEST_FEED_URL) {
        autoUpdater.forceDevUpdateConfig = true;
        feedBaseUrl = process.env.BLITZ_TEST_FEED_URL;
        autoUpdater.setFeedURL({ provider: 'generic', url: process.env.BLITZ_TEST_FEED_URL });
      } else {
        // Production: единственный канал — GitHub (DIRECT_UPDATE_BASE).
        // Muse-discovery удалён (dev-security P0): проверка обновлений
        // больше не ходит на стороннюю страницу и не рендерит её в
        // скрытом окне. app-update.yml уже содержит то же значение.
        feedBaseUrl = DIRECT_UPDATE_BASE;
        autoUpdater.setFeedURL({ provider: 'generic', url: DIRECT_UPDATE_BASE });
      }
      // Dev-only: when running from source (not packaged), electron-updater
      // skips the check unless this flag is set (AppUpdater line ~278:
      // isEnabled = isPackaged || forceDevUpdateConfig). In production
      // isPackaged=true so the flag is a no-op; the feed URL above
      // (setFeedURL) takes precedence over any dev-app-update.yml.
      autoUpdater.forceDevUpdateConfig = true;
      logUpdater('checkForUpdates: feed=' + feedBaseUrl);
      // 2.2.6 (O7): таймаут 60 с — зависшая проверка больше не держит
      // updateCheckInFlight вечно (см. withTimeout).
      const result = await withTimeout(autoUpdater.checkForUpdates(), UPDATE_CHECK_TIMEOUT_MS, 'Проверка обновлений');
      logUpdater('checkForUpdates result: isUpdateAvailable=' + (result && result.isUpdateAvailable) + ' version=' + (result && result.updateInfo && result.updateInfo.version));
      // 2.2.6 (D-M1-fix, п.202): lastUpdateCheckAt ставится ТОЛЬКО на
      // успешных путях ниже (обновление найдено / последняя версия),
      // а не здесь: проваленная проверка (urlError, отозванный ключ,
      // catch) иначе считалась бы «успешной» для 6-часового троттла
      // автопроверки при запуске, и рестарт в течение 6 ч после сбоя
      // молча пропускал бы проверку.
      // License: if our activated key was revoked by the seller, deactivate it.
      if (store.license && store.license.key) {
        const revoked = await isKeyRevoked(store.license.key);
        if (revoked === true) {
          store.license.status = 'revoked'; store.lastUpdateCheckMessage = 'Ваш ключ аннулирован продавцом. Обратитесь к продавцу.'; setUpdateStep('idle'); updateCheckState = { state: 'failed', detail: store.lastUpdateCheckMessage, checkedAt: new Date().toISOString() }; saveStore(); broadcast();
          return { ok: false, reason: 'key-revoked', message: 'Ваш ключ аннулирован продавцом. Обратитесь к продавцу.' };
        }
      }
      if (result && result.isUpdateAvailable && result.updateInfo) {
        const upd = updateInfoToState(result.updateInfo);
        // 2.2.6 (O6): битый URL канала — это ошибка проверки, а не
        // «последняя версия»: бросаем в catch, чтобы UI показал
        // честную ошибку и сработал ретрай через 15 минут.
        if (upd.urlError) throw new Error(upd.urlError);
        // electron-updater already guarantees the feed version is newer,
        // but check again here: the banner must never offer the installed
        // version (or an older one) whatever the feed says.
        if (upd.downloadUrl && compareVersions(upd.version, APP_VERSION) > 0) {
          store.lastUpdateCheckAt = new Date().toISOString(); // 2.2.6 (D-M1-fix, п.202): успешная проверка
          store.updateAvailable = upd; store.lastUpdateCheckMessage = 'Найдена версия ' + upd.version + '!'; store.lastUpdaterError = null; setUpdateStep('idle'); updateCheckState = { state: 'update-available', detail: 'Найдена версия ' + upd.version + '!', checkedAt: new Date().toISOString() }; saveStore(); broadcast(); notifyUpdateAvailable(upd);
          updateCheckedThisSession = true; // 2.2.3: проверка подтвердила обновление в этой сессии
          return { ok: true, update: store.updateAvailable };
        }
      }
      // 2.2.1: успешная проверка стирает прошлую ошибку обновления — иначе
      // красная строка «Последняя ошибка обновления» висит вечно, даже когда
      // версия последняя (баг 2.2.0: «Please check update first»).
      store.lastUpdateCheckAt = new Date().toISOString(); // 2.2.6 (D-M1-fix, п.202): успешная проверка
      store.updateAvailable = null; store.lastUpdateCheckMessage = 'У вас последняя версия ' + APP_VERSION; store.lastUpdaterError = null; store.updateInstallFailed = false; setUpdateStep('idle'); updateCheckState = { state: 'no-update', detail: 'У вас последняя версия ' + APP_VERSION, checkedAt: new Date().toISOString() }; saveStore(); broadcast();
      updateCheckedThisSession = true; // 2.2.3: успешная проверка (даже «последняя версия») — сессия проверена
      return { ok: true, update: null, message: 'У вас последняя версия ' + APP_VERSION };
    } catch (e) {
      // 2.2.5 (п.300): зеркало пробуется только если настроено (список пуст —
      // код не меняет поведение, пока зеркала нет).
      for (const fb of OTA_FEED_FALLBACKS) {
        try {
          logUpdater('checkForUpdates: fallback feed=' + fb);
          autoUpdater.setFeedURL({ provider: 'generic', url: fb });
          const r2 = await withTimeout(autoUpdater.checkForUpdates(), UPDATE_CHECK_TIMEOUT_MS, 'Проверка обновлений (зеркало)');
          if (r2 && r2.isUpdateAvailable && r2.updateInfo) {
            const upd2 = updateInfoToState(r2.updateInfo);
            if (upd2.urlError) throw new Error(upd2.urlError);
            if (upd2.downloadUrl && compareVersions(upd2.version, APP_VERSION) > 0) {
              store.lastUpdateCheckAt = new Date().toISOString(); // 2.2.6 (D-M1-fix, п.202): успешная проверка (зеркало)
              store.updateAvailable = upd2; store.lastUpdateCheckMessage = 'Найдена версия ' + upd2.version + '!'; store.lastUpdaterError = null; setUpdateStep('idle'); updateCheckState = { state: 'update-available', detail: 'Найдена версия ' + upd2.version + '!', checkedAt: new Date().toISOString() }; saveStore(); broadcast(); notifyUpdateAvailable(upd2);
              updateCheckedThisSession = true;
              return { ok: true, update: store.updateAvailable };
            }
          }
          store.lastUpdateCheckAt = new Date().toISOString(); // 2.2.6 (D-M1-fix, п.202): успешная проверка (зеркало)
          store.updateAvailable = null; store.lastUpdateCheckMessage = 'У вас последняя версия ' + APP_VERSION; store.lastUpdaterError = null; store.updateInstallFailed = false; setUpdateStep('idle'); updateCheckState = { state: 'no-update', detail: 'У вас последняя версия ' + APP_VERSION, checkedAt: new Date().toISOString() }; saveStore(); broadcast();
          updateCheckedThisSession = true;
          return { ok: true, update: null, message: 'У вас последняя версия ' + APP_VERSION };
        } catch (e2) { logUpdater('checkForUpdates: fallback failed: ' + ((e2 && e2.message) || e2)); }
      }
      // 2.2.1: ошибка ПОСЛЕДНЕЙ проверки — показывается, пока следующая
      // успешная проверка её не сотрёт (см. выше).
      store.lastUpdateCheckMessage = 'Не удалось проверить обновления: ' + (e.message || 'нет интернета'); store.lastUpdaterError = (e.message || 'нет интернета'); setUpdateStep('failed', store.lastUpdateCheckMessage); updateCheckFailedAt = Date.now(); updateCheckState = { state: 'failed', detail: store.lastUpdateCheckMessage, checkedAt: new Date().toISOString() }; saveStore(); broadcast();
      // п.283 (2.2.6, D-M1): одна повторная проверка через 15 минут,
      // дальше — обычный цикл; автопроверки раньше 15 мин после сбоя
      // блокируются backoff в начале checkForUpdates.
      // 2.2.6 (D-M1-fix, п.283): таймер — 15 мин + 5 с запаса, чтобы он
      // не сработал на волос раньше окна backoff (иначе check-backoff
      // без перепланировки убивал бы цепочку; перепланировка на остаток
      // окна — второй рубеж, см. ветку backoff выше).
      if (!updateCheckRetryTimer) updateCheckRetryTimer = setTimeout(() => { updateCheckRetryTimer = null; checkForUpdates(false); }, 15 * 60 * 1000 + 5000);
      return { ok: false, reason: 'check-failed', message: 'Не удалось проверить обновления: ' + (e.message || 'нет интернета') };
    } finally { updateCheckInFlight = null; }
  })();
  return updateCheckInFlight;
}
// ---------- Explicit installer launch (2.1.11) ----------
// Why the old path failed on real Windows (2.1.9 -> 2.1.10, proven by the
// user, not by a mock): the app showed the download, closed, and NOTHING
// happened — no installer window, no error, relaunch still 2.1.9.
// The old performQuitAndInstall() trusted autoUpdater.quitAndInstall()
// entirely. Inside electron-updater that call is: install() — which only
// spawns the installer if downloadedUpdateHelper.downloadedFileInfo is
// set — then setImmediate(app.quit()). If the spawn silently fails (or
// the helper state is lost), the app still quits and the installer never
// runs, and the only trace was a console line nobody sees. The 10 s
// watchdog could not help either: once the app has quit there is nobody
// left to show its dialog.
// New path (2.1.11): the app itself resolves the downloaded installer,
// verifies it byte-for-byte, launches it EXPLICITLY, and only then quits.
// If any step fails the app STAYS OPEN and shows a dialog with a manual
// download button — silent failure is impossible by construction.
// The NSIS installer requests admin itself (RequestExecutionLevel admin
// in installer.nsi), so launching it directly shows the normal UAC
// prompt, exactly like a manual install.
// Where the installer lives: electron-updater's pending cache,
// <baseCachePath>/blitz-stats/pending/BlitzStats-Setup-<ver>.exe
// (updaterCacheDirName 'blitz-stats' in resources/app-update.yml).
function downloadedInstallerCandidates() {
  const list = [];
  // TEST ONLY: BLITZ_TEST_INSTALLER_PATH points the resolver at a fake file.
  if (process.env.BLITZ_TEST_INSTALLER_PATH) list.push(process.env.BLITZ_TEST_INSTALLER_PATH);
  try { const p = autoUpdater.installerPath; if (p) list.push(p); } catch (e) { /* helper not ready yet */ }
  try { const h = autoUpdater.downloadedUpdateHelper; if (h && h.file) list.push(h.file); } catch (e) { /* ignore */ }
  try {
    const ver = (store.updateAvailable && store.updateAvailable.version) || '';
    const base = app.baseCachePath || path.join(os.homedir(), 'AppData', 'Local');
    if (ver) list.push(path.join(base, 'blitz-stats', 'pending', 'BlitzStats-Setup-' + ver + '.exe'));
  } catch (e) { /* ignore */ }
  return [...new Set(list.filter(Boolean))];
}
function findDownloadedInstaller() {
  for (const p of downloadedInstallerCandidates()) {
    try { if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p; } catch (e) { /* try next */ }
  }
  // Last resort: any BlitzStats-Setup-*.exe in the pending cache, newest first.
  try {
    const base = app.baseCachePath || path.join(os.homedir(), 'AppData', 'Local');
    const dir = path.join(base, 'blitz-stats', 'pending');
    const files = fs.readdirSync(dir)
      .filter((f) => /^BlitzStats-Setup-.*\.exe$/i.test(f))
      .map((f) => path.join(dir, f))
      .filter((f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } })
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (files.length) return files[0];
  } catch (e) { /* no pending dir yet */ }
  return null;
}
function verifyInstallerFile(installerPath, expectedSha512, expectedSize) {
  return new Promise((resolve) => {
    let st;
    try { st = fs.statSync(installerPath); } catch (e) { return resolve({ ok: false, reason: 'file not found: ' + installerPath }); }
    if (!st.isFile() || st.size < 1000000) return resolve({ ok: false, reason: 'installer too small (' + st.size + ' bytes): ' + installerPath });
    if (expectedSize && st.size !== expectedSize) return resolve({ ok: false, reason: 'size mismatch: got ' + st.size + ', expected ' + expectedSize });
    if (!expectedSha512) return resolve({ ok: true, size: st.size, note: 'no sha512 in feed, size only' });
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(installerPath);
    stream.on('error', (e) => resolve({ ok: false, reason: 'cannot read installer: ' + (e.message || e) }));
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => {
      const got = hash.digest('base64');
      if (got !== expectedSha512) return resolve({ ok: false, reason: 'sha512 mismatch: got ' + got.slice(0, 16) + '..., expected ' + String(expectedSha512).slice(0, 16) + '...' });
      resolve({ ok: true, size: st.size });
    });
  });
}
function showManualInstallDialog(downloadUrl, reason) {
  const msg = 'Не удалось запустить установщик обновления' + (reason ? ' (' + reason + ')' : '') + '. Скачайте установщик вручную — он поставится поверх текущей версии, ключ и настройки сохранятся. Подробности — в журнале обновлений (updater.log).';
  try {
    dialog.showMessageBox({
      type: 'warning', title: 'Blitz Stats — обновление не установилось',
      message: msg,
      buttons: ['Скачать установщик вручную', 'Открыть журнал обновлений', 'Позже'],
      defaultId: 0
    }).then((r) => {
      if (r.response === 0 && downloadUrl) openDownloadUrl(downloadUrl);
      else if (r.response === 1) shell.openPath(updaterLogPath).catch(() => {});
    }).catch(() => {});
  } catch (e) { /* dialog must never crash the app */ }
}
async function launchInstallerExplicitly(installerPath) {
  // 2.1.13 SINGLE-LAUNCH GUARD (see installLaunched comment): claim the
  // launch SYNCHRONOUSLY, before any await/spawn, so a second concurrent
  // call — the event handler vs. downloadAndInstallUpdate()'s continuation
  // — is refused instead of spawning a second installer window.
  if (installLaunched) {
    logUpdater('launchInstallerExplicitly: installer already launched, ignoring duplicate call for ' + installerPath);
    return { ok: false, reason: 'install-already-launched', alreadyLaunched: true };
  }
  installLaunched = true;
  // First try: detached spawn, like electron-updater does internally —
  // but with logging, and the caller verifies the result instead of
  // assuming it worked.
  try {
    // nosemgrep justification (detect-child-process): installerPath is the updater-verified downloaded Setup file built by the app's own updater (or a temp file created by the built-in self-test); args are fixed literals. No user/remote input reaches the command.
    const child = spawn(installerPath, ['--updated', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: false }); // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
    // 2.2.6 (O5): раньше промис резолвился ok:true по таймауту 1500 мс
    // (resolve(child.pid || -1)) — поздняя ошибка spawn (EACCES/
    // антивирус позже 1,5 с) игнорировалась флагом done, приложение
    // закрывалось, а установщик не запускался. Теперь ok:true —
    // ТОЛЬКО при событии 'spawn' (процесс реально создан) либо при
    // наблюдаемом child.pid после долгого ожидания. Таймаут без pid —
    // провал spawn: глушим зависший дочерний процесс (best effort,
    // чтобы он не запустил второй установщик позже) и падаем в
    // fallback shell.openPath ниже.
    const pid = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      child.on('error', (e) => { logUpdater('spawn installer error: ' + (e.message || e)); finish(null); });
      child.on('spawn', () => { finish(child.pid || null); });
      setTimeout(() => {
        if (done) return;
        if (child.pid) { logUpdater('spawn installer: no spawn event in 10 s, but pid=' + child.pid + ' — treating as launched'); finish(child.pid); }
        else { logUpdater('spawn installer: no spawn event in 10 s and no pid — treating as failed'); try { child.kill(); } catch (e) { /* ignore */ } finish(null); }
      }, 10000);
    });
    try { child.unref(); } catch (e) { /* ignore */ }
    if (pid) return { ok: true, method: 'spawn', pid };
    logUpdater('spawn installer: no pid, falling back to shell.openPath');
  } catch (e) { logUpdater('spawn installer threw: ' + (e.message || e)); }
  // Fallback: open with the default handler (shows UAC via the NSIS manifest).
  try {
    const err = await shell.openPath(installerPath);
    if (!err) return { ok: true, method: 'openPath', pid: null };
    logUpdater('shell.openPath installer failed: ' + err);
  } catch (e) { logUpdater('shell.openPath installer threw: ' + (e.message || e)); }
  // 2.1.13: both launch methods failed — nothing was actually launched,
  // so release the guard: a later retry (or the manual-download dialog)
  // must still be able to launch. A successful launch never releases it.
  installLaunched = false;
  logUpdater('installer launch failed (spawn + openPath), guard released for retry');
  return { ok: false, reason: 'installer launch failed (spawn + openPath)' };
}
// Central install step (2.1.11 rewrite): resolve + verify + EXPLICITLY
// launch the downloaded installer, then quit. Returns a result object;
// on failure the app stays open and shows the manual-install dialog.
// TEST ONLY: BLITZ_TEST_INSTALL_WATCHDOG=1 keeps the old simulated-veto
// behaviour (sets updateInstallFailed after ~3 s, no real launch).
// TEST ONLY: BLITZ_TEST_2_1_11_DRYRUN=1 verifies + logs but never spawns
// or quits (used by the xvfb test with a fake installer file).
let installWatchdog = null;
async function performQuitAndInstall() {
  const upd = store.updateAvailable;
  const version = (upd && upd.version) || '?';
  const downloadUrl = (upd && upd.downloadUrl) || null;
  logUpdater('performQuitAndInstall: version=' + version + ' portable=' + isPortable());
  if (process.env.BLITZ_TEST_INSTALL_WATCHDOG) {
    logUpdater('TEST: simulated veto, watchdog armed');
    if (installWatchdog) clearTimeout(installWatchdog);
    installWatchdog = setTimeout(() => {
      installWatchdog = null;
      store.updateInstallFailed = true; saveStore(); broadcast();
      logUpdater('TEST: watchdog fired, updateInstallFailed=true');
    }, 3000);
    return { ok: false, simulated: true };
  }
  if (isPortable()) {
    // Portable cannot self-update; this path is only reached from the
    // update-downloaded event, downloadAndInstallUpdate handles portable
    // itself — but never silently quit here.
    logUpdater('portable build: refusing quitAndInstall, opening manual download');
    if (downloadUrl) openDownloadUrl(downloadUrl);
    return { ok: false, reason: 'portable' };
  }
  const installerPath = findDownloadedInstaller();
  if (!installerPath) {
    const reason = 'скачанный установщик не найден в кэше обновлений (candidates: ' + downloadedInstallerCandidates().join(', ') + ')';
    logUpdater('ERROR: ' + reason);
    // 2.2.6 (O4): событие update-downloaded было, а файла нет — флаг
    // сбрасывается, иначе повторный клик «Обновить» вечно шёл бы по
    // ветке updateDownloaded и снова искал тот же отсутствующий файл.
    updateDownloaded = false; pendingInstall = false;
    store.updateInstallFailed = true; store.lastUpdaterError = reason; setUpdateStep('failed', reason); saveStore(); broadcast();
    showManualInstallDialog(downloadUrl, reason);
    return { ok: false, reason };
  }
  logUpdater('installer found: ' + installerPath);
  setUpdateStep('verifying', 'Проверка установщика…'); broadcast();
  const verified = await verifyInstallerFile(installerPath, upd && upd.sha512, upd && upd.size);
  if (!verified.ok) {
    logUpdater('ERROR: installer verification failed: ' + verified.reason);
    // 2.2.6 (O4): битый файл больше не считается «скачанным» — иначе
    // повторный клик «Обновить» запускал бы тот же битый файл по кругу
    // без повторной загрузки. Сброс флага заставляет следующий клик
    // скачать установщик заново (electron-updater при этом может
    // переиспользовать кэш только при совпадении sha512 — битый файл
    // под него не подходит, см. getValidCachedUpdateFile).
    updateDownloaded = false; pendingInstall = false;
    store.updateInstallFailed = true; store.lastUpdaterError = verified.reason; setUpdateStep('failed', verified.reason); saveStore(); broadcast();
    showManualInstallDialog(downloadUrl, verified.reason);
    return { ok: false, reason: verified.reason };
  }
  logUpdater('installer verified: size=' + verified.size + ' bytes' + (verified.note ? ' (' + verified.note + ')' : ''));
  if (process.env.BLITZ_TEST_2_1_11_DRYRUN) {
    // 2.1.13: the dry run simulates a launch, so it claims the guard too
    // (check+set with no await between — race-free). A second call, like
    // the real double path (event handler + downloadAndInstallUpdate),
    // must report already-launched instead of "launching" again.
    if (installLaunched) {
      logUpdater('performQuitAndInstall: installer already launched (dry run), ignoring duplicate call');
      return { ok: false, reason: 'install-already-launched', alreadyLaunched: true };
    }
    installLaunched = true;
    logUpdater('DRY RUN: would launch installer ' + installerPath + ' (spawn skipped, no quit)');
    console.log('[TEST] 2.1.11 dry-run launched=true installer=' + installerPath + ' size=' + verified.size);
    return { ok: true, dryRun: true, installerPath, size: verified.size };
  }
  // 2.1.13 fast path: a sequential repeat call (button pressed twice,
  // event already handled) never reaches the spawn.
  if (installLaunched) {
    logUpdater('performQuitAndInstall: installer already launched, ignoring duplicate call');
    return { ok: false, reason: 'install-already-launched', alreadyLaunched: true };
  }
  const launched = await launchInstallerExplicitly(installerPath);
  if (launched.alreadyLaunched) {
    // 2.1.13: NOT a failure — the installer IS running (launched by the
    // parallel path). No manual-install dialog, no updateInstallFailed.
    logUpdater('performQuitAndInstall: duplicate call, installer already launched by the other path');
    return { ok: false, reason: 'install-already-launched', alreadyLaunched: true };
  }
  if (!launched.ok) {
    logUpdater('ERROR: ' + launched.reason);
    // 2.2.6: updateDownloaded НЕ сбрасывается здесь намеренно — файл
    // проверен (sha512 сошёлся), не запустился только сам установщик
    // (EACCES/антивирус): повторный клик попробует запустить тот же
    // файл без повторной загрузки. Сброс — только при битой
    // верификации/отсутствии файла (ветки выше).
    store.updateInstallFailed = true; store.lastUpdaterError = launched.reason; setUpdateStep('failed', launched.reason); saveStore(); broadcast();
    showManualInstallDialog(downloadUrl, launched.reason);
    return { ok: false, reason: launched.reason };
  }
  logUpdater('installer launched via ' + launched.method + (launched.pid ? ' pid=' + launched.pid : '') + '; quitting app in 1.5 s');
  quitting = true;
  store.updateInstallFailed = false; setUpdateStep('installing', 'Установщик запущен — приложение перезапускается…'); saveStore(); broadcast();
  setTimeout(() => { try { app.quit(); } catch (e) { logUpdater('app.quit threw: ' + (e.message || e)); } }, 1500);
  if (installWatchdog) clearTimeout(installWatchdog);
  installWatchdog = setTimeout(() => {
    installWatchdog = null;
    // Still alive 12 s after launch: the quit was vetoed somewhere.
    // The installer is already running (or waiting at its welcome page),
    // so just tell the user to close the app via the tray.
    logUpdater('watchdog: app still alive 12 s after installer launch');
    store.updateInstallFailed = true; store.lastUpdaterError = 'Приложение не закрылось для установки — закройте его через трей (правый клик → «Выйти»), установщик уже запущен.'; saveStore(); broadcast();
    try {
      dialog.showMessageBox({
        type: 'warning', title: 'Blitz Stats — закройте приложение',
        message: 'Установщик обновления уже запущен. Закройте приложение (трей → «Выйти»), чтобы установка продолжилась.',
        buttons: ['Понятно'], defaultId: 0
      }).catch(() => {});
    } catch (e) { /* ignore */ }
  }, 12000);
  return { ok: true, installerPath, method: launched.method, pid: launched.pid || null };
}
// 2.2.6: проверка подписи канала Ed25519 перед скачиванием.
// Механизм verifyLatestYmlSignature() существовал, но был мёртв
// (пустой ключ); ключ встроен в LATEST_YML_PUBLIC_KEY_PEM, и эта
// функция реально вызывает его в потоке обновления (см.
// downloadAndInstallUpdate ниже). Fail closed, когда ключ настроен:
// плохая подпись, ошибка верификации, ошибка загрузки yml ИЛИ подписи
// — скачивание НЕ начинается. Когда ключ пуст — честный пропуск
// с записью в лог (старое поведение). Файл подписи — <yml>.sig рядом
// с канальным yml (latest.yml или beta.yml при бета-канале;
// суффикс платформы — см. currentUpdateChannelFileName выше).
async function verifyChannelSignature() {
  const keyConfigured = !!LATEST_YML_PUBLIC_KEY_PEM;
  // Имя канального файла — то же, что читает electron-updater:
  // currentUpdateChannelFileName() выводит его из живого
  // autoUpdater.channel ровно по формуле updater'а 6.8.11
  // (Provider.getCustomChannelName + util.getChannelFilename):
  // latest.yml / latest-linux.yml на stable, beta.yml /
  // beta-linux.yml на бета-канале. Проверяется подпись именно того
  // файла, по которому updater решает, что скачивать, — иначе
  // проверка была бы фикцией.
  const ymlName = currentUpdateChannelFileName();
  try {
    const feed = (typeof feedBaseUrl === 'string' && feedBaseUrl) ? feedBaseUrl : DIRECT_UPDATE_BASE;
    const base = feed.replace(/\/?$/, '/');
    let yml;
    try { yml = await fetchJson(base + ymlName, 10000); }
    catch (e) {
      const msg = 'Не удалось загрузить ' + ymlName + ' из канала: ' + (e && e.message ? e.message : e);
      logUpdater('channel signature check: ' + msg);
      if (keyConfigured) return { ok: false, message: msg + ' Скачивание остановлено для безопасности.' };
      return { ok: true, skipped: true };
    }
    let sig = null;
    try { sig = await fetchJson(base + ymlName + '.sig', 10000); }
    catch (e) {
      const msg = 'Не удалось загрузить подпись канала (' + ymlName + '.sig): ' + (e && e.message ? e.message : e);
      logUpdater('channel signature check: ' + msg);
      if (keyConfigured) return { ok: false, message: msg + ' Скачивание остановлено для безопасности. Обратитесь к разработчику.' };
      logUpdater('channel signature check: ключ не настроен — проверка пропущена (файл подписи появится с CI-подписью).');
      return { ok: true, skipped: true };
    }
    const v = verifyLatestYmlSignature(yml, String(sig).trim());
    if (v.ok) { logUpdater('channel signature: OK (' + ymlName + ')'); return { ok: true }; }
    if (v.reason === 'no-key') { logUpdater('channel signature: skipped (no-key)'); return { ok: true, skipped: true }; }
    logUpdater('channel signature FAILED: ' + v.reason);
    return { ok: false, message: 'Подпись канала обновлений не сошлась (' + v.reason + ') — скачивание остановлено для безопасности. Обратитесь к разработчику.' };
  } catch (e) {
    const msg = 'Проверка подписи канала не удалась: ' + (e && e.message ? e.message : e);
    logUpdater('channel signature check failed: ' + msg);
    if (keyConfigured) return { ok: false, message: msg + ' Скачивание остановлено для безопасности.' };
    return { ok: true, skipped: true };
  }
}
async function downloadAndInstallUpdate() {
  let upd = store.updateAvailable;
  if (!upd) return { ok: false, message: 'Обновление не найдено — сначала нажмите «Проверить обновления»' };
  if (isPortable()) {
    // Portable .exe cannot self-update: open the installer for a manual download.
    if (upd.downloadUrl) openDownloadUrl(upd.downloadUrl);
    return { ok: true, manual: true, message: 'Портативная версия не обновляется сама. Скачивание установщика открыто в браузере — установите его, и дальше обновления будут приходить по воздуху.' };
  }
  // 2.1.13: the installer is already running (launched by the
  // update-downloaded event or an earlier click) — a repeat call, e.g. a
  // second click on «Обновить», must not start a second installer.
  if (installLaunched) return { ok: true, message: 'Установщик обновления уже запущен — дождитесь окончания установки.' };
  if (updateDownloaded) { const r = await performQuitAndInstall(); return r.ok ? { ok: true, message: 'Установщик запущен, приложение перезапускается для установки…' } : r.alreadyLaunched ? { ok: true, message: 'Установщик обновления уже запущен — дождитесь окончания установки.' } : { ok: false, message: 'Установка не запустилась: ' + (r.reason || 'см. журнал обновлений') }; }
  if (updateDownloading) return { ok: false, message: 'Загрузка уже идёт' };
  // 2.2.1: «Please check update first» — electron-updater требует, чтобы
  // checkForUpdates() прошёл В ЭТОЙ сессии, прежде чем downloadUpdate().
  // Сохранённый updateAvailable из прошлой сессии этого не даёт: после
  // перезапуска кнопка «Обновить сейчас» падала именно с этой ошибкой
  // (а красная строка потом висела навсегда — см. checkForUpdates).
  // Поэтому перед скачиванием всегда проверяем обновления заново.
  const chk = await checkForUpdates(true);
  if (!chk.ok || !chk.update) return { ok: false, message: 'Не удалось подтвердить обновление: ' + ((chk && chk.message) || ('у вас последняя версия ' + APP_VERSION)) };
  const freshUpd = store.updateAvailable;
  if (!freshUpd) return { ok: false, message: 'У вас последняя версия ' + APP_VERSION };
  upd = freshUpd;
  // 2.2.6 (O6): защита в глубину — сюда не должен дойти update без
  // абсолютного https-адреса (checkForUpdates бросает на urlError),
  // но если дошёл — не скачиваем, а честно отказываемся.
  if (!upd.downloadUrl || !/^https:\/\//i.test(String(upd.downloadUrl))) return { ok: false, message: 'Канал обновлений вернул обновление без адреса установщика — скачивание остановлено для безопасности.' };
  // 2.2.5 (п.288) + 2.2.6: подпись канала Ed25519 — fail closed при
  // настроенном ключе (см. verifyChannelSignature выше).
  const sigCheck = await verifyChannelSignature();
  if (!sigCheck.ok) {
    setUpdateStep('failed', sigCheck.message);
    updateCheckState = { state: 'failed', detail: sigCheck.message, checkedAt: new Date().toISOString() }; // 2.2.6 (D-M1-fix, п.283): зеркала не расходятся — updateCheckState тоже 'failed', а не 'update-available'
    store.lastUpdaterError = sigCheck.message; saveStore(); broadcast();
    return { ok: false, message: sigCheck.message };
  }
  updateDownloading = true;
  pendingInstall = true;
  logUpdater('downloadUpdate started: version=' + (upd.version || '?') + ' url=' + (upd.downloadUrl || '?'));
  // 2.2.6 (D-M1, R-OTA-05; исправлено D-M1-fix): до 3 попыток скачивания (2 повтора).
  // Паузы 5 с перед 2-й и 30 с перед 3-й. Таймаут 15 мин — НА ПОПЫТКУ:
  // всего до ~45 мин + 35 с пауз. Частичный файл перед повтором НЕ
  // удаляется: withTimeout НЕ отменяет downloadUpdate() внутри
  // electron-updater, и первая загрузка может всё ещё писать в тот же
  // файл — unlink на Windows молча не сработает (файл открыт), на
  // Linux оторвёт занятый inode, а вторая попытка стартует поверх.
  // Повторный downloadUpdate() присоединяется к уже идущей загрузке
  // (тот же downloadPromise), а electron-updater при завершении сам
  // заменяет файл целым. Если загрузка первой попытки всё же
  // завершилась, пока мы ждали (событие update-downloaded пришло в
  // паузе), — принимаем её как успех, а не скачиваем заново.
  let lastDownloadError = null;
  let downloaded = false;
  for (let attempt = 1; attempt <= 3 && !downloaded; attempt++) {
    updateDownloadAttempt = attempt;
    if (attempt > 1) {
      if (updateDownloaded) { logUpdater('downloadUpdate retry ' + attempt + '/3 skipped: previous attempt finished during the pause (update-downloaded already received)'); downloaded = true; break; }
      setUpdateStep('downloading', 'Загрузка прервана, начинаю заново (попытка ' + attempt + '/3)…'); broadcast();
      logUpdater('downloadUpdate retry ' + attempt + '/3: partial file kept (in-flight download may still write it), waiting ' + (attempt === 2 ? 5 : 30) + 's');
      await new Promise((r) => setTimeout(r, attempt === 2 ? 5000 : 30000));
      if (updateDownloaded) { logUpdater('downloadUpdate retry ' + attempt + '/3 skipped: download finished during the pause (update-downloaded received)'); downloaded = true; break; }
    } else {
      setUpdateStep('downloading', 'Скачивание обновления ' + (upd.version || '') + '…'); broadcast();
    }
    try {
      // 2.2.6 (O7): таймаут 15 минут НА ПОПЫТКУ (см. R-OTA-05 выше:
      // всего до ~45 мин + паузы) — зависшая загрузка больше не держит
      // updateDownloading вечно (см. withTimeout). Сама загрузка внутри
      // electron-updater при этом не отменяется: повторный вызов
      // присоединяется к ней (тот же downloadPromise), а событие
      // update-downloaded придёт как обычно — и будет принадлежать
      // той же загрузке, которую ждёт текущая попытка, а не «чужой».
      await withTimeout(autoUpdater.downloadUpdate(), UPDATE_DOWNLOAD_TIMEOUT_MS, 'Скачивание обновления');
      logUpdater('downloadUpdate finished (attempt ' + attempt + '/3): updateDownloaded=' + updateDownloaded + ' installer=' + findDownloadedInstaller());
      if (updateDownloaded) { downloaded = true; break; }
      // 2.2.6 (O3): downloadUpdate() резолвнулся, а событие
      // update-downloaded НЕ пришло — это НЕ успех: файл не подтверждён,
      // установка не начнётся. Раньше возвращался ok:true «Обновление
      // скачано», а pendingInstall залипал. Теперь — честная ошибка,
      // повторная попытка скачает заново.
      lastDownloadError = new Error('Скачивание не подтверждено (событие update-downloaded не пришло)');
      logUpdater('downloadUpdate finished WITHOUT update-downloaded event (attempt ' + attempt + '/3) — treating as failure');
    } catch (e) {
      lastDownloadError = e;
      logUpdater('downloadUpdate FAILED (attempt ' + attempt + '/3): ' + (e && e.message ? e.message : 'ошибка сети'));
    }
  }
  updateDownloading = false;
  updateDownloadAttempt = 0;
  if (downloaded) { pendingInstall = false; setUpdateStep('installing', 'Установка обновления…'); const r = await performQuitAndInstall(); return r.ok ? { ok: true, message: 'Установщик запущен, приложение перезапускается для установки…' } : r.alreadyLaunched ? { ok: true, message: 'Установщик обновления уже запущен — дождитесь окончания установки.' } : { ok: false, message: 'Установка не запустилась: ' + (r.reason || 'см. журнал обновлений') }; }
  pendingInstall = false;
  const msg = lastDownloadError && lastDownloadError.message ? lastDownloadError.message : 'ошибка сети';
  store.lastUpdaterError = msg; setUpdateStep('failed', msg); saveStore(); broadcast();
  return { ok: false, message: 'Не удалось скачать обновление: ' + msg + ' (3 попытки)' };
}

// ---------- Windows ----------
function createMainWindow() {
  // 2.2.6 (S3): guard от двойного создания — второй запуск во время
  // старта (~1 с) мог создать ДВА главных окна: second-instance звал
  // setWidgetMode(false) -> createMainWindow(), а затем стартап звал
  // его же ещё раз. Присваивание mainWin синхронно (ниже, без await
  // до него), поэтому повторный вызов в том же тике видит окно.
  if (mainWin && !mainWin.isDestroyed()) { logUpdater('createMainWindow: main window already exists, reusing'); return mainWin; }
  mainWin = new BrowserWindow({
    width: FULL_W, height: FULL_H, minWidth: 900, minHeight: 600,
    frame: true, resizable: true, show: false, backgroundColor: '#0f141c', // тёмный фон до paint — без белой вспышки
    title: 'Blitz Stats', icon: path.join(__dirname, 'assets', 'icon.ico'),
    // Поток 3, п.115: sandbox: true — preload.js использует только
    // contextBridge + ipcRenderer и в песочнице работает (см. шапку
    // preload.js). Раньше было sandbox: false — убрано.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  anyWindowCreated = true; // 2.2.6 (D-M1, Q02): окно есть — диалог «не запустилось» больше не нужен
  try { performance.mark('blitz-window-created'); } catch (e) {} // 2.2.6 (D-M1, R-PERF-02): замер запуска
  // 2.2.6 (H1): честная ошибка вместо мёртвого скрытого окна — если
  // renderer/index.html не загрузился, ready-to-show не сработает, и
  // без этого обработчика приложение выглядело бы мёртвым (только
  // трей, без ошибки). Показываем окно + диалог с перезапуском.
  mainWin.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame) return;
    logUpdater('main window did-fail-load: code=' + code + ' desc=' + desc);
    try { if (mainWin && !mainWin.isDestroyed() && !mainWin.isVisible()) mainWin.show(); } catch (e) { /* ignore */ }
    try {
      dialog.showMessageBox({ type: 'error', title: 'Blitz Stats — не удалось загрузить окно', message: 'Не удалось загрузить интерфейс приложения (' + (desc || ('ошибка ' + code)) + '). Перезапустите приложение; если ошибка повторяется — переустановите Blitz Stats.', buttons: ['Перезапустить', 'Закрыть'], defaultId: 0 }).then((r) => {
        if (r.response === 0) { try { app.relaunch(); } catch (e) { /* ignore */ } app.quit(); }
        else app.quit();
      }).catch(() => {});
    } catch (e) { /* dialog must never crash the app */ }
  });
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { mode: 'full' } });
  hardenWebContents(mainWin.webContents, 'local');
  // widget-v2 p.13: --hidden (autostart) — окно не показывается вообще.
  mainWin.once('ready-to-show', () => {
    if (!startHidden) mainWin.show();
    // 2.2.6 (D-M1, R-PERF-02): одна строка замера запуска в лог.
    try {
      performance.mark('blitz-ready-to-show');
      const r = performance.measure('blitz-startup-ready', 'blitz-start', 'blitz-ready').duration;
      const w = performance.measure('blitz-startup-window', 'blitz-ready', 'blitz-window-created').duration;
      const s = performance.measure('blitz-startup-shown', 'blitz-window-created', 'blitz-ready-to-show').duration;
      console.log('[perf] startup start→ready=' + Math.round(r) + 'ms ready→window=' + Math.round(w) + 'ms window→shown=' + Math.round(s) + 'ms total=' + Math.round(r + w + s) + 'ms');
    } catch (e) { /* замер не должен ронять показ окна */ }
  });
  // Minimise / X on the full window sends the app to the tray instead of quitting.
  mainWin.on('minimize', (e) => { e.preventDefault(); mainWin.hide(); });
  // widget-v2 p.12: X = в трей (по умолчанию, как раньше) / выход / спрашивать.
  mainWin.on('close', (e) => {
    if (quitting) return;
    const beh = (store.settings && store.settings.closeBehavior) || 'tray';
    if (beh === 'exit') { quitting = true; return; } // allow close -> quit
    e.preventDefault();
    if (beh === 'ask') {
      dialog.showMessageBox(mainWin, { type: 'question', title: 'Blitz Stats', message: 'Закрыть Blitz Stats?', detail: '«В трей» — приложение останется запущенным, виджет и уведомления продолжат работать.', buttons: ['В трей', 'Выйти', 'Отмена'], defaultId: 0, cancelId: 2, checkboxLabel: 'Запомнить выбор', checkboxChecked: false }).then((r) => {
        if (r.response === 1) { quitting = true; app.quit(); }
        else if (r.response === 0) { if (r.checkboxChecked) { store.settings.closeBehavior = 'tray'; saveStore(); refreshTrayMenu(); } mainWin.hide(); }
      }).catch(() => { mainWin.hide(); });
      return;
    }
    mainWin.hide();
  });
  mainWin.on('closed', () => { mainWin = null; if (!widgetWin && quitting) app.quit(); });
}
// Widget position: remembered across runs (store.widgetPos {x,y}).
// Default is top-right of the primary display; a saved position is used
// only if it still lands (mostly) on a visible display.
function defaultWidgetPos() {
  try {
    const wa = screen.getPrimaryDisplay().workArea;
    return { x: wa.x + wa.width - widgetWidth() - 12, y: wa.y + 12 };
  } catch (e) { return { x: 100, y: 100 }; }
}
function widgetPosValid(p) {
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return false;
  try {
    return screen.getAllDisplays().some((d) => {
      const wa = d.workArea;
      return p.x >= wa.x - widgetWidth() + 40 && p.x <= wa.x + wa.width - 40 &&
        p.y >= wa.y - WIDGET_H + 20 && p.y <= wa.y + wa.height - 20;
    });
  } catch (e) { return false; }
}
function saveWidgetPos() {
  if (widgetWin && !widgetWin.isDestroyed()) {
    const [x, y] = widgetWin.getPosition();
    store.widgetPos = { x, y };
    saveStore();
  }
}
function createWidgetWindow() {
  const pos = widgetPosValid(store.widgetPos) ? store.widgetPos : defaultWidgetPos();
  widgetWin = new BrowserWindow({
    width: widgetWidth(), height: WIDGET_H, minWidth: 320, minHeight: 36,
    x: pos.x, y: pos.y,
    // Frameless strip: draggable by any area (CSS -webkit-app-region: drag
    // in the renderer, buttons excluded). No close button on purpose —
    // close via Alt+F4 / tray / double-click (back to the full window).
    frame: false, resizable: false,
    // Transparent window: the strip paints its own background
    // (body.widget #10161f), so the window itself adds no border or
    // background — the bar looks like a floating system-monitor strip.
    // 2.2.2: backgroundColor '#00000000' — ЯВНО прозрачный фон окна.
    // Без него на реальном Windows окно получало непрозрачную чёрную
    // подложку: rgba-фон плашки (0%..100%) рисовался поверх чёрного,
    // и слайдер прозрачности зрительно ничего не менял — 0% выглядел
    // так же тёмно, как 100% (rgba(16,22,31,0) поверх чёрного ≈
    // rgba(16,22,31,1)). С явным прозрачным фоном окна альфа плашки
    // композитится с рабочим столом/игрой, как задумано. Плюс CSS
    // body.widget теперь тоже transparent (не #10161f), чтобы не было
    // непрозрачного слоя, если инлайн-стиль почему-то не применился.
    transparent: true, backgroundColor: '#00000000',
    // Always on top of everything, including fullscreen games: level
    // 'screen-saver' keeps the strip visible above fullscreen windows,
    // and visibleOnAllWorkspaces keeps it when switching desktops.
    // It never minimises with the main window — it is a separate window
    // and the main window's minimise handler only hides the main window.
    alwaysOnTop: true, skipTaskbar: true, show: false,
    title: 'Blitz Stats — виджет', icon: path.join(__dirname, 'assets', 'icon.ico'),
    // Поток 3, п.115: sandbox: true (см. главное окно).
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  anyWindowCreated = true; // 2.2.6 (D-M1, Q02): окно есть — диалог «не запустилось» больше не нужен
  widgetWin.setAlwaysOnTop(true, 'screen-saver');
  // widget-v2 p.19: content protection for streamers (opt-in, off by default).
  try { widgetWin.setContentProtection(!!(store.settings && store.settings.widgetContentProtection)); } catch (e) { /* old Electron */ }
  // 2.2.0: NO setOpacity() here — window-level opacity would fade the
  // numbers too. Opacity is only the strip's rgba background, painted
  // by the renderer (applyWidgetOpacity), digits stay opaque.
  try { widgetWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { /* old Electron */ }
  // 2.2.6 (H1): виджет не загрузился — честно вернуться в полное окно
  // вместо мёртвой невидимой плашки (диалог без родителя: виджет скрыт).
  widgetWin.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame) return;
    logUpdater('widget window did-fail-load: code=' + code + ' desc=' + desc);
    try {
      dialog.showMessageBox({ type: 'error', title: 'Blitz Stats — виджет не загрузился', message: 'Не удалось загрузить виджет (' + (desc || ('ошибка ' + code)) + '). Откроется полное окно приложения.', buttons: ['Открыть полное окно', 'Закрыть приложение'], defaultId: 0 }).then((r) => {
        if (r.response === 0) { try { setWidgetMode(false); } catch (e) { /* ignore */ } }
        else app.quit();
      }).catch(() => {});
    } catch (e) { /* ignore */ }
  });
  widgetWin.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { mode: 'widget' } });
  hardenWebContents(widgetWin.webContents, 'local');
  widgetWin.once('ready-to-show', () => { widgetWin.show(); widgetWin.setAlwaysOnTop(true, 'screen-saver'); });
  // widget-v2 p.18: hidden widget sleeps — the renderer stops its own
  // timers/rAF on 'widget-sleep' and resumes on 'widget-wake'; main also
  // skips broadcast to a hidden widget (see broadcast()).
  widgetWin.on('hide', () => { try { widgetWin.webContents.send('widget-sleep'); } catch (e) { /* ignore */ } });
  widgetWin.on('show', () => { try { widgetWin.webContents.send('widget-wake'); } catch (e) { /* ignore */ } });
  // Remember the position after every drag (and after programmatic moves).
  // widget-v2 p.15: magnetic snap to the 9-cell grid on drag end (28 px).
  let widgetSnapping = false;
  widgetWin.on('moved', () => {
    saveWidgetPos();
    if (widgetSnapping || (store.settings && store.settings.widgetLocked)) return;
    try {
      const [x, y] = widgetWin.getPosition(); const [w, h] = widgetWin.getSize();
      const wa = widgetDisplayWorkArea();
      const cell = nearestGridCell(wa, w, h, x, y, 28);
      if (cell >= 0) {
        const p = widgetGridPos(wa, w, h, cell);
        if (p.x !== x || p.y !== y) {
          widgetSnapping = true;
          widgetWin.setPosition(p.x, p.y);
          store.widgetPos = p; saveStore();
          setTimeout(() => { widgetSnapping = false; }, 150);
        }
      }
    } catch (e) { /* ignore */ }
  });
  applyWidgetSettings();
  let widgetMoveTimer = null;
  widgetWin.on('move', () => { if (widgetMoveTimer) clearTimeout(widgetMoveTimer); widgetMoveTimer = setTimeout(saveWidgetPos, 300); });
  // Closing the widget (Alt+F4) returns to the full window, it never kills the app.
  widgetWin.on('close', (e) => { if (!quitting) { e.preventDefault(); saveWidgetPos(); widgetWin.hide(); setWidgetMode(false); } });
  widgetWin.on('closed', () => { widgetWin = null; if (!mainWin && quitting) app.quit(); });
}
// ---------- Battle toast (2.2.3) ----------
// Всплывающее окно после боя: компактное, поверх всего (включая
// полноэкранную игру — уровень 'screen-saver', как у виджета), в
// правом нижнем углу, само закрывается через ~6 с (таймер живёт в
// самом окне: fade-out 0.3 с, потом скрытие). Клик по окну или ✕ —
// закрыть сразу. Окно НЕ перехватывает фокус (focusable:false) —
// игра не сворачивается и не теряет ввод. Одно окно на все бои:
// новый бой просто заменяет содержимое и перезапускает таймер.
// Выключается: Настройки → Остальное → «Всплывающие окна после боя»
// (по умолчанию ВКЛ). При выключенных окнах showBattleToast ничего
// не создаёт — проверяется тестом BLITZ_TEST_TOAST.
let toastWin = null;
let toastSafetyTimer = null;
const TOAST_W = 360, TOAST_H = 172; // 2.2.5: +22px под 4-ю строку (дельта ср. урона сессии)
function toastPos() {
  try {
    const wa = screen.getPrimaryDisplay().workArea;
    return { x: wa.x + wa.width - TOAST_W - 16, y: wa.y + wa.height - TOAST_H - 16 };
  } catch (e) { return { x: 100, y: 100 }; }
}
function createToastWindow() {
  const pos = toastPos();
  toastWin = new BrowserWindow({
    width: TOAST_W, height: TOAST_H, minWidth: TOAST_W, minHeight: TOAST_H,
    x: pos.x, y: pos.y,
    frame: false, resizable: false, transparent: true, backgroundColor: '#00000000',
    alwaysOnTop: true, skipTaskbar: true, show: false, focusable: false,
    title: 'Blitz Stats — бой окончен', icon: path.join(__dirname, 'assets', 'icon.ico'),
    // Поток 3, п.115: sandbox: true (см. главное окно).
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  toastWin.setAlwaysOnTop(true, 'screen-saver');
  try { toastWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { /* old Electron */ }
  // 2.2.6 (H1): тост не загрузился — только запись в лог, без диалога:
  // диалог после каждого боя был бы хуже молчания, а страховка
  // hideBattleToast (8 с) всё равно скроет окно. Тост никогда не
  // должен ломать путь обновления статистики.
  toastWin.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame) return;
    logUpdater('toast window did-fail-load: code=' + code + ' desc=' + desc);
  });
  toastWin.loadFile(path.join(__dirname, 'renderer', 'toast.html'));
  hardenWebContents(toastWin.webContents, 'local');
  toastWin.on('closed', () => { toastWin = null; });
}
function hideBattleToast() {
  if (toastSafetyTimer) { clearTimeout(toastSafetyTimer); toastSafetyTimer = null; }
  try { if (toastWin && !toastWin.isDestroyed()) toastWin.hide(); } catch (e) { /* ignore */ }
}
function showBattleToast(data) {
  if (!data) return;
  if (store.settings.battlePopups === false) return; // выключено — никакого окна
  try {
    if (!toastWin || toastWin.isDestroyed()) createToastWindow();
    const pos = toastPos();
    toastWin.setPosition(pos.x, pos.y);
    toastWin.setAlwaysOnTop(true, 'screen-saver');
    if (!toastWin.isVisible()) toastWin.showInactive();
    else toastWin.showInactive();
    toastWin.webContents.send('battle-toast', data);
    // Страховка: если рендерер окна почему-то не закрылся сам через 6 с,
    // скрываем окно из главного процесса через 8 с.
    if (toastSafetyTimer) clearTimeout(toastSafetyTimer);
    toastSafetyTimer = setTimeout(hideBattleToast, 8000);
    if (process.env.BLITZ_TEST_TOAST) console.log('[TEST] toast shown win=', data.win, 'battles=', data.battles);
  } catch (e) { /* toast must never break the refresh path */ }
}
function setWidgetMode(on) {  widgetMode = !!on;
  if (on) {
    if (!widgetWin || widgetWin.isDestroyed()) createWidgetWindow();
    else { widgetWin.setAlwaysOnTop(true, 'screen-saver'); widgetWin.show(); widgetWin.focus(); }
    if (mainWin && !mainWin.isDestroyed()) mainWin.hide();
  } else {
    // Full version: ALWAYS restore a real framed window at full size.
    if (!mainWin || mainWin.isDestroyed()) createMainWindow();
    else {
      mainWin.setSize(FULL_W, FULL_H);
      mainWin.center();
      // 2.2.5: на Windows show() одного недостаточно, если окно было
      // свёрнуто/спрятано, пока сверху висела плашка виджета уровня
      // 'screen-saver': restore() снимает свёрнутое состояние, а
      // moveTop() вытаскивает окно наверх z-порядка — иначе главное
      // окно остаётся невидимым, хотя формально показано (падение
      // smoke-теста 2.2.4: dblclick по виджету, main.visible=false).
      try { if (mainWin.isMinimized()) mainWin.restore(); } catch (e) { /* ignore */ }
      mainWin.show();
      try { mainWin.moveTop(); } catch (e) { /* old Electron */ }
      mainWin.focus(); mainWin.setAlwaysOnTop(false);
    }
    if (widgetWin && !widgetWin.isDestroyed()) { saveWidgetPos(); widgetWin.hide(); }
  }
  saveStore(); broadcast();
}
// widget-v2 p.16/p.19: drag-grip while click-through is on — the renderer
// asks main to stop ignoring mouse events for the duration of the drag
// (exe-features p.9 owns the click-through itself; without it these two
// handlers are harmless no-ops: ignore was never enabled).
// p.18: hide/show also drives the renderer's sleep/wake (see createWidgetWindow).

// widget-v2 self-test (xvfb): pure-function checks + live window checks.
// Run: BLITZ_TEST_WIDGET_V2=1 electron . --no-sandbox  (separate HOME).
async function runWidgetV2SelfTest() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = (k, v) => { console.log('[TEST] widget-v2 ' + k + '=' + JSON.stringify(v)); }; // 2.2.6: pure_funcs из minify-stage удалён (H-FIX) — console.log теперь остаётся и в прод-сборке; вызовы [TEST] живут только в этой тестовой функции и в проде не выполняются (только при BLITZ_TEST_WIDGET_V2=1)
  try {
    out('scale', { c05: clampWidgetScale(0.5), c2: clampWidgetScale(2), c3: clampWidgetScale(3), cNaN: clampWidgetScale('x'), sz: scaledWidgetSize(440, 48, 1.5), sz05: scaledWidgetSize(440, 48, 0.5) });
    out('grid', { tl: widgetGridPos({ x: 0, y: 0, width: 1920, height: 1040 }, 440, 48, 0), br: widgetGridPos({ x: 0, y: 0, width: 1920, height: 1040 }, 440, 48, 8), mc: widgetGridPos({ x: 0, y: 0, width: 1920, height: 1040 }, 440, 48, 4) });
    out('nearest', { near: nearestGridCell({ x: 0, y: 0, width: 1920, height: 1040 }, 440, 48, 1470, 14, 28), far: nearestGridCell({ x: 0, y: 0, width: 1920, height: 1040 }, 440, 48, 960, 500, 28) });
    out('rows', { def: normalizeWidgetRows(null).map((r) => r.id + ':' + (r.on ? 1 : 0)).join(','), tilt: visibleWidgetRows(defaultWidgetRows(), true).map((r) => r.id).join(','), custom: normalizeWidgetRows([{ id: 'streak', on: true }, { id: 'winrate', on: true }, { id: 'bogus', on: true }]).map((r) => r.id).join(',') });
    out('streak', { w3: sessionStreak([{ win: true }, { win: false }, { win: true }, { win: true }, { win: true }]), l2: sessionStreak([{ win: true }, { win: false }, { win: false }]), empty: sessionStreak([]) });
    out('clampPos', clampWidgetPos({ x: 5000, y: 100 }, 440, 48, [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]));
    store.settings.autostart = true;
    out('autostart', { applied: applyAutostart(), loginItem: (() => { try { return app.getLoginItemSettings().openAtLogin; } catch (e) { return 'n/a'; } })(), args: (() => { try { return app.getLoginItemSettings().args; } catch (e) { return 'n/a'; } })() });
    store.settings.autostart = false; applyAutostart(); // leave the test HOME clean
    out('settings', { scale: store.settings.widgetScale, closeBehavior: store.settings.closeBehavior, tilt: store.settings.widgetTiltFree });
    setWidgetMode(true);
    await sleep(1200);
    const w = widgetWin;
    out('window', { exists: !!w, size: w ? w.getSize() : null, movable: w ? w.isMovable() : null, alwaysOnTop: w ? w.isAlwaysOnTop() : null, contentProtection: (() => { try { return w.isContentProtected(); } catch (e) { return 'n/a'; } })() });
    store.settings.widgetScale = 1.5; applyWidgetSettings(); await sleep(600);
    out('scaled', { size: w ? w.getSize() : null, zoom: w ? w.webContents.getZoomFactor() : null });
    store.settings.widgetScale = 1; store.settings.widgetLocked = true; applyWidgetSettings(); await sleep(400);
    out('locked', { movable: w ? w.isMovable() : null });
    store.settings.widgetLocked = false; applyWidgetSettings();
    store.settings.widgetContentProtection = true; applyWidgetSettings(); await sleep(300);
    out('protected', { on: (() => { try { return w.isContentProtected(); } catch (e) { return 'n/a'; } })() });
    store.settings.widgetContentProtection = false; applyWidgetSettings();
    const r = await (async () => { try { return await w.webContents.executeJavaScript("window.blitz ? 'preload-ok' : 'no-preload'"); } catch (e) { return 'js-failed'; } })();
    out('renderer', { bridge: r });
    // 2.2.6 (regression, deep-analysis 07:26): масштаб виджета.
    // (a) повторные applyWidgetSettings при scale!=1 не должны растить
    // высоту (раньше: max(48,curH)*sc на каждый вызов: 48→72→108→162…);
    // (b) отчёты рендерера о высоте/ширине — в CSS-пикселях, а окно —
    // в DIP: при зуме их надо умножать на масштаб, иначе зуммированный
    // контент обрезается (панель настроек 780px при 1.5x нуждается в
    // 1170 DIP, а получала 780).
    store.settings.widgetScale = 1.5; applyWidgetSettings(); await sleep(300);
    const sh1 = w.getSize();
    applyWidgetSettings(); await sleep(300);
    const sh2 = w.getSize();
    applyWidgetSettings(); await sleep(300);
    const sh3 = w.getSize();
    out('scale-idempotent', { h1: sh1[1], h2: sh2[1], h3: sh3[1], w1: sh1[0], equal: sh1[1] === sh2[1] && sh2[1] === sh3[1], expectH: Math.round(Math.max(WIDGET_H, lastWidgetCssH) * 1.5) });
    await w.webContents.executeJavaScript(`window.blitz.widgetHeight(100)`);
    await sleep(300);
    out('height-report-scaled', { reported: 100, scale: 1.5, winH: w.getSize()[1], expectH: 150 });
    await w.webContents.executeJavaScript(`window.blitz.widgetWidth(500)`);
    await sleep(300);
    out('width-report-scaled', { reported: 500, scale: 1.5, winW: w.getSize()[0], expectW: 750 });
    store.settings.widgetScale = 1; applyWidgetSettings(); await sleep(300);
    out('scale-back', { size: w.getSize(), expectH: 100 });
    out('done', true);
  } catch (e) { console.log('[TEST] widget-v2 FAILED ' + (e && e.message)); }
  app.quit();
}

// 2.2.6 smoke #11 (11 Dec 2026): этапные логи запуска. Если следующий
// дым снова зависнет на electron.launch, последняя строка [BOOT] покажет,
// где именно встало: нет 'module evaluated' — зависло выполнение модуля
// (require / crashReporter / lock); есть 'module evaluated', нет 'ready' —
// нативная инициализация Chromium (DevTools так и не поднялся);
// есть 'ready', нет 'window created' — создание окна / рендерер / GPU.
try { console.log('[BOOT] module evaluated, waiting for app ready'); } catch (e) {}
app.whenReady().then(() => {
  try { console.log('[BOOT] app ready'); } catch (e) {}
  try { performance.mark('blitz-ready'); } catch (e) {} // 2.2.6 (D-M1, R-PERF-02): замер запуска
  // Права (п.289): deny-all. Приложению не нужны камера/микрофон/
  // геолокация/уведомления браузера (уведомления — main-процесс).
  // Исключение display-capture для скриншотов — только отдельным
  // решением (п.197, другой поток): добавить его сюда в allowlist.
  try {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
  } catch (e) { /* permission API недоступен */ }
  if (process.env.BLITZ_TEST_WIDGET_V2) { runWidgetV2SelfTest(); return; }
  // 2.2.3: защита при запуске — backfill стабильного отпечатка для
  // старых активаций + фоновая перепроверка отзыва ключа; проверка
  // целостности файлов по integrity.json. Ничего не блокирует запуск.
  // 2.2.5: привязка по железу — считаем отпечаток фоном, мигрируем
  // старые привязки machineId → HWID, привязываем триал к HWID.
  // Ничего не блокирует запуск; после готовности кэша UI пересчитывается.
  try {
    refreshHwidFingerprint().then(() => {
      try { migrateLegacyHwidBinding(); bindTrialToHwid(); } catch (e) { /* ignore */ }
      broadcast();
    }).catch(() => { /* отпечаток недоступен — приложение живёт */ });
    if (store.license && store.license.key && store.license.status === 'active') {
      checkRevokedInBackground(store.license.key); // фоном, 8 с таймаут
    }
  } catch (e) { /* never block startup */ }
  verifyAppIntegrity();
  createTray();
  maybeLoadAverages(); // п.304: средние BlitzKit фоном, кэш 7 дней — не блокирует запуск
  applyAutostart(); // widget-v2 p.13: re-assert the login item each launch
  buildAppMenu();
  createMainWindow();
  try { console.log('[BOOT] main window created'); } catch (e) {}
  // 2.2.6: wiring идей — горячие клавиши, автодетект игры, Discord, триал (фоном, ничего не блокирует запуск).
  applyWidgetHotkey();
  startGameWatcher();
  restartDiscordPresence().catch(() => {});
  if (hwidLicense.isTrialServerConfigured(TrialClient)) { TrialClient.checkTrial(trialDeps()).then(() => broadcast()).catch(() => {}); }
  startDiagnostics(); // 2.2.6: постоянная самодиагностика + автоотчёты (фоном, первый прогон через 15 с)
  if (process.env.BLITZ_TEST_IDEAS) { runIdeasSelfTest(); }
  buildAppMenu(); // re-apply after the window exists (see buildAppMenu)
  if (process.env.BLITZ_TEST_MENU) {
    setTimeout(() => {
      const m = Menu.getApplicationMenu();
      const labels = [];
      if (m) for (const item of m.items) labels.push(item.label + ' [' + (item.submenu ? item.submenu.items.map((i) => i.label).join(', ') : '') + ']');
      console.log('[TEST] appMenu=', JSON.stringify(labels));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_FEED) {
    setTimeout(async () => {
      try {
        // TEST ONLY: BLITZ_TEST_FEED_URL points electron-updater at a local
        // latest.yml server (http://127.0.0.1:PORT). Production uses the
        // app-update.yml embedded by electron-builder (generic provider).
        console.log('[TEST] feed url=', process.env.BLITZ_TEST_FEED_URL || '(app-update.yml)');
        console.log('[TEST] portable=', isPortable(), 'appVersion=', app.getVersion());
        const r = await checkForUpdates(true);
        console.log('[TEST] checkForUpdates=', JSON.stringify(r));
        console.log('[TEST] store.updateAvailable=', JSON.stringify(store.updateAvailable));
        if (process.env.BLITZ_TEST_DOWNLOAD && r.update && !isPortable()) {
          const d = await downloadAndInstallUpdate();
          console.log('[TEST] downloadAndInstallUpdate=', JSON.stringify(d), 'updateDownloaded=', updateDownloaded);
        }
      } catch (e) { console.log('[TEST] feed error=', e.message); }
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_LICENSE) {
    const k = process.env.BLITZ_TEST_LICENSE.split(':')[0];
    setTimeout(async () => {
      const r = await activateLicense(k);
      console.log('[TEST] activate:', JSON.stringify(r), 'licenseState:', JSON.stringify(licenseStateForLog()));
      const bad = await activateLicense('AAAA-AAAA-AAAA-AAAA');
      console.log('[TEST] bad key rejected:', JSON.stringify(bad));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_UI_HEAD) {
    // TEST ONLY: checks the rendered UI headlessly — header version + logo
    // image, and (if BLITZ_TEST_UI_HEAD is a key, not '1') the activation flow:
    // wrong key -> red 'Ключ неверный…', right key -> green 'Ключ активирован'.
    setTimeout(async () => {
      try {
        const w = mainWin;
        const info = await w.webContents.executeJavaScript(`(function(){
          const h1 = document.querySelector('h1');
          const logo = document.querySelector('.logo img');
          const lic = document.getElementById('licMsg');
          const trk = document.querySelector('.trk');
          return { h1: h1 ? h1.textContent.trim() : null, logoSrc: logo ? logo.getAttribute('src') : null, logoOk: logo ? (logo.complete && logo.naturalWidth > 0) : false, licMsg: lic ? lic.textContent : null, trackingTable: !!trk, trackingRows: trk ? trk.querySelectorAll('tbody tr').length : 0, newSessionBtn: !!document.getElementById('btnNewSession'), resetSessionBtn: !!document.getElementById('btnResetSession'), refreshSessionTanksBtn: !!document.getElementById('btnRefreshSessionTanks') };
        })()`);
        console.log('[TEST] ui=', JSON.stringify(info));
        const key = process.env.BLITZ_TEST_UI_HEAD;
        if (key && key !== '1') {
          await w.webContents.executeJavaScript(`(function(){ const i=document.getElementById('inLicKey'); if(i) i.value=${JSON.stringify(key)}; const b=document.getElementById('btnActivate'); if(b) b.click(); })()`);
          await new Promise((r) => setTimeout(r, 2500));
          const after = await w.webContents.executeJavaScript(`(function(){
            const lic = document.getElementById('licMsg');
            const notice = document.querySelector('.notice');
            return { licMsg: lic ? lic.textContent : null, licColor: lic ? lic.style.color : null, activatedNotice: notice ? notice.textContent : null };
          })()`);
          console.log('[TEST] ui-activate=', JSON.stringify(after), 'license=', JSON.stringify(licenseStateForLog()));
        }
      } catch (e) { console.log('[TEST] ui error=', e.message); }
      app.quit();
    }, 2500);
  }
  if (process.env.BLITZ_TEST_TRACKING) {
    // TEST ONLY: seeds synthetic tracking (no network) to verify the delta
    // math and the render path. Expected: total 8 battles / 6 wins / 75% /
    // 21000 damage; rows: tank 1 (5/4/80%/10000), tank 3 (3/2/66.67%/6000);
    // tank 2 excluded (0 battles since start).
    setTimeout(() => {
      store.account = { account_id: 1, nickname: 'Test', region: 'eu' };
      store.career = { nickname: 'Test', accountId: 1, totalBattles: 108, regularBattles: 108, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 66, losses: 42, winrate: 61.11, avgDamage: 1861, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 201000, damageReceived: 120000, damageRatio: 1.68, frags: 110, fragsPerBattle: 1.02, recordDamage: 7160, recordFrags: 7, recordXp: 2821, wins365: 10, battles365: 14, winrate365: 71.43, sourceLabel: 'Тестовые данные' };
      store.tracking = { startedAt: new Date(Date.now() - 3600000).toISOString(), accountId: 1, nickname: 'Test', baseTotal: { battles: 100, wins: 60, damage: 180000 }, baseTanks: { '1': { battles: 50, wins: 30, damage: 90000 }, '2': { battles: 10, wins: 5, damage: 15000 } }, meta: { '1': { name: 'ИС-7', tier: 'X', image: '' }, '2': { name: 'Об. 268', tier: 'X', image: '' } } };
      trackingView = computeTrackingView({ '1': { battles: 55, wins: 34, damage: 100000 }, '2': { battles: 10, wins: 5, damage: 15000 }, '3': { battles: 3, wins: 2, damage: 6000 } }, { regularBattles: 108, wins: 66, damageDealt: 201000 });
      console.log('[TEST] tracking=', JSON.stringify(trackingView));
      broadcast();
      setTimeout(() => app.quit(), 1500);
    }, 1500);
  }
  if (process.env.BLITZ_TEST_TRACKING_API) {
    // TEST ONLY: startTracking() against STUBBED Wargaming responses (no
    // network). Scenarios (comma-separated, or 'all'): invalid-key (real
    // 407 INVALID_APPLICATION_ID -> honest key error, no start),
    // rate-limit (407 REQUEST_LIMIT_EXCEEDED -> must NOT say "key invalid";
    // honest limit message, retried once, no start on stub), method-not-found
    // (the old /wotb/account/tanks/ bug shape), account-null (WG returns
    // data[account_id] === null = no tank data yet -> tracking MUST start
    // with an empty snapshot), empty (valid empty tank list -> MUST start),
    // ok (2 tanks -> tracking starts, delta computed).
    setTimeout(async () => {
      const scenarios = (process.env.BLITZ_TEST_TRACKING_API === 'all'
        ? ['invalid-key', 'rate-limit', 'method-not-found', 'account-null', 'empty', 'ok']
        : process.env.BLITZ_TEST_TRACKING_API.split(','));
      const fake = (scenario) => {
        if (scenario === 'invalid-key') return JSON.stringify({ status: 'error', error: { field: 'application_id', message: 'INVALID_APPLICATION_ID', code: 407, value: 'x' } });
        if (scenario === 'rate-limit') return JSON.stringify({ status: 'error', error: { field: null, message: 'REQUEST_LIMIT_EXCEEDED', code: 407, value: null } });
        if (scenario === 'method-not-found') return JSON.stringify({ status: 'error', error: { field: null, message: 'METHOD_NOT_FOUND', code: 404, value: '/wotb/account/tanks/' } });
        if (scenario === 'account-null') return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': null } });
        if (scenario === 'empty') return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [] } });
        return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 55, wins: 34, damage_dealt: 100000 } }, { tank_id: 2, all: { battles: 10, wins: 5, damage_dealt: 15000 } }] } });
      };
      const realFetch = fetchJson;
      store.account = { account_id: 596244581, nickname: 'Test', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 100, wins: 60, damageDealt: 180000 };
      for (const sc of scenarios) {
        fetchJson = async (url) => {
          if (String(url).includes('/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', data: { '1': { tank_id: 1, name: 'ИС-7', tier: 'X', images: {} }, '2': { tank_id: 2, name: 'Об. 268', tier: 'X', images: {} } } });
          if (String(url).includes('/tanks/stats/')) return fake(sc);
          throw new Error('unexpected url in stub: ' + url);
        };
        store.tracking = null; trackingView = null;
        const r = await startTracking();
        console.log('[TEST] tracking-api scenario=' + sc, 'result=', JSON.stringify(r), 'trackingStarted=', !!store.tracking, 'view=', JSON.stringify(trackingView));
      }
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_COMPARE_DUO) {
    // TEST ONLY: search/compare/duo against STUBBED Wargaming responses.
    // searchPlayers (account/list), searchClans (clans/list), clanMembers
    // (clans/info), comparePlayer + duo start/refresh/reset/stop
    // (account/info for the partner). Partner career is mutable so the
    // refresh step can prove both duo columns move.
    setTimeout(async () => {
      const realFetch = fetchJson;
      let partnerBattles = 1000, partnerWins = 550, partnerDamage = 1800000;
      const careerJson = (id, nick, b, w, dmg) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, statistics: { all: { battles: b, wins: w, losses: b - w, damage_dealt: dmg, damage_received: dmg, frags: b, spotted: b, hits: b * 8, shots: b * 10, survived_battles: Math.round(b * 0.45), xp: b * 500 }, rating: { battles: 0, wins: 0 } } } } });
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }, { account_id: 112, nickname: 'RivalTwo' }] });
        if (u.includes('/wotb/clans/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ clan_id: 5, name: 'Test Clan', tag: 'TEST', members_count: 2 }] });
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' }, '2': { account_id: 112, account_name: 'RivalTwo', role: 'private' } } } } });
        if (u.includes('/wotb/account/info/')) {
          const m = u.match(/account_id=(\d+)/);
          const id = m ? m[1] : '';
          if (id === '111') return careerJson(111, 'RivalOne', partnerBattles, partnerWins, partnerDamage);
          if (id === '596244581') { const c = store.career || {}; return careerJson(596244581, 'Me', c.regularBattles || 0, c.wins || 0, c.damageDealt || 0); }
          throw new Error('unexpected account_id in stub: ' + id);
        }
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 500, wins: 300, damageDealt: 900000 };
      console.log('[TEST] searchPlayers=', JSON.stringify(await searchPlayers('Rival', 'eu')));
      console.log('[TEST] searchClans=', JSON.stringify(await searchClans('TEST', 'eu')));
      console.log('[TEST] clanMembers=', JSON.stringify(await clanMembers(5, 'eu')));
      const cmp = await comparePlayer(111, 'RivalOne', 'eu');
      console.log('[TEST] compare=', JSON.stringify(cmp.ok ? { nick: cmp.player.nickname, winrate: cmp.player.career.winrate, battles: cmp.player.career.regularBattles, avgDamage: cmp.player.career.avgDamage, hitRate: cmp.player.career.hitRate, survival: cmp.player.career.survival, avgXp: cmp.player.career.avgXp, wins: cmp.player.career.wins } : cmp));
      const duo = await startDuoSession(111, 'RivalOne', 'eu');
      console.log('[TEST] duo start=', JSON.stringify(duo.ok ? duo.view : duo));
      // Both sides play: me +5 battles / +3 wins / +9000 dmg, partner +10 / +6 / +18000.
      store.career = { regularBattles: 505, wins: 303, damageDealt: 909000 };
      partnerBattles = 1010; partnerWins = 556; partnerDamage = 1818000;
      const duo2 = await refreshDuo(true);
      console.log('[TEST] duo refresh=', JSON.stringify(duo2.ok ? duo2.view : duo2));
      console.log('[TEST] duo reset=', JSON.stringify(resetDuoSession()));
      console.log('[TEST] duo stop=', JSON.stringify(stopDuoSession()), 'store.duo=', JSON.stringify(store.duo));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_UI) {
    // TEST ONLY: drives the real renderer DOM under xvfb (no network —
    // fetchJson is stubbed like BLITZ_TEST_COMPARE_DUO). Checks: search is
    // visible on the welcome screen AND on the main screen; compare flow
    // shows both columns + best highlight; duo flow shows the platoon
    // table; winrate colours at the 70/60/50/40/39 boundaries.
    setTimeout(async () => {
      const realFetch = fetchJson;
      let partnerBattles = 1000, partnerWins = 550, partnerDamage = 1800000;
      const careerJson = (id, nick, b, w, dmg) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, statistics: { all: { battles: b, wins: w, losses: b - w, damage_dealt: dmg, damage_received: dmg, frags: b, spotted: b, hits: b * 8, shots: b * 10, survived_battles: Math.round(b * 0.45), xp: b * 500 }, rating: { battles: 0, wins: 0 } } } } });
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }] });
        if (u.includes('/wotb/clans/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ clan_id: 5, name: 'Test Clan', tag: 'TEST', members_count: 1 }] });
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' } } } } });
        if (u.includes('/wotb/account/info/')) {
          const m = u.match(/account_id=(\d+)/);
          const id = m ? m[1] : '';
          if (id === '111') return careerJson(111, 'RivalOne', partnerBattles, partnerWins, partnerDamage);
          if (id === '596244581') { const c = store.career || {}; return careerJson(596244581, 'Me', c.regularBattles || 0, c.wins || 0, c.damageDealt || 0); }
          throw new Error('unexpected account_id in stub: ' + id);
        }
        throw new Error('unexpected url in stub: ' + u);
      };
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      store.settings.apiKey = 'FAKEKEY';
      // 1. Welcome screen (no account): search visible.
      store.account = null; store.career = null; broadcast();
      await sleep(1200);
      console.log('[TEST] ui welcome=', await js(`JSON.stringify({nick: !!document.getElementById('inNick'), region: !!document.getElementById('inRegion'), btnNick: !!document.getElementById('btnSearchNick'), clan: !!document.getElementById('inClan'), btnClan: !!document.getElementById('btnSearchClan')})`));
      // 2. Main screen: search + compare + duo visible; winrate colours.
      // In 2.2.0 the main screen defaults to the Session tab — search,
      // compare and duo live on the Statistics tab.
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 900000, damageReceived: 800000, damageRatio: 1.13, destructionRatio: null, frags: 500, deaths: 275, fragsPerBattle: 1, recordDamage: null, recordFrags: null, recordXp: null, wins365: null, battles365: null, winrate365: null, sourceLabel: 'test' };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 490, baseDamage: 882000, baseWins: 318, battles: 0, damage: 0, wins: 0 };
      broadcast();
      await sleep(1200);
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] ui main=', await js(`JSON.stringify({searchNick: !!document.getElementById('inNickMain'), searchClan: !!document.getElementById('inClanMain'), cmpNick: !!document.getElementById('inCmpNick'), duoNick: !!document.getElementById('inDuoNick')})`));
      console.log('[TEST] winrate colors 70/60/50/40/39=', await js(`JSON.stringify([70,60,50,40,39].map(function(w){return winrateColor(w)}))`));
      // 3. Compare flow in the DOM: search -> pick -> table with highlight.
      await js(`document.getElementById('inCmpNick').value='Rival'; document.getElementById('btnCmpSearch').click();`);
      await sleep(1200);
      console.log('[TEST] ui cmp results=', await js(`document.querySelectorAll('#cmpResults button').length`));
      await js(`document.querySelector('#cmpResults button[data-cmp-id]').click();`);
      await sleep(1500);
      console.log('[TEST] ui cmp table=', await js(`JSON.stringify({rows: document.querySelectorAll('#cmpTable table tr').length, best: document.querySelectorAll('#cmpTable .cmp-best').length, text: (document.getElementById('cmpTable')||{}).innerText ? document.getElementById('cmpTable').innerText.slice(0, 200) : ''})`));
      // 4. Duo flow in the DOM: search -> pick -> platoon table.
      await js(`document.getElementById('inDuoNick').value='Rival'; document.getElementById('btnDuoSearch').click();`);
      await sleep(1200);
      await js(`document.querySelector('#duoResults button[data-duo-id]').click();`);
      await sleep(1500);
      console.log('[TEST] ui duo table=', await js(`JSON.stringify({has: !!document.querySelector('.trk.cmp-table'), text: (document.querySelector('.trk.cmp-table')||{}).innerText ? document.querySelector('.trk.cmp-table').innerText.slice(0, 200) : ''})`));
      // 5. Main-screen player search flow: search -> results listed.
      await js(`document.getElementById('inNickMain').value='Rival'; document.getElementById('btnSearchNickMain').click();`);
      await sleep(1200);
      console.log('[TEST] ui main search results=', await js(`document.querySelectorAll('#mainSearchResults button').length`));
      // 6. Session tanks table (2.2.0): fixed 6 columns, no selectable
      // columns any more — Танк | Знак | Боёв | Коэффициент побед |
      // Победы | Урон. The table lives on the Session tab.
      store.tracking = { startedAt: new Date(Date.now() - 3600000).toISOString(), accountId: 596244581, nickname: 'Me', baseTotal: { battles: 100, wins: 60, damage: 180000 }, baseTanks: { '1': { battles: 50, wins: 30, damage: 90000, losses: 20, damageReceived: 70000, frags: 60, survived: 25, winSurvived: 20, shots: 400, hits: 320, xp: 25000, capture: 10, droppedCapture: 5, battleTime: 15000 }, '2': { battles: 10, wins: 5, damage: 15000, losses: 5, damageReceived: 12000, frags: 8, survived: 4, winSurvived: 3, shots: 80, hits: 60, xp: 4000, capture: 0, droppedCapture: 1, battleTime: 3000 } }, meta: { '1': { name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }, '2': { name: 'Об. 268', tier: 'X', nation: 'ussr', type: 'AT-SPG', image: '' } }, fieldsV2: true };
      trackingView = computeTrackingView({ '1': { battles: 55, wins: 34, damage: 100000, losses: 21, damageReceived: 77000, frags: 66, survived: 28, winSurvived: 22, shots: 440, hits: 352, xp: 27500, capture: 12, droppedCapture: 6, battleTime: 16500 }, '2': { battles: 10, wins: 5, damage: 15000, losses: 5, damageReceived: 12000, frags: 8, survived: 4, winSurvived: 3, shots: 80, hits: 60, xp: 4000, capture: 0, droppedCapture: 1, battleTime: 3000 }, '3': { battles: 3, wins: 2, damage: 6000 } }, { regularBattles: 108, wins: 66, damageDealt: 201000 });
      broadcast();
      await sleep(1200);
      await js(`document.getElementById('tabSession').click();`);
      await sleep(900);
      console.log('[TEST] ui tracking table=', await js(`JSON.stringify({noColsel: document.querySelectorAll('.colsel').length === 0, headers: [...document.querySelectorAll('.trk thead th')].map(e=>e.textContent.trim()), rows: document.querySelectorAll('.trk tbody tr').length, imgOk: (function(){var i=document.querySelector('.tank-cell img'); return i ? (i.complete && i.naturalWidth>0) : null;})()})`));
      // 7. Session time: live clock, avg battle time, 0-battle dashes.
      // Session winrate span: 2nd span of the first .hint (battles, then
      // winrate). Fresh session (base == career) so battles == 0 and the
      // «сыграйте бой» hint shows.
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      broadcast();
      await sleep(1200);
      console.log('[TEST] session winrate span=', await js(`(function(){var els=[...document.querySelectorAll('.session-card .hint span')]; return els.length>1? els[1].textContent + '|' + els[1].style.color : 'none';})()`));
      console.log('[TEST] ui session time=', await js(`JSON.stringify({clock: (document.getElementById('sesClock')||{}).textContent, hasAvgTime: document.body.innerText.includes('Среднее время боя:'), zeroBattleHint: document.body.innerText.toLowerCase().includes('сыграйте бой')})`));
      // 8. Vehicles tab: stub tanks/stats + encyclopedia (incl. Concept 1B
      // with a data-URI icon), open the tab, filter + sort.
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 55, wins: 34, damage_dealt: 100000, damage_received: 77000, shots: 440, hits: 352, frags: 66, survived_battles: 28, xp: 27500 } }, { tank_id: 9999, all: { battles: 40, wins: 30, damage_dealt: 90000, damage_received: 60000, shots: 320, hits: 280, frags: 50, survived_battles: 22, xp: 22000 } }, { tank_id: 2, all: { battles: 10, wins: 5, damage_dealt: 15000, damage_received: 12000, shots: 80, hits: 60, frags: 8, survived_battles: 4, xp: 4000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { small: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', preview: '', big: '', normal: '' } }, '9999': { tank_id: 9999, name: 'Concept 1B', tier: 10, nation: 'usa', type: 'heavyTank', images: { small: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', preview: '', big: '', normal: '' } }, '2': { tank_id: 2, name: 'Об. 268', tier: 10, nation: 'ussr', type: 'AT-SPG', images: { small: '', preview: '', big: '', normal: '' } } } });
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }] });
        if (u.includes('/wotb/clans/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ clan_id: 5, name: 'Test Clan', tag: 'TEST', members_count: 1 }] });
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' } } } } });
        if (u.includes('/wotb/account/info/')) {
          const m = u.match(/account_id=(\d+)/);
          const id = m ? m[1] : '';
          if (id === '111') return careerJson(111, 'RivalOne', partnerBattles, partnerWins, partnerDamage);
          if (id === '596244581') { const c = store.career || {}; return careerJson(596244581, 'Me', c.regularBattles || 0, c.wins || 0, c.damageDealt || 0); }
          throw new Error('unexpected account_id in stub: ' + id);
        }
        throw new Error('unexpected url in stub: ' + u);
      };
      await js(`document.getElementById('tabVehicles').click();`);
      await sleep(1500);
      console.log('[TEST] ui vehicles=', await js(`JSON.stringify({rows: document.querySelectorAll('.trk tbody tr').length, concept: document.body.innerText.includes('Concept 1B'), iconOk: (function(){var imgs=[...document.querySelectorAll('.veh-ic')]; return imgs.map(function(i){return i.complete && i.naturalWidth>0;});})()})`));
      await js(`(function(){var s=document.getElementById('vehNation'); s.value='usa'; s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await sleep(1200);
      console.log('[TEST] ui vehicles filter usa=', await js(`JSON.stringify({rows: document.querySelectorAll('.trk tbody tr').length, text: document.body.innerText.includes('Concept 1B')})`));
      await js(`(function(){var s=document.getElementById('vehNation'); s.value=''; s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await sleep(1200);
      await js(`document.querySelector('th.sortable[data-sort="avgDamage"]').click();`);
      await sleep(1200);
      console.log('[TEST] ui vehicles sort damage=', await js(`JSON.stringify({first: document.querySelector('.trk tbody tr td') ? document.querySelector('.trk tbody tr td').innerText.slice(0, 40) : ''})`));
      await js(`document.getElementById('tabMain').click();`);
      await sleep(1200);
      // 9. Themes: switch all four, check the body theme + background.
      for (const th of ['battle', 'metal', 'sunset', 'classic']) {
        await js(`window.blitz.saveSettings({theme: '${th}'});`);
        await sleep(600);
        console.log('[TEST] ui theme ' + th + '=', await js(`JSON.stringify({theme: document.body.dataset.theme, bg: getComputedStyle(document.body).backgroundImage.slice(0, 80)})`));
      }
      // 10. Tooltip: hover a tipped card, check the bubble appears.
      console.log('[TEST] ui tooltip=', await js(`(function(){var el=document.querySelector('.card[data-tip]'); if(!el) return 'no-tipped-el'; el.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,clientX:120,clientY:120})); var t=document.getElementById('tooltip'); return JSON.stringify({visible: !t.classList.contains('hidden'), text: t.textContent.slice(0, 60)});})()`));
      // 11. "What's new": force-show the modal, check it, dismiss it.
      store.lastSeenVersion = null; broadcast();
      await sleep(1200);
      console.log('[TEST] ui whatsnew=', await js(`JSON.stringify({shown: !!document.querySelector('.wn-modal'), has220: document.body.innerText.includes('Что нового в 2.2.0')})`));
      await js(`(function(){var b=document.getElementById('btnWnClose'); if(b) b.click();})()`);
      await sleep(1200);
      console.log('[TEST] ui whatsnew dismissed=', JSON.stringify({ lastSeenVersion: store.lastSeenVersion, modalGone: await js(`!document.querySelector('.wn-modal')`) }));
      // 12. History / daily goals live on the Session tab in 2.2.0;
      // export buttons live on the Statistics tab.
      await js(`document.getElementById('tabSession').click();`);
      await sleep(900);
      console.log('[TEST] ui extras session=', await js(`JSON.stringify({history: document.body.innerText.includes('История боёв'), goals: !!document.getElementById('inGoalBattles')})`));
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] ui extras stats=', await js(`JSON.stringify({exportJson: !!document.getElementById('btnExportJson'), exportPng: !!document.getElementById('btnExportPng')})`));
      fetchJson = realFetch;
      app.quit();
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_WG_AUTH) {
    // TEST ONLY: drives the WG OpenID login against the MOCK login page.
    // Mode = env value: 'success' (default) | 'cancel' | 'error' |
    // 'noappid'. Success also proves the token is USED afterwards:
    // refreshStats must send access_token + private.battle_life_time,
    // career.battleTime must come from the private section, and
    // prolongate must extend the token.
    setTimeout(async () => {
      const mode = String(process.env.BLITZ_TEST_WG_AUTH || 'success');
      const race20 = (p) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'timeout', message: 'WG login did not complete in 20 s' }), 20000))]);
      if (mode === 'noappid') {
        store.settings.apiKey = '';
        const r = await startWgLogin('eu');
        console.log('[TEST] wg-auth noappid result=', JSON.stringify(r));
        app.quit(); return;
      }
      // 1. The login URL must point at the REAL endpoint (wot host, not
      // the dead wotb/auth path of 2.1.7) and request the max token TTL.
      store.settings.apiKey = 'FAKEKEY';
      const loginUrl = wgAuthLoginUrl('eu', 'http://127.0.0.1:1/');
      // loginUrl НЕ печатаем: в нём application_id=<ключ> (было: console.log loginUrl).
      console.log('[TEST] wg-auth loginUrl ok=', loginUrl.startsWith('https://api.worldoftanks.eu/wot/auth/login/') && loginUrl.includes('expires_at=') && loginUrl.includes('display=popup') && !loginUrl.includes('wotb/auth'));
      if (mode === 'cancel') {
        console.log('[TEST] wg-auth cancel start');
        const p = startWgLogin('eu');
        setTimeout(() => { try { if (wgAuthWindow && !wgAuthWindow.isDestroyed()) wgAuthWindow.close(); } catch (e) { /* ignore */ } }, 1500);
        const r = await race20(p);
        console.log('[TEST] wg-auth cancel result=', JSON.stringify(r));
        app.quit(); return;
      }
      const realFetch = fetchJson;
      const realPostForm = postForm;
      const seenInfoUrls = [];
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/info/')) { seenInfoUrls.push(u); return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { nickname: 'TestPlayer', updated_at: 1765240000, private: { battle_life_time: 150000 }, statistics: { all: { battles: 500, wins: 325, losses: 175, damage_dealt: 900000, damage_received: 800000, frags: 500, spotted: 500, hits: 4000, shots: 5000, survived_battles: 225, xp: 250000 }, rating: { battles: 0, wins: 0 } } } } }); }
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [] } });
        throw new Error('unexpected url in stub: ' + u);
      };
      // Prolongate stub: the mock token lives only 1 h, so refreshStats
      // must prolongate it (fake new token, +14 days).
      postForm = async (url, params) => {
        if (String(url).includes('/wot/auth/prolongate/')) return JSON.stringify({ status: 'ok', data: { access_token: 'NEWTOKEN123', account_id: 596244581, expires_at: Math.floor(Date.now() / 1000) + 14 * 24 * 3600 } });
        return JSON.stringify({ status: 'ok', data: {} });
      };
      console.log('[TEST] wg-auth start mode=' + mode);
      const r = await race20(startWgLogin('eu'));
      console.log('[TEST] wg-auth result=', JSON.stringify(r));
      console.log('[TEST] wg-auth account=', JSON.stringify(store.account), 'wgAuth=', JSON.stringify(store.wgAuth ? { nickname: store.wgAuth.nickname, account_id: store.wgAuth.account_id, expires_at: store.wgAuth.expires_at } : null));
      if (mode === 'success' && r.ok) {
        const rr = await refreshStats(true);
        console.log('[TEST] wg-auth refresh=', JSON.stringify(rr), 'careerBattleTime=', store.career && store.career.battleTime, 'avgBattleTime=', store.career && store.career.avgBattleTime, 'tokenPresent=', !!(store.wgAuth && store.wgAuth.access_token));
        const lastInfo = seenInfoUrls[seenInfoUrls.length - 1] || '';
        console.log('[TEST] wg-auth refresh used token=', lastInfo.includes('access_token=NEWTOKEN123') && lastInfo.includes('private.battle_life_time'));
        const lg = await wgLogout();
        console.log('[TEST] wg-auth logout=', JSON.stringify(lg), 'accountAfter=', JSON.stringify(store.account));
      }
      fetchJson = realFetch; postForm = realPostForm;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_PROBE) {
    // TEST ONLY: minimal probe — seeds the main screen, opens the
    // vehicles tab, filters, returns to main, and reports DOM state plus
    // any renderer window errors and direct render() exceptions.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 900000, damageReceived: 800000, damageRatio: 1.13, destructionRatio: null, frags: 500, deaths: 275, fragsPerBattle: 1, recordDamage: null, recordFrags: null, recordXp: null, wins365: null, battles365: null, winrate365: null, sourceLabel: 'test', battleTime: 150000, avgBattleTime: 300, updatedAt: Date.now() };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 490, baseDamage: 882000, baseWins: 318, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      broadcast();
      await sleep(1200);
      const state = async (label) => {
        console.log('[TEST] probe ' + label + '=', await js(`JSON.stringify({tipped: document.querySelectorAll('.card[data-tip]').length, history: document.body.innerText.includes('История боёв'), vehRows: document.querySelectorAll('.trk tbody tr').length, errs: window.__errs})`));
        console.log('[TEST] probe render-direct ' + label + '=', await js(`(function(){ try { render(); return 'ok'; } catch(e){ return 'THROW: ' + e.message + ' | ' + (e.stack||'').split('\\n').slice(0,3).join(' / '); } })()`));
      };
      await state('main');
      // Seed tracking like UI step 6, then open the vehicles tab.
      store.tracking = { startedAt: new Date(Date.now() - 3600000).toISOString(), accountId: 596244581, nickname: 'Me', baseTotal: { battles: 100, wins: 60, damage: 180000 }, baseTanks: { '1': { battles: 50, wins: 30, damage: 90000 } }, meta: { '1': { name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '' } }, fieldsV2: true };
      trackingView = computeTrackingView({ '1': { battles: 55, wins: 34, damage: 100000 } }, { regularBattles: 108, wins: 66, damageDealt: 201000 });
      broadcast();
      await sleep(1200);
      await state('tracking');
      const realFetch = fetchJson;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 55, wins: 34, damage_dealt: 100000, damage_received: 77000, shots: 440, hits: 352, frags: 66, survived_battles: 28, xp: 27500 } }, { tank_id: 9999, all: { battles: 40, wins: 30, damage_dealt: 90000, damage_received: 60000, shots: 320, hits: 280, frags: 50, survived_battles: 22, xp: 22000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { small: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', preview: '', big: '', normal: '' } }, '9999': { tank_id: 9999, name: 'Concept 1B', tier: 10, nation: 'usa', type: 'heavyTank', images: { small: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', preview: '', big: '', normal: '' } } } });
        if (u.includes('/wotb/account/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { nickname: 'Me', updated_at: 1765240000, battle_life_time: 150000, statistics: { all: { battles: 500, wins: 325, losses: 175, damage_dealt: 900000, damage_received: 800000, frags: 500, spotted: 500, hits: 4000, shots: 5000, survived_battles: 225, xp: 250000 }, rating: { battles: 0, wins: 0 } } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      await js(`document.getElementById('tabVehicles').click();`);
      await sleep(1500);
      await state('vehicles');
      await js(`(function(){var s=document.getElementById('vehNation'); s.value='usa'; s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await sleep(1200);
      await state('vehicles-filter-usa');
      await js(`document.querySelector('th.sortable[data-sort="avgDamage"]').click();`);
      await sleep(1200);
      await state('vehicles-sort');
      await js(`document.getElementById('tabMain').click();`);
      await sleep(1200);
      await state('back-to-main');
      // Smart post-battle analysis (2.1.7, local rules, no external AI):
      // empty state first, then a big win, then a weak loss.
      // NOTE: .lab is text-transform:uppercase, so innerText has the label
      // in ALL CAPS — compare case-insensitively.
      console.log('[TEST] probe smart empty=', await js(`JSON.stringify({shown: document.body.innerText.toLowerCase().includes('умный разбор после боя'), empty: document.body.innerText.includes('Сыграйте бой')})`));
      store.lastBattle = { id: 1, at: Date.now(), battles: 1, damage: 2500, totalDamage: 2500, win: true, wins: 1, record: false, tank: 'ИС-7' };
      store.battleHistory = [1, 2, 3].map((i) => ({ id: i, at: Date.now() - i * 60000, battles: 1, damage: 2200 + i * 100, wins: 1, win: true, tank: 'ИС-7' }));
      broadcast();
      await sleep(1000);
      console.log('[TEST] probe smart win=', await js(`JSON.stringify({verdict: document.body.innerText.includes('Отличный бой'), good: document.body.innerText.includes('заметно выше вашего среднего'), noAI: document.body.innerText.includes('не внешний ИИ')})`));
      store.lastBattle = { id: 2, at: Date.now(), battles: 1, damage: 600, totalDamage: 600, win: false, wins: 0, record: false, tank: null };
      store.battleHistory = [1, 2, 3].map((i) => ({ id: 10 + i, at: Date.now() - i * 60000, battles: 1, damage: 600, wins: 0, win: false, tank: null }));
      broadcast();
      await sleep(1000);
      console.log('[TEST] probe smart loss=', await js(`JSON.stringify({verdict: document.body.innerText.includes('Слабый бой'), streak: document.body.innerText.includes('Серия из 3 поражений'), noTank: document.body.innerText.includes('Танк боя неизвестен')})`));
      await js(`window.blitz.saveSettings({theme: 'sunset'});`);
      await sleep(800);
      await state('theme-sunset');
      // License tab (2.1.7): opens, trial status shown; activate via the
      // UI with the test key from env (BLITZ_TEST_PROBE_KEY), check the
      // PRO badge appears and the green banner is gone; then deactivate.
      // 2.2.5: вкладка «Лицензия» с 2.2.0 — внутри модалки настроек
      // (#btnSettings → [data-settab="license"]), а не отдельный таб.
      await js(`(function(){var b=document.getElementById('btnSettings'); if(b) b.click(); return 'ok';})()`);
      await sleep(900);
      await js(`(function(){var t=document.querySelector('#setModal [data-settab="license"]'); if(t) t.click(); return 'ok';})()`);
      await sleep(1200);
      console.log('[TEST] probe license tab=', await js(`JSON.stringify({shown: document.body.innerText.includes('Лицензия'), trial: document.body.innerText.includes('Пробная версия'), hasActivate: !!document.getElementById('btnLicActivate'), proBefore: !!document.querySelector('.pro-badge')})`));
      const probeKey = process.env.BLITZ_TEST_PROBE_KEY || '';
      if (probeKey) {
        const t0 = Date.now();
        await js(`(function(){var i=document.getElementById('inLicKey2'); i.value=${JSON.stringify(probeKey)}; document.getElementById('btnLicActivate').click();})()`);
        await sleep(1500);
        console.log('[TEST] probe license activated=', JSON.stringify({ ms: Date.now() - t0, activated: licenseState().activated, proBadge: await js(`!!document.querySelector('.pro-badge')`), greenBannerGone: await js(`!document.body.innerText.includes('Приложение активировано бессрочно на этом ПК')`), msg: (store.activationMsg || {}).text }));
        await js(`(function(){var t=document.querySelector('#setModal [data-settab="license"]'); if(t) t.click(); return 'ok';})()`);
        await sleep(1000);
        console.log('[TEST] probe license deactivate=', await js(`(function(){var b=document.getElementById('btnLicDeactivate'); if(!b) return 'no-btn'; b.click(); return 'clicked';})()`));
        await sleep(1200);
        console.log('[TEST] probe license after-deactivate=', JSON.stringify({ activated: licenseState().activated, proBadge: await js(`!!document.querySelector('.pro-badge')`) }));
      }
      // Wrong key via the UI: red error, stays in trial.
      await js(`(function(){var i=document.getElementById('inLicKey2'); if(!i) return; i.value='AAAA-AAAA-AAAA-AAAA'; document.getElementById('btnLicActivate').click();})()`);
      await sleep(1200);
      console.log('[TEST] probe license bad key=', JSON.stringify({ activated: licenseState().activated, msg: (store.activationMsg || {}).text, kind: (store.activationMsg || {}).kind }));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_STATE) {
    setTimeout(() => { console.log('[TEST] state=', JSON.stringify(getState())); app.quit(); }, 1500);
  }
  if (process.env.BLITZ_TEST_TOGGLE) {
    // Test hook: widget -> full -> log sizes -> quit.
    setTimeout(() => { setWidgetMode(true); console.log('[TEST] widget mode on, widget size=', widgetWin ? widgetWin.getSize() : null); }, 3000);
    setTimeout(() => { setWidgetMode(false); console.log('[TEST] full mode back, main size=', mainWin ? mainWin.getSize() : null, 'visible=', mainWin ? mainWin.isVisible() : null); }, 6000);
    setTimeout(() => { console.log('[TEST] updateAvailable=', JSON.stringify(store.updateAvailable)); app.quit(); }, 9000);
  }
  if (process.env.BLITZ_TEST_WIDGET) {
    // Test hook (2.1.7 strip): open widget, log alwaysOnTop/pos/size,
    // move it programmatically, check the new position was remembered.
    setTimeout(() => {
      setWidgetMode(true);
      setTimeout(() => {
        console.log('[TEST] widget size=', widgetWin ? widgetWin.getSize() : null,
          'pos=', widgetWin ? widgetWin.getPosition() : null,
          'alwaysOnTop=', widgetWin ? widgetWin.isAlwaysOnTop() : null,
          'visibleOnAllWorkspaces=', widgetWin ? widgetWin.isVisibleOnAllWorkspaces() : null,
          'visible=', widgetWin ? widgetWin.isVisible() : null);
        if (widgetWin) widgetWin.setPosition(200, 150);
        setTimeout(() => {
          console.log('[TEST] widget after move pos=', widgetWin ? widgetWin.getPosition() : null,
            'stored widgetPos=', JSON.stringify(store.widgetPos));
          app.quit();
        }, 1200);
      }, 1500);
    }, 2000);
  }
  if (process.env.BLITZ_TEST_REFRESH_API) {
    // TEST ONLY (2.1.8, priority 1): refreshStats + selectAccount against
    // STUBBED WG responses shaped like the real API. Scenarios
    // (comma-separated, or 'all'): ok (full account/info incl. rating
    // damage_dealt + mm_rating — rated winrate/damage must compute),
    // invalid-key (407 INVALID_APPLICATION_ID -> honest key error),
    // rate-limit (407 REQUEST_LIMIT_EXCEEDED -> honest limit error +
    // retry scheduled), network (fetch throws -> honest network error),
    // invalid-fields (407 INVALID_FIELDS -> honest fields error, the
    // 2.1.7 battle_life_time shape). Also asserts the request URL never
    // contains battle_life_time and clanMembers asks extra=members.
    setTimeout(async () => {
      const realFetch = fetchJson;
      const scenarios = (process.env.BLITZ_TEST_REFRESH_API === 'all'
        ? ['ok', 'invalid-key', 'rate-limit', 'network', 'invalid-fields']
        : process.env.BLITZ_TEST_REFRESH_API.split(','));
      const okJson = JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { nickname: 'Me', updated_at: 1765240000, statistics: { all: { battles: 29216, wins: 18097, losses: 11119, damage_dealt: 53780000, damage_received: 33390000, frags: 30000, spotted: 33300, hits: 233000, shots: 278000, survived_battles: 13160, xp: 22730000 }, rating: { battles: 6893, wins: 4021, losses: 2872, damage_dealt: 12900000, mm_rating: 2345.5 } } } } });
      const errJson = (msg, code, field) => JSON.stringify({ status: 'error', error: { field: field || null, message: msg, code, value: null } });
      let lastUrl = '';
      const mkStub = (sc) => async (url) => {
        const u = String(url); lastUrl = u;
        if (u.includes('/wotb/account/info/')) {
          if (sc === 'ok') return okJson;
          if (sc === 'invalid-key') return errJson('INVALID_APPLICATION_ID', 407, 'application_id');
          if (sc === 'rate-limit') return errJson('REQUEST_LIMIT_EXCEEDED', 407, null);
          if (sc === 'network') throw new Error('socket hang up');
          if (sc === 'invalid-fields') return errJson('INVALID_FIELDS', 407, 'battle_life_time');
          throw new Error('unexpected scenario ' + sc);
        }
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' } } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 29216, wins: 18097, damageDealt: 53780000 };
      for (const sc of scenarios) {
        fetchJson = mkStub(sc);
        lastApiFetch = 0; store.lastApiError = null; clearStatsRetry();
        const r = await refreshStats(true);
        const c = store.career || {};
        console.log('[TEST] refresh-api scenario=' + sc,
          'result=', JSON.stringify(r),
          'urlHasBattleLifeTime=', lastUrl.includes('battle_life_time'),
          'urlHasRatingDamage=', lastUrl.includes('statistics.rating.damage_dealt'),
          'career=', JSON.stringify({ battles: c.regularBattles, winrate: c.winrate, avgDamage: c.avgDamage, ratedBattles: c.ratedBattles, ratedWinrate: c.ratedWinrate, ratedAvgDamage: c.ratedAvgDamage, ratedMmRating: c.ratedMmRating }),
          'lastApiError=', JSON.stringify(store.lastApiError),
          'retryAt=', store.refreshRetryAt || null);
        clearStatsRetry();
      }
      // selectAccount with the ok stub + clanMembers extra check.
      fetchJson = mkStub('ok');
      const sel = await selectAccount(596244581, 'Me', 'eu');
      console.log('[TEST] refresh-api selectAccount=', JSON.stringify({ ok: sel.ok, nick: store.account && store.account.nickname, battles: store.career && store.career.regularBattles }));
      fetchJson = async (url) => { lastUrl = String(url); if (String(url).includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' } } } } }); throw new Error('unexpected url ' + url); };
      const cm = await clanMembers(5, 'eu');
      console.log('[TEST] refresh-api clanMembers=', JSON.stringify(cm), 'urlHasExtraMembers=', lastUrl.includes('extra=members'));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_TOP_TANKS) {
    // TEST ONLY (2.1.8): fetchTopTanks against the real `all` shape, plus
    // an INVALID_FIELDS error response (must return [] without crashing).
    setTimeout(async () => {
      const realFetch = fetchJson;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) {
          if (process.env.BLITZ_TEST_TOP_TANKS === 'error') return JSON.stringify({ status: 'error', error: { field: 'fields', message: 'INVALID_FIELDS', code: 407, value: null } });
          return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 500, wins: 320, damage_dealt: 900000 } }, { tank_id: 2, all: { battles: 300, wins: 150, damage_dealt: 450000 } }] } });
        }
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, images: { preview: 'http://x/is7.png', normal: '' } }, '2': { tank_id: 2, name: 'Об. 268', tier: 10, images: { preview: '', normal: 'http://x/268.png' } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.settings.apiKey = 'FAKEKEY';
      const top = await fetchTopTanks({ account_id: 596244581, region: 'eu' }, 'FAKEKEY');
      console.log('[TEST] top-tanks=', JSON.stringify(top));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_TOP_TANKS_RELOAD) {
    // TEST ONLY (2.2.6): reloadTopTanks при ошибке загрузки НЕ затирает
    // хороший список и ставит честную ошибку; пустой ответ при живых
    // боях — тоже ошибка, а не «нет боёв»; честно пустой список
    // (у аккаунта нет боёв на танках) — ок и список пуст.
    setTimeout(async () => {
      const realFetch = fetchJson;
      const okStats = JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 500, wins: 320, damage_dealt: 900000 } }, { tank_id: 2, all: { battles: 300, wins: 150, damage_dealt: 450000 } }] } });
      const okMeta = JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, images: { preview: 'http://x/is7.png', normal: '' } }, '2': { tank_id: 2, name: 'Об. 268', tier: 10, images: { preview: '', normal: 'http://x/268.png' } } } });
      const mkStub = (mode) => async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) {
          if (mode === 'net-error') throw new Error('network down (stub)');
          if (mode === 'wg-error') return JSON.stringify({ status: 'error', error: { field: 'fields', message: 'INVALID_FIELDS', code: 407, value: null } });
          if (mode === 'empty') return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [] } });
          return okStats;
        }
        if (u.includes('/wotb/encyclopedia/vehicles/')) return okMeta;
        if (u.includes('/wotb/tanks/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [] } });
        if (u.includes('/encyclopedia/info')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.topTanks = []; topTanksError = null;
      const res = {};
      fetchJson = mkStub('ok');
      const r1 = await reloadTopTanks();
      res.okLoad = r1 && r1.ok === true && store.topTanks.length === 2 && !topTanksError;
      console.log('[TEST] top-reload ok-load=', JSON.stringify({ r: r1, len: store.topTanks.length, err: topTanksError }));
      fetchJson = mkStub('net-error');
      const r2 = await reloadTopTanks();
      res.netErrorKeepsList = r2 && r2.ok === false && store.topTanks.length === 2 && !!topTanksError;
      console.log('[TEST] top-reload net-error=', JSON.stringify({ r: r2, len: store.topTanks.length, err: topTanksError }));
      fetchJson = mkStub('wg-error');
      const r3 = await reloadTopTanks();
      res.wgErrorKeepsList = r3 && r3.ok === false && store.topTanks.length === 2 && !!topTanksError;
      console.log('[TEST] top-reload wg-error=', JSON.stringify({ r: r3, len: store.topTanks.length, err: topTanksError }));
      fetchJson = mkStub('empty');
      const r4 = await reloadTopTanks();
      res.emptyIsOk = r4 && r4.ok === true && store.topTanks.length === 0 && !topTanksError;
      console.log('[TEST] top-reload empty=', JSON.stringify({ r: r4, len: store.topTanks.length, err: topTanksError }));
      // 2.2.6 RACE: две параллельные reloadTopTanks — побеждает ТОЛЬКО
      // новейшая. Медленная (устаревшая) загрузка не должна ни затирать
      // свежий список, ни отравлять ошибку, ни откатывать кэш знаков
      // (noteMastery). Первый вызов tanks/stats висит на гейте, второй
      // проходит сразу с НОВЫМИ данными (600 боёв, знак 0); старый ответ
      // несёт 500 боёв и знак 4 для того же танка.
      const okStatsOld = JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, mark_of_mastery: 4, all: { battles: 500, wins: 320, damage_dealt: 900000 } }, { tank_id: 2, all: { battles: 300, wins: 150, damage_dealt: 450000 } }] } });
      const okStatsNew = JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, mark_of_mastery: 0, all: { battles: 600, wins: 390, damage_dealt: 1100000 } }, { tank_id: 2, all: { battles: 300, wins: 150, damage_dealt: 450000 } }] } });
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let statsCalls = 0, releaseFirst = null;
      const raceStub = (firstMode) => async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) {
          statsCalls++;
          if (statsCalls === 1) { await new Promise((res) => { releaseFirst = res; }); if (firstMode === 'net-error') throw new Error('network down (stub)'); return okStatsOld; }
          if (firstMode === 'second-error') throw new Error('network down (stub)');
          return okStatsNew;
        }
        if (u.includes('/wotb/encyclopedia/vehicles/')) return okMeta;
        if (u.includes('/wotb/tanks/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [] } });
        if (u.includes('/encyclopedia/info')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      // (A) Устаревший успех не затирает свежий список и не откатывает знак.
      store.masteryByTank = {}; topTanksError = null;
      statsCalls = 0; releaseFirst = null; fetchJson = raceStub('ok');
      const pA1 = reloadTopTanks(), pA2 = reloadTopTanks();
      await sleep(100); if (releaseFirst) releaseFirst();
      const rA = await Promise.all([pA1, pA2]);
      res.raceStaleSuccessKept = store.topTanks.length === 2 && store.topTanks[0].battles === 600 && !topTanksError && store.masteryByTank && store.masteryByTank[1] && store.masteryByTank[1].m === 0;
      console.log('[TEST] top-reload race-stale-success=', JSON.stringify({ r: rA, battles: store.topTanks[0] && store.topTanks[0].battles, mastery: store.masteryByTank && store.masteryByTank[1], err: topTanksError }));
      // (B) Устаревшая ошибка сети не отравляет свежий успех.
      store.masteryByTank = {}; topTanksError = null;
      statsCalls = 0; releaseFirst = null; fetchJson = raceStub('net-error');
      const pB1 = reloadTopTanks(), pB2 = reloadTopTanks();
      await sleep(100); if (releaseFirst) releaseFirst();
      await Promise.all([pB1, pB2]);
      res.raceStaleErrorIgnored = store.topTanks.length === 2 && store.topTanks[0].battles === 600 && !topTanksError;
      console.log('[TEST] top-reload race-stale-error=', JSON.stringify({ battles: store.topTanks[0] && store.topTanks[0].battles, err: topTanksError }));
      // (C) Свежая ошибка переживает запоздалый успех: список — прежний
      // хороший (600), ошибка показана честно.
      store.masteryByTank = {}; topTanksError = null;
      statsCalls = 0; releaseFirst = null; fetchJson = raceStub('second-error');
      const pC1 = reloadTopTanks(), pC2 = reloadTopTanks();
      await sleep(100); if (releaseFirst) releaseFirst();
      await Promise.all([pC1, pC2]);
      res.raceFreshErrorSurvives = store.topTanks.length === 2 && store.topTanks[0].battles === 600 && !!topTanksError;
      console.log('[TEST] top-reload race-fresh-error=', JSON.stringify({ battles: store.topTanks[0] && store.topTanks[0].battles, err: topTanksError }));
      console.log('[TEST] top-reload PASS=', JSON.stringify(res));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_SELECT_ACCOUNT_RACE) {
    // TEST ONLY (2.2.6): два быстрых выбора аккаунта подряд — побеждает
    // ТОЛЬКО последний вызванный. Медленный ответ первого (account/info
    // висит на гейте) не должен затирать карьеру второго после того,
    // как второй уже выбран и показан.
    setTimeout(async () => {
      const realFetch = fetchJson;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const mkInfo = (id, nick, battles, wins) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, last_battle_time: 1796900000, statistics: { all: { battles: battles, wins: wins, damage_dealt: battles * 1800, damage_received: battles * 1100, xp: battles * 770, shots: battles * 3, hits: Math.round(battles * 2.5), survived_battles: Math.round(battles * 0.45), frags: battles, spotted: battles }, rating: { battles: 0, wins: 0, damage_dealt: 0, losses: 0 } } } } });
      const okMeta = JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, images: { preview: '', normal: '' } } } });
      const okTanks = JSON.stringify({ status: 'ok', meta: {}, data: { '111': [{ tank_id: 1, all: { battles: 50, wins: 30, damage_dealt: 90000 } }], '222': [{ tank_id: 1, all: { battles: 80, wins: 50, damage_dealt: 150000 } }] } });
      let releaseFirst = null;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/info/')) {
          if (u.includes('account_id=111')) { await new Promise((r) => { releaseFirst = r; }); return mkInfo(111, 'Slow', 100, 60); }
          return mkInfo(222, 'Fast', 200, 130);
        }
        if (u.includes('/wotb/tanks/stats/')) return okTanks;
        if (u.includes('/wotb/encyclopedia/vehicles/')) return okMeta;
        if (u.includes('/wotb/tanks/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '111': [], '222': [] } });
        if (u.includes('/wotb/account/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '111': { achievements: {}, max_series: {} }, '222': { achievements: {}, max_series: {} } } });
        if (u.includes('/wotb/encyclopedia/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: [] });
        if (u.includes('/encyclopedia/info')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.settings.apiKey = 'FAKEKEY';
      store.account = null; store.career = null; store.topTanks = []; topTanksError = null;
      const p1 = selectAccount(111, 'Slow', 'eu');
      await sleep(150); // первый вызов точно ушёл в гейт до второго
      const p2 = selectAccount(222, 'Fast', 'eu');
      const r2 = await p2;
      if (releaseFirst) releaseFirst();
      const r1 = await p1;
      const res = {
        lastCalledWins: store.account && store.account.account_id === 222 && store.career && store.career.regularBattles === 200,
        staleReturnedStale: !!(r1 && r1.stale === true),
        freshOk: !!(r2 && r2.ok === true),
      };
      console.log('[TEST] select-account-race=', JSON.stringify({ r1: r1, r2: r2, account: store.account && store.account.account_id, battles: store.career && store.career.regularBattles }));
      console.log('[TEST] select-account-race PASS=', JSON.stringify(res));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_TANK_META) {
    // TEST ONLY (2.1.9): encyclopedia returns NOTHING for the five
    // user-named tanks (7169 IS-7, 17793 Rinoceronte, 11825 BZ-75, 577 FT,
    // 3089 L.Tr.) — the reserve table must fill names/tier/nation/class
    // + icons; a tank in neither source stays honestly unknown; and when
    // the encyclopedia DOES know a tank, the API answer wins over the
    // reserve table.
    setTimeout(async () => {
      const realFetch = fetchJson;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/encyclopedia/vehicles/')) {
          if (process.env.BLITZ_TEST_TANK_META === 'api-wins') return JSON.stringify({ status: 'ok', meta: {}, data: { '7169': { tank_id: 7169, name: 'IS-7 (API)', tier: 10, nation: 'ussr', type: 'heavyTank', images: { preview: 'http://x/is7api.png', normal: '' } } } });
          return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        }
        throw new Error('unexpected url in stub: ' + u);
      };
      store.tankMeta = {};
      const meta = await fetchTankMeta({ account_id: 596244581, region: 'eu' }, 'FAKEKEY', [7169, 17793, 11825, 577, 3089, 999999]);
      console.log('[TEST] tank-meta=', JSON.stringify(meta));
      console.log('[TEST] tank-meta-count=', Object.keys(FALLBACK_TANK_META).length);
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_TANK_ICONS) {
    // TEST ONLY (2.1.9): no silhouettes anywhere. (a) a cached tankMeta
    // entry with a small.webp icon (from 2.1.8.7) is repaired to big.webp
    // on load; (b) tankImg() returns a LOCAL offline icon for a row without
    // an image but with a tankId (2.2.6); (c) the placeholder tile has no tank
    // silhouette in it; (d) tankImgErr falls back WG -> local -> big -> tile.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      fetchJson = async (url) => { throw new Error('no network in this probe: ' + url); };
      store.tankMeta = { '999001': { name: 'Test Tank', tier: 5, nation: 'ussr', type: 'mediumTank', image: 'https://api.blitzkit.app/tanks/999001/icons/small.webp', imageLarge: 'https://api.blitzkit.app/tanks/999001/icons/small.webp?v=2' } };
      const meta = await fetchTankMeta({ account_id: 596244581, region: 'eu' }, 'FAKEKEY', [999001, 13185]);
      console.log('[TEST] icons cache-repair=', JSON.stringify(meta['999001']), 'vz55=', JSON.stringify(meta['13185']));
      fetchJson = realFetch;
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      console.log('[TEST] icons tankImg=', await js(`JSON.stringify({noImg: tankImg({tankId:13185}), withImg: tankImg({tankId:609, image:'http://x/a.png'}), noIdIsTile: tankImg({})===TANK_PLACEHOLDER, placeholderHasTank: TANK_PLACEHOLDER.includes('circle cx'), placeholderHasQ: decodeURIComponent(TANK_PLACEHOLDER.split(',')[1]).includes('>?</text>')})`));
      console.log('[TEST] icons imgErr=', await js(`(function(){var i=document.createElement('img'); i.dataset.tid='609'; tankImgErr(i); var first=i.src; tankImgErr(i); var second=i.src; tankImgErr(i); return JSON.stringify({firstIsLocal: first.includes('assets/offline/tanks/big/609.webp'), secondIsBig: second.includes('/icons/big.webp'), thirdIsTile: i.src===TANK_PLACEHOLDER});})()`));
      console.log('[TEST] icons errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_SMART_ANALYSIS) {
    // TEST ONLY (2.1.9): «Умный разбор» — конкретные советы с цифрами,
    // без сырых ** и без «выводов нет»; работает и без последнего боя.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53750000, baseWins: 18087, battles: 12, damage: 23400, wins: 8 };
      store.lastBattle = { id: 'b1', battles: 1, damage: 2400, win: true, at: new Date().toISOString() };
      store.topTanks = [{ tankId: 7169, name: 'IS-7', battles: 50, winrate: 70, type: 'heavyTank', avgDamage: 2200 }, { tankId: 3089, name: 'L.Tr.', battles: 5, winrate: 40, type: 'lightTank', avgDamage: 900 }];
      store.snapshots = [{ date: dstr(40 * day), regularBattles: 29000, wins: 17955, damageDealt: 53400000, winrate: 61.9, avgDamage: 1841 }];
      store.lastSeenVersion = APP_VERSION;
      broadcast();
      await sleep(1200);
      // Экран входа -> главный экран: broadcast не переключает экран,
      // нужен load() (как в тесте 2.2.2).
      await js(`load()`); await sleep(900);
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      // 2.2.2: «Умный разбор» — короткая карточка на вкладке «Сессия»,
      // полный текст — только в компактной модалке по центру.
      await js(`document.getElementById('tabSession').click();`);
      await sleep(900);
      console.log('[TEST] smart md=', await js(`JSON.stringify({bold: renderAiMarkdown('**Жирный** и *курсив*'), hasStars: renderAiMarkdown('**a**').includes('**')})`));
      console.log('[TEST] smart text=', await js(`(function(){var t=localAnalysisText(); var flat=t.replace(/[\u00a0\u202f]/g,''); return JSON.stringify({len:t.length, mdBold: t.includes('**'), noEmpty: !t.includes('выводов нет'), good: t.includes('Хорошо'), fix: t.includes('Что улучшить'), hasWinrate: t.includes('61.95'), hasDmg: flat.includes('1841'), bestTank: t.includes('IS-7'), worstTank: t.includes('L.Tr.'), dynamics: t.includes('Динамика за месяц')});})()`));
      console.log('[TEST] smart html=', await js(`(function(){var cards=[...document.querySelectorAll('.card')].filter(function(c){return c.textContent.includes('Умный разбор');}); var c=cards[0]; if(!c) return JSON.stringify({found:0}); return JSON.stringify({found:cards.length, hasOpen: !!document.getElementById('btnOpenSmart'), noFullText: !c.textContent.includes('Что улучшить')});})()`));
      await js(`(function(){var b=document.getElementById('btnOpenSmart'); if(b) b.click(); return 1;})()`); await sleep(700);
      console.log('[TEST] smart modal=', await js(`JSON.stringify((function(){var ov=document.getElementById('smartOverlay'); if(!ov) return {open:false}; var m=ov.querySelector('.wn-modal'); var r=m.getBoundingClientRect(); var or=ov.getBoundingClientRect(); return {open:true, w: Math.round(r.width), compact: r.width<=702, centered: Math.abs((r.left+r.width/2)-(or.left+or.width/2))<3, hasClose: !!document.getElementById('btnSmartCloseX'), hasGood: ov.textContent.includes('Хорошо'), noStars: !ov.textContent.includes('**')};})())`));
      await js(`(function(){var b=document.getElementById('btnSmartCloseX'); if(b) b.click(); return 1;})()`); await sleep(600);
      console.log('[TEST] smart modal-closed=', await js(`JSON.stringify(!document.getElementById('smartOverlay'))`));
      store.lastBattle = null; store.session = { startedAt: new Date().toISOString(), baseBattles: 29209, baseDamage: 53770000, baseWins: 18095, battles: 0, damage: 0, wins: 0 };
      broadcast();
      await sleep(900);
      console.log('[TEST] smart no-battle=', await js(`(function(){var t=localAnalysisText(); return JSON.stringify({len:t.length, mdBold: t.includes('**'), noEmpty: !t.includes('выводов нет'), hasCareer: t.includes('Винрейт')});})()`));
      console.log('[TEST] smart errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_CLAN_VIEW) {
    // TEST ONLY (2.1.9): clan «Просмотр» + копирование ника. Welcome
    // screen: preview card under the list, main account stays unset.
    // Main screen: the viewed player lands in the compare table, the
    // main account does not change. Copy button must not throw.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      const careerJson = (id, nick, b, w, dmg) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, statistics: { all: { battles: b, wins: w, losses: b - w, damage_dealt: dmg, damage_received: dmg, frags: b, spotted: b, hits: b * 8, shots: b * 10, survived_battles: Math.round(b * 0.45), xp: b * 500 }, rating: { battles: 0, wins: 0 } } } } });
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }] });
        if (u.includes('/wotb/clans/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ clan_id: 5, name: 'Test Clan', tag: 'TEST', members_count: 2 }] });
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' }, '2': { account_id: 112, account_name: 'RivalTwo', role: 'private' } } } } });
        if (u.includes('/wotb/account/info/')) { const m = u.match(/account_id=(\d+)/); const id = m ? m[1] : ''; return careerJson(id, id === '111' ? 'RivalOne' : 'Me', 1000, 600, 1800000); }
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '111': [] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e) + ' @@ ' + ((e.error && e.error.stack) || '').split(String.fromCharCode(10)).slice(0,3).join(' | ')); }); 'ok'`);
      store.account = null; store.career = null; store.topTanks = []; topTanksAttempted = false; topTanksError = null;
      store.settings.apiKey = 'FAKEKEY'; store.recentNicks = [];
      saveStore(); broadcast();
      await sleep(1200);
      await js(`document.getElementById('inClan').value='TEST'; document.getElementById('btnSearchClan').click();`);
      await sleep(1200);
      await js(`document.querySelector('button[data-clan="5"]').click()`);
      await sleep(1200);
      console.log('[TEST] clanview members=', await js(`(function(){var m=document.getElementById('clanMembers'); return m ? m.textContent.replace(/\s+/g,' ').slice(0,220) : 'NO-DIV';})()`));
      await js(`document.querySelector('#clanMembers button[data-view-id="111"]').click()`);
      await sleep(1500);
      console.log('[TEST] clanview preview=', await js(`(function(){var m=document.getElementById('clanMembers'); return m ? JSON.stringify({has: m.textContent.includes('Просмотр: RivalOne'), winrate60: m.textContent.includes('60'), stillWelcome: !document.body.innerText.includes('Сравнить игроков')}) : 'NO-DIV';})()`), 'account=', store.account);
      await js(`document.querySelector('#clanMembers button[data-copy-nick="RivalOne"]').click()`);
      await sleep(800);
      console.log('[TEST] clanview copy=', await js(`(function(){var b=document.querySelector('#clanMembers button[data-copy-nick="RivalOne"]'); return b ? b.textContent : 'NO-BTN';})()`));
      await js(`document.querySelector('#clanMembers button[data-close-preview]').click()`);
      await sleep(600);
      console.log('[TEST] clanview preview-closed=', await js(`(function(){var m=document.getElementById('clanMembers'); return m ? !m.textContent.includes('Просмотр: RivalOne') : 'NO-DIV';})()`));
      await js(`(function(){var b=document.querySelector('#clanMembers button[data-close-clan]'); if(b) b.click(); return !!b;})()`);
      await sleep(600);
      console.log('[TEST] clanview list-closed=', await js(`(function(){var m=document.getElementById('clanMembers'); return m ? m.textContent.trim()==='' : 'NO-DIV';})()`));
      // Main screen: pick the account, then «Просмотр» from the clan list.
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, damageDealt: 900000, damageReceived: 800000, frags: 500, fragsPerBattle: 1 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      broadcast();
      await sleep(1200);
      // The main-screen clan search is on the Statistics tab in 2.2.0.
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      await js(`document.getElementById('inClanMain').value='TEST'; document.getElementById('btnSearchClanMain').click();`);
      await sleep(1200);
      await js(`document.querySelector('button[data-clan="5"]').click()`);
      await sleep(1200);
      await js(`document.querySelector('#mainClanMembers button[data-view-id="111"]').click()`);
      await sleep(1500);
      console.log('[TEST] clanview main=', await js(`JSON.stringify({cmpHasRival: (document.getElementById('cmpTable')||{textContent:''}).textContent.includes('RivalOne'), headerStillMe: document.body.innerText.includes('Me')})`), 'account=', store.account && store.account.nickname);
      console.log('[TEST] clanview errs=', await js(`JSON.stringify(window.__errs)`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_COLLAPSE) {
    // TEST ONLY (2.1.9): everything expandable closes back — update
    // banner ✕, compare ✕ Скрыть, duo results ✕, search results ✕,
    // session-tanks table hide/show.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      const careerJson = (id, nick, b, w, dmg) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, statistics: { all: { battles: b, wins: w, losses: b - w, damage_dealt: dmg, damage_received: dmg, frags: b, spotted: b, hits: b * 8, shots: b * 10, survived_battles: Math.round(b * 0.45), xp: b * 500 }, rating: { battles: 0, wins: 0 } } } } });
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }] });
        if (u.includes('/wotb/account/info/')) { const m = u.match(/account_id=(\d+)/); const id = m ? m[1] : ''; return careerJson(id, id === '111' ? 'RivalOne' : 'Me', 1000, 600, 1800000); }
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '111': [], '596244581': [{ tank_id: 1, all: { battles: 55, wins: 34, damage_dealt: 100000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, damageDealt: 900000, damageReceived: 800000, frags: 500, fragsPerBattle: 1 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      store.updateAvailable = { version: '9.9.9', releaseNotes: 'test', portable: false };
      broadcast();
      await sleep(1200);
      // Banner, search, compare and duo are on the Statistics tab in 2.2.0
      // (the main screen defaults to the Session tab).
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] collapse banner-shown=', await js(`!!document.getElementById('btnUpdDismiss')`));
      await js(`document.getElementById('btnUpdDismiss').click();`);
      await sleep(800);
      // The banner is gone; the version number may still show in the
      // update card below — the banner itself must be gone.
      console.log('[TEST] collapse banner-dismissed=', await js(`!document.getElementById('btnUpdDismiss')`));
      await js(`document.getElementById('inNickMain').value='RivalOne'; document.getElementById('btnSearchNickMain').click();`);
      await sleep(1200);
      console.log('[TEST] collapse search-shown=', await js(`!!document.getElementById('btnCloseMainSearch')`));
      await js(`document.getElementById('btnCloseMainSearch').click();`);
      await sleep(600);
      console.log('[TEST] collapse search-closed=', await js(`document.getElementById('mainSearchResults').textContent.trim()===''`));
      await js(`document.getElementById('inCmpNick').value='RivalOne'; document.getElementById('btnCmpSearch').click();`);
      await sleep(1200);
      console.log('[TEST] collapse cmp-results-shown=', await js(`!!document.getElementById('btnCloseCmpResults')`));
      await js(`document.getElementById('btnCloseCmpResults').click();`);
      await sleep(600);
      console.log('[TEST] collapse cmp-results-closed=', await js(`!document.getElementById('btnCloseCmpResults')`));
      await js(`document.getElementById('inCmpNick').value='RivalOne'; document.getElementById('btnCmpSearch').click();`);
      await sleep(1200);
      await js(`document.querySelector('#cmpResults button[data-cmp-id="111"]').click();`);
      await sleep(1500);
      console.log('[TEST] collapse cmp-table-shown=', await js(`!!document.getElementById('btnCmpClose')`));
      await js(`document.getElementById('btnCmpClose').click();`);
      await sleep(600);
      console.log('[TEST] collapse cmp-table-closed=', await js(`!document.getElementById('btnCmpClose')`));
      await js(`document.getElementById('inDuoNick').value='RivalOne'; document.getElementById('btnDuoSearch').click();`);
      await sleep(1200);
      console.log('[TEST] collapse duo-shown=', await js(`!!document.getElementById('btnDuoResultsClose')`));
      await js(`document.getElementById('btnDuoResultsClose').click();`);
      await sleep(600);
      console.log('[TEST] collapse duo-closed=', await js(`!document.getElementById('btnDuoResultsClose')`));
      store.tracking = { startedAt: new Date(Date.now() - 3600000).toISOString(), accountId: 596244581, nickname: 'Me', baseTotal: { battles: 100, wins: 60, damage: 180000 }, baseTanks: { '1': { battles: 50, wins: 30, damage: 90000 } }, meta: { '1': { name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '' } }, fieldsV2: true };
      trackingView = computeTrackingView({ '1': { battles: 55, wins: 34, damage: 100000 } }, { regularBattles: 108, wins: 66, damageDealt: 201000 });
      broadcast();
      await sleep(1200);
      await js(`document.getElementById('tabSession').click();`);
      await sleep(900);
      console.log('[TEST] collapse tanks-shown=', await js(`!!document.getElementById('btnHideSessionTanks')`));
      await js(`document.getElementById('btnHideSessionTanks').click();`);
      await sleep(800);
      console.log('[TEST] collapse tanks-hidden=', await js(`JSON.stringify({hideGone: !document.getElementById('btnHideSessionTanks'), showBtn: !!document.getElementById('btnShowSessionTanks')})`));
      await js(`document.getElementById('btnShowSessionTanks').click();`);
      await sleep(800);
      console.log('[TEST] collapse tanks-back=', await js(`!!document.getElementById('btnHideSessionTanks')`));
      console.log('[TEST] collapse errs=', await js(`JSON.stringify(window.__errs)`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_TANK_BADGES) {
    // TEST ONLY (2.2.0): nation flags + class SVG icons in tank lists
    // (top tanks here; tracking/vehicles/widget share tankCellHtml).
    // Flags are inline SVGs now — no emoji flags in the text.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, damageDealt: 900000, damageReceived: 800000, frags: 500, fragsPerBattle: 1 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      store.topTanks = [
        { tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', battles: 120, wins: 80, winrate: 66.67, avgDamage: 2100 },
        { tankId: 609, name: 'R. Otsu', nation: 'japan', tier: 5, type: 'lightTank', battles: 40, wins: 20, winrate: 50, avgDamage: 900 },
        { tankId: 18241, name: 'B-C Bourrasque', nation: 'france', tier: 8, type: 'mediumTank', battles: 60, wins: 33, winrate: 55, avgDamage: 1500 },
        { tankId: 13185, name: 'Vz. 55', nation: 'czech', tier: 10, type: 'AT-SPG', battles: 30, wins: 18, winrate: 60, avgDamage: 1900 }
      ];
      broadcast();
      await sleep(1200);
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] tankbadges top=', await js(`JSON.stringify({noEmojiFlags: !['\u{1F1F7}\u{1F1FA}','\u{1F1EF}\u{1F1F5}','\u{1F1EB}\u{1F1F7}','\u{1F1E8}\u{1F1FF}'].some(f=>document.body.innerText.includes(f)), svgs: document.querySelectorAll('.card svg').length, text: document.body.innerText.includes('СССР') && document.body.innerText.includes('ТТ') && document.body.innerText.includes('ПТ')})`));
      console.log('[TEST] tankbadges errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_ACHIEVEMENTS) {
    // TEST ONLY (2.1.9): medals/awards from stubbed WG responses —
    // encyclopedia meta + sections, earned counts + max series, the
    // 'achievments' typo spelling, and the honest API-error state.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const realFetch = fetchJson;
      const encJson = JSON.stringify({ status: 'ok', meta: {}, data: { medal_warrior: { achievement_id: 'medal_warrior', name: 'Воин', description: 'Уничтожить 5 танков за бой', condition: '', image: 'https://example.com/w.png', image_big: 'https://example.com/wb.png', section: 'battle', order: 2 }, medal_hero: { achievement_id: 'medal_hero', name: 'Герой', description: 'Победа в одиночку', condition: '', image: null, image_big: null, section: 'battle', order: 1 }, medal_scout: { achievement_id: 'medal_scout', name: 'Разведчик', description: 'Обнаружить 5 танков', condition: '', image: 'https://example.com/s.png', image_big: null, section: 'special', order: 1 } } });
      const infoJson = JSON.stringify({ status: 'ok', meta: {}, data: { achievement_sections: { battle: { name: 'Боевые', order: 1 }, special: { name: 'Особые', order: 2 } } } });
      const earnJson = (key) => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { [key]: { medal_warrior: '3', medal_hero: '1', medal_scout: '2' }, max_series: { medal_warrior: '5' } } } });
      const errJson = JSON.stringify({ status: 'error', error: { message: 'INVALID_APPLICATION_ID', code: 407, field: 'application_id', value: null } });
      let mode = 'ok';
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/encyclopedia/achievements/')) return encJson;
        if (u.includes('/wotb/encyclopedia/info/')) return infoJson;
        if (u.includes('/wotb/account/achievements/')) { if (mode === 'error') return errJson; return earnJson(mode === 'typo' ? 'achievments' : 'achievements'); }
        throw new Error('unexpected url in stub: ' + u);
      };
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, damageDealt: 900000, damageReceived: 800000, frags: 500, fragsPerBattle: 1 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      store.achievements = null; store.achMeta = null; store.achSections = null;
      const r1 = await loadAchievements(true);
      const a1 = store.achievements || {};
      console.log('[TEST] achievements ok=', JSON.stringify({ r: r1.ok, kinds: a1.kinds, total: a1.total, names: (a1.list || []).map((x) => x.name), series: (a1.list || []).find((x) => x.id === 'medal_warrior') || null, sections: a1.sections || null }));
      broadcast(); await sleep(1200);
      // Medals live on the Statistics tab in 2.2.0 (grid, «серия 5»).
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] achievements dom=', await js(`JSON.stringify({hasWarrior: document.body.innerText.includes('Воин'), hasX3: document.body.innerText.includes('×3'), hasSeries: document.body.innerText.includes('серия 5'), hasSection: [...document.querySelectorAll('.ach-sec')].map(e=>e.textContent).some(t=>t.includes('Боевые')), hasNote: document.body.innerText.includes('30/90/365 дней в публичном API отсутствует'), grid: !!document.querySelector('.ach-grid')})`));
      mode = 'error'; store.achievements = null;
      const r2 = await loadAchievements(true);
      console.log('[TEST] achievements error=', JSON.stringify({ r: r2.ok, err: (store.achievements || {}).error || null }));
      broadcast(); await sleep(1200);
      console.log('[TEST] achievements error-dom=', await js(`JSON.stringify({hasErr: document.body.innerText.includes('Не удалось загрузить награды')})`));
      mode = 'typo'; store.achievements = null;
      const r3 = await loadAchievements(true);
      console.log('[TEST] achievements typo=', JSON.stringify({ r: r3.ok, kinds: (store.achievements || {}).kinds || 0 }));
      console.log('[TEST] achievements errs=', await js(`JSON.stringify(window.__errs)`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_SETTINGS_TABS) {
    // TEST ONLY (2.1.9): settings tabs (appearance/widget/keys/other),
    // typed key survives tab switches, and compare/duo cards align.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, damageDealt: 900000, damageReceived: 800000, frags: 500, fragsPerBattle: 1 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 500, baseDamage: 900000, baseWins: 325, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      // 2.2.2: сброс зависшего состояния с диска — при активной парной
      // сессии форма поиска напарника (#inDuoNick) не рисуется, и
      // проверка выравнивания падала на null.getBoundingClientRect;
      // при периоде «Сессия» вкладка «Статистика» тоже показывает
      // сессию, а не сравнение. Тест проверяет именно форму поиска.
      store.duo = null; store.period = 'all';
      broadcast();
      await sleep(1200);
      // Compare/duo cards live on the Statistics tab in 2.2.0.
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] settabs align=', await js(`JSON.stringify((function(){var g=document.querySelector('.grid2.cmp-duo'); if(!g) return {grid:false}; var cards=g.querySelectorAll(':scope > div > .card'); var cmp=document.getElementById('inCmpNick'), duo=document.getElementById('inDuoNick'), cm=document.getElementById('cmpMsg'), dm=document.getElementById('duoMsg'); var rc=function(el){var r=el.getBoundingClientRect(); return {top:Math.round(r.top), bottom:Math.round(r.bottom), height:Math.round(r.height)};}; return {grid:true, cardHeights:[rc(cards[0]).height, rc(cards[1]).height], searchTops:[rc(cmp).top, rc(duo).top], msgBottoms:[rc(cm).bottom, rc(dm).bottom]};})())`));
      await js(`document.getElementById('btnSettings').click();`);
      await sleep(900);
      console.log('[TEST] settabs default=', await js(`JSON.stringify({tabs: [...document.querySelectorAll('#setModal [data-settab]')].map(b=>b.dataset.settab), themeVisible: !!document.querySelector('#setModal [data-theme-tile]') && document.getElementById('setPaneAppearance').style.display!=='none', widgetHidden: document.getElementById('setPaneWidget').style.display==='none', keysHidden: document.getElementById('setPaneKeys').style.display==='none', otherHidden: document.getElementById('setPaneOther').style.display==='none'})`));
      await js(`document.querySelector('#setModal [data-settab="widget"]').click();`);
      await sleep(600);
      console.log('[TEST] settabs widget=', await js(`JSON.stringify({widgetVisible: document.getElementById('setPaneWidget').style.display!=='none', appearanceHidden: document.getElementById('setPaneAppearance').style.display==='none', hasSize: !!document.getElementById('inWidgetSize')})`));
      await js(`document.querySelector('#setModal [data-settab="keys"]').click();`);
      await sleep(600);
      await js(`document.getElementById('inKeySet').value='TESTKEY123';`);
      await js(`document.querySelector('#setModal [data-settab="other"]').click();`);
      await sleep(600);
      console.log('[TEST] settabs other=', await js(`JSON.stringify({otherVisible: document.getElementById('setPaneOther').style.display!=='none', hasWhatsNew: !!document.getElementById('btnWhatsNew')})`));
      await js(`document.querySelector('#setModal [data-settab="keys"]').click();`);
      await sleep(600);
      console.log('[TEST] settabs keys-back=', await js(`JSON.stringify({keyKept: document.getElementById('inKeySet').value==='TESTKEY123', hasLic: !!document.getElementById('btnLicActivate') || !!document.getElementById('btnLicDeactivate')})`));
      console.log('[TEST] settabs errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_PNG_EXPORT) {
    // TEST ONLY (2.2.0): inline PNG export on the Statistics tab — 9
    // checkboxes, 3 themes, 4 backgrounds, live preview; exportPngCard
    // is async (bg images / tank icons load), so the canvas is checked
    // through an async IIFE (height by selection, background pixel by
    // theme). The download button is NOT clicked (native save dialog).
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, ratedWins: 4021, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53750000, baseWins: 18087, battles: 12, damage: 23400, wins: 8 };
      store.lastBattle = { id: 'b1', battles: 1, damage: 2400, win: true, at: new Date().toISOString() };
      store.topTanks = [{ tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', battles: 50, wins: 35, winrate: 70, avgDamage: 2200 }, { tankId: 609, name: 'R. Otsu', nation: 'japan', tier: 5, type: 'lightTank', battles: 40, wins: 20, winrate: 50, avgDamage: 900 }];
      store.snapshots = [{ date: dstr(40 * day), regularBattles: 29000, wins: 17955, damageDealt: 53400000, winrate: 61.9, avgDamage: 1841 }];
      store.achievements = { accountId: 596244581, list: [{ id: 'medal_warrior', name: 'Воин', description: '', condition: '', image: null, imageBig: null, section: 'battle', order: 1, count: 3, maxSeries: 5 }], total: 3, kinds: 1, sections: { battle: { name: 'Боевые', order: 1 } }, fetchedAt: Date.now(), error: null };
      // One session tank with no icon URL, so the export uses real
      // session tanks (not the example tanks with remote BlitzKit icons
      // that would hit the 5 s load timeout each in xvfb).
      trackingView = { startedAt: new Date().toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', image: '', imageLarge: '', battles: 12, wins: 8, winrate: 66.67, damage: 23400, avgDamage: 1950, stats: { battles: 12, wins: 8, damage: 23400 } }], total: { battles: 12, wins: 8, winrate: 66.67, damage: 23400, avgDamage: 1950, stats: { battles: 12, wins: 8, damage: 23400 } }, hasBattles: true, updatedAt: new Date().toISOString() };
      store.tracking = { startedAt: trackingView.startedAt, nickname: 'Me', baseTotal: { battles: 0, wins: 0, damage: 0 }, baseTanks: {} };
      store.lastSeenVersion = APP_VERSION;
      broadcast();
      await sleep(1200);
      // Экран входа -> главный экран: broadcast не переключает экран,
      // нужен load() (та же причина, что в тесте «Умного разбора»).
      await js(`load()`); await sleep(900);
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      await js(`document.getElementById('tabMain').click();`);
      await sleep(1500);
      console.log('[TEST] png picker=', await js(`JSON.stringify({boxes: [...document.querySelectorAll('input[data-png]')].map(b=>b.dataset.png), themes: [...document.querySelectorAll('#inPngTheme option')].map(o=>o.value), bgs: [...document.querySelectorAll('#inPngBg option')].map(o=>o.value), preview: !!document.querySelector('#pngPreview .png-preview'), download: !!document.getElementById('btnExportPng')})`));
      const allSel = `{winrate:true,battles:true,avgDamage:true,accuracy:true,survival:true,avgXp:true,session:true,sessionTanks:true,achievements:true}`;
      const oneSel = `{winrate:true,battles:false,avgDamage:false,accuracy:false,survival:false,avgXp:false,session:false,sessionTanks:false,achievements:false}`;
      console.log('[TEST] png full=', await js(`(async()=>{pngSel=${allSel}; pngTheme='dark'; pngBg='solid'; var cv=await drawPngCard(); var d=cv.getContext('2d').getImageData(719,20,1,1).data; return JSON.stringify({h:cv.height, w:cv.width, px:[d[0],d[1],d[2]], url:cv.toDataURL('image/png').slice(0,22)});})()`));
      console.log('[TEST] png winrate-only=', await js(`(async()=>{pngSel=${oneSel}; var cv=await drawPngCard(); return JSON.stringify({h:cv.height});})()`));
      console.log('[TEST] png light=', await js(`(async()=>{pngSel=${oneSel}; pngTheme='light'; var cv=await drawPngCard(); var d=cv.getContext('2d').getImageData(719,20,1,1).data; return JSON.stringify({h:cv.height, px:[d[0],d[1],d[2]]});})()`));
      console.log('[TEST] png battle=', await js(`(async()=>{pngSel=${oneSel}; pngTheme='battle'; var cv=await drawPngCard(); var d=cv.getContext('2d').getImageData(719,20,1,1).data; return JSON.stringify({h:cv.height, px:[d[0],d[1],d[2]]});})()`));
      await js(`(function(){var b=document.querySelector('input[data-png="achievements"]'); b.checked=false; b.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
      await sleep(1500);
      console.log('[TEST] png preview-updates=', await js(`JSON.stringify({preview: !!document.querySelector('#pngPreview .png-preview'), unchecked: !document.querySelector('input[data-png="achievements"]').checked})`));
      console.log('[TEST] png errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_AI_SESSION) {
    // TEST ONLY (2.1.9): session AI + enriched battle prompt. postJson is
    // stubbed (no real provider): the stub captures the prompt and
    // returns a canned OpenAI-format answer.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      const realPost = postJson;
      let captured = null;
      postJson = async (url, obj) => { captured = obj; return { status: 200, body: JSON.stringify({ choices: [{ message: { content: 'Сессия: 12 боёв, винрейт 66.67% — выше карьеры 61.95%. Сильные стороны: средний урон 1950 против 1841 в карьере. Слабые места: выживаемость 40%. Что делать: держать урон не ниже 1950, играть на ИС-7.' } }] }) }; };
      store.settings.aiProvider = 'pollinations'; store.settings.aiKey = ''; store.settings.aiEnabled = true;
      store.aiLastAt = null; aiLastRequestAt = 0;
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, ratedWins: 4021, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53750000, baseWins: 18087, battles: 12, damage: 23400, wins: 8 };
      store.lastBattle = { id: 'b1', battles: 1, damage: 2400, win: true, at: new Date().toISOString(), tank: 'ИС-7' };
      store.topTanks = [{ tankId: 7169, name: 'ИС-7', battles: 50, winrate: 70, type: 'heavyTank', avgDamage: 2200 }, { tankId: 3089, name: 'L.Tr.', battles: 5, winrate: 40, type: 'lightTank', avgDamage: 900 }];
      store.snapshots = [{ date: dstr(40 * day), regularBattles: 29000, wins: 17955, damageDealt: 53400000, winrate: 61.9, avgDamage: 1841 }];
      store.battleHistory = [{ at: new Date().toISOString(), battles: 1, damage: 2400, wins: 1 }, { at: new Date().toISOString(), battles: 1, damage: 1500, wins: 0 }];
      store.achievements = { accountId: 596244581, list: [{ id: 'm1', name: 'Воин', description: '', condition: '', image: null, imageBig: null, section: 'battle', order: 1, count: 3, maxSeries: 5 }], total: 3, kinds: 1, sections: {}, fetchedAt: Date.now(), error: null };
      store.lastSeenVersion = APP_VERSION;
      const r1 = await requestAiSessionAnalysis(true);
      const p1 = captured && captured.messages && captured.messages[1] ? captured.messages[1].content : '';
      console.log('[TEST] ai-session=', JSON.stringify({ ok: r1.ok, hasText: !!(store.aiSessionAnalysis && store.aiSessionAnalysis.text && store.aiSessionAnalysis.text.includes('1950')), promptHasSession: p1.includes('12'), promptHasTank: p1.includes('ИС-7'), promptHasDynamics: p1.includes('Динамика'), promptBansGeneric: p1.includes('Запрещены общие фразы') }));
      aiLastRequestAt = 0; store.aiLastAt = null;
      const r2 = await requestAiAnalysis('b1', true);
      const p2 = captured && captured.messages && captured.messages[1] ? captured.messages[1].content : '';
      console.log('[TEST] ai-battle-enriched=', JSON.stringify({ ok: r2.ok, promptHasTank: p2.includes('ИС-7'), promptHasDynamics: p2.includes('Динамика'), promptHasWorst: p2.includes('L.Tr.'), promptHasSession: p2.includes('Сессия') }));
      broadcast(); await sleep(1200);
      await js(`document.getElementById('tabSession').click();`);
      await sleep(900);
      // 2.2.0: the separate «Разбор сессии с ИИ» card is gone (web parity) —
      // the session tab keeps the battle analysis («Умный разбор после
      // боя» with «Разобрать последний бой»); the session-AI prompt in
      // the main process is unchanged and still tested above.
      console.log('[TEST] ai-session dom=', await js(`JSON.stringify({noSessionCard: !document.body.innerText.includes('Разбор сессии с ИИ'), battleAi: document.body.innerText.includes('Умный разбор после боя'), battleBtn: !!document.getElementById('btnAiAnalysis')})`));
      console.log('[TEST] ai-session errs=', await js(`JSON.stringify(window.__errs || [])`));
      postJson = realPost;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_WIDGET_HOVER) {
    // TEST ONLY (2.2.0): widget buttons hidden until strip hover
    // (opacity 0 -> 1, not display:none) and pinned while the gear
    // panel is open (.w-panel-open on the strip); stats coloured by the
    // same scales as the main stats — strip items + tanks-view rows.
    // :hover is driven by REAL input events (CDP Input.dispatchMouseEvent)
    // because synthetic DOM mouseover does not flip :hover in headless.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, ratedWins: 4021, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53750000, baseWins: 18087, battles: 12, damage: 23400, wins: 8 };
      // The widget reads S.sessionTanks = trackingView (computed), not the raw
      // store.tracking — seed both with the same rows.
      const trRows = [
        { tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', image: '', imageLarge: '', battles: 12, wins: 8, winrate: 66.67, damage: 23400, avgDamage: 1950, stats: { battles: 12, wins: 8, damage: 23400 } },
        { tankId: 609, name: 'R. Otsu', nation: 'japan', tier: 5, type: 'lightTank', image: '', imageLarge: '', battles: 3, wins: 1, winrate: 33.33, damage: 2700, avgDamage: 900, stats: { battles: 3, wins: 1, damage: 2700 } }
      ];
      const trTotal = { battles: 15, wins: 9, winrate: 60, damage: 26100, avgDamage: 1740, stats: { battles: 15, wins: 9, damage: 26100 } };
      trackingView = { startedAt: new Date().toISOString(), nickname: 'Me', rows: trRows, total: trTotal, hasBattles: true, updatedAt: new Date().toISOString() };
      store.tracking = { startedAt: trackingView.startedAt, nickname: 'Me', baseTotal: { battles: 0, wins: 0, damage: 0 }, baseTanks: {} };
      store.widgetView = 'tanks'; store.lastSeenVersion = APP_VERSION;
      // Deterministic period (a persisted period from an earlier test run
      // would change which numbers the main view shows).
      store.period = 'all'; store.snapshots = []; store.dailyBase = null;
      saveStore(); broadcast();
      setWidgetMode(true);
      await sleep(1500);
      console.log('[TEST] widget-hover winSize=', widgetWin ? widgetWin.getSize() : null, 'bodyH=', await wjs(`document.body.scrollHeight`), 'tanksRect=', await wjs(`JSON.stringify((function(){var el=document.querySelector('.w-tanks'); if(!el) return null; var r=el.getBoundingClientRect(); return {top:Math.round(r.top), bottom:Math.round(r.bottom)};})())`));
      const dbg = widgetWin.webContents.debugger;
      try { dbg.attach('1.3'); } catch (e) { /* already attached */ }
      const mouseMove = async (x, y) => { try { await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }); } catch (e) { return 'ERR:' + (e.message || e); } };
      const op = () => wjs(`getComputedStyle(document.querySelector('.w-btns')).opacity`);
      console.log('[TEST] widget-hover default=', await op());
      await mouseMove(100, 15);
      await sleep(300);
      console.log('[TEST] widget-hover over-strip=', await op());
      await mouseMove(100, 80);
      await sleep(300);
      console.log('[TEST] widget-hover over-tanks=', await op());
      await wjs(`document.getElementById('wGear').click();`);
      await sleep(900);
      console.log('[TEST] widget-hover pinned=', await wjs(`JSON.stringify({pinned: document.querySelector('.w-strip').classList.contains('w-panel-open'), op: getComputedStyle(document.querySelector('.w-btns')).opacity, panel: !!document.querySelector('.w-settings')})`));
      await mouseMove(100, 200);
      await sleep(300);
      console.log('[TEST] widget-hover pinned-away=', await op());
      await wjs(`document.getElementById('wSetClose').click();`);
      await sleep(900);
      console.log('[TEST] widget-hover closed=', await wjs(`JSON.stringify({pinned: document.querySelector('.w-strip').classList.contains('w-panel-open'), op: getComputedStyle(document.querySelector('.w-btns')).opacity})`));
      console.log('[TEST] widget-colors tanks=', await wjs(`JSON.stringify((function(){var rows=[...document.querySelectorAll('.w-tank-row .num')].map(e=>getComputedStyle(e).color); var tot=[...document.querySelectorAll('.w-strip .w-item .val')].map(e=>getComputedStyle(e).color); return {row1:rows.slice(0,3), row2:rows.slice(3,6), stripTotals:tot};})())`));
      store.widgetView = 'main'; saveStore(); broadcast();
      await sleep(1200);
      console.log('[TEST] widget-colors strip=', await wjs(`JSON.stringify((function(){var vals=[...document.querySelectorAll('.w-item .val')].map(e=>getComputedStyle(e).color); return {battles:vals[0], dmg:vals[1], winrate:vals[2]};})())`));
      try { dbg.detach(); } catch (e) { /* ignore */ }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_MASTERY) {
    // TEST ONLY (2.2.0): знаки классности (mark_of_mastery) from
    // tanks/stats — requested in the fields, carried into top tanks and
    // Vehicles rows, rendered as the real in-game icon (img.mastery-ic),
    // never as '★ Мастер' text; the «Техника» column is «Знак», not
    // «Класс»; the Сборная nation flag is an inline SVG, not a BlitzKit
    // circle webp.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const realFetch = fetchJson;
      let lastTanksUrl = '';
      fetchJson = async (url) => {
        const u = String(url); if (u.includes('/wotb/tanks/stats/')) lastTanksUrl = u;
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [
          { tank_id: 7169, mark_of_mastery: 4, all: { battles: 50, wins: 35, damage_dealt: 110000, losses: 15, damage_received: 90000, frags: 60, survived_battles: 25, win_and_survived: 20, shots: 400, hits: 340, xp: 40000, capture_points: 100, dropped_capture_points: 50, spotted: 60 } },
          { tank_id: 881, mark_of_mastery: 2, all: { battles: 40, wins: 20, damage_dealt: 36000, losses: 20, damage_received: 40000, frags: 30, survived_battles: 15, win_and_survived: 10, shots: 300, hits: 240, xp: 20000, capture_points: 40, dropped_capture_points: 20, spotted: 30 } },
          { tank_id: 3089, mark_of_mastery: 0, all: { battles: 5, wins: 2, damage_dealt: 4500, losses: 3, damage_received: 5000, frags: 5, survived_battles: 2, win_and_survived: 1, shots: 40, hits: 30, xp: 2000, capture_points: 5, dropped_capture_points: 2, spotted: 5 } },
          // 2.2.4: E 75 — в игре «Мастер», а tanks/stats даёт 0: знак
          // обязан прийти из второго источника (tanks/achievements).
          { tank_id: 9745, mark_of_mastery: 0, all: { battles: 60, wins: 38, damage_dealt: 120000, losses: 22, damage_received: 95000, frags: 70, survived_battles: 28, win_and_survived: 22, shots: 420, hits: 350, xp: 42000, capture_points: 110, dropped_capture_points: 55, spotted: 65 } }
        ] } });
        // 2.2.4: второй источник знаков — массив записей achievements.
        // E 75: markOfMastery 4 = Мастер (степень, не счётчик — см. 2.1.10.22).
        if (u.includes('/wotb/tanks/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [
          { tank_id: 9745, achievements: { markOfMastery: 4 } },
          { tank_id: 7169, achievements: { markOfMastery: 2 } }
        ] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.lastSeenVersion = APP_VERSION;
      const top = await fetchTopTanks(store.account, 'FAKEKEY');
      store.topTanks = top;
      console.log('[TEST] mastery top=', JSON.stringify({ urlHasField: lastTanksUrl.includes('mark_of_mastery'), tanks: top.map((t) => ({ name: t.name, nation: t.nation, mastery: t.mastery })) }));
      const fv = await fetchVehicles(true);
      console.log('[TEST] mastery vehicles=', JSON.stringify({ ok: fv.ok, rows: (vehiclesView && vehiclesView.rows || []).map((r) => ({ name: r.name, mastery: r.mastery })) }));
      broadcast(); await sleep(1200);
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] mastery dom top=', await js(`JSON.stringify({noMasterText: !document.body.innerText.includes('★ Мастер') && !document.body.innerText.includes('II класс'), masteryBadges: document.querySelectorAll('img.mastery-ic, span.mastery-tx').length, sbornaya: document.body.innerText.includes('Сборная'), flagSvg: nationFlagSvg('other').includes('<svg'), flagNoWebp: !tankSub({nation:'other', tier:7, type:'mediumTank'}).includes('.webp'), flagFallback: document.body.textContent.includes('\u{1F310}')})`));
      await js(`document.getElementById('tabVehicles').click();`);
      await sleep(900);
      console.log('[TEST] mastery dom veh=', await js(`JSON.stringify({hasZnakCol: [...document.querySelectorAll('th')].map(e=>e.textContent.trim()).includes('Знак'), noKlassCol: ![...document.querySelectorAll('th')].map(e=>e.textContent.trim()).includes('Класс'), noMasterText: !document.body.innerText.includes('★ Мастер') && !document.body.innerText.includes('II класс'), masteryBadges: document.querySelectorAll('img.mastery-ic, span.mastery-tx').length})`));
      console.log('[TEST] mastery errs=', await js(`JSON.stringify(window.__errs)`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_MASTERY2) {
    // TEST ONLY (2.2.4): второй источник знаков классности — все три
    // вида ответа /wotb/tanks/achievements/ (массив, объект по tank_id,
    // одиночный объект), строковые значения, неудача + повтор (пустая
    // карта НЕ кэшируется), кэш успешного ответа. Контроль: E 75 = Мастер.
    // Сценарий 7 (2.1.10.22): markOfMastery 1–4 — это СТЕПЕНЬ, а не
    // «есть знак = Мастер»: 1 обязан дать 1 (3-я степень), а не 4.
    setTimeout(async () => {
      const acc = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      const realFetch = fetchJson;
      const results = {};
      const statsBody = (markE75) => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [
        { tank_id: 9745, mark_of_mastery: markE75, all: { battles: 60, wins: 38, damage_dealt: 120000, losses: 22, damage_received: 95000, frags: 70, survived_battles: 28, win_and_survived: 22, shots: 420, hits: 350, xp: 42000, capture_points: 110, dropped_capture_points: 55, spotted: 65 } },
        { tank_id: 7169, mark_of_mastery: 3, all: { battles: 50, wins: 35, damage_dealt: 110000, losses: 15, damage_received: 90000, frags: 60, survived_battles: 25, win_and_survived: 20, shots: 400, hits: 340, xp: 40000, capture_points: 100, dropped_capture_points: 50, spotted: 60 } },
        { tank_id: 881, mark_of_mastery: 0, all: { battles: 40, wins: 20, damage_dealt: 36000, losses: 20, damage_received: 40000, frags: 30, survived_battles: 15, win_and_survived: 10, shots: 300, hits: 240, xp: 20000, capture_points: 40, dropped_capture_points: 20, spotted: 30 } },
        { tank_id: 3089, mark_of_mastery: 0, all: { battles: 5, wins: 2, damage_dealt: 4500, losses: 3, damage_received: 5000, frags: 5, survived_battles: 2, win_and_survived: 1, shots: 40, hits: 30, xp: 2000, capture_points: 5, dropped_capture_points: 2, spotted: 5 } }
      ] } });
      const encBody = JSON.stringify({ status: 'ok', meta: {}, data: {} });
      const runTop = async (achStub) => {
        tankMasteryCache = null;
        let achCalls = 0;
        fetchJson = async (url) => {
          const u = String(url);
          if (u.includes('/wotb/tanks/stats/')) return statsBody(0);
          if (u.includes('/wotb/tanks/achievements/')) { achCalls++; return achStub(achCalls); }
          if (u.includes('/wotb/encyclopedia/vehicles/')) return encBody;
          throw new Error('unexpected url in stub: ' + u);
        };
        const top = await fetchTopTanks(acc, 'FAKEKEY');
        const byId = {}; for (const t of top) byId[t.tankId] = t.mastery;
        return { e75: byId[9745], is7: byId[7169], ltr: byId[3089], t881: byId[881], achCalls };
      };
      // Сценарий 1: массив + строковое значение в achievements.
      results.array = await runTop(() => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [
        { tank_id: 9745, achievements: { markOfMastery: 4 } },
        { tank_id: 7169, achievements: { markOfMasteryIII: '1' } }
      ] } }));
      // Сценарий 2: объект по tank_id (у записей tank_id нет).
      results.byTankId = await runTop(() => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': {
        '9745': { achievements: { markOfMasteryI: 2 } },
        '7169': { achievements: { markOfMasteryII: 1 } }
      } } }));
      // Сценарий 3: одиночный объект-запись.
      results.single = await runTop(() => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { tank_id: 9745, achievements: { markOfMasteryII: 1 } } } }));
      // Сценарий 4: ошибка второго источника, затем повтор — пустая карта
      // не кэшируется: первый fetchTankStats даёт 0, второй — 4.
      // Сценарий 5: после успеха кэш работает — третий вызов achievements
      // вообще не дёргает (achCalls не растёт).
      tankMasteryCache = null;
      let achCalls = 0;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return statsBody(0);
        if (u.includes('/wotb/tanks/achievements/')) {
          achCalls++;
          if (achCalls === 1) throw new Error('network down');
          return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 9745, achievements: { markOfMastery: 4 } }] } });
        }
        if (u.includes('/wotb/encyclopedia/vehicles/')) return encBody;
        throw new Error('unexpected url in stub: ' + u);
      };
      const s1 = await fetchTankStats(acc, 'FAKEKEY');
      const s2 = await fetchTankStats(acc, 'FAKEKEY');
      const callsAfterS2 = achCalls;
      const s3 = await fetchTankStats(acc, 'FAKEKEY');
      results.errorRetry = { first: (s1[9745] || {}).mastery, second: (s2[9745] || {}).mastery, third: (s3[9745] || {}).mastery, achCallsAfterSecond: callsAfterS2, achCallsAfterThird: achCalls };
      // Сценарий 6: строковое mark_of_mastery в stats + строковый знак
      // в achievements — оба приводятся через Number().
      tankMasteryCache = null;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return statsBody('0');
        if (u.includes('/wotb/tanks/achievements/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 9745, achievements: { markOfMastery: '4' } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return encBody;
        throw new Error('unexpected url in stub: ' + u);
      };
      const s6 = await fetchTankStats(acc, 'FAKEKEY');
      results.stringValues = { e75: (s6[9745] || {}).mastery, isNumber: typeof (s6[9745] || {}).mastery };
      // Сценарий 7 (2.1.10.22): степени читаются напрямую, а не «> 0 → 4».
      // markOfMastery: 1 обязан дать 1 (3-я степень), 2 — 2 (максимум со
      // stats 3 у ИС-7 — 3), а счётчик получений Мастера 7 — 4.
      results.degrees = await runTop(() => JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [
        { tank_id: 9745, achievements: { markOfMastery: 1 } },
        { tank_id: 7169, achievements: { markOfMastery: 2 } },
        { tank_id: 3089, achievements: { markOfMastery: 1 } },
        { tank_id: 881, achievements: { markOfMastery: 7 } }
      ] } }));
      const pass = results.array.e75 === 4 && results.array.is7 === 3
        && results.byTankId.e75 === 3 && results.byTankId.is7 === 3
        && results.single.e75 === 2
        && results.errorRetry.first === 0 && results.errorRetry.second === 4 && results.errorRetry.third === 4
        && results.errorRetry.achCallsAfterSecond === 2 && results.errorRetry.achCallsAfterThird === 2
        && results.stringValues.e75 === 4 && results.stringValues.isNumber === 'number'
        && results.degrees.e75 === 1 && results.degrees.is7 === 3 && results.degrees.ltr === 1 && results.degrees.t881 === 4;
      console.log('[TEST] mastery2=', JSON.stringify({ pass, ...results }));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_ACH_ICONS) {
    // TEST ONLY (2.1.9): medal image normalization + onerror chain
    // (big -> small -> 🏅). No real WG call: medals are seeded directly.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const goodSvg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#ffd166"/></svg>');
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 100, regularBattles: 100, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 60, losses: 40, winrate: 60, avgDamage: 1500, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 150000, damageReceived: 100000, damageRatio: 1.5, frags: 100, fragsPerBattle: 1, recordDamage: 3000, recordFrags: 5, recordXp: 1500 };
      store.achievements = { accountId: 596244581, list: [
        { id: 'medal_warrior', name: 'Воин', description: 'Уничтожить 5 танков за бой', condition: '', image: goodSvg, imageBig: 'https://example.com/bad-big.png', section: 'battle', order: 1, count: 3, maxSeries: 5 },
        { id: 'medal_hero', name: 'Герой', description: '', condition: '', image: '//example.com/bad-small.png', imageBig: 'https://example.com/bad-big2.png', section: 'battle', order: 2, count: 1, maxSeries: null }
      ], total: 4, kinds: 2, sections: { battle: { name: 'Боевые', order: 1 } }, fetchedAt: Date.now(), error: null };
      store.lastSeenVersion = APP_VERSION;
      broadcast(); await sleep(2500);
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] ach-icons norm=', await js(`JSON.stringify({proto: achImgUrl('//x.com/a.png'), http: achImgUrl('http://x.com/a.png'), abs: achImgUrl('/icons/a.png'), rel: achImgUrl('icons/a.png'), nul: achImgUrl(null), https: achImgUrl('https://x.com/a.png')})`));
      console.log('[TEST] ach-icons dom=', await js(`JSON.stringify((function(){var body=document.getElementById('achBody'); if(!body) return {found:0}; var html=body.innerHTML; var imgs=[...body.querySelectorAll('img')].map(function(i){return (i.getAttribute('src')||'').slice(0,30);}); return {found:1, imgs:imgs, hasFallback: html.includes('🏅') || html.includes('★'), hasWarrior: body.textContent.includes('Воин'), hasDataUri: html.includes('data:image')};})())`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_OFFLINE_ASSETS) {
    // TEST ONLY (2.2.6): офлайн-ассеты — танки, медали, знаки, фоны,
    // комплектный averages.pb. Локальные файлы грузятся из asar без
    // сети; jointVictory/avenger — честная ★; фолбэк-цепочки работают.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const jparse = async (expr, fallback) => { const r = await js(expr); try { return JSON.parse(r); } catch (e) { return fallback; } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      try {
      // main-процесс: нормализация и фолбэки.
      out.main = {
        normWarrior: normalizeAchImage('http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png'),
        normCamper: normalizeAchImage('https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/camper.png'),
        fbCamper: ACH_IMG_FALLBACK['camper'] || null,
        fbMastery: ACH_IMG_FALLBACK['markOfMastery'] || null,
        fbJoint: ACH_IMG_FALLBACK['jointVictory'] || null,
        fbAvenger: ACH_IMG_FALLBACK['avenger'] || null,
        localMissing: localAchPath('wg', 'jointVictory.png'),
      };
      console.log('[TEST] offline main=', JSON.stringify(out.main));
      // averages: сбрасываем кэш и память — должен взяться bundled.
      averagesMem = null; store.averagesCache = null;
      const av = await loadAverages(false);
      out.averages = { from: av && av.from, tanks: av ? Object.keys(av.tanks || {}).length : 0 };
      console.log('[TEST] offline averages=', JSON.stringify(out.averages));
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 100, regularBattles: 100, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 60, losses: 40, winrate: 60, avgDamage: 1500, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 150000, damageReceived: 100000, damageRatio: 1.5, frags: 100, fragsPerBattle: 1, recordDamage: 3000, recordFrags: 5, recordXp: 1500 };
      store.topTanks = [
        { tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', battles: 50, wins: 35, winrate: 70, avgDamage: 2200, mastery: 4 },
        { tankId: 1, name: 'Т-34', nation: 'ussr', tier: 5, type: 'mediumTank', battles: 40, wins: 22, winrate: 55, avgDamage: 900, mastery: 3 },
        { tankId: 13185, name: 'Vz. 55', nation: 'czech', tier: 10, type: 'heavyTank', battles: 30, wins: 18, winrate: 60, avgDamage: 2000, mastery: 1 }
      ];
      store.achievements = { accountId: 596244581, list: [
        { id: 'warrior', name: 'Воин', description: '', condition: '', image: normalizeAchImage('http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png'), imageBig: normalizeAchImage('http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png'), fbImage: ACH_IMG_FALLBACK['warrior'], fbNetImage: null, section: 'battle', order: 1, count: 3, maxSeries: 5 },
        { id: 'camper', name: 'Снайпер', description: '', condition: '', image: normalizeAchImage('https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/camper.png'), imageBig: normalizeAchImage('https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/camper.png'), fbImage: ACH_IMG_FALLBACK['camper'], fbNetImage: null, section: 'battle', order: 2, count: 1, maxSeries: null },
        { id: 'jointVictory', name: 'Совместная победа', description: '', condition: '', image: null, imageBig: null, fbImage: null, fbNetImage: null, section: 'battle', order: 3, count: 2, maxSeries: null },
        { id: 'avenger', name: 'Мститель', description: '', condition: '', image: null, imageBig: null, fbImage: null, fbNetImage: null, section: 'battle', order: 4, count: 1, maxSeries: null }
      ], total: 7, kinds: 4, sections: { battle: { name: 'Боевые', order: 1 } }, fetchedAt: Date.now(), error: null };
      store.lastSeenVersion = APP_VERSION;
      broadcast(); await sleep(1500);
      // Свежий профиль: авто-модалка «Что нового» блокирует перерисовку
      // (interactiveUiOpen в renderer) — без её закрытия вид не
      // переключится с welcome на full и tabMain не появится. На
      // Windows-смоках профиль уже видел версию, модалки нет.
      out.modal = await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnClose2'); if(b){b.click(); return 'closed';} return 'no-modal';})()`);
      console.log('[TEST] offline modal=', out.modal);
      await sleep(1500);
      out.view = await jparse(`JSON.stringify({tabMain: !!document.getElementById('tabMain'), modal: !!document.querySelector('#wnModal .wn-overlay')})`, { tabMain: false, modal: null, err: true });
      console.log('[TEST] offline view=', JSON.stringify(out.view));
      await js(`document.getElementById('tabMain') && document.getElementById('tabMain').click();`);
      await sleep(2500);
      // Танки: локальные файлы грузятся из asar напрямую (tankImg после
      // минификации недоступен снаружи — mangle.toplevel, как и другие
      // топ-level функции; сам код приложения его видит) + картинки
      // в таблице уже rendered с локальными src.
      out.tanks = await jparse(`(async function(){
        var ids=[7169,1,13185];
        var out={paths:{}, loaded:{}, dom:{}};
        for (var k=0;k<ids.length;k++){ var id=ids[k]; var p='../assets/offline/tanks/big/'+id+'.webp'; out.paths[id]=p;
          out.loaded[id]=await new Promise(function(res){ var i=new Image(); i.onload=function(){res(i.naturalWidth>0 && (i.currentSrc||'').indexOf('assets/offline/tanks/big/'+id+'.webp')!==-1);}; i.onerror=function(){res(false);}; i.src=p; });
        }
        var domImgs=[...document.querySelectorAll('img[data-tid]')];
        domImgs.forEach(function(im){ var tid=im.getAttribute('data-tid'); if(!tid) return; out.dom[tid]={src:(im.currentSrc||'').split('/').slice(-2).join('/'), ok: im.complete && im.naturalWidth>0}; });
        return JSON.stringify(out); })()`, { paths: {}, loaded: {}, dom: {}, err: true });
      console.log('[TEST] offline tanks=', JSON.stringify(out.tanks));
      // Знаки классности: локальные иконки в таблице «Техника».
      out.mastery = await jparse(`JSON.stringify({icons: [...document.querySelectorAll('img.mastery-ic')].map(function(i){return (i.currentSrc||'').split('/').slice(-1)[0];}), loaded: [...document.querySelectorAll('img.mastery-ic')].map(function(i){return i.complete && i.naturalWidth>0;})})`, { icons: [], loaded: [], err: true });
      console.log('[TEST] offline mastery=', JSON.stringify(out.mastery));
      // Награды: воин — локальная картинка WG; снайпер — сеть 404, затем
      // локальная вики; совместная победа и мститель — честная ★.
      out.ach = await jparse(`JSON.stringify((function(){var b=document.getElementById('achBody'); if(!b) return {found:0};
        var items={};
        b.querySelectorAll('.ach-item').forEach(function(el){ var id=el.getAttribute('data-ach-id'); var img=el.querySelector('img'); items[id]= img ? {src:(img.currentSrc||'').split('/').slice(-2).join('/'), ok: img.complete && img.naturalWidth>0} : {star: el.textContent.indexOf('★')!==-1}; });
        return {found:1, items:items}; })())`, { found: 0, err: true });
      console.log('[TEST] offline ach=', JSON.stringify(out.ach));
      // Фоны: все 16 офлайн-тем применяются, CSS ссылается на локальный
      // файл, и сам файл 1920×1920 реально грузится из asar.
      const bgResults = {};
      for (const th of ['metal_plate','rusty_metal','green_metal_rust','corrugated_iron','rusty_corrugated_iron','metal_grate_rusty','brown_mud_02','burned_ground_01','dry_ground_rocks','rocky_terrain','asphalt_01','cracked_concrete','snow_02','sand_01','road_damaged','dark_rock']) {
        await js(`window.blitz.saveSettings({theme: '${th}'});`);
        await sleep(350);
        bgResults[th] = await js(`(async function(){ var p='../assets/offline/backgrounds/${th}_4k.jpg'; var ok=await new Promise(function(res){ var i=new Image(); i.onload=function(){res(i.naturalWidth===1920 && i.naturalHeight===1920);}; i.onerror=function(){res(false);}; i.src=p; }); return JSON.stringify({theme: document.body.dataset.theme, bgHasFile: getComputedStyle(document.body).backgroundImage.indexOf('assets/offline/backgrounds/${th}_4k.jpg') !== -1, img4096: ok}); })()`);
      }
      out.bgs = bgResults;
      console.log('[TEST] offline bgs=', JSON.stringify(bgResults));
      await js(`window.blitz.saveSettings({theme: 'battle'});`);
      await sleep(300);
      // Файл-отчёт: результаты пишутся и в файл (а не только в console.log),
      // чтобы их можно было забрать из упакованной сборки, где вывод
      // консоли не виден. 2.2.6: pure_funcs из minify-stage удалён (H-FIX),
      // console.log в прод-сборке больше не вырезается.
      } catch (e) { out.error = String((e && e.message) || e); }
      try { fs.writeFileSync(process.env.BLITZ_TEST_OFFLINE_OUT || '/tmp/blitz-offline-test.json', JSON.stringify(out, null, 2)); } catch (e) {}
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_TOP_BUTTON) {
    // TEST ONLY (2.2.0): floating «Наверх» button (#btnToTop) — hidden
    // at the top, shown after scrolling down, scrolls back to top;
    // hidden in widget.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.topTanks = [{ tankId: 7169, name: 'ИС-7', nation: 'ussr', tier: 10, type: 'heavyTank', battles: 50, wins: 35, winrate: 70, avgDamage: 2200, mastery: 4 }, { tankId: 2, name: 'Об. 268', nation: 'ussr', tier: 10, type: 'AT-SPG', battles: 40, wins: 22, winrate: 55, avgDamage: 1900, mastery: 3 }, { tankId: 3, name: 'Т-62А', nation: 'ussr', tier: 10, type: 'mediumTank', battles: 35, wins: 20, winrate: 57, avgDamage: 1750, mastery: 2 }, { tankId: 4, name: 'Маус', nation: 'germany', tier: 10, type: 'heavyTank', battles: 30, wins: 18, winrate: 60, avgDamage: 2000, mastery: 4 }, { tankId: 5, name: 'Т110Е5', nation: 'usa', tier: 10, type: 'heavyTank', battles: 28, wins: 15, winrate: 53, avgDamage: 1650, mastery: 1 }, { tankId: 6, name: 'Об. 140', nation: 'ussr', tier: 10, type: 'mediumTank', battles: 25, wins: 14, winrate: 56, avgDamage: 1700, mastery: 0 }, { tankId: 7, name: 'ИС-4', nation: 'ussr', tier: 10, type: 'heavyTank', battles: 22, wins: 12, winrate: 54, avgDamage: 1600, mastery: 2 }, { tankId: 8, name: 'Е 100', nation: 'germany', tier: 10, type: 'heavyTank', battles: 20, wins: 11, winrate: 55, avgDamage: 1550, mastery: 1 }, { tankId: 9, name: 'Т57', nation: 'usa', tier: 10, type: 'heavyTank', battles: 18, wins: 9, winrate: 50, avgDamage: 1500, mastery: 0 }, { tankId: 10, name: 'К-91', nation: 'ussr', tier: 10, type: 'mediumTank', battles: 15, wins: 8, winrate: 53, avgDamage: 1450, mastery: 0 }];
      store.achievements = { list: [{ id: 'medal_warrior', name: 'Воин', description: 'Уничтожить 5 танков за бой', section: 'battle', count: 3, maxSeries: 5, image: '' }, { id: 'medal_hero', name: 'Герой', description: '', section: 'battle', count: 1, maxSeries: null, image: '' }], total: 2, kinds: 2, sections: { battle: { name: 'Боевые', order: 1 } }, fetchedAt: Date.now() };
      store.lastSeenVersion = APP_VERSION;
      broadcast(); await sleep(1200);
      // The Statistics tab is the tall one (stats, dynamics, medals,
      // top tanks, export) — the Session tab is too short to scroll past 600.
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] topbtn init=', await js(`JSON.stringify({exists: !!document.getElementById('btnToTop'), shown: document.getElementById('btnToTop').classList.contains('show'), scrollY: Math.round(window.scrollY)})`));
      await js(`window.scrollTo(0, 1500);`);
      await sleep(500);
      console.log('[TEST] topbtn scrolled=', await js(`JSON.stringify({shown: document.getElementById('btnToTop').classList.contains('show'), scrollY: Math.round(window.scrollY)})`));
      await js(`document.getElementById('btnToTop').click();`);
      await sleep(1500);
      console.log('[TEST] topbtn back=', await js(`JSON.stringify({shown: document.getElementById('btnToTop').classList.contains('show'), scrollY: Math.round(window.scrollY)})`));
      setWidgetMode(true);
      await sleep(1200);
      console.log('[TEST] topbtn widget=', await wjs(`JSON.stringify({exists: !!document.getElementById('btnToTop')})`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_SELECT_DASHES) {
    // TEST ONLY (2.1.9): a stale mode='rated' + period='session' must not
    // make a newly selected player show dashes — selectAccount resets
    // mode to 'regular' and period to 'all'; and when account/info with
    // the fields filter returns an account WITHOUT statistics.all, one
    // retry without the fields filter must load the full career.
    setTimeout(async () => {
      const realFetch = fetchJson;
      let calls = 0;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/info/')) {
          calls++;
          if (u.includes('fields=') && calls === 1) return JSON.stringify({ status: 'ok', meta: {}, data: { '12345': { account_id: 12345, nickname: '_ALove_' } } });
          return JSON.stringify({ status: 'ok', meta: {}, data: { '12345': { account_id: 12345, nickname: '_ALove_', updated_at: 1765200000, statistics: { all: { battles: 55789, wins: 30000, losses: 25789, damage_dealt: 100000000, damage_received: 60000000, frags: 55000, spotted: 60000, hits: 400000, shots: 480000, survived_battles: 25000, xp: 40000000 }, rating: { battles: 100, wins: 60, losses: 40, damage_dealt: 180000, mm_rating: 0 } } } } });
        }
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '12345': [] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: {} });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.mode = 'rated'; store.period = 'session'; store.settings.apiKey = 'FAKEKEY';
      const res = await selectAccount(12345, '_ALove_', 'eu');
      const c = store.career;
      console.log('[TEST] select-dashes ok=', res && res.ok, 'mode=', store.mode, 'period=', store.period, 'accountInfoCalls=', calls, 'battles=', c && c.regularBattles, 'wins=', c && c.wins, 'dmg=', c && c.damageDealt, 'winrate=', c && c.winrate, 'avgDmg=', c && c.avgDamage);
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_VEHICLES_ERR) {
    // TEST ONLY (2.1.8): fetchVehicles success (all-shape) and failure
    // (tanks/stats throws) — the failure must land in vehiclesError, not
    // in an eternal loading state.
    setTimeout(async () => {
      const realFetch = fetchJson;
      const mode = process.env.BLITZ_TEST_VEHICLES_ERR;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) {
          if (mode === 'error') throw new Error('socket hang up');
          return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: 55, wins: 34, damage_dealt: 100000, shots: 440, hits: 352, frags: 66, survived_battles: 28, xp: 27500 } }] } });
        }
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { preview: 'http://x/is7.png', normal: '' } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      vehiclesView = null; vehiclesError = null;
      const r = await fetchVehicles(true);
      console.log('[TEST] vehicles mode=' + mode, 'result=', JSON.stringify({ ok: r.ok, rows: r.view ? r.view.rows.length : 0 }), 'vehiclesError=', JSON.stringify(vehiclesError));
      fetchJson = realFetch;
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_DYNAMICS) {
    // TEST ONLY (2.1.8): seed snapshots 40/100/400 days ago and check the
    // delta math: 30d and 90d available, 365d available from the 400d
    // snapshot; a fresh account (no snapshots) reports no periods.
    setTimeout(() => {
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      store.career = { regularBattles: 29216, wins: 18097, winrate: 61.94, avgDamage: 1840, damageDealt: 53780000 };
      store.snapshots = [
        { date: dstr(400 * day), regularBattles: 28000, wins: 17200, damageDealt: 51000000, winrate: 61.43, avgDamage: 1821 },
        { date: dstr(100 * day), regularBattles: 29000, wins: 17900, damageDealt: 53300000, winrate: 61.72, avgDamage: 1838 },
        { date: dstr(40 * day), regularBattles: 29100, wins: 18000, damageDealt: 53550000, winrate: 61.86, avgDamage: 1840 }
      ];
      console.log('[TEST] dynamics=', JSON.stringify(computeDynamics()));
      store.snapshots = [];
      console.log('[TEST] dynamics-empty=', JSON.stringify(computeDynamics()));
      // 2.2.6 (regression): snapshot HIGHER than career (stale snapshot /
      // WG-side correction) must never yield negative battles or a fake
      // winrate (negative/negative = plausible-looking but wrong).
      store.snapshots = [
        { date: dstr(30 * day), regularBattles: 29300, wins: 18200, damageDealt: 54000000, winrate: 62.12, avgDamage: 1843 }
      ];
      console.log('[TEST] dynamics-stale-snapshot=', JSON.stringify(computeDynamics()));
      // 2.2.6 (regression): history chart must clamp a day whose wins
      // fell or exceed battles (stale snapshot) — no negative or 200%
      // daily winrate, no negative daily damage.
      store.snapshots = [
        { date: dstr(2 * day), regularBattles: 29100, wins: 18000, damageDealt: 53550000, winrate: 61.86, avgDamage: 1840 },
        { date: dstr(1 * day), regularBattles: 29200, wins: 17950, damageDealt: 53500000, winrate: 61.47, avgDamage: 1836 }
      ];
      console.log('[TEST] history-wins-fell=', JSON.stringify(historyChartData()));
      store.snapshots = [
        { date: dstr(2 * day), regularBattles: 29100, wins: 18000, damageDealt: 53550000, winrate: 61.86, avgDamage: 1840 },
        { date: dstr(1 * day), regularBattles: 29150, wins: 18100, damageDealt: 53700000, winrate: 62.03, avgDamage: 1843 }
      ];
      console.log('[TEST] history-wins-over-battles=', JSON.stringify(historyChartData()));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_REVOKED) {
    // TEST ONLY (2.1.8): isKeyRevoked against BLITZ_TEST_REVOKED_URL
    // (local server run by the test script). Key under test is passed as
    // BLITZ_TEST_REVOKED_KEY (default: a dummy key).
    setTimeout(async () => {
      const key = process.env.BLITZ_TEST_REVOKED_KEY || 'AAAA-BBBB-CCCC-DDDD';
      const r = await isKeyRevoked(key);
      console.log('[TEST] revoked url=', process.env.BLITZ_TEST_REVOKED_URL || REVOKED_KEYS_URL, 'key=', key, 'result=', JSON.stringify(r));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_AI) {
    // TEST ONLY (2.1.8): requestAiAnalysis against BLITZ_TEST_AI_URL
    // (local server run by the test script; path /openai -> success JSON,
    // /openai402 -> HTTP 402). No real provider is called.
    setTimeout(async () => {
      store.lastBattle = { id: 4242, at: new Date().toISOString(), battles: 1, damage: 2500, totalDamage: 2500, win: true, wins: 1, record: false, tank: 'ИС-7' };
      store.career = { avgDamage: 1840, winrate: 61.94, survival: 45.05, hitRate: 83.86 };
      store.settings.aiProvider = 'pollinations'; store.settings.aiKey = ''; store.settings.aiEnabled = true;
      store.aiLastAt = null; aiLastRequestAt = 0;
      process.env.BLITZ_TEST_AI_URL = (process.env.BLITZ_TEST_AI_URL || 'http://127.0.0.1:18777') + '/openai';
      const r1 = await requestAiAnalysis(4242, true);
      console.log('[TEST] ai success=', JSON.stringify(r1), 'analysis=', JSON.stringify(store.aiAnalysis));
      store.aiAnalysis = null; aiLastRequestAt = 0; store.aiLastAt = null;
      process.env.BLITZ_TEST_AI_URL = (process.env.BLITZ_TEST_AI_URL || 'http://127.0.0.1:18777/openai').replace('/openai', '/openai402');
      const r2 = await requestAiAnalysis(4242, true);
      console.log('[TEST] ai 402=', JSON.stringify(r2), 'error=', JSON.stringify(store.aiAnalysisError));
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_WIDGET218) {
    // TEST ONLY (2.2.0): widget sizes + opacity. Cycles compact/medium/
    // wide, checks window width; opacity is the strip's rgba background
    // (the window itself stays opaque, digits never fade), verified
    // from the body's computed background + persistence in store.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      setWidgetMode(true);
      await sleep(1200);
      for (const sz of ['compact', 'medium', 'wide']) {
        store.settings.widgetSize = sz; applyWidgetSettings();
        await sleep(700);
        console.log('[TEST] widget size=' + sz, 'bounds=', widgetWin ? widgetWin.getSize() : null, 'windowOpacity=', widgetWin ? widgetWin.getOpacity() : null);
      }
      store.settings.widgetOpacity = 0.7; applyWidgetSettings(); broadcast();
      await sleep(1200);
      const bg = widgetWin ? await widgetWin.webContents.executeJavaScript(`getComputedStyle(document.body).backgroundColor`) : null;
      console.log('[TEST] widget opacity=0.7 ->', 'windowOpacity=', widgetWin ? widgetWin.getOpacity() : null, 'bodyBg=', bg, 'stored=', JSON.stringify({ size: store.settings.widgetSize, opacity: store.settings.widgetOpacity }));
      saveStore();
      const saved = JSON.parse(require('fs').readFileSync(storePath, 'utf8'));
      console.log('[TEST] widget persisted=', JSON.stringify({ size: saved.settings.widgetSize, opacity: saved.settings.widgetOpacity }));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_WIDGET_GEAR) {
    // TEST ONLY (2.2.0): gear mini-panel in the widget itself (.w-settings).
    // Opens the panel from the gear button, changes size/opacity/view from
    // the panel, checks they apply live and persist to disk, then closes
    // the panel. The panel stays open after each change.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      setWidgetMode(true);
      await sleep(1500);
      console.log('[TEST] gear before=', await js(`(!!document.getElementById('wGear')) + '/' + (!!document.querySelector('.w-settings'))`));
      await js(`document.getElementById('wGear').click()`);
      await sleep(900);
      console.log('[TEST] gear panel open=', await js(`!!document.querySelector('.w-settings')`), 'height=', widgetWin ? widgetWin.getSize() : null);
      await js(`document.querySelector('#wSetSizes [data-size="wide"]').click()`);
      await sleep(900);
      console.log('[TEST] gear size wide ->', widgetWin ? widgetWin.getSize() : null, 'stored=', store.settings.widgetSize, 'panel still open=', await js(`!!document.querySelector('.w-settings')`));
      await js(`const s=document.getElementById('wSetOpacity'); s.value=70; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true}));`);
      await sleep(900);
      console.log('[TEST] gear opacity 70 -> bodyBg=', await js(`getComputedStyle(document.body).backgroundColor`), 'stored=', store.settings.widgetOpacity);
      await js(`const s2=document.getElementById('wSetStatsOpacity'); s2.value=80; s2.dispatchEvent(new Event('input',{bubbles:true})); s2.dispatchEvent(new Event('change',{bubbles:true}));`);
      await sleep(900);
      console.log('[TEST] gear stats opacity 80 -> itemOp=', await js(`getComputedStyle(document.querySelector('.w-strip .w-item')||document.body).opacity`), 'stored=', store.settings.widgetStatsOpacity);
      await js(`document.querySelector('#wSetViews [data-view="session"]').click()`);
      await sleep(900);
      console.log('[TEST] gear view session -> stored=', store.widgetView);
      await js(`document.getElementById('wSetClose').click()`);
      await sleep(900);
      console.log('[TEST] gear panel closed=', await js(`!!document.querySelector('.w-settings')`), 'height=', widgetWin ? widgetWin.getSize() : null);
      saveStore();
      const saved = JSON.parse(require('fs').readFileSync(storePath, 'utf8'));
      console.log('[TEST] gear persisted=', JSON.stringify({ size: saved.settings.widgetSize, opacity: saved.settings.widgetOpacity, statsOpacity: saved.settings.widgetStatsOpacity, view: saved.widgetView }));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_WEB_PARITY) {
    // TEST ONLY (2.1.9): web-parity items, verified in the .exe itself
    // (not by analogy with the web version): clan «Игроки» opens the
    // roster (DOM-level), changing the WG key drops the previous account,
    // «Что нового» is on the main screen, top tanks carry nation/class and
    // survive an encyclopedia failure, search history keeps 5 nicknames.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      const careerJson = (id, nick, b, w, dmg) => JSON.stringify({ status: 'ok', meta: {}, data: { [id]: { nickname: nick, statistics: { all: { battles: b, wins: w, losses: b - w, damage_dealt: dmg, damage_received: dmg, frags: b, spotted: b, hits: b * 8, shots: b * 10, survived_battles: Math.round(b * 0.45), xp: b * 500 }, rating: { battles: 0, wins: 0 } } } } });
      let encyFail = false;
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/account/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ account_id: 111, nickname: 'RivalOne' }] });
        if (u.includes('/wotb/clans/list/')) return JSON.stringify({ status: 'ok', meta: {}, data: [{ clan_id: 5, name: 'Test Clan', tag: 'TEST', members_count: 2 }] });
        if (u.includes('/wotb/clans/info/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '5': { members: { '1': { account_id: 111, account_name: 'RivalOne', role: 'commander' }, '2': { account_id: 112, account_name: 'RivalTwo', role: 'private' } } } } });
        if (u.includes('/wotb/account/info/')) { const m = u.match(/account_id=(\d+)/); const id = m ? m[1] : ''; return careerJson(id, id === '111' ? 'RivalOne' : 'Me', 1000, 600, 1800000); }
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '111': [{ tank_id: 1, all: { battles: 500, wins: 300, damage_dealt: 900000 } }, { tank_id: 2, all: { battles: 200, wins: 90, damage_dealt: 300000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) {
          if (encyFail) throw new Error('encyclopedia down');
          return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { preview: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="#ff7a1a"/></svg>'), normal: '' } }, '2': { tank_id: 2, name: 'Об. 268', tier: 10, nation: 'ussr', type: 'AT-SPG', images: { preview: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="#ff7a1a"/></svg>'), normal: '' } } } });
        }
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = null; store.career = null; store.topTanks = []; topTanksAttempted = false; topTanksError = null;
      store.settings.apiKey = 'FAKEKEY'; store.recentNicks = [];
      saveStore(); broadcast();
      await sleep(1200);
      await js(`document.getElementById('inClan').value='TEST'; document.getElementById('btnSearchClan').click();`);
      await sleep(1200);
      console.log('[TEST] parity clan found=', await js(`document.body.innerText.includes('Test Clan')`));
      await js(`document.querySelector('button[data-clan="5"]').click()`);
      await sleep(1200);
      console.log('[TEST] parity clan members=', await js(`(function(){var m=document.getElementById('clanMembers'); return m ? m.textContent.replace(/\s+/g,' ').slice(0,200) : 'NO-DIV';})()`), 'errs=', await js(`JSON.stringify(window.__errs||[])`));
      await js(`document.querySelector('#clanMembers button[data-id="111"]').click()`);
      await sleep(1500);
      console.log('[TEST] parity clan pick account=', JSON.stringify(store.account), 'recentNicks=', JSON.stringify(store.recentNicks));
      // Main screen defaults to the Session tab in 2.2.0 — the
      // «Что нового» button and top tanks live on the Statistics tab.
      await js(`document.getElementById('tabMain').click();`);
      await sleep(900);
      console.log('[TEST] parity whatsnew main btn=', await js(`!!document.getElementById('btnWhatsNewMain')`));
      await js(`document.getElementById('btnWhatsNewMain').click()`);
      await sleep(800);
      console.log('[TEST] parity whatsnew modal=', await js(`!!document.querySelector('.wn-modal')`));
      await js(`(function(){var b=document.getElementById('btnWnClose2'); if(b) b.click();})()`);
      await sleep(500);
      console.log('[TEST] parity topTanks=', JSON.stringify(store.topTanks));
      console.log('[TEST] parity topTanks row=', await js(`(function(){var el=document.body.innerText; return {ussr: el.includes('СССР'), tt: el.includes('ТТ'), pt: el.includes('ПТ'), is7: el.includes('ИС-7')};})()`));
      encyFail = true;
      const top2 = await fetchTopTanks({ account_id: 111, region: 'eu' }, 'FAKEKEY');
      console.log('[TEST] parity topTanks encyFail=', JSON.stringify(top2));
      await js(`window.blitz.saveSettings({apiKey:'OTHERKEY'})`);
      await sleep(800);
      console.log('[TEST] parity key change account=', JSON.stringify(store.account), 'career=', JSON.stringify(store.career), 'onWelcome=', await js(`!!document.getElementById('btnSearchNick')`));
      for (const n of ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']) recordRecentNick(n);
      saveStore(); broadcast();
      await sleep(800);
      console.log('[TEST] parity recentNicks=', JSON.stringify(store.recentNicks), 'chips=', await js(`Array.from(document.querySelectorAll('[data-recent]')).map(b=>b.dataset.recent).join(',')`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_WIDGET_TANKS) {
    // TEST ONLY (2.2.0): widget view «Сессия по танкам». Tracking starts
    // against stubbed WG responses, a few mock battles happen, the widget
    // is switched to the tanks view — rows must show icon, name, nation,
    // class, battles, winrate and damage, plus session totals in the strip.
    // No tracking yet: the view honestly shows «Ожидание боёв...».
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      let tankBattles = { 1: 100, 2: 50 };
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: tankBattles[1], wins: 60, damage_dealt: 180000 } }, { tank_id: 2, all: { battles: tankBattles[2], wins: 20, damage_dealt: 75000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { preview: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="#ff7a1a"/></svg>'), normal: '' } }, '2': { tank_id: 2, name: 'Об. 268', tier: 10, nation: 'ussr', type: 'AT-SPG', images: { preview: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="#ff7a1a"/></svg>'), normal: '' } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 1000, wins: 600, damageDealt: 1800000, totalBattles: 1000 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 1000, baseDamage: 1800000, baseWins: 600, battles: 0, damage: 0, wins: 0 };
      store.tracking = null; trackingView = null;
      store.tankMeta = {}; // fresh icon cache — a stale cache from an
      // earlier run would serve the previous stub's icon URLs
      // 2.2.2: вид «Сессия по танкам» по умолчанию выключен галочкой
      // «Показывать текущий танк» — без неё виджет падает на «Основной»
      // и строк нет вовсе. Тест проверяет именно этот вид — включаем.
      store.settings.widgetShowTank = true;
      store.widgetView = 'tanks'; saveStore(); broadcast();
      setWidgetMode(true);
      await sleep(1500);
      console.log('[TEST] tanks no-tracking=', await wjs(`document.body.innerText.includes('Ожидание боёв...')`), 'no start btn=', await wjs(`!document.getElementById('wStartTracking')`));
      await startTracking();
      await sleep(1200);
      console.log('[TEST] tanks waiting=', await wjs(`document.body.innerText.includes('Ожидание боёв...')`));
      tankBattles = { 1: 105, 2: 52 };
      await refreshTracking(true);
      await sleep(1200);
      console.log('[TEST] tanks rows=', await wjs(`document.querySelectorAll('.w-tank-row').length`), 'icons=', await wjs(`Array.from(document.querySelectorAll('.w-tank-row img')).map(i=>i.getAttribute('src')||'').join(',')`));
      console.log('[TEST] tanks text=', await wjs(`(function(){var t=document.body.innerText.toLowerCase(); return {is7:t.includes('ис-7'), ussr:t.includes('ссср'), tt:t.includes('тт'), pt:t.includes('пт'), stripTotals:t.includes('бои сессии'), b5:t.includes('5 боёв')};})()`));
      await wjs(`document.getElementById('wGear').click()`);
      await sleep(900);
      console.log('[TEST] tanks gear option=', await wjs(`!!document.querySelector('#wSetViews [data-view="tanks"]')`));
      await sleep(800);
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_SESSION_RESET) {
    // TEST ONLY (2.1.9): «Сбросить сессию» in the full app and in the
    // widget (session view). One click must NOT reset (confirm guard);
    // two clicks zero the session counters, battle history, last battle
    // and the session tanks (tracking re-baselines).
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      let tankBattles = { 1: 100 };
      fetchJson = async (url) => {
        const u = String(url);
        if (u.includes('/wotb/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 1, all: { battles: tankBattles[1], wins: 60, damage_dealt: 180000 } }] } });
        if (u.includes('/wotb/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '1': { tank_id: 1, name: 'ИС-7', tier: 10, nation: 'ussr', type: 'heavyTank', images: { preview: 'http://x/is7.png', normal: '' } } } });
        throw new Error('unexpected url in stub: ' + u);
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 1000, wins: 600, damageDealt: 1800000, totalBattles: 1000, avgDamage: 1800 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 995, baseDamage: 1791000, baseWins: 597, battles: 5, damage: 9000, wins: 3 };
      store.sessionBattles = [{ at: new Date().toISOString(), damage: 2000, win: true, tank: 'ИС-7' }];
      store.battleHistory = [{ at: new Date().toISOString(), battles: 1, damage: 2000, wins: 1, source: 'manual', tank: 'ИС-7' }];
      store.lastBattle = { id: 1, at: new Date().toISOString(), battles: 1, damage: 2000, win: true };
      store.tracking = null; trackingView = null;
      saveStore(); broadcast();
      const r0 = await startTracking();
      tankBattles = { 1: 105 };
      await refreshTracking(true);
      console.log('[TEST] reset setup tracking=', r0.ok, 'rows=', (trackingView && trackingView.rows.length) || 0, 'sessionBattles=', store.sessionBattles.length);
      await sleep(1200);
      console.log('[TEST] reset btn present=', await js(`!!document.getElementById('btnResetSession')`));
      await js(`document.getElementById('btnResetSession').click()`);
      await sleep(600);
      console.log('[TEST] reset one click armed=', await js(`(function(){var b=document.getElementById('btnResetSession'); return b && b.textContent;})()`), 'session still=', store.session.battles);
      await js(`document.getElementById('btnResetSession').click()`);
      await sleep(1500);
      console.log('[TEST] reset after confirm session=', JSON.stringify(store.session), 'history=', store.battleHistory.length, 'lastBattle=', JSON.stringify(store.lastBattle), 'tracking rows=', (trackingView && trackingView.rows.length) || 0, 'card=', await js(`document.body.innerText.includes('Боёв в сессии: 0')`));
      // Widget phase: seed a fresh mini-session, reset from the widget.
      store.session = { startedAt: new Date().toISOString(), baseBattles: 1000, baseDamage: 1800000, baseWins: 600, battles: 2, damage: 3600, wins: 1 };
      store.widgetView = 'session'; saveStore(); broadcast();
      setWidgetMode(true);
      await sleep(2500);
      console.log('[TEST] reset widget btn=', await wjs(`!!document.getElementById('wResetSes')`), 'strip=', await wjs(`(function(){var st=document.querySelector('.w-strip'); return st ? st.getAttribute('title') : 'NO-STRIP';})()`), 'waiting=', await wjs(`document.body.innerText.toLowerCase().includes('бои сессии')`));
      await wjs(`document.getElementById('wResetSes').click()`);
      await sleep(500);
      console.log('[TEST] reset widget one click session still=', store.session.battles);
      await wjs(`document.getElementById('wResetSes').click()`);
      await sleep(1500);
      console.log('[TEST] reset widget after confirm session=', JSON.stringify(store.session), 'waiting=', await wjs(`document.body.innerText.includes('Ожидание боёв...')`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_REFRESH_CLOCK) {
    // TEST ONLY (2.1.9): the update time must move on every check, never
    // freeze. Two forced refreshes against stubbed WG responses — the
    // stored lastFetchAt must advance, and the header must show the new
    // «проверено» time.
    setTimeout(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const realFetch = fetchJson;
      let n = 0;
      fetchJson = async (url) => {
        n++;
        return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': { nickname: 'Me', statistics: { all: { battles: 1000 + n, wins: 600, losses: 400 + n, damage_dealt: 1800000 + n * 1800, damage_received: 1200000, frags: 1000, spotted: 1000, hits: 8000, shots: 10000, survived_battles: 450, xp: 500000 }, rating: { battles: 0, wins: 0 } } } } });
      };
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.settings.apiKey = 'FAKEKEY';
      store.career = { regularBattles: 1000, wins: 600, damageDealt: 1800000, totalBattles: 1000, avgDamage: 1800 };
      saveStore(); broadcast();
      const r1 = await refreshStats(true);
      const t1 = store.lastFetchAt;
      await sleep(1300);
      const r2 = await refreshStats(true);
      const t2 = store.lastFetchAt;
      await sleep(800);
      console.log('[TEST] refresh clock r1=', JSON.stringify(r1), 't1=', t1, 'r2=', JSON.stringify(r2), 't2=', t2, 'advanced=', !!(t1 && t2 && t2 > t1), 'careerBattles=', store.career && store.career.regularBattles);
      console.log('[TEST] refresh clock header=', await js(`(function(){var els=Array.from(document.querySelectorAll('.sub')); var el=els.find(e=>e.textContent.includes('проверено')); return el ? el.textContent : 'NO-SUB';})()`));
      fetchJson = realFetch;
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_1_11) {
    // TEST ONLY (2.1.11): the explicit-install path, no network, no real
    // spawn, no quit. A fake installer file is placed in a temp dir and
    // the resolver is pointed at it via BLITZ_TEST_INSTALLER_PATH; the
    // dry run must find it, verify its sha512/size, log every step to
    // updater.log and report launched=true without spawning or quitting.
    // Also asserts differential download is OFF.
    setTimeout(async () => {
      try {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-211-test-'));
        const fakeInstaller = path.join(tmpDir, 'BlitzStats-Setup-9.9.9.exe');
        // 2 MB fake file: verifyInstallerFile rejects files < 1 MB, like a
        // real installer (91 MB) would never be that small.
        const fakeBytes = Buffer.alloc(2 * 1024 * 1024, 0);
        Buffer.from('FAKE-NSIS-INSTALLER-BYTES-2.1.11-test').copy(fakeBytes);
        fs.writeFileSync(fakeInstaller, fakeBytes);
        const sha = crypto.createHash('sha512').update(fakeBytes).digest('base64');
        process.env.BLITZ_TEST_INSTALLER_PATH = fakeInstaller;
        process.env.BLITZ_TEST_2_1_11_DRYRUN = '1';
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '', sha512: sha, size: fakeBytes.length };
        store.updateInstallFailed = false; store.lastUpdaterError = null;
        logUpdater('test: starting 2.1.11 dry-run');
        const found = findDownloadedInstaller();
        const verified = await verifyInstallerFile(fakeInstaller, sha, fakeBytes.length);
        const badVerify = await verifyInstallerFile(fakeInstaller, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', fakeBytes.length);
        const r = await performQuitAndInstall();
        let logText = '';
        try { logText = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText = 'LOG-READ-FAIL'; }
        console.log('[TEST] 2.1.11 disableDifferentialDownload=', JSON.stringify(autoUpdater.disableDifferentialDownload));
        console.log('[TEST] 2.1.11 findInstaller=', JSON.stringify(found));
        console.log('[TEST] 2.1.11 verifyOk=', JSON.stringify(verified));
        console.log('[TEST] 2.1.11 verifyBadShaRejected=', JSON.stringify(!badVerify.ok));
        console.log('[TEST] 2.1.11 performResult=', JSON.stringify(r));
        console.log('[TEST] 2.1.11 logExists=', JSON.stringify(fs.existsSync(updaterLogPath)));
        console.log('[TEST] 2.1.11 logHasFound=', JSON.stringify(logText.includes('installer found:')));
        console.log('[TEST] 2.1.11 logHasVerified=', JSON.stringify(logText.includes('installer verified:')));
        console.log('[TEST] 2.1.11 logHasDryRun=', JSON.stringify(logText.includes('DRY RUN')));
        console.log('[TEST] 2.1.11 appStillOpenAfterDryRun=', JSON.stringify(!mainWin.isDestroyed()));
      } catch (e) {
        console.log('[TEST] 2.1.11 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_2_1_13) {
    // TEST ONLY (2.1.13): the double-launch guard. The real bug (OTA
    // 2.1.11 -> 2.1.12 on Windows): the installer window opened TWICE,
    // because the 'update-downloaded' handler AND downloadAndInstallUpdate()
    // both called performQuitAndInstall() for the same download. The test
    // reproduces that race in dry-run mode: two CONCURRENT calls plus a
    // sequential third call plus a downloadAndInstallUpdate() call must
    // produce exactly ONE "would launch" line in updater.log; every other
    // call must report install-already-launched and do nothing.
    setTimeout(async () => {
      try {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-213-test-'));
        const fakeInstaller = path.join(tmpDir, 'BlitzStats-Setup-9.9.9.exe');
        const fakeBytes = Buffer.alloc(2 * 1024 * 1024, 0);
        Buffer.from('FAKE-NSIS-INSTALLER-BYTES-2.1.13-test').copy(fakeBytes);
        fs.writeFileSync(fakeInstaller, fakeBytes);
        const sha = crypto.createHash('sha512').update(fakeBytes).digest('base64');
        process.env.BLITZ_TEST_INSTALLER_PATH = fakeInstaller;
        process.env.BLITZ_TEST_2_1_11_DRYRUN = '1';
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '', sha512: sha, size: fakeBytes.length };
        store.updateInstallFailed = false; store.lastUpdaterError = null;
        updateDownloaded = true;
        logUpdater('test: starting 2.1.13 double-launch test');
        // updater.log is append-only across runs: count only the lines
        // added by THIS test, not leftovers from earlier test runs.
        let dryRunBefore = 0;
        try { dryRunBefore = (fs.readFileSync(updaterLogPath, 'utf8').match(/DRY RUN: would launch installer/g) || []).length; } catch (e) { dryRunBefore = 0; }
        const results = await Promise.all([performQuitAndInstall(), performQuitAndInstall()]);
        const r3 = await performQuitAndInstall();
        const r4 = await downloadAndInstallUpdate();
        let logText = '';
        try { logText = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText = 'LOG-READ-FAIL'; }
        const dryRunLaunches = (logText.match(/DRY RUN: would launch installer/g) || []).length - dryRunBefore;
        console.log('[TEST] 2.1.13 concurrentResults=', JSON.stringify(results));
        console.log('[TEST] 2.1.13 thirdCall=', JSON.stringify(r3));
        console.log('[TEST] 2.1.13 downloadAndInstallAfterLaunch=', JSON.stringify(r4));
        console.log('[TEST] 2.1.13 installLaunched=', JSON.stringify(installLaunched));
        console.log('[TEST] 2.1.13 dryRunLaunchCount=', JSON.stringify(dryRunLaunches));
        console.log('[TEST] 2.1.13 exactlyOneLaunch=', JSON.stringify(results[0].ok === true && results[1].alreadyLaunched === true && r3.alreadyLaunched === true && dryRunLaunches === 1));
        console.log('[TEST] 2.1.13 noFailureFlag=', JSON.stringify(store.updateInstallFailed === false && !store.lastUpdaterError));
      } catch (e) {
        console.log('[TEST] 2.1.13 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 1500);
  }
  if (process.env.BLITZ_TEST_2_1_14) {
    // TEST ONLY (2.1.14): the update card — no «Обновления по воздуху
    // (OTA)» heading; when an update is found the card button becomes
    // «Обновить сейчас» immediately; auto update check on launch is
    // scheduled (log line). The button is checked in the LIVE renderer:
    // store.updateAvailable + broadcast() must re-render the card.
    setTimeout(async () => {
      try {
        const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
        const noHeadingInTemplate = !html.includes('<h2>Обновления по воздуху (OTA)</h2>');
        const updateNowInTemplate = html.includes('Обновить сейчас');
        let logText = '';
        try { logText = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText = 'LOG-READ-FAIL'; }
        const autoCheckScheduled = logText.includes('auto update check scheduled');
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '' };
        updateCheckedThisSession = true; // 2.2.3: тест симулирует проверку, подтвердившую обновление в этой сессии
        store.lastUpdateCheckMessage = 'Найдена версия 9.9.9!';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 900000, damageReceived: 800000, damageRatio: 1.13, destructionRatio: null, frags: 500, deaths: 275, fragsPerBattle: 1, recordDamage: null, recordFrags: null, recordXp: null, wins365: null, battles365: null, winrate365: null, sourceLabel: 'test' };
        store.lastSeenVersion = APP_VERSION;
        saveStore(); broadcast();
        await new Promise((r) => setTimeout(r, 800));
        // 2.2.0: the update card lives on the Statistics tab; the app
        // opens on the Session tab.
        await mainWin.webContents.executeJavaScript(`document.getElementById('tabMain').click();`);
        await new Promise((r) => setTimeout(r, 800));
        const dom = await mainWin.webContents.executeJavaScript(`(function(){
          const btn = document.getElementById('btnCheckUpd');
          const h2s = Array.from(document.querySelectorAll('h2')).map((h) => h.textContent.trim());
          return { btnText: btn ? btn.textContent.trim() : null, hasOtaHeading: h2s.some((t) => t.includes('Обновления по воздуху')) };
        })()`);
        console.log('[TEST] 2.1.14 noHeadingInTemplate=', JSON.stringify(noHeadingInTemplate));
        console.log('[TEST] 2.1.14 updateNowInTemplate=', JSON.stringify(updateNowInTemplate));
        console.log('[TEST] 2.1.14 autoCheckScheduled=', JSON.stringify(autoCheckScheduled));
        console.log('[TEST] 2.1.14 cardButton=', JSON.stringify(dom));
        console.log('[TEST] 2.1.14 PASS=', JSON.stringify(noHeadingInTemplate && updateNowInTemplate && autoCheckScheduled && dom.btnText && dom.btnText.includes('Обновить сейчас') && dom.btnText.includes('9.9.9') && dom.hasOtaHeading === false));
      } catch (e) {
        console.log('[TEST] 2.1.14 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2500);
  }
  if (process.env.BLITZ_TEST_2_1_15) {
    // TEST ONLY (2.1.15): taskbar icon cache refresh — the function exists
    // and runs (spawn + updater.log), the version-change trigger fires once
    // per version, the Settings button exists and its IPC works. On Linux
    // the real ie4uinit.exe does not exist, so the spawn path is exercised
    // with BLITZ_TEST_ICON_CMD=/bin/true (exit 0) instead.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        process.env.BLITZ_TEST_ICON_CMD = '/bin/true';
        const fnExists = typeof refreshTaskbarIcon === 'function' && typeof maybeRefreshTaskbarIconOnVersionChange === 'function';
        // 1) Direct call: must resolve ok:true and log one line.
        const direct = await refreshTaskbarIcon('test-direct');
        // 2) Version-change trigger: simulate an upgrade 2.2.0 -> 2.2.1.
        store.lastSeenVersion = '2.2.0'; store.taskbarIconRefreshedVersion = null; saveStore();
        let logBefore = '';
        try { logBefore = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logBefore = ''; }
        const beforeCount = (logBefore.match(/taskbar icon refresh/g) || []).length;
        maybeRefreshTaskbarIconOnVersionChange();
        await sleep(1200);
        let logText = '';
        try { logText = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText = 'LOG-READ-FAIL'; }
        const newLines = (logText.match(/taskbar icon refresh/g) || []).length - beforeCount;
        const triggerLogged = logText.includes('version-change 2.2.0 -> 2.2.1');
        const triggerMarked = store.taskbarIconRefreshedVersion === APP_VERSION;
        // 3) A second trigger call must NOT refresh again (once per version).
        maybeRefreshTaskbarIconOnVersionChange();
        await sleep(300);
        let logText2 = '';
        try { logText2 = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText2 = ''; }
        const secondRunLines = (logText2.match(/taskbar icon refresh/g) || []).length - beforeCount;
        // 4) IPC from the renderer + the Settings button.
        const ipcType = await js(`typeof window.blitz.refreshTaskbarIcon`);
        const ipcResult = await js(`window.blitz.refreshTaskbarIcon().then(function(r){ return JSON.stringify(r); }).catch(function(e){ return 'ERR:'+e.message; })`);
        await js(`(function(){ var b=document.getElementById('btnSettings'); if(b) b.click(); return 'ok'; })()`);
        await sleep(600);
        const btn = await js(`(function(){ var b=document.getElementById('btnRefreshTaskbarIcon'); if(!b) return null; b.click(); return b.textContent.trim(); })()`);
        await sleep(600);
        const msg = await js(`(function(){ var m=document.getElementById('taskbarIconMsg'); return m ? m.textContent : null; })()`);
        console.log('[TEST] 2.1.15 fnExists=', JSON.stringify(fnExists));
        console.log('[TEST] 2.1.15 direct=', JSON.stringify(direct));
        console.log('[TEST] 2.1.15 triggerLines=', JSON.stringify(newLines), 'triggerLogged=', JSON.stringify(triggerLogged), 'triggerMarked=', JSON.stringify(triggerMarked));
        console.log('[TEST] 2.1.15 secondRunLines=', JSON.stringify(secondRunLines));
        console.log('[TEST] 2.1.15 ipcType=', JSON.stringify(ipcType), 'ipcResult=', ipcResult);
        console.log('[TEST] 2.1.15 settingsBtn=', JSON.stringify(btn), 'msg=', JSON.stringify(msg));
        console.log('[TEST] 2.1.15 PASS=', JSON.stringify(fnExists && direct && direct.ok === true && newLines >= 1 && triggerLogged && triggerMarked && secondRunLines === newLines && ipcType === 'function' && typeof ipcResult === 'string' && ipcResult.includes('"ok":true') && !!btn && !!msg && msg.includes('открепите')));
        console.log('[TEST] 2.1.15 errs=', await js(`JSON.stringify(window.__errs || [])`));
        // Leave the persistent store as a clean 2.2.1 install, as the
        // 2.1.13/2.1.14 tests do for their version.
        store.lastSeenVersion = APP_VERSION; store.taskbarIconRefreshedVersion = APP_VERSION; saveStore();
      } catch (e) {
        console.log('[TEST] 2.1.15 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2500);
  }
  if (process.env.BLITZ_TEST_INSTALL_WATCHDOG) {
    // TEST ONLY (2.1.8): performQuitAndInstall with a simulated veto —
    // the watchdog must set updateInstallFailed within ~3 s.
    setTimeout(async () => {
      store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '' };
      store.updateInstallFailed = false;
      performQuitAndInstall();
      setTimeout(() => {
        console.log('[TEST] install watchdog updateInstallFailed=', JSON.stringify(store.updateInstallFailed), 'state=', JSON.stringify({ failed: getState().updateInstallFailed }));
        app.quit();
      }, 4500);
    }, 1500);
  }
  if (process.env.BLITZ_TEST_BUTTONS) {
    // TEST ONLY (2.2.0): audit EVERY button/control in the full window —
    // each must have a handler (onclick property) or be intentionally
    // disabled with a title. Clicks the safe navigation controls and
    // reports DOM changes + renderer errors. Export buttons are NOT
    // clicked (they open a native save dialog). Tab order in 2.2.0:
    // Session first, then Statistics, then Technique.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 500, regularBattles: 500, ratedBattles: 100, ratedWins: 55, tournamentBattles: 0, wins: 325, losses: 175, winrate: 65, avgDamage: 1800, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 900000, damageReceived: 800000, damageRatio: 1.13, destructionRatio: null, frags: 500, deaths: 275, fragsPerBattle: 1, recordDamage: null, recordFrags: null, recordXp: null, wins365: null, battles365: null, winrate365: null, sourceLabel: 'test', ratedWinrate: 55, ratedAvgDamage: 1700, ratedMmRating: 2345.5 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 490, baseDamage: 882000, baseWins: 318, battles: 0, damage: 0, wins: 0 };
      store.lastSeenVersion = APP_VERSION;
      broadcast();
      await sleep(1200);
      const audit = async (tab) => {
        const list = await js(`JSON.stringify([...document.querySelectorAll('button, select, input[type=checkbox], input[type=range]')].map(function(el){ return { tag: el.tagName, id: el.id || null, text: (el.textContent || el.value || '').trim().slice(0, 40), disabled: !!el.disabled, hasOnclick: typeof el.onclick === 'function', hasChange: typeof el.onchange === 'function' }; }))`);
        console.log('[TEST] buttons tab=' + tab, list);
        console.log('[TEST] buttons errs=' + tab, await js(`JSON.stringify(window.__errs)`));
      };
      await audit('session');
      // Tabs + toggles (safe clicks).
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      await audit('stats');
      await js(`document.getElementById('tabVehicles').click();`); await sleep(900);
      await audit('vehicles');
      await js(`document.getElementById('tabSession').click();`); await sleep(900);
      await audit('session');
      await js(`document.getElementById('btnResetSession').click();`); await sleep(600);
      console.log('[TEST] buttons session-reset-armed=', await js(`document.getElementById('btnResetSession') ? document.getElementById('btnResetSession').textContent : null`));
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      await js(`document.getElementById('btnSettings').click();`); await sleep(900);
      await audit('settings');
      console.log('[TEST] buttons settings-modal=', await js(`JSON.stringify({open: !!document.querySelector('#setModal .wn-modal'), lic: !!document.getElementById('btnLicActivate') || !!document.getElementById('btnLicDeactivate')})`));
      await js(`document.getElementById('btnSetCloseX').click();`); await sleep(600);
      await js(`document.querySelector('#modeToggle button[data-m=rated]').click();`); await sleep(900);
      console.log('[TEST] buttons rated-mode=', await js(`JSON.stringify({ratedOn: document.querySelector('#modeToggle button[data-m=rated]').className, winrateCell: document.querySelector('.cards .card .val') ? document.querySelector('.cards .card .val').textContent : null})`));
      await js(`document.querySelector('#modeToggle button[data-m=regular]').click();`); await sleep(900);
      console.log('[TEST] buttons new-session=', await js(`JSON.stringify({errs: window.__errs})`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_1_10) {
    // TEST ONLY (2.1.10): the five web-2.1.9.5 features, seeded, no network.
    // Career 500/325/65%/1803 (rated 100, tournaments 30, total 630);
    // session 10 battles / 7 wins / 19500 damage from base 490/318/882000
    // (before: 64.9% / 1800); snapshots 40d and 10d ago; daily base = 495
    // battles (today: 5/4). Expected: session-vs-career text
    // «64.9% → стал 65% (+0.1%)», «1800 → стал 1803 (+3)»; week
    // period 5 battles / 80% / 2100 (from the 10d snapshot, «за 10 дн.»),
    // month 20 / 75% / 2075; 'all' battles card 630 with the honest
    // «Обычные 500 · Рейтинг 100 · Турниры 30» hint; session tab has ONE
    // «Сессия по танкам» table (no «Отслеживание» heading, no separate
    // start/reset/change tracking buttons) and its totals equal the
    // session (10/7/19500); interval select applies 120000 then manual 0
    // (countdown shows «(вручную)», main-process timer off); with no
    // snapshots the week period honestly shows 0 + «нет снимка».
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      const todayStr = dstr(0);
      const startedAt = new Date(Date.now() - 3600000).toISOString();
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 630, regularBattles: 500, ratedBattles: 100, ratedWins: 55, tournamentBattles: 30, wins: 325, losses: 175, winrate: 65, avgDamage: 1803, avgXp: 500, hitRate: 80, survival: 45, avgSpotted: 1, damageDealt: 901500, damageReceived: 800000, damageRatio: 1.13, frags: 500, deaths: 275, fragsPerBattle: 1, recordDamage: null, recordFrags: null, recordXp: null, sourceLabel: 'test', ratedWinrate: 55, ratedAvgDamage: 1700, ratedMmRating: 2345.5 };
      store.session = { startedAt, baseBattles: 490, baseDamage: 882000, baseWins: 318, battles: 10, damage: 19500, wins: 7 };
      store.sessionBattles = [];
      store.mode = 'regular'; store.period = 'all';
      store.snapshots = [
        { date: dstr(40 * day), regularBattles: 480, wins: 310, damageDealt: 860000, winrate: 64.58, avgDamage: 1792, accountId: 596244581 },
        { date: dstr(10 * day), regularBattles: 495, wins: 321, damageDealt: 891000, winrate: 64.85, avgDamage: 1800, accountId: 596244581 }
      ];
      store.dailyBase = { date: todayStr, accountId: 596244581, battles: 495, wins: 321, damage: 891000 };
      store.tracking = { startedAt, accountId: 596244581, nickname: 'Me', baseTotal: { battles: 490, wins: 318, damage: 882000 }, baseTanks: { '1': { battles: 50, wins: 30, damage: 90000 } }, meta: { '1': { name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '' } }, fieldsV2: true };
      trackingView = computeTrackingView({ '1': { battles: 55, wins: 34, damage: 100000 } }, { regularBattles: 500, wins: 325, damageDealt: 901500 });
      store.lastSeenVersion = APP_VERSION;
      saveStore(); broadcast();
      await sleep(1200);
      console.log('[TEST] 2.1.10 sessionStats=', JSON.stringify(sessionStats()));
      console.log('[TEST] 2.1.10 sessionVsCareer=', sessionVsCareerText());
      console.log('[TEST] 2.1.10 dynamics=', JSON.stringify(computeDynamics()));
      console.log('[TEST] 2.1.10 trackingTotals==session=', JSON.stringify({ trackingTotal: trackingView && trackingView.total, session: sessionStats() }));
      // The battles card lives on the Statistics tab in 2.2.0 (the main
      // screen defaults to the Session tab); the period control is now
      // a <select id="inPeriodTop">, not #periodToggle buttons.
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      const battlesCard = `JSON.stringify((function(){var card=[...document.querySelectorAll('.card')].find(function(c){var l=c.querySelector('.lab'); return l && l.textContent==='Бои';}); return card ? {val: card.querySelector('.val').textContent, hint: card.querySelector('.hint').textContent} : null;})())`;
      const period = async (p) => { await js(`(function(){var s=document.getElementById('inPeriodTop'); s.value='${p}'; s.dispatchEvent(new Event('change'));})()`); await sleep(900); return await js(battlesCard); };
      console.log('[TEST] 2.1.10 battles all=', await js(battlesCard));
      console.log('[TEST] 2.1.10 battles week=', await period('week'));
      console.log('[TEST] 2.1.10 battles month=', await period('month'));
      await period('session');
      // Note: .lab renders UPPERCASE via CSS, so innerText is uppercase —
      // match case-insensitively.
      console.log('[TEST] 2.1.10 battles session=', await js(`JSON.stringify({sessionView: !!document.getElementById('btnResetSession'), hasTanksCard: document.body.innerText.toLowerCase().includes('сессия по танкам')})`));
      console.log('[TEST] 2.1.10 battles today=', await period('today'));
      await period('week');
      console.log('[TEST] 2.1.10 dynamics-week-col=', await js(`JSON.stringify(document.body.innerText.includes('Сыграно за 7 дней'))`));
      console.log('[TEST] 2.1.10 analysis-vs-career=', await js(`JSON.stringify({hasBlock: document.body.innerText.includes('Сессия vs карьера'), hasBefore: document.body.innerText.includes('64.9%')})`));
      await js(`document.getElementById('tabSession').click();`); await sleep(900);
      console.log('[TEST] 2.1.10 session-tab=', await js(`JSON.stringify({h2s: [...document.querySelectorAll('h2')].map(function(h){return h.textContent;}), hasTrackingH2: [...document.querySelectorAll('h2')].some(function(h){return h.textContent.includes('Отслеживание');}), newBtn: !!document.getElementById('btnNewSession'), resetBtn: !!document.getElementById('btnResetSession'), oldStartBtn: !!document.getElementById('btnStartTracking'), oldResetBtn: !!document.getElementById('btnResetTracking'), oldChangeBtn: !!document.getElementById('btnChangeTracking'), rows: document.querySelectorAll('.trk tbody tr').length})`));
      // Refresh interval: 2 min via the header select, then manual.
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      console.log('[TEST] 2.1.10 interval default=', JSON.stringify({ ms: refreshIntervalMs(), label: refreshIntervalLabel(), timer: !!refreshTimer }));
      await js(`window.blitz.saveSettings({refreshIntervalMs: 120000});`); await sleep(900);
      console.log('[TEST] 2.1.10 interval 2min=', await js(`JSON.stringify({select: document.getElementById('inRefreshIntervalTop') ? document.getElementById('inRefreshIntervalTop').value : null, cd: document.getElementById('cd') ? document.getElementById('cd').textContent : null})`), 'timer=', !!refreshTimer);
      await js(`window.blitz.saveSettings({refreshIntervalMs: 0});`); await sleep(1200);
      console.log('[TEST] 2.1.10 interval manual=', await js(`JSON.stringify({select: document.getElementById('inRefreshIntervalTop') ? document.getElementById('inRefreshIntervalTop').value : null, cd: document.getElementById('cd') ? document.getElementById('cd').textContent : null, manualShown: document.body.innerText.includes('(вручную)')})`), 'timer=', !!refreshTimer);
      // No snapshots: the week period must show 0 + «нет снимка», never career.
      store.snapshots = []; saveStore(); broadcast(); await sleep(900);
      console.log('[TEST] 2.1.10 no-snapshot dynamics=', JSON.stringify(computeDynamics()));
      console.log('[TEST] 2.1.10 battles week-no-snapshot=', await period('week'));
      console.log('[TEST] 2.1.10 errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_2_0) {
    // TEST ONLY (2.2.0): the redesign, seeded, no network. Tab order
    // Session first; 5 s refresh interval; accent/scheme/uiStyle save
    // and persist; widget stats opacity; export picker (9 blocks, 3
    // themes, 4 backgrounds); medals grid with data-ach-sig; dynamics
    // 5 cells; daily winrate chart; #bgFx canvas; modal close animation
    // (.wn-closing ~0.30 s); removed ids absent; no renderer errors.
    setTimeout(async () => {
      const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const day = 86400000;
      const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
      const todayStr = dstr(0);
      const goodSvg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#ffd166"/></svg>');
      await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
      store.settings.apiKey = 'FAKEKEY';
      store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
      store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, ratedWins: 4021, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
      store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53750000, baseWins: 18087, battles: 12, damage: 23400, wins: 8 };
      store.snapshots = [
        { date: dstr(40 * day), regularBattles: 28000, wins: 17200, damageDealt: 51000000, winrate: 61.43, avgDamage: 1821, accountId: 596244581 },
        { date: dstr(10 * day), regularBattles: 29000, wins: 17900, damageDealt: 53300000, winrate: 61.72, avgDamage: 1838, accountId: 596244581 },
        { date: dstr(1 * day), regularBattles: 29197, wins: 18087, damageDealt: 53750000, winrate: 61.95, avgDamage: 1841, accountId: 596244581 }
      ];
      store.dailyBase = { date: todayStr, accountId: 596244581, battles: 29197, wins: 18087, damage: 53750000 };
      store.achievements = { accountId: 596244581, list: [
        { id: 'medal_warrior', name: 'Воин', description: 'Уничтожить 5 танков за бой', condition: '', image: goodSvg, imageBig: goodSvg, section: 'battle', order: 1, count: 3, maxSeries: 5 },
        { id: 'medal_hero', name: 'Герой', description: '', condition: '', image: goodSvg, imageBig: goodSvg, section: 'battle', order: 2, count: 1, maxSeries: null }
      ], total: 4, kinds: 2, sections: { battle: { name: 'Боевые', order: 1 } }, fetchedAt: Date.now(), error: null };
      store.lastSeenVersion = APP_VERSION;
      saveStore(); broadcast();
      await sleep(1500);
      console.log('[TEST] 2.2.0 tabs=', await js(`JSON.stringify({order: [...document.querySelectorAll('.tabnav .btn')].map(b=>b.id), expected: ['tabSession','tabMain','tabVehicles'], firstOn: document.querySelector('.tabnav .btn.on').id})`));
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      console.log('[TEST] 2.2.0 interval-5s=', await js(`JSON.stringify({has5s: [...document.querySelectorAll('#inRefreshIntervalTop option')].map(o=>o.value).includes('5000')})`));
      await js(`window.blitz.saveSettings({refreshIntervalMs: 5000});`); await sleep(900);
      console.log('[TEST] 2.2.0 interval-5s-applied=', JSON.stringify({ ms: refreshIntervalMs(), label: refreshIntervalLabel(), timer: !!refreshTimer, select: await js(`document.getElementById('inRefreshIntervalTop') ? document.getElementById('inRefreshIntervalTop').value : null`) }));
      await js(`window.blitz.saveSettings({accent: 'blue', colorScheme: 'light', uiStyle: 'rounded'});`); await sleep(900);
      console.log('[TEST] 2.2.0 appearance=', await js(`JSON.stringify({accent: document.body.dataset.accent, scheme: document.body.dataset.scheme, uiStyle: document.body.dataset.uiStyle})`));
      saveStore();
      const saved = JSON.parse(require('fs').readFileSync(storePath, 'utf8'));
      console.log('[TEST] 2.2.0 appearance-persisted=', JSON.stringify({ accent: saved.settings.accent, scheme: saved.settings.colorScheme, uiStyle: saved.settings.uiStyle, interval: saved.settings.refreshIntervalMs }));
      await js(`window.blitz.saveSettings({accent: 'orange', colorScheme: 'dark', uiStyle: 'classic', refreshIntervalMs: 60000});`); await sleep(600);
      await js(`document.getElementById('tabMain').click();`); await sleep(900);
      console.log('[TEST] 2.2.0 dynamics=', await js(`JSON.stringify({cells: document.querySelectorAll('.dyn-grid > div').length, heads: [...document.querySelectorAll('.dyn-grid .lab')].map(e=>e.textContent.trim())})`));
      console.log('[TEST] 2.2.0 medals=', await js(`JSON.stringify({grid: !!document.querySelector('.ach-grid'), items: document.querySelectorAll('.ach-grid .ach-item').length, sig: document.getElementById('achBody') ? document.getElementById('achBody').dataset.achSig : null})`));
      console.log('[TEST] 2.2.0 export=', await js(`JSON.stringify({boxes: [...document.querySelectorAll('input[data-png]')].map(b=>b.dataset.png), themes: [...document.querySelectorAll('#inPngTheme option')].map(o=>o.value), bgs: [...document.querySelectorAll('#inPngBg option')].map(o=>o.value), preview: !!document.querySelector('#pngPreview .png-preview')})`));
      console.log('[TEST] 2.2.0 bgfx=', await js(`JSON.stringify({canvas: !!document.getElementById('bgFx')})`));
      await js(`window.blitz.saveSettings({animatedBg: true, bgFxVariant: 'sparks'});`); await sleep(1200);
      console.log('[TEST] 2.2.0 bgfx-on=', await js(`JSON.stringify({canvas: !!document.getElementById('bgFx'), visible: document.getElementById('bgFx') ? getComputedStyle(document.getElementById('bgFx')).display !== 'none' : false})`));
      await js(`window.blitz.saveSettings({animatedBg: false, bgFxVariant: 'off'});`); await sleep(600);
      await js(`document.getElementById('tabSession').click();`); await sleep(900);
      console.log('[TEST] 2.2.0 history-chart=', await js(`JSON.stringify({svg: !!document.querySelector('.card svg[role="img"]'), hasData: document.body.innerText.includes('Точки — только дни')})`));
      console.log('[TEST] 2.2.0 removed=', await js(`JSON.stringify({inTank: !!document.getElementById('inTank'), vehSearch: !!document.getElementById('vehSearch'), vehPrev: !!document.getElementById('vehPrev'), vehNext: !!document.getElementById('vehNext'), vehPage: !!document.getElementById('vehPage')})`));
      await js(`document.getElementById('btnSettings').click();`); await sleep(900);
      console.log('[TEST] 2.2.0 settings-tabs=', await js(`JSON.stringify({tabs: [...document.querySelectorAll('#setModal [data-settab]')].map(b=>b.dataset.settab)})`));
      await js(`document.getElementById('btnSetCloseX').click();`); await sleep(120);
      console.log('[TEST] 2.2.0 modal-close-anim=', await js(`JSON.stringify({closing: !!document.querySelector('.wn-overlay.wn-closing')})`));
      await sleep(600);
      console.log('[TEST] 2.2.0 modal-closed=', await js(`JSON.stringify({gone: !document.querySelector('#setModal .wn-modal')})`));
      // Widget stats opacity: digits fade, background does not.
      setWidgetMode(true);
      await sleep(1500);
      await wjs(`window.blitz.saveSettings({widgetStatsOpacity: 0.5});`); await sleep(1200);
      console.log('[TEST] 2.2.0 widget-stats-opacity=', await wjs(`JSON.stringify({itemOp: getComputedStyle(document.querySelector('.w-strip .w-item')).opacity, stripBg: getComputedStyle(document.querySelector('.w-strip')).backgroundColor, stored: ${store.settings.widgetStatsOpacity}})`));
      await wjs(`window.blitz.saveSettings({widgetStatsOpacity: 1});`); await sleep(600);
      console.log('[TEST] 2.2.0 errs=', await js(`JSON.stringify(window.__errs)`));
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_2_1) {
    // TEST ONLY (2.2.1): один патч на все замечания — медали, ошибка
    // обновления, период по умолчанию, шестерёнка виджета, переключение
    // видов, drag, раскладка цифр, панель настроек, кастомизация виджета,
    // «Умный разбор» в Сессии, «Обновить» в «Сессии по танкам», значок.
    // Без сети (кроме загрузки картинок медалей — они грузятся из кэша
    // браузера; проверяются src и цепочка fallback, а не пиксели).
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
        store.session = { startedAt: new Date(Date.now() - 3600000).toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [];
        store.mode = 'regular'; store.period = 'all';
        store.lastSeenVersion = APP_VERSION;
        // 2.2.1: «Что нового» показывается при первом запуске и, пока модалка
        // открыта, блокирует фоновые перерисовки (interactiveUiOpen) — без
        // её закрытия главный экран остаётся экраном входа, вкладок нет, и
        // все проверки главного окна падают. Закрыть модалку и сделать
        // прямой рендер до начала проверок.
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`load()`); await sleep(600);
        // 1) Версия везде 2.2.1.
        console.log('[TEST] 2.2.1 version=', JSON.stringify({ app: APP_VERSION, pkg: JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version, state: await js(`window.blitz.getState().then(s=>s.version)`) }));
        // 2) Медали: нормализация адресов WG + таблица fallback.
        console.log('[TEST] 2.2.1 medals-unit=', JSON.stringify({
          wgOld: normalizeAchImage('http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png'),
          wgSmall: normalizeAchImage('https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/small/medalKolobanov.png'),
          fbWarrior: ACH_IMG_FALLBACK['warrior'] || null, fbMastery: ACH_IMG_FALLBACK['markOfMastery'] || null,
          fbJoint: ACH_IMG_FALLBACK['jointVictory'] || null, fbAvenger: ACH_IMG_FALLBACK['avenger'] || null
        }));
        store.achievements = { accountId: 596244581, list: [
          { id: 'warrior', name: 'Воин', description: '', condition: '', image: 'http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png', imageBig: 'http://api.worldoftanks.eu/static/2.1.0/wotb/encyclopedia/achievement/big/warrior.png', fbImage: ACH_IMG_FALLBACK['warrior'], section: 'battle', order: 1, count: 3, maxSeries: 5 },
          { id: 'jointVictory', name: 'Совместная победа', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 2, count: 1, maxSeries: null },
          { id: 'avenger', name: 'Мститель', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 3, count: 2, maxSeries: null },
          { id: 'markOfMastery', name: 'Знак классности «Мастер»', description: '', condition: '', image: null, imageBig: null, fbImage: ACH_IMG_FALLBACK['markOfMastery'], section: 'special', order: 1, count: 1, maxSeries: null }
        ], total: 7, kinds: 4, sections: { battle: { name: 'Боевые', order: 1 }, special: { name: 'Особые', order: 2 } }, fetchedAt: Date.now(), error: null };
        saveStore(); broadcast();
        await js(`document.getElementById('tabMain').click();`); await sleep(2500);
        console.log('[TEST] 2.2.1 medals-dom=', await js(`JSON.stringify((function(){var b=document.getElementById('achBody'); if(!b) return {found:0}; var imgs=[...b.querySelectorAll('.ach-item img')].map(function(i){return i.getAttribute('src')||'';}); var stars=[...b.querySelectorAll('.ach-item')].filter(function(it){return !it.querySelector('img');}).map(function(it){return it.textContent.slice(0,24);}); return {imgs:imgs, stars:stars};})())`));
        // 3) Ошибка обновления: миграция стирает застоявшуюся, а
        // downloadAndInstallUpdate без обновления не пишет новую.
        store.lastUpdaterError = 'Please check update first'; store.lastUpdateCheckMessage = 'У вас последняя версия 2.2.1'; store.updateAvailable = null; saveStore();
        const mig = migrateStore221();
        const dlNoUpd = await downloadAndInstallUpdate();
        console.log('[TEST] 2.2.1 updater-err=', JSON.stringify({ migrated: mig, cleared: store.lastUpdaterError === null, dlNoUpd: dlNoUpd, errAfterDl: store.lastUpdaterError }));
        // 4) Период по умолчанию: set-mode сбрасывает период на 'all'.
        store.period = 'session'; saveStore();
        await js(`window.blitz.setMode('rated')`); await sleep(400);
        console.log('[TEST] 2.2.1 period-mode=', JSON.stringify({ mode: store.mode, period: store.period }));
        await js(`window.blitz.setMode('regular')`); await sleep(300);
        // 5) «Умный разбор» — в Сессии есть, в Статистике нет, дублей нет.
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const smartSession = JSON.parse(await js(`JSON.stringify({count: (document.getElementById('app').textContent.match(/Умный разбор после боя/g)||[]).length, btnAi: !!document.getElementById('btnAiAnalyze')})`));
        console.log('[TEST] 2.2.1 smart-session=', JSON.stringify(smartSession));
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        const smartStats = JSON.parse(await js(`JSON.stringify({count: (document.getElementById('app').textContent.match(/Умный разбор после боя/g)||[]).length, btnAi: !!document.getElementById('btnAiAnalyze')})`));
        console.log('[TEST] 2.2.1 smart-stats=', JSON.stringify(smartStats));
        // 6) «Сессия по танкам»: кнопка «Обновить» реально обновляет.
        const realFetch = fetchJson;
        let stubBattles = 60; // меняется по ходу теста — симуляция сыгранных боёв
        fetchJson = async (url) => {
          if (String(url).includes('/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', data: { '7169': { tank_id: 7169, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', images: {} } } });
          if (String(url).includes('/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 7169, all: { battles: stubBattles, wins: Math.round(stubBattles * 2 / 3), damage_dealt: stubBattles * 2000 } }] } });
          throw new Error('unexpected url in stub: ' + url);
        };
        store.tracking = null; trackingView = null; sessionTanksError = null;
        const rNoTrk = await refreshTracking(true);
        console.log('[TEST] 2.2.1 tanks-refresh-autostart=', JSON.stringify({ ok: rNoTrk.ok, started: !!rNoTrk.started, hasView: !!trackingView, rows: trackingView ? trackingView.rows.length : 0 }));
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const tanksBtn = await js(`JSON.stringify({show: !!document.getElementById('btnShowSessionTanks'), refresh: !!document.getElementById('btnRefreshSessionTanks')})`);
        stubBattles = 63; // +3 боя на ИС-7 после старта отслеживания
        if (trackingView) { await js(`(function(){var b=document.getElementById('btnRefreshSessionTanks'); if(b) b.click(); return 1;})()`); await sleep(1500); }
        console.log('[TEST] 2.2.1 tanks-refresh-dom=', JSON.stringify({ btns: tanksBtn, msg: await js(`(function(){var m=document.getElementById('trkMsg'); return m ? m.textContent : null;})()`), hasIS7: await js(`JSON.stringify(document.body.textContent.includes('ИС-7'))`), rows: trackingView ? trackingView.rows.length : 0 }));
        fetchJson = realFetch;
        // 7) Виджет: шестерёнка, виды, раскладка, панель, кастомизация, drag.
        setWidgetMode(true); await sleep(1500);
        // 2.2.2: виды «Сессия» и «Сессия по танкам» есть в панели только
        // при включённых переключателях — включаем оба до открытия панели,
        // иначе кнопок нет и клик по виду — пустое место.
        await wjs(`window.blitz.saveSettings({widgetShowSession:true, widgetShowTank:true})`); await sleep(700);
        console.log('[TEST] 2.2.1 widget-open=', JSON.stringify({ hasGear: await wjs(`JSON.stringify(!!document.getElementById('wGear'))`), size: widgetWin ? widgetWin.getSize() : null }));
        await wjs(`document.getElementById('wGear').click();`); await sleep(700);
        console.log('[TEST] 2.2.1 widget-gear=', JSON.stringify({ panel: await wjs(`JSON.stringify(!!document.getElementById('wSettings'))`), panelRoot: await wjs(`JSON.stringify(!!document.querySelector('#wPanelRoot #wSettings'))`), winH: widgetWin ? widgetWin.getSize()[1] : 0, panelBottom: await wjs(`JSON.stringify((function(){var p=document.getElementById('wSettings'); if(!p) return null; var r=p.getBoundingClientRect(); return {w: Math.round(r.width), bottom: Math.round(r.bottom), fits: r.bottom <= window.innerHeight + 1, scrollable: p.scrollHeight > p.clientHeight + 1};})())`) }));
        // Переключение всех видов через панель.
        const viewNames = { main: 'Основной', session: 'Сессия', career: 'Карьера', mini: 'Минимум', tanks: 'Сессия по танкам' };
        const viewResults = {};
        for (const v of ['session', 'career', 'mini', 'tanks', 'main']) {
          await wjs(`(function(){var b=document.querySelector('#wSetViews button[data-view="${v}"]'); if(b) b.click(); return 1;})()`);
          await sleep(600);
          viewResults[v] = await wjs(`window.blitz.getState().then(s=>s.widgetView)`);
        }
        console.log('[TEST] 2.2.1 widget-views=', JSON.stringify({ results: viewResults, expected: viewNames }));
        // Раскладка: панель закрываем — пока она открыта, broadcast отложен
        // и вид не переключается. Замеры по размерам x видам: strip не
        // переполнен, зазоры >= 8px; в компактном — только бои и винрейт,
        // текст танка не обрезан (smallOverflow <= 0).
        await wjs(`(function(){var b=document.getElementById('wSetClose'); if(b) b.click(); return 1;})()`); await sleep(500);
        const layoutResults = {};
        for (const sz of ['wide', 'medium', 'compact']) {
          await wjs(`window.blitz.saveSettings({widgetSize:'${sz}'})`); await sleep(700);
          for (const v of ['main', 'session', 'career', 'mini', 'tanks']) {
            await wjs(`window.blitz.setWidgetView('${v}')`); await sleep(500);
            layoutResults[sz + '/' + v] = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); if(!strip) return {noStrip:1}; var items=[...strip.querySelectorAll('.w-item')]; var gaps=[]; for(var i=1;i<items.length;i++){var a=items[i-1].getBoundingClientRect(), b=items[i].getBoundingClientRect(); gaps.push(Math.round(b.left-a.right));} var tanks=[...document.querySelectorAll('.w-tank-row')].map(function(r){var nums=[...r.querySelectorAll('.num')].filter(function(n){return n.getBoundingClientRect().width>0;}); var g=[]; for(var j=1;j<nums.length;j++){var x=nums[j-1].getBoundingClientRect(), y=nums[j].getBoundingClientRect(); g.push(Math.round(y.left-x.right));} return g;}); var smalls=[...document.querySelectorAll('.w-tank-row .nm small')].map(function(s){return s.scrollWidth - s.clientWidth;}); return {overflow: strip.scrollWidth - strip.clientWidth, items: items.length, gaps: gaps, tankGaps: tanks, smallOverflow: smalls};})())`);
          }
        }
        await wjs(`window.blitz.saveSettings({widgetSize:'medium'})`); await sleep(500);
        console.log('[TEST] 2.2.1 widget-layout=', JSON.stringify(layoutResults));
        // Кастомизация: цифры галочками, шрифт, акцент, фон, сессия/танк.
        await wjs(`window.blitz.saveSettings({widgetStats:{winrate:true,damage:false,battles:false,survival:false}})`); await sleep(700);
        await wjs(`window.blitz.setWidgetView('main')`); await sleep(500);
        const custStats = await wjs(`JSON.stringify({labels: [...document.querySelectorAll('.w-strip .w-item .lab')].map(e=>e.textContent), items: document.querySelectorAll('.w-strip .w-item').length})`);
        await wjs(`window.blitz.saveSettings({widgetFontSize:'large', widgetAccent:'blue', widgetBg:'tank'})`); await sleep(700);
        const custLook = await wjs(`JSON.stringify({fontLarge: document.querySelector('.w-strip').className.includes('w-font-large'), accent: document.body.dataset.accent, bgTank: getComputedStyle(document.querySelector('.w-strip')).backgroundImage.includes('bg-battle')})`);
        await wjs(`window.blitz.saveSettings({widgetStats:{winrate:true,damage:true,battles:true,survival:false}, widgetFontSize:'medium', widgetAccent:'', widgetBg:'dark', widgetShowSession:true, widgetShowTank:true})`); await sleep(700);
        const custSub = await wjs(`JSON.stringify({sub: !!document.querySelector('.w-sub'), subText: (document.querySelector('.w-sub')||{textContent:''}).textContent})`);
        await wjs(`window.blitz.saveSettings({widgetShowSession:false, widgetShowTank:false})`); await sleep(700);
        const custSubOff = await wjs(`JSON.stringify({sub: !!document.querySelector('.w-sub')})`);
        console.log('[TEST] 2.2.1 widget-custom=', JSON.stringify({ stats: custStats, look: custLook, subOn: custSub, subOff: custSubOff }));
        // Прозрачность фона: прогон слайдера по всем значениям — фон
        // (body + плашка + танки) должен реально меняться, 0% = полностью
        // прозрачный. Плюс путь через модалку общих настроек (#inWidgetOpacity).
        const opSweep = {};
        for (const v of [0, 0.25, 0.5, 0.75, 1]) {
          await wjs(`window.blitz.saveSettings({widgetOpacity:${v}})`); await sleep(600);
          opSweep[v] = await wjs(`JSON.stringify({stored: ${store.settings.widgetOpacity}, html: getComputedStyle(document.documentElement).backgroundColor, strip: getComputedStyle(document.querySelector('.w-strip')).backgroundColor})`);
        }
        console.log('[TEST] 2.2.1 widget-opacity-sweep=', JSON.stringify(opSweep));
        await js(`(function(){var b=document.getElementById('btnSettings'); if(b) b.click(); return 1;})()`); await sleep(700);
        await js(`(function(){var t=document.querySelector('#setModal [data-settab="widget"]'); if(t) t.click(); return 1;})()`); await sleep(500);
        await js(`(function(){var s=document.getElementById('inWidgetOpacity'); if(!s) return 'no-slider'; s.value=0; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); return 'set-0';})()`); await sleep(800);
        console.log('[TEST] 2.2.1 widget-opacity-modal=', JSON.stringify({ stored: store.settings.widgetOpacity, htmlBg: await wjs(`JSON.stringify(getComputedStyle(document.documentElement).backgroundColor)`) }));
        await js(`(function(){var b=document.getElementById('btnSetCloseX'); if(b) b.click(); return 1;})()`); await sleep(500);
        await wjs(`window.blitz.saveSettings({widgetOpacity:0.92})`); await sleep(400);
        // Drag: перерисовка откладывается, пока идёт перетаскивание.
        await wjs(`window.blitz.saveSettings({widgetShowSession:true, widgetShowTank:true})`); await sleep(500);
        const dragRes = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); window.__stripEl=strip; strip.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return {ok: 1};})())`);
        broadcast(); await sleep(400);
        const dragDuring = await wjs(`JSON.stringify({sameNode: window.__stripEl === document.querySelector('.w-strip')})`);
        await wjs(`document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));`); await sleep(500);
        const dragAfter = await wjs(`JSON.stringify({rendered: !!document.querySelector('.w-strip')})`);
        console.log('[TEST] 2.2.1 widget-drag=', JSON.stringify({ start: dragRes, during: dragDuring, after: dragAfter }));
        // Позиция: перестановка запоминается; «Вернуть на место» работает.
        if (widgetWin) widgetWin.setPosition(200, 150);
        await sleep(800);
        const posSaved = JSON.stringify(store.widgetPos);
        await wjs(`(function(){var b=document.getElementById('wGear'); if(b) b.click(); return 1;})()`); await sleep(600);
        await wjs(`(function(){var b=document.getElementById('wSetResetPos'); if(b) b.click(); return 1;})()`); await sleep(600);
        console.log('[TEST] 2.2.1 widget-pos=', JSON.stringify({ saved: posSaved, afterReset: widgetWin ? widgetWin.getPosition() : null, def: (function(){ try { return defaultWidgetPos(); } catch (e) { return null; } })() }));
        // Закрыть панель шестерёнки.
        await wjs(`(function(){var b=document.getElementById('wSetClose'); if(b) b.click(); return 1;})()`); await sleep(500);
        const layoutOk = Object.entries(layoutResults).every(([k, rj]) => { try { const o = JSON.parse(rj); if (o.noStrip) return false; if (o.overflow > 0) return false; if (!o.gaps.every(g => g >= 8)) return false; if (!o.tankGaps.flat().every(g => g >= 8)) return false; if (k.startsWith('compact/')) { if (o.items > 3) return false; if (!o.smallOverflow.every(x => x <= 0)) return false; } return true; } catch (e) { return false; } });
        const viewsOk = ['session', 'career', 'mini', 'tanks', 'main'].every(v => viewResults[v] === v);
        const opOk = [0, 0.25, 0.5, 0.75, 1].every(v => { try { return JSON.parse(opSweep[v]).stored === v; } catch (e) { return false; } });
        const op0 = (() => { try { const o = JSON.parse(opSweep[0]); return o.html === 'rgba(16, 22, 31, 0)'; } catch (e) { return false; } })();
        // 2.2.2: кнопка ИИ-анализа переехала из карточки превью в модалку
        // разбора — в превью её больше нет (проверяется тестом 2.2.2 smart).
        const smartOk = smartSession.count === 1 && smartStats.count === 0;
        console.log('[TEST] 2.2.1 PASS=', JSON.stringify({ version: APP_VERSION === '2.2.1', views: viewsOk, layout: layoutOk, opacity: opOk, opacity0: op0, smart: smartOk }));
        console.log('[TEST] 2.2.1 errs=', JSON.stringify({ main: (typeof window !== 'undefined' && window.__errs) || [], widget: await wjs(`JSON.stringify(window.__errs || [])`) }));
        store.lastSeenVersion = APP_VERSION; saveStore();
      } catch (e) {
        console.log('[TEST] 2.2.1 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_2_2) {
    // TEST ONLY (2.2.2): виджет — ровная раскладка, строка сессии без
    // танка, прозрачность до окна, кнопка разворота и смена размера на
    // плашке; «Умный разбор» — компактная модалка; медали без ID;
    // копирайт в подвале и «Лицензии». Без сети.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
        store.session = { startedAt: new Date(Date.now() - 3600000).toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [];
        store.mode = 'regular'; store.period = 'all';
        store.lastSeenVersion = APP_VERSION;
        store.sessionTanks = null; // не поле store: getState берёт танки сессии из trackingView
        store.tracking = { accountId: 596244581, startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me' };
        trackingView = { startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', battles: 8, wins: 6, winrate: 75, damage: 22400, avgDamage: 2800, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }, { tankId: 59537, name: 'Charlemagne', battles: 4, wins: 2, winrate: 50, damage: 7600, avgDamage: 1900, tier: 8, nation: 'european', type: 'heavyTank', mastery: 0 }], total: { battles: 12, wins: 8, damage: 30000, winrate: 66.67 }, hasBattles: true, updatedAt: Date.now() };
        store.lastBattle = { id: 'b1', battles: 1, damage: 2400, win: true, at: new Date().toISOString() };
        store.topTanks = [{ tankId: 7169, name: 'IS-7', battles: 50, winrate: 70, type: 'heavyTank', avgDamage: 2200 }, { tankId: 3089, name: 'L.Tr.', battles: 5, winrate: 40, type: 'lightTank', avgDamage: 900 }];
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`load()`); await sleep(600);
        // 1) Версия везде 2.2.2.
        console.log('[TEST] 2.2.2 version=', JSON.stringify({ app: APP_VERSION, pkg: JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version, state: await js(`window.blitz.getState().then(s=>s.version)`) }));
        // 2) Миграция с 2.2.1: галочка танка сбрасывается в выкл,
        // грязные имена медалей чистятся (и в achMeta, и в списке).
        store.settings.widgetShowTank = true;
        store.achMeta = { medalCrucialContribution: { id: 'medalCrucialContribution', name: '«Решающий вклад» (medalCrucialContribution)', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 1 }, jointVictory: { id: 'jointVictory', name: '«Совместная победа»', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 2 }, punisher: { id: 'punisher', name: '«Мститель»', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 3 } };
        store.achievements = { accountId: 596244581, list: [{ id: 'medalCrucialContribution', name: '«Решающий вклад» (medalCrucialContribution)', description: '', condition: '', image: null, imageBig: 'https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/medalCrucialContribution.png', fbImage: null, section: 'battle', order: 1, count: 3, maxSeries: null }, { id: 'jointVictory', name: '«Совместная победа»', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 2, count: 1, maxSeries: null }, { id: 'punisher', name: '«Мститель»', description: '', condition: '', image: null, imageBig: null, fbImage: null, section: 'battle', order: 3, count: 2, maxSeries: null }], total: 6, kinds: 3, sections: {}, fetchedAt: Date.now(), error: null };
        saveStore();
        const mig222 = migrateStore222();
        console.log('[TEST] 2.2.2 migrate=', JSON.stringify({ migrated: mig222, showTank: store.settings.widgetShowTank, metaName: store.achMeta.medalCrucialContribution.name, listName: store.achievements.list[0].name, cleanUnit: cleanAchName('«Братья по оружию» (medalBrothersInArms)'), cleanNoParen: cleanAchName('«Совместная победа»'), cleanMastery: cleanAchName('Знак классности \n«Мастер» (markOfMastery)'), fbJoint: ACH_IMG_FALLBACK['jointVictory'] || null, fbPunisher: ACH_IMG_FALLBACK['punisher'] || null }));
        broadcast(); await sleep(800);
        // 3) Медали в DOM: имена без '(medal…', звёзды у двух медалей.
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        const medalsDom = await js(`JSON.stringify((function(){var names=[...document.querySelectorAll('.ach-item .ach-name')].map(function(e){return e.textContent;}); var tips=[...document.querySelectorAll('.ach-item')].map(function(e){return e.getAttribute('data-tip')||'';}); var stars=[...document.querySelectorAll('.ach-item')].filter(function(it){return !it.querySelector('img');}).map(function(it){return it.textContent.slice(0,24);}); return {names: names, anyId: names.some(function(n){return n.indexOf('(medal')>=0;}) || tips.some(function(t){return t.indexOf('(medal')>=0;}), stars: stars};})())`);
        console.log('[TEST] 2.2.2 medals-dom=', medalsDom);
        // 4) Копирайт: подвал главного окна на двух вкладках + «Лицензия».
        const footMain = await js(`JSON.stringify((function(){var f=document.querySelector('.app-foot'); return f ? f.textContent : null;})())`);
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const footSession = await js(`JSON.stringify((function(){var f=document.querySelector('.app-foot'); return f ? f.textContent : null;})())`);
        await js(`(function(){var b=document.getElementById('btnSettings'); if(b) b.click(); return 1;})()`); await sleep(700);
        await js(`(function(){var t=document.querySelector('#setModal [data-settab="license"]'); if(t) t.click(); return 1;})()`); await sleep(500);
        const licFoot = await js(`JSON.stringify(document.body.textContent.includes('© 2026 Atomscar. Все права защищены.'))`);
        await js(`(function(){var b=document.getElementById('btnSetCloseX'); if(b) b.click(); return 1;})()`); await sleep(500);
        console.log('[TEST] 2.2.2 copyright=', JSON.stringify({ footMain, footSession, licTab: licFoot }));
        // 5) «Умный разбор»: на вкладке «Сессия» — короткая карточка,
        // полный текст — только в компактной модалке по центру.
        const smartPrev = await js(`JSON.stringify((function(){var cards=[...document.querySelectorAll('.card')].filter(function(c){return c.textContent.includes('Умный разбор');}); var c=cards[0]; if(!c) return {found:0}; return {found:cards.length, hasOpen: !!document.getElementById('btnOpenSmart'), noFullText: !c.textContent.includes('Что улучшить')};})())`);
        await js(`(function(){var b=document.getElementById('btnOpenSmart'); if(b) b.click(); return 1;})()`); await sleep(700);
        const smartModal = await js(`JSON.stringify((function(){var ov=document.getElementById('smartOverlay'); if(!ov) return {open:false}; var m=ov.querySelector('.wn-modal'); var r=m.getBoundingClientRect(); var or=ov.getBoundingClientRect(); return {open:true, w: Math.round(r.width), h: Math.round(r.height), centered: Math.abs((r.left + r.width/2) - (or.left + or.width/2)) < 3, hasClose: !!document.getElementById('btnSmartCloseX'), hasGood: ov.textContent.includes('Хорошо'), hasAiBtn: !!document.getElementById('btnAiAnalyze')};})())`);
        broadcast(); await sleep(600);
        const smartSurvives = await js(`JSON.stringify(!!document.getElementById('smartOverlay'))`);
        await js(`(function(){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return 1;})()`); await sleep(600);
        const smartClosed = await js(`JSON.stringify(!document.getElementById('smartOverlay'))`);
        console.log('[TEST] 2.2.2 smart=', JSON.stringify({ prev: smartPrev, modal: smartModal, survivesBroadcast: smartSurvives, closedByEsc: smartClosed }));
        // 6) Виджет: раскладка, подстрока без танка, разворот, размер,
        // прозрачность (окно + computed + персистентность).
        setWidgetMode(true); await sleep(1500);
        const winBg = (() => { try { return widgetWin ? widgetWin.getBackgroundColor() : null; } catch (e) { return 'ERR:' + e.message; } })();
        // Проба геттера: сохраняет ли getBackgroundColor альфу? Ставим
        // полупрозрачный цвет и читаем обратно, потом возвращаем #00000000.
        const winBgProbe = (() => { try { widgetWin.setBackgroundColor('#8000FF00'); const back = widgetWin.getBackgroundColor(); widgetWin.setBackgroundColor('#00000000'); return { set: '#8000FF00', back, restored: widgetWin.getBackgroundColor() }; } catch (e) { return 'ERR:' + e.message; } })();
        console.log('[TEST] 2.2.2 widget-winbg=', JSON.stringify({ winBg, probe: winBgProbe }));
        // Вид «Сессия по танкам» при выключенной галочке недоступен:
        // setWidgetView его не показывает (проверяем ОТОБРАЖЕНИЕ —
        // блока танков нет, плашка говорит «Основной»).
        await wjs(`window.blitz.setWidgetView('tanks')`); await sleep(600);
        const tanksHidden = await wjs(`JSON.stringify({tanksBlock: !!document.querySelector('.w-tanks'), stripTitle: (document.querySelector('.w-strip')||{title:''}).title})`);
        await wjs(`window.blitz.saveSettings({widgetShowTank:true})`); await sleep(600);
        await wjs(`window.blitz.setWidgetView('tanks')`); await sleep(600);
        const tanksShown = await wjs(`JSON.stringify({tanksBlock: !!document.querySelector('.w-tanks'), rows: document.querySelectorAll('.w-tank-row').length, stripTitle: (document.querySelector('.w-strip')||{title:''}).title})`);
        console.log('[TEST] 2.2.2 widget-tanks-view=', JSON.stringify({ hiddenWhenOff: tanksHidden, shownWhenOn: tanksShown }));
        // Раскладка по размерам x видам + выравнивание подстроки.
        const layoutResults = {};
        const alignResults = {};
        const tankLabelResults = {};
        for (const sz of ['wide', 'medium', 'compact']) {
          await wjs(`window.blitz.saveSettings({widgetSize:'${sz}'})`); await sleep(700);
          for (const v of ['main', 'session', 'career', 'mini', 'tanks']) {
            await wjs(`window.blitz.setWidgetView('${v}')`); await sleep(500);
            layoutResults[sz + '/' + v] = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); if(!strip) return {noStrip:1}; var items=[...strip.querySelectorAll('.w-item')]; var gaps=[]; for(var i=1;i<items.length;i++){var a=items[i-1].getBoundingClientRect(), b=items[i].getBoundingClientRect(); gaps.push(Math.round(b.left-a.right));} var tanks=[...document.querySelectorAll('.w-tank-row')].map(function(r){var nums=[...r.querySelectorAll('.num')].filter(function(n){return n.getBoundingClientRect().width>0;}); var g=[]; for(var j=1;j<nums.length;j++){var x=nums[j-1].getBoundingClientRect(), y=nums[j].getBoundingClientRect(); g.push(Math.round(y.left-x.right));} return g;}); var labels=items.map(function(it){var l=it.querySelector('.lab'); return l?l.textContent:'';}); var tanksInfo=null; var tb=document.querySelector('.w-tanks'); if(tb){tanksInfo={overflow: tb.scrollWidth-tb.clientWidth, rows: [...document.querySelectorAll('.w-tank-row')].map(function(r){return [...r.querySelectorAll('.num')].filter(function(n){return n.getBoundingClientRect().width>0;}).length;})};} return {overflow: strip.scrollWidth - strip.clientWidth, items: items.length, gaps: gaps, tankGaps: tanks, labels: labels, tanks: tanksInfo};})())`);
            alignResults[sz + '/' + v] = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); var sub=document.querySelector('.w-sub'); if(!strip||!sub) return {noSub: !sub}; var first=strip.querySelector('.w-item'); var span=sub.querySelector('span'); var d=first&&span?Math.round(span.getBoundingClientRect().left-first.getBoundingClientRect().left):null; var div=getComputedStyle(sub).borderTopWidth; return {alignDx: d, divider: div, subText: sub.textContent, hasTank: sub.textContent.indexOf('Танк:')>=0, subOverflow: sub.scrollWidth - sub.clientWidth};})())`);
            // 2.2.2: название танка — ТОЛЬКО в виде «Сессия по танкам»,
            // в списке танков. В плашке и в строке сессии его нет ни в
            // одном виде и размере; в остальных видах нет и блока танков.
            tankLabelResults[sz + '/' + v] = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); var sub=document.querySelector('.w-sub'); var tb=document.querySelector('.w-tanks'); var bad=['Танк:','Charlemagne','ИС-7']; function hasBad(el){if(!el) return false; var t=el.innerText||el.textContent||''; return bad.some(function(b){return t.indexOf(b)>=0;});} return {stripBad: hasBad(strip), subBad: hasBad(sub), tanksBlock: !!tb, tanksHasIS7: tb?((tb.innerText||'').indexOf('ИС-7')>=0):false, tanksHasCharlemagne: tb?((tb.innerText||'').indexOf('Charlemagne')>=0):false};})())`);
          }
        }
        console.log('[TEST] 2.2.2 widget-layout=', JSON.stringify(layoutResults));
        console.log('[TEST] 2.2.2 widget-align=', JSON.stringify(alignResults));
        console.log('[TEST] 2.2.2 widget-tanklabel=', JSON.stringify(tankLabelResults));
        // Кнопки на плашке: разворот и смена размера — видны всегда,
        // во всех видах и размерах, включая компактный.
        const btnsResults = {};
        for (const sz of ['wide', 'medium', 'compact']) {
          await wjs(`window.blitz.saveSettings({widgetSize:'${sz}'})`); await sleep(700);
          for (const v of ['main', 'session', 'career', 'mini', 'tanks']) {
            await wjs(`window.blitz.setWidgetView('${v}')`); await sleep(500);
            btnsResults[sz + '/' + v] = await wjs(`JSON.stringify((function(){function vis(id){var el=document.getElementById(id); if(!el) return {exists:false}; var r=el.getBoundingClientRect(); var cs=getComputedStyle(el); return {exists:true, w: Math.round(r.width), op: cs.opacity, inBtns: !!el.closest('.w-btns')};} return {full: vis('wFull'), size: vis('wSizeCycle')};})())`);
          }
        }
        console.log('[TEST] 2.2.2 widget-btns=', JSON.stringify(btnsResults));
        // Разворот: клик по ⤢ возвращает полное окно.
        await wjs(`window.blitz.setWidgetView('main')`); await sleep(500);
        await wjs(`(function(){var b=document.getElementById('wFull'); if(b) b.click(); return 1;})()`); await sleep(900);
        const expanded = { mainVisible: mainWin ? mainWin.isVisible() : null, widgetVisible: widgetWin ? widgetWin.isVisible() : null };
        console.log('[TEST] 2.2.2 widget-expand=', JSON.stringify(expanded));
        setWidgetMode(true); await sleep(1200);
        // Смена размера по кругу одной кнопкой, старт — средний:
        // 440 -> 560 -> 360 -> 440.
        await wjs(`window.blitz.saveSettings({widgetSize:'medium'})`); await sleep(700);
        const sizeCycle = [];
        for (let i = 0; i < 3; i++) {
          await wjs(`(function(){var b=document.getElementById('wSizeCycle'); if(b) b.click(); return 1;})()`); await sleep(800);
          sizeCycle.push({ w: widgetWin ? widgetWin.getSize()[0] : null, size: store.settings.widgetSize });
        }
        console.log('[TEST] 2.2.2 widget-sizecycle=', JSON.stringify(sizeCycle));
        await wjs(`window.blitz.saveSettings({widgetSize:'medium'})`); await sleep(600);
        // Прозрачность: прогон 0/50/100 — computed + окно + диск.
        const opSweep = {};
        for (const v of [0, 0.5, 1]) {
          await wjs(`window.blitz.saveSettings({widgetOpacity:${v}})`); await sleep(600);
          let savedOnDisk = null;
          try { savedOnDisk = JSON.parse(fs.readFileSync(storePath, 'utf8')).settings.widgetOpacity; } catch (e) { savedOnDisk = 'ERR'; }
          opSweep[v] = await wjs(`JSON.stringify({stored: ${store.settings.widgetOpacity}, disk: ${savedOnDisk}, body: getComputedStyle(document.body).backgroundColor, strip: getComputedStyle(document.querySelector('.w-strip')).backgroundColor, html: getComputedStyle(document.documentElement).backgroundColor})`);
        }
        console.log('[TEST] 2.2.2 widget-opacity-sweep=', JSON.stringify(opSweep));
        // Пиксели окна (capturePage): альфа фона реально 0/128/255.
        // Проба именно композитора, а не computed-стилей.
        const capAlpha = {};
        for (const v of [0, 0.5, 1]) {
          await wjs(`window.blitz.saveSettings({widgetOpacity:${v}})`); await sleep(600);
          try {
            const img = await widgetWin.capturePage();
            const sz = img.getSize();
            const buf = img.toBitmap();
            const px = (x, y) => { const i = (y * sz.width + x) * 4; return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]; };
            capAlpha[v] = { size: sz, samples: { tl: px(2, 2), tr: px(sz.width - 3, 2), bl: px(2, sz.height - 3) } };
          } catch (e) { capAlpha[v] = 'ERR:' + e.message; }
        }
        console.log('[TEST] 2.2.2 widget-capture-alpha=', JSON.stringify(capAlpha));
        // При 0% — ни один слой окна не красится непрозрачно.
        await wjs(`window.blitz.saveSettings({widgetOpacity:0})`); await sleep(600);
        const opaqueLayers = await wjs(`JSON.stringify((function(){function alpha(bg){var m=bg.match(/rgba?\\(([^)]+)\\)/); if(!m) return null; var p=m[1].split(',').map(function(s){return parseFloat(s);}); return p.length>3?p[3]:1;} var out={}; ['documentElement','body'].forEach(function(k){out[k]=alpha(getComputedStyle(document[k==='body'?'body':'documentElement']).backgroundColor);}); var app=document.getElementById('app'); out.app=app?alpha(getComputedStyle(app).backgroundColor):null; var strip=document.querySelector('.w-strip'); out.strip=strip?alpha(getComputedStyle(strip).backgroundColor):null; var sub=document.querySelector('.w-sub'); out.sub=sub?alpha(getComputedStyle(sub).backgroundColor):null; var cv=document.getElementById('bgFx'); out.bgFx=cv?alpha(getComputedStyle(cv).backgroundColor):null; return out;})())`);
        console.log('[TEST] 2.2.2 widget-opacity-layers0=', opaqueLayers);
        // Применяется при запуске: свежий load() с сохранённым 0.
        await wjs(`load()`); await sleep(800);
        const opAfterLoad = await wjs(`JSON.stringify({html: getComputedStyle(document.documentElement).backgroundColor})`);
        console.log('[TEST] 2.2.2 widget-opacity-afterload=', opAfterLoad);
        // Путь через шестерёнку: ползунок 50% — сразу и в store.
        await wjs(`(function(){var b=document.getElementById('wGear'); if(b) b.click(); return 1;})()`); await sleep(700);
        await wjs(`(function(){var s=document.getElementById('wSetOpacity'); if(!s) return 'no-slider'; s.value=50; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); return 'set-50';})()`); await sleep(900);
        const gearOp = await wjs(`JSON.stringify({stored: ${store.settings.widgetOpacity}, html: getComputedStyle(document.documentElement).backgroundColor})`);
        console.log('[TEST] 2.2.2 widget-opacity-gear=', gearOp);
        // Галочка «Средний урон» по умолчанию включена; выключение —
        // единственный способ скрыть с/у с плашки и из строки сессии.
        // Вид сейчас «Основной», размер средний (после sizeCycle).
        const gearDmgDefault = await wjs(`JSON.stringify((function(){var cb=document.querySelector('#wPanelRoot [data-wstat="damage"]'); return cb ? cb.checked : null;})())`);
        await wjs(`(function(){var cb=document.querySelector('#wPanelRoot [data-wstat="damage"]'); if(!cb) return 'no-cb'; cb.checked=false; cb.dispatchEvent(new Event('change',{bubbles:true})); return 'unchecked';})()`); await sleep(900);
        const gearDmgOff = await wjs(`JSON.stringify({labels: [...document.querySelectorAll('.w-strip .w-item .lab')].map(e=>e.textContent), sub: (document.querySelector('.w-sub')||{textContent:''}).textContent})`);
        await wjs(`(function(){var cb=document.querySelector('#wPanelRoot [data-wstat="damage"]'); if(!cb) return 'no-cb'; cb.checked=true; cb.dispatchEvent(new Event('change',{bubbles:true})); return 'checked';})()`); await sleep(900);
        const gearDmgOn = await wjs(`JSON.stringify({labels: [...document.querySelectorAll('.w-strip .w-item .lab')].map(e=>e.textContent), sub: (document.querySelector('.w-sub')||{textContent:''}).textContent})`);
        console.log('[TEST] 2.2.2 widget-gear-damage=', JSON.stringify({ def: gearDmgDefault, off: gearDmgOff, on: gearDmgOn }));
        await wjs(`(function(){var b=document.getElementById('wSetClose'); if(b) b.click(); return 1;})()`); await sleep(500);
        await wjs(`window.blitz.saveSettings({widgetOpacity:0.92, widgetShowTank:false})`); await sleep(400);
        // Итоги.
        const layoutOk = Object.entries(layoutResults).every(([k, rj]) => { try { const o = JSON.parse(rj); if (o.noStrip) return false; if (o.overflow > 0) return false; if (!o.gaps.every(g => g >= 8)) return false; if (!o.tankGaps.flat().every(g => g >= 8)) return false; if (k.startsWith('compact/')) { if (o.items > 3) return false; } return true; } catch (e) { return false; } });
        // 2.2.2: с/у — в каждом виде × каждом размере; в строке сессии —
        // «ср. урон 2 814» (сессия теста: 12 боёв; урон берётся из дельты
        // карьеры: 1841×29209 − 53 740 000 = 33 769 → 2 814), без
        // переполнения строки; название танка — только в списке танков.
        const dmgOk = Object.entries(layoutResults).every(([k, rj]) => { try { const o = JSON.parse(rj); return o.labels && o.labels.indexOf('Ср. урон') >= 0; } catch (e) { return false; } });
        // 2.2.3: в виде «Сессия по танкам» строки под плашкой больше нет
        // (шапка уже показывает те же цифры сессии) — для /tanks
        // отсутствие строки ожидается, а не считается провалом.
        const subDmgOk = Object.entries(alignResults).every(([k, rj]) => { try { if (k.endsWith('/tanks') || k.endsWith('/session')) return JSON.parse(rj).noSub === true; const o = JSON.parse(rj); if (o.noSub) return false; if (o.subOverflow > 0) return false; return typeof o.subText === 'string' && o.subText.indexOf('ср. урон') >= 0 && o.subText.replace(/\s/g, '').indexOf('2500') >= 0; } catch (e) { return false; } });
        const tankLabelOk = Object.entries(tankLabelResults).every(([k, rj]) => { try { const o = JSON.parse(rj); if (o.stripBad || o.subBad) return false; if (k.endsWith('/tanks')) return o.tanksBlock === true && o.tanksHasIS7 === true && o.tanksHasCharlemagne === true; return o.tanksBlock === false; } catch (e) { return false; } });
        const gearDmgOk = (() => { try { if (JSON.parse(gearDmgDefault) !== true) return false; const off = JSON.parse(gearDmgOff), on = JSON.parse(gearDmgOn); if (off.labels.indexOf('Ср. урон') >= 0) return false; if (off.sub.indexOf('ср. урон') >= 0) return false; if (on.labels.indexOf('Ср. урон') < 0) return false; if (on.sub.indexOf('ср. урон') < 0) return false; return true; } catch (e) { return false; } })();
        const tanksDmgOk = ['wide/tanks', 'medium/tanks', 'compact/tanks'].every(k => { try { const o = JSON.parse(layoutResults[k]); return o.labels && o.labels.indexOf('Ср. урон') >= 0 && o.tanks && o.tanks.overflow === 0 && o.tanks.rows.length === 2 && o.tanks.rows.every(n => n === 3); } catch (e) { return false; } });
        const alignOk = Object.entries(alignResults).every(([k, rj]) => { try { const o = JSON.parse(rj); if (k.endsWith('/tanks') || k.endsWith('/session')) return o.noSub === true; if (o.noSub) return false; if (o.hasTank) return false; if (Math.abs(o.alignDx) > 2) return false; if (o.divider !== '1px') return false; return true; } catch (e) { return false; } });
        const btnsOk = Object.entries(btnsResults).every(([k, rj]) => { try { const o = JSON.parse(rj); return o.full.exists && o.full.w > 0 && o.full.op === '1' && !o.full.inBtns && o.size.exists && o.size.w > 0 && o.size.op === '1' && !o.size.inBtns; } catch (e) { return false; } });
        const expandOk = expanded.mainVisible === true && expanded.widgetVisible === false;
        const sizeOk = sizeCycle.length === 3 && sizeCycle[0].w === 560 && sizeCycle[0].size === 'wide' && sizeCycle[1].w === 360 && sizeCycle[1].size === 'compact' && sizeCycle[2].w === 440 && sizeCycle[2].size === 'medium';
        const opOk = [0, 0.5, 1].every(v => { try { const o = JSON.parse(opSweep[v]); return o.stored === v && o.disk === v; } catch (e) { return false; } });
        const op0 = (() => { try { const o = JSON.parse(opSweep[0]); return o.html === 'rgba(16, 22, 31, 0)'; } catch (e) { return false; } })();
        const op50 = (() => { try { const o = JSON.parse(opSweep[0.5]); return o.html === 'rgba(16, 22, 31, 0.5)'; } catch (e) { return false; } })();
        const layersOk = (() => { try { const o = JSON.parse(opaqueLayers); return Object.values(o).every(a => a === 0); } catch (e) { return false; } })();
        const loadOk = (() => { try { const o = JSON.parse(opAfterLoad); return o.html === 'rgba(16, 22, 31, 0)'; } catch (e) { return false; } })();
        const gearOk = (() => { try { const o = JSON.parse(gearOp); return o.stored === 0.5 && o.html === 'rgba(16, 22, 31, 0.5)'; } catch (e) { return false; } })();
        const tanksOk = (() => { try { const h = JSON.parse(tanksHidden), s = JSON.parse(tanksShown); return h.tanksBlock === false && String(h.stripTitle).indexOf('Основной') >= 0 && s.tanksBlock === true && s.rows === 2; } catch (e) { return false; } })();
        const winBgOk = (() => { try { const kept = winBgProbe && winBgProbe.back === '#8000FF00'; return kept ? winBg === '#00000000' : winBg === '#000000'; } catch (e) { return false; } })();
        const capOk = (() => {
          try {
            // Альфа-позиция — по углу bl (там был чистый фон, 0/255 точно).
            const pos = [0, 1, 2, 3].find(i => capAlpha[0].samples.bl[i] <= 2 && capAlpha[1].samples.bl[i] === 255);
            if (pos == null) return false;
            for (const p of ['tl', 'tr', 'bl']) {
              if (capAlpha[0].samples[p][pos] > 2) return false;
              const a5 = capAlpha[0.5].samples[p][pos];
              if (a5 < 120 || a5 > 135) return false;
              if (capAlpha[1].samples[p][pos] !== 255) return false;
            }
            const rest = [0, 1, 2, 3].filter(i => i !== pos).map(i => capAlpha[1].samples.bl[i]).sort((a, b) => a - b);
            return JSON.stringify(rest) === JSON.stringify([16, 22, 31]);
          } catch (e) { return false; }
        })();
        const medalsOk = (() => { try { const o = JSON.parse(medalsDom); return o.anyId === false && o.names.includes('«Решающий вклад»') && o.stars.some(s => s.includes('Совместная победа')) && o.stars.some(s => s.includes('Мститель')); } catch (e) { return false; } })();
        const copyrightOk = (() => { try { return JSON.parse(footMain) === '© 2026 Atomscar. Все права защищены.' && JSON.parse(footSession) === '© 2026 Atomscar. Все права защищены.' && JSON.parse(licFoot) === true; } catch (e) { return false; } })();
        const smartOk = (() => { try { const p = JSON.parse(smartPrev), m = JSON.parse(smartModal); return p.found === 1 && p.hasOpen === true && p.noFullText === true && m.open === true && m.w <= 702 && m.centered === true && m.hasClose === true && m.hasGood === true && m.hasAiBtn === true && JSON.parse(smartSurvives) === true && JSON.parse(smartClosed) === true; } catch (e) { return false; } })();
        console.log('[TEST] 2.2.2 PASS=', JSON.stringify({ version: APP_VERSION === '2.2.2', migrate: mig222 === true && store.settings.widgetShowTank === false, medals: medalsOk, copyright: copyrightOk, smart: smartOk, layout: layoutOk, damage: dmgOk, subDamage: subDmgOk, tankLabel: tankLabelOk, gearDamage: gearDmgOk, align: alignOk, btns: btnsOk, expand: expandOk, sizeCycle: sizeOk, opacity: opOk, opacity0: op0, opacity50: op50, layers0: layersOk, afterLoad: loadOk, gear: gearOk, tanksView: tanksOk, tanksDmg: tanksDmgOk, winBg: winBgOk, captureAlpha: capOk }));
        console.log('[TEST] 2.2.2 errs=', JSON.stringify({ main: (typeof window !== 'undefined' && window.__errs) || [], widget: await wjs(`JSON.stringify(window.__errs || [])`) }));
        store.lastSeenVersion = APP_VERSION; saveStore();
      } catch (e) {
        console.log('[TEST] 2.2.2 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_2_2_3) {
    // TEST ONLY (2.2.3): кнопки обновления — на ВСЕХ вкладках (баннер +
    // карточка в 2.2.2 рендерились только на «Статистике», а по умолчанию
    // открывается «Сессия» — кнопки OTA-обновления фактически не было);
    // клики реально вызывают обновление; колонка «Ср. урон» в таблице
    // «Сессия по танкам»; в виде виджета «Сессия по танкам» нет нижней
    // дублирующей строки сессии; плашка виджета никогда не белая
    // (светлая схема больше не красит её в rgba(238,241,245)); размер
    // шрифта виджета работает во всех размерах, цифры не налезают.
    // Без сети (fetchJson — стаб, check/download — стабы).
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
        store.session = { startedAt: new Date(Date.now() - 3600000).toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [];
        store.mode = 'regular'; store.period = 'all';
        store.lastSeenVersion = APP_VERSION;
        store.tracking = { accountId: 596244581, startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me' };
        trackingView = { startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', battles: 8, wins: 6, winrate: 75, damage: 22400, avgDamage: 2800, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }, { tankId: 59537, name: 'Charlemagne', battles: 4, wins: 2, winrate: 50, damage: 7600, avgDamage: 1900, tier: 8, nation: 'european', type: 'heavyTank', mastery: 0 }], total: { battles: 12, wins: 8, damage: 30000, winrate: 66.67 }, hasBattles: true, updatedAt: Date.now() };
        store.updateAvailable = { version: '9.9.9', releaseNotes: 'test', portable: false };
        updateCheckedThisSession = true; // 2.2.3: сид симулирует проверку, подтвердившую обновление в этой сессии
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        await js(`window.blitz.saveSettings({widgetOpacity:0.92, colorScheme:'dark', widgetSize:'medium', widgetFontSize:'medium'})`); await sleep(600);
        await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`load()`); await sleep(600);
        // 1) Версия 2.2.3 везде.
        console.log('[TEST] 2.2.3 version=', JSON.stringify({ app: APP_VERSION, pkg: JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version, state: await js(`window.blitz.getState().then(s=>s.version)`) }));
        // 2) Кнопки обновления — на всех вкладках (по умолчанию «Сессия»).
        // 2.2.3: единая полоска — в состоянии «обновление найдено и
        // проверено» это БАННЕР (btnInstallUpd, без btnCheckUpd и без
        // btnOpenUpdLog — они только в компактной карточке); btnCheckUpd
        // появляется после скрытия баннера (✕) или когда проверки ещё
        // не было. Поэтому presence проверяет баннер, а не кнопку
        // проверки.
        const presence = () => js(`JSON.stringify({refresh: !!document.getElementById('btnRefresh'), checkUpd: !!document.getElementById('btnCheckUpd'), checkTxt: (document.getElementById('btnCheckUpd')||{textContent:''}).textContent, installUpd: !!document.getElementById('btnInstallUpd'), bannerTxt: (document.querySelector('.upd b')||{textContent:''}).textContent, updLog: !!document.getElementById('btnOpenUpdLog'), sessTanksRefresh: !!document.getElementById('btnRefreshSessionTanks'), loadVeh: !!document.getElementById('btnLoadVehicles')})`);
        const pSession = await presence();
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        const pMain = await presence();
        await js(`document.getElementById('tabVehicles').click();`); await sleep(900);
        const pVeh = await presence();
        console.log('[TEST] 2.2.3 presence=', JSON.stringify({ session: pSession, main: pMain, vehicles: pVeh }));
        // 3) Колонка «Ср. урон» в таблице «Сессия по танкам».
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const tanksAvg = await js(`JSON.stringify((function(){var t=document.querySelector('table.trk'); if(!t) return {noTable:1}; var ths=[...t.querySelectorAll('thead th')].map(function(e){return e.textContent;}); var rows=[...t.querySelectorAll('tbody tr')].map(function(r){return [...r.querySelectorAll('td')].map(function(c){return c.textContent.trim();});}); return {ths: ths, rows: rows};})())`);
        console.log('[TEST] 2.2.3 tanks-avg=', tanksAvg);
        // 4) Клики по кнопкам обновления (единая полоска): сначала
        // кнопка установки в баннере, затем ✕ скрывает баннер — и в
        // компактной полоске появляется «Обновить сейчас — версия 9.9.9».
        let dlCalled = 0;
        const origDownload = downloadAndInstallUpdate;
        downloadAndInstallUpdate = async () => { dlCalled++; return { ok: true, message: 'stub: установщик запущен' }; };
        store.updateAvailable = { version: '9.9.9', releaseNotes: 'test', portable: false }; broadcast(); await sleep(800);
        await js(`(function(){var b=document.getElementById('btnInstallUpd'); if(b) b.click(); return 1;})()`);
        // Текст в updPct появляется сразу после клика, но его может
        // стереть перерисовка (автопроверка обновлений через 8 с после
        // запуска) — опрашиваем до 1 с и берём первое непустое значение.
        let updPctTxt = '';
        for (let i = 0; i < 10 && !updPctTxt; i++) { await sleep(100); updPctTxt = await js(`(function(){var t=document.getElementById('updPct'); return t ? t.textContent : '';})()`); }
        const dlAfterBanner = dlCalled;
        await js(`(function(){var b=document.getElementById('btnUpdDismiss'); if(b) b.click(); return 1;})()`); await sleep(800);
        await js(`(function(){var b=document.getElementById('btnCheckUpd'); if(b) b.click(); return 1;})()`); await sleep(1200);
        const dlAfterCheck = dlCalled;
        downloadAndInstallUpdate = origDownload;
        store.updateAvailable = null; broadcast(); await sleep(800);
        let chkCalled = 0;
        const origCheck = checkForUpdates;
        checkForUpdates = async (manual) => { chkCalled++; updateCheckedThisSession = true; store.updateAvailable = { version: '9.9.9', releaseNotes: 'test', portable: false }; store.lastUpdateCheckMessage = 'Найдена версия 9.9.9!'; saveStore(); broadcast(); return { ok: true, update: store.updateAvailable }; };
        await js(`(function(){var b=document.getElementById('btnCheckUpd'); if(b) b.click(); return 1;})()`); await sleep(1200);
        // Баннер для 9.9.9 скрыт (✕ нажат выше), поэтому после повторной
        // проверки версия 9.9.9 видна в компактной полоске: btnCheckUpd
        // показывает «⬇ Обновить сейчас — версия 9.9.9».
        const checkLabel = await js(`(function(){var b=document.getElementById('btnCheckUpd'); return b ? b.textContent : null;})()`);
        checkForUpdates = origCheck;
        console.log('[TEST] 2.2.3 clicks=', JSON.stringify({ dlAfterCheck, dlAfterBanner, updPctTxt, chkCalled, checkLabel }));
        // 4d) btnRefresh в шапке — стаб account/info: +3 боя.
        // 4e) btnRefreshSessionTanks — стаб tanks/stats: 60 -> 63 боя.
        // 4f) btnLoadVehicles — тот же стаб tanks/stats + энциклопедия.
        const realFetch = fetchJson;
        let stubBattles = 60;
        fetchJson = async (url) => {
          if (String(url).includes('/account/info/')) return JSON.stringify({ status: 'ok', data: { '596244581': { nickname: 'Me', updated_at: Math.floor(Date.now() / 1000), statistics: { all: { battles: 29212, wins: 18100, losses: 11112, damage_dealt: 53800000, damage_received: 33000000, xp: 22700000, shots: 100000, hits: 84000, survived_battles: 13150, frags: 30100, spotted: 33300 }, rating: { battles: 0, wins: 0, damage_dealt: 0 } } } } });
          if (String(url).includes('/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', data: { '7169': { tank_id: 7169, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', images: {} } } });
          if (String(url).includes('/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 7169, all: { battles: stubBattles, wins: Math.round(stubBattles * 2 / 3), damage_dealt: stubBattles * 2000 } }] } });
          throw new Error('unexpected url in stub: ' + url);
        };
        const battlesBefore = store.career.regularBattles;
        await js(`(function(){var b=document.getElementById('btnRefresh'); if(b) b.click(); return 1;})()`); await sleep(1500);
        const refreshRes = { before: battlesBefore, after: store.career.regularBattles, lastFetchAt: !!store.lastFetchAt };
        store.tracking = null; trackingView = null; sessionTanksError = null;
        const rNoTrk = await refreshTracking(true);
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const tanksBtn = await js(`JSON.stringify({show: !!document.getElementById('btnShowSessionTanks'), refresh: !!document.getElementById('btnRefreshSessionTanks')})`);
        stubBattles = 63;
        await js(`(function(){var b=document.getElementById('btnRefreshSessionTanks'); if(b) b.click(); return 1;})()`); await sleep(1500);
        const tanksClick = { autostart: rNoTrk.ok, started: !!rNoTrk.started, btns: tanksBtn, msg: await js(`(function(){var m=document.getElementById('trkMsg'); return m ? m.textContent : null;})()`), rows: trackingView ? trackingView.rows.length : 0, rowBattles: trackingView && trackingView.rows[0] ? trackingView.rows[0].battles : null, rowAvg: trackingView && trackingView.rows[0] ? trackingView.rows[0].avgDamage : null };
        await js(`(function(){var b=document.getElementById('btnHideSessionTanks'); if(b) b.click(); return 1;})()`); await sleep(800);
        const hiddenState = await js(`JSON.stringify({show: !!document.getElementById('btnShowSessionTanks'), refresh: !!document.getElementById('btnRefreshSessionTanks')})`);
        await js(`(function(){var b=document.getElementById('btnRefreshSessionTanks'); if(b) b.click(); return 1;})()`); await sleep(1500);
        const hiddenRefresh = await js(`JSON.stringify({refresh: !!document.getElementById('btnRefreshSessionTanks'), msg: (document.getElementById('trkMsg')||{textContent:''}).textContent})`);
        await js(`document.getElementById('tabVehicles').click();`); await sleep(900);
        await js(`(function(){var b=document.getElementById('btnLoadVehicles'); if(b) b.click(); return 1;})()`); await sleep(1500);
        const vehClick = { hasIS7: JSON.parse(await js(`JSON.stringify(document.body.textContent.includes('IS-7') || document.body.textContent.includes('ИС-7'))`)), rows: vehiclesView ? vehiclesView.rows.length : 0, rowName: vehiclesView && vehiclesView.rows[0] ? vehiclesView.rows[0].name : null, tableText: await js(`JSON.stringify(((document.querySelector('table.trk')||{textContent:''}).textContent||'').slice(0, 200))`) };
        fetchJson = realFetch;
        console.log('[TEST] 2.2.3 refresh-clicks=', JSON.stringify({ refresh: refreshRes, tanks: tanksClick, hiddenState, hiddenRefresh, vehicles: vehClick }));
        // 5) Виджет: в виде «Сессия по танкам» нижней строки сессии нет,
        // шапка с цифрами есть; в остальных видах строка на месте.
        store.tracking = { accountId: 596244581, startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me' };
        trackingView = { startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', battles: 8, wins: 6, winrate: 75, damage: 22400, avgDamage: 2800, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }, { tankId: 59537, name: 'Charlemagne', battles: 4, wins: 2, winrate: 50, damage: 7600, avgDamage: 1900, tier: 8, nation: 'european', type: 'heavyTank', mastery: 0 }], total: { battles: 12, wins: 8, damage: 30000, winrate: 66.67 }, hasBattles: true, updatedAt: Date.now() };
        setWidgetMode(true); await sleep(1500);
        await wjs(`window.blitz.saveSettings({widgetShowSession:true, widgetShowTank:true})`); await sleep(700);
        await wjs(`window.blitz.setWidgetView('tanks')`); await sleep(600);
        const tanksSub = await wjs(`JSON.stringify({sub: !!document.querySelector('.w-sub'), labels: [...document.querySelectorAll('.w-strip .w-item .lab')].map(e=>e.textContent), tankRows: document.querySelectorAll('.w-tank-row').length})`);
        await wjs(`window.blitz.setWidgetView('main')`); await sleep(600);
        const mainSub = await wjs(`JSON.stringify({sub: !!document.querySelector('.w-sub'), subText: (document.querySelector('.w-sub')||{textContent:''}).textContent})`);
        await wjs(`window.blitz.setWidgetView('session')`); await sleep(600);
        const sessionSub = await wjs(`JSON.stringify({sub: !!document.querySelector('.w-sub')})`);
        console.log('[TEST] 2.2.3 widget-sub=', JSON.stringify({ tanks: tanksSub, main: mainSub, session: sessionSub }));
        // 6) Плашка никогда не белая: светлая схема + прозрачность.
        await wjs(`window.blitz.saveSettings({colorScheme:'light'})`); await sleep(900);
        const whiteProbe = {};
        for (const v of [0.92, 0, 0.5, 1]) {
          await wjs(`window.blitz.saveSettings({widgetOpacity:${v}})`); await sleep(600);
          whiteProbe[v] = await wjs(`JSON.stringify({html: getComputedStyle(document.documentElement).backgroundColor, strip: getComputedStyle(document.querySelector('.w-strip')).backgroundColor})`);
        }
        let capDark = null;
        try {
          await wjs(`window.blitz.saveSettings({widgetOpacity:1})`); await sleep(600);
          const img = await widgetWin.capturePage();
          const sz = img.getSize();
          const buf = img.toBitmap();
          const px = (x, y) => { const i = (y * sz.width + x) * 4; return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]; };
          capDark = { size: sz, tl: px(2, 2), bl: px(2, sz.height - 3) };
        } catch (e) { capDark = 'ERR:' + e.message; }
        console.log('[TEST] 2.2.3 white-strip=', JSON.stringify({ probe: whiteProbe, cap: capDark }));
        await wjs(`window.blitz.saveSettings({colorScheme:'dark', widgetOpacity:0.92})`); await sleep(600);
        // 7) Шрифт виджета: все размеры x все шрифты — computed,
        // переполнение плашки, налезание и обрезка цифр.
        const fontResults = {};
        for (const sz of ['compact', 'medium', 'wide']) {
          for (const f of ['small', 'medium', 'large']) {
            await wjs(`window.blitz.saveSettings({widgetSize:'${sz}', widgetFontSize:'${f}'})`); await sleep(700);
            await wjs(`window.blitz.setWidgetView('tanks')`); await sleep(500);
            fontResults[sz + '/' + f] = await wjs(`JSON.stringify((function(){var strip=document.querySelector('.w-strip'); if(!strip) return {noStrip:1}; var vals=[...strip.querySelectorAll('.w-item .val')]; var cs=vals.map(function(el){return getComputedStyle(el).fontSize;}); var rects=vals.map(function(el){var r=el.getBoundingClientRect(); return {l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), sw: el.scrollWidth, cw: el.clientWidth};}); var items=[...strip.querySelectorAll('.w-item')].map(function(el){var r=el.getBoundingClientRect(); return Math.round(r.width);}); var kids=[...strip.children].map(function(el){return {c: el.className||el.tagName, w: Math.round(el.getBoundingClientRect().width)};}); var overlap=false; for(var i=1;i<rects.length;i++){ if(rects[i].l < rects[i-1].r - 1) overlap=true; } var clip=rects.some(function(x){return x.sw > x.cw + 1;}); return {winW: window.innerWidth, fontSizes: cs, overflow: strip.scrollWidth - strip.clientWidth, overlap: overlap, clip: clip, rects: rects, items: items, kids: kids};})())`);
            fontResults[sz + '/' + f + '/winW'] = widgetWin ? widgetWin.getSize()[0] : null;
          }
        }
        await wjs(`window.blitz.saveSettings({widgetSize:'medium', widgetFontSize:'medium'})`); await sleep(600);
        console.log('[TEST] 2.2.3 fonts=', JSON.stringify(fontResults));
        // Итоги.
        const presenceOk = (() => { try { const s = JSON.parse(pSession), m = JSON.parse(pMain), v = JSON.parse(pVeh); return s.refresh && s.installUpd && s.bannerTxt.indexOf('9.9.9') >= 0 && s.sessTanksRefresh && m.refresh && m.installUpd && m.bannerTxt.indexOf('9.9.9') >= 0 && v.refresh && v.installUpd && v.bannerTxt.indexOf('9.9.9') >= 0 && v.loadVeh; } catch (e) { return false; } })();
        const clicksOk = dlAfterBanner === 1 && dlAfterCheck === 2 && updPctTxt === 'stub: установщик запущен' && chkCalled === 1 && checkLabel && checkLabel.indexOf('9.9.9') >= 0;
        const refreshOk = refreshRes.before === 29209 && refreshRes.after === 29212 && refreshRes.lastFetchAt === true;
        const tanksClickOk = tanksClick.autostart === true && tanksClick.started === true && tanksClick.rows === 1 && tanksClick.rowBattles === 3 && tanksClick.rowAvg === 2000 && typeof tanksClick.msg === 'string' && tanksClick.msg.indexOf('Обновлено:') === 0;
        const hiddenOk = (() => { try { const h = JSON.parse(hiddenState), r = JSON.parse(hiddenRefresh); return h.show === true && h.refresh === true && r.refresh === true && typeof r.msg === 'string' && r.msg.indexOf('Обновлено:') === 0; } catch (e) { return false; } })();
        const vehOk = vehClick.hasIS7 === true && vehClick.rows === 1;
        const tanksAvgOk = (() => { try { const o = JSON.parse(tanksAvg); if (!o.ths || o.ths.indexOf('Ср. урон') < 0) return false; if (!o.rows || o.rows.length !== 2) return false; const firstCells = o.rows.map((r) => r[0]); if (firstCells.some((c) => String(c).trim() === 'Всего')) return false; const is7 = o.rows.find((r) => String(r[0]).indexOf('ИС-7') >= 0 || String(r[0]).indexOf('IS-7') >= 0); const ch = o.rows.find((r) => String(r[0]).indexOf('Charlemagne') >= 0); return !!is7 && is7[is7.length - 1].replace(/\s/g, '') === '2800' && !!ch && ch[ch.length - 1].replace(/\s/g, '') === '1900'; } catch (e) { return false; } })();
        const subOk = (() => { try { const t = JSON.parse(tanksSub), m2 = JSON.parse(mainSub), s2 = JSON.parse(sessionSub); return t.sub === false && t.labels.indexOf('Ср. урон') >= 0 && t.tankRows === 2 && m2.sub === true && m2.subText.indexOf('Сессия:') >= 0 && s2.sub === false; } catch (e) { return false; } })();
        const whiteOk = (() => { try { const p = whiteProbe; const exp = { '0.92': 'rgba(16, 22, 31, 0.92)', '0': 'rgba(16, 22, 31, 0)', '0.5': 'rgba(16, 22, 31, 0.5)', '1': 'rgb(16, 22, 31)' }; for (const k of ['0.92', '0', '0.5', '1']) { const o = JSON.parse(p[k]); if (o.html !== exp[k]) return false; if (o.html.indexOf('238') >= 0) return false; } if (!capDark || typeof capDark === 'string') return false; for (const corner of ['tl', 'bl']) { const pxv = capDark[corner]; if (!pxv || pxv[0] > 60 || pxv[1] > 60 || pxv[2] > 60) return false; } return true; } catch (e) { return false; } })();
        const fontsOk = (() => { try { const exp = { small: '12px', medium: '14px', large: '18px' }; const winW = { compact: 360, medium: 440, wide: 560 }; for (const sz of ['compact', 'medium', 'wide']) for (const f of ['small', 'medium', 'large']) { const o = JSON.parse(fontResults[sz + '/' + f]); if (!o.fontSizes || !o.fontSizes.length) return false; if (!o.fontSizes.every((x) => x === exp[f])) return false; if (o.overflow > 0 || o.overlap !== false || o.clip !== false) return false; if (fontResults[sz + '/' + f + '/winW'] !== winW[sz]) return false; } return true; } catch (e) { return false; } })();
        console.log('[TEST] 2.2.3 PASS=', JSON.stringify({ version: APP_VERSION === '2.2.3', presence: presenceOk, clicks: clicksOk, refresh: refreshOk, tanksClick: tanksClickOk, hidden: hiddenOk, vehicles: vehOk, tanksAvg: tanksAvgOk, widgetSub: subOk, whiteStrip: whiteOk, fonts: fontsOk }));
        console.log('[TEST] 2.2.3 errs=', JSON.stringify({ main: (typeof window !== 'undefined' && window.__errs) || [], widget: await wjs(`JSON.stringify(window.__errs || [])`) }));
        store.lastSeenVersion = APP_VERSION; saveStore();
      } catch (e) {
        console.log('[TEST] 2.2.3 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }






  if (process.env.BLITZ_TEST_2_2_4) {
    // TEST ONLY (2.2.4, аудит точности): игровой день 05:00 + автосброс
    // сессии; флаги СССР/Китай; рекорды из истории боёв; турниры null;
    // ретраи 1/4/16 с + классификация ошибок; баннер «Показаны данные
    // от HH:MM»; лёгкий предзапрос last_battle_time (skip/full);
    // пометка «замечено позже»; обрезка снимков/истории до 120 дней;
    // видимая ошибка сохранения. Без сети (fetchJson — стаб).
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.serverSnapshots = null;
        store.lastSeenVersion = APP_VERSION;
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        // 1) Игровой день: 04:00 — ещё вчера, 06:00 — уже сегодня.
        const gd = (() => {
          const d4 = new Date(); d4.setHours(4, 0, 0, 0);
          const d6 = new Date(); d6.setHours(6, 0, 0, 0);
          const loc = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
          const yest = new Date(d4); yest.setDate(yest.getDate() - 1);
          return { at4: gameDayStr(d4.getTime()), exp4: loc(yest), at6: gameDayStr(d6.getTime()), exp6: loc(d6), now: gameDayStr(), shift: gameDayShift(gameDayStr(), -7) === gameDayStr(Date.now() - 7 * 86400000) };
        })();
        const gdOk = gd.at4 === gd.exp4 && gd.at6 === gd.exp6 && gd.shift === true;
        console.log('[TEST] 2.2.4 gameday=', JSON.stringify(gd), 'ok=', JSON.stringify(gdOk));
        // Карьера — через buildCareer из сырого account/info.
        const info = { nickname: 'Me', last_battle_time: 1700000000, statistics: { all: { battles: 29209, wins: 18095, damage_dealt: 53770000, damage_received: 33000000, xp: 22700000, shots: 100000, hits: 84000, survived_battles: 13150, frags: 30000, spotted: 33300 }, rating: { battles: 6893, wins: 4200, damage_dealt: 12000000, losses: 2693, mm_rating: 2345.5 } } };
        store.career = buildCareer(596244581, info);
        const tourOk = store.career.tournamentBattles === null && store.career.lastBattleTime === 1700000000 * 1000;
        console.log('[TEST] 2.2.4 career=', JSON.stringify({ tour: store.career.tournamentBattles, lbt: store.career.lastBattleTime }), 'ok=', JSON.stringify(tourOk));
        // 2) Автосброс сессии при смене игрового дня (сессия 30 ч назад).
        store.session = { startedAt: new Date(Date.now() - 30 * 3600000).toISOString(), gameDay: gameDayStr(Date.now() - 30 * 3600000), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        const stAfter = JSON.parse(await js(`window.blitz.getState().then(s=>JSON.stringify(s.session))`));
        // sessionStats() не отдаёт gameDay — проверяем его в store.
        const sesOk = stAfter.battles === 0 && stAfter.baseBattles === 29209 && store.session.gameDay === gameDayStr();
        console.log('[TEST] 2.2.4 session-reset=', JSON.stringify(stAfter), 'ok=', JSON.stringify(sesOk));
        // 3) Рекорды — только из одиночных боёв (агрегат 3 боя / 9000
        // урона рекордом стать не должен).
        store.battleHistory = [
          { at: new Date(Date.now() - 3600000).toISOString(), battles: 1, damage: 3200, wins: 1, frags: 5, xp: 1500, source: 'api', tank: '' },
          { at: new Date(Date.now() - 1800000).toISOString(), battles: 1, damage: 1800, wins: 0, frags: 2, xp: 900, source: 'api', tank: '' },
          { at: new Date(Date.now() - 900000).toISOString(), battles: 3, damage: 9000, wins: 2, source: 'api', tank: '' }
        ];
        store.maxBattleDamage = 0;
        store.career.recordDamage = null; store.career.recordFrags = null; store.career.recordXp = null;
        applyBattleRecords();
        const recOk = store.career.recordDamage === 3200 && store.career.recordFrags === 5 && store.career.recordXp === 1500;
        console.log('[TEST] 2.2.4 records=', JSON.stringify({ d: store.career.recordDamage, f: store.career.recordFrags, x: store.career.recordXp }), 'ok=', JSON.stringify(recOk));
        await js(`load()`); await sleep(800);
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        const recTxt = await js(`JSON.stringify(document.body.textContent)`);
        const recUiOk = recTxt.indexOf('Фраги 5') >= 0 && recTxt.indexOf('Фраги null') < 0 && recTxt.indexOf('Турниры: API не публикует') >= 0;
        console.log('[TEST] 2.2.4 records-ui=', JSON.stringify(recUiOk));
        // 4) Флаги: СССР — большая звезда по центру, Китай — маленькая
        // в углу + точки; SVG различаются.
        const flags = JSON.parse(await js(`JSON.stringify({ussr: nationFlagSvg('ussr'), china: nationFlagSvg('china')})`));
        const flagsOk = flags.ussr !== flags.china && flags.ussr.indexOf('9,1.2') >= 0 && flags.china.indexOf('3.2,1.2') >= 0 && flags.ussr.indexOf('СССР') >= 0 && flags.china.indexOf('Китай') >= 0;
        console.log('[TEST] 2.2.4 flags=', JSON.stringify({ ussr: flags.ussr.slice(0, 160), china: flags.china.slice(0, 160) }), 'ok=', JSON.stringify(flagsOk));
        // 5) Классификация ошибок + экспоненциальный backoff 1/4/16 с
        // (2.2.6, D-M1: с джиттером ±30% — границы теста 700–1300 /
        // 11200–20800 вместо 800–1500 / 14000–16500).
        recordApiError('account/info', null, new Error('socket hang up'));
        const eNet = Object.assign({}, store.lastApiError);
        recordApiError('account/info', { status: 'error', error: { code: 407, field: 'application_id', message: 'INVALID_APPLICATION_ID' } }, null);
        const eKey = Object.assign({}, store.lastApiError);
        recordApiError('account/info', null, new Error('HTTP 503'));
        const eDown = Object.assign({}, store.lastApiError);
        const clsOk = eNet.kind === 'no-network' && eNet.retryable === true && eKey.kind === 'bad-key' && eKey.retryable === false && eDown.kind === 'api-down' && eDown.retryable === true;
        console.log('[TEST] 2.2.4 classify=', JSON.stringify({ net: eNet, key: eKey, down: eDown }), 'ok=', JSON.stringify(clsOk));
        store.lastApiError = null;
        store.refreshRetryAttempt = 0; store.refreshRetryAt = null;
        const t0 = Date.now();
        scheduleStatsRetry();
        const step1 = { attempt: store.refreshRetryAttempt, delayMs: store.refreshRetryAt ? (new Date(store.refreshRetryAt).getTime() - t0) : null };
        clearStatsRetry();
        store.refreshRetryAttempt = 2;
        scheduleStatsRetry();
        const step3 = { attempt: store.refreshRetryAttempt, delayMs: store.refreshRetryAt ? (new Date(store.refreshRetryAt).getTime() - Date.now()) : null };
        clearStatsRetry();
        store.refreshRetryAttempt = 3;
        scheduleStatsRetry();
        const stepDone = { attempt: store.refreshRetryAttempt, at: store.refreshRetryAt };
        const retryOk = step1.attempt === 1 && step1.delayMs >= 700 && step1.delayMs <= 1300 && step3.attempt === 3 && step3.delayMs >= 11200 && step3.delayMs <= 20800 && stepDone.attempt === 0 && stepDone.at === null;
        console.log('[TEST] 2.2.4 retry=', JSON.stringify({ step1, step3, stepDone }), 'ok=', JSON.stringify(retryOk));
        // Баннер «Показаны данные от HH:MM» при ошибке.
        store.lastApiError = { at: new Date().toISOString(), method: 'account/info', kind: 'no-network', message: 'Нет сети — проверьте интернет: socket hang up', retryable: true };
        store.lastFetchAt = new Date(Date.now() - 60000).toISOString();
        await js(`load()`); await sleep(800);
        const bannerTxt = await js(`JSON.stringify(document.body.textContent)`);
        const bannerOk = bannerTxt.indexOf('Показаны данные от') >= 0;
        console.log('[TEST] 2.2.4 banner=', JSON.stringify(bannerOk));
        store.lastApiError = null;
        // 6) Лёгкий предзапрос: last_battle_time не изменился — skip;
        // изменился — полный запрос, +2 боя, пометка «замечено позже».
        const realFetch = fetchJson;
        let lightCalls = 0, fullCalls = 0;
        store.lastBattleTime = 1700000000 * 1000;
        lastApiFetch = 0;
        fetchJson = async (url) => {
          if (String(url).includes('last_battle_time')) { lightCalls++; return JSON.stringify({ status: 'ok', data: { '596244581': { last_battle_time: 1700000000, updated_at: 1700000000 } } }); }
          if (String(url).includes('/account/info/')) { fullCalls++; return JSON.stringify({ status: 'ok', data: { '596244581': { nickname: 'Me', updated_at: 1700000100, last_battle_time: 1700000100, statistics: { all: { battles: 29211, wins: 18096, losses: 11115, damage_dealt: 53774000, damage_received: 33001000, xp: 22701000, shots: 100010, hits: 84010, survived_battles: 13151, frags: 30002, spotted: 33301 }, rating: { battles: 6893, wins: 4200, damage_dealt: 12000000 } } } } }); }
          throw new Error('unexpected url in 2.2.4 stub: ' + url);
        };
        const rSkip = await refreshStats(true);
        const skipOk = rSkip && rSkip.ok === true && rSkip.skipped === true && lightCalls === 1 && fullCalls === 0 && store.career.regularBattles === 29209;
        console.log('[TEST] 2.2.4 light-skip=', JSON.stringify({ r: rSkip, light: lightCalls, full: fullCalls }), 'ok=', JSON.stringify(skipOk));
        lastApiFetch = Date.now() - 3600000; // перерыв в опросах 1 ч -> late
        fetchJson = async (url) => {
          if (String(url).includes('last_battle_time')) { lightCalls++; return JSON.stringify({ status: 'ok', data: { '596244581': { last_battle_time: 1700000200, updated_at: 1700000200 } } }); }
          if (String(url).includes('/account/info/')) { fullCalls++; return JSON.stringify({ status: 'ok', data: { '596244581': { nickname: 'Me', updated_at: 1700000200, last_battle_time: 1700000200, statistics: { all: { battles: 29211, wins: 18096, losses: 11115, damage_dealt: 53774000, damage_received: 33001000, xp: 22701000, shots: 100010, hits: 84010, survived_battles: 13151, frags: 30002, spotted: 33301 }, rating: { battles: 6893, wins: 4200, damage_dealt: 12000000 } } } } }); }
          throw new Error('unexpected url in 2.2.4 stub: ' + url);
        };
        const rFull = await refreshStats(true);
        const lastEntry = (store.battleHistory || [])[(store.battleHistory || []).length - 1];
        const fullOk = rFull && rFull.ok === true && !rFull.skipped && store.career.regularBattles === 29211 && store.lastBattleTime === 1700000200 * 1000 && lastEntry && lastEntry.battles === 2 && lastEntry.late === true;
        console.log('[TEST] 2.2.4 light-full=', JSON.stringify({ r: rFull, light: lightCalls, full: fullCalls, lastEntry }), 'ok=', JSON.stringify(fullOk));
        fetchJson = realFetch;
        // 7) Обрезка: 410 снимков + запись истории 130-дневной давности.
        // 2.2.5: снимки — 400 дней (было 120), чтобы окно «365 дней»
        // было достижимо; история боёв — по-прежнему 120 дней.
        const todayGd = gameDayStr();
        store.snapshots = [];
        for (let i = 0; i < 410; i++) store.snapshots.push({ date: gameDayShift(todayGd, -i), regularBattles: 29209 - i, wins: 18095 - i, damageDealt: 53770000 - i * 1800, accountId: 596244581 });
        store.snapshots.push({ date: gameDayShift(todayGd, -500), regularBattles: 29000, wins: 17900, damageDealt: 53000000, accountId: 596244581 });
        store.battleHistory.push({ at: new Date(Date.now() - 130 * 86400000).toISOString(), battles: 1, damage: 1000, wins: 1 });
        const pruned = pruneOldData();
        const pruneOk = pruned === true && store.snapshots.length <= 400 && !store.snapshots.some((x) => x.date < gameDayShift(todayGd, -400)) && !store.battleHistory.some((e) => e && e.at && gameDayStr(new Date(e.at).getTime()) < gameDayShift(todayGd, -120));
        const saveOk = saveStore() === true;
        const stateOk = await js(`window.blitz.getState().then(s=>JSON.stringify({saveErr: s.storeSaveError, lbt: s.lastBattleTime, skip: s.lastRefreshSkipped}))`);
        console.log('[TEST] 2.2.4 prune=', JSON.stringify({ pruned, snaps: store.snapshots.length, saveOk, state: stateOk }), 'ok=', JSON.stringify(pruneOk && saveOk));
        try { const img = await mainWin.capturePage(); fs.writeFileSync(path.join(__dirname, '..', '.shots', '224-main.png'), img.toPNG()); console.log('[TEST] 2.2.4 shot= 224-main.png'); } catch (e) { console.log('[TEST] 2.2.4 shot FAILED: ' + (e.message || e)); }
        console.log('[TEST] 2.2.4 PASS=', JSON.stringify({ version: APP_VERSION === '2.2.5', gameday: gdOk, tournaments: tourOk, sessionReset: sesOk, records: recOk, recordsUi: recUiOk, flags: flagsOk, classify: clsOk, retry: retryOk, banner: bannerOk, lightSkip: skipOk, lightFull: fullOk, prune: pruneOk, save: saveOk }));
        console.log('[TEST] 2.2.4 errs=', await js(`JSON.stringify(window.__errs)`));
        store.lastSeenVersion = APP_VERSION; saveStore();
      } catch (e) {
        console.log('[TEST] 2.2.4 FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }

  if (process.env.BLITZ_TEST_LOGIC) {
    // TEST ONLY (2.2.3, night polish): ручные контрольные примеры —
    // логика «на 1000%». Карьера из фейкового account/info (те же числа,
    // что у пользователя 8 дек 2026: 29 209 боёв / 18 095 побед / 61,95% /
    // ср. урон 1 841 / выживаемость 45,05% → в сиде 13 150 выживших =
    // 45,02%): винрейт, средний урон, выживаемость, точность, коэффициент
    // уничтожения и рейтинг считаются вручную и сверяются с buildCareer.
    // Сессия 12/8/30 000 → ср. урон ровно 2 500 (не 2 814), винрейт
    // 66,67%; 0 боёв → avgDamage/winrate null, не NaN. Дельты снимков
    // (7 дней: 209 боёв / 145 побед / 69,38% / 1 770), «сегодня»,
    // переходы вкладок, период, режим рейтинга, смена аккаунта
    // (сессия сбрасывается). Без сети.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.serverSnapshots = null;
        const todayStr = gameDayStr();
        const dstr = (agoMs) => gameDayStr(Date.now() - agoMs);
        const day = 86400000;
        // Карьера — через buildCareer из сырого account/info.
        const info = { nickname: 'Me', statistics: { all: { battles: 29209, wins: 18095, damage_dealt: 53770000, damage_received: 33000000, xp: 22700000, shots: 100000, hits: 84000, survived_battles: 13150, frags: 30000, spotted: 33300 }, rating: { battles: 6893, wins: 4200, damage_dealt: 12000000, losses: 2693, mm_rating: 2345.5 } } };
        store.career = buildCareer(596244581, info);
        const careerOk = store.career.winrate === 61.95 && store.career.avgDamage === 1841 && store.career.avgXp === 777 && store.career.hitRate === 84 && store.career.survival === 45.02 && store.career.destructionRatio === 1.87 && store.career.deaths === 16059 && store.career.fragsPerBattle === 1.03 && store.career.ratedWinrate === 60.93 && store.career.ratedAvgDamage === 1741 && store.career.xp === 22700000 && store.career.totalBattles === 36102;
        console.log('[TEST] logic career=', JSON.stringify(store.career), 'ok=', JSON.stringify(careerOk));
        // Сессия 12/8/30 000 — ср. урон ровно 2 500.
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        const ses = sessionStats();
        const sesOk = ses.battles === 12 && ses.wins === 8 && ses.damage === 30000 && ses.avgDamage === 2500 && ses.winrate === 66.67 && ses.beforeWinrate === 61.95 && ses.beforeAvgDamage === 1841;
        console.log('[TEST] logic session=', JSON.stringify(ses), 'ok=', JSON.stringify(sesOk));
        // 0 боёв — null, не NaN и не 0.
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29209, baseDamage: 53770000, baseWins: 18095, battles: 0, damage: 0, wins: 0 };
        const ses0 = sessionStats();
        const zeroOk = ses0.battles === 0 && ses0.avgDamage === null && ses0.winrate === null && !Number.isNaN(ses0.avgDamage) && !Number.isNaN(ses0.winrate);
        console.log('[TEST] logic zero-battles=', JSON.stringify(ses0), 'ok=', JSON.stringify(zeroOk));
        // Снимки: 7 дней назад + сегодня. Дельта 7 дн.: 209/145/69,38%/1 770.
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.dailyBase = { date: todayStr, accountId: 596244581, battles: 29197, wins: 18087, damage: 53740000 };
        store.snapshots = [
          { date: dstr(7 * day), regularBattles: 29000, wins: 17950, damageDealt: 53400000, winrate: 61.9, avgDamage: 1841, accountId: 596244581 },
          { date: todayStr, regularBattles: 29209, wins: 18095, damageDealt: 53770000, winrate: 61.95, avgDamage: 1841, accountId: 596244581 }
        ];
        const d7 = snapshotDelta(7);
        const d7Ok = d7.hasData === true && d7.battles === 209 && d7.wins === 145 && d7.damage === 370000 && d7.winrate === 69.38 && d7.avgDamage === 1770 && d7.exact === true && d7.days === 7 && d7.winrateDelta === 7.43 && d7.avgDamageDelta === -71;
        console.log('[TEST] logic delta7=', JSON.stringify(d7), 'ok=', JSON.stringify(d7Ok));
        const dyn = computeDynamics();
        const dynOk = dyn.week && dyn.week.battles === 209 && dyn.week.winrate === 69.38 && dyn.week.avgDamage === 1770 && dyn.today && dyn.today.hasData === true && dyn.today.battles === 12 && dyn.today.wins === 8 && dyn.today.winrate === 66.67 && dyn.today.avgDamage === 2500;
        console.log('[TEST] logic dynamics=', JSON.stringify({ week: dyn.week, today: dyn.today }), 'ok=', JSON.stringify(dynOk));
        const dp = dailyProgress();
        const dpOk = dp.battles === 12 && dp.wins === 8 && dp.winrate === 66.67;
        console.log('[TEST] logic daily=', JSON.stringify(dp), 'ok=', JSON.stringify(dpOk));
        // Нет снимков — честно «нет данных», не карьера.
        store.snapshots = []; store.serverSnapshots = null;
        const dNone = snapshotDelta(7);
        const noneOk = dNone.hasData === false && computeDynamics().week.hasData === false;
        console.log('[TEST] logic no-snapshots=', JSON.stringify(dNone), 'ok=', JSON.stringify(noneOk));
        store.snapshots = [
          { date: dstr(7 * day), regularBattles: 29000, wins: 17950, damageDealt: 53400000, winrate: 61.9, avgDamage: 1841, accountId: 596244581 },
          { date: todayStr, regularBattles: 29209, wins: 18095, damageDealt: 53770000, winrate: 61.95, avgDamage: 1841, accountId: 596244581 }
        ];
        store.lastSeenVersion = APP_VERSION;
        saveStore(); broadcast();
        await sleep(1200);
        // Переходы вкладок: маркеры содержимого + нет JS-ошибок.
        const tabMark = async (tabId, markerExpr) => { await js(`document.getElementById('${tabId}').click();`); await sleep(1500); return await js(markerExpr); };
        // Маркеры вкладок: .lab рендерится UPPERCASE через CSS, поэтому
        // innerText — в верхнем регистре; проверяем по DOM-элементам,
        // а не по тексту. Техника в этом тесте не загружена (нет
        // vehiclesView) — маркер вкладки «Техника» это кнопка
        // «Загрузить технику», а не фильтр по нации.
        const mSession = await tabMark('tabSession', `!!document.getElementById('btnNewSession')`);
        const mMain = await tabMark('tabMain', `!!document.querySelector('.dyn-grid')`);
        const mVeh = await tabMark('tabVehicles', `!!document.getElementById('btnLoadVehicles')`);
        const mBack = await tabMark('tabSession', `!!document.getElementById('btnNewSession')`);
        const tabsOk = mSession === true && mMain === true && mVeh === true && mBack === true;
        console.log('[TEST] logic tabs=', JSON.stringify({ session: mSession, main: mMain, vehicles: mVeh, back: mBack }), 'ok=', JSON.stringify(tabsOk));
        // Период: неделя → всё время (через селект, как пользователь).
        await js(`document.getElementById('tabMain').click();`); await sleep(700);
        await js(`(function(){var s=document.getElementById('inPeriodTop'); s.value='week'; s.dispatchEvent(new Event('change'));})()`); await sleep(800);
        const perWeek = await js(`window.blitz.getState().then(s=>s.period)`);
        await js(`(function(){var s=document.getElementById('inPeriodTop'); s.value='all'; s.dispatchEvent(new Event('change'));})()`); await sleep(800);
        const perAll = await js(`window.blitz.getState().then(s=>s.period)`);
        const periodOk = perWeek === 'week' && perAll === 'all';
        console.log('[TEST] logic period=', JSON.stringify({ week: perWeek, all: perAll }), 'ok=', JSON.stringify(periodOk));
        // Режим рейтинга и обратно.
        await js(`document.querySelector('#modeToggle button[data-m=rated]').click();`); await sleep(800);
        const modeRated = await js(`window.blitz.getState().then(s=>s.mode)`);
        await js(`document.querySelector('#modeToggle button[data-m=regular]').click();`); await sleep(800);
        const modeRegular = await js(`window.blitz.getState().then(s=>s.mode)`);
        const modeOk = modeRated === 'rated' && modeRegular === 'regular';
        console.log('[TEST] logic mode=', JSON.stringify({ rated: modeRated, regular: modeRegular }), 'ok=', JSON.stringify(modeOk));
        // Смена аккаунта: стаб account/info на 500 боёв — сессия сбрасывается.
        const realFetch = fetchJson;
        fetchJson = async (url) => {
          if (String(url).indexOf('/account/info/') >= 0) return JSON.stringify({ status: 'ok', data: { '123': { nickname: 'Other', statistics: { all: { battles: 500, wins: 300, damage_dealt: 900000, damage_received: 800000, xp: 250000, shots: 1000, hits: 800, survived_battles: 200, frags: 400, spotted: 500 }, rating: { battles: 0, wins: 0, damage_dealt: 0 } } } } });
          if (String(url).indexOf('/tanks/stats/') >= 0) return JSON.stringify({ status: 'ok', data: { '123': [] } });
          if (String(url).indexOf('/encyclopedia/achievements') >= 0) return JSON.stringify({ status: 'ok', data: {} });
          if (String(url).indexOf('/encyclopedia/info') >= 0) return JSON.stringify({ status: 'ok', data: {} });
          if (String(url).indexOf('/account/achievements') >= 0) return JSON.stringify({ status: 'ok', data: { '123': { achievements: {}, max_series: {} } } });
          throw new Error('unexpected url in LOGIC test: ' + url);
        };
        const sel = await selectAccount(123, 'Other', 'eu');
        const selOk = sel && sel.ok === true && store.account && store.account.account_id === 123 && store.session && store.session.baseBattles === 500 && sessionStats().battles === 0 && store.mode === 'regular' && store.period === 'all';
        console.log('[TEST] logic select-account=', JSON.stringify(sel), 'baseBattles=', JSON.stringify(store.session && store.session.baseBattles), 'sesBattles=', JSON.stringify(sessionStats().battles), 'ok=', JSON.stringify(selOk));
        fetchJson = realFetch;
        console.log('[TEST] logic PASS=', JSON.stringify({ career: careerOk, session: sesOk, zeroBattles: zeroOk, delta7: d7Ok, dynamics: dynOk, daily: dpOk, noSnapshots: noneOk, tabs: tabsOk, period: periodOk, mode: modeOk, selectAccount: selOk }));
        console.log('[TEST] logic errs=', await js(`JSON.stringify(window.__errs)`));
      } catch (e) {
        console.log('[TEST] logic FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_OTA) {
    // TEST ONLY (2.2.3, night polish): OTA досконально, главный приоритет.
    // Локальный HTTP-сервер отдаёт latest.yml 9.9.9 и 2.2.3 (полный URL
    // ассета + sha512/size, как настоящий релиз GitHub). Проверяется:
    // 1) застоявшийся updateAvailable 9.9.9 БЕЗ проверки в сессии —
    //    кнопка «Проверить обновления», НЕ «Обновить сейчас», баннера
    //    установки нет (gating «не раньше проверки»);
    // 2) clearStaleUpdateAvailable стирает 2.2.3 и 2.2.2, а 9.9.9 —
    //    сохраняет; 3) feed 9.9.9 → checkForUpdates находит 9.9.9,
    //    флаг updateCheckedThisSession, кнопка становится
    //    «Обновить сейчас — версия 9.9.9»; 4) feed 2.2.3 → «У вас
    //    последняя версия», баннера нет; 5) двойной вызов
    //    performQuitAndInstall + downloadAndInstallUpdate в dry-run —
    //    ровно один запуск (guard); 6) EACCES: установщик без +x →
    //    spawn даёт EACCES → попытка shell.openPath (в логе
    //    'falling back to shell.openPath'), guard отпущен, результат —
    //    не ok (или openPath сработал — тоже засчитывается, fallback
    //    был вызван). Автопроверка через 8 с после запуска во время
    //    теста смотрит в тот же локальный feed 9.9.9 и не мешает.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, wins: 18095, winrate: 61.95, avgDamage: 1841, damageDealt: 53770000 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.lastSeenVersion = APP_VERSION;
        const fakeExe = Buffer.from('FAKE-EXE-BYTES-OTA-TEST');
        const sha = crypto.createHash('sha512').update(fakeExe).digest('base64');
        const yml = (ver) => 'version: ' + ver + '\nfiles:\n  - url: http://127.0.0.1:' + srv.address().port + '/BlitzStats-Setup-' + ver + '.exe\n    sha512: ' + sha + '\n    size: 123456\npath: BlitzStats-Setup-' + ver + '.exe\nsha512: ' + sha + '\nreleaseDate: \'2026-12-10T00:00:00.000Z\'\n';
        const srv = http.createServer((req, res) => {
          console.log('[TEST] ota server req:', req.url);
          // electron-updater добавляет ?noCache=... к URL канала —
          // сравниваем только pathname.
          const p = String(req.url || '').split('?')[0];
          // Канал на Linux запрашивает latest-linux.yml, на Windows —
          // latest.yml; в проде лежат оба (копия). Отдаём один и тот же
          // yml для любого latest*.yml.
          if (p === '/v999/latest.yml' || p === '/v999/latest-linux.yml') { res.writeHead(200, { 'Content-Type': 'text/yaml' }); res.end(yml('9.9.9')); return; }
          if (p === '/v223/latest.yml' || p === '/v223/latest-linux.yml') { res.writeHead(200, { 'Content-Type': 'text/yaml' }); res.end(yml('2.2.3')); return; }
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); res.end(fakeExe);
        });
        await new Promise((res2) => srv.listen(0, '127.0.0.1', res2));
        const feed999 = 'http://127.0.0.1:' + srv.address().port + '/v999/';
        const feed223 = 'http://127.0.0.1:' + srv.address().port + '/v223/';
        process.env.BLITZ_TEST_FEED_URL = feed999;
        // 1) Застоявшийся updateAvailable без проверки в сессии.
        updateCheckedThisSession = false;
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe' };
        saveStore(); broadcast(); await sleep(900);
        const gate = await js(`JSON.stringify({ checkTxt: (document.getElementById('btnCheckUpd')||{}).textContent || null, installBtn: !!document.getElementById('btnInstallUpd') })`);
        const gateOk = (() => { try { const g = JSON.parse(gate); return g.checkTxt === 'Проверить обновления' && g.installBtn === false; } catch (e) { return false; } })();
        console.log('[TEST] ota gate-no-check=', gate, 'ok=', JSON.stringify(gateOk));
        // 2) clearStale: 2.2.3 и 2.2.2 стираются, 9.9.9 сохраняется.
        store.updateAvailable = { version: '2.2.3' }; clearStaleUpdateAvailable(); const stale223 = store.updateAvailable;
        store.updateAvailable = { version: '2.2.2' }; clearStaleUpdateAvailable(); const stale222 = store.updateAvailable;
        store.updateAvailable = { version: '9.9.9' }; clearStaleUpdateAvailable(); const stale999 = store.updateAvailable;
        const staleOk = stale223 == null && stale222 == null && stale999 && stale999.version === '9.9.9';
        console.log('[TEST] ota stale=', JSON.stringify({ v223: stale223, v222: stale222, v999: stale999 }), 'ok=', JSON.stringify(staleOk));
        // 3) Feed 9.9.9 — проверка находит обновление, кнопка меняется.
        process.env.BLITZ_TEST_FEED_URL = feed999;
        const r999 = await checkForUpdates(true);
        saveStore(); broadcast(); await sleep(800);
        const found = await js(`JSON.stringify({ installTxt: (document.getElementById('btnInstallUpd')||{}).textContent || null, installBtn: !!document.getElementById('btnInstallUpd'), banner: document.body.innerText.toLowerCase().includes('доступна новая версия 9.9.9') })`);
        const foundOk = r999 && r999.ok === true && store.updateAvailable && store.updateAvailable.version === '9.9.9' && updateCheckedThisSession === true && (() => { try { const f = JSON.parse(found); return f.installBtn === true && f.installTxt && f.installTxt.indexOf('Обновить и перезапустить') >= 0 && f.banner === true; } catch (e) { return false; } })();
        console.log('[TEST] ota feed-9.9.9=', JSON.stringify(r999), found, 'flag=', JSON.stringify(updateCheckedThisSession), 'ok=', JSON.stringify(foundOk));
        // 4) Feed 2.2.3 — «последняя версия», баннера нет.
        process.env.BLITZ_TEST_FEED_URL = feed223;
        const r223 = await checkForUpdates(true);
        saveStore(); broadcast(); await sleep(700);
        const latest = await js(`JSON.stringify({ checkTxt: (document.getElementById('btnCheckUpd')||{}).textContent || null, installBtn: !!document.getElementById('btnInstallUpd') })`);
        const latestOk = r223 && r223.ok === true && r223.update === null && store.updateAvailable === null && (store.lastUpdateCheckMessage || '').indexOf('последняя версия') >= 0 && (() => { try { const l = JSON.parse(latest); return l.installBtn === false && l.checkTxt === 'Проверить обновления'; } catch (e) { return false; } })();
        console.log('[TEST] ota feed-2.2.3=', JSON.stringify(r223), latest, 'ok=', JSON.stringify(latestOk));
        process.env.BLITZ_TEST_FEED_URL = feed999;
        // 5) Guard: двойной запуск в dry-run — ровно один.
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-ota-test-'));
        const fakeInstaller = path.join(tmpDir, 'BlitzStats-Setup-9.9.9.exe');
        const fakeBytes = Buffer.alloc(2 * 1024 * 1024, 0);
        Buffer.from('FAKE-NSIS-INSTALLER-BYTES-OTA-test').copy(fakeBytes);
        fs.writeFileSync(fakeInstaller, fakeBytes);
        const sha2 = crypto.createHash('sha512').update(fakeBytes).digest('base64');
        process.env.BLITZ_TEST_INSTALLER_PATH = fakeInstaller;
        process.env.BLITZ_TEST_2_1_11_DRYRUN = '1';
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '', sha512: sha2, size: fakeBytes.length };
        store.updateInstallFailed = false; store.lastUpdaterError = null;
        updateDownloaded = true; installLaunched = false;
        let dryRunBefore = 0;
        try { dryRunBefore = (fs.readFileSync(updaterLogPath, 'utf8').match(/DRY RUN: would launch installer/g) || []).length; } catch (e) { dryRunBefore = 0; }
        const gResults = await Promise.all([performQuitAndInstall(), performQuitAndInstall()]);
        const g3 = await performQuitAndInstall();
        const g4 = await downloadAndInstallUpdate();
        let logText = '';
        try { logText = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText = 'LOG-READ-FAIL'; }
        const dryRunLaunches = (logText.match(/DRY RUN: would launch installer/g) || []).length - dryRunBefore;
        const guardOk = gResults[0].ok === true && gResults[1].alreadyLaunched === true && g3.alreadyLaunched === true && g4.ok === true && (g4.message || '').indexOf('уже запущен') >= 0 && dryRunLaunches === 1 && installLaunched === true;
        console.log('[TEST] ota guard=', JSON.stringify({ concurrent: gResults, third: g3, downloadAndInstall: g4, launches: dryRunLaunches }), 'ok=', JSON.stringify(guardOk));
        // 6) EACCES fallback: установщик без +x.
        installLaunched = false;
        const noExec = path.join(tmpDir, 'BlitzStats-Setup-noexec.exe');
        fs.writeFileSync(noExec, fakeBytes);
        try { fs.chmodSync(noExec, 0o644); } catch (e) { /* ignore */ }
        const logBefore = logText.length;
        const eaccesRes = await launchInstallerExplicitly(noExec);
        let logText2 = '';
        try { logText2 = fs.readFileSync(updaterLogPath, 'utf8'); } catch (e) { logText2 = ''; }
        const newLog = logText2.slice(logBefore);
        const spawnErrLogged = newLog.indexOf('spawn installer error') >= 0;
        const fallbackLogged = newLog.indexOf('falling back to shell.openPath') >= 0;
        const eaccesOk = spawnErrLogged && fallbackLogged && ((eaccesRes.ok === false && installLaunched === false) || (eaccesRes.ok === true && eaccesRes.method === 'openPath'));
        console.log('[TEST] ota eacces=', JSON.stringify(eaccesRes), 'spawnErrLogged=', JSON.stringify(spawnErrLogged), 'fallbackLogged=', JSON.stringify(fallbackLogged), 'guardReleased=', JSON.stringify(installLaunched === false), 'ok=', JSON.stringify(eaccesOk));
        console.log('[TEST] ota PASS=', JSON.stringify({ gate: gateOk, stale: staleOk, feed999: foundOk, feed223: latestOk, guard: guardOk, eacces: eaccesOk }));
        console.log('[TEST] ota errs=', await js(`JSON.stringify(window.__errs)`));
        srv.close();
      } catch (e) {
        console.log('[TEST] ota FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_ALLBUTTONS) {
    // TEST ONLY (2.2.3, night polish): КАЖДАЯ кнопка приложения и виджета.
    // Структура прохода — по видам, а не вслепую по всему DOM: кнопки,
    // которые уводят из вида (смена аккаунта, «Главная», модалки),
    // проверяются отдельным шагом «открыть → проверить → вернуться»,
    // иначе клик по ним ломает остальной аудит. Деструктивные —
    // один клик, проверка вооружения подтверждения, БЕЗ второго.
    // Кнопки без id (вкладки настроек, варианты темы/стиля) привязаны
    // через data-атрибуты и делегирование — у них нет onclick, поэтому
    // «мёртвость» проверяется только кликом и видимым эффектом, а не
    // наличием onclick. Экспорт (JSON/CSV/PNG) не кликается — открывает
    // нативный диалог сохранения; проверяется наличие обработчика.
    // Вход через Wargaming не кликается — открывает внешнее окно
    // браузера; обработчик проверяется. Кнопки ИИ кликаются через
    // локальный стаб-сервер (BLITZ_TEST_AI_URL), чтобы не ждать
    // 60-секундный таймаут реальной сети.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, ratedWins: 4200, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 777, hitRate: 84, survival: 45.02, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.63, destructionRatio: 1.87, frags: 30000, deaths: 16059, fragsPerBattle: 1.03, recordDamage: null, recordFrags: null, recordXp: null, sourceLabel: 'test', ratedWinrate: 60.93, ratedAvgDamage: 1741 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [];
        store.topTanks = [{ tankId: 1, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '', battles: 86, winrate: 64.17, avgDamage: 2400, mastery: 3 }, { tankId: 2, name: 'Charlemagne', tier: 'VIII', nation: 'france', type: 'heavyTank', image: '', battles: 86, winrate: 59.3, avgDamage: 1900, mastery: 2 }];
        store.battleHistory = [{ at: new Date(Date.now() - 3600000).toISOString(), tank: 'ИС-7', damage: 2500, win: true, frags: 2, xp: 850 }];
        store.updateAvailable = { version: '9.9.9', downloadUrl: 'https://example.com/BlitzStats-Setup-9.9.9.exe', releaseNotes: '', publishedAt: '', sha512: '', size: 0 };
        updateCheckedThisSession = true;
        store.lastSeenVersion = APP_VERSION;
        const realFetch = fetchJson;
        fetchJson = async (url) => {
          if (String(url).indexOf('/account/info/') >= 0) return JSON.stringify({ status: 'ok', data: { '596244581': { nickname: 'Me', statistics: { all: { battles: 29212, wins: 18097, damage_dealt: 53777500, damage_received: 33005000, xp: 22702000, shots: 100100, hits: 84080, survived_battles: 13152, frags: 30004, spotted: 33310 }, rating: { battles: 6893, wins: 4200, damage_dealt: 12000000 } } } } });
          if (String(url).indexOf('/account/list/') >= 0) return JSON.stringify({ status: 'ok', meta: { count: 1 }, data: [{ account_id: 596244581, nickname: 'Me' }] });
          if (String(url).indexOf('/tanks/stats/') >= 0) return JSON.stringify({ status: 'ok', data: { '596244581': [] } });
          if (String(url).indexOf('/encyclopedia/') >= 0) return JSON.stringify({ status: 'ok', data: {} });
          if (String(url).indexOf('/account/achievements') >= 0) return JSON.stringify({ status: 'ok', data: { '596244581': { achievements: {}, max_series: {} } } });
          throw new Error('unexpected url in ALLBUTTONS test: ' + url);
        };
        const realCheck = checkForUpdates, realDownload = downloadAndInstallUpdate;
        checkForUpdates = async () => { return { ok: true, update: store.updateAvailable }; };
        downloadAndInstallUpdate = async () => { logUpdater('TEST-ALLBUTTONS: download stub called'); return { ok: true, stub: 'installer launched' }; };
        // Стаб-сервер ИИ для кнопок разбора (тот же формат, что в AI2).
        const aiSrv = http.createServer((req, res) => {
          const body = JSON.stringify({ choices: [{ message: { content: 'Разбор по цифрам: винрейт 61,95% за 29 209 боёв, средний урон 1 841.' } }] });
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body);
        });
        await new Promise((res2) => aiSrv.listen(0, '127.0.0.1', res2));
        process.env.BLITZ_TEST_AI_URL = 'http://127.0.0.1:' + aiSrv.address().port + '/openai';
        saveStore(); broadcast();
        await sleep(1200);
        const errs = async () => JSON.parse(await js(`JSON.stringify(window.__errs)`));
        const sig = async () => await js(`JSON.stringify({tab: (document.querySelector('.tabnav .on')||{}).id||null, modal: !!document.querySelector('.wn-overlay'), len: document.body.innerText.length})`);
        const clicked = [], skipped = [], dead = [], suspects = [], errors = [];
        const SKIP = { btnWgLogin: 'opens external WG browser window', btnExportJson: 'opens native save dialog', btnExportCsv: 'opens native save dialog', btnExportPng: 'opens native save dialog', btnWidget: 'switches to widget mode (separate widget pass)', btnLicDeactivate: 'destructive license action (not rendered without active license)' };
        // Клик по id: свежий запрос элемента, 250 мс на эффект, учёт ошибок.
        const clickId = async (id, note) => {
          const before = (await errs()).length;
          const s0 = await sig();
          const r = await js(`(function(){var b=document.getElementById('${id}'); if(!b) return 'missing'; if(b.disabled) return 'disabled'; b.click(); return 'clicked';})()`);
          await sleep(300);
          const after = (await errs()).length;
          const s1 = await sig();
          if (r === 'missing') { suspects.push(id + ': gone before click'); return 'missing'; }
          if (r === 'disabled') { skipped.push(id + ': disabled in this state'); return 'disabled'; }
          clicked.push(id + (note ? ' [' + note + ']' : ''));
          if (after > before) errors.push(id + ': ' + JSON.stringify((await errs()).slice(before)));
          const hasOnclick = await js(`(function(){var b=document.getElementById('${id}'); return b ? (typeof b.onclick === 'function') : null;})()`);
          if (hasOnclick === false && s0 === s1) suspects.push(id + ': no onclick and no visible effect');
          return 'clicked';
        };
        // Клик по кнопке без id (по тексту): эффект — изменение состояния.
        const clickByText = async (text, rootExpr, note) => {
          const before = (await errs()).length;
          const s0 = await js(`window.blitz.getState().then(s=>JSON.stringify({theme:s.settings.theme, accent:s.settings.accent, uiStyle:s.settings.uiStyle, colorScheme:s.settings.colorScheme, bgFx:s.settings.bgFxVariant, widgetBg:s.settings.widgetBg, widgetSize:s.settings.widgetSize, widgetFont:s.settings.widgetFontSize}))`);
          const r = await js(`(function(){var els=[...(${rootExpr}).querySelectorAll('button')].filter(function(b){ return (b.textContent||'').trim()==='${text}'; }); if(!els.length) return 'missing'; els[0].click(); return 'clicked';})()`);
          await sleep(400);
          const after = (await errs()).length;
          const s1 = await js(`window.blitz.getState().then(s=>JSON.stringify({theme:s.settings.theme, accent:s.settings.accent, uiStyle:s.settings.uiStyle, colorScheme:s.settings.colorScheme, bgFx:s.settings.bgFxVariant, widgetBg:s.settings.widgetBg, widgetSize:s.settings.widgetSize, widgetFont:s.settings.widgetFontSize}))`);
          if (r === 'missing') { suspects.push('text=' + text + ': gone before click'); return 'missing'; }
          clicked.push('text=' + text + (note ? ' [' + note + ']' : ''));
          if (after > before) errors.push('text=' + text + ': ' + JSON.stringify((await errs()).slice(before)));
          if (s0 === s1) suspects.push('text=' + text + ': no settings effect');
          return 'clicked';
        };
        const listButtons = async (rootExpr) => JSON.parse(await js(`JSON.stringify([...(${rootExpr}).querySelectorAll('button')].map(function(b){ return { id: b.id || null, text: (b.textContent||'').trim().slice(0,40), disabled: !!b.disabled, hasOnclick: typeof b.onclick === 'function', settab: b.getAttribute('data-settab') || null }; }))`));
        const goTab = async (tabId) => { await js(`(function(){var b=document.getElementById('${tabId}'); if(b) b.click();})()`); await sleep(800); };
        // ---------- Вкладка «Сессия» ----------
        await goTab('tabSession');
        const sesList = await listButtons('document');
        console.log('[TEST] allbuttons session=', JSON.stringify(sesList));
        for (const b of sesList) {
          if (!b.id) continue; // переключатель режима — отдельно ниже
          if (b.id === 'tabSession' || b.id === 'tabMain' || b.id === 'tabVehicles') continue;
          if (SKIP[b.id]) { skipped.push(b.id + ': ' + SKIP[b.id]); if (!b.hasOnclick) dead.push(b.id + ': skipped but no onclick'); continue; }
          if (b.id === 'btnChangeAccount') continue; // отдельный шаг с возвратом
          if (b.id === 'btnHome') continue; // переход на «Статистику» — отдельный шаг
          if (b.id === 'btnWhatsNewMain' || b.id === 'btnSettings') continue; // модалки — отдельный шаг
          if (b.id === 'btnResetSession') {
            await js(`document.getElementById('btnResetSession').click();`); await sleep(400);
            const armed = await js(`(document.getElementById('btnResetSession')||{}).textContent`);
            clicked.push('btnResetSession [armed-once]');
            if (!armed || armed.indexOf('Точно сбросить?') < 0) suspects.push('btnResetSession: first click did not arm confirmation');
            continue;
          }
          if (b.id === 'btnUpdDismiss') continue; // скрытие баннера — после остальных кнопок сессии, иначе btnInstallUpd исчезнет из DOM
          if (b.id === 'btnOpenSmart') {
            await clickId('btnOpenSmart', 'opens smart-analysis modal');
            await js(`(function(){var b=document.getElementById('btnSmartClose')||document.querySelector('.wn-overlay .btn'); if(b) b.click();})()`); await sleep(500);
            continue;
          }
          if (b.id === 'btnAiAccount' || b.id === 'btnAiSession') {
            aiLastRequestAt = 0; store.aiLastAt = null;
            await clickId(b.id, 'AI via local stub');
            await sleep(1500);
            continue;
          }
          await clickId(b.id);
        }
        // Скрытие баннера обновлений — после остальных кнопок сессии:
        // после ✕ баннер исчезает, но полоска с кнопкой проверки остаётся.
        const dism = await js(`(function(){var b=document.getElementById('btnUpdDismiss'); if(!b) return 'missing'; b.click(); return 'clicked';})()`);
        await sleep(500);
        const dismOk = await js(`JSON.stringify({bannerGone: !document.getElementById('btnInstallUpd'), stripBtn: !!document.getElementById('btnCheckUpd')})`);
        if (dism !== 'clicked') suspects.push('btnUpdDismiss: gone before click');
        else {
          clicked.push('btnUpdDismiss [dismisses banner]');
          const d = JSON.parse(dismOk);
          if (!d.bannerGone || !d.stripBtn) suspects.push('btnUpdDismiss: banner/strip state wrong: ' + dismOk);
        }
        // Переключатель режима (кнопки без id): Обычные → Рейтинговые → Обычные.
        const modeRated = await js(`(function(){var b=document.querySelector('#modeToggle button[data-m=rated]'); if(!b) return 'missing'; b.click(); return 'clicked';})()`); await sleep(700);
        const modeRatedOk = await js(`window.blitz.getState().then(s=>s.mode)`);
        await js(`(function(){var b=document.querySelector('#modeToggle button[data-m=regular]'); if(b) b.click();})()`); await sleep(700);
        const modeRegularOk = await js(`window.blitz.getState().then(s=>s.mode)`);
        if (modeRated !== 'clicked' || modeRatedOk !== 'rated' || modeRegularOk !== 'regular') suspects.push('modeToggle: ' + JSON.stringify({ modeRated, modeRatedOk, modeRegularOk }));
        else clicked.push('modeToggle rated+regular');
        // Смена аккаунта: открыть экран выбора и вернуться кнопкой
        // «Загрузить статистику» (resume — по сохранённому нику).
        // Перерисовка после clearAccount отложена (~1 с), поэтому ждём.
        await js(`window.blitz.saveSettings({nickname:'Me'});`); await sleep(400);
        await clickId('btnChangeAccount', 'opens account picker');
        await sleep(1500);
        const pickerShown = await js(`!!document.getElementById('btnResumeAccount')`);
        if (!pickerShown) suspects.push('btnChangeAccount: picker did not open');
        else {
          await clickId('btnResumeAccount', 'returns to main view');
          await sleep(1200);
          const backOk = await js(`!!document.getElementById('btnNewSession')`);
          if (!backOk) suspects.push('btnResumeAccount: did not return to session tab');
        }
        // ---------- Вкладка «Статистика» (через «Главную») ----------
        await clickId('btnHome', 'goes to stats tab');
        await sleep(800);
        const statsList = await listButtons('document');
        console.log('[TEST] allbuttons stats=', JSON.stringify(statsList));
        for (const b of statsList) {
          if (!b.id) continue;
          if (b.id === 'tabSession' || b.id === 'tabMain' || b.id === 'tabVehicles') continue;
          if (SKIP[b.id]) { skipped.push(b.id + ': ' + SKIP[b.id]); if (!b.hasOnclick) dead.push(b.id + ': skipped but no onclick'); continue; }
          if (b.id === 'btnChangeAccount' || b.id === 'btnHome' || b.id === 'btnWhatsNewMain' || b.id === 'btnSettings' || b.id === 'btnWhatsNewWelcome' || b.id === 'btnSettingsWelcome') continue; // уже проверены / модалки — отдельный шаг
          if (b.id === 'btnSearchNickMain' || b.id === 'btnSearchClanMain' || b.id === 'btnCmpSearch') { await clickId(b.id, 'empty input shows a message'); continue; }
          await clickId(b.id);
        }
        // ---------- Вкладка «Техника» ----------
        await goTab('tabVehicles');
        const vehList = await listButtons('document');
        console.log('[TEST] allbuttons vehicles=', JSON.stringify(vehList));
        for (const b of vehList) {
          if (!b.id) continue;
          if (b.id === 'tabSession' || b.id === 'tabMain' || b.id === 'tabVehicles') continue;
          if (SKIP[b.id]) { skipped.push(b.id + ': ' + SKIP[b.id]); continue; }
          if (b.id === 'btnChangeAccount' || b.id === 'btnHome' || b.id === 'btnWhatsNewMain' || b.id === 'btnSettings') continue;
          await clickId(b.id);
        }
        // Заголовки сортировки «Техники» (<th>, не <button>): клик по каждому.
        const thCount = await js(`document.querySelectorAll('.veh th[data-sort], .veh th[onclick]').length`);
        for (let i = 0; i < thCount; i++) {
          const before = (await errs()).length;
          await js(`(function(){var ths=document.querySelectorAll('.veh th[data-sort], .veh th[onclick]'); if(ths[${i}]) ths[${i}].click();})()`); await sleep(250);
          const after = (await errs()).length;
          clicked.push('vehicles th#' + i);
          if (after > before) errors.push('vehicles th#' + i + ': ' + JSON.stringify((await errs()).slice(before)));
        }
        await goTab('tabSession');
        // ---------- Модалка «Что нового» ----------
        await js(`(function(){var b=document.getElementById('btnWhatsNewMain'); if(b) b.click(); return !!b;})()`); await sleep(800);
        const wnOpen = await js(`!!document.querySelector('.wn-overlay')`);
        const wnDiagOpen = await js(`JSON.stringify([...document.querySelectorAll('.wn-overlay')].map(function(o){ return o.id || '(no-id)'; }))`);
        clicked.push('btnWhatsNewMain [opens whatsnew]');
        if (!wnOpen) suspects.push('btnWhatsNewMain: modal did not open');
        else {
          const closeId = await js(`(function(){for (var id of ['btnWnClose','btnWnClose2','btnWnClose2X']) { if (document.getElementById(id)) return id; } return null;})()`);
          if (closeId) await clickId(closeId, 'closes whatsnew');
          await sleep(800);
        }
        const wnClosed = await js(`!document.querySelector('.wn-overlay')`);
        const wnDiagClosed = await js(`JSON.stringify([...document.querySelectorAll('.wn-overlay')].map(function(o){ return o.id || '(no-id)'; }))`);
        console.log('[TEST] allbuttons whatsnew-diag=', JSON.stringify({ open: wnDiagOpen, closed: wnDiagClosed }));
        // ---------- Модалка настроек ----------
        await js(`(function(){var b=document.getElementById('btnSettings'); if(b) b.click(); return !!b;})()`); await sleep(900);
        const settingsOpen = await js(`!!document.querySelector('#setModal .wn-modal')`);
        clicked.push('btnSettings [opens settings]');
        if (!settingsOpen) suspects.push('btnSettings: modal did not open');
        else {
          const setList = await listButtons(`document.querySelector('#setModal')`);
          console.log('[TEST] allbuttons settings=', JSON.stringify(setList));
          // Вкладки настроек (data-settab, без id): переключение панелей.
          const setTabs = setList.filter((b) => b.settab);
          for (const t of setTabs) {
            const before = await js(`(document.querySelector('#setModal [data-settab].on')||{}).getAttribute ? document.querySelector('#setModal [data-settab].on').getAttribute('data-settab') : null`);
            await js(`(function(){var b=document.querySelector('#setModal [data-settab="${t.settab}"]'); if(b) b.click();})()`); await sleep(400);
            const after = await js(`(document.querySelector('#setModal [data-settab].on')||{}).getAttribute ? document.querySelector('#setModal [data-settab].on').getAttribute('data-settab') : null`);
            clicked.push('settab=' + t.settab);
            if (after !== t.settab) suspects.push('settab=' + t.settab + ': panel did not activate (was ' + before + ', now ' + after + ')');
          }
          // Кнопки с id внутри модалки (кроме закрытия — оно в конце,
          // и «Что нового» — она закрывает настройки и открывает свою
          // модалку, поэтому её кликаем последней).
          for (const b of setList) {
            if (!b.id || b.settab) continue;
            if (b.id === 'btnSetCloseX' || b.id === 'btnWhatsNew') continue;
            if (SKIP[b.id]) { skipped.push(b.id + ': ' + SKIP[b.id]); continue; }
            if (b.id === 'btnLicDeactivate') { skipped.push(b.id + ': destructive license action'); continue; }
            await clickId(b.id);
          }
          // Опции оформления — по data-атрибутам (схема/тема/фон/акцент/
          // стиль): клик должен переключить настройку на это значение.
          const optGroups = [
            { attr: 'data-scheme-btn', key: 'colorScheme' },
            { attr: 'data-theme-tile', key: 'theme' },
            { attr: 'data-bgfx', key: 'bgFxVariant' },
            { attr: 'data-accent-btn', key: 'accent' },
            { attr: 'data-style-btn', key: 'uiStyle' }
          ];
          for (const g of optGroups) {
            const vals = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#setModal [${g.attr}]')].map(function(b){ return b.getAttribute('${g.attr}'); }))`));
            for (const v of vals) {
              const before = (await errs()).length;
              await js(`(function(){var b=document.querySelector('#setModal [${g.attr}="${v}"]'); if(b) b.click();})()`); await sleep(500);
              const after = (await errs()).length;
              const cur = await js(`window.blitz.getState().then(s=>s.settings.${g.key})`);
              clicked.push('opt ' + g.key + '=' + v);
              if (after > before) errors.push('opt ' + g.key + '=' + v + ': ' + JSON.stringify((await errs()).slice(before)));
              if (cur !== v) suspects.push('opt ' + g.key + '=' + v + ': setting did not change (now ' + cur + ')');
            }
          }
          // «Что нового» из настроек — закрывает настройки и открывает
          // свою модалку; кликаем последней, затем закрываем её.
          const wnInSettings = await js(`!!document.getElementById('btnWhatsNew')`);
          if (wnInSettings) {
            await clickId('btnWhatsNew', 'opens whatsnew from settings');
            await sleep(700);
            const wn2 = await js(`!!document.querySelector('.wn-overlay')`);
            if (!wn2) suspects.push('btnWhatsNew (settings): whatsnew did not open');
            else {
              const closeId2 = await js(`(function(){for (var id of ['btnWnClose','btnWnClose2','btnWnClose2X']) { if (document.getElementById(id)) return id; } return null;})()`);
              if (closeId2) await clickId(closeId2, 'closes whatsnew from settings');
              await sleep(500);
            }
          }
          // Закрытие модалки (если она ещё открыта — после «Что нового»
          // настройки уже закрыты, и этот шаг пропускается).
          const stillOpen = await js(`!!document.querySelector('#setModal .wn-modal')`);
          if (stillOpen) {
            await clickId('btnSetCloseX', 'closes settings');
            await sleep(500);
          }
        }
        const settingsClosed = await js(`!document.querySelector('#setModal .wn-modal')`);
        console.log('[TEST] allbuttons modals=', JSON.stringify({ wnOpen, wnClosed, settingsOpen, settingsClosed }));
        // ---------- Виджет ----------
        const widgetBtnOk = await js(`typeof (document.getElementById('btnWidget')||{}).onclick === 'function'`);
        setWidgetMode(true); await sleep(900);
        await wjs(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        const wSeen = {};
        // Цикл по видам виджета (wCycle), в каждом — все кнопки вида.
        for (let v = 0; v < 6; v++) {
          const wList = JSON.parse(await wjs(`JSON.stringify([...document.querySelectorAll('button')].map(function(b){ return { id: b.id || null, text: (b.textContent||'').trim().slice(0,30), disabled: !!b.disabled, hasOnclick: typeof b.onclick === 'function' }; }))`));
          console.log('[TEST] allbuttons widget view#' + v + '=', JSON.stringify(wList));
          for (const b of wList) {
            if (!b.id) { if (!b.hasOnclick) dead.push('widget: button without id/text=' + b.text); continue; }
            if (wSeen[b.id]) continue;
            if (b.disabled) { skipped.push('widget:' + b.id + ': disabled in this state'); continue; }
            if (b.id === 'wFull') continue; // выход из виджета — в самом конце
            if (b.id === 'wReset') {
              await wjs(`document.getElementById('wReset').click();`); await sleep(400);
              const armed = await wjs(`(document.getElementById('wReset')||{}).textContent`);
              clicked.push('widget:wReset [armed-once]');
              wSeen[b.id] = true;
              if (!armed || armed.indexOf('Точно сбросить?') < 0) suspects.push('widget:wReset: first click did not arm confirmation');
              continue;
            }
            const before = JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).length;
            await wjs(`document.getElementById('${b.id}').click();`); await sleep(300);
            const after = JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).length;
            clicked.push('widget:' + b.id);
            wSeen[b.id] = true;
            if (after > before) errors.push('widget:' + b.id + ': ' + JSON.stringify(JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).slice(before)));
            if (!b.hasOnclick) suspects.push('widget:' + b.id + ': no onclick');
            if (b.id === 'wGear') { // панель настроек виджета — ещё кнопки внутри
              await sleep(400);
              const inner = JSON.parse(await wjs(`JSON.stringify([...document.querySelectorAll('button')].map(function(x){ return x.id || null; }))`));
              for (const iid of inner) {
                if (!iid || wSeen[iid] || iid === 'wFull') continue;
                const b2 = JSON.parse(await wjs(`JSON.stringify((function(){var e=document.getElementById('${iid}'); return e ? {disabled: !!e.disabled, hasOnclick: typeof e.onclick === 'function'} : null;})())`));
                if (!b2 || b2.disabled) continue;
                const bb = JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).length;
                await wjs(`document.getElementById('${iid}').click();`); await sleep(250);
                const aa = JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).length;
                clicked.push('widget:' + iid + ' [gear panel]');
                wSeen[iid] = true;
                if (aa > bb) errors.push('widget:' + iid + ': ' + JSON.stringify(JSON.parse(await wjs(`JSON.stringify(window.__errs)`)).slice(bb)));
              }
              await wjs(`document.getElementById('wGear').click();`); await sleep(400); // закрыть панель
            }
          }
          // Следующий вид виджета.
          const cyc = await wjs(`(function(){var b=document.getElementById('wCycle'); if(!b) return 'missing'; b.click(); return 'clicked';})()`);
          await sleep(400);
          if (cyc !== 'clicked') break;
        }
        const wErrs = await wjs(`JSON.stringify(window.__errs)`);
        await wjs(`(function(){var b=document.getElementById('wFull'); if(b) b.click();})()`); await sleep(700);
        const backToFull = await js(`!document.querySelector('.wn-overlay') && !!document.getElementById('btnWidget')`);
        fetchJson = realFetch; checkForUpdates = realCheck; downloadAndInstallUpdate = realDownload;
        aiSrv.close();
        console.log('[TEST] allbuttons summary=', JSON.stringify({ widgetBtnOk, backToFull, clicked: clicked.length, skipped, dead, suspects, errors }));
        console.log('[TEST] allbuttons PASS=', JSON.stringify({ modals: wnOpen === true && wnClosed === true && settingsOpen === true && settingsClosed === true, widget: widgetBtnOk === true && backToFull === true, deadZero: dead.length === 0, suspectsZero: suspects.length === 0, errorsZero: errors.length === 0, mainErrs: await errs(), widgetErrs: JSON.parse(wErrs) }));
      } catch (e) {
        console.log('[TEST] allbuttons FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_COMBOS) {
    // TEST ONLY (2.2.3, night polish): ВСЕ комбинации виджета — вид ×
    // размер × шрифт × тема при прозрачности 0.92 (5×3×3×2 = 90) +
    // срез прозрачности (0 / 0,5 / 0,92 / 1) на 2 базовых комбинациях.
    // На комбинацию: computed font-size (12/14/18), нет overlap/clip/
    // overflow плашки, фон плашки никогда не белый (не 255,255,255 и не
    // 238,241,245), ширина окна 360/440/560. Медленно (~60 с), поэтому
    // таймаут запуска — 240 с.
    setTimeout(async () => {
      try {
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, wins: 18095, winrate: 61.95, avgDamage: 1841, avgXp: 777, hitRate: 84, survival: 45.02, damageDealt: 53770000 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.topTanks = [{ tankId: 1, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '', battles: 8, winrate: 75, avgDamage: 2800, mastery: 3 }, { tankId: 2, name: 'Charlemagne', tier: 'VIII', nation: 'france', type: 'heavyTank', image: '', battles: 4, winrate: 50, avgDamage: 1900, mastery: 2 }];
        store.lastSeenVersion = APP_VERSION;
        saveStore(); broadcast();
        setWidgetMode(true); await sleep(900);
        await wjs(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        const probe = async () => JSON.parse(await wjs(`JSON.stringify((function(){
          // Фон плашки — на documentElement (см. renderWidget: bg ставится
          // на html), .w-strip прозрачный. Проверяем именно html.
          var strip = document.querySelector('.w-strip');
          var vals = [...document.querySelectorAll('.w-item .val')].map(function(e){ return getComputedStyle(e).fontSize; });
          var items = [...document.querySelectorAll('.w-strip .w-item')].filter(function(e){ return e.offsetParent !== null; }).map(function(e){ var r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
          var overlap = false, clip = false;
          for (var i = 0; i < items.length; i++) for (var j = i + 1; j < items.length; j++) { var a = items[i], b = items[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) overlap = true; }
          var overflow = document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1;
          return { bg: getComputedStyle(document.documentElement).backgroundColor, fontSizes: vals, overlap: overlap, overflow: overflow, items: items.length };
        })())`));
        const apply = async (view, size, font, theme, opacity) => {
          store.widgetView = view;
          await wjs(`window.blitz.saveSettings({ widgetSize: '${size}', widgetFontSize: '${font}', colorScheme: '${theme}', widgetOpacity: ${opacity} });`);
          saveStore(); broadcast(); await sleep(380);
        };
        const expFont = { small: '12px', medium: '14px', large: '18px' };
        const expW = { compact: 360, medium: 440, wide: 560 };
        const expBg = (op) => op === 1 ? 'rgb(16, 22, 31)' : 'rgba(16, 22, 31, ' + op + ')';
        const fails = [];
        let checked = 0;
        for (const view of ['main', 'session', 'tanks', 'career', 'min']) {
          for (const size of ['compact', 'medium', 'wide']) {
            for (const font of ['small', 'medium', 'large']) {
              for (const theme of ['dark', 'light']) {
                await apply(view, size, font, theme, 0.92);
                const p = await probe();
                const w = widgetWin.getSize()[0];
                checked++;
                const okFont = p.fontSizes.length > 0 && p.fontSizes.every((x) => x === expFont[font]);
                const okBg = p.bg === expBg(0.92) && p.bg.indexOf('238') < 0 && p.bg !== 'rgb(255, 255, 255)';
                if (!okFont || p.overlap || p.overflow || !okBg || w !== expW[size]) fails.push(view + '/' + size + '/' + font + '/' + theme + ': ' + JSON.stringify({ font: p.fontSizes, overlap: p.overlap, overflow: p.overflow, bg: p.bg, winW: w }));
              }
            }
          }
        }
        // Срез прозрачности: 0 / 0,5 / 0,92 / 1 на двух базах.
        for (const base of [{ view: 'main', size: 'medium', font: 'medium', theme: 'dark' }, { view: 'tanks', size: 'wide', font: 'large', theme: 'light' }]) {
          for (const op of [0, 0.5, 0.92, 1]) {
            await apply(base.view, base.size, base.font, base.theme, op);
            const p = await probe();
            checked++;
            if (p.bg !== expBg(op) || p.bg.indexOf('238') >= 0 || p.overlap || p.overflow) fails.push('opacity ' + base.view + '/' + base.size + '/' + base.font + '/' + base.theme + '/' + op + ': ' + JSON.stringify(p));
          }
        }
        const wErrs = await wjs(`JSON.stringify(window.__errs)`);
        console.log('[TEST] combos checked=', JSON.stringify(checked), 'fails=', JSON.stringify(fails));
        console.log('[TEST] combos PASS=', JSON.stringify({ allGreen: fails.length === 0, checked, errs: JSON.parse(wErrs) }));
        setWidgetMode(false);
      } catch (e) {
        console.log('[TEST] combos FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_SOUNDS) {
    // TEST ONLY (2.2.3, night polish): звуки уведомлений. Темы
    // classic/soft/arcade × события win/loss/record/update/battle/beep —
    // запись в window.__soundLog с верной темой и числом нот; 'off'
    // (по умолчанию) — тишина; muted — тишина даже при включённой теме.
    // UI: селект inSoundTheme + кнопка «Прослушать» играет звук победы
    // для выбранной темы БЕЗ сохранения; сохранение темы — через
    // сохранение настроек.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, wins: 18095, winrate: 61.95, avgDamage: 1841 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.lastSeenVersion = APP_VERSION;
        saveStore(); broadcast(); await sleep(1200);
        // Готовность рендерера: под нагрузкой страница грузится дольше
        // 2 с, и ранние вызовы window.blitz.* молча падают (window.blitz
        // ещё не создан) — тогда тема не выставляется и все 18 проверок
        // падают с last=undefined, хотя приложение исправно. Ждём, пока
        // window.blitz и S появятся (до 15 с), иначе — явный fail.
        let ready = false;
        for (let i = 0; i < 50 && !ready; i++) {
          ready = (await js(`(typeof window.blitz !== 'undefined' && typeof S !== 'undefined' && S && S.settings) ? '1' : '0'`)) === '1';
          if (!ready) await sleep(300);
        }
        const fails = [];
        if (!ready) fails.push('renderer not ready (window.blitz/S missing after 15s)');
        const logLen = async () => JSON.parse(await js(`JSON.stringify((window.__soundLog||[]).length)`));
        const logAll = async () => JSON.parse(await js(`JSON.stringify(window.__soundLog||[])`));
        // 1) 'off' по умолчанию — тишина.
        await js(`window.blitz.saveSettings({soundTheme:'off', muted:false});`); await sleep(500);
        const n0 = await logLen();
        await js(`playSound('win'); playSound('loss'); playSound('record');`); await sleep(300);
        if ((await logLen()) !== n0) fails.push('off-theme played sound');
        // 2) Каждая тема × каждое событие.
        const expNotes = { win: { classic: 2, soft: 3, arcade: 4 }, loss: { classic: 2, soft: 2, arcade: 3 }, record: { classic: 3, soft: 3, arcade: 4 }, update: { classic: 2, soft: 2, arcade: 2 }, battle: { classic: 2, soft: 2, arcade: 2 }, beep: { classic: 1, soft: 1, arcade: 1 } };
        for (const theme of ['classic', 'soft', 'arcade']) {
          await js(`window.blitz.saveSettings({soundTheme:'${theme}', muted:false});`); await sleep(400);
          // Тема должна реально дойти до рендерера (S.settings) —
          // иначе 6 событий упадут с last=undefined без объяснения.
          let applied = (await js(`(S&&S.settings&&S.settings.soundTheme)||''`)) === theme;
          if (!applied) { await sleep(800); applied = (await js(`(S&&S.settings&&S.settings.soundTheme)||''`)) === theme; }
          if (!applied) { fails.push(theme + ': soundTheme not applied, S=' + await js(`JSON.stringify({st:(S&&S.settings&&S.settings.soundTheme), muted:(S&&S.muted)})`)); continue; }
          const diag = await js(`JSON.stringify({st: (S&&S.settings&&S.settings.soundTheme), muted: (S&&S.muted), hasPlay: typeof playSound, logLen: (window.__soundLog||[]).length})`);
          console.log('[TEST] sounds diag theme=' + theme + ' ' + diag);
          for (const ev of ['win', 'loss', 'record', 'update', 'battle', 'beep']) {
            const before = await logLen();
            await js(`playSound('${ev}');`); await sleep(150);
            const after = await logAll();
            const last = after[after.length - 1];
            if (after.length !== before + 1 || !last || last.theme !== theme || last.kind !== ev || last.notes !== expNotes[ev][theme]) fails.push(theme + '/' + ev + ': ' + JSON.stringify(last));
          }
        }
        // 3) muted — тишина даже при включённой теме (через setMuted,
        // как кнопка «Звук» в шапке; muted — не в saveSettings).
        await js(`window.blitz.saveSettings({soundTheme:'classic'});`); await sleep(400);
        await js(`window.blitz.setMuted(true);`); await sleep(400);
        const nM = await logLen();
        await js(`playSound('win');`); await sleep(200);
        if ((await logLen()) !== nM) fails.push('muted played sound');
        await js(`window.blitz.setMuted(false);`); await sleep(400);
        // 4) UI: селект inSoundTheme сохраняет тему сразу при смене
        // (onchange → saveSettings), а «Прослушать» только играет звук
        // победы для выбранной темы и ничего не сохраняет.
        await js(`window.blitz.saveSettings({soundTheme:'off'});`); await sleep(400);
        await js(`document.getElementById('btnSettings').click();`); await sleep(900);
        await js(`(function(){var s=document.getElementById('inSoundTheme'); s.value='arcade'; s.dispatchEvent(new Event('change'));})()`); await sleep(500);
        const savedBySelect = (await js(`window.blitz.getState().then(s=>s.settings.soundTheme)`)) === 'arcade';
        if (!savedBySelect) fails.push('select onchange did not save soundTheme=arcade');
        const nT = await logLen();
        await js(`document.getElementById('btnTestSound').click();`); await sleep(300);
        const afterTest = await logAll();
        const testLast = afterTest[afterTest.length - 1];
        if (afterTest.length !== nT + 1 || !testLast || testLast.theme !== 'arcade' || testLast.kind !== 'win') fails.push('btnTestSound: ' + JSON.stringify(testLast));
        await js(`(function(){var s=document.getElementById('inSoundTheme'); s.value='off'; s.dispatchEvent(new Event('change'));})()`); await sleep(500);
        await js(`document.getElementById('btnSetCloseX').click();`); await sleep(500);
        const savedOff = (await js(`window.blitz.getState().then(s=>s.settings.soundTheme)`)) === 'off';
        if (!savedOff) fails.push('select onchange did not save soundTheme=off');
        await js(`window.blitz.saveSettings({soundTheme:'off'});`); await sleep(300);
        console.log('[TEST] sounds fails=', JSON.stringify(fails));
        console.log('[TEST] sounds PASS=', JSON.stringify({ allGreen: fails.length === 0, errs: await js(`JSON.stringify(window.__errs)`) }));
      } catch (e) {
        console.log('[TEST] sounds FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_TOAST) {
    // TEST ONLY (2.2.3, night polish): всплывающее окно после боя.
    // battlePopups=true → showBattleToast создаёт окно, оно видно,
    // данные на месте (Победа/танк/урон); клик по окну — скрывается;
    // авто-закрытие ~7 с (6 с в окне + страховка 8 с в main);
    // battlePopups=false → окно НЕ показывается, остаточных окон нет;
    // record-battle (ручной ввод боя) — тост появляется.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, wins: 18095, winrate: 61.95, avgDamage: 1841, damageDealt: 53770000, xp: 22700000 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.lastSeenVersion = APP_VERSION;
        await js(`window.blitz.saveSettings({ battlePopups: true, notifyAfterBattle: true });`);
        saveStore(); broadcast(); await sleep(1000);
        const toastText = async () => { try { return await toastWin.webContents.executeJavaScript(`document.body.innerText`); } catch (e) { return 'ERR:' + (e.message || e); } };
        // 1) Показ + данные.
        showBattleToast({ win: true, tank: 'ИС-7', damage: 2500, frags: 2, xp: 850, battles: 1, sesWinrateBefore: 61.95, sesWinrateAfter: 66.67, sesAvgDamageBefore: 2450, sesAvgDamageAfter: 2500, recordDamage: false });
        await sleep(700);
        const vis1 = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        const txt1 = (await toastText()).replace(/ /g, ' ');
        const showOk = vis1 === true && txt1.indexOf('Победа') >= 0 && txt1.indexOf('ИС-7') >= 0 && txt1.indexOf('2 500') >= 0 && txt1.indexOf('66,67') >= 0 && txt1.indexOf('Ср. урон сессии') >= 0 && txt1.indexOf('2 450') >= 0 && txt1.indexOf('(+50)') >= 0;
        console.log('[TEST] toast show=', JSON.stringify({ visible: vis1, text: txt1.slice(0, 200) }), 'ok=', JSON.stringify(showOk));
        // 2) Клик по окну — скрывается сразу.
        try { await toastWin.webContents.executeJavaScript(`(function(){var el=document.getElementById('btnX')||document.getElementById('toast'); el.click();})()`); } catch (e) { /* ignore */ }
        await sleep(800);
        const visClick = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        const clickOk = visClick === false;
        console.log('[TEST] toast click-close=', JSON.stringify({ visible: visClick }), 'ok=', JSON.stringify(clickOk));
        // 3) Авто-закрытие.
        showBattleToast({ win: false, tank: 'Charlemagne', damage: 1900, frags: 0, xp: 420, battles: 1, sesWinrateBefore: 66.67, sesWinrateAfter: 61.54, sesAvgDamageBefore: 2500, sesAvgDamageAfter: 2450, recordDamage: false });
        await sleep(700);
        const vis2 = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        await sleep(7500);
        const visAuto = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        const autoOk = vis2 === true && visAuto === false;
        console.log('[TEST] toast auto-close=', JSON.stringify({ shown: vis2, after7s: visAuto }), 'ok=', JSON.stringify(autoOk));
        // 4) Выключено — никакого окна.
        await js(`window.blitz.saveSettings({ battlePopups: false });`);
        await sleep(500);
        showBattleToast({ win: true, tank: 'ИС-7', damage: 2500, frags: 2, xp: 850, battles: 1, sesWinrateBefore: 61.95, sesWinrateAfter: 66.67, sesAvgDamageBefore: 2450, sesAvgDamageAfter: 2500, recordDamage: false });
        await sleep(700);
        const visOff = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        const offOk = visOff === false;
        console.log('[TEST] toast disabled=', JSON.stringify({ visible: visOff }), 'ok=', JSON.stringify(offOk));
        // 5) record-battle — тост появляется (интеграция).
        await js(`window.blitz.saveSettings({ battlePopups: true });`);
        await sleep(500);
        const rb = await js(`window.blitz.recordBattle({damage: 2600, win: true})`);
        await sleep(700);
        const visRb = toastWin && !toastWin.isDestroyed() && toastWin.isVisible();
        const rbOk = visRb === true;
        console.log('[TEST] toast record-battle=', JSON.stringify(rb), 'visible=', JSON.stringify(visRb), 'ok=', JSON.stringify(rbOk));
        if (toastWin && !toastWin.isDestroyed()) hideBattleToast();
        console.log('[TEST] toast PASS=', JSON.stringify({ show: showOk, clickClose: clickOk, autoClose: autoOk, disabled: offOk, recordBattle: rbOk }));
        console.log('[TEST] toast errs=', await js(`JSON.stringify(window.__errs)`));
      } catch (e) {
        console.log('[TEST] toast FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_TEST_AI2) {
    // TEST ONLY (2.2.3, night polish): разбор ИИ — аккаунт и сессия
    // отдельно, через локальный стаб-сервер (OpenAI-совместимый JSON с
    // markdown в тексте). Проверяется: cleanAiText чистит **, # и *
    // списки; requestAiAccountAnalysis / requestAiSessionAnalysis
    // сохраняют текст без звёздочек, провайдер — Pollinations; кэш
    // (второй вызов без force — cached, без нового запроса к серверу);
    // aiEnabled=false — disabled, сервер не вызывается, локальные
    // блоки на месте.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await js(`window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push(String(e.message||e.error||e)); }); 'ok'`);
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 6893, wins: 18095, winrate: 61.95, avgDamage: 1841, avgXp: 777, hitRate: 84, survival: 45.02, damageDealt: 53770000, frags: 30000 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.topTanks = [{ tankId: 1, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', image: '', battles: 8, winrate: 75, avgDamage: 2800, mastery: 3 }];
        store.lastSeenVersion = APP_VERSION;
        saveStore(); broadcast(); await sleep(1000);
        // 1) cleanAiText: **жирный**, __подчёркнутый__, заголовок # в
        // начале строки, списки * — всё чистится; # внутри строки —
        // не заголовок, остаётся (как в реальном ответе ИИ заголовки
        // всегда в начале строки).
        const cleaned = cleanAiText('**Жирный** текст * и слово\n# Заголовок\n* пункт один\n* пункт два\n__подчёркнутый__ конец');
        const cleanOk = cleaned.indexOf('*') < 0 && cleaned.indexOf('#') < 0 && cleaned.indexOf('__') < 0 && cleaned.indexOf('Жирный') >= 0 && cleaned.indexOf('пункт один') >= 0;
        console.log('[TEST] ai clean=', JSON.stringify(cleaned), 'ok=', JSON.stringify(cleanOk));
        // 2) Стаб-сервер ИИ.
        let hits = 0;
        const srv = http.createServer((req, res) => {
          hits++;
          const body = JSON.stringify({ choices: [{ message: { content: '**Разбор аккаунта**\n\n* Сильная сторона: винрейт 61,95% за 29 209 боёв.\n* Слабая: выживаемость 45,02%.\n\n# Вывод\nДержи дистанцию и не лезь первым.' } }] });
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body);
        });
        await new Promise((res2) => srv.listen(0, '127.0.0.1', res2));
        process.env.BLITZ_TEST_AI_URL = 'http://127.0.0.1:' + srv.address().port + '/openai';
        aiLastRequestAt = 0; store.aiLastAt = null; store.aiAccountAnalysis = null; store.aiSessionAnalysis = null; store.aiAccountError = null; store.aiSessionError = null;
        await js(`window.blitz.saveSettings({ aiEnabled: true, aiProvider: 'pollinations', aiKey: '' });`);
        const rAcc = await requestAiAccountAnalysis(true);
        const accTxt = (store.aiAccountAnalysis && store.aiAccountAnalysis.text) || '';
        const accOk = rAcc && rAcc.ok === true && accTxt.indexOf('Сильная сторона') >= 0 && accTxt.indexOf('*') < 0 && accTxt.indexOf('#') < 0 && store.aiAccountAnalysis.provider && store.aiAccountAnalysis.provider.indexOf('Pollinations') >= 0;
        console.log('[TEST] ai account=', JSON.stringify(rAcc), 'text=', JSON.stringify(accTxt.slice(0, 160)), 'ok=', JSON.stringify(accOk));
        aiLastRequestAt = 0; store.aiLastAt = null;
        const rSes = await requestAiSessionAnalysis(true);
        const sesTxt = (store.aiSessionAnalysis && store.aiSessionAnalysis.text) || '';
        const sesOk = rSes && rSes.ok === true && sesTxt.indexOf('Сильная сторона') >= 0 && sesTxt.indexOf('*') < 0 && sesTxt.indexOf('#') < 0;
        console.log('[TEST] ai session=', JSON.stringify(rSes), 'ok=', JSON.stringify(sesOk));
        // 3) Кэш — второй вызов без force не идёт на сервер.
        const hitsBefore = hits;
        const rCache = await requestAiAccountAnalysis(false);
        const cacheOk = rCache && rCache.ok === true && rCache.cached === true && hits === hitsBefore;
        console.log('[TEST] ai cache=', JSON.stringify(rCache), 'hits=', JSON.stringify(hits), 'ok=', JSON.stringify(cacheOk));
        // 4) aiEnabled=false — disabled, сервер не вызывается.
        await js(`window.blitz.saveSettings({ aiEnabled: false });`);
        aiLastRequestAt = 0; store.aiLastAt = null;
        const rDis = await requestAiAccountAnalysis(true);
        const disOk = rDis && rDis.ok === false && rDis.reason === 'disabled' && hits === hitsBefore;
        console.log('[TEST] ai disabled=', JSON.stringify(rDis), 'hits=', JSON.stringify(hits), 'ok=', JSON.stringify(disOk));
        await js(`window.blitz.saveSettings({ aiEnabled: true });`);
        // 5) Локальные блоки на вкладке «Сессия» — заголовки и текст без *.
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        const blocks = await js(`JSON.stringify({ hasAcc: document.body.innerText.toLowerCase().includes('разбор аккаунта'), hasSes: document.body.innerText.toLowerCase().includes('разбор сессии'), hasStar: document.body.innerText.includes('**') })`);
        const blocksOk = (() => { try { const b = JSON.parse(blocks); return b.hasAcc === true && b.hasSes === true && b.hasStar === false; } catch (e) { return false; } })();
        console.log('[TEST] ai blocks=', blocks, 'ok=', JSON.stringify(blocksOk));
        console.log('[TEST] ai PASS=', JSON.stringify({ clean: cleanOk, account: accOk, session: sesOk, cache: cacheOk, disabled: disOk, blocks: blocksOk }));
        console.log('[TEST] ai errs=', await js(`JSON.stringify(window.__errs)`));
        srv.close();
      } catch (e) {
        console.log('[TEST] ai FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }
  if (process.env.BLITZ_SHOTS) {
    // TEST ONLY (2.2.3, night polish): скриншоты всего интерфейса для
    // визуальной проверки «как готовый продукт»: вкладки главного окна,
    // настройки, лицензия, модалка «Что нового», виджет во всех видах /
    // размерах / шрифтах, светлая схема, прозрачность 0. Без сети.
    setTimeout(async () => {
      try {
        const fs2 = fs, path2 = path;
        const outDir = '/home/hatch/workspace/blitz-stats-exe-v2/.shots';
        fs2.mkdirSync(outDir, { recursive: true });
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const shot = async (win, name) => { try { const img = await win.capturePage(); fs2.writeFileSync(path2.join(outDir, name), img.toPNG()); console.log('[SHOTS] saved', name, img.getSize().width + 'x' + img.getSize().height); } catch (e) { console.log('[SHOTS] FAIL', name, e.message); } };
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
        store.session = { startedAt: new Date(Date.now() - 3600000).toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [{ at: new Date(Date.now() - 3000000).toISOString(), damage: 3200, win: true, tank: 'ИС-7' }, { at: new Date(Date.now() - 2400000).toISOString(), damage: 1800, win: false, tank: 'Charlemagne' }, { at: new Date(Date.now() - 1800000).toISOString(), damage: 2900, win: true, tank: 'ИС-7' }];
        store.battleHistory = [{ at: new Date(Date.now() - 3000000).toISOString(), battles: 1, damage: 3200, wins: 1, source: 'manual', tank: 'ИС-7' }, { at: new Date(Date.now() - 2400000).toISOString(), battles: 1, damage: 1800, wins: 0, source: 'manual', tank: 'Charlemagne' }, { at: new Date(Date.now() - 1800000).toISOString(), battles: 1, damage: 2900, wins: 1, source: 'manual', tank: 'ИС-7' }];
        store.topTanks = [{ name: 'ИС-7', battles: 120, wins: 77, winrate: 64.17, avgDamage: 2140, tier: 10, nation: 'ussr', type: 'heavyTank' }, { name: 'Charlemagne', battles: 86, wins: 51, winrate: 59.3, avgDamage: 1980, tier: 8, nation: 'european', type: 'heavyTank' }, { name: 'Объект 140', battles: 64, wins: 41, winrate: 64.06, avgDamage: 1890, tier: 10, nation: 'ussr', type: 'mediumTank' }];
        store.mode = 'regular'; store.period = 'all';
        store.lastSeenVersion = APP_VERSION;
        store.tracking = { accountId: 596244581, startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me' };
        trackingView = { startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', battles: 8, wins: 6, winrate: 75, damage: 22400, avgDamage: 2800, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }, { tankId: 59537, name: 'Charlemagne', battles: 4, wins: 2, winrate: 50, damage: 7600, avgDamage: 1900, tier: 8, nation: 'european', type: 'heavyTank', mastery: 0 }], total: { battles: 12, wins: 8, damage: 30000, winrate: 66.67 }, hasBattles: true, updatedAt: Date.now() };
        vehiclesView = { rows: [{ tankId: 7169, name: 'ИС-7', battles: 63, wins: 42, winrate: 66.67, damage: 126000, avgDamage: 2000, accuracy: 84.1, survival: 46, avgXp: 620, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }, { tankId: 59537, name: 'Charlemagne', battles: 40, wins: 24, winrate: 60, damage: 76000, avgDamage: 1900, accuracy: 81.2, survival: 44, avgXp: 590, tier: 8, nation: 'european', type: 'heavyTank', mastery: 0 }, { tankId: 59265, name: 'Объект 140', battles: 25, wins: 16, winrate: 64, damage: 47250, avgDamage: 1890, accuracy: 83.5, survival: 48, avgXp: 610, tier: 10, nation: 'ussr', type: 'mediumTank', mastery: 3 }], updatedAt: new Date().toISOString() };
        store.updateAvailable = { version: '9.9.9', releaseNotes: 'test', portable: false };
        updateCheckedThisSession = true; // 2.2.3: баннер обновления виден на скринах
        await js(`window.blitz.saveSettings({widgetOpacity:0.92, colorScheme:'dark', widgetSize:'medium', widgetFontSize:'medium'})`); await sleep(600);
        await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`load()`); await sleep(800);
        // Главное окно.
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        await js(`window.scrollTo(0,0)`); await sleep(300);
        await shot(mainWin, '01-session-top.png');
        await js(`window.scrollTo(0,900)`); await sleep(400);
        await shot(mainWin, '02-session-scroll.png');
        await js(`window.scrollTo(0,0)`); await sleep(200);
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        await shot(mainWin, '03-stats-top.png');
        await js(`window.scrollTo(0,900)`); await sleep(400);
        await shot(mainWin, '04-stats-scroll.png');
        await js(`window.scrollTo(0,1800)`); await sleep(400);
        await shot(mainWin, '05-stats-scroll2.png');
        await js(`window.scrollTo(0,0)`); await sleep(200);
        await js(`document.getElementById('tabVehicles').click();`); await sleep(900);
        await shot(mainWin, '06-vehicles.png');
        await js(`document.getElementById('btnSettings').click();`); await sleep(900);
        await js(`window.scrollTo(0,0)`); await sleep(300);
        await shot(mainWin, '07-settings-top.png');
        await js(`window.scrollTo(0,900)`); await sleep(400);
        await shot(mainWin, '08-settings-scroll.png');
        await js(`window.scrollTo(0,0)`); await sleep(200);
        // 2.2.3: «Лицензия» — вкладка ВНУТРИ модалки настроек
        // (data-settab="license"), а не отдельная вкладка главного вида.
        const lic = await js(`(function(){var b=document.querySelector('#setModal [data-settab="license"]'); if(b){b.click(); return 'ok';} return 'no-tab';})()`); await sleep(900);
        console.log('[SHOTS] license tab:', lic);
        await shot(mainWin, '09-license.png');
        // 2.2.3: закрыть модалку настроек ДО «Что нового» и светлой схемы,
        // иначе они снимаются поверх открытой модалки.
        await js(`(function(){var b=document.getElementById('btnSetCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`document.getElementById('tabSession').click();`); await sleep(900);
        await js(`(function(){var b=document.getElementById('btnWhatsNewMain'); if(b) b.click(); return 1;})()`); await sleep(1000);
        await shot(mainWin, '10-whatsnew.png');
        await js(`(function(){var b=document.getElementById('btnWnClose2')||document.getElementById('btnWnClose2X'); if(b) b.click(); return 1;})()`); await sleep(800);
        // Светлая схема главного окна.
        await js(`window.blitz.saveSettings({colorScheme:'light'})`); await sleep(900);
        await js(`document.getElementById('tabMain').click();`); await sleep(900);
        await shot(mainWin, '11-stats-light.png');
        await js(`window.blitz.saveSettings({colorScheme:'dark'})`); await sleep(600);
        // Виджет.
        setWidgetMode(true); await sleep(1500);
        await wjs(`window.blitz.saveSettings({widgetShowSession:true, widgetShowTank:true, colorScheme:'dark', widgetOpacity:0.92})`); await sleep(700);
        const wshot = async (view, size, font, name) => {
          await wjs(`window.blitz.saveSettings({widgetSize:'${size}', widgetFontSize:'${font}'})`); await sleep(700);
          await wjs(`window.blitz.setWidgetView('${view}')`); await sleep(600);
          await shot(widgetWin, name);
        };
        await wshot('tanks', 'medium', 'medium', 'w01-tanks-medium-medium.png');
        await wshot('tanks', 'medium', 'large', 'w02-tanks-medium-large.png');
        await wshot('tanks', 'compact', 'medium', 'w03-tanks-compact-medium.png');
        await wshot('tanks', 'wide', 'large', 'w04-tanks-wide-large.png');
        await wshot('main', 'medium', 'medium', 'w05-main-medium.png');
        await wshot('session', 'medium', 'medium', 'w06-session-medium.png');
        await wshot('career', 'medium', 'medium', 'w07-career-medium.png');
        await wshot('min', 'compact', 'medium', 'w08-min-compact.png');
        await wjs(`window.blitz.saveSettings({colorScheme:'light'})`); await sleep(900);
        await wshot('tanks', 'medium', 'medium', 'w09-tanks-light.png');
        await wjs(`window.blitz.saveSettings({colorScheme:'dark', widgetOpacity:0})`); await sleep(900);
        await wshot('tanks', 'medium', 'medium', 'w10-tanks-opacity0.png');
        await wjs(`window.blitz.saveSettings({widgetOpacity:0.92})`); await sleep(600);
        console.log('[SHOTS] done');
      } catch (e) {
        console.log('[SHOTS] FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }

  if (process.env.BLITZ_TEST_WIDGET_EMPTY) {
    // TEST ONLY: пустое состояние виджета — «Ожидание боёв...» в видах
    // «Сессия» и «Сессия по танкам» на всех размерах/шрифтах. Проверяет,
    // что подпись не налезает на кнопку сброса и контролы (тот же косяк,
    // что на сайте). Измеряет пересечения rect'ов детей плашки и
    // переполнение текста; снимает скриншоты с видимыми кнопками.
    setTimeout(async () => {
      try {
        const fs2 = fs, path2 = path;
        const outDir = '/tmp/widget-empty';
        fs2.mkdirSync(outDir, { recursive: true });
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, wins: 18095, winrate: 61.95, avgDamage: 1841, survival: 45.05, damageDealt: 53770000 };
        store.session = { startedAt: new Date().toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 0, damage: 0, wins: 0 };
        store.sessionBattles = [];
        store.tracking = null; trackingView = null;
        store.settings.widgetShowSession = true; store.settings.widgetShowTank = true;
        setWidgetMode(true); await sleep(1500);
        // Показать скрытые до наведения кнопки, как при наведении мыши.
        await wjs(`(function(){var s=document.createElement('style'); s.textContent='body.widget .w-btns,body.widget .w-btn-txt{opacity:1!important;pointer-events:auto!important}'; document.head.appendChild(s); return 1;})()`);
        // 2.2.6 (дым №13): измерение наложений — ДВУХМЕРНОЕ (было
        // только по X: кнопки второй строки ложно считались наложением
        // на элементы первой). Плюс число строк полоски, высота окна и
        // workArea — двухрядная полоска остаётся видна в результатах.
        let waJson = '{}';
        try { waJson = JSON.stringify(screen.getPrimaryDisplay().workArea); } catch (e) { /* no display */ }
        const measure = `(() => {
          const strip = document.querySelector('.w-strip');
          if (!strip) return 'NO-STRIP';
          const kids = Array.from(strip.children).filter(el => el.offsetParent !== null || getComputedStyle(el).display !== 'none');
          const rects = kids.map(el => { const r = el.getBoundingClientRect(); return { tag: el.tagName, cls: el.className && el.className.baseVal !== undefined ? '' : String(el.className), id: el.id || '', x: Math.round(r.x), w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), txt: (el.textContent || '').trim().slice(0, 28) }; });
          const overlaps = [];
          for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
            const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
            const xOver = a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5;
            const yOver = a.height && b.height && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
            if (xOver && yOver) overlaps.push(kids[i].id || kids[i].className + ':' + (kids[i].textContent || '').trim().slice(0, 12) + ' <> ' + (kids[j].id || kids[j].className) + ':' + (kids[j].textContent || '').trim().slice(0, 12));
          }
          // Строки — по вертикальным ЦЕНТРАМ (align-items:center
          // выравнивает центры в одной строке; top различаются из-за
          // разной высоты элементов и давали ложные 3–4 «строки»).
          const centers = kids.map(el => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }).sort((p, q) => p - q);
          let stripRows = 0;
          let lastC = null;
          for (const c of centers) { if (lastC === null || Math.abs(c - lastC) > 3) { stripRows++; lastC = c; } }
          const items = Array.from(strip.querySelectorAll('.w-item')).map(el => ({ lab: (el.querySelector('.lab') || {}).textContent || '', sw: el.scrollWidth, cw: el.clientWidth, overflow: el.scrollWidth > el.clientWidth + 1 }));
          return JSON.stringify({ winW: Math.round(window.innerWidth), winH: Math.round(window.innerHeight), workArea: ${waJson}, stripSW: strip.scrollWidth, stripCW: strip.clientWidth, stripOverflow: strip.scrollWidth > strip.clientWidth + 1, stripRows, stripH: Math.round(strip.getBoundingClientRect().height), overlaps, items, rects });
        })()`;
        for (const size of ['compact', 'medium', 'wide']) {
          for (const font of ['small', 'medium', 'large']) {
            for (const view of ['tanks', 'session']) {
              await wjs(`window.blitz.saveSettings({widgetSize:'${size}', widgetFontSize:'${font}'})`); await sleep(500);
              await wjs(`window.blitz.setWidgetView('${view}')`); await sleep(500);
              const m = await wjs(measure);
              console.log('[EMPTY] ' + size + '/' + font + '/' + view + ' ' + m);
              const img = await widgetWin.capturePage();
              fs2.writeFileSync(path2.join(outDir, `empty-${view}-${size}-${font}.png`), img.toPNG());
            }
          }
        }
        console.log('[EMPTY] done');
      } catch (e) { console.log('[EMPTY] FAILED: ' + (e && e.stack || e)); }
      app.quit();
    }, 2000);
  }

  if (process.env.BLITZ_PERF) {
    // TEST ONLY (2.2.3): стабильность/скорость/ресурсы — 3 мин живой
    // работы: автообновление каждые 30 с (стаб API: +1 бой за вызов),
    // виджет открыт, замеры каждые 20 с: CPU% и RSS всех процессов
    // Electron (app.getAppMetrics), JS-heap обоих окон, число полных
    // перерисовок и длительность последней. Утечка = рост heap/RSS.
    setTimeout(async () => {
      try {
        const js = async (expr) => { try { return await mainWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const wjs = async (expr) => { try { return await widgetWin.webContents.executeJavaScript(expr); } catch (e) { return 'ERR:' + (e.message || e); } };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        store.settings.apiKey = 'FAKEKEY';
        store.account = { account_id: 596244581, nickname: 'Me', region: 'eu' };
        store.career = { nickname: 'Me', accountId: 596244581, totalBattles: 29209, regularBattles: 29209, ratedBattles: 0, ratedWins: 0, tournamentBattles: 0, wins: 18095, losses: 11114, winrate: 61.95, avgDamage: 1841, avgXp: 778, hitRate: 83.86, survival: 45.05, avgSpotted: 1.14, damageDealt: 53770000, damageReceived: 33000000, damageRatio: 1.61, frags: 30000, fragsPerBattle: 1.03, recordDamage: 7160, recordFrags: 7, recordXp: 2821 };
        store.session = { startedAt: new Date(Date.now() - 3600000).toISOString(), baseBattles: 29197, baseDamage: 53740000, baseWins: 18087, battles: 12, damage: 30000, wins: 8 };
        store.sessionBattles = [];
        store.mode = 'regular'; store.period = 'all';
        store.lastSeenVersion = APP_VERSION;
        store.tracking = { accountId: 596244581, startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me' };
        trackingView = { startedAt: new Date(Date.now() - 3600000).toISOString(), nickname: 'Me', rows: [{ tankId: 7169, name: 'ИС-7', battles: 8, wins: 6, winrate: 75, damage: 22400, avgDamage: 2800, tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 }], total: { battles: 12, wins: 8, damage: 30000, winrate: 66.67 }, hasBattles: true, updatedAt: Date.now() };
        store.updateAvailable = null;
        let n = 0;
        const realFetch = fetchJson;
        fetchJson = async (url) => {
          if (String(url).includes('/account/info/')) { n++; return JSON.stringify({ status: 'ok', data: { '596244581': { nickname: 'Me', updated_at: Math.floor(Date.now() / 1000), statistics: { all: { battles: 29209 + n, wins: 18095 + (n > 1 ? 1 : 0), losses: 11114, damage_dealt: 53770000 + n * 2000, damage_received: 33000000, xp: 22700000, shots: 100000, hits: 84000, survived_battles: 13150, frags: 30100, spotted: 33300 }, rating: { battles: 0, wins: 0, damage_dealt: 0 } } } } }); }
          if (String(url).includes('/encyclopedia/vehicles/')) return JSON.stringify({ status: 'ok', data: { '7169': { tank_id: 7169, name: 'ИС-7', tier: 'X', nation: 'ussr', type: 'heavyTank', images: {} } } });
          if (String(url).includes('/tanks/stats/')) return JSON.stringify({ status: 'ok', meta: {}, data: { '596244581': [{ tank_id: 7169, all: { battles: 60 + n, wins: 40, damage_dealt: (60 + n) * 2000 } }] } });
          if (String(url).includes('/account/achievements/')) return JSON.stringify({ status: 'ok', data: { '596244581': { achievements: {}, max_series: {} } } });
          if (String(url).includes('/encyclopedia/achievements/')) return JSON.stringify({ status: 'ok', data: [] });
          if (String(url).includes('/encyclopedia/info/')) return JSON.stringify({ status: 'ok', data: { achievement_sections: {} } });
          if (String(url).includes('snapshots/')) throw new Error('no server snapshots in perf test');
          throw new Error('unexpected url in perf stub: ' + url);
        };
        await js(`window.blitz.saveSettings({widgetOpacity:0.92, colorScheme:'dark', widgetSize:'medium', widgetFontSize:'medium', refreshIntervalMs:30000})`); await sleep(600);
        await js(`(function(){var b=document.getElementById('btnWnClose')||document.getElementById('btnWnCloseX'); if(b) b.click(); return 1;})()`); await sleep(900);
        await js(`load()`); await sleep(800);
        scheduleAutoRefresh();
        setWidgetMode(true); await sleep(1500);
        const samples = [];
        const sample = async (tag) => {
          const m = app.getAppMetrics();
          const cpu = +m.reduce((s, x) => s + (x.cpu ? x.cpu.percentCPUUsage || 0 : 0), 0).toFixed(1);
          const rss = Math.round(m.reduce((s, x) => s + (x.memory ? x.memory.workingSetSize || 0 : 0), 0) / 1048576);
          const heap = Math.round((await js(`performance.memory ? performance.memory.usedJSHeapSize : -1`)) / 1048576 * 10) / 10;
          const wheap = Math.round((await wjs(`performance.memory ? performance.memory.usedJSHeapSize : -1`)) / 1048576 * 10) / 10;
          const rc = await js(`window.__renderCount || 0`), wrc = await wjs(`window.__renderCount || 0`);
          const rms = await js(`Math.round((window.__lastRenderMs || 0) * 10) / 10`), wrms = await wjs(`Math.round((window.__lastRenderMs || 0) * 10) / 10`);
          const row = { tag, cpu, rssMB: rss, heapMB: heap, widgetHeapMB: wheap, renders: rc, widgetRenders: wrc, lastRenderMs: rms, widgetLastRenderMs: wrms, broadcasts: broadcastCount, battles: store.career.regularBattles };
          samples.push(row);
          console.log('[PERF] ' + JSON.stringify(row));
        };
        await sample('t0');
        for (let i = 1; i <= 9; i++) {
          await sleep(20000);
          if (i === 3 || i === 6) { await js(`window.blitz.refresh(true)`); await sleep(1500); }
          await sample('t' + (i * 20) + 's');
        }
        fetchJson = realFetch;
        const cpus = samples.map((s) => s.cpu), rsss = samples.map((s) => s.rssMB);
        console.log('[PERF] SUMMARY=' + JSON.stringify({ cpuAvg: +(cpus.reduce((a, b) => a + b, 0) / cpus.length).toFixed(1), cpuMax: Math.max(...cpus), rssFirst: rsss[0], rssLast: rsss[rsss.length - 1], rssMax: Math.max(...rsss), heapFirst: samples[0].heapMB, heapLast: samples[samples.length - 1].heapMB, widgetHeapFirst: samples[0].widgetHeapMB, widgetHeapLast: samples[samples.length - 1].widgetHeapMB, rendersMain: samples[samples.length - 1].renders, rendersWidget: samples[samples.length - 1].widgetRenders, broadcasts: broadcastCount, battlesStart: samples[0].battles, battlesEnd: samples[samples.length - 1].battles }));
      } catch (e) {
        console.log('[PERF] FAILED: ' + (e && e.stack || e));
      }
      app.quit();
    }, 2000);
  }

  // 2.1.15: first launch of a new version — ask Windows to rebuild the
  // icon cache once, so the taskbar stops showing the pre-2.1.8 icon
  // cached at pin time (the icon in the build itself is already new).`
  maybeRefreshTaskbarIconOnVersionChange();
  // Automatic update check on launch (2.1.14: one quiet check 8 s after
  // start, so it never blocks the window) and then every 6 hours in the
  // background, quietly: a new version shows the banner + the card button
  // becomes «Обновить сейчас» + one OS notification (see
  // notifyUpdateAvailable); nothing is downloaded or installed by itself.
  // TEST ONLY: BLITZ_TEST_AUTOUPDATE_MS overrides the 6 h period so the
  // periodic check can be observed under xvfb.
  logUpdater('auto update check scheduled: on launch (8 s, only if last check >6 h ago) and every 6 h');
  setTimeout(() => {
    // 2.2.6 (D-M1, п.202): автопроверка при запуске — только если
    // последняя УСПЕШНАЯ проверка была больше 6 ч назад (или её не
    // было). Ручная «проверить сейчас» — всегда (checkForUpdates(true)).
    const last = store.lastUpdateCheckAt ? Date.parse(store.lastUpdateCheckAt) : 0;
    if (last && Date.now() - last < 6 * 60 * 60 * 1000) { logUpdater('auto update check on launch skipped: last successful check ' + store.lastUpdateCheckAt); return; }
    logUpdater('auto update check on launch'); checkForUpdates(false);
  }, 8000);
  const UPDATE_CHECK_MS = process.env.BLITZ_TEST_AUTOUPDATE_MS ? (parseInt(process.env.BLITZ_TEST_AUTOUPDATE_MS, 10) || 5000) : 6 * 60 * 60 * 1000;
  setInterval(() => { if (process.env.BLITZ_TEST_AUTOUPDATE) console.log('[TEST] periodic update check'); checkForUpdates(false); }, UPDATE_CHECK_MS);
  // Stats refresh on the chosen interval (2.1.10: 30 s / 1 / 2 / 5 min
  // / manually — see scheduleAutoRefresh; manual mode has no timer).
  // The 1 s renderer tick only updates local clocks (session duration)
  // and its own countdown; it never calls the API by itself.
  scheduleAutoRefresh();
  app.on('activate', () => { if (!mainWin && !widgetWin) createMainWindow(); });
}).catch((e) => {
  // 2.2.6 (D-M1, Q02): падение стартапа — в error.log + честный диалог,
  // если окна так и не появилось. В тестах диалог не показывается.
  try { logAppError('FATAL', 'startup failed: ' + ((e && e.stack) || (e && e.message) || String(e))); } catch (e2) {}
  try { flushSaveStoreSync(); } catch (e2) {}
  try { if (!anyWindowCreated && !isTestMode()) dialog.showErrorBox('Blitz Stats', 'Приложение не запустилось, подробности в error.log'); } catch (e2) {}
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---------- Проверка отправителя IPC + валидация аргументов (п.116) ----------
// Все окна грузят только локальные файлы (loadFile), поэтому легитимный
// отправитель — всегда file://. Известный нелокальный отправитель —
// отклоняется; неизвестный (senderFrame недоступен) — пропускается, чтобы
// не сломать легитимные вызовы при смене API Electron.
const __origIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => __origIpcHandle(channel, async (e, ...args) => {
  try {
    const u = (e && e.senderFrame && e.senderFrame.url) || (e && e.sender && typeof e.sender.getURL === 'function' ? e.sender.getURL() : '') || '';
    if (u && !u.startsWith('file://')) {
      try { logAppError('ERROR', 'IPC отклонён: ' + channel + ' от ' + u.slice(0, 160)); } catch (e2) {}
      throw new Error('IPC отклонён: недоверенный отправитель');
    }
  } catch (err) {
    if (err && /недоверенный отправитель/.test(String(err && err.message))) throw err;
    /* проверка недоступна — пропускаем, как раньше */
  }
  return listener(e, ...args);
});
function isPlainObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
ipcMain.handle('get-state', () => getState());
// 2.2.6: самодиагностика — состояние для экрана «Диагностика» и ручной прогон.
ipcMain.handle('get-diagnostics', () => diagStateForUi());
ipcMain.handle('run-diagnostics', async () => { const r = await runDiagnosticsNow('manual'); return r || diagStateForUi(); });
// 2.2.6: IPC идей — Discord, OCR-скаут, сравнение танков, триал, хоткеи.
ipcMain.handle('discord-status', () => { const st = discordPresence.status(); return Object.assign({}, st, { setup: DiscordRPC.DISCORD_SETUP }); });
ipcMain.handle('scout-battle', async (e, imagePath) => scoutBattle(imagePath));
ipcMain.handle('scout-pick-image', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters: [{ name: 'Скриншоты', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    return (r && !r.canceled && r.filePaths && r.filePaths[0]) ? r.filePaths[0] : null;
  } catch (e) { return null; }
});
ipcMain.handle('compare-tanks', async (e, aId, bId) => {
  try { return TankCompare.compareTanks(Number(aId), Number(bId), { specs: TankSpecs, averages: BlitzkitAverages, statsA: perTankStats(aId), statsB: perTankStats(bId), names: tankNameMap() }); }
  catch (e) { return { tankA: { id: aId, name: 'Танк ' + aId, hasSpecs: false }, tankB: { id: bId, name: 'Танк ' + bId, hasSpecs: false }, rows: [], attribution: safeTankCompareAttribution(), error: String(e && e.message || e) }; }
});
ipcMain.handle('hotkey-status', () => hotkeyStatus);
ipcMain.handle('trial-status', () => trialClientStatus());
ipcMain.handle('trial-check', async () => {
  if (!hwidLicense.isTrialServerConfigured(TrialClient)) return { ok: false, reason: 'trial-server-not-configured', message: 'Сервер пробного периода пока не настроен — работает локальный пробный период (3 дня с первого запуска).', status: trialClientStatus() };
  try { const r = await TrialClient.checkTrial(trialDeps()); broadcast(); return Object.assign({ ok: true }, r); }
  catch (e) { return { ok: false, reason: 'check-failed', message: String(e && e.message || e), status: trialClientStatus() }; }
});
ipcMain.handle('trial-start', async (e, email) => {
  if (!hwidLicense.isTrialServerConfigured(TrialClient)) return { ok: false, reason: 'trial-server-not-configured', message: 'Сервер пробного периода пока не настроен — работает локальный пробный период (3 дня с первого запуска).', status: trialClientStatus() };
  const em = String(email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return { ok: false, reason: 'bad-email', message: 'Проверьте адрес почты.' };
  try { const r = await TrialClient.startTrial(em, trialDeps()); broadcast(); return Object.assign({ ok: true }, r); }
  catch (e) { return { ok: false, reason: 'start-failed', message: String(e && e.message || e), status: trialClientStatus() }; }
});
// TEST ONLY (2.2.6): BLITZ_TEST_IDEAS=1 — живой прогон wiring идей под xvfb:
// статус каждого модуля из реального main-процесса, затем выход.
// BLITZ_TEST_IDEAS_SHOT — путь к PNG 1920x1080 для сквозного OCR-теста.
async function runIdeasSelfTest() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = (k, v) => { try { console.log('[TEST] ideas ' + k + '=' + JSON.stringify(v)); } catch (e) { console.log('[TEST] ideas ' + k + '=unstringifiable'); } };
  try {
    await sleep(2000);
    out('discord', discordPresence.status());
    out('hotkey', hotkeyStatus);
    out('gameWatcher', { started: !!gameWatcher });
    const s = getState();
    out('state', { quests: (s.quests || []).length, questsDone: (s.quests || []).filter((q) => q.done).length, trend: s.trend && s.trend.status, farmTop: (s.farm && s.farm.topByXp || []).length, farmCreditsOk: !!(s.farm && s.farm.credits && !s.farm.credits.ok), trialConfigured: !!(s.trialClient && s.trialClient.configured), trialState: s.trialClient && s.trialClient.state, discordConnected: !!(s.discord && s.discord.connected) });
    const ids = Object.keys((TankSpecs && TankSpecs.tanks) || {}).slice(0, 2).map(Number);
    if (ids.length === 2) {
      const r = TankCompare.compareTanks(ids[0], ids[1], { specs: TankSpecs, averages: BlitzkitAverages, statsA: null, statsB: null, names: tankNameMap() });
      out('compare', { rows: r.rows.length, a: r.tankA.name, b: r.tankB.name });
    }
    const shot = process.env.BLITZ_TEST_IDEAS_SHOT;
    if (shot) {
      const r = await scoutBattle(shot);
      out('scout', { ok: r.ok, reason: r.reason || null, trusted: r.trustedCount, players: (r.players || []).length, names: (r.players || []).map((p) => p.nickname) });
    } else { out('scout', { skipped: 'no-shot' }); }
    out('done', true);
  } catch (e) { console.log('[TEST] ideas error=' + (e && e.stack || e)); }
  setTimeout(() => { try { app.quit(); } catch (e) { try { process.exit(0); } catch (e2) {} } }, 500);
}

ipcMain.handle('refresh', async (e, force) => refreshStats(!!force));
ipcMain.handle('search-players', async (e, q, region) => searchPlayers(String(q || '').slice(0, 64), region || store.settings.region || 'eu'));
ipcMain.handle('search-clans', async (e, q, region) => searchClans(String(q || '').slice(0, 64), region || store.settings.region || 'eu'));
ipcMain.handle('clan-members', async (e, clanId, region) => clanMembers(clanId, region || store.settings.region || 'eu'));
ipcMain.handle('select-account', async (e, id, nickname, region) => selectAccount(id, nickname, region));
ipcMain.handle('clear-account', () => { store.account = null; store.career = null; store.topTanks = []; topTanksAttempted = false; topTanksError = null; store.tracking = null; trackingView = null; store.duo = null; duoView = null; store.period = 'all'; store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: 0, baseDamage: 0, baseWins: 0, battles: 0, damage: 0, wins: 0 }; store.sessionBattles = []; saveStore(); broadcast(); return true; });
ipcMain.handle('set-mode', (e, m) => { if (m !== 'regular' && m !== 'rated') return false; store.mode = m; store.period = 'all'; saveStore(); broadcast(); return true; });
ipcMain.handle('set-period', (e, p) => { if (!['session', 'today', 'week', 'month', 'all', 'custom'].includes(p)) return false; store.period = p; saveStore(); broadcast(); return true; });
// 2.2.5 (п.70/56/14/191): произвольный период, Recent N, карточка танка, энциклопедия.
ipcMain.handle('set-custom-period', (e, from, to) => {
  const ok = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!ok(from) || !ok(to) || from >= to) return { ok: false, message: 'Укажите две даты: начало раньше конца (ГГГГ-ММ-ДД).' };
  store.customPeriod = { from, to }; store.period = 'custom'; saveStore(); broadcast();
  return { ok: true };
});
ipcMain.handle('set-recent-n', (e, n) => { store.recentN = RECENT_OPTIONS.includes(Number(n)) ? Number(n) : 100; saveStore(); broadcast(); return true; });
ipcMain.handle('get-tank-profile', async (e, tankId) => fetchTankProfile(tankId));
ipcMain.handle('check-encyclopedia', async () => fetchEncyclopediaInfo());
ipcMain.handle('set-widget-view', (e, v) => { store.widgetView = v; saveStore(); broadcast(); return true; });
// 2.2.1: «Вернуть на место» — виджет обратно в правый верхний угол.
ipcMain.handle('reset-widget-position', () => { const p = defaultWidgetPos(); store.widgetPos = p; saveStore(); if (widgetWin && !widgetWin.isDestroyed()) { try { widgetWin.setPosition(p.x, p.y); } catch (e) { /* ignore */ } } broadcast(); return { ok: true, x: p.x, y: p.y }; });
// widget-v2 IPC: drag-grip (p.16), view cycle + next display (p.12/15),
// edge-dock (p.19), explicit display choice (p.15), grid snap (p.15).
ipcMain.handle('widget-drag-start', () => { try { if (widgetWin && !widgetWin.isDestroyed()) widgetWin.setIgnoreMouseEvents(false); } catch (e) { /* click-through not enabled */ } return true; });
ipcMain.handle('widget-drag-end', () => { try { if (widgetWin && !widgetWin.isDestroyed() && store.settings && store.settings.widgetClickThrough) widgetWin.setIgnoreMouseEvents(true, { forwardMouseEvents: true }); } catch (e) { /* ignore */ } return true; });
ipcMain.handle('cycle-widget-view', () => cycleWidgetView());
ipcMain.handle('move-widget-next-display', () => moveWidgetToNextDisplay());
ipcMain.handle('toggle-widget-dock', () => { store.settings.widgetDocked = !(store.settings && store.settings.widgetDocked); saveStore(); applyWidgetSettings(); broadcast(); return store.settings.widgetDocked; });
ipcMain.handle('set-widget-display', (e, id) => {
  try {
    const displays = screen.getAllDisplays();
    const d = displays.find((x) => String(x.id) === String(id));
    if (!d || !widgetWin || widgetWin.isDestroyed()) return { ok: false };
    const sz = widgetWin.getSize();
    const pos = widgetGridPos(d.workArea, sz[0], sz[1], 2);
    widgetWin.setPosition(pos.x, pos.y);
    store.settings.widgetDisplay = String(d.id); store.widgetPos = pos; saveStore(); broadcast();
    return { ok: true, x: pos.x, y: pos.y };
  } catch (err) { return { ok: false }; }
});
ipcMain.handle('snap-widget-to-grid', (e, cell) => {
  try {
    if (!widgetWin || widgetWin.isDestroyed()) return { ok: false };
    const sz = widgetWin.getSize();
    const pos = widgetGridPos(widgetDisplayWorkArea(), sz[0], sz[1], cell);
    widgetWin.setPosition(pos.x, pos.y);
    store.widgetPos = pos; saveStore(); broadcast();
    return { ok: true, x: pos.x, y: pos.y };
  } catch (err) { return { ok: false }; }
});
ipcMain.handle('set-muted', (e, v) => { store.muted = !!v; saveStore(); broadcast(); return true; });
ipcMain.handle('set-widget-mode', (e, on) => { setWidgetMode(on); return true; });
// 2.1.9: «Сбросить сессию» — полный сброс: бои/победы/урон сессии,
// история боёв, последний бой и разбор, и танки сессии: если отслеживание
// запущено, оно начинается заново с текущих показателей танков. Если
// API недоступно и отслеживание не перезапустилось — старое отслеживание
// остаётся как есть, а в сообщении честно сказано, что танки не сброшены.
ipcMain.handle('reset-session', async () => {
  const c = store.career || {};
  store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: c.regularBattles || 0, baseDamage: (c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0)), baseWins: c.wins || 0, battles: 0, damage: 0, wins: 0 };
  store.sessionBattles = []; store.battleHistory = []; store.lastBattle = null;
  store.aiAnalysis = null; store.aiAnalysisError = null; store.aiSessionAnalysis = null; store.aiSessionError = null;
  let tanksNote = '';
  if (store.tracking) {
    const r = await startTracking();
    if (!r.ok) tanksNote = ' Танки сессии не сброшены (' + (r.message || 'ошибка API') + ') — попробуйте ещё раз при связи.';
  }
  saveStore(); broadcast();
  return { ok: true, message: 'Сессия сброшена.' + tanksNote };
});
ipcMain.handle('activate-license', async (e, k) => activateLicense(k));
ipcMain.handle('deactivate-license', () => deactivateLicense());
// Серверные лицензии v2 (поток 7): экспорт/импорт .blitz-license.
// 2.2.5: флаг включён, но сервер пока не настроен (нет токена) —
// честный отказ до деплоя Worker.
ipcMain.handle('export-license', async () => {
  if (!serverLicense.USE_SERVER_LICENSE || !serverLicenseToken) return { ok: false, reason: 'server_license_disabled', message: 'Сервер лицензий пока не настроен — экспорт станет доступен после подключения сервера.' };
  const r = await dialog.showSaveDialog({ defaultPath: 'blitz-stats-license.blitz-license', filters: [{ name: 'Blitz Stats license', extensions: ['blitz-license'] }] });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  const v = serverLicense.verifyOfflineToken(serverLicenseToken, serverLicense.PUBLIC_KEY_JWK);
  const out = serverLicense.exportLicenseFile(serverLicenseDeps(), r.filePath, v.valid ? v.payload.keyId : null, serverLicenseToken);
  return out;
});
ipcMain.handle('import-license', async () => {
  if (!serverLicense.USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled', message: 'Сервер лицензий пока не настроен — импорт станет доступен после подключения сервера.' };
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Blitz Stats license', extensions: ['blitz-license'] }] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, reason: 'cancelled' };
  try {
    const out = serverLicense.importLicenseFile(serverLicenseDeps(), r.filePaths[0]);
    if (out.ok) {
      store.license = { key: '', status: 'active', serverVerified: true, serverImported: true, activatedAt: new Date().toISOString(), onlineChecked: true, revokedCheck: 'ok' };
      store.activationMsg = { text: 'Лицензия восстановлена из резервной копии.', kind: 'ok', at: new Date().toISOString() };
      saveStore(); broadcast();
    }
    return out;
  } catch (e) {
    return { ok: false, reason: 'bad_file', message: 'Не удалось прочитать файл резервной копии.' };
  }
});
ipcMain.handle('record-battle', (e, b) => {
  if (!isPlainObj(b)) return { ok: false, reason: 'bad-data' };
  if (!store.career) return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  const lic = licenseState();
  if (!lic.activated && lic.trialExpired) return { ok: false, reason: 'trial-expired', message: 'Пробный период закончился — активируйте приложение ключом.' };
  const dmg = Math.max(0, parseInt(b.damage, 10) || 0);
  const win = !!b.win;
  const tankName = (b.tank && String(b.tank).slice(0, 60)) || '';
  const beforeSes = sessionStats(); // 2.2.3: винрейт сессии ДО боя — для всплывающего окна
  store.session.battles += 1; store.session.damage += dmg; if (win) store.session.wins += 1;
  store.sessionBattles.push({ at: new Date().toISOString(), damage: dmg, win, tank: tankName });
  // Manual records also feed the battle history + post-battle notice
  // (same shape as auto-detected battles; tank name included when the
  // user picked one in the record form).
  const entry = { at: new Date().toISOString(), battles: 1, damage: dmg, wins: win ? 1 : 0, source: 'manual', tank: tankName, frags: null, xp: null };
  store.battleHistory = (store.battleHistory || []).concat([entry]);
  pruneOldData();
  let record = false;
  if (dmg > (store.maxBattleDamage || 0)) { store.maxBattleDamage = dmg; record = true; queueCelebration('record', 'dmg:' + dmg + ':' + entry.at, dmg.toLocaleString('ru-RU') + ' урона за бой'); }
  // 2.2.5: конфетти при победе и сериях побед (вехи 3/5/10).
  if (win) queueCelebration('win', 'win:' + entry.at, 'Победа!');
  { const st = Celebrate.currentWinStreak(store.battleHistory); if (st === 3 || st === 5 || st === 10) queueCelebration('streak', 'streak:' + st + ':' + entry.at, st + ' ' + plural(st, 'победа', 'победы', 'побед') + ' подряд!'); }
  applyBattleRecords(); // 2.2.4: рекорды — из истории боёв
  store.lastBattle = { id: Date.now(), at: entry.at, battles: 1, damage: dmg, totalDamage: dmg, win, wins: win ? 1 : 0, record, tank: tankName };
  notifyAfterBattle(store.lastBattle); // 2.2.3: OS-уведомление после боя
  // 2.2.3: всплывающее окно после боя (фраги/опыт вручную не
  // записываются — честно null, а не выдумка).
  showBattleToast({ win, battles: 1, damage: dmg, totalDamage: dmg, tank: tankName, record, frags: null, xp: null, sesWinrateBefore: beforeSes.winrate, sesWinrateAfter: sessionStats().winrate, sesAvgDamageBefore: beforeSes.avgDamage, sesAvgDamageAfter: sessionStats().avgDamage });
  maybeAiAnalyze(store.lastBattle);
  // also advance career totals so the session delta stays consistent offline
  store.career.regularBattles += 1; store.career.totalBattles += 1;
  if (win) store.career.wins += 1; else store.career.losses += 1;
  store.career.damageDealt += dmg;
  store.career.winrate = +(100 * store.career.wins / store.career.regularBattles).toFixed(2);
  store.career.avgDamage = Math.round(store.career.damageDealt / store.career.regularBattles);
  saveStore(); broadcast(); checkGoalCelebrations(); diagNoteBattle(); return sessionStats(); // 2.2.6: самодиагностика — счётчик боёв + перезапуск после боя
});
// 2.2.6: офлайн-фоны — значения тем из OFFLINE_BGS в renderer
// (assets/offline/backgrounds/*_4k.jpg, Poly Haven CC0).
const OFFLINE_THEME_VALUES = ['metal_plate', 'rusty_metal', 'green_metal_rust', 'corrugated_iron', 'rusty_corrugated_iron', 'metal_grate_rusty', 'brown_mud_02', 'burned_ground_01', 'dry_ground_rocks', 'rocky_terrain', 'asphalt_01', 'cracked_concrete', 'snow_02', 'sand_01', 'road_damaged', 'dark_rock'];
ipcMain.handle('save-settings', async (e, s) => {
  if (!isPlainObj(s)) return { hasApiKey: !!store.settings.apiKey };
  if (s && typeof s.apiKey === 'string') {
    const nk = s.apiKey.trim();
    if (nk !== store.settings.apiKey) {
      // 2.1.9: changing the Wargaming key must never keep showing the
      // previous (someone else's / stale) account — drop the selected
      // account and everything that belongs to it; the user picks an
      // account again with the new key. The WG OpenID token was issued
      // for the old application_id, so it goes too.
      store.settings.apiKey = nk;
      if (!nk) store.settings.apiKeyEnc = '';
      store.account = null; store.career = null; store.topTanks = []; topTanksAttempted = false; topTanksError = null;
      store.tracking = null; trackingView = null; store.duo = null; duoView = null;
      vehiclesView = null; vehiclesError = null;
      store.session = { startedAt: new Date().toISOString(), gameDay: gameDayStr(), baseBattles: 0, baseDamage: 0, baseWins: 0, battles: 0, damage: 0, wins: 0 };
      store.sessionBattles = []; store.battleHistory = []; store.lastBattle = null;
      store.snapshots = []; store.dailyBase = null; store.aiAnalysis = null; store.aiAnalysisError = null;
      store.settings.nickname = ''; store.wgAuth = null;
      store.lastFetchAt = null; store.lastApiError = null; store.refreshRetryAt = null;
    }
  }
  if (s && s.nickname) store.settings.nickname = s.nickname;
  if (s && s.region) store.settings.region = s.region;
  // 2.2.6: офлайн-фоны Poly Haven — значения тем из OFFLINE_BGS
  // в renderer (assets/offline/backgrounds/*_4k.jpg).
  if (s && typeof s.theme === 'string' && ['battle', 'metal', 'sunset', 'classic'].concat(OFFLINE_THEME_VALUES).includes(s.theme)) store.settings.theme = s.theme;
  if (s && typeof s.aiProvider === 'string' && AI_PROVIDERS[s.aiProvider]) store.settings.aiProvider = s.aiProvider;
  if (s && typeof s.aiKey === 'string') { const nak = s.aiKey.trim(); if (!nak) store.settings.aiKeyEnc = ''; store.settings.aiKey = nak; }
  // 2.2.5 (P1, п.68/178): Gemini-ключ, Ollama, бета-канал.
  if (s && typeof s.geminiKey === 'string') { store.settings.geminiKey = s.geminiKey.trim(); }
  if (s && typeof s.ollama === 'boolean') store.settings.ollama = s.ollama;
  if (s && typeof s.betaChannel === 'boolean') { store.settings.betaChannel = s.betaChannel; try { autoUpdater.channel = betaChannelName(s.betaChannel); } catch (e) {} }
  if (s && typeof s.aiEnabled === 'boolean') store.settings.aiEnabled = s.aiEnabled;
  if (s && typeof s.notifyAfterBattle === 'boolean') store.settings.notifyAfterBattle = s.notifyAfterBattle; // 2.2.3: уведомления после боя
  if (s && typeof s.battlePopups === 'boolean') store.settings.battlePopups = s.battlePopups; // 2.2.3: всплывающие окна после боя (по умолчанию вкл)
  // 2.2.6: Discord, горячие клавиши, автодетект, озвучка.
  if (s && typeof s.discordEnabled === 'boolean') store.settings.discordEnabled = s.discordEnabled;
  if (s && typeof s.discordClientId === 'string') store.settings.discordClientId = s.discordClientId.trim().slice(0, 64);
  if (s && typeof s.widgetHotkey === 'string' && Hotkeys.isValidAccelerator(s.widgetHotkey)) store.settings.widgetHotkey = Hotkeys.normalizeAccelerator(s.widgetHotkey);
  if (s && typeof s.autoDetectGame === 'boolean') store.settings.autoDetectGame = s.autoDetectGame;
  if (s && typeof s.autoSessionOnGameLaunch === 'boolean') store.settings.autoSessionOnGameLaunch = s.autoSessionOnGameLaunch;
  if (s && typeof s.speechEnabled === 'boolean') store.settings.speechEnabled = s.speechEnabled;
  if (s && typeof s.speechRate === 'number' && s.speechRate >= 0.5 && s.speechRate <= 2) store.settings.speechRate = s.speechRate;
  if (s && typeof s.confetti === 'boolean') store.settings.confetti = s.confetti; // 2.2.5: конфетти (по умолчанию вкл)
  if (s && typeof s.soundTheme === 'string' && ['off', 'classic', 'soft', 'arcade'].includes(s.soundTheme)) store.settings.soundTheme = s.soundTheme; // 2.2.3: тема звуков (по умолчанию выкл)

  // 2.2.6: автоотчёты об ошибках — галочка «Отправлять отчёты об ошибках
  // разработчику» (по умолчанию вкл). ВЫКЛ — полностью отключает отправку:
  // очередь очищается, новых попыток не будет.
  if (s && typeof s.errorReporting === 'boolean') { store.settings.errorReporting = s.errorReporting; if (!s.errorReporting) { try { diagQueue().clear(); } catch (e) {} } }
  if (s && typeof s.aiModel === 'string') store.settings.aiModel = s.aiModel.trim();
  if (s && typeof s.widgetSize === 'string' && WIDGET_SIZES[s.widgetSize]) { store.settings.widgetSize = s.widgetSize; applyWidgetSettings(); }
  // 2.2.1: кастомизация виджета из шестерёнки (всё запоминается).
  if (s && s.widgetStats && typeof s.widgetStats === 'object') { const cur = (store.settings.widgetStats && typeof store.settings.widgetStats === 'object') ? store.settings.widgetStats : {}; store.settings.widgetStats = { winrate: s.widgetStats.winrate !== undefined ? !!s.widgetStats.winrate : (cur.winrate !== false), damage: s.widgetStats.damage !== undefined ? !!s.widgetStats.damage : (cur.damage !== false), battles: s.widgetStats.battles !== undefined ? !!s.widgetStats.battles : (cur.battles !== false), survival: s.widgetStats.survival !== undefined ? !!s.widgetStats.survival : (cur.survival === true) }; }
  if (s && typeof s.widgetFontSize === 'string' && ['small', 'medium', 'large'].includes(s.widgetFontSize)) store.settings.widgetFontSize = s.widgetFontSize;
  if (s && typeof s.widgetAccent === 'string' && ['', 'orange', 'blue', 'green', 'purple', 'red'].includes(s.widgetAccent)) store.settings.widgetAccent = s.widgetAccent;
  if (s && typeof s.widgetBg === 'string' && ['dark', 'transparent', 'tank'].includes(s.widgetBg)) store.settings.widgetBg = s.widgetBg;
  if (s && typeof s.widgetShowSession === 'boolean') store.settings.widgetShowSession = s.widgetShowSession;
  if (s && typeof s.widgetShowTank === 'boolean') store.settings.widgetShowTank = s.widgetShowTank;
  if (s && typeof s.widgetOpacity === 'number' && s.widgetOpacity >= 0 && s.widgetOpacity <= 1) { store.settings.widgetOpacity = s.widgetOpacity; applyWidgetSettings(); }
  // widget-v2: scale / lock / rows / icons / tilt-free / onboarding /
  // autostart / close behaviour / display / content protection / dock.
  // Every key autosaves immediately — there is no Save button anywhere.
  if (s && s.widgetScale !== undefined) { store.settings.widgetScale = clampWidgetScale(s.widgetScale); applyWidgetSettings(); }
  if (s && typeof s.widgetLocked === 'boolean') { store.settings.widgetLocked = s.widgetLocked; applyWidgetSettings(); }
  if (s && Array.isArray(s.widgetRows)) store.settings.widgetRows = normalizeWidgetRows(s.widgetRows);
  if (s && typeof s.widgetIcons === 'boolean') store.settings.widgetIcons = s.widgetIcons;
  if (s && typeof s.widgetTiltFree === 'boolean') { store.settings.widgetTiltFree = s.widgetTiltFree; refreshTrayMenu(); }
  if (s && typeof s.widgetOnboarded === 'boolean') store.settings.widgetOnboarded = s.widgetOnboarded;
  if (s && typeof s.widgetAutoPhase === 'boolean') store.settings.widgetAutoPhase = s.widgetAutoPhase;
  if (s && typeof s.widgetDisplay === 'string') store.settings.widgetDisplay = s.widgetDisplay;
  if (s && typeof s.widgetContentProtection === 'boolean') { store.settings.widgetContentProtection = s.widgetContentProtection; applyWidgetSettings(); }
  if (s && typeof s.widgetDocked === 'boolean') { store.settings.widgetDocked = s.widgetDocked; applyWidgetSettings(); }
  if (s && typeof s.autostart === 'boolean') { store.settings.autostart = s.autostart; applyAutostart(); refreshTrayMenu(); }
  if (s && typeof s.closeBehavior === 'string' && ['tray', 'exit', 'ask'].includes(s.closeBehavior)) { store.settings.closeBehavior = s.closeBehavior; refreshTrayMenu(); }
  if (s && typeof s.widgetStatsOpacity === 'number' && s.widgetStatsOpacity >= 0 && s.widgetStatsOpacity <= 1) { store.settings.widgetStatsOpacity = s.widgetStatsOpacity; }
  if (s && typeof s.accent === 'string' && ['orange', 'blue', 'green', 'purple', 'red'].includes(s.accent)) store.settings.accent = s.accent;
  if (s && typeof s.uiStyle === 'string' && ['classic', 'rounded', 'strict'].includes(s.uiStyle)) store.settings.uiStyle = s.uiStyle;
  if (s && typeof s.colorScheme === 'string' && ['dark', 'light'].includes(s.colorScheme)) store.settings.colorScheme = s.colorScheme;
  if (s && typeof s.colorblind === 'boolean') store.settings.colorblind = s.colorblind; // Premium Look 1.0.0: режим для дальтоников
  if (s && typeof s.bgFxVariant === 'string' && ['off', 'sparks', 'fire', 'smoke', 'snow', 'rain'].includes(s.bgFxVariant)) store.settings.bgFxVariant = s.bgFxVariant;
  if (s && typeof s.animatedBg === 'boolean') store.settings.animatedBg = s.animatedBg;
  // 2.1.10: auto-refresh interval (30 s / 1 / 2 / 5 min / manual = 0).
  // Remembered and applied immediately — the timer is re-scheduled.
  if (s && REFRESH_INTERVALS.includes(s.refreshIntervalMs)) { store.settings.refreshIntervalMs = s.refreshIntervalMs; scheduleAutoRefresh(); }
  // Electron 45: шифрование ключей асинхронно — пересчитать кэш
  // шифртекстов ДО saveStore(), иначе на диск уйдёт старый blob.
  await refreshKeyEncs();
  saveStore(); broadcast(); applyWidgetHotkey(); restartDiscordPresence().catch(() => {}); return { hasApiKey: !!store.settings.apiKey };
});
ipcMain.handle('request-ai-analysis', async (e, battleId, force) => requestAiAnalysis(battleId, !!force));
ipcMain.handle('request-ai-session-analysis', async (e, force) => requestAiSessionAnalysis(!!force));
ipcMain.handle('request-ai-account-analysis', async (e, force) => requestAiAccountAnalysis(!!force)); // 2.2.3
ipcMain.handle('open-update-download', () => {
  const url = (store.updateAvailable && store.updateAvailable.downloadUrl) || null;
  if (!url) return { ok: false, message: 'Ссылка на установщик недоступна.' };
  if (!openDownloadUrl(url)) return { ok: false, message: 'Ссылка на установщик не входит в список разрешённых (только GitHub-канал).' };
  return { ok: true };
});
ipcMain.handle('open-updater-log', () => {
  // 2.1.11: the user sends updater.log to the seller when OTA fails.
  try { return shell.openPath(updaterLogPath).then((err) => { if (err) shell.showItemInFolder(updaterLogPath); return true; }); }
  catch (e) { try { shell.showItemInFolder(updaterLogPath); } catch (e2) { /* ignore */ } return false; }
});
ipcMain.handle('log-renderer-error', (e, data) => {
  // Renderer сообщает о непойманной ошибке окна. Только запись в лог.
  try {
    const d = (data && typeof data === 'object') ? data : {};
    const parts = [String(d.message || 'неизвестная ошибка')];
    if (d.stack) parts.push(String(d.stack).split('\n').slice(0, 8).join('\n'));
    if (d.url) parts.push('url: ' + String(d.url));
    if (d.line) parts.push('line: ' + String(d.line));
    logAppError(d.type === 'rejection' ? 'REJECTION' : 'ERROR', parts.join('\n'));
    // 2.2.6: автоотчёт об ошибке окна — в очередь и попытка отправки.
    enqueueErrorReport({ name: 'RendererError', message: String(d.message || 'неизвестная ошибка'), stack: d.stack ? String(d.stack) : '' }).catch(() => {});
  } catch (err) { /* ignore */ }
  return true;
});
ipcMain.handle('open-error-log', () => {
  // Как open-updater-log: открыть error.log, чтобы игрок мог прислать его вручную.
  try { return shell.openPath(errorLogPath).then((err) => { if (err) shell.showItemInFolder(errorLogPath); return true; }); }
  catch (e) { try { shell.showItemInFolder(errorLogPath); } catch (e2) { /* ignore */ } return false; }
});
// 2.1.15: Settings button «Обновить значок на панели задач» — refreshes
// the Windows icon cache on demand (same ie4uinit.exe -show as the
// once-per-version run). Returns the message the button shows; on a
// non-Windows system it reports «skipped» instead of failing.
ipcMain.handle('refresh-taskbar-icon', async () => refreshTaskbarIcon('settings-button'));
ipcMain.handle('save-goal', (e, g) => {
  store.goals = (store.goals || []).filter((x) => x.id !== g.id);
  store.goals.push(g); if (g && g.id && g.target > 0 && store.career) { const cur = goalCurrentValue(g, store.career); if (Number.isFinite(cur) && cur >= Number(g.target)) { if (!store.celebrated || typeof store.celebrated !== 'object') store.celebrated = {}; Celebrate.markCelebratedSilent(store.celebrated, 'goal', 'goal:' + g.id); } } saveStore(); broadcast(); return true;
});
ipcMain.handle('delete-goal', (e, id) => { // 2.2.3: удаление цели из UI
  store.goals = (store.goals || []).filter((x) => x.id !== id);
  saveStore(); broadcast(); return true;
});
ipcMain.handle('start-tracking', async () => startTracking());
ipcMain.handle('refresh-tracking', async () => refreshTracking(true));
ipcMain.handle('reset-tracking', () => resetTracking());
// 2.2.0: танки сессии для вкладки «Сессия», виджета и превью экспорта —
// то же отслеживание (одна база), просто другим именем, как на сайте.
ipcMain.handle('get-session-tanks', async (e, force) => refreshTracking(!!force));
ipcMain.handle('reload-top-tanks', async () => reloadTopTanks());
ipcMain.handle('reload-achievements', async () => loadAchievements(true));
// 2.2.0: тихая «Что нового» — версия отмечается показанной сразу при
// показе модалки (без broadcast, чтобы модалка не закрылась тут же).
ipcMain.handle('mark-whats-new-seen', () => { store.lastSeenVersion = APP_VERSION; saveStore(); return true; });
ipcMain.handle('compare-player', async (e, id, nick, region) => comparePlayer(id, nick, region));
ipcMain.handle('preview-player', async (e, id, nick, region) => previewPlayer(id, nick, region));
ipcMain.handle('duo-start', async (e, id, nick, region) => startDuoSession(id, nick, region));
ipcMain.handle('duo-refresh', async () => refreshDuo(true));
ipcMain.handle('duo-reset', () => resetDuoSession());
ipcMain.handle('duo-stop', () => stopDuoSession());
ipcMain.handle('set-tracking-columns', (e, cols) => {
  const ok = Array.isArray(cols) && cols.length > 0 && cols.length <= 8 && cols.every((c) => TRACK_COLUMN_KEYS.includes(c));
  if (!ok) return { ok: false, message: 'Неверный набор столбцов.' };
  store.trackingColumns = cols; saveStore(); broadcast(); return { ok: true };
});
ipcMain.handle('get-vehicles', async (e, force) => fetchVehicles(!!force));
ipcMain.handle('achievements-refresh', async () => loadAchievements(true));
ipcMain.handle('wg-login', async (e, region) => startWgLogin(region || store.settings.region || 'eu'));
ipcMain.handle('wg-logout', async () => wgLogout());
ipcMain.handle('set-daily-goals', (e, g) => {
  store.dailyGoals = { targetBattles: Math.max(0, parseInt(g && g.targetBattles, 10) || 0), targetWinrate: Math.max(0, Math.min(100, parseFloat(g && g.targetWinrate) || 0)) };
  saveStore(); broadcast(); return { ok: true, goals: store.dailyGoals };
});
ipcMain.handle('dismiss-whats-new', () => { store.lastSeenVersion = APP_VERSION; saveStore(); broadcast(); return true; });
// Export stats (2.1.7, идея 8): JSON/CSV file with career + session +
// tracking + top tanks, via a save dialog. PNG export: the renderer draws
// a summary card on a canvas and sends the data URL here to be saved.
function exportRows() {
  const c = store.career || {};
  const s = sessionStats();
  const t = trackingView && trackingView.total ? trackingView.total : null;
  const rows = [
    ['Blitz Stats', APP_VERSION], ['Игрок', (store.account && store.account.nickname) || ''], ['Дата экспорта', new Date().toLocaleString('ru-RU')],
    [], ['Показатель', 'Значение'],
    ['Боёв (обычные)', c.regularBattles || ''], ['Побед', c.wins || ''], ['Винрейт, %', c.winrate != null ? c.winrate : ''],
    ['Средний урон', c.avgDamage != null ? c.avgDamage : ''], ['Точность, %', c.hitRate != null ? c.hitRate : ''],
    ['Выживаемость, %', c.survival != null ? c.survival : ''], ['Средний опыт', c.avgXp != null ? c.avgXp : ''],
    ['Среднее время боя, с', c.avgBattleTime != null ? c.avgBattleTime : ''],
    ['Боёв (рейтинг)', c.ratedBattles || ''], ['Всего боёв', c.totalBattles || ''],
    [], ['Сессия', ''], ['Боёв за сессию', s.battles], ['Побед за сессию', s.wins], ['Винрейт сессии, %', s.winrate != null ? s.winrate : ''], ['Средний урон за сессию', s.avgDamage != null ? s.avgDamage : '']
  ];
  if (t) rows.push([], ['Отслеживание', ''], ['Боёв', t.battles], ['Побед', t.wins], ['Винрейт, %', t.winrate != null ? t.winrate : ''], ['Средний урон', t.avgDamage != null ? t.avgDamage : '']);
  (store.topTanks || []).forEach((x) => { rows.push(['Топ-танк: ' + x.name, (x.battles || 0) + ' боёв, ' + (x.winrate != null ? x.winrate + '%' : '—')]); });
  return rows;
}
ipcMain.handle('export-stats', async (e, format) => {
  const fmt = format === 'csv' ? 'csv' : 'json';
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  const defName = 'blitz-stats-' + (store.account ? store.account.nickname : 'export') + '.' + fmt;
  const r = await dialog.showSaveDialog(win, { title: 'Сохранить статистику', defaultPath: defName, filters: fmt === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  try {
    let content;
    if (fmt === 'csv') {
      content = exportRows().map((row) => row.map((v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';')).join('\n');
    } else {
      content = JSON.stringify({ exportedAt: new Date().toISOString(), version: APP_VERSION, account: store.account, career: store.career, session: sessionStats(), sessionBattles: store.sessionBattles, tracking: trackingView, topTanks: store.topTanks, battleHistory: store.battleHistory, dailyProgress: dailyProgress() }, null, 2);
    }
    fs.writeFileSync(r.filePath, content, 'utf8');
    return { ok: true, path: r.filePath };
  } catch (err) { return { ok: false, reason: 'write-failed', message: 'Не удалось сохранить файл: ' + (err.message || err) }; }
});
ipcMain.handle('export-png', async (e, dataUrl) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) return { ok: false, reason: 'bad-data', message: 'Не удалось подготовить картинку.' };
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  const r = await dialog.showSaveDialog(win, { title: 'Сохранить картинку со статистикой', defaultPath: 'blitz-stats-' + (store.account ? store.account.nickname : 'export') + '.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  try { fs.writeFileSync(r.filePath, Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')); return { ok: true, path: r.filePath }; }
  catch (err) { return { ok: false, reason: 'write-failed', message: 'Не удалось сохранить файл: ' + (err.message || err) }; }
});
// ---------- P1 (2.2.5): реплеи, импорт/экспорт пакета, AI-коуч, клан, вотчлист, медали, бета, PDF ----------
ipcMain.handle('import-replays', async () => {
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  const r = await dialog.showOpenDialog(win, { title: 'Импорт реплеев .wotbreplay', filters: [{ name: 'Реплеи World of Tanks Blitz', extensions: ['wotbreplay'] }], properties: ['openFile', 'multiSelections'] });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, reason: 'cancelled' };
  const buffers = [];
  for (const p of r.filePaths) {
    try { buffers.push({ buffer: fs.readFileSync(p), name: path.basename(p) }); } catch (e) { /* битый файл — посчитается в failed */ }
  }
  return importReplays(buffers);
});
ipcMain.handle('clear-replays', () => clearReplays());
ipcMain.handle('import-stats', async () => {
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  const r = await dialog.showOpenDialog(win, { title: 'Импорт пакета Blitz Stats', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, reason: 'cancelled' };
  try { const text = fs.readFileSync(r.filePaths[0], 'utf8'); return importStatsText(text); }
  catch (err) { return { ok: false, message: 'Не удалось прочитать файл: ' + (err.message || err) }; }
});
ipcMain.handle('export-bundle', async () => {
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  const defName = 'blitz-stats-' + (store.account ? store.account.nickname : 'export') + '-bundle.json';
  const r = await dialog.showSaveDialog(win, { title: 'Экспорт данных (JSON, без ключей)', defaultPath: defName, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  try { fs.writeFileSync(r.filePath, JSON.stringify(buildExportBundleDoc(), null, 2), 'utf8'); return { ok: true, path: r.filePath }; }
  catch (err) { return { ok: false, reason: 'write-failed', message: 'Не удалось сохранить файл: ' + (err.message || err) }; }
});
ipcMain.handle('export-card-pdf', async () => {
  // п.321: экспорт карточки статистики в PDF — из main-процесса
  // (webContents.printToPDF); рендерер присылает готовый HTML карточки.
  const win = BrowserWindow.getFocusedWindow() || mainWin;
  if (!win) return { ok: false, message: 'Нет окна для печати.' };
  const r = await dialog.showSaveDialog(win, { title: 'Сохранить карточку как PDF', defaultPath: 'blitz-stats-card.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  try {
    const data = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
    fs.writeFileSync(r.filePath, data);
    return { ok: true, path: r.filePath };
  } catch (err) { return { ok: false, message: 'Не удалось сделать PDF: ' + (err.message || err) }; }
});
ipcMain.handle('request-ai-coach', async (e, force) => getAiCoach(!!force));
ipcMain.handle('fetch-clan-stats', async (e, clanId, region) => fetchClanStats(clanId, region || store.settings.region || 'eu'));
ipcMain.handle('fetch-clan-compare', async (e, a, b, region) => fetchClanCompare(a, b, region || store.settings.region || 'eu'));
ipcMain.handle('fetch-medals-full', async () => fetchMedalsFull());
ipcMain.handle('save-watchlist', (e, list) => saveWatchlist(list));
ipcMain.handle('fetch-watchlist-stats', async () => fetchWatchlistStats());
ipcMain.handle('load-averages', async (e, force) => { const av = await loadAverages(!!force); return av ? { ok: true, from: av.from, tanks: Object.keys(av.tanks || {}).length } : { ok: false, message: 'Не удалось загрузить средние BlitzKit.' }; });
ipcMain.handle('set-beta-channel', (e, on) => setBetaChannel(!!on));
ipcMain.handle('send-error-report', async (e, text) => {
  // 2.2.6: ручной отчёт из формы во вкладке «Диагностика» — вместо
  // GitHub Issue (11 дек 2026: всё наше, без внешних ссылок). Текст
  // пользователя попадает в error.message отчёта, чистится от секретов
  // тем же buildReport, что и автоотчёты; при выключенной галочке
  // «Отправлять отчёты» (errorReporting) — честный отказ.
  const msg = typeof text === 'string' ? text.trim().slice(0, 2000) : '';
  if (!msg) return { ok: false, message: 'Опишите проблему — пустой отчёт не отправляется.' };
  try {
    const ok = await enqueueErrorReport(new Error('Ручной отчёт пользователя: ' + msg));
    return ok ? { ok: true } : { ok: false, message: 'Отправка отчётов выключена в настройках (вкладка «Остальное»).' };
  } catch (err) { return { ok: false, error: 'Не удалось отправить отчёт: ' + (err && err.message ? err.message : String(err)) }; }
});
ipcMain.handle('verify-latest-signature', async (e, text, sig) => verifyLatestYmlSignature(text, sig));
ipcMain.handle('check-updates', async (e, manual) => checkForUpdates(!!manual));
ipcMain.handle('check-api-key', async (e, key) => checkApiKey(key));
ipcMain.handle('download-update', async () => downloadAndInstallUpdate());
ipcMain.handle('close-window', (e, mode) => { if (mode === 'widget' && widgetWin) { widgetWin.hide(); setWidgetMode(false); } else if (mainWin) { mainWin.hide(); } return true; });
ipcMain.handle('close-battle-toast', () => { hideBattleToast(); return true; }); // 2.2.3: тост сам закрывается (клик/✕/таймер)
ipcMain.handle('widget-height', (e, h) => {
  if (widgetWin && !widgetWin.isDestroyed()) {
    // 2.1.7 strip: content is one short row (~40px). Old clamp (200..420)
    // would force a tall empty window; allow the compact height.
    // 2.1.9: setSize() is ignored on a non-resizable window when SHRINKING
    // (the gear panel grew the window to ~146 px, closing it reported 40 px
    // but the window stayed tall) — same workaround as applyWidgetSettings:
    // briefly allow resizing, apply the size, lock it again.
    // 2.2.1: панель настроек виджета (~780 px) и список танков сессии
    // (до 8 строк) не влезали в старый предел 160 px — окно обрезало их.
    // Новый предел 840 px. И setSize только когда высота реально
    // изменилась: раньше окно дёргалось при каждом рендере виджета.
    // 2.2.6: h — CSS-пиксели контента, а окно — в DIP при zoomFactor:
    // физическая высота = h × scale, иначе при scale 1.5 панель настроек
    // (780 CSS px) получала 780 DIP вместо 1170 и обрезалась снизу.
    // Запоминаем CSS-высоту для applyWidgetSettings (см. там).
    const height = Math.max(36, Math.min(840, Math.round(h) || WIDGET_H));
    lastWidgetCssH = height;
    const sc = clampWidgetScale(store.settings && store.settings.widgetScale);
    let physH = Math.round(height * sc);
    try { const wa = widgetDisplayWorkArea(); physH = Math.min(physH, Math.max(36, wa.height)); } catch (e) { /* ignore */ }
    physH = Math.max(28, physH);
    const [w, curH] = widgetWin.getSize();
    if (Math.abs(curH - physH) < 1) return true;
    widgetWin.setResizable(true);
    widgetWin.setSize(w, physH);
    widgetWin.setResizable(false);
  }
  return true;
});
// 2.2.5: автоширина виджета под содержимое плашки (зеркало widget-height):
// окно растёт, когда значений много, и не давит их в слоты по 5px, из-за
// чего подписи и цифры налезали друг на друга. Ширина ограничена рабочей
// областью того монитора, где виджет (getDisplayMatching).
ipcMain.handle('widget-width', (e, w) => {
  if (widgetWin && !widgetWin.isDestroyed()) {
    let maxW = 1200;
    try { const d = screen.getDisplayMatching(widgetWin.getBounds()); if (d && d.workAreaSize) maxW = Math.max(340, d.workAreaSize.width - 16); } catch (_) {}
    // 2.2.6: w — CSS-пиксели (зеркало widget-height): физическая ширина
    // = w × scale, иначе при scale 1.5 контент обрезался справа.
    // Запоминаем CSS-ширину для applyWidgetSettings (см. там).
    const cssW = Math.max(320, Math.min(1200, Math.round(w) || 440));
    lastWidgetCssW = cssW;
    const sc = clampWidgetScale(store.settings && store.settings.widgetScale);
    // 2.2.6 (дым №13): окно не уже пресета размера. Ширина w
    // считается только по ВИДИМЫМ элементам (кнопки ↔/⤢/ручка
    // скрыты до наведения), поэтому без пола окно сжималось до 320px,
    // а средний/широкий при 320px не влезают в один ряд математически
    // — полоска заворачивалась на вторую строку. В доке пол не действует.
    const docked = !!(store.settings && store.settings.widgetDocked);
    const floorW = docked ? 320 : Math.max(320, Math.round(widgetWidth() * sc));
    const width = Math.max(floorW, Math.min(maxW, Math.round(cssW * sc)));
    const [curW, h] = widgetWin.getSize();
    if (Math.abs(curW - width) < 1) return true;
    widgetWin.setResizable(true);
    widgetWin.setSize(width, h);
    widgetWin.setResizable(false);
  }
  return true;
});
