// 3D-просмотр танка в приложении (2.2.7) — Playwright-проверка рендерера.
// Порт с сайта (tests/e2e/tests/tank-3d.spec.js): открыть / повернуть /
// закрыть (Esc, крестик, клик по оверлею), переход из карточки танка,
// ноль внешних ссылок на BlitzKit. 2.2.7: настоящая 3D-модель на canvas
// (tank3d-model.js, процедурная по ТТХ) вместо CSS-поворота картинки;
// фото танка — только маленькая референс-картинка из офлайн-ассетов.
// Запуск: node tests/tank-3d-exe.cjs   (выход 0 — всё зелёное)
// Герметично: весь внешний мир режется (abort), window.blitz — стаб.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const SRC_BUILD = path.resolve(__dirname, '..');
// EE09: пути из env или стандартных мест, без хардкода чужой машины.
const PW_CORE =
  process.env.BLITZ_PLAYWRIGHT_CORE ||
  path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    'blitz-stats-web/tests/e2e/node_modules/playwright-core',
  );
const CHROME =
  process.env.BLITZ_CHROME_PATH ||
  (() => {
    const cache = path.join(require('node:os').homedir(), '.cache/ms-playwright');
    try {
      const dirs = fs
        .readdirSync(cache)
        .filter((d) => d.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const d of dirs) {
        const cand = path.join(cache, d, 'chrome-linux64/chrome');
        if (fs.existsSync(cand)) return cand;
      }
    } catch (_e) {
      /* нет кэша — playwright сам найдёт браузер */
    }
    return undefined;
  })();
const { chromium } = require(PW_CORE);
const { STUB_SCRIPT } = require('./blitz-stub.cjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.md': 'text/plain; charset=utf-8',
};

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        const url = decodeURIComponent(req.url.split('?')[0]);
        let fp = path.join(SRC_BUILD, url);
        if (!fp.startsWith(SRC_BUILD)) {
          res.writeHead(403);
          return res.end();
        }
        if (fp.endsWith('/')) fp += 'index.html';
        if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
          res.writeHead(404);
          return res.end('nf');
        }
        res.writeHead(200, {
          'content-type': MIME[path.extname(fp)] || 'application/octet-stream',
        });
        fs.createReadStream(fp).pipe(res);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const checks = [];
function check(name, ok, extra) {
  checks.push({ name, ok: !!ok, extra: extra || '' });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
}

(async () => {
  const { server, port } = await serve();
  const base = 'http://127.0.0.1:' + port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
    page.on('console', (m) => {
      if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200));
    });
    // Герметичность: режем всё, кроме локального сервера.
    await page.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith(base)) return route.continue();
      return route.abort();
    });
    await page.addInitScript(STUB_SCRIPT);
    await page.goto(base + '/renderer/index.html', {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    });
    // По умолчанию открыта вкладка «Сессия»; топ танков — на «Статистике».
    // Фаза 31 (17 Dec 2026): в полном прогоне gates клик по #tabMain
    // умирал по дефолтному таймауту 30 c под нагрузкой параллельных
    // шагов, без единой улики. Явное ожидание 60 c; при таймауте —
    // ошибки страницы и начало текста в FAIL, а не голый TimeoutError.
    try {
      await page.locator('#tabMain').waitFor({ state: 'visible', timeout: 60000 });
    } catch (e) {
      const bodyText = await page
        .evaluate(() => (document.body ? document.body.innerText.slice(0, 300) : ''))
        .catch(() => '');
      throw new Error(
        '#tabMain не появился за 60 c (' +
          String(e && e.message ? e.message : e).slice(0, 120) +
          '); ошибки страницы: ' +
          (errs.slice(0, 3).join(' | ') || 'нет') +
          '; текст страницы: ' +
          bodyText.replace(/\s+/g, ' '),
      );
    }
    await page.locator('#tabMain').click();
    await page.locator('.tank-3d-link').first().waitFor({ state: 'visible', timeout: 15000 });

    // 1. Внешних ссылок на 3D BlitzKit нет вообще.
    const extLinks = await page.evaluate(
      () => [...document.querySelectorAll('a[href*="blitzkit.app/tanks"]')].length,
    );
    check('нет внешних ссылок blitzkit.app/tanks', extLinks === 0, 'найдено: ' + extLinks);

    // 2. Кнопка 3D в топе танков открывает модалку; картинка — локальная.
    await page.locator('.tank-3d-link').first().click();
    await page.locator('#tank3dRoot .wn-overlay').waitFor({ state: 'visible', timeout: 5000 });
    check('3D из топа танков открывается', true);
    // 2.2.7: canvas с 3D-моделью + референс-фото (локальный офлайн-файл).
    const canvas = page.locator('#tank3dCanvas');
    await canvas.waitFor({ state: 'visible', timeout: 5000 });
    check('3D-модель на canvas есть', (await canvas.count()) === 1);
    const img = page.locator('#tank3dRef img');
    await img.waitFor({ state: 'visible', timeout: 5000 });
    const src = await img.getAttribute('src');
    check(
      'референс-фото — локальный офлайн-файл',
      src && src.includes('assets/offline/tanks/big/1.webp'),
      'src=' + src,
    );
    const natW = await img.evaluate((el) => el.naturalWidth);
    check('картинка реально загрузилась (naturalWidth>0)', natW > 0, 'naturalWidth=' + natW);
    // ТТХ подгрузились из профиля (async).
    await page
      .locator('#tank3dRoot', { hasText: 'Прочность' })
      .waitFor({ state: 'visible', timeout: 5000 })
      .catch(() => {});
    const hasTtx = await page.evaluate(() =>
      document.getElementById('tank3dRoot').innerText.includes('Прочность'),
    );
    check('ТТХ в 3D-модалке (Прочность/DPM)', hasTtx);
    const hasStats = await page.evaluate(() =>
      document.getElementById('tank3dRoot').innerText.includes('Ваша статистика на танке'),
    );
    check('своя статистика в 3D-модалке', hasStats);

    // 3. Вращение перетаскиванием меняет поворот модели (data-roty).
    const rot0 = await page.evaluate(() =>
      document.getElementById('tank3dCanvas').getAttribute('data-roty'),
    );
    const stage = page.locator('#tank3dStage');
    const box = await stage.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const rot1 = await page.evaluate(() =>
      document.getElementById('tank3dCanvas').getAttribute('data-roty'),
    );
    check('вращение перетаскиванием меняет поворот', rot1 !== rot0, rot0 + ' -> ' + rot1);

    // 4. Двойной клик сбрасывает поворот.
    await stage.dblclick();
    await page.waitForTimeout(300);
    const rot2 = await page.evaluate(
      () =>
        document.getElementById('tank3dCanvas').getAttribute('data-rotx') +
        '/' +
        document.getElementById('tank3dCanvas').getAttribute('data-roty'),
    );
    check('двойной клик сбрасывает поворот', rot2 === '0/0', rot2);

    // 5. Esc закрывает.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const afterEsc = await page.locator('#tank3dRoot .wn-overlay').count();
    check('Esc закрывает 3D-модалку', afterEsc === 0, 'осталось: ' + afterEsc);

    // 6. Крестик закрывает.
    await page.locator('.tank-3d-link').first().click();
    await page.locator('#tank3dRoot .wn-overlay').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#tank3dRoot [data-act="tank-3d-close"]').click();
    await page.waitForTimeout(300);
    check(
      'крестик закрывает 3D-модалку',
      (await page.locator('#tank3dRoot .wn-overlay').count()) === 0,
    );

    // 7. Клик по оверлею закрывает.
    await page.locator('.tank-3d-link').first().click();
    await page.locator('#tank3dRoot .wn-overlay').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#tank3dRoot .wn-overlay').click({ position: { x: 5, y: 5 } });
    await page.waitForTimeout(300);
    check(
      'клик по оверлею закрывает 3D-модалку',
      (await page.locator('#tank3dRoot .wn-overlay').count()) === 0,
    );

    // 8. Из карточки танка: переход закрывает карточку, 3D открывается.
    await page.locator('[data-tank-card="1"]').first().click();
    await page.locator('#tankCardRoot .wn-overlay').waitFor({ state: 'visible', timeout: 5000 });
    const cardBtn = page.locator('#tankCardRoot [data-act="tank-3d"]');
    check('в карточке танка есть кнопка 3D-просмотра', (await cardBtn.count()) === 1);
    await cardBtn.click();
    await page.locator('#tank3dRoot .wn-overlay').waitFor({ state: 'visible', timeout: 5000 });
    check(
      '3D из карточки: карточка закрыта',
      (await page.locator('#tankCardRoot .wn-overlay').count()) === 0,
    );
    check(
      '3D из карточки: 3D-модалка открыта',
      (await page.locator('#tank3dRoot .wn-overlay').count()) === 1,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(
      'Esc закрывает 3D после перехода из карточки',
      (await page.locator('#tank3dRoot .wn-overlay').count()) === 0,
    );

    // 9. Ошибок страницы нет.
    check(
      'нет ошибок страницы (pageerror/console)',
      errs.length === 0,
      errs.slice(0, 3).join(' | '),
    );
  } catch (e) {
    check('тест дошёл до конца без исключений', false, String(e).slice(0, 300));
  } finally {
    if (browser) await browser.close();
    server.close();
  }
  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\nИТОГО: ${checks.length - failed}/${checks.length} PASS`);
  process.exit(failed ? 1 : 0);
})();
