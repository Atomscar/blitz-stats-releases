// Детектор П21DROP (контроль качества 21 Dec 2026 21:59 CET): сценарий
// перетаскивания файлов говорит на языке интерфейса через словарь drop.*
// на три языка; жёсткая русская покупательская строка в блоке drop
// главного окна или плашке тоста — красная.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dropBlockProblems, scanDropBlocks } = require('./i18n-lint.cjs');
const SectionA = require('../section-a.js');

const SRC = path.join(__dirname, '..');

test('блок перетаскивания и плашка тоста без жёстких русских строк', () => {
  assert.deepEqual(scanDropBlocks(SRC), []);
});

test('ключи drop.* на трёх языках, подтверждение импорта по-английски', () => {
  const keys = Object.keys(SectionA.I18N.ru).filter((k) => k.startsWith('drop.'));
  assert.ok(keys.length >= 60, `ключей drop.* мало: ${keys.length}`);
  for (const lang of ['ru', 'en', 'uk']) {
    for (const key of keys) assert.ok(SectionA.I18N[lang][key], `${key} нет в ${lang}`);
  }
  assert.match(SectionA.translate('en', 'drop.licenseConfirm'), /Import the licence/);
  assert.match(SectionA.translate('uk', 'drop.busy'), /Імпорт уже триває/);
  assert.match(SectionA.translate('en', 'drop.droppedSummary'), /Dropped replays/);
});

test('seeded-мутация: жёсткая русская строка в блоке drop красная', () => {
  const problems = dropBlockProblems("updateMsg = 'Импорт уже идёт, подождите.';", 'мутация');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /вне словаря/);
  // Fallback-аргумент trDrop мутацией не считается.
  assert.deepEqual(
    dropBlockProblems("updateMsg = trDrop('drop.busy', 'Импорт уже идёт.');", 'ok'),
    [],
  );
});

test('все ключи drop из разметки есть в словаре', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer/drop-import230.js'), 'utf8');
  const used = [...html.matchAll(/trDrop\(\s*'(drop\.[^']+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 40, `вызовов trDrop мало: ${used.length}`);
  for (const key of new Set(used)) {
    assert.ok(SectionA.I18N.ru[key], `ключ ${key} использован, но в словаре нет`);
  }
});
