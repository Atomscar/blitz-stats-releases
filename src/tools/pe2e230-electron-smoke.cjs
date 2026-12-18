// pe2e230-electron-smoke.cjs — ПE2E230 (2.3.0): Playwright CDP
// smoke УПАКОВАННОГО .exe со свежим профилем (не dev main.js: ловит
// отсутствующие build.files, битый asar, пути с пробелами/кириллицей).
// Фаза 46 фронт B: запуск spawn exe + --remote-debugging-port +
// chromium.connectOverCDP, НЕ Node-инспекторный запуск Playwright:
// у упакованного exe fuse EnableNodeCliInspectArguments=false
// (set-fuses.js), инспекторный запуск вечно висит. Fuse покупателю
// НЕ ослабляем; проверки — через page/preload.
//
// Честный skip, а не фальшивый PASS: если нет Windows, упакованного .exe
// или Playwright — печатает SKIP с причинами и seed, exit 0 (в Windows-CI
// BLITZ_E2E_STRICT=1 превращает skip в exit 2). Playwright в зависимости
// НЕ добавлен: ставится владельцем/CI отдельно, здесь только require.
// Запуск: node tools/pe2e230-electron-smoke.cjs [--check]
//   --check: только JSON-отчёт окружения {status,seed,reasons,exePath}.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('./playwright.electron230.config.cjs');

function findExe(cfg) {
  if (cfg.executablePath) {
    return fs.existsSync(cfg.executablePath) ? cfg.executablePath : null;
  }
  const candidates = [
    path.join(cfg.distDir, 'win-unpacked', cfg.exeName),
    path.join(cfg.distDir, cfg.exeName),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  if (fs.existsSync(cfg.distDir)) {
    for (const f of fs.readdirSync(cfg.distDir)) {
      if (/\.exe$/i.test(f)) return path.join(cfg.distDir, f);
    }
  }
  return null;
}

function findPlaywright() {
  for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
    try {
      return { name: name, path: require.resolve(name) };
    } catch (resolveError) {
      void resolveError; // нет пакета — следующая кандидатура; отсутствие всех = честный skip
    }
  }
  return null;
}

// Чистая проверка окружения (инъекции — для теста): ready только когда
// Windows + .exe на диске + Playwright резолвится. Всё остальное — skip
// с именованными причинами, никогда «PASS по умолчанию».
function checkEnvironment(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const exePath = o.exePath !== undefined ? o.exePath : findExe(config);
  const playwright = o.playwright !== undefined ? o.playwright : findPlaywright();
  const reasons = [];
  if (platform !== 'win32') reasons.push('не Windows (platform=' + platform + ')');
  if (!exePath) reasons.push('нет упакованного .exe (BLITZ_EXE / ../dist)');
  if (!playwright) reasons.push('нет Playwright (не в devDependencies)');
  return {
    status: reasons.length ? 'skip' : 'ready',
    seed: config.seed,
    platform: platform,
    exePath: exePath || null,
    playwright: playwright ? playwright.name : null,
    reasons: reasons,
  };
}

// Фаза 46: cleanup профиля НИКОГДА не бросает и не маскирует
// исходную ошибку (как buyer фаза 45). EBUSY/EPERM (Chromium держит
// .db профиля) — retry внутри rmSync, после исчерпания — warning в
// stderr, не throw. Голый rmSync без retry маскировал EBUSY.
// rmImpl/logImpl — только для seeded proof-теста.
function cleanupProfile(dir, rmImpl, logImpl) {
  if (config.keepProfile) return { ok: true, kept: true };
  try {
    (rmImpl || fs.rmSync)(dir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
    return { ok: true };
  } catch (err) {
    const code = err?.code ? err.code : '?';
    const warning =
      '[PE2E230] WARNING cleanup: профиль не удалён после retry (' +
      code +
      '): ' +
      dir +
      ' — ' +
      err?.message;
    (logImpl || console.error)(warning);
    return { ok: false, warning: warning, code: code };
  }
}

// Фаза 46: spawn упакованного exe + CDP. Порт 0 — свободный порт
// выбирает Chromium, реальный читаем из stderr "DevTools listening
// on ws://127.0.0.1:<port>/...". Ранний выход/таймаут — громкая
// ошибка со stderr tail и убийством процесса, не зависание.
// spawnImpl — только для seeded proof-теста.
async function launchViaCdp(opts) {
  const o = opts || {};
  const chromium = o.chromium;
  if (!chromium || typeof chromium.connectOverCDP !== 'function') {
    throw new Error('Playwright без chromium.connectOverCDP: ' + o.playwrightName);
  }
  const timeoutMs = o.timeoutMs || config.timeoutMs;
  const deadline = Date.now() + timeoutMs;
  const args = (o.args || []).concat([
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
  ]);
  const child = (o.spawnImpl || spawn)(o.executablePath, args, {
    env: o.env || process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderrTail = '';
  let exited = false;
  let exitInfo = null;
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      exited = true;
      exitInfo = { code: code, signal: signal };
      resolve(exitInfo);
    });
  });
  if (child.stdout) child.stdout.on('data', () => {});
  let portResolve = null;
  const portPromise = new Promise((resolve) => {
    portResolve = resolve;
  });
  if (child.stderr) {
    child.stderr.on('data', (d) => {
      stderrTail = (stderrTail + d.toString()).slice(-4000);
      const m = stderrTail.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) portResolve(Number(m[1]));
    });
  }
  const killChild = () => {
    try {
      if (!exited && child.exitCode === null) child.kill();
    } catch (_e) {
      /* уже мёртв */
    }
  };
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), Math.max(1, deadline - Date.now()));
  });
  const first = await Promise.race([
    portPromise.then((port) => ({ port: port })),
    exitPromise.then(() => 'exited'),
    timeoutPromise,
  ]);
  clearTimeout(timer);
  if (first === 'exited' || first === 'timeout') {
    killChild();
    throw new Error(
      first === 'exited'
        ? 'exe вышел до CDP (code=' +
            exitInfo.code +
            ' signal=' +
            exitInfo.signal +
            '); stderr: ' +
            stderrTail.slice(-1000)
        : 'CDP не поднялся за ' + timeoutMs + 'ms; stderr: ' + stderrTail.slice(-1000),
    );
  }
  try {
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + first.port, {
      timeout: Math.max(1000, deadline - Date.now()),
    });
    let page = null;
    while (Date.now() < deadline && !exited) {
      const contexts = browser.contexts();
      const pages = contexts.length
        ? contexts[0].pages().filter((pg) => !pg.url().startsWith('devtools://'))
        : [];
      if (pages.length) {
        page = pages[0];
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!page) {
      throw new Error(
        'первое окно не появилось за ' + timeoutMs + 'ms; stderr: ' + stderrTail.slice(-1000),
      );
    }
    return {
      child: child,
      browser: browser,
      page: page,
      isExited: () => exited || child.exitCode !== null,
      close: async () => {
        if (exited || child.exitCode !== null) return;
        try {
          await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
        } catch (_e) {
          /* CDP оборван — добиваем процессом */
        }
        const done = await Promise.race([
          exitPromise.then(() => true),
          new Promise((r) => setTimeout(() => r(false), 5000)),
        ]);
        if (!done) {
          killChild();
          await Promise.race([
            exitPromise.then(() => true),
            new Promise((r) => setTimeout(() => r(false), 5000)),
          ]);
        }
      },
    };
  } catch (e) {
    killChild();
    throw e;
  }
}

async function runSmoke(env) {
  const { chromium } = require(env.playwright);
  const profileDir = fs.mkdtempSync(
    path.join(os.tmpdir(), config.profileDirName + ' ' + config.seed + '-'),
  );
  const problems = [];
  let app = null;
  try {
    app = await launchViaCdp({
      chromium: chromium,
      playwrightName: env.playwright,
      executablePath: env.exePath,
      args: ['--user-data-dir=' + profileDir].concat(config.launchArgs),
      env: Object.assign({}, process.env, config.env),
      timeoutMs: config.timeoutMs,
    });
    const win = app.page;
    win.on('pageerror', (err) => problems.push('pageerror: ' + err.message));
    win.on('console', (msg) => {
      const text = msg.text();
      for (const bad of config.expect.forbiddenConsole) {
        if (text.includes(bad)) problems.push('console: ' + text);
      }
    });
    await win.waitForLoadState('domcontentloaded', { timeout: config.timeoutMs });
    const probe = await win.evaluate((globalName) => {
      const api = window[globalName];
      return {
        title: document.title,
        preloadKeys: api ? Object.keys(api).length : 0,
        hasGetState: !!(api && typeof api.getState === 'function'),
        bodyTextLength: document.body ? document.body.textContent.length : 0,
      };
    }, config.expect.preloadGlobal);
    if (probe.preloadKeys < config.expect.minPreloadKeys) {
      problems.push(
        'preload window.' +
          config.expect.preloadGlobal +
          ': ключей ' +
          probe.preloadKeys +
          ' < ' +
          config.expect.minPreloadKeys,
      );
    }
    if (!probe.hasGetState) problems.push('preload: нет getState');
    if (!probe.bodyTextLength) problems.push('главное окно пустое (body без текста)');
    if (config.screenshotPath) await win.screenshot({ path: config.screenshotPath });
    console.log(
      '[PE2E230] окно: title=' +
        JSON.stringify(probe.title) +
        ' preloadKeys=' +
        probe.preloadKeys +
        ' профиль=' +
        profileDir,
    );
  } finally {
    if (app) await app.close().catch(() => null);
    cleanupProfile(profileDir);
  }
  if (problems.length) throw new Error(problems.join('; '));
}

async function main() {
  const env = checkEnvironment();
  if (process.argv.includes('--check')) {
    console.log(JSON.stringify(env));
    return;
  }
  console.log(
    '[PE2E230] seed=' +
      env.seed +
      ' platform=' +
      env.platform +
      ' exe=' +
      (env.exePath || 'нет') +
      ' playwright=' +
      (env.playwright || 'нет'),
  );
  if (env.status === 'skip') {
    console.log('[PE2E230] SKIP (честно, не PASS): ' + env.reasons.join('; '));
    if (config.strict) process.exitCode = 2;
    return;
  }
  await runSmoke(env);
  console.log('[PE2E230] PASS: упакованный .exe, свежий профиль, seed=' + env.seed);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[PE2E230] FAIL seed=' + config.seed + ': ' + err.message);
    process.exitCode = 1;
  });
}

module.exports = {
  checkEnvironment: checkEnvironment,
  findExe: findExe,
  cleanupProfile: cleanupProfile,
  launchViaCdp: launchViaCdp,
};
