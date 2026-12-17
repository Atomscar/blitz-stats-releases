// integrity-core2.js — фундамент целостности: пути, симлинки, tmp/backup, sha256, asar.
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
// biome-ignore format: компактно (лимит строк модуля, П28OH28)
const crypto = require('node:crypto');
const { bytesWord } = require('./delta-blockmap-core230.js');
const ASAR_REL = 'resources/app.asar';
const ASAR_PREFIX = ASAR_REL + '/';
function isAsarEntryPath(rel) {
  // CT37-230: не-строка и traversal внутри asar — не запись.
  return (
    typeof rel === 'string' &&
    rel.startsWith(ASAR_PREFIX) &&
    isSafeRelPath(rel.slice(ASAR_PREFIX.length))
  );
}
// Запрещённые Windows имена: 'CON'/'aux.txt' нельзя создать, 'a.txt:ads' — ADS.
const WINDOWS_RESERVED =
  /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i; /* DH1859D16-ZGZ03 CLOCK$ — тот же канон */
function isSafeRelPath(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 512) return false;
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  // Обратный слэш, двоеточие (ADS/диск), управляющие символы и символы,
  // запрещённые Windows в именах, в поставляемых путях не встречаются.
  if (/[\\:<>"|?*]/.test(rel)) return false;
  // KA33-230: одинокий суррогат — не имя файла, а битая строка.
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(rel))
    return false;
  // FW16-230: bidi/Cf/U+2065 в пути — подмена видимого имени файла.
  if (/[\p{Cf}\u2065]/u.test(rel)) return false;
  for (let i = 0; i < rel.length; i++) {
    const code = rel.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return rel.split('/').every((seg) => {
    // KA33-230: лимит сегмента — 255 БАЙТ UTF-8, не символов.
    if (!seg || seg === '.' || seg === '..' || Buffer.byteLength(seg, 'utf8') > 255) return false;
    // Windows молча срезает точку/пробел в конце сегмента: 'file.' и
    // 'file ' адресуют тот же файл, что 'file', — подмена адресации.
    if (seg.endsWith('.') || seg.endsWith(' ') || /^[^~]{1,6}~\d+(\..*)?$/i.test(seg)) return false; // KG18: 8.3-алиас
    // HI12-230: 'aux .txt'/'con .txt' — Windows срезает пробел перед
    // расширением и адресует зарезервированное устройство.
    const base = seg
      .split('.')[0]
      .replace(/[. ]+$/, '')
      .normalize('NFKC'); /* DH1859D16-ZGZ03 полноширинный/COM¹ — то же устройство */
    return !WINDOWS_RESERVED.test(seg) && !WINDOWS_RESERVED.test(base);
  });
}
// target строго внутри root: '..foo' легален, выход — только сегмент '..'.
function isInsideDir(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
function lstatSafe(p, follow) {
  try {
    return follow ? fs.statSync(p) : fs.lstatSync(p);
  } catch (_e) {
    return null;
  }
}
// Симлинк/junction в цепочке target внутри root уводит запись наружу.
function hasSymlinkComponent(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  if (rel === '..' || rel.startsWith('..' + path.sep)) return false;
  // KA21-230: сам корень-симлинк/junction — тоже компонент цепочки.
  const rootSt = lstatSafe(path.resolve(root));
  if (rootSt && rootSt.isSymbolicLink()) return true;
  if (!rel) return false;
  let cur = path.resolve(root);
  for (const seg of rel.split(path.sep)) {
    cur = path.join(cur, seg);
    const st = lstatSafe(cur);
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}
// ПРЕМОНТ230: непредсказуемый tmp + O_EXCL — симлинк запись не перехватит.
function repairTmpPath(target) {
  return target + '.blitz-repair-tmp-' + crypto.randomBytes(8).toString('hex');
}
function writeTmpExclusiveSync(tmp, data) {
  fs.writeFileSync(tmp, data, { flag: 'wx' });
}
function copyTmpExclusiveSync(from, tmp) {
  fs.copyFileSync(from, tmp, fs.constants.COPYFILE_EXCL);
}
// KX03/KX04: тот же файл (путь/hardlink/симлинк, dev+ino) — не цель записи.
function sameFileSync(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (path.resolve(a) === path.resolve(b)) return true;
  const x = lstatSafe(a, true);
  const y = lstatSafe(b, true);
  return !!x && !!y && x.ino !== 0 && x.dev === y.dev && x.ino === y.ino;
}
// ПAP-230: бэкап не следует за подсаженным симлинком, копируем эксклюзивно.
function makeBackupSync(from, backup) {
  if (sameFileSync(from, backup)) throw new Error('repair: бэкап = источник: ' + from);
  const st = lstatSafe(backup);
  if (st) {
    if (st.isDirectory() && !st.isSymbolicLink()) {
      throw new Error('repair: путь бэкапа занят каталогом: ' + backup);
    }
    fs.rmSync(backup, { force: true });
  }
  copyTmpExclusiveSync(from, backup);
}
// Путь target оканчивается сегментами rel (граница журнала/плана). Бэкап:
// plain (staged-план) или с непредсказуемым суффиксом (swap-скрипт).
function isRepairBackupPath(backup, target) {
  if (typeof backup !== 'string' || typeof target !== 'string') return false;
  const bak = path.resolve(backup);
  const plain = path.resolve(target + '.blitz-repair-bak');
  if (bak === plain) return true;
  return bak.startsWith(plain + '-') && /^[0-9a-f]{16}$/.test(bak.slice(plain.length + 1));
}
function pathEndsWithRel(target, rel) {
  if (typeof target !== 'string' || !isSafeRelPath(rel)) return false;
  const t = path.resolve(target).split(path.sep);
  const r = rel.split('/');
  if (t.length < r.length) return false;
  return r.every((seg, i) => t[t.length - r.length + i] === seg);
}
function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function sha256FileSync(filePath) {
  const hash = crypto.createHash('sha256');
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
  return hash.digest('hex');
}
// Потоковый sha256 файла/среза asar: большие exe/dll не грузятся в память.
function sha256FileRange(filePath, start, size) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const opts = {};
    const ranged = start !== undefined || size !== undefined;
    if (ranged) {
      // ПAP-230: срез обязан целиком лежать в существующем файле:
      // короткий/отсутствующий срез — ошибка, а не хэш пустоты.
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) || start < 0 || size < 0) {
        // ПDH1226D16-ZCN03 sweep срез
        return reject(new Error('sha256: недопустимый срез файла'));
      }
      let fileSize;
      try {
        fileSize = fs.statSync(filePath).size;
      } catch (e) {
        return reject(e);
      }
      if (start + size > fileSize) {
        return reject(new Error('sha256: срез выходит за конец файла'));
      }
      if (size === 0) return resolve(sha256Buffer(Buffer.alloc(0)));
      opts.start = start;
      opts.end = start + size - 1;
    }
    let read = 0;
    const rs = fs.createReadStream(filePath, opts);
    rs.on('data', (chunk) => {
      read += chunk.length;
      hash.update(chunk);
    });
    rs.on('error', reject);
    rs.on('end', () => {
      if (ranged && read !== size) {
        return reject(new Error(`sha256: прочитано ${read} ${bytesWord(read)} из ${size}`)); // П28OH28
      }
      resolve(hash.digest('hex'));
    });
  });
}

// ASAR: [u32=4][u32 pickle][u32 payload][u32 длина JSON][JSON+паддинг][данные].
function parseAsarHeader(buf) {
  if (!buf || buf.length < 16) throw new Error('asar: файл слишком мал');
  if (buf.readUInt32LE(0) !== 4) throw new Error('asar: не asar (нет pickle-маркера)');
  const headerSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
  if (headerSize > 4194304 || jsonLen > 4194304)
    throw new Error(
      'asar: заголовок сверх капа',
    ); /* в поставке заголовок на сотни записей, мегабайты заголовка — порча, а не повод выделять память */
  // KA29-230: pickle payload-size обязан сходиться с headerSize и
  // паддингом JSON до 4 байт, а не быть произвольным числом.
  if (buf.readUInt32LE(8) !== headerSize - 4) throw new Error('asar: pickle payload size');
  if (headerSize - 8 !== Math.ceil(jsonLen / 4) * 4) throw new Error('asar: pickle padding');
  // headerSize обязан помещаться в прочитанный буфер/файл: врущий
  // заголовок (64 МБ при файле 100 байт) — порча, а не повод
  // выделять память и считать dataStart за пределами файла.
  if (headerSize < 8 || 8 + headerSize > buf.length) {
    throw new Error('asar: размер заголовка больше файла');
  }
  if (jsonLen > headerSize - 8 || 16 + jsonLen > buf.length) {
    throw new Error('asar: заголовок обрезан');
  }
  let header;
  try {
    header = JSON.parse(buf.toString('utf8', 16, 16 + jsonLen));
  } catch (e) {
    throw new Error('asar: заголовок не JSON (' + (e?.message || 'ошибка разбора') + ')');
  }
  if (
    !header ||
    typeof header !== 'object' ||
    Array.isArray(header) ||
    !header.files ||
    typeof header.files !== 'object' ||
    Array.isArray(header.files)
  ) {
    // HI13-230: files:[] — не список файлов asar.
    throw new Error('asar: заголовок без списка файлов');
  }
  return { header, dataStart: 8 + headerSize };
}
function flattenAsarHeader(header) {
  const out = [];
  const safe = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  };
  const walk = (node, prefix) => {
    // ПBM11: files строкой/массивом — не список файлов, записей не выдумываем.
    // FW16-230: бросающие getter'ы заголовка — пропуск записи, не throw.
    const filesRaw = safe(node, 'files');
    // DH0106D17-ZLN16: битая форма files — ошибка, не пустой список.
    if (!filesRaw || typeof filesRaw !== 'object' || Array.isArray(filesRaw))
      throw new Error('asar: битый список файлов записи');
    const files = filesRaw;
    let names;
    try {
      names = Object.keys(files).sort();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return;
    }
    for (const name of names) {
      const entryRaw = safe(files, name);
      if (!entryRaw || typeof entryRaw !== 'object' || Array.isArray(entryRaw))
        throw new Error('asar: битая запись ' + name); /* DH0106D17-ZLN16 */
      const entry = entryRaw;
      const rel = prefix ? prefix + '/' + name : name;
      // DH0106D17-ZLN16: traversal/разделители — битый asar, не пропуск.
      if (name.includes('/') || name.includes('\\') || !isSafeRelPath(rel))
        throw new Error('asar: небезопасная запись ' + rel);
      if (safe(entry, 'files') !== undefined) {
        if (
          safe(entry, 'files') &&
          typeof safe(entry, 'files') === 'object' &&
          !Array.isArray(safe(entry, 'files'))
        ) {
          walk(entry, rel);
        }
      } else {
        // Отрицательные/нецелые size/offset из битого заголовка не
        // должны уходить в срезы файла: нормализуем к неотрицательным
        // целым (такая запись потом честно не сойдётся с манифестом).
        const sizeRaw = safe(entry, 'size');
        const offsetRaw0 = safe(entry, 'offset');
        const offsetRaw =
          typeof offsetRaw0 === 'string' && /^(0|[1-9]\d*)$/.test(offsetRaw0)
            ? Number(offsetRaw0)
            : offsetRaw0; /* asar offset строкой — канон формата */
        const unpacked230 = safe(entry, 'unpacked') === true;
        // DH0106D17-ZLN16: size/offset обязаны быть точными целыми.
        if (
          !Number.isSafeInteger(sizeRaw) ||
          sizeRaw < 0 ||
          (!unpacked230 && (!Number.isSafeInteger(offsetRaw) || offsetRaw < 0)) ||
          (unpacked230 &&
            offsetRaw !== undefined &&
            (!Number.isSafeInteger(offsetRaw) || offsetRaw < 0))
        )
          throw new Error('asar: битые size/offset записи ' + rel);
        const size = sizeRaw;
        const offset = offsetRaw || 0;
        if (out.length >= 5000) throw new Error('asar: записей сверх капа');
        out.push({
          path: rel,
          size,
          offset,
          unpacked: safe(entry, 'unpacked') === true, // DH1404D16-ZDV10 строка 'false' флаг не включает
          executable: safe(entry, 'executable') === true,
        });
      }
    }
  };
  walk(header, '');
  return out;
}
async function readAsarIndex(asarPath) {
  const fd = await fs.promises.open(asarPath, 'r');
  try {
    const head = Buffer.alloc(16);
    const { bytesRead } = await fd.read(head, 0, 16, 0);
    if (bytesRead < 16) throw new Error('asar: файл слишком мал');
    const headerSize = head.readUInt32LE(4);
    if (headerSize > 4194304) throw new Error('asar: заголовок сверх капа');
    const fileSize = (await fd.stat()).size;
    if (headerSize < 8 || 8 + headerSize > fileSize) {
      throw new Error('asar: размер заголовка больше файла');
    }
    const buf = Buffer.alloc(8 + headerSize);
    await fd.read(buf, 0, buf.length, 0);
    const { header, dataStart } = parseAsarHeader(buf);
    const entries = flattenAsarHeader(header);
    for (const e of entries) {
      // Упакованная запись обязана целиком лежать в файле; срез за
      // EOF дал бы короткий/пустой хэш вместо честной порчи.
      if (!e.unpacked && dataStart + e.offset + e.size > fileSize) {
        throw new Error('asar: запись ' + e.path + ' выходит за конец файла');
      }
    }
    return { header, dataStart, entries };
  } finally {
    await fd.close();
  }
}
// Пересборка asar: entries [{path,size,unpacked,executable,data?,sourcePath?,
// sourceOffset?}], заголовок @electron/asar с integrity (SHA256, блоки 4 МиБ);
// headerTemplate сохраняет порядок ключей/раскладку байт-в-байт.
function openWriteStream(outPath) {
  const ws = fs.createWriteStream(outPath);
  let failure = null;
  let rejectPending = null;
  ws.on('error', (e) => {
    if (!failure) failure = e;
    if (rejectPending) {
      const reject = rejectPending;
      rejectPending = null;
      reject(failure);
    }
  });
  const write = (chunk) =>
    new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      rejectPending = reject;
      ws.write(chunk, (err) => {
        rejectPending = null;
        if (err || failure) reject(err || failure);
        else resolve();
      });
    });
  const close = async () => {
    if (failure) {
      ws.destroy();
      throw failure;
    }
    await new Promise((resolve, reject) => {
      rejectPending = reject;
      ws.end(() => {
        rejectPending = null;
        if (failure) reject(failure);
        else resolve();
      });
    });
  };
  return { ws, write, close, failure: () => failure };
}
const ASAR_BLOCK_SIZE = 4194304;
async function asarEntryIntegrity(entry) {
  const whole = crypto.createHash('sha256');
  const blocks = [];
  let blockHash = crypto.createHash('sha256');
  let blockLen = 0;
  let fed = 0; // KG28: короткий read источника — не усечённый asar
  const feed = (chunk) => {
    whole.update(chunk);
    fed += chunk.length;
    let rest = chunk;
    while (rest.length) {
      const take = Math.min(ASAR_BLOCK_SIZE - blockLen, rest.length);
      blockHash.update(rest.subarray(0, take));
      blockLen += take;
      rest = rest.subarray(take);
      if (blockLen === ASAR_BLOCK_SIZE) {
        blocks.push(blockHash.digest('hex'));
        blockHash = crypto.createHash('sha256');
        blockLen = 0;
      }
    }
  };
  if (entry.data) feed(entry.data);
  else if (entry.unpacked === true) {
    // DH1404D16-ZDV10
    // KG29: unpacked живёт вне asar — integrity не из среза архива.
  } else if (entry.size > 0) {
    const rs = fs.createReadStream(entry.sourcePath, {
      start: entry.sourceOffset,
      end: entry.sourceOffset + entry.size - 1,
    });
    for await (const chunk of rs) feed(chunk);
  }
  if (entry.unpacked !== true && fed !== entry.size)
    // DH1404D16-ZDV10
    throw new Error('asar: источник записи короче заявленного размера ' + entry.path);
  if (blockLen > 0 || blocks.length === 0) blocks.push(blockHash.digest('hex'));
  return { algorithm: 'SHA256', hash: whole.digest('hex'), blockSize: ASAR_BLOCK_SIZE, blocks };
}
// Ключ заголовка без сюрпризов '__proto__' (иначе меняется прототип).
function setHeaderKey(files, key, value) {
  Object.defineProperty(files, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
async function writeAsar(outPath, entries, opts) {
  const o = opts || {};
  const seenPaths = new Set();
  const seenFold = new Set();
  for (const e of entries) {
    if (!isSafeRelPath(e.path)) throw new Error('asar: небезопасный путь записи ' + e.path);
    // ПBM10: A.js/a.js — одна запись на Windows FS.
    if (seenFold.has(foldRelPath(e.path))) throw new Error('asar: дублирующаяся запись ' + e.path);
    seenPaths.add(e.path);
    seenFold.add(foldRelPath(e.path));
    if (!Number.isSafeInteger(e.size) || e.size < 0)
      throw new Error('asar: размер записи ' + e.path); // ПDH1226D16-ZCN03 sweep
    if (e.data && e.data.length !== e.size) throw new Error('asar: размер записи ' + e.path);
    // ПAP-230: источник обязан реально содержать заявленные байты:
    // короткое sourcePath не даёт заголовок на 10 байт при данных на 2.
    if (!e.data && e.unpacked !== true && e.size > 0) {
      // DH1404D16-ZDV10
      // KG29
      if (typeof e.sourcePath !== 'string' || !e.sourcePath)
        throw new Error('asar: нет источника записи ' + e.path);
      if (sameFileSync(outPath, e.sourcePath))
        // KX03: выход не режет источник
        throw new Error('asar: выход совпадает с источником записи ' + e.path);
      const off = e.sourceOffset === undefined ? 0 : e.sourceOffset;
      if (!Number.isInteger(off) || off < 0)
        throw new Error('asar: смещение источника записи ' + e.path);
      let srcSize;
      try {
        srcSize = fs.statSync(e.sourcePath).size;
      } catch (_err) {
        throw new Error('asar: источник записи недоступен ' + e.path);
      }
      if (off + e.size > srcSize)
        throw new Error('asar: источник записи короче заявленного размера ' + e.path);
    }
  }
  // ПAP-230: конфликт файл/каталог ('a' и 'a/b') — заголовок не
  // соберётся честно, отказ до записи.
  for (const p of seenPaths) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (seenFold.has(foldRelPath(parts.slice(0, i).join('/'))))
        // KA22-230: NFC/NFD
        throw new Error('asar: конфликт файл/каталог в записи ' + p);
    }
  }
  // Раскладка данных: исходный порядок (sourceOffset), новые записи — в конец.
  const ordered = entries.slice().sort((a, b) => {
    const ao = typeof a.sourceOffset === 'number' ? a.sourceOffset : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.sourceOffset === 'number' ? b.sourceOffset : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
  const headerRaw = o.headerTemplate ? JSON.parse(JSON.stringify(o.headerTemplate)) : { files: {} };
  const header =
    headerRaw && typeof headerRaw === 'object' && !Array.isArray(headerRaw)
      ? headerRaw
      : { files: {} }; // KG13
  if (!header.files || typeof header.files !== 'object' || Array.isArray(header.files))
    header.files = {};
  // Шаблон даёт порядок ключей, но НЕ состав: записи шаблона, которых
  // нет в entries (ghost после удаления файла), вырезаются, иначе
  // пересобранный asar заявлял бы файл без данных.
  const prune = (node, prefix) => {
    for (const name of Object.keys(node.files)) {
      const rel = prefix ? prefix + '/' + name : name;
      const child = node.files[name];
      if (child && child.files) {
        prune(child, rel);
        if (!Object.keys(child.files).length) delete node.files[name];
      } else if (!seenPaths.has(rel)) {
        delete node.files[name];
      }
    }
  };
  prune(header, '');
  let offset = 0;
  for (const e of ordered) {
    const parts = e.path.split('/');
    let node = header;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!Object.hasOwn(node.files, parts[i])) {
        setHeaderKey(node.files, parts[i], { files: {} });
      }
      node = node.files[parts[i]];
      if (!node.files || typeof node.files !== 'object' || Array.isArray(node.files))
        node.files = {}; // KG13
    }
    const leaf = { size: e.size };
    if (e.unpacked === true)
      leaf.unpacked = true; // DH1404D16-ZDV10
    else {
      leaf.offset = String(offset);
      offset += e.size;
    }
    leaf.integrity = await asarEntryIntegrity(e);
    if (e.executable === true) leaf.executable = true; // DH1404D16-ZDV10
    setHeaderKey(node.files, parts[parts.length - 1], leaf);
  }
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const paddedJsonLen = Math.ceil(json.length / 4) * 4;
  const headerSize = 8 + paddedJsonLen;
  const prefix = Buffer.alloc(8 + headerSize);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(headerSize, 4);
  prefix.writeUInt32LE(4 + paddedJsonLen, 8);
  prefix.writeUInt32LE(json.length, 12);
  json.copy(prefix, 16);
  const out = openWriteStream(outPath);
  try {
    await out.write(prefix);
    for (const e of ordered) {
      if (e.unpacked === true) continue; // DH1404D16-ZDV10
      if (e.data) {
        await out.write(e.data);
      } else if (e.size > 0) {
        const rs = fs.createReadStream(e.sourcePath, {
          start: e.sourceOffset,
          end: e.sourceOffset + e.size - 1,
        });
        for await (const chunk of rs) await out.write(chunk);
      }
    }
    await out.close();
  } catch (e) {
    out.ws.destroy();
    throw e;
  }
  return { entries: ordered.length, bytes: 8 + headerSize + offset };
}

// KA23-230+ПLV3-230: дубли ключей и второй документ — отказ.
function hasDuplicateJsonKeys(text) {
  const stack = [];
  let rootDone = false; // ПLV3-230: второй документ после корня — отказ
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (rootDone) {
      if (!/\s/.test(ch)) return true;
      i++;
      continue;
    } // ПLV3-230
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      let k = j + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      const top = stack[stack.length - 1];
      if (top && top.obj && text[k] === ':') {
        let key;
        try {
          key = JSON.parse(text.slice(i, j + 1));
        } catch {
          key = text.slice(i, j + 1);
        }
        if (top.keys.has(key)) return true;
        top.keys.add(key);
      }
      i = j + 1;
      if (!stack.length) rootDone = true; // ПLV3-230: корневая строка
    } else if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? { obj: true, keys: new Set() } : { obj: false });
      i++;
    } else if (ch === '}' || ch === ']') {
      if (!stack.length) return true; // ПLV3-230: скобка без корня — битый JSON
      stack.pop();
      if (!stack.length) rootDone = true;
      i++; // ПLV3-230: корень закрыт
    } else if (!stack.length && /[A-Za-z0-9+\-.]/.test(ch)) {
      while (i < text.length && /[A-Za-z0-9+\-.]/.test(text[i])) i++; // ПLV3-230: примитив-корень
      rootDone = true;
    } else i++;
  }
  return false;
}
// FD21/KX12: fold пути — NFC+регистр+NTFS-пары long-s/final-sigma/micro (эскейпы: semgrep-парсер).
function foldRelPath(rel) {
  const folded = String(rel).normalize('NFC').toLowerCase();
  const map = { '\u017f': 's', '\u03c2': '\u03c3', '\u00b5': '\u03bc' };
  return folded.replace(/[\u017f\u03c2\u00b5]/g, (c) => map[c]);
}

module.exports = {
  ASAR_REL,
  ASAR_PREFIX,
  isAsarEntryPath,
  isSafeRelPath,
  isInsideDir,
  lstatSafe,
  hasSymlinkComponent,
  repairTmpPath,
  writeTmpExclusiveSync,
  copyTmpExclusiveSync,
  makeBackupSync,
  isRepairBackupPath,
  pathEndsWithRel,
  sha256Buffer,
  sha256FileSync,
  sha256FileRange,
  parseAsarHeader,
  flattenAsarHeader,
  readAsarIndex,
  openWriteStream,
  writeAsar,
  foldRelPath,
  hasDuplicateJsonKeys,
};
