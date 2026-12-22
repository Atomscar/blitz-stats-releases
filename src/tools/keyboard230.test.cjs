// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
'use strict';
// Фронт L фазы 23: клавиатурный слой и контекстное меню при меню null
// (proof test-deep-0740-keyboard-230). Логика keyboard230.js на фейках
// webContents/Menu + регистрация канала/файлов поименно.
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Kb = require('../keyboard230.js');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function fakeWc() {
  const calls = [];
  return {
    calls,
    zoom: 0,
    findInPage(text, opts) {
      calls.push(['findInPage', text, opts]);
      return 7;
    },
    stopFindInPage(action) {
      calls.push(['stopFindInPage', action]);
    },
    executeJavaScript(code) {
      calls.push(['executeJavaScript', code]);
      return Promise.resolve();
    },
    reload() {
      calls.push(['reload']);
    },
    getZoomLevel() {
      return this.zoom;
    },
    setZoomLevel(z) {
      this.zoom = z;
      calls.push(['setZoomLevel', z]);
    },
    getOwnerBrowserWindow() {
      return { id: 'win' };
    },
  };
}
const fakeMenu = (sink) => ({
  buildFromTemplate(template) {
    sink.template = template;
    return {
      popup(opts) {
        sink.popup = opts;
      },
    };
  },
});
const ev = () => {
  const e = { prevented: false };
  e.preventDefault = () => {
    e.prevented = true;
  };
  return e;
};

test('keyAction: F5/Ctrl+R (в т.ч. русская раскладка по code), зум, мусор — null', () => {
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'F5' }), 'refresh');
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'к', code: 'KeyR', control: true }), 'refresh');
  // П26DP-SN01: Win+R — системное сочетание Windows, не наше обновление.
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'r', meta: true }), null);
  assert.equal(Kb.keyAction({ type: 'keyUp', key: 'F5' }), null);
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'r' }), null);
  assert.equal(
    Kb.keyAction({ type: 'keyDown', key: '=', code: 'Equal', control: true }),
    'zoom-in',
  );
  assert.equal(
    Kb.keyAction({ type: 'keyDown', key: '-', code: 'Minus', control: true }),
    'zoom-out',
  );
  assert.equal(
    Kb.keyAction({ type: 'keyDown', key: '0', code: 'Digit0', control: true }),
    'zoom-reset',
  );
  assert.equal(Kb.keyAction(null), null);
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'F6' }, 'F6'), 'refresh');
});

test('handleInput: F5 главного окна обновляет данные, не reload; виджет не трогаем', () => {
  const wc = fakeWc();
  let refreshed = 0;
  const deps = {
    onRefresh: () => {
      refreshed++;
    },
    note: () => {},
  };
  const e1 = ev();
  assert.equal(Kb.handleInput(wc, 'local-main', e1, { type: 'keyDown', key: 'F5' }, deps), true);
  assert.equal(e1.prevented, true);
  assert.equal(refreshed, 1);
  assert.deepEqual(wc.calls, []);
  assert.equal(Kb.handleInput(wc, 'local', ev(), { type: 'keyDown', key: 'F5' }, deps), false);
  assert.equal(refreshed, 1);
  // Ctrl+Plus локального окна — CSS-зум рендерера, main не перехватывает.
  const e2 = ev();
  assert.equal(
    Kb.handleInput(
      wc,
      'local-settings',
      e2,
      { type: 'keyDown', key: '=', code: 'Equal', control: true },
      deps,
    ),
    false,
  );
  assert.equal(e2.prevented, false);
});

test('handleInput: WG-вход — F5 reload страницы, Ctrl+Plus/minus/0 зум с капом', () => {
  const wc = fakeWc();
  const deps = { note: () => {} };
  assert.equal(Kb.handleInput(wc, 'wg-auth', ev(), { type: 'keyDown', key: 'F5' }, deps), true);
  assert.deepEqual(wc.calls[0], ['reload']);
  Kb.handleInput(
    wc,
    'wg-auth',
    ev(),
    { type: 'keyDown', key: '=', code: 'Equal', control: true },
    deps,
  );
  assert.equal(wc.zoom, 0.5);
  wc.zoom = 3;
  Kb.handleInput(
    wc,
    'wg-auth',
    ev(),
    { type: 'keyDown', key: '=', code: 'Equal', control: true },
    deps,
  );
  assert.equal(wc.zoom, 3);
  Kb.handleInput(
    wc,
    'wg-auth',
    ev(),
    { type: 'keyDown', key: '0', code: 'Digit0', control: true },
    deps,
  );
  assert.equal(wc.zoom, 0);
});

test('контекстное меню: редактирование, выделение, без ссылок/inspect/reload', () => {
  const sink = {};
  const wc = fakeWc();
  const deps = { Menu: fakeMenu(sink), note: () => {}, onRefresh: () => {} };
  assert.equal(
    Kb.popupContextMenu(
      wc,
      'local-main',
      { isEditable: true, selectionText: 'ник', editFlags: {} },
      deps,
    ),
    true,
  );
  const roles = sink.template.map((i) => i.role).filter(Boolean);
  // ПDH0144D17-ZLW06: cut/copy — не нативные роли, а id с click
  // (отметка в реестре поколений); роли остались у undo/redo/paste/selectAll.
  assert.deepEqual(roles, ['undo', 'redo', 'paste', 'selectAll']);
  assert.deepEqual(sink.template.map((i) => i.id).filter(Boolean), ['cut', 'copy']);
  const labels = sink.template.map((i) => i.label).filter(Boolean);
  assert.ok(labels.includes('Найти на странице (Ctrl+F)'));
  assert.ok(labels.includes('Обновить данные (F5)'));
  assert.ok(!roles.includes('reload'));
  // Клик «Найти» открывает панель рендерера фиксированной строкой.
  sink.template.find((i) => i.label?.startsWith('Найти')).click();
  assert.deepEqual(wc.calls[0], [
    'executeJavaScript',
    'window.__blitzFindOpen && window.__blitzFindOpen()',
  ]);
  // Без выделения и не editable: только «Выделить всё» + найти/обновить.
  const t2 = Kb.contextMenuTemplate(
    { isEditable: false, selectionText: '' },
    { onFind: () => {}, onRefresh: () => {} },
  );
  assert.deepEqual(t2.map((i) => i.role).filter(Boolean), ['selectAll']);
  // WG-вход: без «Найти»/«Обновить данные» (панели там нет).
  const sink2 = {};
  Kb.popupContextMenu(
    wc,
    'wg-auth',
    { isEditable: true, selectionText: '', editFlags: { canPaste: false } },
    { Menu: fakeMenu(sink2), note: () => {}, onRefresh: () => {} },
  );
  const labels2 = sink2.template.map((i) => i.label).filter(Boolean);
  assert.ok(!labels2.some((l) => l.startsWith('Найти') || l.startsWith('Обновить')));
  assert.equal(sink2.template.find((i) => i.role === 'paste').enabled, false);
  // Виджет/тост (kind local): своё меню рендерера, main не вмешивается.
  assert.equal(Kb.popupContextMenu(wc, 'local', { isEditable: false }, deps), false);
});

test('handleFind: кап текста, строгие флаги, stop/пустой снимают подсветку', () => {
  const wc = fakeWc();
  assert.deepEqual(Kb.handleFind(wc, { text: 'танк', forward: false, findNext: true }), {
    ok: true,
    requestId: 7,
  });
  assert.deepEqual(wc.calls[0], [
    'findInPage',
    'танк',
    { forward: false, findNext: true, matchCase: false },
  ]);
  Kb.handleFind(wc, { text: 'я'.repeat(500) });
  assert.equal(wc.calls[1][1].length, Kb.FIND_MAX_CHARS);
  assert.deepEqual(Kb.handleFind(wc, { stop: true }), { ok: true, stopped: true });
  assert.deepEqual(Kb.handleFind(wc, { text: '' }), { ok: true, stopped: true });
  assert.equal(Kb.handleFind(wc, 'строка').ok, false);
  assert.equal(Kb.handleFind(null, { text: 'x' }).ok, false);
});

test('reportFound: только числа в панель, только локальные окна', () => {
  const wc = fakeWc();
  // DH1029D16-ZAX03: reportFound принимает только результат последнего
  // запроса этого окна — сначала настоящий handleFind (requestId 7).
  assert.deepEqual(Kb.handleFind(wc, { text: 'танк' }), { ok: true, requestId: 7 });
  assert.equal(
    Kb.reportFound(wc, 'local-main', { activeMatchOrdinal: 2, matches: 5, requestId: 7 }, {}),
    true,
  );
  assert.deepEqual(wc.calls[1], [
    'executeJavaScript',
    'window.__blitzFindResult && window.__blitzFindResult(2,5,7)',
  ]);
  // Чужой/устаревший requestId и результат без запроса — отказ.
  assert.equal(
    Kb.reportFound(wc, 'local-main', { activeMatchOrdinal: 1, matches: 1, requestId: 6 }, {}),
    false,
  );
  assert.equal(
    Kb.reportFound(wc, 'wg-auth', { activeMatchOrdinal: 1, matches: 1, requestId: 7 }, {}),
    false,
  );
  assert.equal(Kb.reportFound(wc, 'local-settings', null, {}), false);
});

test('регистрация поименно: build.files, IPC канал, preload, allowlist, main wiring, зум настроек', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('keyboard230.js'), 'keyboard230.js в build.files');
  const main = read('main.js');
  assert.ok(main.includes("require('./keyboard230.js')"));
  assert.ok(main.includes("wc.on('context-menu'"));
  assert.ok(main.includes("wc.on('before-input-event'"));
  assert.ok(main.includes("ipcMain.handle('find-in-page'"));
  // №1272: третий аргумент — русская подпись окна для журнала
  // preload-error; kind прежний, детектор проверяет оба.
  assert.ok(main.includes("hardenWebContents(mainWin.webContents, 'local-main', 'главное окно')"));
  assert.ok(
    main.includes("hardenWebContents(win.webContents, 'local-settings', 'настройки виджета')"),
  );
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main не вырос сверх ratchet ' + capFor('main.js'));
  assert.ok(read('preload.js').includes("invokeWithTimeout('find-in-page'"));
  assert.ok(read('ipc-specs.js').includes("'find-in-page': ['object']"));
  const registry = JSON.parse(read('tools/ipc-registry.json'));
  assert.ok(Object.values(registry).flat().includes('find-in-page'));
  const core4 = read('main-core4-230.js');
  assert.ok(core4.includes("'find-in-page'"), 'канал разрешён окну настроек виджета');
  assert.ok(core4.includes('createDownloadOpener'), 'вынос download opener в core4');
  const rend = read('renderer/index.html');
  // П28NI28-NI01: ключ зума по режиму окна, у настроек свой.
  assert.ok(
    rend.includes("MODE === 'widget-settings') ? 'blitzUiZoomSettings'"),
    'зум в окне настроек',
  );
  assert.ok(rend.includes('blitzUiZoomSettings'), 'свой ключ зума настроек');
  assert.ok(rend.includes('keyboard230-view.js'), 'панель Ctrl+F подключена');
  const view = read('renderer/keyboard230-view.js');
  assert.ok(view.includes('__blitzFindOpen') && view.includes("e.code === 'KeyF'"));
});

test('П24V-1292 printPage: успех, отмена, отказ, нет окна, throw; канал зарегистрирован', async () => {
  const fake = (impl) => ({ print: impl });
  assert.deepEqual(
    await Kb.printPage(
      fake((_o, cb) => cb(true, '')),
      () => {},
    ),
    { ok: true, cancelled: false, reason: '' },
  );
  const cancelled = await Kb.printPage(
    fake((_o, cb) => cb(false, 'Print job canceled')),
    () => {},
  );
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.cancelled, true);
  const failed = await Kb.printPage(
    fake((_o, cb) => cb(false, 'No printer')),
    () => {},
  );
  assert.deepEqual(failed, { ok: false, cancelled: false, reason: 'No printer' });
  assert.equal((await Kb.printPage(null, () => {})).ok, false);
  assert.equal(
    (
      await Kb.printPage(
        fake(() => {
          throw new Error('boom');
        }),
        () => {},
      )
    ).ok,
    false,
  );
  assert.ok(read('main.js').includes("ipcMain.handle('print-page'"));
  assert.ok(read('preload.js').includes("printPage: () => invokeWithTimeout('print-page')"));
  assert.ok(read('ipc-specs.js').includes("'print-page': NONE"));
  const registry = JSON.parse(read('tools/ipc-registry.json'));
  assert.ok(Object.values(registry).flat().includes('print-page'));
  assert.ok(read('renderer/index.html').includes('id="btnPrintPage"'));
});
