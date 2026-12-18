'use strict';
/*
 * test-prepackage-check-230.cjs — тесты механического гейта профилактики
 * prepackage-check.cjs на фикстурах в /tmp (реальное дерево не трогается).
 * Обязательные случаи: чистый пакет PASS, модуль >600 FAIL, пустой catch
 * FAIL, require без build.files FAIL, отсутствующий proof FAIL. Плюс:
 * sha proof, неизвестный ID, known-duplicate, biome SKIP без бинаря,
 * main.js ratchet вверх/вниз, пустой список файлов, biome из любого cwd
 * (предок проекта с root-конфигом не даёт nested root configuration),
 * область require-build-files: tools/** и hidden_files proof — явный SKIP
 * с причиной, корень src-build/renderer/совпадение с build.files и
 * !-исключённая цель — по-прежнему FAIL (урок diagnostics.js, 2.2.6).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const GATE = path.join(__dirname, 'prepackage-check.cjs');
let pass = 0;
let fail = 0;

function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`[PASS] ${name}`);
  } else {
    fail++;
    console.log(`[FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function runGate(args, cwd) {
  const run = spawnSync(process.execPath, [GATE, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return { status: run.status, out: `${run.stdout || ''}${run.stderr || ''}` };
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prepackage-230-'));
try {
  const pkgDir = path.join(root, 'pkg');
  const packageJson = path.join(pkgDir, 'package.json');
  const registry = path.join(root, 'front-registry-230.json');
  const proofName = 'test-frontZZ-residual-230.js';
  const proofPath = path.join(root, proofName);
  write(proofPath, "'use strict';\nconsole.log('proof ZZ');\n");
  write(
    registry,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        entries: [
          {
            registryId: 'ZZ',
            frontId: 'ZZ',
            proof: proofName,
            proofSha256: sha256(proofPath),
            status: 'open',
            knownOf: null,
          },
          {
            registryId: 'ZY~2',
            frontId: 'ZY',
            proof: null,
            proofSha256: null,
            status: 'known-duplicate',
            knownOf: 'ZY',
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  write(
    packageJson,
    `${JSON.stringify(
      {
        name: 'fixture',
        version: '2.3.0',
        main: 'main.js',
        build: {
          files: [
            'main.js',
            'app.js',
            'helper.js',
            'big.js',
            'swallow.js',
            'globbed/*.js',
            '!**/*.test.js',
          ],
        },
      },
      null,
      2,
    )}\n`,
  );
  const helper = path.join(pkgDir, 'helper.js');
  write(helper, "'use strict';\nmodule.exports = 1;\n");
  const app = path.join(pkgDir, 'app.js');
  write(app, "'use strict';\nconst helper = require('./helper.js');\nconsole.log(helper);\n");
  const base = ['--package-json', packageJson, '--registry', registry];

  /* 1. Чистый пакет: PASS, exit 0, FAIL=0 (SKIP ручного чеклиста честно есть). */
  let r = runGate([...base, '--id', 'ZZ', '--files', app]);
  check('clean package exit 0', r.status === 0, `exit=${r.status}\n${r.out}`);
  check('clean package FAIL=0', /ИТОГ: PASS=\d+ FAIL=0 /.test(r.out), r.out);
  check('clean: require в build.files PASS', r.out.includes('[PASS] require-build-files'), r.out);
  check('clean: proof sha PASS', r.out.includes('[PASS] proof'), r.out);
  check('clean: SKIP печатается явно', r.out.includes('[SKIP] manual-checklist'), r.out);

  /* 2. Модуль >600 строк: FAIL. */
  const big = path.join(pkgDir, 'big.js');
  const bigLines = ["'use strict';"];
  for (let i = 0; i < 620; i++) bigLines.push(`console.log(${i});`);
  write(big, `${bigLines.join('\n')}\n`);
  r = runGate([...base, '--id', 'ZZ', '--files', big]);
  check('module >600 exit 1', r.status === 1, `exit=${r.status}`);
  check('module >600 FAIL module-size', r.out.includes('[FAIL] module-size'), r.out);

  /* 3. Пустой catch: FAIL (блочный и .catch(() => {})). */
  const swallow = path.join(pkgDir, 'swallow.js');
  write(
    swallow,
    [
      "'use strict';",
      'function f() {',
      '  try {',
      '    throw new Error("x");',
      '  } catch (_e) {}',
      '}',
      'Promise.resolve().catch(() => {});',
      'f();',
      '',
    ].join('\n'),
  );
  r = runGate([...base, '--id', 'ZZ', '--files', swallow]);
  check('empty catch exit 1', r.status === 1, `exit=${r.status}`);
  check('empty catch FAIL с строками', /\[FAIL\] empty-catch.*строках 5, 7/.test(r.out), r.out);

  /* 3b. catch с noteSwallowed и catch в строке — не пустой, не FAIL. */
  const noted = path.join(pkgDir, 'globbed', 'noted.js');
  write(
    noted,
    [
      "'use strict';",
      "const label = 'catch {} в строке не код';",
      'function noteSwallowed(_e) {}',
      'try {',
      '  throw new Error(label);',
      '} catch (e) {',
      '  noteSwallowed(e);',
      '}',
      '',
    ].join('\n'),
  );
  r = runGate([...base, '--id', 'ZZ', '--files', noted]);
  check('noteSwallowed catch не FAIL', r.status === 0 && !r.out.includes('[FAIL]'), r.out);

  /* 4. require без build.files: FAIL (урок diagnostics.js / 2.2.6). */
  const extra = path.join(pkgDir, 'extra.js');
  write(extra, "'use strict';\nmodule.exports = 2;\n");
  const needy = path.join(pkgDir, 'globbed', 'needy.js');
  write(needy, "'use strict';\nconst extra = require('../extra.js');\nconsole.log(extra);\n");
  r = runGate([...base, '--id', 'ZZ', '--files', needy]);
  check('require без build.files exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'require без build.files FAIL',
    r.out.includes('[FAIL] require-build-files') && r.out.includes('нет в build.files'),
    r.out,
  );

  /* 5. Отсутствующий proof: FAIL. */
  r = runGate([
    ...base,
    '--proof',
    path.join(root, 'test-frontQQ-residual-230.js'),
    '--files',
    app,
  ]);
  check('missing proof exit 1', r.status === 1, `exit=${r.status}`);
  check('missing proof FAIL', r.out.includes('[FAIL] proof'), r.out);

  /* 6. Proof перезаписан после регистрации (sha mismatch): FAIL. */
  write(proofPath, "'use strict';\nconsole.log('proof ZZ изменён');\n");
  r = runGate([...base, '--id', 'ZZ', '--files', app]);
  check('proof sha mismatch exit 1', r.status === 1, `exit=${r.status}`);
  check('proof sha mismatch FAIL', r.out.includes('sha256 proof не совпадает'), r.out);
  write(proofPath, "'use strict';\nconsole.log('proof ZZ');\n");

  /* 7. Неизвестный ID и known-duplicate: FAIL. */
  r = runGate([...base, '--id', 'QQ', '--files', app]);
  check('unknown ID FAIL', r.status === 1 && r.out.includes('[FAIL] registry-id'), r.out);
  r = runGate([...base, '--id', 'ZY~2', '--files', app]);
  check('known-duplicate FAIL', r.status === 1 && r.out.includes('known-duplicate'), r.out);

  /* 8. Biome без бинаря: явный SKIP, не false-green и не FAIL сам по себе. */
  r = runGate([...base, '--id', 'ZZ', '--biome', path.join(root, 'no-such-biome'), '--files', app]);
  check('biome missing exit 0 при чистом пакете', r.status === 0, `exit=${r.status}\n${r.out}`);
  check(
    'biome missing явный SKIP',
    r.out.includes('[SKIP] biome') && r.out.includes('не зелёный'),
    r.out,
  );

  /* 9. main.js ratchet: вырос — FAIL, не вырос — PASS, нет файла — SKIP. */
  const mainJs = path.join(pkgDir, 'main.js');
  write(mainJs, `'use strict';\n${'console.log(1);\n'.repeat(9)}`);
  const ratchet = path.join(root, 'main-ratchet.json');
  write(ratchet, `${JSON.stringify({ mainJsLines: 5 })}\n`);
  r = runGate([...base, '--id', 'ZZ', '--ratchet', ratchet, '--files', mainJs]);
  check(
    'main.js вырос против baseline FAIL',
    r.status === 1 && r.out.includes('[FAIL] main-ratchet'),
    r.out,
  );
  write(ratchet, `${JSON.stringify({ mainJsLines: 20 })}\n`);
  r = runGate([...base, '--id', 'ZZ', '--ratchet', ratchet, '--files', mainJs]);
  check('main.js не вырос PASS', r.status === 0 && r.out.includes('[PASS] main-ratchet'), r.out);
  r = runGate([
    ...base,
    '--id',
    'ZZ',
    '--ratchet',
    path.join(root, 'absent.json'),
    '--files',
    mainJs,
  ]);
  check(
    'main.js без ratchet явный SKIP с числом строк',
    r.out.includes('[SKIP] main-ratchet') && r.out.includes('10 строк'),
    r.out,
  );

  /* 10. Пустой список файлов и отсутствующий изменённый файл: FAIL. */
  r = runGate([...base]);
  check('no files FAIL', r.status === 1 && r.out.includes('[FAIL] files'), r.out);
  r = runGate([...base, '--files', path.join(pkgDir, 'ghost.js')]);
  check('missing changed file FAIL', r.status === 1 && r.out.includes('[FAIL] files-exist'), r.out);

  /* 11. Biome из любого cwd: предок проекта с root biome.json не должен
   * давать nested root configuration (дефект запуска гейта из ~).
   * Чистый файл PASS, файл с biome-ошибкой FAIL — из любого cwd. */
  const projDir = path.join(root, 'proj');
  write(path.join(root, 'biome.json'), '{}\n');
  write(
    path.join(projDir, 'biome.json'),
    `${JSON.stringify(
      {
        linter: {
          enabled: true,
          rules: { preset: 'recommended', correctness: { noUnusedVariables: 'error' } },
        },
      },
      null,
      2,
    )}\n`,
  );
  write(
    path.join(projDir, 'package.json'),
    `${JSON.stringify(
      { name: 'fixture-proj', version: '2.3.0', build: { files: ['ok.js', 'bad.js'] } },
      null,
      2,
    )}\n`,
  );
  const okJs = path.join(projDir, 'ok.js');
  write(okJs, 'console.log("ok");\n');
  const badJs = path.join(projDir, 'bad.js');
  write(badJs, 'const unusedVar = 1;\n');
  // Фаза36 C: собственное дерево первым (releases: src/node_modules,
  // живое: src-build/node_modules) — сосед exe-v2 только fallback.
  // Раньше в CI без sibling-symlink (coverage-job) бинарь не находился,
  // --biome не передавался и 6 проверок падали при зелёном unit.
  // Ф56K: на Windows .bin/biome без расширения spawnSync не запускает
  // (ENOENT release-build #2) — первым настоящий biome.exe.
  const biomeBin = [
    ...(process.platform === 'win32'
      ? ['cli-win32-x64', 'cli-win32-arm64'].map((pkg) =>
          path.resolve(__dirname, '..', 'node_modules', '@biomejs', pkg, 'biome.exe'),
        )
      : []),
    path.resolve(
      __dirname,
      '..',
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'biome.cmd' : 'biome',
    ),
    path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      'blitz-stats-exe-v2',
      'src-build',
      'node_modules',
      '.bin',
      'biome',
    ),
  ].find((c) => fs.existsSync(c));
  const projBase = [
    '--package-json',
    path.join(projDir, 'package.json'),
    '--registry',
    registry,
    '--id',
    'ZZ',
  ];
  if (biomeBin) projBase.push('--biome', biomeBin);
  for (const [label, cwd] of [
    ['предок с root-конфигом', root],
    ['корень проекта', projDir],
    ['tmpdir', os.tmpdir()],
  ]) {
    r = runGate([...projBase, '--files', okJs], cwd);
    check(
      `biome чистый PASS из cwd=${label}`,
      r.status === 0 && r.out.includes('[PASS] biome') && !r.out.includes('nested root'),
      `exit=${r.status}\n${r.out}`,
    );
    r = runGate([...projBase, '--files', badJs], cwd);
    check(
      `biome-ошибка FAIL из cwd=${label}`,
      r.status === 1 &&
        r.out.includes('[FAIL] biome') &&
        r.out.includes('unusedVar') &&
        !r.out.includes('nested root'),
      `exit=${r.status}\n${r.out}`,
    );
  }
  /* 12. Область require-build-files (ложный FAIL p7-asar-scan): tools/**
   * и hidden_files proof не пакетируются — явный SKIP с причиной и списком
   * require, не FAIL и не молча зелёный. */
  const toolLib = path.join(pkgDir, 'tools', 'p7-lib.cjs');
  write(toolLib, "'use strict';\nmodule.exports = 3;\n");
  const toolScan = path.join(pkgDir, 'tools', 'p7-asar-scan.cjs');
  write(toolScan, "'use strict';\nconst lib = require('./p7-lib.cjs');\nconsole.log(lib);\n");
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', `${toolScan},${toolLib}`]);
  check(
    'tools require соседнего инструмента не FAIL',
    r.status === 0 && !r.out.includes('[FAIL]'),
    r.out,
  );
  check(
    'tools явный SKIP: причина tools/** и сам require видны',
    /\[SKIP\] require-build-files — p7-asar-scan\.cjs: tools\/\*\*.*\(\.\/p7-lib\.cjs\)/.test(
      r.out,
    ),
    r.out,
  );
  check(
    'tools без require тоже явный SKIP, не молча зелёный',
    r.out.includes('[SKIP] require-build-files — p7-lib.cjs: tools/**'),
    r.out,
  );
  const proofHelper = path.join(root, 'hidden_files', 'proof-helper.cjs');
  write(proofHelper, "'use strict';\nmodule.exports = 4;\n");
  const proofTool = path.join(root, 'hidden_files', 'proof-tool.cjs');
  write(proofTool, "'use strict';\nconst h = require('./proof-helper.cjs');\nconsole.log(h);\n");
  const residual = path.join(root, 'hidden_files', 'test-frontQQ-residual-230.js');
  write(residual, "'use strict';\nconst h = require('./proof-helper.cjs');\nconsole.log(h);\n");
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', `${proofTool},${residual}`]);
  check('hidden_files proof require не FAIL', r.status === 0 && !r.out.includes('[FAIL]'), r.out);
  check(
    'hidden_files явный SKIP с причиной',
    r.out.includes('[SKIP] require-build-files — proof-tool.cjs: hidden_files'),
    r.out,
  );
  check(
    'hidden_files residual-proof явный SKIP, не молча',
    r.out.includes('[SKIP] require-build-files — test-frontQQ-residual-230.js: hidden_files'),
    r.out,
  );

  /* 13. Негативный контроль: пакетируемый код с require мимо build.files
   * по-прежнему FAIL — корень src-build (даже до записи самого модуля в
   * build.files), renderer/** и цель, исключённая !-паттерном. */
  const rootHelper = path.join(pkgDir, 'missing-helper.js');
  write(rootHelper, "'use strict';\nmodule.exports = 5;\n");
  const rootNeedy = path.join(pkgDir, 'needy-root.js');
  write(rootNeedy, "'use strict';\nconst h = require('./missing-helper.js');\nconsole.log(h);\n");
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', rootNeedy]);
  check('корень src-build require мимо build.files exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'корень src-build FAIL нет в build.files (урок 2.2.6)',
    r.out.includes(
      '[FAIL] require-build-files — needy-root.js: ./missing-helper.js (нет в build.files',
    ),
    r.out,
  );
  const view = path.join(pkgDir, 'renderer', 'view.js');
  write(view, "'use strict';\nconst extra = require('../extra.js');\nconsole.log(extra);\n");
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', view]);
  check('renderer require мимо build.files exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'renderer FAIL нет в build.files',
    r.out.includes('[FAIL] require-build-files — view.js: ../extra.js (нет в build.files'),
    r.out,
  );
  const skipTest = path.join(pkgDir, 'globbed', 'skip.test.js');
  write(skipTest, "'use strict';\nmodule.exports = 6;\n");
  const usesSkip = path.join(pkgDir, 'uses-skip.js');
  write(usesSkip, "'use strict';\nconst t = require('./globbed/skip.test.js');\nconsole.log(t);\n");
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', usesSkip]);
  check('цель под !-паттерном exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'цель под !-паттерном FAIL, широкий glob не спасает',
    r.out.includes('[FAIL] require-build-files — uses-skip.js: ./globbed/skip.test.js'),
    r.out,
  );

  /* 14. Исключение tools/** не лазейка: инструмент, явно попавший в
   * build.files, пакетируется и проверяется как обычный код. */
  const pkg2Dir = path.join(root, 'pkg2');
  write(
    path.join(pkg2Dir, 'package.json'),
    `${JSON.stringify({ name: 'fixture2', build: { files: ['tools/shipped.cjs'] } }, null, 2)}\n`,
  );
  write(path.join(pkg2Dir, 'tools', 'p7-lib.cjs'), "'use strict';\nmodule.exports = 7;\n");
  const shippedTool = path.join(pkg2Dir, 'tools', 'shipped.cjs');
  write(shippedTool, "'use strict';\nconst lib = require('./p7-lib.cjs');\nconsole.log(lib);\n");
  r = runGate([
    '--no-biome',
    '--package-json',
    path.join(pkg2Dir, 'package.json'),
    '--registry',
    registry,
    '--id',
    'ZZ',
    '--files',
    shippedTool,
  ]);
  check('tools в build.files проверяется: exit 1', r.status === 1, `exit=${r.status}\n${r.out}`);
  check(
    'tools в build.files FAIL нет в build.files у соседа',
    r.out.includes('[FAIL] require-build-files — shipped.cjs: ./p7-lib.cjs (нет в build.files'),
    r.out,
  );
  /* 15. Ремонт LU-MF: текст require( внутри template/строки — данные
   * (генерируемый proof-скелет), не динамический require; настоящий
   * require(`./x${y}`) и lazyRequire(нелитерал) по-прежнему FAIL, а
   * lazyRequire('./x.js') проверяется по build.files как require. */
  const gen = path.join(pkgDir, 'gen.js');
  write(
    gen,
    [
      "'use strict';",
      'function skeleton(fp) {',
      '  return `// proof ${fp}',
      "const M = require(path.join(SRC, 'ai-monitoring230.js'));",
      'process.exit(0);',
      '`;',
      '}',
      "const label = 'require(foo) в строке не код';",
      'console.log(skeleton, label);',
      '',
    ].join('\n'),
  );
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', gen]);
  check('template/строка с require( не FAIL', r.status === 0 && !r.out.includes('[FAIL]'), r.out);
  const lazy = path.join(pkgDir, 'lazy.js');
  write(
    lazy,
    [
      "'use strict';",
      'function lazyRequire(modulePath) {',
      '  let mod = null;',
      '  return () => { if (!mod) mod = require(modulePath); return mod; };',
      '}',
      "const helper = lazyRequire('./helper.js');",
      'console.log(helper);',
      '',
    ].join('\n'),
  );
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', lazy]);
  check(
    'lazyRequire литерал в build.files не FAIL',
    r.status === 0 && !r.out.includes('[FAIL]'),
    r.out,
  );
  const lazyMissing = path.join(pkgDir, 'lazy-missing.js');
  write(
    lazyMissing,
    "'use strict';\nconst extra = lazyRequire('./extra.js');\nconsole.log(extra);\n",
  );
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', lazyMissing]);
  check('lazyRequire мимо build.files exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'lazyRequire мимо build.files FAIL',
    r.out.includes('[FAIL] require-build-files — lazy-missing.js: ./extra.js (нет в build.files'),
    r.out,
  );
  const lazyDyn = path.join(pkgDir, 'lazy-dyn.js');
  write(
    lazyDyn,
    "'use strict';\nconst name = './helper.js';\nconst h = lazyRequire(name);\nconsole.log(h);\n",
  );
  r = runGate([...base, '--no-biome', '--id', 'ZZ', '--files', lazyDyn]);
  check('lazyRequire нелитерал exit 1', r.status === 1, `exit=${r.status}`);
  check(
    'lazyRequire нелитерал FAIL dynamic',
    r.out.includes('динамический require/import нельзя проверить'),
    r.out,
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`ИТОГ ТЕСТОВ: PASS=${pass} FAIL=${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
