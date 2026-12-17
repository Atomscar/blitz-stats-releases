// ai-max-core230.test.cjs — 2.3.0, распил ai-max230.js (618->504):
// чистая часть (CHAIN/META, причины отказов, скраб, сводка провалов,
// снятие markdown) вынесена в ai-max-core230.js (138, UMD-ядро) ради
// ratchet ≤600. Известные значения (golden снят до распила),
// реэкспорт API ai-max230 (===), браузерный UMD-путь и регистрация.
// Запуск: node --test tools/ai-max-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const C = require('../ai-max-core230.js');
const A = require('../ai-max230.js');

test('распил: цепочка и причины — известные значения', () => {
  assert.deepEqual(C.CHAIN_ORDER, [
    'ollama',
    'gemini',
    'deepseek',
    'openrouter', // ZLR12
    'pollinations',
    'gateway',
    'local',
  ]);
  assert.equal(C.META.gateway.label, 'Облачный ИИ Workers AI (бесплатно, без ключа)');
  assert.equal(C.reasonRu('no-key'), 'нет ключа');
  assert.equal(C.reasonRu('__proto__'), '__proto__');
  assert.equal(C.reasonRu(null), 'недоступен');
  assert.equal(
    C.failureSummary([
      { id: 'gemini', status: 'skip', reason: 'no-key' },
      { id: 'pollinations', status: 'fail', reason: 'limit' },
      { id: 'local', status: 'ok', reason: null },
      null,
    ]),
    'Gemini: нет ключа; Pollinations: дневной лимит исчерпан (HTTP 402)',
  );
  assert.equal(
    C.stripMarkdown('# Заголовок\n**жир** [текст](https://x.y) `code`'),
    'Заголовок\nжир текст code',
  );
});

test('распил: API ai-max230 прежний, реэкспорт === ядру', () => {
  assert.deepEqual(Object.keys(A), [
    'CHAIN_ORDER',
    'CHAIN',
    'META',
    'reasonRu',
    'failureSummary',
    'stripMarkdown',
    'createBreaker',
    'runChain',
    'createSessionWatcher',
    'createAdviceGate',
    'gatewayDiagSummary',
  ]);
  for (const k of ['CHAIN_ORDER', 'reasonRu', 'failureSummary', 'stripMarkdown']) {
    assert.equal(A[k], C[k], k);
  }
  assert.deepEqual(
    A.CHAIN.map((s) => s.id),
    ['ollama', 'gemini', 'deepseek', 'openrouter', 'pollinations', 'gateway', 'local'],
  );
  assert.deepEqual(
    [...A.CHAIN_ORDER],
    ['ollama', 'gemini', 'deepseek', 'openrouter', 'pollinations', 'gateway', 'local'] /* ZLR12 */,
  );
  assert.equal(A.META.gemini.label, C.META.gemini.label);
});

test('распил: браузерный UMD — ядро грузится перед родителем', () => {
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'ai-max-core230.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'ai-max230.js'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.AiMaxCore230, 'object');
  assert.equal(typeof sandbox.AiMax230, 'object');
  assert.equal(sandbox.AiMax230.reasonRu('no-key'), 'нет ключа');
  assert.deepEqual([...sandbox.AiMax230.CHAIN_ORDER], [...C.CHAIN_ORDER]);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('ai-max-core230.js'), true);
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('ai-max-core230.js'), true);
  assert.ok(ordering.indexOf('ai-max-core230.js') < ordering.indexOf('ai-max230.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'ai-max-core230.js'"), true);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['ai-max-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  for (const f of ['ai-max230.js', 'ai-max-core230.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});
