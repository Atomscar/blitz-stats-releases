// system-net-core230.js — ядро ПНЕИЗВ1-230: классификация сетевых ошибок (pre-send vs неоднозначный обрыв), политика двух стеков (primary Node / системный Chromium), ручные редиректы
// без утечки ключей чужому хосту, санитизация ошибок. Обёртки путей — system-net230.js. Политика целиком — в шапке system-net230.js.

const { parseRetryAfterMs } = require('./net-fetch-helpers.js'); // DH1449-IT06: один строгий Retry-After на оба стека
const { createHash } = require('node:crypto'); // П26DN-SG06: хэш полного URL для PAC-кэша без хранения query
const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const POST_MAX_BODY_BYTES = 1024 * 1024;
const PROXY_CACHE_TTL_MS = 30000;

function noteSwallowed(e) {
  if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
}

// Коды/сообщения ошибки и её cause-цепочки (undici: TypeError 'fetch failed' + cause с настоящим кодом сертификата/DNS).
function safeField(obj, key) {
  try {
    return obj && typeof obj === 'object' ? obj[key] : undefined;
  } catch (e) {
    noteSwallowed(e);
    return undefined;
  }
}
function errorParts(err) {
  const codes = [];
  const messages = [];
  let cur = err;
  for (let depth = 0; cur && typeof cur === 'object' && depth < 5; depth++) {
    const code = safeField(cur, 'code');
    if (typeof code === 'string' && code) codes.push(code);
    const message = safeField(cur, 'message');
    if (message) {
      try {
        messages.push(String(message));
      } catch (e) {
        noteSwallowed(e);
      }
    }
    cur = safeField(cur, 'cause');
  }
  return { codes, messages: messages.join(' ') };
}

// LA08-230: префиксы ERR_/UND_ERR_/CERT_ — с продолжением кода (ERR_NETWORK_CHANGED, UND_ERR_SOCKET), якорь $ их не отрезает.
const RETRYABLE_CODE =
  /^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH|EPROTO|SELF_SIGNED|DEPTH_ZERO|INVALID_CA|network|timeout|response-error|response-aborted|response-truncated|blockmap-fetch-failed|range-bad-response|ERR_.+|CERT_.+|UNABLE_TO_.+|UND_ERR_.+)$/;
// Ошибка ДО отправки запроса: соединение/TLS не установилось, сервер запрос не видел — повтор неидемпотентного POST безопасен.
const PRE_SEND_CODE =
  /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EPROTO|CERT_|UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO|INVALID_CA|ERR_CERT|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_PROXY|ERR_TUNNEL|ERR_SSL|ERR_BAD_SSL|ERR_INTERNET_DISCONNECTED|UND_ERR_CONNECT_TIMEOUT)/;

function isPreSendError(err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof safeField(err, 'statusCode') === 'number') return false;
  const { codes, messages } = errorParts(err);
  if (codes.some((c) => PRE_SEND_CODE.test(c))) return true;
  // LA07-230: код есть и он не pre-send (ECONNRESET) — фраза 'refused' в тексте не делает обрыв pre-send: POST мог уйти.
  if (codes.length) return false;
  return /certificate|self.signed|unable to verify|getaddrinfo|connection refused|proxy.*(failed|refused)|tunnel/i.test(
    messages,
  );
}

// Ошибка, при которой второй (системный) стек может помочь: сеть, DNS, TLS/сертификат, обрыв. HTTP-статус и ошибки содержимого — нет.
function isSystemRetryable(err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof safeField(err, 'statusCode') === 'number') return false;
  const errName = safeField(err, 'name');
  if (errName === 'AbortError' || errName === 'TimeoutError') {
    // Отмена/дедлайн вызывающего — не повод идти вторым стеком дольше.
    const code = safeField(err, 'code');
    return typeof code === 'string' && code === 'ETIMEDOUT';
  }
  const { codes, messages } = errorParts(err);
  if (codes.some((c) => RETRYABLE_CODE.test(c) || PRE_SEND_CODE.test(c))) return true;
  if (/too large|bad compressed|не JSON|не UTF-8|пустой ответ|too many redirects/i.test(messages)) {
    return false;
  }
  return /socket hang up|network|certificate|self.signed|unable to verify|getaddrinfo|timed? ?out|aborted|fetch failed/i.test(
    messages,
  );
}

// Наружу — без URL/ключей/токенов: сырая ошибка undici/Chromium может нести адрес с application_id или Authorization. Код/статус/Retry- After сохраняем (классификаторы main), текст — только безопасный.
function sanitizeNetError(err) {
  const raw = err && typeof err === 'object' ? err : new Error('network error');
  const { codes } = errorParts(raw);
  const rawName = safeField(raw, 'name');
  const rawMessage = safeField(raw, 'message');
  let message;
  try {
    message = String(rawMessage || 'network error');
  } catch (e) {
    noteSwallowed(e);
    message = 'network error';
  }
  const isTimeoutMsg =
    /^(?:system fetch )?timeout\b/i.test(message) ||
    codes.some((c) => /^(ETIMEDOUT|ERR_TIMED_OUT)$/.test(c)); // ПDH1849D16-ZGW01 таймаут системного стека — не отмена вызывающего
  if (rawName === 'TimeoutError' || isTimeoutMsg) message = 'timeout';
  else if (rawName === 'AbortError') message = 'aborted';
  else if (
    /https?:\/\/|bearer|authorization|api[_-]?key|access_token|application_id|token|secret|password|session|cookie|jwt|auth(?!or)|sig=|\bkey\s*[:=]|[A-Za-z0-9_-]{24,}/i.test(
      // KX25-230
      message,
    ) ||
    // LA09-230: IP, e-mail и локальные пути — тоже не наружу.
    /\b\d{1,3}(?:\.\d{1,3}){3}\b|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|[A-Za-z]:[\\/]|\\\\[^\s]+|\/(?:home|Users)\//.test(
      message,
    )
  ) {
    message = 'network error';
  }
  const e = new Error(message.slice(0, 200));
  if (message === 'timeout')
    e.name = 'TimeoutError'; // ПDH1849D16-ZGW01
  else if (rawName === 'AbortError') e.name = rawName;
  const code = codes.find((c) => /^[A-Za-z0-9_-]{1,64}$/.test(c));
  if (message === 'timeout')
    e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
  else if (code) e.code = code;
  // JD02-230: статус — целый 100..599, Retry-After — конечный >=0 с капом: NaN/Infinity/99999/-5000 вниз по потоку не едут.
  const statusCode = safeField(raw, 'statusCode');
  if (Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599)
    e.statusCode = statusCode;
  const retryAfterRawZEZ = safeField(raw, 'retryAfterMs');
  const retryAfterMs =
    typeof retryAfterRawZEZ === 'number' && Number.isFinite(retryAfterRawZEZ)
      ? retryAfterRawZEZ
      : typeof retryAfterRawZEZ === 'string' &&
          /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(retryAfterRawZEZ.trim())
        ? Number(retryAfterRawZEZ.trim())
        : null; /* ПDH1546D16-ZEZ02 строковый срок при санитизации не теряется */
  if (retryAfterMs != null && retryAfterMs >= 0)
    e.retryAfterMs = Math.min(retryAfterMs, 5 * 60 * 1000);
  const wg = safeField(raw, 'wgErrorMessage');
  if (typeof wg === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(wg)) e.wgErrorMessage = wg;
  return e;
}

// resolveProxy отдаёт строку вида 'DIRECT', 'PROXY host:port', 'SOCKS5 host:port; DIRECT' и т.п. Прокси задан, если первый вариант не DIRECT и строка не пустая.
function proxyConfigured(resolveResult) {
  if (typeof resolveResult !== 'string') return false;
  // KZ24-230: BOM срезаем, схема — только allowlist с хостом; мусор ('FOO bar', 'DIRECTX') — не прокси.
  const first = resolveResult
    .replace(/^\uFEFF/, '')
    .split(';')[0]
    .trim()
    .toUpperCase();
  return /^(PROXY|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+\S+/.test(first);
}

function httpError(status, retryAfterHeader) {
  const err = new Error('HTTP ' + status);
  err.statusCode = status;
  // DH1449-IT06: тот же строгий разбор, что primary: '1.5' и дата с
  // неверным днём недели — не пауза, а битый заголовок (null).
  err.retryAfterMs = parseRetryAfterMs(retryAfterHeader); // явный null при битом заголовке, как primary
  return err;
}

function depsOf(deps) {
  const d = deps && typeof deps === 'object' ? deps : {};
  const primary = safeField(d, 'primary');
  const systemFetch = safeField(d, 'systemFetch');
  const resolveProxy = safeField(d, 'resolveProxy');
  const rateGate = safeField(d, 'rateGate');
  const userAgent = safeField(d, 'userAgent');
  return {
    primary: typeof primary === 'function' ? primary : null,
    systemFetch: typeof systemFetch === 'function' ? systemFetch : null,
    resolveProxy: typeof resolveProxy === 'function' ? resolveProxy : null,
    rateGate: typeof rateGate === 'function' ? rateGate : null,
    // JD09-230: CRLF/управляющие в User-Agent — header injection.
    userAgent:
      typeof userAgent === 'string' && userAgent.replace(/[\p{Cc}\u007f]/gu, '').trim()
        ? userAgent
            .replace(/[\p{Cc}\u007f]/gu, '')
            .trim()
            .slice(0, 256)
        : 'BlitzStats',
    proxyCache: new Map(), // origin -> {at, configured}
  };
}

async function proxyFor(d, urlObj) {
  if (!d.resolveProxy) return false;
  // DH1449-IT02 + П26DN-SG06: PAC решает по полному URL, включая
  // query; ключ кэша — sha256 полного URL: query учитывается, но сам
  // query (там может быть ключ WG) в памяти кэша не хранится.
  const cacheKey = createHash('sha256').update(urlObj.toString()).digest('hex');
  const hit = d.proxyCache.get(cacheKey);
  const age = hit ? Date.now() - hit.at : -1;
  if (hit && age >= 0 && age < PROXY_CACHE_TTL_MS) return hit.configured; // AB07: откат часов не продлевает кэш
  let configured = false;
  let cacheable = true;
  try {
    // JD10-230: висящий resolveProxy не вешает запрос: таймаут
    // решения 200 мс -> primary; результат таймаута не кэшируем.
    const decision = Promise.resolve().then(() => d.resolveProxy(urlObj.toString()));
    decision.catch(noteSwallowed);
    const resolved = await Promise.race([
      decision,
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve(proxyFor.TIMEOUT), 1500); // AB06: медленный PAC не повод обходить прокси
        if (timer.unref) timer.unref();
      }),
    ]);
    // DH1449-IT01: неизвестность решения — не DIRECT: fail-closed системным стеком, как заданный прокси. Не кэшируем: следующий запрос переспросит PAC.
    if (resolved === proxyFor.TIMEOUT) return true;
    configured = proxyConfigured(resolved);
  } catch (e) {
    noteSwallowed(e);
    configured = true;
    cacheable = false;
  }
  if (cacheable && configured) d.proxyCache.set(cacheKey, { at: Date.now(), configured }); // П29QI29-QI08 DIRECT не кэшируем: появившийся прокси не обходится; кэш только PROXY (fail-closed)
  // KZ20-230: cap кэша origin'ов, FIFO-вытеснение старейших.
  while (d.proxyCache.size > 512) {
    d.proxyCache.delete(d.proxyCache.keys().next().value);
  }
  return configured;
}

proxyFor.TIMEOUT = Symbol('proxy-decision-timeout');
function headersToObject(headers) {
  const out = {};
  // KZ23-230: __proto__ — own property, не setter прототипа.
  const setHeader = (k, v) => {
    /* DH2006D16-ZHZ03 битое имя (CRLF/пробел/не-token) сбрасывается,
       а не валит весь запрос в настоящем стеке. */
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(k)) return;
    // JD09-230: CRLF в значении заголовка не едет в запрос.
    v = String(v).replace(/[\r\n]/g, '');
    // ПLR13-230: дубли заголовка в разном регистре — один заголовок: пустой дубль не затеняет непустой (idempotency-key), непустой заменяет прежний.
    const existing = Object.keys(out).find((ek) => ek.toLowerCase() === k.toLowerCase());
    if (existing !== undefined) {
      if (!String(v).trim()) return;
      if (existing !== k) delete out[existing];
    }
    if (k === '__proto__') {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else out[k] = v;
  };
  if (!headers) return out;
  // LA13-230: бросающий getter заголовка пропускается, а не валит
  // запрос сырым исключением.
  try {
    if (typeof headers.forEach === 'function' && !Array.isArray(headers)) {
      headers.forEach((v, k) => {
        try {
          setHeader(String(k), String(v));
        } catch (e) {
          noteSwallowed(e);
        }
      });
      return out;
    }
  } catch (e) {
    noteSwallowed(e);
    return out;
  }
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      try {
        if (Array.isArray(pair) && pair.length >= 2) setHeader(String(pair[0]), String(pair[1]));
      } catch (e) {
        noteSwallowed(e);
      }
    }
    return out;
  }
  if (typeof headers === 'object') {
    let keys = [];
    try {
      keys = Object.keys(headers);
    } catch (e) {
      noteSwallowed(e);
      return out;
    }
    for (const k of keys) {
      const v = safeField(headers, k);
      if (v == null) continue;
      try {
        setHeader(k, String(v));
      } catch (e) {
        noteSwallowed(e);
      }
    }
  }
  return out;
}

function headerValue(headers, name) {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headersToObject(headers))) {
    // ПLR13-230: пустой/пробельный дубль не затеняет настоящий ключ.
    if (k.toLowerCase() === lower && String(v).trim()) return String(v).trim();
  }
  return null;
}

// Повтор вторым стеком безопасен: безопасный метод, идемпотентный POST (ключ дедупа у приёмника) или pre-send ошибка. Отмена вызывающего (signal) повтор запрещает всегда.
function retryAllowed(err, method, headers, signal, allowStackTimeout) {
  if (signal?.aborted) return false;
  // LA10-230: таймаут системного стека при proxy-first — повод для primary (вызывающий не отменял: signal не aborted, метод-гейт ниже по-прежнему защищает неидемпотентный POST).
  const name = safeField(err, 'name');
  const stackTimeout = allowStackTimeout && (name === 'AbortError' || name === 'TimeoutError');
  if (!stackTimeout && !isSystemRetryable(err)) return false;
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  if (headerValue(headers, 'x-idempotency-key')) return true;
  return isPreSendError(err);
}

// Общая политика двух стеков. attemptPrimary/attemptSystem — попытки; HTTP-статус попытками возвращается/бросается со statusCode и сюда как retryable не попадает.
async function runWithPolicy(d, urlObj, ctx, attemptPrimary, attemptSystem) {
  if (!d.primary) throw new Error('primary fetch unavailable');
  // П23BF-FC09: общий дедлайн вызывающего покрывает решение о прокси и
  // попытки: медленный resolveProxy не даёт primary полный бюджет заново.
  // П25DF-RK01: дедлайн отменяет транспорт, а не только гонку вызывающего:
  // сигнал контроллера прокидывается в обе попытки, по истечении — abort(),
  // иначе системный POST/загрузка жили после отказа вызывающему.
  const deadlineCtrl =
    ctx.deadlineAt && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const deadlineSignal = deadlineCtrl ? deadlineCtrl.signal : null;
  const withDeadline = async (promise) => {
    if (!ctx.deadlineAt) return promise;
    const remain = ctx.deadlineAt - Date.now();
    if (remain <= 0) {
      if (deadlineCtrl) deadlineCtrl.abort();
      const e = new Error('system fetch timeout');
      e.name = 'TimeoutError';
      e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
      throw e;
    }
    let timer = null;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            if (deadlineCtrl) deadlineCtrl.abort();
            const e = new Error('system fetch timeout');
            e.name = 'TimeoutError';
            e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
            reject(e);
          }, remain);
          if (timer.unref) timer.unref();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  // JD06-230: ошибка primary-fallback санитизируется как любая
  // исходящая (кроме явного rawPrimaryError контракта fetchJson).
  const primaryOrSanitized = async () => {
    try {
      return await withDeadline(attemptPrimary(deadlineSignal));
    } catch (e) {
      throw ctx.rawPrimaryError ? e : sanitizeNetError(e);
    }
  };
  if (!d.systemFetch || urlObj.protocol !== 'https:' || ctx.signal?.aborted) {
    return primaryOrSanitized();
  }
  if (await withDeadline(proxyFor(d, urlObj))) {
    // П23BF-FC09 MAXC5 (A15): прокси задан системой — единая политика fail-closed. Прямой primary в обход обязательного прокси запрещён: он утекает мимо корпоративного контура и меняет
    // CA-стек (MITM/self-signed отказ системного пути нельзя «лечить» прямым соединением). Мёртвый прокси = честная ошибка, как у renderer и updater.
    try {
      return await withDeadline(attemptSystem(deadlineSignal));
    } catch (e) {
      throw sanitizeNetError(e);
    }
  }
  try {
    return await withDeadline(attemptPrimary(deadlineSignal));
  } catch (e) {
    if (ctx.deadlineAt && Date.now() >= ctx.deadlineAt)
      throw ctx.rawPrimaryError ? e : sanitizeNetError(e); // AB05: дедлайн вызывающего общий
    if (!retryAllowed(e, ctx.method, ctx.headers, ctx.signal)) throw sanitizeNetError(e);
    try {
      return await withDeadline(attemptSystem(deadlineSignal));
    } catch (e2) {
      // П26DN-SG01: системный стек дошёл до сервера и получил HTTP-
      // ответ (429 с Retry-After и кодом WG) — это честный вердикт
      // сервера, он важнее транспортной ошибки primary (DNS): иначе
      // классификатор видит «нет сети», пауза лимита не ставится и
      // автообновление продолжает бить в лимит WG.
      if (
        Number.isInteger(safeField(e2, 'statusCode')) &&
        safeField(e2, 'code') !== 'WG_RATE_LIMIT_LOCAL'
      )
        throw sanitizeNetError(
          e2,
        ); /* ПDH1546D16-ZEZ05 локальный отказ гейта без выполненного запроса — не вердикт сервера, primary важнее */
      noteSwallowed(e2);
      throw ctx.rawPrimaryError ? e : sanitizeNetError(e);
    }
  }
}

// LA04/LA30-230: тело, которое не читаем, отменяем — соединение не
// висит до таймаута. Ошибки отмены не маскируют исходный результат.
function cancelBody(res) {
  try {
    const body = res && typeof res === 'object' ? safeField(res, 'body') : null;
    if (body && typeof body.cancel === 'function') {
      const p = body.cancel();
      if (p && typeof p.catch === 'function') p.catch(noteSwallowed);
      return;
    }
    if (body && typeof body.getReader === 'function') {
      const reader = body.getReader();
      const p = reader.cancel();
      if (p && typeof p.catch === 'function') p.catch(noteSwallowed);
    }
  } catch (e) {
    noteSwallowed(e);
  }
}
async function readBodyBytes(res, maxBytes, onChunk) {
  // Chromium уже распаковал gzip/br; читаем потоком с капом, чтобы zip-бомба/бесконечный drip не копились в память. Фолбэк arrayBuffer/text — для тестовых фейков без body.getReader.
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    let emptyStreak = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        // JD23-230: бесконечный поток пустых чанков — кап: цикл
        // микрозадач иначе голодает таймеры и вешает запрос навсегда.
        if (!value || value.byteLength === 0 || value.length === 0) {
          if (++emptyStreak > 1000) throw new Error('too many empty chunks');
          continue;
        }
        emptyStreak = 0;
        if (value) {
          // LA11-230: ArrayBuffer/DataView-чанк — byteLength, а не
          // undefined length мимо капа.
          const chunk =
            value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : ArrayBuffer.isView(value)
                ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
                : typeof value === 'string'
                  ? Buffer.from(value, 'utf8')
                  : null;
          if (!chunk) throw new Error('bad chunk');
          total += chunk.byteLength;
          if (total > maxBytes) throw new Error('too large');
          if (onChunk) onChunk(chunk.byteLength);
          chunks.push(Buffer.from(chunk));
        }
      }
    } catch (e) {
      // LA12-230: любая ошибка чтения/onChunk/капа отменяет reader.
      try {
        reader.cancel().catch((_e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        });
      } catch (err) {
        noteSwallowed(err);
      }
      throw e;
    }
    return Buffer.concat(chunks);
  }
  const buf =
    typeof res.arrayBuffer === 'function'
      ? Buffer.from(await res.arrayBuffer())
      : Buffer.from(await res.text(), 'utf8');
  if (buf.length > maxBytes) throw new Error('too large');
  if (onChunk && buf.length) onChunk(buf.length);
  return buf;
}

/* DH2006D16-ZHZ02 хвостовая точка FQDN — тот же хост, как primary
   redirectTarget (IF11-230): origin-строки example.com. и
   example.com различаются, хост один. */
function sameOriginUrl(a, b) {
  const norm = (u) =>
    String(u.hostname || '')
      .toLowerCase()
      .replace(/\.$/, '');
  const port = (u) => u.port || (u.protocol === 'https:' ? '443' : '80');
  return a.protocol === b.protocol && norm(a) === norm(b) && port(a) === port(b);
}

function githubFamily(host) {
  return (
    host === 'github.com' ||
    host.endsWith('.github.com') ||
    host === 'githubusercontent.com' ||
    host.endsWith('.githubusercontent.com')
  );
}

function deltaRedirectAllowed(initial, next, allowedHosts) {
  if (next.protocol !== 'https:') return false;
  if (sameOriginUrl(next, initial)) return true; /* DH2006D16-ZHZ02 */
  const host = next.hostname.toLowerCase().replace(/\.$/, '');
  const first = initial.hostname.toLowerCase().replace(/\.$/, '');
  if (githubFamily(first) && githubFamily(host) && !next.port) return true;
  const extra = Array.isArray(allowedHosts) ? allowedHosts : [];
  return extra.some((h) => {
    if (typeof h !== 'string') return false;
    // LA17-230: хвостовая точка FQDN (cdn.example.com.) — тот же хост.
    const entry = h.trim().toLowerCase().replace(/\.$/, '');
    if (!entry || /[\s/?#@\\]/.test(entry)) return false;
    if (entry.startsWith('*.')) return host.endsWith(entry.slice(1)) && host !== entry.slice(2);
    const colon = entry.lastIndexOf(':');
    if (colon > 0 && /^\d+$/.test(entry.slice(colon + 1))) {
      const entryHost = entry.slice(0, colon).replace(/\.$/, '');
      return host === entryHost && (next.port || '443') === entry.slice(colon + 1);
    }
    return host === entry;
  });
}

function bodyReusable(body) {
  return (
    body == null ||
    typeof body === 'string' ||
    Buffer.isBuffer(body) ||
    // LA18-230: DataView и прочие TypedArray переиспользуемы на 307/308.
    ArrayBuffer.isView(body) ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams ||
    (typeof Blob !== 'undefined' && body instanceof Blob)
  );
}

// Системная попытка с ручными редиректами. follow: 'same-origin' (ключи не уходят чужому хосту), 'delta' (GitHub-семейство, как delta-net.js), 'none' (3xx возвращается вызывающему как
// статус).
async function systemRequest(d, urlObj, init, follow, allowedHosts) {
  // LA06-230: userinfo не едет в запрос и не следует за редиректом.
  let current = new URL(urlObj.toString());
  current.username = '';
  current.password = '';
  const initObj = init && typeof init === 'object' ? init : {};
  let method = String(safeField(initObj, 'method') || 'GET').toUpperCase();
  let body = safeField(initObj, 'body');
  const signal = safeField(initObj, 'signal');
  const headers = headersToObject(safeField(initObj, 'headers'));
  for (const k of Object.keys(headers)) {
    if (/^(content-length|host|connection)$/i.test(k)) delete headers[k];
  }
  if (!headerValue(headers, 'user-agent')) headers['User-Agent'] = d.userAgent;
  for (let depth = 0; ; depth++) {
    const res = await d.systemFetch(current.toString(), {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'manual',
      signal: signal,
    });
    const status = res && typeof res.status === 'number' ? res.status : 0;
    if (![301, 302, 303, 307, 308].includes(status) || follow === 'none') return res;
    const location =
      res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
    if (!location) return res;
    if (depth >= MAX_REDIRECTS) {
      cancelBody(res);
      throw new Error('too many redirects');
    } // AB15
    let next = null;
    try {
      next = new URL(location, current);
      next.username = '';
      next.password = '';
    } catch (e) {
      noteSwallowed(e);
      cancelBody(res);
      throw new Error('bad redirect');
    }
    const allowed =
      follow === 'delta'
        ? deltaRedirectAllowed(urlObj, next, allowedHosts)
        : next.protocol === 'https:' && sameOriginUrl(next, current); /* DH2006D16-ZHZ02 */
    // Чужой редирект не исполняем и не прячем: вызывающий видит сам
    // 3xx (как primary https.request / честный HTTP-статус).
    if (!allowed || !bodyReusable(body)) return res;
    // LA05-230: чувствительные заголовки не уходят на другой origin
    // (delta GitHub -> raw/CDN в том числе).
    if (!sameOriginUrl(next, current)) {
      /* DH2006D16-ZHZ02 */
      for (const k of Object.keys(headers)) {
        if (
          /^(authorization|proxy-authorization|cookie|x-api-key|api-key|x-auth-token|x-access-token)$/i.test(
            k,
          )
        )
          delete headers[k];
      }
    }
    // JD28-230: 303 меняет метод на GET, кроме HEAD (spec: HEAD остаётся HEAD).
    if (
      (status === 303 && method !== 'HEAD') ||
      ((status === 301 || status === 302) && method === 'POST')
    ) {
      method = 'GET';
      body = undefined;
      for (const k of Object.keys(headers)) {
        if (/^content-(type|length)$/i.test(k)) delete headers[k];
      }
    }
    // Тело редиректа не читаем: отменяем, чтобы не держать соединение.
    cancelBody(res);
    current = next;
  }
}

function parseHttpsUrl(url) {
  try {
    const parsedZJI = new URL(String(url));
    parsedZJI.username = ''; /* DH2159D16-ZJI02 пароль не живёт в ключе дедупа обёртки */
    parsedZJI.password = '';
    return parsedZJI;
  } catch (e) {
    noteSwallowed(e);
    return null;
  }
}

module.exports = {
  MAX_BODY_BYTES,
  POST_MAX_BODY_BYTES,
  noteSwallowed,
  isPreSendError,
  isSystemRetryable,
  sanitizeNetError,
  proxyConfigured,
  httpError,
  depsOf,
  headersToObject,
  runWithPolicy,
  readBodyBytes,
  cancelBody,
  systemRequest,
  parseHttpsUrl,
  sameOriginUrl /* DH2006D16-ZHZ02 */,
};
