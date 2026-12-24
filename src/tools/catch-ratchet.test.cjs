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
  // АО234 (24 Dec 2026, контроль качества 08:24 CET): класс заглушённых
  // ошибок целиком, пять видов поименно. empty/commentOnly/promiseEmpty —
  // молчание без значения (baseline 0, рост запрещён); catchReturnEmpty и
  // promiseReturnEmpty — возврат пустого значения без отметки ошибки:
  // честный паттерн «неизвестно — пусто», но каждая точка поименно в
  // инвентаре baseline по файлу, новая без учёта краснит гейт, cap только
  // вниз. Отметка noteSwallowed/__blitzNoteSwallowed или осмысленный
  // fallback в теле — не заглушка и не считается. continue/break — ход
  // управления, не молчание. Подсчёт текстовый: совпадение в строке или
  // комментарии тоже считается, baseline это учитывает.
  const semanticEmpty = (body) => {
    const stripped = body
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/;/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
    return /^(return|void [A-Za-z_$][\w$]*|(?!continue$|break$)[A-Za-z_$][\w$]*|0|false|null|undefined)?$/.test(
      stripped,
    );
  };
  const EMPTY_VALUE = '(?:null|false|undefined|0|\'\'|""|\\[\\]|\\{\\}|void 0)';
  let promiseEmpty = 0;
  let promiseReturnEmpty = 0;
  const handlerRe =
    /\.catch\(\s*(?:async\s+)?(?:function\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?:=>\s*)?(\{[^{}]*\}|undefined)\s*\)/g;
  for (const m of t.matchAll(handlerRe)) {
    if (m[1] === 'undefined' || semanticEmpty(m[1].slice(1, -1))) promiseEmpty += 1;
  }
  const promRetExprRe = new RegExp(
    '\\.catch\\(\\s*(?:async\\s+)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>\\s*' +
      EMPTY_VALUE.replace('undefined|', '') +
      '\\s*\\)',
    'g',
  );
  promiseReturnEmpty += [...t.matchAll(promRetExprRe)].length;
  const promRetBlockRe = new RegExp(
    '\\.catch\\(\\s*(?:async\\s+)?(?:function\\s*)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*(?:=>\\s*)?\\{\\s*(?:/\\*[^*]*\\*/\\s*)?return\\s+' +
      EMPTY_VALUE +
      '\\s*;?\\s*\\}\\s*\\)',
    'g',
  );
  promiseReturnEmpty += [...t.matchAll(promRetBlockRe)].length;
  const thenRejectRe = new RegExp(
    '\\.then\\([^()]*,\\s*(?:async\\s+)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>\\s*(\\{\\s*\\}|' +
      EMPTY_VALUE +
      ')\\s*\\)',
    'g',
  );
  for (const m of t.matchAll(thenRejectRe)) {
    if (m[1].startsWith('{') || m[1] === 'undefined') promiseEmpty += 1;
    else promiseReturnEmpty += 1;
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
  empty += [...t.matchAll(/catch\s*(?:\([^)]*\))?\s*\{\s*(?:\{\s*\}\s*;?\s*)+\}/g)].length;
  empty += [...t.matchAll(/catch\s*(?:\([^)]*\))?\s*\{\s*if\s*\([^)]*\)\s*(?:\{\s*\}|;)\s*\}/g)]
    .length;
  const catchRetRe = new RegExp(
    'catch\\s*(?:\\([^)]*\\))?\\s*\\{\\s*(?:/\\*[^*]*\\*/\\s*)?return\\s+' +
      EMPTY_VALUE +
      '\\s*;?\\s*\\}',
    'g',
  );
  const catchReturnEmpty = [...t.matchAll(catchRetRe)].length;
  return { empty, commentOnly, promiseEmpty, catchReturnEmpty, promiseReturnEmpty };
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
  // AP234 (24 Dec 2026, ремонт регрессий CI): записи files — ровно три
  // старых ключа {commentOnly, empty, promiseEmpty} (их deepEqual-ят
  // регистрационные тесты модулей), инвентарь return-empty — отдельная
  // секция верхнего уровня returnEmptyInventory по тем же файлам с
  // обоими видами. Гарантии АО234 те же: покрытие обеих секций полное,
  // cap только вниз, факт ниже cap = протухший baseline, рост любого
  // из пяти видов поименно красный.
  const inventory = baseline.returnEmptyInventory || {};
  const baseKinds = ['commentOnly', 'empty', 'promiseEmpty'];
  const returnKinds = ['catchReturnEmpty', 'promiseReturnEmpty'];
  for (const file of prod) {
    if (!baseline.files[file]) {
      violations.push(file + ': нет записи в catch-ratchet-baseline.json — добавь факт замера');
    }
    if (!inventory[file]) {
      violations.push(
        file +
          ': нет записи в returnEmptyInventory catch-ratchet-baseline.json — добавь факт замера обоих видов',
      );
    }
  }
  for (const file of Object.keys(baseline.files)) {
    if (!prod.includes(file)) {
      violations.push(file + ': запись baseline без прод-файла — убери протухшую запись');
    }
  }
  for (const file of Object.keys(inventory)) {
    if (!prod.includes(file)) {
      violations.push(
        file + ': запись returnEmptyInventory без прод-файла — убери протухшую запись',
      );
    }
  }
  for (const file of prod) {
    const base = baseline.files[file];
    const ret = inventory[file];
    if (base && JSON.stringify(Object.keys(base).sort()) !== JSON.stringify(baseKinds)) {
      violations.push(
        file +
          ': запись files обязана быть ровно {commentOnly, empty, promiseEmpty} — return-empty живёт в returnEmptyInventory',
      );
    }
    if (ret && JSON.stringify(Object.keys(ret).sort()) !== JSON.stringify(returnKinds)) {
      violations.push(
        file +
          ': запись returnEmptyInventory обязана быть ровно {catchReturnEmpty, promiseReturnEmpty}',
      );
    }
    if (!base || !ret) continue;
    const cap = { ...base, ...ret };
    const actual = countCatches(fs.readFileSync(path.join(SRC, file), 'utf8'));
    for (const kind of [...baseKinds, ...returnKinds]) {
      if (actual[kind] > cap[kind]) {
        violations.push(
          file +
            ' ' +
            kind +
            ': ' +
            actual[kind] +
            ' > baseline ' +
            cap[kind] +
            ' — новая заглушка без учёта запрещена: зови noteSwallowedError(e), дай осмысленный fallback или внеси точку в инвентарь поименно',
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

test('АО234: seeded-мутации — новая заглушка любого вида краснит, учтённая не считается', () => {
  const seeded = [
    ['try { f(); } catch (e) {}', 'empty'],
    ['try { f(); } catch (e) { /* причина */ }', 'commentOnly'],
    ['try { f(); } catch (e) { e; }', 'empty'],
    ['try { f(); } catch (e) { {} }', 'empty'],
    ['try { f(); } catch (e) { if (x) {} }', 'empty'],
    ['try { f(); } catch (e) { return null; }', 'catchReturnEmpty'],
    ['try { f(); } catch { return false; }', 'catchReturnEmpty'],
    ["try { f(); } catch (e) { return ''; }", 'catchReturnEmpty'],
    ['try { f(); } catch (e) { return []; }', 'catchReturnEmpty'],
    ['p.catch(() => null)', 'promiseReturnEmpty'],
    ['p.catch(() => { return null; })', 'promiseReturnEmpty'],
    ['p.catch(function () { return false; })', 'promiseReturnEmpty'],
    ['p.catch(() => {})', 'promiseEmpty'],
    ['p.catch(() => undefined)', 'promiseEmpty'],
    ['p.then(ok, () => null)', 'promiseReturnEmpty'],
    ['p.then(ok, () => {})', 'promiseEmpty'],
  ];
  for (const [src, kind] of seeded) {
    assert.equal(countCatches(src)[kind], 1, 'мутация не поймана: ' + src + ' (' + kind + ')');
  }
  const accounted = [
    'try { f(); } catch (e) { noteSwallowedError(e); return null; }',
    'try { f(); } catch (e) { continue; }',
    'try { f(); } catch (e) { break; }',
    'try { f(); } catch (e) { throw e; }',
    'try { f(); } catch (e) { return fallback; }',
    'p.catch(() => fallback)',
    'p.catch((e) => { note(e); return null; })',
    'p.then(ok, onErr)',
  ];
  for (const src of accounted) {
    const c = countCatches(src);
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    assert.equal(total, 0, 'учтённая форма посчитана заглушкой: ' + src);
  }
  // Новая заглушка в файле с нулевым cap превышает инвентарь поименно.
  const zeroCap = Object.entries(baseline.returnEmptyInventory).find(
    ([, cap]) => cap.catchReturnEmpty === 0,
  );
  assert.ok(zeroCap, 'нет файла с нулевым cap catchReturnEmpty для пробы');
  const mutated = countCatches('try { f(); } catch (e) { return null; }');
  assert.ok(
    mutated.catchReturnEmpty > zeroCap[1].catchReturnEmpty,
    'seeded-заглушка не превышает cap файла ' + zeroCap[0],
  );
});
