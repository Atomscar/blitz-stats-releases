// startup-paths230.js — 2.3.0: нормализация относительных путей
// asar-ordering и glob-матчинг build.files (семантика minimatch/
// electron-builder), вынесено из startup230.js ради ratchet ≤600
// строк. Чистые функции без состояния; startup230.js реэкспортирует
// coveredByBuildFiles, публичный API startup230 не изменился.

// Нормализация относительного пути ordering: '/' на любой ОС, без
// ведущего './' и хвостового '/'. Возвращает null для мусора.
function normalizeRelPath(value) {
  if (typeof value !== 'string' || value.length > 4096) return null; // JZ09: кап длины пути
  // GO04-230: пробелы по краям НЕ срезаем: 'file.js ' — сегмент с
  // хвостовым пробелом (Windows его срежет, файл другой), а не
  // 'file.js'. Вызывающие, читающие строки файла, тримят сами.
  let s = value.replace(/\\/g, '/');
  // FW12-230: bidi/Cf/NUL/control в пути ordering — не путь файла.
  if (!s.trim() || /[\p{Cc}\p{Cf}\u2065\u007f]/u.test(s)) return null;
  // JX27-230: UNC/абсолютный путь и ADS (file.js:stream, диск C:) —
  // не относительный путь файла.
  if (s.startsWith('/') || s.includes(':')) return null;
  while (s.startsWith('./')) s = s.slice(2);
  // GM33: percent-encoded traversal (%2e%2e, %2f, %5c) — не путь файла.
  for (const seg of s.split('/')) {
    if (seg.length > 255) return null; // JX27-230: сегмент длиннее лимита ФС
    let dec = seg;
    // JX27-230: двойное кодирование (%252e%252e) декодируется до конца.
    for (let round = 0; round < 4; round++) {
      let next;
      try {
        next = decodeURIComponent(dec);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return null;
      }
      if (next === dec) break;
      dec = next;
      if (dec === '..' || dec === '.' || dec.includes('/') || dec.includes('\\')) return null;
    }
    if (dec === '..' || dec === '.' || dec.includes('/') || dec.includes('\\')) return null;
  }
  while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  // CI21: сегменты '.' внутри/целиком — не путь файла ordering.
  if (s.split('/').includes('.')) return null;
  return s || null;
}
// FD09: сегмент, который Windows срежет/зарезервирует (хвостовая
// точка/пробел, CON/PRN/AUX/NUL/COMn/LPTn с любым расширением):
// render не эмитит то, что validate/Windows отвергнут.
function hasWindowsBadSegment(s) {
  if (typeof s !== 'string') return true;
  return s.split('/').some((seg) => {
    // GO01/GO02-230: запрещённые Windows символы и полный список
    // зарезервированных имён: CONIN$/CONOUT$/CLOCK$, COM0/LPT0 и
    // надстрочные COM¹..³/LPT¹..³ тоже устройства, не файлы.
    // QC 22 Dec 2026 14:30 CET: управляющие символы 0-31 — тот же
    // запрещённый класс Windows; валидатор обязан отклонять их сам,
    // а не только через normalizeRelPath у вызывающих.
    if (/[<>"|?*]/.test(seg) || /[. ]$/.test(seg) || /\p{Cc}/u.test(seg)) return true;
    const stem = seg
      .split('.')[0]
      .replace(/[. ]+$/, '')
      .normalize('NFKC'); /* DH1859D16-ZGZ03 */
    return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|(?:COM|LPT)[0-9¹²³])$/i.test(stem);
  });
}
function isUnsafeRelPath(s) {
  if (typeof s !== 'string' || !s) return true; // JX28-230: null не throw
  return (
    s.startsWith('/') ||
    /^[A-Za-z]:/.test(s) ||
    s.includes(':') ||
    s.split('/').includes('..') ||
    s.split('/').includes('')
  );
}

// Glob в семантике minimatch/electron-builder, нужной build.files:
// ** — только целым сегментом, * и ? не пересекают '/', [классы],
// {альтернативы} с вложенностью, ./ и backslash нормализуются.
function escapeRegExpChar(c) {
  return c.replace(/[.+^$()|[\]\\]/g, '\\$&');
}
// GO03-230: конец [...] с учётом POSIX-классов [[:alpha:]] внутри:
// запятая/скобка внутри класса — не разделитель альтернатив.
function classEnd(pattern, i) {
  let j = i + 1;
  if (pattern[j] === '!' || pattern[j] === '^') j++;
  if (pattern[j] === ']') j++;
  while (j < pattern.length) {
    if (pattern.startsWith('[:', j)) {
      const e = pattern.indexOf(':]', j + 2);
      if (e >= 0) {
        j = e + 2;
        continue;
      }
    }
    if (pattern[j] === ']') return j;
    j++;
  }
  return -1;
}
// Разбивка альтернатив по sep верхнего уровня: классы, вложенные
// {} и extglob-скобки разделитель внутри себя не отдают.
function splitTopLevel(inner, sep) {
  const parts = [];
  let brace = 0;
  let paren = 0;
  let start = 0;
  for (let k = 0; k < inner.length; k++) {
    const c = inner[k];
    if (c === '[') {
      const e = classEnd(inner, k);
      if (e >= 0) k = e;
    } else if (c === '{') brace++;
    else if (c === '}') brace--;
    else if (c === '(' && '?*+@!'.includes(inner[k - 1] || '')) paren++;
    else if (c === ')' && paren > 0) paren--;
    else if (c === sep && brace === 0 && paren === 0) {
      parts.push(inner.slice(start, k));
      start = k + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}
function matchingBrace(pattern, i) {
  let depth = 0;
  for (let j = i; j < pattern.length; j++) {
    if (pattern[j] === '[') {
      const e = classEnd(pattern, j);
      if (e >= 0) j = e;
    } else if (pattern[j] === '{') depth++;
    else if (pattern[j] === '}') {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}
function matchingParen(pattern, i) {
  let depth = 0;
  for (let j = i; j < pattern.length; j++) {
    if (pattern[j] === '[') {
      const e = classEnd(pattern, j);
      if (e >= 0) j = e;
    } else if (pattern[j] === '(' && '?*+@!'.includes(pattern[j - 1] || '')) depth++;
    else if (pattern[j] === ')') {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}
const POSIX_CLASSES = {
  alpha: 'A-Za-z',
  digit: '0-9',
  alnum: 'A-Za-z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  xdigit: 'A-Fa-f0-9',
  space: '\\s',
  blank: ' \\t',
  cntrl: '\\x00-\\x1f\\x7f',
  punct: '!-/:-@\\[-`{-~',
  graph: '!-~',
  print: ' -~',
  word: 'A-Za-z0-9_',
};
function classToRegExp(cls, negated, atSegmentStart) {
  let body = '';
  let negPosix = '';
  let hasDot = false;
  for (let k = 0; k < cls.length; k++) {
    if (cls.startsWith('[:', k)) {
      const e = cls.indexOf(':]', k + 2);
      if (e >= 0) {
        let name = cls.slice(k + 2, e);
        const neg = name.startsWith('^');
        if (neg) name = name.slice(1);
        if (POSIX_CLASSES[name]) {
          if (neg) negPosix += POSIX_CLASSES[name];
          else body += POSIX_CLASSES[name];
          if (['punct', 'graph', 'print'].includes(name)) hasDot = true;
          k = e + 1;
          continue;
        }
      }
    }
    const c = cls[k];
    if (c === '.') hasDot = true;
    body += c === '\\' || c === ']' || c === '[' || c === '^' ? '\\' + c : c;
  }
  // GM35-230: [[:^alpha:]] целиком — отрицание POSIX-класса.
  if (negPosix && !body && !negated) body = '^/' + negPosix;
  else if (negPosix)
    return '(?!)'; // смешанный класс с [^..] не выражаем честно
  else body = (negated ? '^/' : '') + body;
  // GM34-230: класс в начале сегмента не матчит точку dotfile,
  // если точка не названа в классе явно (minimatch dot:false).
  const dotGuard = atSegmentStart && !hasDot ? '(?!\\.)' : '';
  // JZ07-230: класс внутри сегмента '/' не пересекает никогда:
  // [[:punct:]]/[[:graph:]]/[.-0] раньше ловили разделитель.
  return dotGuard + '(?!/)[' + body + ']';
}
function globFragmentToRegExp(pattern, segCtx) {
  // FD10: контекст сегмента: альтернатива {a,**/b} внутри сегмента
  // (x{...}.js) не начинается с начала сегмента — её ** не пересекает '/'.
  const startSeg = segCtx?.start !== false;
  const endSeg = segCtx?.end !== false;
  const suffixRe = segCtx?.suffixRe || '';
  // JZ09-230: общий бюджет brace/extglob-расширений: вложенные
  // {x,x} строили regex экспоненциально. Сверх — fail-closed.
  const budget = segCtx?.budget || { expansions: 0 };
  let re = '';
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    const atSegmentStart = i === 0 ? startSeg : pattern[i - 1] === '/';
    // GO05-230: extglob ?(a) *(a) +(a|b) @(a) !(a) — семантика
    // minimatch, а не литеральные скобки.
    if ('?*+@!'.includes(c) && pattern[i + 1] === '(') {
      budget.expansions += 1;
      if (budget.expansions > 64) return '(?!)';
      const close = matchingParen(pattern, i + 1);
      if (close < 0) {
        re += escapeRegExpChar(c);
        i += 1;
        continue;
      }
      const rest = pattern.slice(close + 1);
      const restRe = globFragmentToRegExp(rest, {
        start: false,
        end: endSeg,
        suffixRe: suffixRe,
        budget: budget,
      });
      const alts = splitTopLevel(pattern.slice(i + 2, close), '|');
      const altRe = alts
        .map((alt) =>
          globFragmentToRegExp(alt, {
            start: atSegmentStart,
            end: rest === '' && endSeg,
            suffixRe: restRe + suffixRe,
            budget: budget,
          }),
        )
        .join('|');
      if (c === '!') {
        // Негативный extglob: кусок сегмента, не равный ни одной
        // альтернативе с учётом того, что идёт после extglob.
        const boundary = suffixRe ? '(?:' + suffixRe + '|/|$)' : '(?:/|$)';
        re +=
          '(?!(?:' +
          altRe +
          ')(?=(?:' +
          restRe +
          ')' +
          boundary +
          '))' +
          (atSegmentStart ? '(?!\\.)' : '') +
          '[^/]*';
      } else {
        const quant = c === '?' ? '?' : c === '*' ? '*' : c === '+' ? '+' : '';
        re += '(?:' + altRe + ')' + quant;
      }
      i = close + 1;
    } else if (c === '*') {
      if (!atSegmentStart && pattern.startsWith('**/', i)) {
        // FD10: '**/' не целым сегментом — битый globstar, ветка не
        // матчится (fail-closed), а не превращается в '*/' через '/'.
        re += '(?!)';
        i += 3;
      } else if (atSegmentStart && pattern.startsWith('**/', i)) {
        re += '(?:(?!\\.)[^/]+/)*'; // GM34: ** не входит в dot-каталоги
        i += 3;
      } else if (atSegmentStart && endSeg && pattern.slice(i) === '**') {
        re += '(?:(?!\\.)[^/]+/)*(?!\\.)[^/]*';
        i += 2;
      } else {
        // Одиночная * и ** внутри сегмента: '/' не пересекается,
        // в начале сегмента — не dotfile (GM34).
        re += (atSegmentStart ? '(?!\\.)' : '') + '[^/]*';
        i += 1;
      }
    } else if (c === '?') {
      re += (atSegmentStart ? '(?!\\.)' : '') + '[^/]';
      i += 1;
    } else if (c === '[') {
      const j = classEnd(pattern, i);
      if (j < 0) {
        re += '\\[';
        i += 1;
      } else {
        let cls = pattern.slice(i + 1, j);
        let negated = false;
        if (cls.startsWith('!') || cls.startsWith('^')) {
          negated = true;
          cls = cls.slice(1);
        }
        // FD10: negated-класс [!x] не матчит '/' — класс внутри сегмента.
        re += classToRegExp(cls, negated, atSegmentStart);
        i = j + 1;
      }
    } else if (c === '{') {
      budget.expansions += 1;
      if (budget.expansions > 64) return '(?!)';
      const j = matchingBrace(pattern, i);
      if (j < 0) {
        re += '\\{';
        i += 1;
      } else {
        const inner = pattern.slice(i + 1, j);
        const alts = splitTopLevel(inner, ',');
        const restRe = globFragmentToRegExp(pattern.slice(j + 1), {
          start: false,
          end: endSeg,
          suffixRe: suffixRe,
          budget: budget,
        });
        const altCtx = {
          start: i === 0 ? startSeg : pattern[i - 1] === '/',
          end: j + 1 >= pattern.length ? endSeg : pattern[j + 1] === '/',
          suffixRe: restRe + suffixRe,
          budget: budget,
        };
        // JX28-230: brace-range {1..3}/{a..c} — семантика minimatch.
        const range = inner.match(/^(-?\d+|[a-zA-Z])\.\.(-?\d+|[a-zA-Z])(?:\.\.(-?\d+))?$/);
        if (range && alts.length < 2) {
          const numeric = /^-?\d+$/.test(range[1]) && /^-?\d+$/.test(range[2]);
          const from = numeric ? Number(range[1]) : range[1].charCodeAt(0);
          const to = numeric ? Number(range[2]) : range[2].charCodeAt(0);
          const step = Math.abs(Number(range[3]) || 1) * (to >= from ? 1 : -1);
          const pad = numeric && /^-?0\d/.test(range[1]) ? range[1].replace('-', '').length : 0;
          const items = [];
          for (let v = from; step > 0 ? v <= to : v >= to; v += step) {
            if (items.length >= 1000) break;
            items.push(
              numeric
                ? (v < 0 ? '-' : '') + String(Math.abs(v)).padStart(pad, '0')
                : String.fromCharCode(v),
            );
          }
          re += '(?:' + items.map((x) => globFragmentToRegExp(x, altCtx)).join('|') + ')';
        } else if (alts.length < 2) {
          re += escapeRegExpChar('{') + globFragmentToRegExp(inner, altCtx) + escapeRegExpChar('}');
        } else {
          re += '(?:' + alts.map((alt) => globFragmentToRegExp(alt, altCtx)).join('|') + ')';
        }
        i = j + 1;
      }
    } else if (c === '/' && endSeg && pattern.slice(i) === '/**') {
      re += '(?:/(?!\\.)[^/]+(?:/(?!\\.)[^/]+)*)?';
      i += 3;
    } else {
      re += escapeRegExpChar(c);
      i += 1;
    }
  }
  return re;
}
function globToRegExp(pattern) {
  // JX28-230: пути Windows регистронезависимы (SRC/** покрывает src/).
  return new RegExp('^' + globFragmentToRegExp(pattern) + '$', 'i');
}
function normalizePattern(pattern) {
  // JZ08-230: краевые пробелы паттерна не срезаем (как GO04 для
  // путей): ' file.js ' — не паттерн файла file.js.
  let s = pattern.replace(/\\/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1); // GO06: 'renderer/' = каталог
  return s;
}
function coveredByBuildFiles(rel, patterns) {
  const target = normalizeRelPath(rel);
  // CW-D20: unsafe путь (../, абсолютный) не покрыт даже паттерном '**'.
  // GO01-230: Windows-битый сегмент (CON.js, a<b.js, хвостовая
  // точка) не покрыт никаким паттерном: такого файла в asar нет.
  if (
    target == null ||
    isUnsafeRelPath(target) ||
    hasWindowsBadSegment(target) ||
    !Array.isArray(patterns) ||
    patterns.length > 10000 // JZ09: flood списка паттернов — fail-closed
  )
    return false;
  let covered = false;
  for (let idx = 0; idx < patterns.length; idx++) {
    // ПDV6-230: бросающий геттер паттерна — паттерн не покрывает, не throw.
    let pattern;
    try {
      pattern = patterns[idx];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      continue;
    }
    // JZ08: краевые пробелы — паттерн не покрывает; JZ09: длина
    // паттерна build.files ограничена (легитимный максимум ~63).
    if (typeof pattern !== 'string' || !pattern.trim() || pattern !== pattern.trim()) continue;
    if (pattern.length > 512) continue;
    // GO05-230: '!(a).js' — extglob, а не отрицание паттерна '(a).js'.
    const negated = pattern.startsWith('!') && !pattern.startsWith('!(');
    const patRaw = negated ? pattern.slice(1) : pattern;
    if (!patRaw || patRaw !== patRaw.trim()) continue;
    const pat = normalizePattern(patRaw).replace(/\/+$/, '');
    if (!pat) continue;
    // 'dir/**/*' и 'dir/**' покрывают и сам каталог-цель.
    // CI19: невалидный glob-класс ([z-a]) — не throw, паттерн не покрывает.
    let hit = false;
    try {
      const targetLow = target.toLowerCase();
      const patLow = pat.toLowerCase();
      hit =
        globToRegExp(pat).test(target) ||
        (!/[*?[{]/.test(pat) && targetLow.startsWith(patLow + '/')) || // GM35: каталог покрывает содержимое
        (patLow.endsWith('/**/*') && targetLow === patLow.slice(0, -5)) ||
        (patLow.endsWith('/**') && targetLow === patLow.slice(0, -3));
    } catch {
      hit = false;
    }
    if (hit) covered = !negated;
  }
  return covered;
}

// JZ13-230: exports заморожен, как у ipc-* модулей.
module.exports = Object.freeze({
  normalizeRelPath: normalizeRelPath,
  hasWindowsBadSegment: hasWindowsBadSegment,
  isUnsafeRelPath: isUnsafeRelPath,
  coveredByBuildFiles: coveredByBuildFiles,
});
