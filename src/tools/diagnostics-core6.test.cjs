// Blitz Stats — тесты diagnostics-core6.js (распил порция 4
// diagnostics.js 1030->569): проверки wg-api…ui + checkKey
// вынесены дословно, порядок проверок/статусов прежний, unknown
// никогда не ok, API родителя и порядок ключей прежние.
// Запуск: node --test tools/diagnostics-core6.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core6 = requireHere('../diagnostics-core6.js');
const D = requireHere('../diagnostics.js');
const SRC = path.join(__dirname, '..');
const FIXED_NOW = new Date('2026-12-11T11:40:00.000Z');
const nowFn = () => new Date(FIXED_NOW.getTime());

test('API родителя прежний: ключи и порядок, core6 — только помощники', () => {
  assert.deepEqual(Object.keys(Core6), ['runChecksWgToUi', 'checkKey']);
  assert.deepEqual(Object.keys(D), [
    'ERROR_REPORT_URL_PLACEHOLDER',
    'MAX_QUEUE',
    'MAX_REPORT_BYTES',
    'MAX_MASTERY_DIAG_BYTES',
    'ERROR_DEDUP_WINDOW_MS',
    'ERROR_REPORT_MAX_PER_HOUR',
    'ERROR_LOG_REPEAT_MS',
    'FLUSH_BACKOFF_BASE_MS',
    'FLUSH_BACKOFF_MAX_MS',
    'CHECK_DEFS',
    'CHECK_STATUSES',
    'scrubText',
    'scrubObject',
    'sha256Hex',
    'normalizeErrorMessage',
    'topStackFrame',
    'errorFingerprint',
    'fetchFailReason',
    'gatewayVerdict',
    'HealthChecks',
    'LiveDiag',
    'worstStatus',
    'runDiagnostics',
    'createEventOrderMonitor',
    'createInputJournal',
    'seedRng',
    'buildReport',
    'validateReport',
    'ReportQueue',
    'ErrorReportDeduper',
    'ReportFlushGate',
    'LogRepeatSuppressor',
    'createErrorReportPipeline',
    'receiverAckVerdict',
    'masteryDiagProblems', // фаза31: ZGI07, используется report-preview
    'uiCheckVerdict',
    'WinEnv230',
    'TierXi230',
    'ContentTracing230',
  ]);
});

test('checkKey: unknown/строка "false" никогда не ok', async () => {
  assert.equal((await Core6.checkKey({})).status, 'warn');
  assert.equal(
    (await Core6.checkKey({ checkApiKey: async () => ({ ok: 'false' }) })).status,
    'fail',
  );
  assert.equal((await Core6.checkKey({ checkApiKey: async () => null })).status, 'fail');
  assert.equal((await Core6.checkKey({ checkApiKey: async () => ({ ok: true }) })).status, 'ok');
});

test('runChecksWgToUi: порядок wg-api…ui прежний, пустые deps — не ok', async () => {
  const pushed = [];
  await Core6.runChecksWgToUi({
    d: { apiKey: 'FAKE-SECRET-TEST-0001' },
    now: nowFn,
    push: (id, status, detail) => pushed.push({ id, status, detail }),
    reusedCheck: () => false,
    fetchText: async () => ({ ok: false, status: 0, text: '' }),
    timed: (p) => Promise.resolve(p),
  });
  assert.deepEqual(
    pushed.map((c) => c.id),
    [
      'wg-api',
      'internet',
      'snapshots',
      'cache',
      'update-channel',
      'licence',
      'offline-assets',
      'integrity',
      'widget',
      'popup-tray',
      'ui',
    ],
  );
  for (const c of pushed) assert.notEqual(c.status, 'ok', c.id);
  assert.ok(!JSON.stringify(pushed).includes('FAKE-SECRET-TEST-0001'));
});

test('runDiagnostics пустые deps: порядок CHECK_DEFS, статусы честные', async () => {
  const r = await D.runDiagnostics({
    now: nowFn,
    apiKey: 'FAKE-SECRET-TEST-0001',
    sacState: () => {
      throw new Error('нет реестра');
    },
  });
  assert.equal(r.ranAt, FIXED_NOW.toISOString());
  assert.deepEqual(
    r.checks.map((c) => c.id),
    D.CHECK_DEFS.map((c) => c.id),
  );
  assert.deepEqual(
    r.checks.map((c) => c.status),
    [
      'warn',
      'skip',
      'skip',
      'warn',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
      'skip',
    ],
  );
  assert.ok(!JSON.stringify(r).includes('FAKE-SECRET-TEST-0001'));
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана, оба ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('diagnostics-core6.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('diagnostics-core6.js') < pkg.build.files.indexOf('diagnostics.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('diagnostics-core6.js') >= 0);
  assert.ok(ordering.indexOf('diagnostics-core6.js') < ordering.indexOf('diagnostics.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'diagnostics-core6.js',"));
  assert.ok(startup.indexOf("'diagnostics-core6.js',") < startup.indexOf("'diagnostics.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['diagnostics-core6.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    ratchet.grandfathered['diagnostics.js'] === undefined ||
      ratchet.grandfathered['diagnostics.js'] > 600,
    'grandfathered только для >600: diagnostics.js',
  ); // фаза32: cap в baseline
  for (const f of ['diagnostics.js', 'diagnostics-core6.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ' = ' + lines);
  }
});
