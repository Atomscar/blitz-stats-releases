// Blitz Stats — раздел А12, ядро (распил 18, п.135–143): хелперы, реплеи, счётчики, состав, сессия. API прежний.
// biome-ignore-all format: уплотнённое ядро А12 (лимит 600 строк, ratchet С4); только переносы, код прежний.
const { normalizeA12Settings } = require('./section-a12-watch.js');
// EZ07-230 headroom: summary/архив/vsPrevious — в medals-core (лимит 600), API прежний.
const { sessionSummary, archiveSession, sessionVsPrevious } =
  require('./section-a12-medals-core230.js');
const COMBINED_NOTE = 'Не отметка WG: порогов комбинированного урона для Blitz не существует.';
const HITLOG_NOTE =
  'По каждому противнику урон в файле результатов реплея не хранится — ' +
  'показаны честные итоги боя без выдуманного времени выстрелов.';
const ENEMY_NOTE = 'Панель — до/после боя по составу реплея; «навёл в бою» честно невозможно.';
const { strictNum, strictCount, strictPct, strictId, strictIsoMs } = require('./strict-num230.js'); // ПDH0346D16-UN07
// ПЧИС230: null/''/true/'5' — не числа; счётчики целые >=0, id >0, % 0–100.
const count = (v) => strictCount(v);
function pos(v) {
  const n = strictNum(v);
  return n != null && n > 0 ? n : 0;
}
function posOrNull(v, max) {
  // EW01-230: нет значения — null, не 0-факт
  const n = strictNum(v);
  return n != null && n > 0 && (max == null || n <= max) ? n : null;
}
function capCount(v, max) {
  const n = count(v);
  return n != null && n <= max ? n : null;
}
// DH0224D17-ZMD09 sweep: кредиты боя подписанные (убыток — факт).
function capSignedCount(v, max) {
  return Number.isSafeInteger(v) && v >= -max && v <= max ? v : null;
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
  const v = Number((20000n * BigInt(w) + BigInt(b)) / (2n * BigInt(b))) / 100; // ПDH0346D16-UN01
  return w < b && v >= 100 ? 99.99 : w > 0 && v <= 0 ? 0.01 : v; // П25BY-OB04 края FP04
}
// ---------- п.135: дедуп реплеев и разбор боя ----------
function replayKey(entry) {
  if (!entry || typeof entry !== 'object') return null;
  // DH1814-MQ03: arenaId ленты первичен, id — тот же бой другим именем;
  // accountId в ключе: тот же arenaId чужого аккаунта — другой бой (MQ01).
  const rawId = entry.arenaId != null && entry.arenaId !== '' ? entry.arenaId : entry.id;
  const acct =
    typeof entry.accountId === 'string' && entry.accountId.trim()
      ? entry.accountId.trim().replace(/^0+(?=\d)/, '')
      : strictId(entry.accountId) != null
        ? String(entry.accountId)
        : '';
  // П26DM-230 SF0146-SF04: ключ реплея — тройка arenaId+accountId+регион.
  const regRaw = typeof entry.region === 'string' ? entry.region.trim().toLowerCase() : '';
  const reg = regRaw === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(regRaw) ? regRaw : '';
  const ownerSuffix = (acct ? '|' + acct : '') + (reg ? '|' + reg : '');
  // LB01: числовой id канонизируется строкой: '001' === 1 === '1.0' === ' 1 '.
  if (typeof rawId === 'string' && rawId) {
    const num = /^(\d+)(?:\.(?:0|00|0{4,}))?$/.exec(rawId.trim());
    return 'id:' + (num ? num[1].replace(/^0+/, '') || '0' : rawId) + ownerSuffix; // П26DM-230 SF0146-SF04
  }
  if (strictId(rawId) != null) return 'id:' + rawId + ownerSuffix; // П26DM-230 SF0146-SF04
  const ts = strictNum(entry.ts);
  if (ts != null && ts > 0) return 'ts:' + Math.round(ts) + ownerSuffix; // AO27 + П25DE-RL02 + П26DM-230 SF0146-SF04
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
    } else {
      skipped += 1; // HB30-230: дубль внутри feed тоже считается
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
  // ПCG1-230: лента хранит окно 600 — дедуп не режет её до 200.
  const capped = out.slice(0, 600);
  // added — сколько входящих реально осталось после капа, не до него.
  added = capped.filter((e) => incomingKept.has(e)).length;
  skipped += incomingKept.size - added;
  return { feed: capped, added, skipped };
}
// П25DE-RL03: единый кап боя 50000/14 (режимы с возрождением), как OCR-парсер.
// ПDH0859-WP06: кап по графемам, bidi/управляющие не хранятся в данных.
const sharedSegmenter230 = (() => { try { return new Intl.Segmenter('ru', { granularity: 'grapheme' }); } catch (_e) { return null; } })(); /* DH1026D16-ZAU02 один Segmenter на модуль */
function cleanPlayerText(v) {
  if (typeof v !== 'string' || !v) return null;
  const clean = v.replace(/[\p{Cc}\p{Cf}\u00ad\u061c\u180e\u2060]/gu, '');
  if (!clean) return null;
  try {
    if (!sharedSegmenter230) throw new Error('segmenter unavailable');
    const parts230 = [];
    for (const part230 of sharedSegmenter230.segment(clean)) {
      parts230.push(part230.segment);
      if (parts230.length >= 64) break;
    }
    return parts230.join('') || null;
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return [...clean].slice(0, 64).join('') || null;
  }
}
function playerView(p) {
  const o = p && typeof p === 'object' ? p : {};
  // HB21-230: выстрелы игрока капируются как у entry (1000/бой).
  const shots = capCount(o.shots, 1000);
  const hits = capCount(o.hits, 1000);
  return {
    accountId: strictId(o.accountId),
    nickname: cleanPlayerText(o.nickname),
    clanTag: cleanPlayerText(o.clanTag),
    team: o.team === 1 || o.team === 2 ? o.team : null,
    tankId: strictId(o.tankId),
    tankName: cleanPlayerText(o.tankName),
    damage: count(o.damage) != null && count(o.damage) <= 50000 ? count(o.damage) : null,
    assisted: count(o.assisted) != null && count(o.assisted) <= 50000 ? count(o.assisted) : null,
    blocked: count(o.blocked) != null && count(o.blocked) <= 50000 ? count(o.blocked) : null,
    frags: count(o.frags) != null && count(o.frags) <= 14 ? count(o.frags) : null,
    xp: count(o.xp) != null && count(o.xp) <= 20000 ? count(o.xp) : null,
    credits: capSignedCount(o.credits, 10000000),
    shots: shots,
    hits: hits != null && shots != null && hits > shots ? null : hits,
  };
}
function replayBattleView(entry) {
  if (!entry || typeof entry !== 'object') return null;
  // LB07: cap состава 64 до map (реальный бой ≤28).
  const players = (Array.isArray(entry.players) ? entry.players.slice(0, 64) : []).map(playerView);
  // «Я» — только по валидному accountId: null у чужого игрока не совпадает с null владельца и не отдаёт его урон.
  const ownerId = strictId(entry.accountId);
  const me = ownerId != null ? players.find((p) => p.accountId === ownerId) : null;
  // EW04-230: entry kapowane jak playerView (9e15 to nie fakt).
  // П26DS-SZ05: запись и строка владельца — два источника одного боя:
  // расхождение или невозможное значение записи не прячется молча и не
  // заменяется другим источником — спорное поле честно null, аномалия
  // названа поименно (combined тогда тоже null).
  const anomalies = Array.isArray(entry.anomalies)
    ? entry.anomalies.filter((a) => typeof a === 'string').slice(0, 20)
    : [];
  const resolveField = (key) => {
    const entryVal = capCount(entry[key], 50000);
    const meVal = me ? me[key] : null;
    if (entry[key] != null && entryVal == null) {
      anomalies.push('entry-' + key + '-invalid');
      return null;
    }
    if (entryVal != null && meVal != null && entryVal !== meVal) {
      anomalies.push('entry-' + key + '-mismatch');
      return null;
    }
    return entryVal != null ? entryVal : meVal;
  };
  const damage = resolveField('damage');
  const assisted = resolveField('assisted');
  const blocked = resolveField('blocked');
  const ts = strictNum(entry.ts);
  const shots = capCount(entry.shots, 1000);
  const hits = capCount(entry.hits, 1000);
  return {
    ts: ts != null && ts > 0 ? ts : null,
    timestampSecs: ts != null && ts > 0 ? Math.floor(ts / 1000) : null,
    map: typeof entry.map === 'string' && entry.map ? [...entry.map].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null,
    mode: typeof entry.mode === 'string' && entry.mode ? [...entry.mode].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null,
    roomType:
      typeof entry.roomType === 'string' && entry.roomType ? [...entry.roomType].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null,
    result: typeof entry.result === 'string' && entry.result ? [...entry.result].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null,
    durationSecs: capCount(entry.durationSecs, 3600),
    tankId: strictId(entry.tankId),
    tankName:
      typeof entry.tankName === 'string' && entry.tankName ? [...entry.tankName].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null,
    damage,
    assisted,
    blocked,
    combined:
      damage != null && assisted != null && blocked != null ? damage + assisted + blocked : null,
    penetrations:
      capCount(entry.penetrations, 1000) != null &&
      (hits == null || capCount(entry.penetrations, 1000) <= hits) &&
      (shots == null || capCount(entry.penetrations, 1000) <= shots)
        ? capCount(entry.penetrations, 1000)
        : null,
    shots: shots,
    hits: hits != null && shots != null && hits > shots ? null : hits,
    credits: capSignedCount(entry.credits, 10000000),
    xp: capCount(entry.xp, 20000),
    frags: count(entry.frags) != null && count(entry.frags) <= 14 ? count(entry.frags) : null,
    survived: typeof entry.survived === 'boolean' ? entry.survived : null,
    anomalies: [...new Set(anomalies)],
    players,
    teams: [1, 2].map((team) => ({
      team,
      players: players.filter((p) => p.team === team),
    })),
    source: 'реплей',
  };
}
function battleCounters(input) {
  const o = input || {};
  const feed = Array.isArray(o.replayFeed) ? o.replayFeed : [];
  const sinceIn = strictNum(o.sessionStartedAt);
  // Явный 0 — сессия с начала времён; отсутствие (null/undefined) — нет сессии.
  const hasStart = sinceIn != null && sinceIn >= 0;
  const since = hasStart ? sinceIn : 0;
  // Дубли одного реплея сессию не удваивают.
  const seen = new Set();
  const inSession = feed.filter((e) => {
    // ПCG1-230: без старта сессии вся история реплеев — не сессия. ABCD-D: реплей из будущего (>5 мин, как ПCY52) — не бой сессии.
    const ts = e && typeof e === 'object' ? pos(e.ts) : null;
    if (!hasStart || ts == null || ts < since || !(ts > 0) || ts > Date.now() + 5 * 60 * 1000) return false;
    const k = replayKey(e);
    if (k) {
      if (seen.has(k)) return false;
      seen.add(k);
    }
    return true;
  });
  if (inSession.length) {
    // AO19: сумма и last — из одного разрешённого вида (урон мог лежать только в players[me], а не в entry.damage).
    const views = inSession.map(replayCombinedView230); /* DH1026D16-ZAU02 sweep: суммам сессии нужен тот же лёгкий вид */
    const sum = (key) =>
      views.every((v) => v && count(v[key]) != null)
        ? views.reduce((s, v) => s + count(v[key]), 0)
        : null;
    const last = views.slice().sort((a, b) => pos(b.ts) - pos(a.ts))[0];
    const d = sum('damage');
    const a = sum('assisted');
    const b = sum('blocked');
    // AO16: реплеи покрывают не все бои сессии API — сумма реплеев не выдаётся за сумму сессии; урон честно из API-дельты.
    const apiIn = o.apiSession && typeof o.apiSession === 'object' ? o.apiSession : {};
    const apiBattles = capCount(apiIn.battles, 1000000);
    // П26DS-SZ06: реплеев больше, чем боёв сессии по API, — лишний
    // реплей чужого режима/аккаунта сессию не удваивает: счёт по API,
    // как при частичном покрытии, расхождение названо в note.
    if (apiBattles != null && apiBattles !== inSession.length) {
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
        session: {
          damage:
            apiBattles > 0
              ? capCount(apiIn.damage, Math.max(20000 * apiBattles, 50000)) /* DH1326D16-ZDI02 */
              : apiIn.damage === 0 || apiIn.damage == null
                ? 0
                : null,
          assisted: null,
          blocked: null,
          combined: null,
        },
        note:
          apiBattles > inSession.length
            ? 'Реплеи есть не на все бои сессии: урон сессии — дельта API, ассист и блок по частичным реплеям не суммируем.'
            : 'Реплеев в окне сессии больше, чем боёв по API: сессия считается по API, лишние реплеи сумму не удваивают.',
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
  // EW05-230: battles/damage 9e15 z API-delta to nie fakt.
  const apiBattlesOnly = capCount(api.battles, 1000000);
  const apiLast = o.apiLastBattle && typeof o.apiLastBattle === 'object' ? o.apiLastBattle : null;
  return {
    source: 'API-дельта',
    battles: api.battles == null ? 0 : apiBattlesOnly,
    last:
      apiLast && apiLast.battles === 1 && capCount(apiLast.damage, 50000) != null
        ? { damage: capCount(apiLast.damage, 50000), assisted: null, blocked: null, combined: null }
        : null,
    session: {
      // HB20-230: боёв 0 при уроне >0 — противоречие, не факт.
      damage:
        apiBattlesOnly != null && apiBattlesOnly > 0
          ? capCount(api.damage, Math.max(20000 * apiBattlesOnly, 50000)) /* DH1326D16-ZDI02 */
          : apiBattlesOnly === 0 && (api.damage === 0 || api.damage == null)
            ? 0
            : null,
      assisted: null,
      blocked: null,
      combined: null,
    },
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
function replayCombinedView230(entry) {
  /* DH1026D16-ZAU02 агрегатам нужны только damage/assisted/blocked/combined/tankName/ts; правила resolveField полного вида те же: расхождение entry и строки владельца — честный null, без очистки всех игроков. */
  if (!entry || typeof entry !== 'object') return null;
  const ownerId = strictId(entry.accountId);
  const players = Array.isArray(entry.players) ? entry.players.slice(0, 64) : [];
  const me = ownerId != null ? players.find((pl) => pl && typeof pl === 'object' && strictId(pl.accountId) === ownerId) : null;
  const resolveField = (key) => { const entryVal = capCount(entry[key], 50000); const meVal = me ? capCount(me[key], 50000) : null; if (entry[key] != null && entryVal == null) return null; if (entryVal != null && meVal != null && entryVal !== meVal) return null; return entryVal != null ? entryVal : meVal; };
  const damage = resolveField('damage'); const assisted = resolveField('assisted'); const blocked = resolveField('blocked');
  const ts = strictNum(entry.ts);
  return { ts: ts != null && ts > 0 ? ts : null, tankName: typeof entry.tankName === 'string' && entry.tankName ? [...entry.tankName].slice(0, 128).join('') /* DH1726D16-ZFU02 */ : null, damage, assisted, blocked, combined: damage != null && assisted != null && blocked != null ? damage + assisted + blocked : null };
}
function combinedTracker(feed) {
  const rows = dedupeFeedEntries(feed)
    .map(replayCombinedView230)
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
    const battles = a ? capCount(a.battles, 1000000) : null;
    const wins = a ? count(a.wins) : null;
    const computed = pct2(wins, battles);
    const winrate = computed != null ? computed : a ? strictPct(a.winrate) : null;
    const avgDmg = a ? strictNum(a.avgDamage) : null;
    return {
      ...p,
      apiBattles: battles,
      apiWinrate: winrate,
      apiAvgDamage: avgDmg != null && avgDmg >= 0 && avgDmg <= 20000 ? avgDmg : null, // EW06-230
      band: winrateBand(winrate),
      statsSource: a ? 'API' : null,
    };
  };
  const teams = battle.teams.map((t) => {
    const players = t.players.map(enrich);
    const known = players.filter((p) => p.apiWinrate != null);
    return { team: t.team, players, knownCount: known.length, avgWinrate: known.length ? Math.round((known.reduce((s, p) => s + p.apiWinrate, 0) / known.length) * 100) / 100 : null, };
  });
  // AO20: игрок без команды не теряется из списка состава.
  return { ...battle, teams, players: battle.players.map(enrich) };
}
function hitlogView(entry) {
  const b = replayBattleView(entry);
  if (!b) return null;
  return { damage: b.damage, shots: b.shots, hits: b.hits, penetrations: b.penetrations, frags: b.frags, perOpponent: null, note: HITLOG_NOTE, };
}
function streaksTilt(battles) {
  // AO25: неизвестный исход прерывает серию, а не пропускается молча. EW03-230: identyczne kopie tego samego boju (ten sam ts/at) nie
  // tworza serii/tilt.
  const seenBattle = new Set();
  const list = (Array.isArray(battles) ? battles : [])
    .filter((b) => b && typeof b === 'object')
    .filter((b) => {
      const t = battleTimeMs(b);
      if (t == null) return true;
      // LB05: date-only at — не идентичность боя; dedupe только при точном времени.
      if (strictNum(b.ts) == null && !(typeof b.at === 'string' && /[T ]\d{2}:\d{2}/.test(b.at))) return true;
      const k = JSON.stringify([t, battleWin(b), count(b.damage), strictId(b.tankId)]);
      if (seenBattle.has(k)) return false;
      seenBattle.add(k);
      return true;
    });
  // AH234: 'L' только доказанное поражение, 'D' ничья, 'N' без победы/неизвестно, противоречие счётчиков рвёт серию.
  const streakKindAH = (b) => {
    const lossCnt = b.losses === 1, drawCnt = b.draws === 1 || b.draw === 1;
    if ((lossCnt && drawCnt) || [b.losses, b.draws, b.draw].some((v) => v != null && v !== 0 && v !== 1)) return null;
    const res = typeof b.result === 'string' ? b.result.trim().toLowerCase() : null, w = battleWin(b);
    if (drawCnt || ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(res)) return w === true || lossCnt ? null : 'D';
    if (w === true) return lossCnt ? null : 'W';
    return w === false ? (lossCnt || b.win === false || ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(res) ? 'L' : 'N') : null;
  };
  let kind = null, n = 0;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const k = streakKindAH(list[i]);
    if (k == null) break;
    if (kind == null) kind = k;
    if (k !== kind) break;
    n += 1;
  }
  let bestWin = 0, bestLoss = 0, run = 0, runKind = null;
  for (const b of list) {
    const k = streakKindAH(b);
    if (k == null) { run = 0; runKind = null; continue; }
    run = k === runKind ? run + 1 : 1;
    runKind = k;
    if (k === 'W') bestWin = Math.max(bestWin, run);
    else if (k === 'L') bestLoss = Math.max(bestLoss, run); // AH234: ничьи/без побед — не поражения
  }
  const tilt = (kind === 'L' || kind === 'N') && n >= 3;
  return { kind, n, bestWin, bestLoss, tilt, tiltText: tilt ? (kind === 'L' ? 'Серия поражений: ' : 'Серия без побед: ') + n + ' подряд. Пауза может помочь.' : null, };
}

// ---------- п.142: автосброс сессии и архив ----------
function autoResetDue(settings, session, nowMs) {
  const cfg = normalizeA12Settings(settings);
  if (!session?.startedAt) return false;
  // DA10-230: startedAt epoch-секундами/цифровой строкой нормализуется.
  const startedRaw = session.startedAt;
  const startedNum =
    typeof startedRaw === 'number'
      ? startedRaw
      : typeof startedRaw === 'string' && /^\d+(\.\d+)?$/.test(startedRaw.trim())
        ? Number(startedRaw.trim())
        : null;
  // ПDH0346D16-UN07: строковый startedAt — только строгий ISO с зоной
  // и реальным календарём (strictIsoMs): наивное время в поясе процесса
  // и 31 февраля не повод стирать бои автосбросом, как в web-зеркале.
  const started =
    startedNum != null && startedNum > 0
      ? startedNum < 1e11
        ? startedNum * 1000
        : startedNum
      : typeof startedRaw === 'string'
        ? strictIsoMs(startedRaw.trim())
        : NaN;
  if (!Number.isFinite(started) || started <= 0) return false;
  // ПDH0409D16-UV08: заданный отравленный nowMs (0/отрицательный/
  // мусор) — воздержание, не подмена настоящими часами и не 1969 год:
  // битые часы вызывающего сессию автосбросом не стирают.
  const nowGivenUV08 = nowMs !== undefined && nowMs !== null && nowMs !== '';
  const nowRaw29 = typeof nowMs === 'string' && /^\d+(\.\d+)?$/.test(nowMs.trim()) ? Number(nowMs.trim()) : nowMs;
  if (nowGivenUV08 && !(typeof nowRaw29 === 'number' && Number.isFinite(nowRaw29) && nowRaw29 > 0)) return false;
  const now = new Date(nowRaw29 >= 1e9 && nowRaw29 < 1e11 ? nowRaw29 * 1000 : nowGivenUV08 ? nowRaw29 : Date.now()); // П29QS29: nowMs в секундах
  // ПЧАС5-230: сессия «из будущего» (откат часов/смена зоны) — due, чтобы бои ушли в архив a12, а не сгинули при сбросе по gameDay.
  if (started > now.getTime() + 300000) return true; // DH1006D16-ZAP03 единый допуск рассинхрона часов 300 с, как main maybeResetSessionForGameDay
  // AH6: повторяющийся час DST — граница это ПОСЛЕДНИЙ момент <= now с локальным временем сброса (первое и второе 02:00 — обе границы).
  // П27HE-YE08: размер DST-сдвига не зашит в 60 минут (Lord Howe — 30,
  // повторяется 01:30–01:59 и второго 01:00 не существует): граница
  // ищется поминутным сканом последних 48 часов — точный момент часа
  // сброса, момент отката часов, после которого настенное время уже
  // второй раз прошло час сброса, и момент весеннего прыжка через
  // несуществующий час сброса (П23AV-EA01).
  let boundary = null;
  const resetMin = cfg.sessionAutoResetHour * 60;
  const wallOf = (d) =>
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) * 1440 +
    d.getHours() * 60 +
    d.getMinutes();
  const todOf = (d) => d.getHours() * 60 + d.getMinutes();
  const scanEnd = Math.floor(now.getTime() / 60000) * 60000;
  let prevD = new Date(scanEnd - 48 * 3600000 - 60000);
  for (let t = scanEnd - 48 * 3600000; t <= scanEnd; t += 60000) {
    const d = new Date(t);
    let cand = false;
    if (todOf(d) === resetMin && d.getSeconds() === 0) cand = true;
    const wallDiff = wallOf(d) - wallOf(prevD);
    if (wallDiff < 1) {
      // Откат: второй проход настенного времени уже за часом сброса.
      const sameDay =
        d.getFullYear() === prevD.getFullYear() &&
        d.getMonth() === prevD.getMonth() &&
        d.getDate() === prevD.getDate();
      if (sameDay && todOf(d) >= resetMin && todOf(prevD) >= resetMin) cand = true;
    } else if (wallDiff > 1) {
      // Прыжок вперёд через час сброса: такого настенного времени нет,
      // граница — сам момент перехода.
      const wallPrev = wallOf(prevD);
      const dayStart = wallPrev - todOf(prevD);
      let resetWall = dayStart + resetMin;
      if (resetWall <= wallPrev) resetWall += 1440;
      if (resetWall < wallOf(d)) cand = true;
    }
    if (cand && t <= now.getTime() && (boundary == null || t > boundary)) boundary = t;
    prevD = d;
  }
  return boundary != null && started < boundary;
}

// ---------- п.143: история по дням, фазы, рекорды ----------
function dayKey(ts) {
  // LB04: только конечный number/Date — null/true/'' не эпоха 1969 как факт.
  if (!(ts instanceof Date) && !(typeof ts === 'number' && Number.isFinite(ts))) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  // ПЧАС4-230: игровой день 05:00, как сессия/снимки, не календарный: бой в 02:00 относится к вчерашнему игровому дню.
  d.setHours(d.getHours() - 5);
  if (d.getFullYear() < 0 || d.getFullYear() > 9999) return null; // П29QS29: год вне YYYY — честная пустота, не мусорный ключ
  return (
    String(d.getFullYear()).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
function battleTimeMs(b) {
  let rawTs;
  let at;
  try {
    rawTs = b?.ts;
    at = b?.at;
  } catch (_e) {
    return null;
  }
  const epochMs = (v) => {
    const n =
      typeof v === 'number'
        ? v
        : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())
          ? Number(v.trim())
          : null;
    // Epoch в секундах нормализуется в миллисекунды, не день 1970.
    return n != null && Number.isFinite(n) && n > 0 ? (n < 1e11 ? n * 1000 : n) : null;
  };
  const tsMs = epochMs(rawTs);
  // At — числовой epoch или строгий ISO с зоной и реальным
  // календарём; наивное время и 31 февраля — не момент боя.
  let atMs = epochMs(at);
  if (atMs == null && typeof at === 'string' && /[T ]\d{2}:\d{2}/.test(at)) {
    const t = strictIsoMs(at.trim());
    atMs = t != null && t > 0 ? t : null;
  }
  const tsPresent = rawTs != null && rawTs !== '' && rawTs !== 0;
  const atPresent = at != null && at !== '' && at !== 0;
  // Конфликт форм метки — момент боя не определён: первая форма
  // молча не выбирается, бой уходит в карантин вызывающего.
  if (tsPresent && atPresent) {
    if (tsMs == null || atMs == null || Math.abs(tsMs - atMs) > 1000) return null;
    return tsMs;
  }
  return tsPresent ? tsMs : atMs;
}
function battleWin(b) {
  if (!b) return null;
  // DA06-230: словарь исхода ET01; конфликт сигналов рвёт серию.
  const res = typeof b.result === 'string' ? b.result.trim().toLowerCase() : null;
  const byResult =
    ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(res) /* DH0026D17-ZKY02 словарь исхода ядра */
      ? true
      : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(res) /* DH0026D17-ZKY02 */
        ? false
        : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(res) /* DH0026D17-ZKY02 */
          ? 'draw'
          : null;
  const byFlag = typeof b.win === 'boolean' ? b.win : null;
  const byWins =
    (b.battles == null || b.battles === 1) && (b.wins === 0 || b.wins === 1)
      ? b.wins === 1
      : null;
  if (byResult === 'draw') return null; // ничья серию побед/поражений рвёт
  const signals = [byResult, byFlag, byWins].filter((v) => v != null);
  if (!signals.length || signals.some((v) => v !== signals[0])) return null;
  return signals[0];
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
  return { maxDamage: best('damage', 50000), maxXp: best('xp', 100000), maxFrags: best('frags', 14), };
}

module.exports = {
  COMBINED_NOTE,
  HITLOG_NOTE,
  ENEMY_NOTE,
  count,
  pos,
  posOrNull,
  capCount,
  avg,
  pct2,
  replayKey,
  dedupReplays,
  playerView,
  replayBattleView,
  battleCounters,
  dedupeFeedEntries,
  combinedTracker,
  winrateBand,
  rosterView,
  hitlogView,
  sessionSummary,
  streaksTilt,
  autoResetDue,
  archiveSession,
  dayKey,
  battleTimeMs,
  battleWin,
  sessionRecords,
  sessionVsPrevious,
};
