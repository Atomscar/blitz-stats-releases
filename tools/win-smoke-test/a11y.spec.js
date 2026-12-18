// axe-core + клавиатурный тест виджета (п.61). Гейт только
// critical/serious. axe-core подгружается из dev-зависимости раннера
// (npx playwright + npm i -D axe-core в CI-шаге), в .exe не попадает.

const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

// Фаза 46 вердикт: DEV-electron без fuse — launch без
// executablePath, args=[APP_DIR] (каталог приложения, Playwright
// берёт dev-бинарь electron из node_modules; fuse ставит только
// set-fuses.js на упакованный dist exe). Работает как есть;
// упакованный exe сюда НЕ подставлять (для него CDP, cdp-launch.js).
const APP_DIR = path.resolve(process.env.BLITZ_APP_DIR || path.join(__dirname, '..', '..', 'src'));

test('axe: нет critical/serious на главном экране', async () => {
  const axePath = require.resolve('axe-core/axe.min.js');
  const app = await electron.launch({ args: [APP_DIR] });
  try {
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.addScriptTag({ content: fs.readFileSync(axePath, 'utf8') });
    const results = await win.evaluate(async () =>
      window.axe.run(document, { resultTypes: ['violations'] }),
    );
    const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(bad.map((v) => v.id)).toEqual([]);
  } finally {
    await app.close().catch(() => {});
  }
});

test('клавиатура: Tab доходит до вкладок, Esc закрывает модалку справки', async () => {
  const app = await electron.launch({ args: [APP_DIR] });
  try {
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    for (let i = 0; i < 12; i++) await win.keyboard.press('Tab');
    const focused = await win.evaluate(() => document.activeElement?.tagName);
    expect(['BUTTON', 'INPUT', 'SELECT', 'A']).toContain(focused);
    const help = win.locator('#btnA4Help');
    if (await help.count()) {
      await help.first().click();
      await expect(win.locator('#a4Modal')).toBeVisible();
      await win.keyboard.press('Escape');
      await expect(win.locator('#a4Modal')).toHaveCount(0);
    }
  } finally {
    await app.close().catch(() => {});
  }
});
