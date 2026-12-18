// pr228.test.cjs — пакет ПР 2.2.8 (дефекты со скриншотов реального ПК).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Pr = require('../pr228.js');
const Diagnostics = require('../diagnostics.js');
const SelfCheck = require('../self-check.js');
const Integrity = require('../integrity.js');

const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

// 1. Ник с завершающим подчёркиванием — другой аккаунт.
test('ПР1: точный ник первым, автоподмена похожего аккаунта запрещена', () => {
  const players = [
    { account_id: 596244800, nickname: 'KoJlu6pu_B_qpoKyce' },
    { account_id: 596244581, nickname: 'KoJlu6pu_B_qpoKyce_' },
  ];
  const sorted = Pr.sortPlayersByExact(players, 'KoJlu6pu_B_qpoKyce_');
  assert.equal(sorted[0].account_id, 596244581);
  assert.equal(sorted[0].exact, true);
  assert.equal(sorted[1].exact, false);
  assert.equal(Pr.pickExactPlayer(players, 'KoJlu6pu_B_qpoKyce_').account_id, 596244581);
  // Только похожий результат без точного — автоподбора нет.
  assert.equal(Pr.pickExactPlayer([players[0]], 'KoJlu6pu_B_qpoKyce_'), null);
  assert.equal(Pr.exactNickMatch('KoJlu6pu_B_qpoKyce', 'KoJlu6pu_B_qpoKyce_'), false);
});

test('ПР1: недавние хранят ID, оба варианта ника сосуществуют', () => {
  let list = Pr.recordRecent([], {
    account_id: 596244800,
    nickname: 'KoJlu6pu_B_qpoKyce',
    region: 'eu',
  });
  list = Pr.recordRecent(list, {
    account_id: 596244581,
    nickname: 'KoJlu6pu_B_qpoKyce_',
    region: 'eu',
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].account_id, 596244581);
  assert.equal(list[0].nickname, 'KoJlu6pu_B_qpoKyce_');
  // Старые строковые записи читаются, подчёркивание не теряется.
  const old = Pr.normalizeRecent(['KoJlu6pu_B_qpoKyce_', 'KoJlu6pu_B_qpoKyce']);
  assert.equal(old.length, 2);
  assert.equal(old[0].nickname, 'KoJlu6pu_B_qpoKyce_');
  assert.equal(old[0].account_id, null);
});

// 2. Залипший баннер установки после успешной установки/перезапуска.
test('ПР2: persisted installing + установленная версия сбрасываются', () => {
  const store = {
    updateAvailable: { version: '2.2.7' },
    updateStep: 'installing',
    updateStepDetail: 'Установщик запущен — приложение перезапускается…',
    lastUpdateCheckMessage: 'Установщик запущен — приложение перезапускается…',
    updateInstallFailed: true,
  };
  assert.equal(Pr.clearStaleUpdateState(store, '2.2.7', cmpVer), true);
  assert.equal(store.updateAvailable, null);
  assert.equal(store.updateStep, 'idle');
  assert.equal(store.updateStepDetail, '');
  assert.equal(store.lastUpdateCheckMessage, '');
  assert.equal(store.updateInstallFailed, false);
  // Будущая версия и idle не трогаются; transient при будущей — сброс шага.
  const s2 = {
    updateAvailable: { version: '2.2.8' },
    updateStep: 'downloading',
    updateStepDetail: '50%',
  };
  Pr.clearStaleUpdateState(s2, '2.2.7', cmpVer);
  assert.equal(s2.updateAvailable.version, '2.2.8');
  assert.equal(s2.updateStep, 'idle');
  const s3 = { updateAvailable: null, updateStep: 'idle' };
  assert.equal(Pr.clearStaleUpdateState(s3, '2.2.7', cmpVer), false);
});

// 7. Приёмник: health вместо /report, зелёный только при доказанном.
test('ПР7: health URL и вердикты приёмника', () => {
  assert.equal(
    Pr.receiverHealthUrl('https://example.workers.dev/report'),
    'https://example.workers.dev/health',
  );
  // CM33/AK20/JV12: /report только сегмент pathname (регистр,
  // .json, %-кодировка); безопасный query сохраняется дословно,
  // credentials/чувствительные параметры/fragment срезаются.
  assert.equal(
    Pr.receiverHealthUrl('https://example.test/?next=/report'),
    'https://example.test/?next=/report',
  );
  assert.equal(
    Pr.receiverHealthUrl('https://example.com/report?src=app'),
    'https://example.com/health?src=app',
  );
  assert.equal(Pr.receiverHealthUrl('https://example.com/REPORT'), 'https://example.com/health');
  assert.equal(
    Pr.receiverHealthUrl('https://example.com/api/Report.JSON/#token=synthetic'),
    'https://example.com/api/health',
  );
  assert.equal(
    Pr.receiverHealthUrl('https://user:synthetic@h.example/report?TOKEN=synthetic&src=app'),
    'https://h.example/health?src=app',
  );
  assert.equal(Pr.receiverHealthUrl('https://example.com/%72eport'), 'https://example.com/health');
  assert.equal(
    Pr.receiverHealthUrl('https://example.com/reporting'),
    'https://example.com/reporting',
  );
  assert.equal(Pr.receiverHealthUrl('javascript:alert(1)//report'), '');
  assert.equal(Pr.receiverHealthUrl(null), '');
  assert.equal(Pr.receiverVerdict(200, '{"ok":true}').status, 'ok');
  assert.equal(Pr.receiverVerdict(204, '').status, 'ok');
  assert.equal(Pr.receiverVerdict(200, '{"ok":false}').status, 'fail');
  assert.equal(Pr.receiverVerdict(404, '').status, 'fail');
  assert.equal(Pr.receiverVerdict(405, '').status, 'warn');
  assert.equal(Pr.receiverVerdict(0, '').status, 'fail');
  assert.ok(!/доходят/.test(Pr.receiverVerdict(404, '').detail));
});

// 8. Снимки 404 — честная причина с ID аккаунта.
test('ПР8: 404 снимков называет аккаунт и проверку ника/ID', () => {
  const d = Pr.snapshotFailDetail(404, 596244800);
  assert.match(d, /596244800/);
  assert.match(d, /ваш аккаунт/);
  assert.equal(Pr.snapshotFailDetail(500, 1), null);
});

// 11. recentPerf: база обязательна, неизвестный урон — честное null.
test('ПР11: recentPerf с суммой урона; без базы avgDamage null', () => {
  const hist = [
    { battles: 1, wins: 1, damage: 3000 },
    { battles: 1, wins: 0, damage: 1000 },
    { battles: 3, wins: 2, damage: 9999 },
  ];
  const r = Pr.recentPerfFromHistory(hist, 100, { winrate: 61.95, avgDamage: 1841 });
  assert.equal(r.battles, 2);
  assert.equal(r.damage, 4000);
  assert.equal(r.avgDamage, 2000);
  assert.equal(r.winrate, 50);
  const unknown = Pr.recentPerfFromHistory(
    [
      { battles: 1, wins: 1, damage: null },
      { battles: 1, wins: 1, damage: 2000 },
    ],
    100,
    null,
  );
  assert.equal(unknown.damage, null);
  assert.equal(unknown.avgDamage, null);
  // Self-check не краснеет на честном отсутствии и на полной базе.
  const okFull = SelfCheck.validateStats({ career: null, recentPerf: r });
  assert.equal(okFull.violations.length, 0, JSON.stringify(okFull.violations));
  const okNull = SelfCheck.validateStats({ career: null, recentPerf: unknown });
  assert.equal(okNull.violations.length, 0, JSON.stringify(okNull.violations));
  assert.equal(okNull.sanitized.recentPerf.avgDamage, null);
});

// 15. Диагностика не крутится в цикле обновления; история дедупится.
test('ПР15: тики обновления не спамят диагностику и историю', () => {
  const t0 = 1000000;
  assert.equal(Pr.diagShouldRun('after-refresh', t0, t0 + 6000), false);
  assert.equal(Pr.diagShouldRun('after-refresh', t0, t0 + 5 * 60 * 1000), true);
  assert.equal(Pr.diagShouldRun('manual', t0, t0 + 1000), true);
  assert.equal(Pr.diagShouldRun('launch', t0, t0 + 1000), true);
  let h = [];
  for (let i = 0; i < 20; i++) {
    h = Pr.diagHistoryPush(h, { ranAt: 't' + i, worst: 'warn', failed: [] });
  }
  assert.equal(h.length, 1);
  assert.equal(h[0].repeats, 20);
  h = Pr.diagHistoryPush(h, { ranAt: 'tx', worst: 'fail', failed: ['data'] });
  assert.equal(h.length, 2);
});

// 9. Целостность: манифест покрывает реальный состав, включая
// файлы со скриншота; legacy-остатки классифицируются отдельно.
test('ПР9: манифест покрывает libEGL/elevate/integrity.json/@oxc-parser', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr228-integrity-'));
  try {
    const files = [
      'Blitz Stats.exe',
      'libEGL.dll',
      'libGLESv2.dll',
      'resources/elevate.exe',
      'resources/integrity.json',
      'resources/app-update.yml', // DH0106D17-ZLN03 ключевой файл поставки
      'resources/app.asar.unpacked/node_modules/@oxc-parser/binding-win32-x64-msvc/package.json',
      'resources/app.asar.unpacked/node_modules/@oxc-parser/binding-win32-x64-msvc/parser.win32-x64-msvc.node',
    ];
    for (const rel of files) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, 'fixture:' + rel);
    }
    // DH0106D17-ZLN03: настоящий asar с ключевыми файлами, как поставка.
    await Integrity.writeAsar(
      path.join(dir, 'resources', 'app.asar'),
      [
        'main.js',
        'preload.js',
        'diagnostics.js',
        'integrity.js',
        'package.json',
        'renderer/index.html',
        'renderer/toast.html', // фаза 47: KEY_FILES поименно
      ].map((name) => ({
        path: name,
        size: Buffer.byteLength('fixture:' + name),
        data: Buffer.from('fixture:' + name),
      })),
    );
    const shipped = await Integrity.collectShippedFiles(dir, []);
    const manifest = Integrity.buildManifest('2.2.8', shipped);
    for (const rel of files) assert.ok(manifest.files[rel], 'нет в манифесте: ' + rel);
    const check = await Integrity.verifyInstall({
      appDir: dir,
      manifest,
      mode: 'full',
    });
    assert.deepEqual(check.extra, []);
    assert.deepEqual(check.bad, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(Pr.isKnownLegacyExtra('resources/integrity.json'), true);
  assert.equal(Pr.isKnownLegacyExtra('resources/elevate.exe'), true);
  assert.equal(Pr.isKnownLegacyExtra('libEGL.dll'), true);
  assert.equal(
    Pr.isKnownLegacyExtra('resources/app.asar/node_modules/@oxc-parser/x/package.json'),
    true,
  );
  assert.equal(Pr.isKnownLegacyExtra('resources/app.asar/main.js'), false);
});

// 7+8+12+13: диагностика целиком на инжектах.
// JH07-230: здоровая фикстура обязана передавать reportState с
// подтверждённой доставкой (ack) и полный uiSelfCheck (кнопки
// настроек + живой обработчик), как baseDeps в diagnostics.test.cjs.
// Без dep секция отчётов честно даёт «доставка не доказана» и базовый
// ok по /health понижается до warn — «не доказано» не ok (негативный
// кейс ниже); без settingsButtons/handlerAlive ui честно warn
// («кнопки внутри вкладок настроек не проверены»). Продукт при
// полном dep даёт ok, чинится фикстура.
test('ПР7/8/12/13: health, снимки 404, вкладки, ожидание игры', async () => {
  const seen = [];
  const deps = {
    now: () => new Date('2026-12-12T07:00:00Z'),
    fetchText: async (url) => {
      seen.push(url);
      if (url.endsWith('/health')) return { ok: true, status: 200, text: '{"ok":true}' };
      if (url.includes('/snapshots/')) return { ok: false, status: 404, text: '' };
      if (url.endsWith('/latest.yml')) return { ok: true, status: 200, text: 'version: 2.2.7' };
      if (url.endsWith('/latest.yml.sig')) return { ok: true, status: 200, text: 'sig' };
      return { ok: false, status: 404, text: '' };
    },
    hasApiKey: true,
    lastRefresh: { ok: true, at: '2026-12-12T06:59:00Z' },
    accountId: 596244581,
    snapshotBaseUrl: 'https://example.test/snapshots',
    reportUrl: 'https://example.test/report',
    cacheStat: () => ({ exists: true, mtimeMs: Date.now() }),
    updateBaseUrl: 'https://example.test/channel',
    licenseState: () => ({ activated: true }),
    offlineFiles: [],
    widgetState: () => ({
      enabled: false,
      alive: false,
      autoShow: true,
      autoDetect: true,
      gameRunning: false,
      gameProcessNames: ['wotblitz.exe'],
    }),
    uiSelfCheck: async () => ({
      buttons: 40,
      tabs: 6,
      disabled: [],
      missing: [],
      dead: [],
      unchecked: [],
      settingsButtons: 32,
      handlerAlive: true,
    }),
    layoutProbe: async () => ({ status: 'ok', counts: {}, issues: [] }),
    dataValidation: () => ({ ok: true, violations: [], hasData: true }),
    anomalyDetection: () => ({ ok: true, anomalies: [], points: 3 }),
    reportState: () => ({
      enabled: true,
      queued: 0,
      lastAckId: 'ack-1',
      lastAckAt: '2026-12-12T06:30:00Z',
    }),
  };
  const result = await Diagnostics.runDiagnostics(deps);
  const byId = Object.fromEntries(result.checks.map((c) => [c.id, c]));
  assert.ok(
    seen.some((u) => u.endsWith('/health')),
    'health не запрашивался: ' + seen.join(','),
  );
  assert.ok(!seen.some((u) => u.endsWith('/report')), 'GET /report запрещён');
  assert.equal(byId.internet.status, 'ok');
  assert.equal(byId.snapshots.status, 'warn');
  assert.match(byId.snapshots.detail, /596244581/);
  assert.equal(byId.ui.status, 'ok');
  assert.match(byId.ui.detail, /вкладок настроек: 6/);
  assert.match(byId.widget.detail, /wotblitz\.exe/);
  assert.match(byId.widget.detail, /при запуске игры/);
  // Негативный кейс JH07: тот же /health 200, но reportState не
  // передан — доставка не доказана, internet обязан быть warn, не ok.
  const noReportDeps = { ...deps };
  delete noReportDeps.reportState;
  const noReport = await Diagnostics.runDiagnostics(noReportDeps);
  const internetNoReport = noReport.checks.find((c) => c.id === 'internet');
  assert.equal(internetNoReport.status, 'warn');
  assert.match(internetNoReport.detail, /не доказан/);
});

// 14. Объяснение: конкретно по проблемам, честно про обновление.
test('ПР14: локальное объяснение конкретно и без generic-советов', () => {
  const pkg = SelfCheck.buildDiagnosticPackage({
    version: '2.2.7',
    platform: 'win32',
    arch: 'x64',
    checks: [
      {
        id: 'integrity',
        title: 'Целостность файлов',
        status: 'warn',
        detail: 'Лишние файлы: libEGL.dll',
      },
      {
        id: 'layout',
        title: 'Раскладка интерфейса',
        status: 'warn',
        detail: 'низкий контраст btnDiagDot 3.9:1',
      },
      { id: 'snapshots', title: 'Снимки статистики', status: 'warn', detail: 'HTTP 404' },
    ],
  });
  const ex = SelfCheck.localExplanation(pkg);
  const joined = ex.steps.join(' ');
  assert.match(joined, /обновлением приложения/);
  assert.ok(!/проверьте интернет/i.test(joined), joined);
  assert.ok(!/перезапустите приложение/i.test(joined), joined);
  assert.match(joined, /аккаунт/);
  const prompt = SelfCheck.explainPrompt(pkg)
    .map((m) => m.content)
    .join(' ');
  assert.match(prompt, /обновлением приложения/);
  assert.match(prompt, /не советуй проверять интернет/i);
});

// 18. Постоянная проверка ключа: revoked/bound снимают PRO сразу,
// офлайн-grace только без сети, сеть вернулась — проверка решает.
test('ПР18: revoked и bound_to_other_pc снимают PRO немедленно', () => {
  const lic = { key: 'X', status: 'active', revokedCheck: 'ok' };
  const r1 = Pr.applyLicenseValidation(lic, Pr.licenseOutcomeFromChecks(true, null), 1000);
  assert.equal(r1.pro, false);
  assert.equal(r1.license.status, 'revoked');
  assert.match(r1.message, /Сохранённый ключ отозван/); // ПК-230: + ввод текущего ключа
  assert.match(r1.message, /текущий ключ/);
  assert.equal(Pr.isLicenseRevoked(r1.license), true);
  const r2 = Pr.applyLicenseValidation(
    lic,
    Pr.licenseOutcomeFromChecks(false, { pro: false, reason: 'bound_to_other_pc' }),
    2000,
  );
  assert.equal(r2.pro, false);
  assert.match(r2.message, /другому ПК/);
});

test('ПР18: офлайн — grace сохраняется, сеть вернулась и revoked — PRO снят', () => {
  const lic = { key: 'X', status: 'active', revokedCheck: 'ok', lastOnlineCheckAt: 't0' };
  const off = Pr.applyLicenseValidation(
    lic,
    Pr.licenseOutcomeFromChecks(null, { pro: null, reason: 'server_unreachable' }),
    3000,
  );
  assert.equal(off.pro, true);
  assert.equal(off.license.status, 'active');
  assert.equal(off.license.revokedCheck, 'unavailable');
  const back = Pr.applyLicenseValidation(
    off.license,
    Pr.licenseOutcomeFromChecks(null, { pro: false, reason: 'revoked' }),
    4000,
  );
  assert.equal(back.pro, false);
  assert.equal(back.license.status, 'revoked');
  const ok = Pr.applyLicenseValidation(
    lic,
    Pr.licenseOutcomeFromChecks(false, { pro: true }),
    5000,
  );
  assert.equal(ok.pro, true);
  assert.equal(ok.license.revokedCheck, 'ok');
  assert.ok(ok.license.lastOnlineCheckAt);
});

// 3. Меню-бара нет вообще: null-меню, шаблона меню не существует.
test('ПР3: меню-бар убран в коде (null, без buildFromTemplate)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(main, /Menu\.setApplicationMenu\(null\)/);
  assert.match(main, /win\.setMenu\(null\)/);
  assert.ok(!/setApplicationMenu\((?!null)/.test(main), 'application menu не null');
  assert.equal(
    (main.match(/Menu\.buildFromTemplate/g) || []).length,
    1,
    'buildFromTemplate только для трея',
  );
  assert.ok(!/buildAppMenu\(\)/.test(main.replace(/\/\/.*$/gm, '')), 'вызов buildAppMenu остался');
});

// 17. Темы: у каждой свой фон из офлайн-набора, ассеты на месте.
test('ПР17: 6 тем — 6 фонов, файлы существуют', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const themes = {
    premium: 'emblem_4k.jpg',
    military: 'steppe_4k.jpg',
    neon: 'night_city_ruins_4k.jpg',
    light: 'city_day_4k.jpg',
    emerald: 'forest_fog_4k.jpg',
    ice: 'snow_mountains_4k.jpg',
  };
  for (const [theme, img] of Object.entries(themes)) {
    assert.ok(html.includes(`data-ui-theme="${theme}"`) && html.includes(img), theme);
    assert.ok(
      fs.existsSync(path.join(__dirname, '..', 'assets', 'offline', 'backgrounds', img)),
      img,
    );
  }
});

// 19/20. Крестик и трей: свежий store и существующий профиль.
test('ПР19: X при «Выход» завершает, «В трей» только по выбору', () => {
  assert.equal(Pr.closeAction('exit', false), 'quit');
  assert.equal(Pr.closeAction(undefined, false), 'quit'); // свежий store/нет настройки
  assert.equal(Pr.closeAction('tray', false), 'hide');
  assert.equal(Pr.closeAction('ask', false), 'ask');
  assert.equal(Pr.closeAction('exit', true), 'allow');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(main, /act === 'quit'[^}]*app\.quit\(\)/s);
});

test('ПР20: левый клик трея — toggle, меню только по правой кнопке', () => {
  assert.equal(Pr.trayClickAction({ widgetMode: false, mainVisible: false }), 'show-main');
  // П23BS-GD09: видимое окно с неизвестным фокусом призывается, прячется только активное.
  assert.equal(Pr.trayClickAction({ widgetMode: false, mainVisible: true }), 'show-main');
  assert.equal(
    Pr.trayClickAction({ widgetMode: false, mainVisible: true, mainFocused: true }),
    'hide-main',
  );
  assert.equal(Pr.trayClickAction({ widgetMode: true, mainVisible: false }), 'show-main');
  assert.equal(
    Pr.trayClickAction({ widgetMode: false, mainVisible: true, mainMinimized: true }),
    'show-main',
  ); // свёрнуто в панель задач
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(!/tray\.setContextMenu/.test(main), 'setContextMenu съедает левый клик на Windows');
  assert.match(main, /tray\.on\('right-click'[\s\S]{0,120}popUpContextMenu/);
  assert.match(main, /tray\.on\('double-click', \(\) => \{[\s\S]{0,120}showMain\(\)/);
  assert.match(
    main,
    /isMinimized\(\)\) mainWin\.restore\(\); mainWin\.show\(\); mainWin\.focus\(\)/,
  );
  assert.match(
    main,
    /mainWin\.on\('minimize'[\s\S]{0,120}minimizeToTray === true/,
    'минимизация прячет в трей только по opt-in настройке',
  );
});
