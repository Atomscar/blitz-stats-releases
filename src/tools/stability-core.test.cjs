// stability-core.test.cjs — 2.3.0, распил порция 14:
// stability.js 1218->462 (факт выше baseline 1033); одним новым
// модулем 1218 строк в оба ≤600 не влезали, поэтому два новых:
// stability-core.js (387: хелперы/rollout/флаги/лог) и
// stability-checksum.js (444: п.37 checksum), всё дословно.
// Известные значения (golden снят до распила и совпал после),
// реэкспорт API stability (===, FLAG_DEFAULTS/LOG_LEVELS —
// копии), регистрация в упаковке/startup/catch-baseline,
// grandfathered stability убрана. stability в renderer не
// грузился (чистый CJS main) — index.html не трогается.
// Запуск: node --test tools/stability-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../stability-core.js');
const K = require('../stability-checksum.js');
const S = require('../stability.js');
const NOW = 1767225600000;

test('хелперы ядра: известные значения', () => {
  assert.equal(C.validNow(123), 123);
  assert.equal(C.safeGetStab({ a: 1 }, 'a'), 1);
  assert.equal(C.safeGetStab(null, 'a'), undefined);
  const thrower = Object.defineProperty({}, 'x', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(C.safeGetStab(thrower, 'x'), undefined);
  assert.equal(
    C.safeStringStab(
      {
        toString() {
          throw new Error('t');
        },
      },
      'fb',
    ),
    'fb',
  );
  assert.equal(Object.isFrozen(C), true);
  assert.equal(Object.isFrozen(K), true);
});

test('п.22 rollout: известные UUID/бакет/проценты', () => {
  assert.equal(C.rolloutUuidForInstall('install-1'), 'e0327d53-a7aa-4fdb-8943-f694f28d45eb');
  assert.equal(C.rolloutBucketPercent('install-1'), 96.32102581586712);
  assert.equal(C.isInRollout('install-1', 97), true);
  assert.equal(C.isInRollout('install-1', 96), false);
  assert.equal(C.isInRollout('install-1', null), true);
  assert.equal(C.isInRollout('', 50), false);
  assert.equal(C.isInRollout('install-1', '50abc'), false);
  assert.equal(C.parseStagingPercentage('stagingPercentage: 0 # stop'), 0);
  assert.equal(C.parseStagingPercentage('foo:\n  stagingPercentage: 0'), null);
  assert.equal(C.parseStagingPercentage('stagingPercentage: abc'), 0);
});

test('п.28 флаги: kill-switch и rollout, известные значения', () => {
  assert.deepEqual(
    C.parseFeatureFlags(
      '{"version":1,"flags":{"aiAdvice":false,"widgetShape":{"enabled":"true","rollout":50}}}',
    ),
    {
      version: 1,
      flags: {
        aiAdvice: { enabled: false, rollout: null },
        widgetShape: { enabled: true, rollout: 50 },
      },
    },
  );
  const parsed = C.parseFeatureFlags({ flags: { widgetShape: { enabled: true, rollout: 50 } } });
  // бакет install-1 = 96.32 — вне 50% rollout
  assert.equal(C.evaluateFlag(parsed, 'widgetShape', 'install-1'), false);
  assert.equal(C.evaluateFlag(null, 'aiAdvice', 'install-1'), true);
  assert.equal(C.evaluateFlag(null, 'widgetShape', 'install-1'), false);
  assert.deepEqual(C.FLAG_DEFAULTS, {
    deltaUpdate: true,
    crashDumpUpload: false,
    popupModel3d: true,
    aiAdvice: true,
    widgetShape: false,
  });
});

test('п.24 лог: известные строки', () => {
  assert.equal(C.normalizeLogLevel('warn'), 'WARN');
  assert.equal(C.normalizeLogLevel('bogus'), 'INFO');
  assert.equal(C.sanitizeLogText('a\nb\tc'), 'a b c');
  assert.equal(C.sanitizeLogText('abcdef', 3), 'ab…');
  assert.equal(
    C.formatLogLine('warn', 'my scope[x]', 'hi\nthere', new Date(NOW)),
    '2026-01-01T00:00:00.000Z [WARN] [my-scope-x-] hi there',
  );
});

test('п.37 checksum: известные хэши и verify', () => {
  assert.equal(K.stableStringify({ b: 1, a: { d: [3], c: 2 } }), '{"a":{"c":2,"d":[3]},"b":1}');
  assert.equal(
    K.checksumOf({ a: 1 }),
    '015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862',
  );
  assert.deepEqual(K.withChecksum({ a: 1, b: 'x' }), {
    a: 1,
    b: 'x',
    _checksum: 'v2:ecf9e98ec0641e23113ff3ce8bdc78d0ddd249886517fd4a7f68cc83d4e65667',
  });
  assert.equal(
    K.serializeWithChecksum({ a: 1 }),
    '{"a":1,"_checksum":"v2:015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862"}',
  );
  assert.deepEqual(K.verifyChecksum(JSON.parse(K.serializeWithChecksum({ a: 1 }))), {
    ok: true,
    reason: null,
  });
  const tampered = K.withChecksum({ a: 1 });
  tampered.a = 2;
  assert.equal(K.verifyChecksum(tampered).ok, false);
  assert.notEqual(K.stableStringify({ a: NaN }), K.stableStringify({ a: null }));
});

test('API stability прежний: реэкспорт ===, копии не мутируют defaults', () => {
  for (const k of [
    'rolloutUuidForInstall',
    'rolloutBucketPercent',
    'isInRollout',
    'parseStagingPercentage',
    'parseFeatureFlags',
    'evaluateFlag',
    'normalizeLogLevel',
    'sanitizeLogText',
    'formatLogLine',
  ]) {
    assert.equal(S[k], C[k], k);
  }
  for (const k of [
    'stableStringify',
    'checksumOf',
    'withChecksum',
    'serializeWithChecksum',
    'verifyChecksum',
  ]) {
    assert.equal(S[k], K[k], k);
  }
  assert.notEqual(S.FLAG_DEFAULTS, C.FLAG_DEFAULTS);
  assert.deepEqual(S.FLAG_DEFAULTS, C.FLAG_DEFAULTS);
  assert.notEqual(S.LOG_LEVELS, C.LOG_LEVELS);
  assert.deepEqual(S.LOG_LEVELS, ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL', 'REJECTION']);
  S.FLAG_DEFAULTS.aiAdvice = false;
  assert.equal(S.evaluateFlag(null, 'aiAdvice', 'install-1'), true);
  // родительская часть на месте
  assert.equal(S.recoveryDecision('crashed', 0).action, 'reload');
  assert.equal(S.dipWindowSize(800, 600, 1.5, { width: 1000, height: 800 }).width, 992);
});

test('распил: регистрация в упаковке/startup и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  for (const f of ['stability-core.js', 'stability-checksum.js']) {
    assert.equal(pkg.build.files.includes(f), true, f + ' в build.files');
    assert.ok(pkg.build.files.indexOf(f) < pkg.build.files.indexOf('stability.js'));
  }
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  for (const f of ['stability-core.js', 'stability-checksum.js']) {
    assert.equal(ordering.includes(f), true, f + ' в asar-ordering');
    assert.ok(ordering.indexOf(f) < ordering.indexOf('stability.js'));
    assert.equal(startup.includes("'" + f + "'"), true, f + ' в startup230');
    assert.ok(startup.indexOf("'" + f + "'") < startup.indexOf("'stability.js'"));
  }
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('stability.js'), false);
  assert.equal(index.includes('stability-core.js'), false);
  assert.equal(index.includes('stability-checksum.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  for (const f of ['stability-core.js', 'stability-checksum.js']) {
    assert.deepEqual(catchBaseline.files[f], { commentOnly: 0, empty: 0, promiseEmpty: 0 });
  }
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('stability.js' in ratchet.grandfathered) || ratchet.grandfathered['stability.js'] > 600,
    'grandfathered только для >600: stability.js',
  ); // фаза32: cap в baseline
  for (const f of ['stability.js', 'stability-core.js', 'stability-checksum.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
    assert.ok(Buffer.byteLength(text) <= byteCapFor(f), f + ': байты');
  }
});
