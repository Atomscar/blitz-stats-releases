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
    JSON.stringify({ version: 1, flags: { deltaUpdate: false, crashDumpUpload: { enabled: true, rollout: 100 }, 'bad name!': true } }),
  );
  assert.equal(S.evaluateFlag(parsed, 'deltaUpdate', 'install-a'), false);
  assert.equal(S.evaluateFlag(parsed, 'crashDumpUpload', 'install-a'), true);
  assert.equal(parsed.flags['bad name!'], undefined);
  // Офлайн без кэша: deltaUpdate по умолчанию вкл, сырая — выкл.
  assert.equal(S.evaluateFlag(null, 'deltaUpdate', 'install-a'), true);
  assert.equal(S.evaluateFlag(null, 'crashDumpUpload', 'install-a'), false);
  assert.equal(S.parseFeatureFlags('{битый json'), null);
  assert.equal(S.parseFeatureFlags('{"flags":42}'), null);
  const rollout0 = S.parseFeatureFlags({ flags: { crashDumpUpload: { enabled: true, rollout: 0 } } });
  assert.equal(S.evaluateFlag(rollout0, 'crashDumpUpload', 'install-a'), false);
});

test('24: единый формат лога — уровень, scope, санитизация, лимит', () => {
  const line = S.formatLogLine('error', 'renderer widget', 'boom\u0007\nstack', new Date('2026-12-12T00:00:00Z'));
  assert.equal(line, '2026-12-12T00:00:00.000Z [ERROR] [renderer-widget] boom \nstack');
  assert.equal(S.normalizeLogLevel('fatal'), 'FATAL');
  assert.equal(S.normalizeLogLevel('???'), 'INFO');
  assert.ok(S.sanitizeLogText('x'.repeat(5000)).length <= 4001);
});

test('37: checksum — порядок ключей не важен, порча ловится, legacy честен', () => {
  const a = S.withChecksum({ b: 2, a: { y: 1, x: [3, 2] } });
  const b = S.withChecksum({ a: { x: [3, 2], y: 1 }, b: 2 });
  assert.equal(a._checksum, b._checksum);
  assert.deepEqual(S.verifyChecksum(a), { ok: true, reason: null });
  const broken = Object.assign({}, a, { b: 999 });
  assert.deepEqual(S.verifyChecksum(broken), { ok: false, reason: 'mismatch' });
  assert.deepEqual(S.verifyChecksum({ b: 2 }), { ok: false, reason: 'legacy' });
  assert.equal(S.verifyChecksum(null).ok, false);
});

test('31: краш-дамп — только отчёты+флаг+эндпоинт, мета без личных данных', () => {
  const base = { reportingEnabled: true, flagEnabled: true, endpoint: 'https://example.invalid/crash', size: 1024 };
  assert.equal(S.crashUploadDecision(base).upload, true);
  assert.equal(S.crashUploadDecision(Object.assign({}, base, { reportingEnabled: false })).reason, 'reporting-off');
  assert.equal(S.crashUploadDecision(Object.assign({}, base, { flagEnabled: false })).reason, 'flag-off');
  assert.equal(S.crashUploadDecision(Object.assign({}, base, { size: S.CRASH_DUMP_MAX_BYTES + 1 })).reason, 'too-large');
  const meta = S.crashReportMeta({ version: '2.2.8', platform: 'win32', arch: 'x64', reason: 'crashed', size: 5, nickname: 'x' });
  assert.deepEqual(Object.keys(meta).sort(), ['arch', 'kind', 'platform', 'reason', 'size', 'version']);
});

test('41: HiDPI — ceil при дробном масштабе, кламп в workArea', () => {
  assert.deepEqual(S.dipWindowSize(340, 48, 1.25, { width: 1920, height: 1040 }), { width: 425, height: 60 });
  assert.deepEqual(S.dipWindowSize(341, 49, 1.5, null), { width: 512, height: 74 });
  assert.deepEqual(S.dipWindowSize(2000, 48, 1, { width: 1024, height: 700 }), { width: 1016, height: 48 });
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
  // dipWindowSize: маленький workArea не клампит, запас ровно 8.
  assert.deepEqual(S.dipWindowSize(340, 48, 1, { width: 16, height: 16 }), { width: 340, height: 48 });
  assert.deepEqual(S.dipWindowSize(340, 48, 1, { width: 17, height: 100 }), { width: 9, height: 48 });
  assert.deepEqual(S.dipWindowSize(340, 100, 1, { width: 1000, height: 60 }), { width: 340, height: 52 });
  // crashUploadDecision: пустой дамп и нет эндпоинта.
  assert.equal(S.crashUploadDecision({ reportingEnabled: true, flagEnabled: true, endpoint: 'x', size: 0 }).reason, 'empty');
  assert.equal(S.crashUploadDecision({ reportingEnabled: true, flagEnabled: true, endpoint: '', size: 10 }).reason, 'no-endpoint');
  assert.equal(S.crashUploadDecision({ reportingEnabled: true, flagEnabled: true, endpoint: 'x', size: S.CRASH_DUMP_MAX_BYTES }).upload, true);
  // Флаги: rollout вне диапазона отбрасывается в null, версия сохраняется.
  const p = S.parseFeatureFlags({ version: 7, flags: { a: { enabled: true, rollout: 150 }, b: 'yes' } });
  assert.equal(p.version, 7);
  assert.equal(p.flags.a.rollout, null);
  assert.equal(p.flags.b, undefined);
  // Лог: scope по умолчанию, пустой текст.
  assert.match(S.formatLogLine('info', '', '', new Date('2026-12-12T00:00:00Z')), /\[INFO\] \[app\] $/);
  // Rollout: граница 0/100 и bucket в [0,100].
  assert.equal(S.isInRollout('x', -5), false);
  assert.equal(S.isInRollout('x', 101), true);
});
