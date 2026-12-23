'use strict';
/* Тихий отказ пункта меню виджета (P2 контроля качества 23 Dec 2026
 * 02:05 CET): «Перенести на следующий дисплей» показан всегда,
 * обработчик закрывал меню и результат не проверял — при одном
 * мониторе меню закрывалось и ничего не происходило без единого
 * слова. «Сбросить сессию…» при отказе писал причину в updateMsg
 * главного окна, которого в отрисовке виджета нет, — причина
 * невидима. Тот же класс рядом: «Настройки виджета» и шестерёнка
 * глотали отказ открытия. Ремонт: обработчики в
 * renderer/widget-menu232.js, отказ называется прямо в пункте меню
 * (как копирование статистики) и объявляется диктору, при закрытом
 * меню — видимый тост; при одном мониторе подпись пункта честно
 * называет один монитор до нажатия. Проба сканирует все пункты
 * меню виджета: обработчик без проверки результата и без объявления
 * отказа краснеет поименно. Живой Windows — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const MIRROR = path.join(SRC, '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo', 'src');

function checkHtml(html, label) {
  // Модуль обработчиков подключён поименно.
  assert.ok(
    html.includes('<script src="widget-menu232.js"></script>'),
    label + ': модуль обработчиков меню виджета не подключён',
  );
  // Каждый пункт меню делегирует обработчику с объявлением отказа.
  for (const [id, fn] of [
    ['wMenuSettings', 'settings'],
    ['wMenuNextDisplay', 'nextDisplay'],
    ['wMenuReset', 'reset'],
  ]) {
    const at = html.indexOf("getElementById('" + id + "')");
    assert.ok(at >= 0, label + ': пункт ' + id + ' не найден');
    const handler = html.slice(at, at + 320);
    assert.ok(
      handler.includes('WMenu232.' + fn),
      label + ': пункт ' + id + ' не делегирует обработчику с объявлением отказа',
    );
  }
  // Тихих форм класса не осталось поименно.
  assert.ok(
    !html.includes('closeWidgetMenu(); await window.blitz.moveWidgetNextDisplay();'),
    label + ': перенос на дисплей снова закрывает меню без проверки результата',
  );
  assert.ok(
    !/wMenuReset[\s\S]{0,400}updateMsg='Не удалось сбросить сессию/.test(html),
    label + ': отказ сброса сессии снова пишется в невидимое в виджете сообщение',
  );
  assert.ok(
    !html.includes('openWidgetSettings().catch((e)=>noteSwallowedError(e))'),
    label + ': отказ открытия настроек виджета снова глотается молча',
  );
  // Подпись при одном мониторе честна до нажатия.
  assert.ok(
    html.includes('widgetDisplayCount === 1'),
    label + ': подпись пункта переноса не знает про один монитор',
  );
  assert.ok(
    html.includes('Перенести на следующий дисплей (один монитор)'),
    label + ': подпись одного монитора поименно отсутствует',
  );
  // Соседние честные пункты не сломаны: вид объявляет, копия — в пункте.
  assert.ok(
    html.includes("announceLive('Этот вид выключен в настройках виджета"),
    label + ': отказ смены вида перестал объявляться',
  );
  assert.ok(
    html.includes("'Не удалось скопировать'"),
    label + ': отказ копирования перестал называться в пункте',
  );
}

function checkMain(main, label) {
  assert.ok(
    main.includes('widgetDisplayCount:'),
    label + ': число дисплеев не отдаётся виджету поименно',
  );
  // Трей тот же класс: пункт выключен с причиной в подписи.
  assert.ok(
    main.includes("'tray.nextDisplaySingle'"),
    label + ': пункт трея при одном мониторе без честной подписи',
  );
}

function loadModule(code, stubs) {
  const sandbox = {
    console,
    setTimeout: (fn, ms) => ({ fn, ms, unref() {} }),
    document: {
      createElement: () => ({ className: '', textContent: '' }),
    },
    window: { blitz: stubs.blitz },
    announceLive: stubs.announceLive,
    showGenericToast: stubs.showGenericToast,
    noteSwallowedError: stubs.noteSwallowedError || (() => {}),
    closeWidgetMenu: stubs.closeWidgetMenu,
    wMenuOpen: stubs.wMenuOpen !== false,
    wMenuGen: 1,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.WMenu232;
}

function fakeItem() {
  return {
    isConnected: true,
    text: '',
    replaceChildren(_check, text) {
      this.text = text;
    },
  };
}

async function checkBehavior(code, label) {
  // Перенос при одном мониторе: отказ назван в пункте и диктору.
  {
    const said = [];
    let closed = 0;
    const api = loadModule(code, {
      blitz: { moveWidgetNextDisplay: async () => false },
      announceLive: (m) => said.push(m),
      showGenericToast: () => {},
      closeWidgetMenu: () => {
        closed += 1;
      },
    });
    const item = fakeItem();
    assert.equal(await api.nextDisplay(item), false, label + ': перенос отказ');
    assert.match(item.text, /дисплей один/, label + ': причина не названа в пункте');
    assert.ok(
      said.some((m) => /дисплей один/.test(m)),
      label + ': отказ переноса не объявлен диктору',
    );
    assert.equal(closed, 0, label + ': меню закрылось до объявления отказа');
  }
  // Перенос удался: меню закрыто, ложного отказа нет.
  {
    let closed = 0;
    const api = loadModule(code, {
      blitz: { moveWidgetNextDisplay: async () => true },
      announceLive: () => {},
      showGenericToast: () => {},
      closeWidgetMenu: () => {
        closed += 1;
      },
    });
    assert.equal(await api.nextDisplay(fakeItem()), true, label + ': перенос успех');
    assert.equal(closed, 1, label + ': меню не закрыто после переноса');
  }
  // Сброс сессии: отказ с причиной виден в пункте поименно.
  {
    const said = [];
    const api = loadModule(code, {
      blitz: {
        resetSession: async () => ({ ok: false, message: 'трекинг недоступен' }),
      },
      announceLive: (m) => said.push(m),
      showGenericToast: () => {},
      closeWidgetMenu: () => {},
    });
    const item = fakeItem();
    assert.equal(await api.reset(item), false, label + ': сброс отказ');
    assert.match(
      item.text,
      /Не удалось сбросить сессию: трекинг недоступен/,
      label + ': причина отказа сброса не видна в пункте',
    );
    assert.ok(said.length > 0, label + ': отказ сброса не объявлен диктору');
  }
  // Отмена подтверждения — не ошибка: меню закрыто, объявлена отмена.
  {
    const said = [];
    let closed = 0;
    const api = loadModule(code, {
      blitz: {
        resetSession: async () => ({ ok: false, reason: 'cancelled' }),
      },
      announceLive: (m) => said.push(m),
      showGenericToast: () => {},
      closeWidgetMenu: () => {
        closed += 1;
      },
    });
    const item = fakeItem();
    assert.equal(await api.reset(item), false, label + ': сброс отмена');
    assert.equal(item.text, '', label + ': отмена показана как ошибка в пункте');
    assert.ok(
      said.some((m) => /отменён/.test(m)),
      label + ': отмена сброса не объявлена',
    );
    assert.equal(closed, 1, label + ': меню не закрыто после отмены');
  }
  // Меню успело закрыться (долгий диалог): отказ — видимый тост.
  {
    const toasts = [];
    const api = loadModule(code, {
      blitz: {
        resetSession: async () => ({ ok: false, message: 'диск полон' }),
      },
      announceLive: () => {},
      showGenericToast: (m) => toasts.push(m),
      closeWidgetMenu: () => {},
      wMenuOpen: false,
    });
    assert.equal(await api.reset(fakeItem()), false, label + ': сброс отказ тост');
    assert.ok(
      toasts.some((m) => /диск полон/.test(m)),
      label + ': отказ при закрытом меню не показан тостом',
    );
  }
  // Настройки виджета: отказ назван в пункте, шестерёнка — тостом.
  {
    const toasts = [];
    const api = loadModule(code, {
      blitz: { openWidgetSettings: async () => false },
      announceLive: () => {},
      showGenericToast: (m) => toasts.push(m),
      closeWidgetMenu: () => {},
    });
    const item = fakeItem();
    assert.equal(await api.settings(item), false, label + ': настройки отказ');
    assert.match(item.text, /настройки виджета/, label + ': отказ настроек не в пункте');
    assert.equal(await api.settings(null), false, label + ': шестерёнка отказ');
    assert.ok(toasts.length > 0, label + ': отказ шестерёнки не показан тостом');
  }
}

test('меню виджета: отказ каждого пункта назван покупателю, оба дерева', async () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  checkHtml(html, 'desktop');
  checkMain(main, 'desktop');
  const code = fs.readFileSync(path.join(SRC, 'renderer', 'widget-menu232.js'), 'utf8');
  await checkBehavior(code, 'desktop');
  if (fs.existsSync(path.join(MIRROR, 'main.js'))) {
    checkHtml(fs.readFileSync(path.join(MIRROR, 'renderer', 'index.html'), 'utf8'), 'зеркало');
    checkMain(fs.readFileSync(path.join(MIRROR, 'main.js'), 'utf8'), 'зеркало');
    const mirrorCode = fs.readFileSync(path.join(MIRROR, 'renderer', 'widget-menu232.js'), 'utf8');
    assert.equal(mirrorCode, code, 'зеркало: модуль меню виджета разошёлся');
    await checkBehavior(mirrorCode, 'зеркало');
  }
});

test('seeded: тихий обработчик и убранное объявление краснеют поименно', async () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const seededHtml = html.replace(
    'WMenu232.nextDisplay(nd)',
    'closeWidgetMenu(); await window.blitz.moveWidgetNextDisplay();',
  );
  assert.notEqual(seededHtml, html, 'seeded-мутация html не применилась');
  assert.throws(
    () => checkHtml(seededHtml, 'seeded'),
    /без проверки результата|не делегирует/,
    'seeded тихий перенос не покраснел поименно',
  );
  const code = fs.readFileSync(path.join(SRC, 'renderer', 'widget-menu232.js'), 'utf8');
  const seededCode = code.replace('дисплей один или виджет занят', 'готово');
  assert.notEqual(seededCode, code, 'seeded-мутация модуля не применилась');
  await assert.rejects(
    () => checkBehavior(seededCode, 'seeded'),
    /причина не названа в пункте/,
    'seeded убранная причина отказа не покраснела поименно',
  );
});
