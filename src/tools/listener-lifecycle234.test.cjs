// П24LS234 сторож класса слушателей событий (QC 06:09 24 Dec 2026):
// у интервалов, наблюдателей, Blob-адресов и циклов кадров сторожа уже
// были, у слушателей window/document — нет: новый слушатель внутри
// повторно вызываемой функции без снятия и без once накапливался бы при
// каждом открытии экрана незамеченным. Сторож полным проходом exe+сайт
// (включая sw.js, workers и functions сайта; dist и .min.js — копии
// сборки, источник считается вместо них): снимок числа мест по файлам
// поименно — глобальные цели (window/document/globalThis/self, голая
// форма, скобочная форма, алиас и helper addOnce) без освобождения плюс
// все прочие цели addEventListener; незащищённые места внутри функций
// поименным списком. Освобождение внутри функции: once, AbortSignal,
// парное removeEventListener той же цели/типа/обработчика в том же файле,
// guard-флаг в той же функции, addOnce/addOnceFn. Рост без освобождения
// краснит поименно, исчезновение места из снимка — тоже. Честные границы
// текстового сканера: guard ищется в тексте охватывающей функции (guard
// во вложенной соседней функции даст ложное освобождение), межфайловое
// снятие и алиасы цели через переменную не доказываются — такие места
// остаются в поименном списке, а не зеленеют молча.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Маскирование комментариев (и опционально строк/шаблонов/regex) с
// сохранением позиций: структура кода читается по маске, типы событий —
// по тексту с сохранёнными строками.
function mask(src, blankStrings) {
  const out = src.split('');
  const blank = (a, b) => {
    for (let i = a; i < b && i < out.length; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  let prev = '';
  let prevWord = '';
  const stack = []; // {tpl:true} | {expr:true, depth}
  const inTpl = () => stack.length && stack[stack.length - 1].tpl;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1] || '';
    if (inTpl()) {
      if (blankStrings) blank(i, i + 1);
      if (c === '\\') {
        if (blankStrings) blank(i, i + 2);
        i += 2;
        continue;
      }
      if (c === '`') {
        stack.pop();
        prev = '`';
        prevWord = '';
        i++;
        continue;
      }
      if (c === '$' && n === '{') {
        if (blankStrings) blank(i, i + 2);
        stack.push({ expr: true, depth: 0 });
        prev = '{';
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    const inExpr = stack.length && stack[stack.length - 1].expr;
    if (inExpr && blankStrings) blank(i, i + 1);
    if (c === '/' && n === '/') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && n === '*') {
      let j = src.indexOf('*/', i + 2);
      j = j < 0 ? src.length : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '`') {
      if (blankStrings) blank(i, i + 1);
      stack.push({ tpl: true });
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length) {
        const d = src[j];
        if (d === '\\') {
          j += 2;
          continue;
        }
        if (d === c) {
          j++;
          break;
        }
        if (d === '\n') break;
        j++;
      }
      if (blankStrings || inExpr) blank(i, j);
      prev = c;
      prevWord = '';
      i = j;
      continue;
    }
    if (c === '/' && !/[\w$)\]}]/.test(prev) && !/^(?:this|true|false|null)$/.test(prevWord)) {
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < src.length && src[j] !== '\n') {
        const d = src[j];
        if (d === '\\') {
          j += 2;
          continue;
        }
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) {
          ok = true;
          j++;
          break;
        }
        j++;
      }
      if (ok) {
        while (j < src.length && /[a-z]/.test(src[j])) j++;
        blank(i, j);
        prev = '/';
        prevWord = '';
        i = j;
        continue;
      }
    }
    if (inExpr && c === '{') stack[stack.length - 1].depth++;
    if (inExpr && c === '}') {
      if (stack[stack.length - 1].depth === 0) {
        stack.pop();
        if (blankStrings) blank(i, i + 1);
        prev = '}';
        i++;
        continue;
      }
      stack[stack.length - 1].depth--;
    }
    if (/[\w$]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      if (inExpr && blankStrings) blank(i, j);
      prevWord = src.slice(i, j);
      prev = src[j - 1];
      i = j;
      continue;
    }
    if (!/\s/.test(c)) {
      prev = c;
      if (c !== '.') prevWord = '';
    }
    i++;
  }
  return out.join('');
}

function scriptText(rel, raw) {
  if (!rel.endsWith('.html')) return raw;
  const parts = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  for (m = re.exec(raw); m; m = re.exec(raw)) parts.push(m[1]);
  return parts.join('\n;\n');
}

// Диапазоны тел функций по маске кода; IIFE помечены отдельно: их тело
// исполняется один раз при загрузке, как верхний уровень.
function functionRanges(code) {
  const ranges = [];
  const stack = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '{') {
      const back = code.slice(Math.max(0, i - 300), i);
      const seg = back.slice(
        Math.max(back.lastIndexOf(';'), back.lastIndexOf('{'), back.lastIndexOf('}')) + 1,
      );
      const isFn =
        /\bfunction\b/.test(seg) ||
        seg.includes('=>') ||
        (/(?:^|[^\w$.])(?:get\s+|set\s+|async\s+|\*\s*)?[A-Za-z_$][\w$]*\s*\([^()]*\)\s*$/.test(
          seg,
        ) &&
          !/\b(?:if|for|while|switch|catch|with)\s*\([^()]*\)\s*$/.test(seg));
      stack.push({ start: i, isFn: !!isFn });
    } else if (c === '}') {
      const open = stack.pop();
      if (open?.isFn) {
        const after = code.slice(i + 1, i + 24);
        ranges.push({ start: open.start, end: i, iife: /^\s*\)?\s*\(/.test(after) });
      }
    }
  }
  return ranges;
}

function callArgs(text, openIdx) {
  // openIdx — индекс '(' вызова; возвращает массив текстов аргументов
  const args = [];
  let depth = 0;
  let start = openIdx + 1;
  let i = openIdx;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') i++;
        i++;
      }
    } else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        args.push(text.slice(start, i));
        return args;
      }
    } else if (c === ',' && depth === 1) {
      args.push(text.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  return args;
}

function argName(arg) {
  const t = (arg || '').trim();
  const str = /^(['"])([^'"]*)\1/.exec(t);
  if (str) return str[2];
  const fn = /^function\s+([A-Za-z_$][\w$]*)/.exec(t);
  if (fn) return fn[1];
  if (/^(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(t)) return 'anon';
  const mem = /^([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)/.exec(t);
  return mem ? mem[1].replace(/\s+/g, '') : 'dyn';
}

const GUARD_RE =
  /(?:if\s*\(|&&|\|\|)\s*!?\s*(?:window|document|globalThis|self)\.__[\w$]+|if\s*\(\s*[\w$.]+\.done\s*\)\s*return|if\s*\(\s*!\s*[\w$]*(?:Hooked|Bound|Registered|Installed|Done)\b|registered\s*\[/;

function scanText(rel, raw) {
  const text = mask(scriptText(rel, raw), false);
  const code = mask(scriptText(rel, raw), true);
  const ranges = functionRanges(code);
  const sites = [];
  const push = (site) => {
    const at = site.at;
    site.inside = ranges.some((r) => !r.iife && at > r.start && at < r.end);
    if (!site.inside) {
      // стрелка без тела-блока: const f = () => window.addEventListener(...)
      const back = code.slice(Math.max(0, at - 400), at);
      const seg = back.slice(
        Math.max(back.lastIndexOf(';'), back.lastIndexOf('{'), back.lastIndexOf('}')) + 1,
      );
      if (seg.includes('=>')) site.inside = true;
    }
    site.exempt = false;
    if (site.inside && !site.helper) {
      const enc = ranges
        .filter((r) => !r.iife && at > r.start && at < r.end)
        .sort((a, b) => b.start - a.start)[0];
      const before = text.slice(enc ? enc.start : Math.max(0, at - 900), at);
      const stmt = before.slice(
        Math.max(before.lastIndexOf(';'), before.lastIndexOf('{'), before.lastIndexOf('}')) + 1,
      );
      if (site.once || site.signal) site.exempt = true;
      else if (stmt.includes('addOnceFn(')) site.exempt = true;
      else if (GUARD_RE.test(before)) site.exempt = true;
      else if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(site.handler)) {
        const rem = new RegExp(
          site.target.replace('.', '\\.') +
            '\\s*\\.\\s*removeEventListener\\s*\\(\\s*([\'"])' +
            site.type.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
            '\\1\\s*,\\s*' +
            site.handler.replace(/\./g, '\\.') +
            '\\b',
        );
        if (rem.test(text)) site.exempt = true;
      }
    }
    if (site.helper) site.exempt = site.inside;
    sites.push(site);
  };
  let m;
  const direct =
    /\b(window|document|globalThis|self)\s*(?:\.\s*addEventListener|\[\s*(['"])addEventListener\2\s*\])\s*(\?\.)?\s*\(/g;
  for (m = direct.exec(text); m; m = direct.exec(text)) {
    const args = callArgs(text, m.index + m[0].length - 1);
    push({
      at: m.index,
      target: m[1],
      type: argName(args[0]),
      handler: argName(args[1]),
      once: /\bonce\s*:\s*true\b/.test(args[2] || ''),
      signal: /\bsignal\s*:/.test(args[2] || ''),
    });
  }
  const bare = /(^|[^\w$.])addEventListener\s*\(/g;
  for (m = bare.exec(text); m; m = bare.exec(text)) {
    const at = m.index + m[1].length;
    if (/\bfunction\s*$/.test(text.slice(Math.max(0, at - 16), at))) continue;
    const args = callArgs(text, at + 'addEventListener'.length);
    // определение метода в объекте/классе: addEventListener(a,b) { ... }
    const after = text.slice(at + 'addEventListener'.length);
    if (/^\s*\([^()]*\)\s*\{/.test(after) && !/['"]/.test(args[0] || '')) continue;
    push({
      at,
      bare: true,
      target: 'window',
      type: argName(args[0]),
      handler: argName(args[1]),
      once: /\bonce\s*:\s*true\b/.test(args[2] || ''),
      signal: /\bsignal\s*:/.test(args[2] || ''),
    });
  }
  const alias =
    /=\s*(window|document|globalThis|self)\s*\.\s*addEventListener\b(?!\s*(?:\?\.)?\s*\()/g;
  for (m = alias.exec(text); m; m = alias.exec(text)) {
    push({
      at: m.index,
      target: m[1],
      type: 'alias',
      handler: 'alias',
      once: false,
      signal: false,
    });
  }
  const destructure =
    /\{\s*addEventListener\s*(?::\s*([A-Za-z_$][\w$]*))?\s*\}\s*=\s*(window|document|globalThis|self)\b/g;
  for (m = destructure.exec(text); m; m = destructure.exec(text)) {
    push({
      at: m.index,
      target: m[2],
      type: 'alias',
      handler: 'alias',
      once: false,
      signal: false,
    });
  }
  const helper =
    /\baddOnce\s*\(\s*(['"])([^'"]+)\1\s*,\s*(window|document)\s*,\s*(['"])([^'"]+)\4\s*,\s*([A-Za-z_$][\w$]*)/g;
  for (m = helper.exec(text); m; m = helper.exec(text)) {
    if (/\bfunction\s*$/.test(text.slice(Math.max(0, m.index - 16), m.index))) continue;
    push({
      at: m.index,
      target: m[3],
      type: m[5],
      handler: m[6],
      once: false,
      signal: false,
      helper: true,
    });
  }
  const allCalls =
    (text.match(/\.addEventListener\s*(?:\?\.)?\s*\(/g) || []).length +
    (text.match(/\[\s*(['"])addEventListener\1\s*\]\s*(?:\?\.)?\s*\(/g) || []).length;
  const directCalls = sites.filter((s) => !s.helper && !s.bare && s.type !== 'alias').length;
  return { sites, other: allCalls - directCalls, allCalls };
}

const SKIP = new Set([
  'node_modules',
  'dist',
  '.tools',
  '.git',
  'tools',
  'tests',
  'test-results',
  'tmp',
  'reports',
  '_apalache-out',
  'jscpd-report',
  'buyer-audit-session-ai',
  'docs',
  'docs-stream8',
]);
function scanTree(root) {
  const files = {};
  const walk = (dir) => {
    for (const e of fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(path.join(dir, e.name));
        continue;
      }
      if (
        !/\.(js|mjs|cjs|html)$/.test(e.name) ||
        e.name.includes('.min.') ||
        /\.test\./.test(e.name)
      )
        continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      const r = scanText(rel, fs.readFileSync(full, 'utf8'));
      if (r.sites.length || r.other) files[rel] = r;
    }
  };
  walk(root);
  return files;
}

const EXE_COUNTS = {
  'delta-net.js': [0, 1],
  'main-core3-230.js': [0, 2],
  'main.js': [1, 0],
  'net-fetch-dedupe230.js': [0, 1],
  'net-fetch.js': [0, 3],
  'obs-overlay.js': [1, 0],
  'renderer/3d-effects.js': [1, 3],
  'renderer/cmdk-palette232.js': [1, 3],
  'renderer/confetti.js': [2, 4],
  'renderer/drop-import230.js': [6, 0],
  'renderer/early230.js': [0, 1],
  'renderer/index.html': [112, 105],
  'renderer/keyboard230-view.js': [1, 4],
  'renderer/perf230-core.js': [0, 3],
  'renderer/section-a4-ui.js': [5, 4],
  'renderer/section-p6-ui.js': [1, 0],
  'renderer/speech.js': [0, 1],
  'renderer/tank3d-model.js': [0, 2],
  'renderer/to-top-fire232.js': [6, 5],
  'renderer/toast.html': [10, 11],
  'system-net230.js': [0, 2],
};
const WEB_COUNTS = {
  '404.html': [9, 6],
  'assets/3d-effects.js': [1, 3],
  'assets/web-vitals-rum.js': [2, 0],
  'buy.html': [9, 6],
  'cmdk-palette-web232.js': [0, 3],
  'companion.html': [11, 10],
  'drop-import-web230.js': [6, 0],
  'eula.html': [8, 6],
  'fair-play.html': [8, 6],
  'functions/api/[[path]].js': [0, 1],
  'functions/api/download.js': [0, 1],
  'health.html': [8, 6],
  'help.html': [8, 7],
  'index.html': [84, 69],
  'not-received.html': [8, 7],
  'offline.html': [4, 2],
  'privacy.html': [8, 6],
  'sw.js': [9, 0],
  'tank3d-model.js': [0, 2],
  'terms.html': [8, 6],
  'thank-you.html': [8, 6],
  'web-blitz.js': [21, 6],
  'web-features.js': [9, 0],
  'web-ideas.js': [0, 7],
  'workers/api-worker.js': [0, 1],
  'workers/push-worker.js': [0, 1],
};
const UNGUARDED = [
  'exe:obs-overlay.js|document|visibilitychange|anon',
  'exe:renderer/index.html|document|visibilitychange|onVis',
  'web:404.html|document|visibilitychange|anon',
  'web:404.html|window|focus|check',
  'web:404.html|window|online|anon',
  'web:buy.html|document|visibilitychange|anon',
  'web:buy.html|window|focus|check',
  'web:buy.html|window|online|anon',
  'web:companion.html|document|visibilitychange|anon',
  'web:companion.html|window|focus|check',
  'web:companion.html|window|online|anon',
  'web:eula.html|document|visibilitychange|anon',
  'web:eula.html|window|focus|check',
  'web:eula.html|window|online|anon',
  'web:fair-play.html|document|visibilitychange|anon',
  'web:fair-play.html|window|focus|check',
  'web:fair-play.html|window|online|anon',
  'web:health.html|document|visibilitychange|anon',
  'web:health.html|window|focus|check',
  'web:health.html|window|online|anon',
  'web:help.html|document|visibilitychange|anon',
  'web:help.html|window|focus|check',
  'web:help.html|window|online|anon',
  'web:index.html|document|click|anon',
  'web:index.html|document|visibilitychange|onVis',
  'web:not-received.html|document|visibilitychange|anon',
  'web:not-received.html|window|focus|check',
  'web:not-received.html|window|online|anon',
  'web:privacy.html|document|visibilitychange|anon',
  'web:privacy.html|window|focus|check',
  'web:privacy.html|window|online|anon',
  'web:terms.html|document|visibilitychange|anon',
  'web:terms.html|window|focus|check',
  'web:terms.html|window|online|anon',
  'web:thank-you.html|document|visibilitychange|anon',
  'web:thank-you.html|window|focus|check',
  'web:thank-you.html|window|online|anon',
  'web:web-features.js|document|change|markManualUA',
  'web:web-features.js|document|click|anon',
  'web:web-features.js|document|click|resetManualUA',
  'web:web-features.js|document|fullscreenchange|anon',
  'web:web-features.js|document|input|markManualUA',
  'web:web-features.js|document|keydown|resetManualUA',
  'web:web-features.js|document|toggle|anon',
];

function summarize(files, label) {
  const counts = {};
  const unguarded = [];
  const generated = {};
  for (const [rel, r] of Object.entries(files)) {
    const globalCount = r.sites.filter((s) => !(s.inside && s.exempt)).length;
    const ung = r.sites.filter((s) => s.inside && !s.exempt);
    if (label === 'web' && /^(seo|tanks)\//.test(rel)) {
      generated[rel] = [globalCount, r.other, ung.length];
      continue;
    }
    if (globalCount || r.other) counts[rel] = [globalCount, r.other];
    for (const s of ung)
      unguarded.push(label + ':' + rel + '|' + s.target + '|' + s.type + '|' + s.handler);
  }
  return { counts, unguarded: unguarded.sort(), generated };
}

function check(found, expectedCounts, expectedUnguarded, label) {
  const rest = [...expectedUnguarded];
  const added = [];
  for (const key of found.unguarded) {
    const i = rest.indexOf(key);
    if (i < 0) added.push(key);
    else rest.splice(i, 1);
  }
  assert.deepEqual(
    added,
    [],
    label +
      ': новый слушатель внутри функции без once, парного снятия или guard поименно: ' +
      added.join('; '),
  );
  assert.deepEqual(
    rest,
    [],
    label + ': незащищённые места из снимка исчезли, снимок устарел поименно: ' + rest.join('; '),
  );
  const diffs = [];
  for (const rel of new Set([...Object.keys(found.counts), ...Object.keys(expectedCounts)])) {
    const got = found.counts[rel] || [0, 0];
    const want = expectedCounts[rel] || [0, 0];
    if (got[0] !== want[0] || got[1] !== want[1])
      diffs.push(rel + ': было [' + want + '], стало [' + got + ']');
  }
  assert.deepEqual(
    diffs,
    [],
    label +
      ': число слушателей разошлось со снимком поименно (глобальные без освобождения, прочие цели): ' +
      diffs.join('; '),
  );
}

function foundFromText(rel, src, label) {
  return summarize({ [rel]: scanText(rel, src) }, label);
}

test('П24LS234: слушатели window/document exe+web заморожены поименно', (t) => {
  const exeRoot = path.join(__dirname, '..');
  const exe = summarize(scanTree(exeRoot), 'exe');
  check(
    exe,
    EXE_COUNTS,
    UNGUARDED.filter((k) => k.startsWith('exe:')),
    'приложение',
  );
  const webRoot = [
    path.join(exeRoot, '..', '..', 'blitz-stats-web'),
    path.join(exeRoot, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js')));
  if (!webRoot) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const web = summarize(scanTree(webRoot), 'web');
  check(
    web,
    WEB_COUNTS,
    UNGUARDED.filter((k) => k.startsWith('web:')),
    'сайт',
  );
  // Сгенерированные страницы: один шаблон на раздел, рост слушателей в
  // шаблоне краснит каждую страницу поименно.
  const gen = Object.entries(web.generated);
  assert.ok(gen.length >= 49, 'сгенерированных страниц меньше 49: ' + gen.length);
  for (const [rel, got] of gen) {
    const want = rel.startsWith('tanks/') && rel !== 'tanks/index.html' ? [9, 6, 3] : [8, 6, 3];
    assert.deepEqual(
      got,
      want,
      'сгенерированная страница ' + rel + ': слушатели разошлись с шаблоном поименно',
    );
  }
});

test('П24LS234 seeded: новый слушатель внутри функции без защиты краснит поименно', () => {
  const bad = foundFromText(
    'renderer/new-screen.js',
    'function openScreen() { window.addEventListener("resize", onResize); }',
    'exe',
  );
  assert.throws(
    () => check(bad, {}, [], 'seeded'),
    /новый слушатель внутри функции.*new-screen\.js\|window\|resize\|onResize/,
  );
  const bracket = foundFromText(
    'x.js',
    "function open() { document['addEventListener']('keydown', onKey); }",
    'exe',
  );
  assert.deepEqual(bracket.unguarded, ['exe:x.js|document|keydown|onKey']);
  const alias = foundFromText(
    'x.js',
    'function open() { const on = window.addEventListener.bind(window); on("resize", onResize); }',
    'exe',
  );
  assert.deepEqual(alias.unguarded, ['exe:x.js|window|alias|alias']);
  const bare = foundFromText(
    'x.js',
    "function open() { addEventListener('resize', onResize); }",
    'exe',
  );
  assert.deepEqual(bare.unguarded, ['exe:x.js|window|resize|onResize']);
});

test('П24LS234 seeded: once, парное снятие, guard, верхний уровень и IIFE не краснят', () => {
  const cases = [
    "function open() { window.addEventListener('resize', onResize, { once: true }); }",
    "function open() { window.addEventListener('resize', onResize); } function close() { window.removeEventListener('resize', onResize); }",
    "function open() { if (window.__openBound) return; window.__openBound = true; window.addEventListener('resize', onResize); }",
    "window.addEventListener('resize', onResize);",
    "(function () { window.addEventListener('resize', onResize); })();",
    "// window.addEventListener('resize', onResize) в комментарии не место\nconst s = 'текст без вызова';",
  ];
  for (const src of cases) assert.deepEqual(foundFromText('x.js', src, 'exe').unguarded, [], src);
  // Внедряемый код в строке — настоящее место, а не текст: main.js и
  // obs-overlay.js держат такие слушатели поименно в снимке.
  const injected = foundFromText(
    'x.js',
    'const js = "window.addEventListener(\'error\', onError)";',
    'exe',
  );
  assert.equal(injected.counts['x.js'][0], 1);
});

test('П24LS234 seeded: рост числа и исчезновение места из снимка краснят поименно', () => {
  const grown = { counts: { 'renderer/index.html': [113, 105] }, unguarded: [], generated: {} };
  assert.throws(
    () => check(grown, { 'renderer/index.html': [112, 105] }, [], 'seeded'),
    /число слушателей разошлось.*renderer\/index\.html/,
  );
  const shrunk = { counts: {}, unguarded: [], generated: {} };
  assert.throws(
    () => check(shrunk, {}, ['exe:renderer/index.html|document|visibilitychange|onVis'], 'seeded'),
    /незащищённые места из снимка исчезли.*onVis/,
  );
});
