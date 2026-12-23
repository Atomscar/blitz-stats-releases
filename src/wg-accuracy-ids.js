// wg-accuracy-ids.js — канонические id/даты/ключи боёв для wg-accuracy.js
// (FV02/FV06/FV09 + HT17-21), вынесено ради ratchet ≤600 строк модулей.
// Локальные num/counter: та же семантика, что в wg-accuracy-extra.js
// (числовая строка — число, -0 -> +0), без цикла require extra<->ids.
const { strictIsoMs } = require('./strict-num230.js');
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? (v === 0 ? 0 : v) : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v);
    return Number.isFinite(n) ? (n === 0 ? 0 : n) : null;
  }
  return null;
}
function counter(v) {
  const n = num(v);
  return n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
function safeField(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function safeCounter(o, k) {
  return counter(safeField(o, k));
} // IT14
function foreignOwnerRow(row, owner) {
  // П28NS28-NS04: явная метка владельца строки обязана совпасть с
  // владельцем потребителя (пара ID+регион); legacy без меток — своя,
  // метка без известного владельца не доказана и вне рекордов/серий.
  if (!row || typeof row !== 'object') return false;
  const given = (v) => v != null && v !== '';
  // DH0109D17-ZLO01: ВСЕ формы ID и региона строки и владельца, не первая:
  // конфликт форм (свой accountId + чужой ownerAccountId) — чужая строка.
  const idRaws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeField(row, k))
    .filter(given);
  const regRaws = ['region', 'ownerRegion', 'owner_region']
    .map((k) => safeField(row, k))
    .filter((v) => given(v) && String(v).trim() !== '');
  if (!idRaws.length && !regRaws.length) return false;
  const canonA = (v) => {
    /* DH1749D16-ZGD04 один канон ID владельца: '+7', '007', '7.0' — тот же аккаунт, как соседние каноны */
    const t = typeof v === 'string' ? v.trim() : v;
    const n = typeof t === 'string' && /^[+]?\d+(\.(?:0|00|0{4,}))?$/.test(t) ? Number(t) : t;
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };
  const canonR = (v) => {
    const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
  };
  const o = owner && typeof owner === 'object' ? owner : {};
  const ownIdRaws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeField(o, k))
    .filter(given);
  const ownRegRaws = ['region', 'ownerRegion', 'owner_region']
    .map((k) => safeField(o, k))
    .filter((v) => given(v) && String(v).trim() !== '');
  if (!ownIdRaws.length && !ownRegRaws.length) return true;
  const ownIds = new Set(ownIdRaws.map(canonA));
  const ownRegs = new Set(ownRegRaws.map(canonR));
  if (ownIds.size > 1 || ownRegs.size > 1) return true; // владелец сам в конфликте форм
  const ownId = ownIdRaws.length ? canonA(ownIdRaws[0]) : null;
  const ownReg = ownRegRaws.length ? canonR(ownRegRaws[0]) : null;
  if (idRaws.some((v) => canonA(v) == null || ownId == null || canonA(v) !== ownId)) return true;
  return (
    regRaws.some((v) => !canonR(v) || (ownReg != null && canonR(v) !== ownReg)) ||
    new Set(regRaws.map(canonR)).size > 1
  );
}

// Baseline только канонические tankId: мусорный ключ ('abc') — не
// танк и не rollback.
function canonicalTankMap(prev) {
  const out = {};
  // HT21: валидный '01' побеждает мусорный '1' (логика — canonicalEntries).
  // KPR7-CANON: запись-объект копируется, а не отдаётся ссылкой на
  // исходный снимок — мутация канонической карты не отравляет baseline.
  for (const [id, entry] of canonicalEntries(prev)) {
    const v = entry.v;
    out[String(id)] = v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : v;
  }
  return out;
}

// ISO-префикс даты обязан существовать: 2026-02-31 не rollover на
// 2026-03-03. Не-ISO строка здесь не отклоняется (решает вызывающий).
function isoDatePrefixValid(s) {
  // GP05-230: не-строка (число/null/Symbol) — не дата, без throw;
  // не-ISO строка по-прежнему решает вызывающий (true).
  if (typeof s !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return true;
  // GJ17: ISO-дата с мусорным хвостом ('2026-01-01XYZ') — не дата;
  // допустим только полный ISO: дата [T/space время [зона]].
  // KT01-230: строчные t/z — валидный ISO-8601, не мусорный хвост.
  const dm =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|([+-])(\d{2})(?::?(\d{2}))?)?)?$/.exec(
      s,
    );
  if (!dm) return false;
  // HT22: offset зоны как в normalizeDate (CI28): +99:99 — не дата.
  if (dm[8] != null) {
    const oh = Number(dm[9]);
    const om = dm[10] == null ? 0 : Number(dm[10]); // IT11: offset +14 без минут
    if (om > 59 || oh > 14 || (oh === 14 && om > 0)) return false;
    if (dm[8] === '-' && (oh > 12 || (oh === 12 && om > 0))) return false;
  }
  const probe = new Date(Date.UTC(2000, +dm[2] - 1, +dm[3]));
  probe.setUTCFullYear(+dm[1]); // GJ17: год 0099 не превращается в 1999
  const calOk =
    probe.getUTCFullYear() === +dm[1] &&
    probe.getUTCMonth() === +dm[2] - 1 &&
    probe.getUTCDate() === +dm[3];
  const timeOk = dm[4] == null || (+dm[4] < 24 && +dm[5] < 60 && (dm[6] == null || +dm[6] < 60));
  return calOk && timeOk;
}

// Id достижения: положительный канонический номер ('01' = 1) или
// строковый id WG (medal_warrior); ''/-5 — мусор, null.
const RESERVED_ACHIEVEMENT_IDS = new Set([
  'constructor',
  'prototype',
  '__proto__',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);
function achievementId(v) {
  const raw = typeof v === 'string' ? v.trim() : v;
  const n = counter(raw);
  if (n != null && n > 0) return n;
  // GP04-230: строковый id WG ограничен и не прототипный ключ:
  // 'constructor'/100k символов — не достижение.
  return typeof raw === 'string' &&
    raw.length <= 64 &&
    !RESERVED_ACHIEVEMENT_IDS.has(raw) &&
    /^[A-Za-z][A-Za-z0-9_-]*$/.test(raw)
    ? raw
    : null;
}

// KB04b-230: винрейт достижим целыми победами при своём округлении
// (50% на 1 бое невозможен; 66,67 на 12 боях — ок).
function wrReachable(wr, battles) {
  if (typeof wr !== 'number' || !Number.isFinite(wr) || !battles) return false;
  // KT03-230: экспоненциальная запись (1e-7) — десятичные знаки из
  // мантиссы минус экспонента, а не «нет точки -> допуск 0.5».
  const parts = String(wr).split(/[eE]/);
  const frac = parts[0].split('.')[1];
  const decimals = Math.max(0, (frac ? frac.length : 0) - (parts[1] ? Number(parts[1]) : 0));
  const tol = 0.5 * 10 ** -Math.min(decimals, 10) + 1e-9;
  const wins = Math.round((wr * battles) / 100);
  return wins >= 0 && wins <= battles && Math.abs((100 * wins) / battles - wr) <= tol;
}
function pct2(wins, battles) {
  const w = counter(wins);
  const b = counter(battles);
  if (w == null || !b || w > b) return null; // невозможное → «—», не clamp
  // ПET5-230 (ET20): точное half-up BigInt, как session230.pctExact.
  const n = 10000n * BigInt(w);
  const d = BigInt(b);
  return Number((n % d) * 2n >= d ? n / d + 1n : n / d) / 100;
}
// HT17-21: канонические tankId с обеих сторон ('01' = 1); при дубле
// валидная запись побеждает мусорную, точный ключ — при равенстве.
function canonicalEntries(map) {
  const out = new Map();
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
  let keys;
  try {
    keys = Object.keys(map);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return out;
  }
  for (const id of keys) {
    if (!/^\d+$/.test(id)) continue;
    const n = Number(id);
    if (!Number.isSafeInteger(n) || n <= 0) continue;
    let v;
    try {
      v = map[id];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      continue;
    }
    let score = 0;
    try {
      score =
        v && typeof v === 'object' && !Array.isArray(v)
          ? safeCounter(v, 'battles') != null
            ? 2
            : 1
          : 0;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    const prev = out.get(n);
    if (!prev || score > prev.score || (score === prev.score && id === String(n))) {
      out.set(n, { v: v, score: score });
    }
  }
  return out;
}
function tankBattleDiff(prev, cur) {
  const rows = [];
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return rows;
  const before = canonicalEntries(prev);
  for (const [id, entry] of canonicalEntries(cur)) {
    const c = entry.v && typeof entry.v === 'object' ? entry.v : null;
    if (!c) continue;
    const baselineMissing = !before.has(id);
    const p = baselineMissing ? {} : before.get(id).v;
    if (!p || typeof p !== 'object') continue;
    const curBattles = safeCounter(c, 'battles');
    const prevBattles = baselineMissing ? 0 : safeCounter(p, 'battles');
    if (curBattles == null || prevBattles == null) continue;
    const db = curBattles - prevBattles;
    if (db <= 0) continue;
    rows.push({
      tankId: id,
      battles: db,
      lastBattleTime: safeCounter(c, 'lastBattleTime'),
      prevLastBattleTime: baselineMissing ? null : safeCounter(p, 'lastBattleTime'),
      baselineMissing,
    });
  }
  rows.sort(
    (a, b) =>
      b.battles - a.battles ||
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
  );
  return rows;
}
function hasTankRollback(prev, cur) {
  if (!prev || typeof prev !== 'object' || !cur || typeof cur !== 'object') return false;
  const curMap = canonicalEntries(cur);
  for (const [id, entry] of canonicalEntries(prev)) {
    if (!curMap.has(id)) return true; // танк исчез из снимка
    const p = entry.v && typeof entry.v === 'object' ? entry.v : null;
    const cRaw = curMap.get(id).v;
    const c = cRaw && typeof cRaw === 'object' ? cRaw : null;
    if (!p || !c) return true;
    const pb = safeCounter(p, 'battles');
    const cb = safeCounter(c, 'battles');
    if (pb != null && cb == null) return true;
    const pt = safeCounter(p, 'lastBattleTime');
    const ct = safeCounter(c, 'lastBattleTime');
    if ((pb != null && cb != null && cb < pb) || (pt != null && ct != null && ct < pt)) return true;
  }
  return false;
}
// DH0206D17-ZLZ16: метки владельца двух строк конфликтуют — это
// разные аккаунты/регионы, дублем друг друга записи не являются.
function ownerPairConflictZLZ(a, b) {
  const labeled = (o) =>
    o &&
    typeof o === 'object' &&
    [
      'accountId',
      'account_id',
      'ownerAccountId',
      'owner_account_id',
      'region',
      'ownerRegion',
      'owner_region',
    ].some((k) => {
      const v = safeField(o, k);
      return v != null && v !== '';
    });
  if (!labeled(a) || !labeled(b)) return false;
  return foreignOwnerRow(a, b) || foreignOwnerRow(b, a);
}
function battleEntryKey(rawEntryZLZ) {
  if (!rawEntryZLZ || typeof rawEntryZLZ !== 'object') return null;
  // DH0206D17-ZLZ16: поля ключом читаются один раз через safeField.
  const e = Object.fromEntries(
    ['battles', 'careerBattles', 'tankId', 'tank', 'lastBattleTime', 'at'].map((k) => [
      k,
      safeField(rawEntryZLZ, k),
    ]),
  );
  const battles = e.battles == null ? 1 : counter(e.battles);
  if (battles == null || battles <= 0 || battles > 10000000) return null;
  if (e.careerBattles != null) {
    const career = counter(e.careerBattles);
    // HT09: карьера меньше боёв записи — невозможная комбинация.
    return career != null && career >= battles && career <= 10000000
      ? 'career|' + battles + '|' + career
      : null;
  }
  // DM20-230: tank — safe-int/строка без разделителя; объект — null.
  const tankRaw = e.tankId != null ? e.tankId : e.tank;
  const badCh = (ch) =>
    ch === '|' ||
    ch.codePointAt(0) < 32 ||
    (ch.codePointAt(0) >= 127 && ch.codePointAt(0) <= 159) ||
    /\p{Cf}/u.test(ch);
  let tank = '';
  if (tankRaw != null && tankRaw !== '') {
    if (Number.isSafeInteger(tankRaw) && tankRaw > 0) tank = String(tankRaw);
    else if (
      typeof tankRaw === 'string' &&
      tankRaw.trim() &&
      tankRaw.trim().length <= 128 &&
      ![...tankRaw].some(badCh)
    ) {
      // FJ10-230: числовая строка — канонический положительный id:
      // '0'/'-5' не ключ, '007' тот же танк, что 7.
      const trimmed = tankRaw.trim();
      if (/^[+-]?\d+(\.(?:0|00|0{4,}))?$/.test(trimmed)) {
        // IT10: '7.0' = 7
        // HT12: '+7' — тот же танк, что 7.
        const n = counter(String(Number(trimmed)));
        if (n == null || n <= 0) return null;
        tank = String(n);
      } else tank = trimmed;
    } else return null;
  }
  const stamp = e.lastBattleTime != null ? e.lastBattleTime : e.at;
  if (stamp == null) return null;
  // ПET2-230 (ET05/ET06): один момент — один ключ: ISO с offset,
  // epoch-ms и epoch-sec нормализуются к epoch-ms.
  const stampNum = num(stamp);
  // HT10/11: метка вне 2010..2100 — не ключ (0.001 и 1e20 не бои).
  const plausibleMs = (ms) => ms >= Date.UTC(2010, 0, 1) && ms <= Date.UTC(2100, 0, 1);
  if (stampNum != null) {
    if (stampNum <= 0) return null;
    const ms = stampNum < 1e11 ? Math.round(stampNum * 1000) : Math.round(stampNum);
    return plausibleMs(ms) ? [tank, battles, ms].join('|') : null;
  }
  if (typeof stamp === 'string' && stamp.trim()) {
    const s = stamp.trim();
    if (!isoDatePrefixValid(s)) return null; // FV02: без rollover
    // KT02-230: время без зоны неоднозначно — Date.parse взял бы
    // локальную зону машины, и ключ dedupe зависел бы от неё. Дата
    // без времени детерминирована (UTC-полночь), она допустима.
    if (/[Tt ]\d{2}:\d{2}/.test(s) && !/([Zz]|[+-]\d{2}(:?\d{2})?)$/.test(s)) return null;
    const ms = Date.parse(s.replace(/([+-]\d{2})$/, '$1:00')); // IT11
    if (Number.isFinite(ms) && plausibleMs(ms)) return [tank, battles, ms].join('|');
  }
  return null;
}
function isDuplicateBattle(history, entry) {
  const key = battleEntryKey(entry);
  if (!Array.isArray(history)) return false;
  // DH0206D17-ZLZ16: запись чужого владельца дублем текущего не является.
  if (key && history.some((e) => !ownerPairConflictZLZ(e, entry) && battleEntryKey(e) === key))
    return true;
  // П29RH29-RH05: ручная запись того же боя, уже учтённого по дельте API
  // (ключи разных форм), — дубль: один бой, тот же исход и урон, время рядом,
  // танк не противоречит. Иначе журнал двоится и следующий бой гасит сессию.
  const cross = (rawA, rawB) => {
    if (!rawA || !rawB || typeof rawA !== 'object' || typeof rawB !== 'object') return false;
    if (ownerPairConflictZLZ(rawA, rawB)) return false; // DH0206D17-ZLZ16 чужой аккаунт/регион
    const snap = (o) =>
      Object.fromEntries(
        ['battles', 'source', 'wins', 'damage', 'at', 'tank', 'tankId', 'tank_id'].map((k) => [
          k,
          safeField(o, k),
        ]),
      );
    const a = snap(rawA);
    const b = snap(rawB);
    if (counter(a.battles) !== 1 || counter(b.battles) !== 1) return false;
    const src = [a.source, b.source];
    if (!src.includes('api') || !src.includes('manual')) return false;
    if (counter(a.wins) == null || counter(a.wins) !== counter(b.wins)) return false;
    if (num(a.damage) == null || num(a.damage) !== num(b.damage)) return false;
    const ta = strictIsoMs(a.at),
      tb = strictIsoMs(b.at);
    if (ta == null || tb == null || Math.abs(ta - tb) > 15 * 60 * 1000) return false;
    // DH0206D17-ZLZ16: тёзка с другим tankId — другой танк, не дубль.
    const tankIdsZLZ = (o) =>
      new Set([o.tankId, o.tank_id].map((v) => counter(v)).filter((v) => v != null && v > 0));
    const idsA = tankIdsZLZ(a);
    const idsB = tankIdsZLZ(b);
    if (idsA.size > 1 || idsB.size > 1) return false;
    if (idsA.size && idsB.size && [...idsA][0] !== [...idsB][0]) return false;
    const tankA = typeof a.tank === 'string' ? a.tank.trim().toLowerCase() : '';
    const tankB = typeof b.tank === 'string' ? b.tank.trim().toLowerCase() : '';
    return !tankA || !tankB || tankA === tankB;
  };
  return history.some((e) => cross(e, entry));
}
function missedBattlesAggregate(history, owner) {
  let battles = 0;
  let wins = 0;
  let damage = 0;
  let entries = 0;
  let winsKnown = true;
  let damageKnown = true;
  let contradiction = null;
  const seenMissedZLZ = new Set(); // DH0206D17-ZLZ15 повторный импорт записи
  for (const rawEntryZLZ of Array.isArray(history) ? history : []) {
    if (foreignOwnerRow(rawEntryZLZ, owner)) continue; // П28NS28-NS04 чужие пропущенные бои текущему не считаются
    const e =
      rawEntryZLZ && typeof rawEntryZLZ === 'object'
        ? Object.fromEntries(
            [
              'battles',
              'wins',
              'damage',
              'at',
              'lastBattleTime',
              'tankId',
              'tank_id',
              'tank',
              'accountId',
              'account_id',
              'ownerAccountId',
              'region',
              'ownerRegion',
            ].map((k) => [k, safeField(rawEntryZLZ, k)]),
          )
        : rawEntryZLZ;
    const b = e ? counter(e.battles) : null; // старый store: battles "3" — число
    if (b == null || b <= 1 || b > 10000000 || !Number.isSafeInteger(battles + b)) continue;
    // DH0206D17-ZLZ15: та же запись (метка+счётчики+танк+владелец)
    // дважды — один импорт, бои не двоятся. Без метки записи не сливаем.
    const stampZLZ = e.at != null ? e.at : e.lastBattleTime;
    if (stampZLZ != null && stampZLZ !== '') {
      const stampMsZLZ = typeof stampZLZ === 'number' ? stampZLZ : Date.parse(stampZLZ);
      const sigZLZ = [
        Number.isFinite(stampMsZLZ) ? stampMsZLZ : String(stampZLZ),
        b,
        counter(e.wins),
        num(e.damage),
        counter(e.tankId) ??
          counter(e.tank_id) ??
          (typeof e.tank === 'string' ? e.tank.trim().toLowerCase() : ''),
        counter(e.accountId) ?? counter(e.account_id) ?? counter(e.ownerAccountId) ?? '',
        typeof e.region === 'string'
          ? e.region.trim().toLowerCase()
          : typeof e.ownerRegion === 'string'
            ? e.ownerRegion.trim().toLowerCase()
            : '',
      ].join('|');
      if (seenMissedZLZ.has(sigZLZ)) continue;
      seenMissedZLZ.add(sigZLZ);
    }
    entries += 1;
    battles += b;
    const w = counter(e.wins);
    if (w == null || w > b) {
      winsKnown = false;
      // HT33: первое противоречие не перезаписывается следующим.
      if (w != null && w > b) contradiction = contradiction || 'wins>battles';
    } else if (Number.isSafeInteger(wins + w)) wins += w;
    else winsKnown = false;
    const d = num(e.damage);
    // CI26: средний урон >20000/бой — битый счётчик, не факт.
    if (d != null && d < 0) contradiction = contradiction || 'damage<0';
    if (d == null || d < 0 || d > Math.max(20000 * b, 50000) || !Number.isSafeInteger(damage + d))
      // П29RH29-RH07 кап агрегата как везде YZ08
      damageKnown = false;
    else damage += d;
  }
  // IT09-230: сумма выше lifetime-капа — не факт.
  if (battles > 10000000) {
    return {
      entries: entries,
      battles: null,
      wins: null,
      damage: null,
      winrate: null,
      avgDamage: null,
      contradiction: contradiction || 'battles-out-of-range',
      label: 'пропущенные бои (записи по несколько боёв)',
    };
  }
  return {
    entries: entries,
    battles: battles,
    // HT32: пустой агрегат — победы/урон неизвестны, не 0.
    wins: entries && winsKnown ? wins : null,
    damage: entries && damageKnown ? damage : null,
    winrate: winsKnown ? pct2(wins, battles) : null,
    avgDamage: damageKnown && battles ? Math.round(damage / battles) : null,
    contradiction: contradiction,
    label: 'пропущенные бои (записи по несколько боёв)',
  };
}
module.exports = {
  canonicalTankMap,
  isoDatePrefixValid,
  achievementId,
  canonicalEntries,
  tankBattleDiff,
  hasTankRollback,
  battleEntryKey,
  isDuplicateBattle,
  missedBattlesAggregate,
  foreignOwnerRow,
  pct2,
  wrReachable,
  safeField,
  safeCounter,
};
