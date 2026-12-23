'use strict';
/* П23DI234 (QC 18:09): объявление бюджета sniff стояло внутри
 * комментария — переименованный пакет не распознавался, ошибка
 * молча глоталась; виртуальный пакет одновременно «импортирован» и
 * «пропущен без пути». Сторож: объявление отдельной строкой, в
 * комментарии объявлений нет, виртуальные пакеты исключены. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function check(text) {
  assert.ok(
    /^\s*var __sniffBudgetWD = 64 \* 1024 \* 1024;/m.test(text),
    'бюджет sniff не объявлен отдельной строкой',
  );
  for (const line of text.split('\n')) {
    const comment = line.indexOf('//');
    if (comment >= 0)
      assert.ok(
        !/\b(var|let|const)\s+__\w+\s*=/.test(line.slice(comment)),
        'объявление внутри комментария: ' + line.trim().slice(0, 80),
      );
  }
  assert.ok(
    text.includes('jsonFiles.indexOf(f) === -1'),
    'виртуальные пакеты не исключены из «пропущено без пути»',
  );
}

test('П23DI234: бюджет sniff объявлен, виртуальный пакет без противоречия', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'drop-import230.js'), 'utf8');
  check(text);
  assert.throws(() => check(text.replace('var __sniffBudgetWD', '// var __sniffBudgetWD')));
  assert.throws(() => check(text.replace('jsonFiles.indexOf(f) === -1', 'true')));
});
