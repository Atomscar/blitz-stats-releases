// make-integrity-manifest.js — манифест целостности + ремонтный zip
// (2.2.7, пакет 6в). Запускается в CI ПОСЛЕ pack-asar и ПОСЛЕ
// set-fuses (exe должен быть финальным), ДО makensis:
//
//   BLITZ_CHANNEL_SIGNING_KEY=<Ed25519 PEM> node tools/make-integrity-manifest.js \
//     --app-dir ../dist/win-unpacked --version 2.2.7 \
//     --repair-zip ../BlitzStats-Repair-2.2.7.zip \
//     --extra src/assets/icon.ico=icon.ico \
//     --extra src/tools/refresh-taskbar-icon.ps1=refresh-taskbar-icon.ps1
//
// Пишет в <app-dir>/resources/integrity-manifest.json (+ .sig рядом) и
// ремонтный zip со ВСЕМИ поставляемыми файлами (каждая запись сжата
// независимо — клиент докачивает битые файлы single-range запросами).
// Манифест покрывает каждый файл установки и каждую запись app.asar;
// исключения — только сам манифест, его подпись и Uninstall.exe
// (пишется NSIS при установке, хэша до установки не существует).
//
// Подпись — тот же Ed25519-ключ канала обновлений (секрет
// BLITZ_CHANNEL_SIGNING_KEY, публичная пара вшита в main.js). Без ключа
// скрипт ПАДАЕТ (exit 2): неподписанный манифест в релизе означал бы,
// что проверка целостности у всех пользователей честно красная, а
// целевой ремонт запрещён. Ключ не читается из файла и не печатается.

const fs = require('node:fs');
const path = require('node:path');
const Integrity = require('../integrity.js');

function arg(name) {
  const i = process.argv.indexOf(name);
  if (i === -1 || i + 1 >= process.argv.length) return null;
  const next = process.argv[i + 1];
  if (next.startsWith('-')) return null;
  return next;
}
function argsAll(name) {
  const out = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === name && process.argv[i + 1]) out.push(process.argv[i + 1]);
  }
  return out;
}

async function main() {
  const appDir = path.resolve(
    arg('--app-dir') || path.join(__dirname, '..', '..', 'dist', 'win-unpacked'),
  );
  const version = arg('--version');
  const repairZip = arg('--repair-zip') ? path.resolve(arg('--repair-zip')) : null;
  const keyEnv = arg('--key-env') || 'BLITZ_CHANNEL_SIGNING_KEY';
  if (!version) {
    console.error('ERROR: нужен --version X.Y.Z');
    process.exit(2);
  }
  if (!fs.existsSync(path.join(appDir, 'resources', 'app.asar'))) {
    console.error(
      'ERROR: нет ' + path.join(appDir, 'resources', 'app.asar') + ' — сначала pack-asar',
    );
    process.exit(1);
  }
  const keyPem = process.env[keyEnv];
  if (!keyPem) {
    console.error(
      'ERROR: переменная окружения ' +
        keyEnv +
        ' не задана — манифест целостности ' +
        'нельзя подписать. Добавьте секрет ' +
        keyEnv +
        ' в репозиторий (тот же ключ, ' +
        'что подписывает latest.yml; публичная пара вшита в приложение). ' +
        'Релиз с неподписанным манифестом запрещён: проверка целостности у ' +
        'пользователей была бы красной, а целевой ремонт — недоступен.',
    );
    process.exit(2);
  }
  const extraFiles = argsAll('--extra').map((spec) => {
    const eq = spec.indexOf('=');
    if (eq === -1) throw new Error('--extra ожидает src=dest, получено: ' + spec);
    return { src: path.resolve(spec.slice(0, eq)), dest: spec.slice(eq + 1) };
  });
  for (const extra of extraFiles) {
    if (!fs.existsSync(extra.src)) {
      console.error('ERROR: --extra файл не найден: ' + extra.src);
      process.exit(1);
    }
    // NSIS докладывает эти файлы в каталог установки; кладём копии и в
    // win-unpacked, чтобы манифест, ремонтный zip и установщик видели
    // один и тот же набор (installer.nsi копирует win-unpacked целиком
    // плюс те же два файла явно — перезапись тем же содержимым).
    const dest = path.join(appDir, extra.dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(extra.src, dest);
  }
  const shipped = await Integrity.collectShippedFiles(appDir, []);
  // ПР п.9: полнота манифеста — каждый файл каталога установки
  // (кроме самого манифеста/подписи/Uninstall.exe) обязан быть в
  // манифесте, включая GPU-библиотеки Electron, elevate.exe и
  // native-модули в app.asar.unpacked. Пропуск = падение сборки,
  // а не жёлтая целостность у всех пользователей.
  const shippedPaths = new Set(shipped.map((e) => e.path));
  const uncovered = Integrity.walkInstallDir(appDir).filter(
    (rel) => Integrity.MANIFEST_EXEMPT.indexOf(rel) === -1 && !shippedPaths.has(rel),
  );
  if (uncovered.length) {
    console.error('[integrity] манифест не покрывает файлы установки: ' + uncovered.join(', '));
    process.exit(1);
  }
  if (!shipped.length) {
    console.error('ERROR: поставляемых файлов не найдено в ' + appDir);
    process.exit(1);
  }
  const manifest = Integrity.buildManifest(version, shipped);
  const bytes = Integrity.serializeManifest(manifest);
  const signature = Integrity.signManifest(bytes, keyPem);
  const manifestPath = path.join(appDir, Integrity.MANIFEST_REL);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, bytes);
  fs.writeFileSync(path.join(appDir, Integrity.MANIFEST_SIG_REL), signature + '\n');
  console.log(
    '[integrity] манифест: ' +
      shipped.length +
      ' файлов, версия ' +
      version +
      ' -> ' +
      manifestPath +
      ' (+ подпись Ed25519)',
  );
  // Самопроверка: только что собранная установка обязана проходить
  // полную проверку по только что подписанному манифесту.
  const crypto = require('node:crypto');
  const publicPem = crypto
    .createPublicKey(crypto.createPrivateKey(keyPem))
    .export({ type: 'spki', format: 'pem' });
  const check = await Integrity.verifyInstall({
    appDir,
    manifest,
    manifestBytes: bytes,
    signatureB64: signature,
    publicKeyPem: publicPem,
    mode: 'full',
  });
  if (!check.ok || check.extra.length) {
    console.error(
      '[integrity] САМОПРОВЕРКА ПРОВАЛЕНА: bad=' +
        check.bad.map((b) => b.path).join(', ') +
        ' extra=' +
        check.extra.join(', ') +
        ' signature=' +
        JSON.stringify(check.signature),
    );
    process.exit(1);
  }
  console.log('[integrity] самопроверка OK: проверено ' + check.checked + ' из ' + check.total);
  if (repairZip) {
    const zip = await Integrity.writeRepairZip(repairZip, shipped);
    console.log(
      '[integrity] ремонтный zip: ' +
        zip.entries +
        ' записей, ' +
        zip.bytes +
        ' байт -> ' +
        repairZip,
    );
  }
}

main().catch((e) => {
  console.error('[integrity] ОШИБКА: ' + ((e && e.message) || e));
  process.exit(1);
});
