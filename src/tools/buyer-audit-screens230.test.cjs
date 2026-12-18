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
  const { EventEmitter } = require('node:events');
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
    // seeded launch timeout (app=null): исходная ошибка сохранена,
    // честный диагноз, этап launch-failed, evidence-лог написан
    let launchOpts = null;
    const failLaunch = {
      launch: async (opts) => {
        launchOpts = opts;
        throw new Error('seeded launch timeout 60000ms');
      },
    };
    await assert.rejects(
      A.launchApp(failLaunch, { exePath: 'x.exe' }, path.join(tmp, 'p1'), tmp, 'fresh'),
      /fresh launch failed: seeded launch timeout 60000ms \[.*app=null/,
    );
    assert.equal(launchOpts.timeout, config.timeoutMs);
    assert.ok(launchOpts.args.includes('--disable-gpu'));
    let stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fresh:launch-failed');
    assert.match(stage.diagnosis, /app=null/);
    assert.match(fs.readFileSync(path.join(tmp, 'buyer-audit-app.log'), 'utf8'), /diagnosis/);
    // seeded firstWindow hang/timeout: процесс убит, stderr в
    // evidence, этап firstWindow-failed отделён от launch
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.pid = 4242;
    let killed = false;
    proc.kill = () => {
      killed = true;
      return true;
    };
    const fakeApp = {
      process: () => proc,
      firstWindow: async () => {
        proc.stderr.emit('data', 'seeded-stderr-boom\n');
        throw new Error('seeded firstWindow timeout');
      },
      close: async () => {},
    };
    await assert.rejects(
      A.launchApp({ launch: async () => fakeApp }, { exePath: 'x.exe' }, 'p2', tmp, 'fixture'),
      /fixture firstWindow failed: seeded firstWindow timeout/,
    );
    assert.equal(killed, true);
    stage = JSON.parse(fs.readFileSync(path.join(tmp, 'buyer-audit-progress.json'), 'utf8'));
    assert.equal(stage.stage, 'fixture:firstWindow-failed');
    assert.equal(stage.killed, true);
    assert.match(stage.appOutputTail, /seeded-stderr-boom/);
    assert.match(
      fs.readFileSync(path.join(tmp, 'buyer-audit-app.log'), 'utf8'),
      /seeded-stderr-boom/,
    );
    // killApp(null) — честный диагноз, не throw и не тихий пропуск
    assert.equal(A.killApp(null, 'fresh', tmp).killed, false);
    // статика класса: голого rmSync профиля и clearTimeout(deadline)
    // в finally больше нет, main выходит форсом
    assert.ok(!/fs\.rmSync\(profile/.test(auditSrc), 'нет голого rmSync профиля');
    assert.ok(!auditSrc.includes('clearTimeout(deadline)'), 'deadline не очищается до выхода');
    assert.match(auditSrc, /maxRetries: 10/);
    assert.match(auditSrc, /phase \+ ':launch'/);
    assert.match(auditSrc, /phase \+ ':firstWindow'/);
    assert.match(auditSrc, /buyer-audit-app\.log/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
