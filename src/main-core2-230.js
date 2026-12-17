// main-core2-230.js — чистые функции/константы main (распил main.js
// порция 2, 2.3.0): дословно, без Electron/store/окон.
// biome-ignore-all format: дословный вынос из main.js (formatter там выкл).
// biome-ignore-all lint/correctness/noUnusedVariables: дословный вынос, catch (e) как в main.js.
const fs = require('node:fs');
const noteSwallowedError = (e) => { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }; // ПBF16-230
const { localAchPath, API_ERROR_KIND_TEXT, wgApiErrorMessage } = require('./main-core230.js');
const { scrubText } = require('./diagnostics-core2.js'); // LM03/LM05-230: scrub секретов
const { AI_PROVIDERS, cleanAiText, TOAST_CHANNELS, WIDGET_CHANNELS, BOOLEAN_CHANNELS, WIDGET_SETTINGS_FIELDS, WIDGET_SETTINGS_CHANNELS, channelAllowedForWindow, rejectedSettingsFields, isPlainObj, averagesToCompact, pruneTankSnapshots, DIRECT_UPDATE_BASE, REVOKED_KEYS_URL } = require('./main-core4-230.js'); // распил порция 4: байты/строки ratchet
const safeGet = (o, k) => { try { return o == null ? undefined : o[k]; } catch (_e) { return undefined; } }; // LM04-230
// 2.2.6/ОПТ230: тяжёлые модули ленивые — первый экран их не ждёт;
// require при первом обращении, дальше тот же объект. Traps
// has/ownKeys/getOwnPropertyDescriptor дают результат настоящего
// модуля; ошибка загрузки — исключение, отложенное до использования.
// Ленивым может быть только модуль без top-level использования в
// main.js и без побочных эффектов при require (проверено ОПТ230).
function lazyRequire(modulePath) {
  let mod = null;
  const load = () => { if (!mod) mod = require(modulePath); return mod; };
  // KP05-230: запись/defineProperty/delete/прототип — на настоящий модуль,
  // не теряются в пустом target и не бьют invariant прокси.
  return new Proxy({}, {
    get(_t, prop) { return load()[prop]; },
    set(_t, prop, v) { return Reflect.set(load(), prop, v); },
    deleteProperty(_t, prop) { return Reflect.deleteProperty(load(), prop); },
    defineProperty(_t, prop, d) { return Reflect.defineProperty(load(), prop, d); },
    getPrototypeOf() { return Reflect.getPrototypeOf(load()); },
    setPrototypeOf(_t, proto) { return Reflect.setPrototypeOf(load(), proto); },
    has(_t, prop) { return prop in load(); },
    ownKeys() { return Reflect.ownKeys(load()); },
    // LM01-230: frozen-модуль: non-configurable дескриптор вне target бил invariant Proxy на Object.keys/spread.
    getOwnPropertyDescriptor(_t, prop) { const d = Reflect.getOwnPropertyDescriptor(load(), prop); return d ? { ...d, configurable: true } : d; },
  });
}
const WgAccuracy = lazyRequire('./wg-accuracy.js');
const Pm228 = lazyRequire('./pm228.js');
const P1Features = lazyRequire('./renderer/p1-features.js');
function isAllowedAuthNavigation(url, callbackPort) {
  try {
    const u = new URL(String(url));
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    // AG3: loopback — только точный callback-порт и путь '/'.
    if (u.protocol === 'http:') return host === '127.0.0.1' && u.pathname === '/' && Number(callbackPort) > 0 && Number(u.port) === Number(callbackPort);
    if (u.protocol !== 'https:' || u.port) return false;
    // AG3: только точные хосты входа, без wildcard-поддоменов.
    return ['api.worldoftanks.eu', 'api.worldoftanks.com', 'api.worldoftanks.asia', 'api.worldoftanks.ru', 'login.wargaming.net'].includes(host); // П29PK29-PK10 только хосты входа/API, не весь портал Wargaming
  } catch (e) { return false; }
}
// 2.2.5: обрезка старых данных — снимки старше 400 дней и история
// боёв старше 120 дней не хранятся (см. также recordSnapshot: не
// больше 400 снимков). Вызывается из getState() — дёшево, раз в день
// реально что-то удаляет.
// 2.2.5: снимки — 400 дней (было 120 в 2.2.4): окно «365 дней» иначе
// недостижимо. Размер всё равно мал: 400 записей ≈ 60 КБ против
// лимита store.json 8 МБ. История боёв — по-прежнему 120 дней.
const SNAPSHOT_KEEP_DAYS = 400;
const BATTLE_HISTORY_KEEP_DAYS = 120;
const BATTLE_HISTORY_MAX_ENTRIES = 2000;
function fmtLogArg(a) {
  // KP06/LM05-230: читаемая строка и scrub секретов ({apiKey:…} verbatim в лог нельзя).
  if (a instanceof Error) return scrubText(a.name + ': ' + safeGet(a, 'message'));
  if (typeof a === 'string') return scrubText(a);
  if (a === undefined || typeof a === 'function' || typeof a === 'symbol' || typeof a === 'bigint') return String(a);
  try { const j = JSON.stringify(a); return scrubText(j === undefined ? String(a) : j); } catch (e) { noteSwallowedError(e); return scrubText(String(a)); }
}
// 2.2.7: база сессии для новых метрик виджета (фраги/опыт/засвет/
// точность) — тоталы карьеры на старте сессии. Карьеры или тотала нет —
// null: sessionStats честно вернёт null («—» в виджете), а не 0.
function sessionMetricBase(c) {
  // KP07-230: база — только целые счётчики >=0, мусор честно null.
  const t = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  return {
    baseFrags: c ? t(c.frags) : null,
    baseLosses: c ? t(c.losses) : null, // DH1404-HZ01
    baseXp: c ? t(c.xp) : null,
    baseSpotted: c ? t(c.spotted) : null,
    baseHits: c ? t(c.hits) : null,
    baseShots: c ? t(c.shots) : null,
    // 2.2.8: выживаемость и время жизни сессии — та же честная дельта
    // тоталов. Старая сессия без базы: null, пилюли нет до новой сессии.
    baseSurvived: c ? t(c.survived) : null,
    baseBattleTime: c ? t(c.battleTime) : null, baseDroppedCapture: c ? t(c.droppedCapture) : null,
  };
}
const RECENT_OPTIONS = [50, 100, 500, 1000];
// DH2144-U: shells.type обязателен — стандартный снаряд выбирается
// по типу, а не первый из карты (порядок карты тип не гарантирует).
const TANK_PROFILE_FIELDS = 'tank_id,name,tier,nation,type,images,default_profile.hp,default_profile.speed_forward,default_profile.shells.damage,default_profile.shells.penetration,default_profile.shells.type,default_profile.gun.fire_rate,default_profile.gun.reload_time,default_profile.gun.move_down_arc,default_profile.gun.move_up_arc,default_profile.gun.aim_time,default_profile.gun.dispersion,default_profile.turret.view_range,default_profile.engine.power,default_profile.weight,default_profile.armor.hull,default_profile.armor.turret';
// KP02-230: id танка — только положительный целый, без traversal.
function tankIconId(id) {
  const n = typeof id === 'string' && /^\d+$/.test(id.trim()) ? Number(id.trim()) : id;
  return Number.isSafeInteger(n) && n > 0 && n <= 999999999 ? n : null;
}
function blitzkitTankIconExe(id) { const n = tankIconId(id); return n == null ? null : '../assets/offline/tanks/big/' + n + '.webp'; } // 2.2.6: локальный файл вместо CDN BlitzKit
function pngDimensions(filePath) {
  // Только 24 байта заголовка PNG: файл любого размера не читается
  // целиком синхронно в main.
  let fd = null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 24 || st.size > 64 * 1024 * 1024) return null;
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(24);
    const read = fs.readSync(fd, buf, 0, 24, 0);
    // KP15-230: полная сигнатура PNG + IHDR (длина 13), не 4 байта.
    const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    if (read === 24 && sig.every((b, i) => buf[i] === b) && buf.readUInt32BE(8) === 13 &&
      buf.toString('ascii', 12, 16) === 'IHDR') {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && width <= 16384 && height > 0 && height <= 16384) return { width, height };
    }
  } catch (e) { noteSwallowedError(e);}
  finally { if (fd != null) { try { fs.closeSync(fd); } catch (e) { noteSwallowedError(e);} } }
  return null;
}
function coalesceSearch(map, fn, q, region, keyGen, kind) { // П23BO-FX05: kind='clan' — только там скобки тега снимаются
  // KP04-230: регион/ник нормализуем (регистр, NFC), fn может вернуть не-промис.
  // DH0844-CK10: поколение ключа WG в ключе склейки — смена ключа не
  // склеивается с запросом по старому ключу.
  // FH06-230: канонический ключ — регион trim/lower (без дефолта, GN02), скобки
  // тега клана [ABC] сняты, как в самом поиске.
  // IE09-230: канон как сам поиск — NFKC (fullwidth) и русская раскладка
  // ника (не клана: кириллическое имя клана — не раскладка).
  // DH1709-LJ03/LJ04: канон повторяет нормализацию самого поиска —
  // клан схлопывает внутренние пробелы/табы, ник приводит греческие
  // омоглифы к латинице (та же карта, что fixNickname/nickHomoglyphs).
  const homoglyphs = { 'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Χ':'X','ο':'o','ν':'v','α':'a','ε':'e','ι':'i','κ':'k','μ':'u','ρ':'p','τ':'t','υ':'u','χ':'x','ω':'w','Ա':'A','Ե':'E','Զ':'Z','Ի':'I','Լ':'L','Խ':'X','Կ':'K','Հ':'H','Մ':'M','Ս':'S','Վ':'V','Տ':'T','Օ':'O','Ֆ':'F','Ꭺ':'A','Ꭼ':'E','Ꭲ':'I','Ꭱ':'R','Ꮋ':'H','Ꮯ':'C','Ꮦ':'T','Ꮻ':'W' }; // П25DB-RF06: армянские/чероки омоглифы как fixNickname поиска
  /* П26EH-UQ01/UQ02: канон равен эффективной нормализации поиска.
     Чистая кириллица ищется первой как есть (раскладка — только при
     пустой выдаче), поэтому раскладку в ключ не применяем; смешанный
     ник поиск ведёт кириллическими омоглифами к латинице — их и
     применяем, а не раскладку. Диакритика складывается, как в поиске. */
  const cyrHomoglyphs = { 'А':'A','В':'B','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','С':'C','Т':'T','Х':'X','У':'Y','а':'a','е':'e','о':'o','р':'p','с':'c','х':'x','у':'y','в':'b','к':'k','м':'m','н':'h','т':'t','ѕ':'s','Ѕ':'S','ј':'j','Ј':'J','һ':'h','Һ':'H' }; /* DH0744D16-WZ02 канон омоглифов как поиск */
  const qRawZAA = typeof q === 'string' ? q : ''; const overlongZAA = qRawZAA.length > 256; /* DH2239D16-ZJY03 не-строковый запрос не коэрсится в чужой ключ */ let canonBase = (overlongZAA ? qRawZAA.slice(0, 256) : qRawZAA).normalize('NFKC').normalize('NFC').replace(/[\t\n\r\v\f]+/g, ' ').replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim(); // П25DB-RF06 + ПDH1129D15-ZK02: невидимки вне Cc/Cf канона как fixNickname поиска
  if (kind === 'clan') canonBase = canonBase.replace(/\s+/g, ' ');
  else if (!/^[А-Яа-яЁё0-9][А-Яа-яЁё0-9_]*$/.test(canonBase)) {
    /* П27FS-WG01: смешанный ник с доминирующей кириллицей поиск ведёт
       раскладкой (вввa -> ddda), а не омоглифами (bbba): канон повторяет
       выбор кандидата поиска, иначе TTL-кэш отдаёт чужую выдачу. */
    const cyrN = (canonBase.match(/[\u0400-\u04ff]/g) || []).length;
    const latN = (canonBase.match(/[A-Za-z]/g) || []).length;
    const ruKeysFS = 'йцукенгшщзхъфывапролджэячсмитьбюё';
    const enKeysFS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
    const uaKeysFR = { і: 's', І: 'S', ї: ']', Ї: '}', є: "'", Є: '"', ґ: '`', Ґ: '~' }; const layoutFS = [...canonBase].map((ch) => { if (uaKeysFR[ch]) return uaKeysFR[ch]; const i = ruKeysFS.indexOf(ch.toLowerCase()); if (i < 0) return ch; /* П27FR-WG01 украинская раскладка как fixNickname */ const en = enKeysFS[i]; return ch === ch.toLowerCase() ? en : en.toUpperCase(); }).join('');
    if (latN > 0 && cyrN > latN && /^[A-Za-z0-9][A-Za-z0-9_]{1,63}$/.test(layoutFS)) canonBase = layoutFS;
    else
    /* П27EV-VN06: диакритика до омоглифов, как в поиске (е+U+0301 ≠ ex). */
    canonBase = [...canonBase.replace(/ß/g, 'ss').replace(/[æÆ]/g, (c) => (c === 'Æ' ? 'AE' : 'ae')).replace(/[œŒ]/g, (c) => (c === 'Œ' ? 'OE' : 'oe')).replace(/[øØ]/g, (c) => (c === 'Ø' ? 'O' : 'o')).replace(/[łŁ]/g, (c) => (c === 'Ł' ? 'L' : 'l')).replace(/[đĐ]/g, (c) => (c === 'Đ' ? 'D' : 'd')).replace(/[þÞ]/g,(c)=>c==='Þ'?'TH':'th').replace(/[ðÐ]/g,(c)=>c==='Ð'?'D':'d').replace(/[ħĦ]/g,(c)=>c==='Ħ'?'H':'h').replace(/[ŋŊ]/g,(c)=>c==='Ŋ'?'N':'n').replace(/ı/g,'i').normalize('NFD').replace(/([A-Za-z0-9_])[\u0300-\u036f]+/g, '$1').replace(/([А-Яа-яЁёІіЇїЄєҐґ])[\u0300\u0301]+/g, '$1') /* П28KR28-KW03 ударение после цифры/кириллицы, ё/й целы */.normalize('NFC')].map((ch) => homoglyphs[ch] || cyrHomoglyphs[ch] || ch).join('');
  }
  const canonQ = (kind === 'clan' ? canonBase.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() : canonBase).toLowerCase(); // П24BK-NG07
  // П23BV-GN02: пустой регион = «регион из настроек» в поиске, а не eu:
  // ключ не подставляет eu, вызывающие разрешают регион до coalesce.
  const typeTagZJY = [typeof q, typeof region, typeof keyGen, typeof kind].join('/'); /* DH2239D16-ZJY03 тип запроса/региона/поколения/вида — часть ключа, валидация типов поиска не обходится кэшем */
  const regionKeyZJY = (typeof region === 'string' ? region : '').trim().toLowerCase().replace(/^com$/, 'na');
  const key = overlongZAA
    ? JSON.stringify([regionKeyZJY, 'overlong:' + qRawZAA.length + ':' + (() => { let h = 2166136261; for (let i = 0; i < qRawZAA.length; i++) { h ^= qRawZAA.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); })() + ':' + (typeof kind === 'string' ? kind : ''), typeof keyGen === 'string' ? keyGen : '', typeTagZJY])
    : JSON.stringify([regionKeyZJY, canonQ, typeof keyGen === 'string' ? keyGen : '', typeof kind === 'string' ? kind : '', typeTagZJY]);
  // DH1709-LJ08: подсказка раскладки персональна вызывающему — латинский
  // запрос не получает чужую «русскую раскладку» склеенного кириллического.
  // П24BK-NG05: глубокая копия выдачи — мутация вызывающего не
  // отравляет TTL-кэш и не видна следующим вызывающим.
  const cloneResult = (v) => { /* DH2239D16-ZJY05 цикл/глубина/бросающий геттер выдачи не роняют поиск стеком */
    const seenZJY = new WeakMap();
    const walkZJY = (x, depthZJY) => {
      if (!x || typeof x !== 'object') return x;
      if (seenZJY.has(x)) return seenZJY.get(x);
      if (depthZJY > 64) return null;
      if (Array.isArray(x)) {
        const arrZJY = [];
        seenZJY.set(x, arrZJY);
        let lenZJY = 0;
        try { lenZJY = Math.min(x.length || 0, 10000); } catch { lenZJY = 0; }
        for (let iZJY = 0; iZJY < lenZJY; iZJY++) {
          let elZJY;
          try { elZJY = x[iZJY]; } catch { elZJY = null; }
          arrZJY.push(walkZJY(elZJY, depthZJY + 1));
        }
        return arrZJY;
      }
      const o = {};
      seenZJY.set(x, o);
      let keysZJY = [];
      try { keysZJY = Object.keys(x).slice(0, 10000); } catch { keysZJY = []; }
      for (const k of keysZJY) {
        let valZJY;
        try { valZJY = x[k]; } catch { continue; }
        try { Object.defineProperty(o, k, { value: walkZJY(valZJY, depthZJY + 1), enumerable: true, writable: true, configurable: true }); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* битый ключ пропущен */ }
      }
      return o;
    };
    return walkZJY(v, 0);
  };
  const forCaller = (r) => {
    if (!r || typeof r !== 'object') return r;
    const out = cloneResult(r);
    // П25BZ-OF02: обе подсказки персональны: раскладка — кириллическому
    // запросу, исправление омоглифов — запросу с греческими символами.
    const qStr = typeof q === 'string' ? q : ''; /* DH2239D16-ZJY03 */
    const hasCyr = /[а-яёА-ЯЁіїєґІЇЄҐѕЅјЈһҺ]/.test(qStr); /* DH0744D16-WZ02 украинская/сербская кириллица — тоже ввод с исправлением */
    const hasGreek = /[\u0370-\u03ff\u0530-\u058f\u13a0-\u13ff]/.test(qStr); // П25DB-RF06
    const hasFullwidth = /[\uff01-\uff5e\u3000]/.test(qStr);
    const hasCyrHomoglyphGH = hasCyr && /[A-Za-z]/.test(qStr); // П27GH-WQ09 смешанный омоглиф
    const hasDiacriticFJ = /[\u00c0-\u024f]|[\u0300-\u036f]/.test(qStr.normalize('NFD')); // П27FJ-WB05 складка диакритики поиска — подсказка персональна запросу с диакритикой
    const hasCompatWZ = qStr.normalize('NFKC') !== qStr && !hasFullwidth; /* DH0744D16-WZ05 NFKC-совместимые символы (лигатуры и т.п.) нормализуются поиском */
    const hasInvisibleZK = /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/u.test(qStr); // ПDH1129D15-ZK01
    if (out.layoutFixed && !hasCyr && !hasGreek && !hasFullwidth && !hasDiacriticFJ && !hasInvisibleZK && !hasCompatWZ) delete out.layoutFixed; /* DH0744D16-WZ05 */
    if (typeof out.message === 'string') {
      if (!hasCyr) out.message = out.message.replace(/Похоже, ник набран в русской раскладке(?:«[^»]*»|[^.])*\.\s*/, '');
      if (!hasCyr) out.message = out.message.replace(/Ввод неоднозначен: возможен также ник(?:«[^»]*»|[^.])*\.\s*/, ''); // ПDH1129D15-ZK01 вторая фраза неоднозначности персональна
      if (!hasInvisibleZK) out.message = out.message.replace(/Невидимые символы в нике убраны(?:«[^»]*»|[^.])*\.\s*/, ''); // ПDH1129D15-ZK01
      if (!hasGreek && !hasFullwidth && !hasDiacriticFJ && !hasCyrHomoglyphGH && !hasCompatWZ) { /* DH0744D16-WZ05 */
        out.message = out.message.replace(/Исправили похожие символы в нике автоматически(?:«[^»]*»|[^.])*\.\s*/, '');
        out.message = out.message.replace(/Исправили похожие символы — ищем как(?:«[^»]*»|[^.])*\.\s*/, ''); // ПDH1129D15-ZK01 короткая форма key-layout
      }
      out.message = out.message.trim();
      // ПDH0024D16-SH05: сообщение о несоответствии называет запрос вызывающего, не первого из кэша склейки.
      const qDispSH = (kind === 'clan' ? qStr.replace(/[[\]]/g, '') : qStr).trim();
      if (qDispSH) {
        // П30ZBE01: замена функцией — $&/$'/$$ в запросе дословны,
        // строковая замена искажала сообщение.
        const substSH = (m, a, b) => a + qDispSH + b;
        out.message = out.message
          .replace(/(не начинается с «)[^»]*(»)/, substSH)
          .replace(/(названия или тега с «)[^»]*(»)/, substSH);
      }
    }
    // ПDH0859-WQ09: подсказка нормализации добавляется вызывающему с
    // диакритикой/омоглифами/fullwidth и при попадании в кэш чужого написания.
    if (kind === 'clan' && out.ok !== false && typeof out.message === 'string') { const hasBracketsUB = /[[\]]/.test(qStr); if (!hasBracketsUB) out.message = out.message.replace(/Запрос изменён: скобки тега сняты(?:«[^»]*»|[^.])*\.\s*/, '').trim(); else if (!/скобки тега сняты/.test(out.message)) /* DH1519D16-ZEQ01 граница подсказки — закрывающая кавычка, не первая точка запроса */ out.message = ('Запрос изменён: скобки тега сняты, ищем «' + qStr.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() + '». ' + out.message).trim(); } // ПDH0306D16-UB04 подсказка скобок персональна вводу
    if (kind === 'clan' && typeof out.message === 'string') { const clanQueryDisp = qStr.replace(/[[\]]/g, '').replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').replace(/\s+/g, ' ').trim(); out.message = hasInvisibleZK ? (/Невидимые символы в запросе клана сняты/.test(out.message) ? out.message : ('Невидимые символы в запросе клана сняты, ищем «' + clanQueryDisp + '». ' + out.message).trim()) : out.message.replace(/Невидимые символы в запросе клана сняты(?:«[^»]*»|[^.])*\.\s*/, '').trim(); }
    const clanKindNM = kind === 'clan' || kind === 'members'; if (clanKindNM && typeof out.message === 'string') { delete out.layoutFixed; out.message = out.message.replace(/Исправили похожие символы в нике автоматически(?:«[^»]*»|[^.])*\.\s*/, '').trim(); } // П28NM28-NM04 подсказка персональна виду поиска
    if (!clanKindNM && (hasDiacriticFJ || hasGreek || hasFullwidth || hasCyrHomoglyphGH || hasCompatWZ) && out.ok !== false /* DH0744D16-WZ05 */ && !(typeof out.message === 'string' && out.message.includes('Исправили похожие символы'))) {
      out.layoutFixed = true;
      out.message = 'Исправили похожие символы в нике автоматически — ищем по нормализованному написанию. ' + (typeof out.message === 'string' ? out.message : ''); out.message = out.message.trim();
    }
    if (kind === 'clan' && out.ok !== false && typeof out.message === 'string' && !/названи[ея] или тег/.test(out.message)) { const clanNoteNM = (hasFullwidth || hasCompatWZ) && !hasDiacriticFJ && !hasGreek ? /* DH0744D16-WZ05 лигатура клана — та же подсказка */ 'Исправили похожие символы в названии или теге клана автоматически — ищем по нормализованному написанию. ' : hasDiacriticFJ || hasGreek ? 'Название или тег клана ищем по введённому написанию, без складки похожих символов — проверьте написание. ' : ''; if (clanNoteNM) out.message = (clanNoteNM + out.message).trim(); } // П28NM28-NM04 клан: складки диакритики нет и не обещаем
    return out;
  };
  /* DH2319D16-ZKJ04 сверхдлинный запрос не склеивается и не кэшируется: 32-битный FNV — не идентичность */
  if (overlongZAA) { const ctrlOverZKJ = new AbortController(); let rawOverZKJ; try { rawOverZKJ = fn(q, region, ctrlOverZKJ.signal); } catch (e) { rawOverZKJ = Promise.reject(e); } return Promise.resolve(rawOverZKJ).then(forCaller); }
  const hit = map.get(key);
  if (hit) {
    // DH1709-LJ09: короткий TTL-кэш успешной выдачи (45 с), ключ уже
    // включает регион, канон запроса и поколение ключа WG.
    if (hit.cached && hit.expiresAt > Date.now() && hit.expiresAt - 45000 <= Date.now()) /* DH1106D16-ZBM02 откат часов не продлевает TTL */ return Promise.resolve(forCaller(hit.cached));
    if (hit.cached) map.delete(key);
    else return hit.p.then(forCaller);
  }
  // DH1554-JQ03 + П25CN-PW02: поверхности делят один Map, чужой
  // летящий поиск не отменяем и не вытесняем — вытеснение летящей
  // записи ломало single-flight (повтор давал второй запрос WG).
  // Кап 8 держится вытеснением только завершённых TTL-записей;
  // летящих временно может быть больше, prune после завершения
  // возвращает Map к капу.
  const pruneCoalesce = () => {
    for (const [k, v] of map) {
      if (map.size <= 8) break;
      if (v && v.cached) {
        map.delete(k);
        if (v.ctrl) v.ctrl.abort();
      }
    }
  };
  pruneCoalesce();
  const ctrl = new AbortController();
  let raw;
  try { raw = fn(q, region, ctrl.signal); } catch (e) { raw = Promise.reject(e); }
  const entry = { p: null, ctrl, cached: null, expiresAt: 0 };
  const p = Promise.resolve(raw).then((r) => {
    // ПDH1129D15-ZK07: противоречивая пустая выдача (total>0 при пустом
    // списке) не кэшируется — сообщение велит повторить, повтор обязан
    // реально переспросить WG, а не отдать ту же пустоту 45 с.
    const emptyCountedZK = r && ((Array.isArray(r.players) && !r.players.length) || (Array.isArray(r.clans) && !r.clans.length)) && (Number(r.total) > 0 || r.emptyCounted === true || r.countMismatch === true); /* DH1749D16-ZGD09 противоречивая пустота не кэшируется обычной пустой выдачей */
    const partialZEQ = r && (r.partial === true || (typeof r.message === 'string' && /Следующая страница выдачи не загрузилась|Сервер повторил страницу выдачи|Точный запрос не удался|Точный запрос вернул повреждённые данные|Точный запрос вернул пустой список/ /* DH2106D16-ZIQ05 */.test(r.message))); /* DH1519D16-ZEQ02 частичная выдача после сбоя страницы не кэшируется, повтор переспрашивает */
    if (r && r.ok && kind !== 'members' && !emptyCountedZK && !partialZEQ) { entry.cached = cloneResult(r); entry.expiresAt = Date.now() + 45000; } // П24BK-NG05
    return r;
  }).finally(() => { if (!entry.cached && map.get(key) === entry) map.delete(key); pruneCoalesce(); }); // П25CN-PW02
  entry.p = p;
  map.set(key, entry);
  return p.then(forCaller);
}
// 2.2.5 (п.10/12/13): лига рейтинговых боёв из mm_rating.
// Шкала лиг Blitz: Bronze <2000, Silver 2000–2999, Gold 3000–3999,
// Platinum 4000–4999, Diamond ≥5000. mm_rating null — null: это
// «межсезонье» (вне сезона API поле не отдаёт). Прогресс калибровки
// API не публикует — не вычисляется и не показывается.
function ratedLeague(mm, calibrationBattlesLeft, isRecalibration) {
  return WgAccuracy.ratedLeague(mm, calibrationBattlesLeft, isRecalibration); /* П25CI-PG02 */
}
const RATED_LEAGUE_RU = { Bronze: 'Бронза', Silver: 'Серебро', Gold: 'Золото', Platinum: 'Платина', Diamond: 'Бриллиантовая' };
function buildCareer(id, info) {
  info = info && typeof info === 'object' ? info : {};
  const all = (info.statistics && info.statistics.all) || {};
  const rating = (info.statistics && info.statistics.rating) || {};
  // Строгий счётчик: целое >=0 (чистая числовая строка допустима), иначе
  // null — отсутствие/мусор не превращается в 0 и не склеивается строкой.
  const cnt = (v) => {
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    return Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : null;
  };
  const pct = (numV, denV) => {
    const n = cnt(numV);
    const d = cnt(denV);
    return n == null || !d || n > d ? null : Pm228.honestPct(n, d).value; // DH1559-JV04: края 99,99/0,01, не ложные 100,00/0,00
  };
  const avg = (totalV, denV, cap) => {
    const t = cnt(totalV);
    const d = cnt(denV);
    // LIVE230: среднее выше физического потолка — невозможное, null
    // (паритет с web: урон 20000/бой, опыт 10000/бой), не цифра.
    return t == null || !d || (cap != null && t > Math.max(cap * d, cap === 20000 ? 50000 : 0)) ? null : Math.round(t / d); /* DH0029D17-ZLC02 среднее одного боя до 50000 */
  };
  const timeMs = (v) => {
    const n = cnt(v);
    const maxSec = Math.floor(Date.now() / 1000) + 86400;
    return n == null || n <= 0 || n > maxSec ? null : n * 1000;
  };
  const b = cnt(all.battles);
  const rbRawNS = cnt(rating.battles); const rb = rbRawNS != null && rbRawNS <= 1000000 ? rbRawNS : null; // П28NS28-NS06 бои сезона выше физического капа — не факт и не доказательство рейтинга
  const wins = cnt(all.wins);
  const survived = cnt(all.survived_battles);
  const battleTimeRaw =
    info.private && info.private.battle_life_time != null
      ? info.private.battle_life_time
      : info.battle_life_time;
  // П24BK-NG04: сырые тоталы в физических границах на бой, как web.
  const capRaw = (v, perBattle, absCap) => { const n = cnt(v); return n == null ? null : b != null ? (n <= perBattle * b ? n : null) : n <= absCap ? n : null; };
  const battleTime = capRaw(battleTimeRaw, 3600, 36000000000);
  const deaths = b != null && survived != null && survived <= b ? b - survived : null;
  // ПCZ4-230: невозможные победы/поражения не показываются как правда.
  const lossesRaw = cnt(all.losses);
  const winsOk = wins != null && b != null && wins <= b && (lossesRaw == null || wins + lossesRaw <= b) ? wins : null;
  const lossesOk = lossesRaw != null && b != null && lossesRaw <= b && (wins == null || wins + lossesRaw <= b) ? lossesRaw : null;
  const ratedWinsRaw = cnt(rating.wins);
  const ratedLossesRaw = cnt(rating.losses);
  const ratedWinsOk = ratedWinsRaw != null && rb != null && ratedWinsRaw <= rb &&
    (ratedLossesRaw == null || ratedWinsRaw + ratedLossesRaw <= rb) ? ratedWinsRaw : null;
  const ratedLossesOk = ratedLossesRaw != null && rb != null && ratedLossesRaw <= rb &&
    (ratedWinsRaw == null || ratedWinsRaw + ratedLossesRaw <= rb) ? ratedLossesRaw : null;
  return {
    clanId: cnt(info.clan_id) > 0 ? cnt(info.clan_id) : null, clanIdKnown: Object.hasOwn(info, 'clan_id'), // FQ01-230: свой клан / без клана / неизвестно
    nickname: typeof info.nickname === 'string' && info.nickname.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim() ? [...info.nickname.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim()].slice(0, 64).join('') : null, accountId: cnt(id) > 0 ? cnt(id) : null, // KP20-230
    // ПCZ4-230: рейтинг неизвестен — total неизвестен, а не regular-only.
    totalBattles: b == null || rb == null || b + rb > 30000000 ? null : b + rb, regularBattles: b, // П29PH29-PH05 итог боёв до 3e7 в обоих деревьях, как web LY07
    ratedBattles: rb, ratedWins: ratedWinsOk, tournamentBattles: null,
    ratedWinrate: pct(ratedWinsOk, rb), // KP08-230: противоречие побед — не винрейт
    ratedAvgDamage: avg(rating.damage_dealt, rb, 20000), // П29RG29-RG04 среднее только от капированных боёв сезона, как web
    ratedLosses: ratedLossesOk, ratedDamageDealt: cnt(rating.damage_dealt) != null && rb != null && (rb === 0 ? cnt(rating.damage_dealt) === 0 : cnt(rating.damage_dealt) <= Math.max(rb * 20000, 50000)) /* DH0029D17-ZLC02 */ ? cnt(rating.damage_dealt) : null, // DH1559-JV07 классом и рейтинг
    // П24AF-230: ratedMmRating — ОТОБРАЖАЕМЫЙ рейтинг сезона
    // (3000 + mm_rating*10), не сырой mm_rating API; в калибровке
    // игра рейтинг не показывает — null. Сезонные бои/победы — сырой
    // счётчик API до карьерного пола (570/326 у владельца, не 6894).
    ratedMmRating: WgAccuracy.ratingView(rating).calibrating || WgAccuracy.ratingView(rating).mmRating == null ? null : WgAccuracy.displayRating(rating.mm_rating), // П26DM-230 SE03: ноль боёв сезона — честный прочерк /* П25CI-PG02: единый разбор калибровки, строка '5' тоже */
    ratedBattlesSeason: rb, ratedWinsSeason: ratedWinsOk, ratedCalibrationLeft: WgAccuracy.ratingView(rating).calibrationBattlesLeft, ratedCurrentSeason: WgAccuracy.ratingView(rating).currentSeason, ratedIsRecalibration: WgAccuracy.ratingView(rating).isRecalibration, ratedMmScale: 'display', // П29RG29-RG01 остаток калибровки верхним полем, как web
    ratedLeague: WgAccuracy.ratingView(rating).league, ratingView: WgAccuracy.ratingView(rating), clanStats: WgAccuracy.clanStatsView(info), /* П26DM-230 SE03 лига из того же гейта, что рейтинг; П25CI-PG01 */
    wins: winsOk, losses: lossesOk,
    winrate: pct(winsOk, b), // KP08-230
    avgDamage: avg(all.damage_dealt, all.battles, 20000),
    avgXp: avg(all.xp, all.battles, 10000),
    battleTime: battleTime,
    avgBattleTime: battleTime != null && b && battleTime / b <= 3600 ? Math.round(battleTime / b) : null, // KP09-230: бой не длится годы
    updatedAt: timeMs(info.updated_at),
    lastBattleTime: timeMs(info.last_battle_time),
    hitRate: capRaw(all.shots, 1000, 10000000000) == null ? null : pct(all.hits, all.shots), // П24BK-NG04
    hits: cnt(all.hits) != null && capRaw(all.shots, 1000, 10000000000) != null && cnt(all.hits) <= cnt(all.shots) ? cnt(all.hits) : null, /* DH0109D17-ZLO10 пара shots/hits целиком */ shots: capRaw(all.shots, 1000, 10000000000), spotted: capRaw(all.spotted, 7, 70000000), droppedCapture: capRaw(all.dropped_capture_points, 100, 100000000), // KP08-230 + П24BK-NG04 + П28MD28-MG06 оборона базы ≤100/бой, при нуле боёв только 0
    // survived=0 — честные 0%, а не null; survived>battles — null.
    survival: pct(all.survived_battles, all.battles),
    survived: survived != null && b != null && survived <= b ? survived : null, // KP08-230
    avgSpotted: cnt(all.spotted) == null || !b || cnt(all.spotted) / b > 7 ? null : Pm228.ratio2(cnt(all.spotted), b), // LIVE230: >7 засветов/бой невозможно
    damageDealt: cnt(all.damage_dealt) != null && b != null && (b === 0 ? cnt(all.damage_dealt) === 0 : cnt(all.damage_dealt) <= Math.max(b * 20000, 50000)) /* DH0029D17-ZLC02 */ ? cnt(all.damage_dealt) : null, damageReceived: cnt(all.damage_received) != null && b != null && (b === 0 ? cnt(all.damage_received) === 0 : cnt(all.damage_received) / b <= 20000) ? cnt(all.damage_received) : null, // DH1559-JV07: невозможный тотал не хранится как факт и не едет в базу сессии
    damageRatio: !b || cnt(all.damage_dealt) == null || !cnt(all.damage_received) || cnt(all.damage_dealt) > Math.max(b * 20000, 50000) || cnt(all.damage_received) / b > 20000 /* DH0029D17-ZLC02 */ || cnt(all.damage_dealt) / cnt(all.damage_received) > 20 ? null : Pm228.ratio2(cnt(all.damage_dealt), cnt(all.damage_received)), // KP09-230 + П25BY-OB02: без боёв и из невозможных тоталов коэффициента нет
    destructionRatio: deaths && cnt(all.frags) != null && b && cnt(all.frags) <= Math.max(b * 7, 14) /* DH0029D17-ZLC03 */ ? Pm228.ratio2(cnt(all.frags), deaths) : null, frags: cnt(all.frags) != null && ((b === 0 && cnt(all.frags) === 0) || (b && cnt(all.frags) <= Math.max(b * 7, 14))) /* DH0029D17-ZLC03 */ ? cnt(all.frags) : null, deaths: deaths, // DH1654-LB06: фраги не выше 7 на бой
    xp: capRaw(all.xp, 10000, 100000000000), // П24BK-NG04
    fragsPerBattle: cnt(all.frags) == null || !b || cnt(all.frags) > Math.max(b * 7, 14) /* DH0029D17-ZLC03 */ ? null : Pm228.ratio2(cnt(all.frags), b), // LIVE230: >7 фрагов/бой невозможно
    recordDamage: null, recordFrags: cnt(all.max_frags) != null && cnt(all.max_frags) <= 15 ? cnt(all.max_frags) : null, recordXp: cnt(all.max_xp) != null && cnt(all.max_xp) <= 30000 ? cnt(all.max_xp) : null, apiMaxFrags: cnt(all.max_frags) != null && cnt(all.max_frags) <= 15 ? cnt(all.max_frags) : null, apiMaxXp: cnt(all.max_xp) != null && cnt(all.max_xp) <= 30000 ? cnt(all.max_xp) : null, // KP09-230: рекорды в физических границах
    wins365: null, battles365: null, winrate365: null,
    createdAt: timeMs(info.created_at) == null ? null : cnt(info.created_at),
    sourceLabel: 'Живые данные Wargaming API'
  };
}
// Текущее значение цели — по ЕЁ метрике (не все цели по среднему урону).
function goalCurrentValue(g, c) {
  if (!c || typeof c !== 'object') return null;
  // KP10-230: мусорный current/неизвестная метрика/нет поля — null, не NaN/чужая метрика.
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const metric = safeGet(g, 'metric'); // EF19: регистронезависима
  const m = typeof metric === 'string' && metric.trim() ? metric.trim().toLowerCase() : 'avgdamage';
  if (!['winrate', 'survival', 'accuracy', 'battles', 'avgdamage'].includes(m)) return null;
  // CI04/GW-P10: процентный домен 0..100, невозможное цель не закрывает.
  const pct = ['winrate', 'survival', 'accuracy'].includes(m);
  // П24BH-MY01: домен всех метрик, как капы создания: бои — целое
  // до 1e6, средний урон до 20000; невозможное — null, не факт.
  const inDomain = (v) =>
    v != null && v >= 0 && (!pct || v <= 100) &&
    (m !== 'battles' || (Number.isInteger(v) && v <= 1000000)) &&
    (m !== 'avgdamage' || v <= 20000)
      ? v
      : null;
  const current = safeGet(g, 'current'); // LM07: чтение один раз
  // KP10-230: current ПРИСУТСТВУЕТ, но мусор ('abc'/true/NaN) — честный
  // null: подмена карьерным значением маскировала битую цель (NaN=100).
  // Карьера — только когда current нет (undefined/null).
  if (current != null) return inDomain(num(current));
  if (m === 'winrate') return inDomain(num(c.winrate));
  if (m === 'survival') return inDomain(num(c.survival));
  if (m === 'accuracy') return inDomain(num(c.hitRate) != null ? num(c.hitRate) : num(c.accuracy));
  if (m === 'battles') return inDomain(num(c.totalBattles));
  return inDomain(num(c.avgDamage));
}
// ФРОНТ-A-230: цель валидируется на границе записи, как дневные цели:
// процентная цель >100 недостижима по построению, бои — целое число,
// урон — в физических границах; мусор не сохраняется молча.
function normalizeGoal(g) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
  const id = typeof g.id === 'string' && g.id.trim().length <= 64 ? g.id.trim() : ''; // П25CV-QQ12 id длиннее 64 — отказ, не усечение
  const metricRaw = typeof g.metric === 'string' ? g.metric.trim().toLowerCase() : '';
  const metric = metricRaw === 'avgdamage' ? 'avgDamage' : metricRaw;
  // П24BH-MY03: управляющие/bidi знаки из заголовка вырезаются.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются/запрещены намеренно (санитайзер)
  const title = typeof g.title === 'string' ? g.title.replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim() : ''; // П25CV-QQ03 заголовок длиннее 120 — отказ ниже, не усечение
  const target = typeof g.target === 'number' ? g.target : NaN;
  if (!id || !/^[A-Za-z0-9._-]+$/.test(id) || !title || title.length > 120 || !Number.isFinite(target) || target <= 0) return null; // ПDH0846-BX11 + П25CV-QQ03
  if (['winrate', 'survival', 'accuracy'].includes(metric)) {
    if (target > 100) return null;
  } else if (metric === 'battles') {
    if (!Number.isInteger(target) || target > 1000000) return null;
  } else if (metric === 'avgDamage') {
    if (target > 20000) return null; // DH1654-LA06: средний урон — физический кап 20000, цель выше недостижима
  } else return null;
  return { id, metric, target, title };
}
// Medal image URL normalizer (2.1.9, переписан 11 дек 2026 — «всё наше»):
// энциклопедия WG отдаёт image/image_big как http-адреса, protocol-relative
// // адреса или голые относительные пути. Теперь всё это переписывается
// ТОЛЬКО в локальный файл комплекта (assets/offline/achievements/wg/<имя>.png,
// renderer грузит его из asar без сети). Если локального файла нет (новая
// медаль из живой энциклопедии) — null: рендерер покажет локальную запасную
// (ACH_IMG_FALLBACK) или ★. Сетевых адресов картинок здесь больше нет.
function normalizeAchImage(u) {
  if (!u || typeof u !== 'string') return null;
  const v = u.trim();
  if (!v) return null;
  // KP01-230: data:/blob: наружу не отдаём (рендерер грузит только локальное).
  if (/^(data|blob):/i.test(v)) return null;
  // 2.2.7 (медали): уже нормализованный локальный путь возвращаем как
  // есть — иначе «ремонт» кэша в fetchAchievementsMeta стирал его в
  // null, и картинки из wg/ пропадали навсегда до очистки кэша.
  // KP01-230: локальный путь — только плоское имя файла без traversal.
  if (v.indexOf('../assets/offline/achievements/') === 0) {
    return /^\.\.\/assets\/offline\/achievements\/(?:wg|wikia|own)\/[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:png|webp)$/.test(v) && !v.includes('..png') && !v.slice(3).split('/').includes('..') ? v : null; // 2.3.0: ведущий ../ — не traversal
  }
  let p = v;
  // 2.2.7 (медали, баг A): protocol-relative URL (//host/static/...) —
  // это https-URL без схемы: раньше срезка // оставляла хост, regex
  // ^\/static\/ не срабатывал → null → ★.
  if (p.startsWith('//')) p = 'https:' + p;
  if (/^https?:\/\//i.test(p)) p = p.replace(/^https?:\/\/[^/]+/i, '');
  const m = p.match(/^\/static\/[^/]+\/wotb?\/encyclopedia\/achievement\/(?:big|small)\/([^/?#]+)$/);
  // KP01-230: basename '..'/traversal — не файл медали.
  if (m && /^[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:png|webp)$/.test(m[1]) && !m[1].includes('..')) return localAchPath('wg', m[1]);
  return null;
}
// Имя награды без технического ID (2.2.2): энциклопедия WG отдаёт
// русские имена с ID в скобках — «Решающий вклад»
// (medalCrucialContribution), «Братья по оружию»
// (medalBrothersInArms) — всего у 127 из 139 наград имя такое. В
// приложении показывается только русское имя, без скобок. Срезается
// только хвостовой (...) из латинских букв/цифр/подчёркиваний;
// осмысленные скобки (например, «Участник сезона «Новый старт»» —
// там скобки вокруг ID, а не вокруг слов) тоже уходят только если
// внутри один идентификатор. (function declaration — hoisted,
// используется и миграцией 2.2.2 выше.)
function cleanAchName(name) {
  // KP17-230: не-строка/пустое после срезки ID — честный null.
  if (typeof name !== 'string') return null;
  const clean = name.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').replace(/\s*\([A-Za-z0-9_]+\)\s*$/, '').trim(); // ПDH0306D16-UC08 невидимки вне Cc/Cf, как ME01
  return clean ? [...clean].slice(0, 256).join('') : null; /* DH2306D16-ZKC07 кап имени медали 256 в cleanAchName */
}
// 2.2.6 (D-M1, п.102; переписано D-M1-fix): ЕДИНЫЙ классификатор
// ошибок WG/сети для UI: {kind, messageRu}. kind: network (нет сети) /
// timeout (таймаут) / auth (ключ неверный/отозван) / rate-limit
// (лимит WG) / server (сервер WG недоступен или вернул ошибку) /
// parse (не JSON) / not-found (404 — метод/ресурс API не найден).
// Рендерер показывает только messageRu (renderer/index.html:2148),
// kind нигде не ветвится — новый kind 'not-found' безопасен.
// Порядок важен: HTTP-статус проверяется ДО сетевых паттернов и ДО
// catch-all, иначе 429/404/401 снова падали бы в network/server.
// Неизвестная ошибка — 'server', а не 'network': «Нет сети» без
// сетевой причины — ложь.
function classifyError(err, data) {
  // LM04/LM03-230: бросающий getter не роняет классификатор; текст — через scrub.
  // DX-230: sg/scrub локальны (extracted-путь без соседних хелперов);
  // в проде scrub — импортированный scrubText, fallback только без него.
  const sg = (o, k) => { try { return o == null ? undefined : o[k]; } catch (_e) { return undefined; } };
  const scrub = typeof scrubText === 'function' ? scrubText : (s) => String(s == null ? '' : s).replace(/(token|secret|password|api[_-]?key)\S*/gi, '$1=<redacted>');
  const rawMsg = sg(err, 'message'); const m = scrub(typeof rawMsg === 'string' ? rawMsg : '');
  if (String(sg(err, 'code') || '') === 'ABORT_ERR' || (sg(err, 'name') === 'AbortError' && !/timeout|timed out/i.test(m))) return { kind: 'aborted', messageRu: 'Запрос отменён.' }; /* DH1519D16-ZEQ07 AbortError по имени — отмена, таймаут назван в сообщении */ // явная отмена важнее сопутствующего статуса
  if (err instanceof SyntaxError || /не JSON|непонятный ответ|Unexpected token|is not valid JSON/i.test(m)) return { kind: 'parse', messageRu: 'API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.' };
  // ПDX31-wgapi: тело WG важнее HTTP-статуса — 403 с
  // REQUEST_LIMIT_EXCEEDED это лимит, а не битый ключ (как в
  // classifyApiError; раньше классификаторы расходились).
  const rawErr = sg(data, 'error');
  const e = rawErr && typeof rawErr === 'object' ? rawErr : {};
  const eMsg = sg(e, 'message');
  const errWgRaw0 = sg(err, 'wgErrorMessage'); const errWgRaw = typeof errWgRaw0 === 'string' ? errWgRaw0.trim().toUpperCase() : ''; const errWg = /^[A-Z][A-Z0-9_]{2,63}$/.test(errWgRaw) ? errWgRaw : ''; // П25DG-RP02
  const wmsg = (typeof rawErr === 'string' ? rawErr : typeof eMsg === 'string' && eMsg ? eMsg : errWg).trim().toUpperCase(); /* DH1519D16-ZEQ08 message только строка */
  const eCode = sg(e, 'code'); const wcode = Number.isInteger(eCode) ? String(eCode) : typeof eCode === 'string' && /^\+?\d+$/.test(eCode.trim()) ? eCode.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') : Number.isInteger(sg(err, 'wgErrorCode')) ? String(sg(err, 'wgErrorCode')) : typeof sg(err, 'wgErrorCode') === 'string' && /^\+?\d+$/.test(sg(err, 'wgErrorCode').trim()) ? sg(err, 'wgErrorCode').trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') : ''; /* DH1519D16-ZEQ08 код только целый/цифровая строка */
  if (/^REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)*$/.test(wmsg) || /^Wargaming API временно ограничило запросы/.test(m)) return { kind: 'rate-limit', messageRu: API_ERROR_KIND_TEXT['rate-limit'] }; // ПDH1149D16-ZCF01 фраза лимита — тот же вид
  if (/^Ключ (?:Wargaming |\[[^\]]+\] )?API неверный или отозван/.test(m)) return { kind: 'auth', messageRu: API_ERROR_KIND_TEXT['bad-key'] }; // ПDH1149D16-ZCF01 фраза ключа — тот же вид
  if (wmsg === 'INVALID_APPLICATION_ID' || wmsg === 'APPLICATION_ID_NOT_SPECIFIED' || wmsg === 'INVALID_ACCESS_TOKEN' || /ACCESS_TOKEN/.test(wmsg) || (wcode === '407' && (typeof sg(e, 'field') === 'string' ? sg(e, 'field') : typeof sg(err, 'wgErrorField') === 'string' ? sg(err, 'wgErrorField') : '').trim().toLowerCase() === 'application_id') /* DH1519D16-ZEQ08 */ /* DH1334D16-ZDK02 */ /* П28NM28-NM07 */) return { kind: 'auth', messageRu: scrub(wgApiErrorMessage(data, 'статистика')) };
  if (WgAccuracy.isMaintenanceSignal({ message: wmsg })) return { kind: 'maintenance', messageRu: 'Сервер статистики недоступен (возможно, технические работы) — ключ не виноват, повторю сам.' };
  if (wmsg === 'METHOD_NOT_FOUND' || wcode === '404') return { kind: 'not-found', messageRu: 'API не поддержало запрос (статистика) — обновите приложение до последней версии.' };
  if (wmsg === 'SOURCE_NOT_AVAILABLE' || wcode === '504') return { kind: 'server', messageRu: API_ERROR_KIND_TEXT['api-down'] };
  // П28MD28-MG01: детерминированные коды WG — api-error без повторов (server повторяемый).
  if (/^(INVALID_[A-Z0-9_]+|ACCOUNT_ID_LIST_LIMIT_EXCEEDED|SEARCH_NOT_SPECIFIED)$/.test(wmsg)) return { kind: 'api-error', messageRu: scrub(wgApiErrorMessage(data, 'статистика')) };
  // ПDX32-wgapi: statusCode строкой "504" — тот же api-down.
  // KP11-230: HTTP 4040 — не 404. П25DG-RP02: статус — только целое 100–599,
  // как classifyApiError; дробный statusCode статусом не является.
  const statusRaw = sg(err, 'wgBodyError') ? null : sg(err, 'statusCode'); const httpStatus = /* DH1334D16-ZDK02 */ ((Number.isInteger(statusRaw) && statusRaw >= 100 && statusRaw <= 599) || (typeof statusRaw === 'string' && /^\d{3}$/.test(statusRaw.trim()) && Number(statusRaw.trim()) >= 100 && Number(statusRaw.trim()) <= 599)) ? Number(String(statusRaw).trim()) : (() => { const mm = /HTTP (\d{3})(?!\d|\.\d)/i.exec(m); const v = mm ? parseInt(mm[1], 10) : 0; return v >= 100 && v <= 599 ? v : 0; })(); // П28MD28-MG03 статус вне 100-599/дробный — не HTTP
  if (httpStatus === 429) return { kind: 'rate-limit', messageRu: API_ERROR_KIND_TEXT['rate-limit'] };
  if (httpStatus === 408) return { kind: 'timeout', messageRu: 'Wargaming API не ответил вовремя — проверьте интернет и попробуйте ещё раз.' };
  if (httpStatus === 401 || httpStatus === 403) return { kind: 'auth', messageRu: API_ERROR_KIND_TEXT['bad-key'] };
  if (httpStatus === 404) return { kind: 'not-found', messageRu: 'API не поддержало запрос (статистика) — обновите приложение до последней версии.' };
  if (WgAccuracy.isMaintenanceSignal({ message: m, httpStatus: httpStatus })) return { kind: 'maintenance', messageRu: 'Сервер статистики недоступен (возможно, технические работы) — ключ не виноват, повторю сам.' };
  if (httpStatus >= 500) return { kind: 'server', messageRu: API_ERROR_KIND_TEXT['api-down'] };
  if (httpStatus >= 400) return { kind: 'api-error', messageRu: data ? scrub(wgApiErrorMessage(data, 'статистика')) : API_ERROR_KIND_TEXT['api-error'] }; // П28MD28-MG01 прочий 4xx детерминирован, не повторяемый server
  const errCodeEarly = sg(err, 'code'); // П28MD28-MG02 таймаут в err.code/AbortError — timeout
  if (String(sg(err, 'code') || '') === 'ABORT_ERR' || (sg(err, 'name') === 'AbortError' && !/timeout|timed out/i.test(m))) return { kind: 'aborted', messageRu: 'Запрос отменён.' }; /* DH1519D16-ZEQ07 AbortError по имени — отмена, таймаут назван в сообщении */ // ПDH0126D16-TC01
  if (sg(err, 'name') === 'TimeoutError' || /timeout|ETIMEDOUT|ERR_TIMED_OUT/i.test(m) /* DH1519D16-ZEQ07 */ || /^(ETIMEDOUT|ERR_TIMED_OUT)$/.test(typeof errCodeEarly === 'string' ? errCodeEarly : '')) return { kind: 'timeout', messageRu: 'Wargaming API не ответил вовремя — проверьте интернет и попробуйте ещё раз.' };
  // DH1449-IT03: Chromium ERR_* системного стека и err.code — сеть с
  // честной русской подписью, сырой net:: пользователю не показываем.
  const errCodeRaw = sg(err, 'code'); const errCode = typeof errCodeRaw === 'string' ? errCodeRaw : '';
  if (/bad compressed body/i.test(m)) return { kind: 'parse', messageRu: 'API вернуло непонятный ответ (битое сжатое тело) — попробуйте ещё раз.' };
  if (/^ERR_CERT/.test(errCode) || /net::ERR_CERT/i.test(m)) return { kind: 'network', messageRu: 'Не удалось проверить сертификат сервера — проверьте дату/время ПК и антивирус/прокси.' };
  if (/^ERR_PROXY|^ERR_TUNNEL/.test(errCode) || /net::ERR_(PROXY|TUNNEL)/i.test(m)) return { kind: 'network', messageRu: 'Прокси недоступен — проверьте настройки прокси в Windows.' };
  if (/^(ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_SSL|ERR_BAD_SSL|ERR_CONNECTION|ERR_ADDRESS|ERR_ABORTED)/.test(errCode) || /net::ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|SSL|BAD_SSL|CONNECTION|ADDRESS|ABORTED)/i.test(m)) return { kind: 'network', messageRu: API_ERROR_KIND_TEXT['no-network'] };
  if (/^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EPIPE|ENETUNREACH|EHOSTUNREACH)$/.test(errCode)) return { kind: 'network', messageRu: API_ERROR_KIND_TEXT['no-network'] }; // П26EJ-UV04: код Node только в err.code
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|ERR_NETWORK|ENETUNREACH|EHOSTUNREACH/i.test(m)) return { kind: 'network', messageRu: API_ERROR_KIND_TEXT['no-network'] };
  const dataStatus = sg(data, 'status'); if (dataStatus && dataStatus !== 'ok') return { kind: 'api-error', messageRu: scrub(wgApiErrorMessage(data, 'статистика')) }; // П28MD28-MG01 тело-ошибка WG без признаков недоступности — не повторяемый server
  return { kind: 'api-error', messageRu: data ? scrub(wgApiErrorMessage(data, 'статистика')) : (API_ERROR_KIND_TEXT['api-error'] + (m ? ': ' + m : '')) }; // П28MD28-MG03 неизвестное/битый статус — api-error, как classifyApiError, не выдуманный server
}
// 2.2.4: ВТОРОЙ источник знаков классности — /wotb/tanks/achievements/
// (перенос web 2.1.10.20/2.1.10.21/2.1.10.22 в приложение).
// tanks/stats иногда отдаёт mark_of_mastery=0, хотя в игре у танка есть
// знак (проверено по скриншоту: E 75 — в игре «Мастер», а tanks/stats
// даёт 0).
// 2.1.10.22 (ГЛАВНОЕ): значение markOfMastery — это СТЕПЕНЬ 1–4
// (1=3-я, 2=2-я, 3=1-я, 4=Мастер), а НЕ «есть знак = Мастер» и НЕ счётчик.
// Старый код читал «любое значение > 0» как Мастер (4) — поэтому ВСЕ
// танки с любым знаком показывали «M» (тот же баг, что на сайте:
// Об. 268, E 100, T30, WT auf Pz. IV, Cromwell B — «Мастер», хотя в
// игре у них 1-я/2-я/3-я степень). Теперь 1–4 берётся как степень
// напрямую; значение > 4 — это счётчик получений Мастера, тоже 4.
// Отдельные ключи markOfMasteryI/II/III (если API отдаёт их как
// счётчики) по-прежнему читаются как 3/2/1. Берётся максимум из двух
// источников; ошибка второго источника не роняет загрузку танков.
// Кэш — час на аккаунт, чтобы не дёргать API при каждом автообновлении.
// Дыры с сайта, уже исправленные там и перенесённые сюда:
// (1) ответ бывает трёх видов — массив записей (документировано в SDK),
// объект по tank_id (ключи — id танков, у записей tank_id нет) и
// одиночный объект; раньше объект по tank_id молча выбрасывался целиком.
// (2) НЕ кэшируем неудачу: раньше пустая карта кэшировалась на час —
// один сбой (сеть, лимит запросов), и все знаки пропадали до часа, хотя
// повторный запрос уже вернул бы их. Кэшируется только успешный ответ;
// при ошибке остаётся старая хорошая карта, а если её нет — следующая
// загрузка танков пробует второй источник заново.
// (3) значения приводятся через Number() — строковые «1» тоже работают.
function masteryFromAchievements(ach) {
  // П28KF28 KN02 + П28LN28 LT01: максимум валидных степеней; мусор/0
  // одного ключа не прячет валидный другой, все битые — null, пустой — 0.
  if (!ach || typeof ach !== 'object' || Array.isArray(ach)) return null;
  const n = (k) => { const raw = ach[k]; const v = typeof raw === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(raw.trim()) ? Number(raw.trim().replace(',', '.')) : typeof raw === 'bigint' && raw >= 0n && raw <= 1000000n ? Number(raw) : raw; return Number.isInteger(v) && v >= 0 ? v : null; }; /* DH0109D17-ZLO09 канон знака один */
  let best = null; let sawKey = ach.markOfMastery != null;
  if (sawKey) { const m = n('markOfMastery'); if (m != null && m <= 4) best = m; }
  for (const [k, deg] of [['markOfMasteryI', 3], ['markOfMasteryII', 2], ['markOfMasteryIII', 1]]) {
    if (ach[k] == null) continue; sawKey = true; const c = n(k); if (c != null) best = Math.max(best == null ? 0 : best, c > 0 ? deg : 0);
  }
  return best != null ? best : sawKey ? null : 0;
}
// П28OJ28 OJ03: максимум валидных по всем источникам; пустой/мусорный не прячет валидный, валидных ключей нет — null, не 0; бросающий getter — пропуск.
// biome-ignore format: компактно, модуль длинный до фронта и не растёт
function masteryFromTankRecord(t) {
  if (!t || typeof t !== 'object') return null;
  let best = null;
  for (const src of [safeGet(t, 'achievements'), safeGet(t, 'series'), safeGet(t, 'max_series'), t]) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    try { if (['markOfMastery', 'markOfMasteryI', 'markOfMasteryII', 'markOfMasteryIII'].some((k) => src[k] != null)) { const m = masteryFromAchievements(src); if (m != null) best = Math.max(best == null ? 0 : best, m); } } catch (e) { noteSwallowedError(e); }
  }
  return best;
}
// П25CK-PM05: строгая форма знака (как web masteryStrictWeb): целое
// 0..4 или десятичная строка; true/[4]/'' — не знак, а неизвестно.
function strictMasteryMark(v) {
  const x = typeof v === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : typeof v === 'bigint' && v >= 0n && v <= 4n ? Number(v) : v; /* DH2209D16-ZJN02 как трекер */
  return Number.isInteger(x) && x >= 0 && x <= 4 ? x : null;
}
// 2.2.6: диагностика знаков — пишется при КАЖДОМ обращении (и при
// попадании в кэш — отдельно, как на сайте 2.1.10.27): store.lastMasteryDiag
// (сетевой запрос) и store.lastMasteryDiagCache (эхо кэша). Данные уходят
// в автоотчёты разработчику (см. diagnostics.js) — скриншот от игрока
// больше не нужен: форма сырого ответа API видна в отчёте. В диагностике
// нет ключа и нет значений ответа — только форма (ключи первой записи),
// счётчики и вердикт для E 75.
function masteryDiagShape(d, entry) {
  try {
    let first = null;
    if (Array.isArray(entry)) first = entry[0] || null;
    else if (entry && typeof entry === 'object') {
      if (entry.tank_id != null) first = entry;
      else { const vals = Object.values(entry); first = vals.find((v) => v && typeof v === 'object') || null; }
    }
    if (!first || typeof first !== 'object') return null;
    // LM22-230: allowlist имён полей; секретоподобные ключи не печатаются даже именами, прочие считаются.
    const ALLOWED = new Set(['tank_id', 'achievements', 'mark_of_mastery', 'markOfMastery', 'battle_life_time', 'last_battle_time', 'all', 'statistics', 'name', 'tier', 'type', 'nation']);
    const allKeys = Object.keys(first); const keys = allKeys.filter((k) => ALLOWED.has(k)).slice(0, 8); const other = allKeys.length - keys.length;
    return (Array.isArray(d && d.data) ? 'массив' : 'объект') + ': ' + keys.join(',') + (other > 0 ? ' (+' + other + ' прочих)' : '') + (first.achievements ? ' [+achievements]' : ' [НЕТ achievements]');
  } catch (e) { return null; }
}
function blitzkitTankIcon(id, size) {
  // DX-230: валидация инлайн (extracted-путь без tankIconId рядом).
  const s = typeof id === 'string' ? id.trim() : id;
  const v = /^\d+$/.test(s) ? +s : Number.isSafeInteger(s) ? s : null;
  const n = v != null && v > 0 && v <= 999999999 ? v : null;
  if (n == null) return null;
  // П28LO28 LU06: каталога small в комплекте нет — small честно даёт big, xi свой.
  return '../assets/offline/tanks/' + (size === 'xi' ? 'xi' : 'big') + '/' + n + '.webp';
}
function trackingTotals(career) {
  // П25CR-QC01: неизвестный счётчик базы — null, не 0 базы.
  const t = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  return { battles: t(career && career.regularBattles), wins: t(career && career.wins), losses: t(career && career.losses), damage: t(career && career.damageDealt) }; /* DH1206D16-ZCG05 база несёт поражения для совместного капа дельты */
}
// Per-field delta: undefined when either side lacks the value (field not
// returned by the API, or snapshot taken before 2.1.7 requested it) —
// the renderer shows '—' for those instead of inventing a number.
function deltaField(cur, base) {
  if (cur == null || base == null) return undefined;
  const d = Pm228.honestDelta(cur, base); // ПМ clamp: упавший счётчик — «—», не 0
  return d.contradiction ? undefined : d.value;
}
const TRACK_STAT_KEYS = ['losses', 'damageReceived', 'frags', 'survived', 'winSurvived', 'shots', 'hits', 'xp', 'capture', 'droppedCapture', 'battleTime', 'spotted']; // ПТ: spotted — дельта засвета за сессию (старая база без него = честно без пилюли)
const DEFAULT_TRACKING_COLUMNS = ['battles', 'winrate', 'wins', 'damage'];
const AVERAGES_TTL_MS = 7 * 24 * 3600 * 1000;
const BLITZKIT_AVERAGES_URL = 'https://blitz-stats.pages.dev/assets/averages.pb';
function averagesFromCompact(doc) {
  if (!P1Features || !P1Features.averagesFromJson) return null;
  const av = P1Features.averagesFromJson(doc);
  return av && av.ok ? av : null;
}
function duoSideTotals(careerIn, baseIn) {
  const sgZIU = (o, k) => { try { return o == null ? undefined : o[k]; } catch (_e) { return undefined; } }; const career = careerIn && typeof careerIn === 'object' ? { regularBattles: sgZIU(careerIn, 'regularBattles'), wins: sgZIU(careerIn, 'wins'), losses: sgZIU(careerIn, 'losses'), damageDealt: sgZIU(careerIn, 'damageDealt') } : careerIn; const base = baseIn && typeof baseIn === 'object' ? { battles: sgZIU(baseIn, 'battles'), wins: sgZIU(baseIn, 'wins'), losses: sgZIU(baseIn, 'losses'), damage: sgZIU(baseIn, 'damage') } : baseIn; /* DH2114D16-ZIU04 снимок полей безопасным чтением */
  // П26DJ-RY17: счётчики только целые неотрицательные, дробные — противоречие.
  const counters = [career && career.regularBattles, career && career.wins, career && career.losses, career && career.damageDealt, base && base.battles, base && base.wins, base && base.losses, base && base.damage]; /* DH1206D16-ZCG05 */
  if (counters.some((v) => v != null && (!Number.isInteger(v) || v < 0)))
    return { battles: null, wins: null, damage: null, winrate: null, avgDamage: null, contradiction: true, contradictionNote: 'Цифры карьеры расходятся с базой взвода (счётчики не целые) — итог не считается, начните парную сессию заново.' };
  const v = Pm228.deltaView({ battles: (career && career.regularBattles) || 0, wins: (career && career.wins) || 0, losses: career && career.losses != null ? career.losses : null, damage: (career && career.damageDealt) || 0 }, base || {}); // ПМ clamp /* DH1206D16-ZCG05 */
  return { battles: v.battles, wins: v.wins, damage: v.damage, winrate: v.winrate, avgDamage: v.avgDamage, contradiction: v.contradiction, contradictionNote: v.note };
}
// biome-ignore format: экспорт уплотнён (лимит ≤600).
module.exports = { lazyRequire, isAllowedAuthNavigation, SNAPSHOT_KEEP_DAYS, BATTLE_HISTORY_KEEP_DAYS, BATTLE_HISTORY_MAX_ENTRIES, fmtLogArg, sessionMetricBase, RECENT_OPTIONS, TANK_PROFILE_FIELDS, tankIconId, blitzkitTankIconExe, pngDimensions, coalesceSearch, ratedLeague, RATED_LEAGUE_RU, buildCareer, goalCurrentValue, normalizeGoal, normalizeAchImage, cleanAchName, classifyError, masteryFromAchievements, masteryFromTankRecord, strictMasteryMark, masteryDiagShape, blitzkitTankIcon, trackingTotals, deltaField, TRACK_STAT_KEYS, DEFAULT_TRACKING_COLUMNS, AVERAGES_TTL_MS, BLITZKIT_AVERAGES_URL, averagesToCompact, averagesFromCompact, pruneTankSnapshots, DIRECT_UPDATE_BASE, REVOKED_KEYS_URL, AI_PROVIDERS, cleanAiText, duoSideTotals, TOAST_CHANNELS, WIDGET_CHANNELS, BOOLEAN_CHANNELS, WIDGET_SETTINGS_FIELDS, WIDGET_SETTINGS_CHANNELS, channelAllowedForWindow, rejectedSettingsFields, isPlainObj };
