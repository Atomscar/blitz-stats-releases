// trace-matrix-empty232.test.cjs — П22TRACE232: валидатор машинной
// матрицы трассировки не пропускает пустую запись: пустой список
// кода, пустое название и дубли внутри списков кода, тестов и
// элементов управления краснеют поименно при любом статусе, включая
// WEAKLY_VERIFIED (контроль качества 22 Dec 2026 21:20 CET).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const perTest = require('./per-test-coverage.cjs');

function fixture(requirements) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace232-'));
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(root, 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(root, 'renderer', 'index.html'), '<button id="btnOk"></button>');
  fs.writeFileSync(path.join(root, 'code.js'), "'use strict';\n");
  fs.writeFileSync(path.join(root, 'tools', 'code.test.cjs'), "require('../code.js');\n");
  fs.writeFileSync(
    path.join(root, 'tools', 'traceability-matrix.json'),
    JSON.stringify({ requirements }),
  );
  return root;
}

function req(over) {
  return Object.assign(
    {
      id: 'REQ-1',
      title: 'Требование',
      status: 'WEAKLY_VERIFIED',
      code: ['code.js'],
      tests: ['tools/code.test.cjs'],
      controls: ['btnOk'],
    },
    over,
  );
}

test('П22TRACE232 валидная матрица зелёная', () => {
  const r = perTest.checkTraceability(fixture([req({})]));
  assert.deepEqual(r.problems, []);
});

test('П22TRACE232 пустой список кода краснеет поименно при WEAKLY_VERIFIED', () => {
  const r = perTest.checkTraceability(fixture([req({ code: [] })]));
  assert.ok(
    r.problems.some((p) => p.includes('REQ-1') && p.includes('пустой список кода')),
    r.problems.join('; '),
  );
});

test('П22TRACE232 пустое название краснеет поименно', () => {
  for (const title of ['', '   ', undefined]) {
    const r = perTest.checkTraceability(fixture([req({ title })]));
    assert.ok(
      r.problems.some((p) => p.includes('REQ-1') && p.includes('пустое название')),
      String(title) + ': ' + r.problems.join('; '),
    );
  }
});

test('П22TRACE232 дубли внутри списков краснеют поименно', () => {
  const cases = [
    [{ code: ['code.js', 'code.js'] }, 'дубль в списке кода'],
    [{ tests: ['tools/code.test.cjs', 'tools/code.test.cjs'] }, 'дубль в списке тестов'],
    [{ controls: ['btnOk', 'btnOk'] }, 'дубль в списке элементов управления'],
  ];
  for (const [over, needle] of cases) {
    const r = perTest.checkTraceability(fixture([req(over)]));
    assert.ok(
      r.problems.some((p) => p.includes('REQ-1') && p.includes(needle)),
      needle + ': ' + r.problems.join('; '),
    );
  }
});

test('П22TRACE232 проба контроля: пустая запись и дубль кода не зелёные', () => {
  const r = perTest.checkTraceability(
    fixture([
      req({ id: 'REQ-1', title: '', code: [] }),
      req({ id: 'REQ-2', code: ['code.js', 'code.js'] }),
    ]),
  );
  assert.equal(r.ok, false);
  assert.ok(r.problems.length >= 3, r.problems.join('; '));
});
