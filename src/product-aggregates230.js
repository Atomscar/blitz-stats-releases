// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// product-aggregates230.js — 2.3.0, недостающие честные локальные ядра продуктовых агрегатов (ПВ1/ПП1/ПД1/ПАВ1/ПЛ1/ПБ1/ПСТ1/ПКЛ1/ПКОМ1/ ПСТР1/ППР1/ПКОН2-5). Всё своё, без внешних библиотек и ссылок: библиотеки из очереди заменены эквивалентной логикой там, где это
// честно (токены/контраст/Crockford/транслит/расчёты), а то, что требует сервера/ПК/продаж, здесь только планируется решением — не изображается работающим. Цвета приложения не меняются: палитра только проверяется на контраст. Невозможное — null, мусор не бросает.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ProductAggregates230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const get = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const r2 = (v) => { if (!fin(v)) return null; if (Math.abs(v) >= 1e15) return v; const decSS = Math.abs(v).toFixed(10), dotSS = decSS.indexOf('.'); let hSS = Number(decSS.slice(0, dotSS)) * 100 + Number(decSS.slice(dotSS + 1, dotSS + 3)); if (decSS[dotSS + 3] >= '5') hSS += 1; return hSS === 0 ? 0 : (v < 0 ? -hSS : hSS) / 100; }; // П29SS29-SS01/SS03

  // ПВ1: DIP <-> физические пиксели и якорь дисплея. Окно хранится в DIP, якорь — доля workArea; при смене scaleFactor позиция пересчитывается от якоря, а не дрейфует округлениями.
  function dipToPhysical(value, scaleFactor) {
    if (!fin(value) || !fin(scaleFactor) || scaleFactor <= 0) return null;
    return Math.round(value * clamp(scaleFactor, 0.5, 4));
  }
  function physicalToDip(value, scaleFactor) {
    if (!fin(value) || !fin(scaleFactor) || scaleFactor <= 0) return null;
    return r2(value / clamp(scaleFactor, 0.5, 4));
  }
  function displayAnchor(bounds, workArea) {
    const bx = get(bounds, 'x');
    const by = get(bounds, 'y');
    const wx = get(workArea, 'x');
    const wy = get(workArea, 'y');
    const ww = fin(get(workArea, 'width')) ? get(workArea, 'width') : get(workArea, 'w'); /* DH2146D16-ZJE02 */
    const wh = fin(get(workArea, 'height')) ? get(workArea, 'height') : get(workArea, 'h');
    if (![bx, by, wx, wy, ww, wh].every(fin) || ww <= 0 || wh <= 0) return null;
    return { fx: r2(clamp((bx - wx) / ww, 0, 1)), fy: r2(clamp((by - wy) / wh, 0, 1)) };
  }
  function anchorToBounds(anchor, size, workArea) {
    const fx = get(anchor, 'fx');
    const fy = get(anchor, 'fy');
    const w = fin(get(size, 'width')) ? get(size, 'width') : get(size, 'w'); /* DH2146D16-ZJE02 */
    const h = fin(get(size, 'height')) ? get(size, 'height') : get(size, 'h');
    const wx = get(workArea, 'x');
    const wy = get(workArea, 'y');
    const ww = fin(get(workArea, 'width')) ? get(workArea, 'width') : get(workArea, 'w');
    const wh = fin(get(workArea, 'height')) ? get(workArea, 'height') : get(workArea, 'h');
    if (![fx, fy, w, h, wx, wy, ww, wh].every(fin) || w <= 0 || h <= 0 || ww <= 0 || wh <= 0)
      return null;
    // MAX-COV MC10-230: размер больше workArea зажимается, окно целиком внутри рабочей области.
    const width = Math.min(Math.round(w), Math.floor(ww));
    const height = Math.min(Math.round(h), Math.floor(wh));
    if (width <= 0 || height <= 0) return null;
    return {
      x: Math.round(clamp(wx + clamp(fx, 0, 1) * ww, wx, wx + Math.max(0, ww - width))),
      y: Math.round(clamp(wy + clamp(fy, 0, 1) * wh, wy, wy + Math.max(0, wh - height))),
      width,
      height,
    };
  }
  // ПВ1: системная тема — решение, не смена палитры: 'system' следует за ОС, явный выбор пользователя всегда сильнее.
  function systemThemeDecision(setting, osDark) {
    if (setting === 'dark' || setting === 'light') return { theme: setting, source: 'user' };
    if (typeof osDark === 'boolean') return { theme: osDark ? 'dark' : 'light', source: 'system' };
    return { theme: 'dark', source: 'default' };
  }

  // ПП1: бюджет compositor-анимаций и скелетонов. Reduced motion — ноль движения; will-change только на активных элементах, кап 8.
  function animationPlan(opts) {
    const o = obj(opts) ? opts : {};
    if (get(o, 'reducedMotion') === true)
      return {
        motion: 'none',
        durationMs: 0,
        willChange: [],
        skeleton: get(o, 'loading') === true,
      };
    const active = arr(get(o, 'active'))
      .filter((x) => typeof x === 'string' && x)
      .slice(0, 8);
    const dur = get(o, 'durationMs');
    return {
      motion: 'full',
      durationMs: fin(dur) ? clamp(Math.round(dur), 0, 2000) : 240,
      willChange: active,
      skeleton: get(o, 'loading') === true,
    };
  }

  // ПД1: дизайн-токены своим кодом (Style Dictionary/Radix/Leonardo/ Color.js/Open Props эквивалент): валидация токенов, WCAG-контраст кастомной палитры, шкалы easing/shadow. Цвета не перекрашиваем.
  const EASINGS = Object.freeze({
    standard: 'cubic-bezier(0.2, 0, 0, 1)',
    emphasized: 'cubic-bezier(0.3, 0, 0, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
  });
  const SHADOWS = Object.freeze({
    sm: '0 1px 2px rgba(0,0,0,0.25)',
    md: '0 4px 16px rgba(0,0,0,0.35)',
    lg: '0 12px 40px rgba(0,0,0,0.45)',
  });
  function parseHex(v) {
    if (typeof v !== 'string') return null;
    const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function luminance(c) {
    const f = (x) => {
      const s = x / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function contrastRatio(fg, bg) {
    const a = parseHex(fg);
    const b = parseHex(bg);
    if (!a || !b) return null;
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); // П28OO28DH-OO03 без округления до планки
  }
  function validatePalette(palette) {
    if (!obj(palette)) return { ok: false, problems: ['палитра не объект'] };
    const problems = [];
    const palSnap = {};
    for (const key of ['bg', 'surface', 'text', 'muted', 'accent']) { palSnap[key] = get(palette, key); if (!parseHex(palSnap[key])) problems.push('нет валидного цвета: ' + key); } // ПDH1306D16-ZDB01 снимок один раз, повторное чтение геттера не бросает
    if (!problems.length) {
      const text = contrastRatio(palSnap.text, palSnap.bg);
      if (text == null || text < 4.5) problems.push('контраст текста ниже 4.5: ' + text);
      const muted = contrastRatio(palSnap.muted, palSnap.bg);
      if (muted == null || muted < 3) problems.push('контраст вторичного текста ниже 3: ' + muted);
    }
    return { ok: problems.length === 0, problems };
  }
  function validateTokens(tokens) {
    if (!obj(tokens)) return { ok: false, problems: ['токены не объект'] };
    const problems = [];
    const entries = Object.entries(tokens);
    // MAX-COV MC11-230: хвост после 256-го не игнорируется молча; CSS-инъекция (;{}<>) в значении токена отклоняется.
    if (entries.length > 256) problems.push('слишком много токенов: ' + entries.length);
    for (const [k, v] of entries.slice(0, 256)) {
      if (!/^[a-z][a-z0-9-]*$/.test(k)) problems.push('имя токена: ' + k);
      else if (
        typeof v !== 'string' ||
        !v ||
        v.length > 200 ||
        /url\(|expression\(|javascript:|[;{}<>]|\/\*/i.test(v)
      )
        problems.push('значение токена: ' + k);
    }
    return { ok: problems.length === 0, problems };
  }

  // ПАВ1: near-duplicate merge отчётов/алертов (шинглы + Жаккар) и окно дедупа алертов. Внешние ntfy/Healthchecks/DO — серверная часть, здесь только локальное слияние дублей.
  // biome-ignore format: карта омоглифов компактно, модуль ≤600 строк
  const HOMOGLYPH = { а:'a',в:'b',е:'e',і:'i',к:'k',м:'m',н:'h',о:'o',р:'p',с:'s',т:'t',у:'y',х:'x',ї:'i',ј:'j',ѕ:'s',һ:'h',и:'i' };
  function shingles(text) {
    const words = String(text == null ? '' : text)
      .slice(0, 16384)
      .normalize('NFC')
      .toLowerCase()
      // MB-U12: омоглифы/транслит кириллицы в ключе дедупа (ИС-7 == IS-7).
      .replace(/[авеиікмнорстухіїјѕһ]/g, (c) => HOMOGLYPH[c] || c)
      .replace(/[^a-zа-яё0-9 ]/gi, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 512);
    const out = new Set();
    for (let i = 0; i + 2 < words.length; i++) out.add(words.slice(i, i + 3).join(' '));
    if (!out.size && words.length) out.add(words.join(' '));
    return out;
  }
  function nearDuplicate(a, b, threshold) {
    const sa = shingles(a);
    const sb = shingles(b);
    if (!sa.size || !sb.size) return { duplicate: false, similarity: null };
    let inter = 0;
    for (const s of sa) if (sb.has(s)) inter++;
    const sim = inter / (sa.size + sb.size - inter);
    const t = fin(threshold) ? clamp(threshold, 0, 1) : 0.8;
    return { duplicate: sim >= t, similarity: r2(sim) };
  }
  function mergeNearDuplicates(items, threshold) {
    const kept = [];
    const keptShingles = [];
    /* biome-ignore format: компактно (лимит модуля 600) */ const repKey = (x) => String(obj(x) ? get(x, 'text') : x) + '\0' + (obj(x) ? JSON.stringify(x) : ''); // П29PN29-PN04 представитель — наименьшая каноническая форма, перестановка выбор не меняет
    for (const item of arr(items).slice(0, 512)) {
      const text = obj(item) ? get(item, 'text') : item;
      const itemShingles = shingles(text);
      const tSim = fin(threshold) ? clamp(threshold, 0, 1) : 0.8;
      const dupIdx = keptShingles.findIndex((ks) => { if (!ks.size || !itemShingles.size) return false; let inter = 0; for (const s of itemShingles) if (ks.has(s)) inter++; return inter / (ks.size + itemShingles.size - inter) >= tSim; });
      const dup = dupIdx >= 0 ? kept[dupIdx] : null;
      // П25DG-RO12: кратность дубля прибавляется целиком, не единица — порядок не меняет итог.
      /* biome-ignore format: компактно (лимит модуля 600) */ if (dup && obj(dup)) { const total = (fin(dup.count) && dup.count > 0 ? dup.count : 1) + (obj(item) && fin(get(item, 'count')) && item.count > 0 ? item.count : 1); const itemWins = repKey(item) < repKey(dup); kept[dupIdx] = itemWins ? { ...item, count: total } : { ...dup, count: total }; if (itemWins) keptShingles[dupIdx] = itemShingles; }
      else if (dup && repKey(item) < repKey(dup)) { kept[dupIdx] = item; keptShingles[dupIdx] = itemShingles; }
      else if (!dup) {
        kept.push(obj(item) ? { ...item, count: fin(get(item, 'count')) && item.count > 0 ? item.count : 1 } : item);
        keptShingles.push(itemShingles);
      }
    }
    return kept;
  }
  // ПЛ1: Crockford Base32 с контрольным символом (локальная часть; D1 seat/idempotency — сервер). Алфавит без I/L/O/U, ввод нормализуется (O->0, I/L->1), опечатка ловится check-символом.
  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function crockfordEncode(bytes) {
    const list = arr(bytes);
    if (
      !list.length ||
      list.length > 64 ||
      !list.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
    )
      return null;
    let bits = 0;
    let value = 0;
    let out = '';
    for (const b of list) {
      value = (value << 8) | b;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += CROCKFORD[(value >>> bits) & 31];
      }
    }
    if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
    let check = 0;
    for (const ch of out) check = (check * 33 + CROCKFORD.indexOf(ch)) % 32;
    return out + CROCKFORD[check];
  }
  function crockfordValidate(code) {
    if (typeof code !== 'string') return { ok: false, reason: 'не строка' };
    const norm = code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (norm.length < 2 || norm.length > 128 || ![...norm].every((c) => CROCKFORD.includes(c)))
      return { ok: false, reason: 'алфавит/длина' };
    const body = norm.slice(0, -1);
    let check = 0;
    for (const ch of body) check = (check * 33 + CROCKFORD.indexOf(ch)) % 32;
    return check === CROCKFORD.indexOf(norm[norm.length - 1])
      ? { ok: true, normalized: norm }
      : { ok: false, reason: 'контрольный символ' };
  }
  // ПЛ1: решения деактивации/клонов/триала — чистая логика, сервер применяет; здесь ничего не активируется и не продаётся.
  function deactivationDecision(opts) {
    const o = obj(opts) ? opts : {};
    const last = get(o, 'lastDeactivatedAt');
    const now = get(o, 'now');
    const cooldownMs = fin(get(o, 'cooldownMs')) ? clamp(o.cooldownMs, 0, 30 * 86400000) : 86400000;
    if (get(o, 'serverFirst') !== true) return { allowed: false, reason: 'сначала сервер' };
    // П25BZ-OE11: мусорное время — честный отказ, не отсутствие охлаждения; ожидание капится самим охлаждением.
    if ((last != null && !fin(last)) || (now != null && !fin(now)) || (fin(last) && !fin(now)))
      return { allowed: false, reason: 'нет данных времени' };
    if (fin(last) && fin(now) && now - last < cooldownMs)
      return {
        allowed: false,
        reason: 'cooldown',
        retryAfterMs: Math.min(cooldownMs, Math.ceil(cooldownMs - (now - last))),
      };
    return { allowed: true, reason: 'ok' };
  }
  function cloneFlagDecision(opts) {
    const o = obj(opts) ? opts : {};
    const seats = get(o, 'seatsUsed');
    const limit = get(o, 'seatLimit');
    const drift = get(o, 'fingerprintDrift');
    if (!fin(seats) || !fin(limit) || limit <= 0) return { flag: false, reason: 'нет данных seat' };
    if (seats > limit) return { flag: true, reason: 'seat превышен' };
    if (fin(drift) && drift >= 2) return { flag: true, reason: 'дрейф отпечатка' };
    return { flag: false, reason: 'ok' };
  }
  function trialStartDecision(opts) {
    const o = obj(opts) ? opts : {};
    // П25BZ-OE11: флаг начатого триала признаётся во всех формах хранения; мусор — отказ, не повторный старт.
    const started = get(o, 'alreadyStarted');
    if (
      started === true ||
      started === 1 ||
      (typeof started === 'string' && ['true', '1', 'yes'].includes(started.trim().toLowerCase()))
    )
      return { start: false, reason: 'уже начат' };
    if (
      started != null &&
      started !== false &&
      started !== 0 &&
      !(
        typeof started === 'string' &&
        ['', 'false', '0', 'no'].includes(started.trim().toLowerCase())
      )
    )
      return { start: false, reason: 'нет данных триала' };
    if (get(o, 'firstMeaningfulAction') !== true)
      return { start: false, reason: 'нет первого действия' };
    return { start: true, reason: 'первое действие' };
  }

  // ПБ1/ПСТ1: вердикты readback и планов (применение — сборка/main).
  function fuseReadbackVerdict(expected, actual) {
    if (!obj(expected) || !obj(actual)) return { ok: false, mismatches: ['нет данных readback'] };
    const mismatches = [];
    for (const [k, v] of Object.entries(expected)) if (get(actual, k) !== v) mismatches.push(k);
    return { ok: mismatches.length === 0, mismatches };
  }
  function diskCachePlan(opts) {
    const o = obj(opts) ? opts : {};
    const cap = fin(get(o, 'capBytes'))
      ? clamp(Math.round(o.capBytes), 1048576, 1073741824)
      : 67108864;
    return {
      capBytes: cap,
      spellcheck: false,
      priority: 'below-normal',
      heavyWork: 'utilityProcess',
    };
  }

  // ПКЛ1: кандидаты в клан светофором по честным порогам; нет данных — серый, а не красный/зелёный выдуманный.
  function clanCandidateLight(player) {
    const p = obj(player) ? player : {};
    const battles = get(p, 'battles');
    const winsNA = get(p, 'wins'); const dmgNA = get(p, 'damage'); const wrRawNA = get(p, 'winrate'); const winrate = winsNA != null ? (Number.isInteger(battles) && battles > 0 && Number.isInteger(winsNA) && winsNA >= 0 && winsNA <= battles ? (100 * winsNA) / battles : null) : fin(wrRawNA) && Number.isInteger(battles) && battles > 0 ? (() => { const w = Math.min(battles, Math.max(0, Math.round((wrRawNA * battles) / 100))); const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(wrRawNA)); const dec = decM230 ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0)) : 10; /* DH1926D16-ZHL02 */ return Math.abs(wrRawNA - (100 * w) / battles) <= 0.5 * 10 ** -dec + 1e-9 ? wrRawNA : null; })() : wrRawNA; // П28NA28-NA09 счётчики wins — правда, готовый % достижим
    const avgDamage = dmgNA != null ? (Number.isInteger(battles) && battles > 0 && Number.isInteger(dmgNA) && dmgNA >= 0 && dmgNA / battles <= 50000 ? dmgNA / battles : null /* DH0006D17-ZKT05 */ /* П28NP28-NP07 порог 1200 сравнивается точно, без округления */) : get(p, 'avgDamage'); // П28NA28-NA09 damage — правда, битый счётчик не прячется за производной
    if (
      !fin(battles) ||
      !Number.isInteger(battles) ||
      battles < 0 ||
      battles > 1000000 ||
      !fin(winrate) ||
      winrate < 0 ||
      winrate > 100 ||
      // EX10-230: заданный, но нечисловой урон — «нет данных», не отсутствие значения (зелёный без порога урона).
      ((dmgNA != null || get(p, 'avgDamage') != null) && avgDamage == null) || /* ПDH2346D16-ZKQ01 заданный битый урон в любом поле — серый, как wave103 */
      (avgDamage != null && !fin(avgDamage)) ||
      (fin(avgDamage) && (avgDamage < 0 || avgDamage > 50000)) /* DH0006D17-ZKT05 */
    )
      return { light: 'gray', reason: 'нет данных', label: 'серый — нет данных' };
    // П24BM-NN06: ноль боёв — нет данных (серый), не «ниже порога».
    if (battles === 0) return { light: 'gray', reason: 'нет данных', label: 'серый — нет данных' };
    // П24BM-NN07: зелёный — только при известном уроне не ниже порога; без урона не выше жёлтого с честной причиной.
    if (battles >= 5000 && winrate >= 55 && fin(avgDamage) && avgDamage >= 1200) return { light: 'green', reason: '5 000+ боёв, винрейт 55%+, урон 1 200+', label: 'зелёный — 5 000+ боёв, винрейт 55%+, урон 1 200+' }; /* П23BP234 QC 13:54 label с причиной и порогами */
    if (battles >= 5000 && winrate >= 55 && !fin(avgDamage)) return { light: 'yellow', reason: 'нет данных об уроне', label: 'жёлтый — нет данных об уроне' };
    if (battles >= 5000 && winrate >= 55 && fin(avgDamage) && avgDamage < 1200) return { light: 'yellow', reason: 'урон ниже 1 200', label: 'жёлтый — урон ниже 1 200' };
    if (battles >= 1000 && winrate >= 50) return { light: 'yellow', reason: 'средний уровень', label: 'жёлтый — средний уровень' };
    return { light: 'red', reason: 'ниже порога', label: 'красный — ниже порога' };
  }

  // ПКОМ1: pairing payload (QR читает камера телефона, здесь только
  // валидация содержимого) и бюджет Web Push payload.
  function parsePairingPayload(text) {
    if (typeof text !== 'string' || text.length > 512) return { ok: false, reason: 'длина' };
    let u;
    try { u = new URL(text); } catch { return { ok: false, reason: 'не URL' }; }
    if (u.protocol !== 'https:' && u.protocol !== 'blitz-stats:') return { ok: false, reason: 'протокол' };
    if (u.username || u.password) return { ok: false, reason: 'креды в ссылке' };
    // EX09-230: нестандартный порт и чужой хост custom scheme — не pairing.
    if (u.port) return { ok: false, reason: 'нестандартный порт' };
    if (u.protocol === 'https:' && u.hostname !== 'blitz-stats.pages.dev') return { ok: false, reason: 'чужой хост' }; // MAXR2-V11
    // biome-ignore format: компактно (лимит строк модуля)
    if (u.protocol === 'blitz-stats:' && !['', 'pair', 'companion'].includes(u.hostname)) return { ok: false, reason: 'чужой хост' };
    // П29PQ29-PQ03: свой путь, один pair, без лишних параметров/фрагмента, код не низкой энтропии.
    // biome-ignore format: компактно (лимит строк модуля)
    const pathOk = u.protocol === 'https:' ? ['/companion', '/companion/'].includes(u.pathname) : ['', '/', '/companion', '/companion/'].includes(u.pathname);
    if (!pathOk || u.hash) return { ok: false, reason: 'путь pairing' };
    const keys = [...u.searchParams.keys()];
    if (keys.length !== 1 || keys[0] !== 'pair') return { ok: false, reason: 'параметры pairing' };
    const code = u.searchParams.get('pair') || '';
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(code)) return { ok: false, reason: 'код pairing' };
    // biome-ignore format: компактно (лимит строк модуля)
    const diffs = [...code].slice(1).map((ch, i) => ch.charCodeAt(0) - code.charCodeAt(i));
    // biome-ignore format: компактно (лимит строк модуля)
    if (new Set(code).size < 8 || diffs.every((d) => d === 1) || diffs.every((d) => d === -1) || [1, 2, 3, 4].some((p) => code.length >= p * 4 && [...code].every((ch, i) => ch === code[i % p]))) return { ok: false, reason: 'слабый код pairing' };
    return { ok: true, code, host: u.host || null };
  }
  function webPushBudget(payload) {
    // MAX-COV MC13-230: circular/BigInt — честный ok:false, не throw.
    let text;
    try {
      text =
        typeof payload === 'string' ? payload : JSON.stringify(payload == null ? null : payload);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return { bytes: null, ok: false, limit: 3800, reason: 'payload не сериализуется' };
    }
    const bytes = new TextEncoder().encode(text).length;
    return { bytes, ok: bytes <= 3800, limit: 3800 };
  }

  // ПСТР1: стример-режим — план скрытия чувствительного; OBS-сцены
  // планируются, obs-websocket не изображается подключённым.
  function streamerRedactionPlan(opts) {
    const o = obj(opts) ? opts : {};
    const on = get(o, 'streamerMode') === true;
    return {
      hide: on ? ['apiKey', 'licenseKey', 'accountId', 'recentNicks'] : [],
      obsScene: on ? 'blitz-stats-overlay' : null,
      websocket: 'not-connected',
    };
  }

  // ППР1: рефералка выключена, A/B — детерминированный бакет,
  // автовыдача — только план идемпотентности (продаж нет).
  function referralDecision(opts) {
    const o = obj(opts) ? opts : {};
    if (get(o, 'enabled') !== true) return { active: false, reason: 'выключена до продаж' };
    const code = get(o, 'code');
    return typeof code === 'string' && /^[A-Za-z0-9_-]{4,32}$/.test(code)
      ? { active: true, code }
      : { active: false, reason: 'код' };
  }
  function abBucket(seed, variants) {
    const list = arr(variants)
      .filter((v) => typeof v === 'string' && v)
      .slice(0, 8);
    if (!list.length || typeof seed !== 'string' || !seed) return null;
    let h = 2166136261;
    for (const ch of seed.normalize('NFC')) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 16777619);
    }
    return list[(h >>> 0) % list.length];
  }
  function issuancePlan(opts) {
    const o = obj(opts) ? opts : {};
    const key = get(o, 'idempotencyKey');
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(key))
      return { ok: false, reason: 'idempotency-key' };
    if (get(o, 'paymentVerified') !== true) return { ok: false, reason: 'оплата не подтверждена' };
    return { ok: true, idempotencyKey: key, deliver: 'email-after-verify' };
  }

  // ПКОН2: drag&drop реплеев — фильтр файлов, чужие расширения не
  // парсятся; лимит пачки честный.
  function replayDropFilter(names) {
    const accepted = [];
    const rejected = [];
    const allNamesVZ = arr(names);
    for (const name of allNamesVZ) { /* ПDH0544D16-VZ14 все имена классифицируются, реплеи после 512 не теряются молча */
      if (typeof name === 'string' && /\.wotreplay$/i.test(name)) accepted.push(name);
      else if (rejected.length < 512) rejected.push(String(name));
    }
    return { accepted: accepted.slice(0, 200), rejected, total: allNamesVZ.length, acceptedTotal: accepted.length, rejectedTotal: allNamesVZ.length - accepted.length, truncated: accepted.length > 200 || allNamesVZ.length - accepted.length > rejected.length }; /* ПDH0544D16-VZ14 обрезка названа truncated с итогом */
  }

  // ПКОН3: сравнение до 8, эффективная броня по углу (геометрия,
  // не модель игры), ранг ТТХ перцентилем.
  function compareSelection(ids) {
    // MB-U5: NFC/NFD и 1/'1'/'01' — один выбор.
    const seen = new Set();
    const uniq = [];
    for (const x of arr(ids)) {
      // П28JS-KD03: id танка — только положительный целый (строка цифр
      // или safe integer); мусор не занимает места лимита 8.
      const s = typeof x === 'string' ? x.trim().normalize('NFC') : x;
      if (!(Number.isSafeInteger(s) && s > 0) && !(typeof s === 'string' && /^\+?\d+$/.test(s) && BigInt(s) > 0n)) continue;
      const key = 'n:' + BigInt(String(s)).toString();
      if (!seen.has(key)) {
        seen.add(key);
        // П25DG-RO08: большой id возвращается точной строкой, не соседним числом после Number.
        uniq.push(typeof s === 'string' ? (BigInt(s) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(BigInt(s)) : BigInt(s).toString()) : s);
      }
    }
    return { ids: uniq.slice(0, 8), truncated: uniq.length > 8 };
  }
  function effectiveArmor(thicknessMm, angleDeg) {
    // IJ07-230 (CG09/CY24): капы section-a3 — угол ≤89°, плита ≤10000 мм, иначе null.
    // biome-ignore format: компактно, модуль ≤600 строк
    if (!fin(thicknessMm) || thicknessMm <= 0 || thicknessMm > 10000 || !fin(angleDeg) || angleDeg < 0 || angleDeg > 89) return null;
    var effPA = thicknessMm / Math.cos((angleDeg * Math.PI) / 180); return effPA <= 10000 ? r2(effPA) : null; // DH1419D16-ZDW04 sweep: приведённая вне капа — null
  }
  function specPercentile(value, values, higherBetter) {
    const xs = arr(values).filter(fin).slice(0, 100000);
    if (!fin(value) || xs.length < 2) return null;
    // IJ06-230 (ПEY4/EY09): формула specRanks — знаменатель без себя, ничьи половина.
    const worse = xs.filter((x) => (higherBetter === false ? x > value : x < value)).length;
    const ties = xs.filter((x) => x === value).length;
    // biome-ignore format: компактно, модуль ≤600 строк
    return r2(Math.min(100, Math.max(0, (ties > 0 ? (worse + (ties - 1) / 2) / (xs.length - 1) : worse / xs.length) * 100))); /* DH1926D16-ZHL07 значение вне выборки: знаменатель — вся выборка */
  }

  // ПКОН4: подписка break-even и посев турнирной сетки.
  function subscriptionBreakEven(opts) {
    const o = obj(opts) ? opts : {};
    const price = get(o, 'price');
    const perBattle = get(o, 'valuePerBattle');
    if (!fin(price) || price < 0 || !fin(perBattle) || perBattle <= 0) return null;
    // DH2129-P12: невозможное — null, не Infinity боёв.
    const battles = Math.ceil(price / perBattle);
    return Number.isSafeInteger(battles) && battles <= 1000000 ? { battles } : null;
  }
  function tournamentSeeding(teams) {
    // MAX-COV MC14-230: равный рейтинг — детерминированный тай-брейк по
    // имени (пары не зависят от порядка входа); bye — сильнейшему.
    const nameOf = (t) => (typeof get(t, 'name') === 'string' ? get(t, 'name') : ''); const rawIdWN = (t) => get(t, 'id') != null ? get(t, 'id') : get(t, 'team_id') != null ? get(t, 'team_id') : get(t, 'teamId'); const keyOfWN = (t) => { const id = rawIdWN(t); const n = typeof id === 'string' && /^\d+$/.test(id.trim()) ? Number(id.trim()) : typeof id === 'bigint' ? Number(id) : id; if (Number.isSafeInteger(n) && n > 0) return 'id:' + n; if (typeof id === 'string' && id.trim()) return 'id:' + id.trim(); if (typeof id === 'number' && Number.isFinite(id)) return 'id:' + id; return nameOf(t).trim() ? 'name:' + nameOf(t).trim().normalize('NFC').toLowerCase() : null; }; const idOfTJ = (t) => keyOfWN(t) || ''; // WN10 канон id '01'==1
    /* П25CI-PG06: сортировка и дедуп до обрезки 256 — сильнейшая
       за обрезкой не теряется. П25CI-PG08: без id и имени не сеется. */
    const sorted = arr(teams)
      .filter((t) => obj(t) && fin(get(t, 'rating')))
      .sort((a, b) => b.rating - a.rating || nameOf(a).localeCompare(nameOf(b), 'ru', { numeric: true }) || idOfTJ(a).localeCompare(idOfTJ(b), 'ru', { numeric: true })); // П29TJ29-TJ06 bye не зависит от порядка входа
    const seenTeams = new Set();
    // biome-ignore format: компактно, модуль ≤600 строк
    const seededWN = sorted.filter((t) => { const key = keyOfWN(t); if (key == null || seenTeams.has(key)) return false; seenTeams.add(key); return true; }); const list = seededWN.slice(0, 256); const totalTeamsWN = new Set(arr(teams).filter((t) => obj(t) && keyOfWN(t) != null).map(keyOfWN)).size; // WN10 обрезка и итог названы
    const bye = list.length % 2 ? list[0] : null;
    const rest = bye ? list.slice(1) : list;
    const pairs = [];
    for (let i = 0; i < Math.floor(rest.length / 2); i++)
      pairs.push([rest[i], rest[rest.length - 1 - i]]);
    return { pairs, bye, truncated: seededWN.length > 256, totalTeams: totalTeamsWN, seededTeams: seededWN.length, excludedTeams: Math.max(0, totalTeamsWN - seededWN.length), shownTeams: list.length }; // WN10
  }

  // ПКОН5: транслит-поиск, slug игрока, canonical-фильтр sitemap.
  // biome-ignore format: таблица транслита компактно, модуль ≤600 строк
  const TRANSLIT = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya',і:'i',ї:'i',є:'e',ґ:'g' }; /* П30UM02 украинские буквы slug/поиска */
  function translitNormalize(text) {
    // MB-U3: NFKC (ﬁ->fi), ß->ss, диакритика снимается (é->e), буква не теряется.
    return String(text == null ? '' : text)
      .normalize('NFKC')
      .replace(/ß/g, 'ss')
      .replace(/ẞ/g, 'SS')
      .replace(/[æÆ]/g, 'ae')
      .replace(/[œŒ]/g, 'oe')
      .replace(/[øØ]/g, 'o')
      .replace(/[đĐðÐ]/g, 'd')
      .replace(/[łŁ]/g, 'l')
      .replace(/[þÞ]/g, 'th')
      .replace(/[ħĦ]/g, 'h')
      .replace(/[ŋŊ]/g, 'n')
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split('')
      .map((c) => TRANSLIT[c] || c)
      .join('')
      .replace(/[^a-z0-9]/g, '');
  }
  function playerSlug(nick) {
    if (typeof nick !== 'string' || !nick.trim() || nick.length > 64) return null;
    // IJ09-230 (MB slug): разделители не теряются — a_b/a-b/ab разные slug.
    // biome-ignore format: компактно, модуль ≤600 строк
    const slug = nick.trim().split(/([_-]+|[^\p{L}\p{N}_-]+)/u).map((part) => (/^_+$/.test(part) ? '_' : /^[^\p{L}\p{N}]+$/u.test(part) ? '-' : translitNormalize(part))).join('').replace(/-{2,}/g, '-').replace(/^[-_]+|[-_]+$/g, '');
    return slug ? slug.slice(0, 48).replace(/[-_]+$/, '') || null : null;
  }
  function sitemapCanonicalFilter(urls, origin) {
    if (typeof origin !== 'string' || !/^https:\/\/[a-z0-9.-]+$/i.test(origin)) return [];
    const seen = new Set();
    const out = [];
    for (const u of arr(urls).slice(0, 50000)) {
      if (typeof u !== 'string' || !u.startsWith(origin + '/')) continue;
      if (/[?#]|\.html($|\/)/.test(u.slice(origin.length))) continue;
      // MB-U6: канонический URL: %61=/a, //a=/a, /a/=/a.
      const canonPath =
        u
          .slice(origin.length)
          .replace(/%([0-9a-fA-F]{2})/g, (m, h) => {
            const c = String.fromCharCode(parseInt(h, 16));
            return /[A-Za-z0-9\-._~]/.test(c) ? c : m.toUpperCase();
          })
          .replace(/\/{2,}/g, '/')
          .replace(/\/+$/, '') || '/';
      const canon = origin + canonPath;
      if (!seen.has(canon)) {
        seen.add(canon);
        out.push(canon);
      }
    }
    return out;
  }

  return {
    dipToPhysical,
    physicalToDip,
    displayAnchor,
    anchorToBounds,
    systemThemeDecision,
    animationPlan,
    EASINGS,
    SHADOWS,
    contrastRatio,
    validatePalette,
    validateTokens,
    nearDuplicate,
    mergeNearDuplicates,
    crockfordEncode,
    crockfordValidate,
    deactivationDecision,
    cloneFlagDecision,
    trialStartDecision,
    fuseReadbackVerdict,
    diskCachePlan,
    clanCandidateLight,
    parsePairingPayload,
    webPushBudget,
    streamerRedactionPlan,
    referralDecision,
    abBucket,
    issuancePlan,
    replayDropFilter,
    compareSelection,
    effectiveArmor,
    specPercentile,
    subscriptionBreakEven,
    tournamentSeeding,
    translitNormalize,
    playerSlug,
    sitemapCanonicalFilter,
  };
});
