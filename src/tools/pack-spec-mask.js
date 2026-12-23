// pack-spec-mask.js — маскирование комментариев/строк/регулярок перед
// поиском спецификаторов модулей (HE03-230, вынесено из
// pack-completeness.js ради лимита строк). Инструмент сборки, в
// поставку не едет (tools/ вне build.files).

// HE03-230: require в комментарии/строке/регулярке — не спецификатор.
// Маскируем комментарии и содержимое строк, КРОМЕ строк-спецификаторов
// (аргумент require/import/from/path.join(__dirname,...), конкатенация
// литералов): иначе require несуществующего модуля в комментарии
// давал ложный красный, а
// настоящий require терялся бы при полном маскировании строк.
//
// CW/EE-hang-230: keepString раньше на КАЖДУЮ строку строил окно
// look-back 8192 символа (slice+join) и гонял по нему 5 regex +
// lastIndexOf: на main.js (1,6 МБ, десятки тысяч строк) одна маска
// стоила секунды CPU, а pack-completeness маскировал каждый файл
// трижды — proof CW/EE висели >90 с без единого PASS. Семантика та
// же (окно 8192, HS07/HS09), но проверки — обратные сканы от конца
// окна по массиву out без построения строки; полное окно строится
// только в редкой ветке import/export ... from.
function isWs(c) {
  return (
    c === ' ' ||
    c === '\n' ||
    c === '\t' ||
    c === '\r' ||
    c === '\v' ||
    c === '\f' ||
    c === '\u00a0' ||
    c === '\ufeff' ||
    (c > '\u1680' && /\s/.test(c))
  );
}
function isWord(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
}

function maskNonSpec(src) {
  const out = src.split('');
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  // Позиции path.join(/path.resolve( в исходнике: кандидат для
  // HS09-проверки ищется бинарно, а не lastIndexOf по окну на строку.
  const joinCalls = [];
  // П29OR29-OR07: alias/posix/win32 join — тот же вызов: ищем '.join('.
  for (const lit of ['path.join(', 'path.resolve(', '.join(', '.resolve(', 'join(', 'resolve(']) {
    let at = src.indexOf(lit);
    while (at !== -1) {
      joinCalls.push([at, lit.length]);
      at = src.indexOf(lit, at + 1);
    }
  }
  joinCalls.sort((a, b) => a[0] - b[0]);
  // Кэш баланса скобок по вызову: сканирование продлевается от
  // прошлого запроса, суммарно O(n) на файл, а не O(окно) на строку.
  // Маскирование идёт строго слева направо, поэтому уже просканированная
  // часть out больше не меняется.
  const joinState = new Map();
  let lastKeptEnd = -1;
  const keepString = (start) => {
    // HS07/HS09: длинный комментарий в require(/*...*/ 'x') и длинный
    // import-clause не должны выпадать из окна look-back.
    // ПLT8-230: окно 8192 теряло спецификатор за комментарием длиннее
    // окна. Обратные сканы идут по значимым токенам (комментарии уже
    // замаскированы в пробелы), поэтому look-back не ограничен;
    // полное окно строится только в ветке from и там ограничено.
    const winStart = 0;
    const skipWsBack = (p) => {
      while (p >= winStart && isWs(out[p])) p--;
      return p;
    };
    // Идентификатор, заканчивающийся на p (только \w: '$require' и
    // 'érequire' для исходных regex — тот же require подстрокой).
    const identAt = (p) => {
      if (p < winStart || !isWord(out[p])) return null;
      let s = p;
      while (s - 1 >= winStart && isWord(out[s - 1])) s--;
      return { word: out.slice(s, p + 1).join(''), start: s };
    };
    // П29OR29-OR07: `${__dirname}/x.js` — ссылка на поставляемый файл.
    if (src.startsWith('`$' + '{__dirname}', start)) return true;
    const p = skipWsBack(start - 1);
    if (p >= winStart) {
      // DH1519-JD02: строка-присвоение и аргумент любого вызова могут
      // быть спецификатором через переменную/createRequire.
      if (out[p] === '=' || out[p] === '(') return true;
      // require/lazyRequire/import [?.] ( \s*$
      if (out[p] === '(') {
        let q = skipWsBack(p - 1);
        // LH01: require(('./x'+'.js')) — лишние скобки не прячут спецификатор.
        while (out[q] === '(') q = skipWsBack(q - 1);
        if (out[q] === '.' && q - 1 >= winStart && out[q - 1] === '?') q = skipWsBack(q - 2);
        const id = identAt(q);
        if (id) {
          if (
            id.word.endsWith('require') ||
            id.word.endsWith('lazyRequire') ||
            id.word.endsWith('import')
          )
            return true;
          if (id.word === 'resolve') {
            const dot = skipWsBack(id.start - 1);
            if (out[dot] === '.') {
              const owner = identAt(skipWsBack(dot - 1));
              if (owner?.word.endsWith('require')) return true;
            }
          }
        }
      }
      // __dirname \s* + \s*$
      if (out[p] === '+') {
        const id = identAt(skipWsBack(p - 1));
        if (id?.word.endsWith('__dirname')) return true;
      }
      const tail = identAt(p);
      if (tail) {
        // (?:^|[\s;{])(?:import|export)\s+$
        if ((tail.word === 'import' || tail.word === 'export') && p < start - 1) {
          const beforeCh = tail.start - 1;
          if (
            tail.start === winStart ||
            isWs(out[beforeCh]) ||
            out[beforeCh] === ';' ||
            out[beforeCh] === '{'
          )
            return true;
        }
        // import/export ... from \s+$ и \bfrom\s*$ при import/export
        // в окне: редкая ветка — исходные regex по полному окну.
        if (tail.word === 'from') {
          const before = out.slice(Math.max(0, start - 65536), start).join('');
          if (
            /(?:^|[\s;{])(?:import|export)[ \t]+(?:[^'";\s][^'";]*?[ \t]+from[ \t]+)?$/.test(before)
          )
            return true;
          if (/\bfrom\s*$/.test(before) && /\b(?:import|export)\b/.test(before)) return true;
        }
      }
      // HS09: внутри незакрытого path.join/resolve(__dirname, ...)
      // (последний такой вызов в окне; замаскированный в комментарии/
      // строке вызов не считается, как и в исходном lastIndexOf).
      let lo = 0;
      let hi = joinCalls.length - 1;
      let cand = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (joinCalls[mid][0] < start) {
          cand = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      for (let ci = cand; ci >= 0 && joinCalls[ci][0] >= winStart; ci--) {
        const [occ, litLen] = joinCalls[ci];
        let intact = true;
        for (let k = 0; k < litLen; k++) {
          if (out[occ + k] !== src[occ + k]) {
            intact = false;
            break;
          }
        }
        if (!intact) continue;
        let st = joinState.get(occ);
        if (!st) {
          st = { scannedTo: occ, depth: 0, closed: false, hasDir: false };
          joinState.set(occ, st);
        }
        if (!st.closed && st.scannedTo < start) {
          if (!st.hasDir) {
            const seg = out.slice(Math.max(occ, st.scannedTo - 8), start).join('');
            if (seg.includes('__dirname')) st.hasDir = true;
          }
          for (let k = st.scannedTo; k < start; k++) {
            if (out[k] === '(') st.depth++;
            else if (out[k] === ')') {
              st.depth--;
              if (st.depth === 0) {
                st.closed = true;
                st.scannedTo = k + 1;
                break;
              }
            }
          }
          if (!st.closed) st.scannedTo = start;
        }
        if (!st.closed && st.depth >= 1 && st.hasDir) return true;
        break; // исходная семантика: только последний вызов в окне
      }
    }
    // Конкатенация литералов спецификатора: './a' + '.js'.
    if (lastKeptEnd >= 0 && lastKeptEnd <= start) {
      let plus = false;
      let concat = true;
      for (let k = lastKeptEnd; k < start; k++) {
        // ПLT8-230: по out (комментарий между литералами замаскирован).
        const c = out[k];
        if (c === '+') plus = true;
        else if (!isWs(c)) {
          concat = false;
          break;
        }
      }
      if (concat && plus) return true;
    }
    return false;
  };
  let i = 0;
  let prevSig = '';
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1] || '';
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i);
      blank(i, end === -1 ? src.length : end);
      i = end === -1 ? src.length : end;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === c) break;
        if (c !== '`' && src[j] === '\n') break;
        // Шаблон с подстановкой: ${...} внутри — код, кавычки там свои.
        if (c === '`' && src[j] === '$' && src[j + 1] === '{') {
          let depth = 1;
          j += 2;
          while (j < src.length && depth > 0) {
            if (src[j] === '{') depth++;
            else if (src[j] === '}') depth--;
            j++;
          }
          continue;
        }
        j++;
      }
      const end = Math.min(j + 1, src.length);
      if (keepString(i)) lastKeptEnd = end;
      else blank(i + 1, Math.min(j, src.length));
      prevSig = c;
      i = end;
      continue;
    }
    if (c === '/' && (prevSig === '' || '(=:[,!&|?{};+-*%<>^~'.includes(prevSig))) {
      // Регулярный литерал: содержимое не код (кавычки/require внутри).
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) {
          ok = true;
          break;
        }
        j++;
      }
      if (ok) {
        blank(i + 1, j);
        prevSig = '/';
        i = j + 1;
        continue;
      }
    }
    // HS08: постфиксный ++/-- — значение, '/' после него деление, не regex.
    if ((c === '+' && n === '+') || (c === '-' && n === '-')) {
      prevSig =
        isWord(prevSig) || prevSig === '$' || prevSig === ']' || prevSig === ')' ? ')' : '+';
      i += 2;
      continue;
    }
    if (!isWs(c)) prevSig = c;
    i++;
  }
  return out.join('');
}

// П29OR29-OR06/OR07: общие помощники экстракторов (декодирование
// литерала, топ-сплит, alias path, __dirname-выражения всех форм).
function decodeLit(raw) {
  return raw.replace(/\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (_m, e) => {
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e[0] === 'u') {
      const cpL = parseInt(e.replace(/[u{}]/g, ''), 16);
      return cpL <= 0x10ffff && !(cpL >= 0xd800 && cpL <= 0xdfff)
        ? String.fromCodePoint(cpL)
        : '\uFFFD';
    } /* П23EC232 */
    return { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e;
  });
}
function splitTop(expr, sep) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      cur += c;
      if (c === '\\') cur += expr[++i] || '';
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if (c === sep && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}
function stripParens(expr) {
  let e = expr.trim();
  while (e.startsWith('(') && e.endsWith(')')) {
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < e.length; i++) {
      if (e[i] === '(') depth++;
      else if (e[i] === ')') depth--;
      if (depth === 0 && i < e.length - 1) wraps = false;
    }
    if (!wraps || depth !== 0) break;
    e = e.slice(1, -1).trim();
  }
  return e;
}
// Литерал/конкатенация литералов/шаблон без подстановок -> строка|null.
function evalLiteralExpr(expr) {
  const parts = splitTop(stripParens(expr), '+').map((x) => stripParens(x));
  let out = '';
  for (const part of parts) {
    const lit =
      /^'((?:[^'\\]|\\.)*)'$/.exec(part) ||
      /^"((?:[^"\\]|\\.)*)"$/.exec(part) ||
      /^`([^`$]*)`$/.exec(part);
    if (!lit) return null;
    out += decodeLit(lit[1]);
  }
  return parts.length ? out : null;
}
// Alias модуля path: const p=require('node:path'), import p from 'path',
// const p=path; деструктуризация {join, resolve: r} — голые функции.
function pathAliases(src) {
  const mods = new Set(['path']);
  const fns = new Set();
  for (const m of src.matchAll(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:require\(\s*['"](?:node:)?path['"]\s*\)|path(?![\w$]))/g,
  ))
    mods.add(m[1]);
  for (const m of src.matchAll(/\bimport\s+([A-Za-z_$][\w$]*)\s+from\s+['"](?:node:)?path['"]/g))
    mods.add(m[1]);
  for (const m of src.matchAll(
    /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:require\(\s*['"](?:node:)?path['"]\s*\)|path(?![\w$]))/g,
  ))
    for (const part of m[1].split(',')) {
      const kv = part.trim().match(/^(?:join|resolve)(?:\s*:\s*([A-Za-z_$][\w$]*))?$/);
      if (kv) fns.add(kv[1] || part.trim());
    }
  return { mods, fns };
}
const escRe = (v) => v.replace(/[$.*+?^()|[\]{}\\]/g, '\\$&');
// __dirname-выражение любой формы -> относительный путь|null:
// (path|alias)(.posix|.win32)?.(join|resolve)(__dirname, 'a'+'b', `c`),
// голый join(__dirname,...), __dirname+'/x', `${__dirname}/x`.
function dirnameExprRel(expr, aliases) {
  const e = stripParens(expr);
  const modAlt = [...aliases.mods].map(escRe).join('|');
  const fnAlt = [...aliases.fns].map(escRe).join('|');
  /* DH1829D16-ZGO06: require('path'|'node:path').join/resolve(__dirname,...)
     — та же ссылка на поставляемый файл, что path.join. */
  const reqPathAlt = String.raw`\(?\s*require\s*\(\s*['"](?:node:)?path['"]\s*\)\s*\)?`;
  const joinRe = new RegExp(
    '^(?:(?:' +
      modAlt +
      '|' +
      reqPathAlt +
      ')(?:\\s*\\.\\s*(?:posix|win32))?\\s*\\.\\s*(?:join|resolve)' +
      (fnAlt ? '|' + fnAlt : '') +
      ')\\s*\\(\\s*__dirname\\s*,([\\s\\S]*)\\)$',
  );
  const jm = e.match(joinRe);
  if (jm) {
    const segs = [];
    for (const arg of splitTop(jm[1], ',')) {
      const v = evalLiteralExpr(arg);
      if (v == null) return null;
      segs.push(v);
    }
    return segs.join('/');
  }
  const cat = e.match(/^__dirname\s*\+([\s\S]*)$/);
  if (cat) {
    const v = evalLiteralExpr(cat[1]);
    return v == null ? null : v.replace(/^\//, '');
  }
  const tpl = e.match(/^`\$\{__dirname\}([^`]*)`$/);
  if (tpl) return tpl[1].replace(/^\//, '');
  return null;
}

function extractModuleSpecs(src) {
  const out = [];
  // LH01/LH02/LH03: сбалансированный скан вызова (require(('./x'+'.js')),
  // require.resolve('./x.js',{paths:[]}) — первый аргумент), декодирование
  // escape-форм спецификатора ('./a\x2ejs' == './a.js').
  // DH1519-JD02: const name = './x.js'; require(name) и
  // const req = createRequire(...); req('./x.js') — те же спецификаторы.
  // П29OR29-OR06: объявления с позициями, не глобальный last-wins:
  // одноимённые const в разных функциях не прячут отсутствующий модуль;
  // значение — литерал/конкатенация/шаблон/цепочка идентификаторов.
  const LIT =
    String.raw`(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|` +
    '`[^`]*`' +
    String.raw`|[A-Za-z_$][\w$]*)`;
  const declRe = new RegExp(
    String.raw`(?:\b(?:const|let|var)\s+|(?<![\w$.]))([A-Za-z_$][\w$]*)\s*=(?![=>])\s*(\(?\s*` +
      LIT +
      String.raw`(?:\s*\+\s*` +
      LIT +
      String.raw`)*\s*\)?)`,
    'g',
  );
  const decls = new Map();
  for (const cm of src.matchAll(declRe)) {
    if (!decls.has(cm[1])) decls.set(cm[1], []);
    decls.get(cm[1]).push({ pos: cm.index, expr: cm[2] });
  }
  const aliases = pathAliases(src);
  const resolveIdent = (name, atPos, depth) => {
    const list = decls.get(name);
    if (!list || depth > 8) return null;
    let best = null;
    for (const d of list) if (d.pos < atPos && (!best || d.pos > best.pos)) best = d;
    if (!best) best = list[0]; // замыкание выше объявления по тексту
    return evalStringExpr(best.expr, best.pos, depth + 1);
  };
  const evalStringExpr = (expr, atPos, depth) => {
    const lit = evalLiteralExpr(expr);
    if (lit != null) return lit;
    const parts = splitTop(stripParens(expr), '+').map((x) => stripParens(x));
    let out = '';
    for (const part of parts) {
      const v = evalLiteralExpr(part);
      if (v != null) {
        out += v;
        continue;
      }
      if (/^[A-Za-z_$][\w$]*$/.test(part)) {
        const r = resolveIdent(part, atPos, depth);
        if (r == null) return null;
        out += r;
        continue;
      }
      const tpl = part.match(/^`([^`]*)`$/);
      if (tpl && !tpl[1].includes('$' + '{__dirname}')) {
        let bad = false;
        const filled = tpl[1].replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (_a, id) => {
          const r = resolveIdent(id, atPos, depth);
          if (r == null) bad = true;
          return r || '';
        });
        if (bad || filled.includes('${')) return null;
        out += decodeLit(filled);
        continue;
      }
      return null;
    }
    return parts.length ? out : null;
  };
  const createRequireVars = new Set();
  for (const cm of src.matchAll(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=[^;]*\bcreateRequire\s*\(/g,
  ))
    createRequireVars.add(cm[1]);
  if (/\bcreateRequire\s*\(/.test(src) && createRequireVars.size === 0)
    out.push('\u0000dynamic:createRequire');
  /* DH1829D16-ZGO05: алиасы require — присваивание (const r = require,
     r = module.require, параметр по умолчанию), деструктуризация
     {resolve: r} = require и цепочки алиасов: вызовы алиаса — те же
     спецификаторы, что прямой require (класс 2.2.6). */
  const requireAliases = new Set();
  const aliasSpans = [];
  for (const cm of src.matchAll(
    /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=(?![=>])\s*\(?\s*(?:module\s*\.\s*)?require(?:\s*\.\s*resolve)?\s*\)?\s*(?=[;,)\]])/g,
  )) {
    if (cm[1] !== 'require') requireAliases.add(cm[1]);
    aliasSpans.push([cm.index, cm.index + cm[0].length]);
  }
  for (const cm of src.matchAll(
    /\{([^}]*)\}\s*=\s*\(?\s*(?:module\s*\.\s*)?require\s*\)?\s*(?=[;,)\]])/g,
  )) {
    for (const part of cm[1].split(',')) {
      const kv = part.trim().match(/^resolve(?:\s*:\s*([A-Za-z_$][\w$]*))?$/);
      if (kv) requireAliases.add(kv[1] || 'resolve');
    }
    aliasSpans.push([cm.index, cm.index + cm[0].length]);
  }
  for (let round = 0; round < 4; round++) {
    for (const cm of src.matchAll(
      /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=(?![=>])\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*(?=[;,)\]])/g,
    )) {
      if (requireAliases.has(cm[2]) && cm[1] !== 'require') requireAliases.add(cm[1]);
    }
  }
  /* DH1829D16-ZGO05: require, переданный значением непрозрачно
     (аргумент, возврат, свойство), — fail-closed dynamic, а не
     молча невидимый модуль. typeof require и require.main/cache/
     extensions — не загрузка модуля. */
  for (const cm of src.matchAll(/\brequire\b/g)) {
    const at = cm.index;
    if (aliasSpans.some(([a, b]) => at >= a && at < b)) continue;
    const before = src.slice(Math.max(0, at - 24), at);
    const after = src.slice(at + 7, at + 40);
    if (/typeof\s*$/.test(before)) continue;
    if (/\.\s*$/.test(before) && !/module\s*\.\s*$/.test(before)) continue;
    if (/^\s*(?:\?\.)?\s*\(/.test(after)) continue;
    if (/^\s*\.\s*(?:resolve\s*(?:\?\.)?\s*\(|main\b|cache\b|extensions\b)/.test(after)) continue;
    if (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) continue;
    out.push('\u0000dynamic:require-alias');
    break;
  }
  const extraCalls = [...createRequireVars, ...requireAliases]
    .map((v) => v.replace(/[$]/g, '\\$'))
    .join('|');
  const callRe = new RegExp(
    '\\b(?:require(?:\\s*\\.\\s*resolve)?|lazyRequire|import' +
      (extraCalls ? '|' + extraCalls : '') +
      ')\\s*(?:\\?\\.)?\\s*\\(',
    'g',
  );
  let m;
  for (m = callRe.exec(src); m !== null; m = callRe.exec(src)) {
    let i = callRe.lastIndex;
    let depth = 1;
    let quote = null;
    const argStart = i;
    while (i < src.length && depth > 0) {
      const c = src[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    const expr = stripParens(splitTop(src.slice(argStart, i - 1), ',')[0] || '');
    const evaluated = evalStringExpr(expr, m.index, 0);
    if (evaluated != null) {
      out.push(evaluated);
      continue;
    }
    // П29OR29-OR07: require(alias.join(__dirname,...)/__dirname+'/x'/
    // `${__dirname}/x`) — статический спецификатор, не dynamic.
    const dirRel = dirnameExprRel(expr, aliases);
    if (dirRel != null) {
      out.push('./' + dirRel.replace(/^\.\//, ''));
      continue;
    }
    // Механизм lazyRequire(modulePath): вызывающие — литералы выше.
    if (expr === 'modulePath' && /function\s+lazyRequire\s*\(\s*modulePath\s*\)/.test(src))
      continue;
    const prefix = /['"`](\.{1,2}\/[^'"`$]*)/.exec(expr);
    if (prefix) out.push(decodeLit(prefix[1]) + '\u0000dynamic');
    else out.push('\u0000dynamic:' + expr.slice(0, 60)); // DH1519-JD02 нестатический require
  }
  // CW25-230 + П29OR29-OR07: require(__dirname-формы) разрешает цикл
  // выше; статический import/export ... from — здесь.
  for (const m of src.matchAll(
    /^[ \t]*(?:import|export)[ \t]+(?:[^'";\s][^'";]*?[ \t]+from[ \t]+)?['"]([^'"]+)['"]/gm,
  )) {
    out.push(m[1]);
  }
  return out;
}
function extractJoinDirnameLiterals(src) {
  // HE03: src уже замаскирован в maskedFile.
  // П29OR29-OR07: все формы ссылки на поставляемый файл, не только
  // path.join(__dirname,'...'): alias/posix/win32, template-аргумент,
  // конкатенация аргумента, голый join из деструктуризации,
  // __dirname+'/x', `${__dirname}/x`, new URL('./x', import.meta.url).
  const out = [];
  const aliases = pathAliases(src);
  const push = (rel) => {
    if (rel && !rel.includes('\u0000')) out.push(rel.replace(/^\.\//, ''));
  };
  const modAlt = [...aliases.mods].map(escRe).join('|');
  const fnAlt = [...aliases.fns].map(escRe).join('|');
  const callRe = new RegExp(
    String.raw`\b(?:(?:` +
      modAlt +
      String.raw`|\(?\s*require\s*\(\s*['"](?:node:)?path['"]\s*\)\s*\)?)(?:\s*\.\s*(?:posix|win32))?\s*\.\s*(?:join|resolve)` /* DH1829D16-ZGO06 */ +
      (fnAlt ? '|' + fnAlt : '') +
      String.raw`)\s*\(\s*__dirname\s*,`,
    'g',
  );
  let m;
  for (m = callRe.exec(src); m !== null; m = callRe.exec(src)) {
    // Сбалансированный скан вызова от '(' после имени; для
    // require('path').join — от скобки join, не require. /* DH1829D16-ZGO06 */
    let i = src.indexOf('(', m.index + m[0].lastIndexOf('__dirname') - 1);
    if (i < 0 || i > m.index + m[0].length) i = src.indexOf('(', m.index);
    let depth = 0;
    let quote = null;
    while (i < src.length) {
      const c = src[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '(') depth++;
      else if (c === ')') {
        depth--;
        if (depth === 0) break;
      }
      i++;
    }
    push(dirnameExprRel(src.slice(m.index, i + 1), aliases));
  }
  for (const mm of src.matchAll(/__dirname\s*\+/g)) {
    const tail = src.slice(mm.index, mm.index + 512);
    const cat = tail.match(
      /^__dirname\s*\+\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`$]*`)((?:\s*\+\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"))*)/,
    );
    if (cat) push(dirnameExprRel(cat[0], aliases));
  }
  for (const mm of src.matchAll(/`\$\{__dirname\}([^`]*)`/g)) push(mm[1].replace(/^\//, ''));
  for (const mm of src.matchAll(
    /\bnew\s+URL\s*\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`$]*`)\s*,\s*import\.meta\.url\s*\)/g,
  ))
    push(evalLiteralExpr(mm[1]));
  // DH1519-JD01: любое расширение и каталог без расширения — ссылка.
  return out;
}

// Фаза 47 (buyer #36): цели loadFile — отдельный класс поставки:
// окно создаётся, CDP жив, а renderer/index.html нет в asar
// (ERR_FILE_NOT_FOUND). Формы: path.join(__dirname, ...) любой
// alias-формы (dirnameExprRel), голый строковый литерал/
// конкатенация/шаблон без подстановок, всё остальное — dynamic:
// покрытие build.files для него не проверить, детектор обязан
// падать, а не молчать (класс нестатического require).
function extractLoadFileTargets(src) {
  const out = [];
  const aliases = pathAliases(src);
  const re = /\.loadFile\s*\(/g;
  let m;
  for (m = re.exec(src); m !== null; m = re.exec(src)) {
    let i = src.indexOf('(', m.index);
    let depth = 0;
    let quote = null;
    const start = i;
    while (i < src.length) {
      const c = src[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '(') depth++;
      else if (c === ')') {
        depth--;
        if (depth === 0) break;
      }
      i++;
    }
    const arg = splitTop(src.slice(start + 1, i), ',')[0] || '';
    const rel = dirnameExprRel(arg, aliases);
    if (rel != null) {
      out.push({ rel: rel.replace(/^\.\//, ''), form: 'dirname' });
      continue;
    }
    const lit = evalLiteralExpr(arg);
    if (lit != null) {
      out.push({ rel: lit.replace(/^\.\//, ''), form: 'literal' });
      continue;
    }
    out.push({ rel: null, form: 'dynamic', arg: arg.trim().slice(0, 80) });
  }
  return out;
}

module.exports = {
  maskNonSpec,
  extractModuleSpecs,
  extractJoinDirnameLiterals,
  extractLoadFileTargets,
};
