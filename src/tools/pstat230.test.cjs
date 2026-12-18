// pstat230.test.cjs — ПСТАТ230 (2.3.0): правила Semgrep/ast-grep на месте
// и содержат обязательные запреты; счётчик на фикстурах считает как
// спецификация; реальное дерево не выше baseline (ratchet только вниз),
// eval/new Function — жёсткий 0. Движки semgrep/ast-grep не требуются:
// их отсутствие — честный skip в сканере, не красный гейт и не фейковый
// прогон. Запуск: node --test tools/pstat230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Scan = require('./pstat230-scan.cjs');
const SRC = path.join(__dirname, '..');
const RULES = path.join(__dirname, 'pstat230');

test('ПСТАТ230: счётчик на фикстуре — каждая форма ровно по одному разу', () => {
  const fixture = [
    'eval(x);',
    'const f = new Function("return 1");',
    'try { a(); } catch {}',
    'try { a(); } catch (e) { /* потом */ }',
    'p.catch(() => {});',
    "el.innerHTML = '';",
    'el.innerHTML = escHtml(nick);',
    'el.innerHTML = nick;',
    'el.innerHTML += `<b>${escHtml(nick)}</b>`;',
    'try { a(); } catch (e) { noteSwallowedError(e); }',
  ].join('\n');
  const c = Scan.countText(fixture);
  assert.equal(c.evalCall, 1);
  assert.equal(c.newFunction, 1);
  assert.equal(c.emptyCatch, 1);
  assert.equal(c.commentCatch, 1);
  assert.equal(c.promiseEmptyCatch, 1);
  assert.equal(c.innerHtmlTotal, 4);
  assert.equal(c.innerHtmlClear, 1);
  assert.equal(c.innerHtmlEscaped, 2);
  assert.equal(c.innerHtmlOther, 1, 'голый nick в innerHTML — прочий, сторож видит');
});

test('ПСТАТ230: чистый код счётчик не штрафует', () => {
  const clean = [
    'try { a(); } catch (e) { noteSwallowedError(e); }',
    'el.textContent = nick;',
    "el.innerHTML = '';",
    'const v = evaluate(x);', // не eval(
  ].join('\n');
  const c = Scan.countText(clean);
  assert.equal(c.evalCall, 0);
  assert.equal(c.emptyCatch, 0);
  assert.equal(c.innerHtmlOther, 0);
});

test('ПСТАТ230 группа E: комментарии не вызовы, литеральный innerHTML безопасен', () => {
  const c = Scan.countText(
    [
      '// Number(null)=0 врал, eval(x) запрещён',
      ' * Number(true)=1 в блок-комментарии',
      'const v = Number(x); // хвостовой комментарий код не прячет',
      'el.innerHTML = \'<div class="hint">Ищу…</div>\';',
      "el.innerHTML = '<div>' + nick + '</div>';",
      'el.innerHTML = `<b>${nick}</b>`;',
    ].join('\n'),
  );
  assert.equal(c.numberCall, 1);
  assert.equal(c.evalCall, 0);
  assert.equal(c.innerHtmlOther, 2, 'литерал+переменная и шаблон с nick — Other');
});

test('ПСТАТ230: semgrep-правила содержат 4 обязательных запрета', () => {
  const yml = fs.readFileSync(path.join(RULES, 'semgrep.yml'), 'utf8');
  for (const id of [
    'blitz-empty-catch',
    'blitz-innerhtml-without-esc',
    'blitz-eval',
    'blitz-new-function',
  ]) {
    assert.ok(yml.includes('id: ' + id), 'нет правила ' + id);
  }
  assert.ok(yml.includes('pattern: eval(...)'));
  assert.ok(yml.includes('pattern: new Function(...)'));
  assert.ok(yml.includes('innerHTML'));
  assert.ok(!yml.includes('\t'), 'YAML без табов');
});

test('ПСТАТ230: ast-grep правила — конфиг + 4 файла с id и паттернами', () => {
  const cfg = fs.readFileSync(path.join(RULES, 'ast-grep', 'sgconfig.yml'), 'utf8');
  assert.ok(cfg.includes('ruleDirs'));
  const dir = path.join(RULES, 'ast-grep', 'rules');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.yml'));
  assert.equal(files.length, 4);
  const all = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const id of [
    'blitz-empty-catch',
    'blitz-innerhtml-without-esc',
    'blitz-eval',
    'blitz-new-function',
  ]) {
    assert.ok(all.includes('id: ' + id), 'нет ast-grep правила ' + id);
  }
  assert.ok(all.includes('eval($$$ARGS)'));
  assert.ok(all.includes('new Function($$$ARGS)'));
  assert.ok(all.includes('catch_clause'));
});

test('ПСТАТ230: реальное дерево — baseline равенство, eval/new Function = 0', () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(RULES, 'baseline.json'), 'utf8'));
  const { totals } = Scan.scanTree(SRC);
  assert.equal(totals.evalCall, 0, 'eval в проде запрещён абсолютно');
  assert.equal(totals.newFunction, 0, 'new Function в проде запрещён абсолютно');
  const violations = Scan.verdict(totals, baseline);
  assert.deepEqual(violations, [], 'ПСТАТ230 baseline:\n' + violations.join('\n'));
});

test('ПСТАТ230: движки определяются честно (sg util-linux не ast-grep)', () => {
  const engines = Scan.detectEngines();
  // Не утверждаем наличие/отсутствие на конкретной машине: утверждаем
  // форму — либо версия-строка, либо null (skip), никогда фейковый успех.
  for (const v of [engines.semgrep, engines.astGrep]) {
    assert.ok(v === null || (typeof v === 'string' && v.length > 0));
  }
  if (engines.astGrep) assert.ok(/ast-grep|sg/i.test(engines.astGrep));
});

test('Ф56K ast-grep: win32 кандидаты — exe первым, extensionless нет', () => {
  const win = Scan.astGrepCandidates('C:\\repo\\src', 'win32').map((c) => c.replace(/\\/g, '/'));
  assert.ok(
    win[0].endsWith('node_modules/@ast-grep/cli-win32-x64-msvc/ast-grep.exe'),
    win.join('|'),
  );
  assert.ok(win.at(-1).endsWith('node_modules/.bin/ast-grep.cmd'), win.join('|'));
  assert.ok(!win.some((c) => c.endsWith('/.bin/ast-grep')), 'extensionless на win32 не кандидат');
});
