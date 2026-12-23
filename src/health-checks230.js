// health-checks230.js — 2.3.0 пакет 1 самодиагностики: каталог
// health-checks (тип, разумный интервал, конкретное действие при
// проблеме), расписание без спама, backoff сети и дедуп одинаковых
// результатов. Чистые функции без Electron и сети: вызывающий код
// (diagnostics.js/main.js) решает, что запускать, и выполняет проверки.
//
// Интерфейс статусов для экрана/отправки (пакет 2):
//   check = { id, title, status, state, detail, action, checkedAt, reused? }
//   state: 'ok' | 'warn' | 'fail' | 'unknown' — честный статус для UI;
//     'unknown' = не проверено/выключено/не настроено, НИКОГДА не ok.
//   status: legacy-статус провода ('ok'|'warn'|'fail'|'skip'), где
//     'skip' === state 'unknown'; строгая схема приёмника его знает,
//     поэтому action/state в отчёт не уезжают (buildReport их срезает).
//   action: конкретное действие пользователя/системы при state != ok
//     (пустая строка при ok). detail: причина человеческим текстом.
const MIN = 60 * 1000;

// kind: network — ходит в сеть (держит backoff), local — локальная,
// heavy — дорогая (диск/хэши), интервал большой.
const CHECK_CATALOG = Object.freeze({
  'wg-api': {
    kind: 'network',
    intervalMs: 5 * MIN,
    action:
      'Проверьте ключ Wargaming в настройках и интернет; если ключ верный — подождите, сервер мог ограничить запросы.',
  },
  internet: {
    kind: 'network',
    intervalMs: 5 * MIN,
    action: 'Проверьте интернет; отчёты копятся на этом ПК и уйдут сами, когда приёмник ответит.',
  },
  snapshots: {
    kind: 'network',
    intervalMs: 30 * MIN,
    action: 'Проверьте, что выбран ваш аккаунт; периоды пока считаются по локальным данным.',
  },
  cache: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Ничего делать не нужно: данные загрузятся заново при следующем обновлении.',
  },
  'update-channel': {
    kind: 'network',
    intervalMs: 60 * MIN,
    action: 'Проверьте интернет; обновление можно поставить вручную установщиком с сайта.',
  },
  licence: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Откройте вкладку «Лицензия»: активируйте ключ или продлите пробный период.',
  },
  'offline-assets': {
    kind: 'local',
    intervalMs: 30 * MIN,
    action: 'Переустановите приложение поверх — офлайн-файлы вернутся, настройки сохранятся.',
  },
  integrity: {
    kind: 'heavy',
    intervalMs: 60 * MIN,
    action: 'Запустите проверку целостности на экране диагностики — битые файлы докачаются сами.',
  },
  widget: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Сверните и разверните виджет; если не ожил — перезапустите приложение.',
  },
  'popup-tray': {
    kind: 'local',
    intervalMs: 5 * MIN,
    action:
      'Перезапустите приложение; если трей/попап не вернулись — пришлите отчёт из диагностики.',
  },
  ui: {
    kind: 'local',
    intervalMs: 15 * MIN,
    action: 'Перезапустите приложение; если кнопки пропали снова — пришлите отчёт из диагностики.',
  },
  layout: {
    kind: 'local',
    intervalMs: 15 * MIN,
    action: 'Измените размер окна; если обрезки остались — пришлите отчёт из диагностики.',
  },
  data: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Обновите статистику; невозможные цифры скрыты, а не показаны как верные.',
  },
  anomalies: {
    kind: 'local',
    intervalMs: 30 * MIN,
    action: 'Проверьте аккаунт и ключ: резкий скачок снимков бывает при смене аккаунта.',
  },
  'wg-fields': {
    kind: 'local',
    intervalMs: 15 * MIN,
    action:
      'Ничего делать не нужно: приложение заметило изменение API и покажет только проверенные цифры.',
  },
  ai: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Работает локальный разбор; проверьте интернет и настройки ИИ, если нужен сетевой.',
  },
  'ai-gateway': {
    kind: 'network',
    intervalMs: 15 * MIN,
    action: 'Работает локальный разбор; сетевой ИИ вернётся сам, когда шлюз ответит.',
  },
  'replay-ocr': {
    kind: 'local',
    intervalMs: 15 * MIN,
    action: 'Проверьте папку реплеев в настройках сессии и что игра пишет реплеи.',
  },
  store: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action: 'Перезапустите приложение: файл данных восстановится из резервной копии.',
  },
  // ПSKILL1-230: SAC меняется редко, но включённый блокирует установку.
  // P1 внешнего ревью (A-G6): память процессов приложения и тренд
  // роста/утечки в прод-самодиагностике, не только в selftest.
  memory: {
    kind: 'local',
    intervalMs: 5 * MIN,
    action:
      'Перезапустите приложение; если память снова вырастет за час — пришлите отчёт из диагностики, в нём будет тренд.',
  },
  'smart-app-control': {
    kind: 'local',
    intervalMs: 60 * MIN,
    action:
      'Версии из Microsoft Store (MSIX) пока нет — не опубликована. ' +
      'SAC не отключайте — обратно только переустановкой Windows; ' +
      'уже установленная копия работает.',
  },
});

// IO11-230: записи каталога заморожены внутри; наружу — копия
// (см. exports), мутация экспортированного каталога расписание не меняет.
for (const id of Object.keys(CHECK_CATALOG)) Object.freeze(CHECK_CATALOG[id]);
const CHECK_IDS = Object.freeze(Object.keys(CHECK_CATALOG));
// JU08-230: бросающие getter'ы входа — отсутствующее значение, не throw.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
// JU07-230: epoch в секундах (1e9..1e11) — тот же момент, что и в мс;
// без нормализации секунды против мс давали «все due» спам.
function epochMs(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1e9 && v < 1e11 ? v * 1000 : v;
}
const STATES = Object.freeze(['ok', 'warn', 'fail', 'unknown']);

// Legacy status провода -> честный state. Неизвестный/битый статус —
// fail (диагностика сломана), а не ok и не unknown.
function stateOf(status) {
  if (status === 'ok' || status === 'warn' || status === 'fail') return status;
  if (status === 'skip' || status === 'unknown') return 'unknown';
  return 'fail';
}
const STATE_RANK = { ok: 0, unknown: 1, warn: 2, fail: 3 };
// KX09: state и status заданы оба — худший из двух; противоречие
// {state:'ok', status:'fail'} не маскирует fail.
function checkState(c) {
  const vals = [safeGet(c, 'state'), safeGet(c, 'status')].filter((v) => v != null && v !== '');
  if (!vals.length) return 'fail';
  return vals.map(stateOf).sort((a, b) => STATE_RANK[b] - STATE_RANK[a])[0];
}

// Действие по умолчанию для проверки при state != ok.
function actionFor(id, state, detail) {
  if (state === 'ok') return '';
  // П23WG234: INVALID_LANGUAGE — язык запроса приложения, подсказка не обвиняет ключ и интернет.
  if (id === 'wg-api' && typeof detail === 'string' && detail.includes('INVALID_LANGUAGE'))
    return 'Это ошибка языка запроса приложения, а не ключа и не интернета: обновите приложение, ключ заново вводить не нужно.';
  // IO12-230: '__proto__'/'constructor' — не проверки каталога.
  const def = typeof id === 'string' && Object.hasOwn(CHECK_CATALOG, id) ? CHECK_CATALOG[id] : null;
  return def ? def.action : 'Пришлите отчёт из экрана диагностики.';
}
// П23WG234: INVALID_LANGUAGE перекрывает и переиспользованную старую подсказку.
function actionForCheck(id, state, detail, action) {
  if (id === 'wg-api' && typeof detail === 'string' && detail.includes('INVALID_LANGUAGE'))
    return actionFor(id, state, detail);
  return String(action || actionFor(id, state, detail));
}

// Backoff сетевых проверок: 1 -> 2 -> 4 -> ... минут, потолок 1 час.
// streak — число подряд сетевых сбоев; 0/мусор — нет backoff.
function networkBackoffMs(streak) {
  const n = typeof streak === 'number' && Number.isFinite(streak) ? Math.floor(streak) : 0;
  if (n <= 0) return 0;
  return Math.min(60 * MIN, MIN * 2 ** Math.min(n - 1, 6));
}

function isNetworkCheck(id) {
  const def = typeof id === 'string' && Object.hasOwn(CHECK_CATALOG, id) ? CHECK_CATALOG[id] : null;
  return !!def && def.kind === 'network';
}

// Какие проверки пора запускать.
// lastRunById: {id: epochMs последнего реального запуска}
// opts: {force, networkFailStreak, lastNetworkFailAt}
// Свежая проверка не due; lastRun в будущем (часы откатили) — due,
// а не блокировка навсегда. Сетевые при живом backoff не due,
// локальные backoff не держит. force (ручной запуск/старт) — все.
function dueChecks(lastRunById, nowMs, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  if (safeGet(o, 'force') === true) return CHECK_IDS.slice();
  // IO17-230: явно битое/неположительное now — не «все due».
  if (nowMs != null && !(typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs > 0))
    return [];
  // JU07-230: now в epoch-секундах — битый вызов: пустой список
  // (fail-closed), а не «все due» и не угадывание единиц. А вот
  // lastRun в секундах при честном now-мс нормализуется ниже.
  if (typeof nowMs === 'number' && nowMs >= 1e9 && nowMs < 1e11) return [];
  const now = nowMs == null ? Date.now() : nowMs;
  const last = lastRunById && typeof lastRunById === 'object' ? lastRunById : {};
  // IO13-230: lastNetworkFailAt далеко в будущем (скачок часов) не
  // блокирует сетевые проверки на срок backoff от будущей даты.
  const failAtRaw = epochMs(safeGet(o, 'lastNetworkFailAt'));
  const failAt =
    typeof failAtRaw === 'number' && Number.isFinite(failAtRaw) && failAtRaw <= now + 60000
      ? failAtRaw
      : 0;
  const backoffUntil = failAt ? failAt + networkBackoffMs(safeGet(o, 'networkFailStreak')) : 0;
  return CHECK_IDS.filter((id) => {
    const def = CHECK_CATALOG[id];
    if (def.kind === 'network' && backoffUntil > now) return false;
    // IO14-230: унаследованный lastRun — не запуск этой проверки.
    let at;
    try {
      at = Object.hasOwn(last, id) ? last[id] : undefined;
    } catch {
      at = undefined;
    }
    at = epochMs(at);
    if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return true;
    if (at > now) return true; // часы откатили назад
    return now - at >= def.intervalMs;
  });
}

// Сигнатура результата для дедупа: id+state каждой проверки, без
// времён и текстов (detail содержит время — сигнатура плыла бы).
function checksSignature(checks) {
  // П28MI28-MI09: поэлементный guard — бросающий элемент маркер fail, не throw.
  let total = 0;
  try {
    total = Array.isArray(checks) ? checks.length || 0 : 0;
  } catch {
    total = 0;
  }
  const list = [];
  for (let i = 0; i < Math.min(total, 10000); i += 1) {
    try {
      list.push(checks[i]);
    } catch {
      list.push(null);
    }
  }
  // IO15/IO16-230: дубль id — одна запись (худшее состояние), а
  // кодировка с длиной id не даёт коллизий вида 'a:ok,b'+fail.
  // JU09-230: огромный id и вся сигнатура капится хэшем (cyrb53),
  // а не строкой в 100k в отчёте/хранилище дедупа.
  const hash53 = (str) => {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  };
  const byId = new Map();
  let invalidCount230 = 0;
  for (const c of list) {
    const id = c && typeof c === 'object' ? safeGet(c, 'id') : undefined;
    if (typeof id !== 'string') {
      byId.set(
        '\u0000invalid' + invalidCount230++,
        'fail',
      ); /* ПDH0009D17-ZKV05 маркер от счётчика невалидных: порядок не важен */
      continue;
    } // П28MI28-MI09
    const st = checkState(c);
    /* DH1304D16-ZDD10 буквальный id с NUL-маркером не коллидирует с invalid */
    const key =
      id.length > 128
        ? id.slice(0, 64) + '#' + hash53(id) + ':' + id.length
        : id.split('\u0000').join('\u0000\u0000');
    if (!byId.has(key) || STATE_RANK[st] > STATE_RANK[byId.get(key)]) byId.set(key, st);
  }
  let sig = [...byId.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([id, st]) => id.length + ':' + id + ':' + st)
    .join(',');
  // KX11: хвост за капом 10000 виден в сигнатуре, а не исчезает по-тихому.
  if (total > 10000) sig = (sig ? sig + ',' : '') + 'overflow:' + total;
  // KX10: пустой результат — явный маркер, дедуп не спамит «изменился».
  if (!sig) return Array.isArray(checks) ? 'empty' : 'invalid'; /* DH0106D17-ZLN47 */
  return sig.length > 1000 ? 'h:' + hash53(sig) + ':' + sig.length : sig;
}

// Изменился ли результат против прошлой сигнатуры: повтор того же
// статуса не плодит отчёты и строки лога.
function resultChanged(prevSignature, checks) {
  if (!prevSignature) return true;
  return checksSignature(checks) !== prevSignature;
}

// Сетевой сбой прогона: любая сетевая проверка в fail. Для streak
// backoff в main; успех приёмника streak сбрасывает вызывающий код.
function networkFailed(checks) {
  if (!Array.isArray(checks)) return true; /* DH0106D17-ZLN47 не-массив — не «сеть в порядке» */
  const list = checks;
  let len = 0;
  try {
    len = list.length || 0;
  } catch {
    return true;
  }
  // KX11: больше капа — неизвестно/fail, не зелень по первым 10000.
  if (len > 10000) return true;
  // П28MI28-MI09: бросающий элемент — fail-closed, не throw и не зелень.
  for (let i = 0; i < len; i += 1) {
    let c;
    try {
      c = list[i];
    } catch {
      return true;
    }
    if (c && typeof c === 'object' && isNetworkCheck(safeGet(c, 'id')) && checkState(c) === 'fail')
      return true;
  }
  return false;
}

module.exports = {
  // IO11-230: копия каталога на каждое чтение; внутренняя политика
  // (dueChecks/actionFor) мутацией снаружи не меняется.
  get CHECK_CATALOG() {
    const copy = Object.create(null);
    for (const id of CHECK_IDS) copy[id] = { ...CHECK_CATALOG[id] };
    return copy;
  },
  CHECK_IDS,
  STATES,
  stateOf,
  // KXD: худший из state/status (KX09) — общий для потребителей
  // (ai-monitoring230), чтобы state||status не маскировал fail.
  checkState,
  actionFor,
  actionForCheck,
  networkBackoffMs,
  isNetworkCheck,
  dueChecks,
  checksSignature,
  resultChanged,
  networkFailed,
};
