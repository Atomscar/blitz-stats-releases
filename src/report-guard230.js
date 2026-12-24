// biome-ignore-all format: уплотнённый модуль (ratchet строк).
// report-guard230.js — 2.3.0 пакет 2 самодиагностики: allowlist полей отчёта, подтверждённая доставка приёмника, вердикт проверки кнопок и контекст окружения. Чистый модуль без Electron и сети: всё тестируется моками (proof test-diagnostics-report-230.js).
//
// Контракт приёмника (blitz-stats-error-reports/worker.js): строгая схема,
// лишнее поле = 400 и отчёт потерян; успех = 200 {ok:true, id} или
// {ok:true, deduped:true}. Поэтому: (1) masteryDiag собирается только по
// allowlist с типами приёмника, а не scrub-ом произвольного объекта;
// (2) доставлено — только по ack-телу, голый HTTP 200/204 не доказательство.

const HealthChecks = require('./health-checks230.js'); // ФB-2б: allowlistReport проверяет id по каталогу
// GH05-230: error.name — только известные имена, произвольный токен не канал в отчёт.
const SAFE_ERROR_NAMES = new Set(
  'Error TypeError RangeError ReferenceError SyntaxError URIError EvalError AggregateError AbortError TimeoutError DOMException RendererError IntegrityCheckError IntegrityCheckFailed IntegrityRepair IntegrityRepairFailed NotAllowedError NotFoundError QuotaExceededError SecurityError InvalidStateError NetworkError DataError EncodingError NotSupportedError UnknownError InternalError'.split(
    ' ',
  ),
);
const safeErrorName = (v) =>
  typeof v === 'string' && SAFE_ERROR_NAMES.has(v.trim()) ? v.trim() : 'Error';
const SAFE_ERROR_CODES = new Set(
  'EACCES EADDRINUSE ECONNABORTED ECONNREFUSED ECONNRESET EEXIST EINVAL EIO EISDIR EMFILE ENAMETOOLONG ENFILE ENOENT ENOMEM ENOSPC ENOTDIR ENOTEMPTY EPERM EPIPE EPROTO EROFS ETIMEDOUT EXDEV EDQUOT EBADF EBUSY EFSYNC ESTOREIO ABORT_ERR ERR_ABORTED ERR_ACCESS_DENIED ERR_BLOCKED_BY_CLIENT ERR_BUFFER_TOO_LARGE ERR_CANCELED ERR_CERT_AUTHORITY_INVALID ERR_CONNECTION_CLOSED ERR_CONNECTION_REFUSED ERR_CONNECTION_RESET ERR_CONNECT_TIMEOUT ERR_FILE_NOT_FOUND ERR_INTERNET_DISCONNECTED ERR_INVALID_ARGUMENT ERR_INVALID_ARG_TYPE ERR_INVALID_CHAR ERR_INVALID_URL ERR_METHOD_NOT_SUPPORTED ERR_NAME_NOT_RESOLVED ERR_NETWORK_CHANGED ERR_TIMED_OUT ERR_TOO_MANY_REDIRECTS ERR_UNKNOWN_URL_SCHEME ERR_UNSAFE_PORT ERR_UNSAFE_REDIRECT ERR_UPDATER_INVALID_RELEASE_FEED ERR_UPDATER_INVALID_VERSION ERR_UPDATER_CHANNEL_FILE_NOT_FOUND ERR_UPDATER_ASSET_NOT_FOUND ERR_UPDATER_SIGNATURE_VERIFICATION_FAILED ACCOUNT_CHANGED_QI BAD_DATA BULKHEAD_FULL CIRCUIT_OPEN EMPTY_DATA PROBE_TIMEOUT WG_META_SYSTEMIC_EMPTY WG_RATE_LIMIT_LOCAL WG_STATUS'.split(
    ' ',
  ),
); /* DH1826D16-ZGM02 код вложенной ошибки — только известные коды, не канал голого идентификатора */
const safeErrorCode = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 100 && v <= 599 ? String(v) : null;
  return typeof v === 'string' && SAFE_ERROR_CODES.has(v.trim()) ? v.trim() : null;
};

// Ключи и типы — зеркало MASTERY_DIAG_KEYS/MASTERY_BATCH_KEYS приёмника.
const MASTERY_DIAG_KEYS = Object.freeze([
  'ver',
  'at',
  'ok',
  'cached',
  'cachedAt',
  'requested',
  'fetched',
  'entries',
  'unreturned',
  'withMark',
  'e75',
  'e75stats',
  'failedBatches',
  'retriedNoFields',
  'rateLimited',
  'shape',
  'batches',
  'error',
]);
const MASTERY_BATCH_KEYS = Object.freeze(['n', 'ok', 'entries', 'unreturned', 'error', 'fallback']);
const MASTERY_INT_KEYS = [
  'requested',
  'fetched',
  'entries',
  'unreturned',
  'withMark',
  'e75',
  'e75stats',
  'failedBatches',
];
const MASTERY_BOOL_KEYS = ['ok', 'cached', 'retriedNoFields', 'rateLimited'];

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return undefined;
  }
}
function isIso(v) {
  // IU12-230: строгий ISO с календарём: '2026' и 2026-02-31 — не дата.
  if (typeof v !== 'string' || v.length > 64) return false;
  // JC13-230: пробелы по краям — не строгий ISO для приёмника.
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      v,
    );
  if (!m) return false;
  const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
  d.setUTCFullYear(+m[1]);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3])
    return false;
  if (
    (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || (m[6] !== undefined && +m[6] > 59))) ||
    (m[4] !== undefined && !m[7]) || // П28KY28-LB класс: время только с зоной -12:00..+14:00
    (m[7] &&
      m[7] !== 'Z' &&
      (+m[7].slice(-2) > 59 ||
        +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))
  )
    return false;
  return !Number.isNaN(Date.parse(v));
}
function cachedAtOk(v) {
  return (
    (isIso(v) && Date.parse(v) <= Date.now() + 3600000) ||
    (Number.isFinite(v) && v >= Date.UTC(2020, 0, 1) && v <= Date.now() + 3600000)
  ); // DH1446D16-ZEF02 будущее не отправляем приёмнику
}
function boundedInt(v, max) {
  return Number.isInteger(v) && v >= 0 && v <= max ? v : undefined;
}
// П23VF234: строгая форма — как OTA; egress осознанно уже (только alpha/beta/rc и build токены), кап 32 — приёмник; mastery ver — строгая + легаси 4-й компонент (2.1.10.27).
const STRICT_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const EGRESS_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)(?:\.(0|[1-9]\d*))?)?(?:\+(?:build(?:\.(0|[1-9]\d*))?|(0|[1-9]\d*)))?$/;
const MASTERY_VER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

// Allowlist-сборка masteryDiag: чужие ключи (ник, accountId, почта, HWID, заметки с путями) не уезжают вообще, разрешённые строки чистятся scrub-ом вызывающего и режутся по лимитам
// приёмника. Битое поле выбрасывается, а не роняет весь отчёт. Пустой результат — null (поля в отчёте не будет).
function sanitizeMasteryDiag(md, scrub) {
  if (!isObj(md)) return null;
  const rawClean = typeof scrub === 'function' ? scrub : (t) => String(t == null ? '' : t); // контракт вызывающего: прод всегда передаёт scrub, бросающий — fail-closed ниже (П28OL28-OL01)
  // JC14-230: scrub вернул не-строку/бросил — пустое поле, не весь diag.
  const clean = (t) => {
    try {
      const v = rawClean(t);
      return typeof v === 'string' ? v : '';
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return '';
    }
  };
  const out = {};
  try {
    if (typeof md.ver === 'string' && md.ver) { const ver = clean(md.ver).trim().replace(/^v/, ''); if (ver.length <= 32 && MASTERY_VER_RE.test(ver)) out.ver = ver; } // П23VF234
    if (
      typeof md.at === 'string' &&
      isIso(md.at.trim()) &&
      Date.parse(md.at.trim()) <= Date.now() + 3600000
    )
      out.at = md.at.trim(); // JC13 DH1446D16-ZEF02
    for (const k of MASTERY_BOOL_KEYS) if (typeof md[k] === 'boolean') out[k] = md[k];
    if (md.cachedAt === null || cachedAtOk(md.cachedAt)) {
      out.cachedAt = typeof md.cachedAt === 'string' ? md.cachedAt.trim() : md.cachedAt;
    }
    for (const k of MASTERY_INT_KEYS) {
      if (md[k] === null) out[k] = null;
      else {
        const n = boundedInt(md[k], 1000000);
        if (n !== undefined) out[k] = n;
      }
    }
    if (typeof md.shape === 'string')
      out.shape = clean(md.shape)
        .slice(0, 512)
        .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
    if (md.error === null) out.error = null;
    else if (typeof md.error === 'string')
      out.error = clean(md.error)
        .slice(0, 512)
        .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
    if (Array.isArray(md.batches)) {
      out.batches = md.batches
        .slice(0, 64)
        .filter(isObj)
        .map((b) => {
          const item = {};
          for (const k of ['n', 'entries', 'unreturned']) {
            const n = boundedInt(b[k], 1000000);
            if (n !== undefined) item[k] = n;
          }
          if (typeof b.ok === 'boolean') item.ok = b.ok;
          if (typeof b.fallback === 'boolean') item.fallback = b.fallback;
          if (b.error === null) item.error = null;
          else if (typeof b.error === 'string')
            item.error = clean(b.error)
              .slice(0, 512)
              .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
          return item;
        })
        .filter((b) => Object.keys(b).length > 0); // IU12: пустой batch приёмник отклонит
    }
  } catch (_e) {
    return null; // бросающий getter — поле целиком не уезжает
  }
  return Object.keys(out).length ? out : null;
}

// Проблемы masteryDiag для validateReport: лишние ключи и битые типы — приёмник отклонит такой отчёт целиком (400), валидатор обязан поймать это до отправки, а не после потери отчёта.
function masteryDiagProblems(md) {
  try {
    return masteryDiagProblemsInner(md);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return ['masteryDiag']; // IU10: бросающий getter — проблема, не throw
  }
}
function masteryDiagProblemsInner(md) {
  const problems = [];
  if (!isObj(md)) return problems;
  // JC15-230: проблемы капаются, 20000 чужих ключей — не 20000 строк.
  const extraKeys = Object.keys(md).filter((k) => !MASTERY_DIAG_KEYS.includes(k));
  for (const k of extraKeys.slice(0, 20))
    problems.push(
      'extra:masteryDiag.' + k.slice(0, 64).replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
    );
  if (extraKeys.length > 20) problems.push('extra:masteryDiag.…и ещё ' + (extraKeys.length - 20));
  if (md.ver !== undefined && !(typeof md.ver === 'string' && md.ver.length <= 32 && MASTERY_VER_RE.test(md.ver))) problems.push('masteryDiag.ver'); // П23VF234
  if (md.at !== undefined && (!isIso(md.at) || Date.parse(md.at) > Date.now() + 3600000))
    problems.push('masteryDiag.at'); // DH1446D16-ZEF02
  for (const k of MASTERY_BOOL_KEYS) {
    if (md[k] !== undefined && typeof md[k] !== 'boolean') problems.push('masteryDiag.' + k);
  }
  if (md.cachedAt !== undefined && md.cachedAt !== null && !cachedAtOk(md.cachedAt)) {
    problems.push('masteryDiag.cachedAt');
  }
  for (const k of MASTERY_INT_KEYS) {
    if (md[k] !== undefined && md[k] !== null && boundedInt(md[k], 1000000) === undefined) {
      problems.push('masteryDiag.' + k);
    }
  }
  if (md.shape !== undefined && !(typeof md.shape === 'string' && md.shape.length <= 512))
    problems.push('masteryDiag.shape');
  if (
    md.error !== undefined &&
    md.error !== null &&
    !(typeof md.error === 'string' && md.error.length <= 512)
  ) {
    problems.push('masteryDiag.error');
  }
  if (md.batches !== undefined) {
    if (!Array.isArray(md.batches) || md.batches.length > 64) problems.push('masteryDiag.batches');
    else {
      for (const b of md.batches) {
        if (!isObj(b) || Object.keys(b).length === 0) {
          problems.push('masteryDiag.batches[]');
          break;
        }
        for (const k of Object.keys(b)) {
          if (!MASTERY_BATCH_KEYS.includes(k)) problems.push('extra:masteryDiag.batches.' + k);
        }
        for (const k of ['n', 'entries', 'unreturned']) {
          if (b[k] !== undefined && boundedInt(b[k], 1000000) === undefined)
            problems.push('masteryDiag.batches.' + k);
        }
        if (b.ok !== undefined && typeof b.ok !== 'boolean')
          problems.push('masteryDiag.batches.ok');
        if (b.fallback !== undefined && typeof b.fallback !== 'boolean')
          problems.push('masteryDiag.batches.fallback');
        if (
          b.error !== undefined &&
          b.error !== null &&
          !(typeof b.error === 'string' && b.error.length <= 512)
        ) {
          problems.push('masteryDiag.batches.error');
        }
      }
    }
  }
  return problems.slice(0, 100);
}

// Подтверждённая доставка: только ack приёмника {ok:true, id|deduped}. 404/408/429/5xx/сеть — не доставлено, отчёт остаётся в очереди с backoff (404 = маршрут/деплой приёмника, а не
// ядовитый отчёт: выбрасывать нельзя). Permanent — только отказ по самому телу/доступу, повтор не поможет.
const ACK_PERMANENT_INNER = new Set([400, 401, 403, 410, 413, 415, 422]);
// IU11-230: наружу копия — delete снаружи не меняет вердикт.
const ACK_PERMANENT_STATUSES = new Set(ACK_PERMANENT_INNER);
function receiverAckVerdict(status, text) {
  // JC17-230: статус строкой '200' — как statusOf outbox-io.
  const code = Number.isInteger(status)
    ? status
    : typeof status === 'string' && /^\d{3}$/.test(status.trim())
      ? Number(status.trim())
      : 0;
  let ackId = null;
  let deduped = false;
  if (code === 200 || code === 201) {
    // DH2114-N7: ack длиннее 64 КБ не парсится (битый/подменённый приёмник).
    if (typeof text === 'string' && text.length > 65536) {
      const tooLarge = receiverAckVerdict(code, '');
      tooLarge.reason = 'ack-too-large';
      return tooLarge;
    }
    let parsed = null;
    try {
      parsed = typeof text === 'string' && text ? JSON.parse(text.replace(/^\ufeff/, '')) : null;
    } catch (_e) {
      parsed = null;
    }
    const boolLikeAck = (v) =>
      v === true ||
      v === 1 ||
      (typeof v === 'string' &&
        ['true', '1', 'yes', 'on'].includes(v.trim().toLowerCase())); /* DH1814D16-ZGI04 */
    if (parsed && parsed.ok === true && !boolLikeAck(parsed.throttled)) {
      /* DH1814D16-ZGI04 */
      /* DH1506D16-ZEL07 throttled ack — не доставка */
      // DH2114-N8: числовой id приёмника — тот же ack, приводим к строке.
      if (typeof parsed.id === 'number' && Number.isSafeInteger(parsed.id) && parsed.id >= 0)
        parsed = { ...parsed, id: String(parsed.id) };
      if (typeof parsed.id === 'string' && parsed.id) {
        // IU15-230: ackId без управляющих символов и секрет-форм (log injection).
        const cleanId = parsed.id.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 128);
        // JC16-230: 'token-abc123' — легитимный id приёмника, не секрет; режем только формы ключ=значение/явные секретные префиксы. П28OL28-OL05: секрет-форма проверяется по сырому id ДО вырезания символов (token=значение не становится tokenзначение), id с «=» режется целиком.
        ackId =
          /^(application_id|api[_-]?key|secret|password)[-_:]/i.test(cleanId) ||
          parsed.id.includes('=') ||
          /(?:^|[^A-Za-z0-9_-])(?:application_id|api[_-]?key|access[-_]?token|token|secret|password|passwd|auth|bearer|basic|cookie|session|credential|private[-_]?key)(?:\s*[:=]|\s+\S)/i.test(
            parsed.id,
          )
            ? null
            : cleanId || null; /* DH1814D16-ZGI03 */
      }
      deduped =
        boolLikeAck(parsed.deduped) &&
        !(
          typeof parsed.id === 'string' &&
          parsed.id &&
          !ackId
        ); /* DH1814D16-ZGI03/ZGI04 секретный id не спасает deduped */
      if (ackId || deduped)
        return { delivered: true, ackId, deduped, permanent: false, status: code };
    }
    return {
      delivered: false,
      ackId: null,
      deduped: false,
      permanent: false,
      status: code,
      reason: 'no-ack',
    };
  }
  return {
    delivered: false,
    ackId: null,
    deduped: false,
    permanent: ACK_PERMANENT_INNER.has(code),
    status: code,
    reason: code === 0 ? 'network' : 'http-' + code,
  };
}

// Вердикт проверки кнопок/вкладок. Мёртвая кнопка (есть в DOM настроек, обработчика нет) — fail с именем; непроверенная — warn с именем; старый формат самопроверки без покрытия
// настроек — warn, не тихий ok.
function nameList(list) {
  // IU14-230: конвертируем только показываемые, не всю тысячу.
  const src = Array.isArray(list) ? list : [];
  const shown = [];
  for (let i = 0; i < src.length && shown.length < 12 && i < 20; i++) {
    // JC10/JC11-230: бросающий toString и 100k элемент — кап, не throw.
    let s = '';
    try {
      const v = safeGet(src, String(i));
      s = typeof v === 'string' ? v : v == null ? '' : String(v);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      s = '';
    }
    s = s
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .slice(0, 120)
      .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
    if (s) shown.push(s);
  }
  if (!shown.length) return src.length ? 'без имён: ' + src.length : ''; /* DH1814D16-ZGI09 */
  const rest = src.length - shown.length;
  return shown.join(', ') + (rest > 0 ? ' и ещё ' + rest : ''); /* DH1814D16-ZGI09 */
}
function uiCheckVerdict(rawU) {
  // IU10-230: снимок полей один раз, бросающий getter = поле отсутствует.
  const u = isObj(rawU)
    ? {
        missing: safeGet(rawU, 'missing'),
        disabled: safeGet(rawU, 'disabled'),
        dead: safeGet(rawU, 'dead'),
        unchecked: safeGet(rawU, 'unchecked'),
        handlerAlive: safeGet(rawU, 'handlerAlive'),
        buttons: safeGet(rawU, 'buttons'),
        tabs: safeGet(rawU, 'tabs'),
        settingsButtons: safeGet(rawU, 'settingsButtons'),
      }
    : rawU;
  if (!isObj(u))
    return { status: 'skip', detail: 'Самопроверка интерфейса недоступна — окно ещё не готово.' };
  const badShape =
    (u.missing != null && !Array.isArray(u.missing)) ||
    (u.disabled != null && !Array.isArray(u.disabled)) ||
    (u.dead != null && !Array.isArray(u.dead)) ||
    (u.unchecked != null && !Array.isArray(u.unchecked));
  if (badShape)
    return { status: 'warn', detail: 'Самопроверка интерфейса вернула неожиданный формат.' };
  if (Array.isArray(u.missing) && u.missing.length) {
    return {
      status: 'fail',
      detail: 'В интерфейсе не найдены элементы: ' + nameList(u.missing) + '.',
    };
  }
  if (u.handlerAlive === false) {
    return {
      status: 'fail',
      detail: 'Обработчик кнопок настроек не привязан — вкладки и кнопки настроек мёртвые.',
    };
  }
  if (Array.isArray(u.dead) && u.dead.length) {
    return {
      status: 'fail',
      detail: 'Мёртвые кнопки настроек (нет обработчика): ' + nameList(u.dead) + '.',
    };
  }
  if (Array.isArray(u.disabled) && u.disabled.length) {
    return { status: 'warn', detail: 'Отключены кнопки: ' + nameList(u.disabled) + '.' };
  }
  if (
    // JC12-230: дробные счётчики кнопок/вкладок — не ok.
    !Number.isInteger(u.buttons) ||
    u.buttons < 5 ||
    (u.tabs != null && (!Number.isInteger(u.tabs) || u.tabs < 2))
  ) {
    return {
      status: 'warn',
      detail:
        'Самопроверка интерфейса нашла кнопок: ' +
        (Number.isInteger(u.buttons) && u.buttons >= 0 ? u.buttons : 0) + // П28OL28-OL04 нечисловой счётчик verbatim не печатается
        ', вкладок: ' +
        (Number.isInteger(u.tabs) && u.tabs >= 0 ? u.tabs : 0) +
        ' — интерфейс мог не собраться.',
    };
  }
  if (u.tabs == null) {
    return {
      status: 'warn',
      detail: 'Кнопок: ' + (u.buttons || 0) + ', но вкладки настроек проверить не удалось.',
    };
  }
  if (
    !Number.isInteger(u.settingsButtons) ||
    u.settingsButtons <= 0 ||
    u.settingsButtons > 10000 /* Ф53: detached DOM ≠ главное окно */ ||
    u.handlerAlive !== true ||
    !Array.isArray(u.dead)
  ) {
    // IU13
    return {
      status: 'warn',
      detail:
        'Кнопок: ' +
        (u.buttons || 0) +
        ', вкладок настроек: ' +
        u.tabs +
        ', но кнопки внутри вкладок настроек не проверены.',
    };
  }
  // П27HL-YI07: отсутствующий unchecked — не ok, как отсутствующий
  // dead: старый формат самопроверки не маскируется под полную.
  if (!Array.isArray(u.unchecked)) {
    return {
      status: 'warn',
      detail:
        'Кнопок: ' +
        (u.buttons || 0) +
        ', вкладок настроек: ' +
        u.tabs +
        ', но непроверенные обработчики кнопок настроек не названы — покрытие проверки не доказано.',
    };
  }
  if (u.unchecked.length) {
    return {
      status: 'warn',
      detail: 'Не проверены обработчики кнопок настроек: ' + nameList(u.unchecked) + '.',
    };
  }
  return {
    status: 'ok',
    detail:
      'Кнопок: ' +
      (u.buttons || 0) +
      ', вкладок настроек: ' +
      u.tabs +
      ', кнопок в настройках проверено: ' +
      u.settingsButtons +
      ' — мёртвых нет.',
  };
}

// Контекст окружения для отчёта: только allowlist-токены (коммит, Electron, экран, ОС/арх уже отдельными полями). Свободный текст сюда не попадает.
const SCREEN_ALLOWLIST = new Set(['main', 'widget', 'settings', 'welcome', 'unknown']);
function envCheckDetail(opts) {
  const o = isObj(opts)
    ? {
        commit: safeGet(opts, 'commit'),
        electron: safeGet(opts, 'electron'),
        screen: safeGet(opts, 'screen'),
      }
    : {};
  const commit =
    typeof o.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(o.commit.trim())
      ? o.commit.trim().toLowerCase().slice(0, 40)
      : 'неизвестен';
  const electron = typeof o.electron === 'string' && o.electron.trim().length <= 32 && STRICT_VERSION_RE.test(o.electron.trim()) ? o.electron.trim() : 'неизвестна'; // П23VF234 строгая форма
  const screen = SCREEN_ALLOWLIST.has(o.screen) ? o.screen : 'unknown';
  return 'коммит: ' + commit + '; Electron: ' + electron + '; экран: ' + screen;
}
const ENV_DETAIL_RE = /^коммит: (?:[0-9a-f]{7,40}|неизвестен); Electron: (?:(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?|неизвестна); экран: (?:main|widget|settings|welcome|unknown)$/; // DH1149D16-ZCE01+П23VF234 строгая форма env-detail: коммит 40hex не секрет и scrub его не уничтожает
const isEnvDetail = (v) => typeof v === 'string' && ENV_DETAIL_RE.test(v); // DH1149D16-ZCE01
function hasEnvContext(opts) {
  return (
    isObj(opts) &&
    (safeGet(opts, 'commit') != null ||
      safeGet(opts, 'electron') != null ||
      safeGet(opts, 'screen') != null)
  );
}
// Шаги воспроизведения: свободный текст, поэтому scrub вызывающего + кап.
function stepsSuffix(steps, scrub) {
  if (typeof steps !== 'string' || !steps.trim()) return '';
  const clean = typeof scrub === 'function' ? scrub : (t) => String(t == null ? '' : t); // контракт вызывающего: прод всегда передаёт scrub, бросающий — fail-closed ниже (П28OL28-OL01)
  let cleaned;
  try {
    cleaned = clean(steps.slice(0, 10000)); // JC18-230: кап до scrub
  } catch (_e) {
    return '';
  } // IU09
  if (typeof cleaned !== 'string') return '';
  // IU16-230: срез не оставляет одинокий суррогат.
  const text = cleaned
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500)
    .replace(/[\ud800-\udbff]$/, '');
  return text ? ' [шаги: ' + text + ']' : '';
}

// Allowlist отчёта одной кнопкой/авто: только поля строгой схемы приёмника, проверки — только id/title/status/detail/checkedAt, счётчики —
// только четыре известных. Всё остальное (ключи, ник, почта, HWID, action/state экрана) не уезжает вообще; текст чистит scrub вызывающего.
const REPORT_KEYS = ['kind', 'app', 'version', 'platform', 'arch', 'installId', 'sentAt'];
function allowlistReport(report, scrub, snapshotCheck) {
  // ФB-2б: snapshotCheck — dep live-diag
  const r = isObj(report) ? report : {};
  const scrubFn = typeof scrub === 'function' ? scrub : (t) => String(t == null ? '' : t); // контракт вызывающего: прод всегда передаёт scrub, бросающий — fail-closed ниже (П28OL28-OL01)
  // IX19: cap ДО scrub — scrub не получает 100k символов.
  const clean = (v, max) => {
    // JH24-230 класс: объект не конвертируется в текст.
    let raw = '';
    // П25CS-QH11: scrub видит запас за капом — секрет на границе
    // капа узнаётся целиком, а не протекает началом в отчёт.
    if (typeof v === 'string') raw = v.slice(0, max + 4096);
    else if (typeof v === 'number' || typeof v === 'boolean') raw = String(v).slice(0, max);
    let out = raw;
    try {
      const scrubbed = scrubFn(raw);
      out = typeof scrubbed === 'string' ? scrubbed : '';
    } catch {
      // JH18-230: бросающий scrub — скрыто, не сырой текст.
      out = raw ? '[скрыто]' : '';
    }
    return out.slice(0, max).replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
  };
  const out = {};
  for (const k of REPORT_KEYS) {
    const raw = safeGet(r, k);
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const v = raw.trim();
    // JH19-230: kind/installId/app — только контрактная форма.
    if (k === 'kind' && v !== 'error' && v !== 'work') continue;
    if (k === 'installId' && !/^[0-9a-f]{64}$/.test(v)) continue;
    if (k === 'app' && v !== 'blitz-stats') continue;
    if (k === 'version') { // LA27-230/DH2249-AM05+П23VF234 egress-форма, нормализация v, кап 32
      const nv = v.replace(/^v/, '');
      if (nv.length > 32 || !EGRESS_VERSION_RE.test(nv)) continue;
      out[k] = nv;
      continue;
    }
    // П27HL-YI16: sentAt — календарь и время как checkedAt/mastery at
    // (isIso), а не только форма: 2026-02-31T25:99:99Z не уезжает
    // строгому приёмнику ценой всего отчёта.
    if (
      k === 'sentAt' &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(v) || !isIso(v))
    )
      continue;
    // DH2249-AM05: platform/arch — только известные значения Electron/Node.
    if (k === 'platform' && !['win32', 'darwin', 'linux', 'web', 'unknown'].includes(v)) continue;
    if (k === 'arch' && !['x64', 'arm64', 'ia32', 'arm'].includes(v)) continue;
    out[k] = v; // DH1149D16-ZCE01 контрактный токен уже строго валидирован выше: scrub его не трогает (hex64 installId маскировался как ключ, приёмник отвечал 400 на все отчёты exe)
  }
  // Контрактные fallback: allowlist — последняя граница перед приёмником,
  // отсутствующее/битое поле не губит весь отчёт постоянным 400.
  if (!out.kind) out.kind = 'error';
  if (!out.app) out.app = 'blitz-stats';
  if (!out.version) out.version = '0.0.0';
  if (!out.platform) out.platform = 'unknown';
  if (!out.arch) out.arch = ''; // DH1149D16-ZCE01 arch обязателен у приёмника: пустая строка — честное «не доказано», не 400
  if (!out.installId) out.installId = '0'.repeat(64);
  if (!out.sentAt) out.sentAt = new Date().toISOString();
  const diagsRaw = safeGet(r, 'diagnostics');
  // JH20-230: скан шире капа вывода, fail на позиции 101 не теряется.
  const diags = Array.isArray(diagsRaw) ? diagsRaw.slice(0, 10000) : [];
  const knownIds = new Set([...HealthChecks.CHECK_IDS, 'env']);
  const byId = new Map();
  const rank = { fail: 0, warn: 1, skip: 2, ok: 3 };
  for (const raw of diags) {
    const c = snapshotCheck(raw);
    if (!c || c.id.startsWith('\u0000anon')) continue;
    // IX20: state unknown -> skip, а не fail у получателя.
    const status =
      c.state === 'unknown' ? 'skip' : ['ok', 'warn', 'fail'].includes(c.state) ? c.state : 'fail';
    // JH19-230: чужой id с ok/skip — шум, отбрасывается; чужой warn/fail сохраняется как сигнал тревоги (JH20).
    if (
      !knownIds.has(c.id) &&
      ((status !== 'fail' && status !== 'warn') || !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(c.id))
    )
      continue; /* DH1814D16-ZGI02 */
    const itemId = knownIds.has(c.id) ? c.id : clean(c.id, 64) || 'unknown'; // DH1149D16-ZCE01 каталожный id — контрактный токен мимо scrub, чужой чистится и не бывает пустым у приёмника
    const item = {
      id: itemId,
      title: clean(c.title || c.id, 200) || itemId, // DH1149D16-ZCE01 title непустой у приёмника
      status,
      detail: c.id === 'env' && isEnvDetail(c.detail) ? c.detail : clean(c.detail || '', 1000), // DH1149D16-ZCE01 строгий env-detail с коммитом 40hex не маскируется, свободный detail чистится как раньше
      // DH2249-AM04: checkedAt — только настоящая ISO-дата в разумном диапазоне, иначе пустая строка (не канал произвольного текста).
      checkedAt: (() => {
        if (typeof c.checkedAt !== 'string') return '';
        const t = c.checkedAt.trim();
        if (
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/.test(t) ||
          !isIso(t)
        )
          // П28KY28-LB класс: checkedAt смещение/время строгие
          return '';
        const ms = Date.parse(t);
        if (!Number.isFinite(ms) || ms < Date.UTC(2020, 0, 1) || ms > Date.now() + 3600000) {
          return ''; // DH1446D16-ZEF03 окно приёмника
        }
        // Календарная проверка: 2026-02-31 Date.parse нормализует — сверяем компоненты.
        const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(t);
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        if (
          d.getUTCFullYear() !== +m[1] ||
          d.getUTCMonth() !== +m[2] - 1 ||
          d.getUTCDate() !== +m[3]
        )
          return '';
        return t; // DH1149D16-ZCE01 проверенная ISO-дата — контрактный токен мимо scrub
      })(),
    };
    const prev = byId.get(item.id);
    if (!prev || rank[item.status] < rank[prev.status]) byId.set(item.id, item);
  }
  // CD-HB07: проверки за капом 10000 не исчезают молча из отчёта.
  if (Array.isArray(diagsRaw) && diagsRaw.length > 10000 && !byId.has('diagnostics-overflow')) {
    byId.set('diagnostics-overflow', {
      id: 'diagnostics-overflow',
      title: 'Проверок больше капа диагностики',
      status: 'warn',
      detail:
        'Проверок в отчёте: ' +
        diagsRaw.length +
        ', за капом 10000 не проверено: ' +
        (diagsRaw.length - 10000) +
        '.',
      checkedAt: '',
    });
  }
  out.diagnostics = [...byId.values()].sort((a, b) => rank[a.status] - rank[b.status]).slice(0, 50);
  const countersRaw = safeGet(r, 'counters');
  const counters = isObj(countersRaw) ? countersRaw : {};
  out.counters = {};
  const counterCaps = {
    battlesSeen: 100000000,
    refreshes: 10000000,
    errors: 10000000,
    uptimeSec: 100000000,
  };
  for (const k of Object.keys(counterCaps)) {
    const v = safeGet(counters, k);
    // LA27-230: счётчик выше физического капа — не факт отчёта.
    out.counters[k] = Number.isSafeInteger(v) && v >= 0 && v <= counterCaps[k] ? v : 0;
  }
  const errRaw = safeGet(r, 'error');
  if (out.kind === 'error' && isObj(errRaw)) {
    /* DH1814D16-ZGI01 */
    const cleanNode = (node, depth) => {
      if (depth > 8) return '[скрыто: глубина]';
      if (typeof node === 'string') return clean(node, 1000);
      if (!isObj(node)) return null;
      const nodeOut = {
        name: safeErrorName(
          safeGet(node, 'name'),
        ) /* DH1826D16-ZGM02 вложенное имя — тот же allowlist, что верхнее */,
        message: clean(safeGet(node, 'message') || '', 1000),
      };
      const code = safeErrorCode(safeGet(node, 'code')); /* DH1826D16-ZGM02 */
      if (code) nodeOut.code = code;
      const cause = safeGet(node, 'cause');
      if (cause !== undefined) nodeOut.cause = cleanNode(cause, depth + 1);
      const errors = safeGet(node, 'errors');
      if (Array.isArray(errors) && errors.length)
        nodeOut.errors = errors.slice(0, 20).map((x) => cleanNode(x, depth + 1));
      return nodeOut;
    };
    out.error = {
      name: safeErrorName(safeGet(errRaw, 'name')), // GH05-230
      message: clean(safeGet(errRaw, 'message') || '', 2100),
      stack: clean(safeGet(errRaw, 'stack') || '', 8000),
    };
    const causeRaw = safeGet(errRaw, 'cause');
    if (causeRaw !== undefined) out.error.cause = cleanNode(causeRaw, 1);
    const errorsRaw = safeGet(errRaw, 'errors');
    if (Array.isArray(errorsRaw) && errorsRaw.length)
      out.error.errors = errorsRaw.slice(0, 20).map((x) => cleanNode(x, 1));
  }
  if (out.kind === 'error' && !out.error)
    out.error = { name: 'Error', message: 'неизвестная ошибка', stack: '' }; /* DH1814D16-ZGI01 */
  if (out.kind === 'error' && out.error && !out.error.message)
    out.error.message = 'неизвестная ошибка'; /* DH1814D16-ZGI01 */
  const logRaw = safeGet(r, 'logTail');
  if (out.kind === 'error' && Array.isArray(logRaw)) {
    /* DH1814D16-ZGI01 */
    out.logTail = logRaw.slice(-50).map((l) => clean(l, 500));
  }
  const md = sanitizeMasteryDiag(safeGet(r, 'masteryDiag'), (t) => clean(t, 1000));
  if (md) out.masteryDiag = md;
  return out;
}

module.exports = {
  safeErrorName,
  safeErrorCode /* DH1826D16-ZGM02 */,
  allowlistReport,
  MASTERY_DIAG_KEYS,
  MASTERY_BATCH_KEYS,
  sanitizeMasteryDiag,
  masteryDiagProblems,
  receiverAckVerdict,
  ACK_PERMANENT_STATUSES,
  uiCheckVerdict,
  envCheckDetail,
  isEnvDetail,
  hasEnvContext,
  stepsSuffix,
};
