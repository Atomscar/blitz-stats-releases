'use strict';
/* neighbour-test230.test.cjs — фаза 32 фронт H: seeded-проверки
 * обёртки соседних деревьев. Отсутствующий сосед = поименный skip
 * из allowlist gates; любая другая ошибка остаётся FAIL. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');
const { parseUnitTap } = require('./gates.cjs');

test('H: ENOENT соседа web — каноническая причина allowlist', () => {
  const err = Object.assign(new Error("ENOENT: open '/x/blitz-stats-web/index.html'"), {
    code: 'ENOENT',
    path: '/x/blitz-stats-web/index.html',
  });
  assert.equal(
    test.skipReasonFor(err),
    'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально',
  );
});

test('H: MODULE_NOT_FOUND license/ai-gateway — поименный сосед', () => {
  for (const tree of ['blitz-stats-license-server', 'blitz-stats-ai-gateway']) {
    const err = Object.assign(new Error("Cannot find module '/x/" + tree + "/a.js'"), {
      code: 'MODULE_NOT_FOUND',
    });
    assert.equal(test.skipReasonFor(err), 'второе дерево не найдено рядом (' + tree + ')');
  }
});

test('H: assert с ENOENT соседа в сообщении — skip, без соседа — нет', () => {
  const withNeighbour = new assert.AssertionError({
    message: "asar не прочитать: ENOENT '/x/blitz-stats-web/.size-limit.json'",
  });
  assert.ok(test.skipReasonFor(withNeighbour));
  const own = new assert.AssertionError({ message: 'винрейт 61.95 != 60' });
  assert.equal(test.skipReasonFor(own), null);
});

test('H: ENOENT собственного дерева НЕ прячется в skip', () => {
  const err = Object.assign(new Error("ENOENT: open '/x/src/main.js'"), {
    code: 'ENOENT',
    path: '/x/src/main.js',
  });
  assert.equal(test.skipReasonFor(err), null);
});

test('H: собранный dist отсутствует — отдельная поименная причина', () => {
  const err = Object.assign(new Error("ENOENT: scandir '/x/dist/win-unpacked/resources'"), {
    code: 'ENOENT',
    path: '/x/dist/win-unpacked/resources',
  });
  assert.equal(
    test.skipReasonFor(err),
    'нет собранного dist/win-unpacked — проверка только после сборки',
  );
});

test('H: причины обёртки проходят TAP-allowlist gates', () => {
  const reasons = [
    'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально',
    'второе дерево не найдено рядом (blitz-stats-license-server)',
    'нет собранного dist/win-unpacked — проверка только после сборки',
    'нет esbuild (npm ci в src)',
  ];
  const tap =
    reasons.map((r, i) => 'ok ' + (i + 1) + ' - t # SKIP ' + r).join('\n') +
    '\n# tests ' +
    reasons.length +
    '\n# pass 0\n# fail 0\n# cancelled 0\n# skipped ' +
    reasons.length +
    '\n# todo 0\n';
  const synth = { minTests: 0, minTestsReason: 'синтетический TAP пробы allowlist' };
  assert.equal(
    parseUnitTap(tap, undefined, synth).ok,
    true,
    JSON.stringify(parseUnitTap(tap, undefined, synth).unallowed),
  );
});

test('H: реальное чтение отсутствующего соседа превращается в skip', (t) => {
  // В живом дереве сосед есть — тогда читаем его и не скипаем;
  // в зеркале/CI соседа нет и обёртка обязана дать skip, не fail.
  const web = path.join(__dirname, '..', '..', '..', 'blitz-stats-web', 'index.html');
  if (fs.existsSync(web)) {
    assert.ok(fs.readFileSync(web, 'utf8').length > 0);
    return;
  }
  assert.throws(() => fs.readFileSync(web, 'utf8'), /ENOENT/);
  t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
});
