// Blitz Stats — точность статистики WG, чистое ядро (2.2.8, ПТОЧ):
// вынесено из wg-accuracy.js, чтобы оба модуля были ≤600 строк.
// Хелперы num/counter/chunkIds живут здесь один раз (shared).
// ПТОЧ2-230 (2.3.0): невозможное — null, не 0/1/кламп. num — корень:
// раньше num(' ')=0, num(true)=1, num([])=0, counter('0x10')=16, и все
// потребители наследовали мусор как честные числа.
const SESSION_IDLE_MS = 30 * 60 * 1000; // п.91: таймаут сессии 30 мин
const WG_ID_BATCH = 100; // п.89: WG принимает до 100 id в одном запросе
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null; // '9'*400 — не Infinity-лига/бюджет
  }
  return null;
}
function counter(v) {
  const n = num(v);
  return n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
// Внутренние статистики сессии/карьеры — только настоящие числа:
// строка/bool здесь означает битый объект, а не данные WG.
function statNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function chunkIds(ids, size) {
  // Дробный размер (2.5) давал батчи 2/3/1 — невозможное заменяется
  // дефолтом целиком, а не округляется в «почти верный» размер.
  const n = Number.isSafeInteger(size) && size > 0 ? Math.min(WG_ID_BATCH, size) : WG_ID_BATCH;
  // В WG-запрос — только валидные id без дублей: 0/-1/2.5/'x' раньше
  // уезжали в account_id= как есть, дубль тратил слот батча.
  const list = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : []).map((x) => counter(x)).filter((x) => x != null && x > 0),
    ),
  );
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
function sessionIdleState(session, lastBattleAtMs, nowMs) {
  const now = num(nowMs) > 0 ? num(nowMs) : Date.now();
  const last = num(lastBattleAtMs);
  const started = session && session.startedAt ? Date.parse(session.startedAt) : null;
  // Правдоподобие метки: сессия/бой раньше 2010 или «пауза» дольше года —
  // битый store, не idle в десятилетия (startedAt=1970 давал 57 лет).
  const plausible = (v) => v != null && v >= Date.UTC(2010, 0, 1) && now - v <= 366 * 86400000;
  const ref = plausible(last) ? last : plausible(started) ? started : null;
  if (ref == null) {
    const future = last != null && last > now + 60000;
    return {
      idle: false,
      idleMs: null,
      clockSkew: future,
      label: future ? 'время последнего боя из будущего — проверьте часы' : null,
    };
  }
  if (ref > now) {
    // Последний бой «из будущего»: не молчаливая свежесть idleMs=0, а
    // честный clockSkew (как dataAgeBadge); малый сдвиг — ещё не idle.
    const skewMs = ref - now;
    return {
      idle: false,
      idleMs: skewMs <= 60000 ? 0 : null,
      clockSkew: true,
      label: skewMs <= 60000 ? null : 'время последнего боя из будущего — проверьте часы',
    };
  }
  const idleMs = now - ref;
  const idle = idleMs >= SESSION_IDLE_MS;
  return {
    idle: idle,
    idleMs: idleMs,
    clockSkew: false,
    label: idle ? 'пауза больше 30 мин — сессия ждёт следующего боя' : null,
  };
}
function sessionVsCareer(session, career) {
  if (!session || !career || typeof session !== 'object' || typeof career !== 'object') return null;
  const battles =
    Number.isSafeInteger(session.battles) && session.battles > 0 ? session.battles : null;
  if (battles == null) return null;
  // Винрейт вне 0..100 и отрицательный урон — невозможное: null, не
  // дельта +90 и не NaN (avgDamage='x' раньше давал avgDamageDelta=NaN).
  const pct = (v) => {
    const n = statNum(v);
    return n != null && n >= 0 && n <= 100 ? n : null;
  };
  const dmg = (v) => {
    const n = statNum(v);
    // Средний урон за бой >20000 невозможен (пул HP команды меньше):
    // 1e21 — битый объект, не дельта.
    return n != null && n >= 0 && n <= 20000 ? n : null;
  };
  const sWr = pct(session.winrate);
  const cWr = pct(career.winrate);
  const sDmg = dmg(session.avgDamage);
  const cDmg = dmg(career.avgDamage);
  return {
    battles,
    winrate: sWr,
    careerWinrate: cWr,
    // 3 знака: -0.001 не теряется в 0, float-шум 0.45600000000000307
    // не выдаётся за точность.
    winrateDeltaPct: sWr != null && cWr != null ? +(sWr - cWr).toFixed(3) : null,
    avgDamage: sDmg,
    careerAvgDamage: cDmg,
    avgDamageDelta: sDmg != null && cDmg != null ? +(sDmg - cDmg).toFixed(3) : null,
  };
}
function sessionSnapshot(session, career, nowMs) {
  if (!session || typeof session !== 'object') return null;
  return {
    // nowMs вне диапазона Date (1e20) раньше ронял toISOString.
    at: new Date(
      num(nowMs) > 0 && num(nowMs) <= 8640000000000000 ? num(nowMs) : Date.now(),
    ).toISOString(),
    startedAt: session.startedAt || null,
    gameDay: session.gameDay || null,
    baseBattles: counter(session.baseBattles),
    baseWins: counter(session.baseWins),
    baseDamage: counter(session.baseDamage),
    careerBattles: career ? counter(career.regularBattles) : null,
    careerWins: career ? counter(career.wins) : null,
  };
}
function sessionCounterGuard(snapshot, career) {
  if (!snapshot || !career) return { ok: true, reason: null };
  const rolled = (base, cur) => base != null && cur != null && cur < base;
  if (
    rolled(counter(snapshot.baseBattles), counter(career.regularBattles)) ||
    rolled(counter(snapshot.baseWins), counter(career.wins)) ||
    rolled(counter(snapshot.baseDamage), counter(career.damageDealt))
  ) {
    return { ok: false, reason: 'counter-rollback' };
  }
  return { ok: true, reason: null };
}
// Дата строго YYYY-MM-DD и реально существующая; ISO-datetime снапшота
// нормализуется к его дню (лексикографика '2026-12-05T…' > '2026-12-05'
// раньше теряла снапшот того же дня). Мусор — null, не 1970.
function normalizeDate(value) {
  if (typeof value !== 'string') return null;
  const m = value
    .trim()
    .match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/,
    );
  if (!m) return null; // мусорный хвост (' hello', 'T99:99garbage') — не дата
  if (
    m[4] != null &&
    (Number(m[4]) > 23 || Number(m[5]) > 59 || (m[6] != null && Number(m[6]) > 59))
  ) {
    return null;
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(2000, mo - 1, d));
  dt.setUTCFullYear(y);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return m[1] + '-' + m[2] + '-' + m[3];
}
function shiftDate(dateStr, days) {
  const base = normalizeDate(dateStr);
  // Абсурдный сдвиг (1e15 дней) — мусор входа: честный null, не
  // '0NaN-NaN-NaN'. Представимый диапазон YYYY-MM-DD: 0000..9999;
  // сдвиг за его край насыщается на границе, а не форматирует
  // отрицательный год мусором ('00-1-12-31').
  if (!base || !Number.isSafeInteger(days) || Math.abs(days) > 3652500) return null;
  const p = base.split('-');
  const dt = new Date(Date.UTC(2000, Number(p[1]) - 1, Number(p[2])));
  // setUTCFullYear: год 99 не превращается в 1999, как в конструкторе Date.
  dt.setUTCFullYear(Number(p[0]));
  dt.setUTCDate(dt.getUTCDate() + days);
  const y = dt.getUTCFullYear();
  if (y < 0) return '0000-01-01';
  if (y > 9999) return '9999-12-31';
  const pad = (v) => String(v).padStart(2, '0');
  return String(y).padStart(4, '0') + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}
function periodBounds(snapshots, days, todayStr) {
  const today = normalizeDate(todayStr);
  if (!today || !Number.isSafeInteger(days) || days < 0) return null;
  const list = (Array.isArray(snapshots) ? snapshots : [])
    .map((s) => (s && typeof s === 'object' ? { snap: s, date: normalizeDate(s.date) } : null))
    .filter((x) => x && x.date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!list.length) return null;
  const target = shiftDate(today, -days);
  if (!target) return null; // huge days: границы периода не существует
  let from = null;
  for (const item of list) if (item.date <= target) from = item;
  if (!from) return null;
  return { fromDate: from.date, toDate: today, exact: from.date === target };
}
function encyclopediaInvalidation(prev, next) {
  if (!prev || !next) return { invalidate: false, reason: null };
  if (prev.gameVersion && next.gameVersion && prev.gameVersion !== next.gameVersion) {
    return { invalidate: true, reason: 'game_version' };
  }
  const a = prev.tanksUpdatedAt == null ? null : String(prev.tanksUpdatedAt);
  const b = next.tanksUpdatedAt == null ? null : String(next.tanksUpdatedAt);
  if (a != null && b != null && a !== b) {
    return { invalidate: true, reason: 'tanks_updated_at' };
  }
  // Поле исчезло из info — свежесть кэша больше не доказать: инвалидация,
  // иначе энциклопедия stale навсегда.
  if (a != null && b == null) return { invalidate: true, reason: 'tanks_updated_at_missing' };
  if (prev.gameVersion && !next.gameVersion) {
    return { invalidate: true, reason: 'game_version_missing' };
  }
  // Поле появилось при пустом prev: кэш строился без маркера свежести,
  // его актуальность не доказать — инвалидация, как при исчезновении.
  if (!prev.gameVersion && next.gameVersion) {
    return { invalidate: true, reason: 'game_version_appeared' };
  }
  if (a == null && b != null) return { invalidate: true, reason: 'tanks_updated_at_appeared' };
  return { invalidate: false, reason: null };
}
function samplingPlan(input) {
  const o = input || {};
  // В план запросов к WG попадают только валидные id: counter > 0.
  // -5/1.5/0 раньше оставались в плане как настоящие аккаунты.
  const ids = Array.from(
    new Set(
      (Array.isArray(o.accountIds) ? o.accountIds : [])
        .map((x) => counter(x))
        .filter((x) => x != null && x > 0),
    ),
  );
  const batches = chunkIds(ids, WG_ID_BATCH);
  const minBattles = counter(o.minBattlesPerTank);
  return {
    accounts: ids.length,
    batches: batches,
    requests: batches.length,
    // Явный 0 — выбор вызывающего, не повод молча подставить 100.
    minBattlesPerTank: minBattles != null ? minBattles : 100,
    note: 'фундамент: живые запросы с ключом — только в П8 (№155)',
  };
}
function vehicleProfileFields() {
  return (
    'tank_id,modules,default_profile.hp,default_profile.speed_forward,' +
    'default_profile.gun.fire_rate,default_profile.gun.reload_time,' +
    'default_profile.turret.view_range,default_profile.engine.power,' +
    'default_profile.weight,default_profile.armor.hull,' +
    'default_profile.armor.turret'
  );
}
function parseVehicleProfile(data, tankId) {
  const id = counter(tankId);
  if (id == null || id <= 0) return null;
  const entry = data && data.data ? data.data[id] : null;
  const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!plain(entry)) return null;
  const dp = plain(entry.default_profile) ? entry.default_profile : {};
  const gun = plain(dp.gun) ? dp.gun : {};
  // Верхние границы паспорта с запасом: weight=1e21/hp=1e21 — не ТТХ.
  const positive = (v, max) => {
    const n = num(v);
    return n != null && n > 0 && n <= max ? n : null;
  };
  const nonNegative = (v, max) => {
    const n = num(v);
    return n != null && n >= 0 && n <= max ? n : null;
  };
  // modules — объект id->модуль; массив раньше выдумывал id из индексов.
  const modules = plain(entry.modules)
    ? Object.keys(entry.modules)
        .map((k) => {
          const m = entry.modules[k] || {};
          const moduleId = counter(k);
          return {
            id: moduleId != null && moduleId > 0 ? moduleId : null,
            type: m.type || null,
            name: m.name || null,
          };
        })
        .filter((m) => m.id != null)
    : [];
  // ПТОЧ2-230: armor.hull/turret запрашиваются в fields — обязаны
  // попадать в результат, а не теряться молча. hp=0 — не данные.
  const armorRaw = plain(dp.armor) ? dp.armor : null;
  // Броня — объект {front,sides,rear} с числами мм; массив [1,2] или
  // мусорные значения — не паспорт.
  const armorPart = (v) => {
    if (!plain(v)) return null;
    const vals = Object.values(v);
    return vals.length && vals.every((x) => num(x) != null && num(x) >= 0 && num(x) <= 1000)
      ? v
      : null;
  };
  const armor = armorRaw
    ? { hull: armorPart(armorRaw.hull), turret: armorPart(armorRaw.turret) }
    : null;
  const hp = positive(dp.hp, 100000);
  return {
    tankId: id,
    hp,
    speed: nonNegative(dp.speed_forward, 200),
    fireRate: positive(gun.fire_rate, 1000),
    reload: positive(gun.reload_time, 600),
    viewRange: positive(plain(dp.turret) ? dp.turret.view_range : null, 1000),
    enginePower: positive(plain(dp.engine) ? dp.engine.power : null, 10000),
    weight: positive(dp.weight, 1000000),
    armor,
    modules: modules,
    hasData: hp != null || modules.length > 0,
  };
}
function parseTournamentTeams(data, accountId) {
  const raw = data && data.data ? data.data : null;
  const list = Array.isArray(raw)
    ? raw
    : raw && Array.isArray(raw[accountId])
      ? raw[accountId]
      : [];
  const teams = list
    .filter((t) => t && typeof t === 'object')
    .map((t) => {
      const teamId = counter(t.team_id != null ? t.team_id : t.id);
      return {
        teamId: teamId != null && teamId > 0 ? teamId : null,
        name: t.name || null,
        battles: counter(t.battles),
        wins: counter(t.wins),
      };
    });
  // ПТОЧ2-230: неполные/невозможные данные — tournamentBattles null,
  // не частичная сумма из мусора: battles=-5, wins>battles и дубль
  // team_id (суммировался дважды) раньше давали число.
  const seen = new Set();
  let complete = teams.length > 0;
  for (const t of teams) {
    if (
      t.teamId == null ||
      t.battles == null ||
      t.wins == null ||
      t.wins > t.battles ||
      seen.has(t.teamId)
    ) {
      complete = false;
      break;
    }
    seen.add(t.teamId);
  }
  const total = complete ? teams.reduce((s, t) => s + t.battles, 0) : null;
  return {
    teams: teams,
    // Сумма за safe integer — не точное число, а честный null.
    tournamentBattles: total != null && Number.isSafeInteger(total) ? total : null,
  };
}
function battleLifeTimeView(input) {
  const o = input || {};
  const total = statNum(o.careerBattleTime);
  const battles = statNum(o.careerBattles);
  // Только counter > 0: total=-100/battles=-2 раньше давали avgSec=50
  // available, sessionAvg=-30/0 — тоже available.
  const hasToken = o.hasToken === true; // строка 'false' — не токен
  // Среднее время боя: 1..3600 c с запасом; 0.4 c и 1e21 — не данные.
  const plausibleAvg = (v) => v != null && v >= 1 && v <= 3600;
  if (
    hasToken &&
    total != null &&
    total > 0 &&
    battles != null &&
    Number.isSafeInteger(battles) &&
    battles > 0
  ) {
    const avgSec = Math.round(total / battles);
    if (plausibleAvg(avgSec)) {
      return {
        available: true,
        source: 'token',
        avgSec,
        label: 'среднее время боя — из приватных данных аккаунта',
      };
    }
  }
  const sesAvg = statNum(o.sessionAvgBattleTime);
  if (plausibleAvg(sesAvg)) {
    return {
      available: true,
      source: 'session',
      avgSec: sesAvg,
      label: 'среднее время боя — по сессии (карьерное время даёт только вход через аккаунт)',
    };
  }
  return {
    available: false,
    source: 'none',
    avgSec: null,
    // Токен есть, но среднее не названо/округлилось в 0 — подпись не
    // врёт про отсутствующий вход.
    label: hasToken
      ? 'среднее время боя API не назвало, хотя вход через аккаунт есть'
      : 'время жизни в бою API без входа через аккаунт не публикует',
  };
}
function tankBattleDiff(prev, cur) {
  const rows = [];
  if (!cur || typeof cur !== 'object') return rows;
  const before = prev && typeof prev === 'object' ? prev : {};
  for (const id of Object.keys(cur)) {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) continue;
    const c = cur[id] && typeof cur[id] === 'object' ? cur[id] : null;
    if (!c) continue;
    const baselineMissing = !Object.hasOwn(before, id);
    const p = baselineMissing
      ? {}
      : before[id] && typeof before[id] === 'object'
        ? before[id]
        : null;
    if (!p) continue;
    const curBattles = counter(c.battles);
    const prevBattles = baselineMissing ? 0 : counter(p.battles);
    if (curBattles == null || prevBattles == null) continue;
    const db = curBattles - prevBattles;
    if (db <= 0) continue;
    rows.push({
      tankId: Number(id),
      battles: db,
      lastBattleTime: counter(c.lastBattleTime),
      prevLastBattleTime: baselineMissing ? null : counter(p.lastBattleTime),
      baselineMissing,
    });
  }
  rows.sort((a, b) => b.battles - a.battles || a.tankId - b.tankId);
  return rows;
}
function hasTankRollback(prev, cur) {
  if (!prev || typeof prev !== 'object' || !cur || typeof cur !== 'object') return false;
  for (const id of Object.keys(prev)) {
    // Танк исчез из текущего снимка — сигнал расхождения, не «всё цело»:
    // утверждать бой по такому baseline нельзя.
    if (!Object.hasOwn(cur, id)) return true;
    const p = prev[id] && typeof prev[id] === 'object' ? prev[id] : null;
    const c = cur[id] && typeof cur[id] === 'object' ? cur[id] : null;
    if (!p || !c) return true;
    const pb = counter(p.battles);
    const cb = counter(c.battles);
    if (pb != null && cb == null) return true; // бои стали мусором
    const pt = counter(p.lastBattleTime);
    const ct = counter(c.lastBattleTime);
    if ((pb != null && cb != null && cb < pb) || (pt != null && ct != null && ct < pt)) return true;
  }
  return false;
}
function streakKind(e) {
  if (!e || counter(e.battles) !== 1) return null; // агрегат/битая запись рвёт серию
  const w = counter(e.wins);
  const l = counter(e.losses);
  const d = counter(e.draws);
  if (
    (e.wins != null && w == null) ||
    (e.losses != null && l == null) ||
    (e.draws != null && d == null)
  ) {
    return null;
  }
  // Противоречие счётчиков (wins=1 и losses=1 при одном бое) — неизвестно,
  // не «победа» по первому попавшемуся полю.
  if ((w || 0) + (l || 0) + (d || 0) > 1) return null;
  let kind = null;
  if (w === 1) kind = 'win';
  else if (l === 1) kind = 'loss';
  else if (d === 1 || e.result === 'draw') kind = 'draw';
  else if (w === 0 && l === 0 && e.draws == null) kind = 'draw';
  else if (w === 0 && e.losses == null) kind = 'loss';
  const flagKind =
    e.result === 'win' || e.result === 'loss' || e.result === 'draw'
      ? e.result
      : e.win === true
        ? 'win'
        : e.win === false
          ? 'loss'
          : null;
  if (kind && flagKind && kind !== flagKind) return null;
  return kind || flagKind;
}

// Код WG — целый токен (или токен с суффиксом _...), а не подстрока:
// NOT_MAINTENANCE_MODE — не техработы, ACCOUNT_ID_LIST_LIMIT_EXCEEDED —
// не rate-limit.
function hasWgCode(msg, codes) {
  const tokens = String(msg || '')
    .toUpperCase()
    .split(/[^A-Z0-9_]+/)
    .filter(Boolean);
  // Только точный токен: INVALID_FIELD_X — не INVALID_FIELD.
  return codes.some((c) => tokens.includes(c));
}
const WG_AUTH_CODES = [
  'INVALID_APPLICATION_ID',
  'APPLICATION_ID_NOT_SPECIFIED',
  'INVALID_ACCESS_TOKEN',
  'ACCESS_TOKEN_EXPIRED',
  'ACCESS_TOKEN_INVALID',
  'AUTHENTICATION',
  'UNAUTHORIZED',
];

function replayDedupKey(replay) {
  if (!replay || typeof replay !== 'object') return null;
  const arena =
    replay.arenaId != null
      ? replay.arenaId
      : replay.arena_id != null
        ? replay.arena_id
        : replay.arenaUniqueId != null
          ? replay.arenaUniqueId
          : null;
  // arenaId 0/отрицательный/мусор — не ключ: раньше все такие бои
  // схлопывались в один 'arena|0'. Большой id строкой (>2^53) сохраняем.
  if (typeof arena === 'string' && /^[1-9]\d*$/.test(arena.trim())) {
    return 'arena|' + arena.trim();
  }
  if (typeof arena === 'number' && Number.isSafeInteger(arena) && arena > 0) {
    return 'arena|' + arena;
  }
  const ts = num(replay.timestampSecs != null ? replay.timestampSecs : replay.timestamp_secs);
  if (ts == null || ts <= 0) return null;
  const tankId = replay.tankId == null ? null : counter(replay.tankId);
  if (replay.tankId != null && (tankId == null || tankId <= 0)) return null;
  return [ts, tankId == null ? '' : tankId].join('|');
}

function dataAgeBadge(updatedAtMs, nowMs) {
  const at = num(updatedAtMs);
  // Метка раньше 2010 (updatedAt=1) — не «20799 дн назад», а неизвестно.
  if (at == null || at < Date.UTC(2010, 0, 1)) {
    return { ageMs: null, stale: false, clockSkew: false, label: 'дата данных сервера неизвестна' };
  }
  // Явно переданный мусорный now не подменяется Date.now молча.
  const now = nowMs == null ? Date.now() : num(nowMs);
  if (now == null || now < Date.UTC(2010, 0, 1)) {
    return { ageMs: null, stale: false, clockSkew: false, label: 'дата данных сервера неизвестна' };
  }
  const diff = now - at;
  if (diff < 0) {
    // Метка из будущего: малый сдвиг часов (≤60 с) — «только что» с флагом,
    // большой — честно неизвестно, не выдуманная свежесть и не минус.
    if (diff >= -60000) {
      return { ageMs: 0, stale: false, clockSkew: true, label: 'данные сервера: только что' };
    }
    return {
      ageMs: null,
      stale: true,
      clockSkew: true,
      label: 'данные сервера: время из будущего — проверьте часы',
    };
  }
  const min = Math.floor(diff / 60000);
  const label =
    min < 1
      ? 'данные сервера: только что'
      : min < 60
        ? 'данные сервера: ' + min + ' мин назад'
        : min < 48 * 60
          ? 'данные сервера: ' + Math.floor(min / 60) + ' ч назад'
          : 'данные сервера: ' + Math.floor(min / (24 * 60)) + ' дн назад';
  return { ageMs: diff, stale: diff > 30 * 60000, clockSkew: false, label: label };
}
module.exports = {
  tankBattleDiff,
  hasTankRollback,
  SESSION_IDLE_MS,
  WG_ID_BATCH,
  num,
  counter,
  chunkIds,
  sessionIdleState,
  sessionVsCareer,
  sessionSnapshot,
  sessionCounterGuard,
  periodBounds,
  shiftDate,
  normalizeDate,
  encyclopediaInvalidation,
  samplingPlan,
  vehicleProfileFields,
  parseVehicleProfile,
  parseTournamentTeams,
  battleLifeTimeView,
  streakKind,
  hasWgCode,
  WG_AUTH_CODES,
  replayDedupKey,
  dataAgeBadge,
};
