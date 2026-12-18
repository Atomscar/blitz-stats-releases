// visual.spec.js — 2.2.8 (А2 п.20): визуальная регрессия Playwright
// toHaveScreenshot. Свежий store с ДЕФОЛТАМИ (урок 2.2.6: переключатели
// перед проверкой не трогаем). Baseline — только с того же раннера:
// снимки лежат по платформам (visual.spec.js-snapshots/*-win32.png в CI,
// *-linux.png локально под xvfb — не эталон для Windows).
// Обновление baseline: BLITZ_VISUAL_UPDATE=1 npx playwright test visual.spec.js --update-snapshots
// (только на Windows-раннере/реальном Windows, затем коммит снимков).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect, chromium } = require('@playwright/test');
const { launchViaCdp } = require('./cdp-launch.js');
// Фаза 46: PACKAGED_EXE (BLITZ_EXE) — упакованный exe с fuse
// EnableNodeCliInspectArguments=false, Node-инспекторный запуск
// Playwright на нём висит; dev ELECTRON_BIN без fuse. Оба пути —
// spawn + CDP (cdp-launch.js), fuse не ослабляем.

const APP_DIR = path.resolve(
  process.env.BLITZ_APP_DIR ||
    path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-exe-v2', 'src-build'),
);
const ELECTRON_BIN = path.resolve(
  process.env.BLITZ_ELECTRON_BIN ||
    path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron'),
);
const PACKAGED_EXE = process.env.BLITZ_EXE || null;

test.describe('visual regression (fresh store, defaults)', () => {
  let app;
  let page;
  let userDataDir;
  test.beforeAll(async () => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-visual-userdata-'));
    const executablePath = PACKAGED_EXE || ELECTRON_BIN;
    if (!fs.existsSync(executablePath))
      throw new Error('Electron/.exe не найден: ' + executablePath);
    app = await launchViaCdp({
      chromium,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-gpu',
        ...(PACKAGED_EXE
          ? ['--user-data-dir=' + userDataDir]
          : [APP_DIR, '--user-data-dir=' + userDataDir]),
      ],
      env: { ...process.env, BLITZ_TEST_VISUAL: '1' },
      timeoutMs: 60000,
    });
    page = app.page;
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1500);
    // Анимации/переходы выкл — снимок детерминирован.
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
  });
  test.afterAll(async () => {
    if (app) await app.close().catch(() => {});
    if (userDataDir) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
      } catch (e) {
        console.error(
          '[VISUAL] WARNING cleanup: профиль не удалён: ' + userDataDir + ' — ' + e.message,
        );
      }
    }
  });

  test('главный экран свежего запуска', async () => {
    await expect(page).toHaveScreenshot('main-fresh.png', {
      animations: 'disabled',
      maxDiffPixelRatio: 0.01,
    });
  });

  test('панель настроек не обрезана', async () => {
    const gear = page
      .locator('#btnSettings, [data-action="settings"], button:has-text("Настройки")')
      .first();
    if (await gear.count()) {
      await gear.click().catch(() => {});
      await page.waitForTimeout(800);
    }
    await expect(page).toHaveScreenshot('settings.png', {
      animations: 'disabled',
      maxDiffPixelRatio: 0.01,
    });
  });
});
