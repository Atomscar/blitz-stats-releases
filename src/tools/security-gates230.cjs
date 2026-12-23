'use strict';
// security-gates230.cjs — локальный CI/security-гейт 2.3.0 (ПСЕК/ПTRUFFLE/ПOPENGREP).
// Без сети и секретов: проверяет пины actions, continue-on-error по
// allowlist с датой истечения, dependabot+cooldown, конфиг gitleaks,
// уязвимые версии lockfile и install-скрипты/deprecated по allowlist
// с датой, OpenAPI, wrangler [vars], inline innerHTML-ратчет,
// дубли *.orig/*.raw, размер main.js против --max-target-bytes.
// SKIP здесь нет: отсутствующий обязательный файл = FAIL (exit 1).
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.argv[2] || '.');
const fails = [];
const notes = [];
function fail(msg) {
  fails.push(msg);
}
function read(rel) {
  const p = path.join(root, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}
function readJson(rel) {
  const t = read(rel);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch (e) {
    fail(rel + ': битый JSON: ' + e.message);
    return null;
  }
}
function walk(dir, exts, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      e.name === 'node_modules' ||
      e.name === '.git' ||
      e.name === '.stryker-tmp' ||
      e.name === '.wrangler' ||
      e.name === '.tools' ||
      e.name === '.github' ||
      e.name === '.cache' ||
      e.name === 'coverage' ||
      e.name === '.nyc_output' ||
      e.name === 'jscpd-report' ||
      e.name === 'dist'
    )
      continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}
const today = new Date().toISOString().slice(0, 10);
function checkAllowlist(rel, needed, label) {
  const data = readJson(rel);
  const entries = data && Array.isArray(data.entries) ? data.entries : [];
  if (needed.size > 0 && !data) {
    fail(label + ': нет ' + rel + ' для ' + [...needed].join(','));
    return;
  }
  const covered = new Set();
  for (const en of entries) {
    if (!en.name || !en.reason || !en.expires) {
      fail(label + ': запись без name/reason/expires в ' + rel);
      continue;
    }
    if (en.expires < today) fail(label + ': истёк allowlist ' + en.name + ' (' + en.expires + ')');
    covered.add(en.name);
  }
  for (const n of needed) if (!covered.has(n)) fail(label + ': не покрыт allowlist: ' + n);
  for (const n of covered)
    if (!needed.has(n)) notes.push(label + ': лишняя запись allowlist (убрать): ' + n);
}

// 1. Workflows: SHA-пины, нет --config auto, coe только по allowlist с датой.
const wfDir = path.join(root, '.github', 'workflows');
const wfFiles = fs.existsSync(wfDir)
  ? fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
  : [];
if (!wfFiles.length) fail('нет .github/workflows/*.yml');
const coeNeeded = new Set();
for (const f of wfFiles) {
  const t = fs.readFileSync(path.join(wfDir, f), 'utf8');
  for (const m of t.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)) {
    const u = m[1].replace(/["']/g, '');
    if (u.startsWith('./')) continue;
    if (!/@[0-9a-f]{40}$/.test(u)) fail(f + ': action без SHA-пина: ' + u);
  }
  const codeOnly = t
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
  if (/--config\s+auto\b/.test(codeOnly)) fail(f + ': semgrep --config auto запрещён');
  if (/betterleaks/.test(t) && !/betterleaks[^\n]*(-c|--config)/.test(t)) {
    fail(f + ': betterleaks без -c .gitleaks.toml (WG-правила не загрузятся)');
  }
  const coe = (t.match(/^\s*continue-on-error:\s*true/gm) || []).length;
  if (coe > 0) coeNeeded.add(f + ':' + coe);
  // Фаза 23 фронт E: permissions обязан быть top-level ключом в коде,
  // не словом в комментарии; write-all/read-all — не минимальные права.
  if (!/^permissions:/m.test(codeOnly)) fail(f + ': нет top-level permissions (минимальные права)');
  if (/^permissions:\s*(write-all|read-all)\s*$/m.test(codeOnly))
    fail(f + ': top-level permissions write-all/read-all не минимальны');
}
checkAllowlist('.github/coe-allowlist.json', coeNeeded, 'continue-on-error');

// 2. Dependabot: npm + github-actions + cooldown (min-release-age аналог).
const dep = read('.github/dependabot.yml');
if (!dep) fail('нет .github/dependabot.yml');
else {
  if (!/package-ecosystem:\s*"?github-actions/.test(dep)) fail('dependabot: нет github-actions');
  if (!/cooldown:/.test(dep)) fail('dependabot: нет cooldown (ПСЕК3)');
}

// 3. Gitleaks-конфиг в корне скана, якоря путей, WG-правила.
const gl = read('.gitleaks.toml');
if (!gl) fail('нет .gitleaks.toml в корне (ПTRUFFLE3)');
else {
  for (const id of ['wargaming-application-id', 'generic-api-key-assignment']) {
    if (!gl.includes('id = "' + id + '"')) fail('.gitleaks.toml: нет правила ' + id);
  }
  if (!/\[allowlist\]/.test(gl)) fail('.gitleaks.toml: нет [allowlist]');
}

// 4. Lockfile: уязвимые версии / install-скрипты / deprecated по allowlist.
const VULN = {
  zod: (v) => v.startsWith('3.'),
  tar: (v) => Number(v.split('.')[0]) < 8,
  'basic-ftp': (v) => v === '5.3.1',
  'extract-zip': (v) => v === '2.0.1',
  tmp: (v) => v === '0.0.33' || v === '0.1.0',
  uuid: (v) => v === '8.3.2',
  cookie: (v) => v === '0.4.2',
  glob: (v) => v.startsWith('7.'),
  minimatch: (v) => ['10.2.6', '9.0.9'].includes(v),
  qs: (v) => v === '6.15.1', // ПTRUFFLE7-230: 4 GHSA, override ^6.17.2
};
const lockFiles = walk(root, ['package-lock.json'], []).filter((p) => !p.includes('node_modules'));
const vulnNeeded = new Set();
const installNeeded = new Set();
const deprecatedNeeded = new Set();
for (const lf of lockFiles) {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(lf, 'utf8'));
  } catch (e) {
    fail(lf + ': битый lockfile: ' + e.message);
    continue;
  }
  const pkgs = d.packages || {};
  // lock-sync: корневые зависимости package.json есть в lock (ПTRUFFLE9).
  const pkgJsonPath = path.join(path.dirname(lf), 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    const pj = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const deps = { ...(pj.dependencies || {}), ...(pj.devDependencies || {}) };
    for (const name of Object.keys(deps)) {
      if (!pkgs['node_modules/' + name])
        fail(path.relative(root, lf) + ': lock-drift, нет ' + name);
    }
  }
  for (const [k, v] of Object.entries(pkgs)) {
    if (!k.includes('node_modules/') || !v.version) continue;
    const name = k.split('node_modules/').pop();
    if (VULN[name]?.(v.version)) vulnNeeded.add(name + '@' + v.version);
    if (v.hasInstallScript) installNeeded.add(name);
    if (v.deprecated) deprecatedNeeded.add(name);
  }
}
checkAllowlist('.github/osv-allowlist.json', vulnNeeded, 'OSV-уязвимые версии');
checkAllowlist('.github/install-scripts-allowlist.json', installNeeded, 'install-скрипты');
checkAllowlist('.github/deprecated-allowlist.json', deprecatedNeeded, 'deprecated');

// 5. OpenAPI воркеров валиден и непуст (ПDAST9/ПMINI2).
if (fs.existsSync(path.join(root, 'openapi.json'))) {
  const oa = readJson('openapi.json');
  if (!oa?.paths || !Object.keys(oa.paths).length) fail('openapi.json: нет paths');
} else {
  // QC 23:32 CET: отсутствие корневого openapi.json — красный
  // поименно, а не тихий пропуск при «SKIP не зелёный».
  fail('openapi.json: нет корневого openapi.json (SKIP не зелёный)');
}

// 6. Wrangler: в [vars] нет секретоподобных ключей (ПСЕК9).
for (const wt of walk(root, ['wrangler.toml'], [])) {
  const t = fs.readFileSync(wt, 'utf8');
  const vars = t.split(/\[vars\]/)[1] || '';
  for (const m of vars.matchAll(/^([A-Z0-9_]*(?:SECRET|TOKEN|KEY|PASSWORD)[A-Z0-9_]*)\s*=/gm)) {
    if (m[1].includes('PUBLIC')) continue; // публичный ключ — не секрет
    fail(path.relative(root, wt) + ': секретоподобный ключ в [vars]: ' + m[1]);
  }
  if (/\[vars\][\s\S]*?TURNSTILE_REQUIRED\s*=\s*"?0/.test(t)) {
    fail(path.relative(root, wt) + ': TURNSTILE_REQUIRED=0 в прод-конфиге');
  }
}

// 7. Inline innerHTML-ратчет (ПOPENGREP2): потолок только вниз.
const baseline = readJson('.github/security-baseline.json');
let inlineCount = 0;
for (const html of walk(root, ['.html'], [])) {
  inlineCount += (fs.readFileSync(html, 'utf8').match(/innerHTML/g) || []).length;
}
if (baseline && typeof baseline.inlineInnerHtmlCeiling === 'number') {
  if (inlineCount > baseline.inlineInnerHtmlCeiling) {
    fail('inline innerHTML вырос: ' + inlineCount + ' > ' + baseline.inlineInnerHtmlCeiling);
  } else notes.push('inline innerHTML: ' + inlineCount + '/' + baseline.inlineInnerHtmlCeiling);
}

// 8. Дубли *.orig/*.raw в дереве запрещены (ПOPENGREP6).
for (const dup of walk(root, ['.orig', '.raw'], [])) {
  fail('устаревший дубль в дереве: ' + path.relative(root, dup));
}

// 9. main.js против --max-target-bytes semgrep (ПOPENGREP1).
const mainJs = walk(root, ['main.js'], []).sort(
  (a, b) => fs.statSync(b).size - fs.statSync(a).size,
)[0];
if (mainJs && fs.statSync(mainJs).size > 1000000) {
  const semgrepWf = wfFiles.map((f) => fs.readFileSync(path.join(wfDir, f), 'utf8')).join('\n');
  const m = semgrepWf.match(/--max-target-bytes=(\d+)/);
  if (!m || Number(m[1]) < fs.statSync(mainJs).size) {
    fail('main.js ' + fs.statSync(mainJs).size + ' байт, --max-target-bytes не поднят (SAST слеп)');
  }
  const mainText = fs.readFileSync(mainJs, 'utf8');
  if (/\[TEST\][^\n]*(apiKey|application_id|wgKey)[^\n]*\+/.test(mainText)) {
    fail('main.js: [TEST]-лог печатает значение ключа (ПOPENGREP7)');
  }
}

for (const n of notes) console.log('NOTE ' + n);
if (fails.length) {
  for (const f of fails) console.log('FAIL ' + f);
  console.log('security-gates230: FAIL ' + fails.length);
  process.exit(1);
}
console.log(
  'security-gates230: PASS root=' +
    root +
    ' workflows=' +
    wfFiles.length +
    ' lockfiles=' +
    lockFiles.length +
    ' vuln-allowlisted=' +
    vulnNeeded.size,
);
