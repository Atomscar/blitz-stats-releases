'use strict';
// security-extra230.cjs — дополнительные security-гейты 2.3.0.
// ПСЕК4 (секреты в артефакте), ПСЕК8 (CI-runtime конфиг), ПСЕК9
// (Workers/Conftest-политика), ПСЕК10 (лицензии vendored + OpenVEX),
// ПDAST9 (шаблоны/OpenAPI/цель только localhost-preview),
// ПOPENGREP2 (HTML-taint аудит inline innerHTML, ратчет по хэшам),
// ПOPENGREP7 (Regexploit-эвристика + Electron-аудит).
// Значения секретов никогда не печатаются: только файл и правило.
// SKIP здесь нет: отсутствующий обязательный вход = FAIL (exit 1).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const fails = [];
const notes = [];
function fail(m) {
  fails.push(m);
}
function note(m) {
  notes.push(m);
}
function walk(dir, exts, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    // П22УП232: служебные каталоги поименно, песочница мутаций вне обхода.
    if (
      [
        'node_modules',
        '.git',
        '.stryker-tmp',
        '.wrangler',
        'dist',
        '.tools',
        '.github',
        '.cache',
        'coverage',
        '.nyc_output',
        'jscpd-report',
      ].includes(e.name)
    )
      continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (!exts || exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}
function rel(root, p) {
  return path.relative(root, p).split(path.sep).join('/');
}
function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(p + ': битый JSON: ' + e.message);
    return null;
  }
}

// --- ПСЕК4: секреты в артефакте (asar/dist/установщик) ---
const SECRET_RULES = [
  ['private-key-pem', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ['ed25519-private-jwk', /"kty"\s*:\s*"OKP"[^}]*"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/g],
  ['wg-application-id-assignment', /application_id["']?\s*[:=]\s*["'][0-9a-f]{32}["']/gi],
  [
    'generic-secret-assignment',
    /(?:api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'][A-Za-z0-9_\-./+]{24,}["']/gi,
  ],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/g],
  [
    'cloudflare-api-token-assignment',
    /CLOUDFLARE_API_TOKEN["']?\s*[:=]\s*["'][A-Za-z0-9_-]{30,}["']/g,
  ],
];
const PLACEHOLDER = /xxxx|placeholder|example|test[-_ ]?key|your[-_]/i;
function scanArtifactFile(file) {
  const buf = fs.readFileSync(file);
  const text = buf.toString('latin1');
  for (const [id, re] of SECRET_RULES) {
    re.lastIndex = 0;
    let m = re.exec(text);
    let count = 0;
    while (m) {
      const quoted = m[0].match(/["']([^"']{8,})["']/);
      const repeated = quoted && new Set(quoted[1]).size <= 2;
      if (!PLACEHOLDER.test(m[0]) && !repeated) count++;
      m = re.exec(text);
    }
    if (count)
      fail(
        'artifact: ' + file + ' правило ' + id + ' находок ' + count + ' (значение не печатается)',
      );
  }
}
function cmdArtifact(paths) {
  if (!paths.length) fail('artifact: не задан путь артефакта (SKIP не зелёный)');
  let files = 0;
  for (const p of paths) {
    if (!fs.existsSync(p)) {
      fail('artifact: нет пути ' + p + ' (SKIP не зелёный)');
      continue;
    }
    const list = fs.statSync(p).isDirectory() ? walk(p, null, []) : [p];
    for (const f of list) {
      files++;
      scanArtifactFile(f);
    }
  }
  note('artifact: просканировано файлов ' + files);
}

// --- ПOPENGREP2: HTML-taint аудит inline-скриптов ---
// escHtml/escAttr — реальные санитайзеры дерева; String() — НЕ
// санитайзер и из списка убран (ПOPENGREP2, аудит 13 Dec).
const SAFE_RHS =
  /^(\s*['"`][^'"`$]*['"`]\s*$|\s*(esc|escHtml|escapeHtml|escAttr|sanitize|sanitizeHtml|DOMPurify\.sanitize|Number|parseInt|parseFloat)\s*\(|\s*['"`])/;
// Сегментный классификатор аудита: map-join с экранированием
// (палитра команд) безопасен, хотя RHS не начинается с кавычки.
let classifyRhs = null;
let extractRhs = null;
try {
  const audit = require('./html-taint-audit230.cjs');
  classifyRhs = audit.classifyRhs;
  extractRhs = audit.extractRhs;
} catch (e) {
  classifyRhs = null;
  console.log('NOTE html-taint: нет html-taint-audit230.cjs рядом: ' + e.message);
}
function htmlTaintSites(root) {
  const sites = [];
  let handlers = 0;
  for (const html of walk(root, ['.html'], [])) {
    const text = fs.readFileSync(html, 'utf8');
    handlers += (text.match(/\son[a-z]+\s*=/gi) || []).length;
    for (const sm of text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      const js = sm[1];
      for (const m of js.matchAll(/\.(innerHTML|outerHTML)\s*\+?=\s*([^;\n]+)/g)) {
        const rhs = m[2].trim();
        // Полный RHS для классификации: захват [^;\n]+ режется на
        // первом ';' внутри map-колбэка; хэш baseline — по старому
        // захвату, чтобы ратчет не переписывать.
        const fullRhs =
          extractRhs !== null ? extractRhs(js, m.index + m[0].length - m[2].length) : rhs;
        const safe =
          (SAFE_RHS.test(rhs) &&
            !/\$\{(?!\s*(esc|escHtml|escapeHtml|escAttr|sanitize|Number|parseInt))/.test(rhs)) ||
          (classifyRhs !== null && ['literal', 'escaped'].includes(classifyRhs(fullRhs)));
        const hash = crypto
          .createHash('sha256')
          .update(rel(root, html) + '|' + m[1] + '|' + rhs.replace(/\s+/g, ' '))
          .digest('hex')
          .slice(0, 16);
        sites.push({ file: rel(root, html), sink: m[1], hash, safe });
      }
      for (const m of js.matchAll(/\.(insertAdjacentHTML|write)\s*\(([^;\n]+)/g)) {
        const hash = crypto
          .createHash('sha256')
          .update(rel(root, html) + '|' + m[1] + '|' + m[2].replace(/\s+/g, ' '))
          .digest('hex')
          .slice(0, 16);
        sites.push({ file: rel(root, html), sink: m[1], hash, safe: false });
      }
    }
  }
  return { sites, handlers };
}
function cmdHtmlTaint(root, writeBaseline) {
  const { sites, handlers } = htmlTaintSites(root);
  const unsafe = sites.filter((s) => !s.safe);
  const baselinePath = path.join(root, '.github', 'html-taint-baseline.json');
  if (writeBaseline) {
    const data = {
      comment:
        'ПOPENGREP2-230: ратчет inline innerHTML по хэшам мест; новый хэш = FAIL, список только вниз при выносе inline в .js / санитайзере. CSP enforcing не закрыт этим гейтом.',
      inlineHandlersCeiling: handlers,
      unsafeHashes: [...new Set(unsafe.map((s) => s.hash))].sort(),
    };
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    fs.writeFileSync(baselinePath, JSON.stringify(data, null, 2) + '\n');
    note(
      'html-taint: baseline записан unsafe=' + data.unsafeHashes.length + ' handlers=' + handlers,
    );
    return;
  }
  if (!fs.existsSync(baselinePath)) {
    fail('html-taint: нет .github/html-taint-baseline.json (SKIP не зелёный)');
    return;
  }
  const base = readJson(baselinePath);
  if (!base) return;
  const known = new Set(base.unsafeHashes || []);
  for (const s of unsafe) {
    if (!known.has(s.hash))
      fail('html-taint: новое несанитизированное место ' + s.file + ' ' + s.sink + ' #' + s.hash);
  }
  const current = new Set(unsafe.map((s) => s.hash));
  const stale = [...known].filter((h) => !current.has(h));
  if (stale.length)
    note('html-taint: baseline можно ужать на ' + stale.length + ' (места исчезли)');
  if (handlers > (base.inlineHandlersCeiling || 0)) {
    fail(
      'html-taint: inline-обработчиков ' + handlers + ' > потолка ' + base.inlineHandlersCeiling,
    );
  }
  note(
    'html-taint: мест ' +
      sites.length +
      ' unsafe ' +
      unsafe.length +
      '/' +
      known.size +
      ' handlers ' +
      handlers +
      '/' +
      base.inlineHandlersCeiling,
  );
}

// --- ПСЕК9: Workers-контроли + Conftest-политика wrangler ---
const FETCH_ALLOW = [
  'api.resend.com',
  'challenges.cloudflare.com',
  'text.pollinations.ai',
  'gen.pollinations.ai',
  'api.deepseek.com',
  'generativelanguage.googleapis.com',
  'openrouter.ai',
];
function cmdWrangler(root) {
  const tomls = walk(root, ['wrangler.toml'], []);
  if (!tomls.length) fail('wrangler: нет wrangler.toml (SKIP не зелёный)');
  for (const t of tomls) {
    const text = fs.readFileSync(t, 'utf8');
    const name = rel(root, t);
    for (const key of ['name', 'main', 'compatibility_date']) {
      if (!new RegExp('^' + key + '\\s*=', 'm').test(text)) fail(name + ': нет ' + key);
    }
    if (!/\[observability\][\s\S]*?enabled\s*=\s*true/.test(text))
      fail(name + ': observability не включён');
    const vars = (text.split('[vars]')[1] || '').split(/\n\[/)[0];
    // ПСЕК9-230: [vars] — только несекретная конфигурация из allowlist
    // (та же политика, что policy/wrangler.rego для Conftest).
    const VARS_ALLOW = new Set([
      'ED25519_PUBLIC_KEY_JWK',
      'ED25519_PREVIOUS_PUBLIC_KEY_JWK',
      'ED25519_PREVIOUS_KID',
      'ED25519_PREVIOUS_EXPIRES_AT',
      'RESEND_FROM',
      'TURNSTILE_REQUIRED',
      'FLAGS_JSON',
    ]);
    for (const m of vars.matchAll(/^([A-Z0-9_]+)\s*=\s*"([^"]*)"/gm)) {
      if (
        /(SECRET|TOKEN|PRIVATE|PASSWORD|API_KEY|SALT)/.test(m[1]) &&
        m[2] &&
        !m[1].includes('PUBLIC')
      ) {
        fail(name + ': секретоподобная var со значением: ' + m[1]);
      }
      if (!VARS_ALLOW.has(m[1])) fail(name + ': var вне allowlist [vars]: ' + m[1]);
      if (m[1] === 'TURNSTILE_REQUIRED' && m[2] !== '1') {
        fail(name + ': TURNSTILE_REQUIRED допустим только "1"');
      }
    }
    // ПСЕК9-230: Rate Limiting binding обязателен в каждом воркере.
    const rl = text.match(
      /\[\[ratelimits\]\][\s\S]*?name\s*=\s*"RATE_LIMITER"[\s\S]*?namespace_id\s*=\s*"[0-9]+"[\s\S]*?simple\s*=\s*\{\s*limit\s*=\s*([0-9]+)\s*,\s*period\s*=\s*(10|60)\s*\}/,
    );
    if (!rl || Number(rl[1]) < 1) {
      fail(name + ': нет [[ratelimits]] RATE_LIMITER (namespace_id цифры, limit>0, period 10|60)');
    }
    // ПСЕК9-230: D1 binding именно DB с database_id/database_name.
    if (
      !/\[\[d1_databases\]\][\s\S]*?binding\s*=\s*"DB"[\s\S]*?database_name\s*=\s*"[^"]+"[\s\S]*?database_id\s*=\s*"[^"]+"/.test(
        text,
      )
    ) {
      fail(name + ': нет [[d1_databases]] binding=DB с database_name/database_id');
    }
    if (/workers_dev\s*=\s*true/.test(text) && /\[\[routes\]\]/.test(text)) {
      fail(name + ': workers_dev=true при routes (лишний публичный вход)');
    }
  }
  // Код воркеров: rate-limit, Turnstile fail-closed, SSRF-allowlist, D1 без конкатенации.
  const workerSrc = walk(root, ['.js'], []).filter(
    (f) => !f.includes('/tools/') && !f.includes('/test'),
  );
  let sawRate = false;
  for (const f of workerSrc) {
    const src = fs.readFileSync(f, 'utf8');
    if (/rateLimit|rate.?limit/i.test(src)) sawRate = true;
    for (const m of src.matchAll(/fetch\(\s*['"`](https:\/\/[^'"`]+)/g)) {
      let host = '';
      try {
        host = new URL(m[1]).hostname;
      } catch (e) {
        fail(rel(root, f) + ': битый fetch URL: ' + e.message);
        continue;
      }
      if (!FETCH_ALLOW.some((a) => host === a || host.endsWith('.' + a))) {
        fail(rel(root, f) + ': fetch вне SSRF-allowlist: ' + host);
      }
    }
    // ПСЕК9-230 SSRF: fetch по URL из env — только через
    // safeExternalUrl (https, без кредов, не localhost/private).
    for (const m of src.matchAll(/fetch\(\s*(?:String\()?env\./g)) {
      void m;
      fail(rel(root, f) + ': fetch(env.*) без safeExternalUrl (SSRF-правило ПСЕК9)');
    }
    // ПСЕК9-230 D1: интерполяция в prepare-шаблоне — только
    // placeholders (?-список) и имена table/keyCol из allowlist-валидатора.
    for (const m of src.matchAll(/\.prepare\(\s*`[^`]*\$\{([A-Za-z_$][\w$]*)\}/g)) {
      if (!['placeholders', 'table', 'keyCol'].includes(m[1])) {
        fail(rel(root, f) + ': D1 prepare с интерполяцией ${' + m[1] + '} вне allowlist');
      }
    }
    for (const m of src.matchAll(/\.prepare\(\s*['"`][^'"`]*['"`]\s*\+\s*([A-Za-z_$][\w$]*)/g)) {
      // Разрешено только имя таблицы из литерального allowlist-массива
      // и conds из литеральных фрагментов с ?-bind (error-reports
      // /reports: значения только через .bind(...params)).
      const loopRe = new RegExp('for\\s*\\(\\s*const\\s+' + m[1] + '\\s+of\\s*\\[[^\\]]*\\]');
      const condsOk =
        m[1] === 'conds' && ![...src.matchAll(/conds\.push\(\s*([^'")\s][^)]*)\)/g)].length;
      if (!loopRe.test(src) && !condsOk) {
        fail(
          rel(root, f) + ': D1 prepare с конкатенацией SQL вне allowlist (нужны bind-параметры)',
        );
      }
    }
    if (/turnstile/i.test(src) && !/turnstileOk/.test(src)) {
      fail(rel(root, f) + ': Turnstile упомянут без fail-closed гейта turnstileOk');
    }
  }
  if (tomls.length && !sawRate) fail('wrangler: rate-limit не найден в коде воркеров');
  // ПСЕК9-230: binding в конфиге без вызова в коде — мёртвая защита.
  if (
    tomls.length &&
    !workerSrc.some((f) => fs.readFileSync(f, 'utf8').includes('bindingRateOk'))
  ) {
    fail('wrangler: RATE_LIMITER binding есть, bindingRateOk в коде нет');
  }
  const rego = path.join(root, 'policy', 'wrangler.rego');
  if (!fs.existsSync(rego)) fail('wrangler: нет policy/wrangler.rego для Conftest (ПСЕК9)');
  else {
    const r = fs.readFileSync(rego, 'utf8');
    for (const rule of [
      'secret_var',
      'vars_allowlist',
      'observability',
      'turnstile_required',
      'ratelimit_binding',
      'd1_binding',
      'compatibility_date',
    ]) {
      if (!r.includes(rule)) fail('policy/wrangler.rego: нет правила ' + rule);
    }
  }
  note('wrangler: конфигов ' + tomls.length);
}

// --- ПСЕК10: лицензии vendored/assets + OpenVEX ---
function cmdLicenses(root) {
  const notices = ['THIRD-PARTY-NOTICES.md', 'src-build/THIRD-PARTY-NOTICES.md'].some((p) =>
    fs.existsSync(path.join(root, p)),
  );
  if (!notices) fail('licenses: нет THIRD-PARTY-NOTICES.md');
  const vexPath = path.join(root, '.github', 'openvex.json');
  if (!fs.existsSync(vexPath)) fail('licenses: нет .github/openvex.json (OpenVEX к SBOM)');
  else {
    const vex = readJson(vexPath);
    if (vex) {
      if (!String(vex['@context'] || '').includes('openvex')) fail('openvex: нет @context openvex');
      for (const st of vex.statements || []) {
        if (!st.status || !st.action_statement)
          fail('openvex: statement без status/action_statement');
      }
      note('licenses: OpenVEX statements ' + (vex.statements || []).length);
    }
  }
  let vendored = 0;
  for (const dir of ['assets', 'src-build/assets', 'vendor']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of walk(abs, ['.js', '.css', '.txt', '.md'], [])) {
      vendored++;
      const text = fs.readFileSync(f, 'utf8');
      // Фронт C: упоминание AGPL в атрибуции .md (код не копировался) —
      // не vendored copyleft, а юр. остаток владельцу (ScanCode FAIL
      // честен, whitelist нет). FAIL: текст GPL/SPDX/декларация/код.
      const hardCopyleft =
        /GNU (?:AFFERO )?GENERAL PUBLIC LICENSE|SPDX-License-Identifier:\s*(?:AGPL|GPL)-/.test(
          text,
        ) ||
        /(?:licensed under|licen[cs]e\s*[:=]|под лицензией)\s*(?:the\s*)?(?:AGPL|GPL)[- ]?3/i.test(
          text,
        );
      const mention = /AGPL-3|GPL-3\.0/.test(text);
      if (!/LGPL/.test(text) && (hardCopyleft || (mention && !f.endsWith('.md')))) {
        fail('licenses: copyleft GPL/AGPL в vendored: ' + rel(root, f));
      } else if (mention && f.endsWith('.md')) {
        note('licenses: упоминание AGPL/GPL в атрибуции ' + rel(root, f) + ' (юр. остаток)');
      }
    }
    const hasAttribution = fs.readdirSync(abs).some((n) => /LICENSE|ATTRIBUTION|OFL/i.test(n));
    if (!hasAttribution) fail('licenses: в ' + dir + ' нет LICENSE/ATTRIBUTION файла');
  }
  note('licenses: vendored текстовых файлов ' + vendored);
}

// --- ПOPENGREP7: Regexploit-эвристика (в CI настоящий regexploit) ---
function cmdRegex(root) {
  let total = 0;
  let blind = 0;
  for (const f of walk(root, ['.js'], [])) {
    if (f.endsWith('.min.js') || f.includes('/tools/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    blind += (src.match(/\\p\{/g) || []).length;
    for (const m of src.matchAll(
      /(?:=|\(|,|:|!|&|\||\?|;|\breturn)\s*\/((?:\\.|[^/\\\n])+)\/[gimsuy]*/g,
    )) {
      total++;
      const body = m[1];
      // Классический ReDoS: группа из одного квантифицированного атома
      // под внешним квантификатором; (?:\.[a-z-]+)* с разделителем безопасна.
      if (/\(\?:?(?:\[[^\]]+\]|\\.|.)[+*]\)[+*]/.test(body)) {
        fail(
          'regex: вложенный квантификатор (ReDoS-риск) в ' +
            rel(root, f) +
            ': /' +
            body.slice(0, 60) +
            '/',
        );
      }
    }
  }
  note(
    'regex: литералов ' + total + ', слепое пятно \\p{...} ' + blind + ' (regexploit их не парсит)',
  );
}

// --- ПOPENGREP7: Electron-аудит (в CI Electronegativity) ---
function cmdElectron(root) {
  const main = walk(root, ['main.js'], []).sort(
    (a, b) => fs.statSync(b).size - fs.statSync(a).size,
  )[0];
  if (!main) {
    fail('electron: нет main.js (SKIP не зелёный)');
    return;
  }
  const src = fs.readFileSync(main, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const windows = (src.match(/new BrowserWindow\(/g) || []).length;
  const hardened = (src.match(/hardenWebContents\([a-zA-Z.]+webContents/g) || []).length;
  if (hardened < windows) fail('electron: окон ' + windows + ', hardenWebContents ' + hardened);
  for (const [label, re] of [
    ['nodeIntegration:true', /nodeIntegration:\s*true/],
    ['contextIsolation:false', /contextIsolation:\s*false/],
    ['webSecurity:false', /webSecurity:\s*false/],
    ['allowRunningInsecureContent:true', /allowRunningInsecureContent:\s*true/],
  ]) {
    if (re.test(src)) fail('electron: запрещённая настройка ' + label);
  }
  const aux = (src.match(/disableBlinkFeatures:\s*'Auxclick'/g) || []).length;
  if (aux < windows) fail('electron: Auxclick отключён не везде: ' + aux + '/' + windows);
  if (/\[TEST\][^\n]*(apiKey|application_id|wgKey)[^\n]*\+/.test(src)) {
    fail('electron: [TEST]-лог печатает значение ключа');
  }
  const pkgPath = path.join(path.dirname(main), 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = readJson(pkgPath);
    const ev = pkg?.devDependencies?.electron;
    if (!ev || !/^\d+\.\d+\.\d+$/.test(ev))
      fail('electron: версия Electron не запинена точно: ' + ev);
    else note('electron: версия ' + ev + ' окон ' + windows + ' harden ' + hardened);
  }
}

// --- ПDAST9: шаблоны/OpenAPI/цель ---
function dastTargetAllowed(url) {
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return 'битый URL: ' + e.message;
  }
  const host = u.hostname;
  if (['127.0.0.1', 'localhost', '::1'].includes(host)) return null;
  if (/preview|staging|-git-|\.pages\.dev$/.test(host) && host !== 'blitz-stats.pages.dev')
    return null;
  return 'цель запрещена (только localhost/Miniflare/preview, никогда прод): ' + host;
}
function cmdDast(root) {
  const tplDir = path.join(root, 'dast', 'nuclei-templates');
  if (!fs.existsSync(tplDir)) fail('dast: нет dast/nuclei-templates (SKIP не зелёный)');
  else {
    const tpls = fs.readdirSync(tplDir).filter((f) => f.endsWith('.yaml'));
    if (tpls.length < 4) fail('dast: nuclei-шаблонов ' + tpls.length + ' < 4');
    for (const t of tpls) {
      const text = fs.readFileSync(path.join(tplDir, t), 'utf8');
      for (const key of ['id:', 'severity:', 'matchers:']) {
        if (!text.includes(key)) fail('dast: шаблон ' + t + ' без ' + key);
      }
      if (/https:\/\/(?!127\.0\.0\.1|localhost)/.test(text))
        fail('dast: шаблон ' + t + ' содержит внешний URL');
    }
    note('dast: nuclei-шаблонов ' + tpls.length);
  }
  const oaPath = path.join(root, 'openapi.json');
  if (!fs.existsSync(oaPath)) fail('dast: нет openapi.json для Schemathesis');
  else {
    const oa = readJson(oaPath);
    if (oa && (!oa.paths || !Object.keys(oa.paths).length)) fail('dast: openapi без paths');
    if (oa) note('dast: openapi paths ' + Object.keys(oa.paths || {}).length);
  }
  for (const bad of [
    'https://blitz-stats.pages.dev/',
    'https://blitz-stats-licenses.atomscar1.workers.dev/',
  ]) {
    if (!dastTargetAllowed(bad)) fail('dast: guard пропустил прод-цель ' + bad);
  }
  for (const ok of ['http://127.0.0.1:8787/', 'https://abc123.blitz-stats.pages.dev/']) {
    const err = dastTargetAllowed(ok);
    if (err) fail('dast: guard отклонил разрешённую цель ' + ok + ': ' + err);
  }
}

// --- ПСЕК8: CI-runtime конфиг (Scorecard/Harden-Runner/poutine) ---
function cmdCiRuntime(root) {
  const wfDir = path.join(root, '.github', 'workflows');
  const files = fs.existsSync(wfDir)
    ? fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f) /* П23WF234 оба расширения */)
    : [];
  const all = files.map((f) => fs.readFileSync(path.join(wfDir, f), 'utf8')).join('\n');
  if (!/ossf\/scorecard-action@[0-9a-f]{40}/.test(all))
    fail('ci-runtime: нет OpenSSF Scorecard (SHA-пин)');
  if (!/cron:/.test(all) || !/scorecard/i.test(all))
    fail('ci-runtime: Scorecard не weekly/schedule');
  if (!/step-security\/harden-runner@[0-9a-f]{40}/.test(all))
    fail('ci-runtime: нет Harden-Runner (SHA-пин)');
  if (!/egress-policy:\s*audit/.test(all)) fail('ci-runtime: Harden-Runner не в audit-режиме');
  if (!/boostsecurityio\/poutine-action@[0-9a-f]{40}/.test(all))
    fail('ci-runtime: нет poutine (SHA-пин)');
  note('ci-runtime: workflows ' + files.length);
}

function cmdRegexList(root) {
  for (const f of walk(root, ['.js'], [])) {
    if (f.endsWith('.min.js') || f.includes('/tools/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(
      /(?:=|\(|,|:|!|&|\||\?|;|\breturn)\s*\/((?:\\.|[^/\\\n])+)\/[gimsuy]*/g,
    )) {
      if (!m[1].includes('\\p{')) console.log(m[1]);
    }
  }
}

// --- ФF-230: ScanCode вердикт (паритет desktop security-ci230) ---
// lgpl AND gpl — copyleft; scan_errors/0 файлов/0 выражений — FAIL;
// SPDX-поля проверяются как обычные выражения.
// Фаза 32, решение владельца 17 Dec 2026: whitelist ровно одного
// файла и выражения. src-build/assets/offline/README.md — собственная
// опись офлайн-ассетов; ScanCode прочитал раздел «Лицензии и
// атрибуция»: код BlitzKit (AGPL-3.0) не копировался, взяты только
// данные/картинки; CC BY-SA 3.0 — лицензия текста вики. Атрибуция:
// THIRD-PARTY-NOTICES.md и assets/ATTRIBUTION.md. Любой другой файл
// или выражение, scan_errors и пустой скан остаются FAIL.
const SCANCODE_WHITELIST = [
  {
    pathSuffix: 'src-build/assets/offline/README.md',
    tokens: ['agpl-3.0', 'agpl-3.0-plus', 'cc-by-sa-3.0'],
  },
];
function isScancodeWhitelisted(filePath, expr) {
  const p = String(filePath || '')
    .split('\\')
    .join('/');
  const tokens = new Set(
    String(expr || '')
      .toLowerCase()
      .split(/[^a-z0-9.+-]+/)
      .filter((t) => t && t !== 'and' && t !== 'or' && t !== 'with'),
  );
  return SCANCODE_WHITELIST.some(
    (w) =>
      p.endsWith(w.pathSuffix) &&
      tokens.size === w.tokens.length &&
      w.tokens.every((t) => tokens.has(t)),
  );
}
function cmdScancode(file) {
  if (!fs.existsSync(file)) return fail('scancode: нет отчёта ' + file + ' (SKIP не зелёный)');
  const data = readJson(file);
  if (!data) return;
  const files = Array.isArray(data.files) ? data.files : null;
  if (!files) return fail('scancode: нет массива files в отчёте');
  if (!files.length) fail('scancode: 0 файлов — скан пуст, SKIP не зелёный');
  if (Array.isArray(data.errors) && data.errors.length)
    fail('scancode: ошибки в заголовке отчёта: ' + data.errors.length);
  let expressions = 0;
  for (const raw of files) {
    const f = raw && typeof raw === 'object' ? raw : {};
    if (Array.isArray(f.scan_errors) && f.scan_errors.length)
      fail('scancode: scan_errors в ' + (f.path || '(без пути)'));
    const rawExprs = []
      .concat(f.license_expressions || [])
      .concat(f.detected_license_expression ? [f.detected_license_expression] : [])
      .concat(f.license_expression_spdx ? [f.license_expression_spdx] : [])
      .concat(f.detected_license_expression_spdx ? [f.detected_license_expression_spdx] : []);
    // Фронт C: SPDX-поле — зеркало того же выражения, не вторая
    // находка: дедуп по нормализованной форме, FAIL честен (1 файл).
    const seenExpr = new Set();
    const exprs = rawExprs.filter((e) => {
      const norm = String(e || '')
        .toLowerCase()
        .replace(/(a?gpl-3\.0)-(only|or-later|plus)/g, '$1')
        .replace(/[()]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .sort()
        .join(' ');
      if (seenExpr.has(norm)) return false;
      seenExpr.add(norm);
      return true;
    });
    for (const e of exprs) {
      expressions++;
      const tokens = String(e || '')
        .toLowerCase()
        .split(/[^a-z0-9.+-]+/)
        .filter(Boolean);
      if (tokens.some((t) => /^(a?gpl)(-|$)/.test(t)) && !isScancodeWhitelisted(f.path, e))
        fail('scancode: copyleft ' + e + ' в ' + (f.path || '(без пути)'));
    }
  }
  if (files.length && expressions === 0)
    fail('scancode: 0 лицензионных выражений — скан ничего не доказал');
  note('scancode: файлов ' + files.length + ', выражений ' + expressions);
}

const cmd = process.argv[2];
const arg = process.argv[3] || '.';
if (cmd === 'artifact') cmdArtifact(process.argv.slice(3));
else if (cmd === 'html-taint')
  cmdHtmlTaint(path.resolve(arg), process.argv.includes('--write-baseline'));
else if (cmd === 'wrangler') cmdWrangler(path.resolve(arg));
else if (cmd === 'licenses') cmdLicenses(path.resolve(arg));
else if (cmd === 'regex') cmdRegex(path.resolve(arg));
else if (cmd === 'regex-list') cmdRegexList(path.resolve(arg));
else if (cmd === 'electron') cmdElectron(path.resolve(arg));
else if (cmd === 'dast') cmdDast(path.resolve(arg));
else if (cmd === 'dast-target') {
  const err = dastTargetAllowed(arg);
  if (err) fail(err);
  else note('dast-target: разрешена ' + arg);
} else if (cmd === 'ci-runtime') cmdCiRuntime(path.resolve(arg));
else if (cmd === 'scancode') cmdScancode(path.resolve(arg));
else if (cmd === 'all-local') {
  const root = path.resolve(arg);
  cmdHtmlTaint(root, false);
  cmdLicenses(root);
  cmdRegex(root);
  cmdCiRuntime(root);
  if (walk(root, ['main.js'], []).length) cmdElectron(root);
  if (walk(root, ['wrangler.toml'], []).length) cmdWrangler(root);
  // QC 23:32 CET: dast безусловный — отсутствующие dast/ и
  // openapi.json краснеют поименно, тихий пропуск запрещён.
  cmdDast(root);
} else {
  console.error(
    'usage: security-extra230.cjs artifact|html-taint|wrangler|licenses|regex|electron|dast|dast-target|ci-runtime|scancode|all-local [root]',
  );
  process.exit(2);
}
for (const n of notes) console.log('NOTE ' + n);
if (fails.length) {
  for (const f of fails) console.log('FAIL ' + f);
  console.log('security-extra230 ' + cmd + ': FAIL ' + fails.length);
  process.exit(1);
}
console.log('security-extra230 ' + cmd + ': PASS');
