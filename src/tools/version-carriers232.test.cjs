// Детектор дрейфа носителей версии (контроль качества 21 Dec 2026 18:17 CET):
// все носители версии дерева обязаны совпадать поименно, а не только корневой пакет.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));

function carriers(root, src) {
  const lock = json(path.join(src, 'package-lock.json'));
  const changelog = json(path.join(src, 'changelog.json'));
  const first = Array.isArray(changelog) ? changelog[0] : changelog.entries?.[0];
  return {
    'root package.json': json(path.join(root, 'package.json')).version,
    'src package.json': json(path.join(src, 'package.json')).version,
    'package-lock version': lock.version,
    'package-lock packages[""]': lock.packages?.['']?.version,
    'version.json': json(path.join(root, 'version.json')).version,
    'offline manifest': json(path.join(src, 'assets/offline/manifest.json')).version,
    'changelog first entry': first?.version,
  };
}

function check(root, src, readme) {
  const c = carriers(root, src);
  const want = c['src package.json'];
  for (const [name, v] of Object.entries(c)) assert.equal(v, want, `${name}=${v} != ${want}`);
  assert.ok(
    readme.startsWith(`# Blitz Stats ${want} `),
    'README заголовок не совпадает с версией дерева',
  );
  assert.ok(
    !readme.includes('канал обновлений для пользователей пока\nна 2.2.9'),
    'README врёт про канал 2.2.9',
  );
  return want;
}

test('все носители версии синхронны поименно', () => {
  check(ROOT, SRC, read(path.join(ROOT, 'README.md')));
});

test('seeded-мутация: дрейф одного носителя красная', () => {
  const readme = read(path.join(ROOT, 'README.md')).replace(
    /^# Blitz Stats \S+/,
    '# Blitz Stats 2.3.0',
  );
  assert.throws(() => check(ROOT, SRC, readme), /README заголовок/);
});
