// Blitz Stats — тесты diagnostics-core3.js (распил порция 2
// diagnostics.js 2249->1721): дедуп/гейт/супрессор/очередь
// error-отчётов и их константы вынесены дословно, API родителя
// прежний, реэкспорт — те же ссылки (===), порядок ключей прежний.
// Запуск: node --test tools/diagnostics-core3.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../diagnostics-core3.js');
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
    'MAX_QUEUE',
    'MAX_REPORT_BYTES',
    'ERROR_DEDUP_WINDOW_MS',
    'ERROR_REPORT_MAX_PER_HOUR',
    'ERROR_LOG_REPEAT_MS',
    'FLUSH_BACKOFF_BASE_MS',
    'FLUSH_BACKOFF_MAX_MS',
    'ErrorReportDeduper',
    'ReportFlushGate',
    'LogRepeatSuppressor',
    'ReportQueue',
  ]) {
    assert.equal(D[k], Core[k], k);
  }
  // Внутренняя константа пары модулей в публичный API не добавлена.
  assert.equal('ERROR_DEDUP_MAX_ENTRIES' in D, false);
  assert.equal(Core.ERROR_DEDUP_MAX_ENTRIES, 200);
});

test('ядро: дедуп/гейт/супрессор ведут себя как до распила', () => {
  let now = 1000000;
  const dd = new Core.ErrorReportDeduper({ now: () => now, windowMs: 60000, maxPerHour: 2 });
  const err = { name: 'Error', message: 'boom 42' };
  assert.equal(dd.consider(err).send, true);
  assert.equal(dd.consider(err).send, false);
  now += 61000;
  const again = dd.consider(err);
  assert.equal(again.send, true);
  assert.equal(again.repeats, 1);
  assert.equal(dd.consider({ message: 'fatal one' }, { fatal: true }).send, true);

  let gnow = 2000000;
  const gate = new Core.ReportFlushGate({ now: () => gnow });
  assert.equal(gate.canFlush(), true);
  assert.equal(gate.noteFailure(), Core.FLUSH_BACKOFF_BASE_MS);
  assert.equal(gate.canFlush(), false);
  gnow += Core.FLUSH_BACKOFF_BASE_MS + 1;
  assert.equal(gate.canFlush(), true);
  gate.noteSuccess();
  assert.equal(gate.retryInMs(), 0);

  let snow = 3000000;
  const sup = new Core.LogRepeatSuppressor({ now: () => snow, windowMs: 60000 });
  assert.deepEqual(sup.consider('ERROR', 'boom token=FAKE-SECRET-1'), {
    write: true,
    suppressed: 0,
  });
  assert.equal(sup.consider('ERROR', 'boom token=FAKE-SECRET-1').write, false);
  assert.equal(sup.consider('FATAL', 'crash').write, true);
  snow += 61000;
  const expired = sup.flushExpired();
  assert.equal(expired.length, 1);
  assert.ok(!expired[0].msg.includes('FAKE-SECRET-1'));
});

test('ядро: очередь пишет/читает/флашит, секретный отчёт не принимает', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-core3-'));
  try {
    const q = new Core.ReportQueue({ filePath: path.join(dir, 'queue.json'), max: 3 });
    const built = D.buildReport({
      kind: 'error',
      version: '2.3.0',
      platform: 'win32',
      installId: 'a'.repeat(64),
      diagnostics: [],
      error: { name: 'Error', message: 'boom' },
    });
    assert.equal(built.ok, true);
    const good = built.report;
    assert.equal(q.enqueue(good), true);
    assert.equal(q.enqueue({ kind: 'error', error: { message: 'x' }, apiKey: 'FAKE-1' }), false);
    assert.equal(q.size(), 1);
    const sent = [];
    const res = await q.flush(async (r) => {
      sent.push(r.kind);
      return { ok: true, status: 200 };
    });
    assert.equal(res.sent, 1);
    assert.deepEqual(sent, ['error']);
    assert.equal(q.size(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ядро первым: ленивый validateReport из родителя без цикла загрузки', () => {
  const script =
    "const fs=require('node:fs'),os=require('node:os'),path=require('node:path');" +
    "const dir=fs.mkdtempSync(path.join(os.tmpdir(),'diag-core3-first-'));" +
    'const Core=require(process.argv[1]);' +
    "const q=new Core.ReportQueue({filePath:path.join(dir,'q.json')});" +
    "const ok=q.enqueue({kind:'error',error:{message:'minimal'}});" +
    'console.log(JSON.stringify({ok,size:q.size()}));' +
    'fs.rmSync(dir,{recursive:true,force:true});';
  const out = execFileSync(
    process.execPath,
    ['-e', script, path.join(SRC, 'diagnostics-core3.js')],
    {
      encoding: 'utf8',
    },
  );
  assert.deepEqual(JSON.parse(out), { ok: true, size: 1 });
});

test('регистрация: build.files/asar-ordering/startup230/catch-baseline', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('diagnostics-core3.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('diagnostics-core3.js') < pkg.build.files.indexOf('diagnostics.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('diagnostics-core3.js') >= 0);
  assert.ok(ordering.indexOf('diagnostics-core3.js') < ordering.indexOf('diagnostics.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'diagnostics-core3.js',"));
  assert.ok(startup.indexOf("'diagnostics-core3.js',") < startup.indexOf("'diagnostics.js',"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['diagnostics-core3.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  // порция 4: diagnostics.js 569 <= 600, grandfathered убрана.
  assert.ok(
    ratchet.grandfathered['diagnostics.js'] === undefined ||
      ratchet.grandfathered['diagnostics.js'] > 600,
    'grandfathered только для >600: diagnostics.js',
  ); // фаза32: cap в baseline
});
