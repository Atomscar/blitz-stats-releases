'use strict';
// html-taint-audit230.cjs — ПOPENGREP2 (2.3.0): HTML-taint аудит.
// Старый гейт (security-extra230 html-taint) видит только inline-скрипты
// .html и одну строку RHS: внешние .js, многострочные шаблоны и
// конкатенация вида '<b>' + nick + '</b>' для него невидимы/«безопасны».
// Этот аудит закрывает слепые пятна:
//  - sink'и innerHTML/outerHTML/insertAdjacentHTML/document.write во
//    всём продуктовом коде (.html inline + внешние .js, без .min.js);
//  - RHS целиком (баланс скобок/строк/шаблонов), классификация по
//    сегментам: literal | escaped | builder | raw;
//  - inline-обработчики: атрибуты в разметке и сгенерированные в строках;
//  - inline-скрипты: блоки и байты;
//  - аудит санитайзеров: определения esc/escHtml обязаны резать &<>"'.
// Ratchet: потолки в .github/html-taint-audit-baseline.json только вниз.
// Новый raw/builder/обработчик/inline-байт сверх потолка = FAIL.
// Запуск: node tools/html-taint-audit230.cjs [корень] [--json]
//         node tools/html-taint-audit230.cjs [корень] --write-baseline
const fs = require('node:fs');
const path = require('node:path');

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.github',
  '.tools',
  'tools',
  'tests',
  'test',
  'tanks',
  'seo',
  'docs',
  'docs-stream8',
  'assets',
  'backups',
  'buyer-audit-session-ai',
  'vendor',
]);

function walkProduct(root, dir, out) {
  const abs = dir || root;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(abs, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walkProduct(root, p, out);
    } else if (
      (e.name.endsWith('.html') || e.name.endsWith('.js')) &&
      !e.name.endsWith('.min.js')
    ) {
      out.push(p);
    }
  }
  return out;
}

function rel(root, p) {
  return path.relative(root, p).split(path.sep).join('/');
}

// RHS целиком: до ';' на глубине 0 вне строк/шаблонов/комментариев.
function extractRhs(src, start) {
  let depth = 0;
  let i = start;
  let state = null;
  while (i < src.length && i < start + 20000) {
    const c = src[i];
    if (state) {
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (state === '`' && c === '$' && src[i + 1] === '{') {
        let d = 1;
        let k = i + 2;
        while (k < src.length && d > 0) {
          if (src[k] === '{') d++;
          else if (src[k] === '}') d--;
          k++;
        }
        i = k;
        continue;
      }
      if (c === state) state = null;
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') state = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--;
    } else if (c === ';' && depth === 0) break;
    i++;
  }
  return src.slice(start, i).trim();
}

// Разрез по оператору верхнего уровня (вне строк/скобок/шаблонов).
function splitTop(expr, op) {
  const parts = [];
  let depth = 0;
  let state = null;
  let start = 0;
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (state) {
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (state === '`' && c === '$' && expr[i + 1] === '{') {
        let d = 1;
        let k = i + 2;
        while (k < expr.length && d > 0) {
          if (expr[k] === '{') d++;
          else if (expr[k] === '}') d--;
          k++;
        }
        i = k;
        continue;
      }
      if (c === state) state = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') state = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && expr.startsWith(op, i)) {
      if (op === '+' && (expr[i + 1] === '+' || expr[i + 1] === '=' || expr[i - 1] === '+')) {
        i++;
        continue;
      }
      parts.push(expr.slice(start, i));
      i += op.length;
      start = i;
      continue;
    }
    i++;
  }
  parts.push(expr.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

function templateInterps(tpl) {
  const out = [];
  let i = 0;
  while (i < tpl.length) {
    if (tpl[i] === '\\') {
      i += 2;
      continue;
    }
    if (tpl[i] === '$' && tpl[i + 1] === '{') {
      let d = 1;
      let k = i + 2;
      while (k < tpl.length && d > 0) {
        if (tpl[k] === '{') d++;
        else if (tpl[k] === '}') d--;
        k++;
      }
      out.push(tpl.slice(i + 2, k - 1).trim());
      i = k;
      continue;
    }
    i++;
  }
  return out;
}

const ESC_CALL =
  /^(esc|escHtml|escapeHtml|escAttr|escapeAttr|sanitize|sanitizeHtml|DOMPurify\.sanitize)\s*\(/;
// fmt/fmtN: числовой формат с guard typeof number и фолбэком «—».
const NUM_CALL = /^(Number|parseInt|parseFloat|Math\.\w+|fmt|fmtN)\s*\(/;

function worstKind(kinds) {
  if (kinds.includes('raw')) return 'raw';
  if (kinds.includes('builder')) return 'builder';
  if (kinds.includes('escaped') || kinds.includes('numeric')) return 'escaped';
  return 'literal';
}

// Вид одного сегмента: literal | numeric | escaped | builder | raw.
// builder = HTML собран в другом месте (переменная/вызов/map-join):
// источник не виден локально, место держится ratchet-потолком.
// raw = динамическое значение вставлено без экранирования прямо здесь.
function segmentKind(seg) {
  const s = seg.trim();
  if (s === '') return 'literal';
  if (/^'(?:\\.|[^'\\])*'$/s.test(s) || /^"(?:\\.|[^"\\])*"$/s.test(s)) return 'literal';
  if (s.startsWith('`')) {
    const interps = templateInterps(s);
    if (!interps.length) return 'literal';
    return worstKind(interps.map((x) => segmentKind(x)));
  }
  if (/^\d+(\.\d+)?$/.test(s)) return 'numeric';
  if (/^(i|idx|index)$/.test(s)) return 'numeric';
  if (ESC_CALL.test(s) || NUM_CALL.test(s)) return 'escaped';
  if (/\.toFixed\(\d+\)$/.test(s)) return 'escaped';
  // Полная цепочка replace по &<> — экранирование; частичная — raw.
  if (/\.replace\(/.test(s)) {
    const full =
      (/\/&\/|\[&/.test(s) || s.includes('&amp;')) &&
      (/\/</.test(s) || s.includes('&lt;')) &&
      /\//.test(s) &&
      (/\/>/.test(s) || s.includes('&gt;'));
    return full ? 'escaped' : 'raw';
  }
  // map-join: вид определяется возвращаемым выражением колбэка.
  if (/\.map\(/.test(s) && /\.join\(/.test(s)) {
    const ret = s.match(/return\s+([\s\S]+?);?\s*\}\s*\)\s*\.join\(/);
    const arrow = s.match(/=>\s*(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/);
    if (ret) return classifyRhs(ret[1]);
    if (arrow) return segmentKind(arrow[1]);
    return 'builder';
  }
  // Тернарник: вид — худшая ветка (условие не вставляется в HTML).
  const tern = splitTop(s, '?');
  if (tern.length > 1 && !s.startsWith('?') && !/\?\./.test(s.slice(0, 3))) {
    const rest = tern.slice(1).join('?');
    const branches = splitTop(rest, ':');
    if (branches.length >= 2) {
      return worstKind(branches.map((b) => classifyRhs(b.replace(/\)$/, ''))));
    }
  }
  // Логические: a || 'лит' / a ?? 'лит' — значение из словаря/кэша,
  // локально не доказано: builder. cond && 'лит' — безопасно.
  const orParts = splitTop(s, '||');
  if (orParts.length > 1) return worstKind(orParts.map((p) => segmentKind(p)));
  const andParts = splitTop(s, '&&');
  if (andParts.length > 1) {
    const last = segmentKind(andParts[andParts.length - 1]);
    return last === 'literal' || last === 'escaped' ? 'escaped' : last;
  }
  if (s.startsWith('(') && s.endsWith(')')) {
    const inner = s.slice(1, -1);
    if (/^(===|!==|==|!=|>=|<=|>|<)/.test(inner.trim())) return 'numeric';
    if (/[\w$.]+\s*(===|!==|==|!=|>=|<=|>|<)\s*[\w$.'"]+$/.test(inner.trim())) return 'numeric';
    return classifyRhs(inner);
  }
  if (/^[\w$.]+\s*(===|!==|==|!=|>=|<=|>|<)\s*[\w$.'"]+$/.test(s)) return 'numeric';
  // Голый идентификатор — HTML мог быть собран в другом месте: builder.
  // Доступ к полю (user.nick, d.label) в конкатенации — сырое значение: raw.
  if (/^String\s*\(/.test(s)) return 'raw';
  if (/^[A-Za-z_$][\w$]*$/.test(s)) return 'builder';
  if (/^[A-Za-z_$][\w$.]*\s*\(/.test(s)) return 'builder';
  return 'raw';
}

function classifyRhs(rhs) {
  const segs = splitTop(String(rhs || '').trim(), '+');
  if (!segs.length) return 'literal';
  return worstKind(segs.map((x) => segmentKind(x)));
}

const SINK_RE =
  /\.(innerHTML|outerHTML)\s*\+?=|\.(insertAdjacentHTML)\s*\(|document\.(write|writeln)\s*\(/g;
const HANDLER_ATTR_RE =
  /\son(click|change|input|submit|keydown|keyup|load|error|focus|blur|mouseover|mouseout|dblclick|contextmenu|mousedown|mouseup|wheel|scroll|toggle)\s*=/gi;
const HANDLER_GEN_RE =
  /\son(click|change|input|submit|keydown|keyup|load|error|focus|blur|mouseover|mouseout|dblclick|contextmenu)\s*=\s*\\?["']/gi;
const SANITIZER_DEF_RE =
  /(?:function\s+(esc|escHtml|escapeHtml|escAttr)\s*\(|(?:const|let|var)\s+(esc|escHtml|escapeHtml|escAttr)\s*=\s*)/g;

function sanitizerGaps(body, prefix) {
  // Класс вида /[&<>"']/ закрывает всё сразу; порядок и лишние
  // символы (backtick) допустимы — фаза 32, charts228-core esc.
  // Фаза 32: esc через ESC_MAP рядом с определением (charts228-core):
  // карта с полным набором сущностей = полный санитайзер.
  if (
    /ESC_MAP/.test(body) &&
    ['&amp;', '&lt;', '&gt;', '&quot;', '&#39;'].every((e) => String(prefix || '').includes(e))
  )
    return [];
  const cls = body.match(/\/\[([^\]]+)\]\/g/);
  if (cls && cls.some((c) => ['&', '<', '>', '"', "'"].every((ch) => c.includes(ch)))) return [];
  const checks = [
    ['&', /\/&\/|\[&/.test(body) || body.includes('&amp;')],
    ['<', /\/</.test(body) || body.includes('&lt;')],
    ['>', /\/>/.test(body) || body.includes('&gt;')],
    ['"', /\/"\//.test(body) || body.includes('&quot;')],
    ["'", /\/'\//.test(body) || body.includes('&#39;') || body.includes('&apos;')],
  ];
  return checks.filter(([, ok]) => !ok).map(([ch]) => ch);
}

function scanTree(root) {
  const sites = [];
  const sanitizers = [];
  let handlersAttr = 0;
  let handlersGenerated = 0;
  let inlineBlocks = 0;
  let inlineBytes = 0;
  const files = walkProduct(root, root, []).sort();
  for (const file of files) {
    const name = rel(root, file);
    const text = fs.readFileSync(file, 'utf8');
    let jsParts = [];
    if (file.endsWith('.html')) {
      const markup = text.replace(/<script[\s\S]*?<\/script>/gi, '');
      handlersAttr += (markup.match(HANDLER_ATTR_RE) || []).length;
      for (const m of text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
        inlineBlocks++;
        inlineBytes += Buffer.byteLength(m[1], 'utf8');
        jsParts.push({ js: m[1], offset: m.index + m[0].indexOf(m[1]) });
      }
    } else {
      jsParts = [{ js: text, offset: 0 }];
    }
    for (const part of jsParts) {
      handlersGenerated += (part.js.match(HANDLER_GEN_RE) || []).length;
      for (const m of part.js.matchAll(SINK_RE)) {
        // Упоминание sink в // -комментарии — не sink.
        const lineStart = part.js.lastIndexOf('\n', m.index) + 1;
        if (part.js.slice(lineStart, m.index).trimStart().startsWith('//')) continue;
        const sink = m[1] || m[2] || 'document.' + m[3];
        let rhs = extractRhs(part.js, m.index + m[0].length);
        if (sink === 'insertAdjacentHTML') {
          const args = splitTop(rhs.replace(/\)$/, ''), ',');
          rhs = args.length > 1 ? args.slice(1).join(',') : rhs;
        }
        const line = text.slice(0, part.offset + m.index).split('\n').length;
        sites.push({ file: name, line, sink, kind: classifyRhs(rhs) });
      }
      for (const m of part.js.matchAll(SANITIZER_DEF_RE)) {
        // Фаза 32: тело — до следующего определения (кап 3500):
        // баланс скобок ломался на unicode-escape в bidi-regex esc,
        // окно 700 — на длинном regex до экранирования кавычек.
        let bodyEnd = Math.min(part.js.length, m.index + 3500);
        const nextDef = part.js
          .slice(m.index + 50, bodyEnd)
          .search(/\n {0,2}(?:const|let|var|function) [A-Za-z_$]/);
        if (nextDef !== -1) bodyEnd = m.index + 50 + nextDef;
        const body = part.js.slice(m.index, bodyEnd);
        const alias = /=\s*[\w$.]*esc\w*\s*;/.test(body.slice(0, 60));
        const delegated = /ctx\.esc|Core\.escHtml|typeof\s+\w+\.esc/.test(body);
        if (alias || delegated) continue;
        // Кандидат в HTML-санитайзеры: есть replace по & или <.
        // Парсерный let esc = false и JSON-esc сюда не попадают.
        if (
          !/\.replace\(/.test(body) ||
          !(/&amp;|&lt;|\/&\/|\/</.test(body) || /ESC_MAP/.test(body))
        ) {
          continue;
        }
        const gaps = sanitizerGaps(body, part.js.slice(Math.max(0, m.index - 800), m.index));
        const line = text.slice(0, part.offset + m.index).split('\n').length;
        sanitizers.push({ file: name, line, name: m[1] || m[2], gaps });
      }
    }
  }
  const byKind = { literal: 0, escaped: 0, builder: 0, raw: 0 };
  const byFile = {};
  for (const s of sites) {
    byKind[s.kind]++;
    byFile[s.file] = byFile[s.file] || { literal: 0, escaped: 0, builder: 0, raw: 0 };
    byFile[s.file][s.kind]++;
  }
  return {
    files: files.length,
    sites,
    byKind,
    byFile,
    handlersAttr,
    handlersGenerated,
    inlineBlocks,
    inlineBytes,
    sanitizers,
    incompleteSanitizers: sanitizers.filter((s) => s.gaps.length).length,
  };
}

function ceilingsOf(report) {
  return {
    raw: report.byKind.raw,
    builder: report.byKind.builder,
    handlersAttr: report.handlersAttr,
    handlersGenerated: report.handlersGenerated,
    inlineBytes: report.inlineBytes,
    incompleteSanitizers: report.incompleteSanitizers,
  };
}

function checkBaseline(report, baseline) {
  const fails = [];
  const now = ceilingsOf(report);
  for (const key of Object.keys(now)) {
    const ceiling = baseline?.ceilings ? baseline.ceilings[key] : undefined;
    if (typeof ceiling !== 'number') {
      fails.push('html-taint-audit: в baseline нет потолка ' + key + ' (SKIP не зелёный)');
    } else if (now[key] > ceiling) {
      fails.push(
        'html-taint-audit: ' + key + ' вырос ' + ceiling + ' -> ' + now[key] + ' (ratchet вниз)',
      );
    }
  }
  return fails;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const root = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
  const report = scanTree(root);
  const baselinePath = path.join(root, '.github', 'html-taint-audit-baseline.json');
  if (args.includes('--write-baseline')) {
    const data = {
      comment:
        'ПOPENGREP2-230: потолки HTML-taint аудита, только вниз. raw = динамическое значение в sink без экранирования, builder = HTML собран в другом месте, handlersAttr/Generated = inline-обработчики, inlineBytes = байты inline-скриптов .html, incompleteSanitizers = определения esc без полного набора &<>"\'.',
      ceilings: ceilingsOf(report),
    };
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    fs.writeFileSync(baselinePath, JSON.stringify(data, null, 2) + '\n');
    console.log('html-taint-audit: baseline записан ' + JSON.stringify(data.ceilings));
    process.exit(0);
  }
  if (args.includes('--json')) {
    console.log(
      JSON.stringify(
        {
          byKind: report.byKind,
          byFile: report.byFile,
          handlersAttr: report.handlersAttr,
          handlersGenerated: report.handlersGenerated,
          inlineBlocks: report.inlineBlocks,
          inlineBytes: report.inlineBytes,
          sanitizers: report.sanitizers,
          rawSites: report.sites.filter((s) => s.kind === 'raw'),
        },
        null,
        2,
      ),
    );
  }
  console.log(
    'html-taint-audit: файлов ' +
      report.files +
      ' sink-мест ' +
      report.sites.length +
      ' literal ' +
      report.byKind.literal +
      ' escaped ' +
      report.byKind.escaped +
      ' builder ' +
      report.byKind.builder +
      ' raw ' +
      report.byKind.raw +
      ' handlers attr/gen ' +
      report.handlersAttr +
      '/' +
      report.handlersGenerated +
      ' inline-блоков ' +
      report.inlineBlocks +
      ' (' +
      report.inlineBytes +
      ' байт) санитайзеров ' +
      report.sanitizers.length +
      ' неполных ' +
      report.incompleteSanitizers,
  );
  for (const s of report.sanitizers.filter((x) => x.gaps.length)) {
    console.log(
      'NOTE неполный санитайзер ' +
        s.file +
        ':' +
        s.line +
        ' ' +
        s.name +
        ' не режет: ' +
        s.gaps.join(' '),
    );
  }
  if (!fs.existsSync(baselinePath)) {
    console.log('FAIL html-taint-audit: нет .github/html-taint-audit-baseline.json');
    process.exit(1);
  }
  let baseline = null;
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  } catch (e) {
    console.log('FAIL html-taint-audit: битый baseline JSON: ' + e.message);
    process.exit(1);
  }
  const fails = checkBaseline(report, baseline);
  for (const f of fails) console.log('FAIL ' + f);
  if (fails.length) process.exit(1);
  console.log('html-taint-audit: PASS root=' + root);
}

module.exports = { classifyRhs, segmentKind, scanTree, checkBaseline, ceilingsOf, extractRhs };
