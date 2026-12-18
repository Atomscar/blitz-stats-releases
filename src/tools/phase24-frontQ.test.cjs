// phase24-frontQ.test.cjs — useful №1278/1279 (фаза 24, фронт Q), exe.
// nft-гейт упаковки (compareTrace) и process.report с excludeEnv.
// Seeded negative внутри.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const tool = require(path.join(__dirname, 'pack-nft-trace.cjs'));
const Core7 = require(path.join(ROOT, 'diagnostics-core7.js'));
const Diag2 = require(path.join(ROOT, 'diagnostics-core2.js'));

test('1278 compareTrace: покрытое и явные исключения не шумят', () => {
  const v = tool.compareTrace(
    [
      'main.js',
      'assets/offline/data/tanks.pb',
      'tools/vendor/register-scheme/index.js',
      'node_modules/x/index.js',
    ],
    ['main.js', '!assets/offline/data/tanks.pb', 'node_modules/register-scheme/**/*'],
  );
  assert.deepEqual(v.uncovered, []);
  assert.deepEqual(v.excluded, ['assets/offline/data/tanks.pb']);
});

test('Ф56K nft: cross-drive asset вне base игнорируется, локальный — нет', () => {
  // release-build #2: base D:\\a\\..., asset C:\\Users\\runneradmin\\AppData\\Local
  assert.equal(tool.isOutsideBaseRel('C:\\Users\\runneradmin\\AppData\\Local'), true);
  assert.equal(tool.isOutsideBaseRel('/home/runner/AppData/Local'), true);
  assert.equal(tool.isOutsideBaseRel('main.js'), false);
  assert.equal(tool.isOutsideBaseRel('tools\\vendor\\register-scheme\\index.js'), false);
  assert.equal(tool.isOutsideBaseRel('..\\outside.js'), false, "'..' отсекает сам nft");
});

test('1278 seeded: убранный из build.files модуль красный поименно', () => {
  const v = tool.compareTrace(['main.js', 'diagnostics.js'], ['main.js']);
  assert.deepEqual(v.uncovered, ['diagnostics.js']);
});

test('1278 @vercel/nft объявлен и в реестре зависимостей', () => {
  const pkg = require(path.join(ROOT, 'package.json'));
  assert.equal(pkg.devDependencies['@vercel/nft'], '1.11.22');
  const registry = fs.readFileSync(path.join(__dirname, 'deps-registry230.json'), 'utf8');
  assert.ok(registry.includes('@vercel/nft'));
  const gates = fs.readFileSync(path.join(__dirname, 'gates.cjs'), 'utf8');
  assert.ok(gates.includes('pack-nft-trace'));
});

test('1279 excludeEnv ставится до reportOnFatalError', () => {
  const order = [];
  const fake = {};
  for (const k of ['excludeEnv', 'excludeNetwork', 'directory', 'compact', 'reportOnFatalError']) {
    let v;
    Object.defineProperty(fake, k, {
      get: () => v,
      set: (nv) => {
        order.push(k);
        v = nv;
      },
    });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontq-unit-'));
  const setup = Core7.setupProcessReport({ report: fake, directory: dir });
  assert.equal(setup.ok, true);
  assert.equal(fake.excludeEnv, true);
  assert.ok(order.indexOf('excludeEnv') < order.indexOf('reportOnFatalError'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('1279 фикстура: JSON без environmentVariables, ротация 5', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontq-unit-'));
  const written = Core7.writeProcessReport({
    report: process.report,
    directory: dir,
    error: new Error('фикстура token=<redacted>'),
    scrub: (t) => t.replaceAll('FAKESECRET123', '[скрыто]'),
  });
  assert.equal(written.ok, true);
  const text = fs.readFileSync(written.file, 'utf8');
  assert.ok(!('environmentVariables' in JSON.parse(text)));
  assert.ok(!text.includes('FAKESECRET123'));
  for (let i = 0; i < 7; i += 1) {
    const f = path.join(dir, 'report-old-' + i + '.json');
    fs.writeFileSync(f, '{}');
    const past = new Date(Date.now() - (10 - i) * 60000);
    fs.utimesSync(f, past, past);
  }
  Core7.pruneProcessReports(dir, 5);
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).length, 5);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('1279 scrubObject режет environmentVariables на глубине', () => {
  const out = Diag2.scrubObject({
    header: { environmentVariables: { FAKE: 'FAKESECRET123' }, ok: 1 },
  });
  assert.ok(!JSON.stringify(out).includes('FAKESECRET123'));
  assert.equal(out.header.ok, 1);
});
