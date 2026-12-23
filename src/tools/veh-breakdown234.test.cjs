'use strict';
/* П23BD234 (QC 21:24): предварительное округление разбивки техники
 * обходило краевые гарды pct/fmt. Агрегат отдаёт истинные значения. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23BD234: разбивка техники без предварительного округления', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const fn = html.slice(html.indexOf('function vehBreakdownHtml'));
  const body = fn.slice(0, fn.indexOf('function vehiclesHtml'));
  assert.ok(
    body.includes('winrate: g.battles?(g.wins/g.battles)*100:null'),
    'винрейт округлён до печати',
  );
  assert.ok(
    body.includes('avgDamage: g.dmgBattles?g.damage/g.dmgBattles:null'),
    'средний урон округлён до печати',
  );
  assert.ok(
    !body.includes('Math.round(g.damage/g.dmgBattles)'),
    'старое округление урона осталось',
  );
});
