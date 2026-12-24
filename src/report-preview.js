// report-preview.js — вынесено из report-outbox.js (ratchet ≤600):
// п.114 предпросмотр отправки отчёта и метрики качества. API
// report-outbox.js не меняется (реэкспорт).
const Diagnostics = require('./diagnostics.js');
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// ---------- п.114: предпросмотр и качество отчёта ----------
// Что реально уйдёт разработчику: вид, версия, платформа, проверки,
// счётчики, размер. Текст ошибки очищается прямо здесь через
// Diagnostics.scrubText (секрет в URL не проходит, даже если вызывающий
// забыл scrub при сборке) и обрезается; берём только белый список полей,
// installId в предпросмотр не попадает.
function counterOrNull(v) {
  // ПAR230: счётчик — безопасное целое >= 0: 1e308 и 2.5 не счётчики.
  return Number.isSafeInteger(v) && v >= 0 ? v : null;
}
function scrubSlice(v, max) {
  if (typeof v !== 'string') return '';
  try {
    // IB01-230: pre-cap до scrub: scrubText квадратичен на длинном
    // поле (version 20000 — секунды), а в preview нужны max символов.
    // Запас контекста — чтобы секрет на границе среза всё равно скрылся.
    return Diagnostics.scrubText(v.slice(0, max + 1024))
      .slice(0, max)
      .replace(/[\ud800-\udbff]$/, '');
  } catch (_e) {
    return ''; // CT33-230: сбой scrub не утекает сырой секрет
  }
}
function reportPreview(report) {
  // EK18-230: бросающий getter любого поля — null, а не throw в UI.
  try {
    return reportPreviewInner(report);
  } catch (_e) {
    return null;
  }
}
// GQ03/GQ04-230: строгая ISO-дата с реальным календарём: Date.parse
// перекатывает 2026-02-31 в март и принимает «Feb 31 2026».
function strictIsoMs(v) {
  if (typeof v !== 'string') return NaN;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/ /* П23RP234 контракт приёмника: полная форма с T и зоной */
      .exec(v.trim());
  if (!m) return NaN;
  const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
  d.setUTCFullYear(+m[1]);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3])
    return NaN;
  if (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || (m[6] !== undefined && +m[6] > 59)))
    return NaN;
  const offFA = m[7] && m[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[7]) : null; // П27FA-VQ04
  if (offFA && (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (m[7][0] === '+' ? 840 : 720)))
    return NaN;
  return Date.parse(v.trim());
}
function safeGet(o, k) {
  try {
    return o[k];
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return undefined; // GQ08-230: битое поле деградирует, не весь preview
  }
}
const MAX_PREVIEW_CHECKS = 1000;
const MAX_BYTES_ESTIMATE = 1000000;
function jsonStringSize(str, budget) {
  if (str.length > budget) return -1;
  let n = 2;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c === 0x22 || c === 0x5c) n += 2;
    else if (c < 0x20) n += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6;
    else if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const d = str.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i += 1;
      } else n += 6;
    } else if (c >= 0xdc00 && c <= 0xdfff) n += 6;
    else n += 3;
    if (n > budget) return -1;
  }
  return n;
}
function jsonSizeEstimate(root) {
  let total = 0;
  let nodes = 0;
  // Цикл — только повторный предок; разделяемый DAG сериализуется
  // честно и считается по каждому вхождению, как в JSON.
  const ancestors = new Set();
  const stack = [[root, false]];
  while (stack.length) {
    const [v, exiting] = stack.pop();
    if (exiting) {
      ancestors.delete(v);
      continue;
    }
    nodes += 1;
    if (nodes > 200000) return null;
    if (v === null) total += 4;
    else if (typeof v === 'string') {
      const n = jsonStringSize(v, MAX_BYTES_ESTIMATE - total);
      if (n < 0) return null;
      total += n;
    } else if (typeof v === 'number') total += Number.isFinite(v) ? String(v).length : 4;
    else if (typeof v === 'boolean') total += v ? 4 : 5;
    else if (Array.isArray(v)) {
      if (ancestors.has(v)) return null;
      if (v.length > 200000) return null;
      ancestors.add(v);
      stack.push([v, true]);
      total += 2 + Math.max(0, v.length - 1);
      for (let i = v.length - 1; i >= 0; i--) stack.push([safeGet(v, String(i)), false]);
    } else if (isObj(v)) {
      if (ancestors.has(v)) return null;
      let keys;
      try {
        keys = Object.keys(v);
      } catch (_e) {
        return null;
      }
      if (keys.length > 200000) return null;
      ancestors.add(v);
      stack.push([v, true]);
      total += 2 + Math.max(0, keys.length - 1);
      for (const k of keys) {
        const kn = jsonStringSize(k, MAX_BYTES_ESTIMATE - total);
        if (kn < 0) return null;
        total += kn + 1;
        stack.push([safeGet(v, k), false]);
      }
    } else total += 4; // undefined/function/symbol в JSON тела не попадут
    if (total > MAX_BYTES_ESTIMATE) return null;
  }
  return total;
} // GQ11-230: реальный отчёт — 16 проверок, валидатор кап 50
function reportPreviewInner(report) {
  if (!isObj(report)) return null;
  // GQ02-230: каждое поле читается один раз — flip-getter kind не даёт
  // kind=error при missing без error (несогласованный снапшот).
  const kind = safeGet(report, 'kind');
  const app = safeGet(report, 'app');
  const version = safeGet(report, 'version');
  const platform = safeGet(report, 'platform');
  const arch = safeGet(report, 'arch');
  const installId = safeGet(report, 'installId');
  const sentAt = safeGet(report, 'sentAt');
  const diagRaw = safeGet(report, 'diagnostics');
  const countersRaw = safeGet(report, 'counters');
  const errorRaw = safeGet(report, 'error');
  const logRaw = safeGet(report, 'logTail');
  const masteryRaw = safeGet(report, 'masteryDiag'); /* DH1814D16-ZGI07 */
  const isError = kind === 'error';
  const nonBlank = (v) => typeof v === 'string' && v.trim() !== '';
  const checksAll = Array.isArray(diagRaw) ? diagRaw : [];
  const checks = [];
  for (let i = 0; i < Math.min(checksAll.length, MAX_PREVIEW_CHECKS); i++) {
    const c = safeGet(checksAll, String(i));
    if (!isObj(c)) {
      checks.push(null);
      continue;
    }
    checks.push({
      id: safeGet(c, 'id'),
      status: safeGet(c, 'status'),
      title: safeGet(c, 'title'),
      detail: safeGet(c, 'detail'),
      checkedAt: safeGet(c, 'checkedAt'),
    });
  }
  const now = Date.now();
  // Считаемая проверка (fail/warn не прячем из-за пустого checkedAt) vs
  // полная (checkedAt — настоящая дата, GQ04-230).
  const countable = (c) =>
    !!c &&
    nonBlank(c.id) &&
    (Diagnostics.CHECK_STATUSES || []).includes(c.status) &&
    nonBlank(c.title) &&
    nonBlank(c.detail); // GQ05/GQ06-230
  const validCheck = (c) => {
    if (!countable(c)) return false;
    const t = strictIsoMs(c.checkedAt);
    return Number.isFinite(t) && t >= Date.UTC(2020, 0, 1) && t <= now + 60 * 60 * 1000;
  };
  const validChecks = checks.filter(validCheck);
  const countedChecks = checks.filter(countable);
  /* DH0814D16-ZF05 fail/warn считаются по всем проверкам bounded-сканом,
     а не только по первым 1000 превью: fail за капом не прячется. */
  let checksFailedAll = countedChecks.filter((c) => c.status === 'fail').length;
  let checksWarnAll = countedChecks.filter((c) => c.status === 'warn').length;
  const checksScanCap = Math.min(checksAll.length, 100000);
  for (let i = checks.length; i < checksScanCap; i++) {
    const c = safeGet(checksAll, String(i));
    if (!isObj(c)) continue;
    const snap = {
      id: safeGet(c, 'id'),
      status: safeGet(c, 'status'),
      title: safeGet(c, 'title'),
      detail: safeGet(c, 'detail'),
    };
    if (!countable(snap)) continue;
    if (snap.status === 'fail') checksFailedAll += 1;
    else if (snap.status === 'warn') checksWarnAll += 1;
  }
  const dupIds = new Set(validChecks.map((c) => c.id)).size !== validChecks.length;
  const counters = isObj(countersRaw) ? countersRaw : {};
  const counterKeys = ['battlesSeen', 'refreshes', 'errors', 'uptimeSec'];
  const counterVals = {};
  for (const k of counterKeys) counterVals[k] = counterOrNull(safeGet(counters, k));
  let counterKeysOk = false;
  try {
    counterKeysOk =
      isObj(countersRaw) && Object.keys(counters).every((k) => counterKeys.includes(k));
  } catch (_e) {
    counterKeysOk = false;
  }
  const logAll = Array.isArray(logRaw) ? logRaw : [];
  let logTailLines = 0;
  let logAllStrings = Array.isArray(logRaw);
  const logStrings = []; // IB02-230: прочитанные строки для честного bytes
  // П29PV29-PV20: итоги не упираются молча в кап 1000: строки лога
  // считаются до большого bounded-капа, обрезка помечается явно.
  const logScanCap = Math.min(logAll.length, 100000);
  for (let i = 0; i < logScanCap; i++) {
    const l = safeGet(logAll, String(i));
    if (typeof l !== 'string') {
      logAllStrings = false;
      if (i < MAX_PREVIEW_CHECKS) logStrings.push(null);
      continue;
    }
    if (i < MAX_PREVIEW_CHECKS) logStrings.push(l);
    if (l.trim() !== '') logTailLines += 1; // GQ06-230: мусор/пустые — не строки лога
  }
  const errName = isObj(errorRaw) ? safeGet(errorRaw, 'name') : undefined;
  const errMsg = isObj(errorRaw) ? safeGet(errorRaw, 'message') : undefined;
  const sentAtMs = strictIsoMs(sentAt);
  // Лишние поля любого уровня — та же allowlist-форма, что у
  // валидатора: полнота не называет целый отчёт с чужим полем.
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
  let extraOk = true;
  try {
    const topKeys = Object.keys(report);
    if (topKeys.length > 10000 || topKeys.some((k) => !allowedTop.includes(k))) extraOk = false;
    if (
      extraOk &&
      isObj(errorRaw) &&
      Object.keys(errorRaw).some(
        (k) => !['name', 'message', 'stack', 'cause', 'errors'].includes(k),
      )
    )
      extraOk = false;
    if (extraOk && masteryRaw != null) {
      try {
        const probs = Diagnostics.masteryDiagProblems
          ? Diagnostics.masteryDiagProblems(masteryRaw)
          : null;
        if (!isObj(masteryRaw) || probs?.length) extraOk = false;
      } catch {
        extraOk = false;
      }
    } /* DH1814D16-ZGI07 */
    if (extraOk && isObj(errorRaw)) {
      const nodeOk = (n, d) =>
        d > 8
          ? false
          : typeof n === 'string' || n === null
            ? true
            : isObj(n) &&
              Object.keys(n).every((k) =>
                ['name', 'message', 'code', 'cause', 'errors'].includes(k),
              ) &&
              (n.cause === undefined || nodeOk(n.cause, d + 1)) &&
              (n.errors === undefined ||
                (Array.isArray(n.errors) &&
                  n.errors.length <= 20 &&
                  n.errors.every((x) => nodeOk(x, d + 1))));
      if (
        (errorRaw.cause !== undefined && !nodeOk(errorRaw.cause, 1)) ||
        (errorRaw.errors !== undefined && !nodeOk({ errors: errorRaw.errors }, 0))
      )
        extraOk = false;
    } /* DH1814D16-ZGI07 */
    if (extraOk && Array.isArray(diagRaw)) {
      for (let i = 0; i < Math.min(diagRaw.length, 50); i++) {
        const c = safeGet(diagRaw, String(i));
        if (
          isObj(c) &&
          Object.keys(c).some((k) => !['id', 'title', 'status', 'detail', 'checkedAt'].includes(k))
        ) {
          extraOk = false;
          break;
        }
      }
    }
  } catch (_e) {
    extraOk = false;
  }
  const fields = {
    kind: kind === 'work' || isError,
    app: app === 'blitz-stats',
    sentAt:
      Number.isFinite(sentAtMs) &&
      sentAtMs >= Date.UTC(2020, 0, 1) &&
      sentAtMs <= now + 60 * 60 * 1000,
    // П23VF234: та же каноническая строгая форма и кап приёмника 32,
    // что validateReport сформированного отчёта.
    version:
      typeof version === 'string' &&
      version.length <= 32 &&
      /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.test(
        version,
      ),
    platform: ['win32', 'darwin', 'linux', 'web', 'unknown'].includes(platform),
    arch: nonBlank(arch) && ['x64', 'arm64', 'ia32', 'arm'].includes(arch),
    extra: extraOk,
    // GQ09-230: только настоящая строка-хеш, не объект с hex-toString.
    installIdHash: typeof installId === 'string' && /^[0-9a-f]{64}$/.test(installId),
    diagnostics:
      Array.isArray(diagRaw) &&
      checksAll.length > 0 &&
      checksAll.length <= 50 &&
      validChecks.length === checks.length &&
      !dupIds,
    counters: counterKeysOk && counterKeys.every((k) => counterVals[k] !== null),
  };
  if (isError) {
    fields.error =
      nonBlank(errName) && errName.length <= 120 && nonBlank(errMsg) && errMsg.length <= 2100;
    fields.logTail =
      logAllStrings &&
      logAll.length > 0 &&
      logAll.length <= 50 &&
      logTailLines > 0 &&
      logStrings.every((l) => typeof l !== 'string' || l.length <= 500);
  }
  // GQ01-230: размер — по снапшоту прочитанных полей, без доверия
  // toJSON (JSON.stringify зовёт его раньше replacer'а).
  // IU06/07-230: размер по всему телу (включая masteryDiag и прочие
  // поля), без копирования огромных строк: оценка JSON-размера с капом,
  // сверх капа bytes=null, а не копия мегабайт ради числа.
  let bytes = null;
  try {
    bytes = jsonSizeEstimate(report);
  } catch (_e) {
    bytes = null;
  }
  const present = Object.values(fields).filter(Boolean).length;
  const total = Object.keys(fields).length;
  let valid = false;
  // IB01-230: заведомо сверхлимитные поля валидатор отклонит и так,
  // но его scrubCheck квадратичен — не кормим его длинными строками.
  const overLimit =
    (typeof version === 'string' && version.length > 64) ||
    (typeof platform === 'string' && platform.length > 64) ||
    (typeof arch === 'string' && arch.length > 64) ||
    (typeof kind === 'string' && kind.length > 64) ||
    (typeof app === 'string' && app.length > 64) ||
    (typeof installId === 'string' && installId.length > 128) ||
    (typeof sentAt === 'string' && sentAt.length > 128) ||
    (typeof errName === 'string' && errName.length > 120) ||
    (typeof errMsg === 'string' && errMsg.length > 2100) ||
    checks.some(
      (c) =>
        c &&
        ((typeof c.title === 'string' && c.title.length > 200) ||
          (typeof c.detail === 'string' && c.detail.length > 1000) ||
          (typeof c.id === 'string' && c.id.length > 64)),
    ) ||
    logStrings.some((l) => typeof l === 'string' && l.length > 500);
  if (!overLimit && checksAll.length <= 50 && logAll.length <= 50) {
    try {
      valid = Diagnostics.validateReport(report).length === 0;
    } catch (_e) {
      valid = false;
    }
  }
  return {
    kind:
      kind === 'work' || isError
        ? kind
        : scrubSlice(typeof kind === 'string' ? kind : '', 40) || 'unknown',
    version: scrubSlice(version, 40),
    platform: scrubSlice(platform, 40),
    arch: scrubSlice(arch, 40),
    sentAt: scrubSlice(sentAt, 40),
    // П29PV29-PV20: реальный итог, а не кап превью; обрезка — флагом.
    checksTotal: checksAll.length,
    checksTruncated: checksAll.length > checks.length,
    logTailTruncated: logAll.length > 50 || logAll.length > logScanCap /* DH1814D16-ZGI08 */,
    truncated:
      checksAll.length > checks.length ||
      checksAll.length > 50 ||
      logAll.length > 50 ||
      logAll.length > logScanCap /* DH1814D16-ZGI08 */,
    // GQ06-230: считаются только валидные проверки.
    checksFailed: checksFailedAll /* DH0814D16-ZF05 */,
    checksWarn: checksWarnAll,
    counters: counterVals,
    // GQ07-230: не-строки не коэрсятся через String()/toString.
    errorName: isError && isObj(errorRaw) ? scrubSlice(errName, 120) : null,
    errorMessage: isError && isObj(errorRaw) ? scrubSlice(errMsg, 300) : null,
    logTailLines,
    bytes,
    completeness: Math.round((100 * present) / total),
    missing: Object.keys(fields).filter((k) => !fields[k]),
    valid,
  };
}

// Метрики качества по набору отчётов (очередь/история): средняя
// полнота, доля валидных, средний размер. Пустой набор — null, не 0%.
// bytes=null исключается из среднего, а не считается нулём.
function reportQualityStats(reports) {
  try {
    return reportQualityStatsInner(reports);
  } catch (_e) {
    return null; // IB03-230: бросающий length/Proxy — null, не throw
  }
}
function reportQualityStatsInner(reports) {
  if (!Array.isArray(reports)) return null;
  // GQ10-230: бросающий элемент пропускается, остальные считаются;
  // список ограничен (очередь отчётов заведомо меньше).
  const previews = [];
  for (let i = 0; i < Math.min(reports.length, 1000); i++) {
    const r = safeGet(reports, String(i));
    if (!isObj(r)) continue;
    const p = reportPreview(r);
    if (p) previews.push(p);
  }
  if (!previews.length) return null;
  const avg = (xs) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
  const sizes = previews.map((p) => p.bytes).filter((b) => b != null);
  return {
    reports: previews.length,
    totalReports: reports.length,
    truncated: reports.length > 1000,
    avgCompleteness: avg(previews.map((p) => p.completeness)),
    validShare: Math.round((100 * previews.filter((p) => p.valid).length) / previews.length),
    avgBytes: sizes.length ? Math.round(avg(sizes)) : null,
    withDiagnostics: previews.filter((p) => p.checksTotal > 0).length,
  };
}
module.exports = { reportPreview, reportQualityStats };
