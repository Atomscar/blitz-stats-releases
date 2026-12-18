// pipc2-230.test.cjs — ПИПК2-230 (2.3.0): IPC как граница доверия.
// Fuzz ВСЕХ каналов реестра (tools/ipc-registry.json) против
// ipc-validate.js: прототипные имена каналов, id 0/отрицательный/строка,
// мегабайты, глубина, циклы, __proto__ в ключах, несериализуемое.
// Критерий: отказ с причиной, валидатор не бросает, прототип не отравлен.
// Плюс preload contract snapshot: любой новый ключ window.blitz без
// явного обновления снимка роняет тест; on*-подписки не отдают
// ipcRenderer. Seed фиксирован и печатается — падение воспроизводимо.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { IPC_SPECS, validateIpcPayload, checkArg } = require('../ipc-validate.js');
const registry = require('./ipc-registry.json');

const SEED = 20261212;
console.log('[ПИПК2-230] seed=' + SEED);
const ALL_CHANNELS = Object.values(registry).flat();
// BF9: invoke-реестр без push-группы main->renderer; fuzz — по всем.
const CHANNELS = [
  ...Object.entries(registry)
    .filter(([group]) => group !== 'push-main-to-renderer')
    .flatMap(([, list]) => list),
  // BF16/DU11: двунаправленные каналы в реестре только в push-группе,
  // но preload их invoke-ит.
  'open-session-tab',
  'open-tank-card',
].filter((c) => c !== 'register-drop-paths'); // Ф31: внутренний канал preload drop, не ключ api

// Валидный baseline-аргумент по спецификации (оракул — смысл типа,
// а не код валидатора): baseline обязан проходить, атаки — нет.
function validArg(spec) {
  const kind = Array.isArray(spec) ? spec[0] : spec.replace(/\?$/, '');
  switch (kind) {
    case 'bool':
      return true;
    case 'string':
      return 'x';
    case 'nickname': // FU2-230
      return 'Player_1';
    case 'pngDataUrl': // FU5-230
      return 'data:image/png;base64,iVBORw0KGgo=';
    case 'id':
      return 123;
    case 'region':
      return 'eu';
    case 'object':
      return {};
    case 'numberOrObject':
      return { percent: 42, detail: 'x' };
    case 'recordBattle':
      // ПAP-230: исход боя обязателен, {} не записывает ложное поражение.
      return { win: true };
    case 'watchlist':
      return [];
    case 'saveGoal':
      return { id: 'g1', title: 'Цель', target: 10, metric: 'battles' }; // Ф31: заголовок
    case 'dailyGoals':
      return { targetBattles: 10 };
    case 'scoutPath':
      return 'C:\\shots\\battle.png';
    case 'importText': // П23CO-HT04
      return '{"a":1}';
    case 'licensePath': // П23CO-HT05
      return 'C:\\tmp\\x.blitz-license';
    case 'recentChip': // П23CO-HT06
      return { nickname: 'Player_1', account_id: 1, region: 'eu' };
    case 'replaySelectionText': // П23CO-HT08-класс
      return '{"rows":[]}';
    case 'goalId':
    case 'battleId':
      return 'g1';
    case 'widgetShape':
      return [{ x: 0, y: 0, width: 100, height: 50 }];
    case 'vehiclesColumns':
      return ['battles', 'winrate'];
    case 'cardOpts':
      return { mode: 'copy' };
    case 'p6CardOpts':
      return { kind: 'recap', mode: 'copy' };
    case 'searchQuery':
      return 'Player_1'; // Ф31
    case 'saveSettings':
      return {};
    case 'array':
      return [];
    case 'number': {
      const rule = Array.isArray(spec) && spec[1] ? spec[1] : {};
      return rule.min != null ? rule.min : 1;
    }
    case 'scalar':
      return 1;
    case 'date':
      return '2026-01-01';
    case 'enum':
      return spec[1][0];
    default:
      return undefined;
  }
}
function baseline(channel) {
  if (channel === 'set-custom-period') return ['2026-01-01', '2026-01-02'];
  if (channel === 'copy-registry') return [{ action: 'latest' }]; // DH1009D16-ZAR02 строгий payload: действие обязательно
  if (channel === 'widget-click-diag') return [{ kind: 'click' }]; // Ф31: kind обязателен
  if (channel === 'widget-layout') return [{ action: 'get' }]; // Ф31: action обязателен
  if (channel.startsWith('widget-manual-drag-')) return [{ x: 100, y: 100, seq: 1 }]; // Ф31: точка жеста
  if (channel === 'find-in-page') return [{ text: 'танк' }]; // Ф31
  if (channel === 'ocr-economy-add') return [{ credits: '1000' }]; // Ф31
  if (channel === 'sound-cue-ack') return [{ battleId: 'b1', played: true }]; // Ф31
  if (channel === 'send-feedback') return [{ kind: 'bug', text: 'текст' }]; // Ф31
  if (channel === 'log-renderer-error') return [{ message: 'ошибка' }]; // Ф31
  const entry = IPC_SPECS[channel]; // GQ14-230: push/both несут {direction,args}
  return (Array.isArray(entry) ? entry : entry.args).map(validArg);
}
function deepObject(depth) {
  let v = { leaf: 1 };
  for (let i = 0; i < depth; i++) v = { a: v };
  return v;
}
// Яды, обязанные отклоняться на ЛЮБОЙ позиции аргумента любого канала.
function poisons() {
  const cyclic = { a: 1 };
  cyclic.self = cyclic;
  return [
    ['цикл', cyclic],
    ['глубина 30', deepObject(30)],
    ['мегабайт в объекте', { a: 'x'.repeat(1024 * 1024) }],
    ['массив 6000', new Array(6000).fill(1)],
    ['201 поле', Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['k' + i, i]))],
    ['BigInt', 10n],
    ['функция', () => 1],
    ['Symbol', Symbol('x')],
    ['NUL в объекте', { a: 'x\0y' }],
  ];
}

test('ПИПК2-230: реестр и IPC_SPECS совпадают в обе стороны', () => {
  // ПDU2-230: двунаправленные каналы стоят и в домене, и в push-группе.
  assert.deepEqual(Object.keys(IPC_SPECS).sort(), [...new Set(ALL_CHANNELS)].sort());
  assert.ok(CHANNELS.length >= 100, 'каналов подозрительно мало: ' + CHANNELS.length);
});

test('ПИПК2-230: baseline каждого канала проходит валидацию', () => {
  for (const ch of ALL_CHANNELS) {
    const res = validateIpcPayload(ch, baseline(ch));
    // GQ14-230: push main->renderer invoke'ом не вызывается.
    const isPush = !Array.isArray(IPC_SPECS[ch]) && IPC_SPECS[ch].direction === 'push';
    assert.equal(res.ok, !isPush, ch + ': ' + (res.message || ''));
  }
});

test('ПИПК2-230: лишний аргумент отклоняется на каждом канале', () => {
  for (const ch of ALL_CHANNELS) {
    const res = validateIpcPayload(ch, baseline(ch).concat(['лишний']));
    assert.equal(res.ok, false, ch + ' принял лишний аргумент');
    // GQ14-230: push invoke'ом отклоняется как unknown-channel.
    const isPush = !Array.isArray(IPC_SPECS[ch]) && IPC_SPECS[ch].direction === 'push';
    assert.equal(res.reason, isPush ? 'unknown-channel' : 'invalid-payload', ch);
  }
});

test('ПИПК2-230: яды отклоняются на каждой позиции каждого канала', () => {
  for (const ch of ALL_CHANNELS) {
    const base = baseline(ch);
    for (let i = 0; i < base.length; i++) {
      for (const [name, poison] of poisons()) {
        const args = base.slice();
        args[i] = poison;
        const res = validateIpcPayload(ch, args);
        assert.equal(res.ok, false, ch + ' арг.' + (i + 1) + ' принял: ' + name);
      }
    }
  }
});

test('ПИПК2-230: прототипные/мусорные имена каналов — unknown-channel', () => {
  const bad = [
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
    '',
    'get-state ',
    'GET-STATE',
    null,
    undefined,
    123,
    {},
    ['get-state'],
  ];
  for (const ch of bad) {
    const res = validateIpcPayload(ch, []);
    assert.equal(res.ok, false, 'канал принят: ' + String(ch));
    assert.equal(res.reason, 'unknown-channel', String(ch));
  }
});

test('ПИПК2-230: args не массив — отказ; undefined/null = нет аргументов', () => {
  for (const args of ['x', 123, {}, true]) {
    assert.equal(validateIpcPayload('get-state', args).ok, false);
  }
  assert.equal(validateIpcPayload('get-state', undefined).ok, true);
  assert.equal(validateIpcPayload('get-state', null).ok, true);
  assert.equal(validateIpcPayload('get-tank-profile', undefined).ok, false);
});

test('ПИПК2-230: id-границы ровно на пороге', () => {
  const ok = [1, 596244581, Number.MAX_SAFE_INTEGER, '1', '596244581', '9007199254740991'];
  const bad = [
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    '0',
    '01',
    ' 1',
    '1 ',
    '+1',
    '1e3',
    '9007199254740993',
    Number.MAX_SAFE_INTEGER + 1,
    true,
    null,
    {},
  ];
  for (const v of ok) assert.equal(checkArg('id', v), null, 'id ok: ' + v);
  for (const v of bad) assert.notEqual(checkArg('id', v), null, 'id bad: ' + String(v));
});

test('ПИПК2-230: размеры ровно на пороге (== проходит, +1 отказ)', () => {
  assert.equal(checkArg('string', 'x'.repeat(8192)), null);
  assert.notEqual(checkArg('string', 'x'.repeat(8193)), null);
  assert.equal(checkArg('array', new Array(5000).fill(0)), null);
  assert.notEqual(checkArg('array', new Array(5001).fill(0)), null);
  const keys200 = Object.fromEntries(Array.from({ length: 200 }, (_, i) => ['k' + i, 0]));
  const keys201 = Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['k' + i, 0]));
  assert.equal(checkArg('object', keys200), null);
  assert.notEqual(checkArg('object', keys201), null);
  assert.equal(checkArg('object', deepObject(7)), null, 'глубина на пороге');
  assert.notEqual(checkArg('object', deepObject(8)), null, 'глубина за порогом');
  assert.notEqual(checkArg('string', ''), null, 'пустая обязательная строка');
  assert.notEqual(checkArg('string', '   '), null, 'пробельная обязательная строка');
  assert.equal(checkArg('string?', ''), null, 'пустая необязательная допустима');
});

test('ПИПК2-230: числа/enum/даты — границы и мусор', () => {
  const num = ['number', { integer: true, min: 1, max: 100 }];
  assert.equal(checkArg(num, 1), null);
  assert.equal(checkArg(num, 100), null);
  assert.notEqual(checkArg(num, 0), null);
  assert.notEqual(checkArg(num, 101), null);
  assert.notEqual(checkArg(num, 1.5), null);
  assert.notEqual(checkArg(num, '50'), null);
  assert.notEqual(checkArg(num, NaN), null);
  assert.equal(checkArg(['enum', ['regular', 'rated']], 'rated'), null);
  assert.notEqual(checkArg(['enum', ['regular', 'rated']], 'RATED'), null);
  assert.equal(checkArg(['date'], '2024-02-29'), null, 'високосный день');
  assert.notEqual(checkArg(['date'], '2026-02-29'), null, 'невисокосный 29 фев');
  assert.notEqual(checkArg(['date'], '2026-13-01'), null);
  assert.notEqual(checkArg(['date'], '01.01.2026'), null);
  // Период: начало == концу и начало > конца — отказ, строго раньше — ok.
  assert.equal(validateIpcPayload('set-custom-period', ['2026-01-01', '2026-01-01']).ok, true); // ПDK3-230 (DK09): однодневный период
  assert.equal(validateIpcPayload('set-custom-period', ['2026-01-02', '2026-01-01']).ok, false);
  assert.equal(validateIpcPayload('set-custom-period', ['2026-01-01', '2026-01-02']).ok, true);
});

test('ПИПК2-230: __proto__ в payload не отравляет прототип', () => {
  const payload = JSON.parse('{"__proto__":{"polluted230":1},"a":1}');
  for (const ch of ['save-settings', 'record-battle', 'send-feedback']) {
    validateIpcPayload(ch, [payload]);
  }
  assert.equal({}.polluted230, undefined);
  assert.equal(Object.prototype.polluted230, undefined);
});

// Известный дефект (не чиним прод в этом пакете): валидатор пропускает
// ключи __proto__/constructor/prototype внутри object-payload. Если
// обработчик делает merge в обычный объект — риск отравления прототипа.
// Тест станет зелёным сам, когда валидатор начнёт их отклонять: убрать todo.
test('ПИПК2-230: валидатор отклоняет __proto__/constructor ключи', () => {
  const payload = JSON.parse('{"__proto__":{"polluted230":1}}');
  assert.equal(validateIpcPayload('save-settings', [payload]).ok, false);
  assert.equal(validateIpcPayload('save-settings', [{ constructor: { prototype: {} } }]).ok, false);
});

test('ПИПК2-230: seeded fuzz — валидатор никогда не бросает, форма ответа стабильна', () => {
  let state = SEED >>> 0;
  const rnd = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const atoms = [
    null,
    undefined,
    true,
    false,
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    '',
    'x',
    'eu',
    '2026-01-01',
    [],
    [1, [2]],
    {},
    { a: { b: 1 } },
    10n,
    'x'.repeat(9000),
  ];
  for (let iter = 0; iter < 3000; iter++) {
    const ch = ALL_CHANNELS[Math.floor(rnd() * ALL_CHANNELS.length)];
    const argc = Math.floor(rnd() * 4);
    const args = Array.from({ length: argc }, () => atoms[Math.floor(rnd() * atoms.length)]);
    const res = validateIpcPayload(ch, args);
    assert.equal(typeof res.ok, 'boolean', ch + ' iter=' + iter);
    if (!res.ok) {
      assert.ok(res.reason === 'invalid-payload' || res.reason === 'unknown-channel');
      assert.equal(typeof res.message, 'string');
      assert.ok(res.message.length > 0);
    }
  }
  assert.equal({}.polluted230, undefined);
});

// --- Preload contract snapshot -------------------------------------------
const PRELOAD_KEYS = [
  'accountCardPng',
  'activateLicense',
  'analyticsEvent',
  'applyStagedRepair',
  'battleCardPng',
  'battleToastHover',
  'cancelImportReplays', // П23S-BD09
  'checkApiKey',
  'checkIntegrity',
  'checkUpdates',
  'clanMembers',
  'clearAccount',
  'clearRecent', // DH2114-O8: очистка недавних игроков, канал clear-recent
  'clearReplays',
  'closeBattleToast',
  'closeWidgetSettings',
  'comparePlayer',
  'compareTanks',
  'copyRegistry', // Ф31: снимок догнал
  'copyWidgetStats',
  'deactivateLicense',
  'deleteAllData',
  'deleteBattleHistoryEntry', // ПDH0519-AY03
  'deleteReplayEntry', // ПDH0519-AY11
  'diagScreenshot',
  'deleteGoal',
  'discordStatus',
  'dismissWhatsNew',
  'downloadUpdate',
  'duoRefresh',
  'duoReset',
  'duoStart',
  'duoStop',
  'explainDiagnostics',
  'exportBundle',
  'exportCardPdf',
  'exportLicense',
  'exportPng',
  'exportReplaySelection', // П23CO-HT08-класс: ключ был в preload без снимка/реестра
  'exportSettings',
  'exportStats',
  'fetchClanStats',
  'fetchMedalsFull',
  'fetchWatchlistStats',
  'findInPage', // фронт L фазы 23: панель Ctrl+F, канал find-in-page
  'getBattleHistory', // Ф31
  'getDiagnostics',
  'getSessionTanks',
  'getState',
  'getTankDirectory',
  'getTankProfile',
  'getTournaments',
  'getVehicleProfile',
  'getVehicles',
  'hideWidget', // ПWMAX-230: ✕ плашки закрывает виджет в трей
  'hotkeyStatus',
  'importLicense',
  'detectReplayDir', // ПРЕП230
  'importReplays',
  'importReplaysPaths', // ПРЕП230
  'pathForFile', // ПРЕП230
  'pickReplayDir', // ПРЕП230
  'importSettings',
  'importStats',
  'loadAverages',
  'logRendererError',
  'markWhatsNewSeen',
  'moveWidgetBy', // П28KU28-KW02
  'moveWidgetNextDisplay',
  'ocrEconomyAdd',
  'onAutoRefreshDeadline',
  'onBattleToast',
  'onBattleToastReset', // П28MO28-MO01: подписка YY01 в снимке
  'onBattleToastUpdate',
  'onCelebrate',
  'onDeepLink',
  'onImportReplaysProgress', // П23S-BD09
  'onOpenSessionTab',
  'onOpenTankCard',
  'onReplayImportResult', // П23S-BD03
  'onState',
  'onStatePick', // Ф31
  'onUpdateProgress',
  'onWidgetPing',
  'onWidgetSleep',
  'onWidgetWake',
  'openErrorLog',
  'openSessionTab',
  'openTankCard',
  'openUpdateDownload',
  'openUpdaterLog',
  'openWidgetSettings',
  'p6CardPng',
  'preloadReportFailed', // HA18: акцессор провала репорта ошибки callback'а
  'previewPlayer',
  'printPage', // П25BP: снимок догнал канал П24V-1292 (реестр/спецификация/обработчик были, ключа в снимке не было)
  'quitHotkeyStatus', // DH2049-G/P6: снимок догнал существующий канал
  'recordBattle',
  'refresh',
  'refreshTaskbarIcon',
  'reloadAchievements',
  'reloadTopTanks',
  'repairIntegrity',
  'requestAiAccountAnalysis',
  'requestAiAnalysis',
  'requestAiCoach',
  'requestAiSessionAnalysis',
  'requestAiTankAnalysis', // ИИ-МАКС230: снимок догнан в пакете виджет+попап
  'resetSession',
  'resetSettings', // Ф31
  'resetWidgetPosition',
  'resetWidgetSettings',
  'runDiagnostics',
  'saveGoal',
  'saveSettings',
  'saveWatchlist',
  'searchClans',
  'searchPlayers',
  'selectAccount',
  'sendErrorReport',
  'sendFeedback',
  'sessionCardPng',
  'setBetaChannel',
  'setCustomPeriod',
  'setDailyGoals',
  'setHotkeyCapture', // П23CO-HT08: ключ был в preload без снимка/реестра
  'setMode',
  'setMuted',
  'setPeriod',
  'setRecentN',
  'setVehiclesColumns',
  'setWidgetDisplay',
  'setWidgetMode',
  'setWidgetView',
  'snapWidgetToGrid',
  'soundCueAck', // EC06-230
  'startTracking',
  'testBattlePopup',
  'toggleWidgetDock',
  'trialCheck',
  'trialStart',
  'trialStatus',
  'viewHotkeyStatus',
  'wgLogin',
  'wgLogout',
  'widgetClickDiag',
  'widgetDragEnd',
  'widgetDragStart',
  'widgetHeight',
  'widgetLayout',
  'widgetManualDragEnd', // П24X-230
  'widgetManualDragMove', // П24X-230
  'widgetManualDragStart', // П24X-230
  'widgetMenuFocus',
  'widgetPong',
  'widgetShape',
  'widgetWidth',
];
const PUSH_CHANNELS = [
  'auto-refresh-deadline',
  'battle-toast',
  'battle-toast-reset', // П28MO28-MO01
  'battle-toast-update',
  'blitz-celebrate',
  'deep-link',
  'import-replays-progress', // П23S-BD09
  'open-session-tab',
  'open-tank-card',
  'replay-import-result', // П23S-BD03
  'state',
  'update-progress',
  'widget-ping',
  'widget-sleep',
  'widget-wake',
];

function loadPreload() {
  const Module = require('node:module');
  const orig = Module._load;
  const invoked = [];
  const listened = [];
  const removed = [];
  const ipcRenderer = {
    invoke: (ch) => {
      invoked.push(ch);
      return Promise.resolve(null);
    },
    on: (ch) => {
      listened.push(ch);
    },
    removeListener: (ch) => {
      removed.push(ch);
    },
  };
  let exposedName = null;
  let api = null;
  Module._load = function (request, ...rest) {
    if (request === 'electron') {
      return {
        contextBridge: {
          exposeInMainWorld: (name, value) => {
            exposedName = name;
            api = value;
          },
        },
        ipcRenderer: ipcRenderer,
      };
    }
    return orig.call(this, request, ...rest);
  };
  try {
    delete require.cache[require.resolve('../preload.js')];
    require('../preload.js');
  } finally {
    Module._load = orig;
  }
  return { api, exposedName, invoked, listened, removed, ipcRenderer };
}

test('ПИПК2-230: preload snapshot — ключи window.blitz ровно по снимку', () => {
  const { api, exposedName } = loadPreload();
  assert.equal(exposedName, 'blitz');
  assert.deepEqual(
    Object.keys(api).sort(),
    PRELOAD_KEYS.slice().sort(),
    'новый ключ preload — обновить снимок осознанно, не молча',
  );
  for (const k of PRELOAD_KEYS) assert.equal(typeof api[k], 'function', k);
});

test('ПИПК2-230: preload invoke-каналы == реестр, push-каналы == снимок', () => {
  const { api, invoked, listened } = loadPreload();
  for (const k of PRELOAD_KEYS) api[k](() => {});
  assert.deepEqual(
    [...new Set(invoked)].sort(),
    CHANNELS.slice().sort(),
    'preload дёргает канал вне реестра или канал реестра недостижим',
  );
  assert.deepEqual([...new Set(listened)].sort(), PUSH_CHANNELS.slice().sort()); // Ф31: onStatePick слушает тот же state
});

test('ПИПК2-230: on*-подписки возвращают отписку, НЕ ipcRenderer', () => {
  const { api, removed, ipcRenderer } = loadPreload();
  for (const k of PRELOAD_KEYS.filter((x) => x.startsWith('on'))) {
    const unsub = api[k](() => {});
    assert.equal(typeof unsub, 'function', k + ' не вернула функцию отписки');
    assert.notEqual(unsub, ipcRenderer, k + ' отдала ipcRenderer наружу');
    const before = removed.length;
    unsub();
    assert.equal(removed.length, before + 1, k + ': отписка не сняла слушатель');
  }
  for (const k of PRELOAD_KEYS) assert.notEqual(api[k], ipcRenderer, k);
});

test('ПИПК2-230: preload исходник — только electron, без fs/path/child_process', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  const requires = [...src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(requires, ['electron']);
  assert.equal(src.includes('exposeInMainWorld'), true);
});

test('Ф51-A buyer #40: total/truncated на массиве в push зелёные, опасное красное', () => {
  const { validatePushPayload } = require('../ipc-validate.js');
  const okArr = [{ battles: 1 }];
  okArr.total = 40;
  okArr.truncated = true;
  assert.equal(validatePushPayload('state', [{ archive: okArr }]).ok, true);
  assert.equal(
    validatePushPayload('state', [{ archive: [1], archiveTotal: 40, archiveTruncated: true }]).ok,
    true,
  );
  const bad = (mutate) => {
    const arr = [1];
    mutate(arr);
    return validatePushPayload('state', [{ archive: arr }]).ok;
  };
  assert.equal(
    bad((a) => {
      a.evil = 'x';
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.total = '40';
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.total = -1;
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.total = 1e308;
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.total = () => 1;
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.total = { deep: 'x'.repeat(100000) };
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.truncated = 'yes';
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.constructor = {};
    }),
    false,
  );
  assert.equal(
    bad((a) => {
      a.prototype = {};
    }),
    false,
  );
  assert.equal(
    bad((a) => Object.defineProperty(a, '__proto__', { value: { polluted: 1 }, enumerable: true })),
    false,
  );
  assert.equal({}.polluted, undefined);
  assert.equal(
    bad((a) => {
      a[Symbol('s')] = 1;
    }),
    false,
  );
  assert.equal(
    bad((a) => Object.defineProperty(a, 'total', { get: () => 40, enumerable: true })),
    false,
  );
  assert.equal(
    bad((a) => Object.defineProperty(a, 'total', { value: 40, enumerable: false })),
    false,
  );
  // Invoke-путь строгий: total на массиве аргумента не проходит.
  const { payloadBudgetError } = require('../ipc-payload-budget.js');
  const inv = [1];
  inv.total = 40;
  assert.notEqual(payloadBudgetError({ archive: inv }), null);
  assert.equal(payloadBudgetError({ archive: inv }, { relaxed: true }), null);
});
