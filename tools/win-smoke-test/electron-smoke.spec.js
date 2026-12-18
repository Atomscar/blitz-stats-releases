// tools/win-smoke-test/electron-smoke.spec.js
// Playwright CDP E2E против УСТАНОВЛЕННОГО .exe (Windows CI) или
// dev-режима (Linux, xvfb — локальная проверка спека). Фаза 46:
// запуск только spawn + --remote-debugging-port + connectOverCDP
// (cdp-launch.js): у упакованного exe fuse
// EnableNodeCliInspectArguments=false, Node-инспекторный запуск
// Playwright на нём вечно висит; fuse покупателю не ослабляем.
//
// Запуск в CI (см. workflows/windows-smoke-test.yml):
//   npx playwright test electron-smoke.spec.js
//   BLITZ_EXE — путь к установленному exe (обязательно в CI)
//   BLITZ_EXPECTED_VERSION — версия для проверки (например 2.2.4)
//   BLITZ_SMOKE_MODE — no-key (по умолчанию) | fake-key | offline
// Локально (Linux):
//   BLITZ_APP_DIR / BLITZ_ELECTRON_BIN — по умолчанию src-build рядом
//   с репозиторием; запуск под xvfb-run.
// Ключ Wargaming НЕ нужен и НЕ используется: «с ключом» здесь —
// заведомо невалидный FAKEKEY, «API недоступен» — firewall-блок
// (шаг workflow) или BLITZ_SMOKE_OFFLINE=1. Реальный ключ пользователя
// агент не трогает и в тестах не появляется.
//
// Что проверяет:
//   1) без ключа: приветствие, поиск по нику, нет вкладок статистики;
//   2) с сидом аккаунта: вкладки Сессия / Статистика / Техника
//      переключаются, цифры карьеры (официальные: 29209 боёв, 61,95%,
//      1841 ср. урон) на месте;
//   3) интервал автообновления 5 секунд реально ставится
//      (запрос пользователя: «обновление каждые 5 секунд»);
//   4) кнопка «Обновить» не роняет приложение (без ключа);
//   5) настройки открываются и закрываются;
//   6) виджет открывается плашкой и возвращается двойным кликом;
//   7) fake-key: поиск по нику с неверным ключом даёт честную ошибку
//      bad-key (refresh без триала отказывает до сети — ПJ-ТРИАЛ230),
//      а не зависание и не падение;
//   8) offline (только при BLITZ_SMOKE_OFFLINE=1): при недоступном API
//      поиск завершается честной ошибкой, getState отвечает;
//   9) версия приложения == BLITZ_EXPECTED_VERSION (если задан).
//
// Таймауты — разумные, с диагностикой: первое окно 30 с,
// ожидание ошибки API — до 60 с с поллингом, а не 180 с вслепую.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect, chromium } = require('@playwright/test');
const { launchViaCdp } = require('./cdp-launch.js');

const APP_DIR = path.resolve(
  process.env.BLITZ_APP_DIR ||
    path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-exe-v2', 'src-build'),
);
const ELECTRON_BIN = path.resolve(
  process.env.BLITZ_ELECTRON_BIN ||
    path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron'),
);
const PACKAGED_EXE = process.env.BLITZ_EXE || null;
const EXPECTED_VERSION = process.env.BLITZ_EXPECTED_VERSION || '';
const _MODE = process.env.BLITZ_SMOKE_MODE || 'no-key';
const OFFLINE = process.env.BLITZ_SMOKE_OFFLINE === '1';

// Официальная карьера основного аккаунта (та же, что в e2e-хелперах).
const SEEDED_CAREER = {
  nickname: 'KoJlu6pu_B_qpoKyce_',
  accountId: 596244581,
  totalBattles: 36102,
  regularBattles: 29209,
  ratedBattles: 6893,
  ratedWins: 4000,
  ratedWinrate: 58.03,
  ratedAvgDamage: 1741,
  ratedLosses: 2893,
  ratedDamageDealt: 12000000,
  ratedMmRating: 1234,
  tournamentBattles: 2969,
  wins: 18095,
  losses: 11114,
  winrate: 61.95,
  avgDamage: 1841,
  avgXp: 685,
  battleTime: null,
  avgBattleTime: null,
  updatedAt: Date.now(),
  hitRate: 83.86,
  survival: 45.05,
  avgSpotted: 0.17,
  damageDealt: 53770000,
  damageReceived: 40000000,
  damageRatio: 1.34,
  destructionRatio: 1.87,
  frags: 30000,
  deaths: 16051,
  survived: 13158,
  hits: 100632,
  shots: 120000,
  xp: 20000000,
  fragsPerBattle: 1.03,
  recordDamage: null,
  recordFrags: null,
  recordXp: null,
  wins365: null,
  battles365: null,
  winrate365: null,
  sourceLabel: 'Живые данные Wargaming API',
};

function seededStore(over = {}) {
  const base = {
    settings: {
      apiKey: '',
      nickname: '',
      region: 'eu',
      aiProvider: 'pollinations',
      aiKey: '',
      aiEnabled: true,
      aiModel: '',
      refreshIntervalMs: 0, // 0 = вручную: автообновление не дёргает сеть
      theme: 'battle',
      accent: 'orange',
      uiStyle: 'classic',
      colorScheme: 'dark',
      bgFxVariant: 'off',
      animatedBg: false,
      widgetSize: 'medium',
      widgetOpacity: 0.92,
      widgetStatsOpacity: 1,
      widgetStats: { winrate: true, damage: true, battles: true, survival: false },
      widgetOnboarded: true, // E2E тестирует плашку, а не first-run wizard виджета
      widgetFontSize: 'medium',
      widgetAccent: '',
      widgetBg: 'dark',
      widgetShowSession: true,
      widgetShowTank: false,
      notifyAfterBattle: true,
      battlePopups: false,
      soundTheme: 'off',
    },
    account: { account_id: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_', region: 'eu' },
    career: { ...SEEDED_CAREER },
    topTanks: [],
    achievements: null,
    achMeta: null,
    achSections: null,
    session: {
      startedAt: new Date().toISOString(),
      baseBattles: 29209,
      baseDamage: 53770000,
      baseWins: 18095,
      battles: 0,
      damage: 0,
      wins: 0,
    },
    sessionBattles: [],
    goals: [],
    widgetView: 'main',
    widgetPos: null,
    mode: 'regular',
    period: 'all',
    muted: false,
    lastFetchAt: null,
    lastUpdateCheckAt: new Date().toISOString(), // чтобы не дёргать канал обновлений при старте
    lastUpdateCheckMessage: '',
    updateAvailable: null,
    updateInstallFailed: false,
    taskbarIconRefreshedVersion: null,
    trialStartedAt: new Date().toISOString(),
    license: null,
    tracking: null,
    battleHistory: [],
    lastBattle: null,
    maxBattleDamage: 0,
    dailyGoals: { targetBattles: 0, targetWinrate: 0 },
    dailyBase: null,
    updateNotifiedVersion: null,
    // lastSeenVersion = тестируемая версия: иначе модалка «Что нового»
    // открывается при каждом запуске и перехватывает клики (падение
    // тестов вкладок и fake-key против dev-дерева 2.2.5 — в сиде было
    // захардкожено '2.2.4'). EXPECTED_VERSION задаётся окружением.
    lastSeenVersion: EXPECTED_VERSION || '2.2.4',
    snapshots: [],
    lastApiError: null,
    refreshRetryAt: null,
    aiAnalysis: null,
    aiAnalysisError: null,
    aiSessionAnalysis: null,
    aiSessionError: null,
    aiAccountAnalysis: null,
    aiAccountError: null,
    aiLastAt: null,
    recentNicks: [],
    serverSnapshots: null,
    lastServerSnapsFetchAt: null,
    cmpSnapshots: null,
  };
  if (over.settings) {
    base.settings = { ...base.settings, ...over.settings };
    delete over.settings;
  }
  return { ...base, ...over };
}

// userData приложения (main.js читает store.json один раз при старте):
//   Linux:   $HOME/.config/blitz-stats
//   Windows: %APPDATA%\Blitz Stats
// Сидим store.json в ОБА места: в --user-data-dir (аргумент запуска)
// и в HOME-derived каталог — какой бы механизм ни сработал, сид на месте.
// Громкая проверка после запуска: если аккаунт не подхватился —
// тест падает с понятной ошибкой, а не проверяет не тот экран.
function userDataDirFor(home) {
  if (process.platform === 'win32') return path.join(home, 'AppData', 'Roaming', 'Blitz Stats');
  if (process.platform === 'darwin')
    return path.join(home, 'Library', 'Application Support', 'Blitz Stats');
  return path.join(home, '.config', 'blitz-stats');
}

async function launchApp(opts = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-smoke-home-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-smoke-userdata-'));
  const executablePath = PACKAGED_EXE || ELECTRON_BIN;
  if (!fs.existsSync(executablePath)) {
    throw new Error(
      'Electron/.exe не найден: ' +
        executablePath +
        ' (BLITZ_ELECTRON_BIN / BLITZ_EXE или каталог src-build рядом)',
    );
  }
  if (opts.seed !== null && opts.seed !== undefined) {
    const storeJson = JSON.stringify(opts.seed, null, 2);
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(path.join(userDataDir, 'store.json'), storeJson);
    const homeData = userDataDirFor(home);
    fs.mkdirSync(homeData, { recursive: true });
    fs.writeFileSync(path.join(homeData, 'store.json'), storeJson);
  }
  const args = PACKAGED_EXE
    ? ['--user-data-dir=' + userDataDir]
    : [APP_DIR, '--user-data-dir=' + userDataDir];
  // 2.2.6 smoke #11: на Windows-раннерах Chromium без этих флагов
  // виснет при инициализации; только для дыма — shipped приложение
  // не меняется. CDP-запуск (фаза 46) ждёт первое окно сам.
  const app = await launchViaCdp({
    chromium,
    executablePath,
    args: ['--no-sandbox', '--disable-gpu', ...args],
    env: { ...process.env, HOME: home, ELECTRON_ENABLE_LOGGING: '1', ...(opts.extraEnv || {}) },
    timeoutMs: 30000,
  });
  const mainPage = app.page;
  // Дым честно включает reduced-motion существующим механизмом приложения
  // (prefers-reduced-motion): бесконечные анимации не делают кнопки
  // «не stable» для Playwright. Видимость и кликабельность проверяются
  // как обычно, без force click.
  await mainPage.emulateMedia({ reducedMotion: 'reduce' });
  // 2.2.9: эмуляция после загрузки не гасит JS-анимации, захватившие
  // reduced-motion при старте, — кнопки оставались «не stable»
  // (#btnSettings). Перезагрузка = честный старт приложения с уже
  // включённым в ОС reduced-motion; состояние живёт в main/store.
  await mainPage.reload({ waitUntil: 'domcontentloaded' });
  const rmOn = await mainPage.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  if (!rmOn) throw new Error('reduced-motion не включился в дыме');
  await mainPage.waitForLoadState('domcontentloaded');
  await dismissWhatsNew(mainPage);
  if (opts.seed?.account) {
    const nick = await mainPage.evaluate(() =>
      window.blitz.getState().then((s) => (s.account ? s.account.nickname : null)),
    );
    if (nick !== opts.seed.account.nickname) {
      throw new Error(
        'Сид не подхватился: getState().account = ' +
          nick +
          ', ожидался ' +
          opts.seed.account.nickname +
          ' (userData ' +
          userDataDir +
          ')',
      );
    }
  }
  return { app, home, userDataDir, mainPage };
}

async function closeApp(ctx) {
  try {
    await ctx.app.close();
  } catch (_e) {
    /* уже закрыто */
  }
  // EBUSY на Windows (Chromium держит .db профиля): retry, а не
  // голое удаление; неудача — warning, не маскировка исхода теста.
  for (const dir of [ctx.home, ctx.userDataDir]) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (e) {
      console.error('[SMOKE] WARNING cleanup: профиль не удалён: ' + dir + ' — ' + e.message);
    }
  }
}

async function dismissWhatsNew(page) {
  // Модалка «Что нового» рисуется при первом рендере вместе с основным
  // UI (#tabSession у аккаунта / #inNick на экране входа). Сначала ждём
  // сам рендер — иначе оверлей ещё не существует, а поллинг по нему
  // заканчивается до его появления (падение теста настроек на seed:null:
  // модалка появлялась после dismiss и перехватывала клики).
  try {
    await page
      .locator('#tabSession, #inNick')
      .first()
      .waitFor({ state: 'visible', timeout: 30000 });
  } catch (_e) {
    /* рендер не дождались — пробуем дальше как есть */
  }
  // Проверять состояние (whatsNew.show) НЕЛЬЗЯ: при создании модалки
  // рендерер сразу вызывает markWhatsNewSeen(), и getState уже отдаёт
  // show=false, хотя модалка ещё открыта на экране. Только DOM: если
  // #wnOverlayAuto есть — закрыть и дождаться исчезновения.
  const overlay = page.locator('#wnOverlayAuto');
  for (let i = 0; i < 15; i++) {
    if (await overlay.count()) {
      try {
        await page.locator('#btnWnClose').click({ timeout: 3000 });
        await overlay.waitFor({ state: 'detached', timeout: 8000 });
        return true;
      } catch (_e) {
        /* повторная попытка на следующем круге */
      }
    }
    await page.waitForTimeout(1000);
  }
  return false;
}

test.describe('smoke установленного .exe: главное окно', () => {
  test('без ключа: приветствие, поиск по нику, вкладок статистики нет', async () => {
    const ctx = await launchApp({ seed: null });
    try {
      const page = ctx.mainPage;
      await expect(page).toHaveTitle(/Blitz Stats/);
      await expect(page.locator('#inNick')).toBeVisible();
      await expect(page.locator('#btnSearchNick')).toBeVisible();
      await expect(page.locator('#btnSettingsWelcome')).toBeVisible();
      // DEL-H1-230: на экране входа кнопка виджета — #btnWidgetWelcome,
      // #btnWidget живёт только в шапке полного окна (с аккаунтом).
      await expect(page.locator('#btnWidgetWelcome')).toBeVisible();
      await expect(page.locator('#tabMain')).toHaveCount(0);
    } finally {
      await closeApp(ctx);
    }
  });

  test('с сидом аккаунта: вкладки переключаются, цифры карьеры на месте', async () => {
    const ctx = await launchApp({ seed: seededStore() });
    try {
      const page = ctx.mainPage;
      await expect(page.locator('#tabSession')).toBeVisible();
      await expect(page.locator('#tabMain')).toBeVisible();
      await expect(page.locator('#tabVehicles')).toBeVisible();
      // 2.2.7: первая вкладка — «Статистика» (заказ пользователя
      // 11.12.2026, mainTab='main' в рендерере). Раньше дефолтом была
      // «Сессия» — ожидание #tabSession.on устарело и роняло дым.
      await expect(page.locator('#tabMain.on')).toBeVisible();
      const state = await page.evaluate(() => window.blitz.getState());
      expect(state.account.nickname).toBe('KoJlu6pu_B_qpoKyce_');
      expect(state.career.regularBattles).toBe(29209);
      expect(state.career.winrate).toBe(61.95);
      expect(state.career.avgDamage).toBe(1841);
      await expect(page.locator('text=KoJlu6pu_B_qpoKyce_').first()).toBeVisible();
      await expect(page.locator('text=61,95%').first()).toBeVisible();
      await page.locator('#tabSession').click();
      await expect(page.locator('#tabSession.on')).toBeVisible();
      await page.locator('#tabVehicles').click();
      await expect(page.locator('#tabVehicles.on')).toBeVisible();
      await page.locator('#tabMain').click();
      await expect(page.locator('#tabMain.on')).toBeVisible();
    } finally {
      await closeApp(ctx);
    }
  });

  test('интервал автообновления 5 секунд реально ставится', async () => {
    const ctx = await launchApp({ seed: seededStore() });
    try {
      const page = ctx.mainPage;
      await expect(page.locator('#tabSession')).toBeVisible();
      // Единственный контрол интервала — в настройках, вкладка «Прочее»
      // (дубль в шапке удалён по требованию пользователя, не возвращать).
      await page.locator('#btnSettings').click();
      await expect(page.locator('#stOverlay')).toBeVisible();
      await page.locator('#stOverlay button[data-settab="other"]').click();
      const sel = page.locator('#inRefreshIntervalSet');
      await expect(sel).toBeVisible();
      await sel.selectOption('5000');
      await expect
        .poll(() =>
          page.evaluate(() => window.blitz.getState().then((s) => s.settings.refreshIntervalMs)),
        )
        .toBe(5000);
      // Вернуть «вручную», чтобы автообновление не дёргало сеть дальше.
      await page.evaluate(() => window.blitz.saveSettings({ refreshIntervalMs: 0 }));
      await expect
        .poll(() =>
          page.evaluate(() => window.blitz.getState().then((s) => s.settings.refreshIntervalMs)),
        )
        .toBe(0);
    } finally {
      await closeApp(ctx);
    }
  });

  test('кнопка «Обновить» без ключа не роняет приложение', async () => {
    const ctx = await launchApp({ seed: seededStore() });
    try {
      const page = ctx.mainPage;
      await expect(page.locator('#btnRefresh')).toBeVisible();
      await page.locator('#btnRefresh').click();
      // Приложение живо: getState отвечает, окно на месте.
      await page.waitForTimeout(3000);
      const state = await page.evaluate(() => window.blitz.getState());
      expect(state.account.nickname).toBe('KoJlu6pu_B_qpoKyce_');
      // Считаем ВСЕ окна (2.2.5): ровно одно — главное. Фильтр по ширине
      // (>= 1000) УБРАН намеренно: он пропускал скрытое окно 900×650 —
      // именно такого размера было окно discovery в 2.2.4, и тест его
      // НЕ ловил (дыра покрытия, анализ §2.3). Любое лишнее окно —
      // виджет, тост, скрытое окно авто-проверки — теперь роняет тест.
      // По заголовку считать НЕЛЬЗЯ: после загрузки страницы <title>
      // «Blitz Stats» перетирает BrowserWindow title у обоих окон,
      // а порядок getAllWindows() зависит от платформы.
      // CDP без main-процесса: окна = страницы контекста, видимость —
      // document.visibilityState рендерера (скрытое окно = hidden).
      const allWins = [];
      for (const p of ctx.app.pages()) {
        allWins.push({
          visible: await p.evaluate(() => document.visibilityState === 'visible'),
        });
      }
      expect(allWins).toHaveLength(1);
      expect(allWins[0].visible).toBe(true);
    } finally {
      await closeApp(ctx);
    }
  });

  test('настройки открываются и закрываются', async () => {
    const ctx = await launchApp({ seed: null });
    try {
      const page = ctx.mainPage;
      await page.locator('#btnSettingsWelcome').click();
      await expect(page.locator('#stOverlay')).toBeVisible();
      // В оверлее два h2: заголовок «⚙ Настройки» и секция h2.lab
      // «Точность статистики» (diag-license230) — голый '#stOverlay h2'
      // даёт strict mode violation, заголовок берём без .lab.
      await expect(page.locator('#stOverlay h2:not(.lab)')).toContainText('Настройки');
      await expect(page.locator('#stOverlay button[data-settab="appearance"]')).toBeVisible();
      await page.locator('#btnSetCloseX').click();
      await expect(page.locator('#stOverlay')).toHaveCount(0);
    } finally {
      await closeApp(ctx);
    }
  });

  test('виджет: кнопка открывает плашку, двойной клик возвращает окно', async () => {
    const ctx = await launchApp({
      seed: seededStore({ widgetView: 'tanks', settings: { widgetShowTank: true } }),
    });
    try {
      const page = ctx.mainPage;
      await page.locator('#btnWidget').click();
      // CDP: состояние окон через страницы (title/visibilityState/
      // innerWidth), main-процесса в CDP нет.
      const winStates = async () => {
        const out = [];
        for (const p of ctx.app.pages()) {
          out.push(
            await p.evaluate(() => ({
              title: document.title,
              visible: document.visibilityState === 'visible',
              bounds: { width: window.innerWidth },
            })),
          );
        }
        return out;
      };
      await expect.poll(async () => (await winStates()).length).toBe(2);
      // Фаза 57 фронт Q: Playwright через CDP включает focus emulation —
      // document.visibilityState скрытого главного окна остаётся
      // 'visible' (smoke #65: visible=2 при mainWin.hide() в
      // setWidgetMode). Выключаем эмуляцию на главной странице, чтобы
      // visibilityState был настоящим; само скрытие не ослабляем:
      // ниже по-прежнему требуем ровно одно видимое окно.
      const cdpMain = await page.context().newCDPSession(page);
      await cdpMain.send('Emulation.setFocusEmulationEnabled', { enabled: false });
      await expect
        .poll(async () => page.evaluate(() => window.blitz.getState().then((st) => st.widgetMode)))
        .toBe(true);
      // Виджет появляется не мгновенно: на медленных раннерах Windows
      // окно создаётся дольше 5 с (таймаут по умолчанию) — 15 с.
      await expect
        .poll(async () => (await winStates()).filter((w) => w.visible).length, { timeout: 15000 })
        .toBe(1);
      // Гонка: BrowserWindow уже существует (полл выше видит 2 окна),
      // а его CDP-цель ещё не подключена — app.windows() может вернуть
      // только главное окно, и widget окажется undefined (TypeError на
      // waitForLoadState). Ждём, пока Playwright увидит обе страницы.
      await expect.poll(async () => ctx.app.pages().length, { timeout: 15000 }).toBe(2);
      const wins2 = ctx.app.pages();
      const widget = wins2.find((w) => w !== page) || wins2[1];
      await widget.waitForLoadState('domcontentloaded');
      await expect(widget.locator('body.widget')).toBeVisible();
      await expect(widget.locator('text=Ожидание боёв сессии…').first()).toBeVisible();
      // Двойной клик — по .w-item (текст сессии), а НЕ по центру .w-strip:
      // центр плашки (x≈220 из 440) при наведении мыши попадает на кнопку
      // вида ▦ (x=218..240) — кнопки плашки скрыты до :hover
      // (pointer-events:none → auto), а обработчик dblclick на плашке
      // игнорирует клики по кнопкам (closest('button')). Первый клик
      // переключает вид (асинхронно, через IPC), и от того, успел ли
      // перерендер до второго клика, зависит, куда попадёт dblclick —
      // гонка: на Linux успевает (тест зелёный), на Windows CI — нет
      // (main.visible остаётся false). .w-item — всегда не-кнопка.
      await widget.locator('.w-item').first().dblclick();
      await expect
        .poll(
          async () => {
            const states = await winStates();
            // Главное окно — по размеру (1120×780), НЕ по заголовку: после
            // загрузки страницы <title> «Blitz Stats» стоит у обоих окон
            // (в 2.2.5 виджет ставит свой заголовок, но на 2.2.4 его нет),
            // а find по заголовку возвращает первое окно в списке, порядок
            // которого зависит от платформы/фокуса — это и роняло тест.
            const main = states.find((w) => w.bounds && w.bounds.width >= 1000);
            return main ? main.visible : false;
          },
          { timeout: 15000 },
        )
        .toBe(true);
      await expect(page.locator('#tabSession')).toBeVisible();
      await expect
        .poll(async () => page.evaluate(() => window.blitz.getState().then((st) => st.widgetMode)))
        .toBe(false);
    } finally {
      await closeApp(ctx);
    }
  });

  test('версия приложения совпадает с ожидаемой', async () => {
    test.skip(!EXPECTED_VERSION, 'BLITZ_EXPECTED_VERSION не задан — проверку версии пропустить');
    const ctx = await launchApp({ seed: null });
    try {
      // CDP: версия через preload-мост (getState().version = APP_VERSION).
      const ver = await ctx.mainPage.evaluate(() =>
        window.blitz.getState().then((s) => s.version || s.appVersion),
      );
      expect(ver).toBe(EXPECTED_VERSION);
    } finally {
      await closeApp(ctx);
    }
  });
});

test.describe('smoke установленного .exe: ключ и сеть', () => {
  test('fake-key: неверный ключ даёт честную ошибку, а не зависание', async () => {
    test.setTimeout(120_000);
    const seed = seededStore();
    seed.settings.apiKey = 'FAKEKEY-INVALID-0000'; // заведомо неверный, не реальный ключ
    const ctx = await launchApp({ seed });
    try {
      const page = ctx.mainPage;
      await expect(page.locator('#btnRefresh')).toBeVisible();
      // Фаза 57 фронт Q: refreshStats в 2.3.0 сначала проверяет
      // лицензию/триал (ПJ-ТРИАЛ230) и без активного триала честно
      // отказывает ДО запроса к WG — lastApiError при этом не пишется,
      // и старый поллинг по нему ждал впустую все 60 с (smoke #65).
      // Сид не может подделать серверный триал-токен, поэтому неверный
      // ключ проверяем путём без лицензионного гейта: поиск по нику
      // (searchPlayersOnce: только requireApiKey, дальше настоящий
      // запрос к WG). Кнопку «Обновить» при этом тоже жмём: приложение
      // обязано остаться живым и показать честный отказ, а не зависнуть.
      await page.locator('#btnRefresh').click();
      await page.waitForTimeout(2000);
      const alive = await page.evaluate(() => window.blitz.getState());
      expect(alive.account.nickname).toBe('KoJlu6pu_B_qpoKyce_');
      const res = await page.evaluate(() =>
        window.blitz.searchPlayers('KoJlu6pu_B_qpoKyce_', 'eu'),
      );
      expect(res.ok).toBe(false);
      expect(res.reason).toBe('bad-key');
      expect(String(res.message || '')).toContain('Ключ Wargaming API неверный');
      const wins = ctx.app.pages();
      expect(wins.length).toBeGreaterThanOrEqual(1);
    } finally {
      await closeApp(ctx);
    }
  });

  test('offline: при недоступном API приложение не виснет', async () => {
    test.skip(
      !OFFLINE,
      'только при BLITZ_SMOKE_OFFLINE=1 (workflow блокирует сеть firewall-правилом)',
    );
    test.setTimeout(120_000);
    const seed = seededStore();
    seed.settings.apiKey = 'FAKEKEY-INVALID-0000';
    const ctx = await launchApp({ seed });
    try {
      const page = ctx.mainPage;
      await expect(page.locator('#btnRefresh')).toBeVisible();
      // Фаза 57 фронт Q: тот же класс, что fake-key, — refreshStats без
      // активного триала отказывает до сети и lastApiError не пишет,
      // поэтому недоступность API проверяем поиском по нику (без
      // лицензионного гейта): при firewall-блокировке запрос обязан
      // завершиться честной ошибкой за ограниченное время, а getState
      // — отвечать до и после, без зависания приложения.
      const t0 = Date.now();
      const res = await page.evaluate(() =>
        window.blitz.searchPlayers('KoJlu6pu_B_qpoKyce_', 'eu'),
      );
      const elapsedMs = Date.now() - t0;
      expect(res.ok).toBe(false);
      expect(String(res.message || '').length).toBeGreaterThan(0);
      expect(elapsedMs).toBeLessThan(60000);
      const t1 = Date.now();
      const state = await page.evaluate(() => window.blitz.getState());
      expect(Date.now() - t1).toBeLessThan(10000);
      expect(state.account.nickname).toBe('KoJlu6pu_B_qpoKyce_');
    } finally {
      await closeApp(ctx);
    }
  });
});
