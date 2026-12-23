'use strict';
/* Повторная регистрация слушателей окна (P3 контроля качества
 * 23 Dec 2026 02:43 CET): hardenWebContents при повторном вызове на
 * том же webContents добавлял заново восемь обработчиков —
 * will-navigate, before-input-event, context-menu, found-in-page,
 * will-frame-navigate, zoom-changed, will-attach-webview и
 * will-redirect; от дубля был защищён только preload-error внутри,
 * и его тест называл дубль harden ожидаемым случаем. Тем же классом
 * attachSessionEndHandlers без защиты добавлял query-session-end и
 * session-end на то же окно при повторе. Сегодня все места вызова
 * работают на свежесозданных окнах, дубль недостижим; вред латентный
 * — первый повторный вызов даст двойное меню, клавиши и поиск.
 * Ремонт: входная проверка множества уже защищённых окон в обеих
 * функциях поименно, первый вызов ставит полный набор, повтор не
 * добавляет ни одного слушателя. Проба достаёт обе функции из
 * main.js и считает слушателей по именам событий до и после
 * повтора на фейковых окнах; seeded снятие стражей краснеет
 * поименно. Живой Windows — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const MIRROR = path.join(SRC, '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo', 'src');

const HARDEN_EVENTS = [
  'will-navigate',
  'before-input-event',
  'context-menu',
  'found-in-page',
  'will-frame-navigate',
  'zoom-changed',
  'will-attach-webview',
  'will-redirect',
  'preload-error',
];
const SESSION_EVENTS = ['query-session-end', 'session-end'];

function extract(main, startMark, endMark, label) {
  const start = main.indexOf(startMark);
  assert.ok(start >= 0, label + ': начало не найдено: ' + startMark);
  const end = main.indexOf(endMark, start);
  assert.ok(end > start, label + ': конец не найден: ' + endMark);
  return main.slice(start, end);
}

function fakeWc() {
  const counts = new Map();
  const sessionCounts = new Map();
  const bump = (map, name) => map.set(name, (map.get(name) || 0) + 1);
  return {
    counts,
    sessionCounts,
    windowOpenHandlers: 0,
    on(name) {
      bump(counts, name);
    },
    setVisualZoomLevelLimits() {
      return Promise.resolve();
    },
    setWindowOpenHandler() {
      this.windowOpenHandlers += 1;
    },
    getURL() {
      return 'file:///app/index.html';
    },
    session: {
      on(name) {
        bump(sessionCounts, name);
      },
    },
  };
}

function fakeWin() {
  const counts = new Map();
  return {
    counts,
    isDestroyed() {
      return false;
    },
    on(name) {
      counts.set(name, (counts.get(name) || 0) + 1);
    },
  };
}

function loadFunctions(main, label) {
  const harden =
    extract(
      main,
      'function hardenWebContents(wc, kind, label) {',
      '\n}\nconst { isAllowedDownloadUrl',
      label + ' hardenWebContents',
    ) + '\n}';
  const session =
    extract(
      main,
      'function attachSessionEndHandlers(win) {',
      '\n}\n// П27ET-VM07',
      label + ' attachSessionEndHandlers',
    ) + '\n}';
  // Множества стражей достаются из дерева поименно, а не выдумываются:
  // без них повторная регистрация в пробе не воспроизведётся честно.
  const sets = [
    'const downloadGuardedSessions = new WeakSet();',
    'const __hardenedWc = new WeakSet();',
    'const __sessionEndWins = new WeakSet();',
  ]
    .filter((line) => main.includes(line))
    .join('\n');
  const stub = () => {};
  const sandbox = {
    console,
    PreloadError230: {
      attachPreloadErrorHandler(wc) {
        wc.on('preload-error', stub);
        return true;
      },
    },
    PermissionPolicy230: { windowOpenHandler: stub, isSelfReloadNavigation: () => false },
    Keyboard230: { handleInput: stub, popupContextMenu: stub, reportFound: stub },
    Menu: {},
    clipboard: {},
    dialog: {},
    BrowserWindow: { fromWebContents: () => null },
    guardedMessageBox: stub,
    guardedDialog: stub,
    trU: (k) => k,
    noteSwallowedError: stub,
    logAppError: stub,
    enqueueErrorReport: stub,
    redactSecrets: (v) => v,
    isAllowedAuthNavigation: () => false,
    isCapturingHotkey: false,
    scheduleAutoRefresh: stub,
    refreshStats: stub,
    mainWin: null,
    app: { isPackaged: true, getAppPath: () => '' },
    process: { resourcesPath: '', pid: 0 },
    SectionP6: { contextMenuModel: () => [] },
    p6svc: () => ({ runMenuItem: stub }),
    ensureExtTarget: stub,
    isOwnAppFilePath: () => false,
    storePath: '',
    ownAppFileMessageZBK06: '',
    scrubErrorText: (e) => String(e),
    fs: {},
    path: { join: (...a) => a.join('/'), dirname: (p) => p },
    quitting: false,
    flushBoundsSave: null,
    flushSaveStoreSync: stub,
    querySessionEndTimer: null,
    realQuitStarted: false,
    armShutdownQuittingResetSN: stub,
    captureShutdownMarkerWF: stub,
    writeCrashMarker: stub,
    readCrashMarker: () => ({}),
    Stability: { markCleanExit: (m) => m },
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    sets +
      '\n' +
      harden +
      '\n' +
      session +
      '\nthis.__harden = hardenWebContents; this.__attach = attachSessionEndHandlers;',
    sandbox,
  );
  return { harden: sandbox.__harden, attach: sandbox.__attach };
}

function checkMain(main, label) {
  const { harden, attach } = loadFunctions(main, label);
  // Первый вызов ставит полный набор поименно, повтор — ни одного.
  const wc = fakeWc();
  harden(wc, 'local', 'виджет');
  for (const name of HARDEN_EVENTS) {
    assert.equal(wc.counts.get(name) || 0, 1, label + ': первый harden не поставил ' + name);
  }
  assert.equal(
    wc.sessionCounts.get('will-download') || 0,
    1,
    label + ': первый harden не поставил will-download сессии',
  );
  assert.equal(
    wc.windowOpenHandlers,
    1,
    label + ': первый harden не поставил обработчик открытия окон',
  );
  harden(wc, 'local', 'виджет');
  harden(wc, 'wg-auth');
  for (const name of HARDEN_EVENTS) {
    assert.equal(wc.counts.get(name) || 0, 1, label + ': повторный harden продублировал ' + name);
  }
  assert.equal(
    wc.sessionCounts.get('will-download') || 0,
    1,
    label + ': повторный harden продублировал will-download сессии',
  );
  assert.equal(
    wc.windowOpenHandlers,
    1,
    label + ': повторный harden продублировал обработчик открытия окон',
  );
  // Другое окно получает свой полный набор, страж не глобальный запрет.
  const wc2 = fakeWc();
  harden(wc2, 'wg-auth');
  assert.equal(wc2.counts.get('will-navigate') || 0, 1, label + ': второе окно без will-navigate');
  assert.equal(wc2.counts.get('zoom-changed') || 0, 0, label + ': wg-auth получил замок зума');
  // Обработчики завершения сессии: первый вызов ставит оба, повтор — ни одного.
  const win = fakeWin();
  attach(win);
  for (const name of SESSION_EVENTS) {
    assert.equal(win.counts.get(name) || 0, 1, label + ': первая привязка не поставила ' + name);
  }
  attach(win);
  for (const name of SESSION_EVENTS) {
    assert.equal(
      win.counts.get(name) || 0,
      1,
      label + ': повторная привязка продублировала ' + name,
    );
  }
  const win2 = fakeWin();
  attach(win2);
  assert.equal(win2.counts.get('session-end') || 0, 1, label + ': второе окно без session-end');
}

test('повторный harden и привязка сессии не дублируют слушателей, оба дерева', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  checkMain(main, 'desktop');
  if (fs.existsSync(path.join(MIRROR, 'main.js'))) {
    const mirrorMain = fs.readFileSync(path.join(MIRROR, 'main.js'), 'utf8');
    assert.equal(mirrorMain, main, 'зеркало: main.js разошёлся с настольным деревом');
    checkMain(mirrorMain, 'зеркало');
  }
});

test('seeded: снятые стражи краснеют поименно', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const seededHarden = main.replace('if (__hardenedWc.has(wc)) return;', '');
  assert.notEqual(seededHarden, main, 'seeded-мутация стража harden не применилась');
  assert.throws(
    () => checkMain(seededHarden, 'seeded'),
    /повторный harden продублировал/,
    'seeded снятый страж harden не покраснел поименно',
  );
  const seededSession = main.replace('__sessionEndWins.has(win) || ', '');
  assert.notEqual(seededSession, main, 'seeded-мутация стража сессии не применилась');
  assert.throws(
    () => checkMain(seededSession, 'seeded'),
    /повторная привязка продублировала/,
    'seeded снятый страж сессии не покраснел поименно',
  );
});
