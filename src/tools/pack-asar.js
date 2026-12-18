// pack-asar.js — manual app.asar packer + app-update.yml writer.
//
// electron-builder --win --dir fails on this Linux VM at the "asar integrity"
// step (it needs Wine to patch the exe). So the asar is packed here with
// @electron/asar, following the "files" globs in package.json, and
// app-update.yml is written next to it in resources/ — exactly where
// electron-builder would put it for a generic-provider build.
// Usage: node tools/pack-asar.js   (run from src-build/)
// Фаза 47 фронт A: модуль импортируется unit-тестом детектора —
// argv-гейт и main() только при прямом запуске, не при require.
if (require.main === module && process.argv.length > 2) {
  /* DH2026D16-ZIG05 лишние аргументы — ошибка до мутаций, не тихая упаковка */
  console.error(
    'usage: node tools/pack-asar.js (без аргументов); получено: ' + process.argv.slice(2).join(' '),
  );
  process.exit(2);
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const asar = require('@electron/asar');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, '..', 'dist', 'win-unpacked', 'resources');
// BLITZ_ASAR_STAGE уходит в rmSync(recursive) — валидируем ДО любого
// удаления: только абсолютный путь, не корень/дом/дерево приложения,
// basename обязан содержать 'stage' (защита от опечатки в env).
const STAGE = (() => {
  // Фаза 34 фронт B: дефолт через os.tmpdir(), НЕ '/tmp/...': на
  // Windows path.resolve('/tmp/...') даёт C:\tmp\... вне os.tmpdir()
  // (C:\Users\...\AppData\Local\Temp), и guard ниже честно отклонял
  // собственный дефолт (BLITZ_ASAR_STAGE отклонён /tmp/blitz-asar-stage-<pid>).
  const raw =
    process.env.BLITZ_ASAR_STAGE || path.join(os.tmpdir(), 'blitz-asar-stage-' + process.pid); // ПDT8-230: уникальный stage на процесс, параллельные build'ы не сносят друг друга
  const resolved = path.resolve(raw);
  const forbidden = [path.parse(resolved).root, os.homedir(), ROOT, path.join(ROOT, '..')];
  // HS20: rmSync(recursive) — только временный каталог с точным именем
  // blitz-asar-stage[-...] внутри os.tmpdir(), а не любой путь со "stage"
  // в basename (important-stage-backup и т.п. не удаляем).
  const tmpRoot = path.resolve(os.tmpdir());
  const inTmp = resolved === tmpRoot || resolved.startsWith(tmpRoot + path.sep);
  const nameOk = /^blitz-asar-stage(?:-[A-Za-z0-9_-]+)?$/.test(path.basename(resolved));
  if (!path.isAbsolute(raw) || forbidden.includes(resolved) || !inTmp || !nameOk) {
    throw new Error('BLITZ_ASAR_STAGE отклонён (небезопасный путь для rmSync): ' + raw);
  }
  return resolved;
})();
// HS18: publish.url — строгий charset, newline/YAML-инъекция не проходит.
const PUBLISH_URL_RE =
  /^https:\/\/raw\.githubusercontent\.com\/Atomscar\/blitz-stats-releases\/[A-Za-z0-9._~/-]+$/;

// ПDT8-230: STAGE-симлинк запрещён до любого rmSync recursive —
// удаление шло бы в цель симлинка, а не в сам stage.
function assertStageNotSymlink() {
  try {
    if (fs.lstatSync(STAGE).isSymbolicLink()) {
      throw new Error('pack-asar: STAGE — симлинк, rmSync запрещён: ' + STAGE);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
function removeStage() {
  try {
    if (fs.lstatSync(STAGE).isSymbolicLink()) {
      fs.unlinkSync(STAGE); // только сам линк, цель не трогаем
      return;
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return;
  }
  fs.rmSync(STAGE, { recursive: true, force: true });
}

// DH1519-JD03 + П28KI28-KQ03/KQ04: одна семантика glob на
// checker/prepackage/packer — общий pack-refs.js, а не копия:
// копия уже расходилась с checker-ом (правило точки каталога,
// appended-исключения electron-builder).
const { patternMatches, builderExcluded } = require('./pack-refs.js');
// Все файлы под каталогом (rel от ROOT), симлинк-каталог внутри дерева
// разыменовывается copyFile ниже; цикл по симлинкам ограничен realpath.
function walkFiles(srcDir, relBase, out, seenReal) {
  const lst = fs.lstatSync(srcDir);
  if (lst.isSymbolicLink()) {
    const real = fs.realpathSync(srcDir);
    const rootReal = fs.realpathSync(ROOT);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      throw new Error('pack-asar: симлинк в поставляемом дереве запрещён: ' + srcDir);
    }
    if (seenReal.has(real)) return out;
    seenReal.add(real);
    return walkFiles(real, relBase, out, seenReal);
  }
  if (!lst.isDirectory()) {
    out.push(relBase);
    return out;
  }
  for (const e of fs.readdirSync(srcDir)) {
    walkFiles(path.join(srcDir, e), relBase ? relBase + '/' + e : e, out, seenReal);
  }
  return out;
}

// Фаза 47 фронт A (buyer #36): CDP подключился, окно создано, а
// renderer/index.html в app.asar дал ERR_FILE_NOT_FOUND — упаковка
// нигде поименно не проверяла обязательные файлы, потеря на
// Windows (разделители stage/ordering/unpack/crawl) молча уезжала
// в артефакт и краснела только buyer-таймаутом 60 с. Теперь класс
// закрыт на каждой границе: rel всегда posix (pack-refs нормализует
// обратные слеши), dest собирается по сегментам, ordering пишется
// во временный файл с разделителем ОС (asar режет ordering по
// path.sep), src для crawl — posix, а обязательные файлы поименно
// проверяются в stage после минификации и в готовом asar ДО swap:
// нет файла / пустой / unpacked вместо packed — сборка падает в
// pack-шаге с именем файла, артефакт не публикуется.
const REQUIRED_ASAR_ENTRIES = [
  'renderer/index.html',
  'renderer/toast.html',
  'main.js',
  'preload.js',
];
function normalizeAsarEntry(entry) {
  // listPackage на Windows отдаёт \renderer\index.html (path.join).
  return String(entry).replace(/\\/g, '/').replace(/^\//, '');
}
function assertRequiredStageEntries(stageDir, staged) {
  const missing = REQUIRED_ASAR_ENTRIES.filter(
    (rel) => !staged.has(rel) || !fs.existsSync(path.join(stageDir, ...rel.split('/'))),
  );
  if (missing.length) {
    throw new Error(
      'pack-asar: в stage нет обязательных файлов поименно: ' +
        missing.join(', ') +
        ' — упаковка остановлена до asar/swap',
    );
  }
}
function assertRequiredAsarEntries(asarPath) {
  const entries = new Set(asar.listPackage(asarPath).map(normalizeAsarEntry));
  const missing = REQUIRED_ASAR_ENTRIES.filter((rel) => !entries.has(rel));
  if (missing.length) {
    throw new Error(
      'pack-asar: в app.asar нет обязательных файлов поименно: ' +
        missing.join(', ') +
        ' (entries=' +
        entries.size +
        ') — сборка остановлена до swap/публикации артефакта',
    );
  }
  for (const rel of REQUIRED_ASAR_ENTRIES) {
    const stat = asar.statFile(asarPath, rel);
    if (stat.unpacked) {
      throw new Error(
        'pack-asar: обязательный файл помечен unpacked вместо packed в app.asar: ' + rel,
      );
    }
    if (!stat.size) {
      throw new Error('pack-asar: обязательный файл пуст в app.asar: ' + rel);
    }
    const data = asar.extractFile(asarPath, rel);
    if (data.length !== stat.size) {
      throw new Error(
        'pack-asar: обязательный файл не читается из app.asar целиком: ' +
          rel +
          ' (' +
          data.length +
          ' != ' +
          stat.size +
          ')',
      );
    }
  }
  return entries.size;
}
async function main() {
  // Пакет 5б (2.2.7): ОДИН источник истины упаковки — src-build/package.json
  // (как стейджинг src/package.json). Раньше читался корневой
  // blitz-stats-exe-v2/package.json (v2.2.4, без diagnostics/self-check) —
  // ручная упаковка воспроизводила аварию 2.2.6 «Cannot find module».
  // Корневой package.json теперь зеркало; расхождение build.files/версии
  // и любой непокрытый require роняют упаковку ДО записи в dist/.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const { checkPackCompleteness } = require('./pack-completeness.js');
  const parentPkgPath = path.join(ROOT, '..', 'package.json');
  let mirrorPkgPath = null;
  if (fs.existsSync(parentPkgPath)) {
    const parentPkg = JSON.parse(fs.readFileSync(parentPkgPath, 'utf8'));
    // Живое дерево: родительский package.json — зеркало приложения.
    // Репозиторий релизов: родительский package.json — только инструменты
    // репозитория (name blitz-stats-releases, без build), зеркалом не является.
    if (parentPkg.name === pkg.name && parentPkg.build) mirrorPkgPath = parentPkgPath;
    // CW28-230: делегат-корень (scripts --prefix <app>) без build тоже
    // зеркало по версии: дрейф root version не уезжает в релиз молча.
    const delegateScripts = Object.values(parentPkg.scripts || {}).join(' ');
    if (
      !mirrorPkgPath &&
      delegateScripts.includes('--prefix ' + path.basename(ROOT)) &&
      parentPkg.version !== pkg.version
    ) {
      throw new Error(
        'pack-asar: версия корневого делегата ' +
          parentPkg.version +
          ' != версии приложения ' +
          pkg.version +
          ' (mirror drift)',
      );
    }
  }
  const completeness = checkPackCompleteness(ROOT, mirrorPkgPath);
  if (!completeness.ok) {
    throw new Error(
      '[pack-completeness] упаковка остановлена:\n  - ' + completeness.errors.join('\n  - '),
    );
  }
  console.log(
    '[pack-completeness] OK: паттернов ' +
      completeness.patterns +
      ', require проверено ' +
      completeness.checkedRequires,
  );
  // 2.2.6, поток D-T1-fix (критик CD-T1, DEFECT 1): fuse-проверка идёт
  // ПЕРВОЙ — до staging, минификации и любой записи в dist/. flipFuses
  // работает только с exe-файлом и никак не зависит от asar, поэтому
  // порядок безопасен. При падении fuse dist/ остаётся нетронутым
  // (старые app.asar + app-update.yml), а не
  // half-built: раньше fuse шёл ПОСЛЕ перезаписи asar и ДО
  // app-update.yml, и падение оставляло новый asar + новый integrity
  // при stale/missing update-манифесте.
  await applyFusesFailHard();
  try {
    await packAsar(pkg);
  } finally {
    // DEFECT 2 (критик CD-T1): STAGE чистится ВСЕГДА, и на success-пути,
    // и при любом падении (раньше — только на success-пути и в начале
    // следующего прогона; падение fuse оставляло blitz-asar-stage в tmpdir
    // ~132 МБ+ на tmpfs).
    removeStage();
  }
}

// Fuse-шаг (вынесен из packAsar, чтобы выполняться ДО записи в dist/).
// 2.2.5, поток 3 (п.105/122): Electron fuses в распакованном exe.
// Только на Windows CI (там лежит настоящий Windows-exe); на Linux
// шаг пропускается — setFuses сам проверяет наличие файла.
// 2.2.6, поток D (CH-FIX2): FAIL-HARD, но только когда exe СУЩЕСТВУЕТ.
// Если exe есть, а flip не удался — сборка ПАДАЕТ (молчаливый пропуск
// здесь уже стоил красного smoke 2.2.5: релиз без fuse ушёл дальше).
// Если exe НЕТ (Linux-сборка) — прежнее поведение: предупреждение
// и продолжение, иначе наивный fail-hard сломал бы Linux-сборки.
async function applyFusesFailHard() {
  const exePath = path.join(ROOT, '..', 'dist', 'win-unpacked', 'Blitz Stats.exe');
  if (!fs.existsSync(exePath)) {
    console.warn('[fuses] пропущено: нет exe (Linux-сборка?) —', exePath);
    return;
  }
  const { setFuses } = require('./set-fuses.js');
  try {
    const res = await setFuses(exePath);
    if (res?.skipped) {
      // exe существует, но setFuses его пропустил — не должно случаться;
      // считаем это ошибкой, а не молчаливым пропуском.
      throw new Error('setFuses вернул skipped при существующем exe: ' + exePath);
    }
  } catch (e) {
    throw new Error(
      '[fuses] FAIL-HARD: exe существует, но fuse не применены — сборка ОСТАНОВЛЕНА: ' + e.message,
    );
  }
}

async function packAsar(pkg) {
  // CW27-230: publish.url валидируется до упаковки: url: undefined в
  // app-update.yml ломал OTA уже после релиза.
  const pub = pkg.build.publish || {};
  if (
    pub.provider !== 'generic' ||
    typeof pub.url !== 'string' ||
    !pub.url.startsWith('https://') ||
    !PUBLISH_URL_RE.test(pub.url) ||
    pub.url.split('/').includes('..')
  ) {
    throw new Error(
      'pack-asar: build.publish.url должен быть https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/... , получено: ' +
        pub.url,
    );
  }
  assertStageNotSymlink();
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  // CW26-230: семантика build.files как electron-builder: паттерны
  // применяются по порядку, last match решает. '!' удаляет уже
  // staged файлы, последующий позитивный паттерн делает re-include
  // (копирует заново). Glob любого вида (*.js, **/*.map, {a,b}),
  // а не только каталог с хвостом /**/*.
  const staged = new Set();
  const stageFile = (rel) => {
    if (staged.has(rel)) return;
    const src = path.join(ROOT, ...rel.split('/'));
    const dest = path.join(STAGE, ...rel.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Симлинк-файл внутри дерева: копируем содержимое цели.
    const real = fs.realpathSync(src);
    const rootReal = fs.realpathSync(ROOT);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      throw new Error('pack-asar: симлинк в поставляемом дереве запрещён: ' + src);
    }
    fs.copyFileSync(real, dest);
    staged.add(rel);
  };
  const unstageMatching = (pattern) => {
    for (const rel of [...staged]) {
      if (patternMatches(rel, pattern)) {
        fs.rmSync(path.join(STAGE, ...rel.split('/')), { force: true });
        staged.delete(rel);
      }
    }
  };
  for (const pattern of pkg.build.files) {
    if (pattern.startsWith('!')) {
      unstageMatching(pattern.slice(1));
      continue;
    }
    const hasGlob = /[*?{]/.test(pattern);
    if (!hasGlob) {
      const src = path.join(ROOT, pattern);
      if (!fs.existsSync(src)) {
        throw new Error('pack-asar: нет файла из build.files: ' + pattern);
      }
      if (fs.lstatSync(src).isDirectory() || fs.statSync(src).isDirectory()) {
        // П28KI28-KQ04: каталог-паттерн с точкой electron-builder не
        // расширяет (/**/* только без точки) — громкий отказ вместо
        // молчаливого расхождения ручного asar с builder-ом.
        if (pattern.includes('.')) {
          throw new Error(
            'pack-asar: каталог-паттерн с точкой не расширяется electron-builder: ' +
              pattern +
              ' — укажи явно ' +
              pattern +
              '/**/*',
          );
        }
        for (const rel of walkFiles(src, pattern, [], new Set())) stageFile(rel);
      } else {
        stageFile(pattern);
      }
      continue;
    }
    // База до первого glob-сегмента; дальше walk + match по rel.
    const segments = pattern.split('/');
    const baseSegs = [];
    for (const seg of segments) {
      if (/[*?{]/.test(seg)) break;
      baseSegs.push(seg);
    }
    const baseRel = baseSegs.join('/');
    const baseSrc = baseRel ? path.join(ROOT, baseRel) : ROOT;
    if (!fs.existsSync(baseSrc)) {
      throw new Error('pack-asar: нет каталога для паттерна build.files: ' + pattern);
    }
    const candidates = fs.statSync(baseSrc).isDirectory()
      ? walkFiles(baseSrc, baseRel, [], new Set())
      : [baseRel];
    const matched = candidates.filter((rel) => patternMatches(rel, pattern));
    if (!matched.length) {
      throw new Error('pack-asar: glob ни с чем не совпал: ' + pattern);
    }
    for (const rel of matched) stageFile(rel);
  }
  // П28KI28-KQ03: appended-исключения electron-builder применяются
  // последними и в ручной упаковке (package-lock.json, *.pdb, ._*,
  // electron-builder.yml и т.д. в asar не едут, как у builder-а).
  for (const rel of [...staged]) {
    if (builderExcluded(rel)) {
      fs.rmSync(path.join(STAGE, ...rel.split('/')), { force: true });
      staged.delete(rel);
    }
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Electron 45: devDependencies (electron, electron-builder, resedit)
  // живут в src-build/package.json, чтобы `npm ci` в src-build ставил
  // и рантайм для тестов. В asar попадает ЧИСТЫЙ package.json без них
  // (как было до миграции) — dev-метаданные в поставке не нужны.
  // Делать до манифеста целостности: хэш считается по очищенному файлу.
  try {
    const stagedPkgPath = path.join(STAGE, 'package.json');
    const stagedPkg = JSON.parse(fs.readFileSync(stagedPkgPath, 'utf8'));
    // AX9 (2.3.0): в поставку не едут dev-метаданные целиком —
    // devDependencies, scripts (lint/build с npx) и overrides
    // (file:-путь на vendor существует только в исходном дереве).
    let stripped = false;
    if (stagedPkg.devDependencies) {
      delete stagedPkg.devDependencies;
      stripped = true;
    }
    if (stagedPkg.scripts) {
      delete stagedPkg.scripts;
      stripped = true;
    }
    if (stagedPkg.overrides) {
      delete stagedPkg.overrides;
      stripped = true;
    }
    if (stripped) {
      fs.writeFileSync(stagedPkgPath, JSON.stringify(stagedPkg, null, 2) + '\n');
      console.log('stripped devDependencies/scripts/overrides from staged package.json');
    }
  } catch (e) {
    throw new Error(
      'pack-asar: не удалось вычистить dev-метаданные из staged package.json: ' + e.message,
    );
  }
  // 2.2.3: защита — минификация/обфускация кода приложения в staged-
  // сборке (исходники в src-build не трогаются). См. tools/minify-stage.js.
  console.log('minifying staged app code...');
  const minifyRes = spawnSync(process.execPath, [path.join(__dirname, 'minify-stage.js'), STAGE], {
    stdio: 'inherit',
    timeout: 600000,
  });
  if (minifyRes.status !== 0) {
    throw new Error('pack-asar: minify-stage упал (status=' + minifyRes.status + ')');
  }
  // Фаза 47 фронт A: обязательные файлы поименно в stage ПОСЛЕ
  // минификации — потеря на staging/minify называется здесь, а не
  // buyer-таймаутом по готовому артефакту.
  assertRequiredStageEntries(STAGE, staged);
  console.log(
    '[pack-asar] обязательные файлы в stage поименно OK:',
    REQUIRED_ASAR_ENTRIES.join(', '),
  );
  // Пакет 6в: подписанный манифест ВСЕХ поставляемых файлов здесь НЕ
  // пишется: он генерируется tools/make-integrity-manifest.js ПОСЛЕ
  // set-fuses (exe финален) и ДО makensis, вместе с ремонтным zip.
  // Старый неподписанный integrity.json на 6 файлов удалён.
  const asarPath = path.join(OUT_DIR, 'app.asar');
  // П9 п.156 (2.3.0): asar.ordering — горячие файлы старта в начало
  // архива. electron-builder читает build.asar.ordering сам, ручная
  // упаковка обязана делать то же, иначе порядок в поставке другой.
  const orderingRel = pkg.build.asar?.ordering;
  const orderingPath = orderingRel ? path.join(ROOT, orderingRel) : null;
  if (orderingRel && !(orderingPath && fs.existsSync(orderingPath))) {
    throw new Error('pack-asar: asar ordering файл из конфига отсутствует: ' + orderingRel);
  }
  // asarUnpack из build-конфига: traineddata/tesseract нужны воркеру как
  // реальные файлы рядом с app.asar (app.asar.unpacked), а не внутри архива.
  const unpackPatternsRaw = pkg.build.asarUnpack || [];
  // П26DR-SQ01: @electron/asar матчит unpack-глоб против АБСОЛЮТНОГО
  // пути файла (minimatch matchBase): относительный паттерн с каталогами
  // абсолютный путь не матчит никогда, OCR/replay-воркер оставались в
  // asar. Паттерны с каталогами получают префикс **/ для ручной упаковки;
  // build.asarUnpack для electron-builder остаётся относительным.
  const unpackPatterns = unpackPatternsRaw.map((pat) =>
    pat.includes('/') && !pat.startsWith('**/') ? '**/' + pat : pat,
  );
  const unpackGlob = unpackPatterns.length ? '{' + unpackPatterns.join(',') + '}' : undefined;
  // CW27-230: app.asar пишется во временный файл и rename'ится:
  // ошибка упаковки не уничтожает предыдущий рабочий asar.
  const uniq = process.pid + '-' + crypto.randomBytes(6).toString('hex');
  const asarTmpPath = asarPath + '.tmp-' + uniq;
  const unpackedPath = asarPath + '.unpacked';
  const unpackedTmpPath = asarTmpPath + '.unpacked';
  const unpackedBackupPath = unpackedPath + '.bak-' + uniq;
  // ПDT8-230: app-update.yml готовится ДО swap'а asar (tmp рядом),
  // rename сразу после swap'а — окно неатомарности пары минимально.
  const yml = 'provider: generic\nurl: ' + pub.url + '\nupdaterCacheDirName: blitz-stats\n';
  const ymlPath = path.join(OUT_DIR, 'app-update.yml');
  const ymlTmpPath = ymlPath + '.tmp-' + uniq;
  fs.writeFileSync(ymlTmpPath, yml, { flag: 'wx' });
  // Фаза 47 фронт A: ordering во временный файл с разделителем ОС:
  // @electron/asar режет строки ordering по path.sep, а файл в
  // репозитории posix (renderer/index.html) — на Windows запись не
  // делилась на компоненты и совпадала только через join-нормализацию.
  const orderingTmpPath = orderingPath
    ? path.join(OUT_DIR, '.asar-ordering-' + uniq + '.txt')
    : null;
  if (orderingTmpPath) {
    const orderingLines = fs
      .readFileSync(orderingPath, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split('/').join(path.sep));
    fs.writeFileSync(orderingTmpPath, orderingLines.join('\n') + '\n', { flag: 'wx' });
  }
  try {
    await asar.createPackageWithOptions(STAGE.split(path.sep).join('/'), asarTmpPath, {
      ordering: orderingTmpPath || undefined,
      unpack: unpackGlob,
    });
    // Фаза 47 фронт A: listPackage готового asar поименно ДО swap —
    // нет renderer/index.html/toast.html/main.js/preload.js, файл
    // пуст, unpacked или не читается — сборка падает здесь, старый
    // asar цел, артефакт не публикуется.
    const requiredEntries = assertRequiredAsarEntries(asarTmpPath);
    console.log(
      '[pack-asar] обязательные файлы в app.asar поименно OK (entries=' + requiredEntries + '):',
      REQUIRED_ASAR_ENTRIES.join(', '),
    );
    // ПDT8-230: asarUnpack настроен, а unpacked не создан/пуст —
    // tesseract/traineddata мертвы в runtime при зелёном build'е.
    // Падаем ДО swap'а, старый asar+unpacked целы.
    if (unpackPatterns.length && !fs.existsSync(unpackedTmpPath)) {
      throw new Error('pack-asar: unpacked отсутствует при asarUnpack: ' + unpackedTmpPath);
    }
    if (unpackPatterns.length && fs.readdirSync(unpackedTmpPath).length === 0) {
      throw new Error('pack-asar: asar.unpacked пуст при настроенном asarUnpack');
    }
    // П26DR-SQ01: пост-проверка поименно — каждый паттерн asarUnpack
    // обязан дать хотя бы один файл в app.asar.unpacked, иначе сборка
    // падает до swap'а (traineddata больше не маскируют дыру).
    if (unpackPatternsRaw.length) {
      const unpackedFiles = walkFiles(unpackedTmpPath, '', [], new Set());
      const missingPatterns = unpackPatternsRaw.filter(
        (pat) =>
          !unpackedFiles.some((rel) =>
            pat.includes('/')
              ? patternMatches(rel, pat)
              : patternMatches(path.posix.basename(rel), pat),
          ),
      );
      if (missingPatterns.length) {
        throw new Error(
          'pack-asar: asarUnpack паттерны без файлов в app.asar.unpacked: ' +
            missingPatterns.join(', '),
        );
      }
    }
    // Пара asar+unpacked меняется вместе: старый unpacked в backup до
    // успешного rename обоих, при сбое откатываем.
    const hadUnpacked = fs.existsSync(unpackedPath);
    if (hadUnpacked) fs.renameSync(unpackedPath, unpackedBackupPath);
    try {
      if (fs.existsSync(unpackedTmpPath)) fs.renameSync(unpackedTmpPath, unpackedPath);
      fs.renameSync(asarTmpPath, asarPath);
    } catch (e) {
      // HS19: ymlTmpPath не остаётся в resources/ при сбое swap'а.
      fs.rmSync(ymlTmpPath, { force: true });
      fs.rmSync(unpackedPath, { recursive: true, force: true });
      if (hadUnpacked && fs.existsSync(unpackedBackupPath)) {
        fs.renameSync(unpackedBackupPath, unpackedPath);
      }
      throw e;
    }
    /* DH1146D16-ZCC04 уборка backup после успешного swap — best-effort:
       сбой rm не превращает успех в ошибку и не оставляет .bak в
       resources под установщик: уводим в tmp и убираем там. */
    try {
      fs.rmSync(unpackedBackupPath, { recursive: true, force: true });
    } catch (cleanupErr) {
      const trashPath = path.join(os.tmpdir(), 'blitz-asar-unpacked-bak-' + uniq);
      try {
        fs.renameSync(unpackedBackupPath, trashPath);
        fs.rmSync(trashPath, { recursive: true, force: true });
        console.warn(
          'pack-asar: backup unpacked убран через tmp после сбоя rm: ' + cleanupErr.message,
        );
      } catch {
        console.warn(
          'pack-asar: ВНИМАНИЕ backup unpacked не убран и остался в resources: ' +
            unpackedBackupPath +
            ' (' +
            cleanupErr.message +
            ') — удалите вручную до упаковки установщика',
        );
      }
    }
  } catch (e) {
    for (const tmpPath of [ymlTmpPath, asarTmpPath, unpackedTmpPath, orderingTmpPath]) {
      if (!tmpPath) continue;
      try {
        fs.rmSync(tmpPath, { recursive: true, force: true });
      } catch {
        /* DH1146D16-ZCC04 уборка не маскирует исходную ошибку */
      }
    }
    throw e;
  } finally {
    if (orderingTmpPath) fs.rmSync(orderingTmpPath, { force: true });
  }
  console.log(
    'asar ordering applied:',
    orderingRel || '(нет)',
    'unpack:',
    unpackPatterns.join(',') || '(нет)',
  );
  const files = asar.listPackage(asarPath);
  console.log(
    'asar written:',
    asarPath,
    '(' + files.length + ' entries, ' + fs.statSync(asarPath).size + ' bytes)',
  );
  // app-update.yml — what electron-builder embeds for the generic provider.
  // NOTE (критик CD-T1, extra): этот writer НЕ пишет publisherName —
  // под electron-builder v27 / electron-updater 7 такой манифест будет
  // rejected at update time. Исправление — НЕ здесь: это concern
  // v27/updater-7, вне скоупа ночи 11 Dec 2026. Не менять без решения родителя.
  try {
    fs.renameSync(ymlTmpPath, ymlPath);
  } catch (e) {
    fs.rmSync(ymlTmpPath, { force: true });
    throw e;
  }
  console.log('app-update.yml written:\n' + yml);
  // STAGE чистится в finally у main() — здесь rmSync больше нет.
}
if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
module.exports = {
  REQUIRED_ASAR_ENTRIES,
  normalizeAsarEntry,
  assertRequiredStageEntries,
  assertRequiredAsarEntries,
};
