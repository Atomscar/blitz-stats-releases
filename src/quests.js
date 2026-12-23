// Blitz Stats — свои достижения/квесты (идея №13). Свои значки за вехи внутри трекера — НЕ знаки классности WG («Мастер» и т.п.), свой стиль и свои названия, чтобы не путать. Всё считается из уже имеющихся данных: карьера, сессия, топ танков. Чистые функции: evaluateQuests(data) -> [{id, title, desc, icon, done, progress, target, unlockedAt}] Хранение прогресса — в store (см. WIRING): {questId: ISO-дата открытия}.

const { normalizeResult } = require('./strict-num230.js'); // Ф38-A дедуп словаря исхода
// LA30-230: бросающий хук диагностики не роняет evaluateQuests.
function noteSwallowed(e) {
  try {
    globalThis.__blitzNoteSwallowed?.(e);
  } catch (_e) {
    return undefined; // хук не роняет вызывающего
  }
  return undefined;
}
function safeGet(o, k) {
  try {
    return o && typeof o === 'object' ? o[k] : undefined;
  } catch (e) {
    noteSwallowed(e);
    return undefined;
  }
}
// П29TL29-TL06: один канон ID аккаунта на квесты и ленту сессии:
// +123, 123.0, ведущие нули и 0x-форма — один владелец; мусор fail-closed.
// П29TL29-TL05: канон ID танка — первая валидная форма tankId/tank_id/id.
function canonAccountIdQ(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
  if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
    const n = BigInt(t.replace(/^[+]/, ''));
    return n > 0n ? n.toString() : null;
  }
  if (/^[+]?\d+$/.test(t)) {
    const n = BigInt(t.replace(/^[+]/, ''));
    return n > 0n ? n.toString() : null;
  }
  if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
    const n = Number(t);
    return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
  }
  return null;
}
function canonTankIdQ(t) {
  if (!t || typeof t !== 'object') return null;
  const ids = new Set();
  for (const k of ['tankId', 'tank_id', 'id']) {
    const id = canonAccountIdQ(safeGet(t, k));
    if (id != null) ids.add(id);
  }
  return ids.size === 1
    ? [...ids][0]
    : null; /* DH1429D16-ZEE05 конфликт форм id танка — карантин, не первая форма */
}
function ownerIdsQ(d) {
  const c = safeGet(d, 'career') || {};
  const ids = new Set();
  for (const v of [
    safeGet(d, 'accountId'),
    safeGet(d, 'account_id'),
    safeGet(d, 'ownerAccountId'),
    safeGet(d, 'owner_account_id'),
    safeGet(c, 'accountId'),
    safeGet(c, 'account_id'),
    safeGet(c, 'ownerAccountId'),
    safeGet(c, 'owner_account_id'),
  ]) {
    const id = canonAccountIdQ(v);
    if (id != null) ids.add(id);
  }
  return ids;
} /* DH1429D16-ZEE06 все формы владельца данных и карьеры */
// Индексы массива без сканирования sparse-дыр; бросающий геттер индекса пропускается вызывающим (HQ23), валидные элементы не теряются.
function arrayIndices(list) {
  try {
    return Object.keys(list).filter((k) => /^(0|[1-9]\d*)$/.test(k) && +k < 4294967295);
  } catch (e) {
    noteSwallowed(e);
    return [];
  }
}
function num(v, cap) {
  // ПСР229: строгий целый счётчик >= 0; строка/bool/дробь — 0 прогресса. LA31-230: физический кап карьеры (бои/победы ≤1e6), не 9e15 прогресса.
  const max = cap == null ? 1000000 : cap;
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : 0;
}
// >100 — невозможное, не кламп-в-открытие.
const pct = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);
// HQ23: бросающий геттер win/result — отсутствующее поле, не throw.
function outcomeParts(b) {
  if (!b || typeof b !== 'object') return null;
  const win = safeGet(b, 'win');
  const result = safeGet(b, 'result');
  const winStr = typeof win === 'string' ? win.trim().toLowerCase() : null;
  // JB12-230: словарь bool как celebrate (yes/on/да/вкл и no/off/нет).
  const w =
    win === true || win === 1 || ['1', 'true', 'yes', 'on', 'да', 'вкл'].includes(winStr)
      ? true
      : win === false || win === 0 || ['0', 'false', 'no', 'off', 'нет'].includes(winStr)
        ? false
        : null;
  const r = typeof result === 'string' ? result.trim().toLowerCase() : null;
  const res =
    normalizeResult(r) === 'win' /* DH0026D17-ZKY02 словарь исхода ядра */
      ? true
      : normalizeResult(r) === 'loss' /* DH0026D17-ZKY02 */
        ? false
        : null;
  return { w: w, r: r, res: res };
}
function battleOutcome(b) {
  const p = outcomeParts(b);
  if (!p) return null;
  if (p.w != null && p.res != null && p.w !== p.res) return null; // FV21 конфликт
  if (normalizeResult(p.r) === 'draw' && p.w === true)
    return null; /* DH0026D17-ZKY02 */ /* DH1749D16-ZGB02 ничья с win:false согласована, как outcomeOf карантина */
  if (normalizeResult(p.r) === 'draw') return 'draw'; /* DH0026D17-ZKY02 */
  return p.w != null ? p.w : p.res;
}
// JN16-230: конфликт win/result — карантин боя целиком.
function battleConflict(b) {
  const p = outcomeParts(b);
  return (
    !!p &&
    ((p.w != null && p.res != null && p.w !== p.res) ||
      (normalizeResult(p.r) === 'draw' && p.w === true)) /* DH0026D17-ZKY02 */ /* DH1749D16-ZGB02 */
  );
}
function sessionList(d) {
  const rawList = safeGet(d, 'sessionBattles');
  const list = Array.isArray(rawList) ? rawList : [];
  // Валидный бой сессии: объект с исходом или валидным уроном; null/мусор марафон не открывает. ПАГ1-230: один и тот же бой (arenaId, иначе метка at/ts), продублированный импортом, считается один раз.
  const seen = new Map();
  const seenBaseFirst = new Map(); // П26DM-230 SE05: первый бой по базовому id для legacy-совпадения
  const out = [];
  // П26DM-230 SE05: владелец ленты известен — чужие бои квестам не считаются; legacy без accountId — свои.
  const ownerRaw =
    safeGet(d, 'accountId') ??
    safeGet(d, 'account_id') ??
    safeGet(d, 'ownerAccountId') ??
    safeGet(d, 'owner_account_id') ??
    safeGet(safeGet(d, 'career') || {}, 'accountId') ??
    safeGet(safeGet(d, 'career') || {}, 'account_id') ??
    safeGet(safeGet(d, 'career') || {}, 'ownerAccountId') ??
    safeGet(safeGet(d, 'career') || {}, 'owner_account_id');
  const ownerConflictQ = ownerIdsQ(d).size > 1; /* DH1429D16-ZEE06 */
  let prevIdx = -1;
  let excludedNonNormalQ = 0; /* DH1749D16-ZGB01 исключённые тренировка/неизвестная комната — известный ноль обычных боёв, не «—» */
  const marker = () => ({ win: null, result: null, damage: null, frags: null, unknown: true });
  // DF06/DM08-230: 0/'0'/'' — placeholder; ключ канонизируется ('007'/7). HQ27: unsafe-число arenaId (>2^53) округляется в чужой id — не идентичность.
  const canon = (v) => {
    if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
    if (typeof v === 'bigint') return v > 0n ? v.toString() : null; // LA28-230
    if (typeof v !== 'string') return null;
    const t = v.trim();
    if (!t || t === '0') return null;
    // LA28-230: длинный ID хэшируется в идентичность, а не теряет её.
    if (t.length > 128) {
      let h = 2166136261;
      for (let i = 0; i < t.length; i++) {
        h ^= t.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return 'h' + t.length + ':' + (h >>> 0).toString(16);
    }
    // JN26-230: placeholder не идентичность и не блокирует fallback.
    if (/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null;
    // JN08-230: '1e3'/'1000.0' — тот же бой, что 1000.
    if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
      if (/[eE.]/.test(t) && t.replace(/\D/g, '').length > 15) return null;
      const n = +t; // ФB-2б: t regex-валидирован выше
      if (Number.isSafeInteger(n)) return n > 0 ? String(n) : null;
      if (/[eE.]/.test(t)) return null;
    }
    if (/^[+-]?\d+$/.test(t)) {
      try {
        const n = BigInt(t);
        return n <= 0n ? null : n.toString();
      } catch (e) {
        noteSwallowed(e);
        return null;
      }
    }
    return t;
  };
  // FV20: один момент в ISO / epoch-sec / epoch-ms — один ключ.
  const canonTime = (v) => {
    let t = null;
    if (v instanceof Date) t = v.getTime();
    else if (typeof v === 'bigint') t = Number(v);
    else if (typeof v === 'number' && Number.isFinite(v) && v > 0) t = v;
    else if (typeof v === 'string' && /^\d+$/.test(v.trim())) t = +v.trim();
    else if (typeof v === 'string' && v.trim()) {
      const str = v.trim();
      // B23-230: идентичность боя — только строгий ISO целиком: словесная 'Feb 31 2026' Date.parse перекатывал в 3 марта и схлопывал два разных боя в один по дате.
      const dm =
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
          str,
        );
      // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
      if (!dm) { const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(str); if (!p) return null; const c = new Date(Date.UTC(2000, +p[2] - 1, +p[3])); c.setUTCFullYear(+p[1]); const t = Date.parse(str); return c.getUTCFullYear() === +p[1] && c.getUTCMonth() === +p[2] - 1 && c.getUTCDate() === +p[3] && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 300000 ? null : 'bad'; } // ПDH1714D15-NJ03 biome-ignore format: компактно
      {
        const probe = new Date(Date.UTC(2000, +dm[2] - 1, +dm[3]));
        probe.setUTCFullYear(+dm[1]);
        const calOk =
          probe.getUTCFullYear() === +dm[1] &&
          probe.getUTCMonth() === +dm[2] - 1 &&
          probe.getUTCDate() === +dm[3];
        const timeOk =
          dm[4] == null || (+dm[4] <= 23 && +dm[5] <= 59 && (dm[6] == null || +dm[6] <= 59));
        const offFA = dm[7] && dm[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(dm[7]) : null; // П27FA-VQ04
        if (
          !calOk ||
          !timeOk ||
          (offFA && (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (dm[7][0] === '+' ? 840 : 720)))
        )
          return 'bad'; // ПDH1714D15-NJ03 невозможный момент боя
      }
      const parsed = Date.parse(str);
      if (dm[4] == null) {
        const nd = new Date(Date.now());
        const lt =
          nd.getFullYear() +
          '-' +
          String(nd.getMonth() + 1).padStart(2, '0') +
          '-' +
          String(nd.getDate()).padStart(2, '0');
        if (str > lt || +dm[1] < 2014) return 'bad'; // ПDH0626D16-XD04 дата-день боя по местному календарю
        return String(parsed);
      }
      t = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    if (t == null || !Number.isFinite(t) || t <= 0) return null;
    // LA28-230: sec/ms/µs/ns — один момент; LA29-230: время до 2014 — placeholder эпохи, не идентичность боя.
    let ms = t < 100000000000 ? t * 1000 : t;
    if (ms > 1e17) ms = t / 1000000;
    else if (ms > 1e14) ms = t / 1000;
    ms = Math.round(ms);
    // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
    return ms >= Date.UTC(2014, 0, 1) && ms <= Date.now() + 300000 ? String(ms) : ms >= Date.UTC(2000, 0, 1) ? 'bad' : null; // ПDH1714D15-NJ03 окно как marks
  };
  // П28LD28-LD03: заданный, но битый владелец (placeholder/мусорный ID/неизвестный регион) закрывает ленту целиком, как сводка сессии; legacy без владельца и региона — свои бои.
  // biome-ignore format: компактно, модуль не раздуваем
  const canonAccQ = (v) => { if (typeof v === 'string' && /^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(v.trim())) { const n = BigInt(v.trim().replace(/^[+-]/, '')); return v.trim()[0] !== '-' && n > 0n ? n.toString() : null; } const k = canon(v); return k != null && /^\d+$/.test(k) ? k : null; };
  // biome-ignore format: компактно, модуль не раздуваем
  const canonRegionQ = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : ''; };
  const givenQ = (v) => v != null && !(typeof v === 'string' && v.trim() === '');
  const ownerRegionRawQ =
    safeGet(d, 'region') ??
    safeGet(d, 'ownerRegion') ??
    safeGet(d, 'owner_region') ??
    safeGet(safeGet(d, 'career') || {}, 'region') ??
    safeGet(safeGet(d, 'career') || {}, 'ownerRegion') ??
    safeGet(safeGet(d, 'career') || {}, 'owner_region');
  const ownerKeyQ = canonAccQ(ownerRaw);
  const ownerRegionQ = canonRegionQ(ownerRegionRawQ);
  if (
    ownerConflictQ ||
    (givenQ(ownerRaw) && !ownerKeyQ) ||
    (givenQ(ownerRegionRawQ) && !ownerRegionQ)
  )
    return out; /* DH1429D16-ZEE06 конфликт владельца — лента не своя */
  const ambLegacyQ =
    !!ownerKeyQ &&
    arrayIndices(list).some((i) => {
      try {
        const r = list[i];
        return (
          r &&
          typeof r === 'object' &&
          ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].some((k) =>
            givenQ(safeGet(r, k)),
          ) &&
          (new Set(
            ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
              .map((k) => canonAccQ(safeGet(r, k)))
              .filter(Boolean),
          ).size !== 1 ||
            canonAccQ(
              safeGet(r, 'accountId') ??
                safeGet(r, 'account_id') ??
                safeGet(r, 'ownerAccountId') ??
                safeGet(r, 'owner_account_id'),
            ) !== ownerKeyQ)
        );
      } catch {
        return false;
      }
    }); // П28MC28-MF02 legacy при чужом аккаунте ленты неоднозначен, как сводка
  for (const idx of arrayIndices(list)) {
    // LA25-230: дыра/мусор/конфликт ломают серию, а не пропускаются молча.
    const idxNum = +idx;
    if (prevIdx >= 0 && idxNum > prevIdx + 1) out.push(marker());
    prevIdx = idxNum;
    let raw;
    try {
      raw = list[idx]; // HQ23: бросающий геттер индекса — маркер, не аборт
    } catch (e) {
      noteSwallowed(e);
      out.push(marker());
      continue;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      out.push(marker());
      continue;
    }
    const b = {};
    for (const f of [
      'win',
      'result',
      'damage',
      'frags',
      'arenaId',
      'arena_id' /* DH1749D16-ZGB03 все формы идентичности боя */,
      'recordId',
      'id',
      'roomTypeId' /* DH1749D16-ZGB01 тренировка/неизвестная комната */,
      'roomType',
      'mode',
      'at',
      'ts',
      'accountId',
      'account_id' /* DH1429D16-ZEE06 */,
      'ownerAccountId',
      'owner_account_id',
      'region',
      'ownerRegion',
      'owner_region',
    ]) // П26DM-230 SE05+SF0146-SF04
      b[f] = safeGet(raw, f);
    const damageValid =
      typeof b.damage === 'number' &&
      Number.isInteger(b.damage) &&
      b.damage >= 0 &&
      b.damage <= 50000; // П28LD28-LD02 кап боя 50000
    const fragsValid =
      typeof b.frags === 'number' && Number.isInteger(b.frags) && b.frags >= 0 && b.frags <= 14;
    // П26DM-230 SE05 + П28LD28-LD03: чужая или битая метка аккаунта при известном владельце — не бой квестов владельца (legacy без метки — свой).
    const accKeysQ = [b.accountId, b.account_id, b.ownerAccountId, b.owner_account_id]
      .map(canonAccQ)
      .filter(Boolean);
    const accConflictQ = new Set(accKeysQ).size > 1;
    const accKey = accConflictQ ? 'conflict' : accKeysQ[0] || null; /* DH1429D16-ZEE06 */
    if (accConflictQ) continue;
    if (
      ownerKeyQ &&
      [b.accountId, b.account_id, b.ownerAccountId, b.owner_account_id].some(givenQ) &&
      accKey !== ownerKeyQ
    )
      continue;
    if (
      ambLegacyQ &&
      ![b.accountId, b.account_id, b.ownerAccountId, b.owner_account_id].some(givenQ)
    ) {
      out.push(marker());
      continue;
    } // П28MC28-MF02 не чужой бой текущему владельцу: «—»
    // П26DM-230 SF0146-SF04: регион в идентичности боя квестов (com в na); неизвестная метка региона при известном регионе владельца — чужая область.
    const rowRegionsQ = [b.region, b.ownerRegion, b.owner_region].filter(givenQ);
    const accRegionQ = canonRegionQ(rowRegionsQ[0]);
    if (rowRegionsQ.some((v) => canonRegionQ(v) !== accRegionQ)) continue;
    if (ownerRegionQ && rowRegionsQ.length && accRegionQ !== ownerRegionQ) continue;
    const roomNumQ =
      typeof b.roomTypeId === 'number' && Number.isFinite(b.roomTypeId)
        ? b.roomTypeId
        : typeof b.roomTypeId === 'string' &&
            /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(b.roomTypeId.trim())
          ? Number(b.roomTypeId.trim())
          : null;
    const trainReQ =
      /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i;
    if (
      roomNumQ === 2 ||
      (typeof b.roomType === 'string' && trainReQ.test(b.roomType)) ||
      (typeof b.mode === 'string' && trainReQ.test(b.mode))
    ) {
      excludedNonNormalQ++;
      continue;
    } /* DH1749D16-ZGB01 тренировка — не бой квестов, как сводка/история */
    if (
      (b.roomTypeId != null &&
        b.roomTypeId !== '' &&
        (roomNumQ == null || ![0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54].includes(roomNumQ))) ||
      (typeof b.roomType === 'string' && /^Тип \d+$/.test(b.roomType.trim()))
    ) {
      excludedNonNormalQ++;
      continue;
    } /* DH1749D16-ZGB01 неизвестная комната — не обычный бой */
    const arenaFormsQ = [b.arenaId, b.arena_id, b.recordId, b.id].map(canon).filter(Boolean);
    const arenaConflictQ =
      new Set(arenaFormsQ).size >
      1; /* DH1749D16-ZGB03 конфликт форм идентичности — карантин, не первая форма */
    const arena = arenaConflictQ ? null : arenaFormsQ[0] || null;
    const atKey = canonTime(b.at);
    const tsKey = canonTime(b.ts); // ПDH1714D15-NJ03 оба момента проверяются
    // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
    const baseId = arena ? 'a:' + arena : atKey && atKey !== 'bad' ? 'at:' + atKey : tsKey && tsKey !== 'bad' ? 'ts:' + tsKey : null;
    // П26DM-230 SE05: идентичность боя — arenaId+accountId, как session-core MQ01; legacy без аккаунта матчится с любой известной.
    const id = baseId ? baseId + '|' + (accKey || '') + '|' + accRegionQ : null; // П26DM-230 SF0146-SF04
    const legacyId = baseId ? baseId + '||' : null;
    const dupId =
      id != null && seen.has(id)
        ? id
        : baseId && seen.has(legacyId)
          ? legacyId
          : baseId && !accKey && !accRegionQ && seenBaseFirst.has(baseId)
            ? seenBaseFirst.get(baseId)
            : null; // П26DM-230 SF0146-SF04 legacy без владельца матчится, чужой регион — нет
    // HQ28/JN16/LA25-230: конфликт/unknown — маркер с идентичностью: серия через него не считается, дубль бой не воскрешает.
    // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
    if (atKey === 'bad' || tsKey === 'bad' || arenaConflictQ || battleConflict(b) || !(battleOutcome(b) != null || damageValid || fragsValid)) { /* DH1749D16-ZGB03 */ // ПDH1714D15-NJ03 карантин времени
      if (dupId != null) continue;
      const m = marker();
      if (id != null) {
        seen.set(id, m);
        if (!seenBaseFirst.has(baseId)) seenBaseFirst.set(baseId, id);
      }
      out.push(m);
      continue;
    }
    if (dupId != null) {
      // LA27-230: богатый дубль сливается в первый; конфликт исхода — карантин боя целиком.
      const prev = seen.get(dupId); // П26DM-230 SE05
      if (prev.unknown) continue;
      const prevOut = battleOutcome(prev);
      const newOut = battleOutcome(b);
      if (prevOut != null && newOut != null && prevOut !== newOut) {
        Object.assign(prev, marker());
        continue;
      }
      if (prevOut == null && newOut != null) {
        prev.win = b.win;
        prev.result = b.result;
      }
      // MAXR2-X08: противоречивый дубль (урон/фраги) — карантин боя, а не максимум из двух несовместимых записей.
      for (const f of ['damage', 'frags']) {
        const capF = f === 'damage' ? 50000 : 14;
        const pv = pickNum(capF, prev[f]);
        const nv = pickNum(capF, b[f]);
        if (pv != null && nv != null && pv !== nv && pv !== 0 && nv !== 0) {
          Object.assign(prev, marker());
          break;
        }
        // ФB-2б: 0 — placeholder (как pickNum CI10), богатый дубль LA27 побеждает.
        if (nv != null && (pv == null || pv === 0)) prev[f] = nv;
      }
      continue;
    }
    if (id != null) {
      seen.set(id, b);
      if (!seenBaseFirst.has(baseId)) seenBaseFirst.set(baseId, id);
    }
    out.push(b);
  }
  out.excludedNonNormalQ = excludedNonNormalQ; /* DH1749D16-ZGB01 */
  return out;
}
// ПАГ1-230: первое ВАЛИДНОЕ значение из альтернатив поля. Битый totalBattles:'50000' не касует живой regularBattles:50000, битый recordDamage не касует max_damage. cap — физический предел рекорда за бой (урон <=50000 П28LD28-LD02, фраги <=7 в бою 7x7): невозможное — не рекорд.
function pickNum(cap, ...vals) {
  // CI10: 0 — placeholder, а не значение: не блокирует живую альтернативу (totalBattles:0 при regularBattles:50000).
  let sawZero = false;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && (cap == null || v <= cap)) {
      if (v > 0) return v;
      sawZero = true;
    }
  }
  return sawZero ? 0 : null;
}

// JN15-230: рекорд — максимум валидных альтернатив: recordDamage=100 не блокирует max_damage=9000 (и наоборот).
function pickMax(cap, ...values) {
  let best = null;
  for (const value of values) {
    const v = pickNum(cap, value);
    if (v != null && (best == null || v > best)) best = v;
  }
  return best;
}

function careerAll(data) {
  const c = safeGet(data, 'career') || {};
  const allRaw = safeGet(c, 'all');
  // JB04-230: all:'junk'/[] не блокирует внешние поля; plain-object all — основной.
  const rawA = allRaw && typeof allRaw === 'object' && !Array.isArray(allRaw) ? allRaw : c;
  // Снимок полей один раз: геттеры карьеры не дают разных цифр в одном расчёте.
  const a = {};
  const careerFields =
    'totalBattles regularBattles battles survived_battles survival hits shots hitRate wins ' +
    'recordDamage max_damage recordFrags max_frags lastBattleTime';
  for (const f of careerFields.split(' '))
    a[f] = safeGet(rawA, f) ?? (rawA === c ? undefined : safeGet(c, f)); // JB04 fallback снаружи
  // 2.2.7: buildCareer НЕ даёт полей `battles` / `max_damage` / `max_frags` / `survived_battles` / `shots` / `hits` — у карьеры есть totalBattles, recordDamage / recordFrags, survival и hitRate (уже в процентах). Нормализуем здесь, чтобы прогресс квестов считался из карьерного итога, а не из несуществующих полей (иначе все квесты на бои — 0). FV17: total < regular — противоречие: итог не меньше обычных боёв, прогресс считается от regular, а не от битого total.
  const totalRaw = pickNum(1000000, a.totalBattles); // LA31-230
  const regularForTotal = pickNum(1000000, a.regularBattles);
  const battles =
    (totalRaw != null && regularForTotal != null && totalRaw < regularForTotal
      ? regularForTotal
      : pickNum(1000000, a.totalBattles, a.regularBattles, a.battles)) || 0;
  // DM09-230: regularBattles:0 при total>0 — placeholder «неизвестно», а не ноль обычных боёв, блокирующий wins/survival/accuracy.
  const regularRaw = pickNum(1000000, a.regularBattles);
  const regularBattles = regularRaw === 0 && battles > 0 ? null : regularRaw;
  // ПEP1-230 (EP02): счётчики в диапазоне точнее готового процента.
  const strictCounter = (v) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
  const survivedCounter = strictCounter(a.survived_battles);
  const survivalDenom = regularBattles != null ? regularBattles : battles;
  const battlesKnownNJ = pickNum(1000000, a.totalBattles, a.regularBattles, a.battles) != null; // ПDH1714D15-NJ04/NJ05
  const hitsCounter = strictCounter(a.hits);
  const shotsCounter = strictCounter(a.shots);
  // LA26-230: присутствующий битый/противоречащий счётчик (строка, отрицательный, > знаменателя regular) отменяет готовый процент.
  // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
  const regularPlaceholder = regularRaw === 0 && battles > 0;
  const survivalBad =
    (regularPlaceholder && a.survived_battles != null) ||
    (a.survived_battles != null && (survivedCounter == null || survivedCounter > survivalDenom)) ||
    (survivalDenom === 0 &&
      (regularBattles === 0 || (regularBattles == null && battlesKnownNJ)) &&
      (a.survival != null || a.survived_battles != null)); // ПDH1714D15-NJ04 знаменатель 0
  const hitBad =
    shotsCounter === 0 || // ПDH1714D15-NJ04 0 выстрелов — точность неизвестна
    (a.hits != null && hitsCounter == null) ||
    (a.shots != null && shotsCounter == null) ||
    (hitsCounter != null && shotsCounter != null && hitsCounter > shotsCounter) ||
    // MAXR2-X09: выстрелов не бывает >200 на бой.
    (shotsCounter != null && survivalDenom > 0 && shotsCounter > 200 * survivalDenom);
  const survived =
    survivedCounter != null && survivedCounter <= survivalDenom
      ? survivedCounter
      : a.survived_battles == null && pct(a.survival) != null
        ? Math.round((survivalDenom * pct(a.survival)) / 100)
        : 0;
  const survivalPctWA =
    !regularPlaceholder &&
    survivedCounter != null &&
    survivalDenom > 0 &&
    survivedCounter <= survivalDenom
      ? (100 * survivedCounter) / survivalDenom
      : survivalBad
        ? null
        : a.survival != null && battlesKnownNJ && battles > 0 /* П28NS28-NS08 */
          ? pct(a.survival)
          : null;
  const hitRatePctWA =
    hitsCounter != null &&
    shotsCounter != null &&
    shotsCounter > 0 &&
    hitsCounter <= shotsCounter &&
    !hitBad
      ? (100 * hitsCounter) / shotsCounter
      : hitBad
        ? null
        : a.hitRate != null && (shotsCounter > 0 || (battlesKnownNJ && battles > 0))
          ? pct(a.hitRate)
          : null;
  // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
  const maxDamageZL = battlesKnownNJ && battles > 0 ? pickMax(50000, a.recordDamage, a.max_damage) || 0 : 0; // ПDH1714D15-NJ05 + П28OJ28 OJ02: рекорд карьеры без доказанных боёв не открывает квест
  // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
  const maxFragsZL = battlesKnownNJ && battles > 0 ? pickMax(14, a.recordFrags, a.max_frags) || 0 : 0; // П28OJ28 OJ02 тот же класс для фрагов
  return {
    battles: battles,
    // JN14-230: известный 0 боёв карьеры — факт, а не отсутствие данных.
    battlesKnown: battlesKnownNJ,
    regularBattles: regularBattles,
    wins: num(a.wins),
    // П27FI-WA01: известность по полям, не по боям: отсутствующие победы/выживаемость/точность — не наблюдавшийся ноль.
    winsKnown:
      typeof a.wins === 'number' &&
      Number.isSafeInteger(a.wins) &&
      a.wins >= 0 &&
      a.wins <= 1000000,
    survivalKnown: survivalPctWA != null,
    accuracyKnown: hitRatePctWA != null,
    max_damage: maxDamageZL,
    max_frags: maxFragsZL, // HQ26: режимы шире 7x7
    // ПDH1129D15-ZL01: рекорд 0 — placeholder «неизвестно», не факт.
    maxDamageKnown: maxDamageZL > 0,
    maxFragsKnown: maxFragsZL > 0,
    survived_battles: survived,
    shots: num(a.shots, 100000000), // LA31-230: выстрелы капится от боёв
    hits: num(a.hits, 100000000),
    // DM11-230: готовый процент не побеждает противоречащие счётчики (survived>battles, hits>shots) — процент честно неизвестен.
    survivalPct: survivalPctWA,
    hitRatePct: hitRatePctWA,
    lastBattleTime: a.lastBattleTime,
  };
}

function winStreak(battles) {
  let best = 0;
  let cur = 0;
  const rawList = Array.isArray(battles) ? battles : [];
  const entries = [];
  for (const idx of arrayIndices(rawList)) {
    let b;
    try {
      b = rawList[idx];
    } catch (e) {
      noteSwallowed(e);
      entries.push({ b: null, t: null, tie: '' });
      continue;
    }
    // П28ME28 ME09 (остаток KT02): серия по хронологии at/ts, когда метки есть у всех боёв; смешанные метки порядок не переставляют.
    let t = null;
    for (const k of ['at', 'ts']) {
      const v = safeGet(b, k);
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) t = v < 100000000000 ? v * 1000 : v;
      else if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
        const n = Number(v.trim());
        t = n > 0 ? (n < 100000000000 ? n * 1000 : n) : null;
      } else if (
        typeof v === 'string' &&
        /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2}))?$/.test(
          v.trim(),
        )
      ) {
        // ПDH0054D16-SP03: реальный календарь и смещение -12..+14 —
        // 31 февраля не уезжает Date.parse в март и не меняет серию.
        const dm =
          /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2}))?$/.exec(
            v.trim(),
          );
        const probe = dm ? new Date(Date.UTC(2000, +dm[2] - 1, +dm[3])) : null;
        if (probe) probe.setUTCFullYear(+dm[1]);
        const off =
          dm?.[7] && dm[7] !== 'Z' && dm[7] !== 'z' ? /^[+-](\d{2}):?(\d{2})$/.exec(dm[7]) : null;
        const strictOk =
          dm &&
          probe.getUTCFullYear() === +dm[1] &&
          probe.getUTCMonth() === +dm[2] - 1 &&
          probe.getUTCDate() === +dm[3] &&
          !(dm[4] != null && (+dm[4] > 23 || +dm[5] > 59 || (dm[6] != null && +dm[6] > 59))) &&
          !(off && (+off[2] > 59 || +off[1] * 60 + +off[2] > (dm[7][0] === '+' ? 840 : 720)));
        const parsed = strictOk ? Date.parse(v.trim()) : NaN;
        t = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      }
      if (t != null) break;
    }
    const arenaForms = ['arenaId', 'arena_id', 'recordId', 'id']
      .map((k) => canonAccountIdQ(safeGet(b, k)))
      .filter(Boolean);
    const arenaTie = new Set(arenaForms).size === 1 ? arenaForms[0] : null;
    entries.push({
      b,
      t,
      arenaCanon: arenaTie,
      tie:
        String(arenaTie ?? '') +
        '|' +
        String(battleOutcome(b)) +
        '|' +
        String(safeGet(b, 'damage') ?? ''),
    });
  }
  const list =
    entries.length > 1 && entries.every((e) => e.t != null)
      ? entries
          .slice()
          .sort(
            (a, b) =>
              a.t - b.t ||
              (a.arenaCanon && b.arenaCanon
                ? BigInt(a.arenaCanon) < BigInt(b.arenaCanon)
                  ? -1
                  : BigInt(a.arenaCanon) > BigInt(b.arenaCanon)
                    ? 1
                    : a.tie < b.tie
                      ? -1
                      : a.tie > b.tie
                        ? 1
                        : 0
                : a.tie < b.tie
                  ? -1
                  : a.tie > b.tie
                    ? 1
                    : 0),
          ) // ПDH0626D16-XD05 числовой тай-брейк arenaId
          .map((e) => e.b)
      : entries.map((e) => e.b);
  for (const b of list) {
    if (battleOutcome(b) === true) {
      cur++;
      if (cur > best) best = cur;
    } else cur = 0;
  }
  return best;
}

function maxField(battles, field, cap) {
  let m = 0;
  const list = Array.isArray(battles) ? battles : [];
  for (const idx of arrayIndices(list)) {
    let b;
    try {
      b = list[idx];
    } catch (e) {
      noteSwallowed(e);
      continue;
    }
    const v = pickNum(cap, safeGet(b, field));
    if (v != null && v > m) m = v;
  }
  return m;
}
// HQ24/HQ25: контекст одного evaluate — карьера и сессия посчитаны один раз.
function careerOf(d, ctx) {
  return ctx ? ctx.career : careerAll(d);
}
function sessionOf(d, ctx) {
  return ctx ? ctx.session : sessionList(d);
}
// ПАГ1-230: максимум боёв на танке — по ОБОИМ спискам: пустой topTanks не блокирует perTank (и наоборот).
// biome-ignore format: компактно, модуль не раздуваем; П28NS28-NS03 явная чужая/битая метка строки топа при известном владельце — вне максимума и известности, legacy без меток — свой
const foreignTankNS = (d, t) => { if (ownerIdsQ(d).size > 1) return true; const rowOwnerIds = new Set(); for (const k of ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']) { const id = canonAccountIdQ(safeGet(t, k)); if (id != null) rowOwnerIds.add(id); } if (rowOwnerIds.size > 1) return true; const c = safeGet(d, 'career') || {}; /* DH1429D16-ZEE06 конфликт форм владельца данных/строки — чужая строка */ const oidRaw = safeGet(d, 'accountId') ?? safeGet(d, 'account_id') ?? safeGet(d, 'ownerAccountId') ?? safeGet(d, 'owner_account_id') ?? safeGet(c, 'accountId') ?? safeGet(c, 'account_id') ?? safeGet(c, 'ownerAccountId') ?? safeGet(c, 'owner_account_id'); const oregRaw = safeGet(d, 'region') ?? safeGet(d, 'ownerRegion') ?? safeGet(d, 'owner_region') ?? safeGet(c, 'region') ?? safeGet(c, 'ownerRegion') ?? safeGet(c, 'owner_region'); const given = (v) => v != null && v !== ''; if (!given(oidRaw) && !given(oregRaw)) return false; const canonA = canonAccountIdQ; /* П29TL29-TL06 тот же канон владельца */ const canonR = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null; }; if (given(oidRaw) && canonA(oidRaw) == null) return true; if (given(oregRaw) && !canonR(oregRaw)) return true; /* П30VI05 неизвестный регион владельца (ru и пр.) — не доказанная область, как остальные стражи eu/na/asia */ const rids = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => safeGet(t, k)).filter(given); if (rids.some((rid) => canonA(oidRaw) == null || canonA(rid) !== canonA(oidRaw))) return true; const regs = ['region', 'ownerRegion', 'owner_region'].map((k) => safeGet(t, k)).filter(given); return regs.some((reg) => !canonR(reg) || (given(oregRaw) && canonR(reg) !== canonR(oregRaw))); };
function tankBattlesMax(d, ctx) {
  if (ctx && ctx.tankMax !== undefined) return ctx.tankMax;
  let m = 0;
  let tankKnownZL = false; // ПDH1129D15-ZL01
  const career = careerOf(d, ctx);
  const careerBattles = career.battles;
  for (const list of [safeGet(d, 'topTanks'), safeGet(d, 'perTank')]) {
    if (!Array.isArray(list)) continue;
    for (const idx of arrayIndices(list)) {
      let t;
      try {
        t = list[idx];
      } catch (e) {
        noteSwallowed(e);
        continue;
      }
      if (foreignTankNS(d, t)) continue;
      if (canonTankIdQ(t) == null) continue; // П29TL29-TL05 анонимная строка танк не открывает
      const v = pickNum(1000000, safeGet(t, 'battles')); // DM10-230: кап боёв на танке
      if (v != null) tankKnownZL = true;
      if (v != null && v > m) m = v;
    }
  }
  // biome-ignore format: компактно, модуль не раздуваем; ПDH1129D15-ZL01 нет строк техники и карьера не доказывает 0 боёв — максимум неизвестен, не выдуманный 0
  // П29RJ29-RJ07 (остаток WT09): бои танка выше карьеры — противоречие
  // null («—»), не кламп в карьеру, как победы выше боёв.
  const result = !tankKnownZL ? (career.battlesKnown && careerBattles === 0 ? 0 : null) : career.battlesKnown ? (m <= careerBattles ? m : null) : m;
  if (ctx) ctx.tankMax = result;
  return result;
}

// Таблица квестов компактной фабрикой (ratchet ≤600): поля те же.
const quest = (id, icon, title, desc, target, progress, gate) => ({
  id,
  icon,
  title,
  desc,
  target,
  progress,
  gate: gate || null, // ПDH0919-WT07 условие открытия отдельно от фактического прогресса
});
// ПDH1129D15-ZL01: неизвестный источник прогресса — null («—»), не 0; известный 0 карьеры остаётся фактом 0.
const battlesProgress = (d, ctx) => {
  const a = careerOf(d, ctx);
  return a.battlesKnown ? num(a.battles) : null;
};
// П28LN28 LT04: известность сессии — один канон evaluate/observe: загруженный пустой список или хоть один свой валидный бой; absent/ мусор/только чужие — прогресс null («—»), не выдуманный 0.
const sessionKnownOf = (d, session) => { const raw = safeGet(d, 'sessionBattles'); return Array.isArray(raw) && (raw.length === 0 || session.excludedNonNormalQ > 0 || session.some((b) => !b.unknown)); /* DH1749D16-ZGB01 */ }; // biome-ignore format: компактно, модуль не раздуваем
const sessionProgress = (d, ctx) => { const s = sessionOf(d, ctx); return (ctx ? ctx.sessionKnown : sessionKnownOf(d, s)) ? s.filter((b) => !b.unknown).length : null; }; // biome-ignore format: компактно, модуль не раздуваем
const streakProgress = (d, ctx) => { const s = sessionOf(d, ctx); return (ctx ? ctx.sessionKnown : sessionKnownOf(d, s)) ? winStreak(s) : null; }; // biome-ignore format: компактно, модуль не раздуваем
const recordProgressZL = (d, ctx, field, cap, careerValue, careerKnown) => {
  const sessionMax = maxField(sessionOf(d, ctx), field, cap);
  const extra =
    field === 'damage'
      ? pickNum(50000, safeGet(d, 'maxBattleDamage')) || 0
      : field === 'frags'
        ? pickNum(14, safeGet(d, 'maxBattleFrags')) || 0
        : 0; /* DH1009D16-ZAS06 рекорд фрагов — как рекорд урона */
  if (!careerKnown && extra <= 0 && sessionMax <= 0) {
    const a = careerOf(d, ctx);
    return a.battlesKnown && num(a.battles) === 0 ? 0 : null; // ПDH1129D15-ZL01
  }
  return Math.max(num(careerValue), extra, sessionMax);
};
const damageProgress = (d, ctx) => {
  const a = careerOf(d, ctx);
  return recordProgressZL(d, ctx, 'damage', 50000, a.max_damage, a.maxDamageKnown);
};
const fragsProgress = (d, ctx) => {
  const a = careerOf(d, ctx);
  return recordProgressZL(d, ctx, 'frags', 14, a.max_frags, a.maxFragsKnown);
};
// DH1009D16-ZAS08 каталог по возрастанию сложности внутри групп.
const QUESTS = [
  quest('battles-100', '◆', 'Первая сотня', '100 боёв всего', 100, battlesProgress),
  quest('battles-1000', '◆', 'Тысячник', '1 000 боёв всего', 1000, battlesProgress),
  quest('battles-10000', '◆', 'Ветеран', '10 000 боёв всего', 10000, battlesProgress),
  quest('battles-25000', '◆', 'Легенда ангара', '25 000 боёв всего', 25000, battlesProgress),
  quest('battles-50000', '◆', 'Пятьдесят тысяч', '50 000 боёв всего', 50000, battlesProgress),
  quest('tank-100', '▣', 'Свой танк', '100 боёв на одном танке', 100, tankBattlesMax),
  quest('tank-500', '▣', 'Родной экипаж', '500 боёв на одном танке', 500, tankBattlesMax),
  quest(
    'tank-1000',
    '▣',
    'Один танк — одна жизнь',
    '1 000 боёв на одном танке',
    1000,
    tankBattlesMax,
  ),
  quest('wins-10000', '◆', 'Десять тысяч побед', '10 000 побед всего', 10000, (d, ctx) => {
    const a = careerOf(d, ctx);
    if (!a.winsKnown) return null; // ПDH1129D15-ZL01 победы не загружены — не 0
    // ZDO05: победы — обычные бои; без известных обычных боёв прогресс
    // неизвестен, сравнение с total (рейтинговые+турнирные) квест не открывает.
    if (a.regularBattles == null) return null;
    const base = a.regularBattles;
    // ПDH0919-WT09: побед больше боёв — противоречие, прогресс неизвестен (null -> «—»), а не выдуманный 0.
    return num(a.wins) <= base ? num(a.wins) : null;
  }),
  quest('session-30', '●', 'Марафон', '30 боёв за одну сессию', 30, sessionProgress),
  quest('session-50', '●', 'Двойной марафон', '50 боёв за одну сессию', 50, sessionProgress),
  quest('streak-5', '▲', 'На подъёме', 'Серия 5 побед подряд (в сессии)', 5, streakProgress),
  quest('streak-10', '▲', 'Не остановить', 'Серия 10 побед подряд (в сессии)', 10, streakProgress),
  quest('damage-5000', '✦', 'Гроза карт', '5 000 урона за бой', 5000, damageProgress),
  quest('damage-10000', '✦', 'Десять тысяч', '10 000 урона за бой', 10000, damageProgress),
  quest('frags-7', '★', 'Один против всех', '7 фрагов за бой', 7, fragsProgress),
  quest(
    'survival-60',
    '◐',
    'Живучий',
    'Выживаемость 60%+ при 1 000+ обычных боёв',
    60,
    // ПDH0919-WT07 + П28OJ28 OJ01: прогресс — только известный процент
    // careerAll; fallback из дефолтного survived=0 выдумывал 0%.
    (d, ctx) => careerOf(d, ctx).survivalPct,
    (d, ctx) => {
      const a = careerOf(d, ctx);
      return a.regularBattles != null && num(a.regularBattles) >= 1000; // DH1109D16-ZBM01 порог обычных боёв не открывается по total без regularBattles
    },
  ),
  quest(
    'accuracy-85',
    '◎',
    'Снайпер',
    'Точность 85%+ при 1 000+ обычных боёв',
    85,
    // П28OJ28 OJ01 класс: тот же канон для точности — fallback из
    // дефолтного hits=0 при известных выстрелах выдумывал 0%.
    (d, ctx) => careerOf(d, ctx).hitRatePct,
    (d, ctx) => {
      const a = careerOf(d, ctx);
      return a.regularBattles != null && num(a.regularBattles) >= 1000; // DH1109D16-ZBM01 порог обычных боёв не открывается по total без regularBattles
    },
  ),
];
// DF08: экспортированный QUESTS неизменяем: внешняя правка target не открывает квесты на весь процесс.
QUESTS.forEach((q) => {
  Object.freeze(q);
});
Object.freeze(QUESTS);
// П29QC29-QC03: физический кап observed по метрике вехи: проценты
// <=100, рекорд урона <=50000, фраги <=14, счётчики карьеры/сессии
// <=1e6. Невозможное наблюдение — не факт: оно не сохраняется и не
// блокирует свежее открытие тихим baseline.
function observedCapQC(id) {
  if (id === 'survival-60' || id === 'accuracy-85') return 100;
  if (id === 'damage-5000' || id === 'damage-10000') return 50000;
  if (id === 'frags-7') return 14;
  return 1000000;
}
function validObservedQC(id, v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= observedCapQC(id) ? v : null;
}

// 2.2.8 (П4б): полученное достижение необратимо. Запись в unlocked — факт получения навсегда: падение текущего прогресса (сброс сессии, точность ниже порога) достижение НЕ отзывает, дата сохраняется. Baseline-запись: веха была достигнута до начала учёта (первый запуск
// ветерана) — честно без выдуманной даты: unlockedAt=null, baseline=true, UI показывает «открыто ранее».
const BASELINE_MARK = 'earlier';

function recordedAt(unlocked, id) {
  let v = null;
  try {
    v = unlocked && typeof unlocked === 'object' ? unlocked[id] : null;
  } catch (e) {
    noteSwallowed(e);
    return { recorded: false, at: null, baseline: false }; // ПEP1-230 (EP04)
  }
  if (v === BASELINE_MARK) return { recorded: true, at: null, baseline: true };
  // Только валидная ISO-дата — запись получения. Truthy-мусор ({evil:1}, true, число) достижением навсегда не становится. LA32-230: строгий формат целиком, мусорный суффикс не проходит.
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2}))?$/.test(
      v,
    )
  ) {
    return { recorded: false, at: null, baseline: false };
  }
  // ПАГ1-230: реальная календарная дата, а не rollover Date.parse (2026-02-31 -> март) и не эпоха до игры (1970-01-01).
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v);
  const y = +m[1];
  const mo = +m[2];
  const da = +m[3];
  const cal = new Date(Date.UTC(y, mo - 1, da));
  const calOk =
    cal.getUTCFullYear() === y && cal.getUTCMonth() === mo - 1 && cal.getUTCDate() === da;
  const timeOk = m[4] == null || (+m[4] < 24 && +m[5] < 60 && (m[6] == null || +m[6] < 60));
  const offFA = /([+-])(\d{2}):?(\d{2})$/.exec(v); // П27FA-VQ04 смещение вне -12:00..+14:00 — не момент
  const offOkFA =
    !offFA || (+offFA[3] <= 59 && +offFA[2] * 60 + +offFA[3] <= (offFA[1] === '+' ? 840 : 720));
  const ts = Date.parse(v);
  const nowDate = new Date(Date.now());
  const localToday =
    nowDate.getFullYear() +
    '-' +
    String(nowDate.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(nowDate.getDate()).padStart(2, '0');
  const dateDayFuture = m[4] == null && v > localToday; // ПDH0626D16-XD04 дата-день — календарный день, не UTC-полночь
  // HQ21: сдвиг часов до +5 мин не отзывает записанное достижение.
  if (
    !calOk ||
    !timeOk ||
    !offOkFA ||
    y < 2014 ||
    !Number.isFinite(ts) ||
    dateDayFuture ||
    (m[4] != null && ts > Date.now() + 300000)
  ) {
    return { recorded: false, at: null, baseline: false };
  }
  return { recorded: true, at: v, baseline: false };
}

function evaluateQuests(data, unlocked) {
  unlocked = unlocked || {};
  // HQ24/HQ25: снимок полей data один раз + контекст: карьера/сессия/ топ танков считаются один раз на evaluate, а не на каждый квест.
  const snap = {
    accountId: safeGet(data, 'accountId'),
    account_id: safeGet(data, 'account_id') /* DH1429D16-ZEE06 */,
    ownerAccountId: safeGet(data, 'ownerAccountId'),
    owner_account_id: safeGet(data, 'owner_account_id'),
    region: safeGet(data, 'region'), // П26DM-230 SE05+SF0146-SF04 владелец ленты квестов
    ownerRegion: safeGet(data, 'ownerRegion'),
    owner_region: safeGet(data, 'owner_region'),
    career: safeGet(data, 'career'),
    sessionBattles: safeGet(data, 'sessionBattles'),
    topTanks: safeGet(data, 'topTanks'),
    perTank: safeGet(data, 'perTank'),
    maxBattleDamage: safeGet(data, 'maxBattleDamage'),
    maxBattleFrags: safeGet(data, 'maxBattleFrags') /* DH1009D16-ZAS06 */,
  };
  const session = sessionList(snap);
  const ctx = { career: careerAll(snap), session, sessionKnown: sessionKnownOf(snap, session), tankMax: undefined }; // biome-ignore format: компактно, модуль не раздуваем
  return QUESTS.map((q) => {
    let p = 0;
    try {
      p =
        ownerIdsQ(snap).size > 1
          ? null
          : q.progress(
              snap,
              ctx,
            ); /* DH1429D16-ZEE06 конфликт владельца — прогресс неизвестен, чужая карьера квест не открывает */
    } catch (e) {
      noteSwallowed(e);
      p = 0;
    }
    // ПDH0919-WT09: null — неизвестный/противоречивый прогресс («—»),
    // мусор по-прежнему 0 (пакет 5б).
    if (p !== null && (!Number.isFinite(p) || p < 0)) p = 0;
    let eligible = true;
    try {
      eligible = !q.gate || q.gate(snap, ctx) === true; // ПDH0919-WT07
    } catch (e) {
      noteSwallowed(e);
      eligible = false;
    }
    const rec = recordedAt(unlocked, q.id);
    const reached = eligible && p !== null && p >= q.target;
    return {
      id: q.id,
      icon: q.icon,
      title: q.title,
      desc: q.desc,
      target: q.target,
      progress: p,
      eligible,
      done: rec.recorded || reached,
      unlockedAt: rec.at,
      baseline: rec.baseline,
      isNew: reached && !rec.recorded,
    };
  });
}

// План открытия. П24AB: fresh — только веха, которую видели НЕ достигнутой у ЭТОГО аккаунта (observed[id] < target) и теперь достигли.
// Первое наблюдение уже достигнутой вехи (смена аккаунта, legacy, неполные данные при baseline, потеря записи) — тихий baseline
// «открыто ранее», без уведомления и ложной сегодняшней даты. seeded=false — то же для всех вех.
function planUnlocks(data, unlocked, opts) {
  const snap = {};
  if (unlocked && typeof unlocked === 'object')
    for (const q of QUESTS) snap[q.id] = safeGet(unlocked, q.id);
  const reached = evaluateQuests(data, snap).filter((q) => q.isNew);
  const raw = safeGet(opts, 'seeded');
  const str = typeof raw === 'string' ? raw.trim().toLowerCase() : null;
  const seeded =
    raw === true || raw === 1 || ['true', '1', 'yes', 'on', 'да', 'вкл'].includes(str)
      ? true
      : raw === false || raw === 0 || ['false', '0', 'no', 'off', 'нет'].includes(str)
        ? false
        : null;
  const observed = safeGet(opts, 'observed');
  const noRecords = !QUESTS.some((q) => recordedAt(snap, q.id).recorded);
  const baselineMode = seeded === false || (seeded === null && noRecords && reached.length > 3);
  const baseline = [];
  const fresh = [];
  for (const q of reached) {
    const seenRaw = observed && typeof observed === 'object' ? safeGet(observed, q.id) : undefined;
    const seen = validObservedQC(q.id, seenRaw); // П29QC29-QC03 невозможное = не видели
    const seenBelow = seen != null && seen < q.target;
    // ПDH1029D15-YL07: у квеста с порогом (gate) наблюдение выше цели
    // при закрытом пороге — не виденное достижение: eligible-достижение
    // в том цикле было бы записано, поэтому открытие порога — свежее,
    // а не тихий baseline.
    const gatedSeenAbove =
      QUESTS.some((x) => x.id === q.id && x.gate) && seen != null && seen >= q.target;
    if (!baselineMode && (seenBelow || gatedSeenAbove))
      // DH1009D16-ZAS01: нет observed по квесту — первое наблюдение
      // достигнутой вехи это тихий baseline независимо от seeded:
      // поздний источник не даёт фанфар за давнюю веху.
      fresh.push(q.id);
    else baseline.push(q.id);
  }
  return { baseline: baseline, fresh: fresh };
}
function newlyUnlocked(data, unlocked, opts) {
  return planUnlocks(data, unlocked, opts).fresh;
}
// П24AB: снимок наблюдённого прогресса аккаунта (максимум по квесту). Источник не загружен (нет топа танков, рекордов, карьеры) —
// прогресс НЕ наблюдается: ноль из пустых данных не превращает позднее прибытие полных данных в «новое достижение».
function observeQuests(data, unlocked, observed) {
  const out = {};
  const prev = observed && typeof observed === 'object' && !Array.isArray(observed) ? observed : {};
  // П25CC-ON01/ON02: известные источники — тем же careerAll/нормализатором,
  // что evaluate (форма career.all и fallback снаружи), все чтения через
  // safeGet снимком один раз: бросающий геттер не роняет цикл квестов.
  const careerSnap = careerAll({ career: safeGet(data, 'career') });
  const careerKnown = careerSnap.battlesKnown === true;
  // biome-ignore format: компактно, модуль не раздуваем; ПDH1029D15-YL06 источник известен по валидности: топ — хоть одна своя строка с боями в капе (П28NS28-NS03), мусорный источник прогресс 0 не наблюдает
  const tanksKnown = [safeGet(data, 'topTanks'), safeGet(data, 'perTank')].some((v) => Array.isArray(v) && arrayIndices(v).some((idx) => { const t = safeGet(v, idx); return t && typeof t === 'object' && canonTankIdQ(t) != null && !foreignTankNS(data, t) && pickNum(1000000, safeGet(t, 'battles')) != null; })); // П29TL29-TL05 известность тем же каноном id
  const sessionBattles = safeGet(data, 'sessionBattles');
  // ПDH1059D15-YU04: известность сессии — по боям владельца, как
  // прогресс evaluate: один чужой бой не делает источник известным и
  // не пишет observed=0 текущему аккаунту.
  const ownSession = Array.isArray(sessionBattles)
    ? sessionList({
        sessionBattles,
        accountId: safeGet(data, 'accountId'),
        account_id: safeGet(data, 'account_id') /* DH1429D16-ZEE06 */,
        ownerAccountId: safeGet(data, 'ownerAccountId'),
        owner_account_id: safeGet(data, 'owner_account_id'),
        region: safeGet(data, 'region'),
        ownerRegion: safeGet(data, 'ownerRegion'),
        owner_region: safeGet(data, 'owner_region'),
        career: safeGet(data, 'career'),
      })
    : [];
  const sessionKnown = sessionKnownOf(data, ownSession); // П28LN28 LT04 тот же канон, что evaluate
  const maxBattleDamage = safeGet(data, 'maxBattleDamage');
  const maxBattleFrags = safeGet(data, 'maxBattleFrags'); /* DH1009D16-ZAS06 */
  const recordKnown =
    careerSnap.max_damage > 0 ||
    careerSnap.max_frags > 0 ||
    (Number.isSafeInteger(maxBattleDamage) &&
      maxBattleDamage > 0 &&
      maxBattleDamage <= 50000) /* П26EF-UJ10 конечный рекорд в физическом капе */ ||
    (Number.isSafeInteger(maxBattleFrags) && maxBattleFrags > 0 && maxBattleFrags <= 14) ||
    (sessionKnown &&
      ownSession.some((b) => {
        // ПDH1029D15-YL06: NaN/мусорный урон и фраги — не известный рекорд.
        return (
          b &&
          typeof b === 'object' &&
          (pickNum(50000, safeGet(b, 'damage')) != null || pickNum(14, safeGet(b, 'frags')) != null)
        );
      }));
  const known = (id) =>
    id.startsWith('tank-')
      ? tanksKnown
      : id.startsWith('session-') || id.startsWith('streak-')
        ? sessionKnown
        : id.startsWith('damage-') || id.startsWith('frags-')
          ? recordKnown
          : id.startsWith('wins-') // П27FI-WA01 поле, а не бои карьеры
            ? careerSnap.winsKnown === true
            : id.startsWith('survival-')
              ? careerSnap.survivalKnown === true
              : id.startsWith('accuracy-')
                ? careerSnap.accuracyKnown === true
                : careerKnown;
  for (const q of evaluateQuests(data, unlocked || {})) {
    const old = safeGet(prev, q.id);
    const oldOk = validObservedQC(q.id, old); // П29QC29-QC03
    // ПDH0919-WT09: неизвестный прогресс не наблюдается и не затирает прежний.
    if (oldOk != null)
      out[q.id] = Math.max(oldOk, known(q.id) && q.progress != null ? q.progress : oldOk);
    else if (known(q.id) && q.progress != null) out[q.id] = q.progress;
  }
  return out;
}
// П24AB: запись квестов строго по аккаунту. Без аккаунта — пусто, зеркало questsUnlocked не читается. Legacy-зеркало забирает
// только аккаунт, явно названный его владельцем (questsLegacyClaimedBy), и даже он — с seeded=false: недостающие вехи уйдут в
// тихий baseline, а не в фанфары с сегодняшней датой.
function accountQuestRecord(settings, accountId, create, region) {
  // П25CV-QO02: запись квестов — пара ID+регион; legacy запись по
  // голому ID усыновляется только первым регионом-владельцем.
  const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const accId = canonAccountIdQ(accountId) || ''; // П29TL29-TL06 +123/123.0 — тот же владелец
  const empty = { unlocked: {}, observed: {}, seeded: false, accId: accId, rec: null };
  if (!accId || !plain(settings)) return empty;
  if (!plain(settings.questsByAccount)) {
    // ПDH1029D15-YL08: присутствующая битая форма (массив/строка с
    // записями) молча не затирается пустым объектом — честный отказ,
    // данные остаются на месте для восстановления.
    if (settings.questsByAccount != null) return empty;
    if (!create) return empty;
    try {
      settings.questsByAccount = {};
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    // П27FI-WA07: замороженные settings запись не принимают —
    // честное отсутствие вместо живой на вид записи.
    if (!plain(settings.questsByAccount)) return empty;
  }
  const regRaw = typeof region === 'string' ? region.trim().toLowerCase() : '';
  const regNorm = regRaw === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(regRaw) ? regRaw : null; // П26DP-SO04: com канонизируется в na, как везде
  // П25DA-RG02: неизвестный регион (отсутствует/мусор) голую
  // legacy-запись не читает и не усыновляет — владелец неизвестен.
  if (!regNorm) return empty;
  const recKey = accId + ':' + regNorm;
  // П28ME28 ME08: конфликт алиасов одного владельца разрешается
  // одинаково в read-only и create и не зависит от порядка ключей:
  // 'earlier' (baseline) раньше любой даты, даты — самая ранняя,
  // мусор уступает валидному, два мусора — минимум по строке.
  // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
  const unlockedRankME = (v) => { const r = recordedAt({ x: typeof v === 'string' ? v.trim() : v }, 'x'); return r.baseline ? -Infinity : r.recorded ? Date.parse(v.trim()) : null; }; // ПDH1714D15-NJ01 та же валидация, что recordedAt
  // biome-ignore format: компактно, модуль не раздуваем (ПDH1714D15-NJ)
  const knownQuestRJ = new Set(QUESTS.map((q) => q.id)); // П29RJ29-RJ05 мусор импорта/старой версии вне каталога не живёт в записи
  const cleanObservedNJ = (o) => {
    const out = {};
    if (plain(o))
      for (const k of Object.keys(o)) {
        if (!knownQuestRJ.has(k)) continue;
        const v = validObservedQC(k, o[k]);
        if (v != null) out[k] = v;
      }
    return out;
  }; // ПDH1714D15-NJ02 + П29QC29-QC03 физический кап
  const mergeUnlockedME = (target, src) => {
    if (!plain(src)) return target;
    for (const k of Object.keys(src)) {
      if (!knownQuestRJ.has(k)) continue; // П29RJ29-RJ05
      const sv = typeof src[k] === 'string' ? src[k].trim() : src[k];
      if (!(k in target)) {
        target[k] = sv;
        continue;
      }
      const ra = unlockedRankME(target[k]);
      const rb = unlockedRankME(sv);
      if (rb != null && (ra == null || rb < ra)) target[k] = sv;
      else if (ra == null && rb == null && String(sv) < String(target[k])) target[k] = sv;
    }
    return target;
  };
  // П23QP232: недоставленные тосты достижения сливаются из алиасов
  // поименно (контроль 09:19 CET): объединение без дублей, только
  // известные квесты каталога; пустой список поле не оставляет.
  const mergePendingQP = (target, src) => {
    const cur = Array.isArray(target.questNotifyPending) ? target.questNotifyPending : [];
    const add = plain(src) && Array.isArray(src.questNotifyPending) ? src.questNotifyPending : [];
    const out = [...new Set([...cur, ...add].filter((id) => knownQuestRJ.has(id)))];
    if (out.length) target.questNotifyPending = out;
    else delete target.questNotifyPending;
  };
  // ПDH1059D15-YU03: ключи с ведущими нулями («00123», «00123:eu»,
  // «00123:com») — та же запись владельца, а не чужая/потерянная:
  // все алиасы сливаются в канонический ключ, чужой регион не трогаем.
  // П28KC28-KN01: голая legacy-запись без региона — исторический eu
  // (как legacy-зеркало П26DS-TA02); na/asia её не читают, не
  // усыновляют и не сливают, запись остаётся владельцу eu.
  const bareLegacyEuKC28 = regNorm === 'eu';
  const aliasKeysYU = Object.keys(settings.questsByAccount).filter((key) => {
    // ПDH1129D15-ZL03: регистр региона и пробелы вокруг ключа/двоеточия —
    // тот же владелец («123:EU», «123:eu », « 123 : eu»), не осиротевшая запись.
    // ZDO04: алиасы ключей тем же каноном ID, что владелец: 0b/0o/0x,
    // экспонента и 123.0 — та же запись, не осиротевшая.
    const m =
      /^\s*([+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?::\s*(eu|na|asia|com)\s*)?$/i.exec(
        key,
      );
    if (!m || canonAccountIdQ(m[1]) !== accId) return false; // П29TL29-TL06 алиасы тем же каноном
    if (!m[2]) return bareLegacyEuKC28; // П28KC28-KN01
    const regAliasZL = m[2].toLowerCase();
    return (regAliasZL === 'com' ? 'na' : regAliasZL) === regNorm;
  });
  const aliasRecsYU = aliasKeysYU
    .filter((key) => key !== recKey)
    .map((key) => plain(settings.questsByAccount[key]))
    .filter(Boolean);
  let rec = plain(settings.questsByAccount[recKey]);
  const bare = bareLegacyEuKC28 ? plain(settings.questsByAccount[accId]) : null; // П28KC28-KN01
  if (!create) {
    // ПDH1029D15-YL08: чтение без create settings не мутирует —
    // миграция/слияние legacy только на записи; здесь read-only вид
    // (обе записи слиты копиями, битые поля — пустые без затирания).
    const src = rec || bare || aliasRecsYU[0] || null;
    if (!src) return empty;
    let unlocked = {};
    if (plain(src.unlocked))
      for (const k of Object.keys(src.unlocked))
        if (knownQuestRJ.has(k)) unlocked[k] = src.unlocked[k]; // П29RJ29-RJ05 read-only вид без мусора вне каталога
    let observed = plain(src.observed) || {};
    let seeded = src.seeded === true;
    if (aliasRecsYU.length || (rec && bare)) {
      // ПDH1059D15-YU03: read-only вид сливает все алиасы копиями,
      // каноническая запись побеждает, observed — максимумом.
      const mergedUnlocked = {};
      const mergedObserved = {};
      let mergedSeeded = false;
      for (const r of [...aliasRecsYU, ...(bare ? [bare] : []), ...(rec ? [rec] : [])]) {
        mergeUnlockedME(mergedUnlocked, r.unlocked); // П28ME28 ME08
        if (plain(r.observed))
          for (const k of Object.keys(r.observed)) {
            if (!knownQuestRJ.has(k)) continue; // П29RJ29-RJ05
            const v = validObservedQC(k, r.observed[k]); // П29QC29-QC03
            if (v != null)
              mergedObserved[k] = Math.max(
                typeof mergedObserved[k] === 'number' ? mergedObserved[k] : 0,
                v,
              );
          }
        if (r.seeded === true) mergedSeeded = true;
      }
      return {
        unlocked: mergedUnlocked,
        observed: mergedObserved,
        seeded: mergedSeeded,
        accId,
        rec: src,
      };
    }
    if (rec && bare) {
      unlocked = Object.assign({}, plain(bare.unlocked) || {}, plain(rec.unlocked) || {});
      observed = Object.assign({}, plain(bare.observed) || {});
      if (plain(rec.observed))
        for (const k of Object.keys(rec.observed)) {
          const v = validObservedQC(k, rec.observed[k]); // П29QC29-QC03
          if (v != null) observed[k] = Math.max(validObservedQC(k, observed[k]) || 0, v);
        }
      seeded = seeded || bare.seeded === true;
    }
    return { unlocked, observed: cleanObservedNJ(observed), seeded, accId, rec: src }; // ПDH1714D15-NJ02
  }
  if (!rec && bare) {
    // Одноразовая миграция legacy: первый регион забирает запись,
    // голый ключ уходит, другой регион её уже не увидит.
    rec = bare;
    try {
      settings.questsByAccount[recKey] = rec;
      delete settings.questsByAccount[accId];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  } else if (rec && bare) {
    // П25DA-RG03: обе записи сразу — голая не осиротевает и не
    // усыновляется другим регионом позже: сливается в региональную
    // (открытые квесты и observed максимумом), голый ключ уходит.
    try {
      if (!plain(rec.unlocked)) rec.unlocked = {};
      if (!plain(rec.observed)) rec.observed = {};
      mergeUnlockedME(rec.unlocked, bare.unlocked); // П28ME28 ME08
      if (plain(bare.observed))
        for (const k of Object.keys(bare.observed)) {
          if (!knownQuestRJ.has(k)) continue; // П29RJ29-RJ05
          const v = validObservedQC(k, bare.observed[k]); // П29QC29-QC03
          if (v != null) rec.observed[k] = Math.max(validObservedQC(k, rec.observed[k]) || 0, v);
        }
      if (bare.seeded === true) rec.seeded = true;
      mergePendingQP(rec, bare); // П23QP232
      delete settings.questsByAccount[accId];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  if (!rec && aliasRecsYU.length) {
    // ПDH1059D15-YU03: только алиасы с ведущими нулями — первая запись
    // становится канонической, остальные сливаются ниже.
    rec = aliasRecsYU[0];
    try {
      settings.questsByAccount[recKey] = rec;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  if (rec && aliasRecsYU.length) {
    try {
      if (!plain(rec.unlocked)) rec.unlocked = {};
      if (!plain(rec.observed)) rec.observed = {};
      for (const r of aliasRecsYU) {
        if (r === rec) continue;
        mergeUnlockedME(rec.unlocked, r.unlocked); // П28ME28 ME08
        if (plain(r.observed))
          for (const k of Object.keys(r.observed)) {
            if (!knownQuestRJ.has(k)) continue; // П29RJ29-RJ05
            const v = validObservedQC(k, r.observed[k]); // П29QC29-QC03
            if (v != null) rec.observed[k] = Math.max(validObservedQC(k, rec.observed[k]) || 0, v);
          }
        if (r.seeded === true) rec.seeded = true;
        mergePendingQP(rec, r); // П23QP232
      }
      for (const key of aliasKeysYU) if (key !== recKey) delete settings.questsByAccount[key];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  if (!rec) {
    if (!create) return empty;
    // П26DS-TA02: владелец legacy-зеркала — пара ID+регион; голый ID
    // из старых версий — регион eu (исторический дефолт приложения),
    // тот же ID другого региона зеркало не забирает и не расходует.
    const claimedRaw =
      typeof settings.questsLegacyClaimedBy === 'string'
        ? settings.questsLegacyClaimedBy.trim().toLowerCase()
        : String(settings.questsLegacyClaimedBy || '');
    const claimedMatch =
      /^\s*([+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?::\s*(eu|na|asia|com)\s*)?$/.exec(
        claimedRaw,
      ); /* П26EF-UJ09 + ПDH1129D15-ZL03 канон владельца legacy-зеркала */
    const claimedId = claimedMatch ? canonAccountIdQ(claimedMatch[1]) || '' : ''; // DH1109D16-ZBM04 владелец legacy +123/123.0/0x7b — тот же аккаунт
    const claimedKey =
      claimedMatch && claimedId
        ? claimedId + ':' + (claimedMatch[2] === 'com' ? 'na' : claimedMatch[2] || 'eu')
        : '';
    const legacy = claimedKey === recKey ? plain(settings.questsUnlocked) : null;
    rec = { unlocked: legacy ? Object.assign({}, legacy) : {}, observed: {}, seeded: false };
    try {
      settings.questsByAccount[recKey] = rec;
      if (legacy && settings.questsByAccount[recKey] === rec)
        settings.questsLegacyClaimedBy = recKey;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  try {
    if (!plain(rec.unlocked)) rec.unlocked = {};
    if (!plain(rec.observed)) rec.observed = {};
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // П27FI-WA07: запись обязана реально лежать в settings под своим
  // ключом (замороженная карта/запись, неудавшаяся миграция legacy) —
  // иначе открытия молча терялись бы и фанфары повторялись.
  try {
    rec.observed = cleanObservedNJ(rec.observed); // ПDH1714D15-NJ02
    mergePendingQP(rec, null); // П23QP232 своя запись чистится тем же каноном
    if (plain(rec.unlocked))
      for (const k of Object.keys(rec.unlocked)) if (!knownQuestRJ.has(k)) delete rec.unlocked[k]; // П29RJ29-RJ05 запись чистится, мусор не едет в зеркало/экспорт
  } catch (_e) {
    noteSwallowed(_e);
  }
  if (settings.questsByAccount[recKey] !== rec || !plain(rec.unlocked) || !plain(rec.observed))
    return empty;
  return {
    unlocked: rec.unlocked,
    observed: rec.observed,
    seeded: rec.seeded === true,
    accId: accId,
    rec: rec,
  };
}
// П24AB: детектор изоляции в исходниках (seeded negative в proof).
function auditQuestIsolation(mainSrc, webSrc) {
  const m = String(mainSrc || '');
  const w = String(webSrc || '');
  const problems = [];
  if (!m.includes('accountQuestRecord(store.settings')) problems.push('no-per-account-record');
  if (/seeded:\s*claimLegacy|claimLegacy\s*=/.test(m)) problems.push('legacy-claim-seeded');
  if (!m.includes('careerOwnerMismatch')) problems.push('no-career-owner-guard');
  if (!m.includes('observed: qr.observed')) problems.push('no-observed-guard');
  if (!/pendingCelebrations\.push\(\{ kind, key, detail,[^}]*accountId/.test(m))
    // queuedAt между detail и accountId — не потеря владельца
    problems.push('pending-celebration-no-account');
  if (/страж после await setStoreField/.test(m)) problems.push('logout-clear-in-comment');
  if (!w.includes('П24AB')) problems.push('web-no-career-owner-guard');
  return problems;
}
module.exports = {
  QUESTS: QUESTS,
  BASELINE_MARK: BASELINE_MARK,
  evaluateQuests: evaluateQuests,
  planUnlocks: planUnlocks,
  newlyUnlocked: newlyUnlocked,
  winStreak: winStreak,
  observeQuests: observeQuests,
  accountQuestRecord: accountQuestRecord,
  auditQuestIsolation: auditQuestIsolation,
};
