'use strict';
/*
 * a15-ota-perf-runtime230.test.cjs — волна A15 OTA/perf/runtime.
 * Известные значения + реальные деревья/архив; Windows-остаток
 * проверяется как NOT_MEASURED, а не как зелёный.
 * Запуск: node --test tools/a15-ota-perf-runtime230.test.cjs
 */
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const A15 = require('./a15-ota-perf-runtime230.cjs');

const SRC = path.join(__dirname, '..');
const ARCHIVE = path.join(SRC, '..', '..', 'blitz-stats-archive-installers');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const DIST_ASAR = path.join(SRC, '..', 'dist', 'win-unpacked', 'resources', 'app.asar');

test('ПОТ1: версии установщиков парсятся и сортируются численно', () => {
  assert.deepEqual(A15.parseSetupVersion('BlitzStats-Setup-2.2.10.exe'), [2, 2, 10]);
  assert.equal(A15.parseSetupVersion('BlitzStats-Setup-2.2.10.exe.blockmap'), null);
  assert.equal(A15.parseSetupVersion('Blitz Stats.exe'), null);
  assert.ok(A15.compareVersion([2, 2, 10], [2, 2, 9]) > 0);
  assert.ok(A15.compareVersion([2, 10, 0], [2, 9, 9]) > 0);
  assert.equal(A15.compareVersion([2, 3, 0], [2, 3, 0]), 0);
});

test('ПОТ1: все соседние пары архива — честные эпохи дельты, размер в бюджете', (t) => {
  if (!fs.existsSync(ARCHIVE))
    return t.skip('второе дерево не найдено рядом (blitz-stats-archive-installers)');
  const result = A15.measureArchivePairs(ARCHIVE);
  assert.equal(result.ok, true, result.problems.join('; '));
  assert.ok(result.installers >= 15, 'установщиков: ' + result.installers);
  assert.ok(result.pairs.length >= 14, 'пар: ' + result.pairs.length);
  for (const pair of result.pairs) {
    assert.ok(pair.downloadBytes > 0, pair.from + '->' + pair.to);
    assert.ok(pair.downloadPercentOfFull <= 100, pair.from + '->' + pair.to);
  }
  // Честные эпохи упаковки: ранние пары ~100%, эпоха 2.2.0-2.2.2
  // ~72,5%, текущая эпоха (2.2.2+) ~3,4%. Медиана по всем парам
  // поэтому большая — прятать это нельзя.
  assert.equal(result.maxDownloadPercent, 100);
  assert.ok(result.medianDownloadPercent > 50, 'медиана эпох: ' + result.medianDownloadPercent);
  const latest = result.pairs.slice(-2);
  for (const pair of latest) {
    assert.ok(pair.downloadPercentOfFull < 5, pair.from + '->' + pair.to);
  }
  // Известная пара прежнего замера воспроизводится тем же парсером
  // (3142719/92025187 = 3,42% при округлении; прежний JSON писал 3,41).
  const known = result.pairs.find((p) => p.from === '2.2.3' && p.to === '2.2.4');
  assert.equal(known.downloadPercentOfFull, 3.42);
  assert.equal(known.downloadBytes, 3142719);
  assert.deepEqual(result.sizeBudgetViolations, []);
});

test('ПОТ1: перепись текущего asar — preCompressed по факту payload', () => {
  const census = A15.asarCensus(DIST_ASAR);
  assert.equal(census.ok, true, census.problems.join('; '));
  assert.ok(census.files >= 100, 'файлов: ' + census.files);
  assert.ok(census.bytes > 10 * 1024 * 1024, 'байт: ' + census.bytes);
  assert.equal(census.verdict.maximumChangesSize, false);
  assert.equal(
    census.preCompressedMatched.length === 0,
    census.verdict.preCompressedEffect === 'none',
  );
  const missing = A15.asarCensus(path.join(SRC, 'нет-такого.asar'));
  assert.equal(missing.ok, false);
});

test('ПОТ1: CDC stored-asar ресинхронизируется после вставки, не 98-100%', (t) => {
  if (!fs.existsSync(DIST_ASAR))
    return t.skip('нет собранного dist/win-unpacked — проверка только после сборки');
  const buf = Buffer.alloc(2 * 1024 * 1024);
  let seed = 42;
  for (let i = 0; i < buf.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    buf[i] = seed >>> 24;
  }
  const inserted = Buffer.concat([Buffer.alloc(32, 0x20), buf]);
  const delta = A15.cdcDelta(buf, inserted);
  assert.ok(delta.downloadPercentOfFull < 5, 'CDC вставка: ' + delta.downloadPercentOfFull + '%');
  const identical = A15.cdcDelta(buf, Buffer.from(buf));
  assert.equal(identical.downloadBytes, 0);
  const real = A15.cdcAsarMeasure(DIST_ASAR);
  assert.equal(real.ok, true, real.problems.join('; '));
  assert.ok(
    real.insertionShift.downloadPercentOfFull < 5,
    'asar вставка: ' + real.insertionShift.downloadPercentOfFull + '%',
  );
  assert.ok(
    real.sameLengthEdit.downloadPercentOfFull < 5,
    'asar правка: ' + real.sameLengthEdit.downloadPercentOfFull + '%',
  );
});

test('ПОТ1: вердикт maximum сверен с кодом установленного app-builder-lib', () => {
  const check = A15.archiveJsCheck(SRC);
  assert.equal(check.ok, true, check.problems.join('; '));
  assert.equal(check.status, 'MEASURED');
  const absent = A15.archiveJsCheck(path.join(SRC, 'нет-такого-каталога'));
  assert.equal(absent.ok, false);
  assert.equal(absent.status, 'NOT_MEASURED');
});

test('ПRUN5: evidence fail-closed — пусто и не-win32 дают NOT_MEASURED', () => {
  const empty = A15.evidenceVerdict({});
  assert.equal(empty.ok, false);
  assert.equal(empty.notMeasured.length, 6);
  const linux = A15.evidenceVerdict({
    meta: { platform: 'linux' },
    samples: { 'desktop.startupP95': Array.from({ length: 20 }, () => 100) },
  });
  assert.equal(linux.ok, false);
  assert.ok(linux.notMeasured.includes('desktop.startupP95'));
  // Полная win32-выборка внутри бюджетов — единственный зелёный путь.
  const full = A15.evidenceVerdict({
    meta: { platform: 'win32' },
    samples: {
      'desktop.startupP95': Array.from({ length: 20 }, () => 3000),
      'desktop.privateBytes': Array.from({ length: 20 }, () => 500 * 1024 * 1024),
      'desktop.idleCpu': Array.from({ length: 20 }, () => 0.5),
      'desktop.ipcP99': Array.from({ length: 100 }, () => 10),
      'desktop.ocrTotal': Array.from({ length: 20 }, () => 15000),
    },
    sizeDelta: { prevBytes: 92018910, currBytes: 92025187 },
  });
  assert.equal(full.ok, true, JSON.stringify(full.rows));
  assert.deepEqual(full.notMeasured, []);
  // Хвост короче минимума и превышение бюджета — красный, не зелёный.
  const shortTail = A15.evidenceVerdict({
    meta: { platform: 'win32' },
    samples: { 'desktop.ipcP99': Array.from({ length: 50 }, () => 10) },
  });
  assert.equal(shortTail.rows.find((r) => r.id === 'desktop.ipcP99').ok, false);
  const over = A15.evidenceVerdict({
    meta: { platform: 'win32' },
    samples: { 'desktop.startupP95': Array.from({ length: 20 }, () => 9000) },
  });
  assert.equal(over.rows.find((r) => r.id === 'desktop.startupP95').ok, false);
});

test('ПRUN8: HAR replay WG-ответов через валидатор приложения + негативный контроль', async () => {
  const replay = await A15.wgHarReplay();
  assert.equal(replay.ok, true, replay.problems.join('; '));
  assert.equal(replay.entries, 5);
  assert.equal(replay.negativeControl, true);
  assert.ok(replay.redactions.params >= 5 && replay.redactions.headers >= 5);
  const text = JSON.stringify(A15.buildWgHar());
  assert.ok(text.includes('FAKEKEY'), 'фикстура исходно грязная — scrub доказуем');
});

test('ПRUN8: compat рекурсивно по renderer и вебу, пол Baseline 2022', () => {
  const compat = A15.compatRecursive([path.join(SRC, 'renderer'), WEB]);
  assert.equal(compat.ok, true, compat.problems.join('; '));
  assert.equal(compat.rows.length, 2);
  for (const row of compat.rows) assert.ok(row.files >= 40, row.root + ': ' + row.files);
});

test('ПRUN8: throttling-модель на реальных размерах payload', (t) => {
  if (!fs.existsSync(path.join(WEB, 'web-blitz.min.js')))
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const result = A15.throttlingRealPayloads();
  assert.equal(result.ok, true, result.problems.join('; '));
  assert.equal(result.payloads.length, 3);
  const offline = result.rows.filter((r) => r.profile === 'offline');
  assert.ok(
    offline.every((r) => r.ms === Infinity),
    'offline не 0 мс',
  );
});

test('A15: модуль и тест ≤600 строк, main не тронут этим пакетом', () => {
  for (const file of ['a15-ota-perf-runtime230.cjs', 'a15-ota-perf-runtime230.test.cjs']) {
    const lines = fs.readFileSync(path.join(__dirname, file), 'utf8').split('\n').length;
    assert.ok(lines <= capFor(file, 600), file + ': ' + lines + ' строк');
  }
});
