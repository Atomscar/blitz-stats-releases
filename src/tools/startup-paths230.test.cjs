'use strict';
// 2.3.0 BX10: прямые тесты startup-paths230.js (нормализация путей
// asar-ordering и glob-матчинг build.files, выделено из startup230.js).
// Известные значения; запуск: node --test tools/startup-paths230.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../startup-paths230.js');

test('normalizeRelPath: ./, backslash и хвостовой / нормализуются', () => {
  assert.equal(P.normalizeRelPath('./renderer/index.html'), 'renderer/index.html');
  assert.equal(P.normalizeRelPath('renderer\\index.html'), 'renderer/index.html');
  assert.equal(P.normalizeRelPath('renderer/'), 'renderer');
  assert.equal(P.normalizeRelPath('main.js'), 'main.js');
});

test('normalizeRelPath: мусор — null, не строка-путь', () => {
  assert.equal(P.normalizeRelPath('  '), null);
  assert.equal(P.normalizeRelPath(''), null);
  assert.equal(P.normalizeRelPath(42), null);
  assert.equal(P.normalizeRelPath(null), null);
  assert.equal(P.normalizeRelPath('a/./b.js'), null);
  assert.equal(P.normalizeRelPath('a\u0000b.js'), null);
});

test('hasWindowsBadSegment: зарезервированные имена и хвостовые точки', () => {
  assert.equal(P.hasWindowsBadSegment('CON.js'), true);
  assert.equal(P.hasWindowsBadSegment('dir/NUL'), true);
  assert.equal(P.hasWindowsBadSegment('dir./x.js'), true);
  assert.equal(P.hasWindowsBadSegment('renderer/index.html'), false);
  assert.equal(P.hasWindowsBadSegment('console.js'), false);
  // QC 22 Dec 2026 14:30 CET: управляющие символы 0-31 отклоняет сам
  // валидатор сегмента, поименно каждый код; пробел внутри имени и
  // обычный символ после диапазона — не управляющие.
  for (let code = 0; code <= 31; code++) {
    assert.equal(
      P.hasWindowsBadSegment(`dir/a${String.fromCharCode(code)}b.js`),
      true,
      `управляющий код ${code} не отклонён`,
    );
  }
  assert.equal(P.hasWindowsBadSegment('my dir/index.html'), false);
  assert.equal(P.hasWindowsBadSegment('dir/!x.js'), false);
});

test('isUnsafeRelPath: абсолютные, диск и .. небезопасны', () => {
  assert.equal(P.isUnsafeRelPath('../x.js'), true);
  assert.equal(P.isUnsafeRelPath('a/../x.js'), true);
  assert.equal(P.isUnsafeRelPath('/x.js'), true);
  assert.equal(P.isUnsafeRelPath('C:/x.js'), true);
  assert.equal(P.isUnsafeRelPath('renderer/index.html'), false);
});

test('coveredByBuildFiles: точное имя, ** и * не пересекает /', () => {
  assert.equal(P.coveredByBuildFiles('main.js', ['main.js']), true);
  assert.equal(P.coveredByBuildFiles('main.js', ['other.js']), false);
  assert.equal(P.coveredByBuildFiles('renderer/sub/x.js', ['renderer/**']), true);
  assert.equal(P.coveredByBuildFiles('renderer/sub/x.js', ['renderer/*.js']), false);
  assert.equal(P.coveredByBuildFiles('renderer/x.js', ['renderer/*.js']), true);
  assert.equal(P.coveredByBuildFiles('renderer', ['renderer/**']), true);
});

test('coveredByBuildFiles: отрицание, альтернативы, ? и классы', () => {
  assert.equal(P.coveredByBuildFiles('renderer/x.js', ['renderer/**', '!renderer/x.js']), false);
  assert.equal(P.coveredByBuildFiles('a.css', ['*.{js,css}']), true);
  assert.equal(P.coveredByBuildFiles('a.html', ['*.{js,css}']), false);
  assert.equal(P.coveredByBuildFiles('ab.js', ['a?.js']), true);
  assert.equal(P.coveredByBuildFiles('a/b.js', ['a[!x]b.js']), false);
});

test('coveredByBuildFiles: небезопасный путь и битый вход — false, не throw', () => {
  assert.equal(P.coveredByBuildFiles('../x.js', ['**']), false);
  assert.equal(P.coveredByBuildFiles('/x.js', ['**']), false);
  assert.equal(P.coveredByBuildFiles('a.js', null), false);
  assert.equal(P.coveredByBuildFiles('a.js', []), false);
  assert.equal(P.coveredByBuildFiles('a.js', ['[z-a].js']), false);
  assert.equal(P.coveredByBuildFiles(null, ['**']), false);
});

test('startup230 реэкспортирует coveredByBuildFiles из startup-paths230', () => {
  const S = require('../startup230.js');
  assert.equal(S.coveredByBuildFiles, P.coveredByBuildFiles);
});
