'use strict';
/* П23BT234 (QC 20:39): вкладка сессии печатала прочерк вместо
 * сессионного среднего и мёртвые подписи источника. Сторож:
 * поверхность берёт число и подпись из одного battleLife. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23BT234: среднее время боя — число и подпись из battleLife', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(
    html.includes('bl234.available ? fmtAvgTime(bl234.avgSec)'),
    'число не из battleLife.avgSec',
  );
  assert.ok(
    html.includes('bl234.available || !c.avgBattleTime'),
    'подпись не печатается при доступном источнике',
  );
  assert.ok(
    !html.includes('!S.wgAccuracy.battleLife.available'),
    'старая мёртвая подпись осталась',
  );
});
