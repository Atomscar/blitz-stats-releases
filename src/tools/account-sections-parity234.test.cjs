'use strict';
/* П23AB234 (QC 17:34): списки аккаунт-разделов exe и web разошлись на
 * aiPollinationsLastAt, равенство ничем не закреплено. Сторож: список
 * слияния exe равен web поименно, спутники равны, второй список exe —
 * слияние минус спутники. Web рядом нет (CI) — честный пропуск. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

function extractList(text, anchor) {
  const i = text.indexOf(anchor);
  assert.ok(i >= 0, 'список не найден: ' + anchor);
  const seg = text.slice(i, text.indexOf(']', i));
  return [...seg.matchAll(/'([A-Za-z0-9_]+)'/g)].map((m) => m[1]);
}

function webFile() {
  const candidates = [
    path.join(ROOT, '..', '..', 'blitz-stats-web', 'blitz-store-backup.js'),
    path.join(ROOT, '..', '..', '..', 'blitz-stats-web', 'blitz-store-backup.js'),
  ];
  return candidates.find((f) => fs.existsSync(f)) || null;
}

test('П23AB234: списки аккаунт-разделов exe и web равны поименно', (t) => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const exe = extractList(main, 'ACCOUNT_BOUND_SECTIONS = [');
  const companions = extractList(main, 'ACCOUNT_BOUND_COMPANIONS_ZEO = [');
  const bound = extractList(main, 'const boundZDH = [');
  assert.equal(new Set(exe).size, exe.length, 'дубли в списке exe');
  assert.deepEqual(
    [...bound].sort(),
    exe.filter((x) => !companions.includes(x)).sort(),
    'второй список exe не равен слиянию минус спутники',
  );
  const wf = webFile();
  if (!wf)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const web = fs.readFileSync(wf, 'utf8');
  const webList = extractList(web, 'ACCOUNT_BOUND_SECTIONS');
  const webCompanions = extractList(web, 'ACCOUNT_BOUND_COMPANIONS_ZEO');
  assert.deepEqual(
    [...exe].sort(),
    [...webList].sort(),
    'списки слияния exe и web разошлись поименно',
  );
  assert.deepEqual(
    [...companions].sort(),
    [...webCompanions].sort(),
    'списки спутников exe и web разошлись поименно',
  );
  // Seeded: расхождение на одно имя краснит.
  assert.notDeepEqual([...exe, 'seeded234'].sort(), [...webList].sort());
});

test('П23IG234: второй страж импорта равен валидатору поименно (QC 18:19)', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const core6 = fs.readFileSync(path.join(ROOT, 'renderer', 'p1-features-core6.js'), 'utf8');
  const listOf = (text, marker) => {
    const i = text.indexOf(marker);
    assert.ok(i >= 0, 'маркер списка не найден: ' + marker);
    const m = text.slice(i, i + 900).match(/\[((?:'[^']+',?)+)\]/);
    assert.ok(m, 'список не найден после ' + marker);
    return m[1]
      .split(',')
      .map((x) => x.trim().replace(/'/g, ''))
      .sort();
  };
  const guard = listOf(main, 'function d0HasData');
  const validator = listOf(core6, 'var hasAccountData');
  assert.deepEqual(guard, validator, 'списки стража и валидатора расходятся поименно');
});
