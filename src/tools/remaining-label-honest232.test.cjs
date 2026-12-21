// remaining-label-honest232.test.cjs — 2.3.2: подпись остатка срока
// (пробный период, лицензия, офлайн-льгота) не обещает больше
// фактического остатка. Находка контроля качества 21 Dec 2026 22:15 CET:
// остаток 2,5 дня печатался «3 дня», 0,001 дня — «1 час».
// Запуск: node --test tools/remaining-label-honest232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const { formatDaysLeft } = require('../trial-state-machine-core.js');
const { graceRemainingText, GRACE_MS } = require('../license-fallback230.js');
const { formatLicenseRemaining } = require('../server-license-core.js');
const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);

test('232 триал: 2,5 дня — «2 дня», не «3 дня»', () => {
  assert.equal(formatDaysLeft(2.5), '2 дня');
  assert.equal(formatDaysLeft(1.9), '1 день');
  assert.equal(formatDaysLeft(3), '3 дня');
});

test('232 триал: 0,001 дня — «меньше часа», не «1 час»', () => {
  assert.equal(formatDaysLeft(0.001), 'меньше часа');
  assert.equal(formatDaysLeft(0.04), 'меньше часа'); // 57,6 мин
  assert.equal(formatDaysLeft(0.5), '12 часов');
  assert.equal(formatDaysLeft(0.99), '23 часа');
  assert.equal(formatDaysLeft(0), '0 дней');
});

test('232 лицензия: подпись «Осталось X дн.» округляется вниз', () => {
  assert.equal(formatLicenseRemaining(NOW + 2.5 * DAY, NOW).daysLeft, 2);
  assert.equal(formatLicenseRemaining(NOW + 30 * DAY, NOW).daysLeft, 30);
  assert.equal(formatLicenseRemaining(NOW + 1.5 * DAY, NOW).daysLeft, 1);
});

test('232 офлайн-льгота: остаток не обещается сверх фактического', () => {
  const anchor = NOW - GRACE_MS + 2.5 * DAY;
  assert.match(graceRemainingText(anchor, NOW), /примерно 2 дн\./);
  const anchorMin = NOW - GRACE_MS + 0.001 * DAY;
  assert.match(graceRemainingText(anchorMin, NOW), /меньше часа/);
  const anchorHours = NOW - GRACE_MS + 5.9 * 3600000;
  assert.match(graceRemainingText(anchorHours, NOW), /примерно 5 ч\./);
});

test('232 потребители подписи принимают «меньше часа»', () => {
  for (const f of ['renderer/diag-license230.js', 'diag-sections230.js', 'diagnostics-core6.js']) {
    const s = fs.readFileSync(path.join(SRC, f), 'utf8');
    assert.ok(s.includes('меньше часа'), f);
  }
});
