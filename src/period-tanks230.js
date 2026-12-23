// period-tanks230.js — UP-H3 (2.3.0): per-tank разрез периодов
// 30/90/365. Игра с Feb 2026 сама показывает голый WR периода;
// ценность Blitz Stats — дельты и per-tank: какие танки реально
// сыграны за период и с каким результатом. Источник — свои
// tankSnapshots (delta-формат {date:{tankId:{b,w,d}}}, carry-forward)
// и текущие тоталы танков; чужих данных нет. Малая выборка честно:
// n показан всегда, винрейт при n<5 — null («—» в UI), не 100% на
// одном бое. Чистый модуль без Electron.

const MIN_BATTLES_FOR_WINRATE = 5;
// IY03-230: счётчики боёв/побед — целые в разумном капе; урон — целый суммарный. Дробные/огромные значения — битый вход, не факт.
const MAX_COUNT = 10000000;
const MAX_DAMAGE_TOTAL = 1000000000000;

function validCount(v, cap) {
  const n =
    typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
      ? Number(v.trim())
      : v; /* DH1519D16-ZEP06 строковые счётчики +20/20.0/20 — то же число, как marks */
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= cap ? n : null;
}

// IY01/IY08-230: tankId — положительный целый id (число или его каноническая строка); '__proto__'/мусор строкой в базу не попадает.
function canonTankId(v) {
  if (typeof v === 'number') {
    return Number.isSafeInteger(v) && v > 0 && v <= MAX_COUNT ? String(v) : null;
  }
  // JD07-230: тот же кап MAX_COUNT для строкового id, что и для числа.
  if (typeof v !== 'string') return null;
  const t = v.trim(); /* DH1519D16-ZEP06 канонические формы id +1/1.0/0x1, как marks ZBM03 */
  if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
    const n = BigInt(t.replace(/^[+]/, ''));
    return n > 0n && n <= BigInt(MAX_COUNT) ? String(n) : null;
  }
  if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
    const n = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, ''));
    return n > 0n && n <= BigInt(MAX_COUNT) ? String(n) : null;
  }
  if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
    const n = Number(t);
    return Number.isSafeInteger(n) && n > 0 && n <= MAX_COUNT ? String(n) : null;
  }
  return null;
}

// IY04-230: только реальная календарная дата YYYY-MM-DD (2026-02-30 не превращается молча в март).
function validDateStr(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
  d.setUTCFullYear(+m[1]);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function shiftDate(dateStr, days) {
  if (!validDateStr(dateStr) || !Number.isSafeInteger(days)) return null;
  const t = Date.parse(dateStr + 'T00:00:00Z');
  if (!Number.isFinite(t)) return null;
  // П28LY28-MB05 класс: за краем YYYY-MM-DD насыщаемся, не печатаем отрицательный/пятизначный год из toISOString.
  const d = new Date(t + days * 86400000);
  if (!Number.isFinite(d.getTime())) return days > 0 ? '9999-12-31' : '0000-01-01';
  if (d.getUTCFullYear() > 9999) return '9999-12-31';
  if (d.getUTCFullYear() < 0) return '0000-01-01';
  return d.toISOString().slice(0, 10);
}

function safeKeys(obj) {
  try {
    return obj && typeof obj === 'object' ? Object.keys(obj) : [];
  } catch (_e) {
    return [];
  }
}
function safeGet(obj, key) {
  try {
    return obj == null ? undefined : obj[key];
  } catch (_e) {
    return undefined;
  }
}

// Обе формы id танка — один факт только при согласии: конфликт tankId/tank_id карантин строки, а не выбор первой формы.
function resolveTankId(row) {
  const raws = [safeGet(row, 'tankId'), safeGet(row, 'tank_id'), safeGet(row, 'id')].filter(
    (v) => v != null && v !== '',
  ); /* DH1519D16-ZEP06 форма id строки топа, как marks; конфликт форм — карантин */
  if (!raws.length) return null;
  const canon = raws.map(canonTankId);
  return canon.every((c) => c != null && c === canon[0]) ? canon[0] : null;
}

// DH0206D17-ZLZ18: владелец записи снимка/тоталов парой id+region; конфликт форм — 'bad', отсутствие меток — null (legacy).
function ownerKeyZLZ(o) {
  if (!o || typeof o !== 'object') return null;
  const ids = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeGet(o, k))
    .filter((v) => v != null && v !== '');
  const regs = ['region', 'ownerRegion', 'owner_region']
    .map((k) => safeGet(o, k))
    .filter((v) => v != null && v !== '');
  if (!ids.length && !regs.length) return null;
  const idSet = new Set(
    ids.map((v) => {
      const n = validCount(v, 2147483647);
      return n != null && n > 0 ? n : null;
    }),
  );
  const regSet = new Set(
    regs.map((v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
    }),
  );
  if (
    (ids.length && (idSet.size !== 1 || [...idSet][0] == null)) ||
    (regs.length && (regSet.size !== 1 || [...regSet][0] == null))
  )
    return 'bad';
  return (ids.length ? [...idSet][0] : '') + '|' + (regs.length ? [...regSet][0] : '');
}
const ownerConflictZLZ = (a, b) => {
  if (!a || !b) return false;
  if (a === 'bad' || b === 'bad') return true;
  const [ai, ar] = a.split('|');
  const [bi, br] = b.split('|');
  return !!((ai && bi && ai !== bi) || (ar && br && ar !== br));
};

/* DH1906D16-ZHC06 дубли канона одного танка в одном снимке дня:
   равные/комплементарные счётчики — один факт, разные известные —
   противоречие, а не выбор формы порядком ключей. */
function dayCanonEntries(day) {
  const byCanon = new Map();
  for (const id of safeKeys(day)) {
    const cid = canonTankId(id);
    if (!cid) continue;
    const v = safeGet(day, id);
    if (!v || typeof v !== 'object') continue;
    const obs = {
      b: validCount(safeGet(v, 'b'), MAX_COUNT),
      w: validCount(safeGet(v, 'w'), MAX_COUNT),
      d: validCount(safeGet(v, 'd'), MAX_DAMAGE_TOTAL),
      owner: ownerKeyZLZ(v) ?? ownerKeyZLZ(day), // DH0206D17-ZLZ18
    };
    if (!byCanon.has(cid)) byCanon.set(cid, { obs, conflict: false });
    else {
      const cur = byCanon.get(cid);
      for (const k of ['b', 'w', 'd']) {
        if (obs[k] != null && cur.obs[k] != null && obs[k] !== cur.obs[k]) cur.conflict = true;
        else if (cur.obs[k] == null) cur.obs[k] = obs[k];
      }
      if (ownerConflictZLZ(obs.owner, cur.obs.owner))
        cur.conflict = true; // DH0206D17-ZLZ18
      else if (cur.obs.owner == null) cur.obs.owner = obs.owner;
    }
  }
  return byCanon;
}
// Carry-forward состояние на дату: последний известный вход каждого танка из снимков не позже dateStr. IY02-230: carry-forward по полям — частичный снимок {b:12} не зануляет w/d прежнего снимка.
function stateAt(snaps, dateStr) {
  const state = Object.create(null);
  if (!validDateStr(dateStr)) return state;
  for (const date of safeKeys(snaps).sort()) {
    if (!validDateStr(date)) continue;
    if (date > dateStr) break;
    const day = safeGet(snaps, date);
    if (!day || typeof day !== 'object') continue;
    for (const [cid, entryZHC] of dayCanonEntries(day)) {
      if (entryZHC.conflict) {
        state[cid] = { b: null, w: null, d: null, owner: entryZHC.obs.owner };
        continue;
      } /* DH1906D16-ZHC06 база карантинится, не выбирается порядком ключей */
      const hadPrev = Object.hasOwn(state, cid);
      const prev = hadPrev ? state[cid] : { b: null, w: null, d: null, owner: null };
      // DH0206D17-ZLZ18: снимок другого владельца поверх прежнего — база карантинится, дельта между аккаунтами не считается.
      if (ownerConflictZLZ(entryZHC.obs.owner, prev.owner)) {
        state[cid] = { b: null, w: null, d: null, owner: entryZHC.obs.owner, ownerConflict: true };
        continue;
      }
      const bIn = entryZHC.obs.b;
      const wIn = entryZHC.obs.w;
      const dIn = entryZHC.obs.d;
      // DH1114-FJ06: откат любого счётчика — наблюдение противоречиво:
      // поля, которых в нём нет, неизвестны (null), а не carry-forward
      // фабрикация базы из разных наблюдений. Первый частичный снимок
      // так же не выдумывает нули отсутствующих полей.
      const rollback =
        hadPrev &&
        ((bIn != null && prev.b != null && bIn < prev.b) ||
          (wIn != null && prev.w != null && wIn < prev.w) ||
          (dIn != null && prev.d != null && dIn < prev.d));
      // DH1414-IH06: частичное наблюдение, меняющее одно поле без
      // остальных (рост w без b), не фабрикует базу из разных
      // наблюдений: отсутствующие поля — null, как при откате.
      // Частичное без изменений прежнюю базу не двигает.
      // П28NP28-NP11: комплементарные частичные снимки не склеиваются:
      // новое/изменившееся поле (включая prev=null) при отсутствующих
      // остальных — отсутствующие null, не carry-forward фабрикация.
      const partialChange =
        hadPrev &&
        ((bIn != null && bIn !== prev.b) ||
          (wIn != null && wIn !== prev.w) ||
          (dIn != null && dIn !== prev.d)) &&
        (bIn == null || wIn == null || dIn == null);
      const carried = (valIn, prevVal) =>
        valIn != null ? valIn : rollback || partialChange || !hadPrev ? null : prevVal;
      const b = carried(bIn, prev.b);
      let w = carried(wIn, prev.w);
      let d = carried(dIn, prev.d);
      // KT09-230: carry-forward по полям не фабрикует невозможную
      // базу: частичный снимок {b:5} поверх {b:10,w:10,d:200000}
      // давал w>b и выдуманную дельту периода. Несогласованные
      // победы/урон базы — неизвестны (null), не факт. Кап урона —
      // 20000/бой, как везде.
      if (w != null && b != null && w > b) w = null;
      if (d != null && b != null && d > Math.max(20000 * b, b > 0 ? 50000 : 0)) d = null; // П28JA-ZQ05/YZ08 кап боя
      state[cid] = {
        b,
        w,
        d,
        owner: entryZHC.obs.owner ?? prev.owner ?? null,
        ownerConflict: !!prev.ownerConflict && entryZHC.obs.owner == null,
      }; // DH0206D17-ZLZ18
    }
  }
  return state;
}

// JD05-230: имя танка без bidi/control/невидимок, кап 128 кодовых точек.
function cleanPeriodName(v, cid) {
  if (typeof v !== 'string') return 'Танк ' + cid;
  const clean = Array.from(
    v.replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
      /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u061d\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff]|[\u180b-\u180f]|[\ufe00-\ufe0f]/g,
      '',
    ),
  )
    .slice(0, 128)
    .join('')
    .trim();
  return clean || 'Танк ' + cid;
}

function perTankPeriod(snaps, current, days, todayStr, limit) {
  const unavailable = {
    days,
    available: false,
    rows: [],
    baseDate: null,
    shortHistory: false,
    baseGap: false,
    baseGapDays: 0,
    intradayUnknown: false,
    exact: false,
    truncated: false,
    scopeTruncated: false,
    contradiction: false,
    contradictionTanks: 0,
    excludedNewTanks: 0,
    excludedLifetimeBattles: 0,
    totalRows: 0,
  };
  /* DH2146D16-ZJG10: дни периода строкой синка ('30'/'30.0'/30n) —
     тот же период; unavailable.days несёт канон. */
  const daysCanon =
    typeof days === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(days.trim())
      ? Number(days.trim().replace(',', '.'))
      : typeof days === 'bigint' && days >= 0n && days <= 36500n
        ? Number(days)
        : days;
  if (Number.isSafeInteger(daysCanon)) {
    days = daysCanon;
    unavailable.days = daysCanon;
  }
  // IY05-230: days — положительное целое; история только из будущего недоступна.
  if (!Number.isSafeInteger(days) || days <= 0 || days > 36500) return unavailable;
  if (!validDateStr(todayStr)) return unavailable;
  const dates = safeKeys(snaps)
    .filter((d) => validDateStr(d) && d <= todayStr)
    .sort();
  const target = shiftDate(todayStr, -days);
  if (!dates.length || !target) return unavailable;
  const baseDates = dates.filter((d) => d <= target);
  const shortHistory = baseDates.length === 0;
  const baseDate = shortHistory ? dates[0] : baseDates[baseDates.length - 1];
  const base = stateAt(snaps, baseDate);
  // JD01-230: база намного старше начала периода — дельта реально за больший срок, чем days: явный baseGap, а не тихий «период 30 дней».
  const baseGapDays = shortHistory
    ? 0
    : Math.max(0, Math.round((Date.parse(target) - Date.parse(baseDate)) / 86400000));
  const baseGap = baseGapDays > 0; // AH5: любой зазор базы — оговорка
  // CO-03-230: потанковый снимок дня перезаписывается внутри дня без метки времени: база ровно на целевой дате — фактически до days+1 игровых дней, точные days без оговорки не подписываем.
  const intradayUnknown = !shortHistory && baseDate === target;
  // JD02-230: танк есть в поздних снимках, но нет в базовом — база неизвестна, а не 0 lifetime (иначе весь lifetime = «период»).
  const latest = stateAt(snaps, todayStr);
  const rows = [];
  const contradictionSetZEP =
    new Set(); /* DH1519D16-ZEP09 счётчик противоречий — танки, не причины */
  /* DH1906D16-ZHC06 конфликт дублей канона назван противоречием периода:
     последнее наблюдение танка не позже базы и любое после базы до сегодня. */
  {
    const lastBaseDateZHC = new Map();
    for (const date of dates) {
      if (date > baseDate) break;
      const day = safeGet(snaps, date);
      if (!day || typeof day !== 'object') continue;
      for (const cid of dayCanonEntries(day).keys()) lastBaseDateZHC.set(cid, date);
    }
    for (const date of dates) {
      const day = safeGet(snaps, date);
      if (!day || typeof day !== 'object') continue;
      for (const [cid, entryZHC] of dayCanonEntries(day)) {
        if (entryZHC.conflict && (date > baseDate || lastBaseDateZHC.get(cid) === date))
          contradictionSetZEP.add(cid);
      }
    }
  }
  // П29PN29-PN02: танк без известной базы периода исключён из строк, но назван числом танков и боёв за всё время — сумма строк не молча меньше дельты карьеры.
  let excludedNewTanks = 0;
  let excludedLifetimeBattles = 0;
  const excludedSeenZEP =
    new Set(); /* DH1519D16-ZEP05 дубли одного исключённого танка счётчики не двоят */
  const noteExcludedNoBase = (cid, battlesTotal) => {
    if (excludedSeenZEP.has(cid)) return;
    excludedSeenZEP.add(cid);
    excludedNewTanks += 1;
    if (Number.isSafeInteger(battlesTotal) && battlesTotal > 0)
      excludedLifetimeBattles += battlesTotal;
  };
  const seen = new Set();
  const currentList = Array.isArray(current) ? current : [];
  // DH1719-LQ07: конфликтные дубли текущих тоталов одного танка не
  // решаются порядком строк. Тоталы кумулятивны: строка с максимумом
  // боёв, доминирующая по победам/урону, — более новая, канон она.
  // Равный максимум при разных счётчиках или недоминирующий максимум —
  // противоречие: танк исключается, период по нему честно не считается.
  const canonCurrent = new Map(); // cid -> подпись канона | null (конфликт)
  const canonName = new Map(); // П25CC-ON06: cid -> детерминированное имя канона
  const canonTotals = new Map(); // П28OA28DH OA05: слитые тоталы канона
  const groups = new Map();
  for (const idx of safeKeys(currentList)) {
    if (!/^(0|[1-9]\d*)$/.test(idx)) continue;
    const t = safeGet(currentList, idx);
    if (!t || typeof t !== 'object') continue;
    const cid = resolveTankId(t);
    const b = validCount(safeGet(t, 'battles'), MAX_COUNT);
    if (!cid || b == null) continue;
    const wRaw = safeGet(t, 'wins');
    const w = wRaw == null ? null : validCount(wRaw, MAX_COUNT);
    if (wRaw != null && w == null) continue;
    const dtRawNP = safeGet(t, 'damageTotal');
    const daRawNP = safeGet(t, 'damage');
    const dRaw = dtRawNP != null ? dtRawNP : daRawNP;
    const d =
      dRaw == null
        ? null
        : validCount(
            dRaw,
            MAX_DAMAGE_TOTAL,
          ); /* DH1519D16-ZEP04 один битый алиас урона строку не стирает: урон неизвестен, как оба битых HU11 */
    // П28NP28-NP09: конфликт алиасов урона — часть подписи канона, порядок дублей avgDamage не решает.
    const aliasConflictNP =
      (dtRawNP != null &&
        daRawNP != null &&
        !(
          validCount(dtRawNP, MAX_DAMAGE_TOTAL) != null &&
          validCount(dtRawNP, MAX_DAMAGE_TOTAL) === validCount(daRawNP, MAX_DAMAGE_TOTAL)
        )) ||
      ((dtRawNP == null) !== (daRawNP == null) &&
        dRaw != null &&
        validCount(dRaw, MAX_DAMAGE_TOTAL) == null); /* DH1519D16-ZEP04 */
    if (!groups.has(cid)) groups.set(cid, []);
    const ownerCurZLZ = ownerKeyZLZ(t); // DH0206D17-ZLZ18
    groups.get(cid).push({
      b,
      w,
      d,
      owner: ownerCurZLZ,
      conflict: aliasConflictNP,
      sig: b + '|' + w + '|' + d + '|' + (aliasConflictNP ? 1 : 0) + '|' + (ownerCurZLZ || ''),
      name: cleanPeriodName(safeGet(t, 'name'), cid),
    }); // П25CC-ON06: имя — часть канона дублей
  }
  for (const [cid, list] of groups) {
    const uniq = [...new Map(list.map((x) => [x.sig, x])).values()];
    // Максимум циклом: spread большого ряда дублей переполняет стек.
    let maxB = 0;
    for (const x of uniq) if (x.b > maxB) maxB = x.b;
    const top = uniq.filter((x) => x.b === maxB);
    // П28OA28DH OA05 (остаток LQ07): комплементарные дубли максимума
    // сливаются по известным полям (null дозаполняется известной
    // копией, чистая копия урона доминирует конфликтную NP09);
    // конфликт известных побед/урона — противоречие, как раньше.
    const wVals = [...new Set(top.map((x) => x.w).filter((v) => v != null))];
    const dVals = [
      ...new Set(
        top
          .filter((x) => !x.conflict)
          .map((x) => x.d)
          .filter((v) => v != null),
      ),
    ];
    const anyD = [...new Set(top.map((x) => x.d).filter((v) => v != null))];
    const ownerValsZLZ = [...new Set(top.map((x) => x.owner).filter(Boolean))];
    const ownerBadZLZ =
      ownerValsZLZ.some((x) => x === 'bad') ||
      ownerValsZLZ.some((x, i) => ownerValsZLZ.slice(i + 1).some((y) => ownerConflictZLZ(x, y)));
    const champ =
      wVals.length <= 1 &&
      dVals.length <= 1 &&
      !ownerBadZLZ /* DH0206D17-ZLZ18 дубли разных владельцев — противоречие */
        ? {
            b: maxB,
            w: wVals.length ? wVals[0] : null,
            d: dVals.length ? dVals[0] : anyD.length === 1 ? anyD[0] : null,
            owner: ownerValsZLZ[0] || null,
            conflict: !dVals.length && top.some((x) => x.conflict),
          }
        : null;
    const dominates =
      champ != null &&
      uniq.every(
        (x) =>
          (x.w == null || champ.w == null || champ.w >= x.w) &&
          (x.d == null || champ.d == null || champ.d >= x.d),
      );
    if (dominates) {
      champ.sig =
        champ.b +
        '|' +
        champ.w +
        '|' +
        champ.d +
        '|' +
        (champ.conflict ? 1 : 0) +
        '|' +
        (champ.owner || ''); // DH0206D17-ZLZ18
      canonTotals.set(cid, champ);
    }
    canonCurrent.set(cid, dominates ? champ.sig : null);
  }
  // П25CC-ON06: имя канона детерминированно из строк канонической подписи: настоящее имя раньше fallback «Танк N», затем лексикографически первое — порядок дублей имя не выбирает.
  for (const [cid, list] of groups) {
    const sig = canonCurrent.get(cid);
    if (sig == null) continue;
    const maxB = canonTotals.get(cid)?.b;
    const names = [
      ...new Set(list.filter((x) => x.sig === sig || x.b === maxB).map((x) => x.name)),
    ].sort(
      (x, y) =>
        (x === 'Танк ' + cid ? 1 : 0) - (y === 'Танк ' + cid ? 1 : 0) ||
        x.localeCompare(y, 'ru', { numeric: true }), // П26DJ-RY10
    );
    if (names.length) canonName.set(cid, names[0]);
  }
  // JD09-230: элементы через safeGet — бросающий геттер индекса не абортит весь период, валидные танки остаются.
  for (const idx of safeKeys(currentList)) {
    if (!/^(0|[1-9]\d*)$/.test(idx)) continue;
    const t = safeGet(currentList, idx);
    if (!t || typeof t !== 'object') continue;
    // Каждое поле читается ровно один раз (snapshot).
    const cid = resolveTankId(t);
    if (!cid || seen.has(cid)) continue;
    // JD08-230: seen только после валидации — битый первый дубль не блокирует валидный второй.
    const battlesTotal = validCount(safeGet(t, 'battles'), MAX_COUNT);
    const winsRaw = safeGet(t, 'wins');
    // JD03-230: отсутствующие wins — null («—»), а не 0/0% как факт.
    let winsTotal = winsRaw == null ? null : validCount(winsRaw, MAX_COUNT);
    // KB13-230: оба алиаса урона присутствуют и расходятся (или один битый) — средний урон неизвестен, а не молча выбранный алиас; равные алиасы — один факт. Один алиас — прежняя семантика.
    const damageTotalRaw = safeGet(t, 'damageTotal');
    const damageAliasRaw = safeGet(t, 'damage');
    let damageConflict =
      (damageTotalRaw != null &&
        damageAliasRaw != null &&
        !(
          validCount(damageTotalRaw, MAX_DAMAGE_TOTAL) != null &&
          validCount(damageTotalRaw, MAX_DAMAGE_TOTAL) ===
            validCount(damageAliasRaw, MAX_DAMAGE_TOTAL)
        )) ||
      ((damageTotalRaw == null) !== (damageAliasRaw == null) &&
        validCount(damageTotalRaw != null ? damageTotalRaw : damageAliasRaw, MAX_DAMAGE_TOTAL) ==
          null); /* DH1519D16-ZEP04 один битый алиас — урон неизвестен и назван, строка цела */
    const damageRaw = damageTotalRaw != null ? damageTotalRaw : damageAliasRaw;
    // DH1349-HU11: оба алиаса битые — урон неизвестен (как отсутствующий), строка с известными боями/победами остаётся, avgDamage null (KB13).
    let damageMissing =
      damageRaw == null ||
      (damageConflict &&
        validCount(damageTotalRaw, MAX_DAMAGE_TOTAL) == null &&
        validCount(damageAliasRaw, MAX_DAMAGE_TOTAL) == null); // JD03-230
    let damageTotal =
      damageConflict && validCount(damageRaw, MAX_DAMAGE_TOTAL) == null
        ? validCount(damageAliasRaw, MAX_DAMAGE_TOTAL) || 0
        : damageRaw == null
          ? 0
          : validCount(damageRaw, MAX_DAMAGE_TOTAL);
    const nameRaw = safeGet(t, 'name');
    if (battlesTotal == null) continue;
    if (winsRaw != null && winsTotal == null) continue;
    if (!damageMissing && damageTotal == null) continue;
    // П27GC-XF05 (остаток UZ07): невозможные победы танка с базой периода названы противоречием, танк не исчезает молча.
    if (winsTotal != null && winsTotal > battlesTotal) {
      if (base[cid]) contradictionSetZEP.add(cid);
      else noteExcludedNoBase(cid, battlesTotal); // П29PN29-PN02
      continue;
    }
    // DH1719-LQ07 + П28OA28DH OA05: строка периода — по слитым тоталам канона; поглощённая каноном копия (известные поля совпадают или отсутствуют) эмитит канон, остальные дубли танк не занимают.
    if (canonCurrent.has(cid)) {
      const canon = canonTotals.get(cid);
      const dRawSig = damageTotalRaw != null ? damageTotalRaw : damageAliasRaw;
      const dForSig = dRawSig == null ? null : validCount(dRawSig, MAX_DAMAGE_TOTAL);
      const absorbed =
        canon != null &&
        battlesTotal === canon.b &&
        (winsTotal == null || winsTotal === canon.w) &&
        (dForSig == null || damageConflict || dForSig === canon.d);
      if (!absorbed) {
        if (canonCurrent.get(cid) == null) {
          seen.add(cid);
          if (!base[cid]) noteExcludedNoBase(cid, battlesTotal); // П29PN29-PN02
        }
        continue;
      }
      winsTotal = canon.w;
      damageConflict = canon.conflict;
      damageMissing = canon.d == null;
      damageTotal = canon.d == null ? 0 : canon.d;
    }
    // DH1349-HU10: валидная строка занимает танк до базы/дельты — дубль после нулевой дельты итог порядком строк не решает (битый первый по-прежнему не блокирует валидный второй, JD08).
    seen.add(cid);
    // JD02-230 + HF04-230: нет базы танка — строки периода нет вовсе: отсутствие во всех снимках не доказывает покупку внутри периода, весь lifetime под подписью периода не выдаётся.
    if (!base[cid]) {
      noteExcludedNoBase(cid, battlesTotal);
      continue;
    } // П29PN29-PN02
    // П28OA28DH OA09 (остаток XF05/UZ07): конфликт алиасов урона назван противоречием, не молчаливым null.
    if (damageConflict) contradictionSetZEP.add(cid);
    // COREB12-230: свежий снимок уже впереди current — current устарел,
    // дельта до неизвестной даты не выдаётся за период до todayStr.
    // DH1554-JR03: частичный поздний снимок (нет b) строку не стирает:
    // противоречие — только известное поле впереди current.
    if (
      latest[cid] &&
      ((latest[cid].b != null && latest[cid].b > battlesTotal) ||
        (latest[cid].w != null && winsTotal != null && latest[cid].w > winsTotal) ||
        (latest[cid].d != null && !damageMissing && !damageConflict && latest[cid].d > damageTotal)) // DH1634-KQ05: конфликт алиасов — урон неизвестен, строка живёт
    ) {
      contradictionSetZEP.add(cid);
      continue;
    }
    const b0 = base[cid];
    // DH0206D17-ZLZ18: база и текущие тоталы разных аккаунтов — названное противоречие, строка периода не считается.
    const ownerRowZLZ = (canonCurrent.has(cid) && canonTotals.get(cid)?.owner) || ownerKeyZLZ(t);
    if (
      b0.ownerConflict ||
      ownerConflictZLZ(ownerRowZLZ, b0.owner) ||
      (latest[cid] && ownerConflictZLZ(ownerRowZLZ, latest[cid].owner))
    ) {
      contradictionSetZEP.add(cid);
      continue;
    }
    if (b0.b == null) {
      noteExcludedNoBase(cid, battlesTotal);
      continue;
    } // DH1114-FJ06 + П29PN29-PN02: база боёв неизвестна — не lifetime, исключение названо
    const battles = battlesTotal - b0.b;
    if (battles < 0) contradictionSetZEP.add(cid); // П26EK-UZ07 база впереди тоталов
    // П28NP28-NP10: прыжок побед/урона (или откат побед) при нулевой дельте боёв — названное противоречие, не честное «не играл».
    if (
      battles === 0 &&
      ((winsTotal != null && b0.w != null && winsTotal !== b0.w) ||
        (!damageMissing && !damageConflict && b0.d != null && damageTotal > b0.d))
    )
      contradictionSetZEP.add(cid);
    if (battles <= 0) continue;
    // IY08-230: победы/урон «назад» — противоречие снимков: честный null, а не выдуманные 0%. KT09-230: неизвестная (null) база побед/урона — тоже null, не дельта от нуля.
    const winsDelta = b0.w == null || winsTotal == null ? null : winsTotal - b0.w;
    const winsOk = winsDelta != null && winsDelta >= 0 && winsDelta <= battles;
    if (winsDelta != null && !winsOk) contradictionSetZEP.add(cid); // П27GC-XF05 дельта побед вне боёв периода — противоречие названо, wins/winrate null
    const damageDelta = b0.d == null || damageMissing ? null : damageTotal - b0.d;
    // П28JA-ZQ05 (класс XF05/UZ07): откат/абсурд урона периода назван противоречием, как невозможные победы, а не молчаливым null. Кап суммарного урона периода — как YZ08: max(20000/бой, 50000).
    const damageCapPeriod = Math.max(20000 * battles, 50000);
    const damageOk =
      !damageConflict && damageDelta != null && damageDelta >= 0 && damageDelta <= damageCapPeriod;
    if (damageDelta != null && !damageConflict && !damageOk) contradictionSetZEP.add(cid);
    rows.push({
      tankId: ((v) => {
        const t =
          typeof v === 'bigint'
            ? v.toString()
            : typeof v === 'number' && Number.isInteger(v)
              ? BigInt(v).toString()
              : typeof v === 'string'
                ? v.trim()
                : String(v);
        const c = /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : t;
        const n = Number(c);
        return Number.isSafeInteger(n) && String(n) === c ? n : c;
      })(cid), // JD07-230: id числом, огромный — точной строкой
      name: canonName.get(cid) || cleanPeriodName(nameRaw, cid), // П25CC-ON06
      battles,
      wins: winsOk ? winsDelta : null,
      // CD-HA04: поражение не округляется в 100, победа — в 0 (класс FP04/GR08).
      winrate:
        winsOk && battles >= MIN_BATTLES_FOR_WINRATE
          ? (() => {
              // П26DW-TJ03: точное half-up, как карьера exe.
              const v =
                Number(
                  (10000n * BigInt(winsDelta) * 2n + BigInt(battles)) / (2n * BigInt(battles)),
                ) / 100;
              return winsDelta < battles && v >= 100 ? 99.99 : winsDelta > 0 && v <= 0 ? 0.01 : v;
            })()
          : null,
      // JD04-230 + П28JA-ZQ05: кап периода max(20000/бой, 50000) — 1e12 урона за бой не факт, честный бой 30000 — факт.
      avgDamage: damageOk ? Math.round(damageDelta / battles) : null,
    });
  }
  const contradictionTanks = contradictionSetZEP.size; /* DH1519D16-ZEP09 */
  rows.sort(
    (a, b) =>
      b.battles - a.battles ||
      String(a.name).localeCompare(String(b.name), 'ru', { numeric: true }) ||
      // П26DN-SI02: финальный тай-брейк по tankId — равные имя и бои не перетасовываются от порядка входа (был только в комментарии).
      ((x, y) => {
        const s = (v) => {
          const t =
            typeof v === 'bigint'
              ? v.toString()
              : typeof v === 'number' && Number.isInteger(v)
                ? BigInt(v).toString()
                : typeof v === 'string'
                  ? v.trim()
                  : '';
          return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
        };
        const sx = s(x),
          sy = s(y);
        return sx === sy
          ? 0
          : !sx
            ? 1
            : !sy
              ? -1
              : sx.length !== sy.length
                ? sx.length - sy.length
                : sx < sy
                  ? -1
                  : 1;
      })(a.tankId, b.tankId),
  ); // DH1634-KQ06
  // IY06-230: limit=0 — ноль строк; отрицательный/мусорный — дефолт 8.
  const limCanon =
    typeof limit === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(limit.trim())
      ? Number(limit.trim().replace(',', '.'))
      : typeof limit === 'bigint' && limit >= 0n
        ? Number(limit > 1000n ? 1000n : limit)
        : limit;
  const lim =
    Number.isSafeInteger(limCanon) && limCanon >= 0
      ? Math.min(1000, limCanon)
      : 8; /* DH2306D16-ZKC05 limit строкой/BigInt тем же каноном, что days */
  return {
    days,
    available: true,
    baseDate,
    shortHistory,
    baseGap,
    baseGapDays,
    intradayUnknown,
    exact: !shortHistory && !baseGap && !intradayUnknown,
    // JD06-230: тихое усечение запрещено — сколько строк всего/отрезано.
    truncated: rows.length > lim,
    // П25CC-ON04: танки базового снимка, отсутствующие в текущем списке (например топ-6 вместо всей техники), — названное усечение области. П25CU-QL05: конфликтный дубль базового танка — тоже названное усечение области.
    scopeTruncated:
      contradictionTanks > 0 ||
      Object.keys(base).some(
        (cid) => (!canonCurrent.has(cid) && !seen.has(cid)) || canonCurrent.get(cid) === null,
      ),
    contradiction: contradictionTanks > 0,
    contradictionTanks,
    excludedNewTanks,
    excludedLifetimeBattles,
    totalRows: rows.length,
    rows: rows.slice(0, lim),
  };
}

function perTankPeriods(snaps, current, daysList, todayStr, limit) {
  const list = (() => {
    if (!Array.isArray(daysList)) return [30, 90, 365];
    const len = safeGet(daysList, 'length');
    const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, 16) : 0;
    if (!n) return [30, 90, 365];
    const out = [];
    for (let i = 0; i < n; i++) out.push(safeGet(daysList, i));
    return out;
  })(); /* DH2306D16-ZKC06 геттер элемента и кап списка периодов 16 */
  // ПDH0859-WR04: снимки материализуются одним проходом (b/w/d читаются один раз), периоды дальше работают по plain-копии, не пересканируют вход.
  const plain = {};
  for (const date of safeKeys(snaps || {})) {
    const day = safeGet(snaps, date);
    if (!day || typeof day !== 'object') {
      plain[date] = day;
      continue;
    }
    const plainDay = {};
    for (const id of safeKeys(day)) {
      const v = safeGet(day, id);
      plainDay[id] =
        v && typeof v === 'object'
          ? {
              b: safeGet(v, 'b'),
              w: safeGet(v, 'w'),
              d: safeGet(v, 'd'),
              // P3 01:24: все формы метки владельца, что признаёт страж, включая snake_case и метку дня, переживают материализацию.
              accountId: safeGet(v, 'accountId') ?? safeGet(day, 'accountId'),
              account_id: safeGet(v, 'account_id') ?? safeGet(day, 'account_id'),
              ownerAccountId: safeGet(v, 'ownerAccountId') ?? safeGet(day, 'ownerAccountId'),
              owner_account_id: safeGet(v, 'owner_account_id') ?? safeGet(day, 'owner_account_id'),
              region: safeGet(v, 'region') ?? safeGet(day, 'region'),
              ownerRegion: safeGet(v, 'ownerRegion') ?? safeGet(day, 'ownerRegion'),
              owner_region: safeGet(v, 'owner_region') ?? safeGet(day, 'owner_region'),
            } // DH0206D17-ZLZ18 владелец переживает материализацию
          : v;
    }
    plain[date] = plainDay;
  }
  return list.map((days) => perTankPeriod(plain, current, days, todayStr, limit));
}

module.exports = { MIN_BATTLES_FOR_WINRATE, stateAt, perTankPeriod, perTankPeriods };
