// gates.cjs — С1 (2.2.9): все локальные гейты одной командой до пуша.
// Запуск: npm run gates   (или node tools/gates.cjs)
// Шаги: biome -> unit (node --test tools/*.test.cjs, включая ratchet С4
// и catch-ratchet ПКАТЧ230: пустые catch только вниз)
// и пакет П7 p7-*.test.cjs) -> e2e-tests (tests/tank-3d-exe.cjs)
// -> pack-completeness -> asar-scan (П7 п.100)
// -> actionlint -> gitleaks. Полный go/no-go: node tools/p7-go-no-go.cjs --full
// Отсутствующий инструмент НЕ маскируется под успех: шаг печатается как
// SKIP с причиной и ВАЛИТ прогон (exit 1) — SKIP не равен зелёному гейту.
// Красный шаг не останавливает остальные: видна вся картина за один прогон,
// exit code = 1, если хоть один шаг упал. Время каждого шага и общее —
// в итоговой таблице (критерий С1: замер записан, а не оценён).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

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

function onPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const cand = path.join(dir, name + ext);
      if (fs.existsSync(cand)) return cand;
    }
  }
  return null;
}

function findBiome() {
  if (process.env.BIOME_BIN) {
    // BIOME_BIN исполняется как есть — принимаем только существующий файл
    // с именем biome*, а не произвольный путь из окружения.
    const cand = path.resolve(process.env.BIOME_BIN);
    if (fs.existsSync(cand) && /^biome(\.exe|\.cmd)?$/.test(path.basename(cand))) return cand;
    console.log('[gates] BIOME_BIN отклонён (не biome-бинарь): ' + process.env.BIOME_BIN);
  }
  const binName = process.platform === 'win32' ? 'biome.cmd' : 'biome';
  const roots = [REPO_ROOT, APP_ROOT].filter(Boolean);
  for (const root of roots) {
    const cand = path.join(root, 'node_modules', '.bin', binName);
    if (fs.existsSync(cand)) return cand;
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

function unitStep() {
  const tests = fs
    .readdirSync(__dirname)
    .filter((name) => name.endsWith('.test.cjs'))
    .sort()
    .map((name) => path.join('tools', name));
  if (!tests.length) return { skip: 'tools/*.test.cjs не найдены' };
  return { cmd: process.execPath, args: ['--test', ...tests], cwd: APP_ROOT };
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
  return { cmd: process.execPath, args: [entry], cwd: APP_ROOT };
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

function asarScanStep() {
  return {
    cmd: process.execPath,
    args: [path.join('tools', 'p7-asar-scan.cjs')],
    cwd: APP_ROOT,
  };
}

function actionlintStep() {
  const bin = onPath('actionlint');
  if (!bin) return { skip: 'actionlint не установлен на этой машине (PATH)' };
  const root = REPO_ROOT || APP_ROOT;
  if (!fs.existsSync(path.join(root, '.github', 'workflows'))) {
    return { skip: '.github/workflows рядом не найден — проверять нечего' };
  }
  return { cmd: bin, args: [], cwd: root };
}

function gitleaksStep() {
  const bin = onPath('gitleaks');
  if (!bin) return { skip: 'gitleaks не установлен на этой машине (PATH)' };
  const root = REPO_ROOT || APP_ROOT;
  const args = ['detect', '--redact', '--no-banner', '--source', root];
  const config = path.join(root, '.gitleaks.toml');
  if (fs.existsSync(config)) args.push('--config', config);
  return { cmd: bin, args, cwd: root };
}

const STEPS = [
  ['biome', biomeStep],
  ['unit', unitStep],
  ['e2e-tests', e2eStep],
  ['pack-completeness', packStep],
  ['asar-scan', asarScanStep],
  ['actionlint', actionlintStep],
  ['gitleaks', gitleaksStep],
];

function fmtSec(ms) {
  return (ms / 1000).toFixed(1) + ' c';
}

function main() {
  const results = [];
  const started = Date.now();
  for (const [name, make] of STEPS) {
    const step = make();
    if (step.skip) {
      console.log('[gates] SKIP ' + name + ': ' + step.skip);
      results.push({ name, status: 'SKIP', ms: 0, note: step.skip });
      continue;
    }
    console.log('[gates] RUN  ' + name + ': ' + step.cmd + ' ' + step.args.join(' '));
    const t0 = Date.now();
    const res = spawnSync(step.cmd, step.args, {
      cwd: step.cwd,
      stdio: 'inherit',
      timeout: 900000,
    });
    const ms = Date.now() - t0;
    const ok = res.status === 0;
    console.log('[gates] ' + (ok ? 'OK  ' : 'FAIL') + ' ' + name + ' за ' + fmtSec(ms));
    results.push({ name, status: ok ? 'OK' : 'FAIL', ms, note: '' });
  }
  const totalMs = Date.now() - started;
  console.log('[gates] ---- итог ----');
  for (const r of results) {
    const time = r.status === 'SKIP' ? '—' : fmtSec(r.ms);
    console.log('[gates] ' + r.status.padEnd(4) + ' ' + r.name.padEnd(18) + ' ' + time);
  }
  const failed = results.filter((r) => r.status === 'FAIL');
  const skipped = results.filter((r) => r.status === 'SKIP');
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

module.exports = {
  onPath,
  findBiome,
  biomeStep,
  unitStep,
  e2eStep,
  isAppMirrorRoot,
  APP_ROOT,
  REPO_ROOT,
};
