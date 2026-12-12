// worker.js — приёмник краш-дампов Blitz Stats (2.2.8, А2 п.31).
// СКЕЛЕТ, НЕ ЗАДЕПЛОЕН: деплой — отдельным решением владельца.
// Клиент (main.js uploadCrashDumps) шлёт дамп только при включённых
// отчётах И флаге crashDumpUpload (по умолчанию выкл). Метаданные —
// без ника/ключей/путей; дамп кладётся в R2 как есть, разбор офлайн.
// Лимиты в Worker (п.30): размер, rate-limit по IP через KV-счётчик
// (если биндинг есть), только POST /crash и GET /health.
'use strict';

const MAX_DUMP_BYTES = 5 * 1024 * 1024;
const RATE_LIMIT_PER_DAY = 20;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/health' && request.method === 'GET') {
    return json({ ok: true, service: 'blitz-crash-reports' });
  }
  if (url.pathname !== '/crash' || request.method !== 'POST') {
    return json({ ok: false, error: 'not_found' }, 404);
  }
  const len = Number(request.headers.get('content-length') || 0);
  if (!(len > 0) || len > MAX_DUMP_BYTES) {
    return json({ ok: false, error: 'bad_size' }, 413);
  }
  let meta = null;
  try {
    meta = JSON.parse(request.headers.get('x-blitz-crash-meta') || 'null');
  } catch (e) {
    meta = null;
  }
  if (!meta || meta.kind !== 'crash-dump' || typeof meta.version !== 'string') {
    return json({ ok: false, error: 'bad_meta' }, 400);
  }
  // In-Worker rate-limit (п.30): KV-счётчик по IP+день, если биндинг задан.
  if (env && env.RATE_KV) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const day = new Date().toISOString().slice(0, 10);
    const key = 'crash:' + day + ':' + ip;
    const count = Number((await env.RATE_KV.get(key)) || 0);
    if (count >= RATE_LIMIT_PER_DAY) return json({ ok: false, error: 'rate_limited' }, 429);
    await env.RATE_KV.put(key, String(count + 1), { expirationTtl: 2 * 24 * 3600 });
  }
  if (!env || !env.CRASH_BUCKET) return json({ ok: false, error: 'not_configured' }, 503);
  const body = await request.arrayBuffer();
  if (body.byteLength !== len || body.byteLength > MAX_DUMP_BYTES) {
    return json({ ok: false, error: 'bad_size' }, 413);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeVersion = meta.version.replace(/[^0-9A-Za-z.-]/g, '').slice(0, 32) || 'unknown';
  const objectKey = 'crashes/' + safeVersion + '/' + stamp + '.dmp';
  await env.CRASH_BUCKET.put(objectKey, body, {
    httpMetadata: { contentType: 'application/octet-stream' },
    customMetadata: {
      version: safeVersion,
      platform: String(meta.platform || '').slice(0, 32),
      arch: String(meta.arch || '').slice(0, 32),
    },
  });
  return json({ ok: true, stored: objectKey });
}

export default {
  fetch: handle,
};
export { handle, MAX_DUMP_BYTES, RATE_LIMIT_PER_DAY };
