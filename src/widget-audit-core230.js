// widget-audit-core230.js — П28NU28-NU07: детекторы-гейты виджета
// смотрят живой код, а не мёртвый текст. Раньше вырезались только
// комментарии (П25CE-OT01): все маркеры drag/настроек/раскладки внутри
// JS-строк давали пустой список проблем при отсутствии живого кода —
// false-green класс owner escapes перетаскивания и настроек.
// Здесь: комментарии + строковые литералы JS (в HTML — только внутри
// <script>, CSS в <style> и разметка вне скриптов живые). Сохраняются
// только строки-идентификаторы (канал IPC, событие, id, ключ i18n:
// 'widget-manual-drag-start', 'pointermove', 'wGear',
// 'tray.widgetSettings') и список зон hitSel — это живые якоря, а не
// текст с CSS/разметкой/кодом внутри строки.
'use strict';

function skipQuoted(code, i) {
  const q = code[i];
  let j = i + 1;
  while (j < code.length) {
    const c = code[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === q) return j + 1;
    if (c === '\n') return j;
    j += 1;
  }
  return j;
}

function skipRegex(code, i) {
  let j = i + 1;
  let inClass = false;
  while (j < code.length) {
    const c = code[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '\n') return -1;
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      j += 1;
      while (j < code.length && /[a-z]/i.test(code[j])) j += 1;
      return j;
    }
    j += 1;
  }
  return -1;
}

// Один проход сканером (ZCO01), а не regex-вырезание
// комментариев до строк: /* внутри строки/regex/шаблона и вложенные
// шаблоны в ${} съедали живой кусок main.js с обработчиками drag,
// детектор краснел на здоровом дереве. Комментарии, строки и regex
// различаются по позиции, как в настоящем JS.
const REGEX_AFTER_WORDS = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'instanceof',
  'yield',
  'await',
  'else',
  'do',
]);

function skipTemplate(code, i) {
  let j = i + 1;
  while (j < code.length) {
    const c = code[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '`') return j + 1;
    if (c === '$' && code[j + 1] === '{') {
      j = skipBraced(code, j + 2);
      continue;
    }
    j += 1;
  }
  return j;
}

function skipBraced(code, i) {
  let depth = 1;
  let j = i;
  let lastSig = '{';
  let lastWord = '';
  while (j < code.length && depth > 0) {
    const c = code[j];
    if (c === "'" || c === '"') {
      j = skipQuoted(code, j);
      lastSig = 'x';
      lastWord = '';
      continue;
    }
    if (c === '`') {
      j = skipTemplate(code, j);
      lastSig = 'x';
      lastWord = '';
      continue;
    }
    if (c === '/' && code[j + 1] === '/') {
      const nl = code.indexOf('\n', j);
      j = nl < 0 ? code.length : nl;
      continue;
    }
    if (c === '/' && code[j + 1] === '*') {
      const end = code.indexOf('*/', j + 2);
      j = end < 0 ? code.length : end + 2;
      continue;
    }
    if (c === '/' && regexAllowed(lastSig, lastWord)) {
      const end = skipRegex(code, j);
      if (end > j) {
        j = end;
        lastSig = 'x';
        lastWord = '';
        continue;
      }
    }
    if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    if (!/\s/.test(c)) {
      if (/[A-Za-z_$]/.test(c)) {
        lastWord += c;
        lastSig = 'w';
      } else if (/[\w$]/.test(c) && lastSig === 'w') {
        lastWord += c;
      } else if (/[0-9]/.test(c)) {
        lastSig = 'x';
        lastWord = '';
      } else {
        lastSig = c;
        lastWord = '';
      }
    }
    j += 1;
  }
  return j;
}

function regexAllowed(lastSig, lastWord) {
  if (!lastSig) return true;
  if (lastSig === 'w') return REGEX_AFTER_WORDS.has(lastWord);
  if (lastSig === 'x' || lastSig === ')' || lastSig === ']' || lastSig === '}') return false;
  return true;
}

function stripJsStrings(code) {
  const parts = [];
  let segStart = 0;
  let i = 0;
  let lastSig = '';
  let lastWord = '';
  const flush = (to, replacement) => {
    parts.push(code.slice(segStart, to), replacement);
  };
  while (i < code.length) {
    const ch = code[i];
    if (ch === '/' && code[i + 1] === '/') {
      flush(i, ' ');
      const nl = code.indexOf('\n', i);
      i = nl < 0 ? code.length : nl;
      segStart = i;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      flush(i, ' ');
      const end = code.indexOf('*/', i + 2);
      i = end < 0 ? code.length : end + 2;
      segStart = i;
      continue;
    }
    if (ch === '/' && regexAllowed(lastSig, lastWord)) {
      const end = skipRegex(code, i);
      if (end > i) {
        flush(i, ' /re/ ');
        i = end;
        segStart = i;
        lastSig = 'x';
        lastWord = '';
        continue;
      }
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = ch === '`' ? skipTemplate(code, i) : skipQuoted(code, i);
      const closed = end > i + 1 && code[end - 1] === ch;
      const content = code.slice(i + 1, closed ? end - 1 : end);
      const keep =
        /hitSel\s*=\s*$/.test(code.slice(Math.max(0, i - 80), i)) ||
        /^[A-Za-z][\w.-]{0,63}$/.test(content);
      flush(i, keep ? ch + content + ch : "''");
      i = end;
      segStart = i;
      lastSig = 'x';
      lastWord = '';
      continue;
    }
    if (!/\s/.test(ch)) {
      if (/[A-Za-z_$]/.test(ch)) {
        lastWord += ch;
        lastSig = 'w';
      } else if (/[\w$]/.test(ch) && lastSig === 'w') {
        lastWord += ch;
      } else if (/[0-9]/.test(ch)) {
        lastSig = 'x';
        lastWord = '';
      } else {
        lastSig = ch;
        lastWord = '';
      }
    } else if (lastSig === 'w') {
      // слово закончилось пробелом: lastWord нужен для return /re/
      lastSig = 'w';
    }
    i += 1;
  }
  parts.push(code.slice(segStart));
  return parts.join('');
}

// DH0206D17-ZLX07: мёртвые ветки — не живой код: якоря внутри
// if(false)/while(false)/if(0)/if(!true) (блок или один оператор) и
// else-ветка if(true) детектор не зеленеют. Сканер с учётом строк и
// шаблонов, живой else после if(false) сохраняется.
function stripDeadCode(code) {
  const skipWs = (i) => {
    while (i < code.length && /\s/.test(code[i])) i += 1;
    return i;
  };
  const matchParen = (i) => {
    let depth = 0;
    let j = i;
    while (j < code.length) {
      const c = code[j];
      if (c === "'" || c === '"') {
        j = skipQuoted(code, j);
        continue;
      }
      if (c === '`') {
        j = skipTemplate(code, j);
        continue;
      }
      if (c === '(') depth += 1;
      else if (c === ')') {
        depth -= 1;
        if (depth === 0) return j;
      }
      j += 1;
    }
    return -1;
  };
  const branchEnd = (i) => {
    let j = skipWs(i);
    if (code[j] === '{') return skipBraced(code, j + 1);
    const word = /^[A-Za-z_$][\w$]*/.exec(code.slice(j));
    if (word && (word[0] === 'if' || word[0] === 'while' || word[0] === 'for')) {
      const open = skipWs(j + word[0].length);
      if (code[open] === '(') {
        const close = matchParen(open);
        if (close > open) {
          let end = branchEnd(close + 1);
          const els = skipWs(end);
          if (/^else(?![\w$])/.test(code.slice(els))) end = branchEnd(els + 4);
          return end;
        }
      }
    }
    let depth = 0;
    while (j < code.length) {
      const c = code[j];
      if (c === "'" || c === '"') {
        j = skipQuoted(code, j);
        continue;
      }
      if (c === '`') {
        j = skipTemplate(code, j);
        continue;
      }
      if (c === '(' || c === '[' || c === '{') depth += 1;
      else if (c === ')' || c === ']' || c === '}') {
        if (depth === 0) return j;
        depth -= 1;
      } else if (c === ';' && depth === 0) return j + 1;
      j += 1;
    }
    return j;
  };
  const alwaysFalse = (cond) =>
    /^(?:false|0(?:\.0*)?|null|undefined|!true|!!false|''|""|false\|\|false|0\|\|false)$/.test(
      cond,
    );
  const alwaysTrue = (cond) => /^(?:true|1(?:\.0*)?|!false|!!true)$/.test(cond);
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === "'" || c === '"') {
      const end = skipQuoted(code, i);
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (c === '`') {
      const end = skipTemplate(code, i);
      out += code.slice(i, end);
      i = end;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(code.slice(i));
    if (word && (word[0] === 'if' || word[0] === 'while')) {
      const open = skipWs(i + word[0].length);
      if (code[open] === '(') {
        const close = matchParen(open);
        if (close > open) {
          const cond = code.slice(open + 1, close).replace(/\s+/g, '');
          if (alwaysFalse(cond)) {
            out += ' ';
            i = branchEnd(close + 1);
            continue;
          }
          if (word[0] === 'if' && alwaysTrue(cond)) {
            const end = branchEnd(close + 1);
            const els = skipWs(end);
            if (/^else(?![\w$])/.test(code.slice(els))) {
              out += code.slice(i, end) + ' ';
              i = branchEnd(els + 4);
              continue;
            }
          }
        }
      }
    }
    out += c;
    i += 1;
  }
  return out;
}

function stripLiveCode(src, isHtml) {
  const text = typeof src === 'string' ? src : '';
  if (!isHtml) return stripDeadCode(stripJsStrings(text));
  // В HTML живой JS — только внутри <script>; вне его разметка и CSS
  // живые, вырезаются лишь HTML- и CSS-комментарии, а не // в URL.
  return stripDeadCode(
    text
      .replace(/<[!]--[\s\S]*?-->/g, ' ')
      .replace(
        /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
        (_m, open, inner, close) => open + stripJsStrings(inner) + close,
      )
      .replace(/\/\*[\s\S]*?\*\//g, ' '),
  ); // DH0206D17-ZLX07 мёртвые ветки и вне <script>-фикстур
}

/* DH1806D16-ZGE04: каскад CSS для детекторов — позднее правило той же
   специфичности и !important перекрывают ранний резерв, наличие
   правила само по себе живой эффект не доказывает. */
function cssSpecificity(sel) {
  const ids = (sel.match(/#[\w-]+/g) || []).length;
  const classes =
    (sel.match(/\.[\w-]+/g) || []).length +
    (sel.match(/\[[^\]]*\]/g) || []).length +
    (sel.match(/:(?!:)[a-z-]+/gi) || []).filter((p) => !/^:(not|is|has|where)$/i.test(p)).length;
  const elems =
    (
      sel
        .replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[a-z-]+(\([^)]*\))?/gi, ' ')
        .match(/[a-z][\w-]*/gi) || []
    ).length + (sel.match(/::[a-z-]+/gi) || []).length;
  return [ids, classes, elems];
}
function cssDeclValue(decls, prop) {
  let found = null;
  for (const part of String(decls).split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const name = part.slice(0, i).trim().toLowerCase();
    let value = part
      .slice(i + 1)
      .trim()
      .toLowerCase();
    const important = /!important\s*$/.test(value);
    if (important) value = value.replace(/!important\s*$/, '').trim();
    let v = null;
    if (name === prop) v = value;
    else if (prop === 'padding-bottom' && name === 'padding') {
      const bits = value.split(/\s+/).filter(Boolean);
      v = bits.length >= 3 ? bits[2] : bits[0] || null;
    } else if (prop === 'overflow-y' && name === 'overflow') {
      const bits = value.split(/\s+/).filter(Boolean);
      v = bits.length >= 2 ? bits[1] : bits[0] || null;
    }
    if (v != null) found = { value: v.replace(/\s+/g, ''), important };
  }
  return found;
}
function stripConditionalCss(css) {
  /* DH2106D16-ZIP01 условные @media/@supports/@container и @keyframes не безусловный каскад */
  const src = String(css || '');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const m = /^@(media|supports|container|keyframes|-webkit-keyframes)\b/i.exec(src.slice(i));
    if (src[i] === '@' && m) {
      let j = i + m[0].length;
      let quote = '';
      while (j < src.length && src[j] !== '{' && src[j] !== ';') {
        if (quote) {
          if (src[j] === '\\') j += 1;
          else if (src[j] === quote) quote = '';
        } else if (src[j] === '"' || src[j] === "'") quote = src[j];
        j += 1;
      }
      if (src[j] === ';') {
        i = j + 1;
        continue;
      }
      let depth = 0;
      quote = '';
      while (j < src.length) {
        const c = src[j];
        if (quote) {
          if (c === '\\') j += 1;
          else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '{') depth += 1;
        else if (c === '}') {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            break;
          }
        }
        j += 1;
      }
      out += ' ';
      i = j;
      continue;
    }
    out += src[i];
    i += 1;
  }
  return out;
}
function cssEffectiveDecl(liveHtml, target, prop, exactOnly) {
  const text = typeof liveHtml === 'string' ? liveHtml : '';
  const styles = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  const css = stripConditionalCss(styles.length ? styles.join('\n') : text); /* DH2106D16-ZIP01 */
  let winner = null;
  let order = 0;
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    order += 1;
    const decl = cssDeclValue(rule[2], prop);
    if (!decl) continue;
    const sels = [];
    let depth = 0;
    let cur = '';
    for (const ch of rule[1]) {
      if (ch === '(' || ch === '[') depth += 1;
      else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        sels.push(cur);
        cur = '';
      } else cur += ch;
    }
    sels.push(cur);
    for (const rawSel of sels) {
      const sel = rawSel.trim().replace(/\s+/g, ' ');
      if (!sel || sel.startsWith('@')) continue;
      const selPositive = sel.replace(
        /:not\([^)]*\)/gi,
        '',
      ); /* DH1806D16-ZGE04 :not(.widget-settings) — наоборот, здоровый режим */
      if (
        !exactOnly &&
        (/\.w-docked(?![\w-])/.test(selPositive) || /\.widget-settings(?![\w-])/.test(selPositive))
      )
        continue; /* DH1806D16-ZGE04 док и превью настроек — отдельные режимы без резерва */
      let hit;
      if (exactOnly) hit = sel === target;
      else {
        const last =
          sel
            .split(/\s*[>+~]\s*|\s+/)
            .filter(Boolean)
            .pop() || '';
        const esc = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        hit = !last.includes('::') && new RegExp('(^|[.#:\\[])' + esc + '(?![\\w-])').test(last);
      }
      if (!hit) continue;
      const spec = cssSpecificity(sel);
      const cand = { value: decl.value, important: decl.important, spec, order };
      if (!winner) {
        winner = cand;
        continue;
      }
      if (cand.important !== winner.important) {
        if (cand.important) winner = cand;
        continue;
      }
      let cmp = 0;
      for (let k = 0; k < 3; k += 1) {
        if (cand.spec[k] !== winner.spec[k]) {
          cmp = cand.spec[k] - winner.spec[k];
          break;
        }
      }
      if (cmp > 0 || (cmp === 0 && cand.order >= winner.order)) winner = cand;
    }
  }
  return winner ? winner.value : null;
}

module.exports = {
  stripLiveCode,
  stripJsStrings,
  stripDeadCode,
  cssEffectiveDecl,
  stripConditionalCss,
}; /* DH0206D17-ZLX07 */ /* DH2106D16-ZIP01 */ /* DH1806D16-ZGE04 */
