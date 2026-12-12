// gen-package.cjs — С5 (2.2.9): генератор пакета одной командой.
//   npm run gen:package -- <имя-модуля>
// Создаёт сразу три вещи, которые раньше забывались по отдельности:
//   1) <имя>.js в корне приложения (заготовка модуля ≤600 строк, С4);
//   2) tools/<имя>.test.cjs (заготовка теста, свежий store — урок 2.2.6 №2);
//   3) запись "<имя>.js" в build.files package.json — убивает класс бага
//      2.2.6 «забыл в build.files, установщик падает Cannot find module».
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
  const files = (pkg.build && pkg.build.files) || [];
  if (files.includes(entry)) return null;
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
  const next = pkgText.slice(0, filesAt) + tail.replace(anchor, inserted);
  JSON.parse(next); // валидация: битый JSON не пишем
  return next;
}

function createPackage(rootDir, name) {
  if (!NAME_RE.test(name || '')) {
    throw new Error(
      'имя модуля — kebab-case латиницей, например session-export; получено: ' + name,
    );
  }
  const modulePath = path.join(rootDir, name + '.js');
  const testPath = path.join(rootDir, 'tools', name + '.test.cjs');
  const pkgPath = path.join(rootDir, 'package.json');
  for (const p of [modulePath, testPath]) {
    if (fs.existsSync(p)) throw new Error('уже существует, не перезаписываю: ' + p);
  }
  const pkgText = fs.readFileSync(pkgPath, 'utf8');
  const nextPkgText = insertIntoBuildFiles(pkgText, name + '.js');
  fs.writeFileSync(modulePath, moduleStub(name));
  fs.mkdirSync(path.dirname(testPath), { recursive: true });
  fs.writeFileSync(testPath, testStub(name));
  if (nextPkgText !== null) fs.writeFileSync(pkgPath, nextPkgText);
  return {
    modulePath,
    testPath,
    buildFilesUpdated: nextPkgText !== null,
  };
}

if (require.main === module) {
  const name = process.argv[2];
  if (!name) {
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
    console.log('[gen-package] дальше: код + тест, затем npm run gates');
  } catch (err) {
    console.error('[gen-package] отказ: ' + err.message);
    process.exit(1);
  }
}

module.exports = { createPackage, insertIntoBuildFiles, NAME_RE };
