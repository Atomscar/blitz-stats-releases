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
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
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
  const list = Array.isArray(ids) ? ids.filter((x) => x != null) : [];
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
function sessionIdleState(session, lastBattleAtMs, nowMs) {
  const now = num(nowMs) > 0 ? num(nowMs) : Date.now();
  const last = num(lastBattleAtMs);
  const started = session && session.startedAt ? Date.parse(session.startedAt) : null;
  const ref = last != null && last > 0 ? last : Number.isFinite(started) ? started : null;
  if (ref == null) return { idle: false, idleMs: null, label: null };
  const idleMs = Math.max(0, now - ref);
  const idle = idleMs >= SESSION_IDLE_MS;
  return {
    idle: idle,
    idleMs: idleMs,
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
    return n != null && n >= 0 ? n : null;
  };
  const sWr = pct(session.winrate);
  const cWr = pct(career.winrate);
  const sDmg = dmg(session.avgDamage);
  const cDmg = dmg(career.avgDamage);
  return {
    battles,
    winrate: sWr,
    careerWinrate: cWr,
    winrateDeltaPct: sWr != null && cWr != null ? +(sWr - cWr).toFixed(2) : null,
    avgDamage: sDmg,
    careerAvgDamage: cDmg,
    avgDamageDelta: sDmg != null && cDmg != null ? sDmg - cDmg : null,
  };
}
function sessionSnapshot(session, career, nowMs) {
  if (!session || typeof session !== 'object') return null;
  return {
    at: new Date(num(nowMs) > 0 ? num(nowMs) : Date.now()).toISOString(),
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
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!m) return null;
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
  if (!base || !Number.isSafeInteger(days)) return null;
  const p = base.split('-');
  const dt = new Date(Date.UTC(2000, Number(p[1]) - 1, Number(p[2])));
  // setUTCFullYear: год 99 не превращается в 1999, как в конструкторе Date.
  dt.setUTCFullYear(Number(p[0]));
  dt.setUTCDate(dt.getUTCDate() + days);
  const pad = (v) => String(v).padStart(2, '0');
  return (
    String(dt.getUTCFullYear()).padStart(4, '0') +
    '-' +
    pad(dt.getUTCMonth() + 1) +
    '-' +
    pad(dt.getUTCDate())
  );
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
    minBattlesPerTank: minBattles != null && minBattles > 0 ? minBattles : 100,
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
  if (!entry || typeof entry !== 'object') return null;
  const dp =
    entry.default_profile && typeof entry.default_profile === 'object' ? entry.default_profile : {};
  const gun = dp.gun && typeof dp.gun === 'object' ? dp.gun : {};
  const positive = (v) => {
    const n = num(v);
    return n != null && n > 0 ? n : null;
  };
  const nonNegative = (v) => {
    const n = num(v);
    return n != null && n >= 0 ? n : null;
  };
  const modules =
    entry.modules && typeof entry.modules === 'object'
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
  const armorRaw = dp.armor && typeof dp.armor === 'object' ? dp.armor : null;
  const armor = armorRaw
    ? {
        hull: armorRaw.hull && typeof armorRaw.hull === 'object' ? armorRaw.hull : null,
        turret: armorRaw.turret && typeof armorRaw.turret === 'object' ? armorRaw.turret : null,
      }
    : null;
  const hp = positive(dp.hp);
  return {
    tankId: id,
    hp,
    speed: nonNegative(dp.speed_forward),
    fireRate: positive(gun.fire_rate),
    reload: positive(gun.reload_time),
    viewRange: positive(dp.turret && dp.turret.view_range),
    enginePower: positive(dp.engine && dp.engine.power),
    weight: positive(dp.weight),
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
  return {
    teams: teams,
    tournamentBattles: complete ? teams.reduce((s, t) => s + t.battles, 0) : null,
  };
}
function battleLifeTimeView(input) {
  const o = input || {};
  const total = statNum(o.careerBattleTime);
  const battles = statNum(o.careerBattles);
  // Только counter > 0: total=-100/battles=-2 раньше давали avgSec=50
  // available, sessionAvg=-30/0 — тоже available.
  if (
    o.hasToken &&
    total != null &&
    total > 0 &&
    battles != null &&
    Number.isSafeInteger(battles) &&
    battles > 0
  ) {
    const avgSec = Math.round(total / battles);
    if (avgSec > 0) {
      return {
        available: true,
        source: 'token',
        avgSec,
        label: 'среднее время боя — из приватных данных аккаунта',
      };
    }
  }
  const sesAvg = statNum(o.sessionAvgBattleTime);
  if (sesAvg != null && sesAvg > 0) {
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
    label: 'время жизни в бою API без входа через аккаунт не публикует',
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
    if (!Object.hasOwn(cur, id)) continue;
    const p = prev[id] && typeof prev[id] === 'object' ? prev[id] : null;
    const c = cur[id] && typeof cur[id] === 'object' ? cur[id] : null;
    if (!p || !c) continue;
    const pb = counter(p.battles);
    const cb = counter(c.battles);
    const pt = counter(p.lastBattleTime);
    const ct = counter(c.lastBattleTime);
    if ((pb != null && cb != null && cb < pb) || (pt != null && ct != null && ct < pt)) return true;
  }
  return false;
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
};
