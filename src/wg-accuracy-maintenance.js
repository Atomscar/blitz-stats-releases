// wg-accuracy-maintenance.js — вынесено из wg-accuracy.js (ratchet
// ≤600): классификация ошибок WG, сигнал техработ, вердикт пробника,
// план повторов и сам пробник. API wg-accuracy.js не меняется.
const Extra = require('./wg-accuracy-extra.js');
const { num, hasWgCode, WG_AUTH_CODES } = Extra;

// GP03-230: бросающий getter поля ошибки — поля нет, не throw.
function safeGet(obj, key) {
  try {
    return obj != null ? obj[key] : undefined;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
// GP06-230: код WG ищется во всех формах ошибки: строка, message,
// code рядом с generic message и вложенный WG {error:{code,message}}.
function errorTexts(error) {
  const texts = [];
  const push = (v) => {
    if (typeof v === 'string' && v) texts.push(v);
  };
  if (typeof error === 'string') push(error);
  const walk = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 3) return;
    push(safeGet(obj, 'message'));
    push(safeGet(obj, 'code'));
    const nested = safeGet(obj, 'error');
    if (typeof nested === 'string') push(nested);
    else walk(nested, depth + 1);
    walk(safeGet(obj, 'data'), depth + 1);
  };
  walk(error, 0);
  return texts;
}
function httpStatusOf(error) {
  const candidates = [
    safeGet(error, 'httpStatus'),
    safeGet(error, 'statusCode'),
    safeGet(error, 'status'), // HT28: {status:503} — тоже HTTP-статус
    safeGet(error, 'code'), // IT30: числовой code 503 — статус
    safeGet(safeGet(error, 'error'), 'code'),
    safeGet(safeGet(error, 'error'), 'httpStatus'),
    safeGet(safeGet(error, 'error'), 'statusCode'),
    safeGet(safeGet(error, 'error'), 'status'),
  ];
  for (const c of candidates) {
    const n = num(c);
    // JD18-230: 2xx/3xx — не статус ошибки и не маскирует поздний 503.
    if (n != null && Number.isInteger(n) && n >= 400 && n <= 599) return n;
  }
  return null;
}
function kindFromTexts(texts) {
  const joined = texts.join(' ');
  if (!joined) return null;
  if (hasWgCode(joined, WG_AUTH_CODES)) return 'auth';
  if (hasWgCode(joined, ['REQUEST_LIMIT_EXCEEDED'])) return 'rate-limit';
  if (hasWgCode(joined, ['MAINTENANCE', 'TECHNICAL_WORKS', 'SERVER_UNAVAILABLE'])) {
    return 'maintenance';
  }
  if (hasWgCode(joined, ['SOURCE_NOT_AVAILABLE'])) return 'server';
  if (hasWgCode(joined, ['METHOD_NOT_FOUND', 'INVALID_FIELDS', 'INVALID_FIELD'])) {
    return 'api-error';
  }
  return null;
}
function hasBadKeyField(error, depth) {
  // DH0109D17-ZLO02: 407 + field=application_id — плохой ключ в любом
  // классификаторе, даже при message=INVALID_FIELD (паритет classifyApiError).
  if (!error || typeof error !== 'object' || (depth || 0) > 3) return false;
  const codeRaw =
    safeGet(error, 'code') != null ? safeGet(error, 'code') : safeGet(error, 'wgErrorCode');
  const code = Number.isInteger(codeRaw)
    ? String(codeRaw)
    : typeof codeRaw === 'string' && /^\+?\d+$/.test(codeRaw.trim())
      ? codeRaw
          .trim()
          .replace(/^\+/, '')
          .replace(/^0+(?=\d)/, '')
      : '';
  const fieldRaw =
    typeof safeGet(error, 'field') === 'string'
      ? safeGet(error, 'field')
      : typeof safeGet(error, 'wgErrorField') === 'string'
        ? safeGet(error, 'wgErrorField')
        : '';
  if (code === '407' && fieldRaw.trim().toLowerCase() === 'application_id') return true;
  return (
    hasBadKeyField(safeGet(error, 'error'), (depth || 0) + 1) ||
    hasBadKeyField(safeGet(error, 'data'), (depth || 0) + 1)
  );
}
function wgErrorKind(error) {
  const kind = kindFromTexts(errorTexts(error));
  if (kind === 'rate-limit') return kind;
  if (hasBadKeyField(error)) return 'auth'; // DH0109D17-ZLO02
  if (kind) return kind;
  // GP07-230: HTTP-статус без тела WG — тоже классификация.
  const status = httpStatusOf(error);
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate-limit';
  if (status === 503) return 'maintenance';
  if (status === 408) return 'timeout';
  if (status != null && status >= 500) return 'server';
  if (status != null && status >= 400) return 'api-error';
  return 'unknown';
}
function isMaintenanceSignal(input) {
  const kind = kindFromTexts(errorTexts(input));
  if (hasBadKeyField(input)) return false; // DH0109D17-ZLO02 плохой ключ — не техработы
  // GP08-230: известный не-maintenance код (rate-limit/api-error/
  // auth) с 503 — не техработы; 503 решает только без кода WG.
  if (kind) return kind === 'maintenance';
  return httpStatusOf(input) === 503;
}
function normalizeKind(v) {
  // GP09-230: регистр/пробелы из синка и пустая строка — не вид.
  if (typeof v !== 'string') return null;
  const k = v.trim().toLowerCase();
  return k || null;
}
function probeOkState(v) {
  if (
    v === true ||
    v === 1 ||
    (typeof v === 'string' && ['true', '1', 'yes', 'on'].includes(v.trim().toLowerCase()))
  )
    return true;
  if (
    v === false ||
    v === 0 ||
    v == null ||
    (typeof v === 'string' && ['false', '0', 'no', 'off', ''].includes(v.trim().toLowerCase()))
  )
    return false;
  return null; // мусор: состояние пробника неизвестно
}
function probeVerdict(input) {
  const o = input && typeof input === 'object' ? input : {};
  const probeOk = probeOkState(safeGet(o, 'probeOk'));
  const mainKind = normalizeKind(safeGet(o, 'mainKind'));
  const probeKind = normalizeKind(safeGet(o, 'probeKind'));
  const v = (verdict, label) => ({ verdict: verdict, label: label });
  const maint = 'сервер статистики недоступен (возможно, технические работы) — ключ не виноват';
  const rate = 'API временно ограничило запросы — подождите минуту, ключ не виноват';
  const badKey = 'ключ неверный или отозван';
  if (probeOk === true) {
    if (mainKind === 'maintenance' || mainKind === 'server') return v('maintenance', maint);
    if (mainKind === 'rate-limit') return v('rate-limit', rate);
    if (mainKind === 'auth' || mainKind === 'bad-key')
      return v('bad-key', badKey + ' (пробник API отвечает)');
    // DM19-230: неизвестный вид главной ошибки — unknown, не api-ok.
    if (mainKind != null && !['network', 'timeout', 'parse'].includes(mainKind))
      return v('unknown', 'причину установить не удалось');
    return v('api-ok', 'API отвечает, ошибка была временной');
  }
  if (probeKind === 'auth' || probeKind === 'bad-key') return v('bad-key', badKey);
  if (probeKind === 'rate-limit') return v('rate-limit', rate);
  if (probeKind === 'maintenance' || probeKind === 'server') return v('maintenance', maint);
  if (probeKind === 'network' || probeKind === 'timeout')
    return v('network', 'сеть недоступна — проверьте интернет, ключ не виноват');
  if (probeKind === 'config')
    return v('unknown', 'пробник API не настроен — причину установить не удалось');
  if (probeKind === 'parse')
    return v('unknown', 'API вернуло непонятный ответ — причину установить не удалось');
  // GP21-230: пробник упал без вида, а главная ошибка уже назвала
  // техработы/лимит/сеть — этот сигнал не теряем. Auth главной
  // ошибки без ответа пробника ключ не обвиняет.
  if (probeOk === false) {
    if (mainKind === 'maintenance' || mainKind === 'server') return v('maintenance', maint);
    if (mainKind === 'rate-limit') return v('rate-limit', rate);
    if (mainKind === 'network' || mainKind === 'timeout')
      return v('network', 'сеть недоступна — проверьте интернет, ключ не виноват');
  }
  return v('unknown', 'причину установить не удалось');
}
const MAINTENANCE_BACKOFF_MS = [1000, 2000, 5000];
function retryPlan(kind, attempt) {
  const k = normalizeKind(kind);
  if (k === 'auth' || k === 'bad-key') return { retry: false, delayMs: null };
  // GP10-230: присутствующий битый attempt (0/-3/2.5/мусор) — не
  // сброс к первой попытке; '2' из store — вторая (FJ17).
  let att = 1;
  if (attempt !== undefined && attempt !== null) {
    const attIn = num(attempt);
    if (attIn == null || !Number.isInteger(attIn) || attIn < 1) {
      return { retry: false, delayMs: null };
    }
    att = attIn;
  }
  const i = att - 1;
  const delays =
    k === 'maintenance'
      ? MAINTENANCE_BACKOFF_MS
      : k === 'rate-limit'
        ? [2000, 8000, 30000]
        : k === 'network' || k === 'timeout' || k === 'server' || k === 'parse'
          ? [1000, 4000, 16000] // parse (HTML/partial) — переходный, retry есть
          : null;
  if (!delays) return { retry: false, delayMs: null };
  return i < delays.length ? { retry: true, delayMs: delays[i] } : { retry: false, delayMs: null };
}
function createMaintenanceProber(deps) {
  const d = deps || {};
  let lastAt = null; // GP12-230: ещё не пробовали — первый пробник всегда идёт
  let inFlight = false;
  return async function probe(mainKind) {
    const now = Date.now();
    const throttleIn = num(safeGet(d, 'throttleMs'));
    // GP12-230: throttleMs=0 честно отключает троттлинг; отрицательный/
    // мусорный — дефолт; абсурдный кап — час, не вечность.
    const throttleMs =
      throttleIn === 0
        ? 0
        : throttleIn != null && throttleIn > 0
          ? Math.min(throttleIn, 3600000)
          : 60000;
    // GP14-230: откат часов назад не запирает пробник на час+троттлинг.
    if (inFlight) return null;
    if (lastAt != null && now >= lastAt && now - lastAt < throttleMs) return null;
    inFlight = true;
    lastAt = now;
    let verdict;
    // JD27-230: inFlight держится до реального завершения fetchText,
    // а не до таймаута гонки: следующий пробник не накладывается.
    let pendingFetch = null;
    let fetchSettled = true;
    try {
      const buildUrl = safeGet(d, 'buildUrl');
      const fetchText = safeGet(d, 'fetchText');
      let url = null;
      let configError = typeof buildUrl !== 'function' || typeof fetchText !== 'function';
      if (!configError) {
        try {
          url = buildUrl();
        } catch (e) {
          // GP11-230: битая конфигурация — не «проверьте интернет».
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          configError = true;
        }
        // KT07-230: URL из одних пробелов — ошибка конфигурации,
        // не «проверьте интернет».
        if (typeof url !== 'string' || !url.trim()) configError = true;
        else url = url.trim();
      }
      if (configError) {
        verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'config' });
      } else {
        const timeoutIn = num(safeGet(d, 'timeoutMs'));
        const timeoutMs = timeoutIn != null && timeoutIn > 0 ? Math.min(timeoutIn, 60000) : 8000;
        let body;
        let timer = null;
        try {
          // GP13-230: собственный таймаут: fetchText, игнорирующий
          // переданный лимит, не вешает пробник навсегда.
          pendingFetch = (async () => fetchText(url, timeoutMs))();
          fetchSettled = false;
          pendingFetch.then(
            () => {
              fetchSettled = true;
            },
            () => {
              fetchSettled = true;
            },
          );
          body = await Promise.race([
            pendingFetch,
            new Promise((_resolve, reject) => {
              timer = setTimeout(() => {
                const err = new Error('probe timeout');
                err.code = 'PROBE_TIMEOUT';
                reject(err);
              }, timeoutMs);
            }),
          ]);
        } catch (err) {
          const kind = err && err.code === 'PROBE_TIMEOUT' ? 'timeout' : wgErrorKind(err);
          verdict = probeVerdict({
            probeOk: false,
            mainKind: mainKind,
            probeKind: kind === 'unknown' ? 'network' : kind,
          });
        } finally {
          if (timer) clearTimeout(timer);
        }
        if (!verdict) {
          let parsed = null;
          if (body && typeof body === 'object' && !Array.isArray(body)) parsed = body;
          else {
            try {
              parsed = JSON.parse(body);
            } catch (e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
              verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'parse' });
            }
          }
          if (!verdict) {
            // KT08-230: бросающий getter status/error — непонятный
            // ответ (parse), а не авария сети через внешний catch.
            let statusVal;
            let errorVal;
            let bodyBad = false;
            try {
              statusVal = parsed ? parsed.status : undefined;
              errorVal = parsed ? parsed.error : undefined;
            } catch (e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
              bodyBad = true;
            }
            if (bodyBad) {
              verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'parse' });
            } else {
              // FJ18-230: status ok + error в теле — не api-ok.
              const ok = !!(parsed && statusVal === 'ok' && !errorVal);
              verdict = probeVerdict({
                probeOk: ok,
                mainKind: mainKind,
                probeKind: ok ? null : wgErrorKind(parsed),
              });
            }
          }
        }
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'network' });
    } finally {
      if (pendingFetch && !fetchSettled) {
        const release = () => {
          inFlight = false;
        };
        pendingFetch.then(release, release);
      } else inFlight = false;
    }
    const onVerdict = safeGet(d, 'onVerdict'); // IT25
    const onVerdictError = safeGet(d, 'onVerdictError');
    if (typeof onVerdict === 'function') {
      try {
        const r = onVerdict(verdict);
        if (r && typeof r.catch === 'function') {
          r.catch((e) => {
            try {
              if (typeof onVerdictError === 'function') onVerdictError(e);
            } catch (e) {
              /* обработчик ошибок тоже ушёл — пробник не падает */ if (
                globalThis.__blitzNoteSwallowed
              )
                globalThis.__blitzNoteSwallowed(e);
            }
          });
        }
      } catch (e) {
        try {
          if (typeof onVerdictError === 'function') onVerdictError(e);
        } catch (e) {
          /* UI ушёл — пробник не падает даже если обработчик бросает */ if (
            globalThis.__blitzNoteSwallowed
          )
            globalThis.__blitzNoteSwallowed(e);
        }
      }
    }
    return verdict;
  };
}
module.exports = {
  wgErrorKind,
  isMaintenanceSignal,
  probeVerdict,
  retryPlan,
  createMaintenanceProber,
};
