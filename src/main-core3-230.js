// main-core3-230.js — чистые функции/константы main (распил main.js
// порция 3, 2.3.0): дословно, без Electron/store/окон. Чистых на
// ~500 строк не набралось — честно 356 строк блоков: остальное в
// main либо Electron/store/окна, либо OTA/isTestMode/apiHost/wgBase,
// либо ленивые модули, чья загрузка на старте ломала бы lazy.
// biome-ignore-all format: дословный вынос из main.js (formatter там выкл).
// biome-ignore-all lint/correctness/noUnusedVariables: дословный вынос, catch (e) как в main.js.
// biome-ignore-all lint/complexity/useOptionalChain: дословный вынос, выражения как в main.js.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const noteSwallowedError = (e) => { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }; // ПBF16-230
const { lazyRequire } = require('./main-core2-230.js');
const { TRIAL_DAYS, validateKeyFormat, machineId, machineIdStable, LICENSE_VALIDATE_INTERVAL_MS } = require('./main-core4-230.js'); // распил порция 4: байты ratchet
const Diagnostics = require('./diagnostics.js');
const Automation = require('./automation.js');
const WidgetAdvice = require('./widget-advice.js');
const WidgetLayout = require('./widget-layout.js');
const WidgetReliability = require('./widget-reliability.js');
const KeyLayout = require('./key-layout.js');
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)
const LogRotate = require('./log-rotate.js');
const Coach229 = require('./renderer/coach229.js');
const Autostart = lazyRequire('./autostart.js');
const TankCompare = lazyRequire('./tank-compare.js');
const Pm228 = lazyRequire('./pm228.js');
// methods36-D M18a/M26a: монитор порядка событий + журнал входных
// событий (record-replay; только каналы и типы аргументов, без значений).
const eventOrderMonitor = Diagnostics.createEventOrderMonitor();
const inputJournal = Diagnostics.createInputJournal({ seed: 23036 });
// methods36-C M8: monitorEventLoopDelay p99/max в main + performance.mark
// вокруг IPC/OCR/рендера — заморозки event loop видны в диагностике,
// а не только p75 открытия в renderer.
const { monitorEventLoopDelay, performance: nodePerformance } = require('node:perf_hooks');
const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
eventLoopDelay.enable();
// ПDH0826D16-ZI03 сводка — за окно с последнего сброса, не за всю жизнь
// процесса: окно 60 с, внутри окна отдаётся кэш сводки, по истечении
// гистограмма сбрасывается и окно начинается заново.
let eventLoopWindowStart = Date.now();
let eventLoopSummaryCache = null;
function eventLoopDelaySummary() {
  const now = Date.now();
  if (eventLoopSummaryCache && now - eventLoopWindowStart < 60000)
    return eventLoopSummaryCache;
  const summary = {
    p50Ms: Math.round(eventLoopDelay.percentile(50) / 1e5) / 10,
    p99Ms: Math.round(eventLoopDelay.percentile(99) / 1e5) / 10,
    maxMs: Math.round(eventLoopDelay.max / 1e5) / 10,
    windowMs: now - eventLoopWindowStart,
  };
  eventLoopDelay.reset();
  eventLoopWindowStart = now;
  eventLoopSummaryCache = summary;
  return summary;
}
let perfMarkCount = 0;
function perfMark(name) {
  try {
    if (typeof name !== 'string' || !name) return;
    // KQ01-230: метки не копятся вечно — периодический clearMarks (кап).
    if (++perfMarkCount > 256) { perfMarkCount = 0; performance.clearMarks(); }
    const clean = name.slice(0, 128);
    if (clean.startsWith('ipc:')) performance.mark('ipc:' + clean.slice(4));
    else if (clean.startsWith('ocr:')) performance.mark('ocr:' + clean.slice(4));
    else if (clean.startsWith('render:')) performance.mark('render:' + clean.slice(7));
    else performance.mark(clean);
  } catch (e) { noteSwallowedError(e); }
}
const protoArgs = process.defaultApp && typeof process.argv[1] === 'string' && process.argv[1].trim() !== '' && !process.argv[1].startsWith('-') && !/^[a-z][a-z0-9+.-]*:/i.test(process.argv[1].trim().replace(/^[a-z]:(?=[\\/])/i, '')) && !/\.(wotbreplay|blitz-license|exe|dll|bat|cmd|ps1|html?|txt)$/i.test(process.argv[1].trim()) && (/[\\/]/.test(process.argv[1]) || process.argv[1].trim() === '.' || process.argv[1].trim() === '..' || /\.(js|json|asar)$/i.test(process.argv[1].trim())) ? [path.resolve(process.argv[1])] : undefined; /* DH2229D16-ZJU04 глубокая ссылка/файл данных argv[1] — не путь приложения dev-протокола; DH14-230 флаг/пустой тоже */
const pendingDeepLinks = [];
function isPortableExe() {
  // EC10-230: portable распаковывается в %TEMP% (как protoPortable).
  // KQ03-230: значение флага парсится: =false/пустое — не portable.
  const normZJU = (p) => String(p || '').trim().replace(/^"+|"+$/g, '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase(); /* DH2229D16-ZJU05 */
  for (const a of process.argv) {
    if (a === '--') break;
    if (typeof a !== 'string' || !a.startsWith('--portable-exe=')) continue;
    const v = a.slice('--portable-exe='.length).trim();
    if (!v || ['false', '0', 'no', 'off'].includes(v.toLowerCase())) continue;
    if (normZJU(v) === normZJU(process.execPath)) return true; /* DH2229D16-ZJU05 подсказка на сам текущий exe доверяется, чужая установленную копию в portable не переводит */
  }
  try {
    const t = os.tmpdir().toLowerCase().replace(/[\\/]+$/, '');
    // KQ02-230: TEMP в корне диска — не признак portable (иначе весь диск).
    if (!t || /^[a-z]:$/.test(t) || t === '/') return false;
    const e = process.execPath.toLowerCase();
    return e === t || e.startsWith(t + '\\') || e.startsWith(t + '/');
  } catch (err) { noteSwallowedError(err); return false; }
}
// ПА 2.2.8: честные записи самовосстановления для диагностики —
// каждое восстановление называет, что было бито и что сделано.
const recoveryNotices = [];
function noteRecovery(code) {
  try {
    const text = Automation.recoveryNotice(code);
    if (text && !recoveryNotices.includes(text)) recoveryNotices.push(text);
  } catch (e) { noteSwallowedError(e); /* уведомление не должно ронять запуск */ }
}
const ERROR_LOG_MAX_BYTES = LogRotate.ERROR_LOG_MAX_BYTES; // ротация: больше 200 КБ не растём
// 2.2.7 (пакет 6б): одинаковая строка error.log — не чаще раза в
// минуту, повторы считаются и помечаются ×N (раньше повторяющаяся
// ошибка писала синхронно в лог на каждое событие — диск/CPU игрока
// и вытеснение полезного хвоста ротацией). FATAL не подавляется.
const errorLogSuppressor = new Diagnostics.LogRepeatSuppressor();
// AC7: один файловый диалог за раз на всё приложение (IPC-стек
// диалогов поверх друг друга запрещён); второй вызов честно
// возвращается как отменённый.
let dialogInFlight = false;
async function guardedDialog(open) {
  if (dialogInFlight) return { canceled: true, filePaths: [], reason: 'dialog-in-flight' };
  dialogInFlight = true;
  try { return await open(); } finally { releaseDialog(); }
}
// П25CI-PE07: подтверждения — тот же замок, что файловые диалоги,
// но очередью: подтверждение ждёт открытый диалог, а не встаёт
// поверх него и не теряется как «отменено».
const dialogWaiters = [];
const DIALOG_WAIT_MAX = 8; // DH2219-PT08: кап очереди ожидающих подтверждений
const DIALOG_WAIT_DEADLINE_MS = 60000; // дедлайн ожидания: зависший диалог не крутит поллинг
function releaseDialog() {
  const next = dialogWaiters.shift();
  if (next) {
    clearTimeout(next.timer);
    next.resolve(true); // замок переходит ожидающему, dialogInFlight остаётся true
  } else {
    dialogInFlight = false;
  }
}
async function guardedMessageBox(open) {
  if (dialogInFlight) {
    if (dialogWaiters.length >= DIALOG_WAIT_MAX)
      return { response: 2, canceled: true, reason: 'dialog-in-flight' }; // DH0224D17-ZMF02 занятость — отмена во всех раскладках кнопок, не «выйти/закрыть»
    const acquired = await new Promise((resolve) => {
      const waiter = { resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const i = dialogWaiters.indexOf(waiter);
        if (i >= 0) dialogWaiters.splice(i, 1);
        resolve(false);
      }, DIALOG_WAIT_DEADLINE_MS);
      if (waiter.timer.unref) waiter.timer.unref();
      dialogWaiters.push(waiter);
    });
    if (!acquired) return { response: 2, canceled: true, reason: 'dialog-in-flight' }; // DH0224D17-ZMF02 занятость — отмена во всех раскладках кнопок, не «выйти/закрыть»
  } else {
    dialogInFlight = true;
  }
  try { return await open(); } finally { releaseDialog(); }
}
// ПBQ-GA06: занятость диалога — не «Отменено»: честная причина и сообщение.
function dialogCancelResult(r) {
  return r && r.reason === 'dialog-in-flight'
    ? { ok: false, reason: 'dialog-in-flight', message: 'Диалог уже открыт — завершите его и повторите.' }
    : { ok: false, reason: 'cancelled' };
}
// 2.2.7 (пакет 3, п.8): авто-компакт при игре — runtime-состояние,
// настройка widgetSize пользователя не перезаписывается: пока игра
// запущена, эффективный размер compact; игра закрыта — снова
// пользовательский. Ручная смена размера во время игры уважается
// до следующего запуска игры (WidgetAdvice.autoCompactManualSize).
const widgetAutoCompact = WidgetAdvice.createAutoCompact();
function widgetWidth() { return WidgetLayout.widgetGeometry().w; } // ПВ п.6/п.7: ширина константна, размер — только масштаб (zoom)
const REGIONS = { eu: 'EU', na: 'NA', asia: 'Asia' };
const storeMutationJournal = [];
const KEY_ENC_PREFIX = 'enc:v1:';
const keyEncFailedBySlot = {}; // MAXA3-230: отказ шифрования — по слотам, успех одного секрета не маскирует отказ другого
const cachedSecretEncs = {}; // id -> {plain, enc} (память, не диск)
// 2.2.4: хранилище под контролем — store.json растёт (снимки, история
// боёв, кэш метаданных танков). Лимит 8 МБ: при превышении сначала
// урезаются старые данные (снимки и история старше 90 дней), и только
// если не помогло — ошибка становится ВИДИМОЙ (storeSaveError в
// getState -> баннер в UI), а не глотается молча, как раньше.
const STORE_SIZE_LIMIT_BYTES = 8 * 1024 * 1024;
// 2.2.6 (D-M1, п.280): отложенная запись store.json — debounce +
// async. Цепочка saveStoreChain сериализует записи, чтобы две
// асинхронные записи не пересеклись. Бэкап (.bak) — та же логика, что
// была в синхронной версии: копия ПОСЛЕДНЕГО ХОРОШЕГО состояния до
// перезаписи, битый текущий файл хорошую копию не перезатирает.
const STORE_WRITE_DEBOUNCE_MS = 500;
function atomicFallbackLog(what) {
  // KQ16-230: одна строка лога — переводы строк в what/code не подделывают записи.
  // LM14-230: и scrub секретов (api_key=… в what не в console.error).
  const oneLine = (v) => Diagnostics.scrubText(String(v == null ? '' : v).replace(/[\p{Cc}\p{Cf}]/gu, ' '));
  return (err) => { try { console.error('[store] atomic rename failed for ' + oneLine(what) + ' (' + oneLine((err && err.code) || err) + '), direct write fallback'); } catch (e) { noteSwallowedError(e);} };
}
const WIDGET_STATS_DEFAULT = { winrate: true, damage: true, battles: true, survival: false };
// Адрес приёмника отчётов — ЖИВОЙ (развёрнут 11 Dec 2026 ~11:40 CET):
// https://blitz-stats-error-reports.atomscar1.workers.dev/report
// (см. patch/live-values.md в пакете blitz-stats-error-reports).
// Если приёмник недоступен — отчёты копятся локально (максимум 20)
// и уходят при следующем прогоне диагностики.
// Галочка «Отправлять отчёты об ошибках разработчику»
// (store.settings.errorReporting, по умолчанию ВЫКЛ — opt-in): когда ВЫКЛ —
// не отправляется и не копится вообще ничего, очередь очищается.
const ERROR_REPORT_URL = 'https://blitz-stats-error-reports.atomscar1.workers.dev/report';
const AI_GATEWAY_URL = 'https://blitz-stats-ai.atomscar1.workers.dev/ai/advise'; // 2.2.7: ключ только на Worker, в приложение не зашивается
const aiExact = Coach229.createAiExact({ sha256Hex: Diagnostics.sha256Hex, now: Date.now }); // MAXA1-230: настоящее объявление (было внутри комментария -> ReferenceError внешнего ИИ); exact-match кэш, только память
// Краш-дампы (п.31): отправка только при включённых отчётах И флаге
// crashDumpUpload (по умолчанию выкл) на свой приёмник; метаданные без
// ника/ключей/путей, дамп целиком, лимит 5 МБ, отметка отправленных в
// store. Приёмник ещё не задеплоен — флаг выключен, отправок нет.
const CRASH_UPLOAD_URL = 'https://blitz-stats-crash-reports.atomscar1.workers.dev/crash';
const DIAG_INTERVAL_MS = 5 * 60 * 1000; // самодиагностика каждые 5 минут
const diagRuntime = {
  startedAt: Date.now(),
  installId: null,
  lastRun: null,
  history: [],
  counters: { battlesSeen: 0, refreshes: 0, errors: 0 }, widgetClicks: WidgetReliability.emptyClickStats(), // ПН: спасённые/потерянные клики кнопок виджета
  queue: null,
  pipeline: null, // пакет 6б: дедуп error-отчётов + backoff flush
  flushTimer: null,
  timer: null,
  runInFlight: false,
  flushInFlight: false,
  rerunTimer: null,
  lastExplanation: null,
  explainInFlight: false,
  lastDataViolationSig: '',
  // 2.3.0 пакет 1: расписание health-checks по типам + backoff сети +
  // сигнатура для дедупа лога (health-checks230.js через Diagnostics).
  healthLastRunById: {},
  networkFailStreak: 0,
  lastNetworkFailAt: 0,
  lastHealthSignature: '',
  lastAutoFailSig: '', // живая диагностика: дедуп авто-отчёта при сбое
  monitor: null, // 2.3.0 ИИ-мониторинг (ai-monitoring230.js, лениво)
  monitoring: null, // последний observeChecks: инциденты/integrity/shouldAnalyze
};
// DL04-230 (web diagnostics endpointConfigured): приёмник — только
// публичный https без userinfo/секрета в query/fragment; loopback/
// private/internal и IPv4-mapped IPv6 в hex-форме URL
// ([::ffff:127.0.0.1] нормализуется в ::ffff:7f00:1) — не приёмник.
function diagEndpointSet(url) {
  const u = url == null ? ERROR_REPORT_URL : String(url);
  if (!u || u.includes(Diagnostics.ERROR_REPORT_URL_PLACEHOLDER)) return false;
  let parsed;
  try {
    parsed = new URL(u);
  } catch (e) {
    noteSwallowedError(e);
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash)
    return false;
  for (const k of parsed.searchParams.keys()) {
    const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
      /^(token|apikey|applicationid|auth|authorization|password|passwd|secret|key|session|sessionid|refresh|access|pin|credential|credentials|signature|cookie|bearer|jwt|otp|dsn|webhook|license|licence)$/.test(
        norm,
      ) ||
      /(token|secret|password|passwd|apikey|privatekey|licensekey|authcode)$/.test(norm)
    )
      return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost') return false;
  if (/\.(?:local(?:host)?|in(?:ternal|tranet)|lan|home|corp|private|onion)$/.test(host))
    return false;
  const isPrivateV4 = (a, b) =>
    [127, 10, 0].includes(a) ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224;
  if (host.includes(':')) {
    const h6 = host.replace(/^\[|\]$/g, '');
    // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах, не только mapped.
    return !(
      ['::1', '::'].includes(h6) ||
      /^fe[89ab]/.test(h6) ||
      /^f[cd]/.test(h6) ||
      /^2001:db8:/.test(h6) ||
      /^64:ff9b:1:/.test(h6) ||
      specialIpv6(h6) /* ПDH0009D17-ZKX01 специальные IPv6 — не публичный хост  */ ||
      embeddedIpv4s(h6).some((v4) => {
        const o = v4.split('.').map(Number);
        return isPrivateV4(o[0], o[1]);
      })
    );
  }
  const embedded = /^(?:(\d+)\.(\d+)\.\d+\.\d+(?:\.|$)|(\d+)-(\d+)-\d+-\d+\.)/.exec(host);
  if (embedded && isPrivateV4(+(embedded[1] || embedded[3]), +(embedded[2] || embedded[4])))
    return false;
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  return !(v4 && isPrivateV4(+v4[1], +v4[2]));
}
const CONSENT_VERSION = '1.3'; // EB14: версия политики на момент согласия
const TASKBAR_ICON_HINT = 'Если значок на панели задач всё ещё старый — открепите приложение от панели задач и закрепите его заново: Windows запоминает значок закреплённого ярлыка при закреплении и не обновляет его сама.';
function runCmdLogged(cmd, args, timeoutMs) {
  // Best-effort spawn with a timeout: resolves {ok, code} and never hangs
  // the caller (a detached child whose 'exit' never fires must not block).
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok, code) => { if (settled) return; settled = true; resolve({ ok, code }); };
    try {
      // nosemgrep justification (detect-child-process): cmd is only the absolute System32 ie4uinit.exe path from fixed production callers, or BLITZ_TEST_ICON_CMD — a local self-test env var set by the operator running the app. No user/remote input reaches the command; args are fixed literals.
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }); // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process, blitz-no-shell-open-unchecked -- cmd только System32 ie4uinit или локальный self-test env оператора
      // KQ15-230: таймаут убивает ребёнка, а не только перестаёт ждать.
      const to = setTimeout(() => {
        try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); }
        catch (e) { noteSwallowedError(e); try { child.kill('SIGKILL'); } catch (e2) { noteSwallowedError(e2); } }
        finish(false, 'timeout');
      // LM18-230: Infinity/NaN/огромный timeout — дефолт/кламп, не
      // TimeoutOverflow с setTimeout=1мс и мгновенным timeout.
      }, Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(Math.floor(timeoutMs), 2147483647) : 20000);
      child.on('error', (e) => { clearTimeout(to); finish(false, 'spawn-error: ' + (e.message || e)); });
      child.on('exit', (code) => { clearTimeout(to); finish(code === 0, code); });
      try { child.unref(); } catch (e) { noteSwallowedError(e); /* ignore */ }
    } catch (e) { finish(false, 'throw: ' + (e.message || e)); }
  });
}
// widget-v2 p.13: --hidden (from autostart) = start minimised to tray.
const startHidden = (() => { const i = process.argv.indexOf('--'); return process.argv.slice(0, i < 0 ? undefined : i).includes('--hidden'); })(); // П25CI-PE08: флаг только до '--'
const API_REFRESH_MS = 1000; // ПJ-АПД230: дефолт 1000 везде (store, миграция 2.2.7, UI-селект)
const REFRESH_INTERVALS = [1000, 5000, 30000, 60000, 120000, 300000, 0];
function autostartExe() {
  return Autostart.resolveExePath({
    env: process.env,
    argv: process.argv,
    execPath: process.execPath,
    exists: (p) => { try { return fs.existsSync(p); } catch (e) { return false; } }
  });
}
const tankProfileCache = {};
function safeTankCompareAttribution() {
  try { return TankCompare.ATTRIBUTION || ''; } catch (e) { return ''; }
}
// 2.1.11.1 (п.163): глобальный лимитер WG API — не больше 10 запросов
// в любую секунду (rolling window, все регионы api.wotblitz.*).
// Тот же гейт, что в web-blitz.js: без него пачки энциклопедии/
// достижений давали до 14 запросов в секунду (поймано тестом stream4 163).
const WG_REQ_TIMES = [];
const WG_MAX_PER_SEC = 10;
let WG_LAST_START = 0; // 2.1.11.1: минимум 100 мс между стартами (см. web).
function isWgUrl(url) { try { const uZJI = new URL(String(url)); if (uZJI.username || uZJI.password) return false; return /^api\.(wotblitz|worldoftanks)\.(eu|com|asia|ru)$/.test(uZJI.hostname.toLowerCase().replace(/\.$/, '')); } catch (e) { return false; } } /* DH2159D16-ZJI02 credentials — не WG URL, паритет web */ // ПНЕТ/KQ11-230 + П23BF-FC05: точный api-хост как web/system, включая .ru; произвольный поддомен слот не тратит
const wgPauseCapFA = { raw: 0, until: 0 }; // П27FA-VR01 зафиксированный кап паузы
const wgGateWaiters = []; // П27FC-VU06 очередь ждущих гейта: билет по порядку прихода
async function wgRateGate(gateDeadlineAt, pausedUntilFn, signalArg) {
  // П26DO-SK01: отмена ожидания гейта не тратит слот WG. Сигнал —
  // третьим аргументом или в токене дедлайна (Number с .signal),
  // который net-fetch пробрасывает через обёртки (u, deadline).
  const gateSignal = signalArg || (gateDeadlineAt && gateDeadlineAt.signal) || null;
  const gateDeadlineMs = Number(gateDeadlineAt) || 0;
  // П27FC-VU06: билет в очереди ждущих — слот резервирует только
  // голова очереди, новичок не обгоняет давно ждущих при освобождении.
  // ПDH0126D16-TC06: кап очереди + пробуждение по освобождению головы
  // (promise-уведомление), не поллинг 25 мс каждого ждущего.
  if (wgGateWaiters.length >= 200) return { queueRetryAfterMs: wgGateWaiters.length * 110 }; // полная очередь: честный срок дренажа, не дефолт
  const ticket = { wake: null };
  wgGateWaiters.push(ticket);
  const waitTurnTC = () => new Promise((resolve) => {
    let t = null;
    const finish = () => { if (t) clearTimeout(t); if (gateSignal && typeof gateSignal.removeEventListener === 'function') gateSignal.removeEventListener('abort', finish); if (ticket.wake === finish) ticket.wake = null; resolve(); };
    ticket.wake = finish;
    if (gateDeadlineMs) t = setTimeout(finish, Math.max(0, gateDeadlineMs - Date.now()));
    if (gateSignal && typeof gateSignal.addEventListener === 'function') gateSignal.addEventListener('abort', finish, { once: true });
  });
  try {
  for (;;) {
    if (gateSignal && gateSignal.aborted) return false;
    // DH1619-KF03: пауза лимита WG enforced в самом гейте — поиск/кланы/мета/force
    // во время паузы в WG не ходят и лимит не продлевают; отказ локальный с остатком.
    const autoRefreshPausedUntil = typeof pausedUntilFn === 'function' ? Number(pausedUntilFn()) || 0 : 0;
    // П26DN-SG05 + П27FA-VR01: кап 5 минут фиксируется при первом виде
    // сырого значения: повторный вызов после отката часов не продлевает
    // паузу заново, через кап гейт открывается, даже если хранимое
    // значение вызывающего всё ещё далеко в будущем.
    if (autoRefreshPausedUntil > Date.now()) {
      if (wgPauseCapFA.raw !== autoRefreshPausedUntil) { wgPauseCapFA.raw = autoRefreshPausedUntil; wgPauseCapFA.until = Math.min(autoRefreshPausedUntil, Date.now() + 300000); }
      if (wgPauseCapFA.until > Date.now()) return { pausedUntil: wgPauseCapFA.until };
    } else if (wgPauseCapFA.raw && wgPauseCapFA.raw <= Date.now()) { wgPauseCapFA.raw = 0; wgPauseCapFA.until = 0; }
    if (gateDeadlineMs && Date.now() >= gateDeadlineMs) return false; // ПНЕТ: бюджет гейта истёк — слот задним числом не тратим
    const now = Date.now();
    // ПDU-CZAS4-230: часы ушли назад — метки из будущего сбрасываем,
    // иначе wait/gap > 2^31-1 переполняет setTimeout в busy-loop,
    // а меньший откат блокирует гейт на срок отката.
    if (WG_LAST_START > now + 1000) WG_LAST_START = 0;
    for (let i = WG_REQ_TIMES.length - 1; i >= 0; i--) if (WG_REQ_TIMES[i] > now + 1000) WG_REQ_TIMES.splice(i, 1);
    while (WG_REQ_TIMES.length && WG_REQ_TIMES[0] <= now - 1000) WG_REQ_TIMES.shift();
    // KQ12-230: сон не выходит за deadline вызывающего бюджета.
    const sleepClamped = async (ms) => {
      const budget = gateDeadlineMs ? gateDeadlineMs - Date.now() : ms;
      await new Promise((r) => {
        // ПDH1129D15-ZM02: слушатель снимается и при обычном пробуждении,
        // а не копится по одному на каждый опрос очереди (25 мс).
        let t = null;
        const onAbortZM = () => { clearTimeout(t); finishZM(); };
        const finishZM = () => {
          if (gateSignal && typeof gateSignal.removeEventListener === 'function')
            gateSignal.removeEventListener('abort', onAbortZM);
          r();
        };
        t = setTimeout(finishZM, Math.max(0, Math.min(ms, budget)));
        if (gateSignal && typeof gateSignal.addEventListener === 'function')
          gateSignal.addEventListener('abort', onAbortZM, { once: true });
      });
    };
    if (wgGateWaiters[0] !== ticket) { await waitTurnTC(); continue; } // П27FC-VU06 + ПDH0126D16-TC06 ждём уведомление головы
    if (WG_REQ_TIMES.length >= WG_MAX_PER_SEC) {
      const waitMs = Math.min(1000, Math.max(1, WG_REQ_TIMES[0] + 1000 - Date.now() + 1));
      await sleepClamped(waitMs);
      continue;
    }
    const gapMs = Math.min(1000, WG_LAST_START + 110 - now); // 2.1.11.2 (п.163): 110 мс — запас под лаг диспетчеризации, см. web-blitz.js
    if (gapMs > 0) { await sleepClamped(gapMs); continue; }
    if (gateSignal && gateSignal.aborted) return false; // П26DO-SK01
    if (gateDeadlineMs && Date.now() >= gateDeadlineMs) return false;
    WG_REQ_TIMES.push(Date.now()); WG_LAST_START = Date.now(); return true;
  }
  } finally {
    const ti = wgGateWaiters.indexOf(ticket);
    if (ti >= 0) wgGateWaiters.splice(ti, 1);
    const headTC = wgGateWaiters[0];
    if (headTC && headTC.wake) headTC.wake(); // ПDH0126D16-TC06
  }
}
// ПDW-230: coalesce одинаковых поисков в полёте — двойной клик/два экрана
// с одним (q, region) делят один WG-запрос, а не палят лимит двумя.
const searchPlayersInFlight = new Map();
const searchClansInFlight = new Map();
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
const TANK_STATS_FIELDS_FULL = 'tank_id,battle_life_time,last_battle_time,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_NO_TIME = 'tank_id,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_MIN = 'tank_id,mark_of_mastery,all.battles,all.wins,all.damage_dealt';
function tankStatsEntry(t) {
  // KQ10-230: пустой all не затеняет statistics — слияние по полям.
  const st = {};
  // DH0109D17-ZLO06: дозаполнение отсутствующих полей из statistics/all —
  // да; конфликт известных значений одного поля — честный null, не победа
  // порядка слияния. «5» и 5 — один факт.
  const canonMergeZLO = (v) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v);
  for (const src of [t && t.statistics, t && t.all]) {
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src)) {
        if (v == null) continue;
        if (k in st && st[k] != null && canonMergeZLO(st[k]) !== canonMergeZLO(v)) st[k] = null;
        else if (!(k in st) || st[k] != null) st[k] = v;
      }
    }
  }
  const cnt = (v) => {
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    return Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : null;
  };
  const lastRaw = t ? t.last_battle_time : null;
  const lastCnt = cnt(lastRaw);
  const maxSec = Math.floor(Date.now() / 1000) + 300; // LM16-230 допуск 5 минут
  // П27EX-VP06: отсутствующие/битые бои — null («—»), не выдуманные 0.
  const battlesRaw = cnt(st.battles);
  const battlesN = battlesRaw == null ? 0 : battlesRaw;
  // П27EX-VP05: физические капы на бой, как в buildCareer (фраги/засветы
  // 7, опыт 10000, выстрелы 1000, полученный урон 20000, время 3600);
  // невозможный тотал — null. Без известных боёв — абсолютный кап карьеры.
  const capped = (v, perBattle, absCap) => {
    const n = cnt(v);
    if (n == null) return undefined;
    return battlesRaw != null ? (n <= perBattle * battlesRaw ? n : null) : n <= absCap ? n : null;
  };
  const fragsCap = battlesN > 0 ? Math.max(7 * battlesN, 14) : 0; // DH0109D17-ZLO03 один бой — до 14 фрагов, как карьера ZLC03
  const winsRaw = cnt(st.wins);
  const lossesRaw = cnt(st.losses);
  const winsOk = winsRaw != null && battlesRaw != null && winsRaw <= battlesN && (lossesRaw == null || winsRaw + lossesRaw <= battlesN) ? winsRaw : null;
  const lossesOk = lossesRaw == null ? undefined : battlesRaw != null && lossesRaw <= battlesN && (winsRaw == null || winsRaw + lossesRaw <= battlesN) ? lossesRaw : null;
  const survivedRaw = cnt(st.survived_battles);
  const shotsOk = capped(st.shots, 1000, 10000000000);
  const hitsRaw = cnt(st.hits);
  const winSurvivedRaw = cnt(st.win_and_survived);
  const damageRaw = cnt(st.damage_dealt);
  const fragsRaw = cnt(st.frags);
  return {
    battles: battlesRaw, wins: winsOk, damage: damageRaw == null ? null : battlesRaw === 0 ? (damageRaw === 0 ? 0 : null) : (battlesRaw == null ? damageRaw <= 200000000000 : damageRaw <= Math.max(20000 * battlesN, 50000)) /* П28NE28-NE01 без боёв абсолютный кап, как damageReceived; льгота не для нуля */ ? damageRaw : null,
    losses: lossesOk, damageReceived: capped(st.damage_received, 20000, 200000000000),
    frags: fragsRaw == null ? undefined : battlesRaw != null ? (fragsRaw <= fragsCap ? fragsRaw : null) : fragsRaw <= 70000000 ? fragsRaw : null,
    survived: survivedRaw == null ? undefined : battlesRaw != null && survivedRaw <= battlesN ? survivedRaw : null,
    winSurvived: winSurvivedRaw == null ? undefined : winsOk != null && winSurvivedRaw <= winsOk && (survivedRaw == null || winSurvivedRaw <= survivedRaw) && !(survivedRaw != null && battlesRaw != null && winSurvivedRaw < winsOk + survivedRaw - battlesN) ? winSurvivedRaw : null, /* QC2359 нижняя граница пересечения */
    shots: shotsOk,
    hits: hitsRaw == null ? undefined : shotsOk != null && hitsRaw <= shotsOk ? hitsRaw : null, xp: capped(st.xp, 10000, 100000000000), capture: capped(st.capture_points, 100, 100000000), // П28MD28-MG06 захват ≤100/бой
    droppedCapture: capped(st.dropped_capture_points, 100, 100000000), spotted: capped(st.spotted, 7, 70000000), // П28MD28-MG06 оборона ≤100/бой
    battleTime: capped(t && t.battle_life_time != null ? t.battle_life_time : st.battle_time, 3600, 36000000000),
    lastBattleTime: lastCnt != null && lastCnt > 0 && lastCnt <= maxSec ? lastCnt : null,
    mastery: (() => { const v = t ? t.mark_of_mastery : null; const n = typeof v === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : v; return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null; /* DH2209D16-ZJN02 */ })()
  };
}


function aiStepError(reason, message, retryAfterSec) { const e = new Error(message || reason); e.reason = reason; if (Number.isFinite(Number(retryAfterSec)) && Number(retryAfterSec) > 0) e.retryAfterSec = Math.min(Number(retryAfterSec), 86400); return e; } // П24BL-NJ07
function aiTextValid(text, prompt) { const v = Pm228.validateAiLongText(text, prompt); if (!v.ok) console.log('[ai] разбор отклонён валидатором: ' + v.reasons.join('; ')); return v.ok; } // ПМ п.5
// ПАИК230: имя танка в промпт — только как данные (санитайзер
// advice-quality: инъекция через имя обрезается).
function cleanTankNameForPrompt(v) {
  return (WidgetAdvice.cleanTankName && WidgetAdvice.cleanTankName(v)) || null;
}
// ИИ-МАКС230: честный итог исчерпанной цепочки — причина и след шагов,
// а не молчаливый локальный fallback.
function aiChainFailure(res) {
  // KQ07-230: null/мусор в attempts не роняет сам путь ошибки.
  const attempts = (Array.isArray(res && res.attempts) ? res.attempts : []).filter((a) => a && typeof a === 'object');
  const has = (reason) => attempts.some((a) => a.reason === reason);
  // LM13-230: failureSummary — через scrub, секрет провайдера не в UI.
  const summary = Diagnostics.scrubText(String((res && res.failureSummary) || 'нет ответа'));
  if (has('invalid-numbers')) return { reason: 'invalid-numbers', message: 'Внешний ИИ прислал цифры не из ваших данных — разбор отклонён, показан локальный. Цепочка: ' + summary + '.' };
  if (has('limit')) return { reason: 'limit', message: 'Бесплатный дневной лимит ИИ исчерпан (Pollinations: 100 разборов в день с одного IP) и остальные провайдеры цепочки недоступны — попробуйте завтра или введите свой ключ Gemini/DeepSeek в настройках. Локальный разбор работает. Цепочка: ' + summary + '.' };
  if (has('bad-key')) return { reason: 'bad-key', message: 'Ключ ИИ отклонён провайдером — проверьте ключ в настройках; остальные провайдеры цепочки тоже недоступны. Локальный разбор работает. Цепочка: ' + summary + '.' };
  if (has('rate-limit')) return { reason: 'rate-limit', message: 'ИИ временно ограничил запросы (429) по всей доступной цепочке — попробуйте ещё раз через минуту. Локальный разбор работает. Цепочка: ' + summary + '.' };
  if (has('cooldown')) return { reason: 'cooldown', message: 'Бесплатный ИИ (Pollinations): подождите между запросами (лимит — 1 запрос в 45 сек), остальные провайдеры цепочки недоступны. Локальный разбор уже показан. Цепочка: ' + summary + '.' };
  if (has('no-key') && attempts.every((a) => a.status === 'skip')) return { reason: 'no-key', message: 'Для выбранного провайдера нужен ваш ключ — введите его в настройках (раздел «Разбор после боя») или выберите Pollinations. Локальный разбор работает без ключа. Цепочка: ' + summary + '.' };
  // KQ08-230: вся цепочка пропущена (disabled и пр.) — не «сеть недоступна».
  if (attempts.length && attempts.every((a) => a.status === 'skip')) return { reason: has('disabled') ? 'disabled' : 'unavailable', message: 'Внешний ИИ отключён или недоступен по настройкам — показан локальный разбор. Цепочка: ' + summary + '.' };
  return { reason: 'network', message: 'Внешний ИИ недоступен по всей цепочке (' + summary + ') — показан локальный разбор.' };
}
const WG_AUTH_APP_ID = '';
// Хост методов авторизации WG по региону (НЕ Blitz-хост api.wotblitz.*).
function wotApiHost(region) {
  // KQ17-230: регион нормализуется, NA не падает молча в EU.
  const r = String(region == null ? '' : region).trim().toLowerCase();
  return r === 'na' || r === 'com' ? 'api.worldoftanks.com' : r === 'asia' ? 'api.worldoftanks.asia' : r === 'ru' ? 'api.worldoftanks.ru' : r === 'eu' ? 'api.worldoftanks.eu' : null; /* DH1106D16-ZBM07 неизвестный регион не уходит молча в EU */
}
// Восстановление после краша рендерера / зависания (heartbeat ping-pong,
// unresponsive), лимит перезапусков с backoff, позиция по мониторам и
// возврат в видимую область при отключении монитора / смене разрешения.
// Всё пишется в error.log (logAppError, scrub секретов) и уходит в
// существующий механизм отчётов (enqueueErrorReport: тот же переключатель
// errorReporting и тот же scrub; в тестах отчёт не отправляется).
const widgetRecovery = {
  attempts: [], timer: null, heartbeatTimer: null, unresponsiveTimer: null,
  pingSeq: 0, pendingPingSeq: 0, pendingPingAt: 0, misses: 0,
  lastPongAt: 0, lastReason: '', gaveUp: false, createdAt: 0, stableSince: 0,
};
function stopWidgetHeartbeat() {
  if (widgetRecovery.heartbeatTimer) { clearInterval(widgetRecovery.heartbeatTimer); widgetRecovery.heartbeatTimer = null; }
}
const TOAST_W = 452, TOAST_H = 292; // ПИДЕАЛ: высота под все строки без обрезки совета // 2.2.8: моделька танка справа + знак/медали/совет/цель
// 2.2.8 (п.45): не-UI работа (целостность, средние, диагностика, флаги,
// Discord, триал) не конкурирует с первым экраном: очередь сбрасывается
// на ready-to-show главного окна, страховка — таймер 5 с (скрытый старт).
const deferredAfterShow = [];
let deferredFlushed = false;
let deferredFlushing = false;
function deferAfterShow(fn) {
  // KQ13-230: задача, отложенная во время flush, встаёт в хвост очереди,
  // а не прыгает вперёд уже стоящих (порядок A,B,C).
  if (deferredFlushed && !deferredFlushing) { try { fn(); } catch (e) { noteSwallowedError(e);} return; }
  deferredAfterShow.push(fn);
}
function flushDeferredAfterShow() {
  if (deferredFlushed || deferredFlushing) return;
  deferredFlushing = true;
  try {
    try { console.log('[BOOT] deferred non-UI tasks: ' + deferredAfterShow.length); } catch (e) { noteSwallowedError(e);}
    while (deferredAfterShow.length) {
      const queue = deferredAfterShow.splice(0);
      for (const fn of queue) { try { fn(); } catch (e) { noteSwallowedError(e);} }
    }
  } finally { deferredFlushing = false; deferredFlushed = true; }
}
// AC2: scout-battle принимает только путь, который сам main только что
// отдал из файлового пикера (provenance), а не произвольный путь из IPC.
const pickedScoutPaths = new Map();
// 2.2.7: класс танка для сравнения — из assets/offline/data/tanks.json
// (742 танка, поле type: heavyTank/mediumTank/lightTank/AT-SPG).
// Грузится один раз, кэш; нет файла — пустая карта, сравнение покажет «—».
let _tankClassesCache = null;
function tankClasses() {
  // KQ14-230: наружу копия, мутация вызывающего не отравляет кэш процесса.
  if (_tankClassesCache) return { ..._tankClassesCache };
  const map = {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets', 'offline', 'data', 'tanks.json'), 'utf8'));
    const list = (raw && raw.tanks) || [];
    list.forEach((t) => { if (t && t.id != null && t.type) map[String(t.id)] = t.type; });
  } catch (e) { noteSwallowedError(e); /* нет файла — честное «—» в сравнении */ }
  // LM17-230: пустой/упавший результат не кэшируется на весь процесс —
  // следующий вызов перечитает файл после транзиентной ошибки.
  if (Object.keys(map).length > 0) _tankClassesCache = map;
  return { ...map };
}
// 2.2.7: маскировка для сравнения — из assets/offline/data/camo.json
// (742 танка, [неподвижно, в движении, при выстреле], %; сгенерирован
// tools/gen-camo.js из файлов игры). Грузится один раз, кэш; нет файла —
// пустая карта, сравнение покажет «—».
let _tankCamoCache = null;
function tankCamo() {
  if (_tankCamoCache) return JSON.parse(JSON.stringify(_tankCamoCache));
  let map = {};
  try {
    map = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets', 'offline', 'data', 'camo.json'), 'utf8')) || {};
  } catch (e) { noteSwallowedError(e); /* нет файла — честное «—» в сравнении */ }
  if (map && typeof map === 'object') delete map._meta; // ФB-2б: _meta — не танк
  if (map && typeof map === 'object' && Object.keys(map).length > 0) _tankCamoCache = map; // LM17-230
  return JSON.parse(JSON.stringify(map));
}
// 2.2.7: офлайн-фоны — значения тем из OFFLINE_BGS в renderer
// (assets/offline/backgrounds/*_4k.jpg, 20 новых фонов).
const OFFLINE_THEME_VALUES = ['emblem', 'dawn_battle', 'winter_battle', 'desert_battle', 'night_city_ruins', 'hangar', 'forest_fog', 'night_explosions', 'coast_battle', 'thunderstorm', 'mountain_sunset', 'city_day', 'autumn_forest', 'swamp_fog', 'steppe', 'industrial', 'river_bridge', 'snow_mountains', 'airfield', 'castle_ruins', 'aurora'];
const recentRendererErrors = new Map();
// biome-ignore format: экспорт уплотнён (лимит ≤600).
module.exports = { eventOrderMonitor, inputJournal, eventLoopDelay, eventLoopDelaySummary, perfMark, protoArgs, pendingDeepLinks, isPortableExe, recoveryNotices, noteRecovery, ERROR_LOG_MAX_BYTES, errorLogSuppressor, guardedDialog, guardedMessageBox, dialogCancelResult, widgetAutoCompact, widgetWidth, REGIONS, storeMutationJournal, KEY_ENC_PREFIX, keyEncFailedBySlot, cachedSecretEncs, STORE_SIZE_LIMIT_BYTES, STORE_WRITE_DEBOUNCE_MS, atomicFallbackLog, WIDGET_STATS_DEFAULT, ERROR_REPORT_URL, AI_GATEWAY_URL, aiExact, CRASH_UPLOAD_URL, DIAG_INTERVAL_MS, diagRuntime, diagEndpointSet, CONSENT_VERSION, TASKBAR_ICON_HINT, runCmdLogged, TRIAL_DAYS, validateKeyFormat, machineId, machineIdStable, LICENSE_VALIDATE_INTERVAL_MS, startHidden, API_REFRESH_MS, REFRESH_INTERVALS, autostartExe, tankProfileCache, safeTankCompareAttribution, WG_REQ_TIMES, WG_MAX_PER_SEC, isWgUrl, wgRateGate, searchPlayersInFlight, searchClansInFlight, TANK_STATS_FIELDS_FULL, TANK_STATS_FIELDS_NO_TIME, TANK_STATS_FIELDS_MIN, tankStatsEntry, aiStepError, aiTextValid, cleanTankNameForPrompt, aiChainFailure, WG_AUTH_APP_ID, wotApiHost, widgetRecovery, stopWidgetHeartbeat, TOAST_W, TOAST_H, deferredAfterShow, deferAfterShow, flushDeferredAfterShow, pickedScoutPaths, tankClasses, tankCamo, OFFLINE_THEME_VALUES, recentRendererErrors };
