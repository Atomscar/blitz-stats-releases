// tools/win-smoke-test/playwright.config.js
// Конфиг Playwright для electron-smoke.spec.js (установленный .exe).
// Запуск: npx playwright test electron-smoke.spec.js
// Браузеры Playwright не нужны: CDP connectOverCDP к спавненному exe
// (cdp-launch.js, фаза 46 — fuse запрещает Node-инспектор).

const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: 'electron-smoke.spec.js',
  timeout: 120000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list'], ['json', { outputFile: 'smoke-e2e-report.json' }]],
  use: { trace: 'retain-on-failure' },
});
