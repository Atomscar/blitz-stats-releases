// agent-worktree.cjs — С3 (2.3.0): изоляция параллельных агентов.
// Один пакет = отдельное git worktree + ветка agent/<пакет>, чтобы
// параллельные ремонты не затирали друг друга в одном дереве
// (класс аварий 13 Dec: движущееся дерево, чужие промежуточные
// состояния в чужих proof). Скрипт НЕ коммитит и НЕ пушит: только
// создаёт/показывает/убирает worktree и печатает карту владения.
// Без git-репозитория честно отказывает (локальное дерево без .git
// изолировать worktree нельзя — нужен клон).
// Запуск: node tools/agent-worktree.cjs create <пакет> [--base main]
//         node tools/agent-worktree.cjs list
//         node tools/agent-worktree.cjs remove <пакет>
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Карта владения: домен -> каталоги. Два пакета одного домена
// параллельно не запускать даже в разных worktree (конфликт слияния
// почти гарантирован); разные домены — можно.
const OWNERSHIP = Object.freeze({
  ci: ['.github/workflows/', 'src-build/tools/ci-*.cjs', 'src-build/tools/gates.cjs'],
  installer: ['installer.nsi', 'portable.nsi', 'src-build/tools/build-makensis.cjs'],
  ota: [
    'src-build/*update*.js',
    'src-build/tools/make-latest-yml.js',
    'src-build/tools/verify-release-channel.js',
  ],
  license: ['src-build/*license*.js', 'src-build/*trial*.js'],
  renderer: ['src-build/renderer/'],
  session: ['src-build/session*.js', 'src-build/*widget*.js'],
  replay: ['src-build/*replay*.js'],
  security: ['src-build/*integrity*.js', 'src-build/tools/set-fuses.js', '.semgrep/'],
});

function validPackageName(name) {
  return /^[a-z0-9][a-z0-9-]{1,40}$/.test(String(name || ''));
}

function worktreePath(repoRoot, pkg) {
  return path.join(path.dirname(repoRoot), path.basename(repoRoot) + '-wt-' + pkg);
}

function branchName(pkg) {
  return 'agent/' + pkg;
}

function domainsForFiles(files) {
  const hit = new Set();
  for (const f of files || []) {
    const norm = String(f).replace(/\\/g, '/');
    for (const [domain, patterns] of Object.entries(OWNERSHIP))
      for (const p of patterns) {
        const rx = new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'));
        if (rx.test(norm)) hit.add(domain);
      }
  }
  return [...hit].sort();
}

function git(repoRoot, args) {
  const r = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный git, args только внутренние литералы, без shell
  return {
    code: r.status == null ? 1 : r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
  };
}

if (require.main === module) {
  const [cmd, pkg] = process.argv.slice(2);
  const repoRoot = path.join(__dirname, '..', '..');
  const probe = git(repoRoot, ['rev-parse', '--git-dir']);
  if (probe.code !== 0) {
    console.error(
      '::error::agent-worktree: ' +
        repoRoot +
        ' не git-репозиторий — ' +
        'изоляция worktree невозможна, нужен клон с .git (честный отказ, не имитация)',
    );
    process.exit(2);
  }
  if (cmd === 'list') {
    process.stdout.write(git(repoRoot, ['worktree', 'list']).out);
    console.log('Карта владения доменов:');
    for (const [d, p] of Object.entries(OWNERSHIP)) console.log('  ' + d + ': ' + p.join(', '));
  } else if ((cmd === 'create' || cmd === 'remove') && validPackageName(pkg)) {
    const wt = worktreePath(repoRoot, pkg);
    const res =
      cmd === 'create'
        ? git(repoRoot, ['worktree', 'add', '-b', branchName(pkg), wt, 'HEAD'])
        : git(repoRoot, ['worktree', 'remove', wt]);
    process.stdout.write(res.out);
    if (res.code === 0 && cmd === 'create')
      console.log(
        'Пакет ' +
          pkg +
          ': дерево ' +
          wt +
          ', ветка ' +
          branchName(pkg) +
          '. Коммит/пуш — отдельными шагами владельца потока.',
      );
    process.exit(res.code);
  } else {
    console.error('Использование: agent-worktree.cjs create|remove <пакет a-z0-9-> | list');
    process.exit(2);
  }
}

module.exports = { OWNERSHIP, validPackageName, worktreePath, branchName, domainsForFiles };
