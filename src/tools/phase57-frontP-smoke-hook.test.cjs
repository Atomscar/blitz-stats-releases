'use strict';
/* Фаза 57 фронт P: smoke установленного exe падал на шаге Widget
 * empty-state — testOverride в packaged возвращал undefined для всех
 * BLITZ_TEST_*, а env к тому же вычищался при старте, поэтому хук
 * BLITZ_TEST_WIDGET_EMPTY в packaged не срабатывал никогда.
 * Ремонт: захват точного '1' константой до вычистки (как BLITZ_E2E) +
 * allowlist поименно только этого имени в testOverride; остальные
 * адреса/ключи/mock в packaged по-прежнему undefined. Фейковый сид
 * в packaged — только на свежем store (аккаунт/ключ не затираются),
 * скриншоты — в os.tmpdir (на Windows '/tmp' — корень текущего
 * диска раннера D:\tmp, а не C:\tmp из upload-артефакта). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const mainPath = ['src/main.js', 'src-build/main.js']
  .map((rel) => path.join(ROOT, rel))
  .find((p) => fs.existsSync(p));
const main = fs.readFileSync(mainPath, 'utf8');

// Seeded-вычисление дословных выражений из main.js: захват константы
// и testOverride с подменёнными app/process.env.
function makeTestOverride(env, isPackaged) {
  const cap = main.match(
    /const WIDGET_EMPTY_HOOK = (process\.env\.BLITZ_TEST_WIDGET_EMPTY === '1' \? '1' : undefined);/,
  );
  assert.ok(cap, 'захват WIDGET_EMPTY_HOOK точным 1 обязан существовать');
  const fn = main.split('\n').find((l) => l.startsWith('function testOverride('));
  assert.ok(fn, 'testOverride найден в main.js');
  return new Function(
    'app',
    'process',
    'const WIDGET_EMPTY_HOOK = ' + cap[1] + ';\n' + fn + '\nreturn testOverride;',
  )({ isPackaged }, { env }); // nosemgrep: blitz-no-eval blitz-new-function -- тест: извлечение функций из исходника main.js
}

test('Ф57-P: packaged + BLITZ_TEST_WIDGET_EMPTY=1 — хук разрешён', () => {
  const t = makeTestOverride({ BLITZ_TEST_WIDGET_EMPTY: '1' }, true);
  assert.equal(t('BLITZ_TEST_WIDGET_EMPTY'), '1');
});

test('Ф57-P: packaged + любой другой BLITZ_TEST_* — undefined', () => {
  const env = {
    BLITZ_TEST_WIDGET_EMPTY: '1',
    BLITZ_TEST_WG_BASE: 'http://127.0.0.1:9999',
    BLITZ_TEST_FEED_URL: 'http://127.0.0.1/feed',
    BLITZ_TEST_AI_GATEWAY_URL: 'http://127.0.0.1/ai',
    BLITZ_TEST_INTEGRITY_PUBKEY: 'C:\\fake.pem',
    BLITZ_SHOTS: '1',
  };
  const t = makeTestOverride(env, true);
  for (const name of Object.keys(env)) {
    if (name === 'BLITZ_TEST_WIDGET_EMPTY') continue;
    assert.equal(t(name), undefined, name + ' в packaged обязан быть undefined');
  }
});

test('Ф57-P: packaged + WIDGET_EMPTY не точное 1 — undefined', () => {
  for (const v of ['0', '', 'true', ' 1', 'yes']) {
    const t = makeTestOverride({ BLITZ_TEST_WIDGET_EMPTY: v }, true);
    assert.equal(t('BLITZ_TEST_WIDGET_EMPTY'), undefined, JSON.stringify(v));
  }
  const t = makeTestOverride({}, true);
  assert.equal(t('BLITZ_TEST_WIDGET_EMPTY'), undefined);
});

test('Ф57-P: unpackaged — как раньше, значение из env', () => {
  const env = { BLITZ_TEST_WIDGET_EMPTY: 'yes', BLITZ_TEST_WG_BASE: 'http://x/' };
  const t = makeTestOverride(env, false);
  assert.equal(t('BLITZ_TEST_WIDGET_EMPTY'), 'yes');
  assert.equal(t('BLITZ_TEST_WG_BASE'), 'http://x/');
  assert.equal(t('BLITZ_TEST_ABSENT'), undefined);
});

test('Ф57-P: захват до вычистки BLITZ_*, вычистка не ослаблена', () => {
  assert.ok(
    main.indexOf('const WIDGET_EMPTY_HOOK') < main.indexOf("k.startsWith('BLITZ_')"),
    'захват раньше первой вычистки env',
  );
  const strips =
    main.match(
      /k\.startsWith\('BLITZ_'\) && \(BLITZ_E2E_MODE \|\| k !== 'BLITZ_ENABLE_SANDBOX'\)/g,
    ) || [];
  assert.equal(strips.length, 2, 'обе вычистки BLITZ_* на месте, исключений не добавлено');
});

test('Ф57-P: фейковый сид в packaged только на свежем store, outDir — tmpdir', () => {
  assert.ok(
    main.includes(
      "if (testOverride('BLITZ_TEST_WIDGET_EMPTY') && (!app.isPackaged || (!store.account && !store.settings.apiKey)))",
    ),
    'guard свежего store: аккаунт/ключ покупателя фейковым сидом не затираются',
  );
  assert.ok(
    main.includes("const outDir = path.join(os.tmpdir(), 'widget-empty');"),
    'скриншоты в os.tmpdir, а не в корень текущего диска Windows',
  );
  assert.ok(!main.includes("'/tmp/widget-empty'"), 'старого /tmp пути не осталось');
});

test('Ф57-P: smoke-драйвер и артефакт согласованы с хуком (зеркало)', () => {
  const driver = path.join(ROOT, 'tools/win-smoke-test/test-widget.js');
  const workflow = path.join(ROOT, '.github/workflows/windows-smoke-test.yml');
  if (!fs.existsSync(driver) || !fs.existsSync(workflow)) return; // desktop: workflow нет
  const d = fs.readFileSync(driver, 'utf8');
  assert.ok(d.includes("BLITZ_TEST_WIDGET_EMPTY: '1'"), 'драйвер ставит точное 1');
  const w = fs.readFileSync(workflow, 'utf8');
  // Фаза 57 фронт Q: wildcard по профилям ронял upload (EPERM на
  // Default User, smoke #65) — скриншоты копируются из $env:TEMP
  // своего пользователя в workspace и грузятся относительным путём.
  assert.ok(
    w.includes('Join-Path $env:TEMP "widget-empty"') &&
      w.includes('win-smoke-results\\widget-empty'),
    'скриншоты виджета: %TEMP%\\widget-empty -> workspace -> артефакт',
  );
  assert.ok(!w.includes('C:/Users/*/'), 'wildcard по профилям в upload нет');
  assert.ok(!w.includes('C:/tmp/widget-empty/'), 'старого C:/tmp пути в артефакте нет');
});
