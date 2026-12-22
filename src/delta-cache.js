// delta-cache.js — кэш установщика для следующей дельты + sha512 файла. Граница доверия: storeCache проверяет размер/sha512/blockmap сам; cacheFilesPresent не рапортует «кэш есть» при битом содержимом того же размера.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  sha512File,
  sha512FileSync,
  isSha512,
  isCacheDownloadUrl,
  sanitizeCacheDownloadUrl,
  sha512Buffer,
  installerFingerprint,
  fingerprintMatches,
  parseFingerprint,
  compareSafeVersions,
  fsyncFile,
  renameOver,
  cleanCachedAt,
  cleanMtimeMs,
  isSafeVersion,
  cacheInstallerName,
  noteSwallowed,
  attempt,
  pruneCache,
} = require('./delta-cache-io.js');
// biome-ignore format: компактно (лимит строк модуля, П28OH28)
const { CACHE_META_NAME, MAX_BLOCKMAP_BYTES, coerceSize, deltaError, parseBlockMap, hasDuplicateJsonKeys, noteSwallowedSafe, bytesWord } = require('./delta-blockmap.js');
const MAX_META_BYTES = 64 * 1024;
// FA07: tmp кэша — непредсказуемое имя + O_EXCL ('wx'): подложенный symlink по tmp-<pid>-<now> уводил запись в чужой файл.
function openTmpExclusive(cacheDir, prefix, suffix) {
  for (let tryNo = 0; tryNo < 16; tryNo++) {
    const tmp = path.join(
      cacheDir,
      prefix + process.pid + '-' + crypto.randomBytes(8).toString('hex') + suffix,
    );
    try {
      return { tmp, fd: fs.openSync(tmp, 'wx') };
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
    }
  }
  throw deltaError('cache-dir', 'не удалось создать временный файл кэша');
}
function writeTmpExclusive(cacheDir, prefix, suffix, data) {
  const { tmp, fd } = openTmpExclusive(cacheDir, prefix, suffix);
  try {
    fs.writeFileSync(fd, data);
  } catch (e) {
    // FV14-класс: упавшая запись не оставляет tmp-* в кэше.
    attempt(() => fs.closeSync(fd));
    attempt(() => fs.unlinkSync(tmp));
    throw e;
  }
  try {
    fs.closeSync(fd);
  } catch (e) {
    // KR11-230: ошибка close не оставляет tmp-* и не выходит сырой.
    attempt(() => fs.unlinkSync(tmp));
    noteSwallowedSafe(e);
    throw deltaError('bad-cache', 'запись временного файла кэша не удалась');
  }
  return tmp;
}
// KN14-230: whitelist полей meta — чужие поля (секреты) чистятся с диска. KR09: битая meta — note.
const META_KEYS = new Set([
  'version',
  'sha512',
  'size',
  'downloadUrl',
  'cachedAt',
  'installerMtimeMs',
  'blockMapSha512',
  'installerFingerprint',
]);
const metaHasExtraKeys = (raw) => {
  if (!raw || typeof raw !== 'object') return false;
  return Object.keys(raw).some((k) => !META_KEYS.has(k));
};
function readFdText(fd) {
  const size = fs.fstatSync(fd).size;
  if (size > MAX_META_BYTES) return null;
  const buf = Buffer.alloc(size);
  let off = 0;
  while (off < size) {
    const n = fs.readSync(fd, buf, off, size - off, off);
    if (!n) break;
    off += n;
  }
  return buf.subarray(0, off).toString('utf8');
}
// KN15/KR08-230: meta переписываем только если на диске всё ещё снимок, который мы читали; fsync tmp до rename, как storeCache. Подмена meta
// во время rename (in-place) обнаруживается по открытому fd и новая meta восстанавливается, а не затирается старой.
function renameMetaGuarded(cacheDir, tmp, metaPath, snapshotText) {
  let fd;
  try {
    fd = fs.openSync(metaPath, 'r');
  } catch (e) {
    attempt(() => fs.unlinkSync(tmp));
    noteSwallowedSafe(e);
    throw deltaError('cache-meta-changed', 'meta кэша изменилась во время проверки');
  }
  try {
    if (readFdText(fd) !== snapshotText) {
      attempt(() => fs.unlinkSync(tmp));
      throw deltaError('cache-meta-changed', 'meta кэша изменилась во время проверки');
    }
    fsyncFile(tmp);
    renameOver(tmp, metaPath);
    const after = readFdText(fd);
    if (after !== snapshotText) {
      if (typeof after === 'string') {
        const restoreTmp = writeTmpExclusive(cacheDir, 'tmp-meta-', '.json', after);
        try {
          fsyncFile(restoreTmp);
          renameOver(restoreTmp, metaPath);
        } catch (e) {
          attempt(() => fs.unlinkSync(restoreTmp));
          noteSwallowedSafe(e);
        }
      }
      throw deltaError('cache-meta-changed', 'meta кэша изменилась во время проверки');
    }
  } finally {
    attempt(() => fs.closeSync(fd));
  }
}
const cacheBlockMapName = (version) => cacheInstallerName(version) + '.blockmap';
// ППЕРФ230: дубли ключей/битый JSON meta — один честный null на оба читателя.
function parseCacheMetaText(metaText) {
  if (hasDuplicateJsonKeys(metaText)) {
    noteSwallowedSafe(deltaError('bad-cache', 'meta: дубли/битый JSON'));
    return null;
  }
  try {
    return JSON.parse(String(metaText).replace(/^\uFEFF+/, ''));
  } catch (_e) {
    noteSwallowedSafe(deltaError('bad-cache', 'meta: битый JSON'));
    return null;
  }
}
function readCache(cacheDir) {
  try {
    const metaPath = path.join(cacheDir, CACHE_META_NAME);
    // ПДКЭШ230: meta без лимита размера — раздутый файл давал OOM вместо «нет кэша».
    const ms = fs.lstatSync(metaPath); // П28NG28-NG07: symlink-meta — не кэш, как в cacheFilesPresent
    if (!ms.isFile() || ms.isSymbolicLink() || ms.size > MAX_META_BYTES) return null;
    const metaText = fs.readFileSync(metaPath, 'utf8');
    if (typeof metaText !== 'string' || Buffer.byteLength(metaText) > MAX_META_BYTES) return null; // HL10-230
    // FV12/KR09: дубли ключей meta маскировали версию — честный «нет кэша».
    const raw = parseCacheMetaText(metaText);
    if (!raw || !isSafeVersion(raw.version)) return null;
    // ПДКЭШ230: sha512 строго 88 симв. base64, downloadUrl только https/loopback.
    if (!isSha512(raw.sha512)) return null;
    if (raw.downloadUrl != null && !isCacheDownloadUrl(raw.downloadUrl)) return null;
    // size строкой ('100') нормализуется; мусор — кэш инвалидируется целиком (null), а не живёт
    // вечно мёртвым с size-mismatch.
    const size = coerceSize(raw.size);
    if (size == null) return null;
    const meta = {
      version: raw.version,
      sha512: raw.sha512,
      size,
      downloadUrl: sanitizeCacheDownloadUrl(raw.downloadUrl),
      cachedAt: cleanCachedAt(raw.cachedAt),
      // Отпечаток установщика на момент записи (размер+mtime): позволяет cacheFilesPresent не хэшировать 760 МБ на
      // каждом старте, но заметить любую перезапись файла и тогда проверить sha512.
      installerMtimeMs: cleanMtimeMs(raw.installerMtimeMs),
      // AE1a: хэш blockmap в meta — подмена валидного blockmap того же размера/суммы раньше не
      // ловилась ничем, дельта умирала навсегда.
      blockMapSha512: isSha512(raw.blockMapSha512) ? raw.blockMapSha512 : null,
      installerFingerprint: parseFingerprint(raw.installerFingerprint),
    };
    return {
      meta,
      installerPath: path.join(cacheDir, cacheInstallerName(meta.version)),
      blockMapPath: path.join(cacheDir, cacheBlockMapName(meta.version)),
    };
  } catch (_e) {
    // KR09-230: битая meta видна диагностике; отсутствие кэша — не шум.
    if (!_e || (_e.code !== 'ENOENT' && _e.code !== 'ENOTDIR')) noteSwallowedSafe(_e);
    return null;
  }
}
// Файлы кэша реально на месте и содержимое не битое. ПДКЭШ230: раньше смотрелся только размер установщика и blockMap.size>0 — подмена того же размера + мусорный blockmap давали true, populateDeltaCache делал ранний return по version+sha meta, и дельта умирала до смены версии. Теперь: blockmap парсится
// и описывает ровно meta.size; установщик — по отпечатку mtime из meta, при любом расхождении — полный sha512. Успешная проверка sha обновляет отпечаток в meta (легаси- кэш без отпечатка хэшируется один раз, не на каждом старте).
function cacheFilesPresent(cache) {
  try {
    if (!cache?.meta) return false; // HL05-230: бросающий getter — false, не throw
    // Снимок полей вызывающего одним чтением; дальше верим только meta на диске (FV10/11 ниже).
    const version = cache.meta.version;
    const sha512 = cache.meta.sha512;
    const size = cache.meta.size;
    const blockMapSha512 = cache.meta.blockMapSha512 || null;
    const installerPath = cache.installerPath;
    const blockMapPath = cache.blockMapPath;
    // DE17: граница доверия — объект cache обязан быть настоящим кэшем: канонические имена файлов и meta на диске, совпадающая с объектом. Сфабрикованный
    // объект не перезаписывает delta- cache.json в чужом каталоге и не рапортует «кэш есть».
    if (
      !isSafeVersion(version) ||
      typeof installerPath !== 'string' ||
      typeof blockMapPath !== 'string' ||
      path.basename(installerPath) !== cacheInstallerName(version) ||
      path.basename(blockMapPath) !== cacheBlockMapName(version) ||
      path.resolve(path.dirname(installerPath)) !== path.resolve(path.dirname(blockMapPath))
    ) {
      return false;
    }
    const cacheDir = path.resolve(path.dirname(installerPath)); // KN16a-230
    const metaPath = path.join(cacheDir, CACHE_META_NAME);
    const metaStat = fs.lstatSync(metaPath);
    if (!metaStat.isFile() || metaStat.isSymbolicLink() || metaStat.size > MAX_META_BYTES)
      return false; // KN16b-230
    const metaText = fs.readFileSync(metaPath, 'utf8');
    if (typeof metaText !== 'string' || Buffer.byteLength(metaText) > MAX_META_BYTES) return false; // HL10-230
    const rawMeta = parseCacheMetaText(metaText); // KR09/ППЕРФ230
    if (!rawMeta) return false;
    if (
      !rawMeta ||
      rawMeta.version !== version ||
      rawMeta.sha512 !== sha512 ||
      coerceSize(rawMeta.size) !== size ||
      (rawMeta.blockMapSha512 || null) !== blockMapSha512
    ) {
      return false;
    }
    // FV10/11: отпечаток, downloadUrl и cachedAt берём из meta на диске, а не из объекта вызывающего: подменённый в объекте fingerprint под битый установщик
    // давал true без sha- проверки, а подменённый downloadUrl перезапись meta сохраняла на диск.
    const diskFingerprint = parseFingerprint(rawMeta.installerFingerprint);
    const diskDownloadUrl = sanitizeCacheDownloadUrl(rawMeta.downloadUrl);
    const diskCachedAt = cleanCachedAt(rawMeta.cachedAt);
    // DE18: legacy meta с credentials/query в downloadUrl чистится на диске, а не только в
    // возвращённом readCache объекте.
    const needsUrlClean =
      (rawMeta.downloadUrl != null && rawMeta.downloadUrl !== diskDownloadUrl) ||
      metaHasExtraKeys(rawMeta); // KN14-230
    const rewriteMeta = (fingerprint, mtimeMs) => {
      const meta = {
        version,
        sha512,
        size,
        downloadUrl: diskDownloadUrl,
        cachedAt: diskCachedAt,
        installerMtimeMs: mtimeMs,
        blockMapSha512,
        installerFingerprint: fingerprint,
      };
      const tmp = writeTmpExclusive(
        cacheDir,
        'tmp-meta-',
        '.json',
        JSON.stringify(meta, null, 2) + '\n',
      );
      try {
        renameMetaGuarded(cacheDir, tmp, metaPath, metaText); // KN15/KR08-230
      } catch (e) {
        attempt(() => fs.unlinkSync(tmp));
        throw e;
      }
      cache.meta.downloadUrl = meta.downloadUrl;
      cache.meta.installerMtimeMs = mtimeMs;
      cache.meta.installerFingerprint = fingerprint;
    };
    const installer = fs.lstatSync(installerPath);
    if (!installer.isFile() || installer.isSymbolicLink() || installer.size !== size) return false;
    const blockMapStat = fs.lstatSync(blockMapPath);
    if (!blockMapStat.isFile() || blockMapStat.isSymbolicLink() || blockMapStat.size === 0)
      return false; // KN16b-230: symlink в кэше не принимаем
    if (blockMapStat.size > MAX_BLOCKMAP_BYTES) return false;
    const blockMapBuffer = fs.readFileSync(blockMapPath);
    const blockMap = parseBlockMap(blockMapBuffer);
    if (blockMap.totalSize !== size) return false;
    // AE1a: без хэша blockmap в meta (легаси) целостность не доказана — честный false,
    // populate/loadDeltaCache перепишут кэш с хэшем.
    if (!blockMapSha512 || sha512Buffer(blockMapBuffer) !== blockMapSha512) {
      return false;
    }
    // AE1b: один mtime ничего не доказывает — только полный отпечаток из meta на диске.
    if (fingerprintMatches(diskFingerprint, installer)) {
      if (needsUrlClean) {
        try {
          rewriteMeta(diskFingerprint, installer.mtimeMs);
        } catch (_e) {
          // Секрет остался на диске — честный false, кэш перепишут целиком.
          noteSwallowed(_e);
          return false;
        }
      }
      return true;
    }
    if (sha512FileSync(installerPath) !== sha512) return false;
    // Содержимое целое, отпечаток просто другой — обновить его (заодно чистится legacy downloadUrl,
    // DE18).
    try {
      rewriteMeta(installerFingerprint(installer), installer.mtimeMs);
    } catch (_e) {
      if (needsUrlClean) {
        noteSwallowed(_e);
        return false;
      }
      /* отпечаток не обновился — в следующий раз хэшируем снова */ noteSwallowedSafe(_e);
    }
    return true;
  } catch (_e) {
    if (!_e || (_e.code !== 'ENOENT' && _e.code !== 'ENOTDIR')) noteSwallowedSafe(_e); // KR09
    return false;
  }
}
// Положить установщик в кэш. ПДКЭШ230: модуль сам проверяет, что ему дали, — реальный размер файла == size, sha512 содержимого == sha512, blockmap парсится и описывает ровно size; без blockmap целого кэша нет (явная ошибка, не «успех» с meta). Копия, не hardlink: правка источника на месте
// (pending установщик updater'а) раньше молча портила кэш — тот же inode. Хэш считается по ходу копирования. Метаданные — последними атомарной заменой, с fsync перед этим: краш посередине оставляет meta, не соответствующую файлам, что cacheFilesPresent/validateCache честно ловят и кэш переписывается.
// После записи чужие версии чистятся — в кэше ровно одна версия.
function storeCache(opts) {
  const src = opts || {};
  // FV08/09: снимок опций одним чтением каждого поля + копия blockmap: version getter (2.3.1 -> x/../../pwn)
  // писал установщик вне кэша, blockMapBuffer getter давал complete:true при битом blockmap.
  // JM12-230: бросающий getter — coded, сырой секрет наружу не несём.
  let o;
  try {
    const blockMapRaw = src.blockMapBuffer;
    o = {
      cacheDir: src.cacheDir,
      version: src.version,
      size: src.size,
      sha512: src.sha512,
      blockMapBuffer: Buffer.isBuffer(blockMapRaw) ? Buffer.from(blockMapRaw) : blockMapRaw,
      installerPath: src.installerPath,
      downloadUrl: src.downloadUrl,
    };
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-cache', 'опции кэша не читаются');
  }
  const pendingTmps = [];
  try {
    return storeCacheInner(o, pendingTmps);
  } catch (e) {
    // FV14: упавший rename/копия не оставляет tmp-* в кэше.
    for (const tmp of pendingTmps) attempt(() => fs.unlinkSync(tmp));
    throw e;
  }
}
function storeCacheInner(o, pendingTmps) {
  if (!isSafeVersion(o.version))
    throw deltaError(
      'bad-version',
      'битая версия кэша: ' +
        (typeof o.version === 'string' ? o.version.slice(0, 64) : typeof o.version),
    ); // HL06-230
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
      `blockmap описывает ${blockMap.totalSize} ${bytesWord(blockMap.totalSize)}, размер кэша ${cacheSize} ${bytesWord(cacheSize)}`, // П28OH28
    );
  }
  // KN13-230: имя blockmap информационное (артефакт, не кэш), но не путь/control (C0/DEL/C1).
  if (blockMap.nameWasPath || /[\\/\p{Cc}\p{Cf}]/u.test(blockMap.name)) {
    throw deltaError('bad-cache', 'blockmap: имя файла внутри — не обычное имя');
  }
  if (typeof o.installerPath !== 'string' || !o.installerPath) {
    throw deltaError('bad-cache', 'кэшу нужен путь установщика');
  }
  let srcStat;
  try {
    srcStat = fs.statSync(o.installerPath);
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-cache', 'установщик-источник недоступен'); // KN12-230: без пути
  }
  if (!srcStat.isFile() || srcStat.size !== cacheSize) {
    throw deltaError(
      'bad-cache',
      'размер установщика ' + srcStat.size + ' не равен заявленному ' + cacheSize,
    );
  }
  try {
    fs.mkdirSync(o.cacheDir, { recursive: true });
    if (!fs.statSync(o.cacheDir).isDirectory()) throw new Error('not a directory');
  } catch (_e) {
    throw deltaError('cache-dir', 'каталог кэша недоступен');
  }
  // AE1d: целый кэш новее не затираем старым (downgrade молча убивал дельту до следующей версии).
  // Битый/неполный кэш переписать можно — это самолечение, а не downgrade.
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
  const installerDest = path.join(o.cacheDir, cacheInstallerName(o.version));
  const blockMapDest = path.join(o.cacheDir, cacheBlockMapName(o.version));
  // DE28: источник == файл meta/blockmap кэша — запись meta уничтожила бы сам источник; честный
  // отказ до любых записей.
  const srcResolved = path.resolve(o.installerPath);
  if (
    srcResolved === path.resolve(o.cacheDir, CACHE_META_NAME) ||
    srcResolved === path.resolve(blockMapDest)
  ) {
    throw deltaError('bad-cache', 'установщик-источник совпадает с файлом метаданных кэша');
  }
  const sameFile = path.resolve(o.installerPath) === path.resolve(installerDest);
  // QC13:11-232: ремонт на месте при установщике-симлинке хэшировал сквозь ссылку и рапортовал complete при мёртвом кэше (читатели симлинк отвергают). Симлинк/junction заменяем проверенной копией ниже (rename заменяет саму ссылку, не цель); не-файл и не-ссылка — честный отказ поименно.
  let destLink = null;
  try {
    destLink = fs.lstatSync(installerDest);
  } catch (_e) {
    noteSwallowedSafe(_e);
  }
  if (destLink && !destLink.isFile() && !destLink.isSymbolicLink()) {
    throw deltaError('bad-cache', 'установщик в кэше — не обычный файл и не ссылка');
  }
  if (sameFile && destLink?.isFile() && !destLink.isSymbolicLink()) {
    // Ремонт blockmap на месте: установщик уже в кэше, проверяем хэш.
    if (sha512FileSync(o.installerPath) !== o.sha512) {
      throw deltaError('bad-cache', 'sha512 установщика в кэше не сошёлся');
    }
  } else {
    const opened = openTmpExclusive(o.cacheDir, 'tmp-installer-', '.exe');
    const tmp = opened.tmp;
    pendingTmps.push(tmp);
    const hash = crypto.createHash('sha512');
    let inFd;
    try {
      inFd = fs.openSync(o.installerPath, 'r');
    } catch (_e) {
      noteSwallowedSafe(_e);
      throw deltaError('bad-cache', 'установщик-источник недоступен'); // KN12-230
    }
    let outFd = null;
    try {
      outFd = opened.fd;
      const buf = Buffer.alloc(1024 * 1024);
      let read = fs.readSync(inFd, buf, 0, buf.length, null);
      while (read > 0) {
        hash.update(buf.subarray(0, read));
        // ПBN9c: короткий writeSync не должен обрезать кэш при complete:true — пишем до конца
        // буфера.
        let written = 0;
        while (written < read) {
          const n = fs.writeSync(outFd, buf, written, read - written);
          if (!n || n <= 0) throw deltaError('bad-cache', 'короткая запись кэша установщика');
          written += n;
        }
        read = fs.readSync(inFd, buf, 0, buf.length, null);
      }
      fs.fsyncSync(outFd);
    } finally {
      fs.closeSync(inFd);
      if (outFd != null) fs.closeSync(outFd);
    }
    if (hash.digest('base64') !== o.sha512) {
      attempt(() => fs.unlinkSync(tmp));
      throw deltaError('bad-cache', 'sha512 установщика не сошёлся с заявленным');
    }
    renameOver(tmp, installerDest);
    pendingTmps.splice(pendingTmps.indexOf(tmp), 1);
  }
  const blockMapTmp = writeTmpExclusive(o.cacheDir, 'tmp-blockmap-', '', o.blockMapBuffer);
  pendingTmps.push(blockMapTmp);
  fsyncFile(blockMapTmp);
  renameOver(blockMapTmp, blockMapDest);
  pendingTmps.splice(pendingTmps.indexOf(blockMapTmp), 1);
  const destStat = fs.statSync(installerDest);
  const meta = {
    version: o.version,
    sha512: o.sha512,
    size: cacheSize,
    // Невалидный URL не роняет целый кэш, но и в meta не пишется; AE1c: credentials/query из
    // валидного URL срезаются.
    downloadUrl: sanitizeCacheDownloadUrl(o.downloadUrl),
    cachedAt: new Date().toISOString(),
    installerMtimeMs: destStat.mtimeMs,
    blockMapSha512: sha512Buffer(o.blockMapBuffer),
    installerFingerprint: installerFingerprint(destStat),
  };
  const metaTmp = writeTmpExclusive(
    o.cacheDir,
    'tmp-meta-',
    '.json',
    JSON.stringify(meta, null, 2) + '\n',
  );
  pendingTmps.push(metaTmp);
  fsyncFile(metaTmp);
  renameOver(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  pendingTmps.splice(pendingTmps.indexOf(metaTmp), 1);
  pruneCache(o.cacheDir, o.version);
  // QC13:11-232: complete только после повторной проверки теми же читателями, что отвергают битый кэш.
  const written = readCache(o.cacheDir);
  if (!written || !cacheFilesPresent(written)) {
    throw deltaError('bad-cache', 'кэш не прошёл повторную проверку после записи');
  }
  return { meta, installerPath: installerDest, blockMapPath: blockMapDest, complete: true };
}
// Проверка кэша перед дельтой: метаданные, размеры, blockmap и (по умолчанию) sha512 самого
// установщика — битый кэш ловится до сети, а не после скачивания блоков.
async function validateCache(cacheDir, opts) {
  let o;
  try {
    o = { verifySha512: opts ? opts.verifySha512 : undefined };
  } catch (_e) {
    return { ok: false, reason: 'cache-options-invalid' }; // GA13-230: getter опций
  }
  const cache = readCache(cacheDir);
  if (!cache) {
    // DH1426D16-ZDZ06: секрет и чужие поля вычищаются с диска и в
    // meta, которую readCache отверг целиком (невалидный downloadUrl,
    // дубли ключей, битый JSON): самолечения через принятую meta в
    // этих состояниях нет, токен лежал plaintext бессрочно. Кэш при
    // этом остаётся честно недействительным (no-cache).
    try {
      const metaPath = path.join(cacheDir, CACHE_META_NAME);
      const ms = fs.lstatSync(metaPath);
      if (ms.isFile() && !ms.isSymbolicLink() && ms.size <= MAX_META_BYTES) {
        const metaText = fs.readFileSync(metaPath, 'utf8');
        let rawMeta = null;
        try {
          rawMeta = JSON.parse(String(metaText).replace(/^\uFEFF+/, ''));
        } catch (_e) {
          noteSwallowedSafe(_e);
        }
        const clean =
          rawMeta && typeof rawMeta === 'object' && !Array.isArray(rawMeta)
            ? {
                version: isSafeVersion(rawMeta.version) ? rawMeta.version : null,
                sha512: isSha512(rawMeta.sha512) ? rawMeta.sha512 : null,
                size: coerceSize(rawMeta.size),
                downloadUrl: sanitizeCacheDownloadUrl(rawMeta.downloadUrl),
                cachedAt: cleanCachedAt(rawMeta.cachedAt),
                installerMtimeMs: cleanMtimeMs(rawMeta.installerMtimeMs),
                blockMapSha512: isSha512(rawMeta.blockMapSha512) ? rawMeta.blockMapSha512 : null,
                installerFingerprint: parseFingerprint(rawMeta.installerFingerprint),
              }
            : {};
        const cleanText = JSON.stringify(clean, null, 2) + '\n';
        if (cleanText !== metaText) {
          const tmp = writeTmpExclusive(cacheDir, 'tmp-meta-', '.json', cleanText);
          try {
            renameMetaGuarded(cacheDir, tmp, metaPath, metaText);
          } catch (e) {
            attempt(() => fs.unlinkSync(tmp));
            throw e;
          }
        }
      }
    } catch (e) {
      if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'))
        return { ok: false, reason: 'no-cache' };
      noteSwallowed(e);
      return { ok: false, reason: 'cache-meta-clean-failed' };
    }
    return { ok: false, reason: 'no-cache' };
  }
  // HL04-230: секретный downloadUrl чистится на диске и при validate,
  // не только в cacheFilesPresent (DE18); не удалось — честный отказ.
  try {
    const metaPath = path.join(cacheDir, CACHE_META_NAME); // П28NG28-NG07: symlink-подмена — отказ
    if (fs.lstatSync(metaPath).isSymbolicLink()) throw deltaError('bad-cache', 'meta — symlink');
    const metaText = fs.readFileSync(metaPath, 'utf8');
    const rawMeta = JSON.parse(String(metaText).replace(/^\uFEFF+/, ''));
    if (
      rawMeta &&
      ((rawMeta.downloadUrl != null && rawMeta.downloadUrl !== cache.meta.downloadUrl) ||
        metaHasExtraKeys(rawMeta)) // KN14-230
    ) {
      const tmp = writeTmpExclusive(
        cacheDir,
        'tmp-meta-',
        '.json',
        JSON.stringify(cache.meta, null, 2) + '\n',
      );
      try {
        renameMetaGuarded(cacheDir, tmp, metaPath, metaText); // KN15/KR08-230
      } catch (e) {
        attempt(() => fs.unlinkSync(tmp));
        throw e;
      }
    }
  } catch (e) {
    noteSwallowed(e);
    return { ok: false, reason: 'cache-meta-clean-failed', cache };
  }
  try {
    const stat = fs.lstatSync(cache.installerPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== cache.meta.size) {
      return { ok: false, reason: 'cache-size-mismatch', cache };
    }
    // ПДКЭШ230: лимит blockmap проверяется по stat ДО чтения в память.
    const blockMapStat = fs.lstatSync(cache.blockMapPath);
    // FV15: пустой/битый blockmap — cache-blockmap-mismatch, а не cache-unreadable с сырым текстом
    // JSON-ошибки.
    if (
      !blockMapStat.isFile() ||
      blockMapStat.isSymbolicLink() ||
      blockMapStat.size === 0 ||
      blockMapStat.size > MAX_BLOCKMAP_BYTES
    ) {
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    const blockMapBuffer = fs.readFileSync(cache.blockMapPath);
    let blockMap;
    try {
      blockMap = parseBlockMap(blockMapBuffer);
    } catch (e) {
      noteSwallowed(e);
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    }
    if (blockMap.totalSize !== cache.meta.size)
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
    // AE1a: валидный, но чужой blockmap той же суммы — mismatch.
    if (!cache.meta.blockMapSha512 || sha512Buffer(blockMapBuffer) !== cache.meta.blockMapSha512)
      return { ok: false, reason: 'cache-blockmap-mismatch', cache };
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
    return { ok: false, reason: 'cache-unreadable' + (e?.code ? ': ' + e.code : ''), cache };
  }
}
module.exports = Object.freeze({
  // HL09-230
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
});
