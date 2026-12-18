// e2e-main230.test.cjs — фаза 45 фронт B (buyer #32): BLITZ_E2E=1 в main.
// Упакованный exe не давал окно за 60 с на Windows CI: флаг аудита
// (playwright.electron230.config.cjs env BLITZ_E2E=1) в main не
// обрабатывался и в packaged вычищался вместе со всеми BLITZ_*.
// Тест: seeded-вычисление предикатов, извлечённых из main.js дословно
// (точное '1', вычистка env), + статический контракт гейтов класса и
// неизменности покупательского пути без флага. Сам exe здесь не
// запускается — это buyer-audit на Windows CI.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

function evalWithEnv(expr, env) {
  // Предикат из main.js дословно, process.env подменён seeded-объектом.
  return Function('env', 'return (' + expr.replaceAll('process.env', 'env') + ');')(env);
}

test('Ф45-B seeded: BLITZ_E2E включается только точным значением 1', () => {
  const m = main.match(/const BLITZ_E2E_MODE = (process\.env\.BLITZ_E2E === '1');/);
  assert.ok(m, 'захват BLITZ_E2E_MODE до вычистки BLITZ_* обязан существовать');
  const cases = [
    [{ BLITZ_E2E: '1' }, true],
    [{ BLITZ_E2E: '0' }, false],
    [{ BLITZ_E2E: '' }, false],
    [{ BLITZ_E2E: 'true' }, false],
    [{ BLITZ_E2E: ' 1' }, false],
    [{}, false],
  ];
  for (const [env, want] of cases) assert.equal(evalWithEnv(m[1], env), want, JSON.stringify(env));
  // Захват — раньше первой вычистки BLITZ_* и раньше compile-cache.
  assert.ok(
    main.indexOf('const BLITZ_E2E_MODE') < main.indexOf('Startup230.enableNodeCompileCache'),
  );
});

test('Ф45-B seeded: в packaged вычищаются все BLITZ_*, sandbox сохраняется только без e2e', () => {
  const strips =
    main.match(
      /k\.startsWith\('BLITZ_'\) && \(BLITZ_E2E_MODE \|\| k !== 'BLITZ_ENABLE_SANDBOX'\)/g,
    ) || [];
  assert.equal(
    strips.length,
    2,
    'обе вычистки (до compile-cache и после require electron) с e2e-условием',
  );
  const stripIf = (e2e, k) => k.startsWith('BLITZ_') && (e2e || k !== 'BLITZ_ENABLE_SANDBOX');
  // e2e: вычищается всё, включая сам флаг и sandbox; testOverride в packaged
  // открывает поименно только BLITZ_TEST_WIDGET_EMPTY (Ф57-P, точное '1').
  for (const k of [
    'BLITZ_E2E',
    'BLITZ_ENABLE_SANDBOX',
    'BLITZ_TEST_WG_BASE',
    'BLITZ_TEST_FEED_URL',
  ]) {
    assert.equal(stripIf(true, k), true, k);
  }
  // Покупатель: прежнее поведение — sandbox-флаг сохраняется, остальное нет.
  assert.equal(stripIf(false, 'BLITZ_ENABLE_SANDBOX'), false);
  assert.equal(stripIf(false, 'BLITZ_TEST_WG_BASE'), true);
  assert.equal(stripIf(false, 'PATH'), false);
  // Адреса/ключи по-прежнему только вне packaged; allowlist — один хук виджета.
  assert.ok(
    main.includes(
      "function testOverride(name) { return app.isPackaged ? (name === 'BLITZ_TEST_WIDGET_EMPTY' ? WIDGET_EMPTY_HOOK : undefined) : process.env[name]; }",
    ),
  );
});

test('Ф45-B: гейты класса — updater/сеть/трей/диалоги выкл, окно гарантировано', () => {
  const gates = [
    // single-instance: зомби-держатель лока не съедает окно e2e
    'const gotSingleInstanceLock = BLITZ_E2E_MODE ? true : app.requestSingleInstanceLock(',
    // --hidden не прячет окно; виджет на старте не подменяет главное
    'let startHiddenPending = BLITZ_E2E_MODE ? false : startHidden;',
    'if (!BLITZ_E2E_MODE && pendingWidgetOnReady && !quitting)',
    // протокол/reg.exe и jump list на старте пропускаются
    'const protoPortable = BLITZ_E2E_MODE ? true : isPortableExe();',
    "if (!BLITZ_E2E_MODE && process.platform === 'win32' && app.setJumpList",
    // GPU программный сразу; enableSandbox в e2e не включается
    'if (BLITZ_E2E_MODE || boot.disableHw || consumed.disable) {',
    "if (!BLITZ_E2E_MODE && process.env.BLITZ_ENABLE_SANDBOX === '1'",
    // updater классом: старт/интервал/wake/retry идут в checkForUpdates
    "if (BLITZ_E2E_MODE) { updateCheckState = { state: 'disabled'",
    "return { ok: false, reason: 'e2e'",
    // фоновая сеть старта
    'async function refreshFeatureFlags() {\n  if (BLITZ_E2E_MODE) return false;',
    'function trackAnalytics(event, props) {\n  if (BLITZ_E2E_MODE) return;',
    'function startDiagnostics() {\n  if (BLITZ_E2E_MODE) return;',
    'function startIntegrityChecks() {\n  if (BLITZ_E2E_MODE) return;',
    'if (BLITZ_E2E_MODE || licenseValidateTimer || quitting) return;',
    'function maybeLoadAverages() { if (BLITZ_E2E_MODE) return;',
    'async function restartDiscordPresence() {\n  if (BLITZ_E2E_MODE) return;',
    'deferAfterShow(() => { if (!BLITZ_E2E_MODE && hwidLicense.isTrialServerConfigured(TrialClient))',
    // трей/автозапуск/иконка/вотчер игры
    'function createTray() {\n  if (BLITZ_E2E_MODE || quitting) return;',
    'function reconcileAutostart() {\n  if (BLITZ_E2E_MODE) return;',
    'function maybeRefreshTaskbarIconOnVersionChange() {\n  if (BLITZ_E2E_MODE) return;',
    'if (BLITZ_E2E_MODE || gameWatcher) return;',
    // диалоги подавлены тем же гейтом, что тестовые
    'return BLITZ_E2E_MODE || (!app.isPackaged &&',
    // окно видимо сразу + страховка показа + повтор создания
    'show: BLITZ_E2E_MODE, autoHideMenuBar: true,',
    'const e2eShowTimer = setTimeout(',
    'if (BLITZ_E2E_MODE) setTimeout(() => { if (!quitting && (!mainWin || mainWin.isDestroyed())) { createMainWindow();',
    'if (BLITZ_E2E_MODE) return; // Ф45-B: модальный диалог ошибки загрузки',
  ];
  for (const g of gates) assert.ok(main.includes(g), 'нет гейта: ' + g.slice(0, 90));
});

test('Ф45-B: без флага покупательский путь не изменён', () => {
  // Лок, ready-to-show показ, sandbox per-window и updater на месте.
  assert.ok(main.includes("app.on('second-instance'"));
  assert.ok(main.includes("mainWin.once('ready-to-show'"));
  assert.ok(main.includes('sandbox: true, spellcheck: false'));
  assert.ok(main.includes('checkForUpdates(false);'));
  assert.ok(main.includes('try { createTray(); }'));
  // Новых require в main не добавлено этим ремонтом (pack-completeness).
  assert.ok(!main.includes("require('./e2e"), 'новый модуль не должен появляться без build.files');
});
