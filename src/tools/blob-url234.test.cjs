'use strict';
/* П23BU234 (QC 19:24): класс объектных адресов Blob сторожем не
 * закреплён — следующее создание без отзыва пройдёт зелёным и будет
 * держать Blob в памяти до закрытия страницы. Сторож: список мест
 * создания заморожен поименно по файлам и числу вызовов, каждый файл
 * с созданием несёт отзыв revokeObjectURL в том же файле. Проверка
 * возможности (global.URL?.createObjectURL без вызова) созданием не
 * считается. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const EXE_SITES = { 'renderer/confetti.js': 1 };
const WEB_SITES = { 'web-blitz.js': 2, 'web-features.js': 2 };
const SKIP_DIRS = new Set(['node_modules', 'dist', '.tools', '.git']);

function scan(root) {
  const sites = {};
  const revokes = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name));
        continue;
      }
      if (
        !/\.(js|mjs|cjs|html)$/.test(e.name) /* П23BU234 остаток QC 22:24 */ ||
        e.name.includes('.min.') ||
        e.name.includes('.test.')
      )
        continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      const text = fs.readFileSync(full, 'utf8');
      // П23BU234 остаток: скобочная форма и алиас тоже создания.
      const created =
        (text.match(/createObjectURL\s*\(/g) || []).length +
        (text.match(/\[\s*['"]createObjectURL['"]\s*\]\s*\(/g) || []).length +
        (text.match(/=\s*(?:window\.|globalThis\.)?URL\.createObjectURL\b(?!\s*\()/g) || []).length;
      if (created) sites[rel] = created;
      revokes[rel] = (text.match(/revokeObjectURL\s*\(/g) || []).length;
    }
  };
  walk(root);
  return { sites, revokes };
}

function check(found, expected, label) {
  assert.deepEqual(
    found.sites,
    expected,
    label + ': места создания Blob-адресов разошлись с замороженным списком поименно',
  );
  for (const file of Object.keys(expected))
    assert.ok(
      found.revokes[file] >= expected[file],
      label + ': отзывов меньше созданий поименно: ' + file,
    );
}

test('П23BU234: места создания Blob-адресов заморожены, отзыв в том же файле', () => {
  const root = path.join(__dirname, '..');
  check(scan(root), EXE_SITES, 'приложение');
  // Seeded: новое создание без отзыва и снятый отзыв краснеют.
  assert.throws(
    () =>
      check(
        { sites: { 'renderer/confetti.js': 1, 'renderer/new-export.js': 1 }, revokes: {} },
        EXE_SITES,
        'seeded',
      ),
    /разошлись с замороженным списком/,
  );
  assert.throws(
    () => check({ sites: EXE_SITES, revokes: { 'renderer/confetti.js': 0 } }, EXE_SITES, 'seeded'),
    /отзывов меньше созданий/,
  );
});

test('П23BU234: места создания Blob-адресов сайта заморожены поименно', (t) => {
  const candidates = [
    path.join(__dirname, '..', '..', '..', 'blitz-stats-web'),
    path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-web'),
  ];
  const web = candidates.find((c) => fs.existsSync(path.join(c, 'web-blitz.js')));
  if (!web) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  check(scan(web), WEB_SITES, 'сайт');
});
