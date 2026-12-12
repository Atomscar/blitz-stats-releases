// Blitz Stats 2.2.8, пакет П7: раздел А12 (п.135–151) — переносимые
// фишки больших танков честным путём: только API/OCR/реплеи.
// Чистый модуль: без сети и Electron; watcher получает fs снаружи.
// Цифры не выдумываются: нет источника — null, UI покажет «—».
// Цвета цифр НЕ перекрашиваем: шкала та же, что в приложении
// (винрейт 70/60/50/40, урон 2200/1800/1400/1000; 61,95% — синий).

const Watch = require('./section-a12-watch.js');
const { normalizeA12Settings, POPUP_PRESETS } = Watch;

const COMBINED_NOTE = 'Не отметка WG: порогов комбинированного урона для Blitz не существует.';
const HITLOG_NOTE =
  'По каждому противнику урон в файле результатов реплея не хранится — ' +
  'показаны честные итоги боя без выдуманного времени выстрелов.';
const ENEMY_NOTE = 'Панель — до/после боя по составу реплея; «навёл в бою» честно невозможно.';

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function pos(v) {
  const n = num(v);
  return n != null && n > 0 ? n : 0;
}
function avg(total, battles) {
  return battles > 0 && total != null ? Math.round(total / battles) : null;
}
function pct2(wins, battles) {
  if (!(battles > 0) || wins == null || wins < 0 || wins > battles) return null;
  return Math.round((10000 * wins) / battles) / 100;
}

// ---------- п.135: дедуп реплеев и разбор боя ----------
function replayKey(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.id) return 'id:' + entry.id;
  const ts = num(entry.ts);
  if (ts) return 'ts:' + Math.floor(ts / 1000);
  return null;
}
function dedupReplays(feed, incoming) {
  const seen = new Set();
  const out = [];
  let added = 0;
  let skipped = 0;
  for (const e of Array.isArray(feed) ? feed : []) {
    const k = replayKey(e);
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  for (const e of Array.isArray(incoming) ? incoming : []) {
    const k = replayKey(e);
    if (!k || seen.has(k)) {
      skipped += 1;
      continue;
    }
    seen.add(k);
    out.push(e);
    added += 1;
  }
  out.sort((a, b) => pos(b.ts) - pos(a.ts));
  return { feed: out.slice(0, 200), added, skipped };
}
function playerView(p) {
  const o = p && typeof p === 'object' ? p : {};
  return {
    accountId: num(o.accountId),
    nickname: typeof o.nickname === 'string' && o.nickname ? o.nickname : null,
    clanTag: typeof o.clanTag === 'string' && o.clanTag ? o.clanTag : null,
    team: num(o.team),
    tankId: num(o.tankId),
    tankName: typeof o.tankName === 'string' && o.tankName ? o.tankName : null,
    damage: num(o.damage),
    assisted: num(o.assisted),
    blocked: num(o.blocked),
    frags: num(o.frags),
    xp: num(o.xp),
    credits: num(o.credits),
    shots: num(o.shots),
    hits: num(o.hits),
  };
}
function replayBattleView(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const players = (Array.isArray(entry.players) ? entry.players : []).map(playerView);
  const me = players.find((p) => p.accountId != null && p.accountId === num(entry.accountId));
  const damage = num(entry.damage) != null ? num(entry.damage) : me ? me.damage : null;
  const assisted = num(entry.assisted) != null ? num(entry.assisted) : me ? me.assisted : null;
  const blocked = num(entry.blocked) != null ? num(entry.blocked) : me ? me.blocked : null;
  return {
    ts: num(entry.ts),
    timestampSecs: num(entry.ts) ? Math.floor(num(entry.ts) / 1000) : null,
    map: entry.map || null,
    mode: entry.mode || null,
    roomType: entry.roomType || null,
    result: entry.result || null,
    durationSecs: num(entry.durationSecs),
    tankId: num(entry.tankId),
    tankName: entry.tankName || null,
    damage,
    assisted,
    blocked,
    combined:
      damage != null && assisted != null && blocked != null ? damage + assisted + blocked : null,
    penetrations: num(entry.penetrations),
    shots: num(entry.shots),
    hits: num(entry.hits),
    credits: num(entry.credits),
    xp: num(entry.xp),
    frags: num(entry.frags),
    survived: typeof entry.survived === 'boolean' ? entry.survived : null,
    players,
    teams: [1, 2].map((team) => ({
      team,
      players: players.filter((p) => p.team === team),
    })),
    source: 'реплей',
  };
}

// ---------- п.136/151: счётчики боя и комбинированный урон ----------
function battleCounters(input) {
  const o = input || {};
  const feed = Array.isArray(o.replayFeed) ? o.replayFeed : [];
  const since = num(o.sessionStartedAt) || 0;
  const inSession = feed.filter((e) => e && pos(e.ts) >= since);
  if (inSession.length) {
    const sum = (key) =>
      inSession.every((e) => num(e[key]) != null)
        ? inSession.reduce((s, e) => s + num(e[key]), 0)
        : null;
    const last = replayBattleView(inSession.slice().sort((a, b) => pos(b.ts) - pos(a.ts))[0]);
    return {
      source: 'реплеи',
      battles: inSession.length,
      last: last
        ? {
            damage: last.damage,
            assisted: last.assisted,
            blocked: last.blocked,
            combined: last.combined,
          }
        : null,
      session: {
        damage: sum('damage'),
        assisted: sum('assisted'),
        blocked: sum('blocked'),
        combined:
          sum('damage') != null && sum('assisted') != null && sum('blocked') != null
            ? sum('damage') + sum('assisted') + sum('blocked')
            : null,
      },
      note: 'Урон, ассист и блок — из реплеев сессии.',
    };
  }
  const api = o.apiSession || {};
  return {
    source: 'API-дельта',
    battles: pos(api.battles),
    last: null,
    session: { damage: num(api.damage), assisted: null, blocked: null, combined: null },
    note: 'Реплеев сессии нет: урон — дельта API, ассист и блок API не публикует.',
  };
}
function combinedTracker(feed) {
  const rows = (Array.isArray(feed) ? feed : [])
    .map(replayBattleView)
    .filter((r) => r && r.combined != null)
    .sort((a, b) => pos(b.ts) - pos(a.ts));
  const best = rows.reduce((m, r) => (m == null || r.combined > m.combined ? r : m), null);
  return {
    battles: rows.length,
    avgCombined: rows.length
      ? Math.round(rows.reduce((s, r) => s + r.combined, 0) / rows.length)
      : null,
    best: best ? { combined: best.combined, tankName: best.tankName, ts: best.ts } : null,
    last: rows[0] ? rows[0].combined : null,
    note: COMBINED_NOTE,
  };
}

// ---------- п.137/139: состав боя + API-цифры игроков ----------
function winrateBand(w) {
  const v = num(w);
  if (v == null) return null;
  if (v >= 70) return 'purple';
  if (v >= 60) return 'blue';
  if (v >= 50) return 'green';
  if (v >= 40) return 'white';
  return 'red';
}
function rosterView(entry, apiById) {
  const battle = replayBattleView(entry);
  if (!battle) return null;
  const api = apiById && typeof apiById === 'object' ? apiById : {};
  const enrich = (p) => {
    const a = p.accountId != null ? api[String(p.accountId)] || api[p.accountId] : null;
    const battles = a ? num(a.battles) : null;
    const wins = a ? num(a.wins) : null;
    const winrate = a && num(a.winrate) != null ? num(a.winrate) : pct2(wins, battles);
    return {
      ...p,
      apiBattles: battles,
      apiWinrate: winrate,
      apiAvgDamage: a ? num(a.avgDamage) : null,
      band: winrateBand(winrate),
      statsSource: a ? 'API' : null,
    };
  };
  const teams = battle.teams.map((t) => {
    const players = t.players.map(enrich);
    const known = players.filter((p) => p.apiWinrate != null);
    return {
      team: t.team,
      players,
      knownCount: known.length,
      avgWinrate: known.length
        ? Math.round((known.reduce((s, p) => s + p.apiWinrate, 0) / known.length) * 100) / 100
        : null,
    };
  });
  return { ...battle, teams, players: teams.flatMap((t) => t.players) };
}

// ---------- п.138: хитлог (честный агрегат) ----------
function hitlogView(entry) {
  const b = replayBattleView(entry);
  if (!b) return null;
  return {
    damage: b.damage,
    shots: b.shots,
    hits: b.hits,
    penetrations: b.penetrations,
    frags: b.frags,
    perOpponent: null,
    note: HITLOG_NOTE,
  };
}

// ---------- п.140/141: итоги сессии, стрики, тильт ----------
function sessionSummary(session, battles) {
  const s = session && typeof session === 'object' ? session : {};
  const list = Array.isArray(battles) ? battles : [];
  const n = pos(s.battles);
  return {
    battles: n,
    wins: num(s.wins),
    winrate: num(s.winrate) != null ? num(s.winrate) : pct2(num(s.wins), n),
    avgDamage: num(s.avgDamage),
    avgXp: num(s.avgXp),
    avgFrags: num(s.avgFrags),
    avgSpotted: num(s.avgSpotted),
    droppedCapture: num(s.droppedCapture),
    survival: num(s.survival),
    recordedBattles: list.length,
  };
}
function streaksTilt(battles) {
  const list = (Array.isArray(battles) ? battles : []).filter(
    (b) => b && typeof b.win === 'boolean',
  );
  let kind = null;
  let n = 0;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const k = list[i].win ? 'W' : 'L';
    if (kind == null) kind = k;
    if (k !== kind) break;
    n += 1;
  }
  let bestWin = 0;
  let bestLoss = 0;
  let run = 0;
  let runKind = null;
  for (const b of list) {
    const k = b.win ? 'W' : 'L';
    run = k === runKind ? run + 1 : 1;
    runKind = k;
    if (k === 'W') bestWin = Math.max(bestWin, run);
    else bestLoss = Math.max(bestLoss, run);
  }
  const tilt = kind === 'L' && n >= 3;
  return {
    kind,
    n,
    bestWin,
    bestLoss,
    tilt,
    tiltText: tilt ? 'Серия поражений: ' + n + ' подряд. Пауза может помочь.' : null,
  };
}

// ---------- п.142: автосброс сессии и архив ----------
function autoResetDue(settings, session, nowMs) {
  const cfg = normalizeA12Settings(settings);
  if (!session || !session.startedAt) return false;
  const started = new Date(session.startedAt).getTime();
  if (!Number.isFinite(started)) return false;
  const now = new Date(nowMs || Date.now());
  const boundary = new Date(now);
  boundary.setHours(cfg.sessionAutoResetHour, 0, 0, 0);
  if (now.getTime() < boundary.getTime()) boundary.setDate(boundary.getDate() - 1);
  return started < boundary.getTime();
}
function archiveSession(archive, session, battles, nowMs) {
  const list = Array.isArray(archive) ? archive.slice() : [];
  const summary = sessionSummary(session, battles);
  if (!summary.battles) return { archive: list, archived: false };
  list.push({
    archivedAt: nowMs || Date.now(),
    startedAt: session && session.startedAt ? session.startedAt : null,
    ...summary,
    battlesList: (Array.isArray(battles) ? battles : []).slice(-100),
  });
  return { archive: list.slice(-60), archived: true };
}

// ---------- п.143: история по дням, фазы, рекорды ----------
function dayKey(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
function historyByDays(battles) {
  const byDay = new Map();
  for (const b of Array.isArray(battles) ? battles : []) {
    if (!b) continue;
    const key = dayKey(num(b.ts) || (b.at ? new Date(b.at).getTime() : null));
    if (!key) continue;
    const row = byDay.get(key) || { date: key, battles: 0, wins: 0, damage: 0, damageKnown: 0 };
    row.battles += 1;
    if (b.win === true || b.result === 'win') row.wins += 1;
    if (num(b.damage) != null) {
      row.damage += num(b.damage);
      row.damageKnown += 1;
    }
    byDay.set(key, row);
  }
  return [...byDay.values()]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((r) => ({
      date: r.date,
      battles: r.battles,
      wins: r.wins,
      winrate: pct2(r.wins, r.battles),
      avgDamage: r.damageKnown === r.battles ? avg(r.damage, r.battles) : null,
    }));
}
function sessionPhases(battles, phaseSize) {
  const size = Math.max(1, Math.floor(pos(phaseSize) || 10));
  const list = Array.isArray(battles) ? battles : [];
  const out = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    const wins = chunk.filter((b) => b && (b.win === true || b.result === 'win')).length;
    const dmg = chunk.filter((b) => b && num(b.damage) != null);
    out.push({
      from: i + 1,
      to: i + chunk.length,
      battles: chunk.length,
      wins,
      winrate: pct2(wins, chunk.length),
      avgDamage:
        dmg.length === chunk.length
          ? avg(
              dmg.reduce((s, b) => s + num(b.damage), 0),
              chunk.length,
            )
          : null,
    });
  }
  return out;
}
function sessionRecords(battles) {
  const list = Array.isArray(battles) ? battles : [];
  const best = (key) => {
    let m = null;
    for (const b of list) {
      const v = b ? num(b[key]) : null;
      if (v != null && (m == null || v > m)) m = v;
    }
    return m;
  };
  return { maxDamage: best('damage'), maxXp: best('xp'), maxFrags: best('frags') };
}
function sessionVsPrevious(archive, current) {
  const list = Array.isArray(archive) ? archive : [];
  const prev = list.length ? list[list.length - 1] : null;
  if (!prev || !current) return null;
  const delta = (a, b) =>
    num(a) != null && num(b) != null ? Math.round((num(a) - num(b)) * 100) / 100 : null;
  return {
    prevBattles: num(prev.battles),
    winrateDelta: delta(current.winrate, prev.winrate),
    avgDamageDelta: delta(current.avgDamage, prev.avgDamage),
  };
}

// ---------- п.144: танки сессии vs карьера танка ----------
function sessionTanksVsCareer(sessionRows, careerRows) {
  const career = new Map(
    (Array.isArray(careerRows) ? careerRows : []).map((r) => [String(r && r.tankId), r]),
  );
  return (Array.isArray(sessionRows) ? sessionRows : []).map((r) => {
    const c = career.get(String(r && r.tankId)) || null;
    const delta = (a, b) =>
      num(a) != null && num(b) != null ? Math.round((num(a) - num(b)) * 100) / 100 : null;
    return {
      tankId: num(r && r.tankId),
      name: (r && r.name) || (c && c.name) || null,
      battles: pos(r && r.battles),
      winrate: num(r && r.winrate),
      avgDamage: num(r && r.avgDamage),
      careerBattles: c ? num(c.battles) : null,
      careerWinrate: c ? num(c.winrate) : null,
      careerAvgDamage: c ? num(c.avgDamage) : null,
      winrateDelta: delta(r && r.winrate, c && c.winrate),
      avgDamageDelta: delta(r && r.avgDamage, c && c.avgDamage),
    };
  });
}

// ---------- п.146: клан-тег честно из источника ----------
function clanTagView(input) {
  const o = input || {};
  if (o.apiClanTag) return { tag: String(o.apiClanTag), source: 'API' };
  if (o.replayClanTag) return { tag: String(o.replayClanTag), source: 'реплей' };
  return { tag: null, source: null, note: 'Клан-тег в доступных данных не найден.' };
}

// ---------- п.148: OCR медалей (фундамент классификации) ----------
const MEDAL_KEYWORDS = [
  ['medalKolobanov', ['колобанов', 'kolobanov']],
  ['medalRadleyWalters', ['рэдли', 'radley']],
  ['medalLafayettePool', ['пул', 'pool']],
  ['medalNikolas', ['николас', 'nikolas']],
  ['medalOskin', ['оськин', 'oskin']],
  ['medalBrothersInArms', ['боевые братья', 'brothers in arms']],
  ['medalCrucialContribution', ['решающий вклад', 'crucial contribution']],
  ['warrior', ['воин', 'warrior']],
  ['sniper', ['снайпер', 'sniper']],
  ['steelwall', ['стальная стена', 'steel wall']],
  ['supporter', ['поддержка', 'supporter']],
  ['scout', ['разведчик', 'scout']],
  ['defender', ['защитник', 'defender']],
  ['invader', ['захватчик', 'invader']],
];
function classifyMedalsOcr(text, replayEntry) {
  const hay = String(text || '').toLowerCase();
  const found = MEDAL_KEYWORDS.filter(([, words]) => words.some((w) => hay.includes(w))).map(
    ([id]) => id,
  );
  return {
    medals: found,
    source: found.length ? 'OCR экрана результатов' : null,
    replayCheck: replayEntry ? 'сверка с реплеем доступна по бою' : 'реплея для сверки нет',
    note: 'Точность классификации проверяется на реальном экране результатов.',
  };
}

// ---------- п.149: прогноз до боя из своих средних ----------
function forecastBattle(tankRow, replayFeed) {
  const t = tankRow && typeof tankRow === 'object' ? tankRow : {};
  const battles = pos(t.battles);
  if (battles < 20 || num(t.avgDamage) == null) {
    return {
      available: false,
      reason: 'insufficient',
      note: 'Нужно минимум 20 боёв на танке для прогноза.',
    };
  }
  const own = (Array.isArray(replayFeed) ? replayFeed : []).filter(
    (e) => e && num(e.tankId) === num(t.tankId) && num(e.assisted) != null,
  );
  return {
    available: true,
    tankName: t.name || null,
    battles,
    expectedDamage: Math.round(num(t.avgDamage)),
    expectedAssisted: own.length
      ? Math.round(own.reduce((s, e) => s + num(e.assisted), 0) / own.length)
      : null,
    assistedSource: own.length ? 'реплеи на этом танке: ' + own.length : null,
    note: 'Прогноз по вашим средним на танке, не live-данные боя.',
  };
}

// ---------- п.150: инфопанель противника ----------
function enemyPanel(player, profile) {
  const p = playerView(player);
  const pr = profile && typeof profile === 'object' ? profile : {};
  const armor = pr.armor && typeof pr.armor === 'object' ? pr.armor : {};
  return {
    nickname: p.nickname,
    clanTag: p.clanTag,
    tankId: p.tankId,
    tankName: p.tankName,
    reloadSec: num(pr.reload),
    viewRange: num(pr.viewRange),
    penetration: num(pr.penetration),
    armorHull: num(pr.armorHull) != null ? num(pr.armorHull) : num(armor.hull),
    armorTurret: num(pr.armorTurret) != null ? num(pr.armorTurret) : num(armor.turret),
    hp: num(pr.hp),
    note: ENEMY_NOTE,
  };
}

// ---------- сборка состояния А12 для UI ----------
function a12State(input) {
  const o = input || {};
  const feed = Array.isArray(o.replayFeed) ? o.replayFeed : [];
  const battles = Array.isArray(o.sessionBattles) ? o.sessionBattles : [];
  const summary = sessionSummary(o.session, battles);
  const lastReplay = feed.length ? feed.slice().sort((a, b) => pos(b.ts) - pos(a.ts))[0] : null;
  return {
    settings: normalizeA12Settings(o.settings),
    watcher: o.watcherStatus || { state: 'off', message: 'Слежение за папкой реплеев выключено.' },
    counters: battleCounters({
      replayFeed: feed,
      sessionStartedAt: o.sessionStartedAt,
      apiSession: o.session,
    }),
    lastBattle: lastReplay ? rosterView(lastReplay, o.apiById) : null,
    hitlog: lastReplay ? hitlogView(lastReplay) : null,
    summary,
    streaks: streaksTilt(battles),
    history: historyByDays(battles.length ? battles : feed),
    phases: sessionPhases(battles, 10),
    records: sessionRecords(battles.concat(feed)),
    vsPrevious: sessionVsPrevious(o.sessionArchive, summary),
    sessionTanks: sessionTanksVsCareer(o.sessionTankRows, o.careerTankRows),
    clan: clanTagView(o.clan || {}),
    combined: combinedTracker(feed),
    forecast: forecastBattle(o.forecastTank, feed),
    popupPresets: POPUP_PRESETS,
  };
}
function selfCheckA12(state) {
  const problems = [];
  if (!state) return { ok: false, problems: ['no-state'] };
  const s = state.summary || {};
  const recomputed = pct2(num(s.wins), pos(s.battles));
  if (s.winrate != null && recomputed != null && Math.abs(s.winrate - recomputed) > 0.01) {
    problems.push('session-winrate-mismatch');
  }
  const c = state.counters && state.counters.session;
  if (c && c.combined != null && c.damage + c.assisted + c.blocked !== c.combined) {
    problems.push('combined-mismatch');
  }
  return { ok: problems.length === 0, problems };
}

module.exports = {
  A12_DEFAULTS: Watch.A12_DEFAULTS,
  POPUP_PRESETS,
  COMBINED_NOTE,
  normalizeA12Settings,
  popupPresetById: Watch.popupPresetById,
  replayKey,
  dedupReplays,
  replayBattleView,
  createReplayWatcher: Watch.createReplayWatcher,
  battleCounters,
  combinedTracker,
  winrateBand,
  rosterView,
  hitlogView,
  sessionSummary,
  streaksTilt,
  autoResetDue,
  archiveSession,
  historyByDays,
  sessionPhases,
  sessionRecords,
  sessionVsPrevious,
  sessionTanksVsCareer,
  clanTagView,
  classifyMedalsOcr,
  forecastBattle,
  enemyPanel,
  a12State,
  selfCheckA12,
};
