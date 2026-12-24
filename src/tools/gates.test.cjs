// gates.test.cjs — BX16 (2.3.0): собственный тест гейта.
// SKIP шага = провал, skip внутри unit вне allowlist = провал,
// unitStep перечисляет тесты с диска и несёт --test-timeout + TAP.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Gates = require('./gates.cjs');
// Синтетические TAP проб ниже границы полного набора — обход только
// явный и с причиной; сама граница стережётся test-count-floor230.test.cjs.
const SYNTH = { minTests: 0, minTestsReason: 'синтетический TAP пробы parseUnitTap' };

test('BX16: вердикт gates — SKIP и FAIL валят, все OK проходят', () => {
  assert.equal(Gates.gatesVerdict([{ name: 'unit', status: 'OK' }]).ok, true);
  assert.equal(Gates.gatesVerdict([{ name: 'unit', status: 'FAIL' }]).ok, false);
  const skipped = Gates.gatesVerdict([
    { name: 'unit', status: 'OK' },
    { name: 'gitleaks', status: 'SKIP' },
  ]);
  assert.equal(skipped.ok, false);
  assert.deepEqual(
    skipped.skipped.map((r) => r.name),
    ['gitleaks'],
  );
});

test('BX11: TAP skip вне allowlist — красный; allowlist с датой — зелёный', () => {
  const bad = Gates.parseUnitTap(
    'ok 1 - a\nok 2 - b # SKIP потому что лень\n# tests 2\n# skipped 1\n',
    undefined,
    SYNTH,
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.skippedCount, 1);
  assert.equal(bad.unallowed.length, 1);

  const allowed = Gates.parseUnitTap(
    'ok 1 - delta # SKIP BLITZ_DELTA_OLD_INSTALLER/BLITZ_DELTA_NEW_INSTALLER не заданы\n# tests 1\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n', // П25CR-QE05 полная сводка
    Date.parse('2026-12-12T00:00:00Z'),
    SYNTH,
  );
  assert.equal(allowed.ok, true);

  const expired = Gates.parseUnitTap(
    'ok 1 - delta # SKIP BLITZ_DELTA_OLD_INSTALLER не заданы\n# skipped 1\n',
    Date.parse('2027-06-01T00:00:00Z'),
    SYNTH,
  );
  assert.equal(expired.ok, false, 'allowlist истёк — skip снова красный');

  const counterOnly = Gates.parseUnitTap('# tests 3\n# skipped 2\n', undefined, SYNTH);
  assert.equal(counterOnly.ok, false, 'счётчик без строк SKIP не маскируется');

  const clean = Gates.parseUnitTap(
    'ok 1 - a\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n',
    undefined,
    SYNTH,
  ); // П25CR-QE05
  assert.equal(clean.ok, true, 'сводка # todo 0 — не todo-тест');

  // ПDB1/ПDB2-230: счётчик skip обязан сходиться со строками; todo красный.
  const mismatch = Gates.parseUnitTap(
    'ok 1 - x # SKIP @electron/asar не установлен\n# skipped 5\n# todo 0\n',
    undefined,
    SYNTH,
  );
  assert.equal(mismatch.ok, false, 'skipped=5 при 1 строке SKIP не проходит');
  const todo = Gates.parseUnitTap(
    'ok 1 - x # TODO позже\n# todo 1\n# skipped 0\n',
    undefined,
    SYNTH,
  );
  assert.equal(todo.ok, false, 'todo-тест не зелёный');
  // D-230: fail при allowlist-skip называется fail, а не «skip вне allowlist».
  const failed = Gates.parseUnitTap(
    'ok 1 - delta # SKIP BLITZ_DELTA_OLD_INSTALLER не заданы\nnot ok 2 - x\n' +
      '# tests 2\n# pass 0\n# fail 1\n# cancelled 0\n# skipped 1\n# todo 0\n',
    Date.parse('2026-12-12T00:00:00Z'),
    SYNTH,
  );
  assert.equal(failed.ok, false);
  assert.match(Gates.unitTapNote(failed), /^unit fail=1 notOk=1 tests=2 \(skip в allowlist: 1\)$/);
  assert.match(Gates.unitTapNote(bad), /^unit skip\/todo вне allowlist:/);
});

test('BX12/BX16: unitStep — timeout, TAP-репортёр, тесты с диска', () => {
  const step = Gates.unitStep();
  assert.ok(!step.skip, 'unitStep не SKIP: ' + (step.skip || ''));
  assert.ok(step.args.includes('--test-timeout=120000'));
  assert.ok(step.args.some((a) => a.startsWith('--test-reporter')));
  assert.ok(
    step.args.some((a) => a.endsWith('gates.test.cjs')),
    'новый тест подхватывается сам',
  );
  assert.equal(step.capture, true);
});

test('ПDT7-230: .cmd/.bat на Windows spawn-ится через shell, exe — нет', () => {
  assert.equal(Gates.spawnNeedsShell('biome.cmd', 'win32'), true);
  assert.equal(Gates.spawnNeedsShell('x.BAT', 'win32'), true);
  assert.equal(Gates.spawnNeedsShell('biome.exe', 'win32'), false);
  assert.equal(Gates.spawnNeedsShell('biome.cmd', 'linux'), false);
});

test('LX-230: actionlint/gitleaks без инструмента — FAIL с действием, не SKIP', () => {
  const saved = { ...process.env };
  try {
    // Чужая версия через env-бинарь (node под именем не подходит: basename).
    process.env.ACTIONLINT_BIN = '/nonexistent/actionlint';
    process.env.GITLEAKS_BIN = '/nonexistent/gitleaks';
    process.env.PATH = '/nonexistent-lx';
    for (const step of [Gates.actionlintStep(), Gates.gitleaksStep()]) {
      assert.ok(!step.skip, 'шаг не SKIP');
      if (typeof step.run === 'function') {
        const verdict = step.run();
        assert.equal(verdict.ok, false);
        assert.match(verdict.note, /install-gate-tools/);
      } else {
        // .tools установлен локально — реальный запуск закреплённой версии.
        assert.ok(
          step.cmd.includes('.tools') ||
            step.cmd.includes('actionlint') ||
            step.cmd.includes('gitleaks'),
        );
      }
    }
    assert.equal(Gates.GATE_TOOL_VERSIONS.actionlint, '1.7.12');
    assert.equal(Gates.GATE_TOOL_VERSIONS.gitleaks, '8.30.1');
  } finally {
    process.env = saved;
  }
});

test('A15: внутренний SKIP prepackage/pstat виден, не прячется за OK', () => {
  const pre = Gates.parseInternalSkips(
    'prepackage',
    '[PASS] biome — ok\n[SKIP] registry-proof — ID не дан\n[SKIP] manual-checklist — вручную\nИТОГ: PASS=800 FAIL=0 SKIP=2\n',
  );
  assert.deepEqual(pre, { count: 2, names: ['registry-proof', 'manual-checklist'] });
  assert.match(Gates.internalSkipNote('prepackage', '[SKIP] registry-proof — x\n'), /SKIP=1/);
  const pstat = Gates.parseInternalSkips(
    'pstat230',
    'semgrep: SKIP (не установлен)\nast-grep: ast-grep 0.51.3\nbaseline: OK\n',
  );
  assert.deepEqual(pstat, { count: 1, names: ['semgrep'] });
  assert.equal(Gates.internalSkipNote('pstat230', 'semgrep: 1.0\nast-grep: 0.51.3\n'), '');
  assert.equal(Gates.pstat230Step().captureKind, 'internal-skip');
  const preStep = Gates.prepackageStep();
  assert.ok(preStep.skip || preStep.captureKind === 'internal-skip');
});

test('A15: gateToolFail сохраняет деталь чужой версии', () => {
  const verdict = Gates.gateToolFail('actionlint', 'actionlint чужая версия: /x/actionlint').run();
  assert.equal(verdict.ok, false);
  assert.match(verdict.note, /чужая версия: \/x\/actionlint/);
  assert.match(verdict.note, /install-gate-tools/);
});
