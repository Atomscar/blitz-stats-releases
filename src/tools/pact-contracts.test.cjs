'use strict';
// methods36 M23: consumer-контракты Workers без тяжёлой Pact-библиотеки:
// pact-consumer-contracts.json сверяется с реальными клиентскими
// эндпоинтами в main.js/trial-client.js/server-license-v2.js, а
// provider-верификация существует в license-server.
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const contracts = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'pact-consumer-contracts.json'), 'utf8'),
);
// Распил main.js порция 3 (2.3.0): CRASH_UPLOAD_URL/ERROR_REPORT_URL в main-core3-230.js.
const clientSrc = ['main.js', 'main-core3-230.js', 'trial-client.js', 'server-license-v2.js']
  .map((f) => fs.readFileSync(path.join(SRC, f), 'utf8'))
  .join('\n');

test('M23 consumer contracts: каждый эндпоинт есть у клиента', () => {
  assert.ok(Array.isArray(contracts.contracts) && contracts.contracts.length >= 5);
  for (const c of contracts.contracts) {
    const route = c.endpoint.split(' ')[1].split('?')[0];
    assert.ok(
      clientSrc.includes(route) || route === '/health',
      `эндпоинт ${c.endpoint} не найден в клиентском коде`,
    );
    assert.ok(Array.isArray(c.responseFields) && c.responseFields.length > 0);
  }
});

test('M23 provider verification тесты существуют', (t) => {
  const lic = path.join(SRC, '..', '..', 'blitz-stats-license-server');
  // H-230: в mirror/CI дерева license-server рядом нет — честный skip
  // (allowlist gates), локально проверка реальная.
  if (!fs.existsSync(lic)) {
    t.skip('второе дерево не найдено рядом (blitz-stats-license-server)');
    return;
  }
  for (const rel of ['licenses/provider-contract.test.cjs', 'trial/provider-contract.test.cjs']) {
    assert.ok(fs.existsSync(path.join(lic, rel)), `нет ${rel}`);
  }
});
