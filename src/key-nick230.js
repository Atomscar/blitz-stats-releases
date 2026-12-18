// key-nick230.js — сбор видимых символов ника, вынесено из
// key-layout.js (ratchet ≤600, фронт NF28): невидимые/управляющие
// символы вырезаются с флагом strippedAny, собираются первые 257
// видимых символов. П28NF28-NF06: огромный ввод не сканируется
// посимвольно в JS — поиск следующего видимого символа идёт нативным
// regex по частым невидимым, редкие невидимые добавляются в класс
// пропуска, поэтому префикс из миллионов zero-width не вешает UI,
// а законный ник после него не теряется (JW11).
'use strict';

// ПDO15-230: управляющие/bidi/невидимые символы из сырого возврата
// вырезаются — tab/newline/U+202E в поле ника инжектили строки в
// лог/UI, хотя settings-validate их отклоняет.
function isNickUnsafe(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 0xd800 && cp <= 0xdfff) return true; // непарный суррогат
  // FM11-230: tag-символы U+E0000–U+E007F и variation selectors
  // supplement — невидимая нагрузка, в нике им не место.
  if (cp >= 0xe0000 && cp <= 0xe007f) return true;
  if (cp >= 0xe0100 && cp <= 0xe01ef) return true;
  if (/\p{Cf}|\p{Co}/u.test(ch)) return true; // IV07: весь Cf + private-use
  if (cp >= 0xfe00 && cp <= 0xfe0f) return true;
  return (
    cp < 0x20 ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x00ad ||
    cp === 0x034f ||
    cp === 0x061c ||
    cp === 0x115f ||
    cp === 0x1160 ||
    cp === 0x17b4 ||
    cp === 0x17b5 ||
    cp === 0x180e ||
    (cp >= 0x200b && cp <= 0x200f) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x2066 && cp <= 0x206f) ||
    cp === 0x2800 ||
    cp === 0x3164 ||
    cp === 0xfeff ||
    cp === 0xffa0
  );
}

// Частые невидимые: нативный пропуск regex-ом. Остальные невидимые
// (isNickUnsafe) при встрече добавляются в класс пропуска поименно,
// чтобы их повторы тоже пропускались нативно, а не посимвольно.
const COMMON_INVISIBLE = '\\u200b-\\u200f\\u2060\\ufeff';
const COMMON_INVISIBLE_RE = new RegExp('[' + COMMON_INVISIBLE + ']', 'g');
// Полный класс видимых для запасного пути (явные диапазоны Cf/Co:
// \p-классы на мегабайтах заметно медленнее).
const VISIBLE_CHUNK_RE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex lint/suspicious/noMisleadingCharacterClass: управляющие/невидимые символы исключаются намеренно (класс видимых)
  /[^\u0000-\u001f\u007f-\u009f\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb\ue000-\uf8ff\ud800-\udfff\u{110bd}\u{110cd}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e01ef}\u{f0000}-\u{ffffd}\u{100000}-\u{10fffd}]+/gu;

function collectNick(input) {
  let collected = '';
  let collectedLen = 0;
  let strippedAny = false;
  // Обычный ввод: точная прежняя семантика посимвольно.
  if (input.length <= 8192) {
    for (const ch of input.trim()) {
      if (isNickUnsafe(ch)) {
        strippedAny = true;
        continue;
      }
      if (!collected && /\s/.test(ch)) continue;
      collected += ch;
      collectedLen += 1;
      if (collectedLen > 256) break;
    }
    return { collected: collected, strippedAny: strippedAny };
  }
  // П28NF28-NF06: огромный ввод. Ведущие пробелы пропускаем как trim,
  // частые невидимые — нативным поиском, видимые собираем пробегами.
  let pos = 0;
  const rare = [];
  let astralRare = 0;
  while (collectedLen <= 256 && pos < input.length) {
    const search = new RegExp(
      '[^' + (collected ? '' : '\\s') + COMMON_INVISIBLE + rare.join('') + ']',
      'g',
    );
    search.lastIndex = pos;
    const m = search.exec(input);
    if (!m) {
      COMMON_INVISIBLE_RE.lastIndex = pos;
      if (COMMON_INVISIBLE_RE.exec(input)) strippedAny = true;
      break;
    }
    if (m.index > pos) {
      COMMON_INVISIBLE_RE.lastIndex = pos;
      const inv = COMMON_INVISIBLE_RE.exec(input);
      if (inv && inv.index < m.index) strippedAny = true;
    }
    const cp = input.codePointAt(m.index);
    const ch = String.fromCodePoint(cp);
    if (isNickUnsafe(ch)) {
      strippedAny = true;
      if (cp <= 0xffff && rare.length < 64) {
        rare.push('\\u' + cp.toString(16).padStart(4, '0'));
      } else if (cp > 0xffff) {
        astralRare += 1;
      }
      pos = m.index + ch.length;
      if (rare.length >= 64 || astralRare > 64) {
        // Запасной путь: видимые куски полным классом, тоже нативно.
        VISIBLE_CHUNK_RE.lastIndex = pos;
        let chunk = VISIBLE_CHUNK_RE.exec(input);
        while (chunk && collectedLen <= 256) {
          if (chunk.index > pos && collected) strippedAny = true;
          if (chunk.index > pos && !collected) {
            const nonWs = /[^\s]/g;
            nonWs.lastIndex = pos;
            const nw = nonWs.exec(input);
            if (nw && nw.index < chunk.index) strippedAny = true;
          }
          for (const c of chunk[0]) {
            if (!collected && /\s/.test(c)) continue;
            collected += c;
            collectedLen += 1;
            if (collectedLen > 256) break;
          }
          pos = chunk.index + chunk[0].length;
          chunk = collectedLen <= 256 ? VISIBLE_CHUNK_RE.exec(input) : null;
        }
        break;
      }
      continue;
    }
    let i = m.index;
    while (i < input.length && collectedLen <= 256) {
      const c2 = String.fromCodePoint(input.codePointAt(i));
      if (isNickUnsafe(c2)) break;
      if (!collected && /\s/.test(c2)) {
        i += c2.length;
        continue;
      }
      collected += c2;
      collectedLen += 1;
      i += c2.length;
    }
    pos = i;
  }
  return { collected: collected, strippedAny: strippedAny };
}

module.exports = { isNickUnsafe, collectNick };
