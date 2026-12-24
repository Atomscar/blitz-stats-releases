// ПД 2.2.8: подтверждения разрушительных действий + сброс настроек
// виджета. Фаза 1 — свежий store с дефолтами (переключатели перед
// проверкой не включаем). Фаза 2 — существующий профиль.
// Жалоба 12 Dec 2026 08:27 CET: «Сбросить сессию» в виджете без
// подтверждения; приказ 08:32: кнопка «Сбросить настройки виджета».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pd = require('../renderer/pd228.js');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
// Фронт B 2в: widgetPanelHtml вынесена в renderer/widget-panel230.js.
const html =
  fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8') +
  // ПРЕП230: drop-блок вынесен в drop-import230.js — статика следует за кодом.
  fs.readFileSync(path.join(root, 'renderer', 'drop-import230.js'), 'utf8') +
  fs.readFileSync(path.join(root, 'renderer', 'widget-panel230.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const a4ui = fs.readFileSync(path.join(root, 'renderer', 'section-a4-ui.js'), 'utf8');
// ПД232: подтверждение может жить в отдельном модуле отрисовки
// (перетаскивание — drop-import230.js) или в главном процессе
// (выбор файла) — детектор сканирует все модули поименно, а не
// только главный файл отрисовки.
const rendererAll =
  html +
  fs
    .readdirSync(path.join(root, 'renderer'))
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(root, 'renderer', f), 'utf8'))
    .join('\n');
const dropImport = fs.readFileSync(path.join(root, 'renderer', 'drop-import230.js'), 'utf8');
// ПД232: командная палитра живёт отдельным модулем — её ветка
// сброса сессии сканируется поименно, а не главным файлом отрисовки.
const palette = fs.readFileSync(path.join(root, 'renderer', 'cmdk-palette232.js'), 'utf8');
// ПД232: интерфейс без реестра pd228.js — в его комментарии назван
// убранный двухшаговый текст, это не живое подтверждение.
const rendererUi =
  html +
  fs
    .readdirSync(path.join(root, 'renderer'))
    .filter((f) => f.endsWith('.js') && f !== 'pd228.js')
    .sort()
    .map((f) => fs.readFileSync(path.join(root, 'renderer', f), 'utf8'))
    .join('\n');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const registry = JSON.parse(fs.readFileSync(path.join(__dirname, 'ipc-registry.json'), 'utf8'));

const ACTION_IDS = Object.keys(Pd.CONFIRMATIONS);

function freshStore() {
  return {
    settings: {
      ...Pd.widgetDefaults(),
      apiKey: '',
      nickname: '',
      theme: 'emblem',
      accent: 'orange',
    },
    ...Pd.widgetStoreDefaults(),
    account: null,
    session: null,
    sessionBattles: [],
    license: null,
    goals: [],
    replayFeed: [],
  };
}
function existingStore() {
  return {
    settings: {
      apiKey: 'TESTKEY',
      apiKeyEnc: 'enc',
      nickname: 'Player',
      region: 'eu',
      theme: 'ice',
      accent: 'blue',
      refreshIntervalMs: 5000,
      closeBehavior: 'tray',
      autostart: true,
      errorReporting: false,
      dedupeMigrated228: true,
      widgetAutoPhaseMigrated228: true,
      widgetSizeControlsMigratedPv228: true,
      widgetSize: 'wide',
      widgetOpacity: 0,
      widgetStatsOpacity: 0.5,
      widgetStats: { winrate: false, damage: false, battles: false, survival: true },
      widgetFontSize: 'large',
      widgetAccent: 'red',
      widgetBg: 'tank',
      widgetShowSession: false,
      widgetShowTank: false,
      widgetHotkey: 'CommandOrControl+Alt+B',
      widgetScale: 1.5,
      widgetLocked: true,
      widgetRows: [{ id: 'damage', on: false }],
      widgetIcons: true,
      widgetTiltFree: true,
      widgetOnboarded: true,
      widgetAutoPhase: true,
      widgetDisplay: '42',
      widgetContentProtection: true,
      widgetDocked: true,
      widgetClickThrough: true,
      widgetAutoShow: false,
      widgetAutoHide: false,
      widgetPulse: false,
      widgetAiAdvice: false,
      widgetTiltWarning: false,
      widgetAutoCompact: false,
      widgetHoverDim: true,
      widgetHoverDimLevel: 0.3,
      widgetSnapEdges: false,
      widgetViewHotkey: '',
      widgetViewsEnabled: { main: false },
      widgetGoalShow: false,
      widgetSparkline: false,
      widgetFontFamily: 'manrope',
      widgetTextScale: 1.25,
      widgetCountUp: false,
      widgetProfiles: [{ id: 'p1', name: 'Мой набор' }],
      widgetColorThresholds: { winrate: [1, 2, 3, 4], damage: [5, 6, 7, 8] },
    },
    widgetView: 'tanks',
    widgetPos: { x: 10, y: 20 },
    widgetPosByDisplay: { 42: { x: 10, y: 20 } },
    account: { account_id: 123, nickname: 'Player' },
    career: { regularBattles: 100, wins: 60 },
    session: { battles: 4, wins: 3, damage: 12000 },
    sessionBattles: [{ damage: 3000 }],
    license: { key: 'LIC', activated: true },
    trialStartedAt: '2026-12-01T00:00:00Z',
    goals: [{ id: 'g1', title: 'Винрейт 65%' }],
    replayFeed: [{ id: 'r1' }],
    snapshots: [{ day: '2026-12-11' }],
    tracking: { startedAt: 'x' },
    duo: { partner: 'Mate' },
    wgAuth: { nickname: 'Player' },
  };
}

test('ПД фаза 1 свежий store: дефолты виджета — вид, размер, прозрачности, акцент, позиция', () => {
  const d = Pd.widgetDefaults();
  assert.equal(Pd.widgetStoreDefaults().widgetView, 'main');
  assert.equal(Pd.widgetStoreDefaults().widgetPos, null);
  assert.deepEqual(Pd.widgetStoreDefaults().widgetPosByDisplay, {});
  assert.equal(d.widgetScale, 1);
  assert.equal(d.widgetOpacity, 0.92);
  assert.equal(d.widgetStatsOpacity, 1);
  assert.equal(d.widgetAccent, '');
  assert.equal(d.widgetBg, 'dark');
  assert.equal(d.widgetRows, null);
  assert.equal(d.widgetViewsEnabled, null);
  assert.equal(d.widgetAutoPhase, false);
  assert.equal(d.widgetPulse, true);
  assert.deepEqual(d.widgetProfiles, []);
  // Сброс свежего store ничего не меняет (дефолты = свежий store).
  const fresh = freshStore();
  assert.deepEqual(Pd.resetWidgetSettings(fresh).store, fresh);
});

test('ПД фаза 1: каждое разрушительное действие названо потерей и нетронутым', () => {
  assert.ok(ACTION_IDS.length >= 20, 'аудит нашёл все действия: ' + ACTION_IDS.length);
  for (const id of ACTION_IDS) {
    const c = Pd.confirmation(id);
    assert.ok(c.title.endsWith('?'), id + ': заголовок-вопрос');
    assert.ok(c.loss.length >= 30, id + ': текст потери');
    assert.ok(c.kept.startsWith('Не тронуты:'), id + ': что не тронуто');
    assert.ok(
      c.confirm.length >= 5 && !['Да', 'ОК', 'Ok'].includes(c.confirm),
      id + ': опасная кнопка называет действие',
    );
    assert.equal(c.cancel, 'Отмена', id);
    assert.equal(c.defaultFocus, 'cancel', id + ': Enter по умолчанию = отмена');
  }
  assert.equal(Pd.confirmation('no-such-action'), null);
  assert.ok(Pd.confirmation('delete-goal', 'Винрейт 65%').title.includes('Винрейт 65%'));
});

test('ПД фаза 1: отмена сохраняет данные, подтверждение выполняет только своё действие', () => {
  for (const id of ACTION_IDS) {
    const data = { session: 4, license: true, replays: 3, widget: 'custom' };
    const gate = Pd.createConfirmGate();
    const run = (approved) => {
      const r = gate.resolve(gate.ask(id), approved);
      if (r.ok && r.approved) data[id] = 'done';
      return r;
    };
    assert.equal(run(false).approved, false, id + ': отмена');
    assert.equal(data[id], undefined, id + ': отмена ничего не выполнила');
    assert.deepEqual(
      data,
      { session: 4, license: true, replays: 3, widget: 'custom' },
      id + ': данные целы после отмены',
    );
    assert.equal(run(true).approved, true, id + ': подтверждение');
    assert.equal(data[id], 'done', id + ': выполнено только своё');
    assert.equal(data.session, 4, id + ': чужие данные целы');
  }
});

test('ПД фаза 1: подтверждение не запоминается молча, токен одноразовый', () => {
  const gate = Pd.createConfirmGate();
  const t1 = gate.ask('reset-session');
  assert.equal(gate.resolve(t1, true).approved, true);
  assert.equal(gate.resolve(t1, true).ok, false, 'повторный ответ по токену игнорируется');
  const t2 = gate.ask('reset-session');
  assert.notEqual(t2, t1);
  assert.equal(gate.pendingCount(), 1, 'второе действие снова требует ответа');
  assert.equal(gate.resolve(t2, false).approved, false, 'прошлое «да» не действует');
  assert.equal(gate.ask('no-such-action'), null);
});

test('ПД фаза 2 существующий профиль: сброс виджета — все виджетные к дефолтам', () => {
  const before = existingStore();
  const { store, resetKeys } = Pd.resetWidgetSettings(before);
  for (const k of resetKeys) assert.deepEqual(store.settings[k], Pd.widgetDefaults()[k], k);
  assert.equal(store.widgetView, 'main');
  assert.equal(store.widgetPos, null);
  assert.deepEqual(store.widgetPosByDisplay, {});
  assert.deepEqual(
    store.settings.widgetProfiles,
    [],
    'мои наборы удалены — названо в тексте потери',
  );
  assert.equal(store.settings.widgetHotkey, 'CommandOrControl+Shift+B');
  assert.equal(store.settings.widgetViewHotkey, 'CommandOrControl+Shift+V');
  // Входной store не мутирован.
  assert.equal(before.settings.widgetScale, 1.5);
  assert.equal(before.widgetView, 'tanks');
});

test('ПД фаза 2: сброс виджета не трогает чужие данные поименно', () => {
  const before = existingStore();
  const { store } = Pd.resetWidgetSettings(before);
  assert.deepEqual(store.account, before.account, 'аккаунт цел');
  assert.deepEqual(store.career, before.career, 'карьера цела');
  assert.deepEqual(store.session, before.session, 'сессия цела');
  assert.deepEqual(store.sessionBattles, before.sessionBattles, 'бои сессии целы');
  assert.deepEqual(store.license, before.license, 'лицензия цела');
  assert.equal(store.trialStartedAt, before.trialStartedAt, 'триал цел');
  assert.deepEqual(store.goals, before.goals, 'цели целы');
  assert.deepEqual(store.replayFeed, before.replayFeed, 'реплеи целы');
  assert.deepEqual(store.snapshots, before.snapshots, 'снимки целы');
  assert.deepEqual(store.tracking, before.tracking, 'отслеживание цело');
  assert.deepEqual(store.duo, before.duo, 'парная сессия цела');
  assert.deepEqual(store.wgAuth, before.wgAuth, 'вход цел');
  for (const k of [
    'apiKey',
    'apiKeyEnc',
    'nickname',
    'region',
    'theme',
    'accent',
    'refreshIntervalMs',
    'closeBehavior',
    'autostart',
    'errorReporting',
  ]) {
    assert.deepEqual(store.settings[k], before.settings[k], 'настройка приложения ' + k + ' цела');
  }
  for (const k of [
    'dedupeMigrated228',
    'widgetAutoPhaseMigrated228',
    'widgetSizeControlsMigratedPv228',
  ]) {
    assert.equal(
      store.settings[k],
      true,
      'guard миграции ' + k + ' сохранён — дефолты не откатятся',
    );
  }
});

test('ПД UI: все пути сброса сессии через подтверждение (вкладка, меню виджета, Ctrl+K)', () => {
  assert.ok(rendererUi.includes("askDestructive('reset-session')"), 'вкладка сессии');
  assert.ok(rendererUi.includes('id="wMenuReset"'), 'меню виджета на месте');
  // ПД232: отрицательные проверки — по всем модулям отрисовки, иначе
  // двухшаговый остаток в отдельном модуле детектор не увидит.
  assert.ok(!rendererUi.includes('wMenuResetArmed'), 'двухшаговое меню убрано');
  assert.ok(!rendererUi.includes('resetSesArmed'), 'двухшаговая кнопка вкладки убрана');
  assert.ok(!rendererUi.includes('Точно сбросить?'), 'подтверждение без текста потери убрано');
  // ПД232: ветка палитры поименно в её модуле — нажимает ту же кнопку
  // сброса, чей обработчик спрашивает, а без кнопки спрашивает сама.
  // Снятие подтверждения из ветки краснит здесь, даже если на вкладке
  // askDestructive('reset-session') остался.
  const paletteStart = palette.indexOf("if (id === 'new-session')");
  const paletteEnd = palette.indexOf("if (id === 'go-main')", paletteStart);
  assert.ok(paletteStart >= 0 && paletteEnd > paletteStart, 'ветка Ctrl+K в модуле палитры');
  const paletteBranch = palette.slice(paletteStart, paletteEnd);
  assert.ok(
    paletteBranch.includes("getElementById('btnResetSession')") &&
      paletteBranch.includes('.click()'),
    'Ctrl+K нажимает кнопку сброса сессии',
  );
  assert.ok(
    paletteBranch.includes("askDestructive('reset-session')"),
    'Ctrl+K без кнопки через подтверждение в модуле палитры',
  );
  const rssAt = html.indexOf("const rss=document.getElementById('btnResetSession')");
  assert.ok(rssAt >= 0, 'обработчик кнопки сброса сессии на месте');
  assert.ok(
    html.slice(rssAt, rssAt + 400).includes("askDestructive('reset-session')"),
    'кнопка сброса сессии спрашивает подтверждение',
  );
  // Трей сброса сессии не содержит — подтверждать там нечего.
  const tray = main.slice(
    main.indexOf('function buildTrayMenu()'),
    main.indexOf('function refreshTrayMenu()'),
  );
  assert.ok(!/reset-session|Сбросить сессию/.test(tray), 'в трее сброса сессии нет');
});

test('ПД UI: каждое действие из реестра подключено к подтверждению', () => {
  const wired = {
    'reset-session': rendererAll,
    'reset-widget-settings': rendererAll,
    'reset-widget-position': rendererAll,
    'clear-account': rendererAll,
    'switch-account': rendererAll,
    'change-api-key': rendererAll,
    'deactivate-license': rendererAll,
    'wg-logout': rendererAll,
    'clear-replays': rendererAll,
    'delete-replay-entry': rendererAll,
    'delete-battle-history-entry': rendererAll,
    'delete-goal': rendererAll,
    'reset-vehicle-columns': rendererAll, // П25CB-OK06
    'duo-reset': rendererAll,
    'duo-stop': rendererAll,
    'apply-widget-preset': rendererAll,
    'apply-widget-profile': rendererAll,
    'update-widget-profile': rendererAll,
    'delete-widget-profile': rendererAll,
    'import-widget-layout': rendererAll,
    'import-settings': a4ui,
    'import-stats': rendererAll,
    'import-license': rendererAll,
    'repair-integrity': rendererAll,
    'apply-staged-repair': rendererAll,
    'install-update': rendererAll,
    'delete-all-data': rendererAll,
    'reset-settings': rendererAll, // Ф31: П29RN29-RN01 сброс настроек с подтверждением
    'delete-watchlist-entry': rendererAll, // ПY0624 мелкие удаления
    'delete-recent-nick': rendererAll,
    'clear-recent-nicks': rendererAll,
    'delete-analytics-key': rendererAll,
    'delete-ai-key': rendererAll,
    'delete-gemini-key': rendererAll,
  };
  assert.deepEqual(
    Object.keys(wired).sort(),
    [...ACTION_IDS].sort(),
    'лишних мест подключения нет',
  );
  for (const id of ACTION_IDS) {
    assert.ok(wired[id], id + ': есть место подключения');
    if (id === 'import-stats') {
      // ПД232: два пути поименно — перетаскивание подтверждает в
      // модуле перетаскивания, выбор файла — главный процесс после
      // выбора, с датой экспорта и аккаунтом копии, фокус на «Отмена».
      assert.ok(
        dropImport.includes("askDestructive('import-stats'"),
        id + ': подтверждение перетаскивания в drop-import230.js',
      );
      assert.ok(
        main.includes("trU('dialog.importBundleTitle')"),
        id + ': подтверждение выбора файла в main',
      );
      assert.ok(main.includes("trU('dialog.importReplaceDetail')"), id + ': текст замены в main');
      continue;
    }
    if (id === 'import-settings') {
      // Ф31: подтверждение импорта настроек — в main после выбора файла
      // с peek имени/даты/аккаунта (П29RO29-RO02), не вслепую в UI.
      assert.ok(main.includes("trU('dialog.importSettingsTitle')"), id + ': подтверждение в main');
      continue;
    }
    assert.ok(
      wired[id].includes("askDestructive('" + id + "'"),
      id + ': подтверждение перед действием',
    );
  }
  assert.ok(!rendererUi.includes('deleteArmedId'), 'двухшаговое удаление профиля убрано');
  assert.ok(!rendererUi.includes('Точно удалить?'), 'удаление без текста потери убрано');
});

test('ПД UI: диалог — фокус на «Отмена», Esc и клик мимо = отмена, без «запомнить»', () => {
  assert.ok(
    html.includes("document.getElementById('pdConfirmCancel').focus()"),
    'фокус на отмене: Enter не опасен',
  );
  assert.ok(html.includes("e.key === 'Escape'"), 'Esc = отмена');
  assert.ok(html.includes("e.target.id === 'pdBackdrop'"), 'клик мимо = отмена');
  assert.ok(html.includes('role="alertdialog"'), 'доступный диалог');
  const dlg = html.slice(
    html.indexOf('function askDestructive'),
    html.indexOf('window.askDestructive'),
  );
  assert.ok(!/checkbox|Запомнить|remember/i.test(dlg), 'подтверждение не запоминается');
  assert.ok(html.includes('id="pdConfirmRoot"'), 'диалог вне #app — перерисовка его не сносит');
});

test('ПД UI: кнопка «Сбросить настройки виджета» в настройках виджета + IPC + упаковка', () => {
  assert.ok(html.includes('id="wSetResetWidget"'), 'кнопка в панели виджета');
  assert.ok(html.includes('>Сбросить настройки виджета</button>'), 'подпись называет действие');
  assert.ok(html.includes('window.blitz.resetWidgetSettings()'), 'кнопка зовёт IPC');
  assert.ok(
    preload.includes("resetWidgetSettings: () => invokeWithTimeout('reset-widget-settings')"),
    'preload',
  );
  assert.ok(main.includes("ipcMain.handle('reset-widget-settings'"), 'main IPC');
  assert.ok(main.includes('Pd228.resetWidgetSettings(store)'), 'main использует чистый сброс');
  assert.ok(
    main.includes('normalizeWidgetSettings(); clearWidgetAutoView();'),
    'после сброса вид/строки нормализованы, автовид снят',
  );
  assert.ok(
    main.includes('applyWidgetSettings(); applyWidgetHotkey();'),
    'виджет и хоткеи сразу дефолтные',
  );
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/pd228.js покрыт renderer-glob */,
    'новый require в build.files',
  );
  assert.ok(registry.widget.includes('reset-widget-settings'), 'IPC в реестре');
  assert.ok(html.includes('<script src="pd228.js" defer></script>'), 'модуль в рендерере');
  // ПAF-234: CONFIRMATIONS вынесены в pd228-confirmations.js под
  // ratchet; регистрация и порядок загрузки поименно, реэкспорт ===.
  assert.ok(
    html.indexOf('<script src="pd228-confirmations.js" defer></script>') >= 0 &&
      html.indexOf('pd228-confirmations.js') < html.indexOf('<script src="pd228.js"'),
    'тексты подтверждений грузятся перед pd228.js',
  );
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/pd228-confirmations.js') >= 0 &&
      ordering.indexOf('renderer/pd228-confirmations.js') < ordering.indexOf('renderer/pd228.js'),
    'asar-ordering: confirmations перед pd228',
  );
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/pd228-confirmations.js'") >= 0 &&
      startup.indexOf("'renderer/pd228-confirmations.js'") < startup.indexOf("'renderer/pd228.js'"),
    'startup integrity: confirmations перед pd228',
  );
  assert.equal(Pd.CONFIRMATIONS, require('../renderer/pd228-confirmations.js'), 'реэкспорт ===');
  for (const f of ['pd228.js', 'pd228-confirmations.js']) {
    const src = fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= 600, f + ' ≤600 строк');
    assert.ok(Buffer.byteLength(src) <= 40000, f + ' ≤40000 байт');
  }
});

test('ПД: дефолты виджета — один источник (свежий store собирается из Pd228)', () => {
  assert.ok(main.includes('...Pd228.widgetDefaults()'), 'начальный store из тех же дефолтов');
  assert.ok(main.includes('...Pd228.widgetStoreDefaults()'), 'вид/позиция из тех же дефолтов');
  const init = main.slice(
    main.indexOf('let store = { schemaVersion: 1,'),
    main.indexOf('}; // ПТ:'),
  );
  assert.ok(!init.includes('widgetOpacity: 0.92'), 'второго списка дефолтов в store нет');
  assert.ok(!init.includes('widgetScale: 1,'), 'второго списка дефолтов в store нет');
});

test('ПД: контраст диалога ≥ 4.5:1', () => {
  const lum = (hex) => {
    const c = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  assert.ok(ratio('#ffb3b3', '#141c28') >= 4.5, 'текст потери');
  assert.ok(ratio('#b9f0cd', '#141c28') >= 4.5, 'текст нетронутого');
  assert.ok(ratio('#ffffff', '#141c28') >= 4.5, 'заголовок');
  assert.ok(ratio('#e8edf3', '#243145') >= 4.5, 'кнопка отмены');
  assert.ok(ratio('#ffffff', '#b42318') >= 4.5, 'опасная кнопка');
  assert.ok(html.includes('.pd-loss{') && html.includes('#ffb3b3'), 'цвета в CSS те же');
});

test('ПД регрессия: инлайн-скрипт рендерера парсится (комментарий не съел код)', () => {
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'инлайн-скрипт найден');
  assert.doesNotThrow(() => new vm.Script(m[1]), 'синтаксис целого рендерера');
  assert.ok(!/; \/\/ ПД[^\n]*;/.test(html), 'нет // ПД посреди строки с кодом после');
});

test('ПY0624: мелкие удаления спрашивают до удаления, отмена ничего не удаляет', () => {
  // Исполнение настоящего каталога/гейта: тексты и отмена по каждому.
  const small = [
    'delete-watchlist-entry',
    'delete-recent-nick',
    'clear-recent-nicks',
    'delete-analytics-key',
    'delete-ai-key',
    'delete-gemini-key',
  ];
  for (const id of small) {
    const c = Pd.confirmation(id, 'Player');
    assert.ok(c && c.loss.length >= 30 && c.kept.startsWith('Не тронуты:'), id);
    const gate = Pd.createConfirmGate();
    assert.equal(gate.resolve(gate.ask(id), false).approved, false, id + ': отмена');
  }
  assert.ok(Pd.confirmation('delete-watchlist-entry', 'Player').title.includes('Player'));
  assert.ok(Pd.confirmation('delete-recent-nick', 'Player').title.includes('Player'));
  // Порядок в обработчиках: askDestructive раньше разрушающего вызова.
  const order = (marker, ask, act) => {
    const at = html.indexOf(marker);
    assert.ok(at >= 0, marker);
    const seg = html.slice(at, at + 1600);
    const a = seg.indexOf(ask);
    const b = seg.indexOf(act);
    assert.ok(a >= 0 && b > a, marker + ': подтверждение раньше удаления');
  };
  order('[data-del-watch]', "askDestructive('delete-watchlist-entry'", 'saveWatchlist(cur');
  order('[data-clear-recent]', "askDestructive('clear-recent-nicks')", 'clearRecent()');
  order('[data-del-recent]', "askDestructive('delete-recent-nick'", 'clearRecent({');
  order("case 'btnSaveAi':", "askDestructive('delete-ai-key')", 'saveSettingsChecked({aiProvider');
  order(
    "case 'btnSaveGemini':",
    "askDestructive('delete-gemini-key')",
    'saveSettingsChecked({geminiKey',
  );
  order(
    "case 'btnSaveAnalytics':",
    "askDestructive('delete-analytics-key')",
    'saveSettingsChecked({analyticsKey:k})',
  );
  order(
    "case 'btnDeleteAnalytics':",
    "askDestructive('delete-analytics-key')",
    "saveSettingsChecked({analyticsKey:''})",
  );
  // Пустое сохранение без заданного ключа не спрашивает: сторож has*Key.
  for (const guard of [
    'S.aiSettings.hasKey',
    'S.aiSettings.hasGeminiKey',
    'S.settings.hasAnalyticsKey',
  ]) {
    assert.ok(html.includes(guard), guard);
  }
});
