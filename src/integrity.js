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
} catch (e) {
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

function toPosix(p) {
  return String(p).split(path.sep).join('/');
}
function isAsarEntryPath(rel) {
  return rel.startsWith(ASAR_PREFIX);
}
function isSafeRelPath(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 512) return false;
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  if (rel.indexOf('\\') !== -1 || rel.indexOf('\0') !== -1) return false;
  return rel.split('/').every((seg) => seg && seg !== '.' && seg !== '..');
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
    if (typeof start === 'number' && typeof size === 'number') {
      if (size === 0) return resolve(sha256Buffer(Buffer.alloc(0)));
      opts.start = start;
      opts.end = start + size - 1;
    }
    const rs = fs.createReadStream(filePath, opts);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

// ---------- ASAR: чтение заголовка, записи, пересборка ----------
// Формат asar: [uint32=4][uint32 размер pickle заголовка]
// [uint32 размер payload][uint32 длина JSON][JSON, паддинг до 4 байт]
// [данные файлов подряд]. offset записи — от начала данных.
function parseAsarHeader(buf) {
  if (!buf || buf.length < 16) throw new Error('asar: файл слишком мал');
  const headerSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
  if (16 + jsonLen > buf.length) throw new Error('asar: заголовок обрезан');
  const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonLen));
  return { header, dataStart: 8 + headerSize };
}
function flattenAsarHeader(header) {
  const out = [];
  const walk = (node, prefix) => {
    const files = (node && node.files) || {};
    for (const name of Object.keys(files).sort()) {
      const entry = files[name] || {};
      const rel = prefix ? prefix + '/' + name : name;
      if (entry.files) walk(entry, rel);
      else {
        out.push({
          path: rel,
          size: Number(entry.size) || 0,
          offset: Number(entry.offset) || 0,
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
    const buf = Buffer.alloc(8 + headerSize);
    await fd.read(buf, 0, buf.length, 0);
    const { header, dataStart } = parseAsarHeader(buf);
    return { header, dataStart, entries: flattenAsarHeader(header) };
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
async function writeAsar(outPath, entries, opts) {
  const o = opts || {};
  // Раскладка данных: исходный порядок (sourceOffset), новые записи — в конец.
  const ordered = entries.slice().sort((a, b) => {
    const ao = typeof a.sourceOffset === 'number' ? a.sourceOffset : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.sourceOffset === 'number' ? b.sourceOffset : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
  const header = o.headerTemplate ? JSON.parse(JSON.stringify(o.headerTemplate)) : { files: {} };
  let offset = 0;
  for (const e of ordered) {
    const parts = e.path.split('/');
    let node = header;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.files[parts[i]]) node.files[parts[i]] = { files: {} };
      node = node.files[parts[i]];
    }
    const leaf = { size: e.size };
    if (e.unpacked) leaf.unpacked = true;
    else {
      leaf.offset = String(offset);
      offset += e.size;
    }
    leaf.integrity = await asarEntryIntegrity(e);
    if (e.executable) leaf.executable = true;
    node.files[parts[parts.length - 1]] = leaf;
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
  const ws = fs.createWriteStream(outPath);
  const write = (chunk) =>
    new Promise((resolve, reject) => {
      ws.write(chunk, (err) => (err ? reject(err) : resolve()));
    });
  try {
    await write(prefix);
    for (const e of ordered) {
      if (e.unpacked) continue;
      if (e.data) {
        if (e.data.length !== e.size) throw new Error('asar: размер записи ' + e.path);
        await write(e.data);
      } else if (e.size > 0) {
        const rs = fs.createReadStream(e.sourcePath, {
          start: e.sourceOffset,
          end: e.sourceOffset + e.size - 1,
        });
        for await (const chunk of rs) await write(chunk);
      }
    }
  } finally {
    await new Promise((resolve) => ws.end(resolve));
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
    } catch (e) {
      return;
    }
    for (const name of names) {
      const full = path.join(dir, name);
      const rel = prefix ? prefix + '/' + name : name;
      let st;
      try {
        st = fs.lstatSync(full);
      } catch (e) {
        continue;
      }
      if (st.isDirectory()) walk(full, rel);
      else if (st.isFile()) out.push(rel);
      // Симлинки и прочее в поставке не ожидаются; лишними их покажет
      // extra-скан проверки (он смотрит тот же walk + lstat-тип).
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
    seen.add(rel);
    const st = fs.statSync(fullPath);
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
      // unpacked-записи лежат файлами в resources/app.asar.unpacked/**
      // и уже покрыты обходом каталога — второй раз не считаем.
      if (e.unpacked) continue;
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
function buildManifest(version, shippedEntries, generatedAt) {
  const files = {};
  for (const e of shippedEntries) files[e.path] = { size: e.size, sha256: e.sha256 };
  return {
    app: 'blitz-stats',
    kind: 'integrity-manifest',
    version: String(version || ''),
    generatedAt: generatedAt || new Date().toISOString(),
    files,
  };
}
function serializeManifest(manifest) {
  return Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
function parseManifest(bytes) {
  const m = JSON.parse(Buffer.from(bytes).toString('utf8'));
  if (!m || m.app !== 'blitz-stats' || m.kind !== 'integrity-manifest') {
    throw new Error('не манифест целостности Blitz Stats');
  }
  if (!m.files || typeof m.files !== 'object' || Array.isArray(m.files)) {
    throw new Error('манифест без списка файлов');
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
  const manifest = o.manifest;
  const mode = o.mode === 'key' ? 'key' : 'full';
  const allPaths = Object.keys(manifest.files);
  const keyPaths = KEY_FILES.filter((p) => manifest.files[p]);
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
        const st = fs.existsSync(full) ? fs.statSync(full) : null;
        if (!st || !st.isFile()) reason = 'missing';
        else if (st.size !== want.size) reason = 'mismatch';
        else actual = await sha256FileRange(full);
      }
    } catch (e) {
      reason = 'unreadable';
    }
    if (!reason && actual !== want.sha256) reason = 'mismatch';
    if (reason) bad.push({ path: rel, reason, expected: want.sha256, actual });
    done += 1;
    if (typeof o.onProgress === 'function') {
      try {
        o.onProgress({ done, total: ordered.length, path: rel });
      } catch (e) {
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
      if (!known.has(rel) && !rel.endsWith('.blitz-repair-tmp')) extra.push(rel);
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
    bad.length === 1 &&
    !extra.some(isAsarEntryPath) &&
    mode === 'full'
  ) {
    containerDiffers = true;
    bad.splice(containerBadAt, 1);
  }
  return {
    ok: signature.ok && bad.length === 0,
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
  if (result.signature && !result.signature.ok) {
    const why =
      result.signature.reason === 'no-signature'
        ? 'подпись манифеста отсутствует'
        : result.signature.reason === 'no-key'
          ? 'публичный ключ подписи не настроен'
          : 'подпись манифеста не сходится — манифест повреждён или подменён';
    return { status: 'fail', detail: 'Целостность не подтверждена: ' + why + '.' };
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
  if (result.containerDiffers) {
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
    } catch (e) {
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
        '.',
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
  const ws = fs.createWriteStream(outPath);
  let pos = 0;
  const write = (chunk) =>
    new Promise((resolve, reject) => {
      pos += chunk.length;
      ws.write(chunk, (err) => (err ? reject(err) : resolve()));
    });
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
  } finally {
    await new Promise((resolve) => ws.end(resolve));
  }
  return { entries: central.length, bytes: pos };
}
function parseZipCentralDirectory(buf) {
  // buf — хвост архива или ровно central directory + EOCD.
  let eocdAt = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdAt = i;
      break;
    }
  }
  if (eocdAt === -1) throw new Error('repair-zip: не найден конец архива (EOCD)');
  const count = buf.readUInt16LE(eocdAt + 10);
  const cdSize = buf.readUInt32LE(eocdAt + 12);
  const cdOffset = buf.readUInt32LE(eocdAt + 16);
  return { count, cdSize, cdOffset, eocdAt };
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
    const name = cdBuf.toString('utf8', p + 46, p + 46 + nameLen);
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
  const paths = (o.paths || []).filter((p) => isSafeRelPath(p));
  const manifest = o.manifest;
  const stagingDir = o.stagingDir;
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  const probe = await fetchRangeChecked(fetchRange, url, 0, 0);
  const total = probe.total;
  if (!total) throw new Error('repair-zip: сервер не сообщил размер архива');
  const tailSize = Math.min(total, 4 * 1024 * 1024 + 65536);
  const tail = await fetchRangeChecked(fetchRange, url, total - tailSize, total - 1);
  const eocd = parseZipCentralDirectory(tail.buffer);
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
        } catch (e) {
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
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest + '.blitz-repair-tmp', data);
    fs.renameSync(dest + '.blitz-repair-tmp', dest);
    downloaded.push(rel);
    if (onProgress) {
      try {
        onProgress({ done: downloaded.length, total: paths.length, path: rel, downloadedBytes });
      } catch (e) {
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
async function applyRepair(opts) {
  const o = opts || {};
  const appDir = o.appDir;
  const stagingDir = o.stagingDir;
  const manifest = o.manifest;
  const paths = o.paths || [];
  const applied = [];
  const staged = []; // [{from, to}] абсолютные пути для помощника
  const asarPaths = paths.filter(isAsarEntryPath);
  const outsidePaths = paths.filter((p) => !isAsarEntryPath(p) && p !== ASAR_REL);
  // Пересборка asar нужна и когда биты записи, и когда не сошёлся сам
  // app.asar (заголовок/паддинг) при целых записях.
  if (asarPaths.length || paths.indexOf(ASAR_REL) !== -1) {
    const asarPath = path.join(appDir, ASAR_REL);
    const index = await readAsarIndex(asarPath);
    const substitutions = new Map();
    for (const rel of asarPaths) {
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
    // stagedAsar лежит по staging/apply/resources/app.asar, поэтому
    // корень для проверки — staging/apply.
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
      sha256: sha256Buffer(fs.readFileSync(stagedAsar)),
      size: fs.statSync(stagedAsar).size,
    }); // ПМ п.7
  }
  for (const rel of outsidePaths) {
    const from = path.join(stagingDir, rel);
    const to = path.join(appDir, rel);
    const data = fs.readFileSync(from);
    if (sha256Buffer(data) !== manifest.files[rel].sha256) {
      throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
    }
    if (isLockedClassPath(rel) || o.forceStage) {
      const stagedFile = path.join(stagingDir, 'apply', rel);
      fs.mkdirSync(path.dirname(stagedFile), { recursive: true });
      fs.copyFileSync(from, stagedFile);
      staged.push({
        from: stagedFile,
        to,
        rel,
        sha256: manifest.files[rel].sha256,
        size: manifest.files[rel].size,
      }); // ПМ п.7
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const tmp = to + '.blitz-repair-tmp';
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, to);
      applied.push(rel);
    } catch (e) {
      // Заблокирован / нет прав (Program Files) — staging + перезапуск.
      const stagedFile = path.join(stagingDir, 'apply', rel);
      fs.mkdirSync(path.dirname(stagedFile), { recursive: true });
      fs.copyFileSync(from, stagedFile);
      staged.push({
        from: stagedFile,
        to,
        rel,
        sha256: manifest.files[rel].sha256,
        size: manifest.files[rel].size,
      }); // ПМ п.7
    }
  }
  const plan = {
    version: manifest.version || '',
    createdAt: new Date().toISOString(),
    files: staged,
    appliedNow: applied,
  };
  if (staged.length) {
    fs.mkdirSync(stagingDir, { recursive: true });
    fs.writeFileSync(path.join(stagingDir, 'repair-plan.json'), JSON.stringify(plan, null, 2));
  }
  return { applied, staged, plan };
}
async function verifyStagedAsar(applyRoot, manifest) {
  const files = {};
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
  } catch (e) {
    return { state: 'broken', reason: 'план восстановления не читается' };
  }
  if (!plan || !Array.isArray(plan.files) || !plan.files.length) {
    return { state: 'broken', reason: 'план восстановления пуст' };
  }
  if (String(plan.version || '') !== String(appVersion || '')) {
    return { state: 'stale', plan };
  }
  for (const f of plan.files) {
    if (!f || typeof f.from !== 'string' || typeof f.to !== 'string' || !fs.existsSync(f.from)) {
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
  const applyRoot = path.resolve(stagingDir, 'apply');
  const appDir = path.resolve(o.appDir || '');
  const inside = (root, target) => {
    const rel = path.relative(root, path.resolve(target));
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  for (const f of scan.plan.files) {
    if (!isSafeRelPath(f.rel) || !/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) {
      return {
        ok: false,
        state: 'broken',
        reason: 'план без rel/sha256 — ремонт надо подготовить заново',
      };
    }
    if (!inside(applyRoot, f.from))
      return { ok: false, state: 'broken', reason: 'staged-файл вне staging: ' + f.rel };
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
    } catch (e) {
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
function applyStagedPlan(plan) {
  const done = [];
  for (const f of (plan && plan.files) || []) {
    fs.mkdirSync(path.dirname(f.to), { recursive: true });
    const tmp = f.to + '.blitz-repair-tmp';
    fs.copyFileSync(f.from, tmp);
    fs.renameSync(tmp, f.to);
    done.push(f.to);
  }
  return done;
}
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
// PowerShell-помощник применения при перезапуске: ждёт выхода
// приложения, копирует staged-файлы поверх установки (скрипт запускается
// с повышением через UAC — Program Files), чистит staging и запускает
// приложение обратно без повышения (через explorer.exe).
function buildSwapScript(plan, opts) {
  const o = opts || {};
  const lines = [
    '$ErrorActionPreference = "Stop"',
    '$pidToWait = ' + Number(o.pid || 0),
    'for ($i = 0; $i -lt 120; $i++) { if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 500 }',
    // Приложение так и не вышло за 60 с: НЕ копируем поверх работающего
    // exe (микс версий + смерть на первом залоченном файле). Staging и
    // план остаются — при следующем запуске кнопка применения вернётся.
    'if (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) { exit 1 }',
    'try {',
  ];
  for (const f of (plan && plan.files) || []) {
    lines.push(
      '  New-Item -ItemType Directory -Force -Path ' + psQuote(path.dirname(f.to)) + ' | Out-Null',
    );
    lines.push(
      '  Copy-Item -Force -LiteralPath ' + psQuote(f.from) + ' -Destination ' + psQuote(f.to),
    );
  }
  if (o.stagingDir) {
    lines.push(
      '  Remove-Item -Recurse -Force -LiteralPath ' +
        psQuote(o.stagingDir) +
        ' -ErrorAction SilentlyContinue',
    );
  }
  lines.push('} catch {');
  if (o.stagingDir) {
    // Ошибка копирования: staging не чистим (план восстановится при
    // запуске, применение можно повторить), причину пишем рядом.
    lines.push(
      '  try { Set-Content -LiteralPath ' +
        psQuote(path.join(o.stagingDir, 'repair-result.txt')) +
        ' -Value $_.Exception.Message } catch {}',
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
  buildSwapScript,
  repairReportText,
};
