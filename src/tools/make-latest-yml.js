// make-latest-yml.js — генерирует differential-update blockmap и канал
// latest.yml для релиза Blitz Stats.
//
// MUST run AFTER the final installer is built. It:
//   1) генерирует blockmap для установщика через app-builder
//      (отдельный "<installer>.blockmap", gzip JSON — ровно то, что
//      electron-updater скачивает как "<installer url>.blockmap";
//      URL blockmap выводится из URL установщика заменой версии в имени
//      файла — поэтому имя установщика ОБЯЗАНО содержать версию:
//      BlitzStats-Setup-2.2.3.exe),
//   2) пишет latest.yml: version, files[] (url/sha512/size), path,
//      sha512, releaseDate. sha512/size берутся из финального
//      установщика ПОСЛЕ генерации blockmap и сверяются с данными
//      app-builder (несоответствие = падение: иначе electron-updater
//      отвергнет скачанный файл).
//
// УРОК 2.1.15 — files[].url ОБЯЗАТЕЛЬНО ПОЛНЫЙ URL ассета GitHub-релиза:
//   https://github.com/Atomscar/blitz-stats-releases/releases/download/
//   v<V>/BlitzStats-Setup-<V>.exe
// Относительное имя файла резолвится против raw.githubusercontent.com
// (откуда читается latest.yml) и даёт 404 — OTA ломается, хотя файл
// на месте. --url принимает только https:// URL, относительные
// значения отклоняются.
//
// app-builder берётся из пакета app-builder-bin (devDependency) через
// require('app-builder-bin').appBuilderPath — кроссплатформенно:
// на windows-раннере это win/x64/app-builder.exe, на Linux —
// linux/x64/app-builder. Старая версия скрипта хардкодила Linux-путь
// и layout папок blitz-stats-exe-v2 — в репозитории не работала бы.
//
// Usage (из корня репозитория, в workflow — см. build-release.yml):
//   node src/tools/make-latest-yml.js \
//     --installer BlitzStats-Setup-2.2.4.exe \
//     --url https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.4/BlitzStats-Setup-2.2.4.exe \
//     --out latest.yml [--version 2.2.4]

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { appBuilderPath } = require('app-builder-bin');

// CW15-230: неизвестные/дублирующиеся аргументы и флаг без значения —
// ошибка, а не молчаливый exit 0 с каналом не той формы.
const KNOWN_ARGS = [
  '--installer',
  '--url',
  '--out',
  '--version',
  '--staging-percentage',
  '--changelog',
];
const argValues = new Map();
{
  const argv = process.argv.slice(2);
  // HE25-230: --help только сам по себе; '--bogus --help' — ошибка.
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    console.log(
      'usage: node tools/make-latest-yml.js --installer <BlitzStats-Setup-X.Y.Z[-beta.N].exe> --url <full release asset https URL> --out <latest.yml> [--version X.Y.Z] [--staging-percentage 0..100] [--changelog changelog.json]',
    );
    process.exit(0);
  }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (!KNOWN_ARGS.includes(name)) {
      console.error('ERROR: неизвестный аргумент ' + name);
      process.exit(1);
    }
    if (argValues.has(name)) {
      console.error('ERROR: аргумент повторяется: ' + name);
      process.exit(1);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      console.error('ERROR: аргумент ' + name + ' без значения');
      process.exit(1);
    }
    argValues.set(name, value);
    i++;
  }
}
function arg(name) {
  return argValues.has(name) ? argValues.get(name) : null;
}
// CW01/CW17-230: строгий semver, prerelease разрешён (beta-канал),
// leading-zero (02.03.00) и компоненты >65535 (VIProductVersion) — нет.
// П28OB28-OB05 (остаток CW01): грамматика одна с установщиком —
// только -(alpha|beta|rc).N; -alpha без номера и -gamma.1 канал не
// подписывает, потому что установщик такую версию не собирает. Та же
// форма в sign-latest-yml, verify-release-channel, wait-release-assets,
// make-beta-yml и make-integrity-manifest.
// П28LK28-LN01: pre-номер тоже ≤65535 (beta.4294967297 переполнял
// 32-битный IntOp установщика и обходил запрет downgrade).
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta|rc)\.(0|[1-9]\d*)))?$/;
function isValidVersion(v) {
  const m = SEMVER_RE.exec(String(v || ''));
  return (
    !!m &&
    [m[1], m[2], m[3]].every((n) => Number(n) <= 65535) &&
    (m[4] || '').split('.').every((id) => !/^\d+$/.test(id) || Number(id) <= 65535)
  );
}

const installerArg = arg('--installer');
const fileUrl = arg('--url');
const outPath = arg('--out') || 'latest.yml';
if (!installerArg || !fileUrl || !outPath) {
  console.error('missing required args: --installer, --url, --out');
  process.exit(1);
}
if (!/^https:\/\//.test(fileUrl)) {
  // Урок 2.1.15: относительный URL здесь — это сломанная OTA.
  console.error(
    'ERROR: --url must be an absolute https:// URL of the release asset, got: ' + fileUrl,
  );
  process.exit(1);
}
// ПКАНАЛ230: хост/репозиторий запинены — чужой https с тем же путём
// (/v2.3.0/BlitzStats-Setup-2.3.0.exe на evil.example) не проходит.
if (!fileUrl.startsWith('https://github.com/Atomscar/blitz-stats-releases/releases/download/')) {
  console.error(
    'ERROR: --url must be a github.com/Atomscar/blitz-stats-releases release asset, got: ' +
      fileUrl,
  );
  process.exit(1);
}
const installer = path.resolve(installerArg);
const installerName = path.basename(installer);
if (!fs.existsSync(installer)) {
  console.error('installer not found: ' + installer);
  process.exit(1);
}
// 2.2.8 (А2 п.22): поэтапный rollout. Процент пишется в latest.yml ДО
// подписи .sig (подписывается весь файл). 100 = всем: строка не пишется
// (electron-updater без stagingPercentage отдаёт обновление всем).
let stagingPercentage = null;
const stagingArg = arg('--staging-percentage');
if (stagingArg != null) {
  // HE27-230 + П24PG234: каноническая форма процента канала одна во всех
  // инструментах: только десятичное целое без ведущего нуля; '5e1' и
  // '050' не молчаливые 50.
  stagingPercentage = /^(0|[1-9]\d*)$/.test(stagingArg) ? Number(stagingArg) : NaN;
  if (!Number.isInteger(stagingPercentage) || stagingPercentage < 0 || stagingPercentage > 100) {
    console.error('ERROR: --staging-percentage must be an integer 0..100, got: ' + stagingArg);
    process.exit(1);
  }
  if (stagingPercentage === 100) stagingPercentage = null;
}
let version = arg('--version');
if (!version) {
  const m = installerName.match(
    /^BlitzStats-Setup-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?)\.exe$/,
  );
  if (!m) {
    console.error(
      'cannot derive version from installer name: ' + installerName + ' (use --version)',
    );
    process.exit(1);
  }
  version = m[1];
}
if (!isValidVersion(version)) {
  // YAML-инъекция через --version с переводом строки закрыта; leading-zero
  // semver-клиент OTA отверг бы уже после публикации канала.
  console.error(
    'ERROR: --version must be strict semver X.Y.Z[-prerelease] without leading zeros, got: ' +
      JSON.stringify(version),
  );
  process.exit(1);
}
if (installerName !== 'BlitzStats-Setup-' + version + '.exe') {
  console.error(
    'ERROR: installer name must be BlitzStats-Setup-' + version + '.exe, got: ' + installerName,
  );
  process.exit(1);
}
if (
  fileUrl !==
  'https://github.com/Atomscar/blitz-stats-releases/releases/download/v' +
    version +
    '/' +
    installerName
) {
  console.error(
    'ERROR: --url must point at v' + version + '/' + installerName + ', got: ' + fileUrl,
  );
  process.exit(1);
}
// CW16-230/HO05-230: sanity установщика до генерации канала: размер
// как у verify (>50 МБ), MZ + PE-сигнатура, машина NSIS-стаба I386
// или AMD64 (стандартный makensis даёт 32-битный стаб; x64 обязан
// быть exe приложения внутри — его проверяет build-makensis по dist).
// 8-байтный не-PE раньше получал подписанный канал по имени/URL.
{
  const st = fs.statSync(installer);
  if (!(st.size > 50_000_000)) {
    console.error(
      'ERROR: installer подозрительно мал: ' + st.size + ' байт (ожидалось >50 МБ): ' + installer,
    );
    process.exit(1);
  }
  const fd = fs.openSync(installer, 'r');
  try {
    const head = Buffer.alloc(4096);
    fs.readSync(fd, head, 0, head.length, 0);
    const peOff = head.readUInt32LE(0x3c);
    const isPe =
      head[0] === 0x4d && // M
      head[1] === 0x5a && // Z
      peOff > 0 &&
      peOff + 24 <= head.length &&
      head.toString('latin1', peOff, peOff + 4) === 'PE\0\0' &&
      [0x014c, 0x8664].includes(head.readUInt16LE(peOff + 4)); // I386-стаб NSIS или AMD64
    // HE26-230: sparse-файл из нулей с MZ/PE шапкой — не установщик:
    // нужны секции PE с raw-данными внутри файла и непустое тело.
    let sectionsOk = false;
    if (isPe) {
      const nSections = head.readUInt16LE(peOff + 6);
      const optSize = head.readUInt16LE(peOff + 20);
      const secOff = peOff + 24 + optSize;
      const secBuf = Buffer.alloc(Math.min(nSections * 40, 96 * 40));
      if (
        nSections >= 1 &&
        nSections <= 96 &&
        optSize >= 112 &&
        secOff + nSections * 40 <= st.size
      ) {
        fs.readSync(fd, secBuf, 0, nSections * 40, secOff);
        sectionsOk = true;
        let rawTotal = 0;
        for (let i = 0; i < nSections; i++) {
          const rawSize = secBuf.readUInt32LE(i * 40 + 16);
          const rawPtr = secBuf.readUInt32LE(i * 40 + 20);
          if (rawSize > 0 && (rawPtr === 0 || rawPtr + rawSize > st.size)) sectionsOk = false;
          rawTotal += rawSize;
        }
        if (!(rawTotal > 0)) sectionsOk = false;
      }
    }
    let zeroSample = 0;
    let sampleBytes = 0;
    if (isPe && sectionsOk) {
      const probe = Buffer.alloc(4096);
      for (let i = 0; i < 64; i++) {
        const at = Math.floor(((i + 0.5) * st.size) / 64);
        const got = fs.readSync(fd, probe, 0, probe.length, at);
        for (let k = 0; k < got; k++) if (probe[k] === 0) zeroSample++;
        sampleBytes += got;
      }
    }
    if (!isPe || !sectionsOk || (sampleBytes > 0 && zeroSample / sampleBytes > 0.95)) {
      console.error(
        'ERROR: installer не настоящий PE установщика (MZ/PE/секции/тело): ' + installer,
      );
      process.exit(1);
    }
  } finally {
    fs.closeSync(fd);
  }
}
const outResolved = path.resolve(outPath);
// П23OU234 (QC 23:19): --out не перезаписывает ни один вход генерации:
// установщик, blockmap, журнал изменений, подпись, package.json.
const changelogInput = arg('--changelog')
  ? path.resolve(arg('--changelog'))
  : path.join(__dirname, '..', 'changelog.json');
const outBase = path.basename(outResolved);
if (
  outResolved === installer ||
  outResolved === installer + '.blockmap' ||
  outResolved === changelogInput ||
  outBase === 'changelog.json' ||
  outBase === 'package.json' ||
  outBase === 'package-lock.json' ||
  outBase.endsWith('.sig')
) {
  console.error(
    'ERROR: --out не должен перезаписывать установщик/blockmap/журнал/подпись/package.json: ' +
      outResolved,
  );
  process.exit(1);
}
// 1) Differential-update blockmap во временный файл рядом с финальным:
// CW07-230 пара blockmap+latest.yml публикуется rename'ами в конце,
// ошибка в середине не оставляет новый blockmap при старом yml.
const blockmap = installer + '.blockmap';
// П28KA28-KL06: tmp канала непредсказуемы и создаются O_EXCL ('wx'):
// заранее подложенный симлинк по предсказуемому имени не уводит
// запись latest.yml/blockmap в чужой файл. blockmapTmp заранее
// создаётся пустым нашим файлом — app-builder пишет в него, а не
// по симлинку.
const tmpSuffix = `.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
const blockmapTmp = blockmap + tmpSuffix;
const ymlTmp = outResolved + tmpSuffix;
fs.writeFileSync(blockmapTmp, '', { flag: 'wx' });
let blockmapBackup = null;
let channelPublished = false; // ПDH0529D16-VV09 пара опубликована rename-ами
try {
  const out = execFileSync(
    appBuilderPath,
    ['blockmap', '--input', installer, '--output', blockmapTmp],
    // ПAE234 (QC 07:14): внешний app-builder ограничен таймаутом —
    // зависший blockmap не вешает публикацию канала без срока.
    { encoding: 'utf8', timeout: 600000 },
  );
  const info = JSON.parse(out);
  console.log(
    'blockmap:',
    blockmap,
    '(' + fs.statSync(blockmapTmp).size + ' bytes), app-builder info:',
    JSON.stringify(info),
  );
  // 2) latest.yml from the final installer bytes.
  const buf = fs.readFileSync(installer);
  const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
  if (sha512 !== info.sha512 || buf.length !== info.size) {
    throw new Error('MISMATCH: app-builder info does not match installer bytes!');
  }
  const size = buf.length;
  const releaseDate = new Date().toISOString();
  // П23RN234 (QC 17:19): заметки о выпуске из журнала изменений своей
  // версии — иначе баннер обновления у покупателя пустой. Кап тот же,
  // что клиентский (4000). Нет записи/пунктов — падение, не пустой канал.
  const changelogPath = arg('--changelog')
    ? path.resolve(arg('--changelog'))
    : path.join(__dirname, '..', 'changelog.json');
  let releaseNotes = '';
  {
    const changelog = JSON.parse(fs.readFileSync(changelogPath, 'utf8'));
    const entry = Array.isArray(changelog)
      ? changelog.find((e) => e && e.version === version)
      : null;
    if (entry && Array.isArray(entry.items) && entry.items.some((x) => typeof x !== 'string'))
      throw new Error('П23RN234: нестроковый пункт журнала изменений версии ' + version);
    const items =
      entry && Array.isArray(entry.items)
        ? entry.items.filter((x) => typeof x === 'string' && x.trim())
        : [];
    if (!items.length)
      throw new Error(
        'П23RN234: в журнале изменений нет пунктов версии ' + version + ': ' + changelogPath,
      );
    releaseNotes = items.map((x) => '• ' + x.trim()).join('\n');
    // П23RN234: кап 4000 и полнота — одно правило: длинная запись
    // падает здесь, а не обрезается в манифест, который верификатор
    // обязан отклонить.
    if (releaseNotes.length > 4000)
      throw new Error(
        'П23RN234: заметки версии ' + version + ' длиннее капа 4000 (' + releaseNotes.length + ')',
      );
  }
  const yml =
    'version: ' +
    version +
    '\n' +
    (stagingPercentage == null ? '' : 'stagingPercentage: ' + stagingPercentage + '\n') +
    'files:\n' +
    '  - url: ' +
    fileUrl +
    '\n' +
    '    sha512: ' +
    sha512 +
    '\n' +
    '    size: ' +
    size +
    '\n' +
    // 2.2.7 пакет 7: размер blockmap — клиент сверяет скачанный blockmap
    // дельты с каналом (подписанный latest.yml — якорь).
    '    blockMapSize: ' +
    fs.statSync(blockmapTmp).size +
    '\n' +
    'path: ' +
    installerName +
    '\n' +
    'sha512: ' +
    sha512 +
    '\n' +
    "releaseDate: '" +
    releaseDate +
    "'\n" +
    'releaseNotes: ' +
    JSON.stringify(releaseNotes) +
    '\n';
  fs.mkdirSync(path.dirname(outResolved), { recursive: true });
  fs.writeFileSync(ymlTmp, yml, { flag: 'wx' });
  // Публикация пары: старый blockmap — в backup до успешного rename yml,
  // при сбое второй rename откатываем первый.
  if (fs.existsSync(blockmap)) {
    blockmapBackup = blockmap + '.bak-' + process.pid + '-' + crypto.randomBytes(8).toString('hex');
    fs.renameSync(blockmap, blockmapBackup);
  }
  try {
    fs.renameSync(blockmapTmp, blockmap);
    fs.renameSync(ymlTmp, outResolved);
    channelPublished = true; /* ПDH0529D16-VV09 */
  } catch (e) {
    try {
      fs.rmSync(blockmap, { force: true });
    } catch (cleanupError) {
      void cleanupError; // откат ниже важнее
    }
    if (blockmapBackup && fs.existsSync(blockmapBackup)) {
      fs.renameSync(blockmapBackup, blockmap);
      blockmapBackup = null;
    }
    throw e;
  }
  console.log('wrote ' + outPath + ' for version ' + version + ' (installer ' + size + ' bytes)');
  console.log(yml);
  console.log(
    'Publish order (workflow does this): 1) Release with installer, 2) .blockmap as asset, 3) commit latest.yml to main.',
  );
} finally {
  fs.rmSync(blockmapTmp, { force: true });
  fs.rmSync(ymlTmp, { force: true });
  /* ПDH0529D16-VV09: уборка backup после успешной публикации пары — best-effort в finally: её сбой не превращает живой новый канал в ошибку генератора (CI не считает генерацию упавшей). */
  if (channelPublished && blockmapBackup) {
    try {
      fs.rmSync(blockmapBackup, { force: true });
    } catch (cleanupError) {
      console.error('WARNING: blockmap-backup не убран после публикации: ' + cleanupError.message);
    }
  }
}
