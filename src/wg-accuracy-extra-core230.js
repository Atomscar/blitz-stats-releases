// wg-accuracy-extra-core230.js — 2.3.0 headroom-распил
// wg-accuracy-extra.js (598 -> <=560): строгие num/counter и
// производные replayDedupKey/dataAgeBadge вынесены дословно, без
// изменения поведения. API wg-accuracy-extra прежний: он
// реэкспортирует num/counter/replayDedupKey/dataAgeBadge отсюда
// (===, те же ссылки); ядро без зависимостей, грузится перед
// родителем (build.files/asar-ordering/startup230).
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? (v === 0 ? 0 : v) : null; // HT35: -0 -> +0
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v);
    return Number.isFinite(n) ? (n === 0 ? 0 : n) : null;
  }
  return null;
}
function counter(v) {
  const n = num(v);
  return n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
function replayDedupKey(replay) {
  try {
    return replayDedupKeyInner(replay);
  } catch {
    return null; // KO12c-230: бросающий getter — null, не throw
  }
}
function replayDedupKeyInner(replay) {
  if (!replay || typeof replay !== 'object') return null;
  // HT23: arenaId=0/мусор не заслоняет валидный arena_id/arenaUniqueId.
  // DH1634-KO01: accountId — часть идентичности (как архив IY06):
  // чужой реплей того же боя не блокирует свой в ленте. Legacy без
  // accountId — прежний ключ без аккаунта (main добавляет и его).
  const accountRaw = counter(replay.accountId);
  const account = accountRaw != null && accountRaw > 0 ? '|acc|' + accountRaw : '';
  for (const arena of [replay.arenaId, replay.arena_id, replay.arenaUniqueId]) {
    // KO12a-230: arena длиннее 20 цифр — мусор, ключ не раздуваем.
    if (
      typeof arena === 'string' &&
      arena.trim().length <= 20 &&
      /^\d+$/.test(arena.trim()) &&
      /[1-9]/.test(arena)
    ) {
      return 'arena|' + arena.trim().replace(/^0+/, '') + account; // FJ12: '007'='7'
    }
    if (typeof arena === 'number' && Number.isSafeInteger(arena) && arena > 0) {
      return 'arena|' + arena + account;
    }
  }
  // IT06-230: первая валидная метка из пары полей; IT05: диапазон 2010..2100.
  let ts = null;
  for (const cand of [replay.timestampSecs, replay.timestamp_secs]) {
    const n = num(cand);
    if (n != null && n >= Date.UTC(2010, 0, 1) / 1000 && n <= Date.UTC(2100, 0, 1) / 1000) {
      ts = Math.floor(n); // KO12b-230: дробная секунда — тот же бой
      break;
    }
  }
  if (ts == null) {
    // DH0949D16-ZAI05: без arenaId и ts — слабый ключ аккаунт+танк+счётчики,
    // перезипованная копия того же боя в ленте не двоится.
    const rawTankW = counter(replay.tankId);
    if (rawTankW == null || rawTankW <= 0) return null;
    const cntW = ['damage', 'frags', 'xp', 'baseXp', 'credits'].map((k) => {
      const v = counter(replay[k]);
      return v == null ? '' : String(v);
    });
    return 'weak|' + rawTankW + '|' + cntW.join(',') + account;
  }
  // KZ20: невалидный tankId не отравляет валидный ts (принцип HT23):
  // трактуем как отсутствие — ключ ts-only, бой не теряется в dedupe.
  const rawTankId = counter(replay.tankId);
  const tankId = rawTankId != null && rawTankId > 0 ? rawTankId : null;
  return [ts, tankId == null ? '' : tankId].join('|') + account;
}
function dataAgeBadge(updatedAtMs, nowMs) {
  /* П26EH-UR08: epoch-секунды и строка epoch — тот же момент, что
     миллисекунды и ISO, как свежесть приложения. */
  const normAt = (v) => {
    // П28KF28 KN06: строгая ISO — календарь без rollover, время
    // только с зоной; наивное время поясом процесса не читается.
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim())) {
      const str = v.trim();
      const m =
        /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
          str,
        );
      if (!m) return null;
      const chk = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
      chk.setUTCFullYear(+m[1]);
      if (
        chk.getUTCFullYear() !== +m[1] ||
        chk.getUTCMonth() !== +m[2] - 1 ||
        chk.getUTCDate() !== +m[3]
      )
        return null;
      if (m[4] == null) return null; // ПDH0144D17-ZLV05 дата-день не момент: полночь UTC не выдумываем, возраст честно неизвестен
      if (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59)) return null;
      if (m[7] && m[7] !== 'Z') {
        const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
        if (+off[2] > 59 || +off[1] * 60 + +off[2] > (m[7][0] === '+' ? 840 : 720)) return null;
      }
      const p = Date.parse(str);
      return Number.isFinite(p) ? p : null;
    }
    const n = num(v);
    if (n == null) return null;
    return n >= Date.UTC(2010, 0, 1) / 1000 && n <= Date.UTC(2100, 0, 1) / 1000 ? n * 1000 : n;
  };
  const at = normAt(updatedAtMs);
  // HT27: метка/now вне 2010..2100 — неизвестно, не возраст в эоны.
  if (at == null || at < Date.UTC(2010, 0, 1) || at > Date.UTC(2100, 0, 1)) {
    return { ageMs: null, stale: false, clockSkew: false, label: 'дата данных сервера неизвестна' };
  }
  // Явно переданный мусорный now не подменяется Date.now молча.
  const now = nowMs == null ? Date.now() : normAt(nowMs);
  if (now == null || now < Date.UTC(2010, 0, 1) || now > Date.UTC(2100, 0, 1)) {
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
  // П29RT29DH-RT06: остаток не теряется (1 ч 59 мин — не «1 ч»).
  const restMin = min % 60;
  const restH = Math.floor(min / 60) % 24;
  const label =
    min < 1
      ? 'данные сервера: только что'
      : min < 60
        ? 'данные сервера: ' + min + ' мин назад'
        : min < 48 * 60
          ? 'данные сервера: ' +
            Math.floor(min / 60) +
            ' ч' +
            (restMin ? ' ' + restMin + ' мин' : '') +
            ' назад'
          : 'данные сервера: ' +
            Math.floor(min / (24 * 60)).toLocaleString('ru-RU') +
            ' дн' +
            (restH ? ' ' + restH + ' ч' : restMin ? ' ' + restMin + ' мин' : '') +
            ' назад';
  return { ageMs: diff, stale: diff > 30 * 60000, clockSkew: false, label: label };
}
// ПТОЧ ratchet: epoch/statNum/canonId/chunkIds/hasWgCode/WG_AUTH_CODES/
// reconcileReplay вынесены дословно из extra/wg-accuracy (капы без подъёма).
const WG_ID_BATCH = 100; // п.89: WG принимает до 100 id в одном запросе
const epochMs29 = (v) => {
  const n = num(v);
  return n != null && n >= 1e9 && n < 1e11 ? n * 1000 : n;
}; // П29QS29: epoch-секунды парных полей — тот же момент, что мс
function statNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function canonId(v) {
  // DH0109D17-ZLO04: WG account_id — 32-битный, выше 2147483647 не аккаунт (тот же кап, что samplingPlan KB08b), в пакет запроса не едет.
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 && v <= 2147483647 ? v : null;
  if (typeof v === 'string' && /^\+?\d+(\.(?:0|00|0{4,}))?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
  }
  return null;
}
function chunkIds(ids, size) {
  const n = Number.isSafeInteger(size) && size > 0 ? Math.min(WG_ID_BATCH, size) : WG_ID_BATCH;
  const list = Array.from(
    new Set((Array.isArray(ids) ? ids : []).map((x) => canonId(x)).filter((x) => x != null)),
  );
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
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
  if (!Array.isArray(codes)) return false; // IT29
  return codes.some(
    (c) =>
      typeof c === 'string' &&
      (tokens.includes(c) ||
        (c === 'REQUEST_LIMIT_EXCEEDED' &&
          tokens.some((t) => /^REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)+$/.test(t)))),
  );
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
function reconcileReplay(replay, apiEntry) {
  if (!replay || !apiEntry) return { ok: false, reason: 'no-data' };
  const rd = num(replay.damage);
  const ad = num(apiEntry.damage);
  if (rd == null || ad == null) return { ok: false, reason: 'no-damage' };
  // CI27: отрицательный/невозможный урон — не match. KB06-230: урон боя — целый счётчик, дробный 100.5 не факт матча.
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
function streakKind(e) {
  // П29RH29-RH04: агрегат из одних побед/поражений/ничьих — точный исход, как celebrate NH06; смешанный агрегат серию рвёт.
  if (e && counter(e.battles) > 1) {
    const bA = counter(e.battles);
    if (
      counter(e.wins) === bA &&
      (e.losses == null || counter(e.losses) === 0) &&
      (e.draws == null || counter(e.draws) === 0)
    )
      return 'win';
    if (
      counter(e.losses) === bA &&
      (e.wins == null || counter(e.wins) === 0) &&
      (e.draws == null || counter(e.draws) === 0)
    )
      return 'loss';
    if (
      counter(e.draws) === bA &&
      (e.wins == null || counter(e.wins) === 0) &&
      (e.losses == null || counter(e.losses) === 0)
    )
      return 'draw';
    return null;
  }
  if (!e || counter(e.battles) !== 1) return null; // битая запись рвёт серию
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
  // Противоречие счётчиков (wins=1 и losses=1 при одном бое) — неизвестно, не «победа» по первому попавшемуся полю.
  if ((w || 0) + (l || 0) + (d || 0) > 1) return null;
  // GJ03: result регистронезависим и без пробелов, как quests/trend.
  const resultNorm = typeof e.result === 'string' ? e.result.trim().toLowerCase() : null;
  let kind = null;
  if (w === 1) kind = 'win';
  else if (l === 1) kind = 'loss';
  else if (d === 1 || resultNorm === 'draw') kind = 'draw';
  // ПCV24-230: нули без явной единицы — неизвестно симметрично: wins:0 не доказывает поражение (мог быть draw/неполный счётчик), losses:0 не доказывает победу, все нули — не draw. DM22-230: victory/defeat — те же исходы, что знают trend/quests.
  const flagMap = { win: 'win', victory: 'win', loss: 'loss', defeat: 'loss', draw: 'draw' };
  const flagKind =
    (resultNorm && Object.hasOwn(flagMap, resultNorm) ? flagMap[resultNorm] : null) ||
    (e.win === true ? 'win' : e.win === false ? 'loss' : null);
  if (kind && flagKind && kind !== flagKind) return null;
  // ПАИ6: флаг исхода противоречит явному нулю своего счётчика (win=true при wins=0) — запись битая, серия не утверждается.
  if (flagKind === 'win' && w === 0) return null;
  if (flagKind === 'loss' && l === 0) return null;
  if (flagKind === 'draw' && d === 0) return null;
  return kind || flagKind;
}
module.exports = {
  num,
  counter,
  replayDedupKey,
  dataAgeBadge,
  epochMs29,
  statNum,
  canonId,
  chunkIds,
  hasWgCode,
  WG_AUTH_CODES,
  reconcileReplay,
  streakKind,
};
