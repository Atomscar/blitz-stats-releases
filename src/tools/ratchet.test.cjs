// ratchet.test.cjs — С4 (2.2.9): main.js не растёт, новый модуль ≤600 строк.
// Baseline — tools/ratchet-baseline.json (снято с 2.2.8, 12 Dec 2026):
// модули, уже превышавшие 600 строк, зафиксированы по текущему размеру
// (ratchet: уменьшаться можно и нужно, расти — нет, цифру в baseline
// тогда уменьшают в том же пакете). Любой модуль, которого нет в
// baseline, обязан укладываться в limitNewModuleLines — новый код пишется
// модулями, а не дописывается в main.js.
// ПIC9-230: лимит припинен в тесте (baseline не поднимает сам себя),
// перечисление рекурсивное с .cjs/.mjs, новый модуль ограничен и байтами
// (однострочный мегабайтный модуль — тот же рост, что 10000 строк), а
// grandfathered cap равен факту: люфт на regrow после ужатия запрещён.
// Запуск: node --test tools/ratchet.test.cjs (входит в npm run gates).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'));
// ПIC9-230: 600 строк нового модуля — правило теста, а не цифра из
// baseline, которую правка baseline могла бы поднять молча.
const LIMIT_NEW_MODULE_LINES = 600;
const LIMIT_NEW_MODULE_BYTES = 40000;

function countLines(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text) return 0;
  const parts = text.split('\n');
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

// ПIC9-230: прод-модули рекурсивно (подкаталоги корня и renderer),
// .js/.cjs/.mjs; не прод: node_modules, tools, tests, assets, docs.
function prodModules() {
  // П22УП232: служебные каталоги поименно — песочница мутаций не прод.
  const skipDirs = new Set([
    'node_modules',
    'tools',
    'tests',
    'assets',
    'docs',
    'docs-stream8',
    '.stryker-tmp',
    '.git',
    '.wrangler',
    '.tools',
    '.github',
    '.cache',
    'coverage',
    '.nyc_output',
    'jscpd-report',
    'dist',
    'renderer-dev',
  ]);
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) walk(path.join(dir, e.name), r);
      } else if (/\.(js|cjs|mjs)$/.test(e.name)) {
        files.push(r);
      }
    }
  };
  walk(SRC, '');
  return files.sort();
}
function capFor(rel) {
  if (baseline.grandfathered[rel] !== undefined) return baseline.grandfathered[rel];
  if (rel.startsWith('renderer/')) {
    const name = rel.slice('renderer/'.length);
    if (!name.includes('/')) return baseline.grandfatheredRenderer?.[name];
  }
  return undefined;
}

test('ПIC9-230: limitNewModuleLines припинен — baseline не поднимает сам себя', () => {
  assert.equal(baseline.limitNewModuleLines === 600, true, 'limitNewModuleLines обязан быть 600');
  assert.equal(LIMIT_NEW_MODULE_LINES, 600);
});

test('С4: main.js не вырос сверх baseline', () => {
  const lines = countLines(path.join(SRC, 'main.js'));
  assert.ok(
    lines <= baseline.grandfathered['main.js'],
    'main.js: ' +
      lines +
      ' строк > baseline ' +
      baseline.grandfathered['main.js'] +
      ' — новый код выносить в модуль ≤' +
      LIMIT_NEW_MODULE_LINES +
      ' строк (генератор: npm run gen:package -- <имя>), а не в main.js',
  );
});

test('С4/ПIC9: grandfathered cap = факт, новые модули ≤600 строк и ≤40000 байт', () => {
  const violations = [];
  for (const rel of prodModules()) {
    const filePath = path.join(SRC, rel);
    const lines = countLines(filePath);
    const cap = capFor(rel);
    if (cap !== undefined) {
      // Ф39-A: byteCap=факт и у grandfathered. Раньше точная проверка
      // была только в ветке ≤600, поэтому дедуп Ф38 поднял каноны
      // (diagnostics-scrub230 +2549 байт) мимо ratchet.test, а упал
      // только П25BS-01. Люфт на regrow запрещён и по байтам.
      const byteCapG = baseline.byteCaps?.[rel];
      if (byteCapG !== undefined && fs.statSync(filePath).size !== byteCapG) {
        violations.push(
          rel +
            ': ' +
            fs.statSync(filePath).size +
            ' байт != byteCap ' +
            byteCapG +
            ' (cap = факт)',
        );
      }
      if (lines > cap) violations.push(rel + ': ' + lines + ' > baseline ' + cap);
      else if (lines < cap) {
        violations.push(
          rel +
            ': факт ' +
            lines +
            ' < baseline ' +
            cap +
            ' — снизь cap в том же пакете (без люфта на regrow)',
        );
      }
    } else {
      if (lines > LIMIT_NEW_MODULE_LINES) {
        violations.push(rel + ': ' + lines + ' > лимита нового модуля ' + LIMIT_NEW_MODULE_LINES);
      }
      const bytes = fs.statSync(filePath).size;
      // Фаза 32: byteCaps — поименные капы байт модулей ≤600 строк,
      // но >40000 байт (решение владельца 17 Dec 2026, cap = факт,
      // дальше только вниз; общий лимит 40000 не поднят).
      const byteCap = baseline.byteCaps?.[rel];
      if (byteCap !== undefined) {
        if (bytes !== byteCap) {
          violations.push(rel + ': ' + bytes + ' байт != byteCap ' + byteCap + ' (cap = факт)');
        }
      } else if (bytes > LIMIT_NEW_MODULE_BYTES) {
        violations.push(
          rel + ': ' + bytes + ' байт > лимита нового модуля ' + LIMIT_NEW_MODULE_BYTES,
        );
      }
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
        lines > LIMIT_NEW_MODULE_LINES,
        name +
          ' уже ' +
          lines +
          ' строк (≤' +
          LIMIT_NEW_MODULE_LINES +
          ') — убери его из grandfathered, дальше действует общий лимит',
      );
    }
  }
});

test('BF10: grandfatheredRenderer не протух — записи существуют и всё ещё >600', () => {
  for (const name of Object.keys(baseline.grandfatheredRenderer || {})) {
    const filePath = path.join(SRC, 'renderer', name);
    assert.ok(fs.existsSync(filePath), 'baseline renderer ссылается на отсутствующий ' + name);
    const lines = countLines(filePath);
    assert.ok(
      lines > LIMIT_NEW_MODULE_LINES,
      'renderer/' + name + ' уже ' + lines + ' строк — убери из grandfatheredRenderer',
    );
  }
});

test('фаза32: byteCaps не протух — записи существуют, ≤600 строк, >40000 байт', () => {
  for (const name of Object.keys(baseline.byteCaps || {})) {
    const filePath = path.join(SRC, name);
    assert.ok(fs.existsSync(filePath), 'byteCaps ссылается на отсутствующий ' + name);
    // byteCap допустим и у grandfathered по строкам (фаза32).
    assert.ok(
      fs.statSync(filePath).size > LIMIT_NEW_MODULE_BYTES,
      name + ' уже ≤40000 байт — убери из byteCaps',
    );
  }
});
