'use strict';
/* П23TR234 (QC 17:24): паритет словарей не закреплял связь «ключ в
 * коде трея — запись в словаре»: опечатка в новом пункте трея уехала
 * бы покупателю сырой строкой «tray.…». Сторож собирает буквальные
 * ключи tray./jump. из кода главного процесса и требует запись в
 * каждом словаре поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const { I18N } = require(path.join(ROOT, 'section-a-i18n230.js'));

function collectKeys(texts) {
  const keys = new Set();
  for (const text of texts)
    for (const m of text.matchAll(/['"]((?:tray|jump)\.[A-Za-z0-9_]+)['"]/g)) keys.add(m[1]);
  return [...keys].sort();
}

function check(keys, dicts) {
  assert.ok(keys.length >= 30, 'ключей трея подозрительно мало: ' + keys.length);
  for (const lang of ['ru', 'en', 'uk'])
    for (const key of keys)
      assert.ok(
        typeof dicts[lang][key] === 'string' && dicts[lang][key].trim(),
        'ключ трея без записи в словаре ' + lang + ': ' + key,
      );
}

test('П23TR234: каждый ключ трея из кода есть в словарях ru/en/uk', () => {
  const files = fs
    .readdirSync(ROOT)
    .filter((f) => f.endsWith('.js') && !f.endsWith('.test.cjs') && f !== 'section-a-i18n230.js');
  const texts = files.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const keys = collectKeys(texts);
  check(keys, I18N);
  // Seeded: подменённый ключ краснит поименно.
  assert.throws(() => check([...keys, 'tray.nonexistent234'], I18N), /tray\.nonexistent234/);
});
