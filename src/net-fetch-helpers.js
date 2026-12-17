// net-fetch-helpers.js — чистые хелперы net-fetch.js: константы,
// ошибки, Retry-After, URL/редиректы, декодеры Content-Encoding,
// keep-alive агент, санитайз ошибок гейта, дедлайн, humanizeNetError.
// Вынесено дословно из net-fetch.js (распил порция 7, 978 строк при
// baseline 738) ради ratchet ≤600; net-fetch.js реэкспортирует
// parseRetryAfterMs/RETRY_AFTER_CAP_MS/MAX_REDIRECTS/humanizeNetError,
// публичный API прежний. Без состояния и без Electron.
const zlib = require('node:zlib');
const { Transform } = require('node:stream');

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

// ПЛИМ230: локальный rate-limit — очередь WG-гейта глубже бюджета
// запроса. statusCode 429: классификаторы main относят к rate-limit
// (retryable, backoff 2/8/30 с), retryAfterMs — пол повтора.
function localRateLimitError(retryAfterMs) {
  const e = new Error('HTTP 429: local rate gate queue');
  e.code = 'WG_RATE_LIMIT_LOCAL';
  e.statusCode = 429;
  // DH1619-KF03: остаток паузы лимита честно доходит до вызывающего.
  // DH1404D16-ZDU04: каноническая числовая строка срока гейта — то же
  // число, а не отсутствие срока с дефолтом.
  const retryNum =
    typeof retryAfterMs === 'string' && /^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(retryAfterMs.trim())
      ? Number(retryAfterMs.trim())
      : retryAfterMs;
  e.retryAfterMs =
    typeof retryNum === 'number' && Number.isFinite(retryNum) && retryNum > 0
      ? Math.min(Math.ceil(retryNum), 300000)
      : 22000; // отказ гейта без срока: дренаж полной очереди 200 ждущих по ~110 мс, не шторм повторов
  return e;
}

function abortedError() {
  // ПDH0126D16-TC01: явная отмена вызывающего — AbortError/ABORT_ERR,
  // не «Нет сети»: офлайн/backoff/повтор по отмене не ставятся.
  const e = new Error('aborted');
  e.name = 'AbortError';
  e.code = 'ABORT_ERR';
  return e;
}
// Настоящий обрыв посреди тела/до ответа — сетевая ошибка, не отмена.
function bodyAbortedError() {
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
  if (/^\d+$/.test(text)) {
    ms = Number(text) * 1000;
  } else {
    // CT28/CT29/FQ21/GF19-230: настоящая HTTP-дата — существующий день,
    // валидное время, день недели совпадает с датой (Mon, 01 Jan 2027
    // не понедельник — заголовок битый, а не повод ждать).
    const monIdx = (n) => 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(n) / 3;
    const wdIdx = (n) => 'SunMonTueWedThuFriSat'.indexOf(n.slice(0, 3)) / 3;
    const MON = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
    const TIME = '(\\d{2}):(\\d{2}):(\\d{2})';
    let m = new RegExp(
      '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\\d{2}) ' + MON + ' (\\d{4}) ' + TIME + ' GMT$',
    ).exec(text);
    let q = m && [m[1], +m[2], monIdx(m[3]), +m[4], +m[5], +m[6], +m[7]];
    if (!q) {
      m = new RegExp(
        '^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\\d{2})-' +
          MON +
          '-(\\d{2}) ' +
          TIME +
          ' GMT$',
      ).exec(text);
      if (m)
        q = [m[1], +m[2], monIdx(m[3]), +m[4] + (+m[4] >= 70 ? 1900 : 2000), +m[5], +m[6], +m[7]];
    }
    if (!q) {
      m = new RegExp(
        '^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ' + MON + ' ([ \\d]\\d) ' + TIME + ' (\\d{4})$',
      ).exec(text);
      if (m) q = [m[1], +m[3], monIdx(m[2]), +m[7], +m[4], +m[5], +m[6]];
    }
    // IF12-230: високосная секунда :60 — только 23:59:60, не 12:00:60.
    if (
      q &&
      q[4] <= 23 &&
      q[5] <= 59 &&
      (q[6] < 60 || (q[6] === 60 && q[4] === 23 && q[5] === 59))
    ) {
      // П28LP28-LP03 секунда 61..99 — битый заголовок, не 23:59:59
      const dt = new Date(Date.UTC(q[3], q[2], q[1]));
      if (
        dt.getUTCFullYear() === q[3] &&
        dt.getUTCMonth() === q[2] &&
        dt.getUTCDate() === q[1] &&
        dt.getUTCDay() === wdIdx(q[0])
      ) {
        ms =
          Date.UTC(q[3], q[2], q[1], q[4], q[5], Math.min(q[6], 59)) +
          (q[6] === 60 ? 1000 : 0) -
          (nowMs == null ? Date.now() : nowMs);
      }
    }
  }
  if (ms == null || Number.isNaN(ms)) return null;
  if (ms <= 0) return 0; // П28NM28-NM10 прошедшая дата Retry-After — «уже можно», как числовой 0
  return Math.min(RETRY_AFTER_CAP_MS, Math.max(RETRY_AFTER_MIN_MS, ms));
}

function httpError(res, bodyText) {
  // Код WG из тела ошибки (REQUEST_LIMIT_EXCEEDED и т.п.) не выбрасываем:
  // классификатор по нему отличает лимит от голого HTTP-статуса.
  let wgCode = '';
  try {
    const parsed = JSON.parse(String(bodyText || '').replace(/^\uFEFF+/, ''));
    // П25DG-RP01: одна нормализация кода WG на транспортной границе — trim,
    // верхний регистр, error-строка и error.message одинаково; дальше только
    // канонический код (FQ15: произвольный серверный токен не проходит).
    const rawMsg =
      parsed && typeof parsed.error === 'string'
        ? parsed.error
        : parsed && parsed.error && typeof parsed.error.message === 'string'
          ? parsed.error.message
          : '';
    const rawCode = rawMsg.trim().toUpperCase();
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(rawCode)) wgCode = rawCode;
  } catch (_e) {
    // FQ16-230: тело обрезано капом — код WG достаём из начала как есть.
    const m =
      /^\s*\{\s*(?:"status"\s*:\s*"\s*error\s*"\s*,\s*)?"error"\s*:\s*(?:"\s*([A-Za-z][A-Za-z0-9_]{2,63})\s*"|\{\s*(?:"[A-Za-z_]+"\s*:\s*(?:\d+|"[^"]*")\s*,\s*)*"message"\s*:\s*"\s*([A-Za-z][A-Za-z0-9_]{2,63})\s*")/.exec(
        String(bodyText || ''),
      ); // ПDH0126D16-TC04+ПDH1849D16-ZGW03 только форма ошибки WG, не чужой вложенный message
    if (m) wgCode = (m[1] || m[2]).toUpperCase(); // П25DG-RP01
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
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
  // IF05-230: fragment не уходит ни в запрос, ни в rateGate (логи/ключи).
  url.hash = '';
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
  next.hash = ''; // IF05-230
  // IF11-230: хвостовая точка — тот же хост (localhost. == localhost).
  const normHost = (h) =>
    String(h || '')
      .toLowerCase()
      .replace(/\.$/, '');
  const effPort = (u) => u.port || (u.protocol === 'https:' ? '443' : '80');
  const sameOrigin =
    next.protocol === current.protocol &&
    normHost(next.hostname) === normHost(current.hostname) &&
    effPort(next) === effPort(current);
  let reason = null;
  if (next.protocol !== 'http:' && next.protocol !== 'https:') reason = 'unsupported scheme';
  else if (next.username || next.password) reason = 'url credentials not allowed';
  else if (current.protocol === 'https:' && next.protocol === 'http:') reason = 'https downgrade';
  else if (!sameOrigin) reason = 'cross-origin';
  if (reason) {
    const err = new Error('redirect refused: ' + reason);
    err.code = 'EREDIRECT';
    throw err;
  }
  return next;
}

// IF10-230: Content-Encoding: deflate серверы шлют и zlib-обёрткой, и
// raw deflate. Пробуем оба; тело уже ограничено капом сжатого потока.
function createDeflateDecoder() {
  // JP09-230: inflate потоком с капом вывода (maxBody+1: downstream
  // честно скажет too large), а не inflateSync целиком: 61 КБ бомбы
  // не разворачиваются в 60 МБ до капа тела. Сжатый вход тоже капим.
  const chunks = [];
  let compressed = 0;
  const outCap = FETCH_MAX_BODY_BYTES + 1;
  return new Transform({
    transform(chunk, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (compressed <= FETCH_MAX_BODY_BYTES + COMPRESSED_SLACK_BYTES) {
        chunks.push(buf);
        compressed += buf.length;
      }
      cb();
    },
    flush(cb) {
      const buf = Buffer.concat(chunks);
      const attempt = (raw) => {
        const stream = raw ? zlib.createInflateRaw() : zlib.createInflate();
        const out = [];
        let total = 0;
        let done = false;
        const finish = (err) => {
          if (done) return;
          done = true;
          stream.destroy();
          if (err && total === 0 && !raw) return attempt(true);
          if (err) return cb(err);
          if (total) this.push(Buffer.concat(out));
          cb();
        };
        stream.on('data', (c) => {
          if (total < outCap) {
            out.push(c.subarray(0, outCap - total));
            total += Math.min(c.length, outCap - total);
          }
          if (total >= outCap) finish(null);
        });
        stream.on('end', () => finish(null));
        stream.on('error', finish);
        stream.end(buf);
      };
      attempt(false);
    },
  });
}

// Декодеры по Content-Encoding. Токены в заголовке — порядок
// применения кодировок, снимаются в обратном порядке. Неизвестная
// кодировка — честная ошибка без значения заголовка, а не мусор.
function decodersFor(contentEncoding) {
  if (!contentEncoding) return [];
  // LI12-230: не-строка без toString — честная ошибка кодировки,
  // не сырой TypeError; массив строк заголовка — как раньше, join.
  const header = Array.isArray(contentEncoding)
    ? contentEncoding.every((x) => typeof x === 'string')
      ? contentEncoding.join(',')
      : null
    : typeof contentEncoding === 'string'
      ? contentEncoding
      : null;
  if (header == null) throw new Error('unsupported content-encoding');
  const tokens = header
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .reverse();
  // GF11-230: кап числа кодировок — 50x gzip не строит 50 декодеров.
  // IF09-230: identity — no-op и в кап не входит (identity x5 валиден).
  if (tokens.filter((t) => t !== 'identity').length > 4)
    throw new Error('unsupported content-encoding');
  const streams = [];
  for (const token of tokens) {
    if (token === 'identity') continue;
    else if (token === 'gzip' || token === 'x-gzip') streams.push(zlib.createGunzip());
    else if (token === 'deflate') streams.push(createDeflateDecoder());
    else if (token === 'br') streams.push(zlib.createBrotliDecompress());
    else {
      for (const s of streams) s.destroy();
      throw new Error('unsupported content-encoding');
    }
  }
  return streams;
}

// ОПТ230: явные keep-alive агенты. Честно: Node >= 19 и так держит
// keepAlive в globalAgent, поэтому handshake на каждый запрос к WG
// уже не платился. Явный агент даёт то, чего globalAgent не даёт:
// потолок сокетов и независимость от мутаций globalAgent чужим
// кодом/зависимостями. maxSockets ограничен: WG
// rate-gate 10/с, больше 8 параллельных сокетов не нужно, а лишние
// свободные сокеты — лишняя память/файловые дескрипторы. Агент
// создаётся только у настоящих http/https (фейки в тестах без
// Agent получают прежнее поведение — agent: undefined).
// Сокет возвращается в пул только после полного чтения тела —
// это уже гарантировано путями succeed/fail выше по стеку:
// битое/оборванное тело уничтожает req, такой сокет в пул не идёт.
function keepAliveAgent(lib) {
  try {
    if (lib && typeof lib.Agent === 'function') {
      return new lib.Agent({
        keepAlive: true,
        keepAliveMsecs: 1000,
        maxSockets: 8,
        maxFreeSockets: 4,
      });
    }
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  return undefined;
}

// FQ19/GF09/GF10-230: ошибка гейта/проверки лимита с URL/ключом —
// в том числе в cause-цепочке — наружу не propaguje; чистая ошибка
// пробрасывается как есть.
function sanitizeGateError(e) {
  const secretRe =
    /https?:\/\/|application_id|access_token|token|secret|password|api[_-]?key|session|cookie|bearer|jwt|auth(?!or)|\bkey\s*[:=]|[A-Za-z0-9_-]{24,}/i; // KX24-230 + фаза 14 (338): голое key=
  // LI01-230: имя ключа само — признак секрета (password:'hunter2',
  // application_id:12345678 числом), счётчики tokenCount — не секрет.
  const secretKeyRe =
    /password|passwd|passphrase|secret|api[_-]?key|application_id|access[_-]?token|refresh[_-]?token|token|private[_-]?key|license[_-]?key|session|cookie|bearer|jwt|credential|hwid|auth(?!or)|\bkey\b/i;
  // JP03-JP05-230: итеративный скан без лимита глубины (кап узлов —
  // превышение = грязно), Map/Set и non-enumerable/symbol свойства:
  // секрет не прячется за depth>20, Map или enumerable:false.
  const seen = new Set();
  const stack = [e];
  let dirty = false;
  let nodes = 0;
  while (stack.length && !dirty) {
    const v = stack.pop();
    if (typeof v === 'string') {
      if (secretRe.test(v)) dirty = true;
      continue;
    }
    if (typeof v === 'symbol') {
      if (v.description && secretRe.test(v.description)) dirty = true;
      continue;
    }
    /* DH2326D16-ZKK03 непросканированное — грязно: SharedArrayBuffer
       сканируется как ArrayBuffer, хвост за капом 100000 — грязно,
       WeakMap/WeakSet/Promise не перечисляются — грязно. */
    if (v && (v instanceof WeakMap || v instanceof WeakSet || v instanceof Promise)) {
      dirty = true;
      continue;
    }
    // LI01-230: байты Buffer/Uint8Array сканируются как текст.
    if (
      ArrayBuffer.isView(v) ||
      v instanceof ArrayBuffer ||
      (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer)
    ) {
      if (v.byteLength > 100000) dirty = true;
      const bytes = ArrayBuffer.isView(v)
        ? new Uint8Array(v.buffer, v.byteOffset, Math.min(v.byteLength, 100000))
        : new Uint8Array(v, 0, Math.min(v.byteLength, 100000));
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192)
        text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      if (secretRe.test(text)) dirty = true;
      continue;
    }
    if (!v || (typeof v !== 'object' && typeof v !== 'function') || seen.has(v))
      continue; /* DH2326D16-ZKK03 свойства функции сканируются, как объекта */
    seen.add(v);
    if (++nodes > 10000) {
      dirty = true;
      break;
    }
    try {
      if (v instanceof Map || v instanceof Set) {
        for (const item of v) {
          if (Array.isArray(item)) stack.push(item[0], item[1]);
          else stack.push(item);
          if (stack.length > 20000) {
            dirty = true;
            break;
          }
        }
        if (dirty) break;
      }
      for (const k of Reflect.ownKeys(v)) {
        if (k === 'stack') continue; // стек — не данные ошибки
        if (typeof k === 'string' && secretKeyRe.test(k) && !/count$/i.test(k)) dirty = true;
        if (typeof k === 'symbol' && k.description && secretRe.test(k.description)) dirty = true;
        stack.push(v[k]);
      }
      if (v instanceof Error) stack.push(v.message, v.cause);
    } catch (_e2) {
      dirty = true;
    }
  }
  // DH1404D16-ZDU03: диапазоны ошибки гейта/предиката капится, как у
  // транспортной (LI02); строковые формы синка читаются по смыслу.
  const numField = (v) =>
    typeof v === 'string' && /^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())
      ? Number(v.trim())
      : v;
  let statusCode = null;
  let retryAfterMs = null;
  let rangeBad = false;
  try {
    if (e && e.statusCode != null) {
      if (typeof e.statusCode !== 'number') rangeBad = true;
      const sc = numField(e.statusCode);
      if (Number.isInteger(sc) && sc >= 100 && sc <= 599) statusCode = sc;
      else rangeBad = true;
    }
    if (e && e.retryAfterMs != null) {
      if (typeof e.retryAfterMs !== 'number') rangeBad = true;
      const ra = numField(e.retryAfterMs);
      if (Number.isFinite(ra) && ra >= 0 && ra <= RETRY_AFTER_CAP_MS) retryAfterMs = ra;
      else {
        rangeBad = true;
        if (Number.isFinite(ra)) retryAfterMs = Math.min(RETRY_AFTER_CAP_MS, Math.max(0, ra));
      }
    }
  } catch (_e2) {
    rangeBad = true;
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
  }
  if (!dirty && !rangeBad) return e;
  const clean = new Error(
    !dirty && typeof e?.message === 'string' ? e.message : 'rate gate failed',
  );
  try {
    if (typeof e?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(e.code)) clean.code = e.code;
    if (statusCode != null) clean.statusCode = statusCode;
    if (retryAfterMs != null) clean.retryAfterMs = retryAfterMs;
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(e?.wgErrorMessage || ''))
      clean.wgErrorMessage = e.wgErrorMessage;
    if (e?.name === 'AbortError' || e?.name === 'TimeoutError') clean.name = e.name;
  } catch (_e2) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
  }
  return clean;
}

// JP02-230: транспортная ошибка с URL/ключом наружу не идёт.
function sanitizeTransportError(err) {
  if (!err) return err;
  // LI02-230: диапазоны проверяются и у «чистой» ошибки: retryAfterMs
  // вне [0, cap] и statusCode вне 100-599 не уезжают вызывающему.
  let rangeBad = false;
  // DH1404D16-ZDU03: строковые формы синка statusCode/retryAfterMs
  // читаются по смыслу и капится тем же правилом, что ошибка гейта.
  const numFieldT = (v) =>
    typeof v === 'string' && /^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())
      ? Number(v.trim())
      : v;
  let statusCodeT = null;
  let retryAfterMsT = null;
  try {
    statusCodeT = numFieldT(err.statusCode);
    retryAfterMsT = numFieldT(err.retryAfterMs);
    rangeBad =
      (err.statusCode != null && typeof err.statusCode !== 'number') ||
      (err.retryAfterMs != null && typeof err.retryAfterMs !== 'number') ||
      (err.statusCode != null &&
        !(Number.isInteger(statusCodeT) && statusCodeT >= 100 && statusCodeT <= 599)) ||
      (err.retryAfterMs != null &&
        !(
          Number.isFinite(retryAfterMsT) &&
          retryAfterMsT >= 0 &&
          retryAfterMsT <= RETRY_AFTER_CAP_MS
        ));
  } catch (_e) {
    rangeBad = true;
  }
  if (!rangeBad && sanitizeGateError(err) === err) return err;
  const msg =
    typeof err.message === 'string' && sanitizeGateError(err.message) === err.message
      ? err.message
      : err.code === 'ETIMEDOUT'
        ? 'timeout'
        : 'network error';
  const clean = new Error(msg);
  try {
    if (typeof err.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(err.code)) clean.code = err.code;
    if (Number.isInteger(statusCodeT) && statusCodeT >= 100 && statusCodeT <= 599)
      clean.statusCode = statusCodeT; // DH1404D16-ZDU03
    if (Number.isFinite(retryAfterMsT))
      clean.retryAfterMs = Math.min(RETRY_AFTER_CAP_MS, Math.max(0, retryAfterMsT));
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(err.wgErrorMessage || ''))
      clean.wgErrorMessage = err.wgErrorMessage;
    if (err.name === 'AbortError' || err.name === 'TimeoutError') clean.name = err.name; // ПDH0126D16-TC01
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  return clean;
}

function deadlineFor(timeoutMs) {
  // JP11-230: Symbol/BigInt timeout — дефолт, не TypeError сравнения.
  const timeout =
    typeof timeoutMs === 'number' && timeoutMs > 0 && Number.isFinite(timeoutMs)
      ? timeoutMs
      : 12000;
  // Потолок 2^31-1: большее значение переполнило бы setTimeout в 1 мс.
  return Date.now() + Math.min(timeout, 2147483647);
}

// buyer-audit229: сырая сетевая ошибка (net::ERR_CERT_AUTHORITY_INVALID,
// ENOTFOUND, socket hang up…) — человеческим текстом для UI. Сырой код
// остаётся в логах вызывающего; сюда он не возвращается ни в каком виде.
const HUMANIZED_NET_MESSAGES = new Set([
  'не удалось проверить защищённое соединение (сертификат) — проверьте дату и время на компьютере и антивирус, затем попробуйте ещё раз',
  'нет соединения с сервером обновлений — проверьте интернет и попробуйте ещё раз',
  'сервер обновлений не ответил вовремя — проверьте интернет и попробуйте ещё раз',
  'соединение с сервером обновлений оборвалось — проверьте интернет и попробуйте ещё раз',
  'сервер временно ограничил запросы — подождите минуту и попробуйте ещё раз',
  'ключ отклонён — проверьте ключ в настройках и попробуйте ещё раз',
  'сервер не ответил вовремя — проверьте интернет и попробуйте ещё раз',
  'сервер обновлений временно недоступен — попробуйте позже',
  'сервер обновлений отклонил запрос — попробуйте позже',
]);
function humanizeNetError(raw) {
  // GF07-230: Object.create(null)/бросающий toString — не throw в UI.
  let m = '';
  try {
    m = String(raw == null ? '' : raw);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    m = '';
  }
  // ПEN4-230 (EN17): собственный человеческий текст идемпотентен —
  // «ключ отклонён…» не превращается в «нет соединения» из-за слова ключ.
  if (HUMANIZED_NET_MESSAGES.has(m)) return m;
  // IF13/IF14-230: классификация по code/statusCode, не только по тексту.
  let probe = m;
  try {
    if (raw && typeof raw === 'object') {
      const code = typeof raw.code === 'string' ? raw.code : '';
      const statusRawH = raw.statusCode != null ? raw.statusCode : raw.status; // П28MD28-MG03 статус только целое 100-599, 429.5/'999' — не HTTP
      const status =
        Number.isInteger(statusRawH) && statusRawH >= 100 && statusRawH <= 599
          ? statusRawH
          : typeof statusRawH === 'string' &&
              /^\d{3}$/.test(statusRawH.trim()) &&
              Number(statusRawH.trim()) >= 100 &&
              Number(statusRawH.trim()) <= 599
            ? Number(statusRawH.trim())
            : null;
      const wg = typeof raw.wgErrorMessage === 'string' ? raw.wgErrorMessage : '';
      probe = [code, status != null ? 'HTTP ' + status : '', wg, m].filter(Boolean).join(' ');
    }
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // AT02/AT03a-230: ошибки канала и целостности — не «нет интернета».
  // Собственный текст staging содержит stagingPercentage (17 символов)
  // и раньше попадал под secretLike, а sha512-mismatch уходил в общий
  // fallback: ошибка канала маскировалась под сеть пользователя.
  if (/stagingPercentage/i.test(probe)) {
    return 'в канале обновлений некорректный stagingPercentage — нужен целый процент от 0 до 100; обновление остановлено, обратитесь к разработчику';
  }
  if (/sha512|checksum mismatch|целостност/i.test(probe)) {
    return 'скачанный файл обновления не прошёл проверку целостности (sha512) — попробуйте ещё раз; если повторится, обратитесь к разработчику';
  }
  if (/подпись канала|signature.*(mismatch|invalid|failed)|bad-signature/i.test(probe)) {
    return 'подпись канала обновлений не сошлась — скачивание остановлено для безопасности, обратитесь к разработчику';
  }
  if (/ERR_CERT|CERT_|certificate|self.signed|unable to verify/i.test(probe)) {
    return 'не удалось проверить защищённое соединение (сертификат) — проверьте дату и время на компьютере и антивирус, затем попробуйте ещё раз';
  }
  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED|getaddrinfo/i.test(probe)) {
    return 'нет соединения с сервером обновлений — проверьте интернет и попробуйте ещё раз';
  }
  if (/ETIMEDOUT|ERR_TIMED_OUT|timed? ?out|таймаут/i.test(probe)) {
    return 'сервер обновлений не ответил вовремя — проверьте интернет и попробуйте ещё раз';
  }
  if (
    /ECONNREFUSED|ECONNRESET|ERR_CONNECTION|socket hang up|EPIPE|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|net::/i.test(
      probe, // LI03-230: code классифицируется как текст
    )
  ) {
    return 'соединение с сервером обновлений оборвалось — проверьте интернет и попробуйте ещё раз';
  }
  if (
    /HTTP\s*429(?!\d|\.\d)|(?<![A-Z0-9_])REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)*(?![A-Z0-9_])/i.test(
      probe,
    )
  ) {
    return 'сервер временно ограничил запросы — подождите минуту и попробуйте ещё раз';
  }
  if (
    /HTTP\s*40[13](?!\d|\.\d)|INVALID_APPLICATION_ID|APPLICATION_ID_NOT_SPECIFIED|INVALID_ACCESS_TOKEN/i.test(
      probe, // LI03-230: statusCode 401/403 — ключ отклонён
    )
  ) {
    return 'ключ отклонён — проверьте ключ в настройках и попробуйте ещё раз';
  }
  if (/HTTP\s*408(?!\d|\.\d)/i.test(probe)) {
    return 'сервер не ответил вовремя — проверьте интернет и попробуйте ещё раз';
  }
  if (/HTTP\s*5\d\d(?!\d|\.\d)|status code 5\d\d(?!\d|\.\d)/i.test(probe)) {
    return 'сервер обновлений временно недоступен — попробуйте позже';
  }
  if (/HTTP\s*4\d\d(?!\d|\.\d)|status code 4\d\d(?!\d|\.\d)/i.test(probe)) {
    return 'сервер обновлений отклонил запрос — попробуйте позже';
  }
  // ПСЕКР230: русский текст как есть — только без секретов/путей/URL:
  // «ошибка ключ abc123…» наружу с ключом не уходит.
  const secretLike =
    /(ключ|token|password|парол|secret|api[_-]?key|application_id|access_token|session|cookie|bearer|jwt|auth(?!or))/i.test(
      m,
    ) || // KX24-230
    /[A-Za-z0-9_-]{16,}/.test(m) ||
    // GF08-230: короткий токен (буквы+цифры, >=8) — тоже секретоподобен.
    /(?:^|[^A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/.test(
      m,
    ) ||
    /https?:\/\//i.test(m) ||
    /[A-Za-z]:\\/.test(m) ||
    // ПBN7: unix/UNC пути и e-mail наружу в UI не уходят.
    /\\\\[^\\\s]+\\/.test(m) ||
    /(^|\s)\/[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+/.test(m) ||
    /[^\s@]+@[^\s@]+\.[^\s@]+/.test(m) ||
    // IF15-230: IP и hostname в русский passthrough не проходят.
    /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(m) ||
    /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/i.test(m);
  if (/[а-яё]/i.test(m) && !/[A-Z]{3,}_|::|Error:/.test(m) && !secretLike) {
    // FQ14-230: длина и управляющие/bidi символы — не в UI/лог как есть.
    return m
      .replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
        /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300)
      .replace(/[\ud800-\udbff]$/, '');
  }
  return 'нет соединения с сервером обновлений — проверьте интернет и попробуйте ещё раз';
}

module.exports = {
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
};
