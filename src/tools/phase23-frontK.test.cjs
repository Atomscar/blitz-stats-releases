// phase23-frontK.test.cjs — B15 подпись Win10, B16 lab label, B5 замер AI cache.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const WinEnv = require('../win-env230.js');
const SRC = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');

test('B15: parseOsBuild и подпись Win10 без блока/ухудшения статуса', () => {
  assert.equal(WinEnv.parseOsBuild('10.0.19045'), 19045);
  assert.equal(WinEnv.parseOsBuild('10.0.26100.1'), 26100);
  assert.equal(WinEnv.parseOsBuild('мусор'), null);
  assert.equal(WinEnv.parseOsBuild(null), null);
  const checks = [{ id: 'smart-app-control', status: 'ok', detail: 'SAC выключен.' }];
  WinEnv.applyOsDiagSection(checks, { platform: 'win32', release: '10.0.19045' });
  assert.equal(checks[0].status, 'ok'); // подпись, не блок и не warn
  assert.match(checks[0].detail, /Windows 10 22H2/);
  assert.match(checks[0].detail, /может работать/);
});

test('B15 seeded: не-Windows и мусорная сборка подпись не выдумывают', () => {
  const linux = [{ id: 'smart-app-control', status: 'skip', detail: 'нет данных' }];
  WinEnv.applyOsDiagSection(linux, { platform: 'linux', release: '10.0.19045' });
  assert.equal(linux[0].detail, 'нет данных');
  const bad = [{ id: 'smart-app-control', status: 'skip', detail: 'нет данных' }];
  WinEnv.applyOsDiagSection(bad, { platform: 'win32', release: 'x' });
  assert.match(bad[0].detail, /не прочитана/);
  assert.equal(WinEnv.applyOsDiagSection(null, { platform: 'win32' }).length, 0);
  // Проводка в диагностику есть (не только чистая функция).
  assert.match(read('diagnostics.js'), /applyOsDiagSection\(checks, osState\)/);
});

test('B16: lab label только в приложении, с честным объяснением', () => {
  const lab = read('renderer/lab-html230.js');
  assert.match(lab, /Лаборатория · экспериментально/);
  assert.match(lab, /только приложения/);
  assert.match(lab, /основные данные и статистика от лаборатории не меняются/);
});

test('B5: замер AI cache — счётчики, force не завышает hitRate, TTL/max честны', () => {
  const Coach = require('../renderer/coach229.js');
  let now = 1000000;
  const exact = Coach.createAiExact({
    sha256Hex: (s) => crypto.createHash('sha256').update(s).digest('hex'),
    now: () => now,
  });
  const l1 = exact.lookup('battle', 'p', 'm', 'промпт-с-ником', false);
  assert.ok(!String(l1.key).includes('промпт')); // ключ — хэш, не сырой промпт
  exact.store(l1.key, 'совет', 'Провайдер');
  assert.equal(exact.lookup('battle', 'p', 'm', 'промпт-с-ником', false).text, 'совет');
  assert.equal(exact.lookup('battle', 'p', 'm', 'другой', false).text, null);
  assert.equal(exact.lookup('battle', 'p', 'm', 'промпт-с-ником', true).text, null);
  const st = exact.stats();
  assert.deepEqual(
    {
      lookups: st.lookups,
      hits: st.hits,
      misses: st.misses,
      forceBypass: st.forceBypass,
      stores: st.stores,
      size: st.size,
      max: st.max,
    },
    { lookups: 4, hits: 1, misses: 2, forceBypass: 1, stores: 1, size: 1, max: 50 },
  );
  assert.equal(st.hitRate, 0.33);
  assert.equal(st.ttlMs, 6 * 3600 * 1000);
  now += st.ttlMs + 1;
  assert.equal(exact.lookup('battle', 'p', 'm', 'промпт-с-ником', false).text, null);
});
