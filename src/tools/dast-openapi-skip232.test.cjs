// Детектор QC 22 Dec 2026 23:32 CET: all-local вызывал dast только
// при существующем каталоге dast, а security-gates230 проверял
// openapi.json только при его наличии — отсутствующие каталог dast
// и корневой openapi.json тихо пропускались при заявленном
// «SKIP не зелёный». Теперь оба отсутствия краснеют поименно.
// Запуск: node --test tools/dast-openapi-skip232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TOOLS = __dirname;
const read = (name) => fs.readFileSync(path.join(TOOLS, name), 'utf8');

function checkNoSilentSkip(extra, gates) {
  assert.ok(
    !/existsSync\(path\.join\(root, 'dast'\)\)\s*cmdDast/.test(extra),
    'all-local: dast по-прежнему условный по каталогу dast (тихий пропуск)',
  );
  assert.ok(
    /^\s*cmdDast\(root\);/m.test(extra),
    'all-local: нет безусловного вызова cmdDast(root)',
  );
  assert.ok(
    gates.includes("fail('openapi.json: нет корневого openapi.json (SKIP не зелёный)')"),
    'security-gates230: отсутствие корневого openapi.json не краснеет поименно',
  );
}

test('dast и openapi не пропускаются тихо при отсутствии', () => {
  checkNoSilentSkip(read('security-extra230.cjs'), read('security-gates230.cjs'));
});

test('функционально: пустой корень краснеет поименно по dast и openapi', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dast-skip232-'));
  try {
    const extra = spawnSync(
      process.execPath,
      [path.join(TOOLS, 'security-extra230.cjs'), 'all-local', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(extra.status, 1, 'all-local на пустом корне обязан быть красным');
    assert.match(extra.stdout, /FAIL dast: нет dast\/nuclei-templates/);
    assert.match(extra.stdout, /FAIL dast: нет openapi\.json для Schemathesis/);
    const gates = spawnSync(process.execPath, [path.join(TOOLS, 'security-gates230.cjs'), tmp], {
      encoding: 'utf8',
    });
    assert.equal(gates.status, 1, 'security-gates230 на пустом корне обязан быть красным');
    assert.match(gates.stdout, /FAIL openapi\.json: нет корневого openapi\.json/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('seeded: условный dast и убранный fail openapi краснеют поименно', () => {
  const extra = read('security-extra230.cjs');
  const gates = read('security-gates230.cjs');
  assert.throws(
    () =>
      checkNoSilentSkip(
        extra.replace(
          'cmdDast(root);',
          "if (fs.existsSync(path.join(root, 'dast'))) cmdDast(root);",
        ),
        gates,
      ),
    /dast по-прежнему условный|нет безусловного вызова/,
  );
  assert.throws(
    () =>
      checkNoSilentSkip(
        extra,
        gates.replace(
          "fail('openapi.json: нет корневого openapi.json (SKIP не зелёный)')",
          'void 0',
        ),
      ),
    /openapi\.json не краснеет поименно/,
  );
});
