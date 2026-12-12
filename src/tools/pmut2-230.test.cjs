// pmut2-230.test.cjs — ПМУТ2-230 (2.3.0, пакет 8 electron-testing-deep):
// вторая волна граничных тестов. Первая волна (ПМУТ230) уже закрыла
// всех 29 выживших мутантов ручного аудита mutation-audit-230.md
// (C2/C4/C6, T2/T3/T5/T6, A4, K3/K5, L1/L2/L3/L5/L6, D1/D2/D4/D5/D6,
// W1/W4/W6, I1/I3/I4/I5/I6/I7) и расширила stryker.config.json на
// trend/integrity/delta/trial — здесь НЕ дублируем их, а бьём по
// порогам, которых аудит не трогал: диск ровно впритык (update-plan),
// валидаторы кэша на длине, дубли ключей latest.yml, бакет rollout
// ровно на проценте, лестница recovery на последнем attempt.
// Правило аудита: каждый порог — ниже/ровно/выше.
// Запуск: node --test tools/pmut2-230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const Upd = require('../update-plan.js');
const DeltaCache = require('../delta-cache.js');
const DeltaBlockmap = require('../delta-blockmap.js');
const Stability = require('../stability.js');
const Trend = require('../trend.js');

// ---------- update-plan: диск ровно на границе ----------

test('ПМУТ2: free == needed — скачивание разрешено, на байт меньше — blocked', () => {
  const base = { downloadBytes: 1000, reserveBytes: 500 };
  const exact = Upd.updateDownloadPlan(Object.assign({}, base, { freeDiskBytes: 1500 }));
  assert.equal(exact.action, 'download');
  assert.equal(exact.neededBytes, 1500);
  const under = Upd.updateDownloadPlan(Object.assign({}, base, { freeDiskBytes: 1499 }));
  assert.equal(under.action, 'blocked');
  assert.equal(under.reason, 'disk-space');
  const over = Upd.updateDownloadPlan(Object.assign({}, base, { freeDiskBytes: 1501 }));
  assert.equal(over.action, 'download');
});

test('ПМУТ2: reserve 0 не подменяется дефолтом; download 0 — размер неизвестен', () => {
  const noReserve = Upd.updateDownloadPlan({
    downloadBytes: 1000,
    reserveBytes: 0,
    freeDiskBytes: 1000,
  });
  assert.equal(noReserve.neededBytes, 1000, 'явный 0 резерва — не 300 МБ дефолта');
  assert.equal(noReserve.action, 'download');
  const zeroDownload = Upd.updateDownloadPlan({ downloadBytes: 0, freeDiskBytes: 0 });
  assert.equal(zeroDownload.neededBytes, null, 'установщик 0 байт не бывает — неизвестно');
  assert.equal(zeroDownload.action, 'download', 'неизвестный размер не блокирует молча');
});

test('ПМУТ2: битые байты — null, не кламп: отрицательный free не блокирует', () => {
  const neg = Upd.updateDownloadPlan({ downloadBytes: 1000, freeDiskBytes: -5 });
  assert.equal(neg.freeDiskBytes, null);
  assert.equal(neg.action, 'download');
  for (const bad of [NaN, Infinity, '1000', true, null, undefined, []]) {
    assert.equal(Upd.strictNum(bad), null, 'strictNum(' + String(bad) + ')');
  }
  assert.equal(Upd.strictNum(0), 0);
  assert.equal(Upd.strictNum(-1), -1, 'strictNum не режет знак — это делает bytesOrNull');
});

// ---------- delta-cache валидаторы на длине/форме ----------

test('ПМУТ2: isSafeVersion — длина 64 ещё можно, 65 уже нет; форма строгая', () => {
  assert.equal(DeltaCache.isSafeVersion('1.2.3-' + 'a'.repeat(58)), true, 'ровно 64 символа');
  assert.equal(DeltaCache.isSafeVersion('1.2.3-' + 'a'.repeat(59)), false, '65 — отказ');
  assert.equal(DeltaCache.isSafeVersion('2.3.0'), true);
  assert.equal(DeltaCache.isSafeVersion('2.3.0-beta.1'), true);
  for (const bad of ['2.3', '2.3.0-', '2.3.0-.a', '2.3.0.', '../2.3.0', 'v2.3.0', '', null, 230]) {
    assert.equal(DeltaCache.isSafeVersion(bad), false, JSON.stringify(bad));
  }
});

test('ПМУТ2: isSha512 — ровно 88 симв. base64 с ==, url-safe алфавит не проходит', () => {
  const good = crypto.createHash('sha512').update('x').digest('base64');
  assert.equal(good.length, 88);
  assert.equal(DeltaCache.isSha512(good), true);
  assert.equal(DeltaCache.isSha512(good.slice(0, 87)), false, '87 симв.');
  assert.equal(DeltaCache.isSha512(good.slice(0, 86) + '=A'), false, 'одно = вместо ==');
  assert.equal(DeltaCache.isSha512('-'.repeat(86) + '=='), false, 'url-safe - не base64 канала');
  assert.equal(DeltaCache.isSha512('_'.repeat(86) + '=='), false);
  assert.equal(DeltaCache.isSha512(''), false);
  assert.equal(DeltaCache.isSha512(null), false);
});

// ---------- parseLatestYml: дубли и вторая запись ----------

test('ПМУТ2: дубли top-level ключей — первый побеждает, второй файл игнорируется', () => {
  const yml = [
    'version: 2.3.0',
    'version: 9.9.9',
    'files:',
    '  - url: https://example.com/BlitzStats-Setup-2.3.0.exe',
    '    size: 10',
    '  - url: https://evil.example/BlitzStats-Setup-9.9.9.exe',
    '    size: 20',
    '',
  ].join('\n');
  const parsed = DeltaBlockmap.parseLatestYml(yml);
  assert.equal(parsed.version, '2.3.0', 'подмешанная вторая версия не побеждает');
  assert.equal(parsed.url, 'https://example.com/BlitzStats-Setup-2.3.0.exe');
  assert.equal(parsed.size, 10);
});

test('ПМУТ2: BOM и кавычки на sha512 не ломают разбор целого канала', () => {
  const sha = crypto.createHash('sha512').update('installer').digest('base64');
  const yml =
    '\uFEFFversion: 2.3.0\nfiles:\n  - url: https://example.com/x.exe\n' +
    "    sha512: '" +
    sha +
    "'\n    size: 100\n";
  const parsed = DeltaBlockmap.parseLatestYml(yml);
  assert.equal(parsed.version, '2.3.0');
  assert.equal(parsed.sha512, sha);
  assert.equal(parsed.size, 100);
});

// ---------- rollout: бакет ровно на проценте ----------

test('ПМУТ2: isInRollout — 0 никто, 100 все, бакет ровно на проценте вне', () => {
  for (const seed of ['a', 'b', 'install-1', 'install-2', '']) {
    assert.equal(Stability.isInRollout(seed, 0), false, '0% — стоп для всех');
    assert.equal(Stability.isInRollout(seed, 100), true, '100% — все');
    assert.equal(Stability.isInRollout(seed, null), true, 'процент не задан — все');
    assert.equal(Stability.isInRollout(seed, ''), true, 'пустая строка — не задан, не 0');
    assert.equal(Stability.isInRollout(seed, '0'), false, 'строка 0 — настоящий стоп');
  }
  const bucket = Stability.rolloutBucketPercent('seed-x');
  assert.ok(bucket > 0 && bucket < 100);
  assert.equal(
    Stability.isInRollout('seed-x', bucket),
    false,
    'бакет == процент: строгое <, установка ровно на границе вне rollout',
  );
  assert.equal(Stability.isInRollout('seed-x', bucket + 0.001), true);
  assert.equal(Stability.isInRollout('seed-x', bucket - 0.001), false);
});

test('ПМУТ2: parseStagingPercentage — комментарий, кавычки, дубли, вне диапазона', () => {
  assert.equal(Stability.parseStagingPercentage('stagingPercentage: 0 # stop'), 0);
  assert.equal(Stability.parseStagingPercentage('stagingPercentage: "0"'), 0);
  assert.equal(
    Stability.parseStagingPercentage('stagingPercentage: 0\nstagingPercentage: 100'),
    100,
    'дубль ключа — последний побеждает (YAML), стоп не прячется за первым',
  );
  assert.equal(Stability.parseStagingPercentage('stagingPercentage: 101'), null);
  assert.equal(Stability.parseStagingPercentage('stagingPercentage: -5'), null);
  assert.equal(Stability.parseStagingPercentage('version: 2.3.0'), null, 'нет ключа — null');
  assert.equal(Stability.parseStagingPercentage(''), null);
});

// ---------- recovery/gpu лестницы на последнем шаге ----------

test('ПМУТ2: recoveryDecision — backoff по attempts, на лимите диалог', () => {
  assert.deepEqual(Stability.recoveryDecision('crashed', 0), { action: 'reload', delayMs: 1000 });
  assert.deepEqual(Stability.recoveryDecision('crashed', 1), { action: 'reload', delayMs: 3000 });
  assert.deepEqual(Stability.recoveryDecision('crashed', 2), { action: 'reload', delayMs: 8000 });
  assert.equal(Stability.recoveryDecision('crashed', 3).action, 'dialog', 'лимит попыток');
  assert.equal(Stability.recoveryDecision('crashed', 99).action, 'dialog');
  assert.equal(Stability.recoveryDecision('clean-exit', 0).action, 'ignore');
  assert.equal(Stability.recoveryDecision('Crashed', 0).action, 'reload', 'регистр причины');
  assert.equal(Stability.recoveryDecision('неизвестная-причина', 0).action, 'dialog');
});

test('ПМУТ2: gpuDialogDecision — 1 краш рано, 2 уже диалог, safe mode молчит', () => {
  assert.equal(Stability.gpuDialogDecision(1, false).dialog, false);
  assert.equal(Stability.gpuDialogDecision(2, false).dialog, true);
  assert.equal(Stability.gpuDialogDecision(5, true).dialog, false, 'уже в safe mode');
  assert.equal(Stability.gpuDialogDecision(0, false).dialog, false);
});

// ---------- trend: пустые снимки не выдумывают дельту ----------

test('ПМУТ2: snapshotDeltas на 0/1 снимке — пусто, не NaN-дельта', () => {
  assert.deepEqual(Trend.snapshotDeltas([]), []);
  assert.deepEqual(
    Trend.snapshotDeltas([
      { date: '2026-12-01', regularBattles: 100, wins: 60, damageDealt: 100000 },
    ]),
    [],
  );
  assert.deepEqual(Trend.snapshotDeltas(null), []);
});
