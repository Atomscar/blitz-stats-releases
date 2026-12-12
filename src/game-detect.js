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

const { execFile } = require('child_process');

// Явные кандидаты (нижний регистр). Steam: wotblitz.exe; MS Store (UWP):
// процесс тоже обычно называется wotblitz.exe, но встречаются варианты.
const KNOWN_NAMES = Object.freeze(['wotblitz.exe', 'world of tanks blitz.exe', 'wotblitz_uwp.exe']);

// Собственные процессы приложения/установщика — никогда не «игра»,
// даже если когда-нибудь попадут под шаблон ниже.
const OWN_NAME_RE = /^(blitz stats|blitzstats|blitz-stats)/;

function normName(n) {
  if (typeof n !== 'string') return '';
  // Путь к процессу опознаётся по basename: C:\\Games\\wotblitz.exe — игра.
  const base = n
    .trim()
    .replace(/^"+|"+$/g, '')
    .split(/[\\/]/)
    .pop();
  return String(base || '')
    .trim()
    .toLowerCase();
}

function looksLikeBlitz(processName) {
  const n = normName(processName);
  if (!n) return false;
  if (OWN_NAME_RE.test(n)) return false;
  return KNOWN_NAMES.indexOf(n) >= 0;
}

// Разбор вывода `tasklist /FO CSV /NH`:
// "wotblitz.exe","1234","Console","1","123 456 K"
function parseTasklistCsv(text) {
  const names = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach((line) => {
      const m = line.match(/^\s*"([^"]+)"/);
      if (m) names.push(m[1]);
    });
  return names;
}

// Разбор вывода `ps -e -o comm=` (не-Windows, для тестов/разработки).
function parsePsOutput(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function detectFromList(processNames) {
  const list = (Array.isArray(processNames) ? processNames : []).map(normName);
  for (let i = 0; i < list.length; i++)
    if (looksLikeBlitz(list[i])) return { running: true, processName: list[i] };
  return { running: false, processName: null };
}

function listProcessesWindows() {
  return new Promise((resolve) => {
    execFile(
      // ПБК3-230: абсолютный путь System32 — голое имя ищется по PATH/CWD (hijack).
      (process.env.SystemRoot || 'C:\\Windows') + '\\System32\\tasklist.exe',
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

function createGameWatcher(opts) {
  opts = opts || {};
  const pollIn =
    typeof opts.pollMs === 'number' && Number.isFinite(opts.pollMs) ? opts.pollMs : 5000;
  const pollMs = Math.min(60000, Math.max(2000, pollIn));
  const listProcesses = opts.listProcesses || listProcessesWindows;
  const onLaunch = typeof opts.onLaunch === 'function' ? opts.onLaunch : () => {};
  const onExit = typeof opts.onExit === 'function' ? opts.onExit : () => {};
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  let timer = null;
  let running = false;
  let startedAt = null;
  let lastSeenName = null;
  let pollInFlight = false;
  let generation = 0;
  let emptyPolls = 0;
  let stopped = false;

  async function pollOnce() {
    if (stopped) return; // stop() — поллинг мёртв до следующего start()
    if (pollInFlight) return; // предыдущий tasklist ещё не ответил
    pollInFlight = true;
    const gen = generation;
    try {
      let res;
      try {
        res = await listProcesses();
      } catch (e) {
        emptyPolls = 0; // неизвестно != пусто: дебаунс — только подряд известные пустые
        log('[game-detect] список процессов: ' + (e && e.message));
        return;
      }
      // stop()/start() во время поллинга инвалидирует результат:
      // колбэк после остановки не прилетает.
      if (gen !== generation) return;
      // Ошибка/мусор/null — НЕ «игра закрыта», а «неизвестно»:
      // состояние не меняем, иначе ложный exit посреди игры.
      const names = Array.isArray(res)
        ? res
        : res && res.ok === true && Array.isArray(res.names)
          ? res.names
          : null;
      if (!names) {
        emptyPolls = 0; // ошибка между пустыми не склеивает их в «два подряд»
        log(
          '[game-detect] список процессов недоступен: ' +
            ((res && res.error) || 'неизвестный ответ'),
        );
        return;
      }
      const det = detectFromList(names);
      if (det.running) {
        emptyPolls = 0;
        if (!running) {
          running = true;
          startedAt = Date.now();
          lastSeenName = det.processName;
          log('[game-detect] игра запущена: ' + det.processName);
          try {
            onLaunch({ processName: det.processName, at: new Date(startedAt).toISOString() });
          } catch (e) {
            log('[game-detect] onLaunch: ' + (e && e.message));
          }
        }
      } else if (running) {
        // Дебаунс exit: один пустой поллинг (флап tasklist) сессию не
        // рвёт; выход — после двух пустых подряд.
        emptyPolls += 1;
        if (emptyPolls < 2) return;
        running = false;
        emptyPolls = 0;
        const durMs = Date.now() - (startedAt || Date.now());
        log('[game-detect] игра закрыта, длилась ' + Math.round(durMs / 60000) + ' мин');
        try {
          onExit({
            processName: lastSeenName,
            at: new Date().toISOString(),
            durationMs: durMs,
            durationMin: Math.round(durMs / 60000),
          });
        } catch (e) {
          log('[game-detect] onExit: ' + (e && e.message));
        } finally {
          startedAt = null;
          lastSeenName = null;
        }
      }
    } finally {
      pollInFlight = false;
    }
  }

  return {
    start: () => {
      if (timer) return;
      stopped = false;
      generation += 1;
      pollOnce();
      timer = setInterval(pollOnce, pollMs);
    },
    stop: () => {
      stopped = true;
      generation += 1;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    pollOnce: pollOnce,
    isRunning: () => running,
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
};
