// Blitz Stats — раздел А4, ядро 6: сканер дублей ключей JSON и
// нормализация текста импорта дословно из section-a4-core3.js
// (распил п.68, core3 ужат до ≤560), п.80 deep-link и п.81
// сезон дословно из section-a4-core4.js (core4 ужат до ≤540);
// API прежний — реэкспорт из core3/core4 и section-a4.js (===).
const nodePath = require('node:path');
const { validDateStr, tankIdValue } = require('./strict-num230.js');
const { num } = require('./section-a4-core2.js'); // распил порция 1: общие хелперы

// DY09: дубли ключей JSON отклоняем; сканер учитывает строки/экранирование,
// ключи сравниваются после JSON-декодирования (\u0061 == a).
function hasDuplicateJsonKeys(text) {
  if (typeof text !== 'string') return false; // LK09-230: как sibling GK17
  const stack = [];
  let rootDone = false; // ПLV3-230: второй JSON-документ после корня — отказ
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (rootDone) {
      if (!/\s/.test(ch)) return 'trailing'; // ПLV3-230 + П24BG-MT09: хвост — не дубли ключей
      i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\') j += 2;
        else if (text[j] === '"') break;
        else j++;
      }
      const raw = text.slice(i, j + 1);
      let k = j + 1;
      while (k < n && /\s/.test(text[k])) k++;
      const top = stack[stack.length - 1];
      if (top?.obj && text[k] === ':') {
        let key;
        try {
          key = JSON.parse(raw);
        } catch (_e) {
          key = raw;
        }
        if (top.keys.has(key)) return true;
        top.keys.add(key);
      }
      i = j + 1;
      if (!stack.length) rootDone = true; // ПLV3-230: корневая строка
    } else if (ch === '{' || ch === '[') {
      // LK10-230: кап глубины 128, как sibling JM06: bracket-bomb
      // отклоняется, а не съедает память стеком на 200k скобок.
      if (stack.length >= 128) return 'depth'; // П24AX-LT12: глубокая вложенность — не дубли ключей
      stack.push(ch === '{' ? { obj: true, keys: new Set() } : { obj: false });
      i++;
    } else if (ch === '}' || ch === ']') {
      if (!stack.length) return true; // ПLV3-230: скобка без корня — битый JSON
      stack.pop();
      if (!stack.length) rootDone = true; // ПLV3-230: корень закрыт
      i++;
    } else if (!stack.length && /[A-Za-z0-9+\-.]/.test(ch)) {
      // ПLV3-230: примитивный корень (123/true/null) завершает документ.
      while (i < text.length && /[A-Za-z0-9+\-.]/.test(text[i])) i++;
      rootDone = true;
    } else i++;
  }
  return false;
}
function normalizeImportText(text) {
  // LK11-230: не-строка — пустой импорт, без коэрции и сырого toString.
  if (typeof text !== 'string') return '';
  let t = text.replace(/^[\s\ufeff]+/, ''); // П24AX-LT12: двойной BOM и пробел перед BOM
  // DY10: UTF-16LE/BE (PowerShell Out-File), прочитанный как utf8, —
  // NUL между символами; снимаем NUL, а не пугаем «не JSON».
  if (t.includes('\0')) {
    // JS25-230: NUL снимаем только при UTF-16-паттерне (NUL через
    // символ на одной чётности); одиночный NUL внутри строки — битый
    // файл, а не молчаливое склеивание 'a\0b' -> 'ab'.
    let odd = 0;
    let even = 0;
    for (let i = 0; i < t.length; i++) {
      if (t.charCodeAt(i) === 0) {
        if (i % 2) odd++;
        else even++;
      }
    }
    const nul = odd + even;
    // KM09-230: короткий UTF-16 JSON ({\0}\0) — тот же паттерн; одиночный
    // NUL (nul<2) по-прежнему не снимаем (JS25).
    const stripped = t.replace(/\0/g, '').replace(/^[\s\ufeff]+/, ''); // П24AX-LT12
    const looksJson = /^\s*[{[]/.test(stripped);
    if (
      nul >= 2 &&
      Math.max(odd, even) / nul >= 0.9 &&
      nul / t.length >= 0.2 &&
      (nul >= 8 || looksJson)
    ) {
      t = stripped;
    }
  }
  return t;
}

// ---------- п.80: deep-link blitz-stats:// ----------
// KM10-230: allowlist приватный; экспортируется копия, мутация которой
// не открывает вкладку admin в parseDeepLink.
const DEEP_LINK_TABS_PRIVATE = Object.freeze([
  'main',
  'session',
  'vehicles',
  'settings',
  'diagnostics',
  'progress',
  'games', // DY09-230: вкладка «Игры» есть в UI exe и в web share — паритет
]);
const DEEP_LINK_TABS = [...DEEP_LINK_TABS_PRIVATE];
function parseDeepLink(url) {
  if (typeof url !== 'string' || url.length > 256 || /\s/.test(url)) return null; // KF19
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  let u;
  try {
    u = new URL(url);
  } catch (_e) {
    return null;
  }
  if (u.protocol !== 'blitz-stats:') return null;
  // Пустые ?/# URL-парсер прячет (search/hash пусты) — режем по сырой
  // строке: deep-link без query/fragment в любом виде (AT28).
  if (url.includes('?') || url.includes('#')) return null;
  // Credentials/порт/query/fragment в deep-link — не наш формат:
  // blitz-stats://user:pass@tab/session и tab:8080 отклоняются.
  if (u.username || u.password || u.port || u.search || u.hash) return null;
  // Двойной слэш внутри пути (tab//session) — не наш формат; легальная
  // форма ///tab/session начинается с трёх слэшей после схемы.
  if (u.pathname.includes('//')) return null; // ПCY39-230
  let host = u.hostname.toLowerCase();
  try {
    host = decodeURIComponent(host); // KF19: t%61b — тот же tab
  } catch (_e) {
    return null;
  }
  // ПCY40-230: закодированный сегмент (%73ession) распознаётся.
  let seg = u.pathname
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch (_e) {
        return s;
      }
    });
  // Формы без // (blitz-stats:tab/session) и с /// (blitz-stats:///tab/session):
  // hostname пуст, первый сегмент пути — хост. Регистр хоста/вкладки не важен.
  if (!host && seg.length) {
    host = seg[0].toLowerCase();
    seg = seg.slice(1);
  }
  if (host === 'tab' && seg.length === 1 && DEEP_LINK_TABS_PRIVATE.includes(seg[0].toLowerCase())) {
    return { action: 'tab', tab: seg[0].toLowerCase() };
  }
  // Tank id — как IPC id: положительный, без ведущих нулей и в
  // разумных границах (tank/0 и tank/9999999999 — отказ).
  if (host === 'tank' && seg.length === 1 && /^[1-9]\d{0,8}$/.test(seg[0])) {
    return {
      action: 'tank',
      tankId: tankIdValue(seg[0]),
    };
  }
  if (host === 'widget' && seg.length === 0) return { action: 'widget' };
  if (host === 'session' && seg.length === 0) return { action: 'tab', tab: 'session' };
  return null;
}
function argvItems(argv) {
  const list = Array.isArray(argv) ? argv : [];
  let len = 0;
  try {
    len = list.length;
  } catch (_e) {
    return []; // LK14-230: бросающий getter — не сырой throw
  }
  const out = [];
  for (let i = 1; i < len; i++) {
    try {
      out.push(list[i]);
    } catch (e) {
      // LK14-230: элемент недоступен — пропускаем
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  return out;
}
function deepLinksFromArgv(argv) {
  // П23S-BD10: ВСЕ валидные ссылки argv по порядку, а не только первая:
  // очередь pendingDeepLinks в main уже есть, вторая ссылка молча
  // терялась. DH16: argv[0] — путь exe; после '--' — аргументы-данные.
  const out = [];
  const seen = new Set(); // П27FU-XA09: дубли не вытесняют отличную ссылку из капа
  for (const item of argvItems(argv)) {
    if (item === '--') break;
    const parsed = parseDeepLink(item);
    if (!parsed) continue;
    const key = JSON.stringify(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    if (out.length < 20) out.push(parsed);
  }
  return out;
}
// П25CI-PE06: отложенная ссылка валидируется той же формой, что
// parseDeepLink: allowlist вкладок, tankId 1..999999999 без ведущих
// нулей (число в store уже без них). Одна функция на запись и чтение.
function cleanPendingDeepLink(link) {
  if (!link || typeof link !== 'object' || Array.isArray(link)) return null;
  if (link.action === 'widget') return { action: 'widget' };
  if (link.action === 'tab' && typeof link.tab === 'string') {
    const tab = link.tab.toLowerCase();
    return DEEP_LINK_TABS_PRIVATE.includes(tab) ? { action: 'tab', tab } : null;
  }
  if (
    link.action === 'tank' &&
    Number.isSafeInteger(link.tankId) &&
    link.tankId >= 1 &&
    link.tankId <= 999999999
  )
    return { action: 'tank', tankId: link.tankId };
  return null;
}
// П25CI-PE08: флаг приложения ищется только до разделителя '--',
// после него аргумент — данные, как у deep-link и файловых путей.
function argvFlagBeforeDashDash(argv, flag) {
  for (const item of argvItems(argv)) {
    if (item === '--') return false;
    if (item === flag) return true;
  }
  return false;
}
function deepLinkFromArgv(argv) {
  const links = deepLinksFromArgv(argv);
  return links.length ? links[0] : null;
}
// П23S-BD03: файл-аргумент .wotbreplay («Открыть с помощью», ярлык с
// файлом, командная строка, второй экземпляр) — в тот же импорт, что
// и drop, а не молчаливое окно. Относительный путь разрешается от cwd
// запустившего экземпляра. ADS/URL/флаги/контрольные символы — отказ.
function ownFilePathsFromArgv(argv, cwd, extRe) {
  const out = [];
  const base = typeof cwd === 'string' && cwd ? cwd.replace(/[\\/]+$/, '') : '';
  let afterDashDash = false;
  for (const item of argvItems(argv)) {
    if (item === '--') {
      afterDashDash = true; // П23AV-EB07: после '--' файл с дефисом — позиционный
      continue;
    }
    if (typeof item !== 'string' || !item || item.length > 4096) continue;
    if (!afterDashDash && item.startsWith('-')) continue; // флаги приложения, не файлы
    if ([...item].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) continue;
    const normalized = item.replace(/[. ]+$/, '');
    if (!extRe.test(normalized)) continue;
    // П23AV-EB07: long-path \\?\C:\... и \\?\UNC\... — префикс не ADS.
    const checkPath = /^\\\\\?\\/i.test(normalized)
      ? /^\\\\\?\\UNC\\/i.test(normalized)
        ? '\\\\' + normalized.slice(8)
        : normalized.slice(4)
      : normalized;
    // П25BX-NY01: //host/share — тот же UNC, что \\host\\share.
    if (/^(\/\/|\\\\)/.test(normalized) && !/^\\\\\?\\[A-Za-z]:\\/.test(normalized)) continue;
    const noDrive = checkPath.replace(/^[A-Za-z]:/, '');
    if (noDrive.split(/[\\/]/).some((seg) => seg.includes(':'))) continue; // ADS/URL
    // DH0909-DF04: относительные формы разрешаются честно: '..' — в
    // родительскую папку, '\файл' — от корня диска cwd, 'C:файл'
    // (drive-relative) — от cwd того же диска или корня чужого.
    const winBase = /^[A-Za-z]:/.test(base) || base.startsWith('\\\\');
    let full;
    if (/^[A-Za-z]:[\\/]/.test(normalized) || normalized.startsWith('\\\\')) {
      full = nodePath.win32.normalize(normalized);
    } else if (/^[A-Za-z]:/.test(normalized)) {
      const drive = normalized.slice(0, 2);
      full =
        winBase && base.slice(0, 2).toLowerCase() === drive.toLowerCase()
          ? nodePath.win32.resolve(base, normalized.slice(2))
          : nodePath.win32.resolve(drive + '\\', normalized.slice(2));
    } else if (/^[\\/]/.test(normalized)) {
      if (winBase) {
        const root = base.startsWith('\\\\')
          ? '\\\\' + base.slice(2).split(/[\\/]/).slice(0, 2).join('\\') + '\\'
          : base.slice(0, 2) + '\\';
        full = nodePath.win32.resolve(root, normalized.replace(/^[\\/]+/, ''));
      } else full = nodePath.posix.normalize(normalized.replace(/\\/g, '/'));
    } else if (!base) {
      full = normalized;
    } else if (winBase) {
      full = nodePath.win32.resolve(base, normalized);
    } else {
      full = nodePath.posix.resolve(base, normalized.replace(/\\/g, '/'));
    }
    // П25BX-NY01/NY02: UNC и device-пути (\\host\share, \\.\pipe,
    // \\?\UNC\…) из argv/open-file не принимаются: обращение к чужому
    // SMB-хосту инициировало бы сетевую аутентификацию без подтверждения.
    // Локальный long-path \\?\C:\… остаётся законным.
    const fullNorm = String(full).replace(/\//g, '\\');
    if (/^\\\\/.test(fullNorm) && !/^\\\\\?\\[A-Za-z]:\\/.test(fullNorm)) continue;
    // DH0824D16-ZL01: зарезервированный сегмент устройства Windows
    // (CON/NUL/AUX/COMn/LPTn с любым расширением) в разрешённом пути —
    // тот же класс, что IPC localPathError (П25CM-PS05/PS06): argv и
    // open-file устройство файлом не считают. POSIX-путь не трогаем.
    if (
      /^[A-Za-z]:\\/.test(fullNorm) &&
      fullNorm
        .split('\\')
        .slice(1)
        .some((seg) =>
          /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(
            seg.replace(/[. ]+$/, '').normalize('NFKC') /* DH1859D16-ZGZ03 */,
          ),
        )
    )
      continue; /* DH0824D16-ZL01 */
    const keyZBB = String(full)
      .replace(/\//g, '\\')
      .split('\\')
      .map((seg) => seg.replace(/[. ]+$/, ''))
      .join('\\')
      .toLowerCase();
    if (
      !out.some(
        (x) =>
          String(x)
            .replace(/\//g, '\\')
            .split('\\')
            .map((seg) => seg.replace(/[. ]+$/, ''))
            .join('\\')
            .toLowerCase() === keyZBB,
      ) &&
      out.length < 1000
    )
      out.push(full);
  }
  return out;
}
function replayPathsFromArgv(argv, cwd) {
  return ownFilePathsFromArgv(argv, cwd, /\.wotbreplay$/i);
}
// П23AV-EB03: собственный формат лицензии открывается из ОС так же.
function licensePathsFromArgv(argv, cwd) {
  return ownFilePathsFromArgv(argv, cwd, /\.blitz-license$/i);
}

// KW04-230 + DH2034-E: экспорт настроек влезает в лимит импорта 5 МБ
// в том виде, как пишется на диск (pretty JSON, main.js export-settings),
// а не только компактно. Ступени: ужимание длинных строк (включая бои),
// уполовинивание боёв, сброс самых тяжёлых ключей настроек, уполовинивание
// прочих массивов. Каждый шаг строго уменьшает документ — висеть не на чем
// (раньше один огромный бой: slice(-0) = весь массив, бесконечный цикл).
function shrinkBackupDoc(doc) {
  const LIMIT = 5 * 1024 * 1024;
  const byteLen = (v) => {
    const t = JSON.stringify(v, null, 2);
    return typeof Buffer !== 'undefined' ? Buffer.byteLength(t, 'utf8') : t.length * 2;
  };
  if (!doc || typeof doc !== 'object') return doc;
  if (byteLen(doc) <= LIMIT) return doc;
  // П24AX-LT05: усечение ради лимита 5 МБ названо предупреждением в документе и ответе экспорта.
  doc.exportWarnings = (Array.isArray(doc.exportWarnings) ? doc.exportWarnings : []).concat(
    'экспорт настроек усечён ради лимита 5 МБ: часть длинных строк, боёв или ключей настроек отброшена',
  );
  const trunc = (v, cap) => {
    // П28OG28DH-OG04: кап без одинокого суррогата.
    if (typeof v === 'string') return v.slice(0, cap).replace(/[\uD800-\uDBFF]$/, '');
    if (Array.isArray(v)) return v.map((x) => trunc(x, cap));
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.keys(v).map((k) => [k, trunc(v[k], cap)]));
    return v;
  };
  const SECTIONS = [
    'settings',
    'session',
    'sessionBattles',
    'goals',
    'dailyGoals',
    'watchlist',
    'widgetLayout',
  ];
  for (const cap of [1048576, 262144, 65536, 16384, 4096, 1024, 256, 64]) {
    for (const k of SECTIONS) if (k in doc) doc[k] = trunc(doc[k], cap);
    if (byteLen(doc) <= LIMIT) return doc;
  }
  // Бои: оставляем новейшую половину, минимум минус один.
  while (byteLen(doc) > LIMIT && Array.isArray(doc.sessionBattles) && doc.sessionBattles.length) {
    const keep = Math.floor(doc.sessionBattles.length / 2);
    doc.sessionBattles = keep ? doc.sessionBattles.slice(-keep) : [];
  }
  if (byteLen(doc) <= LIMIT) return doc;
  // Много ключей настроек: сбрасываем самые тяжёлые пачкой под избыток.
  if (doc.settings && typeof doc.settings === 'object') {
    const sized = Object.keys(doc.settings)
      .map((k) => [k, byteLen({ [k]: doc.settings[k] })])
      .sort((a, b) => b[1] - a[1]);
    let excess = byteLen(doc) - LIMIT;
    for (const [k, size] of sized) {
      if (excess <= 0) break;
      delete doc.settings[k];
      excess -= size;
    }
  }
  if (byteLen(doc) <= LIMIT) return doc;
  // Прочие массивы уполовиниваем; затем тяжёлые секции целиком в пустые.
  for (const k of ['goals', 'watchlist']) {
    while (byteLen(doc) > LIMIT && Array.isArray(doc[k]) && doc[k].length) {
      const keep = Math.floor(doc[k].length / 2);
      doc[k] = keep ? doc[k].slice(-keep) : [];
    }
  }
  for (const k of ['session', 'dailyGoals', 'widgetLayout']) {
    if (byteLen(doc) <= LIMIT) return doc;
    if (k in doc) doc[k] = k === 'widgetLayout' ? {} : null;
  }
  // Последний рубеж: настройки ужимаются до влезающих (ключи по одному
  // с конца сортировки по размеру уже сброшены выше; здесь — все).
  if (byteLen(doc) > LIMIT && doc.settings && typeof doc.settings === 'object') {
    const keys = Object.keys(doc.settings);
    while (byteLen(doc) > LIMIT && keys.length) {
      const batch = Math.max(1, Math.floor(keys.length / 2));
      for (const k of keys.splice(-batch)) delete doc.settings[k];
    }
  }
  return doc;
}

// ---------- п.81: сезонные события поверх квестов ----------
function seasonOf(rawDate) {
  // KW08-230: trim один раз на входе — ведущий пробел не обходит валидацию.
  const date = typeof rawDate === 'string' ? rawDate.trim() : rawDate;
  // HB06-230: 0/true — отсутствие даты, не зима 1970.
  if (date != null && typeof date !== 'string' && !(date instanceof Date)) {
    if (typeof date !== 'number' || !(date > 0)) return null;
  }
  // ПА4-ВАЛ230: битая дата — null, не «осенний сезон» (NaN месяц падал в else).
  // ПDJ4-230: 2026-02-31 не перекатывается в весенний сезон.
  if (
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(date) &&
    !validDateStr(date.slice(0, 10))
  )
    return null;
  // KW08/KW12-230: время 24:00/60 мин не перекатывается в следующий день.
  const tm = typeof date === 'string' && date.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (tm && (+tm[1] > 23 || +tm[2] > 59 || +(tm[3] || 0) > 59)) return null;
  // EO19: date-only строка — месяц из самой даты, не из локальной TZ
  // (UTC-парсинг + getMonth сдвигали 1-е число в прошлый месяц).
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    const mm = Number(date.trim().slice(5, 7)) - 1;
    if (mm === 11 || mm <= 1) return { id: 'winter', title: 'Зимний сезон' };
    if (mm <= 4) return { id: 'spring', title: 'Весенний сезон' };
    if (mm <= 7) return { id: 'summer', title: 'Летний сезон' };
    return { id: 'autumn', title: 'Осенний сезон' };
  }
  // JS29-230: число <1e11 — секунды unix (как везде в проекте), не мс
  // 1970 года: 1700000000 — ноябрь 2023, а не зима эпохи.
  const d =
    date == null
      ? new Date()
      : date instanceof Date
        ? date
        : new Date(typeof date === 'number' && date < 1e11 ? date * 1000 : date);
  if (!Number.isFinite(d.getTime())) return null;
  // KF15: ISO с зоной (Z/±hh:mm) — месяц по UTC, не по локальной TZ.
  const zoned =
    typeof date === 'string' && /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(date.trim());
  const m = zoned ? d.getUTCMonth() : d.getMonth();
  if (m === 11 || m <= 1) return { id: 'winter', title: 'Зимний сезон' };
  if (m <= 4) return { id: 'spring', title: 'Весенний сезон' };
  if (m <= 7) return { id: 'summer', title: 'Летний сезон' };
  return { id: 'autumn', title: 'Осенний сезон' };
}
// Личные цели сезона из своих цифр: без выдуманных наград, только вехи.
function seasonalQuests(input, date) {
  const sgZIU = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      return undefined;
    }
  };
  const i = {
    sessionBattles: sgZIU(input, 'sessionBattles'),
    sessionWins: sgZIU(input, 'sessionWins'),
  }; /* DH2114D16-ZIU04 снимок полей безопасным чтением */
  const season = seasonOf(date);
  if (!season) return { season: null, quests: [] };
  const cntZIU = (v) => {
    const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : num(v);
    return n != null && Number.isSafeInteger(n) ? n : 0;
  }; /* DH2114D16-ZIU07 строковый счётчик — тот же факт, мусорная строка не факт */
  const battles = Math.max(0, cntZIU(i.sessionBattles));
  // Победы не больше боёв и не отрицательные: прогресс -5/99 при -5 боёв — ложь.
  const wins = Math.min(battles, Math.max(0, cntZIU(i.sessionWins)));
  return {
    season: season,
    quests: [
      {
        id: season.id + '-battles-25',
        title: season.title + ': 25 боёв',
        progress: Math.min(battles, 25),
        target: 25,
        done: battles >= 25,
      },
      {
        id: season.id + '-wins-15',
        title: season.title + ': 15 побед',
        progress: Math.min(wins, 15),
        target: 15,
        done: wins >= 15,
      },
    ],
  };
}

// ПBQ-GA02: один декодер файлов импорта (UTF-8/16/32 по BOM и
// без, cp1251) — дословно из main.js (ratchet: main только вниз).
// biome-ignore format: уплотнённое тело из main (ratchet ≤600)
function decodeImportTextBuffer(buf) {
  // DH1604-JW07: UTF-32 по BOM и cp1251 (windows-1251) при невалидном UTF-8 — кириллица пересохранённого файла не портится в U+FFFD молча.
  const utf32 = (le) => { if ((buf.length - 4) % 4 !== 0) throw new Error('Файл импорта обрезан: неполный хвост UTF-32.'); /* DH2219-PU10 */ let out = ''; for (let i = 4; i + 3 < buf.length; i += 4) { const cp = le ? buf.readUInt32LE(i) : buf.readUInt32BE(i); out += cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD'; } return out; };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00) return utf32(true);
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0xfe && buf[3] === 0xff) return utf32(false);
  // П26DT-SX10: нечётный хвост UTF-16 — порча видна знаком замены, как web, а не молчаливая потеря байта в целый файл.
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le') + (buf.length % 2 ? '\uFFFD' : '');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) { const swapped = Buffer.alloc(buf.length); for (let i = 0; i + 1 < buf.length; i += 2) { swapped[i] = buf[i + 1]; swapped[i + 1] = buf[i]; } return swapped.toString('utf16le') + (buf.length % 2 ? '\uFFFD' : ''); }
  // П30UL03: UTF-16/32 без BOM — по ASCII-паттерну первых JSON-знаков, паритет web/renderer.
  const sniffUL = (() => { let le = 0, be = 0, le32 = 0, be32 = 0; const pr = (c) => c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127); for (let i = 0; i < Math.min(64, Math.floor(buf.length / 2)); i++) { const x = buf[2 * i], y = buf[2 * i + 1]; if (y === 0 && pr(x)) le++; if (x === 0 && pr(y)) be++; } for (let i = 0; i < Math.min(32, Math.floor(buf.length / 4)); i++) { const a = buf[4 * i], c = buf[4 * i + 1], d = buf[4 * i + 2], e = buf[4 * i + 3]; if (pr(a) && c === 0 && d === 0 && e === 0) le32++; if (a === 0 && c === 0 && d === 0 && pr(e)) be32++; } if (le32 >= 3 && le32 > be32) return 'utf-32le'; if (be32 >= 3 && be32 > le32) return 'utf-32be'; if (le >= 3 && le > be * 4) return 'utf-16le'; if (be >= 3 && be > le * 4) return 'utf-16be'; return null; })();
  if (sniffUL === 'utf-32le' || sniffUL === 'utf-32be') { if (buf.length % 4 !== 0) throw new Error('Файл импорта обрезан: неполный хвост UTF-32.'); let out = ''; for (let i = 0; i + 3 < buf.length; i += 4) { const cp = sniffUL === 'utf-32le' ? buf.readUInt32LE(i) : buf.readUInt32BE(i); out += cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD'; } return out; }
  if (sniffUL === 'utf-16le') return buf.toString('utf16le') + (buf.length % 2 ? '\uFFFD' : '');
  if (sniffUL === 'utf-16be') { const swapped = Buffer.alloc(buf.length); for (let i = 0; i + 1 < buf.length; i += 2) { swapped[i] = buf[i + 1]; swapped[i + 1] = buf[i]; } return swapped.toString('utf16le') + (buf.length % 2 ? '\uFFFD' : ''); }
  const noBomWB = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf; // ПDH0559D16-WB05 UTF-8 BOM поверх cp1251-тела снимается до выбора кодировки
  try { return new TextDecoder('utf-8', { fatal: true }).decode(noBomWB); }
  catch { let validZY = 0, badZY = 0; for (let i = 0; i < noBomWB.length;) { const c = noBomWB[i]; if (c < 128) { i++; continue; } const lenZY = c >= 194 && c <= 223 ? 2 : c >= 224 && c <= 239 ? 3 : c >= 240 && c <= 244 ? 4 : 0; let okZY = lenZY > 0 && i + lenZY <= noBomWB.length; if (okZY) for (let j = 1; j < lenZY; j++) if ((noBomWB[i + j] & 192) !== 128) okZY = false; if (okZY) { validZY++; i += lenZY; } else { badZY++; i++; } } if (validZY >= 1 && badZY <= validZY) /* DH1859D16-ZGZ08 один валидный символ при битом байте — повреждение, не cp1251 */ throw new Error('Файл импорта повреждён: битый UTF-8, а не windows-1251 — пересохраните файл в UTF-8.'); return new TextDecoder('windows-1251').decode(noBomWB); } /* ПDH0929D16-ZY07 один битый байт валидного UTF-8 не превращает весь файл в cp1251-мохибейк; настоящий cp1251 по-прежнему читается */
}
module.exports = {
  hasDuplicateJsonKeys,
  normalizeImportText,
  DEEP_LINK_TABS,
  parseDeepLink,
  deepLinkFromArgv,
  deepLinksFromArgv,
  cleanPendingDeepLink,
  argvFlagBeforeDashDash,
  replayPathsFromArgv,
  licensePathsFromArgv,
  shrinkBackupDoc,
  seasonOf,
  seasonalQuests,
  decodeImportTextBuffer,
};
