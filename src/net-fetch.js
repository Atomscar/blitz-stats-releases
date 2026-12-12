// net-fetch.js — HTTP GET/POST для Wargaming API (2.2.7, пакет 5а;
// 2.2.8 пакет ПНЕТ — остаточные дыры глубокого анализа 12 Dec 2026
// 09:26 CET, тест-доказательство test-net-fetch-residual-228.js).
// Чистый модуль без Electron: http/https и rate-gate инжектятся из
// main.js, поэтому зависания тестируются локальным сервером в обычном
// node (tools/net-fetch.test.cjs).
//
// Что чинит пакет 5а: раньше fetchJson/postForm жили прямо в main.js и
// могли зависнуть НАВСЕГДА: req.setTimeout — это таймаут НЕАКТИВНОСТИ
// сокета, а не общий дедлайн (сервер, капающий по байту, держал запрос
// сколько угодно), а обработчиков res 'error'/'aborted' не было —
// обрыв соединения посреди тела не завершал промис никогда. Теперь
// каждый запрос ограничен ОБЩИМ дедлайном timeoutMs, все пути
// завершают промис ровно один раз (settled-guard).
//
// Что чинит ПНЕТ (все 8 находок доказаны тестом до правок):
//  1. Редиректы только same-origin: cross-origin, downgrade
//     https→http и не-http(s) схемы отклоняются — ключ в query и
//     заголовки не уходят чужому хосту, целостность ответов не
//     теряется на открытом http. Лимит — 5 хопов, честная ошибка.
//  2. Retry-After с потолком 5 минут: огромное значение больше не
//     переполняет setTimeout вызывающего (переполнение = повтор
//     через 1 мс по rate-limited серверу). Секунды и HTTP-дата.
//  3. Content-Encoding gzip/deflate/br распаковывается (zlib
//     встроен, бесплатно); битое сжатое тело — честная ошибка, а не
//     мусор в JSON.parse. Лимит тела — по распакованному телу,
//     zip-бомба обрывается на лимите, а не копится в память.
//  4. Лимит тела в БАЙТАХ распакованного тела (раньше символы:
//     3 М кириллицы = 6 МБ проходили при лимите 5 МБ). Превышение
//     обрывает чтение и освобождает накопленное.
//  5. postForm идёт через тот же rateGate, что и fetchJson (WG auth
//     prolongate/logout раньше не считались в лимите WG 10/с).
//  6. postForm не шлёт undefined/null буквально: такие поля
//     пропускаются, пустой application_id/access_token отклоняется
//     до запроса, нестроковые значения — честная ошибка.
//  7. Ошибки без внутренностей: Location, URL с ключом и заголовки
//     в текст ошибки не попадают (store.lastApiError виден в UI).
//  8. timeoutMs — общий бюджет: ожидание rateGate и все хопы
//     редиректов внутри дедлайна. Гейт получает бюджет «остаток
//     минус резерв на сам запрос» и дедлайн вторым аргументом:
//     просроченный гейт не тратит слот лимитера на мёртвый запрос.

const zlib = require('node:zlib');

const MAX_REDIRECTS = 5;
const RETRY_AFTER_MIN_MS = 1000;
const RETRY_AFTER_CAP_MS = 5 * 60 * 1000; // потолок ожидания: 5 минут
const FETCH_MAX_BODY_BYTES = 5 * 1024 * 1024;
const POST_MAX_BODY_BYTES = 1024 * 1024;
// Сжатое тело не может быть заметно больше распакованного (stored-
// блоки deflate добавляют доли процента): запас на заголовки формата.
const COMPRESSED_SLACK_BYTES = 1024 * 1024;

function timeoutError() {
  const e = new Error('timeout');
  e.code = 'ETIMEDOUT';
  return e;
}

function abortedError() {
  // Текст содержит 'socket hang up' — classifyApiError/classifyError в
  // main.js относят его к network/retryable, пользователь видит честную
  // ошибку «Нет сети», а автообновление планирует повтор.
  const e = new Error('socket hang up: response aborted mid-body');
  e.code = 'ECONNRESET';
  return e;
}

// Retry-After (секунды или HTTP-дата) -> мс ожидания с полом 1 с и
// потолком 5 мин, либо null, если заголовка нет/он нечитаем. Общий
// хелпер: тот же потолок нужен пути приёмника отчётов в main.js —
// иначе огромное значение переполняет setTimeout вызывающего
// (Node при переполнении ставит 1 мс: мгновенный повтор вместо паузы).
function parseRetryAfterMs(value, nowMs) {
  // Заголовок — строка (или число у вызывающих); массив/объект не
  // приводим к строке молча: ['5'] раньше давал честные 5000.
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!text) return null;
  let ms = null;
  if (/^\d+(\.\d+)?$/.test(text)) {
    ms = Number(text) * 1000; // может стать Infinity — потолок ниже режет
  } else if (/[A-Za-z]/.test(text)) {
    // HTTP-дата всегда с именем месяца/дня; без букв Date.parse
    // выдумывает дату из мусора вроде '-5'.
    const at = Date.parse(text);
    if (Number.isFinite(at)) ms = at - (nowMs == null ? Date.now() : nowMs);
  }
  if (ms == null || Number.isNaN(ms)) return null;
  // Явный «0» секунд — повтор сразу (ПСЕТЬ230); дата в прошлом — не 0:
  // мгновенный retry в лимитированный сервер запрещён, пол 1 с ниже.
  if (ms <= 0) return /^\d+(\.\d+)?$/.test(text) ? 0 : RETRY_AFTER_MIN_MS;
  return Math.min(RETRY_AFTER_CAP_MS, Math.max(RETRY_AFTER_MIN_MS, ms));
}

function httpError(res, bodyText) {
  // Код WG из тела ошибки (REQUEST_LIMIT_EXCEEDED и т.п.) не выбрасываем:
  // классификатор по нему отличает лимит от голого HTTP-статуса.
  let wgCode = '';
  try {
    const parsed = JSON.parse(String(bodyText || '').replace(/^\ufeff/, ''));
    if (parsed && parsed.error && typeof parsed.error.message === 'string') {
      wgCode = parsed.error.message.replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
    }
  } catch (_e) {
    /* тело не JSON — остаётся голый HTTP-статус */
  }
  const err = new Error('HTTP ' + res.statusCode + (wgCode ? ' ' + wgCode : ''));
  err.statusCode = res.statusCode;
  if (wgCode) err.wgErrorMessage = wgCode;
  const retryAfterMs = parseRetryAfterMs(res.headers && res.headers['retry-after']);
  if (retryAfterMs != null) err.retryAfterMs = retryAfterMs;
  return err;
}

// URL разбирается один раз и честно: только http/https, без
// встроенных credentials (user:pass@host превратился бы в заголовок
// Authorization). Текст ошибки — без самого URL: в query живёт ключ.
function parseHttpUrl(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch (_e) {
    throw new Error('invalid url');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('unsupported url scheme');
  }
  if (url.username || url.password) throw new Error('url credentials not allowed');
  return url;
}

// Цель редиректа: только same-origin (схема+хост+порт как в
// URL.origin). Это одним правилом запрещает cross-origin (ключ в
// query/заголовки чужому хосту), downgrade https→http и смену порта.
// Location в текст ошибки не попадает — только факт и причина.
function redirectTarget(current, location) {
  let next;
  try {
    next = new URL(location, current);
  } catch (_e) {
    const err = new Error('bad redirect location');
    err.code = 'EREDIRECT';
    throw err;
  }
  let reason = null;
  if (next.protocol !== 'http:' && next.protocol !== 'https:') reason = 'unsupported scheme';
  else if (next.username || next.password) reason = 'url credentials not allowed';
  else if (current.protocol === 'https:' && next.protocol === 'http:') reason = 'https downgrade';
  else if (next.origin !== current.origin) reason = 'cross-origin';
  if (reason) {
    const err = new Error('redirect refused: ' + reason);
    err.code = 'EREDIRECT';
    throw err;
  }
  return next;
}

// Декодеры по Content-Encoding. Токены в заголовке — порядок
// применения кодировок, снимаются в обратном порядке. Неизвестная
// кодировка — честная ошибка без значения заголовка, а не мусор.
function decodersFor(contentEncoding) {
  if (!contentEncoding) return [];
  const tokens = String(contentEncoding)
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .reverse();
  const streams = [];
  for (const token of tokens) {
    if (token === 'identity') continue;
    else if (token === 'gzip' || token === 'x-gzip') streams.push(zlib.createGunzip());
    else if (token === 'deflate') streams.push(zlib.createInflate());
    else if (token === 'br') streams.push(zlib.createBrotliDecompress());
    else {
      for (const s of streams) s.destroy();
      throw new Error('unsupported content-encoding');
    }
  }
  return streams;
}

// deps: { http, https, userAgent, rateGate(url, gateDeadlineAt)->Promise,
//         isRateLimited(url)->bool }
function createNetFetch(deps) {
  const d = deps || {};
  const httpLib = d.http || require('node:http');
  const httpsLib = d.https || require('node:https');
  const userAgent = d.userAgent || 'BlitzStats';
  const rateGate = typeof d.rateGate === 'function' ? d.rateGate : null;
  const isRateLimited = typeof d.isRateLimited === 'function' ? d.isRateLimited : () => false;

  // Ожидание гейта внутри общего дедлайна: гейт может занять остаток
  // минус резерв на сам запрос (четверть остатка, 50 мс..2 с). Если
  // очередь глубже бюджета — запрос уходит без слота (WG вправе
  // ответить 429, он обрабатывается Retry-After), но timeoutMs,
  // обещанный вызывающему, не нарушается никогда. Гейту передаётся
  // его дедлайн: просроченная очередь не резервирует слот задним
  // числом и не задерживает чужие запросы.
  async function waitRateGate(url, deadlineAt) {
    if (!rateGate || !isRateLimited(url)) return;
    const remaining = deadlineAt - Date.now();
    if (remaining <= 0) throw timeoutError();
    const reserve = Math.min(2000, Math.max(50, Math.floor(remaining / 4)));
    const budget = remaining - reserve;
    if (budget <= 0) return; // времени на очередь нет — запросу последний шанс в дедлайне
    const gateDeadlineAt = Date.now() + budget;
    let timer = null;
    const gatePromise = Promise.resolve().then(() => rateGate(url, gateDeadlineAt));
    // Если бюджет истечёт раньше гейта, его поздняя ошибка не должна
    // стать unhandledRejection: ветка race её и так видит, эта — страховка.
    gatePromise.catch(() => {
      /* гейт просрочен бюджетом — запрос уже ушёл */
    });
    try {
      await Promise.race([
        gatePromise,
        new Promise((resolve) => {
          timer = setTimeout(resolve, budget);
          if (timer.unref) timer.unref();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (Date.now() >= deadlineAt) throw timeoutError();
  }

  // Один HTTP-запрос с общим дедлайном deadlineAt (epoch ms).
  // opts: { method, urlObj, body|null, headers, maxBodyBytes, allowRedirect, depth }
  // Resolve: { body } или { redirectTo: URL } (только при allowRedirect).
  function requestOnce(opts, deadlineAt) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let req = null;
      let resRef = null;
      let decoders = [];
      let gotResponse = false;
      const timer = setTimeout(() => fail(timeoutError()), Math.max(1, deadlineAt - Date.now()));
      if (timer.unref) timer.unref();
      function destroyAll() {
        for (const s of decoders) {
          try {
            s.destroy();
          } catch (_e) {
            /* декодер уже уничтожен */
          }
        }
        try {
          if (resRef) resRef.destroy();
        } catch (_e) {
          /* ответ уже уничтожен */
        }
        try {
          if (req) req.destroy();
        } catch (_e) {
          /* запрос уже уничтожен */
        }
      }
      function fail(err) {
        if (settled) return;
        // Сначала settled, потом destroy: синхронные 'aborted'/'close'
        // от уничтожения отсекает guard, настоящая ошибка не теряется.
        settled = true;
        clearTimeout(timer);
        destroyAll();
        reject(err);
      }
      function succeed(value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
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
          // Обрыв посреди тела: 'end' не придёт, req 'error' может не
          // сработать, а сокетный таймаут на уничтоженном сокете не
          // выстрелит — без этих обработчиков промис висел навсегда.
          res.on('error', (e) => fail(e && e.message ? e : abortedError()));
          res.on('aborted', () => fail(abortedError()));
          res.on('close', () => {
            if (!settled && !res.complete) fail(abortedError());
          });
          if (
            opts.allowRedirect &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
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
            // Тело редиректа не потребляем. Сначала settle, потом
            // destroy — иначе обработчик обрыва реджектит раньше.
            succeed({ redirectTo: next });
            destroyAll();
            return;
          }
          // ПСЕТЬ230: весь 2xx — успех (201 Created не ошибка).
          if (!(res.statusCode >= 200 && res.statusCode < 300)) {
            // Тело ошибки читаем ограниченно и РАСПАКОВЫВАЕМ как успешное:
            // gzip-429 раньше терял код WG (REQUEST_LIMIT_EXCEEDED) и
            // классификатор видел голый 'HTTP 429'.
            let errDecoders = [];
            try {
              errDecoders = decodersFor(res.headers['content-encoding']);
            } catch (_e) {
              errDecoders = []; // битая кодировка — статус/Retry-After важнее тела
            }
            decoders = errDecoders;
            const errChunks = [];
            let errBytes = 0;
            let errCompressedBytes = 0;
            // Статус и Retry-After уже известны из заголовков: тело
            // ошибки — только бонус (код WG). Сервер, держащий тело
            // открытым (429 slow-drip), не должен прятать статус за
            // общим дедлайном: 750 мс тишины — отдаём httpError.
            let errIdle = null;
            const armErrIdle = () => {
              if (errIdle) clearTimeout(errIdle);
              errIdle = setTimeout(
                () => fail(httpError(res, Buffer.concat(errChunks).toString('utf8'))),
                750,
              );
              if (errIdle.unref) errIdle.unref();
            };
            armErrIdle();
            res.on('data', (chunk) => {
              armErrIdle();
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
              errBytes += chunk.length;
              if (errBytes <= 65536) errChunks.push(chunk);
            });
            errSource.on('end', () => {
              if (errIdle) clearTimeout(errIdle);
              fail(httpError(res, Buffer.concat(errChunks).toString('utf8')));
            });
            return;
          }
          // 200 text/html (логин/капча прокси) и пустой 204 — не JSON:
          // честная parse-ошибка, а не мусор в JSON.parse вызывающего.
          const ctype = String((res.headers && res.headers['content-type']) || '').toLowerCase();
          if (res.statusCode === 204 || (ctype && ctype.indexOf('text/html') !== -1)) {
            fail(new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.'));
            return;
          }
          try {
            decoders = decodersFor(res.headers['content-encoding']);
          } catch (e) {
            fail(e);
            return;
          }
          // Лимит — в байтах РАСПАКОВАННОГО тела; сжатый поток тоже
          // ограничен (с запасом), чтобы бесконечный поток не держал
          // соединение до дедлайна впустую. Превышение обрывает
          // чтение сразу и освобождает накопленное — zip-бомба в
          // память целиком не копится.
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
            const body = Buffer.concat(chunks).toString('utf8');
            if (!body.trim()) {
              fail(new Error('API вернуло непонятный ответ (пустой ответ) — попробуйте ещё раз.'));
              return;
            }
            succeed({ body: body.replace(/^\ufeff/, '') });
          });
        };
        if (opts.method === 'POST') {
          req = lib.request(opts.urlObj, { method: 'POST', headers }, onResponse);
        } else {
          req = lib.get(opts.urlObj, { headers }, onResponse);
        }
      } catch (e) {
        fail(e);
        return;
      }
      // Idle-сторож сокета (не дедлайн): молчащий сокет умирает раньше
      // общего таймера, если сервер вообще ничего не прислал.
      try {
        req.setTimeout(Math.max(1, deadlineAt - Date.now()), () => fail(timeoutError()));
      } catch (_e) {
        /* сокет уже закрыт — общий таймер всё равно сработает */
      }
      req.on('error', (e) => fail(e));
      req.on('close', () => {
        // Сокет закрылся до ответа и без 'error' — тоже завершаем промис.
        if (!settled && !gotResponse) fail(abortedError());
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

  function deadlineFor(timeoutMs) {
    const timeout = timeoutMs > 0 && Number.isFinite(timeoutMs) ? timeoutMs : 12000;
    // Потолок 2^31-1: большее значение переполнило бы setTimeout в 1 мс.
    return Date.now() + Math.min(timeout, 2147483647);
  }

  async function fetchJson(url, timeoutMs) {
    const deadlineAt = deadlineFor(timeoutMs);
    let current = parseHttpUrl(url); // битый URL не тратит слот гейта
    for (let depth = 0; ; depth++) {
      await waitRateGate(current.toString(), deadlineAt);
      if (Date.now() >= deadlineAt) throw timeoutError();
      const r = await requestOnce(
        {
          method: 'GET',
          urlObj: current,
          maxBodyBytes: FETCH_MAX_BODY_BYTES,
          allowRedirect: true,
          depth,
        },
        deadlineAt,
      );
      if (!r.redirectTo) return r.body;
      current = r.redirectTo; // same-origin уже проверен, дедлайн общий
    }
  }

  // POST application/x-www-form-urlencoded (WG auth/logout и
  // auth/prolongate — POST-методы; GET с параметрами WG игнорирует).
  // Через тот же rateGate и общий дедлайн, что fetchJson. Редиректы
  // не следуем: 3xx — честная HTTP-ошибка, тело с токеном не уезжает
  // по новому адресу.
  async function postForm(url, params, timeoutMs) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      throw new Error('postForm params must be an object');
    }
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value == null) continue; // undefined/null не шлём буквально
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new Error('postForm param "' + key + '" must be a string');
      }
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error('postForm param "' + key + '" must be a finite number');
      }
      const text = String(value);
      // ПСЕТЬ230: application_id из одних пробелов — пустой, отклоняем до запроса.
      if (!text.trim() && (key === 'application_id' || key === 'access_token')) {
        throw new Error('postForm param "' + key + '" is empty');
      }
      form.append(key, key === 'application_id' || key === 'access_token' ? text.trim() : text);
    }
    const data = form.toString();
    const deadlineAt = deadlineFor(timeoutMs);
    const urlObj = parseHttpUrl(url);
    await waitRateGate(urlObj.toString(), deadlineAt);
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
      },
      deadlineAt,
    );
    return r.body;
  }

  return { fetchJson, postForm };
}

// buyer-audit229: сырая сетевая ошибка (net::ERR_CERT_AUTHORITY_INVALID,
// ENOTFOUND, socket hang up…) — человеческим текстом для UI. Сырой код
// остаётся в логах вызывающего; сюда он не возвращается ни в каком виде.
function humanizeNetError(raw) {
  const m = String(raw == null ? '' : raw);
  if (/ERR_CERT|CERT_|certificate|self.signed|unable to verify/i.test(m)) {
    return 'не удалось проверить защищённое соединение (сертификат) — проверьте дату и время на компьютере и антивирус, затем попробуйте ещё раз';
  }
  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED|getaddrinfo/i.test(m)) {
    return 'нет соединения с сервером обновлений — проверьте интернет и попробуйте ещё раз';
  }
  if (/ETIMEDOUT|ERR_TIMED_OUT|timed? ?out|таймаут/i.test(m)) {
    return 'сервер обновлений не ответил вовремя — проверьте интернет и попробуйте ещё раз';
  }
  if (
    /ECONNREFUSED|ECONNRESET|ERR_CONNECTION|socket hang up|EPIPE|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|net::/i.test(
      m,
    )
  ) {
    return 'соединение с сервером обновлений оборвалось — проверьте интернет и попробуйте ещё раз';
  }
  if (/HTTP\s*429(?!\d)|REQUEST_LIMIT_EXCEEDED/i.test(m)) {
    return 'сервер временно ограничил запросы — подождите минуту и попробуйте ещё раз';
  }
  if (
    /HTTP\s*40[13](?!\d)|INVALID_APPLICATION_ID|APPLICATION_ID_NOT_SPECIFIED|INVALID_ACCESS_TOKEN/i.test(
      m,
    )
  ) {
    return 'ключ отклонён — проверьте ключ в настройках и попробуйте ещё раз';
  }
  if (/HTTP\s*408(?!\d)/i.test(m)) {
    return 'сервер не ответил вовремя — проверьте интернет и попробуйте ещё раз';
  }
  if (/HTTP\s*5\d\d(?!\d)|status code 5\d\d(?!\d)/i.test(m)) {
    return 'сервер обновлений временно недоступен — попробуйте позже';
  }
  if (/HTTP\s*4\d\d(?!\d)|status code 4\d\d(?!\d)/i.test(m)) {
    return 'сервер обновлений отклонил запрос — попробуйте позже';
  }
  // ПСЕКР230: русский текст как есть — только без секретов/путей/URL:
  // «ошибка ключ abc123…» наружу с ключом не уходит.
  const secretLike =
    /(ключ|token|password|парол|secret|api[_-]?key|application_id|access_token)/i.test(m) ||
    /[A-Za-z0-9_-]{16,}/.test(m) ||
    /https?:\/\//i.test(m) ||
    /[A-Za-z]:\\/.test(m);
  if (/[а-яё]/i.test(m) && !/[A-Z]{3,}_|::|Error:/.test(m) && !secretLike) return m;
  return 'нет соединения с сервером обновлений — проверьте интернет и попробуйте ещё раз';
}

module.exports = {
  createNetFetch,
  parseRetryAfterMs,
  RETRY_AFTER_CAP_MS,
  MAX_REDIRECTS,
  humanizeNetError,
};
