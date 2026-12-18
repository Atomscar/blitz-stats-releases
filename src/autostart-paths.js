// autostart-paths.js — 2.3.0: чистая часть автозапуска (имена exe,
// известные 8.3-алиасы, safeGet/boolish/isExplicitOff, нормализация
// путей Windows, samePath, cleanExePath), вынесено из autostart.js
// ради ratchet ≤600 строк (четвёртая порция распила
// grandfathered-модулей). Без состояния и зависимостей;
// autostart.js реэкспортирует EXPECTED_EXE_BASENAMES/cleanExePath/
// normalizeWinPath/samePath, публичный API autostart не изменился.

// Имена exe, которые мы сами выпускаем: подсказка с таким basename
// правдоподобна, с любым другим — только при временной распаковке.
const EXPECTED_EXE_BASENAMES = Object.freeze(['blitz stats.exe', 'blitz-stats.exe']); // ПDO12-230

// Известные 8.3-алиасы системных папок: генерировать их из длинного
// имени нельзя (PROGRA~1 vs PROGRA~2 зависят от порядка создания).
const KNOWN_83 = Object.freeze({
  'progra~1': 'program files',
  'progra~2': 'program files (x86)',
  'docume~1': 'documents and settings',
  // GC01-230: наш собственный алиас известен; BLITZS~1 не равен
  // одновременно «Blitz Stats» и «Blitz Store».
  'blitzs~1': 'blitz stats',
  'blitzs~1.exe': 'blitz stats.exe',
});

// GX20-230: бросающий геттер входа — отсутствующее значение.
function safeGet(o, k) {
  try {
    return o && typeof o === 'object' ? o[k] : undefined;
  } catch (e) {
    // IZ25-230: бросающий hook не роняет safeGet.
    try {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    } catch (_hookErr) {
      return undefined;
    }
    return undefined;
  }
}
// П28NF28-NF05: бросающий геттер length Proxy-массива — пустой набор,
// а не бросок наружу (класс HQ05/EF07 закрыт и для length).
function safeArrayLength(a) {
  try {
    const n = a && typeof a === 'object' ? a.length : 0;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch (e) {
    try {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    } catch (_hookErr) {
      return 0;
    }
    return 0;
  }
}
// П28NF28-NF01: собственные аргументы записи как есть (ограниченно) —
// идентичность снятия в Electron; в Run не пишутся. null — аргументов нет.
function tokenizeEntryArgsString(s, full) {
  const out = [];
  // Фаза31-ZLM03: full — разбор для идентичности снятия без капов
  // 8192/128; обычный путь (hiddenStartArgs) капы сохраняет.
  const src = full ? String(s) : String(s).slice(0, 8192);
  let i = 0;
  while (i < src.length && (full || out.length < 128)) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) break;
    if (src.startsWith('--portable-exe=', i)) {
      let j = i + '--portable-exe='.length;
      let value = '';
      if (src[j] === '"' || src[j] === "'") {
        const q = src[j];
        j++;
        const start = j;
        while (j < src.length && src[j] !== q) j++;
        value = src.slice(start, j);
        if (j < src.length) j++;
      } else {
        const rest = src.slice(j);
        const m = /\s+--[a-z][a-z-]*\b/.exec(rest);
        const end = m ? m.index : rest.length;
        value = rest.slice(0, end).trim();
        j += end;
      }
      out.push('--portable-exe=' + value.trim());
      i = j;
      continue;
    }
    let token = '';
    while (i < src.length && !/\s/.test(src[i])) {
      const ch = src[i];
      if (ch === '"' || ch === "'") {
        i++;
        while (i < src.length && src[i] !== ch) token += src[i++];
        if (i < src.length) i++;
      } else token += src[i++];
    }
    if (token) out.push(token);
  }
  return out;
}
function rawEntryArgs(args) {
  const tokens = [];
  const push = (t) => {
    if (typeof t !== 'string') return;
    const v = t.trim();
    if (v && v.length <= 1024) tokens.push(v);
  };
  if (typeof args === 'string') tokenizeEntryArgsString(args).forEach(push);
  else if (Array.isArray(args)) {
    const len = Math.min(safeArrayLength(args), 1024);
    for (let i = 0; i < len; i++) {
      const a = safeGet(args, i);
      if (typeof a !== 'string') continue;
      const t = a.trim();
      if (!t) continue;
      if (/^--/.test(t) && /\s/.test(t)) tokenizeEntryArgsString(t).forEach(push);
      else push(t);
    }
  }
  if (!tokens.length) return null;
  const out = tokens.slice(0, 64);
  if (!out.includes('--hidden') && tokens.includes('--hidden')) out.push('--hidden');
  return out;
} /* DH2126D16-ZIX01 одна каноническая разборка форм args: строка, массив, пробелы, кап не теряет --hidden */
// Фаза31-ZLM03: аргументы для СНЯТИЯ записи — идентичность Electron
// (path+args), капы rawEntryArgs (64 / 1024 / 8192) её ломали: запись
// с 70 аргументами или длинным аргументом явным «выкл» не снималась.
// Массив — дословная копия строковых элементов, строка — полный
// разбор без капов. В Run эти аргументы не пишутся (там safeRunArgs).
function cleanupEntryArgs(args) {
  if (typeof args === 'string') {
    const tokens = tokenizeEntryArgsString(args, true);
    return tokens.length ? tokens : null;
  }
  if (!Array.isArray(args)) return null;
  const out = [];
  const len = safeArrayLength(args);
  for (let i = 0; i < len; i++) {
    const a = safeGet(args, i);
    if (typeof a === 'string') out.push(a);
  }
  return out.length ? out : null;
}
// HQ01-230: bool из синка/store — 'true'/'false'/'off'/'on', не '0'/'2026'.
function boolish(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'on', 'enabled'].includes(t)) return true;
  // JY15-230: enabled:'disabled' из синка — отключена, не активна.
  if (['false', '0', 'no', 'n', 'f', 'off', 'disabled'].includes(t)) return false; // ПDH2254D16-ZJZ03 словарь симметричен: y есть — n/f тоже отключено
  return null;
}
// GX24/HQ01-230: tombstone — true/'off'/'false', timestamp (ms) или полная ISO-дата;
// голая строка-число ('0', '2026') датой не является.
function isExplicitOff(v) {
  if (v === true) return true;
  // IZ31-230: число — только правдоподобный ms-timestamp, epoch-1 нет.
  if (typeof v === 'number') {
    return Number.isFinite(v) && v >= 946684800000 && v <= 4102444800000;
  }
  if (typeof v !== 'string') return false;
  const t = v.trim().toLowerCase();
  if (t === 'true' || t === 'off' || t === 'false') return true;
  // IV14-230: календарная дата, 2026-02-31 не tombstone.
  // IZ31-230: строка целиком, суффикс-мусор не проходит.
  const dm =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
      t,
    );
  if (!dm || !Number.isFinite(Date.parse(t))) return false;
  // JY07-230: год строки в том же диапазоне, что numeric timestamp.
  if (+dm[1] < 2000 || +dm[1] > 2100) return false;
  if (dm[4] != null && (+dm[4] > 23 || +dm[5] > 59 || (dm[6] != null && +dm[6] > 59))) {
    return false;
  }
  const probe = new Date(Date.UTC(2000, +dm[2] - 1, +dm[3]));
  probe.setUTCFullYear(+dm[1]);
  return (
    probe.getUTCFullYear() === +dm[1] &&
    probe.getUTCMonth() === +dm[2] - 1 &&
    probe.getUTCDate() === +dm[3]
  );
}

function stripOuterQuotes(p) {
  // Фаза 17: не-строка — пустое значение, как guard у родственных
  // boolish/normalizeWinPath/componentEquals, а не сырой TypeError.
  if (typeof p !== 'string') return '';
  const t = p.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).trim();
  return t;
}

// Каноническая форма пути Windows для сравнения/записи: единые
// слеши, схлопнутые разделители, разрешённые . и .., срезанный
// префикс \\?\ (и \\.\), обрезанные точки/пробелы в конце
// компонентов (Windows их игнорирует). UNC сохраняет ведущие \\.
// Возвращает null для не-строк/пустых. Регистр сохраняется, если
// не попросили lower.
function normalizeWinPath(value, lower) {
  if (typeof value !== 'string') return null;
  let p = stripOuterQuotes(value).normalize('NFC').replace(/\//g, '\\'); // IV14 NFC/NFD
  if (!p) return null;
  let unc = false;
  if (/^\\\\\?\\unc\\/i.test(p)) {
    p = '\\\\' + p.slice(8);
    unc = true;
  } else if (/^\\\\[?.]\\/.test(p)) {
    p = p.slice(4); // \\?\C:\... или \\.\C:\... — тот же локальный путь
  } else if (p.startsWith('\\\\')) {
    unc = true;
  }
  const drive = /^[A-Za-z]:/.test(p) ? p.slice(0, 2) : null;
  const rest = drive ? p.slice(2) : p;
  // ПAP-230: укоренённость — часть пути: C:foo (drive-relative),
  // \foo (root-relative) и foo (relative) — разные пути, не C:\foo.
  const rooted = drive ? rest.startsWith('\\') : p.startsWith('\\');
  const parts = [];
  for (const raw of rest.split('\\')) {
    // ПBO4-230: Windows срезает хвостовые пробелы/точки компонента ДО
    // разрешения '..': '.. ' — родитель, а не пустой компонент.
    const trimmed = /^\.\.[ ]*$/.test(raw) ? '..' : raw.replace(/[. ]+$/, '');
    if (raw === '') continue;
    // IZ34-230: ADS-двоеточие, зарезервированные имена и '...' не
    // канонизируются в обычный путь — null (fail-closed).
    if (raw.includes(':') || /[<>"|*?]/.test(raw)) return null;
    if (/^[. ]+$/.test(raw) && trimmed !== '..' && raw.replace(/ /g, '').length >= 3) return null;
    if (trimmed === '') continue;
    if (trimmed === '..') {
      // LM21-230: .. до установленной шары UNC придумывает share — null.
      if (unc && parts.length < 2) return null;
      // .. не поднимается выше корня диска и выше \\server\share.
      // IZ29-230: у относительного пути лишний .. сохраняется:
      // ../x не равен x, a/../../x — это ../x.
      const floor = unc ? 2 : 0;
      const canPop = parts.length > floor && parts[parts.length - 1] !== '..';
      if (canPop) parts.pop();
      else if (!unc && !rooted) parts.push('..');
      continue;
    }
    const comp = raw.replace(/[. ]+$/, '');
    if (!comp) continue;
    const stem = comp
      .split('.')[0]
      .replace(/[. ]+$/, '')
      .toLowerCase()
      .replace(/¹/g, '1')
      .replace(/²/g, '2')
      .replace(/³/g, '3');
    if (
      ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(stem) ||
      /^(com|lpt)[0-9]$/.test(stem) // П26DJ-RZ04
    ) {
      return null;
    }
    parts.push(lower ? comp.toLowerCase() : comp);
  }
  if (!drive && !unc && parts.length === 0) return null;
  // LM21-230: UNC без share (\\server) — не путь.
  if (unc && parts.length < 2) return null;
  const head = drive
    ? (lower ? drive.toLowerCase() : drive) + (rooted ? '\\' : '')
    : unc
      ? '\\\\'
      : rooted
        ? '\\'
        : '';
  const joined = head + parts.join('\\');
  return joined || null;
}

function is83Component(component) {
  if (typeof component !== 'string') return false;
  return /^[^.]{1,6}~\d+(\.[^.]{1,3})?$/.test(component);
}

function componentEquals(a, b) {
  // IZ33-230: регистронезависимо, как samePath.
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al === bl) return true;
  for (const [short, long] of [
    [al, bl],
    [bl, al],
  ]) {
    if (!is83Component(short)) continue;
    if (KNOWN_83[short] === long) return true;
    // GC01-230: генерированный ~1 неоднозначен (один префикс у разных
    // длинных имён): без WinAPI равны только известные алиасы выше,
    // остальные 8.3 fail-closed, а не «тот же файл».
  }
  return false;
}

// Один и тот же файл Windows во всех его формах записи.
function samePath(a, b) {
  const na = normalizeWinPath(a, true);
  const nb = normalizeWinPath(b, true);
  if (!na || !nb) return false;
  // ПAP-230: префикс (диск/UNC/укоренённость) сравнивается отдельно:
  // split+filter терял ведущий слеш и равнял relative с absolute.
  const splitPrefix = (n) => {
    const m = /^([a-z]:\\|[a-z]:|\\\\|\\)/.exec(n);
    const prefix = m ? m[1] : '';
    return { prefix, parts: n.slice(prefix.length).split('\\').filter(Boolean) };
  };
  const sa = splitPrefix(na);
  const sb = splitPrefix(nb);
  if (sa.prefix !== sb.prefix) return false;
  if (sa.parts.length !== sb.parts.length) return false;
  return sa.parts.every((comp, i) => componentEquals(comp, sb.parts[i]));
}

function sameNormalizedPath(na, nb) {
  if (!na || !nb) return false;
  const splitPrefix = (n) => {
    const m = /^([a-z]:\\|[a-z]:|\\\\|\\)/.exec(n);
    const prefix = m ? m[1] : '';
    return { prefix, parts: n.slice(prefix.length).split('\\').filter(Boolean) };
  };
  const sa = splitPrefix(na);
  const sb = splitPrefix(nb);
  if (sa.prefix !== sb.prefix || sa.parts.length !== sb.parts.length) return false;
  return sa.parts.every((comp, i) => componentEquals(comp, sb.parts[i]));
}
function baseName(p) {
  const n = normalizeWinPath(p, true);
  if (!n) return '';
  // IZ33-230: у корня диска/UNC-шары basename пустой, не 'c:'.
  const m = /^([a-z]:\\|[a-z]:|\\\\[^\\]+\\[^\\]+\\?|\\)/.exec(n);
  const rest = m ? n.slice(m[1].length) : n;
  const parts = rest.split('\\').filter(Boolean);
  return parts[parts.length - 1] || '';
}

// Путь, который разрешено писать в Run: только полностью
// квалифицированный локальный X:\...exe. Относительный,
// drive-relative (C:foo), корневой (\foo), UNC (\\server\share),
// %VAR%-пути и мусор с кавычками/управляющими символами/вайлдкардами
// отклоняются. Возвращает канонический путь (слеши, ./.. разрешены).
function cleanExePath(value) {
  if (typeof value !== 'string') return null;
  const raw = stripOuterQuotes(value);
  if (!raw || raw.length > 1024) return null;
  const body = raw.startsWith('\\\\?\\') ? raw.slice(4) : raw;
  for (const ch of body) {
    const code = ch.codePointAt(0);
    if (code < 32 || (code >= 127 && code <= 159) || ch === '"' || '<>|*?'.includes(ch))
      return null; // EQ04: C1
    // GC03/GX17-230: bidi/zero-width/невидимые метки в пути Run —
    // подмена видимого имени (061C, 2060, 00AD, variation selectors, tags).
    if (
      code === 0x00ad ||
      code === 0x034f || // LM20-230: CGJ
      (code >= 0x1d173 && code <= 0x1d182) || // LM20-230: musical format
      code === 0x061c ||
      code === 0x115f ||
      code === 0x1160 ||
      code === 0x17b4 ||
      code === 0x17b5 ||
      (code >= 0x180b && code <= 0x180e) ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x206f) ||
      code === 0x2800 ||
      code === 0x3164 ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0x0378 ||
      (code >= 0x0600 && code <= 0x0605) ||
      (code >= 0xfff0 && code <= 0xfff8) ||
      (code >= 0xe0100 && code <= 0xe01ef) ||
      (code >= 0xfe00 && code <= 0xfe0f) ||
      code === 0xfeff ||
      code === 0xffa0 ||
      (code >= 0xfff9 && code <= 0xffff) ||
      (code >= 0xe0000 && code <= 0xe007f)
    )
      return null;
  }
  // UNC и device-пути, кроме \\?\X:\, в автозапуск не пишем.
  const local = /^\\\\\?\\([A-Za-z]:[\\/].*)$/.exec(raw);
  const candidate = local ? local[1] : raw;
  if (candidate.startsWith('\\\\')) return null;
  if (!/^[A-Za-z]:[\\/]/.test(candidate)) return null;
  if (candidate.slice(2).includes(':')) return null; // ADS/второй диск
  if (/%[^%\\/]+%/.test(candidate)) return null; // IV14: %VAR% нельзя, одинокий % в папке можно
  // GC03-230: незакрытый %VAR перед разделителем — тот же placeholder,
  // не реальный путь; '100% Blitz' (IV14) при этом разрешён.
  if (/%[A-Za-z_][A-Za-z0-9_]*(?=[\\/]|$)/.test(candidate)) return null;
  const normalized = normalizeWinPath(candidate, false);
  if (!normalized || !/^[A-Za-z]:\\/.test(normalized)) return null;
  // IZ32-230: confusable — латиница+кириллица/греческий в одном
  // компоненте (Blitz Stаts с кириллической а) в Run не пишется;
  // чисто кириллическая папка пользователя при этом разрешена.
  // JY12-230: армянский/чероки/коптский/fullwidth/math — те же
  // визуальные двойники латиницы (Ա, Ꭺ, ａ), не только кириллица.
  for (const comp of normalized.split('\\')) {
    const hasLatin = /[A-Za-z]/.test(comp);
    // LM19-230: IPA (ɑ U+0251), modifier/phonetic letters (ᴬ U+1D2C)
    // и spacing modifiers — те же двойники латиницы в компоненте.
    const hasConfusable =
      /[\u0250-\u02ff\u0370-\u03ff\u0400-\u04ff\u0530-\u058f\u13a0-\u13ff\u1d00-\u1d7f\u2c80-\u2cff\uab70-\uabbf\uff21-\uff3a\uff41-\uff5a\u{1d400}-\u{1d7cb}]/u.test(
        comp,
      );
    if (hasLatin && hasConfusable) return null;
  }
  if (!/\.exe$/i.test(normalized)) return null;
  const base = baseName(normalized)
    .replace(/\.exe$/, '')
    .replace(/[. ]+$/, '');
  if (!base || base === '.' || base === '..') return null;
  // GC03-230: зарезервированные имена Windows в любом компоненте,
  // включая форму с пробелом/точкой перед расширением (con .exe).
  const reserved = normalized.split('\\').some((comp) => {
    // GX17/HQ06-230: stem до первой точки; CONIN$/CONOUT$ и COM¹/LPT²
    // (надстрочные цифры Windows тоже резервирует); компонент >255 — не путь.
    if (comp.length > 255) return true;
    const stem = comp
      .split('.')[0]
      .replace(/[. ]+$/, '')
      .toLowerCase()
      .replace(/¹/g, '1')
      .replace(/²/g, '2')
      .replace(/³/g, '3');
    return (
      ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(stem) ||
      /^(com|lpt)[0-9]$/.test(stem) // П26DJ-RZ04
    );
  });
  if (reserved) return null;
  return normalized;
}

// П28NF28: вынесено из autostart.js (ratchet ≤600). EQ01/EQ02: whitelist аргументов Run. Позиционный аргумент Electron трактует как чужое приложение, а --proxy-server/--log-file/ --host-resolver-rules и прочие флаги Chromium в автозапуске не нужны: сохраняем только собственные флаги приложения.
function safeRunArg(a) {
  if (typeof a !== 'string') return null;
  const t = a.trim();
  if (!t || t.length > 512) return null;
  if (
    [...t].some(
      (ch) => ch.charCodeAt(0) < 32 || (ch.charCodeAt(0) >= 127 && ch.charCodeAt(0) <= 159),
    )
  )
    return null;
  if (t === '--hidden') return t;
  if (t.startsWith('--portable-exe=')) {
    const clean = cleanExePath(t.slice('--portable-exe='.length));
    return clean ? '--portable-exe=' + clean : null;
  }
  return null;
}
// П28KM28-KR05: строковая форма args разбирается на аргументы до whitelist: '--hidden --portable-exe=C:\\Port\\Blitz Stats.exe' (кавычки и пробелы в пути без кавычек — значение до следующего
// флага).
function splitRunArgsString(s) {
  const out = [];
  const re =
    /["']--portable-exe=(.+?)["'](?=\s|$)|--hidden(?=[\s"']|$)|--portable-exe=(?:"([^"]*)"|'([^']*)'|(.+?)(?=\s+--[a-z][a-z-]*\b|$))/g; /* DH2229D16-ZJU06 кавычки вокруг всего токена подсказку не теряют */
  let m;
  for (m = re.exec(s.slice(0, 4096)); m && out.length < 16; m = re.exec(s.slice(0, 4096)))
    out.push(
      m[0].includes('--hidden')
        ? '--hidden'
        : '--portable-exe=' + (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim(),
    );
  return out;
}
function safeRunArgs(args) {
  const out = [];
  // JY09-230: args строкой — не пустой список (KR05: разбирается выше).
  const list = Array.isArray(args) ? args : typeof args === 'string' ? [args] : [];
  let len = 0;
  try {
    len = list.length >>> 0;
  } catch (e) {
    // ПDH2254D16-ZJZ01 бросающий hook не роняет safeRunArgs; фаза31:
    // return out вместо comment-only catch (catch-ratchet = 0).
    try {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    } catch (_hookErr) {
      return out;
    }
  }
  // HQ07: кап достигнут — дальше не сканируем.
  for (let i = 0; i < len && out.length < 16; i++) {
    const item = safeGet(list, i);
    const parts =
      typeof item === 'string' && /\s/.test(item.trim()) ? splitRunArgsString(item) : [item];
    for (const part of parts) {
      const safe = safeRunArg(part);
      if (
        safe &&
        !out.includes(safe) &&
        out.length < 16 &&
        !(safe.startsWith('--portable-exe=') && out.some((x) => x.startsWith('--portable-exe=')))
      )
        out.push(safe); // П28MJ28-MJ08: одна подсказка
    }
  }
  return out;
}

module.exports = {
  EXPECTED_EXE_BASENAMES: EXPECTED_EXE_BASENAMES,
  KNOWN_83: KNOWN_83,
  safeGet: safeGet,
  safeArrayLength: safeArrayLength,
  rawEntryArgs: rawEntryArgs,
  cleanupEntryArgs: cleanupEntryArgs, // Фаза31-ZLM03
  safeRunArgs: safeRunArgs,
  boolish: boolish,
  isExplicitOff: isExplicitOff,
  stripOuterQuotes: stripOuterQuotes,
  normalizeWinPath: normalizeWinPath,
  is83Component: is83Component,
  componentEquals: componentEquals,
  samePath: samePath,
  sameNormalizedPath: sameNormalizedPath,
  baseName: baseName,
  cleanExePath: cleanExePath,
};
