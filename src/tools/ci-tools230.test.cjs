// ci-tools230.test.cjs — С7/С8/С12/ПСК1/ПТ1 (2.3.0): ci-retry,
// ci-annotate, screenshot-diff, code-quality-ratchet, coverage-ratchet.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const retry = require('./ci-retry.cjs');
const ann = require('./ci-annotate.cjs');

test('С7: ретрай только установочных команд, тесты запрещены', () => {
  assert.equal(retry.isInstallCommand(['npm', 'ci', '--ignore-scripts']), true);
  assert.equal(retry.isInstallCommand(['npm', 'install', '-g', 'x@1']), true);
  assert.equal(retry.isInstallCommand(['pip', 'install', '-r', 'r.txt']), true);
  assert.equal(retry.isInstallCommand(['python', '-m', 'pip', 'install', 'x']), true);
  assert.equal(retry.isInstallCommand(['node', '--test']), false);
  assert.equal(retry.isInstallCommand(['npm', 'test']), false);
  assert.equal(retry.isInstallCommand(['npm', 'add', 'x']), false);
  assert.equal(retry.isInstallCommand([]), false);
  const denied = retry.runWithRetry({ command: ['node', '--test'], attempts: 3 }, () => {
    throw new Error('runner не должен вызываться');
  });
  assert.equal(denied.code, 2);
  assert.equal(denied.attempts, 0);
});

test('С7: повтор только при сетевой ошибке, обычная ошибка — сразу стоп', () => {
  let n = 0;
  const flaky = retry.runWithRetry({ command: ['npm', 'ci'], attempts: 3, sleep: () => {} }, () => {
    n++;
    return n < 3
      ? { code: 1, output: 'npm error code ECONNRESET network' }
      : { code: 0, output: 'ok' };
  });
  assert.equal(flaky.code, 0);
  assert.equal(flaky.attempts, 3);
  const hard = retry.runWithRetry({ command: ['npm', 'ci'], attempts: 3, sleep: () => {} }, () => ({
    code: 1,
    output: 'npm error ERESOLVE conflict',
  }));
  assert.equal(hard.attempts, 1, 'несетевая ошибка не повторяется');
});

test('С7: shouldRetry — сеть да, битый lockfile нет, лимит попыток', () => {
  assert.equal(retry.shouldRetry('ETIMEDOUT registry.npmjs.org', 1, 3), true);
  assert.equal(retry.shouldRetry('HTTP 503 from registry', 2, 3), true);
  assert.equal(
    retry.shouldRetry('npm error ERESOLVE unable to resolve dependency tree', 1, 3),
    false,
  );
  assert.equal(retry.shouldRetry('ECONNRESET', 3, 3), false);
  assert.equal(retry.shouldRetry('', 1, 3), false);
});

test('С8: TAP-парсер находит падение с локацией и итогами', () => {
  const tap = [
    'TAP version 13',
    'ok 1 - первый',
    'not ok 2 - второй упал',
    '  ---',
    "  location: '/repo/src-build/tools/x.test.cjs:10:3'",
    "  error: 'expected 1 to equal 2'",
    '  ...',
    '# tests 2',
    '# pass 1',
    '# fail 1',
    '# skipped 0',
  ].join('\n');
  const failures = ann.parseTapFailures(tap);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].name, 'второй упал');
  assert.equal(failures[0].line, 10);
  assert.deepEqual(ann.tapTotals(tap), { tests: 2, pass: 1, fail: 1, skipped: 0 });
  const a = ann.annotationsFor(failures)[0];
  assert.match(a, /^::error file=/);
  assert.match(a, /line=10/);
  assert.ok(!a.includes('\n'), 'аннотация одна строка');
});

test('С8: таблица гейтов честно помечает skipped не зелёным', () => {
  const rows = ann.needsRows({
    unit: { result: 'success' },
    semgrep: { result: 'skipped' },
    security: { result: 'failure' },
  });
  const md = ann.summaryTable('gate/all', rows);
  assert.match(md, /unit \| ✅/);
  assert.match(md, /semgrep \| ⚠️ skipped \(не зелёный\)/);
  assert.match(md, /security \| ❌/);
});

const shot = require('./screenshot-diff.cjs');
const cq = require('./code-quality-ratchet.cjs');
const cov = require('./coverage-ratchet.cjs');
const wt = require('./agent-worktree.cjs');

function fakePng(w, h, fill) {
  const buf = Buffer.alloc(33, fill || 0);
  buf.writeUInt32BE(0x89504e47, 0);
  buf.writeUInt32BE(0x0d0a1a0a, 4);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
}

test('С12: screenshot-diff размеры=FAIL, хэш=changed, пропуск=FAIL', () => {
  assert.deepEqual(shot.pngSize(fakePng(800, 600)), { width: 800, height: 600 });
  assert.equal(shot.pngSize(Buffer.from('not png')), null);
  const manifest = { 'a.png': shot.describe(fakePng(800, 600, 1)) };
  assert.deepEqual(shot.diffManifest({ 'a.png': shot.describe(fakePng(800, 600, 1)) }, manifest), {
    problems: [],
    changed: [],
    maskedOnly: [],
    aaOnly: [],
    bgResample: [],
    excluded: [],
  });
  // Ф55 фронт C: изменение вне масок времени — FAIL, не warning.
  const changed = shot.diffManifest({ 'a.png': shot.describe(fakePng(800, 600, 2)) }, manifest);
  assert.deepEqual(changed.changed, ['a.png']);
  assert.equal(changed.problems.length, 1);
  assert.equal(
    shot.diffManifest({ 'a.png': shot.describe(fakePng(1024, 600, 1)) }, manifest).problems.length,
    1,
  );
  assert.equal(shot.diffManifest({}, manifest).problems.length, 1);
  assert.equal(
    shot.diffManifest({ 'b.png': shot.describe(fakePng(1, 1)) }, manifest).problems.length,
    2,
  );
});

test('ПСК1: ратчет дублей и границ — рост красный, baseline зелёный', () => {
  const base = { percentage: 1.17, ceilingPercentage: 1.3, clones: 107, sources: 337 }; // ПDH1849D16-ZGY02
  assert.deepEqual(
    cq.checkJscpd({ statistics: { total: { percentage: 1.2, clones: 110, sources: 337 } } }, base),
    [],
  );
  assert.equal(
    cq.checkJscpd({ statistics: { total: { percentage: 1.31, clones: 120, sources: 337 } } }, base)
      .length,
    1,
  );
  assert.equal(cq.checkJscpd({}, base).length, 1, 'нет отчёта = не доказано');
  const depBase = { violationsByRule: { 'no-circular': 9 }, modules: 322 }; // ПDH1849D16-ZGY02
  const rep = (n, rule) => ({
    summary: {
      totalCruised: 322,
      violations: Array.from({ length: n }, () => ({ rule: { name: rule || 'no-circular' } })),
    },
  });
  assert.deepEqual(cq.checkDepcruise(rep(9), depBase), []);
  assert.equal(cq.checkDepcruise(rep(10), depBase).length, 1);
  assert.equal(
    cq.checkDepcruise(rep(1, 'renderer-not-main'), depBase).length,
    1,
    'правило вне baseline = FAIL',
  );
});

test('ПТ1: coverage lcov парсится, пустой и ниже пола — FAIL', () => {
  const stats = cov.parseLcov('SF:a.js\nLF:100\nLH:80\nend_of_record\nSF:b.js\nLF:50\nLH:25\n');
  assert.equal(stats.files, 2);
  assert.equal(stats.percent, 70);
  assert.deepEqual(cov.checkCoverage(stats, { floorPercent: 65, measuredAt: 'x' }), []);
  assert.equal(cov.checkCoverage(stats, { floorPercent: 71, measuredAt: 'x' }).length, 1);
  assert.equal(cov.checkCoverage(cov.parseLcov(''), { floorPercent: 0 }).length, 1);
});

test('С3: имена пакетов, пути worktree, домены владения', () => {
  assert.equal(wt.validPackageName('ci-gates'), true);
  assert.equal(wt.validPackageName('../evil'), false);
  assert.equal(wt.validPackageName('A'), false);
  assert.match(wt.worktreePath('/home/x/blitz-stats-exe-v2', 'ci'), /blitz-stats-exe-v2-wt-ci$/);
  assert.equal(wt.branchName('ci'), 'agent/ci');
  assert.deepEqual(wt.domainsForFiles(['.github/workflows/unit-tests.yml']), ['ci']);
  assert.deepEqual(wt.domainsForFiles(['src-build/renderer/app.js', 'installer.nsi']), [
    'installer',
    'renderer',
  ]);
});

test('Ф55E: renderer inline под потолком, подписи периода/формы — класс .nwl, вкладки не рвут слова', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const inline = require('./renderer-inline-ratchet.cjs');
  // Seeded: inventory считает только inline-скрипты, не внешние и не CSS.
  const seeded = inline.inventory(
    '<style>.nwl{white-space:nowrap}</style><script>const a=1;</script>' +
      '<script src="x.js"></script><script>const b=22;</script>',
  );
  assert.equal(seeded.inlineBlocks, 2);
  assert.equal(seeded.inlineBytes, 'const a=1;const b=22;'.length);
  assert.deepEqual(seeded.external, ['x.js']);
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const inv = inline.inventory(html);
  assert.ok(
    inv.inlineBytes <= inline.CEILING_INLINE_BYTES,
    'inline ' + inv.inlineBytes + ' > потолка ' + inline.CEILING_INLINE_BYTES,
  );
  // Ф55D: ряд вкладок переносится целиком, слово не рвётся посредине.
  assert.match(html, /\.tabnav\{[^}]*flex-wrap:wrap/);
  assert.match(html, /\.tabnav \.btn\{[^}]*min-width:min-content;overflow-wrap:normal/);
  // Ф55D/E: «Период» и «Форма по» одной строкой классом из CSS,
  // не inline-стилем внутри шаблона (иначе inline снова вырастет).
  assert.match(
    html,
    /\.nwl\{display:flex;gap:8px;align-items:center;font-size:14px;white-space:nowrap;flex:none\}/,
  );
  assert.equal((html.match(/<label class=nwl[ >]/g) || []).length, 2);
  assert.ok(!html.includes('font-size:14px;white-space:nowrap;flex:none"'));
});
