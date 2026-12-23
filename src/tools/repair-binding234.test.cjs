'use strict';
/* П23RB234 (QC 18:49): чужой ремонтный архив и недостающая запись
 * краснеют поименно, свой архив зелёный. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { repairBindingProblems } = require('./repair-binding234.cjs');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const manifest = {
  files: {
    'resources/app.asar': { size: 3, sha256: sha('asar') },
    'Blitz Stats.exe': { size: 3, sha256: sha('exe') },
    'icon.ico': { size: 3, sha256: sha('ico') },
  },
};

test('П23RB234: привязка ремонтного архива к манифесту', () => {
  const own = new Map([
    ['Blitz Stats.exe', sha('exe')],
    ['icon.ico', sha('ico')],
  ]);
  assert.deepEqual(repairBindingProblems(own, manifest), []);
  const foreign = new Map([
    ['Blitz Stats.exe', sha('чужой')],
    ['icon.ico', sha('ico')],
  ]);
  assert.ok(repairBindingProblems(foreign, manifest).some((p) => p.includes('Blitz Stats.exe')));
  const missing = new Map([['Blitz Stats.exe', sha('exe')]]);
  assert.ok(repairBindingProblems(missing, manifest).some((p) => p.includes('icon.ico')));
});
