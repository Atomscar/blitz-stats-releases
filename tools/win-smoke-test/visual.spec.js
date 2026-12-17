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
const { test, expect, _electron: electron } = require('@playwright/test');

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
  test.beforeAll(async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-visual-userdata-'));
    const executablePath = PACKAGED_EXE || ELECTRON_BIN;
    if (!fs.existsSync(executablePath))
      throw new Error('Electron/.exe не найден: ' + executablePath);
    app = await electron.launch({
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-gpu',
        ...(PACKAGED_EXE
          ? ['--user-data-dir=' + userDataDir]
          : [APP_DIR, '--user-data-dir=' + userDataDir]),
      ],
      env: { ...process.env, BLITZ_TEST_VISUAL: '1' },
      timeout: 60000,
    });
    page = await app.firstWindow({ timeout: 30000 });
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1500);
    // Анимации/переходы выкл — снимок детерминирован.
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
  });
  test.afterAll(async () => {
    if (app) await app.close().catch(() => {});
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
