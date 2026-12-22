'use strict';
/* renderer-esbuild230.test.cjs — С13: план чанков, порядок исполнения,
 * релизный index.html не трогается, сборка в tmp при наличии esbuild.
 * Запуск: node --test tools/renderer-esbuild230.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const E = require('./renderer-esbuild230.cjs');
const root = path.join(__dirname, '..');
const indexPath = path.join(root, 'renderer', 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');

test('С13: parseScripts — sync/inline/defer известного документа', () => {
  const scripts = E.parseScripts(
    '<script src="a.js"></script><script src="b.js" defer></script><script>var x=1;</script>',
  );
  assert.equal(scripts.length, 3);
  assert.deepEqual(
    scripts.map((s) => [s.src, s.defer]),
    [
      ['a.js', false],
      ['b.js', true],
      [null, false],
    ],
  );
  const plan = E.planChunks(scripts, { 'a.js': 10, 'b.js': 10 });
  assert.deepEqual(
    plan.chunks.map((c) => c.file),
    ['chunk-sync.js', 'chunk-inline.js', 'chunk-defer-1.js'],
  );
});

test('С13: реальный index.html — все внешние скрипты в плане, порядок сохранён', () => {
  const scripts = E.parseScripts(html);
  const sizes = {};
  for (const s of scripts) {
    if (s.src) sizes[s.src] = fs.statSync(path.resolve(root, 'renderer', s.src)).size;
  }
  const plan = E.planChunks(scripts, sizes);
  const planned = plan.chunks.flatMap((c) => c.sources).filter((s) => !s.startsWith('<'));
  const expected = [
    ...scripts.filter((s) => s.src && !s.defer).map((s) => s.src),
    ...scripts.filter((s) => s.src && s.defer).map((s) => s.src),
  ];
  assert.deepEqual(planned, expected);
  // 22 Dec 2026 (Ф55E): ранний inline-блок вынесен в
  // renderer/early230.js — inline остался один (главный).
  assert.equal(plan.inlineCount, 1); // Ф31
  assert.ok(plan.chunks.length >= 4, 'чанков: ' + plan.chunks.length);
});

test('С13: сборка в tmp — чанки парсятся, dev-html без inline, релиз не тронут', async (t) => {
  let esbuild;
  try {
    esbuild = E.loadEsbuild();
  } catch (e) {
    console.log('esbuild недоступен: ' + e.message);
    t.skip('нет esbuild (npm ci в src)');
    return;
  }
  assert.ok(esbuild.esbuild);
  const before = crypto.createHash('sha256').update(fs.readFileSync(indexPath)).digest('hex');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'renderer-dev230-'));
  const manifest = await E.buildChunks({ outDir });
  const after = crypto.createHash('sha256').update(fs.readFileSync(indexPath)).digest('hex');
  assert.equal(after, before);
  assert.equal(manifest.releaseIndexUntouched, true);
  for (const chunk of manifest.chunks) {
    const code = fs.readFileSync(path.join(outDir, chunk.file), 'utf8');
    assert.doesNotThrow(() => new Function(code), chunk.file); // nosemgrep: blitz-no-eval blitz-new-function -- тест: проверка парсинга чанка
    assert.ok(chunk.bytes > 0, chunk.file);
  }
  const devHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const devScripts = E.parseScripts(devHtml);
  assert.ok(
    devScripts.every((s) => s.src),
    'в dev-html нет inline-скриптов',
  );
  assert.deepEqual(
    devScripts.map((s) => s.src),
    manifest.chunks.map((c) => c.file),
  );
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('С13: renderer-dev вне build.files и в gitignore', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(!pkg.build.files.some((f) => String(f).includes('renderer-dev')));
  const gitignore = fs.readFileSync(path.join(root, '..', '.gitignore'), 'utf8');
  // Фаза32 фронт H: живое дерево src-build/, зеркало канала src/.
  assert.match(gitignore, /(src-build|src)\/renderer-dev\//);
});

test('С13: dev-serve отдаёт CSS/assets fallback, traversal и исходники — нет', () => {
  const os = require('node:os');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'esb-dev-'));
  fs.writeFileSync(path.join(out, 'chunk-sync.js'), '// dev');
  const E = require('./renderer-esbuild230.cjs');
  assert.equal(E.resolveDevFile(out, 'chunk-sync.js'), path.join(out, 'chunk-sync.js'));
  assert.match(E.resolveDevFile(out, 'fonts.css'), /renderer[/\\]fonts\.css$/);
  assert.match(E.resolveDevFile(out, 'assets/icon.png'), /assets[/\\]icon\.png$/);
  assert.equal(E.resolveDevFile(out, '../main.js'), null);
  assert.equal(E.resolveDevFile(out, 'main.js'), null);
  assert.equal(E.resolveDevFile(out, 'package.json'), null);
  fs.rmSync(out, { recursive: true, force: true });
});
