// delta-net.js — П9 2.2.8: распил delta-update.js без изменения поведения:
// single-range сеть, редиректы, общий дедлайн, проверки 206/Content-Range.

const http = require('node:http');
const https = require('node:https');
const { deltaError } = require('./delta-blockmap.js');

// ---------- Сеть: один Range, редиректы GitHub, общий дедлайн ----------
// Возвращает {status, buffer, total, contentRange}. Range-заголовок
// сохраняется при редиректах (GitHub Releases 302 -> подписанный CDN).
// Тело больше maxBytes — ошибка, а не молчаливая обрезка. onChunk(delta)
// зовётся на каждый кусок тела для честного прогресса.
function defaultFetchBuffer(url, opts) {
  const o = opts || {};
  const rawTimeout = Number(o.timeoutMs);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.min(60 * 60 * 1000, Math.max(1, Math.floor(rawTimeout)))
      : 180000;
  // ПДНЕТ230: без явного лимита тело не качается в память без предела
  // (раньше Infinity); явный Infinity — тоже не лимит, а ошибка опции.
  const maxBytes = o.maxBytes == null ? 64 * 1024 * 1024 : Number(o.maxBytes);
  const hasRange = o.rangeStart != null || o.rangeEnd != null;
  return new Promise((resolve, reject) => {
    let settled = false;
    let currentReq = null;
    // Абсолютный дедлайн всей операции, включая редиректы и капающее
    // тело: req.setTimeout — лишь неактивность сокета, slow-drip
    // (байт/50 мс) его обходил и тянул загрузку часами. Таймер с
    // владельцем: гасится при любом settle.
    const deadlineTimer = setTimeout(() => {
      const err = deltaError('timeout', 'таймаут загрузки ' + Math.round(timeoutMs / 1000) + ' с');
      if (currentReq) currentReq.destroy(err);
      fail(err);
    }, timeoutMs);
    const settle = () => {
      clearTimeout(deadlineTimer);
    };
    const fail = (err) => {
      if (!settled) {
        settled = true;
        settle();
        reject(err);
      }
    };
    const done = (value) => {
      if (!settled) {
        settled = true;
        settle();
        resolve(value);
      }
    };
    if (!Number.isFinite(maxBytes) || maxBytes < 0) {
      fail(deltaError('bad-option', 'maxBytes должен быть неотрицательным числом'));
      return;
    }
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
    // AE6: редирект — только на тот же хост или внутри GitHub-семейства
    // (github.com -> *.githubusercontent.com подписанный CDN). Allowlist
    // main проверял только стартовый URL, 302 уводил на чужой хост.
    let initialHost = null;
    let initialProtocol = null;
    const githubFamily = (host) =>
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com');
    const redirectAllowed = (next) => {
      if (initialProtocol === 'https:' && next.protocol !== 'https:') return false;
      if (next.hostname === initialHost) return true;
      if (githubFamily(initialHost) && githubFamily(next.hostname)) return true;
      const extra = Array.isArray(o.allowedRedirectHosts) ? o.allowedRedirectHosts : [];
      return extra.some(
        (h) => typeof h === 'string' && (next.hostname === h || next.hostname.endsWith('.' + h)),
      );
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
        initialHost = u.hostname;
        initialProtocol = u.protocol;
      }
      // Credentials из URL в запрос не тащим.
      u.username = '';
      u.password = '';
      currentUrl = u.toString();
      const headers = { 'User-Agent': 'BlitzStats-Delta', Accept: '*/*' };
      if (hasRange) {
        headers.Range = 'bytes=' + o.rangeStart + '-' + o.rangeEnd;
      }
      const lib = u.protocol === 'https:' ? https : http;
      let req;
      try {
        req = lib.get(currentUrl, { headers }, (res) => {
          // Любой битый ответ сервера — честная ошибка, не crash main:
          // обработчик целиком под try/catch (битый Location 302
          // раньше бросал new URL вне try -> uncaughtException).
          try {
            handleResponse(res, currentUrl, redirectsLeft, req);
          } catch (e) {
            fail(e?.code ? e : deltaError('bad-response', 'битый ответ сервера: ' + e.message));
          }
        });
      } catch (e) {
        fail(deltaError('bad-url', 'запрос не стартовал: ' + e.message));
        return;
      }
      currentReq = req;
      req.on('error', fail);
    };
    const parseContentRange = (res) => {
      const range = String(res.headers['content-range'] || '');
      let m = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/);
      if (m) {
        return {
          total: m[3] !== '*' ? Number(m[3]) : null,
          contentRange: { start: Number(m[1]), end: Number(m[2]) },
        };
      }
      // 416: Content-Range: bytes */12345 — реальный размер файла.
      m = range.match(/^bytes\s+\*\/(\d+)$/);
      if (m) return { total: Number(m[1]), contentRange: null };
      return { total: null, contentRange: null };
    };
    const handleResponse = (res, currentUrl, redirectsLeft, req) => {
      // ПДНЕТ230: за Location идём только у настоящих редиректов;
      // 304 Not Modified с Location раньше уводил на чужой URL.
      const isRedirect = [301, 302, 303, 307, 308].includes(res.statusCode);
      if (isRedirect && res.headers.location) {
        res.resume();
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
          // AE6: за чужим хостом не идём; честно возвращаем сам редирект
          // без тела — вызывающий классифицирует его как HTTP-ошибку.
          done({
            status: res.statusCode,
            buffer: Buffer.alloc(0),
            total: null,
            contentRange: null,
          });
          return;
        }
        attempt(nextUrl.toString(), redirectsLeft - 1);
        return;
      }
      // Тело буферизуется только у ожидаемого статуса: 200 на Range-
      // запрос (сервер игнорирует Range и шлёт файл целиком) и ошибки
      // не должны съедать память/трафик до проверки статуса вызывающим.
      const expectedStatus = hasRange ? 206 : 200;
      if (res.statusCode !== expectedStatus) {
        res.resume();
        // ПДНЕТ230: total/contentRange не теряем и на ошибках —
        // 416 несёт реальный размер в Content-Range: bytes */N.
        const parsed = parseContentRange(res);
        done({
          status: res.statusCode,
          buffer: Buffer.alloc(0),
          total: parsed.total,
          contentRange: parsed.contentRange,
        });
        return;
      }
      // ПДНЕТ230: gzip на 206 — тело является сжатым срезом, а не
      // байтами файла; ловилось только финальным sha512 после всего.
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
        received += chunk.length;
        if (received > maxBytes) {
          req.destroy(deltaError('response-too-large', 'ответ больше лимита ' + maxBytes));
          return;
        }
        chunks.push(chunk);
        if (o.onChunk) {
          try {
            o.onChunk(chunk.length);
          } catch (_e) {
            /* прогресс не роняет загрузку */
          }
        }
      });
      res.on('error', fail);
      res.on('aborted', () => fail(deltaError('response-aborted', 'ответ оборван сервером')));
      res.on('end', () => {
        const parsed = parseContentRange(res);
        done({
          status: res.statusCode,
          buffer: Buffer.concat(chunks),
          total: parsed.total,
          contentRange: parsed.contentRange,
        });
      });
    };
    attempt(String(url), 5);
  });
}

function defaultFetchRange(url, start, endInclusive, opts) {
  const o = opts || {};
  return defaultFetchBuffer(url, {
    rangeStart: start,
    rangeEnd: endInclusive,
    timeoutMs: o.timeoutMs,
    allowHttp: o.allowHttp,
    maxBytes: endInclusive - start + 1,
    onChunk: o.onChunk,
  });
}

// Один диапазон с проверками: 200 вместо 206 = Range недоступен (честный
// отказ, не «скачаем всё и притворимся»), обрезанный ответ и чужой
// Content-Range — ошибки, а не данные.
async function fetchRangeChecked(fetchRange, url, start, endInclusive, opts) {
  const o = opts || {};
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(endInclusive) ||
    start < 0 ||
    endInclusive < start
  ) {
    throw deltaError('bad-range', 'некорректный диапазон Range: ' + start + '-' + endInclusive);
  }
  // ПДНЕТ230: expectedTotal — только целое больше конца диапазона;
  // 100.5 раньше проходил и сравнивался с таким же дробным total.
  if (
    o.expectedTotal != null &&
    (!Number.isSafeInteger(o.expectedTotal) || o.expectedTotal <= endInclusive)
  ) {
    throw deltaError('bad-option', 'expectedTotal должен быть целым больше конца Range');
  }
  if (typeof fetchRange !== 'function') {
    throw deltaError('range-bad-response', 'fetchRange не функция');
  }
  const r = await fetchRange(url, start, endInclusive, o);
  // ПДНЕТ230: null/мусор от инжектированного fetchRange — deltaError
  // с code, а не TypeError, ломающий классификацию ошибок дельты.
  if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.status)) {
    throw deltaError('range-bad-response', 'fetchRange вернул не ответ со статусом');
  }
  if (r.status === 200) {
    throw deltaError('range-unavailable', 'сервер не отдаёт Range (HTTP 200 вместо 206)');
  }
  if (r.status !== 206) {
    const err = deltaError('range-http-' + r.status, 'Range-запрос отклонён: HTTP ' + r.status);
    err.status = r.status;
    throw err;
  }
  if (!Buffer.isBuffer(r.buffer) || r.buffer.length !== endInclusive - start + 1) {
    throw deltaError(
      'range-short',
      'Range-ответ обрезан: ' +
        (r.buffer ? r.buffer.length : 0) +
        ' из ' +
        (endInclusive - start + 1) +
        ' байт',
    );
  }
  // 206 без Content-Range — не доказательство среза (RFC 9110
  // §15.3.7: клиент обязан смотреть Content-Range). Раньше такой
  // ответ принимался, и чужой срез ловился только sha512 в конце,
  // после скачивания всего.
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
  // ПДНЕТ230: total, если назван, — целое и больше конца диапазона
  // всегда, а не только при expectedTotal (total=2 при end=3 —
  // невозможный размер файла).
  if (r.total != null && (!Number.isSafeInteger(r.total) || r.total <= endInclusive)) {
    throw deltaError('range-total-mismatch', 'невозможный total в Content-Range: ' + r.total);
  }
  if (o.expectedTotal != null && r.total == null) {
    throw deltaError('range-total-missing', '206 без полного размера файла в Content-Range');
  }
  if (o.expectedTotal != null && r.total !== o.expectedTotal) {
    throw deltaError(
      'range-total-mismatch',
      'размер файла на сервере ' + r.total + ', в подписанном канале ' + o.expectedTotal,
    );
  }
  return r;
}

module.exports = { defaultFetchBuffer, defaultFetchRange, fetchRangeChecked };
