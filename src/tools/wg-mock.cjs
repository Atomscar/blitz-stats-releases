// Мок WG API для тестов (2.2.8, п.71). Свой http-мок вместо nock/MSW:
// ноль зависимостей, фикстуры — section-a4.WG_FIXTURES, хаос-режимы —
// матрица п.54. Приложение ходит сюда только в тестовом режиме
// (BLITZ_TEST_WG_BASE, см. wgBase в main.js).
'use strict';
const http = require('node:http');
const A4 = require('../section-a4.js');

const ROUTES = {
  '/wotb/account/info/': A4.WG_FIXTURES.accountInfo,
  '/wotb/account/list/': A4.WG_FIXTURES.accountList,
  '/wotb/tanks/stats/': A4.WG_FIXTURES.tanksStats,
  '/wotb/encyclopedia/vehicles/': A4.WG_FIXTURES.encyclopediaVehicles,
};

function createWgMock() {
  let chaos = null;
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    requests.push(url.pathname);
    const sc = A4.CHAOS_SCENARIOS.find((s) => s.id === chaos);
    if (sc) {
      const r = sc.route;
      if (r.abort) {
        req.socket.destroy();
        return;
      }
      if (r.delayMs) return; // молчание: клиентский дедлайн обязан сработать
      const send = () => {
        res.writeHead(
          r.status || 200,
          Object.assign({ 'content-type': 'application/json' }, r.headers || {}),
        );
        res.end(r.body || '');
      };
      // BX8: drip не прижимается — slow-drip обязан быть медленнее
      // клиентского дедлайна, иначе сценарий ничего не проверяет.
      if (r.dripMs) setTimeout(send, r.dripMs);
      else send();
      return;
    }
    const fixture = ROUTES[url.pathname];
    if (!fixture) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'error', error: { code: 404, message: 'NOT_FOUND' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(fixture));
  });
  const sockets = new Set();
  server.on('connection', (sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
  });
  return {
    requests: requests,
    setChaos: (id) => {
      chaos = id;
    },
    listen: () =>
      new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port));
      }),
    close: () =>
      new Promise((resolve) => {
        for (const sock of sockets) sock.destroy();
        server.close(resolve);
      }),
  };
}

if (require.main === module) {
  const mock = createWgMock();
  mock.listen().then((base) => console.log('wg-mock: ' + base));
}
module.exports = { createWgMock: createWgMock, ROUTES: ROUTES };
