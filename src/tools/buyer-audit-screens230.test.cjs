'use strict';
/* buyer-audit-screens230.test.cjs — С12: план экранов/тем, DOM-пробник,
 * сверка с renderer/index.html и CI workflow. Свежий профиль/дефолты
 * проверяются статически: темы dataset-ом, store не сохраняется.
 * Запуск: node --test tools/buyer-audit-screens230.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const A = require('./buyer-audit-exe230.cjs');
const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const auditSrc = fs.readFileSync(path.join(__dirname, 'buyer-audit-exe230.cjs'), 'utf8');
const workflow = fs.readFileSync(
  path.join(root, '..', '.github', 'workflows', 'buyer-audit.yml'),
  'utf8',
);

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
  assert.equal(store.account.nickname, 'BuyerAudit');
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
  assert.match(auditSrc, /dataset\.uiTheme = 'premium'/);
  assert.match(auditSrc, /defaultsUntouched: true/);
  assert.match(auditSrc, /freshProfileDir/);
});

test('С12: CI workflow — buyer-audit + screenshot-diff с эталонами, warning без манифеста', () => {
  assert.match(workflow, /buyer-audit-exe230\.cjs --out buyer-audit-out/);
  assert.match(workflow, /screenshot-diff\.cjs --dir buyer-audit-out/);
  assert.match(workflow, /buyer-audit-etalons\.json/);
  // Фаза31: workflow ужесточён до ::error:: (без эталонов diff не
  // выполнен — это провал, а не предупреждение).
  assert.match(workflow, /::error::Эталоны buyer-audit не закоммичены/);
  assert.match(workflow, /buyer-audit-etalons\.candidate\.json --update/);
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
