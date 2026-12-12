// Тест скелета приёмника (п.31): health, валидация, rate-limit, R2 mock.

import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from './worker.js';

function req(path, opts) {
  return new Request('https://example.invalid' + path, opts);
}
const META = JSON.stringify({
  kind: 'crash-dump',
  version: '2.2.8',
  platform: 'win32',
  arch: 'x64',
  size: 4,
});

test('health и 404', async () => {
  const h = await handle(req('/health'), {});
  assert.equal(h.status, 200);
  assert.equal((await h.json()).ok, true);
  assert.equal((await handle(req('/nope'), {})).status, 404);
});

test('дамп без мета/большой отклоняется, валидный кладётся в R2', async () => {
  const bad = await handle(
    req('/crash', { method: 'POST', headers: { 'content-length': '4' }, body: new Uint8Array(4) }),
    {},
  );
  assert.equal(bad.status, 400);
  const stored = [];
  const env = { CRASH_BUCKET: { put: async (k, v) => stored.push([k, v.byteLength]) } };
  const ok = await handle(
    req('/crash', {
      method: 'POST',
      headers: { 'x-blitz-crash-meta': META, 'content-length': '4' },
      body: new Uint8Array(4),
    }),
    env,
  );
  assert.equal(ok.status, 200);
  assert.equal(stored.length, 1);
  assert.match(stored[0][0], /^crashes\/2\.2\.8\//);
});

test('rate-limit по IP через KV', async () => {
  const kv = new Map();
  const env = {
    CRASH_BUCKET: { put: async () => {} },
    RATE_KV: {
      get: async (k) => kv.get(k) || null,
      put: async (k, v) => kv.set(k, v),
    },
  };
  let last = null;
  for (let i = 0; i < 21; i++) {
    last = await handle(
      req('/crash', {
        method: 'POST',
        headers: {
          'x-blitz-crash-meta': META,
          'content-length': '4',
          'cf-connecting-ip': '1.2.3.4',
        },
        body: new Uint8Array(4),
      }),
      env,
    );
  }
  assert.equal(last.status, 429);
});
