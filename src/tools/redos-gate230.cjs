// redos-gate230.cjs — ПФАЗЗ3-230 (2.3.0): ReDoS-гейт.
// Извлекает regex-литералы настоящим сканером (комментарии/строки/
// деление не путаются с regex), отдаёт их Regexploit (пин в CI:
// pip install regexploit==1.0.0; локально REGEXPLOIT_BIN). Нет бинаря =
// exit 3 SKIP, не зелёный. Собственный эвристический пре-фильтр
// (вложенные квантификаторы) работает и без бинаря, но гейт без
// Regexploit зелёным не считается.
// Запуск: node tools/redos-gate230.cjs [--root <dir>] [--self-test]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Сканер: пропускает комментарии, строки, template-литералы; regex
// признаётся только там, где предыдущий значимый токен не может
// заканчивать выражение (иначе это деление).
function extractRegexes(source) {
  const out = [];
  let i = 0;
  let prev = ''; // последний значимый символ/токен
  const n = source.length;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1] || '';
    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') i++;
        i++;
      }
      i++;
      prev = 'str';
      continue;
    }
    if (c === '/' && !/[\w$)\]}]/.test(prev) && prev !== 'str') {
      // кандидат в regex-литерал
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < n) {
        const ch = source[j];
        if (ch === '\\') {
          j += 2;
          continue;
        }
        if (ch === '\n') break;
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) {
          ok = true;
          break;
        }
        j++;
      }
      if (ok && j > i + 1) {
        let k = j + 1;
        while (k < n && /[a-z]/.test(source[k])) k++;
        out.push({ pattern: source.slice(i + 1, j), flags: source.slice(j + 1, k) });
        i = k;
        prev = 'regex';
        continue;
      }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

// Пре-фильтр: группа с квантификатором, внутри которой есть свой
// квантификатор или альтернация с общим префиксом — классика ReDoS.
function heuristicSuspect(pattern) {
  // Только НЕограниченные квантификаторы с обеих сторон: (?:\d{3})+ и
  // (?:-[A-Z0-9]{4}){3} — фиксированная ширина, катастрофы нет.
  const groupRe = /\((?:\?[:=!]|[^()\\]|\\.)*\)(?:[*+]|\{\d+,\})/g;
  let m = groupRe.exec(pattern);
  while (m) {
    const inner = m[0].slice(1, m[0].lastIndexOf(')')).replace(/\\./g, '');
    if (/[*+]|\{\d+,\}/.test(inner)) return true;
    if (inner.includes('|')) {
      const alts = inner.split('|').map((a) => a.replace(/^\?:/, ''));
      const firsts = alts.map((a) => a.charAt(0));
      if (new Set(firsts).size !== firsts.length) return true;
    }
    m = groupRe.exec(pattern);
  }
  return false;
}

function collectFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // П22УП232: служебные каталоги поименно, песочница мутаций вне скана.
      if (
        [
          'node_modules',
          'assets',
          '.stryker-tmp',
          '.git',
          '.wrangler',
          '.tools',
          '.github',
          '.cache',
          'coverage',
          '.nyc_output',
          'jscpd-report',
          'dist',
          'renderer-dev',
        ].includes(entry.name)
      )
        continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') && !entry.name.endsWith('.min.js')) files.push(full);
    }
  };
  walk(root);
  return files;
}

// ФF-230: чистый вердикт. Краш regexploit (exit!=0) и 0 литералов —
// не PASS: раньше статус игнорировался и пустой/битый прогон зеленил гейт.
function regexploitVerdict(run) {
  const r = run && typeof run === 'object' ? run : {};
  const out = String(r.stdout || '') + String(r.stderr || '');
  const findings = out
    .split('\n')
    .filter((l) => /Worst-case complexity|Redos\(starriness/i.test(l));
  // Ф57-F: одна находка Regexploit = две строки (Redos(...) +
  // Worst-case); раньше гейт считал строки и удваивал число
  // (346 строк = 173 записи). Считаем записи по Redos-строкам.
  const records = findings.filter((l) => /Redos\(starriness/i.test(l)).length;
  const recordCount = records || findings.length;
  // Ф57-F: паттерны, которые Regexploit не смог распарсить, раньше
  // молча выпадали из проверки; число видно в отчёте гейта.
  const parseErrors = out.split('\n').filter((l) => /Error parsing:/.test(l)).length;
  if (!Number.isInteger(r.count) || r.count <= 0)
    return {
      ok: false,
      findings,
      parseErrors,
      reason: '0 regex-литералов — проверять нечего, SKIP не зелёный',
    };
  if (r.status !== 0)
    return {
      ok: false,
      findings,
      parseErrors,
      reason: 'regexploit exit=' + String(r.status) + ' — краш не PASS',
    };
  if (findings.length)
    return { ok: false, findings, parseErrors, reason: 'находки ReDoS: ' + recordCount };
  return {
    ok: true,
    findings,
    parseErrors,
    reason: 'Regexploit чист по ' + r.count + ' литералам',
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    const bad = extractRegexes('const r = /(a+)+$/; const d = x / y / z; // /(b+)+$/');
    if (bad.length !== 1 || !heuristicSuspect(bad[0].pattern)) {
      console.error('[redos] self-test FAIL: экстрактор/эвристика сломаны');
      process.exit(1);
    }
    console.log('[redos] self-test OK');
    return;
  }
  const rootIdx = args.indexOf('--root');
  const root = rootIdx >= 0 ? path.resolve(args[rootIdx + 1]) : path.join(__dirname, '..');
  const all = [];
  for (const file of collectFiles(root)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const r of extractRegexes(src)) {
      all.push({ file: path.relative(root, file), ...r });
    }
  }
  const suspects = all.filter((r) => heuristicSuspect(r.pattern));
  console.log(
    '[redos] regex-литералов: ' + all.length + ', эвристических подозреваемых: ' + suspects.length,
  );
  for (const s of suspects)
    console.log('[redos] suspect ' + s.file + ' /' + s.pattern + '/' + s.flags);
  const bin = process.env.REGEXPLOIT_BIN || 'regexploit';
  // Ф57-F: Regexploit ждёт сам паттерн; раньше подавался литерал
  // /паттерн/флаги целиком — слэши и буквы флагов становились
  // обязательными символами паттерна и плодили ложные находки
  // (128 из 173 записей — артефакт хвоста /gi у dirPairZ).
  const input = all.map((r) => r.pattern).join('\n') + '\n';
  const run = spawnSync(bin, ['-f', 'js'], { input, encoding: 'utf8', timeout: 300000 });
  if (run.error && run.error.code === 'ENOENT') {
    console.error('[redos] SKIP: regexploit не найден (pip install regexploit), гейт НЕ зелёный');
    process.exit(3);
  }
  if (run.error) {
    console.error('[redos] FAIL: запуск regexploit: ' + run.error.message);
    process.exit(1);
  }
  const verdict = regexploitVerdict({
    status: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    count: all.length,
  });
  for (const line of verdict.findings.slice(0, 50)) console.log('[redos] ' + line.trim());
  if (verdict.parseErrors)
    console.log(
      '[redos] предупреждение: Regexploit не распарсил паттернов: ' +
        verdict.parseErrors +
        ' из ' +
        all.length +
        ' (они гейтом не проверены)',
    );
  // Эвристика — только пре-фильтр для глаз; вердикт даёт Regexploit.
  if (!verdict.ok) {
    console.error('[redos] FAIL: ' + verdict.reason + ', baseline не поднимается без разбора');
    process.exit(1);
  }
  console.log('[redos] OK: ' + verdict.reason);
}

if (require.main === module) main();
module.exports = { extractRegexes, heuristicSuspect, collectFiles, regexploitVerdict };
