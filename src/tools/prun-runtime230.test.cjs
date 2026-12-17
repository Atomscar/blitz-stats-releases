'use strict';
/*
 * prun-runtime230.test.cjs — ПRUN1/5/8-230 (волна RUNTIME/PERF).
 * Синтетический MDMP строится здесь же (реальный дамп — Windows),
 * HAR — с фейковыми секретами, бюджеты — на известных значениях,
 * compat/size-limit — по реальным деревьям renderer и веба.
 */
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const Minidump = require('./minidump230.cjs');
const Budgets = require('./desktop-budgets230.cjs');
const Har = require('./har-compat230.cjs');
const Tracing = require('../content-tracing230.js');

const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');

// --- синтетический MDMP: SystemInfo + ModuleList(RSDS) + Exception + ThreadList
function buildMinidump() {
  const chunks = [];
  let offset = 0;
  const push = (buf) => {
    const at = offset;
    chunks.push(buf);
    offset += buf.length;
    return at;
  };
  const header = Buffer.alloc(32);
  push(header);
  const dirAt = offset;
  push(Buffer.alloc(4 * 12));
  const mdString = (s) => {
    const body = Buffer.from(s, 'utf16le');
    const b = Buffer.alloc(4 + body.length + 2);
    b.writeUInt32LE(body.length, 0);
    body.copy(b, 4);
    return b;
  };
  const nameAt = push(mdString('C:\\Program Files\\Blitz Stats\\Blitz Stats.exe'));
  const csdAt = push(mdString('Service Pack 0'));
  const pdb = Buffer.from('C:\\symbols\\blitz.pdb\0', 'utf8');
  const cv = Buffer.alloc(24 + pdb.length);
  cv.write('RSDS', 0, 'ascii');
  // GUID bytes: d1=0x11223344 LE, d2=0x5566, d3=0x7788, rest 99aabbccddeeff00
  Buffer.from('443322116655887799aabbccddeeff00', 'hex').copy(cv, 4);
  cv.writeUInt32LE(3, 20); // age
  pdb.copy(cv, 24);
  const cvAt = push(cv);

  const sys = Buffer.alloc(56);
  sys.writeUInt16LE(9, 0); // PROCESSOR_ARCHITECTURE_AMD64
  sys.writeUInt8(8, 6); // processors
  sys.writeUInt32LE(10, 8);
  sys.writeUInt32LE(0, 12);
  sys.writeUInt32LE(22631, 16);
  sys.writeUInt32LE(2, 20); // VER_PLATFORM_WIN32_NT
  sys.writeUInt32LE(csdAt, 24);
  const sysAt = push(sys);

  const modList = Buffer.alloc(4 + 108);
  modList.writeUInt32LE(1, 0);
  modList.writeBigUInt64LE(0x7ff600000000n, 4);
  modList.writeUInt32LE(0x500000, 12);
  modList.writeUInt32LE(0xdeadbeef, 16);
  modList.writeUInt32LE(1700000000, 20);
  modList.writeUInt32LE(nameAt, 24);
  modList.writeUInt32LE(cv.length, 4 + 76);
  modList.writeUInt32LE(cvAt, 4 + 80);
  const modAt = push(modList);

  const exc = Buffer.alloc(168);
  exc.writeUInt32LE(4242, 0);
  exc.writeUInt32LE(0xc0000005, 8); // access violation
  exc.writeBigUInt64LE(0x7ff600001234n, 24);
  const excAt = push(exc);

  const threads = Buffer.alloc(4 + 48);
  threads.writeUInt32LE(1, 0);
  threads.writeUInt32LE(4242, 4);
  threads.writeBigUInt64LE(0x100000n, 4 + 16);
  threads.writeBigUInt64LE(0x200000n, 4 + 24);
  threads.writeUInt32LE(8192, 4 + 32);
  threads.writeUInt32LE(1232, 4 + 40);
  const thrAt = push(threads);

  header.writeUInt32LE(0x504d444d, 0); // MDMP
  header.writeUInt32LE(0xa793, 4);
  header.writeUInt32LE(4, 8);
  header.writeUInt32LE(dirAt, 12);
  header.writeUInt32LE(1700000100, 20);
  const dir = chunks[1];
  const streams = [
    [7, sys.length, sysAt],
    [4, modList.length, modAt],
    [6, exc.length, excAt],
    [3, threads.length, thrAt],
  ];
  streams.forEach(([type, size, rva], i) => {
    dir.writeUInt32LE(type, i * 12);
    dir.writeUInt32LE(size, i * 12 + 4);
    dir.writeUInt32LE(rva, i * 12 + 8);
  });
  return Buffer.concat(chunks);
}

test('ПRUN1: парсер MDMP — модули, RSDS debug_id, исключение, потоки, система', () => {
  const parsed = Minidump.parseMinidump(buildMinidump());
  assert.equal(parsed.ok, true, parsed.problems.join('; '));
  assert.equal(parsed.modules.length, 1);
  assert.equal(parsed.modules[0].name.endsWith('Blitz Stats.exe'), true);
  // GUID 11223344-5566-7788-99aa-bbccddeeff00 + age 3, Breakpad-форма.
  assert.equal(parsed.modules[0].debugId, '112233445566778899AABBCCDDEEFF003');
  assert.equal(parsed.exception.code, '0xc0000005');
  assert.equal(parsed.exception.threadId, 4242);
  assert.equal(parsed.threads.length, 1);
  assert.equal(parsed.systemInfo.processorArch, 9);
  assert.equal(parsed.systemInfo.buildNumber, 22631);
  const layout = Minidump.symbolLayout(parsed.modules);
  assert.deepEqual(layout.problems, []);
  assert.equal(
    layout.entries[0].relativePath,
    'blitz.pdb/112233445566778899AABBCCDDEEFF003/blitz.pdb.sym',
  );
});

test('ПRUN1: битый/пустой дамп и чужая версия Electron — красный, не зелёный', () => {
  assert.equal(Minidump.parseMinidump(Buffer.from('nope')).ok, false);
  assert.equal(Minidump.parseMinidump(Buffer.alloc(64)).ok, false);
  const dump = buildMinidump();
  const noStack = Minidump.evidenceManifest({
    dumpBuf: dump,
    electronVersion: '45.7.0',
    packageElectronVersion: '45.7.0',
    stackwalkText: '',
  });
  assert.equal(noStack.ok, false);
  assert.match(noStack.problems.join(' '), /stackwalk/);
  const wrongVer = Minidump.evidenceManifest({
    dumpBuf: dump,
    electronVersion: '44.0.0',
    packageElectronVersion: '45.7.0',
    stackwalkText: '0 Blitz Stats.exe!main',
  });
  assert.equal(wrongVer.ok, false);
  assert.match(wrongVer.problems.join(' '), /чужой версии/);
  const symPath = 'blitz.pdb/112233445566778899AABBCCDDEEFF003/blitz.pdb.sym';
  const noSymbols = Minidump.evidenceManifest({
    dumpBuf: dump,
    electronVersion: '45.7.0',
    packageElectronVersion: '45.7.0',
    stackwalkText: '0 Blitz Stats.exe!main',
  });
  assert.equal(noSymbols.ok, false, 'без .sym в bundle не зелёный');
  assert.match(noSymbols.problems.join(' '), /символ не в evidence bundle/);
  const good = Minidump.evidenceManifest({
    dumpBuf: dump,
    electronVersion: '45.7.0',
    packageElectronVersion: '45.7.0',
    stackwalkText: '0 Blitz Stats.exe!main (C:\\Users\\ivan\\app)',
    symbolFiles: [
      { path: symPath, sha256: 'a'.repeat(64), debugId: '112233445566778899AABBCCDDEEFF003' },
    ],
  });
  assert.equal(good.ok, true, good.problems.join('; '));
  assert.ok(good.files.includes('symbols/' + symPath));
  assert.match(good.dumpSha256, /^[0-9a-f]{64}$/);
  assert.equal(
    Minidump.scrubStackwalk('C:\\Users\\ivan\\x application_id=abc123'),
    'C:\\Users\\<user>\\x application_id=<redacted>',
  );
});

test('ПRUN1/A15: .sym с чужим MODULE debug_id красный, bundle пишется на диск', () => {
  const dump = buildMinidump();
  const symPath = 'blitz.pdb/112233445566778899AABBCCDDEEFF003/blitz.pdb.sym';
  const symBytes = Buffer.from(
    'MODULE windows x86_64 112233445566778899AABBCCDDEEFF003 blitz.pdb\n' +
      'FUNC 1000 1000 0 blitz_main\n',
    'utf8',
  );
  const foreign = Minidump.evidenceManifest({
    dumpBuf: dump,
    electronVersion: '45.7.0',
    packageElectronVersion: '45.7.0',
    stackwalkText: '0 Blitz Stats.exe!blitz_main',
    symbolFiles: [{ path: symPath, sha256: 'a'.repeat(64), debugId: 'DEADBEEF' }],
  });
  assert.equal(foreign.ok, false);
  assert.match(foreign.problems.join(' '), /чужой сборки/);
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-evidence-'));
  try {
    const manifest = Minidump.writeEvidenceBundle(dir, {
      dumpBuf: dump,
      electronVersion: '45.7.0',
      packageElectronVersion: '45.7.0',
      stackwalkText: '0 Blitz Stats.exe!blitz_main Bearer abcdefgh12345678',
      symbolFiles: [{ path: symPath, bytes: symBytes }],
    });
    assert.equal(manifest.ok, true, manifest.problems.join('; '));
    for (const f of ['minidump.dmp', 'stackwalk.txt', 'electron-version.txt', 'manifest.json'])
      assert.ok(fs.existsSync(path.join(dir, f)), f + ' в bundle');
    assert.ok(fs.existsSync(path.join(dir, 'symbols', ...symPath.split('/'))));
    const sw = fs.readFileSync(path.join(dir, 'stackwalk.txt'), 'utf8');
    assert.doesNotMatch(sw, /abcdefgh12345678/);
    const collected = Minidump.collectSymbolFiles(path.join(dir, 'symbols'));
    assert.equal(collected[0].debugId, '112233445566778899AABBCCDDEEFF003');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ПRUN5: перцентили nearest-rank и вердикты на известных значениях', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(Budgets.percentile(hundred, 95).value, 95);
  assert.equal(Budgets.percentile(hundred, 99).value, 99);
  assert.equal(Budgets.percentile([5], 95).value, 5);
  assert.equal(Budgets.percentile([1, 'x', NaN], 95).invalid, 2);
  assert.equal(Budgets.minSamplesFor(95), 20);
  assert.equal(Budgets.minSamplesFor(99), 100);
  const ipc = Budgets.byId('desktop.ipcP99');
  // 50 проб для p99 — хвост не доказан, красный даже при малых значениях.
  assert.equal(Budgets.budgetVerdict(hundred.slice(0, 50), ipc).ok, false);
  assert.equal(
    Budgets.budgetVerdict(
      hundred.map(() => 10),
      ipc,
    ).ok,
    true,
  );
  assert.equal(
    Budgets.budgetVerdict(
      hundred.map(() => 60),
      ipc,
    ).ok,
    false,
  );
  assert.equal(Budgets.validateDesktopBudgets().ok, true);
  assert.deepEqual(Budgets.sizeDelta(1000, 1040, 5).deltaPct, 4);
  assert.equal(Budgets.sizeDelta(1000, 1060, 5).ok, false);
  assert.equal(Budgets.sizeDelta(0, 10, 5).ok, false);
  assert.equal(Budgets.parseLimit('6.5 KB'), 6500);
  assert.equal(Budgets.parseLimit('мусор'), null);
});

test('ПRUN5: size-limit веба по реальному дереву (brotli-семантика)', () => {
  const verdict = Budgets.checkSizeLimit(WEB);
  assert.equal(verdict.ok, true, verdict.problems.join('; '));
  assert.ok(verdict.entries.length >= 40, 'записей: ' + verdict.entries.length);
});

const FAKE_HAR = {
  log: {
    entries: [
      {
        request: {
          method: 'GET',
          url: 'https://api.worldoftanks.eu/wotb/account/info/?application_id=FAKEKEY1234567890&account_id=123',
          headers: [{ name: 'Authorization', value: 'Bearer FAKE-TOKEN-123456' }],
          queryString: [
            { name: 'application_id', value: 'FAKEKEY1234567890' },
            { name: 'account_id', value: '123' },
          ],
          cookies: [{ name: 'session', value: 'FAKE-COOKIE-123456' }],
        },
        response: {
          status: 200,
          headers: [{ name: 'Set-Cookie', value: 'x=FAKE-COOKIE-123456' }],
          content: {
            text: JSON.stringify({ status: 'ok', data: { wins: 10 }, token: 'FAKE-BODY-TOKEN-1' }),
          },
        },
      },
    ],
  },
};

test('ПRUN8: HAR scrub вырезает все секреты, сканер остатка чист', () => {
  assert.ok(Har.scanHarSecrets(FAKE_HAR).length >= 3, 'исходный HAR грязный');
  const { har, redactions } = Har.scrubHar(FAKE_HAR);
  assert.deepEqual(Har.scanHarSecrets(har), []);
  const text = JSON.stringify(har);
  assert.equal(text.includes('FAKEKEY'), false);
  assert.equal(text.includes('FAKE-TOKEN'), false);
  assert.equal(text.includes('FAKE-COOKIE'), false);
  assert.equal(text.includes('FAKE-BODY'), false);
  assert.ok(redactions.params >= 2 && redactions.headers >= 2 && redactions.cookies >= 1);
  // Оригинал не мутирован, account_id (не секрет) сохранён.
  assert.equal(JSON.stringify(FAKE_HAR).includes('FAKEKEY'), true);
  assert.equal(text.includes('account_id=123'), true);
});

test('ПRUN8: HAR replay сверяет статус/тело, грязный HAR запрещён', async () => {
  const { har } = Har.scrubHar(FAKE_HAR);
  const good = await Har.replayHar(har, async () => ({
    status: 200,
    json: { status: 'ok', data: { wins: 10 }, token: '<redacted>' },
  }));
  assert.equal(good.ok, true, good.problems.join('; '));
  const bad = await Har.replayHar(har, async () => ({
    status: 500,
    json: { status: 'error' },
  }));
  assert.equal(bad.ok, false);
  const dirty = await Har.replayHar(FAKE_HAR, async () => ({ status: 200, json: {} }));
  assert.equal(dirty.ok, false);
  assert.match(dirty.problems.join(' '), /секретами/);
  assert.equal((await Har.replayHar({ log: { entries: [] } }, async () => ({}))).ok, false);
});

test('ПRUN8: compat-гейт — новее пола без guard красный, с guard и в полу зелёный', () => {
  const bad = Har.compatScan([{ path: 'x.js', text: 'const r = Promise.withResolvers();' }]);
  assert.equal(bad.ok, false);
  const guarded = Har.compatScan([
    {
      path: 'x.js',
      text: 'if (typeof Promise.withResolvers === "function") Promise.withResolvers();',
    },
  ]);
  assert.equal(guarded.ok, true, guarded.problems.join('; '));
  const inFloor = Har.compatScan([
    { path: 'x.js', text: 'const c = structuredClone(o); Object.hasOwn(o, "a");' },
  ]);
  assert.equal(inFloor.ok, true);
  const inComment = Har.compatScan([
    { path: 'x.js', text: '// Promise.withResolvers в комментарии\nconst s = "Temporal.now";' },
  ]);
  assert.equal(inComment.ok, true, inComment.problems.join('; '));
});

test('ПRUN8: compat-гейт по реальным renderer и вебу', () => {
  for (const root of [path.join(SRC, 'renderer'), WEB]) {
    const files = fs
      .readdirSync(root)
      .filter((f) => f.endsWith('.js') && !f.endsWith('.min.js'))
      .map((f) => ({ path: f, text: fs.readFileSync(path.join(root, f), 'utf8') }));
    assert.ok(files.length >= 40, root + ': файлов ' + files.length);
    const verdict = Har.compatScan(files);
    assert.equal(verdict.ok, true, root + ': ' + verdict.problems.join('; '));
  }
});

test('ПRUN8: throttling-матрица — модель на известных значениях, offline не 0', () => {
  const slow = Har.THROTTLE_PROFILES.find((p) => p.id === 'slow-3g');
  // 400 мс RTT + 50000 байт * 8 / 400 кбит/с = 400 + 1000 = 1400 мс.
  assert.equal(Har.transferMs(slow, 50000), 1400);
  const offline = Har.THROTTLE_PROFILES.find((p) => p.id === 'offline');
  assert.equal(Har.transferMs(offline, 100), Infinity);
  const matrix = Har.throttlingMatrix([{ id: 'wg-stats', bytes: 50000 }], 10000);
  assert.equal(matrix.ok, true, matrix.problems.join('; '));
  assert.equal(matrix.rows.length, 5);
  const tight = Har.throttlingMatrix([{ id: 'wg-stats', bytes: 50000 }], 1000);
  assert.equal(tight.ok, false);
});

test('ПRUN8: contentTracing план/валидация/scrub + регистрация в диагностике', () => {
  const plan = Tracing.tracingPlan({ seconds: 9999, categories: ['ipc', 'мусор'] });
  assert.equal(plan.seconds, Tracing.MAX_TRACE_SECONDS);
  assert.deepEqual(plan.startOptions.included_categories, ['ipc']);
  const trace = {
    traceEvents: [
      { name: 'RunTask', cat: 'toplevel', ph: 'X', ts: 1000, dur: 50 },
      { name: 'IPC', cat: 'ipc', ph: 'X', ts: 2000, dur: 10 },
    ],
  };
  assert.equal(Tracing.validateTrace(trace, 1000).ok, true);
  assert.equal(Tracing.validateTrace({ traceEvents: [] }).ok, false);
  assert.equal(Tracing.validateTrace('не json').ok, false);
  const dirty = JSON.stringify({
    traceEvents: [
      { name: 'x', cat: 'ipc', ts: 1, args: { url: 'a?application_id=FAKEKEY123456' } },
    ],
  });
  assert.equal(Tracing.validateTrace(dirty).ok, false);
  assert.equal(Tracing.hasSecretPattern(Tracing.scrubTraceText(dirty)), false);
  // Регистрация shipped-модуля: build.files + asar-ordering + diagnostics.
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('content-tracing230.js'), true);
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('content-tracing230.js'), true);
  const diag = require('../diagnostics.js');
  assert.equal(diag.ContentTracing230, Tracing);
  for (const f of ['content-tracing230.js', 'diagnostics.js', 'startup230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк'); // фаза32
  }
  const mainLines = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8').split('\n').length - 1;
  assert.ok(mainLines <= capFor('main.js'), 'main не вырос сверх cap: ' + mainLines); // фаза32
});

test('KPR1-TR: colon/JSON-формы секретов скрываются и видны валидатору', () => {
  const synth = 'syntheticvalue123';
  const forms = [
    'password: ' + synth,
    '"token":"' + synth + '"',
    'api_key: ' + synth,
    '"apiKey": "' + synth + '"',
    'accessToken: ' + synth,
    'Authorization: Bearer ' + synth,
    'cookie: a=' + synth + '; b=2',
  ];
  for (const form of forms) {
    const scrubbed = Tracing.scrubTraceText(form);
    assert.equal(scrubbed.includes(synth), false, form);
    assert.equal(Tracing.hasSecretPattern(form), true, form);
    assert.equal(Tracing.hasSecretPattern(scrubbed), false, scrubbed);
  }
  // Секрет в args события: трейс не валиден как evidence.
  const dirty = {
    traceEvents: [{ name: 'x', cat: 'v8', ph: 'X', ts: 1, args: { password: synth } }],
  };
  assert.equal(Tracing.validateTrace(dirty).ok, false);
  // Анти-вакуум: голый key (клавиша) и чистый трейс не страдают.
  const clean = {
    traceEvents: [{ name: 'x', cat: 'v8', ph: 'X', ts: 1, args: { key: 'Enter' } }],
  };
  assert.equal(Tracing.validateTrace(clean).ok, true);
  assert.equal(Tracing.scrubTraceText('{"key":"Enter"}'), '{"key":"Enter"}');
});
