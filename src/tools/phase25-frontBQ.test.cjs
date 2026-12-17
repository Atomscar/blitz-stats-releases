// Фаза 25, фронт BQ: unit детекторов на известных значениях, seeded negative.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const G = require('./phase25-frontBQ-gates230.cjs');

test('parse-гейт: целый inline-скрипт зелёный, проглоченный комментарием красный', () => {
  const good = '<script>const a = 1; function f() { return a; }</script>';
  assert.strictEqual(G.parseGateHtml(good, 'x.html').ok, true);
  // Класс IG01: незакрытый комментарий проглатывает код и ломает синтаксис.
  const bad = '<script>/* ремонт\nconst a = ;\n</script>';
  const r = G.parseGateHtml(bad, 'x.html');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.failures.length, 1);
  assert.strictEqual(G.parseGateCode('const x = (1;', 'a.js').ok, false);
  assert.strictEqual(G.parseGateCode('const x = 1;', 'a.js').ok, true);
  // Внешний скрипт и JSON-блок не компилируются как JS.
  const ext = '<script src="a.js"></script><script type="application/json">{bad</script>';
  assert.strictEqual(G.parseGateHtml(ext, 'x.html').scripts, 0);
});

test('parse-гейт на живых деревьях exe и web: все inline-скрипты парсятся', () => {
  const exe = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const web = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'blitz-stats-web', 'index.html'),
    'utf8',
  );
  const a = G.parseGateHtml(exe, 'exe/index.html');
  const b = G.parseGateHtml(web, 'web/index.html');
  assert.ok(a.scripts > 0, 'exe: inline-скриптов не найдено');
  assert.ok(b.scripts > 0, 'web: inline-скриптов не найдено');
  assert.deepStrictEqual(a.failures, []);
  assert.deepStrictEqual(b.failures, []);
});

test('языковой гейт: русский зелёный, польская проза красная, цитата и код нет', () => {
  assert.strictEqual(G.languageGate('Отчёт: всё исправлено и проверено дважды.').ok, true);
  const pl = G.languageGate('Raport: naprawiono wszystkie błędy, pakiety zamknięte.');
  assert.strictEqual(pl.ok, false);
  assert.strictEqual(pl.failures[0].line, 1);
  assert.strictEqual(G.languageGate('Цитата: «naprawiono błędy» и код `const ł = 1;`').ok, true);
});

test('дедуп учёта: перестановка слов и регистр — дубль, другой корень — нет', () => {
  assert.strictEqual(
    G.fingerprint('Виджет падает при старте'),
    G.fingerprint('при СТАРТЕ падает виджет'),
  );
  const dup = G.dedupAccounting([
    'Виджет падает при старте',
    'при старте падает виджет',
    'OTA не качает',
  ]);
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(dup.duplicates.length, 1);
  assert.strictEqual(G.dedupAccounting(['Виджет падает', 'OTA не качает']).ok, true);
});

test('дифференциальный пересчёт: два парсера сходятся, счёт точный', () => {
  const q = '- [x] A готово\n- [ ] B открыто\n- [x] C готово\nтекст - [ ] не пакет\n';
  const r = G.recountQueue(q);
  assert.deepStrictEqual([r.ok, r.closed, r.open], [true, 2, 1]);
});

test('proof-формат: дважды positive и дважды seeded negative, иначе красный', () => {
  const good = {
    positiveRuns: [
      { exit: 0, pass: 10, fail: 0, stderr: '', output: 'PASS=10 FAIL=0' },
      { exit: 0, pass: 10, fail: 0, stderr: '', output: 'PASS=10 FAIL=0' },
    ],
    negativeRuns: [
      { exit: 1, pass: 9, fail: 1, output: 'PASS=9 FAIL=1' },
      { exit: 1, pass: 9, fail: 1, output: 'PASS=9 FAIL=1' },
    ],
  };
  assert.strictEqual(G.proofFormat(good).ok, true);
  const once = { positiveRuns: [good.positiveRuns[0]], negativeRuns: good.negativeRuns };
  assert.strictEqual(G.proofFormat(once).ok, false);
  const greenSeeded = {
    positiveRuns: good.positiveRuns,
    negativeRuns: [
      { exit: 0, pass: 10, fail: 0, output: 'PASS=10 FAIL=0' },
      { exit: 0, pass: 10, fail: 0, output: 'PASS=10 FAIL=0' },
    ],
  };
  assert.strictEqual(G.proofFormat(greenSeeded).ok, false);
});

test('квалификация гейта: ослабление кода сбрасывает квалификацию', () => {
  const code = 'if (failures.length) process.exit(1);';
  const q = { hash: G.gateHash(code), date: '2026-12-14' };
  assert.strictEqual(G.qualificationValid(q, code), true);
  assert.strictEqual(G.qualificationValid(q, 'if (false) process.exit(1);'), false);
  assert.strictEqual(G.qualificationValid(null, code), false);
});
