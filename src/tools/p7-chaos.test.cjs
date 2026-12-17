// p7-chaos.test.cjs — п.81+119 (2.3.0): fault-injection / хаос-сеть
// на wg-mock через живой net-fetch: обрыв, молчание, 429, 500, битый
// JSON, WG-ошибка, slow-drip. Каждый сценарий обязан завершиться
// (resolve/reject) внутри дедлайна, а после хаоса сеть восстанавливается.
// Запуск: node --test tools/p7-chaos.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWgMock } = require('./wg-mock.cjs');
const { createNetFetch } = require('../net-fetch.js');
const A4 = require('../section-a4.js');

const { fetchJson } = createNetFetch({ userAgent: 'BlitzStats/p7-chaos' });
const PATH = '/wotb/account/info/';

async function timed(promise) {
  const t0 = Date.now();
  try {
    return { value: await promise, ms: Date.now() - t0 };
  } catch (error) {
    return { error, ms: Date.now() - t0 };
  }
}

test('81/119: все хаос-сценарии wg-mock завершаются внутри дедлайна', async () => {
  const mock = createWgMock();
  const base = await mock.listen();
  try {
    const handled = [];
    for (const sc of A4.CHAOS_SCENARIOS) {
      mock.setChaos(sc.id);
      const r = await timed(fetchJson(base + PATH, 600));
      assert.ok(r.ms < 3000, sc.id + ': завершился за ' + r.ms + ' мс, не завис');
      if (sc.id === 'timeout' || sc.id === 'offline') {
        handled.push(sc.id);
        assert.ok(r.error, sc.id + ': ожидался reject');
      } else if (sc.id === 'http-429') {
        handled.push(sc.id);
        assert.ok(r.error && r.error.statusCode === 429, '429 виден вызывающему');
        assert.ok(r.error.retryAfterMs >= 1000, 'Retry-After распарсен с полом');
      } else if (sc.id === 'http-500') {
        handled.push(sc.id);
        assert.ok(r.error && r.error.statusCode === 500);
      } else if (sc.id === 'bad-json') {
        handled.push(sc.id);
        assert.throws(() => JSON.parse(r.value), SyntaxError);
      } else if (sc.id === 'wg-error') {
        handled.push(sc.id);
        assert.equal(JSON.parse(r.value).status, 'error');
      } else if (sc.id === 'slow-drip') {
        handled.push(sc.id);
        // BX8: drip 2000 мс при дедлайне 600 — клиент обязан отвалиться
        // по таймауту, а не получить ответ за прижатые 100 мс.
        assert.ok(r.error, 'slow-drip: ожидался reject по дедлайну');
        assert.ok(r.ms >= 500, 'slow-drip реально медленный: ' + r.ms + ' мс');
      } else {
        assert.fail('сценарий без ветки ассертов: ' + sc.id);
      }
    }
    // BX7: страж покрытия — каждый сценарий матрицы обработан веткой.
    assert.deepEqual(handled.slice().sort(), A4.CHAOS_SCENARIOS.map((x) => x.id).sort());
    // Восстановление: хаос выключен — обычная фикстура снова отдаётся.
    mock.setChaos(null);
    const ok = JSON.parse(await fetchJson(base + PATH, 2000));
    assert.equal(ok.status, 'ok');
    assert.ok(mock.requests.length >= A4.CHAOS_SCENARIOS.length + 1);
  } finally {
    await mock.close();
  }
});

test('81: обрыв посреди сессии не портит следующий запрос (fault-injection)', async () => {
  const mock = createWgMock();
  const base = await mock.listen();
  try {
    const first = JSON.parse(await fetchJson(base + PATH, 2000));
    assert.equal(first.status, 'ok');
    mock.setChaos('offline');
    const broken = await timed(fetchJson(base + PATH, 1000));
    assert.ok(broken.error);
    mock.setChaos(null);
    const again = JSON.parse(await fetchJson(base + PATH, 2000));
    assert.deepEqual(again, first);
  } finally {
    await mock.close();
  }
});
