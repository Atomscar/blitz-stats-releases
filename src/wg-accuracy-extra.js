// Blitz Stats — точность статистики WG, чистое ядро (2.2.8, ПТОЧ):
// вынесено из wg-accuracy.js, чтобы оба модуля были ≤600 строк.
// Хелперы num/counter/chunkIds живут здесь один раз (shared).
const SESSION_IDLE_MS = 30 * 60 * 1000; // п.91: таймаут сессии 30 мин
const WG_ID_BATCH = 100; // п.89: WG принимает до 100 id в одном запросе
function num(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function counter(v) {
  const n = num(v);
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}
function chunkIds(ids, size) {
  const n = Math.max(1, Math.min(WG_ID_BATCH, num(size) || WG_ID_BATCH));
  const list = Array.isArray(ids) ? ids.filter((x) => x != null) : [];
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
function sessionIdleState(session, lastBattleAtMs, nowMs) {
  const now = num(nowMs) || Date.now();
  const last = num(lastBattleAtMs);
  const started = session && session.startedAt ? Date.parse(session.startedAt) : null;
  const ref = last != null ? last : Number.isFinite(started) ? started : null;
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
  if (!session || !career || !session.battles) return null;
  const dWr =
    session.winrate != null && career.winrate != null
      ? +(session.winrate - career.winrate).toFixed(2)
      : null;
  const dDmg =
    session.avgDamage != null && career.avgDamage != null
      ? session.avgDamage - career.avgDamage
      : null;
  return {
    battles: session.battles,
    winrate: session.winrate,
    careerWinrate: career.winrate,
    winrateDeltaPct: dWr,
    avgDamage: session.avgDamage,
    careerAvgDamage: career.avgDamage,
    avgDamageDelta: dDmg,
  };
}
function sessionSnapshot(session, career, nowMs) {
  if (!session || typeof session !== 'object') return null;
  return {
    at: new Date(num(nowMs) || Date.now()).toISOString(),
    startedAt: session.startedAt || null,
    gameDay: session.gameDay || null,
    baseBattles: num(session.baseBattles),
    baseWins: num(session.baseWins),
    baseDamage: num(session.baseDamage),
    careerBattles: career ? num(career.regularBattles) : null,
    careerWins: career ? num(career.wins) : null,
  };
}
function sessionCounterGuard(snapshot, career) {
  if (!snapshot || !career) return { ok: true, reason: null };
  const rolled = (base, cur) => base != null && cur != null && cur < base;
  if (
    rolled(snapshot.baseBattles, num(career.regularBattles)) ||
    rolled(snapshot.baseWins, num(career.wins)) ||
    rolled(snapshot.baseDamage, num(career.damageDealt))
  ) {
    return { ok: false, reason: 'counter-rollback' };
  }
  return { ok: true, reason: null };
}
function periodBounds(snapshots, days, todayStr) {
  const list = (Array.isArray(snapshots) ? snapshots : [])
    .filter((s) => s && s.date)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!list.length || !todayStr) return null;
  const target = shiftDate(todayStr, -Math.abs(num(days) || 0));
  let from = null;
  for (const s of list) if (s.date <= target) from = s;
  if (!from) return null;
  return { fromDate: from.date, toDate: todayStr, exact: from.date === target };
}
function shiftDate(dateStr, days) {
  const p = String(dateStr || '').split('-');
  const d = new Date(+p[0] || 1970, (+p[1] || 1) - 1, +p[2] || 1);
  d.setDate(d.getDate() + days);
  const pad = (v) => String(v).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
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
  const ids = Array.from(
    new Set(
      (Array.isArray(o.accountIds) ? o.accountIds : []).map((x) => num(x)).filter((x) => x != null),
    ),
  );
  const batches = chunkIds(ids, WG_ID_BATCH);
  return {
    accounts: ids.length,
    batches: batches,
    requests: batches.length,
    minBattlesPerTank: Math.max(1, num(o.minBattlesPerTank) || 100),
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
  const entry = data && data.data ? data.data[tankId] : null;
  if (!entry || typeof entry !== 'object') return null;
  const dp = entry.default_profile || {};
  const gun = dp.gun || {};
  const modules =
    entry.modules && typeof entry.modules === 'object'
      ? Object.keys(entry.modules)
          .map((k) => {
            const m = entry.modules[k] || {};
            return { id: num(k), type: m.type || null, name: m.name || null };
          })
          .filter((m) => m.id != null)
      : [];
  return {
    tankId: Number(tankId),
    hp: num(dp.hp),
    speed: num(dp.speed_forward),
    fireRate: num(gun.fire_rate),
    reload: num(gun.reload_time),
    viewRange: num(dp.turret && dp.turret.view_range),
    enginePower: num(dp.engine && dp.engine.power),
    weight: num(dp.weight),
    modules: modules,
    hasData: num(dp.hp) != null || modules.length > 0,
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
    .map((t) => ({
      teamId: num(t.team_id != null ? t.team_id : t.id),
      name: t.name || null,
      battles: num(t.battles),
      wins: num(t.wins),
    }));
  const withBattles = teams.filter((t) => t.battles != null);
  return {
    teams: teams,
    tournamentBattles:
      teams.length && withBattles.length === teams.length
        ? withBattles.reduce((s, t) => s + t.battles, 0)
        : null,
  };
}
function battleLifeTimeView(input) {
  const o = input || {};
  const total = num(o.careerBattleTime);
  const battles = num(o.careerBattles);
  if (o.hasToken && total != null && battles) {
    return {
      available: true,
      source: 'token',
      avgSec: Math.round(total / battles),
      label: 'среднее время боя — из приватных данных аккаунта',
    };
  }
  const sesAvg = num(o.sessionAvgBattleTime);
  if (sesAvg != null) {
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
module.exports = {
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
  encyclopediaInvalidation,
  samplingPlan,
  vehicleProfileFields,
  parseVehicleProfile,
  parseTournamentTeams,
  battleLifeTimeView,
};
