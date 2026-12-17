// delta-net.js — П9 2.2.8: распил delta-update.js без изменения поведения: single-range сеть, редиректы, общий
// дедлайн, проверки 206/Content-Range.
const http = require('node:http');
const https = require('node:https');
// biome-ignore format: компактно (лимит строк модуля, П28OH28)
const { deltaError, coerceSize, MAX_BLOCKMAP_BYTES, parseBlockMap, noteSwallowedSafe, bytesWord } = require('./delta-blockmap.js');
const { sanitizedFetchError, timeoutOption, snapshotOptions, parseContentRange } =
  require('./delta-opts.js');
const { parseRetryAfterMs } = require('./net-fetch-helpers.js'); // П26EJ-UV08: общий строгий Retry-After, модуль уже в build.files
const MAX_RANGE_BYTES = 1024 * 1024 * 1024;
// JM23-230: инжектированный fetch не получает credentials/fragment;
// blockmap — ещё и query (токен чужого файла), Range query сохраняет
// (подписанный CDN без него отдаёт 403).
function sanitizeFetchUrl(url, stripQuery) {
  let u;
  try {
    u = new URL(String(url));
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-url', 'некорректный URL загрузки');
  }
  u.username = '';
  u.password = '';
  u.hash = '';
  if (stripQuery) u.search = '';
  return u.toString();
}
// ---------- Сеть: один Range, редиректы GitHub, общий дедлайн ----------
// Возвращает {status, buffer, total, contentRange}. Range-заголовок сохраняется при редиректах (GitHub Releases
// 302 -> подписанный CDN). Тело больше maxBytes — ошибка, а не молчаливая обрезка. onChunk(delta) зовётся на
// каждый кусок тела для честного прогресса.
function defaultFetchBuffer(url, opts) {
  let o;
  try {
    // Снимок опций одним чтением каждого поля (getter не расходится между проверкой и запросом). GA04-230:
    // 'false' не включает http.
    o = snapshotOptions(
      opts,
      'timeoutMs maxBytes rangeStart rangeEnd allowHttp allowedRedirectHosts signal onChunk',
    );
  } catch (e) {
    return Promise.reject(e); // GK18-230: reject, не синхронный throw
  }
  // FV22/GK26-230: true/NaN/<=0 — дефолт, числовая строка — значение.
  const timeoutMs = timeoutOption(o.timeoutMs, 180000);
  // ПДНЕТ230: без явного лимита тело не качается в память без предела (раньше Infinity); явный Infinity — тоже
  // не лимит, а ошибка опции. FV23: maxBytes — только целое >= 0: 1.5/true/'1' — bad-option до запроса, а не
  // молчаливое приведение Number().
  const maxBytes = o.maxBytes == null ? 64 * 1024 * 1024 : o.maxBytes;
  const hasRange = o.rangeStart != null || o.rangeEnd != null;
  return new Promise((resolve, reject) => {
    let settled = false;
    let currentReq = null;
    let deadlineTimer = null;
    // DE01/DE02: fail/done/settle определены ДО таймера и подписки на signal; бросающий signal
    // (add/removeEventListener) — отклонение промиса, а не crash main из таймера (TDZ) или обработчика req
    // error.
    const settle = () => {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      try {
        if (o.signal && typeof o.signal.removeEventListener === 'function') {
          o.signal.removeEventListener('abort', onAbort);
        }
      } catch (_e) {
        /* битый signal не мешает settle */ noteSwallowedSafe(_e);
      }
    };
    const finish = (fn, v) => {
      if (!settled) {
        settled = true;
        settle();
        fn(v);
      }
    };
    const fail = (err) => finish(reject, err);
    const done = (value) => finish(resolve, value);
    const onAbort = () => {
      const err = deltaError('aborted', 'загрузка отменена');
      try {
        if (currentReq) currentReq.destroy(err);
      } catch (_e) {
        noteSwallowedSafe(_e);
      }
      fail(err);
    };
    // Абсолютный дедлайн всей операции, включая редиректы и капающее тело: req.setTimeout — лишь неактивность
    // сокета, slow-drip (байт/50 мс) его обходил и тянул загрузку часами. Таймер с владельцем: гасится при
    // любом settle.
    deadlineTimer = setTimeout(() => {
      const err = deltaError('timeout', 'таймаут загрузки ' + Math.round(timeoutMs / 1000) + ' с');
      try {
        if (currentReq) currentReq.destroy(err);
      } catch (_e) {
        noteSwallowedSafe(_e);
      }
      fail(err);
    }, timeoutMs);
    try {
      // EG06/07-230: уже отменённый signal — отказ до attempt, даже если у signal нет addEventListener (fake из
      // main).
      if (o.signal?.aborted) {
        fail(deltaError('aborted', 'загрузка отменена'));
        return;
      }
      if (o.signal && typeof o.signal.addEventListener === 'function') {
        o.signal.addEventListener('abort', onAbort, { once: true });
      }
    } catch (_e) {
      noteSwallowedSafe(_e);
      fail(deltaError('aborted', 'signal загрузки битый'));
      return;
    }
    // FV25: битый Range классифицируется раньше maxBytes: инверсия диапазона давала отрицательный maxBytes и
    // код bad-option.
    if (
      hasRange &&
      (!Number.isSafeInteger(o.rangeStart) ||
        !Number.isSafeInteger(o.rangeEnd) ||
        o.rangeStart < 0 ||
        o.rangeEnd < o.rangeStart)
    ) {
      fail(deltaError('bad-range', 'некорректный диапазон Range'));
      return;
    }
    if (hasRange && o.rangeEnd - o.rangeStart + 1 > MAX_RANGE_BYTES) {
      fail(deltaError('range-too-large', 'диапазон Range больше лимита')); // GA07-230
      return;
    }
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
      fail(deltaError('bad-option', 'maxBytes должен быть неотрицательным целым'));
      return;
    }
    if (o.onChunk != null && typeof o.onChunk !== 'function') {
      fail(deltaError('bad-option', 'onChunk должен быть функцией')); // GK35-230
      return;
    }
    // AE6: редирект — только на тот же хост или внутри GitHub-семейства (github.com -> *.githubusercontent.com
    // подписанный CDN). Allowlist main проверял только стартовый URL, 302 уводил на чужой хост.
    let initialHost = null;
    let initialProtocol = null;
    let initialPort = null;
    const effectivePort = (u) => u.port || (u.protocol === 'https:' ? '443' : '80');
    // GK29/30-230: хвостовая точка — тот же хост (example.com. == example.com).
    const normHost = (h) =>
      String(h || '')
        .toLowerCase()
        .replace(/\.$/, '');
    const githubFamily = (host) =>
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com');
    const redirectAllowed = (next) => {
      if (initialProtocol === 'https:' && next.protocol !== 'https:') return false;
      // DE27: тот же хост на другом порту — другой origin, автоматически не доверяем (явный
      // allowedRedirectHosts ниже — осознанное доверие). FV20: http->https апгрейд того же хоста с дефолтных
      // портов (80->443) — тот же origin по смыслу, а не чужой порт.
      const upgrade =
        initialProtocol === 'http:' &&
        next.protocol === 'https:' &&
        initialPort === '80' &&
        effectivePort(next) === '443';
      const samePort = effectivePort(next) === initialPort || upgrade;
      const nextHost = normHost(next.hostname);
      if (nextHost === initialHost && samePort) return true;
      if (githubFamily(initialHost) && githubFamily(nextHost) && samePort) return true;
      const extra = Array.isArray(o.allowedRedirectHosts) ? o.allowedRedirectHosts : [];
      return extra.some((h) => {
        if (typeof h !== 'string') return false;
        let entry = h.trim().toLowerCase();
        if (!entry || /[\s/?#@\\]/.test(entry)) return false;
        // FV21: явный wildcard '*.example.com' — только поддомены.
        const wildcard = entry.startsWith('*.');
        if (wildcard) entry = entry.slice(2);
        // GK31-230: запись с портом ('cdn.example.com:8443', '[::1]:8443') доверяет только этому порту, а не
        // молча никому.
        let port = null;
        let hostPart = entry;
        const bracket = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(entry);
        const withPort = bracket ? null : /^(.+):(\d{1,5})$/.exec(entry);
        if (bracket) {
          hostPart = bracket[1];
          port = bracket[2] || null;
        } else if (withPort) {
          hostPart = withPort[1];
          port = withPort[2];
        }
        if (port != null && (+port < 1 || +port > 65535)) return false;
        if (port != null && effectivePort(next) !== String(+port)) return false;
        // GK32-230: IDN-запись нормализуем в punycode через URL-парсер.
        let host;
        try {
          host = normHost(
            new URL('https://' + (bracket ? '[' + hostPart + ']' : hostPart)).hostname,
          );
        } catch (_e) {
          noteSwallowedSafe(_e);
          return false;
        }
        host = host.replace(/^\[|\]$/g, '');
        if (!host || !/^[a-z0-9.:-]+$/.test(host) || host.startsWith('.') || host.includes('..'))
          return false;
        if (wildcard) return host.includes('.') && nextHost.endsWith('.' + host); // '*.com' — не весь .com
        if (nextHost === host) return true;
        // FV19: запись без точки — только точный хост, не суффикс.
        return host.includes('.') && nextHost.endsWith('.' + host);
      });
    };
    const attempt = (currentUrl, redirectsLeft) => {
      if (settled) return;
      let u;
      try {
        u = new URL(currentUrl);
      } catch {
        // AE4b: сырой URL (с credentials) в ошибку/логи не кладём.
        fail(deltaError('bad-url', 'некорректный URL'));
        return;
      }
      if (u.protocol !== 'https:' && !(o.allowHttp && u.protocol === 'http:')) {
        fail(deltaError('bad-url', 'нужен https URL'));
        return;
      }
      if (initialHost == null) {
        initialHost = normHost(u.hostname);
        initialProtocol = u.protocol;
        initialPort = effectivePort(u);
      }
      // Credentials из URL в запрос не тащим.
      u.username = '';
      u.password = '';
      u.hash = ''; // JM23-230
      currentUrl = u.toString();
      const headers = { 'User-Agent': 'BlitzStats-Delta', Accept: '*/*' };
      if (hasRange) {
        headers.Range = 'bytes=' + o.rangeStart + '-' + o.rangeEnd;
      }
      const lib = u.protocol === 'https:' ? https : http;
      let req;
      try {
        req = lib.get(currentUrl, { headers }, (res) => {
          // Любой битый ответ сервера — честная ошибка, не crash main: обработчик целиком под try/catch (битый
          // Location 302 раньше бросал new URL вне try -> uncaughtException).
          try {
            handleResponse(res, currentUrl, redirectsLeft, req);
          } catch (e) {
            fail(sanitizedFetchError(e, 'bad-response', 'битый ответ сервера'));
          }
        });
      } catch (_e) {
        noteSwallowedSafe(_e);
        fail(deltaError('bad-url', 'запрос не стартовал'));
        return;
      }
      currentReq = req;
      // IF02-230: ошибка убитого тела редиректа не хоронит следующий хоп.
      req.on('error', (e) => {
        if (currentReq === req) fail(sanitizedFetchError(e, 'network', 'сетевая ошибка загрузки'));
      });
    };
    const handleResponse = (res, currentUrl, redirectsLeft, req) => {
      // IF01/IF02/IF17-230: нечитаемое тело не дренируем resume() — рвём соединение.
      const killBody = () => {
        res.destroy();
        if (req) req.destroy();
      };
      // ПДНЕТ230: за Location идём только у настоящих редиректов; 304 Not Modified с Location раньше уводил на
      // чужой URL.
      const isRedirect = [301, 302, 303, 307, 308].includes(res.statusCode);
      if (isRedirect && res.headers.location) {
        killBody();
        if (redirectsLeft <= 0) {
          fail(deltaError('too-many-redirects', 'слишком много редиректов'));
          return;
        }
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, currentUrl);
        } catch {
          fail(deltaError('bad-redirect', 'битый Location редиректа от сервера'));
          return;
        }
        if (nextUrl.protocol !== 'https:' && !(o.allowHttp && nextUrl.protocol === 'http:')) {
          fail(deltaError('bad-url', 'редирект на чужую схему запрещён'));
          return;
        }
        if (!redirectAllowed(nextUrl)) {
          // AE6: за чужим хостом не идём; честно возвращаем сам редирект без тела — вызывающий классифицирует
          // его как HTTP-ошибку.
          done({
            status: res.statusCode,
            buffer: Buffer.alloc(0),
            total: null,
            contentRange: null,
            retryAfterMs: parseRetryAfterMs(res.headers['retry-after']), // П26EJ-UV08
          });
          return;
        }
        attempt(nextUrl.toString(), redirectsLeft - 1);
        return;
      }
      // Тело буферизуется только у ожидаемого статуса: 200 на Range- запрос (сервер игнорирует Range и шлёт
      // файл целиком) и ошибки не должны съедать память/трафик до проверки статуса вызывающим.
      const expectedStatus = hasRange ? 206 : 200;
      if (res.statusCode !== expectedStatus) {
        killBody();
        // ПДНЕТ230: total/contentRange не теряем и на ошибках — 416 несёт реальный размер в Content-Range:
        // bytes */N.
        const parsed = parseContentRange(res);
        done({
          status: res.statusCode,
          buffer: Buffer.alloc(0),
          ...parsed,
          retryAfterMs: parseRetryAfterMs(res.headers['retry-after']),
        }); // П26EJ-UV08
        return;
      }
      // ПДНЕТ230: gzip на 206 — тело является сжатым срезом, а не байтами файла; ловилось только финальным
      // sha512 после всего.
      const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
      if (hasRange && encoding && encoding !== 'identity') {
        res.destroy();
        fail(deltaError('content-encoding', 'Range-ответ с Content-Encoding: ' + encoding));
        return;
      }
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) {
        res.destroy();
        fail(deltaError('response-too-large', 'ответ больше лимита ' + maxBytes));
        return;
      }
      const chunks = [];
      let received = 0;
      res.on('data', (chunk) => {
        if (settled) return;
        // GK36-230: не-Buffer кусок — coded отказ, не throw в обработчике.
        if (!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)) {
          fail(deltaError('bad-response', 'тело ответа не бинарное'));
          return;
        }
        received += chunk.byteLength;
        if (received > maxBytes) {
          // GK28-230: переполнение — отказ сразу: 'end' после него не превращает обрезанное тело в успешный
          // ответ.
          fail(deltaError('response-too-large', 'ответ больше лимита ' + maxBytes));
          try {
            req.destroy();
          } catch (_e) {
            noteSwallowedSafe(_e);
          }
          return;
        }
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        if (o.onChunk) {
          try {
            o.onChunk(chunk.byteLength);
          } catch (_e) {
            /* прогресс не роняет загрузку */ noteSwallowedSafe(_e);
          }
        }
      });
      res.on('error', (e) => fail(sanitizedFetchError(e, 'response-error', 'ответ оборван')));
      res.on('aborted', () => fail(deltaError('response-aborted', 'ответ оборван сервером')));
      res.on('end', () => {
        if (settled) return;
        try {
          const parsed = parseContentRange(res);
          done({ status: res.statusCode, buffer: Buffer.concat(chunks), ...parsed });
        } catch (e) {
          fail(sanitizedFetchError(e, 'bad-response', 'битый ответ сервера'));
        }
      });
    };
    try {
      attempt(String(url), 5);
    } catch (_e) {
      // GK27-230: url.toString бросает — coded reject, таймер гасится в fail.
      noteSwallowedSafe(_e);
      fail(deltaError('bad-url', 'некорректный URL'));
    }
  });
}
function defaultFetchRange(url, start, endInclusive, opts) {
  let o;
  try {
    o = snapshotOptions(opts, 'timeoutMs allowHttp onChunk signal allowedRedirectHosts');
  } catch (e) {
    return Promise.reject(e); // GK19-230
  }
  // FV25: инверсия/мусор диапазона — bad-range, а не bad-option от отрицательного maxBytes; отказ промисом, не
  // синхронный throw.
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(endInclusive) ||
    start < 0 ||
    endInclusive < start
  ) {
    return Promise.reject(deltaError('bad-range', 'некорректный диапазон Range'));
  }
  if (endInclusive - start + 1 > MAX_RANGE_BYTES)
    return Promise.reject(deltaError('range-too-large', 'диапазон Range больше лимита'));
  return defaultFetchBuffer(url, {
    rangeStart: start,
    rangeEnd: endInclusive,
    timeoutMs: o.timeoutMs,
    allowHttp: o.allowHttp,
    maxBytes: endInclusive - start + 1,
    onChunk: o.onChunk,
    signal: o.signal,
    allowedRedirectHosts: o.allowedRedirectHosts,
  });
}
// Один диапазон с проверками: 200 вместо 206 = Range недоступен (честный отказ, не «скачаем всё и
// притворимся»), обрезанный ответ и чужой Content-Range — ошибки, а не данные.
async function fetchRangeChecked(fetchRange, url, start, endInclusive, opts) {
  // FV24/GK20-230: снимок опций одним чтением, бросающий getter — coded.
  const o = snapshotOptions(
    opts,
    'expectedTotal allowHttp timeoutMs signal allowedRedirectHosts onChunk',
  );
  // GK22-230: expectedTotal — локальная константа; инжектированный fetchRange мутирует только копию опций,
  // проверку не отключает.
  const expectedTotal = o.expectedTotal;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(endInclusive) ||
    start < 0 ||
    endInclusive < start
  ) {
    throw deltaError('bad-range', 'некорректный диапазон Range: ' + start + '-' + endInclusive);
  }
  if (endInclusive - start + 1 > MAX_RANGE_BYTES)
    throw deltaError('range-too-large', 'диапазон Range больше лимита');
  // ПДНЕТ230: expectedTotal — только целое больше конца диапазона; 100.5 раньше проходил и сравнивался с таким
  // же дробным total.
  if (
    expectedTotal != null &&
    (!Number.isSafeInteger(expectedTotal) || expectedTotal <= endInclusive)
  ) {
    throw deltaError('bad-option', 'expectedTotal должен быть целым больше конца Range');
  }
  if (typeof fetchRange !== 'function') {
    throw deltaError('range-bad-response', 'fetchRange не функция');
  }
  if (o.onChunk != null && typeof o.onChunk !== 'function')
    throw deltaError('bad-option', 'onChunk должен быть функцией');
  let r;
  try {
    const raw = await fetchRange(sanitizeFetchUrl(url, false), start, endInclusive, { ...o });
    // EG08-230: поля ответа снимаем ОДИН раз в локальные: stateful getter (1-й read ok, 2-й бросает) не даёт
    // сырой Error без code.
    // DH0206D17-ZLY06: ответ-функция — тот же носитель полей, что объект (GK05).
    if (raw && (typeof raw === 'object' || typeof raw === 'function')) {
      const cr = raw.contentRange;
      r = {
        status: raw.status,
        buffer: raw.buffer,
        contentRange:
          cr && (typeof cr === 'object' || typeof cr === 'function')
            ? { start: cr.start, end: cr.end }
            : cr,
        total: raw.total,
        // П26EJ-UV08: Retry-After инжектированного fetchRange — числом
        // retryAfterMs или заголовком headers['retry-after'].
        retryAfterMs: (() => {
          const ra = raw.retryAfterMs;
          const hdrs = raw.headers;
          return (typeof ra === 'number' ||
            (typeof ra === 'string' &&
              /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(ra.trim()))) &&
            Number.isFinite(Number(ra)) &&
            Number(ra) > 0
            ? Math.min(Math.ceil(Number(ra)), 300000)
            : parseRetryAfterMs(
                hdrs && (typeof hdrs === 'object' || typeof hdrs === 'function')
                  ? hdrs['retry-after']
                  : null,
              );
        })(), // ПDH2254D16-ZKA04 retryAfterMs снимается один раз, flip-геттер пол повтора не теряет
      };
    } else {
      r = raw;
    }
    // EG08-230: ответ обязан быть стабильным объектом: второе чтение полей, бросающее/меняющее статус, — битый
    // ответ, а не данные.
    if (raw && (typeof raw === 'object' || typeof raw === 'function')) {
      if (
        raw.status !== r.status ||
        raw.total !== r.total ||
        (raw.buffer && r.buffer && raw.buffer.length !== r.buffer.length)
      )
        throw deltaError('range-bad-response', 'fetchRange вернул нестабильный ответ');
      void raw.buffer;
      void raw.contentRange;
    }
  } catch (e) {
    throw sanitizedFetchError(e, 'range-bad-response', 'fetchRange вернул ошибку');
  }
  // ПДНЕТ230: null/мусор от инжектированного fetchRange — deltaError с code, а не TypeError, ломающий
  // классификацию ошибок дельты.
  if (
    !r ||
    typeof r !== 'object' ||
    !Number.isSafeInteger(r.status) ||
    r.status < 100 ||
    r.status > 599
  ) {
    // ПDH2254D16-ZKA05 статус вне 100..599 — битый ответ, не выдуманный HTTP
    throw deltaError('range-bad-response', 'fetchRange вернул не ответ со статусом');
  }
  if (r.status === 200) {
    throw deltaError('range-unavailable', 'сервер не отдаёт Range (HTTP 200 вместо 206)');
  }
  if (r.status !== 206) {
    const err = deltaError('range-http-' + r.status, 'Range-запрос отклонён: HTTP ' + r.status);
    err.status = r.status;
    if (r.retryAfterMs != null) err.retryAfterMs = r.retryAfterMs; // П26EJ-UV08: пол повтора
    throw err;
  }
  // DH1426D16-ZDZ09: DataView/ArrayBuffer/типизированные массивы —
  // данные полной длины, как Uint8Array (NG08), не «undefined байтов».
  if (ArrayBuffer.isView(r.buffer) && !Buffer.isBuffer(r.buffer))
    r.buffer = Buffer.from(
      new Uint8Array(r.buffer.buffer, r.buffer.byteOffset, r.buffer.byteLength),
    ); // ПDH2254D16-ZKA06 копия, не alias view
  else if (r.buffer instanceof ArrayBuffer)
    r.buffer = Buffer.from(new Uint8Array(r.buffer)); // ПDH2254D16-ZKA06
  else if (Buffer.isBuffer(r.buffer)) r.buffer = Buffer.from(r.buffer); // ПDH2254D16-ZKA06 снимок байтов, мутация инжектированного буфера не видна
  if (!Buffer.isBuffer(r.buffer) || r.buffer.length !== endInclusive - start + 1) {
    const got = r.buffer && Number.isSafeInteger(r.buffer.length) ? r.buffer.length : 0;
    throw deltaError(
      'range-short',
      `Range-ответ обрезан: получено ${got} ${bytesWord(got)} из ${endInclusive - start + 1}`, // П28OH28
    );
  }
  // 206 без Content-Range — не доказательство среза (RFC 9110 §15.3.7); раньше чужой срез ловился лишь sha512 в конце.
  if (
    !r.contentRange ||
    !Number.isSafeInteger(r.contentRange.start) ||
    !Number.isSafeInteger(r.contentRange.end)
  ) {
    throw deltaError('range-content-range-missing', '206 без корректного Content-Range');
  }
  if (r.contentRange.start !== start || r.contentRange.end !== endInclusive) {
    throw deltaError(
      'range-mismatch',
      'Content-Range не совпал: ' +
        r.contentRange.start +
        '-' +
        r.contentRange.end +
        ', ждали ' +
        start +
        '-' +
        endInclusive,
    );
  }
  // ПДНЕТ230: total, если назван, — целое и больше конца диапазона всегда, а не только при expectedTotal
  // (total=2 при end=3 — невозможный размер файла).
  if (r.total != null && (!Number.isSafeInteger(r.total) || r.total <= endInclusive)) {
    throw deltaError('range-total-mismatch', 'невозможный total в Content-Range: ' + r.total);
  }
  if (expectedTotal != null && r.total == null) {
    throw deltaError('range-total-missing', '206 без полного размера файла в Content-Range');
  }
  if (expectedTotal != null && r.total !== expectedTotal) {
    throw deltaError(
      'range-total-mismatch',
      'размер файла на сервере ' + r.total + ', в подписанном канале ' + expectedTotal,
    );
  }
  return r;
}
// Скачивание blockmap новой версии с проверкой размера из канала (blockMapSize), если канал его несёт.
async function fetchBlockMap(url, opts) {
  const o = snapshotOptions(
    opts,
    'fetchBuffer expectedSize timeoutMs allowHttp allowedRedirectHosts signal',
  ); // GK21-230
  // FA06: не-функция fetchBuffer — deltaError с code, не сырой TypeError.
  if (o.fetchBuffer != null && typeof o.fetchBuffer !== 'function') {
    throw deltaError('blockmap-bad-response', 'fetchBuffer не функция');
  }
  const fetchBuffer = o.fetchBuffer || defaultFetchBuffer;
  const expectedSize = o.expectedSize == null ? null : coerceSize(o.expectedSize);
  if (o.expectedSize != null && expectedSize == null) {
    throw deltaError('bad-option', 'expectedSize blockmap должен быть положительным целым');
  }
  let rawR;
  try {
    rawR = await fetchBuffer(sanitizeFetchUrl(url, true), {
      timeoutMs: timeoutOption(o.timeoutMs, 60000), // GK26-230
      allowHttp: o.allowHttp,
      maxBytes: MAX_BLOCKMAP_BYTES,
      // DE03: allowlist редиректов и отмена не теряются в цепочке.
      allowedRedirectHosts: o.allowedRedirectHosts,
      signal: o.signal,
    });
  } catch (e) {
    throw sanitizedFetchError(e, 'blockmap-fetch-failed', 'blockmap не скачался'); // GA05-230
  }
  // EG08-230: снимок полей один раз, как в fetchRangeChecked.
  let r = rawR;
  try {
    if (rawR && (typeof rawR === 'object' || typeof rawR === 'function'))
      // ZLY06
      r = {
        status: rawR.status,
        buffer: rawR.buffer,
        retryAfterMs: (() => {
          const ra = rawR.retryAfterMs;
          const hdrs = rawR.headers;
          return (typeof ra === 'number' ||
            (typeof ra === 'string' &&
              /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(ra.trim()))) &&
            Number.isFinite(Number(ra)) &&
            Number(ra) > 0
            ? Math.min(Math.ceil(Number(ra)), 300000)
            : parseRetryAfterMs(
                hdrs && (typeof hdrs === 'object' || typeof hdrs === 'function')
                  ? hdrs['retry-after']
                  : null,
              );
        })(), // ПDH2254D16-ZKA04 снимок один раз, как Range-путь
      }; // П26EJ-UV08 + DH1426D16-ZDZ08 заголовок, как Range-путь
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('blockmap-bad-response', 'fetchBuffer вернул битый ответ');
  }
  // AE5d: null/мусор от fetchBuffer — deltaError с code, не TypeError. П28NG28-NG08 ниже.
  // DH1426D16-ZDZ09: тот же канон бинарного тела, что Range-путь.
  if (r && ArrayBuffer.isView(r.buffer) && !Buffer.isBuffer(r.buffer))
    r.buffer = Buffer.from(
      new Uint8Array(r.buffer.buffer, r.buffer.byteOffset, r.buffer.byteLength),
    ); // ПDH2254D16-ZKA06 копия, не alias view
  else if (r && r.buffer instanceof ArrayBuffer)
    r.buffer = Buffer.from(new Uint8Array(r.buffer)); // ПDH2254D16-ZKA06
  else if (r && Buffer.isBuffer(r.buffer)) r.buffer = Buffer.from(r.buffer); // ПDH2254D16-ZKA06
  if (
    !r ||
    typeof r !== 'object' ||
    !Number.isSafeInteger(r.status) ||
    r.status < 100 ||
    r.status > 599 || // ПDH2254D16-ZKA05
    !Buffer.isBuffer(r.buffer)
  ) {
    throw deltaError('blockmap-bad-response', 'fetchBuffer вернул не ответ со статусом и телом');
  }
  if (r.status !== 200) {
    const err = deltaError('blockmap-http-' + r.status, 'blockmap не скачался: HTTP ' + r.status);
    err.status = r.status;
    if (r.retryAfterMs != null) err.retryAfterMs = r.retryAfterMs; // П26EJ-UV08
    throw err;
  }
  if (expectedSize != null && r.buffer.length !== expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      `blockmap ${r.buffer.length} ${bytesWord(r.buffer.length)}, канал обещает ${expectedSize} ${bytesWord(expectedSize)}`, // П28OH28
    );
  }
  return { buffer: r.buffer, blockMap: parseBlockMap(r.buffer) };
}
module.exports = Object.freeze({
  defaultFetchBuffer,
  defaultFetchRange,
  fetchRangeChecked,
  fetchBlockMap,
});
