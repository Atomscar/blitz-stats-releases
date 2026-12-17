// Blitz Stats — тесты diagnostics-core2.js (распил порция 1
// diagnostics.js 2672->2249): CHECK_STATUSES, чистка секретов,
// отпечаток ошибки, статусы и вердикты вынесены дословно, API
// родителя прежний, реэкспорт — те же ссылки (===).
// Запуск: node --test tools/diagnostics-core2.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../diagnostics-core2.js');
const D = requireHere('../diagnostics.js');
const SRC = path.join(__dirname, '..');

test('реэкспорт из diagnostics.js — те же ссылки (===), порядок ключей прежний', () => {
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
  for (const k of [
    'CHECK_STATUSES',
    'scrubText',
    'scrubObject',
    'sha256Hex',
    'normalizeErrorMessage',
    'topStackFrame',
    'errorFingerprint',
    'fetchFailReason',
    'gatewayVerdict',
    'worstStatus',
  ]) {
    assert.equal(D[k], Core[k], k);
  }
  // Внутренние для пары модулей в публичный API не добавлены.
  assert.equal('isValidStatus' in D, false);
  assert.equal('DEVICE_KEY_NAME_RE' in D, false);
});

test('ядро: scrub/отпечаток/статусы/вердикты ведут себя как до распила', () => {
  assert.ok(!Core.scrubText('token=FAKE-SECRET-1 mail a@b.example').includes('FAKE-SECRET-1'));
  assert.equal(Core.scrubObject({ apiKey: 'FAKE-1', ok: 'text' }).ok, 'text');
  assert.equal(
    Core.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(Core.errorFingerprint({ name: 'Error', message: 'boom 1' }).length, 64);
  assert.equal(Core.worstStatus([{ status: 'ok' }, { status: 'skip' }]) !== 'ok', true);
  assert.equal(Core.worstStatus([{ status: 'fail' }]), 'fail');
  assert.equal(Core.isValidStatus('warn'), true);
  assert.equal(Core.isValidStatus('bogus'), false);
  assert.equal(Core.gatewayVerdict({ status: 200, text: '{"ok":true}' }).status, 'ok');
  assert.equal(Core.gatewayVerdict({ status: 0, error: 'timeout' }).status, 'fail');
  assert.ok(Core.fetchFailReason({ status: 503 }).includes('503'));
  assert.equal(Core.DEVICE_KEY_NAME_RE.test('machineId'), true);
});

test('регистрация: build.files/asar-ordering/startup230/catch-baseline', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('diagnostics-core2.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('diagnostics-core2.js') < pkg.build.files.indexOf('diagnostics.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('diagnostics-core2.js') >= 0);
  assert.ok(ordering.indexOf('diagnostics-core2.js') < ordering.indexOf('diagnostics.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'diagnostics-core2.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(
    catchBaseline.files['diagnostics-core2.js'] || catchBaseline['diagnostics-core2.js'],
    {
      commentOnly: 0,
      empty: 0,
      promiseEmpty: 0,
    },
  );
});
