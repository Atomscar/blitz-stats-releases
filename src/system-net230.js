// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// system-net230.js — 2.3.0 ПНЕИЗВ1-230: все main-сетевые пути за системным прокси/PAC/WPAD + Windows CA (Electron net.fetch, Chromium stack). Node https/undici системный прокси и CA из
// Windows store не видит — у пользователя за обязательным прокси или TLS-инспекцией антивируса приложение было «без сети» при живом браузере. Политика: прокси задан (resolveProxy не
// DIRECT) — системный путь единственный (MAXC5/A15 fail-closed: прямого fallback в обход обязательного прокси нет, мёртвый прокси — честная ошибка, как у renderer/updater); прокси нет
// — primary первый, повтор системным только безопасный (GET/HEAD, POST с X-Idempotency-Key, pre-send ошибка DNS/refused/ сертификат); HTTP-статус вторым стеком не ретраится; редиректы
// вручную same-origin (дельта — GitHub-семейство), ключ чужому хосту не уходит, ошибки без URL/ключей. Ядро — system-net-core230.js.
const {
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
  sameOriginUrl, /* DH2006D16-ZHZ02 */
} = require('./system-net-core230.js');
const { joinInflight, joinExtraInflight, joinLiveExtra } = require('./net-fetch-dedupe230.js'); // ПDH1149D16-ZCF03

// LA16-230: Infinity/NaN/мусор таймаута — дефолт, не deadline=Infinity в rateGate и не overflow AbortSignal.
function gateDeadlineZCF(deadlineAt) { const remain = deadlineAt - Date.now(); const reserve = Math.min(2000, Math.max(50, Math.floor(remain / 4))); return remain - reserve > 0 ? Date.now() + remain - reserve : null; } // ПDH1149D16-ZCF04 гейт с резервом на запрос, как primary waitRateGate
function localGateErrorZCF() { const e = new Error('HTTP 429: local rate gate queue'); e.code = 'WG_RATE_LIMIT_LOCAL'; e.statusCode = 429; e.retryAfterMs = 22000; return e; } // ПDH1149D16-ZCF04 бюджета гейта нет — честный локальный лимит, слот не сжигается
function canonPathZDK(u) { u.pathname = u.pathname.replace(/%([0-9A-Fa-f]{2})/g, (_m, hex) => { const ch = String.fromCharCode(parseInt(hex, 16)); return /[A-Za-z0-9._~-]/.test(ch) ? ch : '%' + hex.toUpperCase(); }); } /* DH1334D16-ZDK01 unreserved percent — тот же путь дедупа, как primary */
function timeoutOr(v, def) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, 2147483647) : def;
}
// П25DF-RK01: сигнал дедлайна runWithPolicy объединяется с сигналом
// вызывающего; без AbortSignal.any побеждает дедлайн (он и отменяет
// транспорт по истечении бюджета).
function combineSignals(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function' ? AbortSignal.any([a, b]) : a;
}
// П27FC-VU01: тело ошибки — бонус (код WG), статус и Retry-After уже
// известны из заголовков. Чтение тела ошибки ограничено бюджетом
// 750 мс, как primary (ПDH0254-TC06): slow-drip не прячет статус.
async function readErrorBody(res, maxBytes, deadlineAt) {
  const remain = deadlineAt ? deadlineAt - Date.now() : 750;
  const budget = Math.min(750, Math.max(1, remain));
  const body = res && typeof res === 'object' ? res.body : null;
  if (!body || typeof body.getReader !== 'function') {
    let timer = null;
    try {
      return await Promise.race([
        readBodyBytes(res, maxBytes).catch((e) => { if (e && e.message === 'too large' && typeof res.text === 'function') return res.text().then((t) => Buffer.from(String(t), 'utf8').subarray(0, maxBytes)); throw e; }), // П28OO28-OO04
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('error body budget')), budget);
          if (timer.unref) timer.unref();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      cancelBody(res);
    }
  }
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  let timedOut = false;
  let capped = false; // П28OO28-OO04: префикс до капа, не выброс целиком
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      const c = reader.cancel();
      if (c && typeof c.catch === 'function') c.catch(noteSwallowed);
    } catch (e) {
      noteSwallowed(e);
    }
  }, budget);
  if (timer.unref) timer.unref();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        const room = maxBytes - total;
        total += value.byteLength;
        if (room > 0) chunks.push(Buffer.from(value.subarray ? value.subarray(0, room) : value));
        if (total > maxBytes) { capped = true; break; }
      }
    }
  } finally {
    clearTimeout(timer);
    if (capped) { try { const c = reader.cancel(); if (c && c.catch) c.catch(noteSwallowed); } catch (e) { noteSwallowed(e); } }
    try { reader.releaseLock(); } catch (e) { noteSwallowed(e); }
  }
  if (timedOut && !capped) throw new Error('error body budget');
  return Buffer.concat(chunks);
}
function headerOf(res, name) {
  try { return typeof res?.headers?.get === 'function' ? res.headers.get(name) : null; } catch (e) { noteSwallowed(e); return null; }
}
// П28OO28-OO04/OO06: код WG из тела ошибки — BOM срезан, обрезанное капом тело даёт код из начала (как primary FQ16).
function wgCodeOf(text) {
  const clean = String(text || '').replace(/^\uFEFF+/, '');
  try {
    const parsed = JSON.parse(clean);
    const raw = typeof parsed?.error === 'string' ? parsed.error : parsed?.error && (parsed.error.message || parsed.error.code);
    const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    return /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : '';
  } catch (e) {
    noteSwallowed(e);
    const m = /^\s*\{\s*(?:"status"\s*:\s*"\s*error\s*"\s*,\s*)?"error"\s*:\s*(?:"\s*([A-Za-z][A-Za-z0-9_]{2,63})\s*"|\{\s*(?:"[A-Za-z_]+"\s*:\s*(?:\d+|"[^"]*")\s*,\s*)*"message"\s*:\s*"\s*([A-Za-z][A-Za-z0-9_]{2,63})\s*")/.exec(clean); // ПDH0126D16-TC04+ПDH1849D16-ZGW03
    return m ? (m[1] || m[2]).toUpperCase() : '';
  }
}

// Fetch-совместимая обёртка для лицензия/trial/отчёты/краш/аналитика/ диагностика/averages/repair: primary — globalThis.fetch.
function createSystemFetch(deps) {
  const d = depsOf(deps);
  return async function systemFetchMain(url, init) {
    const opts = init && typeof init === 'object' ? init : {};
    if (!d.primary) throw new Error('primary fetch unavailable');
    // JD08-230: GET/HEAD с body — TypeError как fetch spec, а не тихая отправка без body вторым стеком (false-green).
    const method = String(opts.method || 'GET').toUpperCase();
    if ((method === 'GET' || method === 'HEAD') && opts.body != null)
      throw new TypeError(method + ' requests cannot have a body');
    const urlObj = parseHttpsUrl(url);
    if (!urlObj) return d.primary(url, init); // битый URL честно отклонит primary
    const follow = opts.redirect === 'manual' || opts.redirect === 'error' ? 'none' : 'same-origin';
    // ПDH0346D16-UO02: primary-путь enforcing-ит ту же redirect-политику,
    // что системный: manual + ручной same-origin follow. Без этого DIRECT
    // следовал cross-origin 307/308 с телом (краш-дамп/аналитика/отчёт),
    // а за прокси тот же запрос честно отказал бы.
    const primaryUO02 = async () => {
      let currentUO02 = new URL(urlObj.toString());
      currentUO02.username = '';
      currentUO02.password = '';
      let methodUO02 = method;
      let bodyUO02 = opts.body;
      let headersUO02 = headersToObject(opts.headers); /* DH2006D16-ZHZ03 битое имя заголовка не валит primary-запрос */
      for (let depthUO02 = 0; ; depthUO02++) {
        const resUO02 = await d.primary(currentUO02.toString(), Object.assign({}, opts, {
          method: methodUO02,
          body: methodUO02 === 'GET' || methodUO02 === 'HEAD' ? undefined : bodyUO02,
          headers: headersUO02,
          redirect: 'manual',
        }));
        const statusUO02 = resUO02 && typeof resUO02.status === 'number' ? resUO02.status : 0;
        if (![301, 302, 303, 307, 308].includes(statusUO02) || follow === 'none') return resUO02;
        const locationUO02 = resUO02.headers && typeof resUO02.headers.get === 'function' ? resUO02.headers.get('location') : null;
        if (!locationUO02) return resUO02;
        if (depthUO02 >= 5) { cancelBody(resUO02); throw new Error('too many redirects'); }
        let nextUO02 = null;
        try { nextUO02 = new URL(locationUO02, currentUO02); nextUO02.username = ''; nextUO02.password = ''; }
        catch (e) { noteSwallowed(e); cancelBody(resUO02); throw new Error('bad redirect'); }
        const reusableUO02 = bodyUO02 == null || typeof bodyUO02 === 'string' || bodyUO02 instanceof URLSearchParams || (typeof Buffer !== 'undefined' && Buffer.isBuffer(bodyUO02)) || bodyUO02 instanceof Uint8Array || (typeof FormData !== 'undefined' && bodyUO02 instanceof FormData) || (typeof Blob !== 'undefined' && bodyUO02 instanceof Blob);
        if (nextUO02.protocol !== 'https:' || !sameOriginUrl(nextUO02, currentUO02) || !reusableUO02) return resUO02; /* DH2006D16-ZHZ02 хвостовая точка — тот же хост */
        if ((statusUO02 === 303 && methodUO02 !== 'HEAD') || ((statusUO02 === 301 || statusUO02 === 302) && methodUO02 === 'POST')) {
          methodUO02 = 'GET';
          bodyUO02 = undefined;
          try {
            const hUO02 = new Headers(headersUO02 || {});
            hUO02.delete('content-type'); hUO02.delete('content-length');
            headersUO02 = hUO02;
          } catch (e) { noteSwallowed(e); }
        }
        cancelBody(resUO02);
        currentUO02 = nextUO02;
      }
    };
    const res = await runWithPolicy(
      d,
      urlObj,
      { method: opts.method, headers: opts.headers, signal: opts.signal },
      primaryUO02,
      () => systemRequest(d, urlObj, opts, follow),
    );
    // JD07-230: redirect:'error' — 3xx бросает, а не возвращается.
    if (
      opts.redirect === 'error' &&
      res &&
      typeof res.status === 'number' &&
      res.status >= 300 &&
      res.status < 400
    ) {
      cancelBody(res);
      throw new TypeError('redirect refused (redirect: error)');
    }
    return res;
  };
}

// WG-статистика и канал/снапшоты: primary net-fetch.fetchJson (rate-gate внутри), системный путь — тот же JSON-контракт.
function createSystemFetchJson(deps) {
  const d = depsOf(deps);
  async function systemFetchJson(urlObj, timeoutMsRaw, externalSignal) {
    // DH1504-IZ06
    const timeoutMs = timeoutOr(timeoutMsRaw, 12000);
    const deadlineMs = Date.now() + timeoutMs; // DH2034-F4: гейт внутри бюджета
    const host = urlObj.hostname.toLowerCase().replace(/\.$/, '');
    const isWg = /^api\.(wotblitz|worldoftanks)\.(eu|com|asia|ru)$/.test(host);
    if (d.rateGate && isWg) {
      // AB04: не-WG не тратит слот WG-гейта Системный путь WG rate-gate не обходит: слот — до запроса.
      const gateAtZCF = gateDeadlineZCF(deadlineMs); if (gateAtZCF === null) throw localGateErrorZCF(); // ПDH1149D16-ZCF04
      const granted = await d.rateGate(gateAtZCF, externalSignal); // ПDH1149D16-ZCF04 дедлайн гейта с резервом
      if (granted === false && externalSignal && externalSignal.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; e.code = 'ABORT_ERR'; throw e; /* ПDH0126D16-TC01 */ } // П28OO28-OO02 отмена — не 429
      if (
        granted === false ||
        (granted && typeof granted === 'object' && (granted.pausedUntil > Date.now() || granted.queueRetryAfterMs > 0))
      ) {
        const e = new Error('HTTP 429: local rate gate queue');
        e.code = 'WG_RATE_LIMIT_LOCAL';
        e.statusCode = 429;
        e.retryAfterMs =
          granted && granted.pausedUntil
            ? Math.min(granted.pausedUntil - Date.now(), 300000)
            : granted && granted.queueRetryAfterMs > 0
              ? Math.min(granted.queueRetryAfterMs, 300000)
              : 22000; // DH1619-KF03 + дренаж полной очереди
        throw e;
      }
    }
    // DH2034-F4: бюджет общий (гейт+запрос): остаток после гейта и жёсткий дедлайн гонкой — зависший системный fetch не держит вызывающего дольше timeoutMs, даже если сигнал
    // проигнорирован.
    const remainMs = deadlineMs - Date.now();
    if (remainMs <= 0) {
      const e = new Error('system fetch timeout (rate gate ate the budget)');
      e.name = 'TimeoutError'; e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
      throw e;
    }
    // П23BF-FC08: дедлайн покрывает и чтение тела (успех и ошибка), не только получение ответа: drip-тело при игнорируемом сигнале не держит вызывающего дольше timeoutMs.
    const withDeadline = async (promise) => {
      const remain = deadlineMs - Date.now();
      if (remain <= 0) {
        const e = new Error('system fetch timeout');
        e.name = 'TimeoutError'; e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
        throw e;
      }
      let timer = null;
      try {
        return await Promise.race([
          promise,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              const e = new Error('system fetch timeout');
              e.name = 'TimeoutError'; e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
              reject(e);
            }, remain);
            if (timer.unref) timer.unref();
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    let deadlineTimer = null;
    const res = await Promise.race([
      systemRequest(
        d,
        urlObj,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal:
            externalSignal && typeof AbortSignal.any === 'function'
              ? AbortSignal.any([AbortSignal.timeout(Math.max(1, remainMs)), externalSignal])
              : AbortSignal.timeout(Math.max(1, remainMs)), // DH1504-IZ06
        },
        'same-origin',
      ),
      new Promise((_, reject) => {
        deadlineTimer = setTimeout(() => {
          const e = new Error('system fetch timeout');
          e.name = 'TimeoutError'; e.code = 'ETIMEDOUT'; // ПDH1849D16-ZGW01
          reject(e);
        }, remainMs);
        if (deadlineTimer.unref) deadlineTimer.unref();
      }),
    ]).finally(() => {
      if (deadlineTimer) clearTimeout(deadlineTimer);
    });
    const status = res && typeof res.status === 'number' ? res.status : 0;
    if ([301, 302, 303, 307, 308].includes(status)) {
      // LA30-230: 302 без Location — не «cross-origin», а битый редирект; тело в обоих случаях отменяем.
      const location = headerOf(res, 'location');
      cancelBody(res);
      throw new Error(location ? 'cross-origin redirect refused' : 'redirect without location');
    }
    if (!(status >= 200 && status < 300) || status === 206 || headerOf(res, 'content-range')) { // П28NE28-NE06 частичный ответ не полный
      const retryAfter = headerOf(res, 'retry-after');
      const err = httpError(status || 0, retryAfter);
      try {
        // AB03: код WG из тела ошибки не теряем
        const errBody = (await readErrorBody(res, 65536, deadlineMs)).toString('utf8'); // П27FC-VU01 бюджет 750 мс
        const code = wgCodeOf(errBody); // П25DG-RP01+П28OO28-OO04 нормализация и префикс обрезанного тела
        if (code) { err.wgErrorMessage = code; err.message = 'HTTP ' + status + ' ' + code; }
      } catch (e) {
        noteSwallowed(e);
        cancelBody(res);
      }
      throw err;
    }
    const ctype = String(headerOf(res, 'content-type') || '')
      .toLowerCase()
      .split(';')[0]
      .trim();
    if (status === 204 || ctype === 'text/html' || ctype === 'application/xhtml+xml') {
      // Captive portal / логин прокси: честная ошибка, не мусор в JSON.
      cancelBody(res);
      throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.');
    }
    let body;
    try {
      body = new TextDecoder('utf-8', { fatal: true }).decode(
        await withDeadline(readBodyBytes(res, MAX_BODY_BYTES)), // П23BF-FC08
      );
    } catch (e) {
      if (e && e.message === 'too large') throw e;
      if (e && e.name === 'AbortError') {
        cancelBody(res);
        throw e;
      }
      throw new Error('ответ не UTF-8 (битая кодировка)');
    } // AB08
    const clean = body.replace(/^\uFEFF+/, '');
    if (!clean.trim() || clean.trimStart().startsWith('<')) {
      throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.');
    }
    return clean;
  }
  async function fetchJsonWithSystemFallbackInner(url, timeoutMs, signal) {
    // DH1504-IZ06
    const urlObj = parseHttpsUrl(url);
    if (!urlObj) {
      if (!d.primary) throw new Error('primary fetch unavailable');
      return d.primary(url, timeoutMs, signal);
    }
    const normalizedTimeout = timeoutOr(timeoutMs, 12000);
    const deadlineAt = Date.now() + normalizedTimeout;
    return runWithPolicy(
      d,
      urlObj,
      { method: 'GET', headers: null, signal: signal || null, rawPrimaryError: true, deadlineAt },
      (deadlineSignal) =>
        d.primary(url, Math.max(1, deadlineAt - Date.now()), combineSignals(deadlineSignal, signal)), // П23BF-FC09: primary получает остаток бюджета после решения о прокси
      (deadlineSignal) =>
        systemFetchJson(
          urlObj,
          Math.max(1, deadlineAt - Date.now()),
          combineSignals(deadlineSignal, signal),
        ),
    );
  }
  // П26DO-SK03: коалесценция одинаковых GET на уровне обёртки двух
  // стеков: дедуп primary не спасал системный fallback — два
  // одинаковых запроса уходили системным стеком дважды и тратили
  // два слота гейта. Участники с refcount (joinInflight): транспорт
  // отменяется только после ухода последнего.
  const inflightWrapperGet = new Map(); const inflightWrapperGetExtra = new Map();
  return async function fetchJsonWithSystemFallback(url, timeoutMs, signal) {
    const urlObj = parseHttpsUrl(url);
    if (!urlObj) return fetchJsonWithSystemFallbackInner(url, timeoutMs, signal);
    const sortedParams = [...urlObj.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    urlObj.search = '';
    for (const [k, v] of sortedParams) urlObj.searchParams.append(k, v);
    urlObj.hash = '';
    urlObj.hostname = urlObj.hostname.replace(/\.$/, ''); canonPathZDK(urlObj); /* DH1334D16-ZDK01 */ // П29RR29-RR03 хвостовая точка — тот же хост дедупа GET
    const key = urlObj.toString();
    const timeout = timeoutOr(timeoutMs, 12000);
    if (signal && signal.aborted) {
      const e = new Error('aborted');
      e.name = 'AbortError';
      e.code = 'ABORT_ERR'; // ПDH0126D16-TC01
      throw e;
    }
    const entry = inflightWrapperGet.get(key);
    if (!entry || entry.dead) { const liveExtraZCF = joinLiveExtra(inflightWrapperGetExtra, key, timeout, signal); if (liveExtraZCF) return liveExtraZCF; } // ПDH1149D16-ZCF03
    if (entry && !entry.dead) {
      if (Date.now() + timeout > entry.deadlineAt + 50)
        return joinExtraInflight(inflightWrapperGetExtra, key, timeout, signal, (sig) => fetchJsonWithSystemFallbackInner(url, timeoutMs, sig));
      return joinInflight(entry, timeout, signal);
    }
    const controller = new AbortController();
    const promise = fetchJsonWithSystemFallbackInner(url, timeoutMs, controller.signal);
    const fresh = {
      promise,
      deadlineAt: Date.now() + timeout,
      controller,
      participants: 0,
      settled: false,
    };
    fresh.onDead = () => {
      if (inflightWrapperGet.get(key) === fresh) inflightWrapperGet.delete(key);
    };
    inflightWrapperGet.set(key, fresh);
    const cleanup = () => {
      fresh.settled = true;
      if (inflightWrapperGet.get(key) === fresh) inflightWrapperGet.delete(key);
    };
    promise.then(cleanup, cleanup);
    return joinInflight(fresh, timeout, signal);
  };
}

// AI-шлюз и провайдеры: primary — https.request postJson из main ({status, body}, без редиректов, кап 1 МБ). Системный путь тот же контракт; http (Ollama localhost, тестовые стабы) —
// только primary.
function createSystemPostJson(deps) {
  const d = depsOf(deps);
  return async function postJsonWithSystemFallback(url, obj, headers, timeoutMs) {
    const urlObj = parseHttpsUrl(url);
    if (urlObj?.protocol !== 'https:' || !d.systemFetch) {
      // JD24-230: нет primary — читаемая ошибка, не TypeError.
      if (!d.primary) throw new Error('primary fetch unavailable');
      return d.primary(url, obj, headers, timeoutMs);
    }
    // LA14-230: stringify лениво внутри системной попытки — circular объект не бросает до primary при DIRECT. LA15: undefined — пустой JSON-объект, не пустое тело с Content-Type json.
    let data = null;
    const bodyData = () => {
      if (data == null) data = JSON.stringify(obj) ?? '{}';
      return data;
    };
    const hdrs = Object.assign({ 'Content-Type': 'application/json' }, headersToObject(headers));
    const deadlineAt = Date.now() + timeoutOr(timeoutMs, 60000); // DH1449-IT04: дедлайн покрывает и тело
    return runWithPolicy(
      d,
      urlObj,
      { method: 'POST', headers: hdrs, signal: null, deadlineAt },
      () => d.primary(url, obj, headers, Math.max(1, deadlineAt - Date.now())),
      async (deadlineSignal) => {
        const res = await systemRequest(
          d,
          urlObj,
          {
            method: 'POST',
            headers: hdrs,
            body: bodyData(),
            // П25DF-RK01: остаток общего дедлайна, не полный timeoutMs заново.
            signal: combineSignals(
              deadlineSignal,
              AbortSignal.timeout(Math.max(1, deadlineAt - Date.now())),
            ),
          },
          'none',
        );
        const body = (await readBodyBytes(res, POST_MAX_BODY_BYTES)).toString('utf8');
        return {
          status: res && typeof res.status === 'number' ? res.status : 0,
          body,
          retryAfter:
            res && res.headers && typeof res.headers.get === 'function'
              ? res.headers.get('retry-after')
              : null,
        }; // П24BL-NJ07
      },
    );
  };
}

// Валидация формы — та же, что в net-fetch.postForm: системный путь не должен отправлять то, что primary отклонил бы до запроса.
function buildFormBody(params) {
  const proto = params && typeof params === 'object' ? Object.getPrototypeOf(params) : null;
  if (
    !params ||
    typeof params !== 'object' ||
    Array.isArray(params) ||
    (proto !== Object.prototype && proto !== null)
  ) {
    throw new Error('postForm params must be an object');
  }
  // П29RR29-RR06 паритет primary: enumerable Symbol-ключ не теряется молча.
  try { if (Object.getOwnPropertySymbols(params).some((k) => Object.prototype.propertyIsEnumerable.call(params, k))) throw new Error('postForm param name is invalid'); } catch (e) { if (e && e.message === 'postForm param name is invalid') throw e; throw new Error('postForm params are invalid'); }
  let keys;
  try {
    keys = Object.keys(params);
  } catch (e) {
    noteSwallowed(e);
    throw new Error('postForm params are invalid');
  }
  const form = new URLSearchParams();
  let approxBytes = 0; // KZ21-230: ранний стоп на cap, не скан всех полей
  for (const key of keys) {
    let value;
    try {
      value = params[key];
    } catch (e) {
      noteSwallowed(e);
      throw new Error('postForm params are invalid');
    }
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в ключе запрещены намеренно
    if (!key || /[\s\u0000-\u001f\u007f]/.test(key)) {
      throw new Error('postForm param name is invalid');
    }
    // ПLR12-230: имя секрета регистронезависимо ('Application_Id' — тот же секрет, пустой/битый не отправляется).
    const secretKey = key.toLowerCase();
    const secret = secretKey === 'application_id' || secretKey === 'access_token';
    if (secret && form.has(secretKey)) {
      throw new Error('postForm param "' + secretKey + '" is duplicated');
    }
    if (value == null && secret) throw new Error('postForm param "' + key + '" is empty');
    if (value == null) continue;
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      throw new Error('postForm param "' + key + '" must be a string');
    }
    if (secret && typeof value !== 'string') {
      throw new Error('postForm param "' + key + '" must be a string');
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error('postForm param "' + key + '" must be a finite number');
    }
    const text = String(value);
    if (
      secret &&
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Cc в секрете запрещены намеренно
      (!text.trim() || /\s/.test(text.trim()) || /[\u0000-\u001f\u007f-\u009f]/.test(text))
    ) {
      throw new Error('postForm param "' + key + '" is empty');
    }
    let encLenRR; try { encLenRR = encodeURIComponent(text).length + encodeURIComponent(key).length; } catch (_e) { throw new Error('postForm param "' + key + '" is invalid'); } // П29RR29-RR06 lone surrogate — честная ошибка формы, не сырой URIError
    approxBytes += encLenRR + 2;
    if (approxBytes > 64 * 1024) throw new Error('postForm body too large');
    form.append(secret ? secretKey : key, secret ? text.trim() : text);
  }
  const data = form.toString();
  if (!data) throw new Error('postForm params must not be empty');
  if (Buffer.byteLength(data) > 64 * 1024) throw new Error('postForm body too large');
  return data;
}

// WG auth prolongate/logout: primary net-fetch.postForm (rate-gate, редиректы не следуем, 3xx — HTTP-ошибка, токен не уезжает дальше).
function createSystemPostForm(deps) {
  const d = depsOf(deps);
  async function postFormWithSystemFallbackInner(url, params, timeoutMs, externalSignal) {
    const urlObj = parseHttpsUrl(url);
    if (urlObj?.protocol !== 'https:' || !d.systemFetch) {
      if (!d.primary) throw new Error('primary fetch unavailable');
      return d.primary(url, params, timeoutMs, externalSignal); /* ПDH1546D16-ZEZ03 */
    }
    const data = buildFormBody(params);
    const deadlineAt = Date.now() + timeoutOr(timeoutMs, 12000); // DH1449-IT04
    return runWithPolicy(
      d,
      urlObj,
      { method: 'POST', headers: null, signal: externalSignal || null, deadlineAt }, /* ПDH1546D16-ZEZ03 */
      (deadlineSignal) => d.primary(url, params, Math.max(1, deadlineAt - Date.now()), combineSignals(deadlineSignal, externalSignal)), /* ПDH1546D16-ZEZ03 */
      async (deadlineSignal) => {
        if (d.rateGate) {
          const gateAtZCF = gateDeadlineZCF(deadlineAt); if (gateAtZCF === null) throw localGateErrorZCF(); // ПDH1149D16-ZCF04
          const granted = await d.rateGate(gateAtZCF, combineSignals(deadlineSignal, externalSignal)); // ПDH1149D16-ZCF04 дедлайн гейта с резервом
          if (granted === false && externalSignal && externalSignal.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; e.code = 'ABORT_ERR'; throw e; /* ПDH0126D16-TC01 */ } // П28OO28-OO02 классом
          if (
            granted === false ||
            (granted && typeof granted === 'object' && (granted.pausedUntil > Date.now() || granted.queueRetryAfterMs > 0))
          ) {
            const e = new Error('HTTP 429: local rate gate queue');
            e.code = 'WG_RATE_LIMIT_LOCAL';
            e.statusCode = 429;
            e.retryAfterMs =
              granted && granted.pausedUntil
                ? Math.min(granted.pausedUntil - Date.now(), 300000)
                : granted && granted.queueRetryAfterMs > 0
                  ? Math.min(granted.queueRetryAfterMs, 300000)
                  : 22000; // DH1619-KF03 + дренаж полной очереди
            throw e;
          }
        }
        const res = await systemRequest(
          d,
          urlObj,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: data,
            signal: combineSignals(
              combineSignals(deadlineSignal, externalSignal),
              AbortSignal.timeout(Math.max(1, deadlineAt - Date.now())),
            ), // DH1619-KF06: сигнал — остаток дедлайна, поздний POST после отказа вызывающему не уходит
          },
          'none',
        );
        const status = res && typeof res.status === 'number' ? res.status : 0;
        // П27FC-VU01: статус проверяется до тела; тело ошибки читается
        // с бюджетом 750 мс, drip не превращает 429 в abort.
        if (!(status >= 200 && status < 300) || status === 206 || headerOf(res, 'content-range')) { // П28NE28-NE06
          let body = '';
          try {
            body = (await readErrorBody(res, POST_MAX_BODY_BYTES, deadlineAt)).toString('utf8');
          } catch (eBody) {
            noteSwallowed(eBody);
          }
          const retryAfter =
            res.headers && typeof res.headers.get === 'function'
              ? res.headers.get('retry-after')
              : null;
          const e = httpError(status || 0, retryAfter);
          const code = wgCodeOf(body); // П25DG-RP01+П28OO28-OO06 BOM и префикс обрезанного тела
          if (code) { e.message = 'HTTP ' + status + ' ' + code; e.wgErrorMessage = code; }
          throw e;
        }
        const ctype = String(headerOf(res, 'content-type') || '').toLowerCase().split(';')[0].trim();
        if (status === 204 || ctype === 'text/html' || ctype === 'application/xhtml+xml') { cancelBody(res); throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'); } // П28OO28-OO06 паритет primary
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(await readBodyBytes(res, POST_MAX_BODY_BYTES)); } catch (e) { if (e && e.message === 'too large') throw e; throw new Error('API вернуло непонятный ответ (не UTF-8) — попробуйте ещё раз.'); }
        const clean = text.replace(/^\uFEFF+/, '');
        if (!clean.trim() || clean.trimStart().startsWith('<')) throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.');
        return clean;
      },
    );
  }
  // П26DO-SK03: одинаковые POST (prolongate/logout) коалесцируются и
  // на уровне обёртки: primary-коалесценция не спасала системный
  // fallback от двойной неидемпотентной операции. Ключ — URL и
  // нормализованное тело формы (порядок параметров не делит ключ).
  const inflightWrapperPost = new Map(); const inflightWrapperPostExtra = new Map();
  return async function postFormWithSystemFallback(url, params, timeoutMs, signal) { /* ПDH1546D16-ZEZ03 */
    const urlObj = parseHttpsUrl(url);
    if (urlObj?.protocol !== 'https:' || !d.systemFetch)
      return postFormWithSystemFallbackInner(url, params, timeoutMs, signal || null); /* ПDH1546D16-ZEZ03 */
    const data = buildFormBody(params); // валидация до коалесценции
    const sortedForm = [...new URLSearchParams(data).entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const sortedQuery = [...urlObj.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0])); // П28OO28-OO01 query как GET/primary
    urlObj.search = '';
    for (const [k, v] of sortedQuery) urlObj.searchParams.append(k, v);
    urlObj.hash = '';
    urlObj.hostname = urlObj.hostname.replace(/\.$/, ''); canonPathZDK(urlObj); /* DH1334D16-ZDK01 POST тот же класс */ // П29RR29-RR03 хвостовая точка — тот же хост дедупа POST
    const key = urlObj.toString() + '\n' + new URLSearchParams(sortedForm).toString();
    const timeout = timeoutOr(timeoutMs, 12000);
    const entry = inflightWrapperPost.get(key);
    if (signal && signal.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; e.code = 'ABORT_ERR'; throw e; } /* ПDH1546D16-ZEZ03 */
    if (!entry || entry.dead) { const liveExtraZCF = joinLiveExtra(inflightWrapperPostExtra, key, timeout, signal); if (liveExtraZCF) return liveExtraZCF; } // ПDH1149D16-ZCF03
    if (entry && !entry.dead) {
      if (Date.now() + timeout > entry.deadlineAt + 50)
        return joinExtraInflight(inflightWrapperPostExtra, key, timeout, signal, (sig) => postFormWithSystemFallbackInner(url, params, timeoutMs, sig));
      return joinInflight(entry, timeout, signal); /* ПDH1546D16-ZEZ03 */
    }
    const controller = new AbortController();
    const promise = postFormWithSystemFallbackInner(url, params, timeoutMs, controller.signal);
    const fresh = {
      promise,
      deadlineAt: Date.now() + timeout,
      controller,
      participants: 0,
      settled: false,
    };
    fresh.onDead = () => {
      if (inflightWrapperPost.get(key) === fresh) inflightWrapperPost.delete(key);
    };
    inflightWrapperPost.set(key, fresh);
    const cleanup = () => {
      fresh.settled = true;
      if (inflightWrapperPost.get(key) === fresh) inflightWrapperPost.delete(key);
    };
    promise.then(cleanup, cleanup);
    return joinInflight(fresh, timeout, signal); /* ПDH1546D16-ZEZ03 */
  };
}

function parseContentRange(res) {
  const range = String(headerOf(res, 'content-range') || '');
  const star = range.match(/^bytes\s+\*\/(\d+)$/i);
  if (star) {
    const total = Number(star[1]);
    return {
      total: Number.isSafeInteger(total) ? total : null,
      contentRange: null,
    };
  }
  const m = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!m) return { total: null, contentRange: null };
  const start = Number(m[1]);
  const end = Number(m[2]);
  const total = m[3] !== '*' ? Number(m[3]) : null;
  const valid =
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start <= end &&
    (m[3] === '*' || (Number.isSafeInteger(total) && end < total));
  // Несогласованный Content-Range: total — не факт.
  return { total: valid ? total : null, contentRange: valid ? { start, end } : null };
}

function codedError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// OTA-дельта: primary delta-net.defaultFetchBuffer, системный путь — тот же контракт {status, buffer, total, contentRange}, Range и GitHub-редиректы сохраняются, кап/onChunk/сигнал —
// как в primary.
function createSystemFetchBuffer(deps) {
  const d = depsOf(deps);
  return async function fetchBufferWithSystemFallback(url, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const urlObj = parseHttpsUrl(url);
    if (urlObj?.protocol !== 'https:' || !d.systemFetch) {
      if (!d.primary) throw new Error('primary fetch unavailable');
      return d.primary(url, opts);
    }
    const rangeStart = o.rangeStart;
    const rangeEnd = o.rangeEnd;
    const hasRange = rangeStart != null || rangeEnd != null;
    if (
      hasRange &&
      (!Number.isSafeInteger(rangeStart) ||
        !Number.isSafeInteger(rangeEnd) ||
        rangeStart < 0 ||
        rangeEnd < rangeStart)
    ) {
      throw codedError('bad-range', 'некорректный диапазон Range');
    }
    const maxBytes = o.maxBytes == null ? 64 * 1024 * 1024 : o.maxBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
      throw codedError('bad-option', 'maxBytes должен быть неотрицательным целым');
    }
    if (o.onChunk != null && typeof o.onChunk !== 'function') {
      throw codedError('bad-option', 'onChunk должен быть функцией');
    }
    if (o.signal?.aborted) throw codedError('aborted', 'загрузка отменена');
    const bufferTimeoutMs =
      typeof o.timeoutMs === 'number' && Number.isFinite(o.timeoutMs) && o.timeoutMs > 0
        ? Math.min(o.timeoutMs, 2147483647)
        : 180000;
    const deadlineAt = Date.now() + bufferTimeoutMs; // DH1449-IT04: drip-тело умирает по timeoutMs
    return runWithPolicy(
      d,
      urlObj,
      { method: 'GET', headers: null, signal: o.signal || null, deadlineAt },
      (deadlineSignal) =>
        d.primary(
          url,
          Object.assign({}, o, {
            timeoutMs: Math.max(1, deadlineAt - Date.now()),
            signal: combineSignals(deadlineSignal, o.signal || null),
          }),
        ),
      async (deadlineSignal) => {
        const ctrl = new AbortController();
        // П25DF-RK01: таймер по остатку дедлайна, не полный timeoutMs заново;
        // onChunk после отказа вызывающему не дёргается.
        const timer = setTimeout(() => ctrl.abort(), Math.max(1, deadlineAt - Date.now()));
        if (timer.unref) timer.unref();
        const onAbort = () => ctrl.abort();
        try {
          if (o.signal && typeof o.signal.addEventListener === 'function') {
            o.signal.addEventListener('abort', onAbort, { once: true });
          }
          if (deadlineSignal && typeof deadlineSignal.addEventListener === 'function') {
            deadlineSignal.addEventListener('abort', onAbort, { once: true });
          }
          const headers = { 'User-Agent': 'BlitzStats-Delta', Accept: '*/*' };
          if (hasRange) headers.Range = 'bytes=' + rangeStart + '-' + rangeEnd;
          const res = await systemRequest(
            d,
            urlObj,
            { method: 'GET', headers, signal: ctrl.signal },
            'delta',
            o.allowedRedirectHosts,
          );
          const status = res && typeof res.status === 'number' ? res.status : 0;
          const expected = hasRange ? 206 : 200;
          const parsed = parseContentRange(res);
          if (status !== expected) {
            // LA04-230: тело ошибочного статуса не читаем и отменяем.
            cancelBody(res);
            return { status, buffer: Buffer.alloc(0), ...parsed };
          }
          // LA01-230: 206 с чужим Content-Range — не запрошенный срез: пустой буфер с фактическим диапазоном, вызывающий (delta fetchRange) классифицирует как range-bad-response.
          if (
            hasRange &&
            (!parsed.contentRange ||
              parsed.contentRange.start !== rangeStart ||
              parsed.contentRange.end !== rangeEnd)
          ) {
            cancelBody(res);
            return { status, buffer: Buffer.alloc(0), ...parsed };
          }
          const encoding = String(headerOf(res, 'content-encoding') || '').toLowerCase();
          if (hasRange && encoding && encoding !== 'identity') {
            cancelBody(res);
            throw codedError('content-encoding', 'Range-ответ с Content-Encoding');
          }
          const declaredRaw = headerOf(res, 'content-length');
          const declared = declaredRaw == null ? NaN : Number(declaredRaw);
          if (Number.isFinite(declared) && declared > maxBytes) {
            cancelBody(res);
            throw codedError('response-too-large', 'ответ больше лимита ' + maxBytes);
          }
          const buffer = await readBodyBytes(res, maxBytes, o.onChunk || null).catch((e) => {
            if (e && e.message === 'too large') {
              throw codedError('response-too-large', 'ответ больше лимита ' + maxBytes);
            }
            throw e;
          });
          // LA02/LA03-230: короткое тело при заявленном диапазоне или Content-Length — обрезанный ответ, не полный файл/срез.
          if (hasRange && buffer.length !== rangeEnd - rangeStart + 1) {
            throw codedError(
              'range-bad-response',
              'Range-ответ короче/длиннее запрошенного диапазона',
            );
          }
          if (Number.isSafeInteger(declared) && declared >= 0 && buffer.length !== declared) {
            throw codedError('response-truncated', 'ответ короче Content-Length');
          }
          return { status, buffer, ...parsed };
        } finally {
          clearTimeout(timer);
          try {
            if (o.signal && typeof o.signal.removeEventListener === 'function') {
              o.signal.removeEventListener('abort', onAbort);
            }
            // ПDH0346D16-UO05: снимаются оба слушателя, deadlineSignal тоже.
            if (deadlineSignal && typeof deadlineSignal.removeEventListener === 'function') {
              deadlineSignal.removeEventListener('abort', onAbort);
            }
          } catch (e) {
            noteSwallowed(e);
          }
        }
      },
    );
  };
}

module.exports = {
  readBodyBytes,
  createSystemFetch,
  createSystemFetchJson,
  createSystemPostJson,
  createSystemPostForm,
  createSystemFetchBuffer,
  isSystemRetryable,
  isPreSendError,
  proxyConfigured,
  sanitizeNetError,
};
