// catch-ratchet.test.cjs — ПКАТЧ230 (2.3.0): пустой catch запрещён,
// счётчик в gates (unit-шаг подхватывает tools/*.test.cjs) только вниз.
// Было: main 126 пустых + 217 comment-only + 52 .catch(()=>{}),
// index 38 + 16 + 1. Живые заменены на noteSwallowedError(e):
// проглоченная ошибка считается и видна в диагностике, а не молчит.
// Подсчёт текстовый и честно назван таковым: совпадение внутри строки
// или комментария тоже считается — baseline это учитывает (main
// commentOnly=2 — текст в // -комментарии, не код). Рост = красный
// гейт; факт ниже baseline = baseline протух, снизь в том же пакете.
// Запуск: node --test tools/catch-ratchet.test.cjs (входит в npm run gates).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const baseline = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
);

function countCatches(text) {
  const count = (re) => (text.match(re) || []).length;
  return {
    empty: count(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/g),
    commentOnly: count(/catch\s*(?:\([^)]*\))?\s*\{\s*\/\*[^*]*\*\/\s*\}/g),
    promiseEmpty: count(/\.catch\(\(\)\s*=>\s*\{\}\)/g),
  };
}

test('ПКАТЧ230: пустые catch не растут и baseline не протух', () => {
  const violations = [];
  for (const [file, cap] of Object.entries(baseline.files)) {
    const actual = countCatches(fs.readFileSync(path.join(SRC, file), 'utf8'));
    for (const kind of Object.keys(cap)) {
      if (actual[kind] > cap[kind]) {
        violations.push(
          file +
            ' ' +
            kind +
            ': ' +
            actual[kind] +
            ' > baseline ' +
            cap[kind] +
            ' — пустой catch запрещён, зови noteSwallowedError(e)',
        );
      } else if (actual[kind] < cap[kind]) {
        violations.push(
          file +
            ' ' +
            kind +
            ': факт ' +
            actual[kind] +
            ' < baseline ' +
            cap[kind] +
            ' — снизь catch-ratchet-baseline.json в этом же пакете (ratchet только вниз)',
        );
      }
    }
  }
  assert.deepEqual(violations, [], 'catch-ratchet нарушен:\n' + violations.join('\n'));
});

test('ПКАТЧ230: noteSwallowedError жив в main и index, счётчик в диагностике', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(main.includes('function noteSwallowedError(err)'), 'нет помощника в main.js');
  assert.ok(main.includes('swallowedErrors: swallowedErrorCount'), 'счётчик не в diagCounters');
  assert.ok(index.includes('function noteSwallowedError(err)'), 'нет помощника в index.html');
  assert.ok(index.includes('window.__swallowedErrors'), 'счётчик окна не выставлен');
});
