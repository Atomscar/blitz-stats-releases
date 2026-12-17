// pr228-core.js — ядро пакета ПР 2.2.8, вынесено дословно из
// pr228.js (§1: распил 13 Dec 2026 при 610 > 600; §2: headroom-
// распил 13 Dec 2026, pr228.js 597 -> 534): §1 ник и аккаунт —
// точное совпадение ника, сортировка/автовыбор, недавние аккаунты
// с ID и регионом; §2 сброс залипшего состояния обновления.
// Чистые функции без Electron/DOM; реэкспорт — прежний API (===).

const { normalizeId, canonIdValue } = require('./strict-num230.js');

// ---------- 1. Ник и аккаунт: подчёркивания — часть ника ----------
// KoJlu6pu_B_qpoKyce (596244800) и KoJlu6pu_B_qpoKyce_ (596244581) —
// РАЗНЫЕ аккаунты. Поиск WG type=startswith возвращает обоих, и
// порядок выдачи не гарантирует точного совпадения первым.
function exactNickMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  // JV19-230: NFC — «Cafe\u0301» и «Café» один ник, а не два аккаунта.
  // П25CG-PD07: точное совпадение считается по тому же очищенному нику,
  // что показывается (bidi/управляющие вырезаны cleanNick), а не по
  // сырому — показанный Abcd помечен exact и выбирается автовыбором.
  const x = stripNickChars(a).normalize('NFKC').toLowerCase();
  const y = stripNickChars(b).normalize('NFKC').toLowerCase();
  if (x.length > 0 && x === y) return true;
  // П27FJ-WB06: складка диакритики самого поиска (Müller ищет Muller) —
  // найденный единственный игрок точен; два таких — неоднозначность
  // решает вызывающий (pickExactPlayer/watchlist требуют ровно одного).
  const foldFJ = (s) =>
    s
      .normalize('NFKC')
      .replace(
        /[ΑΒΕΗΙΚΜΝΟΡΤΧΖαεικνορτυχζАВЕКМНОРСТХУавекорсхуμωвкмнт\u0455\u0405\u0458\u0408\u04bb\u04ba\u0531\u0535\u0536\u053b\u053c\u053d\u053f\u0540\u0544\u054d\u054e\u054f\u0555\u0556\u13aa\u13ac\u13a2\u13a1\u13bb\u13df\u13d6\u13eb\u0561\u0565\u0566\u056b\u056c\u056d\u056f\u0570\u0574\u057d\u057e\u057f\u0585\u0586\uab7a\uab7c\uab72\uab71\uab8b\uabaf\uaba6\uabbb]/g,
        (c) =>
          'ABEHIKMNOPTXZaeikvoptuxzABEKMHOPCTXYabekopcxyuwbkmhtsSjJhHAEZILXKHMSVTOFAEIRHCTWaezilxkhmsvtofaeirhctw'[
            'ΑΒΕΗΙΚΜΝΟΡΤΧΖαεικνορτυχζАВЕКМНОРСТХУавекорсхуμωвкмнт\u0455\u0405\u0458\u0408\u04bb\u04ba\u0531\u0535\u0536\u053b\u053c\u053d\u053f\u0540\u0544\u054d\u054e\u054f\u0555\u0556\u13aa\u13ac\u13a2\u13a1\u13bb\u13df\u13d6\u13eb\u0561\u0565\u0566\u056b\u056c\u056d\u056f\u0570\u0574\u057d\u057e\u057f\u0585\u0586\uab7a\uab7c\uab72\uab71\uab8b\uabaf\uaba6\uabbb'.indexOf(
              c,
            )
          ] || c,
      )
      .replace(/ß/g, 'ss')
      .replace(/[æÆ]/g, (c) => (c === 'Æ' ? 'AE' : 'ae'))
      .replace(/[œŒ]/g, (c) => (c === 'Œ' ? 'OE' : 'oe'))
      .replace(/[øØ]/g, (c) => (c === 'Ø' ? 'O' : 'o'))
      .replace(/[łŁ]/g, (c) => (c === 'Ł' ? 'L' : 'l'))
      .replace(/[đĐðÐ]/g, (c) => (c === 'Đ' || c === 'Ð' ? 'D' : 'd'))
      .replace(/[þÞ]/g, (c) => (c === 'Þ' ? 'TH' : 'th'))
      .replace(/[ħĦ]/g, (c) => (c === 'Ħ' ? 'H' : 'h'))
      .replace(/[ŋŊ]/g, (c) => (c === 'Ŋ' ? 'N' : 'n'))
      .replace(/ı/g, 'i')
      .replace(/ς/g, 'σ')
      .normalize('NFD')
      .replace(/([A-Za-z0-9_])[\u0300-\u036f]+/g, '$1')
      .replace(/([А-Яа-яЁёІіЇїЄєҐґ])[\u0300\u0301]+/g, '$1')
      .replace(
        /([\u0370-\u03ff\u1f00-\u1fff])[\u0300-\u036f]+/g,
        '$1',
      ) /* греческий тонос и конечная сигма — тот же ник/клан */
      .normalize('NFC')
      .toLowerCase();
  const fx = foldFJ(x);
  return fx.length > 0 && fx === foldFJ(y);
}
// JV10-230: бросающий геттер входа не роняет чистую функцию.
function safeGet(obj, key) {
  try {
    return obj != null ? obj[key] : undefined;
  } catch (_e) {
    return undefined;
  }
}

// Точное совпадение (полный ник, включая завершающее _) — первым,
// остальные по нику и id (П26EI-UU06). Каждый результат помечен exact.
function sortPlayersByExact(players, query) {
  // CM32: sparse вход — плотный выход без дыр.
  const dense = [];
  if (Array.isArray(players))
    for (let i = 0; i < players.length; i++) if (i in players) dense.push(players[i]);
  // JV01-230: белый список полей — apiKey/session и прочий extra из
  // ответа поиска дальше в store/UI не копируются.
  const list = dense.map((p) => {
    const nickname = safeGet(p, 'nickname');
    const region = normalizeRegion(safeGet(p, 'region'));
    const out = {
      account_id: normalizeId(
        safeGet(p, 'account_id') != null ? safeGet(p, 'account_id') : safeGet(p, 'accountId'),
      ) /* DH1354D16-ZDR04 алиас accountId как в вотчлисте */,
      nickname: cleanNick(nickname) || null, // LI05-230: bidi/кап как в recent
      exact: exactNickMatch(nickname, query),
    };
    if (region) out.region = region;
    return out;
  });
  // П28JS-KD01/KD02 + П28OT28-OT05: битый id — не игрок выдачи; дубль
  // пары id+регион — одна строка (один id в EU и NA — два игрока),
  // точная предпочтительнее неточной той же пары.
  const byIdJS = new Map();
  for (const p of list) {
    const keyJS = p.account_id + '|' + (p.region || '');
    const prevJS = byIdJS.get(keyJS);
    const nickCmpJS = prevJS
      ? String(p.nickname || '').localeCompare(String(prevJS.nickname || ''), 'ru', {
          numeric: true,
        }) ||
        (String(p.nickname || '') < String(prevJS.nickname || '')
          ? -1
          : String(p.nickname || '') > String(prevJS.nickname || '')
            ? 1
            : 0)
      : 0;
    if (
      p.account_id != null &&
      p.nickname /* DH1144D16-ZBZ02 строка без видимого ника — не игрок выдачи */ &&
      (!prevJS ||
        (p.exact && !prevJS.exact) ||
        (p.exact === prevJS.exact &&
          nickCmpJS < 0)) /* DH1706D16-ZFO04 дубль решает канонический ник, не порядок входа */
    )
      byIdJS.set(keyJS, p);
  }
  // DH1354D16-ZDR03: дубль того же id без региона и с регионом — одна
  // строка (регион-qualified побеждает, exact не теряется); тот же id в
  // двух известных регионах по-прежнему две строки.
  for (const p of [...byIdJS.values()]) {
    if (p.region) continue;
    const known = [...byIdJS.values()].filter((x) => x.account_id === p.account_id && x.region);
    if (known.length >= 1) {
      /* DH1519D16-ZEQ06 безрегионный дубль рядом с EU и NA третьей exact-строкой не становится */
      if (known.length === 1 && p.exact && !known[0].exact) {
        known[0].exact = true;
        known[0].nickname = p.nickname;
      } else if (
        known.length === 1 &&
        p.exact === known[0].exact &&
        (String(p.nickname || '').localeCompare(String(known[0].nickname || ''), 'ru', {
          numeric: true,
        }) || (String(p.nickname || '') < String(known[0].nickname || '') ? -1 : 1)) < 0
      )
        known[0].nickname = p.nickname; /* DH1706D16-ZFO04 безрегионный дубль тем же каноном */
      if (known.length > 1 && p.exact)
        known.forEach((x) => {
          x.exact = true;
        }); /* DH1519D16-ZEQ06 точное совпадение неоднозначно по региону: автовыбор по-прежнему требует единственного */
      byIdJS.delete(p.account_id + '|');
    }
  }
  // П26EI-UU06: после точного совпадения — тай-брейк по нику и id,
  // одинаковый набор в другом порядке сервера выглядит одной выдачей.
  return [...byIdJS.values()]
    .map((p, i) => [p, i])
    .sort(
      (x, y) =>
        y[0].exact - x[0].exact ||
        String(x[0].nickname || '').localeCompare(String(y[0].nickname || ''), 'ru', {
          numeric: true,
        }) ||
        (x[0].account_id || 0) - (y[0].account_id || 0) ||
        String(x[0].region || '').localeCompare(String(y[0].region || '')) ||
        x[1] - y[1], // П28OT28-OT05
    )
    .map((x) => x[0]);
}

// Автовыбор разрешён ТОЛЬКО при точном совпадении ника. Один
// результат startswith-поиска без точного совпадения — не повод
// молча загружать чужой похожий аккаунт.
function pickExactPlayer(players, nick) {
  // LI04-230 + П28JS-KD01: тот же whitelist и валидный id, что
  // sortPlayersByExact (JV01); дубли одного id — один игрок.
  const exact = sortPlayersByExact(players, nick).filter((p) => p.exact);
  return exact.length === 1 ? exact[0] : null;
}

// Недавние: раньше хранились только ники-строки, и клик по чипу
// заново искал startswith — похожий аккаунт мог подмениться.
// Теперь запись несёт account_id+region, клик выбирает по ID.
// Старые строковые записи читаются как {nickname, account_id:null}.
const KNOWN_REGIONS = ['eu', 'na', 'asia'];
function normalizeRegion(v) {
  if (typeof v !== 'string') return null;
  const r0 = v.trim().toLowerCase();
  const r = r0 === 'com' ? 'na' : r0; // П27HH-ZA02: com — legacy-имя NA, как на аккаунтных поверхностях
  return KNOWN_REGIONS.includes(r) ? r : null;
}
// ES10: ник — без bidi/управляющих/переводов строки, кап 64.
function stripNickChars(v) {
  if (typeof v !== 'string') return '';
  // LI06-230: NFC — Café и Cafe+U+0301 один ник в recent.
  return [...v.normalize('NFC')]
    .filter((ch) => {
      const c = ch.codePointAt(0);
      return !(
        c < 32 ||
        (c >= 127 && c <= 159) ||
        (c >= 0x200b && c <= 0x200f) ||
        (c >= 0x202a && c <= 0x202e) ||
        (c >= 0x2066 && c <= 0x2069) ||
        c === 0x00ad ||
        c === 0x061c ||
        c === 0x2060 ||
        c === 0x180e || // П25DB-RF04
        c === 0x115f || // ПDH1129D15-ZK03 невидимки вне Cc/Cf, как fixNickname
        c === 0x1160 ||
        c === 0x17b4 ||
        c === 0x17b5 ||
        c === 0x2800 ||
        c === 0x3164 ||
        c === 0x034f ||
        c === 0x2028 ||
        c === 0x2029 ||
        (c >= 0x2060 && c <= 0x2064) ||
        (c >= 0x2066 && c <= 0x206f) ||
        c === 0xffa0 ||
        (c >= 0xfe00 && c <= 0xfe0f) /* DH1829D16-ZGN04 variation selector как web */ ||
        (c >= 0xe000 && c <= 0xf8ff) /* DH1829D16-ZGN04 private-use как web (класс Co) */ ||
        (c >= 0xf0000 && c <= 0xffffd) ||
        (c >= 0x100000 && c <= 0x10fffd) ||
        (c >= 0xe0100 && c <= 0xe01ef) ||
        (c >= 0x0600 && c <= 0x0605) ||
        c === 0x06dd ||
        c === 0x070f ||
        (c >= 0x0890 && c <= 0x0891) ||
        c === 0x08e2 ||
        (c >= 0x180b && c <= 0x180d) ||
        c === 0xe0001 ||
        (c >= 0xe0020 && c <= 0xe007f) ||
        (c >= 0xfff9 && c <= 0xfffb) ||
        c === 0xfeff
      );
    })
    .join('')
    .trim();
}
function cleanNick(v) {
  // П25CG-PD09: кап по кодовым точкам — эмодзи на границе 64 не
  // оставляет одинокий суррогат в сохранённом нике.
  return [...stripNickChars(v)].slice(0, 64).join('');
}
function normalizeRecent(list) {
  const out = [];
  // П27HH-ZA03: индексы по ID и нику — дедуп O(1) на запись вместо
  // findIndex по растущему выходу (раздутый store вешал main на минуту).
  const posByIdIdx = new Map();
  const posByNickIdx = new Map();
  const idxAdd = (map, key, pos) => {
    if (key == null) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(pos);
  };
  const idxDel = (map, key, pos) => {
    const s = key == null ? null : map.get(key);
    if (s) s.delete(pos);
  };
  const idxKeyNick = (e) => e.nickname.normalize('NFC').toLowerCase();
  const replaceAt = (pos, entry) => {
    idxDel(posByIdIdx, out[pos].account_id, pos);
    idxDel(posByNickIdx, idxKeyNick(out[pos]), pos);
    out[pos] = entry;
    idxAdd(posByIdIdx, entry.account_id, pos);
    idxAdd(posByNickIdx, idxKeyNick(entry), pos);
  };
  const firstPos = (set, pred) => {
    if (!set) return -1;
    for (const pos of [...set].sort((a, b) => a - b)) if (pred(out[pos])) return pos;
    return -1;
  };
  const listZJY = Array.isArray(list) ? list : [];
  for (let liZJY = 0; liZJY < listZJY.length && liZJY < 5000; liZJY++) {
    /* DH2239D16-ZJY06 кап входа по просмотренным записям, поток дублей не сканируется целиком */
    const item = safeGet(listZJY, String(liZJY));
    let entry = null;
    // JV10-230: поля читаются один раз через safeGet — бросающий
    // геттер пропускает запись, а не роняет список.
    const nickRaw = typeof item === 'string' ? item : safeGet(item, 'nickname');
    if (typeof nickRaw === 'string' && nickRaw.trim()) {
      entry = {
        nickname: cleanNick(nickRaw), // CM28 + ES10
        account_id:
          typeof item === 'string'
            ? null
            : canonIdValue(
                safeGet(item, 'account_id') != null
                  ? safeGet(item, 'account_id')
                  : safeGet(item, 'accountId'),
              ), // DH0929D16-ZAA04 канон ID истории как поиск (TL06); DH1354D16-ZDR04 алиас accountId как web
        region: typeof item === 'string' ? null : normalizeRegion(safeGet(item, 'region')),
      };
      // ПDH1129D15-ZK03: сырой ник отличался только невидимками.
      entry._invZK = stripNickChars(nickRaw) !== nickRaw.trim();
    }
    if (!entry || !entry.nickname) continue;
    // Дедуп по ID, а без ID — по точному нику (подчёркивания важны:
    // ник без _ и с _ — разные записи, обе остаются).
    // JV19-230: дубль того же ID — побеждает поздняя (свежая) запись
    // с новым ником/регионом, а не первая устаревшая.
    // LI06-230: тот же ник с ID и без ID — одна запись (ID побеждает),
    // а не две; два разных ID с одним ником остаются обеими.
    // П25CG-PD08: дедуп по нику учитывает регион, как дедуп по id и
    // web normalizeRecentEntriesWeb: тот же ник в другом известном
    // регионе — отдельная запись, неизвестный регион совместим с любым.
    const nickKey = entry.nickname.normalize('NFC').toLowerCase();
    // П27FJ-WB03: тот же ID с неизвестным и известным регионом — одна
    // запись (свежая побеждает, известный регион не теряется); тот же
    // ID в двух известных регионах остаётся двумя записями.
    if (entry.account_id) {
      const idPosFJ = firstPos(
        posByIdIdx.get(entry.account_id),
        (e) => !e.region || !entry.region || e.region === entry.region,
      );
      if (idPosFJ !== -1) {
        replaceAt(idPosFJ, { ...entry, region: entry.region || out[idPosFJ].region });
        continue;
      }
    }
    const samePos = firstPos(
      posByNickIdx.get(nickKey),
      (e) =>
        (!e.region || !entry.region || e.region === entry.region) &&
        // ПDH1129D15-ZK03: визуально неотличимый дубль из невидимок сливается
        // даже при другом ID; чистые разные ID одного ника остаются (LF03).
        (!(e.account_id && entry.account_id && e.account_id !== entry.account_id) ||
          entry._invZK ||
          e._invZK),
    );
    if (samePos !== -1) {
      const same = out[samePos];
      if (!same.account_id && entry.account_id) {
        replaceAt(samePos, { ...entry, region: entry.region || same.region });
      } else if (!same.region && entry.region) {
        replaceAt(samePos, { ...same, region: entry.region });
      }
      continue;
    }
    idxAdd(posByIdIdx, entry.account_id, out.length);
    idxAdd(posByNickIdx, nickKey, out.length);
    out.push(entry);
    // П27HJ-ZA03: кап входа как web — 5 уникальных набрано, раздутый
    // store дальше не сканируется (Map HH сам по себе 5000 записей
    // под нагрузкой порог 50 мс не держал).
    if (out.length >= 5) break;
  }
  for (const e of out) delete e._invZK; // ПDH1129D15-ZK03 служебный флаг наружу не едет
  return out.slice(0, 5);
}

function recordRecent(list, acc) {
  const accNick = safeGet(acc, 'nickname');
  if (typeof accNick !== 'string' || !cleanNick(accNick)) return normalizeRecent(list);
  let entry = {
    nickname: cleanNick(accNick),
    account_id: canonIdValue(
      safeGet(acc, 'account_id') != null ? safeGet(acc, 'account_id') : safeGet(acc, 'accountId'),
    ), // DH0929D16-ZAA04; DH1354D16-ZDR04
    region: normalizeRegion(safeGet(acc, 'region')),
  };
  // ПCG5-230: legacy-запись без account_id не вытесняет известную запись
  // того же ника с ID — ID и регион сохраняются.
  if (!entry.account_id) {
    const known = normalizeRecent(list).find(
      (e) =>
        e.account_id &&
        e.nickname.normalize('NFC').toLowerCase() ===
          entry.nickname.normalize('NFC').toLowerCase() &&
        (!entry.region || !e.region || e.region === entry.region), // П24AS-LF02: чужой регион ID не наследует
    );
    if (known) entry = { ...known, region: entry.region || known.region };
  }
  const existingZEQ = normalizeRecent(list);
  if (!entry.region) {
    const knownRegZEQ = existingZEQ.find(
      (e) =>
        e.region &&
        (entry.account_id
          ? e.account_id === entry.account_id
          : e.nickname.normalize('NFC').toLowerCase() ===
            entry.nickname.normalize('NFC').toLowerCase()),
    );
    if (knownRegZEQ) entry = { ...entry, region: knownRegZEQ.region };
  } /* DH1519D16-ZEQ03 запись без региона наследует первый известный регион того же ID/ника и вторую региональную запись не сносит */
  const rest = existingZEQ.filter((e) => {
    if (
      entry.account_id &&
      e.account_id &&
      e.account_id === entry.account_id &&
      (!e.region || !entry.region || e.region === entry.region) // П27FJ-WB03 неизвестный регион совместим
    )
      return false; // DH2304-AP5
    // LI06-230: тот же ник (NFC) в том же/неизвестном регионе — одна
    // запись, свежая заменяет старую даже при другом ID.
    const sameNick =
      e.nickname.normalize('NFC').toLowerCase() === entry.nickname.normalize('NFC').toLowerCase();
    const diffIdZJY =
      e.account_id &&
      entry.account_id &&
      e.account_id !==
        entry.account_id; /* DH2239D16-ZJY02 чистые разные ID одного (обрезанного) ника — разные записи, как normalizeRecent LF03 */
    const invDupZJY = stripNickChars(accNick) !== accNick.trim();
    if (
      sameNick &&
      (!diffIdZJY || invDupZJY) &&
      (!e.region || !entry.region || e.region === entry.region)
    )
      return false;
    return true;
  });
  return [entry].concat(rest).slice(0, 5);
}

// ---------- 2. Залипшее состояние обновления ----------
// updateStep персистится в store. После перезапуска процесса ни
// скачивание, ни установка физически не идут: сохранённый
// transient-шаг ('installing' и т.п.) — остаток прошлой сессии,
// а не текущее состояние. Баннер «Устанавливаю обновление…» при
// уже установленной версии — именно он.
const TRANSIENT_UPDATE_STEPS = Object.freeze([
  'checking',
  'downloading',
  'verifying',
  'installing',
]); // ПDO12-230

function clearStaleUpdateState(store, currentVersion, compareVersions) {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return false;
  let changed = false;
  // ES23: запись считается только если реально применилась (frozen store).
  const setField = (key, value) => {
    try {
      store[key] = value;
    } catch (_e) {
      return false;
    }
    if (safeGet(store, key) !== value) return false; // LI07-230
    changed = true;
    return true;
  };
  // LI07-230: бросающий getter store — поле отсутствует, не throw.
  const availObj = safeGet(store, 'updateAvailable');
  const availVersion = safeGet(availObj, 'version');
  const avail = typeof availVersion === 'string' ? availVersion : null;
  let installed = false;
  let installedExact = false;
  if (avail && typeof currentVersion === 'string' && typeof compareVersions === 'function') {
    try {
      // JV11-230: null/0n/строка от компаратора — не «установлена»:
      // только конечное число <= 0 доказывает, что версия уже стоит.
      const cmp = compareVersions(avail, currentVersion);
      installed = typeof cmp === 'number' && Number.isFinite(cmp) && cmp <= 0;
      installedExact = cmp === 0;
    } catch (_e) {
      installed = false; // битый компаратор/версия — состояние не трогаем
    }
  }
  // CD-HB02: не-объект/битая версия updateAvailable — мусорный баннер,
  // сбрасывается, а не живёт офлайн (cmp NaN раньше пропускал).
  if (
    availObj != null &&
    (typeof availObj !== 'object' ||
      Array.isArray(availObj) ||
      !avail ||
      !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(avail.trim()))
  ) {
    setField('updateAvailable', null);
  }
  const messageRaw = safeGet(store, 'lastUpdateCheckMessage');
  const message = typeof messageRaw === 'string' ? messageRaw : '';
  if (installed) {
    setField('updateAvailable', null);
    if (message.indexOf('Найдена версия ' + avail + '!') === 0) {
      setField('lastUpdateCheckMessage', '');
    }
  }
  // ES24: регистр шага из store не важен.
  const stepRaw = safeGet(store, 'updateStep');
  const step = typeof stepRaw === 'string' ? stepRaw.trim().toLowerCase() : '';
  if (TRANSIENT_UPDATE_STEPS.includes(step)) {
    setField('updateStep', 'idle');
    setField('updateStepDetail', '');
    if (/установщик запущен|устанавливаю|скачиваю обновление|проверяю обновление/i.test(message)) {
      setField('lastUpdateCheckMessage', '');
    }
  }
  if (installed && safeGet(store, 'updateInstallFailed')) {
    setField('updateInstallFailed', false);
  }
  // AT11-230: целевая версия реально запустилась — транзиентная
  // ошибка загрузки от уже завершённого обновления не висит красной
  // строкой в новой версии. Только точное совпадение версий.
  if (installedExact && safeGet(store, 'lastUpdaterError')) {
    setField('lastUpdaterError', null);
  }
  return changed;
}

// ---------- 8. Снимки: честная причина 404 ----------
function snapshotFailDetail(status, accountId) {
  if (status === 404) {
    return (
      'Серверных снимков для аккаунта ID ' +
      (normalizeId(accountId) != null ? normalizeId(accountId) : '—') + // ES26
      ' нет (HTTP 404): серверная история для этого аккаунта не настроена или ещё не запущена — ' +
      'сама она не появится. Проверьте, что выбран именно ваш аккаунт (ник и ID в шапке). ' +
      'Периоды считаются по локальным данным.'
    );
  }
  return null; // остальные причины формулирует вызывающий по fetchFailReason
}

// ПК-230: ID выбранного аккаунта != ID загруженной статистики
// (факт ПК владельца: серверные снимки искались для чужого ID).
function snapshotMismatchDetail(accountId, careerAccountId) {
  if (accountId == null || careerAccountId == null) return null;
  if (String(accountId) === String(careerAccountId)) return null;
  const safeId = (v) => (/^\d{1,20}$/.test(String(v).trim()) ? String(v).trim() : '—');
  return (
    'ID выбранного аккаунта (' +
    safeId(accountId) +
    ') не совпадает с ID загруженной статистики (' +
    safeId(careerAccountId) +
    ') — проверьте ник и ID в шапке и обновите статистику. Периоды по локальным данным.'
  );
}

function clearRecent(list, one) {
  // П29RE29-RE02: регион цели канонизируется (com=na), запись без
  // известного региона совместима с целью, как web clearRecentNicknames.
  const entries = normalizeRecent(list);
  if (one == null)
    return []; /* DH2239D16-ZJY01 полная очистка только без аргумента, как web ZEQ04 */
  if (typeof one !== 'object') return entries;
  const oid = canonIdValue(
    safeGet(one, 'account_id') != null ? safeGet(one, 'account_id') : safeGet(one, 'accountId'),
  ); // DH0929D16-ZAA04; DH1354D16-ZDR04
  const onickRaw = safeGet(one, 'nickname');
  const onick = typeof onickRaw === 'string' ? cleanNick(onickRaw).toLowerCase() : ''; // DH0929D16-ZAA05 цель чистится как записи: NFC и невидимки
  const oregionRaw = safeGet(one, 'region');
  const oregion = normalizeRegion(oregionRaw);
  if (oregionRaw != null && oregionRaw !== '' && !oregion)
    return entries; /* DH1519D16-ZEQ05 явно заданный невалидный регион цели — ничего не удалять, не «без региона» */
  // DH1354D16-ZDR01: цель по ID без региона неоднозначна при том же ID в
  // нескольких регионах — удаляется одна запись (без региона в первую
  // очередь), а не все региональные сразу.
  let victimZDR = -1;
  if (oid && !oregion) {
    const cand = entries.map((x, i) => [x, i]).filter(([x]) => x.account_id === oid);
    if (cand.length > 1) victimZDR = (cand.find(([x]) => !x.region) || cand[0])[1];
  }
  return entries.filter((x, i) => {
    if (victimZDR >= 0) return i !== victimZDR;
    if (oid) return !(x.account_id === oid && (!x.region || !oregion || x.region === oregion));
    // DH0929D16-ZAA06: чип без ID удаляет только запись без ID того же
    // ника и того же региона; соседние чипы с ID и других регионов целы.
    return !(x.nickname.toLowerCase() === onick && !x.account_id && x.region === oregion);
  });
}

module.exports = {
  exactNickMatch,
  sortPlayersByExact,
  pickExactPlayer,
  normalizeRecent,
  recordRecent,
  clearRecent,
  TRANSIENT_UPDATE_STEPS,
  clearStaleUpdateState,
  snapshotFailDetail,
  snapshotMismatchDetail,
};
