// П23KL234 (QC 04:24 CET 24 Dec 2026): остаток ключа меньше суток
// через полночь печатался «Осталось: 0 дн.», диагностика повторяла
// ноль двумя строками. Теперь честные часы на всех поверхностях.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../server-license-core.js');
const diag = require('../diag-sections230.js');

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
  const diagText = read('diag-sections230.js');
  assert.ok(
    diagText.includes("remKind234 === 'expires_tomorrow'"),
    'диагностика: часы вместо нуля',
  );
  // 0 полных часов на вкладке/полосе/активации — «меньше часа», не «около 0 ч.».
  for (const rel of ['renderer/diag-license230.js', 'main.js', 'renderer/index.html']) {
    assert.ok(read(rel).includes('hoursLeft > 0') || read(rel).includes('hoursLeft>0'), rel);
    assert.ok(read(rel).includes('меньше часа'), rel + ': меньше часа');
  }
});

test('П23KL234: диагностика исполнением — одна строка срока, без нуля и «не доказан»', () => {
  const cases = [
    // [сейчас, остаток часов, ожидаемый фрагмент]
    [new Date(2026, 11, 24, 23, 45, 0).getTime(), 0.5, 'истекает завтра, осталось меньше часа'],
    [new Date(2026, 11, 24, 23, 0, 0).getTime(), 2, 'истекает завтра, осталось около 2 ч.'],
    [new Date(2026, 11, 24, 23, 0, 0).getTime(), 23, 'истекает завтра, осталось около 23 ч.'],
    [new Date(2026, 11, 24, 10, 0, 0).getTime(), 2, 'истекает сегодня, осталось около 2 ч.'],
  ];
  for (const [now, hours, fragment] of cases) {
    const rem = core.formatLicenseRemaining(now + hours * 3600000, now);
    assert.equal(rem.daysLeft, 0);
    const out = diag.licenceSection({
      activated: true,
      keyDaysLeft: rem.daysLeft,
      keyExpired: false,
      licenseRemaining: rem,
      hwidBound: true,
      resetsLeft: 2,
    });
    assert.ok(out.detail.includes(fragment), hours + ' ч.: ' + out.detail);
    assert.ok(!out.detail.includes('0 дн.'), hours + ' ч.: нет нуля дней: ' + out.detail);
    assert.ok(!out.detail.includes('около 0 ч.'), hours + ' ч.: нет нуля часов');
    assert.ok(
      !out.detail.includes('Срок ключа: не доказан'),
      hours + ' ч.: вторая строка не противоречит: ' + out.detail,
    );
    assert.equal(
      out.detail.split('Срок ключа:').length - 1,
      1,
      hours + ' ч.: ровно одна строка срока: ' + out.detail,
    );
  }
  // Ровно сутки через полночь — уже честный 1 день, не часы.
  const now = new Date(2026, 11, 24, 23, 0, 0).getTime();
  const day = core.formatLicenseRemaining(now + 24 * 3600000, now);
  assert.equal(day.kind, 'active');
  assert.equal(day.daysLeft, 1);
  // Дублирование нуля триала в диагностике тоже закрыто исполнением.
  const trial = diag.licenceSection({ trialDaysLeft: 0 });
  assert.equal(trial.detail.split('осталось 0 дн.').length - 1, 1, trial.detail);
});
