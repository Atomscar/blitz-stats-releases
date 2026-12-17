// pe2e230-electron-smoke.cjs — ПE2E230 (2.3.0): Playwright `_electron`
// smoke УПАКОВАННОГО .exe со свежим профилем (не dev main.js: ловит
// отсутствующие build.files, битый asar, пути с пробелами/кириллицей).
//
// Честный skip, а не фальшивый PASS: если нет Windows, упакованного .exe
// или Playwright — печатает SKIP с причинами и seed, exit 0 (в Windows-CI
// BLITZ_E2E_STRICT=1 превращает skip в exit 2). Playwright в зависимости
// НЕ добавлен: ставится владельцем/CI отдельно, здесь только require.
// Запуск: node tools/pe2e230-electron-smoke.cjs [--check]
//   --check: только JSON-отчёт окружения {status,seed,reasons,exePath}.
'use strict';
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

async function runSmoke(env) {
  const { _electron } = require(env.playwright);
  if (!_electron || typeof _electron.launch !== 'function') {
    throw new Error('Playwright без _electron.launch: ' + env.playwright);
  }
  const profileDir = fs.mkdtempSync(
    path.join(os.tmpdir(), config.profileDirName + ' ' + config.seed + '-'),
  );
  const problems = [];
  let app = null;
  try {
    app = await _electron.launch({
      executablePath: env.exePath,
      args: ['--user-data-dir=' + profileDir].concat(config.launchArgs),
      env: Object.assign({}, process.env, config.env),
      timeout: config.timeoutMs,
    });
    const win = await app.firstWindow({ timeout: config.timeoutMs });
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
    if (!config.keepProfile) fs.rmSync(profileDir, { recursive: true, force: true });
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

module.exports = { checkEnvironment: checkEnvironment, findExe: findExe };
