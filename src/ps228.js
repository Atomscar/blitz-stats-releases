// ps228.js — пакет ПС 2.2.8: снимки и периоды. Жалоба 12 Dec 2026 08:47 CET: вчера +7/100,00%/3 056, а все периоды показали одинаковые +7 с 2026-12-11 за 1 день. Причины: 1) база дня
// и снимок сеялись в getState() из устаревшей карьеры кэша до свежего
// запроса — вчерашние бои падали в «сегодня»; 2) снимок дня
// перезаписывался каждым обновлением (end-of-day); 3) смена аккаунта
// стирала снимки, импорт перезаписывал историю; 4) серверные снимки
// не broadcast'ились в UI, статус загрузки не сохранялся.
// Семантика: снимок даты D — счётчики на НАЧАЛО игрового дня D (первое наблюдение) + end* конца дня; начало не затирается обновлениями того же дня. Исключение — heal: свежий ответ доказал, что последний бой
// был до начала сегодняшнего дня, а база ниже карьеры (сид из кэша) —
// база поднимается до карьеры. Legacy-снимки kind:'legacy', exact не дают. Период N дней = карьера минус снимок начала дня (сегодня-(N-1)); нет снимка на границе — ближайший/самый ранний с
// честной подписью базы. Невозможная дельта — null («—») +
// contradiction (Pm228.deltaView), clamp вместо честности нет.
// Чистые функции без Electron/DOM/сети. ПЭК: снимок хранит xp/endXp (старые — null).
const Pm228 = require('./pm228.js');
const { strictNum, strictInt, strictCount, strictPct, normalizeId } = require('./strict-num230.js');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DAYS = 400;

function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const p = s.split('-');
  const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  return d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2];
}
function shiftDate(dateStr, days) {
  const p = String(dateStr).split('-');
  const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
  const pad = (v) => String(v).padStart(2, '0');
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
function dayDiff(from, to) {
  const a = String(from).split('-');
  const b = String(to).split('-');
  return Math.round(
    (Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000,
  );
}
function fmtDate(dateStr) {
  if (!validDate(dateStr)) return String(dateStr || '—');
  const p = dateStr.split('-');
  return p[2] + '.' + p[1] + '.' + p[0];
}
// ПЧИС230: счётчик снимка — целое >= 0; bool/строка/дробный урон = отказ.
function counter(v) {
  return strictCount(v);
}
function ownerMatches(entryAccountId, accountId) {
  if (entryAccountId == null || entryAccountId === '') return true; // legacy без метки — свой
  if (accountId == null) return true;
  return String(entryAccountId) === String(accountId);
}

// Метка времени из будущего (скачок часов/правка) не факт: null,
// иначе она отравляет first/last слияния навсегда.
function cleanInstant(v) {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t > Date.now() + 5 * 60 * 1000) return null;
  return v;
}
function cleanEntry(e, accountId, source) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  if (!validDate(e.date)) return null;
  if (!ownerMatches(e.accountId != null ? e.accountId : e.account_id, accountId)) return null;
  const battles = counter(e.regularBattles != null ? e.regularBattles : e.battles);
  const wins = counter(e.wins);
  const damage = counter(e.damageDealt != null ? e.damageDealt : e.damage);
  if (battles == null || wins == null || damage == null) return null;
  if (wins > battles) return null;
  if (e.xp != null && counter(e.xp) == null) return null;
  if (e.endXp != null && counter(e.endXp) == null) return null;
  if (e.endBattles != null && counter(e.endBattles) == null) return null;
  if (e.endWins != null && counter(e.endWins) == null) return null;
  if (e.endDamage != null && counter(e.endDamage) == null) return null;
  const xp = counter(e.xp);
  let endXp = counter(e.endXp);
  if (endXp != null && xp != null && endXp < xp) return null;
  if (endXp == null) endXp = xp;
  let endBattles = counter(e.endBattles);
  let endWins = counter(e.endWins);
  let endDamage = counter(e.endDamage);
  if (endBattles == null) {
    // Частичный end* без endBattles не выбрасываем молча и не
    // выдумываем бои конца дня — запись противоречива целиком.
    if (endWins != null || endDamage != null) return null;
    endBattles = battles;
    endWins = wins;
    endDamage = damage;
  } else {
    if (endBattles < battles) return null;
    if (endWins == null) endWins = wins;
    if (endDamage == null) endDamage = damage;
    if (endWins < wins || endWins > endBattles || endDamage < damage) return null;
  }
  return {
    date: e.date,
    regularBattles: battles,
    wins: wins,
    damageDealt: damage,
    winrate: battles ? +((100 * wins) / battles).toFixed(2) : null,
    avgDamage: battles ? Math.round(damage / battles) : null,
    accountId: accountId != null ? accountId : e.accountId != null ? e.accountId : null,
    source: source || e.source || 'local',
    kind: e.kind === 'start' ? 'start' : 'legacy',
    firstAt: cleanInstant(e.firstAt),
    lastAt: cleanInstant(e.lastAt),
    endBattles: endBattles,
    endWins: endWins,
    endDamage: endDamage,
    xp: xp,
    endXp: endXp, // ПЭК: опыт снимка (старые снимки — null)
  };
}

function mergeDay(a, b) {
  if (!a) return b;
  if (!b) return a;
  const start =
    b.regularBattles < a.regularBattles ||
    (b.regularBattles === a.regularBattles &&
      (b.wins < a.wins || (b.wins === a.wins && b.damageDealt < a.damageDealt)))
      ? b
      : a;
  const endSrc = b.endBattles > a.endBattles ? b : a;
  // Конец дня — максимум наблюдавшихся счётчиков: start одной записи
  // может быть выше end другой (wins/damage/xp), и пара start+endSrc
  // тогда не проходит собственный cleanEntry. Счётчики только растут.
  const maxOf = (...vals) => {
    const nums = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
    return nums.length ? Math.max(...nums) : null;
  };
  const minOf = (...vals) => {
    const nums = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
    return nums.length ? Math.min(...nums) : null;
  };
  const byInstant = (vals, pickLast) =>
    vals
      .filter(Boolean)
      .sort((x, y) => Date.parse(x) - Date.parse(y))
      .slice(pickLast ? -1 : 0, pickLast ? undefined : 1)[0] || null;
  const sources = new Set([a.source, b.source].filter(Boolean));
  return {
    date: a.date,
    regularBattles: start.regularBattles,
    wins: start.wins,
    damageDealt: start.damageDealt,
    winrate: start.winrate,
    avgDamage: start.avgDamage,
    accountId: start.accountId != null ? start.accountId : endSrc.accountId,
    source: sources.has('local') && sources.has('server') ? 'local+server' : start.source,
    kind: start.kind === 'start' || endSrc.kind === 'start' ? 'start' : 'legacy',
    firstAt: byInstant([a.firstAt, b.firstAt], false),
    lastAt: byInstant([a.lastAt, b.lastAt], true),
    endBattles: maxOf(a.endBattles, b.endBattles, start.regularBattles),
    endWins: maxOf(a.endWins, b.endWins, start.wins),
    endDamage: maxOf(a.endDamage, b.endDamage, start.damageDealt),
    xp: minOf(a.xp, b.xp),
    endXp: maxOf(a.endXp, b.endXp, a.xp, b.xp),
  };
}

// Слияние локальных и серверных: один день — один снимок, чужие не
// подмешиваются, будущие отброшены. Монотонная санитизация с конца:
// снимок со счётчиками выше более позднего (битый сид/правка WG)
// отбрасывается в dropped, а не clamp'ится и не отравляет период.
function mergeHistory(opts) {
  const o = opts || {};
  const accountId = o.accountId != null ? o.accountId : null;
  const today = validDate(o.today) ? o.today : null;
  const byDate = {};
  let foreign = 0;
  const add = (raw, source) => {
    const e = cleanEntry(raw, accountId, source);
    if (!e) {
      if (
        raw &&
        typeof raw === 'object' &&
        validDate(raw.date) &&
        !ownerMatches(raw.accountId != null ? raw.accountId : raw.account_id, accountId)
      )
        foreign++;
      return;
    }
    if (today && e.date > today) return;
    byDate[e.date] = mergeDay(byDate[e.date] || null, e);
  };
  for (const e of Array.isArray(o.local) ? o.local : []) add(e, 'local');
  const srv = o.server;
  if (Array.isArray(srv)) for (const e of srv) add(e, 'server');
  else if (srv && typeof srv === 'object') {
    Object.keys(srv)
      .sort()
      .forEach((d) => {
        const e =
          srv[d] && typeof srv[d] === 'object' ? Object.assign({}, srv[d], { date: d }) : null;
        if (e) add(e, 'server');
      });
  }
  const dates = Object.keys(byDate).sort();
  const kept = [];
  let dropped = 0;
  let next = null;
  for (let i = dates.length - 1; i >= 0; i--) {
    const e = byDate[dates[i]];
    if (
      next &&
      (e.regularBattles > next.regularBattles ||
        e.wins > next.wins ||
        e.damageDealt > next.damageDealt ||
        e.endBattles > next.regularBattles ||
        e.endWins > next.wins ||
        e.endDamage > next.damageDealt ||
        (e.xp != null && next.xp != null && e.xp > next.xp) ||
        (e.endXp != null && next.xp != null && e.endXp > next.xp))
    ) {
      dropped++;
      continue;
    }
    kept.unshift(e);
    next = e;
  }
  // Счётчики — по реально оставшимся снимкам: дубли одного дня и
  // будущие/отброшенные localCount не раздувают.
  return {
    list: kept,
    localCount: kept.filter((e) => e.source === 'local' || e.source === 'local+server').length,
    serverCount: kept.filter((e) => e.source === 'server' || e.source === 'local+server').length,
    dropped: dropped,
    foreign: foreign,
  };
}

function pruneList(list, today, keepDays) {
  const keepIn = strictInt(keepDays);
  const keep = keepIn != null && keepIn > 0 ? keepIn : KEEP_DAYS;
  if (!validDate(today)) return (list || []).slice(-keep);
  const cutoff = shiftDate(today, -(keep - 1));
  // ПЧАС3-230: будущее (скачок часов вперёд и назад) вырезаем, как
  // mergeHistory, иначе slice(-keep) вытесняет настоящие дни.
  return (list || []).filter((e) => e && e.date >= cutoff && e.date <= today).slice(-keep);
}

// Запись наблюдения за день `date`: начало дня сохраняется, конец
// обновляется; healStart поднимает начало до карьеры (см. шапку).
// Вход не мутируется; возвращается новый список.
function recordDay(list, career, date, accountId, opts) {
  const o = opts || {};
  const cur = {
    date: date,
    regularBattles: career ? counter(career.regularBattles) : null,
    wins: career ? counter(career.wins) : null,
    damageDealt: career ? counter(career.damageDealt) : null,
    xp: career ? counter(career.xp) : null,
    accountId: accountId,
    source: 'local',
    kind: 'start',
    firstAt: o.nowIso || null,
    lastAt: o.nowIso || null,
  };
  const entry = cleanEntry(cur, accountId, 'local');
  // Backfill прошлой даты не удаляет более поздние снимки: граница
  // «сегодня» для слияния/обрезки — самая поздняя известная дата.
  const latestKnown = (Array.isArray(list) ? list : []).reduce(
    (m, e) => (e && validDate(e.date) && e.date > m ? e.date : m),
    validDate(date) ? date : '',
  );
  const base = mergeHistory({ local: list, accountId: accountId, today: latestKnown }).list;
  if (!entry) return base;
  const i = base.findIndex((e) => e.date === date);
  if (i < 0) {
    entry.endBattles = entry.regularBattles;
    entry.endWins = entry.wins;
    entry.endDamage = entry.damageDealt;
    entry.endXp = entry.xp;
    base.push(entry);
  } else {
    const old = base[i];
    const healed =
      o.healStart && entry.regularBattles > old.regularBattles
        ? Object.assign({}, entry, { firstAt: old.firstAt || entry.firstAt })
        : old;
    const observed = Object.assign({}, entry, {
      endBattles: entry.regularBattles,
      endWins: entry.wins,
      endDamage: entry.damageDealt,
      endXp: entry.xp,
    });
    base[i] = mergeDay(healed, observed);
    if (o.healStart && entry.regularBattles > old.regularBattles) {
      // Heal: начало дня = карьера (боёв сегодня не было), mergeDay
      // выбрал бы меньшие устаревшие счётчики — ставим явно.
      base[i].regularBattles = entry.regularBattles;
      base[i].wins = entry.wins;
      base[i].damageDealt = entry.damageDealt;
      base[i].winrate = entry.winrate;
      base[i].avgDamage = entry.avgDamage;
      base[i].xp = entry.xp;
      base[i].kind = 'start';
    }
  }
  return pruneList(
    base.sort((a, b) => (a.date < b.date ? -1 : 1)),
    latestKnown,
    o.keepDays,
  );
}

function ensureDailyBase(base, career, today, accountId, opts) {
  const o = opts || {};
  if (!career || typeof career !== 'object' || !validDate(today))
    return { base: base || null, changed: false };
  const cb = counter(career.regularBattles);
  const cw = counter(career.wins);
  const cd = counter(career.damageDealt);
  if (cb == null || cw == null || cw > cb) return { base: base || null, changed: false };
  const baseBattles = base ? counter(base.battles) : null;
  const baseWins = base ? counter(base.wins) : null;
  const valid =
    base &&
    base.date === today &&
    ownerMatches(base.accountId, accountId) &&
    baseBattles != null &&
    baseWins != null &&
    baseWins <= baseBattles &&
    baseBattles <= cb &&
    !(baseBattles === 0 && cb > 0);
  const baseDamage = base ? counter(base.damage) : null;
  // Равные бои при других победах/уроне — устаревшая база: свежий
  // ответ лечит и её, а не только базу ниже карьеры.
  const staleAtEqual =
    o.heal &&
    o.fresh &&
    baseBattles === cb &&
    (baseWins !== cw || (cd != null && baseDamage != null && baseDamage !== cd));
  if (valid && !(o.heal && baseBattles < cb) && !staleAtEqual)
    return { base: base, changed: false };
  return {
    base: {
      date: today,
      accountId: accountId,
      battles: cb,
      wins: cw,
      damage: cd,
      provisional: !o.fresh,
      seededAt: o.nowIso || null,
    },
    changed: true,
  };
}

function deltaFields(cur, base) {
  const pv = Pm228.deltaView(
    { battles: cur.regularBattles, wins: cur.wins, damage: cur.damageDealt },
    { battles: base.regularBattles, wins: base.wins, damage: base.damageDealt },
  );
  return pv;
}

// Период последних `days` игровых дней, включая сегодня.
function periodDelta(list, career, days, today) {
  const daysInt = strictInt(days);
  if (
    !career ||
    typeof career !== 'object' ||
    !validDate(today) ||
    daysInt == null ||
    daysInt < 1 ||
    daysInt > 366
  )
    return { hasData: false, days: days };
  days = daysInt;
  const merged = mergeHistory({ local: list, accountId: career.accountId, today: today }).list;
  if (!merged.length) return { hasData: false, days: days };
  const boundary = shiftDate(today, -(days - 1));
  let base = null;
  for (const e of merged) if (e.date <= boundary) base = e;
  const shortHistory = !base;
  if (!base) base = merged[0];
  const historyDays = Math.max(0, dayDiff(base.date, today));
  const coveredDays = historyDays + 1;
  const exact = !shortHistory && base.date === boundary && base.kind === 'start';
  const pv = deltaFields(career, base);
  const baseLabel = exact
    ? 'с ' + fmtDate(base.date)
    : shortHistory
      ? 'с ' + fmtDate(base.date) + ' · история ' + historyDays + ' дн. — период ещё не накоплен'
      : base.date === boundary
        ? 'с ' + fmtDate(base.date) + ' · снимок старого формата'
        : 'с ' +
          fmtDate(base.date) +
          ' · за ' +
          coveredDays +
          ' дн. (нет снимка на границе периода)';
  return {
    hasData: true,
    days: days,
    date: base.date,
    fromDate: base.date,
    toDate: today,
    boundaryDate: boundary,
    exact: exact,
    shortHistory: shortHistory,
    historyDays: historyDays,
    coveredDays: coveredDays,
    baseLabel: baseLabel,
    battles: pv.battles,
    wins: pv.wins,
    damage: pv.damage,
    winrate: pv.winrate,
    avgDamage: pv.avgDamage,
    winrateDelta:
      pv.winrate != null && strictPct(career.winrate) != null
        ? +(pv.winrate - strictPct(career.winrate)).toFixed(2)
        : null,
    avgDamageDelta:
      pv.avgDamage != null && strictNum(career.avgDamage) != null && career.avgDamage >= 0
        ? pv.avgDamage - career.avgDamage
        : null,
    contradiction: pv.contradiction,
    contradictionNote: pv.note,
  };
}

function rangeDelta(list, career, fromDate, toDate, today) {
  if (
    !career ||
    !validDate(fromDate) ||
    !validDate(toDate) ||
    fromDate > toDate ||
    !validDate(today)
  ) {
    return { hasData: false };
  }
  const merged = mergeHistory({ local: list, accountId: career.accountId, today: today }).list;
  if (!merged.length) return { hasData: false };
  let base = null;
  for (const e of merged) if (e.date <= fromDate) base = e;
  if (!base) return { hasData: false };
  let end = null;
  let endDate = null;
  if (toDate >= today) {
    end = {
      regularBattles: career.regularBattles,
      wins: career.wins,
      damageDealt: career.damageDealt,
    };
    endDate = today;
  } else {
    const after = merged.find((e) => e.date > toDate);
    const onDay = merged.find((e) => e.date === toDate);
    if (after) {
      end = after;
      endDate = shiftDate(after.date, -1);
    } else if (onDay) {
      end = { regularBattles: onDay.endBattles, wins: onDay.endWins, damageDealt: onDay.endDamage };
      endDate = toDate;
    } else return { hasData: false };
  }
  const pv = deltaFields(end, base);
  const exact = base.date === fromDate && base.kind === 'start' && endDate === toDate;
  return {
    hasData: true,
    date: base.date,
    fromDate: base.date,
    toDate: endDate,
    days: Math.max(0, dayDiff(base.date, endDate)) + 1,
    exact: exact,
    baseLabel:
      'с ' + fmtDate(base.date) + ' по ' + fmtDate(endDate) + (exact ? '' : ' (ближайшие снимки)'),
    battles: pv.battles,
    wins: pv.wins,
    damage: pv.damage,
    winrate: pv.winrate,
    avgDamage: pv.avgDamage,
    winrateDelta: null,
    avgDamageDelta: null,
    contradiction: pv.contradiction,
    contradictionNote: pv.note,
  };
}

function dailySeries(list, career, today) {
  const merged = mergeHistory({
    local: list,
    accountId: career ? career.accountId : null,
    today: today,
  }).list;
  const points = [];
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const next = merged[i + 1] || null;
    let end = null;
    let spanDays = 1;
    if (next) {
      end = next;
      spanDays = Math.max(1, dayDiff(cur.date, next.date));
    } else if (career && validDate(today) && cur.date <= today) {
      end = {
        regularBattles: career.regularBattles,
        wins: career.wins,
        damageDealt: career.damageDealt,
      };
      spanDays = Math.max(1, dayDiff(cur.date, today) + (cur.date === today ? 0 : 1));
      if (cur.date === today) spanDays = 1;
    }
    if (!end) continue;
    const pv = deltaFields(end, cur);
    if (pv.contradiction || !pv.battles) continue;
    points.push({
      date: cur.date,
      battles: pv.battles,
      wins: pv.wins,
      damage: pv.damage,
      winrate: pv.winrate,
      avgDamage: pv.avgDamage,
      spanDays: spanDays,
    });
  }
  return points;
}

function explicitOwner(value) {
  if (!value || typeof value !== 'object') return null;
  return normalizeId(value.accountId != null ? value.accountId : value.account_id);
}
function archiveAccount(store, ownerId) {
  const owner = normalizeId(ownerId);
  if (!store || typeof store !== 'object' || owner == null) return false;
  if (
    !store.snapshotsByAccount ||
    typeof store.snapshotsByAccount !== 'object' ||
    Array.isArray(store.snapshotsByAccount)
  )
    store.snapshotsByAccount = {};
  const key = String(owner);
  const prev =
    store.snapshotsByAccount[key] && typeof store.snapshotsByAccount[key] === 'object'
      ? store.snapshotsByAccount[key]
      : {};
  const merged = mergeHistory({
    local: (Array.isArray(prev.snapshots) ? prev.snapshots : []).concat(
      Array.isArray(store.snapshots) ? store.snapshots : [],
    ),
    accountId: owner,
  }).list;
  // Чужие dailyBase/serverSnapshots под новым владельцем не архивируем:
  // владелец обязан совпадать явно.
  const serverSnapshots =
    explicitOwner(store.serverSnapshots) === owner
      ? store.serverSnapshots
      : explicitOwner(prev.serverSnapshots) === owner
        ? prev.serverSnapshots
        : null;
  const dailyBase =
    explicitOwner(store.dailyBase) === owner
      ? store.dailyBase
      : explicitOwner(prev.dailyBase) === owner
        ? prev.dailyBase
        : null;
  store.snapshotsByAccount[key] = {
    snapshots: merged.slice(-400),
    serverSnapshots: serverSnapshots,
    dailyBase: dailyBase,
    lastServerSnapsFetchAt: store.lastServerSnapsFetchAt || prev.lastServerSnapsFetchAt || null,
    archivedAt: Date.now(),
  };
  // ПСКАЛ5-230: cap числа аккаунтов в архиве (LRU по archivedAt,
  // старые записи без метки — по последней дате снимка): переключение
  // аккаунтов (семья/тесты) не растит store без конца (50 аккаунтов ×
  // 400 снимков = 5,2 МБ). Текущий владелец не вытесняется никогда.
  const MAX_ARCHIVED_ACCOUNTS = 5;
  const keys = Object.keys(store.snapshotsByAccount);
  if (keys.length > MAX_ARCHIVED_ACCOUNTS) {
    const stamp = (k) => {
      const entry = store.snapshotsByAccount[k] || {};
      if (typeof entry.archivedAt === 'number') return entry.archivedAt;
      const list = Array.isArray(entry.snapshots) ? entry.snapshots : [];
      const last = list.length ? list[list.length - 1] : null;
      const t = last && last.date ? Date.parse(last.date) : 0;
      return Number.isFinite(t) ? t : 0;
    };
    keys
      .filter((k) => k !== key)
      .sort((a, b) => stamp(a) - stamp(b))
      .slice(0, keys.length - MAX_ARCHIVED_ACCOUNTS)
      .forEach((k) => {
        delete store.snapshotsByAccount[k];
      });
  }
  return true;
}
function restoreAccount(store, accountId) {
  const owner = normalizeId(accountId);
  if (!store || typeof store !== 'object' || owner == null) return false;
  const arch =
    store.snapshotsByAccount &&
    typeof store.snapshotsByAccount === 'object' &&
    !Array.isArray(store.snapshotsByAccount)
      ? store.snapshotsByAccount[String(owner)]
      : null;
  if (!arch || typeof arch !== 'object') return false;
  store.snapshots = mergeHistory({
    local: (Array.isArray(arch.snapshots) ? arch.snapshots : []).concat(
      Array.isArray(store.snapshots) ? store.snapshots : [],
    ),
    accountId: owner,
  }).list;
  if (!store.serverSnapshots && explicitOwner(arch.serverSnapshots) === owner) {
    store.serverSnapshots = arch.serverSnapshots;
  }
  if (!store.dailyBase && explicitOwner(arch.dailyBase) === owner) {
    store.dailyBase = arch.dailyBase;
  }
  if (!store.lastServerSnapsFetchAt && arch.lastServerSnapsFetchAt) {
    store.lastServerSnapsFetchAt = arch.lastServerSnapsFetchAt;
  }
  return true;
}

function mergeImported(existing, imported, accountId) {
  const list = Array.isArray(imported)
    ? imported
    : imported && typeof imported === 'object'
      ? Object.keys(imported)
          .sort()
          .map((d) =>
            imported[d] && typeof imported[d] === 'object'
              ? Object.assign({}, imported[d], { date: d })
              : imported[d],
          )
      : [];
  return mergeHistory({ local: (existing || []).concat(list), accountId: accountId }).list;
}

function snapshotStatus(opts) {
  const o = opts || {};
  const merged = mergeHistory({
    local: o.local,
    server: o.server,
    accountId: o.accountId,
    today: o.today,
  });
  const list = merged.list;
  const first = list.length ? list[0].date : null;
  const last = list.length ? list[list.length - 1].date : null;
  const ageDays = last && validDate(o.today) ? Math.max(0, dayDiff(last, o.today)) : null;
  const info = {
    total: list.length,
    localCount: merged.localCount,
    serverCount: merged.serverCount,
    dropped: merged.dropped,
    foreign: merged.foreign,
    firstDate: first,
    lastDate: last,
    ageDays: ageDays,
    serverState: o.serverState || null,
    serverUpdatedAt: o.serverUpdatedAt || null,
  };
  const range = list.length
    ? 'снимков: ' +
      list.length +
      ' (' +
      fmtDate(first) +
      ' — ' +
      fmtDate(last) +
      ', локальных ' +
      merged.localCount +
      ', серверных ' +
      merged.serverCount +
      ')'
    : 'снимков пока нет';
  if (!list.length) {
    info.status = 'warn';
    info.detail =
      'История периодов пуста: ' +
      range +
      '. Периоды появятся после первого обновления статистики; дальше снимок пишется каждый игровой день.';
    return info;
  }
  if (list.length < 2) {
    info.status = 'warn';
    info.detail =
      'История только началась: ' +
      range +
      '. Периоды честно подписаны датой базы и накопятся по дням.';
    return info;
  }
  if (ageDays != null && ageDays > 2) {
    info.status = 'warn';
    info.detail =
      'Последний снимок устарел (' +
      fmtDate(last) +
      ', ' +
      ageDays +
      ' дн. назад): ' +
      range +
      '. Обновите статистику — снимок сегодняшнего дня запишется сам.';
    return info;
  }
  if (o.serverState === 'error') {
    info.status = 'ok';
    info.detail =
      'Серверные снимки сейчас недоступны, периоды считаются по локальным: ' +
      range +
      '. Последний снимок ' +
      fmtDate(last) +
      '.';
    return info;
  }
  info.status = 'ok';
  info.detail = 'История на месте: ' + range + '. Последний снимок ' + fmtDate(last) + '.';
  return info;
}

module.exports = {
  KEEP_DAYS: KEEP_DAYS,
  validDate: validDate,
  shiftDate: shiftDate,
  dayDiff: dayDiff,
  fmtDate: fmtDate,
  cleanEntry: cleanEntry,
  mergeDay: mergeDay,
  mergeHistory: mergeHistory,
  pruneList: pruneList,
  recordDay: recordDay,
  ensureDailyBase: ensureDailyBase,
  periodDelta: periodDelta,
  rangeDelta: rangeDelta,
  dailySeries: dailySeries,
  archiveAccount: archiveAccount,
  restoreAccount: restoreAccount,
  mergeImported: mergeImported,
  snapshotStatus: snapshotStatus,
};
