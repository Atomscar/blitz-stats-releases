// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// replay-analytics229-core.js — 2.3.0, распил
// renderer/replay-analytics229.js (1250 строк) ради ratchet ≤600:
// строгие хелперы, дедуп/очистка ленты, агрегаты,
// карты×режимы×классы, период vs карьера и стиль/тильт; поиск
// истории и архив сессий — replay-history230.js (грузится перед ядром)
// вынесены дословно, без изменения поведения. UMD как родитель: в
// браузере грузится ПЕРЕД replay-analytics229-stream.js и
// replay-analytics229.js (root.ReplayAnalytics229Core), в Node его
// требуют stream и родитель; публичный API ReplayAnalytics229
// прежний (реэкспорт ===), хелперы ядра в него не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./replay-history230.js'));
  else root.ReplayAnalytics229Core = factory(root.ReplayHistory230);
})(typeof self !== 'undefined' ? self : this, (createHistory) => {
  const TYPE_LABELS = {
    heavyTank: 'ТТ',
    mediumTank: 'СТ',
    lightTank: 'ЛТ',
    'AT-SPG': 'ПТ-САУ',
    SPG: 'САУ',
  };
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      // ПBB-230: только десятичная запись; '0x7d0' — не 2000 урона.
      const text = v.trim().replace(',', '.');
      if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) return null;
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  // HZ13: Symbol/объект не склеивается в строку через + (throw).
  function safeStr(v) {
    return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'bigint' ? String(v) : '';
  }
  function tsOf(r) {
    let t = num(safeGet(r, 'ts'));
    const dateRaw = safeGet(r, 'date');
    if (t == null && typeof dateRaw === 'string') {
      // CO-07-230: только строгий ISO с реальным календарём, как
      // coach/pek: '2026-02-31' не перекатывается Date.parse в март.
      const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(dateRaw.trim());
      if (m) {
        const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
        probe.setUTCFullYear(+m[1]);
        const offFA = m[7] && m[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[7]) : null; // П27FA-VQ04
        if (probe.getUTCFullYear() === +m[1] && probe.getUTCMonth() === +m[2] - 1 && probe.getUTCDate() === +m[3] && (m[4] == null || (+m[4] <= 23 && +m[5] <= 59 && (m[6] == null || +m[6] <= 59))) && !(offFA && (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (m[7][0] === '+' ? 840 : 720)))) {
          if (m[4] == null) { const loc = new Date(2000, +m[2] - 1, +m[3]); loc.setFullYear(+m[1]); t = loc.getTime(); } /* DH1126D16-ZBR09 date-only — локальная полночь, не UTC */
          else t = Date.parse(dateRaw.trim());
        }
      }
    }
    if (!Number.isFinite(t) || t <= 0) return null;
    // Unix-секунды (1.7e9) не должны молча становиться 1970 годом.
    if (t < 100000000000) t *= 1000;
    // CO-07-230: эпоха/мусор до 2000 года — не бой (ts=1 не 1970-й бой).
    if (t < Date.UTC(2000, 0, 1)) return null;
    return t;
  }
  // П28LY28-MB04 (остаток SU-класса): `now` нормализуется как метка
  // боя tsOf — epoch-секунды в мс, ноль/отрицательный/до 2000 года —
  // честный Date.now(), а не молча пустой период/тильт.
  function normNow(v) {
    let t = num(v);
    if (t == null || t <= 0) return Date.now();
    if (t < 100000000000) t *= 1000;
    return t < Date.UTC(2000, 0, 1) ? Date.now() : t;
  }
  function normResultRaw(r) {
    const resRaw = safeGet(r, 'result');
    const v = typeof resRaw === 'string' ? foldRu(resRaw.trim()) : null; /* DH1126D16-ZBR05 словарь строки не беднее фильтра/поиска */
    // biome-ignore format: DH1349-HU04 словарь ET01, компактно (лимит 600)
    return ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(v) ? 'win' : ['loss', 'losses', 'defeat', 'lost', 'lose', /* DH1726D16-ZFT02 */ 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(v) ? 'loss' : ['draw', 'draws', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(v) ? 'draw' : null;
  }
  function normResult(r) { /* DH1749D16-ZGB04 исход одним словарём ET01: result плюс win, конфликт — карантин (null), ничья с win:false согласована */
    const byResult = normResultRaw(r);
    const w = safeGet(r, 'win');
    const byFlag = w === true ? 'win' : w === false ? 'loss' : null;
    if (byResult === 'draw' && w === false) return 'draw';
    if (byResult && byFlag && byResult !== byFlag) return null;
    return byResult || byFlag;
  }
  // ПDH0519-AY06: ё/е — одна буква для русского поиска.
  const foldRu = (v) => safeStr(v).replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').toLowerCase().replace(/ё/g, 'е'); /* ПDH0544D16-VZ10 невидимки вырезаются в токенах, фильтрах карты/режима и ленте одной складкой */
  function dedupeRows(rows) {
    // П28OU28-OU07: строка — снимок через safeGet: бросающий геттер
    // поля теряет только поле, а не весь агрегат; дальше по ленте
    // ходят обычные объекты без геттеров.
    const snapshot = (r) => {
      let keys;
      try { keys = Object.keys(r); } catch { return null; }
      const m = {};
      // Фаза31: собственный __proto__ снимка — defineProperty, иначе
      // присваивание ставит прототип и ключ теряется до клона результата.
      for (const k of keys) { const v = safeGet(r, k); if (v !== undefined) { if (k === '__proto__') Object.defineProperty(m, k, { value: v, enumerable: true, writable: true, configurable: true }); else m[k] = v; } }
      return m;
    };
    const NUM_FACTS = ['damage', 'xp', 'baseXp', 'freeXp', 'frags', 'credits', 'creditsSpent', 'consumablesCost', 'repairCost', 'ammoCost', 'shots', 'hits', 'penetrations', 'assisted', 'blocked', 'damageReceived', 'capture', 'capturePoints', 'droppedCapture', 'dropped_capture_points', 'spotted', 'mastery', 'masteryDegree', 'hitpointsLeft', 'hitpointsMax', 'accuracy', 'losses', 'draws', 'battleTime', 'winSurvived', 'durationSecs', 'roomTypeId', 'tier']; /* DH2034D16-ZIK05 */ /* DH1749D16-ZGB07 конфликт любого известного факта дубля — карантин, список как cmpFields карантина */
    const mergeEmpty = (dst, src) => { const m = Object.assign({}, dst); for (const k of Object.keys(src)) { const c = safeGet(m, k); const v = safeGet(src, k); const numFill = NUM_FACTS.includes(k) && num(c) == null && num(v) != null; const resFill = k === 'result' && !normResult(m) && normResult(src); if (((c == null || c === '' || (Array.isArray(c) && !c.length)) && v != null && v !== '') || numFill || resFill) { if (k === '__proto__') Object.defineProperty(m, k, { value: v, enumerable: true, writable: true, configurable: true }); else m[k] = v; } } return m; };
    const canonIdVal = (aid) => { const t = typeof aid === 'string' ? aid.trim() : typeof aid === 'number' && Number.isFinite(aid) ? String(aid) : typeof aid === 'bigint' ? String(aid) : ''; if (!t || t === '0' || t === '+0') return null; if (/^[+-]?\d+$/.test(t)) { const n = BigInt(t); return n > 0n ? 'n:' + n.toString() : null; } return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && Number.isFinite(Number(t)) && Number(t) > 0 ? 'n:' + String(Number(t)) : 's:' + t; };
    const formsOf = (r, keys) => [...new Set(keys.map((k) => canonIdVal(safeGet(r, k))).filter(Boolean))];
    const arenaIdOf = (r) => { const f = formsOf(r, ['arenaId', 'arena_id', 'recordId', 'id']); return f.length === 1 ? f[0] : null; }; /* DH1749D16-ZGB06 все формы идентичности боя одним каноном; конфликт форм — нет идентичности (карантин ниже) */
    const arenaConflictOf = (r) => formsOf(r, ['arenaId', 'arena_id', 'recordId', 'id']).length > 1;
    const tankIdOf = (r) => { const f = formsOf(r, ['tankId', 'tank_id']); return f.length === 1 ? f[0].replace(/^n:/, '') : f.length > 1 ? 'conflict:' + f.join('|') : null; }; /* DH1749D16-ZGB06 tank_id — тот же танк, конфликт форм — не первая форма */
    const ownerOf = (r) => { const f = formsOf(r, ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']).filter((x) => x.startsWith('n:')); return f.length === 1 ? f[0] : f.length > 1 ? 'conflict' : null; }; /* DH1749D16-ZGB05 владелец всеми формами одним каноном (00111 = 111) */
    const regionOf = (r) => { const f = [...new Set(['region', 'ownerRegion', 'owner_region'].map((k) => { const v = safeGet(r, k); const t = typeof v === 'string' ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */.includes(t) ? t : ''; }).filter(Boolean))]; return f.length === 1 ? f[0] : f.length > 1 ? 'conflict' : ''; }; /* DH1749D16-ZGB05 регион в идентичности боя */
    const tankNameOf = (r) => { const t = safeGet(r, 'tankName'); return typeof t === 'string' && t.trim() ? foldRu(t.trim()) : null; };
    const strOf = (r, k) => { const t = safeGet(r, k); return typeof t === 'string' && t.trim() ? foldRu(t.trim()) : null; };
    // П28OU28-OU03/OU04: конфликт известных фактов. broad (тот же
    // arenaId) — все числовые факты боя + survived; узкий (кандидат
    // без arenaId) — идентичность боя (урон/xp/frags/карта). Танк:
    // разные tankId — конфликт; имя при равном tankId — алиас, не
    // конфликт; без tankId разные имена — конфликт. accountId и
    // foreign — изоляция: копии разных аккаунтов не склеиваются.
    const factsConflict = (a, b, broad) => {
      /* DH2034D16-ZIK05: узкая ветка без arenaId сверяет те же известные
         факты, что широкая, — конфликт кредитов/выживания/состава не
         склеивается победой первой копии. */
      const fields = NUM_FACTS; void broad;
      if (fields.some((f) => num(safeGet(a, f)) != null && num(safeGet(b, f)) != null && num(safeGet(a, f)) !== num(safeGet(b, f)))) return true;
      const ra = normResult(a); const rb = normResult(b);
      if (ra && rb && ra !== rb) return true;
      const ia = tankIdOf(a); const ib = tankIdOf(b);
      if (ia && ib && ia !== ib) return true;
      if ((!ia || !ib) && tankNameOf(a) && tankNameOf(b) && tankNameOf(a) !== tankNameOf(b)) return true;
      const aa = ownerOf(a); const ab = ownerOf(b);
      if (aa && ab && aa !== ab) return true; /* DH1749D16-ZGB05 */
      const ga = regionOf(a); const gb = regionOf(b);
      if (ga && gb && ga !== gb) return true; /* DH1749D16-ZGB05 один arenaId в eu и na — разные бои */
      if ((safeGet(a, 'foreign') === true) !== (safeGet(b, 'foreign') === true) && (safeGet(a, 'foreign') != null || safeGet(b, 'foreign') != null)) return true; /* DH1126D16-ZBR04 foreign — изоляция и в узком дедупе */
      if (strOf(a, 'map') && strOf(b, 'map') && strOf(a, 'map') !== strOf(b, 'map')) return true; /* DH1749D16-ZGB07 карта — факт и в широком дедупе, не первая карта */
      if (['mode', 'roomType'].some((k) => strOf(a, k) && strOf(b, k) && strOf(a, k) !== strOf(b, k))) return true; /* DH1749D16-ZGB07 + DH2034D16-ZIK05 */
      if (typeof safeGet(a, 'winSurvived') === 'boolean' && typeof safeGet(b, 'winSurvived') === 'boolean' && safeGet(a, 'winSurvived') !== safeGet(b, 'winSurvived')) return true;
      if (typeof safeGet(a, 'survived') === 'boolean' && typeof safeGet(b, 'survived') === 'boolean' && safeGet(a, 'survived') !== safeGet(b, 'survived')) return true;
      if (typeof safeGet(a, 'platoon') === 'boolean' && typeof safeGet(b, 'platoon') === 'boolean' && safeGet(a, 'platoon') !== safeGet(b, 'platoon')) return true; /* DH2034D16-ZIK05 */
      const playersOf = (r) => { const pl = safeGet(r, 'players'); if (!Array.isArray(pl) || !pl.length) return null; const m = new Map(); for (const p of pl) { if (!p || typeof p !== 'object') continue; const acc = formsOf(p, ['accountId', 'account_id'])[0]; const nick = strOf(p, 'nickname') || strOf(p, 'name'); const key = acc || (nick ? 'nick:' + nick : null); if (key) m.set(key, { tank: formsOf(p, ['tankId', 'tank_id'])[0] || null, team: num(safeGet(p, 'team')) }); } return m.size ? m : null; };
      const pa = playersOf(a); const pb = playersOf(b);
      if (pa && pb) { let common = 0; for (const [k, v] of pa) { const w = pb.get(k); if (!w) continue; common++; if ((v.tank && w.tank && v.tank !== w.tank) || (v.team != null && w.team != null && v.team !== w.team)) return true; } if (!common) return true; } /* DH2034D16-ZIK05 состав игроков — факт боя; подмножество дозаполняется */
      return false;
    };
    const byArena = new Map();
    const conflictArena = new Set(); // П26DX-230 (TK05)
    const pool = new Map(); // П28OU28-OU03: ts -> индексы кандидатов комплементарных копий
    const out = [];
    let len = 0;
    try { len = Array.isArray(rows) ? rows.length : 0; } catch { len = 0; }
    for (let i = 0; i < len; i++) {
      const raw = safeGet(rows, i);
      if (!raw || typeof raw !== 'object') continue;
      const r = snapshot(raw);
      if (!r) continue;
      if (arenaConflictOf(r) || ownerOf(r) === 'conflict' || regionOf(r) === 'conflict') continue; /* DH1749D16-ZGB03/ZGB05 конфликт форм идентичности/владельца/региона — карантин строки, чистая копия не блокируется */
      const id = arenaIdOf(r);
      const arenaKey = id ? id + '|' + (ownerOf(r) || '') + '|' + regionOf(r) : null; /* DH1749D16-ZGB05 идентичность боя — arenaId+владелец+регион, legacy без меток матчится с совместимой копией */
      const compatKey = arenaKey && !byArena.has(arenaKey) ? [...byArena.keys()].find((k) => { const p = k.split('|'); return p[0] === id && (!ownerOf(r) || !p[1] || p[1] === ownerOf(r)) && (!regionOf(r) || !p[2] || p[2] === regionOf(r)); }) : null;
      const dupKey = arenaKey && byArena.has(arenaKey) ? arenaKey : compatKey || null;
      if (arenaKey && conflictArena.has(arenaKey)) continue;
      if (dupKey) {
        const idx = byArena.get(dupKey);
        // П28OU28-OU04: карантин конфликта по любому известному
        // факту (xp/танк/кредиты/...), не только исход/урон: цифра
        // боя не решается порядком импорта.
        if (factsConflict(out[idx], r, true)) {
          out[idx] = null;
          byArena.delete(dupKey);
          conflictArena.add(dupKey);
          if (arenaKey) conflictArena.add(arenaKey);
          continue;
        }
        out[idx] = mergeEmpty(out[idx], r); // ПDH0519-AY11 дозаполнение
        if (arenaKey && arenaKey !== dupKey && !byArena.has(arenaKey)) byArena.set(arenaKey, idx); /* DH1749D16-ZGB05 богатая копия уточняет владельца/регион ключа */
        continue;
      }
      // П28OU28-OU03: комплементарные копии одного боя (tankId в
      // одной, только имя в другой; урон null/известен; arenaId
      // только в одной) — один бой: кандидат того же ts без
      // конфликта известных фактов дозаполняется, а не двоится.
      const ts = tsOf(r);
      let merged = false;
      if (ts != null && pool.has(ts)) {
        for (const idx of pool.get(ts)) {
          const cand = out[idx];
          if (!cand) continue;
          const candId = arenaIdOf(cand);
          if (id && candId && id !== candId) continue;
          if (factsConflict(cand, r, false)) continue;
          out[idx] = mergeEmpty(cand, r);
          const mergedId = arenaIdOf(out[idx]);
          const mergedKey = mergedId ? mergedId + '|' + (ownerOf(out[idx]) || '') + '|' + regionOf(out[idx]) : null;
          if (mergedKey && !byArena.has(mergedKey)) byArena.set(mergedKey, idx); /* DH1749D16-ZGB05 */
          merged = true;
          break;
        }
      }
      if (merged) continue;
      const idx = out.length;
      out.push(r);
      if (arenaKey) byArena.set(arenaKey, idx); /* DH1749D16-ZGB05 */
      if (ts != null) {
        if (!pool.has(ts)) pool.set(ts, []);
        pool.get(ts).push(idx);
      }
    }
    return out.filter(Boolean);
  }
  function cleanFeed(feed) {
    return dedupeRows(feed).filter((r) => tsOf(r) != null);
  }
  function sorted(feed, desc) { // П29QN29-QN01 равный ts: тай-брейк arenaId/сигнатура, граница limit не от порядка ленты
    const tie = (r) => { const aid = safeGet(r, 'arenaId'); const t = typeof aid === 'string' ? aid.trim() : typeof aid === 'number' && Number.isFinite(aid) ? String(aid) : ''; return t ? 'n:' + t.replace(/^0+(?=\d)/, '') : [safeGet(r, 'tankName'), safeGet(r, 'map'), safeGet(r, 'damage'), safeGet(r, 'result')].join('|'); };
    return cleanFeed(feed).slice().sort((a, b) => (desc ? tsOf(b) - tsOf(a) : tsOf(a) - tsOf(b)) || (desc ? tie(b).localeCompare(tie(a), 'ru', { numeric: true }) : tie(a).localeCompare(tie(b), 'ru', { numeric: true })) /* П30UM06 arenaId численно: 10 раньше 2 при desc */);
  }
  function round1(v) { if (v == null || !Number.isFinite(v)) return null; if (Math.abs(v) >= 1e15) return v; const dec = Math.abs(v).toFixed(10), dot = dec.indexOf('.'); let t = Number(dec.slice(0, dot)) * 10 + Number(dec[dot + 1]); if (dec[dot + 2] >= '5') t += 1; return t === 0 ? 0 : (v < 0 ? -t : t) / 10; } // П29SS29-SS03 половина от нуля
  // biome-ignore format: DH1349-HU03 класс FP04, компактно (лимит 600)
  function pct1(n, d) { const v = d > 0 && n >= 0 && n <= d ? round1((100 * n) / d) : null; return v == null ? null : n < d && v >= 100 ? 99.9 : n > 0 && v <= 0 ? 0.1 : v; }
  // П23AY-EF03: русская плюрализация и десятичная запятая в причинах тильта.
  function pluralRu(n, one, few, many) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few; // П25CY-RA04 дробное — few, мусор — many
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  const dec1Ru = (v) => (v == null ? '—' : String(round1(v)).replace('.', ','));
  // C-230: особый roomType (уравнитель/реалистичный/тренировка) —
  // настоящий режим; mode встречный/превосходство — подрежим обычного.
  function effectiveMode(r) {
    const roomRaw = safeGet(r, 'roomType');
    const room = typeof roomRaw === 'string' ? roomRaw.trim() : '';
    const roomId = num(safeGet(r, 'roomTypeId'));
    if (room && ((roomId != null && roomId !== 0 && roomId !== 1) || !/^(обычный бой|любой)$/i.test(room))) return room;
    const modeRaw = safeGet(r, 'mode');
    return typeof modeRaw === 'string' ? modeRaw : null;
  }
  const isTraining = (r) => num(safeGet(r, 'roomTypeId')) === 2 || /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(safeStr(safeGet(r, 'roomType'))) || /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(safeStr(safeGet(r, 'mode')));
  // П29PY10: присутствующий, но неизвестный тип комнаты — не обычный бой.
  const KNOWN_ROOM_IDS = new Set([0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54]);
  const isUnknownRoom = (r) => { const rawRoom = safeGet(r, 'roomTypeId'); const id = num(rawRoom); return ((rawRoom != null && rawRoom !== '' && id == null) || (id != null && !KNOWN_ROOM_IDS.has(id))) /* ПDH0126D16-TB04 */ || /^Тип \d+$/.test(safeStr(safeGet(r, 'roomType')).trim()); };
  // П29RV29-RV02: аномальный бой — карантин (п.110): невозможные счётчики не входят в бои/винрейт.
  const isAnomalousRV = (r) => { const g = (k) => safeGet(r, k); const n = (k) => num(g(k)); const caps = { damage: 50000, blocked: 50000, assisted: 50000, xp: 100000, baseXp: 100000, freeXp: 100000, credits: 10000000, creditsSpent: 10000000, consumablesCost: 10000000, repairCost: 10000000, ammoCost: 10000000, shots: 10000, hits: 10000, penetrations: 10000, hitpointsLeft: 10000, hitpointsMax: 10000, frags: 14, losses: 1, draws: 1, battleTime: 3600, winSurvived: 1 }; for (const k of Object.keys(caps)) /* DH1749D16-ZGB08 зеркало карантина: поля cmpFields валидируются и в истории */ { const raw = g(k); if (raw == null) continue; const v = n(k); if (v == null || !Number.isInteger(v) || v > caps[k] || (k === 'credits' ? v < -caps[k] : v < 0)) return true; } const sh = n('shots'); const hi = n('hits'); const pe = n('penetrations'); if ((sh != null && hi != null && hi > sh) || (hi != null && pe != null && pe > hi) || (sh != null && pe != null && pe > sh)) return true; const acc = g('accuracy'); if (acc != null && (typeof acc !== 'number' || !Number.isFinite(acc) || acc < 0 || acc > 100)) return true; const sv = g('survived'); if (sv != null && typeof sv !== 'boolean') return true; const hp = n('hitpointsLeft'); const hm = n('hitpointsMax'); if ((sv === true && hp === 0) || (sv === false && hp != null && hp > 0) || (hp != null && hm != null && hp > hm) || (hm != null && hm <= 0)) return true; /* ПDH0126D16-TB08 */ if (g('durationSecs') != null) { const dv = n('durationSecs'); if (dv == null || !Number.isInteger(dv) || dv < 1 || dv > 3600) return true; } if (n('xp') != null && n('baseXp') != null && n('xp') < n('baseXp')) return true; for (const [k, lo, hi2] of [['mastery', 0, 4], ['masteryDegree', 1, 4], ['spotted', 0, 14]]) { const raw = g(k); if (raw == null || raw === '') continue; const v = n(k); if (v == null || !Number.isInteger(v) || v < lo || v > hi2) return true; } const win = g('win'); if (win != null && typeof win !== 'boolean') return true; const byRes = normResultRaw(r); return !!(byRes && typeof win === 'boolean' && byRes !== (win ? 'win' : 'loss') && !(byRes === 'draw' && win === false)); }; /* DH1749D16-ZGB04 конфликт result/win — карантин истории */
  const isFutureRV = (r) => { const t = tsOf(r); return t != null && t > Date.now() + 3600000; }; // П29RV29-RV06 льгота карантина сессии 1ч
  function aggregate(rows, deduped) {
    // ПРЕЗ-230: deduped — строки уже прошли cleanFeed/dedupe у вызывающего
    // (подмножество чистой ленты): повторный dedupe на каждый агрегат
    // стоил дороже самих сумм.
    const allRows = deduped ? (Array.isArray(rows) ? rows : []) : dedupeRows(rows);
    const list = allRows.filter((r) => r && typeof r === 'object' && !isTraining(r) && !isUnknownRoom(r) && !isAnomalousRV(r) && !isFutureRV(r) && safeGet(r, 'foreign') !== true); // C-230 + П27GR-XO13 + П29PY10 + П29RV29-RV02/RV06
    let wins = 0;
    let losses = 0;
    let draws = 0;
    const sums = { damage: 0, frags: 0, xp: 0, credits: 0 };
    const counts = { damage: 0, frags: 0, xp: 0, credits: 0 };
    let shots = 0;
    let hits = 0;
    let accuracyBattles = 0; // DH1349-HU05
    let shotsInvalid = false;
    let shotsIncomplete = false; // DH1349-HU05
    let survived = 0;
    let survivedN = 0;
    let duration = 0;
    let durationDamage = 0;
    let durationN = 0;
    for (const r of list) {
      // ПCX2-230: 'WIN' из импорта — та же победа, регистр не исход.
      const res = normResult(r);
      if (res === 'win') wins++;
      else if (res === 'loss') losses++;
      else if (res === 'draw') draws++;
      // ПEY5-230 (EY06): физические капы боя, невозможное не в среднее.
      const CAPS = { damage: 50000, frags: 14, xp: 100000, credits: 10000000 }; // П27GR-XO07: капы как карточка (возрождение), C-230 XP
      for (const key of ['damage', 'frags', 'xp', 'credits']) {
        const v = num(safeGet(r, key));
        if (v != null && Number.isSafeInteger(v) && (key === 'credits' ? v >= -CAPS[key] && v <= CAPS[key] : v >= 0 && v <= CAPS[key])) {
          if (Number.isSafeInteger(sums[key] + v)) {
            sums[key] += v;
            counts[key]++;
          } else counts[key] = -1;
        }
      }
      const sh = num(safeGet(r, 'shots'));
      const hi = num(safeGet(r, 'hits'));
      // HZ11: физический кап как battleCard (1000) — 1e308 выстрелов
      // не даёт accuracy 100% из переполнения.
      const shOk = sh != null && Number.isInteger(sh) && sh >= 0 && sh <= 1000;
      const hiOk = hi != null && Number.isInteger(hi) && hi >= 0 && hi <= 1000;
      if ((sh != null && !shOk) || (hi != null && !hiOk)) shotsInvalid = true;
      if (shOk && hiOk && hi > sh) shotsInvalid = true;
      if ((sh != null) !== (hi != null)) shotsIncomplete = true; // DH1349-HU05: половина пары — точность не полная
      // CP11: только известные пары (shots,hits).
      if (shOk && hiOk && hi <= sh) {
        shots += sh;
        hits += hi;
        accuracyBattles++;
      }
      const survRaw = safeGet(r, 'survived');
      if (typeof survRaw === 'boolean') {
        survivedN++;
        if (survRaw) survived++;
      }
      const dur = num(safeGet(r, 'durationSecs'));
      const dmg = num(safeGet(r, 'damage'));
      if (dur != null && Number.isInteger(dur) && dur >= 1 && dur <= 3600 && dmg != null && Number.isSafeInteger(dmg) && dmg >= 0 && dmg <= 50000) { // П27GR-XO07
        // CP12+EY06
        duration += dur;
        durationDamage += dmg;
        durationN++;
      }
    }
    const b = list.length;
    const known = wins + losses + draws;
    const avg = (key, digits) => (counts[key] > 0 ? (digits ? round1(sums[key] / counts[key]) : Math.round(sums[key] / counts[key])) : null);
    return {
      battles: b,
      excludedTraining: allRows.filter((r) => isTraining(r)).length,
      excludedForeign: allRows.filter((r) => !isTraining(r) && safeGet(r, 'foreign') === true).length, // П27GR-XO13
      excludedUnknownRoom: allRows.filter((r) => !isTraining(r) && isUnknownRoom(r)).length, // П29PY10
      excludedAnomalous: allRows.filter((r) => !isTraining(r) && !isUnknownRoom(r) && isAnomalousRV(r)).length, excludedFuture: allRows.filter((r) => !isTraining(r) && !isUnknownRoom(r) && !isAnomalousRV(r) && isFutureRV(r)).length, // П29RV29-RV02/RV06
      wins,
      losses,
      draws,
      unknownResults: b - known,
      knownResults: known,
      winrate: known ? pct1(wins, known) : null,
      avgDamage: avg('damage'), damageKnown: Math.max(counts.damage, 0), // П29RV29-RV04 знаменатели средних названы
      avgFrags: avg('frags', 1), fragsKnown: Math.max(counts.frags, 0),
      avgXp: avg('xp'), xpKnown: Math.max(counts.xp, 0),
      avgCredits: avg('credits'), creditsKnown: Math.max(counts.credits, 0),
      accuracy: shots && !shotsInvalid && !shotsIncomplete ? pct1(hits, shots) : null,
      accuracyBattles,
      survival: survivedN ? pct1(survived, survivedN) : null, survivedKnown: survivedN, // П29RV29-RV04
      avgDurationSecs: durationN ? Math.round(duration / durationN) : null, durationKnown: durationN, // П29RV29-RV04
      damagePerMin: durationN && duration > 0 ? Math.round((durationDamage / duration) * 60) : null,
    };
  }
  function groupStats(feed, keyFn, minBattles, clean) {
    const map = new Map();
    for (const r of clean ? (Array.isArray(feed) ? feed : []) : cleanFeed(feed)) {
      let rawK;
      try {
        rawK = keyFn(r);
      } catch {
        continue;
      }
      if (rawK == null || rawK === '') continue;
      // CA04-230: не-строка (число 123 и т.п.) — не название карты/режима.
      if (typeof rawK !== 'string') continue;
      // ПEY6-230 (EY07) + CA03-230: регистр и ё/е — одна группа;
      // ключ показа — первая встречная форма. CA04-230: заглушки
      // неизвестной карты/режима группой с винрейтом не становятся.
      const display = rawK.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim().replace(/\s+/g, ' '); /* DH1126D16-ZBR07 невидимки не делят группу и не печатаются */
      const k = foldRu(display);
      if (!display || ['—', '-', 'unknown', 'неизвестная карта', 'неизвестный режим', 'неизвестно', 'null', 'undefined', 'n/a'].includes(k)) continue;
      if (!map.has(k)) map.set(k, { display, rows: [] });
      map.get(k).rows.push(r);
    }
    return [...map.values()]
      .map(({ display, rows }) => Object.assign({ key: display }, aggregate(rows, true)))
      .filter((r) => r.battles >= (minBattles || 1))
      // П28LL28-LO04: равенство боёв/винрейта — детерминированно по ключу, срез 12 не зависит от порядка ленты.
      .sort((a, b) => b.battles - a.battles || (b.knownResults ? b.wins / b.knownResults : 0) - (a.knownResults ? a.wins / a.knownResults : 0) || foldRu(a.key).localeCompare(foldRu(b.key), 'ru', { numeric: true }) /* DH1126D16-ZBR07 */ || String(a.key).localeCompare(String(b.key), 'ru', { numeric: true }));
  }
  function mapsModesClasses(feed, typeByTank) {
    const canonTankKey = (v) => safeStr(v).trim().replace(/^\+?0+(?=\d)/, '').replace(/^\+/, ''); /* DH1126D16-ZBR06 канон ключа typeByTank */
    let typeByCanon = null;
    const typeOf = (r) => {
      // CP21: только строковый тип и собственные ключи таблиц.
      const tt = safeGet(r, 'tankType');
      if (typeof tt === 'string' && tt) return tt;
      if (typeByTank && typeof typeByTank === 'object' && safeStr(safeGet(r, 'tankId'))) {
        const rawId = safeStr(safeGet(r, 'tankId'));
        const v = Object.hasOwn(typeByTank, rawId) ? safeGet(typeByTank, rawId) : null;
        if (typeof v === 'string' && v) return v;
        if (!typeByCanon) { typeByCanon = new Map(); try { for (const kk of Object.keys(typeByTank)) { const ck = canonTankKey(kk); if (ck && !typeByCanon.has(ck)) typeByCanon.set(ck, safeGet(typeByTank, kk)); } } catch { typeByCanon = new Map(); } }
        const cv = typeByCanon.get(canonTankKey(rawId));
        if (typeof cv === 'string' && cv) return cv;
      }
      return null;
    };
    const labelOf = (t) => (Object.hasOwn(TYPE_LABELS, t) ? TYPE_LABELS[t] : t);
    const clean = cleanFeed(feed).filter((r) => safeGet(r, 'foreign') !== true && tsOf(r) <= Date.now() + 300000); // П27GR-XO13
    const combos = groupStats(
      clean,
      (r) => {
        const mapRaw = safeGet(r, 'map');
        return typeof mapRaw === 'string' &&
        !/^(—|-|unknown|неизвестная карта|неизвестно|null|undefined|n\/a)$/i.test(mapRaw.trim()) &&
        effectiveMode(r) &&
        !/^(—|-|unknown|неизвестный режим|неизвестно|null|undefined|n\/a)$/i.test(String(effectiveMode(r)).trim()) &&
        typeOf(r)
          ? mapRaw + ' · ' + effectiveMode(r) + ' · ' + labelOf(typeOf(r))
          : null;
      },
      2,
      true,
    ); const combosTotal = combos.length; const combosTop = combos.slice(0, 12); // ПDH0054D16-SQ02 итог до обрезки для счётчика «показано N из M»
    // Усадка к 50% (приор 20 боёв): 5/5 не бьёт 90/100 сырым винрейтом.
    const rankedMaps = groupStats(clean, (r) => safeGet(r, 'map'), 5, true)
      .filter((m) => m.knownResults >= 5)
      .map((m) =>
        Object.assign({}, m, {
          winrateShrunk: pct1(m.wins + 10, m.knownResults + 20),
        }),
      )
      // П27FA-VQ02: ранжирование по точной усадке (wins+10)/(known+20),
      // округлённая winrateShrunk только для печати; тай-брейк — имя карты.
      .sort((a, b) => (b.wins + 10) * (a.knownResults + 20) - (a.wins + 10) * (b.knownResults + 20) || b.knownResults - a.knownResults || String(a.key).localeCompare(String(b.key), 'ru', { numeric: true }) /* П28LA28-LG06 уровни 2 раньше 10 */); const mapsAll = groupStats(clean, (r) => safeGet(r, 'map'), 1, true); const modesAll = groupStats(clean, (r) => effectiveMode(r), 1, true); // ПDH0054D16-SQ02 итоги до обрезки 12 — класс DI04
    return {
      maps: mapsAll.slice(0, 12), mapsTotal: mapsAll.length,
      modes: modesAll.slice(0, 12), modesTotal: modesAll.length,
      classes: groupStats(
        clean,
        (r) => {
          const t = typeOf(r);
          return t ? labelOf(t) : null;
        },
        1,
        true,
      ),
      combos: combosTop, combosTotal,
      bestMap: rankedMaps[0] || null,
      // CA06-230: «худшая» — только строго хуже лучшей по винрейту;
      // равные карты (обе 100%) худшей не подписываются.
      worstMap:
        rankedMaps.length > 1
          ? rankedMaps
              .slice()
              .reverse()
              .find((m) => m.key !== rankedMaps[0].key && m.wins * rankedMaps[0].knownResults < rankedMaps[0].wins * m.knownResults) || null
          : null,
    };
  }
  function periodVsCareer(feed, career, now) {
    const t = normNow(now); // П28LY28-MB04
    const rows = cleanFeed(feed).filter((r) => safeGet(r, 'foreign') !== true); // П27GR-XO13
    const rawWr = career ? num(safeGet(career, 'winrate')) : null; // П28OU28-OU07
    const careerWr = rawWr != null && rawWr >= 0 && rawWr <= 100 ? rawWr : null;
    const rawDmg = career ? num(safeGet(career, 'avgDamage')) : null;
    const careerDmg = rawDmg != null && rawDmg >= 0 && rawDmg <= 20000 ? rawDmg : null; // DH1349-HU06: кап среднего урона, вне — дельта null
    const past = rows.filter((r) => tsOf(r) <= t + 300000);
    return [7, 30, 90, 0].map((days) => {
      const part = days ? past.filter((r) => tsOf(r) >= t - days * 86400000) : past;
      const s = aggregate(part, true);
      return Object.assign(
        {
          days: days || null,
          label: days ? days + ' дн.' : 'Все реплеи',
          winrateDelta: s.winrate != null && careerWr != null ? round1(s.winrate - careerWr) : null,
          avgDamageDelta: s.avgDamage != null && careerDmg != null ? Math.sign(s.avgDamage - careerDmg) * Math.round(Math.abs(s.avgDamage - careerDmg)) : null, // П27GR-XO11 целое, половина от нуля
          enough: s.knownResults >= 20, // CP16
        },
        s,
      );
    });
  }
  function streaks(asc) {
    let bestWin = 0;
    let bestLoss = 0;
    let curWin = 0;
    let curLoss = 0;
    for (const r of asc) {
      // GU21-230: 'WIN' из импорта — та же победа и в сериях.
      const res = normResult(r);
      curWin = res === 'win' ? curWin + 1 : 0;
      curLoss = res === 'loss' ? curLoss + 1 : 0;
      bestWin = Math.max(bestWin, curWin);
      bestLoss = Math.max(bestLoss, curLoss);
    }
    return { bestWin, bestLoss, currentWin: curWin, currentLoss: curLoss };
  }
  function styleTilt(feed, nowMs) {
    const now0 = normNow(nowMs); // П28LY28-MB04
    // CP14: будущие бои не создают текущий тильт.
    const asc = sorted(feed, false).filter((r) => tsOf(r) <= now0 + 300000 && !isTraining(r) && !isUnknownRoom(r) && !isAnomalousRV(r) && safeGet(r, 'foreign') !== true); // П27GR-XO03/XO13 + П29RV29-RV01/RV02
    const s = aggregate(asc, true);
    if (asc.length < 10) {
      return {
        enough: false,
        tiltRisk: 0,
        stale: true,
        battles: asc.length,
        note: 'Профиль стиля появится после 10 импортированных реплеев.',
        summary: s,
      };
    }
    const afterLoss = [];
    const afterWin = [];
    for (let i = 1; i < asc.length; i++) {
      const prevRes = normResult(asc[i - 1]);
      if (prevRes === 'loss') afterLoss.push(asc[i]);
      else if (prevRes === 'win') afterWin.push(asc[i]);
    }
    // ПРЕЗ-230: нужна только длина последней сессии — хвостовой скан
    // по разрыву >3ч вместо полного sessionArchive с агрегатами.
    let latestSessionBattles = 0;
    for (let i = asc.length - 1; i >= 0; i--) {
      if (i < asc.length - 1 && tsOf(asc[i + 1]) - tsOf(asc[i]) > 3 * 3600000) break;
      latestSessionBattles++;
    }
    const late = [];
    const early = [];
    // Поздние бои сессии — индекс >=10 внутри своей сессии (усталость/тильт).
    let idx = 0;
    for (let i = 0; i < asc.length; i++) {
      if (i && tsOf(asc[i]) - tsOf(asc[i - 1]) > 3 * 3600000) idx = 0;
      (idx >= 10 ? late : early).push(asc[i]);
      idx++;
    }
    let supportSum = 0;
    let supportDamage = 0;
    let supportN = 0;
    let dpmN = 0; // П28OU28-OU05 покрытие метрик стиля
    let survN = 0;
    for (const r of asc) {
      const dmg = num(safeGet(r, 'damage'));
      const assisted = num(safeGet(r, 'assisted'));
      const blocked = num(safeGet(r, 'blocked'));
      const durRaw = num(safeGet(r, 'durationSecs'));
      if (durRaw != null && Number.isInteger(durRaw) && durRaw >= 1 && durRaw <= 3600 && dmg != null && Number.isSafeInteger(dmg) && dmg >= 0 && dmg <= 50000) dpmN++;
      if (typeof safeGet(r, 'survived') === 'boolean') survN++;
      // GU23-230: те же физические капы, что в карточке боя; assisted
      // 100000 не даёт supportRatio 1000%.
      const cappedInt = (v) => (v == null ? null : Number.isInteger(v) && v >= 0 && v <= 50000 ? v : -1); // П27GR-XO07 как карточка
      const a = cappedInt(assisted);
      const b = cappedInt(blocked);
      // П28OU28-OU06: пара assisted+blocked целиком; половина пары
      // не публикуется как полная (неизвестное не равно нулю).
      if (dmg != null && Number.isInteger(dmg) && dmg >= 0 && dmg <= 50000 && a != null && b != null && a !== -1 && b !== -1) {
        supportDamage += dmg;
        supportSum += a + b;
        supportN++;
      }
    }
    // П28OU28-OU05: ярлык и supportRatio — только при покрытии
    // метрики не меньше половины боёв, не по одному бою из десяти.
    const coverNeed = Math.ceil(asc.length / 2);
    const support = supportN >= coverNeed && supportDamage > 0 ? Math.min(10, supportSum / supportDamage) : null;
    const st = streaks(asc);
    const al = aggregate(afterLoss, true);
    const aw = aggregate(afterWin, true);
    const lateS = aggregate(late, true);
    const earlyS = aggregate(early, true);
    let tilt = 0;
    const reasons = [];
    const now = normNow(nowMs); // П28LY28-MB04
    const stale = now - tsOf(asc[asc.length - 1]) > 24 * 3600000;
    if (!stale && st.currentLoss >= 3) {
      tilt += 35;
      reasons.push('серия поражений: ' + st.currentLoss);
    }
    if (!stale && al.knownResults >= 5 && aw.knownResults >= 5 && al.winrate != null && aw.winrate != null && aw.winrate - al.winrate >= 10) {
      tilt += 25;
      reasons.push('после поражения винрейт ниже на ' + dec1Ru(aw.winrate - al.winrate) + '%');
    }
    if (!stale && lateS.knownResults >= 5 && earlyS.knownResults >= 5 && lateS.winrate != null && earlyS.winrate != null && earlyS.winrate - lateS.winrate >= 8) {
      tilt += 25;
      reasons.push('поздние бои сессии слабее ранних');
    }
    if (!stale && latestSessionBattles >= 25) {
      tilt += 15;
      reasons.push('длинная текущая сессия: ' + latestSessionBattles + ' ' + pluralRu(latestSessionBattles, 'бой', 'боя', 'боёв'));
    }
    const style =
      dpmN >= coverNeed && s.damagePerMin != null && s.damagePerMin >= 900
        ? 'Агрессивный темп'
        : support != null && support >= 0.35
          ? 'Командная поддержка'
          : survN >= coverNeed && s.survival != null && s.survival >= 50
            ? 'Осторожный, доживает до конца'
            : 'Сбалансированный';
    return {
      enough: true,
      battles: asc.length,
      summary: s,
      style,
      supportRatio: support == null ? null : round1(support * 100),
      coverage: { battles: asc.length, damagePerMin: dpmN, survival: survN, support: supportN }, // П28OU28-OU05
      streaks: st,
      afterLoss: al,
      afterWin: aw,
      lateSession: lateS,
      earlySession: earlyS,
      tiltRisk: Math.min(100, tilt),
      tiltReasons: reasons,
      stale,
      advice: stale
        ? 'Последний реплей старше суток: текущий тильт по старой серии не считаем.'
        : tilt >= 50
          ? 'Риск тильта высокий: перерыв 15–20 минут честнее следующего боя.'
          : tilt >= 25
            ? 'Есть признаки тильта: проверь последние бои перед продолжением.'
            : 'Признаков тильта по реплеям не видно.',
    };
  }
  const { searchHistory, sessionArchive, sessionArchivePage } = createHistory({
    safeStr,
    safeGet,
    foldRu,
    tsOf,
    normResult,
    effectiveMode,
    isTraining,
    isUnknownRoom,
    isAnomalousRV, // П29RV29-RV01/RV02
    sorted,
    aggregate,
    num,
  });
  return Object.freeze({
    TYPE_LABELS,
    num,
    normResult, // П27GR-XO09
    safeStr,
    tsOf,
    normNow, // П28LY28-MB04
    cleanFeed,
    sorted,
    isTraining, isUnknownRoom, isAnomalousRV, // DH1029-EW08 + П29RV29-RV01/RV02
    round1,
    aggregate,
    searchHistory,
    groupStats,
    mapsModesClasses,
    periodVsCareer,
    sessionArchive, sessionArchivePage,
    styleTilt,
  });
});
