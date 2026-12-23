// signature-sites234.test.cjs — П23SG234 (QC 22:34): шесть мест вызова
// проверки подписи канала закреплены поименно, снятие любого краснеет.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SITES = [
  'const sigCheck = await verifyChannelSignature();',
  'const sigCheckEI = await verifyChannelSignature();',
  'const sigCheckEI2 = await verifyChannelSignature();',
  'const portableSig = isPortable() ? await verifyChannelSignature() : null;',
  'const downloadedSig = updateDownloaded ? await verifyChannelSignature() : null;',
];

function problems(main) {
  const out = [];
  for (const site of SITES) {
    const need = site.startsWith('const sigCheck =') ? 2 : 1;
    const got = main.split(site).length - 1;
    if (got !== need) out.push(`место проверки подписи поименно: ${site} — ${got} из ${need}`);
  }
  return out;
}

test('П23SG234: все шесть мест проверки подписи на месте', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.deepEqual(problems(main), [], problems(main).join('\n'));
  for (const site of SITES) {
    assert.ok(problems(main.replace(site, 'const removed = null;')).length >= 1, site);
  }
});
