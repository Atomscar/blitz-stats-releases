// П23KL234 (QC 04:24 CET 24 Dec 2026): остаток ключа меньше суток
// через полночь печатался «Осталось: 0 дн.», диагностика повторяла
// ноль двумя строками. Теперь честные часы на всех поверхностях.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../server-license-core.js');

test('П23KL234: 2 и 23 часа через полночь — expires_tomorrow с часами', () => {
  const fmt = core.formatLicenseRemaining;
  assert.equal(typeof fmt, 'function');
  const now = new Date(2026, 11, 24, 23, 0, 0).getTime();
  for (const hours of [2, 23]) {
    const rem = fmt(now + hours * 3600000, now);
    assert.equal(rem.kind, 'expires_tomorrow', hours + ' ч. через полночь');
    assert.equal(rem.hoursLeft, hours);
    assert.equal(rem.daysLeft, 0, 'числовой контракт дней не меняется');
  }
  const today = fmt(now - 3600000, now - 2 * 3600000);
  assert.equal(today.kind, 'expires_today');
  const active = fmt(now + 60 * 3600000, now);
  assert.equal(active.kind, 'active');
  assert.equal(active.daysLeft, 2, '2,5 суток — 2 дня, без обещания лишнего');
});

test('П23KL234: все три поверхности называют завтра и часы', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  for (const rel of ['renderer/diag-license230.js', 'main.js', 'renderer/index.html']) {
    const text = read(rel);
    assert.ok(text.includes('expires_tomorrow'), rel + ': ветка завтра');
    assert.ok(
      text.includes('Истекает завтра') || text.includes('истекает завтра'),
      rel + ': подпись',
    );
  }
  const diag = read('diag-sections230.js');
  assert.ok(diag.includes("remKind234 === 'expires_tomorrow'"), 'диагностика: часы вместо нуля');
  assert.ok(
    diag.includes('days > 0 && days <= 3660'),
    'диагностика: ноль не повторяется второй строкой',
  );
});
