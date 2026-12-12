// pstat230-scan.cjs — ПСТАТ230 (2.3.0, пакет 6 electron-testing-deep):
// статический счётчик-сторож без платных сервисов и без зависимостей.
// Считает по прод-дереву (корень *.js + renderer/*.js + renderer/
// index.html): eval, new Function, пустые catch (3 формы, как
// catch-ratchet), присвоения innerHTML (очистка '' / с escHtml на той
// же строке / прочие). Сверка с tools/pstat230/baseline.json — ratchet
// только вниз. AST-правила лежат рядом: pstat230/semgrep.yml и
// pstat230/ast-grep/; если движки установлены, скрипт честно сообщает
// их версии, если нет — пишет SKIP (не притворяется, что прогнал).
// ВНИМАНИЕ: /usr/bin/sg на Linux — util-linux, не ast-grep; проверяем
// вывод --version, а не само наличие бинаря sg.
// Запуск: node tools/pstat230-scan.cjs [--json]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SRC = path.join(__dirname, '..');
const BASELINE_PATH = path.join(__dirname, 'pstat230', 'baseline.json');

function countText(text) {
  const t = String(text || '');
  const count = (re) => (t.match(re) || []).length;
  const out = {
    evalCall: count(/\beval\s*\(/g),
    newFunction: count(/new\s+Function\s*\(/g),
    emptyCatch: count(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/g),
    commentCatch: count(/catch\s*(?:\([^)]*\))?\s*\{\s*\/\*[^*]*\*\/\s*\}/g),
    promiseEmptyCatch: count(/\.catch\(\(\)\s*=>\s*\{\}\)/g),
    innerHtmlTotal: 0,
    innerHtmlClear: 0,
    innerHtmlEscaped: 0,
    innerHtmlOther: 0,
  };
  for (const line of t.split('\n')) {
    const m = line.match(/\.innerHTML\s*\+?=\s*(.*)$/);
    if (!m) continue;
    out.innerHtmlTotal += 1;
    const rhs = m[1].trim();
    if (rhs === "'';" || rhs === '"";' || rhs === "''" || rhs === '""') {
      out.innerHtmlClear += 1;
    } else if (/escHtml\(|\besc\(/.test(line)) {
      out.innerHtmlEscaped += 1;
    } else {
      out.innerHtmlOther += 1;
    }
  }
  return out;
}

function prodFiles(root) {
  const files = [];
  for (const name of fs.readdirSync(root)) {
    if (name.endsWith('.js')) files.push(name);
  }
  const renderer = path.join(root, 'renderer');
  if (fs.existsSync(renderer)) {
    for (const name of fs.readdirSync(renderer)) {
      if (name.endsWith('.js') || name === 'index.html') files.push('renderer/' + name);
    }
  }
  return files.sort();
}

function scanTree(root) {
  const totals = countText('');
  const perFile = {};
  for (const file of prodFiles(root)) {
    const counts = countText(fs.readFileSync(path.join(root, file), 'utf8'));
    if (Object.values(counts).some((v) => v > 0)) perFile[file] = counts;
    for (const key of Object.keys(totals)) totals[key] += counts[key];
  }
  return { totals, perFile };
}

// Движки: версия из --version; sg засчитывается только если это ast-grep.
function detectEngines() {
  const probe = (cmd) => {
    const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 10000 });
    if (r.error || r.status !== 0) return null;
    return (
      String(r.stdout || r.stderr || '')
        .trim()
        .split('\n')[0] || null
    );
  };
  const semgrep = probe('semgrep');
  let astGrep = probe('ast-grep');
  if (!astGrep) {
    const sg = probe('sg');
    if (sg && /ast-grep/i.test(sg)) astGrep = sg;
  }
  return { semgrep, astGrep };
}

function verdict(totals, baseline) {
  const violations = [];
  for (const [key, cap] of Object.entries(baseline.totals)) {
    const actual = totals[key];
    if (actual > cap) {
      violations.push(key + ': ' + actual + ' > baseline ' + cap + ' — рост запрещён (ratchet)');
    }
    // Факт ниже baseline — улучшение, не нарушение: счётчик по всему
    // дереву, параллельные фронты и дрейф зеркала меняют цифры вниз
    // без этого пакета; baseline снижают при следующем замере.
  }
  return violations;
}

function main() {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const { totals, perFile } = scanTree(SRC);
  const engines = detectEngines();
  const violations = verdict(totals, baseline);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ totals, perFile, engines, violations }, null, 2));
  } else {
    console.log('ПСТАТ230 счётчик: ' + JSON.stringify(totals));
    console.log(
      'semgrep: ' + (engines.semgrep || 'SKIP (не установлен; правила: pstat230/semgrep.yml)'),
    );
    console.log(
      'ast-grep: ' +
        (engines.astGrep || 'SKIP (не установлен; правила: pstat230/ast-grep/sgconfig.yml)'),
    );
    if (violations.length) {
      console.log('НАРУШЕНИЯ baseline:\n' + violations.join('\n'));
    } else {
      console.log('baseline: OK (роста плохих счётчиков нет, ratchet только вниз)');
    }
  }
  process.exit(violations.length ? 1 : 0);
}

if (require.main === module) main();

module.exports = { countText, prodFiles, scanTree, detectEngines, verdict };
