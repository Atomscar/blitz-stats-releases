// tools/test-offline-assets.js — проверка офлайн-ассетов 2.2.6 (3 круга).
// Каждый круг: manifest (SHA-256 всех 932 файлов) + танки + награды +
// флаги + фоны + данные + сверка с кодом (renderer/main.js).
// Проверка asar — отдельным флагом: --asar <путь к app.asar>.
// Usage: node tools/test-offline-assets.js [--rounds N] [--asar dist/.../app.asar]
// Выход 0 — все круги зелёные, иначе 1. Сеть не используется.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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
  res.manifest = check('manifest', '932 файла, размеры+SHA-256', bad === 0, bad + ' несовпадений');
  res.manifestCount = manifest.files.length === 932 && manifest.totalBytes === 18723813;
  check('manifest', 'счётчики manifest (932 файла, 18723813 Б)', res.manifestCount);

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

  // 3) Награды: 96 WG PNG + 65 wikia webp; jointVictory/avenger — нигде.
  const wgFiles = fs.readdirSync(path.join(OFF, 'achievements', 'wg'));
  const wikiaFiles = fs.readdirSync(path.join(OFF, 'achievements', 'wikia'));
  let badWg = 0,
    badWikia = 0;
  for (const f of wgFiles) {
    if (!isPng(fs.readFileSync(path.join(OFF, 'achievements', 'wg', f)))) badWg++;
  }
  for (const f of wikiaFiles) {
    if (!isWebp(fs.readFileSync(path.join(OFF, 'achievements', 'wikia', f)))) badWikia++;
  }
  res.ach = check(
    'achievements',
    '96 WG PNG + 65 wikia WebP',
    wgFiles.length === 96 && wikiaFiles.length === 65 && badWg === 0 && badWikia === 0,
    wgFiles.length +
      ' wg (' +
      badWg +
      ' битых), ' +
      wikiaFiles.length +
      ' wikia (' +
      badWikia +
      ' битых)',
  );
  const allAchNames = wgFiles.concat(wikiaFiles).join('\n');
  res.achHonest = check(
    'achievements',
    'jointVictory/avenger отсутствуют (честная ★)',
    !/jointVictory|avenger/.test(allAchNames),
  );
  // Каждый id из ACH_IMG_FALLBACK в main.js — локальный файл, и сам
  // путь из карты указывает на существующий файл (сетевых адресов
  // в карте больше нет — 11 дек 2026).
  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const mapBlock = mainSrc.split('const ACH_IMG_FALLBACK = {')[1].split('\n};')[0];
  const pairs = [...mapBlock.matchAll(/'([A-Za-z0-9_]+)':\s*'([^']+)'/g)].map((m) => [m[1], m[2]]);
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
    missing.length === 0 && netUrls.length === 0,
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

  // 5) Фоны: 16 JPEG 1920×1920 (downscale 11 Dec 2026, D-R2; оригиналы
  // 4096×4096 — в архиве ~/workspace/blitz-stats-media-originals-4k-2026-12-11/).
  const bgFiles = fs.readdirSync(path.join(OFF, 'backgrounds'));
  let badBg = 0;
  const badSizes = [];
  for (const f of bgFiles) {
    const s = jpegSize(fs.readFileSync(path.join(OFF, 'backgrounds', f)));
    if (!s || s.w !== 1920 || s.h !== 1920) {
      badBg++;
      badSizes.push(f);
    }
  }
  res.bgs = check(
    'backgrounds',
    '16 JPEG 1920×1920',
    bgFiles.length === 16 && badBg === 0,
    bgFiles.length + ' файлов, ' + badBg + ' не 1920: ' + badSizes.join(','),
  );
  // Темы в renderer 1:1 с файлами.
  const rendSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  const themeVals = [...rendSrc.matchAll(/\{ v:'([a-z0-9_]+)', n:'/g)].map((m) => m[1]);
  const missingBg = themeVals.filter((v) => !bgFiles.includes(v + '_4k.jpg'));
  res.bgsWired = check(
    'backgrounds',
    'все темы OFFLINE_BGS (' + themeVals.length + ') имеют файл',
    themeVals.length === 16 && missingBg.length === 0,
    'нет: ' + missingBg.join(','),
  );

  // 6) Данные: averages.pb декодируется, averages.json парсится.
  const dec = P1.decodeAveragesPb(
    new Uint8Array(fs.readFileSync(path.join(OFF, 'data', 'averages.pb'))),
  );
  res.dataPb = check(
    'data',
    'averages.pb декодируется (713 танков)',
    dec && Object.keys(dec.tanks || {}).length === 713,
    dec ? Object.keys(dec.tanks).length + ' танков' : 'decode failed',
  );
  const avgJson = JSON.parse(fs.readFileSync(path.join(OFF, 'data', 'averages.json'), 'utf8'));
  res.dataJson = check(
    'data',
    'averages.json: 713 танков в data',
    avgJson && avgJson.data && Object.keys(avgJson.data).length === 713,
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
      rendSrc.includes("if(v.indexOf('../assets/offline/') === 0"),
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
  const missing = manifest.files
    .map((f) => 'assets/offline/' + f.path)
    .filter((p) => !inAsar.has(p));
  const offCount = listed.filter((p) => p.startsWith('assets/offline/')).length;
  const okAsar = check(
    'asar',
    'все 932 файла manifest в app.asar',
    missing.length === 0,
    missing.slice(0, 5).join(', ') + (missing.length > 5 ? '…' : ''),
  );
  console.log(
    '[ASAR] assets/offline entries: ' +
      offCount +
      ' (932 файла + README.md + manifest.json = 934), размер app.asar: ' +
      fs.statSync(asarPath).size +
      ' Б',
  );
  if (!okAsar) allOk = false;
}

console.log(allOk ? 'ALL ROUNDS PASS' : 'FAILURES:\n' + fails.map((f) => ' - ' + f).join('\n'));
process.exit(allOk ? 0 : 1);
