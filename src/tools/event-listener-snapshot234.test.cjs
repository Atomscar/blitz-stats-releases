// П23EL234 (QC 06:09): у слушателей window/document сторожа класса
// не было. Снимок числа по файлам renderer поименно: рост без
// обновления снимка в том же пакете краснеет поименно.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SNAPSHOT = {
  '3d-effects.js': 4,
  'cmdk-palette232.js': 2,
  'confetti.js': 2,
  'drop-import230.js': 6,
  'index.html': 122,
  'keyboard230-view.js': 2,
  'section-a4-ui.js': 6,
  'section-p6-ui.js': 1,
  'to-top-fire232.js': 6,
  'toast.html': 10,
};

function countListeners(dir) {
  const per = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) Object.assign(per, countListeners(p));
    else if (/\.(js|html)$/.test(e.name)) {
      const n = (
        fs.readFileSync(p, 'utf8').match(/\b(?:window|document)\.addEventListener\s*\(/g) || []
      ).length;
      if (n) per[e.name] = (per[e.name] || 0) + n;
    }
  }
  return per;
}

test('П23EL234 снимок слушателей window/document по файлам поименно', () => {
  assert.deepEqual(countListeners(path.join(__dirname, '..', 'renderer')), SNAPSHOT);
});
