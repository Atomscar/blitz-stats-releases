'use strict';
// П23EC232: сущность/escape выше максимума Unicode не роняет декодер.
// Шестнадцатеричная форма даёт тот же исход, что десятичная (виджет),
// инструменты дают знак замены поименно, а не ошибку диапазона.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../widget-reliability.js');
const { decodeYamlKey } = require('./yaml-key230.cjs');

const SRC = path.join(__dirname, '..');
const FILES = [
  'widget-reliability.js',
  'tools/sign-latest-yml.js',
  'tools/verify-release-channel.js',
  'tools/yaml-key230.cjs',
  'tools/pack-spec-mask.js',
];
function unbounded(text) {
  const bad = [];
  for (const line of String(text).split('\n')) {
    if (/fromCodePoint\(parseInt\(/.test(line) && !/0x10ffff/.test(line)) bad.push(line.trim());
  }
  return bad;
}

test('П23EC232 виджет: hex-сущность выше максимума = десятичная, счётчик цел', () => {
  for (const reason of ['x&#x110000;y', 'x&#xFFFFFF;y', 'x&#1114112;y']) {
    const s = R.noteClickEvent(R.emptyClickStats(), { kind: 'lost', buttonId: '', reason });
    assert.equal(s.lost, 1, reason);
    assert.ok(s.lastReason.includes('\u{10ffff}'), reason + ' -> ' + JSON.stringify(s.lastReason));
  }
  const eq = R.noteClickEvent(R.emptyClickStats(), { kind: 'lost', reason: 'a&#x3d;b' });
  assert.ok(eq.lastReason.includes('a=b'));
});

test('П23EC232 yaml-ключ: escape выше максимума — знак замены, не ошибка', () => {
  assert.equal(decodeYamlKey('"vers\\U00110000ion"'), 'vers\uFFFDion');
  assert.equal(decodeYamlKey('"vers\\U00000069on"'), 'version');
});

test('П23EC232 полный проход: неограниченных fromCodePoint(parseInt нет', () => {
  for (const f of FILES) {
    const p = path.join(SRC, f);
    if (!fs.existsSync(p)) continue;
    assert.deepEqual(unbounded(fs.readFileSync(p, 'utf8')), [], f);
  }
  // seeded: снятие границы краснеет поименно
  assert.equal(unbounded('String.fromCodePoint(' + 'parseInt(h, 16))').length, 1);
  assert.equal(unbounded('String.fromCodePoint(Math.min(0x10ffff, parseInt(h, 16)))').length, 0);
});
