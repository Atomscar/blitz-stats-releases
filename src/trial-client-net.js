// trial-client-net.js — 2.3.4, распил trial-client-core.js
// (832 строки при замороженном потолке 781): сетевой блок триала
// вынесен дословно без изменения поведения — адрес Worker,
// гейт приватного хоста (SSRF) и POST на Worker. Тело ответа
// читает общий readBodyCappedJson из server-license-core.js
// (кап 64 КБ, дубли ключей, строгий UTF-8) — второй копии в
// триале нет, как уже было в зеркале дерева. trial-client-core.js
// реэкспортирует TRIAL_WORKER_URL и postTrial прежними (===);
// публичный API trial-client.js не меняется.
const { readBodyCappedJson } = require('./server-license-core.js');
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)
const TRIAL_WORKER_URL = 'https://blitz-stats-trial.atomscar1.workers.dev/trial'; // живой Worker триала (с путём /trial!)

function isPrivateTrialHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (
    !host ||
    /* DH0126D17-ZLS05 sweep: метки хоста триала по DNS-правилам, как лицензия. */
    (!host.includes(':') &&
      (host.length > 253 ||
        host.split('.').some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)))) ||
    host === 'localhost' ||
    // EU16/GC-P12-230: reserved TLD (.example/.invalid) не SSRF-класс
    // KA15/KO01 (loopback/private IP ниже) и в проде workerUrl не
    // переопределяется; блокируем только *.localhost.
    /\.localhost$/.test(host) ||
    (!host.includes(':') && !host.includes('.')) /* DH2306D16-ZKE01 одно-меточный хост */ ||
    /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
      host,
    ) /* DH2306D16-ZKE01 */ ||
    host === '::1' ||
    host === '::' ||
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    /^fe[89ab][0-9a-f]:/.test(host) ||
    // KO01b-230: site-local fec0::/10, multicast ff00::/8,
    // documentation 2001:db8::/32, discard 100::/64.
    (host.includes(':') &&
      (/^fe[c-f][0-9a-f]:/.test(host) ||
        /^ff[0-9a-f]{2}:/.test(host) ||
        /^2001:0?db8:/.test(host) ||
        /^0?100:/.test(host)))
  )
    return true;
  // KA15-230: loopback/private/CGNAT/link-local/TEST-NET/benchmark/multicast.
  const privateV4 = (h) =>
    /^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^192\.0\.[02]\.|^198\.51\.100\.|^203\.0\.113\.|^198\.1[89]\.|^(22[4-9]|23\d|24\d|25[0-5])\./.test(
      h,
    );
  // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах (mapped DL04,
  // translated, NAT64 QM06, 6to4, Teredo, ISATAP) — общий разбор с
  // лицензией; local-use NAT64 64:ff9b:1::/48 не публичен целиком.
  if (/^64:ff9b:1:/.test(host)) return true;
  return (
    specialIpv6(host) || privateV4(host) || embeddedIpv4s(host).some(privateV4)
  ); /* ПDH0009D17-ZKX01 паритет гейтов лицензии и триала */
}

async function postTrial(deps, body) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  const fetchImpl = deps.fetchImpl || fetch;
  const url = deps.workerUrl || TRIAL_WORKER_URL;
  // EU14-230: tylko https bez credentials/query/fragment — HWID i
  let parsedUrl = null;
  try {
    parsedUrl = new URL(url);
  } catch {
    parsedUrl = null;
  }
  if (
    parsedUrl?.protocol !== 'https:' ||
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash ||
    // KA15-230: HWID/emailHash не уезжают на loopback/приватный/
    // зарезервированный хост, даже по https.
    isPrivateTrialHost(parsedUrl.hostname)
  ) {
    throw new Error('trial_worker_url_not_https');
  }
  const timeoutMs = Math.min(
    2147483647,
    Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0 ? deps.timeoutMs : 10000,
  ); // ПDU-CZAS4-230: потолок setTimeout
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('trial_timeout'));
    }, timeoutMs);
  });
  try {
    // ПAN5-230: таймаут покрывает и res.json() — зависшее тело ответа
    return await Promise.race([
      (async () => {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          // ПJL-230 (JL03): emailHash/HWID не уезжают по редиректу.
          redirect: 'error',
          signal: controller ? controller.signal : undefined,
        });
        let answer = await readBodyCappedJson(res); // П25BW-NQ04
        // HM03-230: бросающий getter answer.token/ok/reason — битый
        if (answer && typeof answer === 'object') {
          const norm = {};
          for (const k of ['ok', 'token', 'reason']) {
            try {
              norm[k] = answer[k];
            } catch {
              norm[k] = undefined;
            }
          }
          answer = norm;
        }
        // KO11-230: не-объект/ok не boolean — не вердикт активации.
        if (
          !answer ||
          typeof answer !== 'object' ||
          Array.isArray(answer) ||
          typeof answer.ok !== 'boolean'
        ) {
          return { ok: false, reason: 'unknown' };
        }
        // ПТРИАЛ230/KO11-230: статус — только целое число; '500'
        // строкой не превращается в 200.
        const status = res && Number.isInteger(res.status) ? res.status : NaN;
        const reasonNormZCD =
          typeof answer.reason === 'string' ? answer.reason.trim().toLowerCase() : ''; // ПDH1149D16-ZCD04 пара статус+причина до allowlist статусов
        const knownPairZCD =
          answer.ok === false &&
          ((status === 403 && reasonNormZCD === 'turnstile_failed') ||
            (status === 503 && reasonNormZCD === 'server_not_configured')); // ПDH1149D16-ZCD04 честные причины воркера, не сетевая ветка
        if (![200, 201, 400, 409, 422, 429].includes(status) && !knownPairZCD) {
          // ПDH1149D16-ZCD04 прочий 403/503 портала — по-прежнему ошибка транспорта
          const e = new Error('trial_http_' + status);
          e.status = status;
          throw e;
        }
        // CJ08: ok:true только на 2xx — 409-replay tombstone не снимает.
        if (answer && answer.ok === true && !(status >= 200 && status < 300)) {
          const e = new Error('trial_http_' + status + '_ok');
          e.status = status;
          throw e;
        }
        // reason — только строка из allowlist-формы.
        // ПJL-230 (JL01): регистр/пробелы нормализуются до allowlist
        // (как GX01 в лицензии): 'REVOKED' — tombstone, не unknown.
        if (answer && typeof answer === 'object' && answer.reason !== undefined) {
          const normReason =
            typeof answer.reason === 'string' ? answer.reason.trim().toLowerCase() : answer.reason;
          if (typeof normReason !== 'string' || !/^[a-z0-9_]{1,64}$/.test(normReason)) {
            answer = Object.assign({}, answer, { reason: 'unknown' });
          } else if (normReason !== answer.reason) {
            answer = Object.assign({}, answer, { reason: normReason });
          }
        }
        return answer;
      })(),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

module.exports = Object.freeze({
  TRIAL_WORKER_URL,
  isPrivateTrialHost,
  postTrial,
});
