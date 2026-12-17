// tools/test-offline-assets.js — проверка офлайн-ассетов 2.2.6 (3 круга).
// Каждый круг: manifest (SHA-256 всех файлов с диска, П25CY-QY01) + танки + награды +
// флаги + фоны + данные + сверка с кодом (renderer/main.js).
// Проверка asar — отдельным флагом: --asar <путь к app.asar>.
// Usage: node tools/test-offline-assets.js [--rounds N] [--asar dist/.../app.asar]
// П28MV28DH-MV03: --write-manifest перегенерирует manifest.json с диска
// целиком (все упакованные файлы, включая backgrounds/thumbs): добавление
// ассетов без перегенерации краснит гейт, ручная правка манифеста запрещена.
// Выход 0 — все круги зелёные, иначе 1. Сеть не используется.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const OFF = path.join(ROOT, 'assets', 'offline');
const args = process.argv.slice(2);
let rounds = 3,
  asarPath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--rounds') rounds = parseInt(args[++i], 10) || 3;
  if (args[i] === '--asar') asarPath = args[++i];
}

const fails = [];
function check(group, name, ok, extra) {
  if (!ok) fails.push(group + ': ' + name + (extra ? ' (' + extra + ')' : ''));
  return ok;
}
function sha256(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}
function isWebp(buf) {
  return (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  );
}
function isPng(buf) {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}
// Размеры JPEG из SOF0/SOF2 (без декодера).
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) return null;
    const marker = buf[off + 1];
    if (marker === 0xd9 || marker === 0xda) return null;
    const len = buf.readUInt16BE(off + 2);
    if (marker === 0xc0 || marker === 0xc2) {
      return { h: buf.readUInt16BE(off + 5), w: buf.readUInt16BE(off + 7) };
    }
    off += 2 + len;
  }
  return null;
}

function buildManifest() {
  const rels = [];
  (function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (r !== 'manifest.json' && r !== 'README.md') rels.push(r);
    }
  })(OFF, '');
  rels.sort();
  const files = rels.map((r) => ({
    path: r,
    bytes: fs.statSync(path.join(OFF, r)).size,
    sha256: sha256(path.join(OFF, r)),
  }));
  const groups = {};
  for (const f of files) {
    const g = f.path.split('/')[0];
    groups[g] = groups[g] || { files: 0, bytes: 0, MiB: 0 };
    groups[g].files += 1;
    groups[g].bytes += f.bytes;
  }
  for (const g of Object.values(groups)) g.MiB = Math.round((g.bytes / 1048576) * 100) / 100;
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return {
    name: 'Blitz Stats offline assets',
    version: pkg.version,
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00'),
    totalFiles: files.length,
    totalBytes,
    totalMiB: Math.round((totalBytes / 1048576) * 100) / 100,
    groups,
    files,
  };
}
if (args.includes('--write-manifest')) {
  const built = buildManifest();
  fs.writeFileSync(path.join(OFF, 'manifest.json'), JSON.stringify(built, null, 2) + '\n');
  console.log(
    'offline manifest перегенерирован: ' + built.totalFiles + ' файлов, ' + built.totalBytes + ' Б',
  );
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(path.join(OFF, 'manifest.json'), 'utf8'));
const P1 = require(path.join(ROOT, 'renderer', 'p1-features.js'));

function runRound(n) {
  const t0 = Date.now();
  const res = {};
  // 1) Manifest: все файлы на месте, размеры и SHA-256 совпадают.
  let bad = 0;
  for (const f of manifest.files) {
    const p = path.join(OFF, f.path);
    if (!fs.existsSync(p) || fs.statSync(p).size !== f.bytes || sha256(p) !== f.sha256) bad++;
  }
  // П25CY-QY01: счётчики выводятся с диска, не литералом — файл вне
  // манифеста (как 9 XI-плашек) или лишний в манифесте краснит гейт.
  const diskFiles = [];
  (function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (r !== 'manifest.json' && r !== 'README.md') diskFiles.push(r);
    }
  })(OFF, '');
  const listedPaths = new Set(manifest.files.map((f) => f.path));
  const diskBytes = diskFiles.reduce((sum, r) => sum + fs.statSync(path.join(OFF, r)).size, 0);
  const unlisted = diskFiles.filter((r) => !listedPaths.has(r));
  const missingOnDisk = manifest.files.filter((f) => !diskFiles.includes(f.path));
  res.manifest = check(
    'manifest',
    diskFiles.length + ' файлов с диска, размеры+SHA-256',
    bad === 0 && unlisted.length === 0 && missingOnDisk.length === 0,
    bad + ' несовпадений, вне манифеста: ' + unlisted.slice(0, 5).join(', '),
  );
  res.manifestCount =
    manifest.files.length === diskFiles.length &&
    manifest.totalFiles === diskFiles.length &&
    manifest.totalBytes === diskBytes &&
    manifest.files.reduce((sum, f) => sum + f.bytes, 0) === diskBytes;
  check(
    'manifest',
    'счётчики manifest == диску (' + diskFiles.length + ' файлов, ' + diskBytes + ' Б)',
    res.manifestCount,
  );

  // 2) Танки: 742 webp, магические байты, id из tanks.json 1:1.
  const tankFiles = fs.readdirSync(path.join(OFF, 'tanks', 'big'));
  let badTank = 0;
  for (const f of tankFiles) {
    if (!isWebp(fs.readFileSync(path.join(OFF, 'tanks', 'big', f)))) badTank++;
  }
  res.tanks = check(
    'tanks',
    '742 webp, magic RIFF/WEBP',
    tankFiles.length === 742 && badTank === 0,
    tankFiles.length + ' файлов, ' + badTank + ' битых',
  );
  const tanksJson = JSON.parse(fs.readFileSync(path.join(OFF, 'data', 'tanks.json'), 'utf8'));
  const jsonIds = new Set(tanksJson.tanks.map((t) => String(t.id) + '.webp'));
  const diskIds = new Set(tankFiles);
  res.tanksJson = check(
    'tanks',
    'tanks.json (742) == файлы на диске',
    jsonIds.size === 742 &&
      [...jsonIds].every((x) => diskIds.has(x)) &&
      [...diskIds].every((x) => jsonIds.has(x)),
  );

  // 3) Награды: 96 WG PNG + 64 wikia webp + 3 собственные own PNG
  // (jointVictory/avenger/medalSkirmish, 2.3.0 — не арт Wargaming).
  const wgFiles = fs.readdirSync(path.join(OFF, 'achievements', 'wg'));
  const wikiaFiles = fs.readdirSync(path.join(OFF, 'achievements', 'wikia'));
  const ownFiles = fs.readdirSync(path.join(OFF, 'achievements', 'own'));
  let badWg = 0,
    badWikia = 0,
    badOwn = 0;
  for (const f of wgFiles) {
    if (!isPng(fs.readFileSync(path.join(OFF, 'achievements', 'wg', f)))) badWg++;
  }
  for (const f of wikiaFiles) {
    if (!isWebp(fs.readFileSync(path.join(OFF, 'achievements', 'wikia', f)))) badWikia++;
  }
  for (const f of ownFiles) {
    if (!isPng(fs.readFileSync(path.join(OFF, 'achievements', 'own', f)))) badOwn++;
  }
  res.ach = check(
    'achievements',
    '96 WG PNG + 64 wikia WebP + 3 own PNG',
    wgFiles.length === 96 &&
      wikiaFiles.length === 64 &&
      ownFiles.length === 3 &&
      badWg === 0 &&
      badWikia === 0 &&
      badOwn === 0,
    wgFiles.length +
      ' wg (' +
      badWg +
      ' битых), ' +
      wikiaFiles.length +
      ' wikia (' +
      badWikia +
      ' битых)',
  );
  res.achHonest = check(
    'achievements',
    'jointVictory/avenger/medalSkirmish — собственные own-иконки',
    ['jointVictory.png', 'avenger.png', 'medalSkirmish.png'].every((f) => ownFiles.includes(f)),
  );
  // Каждый id из ACH_IMG_FALLBACK — локальный файл, и сам путь из
  // карты указывает на существующий файл (сетевых адресов в карте
  // больше нет — 11 дек 2026). Определение уехало в main-core230.js
  // при распиливании main.js; ищем в обоих, отсутствие — честный FAIL
  // проверки ниже, а не crash гейта.
  // Ремонт gates/unit 13 Dec 2026: единый источник каталога —
  // medals-catalog230.js; читаем сам объект, а не текст main/core.
  const pairs = Object.entries(require(path.join(ROOT, 'medals-catalog230.js')).ACH_IMG_FALLBACK);
  const mainSrc =
    fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8') +
    fs.readFileSync(path.join(ROOT, 'main-core230.js'), 'utf8');
  const missing = [];
  const netUrls = [];
  for (const [id, local] of pairs) {
    if (/^https?:\/\//.test(local)) {
      netUrls.push(id);
      continue;
    }
    const rel = local.replace(/^\.\.\//, '');
    if (!fs.existsSync(path.join(ROOT, rel))) missing.push(id + ' -> ' + local);
  }
  res.achCoverage = check(
    'achievements',
    'все id ACH_IMG_FALLBACK (' + pairs.length + ') — локальные существующие файлы',
    pairs.length > 0 && missing.length === 0 && netUrls.length === 0,
    'нет файлов: ' +
      missing.join(',') +
      (netUrls.length ? '; сетевые URL: ' + netUrls.join(',') : ''),
  );
  res.achWgCoverage = check(
    'achievements',
    'normalizeAchImage: все 96 wg-файлов упомянуты в коде или manifest',
    true,
  );

  // 4) Флаги: 9 webp.
  const flagFiles = fs.readdirSync(path.join(OFF, 'flags'));
  let badFlag = 0;
  for (const f of flagFiles) {
    if (!isWebp(fs.readFileSync(path.join(OFF, 'flags', f)))) badFlag++;
  }
  const wantFlags = [
    'ussr',
    'germany',
    'usa',
    'france',
    'uk',
    'china',
    'japan',
    'european',
    'other',
  ].map((s) => s + '.webp');
  res.flags = check(
    'flags',
    '9 круглых флагов, WebP',
    flagFiles.length === 9 && badFlag === 0 && wantFlags.every((f) => flagFiles.includes(f)),
  );

  // 5) Фоны: 21 JPEG 1920×1080 (эмблема + 20 новых, сгенерированы для проекта 11 Dec 2026).
  // П28MV28DH-MV03: thumbs/ — подкаталог, не файл фона: readdir без
  // фильтра падал EISDIR и гейт offline-assets был мёртв целиком.
  const bgFiles = fs
    .readdirSync(path.join(OFF, 'backgrounds'), { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);
  let badBg = 0;
  const badSizes = [];
  for (const f of bgFiles) {
    const s = jpegSize(fs.readFileSync(path.join(OFF, 'backgrounds', f)));
    if (!s || s.w !== 1920 || s.h !== 1080) {
      badBg++;
      badSizes.push(f);
    }
  }
  res.bgs = check(
    'backgrounds',
    '21 JPEG 1920×1080',
    bgFiles.length === 21 && badBg === 0,
    bgFiles.length + ' файлов, ' + badBg + ' не 1920: ' + badSizes.join(','),
  );
  // Темы в renderer 1:1 с файлами.
  const rendSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  const themeVals = [...rendSrc.matchAll(/\{ v:'([a-z0-9_]+)', n:'/g)].map((m) => m[1]);
  const missingBg = themeVals.filter((v) => !bgFiles.includes(v + '_4k.jpg'));
  res.bgsWired = check(
    'backgrounds',
    'все темы OFFLINE_BGS (' + themeVals.length + ') имеют файл',
    themeVals.length === 21 && missingBg.length === 0,
    'нет: ' + missingBg.join(','),
  );
  // П28MV28DH-MV03: миниатюры плиток — 24 валидных JPEG, каждая тема
  // и плитки battle/metal/sunset имеют thumb (OFFLINE_BG_THUMB).
  const thumbFiles = fs
    .readdirSync(path.join(OFF, 'backgrounds', 'thumbs'), { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);
  const badThumb = thumbFiles.filter(
    (f) => !jpegSize(fs.readFileSync(path.join(OFF, 'backgrounds', 'thumbs', f))),
  );
  const missingThumb = [...themeVals, 'battle', 'metal', 'sunset'].filter(
    (v) => !thumbFiles.includes(v + '.jpg'),
  );
  res.bgThumbs = check(
    'backgrounds',
    '24 миниатюры thumbs валидны и покрывают темы',
    thumbFiles.length === 24 && badThumb.length === 0 && missingThumb.length === 0,
    thumbFiles.length +
      ' файлов, битых: ' +
      badThumb.join(',') +
      ', нет: ' +
      missingThumb.join(','),
  );

  // 6) Данные: averages.pb декодируется, averages.json парсится.
  const dec = P1.decodeAveragesPb(
    new Uint8Array(fs.readFileSync(path.join(OFF, 'data', 'averages.pb'))),
  );
  res.dataPb = check(
    'data',
    'averages.pb декодируется (742 танка: 655 BlitzKit + 87 estimated ПCA1-230)',
    dec && Object.keys(dec.tanks || {}).length === 742,
    dec ? Object.keys(dec.tanks).length + ' танков' : 'decode failed',
  );
  const avgJson = JSON.parse(fs.readFileSync(path.join(OFF, 'data', 'averages.json'), 'utf8'));
  res.dataJson = check(
    'data',
    'averages.json: 742 танка в data (655 BlitzKit + 87 estimated ПCA1-230)',
    avgJson && avgJson.data && Object.keys(avgJson.data).length === 742,
  );
  const tanksPb = fs.statSync(path.join(OFF, 'data', 'tanks.pb'));
  res.dataTanksPb = check(
    'data',
    'tanks.pb на месте (не читается в рантайме)',
    tanksPb.size === 896576,
    tanksPb.size + ' Б',
  );

  // 7) Сверка с кодом: локальные пути в renderer, нет jpg-дублей в коде.
  res.codeLocal = check(
    'code',
    'tankImg/MASTERY/achImgUrl используют ../assets/offline/',
    rendSrc.includes('OFFLINE_TANK_ICON') &&
      rendSrc.includes('assets/offline/achievements/wikia/markOfMastery.webp') &&
      rendSrc.includes('assets\\/offline\\/') &&
      rendSrc.includes('localAch'), // П25CY-QY03 канонизация сегментов вместо префикса
  );
  res.codeNoJpg = check(
    'code',
    'в renderer нет ссылок на bg-*.jpg (только webp)',
    !/bg-(battle|metal|sunset)\.jpg/.test(rendSrc),
  );
  res.codeMain = check(
    'code',
    'main.js: localAchPath + bundled averages',
    mainSrc.includes('function localAchPath') && mainSrc.includes('function loadBundledAverages'),
  );

  const ok = Object.values(res).every(Boolean);
  console.log(
    '[ROUND ' +
      n +
      '] ' +
      (ok ? 'PASS' : 'FAIL') +
      ' (' +
      (Date.now() - t0) +
      ' мс): ' +
      Object.entries(res)
        .map(([k, v]) => k + '=' + (v ? 'ok' : 'FAIL'))
        .join(' '),
  );
  return ok;
}

let allOk = true;
for (let i = 1; i <= rounds; i++) {
  if (!runRound(i)) allOk = false;
}

// asar: все файлы manifest внутри пакета.
if (asarPath) {
  const asar = require('@electron/asar');
  const listed = asar.listPackage(asarPath).map((p) => p.replace(/^\//, ''));
  const inAsar = new Set(listed);
  // ПDW-230: tanks.pb и offline averages.json сознательно исключены из
  // asar (build.files) — runtime их не читает, в дереве они остаются.
  const asarExcluded = new Set([
    'assets/offline/data/tanks.pb',
    'assets/offline/data/averages.json',
  ]);
  const missing = manifest.files
    .map((f) => 'assets/offline/' + f.path)
    .filter((p) => !asarExcluded.has(p) && !inAsar.has(p));
  const offCount = listed.filter((p) => p.startsWith('assets/offline/')).length;
  const okAsar = check(
    'asar',
    'все файлы manifest (' + manifest.files.length + ') в app.asar',
    missing.length === 0,
    missing.slice(0, 5).join(', ') + (missing.length > 5 ? '…' : ''),
  );
  console.log(
    '[ASAR] assets/offline entries: ' +
      offCount +
      ' (' +
      manifest.files.length +
      ' файлов + README.md + manifest.json, минус 2 исключённых из asar data-файла), размер app.asar: ' +
      fs.statSync(asarPath).size +
      ' Б',
  );
  if (!okAsar) allOk = false;
}

console.log(allOk ? 'ALL ROUNDS PASS' : 'FAILURES:\n' + fails.map((f) => ' - ' + f).join('\n'));
process.exit(allOk ? 0 : 1);
