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
      assert.doesNotThrow(() => new Function('require', 'module', 'exports', code), f); // nosemgrep: blitz-no-eval -- тест: только проверка синтаксиса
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
