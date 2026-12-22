'use strict';
/* buyer-audit-screens230.test.cjs — С12: план экранов/тем, DOM-пробник,
 * сверка с renderer/index.html и CI workflow. Свежий профиль/дефолты
 * проверяются статически: темы dataset-ом, store не сохраняется.
 * Запуск: node --test tools/buyer-audit-screens230.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const A = require('./buyer-audit-exe230.cjs');
const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const auditSrc = fs.readFileSync(path.join(__dirname, 'buyer-audit-exe230.cjs'), 'utf8');
const workflow = fs.readFileSync(
  path.join(root, '..', '.github', 'workflows', 'buyer-audit.yml'),
  'utf8',
);

// Ф56E: настоящий PNG (RGB, filter 0) для seeded захватов:
// стабилизация сравнивает пиксели вне масок времени, строковые
// fake-файлы повторение кадра не доказывают.
function encodePng(width, height, mutate) {
  const zlib = require('node:zlib');
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3), 40);
  for (let y = 0; y < height; y++) raw[y * (1 + width * 3)] = 0;
  if (mutate) mutate(raw, width);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function fillRect(raw, width, x0, y0, x1, y1, value) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * (1 + width * 3) + 1 + x * 3;
      raw[i] = value;
      raw[i + 1] = value;
      raw[i + 2] = value;
    }
  }
}
// Кадр тематического размера с масками времени screenshot-diff:
// flip = растровый флип текстовых строк y352-448 (buyer #55),
// clock = цифры часов/обратного отсчёта внутри поименных масок.
function themedPng(variant) {
  return encodePng(1008, 600, (raw, width) => {
    if (variant.flip) fillRect(raw, width, 100, 352, 900, 448, 200);
    if (variant.tick) fillRect(raw, width, 100, 100, 100 + variant.tick * 40, 140, 220);
    if (variant.clock) {
      fillRect(raw, width, 900, 210, 930, 228, 240);
      fillRect(raw, width, 320, 428, 360, 440, 240);
      fillRect(raw, width, 500, 428, 560, 440, 240);
    }
  });
}
const plainPng = () => encodePng(320, 200);

// Фаза 46: фейки CDP-транспорта для unit-proof без Windows/exe.
// platform:'linux' в opts обязателен: на Windows-CI killProcessTree
// иначе пошёл бы в настоящий taskkill по фейковому pid.
function fakeBuyerProc(events, pid) {
  const { EventEmitter } = require('node:events');
  const proc = new EventEmitter();
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.pid = pid || 4242;
  proc.exitCode = null;
  proc.signalCode = null;
  proc.kill = () => {
    events.push('proc.kill');
    proc.exitCode = 0;
    queueMicrotask(() => proc.emit('exit', 0, null));
    return true;
  };
  return proc;
}
function fakeCdpDeps(events, options) {
  const o = options || {};
  const captured = {};
  const proc = fakeBuyerProc(events, o.pid);
  const pages = o.pages || [{ url: () => 'file:///C:/Blitz Stats/renderer/index.html' }];
  const browser = {
    contexts: () => [{ pages: () => pages }],
    close: async () => {
      events.push('browser.close');
    },
  };
  const deps = {
    pickPort: async () => o.port || 54321,
    spawn: (exe, args, spawnOpts) => {
      captured.exe = exe;
      captured.args = args;
      captured.spawnOpts = spawnOpts;
      queueMicrotask(() => {
        if (o.stderr) proc.stderr.emit('data', o.stderr);
        if (o.spawnError) proc.emit('error', new Error(o.spawnError));
        else proc.emit('spawn');
      });
      return proc;
    },
    fetch:
      o.fetch ||
      (async (url) => {
        captured.fetchUrl = url;
        return {
          ok: true,
          json: async () => ({ Browser: 'Chrome/seeded', webSocketDebuggerUrl: 'ws://seeded' }),
        };
      }),
    chromium: {
      connectOverCDP: async (endpoint) => {
        captured.endpoint = endpoint;
        events.push('connectOverCDP');
        return browser;
      },
    },
  };
  return { deps, captured, proc, browser };
}
const CDP_TEST_OPTS = {
  platform: 'linux',
  launchTimeoutMs: 1000,
  cdpTimeoutMs: 300,
  firstWindowTimeoutMs: 300,
  pollMs: 5,
};

test('С12: план = полная матрица экранов × тем (5×6=30)', () => {
  const all = A.planScreenshots([
    'tabMain',
    'tabVehicles',
    'tabSession',
    'tabProgress',
    'tabGames',
  ]);
  assert.equal(all.shots.length, 30);
  assert.deepEqual(all.missingRequired, []);
  assert.equal(all.shots[0].file, 'screen-main-theme-premium.png');
  assert.equal(all.shots[29].file, 'screen-games-theme-ice.png');
  for (const theme of A.AUDIT_THEMES) {
    assert.equal(all.shots.filter((x) => x.theme === theme).length, 5, theme);
  }
  const noGames = A.planScreenshots(['tabMain', 'tabVehicles', 'tabSession', 'tabProgress']);
  assert.equal(noGames.shots.length, 24);
  assert.deepEqual(noGames.missingRequired, []);
  const welcome = A.planScreenshots([]);
  assert.equal(welcome.shots.length, 0);
  assert.deepEqual(welcome.missingRequired, ['main', 'vehicles', 'session', 'progress']);
  const expected = A.expectedScreenshotFiles();
  assert.equal(expected.length, 34);
  assert.equal(new Set(expected).size, 34);
  assert.ok(expected.includes('screen-settings-license.png'));
});

test('С12: синтетический профиль без ключа, дефолты не предвключены', () => {
  const F = require('./buyer-audit-fixture230.cjs');
  const store = F.fixtureStore('2026-12-13T00:00:00.000Z');
  assert.equal(store.settings.apiKey, '');
  assert.equal(store.settings.uiTheme, 'premium');
  // Фаза 49 (Buyer #38): без пройденных onboarding/tour синтетический
  // профиль не попадал на главные экраны (welcome/onboarding шаг 1/3,
  // шестерёнка не найдена). Полный экран — account+career, плашки
  // онбординга/тура гасят именно эти два флага.
  assert.equal(store.settings.onboardingDone, true);
  assert.equal(store.settings.tourDone, true);
  assert.equal(store.account.nickname, 'BuyerAudit');
  assert.equal(store.account.account_id, 900000001);
  assert.equal(store.career.nickname, 'BuyerAudit');
  assert.equal(store.career.accountId, 900000001);
  assert.ok(store.career.regularBattles > 0);
  assert.equal(store.clanStats.tag, 'AUDIT');
  assert.equal(store.clanStats.careers.length, 3);
  assert.ok(!('widgetShowTank' in store.settings));
  assert.match(auditSrc, /runFixturePhase/);
  assert.match(auditSrc, /writeFixtureProfile/);
});

test('С12: темы аудита = UI_THEMES renderer, вкладки существуют в DOM исходника', () => {
  const themesBlock = index.match(/const UI_THEMES = \[([\s\S]*?)\];/);
  assert.ok(themesBlock, 'UI_THEMES найден');
  const uiThemes = [...themesBlock[1].matchAll(/\{ v: '([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...A.AUDIT_THEMES], uiThemes);
  for (const s of A.AUDIT_SCREENS) {
    assert.ok(index.includes('id="' + s.tabId + '"'), s.tabId);
  }
});

test('С12: DOM-пробник — известные значения', () => {
  assert.equal(
    A.summarizeDomProbe({ screen: 'main', controls: 40, horizontalOverflowPx: 0 }).ok,
    true,
  );
  const bad = A.summarizeDomProbe({
    screen: 'session',
    controls: 0,
    horizontalOverflowPx: 24,
    undefinedHits: 2,
    brokenImages: 1,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.problems.length, 4);
  assert.equal(A.summarizeDomProbe(null).ok, false);
});

test('С12: аудит не сохраняет настройки и возвращает дефолт перед инвентарём', () => {
  assert.ok(!auditSrc.includes('saveSettings'), 'нет saveSettings в аудите');
  // Фаза 53 (buyer #42): прямой записи dataset.uiTheme/scheme в
  // аудите нет — render приложения затирал её из настроек, все
  // темы снимались premium. Тема меняется только плиткой
  // настроек, дефолт свежего профиля аудит не трогает.
  assert.ok(!/dataset\.uiTheme\s*=/.test(auditSrc), 'нет прямой записи dataset.uiTheme');
  assert.ok(!/dataset\.scheme\s*=/.test(auditSrc), 'нет прямой записи dataset.scheme');
  assert.match(auditSrc, /data-ui-theme-btn/);
  assert.match(auditSrc, /applyThemeViaSettings\(win, theme\)/);
  assert.match(auditSrc, /defaultsUntouched: true/);
  assert.match(auditSrc, /freshProfileDir/);
});

test('С12/Ф55: CI workflow — buyer-audit + screenshot-diff с эталонами СВОЕГО раннера', () => {
  assert.match(workflow, /buyer-audit-exe230\.cjs --out buyer-audit-out/);
  assert.match(workflow, /screenshot-diff\.cjs --dir buyer-audit-out --runner/);
  // Фаза 55: манифест поименно по matrix.os, единого эталона нет —
  // 1008x689 (windows-2022) против 1008x681 (windows-2025) ронял
  // вторую ногу без дефекта продукта.
  assert.match(workflow, /buyer-audit-etalons-\$\{\{ matrix\.os \}\}\.json/);
  assert.ok(!workflow.includes('tools/buyer-audit-etalons.json'), 'единый манифест запрещён');
  // Фаза31: workflow ужесточён до ::error:: (без эталонов diff не
  // выполнен — это провал, а не предупреждение).
  assert.match(workflow, /::error::Эталоны buyer-audit для \$\{\{ matrix\.os \}\} не закоммичены/);
  assert.match(workflow, /buyer-audit-etalons-\$\{\{ matrix\.os \}\}\.candidate\.json" --update/);
  assert.match(workflow, /BLITZ_E2E_STRICT: "1"/);
});

test('DEL-H2: настройки ключей/лицензии в плане скриншотов, вкладки есть в DOM', () => {
  assert.deepEqual(
    A.planSettingsScreenshots().map((s) => s.file),
    ['screen-settings-keys.png', 'screen-settings-license.png'],
  );
  for (const s of A.AUDIT_SETTINGS) {
    assert.ok(index.includes("tab('" + s.setTab + "'"), s.setTab);
  }
  assert.match(auditSrc, /btnSettingsWelcome/);
  assert.match(auditSrc, /btnSetCloseX/);
});

test('DEL-H2: дубль функции на экране — проблема, разные функции — нет', () => {
  // welcome: сохранить+проверить+клан по одному — чисто
  assert.deepEqual(
    A.duplicateFunctionProblems('welcome', [
      'btnSaveKeyLogin',
      'btnCheckKeyLogin',
      'btnSearchClan',
    ]),
    [],
  );
  // настройки-ключи поверх welcome без учёта оверлея дали бы дубль;
  // пробник режет под-оверлейные контроли, чистая функция ловит оба id
  const dup = A.duplicateFunctionProblems('settings:keys', ['btnSaveKey', 'btnSaveKeyLogin']);
  assert.equal(dup.length, 1);
  assert.match(dup[0], /save-key/);
  assert.equal(
    A.duplicateFunctionProblems('main', ['btnSearchClan', 'btnSearchClanMain']).length,
    1,
  );
  assert.deepEqual(A.duplicateFunctionProblems('main', ['btnSearchClanMain', 'btnLicStrip']), []);
  const probe = A.summarizeDomProbe({
    screen: 'settings:license',
    controls: 10,
    visibleFunctionIds: ['btnLicActivate', 'btnLicStrip'],
  });
  assert.equal(probe.ok, true);
});

test('С12: состояние свежего профиля классифицируется честно', () => {
  assert.equal(A.classifyAuditState(['tabMain'], []), 'account');
  assert.equal(A.classifyAuditState([], ['btnSaveKeyLogin', 'btnSearchClan']), 'welcome');
  assert.equal(A.classifyAuditState([], []), 'unknown');
  assert.match(auditSrc, /синтетический профиль без ключа/);
});

test('С12: screenshot-diff — эталон, изменение хэша, пропавший снимок', () => {
  const D = require('./screenshot-diff.cjs');
  const png = (w, h, fill) => {
    const b = Buffer.alloc(33, fill);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(b, 0);
    b.write('IHDR', 12, 'ascii');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };
  const manifest = { 'a.png': D.describe(png(100, 50, 1)) };
  assert.deepEqual(D.diffManifest({ 'a.png': D.describe(png(100, 50, 1)) }, manifest), {
    problems: [],
    changed: [],
    maskedOnly: [],
    aaOnly: [],
    bgResample: [],
    excluded: [],
  });
  assert.deepEqual(D.diffManifest({ 'a.png': D.describe(png(100, 50, 2)) }, manifest).changed, [
    'a.png',
  ]);
  assert.equal(D.diffManifest({}, manifest).problems.length, 1);
  assert.equal(
    D.diffManifest({ 'a.png': D.describe(png(90, 50, 1)) }, manifest).problems.length,
    1,
  );
});

test('фаза 44 фронт B: зависание = failure с этапом, не cancelled job (#30)', async () => {
  // step timeouts ниже job timeout 30: шаг назван, always-артефакт жив
  assert.match(workflow, /Buyer-audit packed exe[\s\S]{0,200}timeout-minutes: 12/);
  assert.match(workflow, /Install Playwright[\s\S]{0,200}timeout-minutes: 5/);
  assert.match(workflow, /timeout-minutes: 30/);
  // evidence пишет Node в UTF-8, пайпа PowerShell Out-File нет
  assert.match(workflow, /prun230\.cjs plan --out buyer-audit-out\/prun-plan\.json/);
  assert.match(workflow, /prun230\.cjs eventlog-capture buyer-audit-out\/eventlog\.txt/);
  assert.ok(!/prun230\.cjs plan \| Out-File/.test(workflow), 'нет Out-File пайпа плана');
  assert.ok(!/wevtutil[^\n]*Out-File/.test(workflow), 'нет Out-File пайпа eventlog');
  // внутренний дедлайн и прогресс до рискованных await
  assert.equal(A.deadlineMsFromEnv({}), 600000);
  assert.equal(A.deadlineMsFromEnv({ BLITZ_BUYER_AUDIT_DEADLINE_MS: '1' }), 30000);
  assert.match(auditSrc, /buyer-audit-progress\.json/);
  assert.match(auditSrc, /deadline-exceeded/);
  assert.ok(!/await app\.close\(\)/.test(auditSrc), 'close только через closeApp с таймаутом');
  // seeded: зависший await отклоняется по таймауту с именем этапа
  await assert.rejects(
    A.withTimeout(new Promise(() => {}), 20, 'seeded-hang'),
    /buyer-audit timeout 20ms: seeded-hang/,
  );
  assert.equal(await A.withTimeout(Promise.resolve(7), 1000, 'ok'), 7);
});

test('фаза 45 фронт A: EBUSY cleanup не маскирует, launch/firstWindow диагноз (#32)', async () => {
  const os = require('node:os');
  const config = require('./playwright.electron230.config.cjs');
  // Windows CI launch args: GPU-путь и first-run выключены
  for (const arg of ['--disable-gpu', '--disable-software-rasterizer', '--no-first-run']) {
    assert.ok(config.launchArgs.includes(arg), arg);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buyer45-'));
  try {
    // seeded EBUSY: cleanup не бросает, retry-опции переданы,
    // warning в progress, этап и исходная ошибка не затёрты
    A.writeProgress(tmp, 'fresh:launch-failed', { error: 'исходный timeout' });
    let rmOpts = null;
    const res = A.cleanupProfile(path.join(tmp, 'profile'), tmp, (_dir, opts) => {
      rmOpts = opts;
      const err = new Error(
        "EBUSY: resource busy or locked, unlink 'declarative_performance_observer.db'",
      );
      err.code = 'EBUSY';
      throw err;
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EBUSY');
    assert.ok(rmOpts.maxRetries >= 3, 'maxRetries');
    assert.ok(rmOpts.retryDelay > 0, 'retryDelay');
    const progress = JSON.parse(
      fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'),
    );
    assert.equal(progress.stage, 'fresh:launch-failed');
    assert.equal(progress.error, 'исходный timeout');
    assert.match(progress.cleanupWarning, /EBUSY/);
    // seeded spawn failure: исходная ошибка сохранена, честный
    // диагноз, этап launch-failed, evidence-лог написан
    const launchEvents = [];
    const failLaunch = fakeCdpDeps(launchEvents, { spawnError: 'seeded spawn ENOENT' });
    await assert.rejects(
      A.launchApp(failLaunch.deps, { exePath: 'x.exe' }, path.join(tmp, 'p1'), tmp, 'fresh', {
        ...CDP_TEST_OPTS,
      }),
      /fresh launch failed: seeded spawn ENOENT \[.*spawn/,
    );
    assert.ok(failLaunch.captured.args.includes('--disable-gpu'));
    let stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fresh:launch-failed');
    assert.match(stage.diagnosis, /spawn/);
    assert.match(fs.readFileSync(path.join(tmp, 'buyer-audit-app.log'), 'utf8'), /diagnosis/);
    // seeded firstWindow: в CDP только about:blank — процесс убит,
    // stderr в evidence, этап firstWindow-failed отделён от launch/cdp
    const winEvents = [];
    const noWin = fakeCdpDeps(winEvents, {
      pages: [{ url: () => 'about:blank' }],
      stderr: 'seeded-stderr-boom\n',
    });
    await assert.rejects(
      A.launchApp(noWin.deps, { exePath: 'x.exe' }, 'p2', tmp, 'fixture', {
        ...CDP_TEST_OPTS,
        firstWindowTimeoutMs: 60,
      }),
      /fixture firstWindow failed: окно приложения не появилось/,
    );
    assert.ok(winEvents.includes('proc.kill'), 'дерево процесса убито: ' + winEvents.join(','));
    stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fixture:firstWindow-failed');
    assert.equal(stage.killed, true);
    assert.match(stage.appOutputTail, /seeded-stderr-boom/);
    assert.match(
      fs.readFileSync(path.join(tmp, 'buyer-audit-app.log'), 'utf8'),
      /seeded-stderr-boom/,
    );
    // killApp(null) — честный диагноз, не throw и не тихий пропуск
    assert.equal((await A.killApp(null, 'fresh', tmp)).killed, false);
    // статика класса: голого rmSync профиля и clearTimeout(deadline)
    // в finally больше нет, main выходит форсом
    assert.ok(!/fs\.rmSync\(profile/.test(auditSrc), 'нет голого rmSync профиля');
    assert.ok(!auditSrc.includes('clearTimeout(deadline)'), 'deadline не очищается до выхода');
    assert.match(auditSrc, /maxRetries: 10/);
    assert.match(auditSrc, /phase \+ ':launch'/);
    assert.match(auditSrc, /phase \+ ':cdp'/);
    assert.match(auditSrc, /phase \+ ':firstWindow'/);
    assert.match(auditSrc, /buyer-audit-app\.log/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('фаза 46 фронт A: buyer через CDP, fuse покупателю не ослаблен (#34)', async () => {
  const os = require('node:os');
  // Статический контракт опции B: Electron-launch через Node-
  // инспектор и main evaluate отсутствуют, spawn+CDP на месте.
  assert.ok(!auditSrc.includes('_electron'), 'нет Electron-launch Playwright');
  assert.ok(!auditSrc.includes('app.evaluate'), 'нет main evaluate (в CDP его нет)');
  assert.match(auditSrc, /require\('node:child_process'\)/);
  assert.match(auditSrc, /spawnImpl\(\s*env\.exePath/);
  assert.match(auditSrc, /'--remote-debugging-port=' \+ port/);
  assert.match(auditSrc, /'--remote-debugging-address=127\.0\.0\.1'/);
  assert.match(auditSrc, /endpoint \+ '\/json\/version'/);
  assert.match(auditSrc, /chromium\.connectOverCDP\(endpoint\)/);
  assert.match(auditSrc, /server\.listen\(0, '127\.0\.0\.1'/, 'порт свободный динамический');
  assert.match(auditSrc, /BLITZ_E2E: '1'/);
  assert.match(auditSrc, /'taskkill',\s*\['\/PID', String\(pid\), '\/T', '\/F'\]/);
  // Fuse не тронут аудитом и остаётся false для покупателя.
  assert.ok(!auditSrc.includes('flipFuses') && !auditSrc.includes('set-fuses'));
  const fusesSrc = fs.readFileSync(path.join(root, 'tools', 'set-fuses.js'), 'utf8');
  assert.match(fusesSrc, /\[FuseV1Options\.EnableNodeCliInspectArguments\]: false/);
  // Порт реально свободный и валидный, служебные страницы режутся.
  const freePort = await A.pickFreePort();
  assert.ok(freePort > 0 && freePort < 65536, 'freePort=' + freePort);
  assert.equal(A.isAppPageUrl('about:blank'), false);
  assert.equal(A.isAppPageUrl('devtools://devtools/bundled/inspector.html'), false);
  assert.equal(A.isAppPageUrl('file:///C:/app/renderer/index.html'), true);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buyer46-'));
  try {
    // Успех: spawn exe с CDP-аргументами и BLITZ_E2E, endpoint
    // опрошен, connectOverCDP по нему, окно — страница приложения,
    // а не about:blank/devtools из того же контекста.
    const events = [];
    const ok = fakeCdpDeps(events, {
      pages: [
        { url: () => 'about:blank' },
        { url: () => 'devtools://devtools/bundled/inspector.html' },
        { url: () => 'file:///C:/Blitz Stats/renderer/index.html' },
      ],
    });
    const launched = await A.launchApp(
      ok.deps,
      { exePath: 'C:\\Blitz Stats.exe' },
      path.join(tmp, 'profile'),
      tmp,
      'fresh',
      { ...CDP_TEST_OPTS },
    );
    assert.equal(ok.captured.exe, 'C:\\Blitz Stats.exe');
    assert.ok(ok.captured.args.includes('--user-data-dir=' + path.join(tmp, 'profile')));
    assert.ok(ok.captured.args.includes('--remote-debugging-port=54321'));
    assert.ok(ok.captured.args.includes('--remote-debugging-address=127.0.0.1'));
    assert.equal(ok.captured.spawnOpts.env.BLITZ_E2E, '1');
    assert.equal(ok.captured.fetchUrl, 'http://127.0.0.1:54321/json/version');
    assert.equal(ok.captured.endpoint, 'http://127.0.0.1:54321');
    assert.match(launched.win.url(), /renderer\/index\.html/);
    let stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fresh:firstWindow-ok');
    assert.equal(stage.port, 54321);
    // Закрытие: browser.close() CDP exe не убивает — после него
    // процесс убит явно и exit дождались (порядок событий).
    const closed = await A.closeApp(launched.app, 'fresh', tmp, { platform: 'linux' });
    assert.equal(closed.killed, true);
    assert.ok(
      events.indexOf('browser.close') < events.indexOf('proc.kill'),
      'browser.close раньше явного kill: ' + events.join(','),
    );
    assert.equal(ok.proc.exitCode, 0);
    // CDP не поднялся: отдельный этап cdp-failed с диагнозом,
    // дерево процесса убито, а не висит до step timeout.
    const cdpEvents = [];
    const noCdp = fakeCdpDeps(cdpEvents, {
      fetch: async () => {
        throw new Error('seeded ECONNREFUSED');
      },
    });
    await assert.rejects(
      A.launchApp(noCdp.deps, { exePath: 'x.exe' }, 'p3', tmp, 'fresh', {
        ...CDP_TEST_OPTS,
        cdpTimeoutMs: 60,
      }),
      /fresh cdp failed: CDP endpoint не поднялся.*seeded ECONNREFUSED/,
    );
    assert.ok(cdpEvents.includes('proc.kill'), 'exe убит после cdp-failed');
    stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fresh:cdp-failed');
    assert.match(stage.diagnosis, /CDP не подключился/);
    assert.equal(stage.killed, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('фаза 47 фронт B: ERR_FILE_NOT_FOUND evidence — asar renderer/*, URL, stage (#36)', async () => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buyer47-'));
  // Фейковый app.asar по формату заголовка: renderer/index.html в
  // нём НЕТ (buyer #36), toast есть — evidence обязан назвать оба
  // факта поименно, а не «окно не загрузилось».
  const writeAsar = (file, names) => {
    const files = {};
    for (const name of names) {
      const parts = name.split('/');
      let node = files;
      for (const part of parts.slice(0, -1)) {
        if (!node[part]) node[part] = { files: {} };
        node = node[part].files;
      }
      node[parts[parts.length - 1]] = { size: 1, offset: '0' };
    }
    const json = Buffer.from(JSON.stringify({ files }), 'utf8');
    const head = Buffer.alloc(16);
    head.writeUInt32LE(4, 0);
    head.writeUInt32LE(json.length + 8, 4);
    head.writeUInt32LE(json.length + 4, 8);
    head.writeUInt32LE(json.length, 12);
    fs.writeFileSync(file, Buffer.concat([head, json, Buffer.from('x')]));
  };
  try {
    const appDir = path.join(tmp, 'win-unpacked');
    fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
    const exePath = path.join(appDir, 'Blitz Stats.exe');
    fs.writeFileSync(exePath, 'exe');
    const asarPath = path.join(appDir, 'resources', 'app.asar');
    writeAsar(asarPath, ['main.js', 'renderer/toast.html']);
    const listed = A.listAsarEntries(asarPath);
    assert.equal(listed.exists, true);
    assert.deepEqual(listed.entries, ['main.js', 'renderer/toast.html']);
    assert.equal(A.listAsarEntries(path.join(tmp, 'нет.asar')).exists, false);
    fs.writeFileSync(path.join(tmp, 'битый.asar'), 'не asar');
    assert.ok(A.listAsarEntries(path.join(tmp, 'битый.asar')).error, 'битый asar назван');
    assert.equal(
      A.asarTargetFromUrl('file:///C:/app/resources/app.asar/renderer/index.html?mode=full'),
      'renderer/index.html',
    );
    assert.equal(A.asarTargetFromUrl('file:///C:/app/renderer/index.html'), null);

    // Страница ошибки Chromium: окно создано, CDP жив, текст ERR_*.
    const errorUrl =
      'file:///' + appDir.replace(/\\/g, '/') + '/resources/app.asar/renderer/index.html?mode=full';
    const events = [];
    const bad = fakeCdpDeps(events, {
      pages: [
        {
          url: () => errorUrl,
          on: () => {},
          evaluate: async () => ({
            href: errorUrl,
            title: 'Blitz Stats',
            readyState: 'complete',
            text: 'ERR_FILE_NOT_FOUND',
            hasAppMarker: false,
          }),
        },
      ],
    });
    await assert.rejects(
      A.launchApp(bad.deps, { exePath }, path.join(tmp, 'profile'), tmp, 'fresh', {
        ...CDP_TEST_OPTS,
        loadInspectMs: 100,
      }),
      /fresh load failed: ERR_FILE_NOT_FOUND .*renderer\/index\.html.*targetPresent=false/,
    );
    assert.ok(events.includes('proc.kill'), 'exe убит после load-failed');
    const evidence = JSON.parse(
      fs.readFileSync(path.join(tmp, 'buyer-audit-load-failure.json'), 'utf8'),
    );
    assert.equal(evidence.errorCode, 'ERR_FILE_NOT_FOUND');
    assert.equal(evidence.errorUrl, errorUrl);
    assert.equal(evidence.stage, 'fresh:firstWindow');
    assert.equal(evidence.targetEntry, 'renderer/index.html');
    assert.equal(evidence.targetPresent, false);
    assert.equal(evidence.rendererAbsent, false);
    assert.deepEqual(evidence.rendererEntries, ['renderer/toast.html']);
    assert.equal(evidence.asarExists, true);
    assert.ok(evidence.resourcesEntries.includes('app.asar'));
    let stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fresh:load-failed');
    assert.equal(stage.detectedAtStage, 'fresh:firstWindow');
    assert.deepEqual(stage.rendererEntries, ['renderer/toast.html']);
    assert.match(
      fs.readFileSync(path.join(tmp, 'buyer-audit-app.log'), 'utf8'),
      /load-failure .*ERR_FILE_NOT_FOUND.*renderer\/toast\.html/,
    );
    // Финальный failed не затирает этап провала.
    A.writeFailedProgress(tmp, 'failed', 'seeded');
    stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'failed');
    assert.equal(stage.lastStage, 'fresh:load-failed');

    // requestfailed навигации после инспекции — evidence по событию
    // с текущим этапом progress; подресурс вердиктом не становится.
    const handlers = {};
    const watchWin = { on: (name, fn) => (handlers[name] = fn) };
    A.writeProgress(tmp, 'fresh:inventory');
    A.attachLoadFailureWatch(watchWin, { exePath }, tmp, 'fresh');
    handlers.requestfailed({
      url: () => errorUrl,
      failure: () => ({ errorText: 'net::ERR_FILE_NOT_FOUND' }),
      isNavigationRequest: () => true,
    });
    const afterWatch = JSON.parse(
      fs.readFileSync(path.join(tmp, 'buyer-audit-load-failure.json'), 'utf8'),
    );
    assert.equal(afterWatch.stage, 'fresh:inventory');
    assert.equal(afterWatch.history.length, 2);
    // Целый asar + маркер приложения — загрузка не фейлится.
    writeAsar(asarPath, ['main.js', 'renderer/index.html', 'renderer/toast.html']);
    const okEvents = [];
    const ok = fakeCdpDeps(okEvents, {
      pages: [
        {
          url: () => errorUrl,
          on: () => {},
          evaluate: async () => ({
            href: errorUrl,
            title: 'Blitz Stats',
            readyState: 'complete',
            text: 'Статистика',
            hasAppMarker: true,
          }),
        },
      ],
    });
    const launched = await A.launchApp(
      ok.deps,
      { exePath },
      path.join(tmp, 'profile2'),
      tmp,
      'fresh',
      { ...CDP_TEST_OPTS, loadInspectMs: 100 },
    );
    assert.equal(launched.win.url(), errorUrl);
    await A.closeApp(launched.app, 'fresh', tmp, { platform: 'linux' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('фаза 49 фронт B: ожидание рендера с дедлайном, диагноз unknown, профиль-доказательство (#38)', async () => {
  const os = require('node:os');
  // classify не врёт: welcome под модалкой (маркеры в DOM, видимых
  // функций нет) — welcome; одинокий btnSettings без вкладок —
  // unknown, а не выдуманный account.
  assert.equal(A.classifyAuditState([], [], ['btnSettingsWelcome', 'stOverlay']), 'welcome');
  assert.equal(A.classifyAuditState([], ['btnSettingsWelcome'], []), 'welcome');
  assert.equal(A.classifyAuditState([], [], ['btnSettings']), 'unknown');
  assert.equal(A.classifyAuditState(['tabMain'], [], ['btnSettingsWelcome']), 'account');

  const skeleton = {
    screen: 'main',
    tabIds: [],
    visibleFunctionIds: [],
    markerIds: [],
    visibleMarkerIds: [],
    overlayIds: [],
    skeleton: true,
    readyState: 'complete',
    headings: [],
    controls: 0,
  };
  const welcome = {
    ...skeleton,
    visibleFunctionIds: ['btnSaveKeyLogin', 'btnSearchClan'],
    markerIds: ['btnSettingsWelcome', 'btnSaveKeyLogin', 'btnSearchClan'],
    visibleMarkerIds: ['btnSettingsWelcome'],
    skeleton: false,
    controls: 20,
  };
  const seqWin = (seq) => {
    let n = 0;
    return { evaluate: async () => seq[Math.min(n++, seq.length - 1)] };
  };
  // seeded медленный рендер buyer #38: скелет, скелет, welcome —
  // ожидание дожидается шестерёнки, а не сдаётся на 600 мс.
  const waited = await A.waitForAuditState(seqWin([skeleton, skeleton, welcome]), 'main', {
    require: 'gear',
    pollMs: 5,
    deadlineMs: 5000,
  });
  assert.equal(waited.state, 'welcome');
  assert.equal(waited.timedOut, false);
  assert.equal(waited.attempts, 3);
  // seeded fixture: вкладки появляются позже первого пробника.
  const account = {
    ...skeleton,
    tabIds: ['tabMain', 'tabVehicles', 'tabSession', 'tabProgress', 'tabGames'],
    markerIds: ['tabMain', 'tabVehicles', 'tabSession', 'tabProgress', 'btnSettings'],
    skeleton: false,
    controls: 80,
  };
  const waitedTabs = await A.waitForAuditState(seqWin([skeleton, account]), 'fixture:main', {
    require: 'tabs',
    pollMs: 5,
    deadlineMs: 5000,
  });
  assert.equal(waitedTabs.state, 'account');
  assert.equal(waitedTabs.attempts, 2);
  // seeded вечный скелет: дедлайн, unknown и диагноз поименно —
  // какие id в DOM, каких нет, скелет и ожидание названы.
  const timedOut = await A.waitForAuditState(seqWin([skeleton]), 'fixture:main', {
    require: 'tabs',
    pollMs: 5,
    deadlineMs: 30,
  });
  assert.equal(timedOut.state, 'unknown');
  assert.equal(timedOut.timedOut, true);
  const diagnosis = A.auditStateDiagnosis('fixture', timedOut.probe, timedOut);
  assert.match(diagnosis, /markerIds=\[нет\]/);
  assert.match(diagnosis, /отсутствуют=\[tabMain,tabVehicles,tabSession,tabProgress/);
  assert.match(diagnosis, /btnSettingsWelcome/);
  assert.match(diagnosis, /skeleton=true/);
  assert.match(diagnosis, /дедлайн-исчерпан/);
  // ошибка evaluate при перерендере не роняет ожидание.
  let calls = 0;
  const flaky = {
    evaluate: async () => {
      calls += 1;
      if (calls === 1) throw new Error('seeded context destroyed');
      return welcome;
    },
  };
  const recovered = await A.waitForAuditState(flaky, 'main', {
    require: 'gear',
    pollMs: 5,
    deadlineMs: 5000,
  });
  assert.equal(recovered.state, 'welcome');
  assert.equal(recovered.attempts, 2);
  // waitForDomId: id появляется со второй попытки; отсутствующий
  // честно false по дедлайну, без throw.
  let idCalls = 0;
  assert.equal(
    await A.waitForDomId({ evaluate: async () => ++idCalls >= 2 }, 'setTab-keys', {
      pollMs: 5,
      deadlineMs: 5000,
    }),
    true,
  );
  assert.equal(
    await A.waitForDomId({ evaluate: async () => false }, 'setTab-нет', {
      pollMs: 5,
      deadlineMs: 30,
    }),
    false,
  );

  // profileEvidence: каталог только с исходным store.json =
  // профиль приложением не использован; с файлами Chromium и
  // переписанным store — использован, ник фикстуры подтверждён.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buyer49-'));
  try {
    const F = require('./buyer-audit-fixture230.cjs');
    F.writeFixtureProfile(tmp);
    const untouched = A.profileEvidence(tmp, 'BuyerAudit');
    assert.deepEqual(untouched.entries, ['store.json']);
    assert.equal(untouched.accountIsExpected, true);
    assert.equal(untouched.onboardingDone, true);
    assert.equal(untouched.tourDone, true);
    fs.writeFileSync(path.join(tmp, 'Local State'), '{}');
    fs.mkdirSync(path.join(tmp, 'Cache'));
    const used = A.profileEvidence(tmp, 'BuyerAudit');
    assert.equal(used.entriesCount, 3);
    assert.equal(used.storePresent, true);
    assert.ok(used.storeBytes > 0);
    assert.equal(A.profileEvidence(path.join(tmp, 'нет'), null).entriesCount, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Статика класса: обе фазы ждут рендер с дедлайном, скриншот
  // fresh после ожидания, unknown/шестерёнка/профиль — проблемы с
  // диагнозом, а не тихий пропуск; фиксированного ожидания
  // первого пробника fixture больше нет.
  assert.match(auditSrc, /waitForAuditState\(win, 'main', \{ require: 'gear' \}\)/);
  assert.match(auditSrc, /waitForAuditState\(win, 'fixture:main', \{ require: 'tabs' \}\)/);
  assert.ok(
    auditSrc.indexOf("writeProgress(outDir, 'fresh:wait-render')") <
      auditSrc.indexOf("writeProgress(outDir, 'fresh:first-screenshot')"),
    'скриншот fresh после ожидания рендера',
  );
  assert.ok(
    !/checkPageLoaded\(win, env, outDir, 'fixture'\);\s*await win\.waitForTimeout\(600\)/.test(
      auditSrc,
    ),
  );
  assert.match(auditSrc, /auditState=unknown/);
  assert.match(auditSrc, /auditStateDiagnosis\('fresh:settings', waitedGear\.probe, waitedGear\)/);
  assert.match(auditSrc, /каталог профиля не использован приложением/);
  assert.match(auditSrc, /каталог профиля пуст после закрытия/);
  assert.match(auditSrc, /markerIds:/);
  assert.match(auditSrc, /overlayIds:/);
});

test('фаза 52 фронт B: inventory переживает reload сторожа, dead=0 не маскирует отсутствие экранов (buyer #41)', async () => {
  const navError = () =>
    new Error(
      'page.evaluate: Execution context was destroyed, most likely because of a navigation',
    );
  assert.equal(A.isNavigationDestroyedError(navError()), true);
  assert.equal(A.isNavigationDestroyedError(new Error('seeded boom')), false);
  assert.equal(
    A.DANGER_RE.test('Обновить окно'),
    false,
    'кнопка сторожа кликается и доказывает reload, а не skipped-danger',
  );

  // Повтор evaluate после навигации с дедлайном: две навигации —
  // успех с третьей попытки; обычная ошибка — сразу, без повторов;
  // вечная навигация — дедлайн с этапом, попытками и ошибкой.
  let calls = 0;
  const flaky = {
    evaluate: async () => {
      calls += 1;
      if (calls < 3) throw navError();
      return 'ok';
    },
  };
  assert.equal(
    await A.evaluateWithNavigationRetry(flaky, () => 1, undefined, 'seeded probe', {
      pollMs: 1,
      deadlineMs: 5000,
    }),
    'ok',
  );
  assert.equal(calls, 3);
  let calls2 = 0;
  await assert.rejects(
    A.evaluateWithNavigationRetry(
      {
        evaluate: async () => {
          calls2 += 1;
          throw new Error('seeded boom');
        },
      },
      () => 1,
      undefined,
      'seeded',
      { pollMs: 1 },
    ),
    /seeded boom/,
  );
  assert.equal(calls2, 1);
  await assert.rejects(
    A.evaluateWithNavigationRetry(
      {
        evaluate: async () => {
          throw navError();
        },
      },
      () => 1,
      undefined,
      'seeded deadline',
      { pollMs: 1, deadlineMs: 20 },
    ),
    /seeded deadline: навигация не завершилась за 20мс, попыток=\d+, последняя ошибка: .*Execution context was destroyed/,
  );

  // Главные экраны поименно: welcome/account здоровы — проблем
  // нет; карточка сторожа без шапки/вкладок/шестерёнки — проблема
  // поименно; account без одной вкладки — тоже поименно.
  const base = {
    tabIds: [],
    visibleFunctionIds: [],
    markerIds: [],
    visibleMarkerIds: [],
    overlayIds: [],
    skeleton: false,
    readyState: 'complete',
    headings: [],
  };
  const welcomeProbe = {
    ...base,
    markerIds: ['logoHomeWelcome', 'btnSettingsWelcome', 'btnSaveKeyLogin'],
    visibleMarkerIds: ['logoHomeWelcome', 'btnSettingsWelcome', 'btnSaveKeyLogin'],
  };
  assert.deepEqual(A.mainScreenProblems(welcomeProbe, 'fresh:inventory'), []);
  const accountIds = [
    'tabMain',
    'tabVehicles',
    'tabSession',
    'tabProgress',
    'logoHome',
    'btnSettings',
  ];
  assert.deepEqual(
    A.mainScreenProblems(
      {
        ...base,
        tabIds: accountIds.slice(0, 4),
        markerIds: accountIds,
        visibleMarkerIds: accountIds,
      },
      'fixture',
    ),
    [],
  );
  const watchdogProbe = {
    ...base,
    markerIds: ['btnReloadAppWatch230'],
    visibleMarkerIds: ['btnReloadAppWatch230'],
    headings: ['⚠ Приложение не загрузилось'],
  };
  const watchdogProblems = A.mainScreenProblems(watchdogProbe, 'fresh:inventory');
  assert.equal(watchdogProblems.length, 1);
  assert.match(watchdogProblems[0], /карточка сторожа загрузки в DOM \(btnReloadAppWatch230\)/);
  assert.match(watchdogProblems[0], /шапка \(logoHome\/logoHomeWelcome\)/);
  assert.match(watchdogProblems[0], /шестерёнка \(btnSettings\/btnSettingsWelcome\)/);
  assert.match(
    watchdogProblems[0],
    /вкладки главных экранов \(tabMain\/tabVehicles\/tabSession\/tabProgress\)/,
  );
  assert.match(watchdogProblems[0], /dead=0 инвентаря это не маскирует/);
  const partialIds = accountIds.filter((id) => id !== 'tabProgress');
  assert.match(
    A.mainScreenProblems(
      { ...base, tabIds: partialIds, markerIds: partialIds, visibleMarkerIds: partialIds },
      'fixture',
    )[0],
    /вкладки главных экранов/,
  );
  // click-error — мёртвая кнопка поименно, а не alive по effect.
  const clickErr = A.summarizeInventory([
    {
      tag: 'button',
      text: 'Ломается',
      visible: true,
      clicked: true,
      effect: '',
      note: 'click-error: seeded',
    },
  ]);
  assert.equal(clickErr.dead.length, 1);
  assert.match(clickErr.dead[0].reason, /click-error: seeded/);

  // Seeded inventory: симуляция навигации во время клика сторожа.
  const desc = (id, text, extra) => ({
    tag: 'button',
    type: '',
    role: '',
    id,
    text,
    visible: true,
    disabled: false,
    href: '',
    ...(extra || {}),
  });
  const fakeHandle = (descriptor, behavior) => {
    const o = behavior || {};
    const h = {
      descriptor,
      clicks: 0,
      evaluate: async (fn) => {
        if (fn === A.describeControlInPage) return descriptor;
        if (fn === A.clickControlInPage) {
          h.clicks += 1;
          return o.click ? o.click(h) : { clicked: true, effect: 'dom-mutation', clickError: '' };
        }
        if (o.ping) return o.ping(h);
        return true;
      },
    };
    return h;
  };
  const inventoryOpts = { pollMs: 1, clickSettleMs: 1, recoveryDeadlineMs: 5000, deadlineMs: 5000 };

  // Сценарий buyer #41: reload сторожа, после него снова карточка
  // сторожа. dead=0 честно (сторож alive/navigation, онбординг
  // кликнут после reload), но отсутствие главных экранов —
  // проблема поименно, аудит не зелёный, сторож не кликается по
  // кругу.
  const watchdog1 = fakeHandle(desc('btnReloadAppWatch230', 'Обновить окно'), {
    click: () => {
      throw navError();
    },
  });
  const onb1 = fakeHandle(desc('btnOnbNext', 'Далее'));
  const danger = fakeHandle(desc('btnWipe', 'Удалить всё'));
  const hidden = fakeHandle(desc('btnHidden', 'Скрытая', { visible: false }));
  const watchdog2 = fakeHandle(desc('btnReloadAppWatch230', 'Обновить окно'), {
    click: () => {
      throw navError();
    },
  });
  const onb2 = fakeHandle(desc('btnOnbNext', 'Далее'));
  let snapshotN = 0;
  const inv = await A.runInventory(
    {
      $$: async () => (++snapshotN === 1 ? [watchdog1, onb1, danger, hidden] : [watchdog2, onb2]),
      evaluate: async () => watchdogProbe,
    },
    inventoryOpts,
  );
  const sum = A.summarizeInventory(inv.controls);
  assert.equal(sum.dead.length, 0, 'dead=0 честно: сторож alive через navigation');
  assert.equal(inv.navigations.length, 1);
  assert.equal(inv.navigations[0].id, 'btnReloadAppWatch230');
  assert.equal(watchdog1.clicks, 1);
  assert.equal(watchdog2.clicks, 0, 'сторож не кликается повторно после reload');
  assert.equal(onb2.clicks, 1, 'инвентарь продолжил после навигации');
  assert.ok(
    inv.problems.some(
      (p) =>
        /главные экраны не в порядке/.test(p) && /btnReloadAppWatch230/.test(p) && /шапка/.test(p),
    ),
    'отсутствие экранов — проблема поименно при dead=0: ' + inv.problems.join(' | '),
  );
  assert.equal(sum.ok && inv.problems.length === 0, false, 'dead=0 не маскирует: не зелёный');

  // Отложенная навигация перед кликом: контрол не записывается
  // alive, а кликается из нового снапшота; уже проверенные не
  // кликаются второй раз; восстановление в welcome — без проблем.
  const btnA1 = fakeHandle(desc('btnA', 'Кнопка А'));
  const btnB1 = fakeHandle(desc('btnB', 'Кнопка Б'), {
    ping: () => {
      throw navError();
    },
  });
  const btnA2 = fakeHandle(desc('btnA', 'Кнопка А'));
  const btnB2 = fakeHandle(desc('btnB', 'Кнопка Б'));
  const gear2 = fakeHandle(desc('btnSettingsWelcome', 'Настройки'));
  let snapshotN2 = 0;
  const inv2 = await A.runInventory(
    {
      $$: async () => (++snapshotN2 === 1 ? [btnA1, btnB1] : [btnA2, btnB2, gear2]),
      evaluate: async () => welcomeProbe,
    },
    inventoryOpts,
  );
  assert.equal(btnA1.clicks, 1);
  assert.equal(btnA2.clicks, 0, 'проверенный контрол не кликается второй раз');
  assert.equal(btnB1.clicks, 0, 'отложенная навигация не записала контрол alive');
  assert.equal(btnB2.clicks, 1);
  assert.equal(gear2.clicks, 1, 'новые контролы после reload инвентаризуются');
  assert.match(inv2.navigations[0].label, /отложенная навигация перед кликом/);
  assert.deepEqual(inv2.problems, []);
  assert.equal(A.summarizeInventory(inv2.controls).ok, true);

  // Исчезнувший после навигации контрол — not-clicked поименно.
  const watchdog3 = fakeHandle(desc('btnReloadAppWatch230', 'Обновить окно'), {
    click: () => {
      throw navError();
    },
  });
  const gone1 = fakeHandle(desc('btnGone', 'Исчезнет'));
  const gear3 = fakeHandle(desc('btnSettingsWelcome', 'Настройки'));
  let snapshotN3 = 0;
  const inv3 = await A.runInventory(
    {
      $$: async () => (++snapshotN3 === 1 ? [watchdog3, gone1] : [gear3]),
      evaluate: async () => welcomeProbe,
    },
    inventoryOpts,
  );
  const goneRow = A.summarizeInventory(inv3.controls).rows.find((r) => r.label === 'Исчезнет');
  assert.equal(goneRow.verdict, 'not-clicked');
  assert.match(goneRow.reason, /исчез после навигации/);
  assert.equal(A.summarizeInventory(inv3.controls).ok, false);

  // Восстановление не удалось (вечный скелет): аудит не падает,
  // оставшиеся — not-clicked, проблема называет дедлайн и этап.
  const watchdog4 = fakeHandle(desc('btnReloadAppWatch230', 'Обновить окно'), {
    click: () => {
      throw navError();
    },
  });
  const onb4 = fakeHandle(desc('btnOnbNext', 'Далее'));
  const inv4 = await A.runInventory(
    {
      $$: async () => [watchdog4, onb4],
      evaluate: async () => ({ ...base, skeleton: true }),
    },
    { ...inventoryOpts, recoveryDeadlineMs: 30 },
  );
  assert.ok(
    inv4.problems.some((p) => /не восстановилась за 30мс/.test(p) && /Далее/.test(p)),
    'диагноз восстановления поименно: ' + inv4.problems.join(' | '),
  );
  assert.equal(A.summarizeInventory(inv4.controls).by['not-clicked'], 1);

  // Статика класса: инвентарь поконтрольный, evaluate/скриншоты
  // обеих фаз повторяют после навигации, главные экраны
  // проверяются до инвентаря и на fixture.
  assert.match(auditSrc, /runInventory\(win, \{ browser: launched\.browser \}\)/);
  assert.ok(!/inventory clicks/.test(auditSrc), 'нет одного большого evaluate инвентаря');
  assert.ok((auditSrc.match(/evaluateWithNavigationRetry\(/g) || []).length >= 6);
  assert.ok((auditSrc.match(/screenshotWithNavigationRetry\(/g) || []).length >= 4);
  assert.match(auditSrc, /mainScreenProblems\(preProbe, 'fresh:inventory'\)/);
  assert.match(auditSrc, /mainScreenProblems\(first, 'fixture'\)/);
});

test('фаза 54 фронт B: dead=3 поименно — виджет вне DOM, плашка взаимоисключающая (buyer #43)', async () => {
  // Классификация поименно: только виджет и тройка плашки получают
  // поименную проверку эффекта, остальные — прежний DOM-детектор.
  assert.equal(A.inventoryEffectKind({ id: 'btnWidget' }), 'widget');
  assert.equal(A.inventoryEffectKind({ id: 'btnWidgetWelcome' }), 'widget');
  assert.equal(A.inventoryEffectKind({ id: 'a4InviteAction' }), 'invite');
  assert.equal(A.inventoryEffectKind({ id: 'a4InviteLater' }), 'invite');
  assert.equal(A.inventoryEffectKind({ id: 'a4InviteDismiss' }), 'invite');
  assert.equal(A.inventoryEffectKind({ id: 'btnSettingsWelcome' }), '');
  assert.equal(A.isWidgetPageUrl('file:///app/renderer/index.html?mode=widget'), true);
  assert.equal(A.isWidgetPageUrl('file:///app/renderer/index.html'), false);
  // Порядок: обычные, action/later плашки, виджет, dismiss последним
  // (dismiss персистентно гасит приглашение).
  const ordered = A.orderInventoryQueue(
    ['btnWidgetWelcome', 'a4InviteDismiss', 'btnNormal', 'a4InviteAction', 'a4InviteLater'].map(
      (id) => ({ descriptor: { id } }),
    ),
  ).map((item) => item.descriptor.id);
  assert.deepEqual(ordered, [
    'btnNormal',
    'a4InviteAction',
    'a4InviteLater',
    'btnWidgetWelcome',
    'a4InviteDismiss',
  ]);

  // Fake-мир buyer #43: клик виджета показывает отдельное окно и
  // прячет главное без DOM-мутации главного; первый клик плашки её
  // удаляет, остальные кнопки плашки на отсоединённой плашке ничего
  // не делают; reload возвращает плашку, пока пропуск не сохранён.
  const desc = (id, text) => ({
    tag: 'button',
    type: '',
    role: '',
    id,
    text,
    visible: true,
    disabled: false,
    href: '',
  });
  const makeWorld = (broken) => {
    const world = {
      bar: true,
      modal: false,
      persisted: false,
      widget: false,
      mainHidden: false,
      reloads: 0,
      restores: 0,
      clicks: [],
    };
    const handleFor = (descriptor) => ({
      evaluate: async (fn) => {
        if (fn === A.describeControlInPage) return descriptor;
        if (fn === A.clickControlInPage) {
          world.clicks.push(descriptor.id);
          if (descriptor.id === 'btnNormal') {
            return { clicked: true, effect: 'dom-mutation', clickError: '' };
          }
          if (descriptor.id === 'a4InviteAction' && world.bar) {
            world.bar = false;
            world.modal = true;
          }
          if (descriptor.id === 'a4InviteLater' && world.bar && broken !== 'later') {
            world.bar = false;
          }
          if (descriptor.id === 'a4InviteDismiss' && world.bar) {
            world.bar = false;
            if (broken !== 'dismiss-persist') world.persisted = true;
          }
          if (descriptor.id === 'btnWidgetWelcome' && broken !== 'widget') {
            world.widget = true;
            world.mainHidden = true;
          }
          // DOM-детектор эффекта не видит: доказательство только поименное.
          return { clicked: true, effect: '', clickError: '' };
        }
        return true;
      },
    });
    const widgetPage = {
      url: () => 'file:///app/renderer/index.html?mode=widget',
      evaluate: async (fn) => {
        if (fn === A.pageVisibilityInPage) {
          return { hidden: !world.widget, visibilityState: world.widget ? 'visible' : 'hidden' };
        }
        return true;
      },
    };
    const win = {
      $$: async () =>
        [
          desc('btnWidgetWelcome', 'Виджет'),
          desc('btnNormal', 'Обычная'),
          desc('a4InviteAction', 'Начать настройку'),
          desc('a4InviteLater', 'Позже'),
          desc('a4InviteDismiss', 'Пропустить'),
        ].map(handleFor),
      reload: async () => {
        world.reloads += 1;
        world.modal = false;
        if (broken !== 'invite-restore' && !world.persisted) world.bar = true;
      },
      context: () => ({ pages: () => [win, ...(world.widget ? [widgetPage] : [])] }),
      url: () => 'file:///app/renderer/index.html',
      evaluate: async (fn) => {
        if (fn === A.inviteProbeInPage) {
          return {
            bar: world.bar,
            action: world.bar,
            later: world.bar,
            dismiss: world.bar,
            modal: world.modal,
          };
        }
        if (fn === A.invitePersistedInPage) {
          return { onboardingShow: !world.persisted, tourDone: false };
        }
        if (fn === A.pageVisibilityInPage) {
          return {
            hidden: world.mainHidden,
            visibilityState: world.mainHidden ? 'hidden' : 'visible',
          };
        }
        if (fn === A.restoreMainWindowInPage) {
          world.restores += 1;
          world.widget = false;
          world.mainHidden = false;
          return { ok: true };
        }
        return true;
      },
    };
    return { world, win };
  };
  const opts = {
    pollMs: 1,
    clickSettleMs: 1,
    deadlineMs: 5000,
    recoveryDeadlineMs: 1000,
    inviteRestoreMs: 60,
    inviteEffectMs: 60,
    widgetEffectMs: 60,
    widgetRestoreMs: 60,
    evaluateTimeoutMs: 1000,
  };

  // Сценарий buyer #43 целиком: dead=0 доказан поименно, а не
  // ослаблением детектора; главное окно возвращено после виджета.
  const happy = makeWorld('');
  const inv = await A.runInventory(happy.win, opts);
  const sum = A.summarizeInventory(inv.controls);
  assert.equal(sum.total, 5, 'контролы из inventory не убраны');
  assert.equal(sum.dead.length, 0, 'dead=0: ' + JSON.stringify(sum.dead));
  assert.equal(sum.ok, true);
  assert.deepEqual(happy.world.clicks, [
    'btnNormal',
    'a4InviteAction',
    'a4InviteLater',
    'btnWidgetWelcome',
    'a4InviteDismiss',
  ]);
  const effectById = Object.fromEntries(inv.controls.map((c) => [c.id, c.effect]));
  assert.equal(effectById.a4InviteAction, 'invite-modal');
  assert.equal(effectById.a4InviteLater, 'invite-bar-removed');
  assert.equal(effectById.btnWidgetWelcome, 'widget-window');
  assert.equal(effectById.a4InviteDismiss, 'invite-dismiss-persisted');
  assert.equal(
    happy.world.reloads,
    2,
    'плашка возвращена reload-ом перед «Позже» и перед «Пропустить»',
  );
  assert.equal(happy.world.restores, 1, 'главное окно возвращено после виджета');
  assert.equal(happy.world.mainHidden, false);
  assert.deepEqual(inv.problems, []);

  // Seeded поименно: каждая сломанная кнопка снова dead с причиной,
  // а не маскируется поименной проверкой.
  const seededWidget = makeWorld('widget');
  const sumWidget = A.summarizeInventory((await A.runInventory(seededWidget.win, opts)).controls);
  assert.deepEqual(
    sumWidget.dead.map((r) => r.label),
    ['Виджет'],
  );
  assert.match(sumWidget.dead[0].reason, /окно виджета не стало видимым/);

  const seededLater = makeWorld('later');
  const sumLater = A.summarizeInventory((await A.runInventory(seededLater.win, opts)).controls);
  assert.deepEqual(
    sumLater.dead.map((r) => r.label),
    ['Позже'],
  );
  assert.match(sumLater.dead[0].reason, /плашка не исчезла/);

  const seededDismiss = makeWorld('dismiss-persist');
  const sumDismiss = A.summarizeInventory((await A.runInventory(seededDismiss.win, opts)).controls);
  assert.deepEqual(
    sumDismiss.dead.map((r) => r.label),
    ['Пропустить'],
  );
  assert.match(sumDismiss.dead[0].reason, /пропуск не сохранён/);

  // Плашка не вернулась после reload: not-clicked поименно и
  // проблема, а не выдуманный alive и не тихий пропуск.
  const seededRestore = makeWorld('invite-restore');
  const invRestore = await A.runInventory(seededRestore.win, opts);
  const sumRestore = A.summarizeInventory(invRestore.controls);
  assert.equal(sumRestore.dead.length, 0);
  assert.equal(sumRestore.by['not-clicked'], 2);
  assert.equal(sumRestore.ok, false, 'невозврат плашки не маскируется');
  assert.ok(
    invRestore.problems.some((p) => /плашка приглашения не вернулась после reload/.test(p)),
    'проблема поименно: ' + invRestore.problems.join(' | '),
  );

  // Статика класса: селектор inventory не сужен, browser проброшен
  // для поиска окна виджета по всем контекстам CDP.
  assert.ok(
    auditSrc.includes(
      'const INVENTORY_SELECTOR = \'button, input, select, textarea, a[href], [role="button"]\';',
    ),
    'селектор inventory не сужен',
  );
  assert.match(auditSrc, /runInventory\(win, \{ browser: launched\.browser \}\)/);
});

test('фаза 53 фронт A: тема через настройки поименно, screenshot без голого timeout (buyer #42)', async () => {
  // Ожидаемая тема/схема против фактической — проблема поименно.
  assert.equal(A.expectedSchemeForTheme('light'), 'light');
  assert.equal(A.expectedSchemeForTheme('neon'), 'dark');
  assert.deepEqual(A.themeProblems('light', { uiTheme: 'light', scheme: 'light' }, 'x'), []);
  const seededTheme = A.summarizeDomProbe(
    {
      screen: 'screen:main:theme:light',
      uiTheme: 'premium',
      scheme: 'dark',
      controls: 40,
      horizontalOverflowPx: 0,
    },
    'light',
  );
  assert.equal(seededTheme.ok, false, 'seeded: тема не применилась — пробник красный');
  assert.equal(seededTheme.expectedTheme, 'light');
  assert.equal(seededTheme.uiTheme, 'premium');
  assert.ok(
    seededTheme.problems.some(
      (p) =>
        /тема не применилась/.test(p) &&
        /ожидалась uiTheme=light/.test(p) &&
        /фактически uiTheme=premium/.test(p),
    ),
    'проблема называет ожидаемую и фактическую тему: ' + seededTheme.problems.join(' | '),
  );
  assert.ok(seededTheme.problems.some((p) => /схема темы не применилась/.test(p)));

  // Fake-приложение с семантикой renderer: dataset — производное
  // сохранённой настройки, перерендер (клик вкладки/закрытие
  // настроек) ставит dataset из настройки. Плитка меняет
  // настройку (здоровый путь) либо не меняет (seeded buyer #42).
  const fakeApp = (tileWorks, behavior) => {
    const b = behavior || {};
    const app = {
      savedTheme: 'premium',
      datasetTheme: 'premium',
      datasetScheme: 'dark',
      settingsOpen: false,
      appearanceOpen: false,
      tileClicks: [],
      handleCount: 0,
      lostClicks: b.lostClicks || 0,
      closeReopens: b.closeReopens || 0,
      closeNever: !!b.closeNever,
      closeClicks: 0,
      escapePresses: 0,
      overlayAttempts: b.overlayAttempts || 0,
      render() {
        app.datasetTheme = app.savedTheme;
        app.datasetScheme = app.savedTheme === 'light' ? 'light' : 'dark';
      },
    };
    const win = {
      // Ф56H: свежий handle плитки на каждую попытку; пробник —
      // видимость/хит, клик — настоящий handle.click. Потерянный
      // первый клик и оверлей первой попытки — seeded gate #66.
      $: async (selector) => {
        const m = /data-ui-theme-btn="([^"]+)"/.exec(selector || '');
        if (!m) return null;
        const theme = m[1];
        app.handleCount += 1;
        return {
          evaluate: async (fn) => {
            assert.equal(fn, A.auditThemeTileProbeInPage);
            const visible = app.settingsOpen && app.appearanceOpen;
            const overlaid = app.overlayAttempts > 0;
            if (overlaid) app.overlayAttempts -= 1;
            return {
              present: true,
              visible,
              hitOk: visible && !overlaid,
              hit: overlaid ? 'div#tipOverlay' : 'плитка',
              disabled: false,
              ariaPressed: String(app.savedTheme === theme),
              on: app.savedTheme === theme,
              rect: { x: 10, y: 10, width: 120, height: 80 },
            };
          },
          click: async () => {
            if (!app.appearanceOpen) throw new Error('seeded: плитка не кликабельна');
            app.tileClicks.push(theme);
            if (app.lostClicks > 0) {
              app.lostClicks -= 1;
              return;
            }
            if (tileWorks) {
              app.savedTheme = theme;
              app.render();
            }
          },
          dispose: async () => {},
        };
      },
      keyboard: {
        press: async (key) => {
          assert.equal(key, 'Escape');
          app.escapePresses += 1;
          if (app.closeNever) return;
          if (app.closeReopens > 0) {
            app.closeReopens -= 1;
            return;
          }
          app.settingsOpen = false;
          app.appearanceOpen = false;
          app.render();
        },
      },
      evaluate: async (fn, arg) => {
        if (fn === A.auditThemeStateInPage) {
          return {
            uiTheme: app.datasetTheme,
            scheme: app.datasetScheme,
            settingsOpen: app.settingsOpen,
          };
        }
        if (fn === A.auditClickGearInPage) {
          app.settingsOpen = true;
          return true;
        }
        if (fn === A.auditClickSettingsTabInPage) {
          if (!app.settingsOpen || arg !== 'appearance') return false;
          app.appearanceOpen = true;
          return true;
        }
        if (fn === A.auditThemeTilePresentInPage) return app.appearanceOpen;
        if (fn === A.auditCloseSettingsInPage) {
          if (!app.settingsOpen) return false;
          app.closeClicks += 1;
          if (app.closeNever) return true;
          if (app.closeReopens > 0) {
            // Ф56L seeded buyer #62: перерендер сохранения темы
            // переоткрыл оверлей во время анимации закрытия.
            app.closeReopens -= 1;
            return true;
          }
          app.settingsOpen = false;
          app.appearanceOpen = false;
          app.render();
          return true;
        }
        // waitForDomId: setTab-appearance есть при открытых настройках.
        return app.settingsOpen;
      },
    };
    return { app, win };
  };
  const themeOpts = {
    pollMs: 1,
    deadlineMs: 200,
    themeAttemptWaitMs: 20,
    settleMs: 1,
    evaluateTimeoutMs: 1000,
  };

  // Здоровый путь: premium уже фактическая — без кликов; light
  // применяется плиткой и переживает закрытие настроек/перерендер.
  const healthy = fakeApp(true);
  const already = await A.applyThemeViaSettings(healthy.win, 'premium', themeOpts);
  assert.equal(already.ok, true);
  assert.equal(already.clickedTile, false);
  const applied = await A.applyThemeViaSettings(healthy.win, 'light', themeOpts);
  assert.equal(applied.ok, true, applied.problems.join(' | '));
  assert.equal(applied.clickedTile, true);
  assert.deepEqual(healthy.app.tileClicks, ['light']);
  assert.equal(applied.clickAttempts.length, 1, 'здоровая тема — одна попытка клика');
  assert.equal(applied.clickAttempts[0].clicked, true);
  assert.equal(applied.clickAttempts[0].visible, true);
  assert.equal(applied.clickAttempts[0].hit, 'плитка');
  assert.equal(applied.clickAttempts[0].uiThemeAfter, 'light');
  assert.equal(healthy.app.datasetTheme, 'light');
  assert.equal(healthy.app.datasetScheme, 'light');
  assert.equal(healthy.app.settingsOpen, false);
  const back = await A.applyThemeViaSettings(healthy.win, 'ice', themeOpts);
  assert.equal(back.ok, true, back.problems.join(' | '));
  assert.equal(healthy.app.datasetTheme, 'ice');
  assert.equal(healthy.app.datasetScheme, 'dark');

  // Seeded возврат корня buyer #42: плитка настройку не меняет
  // (как прямая правка dataset до фазы 53) — аудит красный
  // поименно, а не снимок premium под именем light.
  const seeded = fakeApp(false);
  const seededResult = await A.applyThemeViaSettings(seeded.win, 'light', themeOpts);
  assert.equal(seededResult.ok, false, 'seeded: неприменение темы — красный аудит');
  assert.ok(
    seededResult.problems.some(
      (p) =>
        /fixture тема light/.test(p) &&
        /ожидалась uiTheme=light/.test(p) &&
        /фактически uiTheme=premium/.test(p),
    ),
    'seeded проблема поименно: ' + seededResult.problems.join(' | '),
  );
  // Ф56H seeded «тема никогда не применяется»: все 3 честные
  // попытки сделаны свежим handle и названы в диагнозе поименно,
  // неприменение не маскируется восстановлением/таймаутом.
  assert.deepEqual(seeded.app.tileClicks, ['light', 'light', 'light']);
  assert.equal(seeded.app.handleCount, 3, 'свежий handle на каждую попытку');
  assert.equal(seededResult.clickAttempts.length, 3);
  assert.ok(
    seededResult.problems.some(
      (p) =>
        /тема не применилась после 3 честных попыток/.test(p) &&
        /попытка 1: клик=да, видимость=да, хит=плитка/.test(p) &&
        /попытка 2:/.test(p) &&
        /попытка 3:/.test(p) &&
        /факт=uiTheme=premium\/scheme=dark/.test(p),
    ),
    'seeded диагноз попыток поименно: ' + seededResult.problems.join(' | '),
  );

  // Ф56H seeded gate/all #66: первый клик потерян (тема осталась
  // neon/premium), второй честный клик свежим handle применяет.
  const lostFirst = fakeApp(true, { lostClicks: 1 });
  const recoveredTheme = await A.applyThemeViaSettings(lostFirst.win, 'light', themeOpts);
  assert.equal(recoveredTheme.ok, true, recoveredTheme.problems.join(' | '));
  assert.deepEqual(lostFirst.app.tileClicks, ['light', 'light']);
  assert.equal(lostFirst.app.handleCount, 2, 'повторный клик — свежий handle');
  assert.equal(recoveredTheme.clickAttempts.length, 2);
  assert.equal(recoveredTheme.clickAttempts[0].uiThemeAfter, 'premium');
  assert.equal(recoveredTheme.clickAttempts[1].clicked, true);
  assert.equal(recoveredTheme.clickAttempts[1].uiThemeAfter, 'light');
  assert.equal(lostFirst.app.datasetTheme, 'light');
  assert.equal(lostFirst.app.datasetScheme, 'light');

  // Ф56H seeded оверлей: центр плитки перекрыт на первой попытке
  // — клик сквозь оверлей не делается, причина поименно, вторая
  // попытка после ухода оверлея применяет тему.
  const overlaid = fakeApp(true, { overlayAttempts: 1 });
  const afterOverlay = await A.applyThemeViaSettings(overlaid.win, 'light', themeOpts);
  assert.equal(afterOverlay.ok, true, afterOverlay.problems.join(' | '));
  assert.equal(afterOverlay.clickAttempts.length, 2);
  assert.equal(afterOverlay.clickAttempts[0].clicked, false);
  assert.equal(afterOverlay.clickAttempts[0].hit, 'div#tipOverlay');
  assert.match(afterOverlay.clickAttempts[0].error, /центр плитки перекрыт: div#tipOverlay/);
  assert.deepEqual(overlaid.app.tileClicks, ['light'], 'сквозь оверлей клика не было');
  assert.equal(afterOverlay.clickAttempts[1].uiThemeAfter, 'light');

  // Ф56L seeded buyer #62: первое закрытие переоткрыто
  // перерендером сохранения темы — вторая попытка Escape
  // настоящей клавишей закрывает, факты попыток поименно.
  const reopened = fakeApp(true, { closeReopens: 1 });
  const afterReopen = await A.applyThemeViaSettings(reopened.win, 'light', {
    ...themeOpts,
    settingsCloseWaitMs: 30,
  });
  assert.equal(afterReopen.ok, true, afterReopen.problems.join(' | '));
  assert.equal(reopened.app.settingsOpen, false);
  assert.equal(afterReopen.closeAttempts.length, 2);
  assert.equal(afterReopen.closeAttempts[0].settingsOpenAfter, true);
  assert.equal(afterReopen.closeAttempts[1].method, 'Escape');
  assert.equal(afterReopen.closeAttempts[1].settingsOpenAfter, false);
  assert.equal(reopened.app.escapePresses, 1);

  // Ф56L seeded: настройки не закрываются никогда — все 3
  // попытки (крестик, Escape, крестик) сделаны и названы в
  // проблеме поименно, закрытие не маскируется паузой.
  const neverCloses = fakeApp(true, { closeNever: true });
  const stuck = await A.applyThemeViaSettings(neverCloses.win, 'light', {
    ...themeOpts,
    settingsCloseWaitMs: 30,
  });
  assert.equal(stuck.ok, false, 'seeded: незакрывшиеся настройки — красный аудит');
  assert.equal(stuck.closeAttempts.length, 3);
  assert.deepEqual(
    stuck.closeAttempts.map((a) => a.method),
    ['крестик-синтетический', 'Escape', 'крестик-синтетический'],
  );
  assert.ok(
    stuck.problems.some(
      (p) =>
        /настройки остались открыты поверх экрана после закрытия \(3 попыток/.test(p) &&
        /попытка 1: метод=крестик/.test(p) &&
        /попытка 2: метод=Escape/.test(p) &&
        /попытка 3:/.test(p) &&
        /факт=settingsOpen=true/.test(p),
    ),
    'seeded диагноз закрытия поименно: ' + stuck.problems.join(' | '),
  );

  // Screenshot: опции захвата классом, frame-probe, повтор после
  // bringToFront при timeout, финальный диагноз поименно.
  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    runningAnimations: 3,
    overlayIds: [],
    uiTheme: 'premium',
  };
  const shotOpts = {
    pollMs: 1,
    deadlineMs: 5000,
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    captureStabilityWaitMs: 1,
  };
  // Ф56K: '/tmp/...' на Windows = D:\\tmp (нет каталога, ENOENT
  // release-build #2 not ok 246/247) — только os.tmpdir().
  const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase53-'));
  const shotFile = path.join(shotDir, 'phase53-shot.png');
  assert.ok(shotFile.startsWith(os.tmpdir()), 'снимок в os.tmpdir(), не в /tmp');
  const seenOptions = [];
  const healthyShot = {
    evaluate: async () => frameOk,
    bringToFront: async () => {},
    screenshot: async (options) => {
      seenOptions.push(options);
      fs.writeFileSync(options.path, plainPng());
    },
  };
  const shot = await A.screenshotWithNavigationRetry(
    healthyShot,
    shotFile,
    'screenshot seeded-ok.png',
    shotOpts,
  );
  assert.equal(shot.attempts, 1);
  // Ф56E: снимок повторяется 3 захвата подряд вне масок времени,
  // опции каждого захвата классом одинаковы поименно.
  assert.equal(shot.captureStable, true);
  assert.equal(shot.captureAttempts, 3);
  assert.deepEqual(
    seenOptions,
    [0, 1, 2].map(() => ({
      path: shotFile,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      timeout: 1000,
    })),
  );

  // Seeded корень buyer #42: первый захват виснет до timeout
  // (окно перекрыто после кликов), bringToFront + повтор снимает.
  let frontCalls = 0;
  let shotCalls = 0;
  const occludedShot = {
    evaluate: async () => ({ ...frameOk, frames: frontCalls ? 2 : 0, hasFocus: !!frontCalls }),
    bringToFront: async () => {
      frontCalls += 1;
    },
    screenshot: async (options) => {
      shotCalls += 1;
      if (shotCalls === 1) {
        throw new Error('page.screenshot: Timeout 30000ms exceeded. - fonts loaded');
      }
      fs.writeFileSync(options.path, plainPng());
    },
  };
  const recovered = await A.screenshotWithNavigationRetry(
    occludedShot,
    shotFile,
    'screenshot 01-after-clicks.png',
    shotOpts,
  );
  assert.equal(recovered.attempts, 2, 'timeout захвата повторяется после bringToFront');
  assert.ok(frontCalls >= 1);
  assert.match(recovered.firstError, /Timeout 30000ms/);

  // Вечный timeout: не голый Timeout, а диагноз обеих попыток.
  const hungShot = {
    evaluate: async () => ({ ...frameOk, frames: 0, visibilityState: 'hidden', hasFocus: false }),
    bringToFront: async () => {},
    screenshot: async () => {
      throw new Error('page.screenshot: Timeout 30000ms exceeded. - fonts loaded');
    },
  };
  await assert.rejects(
    A.screenshotWithNavigationRetry(hungShot, shotFile, 'screenshot hung.png', shotOpts),
    (err) => {
      assert.match(err.message, /скриншот не снят за 2 попытки/);
      assert.match(err.message, /animations=disabled/);
      assert.match(err.message, /frames=0/);
      assert.match(err.message, /visibility=hidden/);
      assert.match(err.message, /runningAnimations=3/);
      return true;
    },
  );

  // Статика класса: голого screenshot без опций нет, тема fixture
  // применяется по темам через настройки, пробник сверяет тему.
  assert.ok(!/win\.screenshot\(\{ path: file \}\)/.test(auditSrc), 'нет голого screenshot');
  assert.match(auditSrc, /animations: 'disabled'/);
  assert.match(auditSrc, /bringToFront/);
  assert.match(auditSrc, /screenshotFrameProbeInPage/);
  assert.match(auditSrc, /for \(const theme of AUDIT_THEMES\)/);
  assert.match(auditSrc, /summarizeDomProbe\([\s\S]*?shot\.theme,\s*\)/);
});

test('фаза 54 фронт A: оверлеи перед 01-after-clicks закрываются честно, CDP при frames=0 (buyer #43)', async () => {
  const frameBase = {
    frameWaitMs: 3000,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    runningAnimations: 4,
    uiTheme: 'premium',
  };
  const opts = {
    pollMs: 1,
    deadlineMs: 5000,
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    overlayCloseDeadlineMs: 2000,
    overlayStepWaitMs: 30,
    evaluateTimeoutMs: 1000,
    captureStabilityWaitMs: 1,
  };
  const layer = (id, closeButtonId) => ({
    id,
    kind: 'wn-overlay',
    closing: false,
    closeButtonId,
    hasCloseButton: true,
  });
  // Fake-приложение с семантикой buyer #43: после инвентаря
  // открыты wnOverlayHist+stOverlay, кадры стоят (frames=0), пока
  // оверлеи открыты. Escape закрывает один верхний слой за раз
  // (сначала wn, как closeTopModalExe приложения).
  const fakeWin = (behavior) => {
    const app = {
      overlays: [layer('wnOverlayHist', 'btnWnClose2X'), layer('stOverlay', 'btnSetCloseX')],
      escapes: 0,
      closeClicks: [],
      cdpSends: [],
    };
    const win = {
      evaluate: async (fn, arg) => {
        if (fn === A.overlayStateInPage) return app.overlays.map((l) => ({ ...l }));
        if (fn === A.clickOverlayCloseInPage) {
          app.closeClicks.push(arg);
          const target = app.overlays.find((l) => l.id === arg);
          if (!target) return { clicked: false, error: 'оверлей не найден: ' + arg };
          if (behavior.closeClickWorks) {
            app.overlays = app.overlays.filter((l) => l.id !== arg);
          }
          return { clicked: true, buttonId: target.closeButtonId };
        }
        // screenshotFrameProbeInPage
        return {
          ...frameBase,
          frames: app.overlays.length || behavior.framesStopped ? 0 : 2,
          overlayIds: app.overlays.map((l) => l.id),
        };
      },
      keyboard: {
        press: async (key) => {
          assert.equal(key, 'Escape');
          app.escapes += 1;
          if (behavior.escapeWorks && app.overlays.length) app.overlays.shift();
        },
      },
      bringToFront: async () => {},
      screenshot: async (options) => {
        if (app.overlays.length || behavior.framesStopped) {
          throw new Error('page.screenshot: Timeout 20000ms exceeded.');
        }
        fs.writeFileSync(options.path, plainPng());
      },
      context: () => ({
        newCDPSession: async () => ({
          send: async (method, params) => {
            app.cdpSends.push({ method, params });
            if (!behavior.cdpWorks) throw new Error('CDP seeded: capture failed');
            // Настоящий PNG: Ф56E стабилизация CDP-кадра сравнивает
            // пиксели вне масок, заголовка без пикселей мало.
            return { data: plainPng().toString('base64') };
          },
          detach: async () => {},
        }),
      }),
    };
    return { app, win };
  };

  // Здоровый путь buyer #43: два Escape закрывают оба оверлея
  // поименно, кадры пошли, снимок обычным playwright-захватом.
  const shotDir54 = fs.mkdtempSync(path.join(os.tmpdir(), 'phase54-'));
  const afterClicksFile = path.join(shotDir54, 'phase54-after-clicks.png');
  const healthy = fakeWin({ escapeWorks: true, closeClickWorks: true, cdpWorks: true });
  const shot = await A.screenshotWithNavigationRetry(
    healthy.win,
    afterClicksFile,
    'screenshot 01-after-clicks.png',
    { ...opts, closeOverlaysBeforeCapture: true },
  );
  assert.equal(shot.method, 'playwright');
  assert.equal(shot.attempts, 1);
  assert.equal(healthy.app.escapes, 2, 'один Escape = один слой, два оверлея = два Escape');
  assert.deepEqual(shot.overlayClose.initial, ['wnOverlayHist', 'stOverlay']);
  assert.deepEqual(shot.overlayClose.closed, ['wnOverlayHist', 'stOverlay']);
  assert.deepEqual(shot.overlayClose.remaining, []);
  assert.deepEqual(shot.overlayClose.problems, []);
  assert.deepEqual(
    shot.overlayClose.steps.map((s) => s.action),
    ['escape', 'escape'],
  );

  // Escape застревает (тултип/грязная правка съедают клавишу):
  // после двух застреваний — клик крестика поименно.
  const stalled = fakeWin({ escapeWorks: false, closeClickWorks: true, cdpWorks: true });
  const closedByClick = await A.closeOverlaysBeforeScreenshot(
    stalled.win,
    'screenshot 01-after-clicks.png',
    opts,
  );
  assert.equal(closedByClick.ok, true, closedByClick.problems.join(' | '));
  assert.deepEqual(closedByClick.remaining, []);
  // После закрытия кликом следующий слой снова сначала пробуется
  // Escape (покупательский путь), затем крестиком поименно.
  assert.deepEqual(
    closedByClick.steps.map((s) => s.action),
    ['escape', 'escape', 'close-click', 'escape', 'escape', 'close-click'],
  );
  assert.deepEqual(stalled.app.closeClicks, ['wnOverlayHist', 'stOverlay']);

  // Seeded корень buyer #43: оверлей не закрывается ни Escape, ни
  // крестиком, кадры стоят. Снимок снимает CDP fromSurface=false,
  // но незакрывшийся оверлей — проблема поименно, не пропуск.
  const stuckFile = path.join(shotDir54, 'phase54-stuck.png');
  const stuck = fakeWin({ escapeWorks: false, closeClickWorks: false, cdpWorks: true });
  try {
    const stuckShot = await A.screenshotWithNavigationRetry(
      stuck.win,
      stuckFile,
      'screenshot 01-after-clicks.png',
      { ...opts, closeOverlaysBeforeCapture: true },
    );
    assert.equal(stuckShot.method, 'cdp-fromSurface-false');
    assert.deepEqual(stuckShot.overlayClose.remaining, ['wnOverlayHist', 'stOverlay']);
    assert.ok(
      stuckShot.overlayClose.problems.some(
        (p) =>
          /оверлеи не закрылись честным путём/.test(p) &&
          /wnOverlayHist/.test(p) &&
          /stOverlay/.test(p),
      ),
      'seeded: незакрывшиеся оверлеи поименно: ' + stuckShot.overlayClose.problems.join(' | '),
    );
    // Ф56E: повторные CDP-захваты тем же путём доказывают
    // повторение кадра вне масок: 3 подряд одинаковых.
    assert.equal(stuck.app.cdpSends.length, 3);
    assert.equal(stuckShot.captureStable, true);
    assert.equal(stuckShot.captureAttempts, 3);
    assert.deepEqual(stuckShot.captureProblems, []);
    for (const send of stuck.app.cdpSends) {
      assert.equal(send.method, 'Page.captureScreenshot');
      assert.equal(send.params.fromSurface, false);
    }
    const png = fs.readFileSync(stuckFile);
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'CDP файл — PNG');
  } finally {
    fs.rmSync(stuckFile, { force: true });
  }

  // Seeded полный провал: оверлеи закрыты, но кадры стоят, CDP
  // падает и playwright-захват виснет — ошибка называет обе
  // попытки, frames=0, CDP-причину и состояние оверлеев.
  const hung = fakeWin({
    escapeWorks: true,
    closeClickWorks: true,
    cdpWorks: false,
    framesStopped: true,
  });
  await assert.rejects(
    A.screenshotWithNavigationRetry(
      hung.win,
      path.join(shotDir54, 'phase54-hung.png'),
      'screenshot 01-after-clicks.png',
      { ...opts, closeOverlaysBeforeCapture: true },
    ),
    (err) => {
      assert.match(err.message, /скриншот не снят за 2 попытки/);
      assert.match(err.message, /frames=0/);
      assert.match(err.message, /CDP: CDP seeded: capture failed/);
      assert.match(err.message, /оверлеи до закрытия=\[wnOverlayHist,stOverlay\] осталось=\[\]/);
      assert.deepEqual(err.auditOverlayClose.remaining, []);
      return true;
    },
  );

  // Статика класса: закрытие оверлеев включено ровно для
  // 01-after-clicks (снимки настроек оверлей требуют открытым),
  // честный путь — Escape/крестик, DOM аудит не удаляет.
  assert.equal(
    (auditSrc.match(/closeOverlaysBeforeCapture: true/g) || []).length,
    1,
    'закрытие оверлеев только перед 01-after-clicks',
  );
  assert.match(auditSrc, /win\.keyboard\.press\('Escape'\)/);
  assert.match(auditSrc, /clickOverlayCloseInPage/);
  assert.match(auditSrc, /fromSurface: false/);
  assert.ok(
    !/overlayClose[\s\S]{0,200}innerHTML\s*=\s*''/.test(auditSrc),
    'аудит не удаляет DOM оверлеев напрямую',
  );
});

test('Ф55C: баннер ключа стабилизируется до матрицы тем, не дождались — поименно', async () => {
  const seq = [false, false, true];
  const win = { evaluate: async () => seq.shift() };
  const waited = await A.waitForKeyBanner(win, { deadlineMs: 5000, pollMs: 1 });
  assert.equal(waited.found, true);
  assert.equal(waited.attempts, 3);
  const never = await A.waitForKeyBanner(
    { evaluate: async () => false },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(never.found, false);
  // Ф55G (buyer #45): пассивное ожидание на главной баннер не
  // ловит в принципе — он рождается от getVehicles при первом
  // рендере «Техники» (renderer vehiclesHtml → updateMsg).
  // Seeded-продукт: баннера нет, пока не кликнута tabVehicles;
  // после клика появляется не сразу и переживает возврат на
  // tabMain. Стабилизация обязана пройти этот путь до матрицы.
  assert.match(index, /window\.blitz\.getVehicles\(false\)/);
  const clicks = [];
  let bannerPollsAfterVehicles = 0;
  const productWin = {
    evaluate: async (fn, arg) => {
      if (fn === A.auditClickTabInPage) {
        clicks.push(arg);
        return true;
      }
      assert.equal(fn, A.keyBannerInPage);
      if (!clicks.includes('tabVehicles')) return false;
      bannerPollsAfterVehicles += 1;
      return bannerPollsAfterVehicles >= 3;
    },
  };
  const stabilized = await A.stabilizeKeyBanner(productWin, {
    deadlineMs: 5000,
    pollMs: 1,
    mainDeadlineMs: 5000,
  });
  assert.equal(stabilized.found, true);
  assert.equal(stabilized.visitedVehicles, true);
  assert.equal(stabilized.returnedMain, true);
  assert.deepEqual(clicks, ['tabVehicles', 'tabMain']);
  // Вкладки «Техника» нет — found=false поименно, без ожидания.
  const noTab = await A.stabilizeKeyBanner(
    { evaluate: async () => false },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(noTab.found, false);
  assert.equal(noTab.visitedVehicles, false);
  assert.equal(noTab.attempts, 0);
  // Баннер так и не появился после «Техники» — found=false, но
  // аудит всё равно возвращается на «Статистику» поименно.
  const noBannerClicks = [];
  const noBanner = await A.stabilizeKeyBanner(
    {
      evaluate: async (fn, arg) => {
        if (fn === A.auditClickTabInPage) {
          noBannerClicks.push(arg);
          return true;
        }
        return false;
      },
    },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(noBanner.found, false);
  assert.equal(noBanner.visitedVehicles, true);
  assert.equal(noBanner.returnedMain, true);
  assert.deepEqual(noBannerClicks, ['tabVehicles', 'tabMain']);
  // Стабилизация стоит в fixture-фазе до цикла тем, проблема
  // поименна; голого пассивного ожидания в fixture больше нет.
  const waitAt = auditSrc.indexOf('await stabilizeKeyBanner(win)');
  const themesAt = auditSrc.indexOf('for (const theme of AUDIT_THEMES)');
  assert.ok(waitAt > 0 && themesAt > waitAt, 'stabilizeKeyBanner до матрицы тем');
  assert.ok(!auditSrc.includes('await waitForKeyBanner(win);'), 'пассивное ожидание убрано');
  assert.match(auditSrc, /баннер ключа «Введите ключ Wargaming API» не появился/);
  assert.match(auditSrc, /fixtureKeyBannerWait/);
});

test('Ф55K: шапка перед 00 ждётся поименно, стабильно два опроса, дедлайн с диагнозом', async () => {
  const readyProbe = {
    ready: true,
    missing: [],
    logoId: 'logoHomeWelcome',
    logoRect: '64x64',
    logoNatural: '104x104',
    titleRect: '370x44',
    titleNatural: '984x117',
    titleFallback: null,
    headerText: '2.3.0 FREE',
  };
  const unloadedProbe = {
    ...readyProbe,
    ready: false,
    missing: ['logo-not-complete', 'title-not-complete'],
    logoNatural: '0x0',
    titleNatural: '0x0',
  };
  // Незагруженная шапка как buyer #48 windows-2025, затем
  // загруженная: ожидание не снимает рано и требует стабильности.
  const seq = [unloadedProbe, unloadedProbe, readyProbe, readyProbe];
  const waited = await A.waitForHeaderBrand(
    { evaluate: async () => seq.shift() },
    { deadlineMs: 5000, pollMs: 1 },
  );
  assert.equal(waited.ready, true);
  assert.equal(waited.attempts, 4);
  // Размер дёрнулся между опросами (перерендер) — стабильность
  // считается заново, промежуточное состояние не снимается.
  const seq2 = [
    readyProbe,
    { ...readyProbe, titleRect: '269x32' },
    { ...readyProbe, titleRect: '269x32' },
  ];
  const waited2 = await A.waitForHeaderBrand(
    { evaluate: async () => seq2.shift() },
    { deadlineMs: 5000, pollMs: 1 },
  );
  assert.equal(waited2.ready, true);
  assert.equal(waited2.attempts, 3);
  // Не дождались — ready=false, диагноз называет missing поименно.
  const never = await A.waitForHeaderBrand(
    { evaluate: async () => unloadedProbe },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(never.ready, false);
  assert.match(A.headerBrandDiagnosis(never), /missing=\[logo-not-complete,title-not-complete\]/);
  assert.match(A.headerBrandDiagnosis(never), /logo=logoHomeWelcome\/64x64\/natural=0x0/);
  // Порядок в исходнике: ожидание шапки до снимка 00, проблема
  // поименно, факт в отчёте; frame-probe декодирует шапку даже
  // при complete и несёт headerBrand в диагнозе.
  const waitAt = auditSrc.indexOf('await waitForHeaderBrand(win)');
  const shotAt = auditSrc.indexOf("path.join(outDir, '00-default-screen.png')");
  assert.ok(waitAt > 0 && shotAt > waitAt, 'waitForHeaderBrand до 00-default-screen');
  assert.match(auditSrc, /заголовок\/логотип шапки не отрисованы перед 00-default-screen/);
  assert.match(auditSrc, /headerBrandWait/);
  assert.match(auditSrc, /brandImgs\.includes\(im\)/);
  assert.match(auditSrc, /img\.hdr-title-img/);
  assert.match(auditSrc, /logoHomeWelcome/);
  assert.match(index, /class="hdr-title-img"/);
  assert.match(index, /id="logoHomeWelcome"/);
});

test('Ф55M: захват до оседания растра фона, декод background в probe (buyer #50)', async () => {
  const os = require('node:os');
  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1008,
    innerHeight: 681,
    devicePixelRatio: 1,
    runningAnimations: 1,
    overlayIds: [],
    uiTheme: 'premium',
    bgImagesDecoded: '1/1',
  };
  const opts = {
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    captureStabilityWaitMs: 1,
  };
  const tmpFile = (name) =>
    path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f55m-')), name || 'shot.png');

  // Seeded корень buyer #50/#55: первый захват — промежуточный
  // растр, дальше финальный, часы внутри масок тикают между
  // захватами. Аудит обязан оставить финальный кадр и назвать
  // стабильность поименно: тикание часов вне масок не видно и
  // попытки не съедает, а не красный diff без дефекта продукта.
  const file1 = tmpFile('screen-main-theme-premium.png');
  const seq1 = [
    themedPng({ flip: true }),
    themedPng({}),
    themedPng({ clock: true }),
    themedPng({}),
  ];
  let calls1 = 0;
  const settling = {
    evaluate: async () => ({ ...frameOk }),
    bringToFront: async () => {},
    screenshot: async (options) => {
      fs.writeFileSync(options.path, seq1[Math.min(calls1, seq1.length - 1)]);
      calls1 += 1;
    },
  };
  const shot1 = await A.screenshotWithNavigationRetry(
    settling,
    file1,
    'screenshot screen-main-theme-premium.png',
    opts,
  );
  assert.ok(fs.readFileSync(file1).equals(seq1[3]), 'остаётся осевший стабильный кадр');
  assert.equal(shot1.captureStable, true);
  assert.equal(shot1.captureAttempts, 4);
  assert.equal(calls1, 4);
  assert.deepEqual(shot1.captureProblems, []);
  assert.deepEqual(
    shot1.captureStabilityFacts.map((f) => f.verdict),
    ['first', 'differs', 'masked-equal', 'masked-equal'],
  );
  assert.match(A.screenshotDiagnosis(shot1.frame), /captureStable=true/);
  assert.match(A.screenshotDiagnosis(shot1.frame), /captureChain=\[1:[0-9a-f]{12}:first->/);
  assert.match(A.screenshotDiagnosis(shot1.frame), /bgImagesDecoded=1\/1/);

  // Уже осевший кадр: 3 одинаковых подряд вне масок, четвёртого нет.
  const file2 = tmpFile('00-default-screen.png');
  let calls2 = 0;
  const settled = {
    evaluate: async () => ({ ...frameOk }),
    bringToFront: async () => {},
    screenshot: async (options) => {
      fs.writeFileSync(options.path, plainPng());
      calls2 += 1;
    },
  };
  const shot2 = await A.screenshotWithNavigationRetry(settled, file2, 'screenshot 00.png', opts);
  assert.equal(shot2.captureStable, true);
  assert.equal(shot2.captureAttempts, 3);
  assert.equal(calls2, 3);

  // Seeded никогда не оседает вне масок: цикл ограничен максимумом
  // поименно, остаётся последний кадр-доказательство, проблема
  // поименно — не бесконечный захват и не молчаливый PASS.
  const file3 = tmpFile('screen-main-theme-premium.png');
  let calls3 = 0;
  const ticking = {
    evaluate: async () => ({ ...frameOk }),
    bringToFront: async () => {},
    screenshot: async (options) => {
      calls3 += 1;
      fs.writeFileSync(options.path, themedPng({ tick: calls3 }));
    },
  };
  const shot3 = await A.screenshotWithNavigationRetry(
    ticking,
    file3,
    'screenshot screen-main-theme-premium.png',
    { ...opts, captureStabilityAttempts: 4 },
  );
  assert.equal(shot3.captureStable, false);
  assert.equal(shot3.captureAttempts, 4);
  assert.equal(shot3.captureMaxAttempts, 4);
  assert.ok(
    fs.readFileSync(file3).equals(themedPng({ tick: 4 })),
    'остаётся последний кадр-доказательство',
  );
  assert.ok(
    shot3.captureProblems.some(
      (problem) =>
        /screen-main-theme-premium\.png: кадр не стабилизировался за 4 захватов/.test(problem) &&
        /максимум 4/.test(problem) &&
        /цепочка/.test(problem),
    ),
    'seeded проблема поименно: ' + shot3.captureProblems.join(' | '),
  );
  assert.match(A.screenshotDiagnosis(shot3.frame), /captureStable=false/);

  // Статика класса: probe декодирует background-image body
  // поименно (document.images фон не содержит), стабильность —
  // в захвате классом, а не в одном снимке buyer #50.
  assert.match(auditSrc, /bgImagesDecoded/);
  assert.match(auditSrc, /getComputedStyle\(document\.body\)\.backgroundImage/);
  assert.match(auditSrc, /captureStabilityAttempts/);
  assert.match(auditSrc, /stabilizeCapture/);
  for (const f of [file1, file2, file3])
    fs.rmSync(path.dirname(f), { recursive: true, force: true });
});

test('Ф56A: заморозка анимаций перед каждым захватом, фаза логотипа не ломает эталоны (buyer #51)', async () => {
  const os = require('node:os');
  // Семантика заморозки в странице: бесконечные sway+glare
  // (псевдоэлемент поименно) — pause+currentTime=0; конечная
  // модалка и transition — finish (конечное состояние, не
  // прозрачное начало); idle не трогается; бросающая
  // (scroll-timeline) и игнорирующая pause — поименно в фактах.
  const mkAnim = (name, iterations, extra) => {
    const anim = {
      animationName: name,
      playState: 'running',
      currentTime: 3456,
      effect: {
        pseudoElement: extra?.pseudo || null,
        getTiming: () => ({ iterations }),
      },
      pause() {
        if (!extra?.ignorePause) this.playState = 'paused';
      },
      finish() {
        this.playState = 'finished';
        this.currentTime = 300;
      },
    };
    if (extra?.throwOnSet) {
      Object.defineProperty(anim, 'currentTime', {
        get: () => 3456,
        set: () => {
          throw new Error('scroll timeline');
        },
      });
    }
    return anim;
  };
  const sway = mkAnim('blitzLogoSway', Infinity);
  const glare = mkAnim('blitzLogoGlare', Infinity, { pseudo: '::after' });
  const modal = mkAnim('wnModalIn', 1);
  const idle = { ...mkAnim('cancelled', Infinity), playState: 'idle' };
  const scroll = mkAnim('scrollDriven', Infinity, { throwOnSet: true });
  const stubborn = mkAnim('stubbornPulse', Infinity, { ignorePause: true });
  const animations = [sway, glare, modal, idle, scroll, stubborn];
  const prevDocument = global.document;
  const prevRaf = global.requestAnimationFrame;
  global.document = { getAnimations: () => animations };
  global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  let freezeFacts;
  try {
    freezeFacts = await A.freezeAnimationsInPage(50);
  } finally {
    global.document = prevDocument;
    global.requestAnimationFrame = prevRaf;
  }
  assert.equal(sway.playState, 'paused');
  assert.equal(sway.currentTime, 0, 'бесконечная sway заморожена на фазе 0');
  assert.equal(glare.playState, 'paused');
  assert.equal(glare.currentTime, 0, 'блик ::after заморожен на фазе 0');
  assert.equal(modal.playState, 'finished', 'конечная — finish, не начало');
  assert.deepEqual(freezeFacts.frozenInfinite, [
    'blitzLogoSway',
    'blitzLogoGlare::after',
    'stubbornPulse',
  ]);
  assert.deepEqual(freezeFacts.finishedFinite, ['wnModalIn']);
  assert.ok(
    freezeFacts.stillRunning.some((n) => /stubbornPulse@running/.test(n)),
    'не замёрзшая поименно: ' + freezeFacts.stillRunning.join(','),
  );
  assert.ok(
    freezeFacts.errors.some((e) => /scrollDriven: scroll timeline/.test(e)),
    'бросающая поименно: ' + freezeFacts.errors.join(','),
  );

  // Захват классом: Playwright после снимка возобновляет
  // анимации и фаза уходит (seeded-семантика buyer #51) —
  // заморозка обязана стоять перед КАЖДЫМ захватом, включая
  // stability-повтор, иначе соседние кадры различаются фазой.
  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1008,
    innerHeight: 681,
    devicePixelRatio: 1,
    runningAnimations: 1,
    overlayIds: [],
    uiTheme: 'premium',
  };
  const opts = {
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    captureStabilityWaitMs: 1,
    freezeFrameWaitMs: 1,
  };
  const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f56a-')), 'shot.png');
  const file1 = tmpFile();
  const app = { phase: 3456, freezeCalls: 0, captures: [] };
  const win = {
    evaluate: async (fn) => {
      if (fn === A.freezeAnimationsInPage) {
        app.freezeCalls += 1;
        app.phase = 0;
        return {
          total: 2,
          passes: 1,
          framesWaited: 2,
          frozenInfinite: ['blitzLogoSway', 'blitzLogoGlare::after'],
          finishedFinite: [],
          stillRunning: [],
          errors: [],
        };
      }
      return { ...frameOk };
    },
    bringToFront: async () => {},
    screenshot: async (options) => {
      app.captures.push(app.phase);
      fs.writeFileSync(options.path, plainPng());
      // Playwright возобновляет анимации после снимка, фаза уходит.
      app.phase += 1750;
    },
  };
  const shot = await A.screenshotWithNavigationRetry(
    win,
    file1,
    'screenshot screen-main-theme-premium.png',
    opts,
  );
  assert.deepEqual(app.captures, [0, 0, 0], 'каждый захват на фазе 0, включая stability-повторы');
  assert.equal(app.freezeCalls, 3, 'заморозка перед каждым захватом, не один раз');
  assert.equal(shot.captureStable, true);
  assert.deepEqual(shot.animationProblems, []);
  assert.match(
    A.screenshotDiagnosis(shot.frame),
    /animationFreeze=total=2 frozenInfinite=\[blitzLogoSway,blitzLogoGlare::after\]/,
  );

  // Seeded возврат корня buyer #51: заморозка не сработала
  // (анимация осталась running) — проблема поименно у
  // вызывающего, снимок всё равно снят доказательством, а не
  // тихий красный diff фазы против эталона.
  const file2 = tmpFile();
  const stuckWin = {
    evaluate: async (fn) => {
      if (fn === A.freezeAnimationsInPage) {
        return {
          total: 1,
          passes: 3,
          framesWaited: 2,
          frozenInfinite: [],
          finishedFinite: [],
          stillRunning: ['blitzLogoSway@running'],
          errors: [],
        };
      }
      return { ...frameOk };
    },
    bringToFront: async () => {},
    screenshot: async (options) => fs.writeFileSync(options.path, plainPng()),
  };
  const stuckShot = await A.screenshotWithNavigationRetry(
    stuckWin,
    file2,
    'screenshot screen-main-theme-ice.png',
    opts,
  );
  assert.ok(fs.existsSync(file2), 'снимок-доказательство снят при провале заморозки');
  assert.ok(
    stuckShot.animationProblems.some(
      (p) => /анимации не заморожены перед захватом поименно/.test(p) && /blitzLogoSway/.test(p),
    ),
    'seeded проблема поименно: ' + stuckShot.animationProblems.join(' | '),
  );

  // Seeded: сам evaluate заморозки падает — поименно, не пропуск.
  const file3 = tmpFile();
  const brokenWin = {
    evaluate: async (fn) => {
      if (fn === A.freezeAnimationsInPage) throw new Error('seeded freeze evaluate failed');
      return { ...frameOk };
    },
    bringToFront: async () => {},
    screenshot: async (options) => fs.writeFileSync(options.path, plainPng()),
  };
  const brokenShot = await A.screenshotWithNavigationRetry(
    brokenWin,
    file3,
    'screenshot 00.png',
    opts,
  );
  assert.ok(
    brokenShot.animationProblems.some((p) =>
      /заморозка анимаций перед захватом не выполнена: seeded freeze evaluate failed/.test(p),
    ),
    'seeded провал evaluate поименно: ' + brokenShot.animationProblems.join(' | '),
  );

  // Статика класса: заморозка в обоих путях захвата (первый и
  // stability-повтор), проблемы пробрасываются всем вызывающим,
  // reducedMotion-эмуляция не используется (aurora под ним
  // пере-включается, кадр маскировал бы рендер по умолчанию).
  assert.ok(
    (auditSrc.match(/freezeAnimationsBeforeCapture\(win, label, o\)/g) || []).length >= 2,
    'заморозка перед первым и повторным захватом',
  );
  assert.ok(
    (auditSrc.match(/animationProblems \|\| \[\]/g) || []).length >= 4,
    'проблемы заморозки у всех вызывающих поименно',
  );
  assert.ok(!/\.emulateMedia\(/.test(auditSrc), 'reducedMotion-эмуляция не выбрана');
  assert.match(auditSrc, /document\.getAnimations\(\)/);
  for (const f of [file1, file2, file3])
    fs.rmSync(path.dirname(f), { recursive: true, force: true });
});

test('Ф56C: плашка #a4Invite перед 00 ждётся видимой и стабильной, отсутствие — проблема поименно (buyer #52)', async () => {
  const absentProbe = {
    ready: false,
    present: false,
    visible: false,
    rect: null,
    text: '',
    missing: ['a4Invite-absent'],
    overlayIds: [],
  };
  const readyProbe = {
    ready: true,
    present: true,
    visible: true,
    rect: '560x74',
    text: 'Добро пожаловать в Blitz Stats. Приложение уже доступно, настройка займёт минуту.',
    missing: [],
    overlayIds: [],
  };
  // Seeded гонка buyer #52: плашки ещё нет (таймер 1500 мс не
  // сработал), затем появилась — ожидание не снимает кадр рано и
  // требует стабильности два опроса; пробник только читает DOM
  // поименно (evaluate с invitePlaqueInPage), кликов/удалений нет.
  const seenFns = [];
  const seq = [absentProbe, absentProbe, readyProbe, readyProbe];
  const waited = await A.waitForInvitePlaque(
    {
      evaluate: async (fn) => {
        seenFns.push(fn);
        return seq.shift();
      },
    },
    { deadlineMs: 5000, pollMs: 1 },
  );
  assert.equal(waited.ready, true);
  assert.equal(waited.attempts, 4);
  assert.ok(
    seenFns.every((fn) => fn === A.invitePlaqueInPage),
    'только чтение пробника',
  );
  assert.match(A.invitePlaqueDiagnosis(waited), /present=true visible=true rect=560x74/);
  assert.match(A.invitePlaqueDiagnosis(waited), /Добро пожаловать/);
  // Размер дёрнулся между опросами (пересоздание плашки) —
  // стабильность считается заново, промежуточный кадр не снимается.
  const seq2 = [readyProbe, { ...readyProbe, rect: '520x98' }, { ...readyProbe, rect: '520x98' }];
  const waited2 = await A.waitForInvitePlaque(
    { evaluate: async () => seq2.shift() },
    { deadlineMs: 5000, pollMs: 1 },
  );
  assert.equal(waited2.ready, true);
  assert.equal(waited2.attempts, 3);
  // Плашка видима, но кнопки нет — не ready, missing поименно.
  const noDismiss = {
    ...readyProbe,
    ready: false,
    missing: ['a4InviteDismiss-absent'],
  };
  const waited3 = await A.waitForInvitePlaque(
    { evaluate: async () => noDismiss },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(waited3.ready, false);
  assert.match(A.invitePlaqueDiagnosis(waited3), /missing=\[a4InviteDismiss-absent\]/);
  // Не появилась за дедлайн (оверлей держит показ) — ready=false,
  // диагноз называет отсутствие и блокирующий слой поименно, а не
  // тихий снимок гонки.
  const blocked = { ...absentProbe, overlayIds: ['wnOverlayHist'] };
  const never = await A.waitForInvitePlaque(
    { evaluate: async () => blocked },
    { deadlineMs: 5, pollMs: 1 },
  );
  assert.equal(never.ready, false);
  assert.match(A.invitePlaqueDiagnosis(never), /present=false visible=false/);
  assert.match(A.invitePlaqueDiagnosis(never), /missing=\[a4Invite-absent\]/);
  assert.match(A.invitePlaqueDiagnosis(never), /overlays=\[wnOverlayHist\]/);
  // Ошибка evaluate при перерендере не роняет ожидание.
  let calls = 0;
  const recovered = await A.waitForInvitePlaque(
    {
      evaluate: async () => {
        calls += 1;
        if (calls === 1) throw new Error('seeded context destroyed');
        return readyProbe;
      },
    },
    { deadlineMs: 5000, pollMs: 1 },
  );
  assert.equal(recovered.ready, true);
  assert.equal(recovered.attempts, 3);
  assert.equal(recovered.lastError, null);
  // Порядок в исходнике: ожидание плашки после шапки и до снимка
  // 00, этап progress и факт в отчёте поименно, проблема поименно.
  const headerAt = auditSrc.indexOf('await waitForHeaderBrand(win)');
  const waitAt = auditSrc.indexOf('await waitForInvitePlaque(win)');
  const shotAt = auditSrc.indexOf("path.join(outDir, '00-default-screen.png')");
  const inventoryAt = auditSrc.indexOf("writeProgress(outDir, 'fresh:inventory'");
  assert.ok(headerAt > 0 && waitAt > headerAt, 'плашка после шапки');
  assert.ok(shotAt > waitAt, 'waitForInvitePlaque до 00-default-screen');
  assert.ok(inventoryAt > shotAt, 'inventory после кадра 00');
  assert.match(auditSrc, /fresh:wait-invite-plaque/);
  assert.match(
    auditSrc,
    /плашка онбординга #a4Invite не появилась видимой перед 00-default-screen/,
  );
  assert.match(auditSrc, /invitePlaqueWait,/);
  // До inventory плашку никто не кликает и не удаляет: в теле
  // runAudit до fresh:inventory нет кнопок плашки поименно —
  // inventory позже кликает их сам (фаза 54), порядок цел.
  const beforeInventory = auditSrc.slice(auditSrc.indexOf('async function runAudit'), inventoryAt);
  assert.ok(
    !/a4Invite(Action|Later|Dismiss)/.test(beforeInventory),
    'кнопки плашки до inventory не трогаются',
  );
  assert.ok(!/a4Invite[\s\S]{0,80}\.remove\(\)/.test(auditSrc), 'DOM плашки аудит не удаляет');
  const ordered = A.orderInventoryQueue(
    ['btnWidgetWelcome', 'a4InviteDismiss', 'a4InviteAction', 'a4InviteLater'].map((id) => ({
      descriptor: { id },
    })),
  ).map((item) => item.descriptor.id);
  assert.deepEqual(ordered, [
    'a4InviteAction',
    'a4InviteLater',
    'btnWidgetWelcome',
    'a4InviteDismiss',
  ]);
});

test('Ф56E: кадр обязан повторяться вне масок времени, флип первого кадра не сохраняется (buyer #55)', async () => {
  const os = require('node:os');
  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1008,
    innerHeight: 681,
    devicePixelRatio: 1,
    runningAnimations: 1,
    overlayIds: [],
    uiTheme: 'premium',
    bgImagesDecoded: '1/1',
  };
  const opts = { screenshotTimeoutMs: 1000, frameTimeoutMs: 50, captureStabilityWaitMs: 1 };
  const tmpFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f56e-')), name);
  const seqWin = (seq) => {
    let calls = 0;
    return {
      calls: () => calls,
      win: {
        evaluate: async () => ({ ...frameOk }),
        bringToFront: async () => {},
        screenshot: async (options) => {
          fs.writeFileSync(options.path, seq[Math.min(calls, seq.length - 1)]);
          calls += 1;
        },
      },
    };
  };
  const flip = themedPng({ flip: true });
  const normal = themedPng({});
  const normalClock = themedPng({ clock: true });

  // Seeded корень buyer #55: флип пережил первые ДВА захвата
  // (прежняя стабилизация 2 подряд за 300 мс объявляла его
  // стабильным), затем кадр осел, часы внутри масок тикают.
  // Сохраняется стабильный нормальный кадр, цепочка поименно.
  const file1 = tmpFile('screen-main-theme-premium.png');
  const seeded1 = seqWin([flip, flip, normal, normalClock, normal]);
  const shot1 = await A.screenshotWithNavigationRetry(
    seeded1.win,
    file1,
    'screenshot screen-main-theme-premium.png',
    opts,
  );
  assert.equal(shot1.captureStable, true);
  assert.equal(shot1.captureAttempts, 5);
  assert.equal(seeded1.calls(), 5);
  assert.ok(fs.readFileSync(file1).equals(normal), 'сохранён стабильный кадр, не флип');
  assert.deepEqual(shot1.captureProblems, []);
  assert.deepEqual(
    shot1.captureStabilityFacts.map((f) => f.verdict),
    ['first', 'masked-equal', 'differs', 'masked-equal', 'masked-equal'],
  );
  assert.ok(shot1.captureStabilityFacts[2].totalL1 > 10000, 'флип виден вне масок поименно');
  assert.match(A.screenshotDiagnosis(shot1.frame), /captureChain=\[1:[0-9a-f]{12}:first->/);
  assert.match(A.screenshotDiagnosis(shot1.frame), /:differs\(L1=\d+,плиток=\d+\)/);

  // Seeded вечный флип: максимум попыток поименно (константа
  // класса), проблема поименно, последний кадр — доказательство.
  const file2 = tmpFile('screen-main-theme-premium.png');
  const seeded2 = seqWin([flip, normal, flip, normal, flip, normal, flip, normal]);
  const shot2 = await A.screenshotWithNavigationRetry(
    seeded2.win,
    file2,
    'screenshot screen-main-theme-premium.png',
    opts,
  );
  assert.equal(shot2.captureStable, false);
  assert.equal(shot2.captureAttempts, A.CAPTURE_STABILITY_MAX_ATTEMPTS);
  assert.equal(shot2.captureRequiredConsecutive, A.CAPTURE_STABILITY_REQUIRED_CONSECUTIVE);
  assert.ok(fs.existsSync(file2), 'кадр-доказательство сохранён');
  assert.ok(
    shot2.captureProblems.some(
      (problem) =>
        /кадр не стабилизировался за 7 захватов/.test(problem) &&
        /нужно 3 подряд одинаковых вне масок времени/.test(problem) &&
        /максимум 7/.test(problem) &&
        /эталоном не является/.test(problem),
    ),
    'seeded вечный флип поименно: ' + shot2.captureProblems.join(' | '),
  );

  // CDP-запасной захват (кадры стоят): флип первого CDP-кадра,
  // дальше стабильный — стабилизация тем же путём, метод поименно.
  const file3 = tmpFile('screen-main-theme-premium.png');
  const cdpSeq = [flip, normal, normalClock, normal];
  let cdpCalls = 0;
  const cdpWin = {
    evaluate: async () => ({ ...frameOk, frames: 0 }),
    bringToFront: async () => {},
    screenshot: async () => {
      throw new Error('page.screenshot: Timeout 20000ms exceeded.');
    },
    context: () => ({
      newCDPSession: async () => ({
        send: async () => {
          const data = cdpSeq[Math.min(cdpCalls, cdpSeq.length - 1)].toString('base64');
          cdpCalls += 1;
          return { data };
        },
        detach: async () => {},
      }),
    }),
  };
  const shot3 = await A.screenshotWithNavigationRetry(
    cdpWin,
    file3,
    'screenshot screen-main-theme-premium.png',
    opts,
  );
  assert.equal(shot3.method, 'cdp-fromSurface-false');
  assert.equal(shot3.captureStable, true);
  assert.equal(shot3.captureAttempts, 4);
  assert.equal(cdpCalls, 4);
  assert.ok(fs.readFileSync(file3).equals(normal), 'CDP: сохранён стабильный кадр, не флип');
  assert.ok(shot3.captureStabilityFacts.every((f) => f.method === 'cdp-fromSurface-false'));

  // Не декодируемый кадр: повторение недоказано поименно, а не
  // стабильность по сырым байтам одинакового мусора.
  const file4 = tmpFile('screen-main-theme-premium.png');
  const seeded4 = seqWin([Buffer.from('not-a-png')]);
  const shot4 = await A.screenshotWithNavigationRetry(
    seeded4.win,
    file4,
    'screenshot screen-main-theme-premium.png',
    { ...opts, captureStabilityAttempts: 3 },
  );
  assert.equal(shot4.captureStable, false);
  assert.deepEqual(
    shot4.captureStabilityFacts.map((f) => f.verdict),
    ['undecodable', 'undecodable', 'undecodable'],
  );
  assert.ok(shot4.captureProblems.some((problem) => /undecodable/.test(problem)));

  // Статика класса: маски/aa из screenshot-diff (одна копия масок
  // на стабилизацию и diff-гейт), сырой байтовый хэш не сравнивает,
  // проблемы стабилизации у всех вызывающих, факты в отчёте.
  assert.match(auditSrc, /require\('\.\/screenshot-diff\.cjs'\)/);
  assert.ok(!/fileHash/.test(auditSrc), 'сырой байтовый хэш стабилизации убран');
  assert.ok(
    (auditSrc.match(/captureProblems \|\| \[\]/g) || []).length >= 4,
    'проблемы стабилизации у всех вызывающих поименно',
  );
  assert.match(auditSrc, /captureShots/);
  assert.match(auditSrc, /fixtureCaptureShots/);
  assert.equal(A.CAPTURE_STABILITY_REQUIRED_CONSECUTIVE, 3);
  assert.equal(A.CAPTURE_STABILITY_MAX_ATTEMPTS, 7);
  assert.equal(A.CAPTURE_STABILITY_WAIT_MS, 500);
  for (const f of [file1, file2, file3, file4])
    fs.rmSync(path.dirname(f), { recursive: true, force: true });
});

test('Ф56G: первый тематический кадр прогрет дольше флипа, язык доказан поименно (gate #65)', async () => {
  const os = require('node:os');
  // Константы поименно: отрезок зачётной стабильности первого
  // кадра >=3 с пауз, прогрев+отрезок >=6,5 с — кратно дольше
  // жизни флипа gate #65 (все 3 захвата на отрезке ~1 с пауз) и
  // buyer #55 (2 захвата внутри секунды). Diff не ослаблен:
  // обычные снимки прежними константами фронта E.
  assert.equal(A.FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS, 3500);
  assert.equal(A.FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE, 4);
  assert.equal(A.FIRST_FIXTURE_CAPTURE_WAIT_MS, 1000);
  assert.equal(A.FIRST_FIXTURE_CAPTURE_MAX_ATTEMPTS, 9);
  assert.ok(
    (A.FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE - 1) * A.FIRST_FIXTURE_CAPTURE_WAIT_MS >= 3000,
    'отрезок стабильности первого кадра >=3 с',
  );
  assert.ok(
    A.FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS +
      (A.FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE - 1) * A.FIRST_FIXTURE_CAPTURE_WAIT_MS >=
      6500,
    'прогрев + отрезок дольше наблюдаемой жизни флипа',
  );
  assert.equal(A.CAPTURE_STABILITY_REQUIRED_CONSECUTIVE, 3, 'обычные снимки не изменены');
  assert.match(auditSrc, /captureWarmupWaitMs: FIRST_FIXTURE_CAPTURE_WARMUP_WAIT_MS/);
  assert.match(auditSrc, /firstFixtureShot/);

  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1008,
    innerHeight: 681,
    devicePixelRatio: 1,
    runningAnimations: 1,
    overlayIds: [],
    uiTheme: 'premium',
    bgImagesDecoded: '1/1',
  };
  const flip = themedPng({ flip: true });
  const normal = themedPng({});
  const tmpFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f56g-')), name);
  const seqWin = (seq) => {
    const paths = [];
    return {
      paths,
      win: {
        evaluate: async () => ({ ...frameOk }),
        bringToFront: async () => {},
        screenshot: async (options) => {
          paths.push(options.path);
          fs.writeFileSync(options.path, seq[Math.min(paths.length - 1, seq.length - 1)]);
        },
      },
    };
  };
  // Ф56J (gate #68): время прогрева фейковое классом — часы
  // двигает только запрошенная пауза. Прежний ассерт
  // waitedMs >= 5 по реальным Date.now/setTimeout ложно краснел
  // под нагрузкой CI (таймер чуть раньше срока + усечение
  // миллисекунд), хотя ожидание было честным. Теперь пауза и
  // waitedMs доказываются поименно и точно, без реального
  // времени: возврат/урезание паузы в аудите краснит тест
  // детерминированно, а не по везению планировщика.
  const warmupClock = { nowMs: 1000, sleeps: [] };
  const firstShotOpts = {
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    captureWarmupWaitMs: 5,
    captureWarmupNow: () => warmupClock.nowMs,
    captureWarmupSleep: async (ms) => {
      warmupClock.sleeps.push(ms);
      warmupClock.nowMs += ms;
    },
    captureStabilityRequired: A.FIRST_FIXTURE_CAPTURE_REQUIRED_CONSECUTIVE,
    captureStabilityAttempts: A.FIRST_FIXTURE_CAPTURE_MAX_ATTEMPTS,
    captureStabilityWaitMs: 1,
  };

  // Seeded корень gate #65: флип пережил throwaway и первые три
  // зачётных захвата (прежний отрезок фронта E объявил бы его
  // стабильным), затем осел. Сохраняется нормальный кадр,
  // throwaway-файл удалён и в зачёт не попал.
  const file1 = tmpFile('screen-main-theme-premium.png');
  const seeded1 = seqWin([flip, flip, flip, flip, normal, normal, normal, normal]);
  const shot1 = await A.screenshotWithNavigationRetry(
    seeded1.win,
    file1,
    'fixture screenshot screen-main-theme-premium.png',
    firstShotOpts,
  );
  assert.equal(shot1.captureStable, true);
  assert.equal(shot1.captureAttempts, 7, 'флип не объявлен стабильным на коротком отрезке');
  assert.equal(shot1.captureRequiredConsecutive, 4);
  assert.ok(fs.readFileSync(file1).equals(normal), 'сохранён осевший кадр, не флип');
  assert.equal(seeded1.paths.length, 8, 'throwaway + 7 зачётных захватов');
  assert.match(seeded1.paths[0], /\.warmup\.png$/, 'первый захват — throwaway поименно');
  assert.ok(!fs.existsSync(file1 + '.warmup.png'), 'throwaway-файл удалён');
  assert.equal(shot1.captureWarmup.waitMs, 5);
  assert.equal(shot1.captureWarmup.method, 'playwright');
  assert.deepEqual(warmupClock.sleeps, [5], 'пауза прогрева запрошена поименно один раз');
  assert.equal(shot1.captureWarmup.waitedMs, 5, 'ожидание прогрева фактическое по фейковым часам');
  assert.deepEqual(shot1.captureProblems, []);
  const facts1 = A.captureShotFacts('screen-main-theme-premium.png', shot1);
  assert.equal(facts1.captureWarmup.waitMs, 5, 'прогрев поименно в фактах отчёта');
  assert.equal(facts1.captureWarmup.waitedMs, 5, 'фактическое ожидание поименно в фактах отчёта');
  assert.equal(facts1.captureStabilityWaitMs, 1);

  // Seeded вечный флип первого кадра: максимум поименно,
  // проблема поименно, кадр-доказательство сохранён.
  const file2 = tmpFile('screen-main-theme-premium.png');
  const seeded2 = seqWin([flip, normal, flip, normal, flip, normal, flip]);
  const shot2 = await A.screenshotWithNavigationRetry(
    seeded2.win,
    file2,
    'fixture screenshot screen-main-theme-premium.png',
    { ...firstShotOpts, captureStabilityAttempts: 5 },
  );
  assert.equal(shot2.captureStable, false);
  assert.equal(shot2.captureAttempts, 5);
  assert.ok(shot2.captureProblems.some((p) => /не стабилизировался за 5 захватов/.test(p)));
  assert.ok(fs.existsSync(file2), 'кадр-доказательство сохранён');
  assert.ok(!fs.existsSync(file2 + '.warmup.png'), 'throwaway удалён и при вечном флипе');

  // Язык классом: только RU/EN/UK получают поименный эффект.
  assert.deepEqual(A.LANGUAGE_CONTROL_LANGS, ['ru', 'en', 'uk']);
  assert.equal(A.inventoryEffectKind({ lang: 'en', text: 'EN' }), 'language');
  assert.equal(A.inventoryEffectKind({ lang: 'ru', text: 'RU' }), 'language');
  assert.equal(A.inventoryEffectKind({ lang: 'uk', text: 'UK' }), 'language');
  assert.equal(A.inventoryEffectKind({ id: 'btnSettingsWelcome', lang: '' }), '');

  // Fake-мир gate #65: обработчик языка асинхронный — сохранение
  // и перерисовка приходят позже окна DOM-детектора (settleMs=1
  // в тесте, 700 мс в аудите), DOM-мутации внутри окна нет.
  // Поименный поллинг обязан дождаться docLang/aria-pressed и
  // перерисованного узла; уже выбранный RU доказывается заменой
  // узла, а не состоянием «язык и так ru».
  const langDesc = (lang, text) => ({
    tag: 'button',
    type: '',
    role: '',
    id: '',
    text,
    visible: true,
    disabled: false,
    href: '',
    lang,
  });
  const makeLangWorld = (broken) => {
    const world = { docLang: 'ru', pressedLang: 'ru', marked: {}, clicks: [] };
    const handleFor = (descriptor) => ({
      evaluate: async (fn) => {
        if (fn === A.describeControlInPage) return descriptor;
        if (fn === A.clickControlInPage) {
          world.clicks.push(descriptor.lang);
          if (broken !== descriptor.lang) {
            setTimeout(() => {
              world.docLang = descriptor.lang;
              world.pressedLang = descriptor.lang;
              world.marked = {};
            }, 30);
          }
          return { clicked: true, effect: '', clickError: '' };
        }
        return true;
      },
    });
    const probe = (lang) => ({
      present: true,
      docLang: world.docLang,
      pressed: world.pressedLang === lang ? 'true' : 'false',
      marked: !!world.marked[lang],
    });
    const win = {
      $$: async () =>
        [langDesc('ru', 'RU'), langDesc('en', 'EN'), langDesc('uk', 'UK')].map(handleFor),
      evaluate: async (fn, arg) => {
        if (fn === A.markLanguageNodeInPage) {
          world.marked[arg] = true;
          return probe(arg);
        }
        if (fn === A.languageProbeInPage) return probe(arg);
        return true;
      },
    };
    return { world, win };
  };
  const langOpts = {
    pollMs: 1,
    clickSettleMs: 1,
    deadlineMs: 5000,
    languageEffectMs: 2000,
    evaluateTimeoutMs: 1000,
  };
  const happy = makeLangWorld('');
  const inv = await A.runInventory(happy.win, langOpts);
  const sum = A.summarizeInventory(inv.controls);
  assert.equal(sum.total, 3, 'кнопки языка из inventory не убраны');
  assert.equal(sum.dead.length, 0, 'dead=0: ' + JSON.stringify(sum.dead));
  assert.deepEqual(happy.world.clicks, ['ru', 'en', 'uk'], 'каждый язык кликнут ровно раз');
  assert.deepEqual(
    inv.controls.map((c) => c.effect),
    ['language-ru', 'language-en', 'language-uk'],
    'эффект каждого языка поименно',
  );
  assert.deepEqual(inv.problems, []);

  // Seeded мёртвый EN: переключения нет — dead поименно с
  // диагнозом состояния, поименная проверка не маскирует.
  const brokenEn = makeLangWorld('en');
  const sumEn = A.summarizeInventory(
    (await A.runInventory(brokenEn.win, { ...langOpts, languageEffectMs: 600 })).controls,
  );
  assert.deepEqual(
    sumEn.dead.map((r) => r.label),
    ['EN'],
  );
  assert.match(sumEn.dead[0].reason, /язык не переключился на en за 600мс/);
  assert.match(sumEn.dead[0].reason, /docLang=ru/);
  assert.match(sumEn.dead[0].reason, /узел перерисован=нет/);

  // Seeded мёртвый уже выбранный RU: состояние docLang=ru до и
  // после, но узел не перерисован — dead поименно, а не alive по
  // предсостоянию.
  const brokenRu = makeLangWorld('ru');
  const sumRu = A.summarizeInventory(
    (await A.runInventory(brokenRu.win, { ...langOpts, languageEffectMs: 600 })).controls,
  );
  assert.deepEqual(
    sumRu.dead.map((r) => r.label),
    ['RU'],
  );
  assert.match(sumRu.dead[0].reason, /язык не переключился на ru за 600мс/);

  for (const f of [file1, file2]) fs.rmSync(path.dirname(f), { recursive: true, force: true });
});

test('Ф56I: мышь уводится в нейтральную точку перед каждым захватом, тултип дожидается (buyer #59)', async () => {
  const os = require('node:os');
  const frameOk = {
    frames: 2,
    frameWaitMs: 16,
    visibilityState: 'visible',
    hasFocus: true,
    innerWidth: 1008,
    innerHeight: 681,
    devicePixelRatio: 1,
    runningAnimations: 1,
    overlayIds: [],
    uiTheme: 'neon',
  };
  const opts = {
    screenshotTimeoutMs: 1000,
    frameTimeoutMs: 50,
    captureStabilityWaitMs: 1,
    freezeFrameWaitMs: 1,
    hoverParkDeadlineMs: 2000,
    hoverParkPollMs: 1,
  };
  const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f56i-')), 'shot.png');
  // Fake-мир buyer #59: настоящий клик по плитке темы оставил мышь
  // над вкладкой «Прогресс» (data-tip) после закрытия настроек,
  // тултип продукта виден. Увод мыши прячет его не мгновенно, а по
  // грейсу продукта: первый пробник после увода ещё видит тултип,
  // следующий — уже нет. Захват обязан дождаться, а не снять кадр
  // с подсказкой и не удалить DOM тултипа.
  const makeWorld = (behavior) => {
    const app = {
      tooltipVisible: true,
      probesAfterPark: 0,
      mouseMoves: [],
      capturesWithTooltip: 0,
      captures: 0,
    };
    const win = {
      evaluate: async (fn) => {
        if (fn === A.hoverStateInPage) {
          if (app.mouseMoves.length && app.tooltipVisible && !behavior.stuck) {
            app.probesAfterPark += 1;
            if (app.probesAfterPark >= 2) app.tooltipVisible = false;
          }
          return {
            tooltipVisible: app.tooltipVisible,
            tooltipText: app.tooltipVisible
              ? 'Вкладка «Прогресс» Эволюция, оценка эффективности, коуч'
              : '',
            hoverTip: app.tooltipVisible ? 'button#tabProgress.btn «Прогресс»' : null,
            hoverInteractive: app.tooltipVisible ? 'button#tabProgress.btn «Прогресс»' : null,
            hoverDeepest: app.tooltipVisible ? 'button#tabProgress.btn «Прогресс»' : 'body',
            activeTip: null,
            innerWidth: 1008,
            innerHeight: 681,
          };
        }
        if (fn === A.hoverNeutralPointInPage) {
          return behavior.noNeutral
            ? {
                x: null,
                y: null,
                name: null,
                under: null,
                rejected: ['левый верхний угол: button#logoHome', 'правый нижний угол: a.skip'],
              }
            : { x: 2, y: 2, name: 'левый верхний угол', under: 'body', rejected: [] };
        }
        if (fn === A.freezeAnimationsInPage) {
          return {
            total: 1,
            passes: 1,
            framesWaited: 2,
            frozenInfinite: ['blitzLogoSway'],
            finishedFinite: [],
            stillRunning: [],
            errors: [],
          };
        }
        return { ...frameOk };
      },
      mouse: {
        move: async (x, y) => {
          app.mouseMoves.push([x, y]);
        },
      },
      bringToFront: async () => {},
      screenshot: async (options) => {
        app.captures += 1;
        if (app.tooltipVisible) app.capturesWithTooltip += 1;
        fs.writeFileSync(options.path, plainPng());
      },
    };
    return { app, win };
  };

  // Здоровый путь: тултип виден до увода, мышь уводится поименно
  // перед каждым из 3 захватов стабильности, все кадры чистые.
  const file1 = tmpFile();
  const healthy = makeWorld({});
  const shot = await A.screenshotWithNavigationRetry(
    healthy.win,
    file1,
    'screenshot screen-main-theme-neon.png',
    opts,
  );
  assert.equal(shot.captureStable, true);
  assert.equal(shot.captureAttempts, 3);
  assert.deepEqual(shot.hoverProblems, []);
  assert.equal(healthy.app.capturesWithTooltip, 0, 'ни один захват не снят с тултипом');
  assert.ok(
    healthy.app.mouseMoves.length >= 3,
    'увод мыши перед каждым захватом, включая stability-повторы: ' + healthy.app.mouseMoves.length,
  );
  assert.ok(
    healthy.app.mouseMoves.every(([x, y]) => x === 2 && y === 2),
    'мышь уводится в нейтральную точку поименно, а не куда попало',
  );
  assert.equal(shot.hoverPark.clean, true);
  assert.equal(shot.hoverPark.moved, true);
  assert.equal(shot.hoverPark.point.name, 'левый верхний угол');
  assert.equal(shot.hoverPark.point.under, 'body');
  assert.equal(shot.hoverPark.initial.tooltipVisible, true);
  assert.match(shot.hoverPark.initial.tooltipText, /Вкладка «Прогресс»/);
  assert.match(A.screenshotDiagnosis(shot.frame), /hoverPark=точка=левый верхний угол\(2,2/);
  const facts = A.captureShotFacts('screen-main-theme-neon.png', shot);
  assert.equal(facts.hoverPark.clean, true);
  assert.equal(facts.hoverPark.initialHoverTip, 'button#tabProgress.btn «Прогресс»');

  // Seeded тултип не исчезает (фокус/продукт держит подсказку):
  // дедлайн ограничен, проблема поименно с текстом тултипа,
  // hover-элементом и нейтральной точкой, кадр-доказательство снят.
  const file2 = tmpFile();
  const stuck = makeWorld({ stuck: true });
  const stuckShot = await A.screenshotWithNavigationRetry(
    stuck.win,
    file2,
    'screenshot screen-main-theme-emerald.png',
    { ...opts, hoverParkDeadlineMs: 30 },
  );
  assert.ok(fs.existsSync(file2), 'кадр-доказательство снят при неисчезнувшем тултипе');
  assert.equal(stuckShot.hoverPark.clean, false);
  assert.ok(
    stuckShot.hoverProblems.some(
      (p) =>
        /тултип\/hover не исчез за 30мс/.test(p) &&
        /левый верхний угол \(2,2\)/.test(p) &&
        /Вкладка «Прогресс»/.test(p) &&
        /tabProgress/.test(p),
    ),
    'seeded проблема поименно: ' + stuckShot.hoverProblems.join(' | '),
  );

  // Seeded нейтральной точки нет (все углы/края заняты
  // интерактивом): мышь не уводится на чужую кнопку, отклонённые
  // кандидаты поименно, а не тихий снимок с hover.
  const file3 = tmpFile();
  const noNeutral = makeWorld({ noNeutral: true });
  noNeutral.app.tooltipVisible = false;
  const noNeutralShot = await A.screenshotWithNavigationRetry(
    noNeutral.win,
    file3,
    'screenshot 00-default-screen.png',
    opts,
  );
  assert.equal(noNeutral.app.mouseMoves.length, 0, 'мышь не уводится на интерактив');
  assert.ok(
    noNeutralShot.hoverProblems.some(
      (p) => /нейтральная точка/.test(p) && /button#logoHome/.test(p),
    ),
    'seeded кандидаты поименно: ' + noNeutralShot.hoverProblems.join(' | '),
  );

  // Статика класса: увод мыши в обоих путях захвата (первый и
  // stability-повтор), проблемы у всех четырёх вызывающих и в
  // catch-ветках, настоящий клик плитки фронта H не откачен,
  // продукт не маскируется удалением/скрытием DOM тултипа.
  assert.ok(
    (auditSrc.match(/parkMouseBeforeCapture\(win, label, o\)/g) || []).length >= 2,
    'увод мыши перед первым и повторным захватом',
  );
  assert.ok(
    (auditSrc.match(/hoverProblems \|\| \[\]/g) || []).length >= 4,
    'проблемы увода мыши у всех вызывающих поименно',
  );
  assert.ok(
    (auditSrc.match(/auditHoverProblems \|\| \[\]/g) || []).length >= 4,
    'проблемы увода мыши в catch-ветках поименно',
  );
  assert.match(auditSrc, /win\.mouse\.move\(point\.x, point\.y\)/);
  assert.match(auditSrc, /handle\.click\(\{ timeout: clickTimeoutMs \}\)/);
  assert.ok(
    !/getElementById\('tooltip'\)[\s\S]{0,200}classList\.add\('hidden'\)/.test(auditSrc),
    'аудит не прячет тултип продукта напрямую',
  );
  assert.match(index, /id="tooltip"/);
  assert.match(index, /data-tip="\$\{tr\('tip\.tabProgress'/);
  for (const f of [file1, file2, file3])
    fs.rmSync(path.dirname(f), { recursive: true, force: true });
});
