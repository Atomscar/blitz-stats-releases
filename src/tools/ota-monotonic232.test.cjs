'use strict';
/* Монотонность подписанной остановки канала (P2 контроля качества
 * 22 Dec 2026 02:49 CET): клиент запоминает последнюю подписанную
 * пару «версия + releaseDate + процент» на каждый канальный файл;
 * устаревшая разрешающая пара той же версии после остановки
 * отклоняется честным текстом, более новая подписанная пара после
 * остановки снова разрешает, остановка 2.3.1 не блокирует 2.3.2.
 * Проводка — единый гейт verifyChannelSignature в main обоих
 * деревьев (проверка, ручная проверка, зеркало, portable,
 * скачанное и загрузка идут через него). Seeded-структура. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const M = require(path.join(SRC, 'ota-monotonic232.js'));

const yml = (version, date, pct) =>
  'version: ' +
  version +
  '\n' +
  'files:\n  - url: https://example.invalid/Setup-' +
  version +
  '.exe\n' +
  (pct === null ? '' : 'stagingPercentage: ' + pct + '\n') +
  'releaseDate: ' +
  date +
  '\n';
const staging = (pct) => (pct === null ? { kind: 'absent' } : { kind: 'valid', pct });
const pair = (version, date, pct) => M.signedChannelPair(yml(version, date, pct), staging(pct));

test('пара из подписанного yml: версия, дата, процент; absent = 100', () => {
  const p = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  assert.equal(p.version, '2.3.1');
  assert.equal(p.releaseDateMs, Date.parse('2026-12-22T00:50:24.883Z'));
  assert.equal(p.pct, 0);
  assert.equal(pair('2.3.2', '2026-12-22T03:40:23.000Z', null).pct, 100);
  // Дубль ключа и битая дата не изобретаются.
  assert.equal(M.signedChannelPair('version: 2.3.1\nversion: 2.3.2\n', staging(0)).version, null);
  assert.equal(pair('2.3.1', 'не-дата', 0).releaseDateMs, null);
});

test('критерий QC: остановка, затем устаревшая разрешающая пара — отказ', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const first = M.decideChannelMonotonic(null, stop);
  assert.equal(first.ok, true);
  assert.deepEqual(first.remember, stop);
  // Согласованно устаревшая пара из кэша: та же версия, дата раньше, pct 100.
  const stale = pair('2.3.1', '2026-12-21T10:52:54.327Z', 100);
  const verdict = M.decideChannelMonotonic(first.remember, stale);
  assert.equal(verdict.ok, false, 'устаревшая разрешающая пара прошла после остановки');
  assert.equal(verdict.remember, null, 'отказ откатил запомненную остановку');
  assert.match(verdict.message, /устаревшую подписанную копию/);
  assert.match(verdict.message, /2\.3\.1/);
});

test('более новая подписанная пара после остановки снова разрешает', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const republished = pair('2.3.1', '2026-12-23T09:00:00.000Z', 100);
  const verdict = M.decideChannelMonotonic(stop, republished);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.remember, republished);
});

test('остановка 2.3.1 не блокирует исправленную 2.3.2', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const fixed = pair('2.3.2', '2026-12-22T03:40:23.000Z', null);
  const verdict = M.decideChannelMonotonic(stop, fixed);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.remember.version, '2.3.2');
});

test('та же дата: процент только вниз; снятие остановки той же датой — отказ', () => {
  const ramp = pair('2.3.2', '2026-12-22T03:40:23.000Z', 50);
  const stopSameDate = pair('2.3.2', '2026-12-22T03:40:23.000Z', 0);
  assert.equal(M.decideChannelMonotonic(ramp, stopSameDate).ok, true, 'остановка не принята');
  assert.equal(
    M.decideChannelMonotonic(stopSameDate, ramp).ok,
    false,
    'снятие остановки той же датой прошло',
  );
  assert.equal(M.decideChannelMonotonic(ramp, ramp).ok, true, 'та же пара отклонена');
});

test('старшая версия и мусор: отказ поименно, запомненное не трогается', () => {
  const seen = pair('2.3.2', '2026-12-22T03:40:23.000Z', 100);
  const older = pair('2.3.1', '2026-12-23T09:00:00.000Z', 100);
  assert.equal(M.decideChannelMonotonic(seen, older).ok, false);
  assert.equal(
    M.decideChannelMonotonic(seen, { version: null, releaseDateMs: null, pct: 100 }).ok,
    false,
  );
  assert.equal(
    M.decideChannelMonotonic('мусор', seen).ok,
    true,
    'битое запомненное роняет решение',
  );
  assert.equal(M.sanitizeSeenChannelPair({ version: '2.3.2', pct: 101 }), null);
});

function checkMainWiring(main, label) {
  assert.match(main, /lazyRequire\('\.\/ota-monotonic232\.js'\)/, label + ': модуль не подключён');
  assert.match(main, /channelSeen232/, label + ': памяти пары в store нет');
  const gate = main.slice(main.indexOf('async function verifyChannelSignature()'));
  const gateBody = gate.slice(0, gate.indexOf('\n}\n'));
  assert.match(
    gateBody,
    /signedChannelPair\(yml, staging\)/,
    label + ': пара не строится из подписанного yml',
  );
  assert.match(
    gateBody,
    /decideChannelMonotonic\(/,
    label + ': решение монотонности не вызывается в гейте',
  );
  // Запоминание — до возврата rollout-stop, иначе остановка не запомнится.
  const decideAt = gateBody.indexOf('decideChannelMonotonic(');
  const stopAt = gateBody.indexOf("reason: 'rollout-stop'");
  assert.ok(
    decideAt >= 0 && stopAt > decideAt,
    label + ': монотонность после rollout-stop, остановка не запомнится',
  );
  assert.match(gateBody, /stale-channel/, label + ': отказ устаревшего канала не назван');
}

test('проводка main: единый гейт подписи, память в store, оба дерева', () => {
  checkMainWiring(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'), 'зеркало');
  const desktopMain = path.join(
    SRC,
    '..',
    '..',
    '..',
    'blitz-stats-exe-v2',
    'src-build',
    'main.js',
  );
  if (fs.existsSync(desktopMain)) checkMainWiring(fs.readFileSync(desktopMain, 'utf8'), 'desktop');
  // Упаковка: модуль во всех списках обоих деревьев.
  for (const rel of ['package.json', 'asar-ordering.txt']) {
    assert.match(
      fs.readFileSync(path.join(SRC, rel), 'utf8'),
      /ota-monotonic232\.js/,
      rel + ': модуля нет в упаковке',
    );
  }
});
