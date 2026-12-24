// diagnostics-core4.js — отчёты самодиагностики (распил diagnostics.js, порция 3, 13 Dec 2026): константы отчётов,
// CHECK_DEFS и блок validateReport/buildReport дословно, без изменения поведения; API родителя прежний (===).
const ReportGuard = require('./report-guard230.js'); // 2.3.0 пакет 2: allowlist/ack/кнопки/окружение
const DiagCore2 = require('./diagnostics-core2.js'); // распил порция 1: scrub/статусы
const { scrubText, isValidStatus } = DiagCore2;
// Ф39-B: MAX_REPORT_BYTES живёт в core7; тянуть его через core3 нельзя —
// core3 нужен validateReport отсюда, пара core3<->core4 давала цикл
// (madge supply-chain), маскировавшийся ленивым require через родителя.
const { MAX_REPORT_BYTES } = require('./diagnostics-core7.js');

const ERROR_REPORT_URL_PLACEHOLDER = '__ERROR_REPORT_URL__';
const MAX_MASTERY_DIAG_BYTES = 8 * 1024; // диагностика знаков — не больше 8 КиБ
const MAX_LOG_TAIL_LINES = 50;
// biome-ignore format: компактно (ratchet модуля)
const STRICT_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/; // П23VF234 строгая форма OTA, кап 32 — приёмник

// Порядок проверок — он же порядок строк на экране «Диагностика».
const CHECK_DEFS = Object.freeze(
  [
    { id: 'wg-api', title: 'Сервер статистики и ключ' },
    { id: 'internet', title: 'Интернет и приёмник отчётов' },
    { id: 'snapshots', title: 'Снимки статистики' },
    { id: 'cache', title: 'Локальный кэш' },
    { id: 'update-channel', title: 'Канал обновлений' },
    { id: 'licence', title: 'Лицензия и пробный период' },
    { id: 'offline-assets', title: 'Офлайн-файлы' },
    { id: 'integrity', title: 'Целостность файлов' },
    { id: 'widget', title: 'Виджет' },
    { id: 'popup-tray', title: 'Попап после боя и трей' },
    { id: 'ui', title: 'Кнопки и вкладки' },
    { id: 'layout', title: 'Раскладка интерфейса' },
    { id: 'data', title: 'Правильность цифр' },
    { id: 'anomalies', title: 'Аномалии в статистике' },
    { id: 'wg-fields', title: 'Поля ответов игрового API' },
    // ПJ-ЗДОР230: словарь диагностики и лестницы самовосстановления один —
    // ai/store реально эмитит диагностика, ветки aiDead/storeBroken живы.
    { id: 'ai', title: 'ИИ-анализ' },
    { id: 'ai-gateway', title: 'ИИ-шлюз' },
    { id: 'replay-ocr', title: 'Реплеи и OCR' },
    { id: 'store', title: 'Файл настроек и данных' },
    { id: 'smart-app-control', title: 'Smart App Control (блокировка установщика)' },
    { id: 'memory', title: 'Память приложения' }, // P1 внешнего ревью A-G6
  ].map((d) => Object.freeze(d)),
);

// ---------- Отчёты ----------
// Форма отчёта — та же, что ждёт Worker blitz-stats-error-reports:
// kind, app, version, platform, arch, installId (только SHA-256),
// sentAt, error (только kind=error), diagnostics, counters,
// logTail (только kind=error, максимум 50 строк, чищеные).
// GM19: календарная ISO-дата без переката 2026-02-31 -> 03-03 и без 2999.
function validCheckedAt(v) {
  if (v === '') return true;
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(v);
  const t = Date.parse(v);
  if (!m || Number.isNaN(t) || t < Date.UTC(2020, 0, 1) || t > Date.now() + 3600000) {
    return false; // DH1446D16-ZEF03
  }
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function validateReport(report) {
  const problems = [];
  const r = report || {};
  // ПСЕКР230: строгая схема — лишние поля (с секретами) запрещены.
  const allowedTop = [
    'kind',
    'app',
    'version',
    'platform',
    'arch',
    'installId',
    'sentAt',
    'diagnostics',
    'counters',
    'error',
    'logTail',
    'masteryDiag',
  ];
  for (const k of Object.keys(r).slice(0, 100)) {
    if (!allowedTop.includes(k)) problems.push('extra:' + k);
  }
  if (r.error && typeof r.error === 'object') {
    for (const k of Object.keys(r.error).slice(0, 100)) {
      if (!['name', 'message', 'stack', 'cause', 'errors'].includes(k))
        problems.push('extra:error.' + k);
    }
  }
  if (Array.isArray(r.diagnostics)) {
    for (const c of r.diagnostics.slice(0, 50)) {
      if (c && typeof c === 'object') {
        for (const k of Object.keys(c)) {
          if (!['id', 'title', 'status', 'detail', 'checkedAt'].includes(k)) {
            problems.push('extra:diagnostics.' + k);
          }
        }
      }
    }
  }
  if (r.counters && typeof r.counters === 'object' && !Array.isArray(r.counters)) {
    for (const k of Object.keys(r.counters).slice(0, 100)) {
      if (!['battlesSeen', 'refreshes', 'errors', 'uptimeSec'].includes(k)) {
        problems.push('extra:counters.' + k);
      }
    }
  }
  if (r.kind !== 'error' && r.kind !== 'work') problems.push('kind');
  if (r.app !== 'blitz-stats') problems.push('app');
  if (typeof r.version !== 'string' || !STRICT_VERSION_RE.test(r.version)) problems.push('version'); // GM19+П23VF234 каноническая строгая форма
  if (!['win32', 'darwin', 'linux', 'web', 'unknown'].includes(r.platform))
    problems.push('platform');
  if (typeof r.installId !== 'string' || !/^[0-9a-f]{64}$/.test(r.installId))
    problems.push('installId');
  // JH30-230: sentAt — календарная дата без переката (31.02 не 03.03).
  if (typeof r.sentAt !== 'string' || !r.sentAt || !validCheckedAt(r.sentAt))
    problems.push('sentAt');
  if (!Array.isArray(r.diagnostics) || r.diagnostics.length > 50) problems.push('diagnostics');
  else {
    const seenIds = new Set();
    for (const c of r.diagnostics) {
      // GM19: только известные id проверок, без дублей.
      if (c && typeof c.id === 'string') {
        if (
          (!CHECK_DEFS.some((d) => d.id === c.id) &&
            c.id !== 'env' &&
            c.id !== 'diagnostics-overflow' &&
            !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(c.id)) ||
          seenIds.has(c.id)
        )
          /* DH1814D16-ZGI02 */
          problems.push('diagnostics[].id');
        seenIds.add(c.id);
      }
      // ПBM18: типы и длины полей диагностики, а не только статус.
      if (
        !c ||
        typeof c !== 'object' ||
        typeof c.id !== 'string' ||
        !c.id ||
        c.id.length > 64 ||
        !isValidStatus(c.status) ||
        typeof c.title !== 'string' ||
        !c.title.trim() ||
        c.title.length > 200 ||
        typeof c.detail !== 'string' ||
        c.detail.length > 1000 ||
        typeof c.checkedAt !== 'string' ||
        c.checkedAt.length > 64 ||
        !validCheckedAt(c.checkedAt)
      ) {
        problems.push('diagnostics[].fields');
        break;
      }
    }
  }
  if (!r.counters || typeof r.counters !== 'object' || Array.isArray(r.counters)) {
    problems.push('counters');
  } else if (
    // JH30-230: все четыре счётчика обязательны, {} — не отчёт.
    ['battlesSeen', 'refreshes', 'errors', 'uptimeSec'].some(
      (k) => !Number.isSafeInteger(r.counters[k]) || r.counters[k] < 0,
    )
  ) {
    problems.push('counters.values');
  }
  if (r.arch !== undefined && !['x64', 'arm64', 'ia32', 'arm', ''].includes(r.arch))
    problems.push('arch');
  if (
    r.logTail !== undefined &&
    (!Array.isArray(r.logTail) ||
      r.logTail.length > MAX_LOG_TAIL_LINES ||
      r.logTail.some((l) => typeof l !== 'string' || l.length > 500))
  )
    problems.push('logTail');
  // masteryDiag — необязательное поле: диагностика знаков классности
  // (сырая форма ответа WG). Если есть — только объект, иначе мусор.
  if (
    r.masteryDiag !== undefined &&
    r.masteryDiag !== null &&
    (typeof r.masteryDiag !== 'object' || Array.isArray(r.masteryDiag))
  )
    problems.push('masteryDiag');
  else if (r.masteryDiag) {
    // DQ-F02-230: кап размера ДО scrub-сравнения: masteryDiag >8 КиБ
    // отклоняется сразу, а не проходит валидацию и не вешает main
    // квадратичным scrub на мегабайтном blob.
    let masteryBytes = Infinity;
    try {
      masteryBytes = Buffer.byteLength(JSON.stringify(r.masteryDiag), 'utf8');
    } catch (_e) {
      masteryBytes = Infinity;
    }
    if (masteryBytes > MAX_MASTERY_DIAG_BYTES) {
      problems.push('masteryDiag.too-big');
    } else {
      // Пакет 2: allowlist ключей/типов как у приёмника — лишнее поле
      // (ник, accountId, HWID) отклоняется здесь, а не теряется на 400.
      problems.push(...ReportGuard.masteryDiagProblems(r.masteryDiag));
      // ПBM18+пакет 2: masteryDiag обязан совпадать со своей allowlist-
      // формой (ключи/типы/очищенные строки); scrubObject для этого не
      // годится — он превращал boolean ok в null вопреки схеме приёмника.
      try {
        const canon = (v) =>
          JSON.stringify(v, (_k, val) =>
            val && typeof val === 'object' && !Array.isArray(val)
              ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => (a < b ? -1 : 1)))
              : val,
          );
        const allowed = ReportGuard.sanitizeMasteryDiag(r.masteryDiag, (t) => scrubText(t));
        if (canon(r.masteryDiag) !== canon(allowed)) problems.push('masteryDiag.scrub');
      } catch (_e) {
        problems.push('masteryDiag.scrub');
      }
    }
  }
  if (typeof r.version === 'string' && r.version.length > 32) problems.push('version'); // П23VF234 кап приёмника
  if (typeof r.platform === 'string' && r.platform.length > 64) problems.push('platform');
  // GM18: пустой work-отчёт (нет проверок, счётчики пустые/нули и нет
  // masteryDiag) — не доказательство работы.
  if (
    r.kind === 'work' &&
    Array.isArray(r.diagnostics) &&
    !r.diagnostics.some((c) => c && c.id !== 'env') &&
    r.counters &&
    typeof r.counters === 'object' &&
    !Object.values(r.counters).some((n) => n > 0) &&
    !r.masteryDiag
  )
    problems.push('work.empty');
  // EU18-230: work bez error/logTail; pola tekstowe juz scrubowane.
  if (r.kind === 'work' && (r.error !== undefined || r.logTail !== undefined))
    problems.push('work.error-logTail');
  const scrubCheck = (v, label) => {
    if (typeof v !== 'string') return;
    // EU22-230: walidny sufiks sygnatury/klasy to nie sekret (hex32
    // w klasie 'aaa...' falszywie wygladal jak klucz).
    const body =
      label === 'error.message'
        ? v.replace(/ \[сигнатура: [0-9a-f]{16}; класс: [a-z][a-z-]*\]$/, '')
        : v;
    if (scrubText(body) !== body) problems.push('scrub:' + label);
  };
  scrubCheck(r.version, 'version');
  scrubCheck(r.platform, 'platform');
  scrubCheck(r.arch, 'arch');
  if (Array.isArray(r.diagnostics)) {
    for (const c of r.diagnostics.slice(0, 50)) {
      if (c && typeof c === 'object') {
        scrubCheck(c.title, 'diagnostics.title');
        if (!(c.id === 'env' && ReportGuard.isEnvDetail(c.detail)))
          scrubCheck(c.detail, 'diagnostics.detail'); // DH1149D16-ZCE01 строгий env-detail с коммитом 40hex — не секрет, иначе buildReport губит весь отчёт
      }
    }
  }
  if (r.error && typeof r.error === 'object') {
    scrubCheck(r.error.name, 'error.name');
    scrubCheck(r.error.message, 'error.message');
    scrubCheck(r.error.stack, 'error.stack');
  }
  if (Array.isArray(r.logTail)) for (const l of r.logTail) scrubCheck(l, 'logTail');
  if (r.kind === 'error') {
    if (
      !r.error ||
      typeof r.error.message !== 'string' ||
      !r.error.message.trim() ||
      r.error.message.length > 2100 ||
      (r.error.name !== undefined &&
        (typeof r.error.name !== 'string' || !r.error.name.trim() || r.error.name.length > 120)) ||
      (r.error.stack !== undefined &&
        (typeof r.error.stack !== 'string' || r.error.stack.length > 8000))
    )
      problems.push('error');
    if (
      r.logTail !== undefined &&
      (!Array.isArray(r.logTail) || r.logTail.some((l) => typeof l !== 'string'))
    )
      problems.push('logTail');
    const validNode = (node, depth) => {
      if (depth > 8) return false;
      if (typeof node === 'string') return node.length <= 1000 && scrubText(node) === node;
      if (node === null) return true;
      if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
      if (
        Object.keys(node).some((k) => !['name', 'message', 'code', 'cause', 'errors'].includes(k))
      )
        return false;
      if (node.name !== undefined && ReportGuard.safeErrorName(node.name) !== node.name)
        return false; /* DH1826D16-ZGM02 валидатор не слабее сборщика */
      if (node.code !== undefined && ReportGuard.safeErrorCode(node.code) !== node.code)
        return false; /* DH1826D16-ZGM02 */
      for (const [k, cap] of [
        ['name', 128],
        ['message', 1000],
        ['code', 120],
      ]) {
        if (
          node[k] !== undefined &&
          (typeof node[k] !== 'string' || node[k].length > cap || scrubText(node[k]) !== node[k])
        )
          return false;
      }
      if (node.cause !== undefined && !validNode(node.cause, depth + 1)) return false;
      if (
        node.errors !== undefined &&
        (!Array.isArray(node.errors) ||
          node.errors.length > 20 ||
          !node.errors.every((x) => validNode(x, depth + 1)))
      )
        return false;
      return true;
    };
    if (r.error && r.error.cause !== undefined && !validNode(r.error.cause, 1))
      problems.push('error.cause');
    if (
      r.error &&
      r.error.errors !== undefined &&
      (!Array.isArray(r.error.errors) ||
        r.error.errors.length > 20 ||
        !r.error.errors.every((x) => validNode(x, 1)))
    )
      problems.push('error.errors');
  }
  return problems;
}

function saneCounter(v) {
  // GM22: boolean/строка не коэрсятся в счётчик.
  // KD15-230: 1e20 -> MAX_SAFE_INTEGER было ложной цифрой в отчёте;
  // правдоподобный потолок счётчиков приложения — 1e9.
  return typeof v === 'number' && Number.isFinite(v) && v > 0
    ? Math.min(Math.floor(v), 1000000000)
    : 0;
}
function buildReportInner(opts) {
  // KD14-230: поля opts читаются по одному: бросающий getter одного
  // поля не губит отчёт целиком.
  const src = opts && typeof opts === 'object' ? opts : {};
  const o = {};
  for (const k of [
    'kind',
    'version',
    'platform',
    'arch',
    'installId',
    'diagnostics',
    'counters',
    'error',
    'errorRepeats',
    'errorSignatureSuffix',
    'steps',
    'logTail',
    'masteryDiag',
    'liveSecrets',
    'commit',
    'electron',
    'screen',
    'build',
    'env',
  ]) {
    try {
      o[k] = src[k];
    } catch (_e) {
      o[k] = undefined;
    }
  }
  // ReportGuard.hasEnvContext/envCheckDetail читают свои поля из o:
  // недостающие ключи окружения добираются тем же безопасным чтением.
  for (const k of Object.keys(src).slice(0, 100)) {
    if (!(k in o)) {
      try {
        o[k] = src[k];
      } catch (_e) {
        o[k] = undefined;
      }
    }
  }
  const liveSecrets = Array.isArray(o.liveSecrets) ? o.liveSecrets : [];
  const scrub = (t) => scrubText(t, liveSecrets);
  // JH26-230: cap ДО конверсии/scrub — объект не конвертируется,
  // длинная строка режется до квадратичного scrub.
  // DH1459-IW05: обрезка не режет суррогатную пару (одинокий
  // высокий суррогат на хвосте срезается, как report-preview).
  const sliceCp = (s, max) => {
    const t = String(s).slice(0, max);
    return /[\ud800-\udbff]$/.test(t) ? t.slice(0, -1) : t;
  };
  const scrubCapped = (v, max) => {
    const raw =
      typeof v === 'string'
        ? sliceCp(v, max * 2)
        : typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : '';
    return sliceCp(scrub(raw), max);
  };
  // KW05-230: вложенные поля (counters/error/logTail) читаются под
  // guard'ом — бросающий getter не губит весь отчёт build-error'ом.
  const safeNested = (obj, k) => {
    try {
      return obj == null ? undefined : obj[k];
    } catch {
      return undefined;
    }
  };
  const rank = { fail: 0, warn: 1, ok: 2, skip: 3 };
  const byCheckId = new Map();
  const diagInput230 = Array.isArray(o.diagnostics) ? o.diagnostics : [];
  for (const c of diagInput230.slice(0, 10000)) {
    /* DH1814D16-ZGI02 */
    // KD14-230: бросающий getter записи пропускает запись, а не роняет
    // сборку всего отчёта.
    try {
      const id = scrubCapped(c?.id, 64);
      const statusRaw230 = isValidStatus(c?.status) ? c.status : 'fail';
      if (
        !CHECK_DEFS.some((d) => d.id === id) &&
        id !== 'env' &&
        id !== 'diagnostics-overflow' &&
        !(statusRaw230 === 'warn' || statusRaw230 === 'fail')
      )
        continue;
      if (
        !CHECK_DEFS.some((d) => d.id === id) &&
        id !== 'env' &&
        id !== 'diagnostics-overflow' &&
        !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(id)
      )
        continue; /* DH1814D16-ZGI02 чужой warn/fail сохраняется */
      const titleRaw = scrubCapped(c?.title, 200);
      const item = {
        id,
        title: titleRaw.trim() ? titleRaw : id,
        status: isValidStatus(c?.status) ? c.status : 'fail',
        detail: scrubCapped(c?.detail, 1000),
        checkedAt: (() => {
          const v = scrubCapped(c?.checkedAt, 64);
          return validCheckedAt(v) ? v : '';
        })(),
      };
      const prev = byCheckId.get(id);
      // KD13-230: при равном ранге выигрывает свежая запись (checkedAt,
      // при равенстве — позже в списке), а не первая встреченная со
      // старым detail. Худший статус по-прежнему выигрывает всегда.
      const itemAt = item.checkedAt ? Date.parse(item.checkedAt) : -Infinity;
      const prevAt = prev?.checkedAt ? Date.parse(prev.checkedAt) : -Infinity;
      if (
        !prev ||
        rank[item.status] < rank[prev.status] ||
        (rank[item.status] === rank[prev.status] && itemAt >= prevAt)
      )
        byCheckId.set(id, item);
    } catch (_e) {
      // KD14-230: запись пропущена, но проглоченная ошибка считается
      // в диагностике (noteSwallowed), а не молчит пустым catch.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  // GM21: fail/warn не вытесняются хвостом списка при капе 50.
  if (diagInput230.length > 10000 && !byCheckId.has('diagnostics-overflow'))
    byCheckId.set('diagnostics-overflow', {
      id: 'diagnostics-overflow',
      title: 'Проверок больше капа диагностики',
      status: 'warn',
      detail:
        'Проверок в отчёте: ' +
        diagInput230.length +
        ', за капом 10000 не проверено: ' +
        (diagInput230.length - 10000) +
        '.',
      checkedAt: '',
    }); /* DH1814D16-ZGI02 */
  const diagnostics = [...byCheckId.values()]
    .sort((a, b) => rank[a.status] - rank[b.status])
    .slice(0, 50);
  const report = {
    kind: o.kind === 'work' ? 'work' : 'error',
    app: 'blitz-stats',
    // ПСЕКР230: чистятся ВСЕ поля, не только error/detail.
    // KW04-230: битая version/пустой platform не губят error-отчёт:
    // fallback как у installId (0.0.0/unknown = «не доказано»). П23VF234: нормализация пробелов/v, строгая форма, кап 32.
    // biome-ignore format: компактно (ratchet модуля)
    version: (() => { const v = scrubCapped(o.version, 64).trim().replace(/^v/, ''); return v.length <= 32 && STRICT_VERSION_RE.test(v) ? v : '0.0.0'; })(),
    platform: ['win32', 'darwin', 'linux', 'web'].includes(scrubCapped(o.platform, 64))
      ? scrubCapped(o.platform, 64)
      : 'unknown',
    ...(['x64', 'arm64', 'ia32', 'arm'].includes(scrubCapped(o.arch, 64))
      ? { arch: scrubCapped(o.arch, 64) }
      : {}),
    // KD16-230: битый installId не губит весь (error-)отчёт: нулевой
    // хеш = «установка не доказана», приёмник схему принимает, а из
    // битого значения ничего не выводится (не секрет и не чужой ID).
    installId: /^[0-9a-f]{64}$/.test(String(o.installId || ''))
      ? String(o.installId)
      : '0'.repeat(64),
    sentAt: new Date().toISOString(),
    diagnostics,
    counters: {
      battlesSeen: saneCounter(safeNested(o.counters, 'battlesSeen')),
      refreshes: saneCounter(safeNested(o.counters, 'refreshes')),
      errors: saneCounter(safeNested(o.counters, 'errors')),
      uptimeSec: saneCounter(safeNested(o.counters, 'uptimeSec')),
    },
  };
  // Пакет 2: окружение (коммит/Electron/экран) — allowlist-токены в
  // служебной проверке env: схема приёмника строгая, новых полей нет,
  // а ассистент видит сборку и в work-, и в error-отчёте.
  let hasEnv = false;
  try {
    hasEnv = ReportGuard.hasEnvContext(o);
  } catch {
    hasEnv = false;
  }
  if (hasEnv && !diagnostics.some((c) => c.id === 'env')) {
    const envDetail = ReportGuard.envCheckDetail(o);
    // ПMC2-230: env без единого известного факта — не ok: зелёный
    // статус при «коммит неизвестен; Electron неизвестна; экран
    // unknown» врёт. Есть хоть один валидный токен — ok, иначе skip.
    const envKnown =
      !envDetail.includes('коммит: неизвестен') ||
      !envDetail.includes('Electron: неизвестна') ||
      !envDetail.includes('экран: unknown');
    // DH0106D17-ZLN11: env не становится 51-й проверкой сверх капа 50.
    if (diagnostics.length >= 50) diagnostics.splice(49, diagnostics.length - 49);
    diagnostics.push({
      id: 'env',
      title: 'Окружение',
      status: envKnown ? 'ok' : 'skip',
      detail: envDetail,
      checkedAt: report.sentAt,
    });
  }
  if (report.kind === 'error') {
    const e = o.error || {};
    // Пакет 6б: счётчик подавленных повторов — в существующее поле
    // message (приёмник отклоняет неизвестные поля, строгая схема;
    // сигнатура work-дедупа приёмника от этого не зависит).
    const repeats = Number.isInteger(o.errorRepeats) && o.errorRepeats > 0 ? o.errorRepeats : 0;
    // ПА 2.2.8: сигнатура+класс суффиксом в message (automation.js
    // signatureSuffix): старый приёмник хранит текстом, новый парсит и
    // кластеризует. Формат валидируется здесь же — мусор не уезжает.
    // EU22-230: ogromna klasa sygnatury kapowana, raport nie ginie.
    const sigMatch =
      typeof o.errorSignatureSuffix === 'string'
        ? /^ \[сигнатура: ([0-9a-f]{16}); класс: ([a-z][a-z-]*)\]$/.exec(o.errorSignatureSuffix)
        : null;
    const sigSuffix = sigMatch
      ? ' [сигнатура: ' + sigMatch[1] + '; класс: ' + sigMatch[2].slice(0, 32) + ']'
      : '';
    let steps = '';
    try {
      steps = ReportGuard.stepsSuffix(o.steps, scrub) || '';
    } catch {
      steps = '';
    }
    const suffixLen = (repeats ? 40 : 0) + sigSuffix.length + steps.length;
    // JH31-230: whitespace message/name — fallback, отчёт не теряется.
    const messageRaw = scrubCapped(safeNested(e, 'message'), 2100); // ручной текст 2000 + префикс целиком
    let message = sliceCp(messageRaw.trim() ? messageRaw : 'неизвестная ошибка', 2100 - suffixLen);
    message += steps;
    if (repeats) message += ' [повторов подавлено: ' + repeats + ']';
    message += sigSuffix;
    report.error = {
      name: ReportGuard.safeErrorName(safeNested(e, 'name')), // GH05-230: не verbatim
      message,
      stack: scrubCapped(safeNested(e, 'stack'), 8000),
    };
    const errChain = (node, depth) => {
      try {
        if (depth > 8) return '[скрыто: глубина]';
        if (typeof node === 'string') return scrubCapped(node, 1000);
        if (!node || typeof node !== 'object') return null;
        const out = {
          name: ReportGuard.safeErrorName(safeNested(node, 'name')) /* DH1826D16-ZGM02 */,
          message: scrubCapped(safeNested(node, 'message'), 1000),
        };
        const code = ReportGuard.safeErrorCode(safeNested(node, 'code')); /* DH1826D16-ZGM02 */
        if (code) out.code = code;
        const cause = safeNested(node, 'cause');
        if (cause !== undefined) out.cause = errChain(cause, depth + 1);
        const errors = safeNested(node, 'errors');
        if (Array.isArray(errors) && errors.length)
          out.errors = errors.slice(0, 20).map((x) => errChain(x, depth + 1));
        return out;
      } catch {
        return '[скрыто: глубина]';
      }
    };
    const causeRaw = safeNested(e, 'cause');
    if (causeRaw !== undefined) report.error.cause = errChain(causeRaw, 1);
    const errorsRaw = safeNested(e, 'errors');
    if (Array.isArray(errorsRaw) && errorsRaw.length)
      report.error.errors = errorsRaw.slice(0, 20).map((x) => errChain(x, 1));
    const tailRaw = Array.isArray(o.logTail) ? o.logTail : [];
    const tail = [];
    for (let i = Math.max(0, tailRaw.length - MAX_LOG_TAIL_LINES); i < tailRaw.length; i += 1)
      tail.push(safeNested(tailRaw, i));
    report.logTail = tail.map((l) => scrubCapped(l, 500));
  }
  // Диагностика знаков классности (сырая форма ответа WG) — в каждый
  // отчёт, чтобы ассистент видел сторону API без скриншота от игрока.
  // Чистится той же чисткой (JSON туда-обратно) и урезается до 8 КиБ:
  // сначала выбрасываются batches, потом shape, потом всё поле целиком.
  if (o.masteryDiag && typeof o.masteryDiag === 'object' && !Array.isArray(o.masteryDiag)) {
    let md = null;
    try {
      md = ReportGuard.sanitizeMasteryDiag(o.masteryDiag, scrub); // пакет 2: allowlist, не scrub произвольного объекта
    } catch (_e) {
      md = null;
    }
    if (md && typeof md === 'object') {
      try {
        JSON.stringify(md);
      } catch (_e) {
        md = null;
      }
    }
    if (md && typeof md === 'object') {
      if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
        try {
          delete md.batches;
        } catch (_e) {
          /* frozen-объект: урезать не вышло — размер проверится ниже честно */ if (
            globalThis.__blitzNoteSwallowed
          )
            globalThis.__blitzNoteSwallowed(_e);
        }
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) {
          try {
            delete md.shape;
          } catch (_e) {
            /* frozen-объект: урезать не вышло — размер проверится ниже честно */ if (
              globalThis.__blitzNoteSwallowed
            )
              globalThis.__blitzNoteSwallowed(_e);
          }
        }
        if (Buffer.byteLength(JSON.stringify(md), 'utf8') > MAX_MASTERY_DIAG_BYTES) md = null;
      }
      if (md) report.masteryDiag = md;
    }
  }
  const problems = validateReport(report);
  if (problems.length) return { ok: false, problems };
  // Отчёт не теряется из-за размера: урезаем прогрессивно — хвост лога,
  // стек, detail/число проверок, masteryDiag — пока не влезет в лимит.
  const size = () => Buffer.byteLength(JSON.stringify(report), 'utf8');
  if (size() > MAX_REPORT_BYTES) {
    if (report.logTail) report.logTail = report.logTail.slice(-10);
    if (report.error) report.error.stack = sliceCp(report.error.stack || '', 2000);
  }
  if (size() > MAX_REPORT_BYTES) {
    for (const c of report.diagnostics) c.detail = sliceCp(c.detail, 200);
  }
  if (size() > MAX_REPORT_BYTES) report.diagnostics = report.diagnostics.slice(0, 20);
  if (size() > MAX_REPORT_BYTES) {
    for (const c of report.diagnostics) c.detail = sliceCp(c.detail, 60);
    if (report.logTail) report.logTail = [];
    if (report.error) report.error.stack = '';
  }
  if (size() > MAX_REPORT_BYTES && report.error) {
    delete report.error.cause;
    delete report.error.errors;
  }
  if (size() > MAX_REPORT_BYTES) delete report.masteryDiag;
  if (size() > MAX_REPORT_BYTES) report.diagnostics = report.diagnostics.slice(0, 5);
  if (size() > MAX_REPORT_BYTES) return { ok: false, problems: ['too-big'] };
  return { ok: true, report };
}

// KD14-230: buildReport никогда не бросает наружу (getter в opts,
// прокси и т.п.): честный {ok:false}, вызывающий не падает вместе с
// диагностикой.
function buildReport(opts) {
  try {
    return buildReportInner(opts);
  } catch (_e) {
    return { ok: false, problems: ['build-error'] };
  }
}

module.exports = {
  ERROR_REPORT_URL_PLACEHOLDER,
  MAX_MASTERY_DIAG_BYTES,
  MAX_LOG_TAIL_LINES,
  CHECK_DEFS,
  validateReport,
  buildReport,
};
