'use strict';
/* П23AI234 (QC 19:49): точный кэш советов ИИ без ручки очистки жил
 * 6 часов после смены аккаунта. Сторож: clear гасит все виды,
 * diagAccountChanged вызывает очистку поименно. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Coach = require('../renderer/coach229.js');

test('П23AI234: clear гасит точный кэш советов всех видов', () => {
  const exact = Coach.createAiExact({
    sha256Hex: (s) => crypto.createHash('sha256').update(s).digest('hex'),
    now: Date.now,
  });
  for (const kind of ['battle', 'session', 'account', 'tank']) {
    const first = exact.lookup(kind, 'p', 'm', 'запрос ' + kind, false);
    exact.store(first.key, 'текст прежнего аккаунта ' + kind, 'p');
    assert.equal(
      exact.lookup(kind, 'p', 'm', 'запрос ' + kind, false).text,
      'текст прежнего аккаунта ' + kind,
    );
  }
  exact.clear();
  for (const kind of ['battle', 'session', 'account', 'tank'])
    assert.equal(
      exact.lookup(kind, 'p', 'm', 'запрос ' + kind, false).text,
      null,
      'после очистки тот же запрос не попадает поименно: ' + kind,
    );
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const fn = main.slice(main.indexOf('function diagAccountChanged()'));
  assert.ok(
    fn.slice(0, 600).includes('aiExact.clear()'),
    'diagAccountChanged не гасит кэш советов поименно',
  );
});
