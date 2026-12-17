// widget-profiles.js — вынесено из widget-layout.js (ratchet ≤600):
// экспорт/импорт раскладки одной строкой и профили виджета. Фабрика с
// инъекцией зависимостей (normalizeLayout/layoutsEqual/defaultLayout из
// widget-layout.js), как widget-countup.js: циклического require нет,
// API widget-layout не меняется.
function createWidgetProfiles(deps) {
  if (!deps || typeof deps !== 'object') deps = {};
  const { isPlainObj, defaultLayout, LAYOUT_KEYS, normalizeLayout, layoutsEqual } = deps;
  const { MAX_PROFILES, MAX_PROFILE_NAME, EXPORT_PREFIX, EXPORT_MAX_LEN } = deps;
  // ---------- экспорт/импорт одной строкой ----------
  // BLITZW1.<base64url(JSON {v:1,layout})>.<fnv1a32 hex>
  // Чексумма ловит обрезанную/подправленную строку до применения.
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  // LG01/LG02: base64url UTF-8 чистым JS — без Buffer (паритет с web).
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64urlEncodeUtf8(str) {
    const bin = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_m, h) =>
      String.fromCharCode(parseInt(h, 16)),
    );
    let out = '';
    for (let i = 0; i < bin.length; i += 3) {
      const a = bin.charCodeAt(i);
      const b = bin.charCodeAt(i + 1);
      const d = bin.charCodeAt(i + 2);
      out += B64[a >> 2] + B64[((a & 3) << 4) | ((b || 0) >> 4)];
      if (!Number.isNaN(b)) out += B64[((b & 15) << 2) | ((d || 0) >> 6)];
      if (!Number.isNaN(d)) out += B64[d & 63];
    }
    return out;
  }
  function b64urlDecodeUtf8(str) {
    const bytes = [];
    let acc = 0;
    let bits = 0;
    for (const ch of str) {
      const v = B64.indexOf(ch);
      if (v < 0) throw new Error('bad base64url');
      acc = (acc << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 255);
      }
    }
    return decodeURIComponent(bytes.map((b) => '%' + b.toString(16).padStart(2, '0')).join(''));
  }
  function exportLayoutString(layout) {
    // DG19-230: битое присутствующее значение не экспортируется молча
    // дефолтом — пользователь поделился бы не своей раскладкой. Честный
    // отказ (throw): вызывающий в main экспортирует уже нормализованную
    // раскладку, она strict-проверку проходит. Отсутствующие ключи
    // добираются дефолтом, чужие ключи по-прежнему не попадают в строку.
    if (!isPlainObj(layout)) throw new Error('Раскладка должна быть объектом');
    const candidate = defaultLayout();
    for (const k of LAYOUT_KEYS) {
      // IH20-230: бросающий getter — кодированная русская ошибка, не сырой throw.
      let v;
      try {
        v = layout[k];
      } catch (_e) {
        throw new Error('Нельзя экспортировать раскладку: значение недоступно');
      }
      if (v !== undefined) candidate[k] = v;
    }
    const strict = normalizeLayout(candidate, true);
    if (!strict.ok) throw new Error('Нельзя экспортировать раскладку: ' + strict.error);
    const norm = strict.layout;
    const payload = b64urlEncodeUtf8(JSON.stringify({ v: 1, layout: norm }));
    return EXPORT_PREFIX + payload + '.' + fnv1a(payload);
  }
  // GO12-230: дубли ключей JSON ({"v":2,"v":1}) JSON.parse молча
  // схлопывает last-wins — строка с дублями повреждена/подделана.
  // Сканер по уже валидному JSON: ключи каждого объекта уникальны
  // после декодирования escape-форм ("v" и "\u0076" — один ключ).
  function hasDuplicateJsonKeys(text) {
    let i = 0;
    const skipWs = () => {
      while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
    };
    const readString = () => {
      const start = i;
      i++; // открывающая кавычка
      while (i < text.length) {
        if (text[i] === '\\') i += 2;
        else if (text[i] === '"') {
          i++;
          break;
        } else i++;
      }
      try {
        return JSON.parse(text.slice(start, i));
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return null;
      }
    };
    const scanValue = (depth) => {
      // LL12-230: вложенность 20k — отказ, не RangeError рекурсии.
      if (depth > 128) return true;
      skipWs();
      const c = text[i];
      if (c === '{') {
        i++;
        const keys = new Set();
        skipWs();
        if (text[i] === '}') {
          i++;
          return false;
        }
        for (;;) {
          skipWs();
          const key = readString();
          if (key === null || keys.has(key)) return true;
          keys.add(key);
          skipWs();
          i++; // ':'
          if (scanValue(depth + 1)) return true;
          skipWs();
          if (text[i] === ',') {
            i++;
            continue;
          }
          i++; // '}'
          return false;
        }
      }
      if (c === '[') {
        i++;
        skipWs();
        if (text[i] === ']') {
          i++;
          return false;
        }
        for (;;) {
          if (scanValue(depth + 1)) return true;
          skipWs();
          if (text[i] === ',') {
            i++;
            continue;
          }
          i++; // ']'
          return false;
        }
      }
      if (c === '"') {
        readString();
        return false;
      }
      while (i < text.length && !',}] \t\n\r'.includes(text[i])) i++;
      return false;
    };
    return scanValue(0);
  }
  function importLayoutString(str) {
    const fail = (error) => ({ ok: false, error: error, layout: null });
    if (typeof str !== 'string') return fail('Строка раскладки пустая');
    const text = str.replace(/[\s\u200B-\u200D\u2060\uFEFF\u00AD]+/g, ''); // П23AV-EB08 + П23BS-GC09: перенос и невидимки из чата внутри строки не ломают импорт, checksum — арбитр
    if (!text) return fail('Строка раскладки пустая');
    if (text.length > EXPORT_MAX_LEN) return fail('Строка раскладки слишком длинная');
    if (text.indexOf(EXPORT_PREFIX) !== 0) {
      return fail('Это не строка раскладки Blitz Stats (нет префикса BLITZW1.)');
    }
    const rest = text.slice(EXPORT_PREFIX.length);
    const dot = rest.lastIndexOf('.');
    if (dot <= 0) return fail('Строка раскладки обрезана (нет контрольной суммы)');
    const payload = rest.slice(0, dot);
    const sum = rest.slice(dot + 1);
    // EH18-230: checksum hex bez wzgledu na wielkosc liter (kopiowanie z czatu).
    if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[0-9a-fA-F]{8}$/.test(sum)) {
      return fail('Строка раскладки повреждена');
    }
    if (fnv1a(payload) !== sum.toLowerCase())
      return fail('Контрольная сумма не сходится — строка повреждена');
    let parsed;
    let jsonText;
    try {
      jsonText = b64urlDecodeUtf8(payload);
      parsed = JSON.parse(jsonText);
    } catch (_e) {
      return fail('Строка раскладки повреждена (не читается)');
    }
    if (hasDuplicateJsonKeys(jsonText)) {
      return fail('Строка раскладки повреждена (дубли ключей)');
    }
    if (!isPlainObj(parsed) || parsed.v !== 1 || !isPlainObj(parsed.layout)) {
      return fail('Неподдерживаемая версия строки раскладки');
    }
    for (const k of Object.keys(parsed)) {
      if (k !== 'v' && k !== 'layout') return fail('Лишние данные в строке раскладки');
    }
    const norm = normalizeLayout(parsed.layout, true);
    if (!norm.ok) return fail(norm.error);
    return { ok: true, error: null, layout: norm.layout };
  }

  // ---------- профили ----------
  // Секрет-форма (групповой ключ и подписанный секрет) скрывается тем же
  // скрабом, что подписи копируемой статистики (ZJV03); невидимки здесь
  // не вырезаются — их по-прежнему отклоняет валидация ниже.
  // biome-ignore format: компактно, regex как в widget-stats-text
  function scrubSecretProfileName(v) { return String(v).replace(/(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g, '[скрыто: ключ]').replace(/(?<![\p{L}\d_-])((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|код(?:\s+активации)?|токен|секрет|пароль|api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code)["']?\s*(?:[:=]|->|=>|\s+(?:is|это)\s+|\s+))(?!(?:\[(?:скрыто|redacted)|required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|скрыто)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1[скрыто]'); }
  function cleanProfileName(name) {
    /* Ф31-ZLJ02 секрет скрыт */
    if (typeof name !== 'string') return null;
    const n = scrubSecretProfileName(
      name.replace(/\s+/g, ' ').trim().normalize('NFC'),
    ); /* Ф31-ZLJ02 */ // ПBO7-230: NFC/NFD — один профиль
    // AF23: лимит — в кодовых точках (17 emoji = 17 символов, не 34), а
    // lone surrogate — битое имя, отказ.
    if (!n || [...n].length > MAX_PROFILE_NAME) return null;
    if (/[<>]/.test(n)) return null; // LL04-230: имя — не HTML-разметка
    if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(n))
      return null;
    // ПВИД2-229: bidi-override/isolate, zero-width и управляющие символы
    // подделывают имя профиля (визуально то же, байты другие) — отказ.
    // FJ23-230: ZWJ между пиктограммами — семейный emoji, не подделка;
    // голый/неуместный ZWJ по-прежнему запрещён блоком ниже.
    const nNoZwj = n
      .replace(/(?<=\p{Extended_Pictographic})\u200d(?=\p{Extended_Pictographic})/gu, '')
      // GO07-230: VS16 после пиктограммы (❤️) и tag-флаг после
      // 🏴 — легитимные emoji, а не подделка; вне emoji — отказ.
      .replace(/(?<=\p{Extended_Pictographic})\uFE0F/gu, '')
      .replace(/\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu, '');
    if (/\p{Cn}/u.test(n)) return null; // IS17: неприсвоенный кодпоинт — невидимка
    if (/\p{M}{3,}/u.test(n)) return null; // IS32: башня combining-знаков
    if (
      // GO07-230: все Cf (U+2061..2064, U+061C, теги U+E0020..) и
      // невидимые Mn (U+180B..180D, variation selectors) — подделка.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие и bidi-символы в имени профиля запрещены намеренно
      // biome-ignore lint/suspicious/noMisleadingCharacterClass: невидимые combining-символы ловятся по одному намеренно
      /[\p{Co}\u0000-\u001F\u007F-\u009F\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180E\u2800\u3164\uFE00-\uFE0F\uFFA0\uFFF0-\uFFFF\p{Cf}\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u.test(
        nNoZwj,
      )
    ) {
      // ПBO7-230: мягкий перенос; EH17-230: U+FFF0.. невидимые.
      return null;
    }
    // EH17-230: имя только из соединяющих знаков (combining marks)
    // невидимо — нужен хотя бы один видимый базовый знак.
    if (!/[\p{L}\p{N}\p{S}\p{P}]/u.test(n)) return null;
    return n;
  }
  // DG17-230: id профиля — одна строка без пробелов/управляющих и не
  // прототипный ключ: ' __proto__\n' профилем не становится.
  // FJ23-230: Σ/ς — одна буква в конце слова: ключ имени сворачивает
  // конечную сигму, иначе визуально те же имена не ловятся как дубли.
  // IH07/IH08-230: кириллические/греческие двойники латинских букв.
  // Пары «гомоглиф+латиница» одной строкой (ratchet).
  const CONFUSABLES = {};
  for (const pair of (
    '\u0430a \u0435e \u043eo \u0440p \u0441c \u0443y \u0445x \u0454e \u0456i \u0458j  ' +
    '\u04bbh \u0410a \u0412b \u0415e \u041ak \u041cm \u041dh \u041eo \u0420p \u0421c  ' +
    '\u0422t \u0425x \u0405s \u0406i \u0408j \u03b1a \u03b5e \u03b9i \u03bak \u03bdv  ' +
    '\u03bfo \u03c1p \u03c4t \u03c5u \u03c7x \u0391a \u0392b \u0395e \u0397h \u0399i  ' +
    '\u039ak \u039cm \u039dn \u039fo \u03a1p \u03a4t \u03a7x \u0396z \u13aaa \uab7aa  ' +
    '\u0585o \u0578n \u057du \u0570h'
  ).split(' '))
    CONFUSABLES[pair[0]] = pair[1];
  function nameKey(name) {
    // GO11-230: ß/ss и лигатуры — визуально одно имя, дубль обязан
    // ловиться («Straße» vs «STRASSE»). NFKC сворачивает fullwidth.
    return (
      name
        .normalize('NFKC')
        .toLowerCase()
        .replace(
          /[\u0400-\u04ff\u0370-\u03ff\u13a0-\u13ff\uab70-\uabbf\u0530-\u058f]/g,
          (ch) => CONFUSABLES[ch.toLowerCase()] || CONFUSABLES[ch] || ch,
        )
        .replace(/ß/g, 'ss')
        .replace(/ς/g, 'σ')
        .replace(/ﬀ/g, 'ff')
        .replace(/ﬁ/g, 'fi')
        .replace(/ﬂ/g, 'fl')
        .replace(/ﬃ/g, 'ffi')
        .replace(/ﬄ/g, 'ffl')
        .replace(/[ﬅﬆ]/g, 'st')
        // LG04/LG05: Æ/Œ/Ł/Đ/Þ/ı и родня — визуальные дубли латинских имён.
        .replace(/æ/g, 'ae')
        .replace(/œ/g, 'oe')
        .replace(/ł/g, 'l')
        .replace(/đ/g, 'd')
        .replace(/ð/g, 'd')
        .replace(/þ/g, 'th')
        .replace(/ı/g, 'i')
        .replace(/ø/g, 'o')
        .replace(/ħ/g, 'h')
        .replace(/ŧ/g, 't')
        .replace(/ŋ/g, 'n')
        .replace(/ƒ/g, 'f')
        // DH0206D17-ZLX08: цифро-буквенные и парные визуальные дубли:
        // 0/O, rn/m, vv/w — одно видимое имя, не два профиля.
        .replace(/0/g, 'o')
        .replace(/rn/g, 'm')
        .replace(/vv/g, 'w')
    );
  }
  function validProfileId(id) {
    if (typeof id !== 'string' || [...id].length < 1 || [...id].length > 64 || id !== id.trim())
      return false; // IS31
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') return false;
    // LG06/LG07: id — не путь и не HTML; RTL-скрипты подделывают порядок.
    if (/[<>:"/\\|?*]/.test(id) || id === '.' || id === '..') return false;
    if (/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(id)) return false;
    // GO08-230: невидимые Cf/Mn (U+180E, теги, VS) в id — подделка.
    if (
      // biome-ignore lint/suspicious/noMisleadingCharacterClass: невидимые combining-символы ловятся по одному намеренно
      /[\p{Co}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180E\u2800\u3164\uFE00-\uFE0F\uFFA0\p{Cf}\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u.test(
        id,
      )
    )
      return false;
    for (const ch of id) {
      const code = ch.codePointAt(0);
      if (
        code <= 32 ||
        (code >= 0x7f && code <= 0x9f) ||
        code === 0x00ad ||
        (code >= 0x200b && code <= 0x200f) ||
        (code >= 0x202a && code <= 0x202e) ||
        code === 0x2028 ||
        code === 0x2029 ||
        // EH16-230: bidi-isolate U+2066..206F i soft hyphen w id.
        (code >= 0x2060 && code <= 0x206f) ||
        code === 0x061c ||
        (code >= 0xfff0 && code <= 0xffff) ||
        code === 0xfeff ||
        // FJ21-230: NBSP/идеографический пробел и lone surrogate в id.
        code === 0x00a0 ||
        code === 0x1680 ||
        (code >= 0x2000 && code <= 0x200a) ||
        code === 0x202f ||
        code === 0x205f ||
        code === 0x3000 ||
        (code >= 0xd800 && code <= 0xdfff)
      )
        return false;
    }
    // IH10-230: id из одних combining-знаков невидим — нужен базовый знак.
    if (!/[\p{L}\p{N}\p{S}\p{P}]/u.test(id)) return false;
    return true;
  }
  // JT-230: снимок списка профилей по индексам — бросающий getter
  // length/элемента не роняет чтение (элемент пропускается).
  function profileRows(list) {
    const rows = [];
    if (!Array.isArray(list)) return rows;
    let len = null;
    try {
      len = list.length;
    } catch {
      len = null;
    }
    if (typeof len === 'number' && Number.isFinite(len) && len >= 0) {
      // LG08: скан ограничен 1000 записями.
      for (let i = 0; i < len && i < 1000; i++) {
        try {
          rows.push(list[i]);
        } catch {
          rows.push(undefined);
        }
      }
    } else {
      for (let i = 0; i < 1000; i++) {
        let v;
        try {
          v = list[i];
        } catch {
          v = undefined;
        }
        if (v === undefined) break;
        rows.push(v);
      }
    }
    return rows;
  }
  function normalizeProfiles(list, cap) {
    // CT25-230: битый cap (NaN) — MAX_PROFILES; Infinity — явный безлимит.
    // DG15-230: дробный cap округляется вниз, а не превращается в дефолт.
    // JT-230: cap 1n/'1' из синка — тот же лимит 1.
    const capNum =
      typeof cap === 'bigint'
        ? cap >= 0n && cap <= 1000000n
          ? Number(cap)
          : null
        : typeof cap === 'string' && /^[+-]?\d+(\.\d+)?$/.test(cap.trim())
          ? Number(cap.trim())
          : cap;
    const limit =
      capNum === Infinity
        ? Infinity
        : typeof capNum === 'number' && Number.isFinite(capNum) && capNum >= 0
          ? Math.floor(capNum)
          : MAX_PROFILES;
    const out = [];
    const seenIds = new Set();
    const seenNames = new Set();
    const rows = profileRows(list);
    for (let idx = 0; idx < rows.length; idx++) {
      if (out.length >= limit) break;
      // GO13-230: бросающий getter записи — запись пропускается,
      // а не роняет чтение всех профилей.
      try {
        const p = rows[idx];
        if (!isPlainObj(p)) continue;
        const rawName = p.name;
        const rawId = p.id;
        const rawLayoutIn = p.layout; // IS04 снимок
        const name = cleanProfileName(rawName);
        const id = validProfileId(rawId) ? rawId : null;
        if (!name || !id || seenIds.has(nameKey(id)) || seenNames.has(nameKey(name))) continue; // IS18
        // IH01-IH03-230: мусорный layout чинится дефолтом, не layout:null.
        const rawLayout = isPlainObj(rawLayoutIn) ? rawLayoutIn : {};
        const normLayout = normalizeLayout(rawLayout, false).layout;
        // LL03-230: seen только после успеха — бросающий layout первого
        // не отравляет корректного близнеца с тем же id/именем.
        seenIds.add(nameKey(id));
        seenNames.add(nameKey(name));
        out.push({ id: id, name: name, layout: normLayout });
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    return out;
  }
  // DG16-230: список с дублями имени/id normalizeProfiles молча урезал
  // бы, а main записал бы результат — профиль исчезал без сообщения.
  // Мутирующие операции на таком списке честно отказывают.
  function hasDuplicateProfiles(list) {
    const seenIds = new Set();
    const seenNames = new Set();
    const rows = profileRows(list);
    for (let idx = 0; idx < rows.length; idx++) {
      try {
        const p = rows[idx];
        if (!isPlainObj(p)) continue;
        const rawId = p.id;
        const name = cleanProfileName(p.name);
        if (!name || !validProfileId(rawId)) continue;
        const key = nameKey(name);
        if (seenIds.has(nameKey(rawId)) || seenNames.has(key)) return true; // IS18
        seenIds.add(nameKey(rawId));
        seenNames.add(key);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return true; // недоступная запись — честный отказ мутации
      }
    }
    return false;
  }
  // FJ22-230: повреждённые записи списка не исчезают молча при записи
  // результата мутирующей операции — честный отказ, как у дублей.
  function hasInvalidProfiles(list) {
    // GO10-230: не-массив мусор ({old:...}) — не пустой список:
    // мутация молча перезаписала бы существующие профили. Только
    // null/undefined — честное «профилей ещё нет».
    if (list == null) return false;
    if (!Array.isArray(list)) return true;
    const rows = profileRows(list);
    for (let idx = 0; idx < rows.length; idx++) {
      try {
        const p = rows[idx];
        if (!isPlainObj(p)) return true;
        const rawId = p.id;
        if (!cleanProfileName(p.name) || !validProfileId(rawId)) return true;
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return true;
      }
    }
    return false;
  }
  const INVALID_PROFILES_ERROR =
    'В списке профилей есть повреждённые записи — сначала удалите их, иначе они пропадут при сохранении';
  const DUPLICATE_PROFILES_ERROR =
    'В списке профилей есть дубли имени или идентификатора — сначала удалите лишний профиль';
  // IH04-IH06-230: явное сохранение профиля — присутствующие значения
  // обязаны быть валидны (strict по кандидату с дефолтами); {} можно,
  // мусор молча дефолтом не заменяется.
  function checkedLayout(layout) {
    if (!isPlainObj(layout)) return null;
    // LG12: неизвестный ключ — отказ, как strict-импорт.
    let ownKeys;
    try {
      ownKeys = [...Object.getOwnPropertyNames(layout), ...Object.getOwnPropertySymbols(layout)];
    } catch (_e) {
      return null;
    }
    if (ownKeys.some((k) => !LAYOUT_KEYS.includes(k))) return null;
    const candidate = defaultLayout();
    for (const k of LAYOUT_KEYS) {
      let v;
      try {
        v = layout[k];
      } catch (_e) {
        return null;
      }
      if (v !== undefined) candidate[k] = v;
    }
    const norm = normalizeLayout(candidate, true);
    return norm.ok ? norm.layout : null;
  }
  function addProfile(list, name, layout, id) {
    if (hasInvalidProfiles(list)) return { ok: false, error: INVALID_PROFILES_ERROR };
    // GO14-230: мусорная раскладка — отказ, не молчаливый дефолт.
    const checked = checkedLayout(layout);
    if (!checked) return { ok: false, error: 'Раскладка содержит битые значения' };
    if (hasDuplicateProfiles(list)) return { ok: false, error: DUPLICATE_PROFILES_ERROR };
    const profiles = normalizeProfiles(list);
    // IS05-230: существующий профиль не исчезает молча при ok:true.
    if (Array.isArray(list) && profiles.length < Math.min(list.length, MAX_PROFILES))
      return { ok: false, error: INVALID_PROFILES_ERROR };
    const clean = cleanProfileName(name);
    if (!clean)
      return { ok: false, error: 'Название профиля: 1–' + MAX_PROFILE_NAME + ' символов' };
    if (profiles.length >= MAX_PROFILES) {
      return { ok: false, error: 'Профилей уже ' + MAX_PROFILES + ' — удалите лишний' };
    }
    if (profiles.some((p) => nameKey(p.name) === nameKey(clean))) {
      return { ok: false, error: 'Профиль «' + clean + '» уже есть' };
    }
    // ПВИД2-229: явный id обязан сохраняться при чтении профилей
    // (normalizeProfiles: строка 1–64, без дублей) — иначе «сохранён»
    // врёт и профиль исчезает. Пустой id генерируем сами, без дубля.
    let pid = id;
    if (pid === undefined || pid === null || pid === '') {
      // IH12-230: замороженный clock + random=0 не вешает генерацию:
      // детерминированный счётчик-суффикс вместо повторного того же id.
      const base = 'p' + Date.now().toString(36);
      pid = base;
      // JQ04-230: коллизия проверяется по nameKey (регистр/гомоглифы),
      // как normalizeProfiles, иначе ok:true, а профиль исчезает.
      for (let n = 1; profiles.some((p) => nameKey(p.id) === nameKey(pid)); n++) {
        pid = base + '-' + n;
      }
    } else if (!validProfileId(pid)) {
      return { ok: false, error: 'Битый идентификатор профиля' };
    } else if (profiles.some((p) => nameKey(p.id) === nameKey(pid))) {
      // IS18
      return { ok: false, error: 'Профиль с таким идентификатором уже есть' };
    }
    profiles.push({ id: pid, name: clean, layout: checked });
    return { ok: true, error: null, profiles: profiles, id: pid };
  }
  function renameProfile(list, id, name) {
    if (hasInvalidProfiles(list)) return { ok: false, error: INVALID_PROFILES_ERROR };
    if (hasDuplicateProfiles(list)) return { ok: false, error: DUPLICATE_PROFILES_ERROR };
    const profiles = normalizeProfiles(list, Infinity); // ПBO7-230: не теряем профили сверх капа
    if (Array.isArray(list) && profiles.length !== list.length)
      return { ok: false, error: INVALID_PROFILES_ERROR }; // IS05
    const clean = cleanProfileName(name);
    if (!clean)
      return { ok: false, error: 'Название профиля: 1–' + MAX_PROFILE_NAME + ' символов' };
    const target = profiles.find((p) => p.id === id);
    if (!target) return { ok: false, error: 'Профиль не найден' };
    if (profiles.some((p) => p.id !== id && nameKey(p.name) === nameKey(clean))) {
      return { ok: false, error: 'Профиль «' + clean + '» уже есть' };
    }
    target.name = clean;
    return { ok: true, error: null, profiles: profiles };
  }
  function updateProfile(list, id, layout) {
    if (hasInvalidProfiles(list)) return { ok: false, error: INVALID_PROFILES_ERROR };
    const checked = checkedLayout(layout);
    if (!checked) return { ok: false, error: 'Раскладка содержит битые значения' };
    if (hasDuplicateProfiles(list)) return { ok: false, error: DUPLICATE_PROFILES_ERROR };
    const profiles = normalizeProfiles(list, Infinity); // ПBO7-230: не теряем профили сверх капа
    if (Array.isArray(list) && profiles.length !== list.length)
      return { ok: false, error: INVALID_PROFILES_ERROR }; // IS05
    const target = profiles.find((p) => p.id === id);
    if (!target) return { ok: false, error: 'Профиль не найден' };
    target.layout = checked;
    return { ok: true, error: null, profiles: profiles };
  }
  function removeProfile(list, id) {
    // GO09-230: как add/rename/update — повреждённые записи не
    // исчезают молча при сохранении результата удаления.
    if (hasInvalidProfiles(list)) return { ok: false, error: INVALID_PROFILES_ERROR };
    if (hasDuplicateProfiles(list)) return { ok: false, error: DUPLICATE_PROFILES_ERROR };
    const profiles = normalizeProfiles(list, Infinity); // ПBO7-230: не теряем профили сверх капа
    if (Array.isArray(list) && profiles.length !== list.length)
      return { ok: false, error: INVALID_PROFILES_ERROR }; // IS05
    const next = profiles.filter((p) => p.id !== id);
    if (next.length === profiles.length) return { ok: false, error: 'Профиль не найден' };
    return { ok: true, error: null, profiles: next };
  }
  function matchProfile(list, layout) {
    for (const p of normalizeProfiles(list, Infinity)) {
      if (layoutsEqual(layout, p.layout)) return p.id;
    }
    return null;
  }
  return Object.assign(
    { exportLayoutString, importLayoutString, cleanProfileName, normalizeProfiles },
    { addProfile, renameProfile, updateProfile, removeProfile, matchProfile },
  );
}
module.exports = { createWidgetProfiles };
