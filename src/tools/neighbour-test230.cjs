'use strict';
/*
 * neighbour-test230.cjs — фаза 32 фронт H: честный skip тестов,
 * которым нужно соседнее дерево workspace (web/license/ai-gateway/
 * error-reports/archive-installers/канал) или собранный dist.
 *
 * Проблема: тесты паритетa exe↔web читают ../../blitz-stats-web.
 * Локально дерево рядом есть и проверка полная; в изолированном CI
 * канала/зеркала соседа нет, и тест падал ENOENT (94 fail unit в
 * зеркале 17 Dec 2026), а не честно пропускался. Красный CI из-за
 * отсутствующего соседа маскировал настоящие дефекты.
 *
 * Механизм: обёртка над node:test. Callback выполняется как есть;
 * только ошибка вида «соседнее дерево отсутствует» (ENOENT /
 * MODULE_NOT_FOUND по пути с маркером соседа, либо assert с таким
 * ENOENT в сообщении) превращается в t.skip с канонической
 * причиной из allowlist gates.cjs (UNIT_SKIP_ALLOWLIST, срок
 * 2027-02-01). Любая другая ошибка — настоящий FAIL, не skip:
 * отсутствующий файл собственного дерева, assert по существу и
 * seeded-красные этим не прячутся.
 *
 * Использование в тесте вместо node:test:
 *   const test = require('./neighbour-test230.cjs');
 * Для файлов с чтением соседа на верхнем уровне (краш до первого
 * теста): const test = require('./neighbour-test230.cjs')
 *   .forTree('blitz-stats-web'); а top-level чтения — через
 * test.readNeighbour/test.requireNeighbour (без соседа каждый
 * тест файла поименный skip, значения не используются).
 */
const nodeTest = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const NEIGHBOURS = [
  'blitz-stats-web',
  'blitz-stats-license-server',
  'blitz-stats-ai-gateway',
  'blitz-stats-error-reports',
  'blitz-stats-archive-installers',
  'blitz-stats-release-2.2.4',
];

function skipReasonFor(err) {
  if (!err) return null;
  const text = String(err.path || '') + '\n' + String(err.message || err);
  const normalized = text.replace(/\\/g, '/');
  const missing =
    err.code === 'ENOENT' ||
    err.code === 'MODULE_NOT_FOUND' ||
    err.code === 'ERR_MODULE_NOT_FOUND' ||
    /ENOENT|Cannot find module|не прочитать|не найден/.test(normalized);
  if (!missing) return null;
  for (const tree of NEIGHBOURS) {
    if (normalized.includes(tree)) {
      return tree === 'blitz-stats-web'
        ? 'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально'
        : 'второе дерево не найдено рядом (' + tree + ')';
    }
  }
  if (normalized.includes('dist/win-unpacked')) {
    return 'нет собранного dist/win-unpacked — проверка только после сборки';
  }
  return null;
}

function wrapCallback(fn) {
  return async (t) => {
    try {
      await fn(t);
    } catch (err) {
      const reason = skipReasonFor(err);
      if (!reason) throw err;
      t.skip(reason);
    }
  };
}

function test(name, options, fn) {
  if (typeof options === 'function') return nodeTest(name, wrapCallback(options));
  if (typeof fn === 'function') return nodeTest(name, options, wrapCallback(fn));
  return nodeTest(name, options, fn);
}
// Остальной API node:test (describe/skip/only/before/after/mock...)
// пробрасывается как есть: обёртка меняет только callback теста.
for (const key of Object.keys(nodeTest)) {
  if (!(key in test)) test[key] = nodeTest[key];
}
test.skipReasonFor = skipReasonFor;

// Файл, читающий соседнее дерево на верхнем уровне: без соседа
// каждый тест файла — поименный skip (не краш файла и не тихий
// pass), с соседом — обычная обёртка выше. Путь соседа считается
// от tools/ как в тестах: ../../../<дерево> (workspace локально,
// родитель checkout в CI — там дерева нет).
function treeMissing(tree) {
  return !fs.existsSync(path.join(__dirname, '..', '..', '..', tree));
}
function forTree(tree) {
  if (!treeMissing(tree)) return test;
  const reason =
    tree === 'blitz-stats-web'
      ? 'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально'
      : 'второе дерево не найдено рядом (' + tree + ')';
  const skipped = (name, options, _fn) => {
    if (typeof options === 'function') return nodeTest(name, { skip: reason }, () => {});
    return nodeTest(name, { ...(options || {}), skip: reason }, () => {});
  };
  for (const key of Object.keys(nodeTest)) {
    if (!(key in skipped)) skipped[key] = nodeTest[key];
  }
  skipped.readNeighbour = test.readNeighbour;
  skipped.requireNeighbour = test.requireNeighbour;
  skipped.forTree = forTree;
  return skipped;
}
test.forTree = forTree;
test.treeMissing = treeMissing;
// Безопасные top-level чтения соседа для файлов на forTree: без
// соседа тесты всё равно skip, значения не используются; с
// соседом — настоящее чтение/require, как раньше.
test.readNeighbour = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
// Корень зеркала канала: локально соседнее дерево, в самом зеркале
// (CI канала) — собственный корень репозитория, а не отсутствующий
// сосед с тем же именем. Признак зеркала: src/package.json +
// installer.nsi в корне.
test.mirrorRoot = (root) => {
  const neighbour = path.join(root, '..', 'blitz-stats-release-2.2.4', 'releases-repo');
  if (fs.existsSync(neighbour)) return neighbour;
  if (
    fs.existsSync(path.join(root, 'src', 'package.json')) &&
    fs.existsSync(path.join(root, 'installer.nsi'))
  ) {
    return root;
  }
  return neighbour;
};
test.requireNeighbour = (file) => (fs.existsSync(file) ? require(file) : {});

module.exports = test;
