// dict-dup-keys234.test.cjs — П23DK234 (QC 21:54): дубль ключа словаря
// в одном языке молча перезаписывает значение; сторож считает
// вхождения ключей в исходниках словарных файлов: ровно 3 на ключ
// (ru/en/uk), иначе красный поименно.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILES = ['section-a-i18n230.js', 'section-a-i18n2-230.js', 'section-a-i18n3-230.js'];

function dupProblems(sources) {
  const counts = new Map();
  for (const src of sources) {
    for (const m of src.matchAll(/'([a-zA-Z][\w.]+)':/g)) {
      counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    }
  }
  const problems = [];
  for (const [key, n] of counts) {
    if (n !== 3) problems.push(`ключ словаря ${key}: вхождений ${n}, нужно ровно 3 (ru/en/uk)`);
  }
  return { problems, keys: counts.size };
}

test('П23DK234: каждый ключ словаря ровно по одному на язык', () => {
  const root = path.join(__dirname, '..');
  const sources = FILES.map((f) => fs.readFileSync(path.join(root, f), 'utf8'));
  const { problems, keys } = dupProblems(sources);
  assert.ok(keys >= 200, `словарных ключей найдено ${keys}, сторож не пустой`);
  assert.deepEqual(problems, [], problems.join('\n'));
  const seeded = dupProblems([...sources, "Object.assign(I18N.ru, { 'tab.main': 'Дубль' });"]);
  assert.ok(
    seeded.problems.some((p) => p.includes('tab.main')),
    'seeded дубль tab.main краснеет поименно',
  );
});
