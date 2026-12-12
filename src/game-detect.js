// Blitz Stats — автодетект запущенной игры (идея №5).
// Только чтение списка процессов (tasklist / ps) — игра не трогается:
// ни файлы, ни память, ни процесс. Сессия стартует сама при запуске игры,
// при выходе — колбэк onExit с длительностью (main показывает «Итоги сессии»).
// Steam и Microsoft Store: имена процессов различаются, поэтому матчим
// по явному списку + узкому шаблону wotblitz*.exe. Подстрочная эвристика
// «blitz в имени» УБРАНА (2.2.7, красный дым): собственный процесс
// приложения называется «Blitz Stats.exe» (productName, executableName
// не задан) и матчился сам собой — авто-виджет прятал главное окно при
// каждом запуске, а onExit не срабатывал никогда.
// Имена-кандидаты проверены по открытым источникам лишь частично:
// точное имя на конкретном ПК подтверждает первый запуск вотчера
// (он пишет его в лог), список легко расширить в KNOWN_NAMES.
'use strict';

const { execFile } = require('child_process');

// Явные кандидаты (нижний регистр). Steam: wotblitz.exe; MS Store (UWP):
// процесс тоже обычно называется wotblitz.exe, но встречаются варианты.
const KNOWN_NAMES = ['wotblitz.exe', 'blitz.exe', 'world of tanks blitz.exe', 'wotblitz_uwp.exe'];

// Собственные процессы приложения/установщика — никогда не «игра»,
// даже если когда-нибудь попадут под шаблон ниже.
const OWN_NAME_RE = /^(blitz stats|blitzstats|blitz-stats)/;

function normName(n) {
  return String(n || '')
    .trim()
    .toLowerCase();
}

function looksLikeBlitz(processName) {
  const n = normName(processName);
  if (!n) return false;
  if (OWN_NAME_RE.test(n)) return false;
  if (KNOWN_NAMES.indexOf(n) >= 0) return true;
  // Узкий шаблон вариантов wotblitz (wotblitz_uwp.exe и подобные);
  // чужие программы с «blitz» в имени игрой не считаются.
  return /^wotblitz(_[a-z0-9]+)?\.exe$/.test(n);
}

// Разбор вывода `tasklist /FO CSV /NH`:
// "wotblitz.exe","1234","Console","1","123 456 K"
function parseTasklistCsv(text) {
  const names = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach(function (line) {
      const m = line.match(/^\s*"([^"]+)"/);
      if (m) names.push(m[1]);
    });
  return names;
}

// Разбор вывода `ps -e -o comm=` (не-Windows, для тестов/разработки).
function parsePsOutput(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(function (s) {
      return s.trim();
    })
    .filter(Boolean);
}

function detectFromList(processNames) {
  const list = (processNames || []).map(normName);
  for (let i = 0; i < list.length; i++)
    if (looksLikeBlitz(list[i])) return { running: true, processName: list[i] };
  return { running: false, processName: null };
}

function listProcessesWindows() {
  return new Promise(function (resolve) {
    execFile(
      'tasklist',
      ['/FO', 'CSV', '/NH'],
      // timeout: зависший tasklist не должен плодить процессы каждые 5 с;
      // maxBuffer: полный список процессов на загруженной машине.
      { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 },
      function (err, stdout) {
        if (err) return resolve({ ok: false, error: String((err && err.message) || err) });
        resolve({ ok: true, names: parseTasklistCsv(stdout) });
      },
    );
  });
}

function createGameWatcher(opts) {
  opts = opts || {};
  const pollMs = Math.max(2000, Number(opts.pollMs) || 5000);
  const listProcesses = opts.listProcesses || listProcessesWindows;
  const onLaunch = opts.onLaunch || function () {};
  const onExit = opts.onExit || function () {};
  const log = opts.log || function () {};
  let timer = null;
  let running = false;
  let startedAt = null;
  let lastSeenName = null;
  let pollInFlight = false;

  async function pollOnce() {
    if (pollInFlight) return; // предыдущий tasklist ещё не ответил
    pollInFlight = true;
    try {
      let res;
      try {
        res = await listProcesses();
      } catch (e) {
        log('[game-detect] список процессов: ' + (e && e.message));
        return;
      }
      // Ошибка tasklist — НЕ «игра закрыта»: состояние не меняем,
      // иначе ложный exit посреди игры (виджет спрячется, «Итоги
      // сессии» прилетят, следующий поллинг даст повторный launch).
      if (res && res.ok === false) {
        log('[game-detect] список процессов недоступен: ' + (res.error || 'ошибка'));
        return;
      }
      const names = (res && res.names) || res || [];
      const det = detectFromList(names);
      if (det.running && !running) {
        running = true;
        startedAt = Date.now();
        lastSeenName = det.processName;
        log('[game-detect] игра запущена: ' + det.processName);
        onLaunch({ processName: det.processName, at: new Date(startedAt).toISOString() });
      } else if (!det.running && running) {
        running = false;
        const durMs = Date.now() - (startedAt || Date.now());
        log('[game-detect] игра закрыта, длилась ' + Math.round(durMs / 60000) + ' мин');
        onExit({
          processName: lastSeenName,
          at: new Date().toISOString(),
          durationMs: durMs,
          durationMin: Math.round(durMs / 60000),
        });
        startedAt = null;
      }
    } finally {
      pollInFlight = false;
    }
  }

  return {
    start: function () {
      if (timer) return;
      pollOnce();
      timer = setInterval(pollOnce, pollMs);
    },
    stop: function () {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    pollOnce: pollOnce,
    isRunning: function () {
      return running;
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
};
