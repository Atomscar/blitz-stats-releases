// gates.cjs — С1 (2.2.9): все локальные гейты одной командой до пуша (npm run gates):
// biome -> unit -> e2e -> pack -> asar -> actionlint -> gitleaks -> prepackage.
// LX-230: отсутствующий actionlint/gitleaks = FAIL с действием (не SKIP);
// остальные SKIP-шаги тоже валят exit. Красный шаг не останавливает остальные.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseInternalSkips, internalSkipNote } = require('./gates-internal-skip230.cjs');
const { resolveMinTests } = require('./test-count-floor230.cjs');

const APP_ROOT = path.join(__dirname, '..');
// AX8 (2.3.0): корень репозитория — каталог с .github/workflows
// (зеркало: src/.. ; живое дерево: src-build/..), а НЕ каталог с
// biome.json: src-build/biome.json уводил REPO_ROOT в src-build, где
// workflows нет (actionlint молча пропускал проверку, gitleaks сканировал
// только поддерево), а локальный gates и CI линтовали разной конфигурацией.
// biome.json теперь один — в корне репозитория. Fallback на biome.json
// родителя/приложения — только если workflows нигде нет.
const PARENT_ROOT = path.join(APP_ROOT, '..');
const REPO_ROOT = fs.existsSync(path.join(PARENT_ROOT, '.github', 'workflows'))
  ? PARENT_ROOT
  : fs.existsSync(path.join(APP_ROOT, '.github', 'workflows'))
    ? APP_ROOT
    : fs.existsSync(path.join(PARENT_ROOT, 'biome.json'))
      ? PARENT_ROOT
      : fs.existsSync(path.join(APP_ROOT, 'biome.json'))
        ? APP_ROOT
        : null;

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}
function onPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const cand = path.join(dir, name + ext);
      if (!isFile(cand)) continue;
      // LH22: на POSIX файл без executable bit — не бинарь, не затеняет PATH.
      if (process.platform !== 'win32') {
        try {
          fs.accessSync(cand, fs.constants.X_OK);
        } catch {
          continue;
        }
      }
      return cand;
    }
  }
  return null;
}

function findBiome() {
  if (process.env.BIOME_BIN) {
    // BIOME_BIN исполняется как есть — принимаем только существующий файл
    // с именем biome*, а не произвольный путь из окружения.
    const cand = path.resolve(process.env.BIOME_BIN);
    // ПIC10-230: каталог с именем biome — не бинарь (existsSync его пропускал).
    if (isFile(cand) && /^biome(\.exe|\.cmd)?$/.test(path.basename(cand))) return cand;
    console.log('[gates] BIOME_BIN отклонён (не biome-бинарь): ' + process.env.BIOME_BIN);
  }
  const roots = [REPO_ROOT, APP_ROOT].filter(Boolean);
  // ПDT7-230: на Windows предпочитаем настоящий biome.exe из
  // @biomejs/cli-win32-* — spawn .cmd без shell падает EINVAL
  // (Node >=18.20/20.12, CVE-2024-27980).
  if (process.platform === 'win32') {
    for (const root of roots) {
      for (const pkgName of ['cli-win32-x64', 'cli-win32-arm64']) {
        const exe = path.join(root, 'node_modules', '@biomejs', pkgName, 'biome.exe');
        if (isFile(exe)) return exe;
        const exeSrc = path.join(
          root,
          'src-build',
          'node_modules',
          '@biomejs',
          pkgName,
          'biome.exe',
        );
        if (isFile(exeSrc)) return exeSrc;
      }
    }
  }
  const binName = process.platform === 'win32' ? 'biome.cmd' : 'biome';
  for (const root of roots) {
    const cand = path.join(root, 'node_modules', '.bin', binName);
    if (isFile(cand)) return cand;
  }
  return onPath('biome');
}

// Родитель — зеркало приложения (живое дерево) или корень репозитория
// инструментов (зеркало релизов)? Различаем по имени пакета, как pack-asar.
function isAppMirrorRoot() {
  try {
    const app = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
    const parent = JSON.parse(fs.readFileSync(path.join(PARENT_ROOT, 'package.json'), 'utf8'));
    return Boolean(parent.name && parent.name === app.name && parent.build);
  } catch (_e) {
    return false;
  }
}

function biomeStep() {
  if (!REPO_ROOT) {
    return { skip: 'biome.json не найден ни в корне приложения, ни уровнем выше' };
  }
  const bin = findBiome();
  if (!bin) {
    return {
      skip:
        'бинарь biome не найден (node_modules/.bin, PATH, BIOME_BIN); ' +
        'в зеркале он ставится корневым npm ci, в живом дереве пока отсутствует',
    };
  }
  let targets;
  if (REPO_ROOT === APP_ROOT) {
    targets = ['.'];
  } else if (isAppMirrorRoot()) {
    // Живое дерево: родительский package.json — зеркало приложения
    // (то же имя), а файлы корня — устаревшие дубли до-src-build эпохи
    // (main.js 2.1.7 и т.п.), не поставляемые и не исходники. Линтуем
    // приложение корневым biome.json; actionlint/gitleaks при этом
    // работают от REPO_ROOT и видят workflows и всё дерево.
    targets = [path.relative(REPO_ROOT, APP_ROOT)];
  } else {
    // Исходники репозитория поименно, а не «biome ci .»: сгенерированные
    // артефакты (test-results/.last-run.json и т.п.) не исходники и в чистом
    // checkout CI отсутствуют — локальный гейт не должен краснеть от них.
    targets = [path.relative(REPO_ROOT, APP_ROOT)];
    for (const dir of ['tools', 'docs', 'shared']) {
      if (fs.existsSync(path.join(REPO_ROOT, dir))) targets.push(dir);
    }
    for (const name of fs.readdirSync(REPO_ROOT)) {
      if (/\.(js|cjs|json)$/.test(name) && name !== 'package-lock.json') targets.push(name);
    }
  }
  return { cmd: bin, args: ['ci', ...targets], cwd: REPO_ROOT };
}

// BX11: skip-ы ВНУТРИ unit видны гейту. node --test при skip даёт exit 0,
// поэтому unit идёт с TAP-репортёром и gates считает '# skipped' и строки
// '# SKIP'. Разрешены только явные allowlist-паттерны с датой истечения;
// любой другой skip = FAIL гейта («SKIP не равно зелёное» и внутри unit).
// П25CR-QE06: allowlist — точная причина целиком (anchored), токен
// внутри произвольной причины skip не разрешает.
const UNIT_SKIP_ALLOWLIST = [
  {
    pattern: /^ BLITZ_DELTA_OLD_INSTALLER(\/BLITZ_DELTA_NEW_INSTALLER)? не заданы$/,
    until: '2027-02-01',
    why: 'настоящие установщики дельты задаются env на Windows',
  },
  {
    pattern:
      /^ второе дерево не найдено рядом( \(blitz-stats-web\))? — (сверка|статика сайта|differential) только локально$/,
    until: '2027-02-01',
    why: 'зеркало рядом только локально, в CI его нет',
  },
  {
    pattern: /^ второе дерево не найдено рядом \([^)]+\)$/,
    until: '2027-02-01',
    why: 'зеркало рядом только локально, в CI его нет',
  },
  {
    pattern: /^ зеркало не найдено рядом — сверка только локально$/,
    until: '2027-02-01',
    why: 'в зеркале настольное дерево рядом только локально, в CI его нет',
  },
  {
    pattern: /^ нет (smoke-спека|workflow) рядом — проверка только локально$/,
    until: '2027-02-01',
    why: 'smoke-спек и workflow лежат в соседнем дереве, в изолированном CI их нет',
  },
  {
    pattern: /^ @electron\/asar не установлен( в этом дереве|: .*)$/,
    until: '2027-02-01',
    why: 'asar ставится только в полном дереве сборки',
  },
  {
    pattern: /^ в этом дереве нет хелперов срока ключа 2\.2\.7$/,
    until: '2027-02-01',
    why: 'хелперы 2.2.7 отсутствуют в дереве 2.3.0',
  },
  {
    // ПDB3-230: fast-check — devDependency; без npm ci property-тесты
    // честно skip, но только по явному allowlist с датой, как остальные.
    pattern: /^ нет fast-check \(npm ci в src\)$/,
    until: '2027-02-01',
    why: 'fast-check ставится npm ci в полном дереве сборки',
  },
  {
    pattern: /^ нет terser \(npm ci в src\)$/,
    until: '2027-02-01',
    why: 'terser ставится npm ci в полном дереве сборки',
  },
  {
    // Фаза32 фронт H: esbuild сознательно не devDependency
    // (renderer-esbuild230.cjs); в CI ставится пин-версией в
    // unit/code-quality/test workflow, локально — .build-tools.
    // Skip честен только без установки, в CI тест обязан бежать.
    pattern: /^ нет esbuild \(npm ci в src\)$/,
    until: '2027-02-01',
    why: 'esbuild ставится пин-версией в CI workflow, локально .build-tools',
  },
  {
    // Фаза32 фронт H: проверки собранного asar/dist бежат после
    // сборки (buyer-audit/локальный dist), в unit CI dist нет.
    pattern: /^ нет собранного dist\/win-unpacked — проверка только после сборки$/,
    until: '2027-02-01',
    why: 'dist собирается buyer-audit/release-build, не unit CI',
  },
];
function parseUnitTap(output, nowMs, opts) {
  const text = String(output || '');
  // ПIC1-230: сводка берётся ПОСЛЕДНЯЯ по каждому счётчику, а расходящиеся
  // дубли сводки (фальшивая первая + настоящая) — красный: раньше match
  // читал первую '# fail 0' и прятал настоящие '# fail 1' и 'not ok'.
  const summaries = {};
  let summaryConflict = false;
  for (const m of text.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$/gm)) {
    if (summaries[m[1]] != null && summaries[m[1]] !== Number(m[2])) summaryConflict = true;
    summaries[m[1]] = Number(m[2]);
  }
  const skippedCount = summaries.skipped || 0;
  const skipLines = text.split('\n').filter((l) => /# SKIP\b/.test(l));
  // ПDB2-230: todo — тот же не-зелёный исход, что skip: тест помечен,
  // но не выполняется; exit 0 node:test его маскирует.
  const todoCount = summaries.todo || 0;
  const todoLines = text
    .split('\n')
    .filter((l) => /# TODO\b/i.test(l) && !/^# todo \d+$/.test(l.trim()));
  const now = nowMs == null ? Date.now() : nowMs;
  const unallowed = skipLines.filter((line) => {
    // EE03: allowlist матчится только по причине после # SKIP, не по
    // имени теста (имя с токеном allowlist не саморазрешает skip).
    const reason = line.slice(line.indexOf('# SKIP') + '# SKIP'.length);
    return !UNIT_SKIP_ALLOWLIST.some(
      (a) => a.pattern.test(reason) && now <= Date.parse(a.until + 'T23:59:59Z'),
    );
  });
  // EE02: пол TAP — пустой/нулевой вывод и # fail > 0 не зелёные.
  const testsCount = summaries.tests || 0;
  const failCount = summaries.fail || 0;
  const passCount = summaries.pass == null ? null : summaries.pass;
  const cancelledCount = summaries.cancelled || 0;
  const notOkCount = text.split('\n').filter((l) => /^not ok\b/.test(l)).length;
  // ПDB1-230: счётчик обязан сходиться со строками построчно. Раньше
  // '# skipped 5' + 1 allowlist-строка проходило: 4 skip без строк
  // (вложенные suite, другой формат репортёра) исчезали из гейта.
  // ПIC1-230: cancelled > 0 и pass = 0 при тестах — ничего не проверено,
  // не зелёное; строка 'not ok' красная сама по себе, без сводки.
  // LH11/LH12: баланс TAP — tests = pass+fail+skipped+todo+cancelled
  // (когда pass-сводка есть); сумма исходов никогда не больше tests.
  const accountedCount = (passCount || 0) + failCount + skippedCount + todoCount + cancelledCount;
  // П25CR-QE05: отсутствие любой сводки исходов — обрезанный TAP,
  // ничего не доказано (раньше без # pass было ok=true).
  const summariesComplete = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].every(
    (k) => summaries[k] != null,
  );
  const tapBalanced =
    accountedCount <= testsCount && (passCount == null || accountedCount === testsCount);
  // Нижняя граница числа тестов (ratchet test-count-baseline230.json):
  // потеря части набора — переименование, сбой шаблона, удаление при
  // слиянии — красная, а не только полностью пустой набор. Синтетика
  // проб задаёт minTests явно и только с minTestsReason.
  const minTests = resolveMinTests(opts);
  const belowFloor = testsCount < minTests;
  const ok =
    summariesComplete &&
    tapBalanced &&
    !belowFloor &&
    testsCount > 0 &&
    failCount === 0 &&
    cancelledCount === 0 &&
    notOkCount === 0 &&
    !summaryConflict &&
    (passCount > 0 || skippedCount > 0) && // П25CR-QE05 pass=0 при allowlist-skip честен
    unallowed.length === 0 &&
    skippedCount === skipLines.length &&
    todoCount === 0 &&
    todoLines.length === 0;
  return {
    ok,
    skippedCount,
    skipLines,
    unallowed,
    todoCount,
    todoLines,
    testsCount,
    minTests,
    belowFloor,
    failCount,
    passCount,
    cancelledCount,
    notOkCount,
  };
}
function gatesVerdict(results) {
  // ПIC2-230: пустой набор и неизвестный статус (ERROR/lowercase) — не ok:
  // зелёный только непустой набор, где каждый шаг именно OK.
  const list = Array.isArray(results) ? results : [];
  // П25CR-QE11: внутренний SKIP шага — непроверенная часть, итог красный.
  const failed = list.filter(
    (r) =>
      !r ||
      (r.status !== 'OK' && r.status !== 'SKIP') ||
      (r.status === 'OK' && /внутренний SKIP=/.test(r.note || '')),
  );
  const skipped = list.filter((r) => r && r.status === 'SKIP');
  return {
    ok: list.length > 0 && failed.length === 0 && skipped.length === 0,
    failed,
    skipped,
  };
}

// D-230: причина красного unit честно: fail при allowlist-skip — не «skip вне allowlist».
function unitTapNote(tap) {
  if (tap.ok) return tap.skippedCount ? `unit skipped=${tap.skippedCount} (все в allowlist)` : '';
  if (tap.belowFloor)
    return `unit тестов ${tap.testsCount} ниже нижней границы ${tap.minTests} — потеря части набора (переименование/сбой шаблона/удаление); граница снижается только поименно в tools/test-count-baseline230.json`;
  const bad = tap.unallowed.length || tap.todoCount || tap.todoLines.length;
  if (bad || tap.skippedCount !== tap.skipLines.length)
    return `unit skip/todo вне allowlist: ${tap.unallowed.join(' | ') || `# skipped=${tap.skippedCount}/${tap.skipLines.length} # todo=${tap.todoCount}/${tap.todoLines.length}`}`;
  return `unit fail=${tap.failCount} notOk=${tap.notOkCount} tests=${tap.testsCount} (skip в allowlist: ${tap.skippedCount})`;
}
function unitStep() {
  // EE11: recursive enumeration — tools/sub/*.test.cjs и *.test.js
  // тоже запускаются, а не молча сиротеют.
  const tests = [];
  const walkTests = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walkTests(path.join(dir, e.name), r);
      else if (e.name.endsWith('.test.cjs') || e.name.endsWith('.test.js'))
        tests.push(path.join('tools', r));
    }
  };
  walkTests(__dirname, '');
  tests.sort();
  if (!tests.length) return { skip: 'tools/*.test.cjs не найдены' };
  // BX12: --test-timeout, зависший тест не держит гейт до spawn-таймаута.
  return {
    cmd: process.execPath,
    args: ['--test', '--test-timeout=120000', '--test-reporter=tap', ...tests],
    cwd: APP_ROOT,
    capture: true,
    captureKind: 'unit',
  };
}

// AX10 (2.3.0): tests/ раньше не запускался никем (ни npm test, ни
// gates) — мёртвый тест давал ложное чувство покрытия. tank-3d-exe.cjs —
// Playwright-проверка рендерера (blitz-stub.cjs — её фикстура, не тест),
// поэтому отдельный шаг gates, а не node --test: в unit-сьют она не
// вписывается (браузер, не node:test).
function e2eStep() {
  const entry = path.join('tests', 'tank-3d-exe.cjs');
  if (!fs.existsSync(path.join(APP_ROOT, entry))) {
    return { skip: 'tests/tank-3d-exe.cjs не найден' };
  }
  // H-230: playwright-core живёт в соседнем дереве web
  // (blitz-stats-web/tests/e2e) или задаётся BLITZ_PLAYWRIGHT_CORE.
  // В mirror/CI дерева web нет — честный SKIP с причиной (как
  // actionlint/gitleaks без инструмента), а не краш MODULE_NOT_FOUND;
  // локально, где web есть, e2e бежит по-настоящему.
  const pwCore =
    process.env.BLITZ_PLAYWRIGHT_CORE ||
    path.resolve(APP_ROOT, '..', '..', 'blitz-stats-web/tests/e2e/node_modules/playwright-core');
  if (!fs.existsSync(pwCore)) {
    return {
      skip:
        'playwright-core не найден (второе дерево blitz-stats-web рядом нет, ' +
        'BLITZ_PLAYWRIGHT_CORE не задан): e2e НЕ выполнен',
    };
  }
  return { cmd: process.execPath, args: [entry], cwd: APP_ROOT };
}

// CW28-230: дрейф версии корневого package.json (mirror/делегат)
// относительно src-build/package.json — отдельный шаг gates: раньше
// root version мог уехать от приложения и никто не краснел.
function rootVersionMirrorCheck(appRoot, parentRoot) {
  const app = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
  const parentPath = path.join(parentRoot, 'package.json');
  if (!fs.existsSync(parentPath)) return { ok: true, note: 'родительского package.json нет' };
  const parent = JSON.parse(fs.readFileSync(parentPath, 'utf8'));
  const delegateScripts = Object.values(parent.scripts || {}).join(' ');
  const isMirror = parent.name === app.name && !!parent.build;
  const isDelegate = delegateScripts.includes('--prefix ' + path.basename(appRoot));
  if (!isMirror && !isDelegate) {
    return { ok: true, note: 'родитель не mirror/делегат приложения' };
  }
  const rootPkgVersion = parent.version;
  // ПIC10-230: version нет по обе стороны — undefined === undefined не mirror.
  if (typeof rootPkgVersion !== 'string' || !rootPkgVersion || typeof app.version !== 'string') {
    return { ok: false, note: 'version отсутствует в mirror/app package.json' };
  }
  return rootPkgVersion === app.version
    ? { ok: true, note: 'rootPkg version mirror = ' + app.version }
    : {
        ok: false,
        note:
          'root package.json version mirror drift: root=' + rootPkgVersion + ' app=' + app.version,
      };
}
function rootVersionMirrorStep() {
  return { run: () => rootVersionMirrorCheck(APP_ROOT, PARENT_ROOT) };
}

function packStep() {
  // ПКАНАЛ230: зеркало package.json уровнем выше проверяется всегда
  // (раньше gates звал без зеркала и дрейф версий/файлов не видел).
  return {
    cmd: process.execPath,
    args: [
      path.join('tools', 'pack-completeness.js'),
      APP_ROOT,
      path.join(APP_ROOT, '..', 'package.json'),
    ],
    cwd: APP_ROOT,
  };
}

function packNftStep() {
  // П24Q-1278: второй независимый детектор полноты упаковки
  // (@vercel/nft трейс main+preload против build.files).
  return {
    cmd: process.execPath,
    args: [path.join('tools', 'pack-nft-trace.cjs'), APP_ROOT],
    cwd: APP_ROOT,
  };
}

function widgetDragStep() {
  // П24X-230: детектор класса перетаскивания плашки (owner escape
  // 14 Dec 2026 15:51 CET) — ручной drag за любое место, без
  // app-region тупиков на цифрах/ручке и сквозной плашки при фоне 0%.
  return {
    run: () => {
      const Ux = require(path.join(APP_ROOT, 'widget-ux230.js'));
      const problems = Ux.auditWidgetDrag(
        fs.readFileSync(path.join(APP_ROOT, 'renderer', 'index.html'), 'utf8'),
        fs.readFileSync(path.join(APP_ROOT, 'main.js'), 'utf8'),
        fs.readFileSync(path.join(APP_ROOT, 'preload.js'), 'utf8'),
      );
      return problems.length
        ? { ok: false, note: 'перетаскивание виджета: ' + problems.join(', ') }
        : { ok: true, note: 'плашка тащится за любое место, snap после отпускания' };
    },
  };
}

function widgetLayoutStep() {
  // П24AA-230: детектор класса раскладки виджета (owner escape
  // 14 Dec 2026 15:54 CET) — высота по контенту без пустоты, кнопки
  // рядом с контентом по hover, тултип не перекрывает сессию.
  return {
    run: () => {
      const Core = require(path.join(APP_ROOT, 'widget-layout-core230.js'));
      const problems = Core.auditWidgetLayout(
        fs.readFileSync(path.join(APP_ROOT, 'renderer', 'index.html'), 'utf8'),
        fs.readFileSync(path.join(APP_ROOT, 'main.js'), 'utf8'),
      );
      return problems.length
        ? { ok: false, note: 'раскладка виджета: ' + problems.join(', ') }
        : { ok: true, note: 'высота по контенту, кнопки у контента, тултип ниже сессии' };
    },
  };
}

function seasonRatingStep() {
  // П24AF-230: детектор класса сезонного рейтинга (owner escape
  // 14 Dec 2026 16:11 CET) — сырой mm_rating не показывается как
  // рейтинг и не сравнивается с порогами лиг, сезонные бои не
  // подменяются карьерными, лига названа как в игре.
  return {
    run: () => {
      const W = require(path.join(APP_ROOT, 'wg-accuracy.js'));
      const problems = W.auditSeasonRating({
        wg: fs.readFileSync(path.join(APP_ROOT, 'wg-accuracy.js'), 'utf8'),
        mainCore: fs.readFileSync(path.join(APP_ROOT, 'main-core2-230.js'), 'utf8'),
        sectionA: fs.readFileSync(path.join(APP_ROOT, 'section-a-core.js'), 'utf8'),
        renderer: fs.readFileSync(path.join(APP_ROOT, 'renderer', 'index.html'), 'utf8'),
      });
      return problems.length
        ? { ok: false, note: 'сезонный рейтинг: ' + problems.join(', ') }
        : { ok: true, note: 'рейтинг сезона из mm_rating как в игре, бои сезона честные' };
    },
  };
}

function asarScanStep() {
  return {
    cmd: process.execPath,
    args: [path.join('tools', 'p7-asar-scan.cjs')],
    cwd: APP_ROOT,
  };
}

function cspHashStep() {
  // П25DB-RG03: проверка значений хэшей CSP (csp-hash230 require), а
  // не только количества: устаревший хэш валит гейт до упаковки.
  return {
    run: () => {
      const cspHash = require(path.join(APP_ROOT, 'tools', 'csp-hash230.cjs')); // csp-hash230 require значений
      const bad = ['renderer/index.html', 'renderer/toast.html'].filter(
        (f) => !cspHash.processHtml(fs.readFileSync(path.join(APP_ROOT, f), 'utf8'), false).ok,
      );
      return bad.length
        ? {
            ok: false,
            note:
              'устаревшие хэши CSP: ' + bad.join(', ') + ' — node tools/csp-hash230.cjs --write',
          }
        : { ok: true, note: 'хэши CSP совпадают со значениями inline' };
    },
  };
}

function pstat230Step() {
  // BF14: счётчик-сторож pstat230 (eval/Function/пустые catch/innerHTML
  // по baseline) + semgrep/ast-grep правила, если движки установлены.
  return {
    cmd: process.execPath,
    args: [path.join('tools', 'pstat230-scan.cjs')],
    cwd: APP_ROOT,
    capture: true,
    captureKind: 'internal-skip',
  };
}

// ПDB15-230: осиротевшие selftest-скрипты (не *.test.cjs) раньше не
// запускал никто — мёртвое покрытие compare/speech/farm и offline-
// ассетов. Теперь явные шаги gates; SKIP/FAIL валит гейт как обычно.
function ideasSelftestStep() {
  const entry = path.join('tools', 'ideas-exe-selftest.js');
  if (!fs.existsSync(path.join(APP_ROOT, entry))) {
    return { skip: 'tools/ideas-exe-selftest.js не найден' };
  }
  return { cmd: process.execPath, args: [entry], cwd: APP_ROOT };
}

function offlineAssetsStep() {
  const entry = path.join('tools', 'test-offline-assets.js');
  if (!fs.existsSync(path.join(APP_ROOT, entry))) {
    return { skip: 'tools/test-offline-assets.js не найден' };
  }
  // 1 круг в гейте (полные 3 — вручную/перед релизом): manifest SHA
  // всех файлов и так проверяется целиком за ~2 с.
  return { cmd: process.execPath, args: [entry, '--rounds', '1'], cwd: APP_ROOT };
}

/* LX-230: закреплённые версии actionlint/gitleaks. Поиск: env
 * (ACTIONLINT_BIN/GITLEAKS_BIN, имя валидируется) -> .tools/ репозитория
 * (install-gate-tools.cjs) -> PATH. Отсутствие или чужая версия = FAIL
 * с действием, а не SKIP: SKIP маскировал невыполненную проверку. */
const GATE_TOOL_VERSIONS = { actionlint: '1.7.12', gitleaks: '8.30.1' };
function findGateTool(name) {
  const envName = name.toUpperCase() + '_BIN';
  if (process.env[envName]) {
    const cand = path.resolve(process.env[envName]);
    const re = new RegExp('^' + name + '(\\.exe)?$');
    if (isFile(cand) && re.test(path.basename(cand))) return cand;
    console.log(
      '[gates] ' + envName + ' отклонён (не ' + name + '-бинарь): ' + process.env[envName],
    );
  }
  const ext = process.platform === 'win32' ? '.exe' : '';
  const roots = [REPO_ROOT, PARENT_ROOT, APP_ROOT].filter(Boolean);
  for (const root of roots) {
    const cand = path.join(root, '.tools', name + '-' + GATE_TOOL_VERSIONS[name], name + ext);
    if (isFile(cand)) return cand;
  }
  return onPath(name);
}
function gateToolFail(note, detail) {
  // A15: вызовы с чужой версией передают деталь вторым аргументом —
  // раньше она терялась и диагноз начинался с гипотез.
  const full = detail ? detail : note;
  return {
    run: () => ({
      ok: false,
      note:
        full +
        ' — действие: node tools/install-gate-tools.cjs (закреплённые ' +
        'actionlint ' +
        GATE_TOOL_VERSIONS.actionlint +
        ' / gitleaks ' +
        GATE_TOOL_VERSIONS.gitleaks +
        ')',
    }),
  };
}
// Фаза 23 фронт E: пин версии — точный токен, не подстрока: вывод
// '1.7.120' содержит '1.7.12', а '8.30.10' содержит '8.30.1', и чужая
// версия проходила закреплённый пин. Границы токена — не цифра и не
// точка (префикс 'v' допустим).
function versionTokenOk(out, version) {
  if (typeof out !== 'string' || typeof version !== 'string' || !version) return false;
  const esc = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^0-9.])v?' + esc + '([^0-9.]|$)').test(out);
}
function gateToolVersionOk(name, bin) {
  const args = name === 'actionlint' ? ['--version'] : ['version'];
  const run = spawnSync(bin, args, { encoding: 'utf8', timeout: 30000 }); // nosemgrep: blitz-no-shell-open-unchecked -- проба версии закреплённого gate-инструмента, args фиксированы по имени, без shell
  const out = String(run.stdout || '') + String(run.stderr || '');
  return run.status === 0 && versionTokenOk(out, GATE_TOOL_VERSIONS[name]);
}

function actionlintStep() {
  const bin = findGateTool('actionlint');
  if (!bin) return gateToolFail('actionlint не установлен (нет в .tools и PATH)');
  if (!gateToolVersionOk('actionlint', bin)) {
    return gateToolFail(
      'actionlint',
      'actionlint чужая версия (нужна ' + GATE_TOOL_VERSIONS.actionlint + '): ' + bin,
    );
  }
  const root = REPO_ROOT || APP_ROOT;
  const wfDir = path.join(root, '.github', 'workflows');
  if (!fs.existsSync(wfDir)) {
    return { run: () => ({ ok: false, note: '.github/workflows не найден рядом с ' + root }) };
  }
  const files = fs
    .readdirSync(wfDir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => path.join('.github', 'workflows', f));
  if (!files.length) {
    return {
      run: () => ({
        ok: false,
        note: 'в .github/workflows нет .yml — проверять нечего, это не зелёный',
      }),
    };
  }
  // -shellcheck= -pyflakes=: детерминизм локально/CI, без зависимости от PATH.
  // Явные файлы: actionlint без git-репозитория сам проект не находит.
  return { cmd: bin, args: ['-shellcheck=', '-pyflakes=', ...files], cwd: root };
}

function gitleaksStep() {
  const bin = findGateTool('gitleaks');
  if (!bin) return gateToolFail('gitleaks не установлен (нет в .tools и PATH)');
  if (!gateToolVersionOk('gitleaks', bin)) {
    return gateToolFail(
      'gitleaks',
      'gitleaks чужая версия (нужна ' + GATE_TOOL_VERSIONS.gitleaks + '): ' + bin,
    );
  }
  const root = REPO_ROOT || APP_ROOT;
  const config = path.join(root, '.gitleaks.toml');
  // git-история, если репозиторий есть; иначе честный dir-скан файлов
  // (detect/protect deprecated с 8.19). --redact всегда: секреты не печатаем.
  const verb = fs.existsSync(path.join(root, '.git')) ? 'git' : 'dir';
  const args = [verb, '--redact', '--no-banner'];
  if (fs.existsSync(config)) args.push('--config', config);
  // Фаза32: цель '.' при cwd=root — иначе fingerprint в .gitleaksignore
  // (относительные пути) не совпадают с абсолютными путями находок.
  args.push('.');
  return { cmd: bin, args, cwd: root };
}

// MAXC2-230: Electron freshness — EOL/протухшая таблица = красный
// гейт с действием, релиз на устаревшем Electron не проходит.
// DEL-H1: неклассифицированный дубль-id в renderer — тоже красный.
function maxnextStep() {
  return {
    run: () => {
      const g = require('./maxnext-gates230.cjs');
      const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
      const ver = pkg.devDependencies?.electron || '';
      const today = new Date().toISOString().slice(0, 10);
      const fresh = g.electronFreshness(ver, g.ELECTRON_TABLE, today);
      if (!fresh.ok) {
        return { ok: false, note: fresh.reason + ' — действие: ' + fresh.action };
      }
      const html = fs.readFileSync(path.join(APP_ROOT, 'renderer', 'index.html'), 'utf8');
      const dup = g.auditDuplicateIds(html);
      if (dup.unclassified.length) {
        return {
          ok: false,
          note: 'дубль-id без классификации веток: ' + dup.unclassified.join(', '),
        };
      }
      return {
        ok: true,
        note: 'Electron ' + ver + ' поддерживается, дубль-id классифицированы',
      };
    },
  };
}
const prepackageStep = () => {
  const step = require('./prepackage-gate230.cjs').prepackageStep(
    APP_ROOT,
    process.env,
    process.argv,
  );
  if (step?.cmd) return { ...step, capture: true, captureKind: 'internal-skip' };
  return step;
};
const STEPS = [
  ['biome', biomeStep],
  ['electron-freshness', maxnextStep],
  ['unit', unitStep],
  ['e2e-tests', e2eStep],
  ['root-version-mirror', rootVersionMirrorStep],
  ['pack-completeness', packStep],
  ['pack-nft-trace', packNftStep], // П24Q-1278
  ['widget-drag', widgetDragStep], // П24X-230
  ['widget-layout', widgetLayoutStep], // П24AA-230
  ['season-rating', seasonRatingStep], // П24AF-230
  ['asar-scan', asarScanStep],
  ['pstat230', pstat230Step],
  ['csp-hash', cspHashStep], // П25DB-RG03
  ['ideas-selftest', ideasSelftestStep],
  ['offline-assets', offlineAssetsStep],
  ['actionlint', actionlintStep],
  ['gitleaks', gitleaksStep],
  ['prepackage', prepackageStep],
];

function fmtSec(ms) {
  return (ms / 1000).toFixed(1) + ' c';
}

function main() {
  const unknownArgs = process.argv.slice(2).filter((a) => !a.startsWith('--prepackage-files=')); // DH1446D16-ZEG11
  if (unknownArgs.length) {
    console.error(
      'usage: node tools/gates.cjs [--prepackage-files=a,b] — неизвестные аргументы: ' +
        unknownArgs.join(' '),
    );
    process.exit(2);
  }
  const results = [];
  const started = Date.now();
  for (const [name, make] of STEPS) {
    // ПIC10-230: бросающий make() — FAIL этого шага, остальные шаги видны
    // (шапка обещает полную картину за один прогон).
    let step;
    try {
      step = make();
    } catch (e) {
      console.log('[gates] FAIL ' + name + ' make: ' + String(e?.message || e));
      results.push({ name, status: 'FAIL', ms: 0, note: 'make() бросил' });
      continue;
    }
    if (!step || typeof step !== 'object') {
      results.push({ name, status: 'FAIL', ms: 0, note: 'make() вернул не шаг' });
      continue;
    }
    if (step.skip) {
      console.log('[gates] SKIP ' + name + ': ' + step.skip);
      results.push({ name, status: 'SKIP', ms: 0, note: step.skip });
      continue;
    }
    const t0 = Date.now();
    if (typeof step.run === 'function') {
      let verdict;
      try {
        verdict = step.run();
      } catch (e) {
        verdict = { ok: false, note: String(e?.message || e) };
      }
      const msRun = Date.now() - t0;
      console.log(
        '[gates] ' +
          (verdict.ok ? 'OK  ' : 'FAIL') +
          ' ' +
          name +
          ' за ' +
          fmtSec(msRun) +
          (verdict.note ? ' (' + verdict.note + ')' : ''),
      );
      results.push({
        name,
        status: verdict.ok ? 'OK' : 'FAIL',
        ms: msRun,
        note: verdict.note || '',
      });
      continue;
    }
    console.log('[gates] RUN  ' + name + ': ' + step.cmd + ' ' + step.args.join(' '));
    // ПDT7-230: .cmd/.bat на Windows spawn'ится только через shell
    // (иначе EINVAL); аргументы шагов — внутренние пути/флаги.
    const needsShell = spawnNeedsShell(step.cmd);
    const res = step.capture
      ? spawnSync(step.cmd, step.args, {
          cwd: step.cwd,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          timeout: 900000,
          shell: needsShell,
        })
      : spawnSync(step.cmd, step.args, {
          cwd: step.cwd,
          stdio: 'inherit',
          timeout: 900000,
          shell: needsShell,
        });
    const ms = Date.now() - t0;
    let ok = res.status === 0;
    let note = '';
    // ПDB18-230: причина spawn-сбоя (timeout/ENOBUFS/ENOENT) не теряется:
    // раньше status=null выглядел как обычный FAIL тестов и диагноз
    // красного гейта начинался с гипотез вместо первой строки лога.
    if (res.error || res.signal) {
      ok = false;
      note = 'spawn: ' + (res.error ? res.error.code || res.error.message : 'signal ' + res.signal);
      console.log('[gates] FAIL ' + name + ' ' + note);
    }
    if (step.capture) {
      const out = (res.stdout || '') + (res.stderr || '');
      process.stdout.write(out);
      if (step.captureKind === 'internal-skip') {
        note = internalSkipNote(name, out);
        if (note) {
          // П25CR-QE11: не предупреждение при зелёном — шаг красный.
          ok = false;
          console.log('[gates] FAIL ' + name + ': ' + note);
        }
      } else {
        const tap = parseUnitTap(out);
        note = unitTapNote(tap);
        if (!tap.ok) {
          ok = false;
          console.log('[gates] FAIL ' + note);
        } else if (note) {
          console.log('[gates] ' + note);
        }
      }
    }
    console.log('[gates] ' + (ok ? 'OK  ' : 'FAIL') + ' ' + name + ' за ' + fmtSec(ms));
    results.push({ name, status: ok ? 'OK' : 'FAIL', ms, note });
  }
  const totalMs = Date.now() - started;
  console.log('[gates] ---- итог ----');
  for (const r of results) {
    const time = r.status === 'SKIP' ? '—' : fmtSec(r.ms);
    console.log(
      '[gates] ' +
        r.status.padEnd(4) +
        ' ' +
        r.name.padEnd(18) +
        ' ' +
        time +
        (r.note ? ' (' + r.note + ')' : ''),
    );
  }
  const { failed, skipped } = gatesVerdict(results);
  console.log(
    '[gates] общее время: ' +
      fmtSec(totalMs) +
      '; упало: ' +
      failed.length +
      '; пропущено (честно, не проверено): ' +
      (skipped.length ? skipped.map((r) => r.name).join(', ') : 'нет'),
  );
  process.exit(failed.length || skipped.length ? 1 : 0);
}

if (require.main === module) main();

function spawnNeedsShell(cmd, platform) {
  return (platform || process.platform) === 'win32' && /\.(cmd|bat)$/i.test(cmd || '');
}

module.exports = {
  spawnNeedsShell,
  onPath,
  findBiome,
  biomeStep,
  unitStep,
  e2eStep,
  isAppMirrorRoot,
  parseUnitTap,
  unitTapNote,
  gatesVerdict,
  rootVersionMirrorCheck,
  rootVersionMirrorStep,
  prepackageStep,
  pstat230Step,
  parseInternalSkips,
  internalSkipNote,
  gateToolFail,
  versionTokenOk,
  actionlintStep,
  gitleaksStep,
  findGateTool,
  GATE_TOOL_VERSIONS,
  UNIT_SKIP_ALLOWLIST,
  APP_ROOT,
  REPO_ROOT,
};
