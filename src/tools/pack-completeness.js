// pack-completeness.js — проверка полноты упаковки (2.2.7, пакет 5б).
//
// Урок 2.2.6 №1: новый top-level require('./x.js'), которого нет в
// build.files, даёт установщик, падающий при запуске с
// «Cannot find module». Эта проверка ПАДАЕТ (exit 1 / throw) при:
//   1) любом локальном require/lazyRequire из main.js и корневых
//      модулей приложения, не покрытом build.files;
//   2) любом паттерне build.files (кроме node_modules/** и
//      исключений '!...'), чей файл/каталог отсутствует на диске
//      (мёртвые sentry-init.js и т.п.);
//   3) дубле модуля корень↔renderer (один и тот же .js в корне и в
//      renderer/ — класс дрейфа p1-features/game-features/speech);
//   4) расхождении с дополнительным package.json (живое дерево:
//      корневой blitz-stats-exe-v2/package.json — зеркало, сравнение
//      полное: scripts/dependencies/overrides/build; источник истины —
//      src-build/package.json);
//   5) ссылке HTML/CSS (renderer/index.html, *.css) на отсутствующий
//      или исключённый из build.files файл (AX7, favicon logo.png);
//   6) транзитивной prod-зависимости из package-lock.json без покрытия
//      build.files (AX7, register-scheme);
//   7) отсутствующем build.afterPack / win.icon / asar.ordering или
//      asarUnpack без покрытия build.files (AX7);
//   8) require распакованного воркера (asarUnpack) на файл вне
//      asarUnpack — транзитивное замыкание (ПDH1109D15-ZA04);
//   9) цели loadFile (index/toast) отсутствуют, не покрыты
//      build.files или заданы нестатически (фаза 47, buyer #36).
// node_modules-паттерны по существованию не проверяются: в чистом
// checkout стейджинга node_modules ещё нет (npm ci в CI).
// Запуск: node tools/pack-completeness.js [корень приложения] [зеркало package.json]

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  maskNonSpec,
  extractModuleSpecs,
  extractJoinDirnameLiterals,
  extractLoadFileTargets,
} = require('./pack-spec-mask.js');
const {
  checkHtmlCssRefs,
  checkBuildConfig,
  coveredByFiles,
  globToRegExp,
  expandBraces,
  patternMatches,
} = require('./pack-refs.js');

// П22УП232: служебные каталоги дерева — не поставка. Песочница
// мутаций (.stryker-tmp, тысячи копий) топила обход: проверка не
// завершалась за 90 с без итога. Пропуск поименно на любой глубине
// для однозначных имён; неоднозначные (reports/tmp) — только сверху
// в SKIP_DIRS collectJs, вложенный код поставки не прячется.
const SERVICE_DIRS = new Set([
  'node_modules',
  '.git',
  '.stryker-tmp',
  '.wrangler',
  '.tools',
  '.github',
  '.cache',
  'coverage',
  '.nyc_output',
  'jscpd-report',
  'dist',
]);

function walkRelFiles(rootDir) {
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (SERVICE_DIRS.has(e.name)) continue;
      // П23MUT232: временные мутанты параллельных тестов (.mutant-*.js)
      // не прод-код и могут исчезнуть между readdir и чтением (гонка ENOENT).
      if (e.name.startsWith('.mutant-')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else out.push(r);
    }
  };
  walk(rootDir, '');
  return out;
}
// BF1: спецификатор модуля — не только require('x'): шаблонная строка
// без подстановок, конкатенация литералов, динамический import() и
// trailing comma в вызове раньше были невидимы для проверки упаковки
// (класс бага 2.2.6 через другую форму записи).

// CW/EE-hang-230: один файл маскировался трижды за проверку
// (localRequires + bareRequires + joinDirnameLiterals), main.js —
// секунды CPU на маску. Кэш по sha256 содержимого: переписанный
// fixture с тем же размером/временем не отдаёт устаревшие спецификаторы.
const specCache = new Map();
function maskedFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    // П23MUT232: временный мутант параллельного теста исчез между
    // перечислением и чтением — не дефект упаковки.
    if (e && e.code === 'ENOENT' && path.basename(filePath).startsWith('.mutant-'))
      return { specs: [], joinLits: [], loadTargets: [] };
    throw e;
  }
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  let hit = specCache.get(hash);
  if (!hit) {
    const src = maskNonSpec(raw);
    hit = {
      specs: extractModuleSpecs(src),
      joinLits: extractJoinDirnameLiterals(src),
      loadTargets: extractLoadFileTargets(src),
    };
    if (specCache.size >= 256) specCache.clear();
    specCache.set(hash, hit);
  }
  return hit;
}
function moduleSpecs(filePath) {
  return maskedFile(filePath).specs.slice();
}
function bareRequires(filePath) {
  return moduleSpecs(filePath).filter((x) => !x.startsWith('.') && !x.includes('\u0000'));
}
function joinDirnameLiterals(filePath) {
  return maskedFile(filePath).joinLits.slice();
}
function loadFileTargets(filePath) {
  return maskedFile(filePath).loadTargets.slice();
}
function localRequires(filePath) {
  return moduleSpecs(filePath).filter((x) => x.startsWith('.'));
}

function resolveLocal(fromFile, spec) {
  if (spec.includes('\u0000')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const fileIf = (cand) => {
    try {
      return fs.statSync(cand).isFile() ? cand : null;
    } catch {
      return null;
    }
  };
  for (const cand of [
    base,
    base + '.js',
    base + '.cjs',
    base + '.mjs',
    base + '.json',
    base + '.node',
  ]) {
    const hit = fileIf(cand);
    if (hit) return hit;
  }
  // BF4: каталог — как Node: package.json "main", затем index.*.
  try {
    if (fs.statSync(base).isDirectory()) {
      const pkgFile = path.join(base, 'package.json');
      if (fs.existsSync(pkgFile)) {
        const main = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).main;
        if (typeof main === 'string' && main) {
          const mainBase = path.resolve(base, main);
          for (const cand of [
            mainBase,
            mainBase + '.js',
            mainBase + '.json',
            path.join(mainBase, 'index.js'),
          ]) {
            const hit = fileIf(cand);
            if (hit) return hit;
          }
        }
      }
      for (const cand of ['index.js', 'index.cjs', 'index.json', 'index.node']) {
        const hit = fileIf(path.join(base, cand));
        if (hit) return hit;
      }
    }
  } catch {
    return null; // нет каталога — модуль не разрешился
  }
  return null;
}

// ПDH1109D15-ZA04: транзитивное замыкание asarUnpack. Воркер едет в
// app.asar.unpacked и require('./x.js') разрешает рядом с собой, а не
// в asar: файл только в build.files соседом воркера не окажется
// (класс урока 2.2.6 №1 через воркер). Сиды — явные .js/.cjs/.mjs в
// asarUnpack и glob-сиды вне node_modules; BFS по локальным require,
// bare require и path.join(__dirname, ...) литералам собственного
// кода: каждая цель обязана быть покрыта asarUnpack (с учётом
// '!'-исключений), а не только build.files. Внутрь node_modules не
// идём: пакет распаковывается целиком своим паттерном, его внутреннее
// замыкание — дерево вендора; но сам bare-целевой файл воркера
// покрытием asarUnpack проверяется.
function checkUnpackClosure(rootDir, pkg, errors) {
  const build =
    pkg && typeof pkg === 'object' && pkg.build && typeof pkg.build === 'object' ? pkg.build : {};
  const unpackAll = Array.isArray(build.asarUnpack)
    ? build.asarUnpack.filter((x) => typeof x === 'string' && x)
    : [];
  const unpack = unpackAll.filter((x) => !x.startsWith('!'));
  if (!unpack.length) return 0;
  const relOf = (abs) => path.relative(rootDir, abs).split(path.sep).join('/');
  const isJs = (rel) => /\.(js|cjs|mjs)$/.test(rel);
  const seeds = new Set();
  for (const pattern of unpack) {
    if (!/[*?{[]/.test(pattern)) {
      if (isJs(pattern)) seeds.add(pattern);
      continue;
    }
    if (pattern.startsWith('node_modules/')) continue;
    const staticSegs = [];
    for (const seg of pattern.split('/')) {
      if (/[*?{[]/.test(seg)) break;
      staticSegs.push(seg);
    }
    const baseRel = staticSegs.join('/');
    const baseAbs = baseRel ? path.join(rootDir, baseRel) : rootDir;
    const walk = (dir, rel) => {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (SERVICE_DIRS.has(e.name)) continue;
        // П23MUT232: временные мутанты параллельных тестов (.mutant-*.js)
        // не прод-код и могут исчезнуть между readdir и чтением (гонка ENOENT).
        if (e.name.startsWith('.mutant-')) continue;
        const r = rel ? rel + '/' + e.name : e.name;
        const full = path.join(dir, e.name);
        let isDir = e.isDirectory();
        let isFile = e.isFile();
        if (e.isSymbolicLink()) {
          try {
            const st = fs.statSync(full);
            isDir = st.isDirectory();
            isFile = st.isFile();
          } catch {
            continue;
          }
        }
        if (isDir) walk(full, r);
        else if (isFile && isJs(r) && patternMatches(r, pattern)) seeds.add(r);
      }
    };
    try {
      if (fs.statSync(baseAbs).isDirectory()) walk(baseAbs, baseRel);
    } catch {
      // Нет каталога сида — об этом уже ругается checkBuildConfig.
    }
  }
  const builtins = new Set(
    require('node:module').builtinModules.map((x) => x.replace(/^node:/, '')),
  );
  let checked = 0;
  const visited = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const rel = queue.shift();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const need = (targetRel, how) => {
      checked += 1;
      if (targetRel.startsWith('../') || !coveredByFiles(targetRel, unpackAll)) {
        errors.push(
          rel +
            ': ' +
            how +
            ' -> ' +
            targetRel +
            ' НЕ в asarUnpack (транзитивное замыкание распакованного воркера, класс 2.2.6)',
        );
        return;
      }
      if (isJs(targetRel) && !targetRel.startsWith('node_modules/') && !visited.has(targetRel)) {
        queue.push(targetRel);
      }
    };
    for (const spec of moduleSpecs(abs)) {
      if (spec.startsWith('\u0000dynamic')) {
        errors.push(
          rel +
            ': нестатический require/createRequire (' +
            spec.slice(8) +
            ') — замыкание asarUnpack не проверить',
        );
        continue;
      }
      if (spec.startsWith('.')) {
        const resolved = resolveLocal(abs, spec);
        if (!resolved) {
          errors.push(
            rel + ": require('" + spec + "') не разрешается в файл на диске (asarUnpack)",
          );
          continue;
        }
        need(relOf(resolved), "require('" + spec + "')");
      } else {
        const bare = spec.replace(/^node:/, '');
        const pkgName = bare.startsWith('@')
          ? bare.split('/').slice(0, 2).join('/')
          : bare.split('/')[0];
        if (builtins.has(pkgName) || pkgName === 'electron' || pkgName === 'original-fs') {
          continue;
        }
        const sub = bare.slice(pkgName.length + 1);
        let target = 'node_modules/' + pkgName + '/package.json';
        if (sub) {
          target = 'node_modules/' + pkgName + '/' + sub;
          if (!/\.[A-Za-z0-9]+$/.test(sub)) {
            const onDisk = ['.js', '.cjs', '.json'].find((ext) =>
              fs.existsSync(path.join(rootDir, target + ext)),
            );
            target += onDisk || '.js';
          }
        }
        need(target, "require('" + spec + "')");
      }
    }
    for (const lit of joinDirnameLiterals(abs)) {
      const resolved = path.resolve(path.dirname(abs), lit);
      const targetRel = relOf(resolved);
      if (targetRel.startsWith('../') || !fs.existsSync(resolved)) continue;
      need(targetRel, "path.join(__dirname, '" + lit + "')");
    }
  }
  return checked;
}

function checkPackCompleteness(rootDir, mirrorPkgPath) {
  const errors = [];
  const warnings = [];
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  // HE12-230: нестроковый/не-массив build.files — ok:false, не throw.
  const rawPatterns = pkg.build?.files;
  const patterns = [];
  if (!Array.isArray(rawPatterns)) errors.push('build.files не массив в ' + pkgPath);
  for (const pattern of Array.isArray(rawPatterns) ? rawPatterns : []) {
    if (typeof pattern !== 'string' || !pattern) {
      errors.push('build.files: нестроковый/пустой паттерн: ' + JSON.stringify(pattern));
    } else patterns.push(pattern);
  }
  if (!patterns.length) errors.push('build.files пуст в ' + pkgPath);
  for (const pattern of patterns) {
    // HE09-230: паттерн не выходит за корень приложения.
    const bare = pattern.startsWith('!') ? pattern.slice(1) : pattern;
    const norm = [];
    let escapes = 0;
    for (const seg of bare.split('/')) {
      if (seg === '..') {
        if (norm.length) norm.pop();
        else escapes++;
      } else if (seg && seg !== '.') norm.push(seg);
    }
    if (/^(?:\/|[A-Za-z]:[\/])/.test(bare) || escapes) {
      errors.push('build.files: паттерн выходит за корень: ' + pattern);
    }
    // HE08-230: литеральное исключение несуществующего файла — опечатка
    // (!secert.js при secret.js в поставке), а не защита. Glob- и
    // node_modules-исключения превентивны (стейджинга может не быть).
    if (
      pattern.startsWith('!') &&
      !/[*?{]/.test(bare) &&
      !bare.startsWith('node_modules/') &&
      !fs.existsSync(path.join(rootDir, bare))
    ) {
      errors.push('build.files: мёртвое исключение (нет на диске): ' + pattern);
    }
  }

  // GJ03-230: file:-override обязан разрешаться на диске внутри дерева
  // (../../tools/vendor уходил за корень, lock маскировал дефект).
  const walkOverrides = (v) => {
    if (typeof v === 'string' && v.startsWith('file:')) {
      const resolved = path.resolve(rootDir, v.slice(5));
      if (!fs.existsSync(resolved)) errors.push('overrides: file:-путь не существует: ' + v);
    } else if (v && typeof v === 'object') Object.values(v).forEach(walkOverrides);
  };
  walkOverrides(pkg.overrides);

  // 2) мёртвые паттерны: файл/каталог обязан существовать; glob-паттерн
  // (BF3: assets/*.png) жив, если хоть один файл дерева ему matches.
  let relFilesCache = null;
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) continue;
    const target = pattern.endsWith('/**/*') ? pattern.slice(0, -5) : pattern;
    if (target.startsWith('node_modules/')) continue;
    if (/[*?{]/.test(target) && !target.endsWith('/**')) {
      if (!relFilesCache) relFilesCache = walkRelFiles(rootDir);
      if (!relFilesCache.some((rel) => patternMatches(rel, pattern))) {
        errors.push('build.files: glob ни с чем не совпадает на диске: ' + pattern);
      }
      continue;
    }
    const dirTarget = target.endsWith('/**') ? target.slice(0, -3) : target;
    if (!fs.existsSync(path.join(rootDir, dirTarget))) {
      errors.push('build.files: нет на диске: ' + pattern);
    } else if (target.endsWith('/**')) {
      // LH04: пустой каталог под /** — glob упаковщика без trafień (pack-asar
      // падает), checker не зелёный. node_modules/** в чистом checkout
      // отсутствует целиком — выше continue; существующий пустой — ошибка.
      if (!relFilesCache) relFilesCache = walkRelFiles(rootDir);
      const hasFile =
        dirTarget === 'node_modules'
          ? fs.readdirSync(path.join(rootDir, dirTarget)).length > 0
          : relFilesCache.some((rel) => rel.startsWith(dirTarget + '/'));
      if (!hasFile) errors.push('build.files: glob без файлов на диске: ' + pattern);
    }
  }

  // 1) каждый локальный require из main.js и корневых модулей покрыт.
  // CW25-230: сканируются и подкаталоги приложения (sub/mod.js с
  // require отсутствующего файла раньше не проверялся), кроме
  // инструментов/тестов/ассетов/документации и renderer (отдельно ниже).
  const SKIP_DIRS = new Set([
    'node_modules',
    'tools',
    'tests',
    'assets',
    'docs',
    'docs-stream8',
    'renderer',
    // С13: renderer-dev — сгенерированные dev-чанки esbuild, вне
    // build.files и gitignore; их require-строки — текст исходников
    // renderer, не код поставки.
    'renderer-dev',
    '.git',
    'dist',
    // П22УП232: служебное верхнего уровня поименно (отчёты мутаций,
    // временное, сессии аудита, вывод формальной проверки).
    'reports',
    'tmp',
    'buyer-audit-session-ai',
    '_apalache-out',
  ]);
  const entryFiles = [];
  // HE13-230: SKIP_DIRS — только верхний уровень: вложенный
  // features/tools/mod.js такой же код поставки, как любой другой.
  const seenRealDirs = new Set();
  const collectJs = (dir, depth) => {
    // LH09: symlink-каталог сканируется (транзитивный require внутри),
    // циклы режутся по realpath.
    try {
      const real = fs.realpathSync(dir);
      if (seenRealDirs.has(real)) return;
      seenRealDirs.add(real);
    } catch {
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.mutant-')) continue; // П23MUT232 временные мутанты тестов
      const full = path.join(dir, e.name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      if (e.isSymbolicLink()) {
        try {
          const st = fs.statSync(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (!SERVICE_DIRS.has(e.name) && !(depth === 0 && SKIP_DIRS.has(e.name)))
          collectJs(full, depth + 1);
      } else if (
        isFile &&
        (e.name.endsWith('.js') || e.name.endsWith('.cjs') || e.name.endsWith('.mjs'))
      ) {
        // DH1519-JD02 .mjs сканируется
        entryFiles.push(full); // HE01
      }
    }
  };
  collectJs(rootDir, 0);
  let checked = 0;
  for (const file of entryFiles) {
    for (const spec of localRequires(file)) {
      const resolved = resolveLocal(file, spec);
      if (!resolved) {
        errors.push(
          path.basename(file) + ": require('" + spec + "') не разрешается в файл на диске",
        );
        continue;
      }
      const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
      checked += 1;
      // BF4: symlink наружу упаковщик разыменует и положит содержимое —
      // полнота не нарушена, но это предупреждение, а не молчание.
      try {
        const real = fs.realpathSync(resolved);
        const realRoot = fs.realpathSync(rootDir);
        if (!real.startsWith(realRoot + path.sep)) {
          warnings.push(
            path.basename(file) + ": require('" + spec + "') -> symlink наружу дерева: " + rel,
          );
        }
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        /* realpath недоступен — покрытие проверено ниже */
      }
      if (!coveredByFiles(rel, patterns)) {
        errors.push(
          path.basename(file) +
            ": require('" +
            spec +
            "') -> " +
            rel +
            ' НЕ покрыт build.files (класс бага 2.2.6)',
        );
      }
    }
  }

  // 1б) renderer-скрипты и path.join(__dirname, 'x.js') — та же проверка.
  const rendererEntryFiles = [];
  if (fs.existsSync(path.join(rootDir, 'renderer'))) {
    const seenRendererDirs = new Set();
    const collectRenderer = (dir) => {
      try {
        const real = fs.realpathSync(dir);
        if (seenRendererDirs.has(real)) return;
        seenRendererDirs.add(real);
      } catch {
        return;
      }
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.mutant-')) continue; // П23MUT232
        const full = path.join(dir, e.name);
        let isDir = e.isDirectory();
        if (e.isSymbolicLink()) {
          try {
            isDir = fs.statSync(full).isDirectory();
          } catch {
            continue;
          }
        }
        if (isDir) collectRenderer(full);
        else if (e.name.endsWith('.js') || e.name.endsWith('.cjs') || e.name.endsWith('.mjs'))
          rendererEntryFiles.push(full);
      }
    };
    collectRenderer(path.join(rootDir, 'renderer'));
  }
  // DH1519-JD02: нестатический require/createRequire — ошибка упаковки.
  for (const file of [...entryFiles, ...rendererEntryFiles]) {
    for (const spec of moduleSpecs(file)) {
      if (spec.startsWith('\u0000dynamic'))
        errors.push(
          path.relative(rootDir, file) +
            ': нестатический require/createRequire (' +
            spec.slice(8) +
            ') — спецификатор не проверить на покрытие build.files',
        );
    }
  }
  for (const file of rendererEntryFiles) {
    for (const spec of localRequires(file)) {
      const resolved = resolveLocal(file, spec);
      if (!resolved) {
        // EE05: неразрешившийся renderer require — ошибка упаковки,
        // а не молчаливый пропуск (опечатка уезжала в установщик).
        errors.push(
          'renderer/' +
            path.basename(file) +
            ": require('" +
            spec +
            "') не разрешается в файл на диске",
        );
        continue;
      }
      const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
      checked += 1;
      if (!coveredByFiles(rel, patterns)) {
        errors.push(
          'renderer/' +
            path.basename(file) +
            ": require('" +
            spec +
            "') -> " +
            rel +
            ' НЕ покрыт build.files',
        );
      }
    }
  }
  // DH1519-JD01: join-литералы проверяются и в renderer, любое расширение.
  for (const file of [...entryFiles, ...rendererEntryFiles]) {
    for (const lit of joinDirnameLiterals(file)) {
      checked += 1;
      const resolved = path.resolve(path.dirname(file), lit);
      const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
      if (rel.startsWith('../')) continue; // вывод наружу дерева (dev-скриншоты), не ассет поставки
      if (!fs.existsSync(resolved)) {
        errors.push(
          path.relative(rootDir, file) +
            ": path.join(__dirname, '" +
            lit +
            "') нет на диске: " +
            rel,
        );
      } else if (
        fs.statSync(resolved).isDirectory()
          ? !coveredByFiles(rel + '/__pack_probe__.js', patterns) && !coveredByFiles(rel, patterns)
          : !coveredByFiles(rel, patterns)
      ) {
        errors.push(
          path.relative(rootDir, file) +
            ": path.join(__dirname, '" +
            lit +
            "') НЕ покрыт build.files",
        );
      }
    }
  }
  // 1б2) Фаза 47 (buyer #36): КАЖДАЯ цель loadFile (главное окно,
  // виджет, настройки виджета, toast) обязана существовать и быть
  // покрыта build.files поименно. Join-форма дублирует проверку
  // литералов выше сознательно: регресс экстрактора join не должен
  // снова сделать loadFile невидимым. Голый литерал Electron
  // разрешает от корня приложения, dynamic-форма не проверяется —
  // ошибка, а не молчаливый пропуск.
  for (const file of entryFiles) {
    for (const target of loadFileTargets(file)) {
      checked += 1;
      const from = path.relative(rootDir, file);
      if (target.form === 'dynamic' || !target.rel) {
        errors.push(
          from +
            ': loadFile с нестатическим путём (' +
            (target.arg || '?') +
            ') — покрытие build.files не проверить (класс buyer #36)',
        );
        continue;
      }
      const resolved =
        target.form === 'literal'
          ? path.resolve(rootDir, target.rel)
          : path.resolve(path.dirname(file), target.rel);
      const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
      if (rel.startsWith('../')) {
        errors.push(from + ": loadFile -> '" + target.rel + "' выходит за корень приложения");
      } else if (!fs.existsSync(resolved)) {
        errors.push(from + ": loadFile -> '" + target.rel + "' нет на диске: " + rel);
      } else if (!coveredByFiles(rel, patterns)) {
        errors.push(
          from + ": loadFile -> '" + target.rel + "' (" + rel + ') НЕ покрыт build.files',
        );
      }
    }
  }
  // 1в) bare require('pkg'): пакет обязан быть в dependencies и покрыт
  // node_modules-паттерном build.files (electron/original-fs даёт рантайм).
  const RUNTIME_BARE = new Set(['electron', 'original-fs']);
  const BUILTINS = new Set(
    require('node:module').builtinModules.map((x) => x.replace(/^node:/, '')),
  );
  const dependencies = pkg.dependencies || {};
  const optionalDependencies = pkg.optionalDependencies || {}; // LH10
  const bareSeen = new Set();
  for (const file of [...entryFiles, ...rendererEntryFiles]) {
    for (const spec of bareRequires(file)) {
      const bare = spec.replace(/^node:/, '');
      const pkgName = bare.startsWith('@')
        ? bare.split('/').slice(0, 2).join('/')
        : bare.split('/')[0];
      if (BUILTINS.has(pkgName) || RUNTIME_BARE.has(pkgName) || bareSeen.has(bare)) continue;
      bareSeen.add(bare); // HE06: foo и foo/bar — разные проверки
      checked += 1;
      if (!Object.hasOwn(dependencies, pkgName) && !Object.hasOwn(optionalDependencies, pkgName)) {
        errors.push("bare require('" + spec + "'): пакета " + pkgName + ' нет в dependencies');
      } else {
        // BF2/HE06: покрытие именно запрашиваемого файла: исключение
        // '!node_modules/foo/bar.js' при foo/**/* раньше не виделось,
        // проверялся только package.json пакета.
        const sub = bare.slice(pkgName.length + 1);
        let target = 'node_modules/' + pkgName + '/package.json';
        if (sub) {
          target = 'node_modules/' + pkgName + '/' + sub;
          if (!/\.[A-Za-z0-9]+$/.test(sub)) {
            // Как Node: файл с расширением главнее каталога/index.
            const onDisk = ['.js', '.cjs', '.json'].find((ext) =>
              fs.existsSync(path.join(rootDir, target + ext)),
            );
            target += onDisk || '.js';
          }
        }
        if (!coveredByFiles(target, patterns)) {
          errors.push(
            "bare require('" +
              spec +
              "'): " +
              target +
              ' не покрыт build.files (нет паттерна или отменён исключением)',
          );
        }
      }
    }
  }

  // 3) дубли корень↔renderer запрещены: одна копия модуля.
  const rendererDir = path.join(rootDir, 'renderer');
  if (fs.existsSync(rendererDir)) {
    for (const f of fs.readdirSync(rendererDir)) {
      if (f.endsWith('.js') && fs.existsSync(path.join(rootDir, f))) {
        errors.push('дубль модуля корень↔renderer: ' + f + ' (оставить одну копию)');
      }
    }
  }

  // LH10: приложение без renderer/ и без renderer-паттернов в build.files
  // не красное из-за отсутствия HTML; renderer-паттерн без каталога — ошибка
  // внутри checkHtmlCssRefs (ПLT7).
  if (
    fs.existsSync(rendererDir) ||
    patterns.some((pat) => pat === 'renderer' || pat.startsWith('renderer/'))
  ) {
    checked += checkHtmlCssRefs(rootDir, patterns, coveredByFiles, errors);
  }

  // 3в) AX7: транзитивные prod-зависимости из package-lock.json обязаны
  // быть покрыты build.files (bare-require выше видит только прямые;
  // так ускользнул register-scheme — optional dep discord-rpc).
  // dev:true пакеты в поставку не едут и не проверяются; вложенные
  // node_modules/a/node_modules/b покрывает паттерн родителя.
  const lockPath = path.join(rootDir, 'package-lock.json');
  // HE07-230: зависимости есть, lock нет — транзитивный гейт слеп,
  // это не молчаливый зелёный.
  if (!fs.existsSync(lockPath) && Object.keys(dependencies).length) {
    errors.push(
      'package-lock.json отсутствует при непустых dependencies — транзитивные зависимости не проверить',
    );
  }
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    // ПDT6-230: install-time-only пакеты в asar не едут: opencollective-
    // postinstall нужен только postinstall-скрипту tesseract.js, в
    // runtime его никто не require'ит (donate-код в поставке лишний).
    const nonRuntime = new Set(['node_modules/opencollective-postinstall']);
    for (const [key, info] of Object.entries(lock.packages || {})) {
      // ПTRUFFLE7-230: link-записи (vendored file:-override, напр.
      // rimraf-compat) не несут dev-флага — он на целевой записи
      // (tools/vendor/...), которая проверяется отдельно; сама ссылка
      // в asar не едет.
      if (info?.link) continue;
      if (!key.startsWith('node_modules/') || info?.dev || nonRuntime.has(key)) continue;
      checked += 1;
      if (!coveredByFiles(key + '/package.json', patterns)) {
        errors.push(
          'package-lock: транзитивная prod-зависимость ' + key + ' НЕ покрыта build.files',
        );
      }
    }
    // LH05: lockfile v1 (дерево dependencies без packages) — транзитивные
    // зависимости проверяются так же, не молчаливый зелёный.
    if (!lock.packages && lock.dependencies) {
      // v1 не фиксирует физическое место: npm может поднять пакет в
      // корневой node_modules/<name>, поэтому покрытие обязано быть там,
      // а не только внутри дерева родителя (node_modules/foo/**/*).
      const seenV1 = new Set();
      const walkDeps = (deps) => {
        for (const [name, info] of Object.entries(deps || {})) {
          if (!info || typeof info !== 'object' || info.dev) continue;
          const key = 'node_modules/' + name;
          if (!seenV1.has(key)) {
            seenV1.add(key);
            checked += 1;
            if (!coveredByFiles(key + '/package.json', patterns)) {
              errors.push(
                'package-lock v1: транзитивная prod-зависимость ' + key + ' НЕ покрыта build.files',
              );
            }
          }
          walkDeps(info.dependencies);
        }
      };
      walkDeps(lock.dependencies);
    } else if (!lock.packages && !lock.dependencies && Object.keys(dependencies).length) {
      errors.push(
        'package-lock.json без packages/dependencies — транзитивные зависимости не проверить',
      );
    }
  }

  checkBuildConfig(rootDir, pkg, patterns, coveredByFiles, errors);
  // ПDH1109D15-ZA04: транзитивное замыкание asarUnpack (см. выше).
  checked += checkUnpackClosure(rootDir, pkg, errors);

  // 4) зеркало (корневой package.json живого дерева) не расходится.
  if (mirrorPkgPath) {
    const mirror = JSON.parse(fs.readFileSync(mirrorPkgPath, 'utf8'));
    // CW28-230: корневой package.json-делегат без build — зеркало только
    // по версии (дрейф версии ловится ниже), build.files сравниваем
    // только когда у зеркала он есть.
    const mirrorFiles = mirror.build?.files;
    const a = patterns.slice().sort();
    const b = (mirrorFiles || []).slice().sort();
    if (mirrorFiles && JSON.stringify(a) !== JSON.stringify(b)) {
      const onlyMain = a.filter((x) => !b.includes(x));
      const onlyMirror = b.filter((x) => !a.includes(x));
      errors.push(
        'build.files расходится с зеркалом ' +
          mirrorPkgPath +
          ': только в источнике [' +
          onlyMain.join(', ') +
          '], только в зеркале [' +
          onlyMirror.join(', ') +
          ']',
      );
    }
    if (mirror.version !== pkg.version) {
      errors.push('версия зеркала ' + mirror.version + ' != версии источника ' + pkg.version);
    }
    // DH2334D16-ZKO04/ZKO05 private и toolchain (engines/packageManager)
    // сверяются с зеркалом-делегатом независимо от имени: случайный
    // npm publish и дрейф версий node/npm не прячутся за другим именем.
    if (pkg.private !== true)
      errors.push('package.json без private:true — npm publish не заблокирован');
    if (mirror.private !== true) errors.push('зеркало без private:true (' + mirrorPkgPath + ')');
    for (const key of ['engines', 'packageManager']) {
      if (JSON.stringify(mirror[key] ?? null) !== JSON.stringify(pkg[key] ?? null)) {
        errors.push('зеркало расходится с источником по ' + key + ' (' + mirrorPkgPath + ')');
      }
    }
    // AX7: полное сравнение, когда зеркало — то же приложение (живое
    // дерево: имя совпадает). Раньше проверялись только files+версия, и
    // дрейф scripts/dependencies/overrides/publish/protocols/asar/
    // electronLanguages оставался невидимым. Корень репозитория релизов
    // (другое имя, инструменты репозитория) полным зеркалом не является —
    // для него по-прежнему только build.files+версия выше.
    if (mirror.name === pkg.name) {
      for (const key of [
        'main',
        'scripts',
        'dependencies',
        'devDependencies',
        'overrides',
        'engines',
        'build',
      ]) {
        if (JSON.stringify(mirror[key] ?? null) !== JSON.stringify(pkg[key] ?? null)) {
          errors.push('зеркало расходится с источником по ' + key + ' (' + mirrorPkgPath + ')');
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checkedRequires: checked,
    patterns: patterns.length,
  };
}

if (require.main === module) {
  if (process.argv.length > 4) {
    console.error('usage: node tools/pack-completeness.js [rootDir] [mirrorPackageJson]'); // DH1446D16-ZEG11 лишние аргументы поименно
    process.exit(2);
  }
  const rootDir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  const mirror = process.argv[3] ? path.resolve(process.argv[3]) : null;
  const res = checkPackCompleteness(rootDir, mirror);
  for (const w of res.warnings || []) console.error('[pack-completeness] WARN: ' + w); // DH1446D16-ZEG09 warnings видны в CLI/гейтах
  if (!res.ok) {
    console.error('[pack-completeness] FAIL (' + res.errors.length + '):');
    for (const e of res.errors) console.error('  - ' + e);
    process.exit(1);
  }
  console.log(
    '[pack-completeness] OK: паттернов ' +
      res.patterns +
      ', локальных require проверено ' +
      res.checkedRequires +
      (mirror ? ', зеркало сходится' : ''),
  );
}

module.exports = {
  checkPackCompleteness,
  checkUnpackClosure,
  coveredByFiles,
  globToRegExp,
  expandBraces,
  moduleSpecs,
  loadFileTargets,
};
