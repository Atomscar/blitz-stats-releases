// Blitz Stats — тесты diagnostics-core4.js + diagnostics-core5.js
// (распил порция 3 diagnostics.js 1721->1030): отчёты
// validateReport/buildReport + CHECK_DEFS (core4) и конвейер/
// монитор/журнал (core5) вынесены дословно, API родителя прежний,
// реэкспорт — те же ссылки (===), порядок ключей прежний.
// Запуск: node --test tools/diagnostics-core4.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core4 = requireHere('../diagnostics-core4.js');
const Core5 = requireHere('../diagnostics-core5.js');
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
    'ERROR_REPORT_URL_PLACEHOLDER',
    'MAX_MASTERY_DIAG_BYTES',
    'CHECK_DEFS',
    'validateReport',
    'buildReport',
  ]) {
    assert.equal(D[k], Core4[k], k);
  }
  for (const k of [
    'createErrorReportPipeline',
    'createEventOrderMonitor',
    'createInputJournal',
    'seedRng',
  ]) {
    assert.equal(D[k], Core5[k], k);
  }
  // Внутренняя константа пары модулей в публичный API не добавлена.
  assert.equal('MAX_LOG_TAIL_LINES' in D, false);
  assert.equal(Core4.MAX_LOG_TAIL_LINES, 50);
});

test('core4: buildReport/validateReport ведут себя как до распила', () => {
  const fake = 'FAKE-SECRET-CORE4-1';
  const built = Core4.buildReport({
    kind: 'error',
    version: '2.3.0',
    platform: 'win32',
    arch: 'x64',
    installId: 'a'.repeat(64),
    diagnostics: [
      { id: 'wg-api', title: 'Сервер', status: 'ok', detail: 'ok', checkedAt: '' },
      { id: 'wg-api', title: 'Сервер', status: 'fail', detail: 'token=' + fake, checkedAt: '' },
      { id: 'unknown-id', title: 'X', status: 'ok', detail: 'drop', checkedAt: '' },
    ],
    counters: { battlesSeen: 3, refreshes: 1, errors: 1, uptimeSec: 60 },
    error: { name: 'Error', message: 'boom token=' + fake, stack: 'at x token=' + fake },
    logTail: ['line token=' + fake],
    liveSecrets: [fake],
  });
  assert.equal(built.ok, true);
  assert.ok(!JSON.stringify(built.report).includes(fake));
  assert.equal(built.report.diagnostics.length, 1);
  assert.equal(built.report.diagnostics[0].status, 'fail');
  assert.deepEqual(Core4.validateReport(built.report), []);
  const bad = Core4.validateReport({ kind: 'error', extraTop: 1 });
  assert.ok(bad.includes('extra:extraTop'));
  assert.ok(bad.includes('app'));
  assert.equal(
    Core4.CHECK_DEFS.some((d) => d.id === 'memory'),
    true,
  );
});

test('core4: бросающий getter записи — пропуск + noteSwallowed, без счётчика не падает', () => {
  const badEntry = {};
  Object.defineProperty(badEntry, 'id', {
    get() {
      throw new Error('getter boom');
    },
  });
  const opts = () => ({
    kind: 'work',
    version: '2.3.0',
    platform: 'win32',
    installId: 'a'.repeat(64),
    diagnostics: [badEntry, { id: 'ai', title: 'ИИ', status: 'ok', detail: 'ok', checkedAt: '' }],
    counters: { battlesSeen: 1, refreshes: 1, errors: 0, uptimeSec: 1 },
  });
  const seen = [];
  const prev = globalThis.__blitzNoteSwallowed;
  globalThis.__blitzNoteSwallowed = (e) => seen.push(e?.message);
  try {
    const built = Core4.buildReport(opts());
    assert.equal(built.ok, true);
    assert.deepEqual(
      built.report.diagnostics.map((d) => d.id),
      ['ai'],
    );
    assert.deepEqual(seen, ['getter boom']);
  } finally {
    if (prev === undefined) delete globalThis.__blitzNoteSwallowed;
    else globalThis.__blitzNoteSwallowed = prev;
  }
  // Без зарегистрированного счётчика (юнит/ранний старт) — тот же пропуск.
  delete globalThis.__blitzNoteSwallowed;
  try {
    assert.equal(Core4.buildReport(opts()).ok, true);
  } finally {
    if (prev !== undefined) globalThis.__blitzNoteSwallowed = prev;
  }
});

test('core5: конвейер/монитор/журнал/RNG ведут себя как до распила', async () => {
  const sent = [];
  const items = [];
  const queue = {
    enqueue: (r) => {
      items.push(r);
      return true;
    },
    size: () => items.length,
    flush: async (send) => {
      let n = 0;
      while (items.length) {
        await send(items.shift());
        n += 1;
      }
      return { sent: n, kept: 0 };
    },
  };
  const pipe = Core5.createErrorReportPipeline({
    queue,
    buildReport: async (err, meta) => ({ kind: 'error', msg: err.message, repeats: meta.repeats }),
    sendReport: async (r) => {
      sent.push(r);
      return { ok: true, status: 200 };
    },
    scheduleFlush: () => {},
  });
  assert.equal((await pipe.reportError({ name: 'Error', message: 'boom 42' })).ok, true);
  const suppressed = await pipe.reportError({ name: 'Error', message: 'boom 43' });
  assert.equal(suppressed.ok, false);
  assert.equal(suppressed.suppressed, true);
  assert.equal(sent.length, 1);

  const m = Core5.createEventOrderMonitor({ cap: 10 });
  m.observe('installer-launched', { version: '2.3.0' });
  m.observe('battle-popup', { battleId: 'b1' });
  m.observe('battle-popup', { battleId: 'b1' });
  assert.deepEqual(
    m.violations().map((v) => v.kind),
    ['install-before-verify', 'popup-twice'],
  );
  m.reset();
  assert.deepEqual(m.violations(), []);

  const j = Core5.createInputJournal({ cap: 2, seed: 42 });
  j.record('ipc', 'diag:run', [1, 'x', null]);
  j.record('click', 'btn', []);
  j.record('ipc', 'overflow', []);
  assert.equal(j.entries().length, 2);
  assert.deepEqual(j.entries()[0].args, []);
  assert.equal(j.exportJournal().seed, 42);

  const rng = Core5.seedRng(42);
  const vals = [rng(), rng(), rng()];
  const rng2 = Core5.seedRng(42);
  assert.deepEqual(vals, [rng2(), rng2(), rng2()]);
  assert.ok(vals.every((v) => v >= 0 && v < 1));
});

test('ядра первыми: core4/core5/core3 грузятся без цикла, ленивый validateReport жив', () => {
  const script4 =
    'const Core=require(process.argv[1]);' +
    "const built=Core.buildReport({kind:'work',version:'2.3.0',platform:'win32'," +
    "installId:'a'.repeat(64),diagnostics:[{id:'ai',title:'ИИ',status:'ok',detail:'ok',checkedAt:''}]," +
    'counters:{battlesSeen:1,refreshes:1,errors:0,uptimeSec:1}});' +
    'console.log(JSON.stringify({ok:built.ok,problems:Core.validateReport(built.report)}));';
  const out4 = execFileSync(
    process.execPath,
    ['-e', script4, path.join(SRC, 'diagnostics-core4.js')],
    {
      encoding: 'utf8',
    },
  );
  assert.deepEqual(JSON.parse(out4), { ok: true, problems: [] });

  const script5 =
    'const Core=require(process.argv[1]);' +
    "const m=Core.createEventOrderMonitor({});m.observe('battle-popup',{});" +
    'console.log(JSON.stringify({v:m.violations().length,rng:typeof Core.seedRng(1)()}));';
  const out5 = execFileSync(
    process.execPath,
    ['-e', script5, path.join(SRC, 'diagnostics-core5.js')],
    {
      encoding: 'utf8',
    },
  );
  assert.deepEqual(JSON.parse(out5), { v: 1, rng: 'number' });

  // core3 первым: очередь валидирует ленивым require через реэкспорт
  // родителя — validateReport переехал в core4, цикл не сломан.
  const script3 =
    "const fs=require('node:fs'),os=require('node:os'),path=require('node:path');" +
    "const dir=fs.mkdtempSync(path.join(os.tmpdir(),'diag-core4-first-'));" +
    'const Core=require(process.argv[1]);' +
    "const q=new Core.ReportQueue({filePath:path.join(dir,'q.json')});" +
    "const ok=q.enqueue({kind:'error',error:{message:'minimal'}});" +
    "const bad=q.enqueue({kind:'error',error:{message:'x'},apiKey:'FAKE-1'});" +
    'console.log(JSON.stringify({ok,bad,size:q.size()}));' +
    'fs.rmSync(dir,{recursive:true,force:true});';
  const out3 = execFileSync(
    process.execPath,
    ['-e', script3, path.join(SRC, 'diagnostics-core3.js')],
    {
      encoding: 'utf8',
    },
  );
  assert.deepEqual(JSON.parse(out3), { ok: true, bad: false, size: 1 });
});

test('регистрация: build.files/asar-ordering/startup230/catch-baseline/ratchet', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  for (const f of ['diagnostics-core4.js', 'diagnostics-core5.js']) {
    assert.ok(pkg.build.files.indexOf(f) >= 0, f);
    assert.ok(pkg.build.files.indexOf(f) < pkg.build.files.indexOf('diagnostics.js'), f);
  }
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  for (const f of ['diagnostics-core4.js', 'diagnostics-core5.js']) {
    assert.ok(ordering.indexOf(f) >= 0, f);
    assert.ok(ordering.indexOf(f) < ordering.indexOf('diagnostics.js'), f);
  }
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  for (const f of ['diagnostics-core4.js', 'diagnostics-core5.js']) {
    assert.ok(startup.includes("'" + f + "',"), f);
    assert.ok(startup.indexOf("'" + f + "',") < startup.indexOf("'diagnostics.js',"), f);
  }
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  for (const f of ['diagnostics-core4.js', 'diagnostics-core5.js']) {
    assert.deepEqual(catchBaseline.files[f], { commentOnly: 0, empty: 0, promiseEmpty: 0 }, f);
  }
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
