// Blitz Stats — ключ/ник в русской раскладке и омоглифы (2.2.8, П4б).
// Запуск: node --test tools/key-layout.test.cjs
// Только фейковые тестовые строки, реальных ключей здесь нет.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const KL = requireHere('../key-layout.js');

// Фейковый валидный ключ из алфавита формата.
const first12 = 'ABCDEFGHJKMN';
const valid = first12 + KL.keyChecksum(first12);
const en = 'QWERTYUIOP[]ASDFGHJKL;ZXCVBNM,.';
const ru = 'ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЯЧСМИТЬБЮ';
const toRu = (s) =>
  s
    .split('')
    .map((c) => {
      const i = en.indexOf(c);
      return i >= 0 ? ru[i] : c;
    })
    .join('');

test('валидный латинский ключ — без изменений и без подсказки', () => {
  const v = KL.validateLicenseKey(valid);
  assert.equal(v.ok, true);
  assert.equal(v.layoutFixed, false);
  assert.equal(v.message, '');
  const lower = KL.validateLicenseKey(valid.toLowerCase().replace(/(.{4})/g, '$1 '));
  assert.equal(lower.ok, true);
  assert.equal(lower.layoutFixed, false);
});

test('ключ в русской раскладке принимается с подсказкой', () => {
  const v = KL.validateLicenseKey(toRu(valid));
  assert.equal(v.ok, true, 'перекодировка прошла checksum');
  assert.equal(v.layoutFixed, true);
  assert.match(v.message, /русской раскладке/);
  assert.equal(v.key, KL.validateLicenseKey(valid).key, 'тот же ключ');
});

test('ключ с кириллическими омоглифами принимается с подсказкой', () => {
  const homo = valid
    .replace(/A/g, 'А')
    .replace(/B/g, 'В')
    .replace(/C/g, 'С')
    .replace(/E/g, 'Е')
    .replace(/H/g, 'Н')
    .replace(/K/g, 'К')
    .replace(/M/g, 'М');
  const v = KL.validateLicenseKey(homo);
  assert.equal(v.ok, true);
  assert.equal(v.layoutFixed, true);
  // DH1529D16-ZET06: омоглифы — «похожие символы», не «русская раскладка»
  // (раскладка — только сплошной набор не теми клавишами).
  assert.match(v.message, /похожие символы/);
  assert.doesNotMatch(v.message, /раскладке/);
});

test('мусор с кириллицей — отказ с подсказкой, не голое «Ключ неверный»', () => {
  const v = KL.validateLicenseKey('ФИСВУАПРОЛЬТЗПОА');
  assert.equal(v.ok, false);
  assert.match(v.message, /русская раскладка/);
  const latin = KL.validateLicenseKey('AAAA-BBBB-CCCC-DDDD');
  assert.equal(latin.ok, false);
  assert.doesNotMatch(latin.message, /раскладк/);
});

test('ключ WG API: раскладка исправляется, мусор отклоняется с подсказкой', () => {
  const fakeHex = '0123456789abcdef0123456789abcdef'; // nosemgrep: blitz-no-hardcoded-wg-key -- фиктивный тестовый hex
  const typedRu = toRu(fakeHex.toUpperCase()).toLowerCase();
  const fixed = KL.fixApiKey(typedRu);
  assert.equal(fixed.rejected, false);
  assert.equal(fixed.layoutFixed, true);
  assert.equal(fixed.value.toLowerCase(), fakeHex);
  assert.match(fixed.message, /русской раскладке/);

  const garbage = KL.fixApiKey('привет-привет');
  assert.equal(garbage.rejected, true);
  assert.match(garbage.message, /русская раскладка/);

  const plain = KL.fixApiKey(fakeHex);
  assert.deepEqual(plain, { value: fakeHex, layoutFixed: false, rejected: false, message: '' });
});

test('ник: раскладка исправляется только в валидный ник, кириллица не ломается', () => {
  const typedRu = toRu('Player_1');
  const fixed = KL.fixNickname(typedRu);
  assert.equal(fixed.layoutFixed, true);
  assert.equal(fixed.value, 'Player_1');
  assert.match(fixed.message, /русской раскладке/);

  // Омоглифы в нике.
  const homo = KL.fixNickname('Plаyer'); // кириллическая «а»
  assert.equal(homo.layoutFixed, true);
  assert.equal(homo.value, 'Player');

  // Настоящий кириллический ввод без валидного варианта — как есть.
  const cyr = KL.fixNickname('Танк-2077');
  assert.equal(cyr.layoutFixed, false);
  assert.equal(cyr.value, 'Танк-2077');

  const plain = KL.fixNickname('Player_1');
  assert.deepEqual(plain, { value: 'Player_1', layoutFixed: false, message: '' });
});

test('ПРЕЗ-230: сплошная кириллица ключа — раскладка, смешанная — отказ', () => {
  assert.equal(KL.fixApiKey('а'.repeat(32)).value, 'f'.repeat(32));
  assert.equal(KL.fixApiKey('a' + 'в'.repeat(31)).value, 'a' + 'd'.repeat(31));
  assert.equal(KL.fixApiKey('a'.repeat(16) + 'в'.repeat(16)).rejected, true);
  // IV16-230: порог кириллицы — от букв, цифры нейтральны: 3/3 букв — раскладка.
  assert.equal(KL.fixApiKey('авс' + '1'.repeat(29)).value, 'fdc' + '1'.repeat(29));
});
