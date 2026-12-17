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

// BF8: строгий разбор аргументов — опечатка (--repair-zpi) раньше
// молча игнорировалась и релиз уходил без ремонтного zip.
const KNOWN_ARGS = new Set(['--app-dir', '--version', '--repair-zip', '--key-env', '--extra']);
function validateArgs() {
  const argv = process.argv.slice(2);
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      // HE28-230: дубль одиночного флага (--version дважды) — ошибка;
      // повторяем только --extra.
      if (a !== '--extra' && seen.has(a)) {
        console.error('ERROR: аргумент повторяется: ' + a);
        process.exit(2);
      }
      seen.add(a);
      if (!KNOWN_ARGS.has(a)) {
        console.error(
          'ERROR: неизвестный аргумент ' + a + ' (известны: ' + [...KNOWN_ARGS].join(', ') + ')',
        );
        process.exit(2);
      }
      if (i + 1 >= argv.length || argv[i + 1].startsWith('-')) {
        /* DH2026D16-ZIG05 значение с дефисом поименно, не молчаливый дефолт */
        console.error(
          'ERROR: аргументу ' +
            a +
            ' нужно значение' +
            (i + 1 < argv.length ? ', получено: ' + argv[i + 1] : ''),
        );
        process.exit(2);
      }
      i += 1;
    } else {
      console.error('ERROR: неожиданный позиционный аргумент: ' + a);
      process.exit(2);
    }
  }
}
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
  validateArgs();
  const appDir = path.resolve(
    arg('--app-dir') || path.join(__dirname, '..', '..', 'dist', 'win-unpacked'),
  );
  const version = arg('--version');
  const repairZip = arg('--repair-zip') ? path.resolve(arg('--repair-zip')) : null;
  const keyEnv = arg('--key-env') || 'BLITZ_CHANNEL_SIGNING_KEY';
  const SEMVER =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta|rc)\.(0|[1-9]\d*)))?$/;
  if (!version || !SEMVER.test(version)) {
    // BF8: 'banana' раньше писалась в подписанный манифест, который
    // потом не парсился клиентом («манифест без версии»).
    console.error('ERROR: нужен --version X.Y.Z, получено: ' + version);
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
  // HE30-230: версия манифеста обязана совпадать с версией приложения:
  // package.json внутри app.asar, иначе package.json дерева инструмента.
  {
    let appVersion = null;
    try {
      const asarPath = path.join(appDir, 'resources', 'app.asar');
      const index = await Integrity.readAsarIndex(asarPath);
      const entry = index.entries.find((e) => e.path === 'package.json' && !e.unpacked);
      if (entry && entry.size > 0 && entry.size <= 1048576) {
        const fd = fs.openSync(asarPath, 'r');
        try {
          const buf = Buffer.alloc(entry.size);
          fs.readSync(fd, buf, 0, entry.size, index.dataStart + entry.offset);
          appVersion = JSON.parse(buf.toString('utf8')).version || null;
        } finally {
          fs.closeSync(fd);
        }
      }
    } catch (e) {
      console.error('ERROR: не прочитать версию из app.asar: ' + e.message);
      process.exit(1);
    }
    if (!appVersion) {
      try {
        appVersion = JSON.parse(
          fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'),
        ).version;
      } catch (e) {
        console.error('ERROR: не прочитать версию приложения: ' + e.message);
        process.exit(1);
      }
    }
    if (appVersion !== version) {
      console.error('ERROR: --version ' + version + ' != версии приложения ' + appVersion);
      process.exit(1);
    }
  }
  // HE33/HE34-230: repair zip не пишется внутрь каталога установки
  // (перезапись .sig после самопроверки / файл вне манифеста).
  if (repairZip) {
    const realApp = fs.realpathSync(appDir);
    let ancestor = repairZip;
    while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
    const realTarget = path.join(fs.realpathSync(ancestor), path.relative(ancestor, repairZip));
    if (realTarget === realApp || realTarget.startsWith(realApp + path.sep)) {
      console.error('ERROR: --repair-zip внутри каталога установки: ' + repairZip);
      process.exit(1);
    }
  }
  const extraFiles = argsAll('--extra').map((spec) => {
    const eq = spec.indexOf('=');
    if (eq === -1) throw new Error('--extra ожидает src=dest, получено: ' + spec);
    const dest = spec.slice(eq + 1);
    // BF8: dest обязан оставаться внутри app-dir: '../escape.txt' раньше
    // писал файл наружу каталога установки.
    const destAbs = path.resolve(appDir, dest);
    if (
      !dest ||
      path.isAbsolute(dest) ||
      !(destAbs === appDir || destAbs.startsWith(appDir + path.sep))
    ) {
      throw new Error('--extra dest вне каталога установки: ' + dest);
    }
    const rel = path.relative(appDir, destAbs).split(path.sep).join('/');
    // HE31-230: --extra не перезаписывает поставленные файлы (app.asar,
    // манифест, подпись) и вообще существующий файл с другим содержимым.
    const PROTECTED = ['resources/app.asar', Integrity.MANIFEST_REL, Integrity.MANIFEST_SIG_REL];
    if (PROTECTED.includes(rel)) throw new Error('--extra dest защищён: ' + dest);
    // HE32-230: symlinked каталог внутри app-dir не выводит запись наружу.
    const realApp = fs.realpathSync(appDir);
    let ancestor = destAbs;
    while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
    const realDest = path.join(fs.realpathSync(ancestor), path.relative(ancestor, destAbs));
    if (!(realDest === realApp || realDest.startsWith(realApp + path.sep))) {
      throw new Error('--extra dest через symlink вне каталога установки: ' + dest);
    }
    if (fs.existsSync(destAbs) && fs.lstatSync(destAbs).isSymbolicLink()) {
      throw new Error('--extra dest — symlink: ' + dest);
    }
    const src = path.resolve(spec.slice(0, eq));
    if (
      fs.existsSync(destAbs) &&
      fs.existsSync(src) &&
      !fs.readFileSync(destAbs).equals(fs.readFileSync(src))
    ) {
      throw new Error('--extra dest перезаписывает существующий файл: ' + dest);
    }
    return { src, dest: rel };
  });
  const seenDest = new Set();
  for (const extra of extraFiles) {
    const key = extra.dest.toLowerCase(); // Windows: регистр не различает
    if (seenDest.has(key)) throw new Error('--extra дублирует dest: ' + extra.dest);
    seenDest.add(key);
  }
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
    (rel) =>
      !Integrity.MANIFEST_EXEMPT.some(
        (e) => rel === e || rel.startsWith(e + '/'),
      ) /* DH2026D16-ZIG03 */ && !shippedPaths.has(rel),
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
  const sigPath = path.join(appDir, Integrity.MANIFEST_SIG_REL);
  // П28OB28-OB06 (остаток HO02): самопроверка ДО записи пары. Раньше
  // подписанные манифест+подпись писались напрямую, при красной
  // самопроверке оставались в dist и makensis собирал релиз с красной
  // целостностью у покупателей. Теперь: проверка по байтам в памяти,
  // при провале прежняя пара убирается, при успехе пара пишется
  // атомарно tmp+rename.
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
    // Годной для makensis пары после красной самопроверки не остаётся.
    fs.rmSync(manifestPath, { force: true });
    fs.rmSync(sigPath, { force: true });
    process.exit(1);
  }
  console.log('[integrity] самопроверка OK: проверено ' + check.checked + ' из ' + check.total);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tmpSuffix = '.tmp-' + process.pid + '-' + crypto.randomBytes(8).toString('hex');
  const manifestTmp = manifestPath + tmpSuffix;
  const sigTmp = sigPath + tmpSuffix;
  try {
    fs.writeFileSync(manifestTmp, bytes, { flag: 'wx' });
    fs.writeFileSync(sigTmp, signature + '\n', { flag: 'wx' });
    fs.renameSync(manifestTmp, manifestPath);
    fs.renameSync(sigTmp, sigPath);
  } catch (e) {
    // Половина пары хуже отсутствия: убираем tmp и уже заменённый файл.
    fs.rmSync(manifestTmp, { force: true });
    fs.rmSync(sigTmp, { force: true });
    fs.rmSync(manifestPath, { force: true });
    fs.rmSync(sigPath, { force: true });
    throw e;
  }
  console.log(
    '[integrity] манифест: ' +
      shipped.length +
      ' файлов, версия ' +
      version +
      ' -> ' +
      manifestPath +
      ' (+ подпись Ed25519)',
  );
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
