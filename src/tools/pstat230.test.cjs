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
    'el.innerHTML += `<b>$' + '{escHtml(nick)}</b>`;',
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
      'el.innerHTML = `<b>$' + '{nick}</b>`;',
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
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f) /* П23WF234 оба расширения */);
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

// --- Ф56N: semgrep на Windows, пустое нарушение release-build #4 ---
// Фикстуры Windows-вывода: --quiet при ошибке движка даёт пустые
// stdout/stderr (замерено на semgrep 1.189.0), пути с обратными
// слэшами, предупреждения вокруг JSON. Нарушение всегда поименное.

test('Ф56N semgrep: пустой stdout при ненулевом exit — нарушение поименное', () => {
  const withStderr = Scan.parseSemgrepResult(
    { status: 2, stdout: '', stderr: 'Traceback: UnicodeEncodeError cp1252\nхвост-ошибки' },
    ['main.js'],
  );
  assert.equal(withStderr.length, 1);
  assert.match(withStderr[0], /exit=2/);
  assert.match(withStderr[0], /хвост-ошибки/);
  const emptyBoth = Scan.parseSemgrepResult({ status: 2, stdout: '', stderr: '' }, ['main.js']);
  assert.equal(emptyBoth.length, 1);
  assert.match(emptyBoth[0], /exit=2/);
  assert.match(emptyBoth[0], /stderr хвост: \(пусто\)/);
  assert.notEqual(emptyBoth[0].trim(), 'semgrep pstat230:');
  const spawnErr = Scan.parseSemgrepResult(
    {
      status: null,
      signal: null,
      error: Object.assign(new Error('spawn semgrep ENOBUFS'), { code: 'ENOBUFS' }),
      stdout: '',
      stderr: '',
    },
    ['main.js'],
  );
  assert.match(spawnErr[0], /ENOBUFS/);
  assert.match(spawnErr[0], /exit=нет/);
});

test('Ф56N semgrep: JSON с windows-путями и warnings — чистый скан проходит', () => {
  const report = {
    version: '1.189.0',
    results: [],
    errors: [],
    paths: { scanned: ['main.js', 'renderer\\section-a4-screens.js'] },
  };
  const r = {
    status: 0,
    stdout: 'WARNING: version check skipped\n' + JSON.stringify(report) + '\n',
    stderr: 'WARNING: something benign\n',
  };
  assert.deepEqual(
    Scan.parseSemgrepResult(r, [
      'main.js',
      'renderer/section-a4-screens.js',
      'renderer/index.html',
    ]),
    [],
    'html не цель semgrep, warnings вокруг JSON чистый скан не валят',
  );
  const absolute = {
    status: 0,
    stdout: JSON.stringify({
      results: [],
      errors: [],
      paths: { scanned: ['D:\\a\\blitz-stats-releases\\blitz-stats-releases\\src\\main.js'] },
    }),
    stderr: '',
  };
  assert.deepEqual(Scan.parseSemgrepResult(absolute, ['main.js']), []);
});

test('Ф56N semgrep: находки и ошибки движка поименно, warn Timeout не молчит', () => {
  const findings = Scan.parseSemgrepResult(
    {
      status: 1,
      stdout: JSON.stringify({
        results: [
          {
            check_id: 'tools\\pstat230\\blitz-eval',
            path: 'renderer\\bad.js',
            start: { line: 7 },
            extra: { severity: 'ERROR', message: 'eval запрещён' },
          },
          {
            check_id: 'tools.pstat230.blitz-innerhtml-without-esc',
            path: 'renderer\\bad.js',
            start: { line: 9 },
            extra: { severity: 'WARNING', message: 'innerHTML без escHtml' },
          },
        ],
        errors: [],
        paths: { scanned: ['renderer\\bad.js'] },
      }),
      stderr: '',
    },
    ['renderer/bad.js'],
  );
  assert.equal(findings.length, 2);
  assert.match(findings[0], /ERROR blitz-eval renderer\/bad\.js:7/);
  assert.match(findings[1], /WARNING blitz-innerhtml-without-esc renderer\/bad\.js:9/);
  const invalidRoot = Scan.parseSemgrepResult(
    {
      status: 2,
      stdout: JSON.stringify({
        results: [],
        errors: [
          {
            code: 2,
            level: 'error',
            type: 'SemgrepError',
            message: 'Invalid scanning root: renderer\\index.html',
          },
        ],
        paths: { scanned: [] },
      }),
      stderr: '',
    },
    ['main.js'],
  );
  assert.ok(
    invalidRoot.some((f) => /Invalid scanning root/.test(f)),
    invalidRoot.join(' | '),
  );
  assert.ok(
    invalidRoot.some((f) => /exit=2/.test(f)),
    invalidRoot.join(' | '),
  );
  assert.ok(invalidRoot.some((f) => /не сканировались 1 из 1.*main\.js/.test(f)));
  const timeout = Scan.parseSemgrepResult(
    {
      status: 0,
      stdout: JSON.stringify({
        results: [],
        errors: [
          {
            code: 2,
            level: 'warn',
            type: 'Timeout',
            rule_id: 'tools.pstat230.blitz-eval',
            message: 'Timeout when running blitz-eval on main.js',
            path: 'main.js',
          },
        ],
        paths: { scanned: ['main.js'] },
      }),
      stderr: '',
    },
    ['main.js'],
  );
  assert.equal(timeout.length, 1);
  assert.match(timeout[0], /level=warn type=Timeout rule=blitz-eval path=main\.js/);
});

test('Ф56N semgrep: win32 аргументы — родные разделители, без html, JSON и лимиты', () => {
  const args = Scan.semgrepArgs(
    ['main.js', 'renderer/index.html', 'renderer/toast.html', 'renderer/ok.js'],
    'win32',
    'D:\\repo\\src\\tools\\pstat230\\semgrep.yml',
  );
  assert.ok(args.includes('renderer\\ok.js'), args.join(' '));
  assert.ok(!args.some((a) => a.endsWith('.html')), 'html не цель semgrep: ' + args.join(' '));
  for (const flag of [
    'scan',
    '--json',
    '--metrics=off',
    '--timeout=300',
    '--max-target-bytes=3000000',
  ]) {
    assert.ok(args.includes(flag), 'нет ' + flag);
  }
  let captured = null;
  const failures = Scan.runEngines(
    { semgrep: '1.189.0', astGrep: null },
    {
      platform: 'win32',
      files: ['main.js', 'renderer/index.html'],
      spawn: (cmd, spawnArgs, spawnOpts) => {
        captured = { cmd, spawnArgs, spawnOpts };
        return {
          status: 0,
          stdout: JSON.stringify({ results: [], errors: [], paths: { scanned: ['main.js'] } }),
          stderr: '',
        };
      },
    },
  );
  assert.deepEqual(failures, [], 'настоящий чистый результат при baseline проходит');
  assert.equal(captured.cmd, 'semgrep');
  assert.equal(captured.spawnOpts.env.PYTHONUTF8, '1');
  assert.equal(captured.spawnOpts.env.PYTHONIOENCODING, 'utf-8');
  assert.ok(captured.spawnOpts.maxBuffer >= 64 * 1024 * 1024, 'maxBuffer не дефолтный 1 МБ');
});

test('Ф56N ast-grep: пустой вывод при сбое — нарушение поименное с exit', () => {
  const failures = Scan.runEngines(
    { semgrep: null, astGrep: 'ast-grep 0.51.3', astGrepBin: 'ast-grep' },
    {
      files: ['main.js'],
      spawn: () => ({ status: 2, stdout: '', stderr: '' }),
    },
  );
  assert.ok(
    failures.some((f) => /ast-grep pstat230: exit=2/.test(f) && /\(пусто\)/.test(f)),
    failures.join(' | '),
  );
  assert.ok(
    failures.some((f) => /ast-grep test \(rule-tests\): exit=2/.test(f)),
    failures.join(' | '),
  );
});
