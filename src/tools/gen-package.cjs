// gen-package.cjs — С5 (2.2.9): генератор пакета одной командой.
//   npm run gen:package -- <имя-модуля>
// Создаёт сразу пять вещей, которые раньше забывались по отдельности:
//   1) <имя>.js в корне приложения (заготовка модуля ≤600 строк, С4);
//   2) tools/<имя>.test.cjs (заготовка теста, свежий store — урок 2.2.6 №2);
//   3) запись "<имя>.js" в build.files package.json — убивает класс бага
//      2.2.6 «забыл в build.files, установщик падает Cannot find module»;
//   4) запись "<имя>.js" в asar-ordering (П28KI28-KQ02: без неё каждый
//      сгенерированный модуль гарантированно ломал pack-гейт KQ01);
//   5) запись "<имя>.js" в ASAR_ORDERING startup230.js (П28OB28-OB07:
//      зеркальный реестр обязан совпадать с asar-ordering.txt, иначе
//      каждый сгенерированный модуль рассинхронизировал списки).
// Ничего не перезаписывает: существующий модуль/тест = отказ без изменений.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const NAME_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

function moduleStub(name) {
  return (
    '// ' +
    name +
    '.js — TODO: одно предложение, что делает модуль и кто его вызывает.\n' +
    '// Лимит С4: ≤600 строк; вырос — дели на два модуля генератором.\n' +
    "'use strict';\n\n" +
    'module.exports = {};\n'
  );
}

function testStub(name) {
  return (
    '// ' +
    name +
    '.test.cjs — тесты модуля ' +
    name +
    '.js.\n' +
    '// Первая фаза — свежий store с дефолтными настройками, переключатели\n' +
    '// перед проверкой не включать (урок 2.2.6 №2).\n' +
    '// Запуск: node --test tools/' +
    name +
    '.test.cjs\n' +
    "'use strict';\n" +
    "const test = require('node:test');\n" +
    "const assert = require('node:assert/strict');\n" +
    "const M = require('../" +
    name +
    ".js');\n\n" +
    "test('" +
    name +
    ": модуль загружается', () => {\n" +
    "  assert.equal(typeof M, 'object');\n" +
    '});\n'
  );
}

// Текстовая вставка в build.files после "main.js", — без переформатирования
// всего package.json. Возвращает новый текст или null, если запись уже есть.
function insertIntoBuildFiles(pkgText, entry) {
  const pkg = JSON.parse(pkgText);
  const files = pkg.build?.files || [];
  // П25CD-OR01 (остаток JD10/С5): запись уже в списке, но позднее
  // исключение !entry её отменяет — модуль в пакет не едет (класс
  // 2.2.6). null только при реальном покрытии coveredByFiles;
  // иначе та же вставка последней записью, что для JD10 ниже.
  const { coveredByFiles: coveredEarly } = require('./pack-refs.js');
  if (files.includes(entry) && coveredEarly(entry, files)) return null;
  // ПКАНАЛ230: якорь ищется только внутри build.files, а не по всему
  // package.json (первый чужой массив с "main.js" больше не страдает).
  const buildAt = pkgText.search(/"build"\s*:/);
  const filesAt = buildAt === -1 ? -1 : pkgText.indexOf('"files"', buildAt);
  if (filesAt === -1) {
    throw new Error('в package.json не найден build.files — вставь вручную');
  }
  const tail = pkgText.slice(filesAt);
  const anchor = /^(\s*)"main\.js",\s*$/m;
  const match = tail.match(anchor);
  if (!match) {
    throw new Error('в package.json не найдена строка "main.js", в build.files — вставь вручную');
  }
  const inserted = match[0] + '\n' + match[1] + JSON.stringify(entry) + ',';
  let next = pkgText.slice(0, filesAt) + tail.replace(anchor, inserted);
  // DH1519-JD10: позднее исключение (!foo.js) отменяет вставку после
  // main.js — тогда запись ставится последней, покрытие проверяется.
  const { coveredByFiles } = require('./pack-refs.js');
  if (!coveredByFiles(entry, JSON.parse(next).build.files)) {
    const files = JSON.parse(pkgText).build.files;
    const last = files[files.length - 1];
    const lastRe = new RegExp(
      '^(\\s*)' + JSON.stringify(last).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ',?\\s*$',
      'm',
    );
    const lm = tail.match(lastRe);
    if (!lm) throw new Error('build.files: исключение отменяет ' + entry + ' — вставь вручную');
    const comma = lm[0].trimEnd().endsWith(',') ? '' : ',';
    next =
      pkgText.slice(0, filesAt) +
      tail.replace(lastRe, lm[0].trimEnd() + comma + '\n' + lm[1] + JSON.stringify(entry));
    if (!coveredByFiles(entry, JSON.parse(next).build.files))
      throw new Error('build.files: ' + entry + ' остаётся исключённым — вставь вручную');
  }
  JSON.parse(next); // валидация: битый JSON не пишем
  return next;
}

// ПDB14-230: запись — атомарно (tmp + renameSync в том же каталоге),
// а при ошибке на любом шаге — rollback уже созданных файлов и
// package.json: раньше модуль+тест писались до package.json, сбой
// оставлял модуль без build.files, а retry блокировало «уже существует».
function writeAtomic(filePath, text) {
  // П28KA28-KL06 класс: непредсказуемый tmp + O_EXCL.
  const tmp =
    filePath + `.tmp-${process.pid}-${require('node:crypto').randomBytes(8).toString('hex')}`;
  fs.writeFileSync(tmp, text, { flag: 'wx' });
  fs.renameSync(tmp, filePath);
}

// П28KI28-KQ02: asar-ordering обновляется той же транзакцией, что
// build.files. Путь — build.asar.ordering из package.json, иначе
// существующий asar-ordering.txt рядом; проекта без ordering
// генератор не трогает, объявленный, но отсутствующий файл —
// отказ до первой записи (гейт упаковки и так красный поименно).
function prepareOrdering(rootDir, pkgText, entry) {
  const pkg = JSON.parse(pkgText);
  const declared =
    pkg.build?.asar && typeof pkg.build.asar.ordering === 'string' ? pkg.build.asar.ordering : null;
  const rel =
    declared ||
    (fs.existsSync(path.join(rootDir, 'asar-ordering.txt')) ? 'asar-ordering.txt' : null);
  if (!rel) return null;
  const orderingPath = path.resolve(rootDir, rel);
  if (!orderingPath.startsWith(path.resolve(rootDir) + path.sep)) {
    throw new Error('build.asar.ordering вне корня приложения: ' + rel);
  }
  if (!fs.existsSync(orderingPath)) {
    throw new Error('build.asar.ordering нет на диске: ' + rel + ' — сначала восстанови файл');
  }
  const text = fs.readFileSync(orderingPath, 'utf8');
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry)) return { orderingPath, text, nextText: null };
  const nextText = (text === '' || text.endsWith('\n') ? text : text + '\n') + entry + '\n';
  return { orderingPath, text, nextText };
}

// П28OB28-OB07: пятая регистрация той же транзакцией — зеркальный
// список ASAR_ORDERING в startup230.js. Проекта без startup230.js или
// без реестра генератор не трогает; запись уже есть — nextText null;
// реестр есть, но не закрыт `]);` — отказ до первой записи.
function prepareStartupOrdering(rootDir, entry) {
  const startupPath = path.join(rootDir, 'startup230.js');
  if (!fs.existsSync(startupPath)) return null;
  const text = fs.readFileSync(startupPath, 'utf8');
  const start = text.indexOf('const ASAR_ORDERING');
  if (start === -1) return null;
  const close = text.indexOf('\n]);', start);
  if (close === -1) {
    throw new Error('в startup230.js ASAR_ORDERING не закрыт ]); — вставь запись вручную');
  }
  const registry = text.slice(start, close);
  if (registry.includes("'" + entry + "'") || registry.includes('"' + entry + '"')) {
    return { startupPath, text, nextText: null };
  }
  const nextText = text.slice(0, close) + "\n  '" + entry + "'," + text.slice(close);
  return { startupPath, text, nextText };
}

function createPackage(rootDir, name) {
  if (!NAME_RE.test(name || '')) {
    throw new Error(
      'имя модуля — kebab-case латиницей, например session-export; получено: ' + name,
    );
  }
  // CW24-230: зарезервированные имена (Node builtins, Windows device,
  // точки входа приложения) и дубль корень↔renderer запрещены:
  // pack-completeness такой модуль потом отвергала, а генератор уже
  // создал файл, который нельзя упаковать.
  const RESERVED = new Set([
    ...require('node:module').builtinModules.map((x) => x.replace(/^node:/, '')),
    'con',
    'prn',
    'aux',
    'nul',
    'com0', // QC 22 Dec 2026 16:29 CET sweep: COM0/LPT0 — тоже устройства
    'com1',
    'com2',
    'com3',
    'com4',
    'com5',
    'com6',
    'com7',
    'com8',
    'com9',
    'lpt0',
    'lpt1',
    'lpt2',
    'lpt3',
    'lpt4',
    'lpt5',
    'lpt6',
    'lpt7',
    'lpt8',
    'lpt9',
    'main',
    'preload',
    'package',
  ]);
  if (RESERVED.has(name)) {
    throw new Error('имя модуля зарезервировано (builtin/точка входа): ' + name);
  }
  if (fs.existsSync(path.join(rootDir, 'renderer', name + '.js'))) {
    throw new Error('дубль корень↔renderer: renderer/' + name + '.js уже существует');
  }
  const modulePath = path.join(rootDir, name + '.js');
  const testPath = path.join(rootDir, 'tools', name + '.test.cjs');
  const pkgPath = path.join(rootDir, 'package.json');
  // Зеркало уровнем выше (blitz-stats-exe-v2/package.json): pack-
  // completeness сверяет его целиком, генератор обязан обновлять оба,
  // иначе следующая проверка красная от дрейфа build.files.
  const parentPkgPath = path.join(rootDir, '..', 'package.json');
  for (const p of [modulePath, testPath]) {
    if (fs.existsSync(p)) throw new Error('уже существует, не перезаписываю: ' + p);
  }
  // Все тексты готовятся ДО первой записи: битый JSON/нет якоря =
  // отказ без единого созданного файла.
  const pkgText = fs.readFileSync(pkgPath, 'utf8');
  const nextPkgText = insertIntoBuildFiles(pkgText, name + '.js');
  const ordering = prepareOrdering(rootDir, pkgText, name + '.js');
  const startupOrdering = prepareStartupOrdering(rootDir, name + '.js');
  let parentPkgText = null;
  let nextParentPkgText = null;
  if (fs.existsSync(parentPkgPath)) {
    parentPkgText = fs.readFileSync(parentPkgPath, 'utf8');
    const parentPkg = JSON.parse(parentPkgText);
    const ownPkg = JSON.parse(pkgText);
    // LH24: родитель правим только если это зеркало того же приложения
    // (совпадает name), чужой проект уровнем выше не загрязняем.
    if (
      parentPkg.name &&
      parentPkg.name === ownPkg.name &&
      parentPkg.build &&
      Array.isArray(parentPkg.build.files)
    ) {
      nextParentPkgText = insertIntoBuildFiles(parentPkgText, name + '.js');
    }
  }
  const created = [];
  try {
    writeAtomic(modulePath, moduleStub(name));
    created.push(modulePath);
    fs.mkdirSync(path.dirname(testPath), { recursive: true });
    writeAtomic(testPath, testStub(name));
    created.push(testPath);
    if (nextPkgText !== null) writeAtomic(pkgPath, nextPkgText);
    if (nextParentPkgText !== null) writeAtomic(parentPkgPath, nextParentPkgText);
    if (ordering && ordering.nextText !== null)
      writeAtomic(ordering.orderingPath, ordering.nextText);
    if (startupOrdering && startupOrdering.nextText !== null)
      writeAtomic(startupOrdering.startupPath, startupOrdering.nextText);
  } catch (err) {
    // Rollback: созданные файлы убираем, package.json возвращаем как был.
    for (const p of created) {
      try {
        fs.unlinkSync(p);
      } catch (rollbackErr) {
        console.error('[gen-package] rollback unlink ' + p + ': ' + rollbackErr.message);
      }
    }
    try {
      if (nextPkgText !== null) writeAtomic(pkgPath, pkgText);
    } catch (rollbackErr) {
      console.error('[gen-package] rollback package.json: ' + rollbackErr.message);
    }
    try {
      if (nextParentPkgText !== null && parentPkgText !== null) {
        writeAtomic(parentPkgPath, parentPkgText);
      }
    } catch (rollbackErr) {
      console.error('[gen-package] rollback parent package.json: ' + rollbackErr.message);
    }
    try {
      if (ordering && ordering.nextText !== null) writeAtomic(ordering.orderingPath, ordering.text);
    } catch (rollbackErr) {
      console.error('[gen-package] rollback asar-ordering: ' + rollbackErr.message);
    }
    try {
      if (startupOrdering && startupOrdering.nextText !== null)
        writeAtomic(startupOrdering.startupPath, startupOrdering.text);
    } catch (rollbackErr) {
      console.error('[gen-package] rollback startup230 ASAR_ORDERING: ' + rollbackErr.message);
    }
    throw err;
  }
  return {
    modulePath,
    testPath,
    buildFilesUpdated: nextPkgText !== null,
    parentBuildFilesUpdated: nextParentPkgText !== null,
    orderingUpdated: Boolean(ordering && ordering.nextText !== null),
    startupOrderingUpdated: Boolean(startupOrdering && startupOrdering.nextText !== null),
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const name = args[0];
  /* DH1146D16-ZCC09 ровно один аргумент: лишние/флаги — отказ поименно
     до создания файлов, а не молчаливое игнорирование. */
  if (args.length !== 1 || !name || name.startsWith('-')) {
    if (args.length > 1)
      console.error('[gen-package] лишние аргументы: ' + args.slice(1).join(' '));
    if (name?.startsWith('-')) console.error('[gen-package] неизвестный флаг: ' + name);
    console.error('Использование: npm run gen:package -- <имя-модуля>  (например session-export)');
    process.exit(2);
  }
  try {
    const res = createPackage(path.join(__dirname, '..'), name);
    console.log('[gen-package] создан модуль: ' + res.modulePath);
    console.log('[gen-package] создан тест:   ' + res.testPath);
    console.log(
      '[gen-package] build.files:   ' +
        (res.buildFilesUpdated ? 'запись добавлена' : 'запись уже была'),
    );
    console.log(
      '[gen-package] asar-ordering: ' +
        (res.orderingUpdated ? 'запись добавлена' : 'запись уже была/нет ordering'),
    );
    console.log(
      '[gen-package] startup230 ASAR_ORDERING: ' +
        (res.startupOrderingUpdated ? 'запись добавлена' : 'запись уже была/нет реестра'),
    );
    console.log('[gen-package] дальше: код + тест, затем npm run gates');
  } catch (err) {
    console.error('[gen-package] отказ: ' + err.message);
    process.exit(1);
  }
}

module.exports = { createPackage, insertIntoBuildFiles, prepareStartupOrdering, NAME_RE };
