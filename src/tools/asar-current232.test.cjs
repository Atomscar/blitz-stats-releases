'use strict';
/* Перепись «текущего» asar на устаревшей копии (P3 контроля
 * качества 23 Dec 2026 03:19 CET): перепись и CDC-замер зеленели
 * на локальной упакованной копии 2.3.0 от 13 декабря при дереве
 * 2.3.3, рядом лежал манифест целостности 2.2.4. Версия внутри
 * архива и свежесть файла не сверялись, вердикт о размере и
 * сжатии относился к копии трёх версий назад. Ремонт: оба замера
 * поименно отклоняют архив, чья внутренняя версия не равна
 * версии дерева, архив старше носителя версии дерева и соседний
 * манифест целостности чужой версии; свежая сборка зелёная.
 * Полный проход класса: локальную упакованную копию читают
 * только перепись и CDC-замер a15 поименно, остальные места —
 * производители упаковки и явный путь аргументом. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const A15 = require('./a15-ota-perf-runtime230.cjs');
const Integrity = require('../integrity.js');

const TREE_VERSION = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'),
).version;

async function makeAsar(t, version, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-asar-current232-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = { 'main.js': 'x'.repeat(2048) };
  if (version !== null) files['package.json'] = JSON.stringify({ name: 'blitz-stats', version });
  Object.assign(files, extra || {});
  const entries = Object.keys(files).map((name) => {
    const data = Buffer.from(files[name]);
    return { path: name, size: data.length, data };
  });
  const asarPath = path.join(dir, 'app.asar');
  await Integrity.writeAsar(asarPath, entries);
  return { dir, asarPath };
}

test('П23AC232: свежая копия версии дерева — перепись и CDC зелёные', async (t) => {
  const { asarPath } = await makeAsar(t, TREE_VERSION);
  const census = A15.asarCensus(asarPath, { freshSinceMs: 0 });
  assert.equal(census.ok, true, census.problems.join('; '));
  assert.equal(census.asarVersion, TREE_VERSION);
  assert.equal(census.expectedVersion, TREE_VERSION);
  const cdc = A15.cdcAsarMeasure(asarPath, { freshSinceMs: 0 });
  assert.equal(cdc.ok, true, cdc.problems.join('; '));
});

test('П23AC232: архив прежней версии краснеет поименно в обоих замерах', async (t) => {
  const { asarPath } = await makeAsar(t, '2.3.0');
  for (const [name, result] of [
    ['перепись', A15.asarCensus(asarPath, { freshSinceMs: 0 })],
    ['CDC', A15.cdcAsarMeasure(asarPath, { freshSinceMs: 0 })],
  ]) {
    assert.equal(result.ok, false, name + ' приняла архив 2.3.0 при дереве ' + TREE_VERSION);
    assert.ok(
      result.problems.some((p) => p.includes('устарела по версии') && p.includes('2.3.0')),
      name + ': ' + result.problems.join('; '),
    );
  }
});

test('П23AC232: архив старше носителя версии краснеет по свежести', async (t) => {
  const { asarPath } = await makeAsar(t, TREE_VERSION);
  const old = new Date('2026-12-13T00:39:11Z');
  fs.utimesSync(asarPath, old, old);
  const census = A15.asarCensus(asarPath, {
    freshSinceMs: Date.parse('2026-12-22T17:03:38Z'),
  });
  assert.equal(census.ok, false, 'старый по времени архив принят');
  assert.ok(
    census.problems.some((p) => p.includes('устарела по свежести')),
    census.problems.join('; '),
  );
});

test('П23AC232: соседний манифест чужой версии и архив без package.json краснеют', async (t) => {
  const stale = await makeAsar(t, TREE_VERSION);
  fs.writeFileSync(path.join(stale.dir, 'integrity.json'), JSON.stringify({ version: '2.2.4' }));
  const census = A15.asarCensus(stale.asarPath, { freshSinceMs: 0 });
  assert.equal(census.ok, false, 'манифест 2.2.4 рядом с asar принят молча');
  assert.ok(
    census.problems.some((p) => p.includes('манифест целостности') && p.includes('2.2.4')),
    census.problems.join('; '),
  );
  const bare = await makeAsar(t, null);
  const bareCensus = A15.asarCensus(bare.asarPath, { freshSinceMs: 0 });
  assert.equal(bareCensus.ok, false, 'архив без package.json принят');
  assert.ok(
    bareCensus.problems.some((p) => p.includes('нет package.json')),
    bareCensus.problems.join('; '),
  );
});

test('П23AC232: оба замера a15 подключены к сверке поименно', () => {
  const src = fs.readFileSync(path.join(__dirname, 'a15-ota-perf-runtime230.cjs'), 'utf8');
  const calls = src.match(/checkCurrentAsar\(asarPath/g) || [];
  assert.equal(calls.length, 2, 'мест сверки в a15: ' + calls.length + ' — перепись и CDC');
});
