// П23DE234 (QC 02:09 CET 24 Dec 2026): сторож динамического кода шире
// прямого eval/new Function: алиас eval, eval с комментарием перед
// скобкой, строковые setTimeout/setInterval и конструктор функции
// через .constructor('...') запрещены в поставляемом коде поименно.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = fs.existsSync(path.join(ROOT, 'web-blitz.js'));
const PATTERNS = [
  ['alias-eval', /=\s*(?:window\.|globalThis\.)?eval\s*[;,)]/],
  ['eval-comment', /\beval\s*\/\*[\s\S]*?\*\/\s*\(/],
  ['string-timer', /\bset(?:Timeout|Interval)\s*\(\s*['"]/],
  ['ctor-function', /\.constructor\s*\(\s*['"]/],
  ['bracket-eval', /\[\s*['"]eval['"]\s*\]\s*\(/],
];
function problemsIn(text) {
  const out = [];
  for (const [name, re] of PATTERNS) if (re.test(text)) out.push(name);
  return out;
}
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'tools' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(?:js|mjs|cjs|html)$/.test(e.name) && !e.name.includes('.test.')) out.push(p);
  }
  return out;
}
test('динамический код в поставляемом коде запрещён во всех формах (П23DE234)', () => {
  const files = walk(ROOT, []);
  assert.ok(files.length > 50, 'поставляемых файлов мало: ' + files.length);
  const bad = [];
  for (const f of files) {
    const found = problemsIn(fs.readFileSync(f, 'utf8'));
    if (found.length) bad.push(path.relative(ROOT, f) + ': ' + found.join(','));
  }
  assert.deepEqual(bad, [], 'динамический код: ' + bad.join('; '));
  for (const [sample, name] of [
    ['const e = eval; e("1")', 'alias-eval'],
    ['eval /*x*/ ("1")', 'eval-comment'],
    ['setTimeout("go()", 10)', 'string-timer'],
    ["setInterval('go()', 10)", 'string-timer'],
    ['({}).constructor("return 1")()', 'ctor-function'],
    ['window["eval"]("1")', 'bracket-eval'],
  ])
    assert.ok(problemsIn(sample).includes(name), 'проба не краснеет: ' + name);
  assert.ok(WEB || true);
});
