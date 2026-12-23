// П23CAL234 (QC 23:39): знаменатель известной части винрейта назван,
// лучший/худший день по отдельности, средний урон не ложный ноль.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const SectionP6 = require('../renderer/section-p6.js');
const SectionP6Ui = require('../renderer/section-p6-ui.js').SectionP6Ui;
const ctx = {
  esc: (v) => String(v),
  fmt: (v) => String(v),
  pct: (v) => (v == null ? '—' : String(v) + '%'),
  plural: (n, a, b, c) => (n === 1 ? a : n < 5 ? b : c),
};
test('П23CAL234 известная часть и края дня недели поименно', () => {
  const cal = SectionP6.calendarModel(
    [
      { date: '2026-12-21', battles: 100, wins: null, winrate: null },
      { date: '2026-12-22', battles: 10, wins: 10 },
    ],
    '2026-12-23',
    84,
  );
  assert.equal(cal.totalBattles, 110);
  assert.equal(cal.winrateKnownBattles, 10, 'знаменатель известной части');
  const html = SectionP6Ui.calendarHtml(ctx, cal);
  assert.ok(html.includes('по 10 известным боям'), 'подпись называет знаменатель');
  const recap = SectionP6.recapModel({
    career: { regularBattles: 10000, wins: 5000, damageDealt: 1 },
  });
  assert.equal(recap.avgDamage, '<1', 'ненулевой суммарный не средний ноль');
  const one = SectionP6.recapModel({
    career: { regularBattles: 1, wins: 1, damageDealt: 50000 },
  });
  assert.equal(one.totalDamage, null, 'один бой не несёт 50000 суммарного');
  assert.equal(one.avgDamage, null);
});
