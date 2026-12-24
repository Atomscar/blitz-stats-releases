// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// Blitz Stats 2.2.8, пакет П7: раздел А12 (п.135–151) — переносимые фишки больших танков честным путём: только API/OCR/реплеи. Чистый модуль: без сети и Electron; watcher получает fs снаружи. Цифры не выдумываются: нет источника — null, UI покажет «—».
// Цвета цифр НЕ перекрашиваем: шкала та же, что в приложении (винрейт 70/60/50/40, урон 2200/1800/1400/1000; 61,95% — синий). Распил порция 18: ядро п.135–143 — section-a12-core.js дословно; здесь история/фазы, танки, клан, медали, прогноз, панель противника и сборка состояния А12 для UI.

const Watch = require('./section-a12-watch.js');
const { normalizeA12Settings, POPUP_PRESETS } = Watch;

const Core = require('./section-a12-core.js');
const {
  COMBINED_NOTE,
  ENEMY_NOTE,
  count,
  pos,
  posOrNull,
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
} = Core;
const { strictNum, strictInt, strictPct, strictId } = require('./strict-num230.js');
const { classifyMedalsOcr } = require('./section-a12-medals-core230.js');

// ПDH1109D15-YZ01: канон id боя, как canonicalBattleId попапа:
// 1, '01', '1.0', ' 1 ' — один бой, а не три.
function canonBattleIdA12(idRaw) {
  const t =
    typeof idRaw === 'string'
      ? idRaw.trim()
      : typeof idRaw === 'number' && Number.isFinite(idRaw)
        ? String(idRaw)
        : '';
  if (typeof idRaw === 'bigint') return idRaw > 0n ? 'n:' + idRaw.toString() : null; // ПDH0759D16-YB02
  if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; // ПDH0759D16-YB02 placeholder — не идентичность
  try {
    if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) { const rn = BigInt(t.replace(/^[+-]/, '')); return t[0] !== '-' && rn > 0n ? 'n:' + rn.toString() : null; }
    if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
    if (/^[+-]?\d+(?:\.0*)?$/.test(t)) { const rn = BigInt(t.replace(/\.0*$/, '')); return rn > 0n ? 'n:' + rn.toString() : null; }
  } catch (e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }
  const em = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
  if (em) { const fr = em[3] != null ? em[3] : em[4] || ''; const dg = ((em[2] || '') + fr).replace(/^0+/, ''); const sh = Number(em[5]) - fr.length;
    if (!dg || em[1] === '-') return null; if (sh <= 10000) { if (sh >= 0) return 'n:' + dg + '0'.repeat(sh); const cut = dg.length + sh; if (cut > 0 && /^0*$/.test(dg.slice(cut))) return 'n:' + dg.slice(0, cut); } }
  if (/^-(\d+(\.\d*)?|\.\d+)$/.test(t)) return null; // ПDH0759D16-YB02 отрицательное — не идентичность
  return 's:' + t; // ПDH0759D16-YB03 нецелое — строковая идентичность, как ядро попапа
}
function historyByDays(battles) {
  const byDay = new Map();
  // ПDH1109D15-YZ02: конфликтный дубль id исключается целиком
  // (класс dupConflict/LQ01), порядок входа итог не решает.
  const candidates = [];
  const sigByKey = new Map();
  const conflictKeys = new Set();
  const list = Array.isArray(battles) ? battles : [];
  let listLen = 0;
  try {
    listLen = Number.isSafeInteger(list.length) && list.length > 0 ? list.length : 0;
  } catch (_e) {
    listLen = 0;
  }
  for (let bi = 0; bi < listLen; bi++) {
    let rawBattle;
    try {
      rawBattle = list[bi];
    } catch (_e) {
      continue;
    }
    if (!rawBattle || typeof rawBattle !== 'object') continue;
    // Поля боя читаются один раз снимком: бросающий геттер одной
    // строки пропускает только её, валидные бои рядом остаются.
    const b = {};
    let getterFailed = false;
    for (const field of [
      'ts',
      'at',
      'result',
      'win',
      'battles',
      'wins',
      'damage',
      'id',
      'recordId',
      'tankId',
      'tank',
      'frags',
      'xp',
    ]) {
      try {
        b[field] = rawBattle[field];
      } catch (_e) {
        getterFailed = true;
        break;
      }
    }
    if (getterFailed) continue;
    // Агрегат с невозможным числом боёв — не факт дня: тот же
    // физический кап карьеры, что у снимков и периода.
    if (count(b.battles) != null && count(b.battles) > 10000000) continue;
    const t = battleTimeMs(b);
    if (t == null) continue; // бой без времени не падает в 1970
    if (t > Date.now() + 5 * 60 * 1000) continue; // ПCY52-230: бой из будущего
    const key = dayKey(t);
    if (!key) continue;
    // HB19-230: идентичный дубль записи не считается вторым боем; записи с собственным id различаются по id.
    const rawId = b.id != null ? b.id : b.recordId;
    const canonId = rawId != null ? canonBattleIdA12(rawId) : null;
    const dupKey =
      canonId != null
        ? 'id:' + canonId
        : [
            t,
            battleWin(b),
            count(b.damage),
            b.tankId || b.tank || '',
            count(b.frags),
            count(b.xp),
          ].join('|');
    const agg = count(b.battles) != null && count(b.battles) > 1 ? count(b.battles) : 1;
    const sig = [key, agg, battleWin(b), count(b.wins), count(b.damage)].join('|');
    if (sigByKey.has(dupKey) && sigByKey.get(dupKey) !== sig) conflictKeys.add(dupKey);
    else sigByKey.set(dupKey, sig);
    candidates.push({ b, key, dupKey });
  }
  const seenBattles = new Set();
  for (const { b, key, dupKey } of candidates) {
    if (conflictKeys.has(dupKey) || seenBattles.has(dupKey)) continue;
    seenBattles.add(dupKey);
    const row = byDay.get(key) || {
      date: key,
      battles: 0,
      wins: 0,
      winsKnown: 0,
      damage: 0,
      damageKnown: 0,
    };
    const aggBattles = count(b.battles) != null && count(b.battles) > 1 ? count(b.battles) : 1;
    // Слияние агрегатов кап дня не обходит суммой: день сверх
    // физического капа целиком не публикуется фактом.
    if (row.battles + aggBattles > 10000000) row.overflow = true;
    row.battles += aggBattles;
    const w = battleWin(b);
    if (aggBattles > 1 && count(b.wins) != null && count(b.wins) <= aggBattles) {
      row.winsKnown += aggBattles;
      row.wins += count(b.wins);
    } else if (w != null) {
      row.winsKnown += 1;
      if (w) row.wins += 1;
    }
    if (count(b.damage) != null && count(b.damage) <= 50000 * aggBattles) {
      row.damage += count(b.damage);
      row.damageKnown += aggBattles;
    }
    byDay.set(key, row);
  }
  return [...byDay.values()]
    .filter((r) => !r.overflow)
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
    // ПDJ4-230: урон 9e15 за бой — не средний урон фазы.
    const dmg = chunk.filter((b) => count(b.damage) != null && count(b.damage) <= 50000);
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

// ---------- п.144: танки сессии vs карьера танка ----------
function sessionTanksVsCareer(sessionRows, careerRows) {
  // П27HK-YH07: дубли карьеры одного танка — противоречие, а не
  // молчаливый last-wins: дельты по такому танку не утверждаются.
  const career = new Map();
  const careerDup = new Set();
  for (const r of Array.isArray(careerRows) ? careerRows : []) {
    if (!r || strictId(r.tankId) == null) continue;
    const k = String(strictId(r.tankId));
    if (career.has(k)) careerDup.add(k);
    else career.set(k, r);
  }
  const avgField = (v, battles) => {
    const x = strictNum(v);
    const b = count(battles);
    const cap = b ? Math.max(20000, 50000 / b) : 20000; // EW08-230; П27II-YZ08R кап боя при малом числе боёв
    return x != null && x >= 0 && x <= cap ? x : null;
  };
  // ПDH1109D15-YZ05: сохранённый винрейт допустим только совместимым
  // с числом боёв (класс YO12): 63,7 при 10 боях — не факт.
  const compatPct = (v, battles) => {
    const pct = strictPct(v);
    if (pct == null) return null;
    const n = count(battles);
    if (n == null) return pct; // знаменатель не назван — опровергнуть нельзя
    if (!n) return null;
    const nearest = Math.round((pct * n) / 100);
    return nearest >= 0 && nearest <= n && Math.abs(pct - (100 * nearest) / n) <= 0.05 + 1e-9
      ? pct
      : null;
  };
  // ПDH1109D15-YZ06: дубли строки сессии одного танка — противоречие,
  // как дубли карьеры (YH07): одна строка-воздержание, не две
  // противоположные дельты; порядок входа итог не решает.
  const sessionList = (Array.isArray(sessionRows) ? sessionRows : []).filter(
    (r) => r && typeof r === 'object',
  );
  const sessionDup = new Set();
  const sessionSeen = new Set();
  for (const r of sessionList) {
    const id = strictId(r.tankId);
    if (id == null) continue;
    if (sessionSeen.has(String(id))) sessionDup.add(String(id));
    else sessionSeen.add(String(id));
  }
  const sessionEmitted = new Set();
  return sessionList
    .filter((r) => {
      const id = strictId(r.tankId);
      if (id == null || !sessionDup.has(String(id))) return true;
      if (sessionEmitted.has(String(id))) return false;
      sessionEmitted.add(String(id));
      return true;
    })
    .map((r) => {
      const tankId = strictId(r.tankId);
      const dupSession = tankId != null && sessionDup.has(String(tankId));
      const c =
        tankId != null && !careerDup.has(String(tankId))
          ? career.get(String(tankId)) || null
          : null;
      // П27HK-YH07: дельты только при боях сессии > 0 — готовые
      // winrate/avgDamage строки с 0 боёв дельт не фабрикуют.
      const sessionBattles = count(r.battles);
      const hasSession = sessionBattles != null && sessionBattles > 0;
      const delta = (a, b) => (a != null && b != null ? ((d) => { const s = String(Math.abs(d)); const m = /^(\d+)(?:\.(\d+))?$/.exec(s); if (!m) return Math.sign(d) * Math.round(Math.abs(d) * 100) / 100; const frac = (m[2] || '') + '000'; let cents = +m[1] * 100 + +frac.slice(0, 2); if (frac[2] >= '5') cents += 1; return cents === 0 ? 0 : Math.sign(d) * cents / 100; })(a - b) /* DH0724D17-ZVP02 десятичный half-up дельты, как пилюля ZVP01: 1,005 -> 1,01 */ : null); /* ПDH1246D16-ZCV03 дельта симметрично от нуля */
      // П25CK-PK02: дельта винрейта 99,999 — не ровно 100 (FP04/GU03); 100 только при 100 против 0.
      const pctDelta = (a, b) => {
        const v = delta(a, b);
        return v != null && Math.abs(v) >= 100 && Math.abs(a - b) < 100
          ? a < b
            ? -99.99
            : 99.99
          : v;
      };
      const winrate = dupSession ? null : compatPct(r.winrate, r.battles); // YZ05/YZ06
      const careerWinrate = c ? compatPct(c.winrate, c.battles) : null;
      const avgDamage = dupSession ? null : avgField(r.avgDamage, r.battles);
      const careerAvgDamage = c ? avgField(c.avgDamage, c.battles) : null;
      return {
        tankId: tankId,
        name:
          (!dupSession && typeof r.name === 'string' && r.name) ||
          (c && typeof c.name === 'string' && c.name) ||
          null, // EW08-230: имя-объект в UI не идёт; YZ06 имя дубля не first-wins
        battles: dupSession ? null : sessionBattles,
        winrate: winrate,
        avgDamage: avgDamage,
        careerBattles: c ? count(c.battles) : null,
        careerWinrate: careerWinrate,
        careerAvgDamage: careerAvgDamage,
        winrateDelta: hasSession && !dupSession ? pctDelta(winrate, careerWinrate) : null,
        avgDamageDelta: hasSession && !dupSession ? delta(avgDamage, careerAvgDamage) : null,
      };
    });
}

// ---------- п.146: клан-тег честно из источника ----------
function clanTagView(input) {
  const sgZIU = (o, k) => { try { return o == null ? undefined : o[k]; } catch (_e) { return undefined; } }; const o = { apiClanTag: sgZIU(input, 'apiClanTag'), replayClanTag: sgZIU(input, 'replayClanTag') }; /* DH2114D16-ZIU04 снимок полей безопасным чтением */
  // AO30: тег — короткая строка без пробелов; объект/мусор не тег. HB31-230: тег с HTML-скобками/мусором — не тег клана.
  const clean = (v) =>
    typeof v === 'string' && /^(?=.*[\p{L}\p{N}])[\p{L}\p{N}_.-]{1,5}$/u.test(v.trim()) ? v.trim() : null; /* DH2114D16-ZIU05 тег содержит букву/цифру и не длиннее пяти, пунктуация не тег */
  const api = clean(o.apiClanTag);
  if (api) return { tag: api, source: 'API' };
  const replay = clean(o.replayClanTag);
  if (replay) return { tag: replay, source: 'реплей' };
  return { tag: null, source: null, note: 'Клан-тег в доступных данных не найден.' };
}

// ---------- п.149: прогноз до боя из своих средних ----------
function forecastBattle(tankRow, replayFeed) {
  const t = tankRow && typeof tankRow === 'object' ? tankRow : {};
  const tankId = strictId(t.tankId);
  const battles = count(t.battles);
  const avgDamage = strictNum(t.avgDamage);
  if (
    tankId == null ||
    battles == null ||
    battles < 20 ||
    avgDamage == null ||
    avgDamage <= 0 || // факты ПК: ожидаемый урон 0 — нет данных, не прогноз
    avgDamage > 50000
  ) {
    return {
      available: false,
      reason: 'insufficient',
      expectedDamage: null,
      expectedAssisted: null,
      note: 'Нужно минимум 20 боёв на танке для прогноза.',
    };
  }
  const own = dedupeFeedEntries(replayFeed).filter((e) => {
    if (!e || strictId(e.tankId) !== tankId) return false;
    if (count(e.assisted) == null || count(e.assisted) > 50000) return false;
    // HB23-230: реплей из будущего не питает прогноз.
    const t = battleTimeMs(e);
    return t == null || t <= Date.now() + 5 * 60 * 1000;
  });
  return {
    available: true,
    tankName: typeof t.name === 'string' && t.name ? [...t.name].slice(0, 128).join('') : null, /* DH1726D16-ZFU02 по кодовым точкам */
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
    reloadSec: posOrNull(pr.reload, 120),
    viewRange: posOrNull(pr.viewRange, 1000),
    penetration: posOrNull(pr.penetration, 1000),
    armorHull:
      posOrNull(pr.armorHull, 1000) != null
        ? posOrNull(pr.armorHull, 1000)
        : posOrNull(armor.hull, 1000),
    armorTurret:
      posOrNull(pr.armorTurret, 1000) != null
        ? posOrNull(pr.armorTurret, 1000)
        : posOrNull(armor.turret, 1000),
    hp: posOrNull(pr.hp, 10000),
    note: ENEMY_NOTE,
  };
}

// ---------- сборка состояния А12 для UI ---------- ПСКАЛ3-230: результат кэшируется по идентичности ленты реплеев + сигнатуре (длина/суммы/последний бой, бои сессии, архив, настройки): getState зовёт a12State каждый broadcast, а лента меняется только при импорте реплея.
// П25BW-NO01: ключ — хэш-микс содержимого без JSON-сериализации больших массивов; кэш — по содержимому ключа, не по идентичности массива ленты (normalizeFeed каждый broadcast даёт новый массив, WeakMap по ссылке никогда не попадал).
function hashKeyValue(v, depth, seen) {
  seen = seen || new Set(); // ПDH0026D16-SH01: без инициализации любой объект давал hash-error
  let h = 2166136261;
  const mix = (n) => {
    h = Math.imul(h ^ (n | 0), 16777619);
    h = Math.imul(h ^ Math.floor(Math.abs(n) / 4294967296), 16777619);
  };
  const walk = (x, d) => {
    if (x == null) { mix(0x51ab); return; }
    const t = typeof x;
    if (t === 'number') { mix(Number.isFinite(x) ? x : 0x7f7f); mix(x % 1 ? Math.round((x % 1) * 1e9) : 0); return; }
    if (t === 'boolean') { mix(x ? 1 : 2); return; }
    if (t === 'string') {
      mix(x.length);
      for (let i = 0; i < x.length; i += 1) mix(x.charCodeAt(i));
      return;
    }
    if (t !== 'object' || d > 12) { mix(0x3c3c); return; }
    if (seen.has(x)) { mix(0xc7c1); return; }
    seen.add(x);
    if (Array.isArray(x)) {
      mix(0xa11a); mix(x.length);
      for (const item of x) walk(item, d + 1);
    } else {
      const keys = Object.keys(x);
      mix(0x0b1e); mix(keys.length);
      for (const k of keys) { walk(k, d + 1); walk(x[k], d + 1); }
    }
    seen.delete(x);
  };
  try { walk(v, depth || 0); } catch (_e) { return 'hash-error'; }
  return (h >>> 0).toString(36);
}
const a12StateCache = new Map(); // П25BW-NO01: ключ содержимого, кап ниже
// ПDH0859-WR02: последний вход по идентичности больших массивов/записей
// (без перехеша состава на каждый broadcast); малые объекты хэшируются.
let a12LastMemo = null;
const a12Refs = (v) => (Array.isArray(v) ? v.slice() : null);
const a12RefsEq = (a, b) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));
// П25DE-RL01: канон аккаунта как ownAccountFeed (0123/123 — один).
// biome-ignore format: уплотнено (лимит модуля)
function ownFeed230(feed, accountId, region) { const canon = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? 'n:' + v : typeof v === 'string' && /^\d+$/.test(v.trim()) && v.trim().replace(/^0+(?=\d)/, '') !== '0' ? 'n:' + v.trim().replace(/^0+(?=\d)/, '') : null);
  if (accountId == null || accountId === '') return feed.slice();
  const own = canon(accountId); const canonReg = (v) => { const t = typeof v === 'string' ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; }; const ownReg = canonReg(region); const regBad = region != null && !(typeof region === 'string' && region.trim() === '') && ownReg == null;
  return own == null || regBad ? [] : feed.filter((r) => { if (!r || typeof r !== 'object') return false; const get = (k) => { try { return r[k]; } catch { return 'bad'; } }; const regs = ['region', 'ownerRegion', 'owner_region'].map(get).filter((v) => v != null && !(typeof v === 'string' && v.trim() === '')); const rc = regs.map(canonReg); if (rc.some((c) => c == null) || new Set(rc).size > 1 || (rc.length && ownReg && rc[0] !== ownReg)) return false; const vals = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map(get).filter((v) => v != null && v !== ''); if (!vals.length) return true; const cs = vals.map(canon); return cs.every((c) => c != null && c === own); }); } /* П21REG пара номер+регион */
// U06-230: хэши строк сигнатуры между getState, кап со сбросом.
const a12StrHashCache = new Map();
function a12State(input) {
  const o = input || {};
  // ПDH0859-WR02: быстрый путь того же входа — идентичности, не хэш состава.
  const memoKey = [
    String(o.accountId == null ? '' : o.accountId) + ':' + String(o.region || ''), // П21REG регион в ключе мемо
    o.sessionStartedAt || '',
    hashKeyValue(o.settings || {}),
    o.watcherStatus ? hashKeyValue(o.watcherStatus) : '',
    hashKeyValue(o.session || null),
    hashKeyValue(o.clan || {}),
    hashKeyValue(o.forecastTank || null),
    hashKeyValue(o.apiLastBattle || null),
    hashKeyValue(o.apiById || {}),
  ].join('|');
  const memoRefs = [
    a12Refs(o.replayFeed), a12Refs(o.battleHistory), a12Refs(o.sessionArchive),
    a12Refs(o.sessionBattles), a12Refs(o.sessionTankRows), a12Refs(o.careerTankRows),
    Array.isArray(o.replayFeed) ? o.replayFeed.map((r) => (r && typeof r === 'object' ? r.players : null)) : null,
  ];
  if (a12LastMemo && a12LastMemo.key === memoKey &&
      a12LastMemo.refs.every((refs, i) => a12RefsEq(refs, memoRefs[i]))) {
    try {
      return typeof structuredClone === 'function'
        ? structuredClone(a12LastMemo.result)
        : JSON.parse(JSON.stringify(a12LastMemo.result));
    } catch (_e) { return a12LastMemo.result; }
  }
  // П25DE-RL01: лента — только свой аккаунт (без accountId — свои).
  const feed = ownFeed230(Array.isArray(o.replayFeed) ? o.replayFeed : [], o.accountId, o.region); // П21REG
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
      String(o.accountId == null ? '' : o.accountId) + ':' + String(o.region || ''), // П21REG смена пары — не чужой кэш
      feed.length,
      sumDamage,
      sumTs,
      battlesIn.length,
      hashKeyValue(o.battleHistory || []),
      hashKeyValue(o.apiLastBattle || null),
      battlesIn.length &&
      battlesIn[battlesIn.length - 1] &&
      typeof battlesIn[battlesIn.length - 1] === 'object'
        ? battlesIn[battlesIn.length - 1].at || ''
        : '',
      hashKeyValue(o.sessionArchive || []), // HB09-230: содержимое, не длина
      o.session?.startedAt ? o.session.startedAt : '',
      o.sessionStartedAt || '',
      hashKeyValue(o.settings || {}),
      o.watcherStatus ? hashKeyValue(o.watcherStatus) : '',
      Array.isArray(o.sessionTankRows) ? o.sessionTankRows.length : 0,
      Array.isArray(o.careerTankRows) ? o.careerTankRows.length : 0,
      // AO18: клан и итоги сессии — часть ключа, не только startedAt.
      hashKeyValue(o.clan || {}),
      hashKeyValue(o.session || null), // HB09-230: avgXp и прочие поля сессии
      battlesIn.reduce(
        (acc, b) =>
          acc +
          (b && b.win === true ? 1 : b && b.win === false ? 2 : 0) +
          (Number(b?.damage) || 0),
        0,
      ),
      o.forecastTank ? o.forecastTank.tankId || '' : '',
      // ПCG1-230: ключ видит содержимое, а не только длины/суммы.
      hashKeyValue(o.forecastTank || null),
      hashKeyValue(o.apiById || {}),
      hashKeyValue(battlesIn),
      hashKeyValue(o.sessionTankRows || []),
      hashKeyValue(o.careerTankRows || []),
      // ПU6-230: тот же набор полей ленты — хэш-миксом, без JSON.stringify массива из 600 записей на каждый getState.
      (() => {
        let h = 2166136261;
        const strCache = a12StrHashCache; // U06-230: ники/результаты повторяются
        const mix = (v) => {
          let n = 0;
          if (typeof v === 'number') n = v;
          else if (v != null) {
            // HB09-230: строка хэшируется целиком, не длина+первый символ.
            const str = String(v).slice(0, 128);
            n = strCache.get(str);
            if (n === undefined) {
              n = str.length * 131;
              for (let ci = 0; ci < str.length; ci += 1) n = n * 33 + str.charCodeAt(ci);
              if (strCache.size >= 8192) strCache.clear();
              strCache.set(str, n);
            }
          }
          // U06-230: int32 без деления, значение хэша то же.
          h = Math.imul(
            h ^
              (Number.isInteger(n) && n >= -2147483648 && n < 2147483648
                ? n ^ (n < 0 ? -2654435761 : 0)
                : (n | 0) ^ Math.imul(Math.floor(n / 4294967296) | 0, 2654435761)),
            16777619,
          );
        };
        const numOrNull = (v) => v == null || typeof v === 'number';
        let chainState = 2166136261;
        const chain = (v) => {
          chainState = Math.imul(
            chainState ^
              (v == null
                ? 0x51ab51ab
                : (v | 0) ^ Math.imul(Math.floor(v / 4294967296) | 0, 2654435761)),
            16777619,
          );
        };
        for (const r of feed) {
          if (!r || typeof r !== 'object') {
            mix(4);
            continue;
          }
          // U06-230: числовые поля строки (EW10) — одним chain-миксом; не-число в любом поле — прежний путь по одному. Без массивов-аллокаций на строку (600 строк на getState): порядок и значения хэша те же.
          if (
            numOrNull(r.id) &&
            numOrNull(r.ts) &&
            numOrNull(r.tankId) &&
            numOrNull(r.damage) &&
            numOrNull(r.accountId) &&
            numOrNull(r.assisted) &&
            numOrNull(r.blocked) &&
            numOrNull(r.credits) &&
            numOrNull(r.xp) &&
            numOrNull(r.frags)
          ) {
            chainState = 2166136261;
            chain(r.id);
            chain(r.ts);
            chain(r.tankId);
            chain(r.damage);
            chain(r.accountId);
            chain(r.assisted);
            chain(r.blocked);
            chain(r.credits);
            chain(r.xp);
            chain(r.frags);
            mix(chainState);
          } else {
            mix(r.id);
            mix(r.ts);
            mix(r.tankId);
            mix(r.damage);
            mix(r.accountId);
            mix(r.assisted);
            mix(r.blocked);
            mix(r.credits);
            mix(r.xp);
            mix(r.frags);
          }
          mix(r.result);
          // JX01-230: все поля roster/hitlog/combined в ключе. U06-230: прямые вызовы вместо split(' ') на каждую строку.
          mix(r.shots);
          mix(r.hits);
          mix(r.penetrations);
          mix(r.durationSecs);
          mix(r.map);
          mix(r.mode);
          mix(r.roomType);
          mix(r.tankName);
          mix(r.survived);
          mix(Array.isArray(r.players) ? r.players.length : 0);
          // HB09-230: состав боя — часть ключа (ник/урон игрока).
          if (Array.isArray(r.players)) {
            for (let pi = 0; pi < r.players.length && pi < 28; pi++) {
              const p = r.players[pi];
              if (!p || typeof p !== 'object') continue;
              mix(p.nickname);
              // JX01-230 + U06-230: прямые вызовы, без split на игрока.
              mix(p.assisted);
              mix(p.blocked);
              mix(p.frags);
              mix(p.xp);
              mix(p.credits);
              mix(p.shots);
              mix(p.hits);
              mix(p.clanTag);
              mix(p.tankName);
              // U06-230: числовые поля игрока — одним миксом, не-числа прежним путём (тип в сигнатуре сохраняется).
              if (
                typeof p.accountId === 'number' &&
                typeof p.team === 'number' &&
                typeof p.damage === 'number' &&
                typeof p.tankId === 'number'
              )
                mix(p.accountId * 8589934592 + p.tankId * 16777216 + p.damage * 64 + p.team);
              else {
                mix(p.accountId);
                mix(p.team);
                mix(p.damage);
                mix(p.tankId);
              }
            }
          }
        }
        return (h >>> 0).toString(36);
      })(),
    ].join('|');
    const hit = a12StateCache.get(cacheKey);
    if (hit) {
      a12LastMemo = { key: memoKey, refs: memoRefs, result: hit.result };
      // Копия: мутация потребителя не отравляет кэш.
      try {
        return typeof structuredClone === 'function'
          ? structuredClone(hit.result)
          : JSON.parse(JSON.stringify(hit.result));
      } catch (_e) {
        return hit.result;
      }
    }
  }
  const result = a12StateCompute(o, feed);
  // ПDH0026D16-SH01: в кэш — копия, мутация первого результата кэш не отравляет.
  let cached = result;
  try {
    cached = typeof structuredClone === 'function'
      ? structuredClone(result)
      : JSON.parse(JSON.stringify(result));
  } catch (_e) { cached = result; }
  a12LastMemo = { key: memoKey, refs: memoRefs, result: cached };
  if (cacheKey) {
    if (a12StateCache.size >= 4) a12StateCache.clear(); // П25BW-NO01: кап кэша
    a12StateCache.set(cacheKey, { result: cached });
  }
  return result;
}
function a12StateCompute(o, feed) {
  const battles = Array.isArray(o.sessionBattles) ? o.sessionBattles : [];
  const summary = sessionSummary(o.session, battles);
  const lastReplay = feed.length ? feed.slice().sort((a, b) => pos(b.ts) - pos(a.ts))[0] : null;
  return {
    settings: normalizeA12Settings(o.settings),
    watcher: o.watcherStatus || {
      state: 'off',
      message:
        'Слежение за папкой реплеев выключено (по умолчанию — нужно ваше согласие): включите в Настройки → Реплеи и сессия, выбрав папку, — тогда состав, ассист и блок появятся из реплеев.',
    },
    counters: battleCounters({
      replayFeed: feed,
      sessionStartedAt: o.sessionStartedAt,
      apiSession: o.session,
      apiLastBattle: o.apiLastBattle || null,
    }),
    lastBattle: lastReplay ? rosterView(lastReplay, o.apiById) : null,
    hitlog: lastReplay ? hitlogView(lastReplay) : null,
    summary,
    streaks: streaksTilt(
      battles.length
        ? battles
        : Array.isArray(o.battleHistory)
          ? o.battleHistory.filter((h) => h && h.battles === 1)
          : [],
    ),
    // AO24: история — сессия + лента (дедуп по точному ts), дни ленты не исчезают после первого боя сессии.
    // ПDH0859-WR03: Set времён боёв одним проходом, не some×battleTimeMs.
    history: historyByDays(
      battles
        .concat(Array.isArray(o.battleHistory) ? o.battleHistory : [])
        .concat(
          (() => {
            const times = new Set();
            for (const b of battles) { const t = battleTimeMs(b); if (t != null) times.add(t); }
            return feed.filter((e) => { const t = battleTimeMs(e); return t == null || !times.has(t); });
          })(),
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
    // ПCG1-230: plain-копия, не Proxy — состояние идёт через IPC structuredClone, Proxy его роняет.
    popupPresets: POPUP_PRESETS.map((p) => ({ ...p })),
  };
}
function selfCheckA12(state) {
  const problems = [];
  if (!state) return { ok: false, problems: ['no-state'] };
  const s = state.summary || {};
  const recomputed = pct2(count(s.wins), count(s.battles));
  // HB18-230: побед больше боёв — не ok, даже если винрейт «похож».
  if (count(s.wins) != null && count(s.battles) != null && count(s.wins) > count(s.battles)) {
    problems.push('session-wins-exceed-battles');
  }
  if (s.winrate != null && strictPct(s.winrate) == null) problems.push('session-winrate-garbage');
  if (s.winrate != null && recomputed != null && Math.abs(s.winrate - recomputed) > 0.01) {
    problems.push('session-winrate-mismatch');
  }
  const c = state.counters?.session;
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
