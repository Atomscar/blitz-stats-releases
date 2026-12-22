// ci-gates230.test.cjs — semgrep WARNING-потолок, biome-ратчет по
// классам, честный SKIP nuclei/opengrep (2.3.0, домен CI/инструменты).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sem = require('./semgrep-gate.cjs');
const biome = require('./biome-ratchet.cjs');
const ext = require('./external-tools-gate.cjs');

function semData(rows, extra) {
  return Object.assign(
    {
      results: rows.map(([sev, id]) => ({
        check_id: id,
        path: 'src-build/main.js',
        start: { line: 1 },
        extra: { severity: sev },
      })),
      errors: [],
      paths: { scanned: ['src-build/main.js'] },
    },
    extra || {},
  );
}
const semBase = {
  warningCeiling: 3,
  warningsByRule: { 'blitz-no-console-in-main': 2, 'blitz-no-innerhtml-unsanitized': 1 },
};

test('semgrep: WARNING в потолке по классам — чисто, префикс opengrep срезается', () => {
  const data = semData([
    ['WARNING', 'semgrep.blitz-no-console-in-main'],
    ['WARNING', 'blitz-no-console-in-main'],
    ['WARNING', 'blitz-no-innerhtml-unsanitized'],
  ]);
  assert.deepEqual(sem.checkSemgrep(data, semBase), []);
  assert.equal(sem.ruleId('a.b.blitz-no-eval'), 'blitz-no-eval');
});

test('semgrep: ERROR, рост WARNING, новый класс, ошибки скана — FAIL', () => {
  assert.equal(sem.checkSemgrep(semData([['ERROR', 'blitz-no-eval']]), semBase).length, 1);
  const grown = semData([
    ['WARNING', 'blitz-no-console-in-main'],
    ['WARNING', 'blitz-no-console-in-main'],
    ['WARNING', 'blitz-no-console-in-main'],
  ]);
  // суммарно 3 = потолок, но по классу 3 > 2: рост класса не прячется.
  assert.equal(sem.checkSemgrep(grown, semBase).length, 1);
  const newClass = semData([['WARNING', 'blitz-new-rule']]);
  assert.match(sem.checkSemgrep(newClass, semBase)[0], /нового класса/);
  const scanErr = semData([], { errors: [{ type: 'ParseError' }] });
  assert.match(sem.checkSemgrep(scanErr, semBase)[0], /ошибок сканирования/);
  // 22 Dec 2026: ошибка скана называется поименно (файл + причина),
  // а не только числом — иначе красный CI не говорит, что чинить.
  const scanErrNamed = semData([], {
    errors: [{ path: 'web-blitz.js', message: 'Syntax error at line web-blitz.js:1\nдетали' }],
  });
  assert.match(sem.checkSemgrep(scanErrNamed, semBase)[0], /web-blitz\.js: Syntax error/);
  const empty = semData([], { paths: { scanned: [] } });
  assert.match(sem.checkSemgrep(empty, semBase)[0], /0 файлов/);
  assert.equal(sem.checkSemgrep(null, semBase).length, 1, 'нет отчёта != чисто');
  assert.equal(sem.checkSemgrep(semData([]), null).length, 1, 'нет baseline != чисто');
  const unknownSev = semData([['MEDIUM', 'blitz-no-eval']]);
  assert.equal(sem.checkSemgrep(unknownSev, semBase).length, 1);
});

function biomeReport(rows) {
  const diagnostics = rows.map(([severity, category]) => ({ severity, category }));
  return {
    diagnostics,
    summary: {
      changed: 0,
      unchanged: 600,
      errors: rows.filter((r) => r[0] === 'error').length,
      warnings: rows.filter((r) => r[0] === 'warning').length,
      infos: rows.filter((r) => r[0] === 'info').length,
      skipped: 0,
    },
  };
}
const biomeBase = {
  biome: {
    errors: 0,
    warnings: 2, // ПDH1849D16-ZGY09 итоги = сумме потолков
    infos: 1,
    byCategory: {
      'warning:lint/complexity/useOptionalChain': 2,
      'info:lint/style/useNodejsImportProtocol': 1,
    },
  },
};

test('biome: долг в потолке по классам — чисто; префикс reporter срезается', () => {
  const report = biomeReport([
    ['warning', 'lint/complexity/useOptionalChain'],
    ['warning', 'lint/complexity/useOptionalChain'],
    ['info', 'lint/style/useNodejsImportProtocol'],
  ]);
  assert.deepEqual(biome.checkBiome(report, biomeBase), []);
  const raw = 'The `json` reporter is experimental\n' + JSON.stringify(report);
  assert.deepEqual(biome.parseBiomeReport(raw), report);
  assert.equal(biome.parseBiomeReport('нет json'), null);
});

test('biome: error, рост класса, новый класс, обрезанный отчёт — FAIL', () => {
  const err = biomeReport([['error', 'lint/correctness/noUnusedVariables']]);
  assert.ok(biome.checkBiome(err, biomeBase).some((p) => p.includes('errors')));
  const grown = biomeReport([
    ['warning', 'lint/complexity/useOptionalChain'],
    ['warning', 'lint/complexity/useOptionalChain'],
    ['warning', 'lint/complexity/useOptionalChain'],
  ]);
  assert.ok(biome.checkBiome(grown, biomeBase).some((p) => p.includes('сверх потолка')));
  const newClass = biomeReport([['warning', 'lint/style/useConst']]);
  assert.ok(biome.checkBiome(newClass, biomeBase).some((p) => p.includes('новый класс')));
  const truncated = biomeReport([['warning', 'lint/complexity/useOptionalChain']]);
  truncated.summary.warnings = 99;
  assert.ok(biome.checkBiome(truncated, biomeBase).some((p) => p.includes('не сходится')));
  assert.equal(biome.checkBiome(null, biomeBase).length, 1);
  assert.equal(biome.checkBiome(biomeReport([]), {}).length, 1);
});

test('external-tools: нет инструмента/цели/правил — SKIP, не PASS', () => {
  assert.equal(ext.evaluateTool({ tool: 'nuclei', binExists: false }).status, 'skip');
  assert.equal(
    ext.evaluateTool({ tool: 'nuclei', binPath: 'nuclei', binExists: true, version: '3.11.1' })
      .status,
    'skip',
    'нет цели',
  );
  assert.equal(
    ext.evaluateTool({
      tool: 'opengrep',
      binPath: 'opengrep',
      binExists: true,
      version: '2.1.0',
      target: '.',
    }).status,
    'skip',
    'нет правил в репозитории',
  );
});

test('external-tools: прод-цель и чужая версия — FAIL, localhost+пин — ready', () => {
  const prod = ext.evaluateTool({
    tool: 'nuclei',
    binPath: 'nuclei',
    binExists: true,
    version: '3.11.1',
    target: 'https://blitz-stats.pages.dev/',
    rulesPath: 'templates',
    rulesExists: true,
  });
  assert.equal(prod.status, 'fail');
  const wrongVer = ext.evaluateTool({
    tool: 'opengrep',
    binPath: 'opengrep',
    binExists: true,
    version: '9.9.9',
    target: '.',
    rulesPath: 'rules.yml',
    rulesExists: true,
  });
  assert.equal(wrongVer.status, 'fail');
  const ready = ext.evaluateTool({
    tool: 'nuclei',
    binPath: 'nuclei',
    binExists: true,
    version: '3.11.1',
    target: 'http://127.0.0.1:4173/',
    rulesPath: 'templates',
    rulesExists: true,
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ext.isLocalhostTarget('http://localhost.evil.example/'), false);
  assert.equal(ext.isLocalhostTarget('file:///etc/passwd'), false);
});
