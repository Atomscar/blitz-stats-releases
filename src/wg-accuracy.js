// Blitz Stats — точность статистики WG (2.2.8, П5+ПТОЧ): невозможное →
// «—»/неизвестно с флагом противоречия, clamp вместо честности запрещён.
const Extra = require('./wg-accuracy-extra.js'); // ПТОЧ: чистое ядро вынесено, модуль ≤600 строк
const SESSION_IDLE_MS = Extra.SESSION_IDLE_MS;
const WG_ID_BATCH = Extra.WG_ID_BATCH;
const WG_LIMIT_PER_SEC = 10; // лимит WG: 10 запросов/сек на ключ/IP
const num = Extra.num;
const counter = Extra.counter;
const chunkIds = Extra.chunkIds;
function pct2(wins, battles) {
  const w = counter(wins);
  const b = counter(battles);
  if (w == null || !b || w > b) return null; // невозможное → «—», не clamp
  return +((100 * w) / b).toFixed(2);
}
function tankBattleDiff(prev, cur) {
  const rows = [];
  if (!cur || typeof cur !== 'object') return rows;
  const before = prev && typeof prev === 'object' ? prev : {};
  for (const id of Object.keys(cur)) {
    const c = cur[id] || {};
    const p = before[id] || {};
    const db = (num(c.battles) || 0) - (num(p.battles) || 0);
    if (db <= 0) continue;
    rows.push({
      tankId: Number(id),
      battles: db,
      lastBattleTime: num(c.lastBattleTime),
      prevLastBattleTime: num(p.lastBattleTime),
      baselineMissing: !Object.hasOwn(before, id),
    });
  }
  rows.sort((a, b) => b.battles - a.battles || a.tankId - b.tankId);
  return rows;
}
function identifyBattleTankByTime(prev, cur) {
  if (!prev || typeof prev !== 'object' || !Object.keys(prev).length) {
    return { tankId: null, reason: 'no-baseline', candidates: [] };
  }
  const rows = tankBattleDiff(prev, cur);
  if (!rows.length) return { tankId: null, reason: 'no-change', candidates: [] };
  const total = rows.reduce((s, r) => s + r.battles, 0);
  // Танк вне baseline с >1 боем — неполный baseline, не «пропущенные бои».
  if (rows.some((r) => r.baselineMissing && r.battles > 1)) {
    return { tankId: null, reason: 'baseline-missing', candidates: rows, total };
  }
  if (rows.length > 1) return { tankId: null, reason: 'ambiguous', candidates: rows, total };
  if (total !== 1) return { tankId: null, reason: 'aggregate', candidates: rows, total };
  const r = rows[0];
  // Подтверждение: время выросло; для нового танка (+1, не было в baseline)
  // само время боя — подтверждение. Нет роста/нет времени — танк не утверждаем.
  const timeConfirmed =
    r.lastBattleTime != null &&
    (r.baselineMissing ||
      (r.prevLastBattleTime != null && r.lastBattleTime > r.prevLastBattleTime));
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
  'nickname,updated_at,statistics.all.battles,statistics.all.wins,' +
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
  if (!o.reduced) f += ',' + ACCOUNT_INFO_FIELDS_EXTRA;
  else f += ',last_battle_time'; // проверенное поле лёгкого предзапроса
  if (o.hasToken) f += ',private.battle_life_time'; // п.103: только с токеном
  return f;
}
function requestBudget(opts) {
  const o = opts || {};
  const intervalMs = Math.max(100, num(o.intervalMs) || 1000);
  const perCycle = Math.max(0, num(o.requestsPerCycle) == null ? 1 : num(o.requestsPerCycle));
  const perSec = +((perCycle * 1000) / intervalMs).toFixed(3);
  return {
    intervalMs: intervalMs,
    requestsPerCycle: perCycle,
    perSec: perSec,
    limitPerSec: WG_LIMIT_PER_SEC,
    pctOfLimit: +((100 * perSec) / WG_LIMIT_PER_SEC).toFixed(1),
    withinLimit: perSec <= WG_LIMIT_PER_SEC,
  };
}
const MASTERY_LABELS = ['нет знака', 'III класс', 'II класс', 'I класс', 'Мастер'];
function masteryVerdict(input) {
  const o = input || {};
  const stats = num(o.statsMark);
  const ach = num(o.achMark);
  const achKnown = o.achKnown === true;
  const raw = { stats: stats, achievements: ach, achievementsKnown: achKnown };
  const valid = (v) => v != null && Number.isInteger(v) && v >= 0 && v <= 4;
  // Значение вне 0–4 (5, -1, 2.5) — битый источник: unknown с сырым
  // значением, Master clamp'ом не выдумываем.
  if ((stats != null && !valid(stats)) || (achKnown && ach != null && !valid(ach))) {
    return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw, invalid: true };
  }
  const known = [valid(stats) ? stats : null, achKnown && valid(ach) ? ach : null].filter(
    (v) => v != null,
  );
  if (!known.length) return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw };
  const mark = Math.max.apply(null, known);
  if (valid(stats) && achKnown && valid(ach) && stats !== ach) {
    return {
      state: 'contradiction',
      mark: mark,
      label: MASTERY_LABELS[mark] + ' (источники расходятся)',
      raw: raw,
    };
  }
  if (mark > 0) return { state: 'has', mark: mark, label: MASTERY_LABELS[mark], raw: raw };
  // 0 только из одного источника, второй не загрузился/без значения —
  // это не доказательство «нет знака» (E 75: stats 0 при живом Мастере).
  const bothZero = stats === 0 && achKnown && ach === 0;
  const achOnlyZero = stats == null && achKnown && ach === 0;
  if (!bothZero && !achOnlyZero) {
    return { state: 'unknown', mark: null, label: 'неизвестно', raw: raw };
  }
  return { state: 'none', mark: 0, label: MASTERY_LABELS[0], raw: raw };
}
function battleEntryKey(e) {
  if (!e || typeof e !== 'object') return null;
  if (e.careerBattles != null) return 'career|' + (e.battles || 1) + '|' + e.careerBattles;
  const tank = e.tankId != null ? e.tankId : e.tank || '';
  const stamp = e.lastBattleTime != null ? e.lastBattleTime : e.at;
  if (stamp == null) return null;
  return [tank, e.battles || 1, stamp].join('|');
}
function isDuplicateBattle(history, entry) {
  const key = battleEntryKey(entry);
  if (!key || !Array.isArray(history)) return false;
  return history.some((e) => battleEntryKey(e) === key);
}
function missedBattlesAggregate(history) {
  let battles = 0;
  let wins = 0;
  let damage = 0;
  let entries = 0;
  let winsKnown = true;
  let damageKnown = true;
  let contradiction = null;
  for (const e of Array.isArray(history) ? history : []) {
    const b = e ? counter(e.battles) : null; // старый store: battles "3" — число
    if (b == null || b <= 1) continue;
    entries += 1;
    battles += b;
    const w = counter(e.wins);
    if (w == null || w > b) {
      winsKnown = false;
      if (w != null && w > b) contradiction = 'wins>battles';
    } else wins += w;
    const d = num(e.damage);
    if (d == null || d < 0) damageKnown = false;
    else damage += d;
  }
  return {
    entries: entries,
    battles: battles,
    wins: winsKnown ? wins : null,
    damage: damageKnown ? damage : null,
    winrate: winsKnown ? pct2(wins, battles) : null,
    avgDamage: damageKnown && battles ? Math.round(damage / battles) : null,
    contradiction: contradiction,
    label: 'пропущенные бои (записи по несколько боёв)',
  };
}
function streakKind(e) {
  if (!e || counter(e.battles) !== 1) return null; // агрегат/битая запись рвёт серию
  if (e.result === 'draw' || counter(e.draws) > 0) return 'draw';
  const w = counter(e.wins);
  if (w === 1) return 'win';
  if (w === 0) return counter(e.losses) === 0 && e.losses != null ? 'draw' : 'loss';
  if (e.win === true) return 'win';
  if (e.win === false) return 'loss';
  return null; // результат неизвестен — серия не утверждается
}
function sessionStreak(history) {
  const list = Array.isArray(history) ? history : [];
  if (!list.length) return { kind: null, count: 0, brokenBy: null };
  const kind = streakKind(list[list.length - 1]);
  if (!kind) return { kind: null, count: 0, brokenBy: 'unknown' };
  const mode = list[list.length - 1].mode;
  let count = 0;
  let brokenBy = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const k = streakKind(list[i]);
    if (!k) {
      brokenBy = 'unknown';
      break;
    }
    if (mode != null && list[i].mode != null && list[i].mode !== mode) {
      brokenBy = 'mode-change';
      break;
    }
    if (k !== kind) {
      brokenBy = k;
      break;
    }
    count += 1;
  }
  return { kind: kind, count: count, brokenBy: brokenBy };
}
function dataAgeBadge(updatedAtMs, nowMs) {
  const at = num(updatedAtMs);
  if (at == null || at <= 0) {
    return { ageMs: null, stale: false, clockSkew: false, label: 'дата данных сервера неизвестна' };
  }
  const now = num(nowMs) || Date.now();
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
function recordPick(api, hist) {
  const a = counter(api);
  const h = counter(hist);
  if (a == null && h == null) return { value: null, source: null, contradiction: false };
  if (h != null && (a == null || h > a)) {
    // Наблюдаемое выше API не прячем: рекорд — максимум, источник честный,
    // расхождение с API помечено для диагностики.
    return { value: h, source: 'history', contradiction: a != null };
  }
  return { value: a, source: 'api', contradiction: false };
}
function recordsView(input) {
  const o = input || {};
  let histXp = null;
  let histFrags = null;
  for (const e of Array.isArray(o.history) ? o.history : []) {
    if (!e || counter(e.battles) !== 1) continue; // агрегат рекордом не считается
    if (counter(e.xp) != null)
      histXp = histXp == null ? counter(e.xp) : Math.max(histXp, counter(e.xp));
    if (counter(e.frags) != null) {
      histFrags = histFrags == null ? counter(e.frags) : Math.max(histFrags, counter(e.frags));
    }
  }
  const series = (Array.isArray(o.achievements) ? o.achievements : [])
    .filter((a) => a && counter(a.maxSeries) != null)
    .map((a) => ({ id: a.id, name: a.name || a.id, maxSeries: counter(a.maxSeries) }))
    .sort((a, b) => b.maxSeries - a.maxSeries);
  const xp = recordPick(o.apiMaxXp, histXp);
  const frags = recordPick(o.apiMaxFrags, histFrags);
  return {
    maxXp: xp.value,
    maxXpSource: xp.source,
    maxXpApi: counter(o.apiMaxXp),
    maxXpHistory: histXp,
    maxFrags: frags.value,
    maxFragsSource: frags.source,
    maxFragsApi: counter(o.apiMaxFrags),
    maxFragsHistory: histFrags,
    contradiction: xp.contradiction || frags.contradiction,
    bestSeries: series.length ? series[0] : null,
    series: series.slice(0, 5),
  };
}
function clanStatsView(info) {
  const clan = info && info.statistics ? info.statistics.clan : null;
  if (!clan || typeof clan !== 'object') return null;
  const battles = counter(clan.battles);
  if (battles == null) return null;
  const wins = counter(clan.wins);
  const winsOk = wins != null && wins <= battles;
  const damage = num(clan.damage_dealt);
  const damageOk = damage != null && damage >= 0;
  return {
    battles: battles,
    wins: winsOk ? wins : null, // нет побед в ответе — неизвестно, не 0
    winrate: winsOk ? pct2(wins, battles) : null,
    avgDamage: battles && damageOk ? Math.round(damage / battles) : null,
    contradiction:
      wins != null && wins > battles
        ? 'wins>battles'
        : damage != null && damage < 0
          ? 'damage<0'
          : null,
  };
}
function ratedLeague(mm, calibrationBattlesLeft) {
  const v = num(mm);
  const left = num(calibrationBattlesLeft);
  if (v == null || v <= 0) return null; // 0/минус — не «Бронза»
  if (left != null && left !== 0) return null; // калибровка не завершена/битая
  if (v < 2000) return 'Бронза';
  if (v < 3000) return 'Серебро';
  if (v < 4000) return 'Золото';
  if (v < 5000) return 'Платина';
  return 'Алмаз';
}
function ratingView(rating) {
  const r = rating && typeof rating === 'object' ? rating : {};
  const mm = num(r.mm_rating);
  const season = r.current_season;
  const left = num(r.calibration_battles_left);
  const calibrating = left != null && left > 0;
  const league = ratedLeague(mm, left);
  return {
    mmRating: mm,
    league: league, // только вычисляемая из mm_rating после калибровки
    leagueComputed: league != null,
    leagueLabel: calibrating ? 'калибровка' : league,
    calibrating: calibrating,
    contradiction:
      (mm != null && mm < 0) || (left != null && (left < 0 || !Number.isInteger(left)))
        ? 'rating-out-of-range'
        : null,
    currentSeason:
      season == null
        ? null
        : typeof season === 'object'
          ? num(season.id) != null
            ? num(season.id)
            : null
          : num(season),
    calibrationBattlesLeft: left,
    isRecalibration: r.is_recalibration == null ? null : !!r.is_recalibration,
    position: null, // позиций в API нет — не выдумываем
    positionLabel: 'позиция в рейтинге API не публикует',
  };
}
const WG_AUTH_RE =
  /INVALID_APPLICATION_ID|APPLICATION_ID_NOT_SPECIFIED|INVALID_ACCESS_TOKEN|ACCESS_TOKEN_(EXPIRED|INVALID)|AUTHENTICATION|UNAUTHORIZED/i;
function wgErrorKind(error) {
  const e = error && typeof error === 'object' ? error : {};
  const msg = String(e.message || '');
  if (WG_AUTH_RE.test(msg)) return 'auth';
  if (/REQUEST_LIMIT_EXCEEDED|LIMIT_EXCEEDED/i.test(msg)) return 'rate-limit';
  if (/MAINTENANCE|TECHNICAL_WORKS|SERVER_UNAVAILABLE/i.test(msg)) return 'maintenance';
  if (/METHOD_NOT_FOUND|INVALID_FIELDS|INVALID_FIELD/i.test(msg)) return 'api-error';
  return 'unknown';
}
function isMaintenanceSignal(input) {
  const o = input || {};
  const msg = String(o.message || '');
  if (WG_AUTH_RE.test(msg)) return false; // битый ключ — не техработы
  if (/MAINTENANCE|TECHNICAL_WORKS|SERVER_UNAVAILABLE/i.test(msg)) return true;
  return num(o.httpStatus) === 503;
}
function probeVerdict(input) {
  const o = input || {};
  if (o.probeOk) {
    return o.mainKind === 'auth'
      ? { verdict: 'bad-key', label: 'ключ неверный или отозван (пробник API отвечает)' }
      : { verdict: 'api-ok', label: 'API отвечает, ошибка была временной' };
  }
  if (o.probeKind === 'auth' || o.probeKind === 'bad-key') {
    return { verdict: 'bad-key', label: 'ключ неверный или отозван' };
  }
  if (o.probeKind === 'rate-limit') {
    return { verdict: 'rate-limit', label: 'API временно ограничило запросы — ключ не виноват' };
  }
  if (o.probeKind === 'maintenance' || o.probeKind === 'server') {
    return {
      verdict: 'maintenance',
      label: 'сервер статистики недоступен (возможно, технические работы) — ключ не виноват',
    };
  }
  if (o.probeKind === 'network' || o.probeKind === 'timeout') {
    return { verdict: 'network', label: 'сеть недоступна — проверьте интернет, ключ не виноват' };
  }
  if (o.probeKind === 'parse') {
    return {
      verdict: 'unknown',
      label: 'API вернуло непонятный ответ — причину установить не удалось',
    };
  }
  return { verdict: 'unknown', label: 'причину установить не удалось' };
}
const MAINTENANCE_BACKOFF_MS = [1000, 2000, 5000];
function retryPlan(kind, attempt) {
  if (kind === 'auth' || kind === 'bad-key') return { retry: false, delayMs: null };
  const i = Math.max(0, (num(attempt) || 1) - 1);
  const delays =
    kind === 'maintenance'
      ? MAINTENANCE_BACKOFF_MS
      : kind === 'rate-limit'
        ? [2000, 8000, 30000]
        : kind === 'network' || kind === 'timeout' || kind === 'server'
          ? [1000, 4000, 16000]
          : null;
  if (!delays) return { retry: false, delayMs: null };
  return i < delays.length ? { retry: true, delayMs: delays[i] } : { retry: false, delayMs: null };
}
function aggregateExpected(samples, opts) {
  const minBattles = Math.max(1, num(opts && opts.minBattlesPerTank) || 100);
  // Дедуп как ПА13: один (accountId,tankId) — один сэмпл, побеждает
  // больший по боям (при равенстве — последний); без accountId — один
  // анонимный на танк, отдельных игроков не выдумываем.
  const deduped = new Map();
  for (const s of Array.isArray(samples) ? samples : []) {
    if (!s || s.tankId == null || !counter(s.battles)) continue;
    const key = (s.accountId != null ? String(s.accountId) : 'anon') + '|' + String(s.tankId);
    const prev = deduped.get(key);
    if (!prev || counter(s.battles) >= counter(prev.battles)) deduped.set(key, s);
  }
  const byTank = {};
  for (const s of deduped.values()) {
    const b = counter(s.battles);
    const t =
      byTank[s.tankId] ||
      (byTank[s.tankId] = {
        tankId: Number(s.tankId),
        battles: 0,
        players: 0,
        wins: 0,
        winsBattles: 0,
        damage: 0,
        damageBattles: 0,
        frags: 0,
        fragsBattles: 0,
      });
    t.battles += b;
    t.players += 1;
    const w = counter(s.wins);
    if (w != null && w <= b) {
      t.wins += w;
      t.winsBattles += b;
    }
    if (num(s.damage) != null && num(s.damage) >= 0) {
      t.damage += num(s.damage);
      t.damageBattles += b;
    }
    if (num(s.frags) != null && num(s.frags) >= 0) {
      t.frags += num(s.frags);
      t.fragsBattles += b;
    }
  }
  return Object.values(byTank)
    .map((t) => ({
      tankId: t.tankId,
      players: t.players,
      battles: t.battles,
      enough: t.battles >= minBattles,
      // Знаменатель каждой метрики — только бои, где поле реально есть.
      expectedDamage:
        t.damageBattles >= minBattles ? +(t.damage / t.damageBattles).toFixed(1) : null,
      expectedFrags: t.fragsBattles >= minBattles ? +(t.frags / t.fragsBattles).toFixed(3) : null,
      expectedWinrate: t.winsBattles >= minBattles ? pct2(t.wins, t.winsBattles) : null,
    }))
    .sort((a, b) => a.tankId - b.tankId);
}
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
  if (arena != null && String(arena) !== '') return 'arena|' + String(arena);
  const ts = num(replay.timestampSecs != null ? replay.timestampSecs : replay.timestamp_secs);
  if (ts == null) return null;
  return [ts, replay.tankId != null ? replay.tankId : ''].join('|');
}
function reconcileReplay(replay, apiEntry) {
  if (!replay || !apiEntry) return { ok: false, reason: 'no-data' };
  const rd = num(replay.damage);
  const ad = num(apiEntry.damage);
  if (rd == null || ad == null) return { ok: false, reason: 'no-damage' };
  return rd === ad
    ? { ok: true, reason: 'match' }
    : { ok: false, reason: 'damage-mismatch', replayDamage: rd, apiDamage: ad };
}
function createMaintenanceProber(deps) {
  const d = deps || {};
  let lastAt = 0;
  let inFlight = false;
  return async function probe(mainKind) {
    const now = Date.now();
    if (inFlight || now - lastAt < (num(d.throttleMs) || 60000)) return null;
    inFlight = true;
    lastAt = now;
    let verdict;
    try {
      const body = await d.fetchText(d.buildUrl(), 8000);
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'parse' });
      }
      if (!verdict) {
        const ok = !!(parsed && parsed.status === 'ok');
        verdict = probeVerdict({
          probeOk: ok,
          mainKind: mainKind,
          probeKind: ok ? null : wgErrorKind(parsed && parsed.error),
        });
      }
    } catch {
      verdict = probeVerdict({ probeOk: false, mainKind: mainKind, probeKind: 'network' });
    } finally {
      inFlight = false;
    }
    if (d.onVerdict) {
      try {
        d.onVerdict(verdict);
      } catch (e) {
        if (d.onVerdictError) d.onVerdictError(e); // UI ушёл — пробник не падает
      }
    }
    return verdict;
  };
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
  battleEntryKey,
  isDuplicateBattle,
  missedBattlesAggregate,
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
  vehicleProfileFields: Extra.vehicleProfileFields,
  parseVehicleProfile: Extra.parseVehicleProfile,
  parseTournamentTeams: Extra.parseTournamentTeams,
  battleLifeTimeView: Extra.battleLifeTimeView,
};
