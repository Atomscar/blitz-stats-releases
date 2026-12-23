// pstat230-scan.cjs — ПСТАТ230 (2.3.0, пакет 6 electron-testing-deep):
// статический счётчик-сторож без платных сервисов и без зависимостей.
// Считает по прод-дереву (корень *.js + renderer/*.js + renderer/
// index.html): eval, new Function, пустые catch (3 формы, как
// catch-ratchet), присвоения innerHTML (очистка '' / с escHtml на той
// же строке / прочие). Сверка с tools/pstat230/baseline.json — ratchet
// только вниз. AST-правила лежат рядом: pstat230/semgrep.yml и
// pstat230/ast-grep/; если движки установлены, скрипт честно сообщает
// их версии, если нет — пишет SKIP (не притворяется, что прогнал).
// ВНИМАНИЕ: /usr/bin/sg на Linux — util-linux, не ast-grep; проверяем
// вывод --version, а не само наличие бинаря sg.
// Запуск: node tools/pstat230-scan.cjs [--json]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SRC = path.join(__dirname, '..');
const BASELINE_PATH = path.join(__dirname, 'pstat230', 'baseline.json');

function countText(text) {
  const t = String(text || '');
  // Группа E 2.3.0: строки-целиком-комментарии (// или * в начале) не
  // код: упоминания Number()/eval() в комментариях («Number(null)=0
  // врал») не вызовы и не должны раздувать ratchet. Код с хвостовым
  // комментарием считается как раньше (консервативно).
  const codeLines = t.split('\n').filter((line) => !/^\s*(\/\/|\*)/.test(line));
  const code = codeLines.join('\n');
  const count = (re) => (code.match(re) || []).length;
  const out = {
    // BF11: (0,eval)(x) и eval?.(x) — тот же eval; Function("x") без
    // new — тот же конструктор кода.
    evalCall: count(/\beval\s*(?:\?\.)?\s*\(|\beval\s*\)\s*\(/g),
    newFunction: count(/(?:new\s+)?\bFunction\s*\(/g),
    emptyCatch: 0,
    commentCatch: 0,
    // BF11: .catch(e => {}), .catch(() => { }), function-форма.
    promiseEmptyCatch: count(
      /\.catch\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*|function\s*\([^)]*\))\s*(?:=>\s*)?\{\s*;?\s*\}\s*\)/g,
    ),
    innerHtmlTotal: 0,
    innerHtmlClear: 0,
    innerHtmlEscaped: 0,
    innerHtmlOther: 0,
    // ПSKILL4-230: голый Number(x) — тихая коэрция мусора в NaN/0 на
    // границах доверия (строгий путь — strict-num230). AST-правило
    // error на 372 легальных вызовах было бы вечно красным, поэтому
    // Number() под ratchet-счётчиком: рост = красный гейт, только вниз.
    // Number.isFinite/isNaN/parseFloat сюда не попадают (нет Number().
    numberCall: count(/\bNumber\s*\(/g),
  };
  // BF11: catch{;}, catch{/*a*b*/}, catch{/*a*/ /*b*/} — пустые тела
  // с точками с запятой и несколькими комментариями раньше не считались.
  for (const m of code.matchAll(/catch\s*(?:\([^)]*\))?\s*\{([^{}]*)\}/g)) {
    const body = m[1];
    const hasComment = /\/\*|\/\//.test(body);
    const stripped = body
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/;/g, '')
      .trim();
    if (stripped === '') {
      if (hasComment) out.commentCatch += 1;
      else out.emptyCatch += 1;
    }
  }
  // BF11: все присвоения на строке (2 на строке считались одним),
  // outerHTML и insertAdjacentHTML — те же XSS-поверхности; escHtml
  // в // комментарии в конце строки экранированием не считается.
  const classify = (rhsRaw) => {
    out.innerHtmlTotal += 1;
    const rhs = rhsRaw.replace(/\/\/.*$/, '').trim();
    if (rhs === "''" || rhs === '""' || rhs === '``') out.innerHtmlClear += 1;
    else if (/escHtml\(|\besc\(/.test(rhs)) out.innerHtmlEscaped += 1;
    // Группа E: чистый строковый литерал без интерполяции/конкатенации
    // ('<div class="hint">Ищу…</div>') — не XSS-поверхность: данные в
    // разметку не попадают. Литерал+переменная по-прежнему Other.
    else if (/^('([^'\\]|\\.)*'|"([^"\\]|\\.)*"|`[^`$]*`)$/.test(rhs)) out.innerHtmlEscaped += 1;
    else out.innerHtmlOther += 1;
  };
  for (const line of codeLines) {
    for (const m of line.matchAll(/\.(?:innerHTML|outerHTML)\s*\+?=\s*([^;\n]*)/g)) {
      classify(m[1]);
    }
    for (const m of line.matchAll(/\.insertAdjacentHTML\s*\(\s*[^,]+,\s*([^;\n]*?)\)\s*;?/g)) {
      classify(m[1]);
    }
  }
  return out;
}

function prodFiles(root) {
  const files = [];
  for (const name of fs.readdirSync(root)) {
    if (name.endsWith('.js')) files.push(name);
  }
  const renderer = path.join(root, 'renderer');
  if (fs.existsSync(renderer)) {
    for (const name of fs.readdirSync(renderer)) {
      // ПDB11-230: ВСЕ renderer/*.html, не только index.html: inline-скрипты
      // toast.html (попап после боя) были вне ratchet eval/catch/innerHTML.
      if (name.endsWith('.js') || name.endsWith('.html')) files.push('renderer/' + name);
    }
  }
  return files.sort();
}

function scanTree(root) {
  const totals = countText('');
  const perFile = {};
  for (const file of prodFiles(root)) {
    const counts = countText(fs.readFileSync(path.join(root, file), 'utf8'));
    if (Object.values(counts).some((v) => v > 0)) perFile[file] = counts;
    for (const key of Object.keys(totals)) totals[key] += counts[key];
  }
  return { totals, perFile };
}

// Кандидаты локального ast-grep поименно по платформе (Ф56K).
function astGrepCandidates(root, platform) {
  const win = (platform || process.platform) === 'win32';
  const out = [];
  if (win) {
    for (const pkg of ['cli-win32-x64-msvc', 'cli-win32-arm64-msvc', 'cli-win32-ia32-msvc']) {
      out.push(path.join(root, 'node_modules', '@ast-grep', pkg, 'ast-grep.exe'));
    }
  }
  out.push(path.join(root, 'node_modules', '.bin', win ? 'ast-grep.cmd' : 'ast-grep'));
  return out;
}

// Движки: версия из --version; sg засчитывается только если это ast-grep.
function detectEngines() {
  const probe = (cmd) => {
    const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 10000 });
    if (r.error || r.status !== 0) return null;
    return (
      String(r.stdout || r.stderr || '')
        .trim()
        .split('\n')[0] || null
    );
  };
  const semgrep = probe('semgrep');
  // ППРОЦ1-230: движок из devDependencies, а не глобальная установка
  // в CI; PATH — только запасной вариант. Ф56K: на Windows
  // .bin/ast-grep без расширения spawnSync не запускает (SKIP
  // release-build #2 при установленном @ast-grep/cli) — первым
  // настоящий ast-grep.exe из @ast-grep/cli-win32-*-msvc, затем .cmd.
  let astGrepBin = null;
  let astGrep = null;
  for (const cand of astGrepCandidates(path.join(__dirname, '..'), process.platform)) {
    astGrep = probe(cand);
    if (astGrep) {
      astGrepBin = cand;
      break;
    }
  }
  if (!astGrep) {
    astGrep = probe('ast-grep');
    if (astGrep) astGrepBin = 'ast-grep';
  }
  if (!astGrep) {
    const sg = probe('sg');
    if (sg && /ast-grep/i.test(sg)) {
      astGrep = sg;
      astGrepBin = 'sg';
    }
  }
  return { semgrep, astGrep, astGrepBin };
}

// Плохие счётчики, для которых baseline обязателен. innerHtmlTotal/
// Clear/Escaped в baseline сознательно нет (безопасные формы, см.
// комментарий baseline.json) — их отсутствие нарушением не является.
const BAD_KEYS = [
  'evalCall',
  'newFunction',
  'emptyCatch',
  'commentCatch',
  'promiseEmptyCatch',
  'innerHtmlOther',
  'numberCall',
];

function verdict(totals, baseline) {
  const violations = [];
  // ПDB12-230: пустой/битый baseline или totals — нарушение, а не
  // «нарушений нет»: раньше verdict({evalCall:99},{totals:{}}) = [] и
  // повреждённый baseline.json зеленил гейт.
  if (!totals || typeof totals !== 'object') {
    return ['totals отсутствует или не объект — замер не выполнен'];
  }
  if (!baseline?.totals || typeof baseline.totals !== 'object') {
    return ['baseline.totals отсутствует или не объект — baseline повреждён'];
  }
  const keys = new Set([...BAD_KEYS, ...Object.keys(baseline.totals)]);
  for (const key of keys) {
    const cap = baseline.totals[key];
    const actual = totals[key];
    if (!Number.isFinite(cap)) {
      violations.push(key + ': нет конечного baseline (получено ' + String(cap) + ')');
      continue;
    }
    if (!Number.isFinite(actual)) {
      violations.push(key + ': нет конечного факта в totals (получено ' + String(actual) + ')');
      continue;
    }
    if (actual > cap) {
      violations.push(key + ': ' + actual + ' > baseline ' + cap + ' — рост запрещён (ratchet)');
    }
    // Факт ниже baseline — улучшение, не нарушение: счётчик по всему
    // дереву, параллельные фронты и дрейф зеркала меняют цифры вниз
    // без этого пакета; baseline снижают при следующем замере.
  }
  return violations;
}

// ПSKILL4-230: разбор --inspect entity. ast-grep при пропущенном
// файле (emptyFile/invalidUtf8/fileTooLarge/ignored) выходит с 0 —
// тихий SKIP внутри зелёного скана. Пропущенный прод-файл, файл без
// entity-строки (не дошёл до сканера), пропущенное правило и пустой
// inspect-вывод — нарушения, а не «всё чисто».
function parseInspect(stderr, expectedFiles, expectedRuleIds) {
  const failures = [];
  const text = String(stderr || '');
  const norm = (p) => String(p).replace(/\\/g, '/');
  const seenFiles = new Set();
  const seenRules = new Set();
  for (const line of text.split('\n')) {
    const file = line.match(/^sg: entity\|file\|(.+): (.+)$/);
    if (file) {
      seenFiles.add(norm(file[1]));
      const skipped = file[2].match(/skipped=(\S+)/);
      if (skipped) failures.push('ast-grep пропустил файл ' + file[1] + ' (' + skipped[1] + ')');
      continue;
    }
    const rule = line.match(/^sg: entity\|rule\|([^:]+):/);
    if (rule) seenRules.add(rule[1]);
  }
  const summary = text.match(/sg: summary\|file: scannedFileCount=(\d+),skippedFileCount=(\d+)/);
  if (!summary) {
    failures.push('ast-grep: нет summary|file в --inspect entity — скан не доказан');
  } else if (Number(summary[2]) > 0 && !failures.length) {
    failures.push('ast-grep: skippedFileCount=' + summary[2] + ' без entity-строк');
  }
  const ruleSummary = text.match(
    /sg: summary\|rule: effectiveRuleCount=(\d+),skippedRuleCount=(\d+)/,
  );
  if (!ruleSummary) {
    failures.push('ast-grep: нет summary|rule в --inspect entity — правила не доказаны');
  } else if (Number(ruleSummary[2]) > 0) {
    failures.push('ast-grep: skippedRuleCount=' + ruleSummary[2] + ' — правило пропущено');
  }
  for (const f of expectedFiles || []) {
    if (!seenFiles.has(norm(f))) failures.push('ast-grep: файл не сканировался: ' + f);
  }
  for (const id of expectedRuleIds || []) {
    if (!seenRules.has(id)) failures.push('ast-grep: правило не применилось: ' + id);
  }
  return failures;
}

function astGrepRuleIds() {
  const dir = path.join(__dirname, 'pstat230', 'ast-grep', 'rules');
  return fs
    .readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f) /* П23WF234 оба расширения */)
    .map((f) => {
      const m = fs.readFileSync(path.join(dir, f), 'utf8').match(/^id:\s*(\S+)$/m);
      return m ? m[1] : null;
    })
    .filter(Boolean)
    .sort();
}

// Ф56N (release-build #4, Windows): semgrep с --quiet в текстовом
// режиме при собственной ошибке (exit 2 invalid scanning root,
// exit 7 битый конфиг) не печатает НИЧЕГО ни в stdout, ни в stderr —
// замерено локально на semgrep 1.189.0: missing target + --quiet =
// exit 2, stdout 0 байт, stderr 0 байт; без --quiet та же ошибка
// видна в stderr, с --json — в errors[] даже при --quiet. Старый код
// печатал только stdout||stderr и терял exit/signal/spawn-error,
// поэтому нарушение было пустым: «semgrep pstat230: ». Ремонт
// классом: semgrep всегда --json, результат разбирается поименно
// (находки, errors[] любого уровня, покрытие paths.scanned), а
// любой сбой без JSON называет exit/signal/ошибку spawn и хвосты
// stdout/stderr. Пустое нарушение невозможно.
function tailText(value, limit) {
  const text = String(value || '').trim();
  if (!text) return '(пусто)';
  const cap = limit || 2000;
  return text.length > cap ? '…' + text.slice(-cap) : text;
}

function spawnCause(r) {
  const parts = ['exit=' + (r && r.status != null ? r.status : 'нет')];
  if (r?.signal) parts.push('signal=' + r.signal);
  if (r?.error) {
    parts.push('spawn-error=' + (r.error.code || '') + ' ' + String(r.error.message || r.error));
  }
  return parts.join(', ');
}

// Именное нарушение движка: причина + хвосты обоих потоков, никогда
// пустая строка (тот же класс у ast-grep scan/test).
function engineFailure(name, r) {
  return (
    name +
    ': ' +
    spawnCause(r) +
    '; stderr хвост: ' +
    tailText(r?.stderr) +
    '; stdout хвост: ' +
    tailText(r?.stdout)
  );
}

function normEnginePath(p) {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function ruleTail(checkId) {
  const parts = String(checkId || 'правило без id')
    .split(/[\\/ .]/)
    .filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(checkId);
}

// Аргументы semgrep поименно по платформе: цели — только прод-.js
// (правила JavaScript; renderer/*.html semgrep не сканирует —
// paths.scanned локального замера html не содержит, html держит
// текстовый счётчик; явная html-цель на Windows только риск
// invalid scanning root), разделители путей родные для платформы
// (renderer\file.js на win32), --timeout/--max-target-bytes как в
// semgrep.yml: дефолтные 5 c/1 МБ молча таймаутили 3 правила на
// main.js (2,46 МБ) warn-ошибками при exit 0 — false-green.
function semgrepArgs(files, platform, configPath) {
  const sep = (platform || process.platform) === 'win32' ? '\\' : '/';
  const targets = (files || []).filter((f) => f.endsWith('.js')).map((f) => f.split('/').join(sep));
  return [
    'scan',
    '--config',
    configPath || path.join(__dirname, 'pstat230', 'semgrep.yml'),
    '--error',
    '--quiet',
    '--json',
    '--metrics=off',
    '--disable-version-check',
    '--timeout=300',
    '--max-target-bytes=3000000',
    ...targets,
  ];
}

// Разбор JSON-результата semgrep: находки любого severity (прежняя
// семантика --error: WARNING innerHTML тоже красный), errors[]
// любого уровня (warn Timeout = правило файл не проверило, не
// «чисто»), покрытие paths.scanned по ожидаемым прод-.js (пути
// Windows с обратными слэшами и абсолютные нормализуются).
// Предупреждения вокруг JSON (stdout/stderr) чистый скан не валят.
function parseSemgrepResult(r, expectedFiles) {
  const failures = [];
  const stdout = String(r?.stdout || '');
  let report = null;
  try {
    report = JSON.parse(stdout.trim());
  } catch {
    const start = stdout.indexOf('{');
    const end = stdout.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        report = JSON.parse(stdout.slice(start, end + 1));
      } catch {
        report = null;
      }
    }
  }
  if (!report || typeof report !== 'object') {
    failures.push(engineFailure('semgrep pstat230: нет JSON-отчёта, скан не доказан', r));
    return failures;
  }
  if (!Array.isArray(report.results) || !Array.isArray(report.errors)) {
    failures.push(
      'semgrep pstat230: в JSON нет results[]/errors[] — скан не доказан (' +
        spawnCause(r) +
        '); stderr хвост: ' +
        tailText(r?.stderr),
    );
    return failures;
  }
  for (const hit of report.results.slice(0, 50)) {
    const extra = hit.extra || {};
    const message = String(extra.message || '')
      .replace(/\s+/g, ' ')
      .trim();
    failures.push(
      'semgrep pstat230: ' +
        (extra.severity || 'UNKNOWN') +
        ' ' +
        ruleTail(hit.check_id) +
        ' ' +
        normEnginePath(hit.path) +
        ':' +
        (hit.start?.line || '?') +
        (message ? ' — ' + message.slice(0, 300) : ''),
    );
  }
  if (report.results.length > 50) {
    failures.push('semgrep pstat230: и ещё находок: ' + (report.results.length - 50));
  }
  for (const err of report.errors) {
    failures.push(
      'semgrep pstat230: ошибка движка level=' +
        (err.level || '?') +
        ' type=' +
        (err.type || '?') +
        (err.rule_id ? ' rule=' + ruleTail(err.rule_id) : '') +
        (err.path ? ' path=' + normEnginePath(err.path) : '') +
        ' — ' +
        String(err.message || 'без сообщения')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 500),
    );
  }
  const expected = (expectedFiles || []).filter((f) => f.endsWith('.js'));
  const scanned = (report.paths?.scanned || []).map(normEnginePath);
  if (!Array.isArray(report.paths?.scanned)) {
    failures.push('semgrep pstat230: в JSON нет paths.scanned — покрытие скана не доказано');
  } else {
    const missing = expected.filter((f) => !scanned.some((s) => s === f || s.endsWith('/' + f)));
    if (missing.length) {
      failures.push(
        'semgrep pstat230: не сканировались ' +
          missing.length +
          ' из ' +
          expected.length +
          ' прод-.js: ' +
          missing.slice(0, 10).join(', ') +
          (missing.length > 10 ? ', …' : ''),
      );
    }
  }
  if (r?.error || r?.signal) {
    failures.push(engineFailure('semgrep pstat230: процесс не завершился чисто', r));
  } else if (r && r.status !== 0 && r.status !== 1) {
    failures.push(
      'semgrep pstat230: ' +
        spawnCause(r) +
        ' (не 0/1 — сбой движка); stderr хвост: ' +
        tailText(r.stderr),
    );
  } else if (r && r.status === 1 && !report.results.length && !report.errors.length) {
    failures.push(
      'semgrep pstat230: exit=1, но находок и ошибок в JSON нет — результат противоречив; ' +
        'stderr хвост: ' +
        tailText(r.stderr),
    );
  }
  return failures;
}

// BF14: правила pstat230/semgrep.yml и ast-grep реально исполняются,
// когда движки установлены (раньше только печаталась версия), а шаг
// pstat230 включён в gates.cjs. Нет движка — честный SKIP в выводе,
// текстовый счётчик при этом всё равно гейтит по baseline.
// ПSKILL4-230: opts.require (CI: PSTAT230_REQUIRE_ENGINES=ast-grep)
// превращает отсутствующий движок в красный гейт, а ast-grep скан
// идёт по явному списку прод-.js с --inspect entity (пропуск = FAIL)
// плюс ast-grep test по rule-tests. HTML ни ast-grep, ни semgrep не
// сканируют (правила JavaScript) — html под текстовым счётчиком.
function runEngines(engines, opts) {
  const o = opts || {};
  const spawn = o.spawn || spawnSync;
  const required = o.require || [];
  const failures = [];
  for (const name of required) {
    if (name !== 'semgrep' && name !== 'ast-grep') {
      failures.push('PSTAT230_REQUIRE_ENGINES: неизвестный движок ' + name);
    } else if (name === 'semgrep' && !engines.semgrep) {
      failures.push('semgrep обязателен (PSTAT230_REQUIRE_ENGINES), но не установлен');
    } else if (name === 'ast-grep' && !engines.astGrep) {
      failures.push('ast-grep обязателен (PSTAT230_REQUIRE_ENGINES), но не установлен');
    }
  }
  if (engines.semgrep) {
    // Фаза 32: semgrep — по прод-файлам, как текстовый счётчик и
    // ast-grep. Скан всего SRC ловил tools/тесты (new Function для
    // проверки синтаксиса, eval фикстур) — не прод-нарушения; прод
    // по этим правилам чист (0 находок, замер 17 Dec 2026, повторно
    // Ф56N с --timeout=300: results=0, errors=0, scanned=292 .js).
    // Ф56N: PYTHONUTF8/PYTHONIOENCODING — нативный semgrep на
    // Windows без UTF-8 режима Python падает/глотает вывод на
    // русских сообщениях правил; maxBuffer как у ast-grep (дефолт
    // spawnSync 1 МБ = ENOBUFS с пустым нарушением того же класса).
    const files = o.files || prodFiles(SRC);
    const r = spawn('semgrep', semgrepArgs(files, o.platform), {
      cwd: SRC,
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    failures.push(...parseSemgrepResult(r, files));
  }
  if (engines.astGrep) {
    const bin = engines.astGrepBin || (engines.astGrep.includes('ast-grep') ? 'ast-grep' : 'sg');
    const files = o.files || prodFiles(SRC).filter((f) => f.endsWith('.js'));
    const r = spawn(
      bin,
      [
        'scan',
        '--config',
        path.join(__dirname, 'pstat230', 'ast-grep', 'sgconfig.yml'),
        '--inspect',
        'entity',
        ...files,
      ],
      { cwd: SRC, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 },
    );
    if (r.status !== 0 || r.error || r.signal) failures.push(engineFailure('ast-grep pstat230', r));
    failures.push(...parseInspect(r.stderr, files, astGrepRuleIds()));
    const t = spawn(bin, ['test', '--skip-snapshot-tests'], {
      cwd: path.join(__dirname, 'pstat230', 'ast-grep'),
      encoding: 'utf8',
      timeout: 300000,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (t.status !== 0 || t.error || t.signal)
      failures.push(engineFailure('ast-grep test (rule-tests)', t));
  }
  return failures;
}

function main() {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const { totals, perFile } = scanTree(SRC);
  const engines = detectEngines();
  const required = String(process.env.PSTAT230_REQUIRE_ENGINES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const violations = verdict(totals, baseline).concat(runEngines(engines, { require: required }));
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ totals, perFile, engines, violations }, null, 2));
  } else {
    console.log('ПСТАТ230 счётчик: ' + JSON.stringify(totals));
    console.log(
      'semgrep: ' + (engines.semgrep || 'SKIP (не установлен; правила: pstat230/semgrep.yml)'),
    );
    console.log(
      'ast-grep: ' +
        (engines.astGrep || 'SKIP (не установлен; правила: pstat230/ast-grep/sgconfig.yml)'),
    );
    if (violations.length) {
      console.log('НАРУШЕНИЯ baseline:\n' + violations.join('\n'));
    } else {
      console.log('baseline: OK (роста плохих счётчиков нет, ratchet только вниз)');
    }
  }
  process.exit(violations.length ? 1 : 0);
}

if (require.main === module) main();

module.exports = {
  astGrepCandidates,
  countText,
  prodFiles,
  scanTree,
  detectEngines,
  verdict,
  runEngines,
  parseInspect,
  parseSemgrepResult,
  semgrepArgs,
  engineFailure,
  astGrepRuleIds,
  BAD_KEYS,
};
