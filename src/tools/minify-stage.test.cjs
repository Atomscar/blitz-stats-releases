// Blitz Stats — тест п.43: staged-минификация/обфускация не ломает код.
// Копия модулей приложения во временный каталог -> runStage -> каждый
// модуль грузится, экспорты совпадают с исходными, чувствительные
// обфусцированы, суммарный размер меньше исходного.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
let MinifyStage = null;
try {
  MinifyStage = requireHere('./minify-stage.js');
} catch {
  MinifyStage = null;
}
const SRC = path.join(__dirname, '..');
// main.js/preload.js требуют Electron — в Node не грузятся ни до, ни
// после; проверяем синтаксис через new Function вместо require.
const ELECTRON_ONLY = new Set(['main.js', 'preload.js']);

const hasTerser = !!MinifyStage;
test('п.43 staged: все модули грузятся, экспорты те же, размер меньше', {
  skip: !hasTerser && 'нет terser (npm ci в src)',
}, async () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-minify-'));
  try {
    fs.mkdirSync(path.join(stage, 'renderer'));
    const files = MinifyStage.stageJsFiles(SRC);
    assert.ok(files.length >= 30, 'модулей: ' + files.length);
    for (const f of files) fs.copyFileSync(path.join(SRC, f), path.join(stage, f));
    fs.copyFileSync(
      path.join(SRC, 'blitzkit-averages.json'),
      path.join(stage, 'blitzkit-averages.json'),
    );
    // Harness: staged-модули требуют внешние зависимости поставки
    // (builder-util-runtime и др.) — в реальном пакете node_modules
    // рядом, в /tmp без симлинка require падает не по вине минификации.
    fs.symlinkSync(path.join(SRC, 'node_modules'), path.join(stage, 'node_modules'), 'junction');
    const before = {};
    for (const f of files) {
      // renderer/*.js — браузерные IIFE/UMD (window.*), в Node не грузятся;
      // для них ниже только проверка синтаксиса staged-копии.
      if (ELECTRON_ONLY.has(f) || f.startsWith('renderer/')) continue;
      before[f] = Object.keys(requireHere(path.join(SRC, f))).sort();
    }
    const report = await MinifyStage.runStage(stage);
    let totalBefore = 0;
    let totalAfter = 0;
    for (const f of files) {
      totalBefore += report[f].before;
      totalAfter += report[f].after;
      const code = fs.readFileSync(path.join(stage, f), 'utf8');
      assert.doesNotThrow(() => new Function('require', 'module', 'exports', code), f); // nosemgrep: blitz-no-eval blitz-new-function -- тест: только проверка синтаксиса
      if (ELECTRON_ONLY.has(f) || f.startsWith('renderer/')) continue;
      const staged = requireHere(path.join(stage, f));
      assert.deepEqual(Object.keys(staged).sort(), before[f], 'экспорты ' + f);
    }
    for (const f of MinifyStage.SENSITIVE) {
      assert.equal(report[f].obfuscated, true, f + ' обфусцирован');
    }
    assert.ok(totalAfter < totalBefore, totalBefore + ' -> ' + totalAfter);
    // функциональная проверка обфусцированного модуля, а не только загрузка
    const trial = requireHere(path.join(stage, 'trial-state-machine.js'));
    assert.ok(Object.values(trial).some((v) => typeof v === 'function'));
    const a3 = requireHere(path.join(stage, 'section-a3.js'));
    assert.equal(a3.penChance({ penetration: 200, armor: 200 }).chancePct, 50);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
});

// ocr-worker-entry.js — не модуль с экспортами, а вход worker_threads
// воркера tesseract (workerPath в ocr-utility.js): worker-script сразу
// зовёт parentPort.on('message'). Require из главного потока раньше
// падал на null.on внутри tesseract ещё ДО минификации (before-цикл
// теста выше) и патчил Module._resolveFilename на весь процесс.
// Guard по parentPort в самом входе: главный поток — честный no-op без
// патча, настоящий воркер грузит worker-script как раньше. Минификация
// входу не вредит (литеральный путь и '-lstm' алиас сохраняются),
// поэтому исключения из стадии и SENSITIVE ему не нужны: секретов в
// файле нет, обфускация только прятала бы путь воркера.
test('ocr-worker-entry: главный поток — no-op, воркер жив, minify сохраняет алиас', {
  skip: !hasTerser && 'нет terser (npm ci в src)',
}, async () => {
  const entry = path.join(SRC, 'ocr-worker-entry.js');
  const { execFileSync } = require('node:child_process');
  const probe =
    'const M=require("node:module");const before=M._resolveFilename;' +
    'const e=require(' +
    JSON.stringify(entry) +
    ');' +
    // BX20: throw вместо выхода процесса — причина видна в stderr
    // дочернего node, а литеральный выход в тестах запрещён.
    'if (Object.keys(e).length) throw new Error("ocr-worker-entry: exports not empty");' +
    'if (M._resolveFilename!==before) throw new Error("ocr-worker-entry: resolve patched");';
  execFileSync(process.execPath, ['-e', probe], { timeout: 30000 });

  const { Worker } = require('node:worker_threads');
  const worker = new Worker(entry);
  let workerError = null;
  let workerExit = null;
  worker.on('error', (e) => {
    workerError = e;
  });
  worker.on('exit', (code) => {
    workerExit = code;
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.equal(workerError, null, 'воркер tesseract стартовал без ошибки');
    assert.equal(workerExit, null, 'воркер ждёт сообщений, а не завершился');
  } finally {
    await worker.terminate();
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-ocr-minify-'));
  try {
    const staged = path.join(dir, 'ocr-worker-entry.js');
    fs.copyFileSync(entry, staged);
    const report = await MinifyStage.processJsFile(
      staged,
      MinifyStage.isSensitiveFile('ocr-worker-entry.js'),
    );
    assert.equal(report.obfuscated, false, 'ocr-worker-entry не SENSITIVE');
    const code = fs.readFileSync(staged, 'utf8');
    assert.ok(code.includes('tesseract.js/src/worker-script/node/index.js'), 'путь воркера цел');
    assert.ok(code.includes('-lstm'), 'алиас legacy->LSTM цел');
    assert.ok(code.includes('node:worker_threads'), 'guard parentPort цел');
    assert.doesNotThrow(() => new Function('require', 'module', 'exports', code)); // nosemgrep: blitz-no-eval blitz-new-function -- тест: только проверка синтаксиса
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ПDT8-230: inline importmap/JSON не минифицируются, module — как модуль', {
  skip: !hasTerser && 'нет terser (npm ci в src)',
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-inline-'));
  try {
    const file = path.join(dir, 'index.html');
    const importmap = '{"imports": {"a": "./a.js"}}';
    fs.writeFileSync(
      file,
      '<script type="importmap">' +
        importmap +
        '</script>' +
        '<script type="application/json">{"x": 1}</script>' +
        '<script type="module">import { x } from "./x.js"; console.log( x );</script>' +
        '<script>const longName = 1; console.log( longName );</script>',
    );
    const report = await MinifyStage.minifyInlineScript(file);
    assert.ok(report, 'inline-скрипты обработаны');
    const out = fs.readFileSync(file, 'utf8');
    assert.ok(out.includes(importmap), 'importmap не тронут');
    assert.ok(out.includes('{"x": 1}'), 'JSON не тронут');
    assert.ok(out.includes('import'), 'module import сохранён');
    assert.ok(!out.includes('console.log( x )'), 'module минифицирован');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
