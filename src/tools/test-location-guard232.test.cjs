// Сторож места тестов (контроль качества 22 Dec 2026 15:40 CET, P2
// «ложно-зелёный гейт»): npm test исполняет только tools/**/*.test.*,
// поэтому тест вне папки инструментов гейтом не запускается вовсе.
// Так мёртвая красная копия account-clear-canon232.test.cjs лежала в
// корне дерева приложения рядом с живой копией в tools/: прямой запуск
// падал на модуле уровнем выше, а гейт молчал. Здесь: ни одного
// *.test.* / *.spec.* в дереве приложения вне tools/, а канон очистки
// аккаунта поименно входит в список, который разворачивает npm test.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.stryker-tmp']);
const TEST_FILE = /\.(?:test|spec)\.(?:cjs|js|mjs)$/;

// Чистая часть для seeded-пробы: относительные пути (через /) вне
// tools/ — нарушители, внутри tools/ — исполняемые гейтом.
const strayTests = (relPaths) =>
  relPaths.filter((rel) => TEST_FILE.test(rel) && !rel.startsWith('tools/'));

const walk = (dir, rel, out) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const childRel = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel, out);
    else if (entry.isFile()) out.push(childRel);
  }
  return out;
};

test('П22LOC232 в дереве приложения нет тестов вне tools/', () => {
  const stray = strayTests(walk(SRC, '', []));
  assert.deepEqual(
    stray,
    [],
    'тесты вне tools/ гейтом не исполняются, перенести в tools/: ' + stray.join(', '),
  );
});

test('П22LOC232 канон очистки аккаунта исполняется командой npm test', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(
    pkg.scripts.test.includes('tools/**/*.test.cjs'),
    'npm test больше не запускает tools/**/*.test.cjs: ' + pkg.scripts.test,
  );
  assert.ok(
    fs.existsSync(path.join(__dirname, 'account-clear-canon232.test.cjs')),
    'tools/account-clear-canon232.test.cjs отсутствует',
  );
  // Развёртка того же шаблона, что в npm test: канон поименно в списке.
  const listed = fs.globSync('tools/**/*.test.cjs', { cwd: SRC });
  assert.ok(
    listed.includes('tools/account-clear-canon232.test.cjs'),
    'канон очистки не входит в список npm test (' + listed.length + ' файлов)',
  );
});

test('П22LOC232 seeded: тест в корне и в renderer красные поименно', () => {
  assert.deepEqual(
    strayTests([
      'account-clear-canon232.test.cjs',
      'tools/account-clear-canon232.test.cjs',
      'renderer/widget.spec.js',
      'main.js',
      'tools/helper.cjs',
    ]),
    ['account-clear-canon232.test.cjs', 'renderer/widget.spec.js'],
  );
});
