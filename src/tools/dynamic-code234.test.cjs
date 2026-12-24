// П23DE234 (QC 02:09 CET 24 Dec 2026): сторож динамического кода шире
// прямого eval/new Function: алиас eval, eval с комментарием перед
// скобкой, строковые setTimeout/setInterval и конструктор функции
// через .constructor('...') запрещены в поставляемом коде поименно.
// Пакет BC (QC 10:39 CET 24 Dec 2026): прямой new Function, голый
// Function(...) и document.write/writeln (включая window.document,
// скобочную запись и комментарий между частями) сторожит этот же
// тест поименно с файлом и строкой, а Biome — правилами nursery
// noImpliedEval и noJsRestrictedProperties в biome.json обоих
// деревьев (в preset recommended они не входят, проверено живым
// запуском Biome 2.6.10; window.document.write Biome не видит,
// поэтому тест не дублирует, а закрывает остаток). Упоминания в
// комментариях, строках, шаблонах, regex-литералах и прозе HTML —
// не вызовы и сторожа не краснят.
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
// Формы пакета BC: имя -> regex по очищенному коду (см. stripCode).
const BC_PATTERNS = [
  ['new-function', /\bnew\s+Function\s*\(/g],
  ['function-constructor', /(?<![\w$.])Function\s*\(/g],
  [
    'document-write',
    /\bdocument\s*(?:\?\.|\.)\s*(?:write|writeln)\s*\(|\bdocument\s*(?:\?\.)?\s*\[\s*['"`](?:write|writeln)['"`]\s*\]\s*\(/g,
  ],
];
const REGEX_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'instanceof',
  'do',
  'else',
  'yield',
  'await',
]);

// Очистка кода с сохранением длины и переводов строк: комментарии,
// содержимое строк/шаблонов и regex-литералы заменяются пробелами,
// разделители строк остаются (строковые таймеры и скобочная запись
// видны), содержимое строки-идентификатора сохраняется (это имя
// свойства: document['write']), код внутри ${...} остаётся кодом.
function stripCode(text) {
  const src = String(text);
  const out = src.split('');
  const blank = (i) => {
    if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  let prev = ''; // последний значимый символ/буква кода
  let prevWord = '';
  const stack = []; // глубина {} внутри ${...} шаблона
  const regexAllowed = () =>
    prev === '' || '(,=:[!&|?{};+-*%<>^~'.includes(prev) || REGEX_KEYWORDS.has(prevWord);
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1] || '';
    if (c === '/' && d === '/') {
      while (i < src.length && src[i] !== '\n') blank(i++);
      continue;
    }
    if (c === '/' && d === '*') {
      blank(i++);
      blank(i++);
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) blank(i++);
      if (i < src.length) {
        blank(i++);
        blank(i++);
      }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      let j = i + 1;
      let content = '';
      let closed = false;
      while (j < src.length) {
        const ch = src[j];
        if (ch === '\\') {
          content += src.slice(j, j + 2);
          j += 2;
          continue;
        }
        if (quote === '`' && ch === '$' && src[j + 1] === '{') break;
        if (ch === quote) {
          closed = true;
          break;
        }
        if (quote !== '`' && ch === '\n') break;
        content += ch;
        j++;
      }
      if (quote === '`' && src[j] === '$' && src[j + 1] === '{') {
        // Шаблон с интерполяцией: текст до ${ гасится, код внутри — нет.
        for (let k = i + 1; k < j; k++) blank(k);
        stack.push(0);
        prev = '{';
        prevWord = '';
        i = j + 2;
        continue;
      }
      const keep = /^[A-Za-z_$][\w$]*$/.test(content);
      if (!keep) for (let k = i + 1; k < j; k++) blank(k);
      prev = quote;
      prevWord = '';
      i = closed ? j + 1 : j;
      continue;
    }
    if (c === '/' && regexAllowed()) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      if (src[j] === '/') {
        for (let k = i; k <= j; k++) blank(k);
        prev = '/';
        prevWord = '';
        i = j + 1;
        continue;
      }
    }
    if (stack.length && c === '{') stack[stack.length - 1]++;
    if (stack.length && c === '}') {
      if (stack[stack.length - 1] === 0) {
        // Конец ${...}: дальше снова текст шаблона до ` или ${.
        stack.pop();
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === '\\') {
            blank(j++);
            if (j < src.length) blank(j++);
            continue;
          }
          if (src[j] === '`') break;
          if (src[j] === '$' && src[j + 1] === '{') break;
          blank(j++);
        }
        if (src[j] === '$') {
          stack.push(0);
          prev = '{';
          prevWord = '';
          i = j + 2;
        } else {
          prev = '`';
          prevWord = '';
          i = j + 1;
        }
        continue;
      }
      stack[stack.length - 1]--;
    }
    if (!/\s/.test(c)) {
      if (/[\w$]/.test(c)) {
        prevWord = /[\w$]/.test(prev) ? prevWord + c : c;
      } else {
        prevWord = '';
      }
      prev = c;
    }
    i++;
  }
  return out.join('');
}

// HTML: код — только внутри <script>...</script>, проза страницы и
// атрибуты гасятся с сохранением строк (упоминание в тексте — не вызов).
function stripHtml(text) {
  const src = String(text);
  const out = src.split('').map((ch) => (ch === '\n' ? '\n' : ' '));
  for (const m of src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const start = m.index + m[0].indexOf(m[1]);
    const code = stripCode(m[1]);
    for (let k = 0; k < code.length; k++) out[start + k] = code[k];
  }
  return out.join('');
}

function cleanFor(file, text) {
  return /\.html$/i.test(file) ? stripHtml(text) : stripCode(text);
}

function problemsIn(text) {
  const out = [];
  const clean = stripCode(text);
  for (const [name, re] of PATTERNS) {
    // eval-comment виден только в сыром тексте: комментарий уже погашен.
    if (re.test(name === 'eval-comment' ? text : clean)) out.push(name);
  }
  return out;
}

// Находки пакета BC поименно: [{name, line}] по очищенному коду.
function bcProblemsIn(file, text) {
  const clean = cleanFor(file, text);
  const found = [];
  for (const [name, re] of BC_PATTERNS) {
    for (const m of clean.matchAll(re)) {
      // new Function уже назван своим именем, голым его не дублируем.
      if (name === 'function-constructor' && /\bnew\s+$/.test(clean.slice(0, m.index))) continue;
      found.push({ name, line: clean.slice(0, m.index).split('\n').length });
    }
  }
  return found.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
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

test('пакет BC: new Function и document.write запрещены поименно с файлом и строкой', () => {
  const files = walk(ROOT, []);
  assert.ok(files.length > 50, 'поставляемых файлов мало: ' + files.length);
  const bad = [];
  for (const f of files) {
    for (const hit of bcProblemsIn(f, fs.readFileSync(f, 'utf8')))
      bad.push(path.relative(ROOT, f) + ':' + hit.line + ' ' + hit.name);
  }
  assert.deepEqual(bad, [], 'new Function/document.write в поставляемом коде: ' + bad.join('; '));
});

test('пакет BC: мутация-сторож краснеет на каждой форме, молчит на упоминаниях', () => {
  const positive = [
    ['const f = new Function("return 1");', 'new-function', 1],
    ['const f = new /*x*/\n  Function("return 1");', 'new-function', 1],
    ['const f = Function("return 1");', 'function-constructor', 1],
    ['document.write("x");', 'document-write', 1],
    ['document.writeln("x");', 'document-write', 1],
    ['window.document.write("x");', 'document-write', 1],
    ['globalThis.document /*x*/ . writeln("x");', 'document-write', 1],
    ["document['write']('x');", 'document-write', 1],
    ['document?.write("x");', 'document-write', 1],
    ['const a = 1;\nconst b = 2;\ndocument.write("x");', 'document-write', 3],
    ['const s = `текст $' + '{document.write("x")}`;', 'document-write', 1],
  ];
  for (const [sample, name, line] of positive) {
    const hits = bcProblemsIn('sample.js', sample);
    assert.deepEqual(
      hits,
      [{ name, line }],
      'мутация не краснеет поименно: ' + sample + ' -> ' + JSON.stringify(hits),
    );
  }
  const negative = [
    '// new Function и document.write запрещены',
    '/* document.write("x"); new Function("y") */',
    'const s = "new Function document.write(\'x\')";',
    "const s = 'document[\\'write\\'](\\'x\\')';",
    'const s = `new Function и document.write в шаблоне`;',
    'const re = /new Function|document\\.write/;',
    'const ok = typeof Function === "function" && document.title;',
    'const f = obj.Function("не глобальный конструктор");',
  ];
  for (const sample of negative)
    assert.deepEqual(bcProblemsIn('sample.js', sample), [], 'ложное срабатывание: ' + sample);
  assert.deepEqual(
    bcProblemsIn('page.html', '<p>document.write и new Function — проза</p>'),
    [],
    'проза HTML не вызов',
  );
  assert.deepEqual(
    bcProblemsIn('page.html', '<script>\ndocument.write("x");\n</script>'),
    [{ name: 'document-write', line: 2 }],
    'inline-скрипт HTML сторож видится со строкой',
  );
  // Мутация настоящего поставляемого файла в памяти: сторож краснеет
  // поименно на добавленной строке, исходный файл не трогается.
  const shipped = walk(ROOT, []).find((f) => f.endsWith('.js'));
  const original = fs.readFileSync(shipped, 'utf8');
  const mutated = original + '\ndocument.write("мутация BC");\n';
  const hits = bcProblemsIn(shipped, mutated);
  assert.deepEqual(
    hits,
    [{ name: 'document-write', line: original.split('\n').length + 1 }],
    'мутация поставляемого файла не краснеет: ' + JSON.stringify(hits),
  );
});

test('пакет BC: правила Biome noImpliedEval и document.write/writeln включены поименно', () => {
  const candidates = [path.join(ROOT, 'biome.json'), path.join(ROOT, '..', 'biome.json')];
  const configPath = candidates.find((p) => fs.existsSync(p));
  assert.ok(configPath, 'biome.json не найден рядом с деревом');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const nursery = config?.linter?.rules?.nursery || {};
  assert.equal(nursery.noImpliedEval, 'error', 'nursery.noImpliedEval должен быть error');
  const restricted = nursery.noJsRestrictedProperties;
  assert.equal(restricted?.level, 'error', 'nursery.noJsRestrictedProperties должен быть error');
  const entries = (restricted?.options?.entries || []).map((e) => e.object + '.' + e.property);
  assert.ok(entries.includes('document.write'), 'нет запрета document.write: ' + entries.join(','));
  assert.ok(
    entries.includes('document.writeln'),
    'нет запрета document.writeln: ' + entries.join(','),
  );
});
