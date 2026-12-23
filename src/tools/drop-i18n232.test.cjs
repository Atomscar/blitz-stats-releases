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

test('ник предпросмотра импорта капится по кодовым точкам: 63 буквы, эмодзи, хвост', () => {
  // Контроль качества 22 Dec 2026 14:01 CET: повторный срез строки до 64
  // единиц UTF-16 рвал суррогатную пару эмодзи на границе капа.
  const html = fs.readFileSync(path.join(SRC, 'renderer/drop-import230.js'), 'utf8');
  assert.ok(
    !/cleanDropNameUL\([^)]*\)\.slice\(/.test(html),
    'повторная обрезка cleanDropNameUL по UTF-16 вернулась',
  );
  assert.match(html, /Array\.from\(cleanDropNameUL\(accImport\.nickname\)\)\s*\.slice\(0, 64\)/);
  const probe = `${'a'.repeat(63)}😀хвост`;
  const capped = Array.from(probe).slice(0, 64).join('');
  assert.equal([...capped].length, 64);
  assert.ok(capped.endsWith('😀'), 'эмодзи на границе капа целый');
  assert.ok(!/[\uD800-\uDBFF]$/.test(capped), 'одинокая старшая суррогатная половина');
  // Seeded: старый срез по UTF-16 на той же пробе красный поименно.
  assert.ok(/[\uD800-\uDBFF]$/.test(probe.slice(0, 64)));
});

test('П23PL234 итог импорта склоняется: шаблон {n} {word}, жёсткой формы нет', () => {
  const dict = fs.readFileSync(path.join(SRC, 'section-a-i18n2-230.js'), 'utf8');
  const hits = dict.match(/"drop\.importedBattles": "[^"]*"/g) || [];
  assert.equal(hits.length, 3, 'три языка итога импорта поименно');
  for (const h of hits) {
    assert.ok(h.includes('{n} {word}'), 'шаблон без склоняемой формы: ' + h);
    assert.ok(!/\{n\} (боёв|боїв|battles)/.test(h), 'жёсткая форма вернулась: ' + h);
  }
  const celeb = fs.readFileSync(path.join(SRC, 'section-a-i18n230.js'), 'utf8');
  assert.ok(!celeb.includes('more celebrations'), 'celeb.more en жёсткая форма');
  // Формы для 1/2/5/21/111 по канону склонения проекта.
  const pick = (n, f) => {
    const m = Math.abs(Math.trunc(n)) % 100;
    const d = m % 10;
    return f[m > 10 && m < 20 ? 2 : d > 1 && d < 5 ? 1 : d === 1 ? 0 : 2];
  };
  const cases = [
    [
      ['бой', 'боя', 'боёв'],
      ['бой', 'боя', 'боёв', 'бой', 'боёв'],
    ],
    [
      ['бій', 'бої', 'боїв'],
      ['бій', 'бої', 'боїв', 'бій', 'боїв'],
    ],
    [
      ['battle', 'battles', 'battles'],
      ['battle', 'battles', 'battles', 'battle', 'battles'],
    ],
  ];
  for (const [forms, want] of cases)
    assert.deepEqual(
      [1, 2, 5, 21, 111].map((n) => pick(n, forms)),
      want,
    );
});
