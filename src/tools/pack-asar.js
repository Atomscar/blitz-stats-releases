// pack-asar.js — manual app.asar packer + app-update.yml writer.
//
// electron-builder --win --dir fails on this Linux VM at the "asar integrity"
// step (it needs Wine to patch the exe). So the asar is packed here with
// @electron/asar, following the "files" globs in package.json, and
// app-update.yml is written next to it in resources/ — exactly where
// electron-builder would put it for a generic-provider build.
// Usage: node tools/pack-asar.js   (run from src-build/)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const asar = require('@electron/asar');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, '..', 'dist', 'win-unpacked', 'resources');
// BLITZ_ASAR_STAGE уходит в rmSync(recursive) — валидируем ДО любого
// удаления: только абсолютный путь, не корень/дом/дерево приложения,
// basename обязан содержать 'stage' (защита от опечатки в env).
const STAGE = (() => {
  const raw = process.env.BLITZ_ASAR_STAGE || '/tmp/blitz-asar-stage';
  const resolved = path.resolve(raw);
  const forbidden = [
    path.parse(resolved).root,
    require('os').homedir(),
    ROOT,
    path.join(ROOT, '..'),
  ];
  if (
    !path.isAbsolute(raw) ||
    forbidden.includes(resolved) ||
    !path.basename(resolved).includes('stage')
  ) {
    throw new Error('BLITZ_ASAR_STAGE отклонён (небезопасный путь для rmSync): ' + raw);
  }
  return resolved;
})();

function globToRegExp(glob) {
  // AX1 (2.3.0): та же семантика **, что в pack-completeness (один glob
  // на checker и packer, иначе зелёный checker не доказывает содержимое
  // asar): '**/' = ноль или больше каталогов, '**' в конце = всё вглубь,
  // одиночная '*' не пересекает '/'. Раньше каждое '*' становилось
  // [^/]*, и '!**/*.map' матчил ровно один уровень — .map из глубины
  // node_modules уезжали в поставку.
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const re = escaped
    .split('**/')
    .map((part) =>
      part
        .split('**')
        .map((seg) => seg.replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]'))
        .join('.*'),
    )
    .join('(?:.*/)?');
  return new RegExp('^' + re + '$');
}

function copyRecursive(src, dest, rel, exclusions) {
  const relPath = String(rel || '')
    .split(path.sep)
    .join('/');
  if (relPath && (exclusions || []).some((re) => re.test(relPath))) return;
  const lst = fs.lstatSync(src);
  if (lst.isSymbolicLink()) {
    // AX4 (2.3.0): единственный законный симлинк поставки —
    // node_modules/register-scheme -> tools/vendor/register-scheme
    // (npm link из file:-override). Разыменовываем ТОЛЬКО симлинк,
    // чья цель внутри дерева приложения; наружу — по-прежнему запрет
    // (в asar уехала бы чужая файловая система сборщика).
    const real = fs.realpathSync(src);
    const rootReal = fs.realpathSync(ROOT);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      throw new Error('pack-asar: симлинк в поставляемом дереве запрещён: ' + src);
    }
    copyRecursive(real, dest, rel, exclusions);
    return;
  }
  const st = lst;
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const e of fs.readdirSync(src)) {
      copyRecursive(
        path.join(src, e),
        path.join(dest, e),
        relPath ? relPath + '/' + e : e,
        exclusions,
      );
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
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
    // следующего прогона; падение fuse оставляло /tmp/blitz-asar-stage
    // ~132 МБ+ на tmpfs).
    fs.rmSync(STAGE, { recursive: true, force: true });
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
    if (res && res.skipped) {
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
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  const exclusions = pkg.build.files
    .filter((pattern) => pattern.startsWith('!'))
    .map((pattern) => globToRegExp(pattern.slice(1)));
  for (const pattern of pkg.build.files) {
    if (pattern.startsWith('!')) continue; // исключения применяются в copyRecursive
    if (pattern.endsWith('/**/*')) {
      const dir = pattern.slice(0, -5);
      const src = path.join(ROOT, dir);
      if (!fs.existsSync(src)) {
        throw new Error('pack-asar: нет каталога для паттерна build.files: ' + pattern);
      }
      copyRecursive(src, path.join(STAGE, dir), dir, exclusions);
    } else {
      const src = path.join(ROOT, pattern);
      if (!fs.existsSync(src)) {
        throw new Error('pack-asar: нет файла из build.files: ' + pattern);
      }
      copyRecursive(src, path.join(STAGE, pattern), pattern, exclusions);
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
  const unpackPatterns = pkg.build.asarUnpack || [];
  const unpackGlob = unpackPatterns.length ? '{' + unpackPatterns.join(',') + '}' : undefined;
  await asar.createPackageWithOptions(STAGE, asarPath, {
    ordering: orderingPath || undefined,
    unpack: unpackGlob,
  });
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
  const pub = pkg.build.publish || {};
  const yml = 'provider: generic\nurl: ' + pub.url + '\nupdaterCacheDirName: blitz-stats\n';
  fs.writeFileSync(path.join(OUT_DIR, 'app-update.yml'), yml);
  console.log('app-update.yml written:\n' + yml);
  // STAGE чистится в finally у main() — здесь rmSync больше нет.
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
