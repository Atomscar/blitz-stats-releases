// Ежедневный live-пробник WG API (п.53). Без ключа проверяет только
// форму ответа-ошибки публичного эндпоинта (все данные WG требуют
// application_id); полная проверка — только с секретом владельца
// WG_APPLICATION_ID в CI. Ключ никогда не печатается.
'use strict';
const A4 = require('../src/section-a4.js');
const KEY = (process.env.WG_APPLICATION_ID || '').trim();
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  return res.json();
}
async function main() {
  if (!KEY) {
    const d = await getJson('https://api.wotblitz.eu/wotb/encyclopedia/info/');
    const v = A4.validateWgResponse('encyclopediaVehicles', d);
    console.log(
      'wg-probe: секрета WG_APPLICATION_ID нет — проверена только форма ошибки:',
      JSON.stringify(d).slice(0, 160),
    );
    if (!v.wgError) {
      console.error('wg-probe: FAIL — ожидалась ошибка WG без ключа');
      process.exit(1);
    }
    console.log('wg-probe: OK (частично, полная проверка заблокирована секретом владельца)');
    return;
  }
  const acc = process.env.WG_PROBE_ACCOUNT_ID || '596244581';
  const info = await getJson(
    'https://api.wotblitz.eu/wotb/account/info/?application_id=' +
      encodeURIComponent(KEY) +
      '&account_id=' +
      acc +
      '&extra=statistics.rating',
  );
  const v1 = A4.validateWgResponse('accountInfo', info);
  console.log('account/info:', v1.ok ? 'OK' : JSON.stringify(v1.errors));
  const tanks = await getJson(
    'https://api.wotblitz.eu/wotb/tanks/stats/?application_id=' +
      encodeURIComponent(KEY) +
      '&account_id=' +
      acc,
  );
  const v2 = A4.validateWgResponse('tanksStats', tanks);
  console.log('tanks/stats:', v2.ok ? 'OK' : JSON.stringify(v2.errors.slice(0, 5)));
  if (!v1.ok || !v2.ok) process.exit(1);
  console.log('wg-probe: OK');
}
main().catch((e) => {
  console.error('wg-probe: FAIL', e.message);
  process.exit(1);
});
