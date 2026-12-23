// catch-ratchet.test.cjs — ПКАТЧ230 (2.3.0): пустой catch запрещён,
// счётчик в gates (unit-шаг подхватывает tools/*.test.cjs) только вниз.
// Было: main 126 пустых + 217 comment-only + 52 пустых .catch,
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
  const t = String(text || '');
  // ПIC8-230: семантически пустое тело — только комментарии, ';',
  // голый return, void <ident> или голый <ident>: ошибка проглочена
  // так же молча, как пустым {}. return <значение> — не пустое.
  const semanticEmpty = (body) => {
    const stripped = body
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/;/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
    return /^(return|void [A-Za-z_$][\w$]*)?$/.test(stripped);
  };
  // ПDB17-230 + ПIC8-230: promiseEmpty — любая пустая форма обработчика:
  // async-стрелка, comment-only тело, () => undefined, function-форма.
  // () => null не считается: это осознанный fallback-результат, не молчание.
  let promiseEmpty = 0;
  const handlerRe =
    /\.catch\(\s*(?:async\s+)?(?:function\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?:=>\s*)?(\{[^{}]*\}|undefined)\s*\)/g;
  for (const m of t.matchAll(handlerRe)) {
    if (m[1] === 'undefined' || semanticEmpty(m[1].slice(1, -1))) promiseEmpty += 1;
  }
  let empty = 0;
  let commentOnly = 0;
  for (const m of t.matchAll(/catch\s*(?:\([^)]*\))?\s*\{([^{}]*)\}/g)) {
    const body = m[1];
    if (semanticEmpty(body)) {
      if (/\/\*|\/\//.test(body)) commentOnly += 1;
      else empty += 1;
    }
  }
  return { empty, commentOnly, promiseEmpty };
}

// ПDB17-230 + ПIC8-230: покрытие — всё прод-дерево рекурсивно, включая
// .cjs/.mjs и подкаталоги renderer/корня; не прод: node_modules, tools
// (гейты/тесты), tests, assets, docs — там пустой catch не поставляется.
function prodFiles() {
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
      } else if (/\.(js|cjs|mjs|html)$/.test(e.name)) {
        files.push(r);
      }
    }
  };
  walk(SRC, '');
  return files.sort();
}

test('ПКАТЧ230/ПDB17: пустые catch не растут, baseline не протух, покрытие полное', () => {
  const violations = [];
  const prod = prodFiles();
  for (const file of prod) {
    if (!baseline.files[file]) {
      violations.push(file + ': нет записи в catch-ratchet-baseline.json — добавь факт замера');
    }
  }
  for (const file of Object.keys(baseline.files)) {
    if (!prod.includes(file)) {
      violations.push(file + ': запись baseline без прод-файла — убери протухшую запись');
    }
  }
  for (const [file, cap] of Object.entries(baseline.files)) {
    if (!fs.existsSync(path.join(SRC, file))) continue;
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

test('ПКАТЧ230: noteSwallowedError жив в main и early230, счётчик в диагностике', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  // 22 Dec 2026 (Ф55E): помощник окна вынесен из inline index.html
  // в renderer/early230.js; index обязан подключать его без defer.
  const early = fs.readFileSync(path.join(SRC, 'renderer', 'early230.js'), 'utf8');
  assert.ok(main.includes('function noteSwallowedError(err)'), 'нет помощника в main.js');
  assert.ok(main.includes('swallowedErrors: swallowedErrorCount'), 'счётчик не в diagCounters');
  assert.ok(early.includes('function noteSwallowedError(err)'), 'нет помощника в early230.js');
  assert.ok(early.includes('window.__swallowedErrors'), 'счётчик окна не выставлен');
  assert.ok(
    index.includes('<script src="early230.js"></script>'),
    'index.html не подключает early230.js без defer',
  );
});
