// ratchet.test.cjs — С4 (2.2.9): main.js не растёт, новый модуль ≤600 строк.
// Baseline — tools/ratchet-baseline.json (снято с 2.2.8, 12 Dec 2026):
// модули, уже превышавшие 600 строк, зафиксированы по текущему размеру
// (ratchet: уменьшаться можно и нужно, расти — нет, цифру в baseline
// тогда уменьшают в том же пакете). Любой корневой .js, которого нет в
// baseline, обязан укладываться в limitNewModuleLines — новый код пишется
// модулями, а не дописывается в main.js.
// Запуск: node --test tools/ratchet.test.cjs (входит в npm run gates).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const baseline = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
);

function countLines(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text) return 0;
  const parts = text.split('\n');
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

test('С4: main.js не вырос сверх baseline', () => {
  const lines = countLines(path.join(SRC, 'main.js'));
  assert.ok(
    lines <= baseline.grandfathered['main.js'],
    'main.js: ' +
      lines +
      ' строк > baseline ' +
      baseline.grandfathered['main.js'] +
      ' — новый код выносить в модуль ≤' +
      baseline.limitNewModuleLines +
      ' строк (генератор: npm run gen:package -- <имя>), а не в main.js',
  );
});

test('С4: grandfathered-модули не растут, новые корневые модули ≤600 строк', () => {
  const rootModules = fs
    .readdirSync(SRC)
    .filter((name) => name.endsWith('.js'))
    .sort();
  const violations = [];
  for (const name of rootModules) {
    const lines = countLines(path.join(SRC, name));
    const cap = baseline.grandfathered[name];
    if (cap !== undefined) {
      if (lines > cap) violations.push(name + ': ' + lines + ' > baseline ' + cap);
    } else if (lines > baseline.limitNewModuleLines) {
      violations.push(
        name + ': ' + lines + ' > лимита нового модуля ' + baseline.limitNewModuleLines,
      );
    }
  }
  assert.deepEqual(violations, [], 'ratchet нарушен:\n' + violations.join('\n'));
});

test('С4: baseline не протух — каждая запись существует и всё ещё >600 или main.js', () => {
  for (const name of Object.keys(baseline.grandfathered)) {
    const filePath = path.join(SRC, name);
    assert.ok(
      fs.existsSync(filePath),
      'baseline ссылается на отсутствующий ' + name + ' — убери запись из ratchet-baseline.json',
    );
    if (name !== 'main.js') {
      const lines = countLines(filePath);
      assert.ok(
        lines > baseline.limitNewModuleLines,
        name +
          ' уже ' +
          lines +
          ' строк (≤' +
          baseline.limitNewModuleLines +
          ') — убери его из grandfathered, дальше действует общий лимит',
      );
    }
  }
});
