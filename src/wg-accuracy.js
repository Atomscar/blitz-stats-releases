const Extra = require('./wg-accuracy-extra.js'); // ПТОЧ: чистое ядро вынесено, модуль ≤600 строк
const {
  wgErrorKind,
  isMaintenanceSignal,
  probeVerdict,
  retryPlan,
  createMaintenanceProber,
} = require('./wg-accuracy-maintenance.js');
const Vehicle = require('./wg-accuracy-vehicle.js');
const Ids = require('./wg-accuracy-ids.js');
const SESSION_IDLE_MS = Extra.SESSION_IDLE_MS;
const WG_ID_BATCH = Extra.WG_ID_BATCH;
const WG_LIMIT_PER_SEC = 10; // лимит WG: 10 запросов/сек на ключ/IP
// Ядро в extra: модуль ≤600 строк.
const { num, counter, chunkIds, tankBattleDiff, streakKind } = Extra;
const pct2 = Ids.pct2;
const { replayDedupKey, dataAgeBadge } = Extra;
function identifyBattleTankByTime(prev, cur) {
  if (!prev || typeof prev !== 'object' || Array.isArray(prev)) {
    return { tankId: null, reason: 'no-baseline', candidates: [] };
  }
  prev = Ids.canonicalTankMap(prev); // FV06: мусорный ключ — не rollback
  if (!Object.keys(prev).length) {
    return { tankId: null, reason: 'no-baseline', candidates: [] };
  }
  // FJ05-230: мусорный baseline (battles='x') — не «no-change».
  for (const t of Object.values(prev)) {
    const tb = t && typeof t === 'object' ? Ids.safeCounter(t, 'battles') : null;
    // IT15-230: baseline выше lifetime-капа танк не подтверждает.
    if (!t || typeof t !== 'object' || Array.isArray(t) || tb == null || tb > 10000000) {
      return { tankId: null, reason: 'baseline-invalid', candidates: [] };
    }
  }
  // KB05-230: текущий счётчик выше lifetime-капа танк не подтверждает (симметрично baseline IT15): рост 10000000 -> 10000001 не «бой».
  if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
    for (const entry of Ids.canonicalEntries(cur).values()) {
      const cb =
        entry.v && typeof entry.v === 'object' && !Array.isArray(entry.v)
          ? Ids.safeCounter(entry.v, 'battles')
          : null;
      if (cb != null && cb > 10000000) {
        return { tankId: null, reason: 'current-invalid', candidates: [] };
      }
    }
  }
  const countersBadZFZ = (() => {
    // DH1746D16-ZFZ06 совместные счётчики базы и текущего снимка
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return false;
    const dmgOf = (t) => {
      const a = Ids.safeCounter(t, 'damage_dealt');
      return a != null ? a : Ids.safeCounter(t, 'damage');
    };
    const oneBad = (t) => {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return true;
      const b = Ids.safeCounter(t, 'battles');
      if (b == null) return false;
      const w = Ids.safeCounter(t, 'wins');
      const l = Ids.safeCounter(t, 'losses');
      const d = dmgOf(t);
      const dualBadZKP = [
        ['damage', 'damage_dealt'],
        ['survived', 'survived_battles'],
      ].some(([a, b]) => {
        const va = Ids.safeField(t, a);
        const vb = Ids.safeField(t, b);
        return (
          va != null &&
          vb != null &&
          (Ids.safeCounter(t, a) == null ||
            Ids.safeCounter(t, b) == null ||
            Ids.safeCounter(t, a) !== Ids.safeCounter(t, b))
        );
      }); /* ПDH2346D16-ZKP03 конфликт форм счётчика — противоречивый снимок, как попап */
      if (dualBadZKP) return true;
      if (w != null && w > b) return true;
      if (l != null && l > b) return true;
      if (w != null && l != null && w + l > b) return true;
      if (d != null && d > Math.max(b * 20000, b > 0 ? 50000 : 0)) return true;
      const fr = Ids.safeCounter(t, 'frags');
      if (fr != null && fr > b * 14) return true;
      const xp = Ids.safeCounter(t, 'xp');
      if (xp != null && xp > b * 10000) return true;
      const spZHR = Ids.safeCounter(
        t,
        'spotted',
      ); /* DH1946D16-ZHR01 засвет — тот же совместный счётчик */
      if (spZHR != null && spZHR > b * 14) return true;
      const svRawZHR = Ids.safeCounter(t, 'survived_battles');
      const svZHR = svRawZHR != null ? svRawZHR : Ids.safeCounter(t, 'survived');
      if (svZHR != null && svZHR > b) return true;
      const masteryRawZHC = Ids.safeField(
        t,
        'mastery',
      ); /* DH1906D16-ZHC05 знак — тот же счётчик противоречивости */
      if (masteryRawZHC != null && masteryRawZHC !== '') {
        const masteryZHC = Ids.safeCounter(t, 'mastery');
        if (masteryZHC == null || masteryZHC > 4) return true;
        if (b === 0 && masteryZHC > 0) return true;
      }
      return false;
    };
    const prevMap = Ids.canonicalEntries(prev);
    for (const [id, entry] of Ids.canonicalEntries(cur)) {
      const c = entry.v;
      if (oneBad(c)) return true;
      const p = prevMap.has(id) ? prevMap.get(id).v : null;
      if (!p) continue;
      if (oneBad(p)) return true;
      const pb = Ids.safeCounter(p, 'battles');
      const cb = Ids.safeCounter(c, 'battles');
      if (pb == null || cb == null) continue;
      const db = cb - pb;
      if (db < 0) continue;
      const pw = Ids.safeCounter(p, 'wins');
      const cw = Ids.safeCounter(c, 'wins');
      if (pw != null && cw != null && (cw - pw < 0 || cw - pw > db)) return true;
      const pl = Ids.safeCounter(p, 'losses');
      const cl = Ids.safeCounter(c, 'losses');
      if (pl != null && cl != null && (cl - pl < 0 || cl - pl > db)) return true;
      if (pw != null && cw != null && pl != null && cl != null && cw - pw + (cl - pl) > db)
        return true;
      const pd = dmgOf(p);
      const cd = dmgOf(c);
      if (
        pd != null &&
        cd != null &&
        (cd - pd < 0 || cd - pd > Math.max(db * 20000, db > 0 ? 50000 : 0))
      )
        return true;
      const pf = Ids.safeCounter(p, 'frags');
      const cf = Ids.safeCounter(c, 'frags');
      if (pf != null && cf != null && (cf - pf < 0 || cf - pf > db * 14)) return true;
      const px = Ids.safeCounter(p, 'xp');
      const cx = Ids.safeCounter(c, 'xp');
      if (px != null && cx != null && (cx - px < 0 || cx - px > db * 10000)) return true;
      const pspZHR = Ids.safeCounter(
        p,
        'spotted',
      ); /* DH1946D16-ZHR01 прирост засвета вне 0..14/бой — противоречие */
      const cspZHR = Ids.safeCounter(c, 'spotted');
      if (pspZHR != null && cspZHR != null && (cspZHR - pspZHR < 0 || cspZHR - pspZHR > db * 14))
        return true;
      const psvRawZHR = Ids.safeCounter(p, 'survived_battles');
      const psvZHR = psvRawZHR != null ? psvRawZHR : Ids.safeCounter(p, 'survived');
      const csvRawZHR = Ids.safeCounter(c, 'survived_battles');
      const csvZHR = csvRawZHR != null ? csvRawZHR : Ids.safeCounter(c, 'survived');
      if (psvZHR != null && csvZHR != null && (csvZHR - psvZHR < 0 || csvZHR - psvZHR > db))
        return true;
      const pmZHC = Ids.safeCounter(
        p,
        'mastery',
      ); /* DH1906D16-ZHC05 откат знака и рост без боя — противоречие */
      const cmZHC = Ids.safeCounter(c, 'mastery');
      if (pmZHC != null && cmZHC != null && (cmZHC < pmZHC || (db === 0 && cmZHC !== pmZHC)))
        return true;
    }
    for (const entry of prevMap.values())
      if (oneBad(entry.v))
        return true; /* DH1906D16-ZHC05 битый знак базы исчезнувшего танка тоже противоречие */
    return false;
  })();
  if (countersBadZFZ) {
    return {
      tankId: null,
      reason: 'contradictory-counters',
      candidates: tankBattleDiff(prev, cur),
    }; // DH1746D16-ZFZ06
  }
  if (Extra.hasTankRollback(prev, cur)) {
    return { tankId: null, reason: 'rollback', candidates: tankBattleDiff(prev, cur) };
  }
  const rows = tankBattleDiff(prev, cur);
  if (!rows.length) return { tankId: null, reason: 'no-change', candidates: [] };
  const total = rows.reduce((s, r) => s + r.battles, 0);
  if (rows.some((r) => r.baselineMissing && r.battles > 1)) {
    return { tankId: null, reason: 'baseline-missing', candidates: rows, total };
  }
  if (rows.length > 1) return { tankId: null, reason: 'ambiguous', candidates: rows, total };
  if (total !== 1) return { tankId: null, reason: 'aggregate', candidates: rows, total };
  const r = rows[0];
  // CI38: без spread — 160k танков роняли стек.
  let baselineMaxTime = 0;
  for (const t of Object.values(prev)) {
    const v = t && typeof t === 'object' ? Ids.safeCounter(t, 'lastBattleTime') : null;
    if (v != null && v > baselineMaxTime) baselineMaxTime = v;
  }
  // ПET2-230 (ET04): время из будущего (2100) танк не подтверждает.
  if (r.lastBattleTime != null && r.lastBattleTime > Date.now() / 1000 + 300) {
    return {
      tankId: null,
      reason: 'future-time',
      candidates: rows,
      total: 1,
      lastBattleTime: r.lastBattleTime,
      timeConfirmed: false,
    };
  }
  const timeConfirmed =
    r.lastBattleTime != null &&
    r.lastBattleTime > 0 &&
    (r.baselineMissing
      ? // П25BZ-OD09: для нового танка нужны И свежесть (сутки), И время
        // позже базы: бой 2015 года при базе 2014 года — не текущий бой.
        r.lastBattleTime >= Date.now() / 1000 - 24 * 3600 &&
        (baselineMaxTime <= 0 || r.lastBattleTime > baselineMaxTime)
      : // FV04: prev=0 — sentinel «времени нет», рост от него не факт
        r.prevLastBattleTime != null &&
        r.prevLastBattleTime > 0 &&
        r.lastBattleTime > r.prevLastBattleTime);
  if (!timeConfirmed) {
    return {
      tankId: null,
      reason:
        r.lastBattleTime != null && r.prevLastBattleTime != null
          ? 'stale-time'
          : 'time-unconfirmed',
      candidates: rows,
      total: 1,
      lastBattleTime: r.lastBattleTime,
      timeConfirmed: false,
    };
  }
  return {
    tankId: r.tankId,
    reason: 'single-battle',
    candidates: rows,
    total: 1,
    lastBattleTime: r.lastBattleTime,
    timeConfirmed: true,
  };
}
const ACCOUNT_INFO_FIELDS_BASE =
  'nickname,clan_id,updated_at,statistics.all.battles,statistics.all.wins,' + // FQ01-230: собственный клан аккаунта
  'statistics.all.losses,statistics.all.damage_dealt,' +
  'statistics.all.damage_received,statistics.all.frags,' +
  'statistics.all.spotted,statistics.all.hits,statistics.all.shots,' +
  'statistics.all.survived_battles,statistics.all.xp,' +
  'statistics.rating.battles,statistics.rating.wins,' +
  'statistics.rating.losses,statistics.rating.damage_dealt,' +
  'statistics.rating.mm_rating';
const ACCOUNT_INFO_FIELDS_EXTRA =
  'last_battle_time,statistics.all.max_xp,statistics.all.max_frags,' +
  'statistics.clan.battles,statistics.clan.wins,' +
  'statistics.clan.damage_dealt,statistics.rating.current_season,' +
  'statistics.rating.calibration_battles_left,' +
  'statistics.rating.is_recalibration';
function accountInfoFields(opts) {
  const o = opts || {};
  let f = ACCOUNT_INFO_FIELDS_BASE;
  if (o.reduced !== true) f += ',' + ACCOUNT_INFO_FIELDS_EXTRA;
  else f += ',last_battle_time';
  if (o.hasToken === true && o.reduced !== true) f += ',private.battle_life_time'; // DH1644-KV02: урезанный набор не повторяет private-поле
  return f;
}
function requestBudget(opts) {
  const o = opts || {};
  const intervalIn = num(o.intervalMs);
  const intervalMs = intervalIn != null && intervalIn > 0 ? Math.max(100, intervalIn) : 1000;
  const perCycleIn = num(o.requestsPerCycle);
  const perCycle = perCycleIn != null && perCycleIn > 0 ? Math.min(1e9, Math.ceil(perCycleIn)) : 1;
  const rawPerSec = (perCycle * 1000) / intervalMs;
  const perSec = +rawPerSec.toFixed(3);
  return {
    intervalMs: intervalMs,
    requestsPerCycle: perCycle,
    perSec: perSec,
    limitPerSec: WG_LIMIT_PER_SEC,
    pctOfLimit: +((100 * rawPerSec) / WG_LIMIT_PER_SEC).toFixed(1),
    withinLimit: rawPerSec <= WG_LIMIT_PER_SEC,
  };
}
const MASTERY_LABELS = ['нет знака', 'III класс', 'II класс', 'I класс', 'Мастер'];
function masteryVerdict(input) {
  // DH0206D17-ZLZ12: поля читаются один раз через safeField —
  // бросающий/flip геттер знака даёт unknown, не исключение.
  const srcZLZ = input && typeof input === 'object' ? input : {};
  const o = {
    statsMark: Ids.safeField(srcZLZ, 'statsMark'),
    achMark: Ids.safeField(srcZLZ, 'achMark'),
    achKnown: Ids.safeField(srcZLZ, 'achKnown'),
    replayMark: Ids.safeField(srcZLZ, 'replayMark'),
  };
  /* DH1146D16-ZCA05 строгая форма знака: целое или цифровая строка,
     «4.0»/«+4»/true — не знак, как web resolveMastery. */
  const strictMarkZCA = (v) => {
    // DH0109D17-ZLO09: канон знака один везде (ZJN02): целое, строка
    // «4»/«+4»/«4.0»/«4,0», bigint 0..4; «4.5»/true — не знак.
    const x =
      typeof v === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(v.trim())
        ? Number(v.trim().replace(',', '.'))
        : typeof v === 'bigint' && v >= 0n && v <= 4n
          ? Number(v)
          : v;
    return Number.isInteger(x) ? x : null;
  };
  const stats = strictMarkZCA(o.statsMark);
  const ach = strictMarkZCA(o.achMark);
  const achKnown = o.achKnown === true;
  // Знак из реплеев (досье 150.21 раздел 10 + степень 150.18) — нижняя граница: Master-счётчик > 0 доказывает Мастера (E 75/IS-7/ Object 704 при API-нуле), а отсутствие/0 в реплеях знак не отменяет.
  const replay = strictMarkZCA(o.replayMark); /* DH1146D16-ZCA05 */
  const raw = { stats: stats, achievements: ach, achievementsKnown: achKnown, replay: replay };
  const valid = (v) => v != null && Number.isInteger(v) && v >= 0 && v <= 4;
  if (
    // IT02/03-230: присутствующее, но непарсируемое — invalid, не пропуск.
    (o.statsMark != null && stats == null) ||
    (achKnown && o.achMark != null && ach == null) ||
    (o.replayMark != null && replay == null) ||
    (stats != null && !valid(stats)) ||
    (achKnown && ach != null && !valid(ach)) ||
    (replay != null && !valid(replay))
  ) {
    return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw, invalid: true };
  }
  const known = [
    valid(stats) ? stats : null,
    // П25CK-PM01: положительный знак из кэша — нижняя граница, как
    // replay: знак не понижается, achKnown=false его не отменяет;
    // ноль при неизвестном источнике отсутствием не считается.
    (achKnown || (valid(ach) && ach > 0)) && valid(ach) ? ach : null,
    valid(replay) && replay > 0 ? replay : null,
  ].filter((v) => v != null);
  if (!known.length) return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw };
  const mark = Math.max.apply(null, known);
  // ПК-230: знак в игре не понижается, каждый источник — нижняя
  // граница (tanks/stats бывает 0 при живом Мастере, achievements
  // отстаёт: факт ПК владельца stats=4 при achievements 1–2).
  // Расхождение = отстающий источник, не дефект и не красный
  // конфликт: истина — максимум, сырые значения остаются в raw.
  const sourcesDiffer = valid(stats) && achKnown && valid(ach) && stats !== ach;
  if (mark > 0)
    return { state: 'has', mark: mark, label: MASTERY_LABELS[mark], raw: raw, sourcesDiffer };
  const bothZero = stats === 0 && achKnown && ach === 0;
  const achOnlyZero = stats == null && achKnown && ach === 0;
  if (!bothZero && !achOnlyZero) {
    return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw };
  }
  return { state: 'none', mark: 0, label: MASTERY_LABELS[0], raw: raw };
}
// biome-ignore format: компактно, модуль >600 до NS28
function sessionStreak(history, owner) {
  // Один канон серии с computeStreaks/celebrate: дубли одного боя — один
  // бой, бой из будущего серию не образует (льгота 5 минут на сдвиг
  // часов), хронология по at, а не по порядку массива импорта/синка,
  // режим строкой и числом — один режим.
  const atMsOf = (e) => {
    const v = e && e.at;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0)
      return Math.round(v < 100000000000 ? v * 1000 : v);
    if (typeof v === 'string' && v.trim()) {
      const t = v.trim();
      const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : Date.parse(t);
      if (Number.isFinite(n) && n > 0) return Math.round(n < 100000000000 ? n * 1000 : n);
    }
    return null;
  };
  const modeCanon = (m) => {
    if (m == null) return null;
    if (typeof m === 'number') return Number.isNaN(m) ? 'nan' : 'n:' + m; // FJ01-230: NaN с обеих сторон — тот же режим
    if (typeof m === 'string') {
      const t = m.trim().toLowerCase();
      return /^\d+$/.test(t) ? 'n:' + Number(t) : 's:' + t;
    }
    return typeof m + ':' + String(m);
  };
  const seenStreak = new Set();
  const list = (Array.isArray(history) ? history : [])
    .filter((e) => e && typeof e === 'object' && !Ids.foreignOwnerRow(e, owner)) // П28NS28-NS04 чужие бои серию текущего не строят
    .map((e, idx) => ({ e, idx, atMs: atMsOf(e) }))
    .filter((x) => x.atMs == null || x.atMs <= Date.now() + 5 * 60 * 1000)
    .filter((x) => {
      const e = x.e;
      const rawId = e.arenaId != null ? e.arenaId : e.id;
      const idKey =
        (typeof rawId === 'string' && rawId.trim()) || (typeof rawId === 'number' && rawId > 0)
          ? 'id:' + String(rawId).trim().replace(/^0+(?=\d)/, '')
          : x.atMs != null
            ? 'at:' + [x.atMs, counter(e.battles), counter(e.wins), counter(e.losses), counter(e.draws), counter(e.damage), e.tank, modeCanon(e.mode)].join('|')
            : null;
      if (!idKey) return true;
      if (seenStreak.has(idKey)) return false;
      seenStreak.add(idKey);
      return true;
    })
    .sort((a, b) => (a.atMs == null ? -Infinity : a.atMs) - (b.atMs == null ? -Infinity : b.atMs) || a.idx - b.idx)
    .map((x) => x.e);
  if (!list.length) return { kind: null, count: 0, brokenBy: null };
  // Legacy-запись журнала без полей losses/draws: wins=0 одиночного боя
  // — поражение в конвенции журнала (производитель теперь пишет losses
  // и draws явно; явные нули и ничья по-прежнему unknown/draw).
  const kindOfStreak = (e) =>
    streakKind(e) ||
    (counter(e.battles) === 1 && counter(e.wins) === 0 && e.losses == null && e.draws == null && e.result == null && e.win == null
      ? 'loss'
      : null);
  const kind = kindOfStreak(list[list.length - 1]);
  if (!kind) return { kind: null, count: 0, brokenBy: 'unknown' };
  const mode = modeCanon(list[list.length - 1].mode);
  let count = 0;
  let brokenBy = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const k = kindOfStreak(list[i]);
    if (!k) {
      brokenBy = 'unknown';
      break;
    }
    const sameMode = modeCanon(list[i].mode) === mode;
    if (!sameMode) {
      brokenBy = 'mode-change';
      break;
    }
    if (k !== kind) {
      brokenBy = k;
      break;
    }
    count += counter(list[i].battles) || 1; // П29RH29-RH04 агрегат одних исходов считается целиком
  }
  return { kind: kind, count: count, brokenBy: brokenBy };
}
function recordPick(api, hist, cap) {
  // DM17-230: капы как у истории
  const capVal = (v) => (counter(v) != null && counter(v) <= cap ? counter(v) : null);
  const a = capVal(api);
  const h = capVal(hist);
  if (a == null && h == null) return { value: null, source: null, contradiction: false };
  if (h != null && (a == null || h > a))
    return { value: h, source: 'history', contradiction: a != null };
  return { value: a, source: 'api', contradiction: false };
}
// biome-ignore format: компактно, модуль >600 до NS28
function recordsView(input) {
  const o = input || {}; const ownerNS = { accountId: o.accountId, account_id: o.account_id, ownerAccountId: o.ownerAccountId, owner_account_id: o.owner_account_id, region: o.region, ownerRegion: o.ownerRegion, owner_region: o.owner_region }; // DH0109D17-ZLO01 все формы владельца рекордов
  let histXp = null; let histFrags = null;
  for (const e of Array.isArray(o.history) ? o.history : []) {
    if (!e || Ids.foreignOwnerRow(e, ownerNS) || Ids.safeCounter(e, 'battles') !== 1) continue; // П28NS28-NS04
    const ex = Ids.safeCounter(e, 'xp'); // IT34: бросающий getter xp
    const ef = Ids.safeCounter(e, 'frags');
    if (ex != null && ex <= 10000) histXp = histXp == null ? ex : Math.max(histXp, ex);
    if (ef != null && ef <= 14) histFrags /* DH0029D17-ZLC05 рекорд истории тем же капом 14, что API */ = histFrags == null ? ef : Math.max(histFrags, ef);
  }
  const seriesById = new Map();
  for (const a of Array.isArray(o.achievements) ? o.achievements : []) {
    // ПET3-230 (ET08): id-объект — не "[object Object]" коллизия.
    // HT01: серия за капом — не строка и не bestSeries, а отсутствие данных.
    if (!a || Ids.foreignOwnerRow(a, ownerNS) || counter(a.maxSeries) == null || counter(a.maxSeries) > 1000000) continue; // П28NS28-NS04 чужая серия наград — не рекорд текущего
    const idVal = Ids.achievementId(a.id); // FV09: ''/-5 мусор, '01'=1
    if (idVal == null) continue;
    const id = String(idVal);
    // DM17/GJ07: имя одной строкой без тегов/Cf; серия за капом — null, не кламп.
    const rawAchName = Ids.safeField(a, 'name');
    const cleanName =
      typeof rawAchName === 'string'
        ? [...rawAchName.replace(/<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g, ' ') /* DH1304D16-ZDC06 только тегоподобное, хвост <3 цел */.replace(/\p{Cf}/gu, '')]
            .map((ch) => (ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127 ? ' ' : ch))
            .slice(0, 128)
            .join('')
            .replace(/\s+/g, ' ')
            .trim()
        : '';
    const row = {
      id: idVal,
      // IT26-230: имя из одних combining — fallback id.
      name: cleanName.replace(/\p{M}|[\uFE00-\uFE0F]/gu, '').trim() ? cleanName : id,
      maxSeries: counter(a.maxSeries),
    };
    const prevRow = seriesById.get(id);
    if (!prevRow || (row.maxSeries || 0) > (prevRow.maxSeries || 0) || ((row.maxSeries || 0) === (prevRow.maxSeries || 0) && String(row.name).localeCompare(String(prevRow.name), 'ru', { numeric: true }) < 0)) seriesById.set(id, row); // П29SX29-SX02 дубль id при равной серии — минимум имени
  }
  const series = Array.from(seriesById.values()).sort((a, b) => (b.maxSeries || 0) - (a.maxSeries || 0) || String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }) || String(a.id).localeCompare(String(b.id), 'ru', { numeric: true })); // П29SX29-SX02 тай-брейк имя/id
  const xp = recordPick(o.apiMaxXp, histXp, 10000);
  const frags = recordPick(o.apiMaxFrags, histFrags, 14); // DH1109D16-ZBM06 рекорд фрагов шире 7x7
  return {
    maxXp: xp.value,
    maxXpSource: xp.source,
    maxXpApi: counter(o.apiMaxXp) <= 10000 ? counter(o.apiMaxXp) : null,
    maxXpHistory: histXp,
    maxFrags: frags.value,
    maxFragsSource: frags.source,
    maxFragsApi: counter(o.apiMaxFrags) <= 14 ? counter(o.apiMaxFrags) : null, // DH1109D16-ZBM06 api-рекорд фрагов шире 7x7
    maxFragsHistory: histFrags,
    contradiction: xp.contradiction || frags.contradiction,
    bestSeries: series.length ? series[0] : null,
    series: series.slice(0, 5),
  };
}
function clanStatsView(info) {
  const sgZIU = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      return undefined;
    }
  };
  const statsZIU = sgZIU(info, 'statistics');
  const clanRawZIU = sgZIU(statsZIU, 'clan');
  const clan =
    clanRawZIU && typeof clanRawZIU === 'object'
      ? {
          battles: sgZIU(clanRawZIU, 'battles'),
          wins: sgZIU(clanRawZIU, 'wins'),
          damage_dealt: sgZIU(clanRawZIU, 'damage_dealt'),
        }
      : null; /* DH2114D16-ZIU04 бросающий геттер — нет данных, не бросок */
  if (!clan || typeof clan !== 'object') return null;
  const battlesRaw = counter(clan.battles);
  if (battlesRaw == null) return null;
  // HT07: 1e12 боёв клана — не факт: battles/winrate честно null.
  const battles = battlesRaw <= 10000000 ? battlesRaw : null;
  const wins = counter(clan.wins);
  const winsOk = battles != null && wins != null && wins <= battles;
  const damage = counter(clan.damage_dealt); // FV08: дробный счётчик — не факт
  const damageOk = damage != null && damage >= 0;
  return {
    battles: battles,
    wins: winsOk ? wins : null, // нет побед в ответе — неизвестно, не 0
    winrate: winsOk ? pct2(wins, battles) : null,
    avgDamage:
      battles && damageOk && damage <= Math.max(battles * 20000, 50000)
        ? Math.round(damage / battles)
        : null /* DH0029D17-ZLC01 честный один бой до 50000 не прячется капом среднего */,
    contradiction:
      // IT23-230: присутствующие битые wins/damage — явное противоречие.
      clan.wins != null && wins == null
        ? 'wins-invalid'
        : clan.damage_dealt != null && damage == null
          ? 'damage-invalid'
          : battles == null
            ? 'battles-out-of-range'
            : wins != null && wins > battles
              ? 'wins>battles'
              : damage != null && damage < 0
                ? 'damage<0'
                : battles === 0 && damage != null && damage > 0
                  ? 'damage-without-battles'
                  : // KB07-230: средний урон выше капа — явное
                    // противоречие, а не тихий avgDamage null.
                    battles > 0 &&
                      damage != null &&
                      damage > Math.max(battles * 20000, 50000) /* DH0029D17-ZLC01 */
                    ? 'damage-out-of-range'
                    : null,
  };
}
// П24AF-230 (owner escape 14 Dec 2026 16:11 CET): API mm_rating —
// НЕ отображаемый рейтинг сезона, а сырой ММ-индекс. Игра показывает
// рейтинг = 3000 + mm_rating * 10 (тот же mm_rating, что в реплеях:
// replay-parser, eigenein/wotbreplay-parser). Владелец: приложение
// показывало 302/Бронза при игровых 6017/Бриллиантовая — пороги лиг
// применялись к сырому индексу. Отрицательный mm — норма (калибровка
// 1445 => mm=-155,5, Бронза), а не «нет рейтинга». Диапазон сырого
// индекса ограничен отображаемым рейтингом 0..20000.
function displayRating(mm) {
  const v = num(mm);
  if (v == null || v <= -300 || v > 1700) return null; // П27EX-VP03 рейтинг <=0 — прочерк, не выдуманный 0
  const r = Math.round(3000 + v * 10);
  return r > 0 ? r : null;
}
// П25DA-RG01: остаток калибровки валиден только целым 0..1000;
// присутствующий, но битый остаток (мусор/1,5/-1/1001) — доверенного
// рейтинга и лиги нет, честный null, как во время калибровки.
function calibrationBroken(calibrationBattlesLeft) {
  if (calibrationBattlesLeft == null) return false;
  const left = num(calibrationBattlesLeft);
  return left == null || !Number.isInteger(left) || left < 0 || left > 1000;
}
function ratedLeague(mm, calibrationBattlesLeft, isRecalibration) {
  /* П25CI-PG01/PG02 */
  const v = displayRating(mm);
  const left = num(calibrationBattlesLeft);
  if (v == null || v <= 0) return null; // нет/мусор — не «Бронза»
  if (isRecalibration === true) return null; /* П25CI-PG01: повторная калибровка — лиги нет */
  if (isRecalibration != null && typeof isRecalibration !== 'boolean') return null; // П26DZ-TS01 битый тип — лиги нет
  if (calibrationBroken(calibrationBattlesLeft)) return null; // П25DA-RG01
  if (left != null && left !== 0) return null; // калибровка не завершена/битая
  if (v < 2000) return 'Бронза';
  if (v < 3000) return 'Серебро';
  if (v < 4000) return 'Золото';
  if (v < 5000) return 'Платина';
  return 'Бриллиантовая';
}
// П24AF-230: детектор класса сезонного рейтинга для гейта: сырой
// mm_rating нигде не сравнивается с порогами лиг и не показывается
// как рейтинг; сезонные бои не подменяются карьерными.
function auditSeasonRating(sources) {
  const s = sources && typeof sources === 'object' ? sources : {};
  const problems = [];
  const has = (k, sub) => typeof s[k] === 'string' && s[k].includes(sub);
  // Строка собрана из частей, чтобы аудит не находил сам себя.
  // Фаза 31 (17 Dec 2026): displayRating считает в const r и возвращает
  // r > 0 ? r : null (П27EX-VP03) — аудит ждал прежнюю форму return
  // Math.round(...) и краснел при живой конверсии. Принимаются обе формы,
  // сама конверсия 3000 + v * 10 по-прежнему обязательна.
  const wgSrc = typeof s.wg === 'string' ? s.wg : '';
  const drStart = wgSrc.indexOf('function displayRating(');
  const drBody = drStart < 0 ? '' : wgSrc.slice(drStart, wgSrc.indexOf('\n}', drStart));
  if (
    !drBody.includes('Math.round(3000 + v * ' + '10)') ||
    !drBody.includes('return r > 0 ? r : ' + 'null;')
  )
    problems.push('нет конверсии mm_rating в рейтинг сезона');
  if (!has('mainCore', 'displayRating(rating.mm_rating)'))
    problems.push('buildCareer пишет сырой mm_rating вместо рейтинга сезона');
  if (!has('sectionA', 'ratedBattlesSeason'))
    problems.push('seasonView не использует сезонные бои API');
  if (has('renderer', 'рейтинговых боёв: ' + '$' + '{fmt(v.ratedBattles)}'))
    problems.push('карточка сезона показывает карьерные бои как сезонные');
  if (!has('wg', "return 'Бриллиантовая'") || has('sectionA', "ru: 'Алмаз'"))
    problems.push('лига названа не как в игре (Бриллиантовая)');
  return problems;
}
// biome-ignore format: компактно, модуль >600 до NS28
function ratingView(rating) {
  // DH0206D17-ZLZ13: снимок полей через safeField — бросающий
  // геттер mm_rating даёт честный null рейтинга/лиги, не бросок.
  const srcZLZ = rating && typeof rating === 'object' ? rating : {};
  const seasonSrcZLZ = Ids.safeField(srcZLZ, 'current_season');
  const r = {
    mm_rating: Ids.safeField(srcZLZ, 'mm_rating'),
    current_season: seasonSrcZLZ && typeof seasonSrcZLZ === 'object'
      ? { id: Ids.safeField(seasonSrcZLZ, 'id') }
      : seasonSrcZLZ,
    calibration_battles_left: Ids.safeField(srcZLZ, 'calibration_battles_left'),
    is_recalibration: Ids.safeField(srcZLZ, 'is_recalibration'),
    battles: Ids.safeField(srcZLZ, 'battles'),
  };
  const mm = num(r.mm_rating);
  const seasonRaw =
    r.current_season && typeof r.current_season === 'object'
      ? r.current_season.id
      : r.current_season;
  const season = counter(seasonRaw);
  const leftRaw = num(r.calibration_battles_left);
  // ПET4-230 (ET09): калибровка — целое 0..1000; 1e21 — противоречие.
  const leftValid = leftRaw != null && Number.isInteger(leftRaw) && leftRaw >= 0 && leftRaw <= 1000;
  const left = leftValid ? leftRaw : null;
  const isRecal = r.is_recalibration === true;
  const broken =
    calibrationBroken(r.calibration_battles_left) ||
    (r.is_recalibration != null && typeof r.is_recalibration !== 'boolean'); // П25DA-RG01 + П26DZ-TS01
  const calibrating = (left != null && left > 0) || isRecal || broken; // IT01
  // П26DM-230 SE03: рейтинг и лига — только при доказуемых боях сезона
  // больше нуля либо явно завершённой калибровке (left === 0); ноль
  // боёв с mm_rating 0 не даёт выдуманные 3000/«Золото».
  const seasonBattles = counter(r.battles);
  // biome-ignore format: П27HU-YO10 явные 0 боёв закрывают рейтинг; П28KB28-KM05 битые бои — прочерк, модуль >600 до KB28
  const noSeasonRating = seasonBattles === 0 || seasonBattles > 1000000 || (r.battles != null && seasonBattles == null) || // П28NS28-NS06 бои сезона выше физического капа 1 млн — противоречие, не доказательство лиги
    (!(seasonBattles > 0) && left !== 0);
  const league = isRecal || broken || noSeasonRating ? null : ratedLeague(mm, left);
  return {
    // П24AF-230: mmRating — отображаемый рейтинг сезона; в калибровке
    // игра рейтинг не показывает — честный null, не 3000 из mm=0.
    mmRating: calibrating || noSeasonRating ? null : displayRating(mm), // П26DM-230 SE03
    league: league, // только вычисляемая из mm_rating после калибровки
    leagueComputed: league != null,
    leagueLabel: broken || noSeasonRating ? null : calibrating ? 'калибровка' : league, // П26DM-230 SE03 // П25DA-RG01 битая калибровка — «—», не выдуманная калибровка
    calibrating: calibrating,
    contradiction: seasonBattles > 1000000 ? 'season-battles-out-of-range' : (mm != null && displayRating(mm) == null) || broken ? 'rating-out-of-range' : null, // П28NS28-NS06
    currentSeason: season != null && season > 0 && season <= 10000 ? season : null, // HT31
    calibrationBattlesLeft: left,
    // Только настоящий boolean: строка 'false' раньше читалась как true.
    isRecalibration: typeof r.is_recalibration === 'boolean' ? r.is_recalibration : null,
    position: null, // позиций в API нет — не выдумываем
    positionLabel: 'позиция в рейтинге API не публикует',
  };
}
function aggregateExpected(samples, opts) {
  // Явный minBattlesPerTank=0 не заменяется молча на 100; мусор — 100.
  const minIn = counter(opts && opts.minBattlesPerTank);
  const minBattles = minIn != null ? minIn : 100;
  // Дедуп как ПА13: один (accountId,tankId) — один сэмпл, побеждает больший по боям (при равенстве — последний); без accountId — один
  // анонимный на танк, отдельных игроков не выдумываем.
  const deduped = new Map();
  const conflictedSamples = new Set(); // П26DX-230 (TK03)
  let anonSeq = 0;
  for (const rawSampleZLZ of Array.isArray(samples) ? samples : []) {
    // DH0206D17-ZLZ05: сэмпл снимком один раз; владелец — пара
    // accountId+region, один id в eu и na — разные аккаунты.
    const s =
      rawSampleZLZ && typeof rawSampleZLZ === 'object'
        ? {
            tankId: Ids.safeField(rawSampleZLZ, 'tankId'),
            accountId:
              Ids.safeField(rawSampleZLZ, 'accountId') ??
              Ids.safeField(rawSampleZLZ, 'account_id') ??
              Ids.safeField(rawSampleZLZ, 'ownerAccountId'),
            region:
              Ids.safeField(rawSampleZLZ, 'region') ??
              Ids.safeField(rawSampleZLZ, 'ownerRegion') ??
              Ids.safeField(rawSampleZLZ, 'owner_region'),
            battles: Ids.safeField(rawSampleZLZ, 'battles'),
            wins: Ids.safeField(rawSampleZLZ, 'wins'),
            damage: Ids.safeField(rawSampleZLZ, 'damage'),
            frags: Ids.safeField(rawSampleZLZ, 'frags'),
          }
        : rawSampleZLZ;
    const tankId = s ? counter(s.tankId) : null;
    // IT33-230: tankId выше правдоподобного капа — не танк.
    if (!s || tankId == null || tankId <= 0 || tankId > 10000000 || !counter(s.battles)) continue;
    // ПET3-230 (ET07): объект accountId — не "[object Object]" на всех:
    // валидный id дедупится, битый — отдельный сэмпл, не слияние.
    const accId = Extra.canonId(s.accountId); // IT12: '+7' = 7
    const accKey =
      accId != null && accId > 0
        ? 'acc' + accId
        : typeof s.accountId === 'string' && s.accountId.trim()
          ? 'accs:' + s.accountId.trim()
          : s.accountId == null
            ? 'anon'
            : 'bad' + anonSeq++;
    const regRawZLZ = typeof s.region === 'string' ? s.region.trim().toLowerCase() : '';
    const regKeyZLZ =
      regRawZLZ === 'com'
        ? 'na'
        : ['eu', 'na', 'asia', 'ru'].includes(regRawZLZ)
          ? regRawZLZ
          : regRawZLZ
            ? 'bad:' + regRawZLZ
            : '';
    const key = accKey + '|' + regKeyZLZ + '|' + tankId; // DH0206D17-ZLZ05
    const prev = deduped.get(key);
    // FJ07-230: при равных боях мусорный сэмпл не вытесняет валидный.
    const validity = (x) => {
      const b = counter(x.battles);
      let v = 0;
      if (counter(x.wins) != null && counter(x.wins) <= b) v += 1;
      if (counter(x.damage) != null && counter(x.damage) <= Math.max(b * 20000, 50000))
        v += 1; /* DH0029D17-ZLC02 */
      if (counter(x.frags) != null && counter(x.frags) <= Math.max(b * 7, 14))
        v += 1; /* DH0029D17-ZLC03 */
      return v;
    };
    // П26DX-230 (TK03): равные бои и валидность при разных счётчиках —
    // конфликтный сэмпл исключается целиком, порядок входа не решает.
    if (conflictedSamples.has(key)) continue;
    if (
      prev &&
      counter(s.battles) === counter(prev.battles) &&
      validity(s) === validity(prev) &&
      (counter(s.wins) !== counter(prev.wins) ||
        counter(s.damage) !== counter(prev.damage) ||
        counter(s.frags) !== counter(prev.frags))
    ) {
      deduped.delete(key);
      conflictedSamples.add(key);
      continue;
    }
    if (
      !prev ||
      counter(s.battles) > counter(prev.battles) ||
      (counter(s.battles) === counter(prev.battles) && validity(s) > validity(prev))
    )
      deduped.set(key, s);
  }
  const byTank = {};
  for (const s of deduped.values()) {
    const b = counter(s.battles);
    const tankId = counter(s.tankId);
    const t =
      byTank[tankId] ||
      (byTank[tankId] = {
        tankId: tankId,
        battles: 0,
        players: 0,
        wins: 0,
        winsBattles: 0,
        damage: 0,
        damageBattles: 0,
        frags: 0,
        fragsBattles: 0,
        overflow: false,
      });
    // FV07: сумма за safe-integer — не выдуманное точное число:
    // battles насыщается на границе, метрики честно unknown (null).
    const addSafe = (cur, add) => {
      if (!Number.isSafeInteger(cur + add)) {
        t.overflow = true;
        return Number.MAX_SAFE_INTEGER;
      }
      return cur + add;
    };
    if (b > 10000000) t.overflow = true; // GJ19: сэмпл за lifetime-капом — не enough
    t.battles = addSafe(t.battles, b);
    t.players += 1;
    const w = counter(s.wins);
    if (w != null && w <= b) {
      t.wins = addSafe(t.wins, w);
      t.winsBattles = addSafe(t.winsBattles, b);
    }
    // CI26/FV08: урон/фраги — целые счётчики; выше физических на бой
    // или дробные — сэмпл не в среднее.
    if (counter(s.damage) != null && counter(s.damage) <= Math.max(b * 20000, 50000)) {
      /* DH0029D17-ZLC02 один бой до 50000 в ожидаемое среднее */
      t.damage = addSafe(t.damage, counter(s.damage));
      t.damageBattles = addSafe(t.damageBattles, b);
    }
    if (counter(s.frags) != null && counter(s.frags) <= Math.max(b * 7, 14)) {
      /* DH0029D17-ZLC03 фраги одного боя до рекорда 14 */
      t.frags = addSafe(t.frags, counter(s.frags));
      t.fragsBattles = addSafe(t.fragsBattles, b);
    }
  }
  const need = Math.max(1, minBattles);
  // HT05: точное half-up на BigInt, как pct2 (53/20=2.65 -> 2.7, не 2.6).
  const exp = (sum, n, digits) => {
    if (n < need) return null;
    const scale = 10n ** BigInt(digits);
    const scaled = BigInt(sum) * scale;
    const d = BigInt(n);
    const q = (scaled % d) * 2n >= d ? scaled / d + 1n : scaled / d;
    return Number(q) / Number(scale);
  };
  return Object.values(byTank)
    .map((t) => ({
      tankId: t.tankId,
      players: t.players,
      // HT04: сэмпл за lifetime-капом/overflow — бои не факт, а null.
      battles: t.overflow ? null : t.battles,
      // DM18-230: enough — каждая метрика набрала порог и знаменатель
      // ненулевой (min=0 при всех null — не enough).
      // ПАИ5: явный min=0 — вызывающий принял любую наличную выборку:
      // enough при известных боях и победах (DM18: без побед — не enough,
      // expectedWinrate был бы null). Порог >0 — каждая метрика набрала его.
      enough:
        !t.overflow &&
        (minBattles === 0
          ? t.battles > 0 && t.winsBattles > 0
          : [t.battles, t.winsBattles, t.damageBattles, t.fragsBattles].every(
              (n) => n > 0 && n >= minBattles,
            )),
      expectedDamage: t.overflow ? null : exp(t.damage, t.damageBattles, 1),
      expectedFrags: t.overflow ? null : exp(t.frags, t.fragsBattles, 3),
      expectedWinrate: !t.overflow && t.winsBattles >= need ? pct2(t.wins, t.winsBattles) : null,
    }))
    .sort((a, b) =>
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
}
function reconcileReplay(replay, apiEntry) {
  if (!replay || !apiEntry) return { ok: false, reason: 'no-data' };
  const rd = num(replay.damage);
  const ad = num(apiEntry.damage);
  if (rd == null || ad == null) return { ok: false, reason: 'no-damage' };
  // CI27: отрицательный/невозможный урон — не match.
  // KB06-230: урон боя — целый счётчик, дробный 100.5 не факт матча.
  const dmgOk = (v) =>
    Number.isInteger(v) &&
    v >= 0 &&
    v <= 50000; /* DH0029D17-ZLC04 физический кап боя 50000, не среднего */
  if (!dmgOk(rd) || !dmgOk(ad))
    return { ok: false, reason: 'impossible-damage', replayDamage: rd, apiDamage: ad };
  return rd === ad
    ? { ok: true, reason: 'match' }
    : { ok: false, reason: 'damage-mismatch', replayDamage: rd, apiDamage: ad };
}
module.exports = {
  SESSION_IDLE_MS,
  WG_ID_BATCH,
  ACCOUNT_INFO_FIELDS_BASE,
  ACCOUNT_INFO_FIELDS_EXTRA,
  tankBattleDiff,
  identifyBattleTankByTime,
  accountInfoFields,
  chunkIds,
  requestBudget,
  masteryVerdict,
  battleEntryKey: Ids.battleEntryKey,
  isDuplicateBattle: Ids.isDuplicateBattle,
  missedBattlesAggregate: Ids.missedBattlesAggregate,
  sessionStreak,
  sessionIdleState: Extra.sessionIdleState,
  sessionVsCareer: Extra.sessionVsCareer,
  sessionSnapshot: Extra.sessionSnapshot,
  sessionCounterGuard: Extra.sessionCounterGuard,
  dataAgeBadge,
  periodBounds: Extra.periodBounds,
  encyclopediaInvalidation: Extra.encyclopediaInvalidation,
  recordsView,
  clanStatsView,
  ratedLeague,
  displayRating,
  auditSeasonRating,
  ratingView,
  isMaintenanceSignal,
  wgErrorKind,
  probeVerdict,
  retryPlan,
  createMaintenanceProber,
  samplingPlan: Extra.samplingPlan,
  aggregateExpected,
  replayDedupKey,
  reconcileReplay,
  vehicleProfileFields: Vehicle.vehicleProfileFields,
  parseVehicleProfile: Vehicle.parseVehicleProfile,
  parseTournamentTeams: Extra.parseTournamentTeams,
  battleLifeTimeView: Extra.battleLifeTimeView,
};
