// delta-cache.js — П9 2.2.8: распил delta-update.js без изменения поведения:
// кэш установщика для следующей дельты + sha512 файла.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { CACHE_META_NAME, coerceSize, deltaError, parseBlockMap } = require('./delta-blockmap.js');

function sha512File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
  });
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
    const raw = JSON.parse(fs.readFileSync(path.join(cacheDir, CACHE_META_NAME), 'utf8'));
    if (!raw || !isSafeVersion(raw.version)) return null;
    if (typeof raw.sha512 !== 'string' || !raw.sha512) return null;
    // size строкой ('100') нормализуется; мусор — кэш инвалидируется
    // целиком (null), а не живёт вечно мёртвым с size-mismatch.
    const size = coerceSize(raw.size);
    if (size == null) return null;
    const meta = {
      version: raw.version,
      sha512: raw.sha512,
      size,
      downloadUrl: typeof raw.downloadUrl === 'string' && raw.downloadUrl ? raw.downloadUrl : null,
      cachedAt: typeof raw.cachedAt === 'string' ? raw.cachedAt : null,
    };
    return {
      meta,
      installerPath: path.join(cacheDir, cacheInstallerName(meta.version)),
      blockMapPath: path.join(cacheDir, cacheBlockMapName(meta.version)),
    };
  } catch (e) {
    return null; // нет файла / битый JSON — честный «нет кэша»
  }
}

// Файлы кэша реально на месте и размер установщика совпал с meta.
// populateDeltaCache в main.js раньше делал ранний return по одной
// meta (та же version+sha512), даже если установщик/blockmap удалён, —
// кэш не самолечился до следующего обновления.
function cacheFilesPresent(cache) {
  if (!cache?.meta) return false;
  try {
    const installer = fs.statSync(cache.installerPath);
    const blockMap = fs.statSync(cache.blockMapPath);
    return (
      installer.isFile() &&
      installer.size === cache.meta.size &&
      blockMap.isFile() &&
      blockMap.size > 0
    );
  } catch {
    return false; // файла нет — кэш неполон, надо переписать
  }
}

// Чистка: временные файлы всегда; установщики/blockmap чужих версий —
// если keepVersion задан. Подкаталог pending чистится рекурсивно:
// *.delta-tmp всегда (остатки краша), собранные установщики — все,
// кроме keepVersion. Иначе pending держал бы hardlink каждой версии
// навсегда и кэш рос примерно на размер установщика с обновлением.
// Чужие файлы пользователя не трогаем: только наши имена
// installer-*.exe(.blockmap), tmp-* и pending/BlitzStats-Setup-*.exe.
function pruneCache(cacheDir, keepVersion) {
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(cacheDir);
  } catch (e) {
    return removed;
  }
  for (const name of names) {
    const isTmp = name.startsWith('tmp-');
    const m = name.match(/^installer-(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?)\.exe(\.blockmap)?$/);
    if (!isTmp && !m) continue;
    if (m && keepVersion && m[1] === keepVersion) continue;
    try {
      fs.unlinkSync(path.join(cacheDir, name));
      removed.push(name);
    } catch (e) {
      /* занят — попробуем в следующий раз */
    }
  }

  const pendingDir = path.join(cacheDir, 'pending');
  const prunePending = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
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
      const m = entry.name.match(/^BlitzStats-Setup-(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?)\.exe$/);
      if (!isDeltaTmp && !m) continue;
      if (m && keepVersion && m[1] === keepVersion) continue;
      try {
        fs.unlinkSync(full);
        removed.push(path.relative(cacheDir, full));
      } catch (e) {
        /* занят — попробуем в следующий раз */
      }
    }
  };
  prunePending(pendingDir);
  return removed;
}

// Положить проверенный установщик в кэш. Сначала blockmap и установщик
// (hardlink, если тот же том; иначе копия), метаданные — последними
// атомарной заменой: краш посередине оставляет старый целый кэш.
// После записи чужие версии чистятся — в кэше ровно одна версия.
function storeCache(opts) {
  const o = opts || {};
  if (!isSafeVersion(o.version)) throw deltaError('bad-version', 'битая версия кэша: ' + o.version);
  const cacheSize = coerceSize(o.size);
  if (typeof o.sha512 !== 'string' || !o.sha512 || cacheSize == null) {
    throw deltaError('bad-cache', 'кэшу нужны sha512 и положительный целый размер');
  }
  fs.mkdirSync(o.cacheDir, { recursive: true });
  const stamp = process.pid + '-' + Date.now();
  const installerDest = path.join(o.cacheDir, cacheInstallerName(o.version));
  const blockMapDest = path.join(o.cacheDir, cacheBlockMapName(o.version));
  if (o.blockMapBuffer) {
    const tmp = path.join(o.cacheDir, 'tmp-blockmap-' + stamp);
    fs.writeFileSync(tmp, o.blockMapBuffer);
    fs.renameSync(tmp, blockMapDest);
  }
  if (path.resolve(o.installerPath) !== path.resolve(installerDest)) {
    const tmp = path.join(o.cacheDir, 'tmp-installer-' + stamp + '.exe');
    try {
      fs.linkSync(o.installerPath, tmp);
    } catch (e) {
      fs.copyFileSync(o.installerPath, tmp);
    }
    try {
      fs.renameSync(tmp, installerDest);
    } catch (e) {
      // Windows: rename поверх существующего может отказать.
      try {
        fs.unlinkSync(installerDest);
      } catch (e2) {
        /* не было */
      }
      fs.renameSync(tmp, installerDest);
    }
  }
  const meta = {
    version: o.version,
    sha512: o.sha512,
    size: cacheSize,
    downloadUrl: o.downloadUrl || null,
    cachedAt: new Date().toISOString(),
  };
  const metaTmp = path.join(o.cacheDir, 'tmp-meta-' + stamp + '.json');
  fs.writeFileSync(metaTmp, JSON.stringify(meta, null, 2) + '\n');
  try {
    fs.renameSync(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  } catch (e) {
    try {
      fs.unlinkSync(path.join(o.cacheDir, CACHE_META_NAME));
    } catch (e2) {
      /* не было */
    }
    fs.renameSync(metaTmp, path.join(o.cacheDir, CACHE_META_NAME));
  }
  pruneCache(o.cacheDir, o.version);
  return { meta, installerPath: installerDest, blockMapPath: blockMapDest };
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
    const blockMapBuffer = fs.readFileSync(cache.blockMapPath);
    const blockMap = parseBlockMap(blockMapBuffer);
    if (blockMap.totalSize !== cache.meta.size) {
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
  isSafeVersion,
  cacheInstallerName,
  cacheBlockMapName,
  readCache,
  cacheFilesPresent,
  pruneCache,
  storeCache,
  validateCache,
};
