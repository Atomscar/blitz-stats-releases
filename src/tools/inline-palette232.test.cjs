'use strict';
// inline-palette232.test.cjs — контроль качества 23 Dec 2026 01:02 CET:
// ratchet inlineBytes пробит ростом inline-скриптов в обоих деревьях,
// потолок только вниз. Ремонт: initPremiumPalette вынесена дословно из
// inline renderer/index.html в renderer/cmdk-palette232.js, грузится
// обычным script-тегом сразу после основного inline-скрипта (порядок и
// глобалы те же), потолок снижен до нового факта, не поднят.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.resolve(__dirname, '..');
const ROOT = path.resolve(SRC, '..');
const OLD_CEILING = 1647130;

test('палитра вынесена из inline поименно, порядок загрузки сохранён', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    !/function initPremiumPalette\(\)\s*\{/.test(html),
    'initPremiumPalette всё ещё в inline renderer/index.html',
  );
  const tag = '<script src="cmdk-palette232.js"></script>';
  assert.ok(html.includes(tag), 'index.html не грузит cmdk-palette232.js поименно');
  assert.ok(
    html.includes('</script>' + tag + '<script src="drop-import230.js"></script>'),
    'cmdk-palette232.js грузится не сразу после основного inline-скрипта',
  );
  const modPath = path.join(SRC, 'renderer', 'cmdk-palette232.js');
  assert.ok(fs.existsSync(modPath), 'нет renderer/cmdk-palette232.js');
  const mod = fs.readFileSync(modPath, 'utf8');
  assert.ok(/function initPremiumPalette\(\)\s*\{/.test(mod), 'в модуле нет initPremiumPalette');
  assert.ok(/try\s*\{\s*initPremiumPalette\(\);/.test(mod), 'в модуле нет первого вызова палитры');
});

test('потолок inlineBytes не поднят выше прежнего', () => {
  const baseline = JSON.parse(
    fs.readFileSync(path.join(ROOT, '.github', 'html-taint-audit-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.ceilings.inlineBytes <= OLD_CEILING,
    'потолок inlineBytes поднят: ' + baseline.ceilings.inlineBytes + ' > ' + OLD_CEILING,
  );
});
