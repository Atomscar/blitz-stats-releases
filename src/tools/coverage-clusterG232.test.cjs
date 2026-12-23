'use strict';
// coverage-clusterG232.test.cjs — кластер Г, 23 Dec 2026: покрытие строк
// 77,47% против пола 78%. Тесты на непокрытое поименно (по lcov полного
// прогона): update-attempts-core230.js (581 непокрытая строка),
// stability-checksum.js (325), delta-latest-yml.js (310). Пол не снижен,
// ожидания — канон модулей: честность журнала обновлений, checksum
// отличает legacy от порчи, latest.yml не верит мусору.
const test = require('node:test');
const assert = require('node:assert/strict');

const U = require('../update-attempts-core230.js');
const K = require('../stability-checksum.js');
const D = require('../delta-latest-yml.js');

const NOW = Date.now();
function attempt(over) {
  return {
    attemptId: 'attempt-1234',
    startedAt: NOW - 60000,
    updatedAt: NOW - 1000,
    finishedAt: NOW - 1000,
    fromVersion: '2.3.3',
    toVersion: '2.3.4',
    phase: 'completed',
    outcome: 'completed',
    installKind: 'full',
    installerPhase: 'completed',
    installerExitCode: 0,
    signatureOk: true,
    integrity: {
      ok: true,
      badCount: 0,
      missingCount: 0,
      extraCount: 0,
      issueCount: 0,
      manifestMissing: false,
    },
    mode: 'delta',
    channel: 'stable',
    events: [
      { at: NOW - 50000, phase: 'checking' },
      { at: NOW - 40000, phase: 'downloading', bytesDownloaded: 50, bytesTotal: 100 },
    ],
    ...over,
  };
}

test('ПГ-COV журнал: честный completed только с полным набором доказательств', () => {
  assert.equal(U.normalizeAttempt(attempt()).outcome, 'completed');
  assert.equal(U.normalizeAttempt(attempt({ integrity: null })).outcome, 'unknown');
  assert.equal(
    U.normalizeAttempt(
      attempt({
        integrity: {
          ok: false,
          badCount: 1,
          missingCount: 0,
          issueCount: 0,
          manifestMissing: false,
        },
      }),
    ).outcome,
    'partial',
  );
  // extra-only: свои файлы целы, лишние не ломают completed
  assert.equal(
    U.normalizeAttempt(
      attempt({
        integrity: {
          ok: false,
          badCount: 0,
          missingCount: 0,
          extraCount: 2,
          extraNames: ['x.js'],
          issueCount: 0,
          manifestMissing: false,
        },
      }),
    ).outcome,
    'completed',
  );
  assert.equal(U.normalizeAttempt(attempt({ signatureOk: false })).outcome, 'partial');
  assert.equal(U.normalizeAttempt(attempt({ installerExitCode: 3 })).outcome, 'partial');
  assert.equal(U.normalizeAttempt(attempt({ installKind: 'not-installed' })).outcome, 'failed');
  assert.equal(U.normalizeAttempt(attempt({ phase: 'failed' })).outcome, 'partial');
  assert.equal(U.normalizeAttempt(null), null);
  assert.equal(U.normalizeAttempt({ attemptId: 'x' }), null);
  assert.equal(U.normalizeAttempt(attempt({ startedAt: 'мусор' })), null);
});

test('ПГ-COV журнал: понижение блокируется, часы-аномалия не доказывает итог', () => {
  const down = U.normalizeAttempt(
    attempt({
      fromVersion: '2.3.4',
      toVersion: '2.3.3',
      outcome: 'in-progress',
      phase: 'downloading',
      finishedAt: null,
    }),
  );
  assert.equal(down.outcome, 'failed');
  assert.equal(down.errorCode, 'downgrade-blocked');
  assert.equal(down.installKind, 'not-installed');
  assert.match(down.errorMessage, /Понижение/);
  const clock = U.normalizeAttempt(
    attempt({ startedAt: NOW + 86400000, updatedAt: NOW + 86401000, finishedAt: NOW + 86401000 }),
  );
  assert.equal(clock.outcome, 'unknown');
  assert.equal(clock.clockRollbackDetected, true);
  // ремонтная переустановка той же версии — честный completed
  assert.equal(
    U.normalizeAttempt(attempt({ fromVersion: '2.3.4', toVersion: '2.3.4' })).outcome,
    'completed',
  );
  // prerelease ниже stable того же ядра
  assert.equal(
    U.normalizeAttempt(attempt({ fromVersion: '2.3.4', toVersion: '2.3.4-beta.1' })).outcome,
    'partial',
  );
});

test('ПГ-COV журнал: события сортируются, дедупятся, процент из байтов', () => {
  const a = U.normalizeAttempt(
    attempt({
      outcome: 'in-progress',
      phase: 'downloading',
      finishedAt: null,
      bytesDownloaded: 999,
      bytesTotal: 1000,
      percent: 100,
      events: [
        { at: NOW - 10000, phase: 'downloading', bytesDownloaded: 999, bytesTotal: 1000 },
        { at: NOW - 20000, phase: 'checking', percent: 50 },
        { at: NOW - 20000, phase: 'checking', percent: 50 },
        { at: 'мусор', phase: 'checking' },
        { at: NOW - 30000, phase: 'нет-такой-фазы' },
        null,
      ],
    }),
  );
  assert.equal(a.percent, 99); // 999/1000 — не 100%
  assert.equal(a.events.length, 2);
  assert.equal(a.events[0].phase, 'checking');
  assert.equal(a.events[0].percent, null); // процент не у checking
  const over = U.normalizeAttempt(
    attempt({
      outcome: 'in-progress',
      phase: 'downloading',
      finishedAt: null,
      bytesDownloaded: 2000,
      bytesTotal: 1000,
    }),
  );
  assert.equal(over.bytesDownloaded, null);
  assert.equal(over.percent, null);
});

test('ПГ-COV журнал: clean*/repairFor/marker/public/summary/viewModel поименно', () => {
  assert.equal(U.cleanVersion('v2.3.4'), '2.3.4');
  assert.equal(U.cleanVersion('02.3.4'), null);
  assert.equal(U.cleanVersion(234), null);
  assert.equal(U.cleanAttemptId('attempt-1234'), 'attempt-1234');
  assert.equal(U.cleanAttemptId('короткий'), null);
  assert.equal(U.cleanToken('delta', U.MODES, null), 'delta');
  assert.equal(U.cleanToken('мусор', U.MODES, null), null);
  assert.equal(U.cleanBool(true), true);
  assert.equal(U.cleanBool('yes'), null);
  assert.equal(U.cleanCount(5), 5);
  assert.equal(U.cleanCount(-1), null);
  assert.equal(U.cleanPercent(150), 100);
  assert.equal(U.cleanPercent(-3), 0);
  assert.equal(U.cleanPercent('50'), null);
  assert.equal(U.cleanCode('sha512-mismatch'), 'sha512-mismatch');
  assert.equal(U.cleanCode('плохой код!'), null);
  assert.match(U.sha512Fingerprint('x'.repeat(88)), /^[0-9a-f]{16}$/);
  assert.equal(U.sha512Fingerprint('коротко'), null);
  assert.equal(U.repairFor('completed', '').action, 'none');
  assert.equal(U.repairFor('partial', '').action, 'repair-integrity');
  assert.equal(U.repairFor('cancelled', '').action, 'retry-update');
  assert.equal(U.repairFor('unknown', '').action, 'check-journal');
  assert.equal(U.repairFor('failed', 'sha512-mismatch').action, 'redownload');
  assert.equal(U.repairFor('failed', 'size-mismatch').action, 'redownload');
  assert.equal(U.repairFor('failed', 'eacces').action, 'retry-install');
  assert.equal(U.repairFor('failed', 'antivirus-block').action, 'retry-install');
  assert.equal(U.repairFor('failed', 'app-not-closed').action, 'close-app');
  assert.equal(U.repairFor('failed', 'прочее').action, 'retry-or-manual');
  assert.equal(U.repairFor('in-progress', '').action, 'wait');
  assert.equal(U.repairFor('partial', 'downgrade-blocked').action, 'none');
  assert.equal(U.markerFileName('attempt-1234'), '.blitz-update-result-attempt-1234.json');
  assert.equal(U.markerFileName('мусор'), null);
  const marker =
    '{"schemaVersion":1,"attemptId":"attempt-1234","toVersion":"v2.3.4","phase":"completed","exitCode":0}';
  assert.equal(
    U.parseInstallerMarker(marker, { attemptId: 'attempt-1234', toVersion: '2.3.4' }).phase,
    'completed',
  );
  assert.equal(U.parseInstallerMarker(marker, { attemptId: 'other-attempt-1' }), null);
  assert.equal(U.parseInstallerMarker('{"schemaVersion":1,"schemaVersion":1}'), null);
  assert.equal(U.parseInstallerMarker('не json'), null);
  assert.equal(U.parseInstallerMarker(null), null);
  assert.equal(U.publicAttempt(attempt(), true).attemptId, undefined);
  assert.equal(U.publicAttempt(attempt()).attemptId, 'attempt-1234');
  assert.equal(U.publicAttempt(null), null);
  assert.match(U.summaryText(attempt()), /2\.3\.3 → 2\.3\.4/);
  assert.equal(U.summaryText(null), 'Попыток обновления ещё не было.');
  for (const mode of ['delta', 'full', 'portable', 'manual', 'мусор']) {
    assert.ok(U.summaryText(attempt({ mode })).length > 10, mode);
    assert.ok(U.viewModel(attempt({ mode })).modeLabel.length > 3, mode);
  }
  const vm = U.viewModel(attempt());
  assert.equal(vm.installerPercent, null); // процент NSIS не выдумывается
  assert.equal(vm.timeline.length, 2);
  assert.equal(U.viewModel(null), null);
  assert.deepEqual(U.clone({ a: [1] }), { a: [1] });
  assert.equal(U.clone(null), null);
  assert.equal(U.normalizeIntegrity('мусор'), null);
  assert.equal(U.integrityExtraOnly(null), false);
  const evil = {};
  Object.defineProperty(evil, 'x', {
    get() {
      throw new Error('getter');
    },
  });
  assert.equal(U.safeGet(evil, 'x'), undefined);
  assert.equal(U.safeGet(null, 'x'), undefined);
});

test('ПГ-COV checksum: особые значения различимы, legacy != порча', () => {
  assert.equal(K.stableStringify({ b: 1, a: 2 }), K.stableStringify({ a: 2, b: 1 }));
  assert.notEqual(K.stableStringify([undefined]), K.stableStringify([]));
  assert.notEqual(K.stableStringify(NaN), K.stableStringify(null));
  assert.notEqual(K.stableStringify(-0), K.stableStringify(0));
  assert.notEqual(K.stableStringify(Infinity), K.stableStringify(-Infinity));
  assert.equal(K.stableStringify(10n), '10n');
  assert.equal(K.stableStringify(new Date(0)), 'Date(0)');
  assert.match(K.stableStringify(/ab/gi), /^RegExp\(ab\/gi@0\)$/);
  assert.notEqual(K.stableStringify(new Map([['a', 1]])), K.stableStringify({}));
  assert.notEqual(K.stableStringify(new Set([1])), K.stableStringify([1]));
  assert.notEqual(K.stableStringify(new Uint8Array([1, 2])), K.stableStringify({ 0: 1, 1: 2 }));
  assert.notEqual(K.stableStringify(Buffer.from([1])), K.stableStringify(new Uint8Array([1])));
  assert.notEqual(K.stableStringify(new Number(1)), K.stableStringify(1));
  assert.notEqual(K.stableStringify(new String('a')), K.stableStringify('a'));
  assert.notEqual(K.stableStringify(new Boolean(true)), K.stableStringify(true));
  assert.notEqual(K.stableStringify(new Error('первая')), K.stableStringify(new Error('вторая')));
  const circ = {};
  circ.self = circ;
  assert.match(K.stableStringify(circ), /Circular/);
  const f1 = () => 1;
  const f2 = () => 1;
  assert.notEqual(K.stableStringify(f1), K.stableStringify(f2));
  assert.equal(K.stableStringify(f1), K.stableStringify(f1));
  assert.notEqual(K.stableStringify(Symbol('a')), K.stableStringify(Symbol('a')));
  assert.equal(K.stableStringify(Symbol.for('a')), K.stableStringify(Symbol.for('a')));
  const deep = {};
  let cur = deep;
  for (let i = 0; i < 1100; i++) {
    cur.next = {};
    cur = cur.next;
  }
  assert.throws(() => K.stableStringify(deep), TypeError);
  const sealed = K.withChecksum({ a: 1, b: [1, 2] });
  assert.deepEqual(K.verifyChecksum(sealed), { ok: true, reason: null });
  assert.deepEqual(K.verifyChecksum({ a: 1 }), { ok: false, reason: 'legacy' });
  assert.equal(K.verifyChecksum({ ...sealed, a: 2 }).reason, 'mismatch');
  assert.equal(K.verifyChecksum(null).reason, 'not-object');
  assert.equal(K.verifyChecksum('строка').reason, 'not-object');
  const text = K.serializeWithChecksum({ a: 1 });
  assert.deepEqual(K.verifyChecksum(JSON.parse(text)), { ok: true, reason: null });
  assert.match(K.checksumOf({ a: 1 }), /^[0-9a-f]{64}$/);
  assert.equal(K.checksumOf({ a: 1 }), K.checksumOf({ a: 1 }));
  assert.notEqual(K.checksumOf({ a: 1 }), K.checksumOf({ a: 2 }));
});

test('ПГ-COV latest.yml: blockmap URL и разбор канала без доверия мусору', () => {
  const deps = {
    deltaError: (code, message) => Object.assign(new Error(message), { code }),
    coerceSize: (v) => {
      const n = Number(v);
      return Number.isSafeInteger(n) && n >= 0 ? n : null;
    },
    isPlausibleSha512: (v) => typeof v === 'string' && v.length >= 20,
    noteSwallowedSafe: () => {},
  };
  const y = D.createLatestYml(deps);
  assert.equal(
    y.blockMapUrlFor('https://example.com/a/Setup-2.3.4.exe?tok=1#x'),
    'https://example.com/a/Setup-2.3.4.exe.blockmap',
  );
  assert.equal(
    y.blockMapUrlFor('http://127.0.0.1:8080/Setup.exe'),
    'http://127.0.0.1:8080/Setup.exe.blockmap',
  );
  for (const bad of [
    'http://example.com/Setup.exe',
    'https://example.com/Setup.zip',
    'https://example.com/.exe',
    'не url',
    'file:///tmp/Setup.exe',
  ]) {
    assert.throws(
      () => y.blockMapUrlFor(bad),
      (e) => e.code === 'bad-url',
      bad,
    );
  }
  const sha = 'A'.repeat(88);
  const parsed = y.parseLatestYml(
    [
      'version: 2.3.4',
      'files:',
      '  - url: https://example.com/Setup.exe',
      `    sha512: ${sha}`,
      '    size: 12345',
      '    blockMapSize: 100',
      'path: Setup.exe',
      `sha512: ${sha}`,
      'stagingPercentage: 50',
    ].join('\n'),
  );
  assert.equal(parsed.version, '2.3.4');
  assert.equal(parsed.url, 'https://example.com/Setup.exe');
  assert.equal(parsed.size, 12345);
  assert.equal(parsed.blockMapSize, 100);
  assert.equal(parsed.stagingPercentage, 50);
  assert.equal(y.parseLatestYml('').version, null);
  assert.equal(y.parseLatestYml(null).version, null);
  assert.equal(D.formatBytes(0), '0 Б');
  assert.match(D.formatBytes(1536), /КБ/);
  assert.equal(D.formatBytes(-1), '—');
});
