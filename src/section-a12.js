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

const { strictNum, strictInt, strictCount, strictPct, strictId } = require('./strict-num230.js');

// ПЧИС230: null/''/true/'5' — не числа. Счётчики целые >= 0,
// accountId/tankId — положительные целые, проценты 0–100.
function count(v) {
  return strictCount(v);
}
function pos(v) {
  const n = strictNum(v);
  return n != null && n > 0 ? n : 0;
}
function avg(total, battles) {
  const t = strictCount(total);
  const b = strictCount(battles);
  return t != null && b > 0 ? Math.round(t / b) : null;
}
function pct2(wins, battles) {
  const w = strictCount(wins);
  const b = strictCount(battles);
  if (w == null || b == null || !(b > 0) || w > b) return null;
  return Math.round((10000 * w) / b) / 100;
}

// ---------- п.135: дедуп реплеев и разбор боя ----------
function replayKey(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.id === 'string' && entry.id) return 'id:' + entry.id;
  if (strictId(entry.id) != null) return 'id:' + entry.id;
  const ts = strictNum(entry.ts);
  if (ts != null && ts > 0) return 'ts:' + Math.round(ts); // AO27: две битвы одной секунды — разные
  return null;
}
function dedupReplays(feed, incoming) {
  const seen = new Set();
  const out = [];
  let added = 0;
  let skipped = 0;
  for (const e of Array.isArray(feed) ? feed : []) {
    const k = replayKey(e);
    // AO26: запись без ключа не выбрасываем молча — ключ не её вина.
    if (!k) {
      out.push(e);
    } else if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  const incomingKept = new Set();
  for (const e of Array.isArray(incoming) ? incoming : []) {
    const k = replayKey(e);
    if (k && seen.has(k)) {
      skipped += 1;
      continue;
    }
    if (k) seen.add(k);
    out.push(e);
    incomingKept.add(e);
  }
  out.sort((a, b) => pos(b.ts) - pos(a.ts));
  const capped = out.slice(0, 200);
  // added — сколько входящих реально осталось после капа, не до него.
  added = capped.filter((e) => incomingKept.has(e)).length;
  skipped += incomingKept.size - added;
  return { feed: capped, added, skipped };
}
function playerView(p) {
  const o = p && typeof p === 'object' ? p : {};
  const shots = count(o.shots);
  const hits = count(o.hits);
  return {
    accountId: strictId(o.accountId),
    nickname: typeof o.nickname === 'string' && o.nickname ? o.nickname : null,
    clanTag: typeof o.clanTag === 'string' && o.clanTag ? o.clanTag : null,
    team: o.team === 1 || o.team === 2 ? o.team : null,
    tankId: strictId(o.tankId),
    tankName: typeof o.tankName === 'string' && o.tankName ? o.tankName : null,
    damage: count(o.damage),
    assisted: count(o.assisted),
    blocked: count(o.blocked),
    frags: count(o.frags),
    xp: count(o.xp),
    credits: count(o.credits),
    shots: shots,
    hits: hits != null && shots != null && hits > shots ? null : hits,
  };
}
function replayBattleView(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const players = (Array.isArray(entry.players) ? entry.players : []).map(playerView);
  // «Я» — только по валидному accountId: null у чужого игрока не
  // совпадает с null владельца и не отдаёт его урон.
  const ownerId = strictId(entry.accountId);
  const me = ownerId != null ? players.find((p) => p.accountId === ownerId) : null;
  const damage = count(entry.damage) != null ? count(entry.damage) : me ? me.damage : null;
  const assisted = count(entry.assisted) != null ? count(entry.assisted) : me ? me.assisted : null;
  const blocked = count(entry.blocked) != null ? count(entry.blocked) : me ? me.blocked : null;
  const ts = strictNum(entry.ts);
  const shots = count(entry.shots);
  const hits = count(entry.hits);
  return {
    ts: ts != null && ts > 0 ? ts : null,
    timestampSecs: ts != null && ts > 0 ? Math.floor(ts / 1000) : null,
    map: entry.map || null,
    mode: entry.mode || null,
    roomType: entry.roomType || null,
    result: entry.result || null,
    durationSecs: count(entry.durationSecs),
    tankId: strictId(entry.tankId),
    tankName: entry.tankName || null,
    damage,
    assisted,
    blocked,
    combined:
      damage != null && assisted != null && blocked != null ? damage + assisted + blocked : null,
    penetrations:
      count(entry.penetrations) != null &&
      (hits == null || count(entry.penetrations) <= hits) &&
      (shots == null || count(entry.penetrations) <= shots)
        ? count(entry.penetrations)
        : null,
    shots: shots,
    hits: hits != null && shots != null && hits > shots ? null : hits,
    credits: count(entry.credits),
    xp: count(entry.xp),
    frags: count(entry.frags) != null && count(entry.frags) <= 7 ? count(entry.frags) : null,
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
  const sinceIn = strictNum(o.sessionStartedAt);
  const since = sinceIn != null && sinceIn > 0 ? sinceIn : 0;
  // Дубли одного реплея сессию не удваивают.
  const seen = new Set();
  const inSession = feed.filter((e) => {
    if (!e || typeof e !== 'object' || pos(e.ts) < since || !(pos(e.ts) > 0)) return false;
    const k = replayKey(e);
    if (k) {
      if (seen.has(k)) return false;
      seen.add(k);
    }
    return true;
  });
  if (inSession.length) {
    // AO19: сумма и last — из одного разрешённого вида (урон мог лежать
    // только в players[me], а не в entry.damage).
    const views = inSession.map(replayBattleView);
    const sum = (key) =>
      views.every((v) => v && count(v[key]) != null)
        ? views.reduce((s, v) => s + count(v[key]), 0)
        : null;
    const last = views.slice().sort((a, b) => pos(b.ts) - pos(a.ts))[0];
    const d = sum('damage');
    const a = sum('assisted');
    const b = sum('blocked');
    // AO16: реплеи покрывают не все бои сессии API — сумма реплеев не
    // выдаётся за сумму сессии; урон честно из API-дельты.
    const apiIn = o.apiSession && typeof o.apiSession === 'object' ? o.apiSession : {};
    const apiBattles = count(apiIn.battles);
    if (apiBattles != null && apiBattles > inSession.length) {
      return {
        source: 'API-дельта+реплеи',
        battles: apiBattles,
        last: last
          ? {
              damage: last.damage,
              assisted: last.assisted,
              blocked: last.blocked,
              combined: last.combined,
            }
          : null,
        session: { damage: count(apiIn.damage), assisted: null, blocked: null, combined: null },
        note: 'Реплеи есть не на все бои сессии: урон сессии — дельта API, ассист и блок по частичным реплеям не суммируем.',
      };
    }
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
        damage: d,
        assisted: a,
        blocked: b,
        combined: d != null && a != null && b != null ? d + a + b : null,
      },
      note: 'Урон, ассист и блок — из реплеев сессии.',
    };
  }
  const api = o.apiSession && typeof o.apiSession === 'object' ? o.apiSession : {};
  return {
    source: 'API-дельта',
    battles: count(api.battles) || 0,
    last: null,
    session: { damage: count(api.damage), assisted: null, blocked: null, combined: null },
    note: 'Реплеев сессии нет: урон — дельта API, ассист и блок API не публикует.',
  };
}
function dedupeFeedEntries(feed) {
  const seen = new Set();
  return (Array.isArray(feed) ? feed : []).filter((e) => {
    const k = replayKey(e);
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function combinedTracker(feed) {
  const rows = dedupeFeedEntries(feed)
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
  const v = strictPct(w);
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
    const battles = a ? count(a.battles) : null;
    const wins = a ? count(a.wins) : null;
    const computed = pct2(wins, battles);
    const winrate = computed != null ? computed : a ? strictPct(a.winrate) : null;
    const avgDmg = a ? strictNum(a.avgDamage) : null;
    return {
      ...p,
      apiBattles: battles,
      apiWinrate: winrate,
      apiAvgDamage: avgDmg != null && avgDmg >= 0 ? avgDmg : null,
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
  // AO20: игрок без команды не теряется из списка состава.
  return { ...battle, teams, players: battle.players.map(enrich) };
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
  const n = count(s.battles);
  const winsIn = count(s.wins);
  const wins = winsIn != null && n != null && winsIn <= n ? winsIn : null;
  const avgField = (v, max) => {
    const x = strictNum(v);
    return x != null && x >= 0 && (max == null || x <= max) ? x : null;
  };
  return {
    battles: n,
    wins: wins,
    winrate: n === 0 ? null : wins != null && n ? pct2(wins, n) : strictPct(s.winrate),
    avgDamage: avgField(s.avgDamage),
    avgXp: avgField(s.avgXp),
    avgFrags: avgField(s.avgFrags, 7),
    avgSpotted: avgField(s.avgSpotted, 7),
    droppedCapture: avgField(s.droppedCapture),
    survival: strictPct(s.survival),
    recordedBattles: list.length,
  };
}
function streaksTilt(battles) {
  // AO25: неизвестный исход прерывает серию, а не пропускается молча.
  const list = (Array.isArray(battles) ? battles : []).filter((b) => b && typeof b === 'object');
  let kind = null;
  let n = 0;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const w = battleWin(list[i]);
    if (w == null) break;
    const k = w ? 'W' : 'L';
    if (kind == null) kind = k;
    if (k !== kind) break;
    n += 1;
  }
  let bestWin = 0;
  let bestLoss = 0;
  let run = 0;
  let runKind = null;
  for (const b of list) {
    const w = battleWin(b);
    if (w == null) {
      run = 0;
      runKind = null;
      continue;
    }
    const k = w ? 'W' : 'L';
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
  // ПЧАС5-230: сессия «из будущего» (откат часов/смена зоны) — due,
  // чтобы бои ушли в архив a12, а не сгинули при сбросе по gameDay.
  if (started > now.getTime() + 60000) return true;
  const boundary = new Date(now);
  boundary.setHours(cfg.sessionAutoResetHour, 0, 0, 0);
  if (now.getTime() < boundary.getTime()) boundary.setDate(boundary.getDate() - 1);
  return started < boundary.getTime();
}
function archiveSession(archive, session, battles, nowMs) {
  const list = Array.isArray(archive) ? archive.slice() : [];
  const summary = sessionSummary(session, battles);
  // ПСКАЛ5-230: battlesList нужен только последней сессии
  // (vsPrevious); у старших он дублировал battleHistory
  // (60 сессий × 100 боёв = 0,55 МБ мёртвого веса store).
  const stripOlder = (arr) =>
    arr.map((entry, i) =>
      entry && i < arr.length - 1 && Array.isArray(entry.battlesList) && entry.battlesList.length
        ? { ...entry, battlesList: [] }
        : entry,
    );
  if (!summary.battles) return { archive: stripOlder(list.slice(-60)), archived: false };
  list.push({
    archivedAt: nowMs || Date.now(),
    startedAt: session && session.startedAt ? session.startedAt : null,
    ...summary,
    battlesList: (Array.isArray(battles) ? battles : []).slice(-100),
  });
  return { archive: stripOlder(list.slice(-60)), archived: true };
}

// ---------- п.143: история по дням, фазы, рекорды ----------
function dayKey(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  // ПЧАС4-230: игровой день 05:00, как сессия/снимки, не календарный:
  // бой в 02:00 относится к вчерашнему игровому дню.
  d.setHours(d.getHours() - 5);
  return (
    String(d.getFullYear()).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
function battleTimeMs(b) {
  const ts = strictNum(b && b.ts);
  if (ts != null && ts > 0) return ts;
  if (b && typeof b.at === 'string') {
    const t = Date.parse(b.at);
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  return null;
}
function battleWin(b) {
  if (!b) return null;
  if (typeof b.win === 'boolean') return b.win;
  if (b.result === 'win') return true;
  if (b.result === 'loss' || b.result === 'lose' || b.result === 'defeat') return false;
  return null;
}
function historyByDays(battles) {
  const byDay = new Map();
  for (const b of Array.isArray(battles) ? battles : []) {
    if (!b || typeof b !== 'object') continue;
    const t = battleTimeMs(b);
    if (t == null) continue; // бой без времени не падает в 1970
    const key = dayKey(t);
    if (!key) continue;
    const row = byDay.get(key) || {
      date: key,
      battles: 0,
      wins: 0,
      winsKnown: 0,
      damage: 0,
      damageKnown: 0,
    };
    row.battles += 1;
    const w = battleWin(b);
    if (w != null) {
      row.winsKnown += 1;
      if (w) row.wins += 1;
    }
    if (count(b.damage) != null) {
      row.damage += count(b.damage);
      row.damageKnown += 1;
    }
    byDay.set(key, row);
  }
  return [...byDay.values()]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((r) => ({
      date: r.date,
      battles: r.battles,
      wins: r.winsKnown === r.battles ? r.wins : null,
      // Неизвестный исход — не поражение: винрейт только по известным всем.
      winrate: r.winsKnown === r.battles ? pct2(r.wins, r.battles) : null,
      avgDamage: r.damageKnown === r.battles ? avg(r.damage, r.battles) : null,
    }));
}
function sessionPhases(battles, phaseSize) {
  const sizeIn = strictInt(phaseSize);
  const size = sizeIn != null && sizeIn > 0 ? sizeIn : 10;
  const list = (Array.isArray(battles) ? battles : []).filter((b) => b && typeof b === 'object');
  const out = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    const known = chunk.map(battleWin).filter((w) => w != null);
    const wins = known.filter(Boolean).length;
    const dmg = chunk.filter((b) => count(b.damage) != null);
    out.push({
      from: i + 1,
      to: i + chunk.length,
      battles: chunk.length,
      wins: known.length === chunk.length ? wins : null,
      winrate: known.length === chunk.length ? pct2(wins, chunk.length) : null,
      avgDamage:
        dmg.length === chunk.length
          ? avg(
              dmg.reduce((s, b) => s + count(b.damage), 0),
              chunk.length,
            )
          : null,
    });
  }
  return out;
}
function sessionRecords(battles) {
  const list = Array.isArray(battles) ? battles : [];
  const best = (key, max) => {
    let m = null;
    for (const b of list) {
      const v = b ? count(b[key]) : null;
      if (v != null && v <= max && (m == null || v > m)) m = v;
    }
    return m;
  };
  return { maxDamage: best('damage', 30000), maxXp: best('xp', 10000), maxFrags: best('frags', 7) };
}
function sessionVsPrevious(archive, current) {
  const list = Array.isArray(archive) ? archive : [];
  const prev = list.length ? list[list.length - 1] : null;
  if (!prev || !current) return null;
  const delta = (a, b) =>
    strictNum(a) != null && strictNum(b) != null
      ? Math.round((strictNum(a) - strictNum(b)) * 100) / 100
      : null;
  return {
    prevBattles: count(prev.battles),
    winrateDelta: delta(current.winrate, prev.winrate),
    avgDamageDelta: delta(current.avgDamage, prev.avgDamage),
  };
}

// ---------- п.144: танки сессии vs карьера танка ----------
function sessionTanksVsCareer(sessionRows, careerRows) {
  const career = new Map(
    (Array.isArray(careerRows) ? careerRows : [])
      .filter((r) => r && strictId(r.tankId) != null)
      .map((r) => [String(strictId(r.tankId)), r]),
  );
  const avgField = (v) => {
    const x = strictNum(v);
    return x != null && x >= 0 ? x : null;
  };
  return (Array.isArray(sessionRows) ? sessionRows : [])
    .filter((r) => r && typeof r === 'object')
    .map((r) => {
      const tankId = strictId(r.tankId);
      const c = tankId != null ? career.get(String(tankId)) || null : null;
      const delta = (a, b) => (a != null && b != null ? Math.round((a - b) * 100) / 100 : null);
      const winrate = strictPct(r.winrate);
      const careerWinrate = c ? strictPct(c.winrate) : null;
      const avgDamage = avgField(r.avgDamage);
      const careerAvgDamage = c ? avgField(c.avgDamage) : null;
      return {
        tankId: tankId,
        name: (typeof r.name === 'string' && r.name) || (c && c.name) || null,
        battles: count(r.battles),
        winrate: winrate,
        avgDamage: avgDamage,
        careerBattles: c ? count(c.battles) : null,
        careerWinrate: careerWinrate,
        careerAvgDamage: careerAvgDamage,
        winrateDelta: delta(winrate, careerWinrate),
        avgDamageDelta: delta(avgDamage, careerAvgDamage),
      };
    });
}

// ---------- п.146: клан-тег честно из источника ----------
function clanTagView(input) {
  const o = input || {};
  // AO30: тег — короткая строка без пробелов; объект/мусор не тег.
  const clean = (v) => (typeof v === 'string' && /^[^\s]{1,10}$/.test(v.trim()) ? v.trim() : null);
  const api = clean(o.apiClanTag);
  if (api) return { tag: api, source: 'API' };
  const replay = clean(o.replayClanTag);
  if (replay) return { tag: replay, source: 'реплей' };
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
  ['steelwall', ['стальная стена', 'стальной стеной', 'стальной стены', 'steel wall']],
  ['supporter', ['поддержка', 'поддержкой', 'поддержки', 'supporter']],
  ['scout', ['разведчик', 'scout']],
  ['defender', ['защитник', 'defender']],
  ['invader', ['захватчик', 'invader']],
];
function classifyMedalsOcr(text, replayEntry) {
  const hay = String(text || '').toLowerCase();
  // Границы слов: «пулемёт» — не Pool, «воинственный» — не Warrior.
  // Склонения («медаль Колобанова/Пула») — та же медаль; окончания
  // -ственный/-емёт склонениями не являются.
  const hasWord = (w) =>
    new RegExp(
      '(?<![\\p{L}])' +
        w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '(?:а|у|е|ом|ов|ы|ым|ой|s)?(?![\\p{L}])',
      'u',
    ).test(hay);
  const found = MEDAL_KEYWORDS.filter(([, words]) => words.some(hasWord)).map(([id]) => id);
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
  const tankId = strictId(t.tankId);
  const battles = count(t.battles);
  const avgDamage = strictNum(t.avgDamage);
  if (tankId == null || battles == null || battles < 20 || avgDamage == null || avgDamage < 0) {
    return {
      available: false,
      reason: 'insufficient',
      note: 'Нужно минимум 20 боёв на танке для прогноза.',
    };
  }
  const own = dedupeFeedEntries(replayFeed).filter(
    (e) => e && strictId(e.tankId) === tankId && count(e.assisted) != null,
  );
  return {
    available: true,
    tankName: typeof t.name === 'string' && t.name ? t.name : null,
    battles,
    expectedDamage: Math.round(avgDamage),
    expectedAssisted: own.length
      ? Math.round(own.reduce((s, e) => s + count(e.assisted), 0) / own.length)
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
    reloadSec: pos(pr.reload) || null,
    viewRange: pos(pr.viewRange) || null,
    penetration: pos(pr.penetration) || null,
    armorHull: pos(pr.armorHull) || pos(armor.hull) || null,
    armorTurret: pos(pr.armorTurret) || pos(armor.turret) || null,
    hp: pos(pr.hp) || null,
    note: ENEMY_NOTE,
  };
}

// ---------- сборка состояния А12 для UI ----------
// ПСКАЛ3-230: результат кэшируется по идентичности ленты реплеев +
// сигнатуре (длина/суммы/последний бой, бои сессии, архив, настройки):
// getState зовёт a12State каждый broadcast, а лента меняется только
// при импорте реплея.
const a12StateCache = new WeakMap();
function a12State(input) {
  const o = input || {};
  const feed = Array.isArray(o.replayFeed) ? o.replayFeed : [];
  let cacheKey = null;
  if (feed.length) {
    let sumDamage = 0;
    let sumTs = 0;
    for (const r of feed) {
      if (r && typeof r === 'object') {
        sumDamage += Number(r.damage) || 0;
        sumTs += Number(r.ts) || 0;
      }
    }
    const battlesIn = Array.isArray(o.sessionBattles) ? o.sessionBattles : [];
    cacheKey = [
      feed.length,
      sumDamage,
      sumTs,
      battlesIn.length,
      battlesIn.length ? battlesIn[battlesIn.length - 1].at || '' : '',
      Array.isArray(o.sessionArchive) ? o.sessionArchive.length : 0,
      o.session && o.session.startedAt ? o.session.startedAt : '',
      o.sessionStartedAt || '',
      JSON.stringify(o.settings || {}),
      o.watcherStatus ? JSON.stringify(o.watcherStatus) : '',
      Array.isArray(o.sessionTankRows) ? o.sessionTankRows.length : 0,
      Array.isArray(o.careerTankRows) ? o.careerTankRows.length : 0,
      // AO18: клан и итоги сессии — часть ключа, не только startedAt.
      JSON.stringify(o.clan || {}),
      o.session ? [o.session.battles, o.session.wins, o.session.avgDamage].join(',') : '',
      battlesIn.reduce(
        (acc, b) =>
          acc +
          (b && b.win === true ? 1 : b && b.win === false ? 2 : 0) +
          (Number(b && b.damage) || 0),
        0,
      ),
      o.forecastTank ? o.forecastTank.tankId || '' : '',
    ].join('|');
    const hit = a12StateCache.get(feed);
    if (hit && hit.key === cacheKey) return hit.result;
  }
  const result = a12StateCompute(o, feed);
  if (cacheKey) a12StateCache.set(feed, { key: cacheKey, result: result });
  return result;
}
function a12StateCompute(o, feed) {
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
    // AO24: история — сессия + лента (дедуп по точному ts), дни ленты
    // не исчезают после первого боя сессии.
    history: historyByDays(
      battles.concat(
        feed.filter(
          (e) =>
            !battles.some((b) => battleTimeMs(b) != null && battleTimeMs(b) === battleTimeMs(e)),
        ),
      ),
    ),
    phases: sessionPhases(battles, 10),
    // AO15: рекорды сессии — только бои сессии, не весь фид реплеев.
    records: sessionRecords(battles),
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
  const recomputed = pct2(count(s.wins), count(s.battles));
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
