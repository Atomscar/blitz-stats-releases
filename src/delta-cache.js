// delta-cache.js — П9 2.2.8: распил delta-update.js без изменения поведения:
// кэш установщика для следующей дельты + sha512 файла.
// ПДКЭШ230 (2.3.0): модуль — граница доверия. storeCache проверяет
// размер/sha512/blockmap сам, а не верит вызывающему; cacheFilesPresent
// не рапортует «кэш есть» при битом содержимом того же размера, иначе
// populateDeltaCache делает ранний return и кэш не самолечится никогда.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  CACHE_META_NAME,
  MAX_BLOCKMAP_BYTES,
  coerceSize,
  deltaError,
  parseBlockMap,
} = require('./delta-blockmap.js');

const MAX_META_BYTES = 64 * 1024;

function sha512File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
  });
}

// Синхронный sha512 (storeCache/cacheFilesPresent — синхронные API).
function sha512FileSync(filePath) {
  const hash = crypto.createHash('sha512');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let read = fs.readSync(fd, buf, 0, buf.length, null);
    while (read > 0) {
      hash.update(buf.subarray(0, read));
      read = fs.readSync(fd, buf, 0, buf.length, null);
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('base64');
}

// Строгий sha512: 64 байта -> 88 симв. base64 с '==' на конце.
function isSha512(value) {
  return typeof value === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(value);
}

// URL загрузки в meta: https; http — только loopback тестового фида
// (сеть всё равно отрежет http без allowHttp). file:// и прочее —
// meta врёт, кэш недействителен.
function isCacheDownloadUrl(value) {
  if (typeof value !== 'string' || !value) return false;
  let u;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol === 'https:') return true;
  return (
    u.protocol === 'http:' &&
    (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
  );
}

// AE1c: в meta не пишем credentials/query/hash URL загрузки: токен из
// подписанного URL раньше жил plaintext в delta-cache.json.
function sanitizeCacheDownloadUrl(value) {
  if (!isCacheDownloadUrl(value)) return null;
  try {
    const u = new URL(value);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}
function sha512Buffer(buf) {
  return crypto.createHash('sha512').update(buf).digest('base64');
}
// AE1b: отпечаток установщика — не один mtime (restore/rsync -a его
// сохраняет): размер+mtime+ctime+dev+ino. ctime нельзя выставить
// utimes, ino меняется при замене файла.
function installerFingerprint(stat) {
  return {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    dev: stat.dev,
    ino: stat.ino,
  };
}
function fingerprintMatches(fp, stat) {
  return (
    !!fp &&
    fp.size === stat.size &&
    fp.mtimeMs === stat.mtimeMs &&
    fp.ctimeMs === stat.ctimeMs &&
    fp.dev === stat.dev &&
    fp.ino === stat.ino
  );
}
function parseFingerprint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fp = {
    size: raw.size,
    mtimeMs: raw.mtimeMs,
    ctimeMs: raw.ctimeMs,
    dev: raw.dev,
    ino: raw.ino,
  };
  return Object.values(fp).every((v) => typeof v === 'number' && Number.isFinite(v)) ? fp : null;
}
// Сравнение safe-версий x.y.z[-pre]: prerelease ниже релиза.
function compareSafeVersions(a, b) {
  const parse = (v) => {
    const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || null } : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa.n[i] !== pb.n[i]) return pa.n[i] > pb.n[i] ? 1 : -1;
  if (pa.pre === pb.pre) return 0;
  if (pa.pre == null) return 1;
  if (pb.pre == null) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

function fsyncFile(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function renameOver(tmp, dest) {
  try {
    fs.renameSync(tmp, dest);
  } catch (_e) {
    // Windows: rename поверх существующего может отказать.
    try {
      fs.unlinkSync(dest);
    } catch (_e2) {
      /* не было */
    }
    fs.renameSync(tmp, dest);
  }
}

// ---------- Кэш установщика для следующей дельты ----------
function isSafeVersion(version) {
  // Строго x.y.z[-prerelease]: сегменты prerelease непустые, без
  // хвостовых точек/дефисов — Windows срезает хвостовые точки в
  // именах, и '2.2.8-.' давала имя кэша на диске != ожидаемому.
  // Понижение версии отсекает вызывающий код сравнением с текущей
  // (main.js: compareVersions > APP_VERSION), здесь — только форма.
  if (typeof version !== 'string' || version.length > 64) return false;
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.test(version);
}
function cacheInstallerName(version) {
  return 'installer-' + version + '.exe';
}
function cacheBlockMapName(version) {
  return 'installer-' + version + '.exe.blockmap';
}

function readCache(cacheDir) {
  try {
    const metaPath = path.join(cacheDir, CACHE_META_NAME);
    // ПДКЭШ230: meta без лимита размера — раздутый файл в кэше давал
    // OOM вместо честного «нет кэша».
    const metaStat = fs.statSync(metaPath);
    if (!metaStat.isFile() || metaStat.size > MAX_META_BYTES) return null;
    const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (!raw || !isSafeVersion(raw.version)) return null;
    // ПДКЭШ230: sha512 строго 88 симв. base64 (' ' раньше проходил),
    // downloadUrl только https/loopback (file:///etc/passwd проходил).
    if (!isSha512(raw.sha512)) return null;
    if (raw.downloadUrl != null && !isCacheDownloadUrl(raw.downloadUrl)) return null;
    // size строкой ('100') нормализуется; мусор — кэш инвалидируется
    // целиком (null), а не живёт вечно мёртвым с size-mismatch.
    const size = coerceSize(raw.size);
    if (size == null) return null;
    const meta = {
      version: raw.version,
      sha512: raw.sha512,
      size,
      downloadUrl: sanitizeCacheDownloadUrl(raw.downloadUrl),
      cachedAt: typeof raw.cachedAt === 'string' ? raw.cachedAt : null,
      // Отпечаток установщика на момент записи (размер+mtime): позволяет
      // cacheFilesPresent не хэшировать 760 МБ на каждом старте, но
      // заметить любую перезапись файла и тогда проверить sha512.
      installerMtimeMs:
        typeof raw.installerMtimeMs === 'number' && Number.isFinite(raw.installerMtimeMs)
          ? raw.installerMtimeMs
          : null,
      // AE1a: хэш blockmap в meta — подмена валидного blockmap того же
      // размера/суммы раньше не ловилась ничем, дельта умирала навсегда.
      blockMapSha512: isSha512(raw.blockMapSha512) ? raw.blockMapSha512 : null,
      installerFingerprint: parseFingerprint(raw.installerFingerprint),
    };
    return {
      meta,
      installerPath: path.join(cacheDir, cacheInstallerName(meta.version)),
      blockMapPath: path.join(cacheDir, cacheBlockMapName(meta.version)),
    };
  } catch (_e) {
    return null; // нет файла / битый JSON — честный «нет кэша»
  }
}

// Файлы кэша реально на месте и содержимое не битое. ПДКЭШ230: раньше
// смотрелся только размер установщика и blockMap.size>0 — подмена того
// же размера + мусорный blockmap давали true, populateDeltaCache делал
// ранний return по version+sha meta, и дельта умирала до смены версии.
// Теперь: blockmap парсится и описывает ровно meta.size; установщик —
// по отпечатку mtime из meta, при любом расхождении — полный sha512.
// Успешная проверка sha обновляет отпечаток в meta (легаси-кэш без
// отпечатка хэшируется один раз, не на каждом старте).
function cacheFilesPresent(cache) {
  if (!cache?.meta) return false;
  try {
    const installer = fs.statSync(cache.installerPath);
    if (!installer.isFile() || installer.size !== cache.meta.size) return false;
    const blockMapStat = fs.statSync(cache.blockMapPath);
    if (!blockMapStat.isFile() || blockMapStat.size === 0) return false;
    if (blockMapStat.size > MAX_BLOCKMAP_BYTES) return false;
    const blockMapBuffer = fs.readFileSync(cache.blockMapPath);
    const blockMap = parseBlockMap(blockMapBuffer);
    if (blockMap.totalSize !== cache.meta.size) return false;
    // AE1a: без хэша blockmap в meta (легаси) целостность не доказана —
    // честный false, populate/loadDeltaCache перепишут кэш с хэшем.
    if (!cache.meta.blockMapSha512 || sha512Buffer(blockMapBuffer) !== cache.meta.blockMapSha512) {
      return false;
    }
    // AE1b: один mtime ничего не доказывает — только полный отпечаток.
    if (fingerprintMatches(cache.meta.installerFingerprint, installer)) return true;
    if (sha512FileSync(cache.installerPath) !== cache.meta.sha512) return false;
    // Содержимое целое, отпечаток просто другой — обновить его.
    try {
      const cacheDir = path.dirname(cache.installerPath);
      const meta = {
        ...cache.meta,
        downloadUrl: sanitizeCacheDownloadUrl(cache.meta.downloadUrl),
        installerMtimeMs: installer.mtimeMs,
        installerFingerprint: installerFingerprint(installer),
      };
      const tmp = path.join(cacheDir, 'tmp-meta-' + process.pid + '-' + Date.now() + '.json');
      fs.writeFileSync(tmp, JSON.stringify(meta, null, 2) + '\n');
      renameOver(tmp, path.join(cacheDir, CACHE_META_NAME));
      cache.meta.installerMtimeMs = installer.mtimeMs;
      cache.meta.installerFingerprint = meta.installerFingerprint;
    } catch (_e) {
      /* отпечаток не обновился — в следующий раз хэшируем снова */
    }
    return true;
  } catch {
    return false; // файла нет / blockmap мусор — кэш неполон, переписать
  }
}

// Чистка: временные файлы всегда; установщики/blockmap чужих версий —
// если keepVersion задан. Подкаталог pending чистится рекурсивно:
// *.delta-tmp всегда (остатки краша), собранные установщики — все,
// кроме keepVersion. Чужие файлы не трогаем: только наши имена —
// tmp-(blockmap|installer|meta)-*, installer-<safeVersion>.exe(.blockmap)
// и pending/BlitzStats-Setup-<safeVersion>.exe (ПДКЭШ230: раньше любой
// tmp-* и installer-1.2.3-...exe сносились).
function pruneCache(cacheDir, keepVersion) {
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(cacheDir);
  } catch (_e) {
    return removed;
  }
  for (const name of names) {
    const isTmp = /^tmp-(blockmap|installer|meta)-/.test(name);
    const m = name.match(/^installer-(.+)\.exe(\.blockmap)?$/);
    const isInstaller = !!(m && isSafeVersion(m[1]));
    if (!isTmp && !isInstaller) continue;
    if (isInstaller && keepVersion && m[1] === keepVersion) continue;
    try {
      fs.unlinkSync(path.join(cacheDir, name));
      removed.push(name);
    } catch (_e) {
      /* занят — попробуем в следующий раз */
    }
  }

  const pendingDir = path.join(cacheDir, 'pending');
  // AE2a: pending-symlink наружу не ведёт: рекурсия по нему сносила
  // чужие *.delta-tmp/Setup вне кэша.
  try {
    const pendingStat = fs.lstatSync(pendingDir);
    if (pendingStat.isSymbolicLink() || !pendingStat.isDirectory()) return removed;
  } catch (_e) {
    return removed;
  }
  const prunePending = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_e) {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        prunePending(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const isDeltaTmp = entry.name.endsWith('.delta-tmp');
      const m = entry.name.match(/^BlitzStats-Setup-(.+)\.exe$/);
      const isSetup = !!(m && isSafeVersion(m[1]));
      // AE5e resume: .part/.part.json сборки чужой версии — мусор,
      // своей (keepVersion) — оставляем для докачки в этой сессии.
      const pm = entry.name.match(/^BlitzStats-Setup-(.+)\.exe\.delta-tmp\.part(\.json)?$/);
      const isPart = !!(pm && isSafeVersion(pm[1]));
      if (!isDeltaTmp && !isSetup && !isPart) continue;
      if (isSetup && keepVersion && m[1] === keepVersion) continue;
      if (isPart && keepVersion && pm[1] === keepVersion) continue;
      try {
        fs.unlinkSync(full);
        removed.push(path.relative(cacheDir, full));
      } catch (_e) {
        /* занят — попробуем в следующий раз */
      }
    }
  };
  prunePending(pendingDir);
  return removed;
}

// Положить установщик в кэш. ПДКЭШ230: модуль сам проверяет, что ему
// дали, — реальный размер файла == size, sha512 содержимого == sha512,
// blockmap парсится и описывает ровно size; без blockmap целого кэша
// нет (явная ошибка, не «успех» с meta). Копия, не hardlink: правка
// источника на месте (pending установщик updater'а) раньше молча
// портила кэш — тот же inode. Хэш считается по ходу копирования.
// Метаданные — последними атомарной заменой, с fsync перед этим:
// краш посередине оставляет meta, не соответствующую файлам, что
// cacheFilesPresent/validateCache честно ловят и кэш переписывается.
// После записи чужие версии чистятся — в кэше ровно одна версия.
function storeCache(opts) {
  const o = opts || {};
  if (!isSafeVersion(o.version)) throw deltaError('bad-version', 'битая версия кэша: ' + o.version);
  const cacheSize = coerceSize(o.size);
  if (!isSha512(o.sha512) || cacheSize == null) {
    throw deltaError(
      'bad-cache',
      'кэшу нужны sha512 (88 симв. base64) и положительный целый размер',
    );
  }
  if (!Buffer.isBuffer(o.blockMapBuffer) || o.blockMapBuffer.length === 0) {
    throw deltaError('bad-cache', 'кэшу нужен blockmap: без него кэш неполон');
  }
  const blockMap = parseBlockMap(o.blockMapBuffer);
  if (blockMap.totalSize !== cacheSize) {
    throw deltaError(
      'bad-cache',
      'blockmap описывает ' + blockMap.totalSize + ' байт, размер кэша ' + cacheSize,
    );
  }
  if (typeof o.installerPath !== 'string' || !o.installerPath) {
    throw deltaError('bad-cache', 'кэшу нужен путь установщика');
  }
  const srcStat = fs.statSync(o.installerPath);
  if (!srcStat.isFile() || srcStat.size !== cacheSize) {
    throw deltaError(
      'bad-cache',
      'размер установщика ' + srcStat.size + ' не равен заявленному ' + cacheSize,
    );
  }
  fs.mkdirSync(o.cacheDir, { recursive: true });
  // AE1d: целый кэш новее не затираем старым (downgrade молча убивал
  // дельту до следующей версии). Битый/неполный кэш переписать можно —
  // это самолечение, а не downgrade.
  const existing = readCache(o.cacheDir);
  if (
    existing &&
    compareSafeVersions(existing.meta.version, o.version) > 0 &&
    cacheFilesPresent(existing)
  ) {
    throw deltaError(
      'cache-downgrade',
      'в кэше уже целая версия ' + existing.meta.version + ', старую ' + o.version + ' не пишем',
    );
  }
  const stamp = process.pid + '-' + Date.now();
  const installerDest = path.join(o.cacheDir, cacheInstallerName(o.version));
  const blockMapDest = path.join(o.cacheDir, cacheBlockMapName(o.version));
  const sameFile = path.resolve(o.installerPath) === path.resolve(installerDest);
  if (sameFile) {
    // Ремонт blockmap на месте: установщик уже в кэше, проверяем хэш.
    if (sha512FileSync(o.installerPath) !== o.sha512) {
      throw deltaError('bad-cache', 'sha512 установщика в кэше не сошёлся');
    }
  } else {
    const tmp = path.join(o.cacheDir, 'tmp-installer-' + stamp + '.exe');
    const hash = crypto.createHash('sha512');
    const inFd = fs.openSync(o.installerPath, 'r');
    let outFd = null;
    try {
      outFd = fs.openSync(tmp, 'w');
      const buf = Buffer.alloc(1024 * 1024);
      let read = fs.readSync(inFd, buf, 0, buf.length, null);
      while (read > 0) {
        hash.update(buf.subarray(0, read));
        fs.writeSync(outFd, buf, 0, read);
        read = fs.readSync(inFd, buf, 0, buf.length, null);
      }
      fs.fsyncSync(outFd);
    } finally {
      fs.closeSync(inFd);
      if (outFd != null) fs.closeSync(outFd);
    }
    if (hash.digest('base64') !== o.sha512) {
      try {
        fs.unlinkSync(tmp);
      } catch (_e) {
        /* уже нет */
      }
      throw deltaError('bad-cache', 'sha512 установщика не сошёлся с заявленным');
    }
    renameOver(tmp, installerDest);
  }
  const blockMapTmp = path.join(o.cacheDir, 'tmp-blockmap-' + stamp);
  fs.writeFileSync(blockMapTmp, o.blockMapBuffer);
  fsyncFile(blockMapTmp);
  renameOver(blockMapTmp, blockMapDest);
  const destStat = fs.statSync(installerDest);
  const meta = {
    version: o.version,
    sha512: o.sha512,
    size: cacheSize,
    // Невалидный URL не роняет целый кэш, но и в meta не пишется;
    // AE1c: credentials/query из валидного URL срезаются.
    downloadUrl: sanitizeCacheDownloadUrl(o.downloadUrl),
    cachedAt: new Date().toISOString(),
    installerMtimeMs: destStat.mtimeMs,
    blockMapSha512: sha512Buffer(o.blockMapBuffer),
    installerFingerprint: installerFingerprint(destStat),
  };
  const metaTmp = path.join(o.cacheDir, 'tmp-meta-' + stamp + '.json');
  fs.writeFileSync(metaTmp, JSON.stringify(meta, null, 2) + '\n');
  fsyncFile(metaTmp);
  renameOver(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  pruneCache(o.cacheDir, o.version);
  return { meta, installerPath: installerDest, blockMapPath: blockMapDest, complete: true };
}

// Проверка кэша перед дельтой: метаданные, размеры, blockmap и (по
// умолчанию) sha512 самого установщика — битый кэш ловится до сети,
// а не после скачивания блоков.
async function validateCache(cacheDir, opts) {
  const o = opts || {};
  const cache = readCache(cacheDir);
  if (!cache) return { ok: false, reason: 'no-cache' };
  try {
    const stat = fs.statSync(cache.installerPath);
    if (!stat.isFile() || stat.size !== cache.meta.size) {
      return { ok: false, reason: 'cache-size-mismatch', cache };
    }
    // ПДКЭШ230: лимит blockmap проверяется по stat ДО чтения в память.
    const blockMapStat = fs.statSync(cache.blockMapPath);
    if (!blockMapStat.isFile() || blockMapStat.size > MAX_BLOCKMAP_BYTES) {
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    const blockMapBuffer = fs.readFileSync(cache.blockMapPath);
    const blockMap = parseBlockMap(blockMapBuffer);
    if (blockMap.totalSize !== cache.meta.size) {
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    // AE1a: валидный, но чужой blockmap той же суммы — mismatch.
    if (!cache.meta.blockMapSha512 || sha512Buffer(blockMapBuffer) !== cache.meta.blockMapSha512) {
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    if (o.verifySha512 !== false) {
      const got = await sha512File(cache.installerPath);
      if (got !== cache.meta.sha512) return { ok: false, reason: 'cache-sha512-mismatch', cache };
    }
    return {
      ok: true,
      meta: cache.meta,
      installerPath: cache.installerPath,
      blockMapPath: cache.blockMapPath,
      blockMap,
      blockMapBuffer,
    };
  } catch (e) {
    return { ok: false, reason: 'cache-unreadable: ' + e.message, cache };
  }
}

module.exports = {
  sha512File,
  compareSafeVersions,
  sanitizeCacheDownloadUrl,
  isSafeVersion,
  isSha512,
  cacheInstallerName,
  cacheBlockMapName,
  readCache,
  cacheFilesPresent,
  pruneCache,
  storeCache,
  validateCache,
};
