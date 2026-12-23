'use strict';
/* Фаза 57 фронт R: smoke #66 (run 50402779797), Electron E2E обе ноги
 * windows-2022/2025: 1 failed (виджет :462), 1 skipped, 7 passed.
 * Лог поименно: expect(received).toBe(expected), Expected: 1,
 * Received: 2, полл winStates().filter(visible).length 15 с держал 2.
 * Лишнее «видимое» — главное окно в document.visibilityState:
 * setWidgetMode делает mainWin.hide(), плашка видима честно, а
 * visibilityState скрытого главного под CDP focus emulation
 * Playwright остаётся 'visible'; выключение эмуляции фронтом Q в
 * packaged E2E не удержалось. Локально (Linux, xvfb, сырой CDP):
 * после клика widgetMode=true, main visibilityState='visible' при
 * включённой эмуляции и 'hidden' после её выключения на той же
 * сессии — продукт окно прячет, врёт признак.
 * Ремонт классом: видимость окон — правда main-процесса в getState
 * (mainWindowVisible/widgetWindowVisible = BrowserWindow.isVisible),
 * спек и buyer-audit ассертят её поименно; visibilityState как
 * признак убран из спека, в buyer-audit остался только fallback. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const REPO = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const main = read('main.js');
const buyerAudit = read(path.join('tools', 'buyer-audit-exe230.cjs'));

test('Ф57-R1: getState отдаёт видимость окон из main-процесса', () => {
  assert.ok(
    main.includes(
      'mainWindowVisible: !!(mainWin && !mainWin.isDestroyed() && mainWin.isVisible())',
    ),
    'главное окно — BrowserWindow.isVisible с guard destroyed',
  );
  assert.ok(
    main.includes(
      'widgetWindowVisible: !!(widgetWin && !widgetWin.isDestroyed() && widgetWin.isVisible())',
    ),
    'плашка — BrowserWindow.isVisible с guard destroyed',
  );
  const at = main.indexOf('mainWindowVisible:');
  const widgetModeAt = main.lastIndexOf('widgetMode,', at);
  assert.ok(widgetModeAt >= 0 && at - widgetModeAt < 800, 'поля рядом с widgetMode в getState');
});

test('Ф57-R2: setWidgetMode по-прежнему прячет главное и показывает плашку', () => {
  const a = main.indexOf('function setWidgetMode(on, optsIn)');
  assert.ok(a >= 0);
  const fn = main.slice(a, main.indexOf('\n// widget-v2 p.16', a));
  assert.ok(fn.includes('if (mainWin && !mainWin.isDestroyed()) mainWin.hide();'));
  assert.ok(fn.includes('widgetWin.showInactive()') || fn.includes('createWidgetWindow()'));
  assert.ok(fn.includes('widgetWin.hide()'), 'выход из виджета прячет плашку');
  assert.ok(fn.includes('mainWin.show()'), 'выход из виджета возвращает главное окно');
});

test('Ф57-R3 seeded: поименный ассерт ловит лишнее видимое главное окно', () => {
  const open = { widgetMode: true, mainWindowVisible: false, widgetWindowVisible: true };
  const back = { widgetMode: false, mainWindowVisible: true, widgetWindowVisible: false };
  // Сценарий smoke #66, если бы главное реально не спряталось:
  assert.throws(
    () =>
      assert.deepEqual(
        { widgetMode: true, mainWindowVisible: true, widgetWindowVisible: true },
        open,
      ),
    'главное не спряталось — ассерт обязан падать',
  );
  assert.throws(
    () =>
      assert.deepEqual(
        { widgetMode: true, mainWindowVisible: false, widgetWindowVisible: false },
        open,
      ),
    'плашка не показалась — ассерт обязан падать',
  );
  assert.throws(
    () =>
      assert.deepEqual(
        { widgetMode: false, mainWindowVisible: false, widgetWindowVisible: false },
        back,
      ),
    'двойной клик не вернул главное — ассерт обязан падать',
  );
  assert.deepEqual(open, {
    widgetMode: true,
    mainWindowVisible: false,
    widgetWindowVisible: true,
  });
  assert.deepEqual(back, {
    widgetMode: false,
    mainWindowVisible: true,
    widgetWindowVisible: false,
  });
});

test('Ф57-R4: buyer-audit берёт видимость из main, hidden — только fallback', () => {
  assert.ok(buyerAudit.includes('mainWindowVisible'), 'mainHidden из main-процесса');
  assert.ok(buyerAudit.includes('widgetWindowVisible'), 'widgetHidden из main-процесса');
  assert.ok(
    buyerAudit.includes('vis?.mainWindowVisible === true'),
    'restore ждёт mainWindowVisible=true',
  );
});

// Спек живёт только в зеркале; в desktop-дереве честно пропускается.
const specPath = path.join(REPO, 'tools', 'win-smoke-test', 'electron-smoke.spec.js');
const hasSpec = fs.existsSync(specPath);

test('Ф57-R5: спек без visibilityState-признака, ассерт поименный', {
  skip: !hasSpec && 'нет smoke-спека рядом — проверка только локально',
}, () => {
  const spec = fs.readFileSync(specPath, 'utf8');
  assert.ok(
    !spec.includes('document.visibilityState ==='),
    'visibilityState как признак видимости убран из спека',
  );
  assert.ok(!spec.includes('setFocusEmulationEnabled'), 'focus emulation больше не дёргаем');
  assert.ok(
    spec.includes(
      'toEqual({ widgetMode: true, mainWindowVisible: false, widgetWindowVisible: true })',
    ),
    'открытие: плашка видима, главное скрыто',
  );
  assert.ok(
    spec.includes(
      'toEqual({ widgetMode: false, mainWindowVisible: true, widgetWindowVisible: false })',
    ),
    'двойной клик: главное вернулось, плашка скрыта',
  );
  assert.ok(spec.includes("widget.locator('.w-item').first().dblclick()"), 'двойной клик на месте');
  assert.ok(spec.includes("widget.locator('body.widget')"), 'плашка проверяется по DOM тоже');
});
