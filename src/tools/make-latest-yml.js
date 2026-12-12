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
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { appBuilderPath } = require('app-builder-bin');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

if (arg('--help') !== null || process.argv.includes('-h')) {
  console.log(
    'usage: node tools/make-latest-yml.js --installer <BlitzStats-Setup-X.Y.Z.exe> --url <full release asset https URL> --out <latest.yml> [--version X.Y.Z] [--staging-percentage 0..100]',
  );
  process.exit(0);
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
  stagingPercentage = Number(stagingArg);
  if (!Number.isInteger(stagingPercentage) || stagingPercentage < 0 || stagingPercentage > 100) {
    console.error('ERROR: --staging-percentage must be an integer 0..100, got: ' + stagingArg);
    process.exit(1);
  }
  if (stagingPercentage === 100) stagingPercentage = null;
}
let version = arg('--version');
if (!version) {
  const m = installerName.match(/^BlitzStats-Setup-(\d+\.\d+\.\d+)\.exe$/);
  if (!m) {
    console.error(
      'cannot derive version from installer name: ' + installerName + ' (use --version)',
    );
    process.exit(1);
  }
  version = m[1];
}
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  // YAML-инъекция через --version с переводом строки закрыта.
  console.error('ERROR: --version must be semver X.Y.Z, got: ' + JSON.stringify(version));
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
// 1) Differential-update blockmap (separate file, gzip JSON).
const blockmap = installer + '.blockmap';
const out = execFileSync(appBuilderPath, ['blockmap', '--input', installer, '--output', blockmap], {
  encoding: 'utf8',
});
const info = JSON.parse(out);
console.log(
  'blockmap:',
  blockmap,
  '(' + fs.statSync(blockmap).size + ' bytes), app-builder info:',
  JSON.stringify(info),
);
// 2) latest.yml from the final installer bytes.
const buf = fs.readFileSync(installer);
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
if (sha512 !== info.sha512 || buf.length !== info.size) {
  console.error('MISMATCH: app-builder info does not match installer bytes!');
  process.exit(1);
}
const size = buf.length;
const releaseDate = new Date().toISOString();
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
  fs.statSync(blockmap).size +
  '\n' +
  'path: ' +
  installerName +
  '\n' +
  'sha512: ' +
  sha512 +
  '\n' +
  "releaseDate: '" +
  releaseDate +
  "'\n";
fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, yml);
console.log('wrote ' + outPath + ' for version ' + version + ' (installer ' + size + ' bytes)');
console.log(yml);
console.log(
  'Publish order (workflow does this): 1) Release with installer, 2) .blockmap as asset, 3) commit latest.yml to main.',
);
