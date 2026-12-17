// delta-blockmap-core230.js — вынесено из delta-blockmap.js (headroom ≤560):
// чистый скан дублей ключей JSON (FA04), тело дословно; реэкспорт
// из delta-blockmap.js, API родителя не меняется.
// ---------- Blockmap ---------- gzip JSON {version:2, files:[{name, offset,
// checksums, sizes}]}; checksum+size адресуют блок. FA04: дубли ключей JSON.
function hasDuplicateJsonKeys(text) {
  if (typeof text !== 'string') return false; // GK17-230: не сырой TypeError
  const stack = [];
  const overflow = []; // П28NG28-NG10: глубже cap ключи трекаются (Set|null), жёсткий потолок — отказ
  let i = 0;
  let rootDone = false; // LE04-230: второй документ после корня — отказ
  // LE02/LE03-230: битый escape не превращается в NUL (ложный дубль),
  // а незакрытая строка — отказ (true), не «дублей нет». Строка
  // собирается кусками через indexOf (LK08: посимвольная склейка
  // 5-МиБ значения была ~60x медленнее соседнего сканера).
  const readString = () => {
    let out = '';
    i++; // открывающая кавычка
    while (i < text.length) {
      const q = text.indexOf('"', i);
      const b = text.indexOf('\\', i);
      if (q < 0 && b < 0) return null; // незакрытая строка
      if (b >= 0 && (q < 0 || b < q)) {
        out += text.slice(i, b);
        const esc = text[b + 1];
        if (esc === undefined) return null;
        if (esc === 'u') {
          const hex = text.slice(b + 2, b + 6);
          // Невалидный \uXXXX — уникальный сентинел по сырому hex:
          // не равен ни NUL, ни валидному ключу.
          out += /^[0-9a-fA-F]{4}$/.test(hex)
            ? String.fromCharCode(parseInt(hex, 16))
            : '\uE000invalid-u:' + hex + '\uE001';
          i = b + 6;
        } else {
          // FV01/02: escape декодируется по JSON (\n — перевод строки,
          // а не буква n): "a\nb" и "anb" — разные ключи, не дубль.
          const map = {
            n: '\n',
            t: '\t',
            r: '\r',
            b: '\b',
            f: '\f',
            '"': '"',
            '\\': '\\',
            '/': '/',
          };
          out += Object.hasOwn(map, esc) ? map[esc] : '\uE000invalid-esc:' + esc + '\uE001';
          i = b + 2;
        }
      } else {
        out += text.slice(i, q);
        i = q + 1;
        return out;
      }
    }
    return null;
  };
  while (i < text.length) {
    const ch = text[i];
    if (rootDone) {
      // LE04-230: после корневого значения — только пробелы.
      if (!/\s/.test(ch)) return true;
      i++;
      continue;
    }
    if (ch === '"') {
      const s = readString();
      if (s === null) return true; // LE03-230: урванный JSON — отказ
      let j = i;
      while (j < text.length && /\s/.test(text[j])) j++;
      const top = overflow.length ? overflow[overflow.length - 1] : stack[stack.length - 1];
      const topKeys = top instanceof Set ? top : top && top.obj ? top.keys : null;
      if (text[j] === ':' && topKeys) {
        if (topKeys.has(s)) return true;
        topKeys.add(s);
      }
      if (!top && !overflow.length) rootDone = true; // корневая строка-значение
    } else if (ch === '{' || ch === '[') {
      // JM06/KN07b-230: cap стека от bracket-bomb, но глубокий валидный
      // JSON (129+) — не «дубль»: сверх cap считаем overflow без стека.
      if (stack.length >= 4096) {
        if (overflow.length >= 100000) return true; // bracket-bomb сверх потолка — отказ
        overflow.push(ch === '{' ? new Set() : null);
      } else stack.push(ch === '{' ? { obj: true, keys: new Set() } : { obj: false });
      i++;
    } else if (ch === '}' || ch === ']') {
      // KN07a/LE01-230: несовпадающая скобка — битый JSON, отказ:
      // раньше она не закрывала чужой объект и дубль после неё терялся.
      if (overflow.length) {
        if (overflow.pop() instanceof Set !== (ch === '}')) return true;
      } else {
        const top = stack[stack.length - 1];
        if (!top || top.obj !== (ch === '}')) return true;
        stack.pop();
        if (stack.length === 0) rootDone = true;
      }
      i++;
    } else if (!stack.length && /[A-Za-z0-9+\-.]/.test(ch)) {
      // ПLV3-230: примитивный корень (123/true/null) завершает
      // документ: второй примитив после него — отказ (остаток LE04).
      while (i < text.length && /[A-Za-z0-9+\-.]/.test(text[i])) i++;
      rootDone = true;
    } else i++;
  }
  // LE03-230: незакрытые скобки в конце — отказ, не «дублей нет»
  // (LK-P02: '['*200 === true). Пустой текст — не дубль: parse решит.
  return stack.length > 0 || overflow.length > 0;
}

// formatBytes (JM-230; KN/KR-230: перенесён из delta-latest-yml, ratchet ≤600).
function formatBytes(n) {
  // ПДБЛОК230: невозможное (отрицательное/Infinity/NaN/не-число) —
  // «—», а не честный на вид «0 Б»: 0 байт и мусор входа — разные вещи.
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
  // ПЛОК3-230: промоция на каждой ступени (1023,6 Б — «1 КБ», не
  // «1024 Б») и ГБ вместо «1048576,0 МБ».
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ', 'ПБ', 'ЭБ', 'ЗБ', 'ЙБ']; // GK14-230
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  // FA05: астрономический вход не печатает экспоненту в UI/ошибку.
  if (value >= 1e12) return 'более 1 трлн ' + units[unit];
  const rounded = unit < 1 ? Math.round(value) : Math.round(value * 10) / 10; // ПDH0144D17-ZLV04 КБ с десятыми, как старшие единицы; целыми только байты
  // FV07: 0 < n < 0,5 Б округлялся в честный на вид «0 Б».
  if (n > 0 && rounded === 0) return '<1 Б';
  if (rounded >= 1024 && unit < units.length - 1) {
    unit++;
    return (unit < 1 ? '1' : '1,0') + ' ' + units[unit];
  }
  // GK14-230: на верхней единице «1024,0» не печатаем как точное.
  if (rounded >= 1024) return 'более 1023 ' + units[unit];
  return (unit < 1 ? String(rounded) : rounded.toFixed(1).replace('.', ',')) + ' ' + units[unit];
}

// YAML-скаляр: снимаем парные кавычки ('...' с удвоением '' внутри и
// "..."). Кавычки на sha512 — валидный YAML; без снятия сверка sha512
function unquoteYaml(value) {
  // Фаза 16: не-строка — пустое значение (поле null), как неlegalny
  // escape ниже; String(null) давал честный на вид «null», а объект
  // с бросающим toString ронял проверку обновления сырым TypeError.
  if (typeof value !== 'string') return '';
  const v = value;
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') {
    // KN06b-230: неlegalny escape (\q) — пустое значение, поле null.
    if (
      !/^([^"\\]|\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}|[0abtnvfre "_NLP/\\]))*$/.test(
        v.slice(1, -1),
      )
    )
      return '';
    // ПBN6/FS07-230: escape-последовательности double-quoted YAML,
    // включая \uXXXX/\UXXXXXXXX/\xXX (раньше \u0030 давал 'u0030').
    return v
      .slice(1, -1)
      .replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}|.)/g, (_m, esc) => {
        if (esc[0] === 'u' || esc[0] === 'U' || esc[0] === 'x') {
          const cp = parseInt(esc.slice(1), 16);
          // GS14-230: lone surrogate / вне Unicode — U+FFFD, не битая строка.
          return cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
            ? String.fromCodePoint(cp)
            : '\uFFFD';
        }
        const map = {
          n: '\n',
          t: '\t',
          r: '\r',
          0: '\0',
          a: '\x07',
          b: '\b',
          f: '\f',
          v: '\v',
          e: '\x1b',
          _: '\u00a0', // GS14-230: YAML \_ \N \L \P
          N: '\u0085',
          L: '\u2028',
          P: '\u2029',
          '/': '/',
          '\\': '\\',
          '"': '"',
          ' ': ' ',
        };
        return Object.hasOwn(map, esc) ? map[esc] : esc;
      });
  }
  return v;
}

// FS05/FS11-230: flow-список/карта режутся по запятым верхнего уровня:
// запятая и \" внутри кавычек, вложенные {} / [] — не разделители.
function splitFlow(inner) {
  // Фаза 16: не-строка — пустой flow-список, не сырой TypeError
  // (родственный hasDuplicateJsonKeys не-строку переживает).
  if (typeof inner !== 'string') return [];
  const parts = [];
  let cur = '';
  let quote = null;
  let depth = 0;
  let prevNonSpace = ''; // KN01-230: кавычка открывает только скаляр
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      cur += ch;
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) cur += inner[++i];
      else if (ch === quote) {
        if (quote === "'" && inner[i + 1] === "'") cur += inner[++i];
        else quote = null;
      }
    } else if (
      (ch === '"' || ch === "'") &&
      (prevNonSpace === '' || '[{,:-'.includes(prevNonSpace))
    ) {
      // KN01-03-230: апостроф внутри plain scalar — не цитата.
      quote = ch;
      cur += ch;
    } else if (ch === '{' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === '}' || ch === ']') {
      if (depth > 0) depth--; // ПLV2-230: пол глубины 0
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur); // ПLV2-230: пустые пропускаются
      cur = '';
    } else cur += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') prevNonSpace = ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

// П28LK28-LN03: flow-mapping верхнего уровня канала ({version: …,
// files: [{…}]}, в т.ч. после %YAML/---/&anchor/!!map) — тот же
// документ, что видит js-yaml electron-updater. Top-level пары
// разворачиваются в block-строки для обычного разбора одним каноном
// (дубли/staging/теги); null — документ не flow целиком или директива
// без '---' (js-yaml такой отвергает).
function flowTopBlockLines(lines) {
  if (!Array.isArray(lines)) return null;
  let whole = lines.join('\n').trim();
  let directive = false;
  for (let i = 0; i < 6; i++) {
    const m = whole.match(
      /^(%[A-Za-z][^\n]*(?:\n|$)|---(?:[ \t]+|\n)|&[^\s[\]{},]+[ \t]+|!!?[^\s[\]{},]+[ \t]+)/,
    );
    if (!m) break;
    if (m[1][0] === '%') directive = true;
    else if (m[1].startsWith('---')) directive = false;
    else if (directive) return null;
    whole = whole.slice(m[0].length).trimStart();
  }
  if (directive || !whole.startsWith('{')) return null;
  const stack = [];
  let quote = null;
  let prev = '';
  let end = -1;
  for (let i = 0; i < whole.length; i++) {
    const ch = whole[i];
    if (quote) {
      if (quote === '"' && ch === '\\') i++;
      else if (ch === quote) {
        if (quote === "'" && whole[i + 1] === "'") i++;
        else quote = null;
      }
    } else if ((ch === '"' || ch === "'") && (prev === '' || '[{,:-'.includes(prev))) quote = ch;
    else if (ch === '[' || ch === '{') stack.push(ch);
    else if (ch === ']' || ch === '}') {
      if (stack.pop() !== (ch === ']' ? '[' : '{')) return null;
      if (!stack.length) {
        end = i;
        break;
      }
    }
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') prev = ch;
  }
  const tail = end >= 0 ? whole.slice(end + 1) : 'x';
  // DH1426D16-ZDZ01: после корневого flow — только пустые строки,
  // комментарии и один '...' (дальше тоже только комментарии):
  // содержание после комментария/'...' js-yaml отвергает целиком,
  // а не читает как top-level ключи; false = битый документ.
  let tailOk = end >= 0;
  let tailEnded = false;
  if (tailOk) {
    for (const tailLine of tail.split('\n')) {
      const t = tailLine.trim();
      if (!t || t.startsWith('#')) continue;
      if (t === '...' && !tailEnded) {
        tailEnded = true;
        continue;
      }
      if (/^\.\.\.[ \t]+#/.test(t) && !tailEnded) {
        tailEnded = true;
        continue;
      }
      tailOk = false;
      break;
    }
  }
  if (!tailOk) return whole.startsWith('{') && end >= 0 ? false : null;
  return splitFlow(whole.slice(1, end)).map((part) => {
    const kv = part.match(
      /^\s*((?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?[A-Za-z][\w-]*['"]?)\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/s,
    );
    return kv ? kv[1] + ': ' + kv[2] : part.trim();
  });
}

// П28OH28: форма слова «байт» по числу (1 байт / 2 байта / 5 байтов / 21 байт).
const { pluralRu } = require('./strict-num230.js'); // П28OH28
function bytesWord(n) {
  return pluralRu(n, 'байт', 'байта', 'байтов');
}
module.exports = Object.freeze({
  hasDuplicateJsonKeys,
  formatBytes,
  bytesWord,
  unquoteYaml,
  splitFlow,
  flowTopBlockLines,
});
