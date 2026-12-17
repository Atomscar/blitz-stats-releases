// ai-monitoring-core230.test.cjs — 2.3.0, распил ai-monitoring230.js
// (761->509): чистая часть (константы/scrub/сигнатура/целостность/
// утечки/proof) вынесена в ai-monitoring-core230.js (304) ради
// ratchet ≤600. Известные значения (golden снят до распила),
// реэкспорт API ai-monitoring230 (===) и регистрация в упаковке.
// Запуск: node --test tools/ai-monitoring-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../ai-monitoring-core230.js');
const M = require('../ai-monitoring230.js');

test('распил: нормализация и сигнатура — известные значения', () => {
  assert.equal(
    C.normalizeForFingerprint(
      'Error 2026-12-13T10:00:00Z code 42 path C:\\Users\\x\\f.js hex abcdef0123456789 token=sekret123 user@mail.com',
    ),
    'Error <time> code # path <path> hex <hex> token=[скрыто] [скрыто]',
  );
  assert.equal(
    C.normalizeForFingerprint('plain 3.14 and 12:30:45 /home/user/a.js'),
    'plain # and <time> <path>',
  );
  assert.equal(C.normalizeForFingerprint(null), '');
  assert.equal(
    C.eventSignature(new Error('boom 123 at 10:00')),
    '168b8f400b79bc78f5a0f2dffef3461b472097cc4e3e731adc353e9ffbd2e066',
  );
  assert.equal(
    C.eventSignature(null),
    'fd09132174a7869fa96767538eecf930c8ecf830b776f2e98bc7c2dd485732c5',
  );
});

test('распил: тяжесть и вердикт целостности — известные значения', () => {
  assert.deepEqual(
    [
      C.severityOf('integrity', false, 1),
      C.severityOf('network', false, 1),
      C.severityOf('network', false, 50),
      C.severityOf('unknown', false, 50),
      C.severityOf('api', true, 1),
      C.severityOf('__proto__', false, 1),
    ],
    ['critical', 'medium', 'high', 'medium', 'critical', 'low'],
  );
  assert.equal(C.integrityVerdict({ badCount: 0 }).state, 'ok');
  assert.equal(C.integrityVerdict({ badCount: 3, repairRunning: true }).state, 'fail');
  assert.equal(C.integrityVerdict({ manifestMissing: true }).state, 'unknown');
  assert.equal(C.integrityVerdict(null).state, 'unknown');
});

test('распил: поиск утечек и proof-скелет без секретов', () => {
  assert.deepEqual(C.findSecretLeaks({ x: 'hello' }, []), []);
  assert.deepEqual(C.findSecretLeaks({ x: 'live-secret-value' }, ['live-secret-value']), [
    'live-secret',
  ]);
  assert.equal(C.findSecretLeaks({ x: 'user@mail.com' }, []).length, 1);
  const proof = C.regressionProofSkeleton({
    fingerprint: 'abcdef0123456789abcdef01',
    class: 'network',
    sampleName: 'Error',
    sampleMessage: 'boom token=sekret',
  });
  assert.match(proof, /proof кластера abcdef0123456789 \(класс: network\)/);
  assert.equal(proof.includes('sekret'), false);
});

test('распил: API ai-monitoring230 прежний, реэкспорт === ядру', () => {
  assert.deepEqual(Object.keys(M), [
    'MAX_CLUSTERS',
    'ANALYZE_COOLDOWN_MS',
    'CLASS_SEVERITY',
    'SEVERITY_RANK',
    'normalizeForFingerprint',
    'eventSignature',
    'severityOf',
    'integrityVerdict',
    'findSecretLeaks',
    'regressionProofSkeleton',
    'createMonitor',
  ]);
  for (const k of [
    'CLASS_SEVERITY',
    'SEVERITY_RANK',
    'normalizeForFingerprint',
    'eventSignature',
    'severityOf',
    'integrityVerdict',
    'findSecretLeaks',
    'regressionProofSkeleton',
  ]) {
    assert.equal(M[k], C[k], k);
  }
  assert.equal(M.MAX_CLUSTERS, 200);
  assert.equal(M.ANALYZE_COOLDOWN_MS, 1800000);
  const mon = M.createMonitor({ now: () => 1000000 });
  const a = mon.observeError(new Error('net down 1'), { screen: 'main', version: '2.3.0' });
  const b = mon.observeError(new Error('net down 2'), {});
  assert.equal(a.isNew, true);
  assert.equal(b.isNew, false);
  assert.equal(b.cluster.count, 2);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('ai-monitoring-core230.js'), true);
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('ai-monitoring-core230.js'), true);
  assert.ok(ordering.indexOf('ai-monitoring-core230.js') < ordering.indexOf('ai-monitoring230.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'ai-monitoring-core230.js'"), true);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['ai-monitoring-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['ai-monitoring230.js', 'ai-monitoring-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});

test('KXD/KX09: state/status оба заданы — худший, ok не маскирует fail', () => {
  const HealthChecks = require('../health-checks230.js');
  // Известные значения checkState (образец KX09 в health-checks230).
  assert.equal(HealthChecks.checkState({ state: 'ok', status: 'fail' }), 'fail');
  assert.equal(HealthChecks.checkState({ state: 'fail', status: 'ok' }), 'fail');
  assert.equal(HealthChecks.checkState({ state: 'ok', status: 'warn' }), 'warn');
  assert.equal(HealthChecks.checkState({ state: 'ok', status: 'skip' }), 'unknown');
  assert.equal(HealthChecks.checkState({ state: 'ok' }), 'ok');
  assert.equal(HealthChecks.checkState({ status: 'fail' }), 'fail');
  assert.equal(HealthChecks.checkState({}), 'fail');
  assert.equal(HealthChecks.checkState({ state: '', status: 'fail' }), 'fail');
  assert.equal(HealthChecks.checkState({ state: 'bogus', status: 'ok' }), 'fail');
  // observeChecks: противоречие видно как fail-инцидент, не worst=ok.
  const mon = M.createMonitor({ now: () => 1000 });
  const r = mon.observeChecks([{ id: 'wg-api', state: 'ok', status: 'fail' }], { at: 1000 });
  assert.equal(r.worst, 'fail');
  assert.deepEqual(
    r.incidents.map((i) => i.id + ':' + i.state),
    ['wg-api:fail'],
  );
  assert.deepEqual(r.newFailures, ['wg-api']);
  // payload: в allowlist уходит худшее состояние, не маскированный ok.
  assert.deepEqual(
    mon.payload({ checks: [{ id: 'wg-api', state: 'ok', status: 'warn' }] }).checks,
    [{ id: 'wg-api', state: 'warn' }],
  );
  assert.deepEqual(
    mon.payload({ checks: [{ id: 'wg-api', state: 'ok', status: 'fail' }] }).checks,
    [{ id: 'wg-api', state: 'fail' }],
  );
  // Честный ok без противоречия остаётся ok в обоих путях.
  const mon2 = M.createMonitor({ now: () => 1000 });
  assert.equal(
    mon2.observeChecks([{ id: 'wg-api', state: 'ok', status: 'ok' }], { at: 1000 }).worst,
    'ok',
  );
  assert.deepEqual(mon2.payload({ checks: [{ id: 'wg-api', state: 'ok' }] }).checks, [
    { id: 'wg-api', state: 'ok' },
  ]);
});
