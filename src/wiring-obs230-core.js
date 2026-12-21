// wiring-obs230-core.js — 2.3.0, headroom-распил
// wiring-obs230.js (597): чистый блок строк сессии/алертов
// (cleanLastBattle/dataAgeMs/sessionRows/alerts) вынесен
// дословно в фабрику ядра; родитель получает те же функции
// (=== в его API, порядок ключей прежний), жизненный цикл
// biome-ignore-all format: уплотнено (лимит строк модуля)
const ObsOverlay = require('./obs-overlay.js');
const { strictNum: num } = require('./strict-num230.js');
const { safeGet, timeMs } = require('./wiring-diag230.js');
const TankFilter229 = require('./renderer/tank-filter229.js'); // П21REG пара владельца ленты
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function createObsRows230(deps) {
  const { store } = deps || {};
  // CW-D29/D30: lastBattle в OBS — белый список полей боя; updatedAt
  // вне диапазона Date — null + stale, не RangeError.
  // KS18-230: типы полей по белому списку (damage:'999'/win:'yes' —
  // null, не строка), текст без control/bidi, обрезка по графемам
  // (emoji на границе 128 не оставляет lone surrogate).
  function cleanObsText(v) {
    // MAXR2-V06: пре-кап до скана/сегментации.
    if (v.length > 4096) v = v.slice(0, 4096);
    const stripped = [...v]
      .filter((ch) => {
        const c = ch.codePointAt(0);
        return !(
          c < 32 ||
          (c >= 127 && c <= 159) ||
          (c >= 0xd800 && c <= 0xdfff) ||
          (c >= 0x200b && c <= 0x200f) ||
          (c >= 0x202a && c <= 0x202e) ||
          (c >= 0x2060 && c <= 0x206f) ||
          c === 0xfeff ||
          c === 0x00ad ||
          c === 0x061c
        );
      })
      .join('');
    try {
      return [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(stripped)]
        .slice(0, 128)
        .map((x) => x.segment)
        .join('');
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return [...stripped].slice(0, 128).join('');
    }
  }
  function cleanLastBattle(lb) {
    if (!isObj(lb)) return null;
    const out = {};
    const boolKeys = ['win', 'record'];
    const textKeys = ['result', 'tank', 'tankName'];
    const numKeys = ['damage', 'totalDamage', 'frags', 'xp', 'battles', 'wins', 'at'];
    for (const k of [...boolKeys, ...textKeys, ...numKeys]) {
      const v = safeGet(lb, k);
      if (v === undefined) continue;
      if (v === null) out[k] = null;
      else if (boolKeys.includes(k)) out[k] = typeof v === 'boolean' ? v : null;
      else if (textKeys.includes(k)) out[k] = typeof v === 'string' ? cleanObsText(v) : null;
      else out[k] = typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
    // Порядок ключей прежний (как в исходном белом списке).
    const ordered = {};
    for (const k of [
      'win',
      'result',
      'tank',
      'tankName',
      'damage',
      'totalDamage',
      'frags',
      'xp',
      'battles',
      'wins',
      'at',
      'record',
    ])
      if (k in out) ordered[k] = out[k];
    return ordered;
  }
  function dataAgeMs(s) {
    const ms =
      timeMs(safeGet(s, 'lastGoodDataAt')) ??
      timeMs(safeGet(s, 'lastFetchAt')) ??
      timeMs(safeGet(safeGet(s, 'career'), 'updatedAt'));
    return ms != null && ms <= 253402300799999 ? ms : NaN;
  }
  // KS19-230: дедуп по идентичности боя (id канонически), сортировка
  // по времени; явный at:null при известной сессии — вне сессии
  // (отсутствующий at у ручной записи — как раньше, в конце).
  function dedupeSortRows(rows, keep) {
    const posByKey = new Map();
    const out = [];
    for (const r of rows) {
      // П25CX-QW04: at читается один раз на строку (фильтр сессии,
      // дедуп и сортировка — по одному значению).
      const atRaw = safeGet(r, 'at');
      const atMs = timeMs(atRaw) ?? timeMs(safeGet(r, 'ts'));
      if (keep && !keep(atMs, atRaw, r)) continue;
      const idRaw = safeGet(r, 'id') ?? safeGet(r, 'battleId');
      const t =
        typeof idRaw === 'string'
          ? idRaw.trim()
          : typeof idRaw === 'number' && Number.isFinite(idRaw)
            ? String(idRaw)
            : '';
      let key = null;
      if (t) {
        if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t) && t.length <= 64) {
          try {
            const n = BigInt(t.replace(/^[+-]/, ''));
            key = 'n:' + (t[0] === '-' && n !== 0n ? '-' : '') + n.toString(); // DH1109D16-ZBL01 0x-форма id боя — тот же бой в wiring
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
            key = 's:' + t;
          }
        } else if (/^[+-]?\d+$/.test(t) && t.length <= 64) {
          // MAXR2-V07: кап длины id до BigInt
          try {
            key = 'n:' + BigInt(t).toString();
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
            key = 's:' + t;
          }
        } else if (
          /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
          Number.isFinite(Number(t))
        )
          key = 'n:' + String(Number(t));
        else key = 's:' + t;
      }
      if (key && posByKey.has(key)) {
        out[posByKey.get(key)] = { r, at: atMs }; // DH1109D16-ZBL02 коррекция того же id — last-wins на месте, как JB08 в streamAlerts
        continue;
      }
      if (key) posByKey.set(key, out.length);
      out.push({ r, at: atMs });
    }
    return out
      .map((x, i) => ({ r: x.r, i, at: x.at }))
      .sort((a, b) => {
        if (a.at == null && b.at == null) return a.i - b.i;
        if (a.at == null) return 1;
        if (b.at == null) return -1;
        return a.at - b.at || a.i - b.i;
      })
      .map((x) => x.r);
  }
  // П25CX-QW04: кэш строк/алертов по дешёвой подписи сессии с TTL
  // меньше периода опроса OBS (2 с): 32 клиента не пересчитывают
  // дедуп+сортировку хвоста на каждый state.json.
  let rowsCache = null;
  let alertsCache = null;
  // П28MV28-MV03 (остаток ZC03): идентичность аккаунта — пара
  // id+регион (и ник+регион без id): тот же account_id другого
  // региона — другой аккаунт для ключей алертов и подписей кэшей.
  function accountIdentity(account) {
    if (!isObj(account)) return '';
    const aid = safeGet(account, 'account_id');
    const nick = safeGet(account, 'nickname');
    const regRaw = safeGet(account, 'region');
    const regTrim = typeof regRaw === 'string' ? regRaw.trim().toLowerCase().slice(0, 16) : '';
    const region = regTrim === 'com' ? 'na' : regTrim; // DH1109D16-ZBL03 com и na — один аккаунт в ключах алертов, как UH08 в тостах
    const aidCanon = (() => {
      if (Number.isSafeInteger(aid) && aid > 0) return String(aid);
      if (typeof aid !== 'string') return null;
      const t = aid.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t))
        return BigInt(t.replace(/^[+]/, '')).toString();
      if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t))
        return BigInt(t.replace(/\.0+$/, '')).toString();
      return null;
    })(); // DH1109D16-ZBL03 формы id аккаунта — один владелец алертов
    if (aidCanon && aidCanon !== '0') return 'id:' + aidCanon + '@' + region;
    if (typeof nick === 'string' && nick) return 'nick:' + nick.slice(0, 64) + '@' + region;
    try {
      const rawJson = JSON.stringify(account);
      let h = 0x811c9dc5;
      for (let i = 0; i < rawJson.length; i++) {
        h ^= rawJson.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return 'raw:' + rawJson.slice(0, 256) + ':' + rawJson.length + ':' + h.toString(16); // DH1109D16-ZBL08 хвост raw-идентичности различает аккаунты
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return 'raw:?';
    }
  }
  function obsSig(s) {
    const battles = safeGet(s, 'sessionBattles');
    const feed = safeGet(s, 'replayFeed');
    const started = safeGet(safeGet(s, 'session'), 'startedAt');
    return [
      Array.isArray(battles) ? battles.length : -1,
      Array.isArray(feed) ? feed.length : -1,
      typeof started === 'string' || typeof started === 'number' ? String(started) : '',
      accountIdentity(safeGet(s, 'account')),
    ].join('|');
  }
  function obsLastRef(s) {
    const battles = safeGet(s, 'sessionBattles');
    return Array.isArray(battles) && battles.length ? battles[battles.length - 1] : null;
  }
  function sessionRows() {
    const s = store();
    const sig = obsSig(s);
    const lastRef = obsLastRef(s);
    if (
      rowsCache &&
      rowsCache.sig === sig &&
      rowsCache.lastRef === lastRef &&
      Date.now() - rowsCache.at >= 0 &&
      1900 > Date.now() - rowsCache.at
    )
      return rowsCache.rows;
    const rows = sessionRowsInner(s);
    rowsCache = { sig, lastRef, at: Date.now(), rows };
    return rows;
  }
  function sessionRowsInner(s) {
    const started = timeMs(safeGet(safeGet(s, 'session'), 'startedAt')); // HA10
    const hasStart = started != null;
    // AU24: бои до старта текущей сессии — не тренерская сессия.
    const battlesRaw = safeGet(s, 'sessionBattles');
    // KW15-230: кап хвоста сессии 10000 до фильтра; getter элемента не роняет.
    const tailRows = (arr) => {
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (let i = Math.max(0, arr.length - 10000); i < arr.length; i++) {
        const r = safeGet(arr, i);
        if (isObj(r)) out.push(r);
      }
      return out;
    };
    const clean = dedupeSortRows(tailRows(battlesRaw), (at, atRaw, r) => {
      if (!hasStart) return true;
      if (at != null) return at >= started;
      return atRaw !== null && safeGet(r, 'ts') !== null;
    });
    if (clean.length) return clean;
    // ПJ-СЕС230: нет сессии — нет тренерской «сессии» из старых реплеев.
    if (!hasStart) return [];
    const feedRaw = safeGet(s, 'replayFeed');
    const accObs = safeGet(s, 'account');
    const feed = TankFilter229.ownAccountFeed(tailRows(feedRaw), isObj(accObs) ? safeGet(accObs, 'account_id') : null, isObj(accObs) ? safeGet(accObs, 'region') : null); // П21REG чужая лента не тренерская сессия
    return dedupeSortRows(feed, (_at, _atRaw, r) => {
      const ms = timeMs(safeGet(r, 'ts'));
      return ms != null && ms >= started;
    });
  }
  function alerts() {
    const s = store();
    const sig =
      obsSig(s) +
      '|' +
      String(num(safeGet(safeGet(s, 'career'), 'avgDamage')) ?? '') +
      '|' +
      String(safeGet(safeGet(s, 'account'), 'account_id') ?? '');
    const lastRef = obsLastRef(s);
    if (
      alertsCache &&
      alertsCache.sig === sig &&
      alertsCache.lastRef === lastRef &&
      Date.now() - alertsCache.at >= 0 &&
      1900 > Date.now() - alertsCache.at
    )
      return alertsCache.alerts;
    const out = alertsInner(s);
    alertsCache = { sig, lastRef, at: Date.now(), alerts: out };
    return out;
  }
  function alertsInner(s) {
    const career = safeGet(s, 'career');
    const account = safeGet(s, 'account');
    const session = safeGet(s, 'session');
    try {
      return ObsOverlay.streamAlerts(sessionRows(), {
        careerAvgDamage: num(safeGet(career, 'avgDamage')),
        // AF11: идентичность сессии/аккаунта в ключах алертов.
        sessionKey: (() => {
          // MAXR2-V04: объект-ник не коллидирует как [object Object].
          // П28MV28-MV03: регион входит в идентичность (id+регион).
          const who = accountIdentity(account);
          const started = isObj(session) ? safeGet(session, 'startedAt') : '';
          return (
            who +
            '|' +
            (typeof started === 'string' || typeof started === 'number'
              ? String(started).slice(0, 64)
              : '')
          );
        })(),
      });
    } catch (e) {
      // JI19: бросающий getter аккаунта/карьеры — нет алертов, не throw.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return [];
    }
  }
  return { sessionRows, alerts, cleanLastBattle, dataAgeMs };
}

module.exports = { createObsRows230 };
