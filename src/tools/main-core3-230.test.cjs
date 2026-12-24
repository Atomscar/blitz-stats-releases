// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
// main-core3-230.test.cjs — распил main.js порция 3 (2.3.0,
// 13 Dec 2026): чистые функции/константы дословно в
// main-core3-230.js (385 строк, 31600 байт), main 17467 -> 17107,
// cap ratchet снижен до факта. Чистых на ~500 строк не набралось:
// честно 356 строк блоков — остальное в main либо Electron/store/
// окна, либо OTA/isTestMode/apiHost/wgBase (не тронуты), либо
// ленивые модули (AiMax230/WgAccuracy), чья загрузка на старте
// ломала бы lazy, либо integrityRuntime (ремонт/OTA-смежное).
// Известные значения ниже сняты с исходного main.js до выноса
// (golden-батарея до/после идентична, sha256 ec5a1f34…).
// Свежий store не нужен: модуль без Electron/store/окон.
// Запуск: node --test tools/main-core3-230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const M = require('../main-core3-230.js');
const ROOT = path.join(__dirname, '..');

test('main-core3-230: константы порции 3', () => {
  assert.deepEqual(M.REGIONS, { eu: 'EU', na: 'NA', asia: 'Asia' });
  assert.equal(M.KEY_ENC_PREFIX, 'enc:v1:');
  assert.equal(M.STORE_SIZE_LIMIT_BYTES, 8388608);
  assert.equal(M.STORE_WRITE_DEBOUNCE_MS, 500);
  assert.deepEqual(M.WIDGET_STATS_DEFAULT, {
    winrate: true,
    damage: true,
    battles: true,
    survival: false,
  });
  assert.equal(M.DIAG_INTERVAL_MS, 300000);
  assert.equal(M.CONSENT_VERSION, '1.3');
  assert.equal(M.TRIAL_DAYS, 3);
  assert.equal(M.LICENSE_VALIDATE_INTERVAL_MS, 300000);
  assert.equal(M.API_REFRESH_MS, 1000);
  assert.deepEqual(M.REFRESH_INTERVALS, [1000, 5000, 30000, 60000, 120000, 300000, 0]);
  assert.equal(M.WG_MAX_PER_SEC, 10);
  assert.equal(M.WG_AUTH_APP_ID, '');
  assert.deepEqual([M.TOAST_W, M.TOAST_H], [452, 292]);
  assert.equal(M.ERROR_LOG_MAX_BYTES, 204800);
  assert.equal(M.OFFLINE_THEME_VALUES.length, 21);
  assert.equal(M.OFFLINE_THEME_VALUES[0], 'emblem');
  assert.ok(M.TANK_STATS_FIELDS_FULL.startsWith('tank_id,battle_life_time,last_battle_time,'));
  assert.equal(
    M.TANK_STATS_FIELDS_MIN,
    'tank_id,mark_of_mastery,all.battles,all.wins,all.damage_dealt',
  );
  assert.equal(M.startHidden, false);
  assert.equal(typeof M.protoArgs, 'undefined');
});

test('main-core3-230: хосты, URL-гейт, ключ, виджет', () => {
  assert.deepEqual(
    ['na', 'asia', 'eu', 'xx'].map((r) => M.wotApiHost(r)),
    // DH1106D16-ZBM07: неизвестный регион — null, не молча EU.
    ['api.worldoftanks.com', 'api.worldoftanks.asia', 'api.worldoftanks.eu', null],
  );
  assert.deepEqual(
    [
      'https://api.wotblitz.eu/x',
      'https://api.wotblitz.ru/x',
      'https://sub.worldoftanks.com/',
      'https://evilwotblitz.eu/',
      'https://wotblitz.eu/',
      'junk',
      null,
    ].map((u) => M.isWgUrl(u)),
    // П23BF-FC05: точный api-хост как web/system, включая .ru.
    [true, true, false, false, false, false, false],
  );
  const KL = require('../key-layout.js');
  const validKey = 'ABCDEFGHJKMN' + KL.keyChecksum('ABCDEFGHJKMN');
  assert.deepEqual(M.validateKeyFormat(validKey), {
    ok: true,
    key: 'ABCD-EFGH-JKMN-PGJM',
    layoutFixed: false,
    message: '',
  });
  assert.equal(M.validateKeyFormat('AAAA-BBBB-CCCC-DDDD').ok, false);
  assert.equal(M.widgetWidth(), 480);
  assert.equal(M.diagEndpointSet(), true);
  // DL04-230: mapped-hex loopback и секреты — не приёмник отчётов.
  assert.equal(M.diagEndpointSet('https://[::ffff:127.0.0.1]/report'), false);
  assert.equal(M.diagEndpointSet('https://[::ffff:7f00:1]/report'), false);
  assert.equal(M.diagEndpointSet('https://[::ffff:8.8.8.8]/report'), true);
  assert.equal(M.diagEndpointSet('https://127.0.0.1.nip.io/report'), false);
  assert.equal(M.diagEndpointSet('http://example.com/report'), false);
  assert.equal(M.diagEndpointSet('https://user:pass@example.com/report'), false);
  assert.equal(M.diagEndpointSet('https://example.com/report?token=x'), false);
  assert.equal(M.diagEndpointSet('__ERROR_REPORT_URL__'), false);
  assert.equal(M.isPortableExe(), false);
  assert.equal(M.cleanTankNameForPrompt('ИС-7'), 'ИС-7');
  assert.equal(M.cleanTankNameForPrompt(''), null);
  assert.ok(M.safeTankCompareAttribution().startsWith('ТТХ: базовые значения'));
  assert.equal(M.aiTextValid('Короткий текст.', 'промпт'), false);
  assert.equal(M.aiStepError('r1', 'msg').reason, 'r1');
  assert.equal(M.aiStepError('r2').message, 'r2');
});

test('main-core3-230: aiChainFailure — все причины', () => {
  const reasons = ['invalid-numbers', 'limit', 'bad-key', 'rate-limit', 'cooldown', 'no-key'];
  for (const r of reasons) {
    const f = M.aiChainFailure({ attempts: [{ reason: r, status: 'skip' }], failureSummary: 'S' });
    assert.equal(f.reason, r);
    assert.ok(f.message.endsWith('Цепочка: S.'));
  }
  assert.deepEqual(M.aiChainFailure(null), {
    reason: 'network',
    message: 'Внешний ИИ недоступен по всей цепочке (нет ответа) — показан локальный разбор.',
  });
});

test('main-core3-230: tankStatsEntry — известные значения', () => {
  assert.deepEqual(
    M.tankStatsEntry({
      all: {
        battles: 100,
        wins: 62,
        losses: 37,
        damage_dealt: 184100,
        damage_received: 150000,
        frags: 120,
        survived_battles: 45,
        win_and_survived: 30,
        shots: 1000,
        hits: 830,
        xp: 80000,
        capture_points: 50,
        dropped_capture_points: 40,
        spotted: 90,
      },
      last_battle_time: 1700000000,
      mark_of_mastery: 4,
    }),
    {
      battles: 100,
      wins: 62,
      damage: 184100,
      losses: 37,
      damageReceived: 150000,
      frags: 120,
      survived: 45,
      winSurvived: 30,
      shots: 1000,
      hits: 830,
      xp: 80000,
      capture: 50,
      droppedCapture: 40,
      spotted: 90,
      battleTime: undefined,
      lastBattleTime: 1700000000,
      mastery: 4,
    },
  );
  // П27EX-VP06: отсутствующие бои/победы/урон — null («—»), не 0.
  assert.deepEqual(M.tankStatsEntry(null), {
    battles: null,
    wins: null,
    damage: null,
    losses: undefined,
    damageReceived: undefined,
    frags: undefined,
    survived: undefined,
    winSurvived: undefined,
    shots: undefined,
    hits: undefined,
    xp: undefined,
    capture: undefined,
    droppedCapture: undefined,
    spotted: undefined,
    battleTime: undefined,
    lastBattleTime: null,
    mastery: null,
  });
  const weird = M.tankStatsEntry({
    all: { battles: '12', wins: -1, damage_dealt: 1.5 },
    mark_of_mastery: '3',
    last_battle_time: 99999999999,
  });
  assert.deepEqual(
    [weird.battles, weird.wins, weird.damage, weird.mastery, weird.lastBattleTime],
    [12, null, null, 3, null], // битые wins/damage — null, не 0 (VP06)
  );
});

test('main-core3-230: machineId, классы/камуфляж танков', () => {
  assert.match(M.machineId(), /^[0-9a-f]{16}$/);
  assert.equal(M.machineId(), M.machineId());
  assert.match(M.machineIdStable(), /^[0-9a-f]{16}$/);
  assert.equal(M.machineIdStable(), M.machineIdStable());
  const classes = M.tankClasses();
  assert.equal(Object.keys(classes).length, 742);
  assert.equal(classes['1'], 'mediumTank');
  // KQ14-230: наружу копия кэша, не сам кэш (как tankCamo) —
  // identity не обещана, содержимое то же, а мутация выданной
  // копии кэш процесса не отравляет.
  const again = M.tankClasses();
  assert.notEqual(again, classes);
  assert.deepEqual(again, classes);
  again['1'] = 'heavyTank';
  again['999999'] = 'lightTank';
  delete again['17'];
  const after = M.tankClasses();
  assert.equal(after['1'], 'mediumTank');
  assert.equal(after['999999'], undefined);
  assert.equal(after['17'], 'mediumTank');
  assert.equal(Object.keys(after).length, 742);
  assert.equal(Object.keys(M.tankCamo()).length, 742);
});

test('main-core3-230: guardedDialog, wgRateGate, deferred, noteRecovery', async () => {
  assert.deepEqual(await M.guardedDialog(async () => ({ canceled: false, filePaths: ['a'] })), {
    canceled: false,
    filePaths: ['a'],
  });
  let release;
  const first = M.guardedDialog(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  assert.deepEqual(await M.guardedDialog(async () => ({ canceled: false })), {
    canceled: true,
    filePaths: [],
    reason: 'dialog-in-flight',
  });
  release({ canceled: false, filePaths: [] });
  assert.deepEqual(await first, { canceled: false, filePaths: [] });

  assert.equal(await M.wgRateGate(0), true);
  assert.equal(M.WG_REQ_TIMES.length, 1);
  assert.equal(await M.wgRateGate(Date.now() - 1), false);

  const order = [];
  M.deferAfterShow(() => order.push(1));
  M.deferAfterShow(() => order.push(2));
  M.flushDeferredAfterShow();
  M.deferAfterShow(() => order.push(3));
  M.flushDeferredAfterShow();
  assert.deepEqual(order, [1, 2, 3]);

  const before = M.recoveryNotices.length;
  M.noteRecovery('store-bak');
  M.noteRecovery('store-bak');
  M.noteRecovery('nope');
  assert.equal(M.recoveryNotices.length, before + 1);
  assert.equal(
    M.recoveryNotices[M.recoveryNotices.length - 1],
    'Файл настроек был повреждён — восстановили из резервной копии.',
  );
});

test('main-core3-230: состояние, мониторы, runCmdLogged', async () => {
  assert.deepEqual(M.widgetAutoCompact, {
    gameRunning: false,
    active: false,
    override: false,
    prevSize: null,
  });
  assert.deepEqual(M.diagRuntime.counters, { battlesSeen: 0, refreshes: 0, errors: 0 });
  assert.equal(typeof M.eventOrderMonitor.observe, 'function');
  assert.equal(typeof M.inputJournal.record, 'function');
  assert.equal(typeof M.errorLogSuppressor.consider, 'function');
  assert.deepEqual(Object.keys(M.eventLoopDelaySummary()).sort(), [
    'maxMs',
    'p50Ms',
    'p99Ms',
    'windowMs', // окно гистограммы — часть сводки
  ]);
  M.perfMark('ipc:core3-test');
  assert.equal(require('node:perf_hooks').performance.getEntriesByName('ipc:core3-test').length, 1);
  M.stopWidgetHeartbeat();
  assert.equal(M.widgetRecovery.heartbeatTimer, null);
  assert.equal(typeof M.atomicFallbackLog('store.json'), 'function');
  const auto = M.autostartExe();
  assert.deepEqual(Object.keys(auto).sort(), ['hint', 'path', 'source']);
  // BX20: пустой скрипт дочернего node сам завершается с кодом 0;
  // литеральный выход процесса в тестах запрещён (false-green guard).
  assert.deepEqual(await M.runCmdLogged(process.execPath, ['-e', ''], 30000), { // пакет L: спавн node под coverage дольше 5с
    ok: true,
    code: 0,
  });
  const bad = await M.runCmdLogged('/nonexistent-xyz-cmd', [], 5000);
  assert.equal(bad.ok, false);
  assert.ok(String(bad.code).startsWith('spawn-error:'));
});

test('main-core3-230: регистрация — build.files/asar/startup/catch, main требует модуль', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = pkg.build.files;
  assert.ok(files.includes('main-core3-230.js'), 'нет в build.files');
  assert.equal(
    files.indexOf('main-core3-230.js'),
    files.indexOf('main-core2-230.js') + 1,
    'не сразу после main-core2-230.js в build.files',
  );
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  const rows = ordering.split('\n');
  assert.equal(
    rows.indexOf('main-core3-230.js'),
    rows.indexOf('main-core2-230.js') + 1,
    'не сразу после main-core2-230.js в asar-ordering.txt',
  );
  const Startup = require('../startup230.js');
  assert.equal(
    Startup.ASAR_ORDERING.indexOf('main-core3-230.js'),
    Startup.ASAR_ORDERING.indexOf('main-core2-230.js') + 1,
    'не сразу после main-core2-230.js в startup230',
  );
  assert.equal(Startup.renderAsarOrdering(), ordering, 'asar-списки разошлись');
  const catchBase = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBase.files['main-core3-230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.equal(ratchet.grandfathered['main.js'], capFor('main.js'), 'cap main из baseline'); // фаза32
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./main-core3-230.js')"), 'main не требует модуль');
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main вырос сверх ' + capFor('main.js') + ' строк');
  assert.equal((main.match(/ipcMain\.handle/g) || []).length, 137, 'IPC handle count изменился'); // фаза32: 135 каналов в IPC_SPECS +2 обёртка // +find-in-page фронт L, +delete-replay-entry/+delete-battle-history-entry параллельный фронт, +cancel-import-replays фронт S П23S-BD09
  const core = fs.readFileSync(path.join(ROOT, 'main-core3-230.js'), 'utf8');
  assert.ok(core.split('\n').length - 1 <= capFor('main-core3-230.js', 550), 'модуль сверх cap'); // фаза32
  assert.ok(Buffer.byteLength(core) <= byteCapFor('main-core3-230.js'), 'модуль сверх byteCap'); // фаза32
});
