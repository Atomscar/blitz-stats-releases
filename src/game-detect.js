// Blitz Stats — автодетект запущенной игры (идея №5).
// Только чтение списка процессов (tasklist / ps) — игра не трогается:
// ни файлы, ни память, ни процесс. Сессия стартует сама при запуске игры,
// при выходе — колбэк onExit с длительностью (main показывает «Итоги сессии»).
// Steam и Microsoft Store: имена процессов различаются, поэтому матчим
// только по явному списку подтверждённых имён (ПИГР230: голый blitz.exe
// и шаблон wotblitz_* убраны — чужой процесс не «игра»). Подстрочная эвристика
// «blitz в имени» УБРАНА (2.2.7, красный дым): собственный процесс
// приложения называется «Blitz Stats.exe» (productName, executableName
// не задан) и матчился сам собой — авто-виджет прятал главное окно при
// каждом запуске, а onExit не срабатывал никогда.
// Имена-кандидаты проверены по открытым источникам лишь частично:
// точное имя на конкретном ПК подтверждает первый запуск вотчера
// (он пишет его в лог), список легко расширить в KNOWN_NAMES.

const { execFile } = require('node:child_process'); // nosemgrep: blitz-no-shell-open-unchecked -- импорт; единственный вызов ниже с абсолютным System32 tasklist
function noteSwallowed(e) {
  // ПDH2254D16-ZJZ01 бросающий hook не роняет вотчер
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
function pausedFlag(v) {
  // ПDH2254D16-ZJZ04 строковый bool паузы — тот же словарь, что boolish автозапуска
  if (typeof v === 'string')
    return ['true', '1', 'yes', 'y', 'on', 'enabled'].includes(v.trim().toLowerCase());
  return v === true || v === 1;
}

// Явные кандидаты (нижний регистр). Steam: wotblitz.exe; MS Store (UWP):
// процесс тоже обычно называется wotblitz.exe, но встречаются варианты.
const KNOWN_NAMES = Object.freeze([
  'wotblitz.exe',
  'world of tanks blitz.exe',
  'worldoftanksblitz.exe',
  'wotblitz_uwp.exe',
]); /* DH2146D16-ZJG12 слитное имя процесса — та же игра */

// ПDH0346D16-UN05: длительность итога не заявляет недостигнутую
// единицу и знает старшие: 20 с — «20 сек» (не «0 мин»), 25 ч —
// «1 дн 1 ч» (не «1500 мин»). Полные единицы floor, остаток назван.
function durationLabelUN05(durMs, lang) {
  lang = (() => {
    const l = typeof lang === 'string' ? lang.trim().toLowerCase().split(/[-_]/)[0] : '';
    return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru';
  })(); // ПDH0144D17-ZLV02
  const units = {
    ru: ['сек', 'мин', 'ч', 'дн'],
    en: ['sec', 'min', 'h', 'd'],
    uk: ['сек', 'хв', 'год', 'дн'],
  }[lang] || ['сек', 'мин', 'ч', 'дн'];
  if (typeof durMs !== 'number' || !Number.isFinite(durMs) || durMs < 0) return '—'; // ПDH2139D16-ZJB04 неизвестная длительность не заявляет выдуманный ноль
  const ms = durMs;
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return sec + ' ' + units[0];
  const min = Math.floor(sec / 60);
  if (min < 60) return min + ' ' + units[1];
  const hrs = Math.floor(min / 60);
  const remMin = min - hrs * 60;
  if (hrs < 24) return hrs + ' ' + units[2] + (remMin ? ' ' + remMin + ' ' + units[1] : '');
  const days = Math.floor(hrs / 24);
  if (days > 36500) return lang === 'en' ? 'long ago' : 'давно'; // ПDH2139D16-ZJB04 астрономическая длительность капится, как подписи возраста
  const remHrs = hrs - days * 24;
  return (
    days.toLocaleString(lang === 'en' ? 'en-US' : lang === 'uk' ? 'uk-UA' : 'ru-RU') +
    ' ' +
    units[3] +
    (remHrs ? ' ' + remHrs + ' ' + units[2] : '') +
    (remMin ? ' ' + remMin + ' ' + units[1] : '')
  ); /* DH1054D16-ZBI05 остаток минут не теряется и при нуле полных часов */ // ПDH2139D16-ZJB04 дни с группировкой тысяч по локали
}

// Собственные процессы приложения/установщика — никогда не «игра»,
// даже если когда-нибудь попадут под шаблон ниже.
const OWN_NAME_RE = /^(blitz stats|blitzstats|blitz-stats)/;

function normName(n) {
  if (typeof n !== 'string') return '';
  // Путь к процессу опознаётся по basename: C:\\Games\\wotblitz.exe — игра.
  // JG21-230: trailing slash/dot (Windows их игнорирует) — не false-negative.
  const parts = n
    .trim()
    .replace(/^"+|"+$/g, '')
    .split(/[\\/]/)
    .filter((p) => p.trim());
  const base = parts.length ? parts[parts.length - 1] : '';
  return String(base || '')
    .trim()
    .replace(/[. ]+$/, '')
    .toLowerCase();
}

function looksLikeBlitz(processName) {
  const n = normName(processName);
  if (!n) return false;
  if (OWN_NAME_RE.test(n)) return false;
  /* DH2146D16-ZJG12: разделители имени (пробел/подчёркивание/дефис)
     не меняют игру; собственный Blitz Stats отсечён выше и в слитной
     форме собственным regex. */
  const flat = n.replace(/[\s_-]+/g, '');
  if (OWN_NAME_RE.test(flat)) return false;
  return KNOWN_NAMES.some((k) => k.replace(/[\s_-]+/g, '') === flat);
}

// Разбор вывода `tasklist /FO CSV /NH`:
// "wotblitz.exe","1234","Console","1","123 456 K"
// IL22-230: кап имён процессов (реальный tasklist — сотни, не сотни
// тысяч); сканируем построчно и останавливаемся на капе, не split всего.
const MAX_PROCESS_NAMES = 10000;
function parseTasklistCsv(text) {
  const names = [];
  const str = typeof text === 'string' ? text : String(text || '');
  let pos = 0;
  while (pos <= str.length && names.length < MAX_PROCESS_NAMES) {
    const nl = str.indexOf('\n', pos);
    const line = nl < 0 ? str.slice(pos) : str.slice(pos, nl);
    const m = line.match(/^\s*"([^"]+)"/);
    if (m) names.push(m[1]);
    if (nl < 0) break;
    pos = nl + 1;
  }
  return names;
}

// Разбор вывода `ps -e -o comm=` (не-Windows, для тестов/разработки).
function parsePsOutput(text) {
  // JG20-230: построчный скан с остановкой на капе, не split 4M строк.
  const out = [];
  const str = typeof text === 'string' ? text : String(text || '');
  let pos = 0;
  while (pos <= str.length && out.length < MAX_PROCESS_NAMES) {
    const nl = str.indexOf('\n', pos);
    const line = nl < 0 ? str.slice(pos) : str.slice(pos, nl);
    const name = line.trim();
    if (name) out.push(name.slice(0, 1024));
    if (nl < 0) break;
    pos = nl + 1;
  }
  return out;
}

function detectFromList(processNames) {
  const list = Array.isArray(processNames) ? processNames : [];
  // FM05-230: бросающий геттер элемента списка — элемент пропускается,
  // pollOnce не отклоняется и вотчер не умирает на мусоре.
  let len = 0;
  try {
    len = list.length;
  } catch (e) {
    noteSwallowed(e); // ПDH2254D16-ZJZ01
    return { running: false, processName: null };
  }
  // JG19-230: кап списка до скана — 50k элементов не читаются целиком.
  const capped = Math.min(len, MAX_PROCESS_NAMES);
  for (let i = 0; i < capped; i++) {
    let name = '';
    try {
      name = normName(list[i]);
    } catch (e) {
      noteSwallowed(e); // ПDH2254D16-ZJZ01
      continue;
    }
    if (looksLikeBlitz(name)) return { running: true, processName: name };
  }
  return { running: false, processName: null };
}

function listProcessesWindows() {
  return new Promise((resolve) => {
    // biome-ignore format: nosemgrep обязан быть на строке вызова semgrep
    execFile( // nosemgrep: blitz-no-shell-open-unchecked -- абсолютный System32 tasklist, аргументы фиксированы, без shell
      // ПБК3-230: абсолютный путь System32 — голое имя ищется по PATH/CWD (hijack).
      // DE-230: SystemRoot доверяем только вида X:\... — относительный
      // вернул бы поиск по CWD.
      // EF09-230: SystemRoot с ..-сегментами (C:\Windows\..\..\evil) —
      // traversal к чужому tasklist.exe; доверяем только чистому пути
      // вида X:\dir[\dir] без . и .. сегментов.
      (/^[A-Za-z]:\\[^\\/:*?"<>|]+(\\[^\\/:*?"<>|]+)*\\?$/.test(process.env.SystemRoot || '') &&
      !/(^|\\)\.\.?($|\\)/.test(process.env.SystemRoot || '')
        ? process.env.SystemRoot.replace(/[\\/]+$/, '')
        : 'C:\\Windows') + '\\System32\\tasklist.exe',
      ['/FO', 'CSV', '/NH'],
      // timeout: зависший tasklist не должен плодить процессы каждые 5 с;
      // maxBuffer: полный список процессов на загруженной машине.
      { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve({ ok: false, error: String((err && err.message) || err) });
        resolve({ ok: true, names: parseTasklistCsv(stdout) });
      },
    );
  });
}

// GH01–GH03: бросающий getter (opts/res.error/e.message) — битое
// поле, не reject pollOnce и не throw конструктора вотчера.
function safeField(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    noteSwallowed(e); // ПDH2254D16-ZJZ01
    return undefined;
  }
}
function errText(e) {
  try {
    const m = e?.message;
    // HP15/IL20-230: секрет с меткой не едет в лог, включая формы
    // access_token=…, {"token":"…"} и Authorization: Bearer …;
    // префикс-граница не даёт 'monkey=' считаться ключом.
    // JG18-230: cap ДО regex — мегабайтная ошибка не едет в лог целиком.
    return (
      String(m == null ? e : m)
        .slice(0, 2000)
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
        // LU09: Authorization целиком со схемой и значением (Basic/Token/
        // любая), не только слово схемы; следующий ключ не съедается.
        .replace(
          /([A-Za-z0-9_-]{0,64}authorization[A-Za-z0-9_-]{0,64})(["']?\s*[:=]\s*["']?)(?:[^\s"'&,;}\]]+[ \t]+(?![\w-]+\s*[:=]))?[^\s"'&,;}\]]+/gi,
          '$1$2[скрыто]',
        )
        // LU09: многословный пароль/secret/пароль — до конца строки.
        .replace(
          /(^|[\s"'(,;])(password|passwd|passphrase|secret|пароль)(["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\n\r]*/gi,
          '$1$2$3[скрыто]',
        )
        // JG17-230: apiToken/hwid/sessionId и форма «password is …».
        .replace(
          /(^|[\s"'{(,;_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*(?:[:=]|->|=>)|\s+is\s|[\s\-_]+))([A-Za-z0-9_-]{0,64}(?:access[-_]?token|refresh[-_]?token|api[-_]?token|apiToken|token|api[-_]?key|secret|password|passwd|pwd|authorization|bearer|application[-_]?id|licen[cs]e[-_]?key|cookie|session|jwt|hwid|auth|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*["']?|\s+is\s+["']?|[\s\-_]+["']?)([^\s"'&,;}\]]+)/gi, // KX09-230: префиксные ключи, monkey/hotkey живы
          '$1$2$3[скрыто]',
        )
        .slice(0, 1000)
    );
  } catch (_e) {
    noteSwallowed(_e); // ПDH2254D16-ZJZ01
    return 'неизвестная ошибка';
  }
}

function adaptivePollDelayVA(pollMs, absentStreak) {
  // ПDH0426D16-VA03 долгое отсутствие игры: интервал растёт, потолок 60 с
  const base =
    typeof pollMs === 'number' && Number.isFinite(pollMs)
      ? Math.min(60000, Math.max(2000, pollMs))
      : 5000; // ПDH0426D16-VA03
  const n =
    typeof absentStreak === 'number' && Number.isFinite(absentStreak) && absentStreak > 0
      ? Math.floor(absentStreak)
      : 0; // ПDH0426D16-VA03
  const mult = n < 12 ? 1 : n < 24 ? 2 : n < 48 ? 4 : 12; // ПDH0426D16-VA03 ~1 мин -> 10 с, ~3 мин -> 20 с, дальше потолок
  return Math.min(60000, base * mult); // ПDH0426D16-VA03
}
function createGameWatcher(optsIn) {
  const opts = optsIn || {};
  const pollRaw = safeField(opts, 'pollMs');
  const pollIn = typeof pollRaw === 'number' && Number.isFinite(pollRaw) ? pollRaw : 5000;
  const pollMs = Math.min(60000, Math.max(2000, pollIn));
  const listProcesses = safeField(opts, 'listProcesses') || listProcessesWindows;
  // IL21-230: зависший список процессов не блокирует вотчер навсегда;
  // дефолт выше собственного таймаута tasklist (10 с), seam — опция.
  const listTimeoutRaw = safeField(opts, 'listTimeoutMs');
  const listTimeoutMs =
    typeof listTimeoutRaw === 'number' && Number.isFinite(listTimeoutRaw) && listTimeoutRaw >= 0
      ? Math.min(listTimeoutRaw, 2147483647)
      : 12000;
  const isPausedRaw = safeField(opts, 'isPaused'); // ED02-230
  const isPaused = typeof isPausedRaw === 'function' ? isPausedRaw : () => false;
  const onLaunchRaw = safeField(opts, 'onLaunch');
  const onExitRaw = safeField(opts, 'onExit');
  const onLaunch = typeof onLaunchRaw === 'function' ? onLaunchRaw : () => {};
  const onExit = typeof onExitRaw === 'function' ? onExitRaw : () => {};
  // CI39: бросающий log не ест onLaunch и не ломает pollOnce.
  const logRaw = safeField(opts, 'log');
  const rawLog = typeof logRaw === 'function' ? logRaw : () => {};
  const log = (msg) => {
    try {
      rawLog(msg);
    } catch (e) {
      /* лог best-effort */ noteSwallowed(e); // ПDH2254D16-ZJZ01
    }
  };
  // HP14-230: async onLaunch/onExit — rejection в лог, не unhandled.
  const callCb = (fn, arg, name) => {
    try {
      const r = fn(arg);
      if (r && typeof r.then === 'function')
        Promise.resolve(r).then(null, (e) => log('[game-detect] ' + name + ': ' + errText(e)));
    } catch (e) {
      log('[game-detect] ' + name + ': ' + errText(e));
    }
  };
  let timer = null;
  let running = false;
  let startedAt = null;
  let lastSeenName = null;
  let pollInFlight = false;
  let pollInFlightGen = -1;
  let pollToken = 0;
  let generation = 0;
  let emptyPolls = 0;
  // DE-230: до start() pollOnce сессию не запускает; stop() блокирует
  // опрос до следующего start(). Явный pollOnce — только у запущенного
  // вотчера (ручной переопрос), а не способ обойти start().
  let stopped = true;
  let repollPending = false; // CI40: restart во время in-flight poll
  // JG22-230: вызов listProcesses, переживший свой таймаут (zombie),
  // не плодит параллельных: новые poll того же поколения ждут его
  // завершения, а не зовут listProcesses снова. Restart (новое
  // поколение, CI40) guard не держит.
  let pausedSince = null; // П25CJ-PI11: начало паузы блокировки
  let pausedTotalMs = 0; // П25CJ-PI11: суммарная пауза текущей игры
  let lastSeenAt = null; // П25CJ-PI11: последнее наблюдение живой игры
  let lastPauseStart = null; // П28KM28-KR01: последний интервал паузы
  let lastPauseEnd = null;
  let absentStreakVA = 0; // ПDH0426D16-VA03 известные пустые поллинги без игры подряд
  let zombieList = null; // {gen, settled}
  let activeListCalls = 0; // IL21-230: cap parallel list calls at 2
  let pollStartedAt = 0;

  // Фаза31-ZLM04: список zombie при отложенном опросе свеж на момент завершения — положительный отражаем сразу (отложенный опрос подтвердит новым списком), отрицательный не применяем: выход подтверждает дебаунс обычных опросов.
  function applyZombieResultZLM(res) {
    let names = null;
    try {
      names = Array.isArray(res)
        ? res
        : res && res.ok === true && Array.isArray(res.names)
          ? res.names
          : null;
    } catch (e) {
      noteSwallowed(e);
    }
    if (!names) return;
    const det = detectFromList(names);
    if (!det.running) return;
    emptyPolls = 0;
    absentStreakVA = 0;
    lastSeenAt = Date.now();
    lastSeenName = det.processName;
    if (!running) {
      running = true;
      startedAt = Date.now();
      pausedSince = null;
      lastPauseStart = lastPauseEnd = null;
      pausedTotalMs = 0;
      log('[game-detect] игра запущена: ' + det.processName);
      callCb(
        onLaunch,
        { processName: det.processName, at: new Date(startedAt).toISOString() },
        'onLaunch',
      );
    }
  }
  async function pollOnce(forceManual) {
    if (stopped) return; // stop() — поллинг мёртв до следующего start()
    // ED02-230: экран заблокирован — процессы не сканируем и состояние игры
    // не трогаем (пауза не выглядит как выход из игры).
    try {
      if (pausedFlag(isPaused())) {
        // ПDH2254D16-ZJZ04 'false' строкой — не пауза
        if (running && pausedSince == null) pausedSince = Date.now(); // П25CJ-PI11
        repollPending = true;
        return; // Фаза31-ZLM04: пауза отложенный опрос не теряет
      }
    } catch (_e) {
      // П28MJ28-MJ05 (остаток ED02): бросок пробы блокировки — fail-closed:
      // состояние неизвестно, не сканируем и pausedSince не сбрасываем.
      if (running && pausedSince == null) pausedSince = Date.now();
      repollPending = true;
      return; // Фаза31-ZLM04
    }
    if (pausedSince != null) {
      lastPauseStart = pausedSince; // П28KM28-KR01
      lastPauseEnd = Date.now();
      pausedTotalMs += Math.max(0, lastPauseEnd - pausedSince); // П25CJ-PI11
      pausedSince = null;
    }
    // П28MJ28-MJ04: кап параллельных списков — на вотчер целиком, не на
    // поколение: быстрые stop/start при зависшем списке не плодят tasklist.
    if (activeListCalls >= 2) {
      repollPending = true;
      return;
    }
    // CW-D24: poll прошлого поколения (stop/start во время ожидания)
    // не блокирует немедленный poll нового поколения: старый результат
    // инвалидирует generation, а не задержка до следующего интервала.
    if (pollInFlight && pollInFlightGen === generation) {
      // IL21-230: explicit manual pollOnce while a list call hangs
      // makes ONE extra attempt (cap 2 parallel); timer polls and
      // JG22 zombie state never spawn parallels.
      const zombieBlocks = zombieList && !zombieList.settled && zombieList.gen === generation;
      // Grace: immediate manual pollOnce coalesces (unit contract);
      // only a list call hanging past grace gets one extra attempt.
      // ПDH0339D16-UK06 sweep: откат часов grace не вешает.
      if (
        !forceManual ||
        zombieBlocks ||
        activeListCalls >= 2 ||
        (Date.now() - pollStartedAt >= 0 && Date.now() - pollStartedAt < 40)
      ) {
        repollPending = true;
        return;
      }
    } else if (!forceManual && activeListCalls > 0 && pollInFlightGen === generation) {
      repollPending = true;
      return;
    }
    pollInFlight = true;
    pollStartedAt = Date.now();
    pollInFlightGen = generation;
    const token = ++pollToken;
    const gen = generation;
    repollPending = false;
    let blockedByZombieZLM = false; // Фаза31-ZLM04: этот опрос сам и есть отложенный, pending потреблён стартом
    try {
      // JG22-230: zombie того же поколения ещё висит — «неизвестно»,
      // без нового вызова listProcesses.
      if (zombieList && !zombieList.settled && zombieList.gen === gen) {
        emptyPolls = 0;
        repollPending = true;
        blockedByZombieZLM = true;
        return; // Фаза31-ZLM04: опрос не состоялся, pending запустит завершение zombie, не finally
      }
      let res;
      let listTimer = null;
      let listSettled = false;
      let listTimedOutZLM = false;
      let zombieRef = null; // Фаза31-ZLM04
      try {
        // O-230: список процессов запрашиваем синхронно при старте poll,
        // а не в микрозадаче: start();stop() до микрозадачи раньше
        // оставлял запрос «в воздухе» без владельца (resolveList в
        // proof был undefined), а generation-guard ниже всё равно
        // отбрасывает результат остановленного поколения.
        let listPromise;
        activeListCalls += 1;
        try {
          listPromise = Promise.resolve(listProcesses());
        } catch (syncErr) {
          listPromise = Promise.reject(syncErr);
        }
        const zombie = { gen, settled: false };
        zombieRef = zombie;
        // Фаза31-ZLM04: завершение зависшего списка при отложенном опросе запускает его само (ранние возвраты pollOnce finally не проходят, потребить repollPending было некому); за паузой результат не применяем, pending доживёт до разблокировки.
        const settleListZLM = (ok, value) => {
          activeListCalls -= 1;
          listSettled = true;
          zombie.settled = true;
          if (zombieList === zombie) zombieList = null;
          if (!listTimedOutZLM || !repollPending || stopped) return;
          let pausedNowZLM = false;
          try {
            pausedNowZLM = pausedFlag(isPaused());
          } catch (_e) {
            pausedNowZLM = true;
          }
          if (pausedNowZLM) return;
          if (ok) {
            try {
              applyZombieResultZLM(value);
            } catch (e) {
              log('[game-detect] zombie-результат: ' + errText(e));
            }
          }
          pollOnce(false).catch((e) => log('[game-detect] poll: ' + errText(e)));
        };
        listPromise.then(
          (value) => settleListZLM(true, value),
          () => settleListZLM(false, null),
        );
        res = await Promise.race([
          listPromise,
          new Promise((_, reject) => {
            listTimer = setTimeout(
              () => reject(new Error('список процессов: таймаут ' + listTimeoutMs + ' мс')),
              listTimeoutMs,
            );
            if (listTimer && typeof listTimer.unref === 'function') listTimer.unref();
          }),
        ]);
      } catch (e) {
        if (listTimer) clearTimeout(listTimer);
        // JG22-230: таймаут при живом вызове — zombie до его завершения.
        if (!listSettled && zombieRef) {
          zombieList = zombieRef;
          listTimedOutZLM = true;
        } // Фаза31-ZLM04
        emptyPolls = 0; // неизвестно != пусто: дебаунс — только подряд известные пустые
        log('[game-detect] список процессов: ' + errText(e));
        return;
      }
      if (listTimer) clearTimeout(listTimer);
      // stop()/start() во время поллинга инвалидирует результат:
      // колбэк после остановки не прилетает.
      if (gen !== generation) return;
      // Ошибка/мусор/null — НЕ «игра закрыта», а «неизвестно»:
      // состояние не меняем, иначе ложный exit посреди игры.
      // EF08-230: бросающий геттер names/ok — «неизвестно», не reject pollOnce.
      let names = null;
      try {
        names = Array.isArray(res)
          ? res
          : res && res.ok === true && Array.isArray(res.names)
            ? res.names
            : null;
      } catch (e) {
        noteSwallowed(e); // ПDH2254D16-ZJZ01
        names = null;
      }
      if (!names) {
        emptyPolls = 0; // ошибка между пустыми не склеивает их в «два подряд»
        // GH01: res.error с бросающим getter/toString — «неизвестно».
        const resErr = safeField(res, 'error');
        log(
          '[game-detect] список процессов недоступен: ' +
            (resErr == null || resErr === '' ? 'неизвестный ответ' : errText({ message: resErr })),
        );
        return;
      }
      const det = detectFromList(names);
      if (det.running) {
        emptyPolls = 0;
        absentStreakVA = 0; // ПDH0426D16-VA03 игра найдена — интервал сразу базовый
        lastSeenAt = Date.now(); // П25CJ-PI11
        lastSeenName = det.processName; // MAXR2-X11: последнее имя процесса
        if (!running) {
          running = true;
          startedAt = Date.now();
          pausedSince = null;
          lastPauseStart = lastPauseEnd = null; // П28KM28-KR01
          pausedTotalMs = 0; // П25CJ-PI11
          lastSeenName = det.processName;
          log('[game-detect] игра запущена: ' + det.processName);
          callCb(
            onLaunch,
            { processName: det.processName, at: new Date(startedAt).toISOString() },
            'onLaunch',
          );
        }
      } else if (running) {
        absentStreakVA += 1; // ПDH0426D16-VA03
        // Дебаунс exit: один пустой поллинг (флап tasklist) сессию не
        // рвёт; выход — после двух пустых подряд.
        emptyPolls += 1;
        if (emptyPolls < 2) return;
        running = false;
        emptyPolls = 0;
        // DE-230: часы назад (NTP) — длительность не отрицательная.
        // П25CJ-PI11: пауза блокировки/невидимости не длительность игры:
        // конец не позже последнего наблюдения + дебаунс выхода.
        const effectiveEnd = Math.min(Date.now(), (lastSeenAt || Date.now()) + pollMs * 2);
        // П28KM28-KR01: кап конца уже исключил паузу после последнего
        // наблюдения — из pausedTotalMs берём только часть последней
        // паузы до effectiveEnd, иначе пауза вычиталась дважды.
        let pausedMs = pausedTotalMs;
        if (lastPauseStart != null && lastPauseEnd != null) {
          const overlap = Math.max(
            0,
            Math.min(lastPauseEnd, effectiveEnd) - Math.max(lastPauseStart, startedAt || 0),
          );
          pausedMs = pausedTotalMs - Math.max(0, lastPauseEnd - lastPauseStart) + overlap;
        }
        const durMs = Math.max(0, effectiveEnd - (startedAt || effectiveEnd) - pausedMs);
        log('[game-detect] игра закрыта, длилась ' + durationLabelUN05(durMs)); // ПDH0346D16-UN05
        try {
          callCb(
            onExit,
            {
              processName: lastSeenName,
              at: new Date().toISOString(),
              durationMs: durMs,
              // ПDH0346D16-UN05: durationMin — только целое число полных
              // минут для ключа/совместимости; подпись человеку —
              // durationLabel (секунды на малом, часы с остатком на большом).
              durationMin: Math.floor(durMs / 60000),
              durationLabel: durationLabelUN05(durMs),
            },
            'onExit',
          );
        } finally {
          startedAt = null;
          lastSeenName = null;
        }
      } else {
        absentStreakVA += 1; // ПDH0426D16-VA03 известный пустой список без игры
      }
    } finally {
      // Только актуальный poll снимает флаг: старый, завершившийся
      // после старта нового, не трогает состояние нового.
      if (token === pollToken) {
        pollInFlight = false;
        // CI40: start() во время in-flight — сразу переопросить, не ждать интервал.
        // Фаза31-ZLM04: blockedByZombie — pending ждёт zombie, finally его не потребляет и не крутит.
        if (repollPending && !stopped && !blockedByZombieZLM) {
          repollPending = false;
          pollOnce(false).catch((e) => log('[game-detect] poll: ' + errText(e)));
        } else if (!blockedByZombieZLM || stopped) {
          repollPending = false;
        }
      }
    }
  }

  function schedulePollVA() {
    // ПDH0426D16-VA03 цепочка setTimeout вместо фиксированного интервала
    if (stopped) return; // ПDH0426D16-VA03
    if (timer) clearTimeout(timer); // ПDH0426D16-VA03
    const delayVA = running ? pollMs : adaptivePollDelayVA(pollMs, absentStreakVA); // ПDH0426D16-VA03 при игре всегда базовый интервал
    timer = setTimeout(() => {
      // ПDH0426D16-VA03
      timer = null; // ПDH0426D16-VA03
      pollOnce(false)
        .catch((e) => log('[game-detect] poll: ' + errText(e)))
        .finally(() => schedulePollVA()); // ПDH0426D16-VA03 FM05: rejection в лог
    }, delayVA); // ПDH0426D16-VA03
    if (timer && typeof timer.unref === 'function') timer.unref(); // ПDH0426D16-VA03
  }
  return {
    start: () => {
      if (!stopped) return; // ПDH0426D16-VA03 повторный start во время первого поллинга не плодит цепочки
      stopped = false;
      generation += 1;
      absentStreakVA = 0; // ПDH0426D16-VA03 старт — базовый интервал
      pollOnce(false)
        .catch((e) => log('[game-detect] poll: ' + errText(e)))
        .finally(() => schedulePollVA()); // ПDH0426D16-VA03
    },
    stop: () => {
      stopped = true;
      generation += 1;
      // DE-230: состояние сбрасываем — isRunning после stop честно
      // false, повторный start переанонсирует игру, длительность не
      // включает остановленное время.
      running = false;
      startedAt = null;
      pausedSince = null;
      lastPauseStart = lastPauseEnd = null; // П28KM28-KR01
      pausedTotalMs = 0; // П25CJ-PI11
      lastSeenName = null;
      emptyPolls = 0;
      absentStreakVA = 0; // ПDH0426D16-VA03
      repollPending = false;
      if (timer) {
        clearTimeout(timer); // ПDH0426D16-VA03
        timer = null;
      }
    },
    pollOnce: () => {
      absentStreakVA = 0;
      if (!stopped) schedulePollVA();
      return pollOnce(true);
    }, // ПDH0426D16-VA03 ручной опрос мгновенно возвращает базовый интервал
    isRunning: () => running,
    // П28KM28-KR02: явный переанонс уже идущей игры (включение
    // автодетекта при работающем ради OCR вотчере).
    reannounce: () => {
      if (!running || stopped) return false;
      callCb(
        onLaunch,
        { processName: lastSeenName, at: new Date(startedAt || Date.now()).toISOString() },
        'onLaunch',
      );
      return true;
    },
  };
}

module.exports = {
  KNOWN_NAMES: KNOWN_NAMES,
  looksLikeBlitz: looksLikeBlitz,
  parseTasklistCsv: parseTasklistCsv,
  parsePsOutput: parsePsOutput,
  detectFromList: detectFromList,
  listProcessesWindows: listProcessesWindows,
  createGameWatcher: createGameWatcher,
  adaptivePollDelayVA: adaptivePollDelayVA, // ПDH0426D16-VA03
  durationLabelUN05: durationLabelUN05, // ПDH0346D16-UN05
};
