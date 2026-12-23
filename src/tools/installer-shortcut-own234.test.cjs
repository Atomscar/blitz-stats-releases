// installer-shortcut-own234.test.cjs — П23SC234 остаток QC 21:59:
// владение ярлыками по цели в откатах и деинсталляторе, не только
// в успешной секции.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function problems(nsi) {
  const out = [];
  const foreign = (nsi.match(/\$Foreign(?:DesktopAll|StartAll) != 1/g) || []).length;
  if (foreign < 6) out.push(`условий чужого ярлыка ${foreign}, нужно >=6 (успех+откаты)`);
  const unOwn = (nsi.match(/!insertmacro UnDeleteOwnShortcut/g) || []).length;
  if (unOwn !== 4) out.push(`UnDeleteOwnShortcut вставок ${unOwn}, нужно 4 поименно`);
  if (!nsi.includes('$$ownLnk')) out.push('по-профильная чистка без проверки цели ownLnk');
  return out;
}

test('П23SC234: откаты и деинсталлятор берегут чужой ярлык по цели', () => {
  const nsi = fs.readFileSync(path.join(__dirname, '..', '..', 'installer.nsi'), 'utf8');
  assert.deepEqual(problems(nsi), [], problems(nsi).join('\n'));
  const seeded = problems(
    nsi.replace('!insertmacro UnDeleteOwnShortcut un_lnk_desktop_all', 'Delete'),
  );
  assert.ok(seeded.length >= 1, 'seeded снятие пробы деинсталлятора краснеет');
});
