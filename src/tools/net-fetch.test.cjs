// net-fetch.test.cjs — пакет 5а (2.2.7): fetchJson/postForm не зависают.
// Локальный http-сервер воспроизводит три сценария глубокого анализа
// 12 Dec 2026 02:26: обрыв посреди тела, медленный drip, молчащий
// сервер + норма/редирект/429-Retry-After. Проверяется ЖИВОЙ модуль
// ../net-fetch.js (тот же, что требует main.js).
// Запуск: node --test tools/net-fetch.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createNetFetch } = require('../net-fetch.js');

const { fetchJson, postForm } = createNetFetch({ userAgent: 'BlitzStats/test' });

function startServer(handler) {
  return new Promise((resolve) => {
    const sockets = new Set();
    const server = http.createServer(handler);
    server.on('connection', (s) => {
      sockets.add(s);
      s.on('close', () => sockets.delete(s));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        base: 'http://127.0.0.1:' + server.address().port,
        close: () =>
          new Promise((r) => {
            for (const s of sockets) s.destroy();
            server.close(() => r());
          }),
      });
    });
  });
}

async function timed(promise) {
  const t0 = Date.now();
  try {
    const value = await promise;
    return { value, ms: Date.now() - t0 };
  } catch (error) {
    return { error, ms: Date.now() - t0 };
  }
}

test('нормальный ответ и относительный редирект не сломаны', async () => {
  const srv = await startServer((req, res) => {
    if (req.url === '/redir') {
      res.writeHead(302, { location: '/ok' });
      res.end('redirect body');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"status":"ok"}');
  });
  try {
    assert.equal(await fetchJson(srv.base + '/ok', 2000), '{"status":"ok"}');
    assert.equal(await fetchJson(srv.base + '/redir', 2000), '{"status":"ok"}');
  } finally {
    await srv.close();
  }
});

test('обрыв посреди тела: reject быстро, не зависание (главный баг)', async () => {
  const srv = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': 100000 });
    res.write('{"status":"ok","data":');
    // Сокет уничтожается посреди тела — как сброс соединения WG/CDN
    // или смена сети. Раньше промис не завершался НИКОГДА (>11 с).
    setTimeout(() => req.socket.destroy(), 50);
  });
  try {
    const r = await timed(fetchJson(srv.base + '/', 5000));
    assert.ok(r.error, 'должен быть reject, а не зависание/resolve');
    assert.ok(r.ms < 4000, 'reject быстрый: ' + r.ms + ' мс при таймауте 5000');
    // Текст узнаётся классификатором main.js как network/retryable.
    assert.match(r.error.message, /socket hang up|ECONNRESET|aborted/i);
  } finally {
    await srv.close();
  }
});

test('медленный drip: общий дедлайн, а не idle-таймаут сокета', async () => {
  const srv = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    const iv = setInterval(() => res.write('x'), 100); // байт каждые 100 мс
    req.on('close', () => clearInterval(iv));
  });
  try {
    // Раньше: drip при timeoutMs=500 резолвился через 4022 мс (8x).
    const r = await timed(fetchJson(srv.base + '/', 500));
    assert.ok(r.error, 'drip должен упереться в дедлайн');
    assert.equal(r.error.message, 'timeout');
    assert.ok(r.ms >= 400 && r.ms < 4000, 'reject около дедлайна 500 мс: ' + r.ms);
  } finally {
    await srv.close();
  }
});

test('молчащий сервер: reject по дедлайну', async () => {
  const srv = await startServer(() => {
    // Ничего не отвечаем.
  });
  try {
    const r = await timed(fetchJson(srv.base + '/', 500));
    assert.ok(r.error);
    assert.equal(r.error.message, 'timeout');
    assert.ok(r.ms < 4000, 'reject около 500 мс: ' + r.ms);
  } finally {
    await srv.close();
  }
});

test('429: statusCode и Retry-After сохранены, тело не ждём', async () => {
  const srv = await startServer((req, res) => {
    res.writeHead(429, { 'retry-after': '2' });
    res.write('slow down');
    // Тело не завершаем: reject обязан быть сразу по статусу.
  });
  try {
    const r = await timed(fetchJson(srv.base + '/', 5000));
    assert.ok(r.error);
    assert.equal(r.error.statusCode, 429);
    assert.equal(r.error.retryAfterMs, 2000);
    assert.ok(r.ms < 3000, 'reject без ожидания тела: ' + r.ms + ' мс');
  } finally {
    await srv.close();
  }
});

test('петля редиректов: предел 5, дедлайн общий', async () => {
  const srv = await startServer((req, res) => {
    res.writeHead(302, { location: '/loop' });
    res.end();
  });
  try {
    const r = await timed(fetchJson(srv.base + '/loop', 5000));
    assert.ok(r.error);
    assert.match(r.error.message, /too many redirects/);
    assert.ok(r.ms < 4000);
  } finally {
    await srv.close();
  }
});

test('postForm: норма, обрыв посреди тела, drip', async () => {
  const srv = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      if (req.url === '/ok') {
        res.writeHead(200);
        res.end('echo:' + body);
      } else if (req.url === '/abort') {
        res.writeHead(200, { 'content-length': 100000 });
        res.write('partial');
        setTimeout(() => req.socket.destroy(), 50);
      } else if (req.url === '/drip') {
        res.writeHead(200);
        const iv = setInterval(() => res.write('y'), 100);
        req.on('close', () => clearInterval(iv));
      }
    });
  });
  try {
    assert.equal(
      await postForm(srv.base + '/ok', { a: '1', b: 'два' }, 2000),
      'echo:a=1&b=%D0%B4%D0%B2%D0%B0',
    );
    const r1 = await timed(postForm(srv.base + '/abort', { a: '1' }, 5000));
    assert.ok(r1.error && r1.ms < 4000, 'postForm abort: reject быстро (' + r1.ms + ' мс)');
    const r2 = await timed(postForm(srv.base + '/drip', { a: '1' }, 500));
    assert.ok(
      r2.error && r2.error.message === 'timeout' && r2.ms < 4000,
      'postForm drip: дедлайн (' + r2.ms + ' мс)',
    );
  } finally {
    await srv.close();
  }
});

// Доказательство цепочки «флаги/автообновление/ошибка»: тот же паттерн,
// что refreshStats в main.js (apiInFlight=true -> try/catch recordApiError
// -> finally сбрасывает флаг ТОЛЬКО своё поколение: myGen===refreshGen,
// watchdog-инвалидация зависшего опроса не даёт старому finally погасить
// новый опрос, СВЕЖЕСТЬ230), поверх живого fetchJson. Статически
// проверяем, что в main.js паттерн именно такой.
test('после обрыва флаг сбрасывается, ошибка честная, следующий цикл жив', async () => {
  let mode = 'abort';
  const srv = await startServer((req, res) => {
    if (mode === 'abort') {
      res.writeHead(200, { 'content-length': 100000 });
      res.write('{"partial"');
      setTimeout(() => req.socket.destroy(), 50);
    } else {
      res.writeHead(200);
      res.end('{"status":"ok"}');
    }
  });
  // Мини-модель refreshStats: флаг, запись ошибки для UI, finally.
  const state = { inFlight: false, lastError: null, refreshes: 0, gen: 0 };
  async function refreshCycle() {
    if (state.inFlight) return { ok: false, reason: 'already-fetching' };
    state.inFlight = true;
    const myGen = ++state.gen; // как myGen = ++refreshGen в main.js
    try {
      const body = await fetchJson(srv.base + '/', 5000);
      state.lastError = null;
      state.refreshes += 1;
      return { ok: true, body };
    } catch (e) {
      // Как recordApiError: ошибка пишется в состояние и видна в UI.
      state.lastError = {
        message: e.message,
        retryable: /socket hang up|timeout/i.test(e.message),
      };
      return { ok: false, reason: 'api-error', message: 'Не удалось обновить: ' + e.message };
    } finally {
      if (myGen === state.gen) state.inFlight = false; // чужое поколение флаг не гасит
    }
  }
  try {
    const r1 = await refreshCycle();
    assert.equal(r1.ok, false);
    assert.equal(state.inFlight, false, 'apiInFlight сброшен после обрыва');
    assert.ok(
      state.lastError && state.lastError.retryable,
      'честная retryable-ошибка для UI: ' + JSON.stringify(state.lastError),
    );
    mode = 'ok'; // сеть вернулась — автообновление продолжает работать
    const r2 = await refreshCycle();
    assert.equal(r2.ok, true, 'следующий цикл автообновления не мёртв');
    assert.equal(state.inFlight, false);
    assert.equal(state.lastError, null);
    // СВЕЖЕСТЬ230: watchdog сменил поколение, пока опрос летел, и новый
    // опрос владеет флагом — finally старого флаг НЕ гасит.
    const stale = refreshCycle();
    state.gen += 1; // watchdog: refreshGen += 1, apiInFlight = false...
    state.inFlight = true; // ...и новый опрос поднял флаг
    const r3 = await stale;
    assert.equal(r3.ok, true);
    assert.equal(state.inFlight, true, 'finally старого поколения не погасил новый опрос');
    state.inFlight = false;
  } finally {
    await srv.close();
  }
  // Статическая привязка к реальному main.js этого дерева.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(
    main,
    /finally \{ if \(myGen === refreshGen\) \{ apiInFlight = false; if \(statsPendingForce\)/, // П25CV-QP01
    'refreshStats finally сбрасывает apiInFlight только своего поколения',
  );
  assert.match(main, /const myGen = \+\+refreshGen/, 'поколение захватывается до try');
  assert.match(
    main,
    /if \(a\.resetInFlight\) \{ apiInFlight = false; refreshGen \+= 1; \}/,
    'watchdog инвалидирует зависший опрос сменой поколения',
  );
  assert.match(
    main,
    /recordApiError\('account\/info', null, e\)/,
    'ошибка пишется через recordApiError (UI)',
  );
  assert.match(main, /scheduleStatsRetry\(\)/, 'retry планируется');
  assert.match(main, /require\('\.\/net-fetch\.js'\)/, 'main требует net-fetch');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('net-fetch.js'), 'net-fetch.js в build.files (урок 2.2.6)');
  assert.ok(
    pkg.build.files.includes('atomic-write.js'),
    'atomic-write.js в build.files (урок 2.2.6)',
  );
});

// ---------- ПНЕТ (2.2.8): остаточные дыры анализа 09:26 CET ----------
// Фаза 1 — дефолтный createNetFetch (аналог свежего store: гейта нет),
// фаза 2 — инжект гейта/UA (существующий профиль с настройками сети).
// Store модуль не трогает; все серверы локальные, ключи фейковые.
const zlib = require('node:zlib');
const { EventEmitter } = require('node:events');
const netFetchModule = require('../net-fetch.js');

test('ПНЕТ редиректы: cross-origin отклонён, чужой сервер не тронут, same-origin абсолютный жив', async () => {
  let otherHits = 0;
  const other = await startServer((req, res) => {
    otherHits++;
    res.end('{"from":"other"}');
  });
  const srv = await startServer((req, res) => {
    if (req.url.startsWith('/cross')) {
      res.writeHead(302, { location: other.base + '/steal?application_id=FAKEKEY123' });
      res.end();
      return;
    }
    if (req.url === '/same-abs') {
      res.writeHead(302, { location: srv.base + '/ok' });
      res.end();
      return;
    }
    if (req.url === '/ftp') {
      res.writeHead(302, { location: 'ftp://127.0.0.1/file?application_id=FAKEKEY123' });
      res.end();
      return;
    }
    if (req.url === '/creds') {
      res.writeHead(302, {
        location: 'http://user:FAKEKEY123@127.0.0.1:' + new URL(srv.base).port + '/ok',
      });
      res.end();
      return;
    }
    res.end('{"status":"ok"}');
  });
  try {
    const r1 = await timed(fetchJson(srv.base + '/cross?application_id=FAKEKEY123', 3000));
    assert.match(r1.error.message, /redirect refused: cross-origin/);
    assert.ok(!/FAKEKEY123/.test(r1.error.message), 'ключ не утёк в ошибку');
    assert.equal(otherHits, 0, 'чужой origin не получил запрос');
    assert.equal(await fetchJson(srv.base + '/same-abs', 3000), '{"status":"ok"}');
    const r2 = await timed(fetchJson(srv.base + '/ftp', 3000));
    assert.match(r2.error.message, /redirect refused: unsupported scheme/);
    assert.ok(!/FAKEKEY123/.test(r2.error.message));
    const r3 = await timed(fetchJson(srv.base + '/creds', 3000));
    assert.match(r3.error.message, /redirect refused: url credentials/);
    assert.ok(!/FAKEKEY123/.test(r3.error.message));
  } finally {
    await srv.close();
    await other.close();
  }
});

test('ПНЕТ редиректы: downgrade https→http отклонён (фейковый https), лимит 5 хопов честный', async () => {
  // Настоящий TLS-сервер не нужен: инжектим https-стаб, отвечающий 302 на http.
  const res = new EventEmitter();
  res.statusCode = 302;
  res.headers = { location: 'http://api.example.test/wotb/?application_id=FAKEKEY123' };
  res.complete = false;
  res.destroy = () => {};
  const req = new EventEmitter();
  req.setTimeout = () => {};
  req.destroy = () => {};
  const nf = netFetchModule.createNetFetch({
    userAgent: 'test',
    https: {
      get: (url, opts, cb) => {
        process.nextTick(() => cb(res));
        return req;
      },
    },
  });
  const r = await timed(
    nf.fetchJson('https://api.example.test/wotb/?application_id=FAKEKEY123', 3000),
  );
  assert.match(r.error.message, /redirect refused: https downgrade/);
  assert.ok(!/FAKEKEY123/.test(r.error.message));

  let hits = 0;
  const srv = await startServer((req2, res2) => {
    hits++;
    res2.writeHead(302, { location: '/loop' });
    res2.end();
  });
  try {
    const r2 = await timed(fetchJson(srv.base + '/loop', 5000));
    assert.match(r2.error.message, /too many redirects \(>5\)/);
    assert.equal(hits, 6, 'первый запрос + 5 хопов, дальше стоп: hits=' + hits);
  } finally {
    await srv.close();
  }
});

test('ПНЕТ Retry-After: потолок 5 мин, секунды и HTTP-дата, мусор — null', async () => {
  const parse = netFetchModule.parseRetryAfterMs;
  assert.equal(netFetchModule.RETRY_AFTER_CAP_MS, 300000);
  assert.equal(parse('2'), 2000);
  assert.equal(parse('0'), 0, 'ПСЕТЬ230: Retry-After 0 — повтор сразу');
  assert.equal(parse('3000000'), 300000, 'потолок, а не 3 000 000 000 с переполнением setTimeout');
  assert.equal(parse('999999999999999999999999'), 300000, 'астрономическое значение — потолок');
  const now = Date.parse('Wed, 01 Jan 2025 00:00:00 GMT');
  assert.equal(parse('Wed, 01 Jan 2025 00:02:00 GMT', now), 120000, 'HTTP-дата в будущем');
  assert.equal(
    parse('Tue, 31 Dec 2024 23:00:00 GMT', now),
    0,
    'П28NM28-NM10 HTTP-дата в прошлом — «уже можно», как числовой Retry-After: 0',
  );
  // GF19-230: 01 Jan 2035 — понедельник; неверный weekday теперь null.
  assert.equal(parse('Mon, 01 Jan 2035 00:00:00 GMT', now), 300000, 'дата через 10 лет — потолок');
  assert.equal(parse('soon'), null);
  assert.equal(parse('-5'), null);
  assert.equal(parse(''), null);
  assert.equal(parse(null), null);
  // Живой 429 с датой: retryAfterMs в ошибке, тело не ждём.
  const srv = await startServer((req, res) => {
    res.writeHead(429, { 'retry-after': new Date(Date.now() + 120000).toUTCString() });
    res.end('slow');
  });
  try {
    const r = await timed(fetchJson(srv.base + '/', 3000));
    assert.equal(r.error.statusCode, 429);
    assert.ok(
      r.error.retryAfterMs > 110000 && r.error.retryAfterMs <= 120000,
      'дата учтена: ' + r.error.retryAfterMs,
    );
  } finally {
    await srv.close();
  }
});

test('ПНЕТ gzip/deflate/br распаковываются, битое тело и чужая кодировка — честная ошибка', async () => {
  const payload = '{"status":"ok","data":"' + 'я'.repeat(1000) + '"}';
  let seenAccept = null;
  const srv = await startServer((req, res) => {
    seenAccept = req.headers['accept-encoding'];
    if (req.url === '/gzip') {
      res.writeHead(200, { 'content-encoding': 'gzip' });
      res.end(zlib.gzipSync(payload));
      return;
    }
    if (req.url === '/deflate') {
      res.writeHead(200, { 'content-encoding': 'deflate' });
      res.end(zlib.deflateSync(payload));
      return;
    }
    if (req.url === '/br') {
      res.writeHead(200, { 'content-encoding': 'br' });
      res.end(zlib.brotliCompressSync(payload));
      return;
    }
    if (req.url === '/double') {
      res.writeHead(200, { 'content-encoding': 'gzip, gzip' });
      res.end(zlib.gzipSync(zlib.gzipSync(payload)));
      return;
    }
    if (req.url === '/bad-gzip') {
      res.writeHead(200, { 'content-encoding': 'gzip' });
      res.end(Buffer.from('not a gzip body at all'));
      return;
    }
    if (req.url === '/trunc-gzip') {
      const gz = zlib.gzipSync(payload);
      res.writeHead(200, { 'content-encoding': 'gzip' });
      res.end(gz.subarray(0, Math.floor(gz.length / 2)));
      return;
    }
    if (req.url === '/zstd') {
      res.writeHead(200, { 'content-encoding': 'zstd' });
      res.end(payload);
      return;
    }
    res.end(payload);
  });
  try {
    for (const p of ['/gzip', '/deflate', '/br', '/double']) {
      assert.equal(await fetchJson(srv.base + p, 3000), payload, p + ' распаковано байт-в-байт');
    }
    assert.match(seenAccept || '', /gzip/, 'Accept-Encoding шлём сами: ' + seenAccept);
    const r1 = await timed(fetchJson(srv.base + '/bad-gzip', 3000));
    assert.match(r1.error.message, /bad compressed body/);
    const r2 = await timed(fetchJson(srv.base + '/trunc-gzip', 3000));
    assert.ok(r2.error, 'обрезанный gzip — ошибка, не частичный JSON');
    const r3 = await timed(fetchJson(srv.base + '/zstd', 3000));
    assert.match(r3.error.message, /unsupported content-encoding/);
  } finally {
    await srv.close();
  }
});

test('ПНЕТ лимит тела в байтах распакованного: ровно лимит жив, +1 байт и zip-бомба отрезаны', async () => {
  const bomb = zlib.gzipSync(Buffer.alloc(6 * 1024 * 1024, 0)); // сжато ~6 КБ, распаковано 6 МБ > 5 МБ
  const srv = await startServer((req, res) => {
    if (req.url === '/exact') {
      res.end('я'.repeat(2621440));
      return;
    } // 5 242 880 байт ровно
    if (req.url === '/over') {
      res.end('я'.repeat(2621441));
      return;
    } // +2 байта
    if (req.url === '/bomb') {
      res.writeHead(200, { 'content-encoding': 'gzip' });
      res.end(bomb);
      return;
    }
    if (req.url === '/endless') {
      const chunk = Buffer.alloc(1024 * 1024, 120);
      const iv = setInterval(() => res.write(chunk), 30);
      req.on('close', () => clearInterval(iv));
      return;
    }
    res.end('{}');
  });
  try {
    const exact = await fetchJson(srv.base + '/exact', 5000);
    assert.equal(Buffer.byteLength(exact), 5242880, 'ровно лимит в байтах принят');
    const r1 = await timed(fetchJson(srv.base + '/over', 5000));
    assert.match(r1.error.message, /too large/);
    const r2 = await timed(fetchJson(srv.base + '/bomb', 5000));
    assert.match(r2.error.message, /too large/, 'zip-бомба отрезана по распакованному размеру');
    const r3 = await timed(fetchJson(srv.base + '/endless', 10000));
    assert.match(r3.error.message, /too large/);
    assert.ok(
      r3.ms < 3000,
      'бесконечный поток оборван на лимите, не по дедлайну: ' + r3.ms + ' мс',
    );
  } finally {
    await srv.close();
  }
});

test('ПНЕТ postForm: гейт, undefined/null пропущены, пустой токен и объект отклонены до запроса', async () => {
  let gateCalls = 0;
  let gateDeadline = 0;
  let hits = 0;
  let postBody = null;
  const nf = netFetchModule.createNetFetch({
    userAgent: 'test',
    rateGate: async (url, deadlineAt) => {
      gateCalls++;
      gateDeadline = deadlineAt;
    },
    isRateLimited: () => true,
  });
  const srv = await startServer((req, res) => {
    hits++;
    let s = '';
    req.on('data', (ch) => {
      s += ch;
    });
    req.on('end', () => {
      postBody = s;
      res.end('{"status":"ok"}');
    });
  });
  try {
    const before = Date.now();
    const body = await nf.postForm(
      srv.base + '/wot/auth/prolongate/',
      {
        application_id: 'FAKE',
        access_token: 'token',
        expires_at: 123,
        skip_me: undefined,
        also_skip: null,
        note: 'два слова',
      },
      3000,
    );
    assert.equal(body, '{"status":"ok"}');
    assert.equal(gateCalls, 1, 'postForm через rateGate');
    assert.ok(
      gateDeadline > before && gateDeadline <= before + 3000,
      'гейту передан дедлайн внутри timeoutMs',
    );
    assert.ok(!/undefined|null/.test(postBody), 'undefined/null не отправлены: ' + postBody);
    assert.match(postBody, /access_token=token/, 'токен без пробелов отправлен как есть');
    assert.match(postBody, /expires_at=123/);
    assert.match(
      postBody,
      /note=%D0%B4%D0%B2%D0%B0\+%D1%81%D0%BB%D0%BE%D0%B2%D0%B0/,
      'кириллица закодирована',
    );
    const hitsBefore = hits;
    await assert.rejects(
      () => nf.postForm(srv.base + '/', { application_id: 'FAKE', access_token: '' }, 3000),
      /access_token.*empty/,
    );
    await assert.rejects(
      () => nf.postForm(srv.base + '/', { application_id: '', access_token: 'x' }, 3000),
      /application_id.*empty/,
    );
    await assert.rejects(
      () => nf.postForm(srv.base + '/', { application_id: { nested: 1 } }, 3000),
      /must be a string/,
    );
    await assert.rejects(() => nf.postForm(srv.base + '/', null, 3000), /params must be an object/);
    assert.equal(hits, hitsBefore, 'отклонённые формы до сервера не дошли');
  } finally {
    await srv.close();
  }
});

test('ПНЕТ ошибки без утечек: битый URL, чужая схема, credentials, плохой Location', async () => {
  const srv = await startServer((req, res) => {
    res.writeHead(302, { location: 'http://[invalid?application_id=FAKEKEY123' });
    res.end();
  });
  try {
    const cases = [
      () => fetchJson('http://[invalid?application_id=FAKEKEY123', 1000),
      () => fetchJson('file:///etc/passwd?application_id=FAKEKEY123', 1000),
      () => fetchJson('https://user:FAKEKEY123@api.example.test/', 1000),
      () => fetchJson(srv.base + '/?application_id=FAKEKEY123', 3000),
      () => postForm('gopher://example.test/?access_token=FAKEKEY123', { a: '1' }, 1000),
    ];
    for (const run of cases) {
      const r = await timed(run());
      assert.ok(r.error, 'ошибка есть');
      assert.ok(!/FAKEKEY123/.test(r.error.message), 'секрет не в ошибке: ' + r.error.message);
      assert.ok(!/location:|passwd/.test(r.error.message), 'внутренностей нет: ' + r.error.message);
    }
  } finally {
    await srv.close();
  }
});

test('ПНЕТ timeoutMs — общий бюджет: медленный гейт не растягивает fetchJson и postForm', async () => {
  let gateDeadline = 0;
  const nf = netFetchModule.createNetFetch({
    userAgent: 'test',
    rateGate: (url, deadlineAt) => {
      gateDeadline = deadlineAt;
      return new Promise((r) => setTimeout(r, 1500));
    },
    isRateLimited: () => true,
  });
  const srv = await startServer((req, res) => {
    let _s = '';
    req.on('data', (ch) => {
      _s += ch;
    });
    req.on('end', () => res.end('{"status":"ok"}'));
    if (req.method === 'GET') res.end('{"status":"ok"}');
  });
  try {
    // ПЛИМ230: слот не достался в бюджете — честный локальный
    // rate-limit в срок, а не отправка без слота (шторм 429 от WG).
    const t0 = Date.now();
    await assert.rejects(
      () => nf.fetchJson(srv.base + '/', 300),
      (e) => e.code === 'WG_RATE_LIMIT_LOCAL' && e.statusCode === 429 && e.retryAfterMs > 0,
    );
    const ms = Date.now() - t0;
    assert.ok(ms < 3000, 'fetchJson уложился в бюджет при гейте 1500 мс: ' + ms + ' мс');
    assert.ok(gateDeadline <= t0 + 300, 'дедлайн гейта внутри timeoutMs');
    const t1 = Date.now();
    await assert.rejects(
      () => nf.postForm(srv.base + '/', { application_id: 'FAKE' }, 300),
      (e) => e.code === 'WG_RATE_LIMIT_LOCAL',
    );
    assert.ok(Date.now() - t1 < 3000, 'postForm уложился в бюджет');
  } finally {
    await srv.close();
  }
  // Ошибка гейта не глотается.
  const nfBad = netFetchModule.createNetFetch({
    userAgent: 'test',
    rateGate: async () => {
      throw new Error('gate exploded');
    },
    isRateLimited: () => true,
  });
  await assert.rejects(() => nfBad.fetchJson('http://127.0.0.1:1/', 3000), /gate exploded/);
});

test('ПНЕТ вызывающие в main.js: auth-хост в гейте, дедлайн гейта, общий потолок Retry-After', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  // Распил main.js порция 3 (2.3.0): isWgUrl/wgRateGate дословно в main-core3-230.js.
  const mainAll = main + fs.readFileSync(path.join(__dirname, '..', 'main-core3-230.js'), 'utf8');
  assert.match(
    mainAll,
    /\(wotblitz\|worldoftanks\)/,
    'isWgUrl покрывает api.worldoftanks.* (auth prolongate/logout)',
  );
  assert.match(
    mainAll,
    /new URL\(String\(url\)\)[\s\S]{0,120}\.hostname\.toLowerCase\(\)/, // Ф31: credentials отбрасываются до hostname
    'isWgUrl по hostname, не подстрокой в пути',
  );
  assert.match(
    mainAll,
    /wgRateGate\(gateDeadlineAt, \(\) => autoRefreshPausedUntil, signal\)/, // Ф31: сигнал отмены третьим
    'дедлайн гейта и пауза лимита проброшены в wgRateGate (DH1619-KF03)',
  );
  assert.match(
    mainAll,
    /gateDeadlineMs && Date\.now\(\) >= gateDeadlineMs\) return false/, // Ф31: дедлайн числом
    'просроченный гейт не тратит слот',
  );
  assert.match(
    main,
    /NetFetch\.parseRetryAfterMs\(ra\)/,
    'приёмник отчётов — общий parseRetryAfterMs с потолком',
  );
  // DH2034-F5: сохранённый retryAfterMs режется потолком (фактическая форма в main).
  assert.match(
    main,
    /const retryAfter = Math\.min\(Math\.max\(Number\.isFinite\(retryAfterRaw\) \? retryAfterRaw : 0, 0\), NetFetch\.RETRY_AFTER_CAP_MS\)/,
    'scheduleStatsRetry режет и старое сохранённое значение',
  );
});
