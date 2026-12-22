// per-test-coverage.cjs — methods36-C M4: per-test coverage map.
// Какой тест реально исполняет какой модуль: статический граф
// require() тест-файлов + проверка traceability-matrix: каждое
// REQ-ID имеет существующий код и тест, импортирующий этот код
// (или честный WEAKLY_VERIFIED). CLI: --check (exit 1 при дырах),
// без флага печатает JSON-карту тест -> модули.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// ПIC5-230: комментарии вырезаются сканером с учётом строк —
// закомментированный require не считается per-test coverage, а '//'
// внутри строки не режет код после неё.
function stripComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1] || '';
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += c;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') {
          out += text.slice(i, i + 2);
          i += 2;
        } else {
          out += text[i];
          i++;
        }
      }
      if (i < text.length) {
        out += text[i];
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function requiresOf(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const m of stripComments(text).matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    out.push(path.normalize(path.join(path.dirname(file), m[1])));
  }
  return out;
}

function perTestCoverageMap(root) {
  const base = root || ROOT;
  const toolsDir = path.join(base, 'tools');
  const map = {};
  // ПIC5-230: рекурсивно и .test.js — tools/sub/*.test.cjs не сиротеет.
  const walk = (dir, rel) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.name.endsWith('.test.cjs') || e.name.endsWith('.test.js')) {
        map['tools/' + r] = requiresOf(path.join(dir, e.name))
          .map((p) => path.relative(base, p).replace(/\\/g, '/'))
          .filter((p) => !p.startsWith('..'));
      }
    }
  };
  walk(toolsDir, '');
  return map;
}

function controlIds(base) {
  try {
    // Контролы рендерятся и шаблонами renderer/*.js (diag-license230.js:
    // btnTrialStart, inDiagReport), не только статикой index.html.
    const dir = path.join(base, 'renderer');
    const ids = new Set();
    for (const name of fs.readdirSync(dir)) {
      if (!/\.(html|js)$/.test(name)) continue;
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      for (const m of text.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) ids.add(m[1]);
    }
    return ids;
  } catch {
    return null;
  }
}

function checkTraceability(root) {
  const base = root || ROOT;
  const matrix = JSON.parse(
    fs.readFileSync(path.join(base, 'tools/traceability-matrix.json'), 'utf8'),
  );
  const coverage = perTestCoverageMap(base);
  const problems = [];
  const requirements = Array.isArray(matrix.requirements) ? matrix.requirements : [];
  // ПIC5-230: пустая матрица — «ничего не проверено», не зелёное.
  if (!requirements.length) problems.push('матрица требований пуста (requirements=[])');
  const seenIds = new Set();
  const ids = controlIds(base);
  for (const req of requirements) {
    if (!req || typeof req !== 'object') {
      problems.push('запись требования не объект');
      continue;
    }
    // ПIC5-230: дубликат REQ-ID — проблема, а не две записи одного требования.
    if (seenIds.has(req.id)) problems.push(req.id + ': duplicate REQ-ID (дубликат)');
    seenIds.add(req.id);
    // П22TRACE232: пустая запись не занимает место проверенного
    // требования ни при каком статусе: название и список кода
    // обязательны, дубли внутри списков — проблема поименно.
    if (typeof req.title !== 'string' || !req.title.trim()) {
      problems.push(req.id + ': пустое название требования');
    }
    const lists = [
      ['code', 'кода'],
      ['tests', 'тестов'],
      ['controls', 'элементов управления'],
    ];
    for (const [field, label] of lists) {
      const list = req[field];
      if (list !== undefined && !Array.isArray(list)) {
        problems.push(req.id + ': список ' + label + ' не массив');
        continue;
      }
      const seen = new Set();
      for (const item of list || []) {
        if (seen.has(item)) problems.push(req.id + ': дубль в списке ' + label + ': ' + item);
        seen.add(item);
      }
    }
    if (!Array.isArray(req.code) || !req.code.length) {
      problems.push(req.id + ': пустой список кода');
    }
    // ПIC5-230: controls верифицируются по renderer/index.html.
    for (const control of Array.isArray(req.controls) ? req.controls : []) {
      if (typeof control !== 'string' || !ids || !ids.has(control)) {
        problems.push(
          req.id + ': control ' + control + ' не найден в renderer (index.html + шаблоны *.js)',
        );
      }
    }
    if (req.status !== 'VERIFIED' && req.status !== 'WEAKLY_VERIFIED') {
      problems.push(req.id + ': неизвестный status ' + req.status);
    }
    if (!/^REQ-\d+$/.test(req.id || '')) problems.push(req.id + ': плохой REQ-ID');
    for (const code of Array.isArray(req.code) ? req.code : []) {
      if (!fs.existsSync(path.join(base, code))) problems.push(req.id + ': нет кода ' + code);
    }
    const testFiles = Array.isArray(req.tests) ? req.tests : [];
    if (!testFiles.length) problems.push(req.id + ': нет теста');
    for (const test of testFiles) {
      if (!fs.existsSync(path.join(base, test))) problems.push(req.id + ': нет тест-файла ' + test);
    }
    if (req.status !== 'WEAKLY_VERIFIED') {
      const importsCode = testFiles.some((test) =>
        (coverage[test] || []).some((mod) =>
          (Array.isArray(req.code) ? req.code : []).some(
            (code) =>
              mod === code ||
              mod + '.js' === code ||
              mod + '.cjs' === code ||
              mod + '.mjs' === code ||
              mod + '/index.js' === code,
          ),
        ),
      );
      if (!importsCode) {
        problems.push(req.id + ': ни один тест не импортирует код требования (per-test coverage)');
      }
    }
  }
  return { ok: problems.length === 0, problems, requirements: requirements.length };
}

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const r = checkTraceability();
    console.log('traceability: ' + r.requirements + ' требований, проблем: ' + r.problems.length);
    for (const p of r.problems) console.log('FAIL ' + p);
    process.exit(r.ok ? 0 : 1);
  }
  console.log(JSON.stringify(perTestCoverageMap(), null, 2));
}

module.exports = { perTestCoverageMap, checkTraceability, requiresOf };
