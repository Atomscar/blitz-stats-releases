// net-fetch.js — HTTP GET/POST для Wargaming API (2.2.7, пакет 5а).
// Чистый модуль без Electron: http/https и rate-gate инжектятся из
// main.js, поэтому зависания тестируются локальным сервером в обычном
// node (tools/net-fetch.test.cjs).
//
// Что чинит (глубокий анализ 12 Dec 2026 02:26, воспроизведено):
// раньше fetchJson/postForm жили прямо в main.js и могли зависнуть
// НАВСЕГДА: req.setTimeout — это таймаут НЕАКТИВНОСТИ сокета, а не
// общий дедлайн (сервер, капающий по байту, держал запрос сколько
// угодно), а обработчиков res 'error'/'aborted' не было — обрыв
// соединения посреди тела не завершал промис никогда. Итог в проде:
// apiInFlight/trackingInFlight навсегда true, автообновление мертво
// до перезапуска, ошибки пользователю нет.
//
// Теперь каждый запрос ограничен ОБЩИМ дедлайном timeoutMs (включая
// все хопы редиректов): свой таймер уничтожает запрос и реджектит
// промис с Error('timeout') — классификатор ошибок в main.js узнаёт
// его как timeout/retryable. Сокетный idle-таймаут оставлен сторожем.
// Все пути завершают промис ровно один раз (settled-guard): ответ,
// редирект, не-200, обрыв посреди тела (res error/aborted/close без
// complete), молчащий сервер, превышение лимита тела.
'use strict';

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

function httpError(res) {
  const err = new Error('HTTP ' + res.statusCode);
  err.statusCode = res.statusCode;
  // Retry-After (секунды или HTTP-дата) — scheduleStatsRetry его учтёт.
  const ra = res.headers && res.headers['retry-after'];
  if (ra != null) {
    const secs = Number(ra);
    if (Number.isFinite(secs)) err.retryAfterMs = Math.max(1000, secs * 1000);
    else {
      const d = Date.parse(String(ra));
      if (Number.isFinite(d)) err.retryAfterMs = Math.max(1000, d - Date.now());
    }
  }
  return err;
}

// deps: { http, https, userAgent, rateGate(url)->Promise, isRateLimited(url)->bool }
function createNetFetch(deps) {
  const d = deps || {};
  const httpLib = d.http || require('node:http');
  const httpsLib = d.https || require('node:https');
  const userAgent = d.userAgent || 'BlitzStats';
  const rateGate = typeof d.rateGate === 'function' ? d.rateGate : null;
  const isRateLimited = typeof d.isRateLimited === 'function' ? d.isRateLimited : () => false;

  // Один HTTP-запрос с общим дедлайном deadlineAt (epoch ms).
  // opts: { method, url, body|null, headers, maxBodyBytes, allowRedirect, depth }
  // Resolve: { body } или { redirectTo } (только при allowRedirect).
  function requestOnce(opts, deadlineAt) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let req = null;
      let gotResponse = false;
      const timer = setTimeout(() => fail(timeoutError()), Math.max(1, deadlineAt - Date.now()));
      if (timer.unref) timer.unref();
      function done(fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      }
      function fail(err) {
        if (settled) return;
        // Сначала уничтожаем запрос, потом реджектим: сокет не висит,
        // а события error/close от destroy отсекает settled-guard.
        try {
          if (req) req.destroy();
        } catch (e) {}
        done(reject, err);
      }
      function succeed(value) {
        done(resolve, value);
      }
      try {
        const lib = String(opts.url).startsWith('https') ? httpsLib : httpLib;
        const headers = Object.assign({ 'User-Agent': userAgent }, opts.headers || {});
        const onResponse = (res) => {
          gotResponse = true;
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
            if (opts.depth >= 5) {
              fail(new Error('too many redirects (>5)'));
              return;
            }
            // Относительный Location резолвится против текущего URL;
            // синхронное исключение здесь — reject, а не падение процесса.
            let next;
            try {
              next = new URL(res.headers.location, opts.url).toString();
            } catch (e) {
              fail(new Error('bad redirect location: ' + res.headers.location));
              return;
            }
            // Тело редиректа не потребляем. Порядок важен: сначала
            // settle, потом destroy — res.destroy() синхронно дёргает
            // 'aborted'/'close', и обработчик обрыва успел бы реджектнуть
            // промис раньше редиректа (поймано тестом петли редиректов).
            succeed({ redirectTo: next });
            try {
              res.destroy();
            } catch (e) {}
            return;
          }
          if (res.statusCode !== 200) {
            // Сначала settle (fail уничтожит запрос и сокет), иначе
            // res.destroy() синхронно вызовет aborted-обработчик и
            // настоящая HTTP-ошибка с Retry-After потеряется.
            fail(httpError(res));
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (c) => {
            body += c;
            if (body.length > opts.maxBodyBytes) fail(new Error('too large'));
          });
          res.on('end', () => succeed({ body }));
        };
        if (opts.method === 'POST') {
          const u = new URL(opts.url);
          req = lib.request(
            {
              method: 'POST',
              hostname: u.hostname,
              port: u.port || (String(opts.url).startsWith('https') ? 443 : 80),
              path: u.pathname + u.search,
              headers,
            },
            onResponse,
          );
        } else {
          req = lib.get(opts.url, { headers }, onResponse);
        }
      } catch (e) {
        fail(e);
        return;
      }
      // Idle-сторож сокета (не дедлайн): молчащий сокет умирает раньше
      // общего таймера, если сервер вообще ничего не прислал.
      try {
        req.setTimeout(Math.max(1, deadlineAt - Date.now()), () => fail(timeoutError()));
      } catch (e) {}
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

  async function fetchJson(url, timeoutMs, _depth, _deadlineAt) {
    const depth = _depth || 0;
    const timeout = timeoutMs > 0 ? timeoutMs : 12000;
    if (rateGate && isRateLimited(url)) await rateGate(url);
    // Дедлайн общий на всю цепочку редиректов; первый хоп стартует его
    // после rate-gate (очередь лимитера — не вина сервера).
    const deadlineAt = _deadlineAt || Date.now() + timeout;
    if (Date.now() >= deadlineAt) throw timeoutError();
    const r = await requestOnce(
      { method: 'GET', url, maxBodyBytes: 5 * 1024 * 1024, allowRedirect: true, depth },
      deadlineAt,
    );
    if (r.redirectTo) return fetchJson(r.redirectTo, timeoutMs, depth + 1, deadlineAt);
    return r.body;
  }

  // POST application/x-www-form-urlencoded (WG auth/logout и
  // auth/prolongate — POST-методы; GET с параметрами WG игнорирует).
  async function postForm(url, params, timeoutMs) {
    const timeout = timeoutMs > 0 ? timeoutMs : 12000;
    const data = new URLSearchParams(params).toString();
    const r = await requestOnce(
      {
        method: 'POST',
        url,
        body: data,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(data),
        },
        maxBodyBytes: 1024 * 1024,
        allowRedirect: false,
        depth: 0,
      },
      Date.now() + timeout,
    );
    return r.body;
  }

  return { fetchJson, postForm };
}

module.exports = { createNetFetch };
