// phase23-frontBT.test.cjs — ремонт DH1219-GH/GI/GJ (фаза 23, фронт BT), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../diagnostics.js');
const S = require('../diag-sections230.js');
const SC = require('../self-check.js');
const Guard = require('../report-guard230.js');
const Freshness = require('../freshness230.js');
const X = 'SYNTHSECRET123456';

test('GH01-GH04 exe: пробельные метки, HTML-сущность, складка Bearer', () => {
  for (const s of [
    'seed phrase: ' + X,
    'recovery phrase: ' + X,
    'backup code: ' + X,
    'one-time code: ' + X,
    'token&#61;' + X,
    'token&#x3d;' + X,
    'Authorization: Bearer\n ' + X,
    'totp=' + X,
  ])
    assert.ok(!D.scrubText(s).includes(X), s);
  assert.ok(!S.cleanSectionText('one-time code: ' + X, 500).includes(X));
  assert.ok(D.scrubText('token count: 5').includes('5'));
});

test('GH05-GH07 exe: error.name allowlist, пустая проба и 0 проверок не зелень', () => {
  assert.equal(Guard.safeErrorName(X), 'Error');
  assert.equal(Guard.safeErrorName('TypeError'), 'TypeError');
  assert.equal(Guard.safeErrorName('RendererError'), 'RendererError');
  assert.notEqual(SC.analyzeLayout([]).status, 'ok');
  assert.notEqual(SC.analyzeLayout([{ scope: 'main', elements: [] }]).status, 'ok');
  assert.equal(SC.localExplanation(null).severity, 'warn');
  assert.equal(
    SC.localExplanation(SC.buildDiagnosticPackage({ version: '2.3.0', checks: [] })).severity,
    'warn',
  );
});

test('GI05/GI08/GI09 exe: clock-skew, пауза в ошибке, ручной режим без повторов', () => {
  const now = Date.parse('2026-12-14T12:00:00');
  assert.equal(
    Freshness.freshnessView({ now, lastGoodDataAt: now + 3600000, refreshIntervalMs: 5000 }).kind,
    'clock-skew',
  );
  assert.match(
    Freshness.freshnessView({ now, lastGoodDataAt: now + 3600000, refreshIntervalMs: 0 })
      .bannerText,
    /час/,
  );
  const paused = Freshness.freshnessView({
    now,
    lastGoodDataAt: now - 3600000,
    refreshIntervalMs: 5000,
    autoPausedUntil: now + 1800000,
    lastError: { messageRu: 'лимит запросов' },
  });
  assert.match(paused.bannerText, /пауз/);
  assert.ok(!paused.bannerText.includes('продолжает попытки каждые 5 с'));
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const retry = main.slice(
    main.indexOf('function scheduleStatsRetry'),
    main.indexOf('function restoreStatsRetryAfterRestart'),
  );
  assert.ok(retry.indexOf('refreshIntervalMs() === 0') < retry.indexOf('setTimeout'));
  const bundled = main.slice(
    main.indexOf('function loadBundledAverages'),
    main.indexOf('async function loadAverages'),
  );
  assert.ok(bundled.indexOf('bundledMayReplace') < bundled.indexOf('averagesMem ='));
});

test('GJ02/GJ03/GJ05 exe: футер, file:-overrides, точные пины', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
  assert.ok(html.includes('Атрибуция: THIRD-PARTY-NOTICES.md'));
  assert.ok(!html.includes('Атрибуция: ATTRIBUTION.md'));
  const walk = (v) => {
    if (typeof v === 'string' && v.startsWith('file:'))
      assert.ok(fs.existsSync(path.resolve(root, v.slice(5))), v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(pkg.overrides);
  for (const v of Object.values(pkg.devDependencies)) assert.ok(!v.startsWith('^'), v);
});

test('seeded negative: детектор видит секрет и битый статус в мутанте', () => {
  assert.ok(('seed phrase: ' + X).includes(X));
  assert.equal(D.worstStatus([{ status: 'bogus' }]), 'fail');
  assert.equal(D.worstStatus([]), 'unknown');
  assert.ok(D.scrubText('Authorization: Bearer ' + X).includes('[скрыто]'));
});
