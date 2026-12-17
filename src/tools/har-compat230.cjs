'use strict';
/*
 * har-compat230.cjs — ПRUN8-230: HAR replay WG-ответов, Baseline/
 * compat-гейт, throttling-матрица. contentTracing — shipped-модуль
 * content-tracing230.js (диагностика), здесь только re-export плана.
 *
 * HAR: scrub обязателен до хранения/evidence — ключи WG
 * (application_id), токены, cookie/authorization вырезаются, остаток
 * проверяется сканером; replay гоняет записи через handler и сверяет
 * статус/тело, расхождение = красный. Compat: пол Baseline 2022
 * (widely available), API новее/не-Baseline без feature-guard в том
 * же файле = красный гейт (аналог eslint-plugin-compat без eslint).
 * Throttling: детерминированная модель профилей сети, не замер.
 */
const ContentTracing = require('../content-tracing230.js');

const SECRET_PARAMS = [
  'application_id',
  'access_token',
  'token',
  'api_key',
  'apikey',
  'key',
  'password',
  'secret',
];
const SECRET_HEADERS = ['authorization', 'cookie', 'set-cookie', 'x-api-key', 'x-auth-token'];

function isSecretParam(name) {
  return SECRET_PARAMS.includes(String(name || '').toLowerCase());
}

function scrubUrl(url, counter) {
  try {
    const u = new URL(String(url));
    for (const name of [...u.searchParams.keys()]) {
      if (isSecretParam(name)) {
        u.searchParams.set(name, '<redacted>');
        counter.params++;
      }
    }
    if (u.username || u.password) {
      u.username = '';
      u.password = '';
      counter.params++;
    }
    return u.toString();
  } catch (_e) {
    // Не URL: режем секреты регекспом и честно считаем.
    counter.unparsedUrls++;
    return String(url == null ? '' : url).replace(
      new RegExp('\\b(' + SECRET_PARAMS.join('|') + ')=[^\\s&"\']+', 'gi'),
      '$1=<redacted>',
    );
  }
}

function scrubHeaders(headers, counter) {
  if (!Array.isArray(headers)) return headers;
  return headers.map((h) => {
    if (h && SECRET_HEADERS.includes(String(h.name || '').toLowerCase())) {
      counter.headers++;
      return { ...h, value: '<redacted>' };
    }
    return h;
  });
}

function scrubTextSecrets(text, counter) {
  if (typeof text !== 'string' || !text) return text;
  return text.replace(
    new RegExp('("(?:' + SECRET_PARAMS.join('|') + ')"\\s*:\\s*")[^"]*(")', 'gi'),
    (_m, a, b) => {
      counter.bodyFields++;
      return a + '<redacted>' + b;
    },
  );
}

// Глубокая копия HAR без секретов; оригинал не мутируется.
function scrubHar(har) {
  const counter = { params: 0, headers: 0, cookies: 0, bodyFields: 0, unparsedUrls: 0 };
  const copy = JSON.parse(JSON.stringify(har == null ? null : har));
  const entries = copy?.log && Array.isArray(copy.log.entries) ? copy.log.entries : null;
  if (!entries) return { har: copy, redactions: counter, problems: ['HAR без log.entries'] };
  for (const entry of entries) {
    const req = entry.request || {};
    const res = entry.response || {};
    if (req.url) req.url = scrubUrl(req.url, counter);
    req.headers = scrubHeaders(req.headers, counter);
    res.headers = scrubHeaders(res.headers, counter);
    if (Array.isArray(req.queryString)) {
      req.queryString = req.queryString.map((q) => {
        if (q && isSecretParam(q.name)) {
          counter.params++;
          return { ...q, value: '<redacted>' };
        }
        return q;
      });
    }
    for (const side of [req, res]) {
      if (Array.isArray(side.cookies) && side.cookies.length) {
        counter.cookies += side.cookies.length;
        side.cookies = side.cookies.map((c) => ({ ...c, value: '<redacted>' }));
      }
    }
    if (req.postData) {
      if (typeof req.postData.text === 'string') {
        req.postData.text = scrubTextSecrets(req.postData.text, counter);
      }
      if (Array.isArray(req.postData.params)) {
        req.postData.params = req.postData.params.map((p) => {
          if (p && isSecretParam(p.name)) {
            counter.params++;
            return { ...p, value: '<redacted>' };
          }
          return p;
        });
      }
    }
    if (res.content && typeof res.content.text === 'string') {
      res.content.text = scrubTextSecrets(res.content.text, counter);
    }
    if (res.redirectURL) res.redirectURL = scrubUrl(res.redirectURL, counter);
  }
  return { har: copy, redactions: counter, problems: [] };
}

// Сканер остатка: после scrub секретов быть не должно.
function scanHarSecrets(har) {
  const text = JSON.stringify(har == null ? null : har);
  const findings = [];
  const paramRe = new RegExp(
    '\\b(' + SECRET_PARAMS.join('|') + ')=(?!%3Credacted%3E|<redacted>)[^\\s&"\']{8,}',
    'gi',
  );
  let m;
  m = paramRe.exec(text);
  while (m !== null) {
    findings.push('секретный параметр: ' + m[1]);
    m = paramRe.exec(text);
  }
  const headerRe =
    /"(authorization|cookie|set-cookie|x-api-key|x-auth-token)"\s*,\s*"value"\s*:\s*"(?!<redacted>)[^"]{8,}"/gi;
  m = headerRe.exec(text);
  while (m !== null) {
    findings.push('секретный заголовок: ' + m[1]);
    m = headerRe.exec(text);
  }
  const fieldRe = new RegExp(
    '"(' + SECRET_PARAMS.join('|') + ')"\\s*:\\s*"(?!<redacted>)[^"]{8,}"',
    'gi',
  );
  m = fieldRe.exec(text);
  while (m !== null) {
    findings.push('секретное поле тела: ' + m[1]);
    m = fieldRe.exec(text);
  }
  return findings;
}

function deepEqual(a, b, ignoreKeys, pathPrefix, diffs) {
  if (Object.is(a, b)) return;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
    diffs.push(pathPrefix + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
    return;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (ignoreKeys.includes(k)) continue;
    deepEqual(a[k], b[k], ignoreKeys, pathPrefix ? pathPrefix + '.' + k : k, diffs);
    if (diffs.length > 20) return;
  }
}

// Replay: handler({method,url,headers}) -> {status, bodyText|json}.
// Сверка статуса и JSON-тела (volatile-ключи игнорируются явно).
async function replayHar(har, handler, opts) {
  const o = opts || {};
  const ignoreKeys = Array.isArray(o.ignoreKeys) ? o.ignoreKeys : [];
  const entries = har?.log && Array.isArray(har.log.entries) ? har.log.entries : null;
  if (!entries?.length) {
    return { ok: false, problems: ['HAR без записей — replay не выполнен'], results: [] };
  }
  if (typeof handler !== 'function') {
    return { ok: false, problems: ['нет handler для replay'], results: [] };
  }
  const secretFindings = scanHarSecrets(har);
  if (secretFindings.length) {
    return {
      ok: false,
      problems: ['HAR с секретами в replay запрещён: ' + secretFindings.join('; ')],
      results: [],
    };
  }
  const results = [];
  const problems = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const req = entry.request || {};
    const res = entry.response || {};
    const label = (req.method || 'GET') + ' ' + String(req.url || '').slice(0, 120);
    let got;
    try {
      got = await handler({
        method: req.method || 'GET',
        url: req.url,
        headers: req.headers || [],
        postData: req.postData || null,
      });
    } catch (e) {
      problems.push(label + ': handler упал: ' + e.message);
      results.push({ label, ok: false });
      continue;
    }
    const entryProblems = [];
    if (!got || got.status !== res.status) {
      entryProblems.push('статус ' + got?.status + ' != HAR ' + res.status);
    }
    const expectedText =
      res.content && typeof res.content.text === 'string' ? res.content.text : null;
    if (expectedText != null) {
      const gotText =
        typeof got.bodyText === 'string'
          ? got.bodyText
          : got.json !== undefined
            ? JSON.stringify(got.json)
            : null;
      if (gotText == null) entryProblems.push('handler не вернул тело');
      else {
        let expectedJson;
        let gotJson;
        try {
          expectedJson = JSON.parse(expectedText);
        } catch (e) {
          expectedJson = undefined;
          entryProblems.push('тело HAR не JSON: ' + e.message);
        }
        try {
          gotJson = JSON.parse(gotText);
        } catch (e) {
          gotJson = undefined;
          entryProblems.push('тело handler не JSON: ' + e.message);
        }
        if (expectedJson !== undefined && gotJson !== undefined) {
          const diffs = [];
          deepEqual(expectedJson, gotJson, ignoreKeys, '', diffs);
          if (diffs.length) entryProblems.push('тело разошлось: ' + diffs.slice(0, 5).join('; '));
        }
      }
    }
    if (entryProblems.length) problems.push(label + ': ' + entryProblems.join('; '));
    results.push({ label, ok: entryProblems.length === 0 });
  }
  return { ok: problems.length === 0, problems, results };
}

// --- Baseline/compat-гейт ---
// Пол: Baseline 2022 widely available. Всё новее — только с guard.
const COMPAT_FLOOR = 'Baseline 2022 (widely available)';
const COMPAT_APIS = Object.freeze([
  {
    name: 'Promise.withResolvers',
    pattern: /Promise\.withResolvers\b/,
    baseline: '2024',
    guard: /typeof\s+Promise\.withResolvers|Promise\.withResolvers\s*\?|in\s+Promise/,
  },
  {
    name: 'Object.groupBy',
    pattern: /Object\.groupBy\b/,
    baseline: '2024',
    guard: /typeof\s+Object\.groupBy|Object\.groupBy\s*\?/,
  },
  {
    name: 'Map.groupBy',
    pattern: /Map\.groupBy\b/,
    baseline: '2024',
    guard: /typeof\s+Map\.groupBy|Map\.groupBy\s*\?/,
  },
  {
    name: 'Array.fromAsync',
    pattern: /Array\.fromAsync\b/,
    baseline: 'не Baseline',
    guard: /typeof\s+Array\.fromAsync|Array\.fromAsync\s*\?/,
  },
  {
    name: 'Temporal',
    pattern: /\bTemporal\./,
    baseline: 'не Baseline',
    guard: /typeof\s+Temporal|globalThis\.Temporal/,
  },
  {
    name: 'showOpenFilePicker',
    pattern: /\bshowOpenFilePicker\b/,
    baseline: 'не Baseline',
    guard: /typeof\s+.*showOpenFilePicker|showOpenFilePicker\s+in/,
  },
  {
    name: 'navigator.gpu',
    pattern: /navigator\.gpu\b/,
    baseline: 'не Baseline',
    guard: /navigator\.gpu\s*\?|typeof\s+navigator\.gpu|'gpu'\s+in\s+navigator/,
  },
  {
    name: 'RegExp.escape',
    pattern: /RegExp\.escape\b/,
    baseline: '2025',
    guard: /typeof\s+RegExp\.escape|RegExp\.escape\s*\?/,
  },
  {
    name: 'Promise.try',
    pattern: /Promise\.try\b/,
    baseline: '2025',
    guard: /typeof\s+Promise\.try|Promise\.try\s*\?/,
  },
  {
    name: 'Float16Array',
    pattern: /\bFloat16Array\b/,
    baseline: '2025',
    guard: /typeof\s+Float16Array/,
  },
  {
    name: 'Array.prototype.toSorted',
    pattern: /\.toSorted\s*\(/,
    baseline: '2023',
    guard: /\.toSorted\s*\?|typeof\s+.*toSorted/,
  },
  {
    name: 'Array.prototype.findLast',
    pattern: /\.findLast\s*\(/,
    baseline: '2023',
    guard: /\.findLast\s*\?|typeof\s+.*findLast/,
  },
  {
    name: 'AbortSignal.timeout',
    pattern: /AbortSignal\.timeout\b/,
    baseline: '2023',
    guard: /typeof\s+AbortSignal\.timeout|AbortSignal\.timeout\s*\?/,
  },
  {
    name: 'CompressionStream',
    pattern: /\bCompressionStream\b/,
    baseline: '2023',
    guard: /typeof\s+CompressionStream/,
  },
  { name: 'structuredClone', pattern: /\bstructuredClone\s*\(/, baseline: '2022', guard: null },
  { name: 'Object.hasOwn', pattern: /Object\.hasOwn\b/, baseline: '2022', guard: null },
  { name: 'Array.prototype.at', pattern: /\.at\s*\(\s*-?\d/, baseline: '2022', guard: null },
]);

// Комментарии и строки не должны триггерить гейт.
function stripCommentsAndStrings(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

function compatScan(files) {
  const problems = [];
  const guarded = [];
  for (const file of Array.isArray(files) ? files : []) {
    const code = stripCommentsAndStrings(file?.text ? file.text : '');
    for (const api of COMPAT_APIS) {
      if (!api.pattern.test(code)) continue;
      if (api.baseline === '2022') continue; // в полу, разрешено
      if (api.guard?.test(code)) {
        guarded.push(file.path + ': ' + api.name + ' (guard есть)');
      } else {
        problems.push(
          file.path +
            ': ' +
            api.name +
            ' — Baseline ' +
            api.baseline +
            ', пол ' +
            COMPAT_FLOOR +
            ', guard не найден',
        );
      }
    }
  }
  return { ok: problems.length === 0, problems, guarded, floor: COMPAT_FLOOR };
}

// --- Throttling-матрица (модель, не замер) ---
const THROTTLE_PROFILES = Object.freeze([
  { id: 'offline', kbps: 0, rttMs: 0, note: 'сети нет: честная ошибка + кэш с датой' },
  { id: 'slow-3g', kbps: 400, rttMs: 400, note: 'плохая мобильная сеть' },
  { id: 'fast-3g', kbps: 1600, rttMs: 150, note: 'обычная мобильная сеть' },
  { id: '4g', kbps: 9000, rttMs: 60, note: 'хорошая мобильная сеть' },
  { id: 'wifi', kbps: 30000, rttMs: 20, note: 'домашний Wi-Fi' },
]);

// Время передачи payload по профилю: RTT + байты/скорость.
// offline = Infinity (не «0 мс»), бюджет проверяется вызывающим.
function transferMs(profile, bytes) {
  if (!profile || !(profile.kbps > 0)) return Infinity;
  if (!Number.isFinite(bytes) || bytes < 0) return Infinity;
  return Math.round(profile.rttMs + (bytes * 8) / profile.kbps);
}

function throttlingMatrix(payloads, budgetMs) {
  const rows = [];
  const problems = [];
  for (const payload of Array.isArray(payloads) ? payloads : []) {
    for (const profile of THROTTLE_PROFILES) {
      const ms = transferMs(profile, payload.bytes);
      const within = Number.isFinite(ms) && ms <= budgetMs;
      rows.push({ payload: payload.id, bytes: payload.bytes, profile: profile.id, ms, within });
      if (profile.id !== 'offline' && !within) {
        problems.push(
          payload.id + ' на ' + profile.id + ': модель ' + ms + ' мс выше бюджета ' + budgetMs,
        );
      }
    }
  }
  return { ok: problems.length === 0, problems, rows, model: true };
}

module.exports = {
  SECRET_PARAMS,
  SECRET_HEADERS,
  scrubHar,
  scanHarSecrets,
  replayHar,
  COMPAT_FLOOR,
  COMPAT_APIS,
  compatScan,
  stripCommentsAndStrings,
  THROTTLE_PROFILES,
  transferMs,
  throttlingMatrix,
  contentTracing: ContentTracing,
};
