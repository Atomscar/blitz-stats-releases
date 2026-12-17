// Blitz Stats 2.3.0, дозаполнение stream реплеев после прерывания.
//
// Дефект остатка быстрого импорта: закрыли приложение до конца
// фонового fill — запись навсегда streamPending со stream=null, а
// повторный импорт того же файла пропускался по SHA-256 и stream
// не дозаполнял. Здесь: путь к файлу лежит в отдельной карте
// store.replayStreamSources (hash->{path,name,ownerName}; в ленту
// и экспорт путь не попадает), при старте/импорте
// refillPendingStreams перечитывает файл, сверяет SHA-256 с
// записью и дописывает stream тем же fillStreams из
// replay-import230.js — байт-в-байт как немедленный fill.
// Легаси-записи без пути ищутся по имени из архива и сканом папки
// реплеев по хэшу. Файл удалён/перемещён/заменён — честный
// streamStatus 'unavailable' + причина, а не вечный pending и не
// спам на каждом старте; повторный импорт того же файла stream
// дозаполняет из уже прочитанного буфера (applyStreamFill в main).
// Модуль главного процесса: в build.files, asarUnpack не нужен
// (воркером не запускается), require в main — с catch-заглушкой.
const fs = require('node:fs');
const path = require('node:path');
const Source = require('./replay-source230.js');
const { cleanStreamValue } = require('./replay-parser-core3.js'); // П28MU28-MU01
// fillStreams подгружается лениво в refillPendingStreams: модуль
// лёгкий и require-ится в main при старте, а пул воркеров/парсер
// (replay-import230) первый экран ждать не должны.
const STREAM_SOURCE_MAX_BYTES = 64 * 1024 * 1024;
const STREAM_SCAN_MAX_FILES = 5000;
const UNAVAILABLE_REASONS = new Set([
  'source-unknown',
  'source-missing',
  'source-changed',
  'source-unreadable',
  'source-too-large',
]);
const canonHashZDL = (v) =>
  typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v)
    ? v.toLowerCase()
    : null; /* DH1334D16-ZDL03 хэш любого регистра — один канон, как Source.canonHash */
const isHash = (v) => canonHashZDL(v) != null; /* DH1334D16-ZDL03 */
const canonIdZDL = (v) =>
  typeof v === 'bigint'
    ? v > 0n
      ? String(v)
      : null
    : typeof v === 'number'
      ? Number.isSafeInteger(v) && v > 0
        ? String(v)
        : null
      : typeof v === 'string' && /^\d{1,19}$/.test(v.trim())
        ? v.trim().replace(/^0+(?=\d)/, '') === '0'
          ? null
          : v.trim().replace(/^0+(?=\d)/, '')
        : null; /* DH1334D16-ZDL04 arena/account: ведущие нули и тип — один id */
// JG12/JG16-230: ошибка fill/скана в результат/лог — только scrub+cap.
function scrubErr(e) {
  let s = '';
  try {
    s = String(e && e.message ? e.message : e == null ? '' : e).slice(0, 2000);
  } catch (_e) {
    s = 'неизвестная ошибка';
  }
  return s
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(
      /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*(?:[:=]|->|=>)|\s+is\s|\s))([A-Za-z0-9_-]{0,64}(?:authorization|access[-_]?token|refresh[-_]?token|api[-_]?key|apiToken|token|secret|password|passwd|pwd|hwid|session|application[-_]?id|licen[cs]e[-_]?key|cookie|bearer|jwt|auth|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*["']?|\s+is\s+|\s+)(?:bearer\s+)?[^\s"',;\]}]+/gi, // KX15-230
      '$1=[скрыто]',
    )
    .replace(/\bBearer\s+\S+/gi, 'Bearer [скрыто]')
    .slice(0, 500);
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}
function safeListZKD(arr, cap) {
  if (!Array.isArray(arr)) return [];
  const len = safeGet(arr, 'length');
  const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, cap || 100000) : 0;
  const out = [];
  for (let i = 0; i < n; i++) out.push(safeGet(arr, i));
  return out;
} /* DH2306D16-ZKD06 геттер индекса — свой слот */
function safeSetZKD(rec, fields) {
  try {
    for (const k of Object.keys(fields)) rec[k] = fields[k];
    return true;
  } catch (_e) {
    return false;
  }
} /* DH2306D16-ZKD06 getter-only запись не роняет соседей */
// JG05-230: nowIso — только валидная ISO-строка, иначе текущее время:
// circular-объект в store ломал JSON.stringify всего store.
function validNowIso(v) {
  if (typeof v === 'string' && v.length <= 64 && !Number.isNaN(Date.parse(v))) return v;
  return new Date().toISOString();
}
// JG08/JG09-230: дедлайн пропорционален объёму работы (база + на МБ):
// зависшее чтение/fill не держит refill вечно, большой файл не режется.
function withDeadline(promise, ms, label) {
  let timer = null;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ': таймаут ' + ms + ' мс')), ms);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }),
  ]).finally(() => clearTimeout(timer));
}
const deadlineForBytes = (bytes) =>
  250 + Math.min(60000, Math.floor((Number(bytes) || 0) / (1024 * 1024)) * 500);

// Нужен stream: pending или unavailable (файл мог вернуться).
// failed/empty детерминированы для тех же байт — не повторяем.
function hasStreamShape(stream) {
  // DH0949D16-ZAI07: готовый stream — непустой объект; пустой {} из
  // битого store/пакета готовым не считается и дозаполняется. Список
  // полей не закрываем: легаси/импортные формы потока не ломаем.
  if (!stream || typeof stream !== 'object' || Array.isArray(stream)) return false;
  try {
    return Object.keys(stream).length > 0;
  } catch (_e) {
    return false;
  }
}
function needsStream(rec) {
  // KY09-230: бросающие геттеры записи не propagируют.
  if (!rec || typeof rec !== 'object') return false;
  const stream = safeGet(rec, 'stream');
  if (hasStreamShape(stream)) return false;
  const status = safeGet(rec, 'streamStatus');
  if (status === 'failed' || status === 'empty') return false;
  if (safeGet(rec, 'streamPending') === true || status === 'pending' || status === 'unavailable')
    return true;
  // DH0904-DB01 + DH1709-LL09: ready без stream и мусорный статус —
  // противоречивая запись дозаполняется, а не считается готовой навсегда.
  return true;
}
function ownerNameOf(rec, source) {
  // JG02-230: бросающий getter nickname/accountId — нет имени, не throw.
  const owner = safeGet(source, 'ownerName');
  // KY08-230: обрезка не оставляет lone surrogate.
  const cut64 = (v) => {
    const s = v.slice(0, 64);
    return /[\ud800-\udbff]$/.test(s) ? s.slice(0, -1) : s;
  };
  if (typeof owner === 'string' && owner) return cut64(owner);
  const playersRaw = safeGet(rec, 'players');
  const players = safeListZKD(playersRaw, 100); /* DH2306D16-ZKD06 */
  // П25CE-OT06: владелец — только числовой accountId (канон нулей);
  // 'null'/'undefined' и отсутствующий id идентичностью не являются.
  const canonAccountId = (v) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v > 0
      ? String(v)
      : typeof v === 'string' && /^\d+$/.test(v.trim()) && v.trim().replace(/^0+(?=\d)/, '') !== '0'
        ? v.trim().replace(/^0+(?=\d)/, '')
        : null;
  const accountId = canonAccountId(safeGet(rec, 'accountId'));
  const me =
    accountId != null
      ? players.find((p) => p && canonAccountId(safeGet(p, 'accountId')) === accountId)
      : null;
  const name = me ? safeGet(me, 'nickname') || safeGet(me, 'name') : null;
  return typeof name === 'string' && name ? cut64(name) : null;
}
function sanitizeSource(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
  // JG01-230: каждое поле читается ОДИН раз (flip-getter 2-м чтением
  // возвращал число и .slice бросал).
  const str = (v, max) => (typeof v === 'string' && v && v.length <= max ? v : null);
  const p = str(safeGet(source, 'path'), 4096);
  const n = str(safeGet(source, 'name'), 4096);
  const oRaw = safeGet(source, 'ownerName');
  const o =
    typeof oRaw === 'string' && oRaw
      ? oRaw.slice(0, 256)
      : null; /* DH2310D16-ZKG12 сначала обрезка до рабочего капа, не отброс по порогу */
  // П25CE-OT05: обрезка суррогат-безопасная во всех полях (KY08-230).
  const cut = (v, max) => {
    const t = v.slice(0, max);
    return /[\ud800-\udbff]$/.test(t) ? t.slice(0, -1) : t;
  };
  return {
    path: p,
    name: Source.safeReplayBaseName(n), // П28MU28-MU04
    ownerName: o ? cut(o, 64) : null,
  };
}

// Источник хранится только пока stream нужен (приватность/store).
function pruneStreamSources(sources, feed) {
  const src = sources && typeof sources === 'object' && !Array.isArray(sources) ? sources : {};
  const out = {};
  for (const rec of safeListZKD(feed)) {
    /* DH2306D16-ZKD06 */
    const hashZDL = canonHashZDL(safeGet(rec, 'hash')); /* DH1334D16-ZDL03 */
    if (!needsStream(rec) || !hashZDL || out[hashZDL]) continue;
    const clean = sanitizeSource(
      safeGet(src, hashZDL) || safeGet(src, hashZDL.toUpperCase()),
    ); /* DH2306D16-ZKD06 hash читается один раз, легаси-ключ верхнего регистра */
    if (clean.path || clean.name || clean.ownerName) out[hashZDL] = clean;
  }
  return out;
}
const WARNINGS_CAP = 200;
function appendWarnings(rec, warnings) {
  // JG14-230: Set + cap до скана — includes O(n^2) на 20k+20k вешал apply.
  // KY09/KY11-230: геттер warnings под guard; существующие дубли схлопываем.
  const warningsIn = safeGet(rec, 'warnings');
  const curRaw = safeListZKD(warningsIn, WARNINGS_CAP); /* DH2306D16-ZKD06 */
  const seen = new Set();
  const cur = [];
  for (const w of curRaw) {
    if (typeof w === 'string' && w && !seen.has(w)) {
      seen.add(w);
      cur.push(Source.scrubSecretText(w).slice(0, 500)); // П28MU28-MU05
    }
  }
  for (const w of safeListZKD(warnings, WARNINGS_CAP)) {
    /* DH2306D16-ZKD06 */
    if (cur.length >= WARNINGS_CAP) break;
    if (typeof w === 'string' && w && !seen.has(w)) {
      seen.add(w);
      cur.push(Source.scrubSecretText(w).slice(0, 500)); // П28MU28-MU05
    }
  }
  try {
    rec.warnings = cur;
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
}

// Результаты fill -> лента, матч по SHA-256 (arenaId — старые
// задачи без хэша). Заполненная/удалённая запись не трогается.
function applyStreamFill(feed, results) {
  const byHash = new Map();
  const byArena = new Map();
  for (const r of safeListZKD(results, 10000)) {
    /* DH2306D16-ZKD06 */
    if (!r || typeof r !== 'object') continue;
    // JG04-230: дубль результата — первый побеждает, не тихий last-wins.
    const hash = safeGet(r, 'hash');
    const arenaId = safeGet(r, 'arenaId');
    const hashZDL = canonHashZDL(hash); /* DH1334D16-ZDL03 */
    const arenaZDL = canonIdZDL(arenaId); /* DH1334D16-ZDL04 */
    if (hashZDL) {
      if (!byHash.has(hashZDL)) byHash.set(hashZDL, []);
      byHash.get(hashZDL).push(r); /* DH2306D16-ZKD10 кандидаты по аккаунту, не first-wins чужого */
    } else if (arenaZDL) {
      if (!byArena.has(arenaZDL)) byArena.set(arenaZDL, []);
      byArena.get(arenaZDL).push(r); /* DH2306D16-ZKD10 */
    }
  }
  // DH1709-LL08: arena-матч без хэша однозначен, только если запись одна
  // или accountId результата совпадает с записью.
  const arenaNeed = new Map();
  for (const rec of safeListZKD(feed)) {
    /* DH2306D16-ZKD06 */
    if (!needsStream(rec)) continue;
    const a = canonIdZDL(safeGet(rec, 'arenaId')); /* DH1334D16-ZDL04 */
    if (a) arenaNeed.set(a, (arenaNeed.get(a) || 0) + 1);
  }
  let changed = 0;
  let filled = 0;
  let failed = 0;
  let empty = 0;
  let unwritable = 0; // П25CE-OT04: незаписываемые записи честно отдельно
  for (const rec of safeListZKD(feed)) {
    /* DH2306D16-ZKD06 */
    if (!needsStream(rec)) continue;
    const recHash = safeGet(rec, 'hash');
    const recArena = safeGet(rec, 'arenaId');
    const recArenaZDL = canonIdZDL(recArena); /* DH1334D16-ZDL04 */
    const recAccountZKD = canonIdZDL(safeGet(rec, 'accountId'));
    const accountOkZKD = (cand) => {
      const accRaw = safeGet(cand, 'accountId');
      return accRaw == null || (canonIdZDL(accRaw) != null && canonIdZDL(accRaw) === recAccountZKD);
    }; /* DH2306D16-ZKD10 hash-путь сверяет аккаунт, как arena */
    const hashFill = canonHashZDL(recHash)
      ? (byHash.get(canonHashZDL(recHash)) || []).find(accountOkZKD)
      : null; /* DH2306D16-ZKD10 */
    const arenaFill = recArenaZDL
      ? (byArena.get(recArenaZDL) || []).find(
          (cand) =>
            accountOkZKD(cand) &&
            (safeGet(cand, 'accountId') != null || arenaNeed.get(recArenaZDL) === 1),
        )
      : null; /* DH2306D16-ZKD10 */
    const fill = hashFill || arenaFill || null; /* DH2306D16-ZKD10 */
    if (!fill) continue;
    const warningsRaw = safeGet(fill, 'warnings');
    const warnings = safeListZKD(warningsRaw, WARNINGS_CAP).filter(
      /* DH2306D16-ZKD06 */
      (w) => typeof w === 'string' && w,
    );
    // JG03-230 + П28MU28-MU01: stream — только объект после того же
    // гейта, что parseReplay (кап 64К + форма); строка/массив не «ready».
    const cleaned = cleanStreamValue(safeGet(fill, 'stream'));
    const streamValue = cleaned.stream;
    if (cleaned.warning && !warnings.includes(cleaned.warning)) warnings.push(cleaned.warning);
    const statusValue = streamValue ? 'ready' : warnings.length ? 'failed' : 'empty';
    safeSetZKD(rec, {
      stream: streamValue,
      streamPending: false,
      streamStatus: statusValue,
      streamUnavailableReason: null,
      streamUnavailableAt: null,
    }); /* DH2306D16-ZKD06 */
    // П25CE-OT04: незаписываемая запись — не changed/empty, а unwritable.
    if (
      safeGet(rec, 'stream') !== streamValue ||
      safeGet(rec, 'streamPending') !== false ||
      safeGet(rec, 'streamStatus') !== statusValue
    ) {
      unwritable++;
      continue;
    }
    appendWarnings(rec, warnings);
    changed++;
    if (streamValue) filled++;
    else if (warnings.length) failed++;
    else empty++;
  }
  return { changed, filled, failed, empty, unwritable };
}

// Недоступен: pending снят, причина названа, предупреждение одно
// на переход — повторные старты без изменений не спамят (changed=0).
function markStreamUnavailable(feed, marks, nowIso) {
  const byHash = new Map();
  for (const rec of safeListZKD(feed)) {
    /* DH2306D16-ZKD06 */
    const hash = canonHashZDL(safeGet(rec, 'hash')); /* DH1334D16-ZDL03 */
    if (rec && hash) {
      // JG07/JG15-230: дубли hash в ленте помечаются все, не только первый.
      if (!byHash.has(hash)) byHash.set(hash, []);
      byHash.get(hash).push(rec);
    }
  }
  const at = validNowIso(nowIso);
  let changed = 0;
  for (const mark of safeListZKD(marks, 10000)) {
    /* DH2306D16-ZKD06 */
    const hash = safeGet(mark, 'hash');
    const recs = canonHashZDL(hash)
      ? byHash.get(canonHashZDL(hash)) || []
      : []; /* DH1334D16-ZDL03 */
    const reasonRaw = safeGet(mark, 'reason');
    const reason = UNAVAILABLE_REASONS.has(reasonRaw) ? reasonRaw : 'source-unknown';
    for (const rec of recs) {
      if (!needsStream(rec)) continue;
      if (
        safeGet(rec, 'streamStatus') === 'unavailable' &&
        safeGet(rec, 'streamUnavailableReason') === reason
      )
        continue; /* DH2306D16-ZKD06 */
      safeSetZKD(rec, {
        streamPending: false,
        streamStatus: 'unavailable',
        streamUnavailableReason: reason,
        streamUnavailableAt: at,
      }); /* DH2306D16-ZKD06 */
      // П25CE-OT04 классом: незаписываемая запись не changed.
      if (safeGet(rec, 'streamStatus') !== 'unavailable') continue;
      appendWarnings(rec, ['stream-source-unavailable']);
      changed++;
    }
  }
  return { changed };
}
const STREAM_HASH_CACHE_MAX = 5000;
const streamHashCache = new Map(); // path|size|mtimeMs -> sha256, LRU кап выше
function streamHashCacheGet(key) {
  const v = streamHashCache.get(key);
  if (v != null) {
    streamHashCache.delete(key);
    streamHashCache.set(key, v);
  }
  return v;
}
function streamHashCacheSet(key, hash) {
  if (streamHashCache.has(key)) streamHashCache.delete(key);
  streamHashCache.set(key, hash);
  while (streamHashCache.size > STREAM_HASH_CACHE_MAX)
    streamHashCache.delete(streamHashCache.keys().next().value);
}
async function readSourceFile(fsImpl, filePath, knownStat) {
  const st = knownStat || fsImpl.statSync(filePath);
  if (!st.isFile()) return { error: 'source-unreadable' };
  if (st.size > STREAM_SOURCE_MAX_BYTES) return { error: 'source-too-large' };
  // JG08-230: зависшее чтение ограничено дедлайном по размеру файла.
  const raw =
    fsImpl.promises && typeof fsImpl.promises.readFile === 'function'
      ? await withDeadline(
          fsImpl.promises.readFile(filePath),
          deadlineForBytes(st.size),
          'чтение реплея',
        )
      : fsImpl.readFileSync(filePath);
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  // JG06-230: кап по фактическому буферу — файл мог вырасти после stat.
  if (buffer.length > STREAM_SOURCE_MAX_BYTES) return { error: 'source-too-large' };
  return { buffer };
}
const readErrorReason = (e) =>
  e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? 'source-missing' : 'source-unreadable';

// План: кандидаты (карта, имя из архива/карты в папке), затем по
// явному scan — скан папки по SHA-256 (легаси без пути). Каждый
// кандидат сверяется хэшем: заменённый файл stream чужого боя не даст.
async function planPendingRefill(opts) {
  const o = {};
  for (const k of [
    'fs',
    'path',
    'feed',
    'sources',
    'replayDir',
    'archive',
    'isCancelled',
    'scanUnavailable',
    'scan',
    'maxScan',
  ])
    o[k] = safeGet(opts, k); /* DH2306D16-ZKD06 opts одним чтением */
  const fsImpl = o.fs || fs;
  const pathImpl = o.path || path;
  const feed = safeListZKD(o.feed); /* DH2306D16-ZKD06 */
  const sources =
    o.sources && typeof o.sources === 'object' && !Array.isArray(o.sources) ? o.sources : {};
  const replayDir = typeof o.replayDir === 'string' && o.replayDir ? o.replayDir : null;
  const archiveByHash = new Map();
  for (const rec of safeListZKD(o.archive)) {
    /* DH2306D16-ZKD06 */
    const archHashZDL = rec ? canonHashZDL(safeGet(rec, 'hash')) : null;
    if (archHashZDL && !archiveByHash.has(archHashZDL))
      archiveByHash.set(archHashZDL, rec); /* DH1334D16-ZDL03 */
  }
  const jobs = [];
  // DH0949D16-ZAI08: план refill под тем же байтовым бюджетом, что
  // немедленный fill (64 МБ); остаток — deferred следующим проходом.
  const JOB_BYTE_BUDGET = 64 * 1024 * 1024;
  let jobBytes = 0;
  const deferred = [];
  const tryPushJob = (job) => {
    const len = job && job.buffer ? job.buffer.length : 0;
    if (jobs.length && jobBytes + len > JOB_BYTE_BUDGET) return false;
    jobBytes += len;
    jobs.push(job);
    return true;
  };
  const isCancelled = typeof o.isCancelled === 'function' ? o.isCancelled : null;
  let scanCancelled = false;
  const foundSources = {};
  const unresolved = [];
  const triedPaths = new Map(); /* DH2310D16-ZKG05 путь -> известный хэш содержимого */
  const needyAll = feed.filter(needsStream);
  // JG07/JG15-230: дубли hash — один кандидат/один job/один скан-хит;
  // apply/mark потом применят результат ко всем дублям ленты.
  const seenHash = new Set();
  const needy = needyAll.filter((rec) => {
    const hash = canonHashZDL(safeGet(rec, 'hash')); /* DH1334D16-ZDL03 */
    if (!hash) return true;
    if (seenHash.has(hash)) return false;
    seenHash.add(hash);
    return true;
  });
  for (const rec of needy) {
    if (isCancelled && isCancelled()) {
      scanCancelled = true;
      break;
    }
    const recHashZDL = canonHashZDL(safeGet(rec, 'hash')); /* DH1334D16-ZDL03 */
    if (!recHashZDL) {
      unresolved.push({ rec, reason: 'source-unknown' });
      continue;
    }
    const source = sanitizeSource(
      safeGet(sources, recHashZDL) || safeGet(sources, recHashZDL.toUpperCase()),
    ); /* DH2306D16-ZKD06 hash не перечитывается */
    const candidates = [];
    const addCandidate = (p) => {
      if (typeof p === 'string' && p && !candidates.includes(p)) candidates.push(p);
    };
    addCandidate(source.path);
    if (replayDir) {
      const arch = archiveByHash.get(recHashZDL); /* DH1334D16-ZDL03 */
      // Только basename: имя из архива/карты не выходит из папки.
      const archNameZKD = safeGet(arch, 'fileName');
      if (archNameZKD) {
        /* DH2306D16-ZKD06 */
        addCandidate(pathImpl.join(replayDir, pathImpl.basename(String(archNameZKD))));
      }
      if (source.name) addCandidate(pathImpl.join(replayDir, pathImpl.basename(source.name)));
    }
    const reasons = [];
    let job = null;
    for (const candidate of candidates) {
      if (!triedPaths.has(candidate)) triedPaths.set(candidate, null); /* DH2310D16-ZKG05 */
      try {
        const read = await readSourceFile(fsImpl, candidate);
        if (read.error) {
          reasons.push(read.error);
          continue;
        }
        const candHashZKG = Source.contentHash(read.buffer);
        triedPaths.set(
          candidate,
          candHashZKG,
        ); /* DH2310D16-ZKG05 хэш пробованного файла известен скану */
        if (candHashZKG !== recHashZDL) {
          /* DH1334D16-ZDL03 */
          reasons.push('source-changed');
          continue;
        }
        job = {
          arenaId:
            safeGet(rec, 'arenaId') != null ? safeGet(rec, 'arenaId') : null /* DH2306D16-ZKD06 */,
          hash: recHashZDL /* DH1334D16-ZDL03 */,
          buffer: read.buffer,
          players: safeListZKD(safeGet(rec, 'players'), 100) /* DH2306D16-ZKD06 */,
          ownerName: ownerNameOf(rec, source),
        };
        foundSources[recHashZDL] = {
          /* DH1334D16-ZDL03 */
          path: candidate,
          name: pathImpl.basename(candidate),
          ownerName: job.ownerName,
        };
        break;
      } catch (e) {
        reasons.push(readErrorReason(e));
      }
    }
    if (job) {
      if (!tryPushJob(job))
        deferred.push(rec); /* DH0949D16-ZAI08 не unavailable: pending следующим проходом */
    } else {
      const priority = [
        'source-changed',
        'source-too-large',
        'source-unreadable',
        'source-missing',
      ];
      unresolved.push({
        rec,
        reason: priority.find((r) => reasons.includes(r)) || 'source-unknown',
      });
    }
  }
  let scanned = 0;
  const scanEligible = unresolved.filter((u) => {
    const h = canonHashZDL(safeGet(u.rec, 'hash'));
    const pend = safeGet(u.rec, 'streamPending');
    const st = safeGet(u.rec, 'streamStatus');
    return (
      !!h &&
      (pend === true ||
        st === 'pending' ||
        (st == null && pend == null) ||
        o.scanUnavailable === true)
    );
  }); /* DH2306D16-ZKD06 поля одним чтением */
  if (!scanCancelled && o.scan === true && replayDir && scanEligible.length) {
    const wanted = new Map(
      scanEligible.map((u) => [canonHashZDL(safeGet(u.rec, 'hash')), u]),
    ); /* DH2306D16-ZKD06 */
    const names = [];
    try {
      const cap = Math.max(1, Math.min(STREAM_SCAN_MAX_FILES, o.maxScan || STREAM_SCAN_MAX_FILES));
      // DH0949D16-ZAI03: при капе сканируются новейшие по mtime, а не
      // первые по readdir; stat-кандидатов ограничивает бюджет 20000.
      const rawNames = fsImpl.readdirSync(replayDir);
      const replayNames = (Array.isArray(rawNames) ? rawNames : [])
        .filter((n) => typeof n === 'string' && n.toLowerCase().endsWith('.wotbreplay'))
        .slice(0, 20000);
      const statted = [];
      for (const n of replayNames) {
        let mt = 0;
        try {
          const st0 = fsImpl.statSync(pathImpl.join(replayDir, n));
          mt =
            st0 && typeof st0.mtimeMs === 'number' && Number.isFinite(st0.mtimeMs)
              ? st0.mtimeMs
              : st0 && st0.mtime instanceof Date
                ? st0.mtime.getTime()
                : 0;
        } catch (_e0) {
          mt = 0;
        }
        statted.push({ n, mt });
      }
      statted.sort((a, b) => b.mt - a.mt || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
      for (const it of statted.slice(0, cap)) names.push(it.n);
    } catch (e) {
      // JG16-230: секрет из ошибки скана в лог не едет.
      console.error('[replay-stream] скан папки реплеев: ' + scrubErr(e));
    }
    let scanErrors = 0;
    for (const name of names) {
      if (!wanted.size) break;
      if (isCancelled && isCancelled()) {
        scanCancelled = true;
        break;
      }
      const full = pathImpl.join(replayDir, String(name));
      if (triedPaths.has(full) && triedPaths.get(full) != null && !wanted.has(triedPaths.get(full)))
        continue; /* DH2310D16-ZKG05 пробованный для чужого хэша файл не прячется от скана своего боя */
      scanned++;
      try {
        const st = fsImpl.statSync(full);
        if (!st.isFile() || st.size > STREAM_SOURCE_MAX_BYTES) {
          if (scanned % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
          continue;
        }
        const cacheKey =
          full + '|' + st.size + '|' + (st.mtimeMs != null ? st.mtimeMs : st.mtime || '');
        let hash = streamHashCacheGet(cacheKey);
        let buffer = null;
        if (!hash) {
          const read = await readSourceFile(fsImpl, full, st);
          if (read.error) {
            if (scanned % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
            continue;
          }
          buffer = read.buffer;
          hash = Source.contentHash(buffer);
          streamHashCacheSet(cacheKey, hash);
        }
        if (hash && !buffer && !wanted.has(hash)) {
          /* DH2310D16-ZKG06 кэш по size+mtime не единственное основание отказа: перечитываем */
          const reRead = await readSourceFile(fsImpl, full, st);
          if (!reRead.error) {
            buffer = reRead.buffer;
            hash = Source.contentHash(buffer);
            streamHashCacheSet(cacheKey, hash);
          }
        }
        const hit = wanted.get(hash);
        if (hit) {
          if (!buffer) {
            const read = await readSourceFile(fsImpl, full, st);
            if (read.error || Source.contentHash(read.buffer) !== hash) {
              streamHashCache.delete(cacheKey);
              if (scanned % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
              continue;
            }
            buffer = read.buffer;
          }
          const ownerName = ownerNameOf(
            hit.rec,
            sanitizeSource(safeGet(sources, hash) || safeGet(sources, hash.toUpperCase())),
          ); /* DH2306D16-ZKD06 */
          const scanJob = {
            arenaId:
              safeGet(hit.rec, 'arenaId') != null
                ? safeGet(hit.rec, 'arenaId')
                : null /* DH2306D16-ZKD06 */,
            hash,
            buffer,
            players: safeListZKD(safeGet(hit.rec, 'players'), 100) /* DH2306D16-ZKD06 */,
            ownerName,
          };
          foundSources[hash] = { path: full, name: String(name), ownerName };
          wanted.delete(hash);
          unresolved.splice(unresolved.indexOf(hit), 1);
          if (!tryPushJob(scanJob))
            deferred.push(hit.rec); /* DH0949D16-ZAI08 бюджет и в скан-пути */
        }
      } catch (_e) {
        // Исчез во время скана — честный unavailable ниже, не краш
        // и не спам по файлу: одна сводная строка после скана.
        scanErrors++;
      }
      if (scanned % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    if (scanErrors) {
      console.error('[replay-stream] скан папки: не прочитано файлов: ' + scanErrors);
    }
  }
  return {
    jobs,
    deferred: deferred.length,
    foundSources,
    scanned,
    cancelled: scanCancelled,
    needy: needyAll.length,
    unavailable: (scanCancelled ? [] : unresolved).map((u) => ({
      hash: canonHashZDL(safeGet(u.rec, 'hash')) /* DH2306D16-ZKD06 */,
      arenaId:
        safeGet(u.rec, 'arenaId') != null ? safeGet(u.rec, 'arenaId') : null /* DH2306D16-ZKD06 */,
      reason: u.reason,
    })),
  };
}

// Цикл: план -> unavailable -> fill -> apply -> прунинг карты.
// Ошибка fill не хоронит записи: pending/unavailable повторятся
// при следующем старте/импорте, а не помечаются недоступными.
async function refillPendingStreamsOnce(opts) {
  const o = {};
  for (const k of [
    'feed',
    'sources',
    'now',
    'fillStreams',
    'workers',
    'fs',
    'path',
    'replayDir',
    'archive',
    'isCancelled',
    'scanUnavailable',
    'scan',
    'maxScan',
  ])
    o[k] = safeGet(opts, k); /* DH2306D16-ZKD06 */
  const feed = safeListZKD(o.feed); /* DH2306D16-ZKD06 */
  let normalized = 0;
  for (const rec of feed) {
    // П25CE-OT03/OT04: ready — объектный stream + реальная запись.
    const stream = rec ? safeGet(rec, 'stream') : null;
    if (
      hasStreamShape(stream) &&
      (safeGet(rec, 'streamPending') === true || safeGet(rec, 'streamStatus') !== 'ready')
    ) {
      /* DH2306D16-ZKD06 */
      safeSetZKD(rec, {
        streamPending: false,
        streamStatus: 'ready',
        streamUnavailableReason: null,
        streamUnavailableAt: null,
      }); /* DH2306D16-ZKD06 */
      if (safeGet(rec, 'streamPending') === false && safeGet(rec, 'streamStatus') === 'ready')
        normalized++;
    }
  }
  const plan = await planPendingRefill(o);
  // JG11-230: sources санитизируются по hash-ключам до merge — circular
  // extra не доходит до JSON.stringify после уже применённого fill.
  const cleanSources = {};
  const rawSources =
    o.sources && typeof o.sources === 'object' && !Array.isArray(o.sources) ? o.sources : {};
  for (const k of Object.keys(rawSources).slice(0, 10000)) {
    const hashZDL = canonHashZDL(k); /* DH1334D16-ZDL03 ключи карты — канон нижнего регистра */
    if (!hashZDL) continue;
    const clean = sanitizeSource(safeGet(rawSources, k));
    if ((clean.path || clean.name || clean.ownerName) && !cleanSources[hashZDL])
      cleanSources[hashZDL] = clean;
  }
  const sources = Object.assign({}, cleanSources, plan.foundSources);
  const marked = markStreamUnavailable(
    feed,
    plan.unavailable.filter((u) => u.hash),
    o.now,
  );
  // Запись без хэша идентифицировать нельзя: pending не вечный.
  let noHashChanged = 0;
  for (const rec of feed) {
    if (needsStream(rec) && !isHash(safeGet(rec, 'hash'))) {
      /* DH2306D16-ZKD06 */
      safeSetZKD(rec, {
        streamPending: false,
        streamStatus: 'unavailable',
        streamUnavailableReason: 'source-unknown',
        streamUnavailableAt: validNowIso(o.now),
      }); /* DH2306D16-ZKD06 */
      if (safeGet(rec, 'streamStatus') !== 'unavailable')
        continue; /* DH2306D16-ZKD06 незаписываемая не changed */
      appendWarnings(rec, ['stream-source-unavailable']);
      noHashChanged++;
    }
  }
  let applied = { changed: 0, filled: 0, failed: 0, empty: 0 };
  let error = null;
  if (plan.jobs.length) {
    try {
      const fill =
        typeof o.fillStreams === 'function'
          ? o.fillStreams
          : require('./replay-import230.js').fillStreams;
      // JG09-230: зависший fill ограничен дедлайном по объёму jobs.
      const totalBytes = plan.jobs.reduce(
        (sum, j) => sum + (j && j.buffer ? j.buffer.length : 0),
        0,
      );
      const filled = await withDeadline(
        fill(plan.jobs, { workers: o.workers }),
        deadlineForBytes(totalBytes) + Math.max(0, plan.jobs.length - 1) * 250,
        'fill stream',
      );
      applied = applyStreamFill(feed, filled && filled.results);
    } catch (e) {
      // JG12-230: секрет из ошибки fill в результат не едет.
      error = scrubErr(e);
    }
  }
  const pruned = pruneStreamSources(sources, feed);
  let sourcesChanged = true;
  try {
    sourcesChanged = JSON.stringify(pruned) !== JSON.stringify(cleanSources);
  } catch (_e) {
    sourcesChanged = true;
  }
  return {
    ok: !error,
    error,
    needy: plan.needy,
    filled: applied.filled,
    failed: applied.failed,
    empty: applied.empty,
    unavailable: marked.changed + noHashChanged,
    unavailableTotal: plan.unavailable.length,
    cancelled: plan.cancelled === true,
    deferred: plan.deferred || 0,
    scanned: plan.scanned,
    changed: normalized + marked.changed + noHashChanged + applied.changed > 0 || sourcesChanged,
    sources: pruned,
  };
}

// JG10-230: параллельный refill той же ленты — один проход, второй
// вызывающий ждёт тот же результат (fill не двоится).
const refillInFlight = new WeakMap();
async function refillPendingStreamsLoop(opts) {
  // DH0949D16-ZAI08: deferred по байтовому бюджету добирается следующими
  // проходами после освобождения буферов, а не теряется и не unavailable.
  let current = opts;
  let total = null;
  for (let pass = 0; pass < 50; pass++) {
    const res = await refillPendingStreamsOnce(current);
    if (!total) total = { ...res };
    else {
      total.filled += res.filled;
      total.failed += res.failed;
      total.empty += res.empty;
      total.unavailable += res.unavailable;
      total.scanned += res.scanned;
      total.changed = total.changed || res.changed;
      total.sources = res.sources;
      total.deferred = res.deferred;
      total.cancelled = res.cancelled;
      total.ok = res.ok;
      if (res.error) total.error = res.error;
    }
    if (!res.deferred || res.cancelled || res.error) break;
    if (!(res.filled + res.failed + res.empty + res.unavailable > 0)) break;
    current = { ...current, sources: res.sources };
  }
  return total;
}
function refillPendingStreams(opts) {
  const feed = opts && Array.isArray(opts.feed) ? opts.feed : null;
  if (!feed) return refillPendingStreamsLoop(opts);
  const existing = refillInFlight.get(feed);
  if (existing) return existing;
  const promise = refillPendingStreamsLoop(opts).finally(() => {
    if (refillInFlight.get(feed) === promise) refillInFlight.delete(feed);
  });
  refillInFlight.set(feed, promise);
  return promise;
}

module.exports = {
  needsStream,
  hasStreamShape,
  ownerNameOf,
  pruneStreamSources,
  applyStreamFill,
  markStreamUnavailable,
  planPendingRefill,
  refillPendingStreams,
};
