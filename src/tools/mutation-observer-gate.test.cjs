// mutation-observer-gate.test.cjs — 2.3.0: безусловная DOM-запись внутри
// MutationObserver-колбэка запрещена. Цикл observer→запись→observer —
// бесконечные микротаски, окно/страница мертвы (web web-ideas.js
// 10.12.2026; exe renderer/section-a4-ui.js addButton: безусловный
// textContent существующей кнопки). Паттерн исправления один: запись
// только при отличии (if (x !== y) x = y), вставка узла — только за
// existence-lookup + early return, свежий createElement-узел до вставки
// писать можно (он не в наблюдаемом дереве), у каждого observer'а есть
// disconnect(). Зеркало в другом дереве: blitz-stats-web/tools/mutation-observer-gate.test.cjs —
// ядро сканера держать синхронным.
// Сканер текстовый и честно назван таковым: строки/комментарии/шаблоны/
// regex маскируются с сохранением позиций, достижимость — вызовы того же
// файла из колбэка (глубина <= 5), тела обработчиков (onclick/
// addEventListener) в колбэке не исполняются и маскируются, а
// .then/rAF/queueMicrotask/setTimeout исполняются и не маскируются.
// Межфайловые вызовы, алиасы конструктора и создание observer'а на каждый
// рендер сканер НЕ доказывает — это остаток аудита, а не зелёная гарантия.
// Запуск: node --test tools/mutation-observer-gate.test.cjs
// (входит в npm test через tools/*.test.cjs).
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function maskCode(src) {
  const out = src.split('');
  const blank = (a, b) => {
    for (let i = a; i < b && i < out.length; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  const tplStack = []; // brace depth inside ${}
  let inTpl = false;
  const prevSig = (pos) => {
    for (let j = pos - 1; j >= 0; j--) {
      const c = out[j];
      if (c !== ' ' && c !== '\n' && c !== '\t' && c !== '\r') return { c, j };
    }
    return { c: '', j: -1 };
  };
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1] || '';
    if (inTpl) {
      if (c === '\\') {
        blank(i, i + 2);
        i += 2;
        continue;
      }
      if (c === '`') {
        blank(i, i + 1);
        i++;
        inTpl = false;
        continue;
      }
      if (c === '$' && n === '{') {
        blank(i, i + 2);
        tplStack.push(0);
        i += 2;
        inTpl = false;
        continue;
      }
      blank(i, i + 1);
      i++;
      continue;
    }
    if (c === '/' && n === '/') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && n === '*') {
      let j = src.indexOf('*/', i + 2);
      j = j === -1 ? src.length : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\') j++;
        j++;
      }
      j = Math.min(j + 1, src.length);
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '`') {
      blank(i, i + 1);
      i++;
      inTpl = true;
      continue;
    }
    if (c === '{' && tplStack.length) {
      tplStack[tplStack.length - 1]++;
      i++;
      continue;
    }
    if (c === '}' && tplStack.length) {
      if (tplStack[tplStack.length - 1] === 0) {
        tplStack.pop();
        blank(i, i + 1);
        i++;
        inTpl = true;
        continue;
      }
      tplStack[tplStack.length - 1]--;
      i++;
      continue;
    }
    if (c === '/' && n !== '=') {
      const p = prevSig(i);
      const wordM = /([A-Za-z_$][\w$]*)$/.exec(src.slice(Math.max(0, p.j - 12), p.j + 1));
      const kw =
        wordM &&
        [
          'return',
          'typeof',
          'case',
          'do',
          'else',
          'in',
          'of',
          'new',
          'delete',
          'void',
          'yield',
          'await',
        ].includes(wordM[1]);
      if (kw || '(,=:[!&|?{};+-*%<>^~'.includes(p.c) || p.c === '') {
        // regex literal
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
          while (j < src.length && /[a-z]/i.test(src[j])) j++;
          blank(i, j);
          i = j;
          continue;
        }
      }
    }
    i++;
  }
  return out.join('');
}

function matchBrace(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function matchParen(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Extract named function bodies from masked code.
function extractFunctions(s) {
  const map = new Map();
  const add = (name, body, start) => {
    if (!map.has(name)) map.set(name, []);
    map.get(name).push({ body, start });
  };
  const reFn = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
  for (let m = reFn.exec(s); m; m = reFn.exec(s)) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(s, open);
    if (close > open) add(m[1], s.slice(open + 1, close), open + 1);
  }
  const reAssign =
    /(?:^|[;\n{}])\s*(?:var\s+|let\s+|const\s+)?([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*(?:[A-Za-z_$][\w$]*)?\s*\([^)]*\)|(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)\s*\{/g;
  for (let m = reAssign.exec(s); m; m = reAssign.exec(s)) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(s, open);
    if (close > open) add(m[1], s.slice(open + 1, close), open + 1);
  }
  return map;
}

// Blank nested handler bodies (not executed during the outer call),
// keep deferred-executed ones: .then/.catch/.finally, rAF,
// queueMicrotask, setTimeout/setInterval, IIFE.
function maskNestedHandlers(body) {
  const out = body.split('');
  const blank = (a, b) => {
    for (let i = a; i < b && i < out.length; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  const deferredRe =
    /(?:\.(?:then|catch|finally)\s*\(|requestAnimationFrame\s*\(|queueMicrotask\s*\(|setTimeout\s*\(|setInterval\s*\()\s*(?:async\s*)?(?:function\s*(?:[A-Za-z_$][\w$]*)?\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)?\s*(?:=>)?\s*$/;
  // arrow / function expressions with block bodies
  const re =
    /(?:\bfunction\s*(?:[A-Za-z_$][\w$]*)?\s*\([^)]*\)|(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)\s*\{/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(body, open);
    if (close <= open) continue;
    const before = body.slice(Math.max(0, m.index - 90), m.index);
    const after = body.slice(close + 1, close + 12);
    if (deferredRe.test(before + body.slice(m.index, open))) {
      // kept, but its own nested handlers still need masking: recurse inside
      const inner = maskNestedHandlers(body.slice(open + 1, close));
      for (let i = 0; i < inner.length; i++) out[open + 1 + i] = inner[i];
    } else if (/^\s*\)\s*\(/.test(after)) {
      const inner = maskNestedHandlers(body.slice(open + 1, close));
      for (let i = 0; i < inner.length; i++) out[open + 1 + i] = inner[i];
    } else {
      blank(m.index, close + 1);
    }
    re.lastIndex = close + 1;
  }
  // expression-bodied arrows assigned to on* or addEventListener
  const text = out.join('');
  const reExpr =
    /(?:\bon[A-Za-z]+\s*=|addEventListener\s*\([^,]*,)\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*/g;
  for (let m = reExpr.exec(text); m; m = reExpr.exec(text)) {
    let i = m.index + m[0].length;
    let depth = 0;
    const start = i;
    while (i < text.length) {
      const c = text[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') {
        if (depth === 0) break;
        depth--;
      } else if ((c === ',' || c === ';') && depth === 0) break;
      i++;
    }
    blank(start, i);
  }
  return out.join('');
}

const KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'function',
  'new',
  'typeof',
  'else',
  'do',
  'void',
  'delete',
  'in',
  'of',
  'instanceof',
  'await',
  'yield',
]);
function collectCalls(text) {
  const names = [];
  const re = /([A-Za-z_$][\w$]*)\s*\(/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (KEYWORDS.has(m[1])) continue;
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (/\.\s*$/.test(before)) continue; // method call
    if (/\bfunction\s*$/.test(before)) continue; // declaration
    names.push(m[1]);
  }
  return names;
}

function isDiffCond(cond) {
  if (!cond) return false;
  let c = cond.trim();
  let neg = false;
  if (c.startsWith('else:')) {
    neg = true;
    c = c.slice(5);
  }
  const hasNe = /!==|[^=!<>]!=[^=]/.test(c);
  const hasEq = /===|[^=!<>]==[^=]/.test(c);
  return neg ? hasEq && !hasNe : hasNe;
}
function isExistCond(cond) {
  if (!cond) return false;
  let c = cond.trim();
  if (c.startsWith('else:')) c = c.slice(5);
  return (
    /getElementById|querySelector|\$\s*\(/.test(c) ||
    /!==?\s*null|!==?\s*undefined/.test(c) ||
    /^\s*!\s*[\w$.[\]]+\s*$/.test(c) ||
    /^\s*[\w$.[\]]+\s*$/.test(c) ||
    /\.length\b/.test(c)
  );
}

// Guarding conditions (enclosing if-blocks + pending single-statement if)
// at position pos in text.
function guardsAt(text, pos) {
  const stack = [];
  let pending = null;
  let i = 0;
  while (i < pos) {
    const rest = text.slice(i, pos);
    let m = /^\bif\s*\(/.exec(rest);
    if (m) {
      const open = i + m[0].length - 1;
      const close = matchParen(text, open);
      if (close === -1 || close >= pos) break;
      const cond = text.slice(open + 1, close);
      let j = close + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '{') {
        stack.push({ cond, elseCond: null });
        i = j + 1;
      } else {
        pending = { cond, depth: stack.length };
        i = close + 1;
      }
      continue;
    }
    m = /^\belse\b/.exec(rest);
    if (m) {
      // else applies to the just-closed block / pending statement:
      // approximate by flipping the last cond seen.
      const last = stack.length && stack[stack.length - 1].closedCond;
      let j = i + m[0].length;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (/^if\s*\(/.test(text.slice(j))) {
        i = j;
        continue;
      } // else-if: inner if governs
      if (text[j] === '{') {
        stack.push({ cond: last ? 'else:' + last : null });
        i = j + 1;
      } else {
        pending = { cond: last ? 'else:' + last : null, depth: stack.length };
        i = i + m[0].length;
      }
      continue;
    }
    const c = text[i];
    if (c === '{') stack.push({ cond: null });
    else if (c === '}') {
      const popped = stack.pop();
      if (popped?.cond && stack.length) stack[stack.length - 1].closedCond = popped.cond;
      else if (popped?.cond) stack.push({ cond: null, closedCond: popped.cond, ghost: true });
      if (pending && stack.length < pending.depth) pending = null;
    } else if (c === ';') {
      if (pending && stack.length === pending.depth) pending = null;
    }
    i++;
  }
  const conds = stack.map((s) => s.cond).filter(Boolean);
  if (pending?.cond) conds.push(pending.cond);
  return conds;
}

const WRITE_PATTERNS = [
  {
    kind: 'assign',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*(textContent|innerHTML|outerHTML|className|id|title|lang|value|hidden|disabled|checked|src|href|placeholder)\s*(\+?=)(?!=)/g,
  },
  {
    kind: 'style',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*style(?:\s*\.\s*[A-Za-z_$][\w$]*)?\s*(\+?=)(?!=)/g,
  },
  {
    kind: 'dataset',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*dataset\s*\.\s*[A-Za-z_$][\w$]*\s*(\+?=)(?!=)/g,
  },
  {
    kind: 'attr',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*(setAttribute|removeAttribute)\s*\(/g,
  },
  {
    kind: 'class',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*classList\s*\.\s*(add|remove|toggle|replace)\s*\(/g,
  },
  {
    kind: 'structural',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*(appendChild|insertBefore|replaceChild|replaceChildren|prepend|append|insertAdjacentHTML|insertAdjacentElement|remove)\s*\(/g,
  },
  {
    kind: 'style',
    re: /([A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\s*\.\s*[A-Za-z_$][\w$]*)*?)\s*\.\s*style\s*\.\s*setProperty\s*\(/g,
  },
];

function rootVar(receiver) {
  const m = /^\s*([A-Za-z_$][\w$]*)/.exec(receiver || '');
  return m ? m[1] : '';
}

function scanBodyWrites(label, body) {
  const text = maskNestedHandlers(body);
  const violations = [];
  // fresh-created vars
  const fresh = new Set();
  const reFresh =
    /([A-Za-z_$][\w$]*)\s*=\s*(?:[A-Za-z_$][\w$]*\s*\.\s*createElement(?:NS)?|el)\s*\(/g;
  for (let m = reFresh.exec(text); m; m = reFresh.exec(text)) fresh.add(m[1]);
  const reClone = /([A-Za-z_$][\w$]*)\s*=[^;]*\.cloneNode\s*\(/g;
  for (let m = reClone.exec(text); m; m = reClone.exec(text)) fresh.add(m[1]);
  // first insertion position per fresh var
  const insertPos = {};
  const reInsert =
    /\.\s*(?:appendChild|insertBefore|replaceChild|replaceChildren|prepend|append|insertAdjacentElement)\s*\(\s*([A-Za-z_$][\w$]*)/g;
  for (let m = reInsert.exec(text); m; m = reInsert.exec(text)) {
    if (!(m[1] in insertPos)) insertPos[m[1]] = m.index;
  }
  const hasLookup = /getElementById|querySelector|\$\s*\(/.test(text);
  const hasReturn = /\breturn\b/.test(text);
  const earlyDiffReturn = /if\s*\([^)]*===[^)]*\)\s*\{?\s*return\b/.test(text);

  for (const { kind, re } of WRITE_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const pos = m.index;
      const receiver = m[1];
      const root = rootVar(receiver);
      const snippet = text
        .slice(pos, pos + 70)
        .replace(/\s+/g, ' ')
        .trim();
      // fresh node, not yet inserted: cannot trigger the observer
      if (
        kind !== 'structural' &&
        fresh.has(root) &&
        (insertPos[root] === undefined || pos < insertPos[root])
      )
        continue;
      const conds = guardsAt(text, pos);
      if (conds.some(isDiffCond)) continue;
      if (earlyDiffReturn && kind !== 'structural') continue;
      if (kind === 'structural') {
        if (conds.some(isExistCond)) continue;
        // insert of a fresh node behind an existence lookup + early return
        const argM = /\(\s*([A-Za-z_$][\w$]*)/.exec(text.slice(pos, pos + 90));
        const argVar = argM ? argM[1] : '';
        const isRemove = /\.remove\s*\(/.test(snippet);
        if (hasLookup && hasReturn && (fresh.has(argVar) || isRemove)) continue;
      }
      violations.push({ label, kind, snippet, offset: pos });
    }
  }
  return violations;
}

function scanSource(src, label) {
  const masked = maskCode(src);
  const fns = extractFunctions(masked);
  const observers = [];
  const violations = [];
  const reObs =
    /new\s+(?:window\s*\.\s*|globalThis\s*\.\s*)?(?:MutationObserver|ResizeObserver|IntersectionObserver|PerformanceObserver(?:Ctor)?)\s*\(/g; // П23OB234+П23PO234 все четыре вида
  for (let m = reObs.exec(masked); m; m = reObs.exec(masked)) {
    let i = m.index + m[0].length;
    while (i < masked.length && /\s/.test(masked[i])) i++;
    let cbBody = null;
    let cbName = null;
    const rest = masked.slice(i);
    let mm =
      /^(?:async\s*)?(?:function\s*(?:[A-Za-z_$][\w$]*)?\s*\([^)]*\)|(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)\s*\{/.exec(
        rest,
      );
    if (mm) {
      const open = i + mm[0].length - 1;
      const close = matchBrace(masked, open);
      cbBody = masked.slice(open + 1, close);
    } else if (/^([A-Za-z_$][\w$]*)\s*[,)]/.test(rest)) {
      cbName = /^([A-Za-z_$][\w$]*)\s*[,)]/.exec(rest)[1];
    } else if (/^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(rest)) {
      mm = /^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.exec(rest);
      // expression body
      let j = i + mm[0].length;
      let depth = 0;
      const start = j;
      while (j < masked.length) {
        const c = masked[j];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') {
          if (depth === 0) break;
          depth--;
        } else if (c === ',' && depth === 0) break;
        j++;
      }
      cbBody = masked.slice(start, j);
    }
    observers.push({ index: m.index, cbName });
    // BFS over reachable same-file functions
    const queue = [];
    const seen = new Set();
    if (cbBody !== null) {
      for (const v of scanBodyWrites(label + ' <observer-callback>', cbBody)) {
        violations.push({ ...v, line: lineOf(src, m.index) });
      }
      for (const name of collectCalls(maskNestedHandlers(cbBody))) queue.push({ name, depth: 1 });
    }
    if (cbName) queue.push({ name: cbName, depth: 0 });
    while (queue.length) {
      const { name, depth } = queue.shift();
      if (seen.has(name) || depth > 5) continue;
      seen.add(name);
      const bodies = fns.get(name);
      if (!bodies) continue;
      for (const b of bodies) {
        for (const v of scanBodyWrites(label + ' ' + name + '()', b.body)) {
          violations.push({ ...v, line: lineOf(src, b.start + v.offset) });
        }
        for (const next of collectCalls(maskNestedHandlers(b.body))) {
          if (!seen.has(next)) queue.push({ name: next, depth: depth + 1 });
        }
      }
    }
  }
  const disconnects = (masked.match(/\.disconnect\s*\(/g) || []).length;
  return { observers: observers.length, disconnects, violations };
}
function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

test('MO-gate synthetic RED: безусловные записи в колбэке и достижимых функциях', () => {
  const red = {
    direct:
      "const o = new MutationObserver(() => { el.textContent = 'x'; });" +
      'o.observe(document.body, { childList: true, subtree: true });',
    // Паттерн section-a4-ui addButton до исправления.
    called:
      'function addButton(p, id, label) { var e = document.getElementById(id);' +
      ' if (e) { e.textContent = label; return; }' +
      " var b = document.createElement('button'); b.id = id; p.appendChild(b); }" +
      "function inject() { addButton(document.body, 'x', 'X'); }" +
      'const o = new MutationObserver(() => { Promise.resolve().then(() => inject()); });',
    innerHtml:
      "function render() { box.innerHTML = '<p>hi</p>'; }" +
      'const o = new MutationObserver(() => render());',
    appendNoLookup:
      "function inject() { var b = document.createElement('button');" +
      ' document.body.appendChild(b); }' +
      'const o = new MutationObserver(() => inject());',
    attrAndClass:
      "function f() { el.setAttribute('aria-label', 'x'); el.className = 'btn'; }" +
      'const o = new MutationObserver(() => f());',
    classToggle:
      "function f() { btn.classList.toggle('on', true); }" +
      'const o = new MutationObserver(() => f());',
  };
  red.resizeUnconditional = "const o = new ResizeObserver(() => { app.style.height = '100px'; });";
  red.intersectionUnconditional =
    "const o = new IntersectionObserver(() => { card.classList.add('on'); });";
  for (const [name, src] of Object.entries(red)) {
    const r = scanSource(src, name);
    assert.equal(r.observers, 1, name + ': observer найден');
    assert.ok(r.violations.length >= 1, name + ': гейт красный, нарушений=' + r.violations.length);
  }
});

test('MO-gate synthetic GREEN: запись при отличии, existence-вставка, обработчики', () => {
  const green = {
    guarded:
      'function addButton(p, id, label) { var e = document.getElementById(id);' +
      ' if (e) { if (e.textContent !== label) e.textContent = label;' +
      " if (e.className !== 'btn') e.className = 'btn'; return; }" +
      " var b = document.createElement('button'); b.id = id; b.textContent = label;" +
      ' p.appendChild(b); }' +
      "const o = new MutationObserver(() => addButton(document.body, 'x', 'X'));",
    blockGuard:
      "function f() { if (el.textContent !== 'x') { el.textContent = 'x'; } }" +
      'const o = new MutationObserver(() => f());',
    handlerMasked:
      "function inject() { var b = document.getElementById('x'); if (b) return;" +
      " var n = document.createElement('button');" +
      " n.onclick = () => { msg.textContent = 'hi'; }; document.body.appendChild(n); }" +
      'const o = new MutationObserver(() => inject());',
    earlyReturn:
      "function f() { if (el.textContent === 'x') return; el.textContent = 'x'; }" +
      'const o = new MutationObserver(() => f());',
    removeExistence:
      "function f() { var old = document.getElementById('x'); if (old) old.remove(); }" +
      'const o = new MutationObserver(() => f());',
    toggleGuarded:
      'function f() { var want = true;' +
      " if (btn.classList.contains('on') !== want) btn.classList.toggle('on', want); }" +
      'const o = new MutationObserver(() => f());',
  };
  for (const [name, src] of Object.entries(green)) {
    const r = scanSource(src, name);
    assert.equal(r.observers, 1, name + ': observer найден');
    assert.deepEqual(r.violations, [], name + ': гейт зелёный');
  }
});

// Прод-дерево exe рекурсивно, как catch-ratchet: не прод — node_modules,
// tools (гейты/тесты, включая синтетику выше), tests, assets, docs.
function prodFiles() {
  // П22УП232: служебные каталоги поименно — песочница мутаций не прод.
  const skipDirs = new Set([
    'node_modules',
    'tools',
    'tests',
    'assets',
    'docs',
    'docs-stream8',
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
  ]);
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) walk(path.join(dir, e.name), r);
      } else if (/\.(js|cjs|mjs|html)$/.test(e.name)) {
        files.push(r);
      }
    }
  };
  walk(path.join(__dirname, '..'), '');
  return files.sort();
}

test('MO-gate exe: в прод-дереве нет безусловных DOM-записей в observer-колбэках', () => {
  const root = path.join(__dirname, '..');
  const problems = [];
  let observers = 0;
  for (const file of prodFiles()) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (!/(?:Mutation|Resize|Intersection|Performance)Observer/.test(src)) continue; // П23PO234
    const r = scanSource(src, file);
    observers += r.observers;
    // П23OB234: оконные ResizeObserver виджета поименно разрешены без
    // disconnect (живут весь срок окна), остальные обязаны отключаться.
    const windowLifetime = ['renderer/index.html', 'web-blitz.js'].includes(file);
    // П23PO234: disconnect на каждый наблюдатель; оконное исключение —
    // ровно один наблюдатель на срок окна, не весь файл.
    const exempt = windowLifetime ? 1 : 0;
    if (r.observers > exempt && r.disconnects < r.observers - exempt) {
      problems.push(
        file +
          ': наблюдателей ' +
          r.observers +
          ', disconnect ' +
          r.disconnects +
          ' — отключение не на каждый',
      );
    }
    for (const v of r.violations) {
      problems.push(
        file +
          ':' +
          v.line +
          ' ' +
          v.label +
          ' [' +
          v.kind +
          '] ' +
          v.snippet +
          ' — запись только при отличии (if (x !== y) x = y)',
      );
    }
  }
  assert.ok(observers >= 1, 'гейт не пустой: observer в прод-дереве найден (section-a4-ui)');
  assert.deepEqual(problems, [], 'MO-gate нарушен:\n' + problems.join('\n'));
});
