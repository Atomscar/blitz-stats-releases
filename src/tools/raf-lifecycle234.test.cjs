'use strict';
/* П23RF234 (QC 18:39): стража циклов requestAnimationFrame не было —
 * новый цикл без ручки/отмены прошёл бы гейты зелёным. Сторож: все
 * места rAF поименно белым списком по файлам и числу вызовов; файл с
 * самоперепланированием обязан нести cancelAnimationFrame, одноразовые
 * места поименно в исключениях. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
// файл: [вызовов rAF, есть cancelAnimationFrame]
const WHITELIST = {
  'main.js': [4, false], // одноразовые кадры слияния/скриншота, ручка сбрасывается в кадре
  'renderer/3d-effects.js': [1, true],
  'renderer/confetti.js': [2, true],
  'renderer/index.html': [24, true],
  'renderer/to-top-fire232.js': [3, true],
  'renderer/toast.html': [1, false], // одноразовый кадр показа тоста
};

function scan(root) {
  const found = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.tools', 'tools'].includes(e.name)) continue; // П23RF234 остаток 23:54: только упакованные файлы
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (
        /\.(js|mjs|cjs|html)$/.test(e.name) &&
        !e.name.includes('.min.') &&
        !/\.test\./.test(e.name)
      ) {
        const text = fs.readFileSync(p, 'utf8');
        // П23RF234 остаток 23:54: алиас, скобочная и опциональная формы;
        // отмена только вне комментариев.
        const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        const n =
          (code.match(/requestAnimationFrame\s*\(/g) || []).length +
          (code.match(/\[\s*['"]requestAnimationFrame['"]\s*\]\s*\??\.?\s*\(/g) || []).length +
          (code.match(/=\s*(?:window\.)?requestAnimationFrame\s*;/g) || []).length;
        if (n) found[path.relative(root, p)] = [n, code.includes('cancelAnimationFrame')];
      }
    }
  };
  walk(root);
  return found;
}

test('П23RF234: места requestAnimationFrame поименно, циклы с отменой', () => {
  assert.deepEqual(scan(ROOT), WHITELIST, 'места rAF разошлись с белым списком поименно');
});
