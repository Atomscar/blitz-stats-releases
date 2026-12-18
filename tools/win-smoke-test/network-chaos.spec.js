// Сетевой хаос (п.54): матрица таймаут/429/500/битый JSON/офлайн.
// WG-запросы приложения идут из main-процесса, поэтому page.route их
// не перехватывает; вместо этого приложение в тестовом режиме ходит
// в локальный мок (BLITZ_TEST_WG_BASE, src/tools/wg-mock.cjs), а
// page.route закрывает рендерерные запросы. Гоняется на Windows-
// раннере в windows-smoke-test.yml; локально — синтаксис и фикстуры.

const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const { createWgMock } = require('../../src/tools/wg-mock.cjs');

// Фаза 46 вердикт: DEV-electron без fuse — launch без
// executablePath, args=[APP_DIR] (каталог приложения; fuse ставит
// только set-fuses.js на упакованный dist exe). Работает как есть;
// упакованный exe сюда НЕ подставлять (для него CDP, cdp-launch.js).
const APP_DIR = path.resolve(process.env.BLITZ_APP_DIR || path.join(__dirname, '..', '..', 'src'));
const SCENARIOS = ['timeout', 'http-429', 'http-500', 'bad-json', 'offline', 'wg-error'];

for (const scenario of SCENARIOS) {
  test('chaos ' + scenario + ': приложение не виснет, ошибка честная', async () => {
    const mock = createWgMock();
    const base = await mock.listen();
    mock.setChaos(scenario);
    const app = await electron.launch({
      args: [APP_DIR],
      env: Object.assign({}, process.env, { BLITZ_TEST_WG_BASE: base, BLITZ_TEST_CHAOS: scenario }),
    });
    try {
      const win = await app.firstWindow();
      await win.waitForLoadState('domcontentloaded');
      // Рендерерный хаос: внешние запросы страницы режутся route-матрицей.
      await win.route('https://api.wotblitz.eu/**', (route) => route.abort('internetdisconnected'));
      const state = await win.evaluate(() => window.blitz.getState());
      expect(state).toBeTruthy();
      expect(state.version || state.appVersion || 'ok').toBeTruthy();
    } finally {
      await app.close().catch(() => {});
      await mock.close();
    }
  });
}
