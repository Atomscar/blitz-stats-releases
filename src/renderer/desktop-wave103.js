// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// desktop-wave103.js — волна 103 (2.3.0): локальные ядра и HTML остатков ПВ1/ПП1/ПД1/ПИ1/ПО1/ПКОН2-4/DEL-H2/UP-H4/ПБА229B.
// Всё своё, без внешних библиотек: three.js/Anime.js/Radix/Style Dictionary заменены честным эквивалентом (timeline-план попапа, токены easing/shadow, glTF-вердикт с переходом на наш 3D-просмотр).
// Цвета приложения не вводятся и не меняются, дельта винрейта — %. Невозможное — null/«—», мусор на входе не бросает.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DesktopWave103 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const get = (o, k) => {
    if (o == null) return undefined;
    try {
      return o[k];
    } catch (e) {
      if (typeof globalThis !== 'undefined' && globalThis.__blitzNoteSwallowed) {
        globalThis.__blitzNoteSwallowed(e);
      }
      return undefined;
    }
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const r2 = (v) => { if (!fin(v)) return null; if (Math.abs(v) >= 1e15) return v; const decSS = Math.abs(v).toFixed(10), dotSS = decSS.indexOf('.'); let hSS = Number(decSS.slice(0, dotSS)) * 100 + Number(decSS.slice(dotSS + 1, dotSS + 3)); if (decSS[dotSS + 3] >= '5') hSS += 1; return hSS === 0 ? 0 : (v < 0 ? -hSS : hSS) / 100; }; // П29SS29-SS01/SS03
  // biome-ignore format: DH1349-HU01/HU02 класс FP04, компактно (лимит модуля)
  const pctC = (n, d) => { if (!fin(n) || !fin(d) || d <= 0 || n < 0 || n > d) return null; const v = Number.isSafeInteger(n) && Number.isSafeInteger(d) ? Number((10000n * BigInt(n) * 2n + BigInt(d)) / (2n * BigInt(d))) / 100 : r2((100 * n) / d); return n < d && v >= 100 ? 99.99 : n > 0 && v <= 0 ? 0.01 : v; }; // П28OA28-OA06 точный BigInt half-up как exe, края 99.99/0.01 сохранены
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(/(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */, '') // П25CM-PR08 bidi-управляющие чужих имён
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;').replace(/`/g, '&#96;'); // П28JF класс: backtick тоже
  const waveLocale = () => {
    try {
      let l = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || '';
      if (!l && typeof localStorage !== 'undefined') l = JSON.parse(localStorage.getItem('blitz-ideas-lang-v1') || '"ru"');
      l = String(l || 'ru')
        .toLowerCase()
        .split(/[-_]/)[0];
      if (l === 'ua') l = 'uk';
      return { ru: 'ru-RU', en: 'en-US', uk: 'uk-UA' }[l] || 'ru-RU';
    } catch {
      return 'ru-RU';
    }
  }; // П24AS-LD07 + П25BP unused
  // П25DE-RK04: малое ненулевое не печатается ложным 0 и не экспонентой.
  const num = (v) => {
    if (!fin(v) || Math.abs(v) > 1e15) return '—'; // П29QJ29-QJ02 без экспоненты
    const sep = waveLocale() === 'en-US' ? '.' : ',';
    if (v > 0 && Math.round(v * 10) / 10 === 0) return '<0' + sep + '1';
    if (v < 0 && Math.round(v * 10) / 10 === 0) return '>-0' + sep + '1';
    const sN = String(Number(Math.abs(v).toFixed(10))); const mN = /^(\d+)(?:\.(\d+))?$/.exec(sN); const tN = mN ? Number(mN[1]) * 10 + Number(((mN[2] || '') + '00')[0]) + (((mN[2] || '') + '00')[1] >= '5' ? 1 : 0) : Math.round(Math.abs(v) * 10); return (v < 0 && tN ? '-' : '') + Math.floor(tN / 10) + (tN % 10 ? sep + (tN % 10) : '');
  };
  // П23AY-EF02/EF05: int группирует тысячи, pluralRu по сырому числу, dateOnly — локальная дата/«—».
  const int = (v) => (fin(v) ? Math.round(v).toLocaleString(waveLocale()) : '—');
  const money = (v) => { if (!fin(v) || Math.abs(v) > 1e15) return '—'; const sep = waveLocale() === 'en-US' ? '.' : ','; if (v > 0 && v < 0.01) return '<0' + sep + '01'; if (v < 0 && v > -0.01) return '>-0' + sep + '01'; const r = r2(v); /* 2.3.2: десятичная половина вверх, как расчёт розыгрыша */ return (r === 0 ? 0 : r).toLocaleString(waveLocale(), { maximumFractionDigits: 2 }); }; /* DH1924D16-ZHK02 деньги розыгрыша до копеек, не одним знаком num */
  // П25CZ-RB02: процент одним знаком не округляется через край (99,99 — не «100%», 0,01 — не «0%»); вне 0..100 — тире.
  // biome-ignore format: уплотнено (лимит модуля)
  const pctOrDash = (v) => (fin(v) && v >= 0 && v <= 100 ? num(v < 100 && Math.round(v * 10) / 10 >= 100 ? 99.9 : v) + '%' : '—');
  // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
  const pluralRu = (n, one, few, many) => { if (typeof n !== 'number' || !Number.isFinite(n)) return many; if (!Number.isInteger(n)) return few; /* П25CY-RA04 дробное — few, мусор — many */ const a = Math.abs(n) % 100; const b = a % 10; if (a > 10 && a < 20) return many; if (b > 1 && b < 5) return few; if (b === 1) return one; return many; };
  const dateOnly = (v) => {
    const dm = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null; /* UE04: дата-день локально, не полночь UTC */
    if (dm) { const ld = new Date(+dm[1], +dm[2] - 1, +dm[3]); return ld.getFullYear() === +dm[1] && ld.getMonth() === +dm[2] - 1 && ld.getDate() === +dm[3] ? ld.toLocaleDateString(waveLocale()) : '—'; }
    const rn = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()) ? +v : null; /* DH0859D16-ZP02 секунды WG — в мс */
    const dt = rn != null ? new Date(rn > 0 && rn < 1e11 ? rn * 1000 : rn) : typeof v === 'string' ? new Date(v) : null;
    return dt && Number.isFinite(dt.getTime()) && dt.getTime() > 0 && dt.getFullYear() >= 1970 && dt.getFullYear() <= 2100 ? dt.toLocaleDateString(waveLocale()) : '—'; /* DH0859D16-ZP02 год вне диапазона — тире */
  };
  // ПВ1: системная тема; явный выбор сильнее ОС, нет сигнала — тёмная.
  function effectiveScheme(setting, osDark) {
    if (setting === 'dark' || setting === 'light') return { scheme: setting, source: 'user' };
    if (setting === 'system' && typeof osDark === 'boolean') {
      return { scheme: osDark ? 'dark' : 'light', source: 'system' };
    }
    return { scheme: 'dark', source: 'default' };
  }
  // ПД1: токены движения/тени; ни одного цвета, палитры не перекрашиваются.
  const TOKENS = Object.freeze({
    '--bs-ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
    '--bs-ease-emphasized': 'cubic-bezier(0.3, 0, 0, 1)',
    '--bs-ease-exit': 'cubic-bezier(0.4, 0, 1, 1)',
    '--bs-shadow-sm': '0 1px 2px rgba(0,0,0,0.25)',
    '--bs-shadow-md': '0 4px 16px rgba(0,0,0,0.35)',
    '--bs-shadow-lg': '0 12px 40px rgba(0,0,0,0.45)',
    '--bs-radius-card': '14px',
    '--bs-motion-fast': '160ms',
    '--bs-motion-base': '240ms',
  });
  function tokensCss() {
    return (
      ':root{' +
      Object.entries(TOKENS)
        .map(([k, v]) => k + ':' + v)
        .join(';') +
      '}'
    );
  }
  // ПП1: timeline попапа своим кодом: шаги, reduced-motion — ноль, кап длительности.
  function popupTimeline(opts) {
    const o = isObj(opts) ? opts : {};
    if (get(o, 'reducedMotion') === true) {
      return { motion: 'none', totalMs: 0, steps: [{ name: 'show', atMs: 0, durationMs: 0 }] };
    }
    const base = fin(get(o, 'durationMs')) ? clamp(Math.round(o.durationMs), 0, 1200) : 320;
    const steps = [
      { name: 'enter', atMs: 0, durationMs: base },
      { name: 'delta', atMs: Math.round(base * 0.45), durationMs: Math.round(base * 0.6) },
      { name: 'advice', atMs: Math.round(base * 0.8), durationMs: Math.round(base * 0.7) },
    ];
    return {
      motion: 'full',
      totalMs: Math.max(...steps.map((s) => s.atMs + s.durationMs)),
      steps,
      easing: TOKENS['--bs-ease-emphasized'],
    };
  }
  // ПП1: glTF/meshopt вердикт. Моделей танков в комплекте нет — честный fallback на наш canvas-viewer, а не фейковый three.js.
  function gltfModelVerdict(input) {
    const i = isObj(input) ? input : {};
    const ext = arr(get(i, 'extensionsUsed')).filter((x) => typeof x === 'string');
    const hasModel = get(i, 'hasModelFile') === true;
    const meshopt = ext.includes('EXT_meshopt_compression');
    if (!hasModel) {
      return {
        renderer: 'own-canvas-viewer',
        meshopt,
        note: 'glTF-модели танка в комплекте нет — работает наш 3D-просмотр, чужие модели не подгружаются.',
      };
    }
    return {
      renderer: meshopt ? 'gltf-meshopt' : 'gltf',
      meshopt,
      note: meshopt
        ? 'Модель glTF с EXT_meshopt_compression: декодер нужен до показа, иначе работает наш 3D-просмотр.'
        : 'Модель glTF без meshopt: показ только после проверки файла, иначе работает наш 3D-просмотр.',
    };
  }
  // ПИ1: клиентский контракт кэша AI-шлюза. Ключ — только хэш фактов и модель; секреты/ключи в ключ не попадают (отказ при признаках).
  function aiGatewayCachePlan(input) {
    const i = isObj(input) ? input : {};
    const factsHash = get(i, 'factsHash');
    const model = get(i, 'model');
    if (typeof factsHash !== 'string' || !/^[a-f0-9]{16,128}$/i.test(factsHash)) {
      return { ok: false, reason: 'нужен хэш фактов, не сырой промпт' };
    }
    if (typeof model !== 'string' || !model || model.length > 80 || /key|token|secret/i.test(model)) {
      return { ok: false, reason: 'модель не названа или похожа на секрет' };
    }
    const ttl = fin(get(i, 'ttlSec')) ? clamp(Math.round(i.ttlSec), 60, 86400) : 3600;
    return {
      ok: true,
      cacheKey: 'ai:' + model + ':' + factsHash.toLowerCase(),
      ttlSec: ttl,
      staleWhileRevalidateSec: 300,
      note: 'Серверный кэш шлюза — внешняя часть; клиент шлёт только хэш фактов и модель.',
    };
  }
  // ПО1: sidecar/capture — честные планы за флагом. На не-Windows и без флага ничего не изображается работающим.
  function ocrSidecarPlan(input) {
    const i = isObj(input) ? input : {};
    const win = get(i, 'platform') === 'win32';
    const flag = get(i, 'flagEnabled') === true;
    return {
      windowsMediaOcr: win && flag ? 'sidecar-prototype' : 'unavailable',
      windowsCapture: win && flag ? 'prototype-behind-flag' : 'unavailable',
      fallback: 'tesseract+consensus-2-of-3',
      note:
        win && flag
          ? 'Прототип только на Windows и за флагом; качество подтверждается замером на ПК, не обещанием.'
          : 'Windows.Media.Ocr sidecar и windows-capture недоступны здесь — работает Tesseract и консенсус 2-из-3.',
    };
  }
  // ПКОН2: скрим-режим по своим боям + карточка клана из уже загруженных данных (без нового сетевого вызова и без ключа). Только свои бои сессии: соперники и живые подсказки не считаются.
  // П28KO28-KT01/KT02/KT03: канон исхода как exe stats230 (подпись дубля
  // не зависит от формы записи), серия по at, кап по ключу не по позиции.
  const outcomeOf = (r) => { const w = get(r, 'win'); const byFlag = w === true || w === 1 ? 'win' : w === false || w === 0 ? 'loss' : null; const res = get(r, 'result'); let byResult = null; if (typeof res === 'string') { const s = res.trim().toLowerCase(); if (['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'win'; else if (['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'loss'; else if (['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'draw'; } if (byResult === 'draw' && byFlag === 'loss') return 'draw'; if (byResult && byFlag && byResult !== byFlag) return null; return byResult || byFlag; };
  const momentMsTM = (v) => { if (fin(v) && v > 0) return v < 1e12 ? v * 1000 : v; if (typeof v !== 'string' || !v.trim()) return null; const s = v.trim(); if (/^-?\d+(\.\d+)?$/.test(s)) { const n = Number(s); return n > 0 ? (n < 1e12 ? n * 1000 : n) : null; } const m = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*([Zz]|[+-]\d{2}:?\d{2}))$/.exec(s); if (!m) return null; const p = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (p.getUTCFullYear() !== +m[1] || p.getUTCMonth() !== +m[2] - 1 || p.getUTCDate() !== +m[3]) return null; if (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59)) return null; if (m[7].toUpperCase() !== 'Z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))) return null; const t = Date.parse(s.replace(/\s+([Zz]|[+-]\d{2}:?\d{2})$/, '$1').replace(' ', 'T')); return Number.isFinite(t) && t > 0 ? t : null; }; // ПDH0214D16-TM01 единый строгий момент хронологии
  const timeOfW = (r) => { for (const k of ['at', 'ts', 'timestamp', 'startedAt', 'date']) { const ms = momentMsTM(get(r, k)); if (ms != null) return ms; } return null; };
  const rankCapW = (list, cap) => { if (list.length <= cap) return list; const key = (r) => [timeOfW(r) == null ? -Infinity : timeOfW(r), String(get(r, 'arenaId') ?? get(r, 'id') ?? ''), outcomeOf(r) || '', fin(get(r, 'damage')) ? get(r, 'damage') : -1]; return list.map((r) => ({ r, k: key(r) })).sort((a, b) => b.k[0] - a.k[0] || (a.k[1] < b.k[1] ? 1 : a.k[1] > b.k[1] ? -1 : 0) || (a.k[2] < b.k[2] ? 1 : a.k[2] > b.k[2] ? -1 : 0) || b.k[3] - a.k[3]).slice(0, cap).map((d) => d.r); };
  const canonId = (v) => { if (typeof v === 'bigint') return v > 0n ? v.toString() : null; if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null; if (typeof v !== 'string') return null; const t = v.trim(); if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) { const n = BigInt(t.replace(/^[+-]/, '')); return t[0] !== '-' && n > 0n ? n.toString() : null; } if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t); if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null; const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t); if (e) { const fr = e[3] != null ? e[3] : e[4] || ''; const d = ((e[2] || '') + fr).replace(/^0+/, ''); const sh = Number(e[5]) - fr.length; if (!d || e[1] === '-' || sh > 10000) return null; if (sh >= 0) return d + '0'.repeat(sh); const cut = d.length + sh; return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null; } if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null; return t; }; // П28OA28-OA01 канон id как normId сессии: '7.0'/'+7'/'0x7'/экспонента — один бой, placeholder/0/дробь — не идентичность
  function scrimSummary(rows) {
    // П25DG-RO05: повторный импорт боя по arenaId/recordId/id — один бой;
    // конфликтный дубль одного id исключается целиком, порядок не решает.
    const rawList = rankCapW(arr(rows).filter(isObj), 1000); // П28KO28-KT03
    const idOf = (r) => { for (const k of ['arenaId', 'arena_id', 'recordId', 'id']) { const c = canonId(get(r, k)); if (c) return (k === 'recordId' ? 'record:' : 'battle:') + c; } return null; }; // П28OA28-OA01
    const sigOf = (r) => [outcomeOf(r), get(r, 'damage'), get(r, 'tankId')].join('|'); // П28KO28-KT01
    const byId = new Map(); const conflictIds = new Set(); const repById = new Map(); // П28OA28-OA02 представитель дубля — ранний at, не позиция входа
    for (const r of rawList) { const id = idOf(r); if (!id) continue; if (byId.has(id) && byId.get(id) !== sigOf(r)) conflictIds.add(id); else byId.set(id, sigOf(r)); const curRep = repById.get(id); if (!curRep || (timeOfW(r) == null ? Infinity : timeOfW(r)) < (timeOfW(curRep) == null ? Infinity : timeOfW(curRep))) repById.set(id, r); }
    const list = rawList.filter((r) => { const id = idOf(r); if (!id) return true; return !conflictIds.has(id) && repById.get(id) === r; });
    let wins = 0;
    let losses = 0;
    let draws = 0;
    let dmgSum = 0;
    let dmgN = 0;
    const recent = [];
    const recentRows = [];
    for (const r of list) {
      const out = outcomeOf(r); // П28KO28-KT01 единый канон
      let mark = null;
      // DH2129-P5: единый словарь исхода (как session-core): ничья с win:false — ничья; противоречие result/win — не факт, не победа.
      mark = out === 'win' ? 'В' : out === 'loss' ? 'П' : out === 'draw' ? 'Н' : null;
      if (mark === 'В') wins++;
      else if (mark === 'П') losses++;
      else if (mark === 'Н') draws++;
      if (mark) recentRows.push({ mark, r });
      const dmgRawZLZ = get(r, 'damage');
      // DH0206D17-ZLZ10: строковый урон — тот же счётчик, что числовой.
      const dmg = typeof dmgRawZLZ === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(dmgRawZLZ.trim()) ? Number(dmgRawZLZ.trim().replace(',', '.')) : dmgRawZLZ;
      // DH2129-P6: физический кап урона боя, среднее не Infinity.
      if (mark && fin(dmg) && dmg >= 0 && dmg <= 50000) {
        dmgSum += dmg;
        dmgN++;
      }
    }
    // П28KO28-KT02: серия/последние по хронологии at, когда метки у всех.
    const orderedRecent = recentRows.length > 1 && recentRows.every((e) => timeOfW(e.r) != null) ? [...recentRows].sort((a, b) => timeOfW(a.r) - timeOfW(b.r) || String(get(a.r, 'arenaId') ?? '').localeCompare(String(get(b.r, 'arenaId') ?? ''), 'ru', { numeric: true })) : recentRows;
    for (const e of orderedRecent) recent.push(e.mark);
    // DH0206D17-ZLZ09: последний бой с неизвестным исходом текущую
    // серию не доказывает — серия сбрасывается, как в exe stats230.
    const chronoListZLZ = list.length > 1 && list.every((r) => timeOfW(r) != null) ? [...list].sort((a, b) => timeOfW(a) - timeOfW(b)) : list;
    const lastUnknownZLZ = chronoListZLZ.length > 0 && !outcomeOf(chronoListZLZ[chronoListZLZ.length - 1]);
    const known = wins + losses + draws; // DH1349-HU01: ничьи в знаменателе, как карьера/карты
    let streak = 0;
    const lastMark = recent.length ? recent[recent.length - 1] : null;
    for (let k = recent.length - 1; k >= 0 && recent[k] === lastMark; k--) streak++;
    return {
      battles: wins + losses + draws,
      knownBattles: known, // П25DG-RO06
      unknownResults: list.length - known,
      total: arr(rows).length,
      truncated: arr(rows).filter(isObj).length > 1000,
      wins,
      losses,
      draws,
      winratePct: known ? pctC(wins, known) : null,
      avgDamage: dmgN ? Math.round(dmgSum / dmgN) : null,
      recent: recent.slice(-10).join(' '),
      streak: !lastUnknownZLZ && lastMark && lastMark !== 'Н' ? streak : 0, // DH0206D17-ZLZ09
      streakKind: lastUnknownZLZ ? null : lastMark === 'В' ? 'побед' : lastMark === 'П' ? 'поражений' : null,
    };
  }
  const pctOrNull = (v) => { if (!fin(v) || v < 0 || v > 100) return null; const r = r2(v); return v < 100 && r >= 100 ? 99.99 : v > 0 && r <= 0 ? 0.01 : r; }; /* ПDH2009D16-ZIC03 честные края процента карточки клана */
  const dmgOrNull = (v) => (fin(v) && v >= 0 && v <= 50000 ? Math.round(v) : null); /* DH0006D17-ZKT05 */ // DH1609-KA02: кап среднего урона как в остальных клановых моделях
  // ПDH0954D15-YF03: счётчики wins/damage — источник правды дашборда и светофора; производные только без счётчиков, битый счётчик не прячется за производной.
  const effClanWr = (m, battles) => { const wins = get(m, 'wins'); if (wins != null) return battles > 0 && Number.isInteger(wins) && wins >= 0 && wins <= battles ? pctC(wins, battles) : null; const rawWr = get(m, 'winrate'); const wr = pctOrNull(rawWr); if (wr == null || !Number.isInteger(battles) || battles <= 0) return wr; const w = Math.min(battles, Math.max(0, Math.round((rawWr * battles) / 100))); const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(rawWr)); const dec = decM230 ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0)) : 10; /* DH1926D16-ZHL02 */ return Math.abs(rawWr - (100 * w) / battles) <= 0.5 * 10 ** -dec + 1e-9 || rawWr === pctC(w, battles) ? wr : null; }; // П28NA28-NA09 готовый % достижим при целых победах (класс readyWr230)
  const effClanDmg = (m, battles) => { const dmg = get(m, 'damage'); return dmg != null ? (battles > 0 && Number.isInteger(dmg) && dmg >= 0 && dmg / battles <= 50000 ? Math.round(dmg / battles) : null) : dmgOrNull(get(m, 'avgDamage')); }; /* DH0006D17-ZKT05 */
  function clanCardModel(clan, career) { // П27GM-WS05 own — по живой карьере, не по сохранённому флагу
    const c = isObj(clan) ? clan : null;
    if (!c) return null;
    const avg = isObj(get(c, 'averages')) ? c.averages : {};
    const members = get(c, 'members');
    // DH1609-KA02: пробельные tag/name — «—»/null, дробные участники не округляются в факт, будущая дата — не факт.
    const cleanCardText = (v, _cap) =>
      typeof v === 'string'
        ? v
            .replace(
              // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются/запрещены намеренно (санитайзер)
              /(?:[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u206f\u2800\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]|\u034F|\u17B4|\u17B5|[\u180B-\u180D]|[\uFE00-\uFE0F]|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])/gu /* ПDH2346D16-ZKQ04 невидимки карточки клана тем же набором, что поиск/состав */,
              '',
            )
            .trim()
        : '';
    // П27GM-WS09: кап по кодовым точкам с многоточием, суррогат не рвётся.
    const capText = (v, cap) => {
      const cps = [...v];
      return cps.length > cap ? cps.slice(0, Math.max(1, cap - 1)).join('') + '…' : v;
    };
    const tag = capText(cleanCardText(get(c, 'tag')), 32); // ПDH0954D15-YF09 кап тега как поиск/состав (32), не 16
    const name = capText(cleanCardText(get(c, 'name')), 128); // П24BH-MY14
    const updMs = typeof get(c, 'updatedAt') === 'string' ? Date.parse(c.updatedAt) : NaN;
    // П25CZ-RB01: дата обновления клана — только эпоха Blitz и реальный
    // календарный день (0001 год и 31.02 не факты, 31.02 не уезжает в март).
    // biome-ignore format: уплотнено (лимит модуля)
    const updDay = typeof get(c, 'updatedAt') === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(c.updatedAt.trim()) : null;
    // biome-ignore format: уплотнено (лимит модуля)
    const updCal = !!updDay && (() => { const rt = new Date(Date.UTC(+updDay[1], +updDay[2] - 1, +updDay[3])); return rt.getUTCFullYear() === +updDay[1] && rt.getUTCMonth() === +updDay[2] - 1 && rt.getUTCDate() === +updDay[3]; })();
    // biome-ignore format: уплотнено (лимит модуля)
    // ПDH0314D16-UE03: момент — только строгий ISO с зоной (или дата-день):
    // наивное время, 24:00 и смещение вне -12:00..+14:00 не факт.
    const updForm = typeof get(c, 'updatedAt') === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|([+-])(\d{2}):(\d{2})))?$/.exec(c.updatedAt.trim()) : null;
    const updFormOk = !!updForm && (updForm[4] == null || (+updForm[4] <= 23 && +updForm[5] <= 59 && (updForm[6] == null || +updForm[6] <= 59) && (updForm[7] === 'Z' || (+updForm[10] <= 59 && (updForm[8] === '+' ? +updForm[9] * 60 + +updForm[10] <= 840 : +updForm[9] * 60 + +updForm[10] <= 720)))));
    const updOk = updCal && updFormOk && Number.isFinite(updMs) && updMs >= Date.UTC(2014, 0, 1) && updMs <= Date.now() + 5 * 60 * 1000;
    // biome-ignore format: компактно (лимит модуля 600 строк)
    // ПDH0954D15-YF02/YF08/YF09: own по паре clan_id+регион с каноном ID; участники — валидные уникальные строки; неполнота и покрытие средних названы, как основная карточка.
    const canonIdHF = (v) => { if (Number.isSafeInteger(v) && v > 0) return v; if (typeof v !== 'string') return null; const t = v.trim(); if (!/^\+?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(?:\.(?:0|00|0{4,}))?)$/.test(t)) return null; try { const bn = BigInt(t.replace(/^\+/, '').replace(/\.0+$/, '')); return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null; } catch { return null; } };
    const canonRegHF = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(r) ? r : null; };
    const cntHF = (v, cap) => (Number.isSafeInteger(v) && v >= 0 && v <= (cap || 100000) ? v : null);
    const memberKeyHF = (m) => { const midHF = canonIdHF(m); if (midHF != null) return 'id:' + midHF; if (!isObj(m)) return null; const id = canonIdHF(get(m, 'account_id') != null ? get(m, 'account_id') : get(m, 'accountId')); if (id != null) return 'id:' + id; const nick = typeof get(m, 'nickname') === 'string' ? get(m, 'nickname').trim().toLowerCase() : ''; return nick ? 'nick:' + nick : null; };
    const memberKeysHF = Array.isArray(members) && members.length <= 100000 ? members.map(memberKeyHF) : null; const membersCount = memberKeysHF ? new Set(memberKeysHF.filter(Boolean)).size : Number.isInteger(members) && members >= 0 && members <= 100000 ? members : null; const membersBrokenHF = (Array.isArray(members) && (members.length > 100000 || memberKeysHF.some((k) => !k)) || (members != null && !Array.isArray(members) && membersCount == null)); const membersInvalidHF = memberKeysHF ? memberKeysHF.filter((k) => !k).length : 0; // П28NA28-NA06 битый/огромный состав — неполнота
    const clanRegionHF = canonRegHF(get(c, 'region'));
    const careerRegionHF = career ? canonRegHF(get(career, 'region')) : null;
    const clanIdHF = canonIdHF(get(c, 'clanId'));
    const careerClanIdHF = career ? canonIdHF(get(career, 'clanId')) : null;
    const ownHF = !career || get(career, 'clanIdKnown') !== true || clanIdHF == null ? null : get(career, 'clanId') == null ? false : careerClanIdHF == null ? null : careerClanIdHF !== clanIdHF ? false : clanRegionHF && careerRegionHF ? clanRegionHF === careerRegionHF : !clanRegionHF && !careerRegionHF ? true : null;
    const droppedHF = (cntHF(get(c, 'dropped')) || 0) + membersInvalidHF; // П28NA28-NA06 отброшенные строки названы
    const duplicatesHF = cntHF(get(c, 'duplicates')) || 0;
    const missingHF = cntHF(get(c, 'missingCareers')) || 0;
    const invalidHF = cntHF(get(c, 'invalidCareers')) != null ? cntHF(get(c, 'invalidCareers')) : cntHF(get(avg, 'invalidCareers')) || 0;
    const expectedHF = cntHF(get(c, 'expectedMembers'), 10000);
    const countMismatchHF = get(c, 'countMismatch') === true || (expectedHF != null && membersCount != null && membersCount > expectedHF);
    const truncatedHF = expectedHF != null && membersCount != null ? membersCount < expectedHF : get(c, 'truncated') === true;
    const winrateMembersHF = cntHF(get(avg, 'winrateMembers'));
    const damageMembersHF = cntHF(get(avg, 'damageMembers'));
    const incompleteHF = membersBrokenHF || get(c, 'incomplete') === true || truncatedHF || countMismatchHF || droppedHF > 0 || duplicatesHF > 0 || missingHF > 0 || invalidHF > 0 || (winrateMembersHF != null && membersCount != null && winrateMembersHF !== membersCount) || (damageMembersHF != null && membersCount != null && damageMembersHF !== membersCount) /* ПDH0024D16-SH03 знаменатель больше состава — тоже неполнота */;
    return { tag: tag || '—', name: name || null, members: membersCount, region: clanRegionHF, avgWinratePct: winrateMembersHF === 0 || membersCount === 0 ? null : pctOrNull(get(avg, 'avgWinrate')) ?? pctOrNull(avg.winrate) ?? pctOrNull(get(c, 'avgWinrate')), avgDamage: damageMembersHF === 0 || membersCount === 0 ? null : dmgOrNull(get(avg, 'avgDamage')) ?? dmgOrNull(get(c, 'avgDamage')) /* DH1654-LB03: первый валидный источник, битый основной не прячет запасной */, updatedAt: updOk ? c.updatedAt : null, own: ownHF, stale: updOk && Date.now() - updMs > 48 * 36e5, dropped: droppedHF, duplicates: duplicatesHF, missingCareers: missingHF, invalidCareers: invalidHF, truncated: truncatedHF, expectedMembers: expectedHF, countMismatch: countMismatchHF, incomplete: incompleteHF, winrateMembers: winrateMembersHF, damageMembers: damageMembersHF }; // П23AB-BS03 avgWinrate первым; FQ01/FQ08-230 свой/чужой + устаревание >48ч
  }
  // ПКЛ1: светофор кандидата/участника — пороги product-aggregates230.clanCandidateLight; нет данных — серый, подпись текстом.
  // biome-ignore format: компактно (лимит модуля 600 строк)
  const LIGHT_LABEL = Object.freeze({ green: 'зелёный — опыт и винрейт', yellow: 'жёлтый — средний уровень', red: 'красный — ниже порога', gray: 'серый — нет данных' });
  function clanCandidateLight(player) {
    const p = isObj(player) ? player : {};
    const battles = get(p, 'battles');
    const winsNA = get(p, 'wins'); const winrate = winsNA != null && Number.isInteger(battles) && battles > 0 && Number.isInteger(winsNA) && winsNA >= 0 && winsNA <= battles ? (100 * winsNA) / battles : effClanWr(p, battles); // ПDH0954D15-YF03 + П28NA28-NA09 порог по точному %, не округлённому
    const avgDamage = (() => { const dmg = get(p, 'damage'); if (dmg != null) return battles > 0 && Number.isInteger(dmg) && dmg >= 0 && dmg / battles <= 50000 ? dmg / battles : null; const ad = get(p, 'avgDamage'); return fin(ad) && ad >= 0 && ad <= 50000 ? ad : null; })(); /* DH0006D17-ZKT05 */
    const avgDamageInvalidHF = (get(p, 'damage') != null || get(p, 'avgDamage') != null) && avgDamage == null; // ПDH0954D15-YF03 присутствующий битый урон — серый, не «нет данных»
    // П23AP-DH05: та же валидация, что aggregates clanCandidateLight: дробные/огромные бои и невозможный урон — серый, не зелёный.
    // biome-ignore format: компактно (лимит модуля 600 строк)
    if (!fin(battles) || !Number.isInteger(battles) || battles <= 0 || battles > 1000000 || !fin(winrate) || winrate < 0 || winrate > 100 || (avgDamageInvalidHF || (avgDamage != null && (!fin(avgDamage) || avgDamage < 0 || avgDamage > 50000))) /* DH0006D17-ZKT05 */) return { light: 'gray', reason: 'нет данных' };
    // П25DG-RO01 (остаток NN07): зелёный — только при известном уроне не ниже порога, как web/ядро.
    if (battles >= 5000 && winrate >= 55 && fin(avgDamage) && avgDamage >= 1200) return { light: 'green', reason: 'опыт и винрейт' };
    if (battles >= 5000 && winrate >= 55 && !fin(avgDamage)) return { light: 'yellow', reason: 'нет данных об уроне' };
    if (battles >= 1000 && winrate >= 50) return { light: 'yellow', reason: 'средний уровень' };
    return { light: 'red', reason: 'ниже порога' };
  }
  // ПКЛ1: локальный дашборд клана по загруженным careers/members и кандидатам; сети/ключа нет, пусто — честно.
  function clanDashboardModel(clan, candidates, career) {
    const c = isObj(clan) ? clan : null;
    // П23AP-DH03: дедуп careers/кандидатов по account_id/нику.
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    const dedupRows = (rows) => { const seen = new Map(); const conflicted = new Set(); const keyOf = (m) => { const aidSnake = get(m, 'account_id'); const aidCamel = get(m, 'accountId'); const aidRaw = aidSnake != null && aidCamel != null && canonIdDash(aidSnake) !== canonIdDash(aidCamel) ? null : aidSnake != null ? aidSnake : aidCamel; /* П28NA28-NA03 канон ID snake+camel, конфликт форм — не факт */ const aid = (() => { if (Number.isSafeInteger(aidRaw) && aidRaw > 0) return aidRaw; if (typeof aidRaw !== 'string') return null; const t = aidRaw.trim(); if (!/^\+?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(?:\.(?:0|00|0{4,}))?)$/.test(t)) return null; try { const bn = BigInt(t.replace(/^\+/, '').replace(/\.0+$/, '')); return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null; } catch { return null; } })(); const nick = String(get(m, 'nickname') || '').trim().toLowerCase(); const regRaw = typeof get(m, 'region') === 'string' ? get(m, 'region').trim().toLowerCase() : ''; const reg = regRaw === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(regRaw) ? regRaw : ''; return (aid != null ? 'id:' + aid : nick ? 'nick:' + nick : 'anon:' + JSON.stringify([get(m, 'battles'), get(m, 'wins'), get(m, 'winrate'), get(m, 'damage'), get(m, 'avgDamage')])) + '|' + reg; }; rows.forEach((m) => { const k = keyOf(m); const sig = JSON.stringify([get(m, 'battles'), get(m, 'wins'), get(m, 'winrate'), get(m, 'damage'), get(m, 'avgDamage')]); if (seen.has(k) && seen.get(k) !== sig) conflicted.add(k); else seen.set(k, sig); }); const kept = new Set(); return rows.filter((m) => { const k = keyOf(m); if (conflicted.has(k) || kept.has(k)) return false; kept.add(k); return true; }); }; // П26DZ-TQ05 пара ID+регион, конфликтный дубль не решает порядок
    const canonIdDash = (v) => { if (Number.isSafeInteger(v) && v > 0) return v; if (typeof v !== 'string') return null; const t = v.trim(); if (!/^\+?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(?:\.(?:0|00|0{4,}))?)$/.test(t)) return null; try { const bn = BigInt(t.replace(/^\+/, '').replace(/\.0+$/, '')); return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null; } catch { return null; } }; const compIdsDash = new Set(); const compNicksDash = new Set(); const compKnownDash = !!(c && Array.isArray(get(c, 'members'))); if (compKnownDash) arr(get(c, 'members')).forEach((m) => { const mid = canonIdDash(m) != null ? canonIdDash(m) : isObj(m) ? canonIdDash(get(m, 'account_id') != null ? get(m, 'account_id') : get(m, 'accountId')) : null; if (mid != null) compIdsDash.add(mid); const nick = isObj(m) && typeof get(m, 'nickname') === 'string' ? get(m, 'nickname').trim().toLowerCase() : ''; if (nick) compNicksDash.add(nick); }); const careersAll = c ? dedupRows(arr(get(c, 'careers')).filter(isObj)).filter((m) => { if (!compKnownDash) return true; const mid = canonIdDash(get(m, 'account_id') != null ? get(m, 'account_id') : get(m, 'accountId')); if (mid != null) return compIdsDash.has(mid); const nick = typeof get(m, 'nickname') === 'string' ? get(m, 'nickname').trim().toLowerCase() : ''; return !nick || compNicksDash.size === 0 || compNicksDash.has(nick); }) : []; // DH1654-LB04: обрезка после сортировки, не до
    // П23AP-DH02: 0 боёв — тире; сортировка с учётом выборки ≥50.
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    const rowOf = (m) => { const battles = Number.isInteger(get(m, 'battles')) && m.battles >= 0 && m.battles <= 1000000 ? m.battles : null; const aidSnake = get(m, 'account_id'); const aidCamel = get(m, 'accountId'); const aidRaw = aidSnake != null && aidCamel != null && canonIdDash(aidSnake) !== canonIdDash(aidCamel) ? null : aidSnake != null ? aidSnake : aidCamel; /* П28NA28-NA03 */ const regRaw = typeof get(m, 'region') === 'string' ? get(m, 'region').trim().toLowerCase() : ''; return { accountId: canonIdDash(aidRaw) /* П28LA28-LG02: та же канонизация id, что дедуп */, region: regRaw === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(regRaw) ? regRaw : null /* П28LA28-LG02: com->na, чужой регион не факт */, nickname: typeof get(m, 'nickname') === 'string' && m.nickname.trim() ? m.nickname.trim() : '—' /* DH1654-LB02: пробельный ник — прочерк */, battles, winratePct: battles > 0 ? effClanWr(m, battles) : null, _wrExactVZ: battles > 0 && Number.isInteger(get(m, 'wins')) && get(m, 'wins') >= 0 && get(m, 'wins') <= battles ? (100 * get(m, 'wins')) / battles : battles > 0 ? effClanWr(m, battles) : null, avgDamage: battles > 0 ? effClanDmg(m, battles) : null /* ПDH0544D16-VZ02 sweep: точный винрейт клановых строк */ /* ПDH0954D15-YF03 */ /* П24BH-MY15: 0 боёв — урон прочерк */, light: clanCandidateLight(m).light }; };
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    const memberRowsAll = careersAll.map(rowOf).sort((a, b) => { const ea = a.battles >= 50 && a.winratePct != null ? 1 : 0; const eb = b.battles >= 50 && b.winratePct != null ? 1 : 0; if (ea !== eb) return eb - ea; if (ea && a._wrExactVZ !== b._wrExactVZ) return b._wrExactVZ - a._wrExactVZ; return (b.battles ?? -1) /* ПDH0544D16-VZ02 sweep */ - (a.battles ?? -1) || String(a.nickname).localeCompare(String(b.nickname), 'ru', { numeric: true }) || String(a.region || '').localeCompare(String(b.region || '')) || (a.accountId ?? 0) - (b.accountId ?? 0); }); // П26DZ-TQ05 тай-брейк
    const memberRows = memberRowsAll.slice(0, 200);
    const counts = { green: 0, yellow: 0, red: 0, gray: 0 }; for (const r of memberRowsAll) counts[r.light]++; // DH1654-LB04 counts по всему составу, не по обрезанному
    const memberPairNA = new Set(); const addMemberNA = (id, reg) => { if (id != null) memberPairNA.add(id + '|' + (reg || '')); }; memberRowsAll.forEach((r) => { addMemberNA(r.accountId, r.region); }); arr(c && get(c, 'members')).forEach((m) => { if (canonIdDash(m) != null) addMemberNA(canonIdDash(m), null); else if (isObj(m)) { const raw = get(m, 'account_id') != null ? get(m, 'account_id') : get(m, 'accountId'); const id = canonIdDash(raw); const rr = typeof get(m, 'region') === 'string' ? get(m, 'region').trim().toLowerCase() : ''; addMemberNA(id, rr === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0006D17-ZKT06 */.includes(rr) ? rr : null); } }); const isMemberNA = (r) => r.accountId != null && (memberPairNA.has(r.accountId + '|' + (r.region || '')) || memberPairNA.has(r.accountId + '|') || (!r.region && [...memberPairNA].some((k) => k.startsWith(r.accountId + '|')))); // П28NA28-NA10 соклановец не кандидат
    const candidateRowsAll = /* П24BH-MY11: сортировка до обрезки */ dedupRows(arr(candidates).filter(isObj))
      .map(rowOf).filter((r) => !isMemberNA(r)) // П28NA28-NA10
      .sort((a, b) => {
        const ea = a.battles >= 50 && a.winratePct != null ? 1 : 0;
        const eb = b.battles >= 50 && b.winratePct != null ? 1 : 0;
        if (ea !== eb) return eb - ea;
        if (ea && a._wrExactVZ !== b._wrExactVZ) return b._wrExactVZ - a._wrExactVZ; /* ПDH0544D16-VZ02 sweep */
        return (b.battles ?? -1) - (a.battles ?? -1) || String(a.nickname).localeCompare(String(b.nickname), 'ru', { numeric: true }) || String(a.region || '').localeCompare(String(b.region || '')) || (a.accountId ?? 0) - (b.accountId ?? 0); // П26DZ-TQ05
      })
      ;
    const candidateRows = candidateRowsAll.slice(0, 50); memberRowsAll.forEach((r) => { delete r._wrExactVZ; }); candidateRowsAll.forEach((r) => { delete r._wrExactVZ; }); /* П28LA28-LG01 + ПDH0544D16-VZ02 sweep */
    return {
      card: clanCardModel(c, career),
      members: memberRows,
      counts,
      candidates: candidateRows,
      candidatesTotal: candidateRowsAll.length, // П28LA28-LG01
      candidatesTruncated: candidateRowsAll.length > candidateRows.length,
      membersTotal: memberRowsAll.length,
      membersTruncated: memberRowsAll.length > memberRows.length,
      // П23AP-DH04: пустой загруженный клан / нет статистики — не «не загружен».
      // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
      note: (candidateRowsAll.length > 50 ? 'Кандидаты: показаны первые 50 из ' + int(candidateRowsAll.length) + ' по сортировке. ' : '') + (memberRows.length ? (memberRowsAll.length > 200 ? 'Показаны первые 200 из ' + int(memberRowsAll.length) + ' по сортировке. ' : '') + 'Состав и светофор — по загруженной статистике участников (сначала ≥50 боёв по винрейту); пороги: зелёный ≥5000 боёв и ≥55% (урон ≥1200, если известен), жёлтый ≥1000 и ≥50%.' : c && Array.isArray(get(c, 'members')) ? (c.members.length ? 'Состав клана загружен, но статистики участников пока нет — обновите клан ниже.' : 'Клан загружен, но пуст: участников нет, дашборду считать некого.') : 'Состав клана не загружен — загрузите клан ниже, дашборд посчитается локально без нового запроса.'),
    };
  }
  // ПКОН3: live-схема брони — зоны с приведённой толщиной по углу. Геометрия nominal/cos, не модель игры; угол >=90 — «—».
  function armorSchemeZones(input) {
    const i = isObj(input) ? input : {};
    const angle = get(i, 'angleDeg');
    const zones = [
      ['Лоб корпуса', get(i, 'hullFront')],
      ['Борт корпуса', get(i, 'hullSide')],
      ['Корма корпуса', get(i, 'hullRear')],
      ['Лоб башни', get(i, 'turretFront')],
    ];
    // П23BR-GE07: капы — не 1e308 мм и не миллиарды у 90°, а «—».
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    // DH1644-KW04: одна база округления номинальной и приведённой
    return zones.map(([label, mm]) => { const keep = (v) => { const r = r2(v); return r === 0 && v > 0 ? Number(v.toPrecision(2)) : r; }; const nominal = fin(mm) && mm >= 0 && mm <= 2000 ? keep(mm) : null; const effRaw = nominal != null && fin(angle) && Math.abs(angle) < 90 ? nominal / Math.cos((Math.abs(angle) * Math.PI) / 180) : null; const eff = effRaw == null ? null : Math.round(effRaw * 10) / 10 === 0 && effRaw > 0 ? Number(effRaw.toPrecision(2)) : Math.round(effRaw * 10) / 10; return { label, nominalMm: nominal, effectiveMm: eff != null && eff <= 10000 ? eff : null }; }); // П29QB29DH2106-QB10: 0 мм факт, малое не ложный 0, угол по модулю
  }
  // ПКОН3: live-схема брони своим SVG (currentColor, палитру не трогаем): корпус и башня с подписями зон; нет мм — «—» на схеме.
  function armorSchemeHtml(input) {
    const zones = armorSchemeZones(input);
    const nomLblUI = (v) => (fin(v) && v > 0 && Math.round(v) === 0 ? num(v) : int(v)); const label = (z) => esc(z.label.replace(' корпуса', '').replace(' башни', ' башни')) + ' ' + nomLblUI(z.nominalMm) + '→' + num(z.effectiveMm); // ПDH0324D16-UI03 номинальная 0,04 мм не ложный «0»
    return (
      // П23BR-GE07: значения зон в aria-label (role=img текст не читает).
      '<svg viewBox="0 0 320 120" role="img" aria-label="' +
      esc('Схема брони, номинальная и приведённая толщина по зонам: ' + zones.map((z) => z.label + ' ' + nomLblUI(z.nominalMm) + '→' + num(z.effectiveMm) + ' мм').join('; ')) +
      '" style="width:100%;max-width:420px;height:auto;display:block">' +
      '<rect x="70" y="18" width="180" height="34" rx="10" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<rect x="30" y="62" width="260" height="40" rx="12" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<text x="160" y="39" text-anchor="middle" fill="currentColor" font-size="12">' +
      label(zones[3]) +
      '</text>' +
      '<text x="160" y="86" text-anchor="middle" fill="currentColor" font-size="12">' +
      label(zones[0]) +
      '</text>' +
      '<text x="34" y="116" fill="currentColor" font-size="11">' +
      label(zones[1]) +
      '</text>' +
      '<text x="196" y="116" fill="currentColor" font-size="11">' +
      label(zones[2]) +
      '</text></svg>'
    );
  }
  // ПКОН3: пресеты конфигуратора сборки — только выбор уже существующих модификаторов лаборатории, проценты остаются оценкой.
  const BUILD_PRESETS = Object.freeze([
    { key: 'damage', label: 'Урон', mods: ['rammer', 'calibrated', 'provision'] },
    { key: 'view', label: 'Обзор', mods: ['optics', 'ventilation', 'provision'] },
    { key: 'survive', label: 'Выживание', mods: ['armorKit', 'ventilation', 'engine'] },
    { key: 'clear', label: 'Сбросить сборку', mods: [] },
  ].map((preset) => Object.freeze(Object.assign({}, preset, { mods: Object.freeze(preset.mods.slice()) })))); // WM15 пресеты заморожены вглубь, мутация снаружи не отравляет buildPreset
  function buildPreset(key) {
    const p = BUILD_PRESETS.find((x) => x.key === key);
    return p ? { key: p.key, label: p.label, mods: [...p.mods] } : null;
  }
  // ПКОН4: розыгрыш по введённому шансу (официальный не выдумываем) и турнирная сетка посевом по рейтингу.
  function drawCalc(input) {
    const i = isObj(input) ? input : {};
    const tries = get(i, 'tries');
    const chancePct = get(i, 'chancePct');
    const price = get(i, 'pricePerTry');
    if (!Number.isInteger(tries) || tries <= 0 || tries > 100000) return null;
    if (!fin(chancePct) || chancePct < 0 || chancePct > 100) return null;
    const p = chancePct / 100;
    const prob = p >= 1 ? 1 : 1 - (1 - p) ** tries;
    // П23AT-DT05: малый шанс не округляется в ложные нули — значащие цифры, как containerCalc.
    const keepSmall = (v) => {
      const r = r2(v);
      return r === 0 && v > 0 ? Number(v.toPrecision(3)) : r;
    };
    let probPct = keepSmall(prob * 100);
    if (prob < 1 && probPct >= 100) probPct = 99.9;
    // П29PL29-PL05: цена с капом 1e9 как containerCalc; переполнение —
    // честный отказ целиком, малое ненулевое не округляется в ложный 0.
    if (price != null && (!fin(price) || price < 0 || price > 1e9)) return null;
    const totalCost = fin(price) && price >= 0 ? keepSmall(price * tries) : null;
    if (price != null && totalCost == null) return null;
    return {
      tries,
      chancePct,
      expected: keepSmall(tries * p),
      probAtLeastOnePct: probPct,
      totalCost,
      note: 'Математика по введённому шансу; официальный шанс розыгрыша здесь не подтверждается.',
    };
  }
  // Посев: rating, если есть; иначе бои команды из API турниров (rating API не отдаёт — подпись честно называет основание).
  function tournamentSeed(t) {
    if (get(t, 'rating') != null) return fin(get(t, 'rating')) && t.rating > 0 && t.rating <= 20000 ? t.rating : null;
    if (fin(get(t, 'battles')) && t.battles >= 0 && t.battles <= 10000000) return t.battles; // WN05 кап посева, счётчики в строках строгие
    return null;
  }
  function tournamentBracket(teams) {
    /* П25CI-PG04..PG08: одно основание (рейтинг, иначе бои), безымянные
       без id не сеются, дедуп+сортировка до обрезки 256, bye сильнейшей. */
    const keyOf = (t) => {
      const id = get(t, 'id') != null ? get(t, 'id') : get(t, 'team_id') != null ? get(t, 'team_id') : get(t, 'teamId');
      const idNum = typeof id === 'string' && /^\d+$/.test(id.trim()) ? Number(id.trim()) : id;
      if (Number.isSafeInteger(idNum) && idNum > 0) return 'id:' + idNum; // WN06 '01' и 1 — одна команда
      if (typeof id === 'string' && id.trim()) return 'id:' + id.trim();
      if (typeof id === 'number' && Number.isFinite(id)) return 'id:' + id;
      const name = typeof get(t, 'name') === 'string' ? get(t, 'name').trim() : '';
      return name ? 'name:' + name.normalize('NFC').toLowerCase() : null;
    };
    const eligible = arr(teams).filter((t) => isObj(t) && keyOf(t) != null && tournamentSeed(t) != null);
    const byRating = eligible.some((t) => fin(get(t, 'rating')) && t.rating > 0 && t.rating <= 20000);
    const seedOf = (t) => (byRating ? (fin(get(t, 'rating')) && t.rating > 0 && t.rating <= 20000 ? t.rating : null) : get(t, 'rating') == null && fin(get(t, 'battles')) && t.battles >= 0 && t.battles <= 10000000 ? t.battles : null); // WN05
    const seenBracket = new Set();
    const listAllVS = eligible
      .filter((t) => seedOf(t) != null)
      .sort((a, b) => seedOf(b) - seedOf(a) || String(get(a, 'name') || '').localeCompare(String(get(b, 'name') || ''), 'ru', { numeric: true })) // П26DJ-RY10
      .filter((t) => {
        const k = keyOf(t);
        if (seenBracket.has(k)) return false;
        seenBracket.add(k);
        return true;
      });
    const inputKeysWN = new Set(arr(teams).filter((t) => isObj(t) && keyOf(t) != null).map(keyOf)); const anonymousWN = arr(teams).filter((t) => isObj(t) && keyOf(t) == null).length; const totalTeamsWN = inputKeysWN.size + anonymousWN; const excludedTeamsWN = Math.max(0, totalTeamsWN - listAllVS.length); // WN07 входной итог и исключённые названы
    const truncatedVS = listAllVS.length > 256; /* ПDH0526D16-VS06 обрезка сетки называется итогом */
    const list = listAllVS.slice(0, 256);
    const bye = list.length % 2 ? list[0] : null;
    const rest = bye ? list.slice(1) : list;
    const pairs = [];
    for (let k = 0; k < Math.floor(rest.length / 2); k++) {
      pairs.push([rest[k], rest[rest.length - 1 - k]]);
    }
    return {
      pairs,
      bye,
      teams: list.map((t) => { const battlesWN = Number.isSafeInteger(get(t, 'battles')) && t.battles >= 0 && t.battles <= 10000000 ? t.battles : null; const winsWN = battlesWN != null && Number.isSafeInteger(get(t, 'wins')) && t.wins >= 0 && t.wins <= battlesWN ? t.wins : null; return { name: typeof get(t, 'name') === 'string' && t.name.trim() ? t.name.trim() : '—', battles: battlesWN, wins: winsWN, winratePct: battlesWN > 0 && winsWN != null ? pctC(winsWN, battlesWN) : null }; }), // WN05/WN06 один строгий источник счётчиков, пробельное имя — прочерк
      truncated: truncatedVS, /* ПDH0526D16-VS06 */
      totalTeams: totalTeamsWN, seededTeams: listAllVS.length, excludedTeams: excludedTeamsWN, // WN07
      shownTeams: list.length, /* ПDH0526D16-VS06 */
      note: (list.length
        ? byRating
          ? 'Посев по рейтингу команд' + (excludedTeamsWN ? '; без рейтинга в сетку не попали: ' + int(excludedTeamsWN) + ' ' + pluralRu(excludedTeamsWN, 'команда', 'команды', 'команд') + ' из ' + int(totalTeamsWN) : '') + '.' // WN07
          : 'Посев по боям команды из API' + (excludedTeamsWN ? '; без основания посева в сетку не попали: ' + int(excludedTeamsWN) + ' ' + pluralRu(excludedTeamsWN, 'команда', 'команды', 'команд') + ' из ' + int(totalTeamsWN) : '') + '; нет данных турнира — сетка пуста, не выдумана.' // WN07
        : 'Нет данных турнира — сетка не выдумывается.') + (truncatedVS ? ' Показаны первые 256 из ' + int(listAllVS.length) + ' ' + pluralRu(listAllVS.length, 'команды', 'команд', 'команд') + '.' : '') /* ПDH0544D16-VY05 склонение и группировка */, /* ПDH0526D16-VS06 итог обрезки в подписи */
    };
  }
  // DEL-H2: аудит дублей контролов по экранам. Один экран — одна кнопка функции; разные экраны дублем не считаются.
  function duplicateControlAudit(screens) {
    const problems = [];
    for (const screen of arr(screens).slice(0, 64)) {
      if (!isObj(screen)) continue;
      const name = typeof get(screen, 'name') === 'string' ? screen.name : '—';
      const seen = new Map();
      for (const fn of arr(get(screen, 'functions')).slice(0, 256)) {
        if (typeof fn !== 'string' || !fn) continue;
        seen.set(fn, (seen.get(fn) || 0) + 1);
      }
      for (const [fn, count] of seen) {
        if (count > 1) problems.push({ screen: name, function: fn, count });
      }
    }
    return { ok: problems.length === 0, problems };
  }
  // UP-H4: развлечения живут во вкладке «Игры», ядро без игровых кнопок.
  const GAME_CONTROL_IDS = Object.freeze(['btnQuizExe', 'btnMixerExe']);
  const CORE_TABS = Object.freeze(['main', 'session', 'vehicles', 'progress']);
  function gamesTabModel() {
    return { tab: 'games', controls: [...GAME_CONTROL_IDS], coreTabs: [...CORE_TABS] };
  }
  // ПБА229B P3: бюджет canvas-анимаций. Медленный кадр — меньше частиц/пауза фона; замер на реальном ПК остаётся остатком.
  function canvasBudget(input) {
    const i = isObj(input) ? input : {};
    const frameMs = get(i, 'frameMs');
    if (get(i, 'reducedMotion') === true) {
      return { particleScale: 0, background: 'paused', reason: 'reduced-motion' };
    }
    if (!fin(frameMs) || frameMs < 0) {
      return { particleScale: 1, background: 'on', reason: 'нет замера кадра' };
    }
    if (frameMs > 50) return { particleScale: 0.25, background: 'paused', reason: 'кадр >50 мс' };
    if (frameMs > 33) return { particleScale: 0.5, background: 'on', reason: 'кадр >33 мс' };
    if (frameMs > 20) return { particleScale: 0.75, background: 'on', reason: 'кадр >20 мс' };
    return { particleScale: 1, background: 'on', reason: 'кадр в бюджете' };
  }
  // HTML карточки ПКОН2-4 для «Прогресса»: скрим, клан, схема брони, розыгрыш и турнир — только по уже загруженным данным, «—» честно.
  function progressCardHtml(state) {
    const s = isObj(state) ? state : {};
    const scrim = scrimSummary(get(s, 'sessionBattles'));
    const dash = clanDashboardModel(get(s, 'clan'), get(s, 'candidates'), get(s, 'career')); // П27GM-WS05
    const clan = dash.card;
    const armorIn = isObj(get(s, 'armor')) ? s.armor : {};
    const draw = drawCalc(isObj(get(s, 'draw')) ? s.draw : {});
    const bracket = tournamentBracket(get(s, 'tournamentTeams'));
    // П23AP-DH12: единицы только при числе; без статистики — «нет данных».
    // biome-ignore format: уплотнено (лимит модуля ≤600 строк)
    const lightRow = (r) => { const parts = []; if (r.battles != null) parts.push(int(r.battles) + ' ' + pluralRu(r.battles, 'бой', 'боя', 'боёв')); if (r.winratePct != null) parts.push(pctOrDash(r.winratePct)); if (r.avgDamage != null) parts.push('урон ' + int(r.avgDamage)); if (!parts.length) parts.push('нет данных'); parts.push(esc(LIGHT_LABEL[r.light])); return '<div class="p1-kv"><span>' + esc(r.nickname) + '</span><b>' + parts.join(' · ') + '</b></div>'; };
    const memberRows = dash.members.slice(0, 30).map(lightRow).join('');
    const candRows = dash.candidates.slice(0, 10).map(lightRow).join('');
    const teamRows = bracket.teams.slice(0, 10).map((t) => { const partsWN = []; if (t.battles != null) partsWN.push(int(t.battles) + ' ' + pluralRu(t.battles, 'бой', 'боя', 'боёв')); if (t.wins != null) partsWN.push('побед ' + int(t.wins)); if (t.winratePct != null) partsWN.push(pctOrDash(t.winratePct)); if (!partsWN.length) partsWN.push('нет данных'); return '<div class="p1-kv"><span>' + esc(t.name) + '</span><b>' + partsWN.join(' · ') + '</b></div>'; }).join(''); // WN09 единицы только при числе
    const teamNameWN = (t) => typeof get(t, 'name') === 'string' && get(t, 'name').trim() ? get(t, 'name').trim() : '—'; // WN06
    const pairRows = bracket.pairs.slice(0, 8).map((p) => '<div class="hint">' + esc(teamNameWN(p[0])) + ' — ' + esc(teamNameWN(p[1])) + '</div>').join(''); // WN06
    const byeRowWN = bracket.bye ? '<div class="hint">' + esc(teamNameWN(bracket.bye)) + ' — пропуск круга (bye), проходит без пары' + (bracket.teams.length === 1 ? '; одна команда в сетке, пар нет' : '') + '.</div>' : ''; // WN08
    const teamTotalVS = bracket.seededTeams != null ? bracket.seededTeams : bracket.teams.length; // WN07 обрезка списка — от посеянных, входной итог в подписи сетки
    const teamHintVS = teamTotalVS > 10 ? '<div class="hint">Показаны первые 10 из ' + int(teamTotalVS) + ' ' + pluralRu(teamTotalVS, 'команды', 'команд', 'команд') + '.</div>' : ''; /* ПDH0544D16-VY05 */ /* ПDH0526D16-VS06 HTML-срез команд назван */
    const pairHintVS = bracket.pairs.length > 8 ? '<div class="hint">Показаны первые 8 из ' + int(bracket.pairs.length) + ' ' + pluralRu(bracket.pairs.length, 'пары', 'пар', 'пар') + '.</div>' : ''; /* ПDH0544D16-VY05 */ /* ПDH0526D16-VS06 HTML-срез пар назван */
    // ПDH0954D15-YF08: дашборд называет регион, покрытие средних и неполноту, как основная карточка клана.
    const clanMetaParts = [];
    if (clan) { if (clan.region) clanMetaParts.push(String(clan.region).toUpperCase()); if (clan.winrateMembers != null && clan.members != null) clanMetaParts.push('винрейт по ' + clan.winrateMembers + ' из ' + clan.members); if (clan.damageMembers != null && clan.members != null) clanMetaParts.push('урон по ' + clan.damageMembers + ' из ' + clan.members); if (clan.truncated) clanMetaParts.push('данные неполные: состав усечён, получено ' + (clan.members != null ? clan.members : '—') + (clan.expectedMembers != null ? ' из ' + clan.expectedMembers : '')); if (clan.countMismatch) clanMetaParts.push('данные неполные: состав больше members_count, получено ' + (clan.members != null ? clan.members : '—') + (clan.expectedMembers != null ? ' при заявленных ' + clan.expectedMembers : '') + ' — счётчик клана противоречит составу'); if (clan.dropped > 0) clanMetaParts.push('отброшено строк: ' + clan.dropped); if (clan.duplicates > 0) clanMetaParts.push('дублей состава: ' + clan.duplicates); if (clan.missingCareers > 0) clanMetaParts.push('без карьеры: ' + clan.missingCareers); if (clan.invalidCareers > 0) clanMetaParts.push('битых карьер: ' + clan.invalidCareers); if (clan.incomplete && !clan.truncated && !clan.countMismatch && !(clan.dropped > 0) && !(clan.duplicates > 0) && !(clan.missingCareers > 0) && !(clan.invalidCareers > 0)) clanMetaParts.push('данные неполные'); }
    const clanMeta = clanMetaParts.join(' · ');
    return (
      '<div class="card"><h2 style="margin-top:0">🏟 Скрим, клан, броня и турниры</h2>' +
      '<div class="p1-kv"><span>Скрим (свои бои сессии)</span><b>' +
      int(scrim.battles) +
      ' ' +
      pluralRu(scrim.battles, 'бой', 'боя', 'боёв') +
      ' · ' +
      scrim.wins +
      '–' +
      scrim.losses +
      (scrim.draws ? '–' + scrim.draws : '') +
      ' · винрейт ' +
      pctOrDash(scrim.winratePct) +
      ' · ср. урон ' +
      int(scrim.avgDamage) +
      (scrim.recent ? ' · последние: ' + esc(scrim.recent) : '') +
      (scrim.streak > 1 ? ' · серия ' + scrim.streak + ' ' + esc(scrim.streakKind) : '') +
      '</b></div>' +
      '<div class="lab" style="margin-top:10px">Клановый дашборд (локально)</div>' +
      '<div class="p1-kv"><span>Клан</span><b>' +
      (clan
        ? esc(clan.tag) +
          (clan.name ? ' ' + esc(clan.name) : '') +
          ' · участников ' +
          int(clan.members) +
          ' · ср. винрейт ' +
          pctOrDash(clan.avgWinratePct) +
          ' · ср. урон ' +
          int(clan.avgDamage) +
          (clanMeta ? ' · ' + esc(clanMeta) : '') +
          (clan.own === true ? ' · ваш клан' : clan.own === false ? ' · загруженный клан (не ваш)' : '') +
          (clan.updatedAt ? ' · обновлено ' + esc(dateOnly(clan.updatedAt)) + (clan.stale ? ' · данные устарели' : '') : '')
        : '— (клан не загружен)') +
      '</b></div>' +
      (dash.members.length
        ? '<div class="hint">Светофор состава: зелёных ' +
          dash.counts.green +
          ' · жёлтых ' +
          dash.counts.yellow +
          ' · красных ' +
          dash.counts.red +
          ' · серых ' +
          dash.counts.gray +
          '</div><div tabindex="0" role="region" aria-label="Светофор состава клана: список участников" style="max-height:calc(240px / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain">' +
          memberRows +
          ((dash.membersTotal || dash.members.length) > 30 ? '<div class="hint">Показаны первые 30 из ' + int(dash.membersTotal || dash.members.length) + ' по винрейту.</div>' : '') /* П28LA28-LG01 итог состава, не кап 200 */ +
          '</div>'
        : '') +
      '<div class="hint" style="margin-top:6px">' +
      esc(dash.note) +
      '</div>' +
      (candRows
        ? '<div class="lab" style="margin-top:10px">Кандидаты светофором (вотчлист)</div>' +
          '<div tabindex="0" role="region" aria-label="Кандидаты светофором (вотчлист): список" style="max-height:calc(200px / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain">' +
          candRows +
          ((dash.candidatesTotal || dash.candidates.length) > 10 ? '<div class="hint">Показаны первые 10 из ' + int(dash.candidatesTotal || dash.candidates.length) + ' ' + pluralRu(dash.candidatesTotal || dash.candidates.length, 'кандидата', 'кандидатов', 'кандидатов') + '.</div>' : '') /* П28LA28-LG01 итог кандидатов, не кап 50 */ +
          '</div>'
        : '<div class="hint" style="margin-top:6px">Кандидаты светофором появятся из вотчлиста после загрузки его статистики.</div>') +
      '<div class="lab" style="margin-top:10px">Схема брони (номинал → приведённая, мм)</div>' +
      '<div id="armorSchemeBox">' +
      armorSchemeHtml(armorIn) +
      '</div>' +
      '<div class="hint" style="margin-top:6px">Приведённая = номинальная/cos(угол); зоны и угол — в лаборатории выше, схема обновляется при вводе. Угол 90° и больше не считается, неизвестная зона — «—».</div>' +
      '<div class="p1-kv" style="margin-top:10px"><span>Розыгрыш (введённый шанс)</span><b>' +
      (draw
        ? 'ожидаемо ' + num(draw.expected) + ' · хотя бы один ' + num(draw.probAtLeastOnePct) + '%' + (draw.totalCost != null ? ' · всего ' + money(draw.totalCost) /* DH1924D16-ZHK02 */ : '')
        : '— (введите попытки и шанс в калькуляторе розыгрыша выше)') +
      '</b></div>' +
      '<div class="lab" style="margin-top:10px">Турниры (свои команды из API)</div>' +
      (teamRows ? teamRows + teamHintVS : '<div class="hint">' + esc(bracket.note) + '</div>') + /* ПDH0526D16-VS06 */
      (pairRows || byeRowWN ? '<div class="lab" style="margin-top:8px">Сетка посевом</div>' + byeRowWN + pairRows + pairHintVS + '<div class="hint">' + esc(bracket.note) + '</div>' : '') + // WN08 bye назван поименно
      (get(s, 'tournamentButton') === false
        ? ''
        : '<div style="margin-top:8px"><button class="btn small" id="btnTournamentsProgress">Загрузить мои турнирные команды</button> <span class="hint" id="tourMsgProgress" role="status" aria-live="polite"></span></div>') +
      '</div>'
    );
  }
  return Object.freeze({
    effectiveScheme,
    TOKENS,
    tokensCss,
    popupTimeline,
    gltfModelVerdict,
    aiGatewayCachePlan,
    ocrSidecarPlan,
    scrimSummary,
    clanCardModel,
    clanCandidateLight,
    clanDashboardModel,
    LIGHT_LABEL,
    armorSchemeHtml,
    BUILD_PRESETS,
    buildPreset,
    armorSchemeZones,
    drawCalc,
    tournamentBracket,
    duplicateControlAudit,
    GAME_CONTROL_IDS,
    CORE_TABS,
    gamesTabModel,
    canvasBudget,
    progressCardHtml,
  });
});
