// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// atomic-write-core.js — ядро атомарной записи Blitz Stats (распил порция 22 + headroom ≤560, 2.3.0): вынесено из atomic-write.js дословно — хелперы tmp/mode/буфера/полной записи/fsync
// папки/ проверки fallback-цели и сама sync-fallback запись (fallbackWriteSync), чистка карантина corrupt-*, восстановление/чистка stale tmp. Родитель atomic-write.js (sync/async
// запись) реэкспортирует публичные функции отсюда теми же ссылками (===).

const path = require('node:path');
const crypto = require('node:crypto'); const { bytesWord } = require('./delta-blockmap-core230.js'); // П28OH28

let tmpSeq = 0;

// ПАТОМ230: непредсказуемый суффикс + O_EXCL ('wx') при открытии — пред-подсаженный симлинк по угаданному имени не перезапишет жертву. DH0854-CT06: длинное допустимое имя цели (до 255)
// + суффикс tmp падало ENAMETOOLONG. При длинном basename tmp — короткое имя в той же папке с хэшем basename: listTmpSync/recover узнают его по хэшу, паттерн чистки
// (.tmp-<pid>-<seq>-<hex>) сохранён.
function hashedTmpPrefixFor(filePath) {
  const base = path.basename(String(filePath || ''));
  return '.blitz-' + crypto.createHash('sha256').update(base).digest('hex').slice(0, 16);
}
// DH1534-JF06: короткий tmp и при длинном СУММАРНОМ пути: цель 257 символов с коротким именем + суффикс 29 уходила за предел 260. Короткое имя: хэш полного пути (цели не путаются) +
// seq + random; коллизия ловится O_EXCL-retry вызывающего. Префикс узнают listTmpSync/pruneStaleTmpSync через shortTmpPrefixFor.
function shortTmpPrefixFor(filePath) {
  return (
    '.b' +
    crypto
      .createHash('sha256')
      .update(String(filePath || ''))
      .digest('hex')
      .slice(0, 6)
  );
}
// П31ZLW-ZLW13: каталог настолько длинный, что даже mini-tmp длиннее
// 259 — имя ужимается до 8 символов ('.b'+хэш цели), а если и оно не
// влезает в каталог, tmp поднимается к ближайшему предку, где влезает
// (rename внутри одного тома). Повторный вызов для той же цели
// (EEXIST-retry писателя) даёт вариант с seq в тех же 8 символах.
const ultraTmpCallsZLW = new Map();
function ultraShortTmpForZLW(filePath, dir) {
  const hash = shortTmpPrefixFor(filePath).slice(2); // 6 hex
  const seen = ultraTmpCallsZLW.get(String(filePath)) || 0;
  if (ultraTmpCallsZLW.size > 512) ultraTmpCallsZLW.clear();
  ultraTmpCallsZLW.set(String(filePath), seen + 1);
  const name =
    seen === 0
      ? '.b' + hash
      : '.b' + hash.slice(0, 4) + (tmpSeq % 1296).toString(36).padStart(2, '0');
  let cur = dir;
  for (;;) {
    const candidate = path.join(cur, name);
    if (candidate.length <= 259) return candidate;
    const parent = path.dirname(cur);
    if (parent === cur) return candidate;
    cur = parent;
  }
}
function tmpPathFor(filePath) {
  tmpSeq += 1;
  const suffix = '.tmp-' + process.pid + '-' + tmpSeq + '-' + crypto.randomBytes(8).toString('hex');
  const base = path.basename(String(filePath || ''));
  const longBaseZGZ = Buffer.byteLength(base, 'utf8') > 200;
  if (longBaseZGZ || String(filePath || '').length + suffix.length > 255) {
    // DH1859D16-ZGZ02: суммарная длина проверяется во всех ветках —
    // длинный каталог + длинное имя тоже уходит в короткий tmp.
    // Все формы узнаёт listTmpSync (хэш/short/mini/ultra по хэшу цели).
    const dirZGZ = path.dirname(String(filePath));
    const shortSuffix = '.tmp-' + tmpSeq + '-' + crypto.randomBytes(3).toString('hex');
    const shortTmp = path.join(dirZGZ, shortTmpPrefixFor(filePath) + shortSuffix);
    const mini = path.join(dirZGZ, '.tmp-' + tmpSeq + '-' + shortTmpPrefixFor(filePath).slice(2));
    const candidatesZGZ = longBaseZGZ
      ? [path.join(dirZGZ, hashedTmpPrefixFor(filePath) + suffix), shortTmp, mini]
      : [shortTmp, mini];
    return (
      candidatesZGZ.find((c) => c.length <= 259) || ultraShortTmpForZLW(filePath, dirZGZ)
    );
  }
  return filePath + suffix;
}

// ПDH0144D16-TD06: экспорт по симлинку пишет по разрешённой цели, ссылка
// сохраняется; dangling-ссылка создаёт файл по её цели. Цепочки — до 10.
function resolveSymlinkTargetSync(fsImpl, filePath) {
  let cur = String(filePath);
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    let st = null;
    try { st = fsImpl && fsImpl.lstatSync ? fsImpl.lstatSync(cur) : null; } catch (_e) { return cur; }
    if (!st || !st.isSymbolicLink() || typeof fsImpl.readlinkSync !== 'function') return cur;
    // Петля симлинков — честный отказ: раньше после 10 шагов rename
    // молча заменял ссылку обычным файлом и заявлял успех.
    if (seen.has(cur)) {
      const e = new Error('atomic-write: петля символических ссылок: ' + filePath);
      e.code = 'ELOOP';
      throw e;
    }
    seen.add(cur);
    let link = null;
    try { link = fsImpl.readlinkSync(cur); } catch (_e) { return cur; }
    if (!link) return cur;
    cur = path.resolve(path.dirname(cur), String(link));
  }
  const e = new Error('atomic-write: слишком длинная цепочка символических ссылок: ' + filePath);
  e.code = 'ELOOP';
  throw e;
}
async function resolveSymlinkTargetAsync(fsPromises, filePath) {
  let cur = String(filePath);
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    let st = null;
    try { st = fsPromises && fsPromises.lstat ? await fsPromises.lstat(cur) : null; } catch (_e) { return cur; }
    if (!st || !st.isSymbolicLink() || typeof fsPromises.readlink !== 'function') return cur;
    if (seen.has(cur)) {
      const e = new Error('atomic-write: петля символических ссылок: ' + filePath);
      e.code = 'ELOOP';
      throw e;
    }
    seen.add(cur);
    let link = null;
    try { link = await fsPromises.readlink(cur); } catch (_e) { return cur; }
    if (!link) return cur;
    cur = path.resolve(path.dirname(cur), String(link));
  }
  const e = new Error('atomic-write: слишком длинная цепочка символических ссылок: ' + filePath);
  e.code = 'ELOOP';
  throw e;
}
function modeOf(opts) {
  const m = opts && opts.mode;
  if (m == null) return 0o600;
  if (!Number.isInteger(m) || m < 0 || m > 0o777) {
    const e = new TypeError('atomic-write: mode должен быть целым 0..0o777');
    e.code = 'bad-mode';
    throw e;
  }
  return m & 0o700; // CS02: без group/other бит
}
function sanitizeRetries(value) {
  if (value == null) return 3;
  if (!Number.isFinite(value)) return 3;
  return Math.min(10, Math.max(0, Math.floor(value)));
}

function isRetryableRenameError(e) {
  return !!e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES');
}

function toBuffer(data) {
  // ПАТОМ230: null/undefined/число/объект — честная ошибка, а не текст "null"/"[object Object]" в store-файле.
  if (data == null) {
    const e = new TypeError('atomic-write: data обязательна');
    e.code = 'bad-data';
    throw e;
  }
  // GF18-230: снимок буфера — мутация после вызова запись не меняет.
  if (Buffer.isBuffer(data)) return Buffer.from(data);
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  throw new TypeError('atomic-write: data должна быть string|Buffer');
}

// Полная синхронная запись буфера: writeSync может записать часть (короткая запись — норма для pipe/диска под давлением), поэтому дописываем остаток, пока не уйдут все байты.
// Ноль/мусор в ответе — честная ошибка, а не тихий обрезанный файл.
function writeAllSync(fsImpl, fd, buf) {
  let offset = 0;
  while (offset < buf.length) {
    const written = fsImpl.writeSync(fd, buf.subarray(offset));
    // ПLV6-230: дробный/строковый written — мусор, честная ошибка.
    if (!Number.isInteger(written) || written <= 0 || written > buf.length - offset) {
      const e = new Error(
        'atomic-write: writeSync записал ' +
          (typeof written === 'number' ? written : typeof written) +
          (typeof written === 'number' ? ' ' + bytesWord(written) : ' байт') + ' из ' + // П28OH28
          (buf.length - offset),
      );
      e.code = 'EIO';
      throw e;
    }
    offset += written;
  }
  return offset;
}

// То же для FileHandle: handle.write тоже вправе записать часть.
async function writeAllAsync(handle, buf) {
  let offset = 0;
  while (offset < buf.length) {
    const r = await handle.write(buf.subarray(offset));
    const written = r && typeof r.bytesWritten === 'number' ? r.bytesWritten : 0;
    // ПLV6-230: та же целочисленная проверка, что в writeAllSync.
    if (!Number.isInteger(written) || written <= 0 || written > buf.length - offset) {
      const e = new Error(
        'atomic-write: write записал ' + written + ' ' + bytesWord(written) + ' из ' + (buf.length - offset), // П28OH28
      );
      e.code = 'EIO';
      throw e;
    }
    offset += written;
  }
  return offset;
}

function fsyncDirSync(fsImpl, filePath) {
  if (process.platform === 'win32') return;
  let fd = null;
  try {
    fd = fsImpl.openSync(path.dirname(filePath), 'r');
    fsImpl.fsyncSync(fd);
  } catch (_e) {
    // Best-effort: не все ФС/платформы позволяют fsync папки.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  } finally {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (_e) {
        // Закрытие папки после best-effort fsync — ошибка не важна.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
}

// ПAP-230: fallback не пишет через симлинк-цель (жертва по ссылке не перезаписывается); существующий обычный файл — можно, отсутствующий создастся с mode вызывающего, а не 0644 по
// умолчанию.
function assertFallbackTargetSync(fsImpl, filePath) {
  let st = null;
  try {
    st = fsImpl.lstatSync ? fsImpl.lstatSync(filePath) : null;
  } catch (_e) {
    // FQ02-230: только ENOENT — «цели нет»; EACCES и пр. не прячут возможный симлинк за fallback-записью.
    if (_e && _e.code === 'ENOENT') st = null;
    else throw _e;
  }
  if (st?.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой файл — симлинк, прямая запись запрещена');
    e.code = 'ELOOP';
    throw e;
  }
  // FQ01-230: FIFO/каталог/сокет — прямая запись заблокировала бы main.
  if (st && !st.isFile()) {
    const e = new Error('atomic-write: целевой путь — не обычный файл, прямая запись запрещена');
    e.code = 'EINVAL';
    throw e;
  }
  // EK13-230: hardlink — прямая запись trunc'нула бы общий inode и чужой файл; ссылку на цель убираем, writeFile создаст новый inode.
  if (st?.isFile() && st.nlink > 1) {
    fsImpl.unlinkSync(filePath);
    return null; // EK13/FQ03: цели больше нет, chmod до записи не нужен
  }
  return st;
}
async function assertFallbackTargetAsync(fsPromises, filePath) {
  let st = null;
  try {
    st = fsPromises.lstat ? await fsPromises.lstat(filePath) : null;
  } catch (_e) {
    if (_e && _e.code === 'ENOENT')
      st = null; // FQ02-230
    else throw _e;
  }
  if (st?.isSymbolicLink()) {
    const e = new Error('atomic-write: целевой файл — симлинк, прямая запись запрещена');
    e.code = 'ELOOP';
    throw e;
  }
  if (st && !st.isFile()) {
    // FQ01-230
    const e = new Error('atomic-write: целевой путь — не обычный файл, прямая запись запрещена');
    e.code = 'EINVAL';
    throw e;
  }
  // EK13-230: как в sync — hardlink убираем перед прямой записью.
  if (st?.isFile() && st.nlink > 1 && typeof fsPromises.unlink === 'function') {
    await fsPromises.unlink(filePath);
    return null;
  }
  return st;
}
function fallbackWriteSync(fsImpl, filePath, buf, o, fallbackSt) {
  // IB11-230: fallback пишет через fd, а не writeFileSync по пути: подмена цели на симлинк после assert не уводит запись в жертву. Существующий файл — O_RDWR|O_NOFOLLOW + сверка inode
  // с assert; отсутствующий — O_CREAT|O_EXCL (подсаженный симлинк даст EEXIST).
  let fsyncError = null;
  const C = fsImpl.constants || {};
  if (
    typeof fsImpl.openSync === 'function' &&
    typeof fsImpl.fstatSync === 'function' &&
    typeof fsImpl.ftruncateSync === 'function' &&
    C.O_RDWR != null
  ) {
    const nofollow = C.O_NOFOLLOW || 0;
    let targetFd = null;
    try {
      targetFd = fallbackSt
        ? fsImpl.openSync(filePath, C.O_RDWR | nofollow)
        : fsImpl.openSync(filePath, C.O_WRONLY | C.O_CREAT | C.O_EXCL | nofollow, modeOf(o));
      const fst = fsImpl.fstatSync(targetFd);
      if (
        !fst.isFile() ||
        fst.nlink > 1 ||
        (fallbackSt && fallbackSt.ino && fst.ino !== fallbackSt.ino)
      ) {
        const e = new Error('atomic-write: цель подменена после проверки, запись запрещена');
        e.code = 'ELOOP';
        throw e;
      }
      // FQ03-230: chmod до truncate — провал не трогает старые данные.
      if (typeof fsImpl.fchmodSync === 'function') fsImpl.fchmodSync(targetFd, modeOf(o));
      fsImpl.ftruncateSync(targetFd, 0);
      writeAllSync(fsImpl, targetFd, buf);
      try {
        fsImpl.fsyncSync(targetFd);
      } catch (_e) {
        // GF01-230: fsync-провал — только долговечность, флаг в ответе.
        fsyncError = _e;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    } finally {
      if (targetFd != null) {
        try {
          fsImpl.closeSync(targetFd);
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    }
  } else {
    fsImpl.writeFileSync(filePath, buf, { mode: modeOf(o) });
    if (typeof fsImpl.chmodSync === 'function') {
      try {
        fsImpl.chmodSync(filePath, modeOf(o));
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
  return fsyncError;
}
function unlinkQuietSync(fsImpl, p) {
  try {
    fsImpl.unlinkSync(p);
    return true;
  } catch (_e) {
    // Файла уже нет или он занят — следующая стартовая чистка доберёт.
    return false;
  }
}

// Best-effort fsync папки, асинхронный паритет fsyncDirSync.
async function fsyncDirAsync(fsPromises, filePath) {
  if (process.platform === 'win32') return;
  if (!fsPromises || typeof fsPromises.open !== 'function') return; // П31ZLW-ZLW14 инжект без open
  let handle = null;
  try {
    handle = await fsPromises.open(path.dirname(filePath), 'r');
    await handle.sync();
  } catch (_e) {
    // Best-effort: не все ФС/платформы позволяют fsync папки.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch (_e) {
        // Закрытие папки после best-effort fsync — ошибка не важна.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
  }
}

// Чистка карантина битых store: <file>.corrupt-<дата> раньше копились навсегда (до 8 МБ каждый). Оставляем последние `keep` и не старше maxAgeMs; остальное удаляем. keep=0 — удалить
// все (честная семантика). Best-effort, возвращает число удалённых.
function pruneQuarantineSync(fsImpl, filePath, opts) {
  if (typeof filePath !== 'string' || !filePath) return 0; // IB13-230
  const o = snapshotCleanupOptsZLW(opts, ['keep', 'maxTotalBytes', 'maxAgeMs', 'now']);
  if (!o) return 0; // П31ZLW бросающий геттер — чистка не идёт вслепую
  // ПАТОМ230: keep=NaN раньше сносил весь карантин включая свежий.
  const keep = Number.isFinite(o.keep) ? Math.max(0, Math.floor(o.keep)) : 3;
  // DH2034-E6: байтовый бюджет карантина (по умолчанию 32 МБ суммарно): 3 свежих corrupt по 64 МБ не живут месяц только по счёту файлов.
  const maxTotalBytes =
    Number.isFinite(o.maxTotalBytes) && o.maxTotalBytes >= 0 ? o.maxTotalBytes : 32 * 1024 * 1024;
  const maxAgeMs =
    Number.isFinite(o.maxAgeMs) && o.maxAgeMs >= 0 ? o.maxAgeMs : 30 * 24 * 60 * 60 * 1000;
  // FQ07-230: now=0 — мусорный zegar, не эпоха: берём реальное время.
  const now = saneNowZLW(o.now); // П31ZLW-ZLW11 и верхний skew-страж
  const dir = path.dirname(filePath);
  const prefix = path.basename(filePath) + '.corrupt-';
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (_e) {
    return 0;
  }
  const entries = [];
  // JO04-230: кап скана каталога — патологические 40000 corrupt-* не вешают старт; чистка ограничена порцией за вызов.
  let scanned = 0;
  let scannedTotal = 0;
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    // LB03: кап 2000 считает только обычные файлы: 2001 симлинк перед настоящим старым corrupt не блокирует его чистку навсегда. Общий предохранитель от патологического каталога —
    // 50000 lstat.
    scannedTotal += 1;
    if (scannedTotal > 50000) break;
    const full = path.join(dir, name);
    let mtime = 0;
    try {
      // ПAP-230: каталог/симлинк .corrupt-* не занимает слот keep — карантин хранит файлы, остальное не считаем и не удаляем.
      const st = fsImpl.lstatSync ? fsImpl.lstatSync(full) : fsImpl.statSync(full);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      mtime = st.mtimeMs;
      var entrySize = st.size;
    } catch (_e) {
      continue;
    }
    scanned += 1;
    if (scanned > 2000) break;
    entries.push({ full, mtime, size: entrySize || 0 });
  }
  // CS04: mtime z przyszlosci nie zajmuje slotu keep.
  entries.sort(
    (a, b) => (b.mtime <= now ? b.mtime : 0) - (a.mtime <= now ? a.mtime : 0) || b.mtime - a.mtime,
  );
  // FQ07-230: mtime с дробной частью на <1 с впереди now — гранулярность ФС.
  const sane = entries.filter((e) => e.mtime <= now + 1000);
  // JO04-230: ранг через Map, не sane.indexOf в цикле (O(n^2) на 30k).
  const saneRank = new Map(sane.map((e, i) => [e, i]));
  let removed = 0;
  // DH2034-E6: сначала бюджет: новейшие в пределах keep и бюджета живут, сверх бюджета удаляются даже свежие (старейшие из удержанных — первыми за борт: идём от новейшего к старому и
  // копим размер).
  let keptBytes = 0;
  const overBudget = new Set();
  const byNewest = sane.slice().sort((a, b) => (saneRank.get(a) ?? 0) - (saneRank.get(b) ?? 0));
  byNewest.forEach((entry, i) => {
    if (i >= keep || Math.max(0, now - entry.mtime) > maxAgeMs) return;
    keptBytes += entry.size || 0;
    if (keptBytes > maxTotalBytes) overBudget.add(entry);
  });
  entries.forEach((entry) => {
    const i = saneRank.has(entry) ? saneRank.get(entry) : -1;
    if (i >= 0 && i < keep && Math.max(0, now - entry.mtime) <= maxAgeMs && !overBudget.has(entry))
      return;
    if (unlinkQuietSync(fsImpl, entry.full)) removed += 1;
  });
  return removed;
}

// Наш tmp-паттерн: <что угодно>.tmp-<pid>-<seq>. Чужие файлы вида notes.tmp-backup или x.tmp-abc-def под него не попадают.
const TMP_NAME_RE = /(?:\.tmp-\d+-(?:\d+(?:-[0-9a-f]{8,})?|[0-9a-f]{6})|^\.b[0-9a-f]{4}[0-9a-z]{2})$/; // П26DJ-RZ01 короткий tmp; П31ZLW-ZLW13 ultra-имя .b<хэш>

function listTmpSync(fsImpl, filePath, onlyOwn) {
  if (typeof filePath !== 'string' || !filePath) return []; // IB13-230
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (_e) {
    return [];
  }
  const out = [];
  // ПPERF230: кап скана как у карантина JO04 — патологический каталог не вешает старт; остаток доберёт следующий вызов/старт.
  let scannedTotal = 0;
  for (const name of names) {
    scannedTotal += 1;
    if (scannedTotal > 50000 || out.length >= 2000) break;
    if (!TMP_NAME_RE.test(name)) continue;
    if (
      onlyOwn &&
      !name.startsWith(base + '.tmp-') &&
      !name.startsWith(hashedTmpPrefixFor(filePath) + '.tmp-') &&
      !name.startsWith(shortTmpPrefixFor(filePath) + '.tmp-') &&
      !new RegExp('^\\.tmp-\\d+-' + shortTmpPrefixFor(filePath).slice(2) + '$').test(name) && // ПDH0144D16-TD07 только свой mini-tmp по хэшу цели, чужой .tmp-* не трогаем
      name !== shortTmpPrefixFor(filePath) && // П31ZLW-ZLW13 ultra-имя по хэшу цели
      !new RegExp('^' + shortTmpPrefixFor(filePath).slice(0, 6) + '[0-9a-z]{2}$').test(name)
    )
      continue;
    out.push(path.join(dir, name));
  }
  return out;
}

// Восстановление из tmp при старте (ПАТ №2): если целевой файл потерян или бит (isValidContent(utf8) === false), а рядом лежит целый tmp от прерванного fallback/kill — самый свежий
// валидный tmp становится целевым файлом. Целый целевой файл никогда не перезатирается. Возвращает true, если восстановление произошло. Никогда не бросает.
function recoverStaleTmpSync(fsImpl, filePath, isValidContent) {
  try { filePath = resolveSymlinkTargetSync(fsImpl, filePath); } catch (_e) { return false; } // ПDH0144D16-TD06 петля ссылок — восстановление невозможно, контракт «никогда не бросает» цел
  try {
    const validRaw = typeof isValidContent === 'function' ? isValidContent : () => true;
    // ПAP-230: бросающий валидатор на одном кандидате не отменяет восстановление из остальных — такой кандидат просто не валиден.
    const valid = (s) => {
      try {
        return !!validRaw(s);
      } catch (_e) {
        return false;
      }
    };
    let targetMtimeMs = null;
    let targetTooBig = false;
    try {
      // IB09-230: FIFO/не-файл цель не читаем — readFileSync зависнет.
      const lst = fsImpl.lstatSync ? fsImpl.lstatSync(filePath) : null;
      if (lst && !lst.isFile() && !lst.isSymbolicLink()) return false;
      const st = fsImpl.statSync(filePath);
      if (!st.isFile()) return false;
      targetMtimeMs = st.mtimeMs;
      targetTooBig = st.size > 64 * 1024 * 1024; // ПPERF230: как кап store в main
    } catch (_e) {
      targetMtimeMs = null;
    }
    let targetValid = false;
    let targetContent = null;
    try {
      if (targetTooBig) throw new Error('target too large');
      const current = fsImpl.readFileSync(filePath, 'utf8');
      targetContent = current;
      targetValid = valid(current);
    } catch (_e) {
      // Целевого файла нет или он нечитаем — пробуем tmp ниже.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    const candidates = listTmpSync(fsImpl, filePath, true)
      .map((full) => {
        let mtimeMs = 0;
        try {
          mtimeMs = fsImpl.statSync(full).mtimeMs;
        } catch (_e) {
          // Без mtime кандидат уйдёт в конец очереди.
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        return { full, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const cand of candidates) {
      // ПАТОМ230: симлинк-кандидат не устанавливаем как целевой файл.
      try {
        const lst = fsImpl.lstatSync ? fsImpl.lstatSync(cand.full) : null;
        // GF03-230: hardlink-кандидат — чужой inode, не устанавливаем.
        if (
          lst &&
          (lst.isSymbolicLink() || !lst.isFile() || lst.nlink > 1 || lst.size > 64 * 1024 * 1024)
        )
          continue; // ПPERF230
      } catch (_e) {
        continue;
      }
      // FQ05-230: tmp из будущего (skew/подброшен) не устанавливаем.
      if (cand.mtimeMs > Date.now() + 5 * 60 * 1000) continue;
      // ПAP-230: tmp намного старше целевого файла — остаток давней сессии, а не прерванной записи: его установка откатила бы данные. Tmp прерванного fallback лежит рядом по времени с
      // порчей цели (краш-окно), поэтому окно — сутки, не секунды.
      if (targetMtimeMs != null && cand.mtimeMs < targetMtimeMs - 24 * 60 * 60 * 1000) continue;
      // ПBN5b: целый target не перезатираем tmp той же записи, но tmp заметно новее target — прерванная ПОЗДНЯЯ запись (fallback не дошёл до цели): её данные новее и не должны
      // теряться.
      if (targetValid && (targetMtimeMs == null || cand.mtimeMs <= targetMtimeMs + 5000)) continue;
      let candIno = null;
      try {
        const lst2 = fsImpl.lstatSync ? fsImpl.lstatSync(cand.full) : null;
        if (lst2 && (lst2.isSymbolicLink() || !lst2.isFile() || lst2.nlink > 1)) continue;
        candIno = lst2 && lst2.ino != null ? lst2.ino : null;
      } catch (_e) {
        continue;
      }
      let content;
      try {
        content = fsImpl.readFileSync(cand.full, 'utf8');
      } catch (_e) {
        continue;
      }
      if (!valid(content)) continue;
      // П24BB-MF05: целый target-объект не откатываем tmp-объектом без единого общего ключа схемы ({foo:1} поверх store): поздняя запись того же файла ключи разделяет, мусор — нет.
      // Защита в самом recover, а не только в валидаторе вызывающего.
      if (targetValid && targetContent != null) {
        try {
          const tObj = JSON.parse(targetContent);
          const cObj = JSON.parse(content);
          const plainObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
          if (
            plainObj(tObj) &&
            plainObj(cObj) &&
            Object.keys(tObj).length > 0 &&
            !Object.keys(cObj).some((k) => Object.hasOwn(tObj, k))
          )
            continue;
          // QQ02: целый target с большей/равной ревизией storeRev tmp не
          // откатывает, даже если mtime tmp новее (сдвиг часов, копия с
          // прежним mtime): ревизия прямо доказывает, что tmp старше.
          const revQQ = (o) =>
            plainObj(o) && Number.isSafeInteger(o.storeRev) && o.storeRev > 0 ? o.storeRev : 0;
          // DH2226D16-ZJQ01: tmp без ревизии (0/нет поля) поколением
          // текущего писателя не является и целый target с доказанной
          // ревизией не откатывает только по свежему mtime.
          if (revQQ(tObj) > 0 && revQQ(cObj) <= revQQ(tObj)) continue;
        } catch (_e) {
          // не JSON-объекты — прежнее поведение по валидатору
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      // JO03-230: валидатор (или чужой процесс) мог подменить кандидат на симлинк ПОСЛЕ lstat/чтения — перед rename перепроверяем тип и inode, симлинк как целевой файл не
      // устанавливаем.
      let candModeZLW = null;
      try {
        const lst3 = fsImpl.lstatSync ? fsImpl.lstatSync(cand.full) : null;
        if (
          lst3 &&
          (lst3.isSymbolicLink() ||
            !lst3.isFile() ||
            lst3.nlink > 1 ||
            (candIno != null && lst3.ino !== candIno))
        )
          continue;
        candModeZLW = lst3 && Number.isInteger(lst3.mode) ? lst3.mode & 0o777 : null;
      } catch (_e) {
        continue;
      }
      // П31ZLW-ZLW05: кандидат с широким режимом (0666) не становится
      // store-файлом как есть: group/other биты ужимаются до rename,
      // ужать не удалось — кандидат не устанавливаем (fail-closed).
      if (candModeZLW != null && (candModeZLW & 0o077) !== 0) {
        try {
          if (typeof fsImpl.chmodSync !== 'function') continue;
          fsImpl.chmodSync(cand.full, candModeZLW & 0o700);
        } catch (_e) {
          continue;
        }
      }
      try {
        fsImpl.renameSync(cand.full, filePath);
        return true;
      } catch (_e) {
        // Rename не прошёл — tmp остаётся, чистка его не тронет раньше следующего старта; вызывающий продолжит с тем, что есть.
        return false;
      }
    }
    return false;
  } catch (_e) {
    return false;
  }
}

// Чистка временных файлов атомарной записи, оставшихся после kill посреди записи. По умолчанию — ВСЕ наши tmp в папке целевого файла (ПАТ №4: раньше чистился только store.json*, а tmp
// очереди диагностики и других писателей в userData копились навсегда). opts.onlyOwn=true — только tmp самого filePath (для экспорта лицензии в папку пользователя: чужие файлы там не
// трогаем). Вызывать при старте под single-instance lock — живых писателей нет.
function pruneStaleTmpSync(fsImpl, filePath, opts) {
  if (typeof filePath !== 'string' || !filePath) return 0; // IB13-230
  const oZLW = snapshotCleanupOptsZLW(opts, ['onlyOwn', 'now', 'maxNewerAgeMs']);
  if (!oZLW) return 0; // П31ZLW бросающий геттер — чистка не идёт вслепую
  const onlyOwn = !!oZLW.onlyOwn;
  // DH0854-CT05: tmp новее цели храним только в окне краша (сутки): recover при старте идёт ДО prune и валидный tmp устанавливает, а невалидный/древний не живёт вечно из-за mtime новее
  // цели.
  const nowMs = saneNowZLW(oZLW.now); // П31ZLW-ZLW11 верхний skew-страж
  const maxNewerAgeMs =
    Number.isFinite(oZLW.maxNewerAgeMs) && oZLW.maxNewerAgeMs >= 0
      ? oZLW.maxNewerAgeMs
      : 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const full of listTmpSync(fsImpl, filePath, onlyOwn)) {
    // ПBN5b: tmp заметно новее своего target — прерванная поздняя запись; чистка её не сносит (recoverStaleTmpSync применит).
    try {
      // DH0854-CT06: хэш-tmp длинного имени — цель по имени не выводится, храним только в окне краша, древний убираем.
      if (/^(\.blitz-[0-9a-f]{16}|\.b[0-9a-f]{6})\.tmp-/.test(path.basename(full)) || /^\.tmp-\d+-[0-9a-f]{6}$/.test(path.basename(full)) || /^\.b[0-9a-f]{4}[0-9a-z]{2}$/.test(path.basename(full))) { // ПDH0144D16-TD07 mini-tmp как хэш-форма; П31ZLW-ZLW13 ultra-имя
        // DH1534-JF06
        const hashedMtime = fsImpl.statSync(full).mtimeMs;
        if (hashedMtime <= nowMs + 5 * 60 * 1000 && nowMs - hashedMtime <= maxNewerAgeMs) continue;
        if (unlinkQuietSync(fsImpl, full)) removed += 1;
        continue;
      }
      const target = full.replace(/\.tmp-\d+-\d+(?:-[0-9a-f]{8,})?$/, '');
      // GF04-230: цель-каталог/FIFO: recover tmp не установит — чистим.
      const tl = fsImpl.lstatSync ? fsImpl.lstatSync(target) : null;
      if (tl && !tl.isFile() && !tl.isSymbolicLink()) {
        if (unlinkQuietSync(fsImpl, full)) removed += 1;
        continue;
      }
      const tmpMtime = fsImpl.statSync(full).mtimeMs;
      const targetMtime = fsImpl.statSync(target).mtimeMs;
      // FQ06-230: будущий tmp recover не применит — prune его убирает, а не хранит вечно как «новее цели».
      if (tmpMtime > nowMs + 5 * 60 * 1000) {
        if (unlinkQuietSync(fsImpl, full)) removed += 1;
        continue;
      }
      if (tmpMtime > targetMtime + 5000 && nowMs - tmpMtime <= maxNewerAgeMs) continue;
    } catch (_e) {
      /* target нет — tmp мусор, чистим как раньше */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
    if (unlinkQuietSync(fsImpl, full)) removed += 1;
  }
  return removed;
}

function snapshotOpts(opts) {
  // JO01/JO02-230: каждое поле opts читается ОДИН раз. Flip-getter раньше проходил проверку mode=0o600/seqGuard=function, а запись шла с mode=0 / без guard.
  // П31ZLW-ZLW04: бросающий геттер — не «поля нет»: seqGuard молча
  // отключался, mode молча становился дефолтом. Ошибка геттера
  // помечается __getterError, писатель обязан отказать fail-closed.
  const src = opts && (typeof opts === 'object' || typeof opts === 'function') ? opts : {};
  let getterError = null;
  const get = (k) => {
    try {
      return src[k];
    } catch (e) {
      if (!getterError) getterError = k;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return undefined;
    }
  };
  const out = {
    retries: get('retries'),
    mode: get('mode'),
    onFallback: get('onFallback'),
    seqGuard: get('seqGuard'),
    retryDelayMs: get('retryDelayMs'),
  };
  const carried = get('__getterError'); // снимок снимка флаг не теряет
  if (getterError || carried) out.__getterError = getterError || carried;
  return out;
}
// П31ZLW: поля opts чистки читаются один раз; бросающий геттер —
// null (вызывающий отказывается от разрушительной чистки целиком).
function snapshotCleanupOptsZLW(opts, keys) {
  const src = opts && (typeof opts === 'object' || typeof opts === 'function') ? opts : {};
  const out = {};
  for (const k of keys) {
    try {
      out[k] = src[k];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
  }
  return out;
}
// П31ZLW-ZLW11: now далеко впереди реальных часов — skew, а не
// «прошли годы» (как GF06/LB13 у дампов, порог 1 день): опорное
// время — реальные часы, свежее по будущему now не сносится.
function saneNowZLW(value) {
  const real = Date.now();
  return Number.isFinite(value) && value > 0 && value <= real + 864e5 ? value : real;
}

module.exports = {
  resolveSymlinkTargetSync, // ПDH0144D16-TD06
  resolveSymlinkTargetAsync,
  snapshotOpts,
  tmpPathFor,
  modeOf,
  sanitizeRetries,
  isRetryableRenameError,
  toBuffer,
  writeAllSync,
  writeAllAsync,
  fsyncDirSync,
  fsyncDirAsync,
  assertFallbackTargetSync,
  assertFallbackTargetAsync,
  fallbackWriteSync,
  unlinkQuietSync,
  pruneQuarantineSync,
  pruneStaleTmpSync,
  recoverStaleTmpSync,
};
