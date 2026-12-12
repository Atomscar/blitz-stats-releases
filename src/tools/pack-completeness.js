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
//      asarUnpack без покрытия build.files (AX7).
// node_modules-паттерны по существованию не проверяются: в чистом
// checkout стейджинга node_modules ещё нет (npm ci в CI).
// Запуск: node tools/pack-completeness.js [корень приложения] [зеркало package.json]

const fs = require('fs');
const path = require('path');

function globToRegExp(glob) {
  // AX1 (2.3.0): паритет с pack-asar globToRegExp — '**/' = ноль или
  // больше каталогов, '**' без слэша = всё вглубь, '*' не пересекает '/'.
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const re = esc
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
function patternMatches(rel, pattern) {
  if (pattern === rel) return true;
  if (pattern.endsWith('/**/*')) {
    const dir = pattern.slice(0, -5);
    return rel === dir || rel.startsWith(dir + '/');
  }
  if (pattern.includes('*')) return globToRegExp(pattern).test(rel);
  return false;
}
function coveredByFiles(rel, patterns) {
  // ПКАНАЛ230: '!'-исключения учитываются, порядок важен (последний
  // совпавший паттерн решает, как в electron-builder).
  let covered = false;
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) {
      if (patternMatches(rel, pattern.slice(1))) covered = false;
    } else if (patternMatches(rel, pattern)) {
      covered = true;
    }
  }
  return covered;
}
function bareRequires(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const out = [];
  const re = /(?:require|lazyRequire)\(\s*['"]([^.'"][^'"]*)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}
function joinDirnameLiterals(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const out = [];
  const re = /path\.join\(\s*__dirname\s*,\s*['"]([^'"]+\.js)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}

function localRequires(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const out = [];
  const re = /(?:require|lazyRequire)\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}

function resolveLocal(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, base + '.js', base + '.json', path.join(base, 'index.js')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

function checkPackCompleteness(rootDir, mirrorPkgPath) {
  const errors = [];
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const patterns = (pkg.build && pkg.build.files) || [];
  if (!patterns.length) errors.push('build.files пуст в ' + pkgPath);

  // 2) мёртвые паттерны: файл/каталог обязан существовать.
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) continue;
    const target = pattern.endsWith('/**/*') ? pattern.slice(0, -5) : pattern;
    if (target.startsWith('node_modules/')) continue;
    if (!fs.existsSync(path.join(rootDir, target))) {
      errors.push('build.files: нет на диске: ' + pattern);
    }
  }

  // 1) каждый локальный require из main.js и корневых модулей покрыт.
  const entryFiles = fs
    .readdirSync(rootDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(rootDir, f));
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
  const rendererEntryFiles = fs.existsSync(path.join(rootDir, 'renderer'))
    ? fs
        .readdirSync(path.join(rootDir, 'renderer'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => path.join(rootDir, 'renderer', f))
    : [];
  for (const file of rendererEntryFiles) {
    for (const spec of localRequires(file)) {
      const resolved = resolveLocal(file, spec);
      if (!resolved) continue; // renderer может требовать модули браузера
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
  for (const file of entryFiles) {
    for (const lit of joinDirnameLiterals(file)) {
      checked += 1;
      if (!coveredByFiles(lit, patterns)) {
        errors.push(
          path.basename(file) + ": path.join(__dirname, '" + lit + "') НЕ покрыт build.files",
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
  const bareSeen = new Set();
  for (const file of [...entryFiles, ...rendererEntryFiles]) {
    for (const spec of bareRequires(file)) {
      const bare = spec.replace(/^node:/, '');
      const pkgName = bare.startsWith('@')
        ? bare.split('/').slice(0, 2).join('/')
        : bare.split('/')[0];
      if (BUILTINS.has(pkgName) || RUNTIME_BARE.has(pkgName) || bareSeen.has(pkgName)) continue;
      bareSeen.add(pkgName);
      checked += 1;
      if (!Object.hasOwn(dependencies, pkgName)) {
        errors.push("bare require('" + spec + "'): пакета " + pkgName + ' нет в dependencies');
      } else if (!patterns.some((pat) => pat === 'node_modules/' + pkgName + '/**/*')) {
        errors.push(
          "bare require('" +
            spec +
            "'): нет паттерна node_modules/" +
            pkgName +
            '/**/* в build.files',
        );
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

  // 3б) AX7 (2.3.0): ссылки HTML/CSS (src=/href= в renderer/*.html,
  // url() в renderer/*.css) обязаны существовать и быть покрыты
  // build.files — так ускользнул favicon на исключённый assets/logo.png.
  // Только простые относительные пути с расширением: динамические
  // JS-строки ('../assets/...' + id) и внешние URL не статические ссылки.
  if (fs.existsSync(rendererDir)) {
    const plainRef = /^(?:\.\.?\/)?[\w\-./]+\.(?:js|css|png|webp|svg|jpg|jpeg|ico|woff2|json)$/;
    for (const f of fs.readdirSync(rendererDir)) {
      if (!f.endsWith('.html') && !f.endsWith('.css')) continue;
      const text = fs.readFileSync(path.join(rendererDir, f), 'utf8');
      const refs = new Set();
      for (const m of text.matchAll(/(?:src|href)="([^"]+)"|url\(([^)]+)\)/g)) {
        const ref = (m[1] || m[2] || '').trim().replace(/^['"]|['"]$/g, '');
        if (plainRef.test(ref)) refs.add(ref);
      }
      for (const ref of refs) {
        const resolved = path.resolve(rendererDir, ref);
        const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
        checked += 1;
        if (rel.startsWith('../') || !fs.existsSync(resolved)) {
          errors.push('renderer/' + f + ': ссылка ' + ref + ' -> ' + rel + ' нет на диске');
        } else if (!coveredByFiles(rel, patterns)) {
          errors.push(
            'renderer/' + f + ': ссылка ' + ref + ' -> ' + rel + ' НЕ покрыт build.files',
          );
        }
      }
    }
  }

  // 3в) AX7: транзитивные prod-зависимости из package-lock.json обязаны
  // быть покрыты build.files (bare-require выше видит только прямые;
  // так ускользнул register-scheme — optional dep discord-rpc).
  // dev:true пакеты в поставку не едут и не проверяются; вложенные
  // node_modules/a/node_modules/b покрывает паттерн родителя.
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    for (const [key, info] of Object.entries(lock.packages || {})) {
      if (!key.startsWith('node_modules/') || info?.dev) continue;
      checked += 1;
      if (!coveredByFiles(key + '/package.json', patterns)) {
        errors.push(
          'package-lock: транзитивная prod-зависимость ' + key + ' НЕ покрыта build.files',
        );
      }
    }
  }

  // 3г) AX7: build-конфиг, на который ссылается упаковка, существует:
  // afterPack, win.icon, asar.ordering (+ его записи), asarUnpack.
  const build = pkg.build || {};
  if (build.afterPack && !fs.existsSync(path.join(rootDir, build.afterPack))) {
    errors.push('build.afterPack нет на диске: ' + build.afterPack);
  }
  const winIcon = build.win?.icon;
  if (winIcon && !fs.existsSync(path.join(rootDir, winIcon))) {
    errors.push('build.win.icon нет на диске: ' + winIcon);
  }
  const ordering = build.asar?.ordering;
  if (ordering) {
    const orderingPath = path.join(rootDir, ordering);
    if (!fs.existsSync(orderingPath)) {
      errors.push('build.asar.ordering нет на диске: ' + ordering);
    } else {
      for (const entry of fs.readFileSync(orderingPath, 'utf8').split(/\r?\n/)) {
        const rel = entry.trim();
        if (rel && !fs.existsSync(path.join(rootDir, rel))) {
          errors.push('asar ordering: записи нет на диске: ' + rel);
        }
      }
    }
  }
  for (const pattern of build.asarUnpack || []) {
    if (pattern.endsWith('/**/*')) {
      const dir = pattern.slice(0, -5);
      if (!coveredByFiles(dir + '/package.json', patterns)) {
        errors.push('build.asarUnpack не покрыт build.files: ' + pattern);
      }
    } else if (pattern.startsWith('*.')) {
      const ext = pattern.slice(1);
      if (!patterns.some((pat) => pat.endsWith(ext))) {
        errors.push('build.asarUnpack без поставляемых файлов: ' + pattern);
      }
    } else if (!coveredByFiles(pattern, patterns)) {
      errors.push('build.asarUnpack не покрыт build.files: ' + pattern);
    }
  }

  // 4) зеркало (корневой package.json живого дерева) не расходится.
  if (mirrorPkgPath) {
    const mirror = JSON.parse(fs.readFileSync(mirrorPkgPath, 'utf8'));
    const mirrorFiles = (mirror.build && mirror.build.files) || [];
    const a = patterns.slice().sort();
    const b = mirrorFiles.slice().sort();
    if (JSON.stringify(a) !== JSON.stringify(b)) {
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

  return { ok: errors.length === 0, errors, checkedRequires: checked, patterns: patterns.length };
}

if (require.main === module) {
  const rootDir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  const mirror = process.argv[3] ? path.resolve(process.argv[3]) : null;
  const res = checkPackCompleteness(rootDir, mirror);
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

module.exports = { checkPackCompleteness, coveredByFiles, globToRegExp };
