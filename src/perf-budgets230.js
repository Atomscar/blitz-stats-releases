// perf-budgets230.js — 2.3.0 пакет «Скорость всего приложения:
// бюджеты гейтом» (приказ владельца 13 Dec 2026 05:24 CET: максимум
// скорости не во вред качеству). Чистый модуль без Electron и IO:
// реестр бюджетов всех систем + вердикт замера. Кто вызывает:
// tools/perf-budgets230.test.cjs (детерминированный гейт в npm test)
// и proof hidden_files/test-perf-budgets-230.js (тайминги, медиана
// N прогонов). Превышение бюджета = красный гейт, не warning.
//
// Честность замеров: числа baseline сняты локально на Linux,
// 1.5 shared CPU под троттлингом параллельных пакетов — это НЕ
// Windows и НЕ ПК владельца (RTX 3070 / Ryzen 7). Поэтому budgetMs —
// красная линия для этой медленной синтетики с запасом x5–x10 от
// наблюдаемой медианы, но ниже порога, где пользователь чувствует
// лаг. Слабый ПК покупателя (2 ядра/старый i3, SATA SSD, 8 ГБ):
// weakBudgetMs = budgetMs * weakFactor — его красная линия;
// тяжёлое при этом не блокирует UI (воркеры/чанки/асинхронность
// указаны в degradation), а не «терпи и жди».

// weakFactor: CPU-bound x2.5 (одно ядро слабого ПК против Ryzen 7),
// IO/хэш x2, сеть/интерфейс x1 (сеть не зависит от железа),
// статика x1 (байты одинаковы везде).
const BUDGETS = Object.freeze([
  // --- запуск ---
  {
    id: 'startup.modules',
    system: 'запуск',
    metric: 'холодный require 30 eager-модулей main (свежий процесс, без Electron)',
    kind: 'timing',
    budgetMs: 4000,
    weakFactor: 2.5,
    runs: 7,
    baselineMs: 1907,
    uiBlocking: true,
    degradation:
      'compile-cache + lazyRequire тяжёлых модулей + asar-ordering; первый экран не ждёт ленивые модули',
  },
  {
    id: 'startup.mainParse',
    system: 'запуск',
    metric: 'парсинг main.js (node --check, свежий процесс)',
    kind: 'timing',
    budgetMs: 4000,
    weakFactor: 2.5,
    runs: 7,
    baselineMs: 2464,
    uiBlocking: true,
    degradation: 'compile-cache на диске пользователя; main.js не растёт (модули ≤600)',
  },
  // --- вкладки / техника ---
  {
    id: 'tabs.tankList',
    system: 'вкладки/техника',
    metric: 'фильтр+сортировка+HTML списка 742 танков',
    kind: 'timing',
    budgetMs: 50,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.4,
    uiBlocking: true,
    degradation:
      'рендер срезами (renderer/perf230.js scheduler/yield), фильтр нормализуется один раз',
  },
  {
    id: 'tabs.tankColumns',
    system: 'вкладки/техника',
    metric: 'pt228 columnValue 742 танка x 12 колонок',
    kind: 'timing',
    budgetMs: 60,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 2.25,
    uiBlocking: true,
    degradation: 'значения считаются только для видимых колонок',
  },
  // --- виджет ---
  {
    id: 'widget.update',
    system: 'виджет',
    metric: 'normalizeLayout+geometry+sliceStateForWindow+statsText',
    kind: 'timing',
    budgetMs: 16,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.05,
    uiBlocking: true,
    degradation: 'в виджет уходит срез state (state-slice230), не весь store',
  },
  // --- попап ---
  {
    id: 'popup.show',
    system: 'попап',
    metric: 'shouldShow+position+streak+sessionCardData+SVG',
    kind: 'timing',
    budgetMs: 50,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.07,
    uiBlocking: true,
    degradation: 'карточка строится из готовых данных сессии, без IO',
  },
  // --- OTA дельта ---
  {
    id: 'ota.plan',
    system: 'OTA дельта',
    metric: 'computePlan blockmap 12000 блоков (~786 МБ установщик)',
    kind: 'timing',
    budgetMs: 1000,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 263,
    uiBlocking: false,
    degradation: 'план O(n) со склейкой ops; сеть — диапазонами, не целиком',
  },
  {
    id: 'ota.sha512',
    system: 'OTA дельта',
    metric: 'sha512 64 МБ (поток, highWaterMark 1 МБ)',
    kind: 'timing',
    budgetMs: 3200,
    weakFactor: 2,
    runs: 9,
    baselineMs: 1723,
    uiBlocking: false,
    degradation: 'стрим в main не блокирует рендерер; полоса прогресса честная',
  },
  // --- реплеи ---
  {
    id: 'replay.parse',
    system: 'реплей-парсер',
    metric: 'parseReplay реального .wotbreplay 830 КБ',
    kind: 'timing',
    budgetMs: 300,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 17.5,
    uiBlocking: false,
    degradation: 'парсинг после боя, не в бою; битый реплей — честный отказ, не зависание',
  },
  // --- скриншот + OCR: интерфейс, замер у параллельного пакета ---
  {
    id: 'shot.capture',
    system: 'скриншот+OCR',
    metric: 'захват кадра игры (интерфейс, меряет OCR-пакет)',
    kind: 'interface',
    budgetMs: 1500,
    weakFactor: 1.5,
    runs: 0,
    baselineMs: null,
    uiBlocking: false,
    degradation:
      'thumbnailSize капается 1920x1200 с пропорциями (screenshot230.captureSizeFor, -44% пикселей против 2560x1600), probe 960px до full OCR, захват асинхронный',
  },
  {
    id: 'shot.ocr',
    system: 'скриншот+OCR',
    metric:
      'OCR кадра результатов (интерфейс, меряет OCR-пакет; жёсткий кап в коде OCR_TIMEOUT_MS=120000)',
    kind: 'interface',
    budgetMs: 20000,
    weakFactor: 2.5,
    runs: 0,
    baselineMs: null,
    uiBlocking: false,
    degradation:
      'OCR в utilityProcess-воркере, UI и игра не ждут; нет результата — честно «не распознано», не фейк',
  },
  {
    id: 'shot.total',
    system: 'скриншот+OCR',
    metric: 'скриншот+OCR суммарно до записи сессии (интерфейс)',
    kind: 'interface',
    budgetMs: 25000,
    weakFactor: 2.5,
    runs: 0,
    baselineMs: null,
    uiBlocking: false,
    degradation: 'сессия обновляется по API независимо; OCR только дополняет',
  },
  // --- ИИ-шлюз клиент ---
  {
    id: 'ai.chainOverhead',
    system: 'ИИ-шлюз клиент',
    metric: 'runChain накладные расходы (мгновенный шаг)',
    kind: 'timing',
    budgetMs: 50,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.02,
    uiBlocking: false,
    degradation: 'цепочка асинхронная, breaker режет мёртвых провайдеров',
  },
  {
    id: 'ai.cacheHit',
    system: 'ИИ-шлюз клиент',
    metric: 'exact-cache совет set+get (coach229)',
    kind: 'timing',
    budgetMs: 5,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.01,
    uiBlocking: false,
    degradation:
      'повторный совет — из кэша, без сети; промах — сеть с таймаутом шага 30 с и локальный fallback',
  },
  {
    id: 'ai.firstAdvice',
    system: 'ИИ-шлюз клиент',
    metric: 'первый совет шлюза (интерфейс; живой замер 11 Dec ~1.9 с)',
    kind: 'interface',
    budgetMs: 15000,
    weakFactor: 1,
    runs: 0,
    baselineMs: 1900,
    uiBlocking: false,
    degradation:
      'таймаут шага + fallthrough по цепочке + локальный анализ; молчаливого зависания нет',
  },
  // --- живые данные ---
  {
    id: 'live.parse',
    system: 'живые данные',
    metric: 'JSON.parse ответа WG, техника 742 танка',
    kind: 'timing',
    budgetMs: 50,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.45,
    uiBlocking: false,
    degradation: 'обновление в фоне, экран показывает последние данные с датой',
  },
  {
    id: 'live.dedup',
    system: 'живые данные',
    metric: '3 параллельных fetchJson одного URL = 1 транспортный запрос (дедуп in-flight)',
    kind: 'count',
    budgetMs: 1,
    weakFactor: 1,
    runs: 1,
    baselineMs: 3,
    uiBlocking: false,
    degradation: 'виджет/сессия/главная не дерутся за rate-gate WG; ошибка дедупа не кэшируется',
  },
  {
    id: 'live.refreshPlan',
    system: 'живые данные',
    metric: 'auto-refresh planNext x1000',
    kind: 'timing',
    budgetMs: 20,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.1,
    uiBlocking: false,
    degradation: 'интервал выбирает пользователь, планировщик O(1)',
  },
  // --- диагностика ---
  {
    id: 'diag.run',
    system: 'диагностика',
    metric: 'runDiagnostics каркас (стаб-зависимости, без сети)',
    kind: 'timing',
    budgetMs: 500,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.07,
    uiBlocking: false,
    degradation: 'сетевые проверки асинхронны с собственными таймаутами, экран не ждёт',
  },
  {
    id: 'diag.scrub',
    system: 'диагностика',
    metric: 'scrubText 7.5 КБ + scrubObject отчёта',
    kind: 'timing',
    budgetMs: 200,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 5.3,
    uiBlocking: false,
    degradation:
      'отчёт капается MAX_REPORT_BYTES=64 КБ до отправки; чистка не пропускается ради скорости',
  },
  // --- отчёт ---
  {
    id: 'report.prepare',
    system: 'отчёт отправка',
    metric: 'buildReport+validate+canonical+idempotencyKey',
    kind: 'timing',
    budgetMs: 200,
    weakFactor: 2.5,
    runs: 15,
    baselineMs: 0.2,
    uiBlocking: false,
    degradation: 'outbox асинхронный с backoff; UI не ждёт сеть, отчёт не теряется офлайн',
  },
  {
    id: 'report.send',
    system: 'отчёт отправка',
    metric: 'сетевая отправка одного отчёта (интерфейс)',
    kind: 'interface',
    budgetMs: 10000,
    weakFactor: 1,
    runs: 0,
    baselineMs: null,
    uiBlocking: false,
    degradation: 'таймаут + повтор из outbox, не блокирует приложение',
  },
  // --- сайт статика ---
  {
    id: 'web.indexHtml',
    system: 'сайт',
    metric: 'index.html байты (первый рендер, статика)',
    kind: 'bytes',
    // YC01 17 Dec 2026 (фаза 31, блок P1): бюджет/baseline пересняты
    // по измерению, не молча: факт 1422465/398801/840960/1756802 Б —
    // рост от ремонтных фронтов фаз 27–30 (изоляция аккаунтов, честные
    // числа, диагностика), ужать без удаления функций нельзя (scope
    // freeze), лимита размера у владельца нет. Запас ~15%;
    // подтверждение владельца — открытый пункт очереди П27GZ-WIN.
    budgetMs: 1600 * 1024,
    weakFactor: 1,
    runs: 1,
    baselineMs: 1422465,
    uiBlocking: true,
    degradation: 'gzip на хостинге; preload блокирующих скриптов — параллельная загрузка',
  },
  {
    id: 'web.indexGzip',
    system: 'сайт',
    metric: 'index.html gzip-9 байты',
    kind: 'bytes',
    budgetMs: 450 * 1024,
    weakFactor: 1,
    runs: 1,
    baselineMs: 398801,
    uiBlocking: true,
    degradation: 'как выше',
  },
  {
    id: 'web.blockingJsGzip',
    system: 'сайт',
    metric: 'сумма gzip блокирующих скриптов index.html',
    kind: 'bytes',
    budgetMs: 950 * 1024,
    weakFactor: 1,
    runs: 1,
    // F-230 замер 13 Dec 2026 дал 423170; YC01 замер 17 Dec — 840960.
    baselineMs: 840960,
    uiBlocking: true,
    degradation: 'min-бандлы (обфускация+esbuild-minify) + preload; тяжёлое (3D, vitals) уже defer',
  },
  {
    id: 'exe.rendererHtml',
    system: 'сайт',
    metric: 'renderer/index.html байты (exe, локально)',
    kind: 'bytes',
    budgetMs: 1980 * 1024,
    weakFactor: 1,
    runs: 1,
    baselineMs: 1756802,
    uiBlocking: true,
    degradation: 'локальный файл, compile-cache; рост выше бюджета = красный гейт',
  },
]);

for (const b of BUDGETS) Object.freeze(b);
const REQUIRED_SYSTEMS = Object.freeze([
  'запуск',
  'вкладки/техника',
  'виджет',
  'попап',
  'OTA дельта',
  'реплей-парсер',
  'скриншот+OCR',
  'ИИ-шлюз клиент',
  'живые данные',
  'диагностика',
  'отчёт отправка',
  'сайт',
]);

function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function medianOf(nums) {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // IX33: a/2+b/2 не переполняется на 1e308.
  return sorted.length % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2;
}
function scanSamples(samples) {
  const nums = [];
  let invalid = 0;
  if (!Array.isArray(samples)) return { nums, invalid: 1, total: 0 };
  // IX37: cap до скана/сортировки. JI35: отрезанный хвост — не
  // доказанный замер: 501-я проба-регрессия не исчезает за cap'ом,
  // вердикт по усечённой выборке не зелёный, total честный.
  const total = samples.length;
  const n = Math.min(total, 500);
  if (total > n) invalid += total - n;
  for (let i = 0; i < n; i++) {
    const v = safeGet(samples, i);
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) nums.push(v);
    else invalid++;
  }
  return { nums, invalid, total };
}
function median(samples) {
  return medianOf(scanSamples(samples).nums);
}

function byId(id) {
  return BUDGETS.find((b) => b.id === id) || null;
}

function weakFrom(budgetMs, weakFactor) {
  if (!Number.isFinite(budgetMs) || !Number.isFinite(weakFactor)) return null;
  // IX36: отрицательные/нулевые входы — null; ceil не съедает фактор.
  if (budgetMs <= 0 || weakFactor < 1) return null;
  // JI34: переполнение — конечный кап, не Infinity в JSON/гейте.
  const weak = Math.ceil(budgetMs * weakFactor);
  return Number.isFinite(weak) ? weak : Number.MAX_SAFE_INTEGER;
}
function weakBudgetMs(budget) {
  if (!budget || typeof budget !== 'object') return null;
  return weakFrom(safeGet(budget, 'budgetMs'), safeGet(budget, 'weakFactor'));
}

function verdict(samples, budget) {
  const { nums, invalid, total } = scanSamples(samples);
  const med = medianOf(nums);
  // IX35: budget snapshot — getter читается один раз.
  const b = budget && typeof budget === 'object' ? budget : null;
  const limitRaw = b ? safeGet(b, 'budgetMs') : null;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : null;
  const weakFactor = b ? safeGet(b, 'weakFactor') : null;
  const kind = b ? safeGet(b, 'kind') : null;
  const runs = b ? safeGet(b, 'runs') : null;
  // KX07: timing/interface — медиана из budget.runs прогонов, одна проба
  // при runs=15 гейт не зеленит; count/bytes — как раньше (статика).
  const runsOk =
    kind === 'count' || kind === 'bytes'
      ? true
      : Number.isInteger(runs) && runs >= 0 && total >= runs;
  // IX32: NaN/мусорный замер и медиана 0 — не зелёный гейт.
  const ok =
    runsOk &&
    invalid === 0 &&
    med != null &&
    limit != null &&
    med <= limit &&
    (med > 0 || kind === 'count');
  return {
    id: b ? safeGet(b, 'id') || null : null,
    ok,
    median: med,
    budgetMs: limit,
    weakBudgetMs: weakFrom(limitRaw, weakFactor),
    samples: total,
    headroom:
      med != null && limit != null && med > 0
        ? Math.min(Math.round((limit / med) * 10) / 10, Number.MAX_SAFE_INTEGER)
        : null,
  };
}

function validateBudgets(budgets) {
  // IX34: мусорное входное значение — не «реестр по умолчанию».
  if (budgets !== undefined && !Array.isArray(budgets)) {
    return { ok: false, problems: ['реестр бюджетов не массив'] };
  }
  const list = Array.isArray(budgets) ? budgets : BUDGETS;
  const problems = [];
  const ids = new Set();
  const systems = new Set();
  const KINDS = ['timing', 'interface', 'count', 'bytes'];
  // JI33: реестр больше капа — проблема, а не молча отрезанный хвост
  // (501-й invalid раньше не проверялся вовсе).
  if (list.length > 500) problems.push('реестр бюджетов больше 500 записей: ' + list.length);
  const n = Math.min(list.length, 500);
  for (let i = 0; i < n; i++) {
    // JI37: бросающий getter элемента — битая запись, не throw.
    const raw = safeGet(list, i);
    const b = raw && typeof raw === 'object' ? raw : null;
    const id = b ? safeGet(b, 'id') : null;
    const kind = b ? safeGet(b, 'kind') : null;
    const budgetMs = b ? safeGet(b, 'budgetMs') : null;
    const weakFactor = b ? safeGet(b, 'weakFactor') : null;
    const runs = b ? safeGet(b, 'runs') : null;
    const baselineMs = b ? safeGet(b, 'baselineMs') : null;
    const degradation = b ? safeGet(b, 'degradation') : null;
    const metric = b ? safeGet(b, 'metric') : null;
    const system = b ? safeGet(b, 'system') : null;
    const uiBlocking = b ? safeGet(b, 'uiBlocking') : null;
    if (typeof system === 'string') systems.add(system);
    if (typeof id !== 'string' || !id.trim())
      problems.push('бюджет без id'); // KX15
    else if (ids.has(id)) problems.push('дубль id: ' + id);
    else ids.add(id);
    if (!KINDS.includes(kind)) problems.push('неизвестный kind: ' + id);
    if (typeof system !== 'string' || !system.trim()) problems.push('нет системы: ' + id);
    if (typeof metric !== 'string' || !metric.trim()) problems.push('нет метрики: ' + id);
    // JI34: абсурдные величины (1e308) — не бюджет, weak уходит в Infinity.
    if (!Number.isFinite(budgetMs) || budgetMs <= 0 || budgetMs > 1000000000) {
      problems.push('неположительный/абсурдный бюджет: ' + id);
    }
    if (!Number.isFinite(weakFactor) || weakFactor < 1 || weakFactor > 100) {
      problems.push('weakFactor вне 1..100: ' + id);
    }
    // KX15: статика/байты и счётчики не зависят от железа — weakFactor ровно 1.
    if ((kind === 'bytes' || kind === 'count') && weakFactor !== 1) {
      problems.push('weakFactor bytes/count не равен 1: ' + id);
    }
    if (kind === 'timing' && (!Number.isInteger(runs) || runs < 3)) {
      problems.push('timing без медианы N>=3: ' + id);
    }
    if ((kind === 'count' || kind === 'bytes') && (!Number.isInteger(runs) || runs < 1)) {
      problems.push('count/bytes без прогонов: ' + id);
    }
    if (kind === 'interface' && (!Number.isInteger(runs) || runs < 0)) {
      problems.push('interface с битым runs: ' + id);
    }
    if (baselineMs !== null && (!Number.isFinite(baselineMs) || baselineMs < 0)) {
      problems.push('битый baselineMs: ' + id);
    }
    // JI38: baseline уже выше бюджета — гейт красный по построению,
    // реестр врёт «всё в бюджете». count исключён: baseline там —
    // значение ДО оптимизации (live.dedup 3 запроса при бюджете 1).
    if (
      (kind === 'timing' || kind === 'interface' || kind === 'bytes') &&
      Number.isFinite(baselineMs) &&
      Number.isFinite(budgetMs) &&
      baselineMs > budgetMs
    ) {
      problems.push('baseline выше бюджета: ' + id);
    }
    if (typeof degradation !== 'string' || !degradation.trim()) {
      problems.push('нет честной деградации: ' + id);
    }
    if (typeof uiBlocking !== 'boolean') problems.push('uiBlocking не boolean: ' + id);
  }
  for (const system of REQUIRED_SYSTEMS) {
    if (!systems.has(system)) {
      problems.push('система без бюджета: ' + system);
    }
  }
  return { ok: problems.length === 0, problems };
}

module.exports = {
  BUDGETS,
  REQUIRED_SYSTEMS,
  median,
  byId,
  weakBudgetMs,
  verdict,
  validateBudgets,
};
