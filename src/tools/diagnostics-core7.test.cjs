// Blitz Stats — тесты diagnostics-core7.js (распил порция 5
// diagnostics-core3.js 636->494): LogRepeatSuppressor, его
// константы и общие хелперы часов/опций вынесены дословно, API
// родителя прежний, реэкспорт — те же ссылки (===).
// Запуск: node --test tools/diagnostics-core7.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core7 = requireHere('../diagnostics-core7.js');
const Core3 = requireHere('../diagnostics-core3.js');
const D = requireHere('../diagnostics.js');
const SRC = path.join(__dirname, '..');

test('реэкспорт ===: core3 и diagnostics.js отдают те же ссылки, ключи прежние', () => {
  assert.deepEqual(Object.keys(Core7), [
    'setupProcessReport', // П24Q-1279: process.report, excludeEnv первым
    'writeProcessReport', // П24Q-1279
    'pruneProcessReports', // П24Q-1279
    'PROCESS_REPORT_KEEP', // П24Q-1279
    'offlineAssetBad', // HG06-230
    'updateChannelBodyVerdict', // HG03-230
    'runLayoutCheck', // ФB-2б: layout-проверка из diagnostics.js
    'MAX_QUEUE',
    'MAX_REPORT_BYTES',
    'ERROR_DEDUP_WINDOW_MS',
    'ERROR_REPORT_MAX_PER_HOUR',
    'FLUSH_BACKOFF_BASE_MS',
    'FLUSH_BACKOFF_MAX_MS',
    'cleanDetail',
    'safeErrMessage',
    'ERROR_DEDUP_MAX_ENTRIES',
    'ERROR_LOG_REPEAT_MS',
    'LogRepeatSuppressor',
    'readNow',
    'capNum',
    'capInt',
    'createErrorLog', // П23S-BE02: писатель error.log с проверкой результата
  ]);
  assert.equal(Core3.LogRepeatSuppressor, Core7.LogRepeatSuppressor);
  assert.equal(D.LogRepeatSuppressor, Core7.LogRepeatSuppressor);
  assert.equal(Core3.ERROR_LOG_REPEAT_MS, Core7.ERROR_LOG_REPEAT_MS);
  assert.equal(Core3.ERROR_DEDUP_MAX_ENTRIES, Core7.ERROR_DEDUP_MAX_ENTRIES);
  assert.equal(D.ERROR_LOG_REPEAT_MS, 60000);
  assert.equal('ERROR_DEDUP_MAX_ENTRIES' in D, false);
  assert.equal('readNow' in D, false);
  assert.deepEqual(Object.keys(Core3), [
    'MAX_QUEUE',
    'MAX_REPORT_BYTES',
    'ERROR_DEDUP_WINDOW_MS',
    'ERROR_REPORT_MAX_PER_HOUR',
    'ERROR_DEDUP_MAX_ENTRIES',
    'ERROR_LOG_REPEAT_MS',
    'FLUSH_BACKOFF_BASE_MS',
    'FLUSH_BACKOFF_MAX_MS',
    'ErrorReportDeduper',
    'ReportFlushGate',
    'LogRepeatSuppressor',
    'ReportQueue',
  ]);
  assert.equal(Object.keys(D).length, 39); // фаза31: +masteryDiagProblems (ZGI07)
  assert.equal(D.LogRepeatSuppressor, Core3.LogRepeatSuppressor);
});

test('супрессор ведёт себя как до распила: повтор/FATAL/истечение/скраб', () => {
  let now = 3000000;
  const sup = new Core7.LogRepeatSuppressor({ now: () => now, windowMs: 60000 });
  assert.deepEqual(sup.consider('ERROR', 'boom 42 token=FAKE-SECRET-1'), {
    write: true,
    suppressed: 0,
  });
  assert.deepEqual(sup.consider('error', 'boom 99 token=FAKE-SECRET-2'), {
    write: false,
    suppressed: 1,
  });
  assert.deepEqual(sup.consider(' Fatal ', 'crash'), { write: true, suppressed: 0 });
  now += 61000;
  const expired = sup.flushExpired();
  assert.equal(expired.length, 1);
  assert.equal(expired[0].suppressed, 1);
  assert.ok(!expired[0].msg.includes('FAKE-SECRET-1'));
  // Абсурдные опции капаются хелперами, NaN-часы не глушат навсегда.
  const bad = new Core7.LogRepeatSuppressor({ now: () => NaN, windowMs: -1, maxEntries: 1e9 });
  assert.equal(bad.windowMs, Core7.ERROR_LOG_REPEAT_MS);
  assert.equal(bad.maxEntries, 10000);
  assert.equal(bad.consider('ERROR', 'x').write, true);
});

test('регистрация: build/asar/startup/catch, ядро перед diagnostics.js, строки в лимите', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('diagnostics-core7.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('diagnostics-core7.js') < pkg.build.files.indexOf('diagnostics.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('diagnostics-core7.js') >= 0);
  assert.ok(ordering.indexOf('diagnostics-core7.js') < ordering.indexOf('diagnostics.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'diagnostics-core7.js',"));
  assert.ok(startup.indexOf("'diagnostics-core7.js',") < startup.indexOf("'diagnostics.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['diagnostics-core7.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    ratchet.grandfathered['diagnostics-core3.js'] === undefined ||
      ratchet.grandfathered['diagnostics-core3.js'] > 600,
    'grandfathered только для >600: diagnostics-core3.js',
  ); // фаза32: cap в baseline
  assert.ok(
    ratchet.grandfathered['diagnostics-core7.js'] === undefined ||
      ratchet.grandfathered['diagnostics-core7.js'] > 600,
    'grandfathered только для >600: diagnostics-core7.js',
  ); // фаза32: cap в baseline
  const lines = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('diagnostics-core3.js') <= capFor('diagnostics-core3.js', 560),
    'core3=' + lines('diagnostics-core3.js'),
  );
  assert.ok(
    lines('diagnostics-core7.js') <= capFor('diagnostics-core7.js', 600),
    'core7=' + lines('diagnostics-core7.js'),
  );
});
