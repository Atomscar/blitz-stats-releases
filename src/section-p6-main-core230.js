// section-p6-main-core230.js — 2.3.0, headroom-распил
// section-p6-main.js: белый список коллекции медалей
// (sanitizeMedals); родитель требует ядро и использует прежнее
// имя, API createP6 и порядок ключей прежние. Чистая функция.

// LA05-230: каждое поле читается один раз через safe-get —
// бросающий/flip-геттер не роняет p6State и не подменяет значение
// между проверкой и записью. LA30-230: хук диагностики не бросает.
function noteSwallowed(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_e) {
    return undefined; // хук не роняет вызывающего
  }
  return undefined;
}
function safeGet(o, k) {
  try {
    return o && typeof o === 'object' ? o[k] : undefined;
  } catch (e) {
    noteSwallowed(e);
    return undefined;
  }
}
// LA06-230: картинка медали — только публичный https без userinfo,
// loopback/private-хоста и токенов в query (SSRF/утечка в рендерер).
const PRIVATE_HOST =
  /^(localhost|.*\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.\d+\.\d+\.\d+|\[?::1\]?|\[?fe80:.*\]?|\[?f[cd][0-9a-f]{2}:.*\]?)$/i;
const TOKEN_PARAM = /^(token|access_token|api_?key|key|secret|auth|password|signature|sig)$/i;
function safeImage(img) {
  if (typeof img !== 'string') return null;
  const s = img.trim();
  if (!s || s.length > 2048 || /[\s"'<>]/.test(s)) return null;
  if (/^data:image\/(png|jpe?g|gif|webp);[^\s"'<>]+$/i.test(s)) return s;
  let u;
  try {
    u = new URL(s);
  } catch (e) {
    noteSwallowed(e);
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (!u.hostname || PRIVATE_HOST.test(u.hostname)) return null;
  for (const k of u.searchParams.keys()) if (TOKEN_PARAM.test(k)) return null;
  return s;
}

// GR18-230: коллекция медалей — белый список в рендерер.
function sanitizeMedals(coll) {
  if (!coll || typeof coll !== 'object' || Array.isArray(coll)) return null;
  const numOrNull = (v, max) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
  // KM05-230: счётчики медалей целые; 1.5 медали — невозможное, не округление.
  const intOrNull = (v, max) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);
  const str = (v, max) =>
    typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, max) || null : null;
  const row = (r) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    const progress = safeGet(r, 'progress');
    const countRJ = intOrNull(safeGet(r, 'count'), 1000000);
    // П29RJ29-RJ04: прогресс — только согласованный (target>0,
    // current<=target, remaining=target-current), иначе честный null.
    const progRJ =
      progress && typeof progress === 'object'
        ? {
            current: intOrNull(safeGet(progress, 'current'), 1000000),
            target: intOrNull(safeGet(progress, 'target'), 1000000),
            remaining: intOrNull(safeGet(progress, 'remaining'), 1000000),
          }
        : null;
    const progOkRJ =
      progRJ &&
      progRJ.current != null &&
      progRJ.target != null &&
      progRJ.target > 0 &&
      progRJ.current <= progRJ.target &&
      progRJ.remaining === progRJ.target - progRJ.current
        ? progRJ
        : null;
    return {
      id: str(safeGet(r, 'id'), 64),
      name: str(safeGet(r, 'name'), 80),
      description: str(safeGet(r, 'description'), 300),
      condition: str(safeGet(r, 'condition'), 300),
      section: str(safeGet(r, 'section'), 32),
      image: safeImage(safeGet(r, 'image')),
      order: intOrNull(safeGet(r, 'order'), 100000),
      count: countRJ,
      // П29RJ29-RJ04: owned выводится из count (0 — не получена,
      // >0 — получена), взаимоисключающая пара границу не проходит.
      owned: countRJ != null ? countRJ > 0 : safeGet(r, 'owned') === true,
      rarity: numOrNull(safeGet(r, 'rarity'), 100),
      progress: progOkRJ,
    };
  };
  const rowsIn = safeGet(coll, 'rows');
  const allRowsIn = safeGet(coll, 'allRows');
  const nextGoal = safeGet(coll, 'nextGoal');
  const filter = safeGet(coll, 'filter');
  const rows = (Array.isArray(rowsIn) ? rowsIn.slice(0, 500) : []).map(row).filter(Boolean);
  const total = intOrNull(safeGet(coll, 'total'), 100000);
  // KM05-230: owned/got/missing больше total — противоречие, честный null.
  const partOrNull = (v) => {
    const n = intOrNull(v, 100000);
    return n != null && (total == null || n <= total) ? n : null;
  };
  // П29RJ29-RJ04: взаимоисключающие итоги — честный null противоречащего
  // поля (owned+missing!=total, got!=owned, pct не сходится с owned/total),
  // а не факты рядом друг с другом.
  const ownedRJ = partOrNull(safeGet(coll, 'owned'));
  let gotRJ = partOrNull(safeGet(coll, 'got'));
  let missingRJ = partOrNull(safeGet(coll, 'missing'));
  let pctRJ = numOrNull(safeGet(coll, 'pct'), 100);
  if (total != null && ownedRJ != null && missingRJ != null && ownedRJ + missingRJ !== total)
    missingRJ = null;
  if (ownedRJ != null && gotRJ != null && gotRJ !== ownedRJ) gotRJ = null;
  if (pctRJ != null && total != null && total > 0 && ownedRJ != null) {
    const wantRJ =
      ownedRJ < total
        ? Math.min(99.9, Math.max(ownedRJ > 0 ? 0.1 : 0, Math.round((1000 * ownedRJ) / total) / 10))
        : 100;
    if (Math.abs(pctRJ - wantRJ) > 0.05) pctRJ = null;
  }
  return {
    available: safeGet(coll, 'available') === true,
    total: total,
    owned: ownedRJ,
    got: gotRJ,
    missing: missingRJ,
    pct: pctRJ,
    filter: ['all', 'owned', 'missing'].includes(filter) ? filter : 'all',
    rows,
    allRows: (Array.isArray(allRowsIn) ? allRowsIn.slice(0, 500) : []).map(row).filter(Boolean),
    nextGoal:
      nextGoal && typeof nextGoal === 'object'
        ? { kind: str(safeGet(nextGoal, 'kind'), 32), row: row(safeGet(nextGoal, 'row')) }
        : null,
    rarityNote: str(safeGet(coll, 'rarityNote'), 200),
  };
}

// LA04-230: секреты не попадают в лог/промпт verbatim.
const SECRET_RE =
  /(["']?)([A-Za-z0-9_-]*(?:application_?id|api_?key|access_?token|token|secret|password|authorization|hwid|key|auth(?!or)|session|cookie)[A-Za-z0-9_-]*)(\1\s*[:=]\s*["']?)[^\s&'"<>,}]+/gi; // П25CR-QD07 составные имена (geminiKey/aiKey/licenseKey) и JSON-форма, паритет diagScrub
function scrubSecrets(v) {
  return String(v == null ? '' : v)
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(SECRET_RE, '$1$2$3[redacted]');
}
function cleanName(v) {
  if (typeof v !== 'string') return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, 64);
  return s || null;
}
// LA07-230 + QC1732-1222: WN8 — конечное число в капе формулы 0..20000, иначе «—».
function wn8ok(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000 ? v : null;
}
// LA04-230: промпт уходит только на публичный https-шлюз (http —
// только loopback-мок тестов), без userinfo и private-хостов.
function gatewayUrlOk(v) {
  let u;
  try {
    u = new URL(String(v || ''));
  } catch (e) {
    noteSwallowed(e);
    return null;
  }
  if (u.username || u.password || !u.hostname) return null;
  const loopback = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(u.hostname);
  const priv =
    /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|.*\.local)$/i.test(
      u.hostname,
    );
  if (u.protocol === 'https:' && !loopback && !priv) return u.href;
  if (u.protocol === 'http:' && loopback) return u.href;
  return null;
}

// LA01/LA03-230: личность compare и cooldown 429 — чистая логика ядра.
function identityOk(meNick, meId, oppNick, oppId) {
  const idOk = (v) => Number.isSafeInteger(v) && v > 0;
  return !!meNick && idOk(meId) && !!oppNick && idOk(oppId);
}
function retryCooldownMs(body) {
  const raw =
    body && typeof body.retryAfterSec === 'number' && Number.isFinite(body.retryAfterSec)
      ? body.retryAfterSec
      : 60;
  return Math.min(86400, Math.max(60, Math.ceil(raw))) * 1000; /* DH1946D16-ZHT07 */
}
// П23EJ234 (QC 05:49): владелец журнала экономики — только доказанная
// пара ID+регион. Запись без ID, без региона, с конфликтующими формами
// ID/региона или с битым регионом недоказанна: не показывается, не
// пишется и не вытесняет свои записи из лимита 500 по владельцу.
function canonEconRegion(v) {
  const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
}
function econForms(o, keys, canon) {
  const raws = keys
    .map((k) => safeGet(o, k))
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const vals = raws.map(canon);
  const ok = raws.length > 0 && vals.every((x) => x != null && x === vals[0]);
  return { given: raws.length > 0, value: ok ? vals[0] : null };
}
function canonEconId(v) {
  if (Number.isSafeInteger(v) && v > 0) return v;
  if (typeof v !== 'string' || !/^[+]?0*[1-9]\d{0,15}$/.test(v.trim())) return null;
  const n = Number(v.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
const econIdForms = (o) =>
  econForms(o, ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'], canonEconId);
const econRegionForms = (o) =>
  econForms(o, ['region', 'ownerRegion', 'owner_region'], canonEconRegion);
function economyOwnerPair(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const id = econIdForms(o).value;
  const region = econRegionForms(o).value;
  return id != null && region ? { id: id, region: region } : null;
}
function economyStoreOwner(store) {
  return economyOwnerPair(safeGet(store, 'account'));
}
// Авто-запись кадра: ID кадра без региона дополняется регионом только
// того же аккаунта; чужой текущий регион запись не усыновляет.
function resolveEconomyOwner(entry, account) {
  const ids = econIdForms(entry);
  const regs = econRegionForms(entry);
  const current = economyOwnerPair(account);
  if (ids.given) {
    if (ids.value == null || (regs.given && !regs.value)) return null;
    if (regs.value) return { id: ids.value, region: regs.value };
    return current && current.id === ids.value ? current : null;
  }
  if (regs.given) return current && regs.value === current.region ? current : null;
  return current;
}
function isOwnEconomyEntry(e, owner) {
  const pair = economyOwnerPair(e);
  return !!pair && !!owner && pair.id === owner.id && pair.region === owner.region;
}
function ownEconomyEntries(list, owner) {
  return Array.isArray(list) && owner ? list.filter((e) => isOwnEconomyEntry(e, owner)) : [];
}
// Лимит 500 — отдельно по владельцу: чужие и недоказанные записи свои
// не вытесняют и сами при записи своей не теряются.
function appendEconomyEntry(list, entry) {
  const owner = economyOwnerPair(entry);
  if (!owner) return null;
  const joined = (Array.isArray(list) ? list : []).concat([entry]);
  let ownSeen = 0;
  for (const e of joined) if (isOwnEconomyEntry(e, owner)) ownSeen++;
  let drop = ownSeen - 500;
  if (drop <= 0) return joined;
  return joined.filter((e) => {
    if (drop > 0 && isOwnEconomyEntry(e, owner)) {
      drop--;
      return false;
    }
    return true;
  });
}
// Загрузка/импорт журнала: последние 500 каждого доказанного владельца
// и 500 недоказанных; общий предохранитель 5000 не вытесняет записи
// защищённого (текущего) владельца чужими и призраками.
function trimEconomyJournal(list, protectedOwner) {
  const rows = (Array.isArray(list) ? list : []).filter(
    (e) => e && typeof e === 'object' && !Array.isArray(e),
  );
  const counts = new Map();
  const keptRev = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const pair = economyOwnerPair(rows[i]);
    const key = pair ? pair.id + ':' + pair.region : 'unproven';
    const n = counts.get(key) || 0;
    if (n >= 500) continue;
    counts.set(key, n + 1);
    keptRev.push(rows[i]);
  }
  const kept = keptRev.reverse();
  if (kept.length <= 5000) return kept;
  let excess = kept.length - 5000;
  return kept.filter((e) => {
    if (excess > 0 && !isOwnEconomyEntry(e, protectedOwner)) {
      excess--;
      return false;
    }
    return true;
  });
}
// Экспорт ядра прежний (только sanitizeMedals); хелперы — на функции.
sanitizeMedals.helpers = {
  noteSwallowed,
  scrubSecrets,
  cleanName,
  wn8ok,
  gatewayUrlOk,
  identityOk,
  retryCooldownMs,
  canonEconRegion,
  economyOwnerPair,
  economyStoreOwner,
  resolveEconomyOwner,
  isOwnEconomyEntry,
  ownEconomyEntries,
  appendEconomyEntry,
  trimEconomyJournal,
};
module.exports = { sanitizeMedals: sanitizeMedals };
