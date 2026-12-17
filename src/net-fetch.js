// net-fetch.js — HTTP GET/POST для Wargaming API. Чистый модуль без Electron: http/https и rate-gate инжектятся из main.js. Инварианты: общий дедлайн timeoutMs на гейт+все хопы
// (settled-guard, ровно одно завершение), редиректы только same-origin (≤5, без downgrade — ключ не уходит чужому хосту), Retry-After с потолком 5 мин, gzip/deflate/br с капом
// распакованного тела в байтах (zip-бомба обрывается на лимите), postForm через тот же rateGate, пустые/нестроковые application_id/access_token — отказ до запроса, ошибки без
// URL/ключа/заголовков (видны в UI).
const {
  MAX_REDIRECTS,
  RETRY_AFTER_CAP_MS,
  FETCH_MAX_BODY_BYTES,
  POST_MAX_BODY_BYTES,
  COMPRESSED_SLACK_BYTES,
  timeoutError,
  localRateLimitError,
  abortedError,
  bodyAbortedError,
  parseRetryAfterMs,
  httpError,
  parseHttpUrl,
  redirectTarget,
  decodersFor,
  keepAliveAgent,
  sanitizeGateError,
  sanitizeTransportError,
  deadlineFor,
  humanizeNetError,
} = require('./net-fetch-helpers.js');
const { joinInflight, joinExtraInflight, joinLiveExtra } = require('./net-fetch-dedupe230.js'); // ПDH1149D16-ZCF03

// deps: { http, https, userAgent, rateGate(url, gateDeadlineAt)->Promise, isRateLimited(url)->bool }
function createNetFetch(deps) {
  // JP06-230: бросающий getter deps — общая ошибка без секрета.
  let d;
  try {
    const src = deps || {};
    d = {
      http: src.http,
      https: src.https,
      userAgent: src.userAgent,
      rateGate: src.rateGate,
      isRateLimited: src.isRateLimited,
    };
  } catch (_e) {
    throw new Error('invalid net fetch deps');
  }
  const httpLib = d.http || require('node:http');
  const httpsLib = d.https || require('node:https');
  const userAgent = d.userAgent || 'BlitzStats';
  // IF19-230: CRLF/контроль в UA — отказ при создании, а не сырой ERR_INVALID_CHAR на каждом запросе (и не header injection).
  if (
    typeof userAgent !== 'string' ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: контроль в UA запрещён намеренно
    /[\u0000-\u001f\u007f]/.test(userAgent)
  ) {
    throw new Error('invalid userAgent');
  }
  const httpAgent = keepAliveAgent(httpLib);
  const httpsAgent = keepAliveAgent(httpsLib);
  const rateGate = typeof d.rateGate === 'function' ? d.rateGate : null;
  const isRateLimited = typeof d.isRateLimited === 'function' ? d.isRateLimited : () => false;

  // Ожидание гейта внутри общего дедлайна: гейт может занять остаток минус резерв на сам запрос (четверть остатка, 50 мс..2 с). Если очередь глубже бюджета — честный локальный
  // rate-limit (ПЛИМ230), а не отправка без слота: обход под нагрузкой давал шторм настоящих 429 от WG. timeoutMs, обещанный вызывающему, не нарушается никогда. Гейту передаётся его
  // дедлайн: просроченная очередь не резервирует слот задним числом и не задерживает чужие запросы.
  async function waitRateGate(url, deadlineAt, signal) {
    // П26DO-SK01: отмена во время ожидания гейта прерывает ожидание
    // до резерва слота; гейт получает сигнал третьим аргументом и
    // в токене дедлайна (обёртки вида (u, deadline) его не теряют).
    if (signal && signal.aborted) throw abortedError();
    if (!rateGate) return;
    let limited;
    try {
      // IF08-230: async-предикат дожидаемся (Promise<false> — не гейт), но внутри общего дедлайна.
      let predTimer = null;
      let onPredAbort = null;
      try {
        const racers = [
          (async () => isRateLimited(url))(),
          new Promise((_resolve, reject) => {
            predTimer = setTimeout(
              () => reject(timeoutError()),
              Math.max(1, deadlineAt - Date.now()),
            );
          }),
        ];
        // DH1404D16-ZDU02: отмена во время предиката прерывает ожидание
        // и не зовёт гейт — слот отменённого запроса не сжигается.
        if (signal && typeof signal.addEventListener === 'function')
          racers.push(
            new Promise((_resolve, reject) => {
              onPredAbort = () => reject(abortedError());
              signal.addEventListener('abort', onPredAbort, { once: true });
            }),
          );
        limited = await Promise.race(racers);
      } finally {
        if (predTimer) clearTimeout(predTimer);
        if (onPredAbort && signal && typeof signal.removeEventListener === 'function')
          signal.removeEventListener('abort', onPredAbort);
      }
      if (signal && signal.aborted) throw abortedError(); // DH1404D16-ZDU02
    } catch (e) {
      // JP01-230: фейковый timeout с секретом в detail — не наш: наш timeout чист, грязный заменяем чистым timeout.
      if (e && e.code === 'ETIMEDOUT' && e.message === 'timeout')
        throw sanitizeGateError(e) === e ? e : timeoutError();
      throw sanitizeGateError(e);
    }
    if (!limited) return;
    const remaining = deadlineAt - Date.now();
    if (remaining <= 0) throw timeoutError();
    const reserve = Math.min(2000, Math.max(50, Math.floor(remaining / 4)));
    const budget = remaining - reserve;
    // ПЛИМ230: слот не достался — запрос НЕ уходит без слота. Раньше глубокая очередь гейта превращалась в обход лимита: под нагрузкой десятки запросов шли в WG одновременно и ловили
    // настоящий 429 (proof test-limits-load-230: 12 хитов из 40 без слота). Честный локальный rate-limit: вызывающий повторяет с backoff по retryAfterMs, ключ не сжигается чужим 429.
    if (budget <= 0) throw localRateLimitError();
    const gateDeadlineAt = Date.now() + budget;
    const gateToken = signal
      ? Object.assign(new Number(gateDeadlineAt), { signal })
      : gateDeadlineAt;
    let timer = null;
    let onGateAbort = null;
    const gatePromise = Promise.resolve()
      .then(() => rateGate(url, gateToken, signal))
      .catch((e) => {
        throw sanitizeGateError(e);
      });
    // Если бюджет истечёт раньше гейта, его поздняя ошибка не должна стать unhandledRejection: ветка race её и так видит, эта — страховка.
    gatePromise.catch((_e) => {
      /* гейт просрочен бюджетом — запрос отклонён локально */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    });
    let granted;
    try {
      const racers = [
        gatePromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), budget);
        }),
      ];
      if (signal && typeof signal.addEventListener === 'function')
        racers.push(
          new Promise((_resolve, reject) => {
            onGateAbort = () => reject(abortedError());
            signal.addEventListener('abort', onGateAbort, { once: true });
          }),
        );
      granted = await Promise.race(racers);
    } finally {
      if (timer) clearTimeout(timer);
      if (onGateAbort && signal && typeof signal.removeEventListener === 'function')
        signal.removeEventListener('abort', onGateAbort);
    }
    if (signal && signal.aborted) throw abortedError(); // П26DO-SK01
    // ПЛИМ230: false от гейта (дедлайн очереди) и истечение бюджета — один честный отказ, а не отправка без слота.
    if (granted === false) throw localRateLimitError();
    if (granted && typeof granted === 'object' && granted.queueRetryAfterMs > 0)
      throw localRateLimitError(granted.queueRetryAfterMs);
    if (granted && typeof granted === 'object' && granted.pausedUntil > Date.now())
      throw localRateLimitError(granted.pausedUntil - Date.now()); // DH1619-KF03
    if (Date.now() >= deadlineAt) throw timeoutError();
  }

  // Один HTTP-запрос с общим дедлайном deadlineAt (epoch ms). opts: { method, urlObj, body|null, headers, maxBodyBytes, allowRedirect,
  // depth } Resolve: { body } или { redirectTo: URL } (только при allowRedirect).
  function requestOnce(opts, deadlineAt) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let req = null;
      let resRef = null;
      let decoders = [];
      let gotResponse = false;
      let errorResponseFail = null; // статус ошибки известен из заголовков: обрыв тела его не теряет
      const timer = setTimeout(() => fail(timeoutError()), Math.max(1, deadlineAt - Date.now()));
      let errIdleQI = null; // П29QI29-QI07
      function destroyAll() {
        for (const s of decoders) {
          try {
            s.destroy();
          } catch (_e) {
            /* декодер уже уничтожен */ if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_e);
          }
        }
        try {
          if (resRef) resRef.destroy();
        } catch (_e) {
          /* ответ уже уничтожен */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
        try {
          if (req) req.destroy();
        } catch (_e) {
          /* запрос уже уничтожен */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
      }
      const onSignalAbort = () => fail(abortedError()); // DH1504-IZ06 + П28MP28-MP07: abort рвёт транспорт, слушатель снимается при settle
      const dropSignalAbort = () => opts.signal?.removeEventListener?.('abort', onSignalAbort);
      if (opts.signal?.aborted) return fail(abortedError());
      if (typeof opts.signal?.addEventListener === 'function')
        opts.signal.addEventListener('abort', onSignalAbort, { once: true });
      function fail(err) {
        if (settled) return;
        err = sanitizeTransportError(err); // JP02-230
        settled = true;
        clearTimeout(timer);
        if (errIdleQI) clearTimeout(errIdleQI); // П29QI29-QI07
        dropSignalAbort(); // П28MP28-MP07
        destroyAll();
        reject(err);
      }
      function succeed(value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (errIdleQI) clearTimeout(errIdleQI); // П29QI29-QI07
        dropSignalAbort(); // П28MP28-MP07
        resolve(value);
      }
      try {
        const lib = opts.urlObj.protocol === 'https:' ? httpsLib : httpLib;
        const headers = Object.assign(
          { 'User-Agent': userAgent, 'Accept-Encoding': 'gzip, deflate, br' },
          opts.headers || {},
        );
        const onResponse = (res) => {
          gotResponse = true;
          resRef = res;
          // Обрыв посреди тела: 'end' не придёт, req 'error' может не сработать, а сокетный таймаут на уничтоженном сокете не выстрелит — без этих обработчиков промис висел навсегда.
          res.on('error', (e) => {
            if (errorResponseFail && !(opts.signal && opts.signal.aborted)) errorResponseFail();
            else fail(e && e.message ? e : bodyAbortedError());
          }); // обрыв тела ошибки — статус и Retry-After целы
          res.on('aborted', () => {
            if (errorResponseFail && !(opts.signal && opts.signal.aborted)) errorResponseFail();
            else fail(opts.signal && opts.signal.aborted ? abortedError() : bodyAbortedError());
          });
          res.on('close', () => {
            if (!settled && !res.complete) {
              if (errorResponseFail && !(opts.signal && opts.signal.aborted)) errorResponseFail();
              else fail(opts.signal && opts.signal.aborted ? abortedError() : bodyAbortedError());
            }
          });
          if (
            opts.allowRedirect &&
            [301, 302, 303, 307, 308].includes(res.statusCode) &&
            res.headers.location
          ) {
            if (opts.depth >= MAX_REDIRECTS) {
              fail(new Error('too many redirects (>' + MAX_REDIRECTS + ')'));
              return;
            }
            let next;
            try {
              next = redirectTarget(opts.urlObj, res.headers.location);
            } catch (e) {
              fail(e);
              return;
            }
            // Тело редиректа не потребляем. Сначала settle, потом destroy — иначе обработчик обрыва реджектит раньше.
            succeed({ redirectTo: next });
            destroyAll();
            return;
          }
          // ПСЕТЬ230: весь 2xx — успех (201 Created не ошибка); П28NE28-NE06: 206/Content-Range без Range-запроса — частичный ответ, не полный.
          if (
            !(res.statusCode >= 200 && res.statusCode < 300) ||
            res.statusCode === 206 ||
            (res.headers && res.headers['content-range'])
          ) {
            // Тело ошибки читаем ограниченно и РАСПАКОВЫВАЕМ как успешное: gzip-429 раньше терял код WG (REQUEST_LIMIT_EXCEEDED) и классификатор видел голый 'HTTP 429'.
            let errDecoders = [];
            try {
              errDecoders = decodersFor(res.headers['content-encoding']);
            } catch (_e) {
              errDecoders = []; // битая кодировка — статус/Retry-After важнее тела
            }
            decoders = errDecoders;
            const errChunks = [];
            errorResponseFail = () =>
              fail(httpError(res, Buffer.concat(errChunks).toString('utf8')));
            let errBytes = 0;
            let errCompressedBytes = 0;
            // Статус и Retry-After уже известны из заголовков: тело ошибки — только бонус (код WG). Сервер, держащий тело открытым (429
            // slow-drip), не должен прятать статус за общим дедлайном.
            // П26DU-TC06: жёсткий бюджет чтения тела ошибки от заголовков,
            // НЕ перевзводится чанками: drip по байту чаще idle-сторожа
            // раньше доводил запрос до общего дедлайна и вызывающий
            // получал ETIMEDOUT вместо статуса с Retry-After. Бюджет —
            // до 750 мс и не позже 3/4 остатка общего дедлайна.
            const errBudgetMs = Math.min(
              750,
              Math.max(50, Math.floor((deadlineAt - Date.now()) * 0.75)),
            );
            // П29QI29-QI07
            const errIdle = setTimeout(
              () => fail(httpError(res, Buffer.concat(errChunks).toString('utf8'))),
              errBudgetMs,
            );
            errIdleQI = errIdle; // П29QI29-QI07
            res.on('data', (chunk) => {
              errCompressedBytes += chunk.length;
              if (errCompressedBytes > 1024 * 1024) {
                fail(httpError(res, Buffer.concat(errChunks).toString('utf8')));
              }
            });
            let errSource = res;
            for (const decoder of errDecoders) {
              decoder.on('error', () =>
                fail(httpError(res, Buffer.concat(errChunks).toString('utf8'))),
              );
              errSource.pipe(decoder);
              errSource = decoder;
            }
            errSource.on('data', (chunk) => {
              // FQ16-230: большой первый чанк режется до капа, а не выбрасывается целиком вместе с кодом WG в начале.
              if (errBytes < 65536) errChunks.push(chunk.subarray(0, 65536 - errBytes));
              errBytes += chunk.length;
              /* DH2326D16-ZKK04 кап распакованных байт тела ошибки
                 останавливает декодеры сразу, статус/Retry-After из
                 заголовков не ждут бюджет 750 мс на бомбе. */
              if (errBytes > 65536) fail(httpError(res, Buffer.concat(errChunks).toString('utf8')));
            });
            errSource.on('end', () => {
              if (errIdle) clearTimeout(errIdle);
              fail(httpError(res, Buffer.concat(errChunks).toString('utf8')));
            });
            return;
          }
          // 200 text/html (логин/капча прокси) и пустой 204 — не JSON: честная parse-ошибка, а не мусор в JSON.parse вызывающего. FQ20-230:
          // media type — до ';': note="text/html" у JSON не отказ.
          const ctype = String((res.headers && res.headers['content-type']) || '')
            .toLowerCase()
            .split(';')[0]
            .trim();
          if (
            res.statusCode === 204 ||
            ctype === 'text/html' ||
            ctype === 'application/xhtml+xml'
          ) {
            fail(new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'));
            return;
          }
          try {
            decoders = decodersFor(res.headers['content-encoding']);
          } catch (e) {
            fail(e);
            return;
          }
          // Лимит — в байтах РАСПАКОВАННОГО тела; сжатый поток тоже ограничен (с запасом), чтобы бесконечный поток не держал соединение до
          // дедлайна впустую. Превышение обрывает чтение сразу и освобождает накопленное — zip-бомба в память целиком не копится.
          let compressedBytes = 0;
          res.on('data', (chunk) => {
            if (settled) return;
            compressedBytes += chunk.length;
            if (compressedBytes > opts.maxBodyBytes + COMPRESSED_SLACK_BYTES) {
              fail(new Error('too large'));
            }
          });
          let source = res;
          for (const decoder of decoders) {
            decoder.on('error', () => fail(new Error('bad compressed body')));
            source.pipe(decoder);
            source = decoder;
          }
          const chunks = [];
          let bodyBytes = 0;
          source.on('data', (chunk) => {
            if (settled) return;
            bodyBytes += chunk.length;
            if (bodyBytes > opts.maxBodyBytes) {
              chunks.length = 0;
              fail(new Error('too large'));
              return;
            }
            chunks.push(chunk);
          });
          source.on('end', () => {
            // ПEN4-230 (EN15): битый UTF-8 — честная ошибка, не U+FFFD факт.
            let body;
            try {
              body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
            } catch (_e) {
              fail(new Error('API вернуло непонятный ответ (не UTF-8) — попробуйте ещё раз.'));
              return;
            }
            // ПEN4-230 (EN16): все ведущие BOM, не только первый.
            body = body.replace(/^\uFEFF+/, '');
            if (!body.trim()) {
              fail(new Error('API вернуло непонятный ответ (пустой ответ) — попробуйте ещё раз.'));
              return;
            }
            // ПEN4-230 (EN14): HTML под text/plain — тот же не-JSON.
            if (body.trimStart().startsWith('<')) {
              fail(new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'));
              return;
            }
            succeed({ body });
          });
        };
        const agent = opts.urlObj.protocol === 'https:' ? httpsAgent : httpAgent;
        if (opts.method === 'POST') {
          req = lib.request(opts.urlObj, { method: 'POST', headers, agent }, onResponse);
        } else {
          req = lib.get(opts.urlObj, { headers, agent }, onResponse);
        }
      } catch (e) {
        fail(e);
        return;
      }
      // Idle-сторож сокета (не дедлайн): молчащий сокет умирает раньше общего таймера, если сервер вообще ничего не прислал.
      try {
        req.setTimeout(Math.max(1, deadlineAt - Date.now()), () => fail(timeoutError()));
      } catch (_e) {
        /* сокет уже закрыт — общий таймер всё равно сработает */ if (
          globalThis.__blitzNoteSwallowed
        )
          globalThis.__blitzNoteSwallowed(_e);
      }
      req.on('error', (e) => {
        if (errorResponseFail && !(opts.signal && opts.signal.aborted)) errorResponseFail();
        else fail(e);
      });
      req.on('close', () => {
        // Сокет закрылся до ответа и без 'error' — тоже завершаем промис.
        if (!settled && !gotResponse)
          fail(opts.signal && opts.signal.aborted ? abortedError() : bodyAbortedError()); // ПDH0126D16-TC01
      });
      if (opts.method === 'POST') {
        try {
          req.write(opts.body || '');
          req.end();
        } catch (e) {
          fail(e);
        }
      }
    });
  }

  async function fetchJsonOnce(url, timeoutMs, signal) {
    // DH1504-IZ06
    const deadlineAt = deadlineFor(timeoutMs);
    let current = parseHttpUrl(url); // битый URL не тратит слот гейта
    for (let depth = 0; ; depth++) {
      // NM2238-C F7: один логический запрос — один слот гейта; редирект того же origin слот заново не тратит.
      if (depth === 0) await waitRateGate(current.toString(), deadlineAt, signal); // П26DO-SK01
      if (signal && signal.aborted) throw abortedError(); // DH1504-IZ06
      if (Date.now() >= deadlineAt) throw timeoutError();
      const r = await requestOnce(
        {
          method: 'GET',
          urlObj: current,
          maxBodyBytes: FETCH_MAX_BODY_BYTES,
          allowRedirect: true,
          depth,
          signal, // DH1504-IZ06
        },
        deadlineAt,
      );
      if (!r.redirectTo) return r.body;
      current = r.redirectTo; // same-origin уже проверен, дедлайн общий
    }
  }

  // PERF230: дедуп in-flight GET. Виджет, сессия и главная в один тик обновления дёргают один и тот же WG-эндпоинт — раньше это были N транспортных запросов и N слотов rate-gate WG
  // (10/с). Теперь параллельные fetchJson одного нормализованного URL разделяют один запрос; тело — неизменяемая строка, клонировать нечего. Транспортный дедлайн — первого вызывающего
  // (у одного эндпоинта таймауты вызывающих одинаковые, 10–12 с); присоеди- нившийся с меньшим timeoutMs честно получает свой timeout по гонке, общий запрос для остальных продолжается.
  // Ошибка НЕ кэшируется: запись живёт только до settle. Ключ Map — URL с application_id, он никогда не логируется и не попадает в ошибки.
  const canonPathZBW = (u) => {
    u.pathname = u.pathname.replace(/%([0-9A-Fa-f]{2})/g, (m, hex) => {
      const ch = String.fromCharCode(parseInt(hex, 16));
      return /[A-Za-z0-9._~-]/.test(ch) ? ch : '%' + hex.toUpperCase();
    });
  }; /* DH1129D16-ZBW09 unreserved percent — тот же путь, reserved не декодируется */
  const inflightGet = new Map();
  const inflightGetExtra = new Map();
  // DH1404D16-ZDU01: живые транспорты считаются по стартам, а не по
  // размерам карт дедупа: перезаписанный добавочный транспорт жив,
  // пока его промис не завершился.
  let liveTransportsZDU = 0;
  const trackTransportZDU = (pr) => {
    liveTransportsZDU++;
    const done = () => {
      liveTransportsZDU--;
    };
    pr.then(done, done);
    return pr;
  }; // key -> { promise, deadlineAt, controller, participants, settled }
  // DH1619-KF02: refcount участников — net-fetch-dedupe230.js (joinInflight). async: битый URL — reject промиса, как раньше, не синхронный throw; тело до первого await выполняется
  // синхронно, регистрация дедупа не опаздывает к параллельным вызывающим того же тика.
  async function fetchJson(url, timeoutMs, signal) {
    // DH1504-IZ06
    const keyUrl = parseHttpUrl(url);
    // NM2238-C F6: перестановка query-параметров — тот же GET. П23CM-HM02: сортировка только между разными именами; порядок дублей одного имени сохраняется (стабильный sort) —
    // ?limit=2&limit=1 и ?limit=1&limit=2 не тождественны для сервера.
    const sortedParams = [...keyUrl.searchParams.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    keyUrl.hostname = keyUrl.hostname.replace(/\.$/, '');
    canonPathZBW(keyUrl); // П29QI29-QI04 + DH1129D16-ZBW09
    keyUrl.search = '';
    for (const [k, v] of sortedParams) keyUrl.searchParams.append(k, v);
    const key = keyUrl.toString(); // битый URL — сразу отказ, без записи
    const timeout =
      typeof timeoutMs === 'number' && timeoutMs > 0 && Number.isFinite(timeoutMs)
        ? Math.min(timeoutMs, 2147483647)
        : 12000;
    if (signal && signal.aborted) throw abortedError(); // DH1619-KF02: отменённый не создаёт и не присоединяется
    const entry = inflightGet.get(key);
    if (!entry || entry.dead) {
      const liveExtraZCF = joinLiveExtra(inflightGetExtra, key, timeout, signal);
      if (liveExtraZCF) return liveExtraZCF; // ПDH1149D16-ZCF03
      // П25CV-QP03 только живая запись дедупа
      const controller = new AbortController();
      const promise = trackTransportZDU(fetchJsonOnce(url, timeoutMs, controller.signal)); // DH1404D16-ZDU01
      const fresh = {
        promise,
        deadlineAt: Date.now() + timeout,
        controller,
        participants: 0,
        settled: false,
      };
      fresh.onDead = () => {
        if (inflightGet.get(key) === fresh) inflightGet.delete(key);
      };
      inflightGet.set(key, fresh);
      const cleanup = () => {
        fresh.settled = true;
        if (inflightGet.get(key) === fresh) inflightGet.delete(key);
      };
      promise.then(cleanup, cleanup);
      return joinInflight(fresh, timeout, signal);
    }
    // JP08-230: присоединившийся с бюджетом дольше остатка общего запроса не умирает на чужом дедлайне — свой запрос честно.
    if (Date.now() + timeout > entry.deadlineAt + 50)
      return joinExtraInflight(inflightGetExtra, key, timeout, signal, (sig) =>
        trackTransportZDU(fetchJsonOnce(url, timeoutMs, sig)),
      ); // DH1404D16-ZDU01
    return joinInflight(entry, timeout, signal);
  }

  // POST application/x-www-form-urlencoded (WG auth/logout и auth/prolongate — POST-методы; GET с параметрами WG игнорирует). Через тот же rateGate и общий дедлайн, что fetchJson.
  // Редиректы не следуем: 3xx — честная HTTP-ошибка, тело с токеном не уезжает по новому адресу. П23AY-EG07: валидация и точное тело формы — ДО коалесценции, ключ коалесценции строится
  // из точного тела (без trim/потери типов).
  function buildPostFormData(params) {
    // ПEN4-230 (EN13): только plain object — Map/Date/Set не пустой form. JP07-230: бросающий getPrototypeOf Proxy — общая ошибка.
    let proto = null;
    try {
      proto = params && typeof params === 'object' ? Object.getPrototypeOf(params) : null;
      // JP10-230: enumerable Symbol-ключ не теряется молча.
      if (
        params &&
        typeof params === 'object' &&
        Object.getOwnPropertySymbols(params).some((k) =>
          Object.prototype.propertyIsEnumerable.call(params, k),
        )
      ) {
        throw new Error('postForm param name is invalid');
      }
    } catch (e) {
      if (e && e.message === 'postForm param name is invalid') throw e;
      throw new Error('postForm params must be an object');
    }
    if (
      !params ||
      typeof params !== 'object' ||
      Array.isArray(params) ||
      (proto !== Object.prototype && proto !== null)
    ) {
      throw new Error('postForm params must be an object');
    }
    const form = new URLSearchParams();
    // IF07-230: бросающий getter параметра не propaguje сырой секрет.
    let entries;
    try {
      entries = Object.entries(params);
    } catch (_e) {
      throw new Error('postForm params are invalid');
    }
    for (const [key, value] of entries) {
      // GF12-230: пустой ключ или ключ с пробелом/управляющим символом — битый параметр, отклоняем до запроса, а не шлём '=x&a%0Ab=y'.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в ключе запрещены намеренно
      if (!key || /[\s\u0000-\u001f\u007f]/.test(key)) {
        throw new Error('postForm param name is invalid');
      }
      const secretKeyZDK =
        key.toLowerCase(); /* DH1334D16-ZDK05 имя секрета регистронезависимо, как системный стек */
      const secretZDK =
        secretKeyZDK === 'application_id' || secretKeyZDK === 'access_token'; /* DH1334D16-ZDK05 */
      if (secretZDK && form.has(secretKeyZDK))
        throw new Error(
          'postForm param "' + secretKeyZDK + '" is duplicated',
        ); /* DH1334D16-ZDK05 */
      // ПEN4-230 (EN12): application_id/access_token null — ошибка до запроса, не тихий запрос без id; прочие null не шлём буквально.
      if (value == null && secretZDK) {
        throw new Error('postForm param "' + key + '" is empty');
      }
      if (value == null) continue;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new Error('postForm param "' + key + '" must be a string');
      }
      // FQ17-230: ключ/токен — только строка, не true/123 буквально.
      if (secretZDK && typeof value !== 'string') {
        /* DH1334D16-ZDK05 */
        throw new Error('postForm param "' + key + '" must be a string');
      }
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error('postForm param "' + key + '" must be a finite number');
      }
      const text = String(value);
      // ПСЕТЬ230: application_id из одних пробелов — пустой, отклоняем до запроса.
      if (!text.trim() && secretZDK) {
        /* DH1334D16-ZDK05 */
        throw new Error('postForm param "' + key + '" is empty');
      }
      // ПDK6-230 (DK20): пробел/контроль внутри ключа — битый ключ, а не значение для отправки ('ab cd ef' раньше уезжал как ab+cd+ef).
      // biome-ignore lint/suspicious/noControlCharactersInRegex: контроль в секрете запрещён намеренно, паритет системного стека
      if (secretZDK && (/\s/.test(text.trim()) || /[\u0000-\u001f\u007f-\u009f]/.test(text))) {
        /* DH1334D16-ZDK05 контроль в секрете — как системный стек */
        throw new Error('postForm param "' + key + '" contains whitespace');
      }
      form.append(
        secretZDK ? secretKeyZDK : key,
        secretZDK ? text.trim() : text,
      ); /* DH1334D16-ZDK05 каноническое имя секрета в теле */
    }
    const data = form.toString();
    // IF06-230: пустая форма не отправляется молча.
    if (!data) throw new Error('postForm params must not be empty');
    // FQ18-230: кап тела формы — мегабайтный параметр не отправляется.
    if (Buffer.byteLength(data) > 64 * 1024) {
      throw new Error('postForm body too large');
    }
    return data;
  }
  async function postFormInner(url, data, timeoutMs, signal) {
    const deadlineAt = deadlineFor(timeoutMs);
    const urlObj = parseHttpUrl(url);
    await waitRateGate(urlObj.toString(), deadlineAt, signal); // П26DO-SK01
    if (signal && signal.aborted) throw abortedError(); // П26DN-SG02
    if (Date.now() >= deadlineAt) throw timeoutError();
    const r = await requestOnce(
      {
        method: 'POST',
        urlObj,
        body: data,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(data),
        },
        maxBodyBytes: POST_MAX_BODY_BYTES,
        allowRedirect: false,
        depth: 0,
        signal, // П26DN-SG02: abort последнего участника рвёт транспорт
      },
      deadlineAt,
    );
    return r.body;
  }

  // NM2238-C F8: одинаковые параллельные POST коалесцируются, как GET: двойной prolongate/logout не уходит дважды. Ключ — URL+тело формы, в Map только на время запроса, не логируется.
  const inflightPost = new Map();
  const inflightPostExtra = new Map(); // key -> { promise, deadlineAt, controller, participants, settled }
  async function postForm(url, params, timeoutMs, signal) {
    /* ПDH1546D16-ZEZ03 сигнал вызывающего с refcount участников, как GET */
    // П23AY-EG07: битый тип/значение отклоняется до коалесценции, ключ — точное тело формы: ' a ' и 'a' — разные запросы.
    const data = buildPostFormData(params);
    // П26DN-SG03: ключ коалесценции нормализует порядок параметров
    // (как GET): сортировка по именам, порядок дублей одного имени
    // сохраняется; само тело первого запроса не меняется.
    const sortedForm = [...new URLSearchParams(data).entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    const keyUrlKF = parseHttpUrl(url); // П28KF28 KN07: query как GET
    keyUrlKF.hostname = keyUrlKF.hostname.replace(/\.$/, '');
    canonPathZBW(keyUrlKF); // П29QI29-QI04 + DH1129D16-ZBW09 POST тот же класс
    const sortedQueryKF = [...keyUrlKF.searchParams.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    keyUrlKF.search = '';
    for (const [k, v] of sortedQueryKF) keyUrlKF.searchParams.append(k, v);
    const key = keyUrlKF.toString() + '\n' + new URLSearchParams(sortedForm).toString();
    const timeout =
      typeof timeoutMs === 'number' && timeoutMs > 0 && Number.isFinite(timeoutMs)
        ? Math.min(timeoutMs, 2147483647)
        : 12000;
    if (signal && signal.aborted)
      throw abortedError(); /* ПDH1546D16-ZEZ03 отменённый не создаёт и не присоединяется */
    const entry = inflightPost.get(key);
    if (!entry || entry.dead) {
      const liveExtraZCF = joinLiveExtra(inflightPostExtra, key, timeout, signal);
      if (liveExtraZCF) return liveExtraZCF; // ПDH1149D16-ZCF03
      // П26DN-SG02: тот же refcount участников, что у GET (KF02):
      // транспорт принадлежит всем участникам и отменяется, лишь
      // когда последний ушёл по своему таймауту, — prolongate/logout
      // не завершается на сервере после отказа всем вызывающим.
      const controller = new AbortController();
      const promise = trackTransportZDU(postFormInner(url, data, timeoutMs, controller.signal)); // DH1404D16-ZDU01
      const fresh = {
        promise,
        deadlineAt: Date.now() + timeout,
        controller,
        participants: 0,
        settled: false,
      };
      fresh.onDead = () => {
        if (inflightPost.get(key) === fresh) inflightPost.delete(key);
      };
      inflightPost.set(key, fresh);
      const cleanup = () => {
        fresh.settled = true;
        if (inflightPost.get(key) === fresh) inflightPost.delete(key);
      };
      promise.then(cleanup, cleanup);
      return joinInflight(fresh, timeout, signal); /* ПDH1546D16-ZEZ03 */
    }
    // Как GET (JP08-230): бюджет дольше остатка общего — свой запрос; короче — свой timeout, общий продолжается для остальных.
    if (Date.now() + timeout > entry.deadlineAt + 50)
      return joinExtraInflight(inflightPostExtra, key, timeout, signal, (sig) =>
        trackTransportZDU(postFormInner(url, data, timeoutMs, sig)),
      ); // DH1404D16-ZDU01
    return joinInflight(entry, timeout, signal); /* ПDH1546D16-ZEZ03 */
  }

  return { fetchJson, postForm, inflightCount: () => liveTransportsZDU }; // DH1404D16-ZDU01 счётчик живых транспортов, не карт
}

module.exports = {
  createNetFetch,
  parseRetryAfterMs,
  RETRY_AFTER_CAP_MS,
  MAX_REDIRECTS,
  humanizeNetError,
  // ПСД1-230: политики внешних вызовов (retry/breaker/bulkhead/MAD-EWMA).
  resilience: require('./resilience230.js'),
};
