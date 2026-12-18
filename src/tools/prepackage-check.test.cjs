// prepackage-check.test.cjs — гейт профилактики в unit-сьюте gates:
// полный набор фикстур test-prepackage-check-230.cjs (51 проверка) +
// шаг pipeline: без списка — default все prod-JS (H-230), вне дерева
// приложения SKIP, с нарушением FAIL блокирует.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { prepackageStep } = require('./prepackage-gate230.cjs');

test('prepackage: фикстуры 51/0 (модуль>600, пустой catch, require мимо build.files)', () => {
  const run = spawnSync(process.execPath, [path.join(__dirname, 'test-prepackage-check-230.cjs')], {
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.match(run.stdout, /ИТОГ ТЕСТОВ: PASS=51 FAIL=0/);
  assert.equal(run.status, 0);
});

test('prepackage pipeline: default prod-список, вне дерева SKIP, нарушение — exit 1', () => {
  assert.ok(prepackageStep(__dirname, {}, []).skip, 'tools/ не дерево приложения — SKIP');
  const def = prepackageStep(path.join(__dirname, '..'), {}, []);
  assert.ok(def.cmd && !def.skip, 'без списка в дереве приложения — default, не SKIP');
  const listed = def.args[def.args.indexOf('--files') + 1].split(',');
  assert.ok(listed.includes('main.js') && listed.includes('renderer/game-features-core.js'));
  assert.ok(listed.length > 200, 'default покрывает prod-JS: ' + listed.length);
  assert.ok(!listed.some((f) => f.endsWith('.min.js') || f.includes('.test.')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prepackage-gate-'));
  const bad = path.join(dir, 'bad.js');
  fs.writeFileSync(bad, "'use strict';\ntry { f(); } catch (e) {}\n");
  const step = prepackageStep(dir, { PREPACKAGE_FILES: bad }, []);
  const run = spawnSync(step.cmd, step.args, { cwd: step.cwd, encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /\[FAIL\] empty-catch/);
});

test('Ф56K biome: win32 кандидаты — exe первым, extensionless нет', () => {
  const P = require('./prepackage-check.cjs');
  const win = P.biomeCandidatesForRoot('C:\\repo\\src', 'win32').map((c) => c.replace(/\\/g, '/'));
  assert.ok(win[0].endsWith('node_modules/@biomejs/cli-win32-x64/biome.exe'), win.join('|'));
  assert.ok(win.at(-1).endsWith('node_modules/.bin/biome.cmd'), win.join('|'));
  assert.ok(!win.some((c) => c.endsWith('/.bin/biome')), 'extensionless на win32 не кандидат');
  const lin = P.biomeCandidatesForRoot('/repo/src', 'linux');
  assert.deepEqual(lin, [path.join('/repo/src', 'node_modules', '.bin', 'biome')]);
});

test('Ф56K tree-mode: default без SKIP, пакетный режим SKIP сохраняет, смешение FAIL', () => {
  const tool = path.join(__dirname, 'prepackage-check.cjs');
  // Файл внутри дерева + настоящий biome: вне дерева и --no-biome
  // дают свои честные SKIP, strict-skip краснел бы не по tree-mode.
  const run = (args) =>
    spawnSync(process.execPath, [tool, '--files', 'delta-cache-io.js', ...args], {
      cwd: path.join(__dirname, '..'),
      encoding: 'utf8',
      timeout: 60000,
    });
  const tree = run(['--tree-mode', '--strict-skip']);
  assert.equal(tree.status, 0, tree.stdout);
  assert.match(tree.stdout, /\[PASS\] registry-proof — режим полного дерева/);
  assert.match(tree.stdout, /\[PASS\] manual-checklist — режим полного дерева/);
  assert.ok(!tree.stdout.includes('[SKIP] registry-proof'));
  const pkg = run(['--strict-skip']);
  assert.equal(pkg.status, 1, 'пакетный режим без id/proof по-прежнему красный');
  assert.match(pkg.stdout, /\[SKIP\] registry-proof/);
  const mixed = run(['--tree-mode', '--id', 'ZZ']);
  assert.equal(mixed.status, 1);
  assert.match(mixed.stdout, /\[FAIL\] tree-mode/);
  const def = prepackageStep(path.join(__dirname, '..'), {}, []);
  assert.ok(def.args.includes('--tree-mode'), 'gates default = tree-mode');
  const listed = prepackageStep(path.join(__dirname, '..'), { PREPACKAGE_FILES: 'main.js' }, []);
  assert.ok(!listed.args.includes('--tree-mode'), 'явный пакет — не tree-mode');
});
