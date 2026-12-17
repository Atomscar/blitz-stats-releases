// settings-validate.js — валидация текстовых настроек из save-settings
// (2.2.7, пакет 6б, находка 03:26). Раньше nickname/region принимались
// как любой truthy тип/значение: мусор переживал перезапуск в store и
// уезжал в UI/экспорт, хотя остальные ~60 полей валидировались строго.
// Чистый модуль без Electron, тестируется в обычном node
// (tools/settings-validate.test.cjs). Правило общее: валидное значение
// возвращается нормализованным, мусор — null (вызывающий честно
// игнорирует и сохраняет прежнее значение, а не режет молча).

// ПDK4-230 (DK13): внутренний список заморожен, наружу — только копия
// (см. exports): push('ru') в экспортированный массив валидацию не меняет.
const REGIONS = Object.freeze(['eu', 'na', 'asia']);
const NICKNAME_MAX = 64;

// ПСЕС230: невидимые/подделывающие отображение символы — управляющие,
// bidi-override/isolate (U+202A–202E, U+2066–206F, U+061C), zero-width
// и format (U+200B–200F, U+2060–2064, U+FEFF, U+00AD, U+180E). Ник с
// U+202E визуально подделывается; в коротком тексте \n/\r инжектят
// строки в логи/конфиги. Такой ввод — мусор (null), прежнее значение
// вызывающий сохраняет.
const FORBIDDEN_CHAR_RE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi запрещены намеренно
  // biome-ignore lint/suspicious/noMisleadingCharacterClass: невидимые combining ловятся по одному
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufdd0-\ufdef\ufff0-\uffff\p{Cf}]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]|[\u{1bca0}-\u{1bca3}\u{e0000}-\u{e0fff}]|[\u{1fffe}\u{1ffff}\u{2fffe}\u{2ffff}\u{3fffe}\u{3ffff}\u{4fffe}\u{4ffff}\u{5fffe}\u{5ffff}\u{6fffe}\u{6ffff}\u{7fffe}\u{7ffff}\u{8fffe}\u{8ffff}\u{9fffe}\u{9ffff}\u{afffe}\u{affff}\u{bfffe}\u{bffff}\u{cfffe}\u{cffff}\u{dfffe}\u{dffff}\u{efffe}\u{effff}\u{ffffe}\u{fffff}\u{10fffe}\u{10ffff}]/u;
function hasForbiddenChar(text) {
  // IV01-230: один regex-скан вместо per-char \p{Cf} (2MB base64 ~1с).
  return typeof text === 'string' && FORBIDDEN_CHAR_RE.test(text);
}

// ПDV7-230: текст из одних невидимых (variation selector U+FE0F,
// combining mark U+0301) — невидимый ник, мусор. Комбинирующий знак
// при видимой букве (e + U+0301) законен и не режется.
function hasVisibleChar(text) {
  // JW07-230: не-строка — false, не TypeError (как hasForbiddenChar).
  // JW09-230: один нативный regex-скан вместо per-char цикла с
  // \p{M}-тестом на каждый символ (2M combining — секунды).
  // U+FE00–FE0F — категория Mn, уже внутри \p{M}.
  return typeof text === 'string' && /[^\p{M}\p{Emoji_Modifier}]/u.test(text); // П28OO28DH-OO08 модификатор оттенка сам по себе невидим
}

// Никнейм игрока: строка, без управляющих символов, разумной длины.
// Charset не ограничиваем: валидные ники Wargaming не ломаем, а поиск
// по части ника из UI тоже проходит. Пустая строка — null (прежнее
// поведение save-settings: пустой ник не затирал сохранённый).
function validateNickname(value) {
  if (typeof value !== 'string') return null;
  // JZ12-230: сырой кап до trim — trim/flatten 10M-строки стоил
  // сотни мс; ник с 64K пробелов вокруг — мусор, не ник.
  if (value.length > 65536) return null;
  const trimmed = value.trim();
  if (trimmed === '[скрыто]' || trimmed === '[redacted]')
    return null; /* ПDH1224D16-ZCM02 плейсхолдер редактора секретов — не ник */
  // JW09-230: кап длины ДО per-char скана (5M символов — не цикл).
  // >64*2 UTF-16 единиц заведомо >64 кодовых точек.
  if (!trimmed || trimmed.length > NICKNAME_MAX * 2) return null;
  // FU1-230: пробельный разделитель внутри ника (обычный пробел, NBSP,
  // U+1680 и пр. Zs) — спуфинг, в нике Wargaming его нет.
  if (/\s/.test(trimmed)) return null;
  // JW14-230: ведущий combining mark — невидимая голова ника
  // (display spoof); знак при видимой букве дальше законен.
  if (/[\p{M}\p{Emoji_Modifier}]/u.test(String.fromCodePoint(trimmed.codePointAt(0)))) return null; // П28OO28DH-OO08
  // ПEN3-230 (EN10): в нике не бывает пробельных разделителей внутри
  // (NBSP/em-space — спуфинг обычного пробела), noncharacter'ов
  // (U+FDD0–FDEF, *FFFE/*FFFF любого плана) и musical format
  // (U+1D173–1D182); U+180B уже в hasForbiddenChar.
  let prevCp = 0;
  for (const ch of trimmed) {
    const cp = ch.codePointAt(0);
    // IV07-230: private-use и variation selector не после пиктограммы.
    if (
      (cp >= 0xe000 && cp <= 0xf8ff) ||
      (cp >= 0xf0000 && cp <= 0xffffd) ||
      (cp >= 0x100000 && cp <= 0x10fffd)
    )
      return null;
    if (
      cp >= 0xfe00 &&
      cp <= 0xfe0f &&
      !/\p{Extended_Pictographic}/u.test(String.fromCodePoint(prevCp || 0))
    )
      return null;
    prevCp = cp;
    if (
      cp === 0x00a0 ||
      (cp >= 0x2000 && cp <= 0x200a) ||
      cp === 0x202f ||
      cp === 0x205f ||
      cp === 0x3000 ||
      (cp >= 0xfdd0 && cp <= 0xfdef) ||
      (cp & 0xfffe) === 0xfffe ||
      (cp >= 0x1d173 && cp <= 0x1d182)
    ) {
      return null;
    }
  }
  // ПАQ230: длина в символах (кодовых точках), не в UTF-16 единицах.
  if (!trimmed || trimmed.length > NICKNAME_MAX * 2 || [...trimmed].length > NICKNAME_MAX)
    return null;
  if (hasForbiddenChar(trimmed) || !hasVisibleChar(trimmed)) return null;
  return trimmed;
}

// Регион: только eu/na/asia (apiHost/wotApiHost знают ровно эти три).
// Регистр и пробелы нормализуем — валидные значения из UI не ломаются.
// П28JC-ZS07: legacy com — историческое имя NA, канонизируется в na
// на границе, как web, недавние ники и apiHost; ru/мусор — отказ.
function validateRegion(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase().replace(/^com$/, 'na');
  return REGIONS.includes(normalized) ? normalized : null;
}

// Короткие текстовые настройки (aiModel, widgetDisplay): строка с
// лимитом длины; сверх лимита — обрезка, а не отказ (это не
// идентификатор аккаунта, молчаливая обрезка безопасна). Не строка,
// пустая/пробельная и не влезающая в лимит целиком первым символом —
// null (ПАQ230): вызывающий сохраняет прежнее значение, а не затирает
// его пустотой.
// Секрет-форма (групповой ключ и подписанный секрет) скрывается тем же
// скрабом, что подписи копируемой статистики (ZJV03); невидимки здесь
// не вырезаются — их по-прежнему отклоняет валидация ниже.
// biome-ignore format: компактно, regex как в widget-stats-text
function scrubSecretShortText(v) { return String(v).replace(/(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g, '[скрыто: ключ]').replace(/(?<![\p{L}\d_-])((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|код(?:\s+активации)?|токен|секрет|пароль|api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code)["']?\s*(?:[:=]|->|=>|\s+(?:is|это)\s+|\s+))(?!(?:\[(?:скрыто|redacted)|required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|скрыто)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1[скрыто]'); }
function validateShortText(value, maxLength) {
  /* Ф31-ZLJ03 секрет скрыт */
  if (typeof value !== 'string') return null;
  if (
    maxLength !== undefined &&
    !(typeof maxLength === 'number' && Number.isFinite(maxLength) && maxLength > 0)
  ) {
    return null;
  }
  const max = maxLength === undefined ? 128 : Math.floor(maxLength);
  if (max < 1) return null;
  // JZ12-230: сырой кап до trim/flatten мегабайтной строки: короткий
  // текст настройки в 1M+ символов — мусор (null, прежнее значение
  // сохраняется), а не обрезка ценой flatten всей строки.
  if (value.length > 1000000) return null;
  const trimmed = scrubSecretShortText(value.trim()); /* Ф31-ZLJ03 до обрезки */
  if (!trimmed) return null;
  // П28OO28DH-OO08: ведущий combining/модификатор оттенка — невидимая
  // голова короткой настройки, как в нике (JW14/DV7).
  if (/[\p{M}\p{Emoji_Modifier}]/u.test(String.fromCodePoint(trimmed.codePointAt(0)))) return null;
  // FU1-230: нестандартный пробел внутри (NBSP/U+1680/em-space) —
  // спуфинг разделителя в короткой настройке; обычный пробел законен.
  if (/[^\S ]/.test(trimmed)) return null;
  // ПEN3-230 (EN11): лимит в кодовых точках, как ник (ПАQ230), а не в
  // UTF-16 единицах; FU7: обрезка по графемам — флаг/ZWJ-эмодзи не
  // разрезается на lone regional indicator. Хвостовой пробел убирается.
  // IV02-230: сегментируем только голову под лимит, не 100k целиком.
  // JW09-230: forbidden/visible проверяем только на голове, которая
  // может попасть в результат: хвост за обрезкой не сохраняется, а
  // скан 2M combining до капа стоил секунды.
  const head = trimmed.slice(0, (max + 8) * 32);
  if (hasForbiddenChar(head)) return null;
  // JZ12-230: сегментируем лениво и останавливаемся после max+1
  // графем: spread всей головы аллоцировал тысячи segment-объектов.
  const parts = [];
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    for (const seg of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(head)) {
      parts.push(seg.segment);
      if (parts.length > max) break;
    }
  } else {
    for (const ch of head) {
      parts.push(ch);
      if (parts.length > max) break;
    }
  }
  // JW08-230: голова кончилась раньше текста, а графем в ней не
  // больше лимита — значит взятая графема разрезана границей окна
  // (одна графема длиннее ~32 единиц): честный null, а не молча
  // усечённая графема в сохранённой настройке.
  if (trimmed.length > head.length && parts.length <= max) return null;
  const out = parts.slice(0, max).join('').trimEnd();
  return out === '' || !hasVisibleChar(out) ? null : out;
}

// JZ13-230: exports заморожен, как у ipc-* модулей (геттер REGIONS живёт).
// П29OQ29: вложенные настройки импорта снимаются один раз до валидации
// (JV08-230); бросающий геттер — null снимка и честный skipped (JV10-230).
function snapImportFields(v, keys) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  let ks = keys;
  try {
    if (!ks) ks = Object.keys(v);
  } catch (_e) {
    return null;
  }
  const s = {};
  for (const k of ks) {
    try {
      // DH0054D17-ZLL05: __proto__/constructor/prototype — собственные
      // ключи снимка через defineProperty, прототип не подменяется и
      // чужие значения через наследование не читаются.
      Object.defineProperty(s, k, {
        value: v[k],
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } catch (_e) {
      return null;
    }
  }
  return s;
}
function snapImportQuad(a) {
  if (!Array.isArray(a)) return null;
  let len;
  try {
    len = a.length;
  } catch (_e) {
    return null;
  }
  if (len !== 4) return null;
  const s = [];
  for (let i = 0; i < 4; i++) {
    try {
      s.push(a[i]);
    } catch (_e) {
      s.push(undefined);
    }
  }
  return s;
}

module.exports = Object.freeze({
  // Копия на каждое чтение: мутация снаружи не трогает валидацию
  // (внутренний список заморожен). ПDO12-230: копия заморожена, но
  // мутаторы — тихие no-op (ПDK4): push('ru') не меняет валидацию и
  // не бросает TypeError вызывающему, как обычная замороженная копия.
  get REGIONS() {
    const copy = REGIONS.slice();
    // FD22: тихие no-op мутаторы возвращают то же, что настоящий
    // массив (sort/reverse/fill/copyWithin — массив, splice — [],
    // pop/shift — undefined), а не длину на всё.
    const noOps = {
      push: () => copy.length,
      unshift: () => copy.length,
      pop: () => undefined,
      shift: () => undefined,
      splice: () => [],
      sort: (cmp) => Object.freeze(copy.slice().sort(cmp)),
      reverse: () => Object.freeze(copy.slice().reverse()),
      fill: () => copy,
      copyWithin: () => copy,
    };
    for (const m of Object.keys(noOps)) {
      Object.defineProperty(copy, m, {
        value: noOps[m],
        writable: false,
        enumerable: false,
        configurable: false,
      });
    }
    return Object.freeze(copy);
  },
  NICKNAME_MAX,
  validateNickname,
  validateRegion,
  validateShortText,
  hasForbiddenChar,
  hasVisibleChar,
  snapImportFields,
  snapImportQuad,
});
