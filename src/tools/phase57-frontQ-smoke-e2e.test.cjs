'use strict';
/* Фаза 57 фронт Q: smoke #65 (run 50394255438), шаг Electron E2E —
 * 4 падения на обеих ногах windows-2022/2025 + шаг Upload results.
 * Корни поименно (все — тест/workflow устарели против продукта 2.3.0,
 * продукт ради теста не ослаблялся):
 * 1) без ключа ждался #btnWidget, а на экране входа кнопка виджета —
 *    #btnWidgetWelcome (DEL-H1-230), #btnWidget только в шапке полного
 *    окна;
 * 2) '#stOverlay h2' резолвился в 2 элемента: заголовок «⚙ Настройки»
 *    и секция h2.lab «Точность статистики» (diag-license230);
 * 3) виджет: visible=2 при ожидании 1 — Playwright через CDP включает
 *    focus emulation, и document.visibilityState скрытого главного
 *    окна остаётся 'visible', хотя setWidgetMode делает mainWin.hide();
 *    спек выключает эмуляцию на главной странице и по-прежнему требует
 *    ровно одно видимое окно;
 * 4) fake-key: refreshStats сначала проверяет лицензию/триал
 *    (ПJ-ТРИАЛ230) и без активного триала отказывает до сети, не
 *    записывая lastApiError, — поллинг по нему ждал впустую; неверный
 *    ключ проверяется поиском по нику (searchPlayersOnce без
 *    лицензионного гейта, настоящий запрос к WG, reason bad-key).
 *    Тот же класс был в offline-тесте — исправлен так же;
 * 5) Upload results: glob C:/Users/* заходил в Default User и падал
 *    EPERM scandir; скриншоты виджета копируются из $env:TEMP в
 *    workspace, upload грузит только относительные пути. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const REPO = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const main = read('main.js');
const renderer = read(path.join('renderer', 'index.html'));
const diagLicense = read(path.join('renderer', 'diag-license230.js'));

function sliceFn(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  assert.ok(a >= 0, 'не найден маркер: ' + startMarker);
  // Конец может быть RegExp: заголовки секций main.js уплотняются
  // (число дефисов в комментарии меняется), точная строка хрупка.
  let b = -1;
  if (endMarker instanceof RegExp) {
    const m = endMarker.exec(src.slice(a));
    if (m) b = a + m.index;
  } else {
    b = src.indexOf(endMarker, a);
  }
  assert.ok(b > a, 'не найден конец после: ' + startMarker);
  return src.slice(a, b);
}

test('Ф57-Q1: кнопка виджета на входе — btnWidgetWelcome, в шапке — btnWidget', () => {
  assert.ok(renderer.includes('id="btnWidgetWelcome"'), 'welcome-кнопка виджета на месте');
  assert.ok(renderer.includes('id="btnWidget"'), 'кнопка виджета полного окна на месте');
  assert.ok(
    renderer.includes("document.getElementById('btnWidgetWelcome')"),
    'welcome-кнопка привязана к setWidgetMode',
  );
});

test('Ф57-Q2: в настройках два h2 — заголовок и секция h2.lab', () => {
  assert.ok(diagLicense.includes('<h2 class="lab">Точность статистики</h2>'));
  assert.ok(
    renderer.includes('id="stOverlay"') ||
      renderer.includes("id='stOverlay'") ||
      renderer.includes('stOverlay'),
  );
});

test('Ф57-Q3: setWidgetMode прячет главное окно (mainWin.hide)', () => {
  const fn = sliceFn(main, 'function setWidgetMode(on, optsIn)', '\n// widget-v2 p.16');
  assert.ok(fn.includes('mainWin.hide()'), 'главное окно скрывается при открытии плашки');
  assert.ok(fn.includes('widgetMode = !!on'), 'флаг режима выставляется');
});

test('Ф57-Q4: refreshStats — лицензионный гейт раньше ключа и сети', () => {
  // Уплотнение комментариев ужало заголовок секции Tracking с десяти
  // дефисов до шести; main.js ровно на byteCap (cap = факт), маркер в
  // прод не возвращаем — конец ищем по заголовку с любым числом дефисов.
  const fn = sliceFn(main, 'async function refreshStats(force)', /\n\/\/ -+ Tracking\b/);
  const licAt = fn.indexOf('trialProAllowed');
  const keyAt = fn.indexOf('requireApiKey()');
  assert.ok(licAt >= 0 && keyAt > licAt, 'гейт триала обязан стоять до requireApiKey');
  assert.ok(fn.includes("reason: 'trial-expired'"), 'честный отказ без триала назван');
});

test('Ф57-Q4: searchPlayersOnce — без лицензионного гейта, ключ проверяется', () => {
  const fn = sliceFn(main, 'async function searchPlayersOnce(', '\nasync function searchPlayers(');
  assert.ok(!fn.includes('trialProAllowed'), 'поиск не закрыт триалом');
  assert.ok(!fn.includes('licenseState()'), 'поиск не закрыт лицензией');
  assert.ok(fn.includes('requireApiKey()'), 'ключ WG для поиска обязателен');
});

test('Ф57-Q4 seeded: WG 407/application_id классифицируется как bad-key', () => {
  const core = require('../main-core230.js');
  const kind = core.classifyApiError(null, {
    error: { code: 407, field: 'application_id', message: 'INVALID_APPLICATION_ID' },
  });
  assert.equal(kind, 'bad-key');
});

// Спек и workflow живут только в зеркале (корень репозитория канала);
// в desktop-дереве их нет — там эти проверки честно пропускаются.
const specPath = path.join(REPO, 'tools', 'win-smoke-test', 'electron-smoke.spec.js');
const wfPath = path.join(REPO, '.github', 'workflows', 'windows-smoke-test.yml');
const hasSpec = fs.existsSync(specPath);
const hasWf = fs.existsSync(wfPath);

test('Ф57-Q: спек использует актуальные локаторы и пути', {
  skip: !hasSpec && 'нет smoke-спека рядом — проверка только локально',
}, () => {
  const spec = fs.readFileSync(specPath, 'utf8');
  assert.ok(spec.includes("locator('#btnWidgetWelcome')"), 'без ключа — welcome-кнопка');
  assert.ok(spec.includes("locator('#stOverlay h2:not(.lab)')"), 'заголовок настроек без .lab');
  assert.ok(!spec.includes("locator('#stOverlay h2')"), 'голый h2-селектор убран');
  // Фронт R заменил выключение focus emulation (не удержалось в
  // smoke #66) на main-процессный признак видимости поименно.
  assert.ok(
    !spec.includes('setFocusEmulationEnabled'),
    'выключение focus emulation как признак убрано (фронт R)',
  );
  assert.ok(
    spec.includes(
      'toEqual({ widgetMode: true, mainWindowVisible: false, widgetWindowVisible: true })',
    ),
    'плашка видима, главное скрыто — поименно, не ослаблено',
  );
  assert.ok(spec.includes("res.reason).toBe('bad-key')"), 'fake-key ассертит bad-key');
  assert.ok(
    (spec.match(/searchPlayers\('KoJlu6pu_B_qpoKyce_', 'eu'\)/g) || []).length >= 2,
    'fake-key и offline идут поиском по нику',
  );
  assert.ok(!spec.includes('s.lastApiError'), 'поллинг по lastApiError убран из обоих тестов');
});

test('Ф57-Q5: upload без wildcard по C:/Users, скриншоты через TEMP', {
  skip: !hasWf && 'нет workflow рядом — проверка только локально',
}, () => {
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(!wf.includes('C:/Users/*/'), 'wildcard по профилям пользователей убран');
  assert.ok(
    wf.includes('Join-Path $env:TEMP "widget-empty"'),
    'копирование из TEMP своего пользователя',
  );
  assert.ok(
    wf.includes('win-smoke-results\\widget-empty'),
    'скриншоты попадают в артефакт через workspace',
  );
  assert.ok(wf.includes('if-no-files-found: warn'), 'отсутствие файлов — warning, не fail');
});
