// heartbeat-ping.js — п.42: пинг heartbeat-монитора после ежедневного
// снапшот-джоба 03:00. URL берётся ТОЛЬКО из переменной окружения
// HEARTBEAT_URL (в GitHub Actions — secret или variable репозитория
// канала); чужой URL в код не хардкодится. Нет переменной — честный
// пропуск с exit 0: снапшот важнее мониторинга, джоб не падаем.
// Usage: HEARTBEAT_URL=<url из дашборда монитора> node tools/heartbeat-ping.js
'use strict';

async function ping(url, fetchImpl) {
  if (!url || !/^https:\/\//.test(String(url))) {
    return { skipped: true, reason: 'HEARTBEAT_URL не задан или не https' };
  }
  const doFetch = fetchImpl || fetch;
  try {
    const res = await doFetch(String(url), {
      method: 'GET',
      signal: AbortSignal.timeout(10000),
    });
    return { skipped: false, ok: !!res.ok, status: res.status };
  } catch (e) {
    return { skipped: false, ok: false, status: 0, error: String((e && e.message) || e) };
  }
}

if (require.main === module) {
  ping(process.env.HEARTBEAT_URL).then((r) => {
    console.log('[heartbeat]', JSON.stringify(r));
    process.exit(0); // мониторинг не должен ронять снапшот-джоб
  });
}

module.exports = { ping };
