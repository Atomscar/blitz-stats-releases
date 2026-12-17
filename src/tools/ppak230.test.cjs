// ppak230.test.cjs — ППАК230 (2.3.0): полнота упаковки + пути с
// пробелами/кириллицей. Урок 2.2.6 №1: require без build.files =
// установщик падает «Cannot find module» у покупателя. Проверяем:
// 1) реальное дерево чисто; 2) каждая поломка класса ловится на
// синтетической фикстуре в каталоге «Blitz Stats тест ...» (пробелы +
// кириллица, как Program Files / профиль пользователя); 3) coveredByFiles
// границы паттернов. Прод-модули не трогаем — фикстуры только в tmp.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkPackCompleteness, coveredByFiles } = require('./pack-completeness.js');

const ROOT = path.join(__dirname, '..');
const SEED = 20261212;
console.log('[ППАК230] seed=' + SEED);

// Минимальное «приложение» в пути с пробелами и кириллицей.
function makeFixture(t, mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Blitz Stats тест упак-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'renderer'));
  fs.writeFileSync(
    path.join(dir, 'main.js'),
    "const a = require('./mod-a.js');\nconst b = require('./renderer/view.js');\n",
  );
  fs.writeFileSync(path.join(dir, 'mod-a.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(dir, 'preload.js'), 'module.exports = 2;\n');
  fs.writeFileSync(path.join(dir, 'renderer', 'view.js'), 'module.exports = 3;\n');
  const pkg = {
    name: 'fixture',
    private: true, // Ф31
    version: '2.3.0',
    main: 'main.js',
    build: { files: ['main.js', 'preload.js', 'mod-a.js', 'renderer/**/*'] },
  };
  if (mutate) mutate(dir, pkg);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  return dir;
}

test('ППАК230: реальное дерево — pack-completeness чиста', () => {
  const res = checkPackCompleteness(ROOT, null);
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
  assert.ok(res.checkedRequires >= 50, 'require проверено мало: ' + res.checkedRequires);
  assert.ok(res.patterns >= 50, 'паттернов мало: ' + res.patterns);
});

test('ППАК230: main.js и preload.js обязаны быть в build.files реального дерева', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const f of ['main.js', 'preload.js', 'ipc-validate.js', 'strict-num230.js']) {
    assert.equal(coveredByFiles(f, pkg.build.files), true, f + ' не в build.files');
    assert.equal(fs.existsSync(path.join(ROOT, f)), true, f + ' нет на диске');
  }
  // Каждый не-node_modules паттерн существует на диске (мёртвый = FAIL сборки).
  for (const pattern of pkg.build.files) {
    if (pattern.startsWith('!') || pattern.startsWith('node_modules/')) continue;
    const target = pattern.endsWith('/**/*') ? pattern.slice(0, -5) : pattern;
    assert.equal(fs.existsSync(path.join(ROOT, target)), true, 'мёртвый паттерн: ' + pattern);
  }
});

test('ППАК230: фикстура в пути с пробелами/кириллицей проходит', (t) => {
  const dir = makeFixture(t);
  assert.ok(dir.includes(' ') && /[а-яА-Я]/.test(dir), dir);
  const res = checkPackCompleteness(dir, null);
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
});

test('ППАК230: require без build.files ловится (класс 2.2.6 diagnostics.js)', (t) => {
  const dir = makeFixture(t, (_d, pkg) => {
    pkg.build.files = pkg.build.files.filter((f) => f !== 'mod-a.js');
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('mod-a.js') && e.includes('НЕ покрыт')),
    res.errors.join('; '),
  );
});

test('ППАК230: require несуществующего файла ловится', (t) => {
  const dir = makeFixture(t, (d) => {
    fs.appendFileSync(path.join(d, 'main.js'), "require('./ghost-module.js');\n");
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('ghost-module')),
    res.errors.join('; '),
  );
});

test('ППАК230: мёртвый паттерн build.files ловится', (t) => {
  const dir = makeFixture(t, (_d, pkg) => {
    pkg.build.files.push('sentry-init.js');
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('sentry-init.js')),
    res.errors.join('; '),
  );
});

test('ППАК230: дубль модуля корень↔renderer ловится', (t) => {
  const dir = makeFixture(t, (d) => {
    fs.writeFileSync(path.join(d, 'renderer', 'mod-a.js'), 'module.exports = 9;\n');
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('дубль')),
    res.errors.join('; '),
  );
});

test('ППАК230: расхождение зеркала package.json ловится (files и версия)', (t) => {
  const dir = makeFixture(t);
  const mirror = path.join(dir, 'mirror package.json');
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  fs.writeFileSync(mirror, JSON.stringify(pkg));
  const same = checkPackCompleteness(dir, mirror);
  assert.equal(same.ok, true, same.errors.join('; '));
  pkg.build.files.push('extra.js');
  fs.writeFileSync(mirror, JSON.stringify(pkg));
  assert.equal(checkPackCompleteness(dir, mirror).ok, false);
  pkg.build.files.pop();
  pkg.version = '9.9.9';
  fs.writeFileSync(mirror, JSON.stringify(pkg));
  const res = checkPackCompleteness(dir, mirror);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('версия')),
    res.errors.join('; '),
  );
});

test('ППАК230: coveredByFiles — границы паттернов и исключений', () => {
  const patterns = ['main.js', 'renderer/**/*', '!renderer/secret.js', 'assets/**/*'];
  assert.equal(coveredByFiles('main.js', patterns), true);
  assert.equal(coveredByFiles('renderer/view.js', patterns), true);
  assert.equal(coveredByFiles('renderer/deep/nested.js', patterns), true);
  assert.equal(coveredByFiles('assets', patterns), true);
  assert.equal(coveredByFiles('other.js', patterns), false);
  assert.equal(
    coveredByFiles('renderer2/view.js', patterns),
    false,
    'префикс каталога не должен матчить соседний каталог',
  );
  assert.equal(coveredByFiles('main.js.bak', patterns), false);
  assert.equal(coveredByFiles('anything.js', []), false);
});

test('ППАК230: пустой build.files — FAIL, не тихий PASS', (t) => {
  const dir = makeFixture(t, (_d, pkg) => {
    pkg.build.files = [];
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(res.errors.length > 0);
});
