// watch-tests.cjs — С5 (2.2.9) + methods36-C M36 TIA (test impact
// analysis): watch-тесты по изменённому модулю и --only-changed.
//   npm run test:watch -- <имя-модуля>   один тест-файл в watch-режиме
//   npm run test:watch                   все tools/*.test.cjs
//   node tools/watch-tests.cjs --only-changed [--list]
//     TIA: changed files из git diff -> затронутые тесты по маппингу
//     модуль->тест; неизвестный изменённый файл -> полный прогон
//     (unknown -> full, безопасная сторона важнее выигрыша времени).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const APP_ROOT = path.join(__dirname, '..');

function allTestFiles() {
  return fs
    .readdirSync(__dirname)
    .filter((file) => file.endsWith('.test.cjs'))
    .sort()
    .map((file) => path.join('tools', file));
}

// ПDB5-230: TIA по графу импортов, а не только по совпадению имени.
// Раньше trend.js выбирал лишь tools/trend.test.cjs, а trend импортируют
// ещё 7 тестов — изменение общего модуля тихо не гоняло зависимые тесты.
// Граф: все *.js корня + renderer/*.js + tools/*.cjs, относительные
// require/requireHere; обратный BFS от изменённого файла до *.test.cjs.
function prodAndTestFiles() {
  const out = [];
  for (const name of fs.readdirSync(APP_ROOT)) {
    if (name.endsWith('.js')) out.push(name);
  }
  const renderer = path.join(APP_ROOT, 'renderer');
  if (fs.existsSync(renderer)) {
    for (const name of fs.readdirSync(renderer)) {
      if (name.endsWith('.js')) out.push('renderer/' + name);
    }
  }
  for (const name of fs.readdirSync(__dirname)) {
    if (name.endsWith('.cjs')) out.push('tools/' + name);
  }
  return out;
}

function resolveRequire(fromRel, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  for (const cand of [base, base + '.js', base + '.cjs', base + '/index.js']) {
    if (fs.existsSync(path.join(APP_ROOT, cand))) return cand;
  }
  return base.endsWith('.js') || base.endsWith('.cjs') ? base : base + '.js';
}

let importGraphCache = null;
function importersOf(rel) {
  if (!importGraphCache) {
    importGraphCache = new Map(); // imported -> Set(importer)
    for (const file of prodAndTestFiles()) {
      let text;
      try {
        text = fs.readFileSync(path.join(APP_ROOT, file), 'utf8');
      } catch {
        continue;
      }
      for (const m of text.matchAll(/(?:require|requireHere)\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const target = resolveRequire(file, m[1]);
        if (!target) continue;
        if (!importGraphCache.has(target)) importGraphCache.set(target, new Set());
        importGraphCache.get(target).add(file);
      }
    }
  }
  // Обратный BFS: тесты, достижимые из изменённого файла по цепочке
  // импортов (модуль -> модуль -> тест), а не только прямые импортёры.
  const tests = new Set();
  const seen = new Set([rel]);
  const queue = [rel];
  while (queue.length) {
    const cur = queue.shift();
    for (const importer of importGraphCache.get(cur) || []) {
      if (seen.has(importer)) continue;
      seen.add(importer);
      if (importer.endsWith('.test.cjs')) tests.add(importer);
      else queue.push(importer);
    }
  }
  return [...tests].sort();
}

// Маппинг changed file -> тесты: tools/x.test.cjs сам; x.js ->
// tools/x.test.cjs + все тесты-импортёры по графу; renderer/x.js так же.
// null = неизвестно (нужен полный прогон).
function testsForChangedFile(rel, exists) {
  const has = exists || ((p) => fs.existsSync(path.join(APP_ROOT, p)));
  const norm = String(rel || '').replace(/\\/g, '/');
  if (/^tools\/[\w-]+\.test\.cjs$/.test(norm)) return [norm];
  const base = path.posix.basename(norm).replace(/\.(js|cjs|mjs|html|json)$/, '');
  const candidate = 'tools/' + base + '.test.cjs';
  if (/\.(js|cjs|mjs)$/.test(norm)) {
    const selected = new Set(importersOf(norm));
    if (has(candidate)) selected.add(candidate);
    if (selected.size) return [...selected].sort();
    return null; // модуль без тестов и импортёров — unknown -> full
  }
  if (/\.(md|txt)$/.test(norm)) return [];
  return null; // unknown -> full run
}

function selectAffectedTests(changedFiles, exists) {
  const selected = new Set();
  for (const rel of changedFiles || []) {
    const tests = testsForChangedFile(rel, exists);
    if (tests === null) {
      return { full: true, reason: 'unknown changed file: ' + rel, testFiles: allTestFiles() };
    }
    for (const t of tests) selected.add(t);
  }
  return { full: false, reason: 'affected tests only', testFiles: [...selected].sort() };
}

function gitChangedFiles() {
  const out = [];
  for (const args of [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--name-only', '--cached'],
    ['ls-files', '--others', '--exclude-standard'],
  ]) {
    const r = spawnSync('git', args, { cwd: APP_ROOT, encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный git, args только литералы выше, без shell
    // ПDB4-230: ошибка git (нет репозитория/git, плохой cwd) — НЕ
    // «изменений нет». Раньше пустой список давал exit 0 без единого
    // теста: --only-changed в не-репозитории всегда был зелёным.
    if (r.error || r.status !== 0) {
      throw new Error(
        'git ' +
          args.join(' ') +
          ' не выполнился (status=' +
          r.status +
          (r.error ? ', ' + (r.error.code || r.error.message) : '') +
          '): ' +
          String(r.stderr || '')
            .trim()
            .slice(0, 300),
      );
    }
    out.push(...r.stdout.split('\n').filter(Boolean));
  }
  return [...new Set(out)].map((p) => {
    const abs = path.resolve(APP_ROOT, '..', p);
    const rel = path.relative(APP_ROOT, abs);
    return rel.startsWith('..') ? p : rel;
  });
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  const listOnly = args.includes('--list');
  let testFiles;
  if (args.includes('--only-changed')) {
    let changed;
    try {
      changed = gitChangedFiles();
    } catch (e) {
      console.error('[tia] ' + e.message);
      console.error('[tia] --only-changed без git невозможен; гоняй полный npm test');
      process.exit(2);
    }
    const sel = selectAffectedTests(changed);
    console.log(
      '[tia] changed files: ' +
        changed.length +
        '; ' +
        sel.reason +
        '; тестов: ' +
        sel.testFiles.length,
    );
    testFiles = sel.testFiles;
    if (!testFiles.length) {
      console.log('[tia] затронутых тестов нет');
      return;
    }
  } else {
    const name = args.find((a) => !a.startsWith('--'));
    if (name) {
      const rel = path.join('tools', name.replace(/\.test\.cjs$/, '') + '.test.cjs');
      if (!fs.existsSync(path.join(APP_ROOT, rel))) {
        console.error('[test:watch] нет файла ' + rel + ' — проверь имя модуля');
        console.error('[test:watch] создать пакет с тестом: npm run gen:package -- ' + name);
        process.exit(2);
      }
      testFiles = [rel];
    } else {
      testFiles = allTestFiles();
    }
  }
  if (listOnly) {
    console.log(testFiles.join('\n'));
    return;
  }
  const watch = !args.includes('--only-changed');
  console.log('[test:watch] node --test ' + (watch ? '--watch ' : '') + testFiles.join(' '));
  // biome-ignore format: nosemgrep обязан быть на строке вызова semgrep
  const child = spawn(process.execPath, ['--test', ...(watch ? ['--watch'] : []), ...testFiles], { // nosemgrep: blitz-no-shell-open-unchecked -- текущий Node, только тесты проекта, без shell
    cwd: APP_ROOT,
    stdio: 'inherit',
  });
  child.on('exit', (code) => process.exit(code === null ? 1 : code));
}

if (require.main === module) main();
module.exports = {
  testsForChangedFile,
  selectAffectedTests,
  allTestFiles,
  gitChangedFiles,
  importersOf,
};
