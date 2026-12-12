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
    assert.ok(r.ms < 2000, 'reject быстрый: ' + r.ms + ' мс при таймауте 5000');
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
    assert.ok(r.ms >= 400 && r.ms < 1500, 'reject около дедлайна 500 мс: ' + r.ms);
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
    assert.ok(r.ms < 1500, 'reject около 500 мс: ' + r.ms);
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
    assert.ok(r.ms < 1000, 'reject без ожидания тела: ' + r.ms + ' мс');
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
    assert.ok(r.ms < 2000);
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
    assert.equal(await postForm(srv.base + '/ok', { a: '1', b: 'два' }, 2000), 'echo:a=1&b=%D0%B4%D0%B2%D0%B0');
    const r1 = await timed(postForm(srv.base + '/abort', { a: '1' }, 5000));
    assert.ok(r1.error && r1.ms < 2000, 'postForm abort: reject быстро (' + r1.ms + ' мс)');
    const r2 = await timed(postForm(srv.base + '/drip', { a: '1' }, 500));
    assert.ok(r2.error && r2.error.message === 'timeout' && r2.ms < 1500, 'postForm drip: дедлайн (' + r2.ms + ' мс)');
  } finally {
    await srv.close();
  }
});

// Доказательство цепочки «флаги/автообновление/ошибка»: тот же паттерн,
// что refreshStats в main.js (apiInFlight=true -> try/catch recordApiError
// -> finally apiInFlight=false), поверх живого fetchJson. Статически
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
  const state = { inFlight: false, lastError: null, refreshes: 0 };
  async function refreshCycle() {
    if (state.inFlight) return { ok: false, reason: 'already-fetching' };
    state.inFlight = true;
    try {
      const body = await fetchJson(srv.base + '/', 5000);
      state.lastError = null;
      state.refreshes += 1;
      return { ok: true, body };
    } catch (e) {
      // Как recordApiError: ошибка пишется в состояние и видна в UI.
      state.lastError = { message: e.message, retryable: /socket hang up|timeout/i.test(e.message) };
      return { ok: false, reason: 'api-error', message: 'Не удалось обновить: ' + e.message };
    } finally {
      state.inFlight = false;
    }
  }
  try {
    const r1 = await refreshCycle();
    assert.equal(r1.ok, false);
    assert.equal(state.inFlight, false, 'apiInFlight сброшен после обрыва');
    assert.ok(state.lastError && state.lastError.retryable, 'честная retryable-ошибка для UI: ' + JSON.stringify(state.lastError));
    mode = 'ok'; // сеть вернулась — автообновление продолжает работать
    const r2 = await refreshCycle();
    assert.equal(r2.ok, true, 'следующий цикл автообновления не мёртв');
    assert.equal(state.inFlight, false);
    assert.equal(state.lastError, null);
  } finally {
    await srv.close();
  }
  // Статическая привязка к реальному main.js этого дерева.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(main, /finally \{ apiInFlight = false; \}/, 'refreshStats finally сбрасывает apiInFlight');
  assert.match(main, /recordApiError\('account\/info', null, e\)/, 'ошибка пишется через recordApiError (UI)');
  assert.match(main, /scheduleStatsRetry\(\)/, 'retry планируется');
  assert.match(main, /require\('\.\/net-fetch\.js'\)/, 'main требует net-fetch');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('net-fetch.js'), 'net-fetch.js в build.files (урок 2.2.6)');
  assert.ok(pkg.build.files.includes('atomic-write.js'), 'atomic-write.js в build.files (урок 2.2.6)');
});
