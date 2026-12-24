// П23RV234 (QC 04:04 CET 24 Dec 2026): запись revoked.json с
// пробелами по краям молча не отзывала ключ; валидатора формы не
// было. Мутации QC исполнением: пробелы и перевод строки отзывают,
// дубль поля краснеет, честный пустой список зелёный.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeRevokedList, validateRevokedText } = require('../revoked-list234.js');

test('П23RV234: пробелы по краям не спасают отозванный ключ', () => {
  const keyId = '0123456789abcdef';
  for (const entry of [keyId, ' ' + keyId + ' ', keyId + '\n', '\t' + keyId.toUpperCase()]) {
    const { listed, dropped } = normalizeRevokedList([entry]);
    assert.ok(listed.has(keyId), 'запись с пробелами обязана отзывать: ' + JSON.stringify(entry));
    assert.equal(dropped.length, 0);
  }
  const bad = normalizeRevokedList([42, '', 'не ключ!', null]);
  assert.equal(bad.listed.size, 0);
  assert.equal(bad.dropped.length, 4, 'записи не той формы отбрасываются поименно');
  assert.equal(normalizeRevokedList('не массив').valid, false);
});

test('П23RV234: валидатор формы revoked.json поименно', () => {
  assert.deepEqual(validateRevokedText('{"revokedKeys":[]}'), []);
  assert.deepEqual(validateRevokedText('{"revokedKeys":["0123456789abcdef"]}'), []);
  assert.ok(
    validateRevokedText('{"revokedKeys":[],"revokedKeys":["0123456789abcdef"]}').some((p) =>
      p.includes('продублировано'),
    ),
    'дубль поля краснеет',
  );
  assert.ok(
    validateRevokedText('{"revokedKeys":[" 0123456789abcdef "]}').some((p) =>
      p.includes('пробелами'),
    ),
    'пробелы по краям краснеют в валидаторе',
  );
  assert.ok(validateRevokedText('[]').length > 0);
  assert.ok(validateRevokedText('{}').length > 0);
  assert.ok(validateRevokedText('{"revokedKeys":[42]}').length > 0);
  // Проводка: клиент обрезает, верификатор валидирует, инструкция
  // генерации ключа называет проверку формы.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(main.includes("require('./revoked-list234.js').normalizeRevokedList(d.revokedKeys)"));
  const verifier = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  assert.ok(verifier.includes("'--revoked'") && verifier.includes('validateRevokedText'));
  const gen = fs.readFileSync(path.join(__dirname, 'generate-key.js'), 'utf8');
  assert.ok(gen.includes('--revoked revoked.json'), 'инструкция называет проверку формы');
  const pkgTexts = ['..', '../..'].map((rel) => {
    try {
      return fs.readFileSync(path.join(__dirname, rel, 'package.json'), 'utf8');
    } catch {
      return '';
    }
  });
  assert.ok(
    pkgTexts.some((t) => t.includes('"revoked-list234.js"')),
    'новый модуль в build.files (урок 2.2.6)',
  );
});
