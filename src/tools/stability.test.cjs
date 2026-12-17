// stability.test.cjs — 2.2.8 раздел А2: краш-лестница (18/19), rollout
// (22), единый лог (24), kill-switch флаги (28), краш-дампы (31),
// checksum (37), HiDPI (41). Свежие данные, без сети и Electron.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stability.js');

test('18: recoveryDecision — краш перезагружает с backoff, лимит ведёт в диалог', () => {
  assert.deepEqual(S.recoveryDecision('crashed', 0), { action: 'reload', delayMs: 1000 });
  assert.deepEqual(S.recoveryDecision('oom', 1), { action: 'reload', delayMs: 3000 });
  assert.deepEqual(S.recoveryDecision('crashed', 2), { action: 'reload', delayMs: 8000 });
  assert.equal(S.recoveryDecision('crashed', 3).action, 'dialog');
  assert.equal(S.recoveryDecision('clean-exit', 0).action, 'ignore');
  assert.equal(S.recoveryDecision('killed', 0).action, 'ignore');
  assert.equal(S.recoveryDecision('weird', 0).action, 'dialog');
});

test('19: краш-луп — 3 краша за 10 мин выставляют одноразовый hwDisable', () => {
  const t0 = 1_700_000_000_000;
  let r = S.recordCrash(null, t0);
  assert.equal(r.loop, false);
  r = S.recordCrash(r.marker, t0 + 60_000);
  assert.equal(r.loop, false);
  r = S.recordCrash(r.marker, t0 + 120_000);
  assert.equal(r.loop, true);
  assert.equal(r.marker.hwDisablePending, true);
  // Одноразово: первый старт потребляет, второй — уже с ускорением.
  const c1 = S.consumeHwDisable(r.marker, t0 + 180_000);
  assert.equal(c1.disable, true);
  assert.equal(c1.marker.hwDisablePending, false);
  assert.equal(c1.marker.hwDisableUsedAt, t0 + 180_000);
  assert.equal(S.consumeHwDisable(c1.marker, t0 + 240_000).disable, false);
});

test('19: старые краши вне окна не считаются, битый маркер не роняет', () => {
  const t0 = 1_700_000_000_000;
  let r = S.recordCrash(null, t0);
  r = S.recordCrash(r.marker, t0 + S.CRASH_WINDOW_MS + 1);
  assert.equal(r.recentCount, 1);
  assert.equal(r.loop, false);
  const norm = S.normalizeCrashMarker('мусор');
  assert.deepEqual(norm.crashes, []);
  assert.equal(norm.hwDisablePending, false);
  assert.equal(norm.gpuSafeMode, false);
  assert.equal(norm.unstableBoots, 0);
  assert.equal(S.pruneCrashMarker(r.marker, t0 + S.CRASH_WINDOW_MS * 3).crashes.length, 0);
});

test('22: rollout-бакет детерминирован, UUID валиден, доля близка к проценту', () => {
  const u = S.rolloutUuidForInstall('install-a');
  assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(S.rolloutUuidForInstall('install-a'), u);
  assert.notEqual(S.rolloutUuidForInstall('install-b'), u);
  assert.equal(S.isInRollout('install-a', null), true);
  assert.equal(S.isInRollout('install-a', 100), true);
  assert.equal(S.isInRollout('install-a', 0), false);
  assert.equal(S.isInRollout('install-a', 'мусор'), true);
  // Монотонность: попал в 10% — попадёт и в 50% (расширение rollout).
  let in10 = 0;
  for (let i = 0; i < 2000; i++) {
    const seed = 'install-' + i;
    if (S.isInRollout(seed, 10)) {
      in10++;
      assert.equal(S.isInRollout(seed, 50), true);
    }
  }
  assert.ok(in10 > 120 && in10 < 280, 'доля 10% rollout: ' + in10 + '/2000');
});

test('22: parseStagingPercentage из подписанного latest.yml', () => {
  assert.equal(S.parseStagingPercentage('version: 2.2.8\nstagingPercentage: 10\n'), 10);
  assert.equal(S.parseStagingPercentage('version: 2.2.8\n'), null);
  assert.equal(S.parseStagingPercentage('stagingPercentage: 150\n'), null);
  assert.equal(S.parseStagingPercentage(''), null);
});

test('28: флаги — kill-switch сильнее defaults, сырая фича выключена офлайн', () => {
  const parsed = S.parseFeatureFlags(
    JSON.stringify({
      version: 1,
      flags: {
        deltaUpdate: false,
        crashDumpUpload: { enabled: true, rollout: 100 },
        'bad name!': true,
      },
    }),
  );
  assert.equal(S.evaluateFlag(parsed, 'deltaUpdate', 'install-a'), false);
  assert.equal(S.evaluateFlag(parsed, 'crashDumpUpload', 'install-a'), true);
  assert.equal(parsed.flags['bad name!'], undefined);
  // Офлайн без кэша: deltaUpdate по умолчанию вкл, сырая — выкл.
  assert.equal(S.evaluateFlag(null, 'deltaUpdate', 'install-a'), true);
  assert.equal(S.evaluateFlag(null, 'crashDumpUpload', 'install-a'), false);
  assert.equal(S.parseFeatureFlags('{битый json'), null);
  assert.equal(S.parseFeatureFlags('{"flags":42}'), null);
  const rollout0 = S.parseFeatureFlags({
    flags: { crashDumpUpload: { enabled: true, rollout: 0 } },
  });
  assert.equal(S.evaluateFlag(rollout0, 'crashDumpUpload', 'install-a'), false);
});

test('24: единый формат лога — уровень, scope, санитизация, лимит', () => {
  const line = S.formatLogLine(
    'error',
    'renderer widget',
    'boom\u0007\nstack',
    new Date('2026-12-12T00:00:00Z'),
  );
  // 2.2.9 (ПСТАБ): одна запись = одна строка, \n не подделывает лог.
  assert.equal(line, '2026-12-12T00:00:00.000Z [ERROR] [renderer-widget] boom  stack');
  assert.equal(S.normalizeLogLevel('fatal'), 'FATAL');
  assert.equal(S.normalizeLogLevel('???'), 'INFO');
  assert.ok(S.sanitizeLogText('x'.repeat(5000)).length <= 4001);
});

test('37: checksum v2 — порядок записи воспроизводится, порча ловится, legacy честен', () => {
  const a = S.withChecksum({ b: 2, a: { y: 1, x: [3, 2] } });
  const b = S.withChecksum({ b: 2, a: { y: 1, x: [3, 2] } });
  assert.equal(a._checksum, b._checksum);
  // v2 (ПСКАЛ2-230): компактный JSON в порядке записи — round-trip
  // через JSON.parse сохраняет порядок и checksum сходится.
  assert.deepEqual(S.verifyChecksum(JSON.parse(JSON.stringify(a))), { ok: true, reason: null });
  assert.deepEqual(S.verifyChecksum(a), { ok: true, reason: null });
  const broken = Object.assign({}, a, { b: 999 });
  assert.deepEqual(S.verifyChecksum(broken), { ok: false, reason: 'mismatch' });
  assert.deepEqual(S.verifyChecksum({ b: 2 }), { ok: false, reason: 'legacy' });
  assert.equal(S.verifyChecksum(null).ok, false);
});

test('31: краш-дамп — только отчёты+флаг+эндпоинт, мета без личных данных', () => {
  const base = {
    reportingEnabled: true,
    flagEnabled: true,
    endpoint: 'https://example.invalid/crash',
    size: 1024,
  };
  assert.equal(S.crashUploadDecision(base).upload, true);
  assert.equal(
    S.crashUploadDecision(Object.assign({}, base, { reportingEnabled: false })).reason,
    'reporting-off',
  );
  assert.equal(
    S.crashUploadDecision(Object.assign({}, base, { flagEnabled: false })).reason,
    'flag-off',
  );
  assert.equal(
    S.crashUploadDecision(Object.assign({}, base, { size: S.CRASH_DUMP_MAX_BYTES + 1 })).reason,
    'too-large',
  );
  const meta = S.crashReportMeta({
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    reason: 'crashed',
    size: 5,
    nickname: 'x',
  });
  assert.deepEqual(Object.keys(meta).sort(), [
    'arch',
    'kind',
    'platform',
    'reason',
    'size',
    'version',
  ]);
});

test('41: HiDPI — ceil при дробном масштабе, кламп в workArea', () => {
  assert.deepEqual(S.dipWindowSize(340, 48, 1.25, { width: 1920, height: 1040 }), {
    width: 425,
    height: 60,
  });
  assert.deepEqual(S.dipWindowSize(341, 49, 1.5, null), { width: 512, height: 74 });
  assert.deepEqual(S.dipWindowSize(2000, 48, 1, { width: 1024, height: 700 }), {
    width: 1016,
    height: 48,
  });
  assert.deepEqual(S.dipWindowSize(0, 0, 0, null), { width: 160, height: 28 });
});

test('19/#115: boot-луп — 3 нестабильных запуска сами включают программный рендер', () => {
  const t0 = 1_700_000_000_000;
  let m = null;
  // Запуск 1: чистый первый старт, умер до стабильности (cleanExit=false).
  let b = S.bootDecision(m, t0);
  assert.equal(b.disableHw, false);
  m = b.marker;
  b = S.bootDecision(m, t0 + 60_000);
  assert.equal(b.unstableBoots, 1);
  m = b.marker;
  b = S.bootDecision(m, t0 + 120_000);
  assert.equal(b.unstableBoots, 2);
  assert.equal(b.disableHw, false);
  m = b.marker;
  b = S.bootDecision(m, t0 + 180_000);
  assert.equal(b.unstableBoots, 3);
  assert.equal(b.autoSafeMode, true);
  assert.equal(b.disableHw, true);
  assert.equal(b.marker.gpuSafeMode, true);
  // Дальше safe mode держится сам, без повторного auto.
  b = S.bootDecision(S.markCleanExit(b.marker), t0 + 240_000);
  assert.equal(b.disableHw, true);
  assert.equal(b.autoSafeMode, false);
});

test('19/#115: стабильный бут и чистый выход сбрасывают счётчик', () => {
  const t0 = 1_700_000_000_000;
  let b = S.bootDecision(null, t0);
  b = S.bootDecision(b.marker, t0 + 1000);
  assert.equal(b.unstableBoots, 1);
  const stable = S.markStableBoot(b.marker);
  b = S.bootDecision(stable, t0 + 2000);
  assert.equal(b.unstableBoots, 0);
  b = S.bootDecision(S.markCleanExit(b.marker), t0 + 3000);
  assert.equal(b.unstableBoots, 0);
  assert.equal(b.disableHw, false);
});

test('19/#115: диалог без ускорения — со 2-го GPU-краша, в safe mode не нужен', () => {
  assert.equal(S.gpuDialogDecision(1, false).dialog, false);
  assert.equal(S.gpuDialogDecision(2, false).dialog, true);
  assert.equal(S.gpuDialogDecision(5, true).dialog, false);
});

test('33: границы после мутационного прогона (Stryker survived)', () => {
  // dipWindowSize: крошечная workArea не сжимает ниже пригодного
  // минимума 100x28 (2.2.9 ПСТАБ), запас ровно 8.
  assert.deepEqual(S.dipWindowSize(340, 48, 1, { width: 16, height: 16 }), {
    width: 8,
    height: 8, // Ф31: окно внутри крошечной области
  });
  assert.deepEqual(S.dipWindowSize(340, 48, 1, { width: 17, height: 100 }), {
    width: 9,
    height: 48,
  });
  assert.deepEqual(S.dipWindowSize(340, 100, 1, { width: 1000, height: 60 }), {
    width: 340,
    height: 52,
  });
  // crashUploadDecision: пустой дамп и нет эндпоинта.
  assert.equal(
    S.crashUploadDecision({ reportingEnabled: true, flagEnabled: true, endpoint: 'x', size: 0 })
      .reason,
    'empty',
  );
  assert.equal(
    S.crashUploadDecision({ reportingEnabled: true, flagEnabled: true, endpoint: '', size: 10 })
      .reason,
    'no-endpoint',
  );
  assert.equal(
    S.crashUploadDecision({
      reportingEnabled: true,
      flagEnabled: true,
      endpoint: 'https://example.com/crash',
      size: S.CRASH_DUMP_MAX_BYTES,
    }).upload,
    true,
  ); // граница включительно, endpoint только https
  // Флаги: битый rollout — fail closed (не «всем»), чужая версия схемы
  // не применяется, строковые формы понимаются (2.2.9 ПСТАБ).
  const p = S.parseFeatureFlags({
    version: 1,
    flags: { a: { enabled: true, rollout: 150 }, b: 'yes' },
  });
  assert.equal(p.version, 1);
  assert.equal(p.flags.a.enabled, false);
  assert.equal(p.flags.b.enabled, true);
  assert.equal(S.parseFeatureFlags({ version: 7, flags: {} }), null);
  // Лог: scope по умолчанию, пустой текст.
  assert.match(
    S.formatLogLine('info', '', '', new Date('2026-12-12T00:00:00Z')),
    /\[INFO\] \[app\] $/,
  );
  // Rollout: граница 0/100 и bucket в [0,100].
  assert.equal(S.isInRollout('x', -5), false);
  assert.equal(S.isInRollout('x', 101), true);
});

test('2.2.9 ПСТАБ: residual — kill-switch строкой, битый rollout, staging-стоп', () => {
  assert.equal(
    S.evaluateFlag(S.parseFeatureFlags({ flags: { aiAdvice: 'false' } }), 'aiAdvice', 'seed'),
    false,
  );
  assert.equal(
    S.evaluateFlag(
      S.parseFeatureFlags({ flags: { aiAdvice: { enabled: 'false' } } }),
      'aiAdvice',
      'seed',
    ),
    false,
  );
  assert.equal(
    S.evaluateFlag(
      S.parseFeatureFlags({ flags: { aiAdvice: { enabled: true, rollout: 101 } } }),
      'aiAdvice',
      'seed',
    ),
    false,
  );
  assert.equal(
    S.evaluateFlag(
      S.parseFeatureFlags({ flags: { aiAdvice: { enabled: true, rollout: 'abc' } } }),
      'aiAdvice',
      'seed',
    ),
    false,
  );
  assert.equal(S.parseFeatureFlags({ version: 999, flags: { aiAdvice: false } }), null);
  assert.equal(S.parseStagingPercentage('stagingPercentage: 0 # stop\n'), 0);
  assert.equal(S.parseStagingPercentage('stagingPercentage: "0"\n'), 0);
  assert.equal(S.isInRollout('seed', ''), true);
  assert.equal(S.recoveryDecision('Crashed', 0).action, 'reload');
});

test('2.2.9 ПСТАБ: residual — лог, checksum, краши из будущего, safe mode', () => {
  const NOW = 1797079600000;
  assert.ok(!S.formatLogLine('ERROR', 'main', 'a\nFAKE [INFO] x').slice(30).includes('\n'));
  assert.ok(!S.sanitizeLogText('a\u202Eb').includes('\u202E'));
  assert.notEqual(S.checksumOf([undefined]), S.checksumOf([]));
  assert.notEqual(S.checksumOf({ a: NaN }), S.checksumOf({ a: null }));
  const circ = { _checksum: 'x' };
  circ.self = circ;
  assert.equal(S.verifyChecksum(circ).ok, false);
  assert.equal(S.pruneCrashMarker({ crashes: [NOW + 86400000] }, NOW).crashes.length, 0);
  assert.ok(S.recordCrash({ crashes: [NOW - 1000] }, NaN).marker.crashes.every(Number.isFinite));
  assert.equal(S.bootDecision({ lastBootAt: NOW - 60000, unstableBoots: 0 }, NOW).unstableBoots, 1);
  let m = { gpuSafeMode: true, lastBootAt: NOW - 1000, cleanExit: true, stableBoot: true };
  for (let i = 0; i < 5; i++) {
    m = S.bootDecision(m, NOW + i * 1000).marker;
    m = S.markStableBoot(m);
    m = S.markCleanExit(m);
  }
  assert.equal(m.gpuSafeMode, false);
  // Ручной режим стабильные запуски не отменяют.
  let manual = {
    gpuSafeMode: true,
    gpuSafeModeAuto: false,
    lastBootAt: NOW - 1000,
    cleanExit: true,
    stableBoot: true,
  };
  for (let i = 0; i < 5; i++) {
    manual = S.bootDecision(manual, NOW + i * 1000).marker;
    manual = S.markStableBoot(manual);
    manual = S.markCleanExit(manual);
  }
  assert.equal(manual.gpuSafeMode, true);
});

test('2.2.9 ПСТАБ: residual — согласие на дамп, мета, HiDPI', () => {
  assert.equal(
    S.crashUploadDecision({
      reportingEnabled: 'false',
      flagEnabled: true,
      endpoint: 'https://x',
      size: 10,
    }).upload,
    false,
  );
  assert.ok(
    !S.crashReportMeta({
      version: '2.2.8\nC:\\Users\\name',
      platform: 'win32',
      arch: 'x64',
      reason: 'r',
      size: 1,
    }).version.includes('\n'),
  );
  assert.ok(Number.isFinite(S.dipWindowSize(NaN, NaN, 1, null).width));
  assert.ok(Number.isFinite(S.dipWindowSize(480, 256, Infinity, null).width));
  assert.equal(S.dipWindowSize(480, 256, 1, { width: 20, height: 20 }).width, 12); // Ф31
});

test('ПРЕЗ-230 AM07/AM19: staging отступ/BOM/вложенность, checksum NaN!=null', () => {
  assert.equal(S.parseStagingPercentage('\ufeffstagingPercentage: 0\n'), 0);
  assert.equal(S.parseStagingPercentage('  stagingPercentage: 0\n'), 0);
  assert.equal(S.parseStagingPercentage('foo:\n  stagingPercentage: 0\n'), null);
  assert.equal(S.parseStagingPercentage('stagingPercentage: 150\nstagingPercentage: 50\n'), null);
  assert.equal(S.parseStagingPercentage('stagingPercentage: 0\nstagingPercentage: 101\n'), 0);
  assert.notEqual(S.withChecksum({ a: NaN })._checksum, S.withChecksum({ a: null })._checksum);
  assert.doesNotThrow(() => S.withChecksum({ a: 10n }));
  assert.notEqual(S.checksumOf(/x/), S.checksumOf({}));
});
