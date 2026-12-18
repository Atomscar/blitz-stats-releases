// delta-cache-io.js — вынесено из delta-cache.js (ratchet ≤600,
// headroom ≤560: + pruneCache дословно): sha512 файла/буфера,
// строгая форма sha512 и URL meta, отпечаток установщика, сравнение
// safe-версий, fsync/rename, чистка кэша. API delta-cache прежний.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validDateStr } = require('./strict-num230.js');
const { deltaError, noteSwallowedSafe } = require('./delta-blockmap.js');
// JM24-230: FIFO/сокет/устройство не открываем (open/read вешал навсегда).
function assertRegularFile(filePath) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch (e) {
    const code = e && /^[A-Z][A-Z0-9_]{1,31}$/.test(e.code || '') ? e.code : 'cache-unreadable';
    throw deltaError(code, 'файл недоступен (' + code + ')');
  }
  if (!st.isFile()) throw deltaError('cache-unreadable', 'путь не обычный файл');
}
function sha512File(filePath) {
  try {
    assertRegularFile(filePath); // JM24-230
  } catch (e) {
    return Promise.reject(e);
  }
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
  assertRegularFile(filePath); // JM24-230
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
  // FS12-230: канонический base64 64 байт: последний значимый символ
  // несёт 2 бита, pad-биты нулевые — только A/Q/g/w перед '=='.
  return typeof value === 'string' && /^[A-Za-z0-9+/]{85}[AQgw]==$/.test(value);
}

// URL загрузки в meta: https; http — только loopback тестового фида
// (сеть всё равно отрежет http без allowHttp). file:// и прочее —
// meta врёт, кэш недействителен.
function isCacheDownloadUrl(value) {
  // HL01-230: URL длиннее 8 КиБ в meta не живёт: meta перерастала
  // MAX_META_BYTES и кэш сам себя инвалидировал при complete:true.
  if (typeof value !== 'string' || !value || value.length > 8192) return false;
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
  // LQ15-230: null/мусор — null, не сырой TypeError.
  if (typeof buf !== 'string' && !Buffer.isBuffer(buf) && !ArrayBuffer.isView(buf)) return null;
  try {
    return crypto.createHash('sha512').update(buf).digest('base64');
  } catch (e) {
    noteSwallowedSafe(e);
    return null;
  }
}
// AE1b: отпечаток установщика — не один mtime (restore/rsync -a его
// сохраняет): размер+mtime+ctime+dev+ino. ctime нельзя выставить
// utimes, ino меняется при замене файла.
function installerFingerprint(stat) {
  // LQ15-230: null/битый stat — null (parseFingerprint валидирует).
  return parseFingerprint(stat);
}
function fingerprintMatches(fp, stat) {
  // FS14-230: null/бросающий getter — false, не сырой TypeError.
  const a = parseFingerprint(fp);
  const b = parseFingerprint(stat);
  return (
    !!a &&
    !!b &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs &&
    a.dev > 0 &&
    a.ino > 0 && // ПDH2254D16-ZKA02 нулевая идентичность не доказывает тот же файл, нужна полная проверка sha512
    a.dev === b.dev &&
    a.ino === b.ino
  );
}
function parseFingerprint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let fp;
  try {
    fp = {
      size: raw.size,
      mtimeMs: raw.mtimeMs,
      ctimeMs: raw.ctimeMs,
      dev: raw.dev,
      ino: raw.ino,
    };
  } catch (_e) {
    return null;
  }
  // FS13-230: размер/dev/ino — неотрицательные целые, времена —
  // неотрицательные конечные (mtimeMs у stat дробный — это норма).
  const intOk = (v) => Number.isSafeInteger(v) && v >= 0;
  const timeOk = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  return intOk(fp.size) &&
    timeOk(fp.mtimeMs) &&
    timeOk(fp.ctimeMs) &&
    intOk(fp.dev) &&
    intOk(fp.ino)
    ? fp
    : null;
}
// Сравнение safe-версий x.y.z[-pre]: prerelease ниже релиза.
function compareSafeVersions(a, b) {
  // ПBN3: сегменты сравниваем как строки цифр (длина без ведущих
  // нулей, затем лексикографически) — Number терял точность на
  // огромных сегментах; prerelease — по semver: идентификаторы через
  // точку, числовые численно и ниже буквенных, короткий список ниже.
  const cmpNumStr = (x, y) => {
    const xs = x.replace(/^0+(?=\d)/, '');
    const ys = y.replace(/^0+(?=\d)/, '');
    if (xs.length !== ys.length) return xs.length > ys.length ? 1 : -1;
    return xs === ys ? 0 : xs > ys ? 1 : -1;
  };
  const parse = (v) => {
    // JM15-230: не-строка (бросающий toString) и мусорная форма — null,
    // а не «равно» (0): downgrade-check видел мусор равным релизу.
    // FS-P4/EG19-230: сравнение числовое, поэтому ведущие нули в
    // prerelease-id (01 == 1, сравнение идёт дальше) допустимы здесь;
    // строгий isSafeVersion по-прежнему режет их для имён кэша/канала.
    if (typeof v !== 'string' || v.length > 64) return null;
    const m = v.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*))?$/);
    return m ? { n: [m[1], m[2], m[3]], pre: m[4] || null } : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    const c = cmpNumStr(pa.n[i], pb.n[i]);
    if (c !== 0) return c;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre == null) return 1;
  if (pb.pre == null) return -1;
  const xa = pa.pre.split('.');
  const xb = pb.pre.split('.');
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    if (i >= xa.length) return -1;
    if (i >= xb.length) return 1;
    const x = xa[i];
    const y = xb[i];
    if (x === y) continue;
    const xNum = /^\d+$/.test(x);
    const yNum = /^\d+$/.test(y);
    // EG19-230: равные численно id (01 vs 1) — сравниваем дальше, не 0.
    if (xNum && yNum) {
      const c = cmpNumStr(x, y);
      if (c !== 0) return c;
      continue;
    }
    if (xNum) return -1;
    if (yNum) return 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

function fsyncFile(filePath) {
  assertRegularFile(filePath); // JM24-230: тот же FIFO-класс
  // Ф56K: Windows fsyncSync по read-only fd = EPERM (release-build #2
  // not ok 376/393/1917-1919, весь storeCache падал). Файл здесь всегда
  // наш tmp перед rename — открываем 'r+' (запись не делается).
  const fd = fs.openSync(filePath, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function renameOver(tmp, dest) {
  // FS18-230: каталог на месте dest/tmp не уводим в backup молча —
  // это чужие данные, а не старый файл установщика/meta.
  for (const p of [tmp, dest]) {
    try {
      if (fs.lstatSync(p).isDirectory()) {
        const e = new Error('renameOver: путь является каталогом: ' + p);
        e.code = 'EISDIR';
        throw e;
      }
    } catch (e) {
      if (e && e.code === 'EISDIR') throw e;
      if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) throw e;
    }
  }
  try {
    fs.renameSync(tmp, dest);
    return;
  } catch (_e) {
    // Windows: rename поверх существующего может отказать. ПBN9d:
    // dest не удаляем до успеха — уводим его в backup и возвращаем
    // при неудаче второго rename, иначе теряются оба файла.
    let backup = null; // ПDH2254D16-ZKA01 непредсказуемое свободное backup-имя, чужой файл по предсказуемому имени не уничтожается
    for (let i = 0; i < 16 && !backup; i++) {
      const cand = dest + '.rename-bak-' + crypto.randomBytes(8).toString('hex');
      if (!fs.existsSync(cand)) backup = cand;
    }
    if (!backup) throw _e;
    let backedUp = false;
    try {
      fs.renameSync(dest, backup);
      backedUp = true;
    } catch (_e2) {
      /* dest не было — второй rename просто ставит tmp */ noteSwallowedSafe(_e2);
    }
    try {
      fs.renameSync(tmp, dest);
    } catch (e3) {
      if (backedUp) {
        try {
          fs.renameSync(backup, dest);
        } catch (_e4) {
          /* backup остался рядом — данные не потеряны */ noteSwallowedSafe(_e4);
        }
      }
      throw e3;
    }
    if (backedUp) {
      try {
        fs.unlinkSync(backup);
      } catch (_e5) {
        /* backup доберёт следующая чистка/перезапись */ noteSwallowedSafe(_e5);
      }
    }
  }
}
// GA12-230: битая/абсурдная дата или mtime кэша — null, не сырое значение.
function cleanCachedAt(v) {
  // LQ14-230: только строгая ISO-форма; locale-даты (01/02/2026,
  // Jan 2 2026) Date.parse трактовал по движку/зоне — null.
  const m =
    typeof v === 'string'
      ? /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
          v,
        )
      : null;
  if (
    !m ||
    !validDateStr(m[1]) ||
    (m[2] != null && (+m[2] > 23 || +m[3] > 59 || (m[4] != null && +m[4] > 59))) ||
    (m[5] &&
      m[5] !== 'Z' &&
      (+m[5].slice(-2) > 59 ||
        +m[5].slice(1, 3) * 60 + +m[5].slice(-2) > (m[5][0] === '+' ? 840 : 720))) // П28KY28-LB07 время только с зоной -12:00..+14:00, 24:00 не завтра
  )
    return null;
  const t = Date.parse(v);
  const ok = Number.isFinite(t) && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 86400000;
  return ok ? new Date(t).toISOString() : null;
}
const cleanMtimeMs = (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Date.now() + 86400000 ? v : null;

function isSafeVersion(version) {
  // Строго x.y.z[-prerelease]: сегменты prerelease непустые, без хвостовых точек/дефисов — Windows
  // срезает хвостовые точки в именах, и '2.2.8-.' давала имя кэша на диске != ожидаемому. Понижение
  // версии отсекает вызывающий код сравнением с текущей (main.js: compareVersions > APP_VERSION),
  // здесь — только форма.
  if (typeof version !== 'string' || version.length > 64) return false;
  const semverRe =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/; /* DH0026D17-ZKZ03 грамматика установщика/канала */
  const vm = semverRe.exec(version);
  if (!vm) return false;
  return [vm[1], vm[2], vm[3], vm[4] || '0'].every(
    (n) => Number(n) <= 65535,
  ); /* DH0026D17-ZKZ03 капы 65535 */
}
function cacheInstallerName(version) {
  // FV06/GA11-230: без traversal, имя ограничено, null/'' не коллидируют.
  if (isSafeVersion(version)) return 'installer-' + version + '.exe';
  // HL08-230: '~' санитизация литеральных строк не даёт, хэш различает
  // 'a/b' и 'a_b': ''/null/тип не коллидируют с 'invalid-empty' и т.п.
  if (version == null || typeof version !== 'string' || version === '')
    return (
      'installer-invalid~' +
      (version === '' ? 'empty' : version == null ? 'null' : typeof version) +
      '.exe'
    );
  const safe = version.replace(/[^0-9A-Za-z.-]/g, '_').slice(0, 180);
  return (
    'installer-' +
    safe +
    '~' +
    crypto.createHash('sha256').update(version).digest('hex').slice(0, 16) +
    '.exe'
  );
}

// noteSwallowed/attempt (вынесено из delta-cache.js, ratchet ≤600):
// проглоченная ошибка отмечается в диагностике, не молчит.
const noteSwallowed = noteSwallowedSafe; // JM20-230
const attempt = (fn) => {
  // LQ13-230: async fn — rejection подхватывается, не
  // unhandledRejection (краш main при best-effort чистке); ошибка
  // честно отмечается noteSwallowed, секрет в лог не несёт хук.
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      r.then(null, (e) => noteSwallowed(e));
    }
  } catch (e) {
    noteSwallowed(e);
  }
};
// Чистка: временные файлы всегда; установщики/blockmap чужих версий — если keepVersion задан. Подкаталог pending чистится рекурсивно: *.delta-tmp всегда
// (остатки краша), собранные установщики — все, кроме keepVersion. Чужие файлы не трогаем: только наши имена — tmp-(blockmap|installer|meta)-*,
// installer-<safeVersion>.exe(.blockmap) и pending/BlitzStats- Setup-<safeVersion>.exe (ПДКЭШ230: раньше любой tmp-* и installer-1.2.3-...exe
// сносились).
function pruneCache(cacheDir, keepVersionIn) {
  // EG20-230: заданный, но битый keepVersion — ничего не сносим: битая meta не должна стирать весь
  // кэш установщика.
  if (keepVersionIn != null && !isSafeVersion(keepVersionIn)) return [];
  const keepVersion = isSafeVersion(keepVersionIn) ? keepVersionIn : null;
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(cacheDir);
  } catch (_e) {
    return removed;
  }
  for (const name of names) {
    // HL02-230: только наши tmp-имена (pid+hex/legacy timestamp) и
    // rename-bak наших файлов; HL03-230: регистр расширения не важен.
    const isTmp =
      /^tmp-(blockmap|installer|meta)-\d+(-(\d+|[0-9a-f]{16}))?(\.exe|\.json)?$/i.test(name) ||
      /^(installer-.+\.exe(\.blockmap)?|delta-cache\.json)\.rename-bak-(\d+-\d+|[0-9a-f]{16})$/i.test(
        name,
      ) ||
      // DH1426D16-ZDZ05: backup rename и tmp resume — свои имена тоже.
      /^installer-.+\.exe\.prev-tmp(-[0-9a-f]{16})?$/i.test(name) ||
      /^installer-.+\.exe\.delta-tmp\.part\.json\.tmp-[0-9a-f]+$/i.test(name);
    const m = name.match(/^installer-(.+)\.exe(\.blockmap)?$/i);
    const isInstaller = !!(m && isSafeVersion(m[1]));
    if (!isTmp && !isInstaller) continue;
    // FA08: Windows FS case-insensitive — keep-вариант регистра тот же файл.
    if (isInstaller && keepVersion && m[1].toLowerCase() === keepVersion.toLowerCase()) continue;
    // П29PZ29DH2106-PZ08: готовый установщик новее кэша не сносим до
    // усыновления/установки (как .part ПBN2); без keepVersion — тоже.
    if (isInstaller && (!keepVersion || compareSafeVersions(m[1], keepVersion) > 0)) continue;
    try {
      fs.unlinkSync(path.join(cacheDir, name));
      removed.push(name);
    } catch (_e) {
      /* занят — попробуем в следующий раз */ noteSwallowed(_e);
    }
  }

  const pendingDir = path.join(cacheDir, 'pending');
  // AE2a: pending-symlink наружу не ведёт: рекурсия по нему сносила чужие *.delta-tmp/Setup вне
  // кэша.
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
      noteSwallowedSafe(_e);
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        prunePending(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const isDeltaTmp = entry.name.toLowerCase().endsWith('.delta-tmp'); // HL03-230
      const m = entry.name.match(/^BlitzStats-Setup-(.+)\.exe$/i); // HL03-230
      const isSetup = !!(m && isSafeVersion(m[1]));
      // AE5e resume: .part/.part.json сборки чужой версии — мусор, своей (keepVersion) — оставляем
      // для докачки в этой сессии.
      const pm = entry.name.match(/^BlitzStats-Setup-(.+)\.exe\.delta-tmp\.part(\.json)?$/i);
      const isPart = !!(pm && isSafeVersion(pm[1]));
      const isBak = /^BlitzStats-Setup-.+\.exe\.rename-bak-(\d+-\d+|[0-9a-f]{16})$/i.test(
        entry.name,
      ); // ПDH2254D16-ZKA01
      // DH1426D16-ZDZ05: .prev-tmp(-hex) — полный установщик после
      // краша rename; .part.json.tmp-<hex> — tmp resume-состояния.
      const isPrevTmp = /^BlitzStats-Setup-.+\.exe(\.delta-tmp)?\.prev-tmp(-[0-9a-f]{16})?$/i.test(
        entry.name,
      );
      const isResumeTmp = /^BlitzStats-Setup-.+\.exe\.delta-tmp\.part\.json\.tmp-[0-9a-f]+$/i.test(
        entry.name,
      );
      if (!isDeltaTmp && !isSetup && !isPart && !isBak && !isPrevTmp && !isResumeTmp) continue;
      if (isSetup && keepVersion && m[1].toLowerCase() === keepVersion.toLowerCase()) continue;
      if (isSetup && (!keepVersion || compareSafeVersions(m[1], keepVersion) > 0)) continue; // PZ08
      // FV13: .part старше 30 дней — мусор, даже если версия новее кэша: resume такой давности всё
      // равно не сойдётся с каналом, а место (сотни МБ) занимал вечно. Свежий resume не трогаем.
      let partStale = false;
      if (isPart) {
        try {
          partStale = Date.now() - fs.statSync(full).mtimeMs > 30 * 24 * 60 * 60 * 1000;
        } catch (_e) {
          noteSwallowed(_e);
        }
      }
      // ПBN2: .part принадлежит НОВОЙ версии обновления, keepVersion — старая версия кэша: resume
      // новее кэша не сносим при старте, иначе докачка после рестарта никогда не работает.
      if (
        isPart &&
        !partStale &&
        (!keepVersion ||
          pm[1].toLowerCase() === keepVersion.toLowerCase() ||
          compareSafeVersions(pm[1], keepVersion) > 0)
      )
        continue;
      try {
        fs.unlinkSync(full);
        removed.push(path.relative(cacheDir, full));
      } catch (_e) {
        /* занят — попробуем в следующий раз */ noteSwallowed(_e);
      }
    }
  };
  prunePending(pendingDir);
  return removed;
}
module.exports = Object.freeze({
  // HL09-230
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
});
