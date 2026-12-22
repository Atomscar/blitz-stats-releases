// psoak230.cjs — ПСОАК230 (2.3.0, пакет 7 electron-testing-deep):
// soak 500 симулированных боёв с фиксированным seed через чистые
// модули приложения: сводка сессии (session230), тренд по снимкам,
// CUSUM/Glicko (analytics229 через trend), краш-маркер (stability),
// размер store-JSON. Пороги — tools/psoak230-thresholds.json.
// MemLab: если пакет memlab установлен и доступен — сообщаем версию;
// если нет — честный SKIP в отчёте (heap snapshot-анализ не имитируется
// обычным heapUsed: это разные инструменты, и отчёт это прямо говорит).
// Запуск: node tools/psoak230.cjs [--battles 500] [--seed N] [--json]
//         node --expose-gc tools/psoak230.cjs   (точнее heap)
'use strict';
const fs = require('node:fs');
const { trustedSystemRoot } = require('../system-root232.js'); // П22SYS232
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const Trend = require('../trend.js');
const Session230 = require('../session230.js');
const Stability = require('../stability.js');

const THRESHOLDS_PATH = path.join(__dirname, 'psoak230-thresholds.json');

// Детерминированный RNG (mulberry32): падение воспроизводимо по seed.
function seededRng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function activeHandles() {
  return typeof process.getActiveResourcesInfo === 'function'
    ? process.getActiveResourcesInfo().length
    : null;
}

// ПБК8-230: GDI/USER/HandleCount реального процесса (лимит ~10000:
// Tray/nativeImage/окна без destroy через часы перестают рисоваться).
// Только Windows: GetGuiResources через P/Invoke в PowerShell по
// абсолютному пути; вне Windows — честный null («—»), не 0.
function sampleGuiResources(pid) {
  if (process.platform !== 'win32' || !Number.isInteger(pid) || pid <= 0) return null;
  const psExe =
    trustedSystemRoot(process.env.SystemRoot) + // П22SYS232
    '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const script = [
    "$ErrorActionPreference='Stop';",
    'Add-Type -Namespace BlitzSoak -Name Gui -MemberDefinition \'[DllImport("user32.dll")] public static extern uint GetGuiResources(IntPtr hProcess, uint uiFlags);\';',
    '$p = Get-Process -Id ' + pid + ';',
    '$gdi = [BlitzSoak.Gui]::GetGuiResources($p.Handle, 0);',
    '$user = [BlitzSoak.Gui]::GetGuiResources($p.Handle, 1);',
    "Write-Output ($gdi.ToString() + ' ' + $user.ToString() + ' ' + $p.HandleCount.ToString());",
  ].join(' ');
  const r = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  if (r.error || r.status !== 0) return null;
  const parts = String(r.stdout || '')
    .trim()
    .split(/\s+/)
    .map(Number);
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return null;
  return { gdi: parts[0], user: parts[1], handleCount: parts[2] };
}

function heapUsed() {
  if (typeof global.gc === 'function') global.gc();
  return process.memoryUsage().heapUsed;
}

// Один soak-прогон. Возвращает метрики; вердикт — verdict() по порогам.
function runSoak(opts) {
  const o = opts || {};
  const battles = Number.isInteger(o.battles) && o.battles > 0 ? o.battles : 500;
  const seed = Number.isInteger(o.seed) ? o.seed : 20261212;
  const snapshotEvery =
    Number.isInteger(o.snapshotEveryBattles) && o.snapshotEveryBattles > 0
      ? o.snapshotEveryBattles
      : 10;
  const rng = seededRng(seed);
  const tanks = ['IS-7', 'E 75', 'Object 704', 'T110E5', 'Leopard 1'];
  const sessionBattles = [];
  const snapshots = [];
  const winSeries = [];
  let career = { regularBattles: 29209, wins: 18095, damageDealt: 29209 * 1841 };
  let marker = null;
  const heapBefore = heapUsed();
  const handlesBefore = activeHandles();
  const guiBefore = sampleGuiResources(process.pid);
  const t0 = Date.now();
  const baseTime = 1700000000000;
  let summary = null;
  for (let i = 0; i < battles; i++) {
    const win = rng() < 0.58;
    const damage = Math.round(400 + rng() * 3600);
    sessionBattles.push({
      tank: tanks[Math.floor(rng() * tanks.length)],
      win,
      damage,
      frags: Math.floor(rng() * 5),
      xp: Math.round(300 + rng() * 900),
      credits: Math.round(10000 + rng() * 40000),
      durationSecs: Math.round(120 + rng() * 360),
      survived: rng() < 0.45,
    });
    winSeries.push(win ? 1 : 0);
    career = {
      regularBattles: career.regularBattles + 1,
      wins: career.wins + (win ? 1 : 0),
      damageDealt: career.damageDealt + damage,
    };
    if (i % snapshotEvery === 0 || i === battles - 1) {
      snapshots.push({
        date: '2026-12-' + String(1 + (snapshots.length % 28)).padStart(2, '0'),
        regularBattles: career.regularBattles,
        wins: career.wins,
        damageDealt: career.damageDealt,
      });
      Trend.snapshotDeltas(snapshots);
      summary = Session230.replaySessionSummary(sessionBattles);
      Trend.cusumWinShift(winSeries);
      Trend.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, winSeries.slice(-30));
      marker = Stability.pruneCrashMarker(marker, baseTime + i * 60000);
    }
  }
  const ms = Date.now() - t0;
  const storeJson = JSON.stringify({ career, snapshots, marker, summaryBattles: battles });
  const heapAfter = heapUsed();
  const handlesAfter = activeHandles();
  const guiAfter = sampleGuiResources(process.pid);
  return {
    battles,
    seed,
    ms,
    heapGrowthBytes: Math.max(0, heapAfter - heapBefore),
    heapGcExposed: typeof global.gc === 'function',
    storeBytes: Buffer.byteLength(storeJson),
    snapshots: snapshots.length,
    activeHandlesGrowth:
      handlesBefore == null || handlesAfter == null ? null : handlesAfter - handlesBefore,
    // ПБК8-230: рост GDI/USER/HandleCount за прогон; null вне Windows.
    guiResources:
      guiBefore == null || guiAfter == null
        ? null
        : {
            gdiGrowth: guiAfter.gdi - guiBefore.gdi,
            userGrowth: guiAfter.user - guiBefore.user,
            handleCountGrowth: guiAfter.handleCount - guiBefore.handleCount,
            gdi: guiAfter.gdi,
            user: guiAfter.user,
            handleCount: guiAfter.handleCount,
          },
    finalWinrate:
      summary && summary.winrate != null
        ? summary.winrate
        : Math.round((10000 * winSeries.reduce((a, b) => a + b, 0)) / battles) / 100,
  };
}

function verdict(metrics, thresholds) {
  const rows = [];
  const check = (name, actual, max) => {
    const pass = typeof actual === 'number' && Number.isFinite(actual) && actual <= max;
    rows.push({ name, actual, max, pass });
    return pass;
  };
  let ok = true;
  ok = check('ms', metrics.ms, thresholds.maxMs) && ok;
  ok = check('heapGrowthBytes', metrics.heapGrowthBytes, thresholds.maxHeapGrowthBytes) && ok;
  ok = check('storeBytes', metrics.storeBytes, thresholds.maxStoreBytes) && ok;
  if (metrics.guiResources != null) {
    const maxGui =
      typeof thresholds.maxGuiResourcesGrowth === 'number' ? thresholds.maxGuiResourcesGrowth : 50;
    ok = check('gdiGrowth', metrics.guiResources.gdiGrowth, maxGui) && ok;
    ok = check('userGrowth', metrics.guiResources.userGrowth, maxGui) && ok;
    ok = check('handleCountGrowth', metrics.guiResources.handleCountGrowth, maxGui) && ok;
  }
  if (metrics.activeHandlesGrowth != null) {
    ok =
      check(
        'activeHandlesGrowth',
        metrics.activeHandlesGrowth,
        thresholds.maxActiveHandlesGrowth,
      ) && ok;
  }
  return { ok, rows };
}

// MemLab честно: пакет в зависимостях приложения нет и не добавляем
// ради теста; если окружение его даёт — версия, иначе SKIP с причиной.
function detectMemLab() {
  try {
    const pkgPath = require.resolve('memlab/package.json', { paths: [path.join(__dirname, '..')] });
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return { available: true, version: pkg.version || 'unknown', via: 'node_modules' };
  } catch {
    const r = spawnSync('memlab', ['--version'], { encoding: 'utf8', timeout: 10000 });
    if (!r.error && r.status === 0) {
      return {
        available: true,
        version: String(r.stdout || '')
          .trim()
          .split('\n')[0],
        via: 'PATH',
      };
    }
    return {
      available: false,
      skip: 'memlab не установлен (нет в node_modules и PATH); heap snapshot-анализ не выполнен',
    };
  }
}

function loadThresholds() {
  return JSON.parse(fs.readFileSync(THRESHOLDS_PATH, 'utf8'));
}

function main() {
  const args = process.argv.slice(2);
  const argNum = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? null : Number(args[i + 1]);
  };
  const thresholds = loadThresholds();
  const battles = argNum('--battles') || thresholds.battles;
  const seed = argNum('--seed') || thresholds.seed;
  const metrics = runSoak({
    battles,
    seed,
    snapshotEveryBattles: thresholds.snapshotEveryBattles,
  });
  const v = verdict(metrics, thresholds);
  const memlab = detectMemLab();
  if (args.includes('--json')) {
    console.log(JSON.stringify({ metrics, thresholds, verdict: v, memlab }, null, 2));
  } else {
    console.log(
      'ПСОАК230 soak: battles=' +
        metrics.battles +
        ' seed=' +
        metrics.seed +
        ' ms=' +
        metrics.ms +
        ' heapGrowth=' +
        metrics.heapGrowthBytes +
        ' storeBytes=' +
        metrics.storeBytes +
        ' handlesGrowth=' +
        metrics.activeHandlesGrowth +
        ' gui=' +
        (metrics.guiResources == null
          ? '—(не Windows)'
          : 'GDI+' +
            metrics.guiResources.gdiGrowth +
            '/USER+' +
            metrics.guiResources.userGrowth +
            '/HandleCount+' +
            metrics.guiResources.handleCountGrowth) +
        ' winrate=' +
        metrics.finalWinrate +
        (metrics.heapGcExposed ? ' (gc exposed)' : ' (без --expose-gc, heap шумный)'),
    );
    console.log(
      'MemLab: ' + (memlab.available ? 'доступен ' + memlab.version : 'SKIP — ' + memlab.skip),
    );
    console.log('пороги: ' + (v.ok ? 'OK' : 'НАРУШЕНЫ ' + JSON.stringify(v.rows)));
  }
  process.exit(v.ok ? 0 : 1);
}

if (require.main === module) main();

module.exports = { seededRng, runSoak, verdict, detectMemLab, loadThresholds, sampleGuiResources };
