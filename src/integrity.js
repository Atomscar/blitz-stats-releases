// integrity.js — целостность файлов приложения + целевое восстановление
// (2.2.7, пакет 6в). Чистый модуль без Electron: fs/crypto/zlib/http и
// инжектируемый fetchRange, поэтому тестируется в обычном node
// (tools/integrity.test.cjs). В main.js — только обвязка: таймеры, IPC,
// отчёты ассистенту, перезапуск.
//
// Что покрывает манифест (приказ пользователя: «все файлы до одного»):
//   - КАЖДЫЙ файл каталога установки (exe, dll, pak, locales/**,
//     resources/**, icon.ico, refresh-taskbar-icon.ps1 и т.д.);
//   - КАЖДЫЙ файл внутри resources/app.asar по отдельности
//     (путь вида resources/app.asar/main.js), чтобы повреждённый
//     diagnostics.js назывался поименно, а не «app.asar не сошёлся»;
//   - сам resources/app.asar как файл (ловит порчу заголовка/паддинга,
//     которую пофайловая проверка записей не видит).
// Единственные файлы установки вне манифеста — сам манифест и его
// подпись (их подлинность даёт Ed25519-подпись: правка любого из них
// роняет проверку) и Uninstall.exe (его пишет NSIS уже при установке,
// хэш до установки не существует в принципе). Кэш, store/настройки,
// логи и пользовательские файлы живут в userData, а не в каталоге
// установки, и в манифест не входят — ложных тревог нет.
//
// Подпись: тот же Ed25519-механизм канала обновлений (приватный ключ —
// только секрет CI BLITZ_CHANNEL_SIGNING_KEY, публичный вшит в main.js).
// Встроенный в код хэш манифеста НЕ выбран: манифест генерируется после
// финальной упаковки (минификация, fuses в exe), а код, куда встраивать
// хэш, сам лежит в asar и хэшируется манифестом — круговая зависимость.
// Ed25519 круга не создаёт и заодно позволяет чинить файлы по манифесту,
// которому можно верить.
//
// Честно о границах: это защита от поломок, битых обновлений и случайной
// порчи, а не от владельца ПК (он может заменить и приложение, и
// манифест, и публичный ключ в exe).

// В Electron обычный fs перехватывает пути *.asar (читает архив как
// каталог): хэширование самого app.asar и его записей по срезам через
// него невозможно. original-fs — настоящий fs без перехвата; в обычном
// node его нет, там работает node:fs.
let fs;
try {
  fs = require('original-fs');
} catch (_e) {
  fs = require('node:fs');
}
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const http = require('node:http');
const https = require('node:https');

const MANIFEST_REL = 'resources/integrity-manifest.json';
const MANIFEST_SIG_REL = 'resources/integrity-manifest.json.sig';
const ASAR_REL = 'resources/app.asar';
const ASAR_PREFIX = ASAR_REL + '/';
// Файлы установки, которых законно нет в манифесте (см. шапку).
const MANIFEST_EXEMPT = [MANIFEST_REL, MANIFEST_SIG_REL, 'Uninstall.exe'];
// Ключевые файлы: проверяются первыми при каждом запуске (порядок и
// приоритет, а не сокращение покрытия полной проверки). Список —
// в порядке проверки; отсутствующие в манифесте просто пропускаются.
const KEY_FILES = [
  'Blitz Stats.exe',
  ASAR_REL,
  ASAR_PREFIX + 'main.js',
  ASAR_PREFIX + 'preload.js',
  ASAR_PREFIX + 'diagnostics.js',
  ASAR_PREFIX + 'integrity.js',
  ASAR_PREFIX + 'package.json',
  ASAR_PREFIX + 'renderer/index.html',
  'resources/app-update.yml',
];

function isAsarEntryPath(rel) {
  return rel.startsWith(ASAR_PREFIX);
}
// Имена, запрещённые Windows в любом каталоге (с расширением и без):
// файл 'CON'/'aux.txt' нельзя создать/заменить обычным путём, а
// 'a.txt:ads' — альтернативный поток NTFS, не файл.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
function isSafeRelPath(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 512) return false;
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  // Обратный слэш, двоеточие (ADS/диск), управляющие символы и символы,
  // запрещённые Windows в именах, в поставляемых путях не встречаются.
  if (/[\\:<>"|?*]/.test(rel)) return false;
  for (let i = 0; i < rel.length; i++) {
    const code = rel.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return rel.split('/').every((seg) => {
    if (!seg || seg === '.' || seg === '..' || seg.length > 255) return false;
    // Windows молча срезает точку/пробел в конце сегмента: 'file.' и
    // 'file ' адресуют тот же файл, что 'file', — подмена адресации.
    if (seg.endsWith('.') || seg.endsWith(' ')) return false;
    return !WINDOWS_RESERVED.test(seg);
  });
}
// target строго внутри root. Сегмент '..foo' легален и НЕ выход наружу:
// выход — только сегмент ровно '..' (path.relative даёт '../...' или '..').
function isInsideDir(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
function lstatSafe(p) {
  try {
    return fs.lstatSync(p);
  } catch (_e) {
    return null;
  }
}
// Симлинк/junction в цепочке существующих компонентов target внутри
// root: запись «в каталог установки» через junction ушла бы наружу.
// Несуществующие компоненты пропускаются (их создаст ремонт).
function hasSymlinkComponent(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep)) return false;
  let cur = path.resolve(root);
  for (const seg of rel.split(path.sep)) {
    cur = path.join(cur, seg);
    const st = lstatSafe(cur);
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}
// ПРЕМОНТ230: непредсказуемый tmp + O_EXCL — пред-подсаженный симлинк
// по известному имени *.blitz-repair-tmp запись не перехватит.
function repairTmpPath(target) {
  return target + '.blitz-repair-tmp-' + crypto.randomBytes(8).toString('hex');
}
function writeTmpExclusiveSync(tmp, data) {
  fs.writeFileSync(tmp, data, { flag: 'wx' });
}
function copyTmpExclusiveSync(from, tmp) {
  fs.copyFileSync(from, tmp, fs.constants.COPYFILE_EXCL);
}
// ПAP-230: бэкап по предсказуемому имени не следует за подсаженным
// симлинком: ссылку/старый файл убираем саму по себе (жертва цела),
// копируем эксклюзивно — гонка с подсадкой даст EEXIST, не запись
// сквозь ссылку.
function makeBackupSync(from, backup) {
  const st = lstatSafe(backup);
  if (st) {
    if (st.isDirectory() && !st.isSymbolicLink()) {
      throw new Error('repair: путь бэкапа занят каталогом: ' + backup);
    }
    fs.rmSync(backup, { force: true });
  }
  copyTmpExclusiveSync(from, backup);
}
// Путь target оканчивается сегментами rel (граница журнала/плана).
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
// Потоковый sha256 файла (или среза файла для записи asar): большие
// exe/dll не грузятся в память целиком.
function sha256FileRange(filePath, start, size) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const opts = {};
    const ranged = start !== undefined || size !== undefined;
    if (ranged) {
      // ПAP-230: срез обязан целиком лежать в существующем файле:
      // короткий/отсутствующий срез — ошибка, а не хэш пустоты.
      if (!Number.isInteger(start) || !Number.isInteger(size) || start < 0 || size < 0) {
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
        return reject(new Error('sha256: прочитано ' + read + ' из ' + size + ' байт'));
      }
      resolve(hash.digest('hex'));
    });
  });
}

// ---------- ASAR: чтение заголовка, записи, пересборка ----------
// Формат asar: [uint32=4][uint32 размер pickle заголовка]
// [uint32 размер payload][uint32 длина JSON][JSON, паддинг до 4 байт]
// [данные файлов подряд]. offset записи — от начала данных.
function parseAsarHeader(buf) {
  if (!buf || buf.length < 16) throw new Error('asar: файл слишком мал');
  if (buf.readUInt32LE(0) !== 4) throw new Error('asar: не asar (нет pickle-маркера)');
  const headerSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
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
  if (!header || typeof header !== 'object' || !header.files) {
    throw new Error('asar: заголовок без списка файлов');
  }
  return { header, dataStart: 8 + headerSize };
}
function flattenAsarHeader(header) {
  const out = [];
  const walk = (node, prefix) => {
    const files = (node && node.files) || {};
    for (const name of Object.keys(files).sort()) {
      const entry = files[name] || {};
      const rel = prefix ? prefix + '/' + name : name;
      // ПРЕМОНТ230: traversal/разделители в имени записи asar — запись
      // пропускается целиком (../evil в индекс не попадает).
      if (name.includes('/') || name.includes('\\') || !isSafeRelPath(rel)) continue;
      if (entry.files) walk(entry, rel);
      else {
        // Отрицательные/нецелые size/offset из битого заголовка не
        // должны уходить в срезы файла: нормализуем к неотрицательным
        // целым (такая запись потом честно не сойдётся с манифестом).
        const size = Math.floor(Number(entry.size));
        const offset = Math.floor(Number(entry.offset));
        out.push({
          path: rel,
          size: Number.isFinite(size) && size > 0 ? size : 0,
          offset: Number.isFinite(offset) && offset > 0 ? offset : 0,
          unpacked: !!entry.unpacked,
          executable: !!entry.executable,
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
// Пересборка asar: entries — [{path, size, unpacked, executable,
// data?: Buffer, sourcePath?: string, sourceOffset?: number}].
// Записи с sourcePath копируются срезом из старого asar (без загрузки
// в память), с data — из буфера (докачанные при ремонте файлы).
// Заголовок пишется в формате @electron/asar, включая integrity-блоки
// (SHA256 + блоки по 4 МиБ): пересобранный asar не должен отличаться
// от официального по форме. opts.headerTemplate — заголовок текущего
// asar: порядок ключей и раскладка данных сохраняются, поэтому при
// замене содержимого записей без изменения размеров пересобранный
// asar совпадает с поставленным байт-в-байт.
// Поток записи с честной ошибкой: без слушателя 'error' отказ
// открытия (нет каталога/прав) становится uncaughtException и роняет
// процесс, хотя вызывающий ждёт reject промиса.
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
  const feed = (chunk) => {
    whole.update(chunk);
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
  else if (entry.size > 0) {
    const rs = fs.createReadStream(entry.sourcePath, {
      start: entry.sourceOffset,
      end: entry.sourceOffset + entry.size - 1,
    });
    for await (const chunk of rs) feed(chunk);
  }
  if (blockLen > 0 || blocks.length === 0) blocks.push(blockHash.digest('hex'));
  return { algorithm: 'SHA256', hash: whole.digest('hex'), blockSize: ASAR_BLOCK_SIZE, blocks };
}
// Присвоение ключа заголовка без сюрпризов '__proto__' (обычное
// присваивание меняет прототип объекта, а не добавляет запись).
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
  for (const e of entries) {
    if (!isSafeRelPath(e.path)) throw new Error('asar: небезопасный путь записи ' + e.path);
    if (seenPaths.has(e.path)) throw new Error('asar: дублирующаяся запись ' + e.path);
    seenPaths.add(e.path);
    if (!Number.isInteger(e.size) || e.size < 0) throw new Error('asar: размер записи ' + e.path);
    if (e.data && e.data.length !== e.size) throw new Error('asar: размер записи ' + e.path);
    // ПAP-230: источник обязан реально содержать заявленные байты:
    // короткое sourcePath не даёт заголовок на 10 байт при данных на 2.
    if (!e.data && e.size > 0) {
      if (typeof e.sourcePath !== 'string' || !e.sourcePath)
        throw new Error('asar: нет источника записи ' + e.path);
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
      if (seenPaths.has(parts.slice(0, i).join('/')))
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
  const header = o.headerTemplate ? JSON.parse(JSON.stringify(o.headerTemplate)) : { files: {} };
  if (!header.files || typeof header.files !== 'object') header.files = {};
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
      if (!node.files) node.files = {};
    }
    const leaf = { size: e.size };
    if (e.unpacked) leaf.unpacked = true;
    else {
      leaf.offset = String(offset);
      offset += e.size;
    }
    leaf.integrity = await asarEntryIntegrity(e);
    if (e.executable) leaf.executable = true;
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
      if (e.unpacked) continue;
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
// ---------- Манифест: сборка, подпись, валидация ----------
function walkInstallDir(appDir) {
  const out = [];
  const walk = (dir, prefix) => {
    let names;
    try {
      names = fs.readdirSync(dir).sort();
    } catch (_e) {
      return;
    }
    for (const name of names) {
      const full = path.join(dir, name);
      const rel = prefix ? prefix + '/' + name : name;
      let st;
      try {
        st = fs.lstatSync(full);
      } catch (_e) {
        continue;
      }
      if (st.isDirectory() && !st.isSymbolicLink()) walk(full, rel);
      // (junction на Windows lstat может показать и каталогом, и
      // симлинком одновременно — за ним не ходим никогда.)
      // Симлинки/junction и прочее не-файлы тоже перечисляются (не
      // следуя за ними): extra-скан обязан называть их лишними, а не
      // делать невидимыми. В поставке их быть не должно.
      else out.push(rel);
    }
  };
  walk(appDir, '');
  return out;
}
// Собирает ВСЕ поставляемые файлы: каталог установки целиком плюс
// каждая упакованная запись asar. extraFiles — файлы, которые NSIS
// докладывает в каталог установки не из win-unpacked
// ([{src: абсолютный путь, dest: 'icon.ico'}]).
async function collectShippedFiles(appDir, extraFiles) {
  const entries = [];
  const seen = new Set();
  const addFile = async (rel, fullPath) => {
    if (MANIFEST_EXEMPT.indexOf(rel) !== -1 || seen.has(rel)) return;
    if (!isSafeRelPath(rel)) throw new Error('манифест: небезопасный путь поставки ' + rel);
    const lst = fs.lstatSync(fullPath);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      // Симлинк/junction в поставке хэшировался бы по цели и уехал бы
      // пользователям как обычный файл: сборка падает честно.
      throw new Error('манифест: в поставке не обычный файл (симлинк?): ' + rel);
    }
    seen.add(rel);
    const st = lst;
    entries.push({
      path: rel,
      size: st.size,
      sha256: await sha256FileRange(fullPath),
      source: { type: 'file', fullPath },
    });
  };
  for (const rel of walkInstallDir(appDir)) {
    await addFile(rel, path.join(appDir, rel));
  }
  for (const extra of extraFiles || []) {
    await addFile(extra.dest, extra.src);
  }
  const asarPath = path.join(appDir, ASAR_REL);
  if (fs.existsSync(asarPath)) {
    const index = await readAsarIndex(asarPath);
    for (const e of index.entries) {
      if (e.unpacked) {
        // ПAP-230: unpacked-запись обязана существовать файлом в
        // app.asar.unpacked и попасть в манифест: отсутствующий
        // native-модуль не должен давать зелёную проверку.
        const rel = 'resources/app.asar.unpacked/' + e.path;
        if (!seen.has(rel)) {
          const full = path.join(appDir, rel);
          const st = lstatSafe(full);
          if (!st?.isFile() || st.isSymbolicLink() || st.size !== e.size) {
            throw new Error('манифест: unpacked-файл отсутствует или изменён: ' + rel);
          }
          await addFile(rel, full);
        }
        continue;
      }
      const rel = ASAR_PREFIX + e.path;
      if (seen.has(rel)) continue;
      seen.add(rel);
      entries.push({
        path: rel,
        size: e.size,
        sha256: await sha256FileRange(asarPath, index.dataStart + e.offset, e.size),
        source: { type: 'asar', asarPath, entry: e, dataStart: index.dataStart },
      });
    }
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return entries;
}
function buildManifest(version, shippedEntries, generatedAt, opts) {
  const o = opts || {};
  // null-прототип: файл '__proto__' обязан сохраниться записью, а не
  // молча поменять прототип объекта и исчезнуть из манифеста.
  const files = Object.create(null);
  for (const e of shippedEntries) files[e.path] = { size: e.size, sha256: e.sha256 };
  const manifest = {
    app: 'blitz-stats',
    kind: 'integrity-manifest',
    version: String(version || ''),
    generatedAt: generatedAt || new Date().toISOString(),
    files,
  };
  // Необязательные TUF-поля (формат не ломают: старые клиенты их
  // игнорируют, подпись покрывает их как часть байтов). sequence —
  // монотонный номер манифеста, expiresAt — срок, после которого
  // манифест нельзя принимать как свежий. По умолчанию НЕ ставятся:
  // срок у манифеста конкретной версии превратил бы старую, но целую
  // установку в вечно красную.
  if (Number.isInteger(o.sequence) && o.sequence >= 0) manifest.sequence = o.sequence;
  if (o.expiresAt) manifest.expiresAt = String(o.expiresAt);
  return manifest;
}
function serializeManifest(manifest) {
  return Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
function parseManifest(bytes) {
  let m;
  try {
    m = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch (e) {
    throw new Error('манифест целостности не JSON (' + (e?.message || 'ошибка разбора') + ')');
  }
  if (!m || m.app !== 'blitz-stats' || m.kind !== 'integrity-manifest') {
    throw new Error('не манифест целостности Blitz Stats');
  }
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+/.test(m.version)) {
    throw new Error('манифест без версии');
  }
  if (!m.files || typeof m.files !== 'object' || Array.isArray(m.files)) {
    throw new Error('манифест без списка файлов');
  }
  if (!Object.keys(m.files).length) {
    // Пустой манифест с валидной подписью дал бы «всё цело» при
    // непроверенной установке: это не манифест, а дыра.
    throw new Error('манифест с пустым списком файлов');
  }
  if (m.sequence != null && (!Number.isInteger(m.sequence) || m.sequence < 0)) {
    throw new Error('манифест: sequence');
  }
  for (const field of ['generatedAt', 'expiresAt']) {
    if (m[field] != null && Number.isNaN(Date.parse(String(m[field])))) {
      throw new Error('манифест: ' + field);
    }
  }
  if (m.generatedAt && m.expiresAt && Date.parse(m.expiresAt) <= Date.parse(m.generatedAt)) {
    throw new Error('манифест: expiresAt не позже generatedAt');
  }
  for (const rel of Object.keys(m.files)) {
    const f = m.files[rel] || {};
    if (!isSafeRelPath(rel)) throw new Error('манифест: небезопасный путь ' + rel);
    if (!Number.isInteger(f.size) || f.size < 0) throw new Error('манифест: размер ' + rel);
    if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      throw new Error('манифест: sha256 ' + rel);
    }
  }
  return m;
}
function signManifest(bytes, privateKeyPem) {
  const key = crypto.createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('ключ подписи не Ed25519');
  return crypto.sign(null, Buffer.from(bytes), key).toString('base64');
}
function verifyManifestSignature(bytes, signatureB64, publicKeyPem) {
  if (!publicKeyPem) return { ok: false, reason: 'no-key' };
  if (!signatureB64 || !String(signatureB64).trim()) return { ok: false, reason: 'no-signature' };
  try {
    const key = crypto.createPublicKey(publicKeyPem);
    const ok = crypto.verify(
      null,
      Buffer.from(bytes),
      key,
      Buffer.from(String(signatureB64).trim(), 'base64'),
    );
    return { ok, reason: ok ? null : 'bad-signature' };
  } catch (e) {
    return { ok: false, reason: 'verify-error', message: String((e && e.message) || e) };
  }
}

// Срок/монотонность манифеста (TUF-стиль, где применимо): проверяется
// только то, что манифест сам заявляет и что вызывающий знает.
// Старый манифест без sequence/expiresAt не наказывается — формат не
// ломается; откат sequence ниже уже виденного — отказ (replay старого
// подписанного манифеста поверх нового).
function checkManifestFreshness(manifest, opts) {
  const o = opts || {};
  const m = manifest || {};
  const issues = [];
  if (o.appVersion && String(m.version || '') !== String(o.appVersion)) {
    issues.push('manifest-version-mismatch');
  }
  if (m.expiresAt) {
    // ПРЕМОНТ230: битое now/expiresAt — fail-closed, а не пропуск срока.
    const now =
      o.now == null ? Date.now() : typeof o.now === 'number' ? o.now : Date.parse(String(o.now));
    const exp = Date.parse(String(m.expiresAt));
    if (!Number.isFinite(now) || !Number.isFinite(exp)) {
      issues.push('manifest-freshness-unknown');
    } else if (exp <= now) {
      issues.push('manifest-expired');
    }
  }
  if (
    Number.isInteger(m.sequence) &&
    Number.isInteger(o.lastSeenSequence) &&
    m.sequence < o.lastSeenSequence
  ) {
    issues.push('manifest-sequence-regressed');
  }
  return { ok: issues.length === 0, issues };
}

// ---------- Проверка установки по манифесту ----------
// mode 'key' — только ключевые файлы (быстрая проверка при запуске);
// mode 'full' — все файлы манифеста + поиск лишних файлов.
// Порядок всегда: ключевые первыми, остальные по алфавиту.
// onProgress({done, total, path}) — для прогресса ручной кнопки.
// Проверка фоновая: между файлами отдаём event loop (setImmediate),
// запуск приложения не блокируется.
async function verifyInstall(opts) {
  const o = opts || {};
  const appDir = o.appDir;
  const manifest = o.manifest || { files: {} };
  if (!manifest.files || typeof manifest.files !== 'object') manifest.files = {};
  const mode = o.mode === 'key' ? 'key' : 'full';
  const allPaths = Object.keys(manifest.files);
  const keyPaths = KEY_FILES.filter((p) => Object.hasOwn(manifest.files, p));
  // Пустой манифест и key-режим без единого ключевого файла не имеют
  // права быть зелёными: проверено ноль — целостность не подтверждена.
  const issues = checkManifestFreshness(manifest, o).issues;
  if (!allPaths.length) issues.push('empty-manifest');
  else if (mode === 'key' && !keyPaths.length) issues.push('no-key-files');
  const rest = allPaths.filter((p) => keyPaths.indexOf(p) === -1).sort();
  const ordered = mode === 'key' ? keyPaths : keyPaths.concat(rest);
  const signature = o.manifestBytes
    ? verifyManifestSignature(o.manifestBytes, o.signatureB64, o.publicKeyPem)
    : { ok: false, reason: 'no-manifest-bytes' };
  const bad = [];
  let asarIndex = null;
  let asarIndexError = null;
  const getAsarIndex = async () => {
    if (asarIndex || asarIndexError) return asarIndex;
    try {
      asarIndex = await readAsarIndex(path.join(appDir, ASAR_REL));
    } catch (e) {
      asarIndexError = e;
    }
    return asarIndex;
  };
  let done = 0;
  for (const rel of ordered) {
    const want = manifest.files[rel];
    let actual = null;
    let reason = null;
    try {
      if (isAsarEntryPath(rel)) {
        const idx = await getAsarIndex();
        if (!idx) reason = 'missing';
        else {
          const entry = idx.entries.find((e) => ASAR_PREFIX + e.path === rel);
          if (!entry || entry.unpacked) reason = 'missing';
          else if (entry.size !== want.size) reason = 'mismatch';
          else {
            actual = await sha256FileRange(
              path.join(appDir, ASAR_REL),
              idx.dataStart + entry.offset,
              entry.size,
            );
          }
        }
      } else {
        const full = path.join(appDir, rel);
        const st = lstatSafe(full);
        // Симлинк/junction вместо поставляемого файла: хэш цели мог
        // бы сойтись, но файл установки подменён ссылкой наружу.
        if (st && st.isSymbolicLink()) reason = 'symlink';
        else if (!st || !st.isFile()) reason = 'missing';
        else if (st.size !== want.size) reason = 'mismatch';
        else actual = await sha256FileRange(full);
      }
    } catch (_e) {
      reason = 'unreadable';
    }
    if (!reason && actual !== want.sha256) reason = 'mismatch';
    if (reason) bad.push({ path: rel, reason, expected: want.sha256, actual });
    done += 1;
    if (typeof o.onProgress === 'function') {
      try {
        o.onProgress({ done, total: ordered.length, path: rel });
      } catch (_e) {
        /* прогресс не должен ронять проверку */
      }
    }
    if (done % 16 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  // Лишние файлы: в каталоге установки / в asar, но не в манифесте
  // (кроме exempt). Пользовательские данные сюда не попадают: они в
  // userData. Временные файлы ремонта (*.blitz-repair-tmp) — свои.
  const extra = [];
  if (mode === 'full') {
    const known = new Set(allPaths.concat(MANIFEST_EXEMPT));
    for (const rel of walkInstallDir(appDir)) {
      if (!known.has(rel) && !/\.blitz-repair-tmp-[0-9a-f]{16}$/.test(rel)) extra.push(rel);
    }
    const idx = await getAsarIndex();
    if (idx) {
      for (const e of idx.entries) {
        if (e.unpacked) continue;
        const rel = ASAR_PREFIX + e.path;
        if (!known.has(rel)) extra.push(rel);
      }
    }
    extra.sort();
  }
  // Контейнер app.asar отличается от поставленного, но каждая запись
  // внутри совпадает с манифестом и лишних/пропавших нет: это
  // пересобранный при ремонте asar (другая раскладка), а не порча.
  // Честное предупреждение вместо вечного провала; битая запись при
  // этом всё равно называется поименно выше.
  let containerDiffers = false;
  const containerBadAt = bad.findIndex((b) => b.path === ASAR_REL);
  if (
    containerBadAt !== -1 &&
    bad[containerBadAt].reason === 'mismatch' &&
    bad.length === 1 &&
    !extra.some(isAsarEntryPath) &&
    mode === 'full'
  ) {
    containerDiffers = true;
    bad.splice(containerBadAt, 1);
  }
  return {
    // ПРЕМОНТ230: лишние файлы (evil.dll) роняют ok, а не только warn.
    ok: signature.ok && bad.length === 0 && issues.length === 0 && extra.length === 0,
    issues,
    containerDiffers,
    mode,
    version: manifest.version || '',
    signature,
    total: allPaths.length,
    checked: ordered.length,
    bad,
    extra,
    checkedAt: new Date().toISOString(),
  };
}
function integrityDetail(result) {
  if (!result) return { status: 'skip', detail: 'Проверка целостности ещё не выполнялась.' };
  // ПРЕМОНТ230: нет объекта signature — подпись не подтверждена, не ok.
  if (!result.signature || !result.signature.ok) {
    const why =
      !result.signature || result.signature.reason === 'no-signature'
        ? 'подпись манифеста отсутствует'
        : result.signature.reason === 'no-key'
          ? 'публичный ключ подписи не настроен'
          : 'подпись манифеста не сходится — манифест повреждён или подменён';
    return { status: 'fail', detail: 'Целостность не подтверждена: ' + why + '.' };
  }
  const issues = result.issues || [];
  if (issues.includes('empty-manifest') || !result.total || !result.checked) {
    return {
      status: 'fail',
      detail:
        'Целостность не подтверждена: манифест пуст или проверка не охватила ни одного файла.',
    };
  }
  if (issues.includes('no-key-files')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: в манифесте нет ключевых файлов для быстрой проверки.',
    };
  }
  if (issues.includes('manifest-expired')) {
    return { status: 'fail', detail: 'Целостность не подтверждена: срок манифеста истёк.' };
  }
  if (issues.includes('manifest-version-mismatch')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: манифест от другой версии приложения.',
    };
  }
  if (issues.includes('manifest-sequence-regressed')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: манифест старше уже виденного (откат).',
    };
  }
  // ПAP-230: любое оставшееся issue (свежесть неизвестна и пр.) —
  // не ok: зелёный статус при неподтверждённой свежести врёт.
  if (issues.length) {
    return {
      status: 'fail',
      detail:
        'Целостность не подтверждена: манифест не прошёл проверку (' + issues.join(', ') + ').',
    };
  }
  if (result.bad && result.bad.length) {
    const names = result.bad.slice(0, 5).map((b) => b.path);
    const more = result.bad.length > 5 ? ' и ещё ' + (result.bad.length - 5) : '';
    return {
      status: 'fail',
      detail:
        'Повреждено или отсутствует файлов: ' +
        result.bad.length +
        ' из ' +
        result.total +
        ' (' +
        names.join(', ') +
        more +
        '). Нажмите «Проверить целостность» и восстановите файлы.',
    };
  }
  // ПAP-230: лишние файлы не прячутся за containerDiffers — ветка
  // extra ниже называет их поименно и упоминает контейнер.
  if (result.containerDiffers && !(result.extra && result.extra.length)) {
    return {
      status: 'warn',
      detail:
        'Все ' +
        result.total +
        ' файлов совпадают с манифестом, но контейнер app.asar отличается от поставленного ' +
        '(пересобран при восстановлении) — содержимое целое.',
    };
  }
  if (result.extra && result.extra.length) {
    // ПР п.9: известные остатки прошлых версий (установщик поверх
    // не чистил каталог) называются честно и отдельно от чужих
    // файлов; установщик 2.2.8 удаляет их перед копированием.
    let legacy = [];
    try {
      const Pr228 = require('./pr228.js');
      legacy = result.extra.filter((rel) => Pr228.isKnownLegacyExtra(rel));
    } catch (_e) {
      /* классификация best-effort */
    }
    if (legacy.length === result.extra.length) {
      return {
        status: 'warn',
        detail:
          'Все ' +
          result.total +
          ' файлов приложения совпадают с манифестом. ' +
          'В каталоге остались файлы прошлых версий: ' +
          legacy.join(', ') +
          ' — они не используются и уберутся при следующем обновлении приложения.',
      };
    }
    return {
      status: 'warn',
      detail:
        'Все ' +
        result.total +
        ' файлов приложения на месте и совпадают, но в каталоге приложения есть лишние файлы: ' +
        result.extra.slice(0, 5).join(', ') +
        (result.extra.length > 5 ? ' и ещё ' + (result.extra.length - 5) : '') +
        '.' +
        (result.containerDiffers
          ? ' Контейнер app.asar при этом отличается от поставленного (пересобран при восстановлении).'
          : ''),
    };
  }
  // ПAP-230: ok=false без названной причины — не зелёный статус.
  if (result.ok === false) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: проверка завершилась с ошибкой.',
    };
  }
  if (result.mode === 'key' && result.checked < result.total) {
    // Быстрая проверка не обещает полную: названы именно ключевые.
    return {
      status: 'ok',
      detail:
        'Проверены ключевые файлы: ' +
        result.checked +
        ' из ' +
        result.total +
        ' в манифесте — ключевые на месте, хэши и подпись манифеста сходятся. ' +
        'Полная проверка — кнопкой «Проверить целостность».',
    };
  }
  return {
    status: 'ok',
    detail:
      'Проверено файлов: ' +
      result.checked +
      ' из ' +
      result.total +
      ' — все на месте, хэши и подпись манифеста сходятся.',
  };
}

// ---------- Ремонтный zip: запись при сборке ----------
// Каждая запись сжимается deflate независимо: клиент докачивает по
// Range только записи битых файлов, а не весь архив. Локальные
// заголовки пишутся с data descriptor (размеры — в central directory),
// чтобы сжимать потоком и не держать exe целиком в памяти.
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf, crc) {
  let c = (crc || 0) ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function entrySourceStream(entry) {
  if (entry.data) return require('node:stream').Readable.from([entry.data]);
  const src = entry.source;
  if (src.type === 'asar') {
    if (entry.size === 0) return require('node:stream').Readable.from([]);
    return fs.createReadStream(src.asarPath, {
      start: src.dataStart + src.entry.offset,
      end: src.dataStart + src.entry.offset + entry.size - 1,
    });
  }
  return fs.createReadStream(src.fullPath);
}
async function writeRepairZip(outPath, shippedEntries) {
  // Сам app.asar в zip НЕ кладётся: клиент пересобирает его из записей
  // (битые докачиваются по отдельности), а целый asar удвоил бы размер
  // ассета. В манифесте app.asar при этом покрыт как файл.
  shippedEntries = shippedEntries.filter((e) => e.path !== ASAR_REL);
  const seenZipPaths = new Set();
  for (const e of shippedEntries) {
    if (!isSafeRelPath(e.path)) throw new Error('repair-zip: небезопасный путь записи ' + e.path);
    // ПAP-230: дубликат пути собственный парсер zip потом отклоняет —
    // отказ при сборке, а не битый ремонтный архив.
    if (seenZipPaths.has(e.path)) throw new Error('repair-zip: дублирующаяся запись ' + e.path);
    seenZipPaths.add(e.path);
    if (!Number.isInteger(e.size) || e.size < 0)
      throw new Error('repair-zip: размер записи ' + e.path);
    if (e.data && e.data.length !== e.size) throw new Error('repair-zip: размер записи ' + e.path);
  }
  const out = openWriteStream(outPath);
  let pos = 0;
  const write = (chunk) => {
    pos += chunk.length;
    return out.write(chunk);
  };
  const central = [];
  try {
    for (const entry of shippedEntries) {
      const nameBuf = Buffer.from(entry.path, 'utf8');
      const localOffset = pos;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4); // version needed (deflate + descriptor)
      local.writeUInt16LE(0x0808, 6); // UTF-8 names + data descriptor
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt16LE(nameBuf.length, 26);
      await write(local);
      await write(nameBuf);
      let crc = 0;
      let compressed = 0;
      let uncompressed = 0;
      const deflate = zlib.createDeflateRaw({ level: 6 });
      const source = entrySourceStream(entry);
      const pumped = (async () => {
        for await (const chunk of deflate) {
          compressed += chunk.length;
          await write(chunk);
        }
      })();
      for await (const chunk of source) {
        crc = crc32(chunk, crc);
        uncompressed += chunk.length;
        if (!deflate.write(chunk)) {
          await new Promise((resolve) => deflate.once('drain', resolve));
        }
      }
      deflate.end();
      await pumped;
      if (uncompressed !== entry.size) {
        throw new Error('repair-zip: размер ' + entry.path + ' изменился при сборке');
      }
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(compressed, 8);
      descriptor.writeUInt32LE(uncompressed, 12);
      await write(descriptor);
      central.push({ entry, nameBuf, crc, compressed, uncompressed, localOffset });
    }
    const cdStart = pos;
    for (const c of central) {
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt16LE(20, 6);
      head.writeUInt16LE(0x0808, 8);
      head.writeUInt16LE(8, 10);
      head.writeUInt32LE(c.crc, 16);
      head.writeUInt32LE(c.compressed, 20);
      head.writeUInt32LE(c.uncompressed, 24);
      head.writeUInt16LE(c.nameBuf.length, 28);
      head.writeUInt32LE(c.localOffset, 42);
      await write(head);
      await write(c.nameBuf);
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(central.length, 8);
    eocd.writeUInt16LE(central.length, 10);
    eocd.writeUInt32LE(pos - cdStart, 12);
    eocd.writeUInt32LE(cdStart, 16);
    await write(eocd);
    await out.close();
  } catch (e) {
    out.ws.destroy();
    throw e;
  }
  return { entries: central.length, bytes: pos };
}
function parseZipCentralDirectory(buf, baseOffset) {
  // buf — хвост архива или весь архив; baseOffset — файловое смещение
  // buf[0] (0 для целого архива). Кандидат EOCD принимается, только
  // если сходится вся геометрия: комментарий ровно до конца буфера,
  // central directory заканчивается ровно там, где начинается EOCD,
  // а заявленное число записей помещается в размер каталога. Иначе
  // фальшивый EOCD, дописанный в хвост/комментарий, уводил бы разбор.
  const base = Number.isInteger(baseOffset) && baseOffset > 0 ? baseOffset : 0;
  // Проход 1 — строгий (комментарий ровно до конца буфера: настоящий
  // хвост файла). Проход 2 — только геометрия: после настоящего EOCD
  // дописан мусор/фальшивый EOCD, настоящий всё равно находится, а
  // фальшивый геометрией не сходится и не выбирается ни в одном.
  for (const strictComment of [true, false]) {
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) !== 0x06054b50) continue;
      const commentLen = buf.readUInt16LE(i + 20);
      if (strictComment && i + 22 + commentLen !== buf.length) continue;
      const count = buf.readUInt16LE(i + 10);
      const countDisk = buf.readUInt16LE(i + 8);
      const cdSize = buf.readUInt32LE(i + 12);
      const cdOffset = buf.readUInt32LE(i + 16);
      if (countDisk !== count) continue;
      if (cdOffset + cdSize !== base + i) continue;
      if (count === 0 ? cdSize !== 0 : cdSize < count * 46) continue;
      return { count, cdSize, cdOffset, eocdAt: i };
    }
  }
  throw new Error('repair-zip: не найден конец архива (EOCD)');
}
function parseZipEntries(cdBuf, expectedCount) {
  const entries = new Map();
  let p = 0;
  while (p + 46 <= cdBuf.length && cdBuf.readUInt32LE(p) === 0x02014b50) {
    const method = cdBuf.readUInt16LE(p + 10);
    const crc = cdBuf.readUInt32LE(p + 16);
    const compressed = cdBuf.readUInt32LE(p + 20);
    const uncompressed = cdBuf.readUInt32LE(p + 24);
    const nameLen = cdBuf.readUInt16LE(p + 28);
    const extraLen = cdBuf.readUInt16LE(p + 30);
    const commentLen = cdBuf.readUInt16LE(p + 32);
    const localOffset = cdBuf.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > cdBuf.length) {
      throw new Error('repair-zip: запись каталога выходит за его пределы');
    }
    const name = cdBuf.toString('utf8', p + 46, p + 46 + nameLen);
    // ПРЕМОНТ230: traversal в имени и неподдерживаемый метод сжатия —
    // отказ на разборе каталога, а не при записи файла.
    if (!isSafeRelPath(name)) throw new Error('repair-zip: небезопасное имя записи ' + name);
    if (method !== 0 && method !== 8) {
      throw new Error('repair-zip: неподдерживаемый метод сжатия ' + method + ' записи ' + name);
    }
    if (entries.has(name)) throw new Error('repair-zip: дублирующаяся запись ' + name);
    entries.set(name, { name, method, crc, compressed, uncompressed, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (expectedCount != null && entries.size !== expectedCount) {
    throw new Error(
      'repair-zip: каталог архива неполон (' + entries.size + ' из ' + expectedCount + ')',
    );
  }
  return entries;
}

// ---------- Докачка битых файлов single-range запросами ----------
// Проверено на реальном ассете v2.2.6: GitHub Releases отдаёт
// single-range (HTTP 206) и НЕ отдаёт multi-range (501). Поэтому
// каждый кусок — отдельный запрос с одним Range. Ответ 200 вместо
// 206 = range недоступен: честный отказ, дальше — полная переустановка.
function defaultFetchRange(url, start, end) {
  const expected = end - start + 1;
  return new Promise((resolve, reject) => {
    const attempt = (currentUrl, redirectsLeft) => {
      const lib = currentUrl.startsWith('https:') ? https : http;
      const req = lib.get(
        currentUrl,
        { headers: { Range: 'bytes=' + start + '-' + end, 'User-Agent': 'BlitzStats-Repair' } },
        (res) => {
          if (
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location &&
            redirectsLeft > 0
          ) {
            res.resume();
            attempt(new URL(res.headers.location, currentUrl).toString(), redirectsLeft - 1);
            return;
          }
          if (res.statusCode !== 206) {
            // Не 206 — тело не качаем: сервер, игнорирующий Range,
            // отдал бы весь ремонтный zip (~сотни МБ) в память до отказа.
            // Статус честно уходит наверх, отказ — в fetchRangeChecked.
            res.destroy();
            resolve({ status: res.statusCode, buffer: Buffer.alloc(0), total: null });
            return;
          }
          const chunks = [];
          let received = 0;
          let settled = false;
          res.on('data', (c) => {
            received += c.length;
            if (received > expected) {
              // Ответ больше запрошенного диапазона: обрываем, а не
              // копим в RAM до конца загрузки.
              if (!settled) {
                settled = true;
                const err = new Error(
                  'Range-ответ больше запрошенного: уже ' + received + ' из ' + expected + ' байт',
                );
                err.code = 'range-too-large';
                reject(err);
              }
              req.destroy();
              return;
            }
            chunks.push(c);
          });
          res.on('error', (e) => {
            if (!settled) {
              settled = true;
              reject(e);
            }
          });
          res.on('end', () => {
            if (settled) return;
            settled = true;
            const range = String(res.headers['content-range'] || '');
            const m = range.match(/bytes\s+\d+-\d+\/(\d+)/);
            resolve({
              status: res.statusCode,
              buffer: Buffer.concat(chunks),
              total: m ? Number(m[1]) : null,
            });
          });
        },
      );
      req.setTimeout(60000, () => req.destroy(new Error('repair: таймаут загрузки')));
      req.on('error', reject);
    };
    attempt(url, 5);
  });
}
async function fetchRangeChecked(fetchRange, url, start, end) {
  const r = await fetchRange(url, start, end);
  if (r.status === 200) {
    const err = new Error('сервер не отдаёт Range (HTTP 200 вместо 206)');
    err.code = 'range-unavailable';
    throw err;
  }
  if (r.status !== 206) {
    const err = new Error('Range-запрос отклонён: HTTP ' + r.status);
    err.code = 'range-http-' + r.status;
    throw err;
  }
  if (r.buffer.length !== end - start + 1) {
    const err = new Error(
      'Range-ответ обрезан: ' + r.buffer.length + ' из ' + (end - start + 1) + ' байт',
    );
    err.code = 'range-short';
    throw err;
  }
  return r;
}
// Скачивает только запрошенные записи ремонтного zip в stagingDir
// (зеркало путей манифеста). Каждый файл сверяется с подписанным
// манифестом (размер + SHA-256) ДО записи в staging: не сошёлся —
// файл не применяется, ремонт честно падает.
async function downloadRepairFiles(opts) {
  const o = opts || {};
  const fetchRange = o.fetchRange || defaultFetchRange;
  const url = o.url;
  const paths = o.paths || [];
  const manifest = o.manifest || { files: {} };
  // Небезопасный/неизвестный путь — честная ошибка ДО сети, а не
  // молча отброшенный файл при «успешной» докачке остальных.
  for (const rel of paths) {
    if (!isSafeRelPath(rel)) throw new Error('repair: небезопасный путь ' + rel);
    if (!Object.hasOwn(manifest.files || {}, rel)) {
      throw new Error('repair: файла нет в манифесте: ' + rel);
    }
  }
  const stagingDir = o.stagingDir;
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  // ПAP-230: докачивать нечего — сеть не трогаем вообще.
  if (!paths.length) return { downloaded: [], downloadedBytes: 0, archiveBytes: 0, entries: 0 };
  const probe = await fetchRangeChecked(fetchRange, url, 0, 0);
  const total = probe.total;
  if (!total) throw new Error('repair-zip: сервер не сообщил размер архива');
  const tailSize = Math.min(total, 4 * 1024 * 1024 + 65536);
  const tail = await fetchRangeChecked(fetchRange, url, total - tailSize, total - 1);
  const eocd = parseZipCentralDirectory(tail.buffer, total - tailSize);
  let cdBuf;
  const cdStartInTail = eocd.cdOffset - (total - tailSize);
  if (cdStartInTail >= 0) {
    cdBuf = tail.buffer.subarray(cdStartInTail, cdStartInTail + eocd.cdSize);
  } else {
    const cd = await fetchRangeChecked(
      fetchRange,
      url,
      eocd.cdOffset,
      eocd.cdOffset + eocd.cdSize - 1,
    );
    cdBuf = cd.buffer;
  }
  const entries = parseZipEntries(cdBuf, eocd.count);
  const downloaded = [];
  let downloadedBytes = 0;
  for (const rel of paths) {
    const want = manifest.files[rel];
    if (!want) throw new Error('repair: файла нет в манифесте: ' + rel);
    const entry = entries.get(rel);
    if (!entry) throw new Error('repair-zip: нет записи ' + rel);
    if (entry.uncompressed !== want.size) {
      throw new Error('repair-zip: размер записи ' + rel + ' не совпадает с манифестом');
    }
    // Сжатое тело легитимной записи не бывает заметно больше исходного
    // файла (deflate несжимаемого добавляет лишь служебные байты):
    // запись, заявляющая гигабайты сжатого тела для маленького файла,
    // — подмена, качать её нельзя.
    const maxCompressed = want.size + Math.max(65536, Math.ceil(want.size / 100));
    if (entry.compressed > maxCompressed) {
      const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
      err.code = 'repair-hash-mismatch';
      err.path = rel;
      throw err;
    }
    const head = await fetchRangeChecked(
      fetchRange,
      url,
      entry.localOffset,
      entry.localOffset + 29,
    );
    if (head.buffer.readUInt32LE(0) !== 0x04034b50) {
      throw new Error('repair-zip: битый локальный заголовок ' + rel);
    }
    const nameLen = head.buffer.readUInt16LE(26);
    const extraLen = head.buffer.readUInt16LE(28);
    const dataStart = entry.localOffset + 30 + nameLen + extraLen;
    let data = Buffer.alloc(0);
    if (entry.compressed > 0) {
      const body = await fetchRangeChecked(
        fetchRange,
        url,
        dataStart,
        dataStart + entry.compressed - 1,
      );
      downloadedBytes += body.buffer.length;
      if (entry.method === 8) {
        try {
          // Лимит от подписанного манифеста: deflate-бомба (заявлено
          // мало, тело раздувается в сотни МБ) отклоняется на границе
          // размера файла, а не после выделения всей памяти (OOM).
          data = zlib.inflateRawSync(body.buffer, {
            maxOutputLength: Math.max(want.size, 1),
          });
        } catch (_e) {
          const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
          err.code = 'repair-hash-mismatch';
          err.path = rel;
          throw err;
        }
      } else if (entry.method === 0) {
        data = body.buffer;
      } else {
        throw new Error('repair-zip: неподдерживаемое сжатие записи ' + rel);
      }
    }
    if (data.length !== want.size || sha256Buffer(data) !== want.sha256) {
      const err = new Error('докачанный файл ' + rel + ' не совпал с подписанным манифестом');
      err.code = 'repair-hash-mismatch';
      err.path = rel;
      throw err;
    }
    const dest = path.join(stagingDir, rel);
    if (hasSymlinkComponent(stagingDir, dest)) {
      throw new Error('repair: staging-путь проходит через симлинк: ' + rel);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const destTmp = repairTmpPath(dest);
    writeTmpExclusiveSync(destTmp, data);
    fs.renameSync(destTmp, dest);
    downloaded.push(rel);
    if (onProgress) {
      try {
        onProgress({ done: downloaded.length, total: paths.length, path: rel, downloadedBytes });
      } catch (_e) {
        /* прогресс не роняет ремонт */
      }
    }
  }
  return { downloaded, downloadedBytes, archiveBytes: total, entries: entries.size };
}

// ---------- Применение ремонта ----------
// Файлы вне asar, которые не заблокированы работающим процессом,
// заменяются сразу атомарно (временный файл в том же каталоге +
// rename). exe/dll и всё внутри asar заменить на ходу нельзя:
//   - записи asar: пересобирается новый app.asar в staging (старые
//     записи копируются срезом, битые — из докачанных), целиком
//     сверяется с манифестом и применяется при перезапуске;
//   - exe/dll: staging + применение при перезапуске.
// Каталог установки обычно Program Files (нужны права администратора),
// поэтому применение при перезапуске делает повышенный помощник
// (buildSwapScript, UAC один раз). Настройки/данные (userData) ремонт
// не трогает никогда.
function isLockedClassPath(rel) {
  return /\.(exe|dll)$/i.test(rel);
}
// Журнал транзакции ремонта: пишется ДО первой замены, бэкапы
// оригиналов лежат рядом с журналом/целью. Обрыв посреди ремонта
// (крэш, питание) оставляет state='applying' + бэкапы — следующий
// запуск откатывает по журналу (recoverRepairJournal), а не гадает.
function writeJournal(journalPath, journal) {
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  const tmp = repairTmpPath(journalPath);
  writeTmpExclusiveSync(tmp, JSON.stringify(journal, null, 2));
  fs.renameSync(tmp, journalPath);
}
// trusted=true — журнал только что создан этим процессом (applyRepair/
// applyStagedPlan). Журнал с диска (recoverRepairJournal) недоверенный:
// ПРЕМОНТ230 — записи без безопасного rel, совпадающего с хвостом to,
// игнорируются; произвольный файл по {to, existed:false} не удаляется
// (удаление «не существовавшего» — только trusted-откат), backup обязан
// лежать рядом с целью (*.blitz-repair-bak) или внутри каталога журнала.
function rollbackJournalFiles(files, opts) {
  const trusted = !!(opts && opts.trusted);
  const journalDir = opts && opts.journalDir ? path.resolve(opts.journalDir) : null;
  const restored = [];
  for (const f of (files || []).slice().reverse()) {
    try {
      if (!f || typeof f !== 'object' || typeof f.to !== 'string') continue;
      if (!trusted) {
        if (!pathEndsWithRel(f.to, f.rel)) continue;
        if (opts && opts.appDir && !isInsideDir(opts.appDir, f.to)) continue;
        if (f.backup) {
          const bakOk =
            path.resolve(f.backup) === path.resolve(f.to + '.blitz-repair-bak') ||
            (journalDir && isInsideDir(journalDir, f.backup));
          if (!bakOk) continue;
        }
      }
      if (f.wasSymlink && f.linkTarget) {
        if (!trusted) continue; // симлинк из недоверенного журнала не ставим
        fs.rmSync(f.to, { force: true });
        fs.symlinkSync(f.linkTarget, f.to);
      } else if (f.backup && fs.existsSync(f.backup)) {
        const bakSt = lstatSafe(f.backup);
        if (!bakSt || !bakSt.isFile() || bakSt.isSymbolicLink()) continue;
        fs.mkdirSync(path.dirname(f.to), { recursive: true });
        const tmp = repairTmpPath(f.to);
        copyTmpExclusiveSync(f.backup, tmp);
        fs.renameSync(tmp, f.to);
      } else if (!f.existed && trusted) {
        fs.rmSync(f.to, { force: true });
      } else {
        continue;
      }
      restored.push(f.to);
    } catch (_e) {
      /* откат best-effort по каждому файлу, остальные всё равно пробуем */
    }
  }
  return restored;
}
function recoverRepairJournal(journalPath, opts) {
  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  } catch (_e) {
    return { recovered: false, state: 'none' };
  }
  if (!journal || journal.state !== 'applying') {
    return { recovered: false, state: (journal && journal.state) || 'unknown' };
  }
  // ПAP-230: битый журнал (files не массив) и отсутствующий бэкап
  // существовавшего файла — откат не состоялся: журнал остаётся
  // applying, recovered=false, а не ложный rolled-back.
  if (!Array.isArray(journal.files)) {
    return { recovered: false, state: 'applying', restored: [] };
  }
  const journalDir = path.dirname(path.resolve(journalPath));
  const incomplete = journal.files.filter((f) => {
    if (!f || typeof f !== 'object' || typeof f.to !== 'string') return true;
    if (f.existed !== true) return false;
    if (!f.backup || typeof f.backup !== 'string') return true;
    if (!pathEndsWithRel(f.to, f.rel)) return true;
    const bakOk =
      path.resolve(f.backup) === path.resolve(f.to + '.blitz-repair-bak') ||
      isInsideDir(journalDir, f.backup);
    if (!bakOk) return true;
    const bakSt = lstatSafe(f.backup);
    return !bakSt || !bakSt.isFile() || bakSt.isSymbolicLink();
  });
  if (incomplete.length) {
    return { recovered: false, state: 'applying', restored: [], incomplete: incomplete.length };
  }
  const restored = rollbackJournalFiles(journal.files, {
    journalDir,
    appDir: opts && opts.appDir,
  });
  const expectedRestores = journal.files.filter((f) => f.existed === true && f.backup).length;
  if (restored.length < expectedRestores) {
    return { recovered: false, state: 'applying', restored };
  }
  journal.state = 'rolled-back';
  journal.recoveredAt = new Date().toISOString();
  try {
    writeJournal(journalPath, journal);
  } catch (_e) {
    /* журнал мог лежать в уже очищенном staging */
  }
  return { recovered: true, state: 'rolled-back', restored };
}
async function applyRepair(opts) {
  const o = opts || {};
  const appDir = o.appDir;
  const stagingDir = o.stagingDir;
  const manifest = o.manifest || { files: {} };
  const paths = Array.from(new Set(o.paths || []));
  const applied = [];
  const staged = []; // [{from, to, rel, sha256, size}] для помощника
  const skipped = []; // уже целые: ремонт трогает только битые
  // 1) Предвалидация ВСЕХ путей и staging-файлов до любой мутации:
  // битый второй файл не должен оставлять первый уже заменённым.
  for (const rel of paths) {
    if (!isSafeRelPath(rel)) throw new Error('repair: небезопасный путь ' + rel);
    if (!Object.hasOwn(manifest.files || {}, rel)) {
      throw new Error('repair: файла нет в манифесте: ' + rel);
    }
    if (rel === ASAR_REL) continue; // контейнер пересобирается из записей
    const from = path.join(stagingDir, rel);
    const st = lstatSafe(from);
    if (!st || !st.isFile() || st.isSymbolicLink()) {
      throw new Error('repair: нет staging-файла ' + rel);
    }
    if (hasSymlinkComponent(stagingDir, path.dirname(from))) {
      throw new Error('repair: staging-путь проходит через симлинк: ' + rel);
    }
    const want = manifest.files[rel];
    if (st.size !== want.size || (await sha256FileRange(from)) !== want.sha256) {
      throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
    }
  }
  const asarPaths = paths.filter(isAsarEntryPath);
  const outsidePaths = paths.filter((p) => !isAsarEntryPath(p) && p !== ASAR_REL);
  // 2) Только битые: целый файл на месте не переписываем и не стейджим.
  const outsideTodo = [];
  for (const rel of outsidePaths) {
    const to = path.join(appDir, rel);
    const st = lstatSafe(to);
    const want = manifest.files[rel];
    if (
      !o.forceStage &&
      st &&
      st.isFile() &&
      !st.isSymbolicLink() &&
      st.size === want.size &&
      (await sha256FileRange(to)) === want.sha256
    ) {
      skipped.push(rel);
    } else {
      outsideTodo.push(rel);
    }
  }
  let asarTodo = asarPaths.slice();
  let containerTodo = paths.indexOf(ASAR_REL) !== -1;
  if (containerTodo && !asarPaths.length) {
    const to = path.join(appDir, ASAR_REL);
    const st = lstatSafe(to);
    const want = manifest.files[ASAR_REL];
    if (
      st &&
      st.isFile() &&
      !st.isSymbolicLink() &&
      st.size === want.size &&
      (await sha256FileRange(to)) === want.sha256
    ) {
      containerTodo = false;
      skipped.push(ASAR_REL);
    }
  }
  if (asarTodo.length && !containerTodo) {
    // Все заявленные записи уже целы внутри текущего asar — пересборка
    // контейнера не нужна.
    try {
      const idx = await readAsarIndex(path.join(appDir, ASAR_REL));
      const allGood = [];
      for (const rel of asarTodo) {
        const inner = rel.slice(ASAR_PREFIX.length);
        const entry = idx.entries.find((e) => e.path === inner);
        const want = manifest.files[rel];
        if (
          entry &&
          !entry.unpacked &&
          entry.size === want.size &&
          (await sha256FileRange(
            path.join(appDir, ASAR_REL),
            idx.dataStart + entry.offset,
            entry.size,
          )) === want.sha256
        ) {
          allGood.push(rel);
        }
      }
      if (allGood.length === asarTodo.length) {
        skipped.push(...asarTodo);
        asarTodo = [];
      }
    } catch (_e) {
      /* asar не читается — пересборка ниже честно упадёт/починит */
    }
  }
  // 3) Пересборка asar — только в staging, установка ещё не тронута.
  if (asarTodo.length || containerTodo) {
    const asarPath = path.join(appDir, ASAR_REL);
    const index = await readAsarIndex(asarPath);
    const substitutions = new Map();
    for (const rel of asarTodo) {
      const inner = rel.slice(ASAR_PREFIX.length);
      const data = fs.readFileSync(path.join(stagingDir, rel));
      if (sha256Buffer(data) !== manifest.files[rel].sha256) {
        throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
      }
      substitutions.set(inner, data);
    }
    const entries = index.entries.map((e) => {
      if (substitutions.has(e.path)) {
        const data = substitutions.get(e.path);
        return { path: e.path, size: data.length, data, executable: e.executable };
      }
      return {
        path: e.path,
        size: e.size,
        unpacked: e.unpacked,
        executable: e.executable,
        sourcePath: asarPath,
        sourceOffset: index.dataStart + e.offset,
      };
    });
    // Пропавшие записи (кейс diagnostics.js): их нет в текущем asar,
    // добавляем из докачанных.
    for (const [inner, data] of substitutions) {
      if (!index.entries.some((e) => e.path === inner)) {
        entries.push({ path: inner, size: data.length, data });
      }
    }
    const stagedAsar = path.join(stagingDir, 'apply', ASAR_REL);
    fs.mkdirSync(path.dirname(stagedAsar), { recursive: true });
    await writeAsar(stagedAsar, entries, { headerTemplate: index.header });
    // Пересобранный asar целиком сверяется с манифестом до применения:
    // каждая запись — по хэшу, лишних/пропавших быть не должно.
    const verifyRoot = path.join(stagingDir, 'apply');
    const asarCheck = await verifyStagedAsar(verifyRoot, manifest);
    if (!asarCheck.ok) {
      throw new Error(
        'repair: пересобранный app.asar не сошёлся с манифестом (' +
          asarCheck.bad.map((b) => b.path).join(', ') +
          ')',
      );
    }
    staged.push({
      from: stagedAsar,
      to: asarPath,
      rel: ASAR_REL,
      sha256: await sha256FileRange(stagedAsar),
      size: fs.statSync(stagedAsar).size,
    });
  }
  // 4) Транзакция немедленных замен: журнал + бэкапы до первой
  // мутации, атомарная замена tmp+rename, проверка хэша после каждой,
  // откат всех уже применённых при любой ошибке после начала.
  const journalPath = path.join(stagingDir, 'repair-journal.json');
  const journal = {
    version: manifest.version || '',
    state: 'applying',
    startedAt: new Date().toISOString(),
    files: [],
  };
  const renamedFiles = [];
  const immediate = outsideTodo.filter((rel) => !isLockedClassPath(rel) && !o.forceStage);
  try {
    for (const rel of immediate) {
      const to = path.join(appDir, rel);
      if (hasSymlinkComponent(appDir, path.dirname(to))) {
        throw new Error('repair: путь установки проходит через симлинк/junction: ' + rel);
      }
      const st = lstatSafe(to);
      const backup = path.join(stagingDir, 'backup', rel);
      const record = { rel, to, backup: null, existed: !!st };
      if (st && st.isSymbolicLink()) {
        record.wasSymlink = true;
        record.linkTarget = fs.readlinkSync(to);
      } else if (st && st.isFile()) {
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        makeBackupSync(to, backup);
        record.backup = backup;
      }
      journal.files.push(record);
    }
    if (journal.files.length) writeJournal(journalPath, journal);
    for (const rel of outsideTodo) {
      const from = path.join(stagingDir, rel);
      const to = path.join(appDir, rel);
      const want = manifest.files[rel];
      const stageIt = () => {
        const stagedFile = path.join(stagingDir, 'apply', rel);
        fs.mkdirSync(path.dirname(stagedFile), { recursive: true });
        const tmp = repairTmpPath(stagedFile);
        copyTmpExclusiveSync(from, tmp);
        fs.renameSync(tmp, stagedFile);
        staged.push({ from: stagedFile, to, rel, sha256: want.sha256, size: want.size });
      };
      if (isLockedClassPath(rel) || o.forceStage) {
        stageIt();
        continue;
      }
      let renamed = false;
      try {
        const data = fs.readFileSync(from);
        if (sha256Buffer(data) !== want.sha256) {
          throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
        }
        fs.mkdirSync(path.dirname(to), { recursive: true });
        const tmp = repairTmpPath(to);
        writeTmpExclusiveSync(tmp, data);
        fs.renameSync(tmp, to);
        renamed = true;
        renamedFiles.push(rel);
      } catch (e) {
        if (renamed) throw e;
        // Заблокирован / нет прав (Program Files) — staging + перезапуск.
        stageIt();
        continue;
      }
      // Проверка после ремонта: применённый файл обязан сходиться.
      if ((await sha256FileRange(to)) !== want.sha256) {
        throw new Error('repair: файл ' + rel + ' не сошёлся с манифестом после замены');
      }
      applied.push(rel);
    }
    // Повторная сверка staged-файлов: в план попадают только те, чей
    // хэш на диске равен манифесту (asar — свой пересобранный хэш).
    for (const f of staged) {
      const st = lstatSafe(f.from);
      if (!st || st.isSymbolicLink() || st.size !== f.size) {
        throw new Error('repair: staged-файл повреждён: ' + f.rel);
      }
      if ((await sha256FileRange(f.from)) !== f.sha256) {
        throw new Error('repair: staged-файл не совпал с хэшем плана: ' + f.rel);
      }
    }
  } catch (e) {
    rollbackJournalFiles(
      journal.files.filter((f) => renamedFiles.includes(f.rel)),
      {
        trusted: true,
      },
    );
    journal.state = 'rolled-back';
    journal.error = String((e && e.message) || e);
    try {
      writeJournal(journalPath, journal);
    } catch (_e2) {
      /* staging мог быть недоступен — исходная ошибка важнее */
    }
    throw e;
  }
  const plan = {
    version: manifest.version || '',
    createdAt: new Date().toISOString(),
    files: staged,
    appliedNow: applied,
  };
  if (staged.length) {
    fs.mkdirSync(stagingDir, { recursive: true });
    const planPath = path.join(stagingDir, 'repair-plan.json');
    const planTmp = repairTmpPath(planPath);
    writeTmpExclusiveSync(planTmp, JSON.stringify(plan, null, 2));
    fs.renameSync(planTmp, planPath);
  } else {
    // Staged не осталось — старый план не должен воскресать при старте.
    fs.rmSync(path.join(stagingDir, 'repair-plan.json'), { force: true });
  }
  journal.state = staged.length ? 'staged' : 'committed';
  journal.applied = applied.slice();
  journal.staged = staged.map((f) => f.rel);
  journal.skipped = skipped.slice();
  try {
    writeJournal(journalPath, journal);
  } catch (_e) {
    /* журнал — диагностика, не повод ронять успешный ремонт */
  }
  for (const f of journal.files) {
    if (f.backup) fs.rmSync(f.backup, { force: true });
  }
  return { applied, staged, skipped, plan, journalPath };
}
async function verifyStagedAsar(applyRoot, manifest) {
  const files = Object.create(null);
  for (const [rel, f] of Object.entries(manifest.files)) {
    if (isAsarEntryPath(rel)) files[rel] = f;
  }
  const result = await verifyInstall({
    appDir: applyRoot,
    manifest: { version: manifest.version, files },
    mode: 'full',
  });
  // signature здесь не проверяем (манифест уже проверен вызывающим),
  // extra вне asar в applyRoot — staged exe/dll, они законны.
  const bad = result.bad;
  const extraAsar = result.extra.filter(isAsarEntryPath);
  return { ok: bad.length === 0 && extraAsar.length === 0, bad, extra: extraAsar };
}
// Сканирование подготовленного ремонта при старте: план и staged-файлы
// живут в userData и переживают перезапуск/отказ UAC, а состояние в
// памяти — нет. Без этого скана подготовленный ремонт сиротел: кнопка
// «Перезапустить и применить» исчезала, скачанные проверенные файлы
// лежали мёртвым грузом, а целевая попытка уже была сожжена.
//   ready  — план текущей версии, все staged-файлы на месте: кнопку
//            восстанавливаем, попытку заново не сжигаем;
//   stale  — план чужой версии (приложение обновилось): чистить;
//   broken — план не читается/пуст/нет staged-файла: чистить;
//   none   — плана нет.
function scanStagedRepairPlan(stagingDir, appVersion) {
  const planPath = path.join(stagingDir, 'repair-plan.json');
  if (!fs.existsSync(planPath)) return { state: 'none' };
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  } catch (_e) {
    return { state: 'broken', reason: 'план восстановления не читается' };
  }
  if (!plan || !Array.isArray(plan.files) || !plan.files.length) {
    return { state: 'broken', reason: 'план восстановления пуст' };
  }
  if (String(plan.version || '') !== String(appVersion || '')) {
    return { state: 'stale', plan };
  }
  for (const f of plan.files) {
    const st = f && typeof f.from === 'string' ? lstatSafe(f.from) : null;
    if (!f || typeof f.to !== 'string' || !st || !st.isFile() || st.isSymbolicLink()) {
      return { state: 'broken', plan, reason: 'нет подготовленного файла восстановления' };
    }
  }
  return { state: 'ready', plan };
}
// ПМ п.7: реверификация staged-ремонта ПЕРЕД UAC. План в userData не
// подписан, поэтому доверяем не плану, а подписанному манифесту:
// подпись манифеста, границы путей from (staging/apply) и to (appDir/rel),
// хэши staged-файлов и сверка с манифестом (asar — по записям).
async function verifyStagedRepairPlan(stagingDir, opts) {
  const o = opts || {};
  const scan = scanStagedRepairPlan(stagingDir, o.appVersion);
  if (scan.state !== 'ready')
    return { ok: false, state: scan.state, reason: scan.reason || 'план не готов' };
  const sig = verifyManifestSignature(o.manifestBytes, o.signatureB64, o.publicKeyPem);
  if (!sig.ok)
    return {
      ok: false,
      state: 'broken',
      reason: 'подпись манифеста не сходится (' + sig.reason + ')',
    };
  const manifest = o.manifest || { files: {} };
  const freshness = checkManifestFreshness(manifest, o);
  if (!freshness.ok) {
    return {
      ok: false,
      state: 'broken',
      reason: 'манифест не свеж: ' + freshness.issues.join(', '),
    };
  }
  const applyRoot = path.resolve(stagingDir, 'apply');
  const appDir = path.resolve(o.appDir || '');
  const seenRel = new Set();
  for (const f of scan.plan.files) {
    if (seenRel.has(f.rel)) {
      return { ok: false, state: 'broken', reason: 'план с дублирующимся файлом: ' + f.rel };
    }
    seenRel.add(f.rel);
    if (!isSafeRelPath(f.rel) || !/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      return {
        ok: false,
        state: 'broken',
        reason: 'план без rel/sha256 — ремонт надо подготовить заново',
      };
    }
    if (!isInsideDir(applyRoot, f.from))
      return { ok: false, state: 'broken', reason: 'staged-файл вне staging: ' + f.rel };
    if (hasSymlinkComponent(applyRoot, f.from)) {
      return { ok: false, state: 'broken', reason: 'staged-путь через симлинк: ' + f.rel };
    }
    if (hasSymlinkComponent(appDir, path.dirname(path.join(appDir, f.rel)))) {
      return { ok: false, state: 'broken', reason: 'цель через симлинк/junction: ' + f.rel };
    }
    const wantTo = path.join(appDir, f.rel);
    const sameTo =
      process.platform === 'win32'
        ? path.resolve(f.to).toLowerCase() === wantTo.toLowerCase()
        : path.resolve(f.to) === wantTo;
    if (!sameTo)
      return { ok: false, state: 'broken', reason: 'цель вне каталога установки: ' + f.rel };
    let data;
    try {
      data = fs.readFileSync(f.from);
    } catch (_e) {
      return { ok: false, state: 'broken', reason: 'staged-файл не читается: ' + f.rel };
    }
    if (data.length !== f.size || sha256Buffer(data) !== f.sha256) {
      return {
        ok: false,
        state: 'broken',
        reason: 'staged-файл изменён после подготовки: ' + f.rel,
      };
    }
    if (f.rel !== ASAR_REL) {
      const want = manifest.files[f.rel];
      if (!want || want.sha256 !== f.sha256 || want.size !== f.size) {
        return {
          ok: false,
          state: 'broken',
          reason: 'staged-файл не совпал с манифестом: ' + f.rel,
        };
      }
    }
  }
  if (scan.plan.files.some((f) => f.rel === ASAR_REL)) {
    const asarCheck = await verifyStagedAsar(applyRoot, manifest);
    if (!asarCheck.ok)
      return {
        ok: false,
        state: 'broken',
        reason: 'пересобранный app.asar не сошёлся с манифестом',
      };
  }
  return { ok: true, state: 'ready', plan: scan.plan };
}
// Применение staged-плана (тот же код, что выполняет повышенный
// помощник на Windows; здесь — для тестов и не-Windows путей).
// Транзакция: предвалидация всех staged (симлинк/хэш) до первой
// замены, журнал + бэкапы рядом с целью, атомарная замена
// tmp+rename, проверка хэша после, откат при ошибке.
function applyStagedPlan(plan, opts) {
  const o = opts || {};
  const files = (plan && plan.files) || [];
  for (const f of files) {
    // ПРЕМОНТ230: границы плана — rel безопасен, sha256 обязателен,
    // from лежит в staging/apply/<rel>, to оканчивается <rel>
    // (при opts.appDir — ровно appDir/<rel>). Произвольная копия
    // from->to без хэша и границ запрещена.
    if (!f || !isSafeRelPath(f.rel) || !/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      throw new Error('repair: план без rel/sha256: ' + ((f && f.rel) || (f && f.from) || '?'));
    }
    const fromOk = o.stagingDir
      ? isInsideDir(path.join(path.resolve(o.stagingDir), 'apply'), f.from)
      : path.resolve(f.from).includes(path.sep + 'apply' + path.sep);
    if (!fromOk) throw new Error('repair: staged-файл вне staging/apply: ' + f.rel);
    if (!pathEndsWithRel(f.to, f.rel)) {
      throw new Error('repair: цель вне каталога установки: ' + f.rel);
    }
    if (o.appDir && path.resolve(f.to) !== path.join(path.resolve(o.appDir), ...f.rel.split('/'))) {
      throw new Error('repair: цель вне каталога установки: ' + f.rel);
    }
    const st = lstatSafe(f.from);
    if (!st || !st.isFile() || st.isSymbolicLink()) {
      throw new Error('repair: staged-файл отсутствует или симлинк: ' + (f.rel || f.from));
    }
    if (sha256Buffer(fs.readFileSync(f.from)) !== f.sha256) {
      throw new Error('repair: staged-файл изменён после подготовки: ' + (f.rel || f.from));
    }
    const destSt = lstatSafe(f.to);
    if (destSt && destSt.isSymbolicLink()) {
      throw new Error('repair: цель замены — симлинк/junction: ' + (f.rel || f.to));
    }
  }
  if (!files.length) return [];
  let journalPath = o.journalPath;
  if (!journalPath) {
    const parts = path.resolve(files[0].from).split(path.sep);
    const applyAt = parts.lastIndexOf('apply');
    journalPath =
      applyAt > 0
        ? path.join(parts.slice(0, applyAt).join(path.sep) || path.sep, 'repair-journal.json')
        : path.join(path.dirname(files[0].from), 'repair-journal.json');
  }
  // Прошлый ремонт оборвался посреди применения — сначала откат по
  // его журналу, потом новый план поверх известного состояния.
  recoverRepairJournal(journalPath);
  const journal = {
    version: (plan && plan.version) || '',
    state: 'applying',
    startedAt: new Date().toISOString(),
    files: files.map((f) => {
      const st = lstatSafe(f.to);
      return {
        rel: f.rel || '',
        to: f.to,
        backup: st && st.isFile() ? f.to + '.blitz-repair-bak' : null,
        existed: !!st,
      };
    }),
  };
  const done = [];
  try {
    for (const rec of journal.files) {
      if (rec.backup) makeBackupSync(rec.to, rec.backup);
    }
    writeJournal(journalPath, journal);
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.to), { recursive: true });
      const tmp = repairTmpPath(f.to);
      copyTmpExclusiveSync(f.from, tmp);
      if (sha256Buffer(fs.readFileSync(tmp)) !== f.sha256) {
        fs.rmSync(tmp, { force: true });
        throw new Error('repair: копия staged-файла не совпала с хэшем: ' + (f.rel || f.to));
      }
      fs.renameSync(tmp, f.to);
      done.push(f.to);
      if (sha256Buffer(fs.readFileSync(f.to)) !== f.sha256) {
        throw new Error('repair: файл не сошёлся с хэшем после замены: ' + (f.rel || f.to));
      }
    }
  } catch (e) {
    rollbackJournalFiles(
      journal.files.filter((rec) => done.includes(rec.to)),
      {
        trusted: true,
      },
    );
    journal.state = 'rolled-back';
    journal.error = String((e && e.message) || e);
    try {
      writeJournal(journalPath, journal);
    } catch (_e2) {
      /* исходная ошибка важнее журнала */
    }
    throw e;
  }
  for (const rec of journal.files) {
    if (rec.backup) fs.rmSync(rec.backup, { force: true });
  }
  journal.state = 'committed';
  journal.applied = done.slice();
  try {
    writeJournal(journalPath, journal);
  } catch (_e) {
    /* журнал — диагностика, не повод ронять успешный ремонт */
  }
  return done;
}
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
// PowerShell-помощник применения при перезапуске: ждёт выхода
// приложения, повторно сверяет SHA-256 staged-файлов (TOCTOU между
// подготовкой и UAC), отказывает симлинкам/junction (ReparsePoint),
// копирует через временный файл в том же каталоге + Move-Item
// (атомарная замена на том же томе), держит бэкапы и журнал до конца
// и откатывает уже заменённые при ошибке, проверяет хэш после
// замены, чистит staging и запускает приложение обратно без
// повышения (через explorer.exe).
function buildSwapScript(plan, opts) {
  const o = opts || {};
  const pid = Number(o.pid);
  // ПРЕМОНТ230: рекурсивное удаление staging в повышенном скрипте —
  // только если все staged-файлы реально лежат внутри этого stagingDir
  // (произвольный C:\Users\...\Documents не удаляется).
  const winNorm = (p) =>
    String(p || '')
      .replace(/\//g, '\\')
      .replace(/\\+$/, '')
      .toLowerCase();
  const stagingTrusted =
    !!o.stagingDir &&
    ((plan && plan.files) || []).length > 0 &&
    ((plan && plan.files) || []).every((f) =>
      winNorm(f.from).startsWith(winNorm(o.stagingDir) + '\\'),
    );
  const lines = ['$ErrorActionPreference = "Stop"'];
  if (Number.isInteger(pid) && pid > 0) {
    lines.push('$pidToWait = ' + pid);
    lines.push(
      'for ($i = 0; $i -lt 120; $i++) { if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 500 }',
    );
    // Приложение так и не вышло за 60 с: НЕ копируем поверх работающего
    // exe (микс версий + смерть на первом залоченном файле). Staging и
    // план остаются — при следующем запуске кнопка применения вернётся.
    lines.push('if (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) { exit 1 }');
  }
  // pid=0/мусор: ждать некого (0 — System-процесс, он не выйдет
  // никогда); блока ожидания в скрипте просто нет.
  lines.push('$done = @()');
  lines.push('try {');
  if (stagingTrusted) {
    const rels = ((plan && plan.files) || []).map((f) => psQuote(f.rel || '')).join(', ');
    lines.push(
      "  @{ state = 'applying'; files = @(" +
        rels +
        ') } | ConvertTo-Json | Set-Content -LiteralPath ' +
        psQuote(path.join(o.stagingDir, 'repair-journal.json')) +
        ' -ErrorAction SilentlyContinue',
    );
  }
  for (const f of (plan && plan.files) || []) {
    // ПРЕМОНТ230: цель обязана оканчиваться rel из плана (windows-пути
    // проверяются строково, скрипт строится и на Linux в тестах).
    if (f.rel) {
      const toNorm = String(f.to || '')
        .replace(/\\/g, '/')
        .toLowerCase();
      if (!isSafeRelPath(f.rel) || !toNorm.endsWith('/' + f.rel.toLowerCase())) {
        throw new Error('repair: цель вне каталога установки: ' + f.rel);
      }
    }
    // Непредсказуемые tmp/bak: симлинк по известному имени повышенный
    // скрипт не перезапишет.
    const tmp = f.to + '.blitz-repair-tmp-' + crypto.randomBytes(8).toString('hex');
    const bak = f.to + '.blitz-repair-bak-' + crypto.randomBytes(8).toString('hex');
    lines.push(
      '  New-Item -ItemType Directory -Force -Path ' + psQuote(path.dirname(f.to)) + ' | Out-Null',
    );
    lines.push(
      '  $srcItem = Get-Item -Force -LiteralPath ' +
        psQuote(f.from) +
        '; if ($srcItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw ' +
        psQuote('staged-файл — симлинк/junction: ' + (f.rel || f.from)) +
        ' }',
    );
    lines.push(
      '  $dstItem = Get-Item -Force -LiteralPath ' +
        psQuote(f.to) +
        ' -ErrorAction SilentlyContinue; if ($dstItem -and ($dstItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw ' +
        psQuote('цель замены — симлинк/junction: ' + (f.rel || f.to)) +
        ' }',
    );
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(f.from) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('staged-файл изменён после подготовки: ' + (f.rel || f.from)) +
          ' }',
      );
    }
    lines.push(
      '  Copy-Item -Force -LiteralPath ' + psQuote(f.from) + ' -Destination ' + psQuote(tmp),
    );
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(tmp) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('копия staged-файла не совпала с хэшем: ' + (f.rel || f.to)) +
          ' }',
      );
    }
    lines.push('  $existed = Test-Path -LiteralPath ' + psQuote(f.to));
    lines.push(
      '  if ($existed) { Copy-Item -Force -LiteralPath ' +
        psQuote(f.to) +
        ' -Destination ' +
        psQuote(bak) +
        ' }',
    );
    lines.push(
      '  Move-Item -Force -LiteralPath ' + psQuote(tmp) + ' -Destination ' + psQuote(f.to),
    );
    lines.push(
      '  $done += @{ To = ' + psQuote(f.to) + '; Bak = ' + psQuote(bak) + '; Existed = $existed }',
    );
    if (f.sha256) {
      lines.push(
        '  if ((Get-FileHash -Algorithm SHA256 -LiteralPath ' +
          psQuote(f.to) +
          ').Hash -ne ' +
          psQuote(f.sha256) +
          ') { throw ' +
          psQuote('файл не сошёлся с хэшем после замены: ' + (f.rel || f.to)) +
          ' }',
      );
    }
  }
  lines.push(
    '  foreach ($d in $done) { Remove-Item -Force -LiteralPath $d.Bak -ErrorAction SilentlyContinue }',
  );
  if (stagingTrusted) {
    lines.push(
      '  Remove-Item -Recurse -Force -LiteralPath ' +
        psQuote(o.stagingDir) +
        ' -ErrorAction SilentlyContinue',
    );
  }
  lines.push('} catch {');
  // Откат уже заменённых из бэкапов; staging не чистим (план
  // восстановится при запуске, применение можно повторить).
  lines.push('  if ($done.Count -gt 1) { [array]::Reverse($done) }');
  lines.push(
    '  foreach ($d in $done) { try { if ($d.Existed) { Move-Item -Force -LiteralPath $d.Bak -Destination $d.To } else { Remove-Item -Force -LiteralPath $d.To -ErrorAction SilentlyContinue } } catch { <# откат best-effort: исходная ошибка важнее #> } }',
  );
  if (stagingTrusted) {
    lines.push(
      '  try { Set-Content -LiteralPath ' +
        psQuote(path.join(o.stagingDir, 'repair-result.txt')) +
        ' -Value $_.Exception.Message } catch { <# запись результата best-effort #> }',
    );
  }
  lines.push('} finally {');
  if (o.exePath) {
    lines.push('  Start-Process explorer.exe -ArgumentList ' + psQuote(o.exePath));
  }
  lines.push('}');
  return lines.join('\r\n') + '\r\n';
}
// Стабильный текст для отчёта ассистенту: что бито, что докачано, итог.
// Без путей пользователя, ключей и личных данных — только относительные
// пути файлов приложения и статусы.
function repairReportText(info) {
  const i = info || {};
  const lines = ['Целостность файлов Blitz Stats ' + (i.version || '') + ': ' + (i.outcome || '')];
  if (i.bad && i.bad.length) {
    lines.push(
      'Битые/пропавшие (' +
        i.bad.length +
        '): ' +
        i.bad.map((b) => b.path + ' [' + b.reason + ']').join(', '),
    );
  }
  if (i.extra && i.extra.length) lines.push('Лишние файлы: ' + i.extra.join(', '));
  if (i.downloaded && i.downloaded.length) {
    lines.push(
      'Докачано целевым ремонтом (' +
        i.downloaded.length +
        ', ' +
        (i.downloadedBytes || 0) +
        ' байт): ' +
        i.downloaded.join(', '),
    );
  }
  if (i.applied && i.applied.length) lines.push('Заменено сразу: ' + i.applied.join(', '));
  if (i.stagedCount) lines.push('Ждёт применения при перезапуске файлов: ' + i.stagedCount);
  if (i.error) lines.push('Ошибка: ' + String(i.error).slice(0, 500));
  return lines.join('\n');
}

module.exports = {
  MANIFEST_REL,
  MANIFEST_SIG_REL,
  ASAR_REL,
  ASAR_PREFIX,
  MANIFEST_EXEMPT,
  KEY_FILES,
  isSafeRelPath,
  isAsarEntryPath,
  isLockedClassPath,
  sha256Buffer,
  sha256FileRange,
  parseAsarHeader,
  flattenAsarHeader,
  readAsarIndex,
  writeAsar,
  walkInstallDir,
  collectShippedFiles,
  buildManifest,
  serializeManifest,
  parseManifest,
  signManifest,
  verifyManifestSignature,
  checkManifestFreshness,
  isInsideDir,
  verifyInstall,
  integrityDetail,
  crc32,
  writeRepairZip,
  parseZipCentralDirectory,
  parseZipEntries,
  defaultFetchRange,
  downloadRepairFiles,
  applyRepair,
  verifyStagedAsar,
  scanStagedRepairPlan,
  verifyStagedRepairPlan,
  applyStagedPlan,
  recoverRepairJournal,
  buildSwapScript,
  repairReportText,
};
