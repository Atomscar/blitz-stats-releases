// shipped-modules-bx230.test.cjs — BX10 (2.3.0): каждый высылаемый
// модуль после распила имеет прямую поведенческую проверку на
// известных значениях, а не только упоминание в тестах родителя.
// Контроль: ассерты на точных значениях/причинах отказа — мутация
// чистой функции модуля валит тест, а не проходит молча.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DiagSections = require('../diag-sections230.js');
const LiveDiag = require('../live-diag230.js');
const IntegrityCore4 = require('../integrity-core4.js');
const DeltaUpdateCore = require('../delta-update-core230.js');
const DeltaOptsCore = require('../delta-opts-core230.js');
const DeltaBlockmapCore = require('../delta-blockmap-core230.js');
const SelfCheckCore2 = require('../self-check-core2.js');
const SelfCheckCore3 = require('../self-check-core3.js');
const SelfCheckCore4 = require('../self-check-core4.js');
const SelfCheckCore5 = require('../self-check-core5.js');
const SelfCheckCore6 = require('../self-check-core6.js');
const SelfCheckCore7 = require('../self-check-core7.js');
const WidgetStatsText = require('../widget-stats-text.js');
const StabilityChecksum = require('../stability-checksum-core230.js');
const FingerprintDrift = require('../fingerprint-drift.js');
const HotkeysCapture = require('../hotkeys-capture.js');
const HotkeysRegister = require('../hotkeys-register.js');
const ReplayParserCore2 = require('../replay-parser-core2.js');
const ReplayParserCore3 = require('../replay-parser-core3.js');
const ReplayWorker = require('../replay-worker230.js');
const ServerLicenseCore2 = require('../server-license-core2-230.js');
const SectionA3Analytics = require('../section-a3-analytics-core.js');
const SectionA12Medals = require('../section-a12-medals-core230.js');
const IpcValidateCore = require('../ipc-validate-core230.js');
const ReportOutboxIo = require('../report-outbox-io.js');
const ReportGuard = require('../report-guard230.js');
const WgAccuracyExtra = require('../wg-accuracy-extra-core230.js');
const Hotkeys = require('../hotkeys.js');

test('BX10 diag-sections230: нет состояния — не зелёное, выключено — skip', () => {
  assert.equal(DiagSections.screenshotSection(null).status, null);
  assert.equal(DiagSections.screenshotSection({ enabled: false }).status, 'skip');
  assert.equal(DiagSections.mergeVerdict('ok', { status: 'fail' }).status, 'fail');
  assert.equal(DiagSections.cleanSectionText('a  b'), 'a b');
});

test('BX10 live-diag230: пульс считает fail, 200 без ack — не доставлено', () => {
  assert.equal(LiveDiag.pulse([]).state, 'unknown');
  const p = LiveDiag.pulse([
    { id: 'a', state: 'fail' },
    { id: 'b', state: 'ok' },
  ]);
  assert.equal(p.state, 'fail');
  assert.deepEqual(p.counts, { ok: 0, warn: 0, fail: 1, unknown: 1 }); // Ф31: ok без свежести — unknown
  const ack = LiveDiag.ackVerdict(200, 'ok');
  assert.equal(ack.delivered, false);
  assert.equal(ack.reason, 'no-ack');
  assert.equal(
    LiveDiag.coverage([]).every((s) => s.state === 'unknown'),
    true,
  );
});

test('BX10 integrity-core4: crc32 на известном векторе', () => {
  assert.equal(IntegrityCore4.crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(IntegrityCore4.crc32(Buffer.alloc(0)), 0);
});

test('BX10 delta-update-core230: пустой dest — отказ, валидный — .part пути', () => {
  assert.throws(() => DeltaUpdateCore.prepareDeltaPartPaths({ destPath: '' }));
  assert.throws(() => DeltaUpdateCore.prepareDeltaPartPaths(null));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bx10-delta-'));
  try {
    const dest = path.join(dir, 'sub', 'setup.exe');
    const out = DeltaUpdateCore.prepareDeltaPartPaths({ destPath: dest });
    assert.equal(out.partPath, dest + '.part');
    assert.equal(out.partStatePath, dest + '.part.json');
    assert.equal(fs.statSync(path.join(dir, 'sub')).isDirectory(), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BX10 delta-opts-core230: resume-состояние пишется и читается обратно', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bx10-opts-'));
  try {
    const partPath = path.join(dir, 'setup.exe.part');
    const statePath = partPath + '.json';
    fs.writeFileSync(partPath, Buffer.alloc(100));
    const ranges = [
      { start: 0, end: 50 },
      { start: 50, end: 100 },
    ];
    DeltaOptsCore.writeResumeState(fs, statePath, 'sha512-test', 100, ranges, [0]);
    const back = DeltaOptsCore.readResumeState(fs, partPath, statePath, ranges, 'sha512-test', 100);
    assert.deepEqual([...back].sort(), [0]);
    const wrong = DeltaOptsCore.readResumeState(fs, partPath, statePath, ranges, 'other', 100);
    assert.equal(wrong.size, 0);
    assert.throws(() => DeltaOptsCore.ensureRegularPartFile(fs, dir, 'partPath', false));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BX10 delta-blockmap-core230: дубли ключей JSON и форматирование', () => {
  assert.equal(DeltaBlockmapCore.hasDuplicateJsonKeys('{"a":1,"a":2}'), true);
  assert.equal(DeltaBlockmapCore.hasDuplicateJsonKeys('{"a":1,"b":{"a":2}}'), false);
  assert.equal(DeltaBlockmapCore.hasDuplicateJsonKeys(null), false);
  assert.equal(DeltaBlockmapCore.formatBytes(0), '0 Б');
  assert.equal(DeltaBlockmapCore.formatBytes(1048576), '1,0 МБ');
  assert.equal(DeltaBlockmapCore.unquoteYaml('"x"'), 'x');
  assert.deepEqual(DeltaBlockmapCore.splitFlow('"a,b",c'), ['"a,b"', 'c']);
});

test('BX10 self-check-core2: isNum строгий, подпись зависит от статуса проверок', () => {
  assert.equal(SelfCheckCore2.isNum(1), true);
  assert.equal(SelfCheckCore2.isNum(Number.NaN), false);
  assert.equal(SelfCheckCore2.isNum('1'), false);
  const ok = SelfCheckCore2.diagnosticSignature({
    version: '2.3.0',
    checks: [{ id: 'a', status: 'ok' }],
  });
  const bad = SelfCheckCore2.diagnosticSignature({
    version: '2.3.0',
    checks: [{ id: 'a', status: 'fail' }],
  });
  assert.match(ok, /^[0-9a-f]{64}$/);
  assert.notEqual(ok, bad);
  assert.equal(SelfCheckCore2.validateExplanation('текст', (s) => s).ok, false);
});

test('BX10 self-check-core3: roundTo и день снимка на известных значениях', () => {
  assert.equal(SelfCheckCore3.roundTo(1.234, 2), 1.23);
  assert.equal(SelfCheckCore3.snapshotDayMs('2026-12-13'), Date.UTC(2026, 11, 13));
  assert.deepEqual(SelfCheckCore3.detectAnomalies([]), { ok: true, anomalies: [], points: 0 });
});

test('BX10 self-check-core4: мусорные блоки — честные пустые формы', () => {
  assert.equal(SelfCheckCore4.sanitizeTrend(null), null);
  assert.deepEqual(SelfCheckCore4.sanitizeQuests(null), []);
  assert.deepEqual(SelfCheckCore4.sanitizeHistoryChart(null), {
    hasData: false,
    days: [],
    snapshots: 0,
  });
  assert.deepEqual(SelfCheckCore4.sanitizeFarm(null), { note: '', credits: null, topByXp: [] });
});

test('BX10 self-check-core5: контраст чёрный/белый = 21, мусор = null', () => {
  assert.equal(SelfCheckCore5.contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(SelfCheckCore5.contrastRatio('#ffffff', '#ffffff'), 1);
  assert.equal(SelfCheckCore5.contrastRatio('junk', '#ffffff'), null);
  assert.equal(SelfCheckCore5.analyzeLayout([]).status, 'warn'); // Ф31: пусто — не ok
});

test('BX10 self-check-core6: cloneObj только plain-объект, верхний уровень независим', () => {
  assert.equal(SelfCheckCore6.cloneObj(null), null);
  assert.equal(SelfCheckCore6.cloneObj([1, 2]), null);
  const src = { battles: 10 };
  const copy = SelfCheckCore6.cloneObj(src);
  copy.battles = 11;
  assert.equal(src.battles, 10);
  assert.equal(SelfCheckCore6.validateCareer(null, SelfCheckCore6.createValidateContext()), null);
});

test('BX10 self-check-core7: нет входа — все блоки null, не выдуманные цифры', () => {
  const out = SelfCheckCore7.validateSessionDynamics(
    null,
    SelfCheckCore6.createValidateContext(),
    null,
  );
  assert.equal(out.session, null);
  assert.equal(out.daily, null);
  assert.equal(out.recentPerf, null);
  assert.equal(out.dynamics, null);
  assert.equal(typeof out.validateBattleBlock, 'function');
});

test('BX10 widget-stats-text: текст статистики, ник одной строкой, 99,999 не 100', () => {
  const strict = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const pick = (o, ks) => {
    const r = {};
    if (o && typeof o === 'object') for (const k of ks) if (k in o) r[k] = o[k];
    return r;
  };
  const pluralRu = (n, a, b, c) =>
    n % 10 === 1 && n % 100 !== 11
      ? a
      : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
        ? b
        : c;
  const wst = WidgetStatsText.createWidgetStatsText({
    strictCount: (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null),
    strictPct: (v) => (strict(v) != null && v <= 100 ? v : null),
    strictNonNeg: strict,
    pluralRu,
    pick,
  });
  const text = wst.buildStatsText({
    nickname: 'A\nB',
    career: { totalBattles: 1000, winrate: 55.5, avgDamage: 1500 },
  });
  assert.equal(text, 'Blitz Stats — A B\nКарьера: 1 000 боёв · винрейт 55,50% · ср. урон 1 500');
  assert.equal(wst.fmtPctNum(99.999), '99,99');
  assert.equal(wst.fmtPctNum(0.001), '<0,01');
});

test('BX10 stability-checksum-core230: канонический JSON сортирует ключи', () => {
  assert.equal(
    StabilityChecksum.canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }] }),
    '{"a":[2,{"c":3,"d":4}],"b":1}',
  );
  assert.deepEqual(StabilityChecksum.collectWeird({ a: 1 }), { entries: [], unmappable: false });
});

test('BX10 fingerprint-drift: история только хэши, дрейф 0 при том же железе', () => {
  const hashRe = /^[0-9a-f]{64}$/i;
  const diskHashSet = (c) => {
    const s = new Set();
    if (c && typeof c.disk === 'string' && hashRe.test(c.disk)) s.add(c.disk.toLowerCase());
    return s;
  };
  const fd = FingerprintDrift.createFingerprintDrift({
    DISK_ALT_CAP: 8,
    HASH_RE: hashRe,
    matchFingerprints: () => ({ same: true }),
    diskSetsIntersect: (ca, cb) => {
      const a = diskHashSet(ca);
      const b = diskHashSet(cb);
      if (!a.size || !b.size) return null;
      for (const h of a) if (b.has(h)) return true;
      return false;
    },
    diskHashSet,
  });
  const h = 'a'.repeat(64);
  const fp = { components: { board: h, disk: h, uuid: h } };
  const at = Date.UTC(2026, 11, 1);
  const hist = fd.appendFingerprintHistory([], fp, at);
  assert.equal(hist.length, 1);
  assert.equal(fd.appendFingerprintHistory(hist, fp, at + 86400000).length, 1);
  assert.deepEqual(fd.appendFingerprintHistory([], { components: { board: 'SERIAL' } }, at), []);
  const same = fd.weightedDrift(fp, fp, [], at);
  assert.equal(same.score, 1);
  assert.equal(same.level, 'watch'); // Ф31: нет истории — наблюдение
  const changed = fd.weightedDrift(
    fp,
    { components: { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) } },
    [],
    at,
  );
  assert.equal(changed.score, 0);
  assert.deepEqual(changed.changed, ['board', 'disk', 'uuid']);
});

test('BX10 hotkeys-capture: Ctrl+Shift+B захватывается, один модификатор — pending', () => {
  const cap = HotkeysCapture.createHotkeyCapture({
    normalizeAccelerator: Hotkeys.normalizeAccelerator,
    validateAccelerator: Hotkeys.validateAccelerator,
    formatAccelerator: Hotkeys.formatAccelerator,
    platformOf: (p) => p || 'win32',
  });
  const ok = cap.acceleratorFromKeyEvent({ code: 'KeyB', ctrlKey: true, shiftKey: true });
  assert.equal(ok.ok, true);
  assert.match(ok.accelerator, /B$/);
  const pending = cap.acceleratorFromKeyEvent({ code: 'ControlLeft', ctrlKey: true });
  assert.equal(pending.ok, false);
  assert.equal(pending.pending, true);
});

test('BX10 hotkeys-register: валидная комбинация регистрируется в globalShortcut', () => {
  const reg = HotkeysRegister.createHotkeyRegister({
    normalizeAccelerator: Hotkeys.normalizeAccelerator,
    validateAccelerator: Hotkeys.validateAccelerator,
    formatAccelerator: Hotkeys.formatAccelerator,
    DEFAULT_ACCELERATOR: Hotkeys.DEFAULT_ACCELERATOR,
    DEFAULT_VIEW_ACCELERATOR: Hotkeys.DEFAULT_VIEW_ACCELERATOR,
  });
  const registered = [];
  const gs = {
    register: (acc) => {
      registered.push(acc);
      return true;
    },
    unregister: () => {},
    // LB10: register()=true при isRegistered()=false — честный провал,
    // поэтому мок обязан отражать успешную регистрацию.
    isRegistered: (acc) => registered.includes(acc),
  };
  const out = reg.registerHotkeys(
    gs,
    [{ id: 'a', accelerator: 'Control+Shift+B', action: () => {} }],
    {},
  );
  assert.equal(out.a.ok, true);
  assert.equal(registered.length, 1);
  assert.match(registered[0], /B$/);
});

test('BX10 replay-parser-core2: varint, результат и капы на известных значениях', () => {
  const v = ReplayParserCore2.readVarint(Buffer.from([0xac, 0x02]), 0);
  assert.equal(v.value, 300n);
  assert.equal(v.pos, 2);
  assert.equal(ReplayParserCore2.resultRu('win'), 'Победа');
  assert.equal(ReplayParserCore2.resultRu('junk'), 'Неизвестно');
  assert.equal(ReplayParserCore2.asCount(5), 5);
  assert.equal(ReplayParserCore2.asCount(-1), null);
  assert.equal(ReplayParserCore2.mapName(Number.NaN), null);
  assert.equal(ReplayParserCore2.cleanStr('  a\u0000b '), 'ab');
});

test('BX10 replay-parser-core3: пустой battle_results — аномалии, мусор — отказ', () => {
  const empty = ReplayParserCore3.decodeBattleResults(Buffer.alloc(0));
  assert.deepEqual(empty.players, []);
  assert.ok(empty.anomalies.includes('mode-map-id-missing'));
  assert.throws(
    () => ReplayParserCore3.decodeBattleResults(Buffer.from([1, 2, 3])),
    /bad-protobuf/,
  );
});

test('BX10 replay-worker230: не-реплей — честная ошибка, известный хэш пропускается', async () => {
  const bad = await ReplayWorker.handleFast(Buffer.from('not a replay'), 'x.wotreplay', []);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /not-a-replay/);
  const known = await ReplayWorker.handleFast(Buffer.from('not a replay'), 'x.wotreplay', [
    bad.hash,
  ]);
  assert.equal(known.ok, true);
  assert.equal(known.skippedKnown, true);
});

test('BX10 server-license-core2-230: экспорт без токена и импорт мусора — отказы', () => {
  assert.equal(ServerLicenseCore2.exportLicenseFile({}, '/tmp/x', null, null).reason, 'no_token');
  assert.equal(
    ServerLicenseCore2.exportLicenseFile({ fs }, '/tmp/x', null, 'garbage.token').reason,
    'bad_token',
  );
  assert.equal(
    ServerLicenseCore2.importLicenseFile({ fs }, '/tmp/nonexistent-xyz.blitz-license').reason,
    'bad_file',
  );
});

test('BX10 section-a3-analytics-core: белый список свойств, ник/токен не уходят', () => {
  assert.deepEqual(
    SectionA3Analytics.sanitizeAnalyticsProps({ tab: 'session', tier: 10, token: 'x', nick: 'y' }),
    { tab: 'session', tier: 10 },
  );
  assert.equal(SectionA3Analytics.cleanAppVersion('2.3.0'), '2.3.0');
  assert.equal(SectionA3Analytics.cleanAppVersion('2.3.0; rm'), '');
  assert.equal(SectionA3Analytics.anonymousId('not-a-uuid'), 'anonymous');
});

test('BX10 section-a12-medals-core230: медали по OCR, пулемёт — не Pool, отрицание — нет', () => {
  assert.deepEqual(SectionA12Medals.classifyMedalsOcr('Воин, Снайпер').medals, [
    'warrior',
    'camper', // Ф31: снайпер — camper в каталоге
  ]);
  assert.deepEqual(SectionA12Medals.classifyMedalsOcr('пулемёт').medals, []);
  assert.deepEqual(SectionA12Medals.classifyMedalsOcr('не получены: Воин').medals, []);
});

test('BX10 ipc-validate-core230: дневные цели и путь скриншота', () => {
  assert.equal(IpcValidateCore.dailyGoalsError({ targetBattles: 10, targetWinrate: 55 }), null);
  assert.match(IpcValidateCore.dailyGoalsError({}), /не заданы/);
  assert.match(IpcValidateCore.dailyGoalsError({ battles: 5 }), /лишнее поле/);
  assert.equal(IpcValidateCore.scoutPathError('C:\\shots\\a.png'), null);
  assert.match(IpcValidateCore.scoutPathError('\\\\server\\share\\a.png'), /недопустимый путь/); // Ф31
  assert.match(IpcValidateCore.scoutPathError('C:\\shots\\a.exe'), /PNG\/JPG\/WebP/);
});

test('BX10 report-outbox-io: backoff растёт и упирается в кап', () => {
  assert.equal(ReportOutboxIo.backoffMs(0), 60000);
  assert.equal(ReportOutboxIo.backoffMs(2), 120000);
  assert.equal(ReportOutboxIo.backoffMs(100), 3600000);
  assert.equal(ReportOutboxIo.statusOf({ status: 200 }), 200);
  assert.equal(ReportOutboxIo.statusOf(null), 0);
  assert.equal(ReportOutboxIo.strictNum('3'), 3); // Ф31: строковое число канон
  assert.equal(ReportOutboxIo.checkOutboxFile(fs, '/tmp/nonexistent-xyz-outbox.json', 10), 'ok');
});

test('BX10 report-guard230: доставлено только с ack-id, 500 — не доставлено', () => {
  const ok = ReportGuard.receiverAckVerdict(200, '{"ok":true,"id":"x"}');
  assert.equal(ok.delivered, true);
  assert.equal(ok.ackId, 'x');
  const bad = ReportGuard.receiverAckVerdict(500, '');
  assert.equal(bad.delivered, false);
  assert.equal(bad.reason, 'http-500');
  assert.equal(
    ReportGuard.sanitizeMasteryDiag(null, (s) => s),
    null,
  );
});

test('BX10 wg-accuracy-extra-core230: строгие числа, ключ дедупа, возраст данных', () => {
  assert.equal(WgAccuracyExtra.num('3'), 3);
  assert.equal(WgAccuracyExtra.num('x'), null);
  assert.equal(WgAccuracyExtra.counter(2), 2);
  assert.equal(WgAccuracyExtra.counter(2.7), null);
  assert.equal(WgAccuracyExtra.counter(-1), null);
  assert.equal(WgAccuracyExtra.replayDedupKey({ arenaId: '007' }), 'arena|7');
  const now = Date.UTC(2026, 11, 13, 12);
  const badge = WgAccuracyExtra.dataAgeBadge(now - 5 * 60000, now);
  assert.equal(badge.ageMs, 300000);
  assert.equal(badge.stale, false);
  assert.equal(badge.label, 'данные сервера: 5 мин назад');
});
