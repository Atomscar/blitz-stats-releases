'use strict';
// Волна A15: связка процессных гейтов с CI на известных значениях,
// с негативными контролями (дрейф/skipped/рост инлайна красные).
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const CI = require('./process-ci230.cjs');
const G = require('./process-gates230.cjs');
const { MIN_TESTS } = require('./test-count-floor230.cjs');

const GATE_YAML = [
  'name: gate/all',
  'on:',
  '  merge_group:',
  'jobs:',
  '  gate-all:',
  '    needs: [unit, process]',
  '    if: always()',
].join('\n');
const VERDICT = "const EXPECTED_JOBS = ['unit', 'process'];";

test('ПSKILL6 sync: needs=EXPECTED зелёный, дрейф/paths/continue-on-error красные', () => {
  assert.deepEqual(CI.gateAllSync(GATE_YAML, VERDICT, 'x'), []);
  assert.ok(CI.gateAllSync(GATE_YAML.replace('unit, process', 'unit'), VERDICT, 'x').length > 0);
  assert.ok(CI.gateAllSync(GATE_YAML + '\n    paths: ["src/**"]', VERDICT, 'x').length > 0);
  assert.ok(CI.gateAllSync(GATE_YAML + '\n    continue-on-error: true', VERDICT, 'x').length > 0);
  assert.ok(CI.gateAllSync(GATE_YAML.replace('merge_group:', 'push:'), VERDICT, 'x').length > 0);
  assert.deepEqual(CI.reusableFailures('on:\n  workflow_call:\n', 'y'), []);
  assert.equal(CI.reusableFailures('on:\n  push:\n', 'y').length, 1);
});

test('change-size numstat: строки/файлы/бинарные считаются, high красный', () => {
  const parsed = CI.parseNumstat('10\t2\tsrc-build/a.js\n-\t-\tassets/logo.png\n5\t0\tb.md\n');
  assert.deepEqual(parsed, {
    files: ['src-build/a.js', 'assets/logo.png', 'b.md'],
    added: 15,
    deleted: 2,
  });
  assert.equal(G.changeSizeRisk(parsed).level, 'low');
  const big = CI.parseNumstat('900\t300\tsrc-build/main.js\n');
  assert.equal(G.changeSizeRisk(big).ok, false);
});

test('CLI --change-size: high exit 1, --warn-only exit 0, малый exit 0', () => {
  const run = (input, args) =>
    spawnSync(
      process.execPath,
      [path.join(__dirname, 'process-gates230.cjs'), '--change-size', ...args],
      {
        input,
        encoding: 'utf8',
      },
    );
  assert.equal(run('900\t300\tsrc-build/main.js\n', []).status, 1);
  assert.equal(run('900\t300\tsrc-build/main.js\n', ['--warn-only']).status, 0);
  assert.equal(run('1\t1\ta.js\n', []).status, 0);
});

test('CLI --test-health: TAP сводка гейтит, нет файла SKIP exit 3', () => {
  const tap = path.join(__dirname, '.tmp-test-health.tap');
  fs.writeFileSync(tap, '# tests ' + MIN_TESTS + '\n# pass ' + MIN_TESTS + '\n# fail 0\n');
  try {
    const ok = spawnSync(
      process.execPath,
      [path.join(__dirname, 'process-gates230.cjs'), '--test-health', tap],
      { encoding: 'utf8' },
    );
    assert.equal(ok.status, 0, ok.stderr);
    fs.writeFileSync(tap, '# tests ' + MIN_TESTS + '\n# pass ' + (MIN_TESTS - 1) + '\n# fail 1\n');
    const bad = spawnSync(
      process.execPath,
      [path.join(__dirname, 'process-gates230.cjs'), '--test-health', tap],
      { encoding: 'utf8' },
    );
    assert.equal(bad.status, 1);
    fs.writeFileSync(tap, '# tests 10\n# pass 10\n# fail 0\n');
    const below = spawnSync(
      process.execPath,
      [path.join(__dirname, 'process-gates230.cjs'), '--test-health', tap],
      { encoding: 'utf8' },
    );
    assert.equal(below.status, 1, 'набор ниже границы красный в CLI');
    assert.match(below.stderr, /ниже нижней границы/);
  } finally {
    fs.rmSync(tap, { force: true });
  }
  const skip = spawnSync(
    process.execPath,
    [path.join(__dirname, 'process-gates230.cjs'), '--test-health', '/nonexistent.tap'],
    { encoding: 'utf8' },
  );
  assert.equal(skip.status, 3);
});

test('CSP ратчет: рост инлайна и вечный unsafe-inline красные', () => {
  const headers = [
    "  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'",
    "  Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' https://example.com",
  ].join('\n');
  const html = '<script>1</script><script src="a.js"></script><button onclick="x()">';
  assert.deepEqual(CI.cspInline(html), { inlineScripts: 1, handlers: 1, total: 2 });
  assert.equal(CI.cspRatchet(headers, html, { inlineTotalMax: 2 }).ok, true);
  assert.equal(CI.cspRatchet(headers, html, { inlineTotalMax: 1 }).ok, false, 'рост красный');
  assert.equal(
    CI.cspRatchet(headers, '<script src="a.js"></script>', { inlineTotalMax: 2 }).ok,
    false,
    'инлайн убрали — unsafe-inline обязан уйти',
  );
  assert.equal(
    CI.cspRatchet(headers.replace('unsafe-inline', 'unsafe-eval'), html, { inlineTotalMax: 2 }).ok,
    false,
  );
});

test('libyears из npm: даты по версиям, нет версии — красный без выдумки', () => {
  const registry = {
    budgetYears: 5,
    deps: [{ name: 'a', version: '^1.0.0', currentDate: null, latestDate: null, eol: null }],
  };
  const docs = {
    a: {
      'dist-tags': { latest: '2.0.0' },
      time: { '1.0.0': '2024-01-01T00:00:00.000Z', '2.0.0': '2025-01-01T00:00:00.000Z' },
    },
  };
  const r = CI.libyearsFromNpm(registry, docs);
  assert.equal(r.ok, true, r.failures.join(';'));
  assert.equal(r.registry.deps[0].currentDate, '2024-01-01');
  assert.equal(r.registry.deps[0].latestVersion, '2.0.0');
  assert.equal(G.libyears(r.registry.deps, { budgetYears: 5 }).totalYears, 1);
  assert.equal(CI.libyearsFromNpm(registry, {}).ok, false);
  assert.equal(CI.libyearsFromNpm({ deps: [] }, docs).ok, false);
});

test('реестры PRR/naive/bus: честный невыполненный статус, вакуум красный', () => {
  const good = {
    reviewedAt: '2026-12-13',
    prr: [{ id: 'gate', owner: 'o', gateRef: 'gate/all' }],
    naiveUser: { status: 'не выполнен: нужен человек', rounds: [] },
    busDrill: { status: 'не выполнен', lastDrill: null },
    strykerBreak: { pending: true },
  };
  const now = Date.parse('2026-12-13T00:00:00Z');
  assert.deepEqual(CI.registriesExtra(good, { now }), []);
  assert.ok(
    CI.registriesExtra({ ...good, naiveUser: { status: 'ok', rounds: [] } }, { now }).length > 0,
  );
  assert.ok(CI.registriesExtra({ ...good, prr: [{ id: 'x' }] }, { now }).length > 0);
  assert.ok(
    CI.registriesExtra(good, { now: Date.parse('2027-03-01T00:00:00Z') }).length > 0,
    'просроченное ревью красное',
  );
});

test('дерево волны A15: checkTreeExtra чист на живом дереве', () => {
  const exeRoot = path.resolve(__dirname, '..', '..');
  const webRoot = path.resolve(exeRoot, '..', 'blitz-stats-web');
  const failures = CI.checkTreeExtra(exeRoot, fs.existsSync(webRoot) ? webRoot : null);
  assert.deepEqual(failures, []);
});
