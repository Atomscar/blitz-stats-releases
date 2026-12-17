// ps228-core.js — ядро пакета ПС 2.2.8 (распил ps228.js): даты, очистка снимка, слияние дня/истории, обрезка, запись дня, база дня. Чистые функции; ps228.js реэкспортирует API.
// biome-ignore-all format: компактный модуль (лимит 600 строк), как section-p6-main

const { strictInt, strictCount, canonIdValue } = require('./strict-num230.js');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DAYS = 400;

function utcDate(y, m, d) {
  const dt = new Date(0);
  dt.setUTCFullYear(y, m, d); // CM34 год <100 не 19xx, сдвиги через год точны
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}
function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const p = s.split('-');
  const d = utcDate(+p[0], +p[1] - 1, +p[2]);
  return d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2];
}
function shiftDate(dateStr, days) {
  // FY10-230: days-строка не конкатенируется с днём ('13'+'1'=131),
  // битая дата — честный null, а не перекатившаяся дата.
  const shift = strictInt(days);
  if (!validDate(dateStr) || shift == null || Math.abs(shift) > 36600) return null;
  const p = String(dateStr).split('-');
  const d = utcDate(+p[0], +p[1] - 1, +p[2] + shift);
  // JV15-230: год вне 0000–9999 (10000-01-01) — не дата YYYY-MM-DD:
  // сдвиг упирается в границу календаря, а не печатает 5-значный год.
  if (d.getUTCFullYear() > 9999) return '9999-12-31';
  if (d.getUTCFullYear() < 0) return '0000-01-01';
  const pad = (v) => String(v).padStart(2, '0');
  return (
    String(d.getUTCFullYear()).padStart(4, '0') +
    '-' +
    pad(d.getUTCMonth() + 1) +
    '-' +
    pad(d.getUTCDate())
  );
}
function dayDiff(from, to) {
  // JV15-230: невалидная дата (2026-02-31) не перекатывается на
  // март и не даёт NaN/отрицательный span — честный 0.
  if (!validDate(from) || !validDate(to)) return 0;
  const a = String(from).split('-');
  const b = String(to).split('-');
  return Math.round(
    (utcDate(+b[0], +b[1] - 1, +b[2]) - utcDate(+a[0], +a[1] - 1, +a[2])) / 86400000,
  );
}
function fmtDate(dateStr) {
  // JV15-230: сырой ввод в подпись не возвращается (HTML/мусор) — «—».
  if (!validDate(dateStr)) return '—';
  const p = dateStr.split('-');
  return p[2] + '.' + p[1] + '.' + p[0];
}
// ПЧИС230: счётчик снимка — целое >= 0; bool/строка/дробный урон = отказ.
function counter(v) {
  return strictCount(v);
}
// DH1714-LM04: регион — часть идентичности снимка (тот же ID другого
// региона чужой); legacy-запись без региона принимается как своя.
// ПDH0409D16-UV10: регион — только канон eu/na/asia (com — na).
function normRegion(v) { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; } /* DH1906D16-ZHE01 */
/* DH1829D16-ZGP04: один канон владельца снимка/базы/архива — ID из
   четырёх форм, регион из трёх; конфликт форм — карантин записи. */
function ownerCanonPS(value) {
  if (!value || typeof value !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => { try { return value[k]; } catch { return undefined; } })
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const keys = new Set(raws.map((x) => canonIdValue(x)).filter((x) => x != null));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => canonIdValue(x) != null) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => canonIdValue(x) != null)),
  };
}
function regionCanonPS(value) {
  if (!value || typeof value !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['region', 'ownerRegion', 'owner_region']
    .map((k) => { try { return value[k]; } catch { return undefined; } })
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const keys = new Set(raws.map((x) => normRegion(x)).filter(Boolean));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => normRegion(x)) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => normRegion(x))),
  };
}
function ownerMatches(entryAccountId, accountId) {
  if (entryAccountId == null || entryAccountId === '') return true; // legacy без метки — свой
  if (accountId == null || accountId === '') return false; // CM35 помеченный чужой без владельца карьеры
  const a = canonIdValue(entryAccountId); // ПDH0626D16-XD07 канон владельца TL06
  const b = canonIdValue(accountId);
  return a != null && b != null && a === b;
}

// Метка времени из будущего (скачок часов/правка) не факт: null,
// иначе она отравляет first/last слияния навсегда.
function cleanInstant(v) {
  // FY12-230: только канонический ISO с реальной датой: rollover
  // 2026-02-31 и locale-формат 01/01/1970 сырыми в store не живут.
  const m =
    typeof v === 'string'
      ? /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/.exec(v)
      : null;
  if (!m || +m[1] > 23 || +m[2] > 59 || (m[3] != null && +m[3] > 59) || (m[4] && m[4] !== 'Z' && (+m[4].slice(-2) > 59 || +m[4].slice(1, 3) * 60 + +m[4].slice(-2) > (m[4][0] === '+' ? 840 : 720)))) return null; // П28KY28-LB класс: момент только с зоной -12:00..+14:00
  if (!validDate(v.slice(0, 10))) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < Date.UTC(2014, 0, 1) || t > Date.now() + 5 * 60 * 1000)
    return null;
  return new Date(t).toISOString();
}
function cleanEntry(e, accountId, source, region) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  // ES25-230: поля читаются один раз и getter-safe — flip/бросающий
  // геттер (date/firstAt/счётчики) не меняет запись между проверками
  // и не роняет очистку; битое поле — undefined, дальше честный null.
  const raw = {};
  for (const k of [
    'date',
    'accountId',
    'account_id',
    'ownerAccountId', 'owner_account_id', /* DH1829D16-ZGP04 */
    'region', 'ownerRegion', 'owner_region',
    'regularBattles',
    'battles',
    'wins', 'losses', 'endLosses', /* ПDH1246D16-ZCV01 поражения снимка живут сквозь чистку */
    'damageDealt',
    'damage',
    'xp',
    'endXp',
    'endBattles',
    'endWins',
    'endDamage',
    'survived', 'shots', 'hits', 'endSurvived', 'endShots', 'endHits', 'frags', 'endFrags', // DH0929-DR03 + П25BY-OB06 фраги снимка
    'firstAt', 'lastAt', 'tzOffsetMin', 'tzOffsetEndMin', // ПDH0214D16-TM06 пояс снятия; DH1006D16-ZAP01 пояс конца дня отдельно (DST внутри дня)
    'source',
    'kind',
  ]) {
    try {
      raw[k] = e[k];
    } catch (err) {
      raw[k] = undefined;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
    }
  }
  e = raw;
  if (!validDate(e.date)) return null;
  // Конфликт форм владельца — не факт идентичности: запись в
  // карантин, а не штамп первым владельцем (изоляция аккаунтов).
  const entryOwner = ownerCanonPS(e); /* DH1829D16-ZGP04 */
  if (entryOwner.conflict) return null;
  if (!ownerMatches(entryOwner.key, accountId)) return null;
  const entryRegionCanon = regionCanonPS(e);
  if (entryRegionCanon.conflict) return null;
  const entryRegion = entryRegionCanon.key; const queryRegion = normRegion(region);
  if (entryRegion && queryRegion && entryRegion !== queryRegion) return null; // DH1714-LM04 + П24BJ-ND01: неизвестный регион запроса — не чужой, свои снимки по accountId не сносятся
  if (entryRegionCanon.given && !entryRegion && queryRegion) return null; // ПDH0409D16-UV10 мусорный регион не штампуется регионом запроса
  const battles = counter(e.regularBattles != null ? e.regularBattles : e.battles);
  const wins = counter(e.wins);
  const damage = counter(e.damageDealt != null ? e.damageDealt : e.damage);
  if (battles == null || wins == null || damage == null) return null;
  if (wins > battles) return null;
  const losses = counter(e.losses); if ((e.losses != null && losses == null) || (losses != null && wins + losses > battles)) return null; /* ПDH1246D16-ZCV01 wins+losses<=боёв, битые поражения отравляют запись, как wins */
  // CM36: физический кап среднего урона на бой.
  if (damage > Math.max(battles * 20000, battles > 0 ? 50000 : 0)) return null; // П29TQ29-TQ02
  // ПCZ2-230: абсурдный урон на бой — снимок мусор целиком.
  if (damage > Math.max(battles * 20000, battles > 0 ? 50000 : 0)) return null; // П29TQ29-TQ02
  if (e.xp != null && counter(e.xp) == null) return null;
  if (e.endXp != null && counter(e.endXp) == null) return null;
  if (e.endBattles != null && counter(e.endBattles) == null) return null;
  if (e.endWins != null && counter(e.endWins) == null) return null;
  if (e.endLosses != null && counter(e.endLosses) == null) return null; /* ПDH1246D16-ZCV01 */
  if (e.endDamage != null && counter(e.endDamage) == null) return null;
  let xp = counter(e.xp); let frags = counter(e.frags); let endFrags = counter(e.endFrags); if ((e.frags != null && frags == null) || (e.endFrags != null && endFrags == null)) return null; // П25BY-OB06 битые фраги отравляют запись, как survived
  let endXp = counter(e.endXp);
  if (endXp != null && xp != null && endXp < xp) return null;
  let endBattles = counter(e.endBattles);
  let endWins = counter(e.endWins);
  let endLosses = counter(e.endLosses); /* ПDH1246D16-ZCV01 */
  let endDamage = counter(e.endDamage);
  // П27GC-XF07 (остаток HF06/FJ01): отсутствующий конец дня при выросших
  // боях — неизвестно (null), а не начало дня как факт «за N боёв ничего
  // не прибавилось». Подстановка начала допустима только при endBattles===боям.
  const endGrown = endBattles != null && endBattles > battles;
  if (endXp == null && !endGrown) endXp = xp;
  if (endBattles == null) {
    // Частичный end* без endBattles не выбрасываем молча и не
    // выдумываем бои конца дня — запись противоречива целиком.
    if (endWins != null || endDamage != null || endLosses != null) return null; /* ПDH1246D16-ZCV01 частичный end* без endBattles противоречив и по поражениям */
    endBattles = battles;
    endWins = wins;
    endLosses = losses; /* ПDH1246D16-ZCV01 */
    endDamage = damage;
  } else {
    if (endBattles < battles) return null;
    if (endWins == null && !endGrown) endWins = wins;
    if (endDamage == null && !endGrown) endDamage = damage;
    if (endLosses == null && !endGrown) endLosses = losses; /* ПDH1246D16-ZCV01 выросший конец без endLosses — честный null */
    if ((endWins != null && (endWins < wins || endWins > endBattles)) || (endDamage != null && endDamage < damage)) return null;
    if (endLosses != null && ((losses != null && endLosses < losses) || endLosses > endBattles || (endWins != null && endWins + endLosses > endBattles))) return null; /* ПDH1246D16-ZCV01 конец дня: поражения монотонны и wins+losses<=endBattles */
    if (endDamage != null && endDamage > Math.max(endBattles * 20000, endBattles > 0 ? 50000 : 0)) return null; // П29TQ29-TQ02
    if (endDamage != null && endDamage > Math.max(endBattles * 20000, endBattles > 0 ? 50000 : 0)) return null; // П29TQ29-TQ02
  }
  // DH0929-DR03: survived/shots/hits необязательны (старые снимки — null), битые отравляют запись.
  for (const k of ['survived', 'shots', 'hits', 'endSurvived', 'endShots', 'endHits']) if (e[k] != null && counter(e[k]) == null) return null;
  const survived = counter(e.survived), shots = counter(e.shots), hits = counter(e.hits), endSurvived = counter(e.endSurvived) ?? (endGrown ? null : survived), endShots = counter(e.endShots) ?? (endGrown ? null : shots), endHits = counter(e.endHits) ?? (endGrown ? null : hits); // П27GC-XF07 вторичные end* тем же гейтом
  if ((survived != null && survived > battles) || (shots != null && shots > 1000 * battles) || (hits != null && (shots == null || hits > shots))) return null;
  if ((endSurvived != null && (endSurvived > endBattles || (survived != null && endSurvived < survived))) || (endShots != null && (endShots > 1000 * endBattles || (shots != null && endShots < shots))) || (endHits != null && (endShots == null || endHits > endShots || (hits != null && endHits < hits)))) return null;
  // FY11-230 + П24BA-MB07: единый кап xp 20000/бой с серверным модулем,
  // семантика та же — поле в null, снимок целиком не сносится.
  if (xp != null && xp > 10000 * battles) xp = null; if (frags != null && frags > 14 * battles) frags = null; if (endFrags != null && (endFrags > 14 * endBattles /* DH1746D16-ZFZ01/ZFZ02/ZFZ04 */ || (frags != null && endFrags < frags))) endFrags = null; if (endFrags == null && !endGrown) endFrags = frags; // П25BY-OB06 кап фрагов 7/бой — поле в null, снимок жив; П27GC-XF07 выросший конец без endFrags — null
  if (endXp != null && endXp > 20000 * endBattles) endXp = null;
  // ES25-230: невозможный интервал проверяется по сырым валидным
  // инстантам ДО фильтра дня: firstAt позже lastAt — противоречивая
  // запись целиком (честный null), даже если одна метка не из этого
  // дня и фильтр ниже занулил бы её, замаскировав противоречие.
  // Даты не фабрикуются и не переставляются местами.
  // JV22-230: метка не из этого дня (±1 день на часовой пояс) —
  // не факт этого снимка: null, а не 2020 год у дня 2026-го.
  const rawFirstAt = cleanInstant(e.firstAt);
  const rawLastAt = cleanInstant(e.lastAt);
  if (rawFirstAt && rawLastAt && Date.parse(rawFirstAt) > Date.parse(rawLastAt)) return null;
  const tzFirst = Number.isInteger(e.tzOffsetMin) && e.tzOffsetMin >= -720 && e.tzOffsetMin <= 840 ? e.tzOffsetMin : null;
  const tzLast = Number.isInteger(e.tzOffsetEndMin) && e.tzOffsetEndMin >= -720 && e.tzOffsetEndMin <= 840 ? e.tzOffsetEndMin : tzFirst;
  const instantForDay = (iso, tzMin) => {
    if (!iso) return null;
    const localDate = tzMin == null ? iso.slice(0, 10) : new Date(Date.parse(iso) + tzMin * 60000).toISOString().slice(0, 10);
    return Math.abs(dayDiff(e.date, localDate)) <= 1 ? iso : null;
  };
  const firstAt = instantForDay(rawFirstAt, tzFirst);
  const lastAt = instantForDay(rawLastAt, tzLast); const tzEndZAP = Number.isInteger(e.tzOffsetEndMin) && e.tzOffsetEndMin >= -720 && e.tzOffsetEndMin <= 840 ? e.tzOffsetEndMin : null; // DH1006D16-ZAP01
  return {
    date: e.date, regularBattles: battles, wins, losses, damageDealt: damage, /* ПDH1246D16-ZCV01 */
    winrate: battles ? (100 * wins) / battles : null, // П27HI-ZB11 класс: точная дробь, округление не пересекает границу цвета 60%
    avgDamage: battles && damage / battles <= 20000 ? Math.round(damage / battles) : null,
    // ПDO7-230: source — только белый список, accountId — только
    // normalizeId; объект/мегабайт из импорта в store не живёт.
    // Явно переданный битый владелец — 0 (не legacy-null: позже такой
    // снимок не усыновится чужим аккаунтом), отсутствующий — null.
    accountId:
      canonIdValue(accountId) ??
      entryOwner.key ??
      (accountId != null && accountId !== '' ? 0 : null), /* DH1829D16-ZGP04 */
    // П31E-FX07: явный источник слияния объединяется с сохранённым
    // провенансом записи, а не затирает local+server одним local.
    source: (() => {
      const parts = new Set(
        [source, e.source]
          .filter((s) => ['local', 'server', 'local+server'].includes(s))
          .flatMap((s) => s.split('+')),
      );
      return parts.has('local') && parts.has('server')
        ? 'local+server'
        : parts.has('server')
          ? 'server'
          : 'local';
    })(),
    kind: e.kind === 'start' ? 'start' : 'legacy', firstAt, lastAt, tzOffsetMin: Number.isInteger(e.tzOffsetMin) && e.tzOffsetMin >= -720 && e.tzOffsetMin <= 840 ? e.tzOffsetMin : null, ...(tzEndZAP != null ? { tzOffsetEndMin: tzEndZAP } : {}), ...(entryRegion || queryRegion ? { region: entryRegion || queryRegion } : {}), // ПDH0214D16-TM06 DH1006D16-ZAP01 Ф31: регион снимка не теряется в комментарии
    endBattles, endWins, endLosses, endDamage, xp, /* ПDH1246D16-ZCV01 */
    endXp: endXp, // ПЭК: опыт снимка (старые снимки — null)
    survived, shots, hits, endSurvived, endShots, endHits, frags, endFrags, // П25BY-OB06
  };
}

function mergeDay(aRaw, bRaw) {
  // JV06-230: сырые невозможные записи в слияние не попадают —
  // каждая сторона сначала проходит cleanEntry (белый список
  // source, пересчёт winrate, мусорные метки в null); невозможная
  // сторона отбрасывается, а не склеивается с валидной.
  const cleanSide = (e) =>
    e && typeof e === 'object'
      ? cleanEntry(e, ownerCanonPS(e).key, undefined, regionCanonPS(e).key) /* DH1829D16-ZGP04 */
      : null;
  const a = cleanSide(aRaw);
  const b = cleanSide(bRaw);
  if (!a) return b;
  if (!b) return a;
  // ES06: разные даты/владельцы не склеиваются в один день.
  if (a.date !== b.date) return a;
  const ownerA = canonIdValue(a.accountId); // ПDH0626D16-XD07
  const ownerB = canonIdValue(b.accountId);
  if (ownerA != null && ownerB != null && ownerA !== ownerB) return a;
  if (a.region && b.region && a.region !== b.region) return a; // DH1714-LM04
  // П24BJ-ND04: начало дня — первое наблюдение; позднее меньшее начало
  // не переписывает. Минимум — только без меток у одной из сторон.
  const start = a.firstAt && b.firstAt
    ? (Date.parse(b.firstAt) < Date.parse(a.firstAt) ? b : a)
    : (b.regularBattles < a.regularBattles || (b.regularBattles === a.regularBattles && (b.wins < a.wins || (b.wins === a.wins && b.damageDealt < a.damageDealt))) ? b : a);
  const endSrc = b.endBattles > a.endBattles || (b.endBattles === a.endBattles && b.lastAt && (!a.lastAt || Date.parse(b.lastAt) > Date.parse(a.lastAt))) ? b : a;
  // Конец дня — целое наблюдение с максимальными endBattles (при равных
  // — позднее по lastAt): поля разных записей максимумом не склеиваются,
  // иначе пара wins+damage фабрикуется. Конец ниже начала при выросших
  // боях — честный null поля ниже, не подмена чужим максимумом.
  const byInstant = (vals, pickLast) =>
    vals
      .filter(Boolean)
      .sort((x, y) => Date.parse(x) - Date.parse(y))
      .slice(pickLast ? -1 : 0, pickLast ? undefined : 1)[0] || null;
  const sources = new Set([a.source, b.source].filter(Boolean).flatMap((s) => String(s).split('+'))); // П31E-FX07 провенанс local+server не теряется при повторном слиянии
  const merged = {
    date: a.date, regularBattles: start.regularBattles, wins: start.wins, losses: start.losses, damageDealt: start.damageDealt, winrate: start.winrate, avgDamage: start.avgDamage, /* ПDH1246D16-ZCV01 начало дня несёт поражения одной записи */
    accountId: start.accountId != null ? start.accountId : endSrc.accountId, ...(start.region || endSrc.region ? { region: start.region || endSrc.region } : {}),
    source: sources.has('local') && sources.has('server') ? 'local+server' : start.source,
    kind: start.kind === 'start' && endSrc.kind === 'start' ? 'start' : 'legacy', // CM37
    firstAt: byInstant([a.firstAt, b.firstAt], false), lastAt: byInstant([a.lastAt, b.lastAt], true), tzOffsetMin: (a.firstAt && b.firstAt ? (Date.parse(b.firstAt) < Date.parse(a.firstAt) ? b : a) : a.firstAt ? a : b.firstAt ? b : start).tzOffsetMin ?? null, // ПDH0214D16-TM06 пояс следует за firstAt
    endBattles: endSrc.endBattles, endWins: endSrc.endWins != null && (endSrc.endBattles === start.regularBattles || endSrc.endWins >= start.wins) ? endSrc.endWins : endSrc.endBattles === start.regularBattles ? start.wins : null, endDamage: endSrc.endDamage != null && (endSrc.endBattles === start.regularBattles || endSrc.endDamage >= start.damageDealt) ? endSrc.endDamage : endSrc.endBattles === start.regularBattles ? start.damageDealt : null, // конец дня — целое наблюдение endSrc, не максимум полей разных записей
    // DH1114-FJ01/HF06-230: вторичные начала и конца — каждая одна запись (start/endSrc), не maxOf/minOf разных наблюдений.
    endLosses: endSrc.endLosses != null ? endSrc.endLosses : endSrc.endBattles === endSrc.regularBattles ? endSrc.losses : null, xp: start.xp, endXp: /* ПDH1246D16-ZCV01 конец поражений одной записи, как вторичные */ endSrc.endXp != null ? endSrc.endXp : endSrc.endBattles === endSrc.regularBattles ? endSrc.xp : null, survived: start.survived, shots: start.shots, hits: start.hits, frags: start.frags, endFrags: endSrc.endFrags != null ? endSrc.endFrags : endSrc.endBattles === endSrc.regularBattles ? endSrc.frags : null, // П25BY-OB06 + П27GC-XF07
    endSurvived: endSrc.endSurvived != null ? endSrc.endSurvived : endSrc.endBattles === endSrc.regularBattles ? endSrc.survived : null, endShots: endSrc.endShots != null ? endSrc.endShots : endSrc.endBattles === endSrc.regularBattles ? endSrc.shots : null, endHits: endSrc.endHits != null ? endSrc.endHits : endSrc.endBattles === endSrc.regularBattles ? endSrc.hits : null,
  };
  const endTzSideZAP = a.lastAt && b.lastAt ? (Date.parse(b.lastAt) >= Date.parse(a.lastAt) ? b : a) : a.lastAt ? a : b.lastAt ? b : null; if (endTzSideZAP && Number.isInteger(endTzSideZAP.tzOffsetEndMin)) merged.tzOffsetEndMin = endTzSideZAP.tzOffsetEndMin; // DH1006D16-ZAP01 пояс конца следует за lastAt, как tzOffsetMin за firstAt
  // HF06-230: конец вторичных против начала (упал/survived>боёв/hits>shots) — null.
  if (merged.endXp != null && start.xp != null && merged.endXp < start.xp) merged.endXp = null; if (merged.endFrags != null && ((start.frags != null && merged.endFrags < start.frags) || merged.endFrags > 7 * merged.endBattles)) merged.endFrags = null; // П25BY-OB06
  if (merged.endSurvived != null && ((start.survived != null && merged.endSurvived < start.survived) || merged.endSurvived > merged.endBattles)) merged.endSurvived = null;
  if ((merged.endShots != null && start.shots != null && merged.endShots < start.shots) || (merged.endHits != null && start.hits != null && merged.endHits < start.hits) || (merged.endShots != null && merged.endHits != null && merged.endHits > merged.endShots) || (merged.endShots == null && merged.endHits != null)) { merged.endShots = null; merged.endHits = null; }
  // JV07-230: конец дня при том же числе боёв, что и начало, обязан
  // совпадать с началом: победы/урон не растут без боёв. Конфликт
  // двух наблюдений одного счётчика разрешается максимумом
  // счётчиков целиком, а не Frankenstein start+end разных записей.
  if (
    merged.endBattles === merged.regularBattles &&
    (merged.endWins !== merged.wins || merged.endDamage !== merged.damageDealt || (merged.endLosses != null && merged.endLosses !== merged.losses)) /* ПDH1246D16-ZCV01 */
  ) {
    merged.wins = merged.endWins;
    if (merged.endLosses != null) merged.losses = merged.endLosses; /* ПDH1246D16-ZCV01 равные бои — поражения конца дня факт начала */
    merged.damageDealt = merged.endDamage;
    merged.winrate = merged.regularBattles
      ? (100 * merged.wins) / merged.regularBattles // П27HI-ZB11 класс
      : null;
    merged.avgDamage = merged.regularBattles && merged.damageDealt / merged.regularBattles <= 20000
      ? Math.round(merged.damageDealt / merged.regularBattles)
      : null;
    if (merged.endXp != null) merged.xp = merged.endXp;
    if (merged.endSurvived != null) merged.survived = merged.endSurvived; if (merged.endShots != null) merged.shots = merged.endShots; if (merged.endHits != null) merged.hits = merged.endHits; if (merged.endFrags != null) merged.frags = merged.endFrags; // П25BY-OB06
  }
  return merged;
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
  let future = 0, futureDate = null; // DH1414-IH02: будущие снимки не исчезают молча
  let invalid = 0; // DH1114-FJ01: битая своя запись — в dropped, не молча
  const add = (raw, source) => {
    const e = cleanEntry(raw, accountId, source, o.region);
    if (!e) {
      if (
        raw &&
        typeof raw === 'object' &&
        validDate(raw.date) &&
        (ownerCanonPS(raw).conflict ||
          regionCanonPS(raw).conflict ||
          !ownerMatches(ownerCanonPS(raw).key, accountId) ||
          (regionCanonPS(raw).key && normRegion(o.region) && regionCanonPS(raw).key !== normRegion(o.region)) ||
          (regionCanonPS(raw).given && !regionCanonPS(raw).key && normRegion(o.region))) /* DH1829D16-ZGP04 П24BJ-ND01 + ПDH0409D16-UV10 */
      )
        foreign++;
      else if (raw && typeof raw === 'object' && validDate(raw.date)) invalid++;
      return;
    }
    const grace = source === 'server' ? Math.max(0, Math.min(1, strictInt(o.serverFutureGraceDays) || 0)) : 0; if (today && e.date > shiftDate(today, grace)) { future++; if (!futureDate || e.date < futureDate) futureDate = e.date; return; } // П24BJ-ND07: завтрашний серверный снимок востока от UTC — не будущее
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
  // JV05-230: кап KEEP_DAYS до O(n^2)-DP — история длиннее окна
  // хранения не сканируется целиком и не возвращается длиннее капа.
  const allEntries = dates.map((d) => byDate[d]);
  const entries = allEntries.slice(-KEEP_DAYS);
  const trimmed = allEntries.length - entries.length;
  // ПCG5-230: самая длинная монотонная подпоследовательность, а не
  // проход с конца: один битый снимок (хоть ранний завышенный, хоть
  // поздний заниженный) не каскадно сносит валидную историю.
  const compatible = (a, b) =>
    !(
      a.regularBattles > b.regularBattles ||
      a.wins > b.wins ||
      a.damageDealt > b.damageDealt ||
      a.endBattles > b.regularBattles ||
      a.endWins > b.wins ||
      a.endDamage > b.damageDealt ||
      (a.xp != null && b.xp != null && a.xp > b.xp) ||
      (a.endXp != null && b.xp != null && a.endXp > b.xp) ||
      (a.survived != null && b.survived != null && a.survived > b.survived) || (a.shots != null && b.shots != null && a.shots > b.shots) || (a.hits != null && b.hits != null && a.hits > b.hits) || (a.endSurvived != null && b.survived != null && a.endSurvived > b.survived) || (a.endShots != null && b.shots != null && a.endShots > b.shots) || (a.endHits != null && b.hits != null && a.endHits > b.hits) || (a.frags != null && b.frags != null && a.frags > b.frags) || (a.endFrags != null && b.frags != null && a.endFrags > b.frags) || (a.frags != null && b.frags != null && b.frags - a.frags > (b.regularBattles - a.regularBattles) * 7) || // П25BY-OB06
      b.wins - a.wins > b.regularBattles - a.regularBattles || (a.losses != null && b.losses != null && (b.losses < a.losses || b.wins - a.wins + (b.losses - a.losses) > b.regularBattles - a.regularBattles)) || (a.endLosses != null && b.losses != null && (b.losses < a.endLosses || b.wins - a.endWins + (b.losses - a.endLosses) > b.regularBattles - a.endBattles)) || /* ПDH1246D16-ZCV01 совместный кап исходов между снимками */ b.wins - a.endWins > b.regularBattles - a.endBattles || b.damageDealt - a.damageDealt > Math.max((b.regularBattles - a.regularBattles) * 20000, b.regularBattles > a.regularBattles ? 50000 : 0) || b.damageDealt - a.endDamage > Math.max((b.regularBattles - a.endBattles) * 20000, b.regularBattles > a.endBattles ? 50000 : 0) /* П29TQ29-TQ02 */ || (a.xp != null && b.xp != null && b.xp - a.xp > (b.regularBattles - a.regularBattles) * 20000) || (a.survived != null && b.survived != null && b.survived - a.survived > b.regularBattles - a.regularBattles) || (a.shots != null && b.shots != null && b.shots - a.shots > (b.regularBattles - a.regularBattles) * 1000) || (a.hits != null && b.hits != null && b.hits - a.hits > (b.regularBattles - a.regularBattles) * 1000) // П24BA-MB05: дельты физически возможны, не только монотонны
    );
  const dp = entries.map(() => 1);
  const prevIdx = entries.map(() => -1);
  for (let i = 0; i < entries.length; i++) {
    for (let j = 0; j < i; j++) {
      if (compatible(entries[j], entries[i]) && dp[j] + 1 >= dp[i]) {
        dp[i] = dp[j] + 1;
        prevIdx[i] = j;
      }
    }
  }
  let bestEnd = -1;
  for (let i = 0; i < entries.length; i++) {
    if (bestEnd < 0 || dp[i] >= dp[bestEnd]) bestEnd = i;
  }
  const kept = [];
  for (let i = bestEnd; i >= 0; i = prevIdx[i]) kept.unshift(entries[i]);
  const contradictory = invalid + (entries.length - kept.length); // DH1114-FJ04
  const dropped = trimmed + contradictory + future; // DH1414-IH02: будущие — тоже не в списке, видны и отдельно в future
  // Счётчики — по реально оставшимся снимкам: дубли одного дня и
  // будущие/отброшенные localCount не раздувают.
  return {
    list: kept,
    localCount: kept.filter((e) => e.source === 'local' || e.source === 'local+server').length,
    serverCount: kept.filter((e) => e.source === 'server' || e.source === 'local+server').length,
    dropped: dropped, trimmed: trimmed, contradictory: contradictory, foreign: foreign,
    future: future, futureDate: futureDate,
  };
}

function pruneList(list, today, keepDays) {
  const keepIn = strictInt(keepDays);
  const keep = keepIn != null && keepIn > 0 ? keepIn : KEEP_DAYS;
  // JV21-230: сначала сортировка по дате и дедуп дня (поздняя запись
  // побеждает) — иначе дубли/непорядок входа вытесняли новейший день.
  const byDate = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    if (e && validDate(e.date)) byDate.set(e.date, e);
  }
  const sorted = [...byDate.keys()].sort().map((d) => byDate.get(d));
  if (!validDate(today)) {
    // ES07: битый today не отменяет валидацию: мусор/null/будущее вон.
    const cap = shiftDate(new Date().toISOString().slice(0, 10), 1);
    return sorted.filter((e) => e.date <= cap).slice(-keep);
  }
  const cutoff = shiftDate(today, -(keep - 1));
  // ПЧАС3-230: будущее (скачок часов вперёд и назад) вырезаем, как
  // mergeHistory, иначе slice(-keep) вытесняет настоящие дни.
  return sorted.filter((e) => e.date >= cutoff && e.date <= today).slice(-keep);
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
    losses: career ? counter(career.losses) : null, /* ПDH1246D16-ZCV01 производитель снимка несёт поражения карьеры */
    damageDealt: career ? counter(career.damageDealt) : null,
    xp: career ? counter(career.xp) : null, frags: career ? counter(career.frags) : null, // П25BY-OB06
    survived: career ? counter(career.survived) : null, shots: career ? counter(career.shots) : null, hits: career ? counter(career.hits) : null,
    accountId: accountId, region: normRegion(o.region),
    source: 'local',
    kind: 'start',
    firstAt: o.nowIso || null, lastAt: o.nowIso || null, tzOffsetMin: o.nowIso && Number.isFinite(Date.parse(o.nowIso)) ? -new Date(o.nowIso).getTimezoneOffset() : null, tzOffsetEndMin: o.nowIso && Number.isFinite(Date.parse(o.nowIso)) ? -new Date(o.nowIso).getTimezoneOffset() : null, // ПDH0214D16-TM06 DH1006D16-ZAP01
  };
  // ES04: входная дата из далёкого будущего не записывается: кап —
  // реальное сегодня UTC+1 (локальный завтрашний день), не date+1.
  const capDate = shiftDate(new Date().toISOString().slice(0, 10), 1);
  const entry = validDate(date) && date <= capDate ? cleanEntry(cur, accountId, 'local', o.region) : null;
  // Backfill прошлой даты не удаляет более поздние снимки: граница
  // «сегодня» для слияния/обрезки — самая поздняя известная дата.
  const latestInList = (Array.isArray(list) ? list : []).reduce(
    (m, e) => (e && validDate(e.date) && e.date > m ? e.date : m),
    validDate(date) ? date : '',
  );
  // ПDU-CZAS2-230: один снимок из далёкого будущего (скачок часов/
  // импорт) не отравляет границу: кап — реальное сегодня UTC+1 (или
  // date+1, если запись датируют завтрашним локальным днём). Backfill
  // прошлой даты легитимные поздние снимки не режет.
  // biome-ignore lint/complexity/useMathMinMax: даты — строки YYYY-MM-DD, Math.min дал бы NaN
  const latestKnown = latestInList > capDate ? capDate : latestInList;
  const base = mergeHistory({ local: list, accountId: accountId, region: o.region, today: latestKnown }).list;
  // MAXA5-230: снимки ДРУГИХ аккаунтов того же дня не затираются и не
  // теряются при записи текущего (ключ снимка — дата+accountId).
  // JV03-230: чужие записи проходят тот же cleanEntry, что свои:
  // невозможные счётчики и extra-поля (apiKey) сырыми не сохраняются,
  // дубли одного дня одного владельца сливаются mergeDay.
  const foreignByKey = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e !== 'object') continue;
    const owner = ownerCanonPS(e).key; /* DH1829D16-ZGP04 ПDH0626D16-XD07 */
    const entryRegion = regionCanonPS(e).key;
    // DH1714-LM04: тот же ID другого региона — чужая запись, сохраняется отдельно.
    if (owner == null || (String(owner) === String(canonIdValue(accountId)) && !regionCanonPS(e).conflict && !(regionCanonPS(e).given && !entryRegion) && (!entryRegion || !normRegion(o.region) || entryRegion === normRegion(o.region)))) continue; // П24BJ-ND01 + ПDH0409D16-UV10
    if (!validDate(e.date) || e.date > capDate) continue;
    const cleaned = cleanEntry(e, owner, undefined, entryRegion);
    if (!cleaned) continue;
    const key = cleaned.date + ':' + owner + ':' + (cleaned.region || '');
    foreignByKey.set(key, foreignByKey.has(key) ? mergeDay(foreignByKey.get(key), cleaned) : cleaned);
  }
  // biome-ignore format: П25CZ-RC02 чужие аккаунты капим пределом архива (5, самые свежие); уплотнено (лимит ≤600)
  const foreignAll = [...foreignByKey.values()]; const foreignLatest = new Map(); for (const e of foreignAll) { const k = String(e.accountId) + ':' + (e.region || ''); if (!foreignLatest.has(k) || e.date > foreignLatest.get(k)) foreignLatest.set(k, e.date); } const foreignOwners = [...foreignLatest.entries()].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, 5).map((x) => x[0]); const foreign = foreignAll.filter((e) => foreignOwners.includes(String(e.accountId) + ':' + (e.region || '')));
  if (!entry)
    return base.concat(foreign).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const i = base.findIndex((e) => e.date === date);
  if (i < 0) {
    entry.endBattles = entry.regularBattles;
    entry.endWins = entry.wins;
    entry.endLosses = entry.losses; /* ПDH1246D16-ZCV01 */
    entry.endDamage = entry.damageDealt;
    entry.endXp = entry.xp; entry.endFrags = entry.frags; // П25BY-OB06
    entry.endSurvived = entry.survived; entry.endShots = entry.shots; entry.endHits = entry.hits;
    base.push(entry);
  } else {
    const old = base[i];
    const healed =
      o.healStart === true && entry.regularBattles > old.regularBattles
        ? Object.assign({}, entry, { firstAt: old.firstAt || entry.firstAt, tzOffsetMin: old.firstAt ? old.tzOffsetMin ?? null : entry.tzOffsetMin }) // ПDH0214D16-TM06
        : old;
    const observed = Object.assign({}, entry, {
      endBattles: entry.regularBattles,
      endWins: entry.wins,
      endLosses: entry.losses, /* ПDH1246D16-ZCV01 */
      endDamage: entry.damageDealt,
      endXp: entry.xp, endFrags: entry.frags, // П25BY-OB06
      endSurvived: entry.survived, endShots: entry.shots, endHits: entry.hits,
    });
    base[i] = mergeDay(healed, observed);
    if (o.healStart === true && entry.regularBattles > old.regularBattles) {
      // Heal: начало дня = карьера (боёв сегодня не было), mergeDay
      // выбрал бы меньшие устаревшие счётчики — ставим явно.
      base[i].regularBattles = entry.regularBattles;
      base[i].wins = entry.wins;
      base[i].losses = entry.losses; /* ПDH1246D16-ZCV01 heal начала несёт поражения */
      base[i].damageDealt = entry.damageDealt;
      base[i].winrate = entry.winrate;
      base[i].avgDamage = entry.avgDamage;
      base[i].xp = entry.xp; base[i].frags = entry.frags; // П25BY-OB06
      base[i].survived = entry.survived; base[i].shots = entry.shots; base[i].hits = entry.hits;
      base[i].kind = 'start';
    }
  }
  const pruned = pruneList(
    base.sort((a, b) => (a.date < b.date ? -1 : 1)),
    latestKnown,
    o.keepDays,
  );
  // DH1714-LM04: чужие живут в окне хранения от latestKnown, не от первой своей даты.
  const foreignCutoff = shiftDate(latestKnown, -((strictInt(o.keepDays) > 0 ? strictInt(o.keepDays) : KEEP_DAYS) - 1));
  return pruned
    .concat(foreign.filter((e) => !foreignCutoff || e.date >= foreignCutoff))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function ensureDailyBase(base, career, today, accountId, opts) {
  const o = opts || {};
  if (!career || typeof career !== 'object' || !validDate(today))
    return { base: base || null, changed: false };
  // JV14-230: база дня из далёкого будущего (2999) не сеется: кап —
  // реальное сегодня UTC+1, как в recordDay.
  const capDate = shiftDate(new Date().toISOString().slice(0, 10), 1);
  if (capDate && today > capDate) return { base: base || null, changed: false };
  const cb = counter(career.regularBattles);
  const cw = counter(career.wins);
  const cd = counter(career.damageDealt);
  // ES17: владелец — только normalizeId, урон обязан быть числом.
  const owner = canonIdValue(accountId); // ПDH0626D16-XD07
  if (accountId != null && accountId !== '' && owner == null)
    return { base: base || null, changed: false };
  if (cb == null || cw == null || cd == null || cw > cb || cd > Math.max(cb * 20000, cb > 0 ? 50000 : 0) /* П29TQ29-TQ02 */)
    return { base: base || null, changed: false };
  // П23R-BB01: база дня из будущего не перезаписывается сегодняшней
  // карьерой — при возврате пояса бои того дня не пропадут из «Сегодня».
  if (base && validDate(base.date) && base.date > today) return { base: base, changed: false };
  const baseBattles = base ? counter(base.battles) : null; const knownRegion = normRegion(o.region) || regionCanonPS(career).key; /* DH1829D16-ZGP04 П24BA-MB02: база дня знает регион, как снимки LM04 */
  const baseWins = base ? counter(base.wins) : null; const baseDamage = base ? counter(base.damage) : null; const baseLosses = base ? counter(base.losses) : null; const careerLosses = counter(career.losses); /* ПDH1246D16-ZCV01 база дня знает поражения */
  const valid =
    base &&
    base.date === today &&
    !ownerCanonPS(base).conflict && ownerMatches(ownerCanonPS(base).key, accountId) && !(owner != null && ownerCanonPS(base).key == null) && !regionCanonPS(base).conflict && (!regionCanonPS(base).key || !knownRegion || regionCanonPS(base).key === knownRegion) && /* DH1829D16-ZGP04 П24BA-MB02 + П24BJ-ND02 + П31E-FX03 безымянная база при известном владельце пересевается, как web EZ05 */
    baseBattles != null &&
    baseWins != null &&
    baseWins <= baseBattles &&
    baseBattles <= cb &&
    baseWins <= cw &&
    !(base && base.losses != null && (baseLosses == null || baseLosses > baseBattles || baseWins + baseLosses > baseBattles || (careerLosses != null && baseLosses > careerLosses))) && /* ПDH1246D16-ZCV01 невозможные поражения базы дня пересеваются */
    (baseDamage == null || (cd != null && baseDamage <= cd && baseDamage <= Math.max(baseBattles * 20000, baseBattles > 0 ? 50000 : 0) /* П29TQ29-TQ02 */)) &&
    !(baseBattles === 0 && cb > 0);
  // Равные бои при других победах/уроне — устаревшая база: свежий
  // ответ лечит и её, а не только базу ниже карьеры.
  // DH1114-FJ10: отсутствующее поле базы свежим ответом долечивается.
  const missingField = baseDamage == null || ['survived', 'shots', 'hits', 'xp', 'frags', 'losses'].some((k) => base && base[k] == null && counter(career[k]) != null); /* ПDH1246D16-ZCV01 база дня долечивает поражения при равных боях */ // П25BY-OB06 база дня долечивает xp/frags
  const staleAtEqual =
    o.heal === true &&
    o.fresh === true &&
    baseBattles === cb &&
    (baseWins !== cw || missingField || (careerLosses != null && baseLosses !== careerLosses) || (cd != null && baseDamage != null && baseDamage !== cd)); /* ПDH1246D16-ZCV01 */
  // HF05-230: вторичные базы теми же неравенствами, что карьера: невозможные null, день не теряется.
  // П27GC-XF06 (остаток OB06/HF06): xp/frags базы дня теми же капами, что сид (10000 и 7 на бой) и не выше карьеры — невозможное в null, день не теряется.
  const secondaryBad = (src, battles) => { const sv = counter(src && src.survived), sh = counter(src && src.shots), ht = counter(src && src.hits), xpV = counter(src && src.xp), frV = counter(src && src.frags); return { survived: (src && src.survived != null && sv == null) || (sv != null && (sv > battles || (counter(career.survived) != null && sv > counter(career.survived)))), shotsHits: (src && ((src.shots != null && sh == null) || (src.hits != null && ht == null))) || (ht != null && sh == null) || (ht != null && sh != null && ht > sh) || (sh != null && counter(career.shots) != null && sh > counter(career.shots)) || (ht != null && counter(career.hits) != null && ht > counter(career.hits)), xp: (src && src.xp != null && xpV == null) || (xpV != null && (xpV > 10000 * battles || (counter(career.xp) != null && xpV > counter(career.xp)))), frags: (src && src.frags != null && frV == null) || (frV != null && (frV > 7 * battles || (counter(career.frags) != null && frV > counter(career.frags)))) }; };
  if (valid && !(o.heal === true && baseBattles < cb) && !staleAtEqual) { const bad = secondaryBad(base, baseBattles);
    const stamped = knownRegion && regionCanonPS(base).key !== knownRegion ? { ...base, region: knownRegion, accountId: owner != null ? owner : ownerCanonPS(base).key } : ownerCanonPS(base).key != null && base.accountId == null ? { ...base, accountId: ownerCanonPS(base).key, region: regionCanonPS(base).key || knownRegion } : base; /* DH1829D16-ZGP04 П24BJ-ND02 канон владельца/региона базы */
    if (['survived', 'shots', 'hits', 'xp', 'frags'].some((k) => base[k] != null) && (bad.survived || bad.shotsHits || bad.xp || bad.frags)) { const fixed = { ...stamped }; if (bad.survived) fixed.survived = null; if (bad.shotsHits) { fixed.shots = null; fixed.hits = null; } if (bad.xp) fixed.xp = null; if (bad.frags) fixed.frags = null; return { base: fixed, changed: true }; } // П27GC-XF06
    return { base: stamped, changed: stamped !== base }; }
  const seedBad = secondaryBad(career, cb); return {
    base: {
      date: today, region: knownRegion, // П24BA-MB02
      accountId: owner,
      battles: cb,
      wins: cw,
      losses: careerLosses != null && cw + careerLosses <= cb ? careerLosses : null, /* ПDH1246D16-ZCV01 сид базы дня несёт поражения, невозможные — честный null */
      damage: cd,
      survived: seedBad.survived ? null : counter(career.survived), shots: seedBad.shotsHits ? null : counter(career.shots), hits: seedBad.shotsHits ? null : counter(career.hits), xp: counter(career.xp) != null && counter(career.xp) <= 10000 * cb ? counter(career.xp) : null, frags: counter(career.frags) != null && cb > 0 && counter(career.frags) <= Math.max(7 * cb, 14) ? counter(career.frags) : null, /* DH0109D17-ZLO03 */ // П25BY-OB06 база дня xp/frags как web
      provisional: o.fresh !== true,
      seededAt: cleanInstant(o.nowIso),
    },
    changed: true,
  };
}

// CE04/CE06/CE07-230: хелперы периодов (родитель ps228.js ≤600 строк).
const insidePeriodBase = (list, b, today) =>
  list.find((e) => e.date > b && e.date <= today) || null;
function rangeEndObserved(o) {
  // DH1414-IH01: end* больше начала — частичное наблюдение дня, конец не доказан.
  // Exact — только lastAt в последнем часе игрового дня перед 05:00 следующего (как web CO-02).
  if (!o || !validDate(o.date) || !o.lastAt) return false;
  if (!Number.isInteger(o.tzOffsetMin) || o.tzOffsetMin < -720 || o.tzOffsetMin > 840) return false;
  const lastAtMs = Date.parse(o.lastAt);
  // DH1006D16-ZAP01: конец дня — по смещению на момент конца дня.
  // tzOffsetMin следует за firstAt (начало дня), DST-переход в 02:00
  // следующих суток внутри игрового дня сдвигает конец на час.
  // Второй пояс снимка точнее; для старых снимков без него — правила
  // пояса этой машины, только если её смещение в начале дня совпало
  // со снимком (снимок снят здесь), иначе прежнее смещение.
  const dayStartMsZAP = Date.parse(o.date + 'T05:00:00Z') - o.tzOffsetMin * 60000;
  const endTzZAP = Number.isInteger(o.tzOffsetEndMin) && o.tzOffsetEndMin >= -720 && o.tzOffsetEndMin <= 840 ? o.tzOffsetEndMin : Number.isFinite(lastAtMs) && -new Date(dayStartMsZAP).getTimezoneOffset() === o.tzOffsetMin ? -new Date(lastAtMs).getTimezoneOffset() : o.tzOffsetMin;
  const dayEndMs = Date.parse(shiftDate(o.date, 1) + 'T05:00:00Z') - endTzZAP * 60000; // ПDH0626D16-XD03 конец дня по поясу снимка, без пояса exact не доказан
  return Number.isFinite(lastAtMs) && lastAtMs >= dayEndMs - 3600000 && lastAtMs < dayEndMs;
}
function serverSnapshotDate(u, today) {
  const date = typeof u === 'string' && validDate(u.slice(0, 10)) ? u.slice(0, 10) : null;
  const age = date && validDate(today) ? dayDiff(date, today) : null;
  // DH1554-JR02: будущая дата — не «устарели», направление названо честно.
  return { date: date, stale: Boolean(u && (!date || age > 2)), future: Boolean(date && age < -1) };
}
// JV20-230: архив/восстановление не делят объекты со store.
function cloneJson(value) {
  if (value == null) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_e) {
    return null;
  }
}
function explicitOwner(value) {
  const oc = ownerCanonPS(value); /* DH1829D16-ZGP04 */
  return oc.conflict ? null : oc.key;
}
function explicitRegion(value) {
  const rc = regionCanonPS(value); /* DH1829D16-ZGP04 */
  return rc.conflict ? null : rc.key;
}

module.exports = { KEEP_DAYS, validDate, shiftDate, dayDiff, fmtDate, counter, cleanEntry,
  mergeDay, mergeHistory, pruneList, recordDay, ensureDailyBase, insidePeriodBase,
  rangeEndObserved, serverSnapshotDate, cloneJson, explicitOwner, explicitRegion, ownerCanonPS, regionCanonPS };
