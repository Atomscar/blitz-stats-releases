'use strict';
// security-ci230.test.cjs — A-security-CI: ПСЕК4/8/10, ПSKILL6/9.
// Valid и invalid кейсы каждого вердикта; workflow дерева обязаны
// проходить ciRuntimeVerdict (дрейф конфига = красный тест).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scancodeVerdict, openvexVerdict, ciRuntimeVerdict } = require('./security-ci230.cjs');

const ROOT = path.join(__dirname, '..', '..');
const NOW = new Date('2026-12-13T18:00:00Z');

test('ПСЕК10 ScanCode: чистый отчёт зелёный, lgpl не copyleft', () => {
  const v = scancodeVerdict({
    files: [
      { path: 'assets/a.txt', license_expressions: ['mit'] },
      { path: 'vendor/b.js', detected_license_expression: 'lgpl-2.1-only' },
    ],
  });
  assert.equal(v.ok, true, v.problems.join('; '));
});

test('ПСЕК10 ScanCode: lgpl AND gpl красный, пустой скан красный', () => {
  const mixed = scancodeVerdict({
    files: [{ path: 'vendor/x.js', license_expressions: ['lgpl-2.1 AND gpl-3.0'] }],
  });
  assert.equal(mixed.ok, false);
  assert.equal(scancodeVerdict({ files: [] }).ok, false);
  assert.equal(scancodeVerdict({}).ok, false);
  assert.equal(
    scancodeVerdict({ files: [{ path: 'a', license_expressions: ['agpl-3.0'] }] }).ok,
    false,
  );
});

test('ПСЕК10 ScanCode: SPDX-зеркало не двоит FAIL (фронт C)', () => {
  const v = scancodeVerdict({
    files: [
      {
        path: 'assets/offline/README.md',
        license_expressions: ['(agpl-3.0 AND agpl-3.0-plus AND cc-by-sa-3.0) AND cc-by-sa-3.0'],
        detected_license_expression_spdx:
          '(AGPL-3.0-only AND AGPL-3.0-or-later AND CC-BY-SA-3.0) AND CC-BY-SA-3.0',
      },
    ],
  });
  assert.equal(v.ok, false);
  assert.equal(v.problems.length, 1, v.problems.join('; '));
});

test('ПСЕК10 ScanCode whitelist фаза32: ровно 1 файл+выражение, seeded красные', () => {
  const expr = '(agpl-3.0 AND agpl-3.0-plus AND cc-by-sa-3.0) AND cc-by-sa-3.0';
  const good = scancodeVerdict({
    files: [{ path: 'src-build/assets/offline/README.md', license_expressions: [expr] }],
  });
  assert.equal(good.ok, true, good.problems.join('; '));
  const otherExpr = scancodeVerdict({
    files: [{ path: 'src-build/assets/offline/README.md', license_expressions: ['gpl-3.0'] }],
  });
  assert.equal(otherExpr.ok, false, 'тот же файл с gpl-3.0 обязан быть красным');
  const otherFile = scancodeVerdict({
    files: [{ path: 'src-build/assets/other/README.md', license_expressions: [expr] }],
  });
  assert.equal(otherFile.ok, false, 'другой файл с тем же выражением обязан быть красным');
  const scanErr = scancodeVerdict({
    files: [
      {
        path: 'src-build/assets/offline/README.md',
        license_expressions: [expr],
        scan_errors: ['boom'],
      },
    ],
  });
  assert.equal(scanErr.ok, false, 'scan_errors whitelist не трогает');
});

const SBOM = { components: [{ name: 'glob', version: '14.0.9', purl: 'pkg:npm/glob@14.0.9' }] };
function vex(statements) {
  return {
    '@context': 'https://openvex.dev/ns/v0.2.0',
    author: 'Blitz Stats',
    timestamp: '2026-12-13T17:32:00Z',
    version: 2,
    statements,
  };
}

test('ПСЕК10 OpenVEX: пустой и привязанный к SBOM зелёные', () => {
  assert.equal(openvexVerdict(vex([]), SBOM, NOW).ok, true);
  const bound = vex([
    {
      vulnerability: { name: 'CVE-0000-0000' },
      products: [{ '@id': 'pkg:npm/glob@14.0.9' }],
      status: 'affected',
      action_statement: 'Апгрейд отдельным пакетом. Срок пересмотра: 2027-01-13',
    },
  ]);
  assert.equal(openvexVerdict(bound, SBOM, NOW).ok, true);
});

test('ПСЕК10 OpenVEX: протухший пакет вне SBOM и истёкший срок красные', () => {
  const stale = vex([
    {
      vulnerability: { name: 'glob@7.2.3' },
      products: [{ '@id': 'pkg:npm/glob@7.2.3' }],
      status: 'affected',
      action_statement: 'Срок пересмотра: 2027-01-13',
    },
  ]);
  assert.equal(openvexVerdict(stale, SBOM, NOW).ok, false);
  const expired = vex([
    {
      vulnerability: { name: 'CVE-0000-0000' },
      products: [{ '@id': 'pkg:npm/glob@14.0.9' }],
      status: 'affected',
      action_statement: 'Срок пересмотра: 2026-01-01',
    },
  ]);
  assert.equal(openvexVerdict(expired, SBOM, NOW).ok, false);
  assert.equal(openvexVerdict({ statements: [] }, SBOM, NOW).ok, false);
});

test('ПСЕК4/8, ПSKILL6/9: workflow дерева проходят ci-runtime', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  const wf = {};
  for (const f of fs
    .readdirSync(dir)
    .filter((n) => /\.ya?ml$/.test(n) /* П23WF234 оба расширения */)) {
    wf[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  }
  const v = ciRuntimeVerdict(wf);
  assert.equal(v.ok, true, v.problems.join('; '));
});

test('ПСЕК8/ПSKILL9: снятие weekly-ограничения и signer-пина краснит', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  const wf = {};
  for (const f of fs
    .readdirSync(dir)
    .filter((n) => /\.ya?ml$/.test(n) /* П23WF234 оба расширения */)) {
    wf[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  }
  const noWeekly = { ...wf };
  noWeekly['security-extra-nightly.yml'] = wf['security-extra-nightly.yml'].replace(
    "github.event.schedule == '23 5 * * 1'",
    'true',
  );
  assert.equal(ciRuntimeVerdict(noWeekly).ok, false);
  const noSigner = { ...wf };
  noSigner['av-release-gate.yml'] = wf['av-release-gate.yml'].replaceAll(
    '--signer-workflow',
    '--x',
  );
  assert.equal(ciRuntimeVerdict(noSigner).ok, false);
  const pathsGate = { ...wf };
  pathsGate['gate-all.yml'] = wf['gate-all.yml'].replace(
    'merge_group:',
    'merge_group:\n    paths: ["src/**"]',
  );
  assert.equal(ciRuntimeVerdict(pathsGate).ok, false);
});

test('ПСЕК10: OpenVEX дерева валиден против SBOM из lockfile', () => {
  const vexDoc = JSON.parse(fs.readFileSync(path.join(ROOT, '.github', 'openvex.json'), 'utf8'));
  const { buildSbom } = require('./sbom230.cjs');
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
  const v = openvexVerdict(vexDoc, buildSbom(lock), NOW);
  assert.equal(v.ok, true, v.problems.join('; '));
});
