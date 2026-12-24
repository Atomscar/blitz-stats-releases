// build-makensis.cjs — ПDT7-230: installer/portable собираются одной
// командой, VERSION берётся из package.json (не руками /DVERSION=...,
// дрейф версии установщика против приложения исключён).
// Usage: node tools/build-makensis.cjs installer|portable [--dry-run]
// FH03-230: prerelease x.y.z-(alpha|beta|rc).N как в .nsi, неизвестные
// argv — ошибка (не тихая сборка), --dry-run проверяет .nsi и dist,
// версия makensis проверяется (makensis --version / -VERSION, >= 3.11).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto'); /* DH1914D16-ZHH01 */
const { verifyManifestSignature } = require('../integrity-core7.js');

const TARGETS = { installer: 'installer.nsi', portable: 'portable.nsi' };
const VERSION_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/;
const MAKENSIS_MIN = [3, 11];

function isValidVersion(version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) return false;
  // П29RX29-RX06: prerelease-номер тоже ≤65535, как NSI/канал (LN01).
  return version
    .split('-')
    .flatMap((part) => part.split('.'))
    .filter((c) => /^\d+$/.test(c))
    .every((c) => Number(c) <= 65535);
}

function buildArgs(target, version, rootDir) {
  if (!TARGETS[target]) throw new Error('target должен быть installer|portable: ' + target);
  if (!isValidVersion(version)) {
    throw new Error('версия не semver X.Y.Z[-alpha|beta|rc.N]: ' + version);
  }
  return ['-DVERSION=' + version, path.join(rootDir, TARGETS[target])];
}

function parseArgs(argv) {
  const rest = argv.slice(2);
  const target = rest[0];
  if (!TARGETS[target]) throw new Error('target должен быть installer|portable: ' + target);
  let dryRun = false;
  for (const a of rest.slice(1)) {
    if (a === '--dry-run' && !dryRun) dryRun = true;
    else throw new Error('неизвестный аргумент: ' + a + ' (допустим только --dry-run)');
  }
  return { target, dryRun };
}

// "v3.11" / "3.09-4" -> [3, 11] / [3, 9]; мусор -> null.
// ПLT11-230: версия привязана к makensis/v-префиксу/началу строки —
// 'build 2026.12 makensis v3.09' даёт [3,9], а не дату сборки.
function parseMakensisVersion(text) {
  const s = String(text || '');
  const m =
    /makensis[^\d\n]*v?(\d+)\.(\d+)/i.exec(s) ||
    /^\s*v?(\d+)\.(\d+)/.exec(s) ||
    /\bv(\d+)\.(\d+)\b/.exec(s);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// Ф56Q (release-build #10): ENOENT называл только факт, не действие —
// на windows-2025 NSIS не предустановлен, и по логу не было видно, чем
// чинить. Отказ при ENOENT обязан называть установку закреплённого
// NSIS 3.11 (tools/install-nsis.cjs, в CI каталог уходит в GITHUB_PATH).
function makensisSpawnErrorMessage(error) {
  const base = 'makensis не запускается: ' + (error?.message || String(error));
  if (error?.code !== 'ENOENT') return base;
  return (
    base +
    ' — makensis нет в PATH: поставь закреплённый NSIS 3.11 командой' +
    ' node tools/install-nsis.cjs (в CI шаг release-build добавляет' +
    ' каталог makensis.exe в PATH через GITHUB_PATH), локально добавь' +
    ' каталог makensis.exe в PATH и проверь makensis -VERSION'
  );
}

function checkMakensisVersion(spawn) {
  const run = spawn || spawnSync;
  const res = run('makensis', ['-VERSION'], { encoding: 'utf8', timeout: 30000 });
  if (res.error) throw new Error(makensisSpawnErrorMessage(res.error));
  // ПLT11-230: exit != 0 — версия из stderr не доказана.
  if (res.status !== 0) {
    throw new Error('makensis -VERSION завершился с кодом ' + res.status);
  }
  const v = parseMakensisVersion((res.stdout || '') + (res.stderr || ''));
  if (!v) throw new Error('не удалось определить версию makensis');
  const ok = v[0] > MAKENSIS_MIN[0] || (v[0] === MAKENSIS_MIN[0] && v[1] >= MAKENSIS_MIN[1]);
  return { version: v, ok };
}

const DIST_EXCLUDED_TOP = new Set([
  /* DH2026D16-ZIG03 те же исключения, что File /r в обоих .nsi */ '.blitz-stats-install',
  '.blitz-stats-staging',
  '.blitz-stats-backup',
]);
function distSizeKB(distDir) {
  let bytes = 0;
  const walk = (d, top) => {
    /* DH2026D16-ZIG03 считается ровно поставляемый набор */
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (top && DIST_EXCLUDED_TOP.has(e.name)) continue;
      const p = path.join(d, e.name);
      let st;
      try {
        st = fs.lstatSync(p);
      } catch {
        continue;
      }
      if (st.isSymbolicLink())
        continue; /* DH2026D16-ZIG02/ZIG03 за symlink не ходим: гейт манифеста его отвергает */
      if (st.isDirectory()) walk(p, false);
      else if (st.isFile()) bytes += st.size;
    }
  };
  walk(distDir, true);
  return Math.round(bytes / 1024);
}

// HO02-230 (остаток AA3): манифест целостности проверяется по версии
// и подписи, а не только по наличию: устаревший подписанный манифест
// прежней версии в dist раньше проходил сборку, а у покупателя
// целостность падала на каждой проверке. Публичный ключ — тот же,
// что вшит в приложение (main.js), как в verify-release-channel.
function checkIntegrityManifest(rootDir, pkg, appRoot) {
  const manifestPath = path.join(
    rootDir,
    'dist',
    'win-unpacked',
    'resources',
    'integrity-manifest.json',
  );
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (manifest?.app !== 'blitz-stats' || manifest?.kind !== 'integrity-manifest')
    throw new Error('resources/integrity-manifest.json не похож на манифест Blitz Stats');
  if (manifest.version !== pkg.version)
    throw new Error(
      'версия манифеста ' +
        manifest.version +
        ' != версии пакета ' +
        pkg.version +
        ' — перегенерируй манифест',
    );
  const signatureB64 = fs.readFileSync(manifestPath + '.sig', 'utf8').trim();
  const main = fs.readFileSync(path.join(appRoot, 'main.js'), 'utf8');
  const keyMatch = main.match(/const LATEST_YML_PUBLIC_KEY_PEM = '([^']+)'/);
  if (!keyMatch) throw new Error('в main.js не найден LATEST_YML_PUBLIC_KEY_PEM');
  const verdict = verifyManifestSignature(
    manifestBytes,
    signatureB64,
    keyMatch[1].replace(/\\n/g, '\n'),
  );
  if (!verdict.ok) throw new Error('подпись манифеста не сошлась (' + verdict.reason + ')');
  // П28OB28-OB06 (остаток HO02): покрытие перепроверяется здесь, а не
  // только версия+подпись: подписанная пара, оставшаяся после красной
  // самопроверки make-integrity-manifest, не должна собирать релиз с
  // красной целостностью у покупателей. Каждый файл dist (кроме самой
  // пары и Uninstall.exe) обязан быть в манифесте с тем же размером, и
  // каждая не-asar запись манифеста обязана лежать в dist.
  const distDir = path.join(rootDir, 'dist', 'win-unpacked');
  const exempt = new Set([
    'resources/integrity-manifest.json',
    'resources/integrity-manifest.json.sig',
    'Uninstall.exe',
    '.blitz-stats-install',
    '.blitz-stats-staging',
    '.blitz-stats-backup',
  ]);
  const declared = manifest.files && typeof manifest.files === 'object' ? manifest.files : {};
  const onDisk = new Map();
  const badEntries =
    []; /* DH2026D16-ZIG02 symlink/junction/не-регулярный/пустой каталог не уезжают покупателю */
  const walkDist = (dir, prefix) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (prefix && entries.length === 0) badEntries.push(prefix + ' (пустой каталог)');
    for (const e of entries) {
      const rel = prefix ? prefix + '/' + e.name : e.name;
      if (!prefix && DIST_EXCLUDED_TOP.has(e.name))
        continue; /* DH2026D16-ZIG03 маркеры не поставляются */
      const st = fs.lstatSync(path.join(dir, e.name));
      if (st.isSymbolicLink()) badEntries.push(rel + ' (symlink/junction)');
      else if (st.isDirectory()) walkDist(path.join(dir, e.name), rel);
      else if (st.isFile()) onDisk.set(rel, st.size);
      else badEntries.push(rel + ' (не обычный файл)');
    }
  };
  walkDist(distDir, '');
  if (badEntries.length)
    throw new Error(
      'в dist записи вне подписанной поставки: ' +
        badEntries.slice(0, 10).join(', ') +
        ' — убери symlink/пустые каталоги из dist до сборки',
    );
  const uncovered = [...onDisk.keys()].filter((rel) => !exempt.has(rel) && !(rel in declared));
  const sizeMismatch = [...onDisk.entries()]
    .filter(([rel, size]) => rel in declared && declared[rel] && declared[rel].size !== size)
    .map(([rel]) => rel);
  const sha256Mismatch = [
    ...onDisk.keys(),
  ] /* DH1914D16-ZHH01 содержимое сверяется по sha256 манифеста, не только размер: файл того же размера с чужим содержимым сборку не проходит */
    .filter((rel) => rel in declared && declared[rel] && !exempt.has(rel))
    .filter((rel) => {
      const want = declared[rel].sha256;
      if (typeof want !== 'string' || !/^[0-9a-f]{64}$/i.test(want))
        return true; /* DH1914D16-ZHH01 запись без sha256 — не покрытие */
      const got = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(distDir, rel)))
        .digest('hex'); /* DH1914D16-ZHH01 */
      return got !== want.toLowerCase();
    });
  const missingOnDisk = Object.keys(declared).filter(
    (rel) => !rel.startsWith('resources/app.asar/') && !exempt.has(rel) && !onDisk.has(rel),
  );
  if (uncovered.length || sizeMismatch.length || sha256Mismatch.length || missingOnDisk.length) {
    /* DH1914D16-ZHH01 */
    throw new Error(
      'манифест не покрывает dist: вне манифеста [' +
        uncovered.slice(0, 10).join(', ') +
        '], размер расходится [' +
        sizeMismatch.slice(0, 10).join(', ') +
        '], sha256 расходится [' /* DH1914D16-ZHH01 */ +
        sha256Mismatch.slice(0, 10).join(', ') +
        '], нет в dist [' +
        missingOnDisk.slice(0, 10).join(', ') +
        '] — перегенерируй манифест',
    );
  }
  return { version: manifest.version };
}

// П28OB28-OB03: белый список верхнего уровня dist/win-unpacked поименно.
// Посторонний файл (например, Blitz Stats.exe.fuses-bak-<pid>-<hex>
// после падения set-fuses между backup и unlink) раньше копировался
// File /r целиком покупателю, не удалялся деинсталлятором и возвращался
// MoveBackExtras как файл пользователя. Известны файлы Electron,
// extra-файлы манифеста (icon.ico, refresh-taskbar-icon.ps1) и маркеры
// установщика; всё остальное — громкий отказ до makensis.
// biome-ignore format: белый список уплотнён по три имени в строке (лимит 600)
// Ф56O: Electron 45 win-dist штатно несёт dxcompiler.dll (DirectX
// Shader Compiler для Chromium WebGPU/Dawn) и electron_wer.dll
// (Windows Error Reporting helper), который electron-builder
// переименовывает в <exe>_wer.dll рядом с exe; список был составлен
// по dist без них, и release-build падал на штатных файлах.
const DIST_TOP_LEVEL_KNOWN = new Set([
  'Blitz Stats.exe', 'Blitz Stats_wer.dll', 'LICENSE.electron.txt',
  'LICENSES.chromium.html', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
  'd3dcompiler_47.dll', 'dxcompiler.dll', 'ffmpeg.dll',
  'icudtl.dat', 'libEGL.dll', 'libGLESv2.dll',
  'locales', 'resources', 'resources.pak',
  'snapshot_blob.bin', 'swiftshader', 'v8_context_snapshot.bin',
  'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll',
  'icon.ico', 'refresh-taskbar-icon.ps1', '.blitz-stats-install',
  '.blitz-stats-staging', '.blitz-stats-backup',
]);
function checkDistTopLevel(rootDir) {
  const distDir = path.join(rootDir, 'dist', 'win-unpacked');
  const shipped = fs.readdirSync(distDir);
  const unknown = shipped.filter((name) => !DIST_TOP_LEVEL_KNOWN.has(name));
  if (unknown.length) {
    throw new Error(
      'в dist/win-unpacked посторонние файлы верхнего уровня: ' +
        unknown.join(', ') +
        ' — убери мусор (например, .fuses-bak-* после падения set-fuses) ' +
        'или добавь известный файл в белый список поименно',
    );
  }
  // Ф56O: известное имя dll не доказательство происхождения: каждая
  // штатная dll верхнего уровня обязана быть PE x64 (подмена мусором
  // или x86-сборкой красная поименно); содержимое сверх того покрыто
  // sha256 подписанного манифеста в checkIntegrityManifest.
  for (const name of shipped.filter((n) => n.endsWith('.dll'))) {
    const file = path.join(distDir, name);
    const head = Buffer.alloc(4096);
    const fd = fs.openSync(file, 'r');
    let read = 0;
    try {
      read = fs.readSync(fd, head, 0, head.length, 0);
    } finally {
      fs.closeSync(fd);
    }
    const peOff = isPeExecutable(head.subarray(0, read)) ? head.readUInt32LE(0x3c) : 0;
    if (!peOff || peOff + 6 > read || head.readUInt16LE(peOff + 4) !== 0x8664)
      throw new Error(
        'штатная dll dist/win-unpacked не PE x64: ' + name + ' — пересобери dist (Electron 45)',
      );
  }
  return { shipped };
}

// HO03-230 (остаток FH02): список известных файлов backup\resources
// в installer.nsi сверяется с реальным dist (+ пара манифеста,
// которая генерируется после сборки приложения): следующий новый
// файл resources не повторит BackupKeep=1 навсегда молча.
function checkBackupKnownList(rootDir) {
  const nsi = fs.readFileSync(path.join(rootDir, 'installer.nsi'), 'utf8');
  const start = nsi.indexOf('Function CheckBackupSubtreeExtras');
  const end = nsi.indexOf('Function MoveBackExtras', start);
  if (start < 0 || end < 0) throw new Error('в installer.nsi нет CheckBackupSubtreeExtras');
  const known = new Set();
  for (const m of nsi.slice(start, end).matchAll(/StrCmp \$9 "([^"]+)" check_res_next/g))
    known.add(m[1]);
  const resourcesDir = path.join(rootDir, 'dist', 'win-unpacked', 'resources');
  const shipped = fs.readdirSync(resourcesDir);
  const expected = new Set([...shipped, 'integrity-manifest.json', 'integrity-manifest.json.sig']);
  const missing = [...expected].filter((name) => !known.has(name));
  if (missing.length)
    throw new Error(
      'CheckBackupSubtreeExtras не знает файлы resources: ' +
        missing.join(', ') +
        ' — добавь в список известных, иначе BackupKeep=1 при каждом upgrade',
    );
  // П28OB28-OB01: вложенный уровень resources/app.asar.unpacked сверяется
  // так же: верхние записи asarUnpack из src-build/package.json и реальный
  // dist обязаны быть известны check_unpacked_loop поименно, иначе
  // второй upgrade подряд встаёт на backup_stale Abort.
  const knownUnpacked = new Set();
  for (const m of nsi.slice(start, end).matchAll(/StrCmp \$9 "([^"]+)" check_unpacked_next/g))
    knownUnpacked.add(m[1]);
  const expectedUnpacked = new Set();
  const srcPkgPath = path.join(rootDir, 'src-build', 'package.json');
  if (fs.existsSync(srcPkgPath)) {
    const srcPkg = JSON.parse(fs.readFileSync(srcPkgPath, 'utf8'));
    for (const pat of srcPkg.build?.asarUnpack || []) {
      if (pat.startsWith('node_modules/')) expectedUnpacked.add('node_modules');
      else if (pat === '*.traineddata') {
        expectedUnpacked.add('eng.traineddata');
        expectedUnpacked.add('rus.traineddata');
      } else expectedUnpacked.add(pat.split('/')[0]);
    }
  }
  const unpackedDir = path.join(resourcesDir, 'app.asar.unpacked');
  if (fs.existsSync(unpackedDir))
    for (const name of fs.readdirSync(unpackedDir)) expectedUnpacked.add(name);
  const missingUnpacked = [...expectedUnpacked].filter((name) => !knownUnpacked.has(name));
  if (missingUnpacked.length)
    throw new Error(
      'CheckBackupSubtreeExtras не знает записи app.asar.unpacked: ' +
        missingUnpacked.join(', ') +
        ' — добавь в check_unpacked_loop, иначе BackupKeep=1 при каждом upgrade',
    );
  return { known: [...known], shipped, knownUnpacked: [...knownUnpacked] };
}

// П23FS232: File /r дистрибутива уже даёт секции размер
// распакованной копии, AddSize прибавляется поверх размера файлов
// секции — это только небольшой запас (<=5% dist), а не вторая
// копия: страница папки требовала вдвое больше свободного места,
// чем нужно промежуточной копии. Порог свободного места portable
// назван одной распакованной копией и сверяется с реальным dist
// (>5% — стоп), текст сообщения — по порогу.
function checkAddSize(rootDir) {
  const distKB = distSizeKB(path.join(rootDir, 'dist', 'win-unpacked'));
  let addSize = null;
  let unpackedKB = null;
  for (const name of ['installer.nsi', 'portable.nsi']) {
    /* DH1946D16-ZHS01 оба .nsi сверяются с dist при обоих target */
    const nsi = fs.readFileSync(path.join(rootDir, name), 'utf8');
    const m = /^\s*AddSize\s+(\d+)/m.exec(nsi);
    if (!m) throw new Error('в ' + name + ' нет AddSize');
    const size = Number(m[1]);
    if (addSize != null && size !== addSize)
      throw new Error(
        'AddSize installer.nsi ' +
          addSize +
          ' KB и portable.nsi ' +
          size +
          ' KB расходятся: один запас — одно число',
      );
    addSize = size;
    if (size > distKB * 0.05) {
      throw new Error(
        'AddSize ' +
          size +
          ' KB в ' +
          name +
          ' больше 5% dist ' +
          distKB +
          ' KB: AddSize прибавляется поверх File-копии, вторая копия в требовании свободного места запрещена',
      );
    }
    if (name === 'portable.nsi') {
      const threshold = /\$0 < (\d+)/.exec(nsi);
      if (!threshold)
        throw new Error('в portable.nsi нет порога свободного места одной распакованной копии');
      unpackedKB = Number(threshold[1]);
      if (Math.abs(unpackedKB - distKB) > distKB * 0.05)
        throw new Error(
          'порог свободного места portable.nsi ' +
            unpackedKB +
            ' KB расходится с dist ' +
            distKB +
            ' KB (>5%): обнови порог по измеренному dist',
        );
      const mb = Math.round(unpackedKB / 1000);
      const texts = [...nsi.matchAll(/MsgPortableNoSpace[^\n]*?(\d+)\s*(?:MB|МБ)/g)].map((x) =>
        Number(x[1]),
      );
      if (!texts.length || texts.some((v) => v !== mb))
        throw new Error(
          'текст MsgPortableNoSpace portable.nsi не равен ' +
            mb +
            ' МБ по порогу ' +
            unpackedKB +
            ' KB',
        );
    }
  }
  // П23FS234 (QC 23:29): резерв приложения и подпись страницы папки
  // сверяются с измеренным dist так же, как порог portable (>5% — стоп).
  const planPath = ['src/update-plan.js', 'src-build/update-plan.js']
    .map((rel) => path.join(rootDir, rel))
    .find((f) => fs.existsSync(f));
  if (!planPath) throw new Error('update-plan.js не найден рядом с installer.nsi');
  const plan = fs.readFileSync(planPath, 'utf8');
  const reserve = /UNPACKED_RESERVE_BYTES = (\d+) \* 1024/.exec(plan);
  if (!reserve) throw new Error('в update-plan.js нет UNPACKED_RESERVE_BYTES');
  if (Math.abs(Number(reserve[1]) - distKB) > distKB * 0.05)
    throw new Error(
      'резерв update-plan.js ' + reserve[1] + ' KB расходится с dist ' + distKB + ' KB (>5%)',
    );
  const installerNsi = fs.readFileSync(path.join(rootDir, 'installer.nsi'), 'utf8');
  const dirMb = Math.round(distKB / 1000);
  const dirTexts = [...installerNsi.matchAll(/MsgDirTop[^\n]*?(\d+)\s*(?:MB|МБ)/g)].map((x) =>
    Number(x[1]),
  );
  if (dirTexts.length !== 3 || dirTexts.some((v) => Math.abs(v - dirMb) > dirMb * 0.05))
    throw new Error('подпись MsgDirTop installer.nsi не равна ' + dirMb + ' МБ по dist');
  // П23FS234 остаток (QC 01:44): тихий порог установщика и тексты
  // отказа сверяются с dist+запас той же формой, что portable.
  const quiet = /\$0 < (\d+)/.exec(installerNsi);
  if (!quiet) throw new Error('в installer.nsi нет тихого порога свободного места');
  const quietKB = Number(quiet[1]);
  if (Math.abs(quietKB - (distKB + addSize)) > distKB * 0.05)
    throw new Error(
      'тихий порог installer.nsi ' +
        quietKB +
        ' KB расходится с dist+запас ' +
        (distKB + addSize) +
        ' KB (>5%)',
    );
  const quietMb = Math.round(quietKB / 1000);
  const noSpaceTexts = [...installerNsi.matchAll(/MsgNoSpace[^\n]*?(\d+)\s*(?:MB|МБ)/g)].map((x) =>
    Number(x[1]),
  );
  if (noSpaceTexts.length !== 3 || noSpaceTexts.some((v) => v !== quietMb))
    throw new Error('текст MsgNoSpace installer.nsi не равен ' + quietMb + ' МБ по тихому порогу');
  return { addSize, distKB, unpackedKB };
}

// ПME11-230: ожидаемый артефакт по target+версии (OutFile в .nsi).
function expectedOutFile(target, version, rootDir) {
  if (target === 'installer') return path.join(rootDir, 'BlitzStats-Setup-' + version + '.exe');
  if (target === 'portable') return path.join(rootDir, 'BlitzStats-Portable-' + version + '.exe');
  throw new Error('target должен быть installer|portable: ' + target);
}

// DH2024-B8: PE-проверка: MZ + PE-сигнатура по e_lfanew. Свежий мусор
// >1 МБ (не exe) артефактом не считается.
function isPeExecutable(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x40) return false;
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) return false; // MZ
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff < 0x40 || peOff + 4 > buf.length) return false;
  return (
    buf[peOff] === 0x50 && buf[peOff + 1] === 0x45 && buf[peOff + 2] === 0 && buf[peOff + 3] === 0
  );
}

// DH1519-JD06: версия читается именно из version-resource
// (StringFileInfo FileVersion/ProductVersion), а не
// подстрокой где угодно в файле ('12.3.0' в оверлее — не версия).
// Ф56P: ключ ресурса — VS_VERSION_INFO (Electron/Chromium и resedit
// electron-builder 26 пишут именно так) или VS_VERSIONINFO (прежняя
// форма); обе — честные формы одного VS_VERSIONINFO-ресурса. Ключ
// обязан стоять на своём месте структуры (offset 6, после
// wLength/wValueLength/wType): подстрока где угодно не доказательство,
// прежний includes('VS_VERSIONINFO') реальный Electron exe отвергал.
function hasVersionInfoKey(versionData) {
  if (!Buffer.isBuffer(versionData) || versionData.length < 6) return false;
  const keyAt6 = (key) => {
    const kb = Buffer.from(key + '\0', 'utf16le');
    return versionData.length >= 6 + kb.length && versionData.subarray(6, 6 + kb.length).equals(kb);
  };
  return keyAt6('VS_VERSION_INFO') || keyAt6('VS_VERSIONINFO');
}

function peVersionInfo(buf) {
  if (!isPeExecutable(buf)) return null;
  try {
    const peOff = buf.readUInt32LE(0x3c);
    const numSections = buf.readUInt16LE(peOff + 6);
    const optSize = buf.readUInt16LE(peOff + 20);
    const opt = peOff + 24;
    const magic = buf.readUInt16LE(opt);
    const dataDir = opt + (magic === 0x20b ? 112 : 96);
    const rsrcRva = buf.readUInt32LE(dataDir + 2 * 8);
    const rsrcSize = buf.readUInt32LE(dataDir + 2 * 8 + 4);
    if (!rsrcRva || !rsrcSize) return null;
    const sections = [];
    for (let i = 0; i < numSections; i++) {
      const s = opt + optSize + i * 40;
      sections.push({
        vsize: buf.readUInt32LE(s + 8),
        vaddr: buf.readUInt32LE(s + 12),
        rawSize: buf.readUInt32LE(s + 16),
        rawPtr: buf.readUInt32LE(s + 20),
      });
    }
    const rvaToOff = (rva) => {
      for (const s of sections) {
        const span = Math.max(s.vsize, s.rawSize);
        if (rva >= s.vaddr && rva < s.vaddr + span) return s.rawPtr + (rva - s.vaddr);
      }
      return null;
    };
    const rsrcOff = rvaToOff(rsrcRva);
    if (rsrcOff == null) return null;
    const entries = (dirOff) => {
      const named = buf.readUInt16LE(dirOff + 12);
      const ids = buf.readUInt16LE(dirOff + 14);
      const out = [];
      for (let i = 0; i < named + ids; i++) {
        const e = dirOff + 16 + i * 8;
        out.push({ name: buf.readUInt32LE(e), off: buf.readUInt32LE(e + 4) });
      }
      return out;
    };
    /* DH1146D16-ZCC10 все языковые записи RT_VERSION, не последняя. */
    const versionEntries = [];
    for (const type of entries(rsrcOff)) {
      if (type.name !== 16 || !(type.off & 0x80000000)) continue; // RT_VERSION
      for (const name of entries(rsrcOff + (type.off & 0x7fffffff))) {
        if (!(name.off & 0x80000000)) continue;
        for (const lang of entries(rsrcOff + (name.off & 0x7fffffff))) {
          if (lang.off & 0x80000000) continue;
          const de = rsrcOff + lang.off;
          const dataRva = buf.readUInt32LE(de);
          const size = buf.readUInt32LE(de + 4);
          const off = rvaToOff(dataRva);
          if (off != null && size > 0 && off + size <= buf.length)
            versionEntries.push(buf.subarray(off, off + size));
        }
      }
    }
    if (!versionEntries.length) return null;
    const parsed = [];
    for (const versionData of versionEntries) {
      if (!hasVersionInfoKey(versionData)) return null;
      const out = {};
      for (const key of ['FileVersion', 'ProductVersion']) {
        const keyBuf = Buffer.from(key + '\0', 'utf16le');
        const at = versionData.indexOf(keyBuf);
        if (at < 0) continue;
        let p = at + keyBuf.length;
        while (p % 4 !== 0) p++;
        let end = p;
        while (end + 1 < versionData.length && versionData.readUInt16LE(end) !== 0) end += 2;
        out[key] = versionData.subarray(p, end).toString('utf16le').trim();
      }
      if (!Object.keys(out).length) return null;
      parsed.push(out);
    }
    return parsed;
  } catch {
    return null;
  }
}
function peContainsVersion(file, version) {
  const entries = peVersionInfo(fs.readFileSync(file));
  if (!entries?.length) return false;
  const want = String(version);
  // Гейт равен рантайму NSIS: ресурс ровно X.Y.Z или X.Y.Z.0,
  // X.Y.Z.1 сборку не проходит, чтобы установщик не отклонил свой exe.
  const matchWant = (v, w) => v === w || v === w + '.0';
  /* DH1146D16-ZCC03 prerelease: ProductVersion несёт полную версию
     (beta.1 и beta.2 различимы), FileVersion может нести ядро/ядро.N
     или полную; запись только с ядром FileVersion beta не доказывает. */
  if (want.includes('-')) {
    const core = want.split('-')[0];
    return entries.every(
      (info) =>
        matchWant(info.ProductVersion, want) &&
        (info.FileVersion === undefined ||
          matchWant(info.FileVersion, want) ||
          matchWant(info.FileVersion, core)),
    );
  }
  /* ПDH0529D16-VV10: каждая языковая запись обязана нести версию и ни одно присутствующее значение не расходится с ожидаемым. */
  return entries.every(
    (info) =>
      [info.FileVersion, info.ProductVersion].some((v) => typeof v === 'string') &&
      [info.FileVersion, info.ProductVersion].every((v) => v === undefined || matchWant(v, want)),
  );
}

// Ф56P: фактические значения ресурса в тексте отказа — «не несёт
// версию» без них отправляло пересобирать исправный dist.
function peVersionActual(file) {
  try {
    const entries = peVersionInfo(fs.readFileSync(file));
    if (!entries?.length) return 'version-resource не читается';
    return entries
      .map(
        (e) =>
          'FileVersion=' + (e.FileVersion ?? '—') + ', ProductVersion=' + (e.ProductVersion ?? '—'),
      )
      .join('; ');
  } catch {
    return 'version-resource не читается';
  }
}

function checkDistExeVersion(distExe, version) {
  // HO05-230: архитектура x64 проверяется у exe приложения в dist,
  // а не у NSIS-стаба установщика (стаб стандартно I386).
  const head = Buffer.alloc(4096);
  const fd = fs.openSync(distExe, 'r');
  try {
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const peOff = isPeExecutable(head) ? head.readUInt32LE(0x3c) : 0;
  if (!peOff || peOff + 6 > head.length || head.readUInt16LE(peOff + 4) !== 0x8664) {
    throw new Error('dist/win-unpacked exe не PE x64 (machine != AMD64) — пересобери dist под x64');
  }
  const distExeVersionOk = peContainsVersion(distExe, version);
  if (!distExeVersionOk) {
    throw new Error(
      'dist/win-unpacked exe не несёт версию ' +
        version +
        ' (фактически: ' +
        peVersionActual(distExe) +
        ') — пересобери dist',
    );
  }
  return true;
}

// ПME11-230: post-check после makensis: артефакт существует, не пустой
// и свежее старта сборки — устаревшая сборка не выдаётся за новую.
function verifyArtifact(file, startedAtMs, expectedVersion) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (_e) {
    throw new Error('makensis не создал артефакт: ' + file);
  }
  if (!st.isFile() || st.size <= 50_000_000) {
    /* DH2026D16-ZIG04 тот же пол >50 МБ, что канал */
    throw new Error('артефакт подозрительно мал (' + st.size + ' байт, ожидалось >50 МБ): ' + file);
  }
  if (typeof startedAtMs === 'number' && st.mtimeMs < startedAtMs - 2000) {
    throw new Error('артефакт устаревший (mtime до старта сборки): ' + file);
  }
  const head = Buffer.alloc(Math.min(st.size, 4096));
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!isPeExecutable(head)) {
    throw new Error('артефакт не PE-exe (нет MZ/PE-сигнатуры): ' + file);
  }
  if (expectedVersion && !peContainsVersion(file, expectedVersion)) {
    throw new Error(
      'артефакт не несёт версию ' +
        expectedVersion +
        ' (фактически: ' +
        peVersionActual(file) +
        '): ' +
        file,
    );
  }
  return { file, size: st.size, mtimeMs: st.mtimeMs };
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  const appRoot = path.join(__dirname, '..');
  const rootDir = path.join(appRoot, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
  let args;
  try {
    args = buildArgs(parsed.target, pkg.version, rootDir);
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  const nsiPath = path.join(rootDir, TARGETS[parsed.target]);
  const distExe = path.join(rootDir, 'dist', 'win-unpacked', 'Blitz Stats.exe');
  // FH03: --dry-run проверяет входы, а не печатает команду вслепую.
  if (!fs.existsSync(nsiPath)) {
    console.error('[makensis] нет ' + nsiPath);
    process.exit(1);
  }
  if (!fs.existsSync(distExe)) {
    console.error('[makensis] нет ' + distExe + ' — сначала npm run build');
    process.exit(1);
  }
  // П28OB28-OB03: мусор верхнего уровня dist не уезжает покупателю
  // ни в установщике, ни в portable (оба копируют dist целиком).
  try {
    checkDistTopLevel(rootDir);
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  // MAXR2-AA3/HO02-230: установщик без подписанного манифеста
  // текущей версии не собирается (версия + подпись, не только файл).
  try {
    checkIntegrityManifest(rootDir, pkg, appRoot);
  } catch (e) {
    console.error(
      '[makensis] нет подписанного integrity-манифеста в dist: ' +
        e.message +
        ' — сначала tools/make-integrity-manifest.js',
    );
    process.exit(1);
  }
  try {
    checkDistExeVersion(distExe, pkg.version);
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  if (parsed.target === 'installer') {
    try {
      checkBackupKnownList(rootDir);
    } catch (e) {
      console.error('[makensis] ' + e.message);
      process.exit(1);
    }
  }
  try {
    /* DH1946D16-ZHS01 гейт размера при обоих target, не только installer */
    const { addSize, distKB } = checkAddSize(rootDir);
    console.log(
      '[makensis] AddSize запас ' +
        addSize +
        ' KB поверх File-копии, dist ' +
        distKB +
        ' KB — в допуске',
    );
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  console.log('[makensis] makensis ' + args.join(' '));
  if (parsed.dryRun) return 0;
  try {
    const { version, ok } = checkMakensisVersion();
    if (!ok) {
      // ПСЕК7-230: makensis >= 3.11 — гейт, а не предупреждение
      // (CI: release-build ставит закреплённый 3.11 через
      // tools/install-nsis.cjs, build-release — Chocolatey 3.11.0).
      // Локальная VM с 3.09 —
      // только явный BLITZ_ALLOW_OLD_MAKENSIS=1, релиз так не собирается.
      const msg = '[makensis] makensis ' + version.join('.') + ' ниже требуемых 3.11 — обнови NSIS';
      if (process.env.BLITZ_ALLOW_OLD_MAKENSIS === '1') {
        console.error(msg + ' (BLITZ_ALLOW_OLD_MAKENSIS=1: локальная сборка, не релиз)');
      } else {
        console.error(msg);
        process.exit(1);
      }
    }
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  const startedAtMs = Date.now();
  const res = spawnSync('makensis', args, {
    stdio: 'inherit',
    cwd: rootDir,
    timeout: 30 * 60 * 1000,
  });
  if (res.error) {
    console.error('[makensis] ' + makensisSpawnErrorMessage(res.error));
    process.exit(1);
  }
  if (res.status !== 0) process.exit(res.status === null ? 1 : res.status);
  try {
    const art = verifyArtifact(
      expectedOutFile(parsed.target, pkg.version, rootDir),
      startedAtMs,
      pkg.version,
    );
    console.log('[makensis] артефакт проверен: ' + art.file + ' (' + art.size + ' байт)');
  } catch (e) {
    console.error('[makensis] ' + e.message);
    process.exit(1);
  }
  process.exit(0);
}

if (require.main === module) main(process.argv);
module.exports = {
  buildArgs,
  TARGETS,
  isValidVersion,
  parseArgs,
  parseMakensisVersion,
  checkMakensisVersion,
  makensisSpawnErrorMessage,
  checkAddSize,
  distSizeKB,
  expectedOutFile,
  verifyArtifact,
  isPeExecutable,
  peContainsVersion,
  peVersionInfo,
  checkDistExeVersion,
  checkIntegrityManifest,
  checkBackupKnownList,
  checkDistTopLevel,
  DIST_TOP_LEVEL_KNOWN,
};
