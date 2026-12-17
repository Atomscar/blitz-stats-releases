// phase24-frontAT.test.cjs — фаза 24, фронт AT: ремонт DH1704
// LG/LH/LI (27 дефектов). Значения известные; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const main = read(path.join(ROOT, 'main.js'));
const toast = read(path.join(ROOT, 'renderer/toast.html'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

test('LG01/LG02/LG04: агрегат main, фокус-пауза, TTL очереди', () => {
  assert.ok(main.includes('sesWinrateBefore: toastQueuedData.sesWinrateBefore'));
  assert.ok(main.includes('tank: null, tankId: null, win: null, record: false'));
  assert.ok(main.includes('toastFocused') && main.includes("kind === 'focus'"));
  assert.ok(toast.includes("battleToastHover(true, 'focus')"));
  assert.ok(main.includes('toastQueuedAt') && main.includes('Date.now() - toastQueuedAt > 60000'));
});

test('LG03: рост площади другого монитора не уводит виджет за экран', () => {
  const WidgetUx = require(path.join(ROOT, 'widget-ux230.js'));
  const MainCore = require(path.join(ROOT, 'main-core230.js'));
  const displays = [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    },
  ];
  let moved = null;
  const state = {
    id: '',
    shrunkPos: { x: 3000, y: 100 },
    shrunkClamped: { x: 1000, y: 100 },
    shrunkArea: 1000000,
  };
  WidgetUx.ensureWidgetVisible({
    screen: { getAllDisplays: () => displays },
    widgetWin: {
      isDestroyed: () => false,
      getBounds: () => ({ x: 1000, y: 100, width: 480, height: 200 }),
    },
    state,
    posByDisplay: {},
    prefDisplayId: '',
    clampNearest: MainCore.clampWidgetPosNearest,
    moveProgrammatic: (x, y) => {
      moved = { x, y };
    },
    setPos: () => {},
    save: () => {},
    reason: 'unit',
    note: () => {},
    log: () => {},
  });
  assert.equal(moved, null);
  assert.ok(state.shrunkPos); // displaced-состояние не потеряно
});

test('LG05/LG06: настройки на дисплее виджета, живое применение попапа', () => {
  const fn = main.slice(
    main.indexOf('function createWidgetSettingsWindow()'),
    main.indexOf('// ---------- Battle toast'),
  );
  assert.ok(/widgetWin[\s\S]{0,200}getDisplayMatching/.test(fn));
  assert.ok(fn.includes('setBounds'));
  const seg = main.slice(
    main.indexOf('// П23BV-GP09: выключение прячет'),
    main.indexOf('// 2.2.6: Discord'),
  );
  assert.ok(!seg.includes('toastCurrentBattleId != null'));
  assert.ok(seg.includes('shouldShowPopup') && seg.includes('toastPos()'));
});

test('LH01/LH02/LH04: журнал ремонта, build-понижение, кап marker', () => {
  const Core = require(path.join(ROOT, 'update-attempts-core230.js'));
  const Attempts = require(path.join(ROOT, 'update-attempts230.js'));
  const base = {
    attemptId: 'attempt123',
    startedAt: Date.now() - 1000,
    updatedAt: Date.now(),
    phase: 'completed',
    outcome: 'completed',
    installKind: 'full',
    installerPhase: 'completed',
    installerExitCode: 0,
    signatureOk: true,
    integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false }, // П24BM-NM03
  };
  assert.equal(
    Core.normalizeAttempt({ ...base, fromVersion: '2.3.0', toVersion: '2.3.0' }).outcome,
    'completed',
  );
  assert.notEqual(
    Core.normalizeAttempt({ ...base, fromVersion: '2.3.1', toVersion: '2.3.0+build' }).outcome,
    'completed',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'at-marker-'));
  try {
    const marker = {
      schemaVersion: 1,
      attemptId: 'attempt123',
      toVersion: '2.3.0',
      phase: 'completed',
      exitCode: 0,
      pad: 'x'.repeat(2 * 1024 * 1024),
    };
    fs.writeFileSync(path.join(dir, Core.markerFileName('attempt123')), JSON.stringify(marker));
    const rec = Attempts.createRecorder({ journal: null, installDir: dir });
    assert.equal(rec.readMarker({ attemptId: 'attempt123', toVersion: '2.3.0' }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LH05-LH11: порядок клика, web-канал, staging, повторы, .EXE', () => {
  const seg = main.slice(main.indexOf('async function downloadAndInstallUpdateInner()'));
  assert.ok(
    seg.indexOf('if (installLaunched) return { ok: true') <
      seg.indexOf("recordUpdateAttempt({ phase: 'checking'"),
  );
  const Ota = require(path.join(ROOT, 'ota-max230.js'));
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: 1e2\n').kind, 'valid');
  assert.equal(Ota.stagingFromYmlText('stagingPercentage: 50.5\n').kind, 'invalid');
  assert.equal(Ota.downloadErrorRetryable({ statusCode: 425, message: 'Too Early' }), true);
  assert.equal(Ota.downloadErrorRetryable({ statusCode: 503, message: 'signature pending' }), true);
  assert.equal(Ota.downloadErrorRetryable({ statusCode: 404, message: 'not found' }), false);
  assert.equal(
    Ota.channelAssetMatchesVersion(
      'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.EXE',
      '2.3.0',
    ),
    true,
  );
  assert.ok(webBlitz.includes("v.tag !== 'v' + coreVerZFS")); // Ф31: ядро версии
});

test('LI01/LI02/LI03: направление, абсолютные исходы, общие фразы', () => {
  const Pm228 = require(path.join(ROOT, 'pm228.js'));
  const prompt =
    'Данные: ФАКТ: сессия_боёв=10; сессия_побед=6; сессия_поражений=3; ' +
    'сессия_средний_урон=2000; сессия_винрейт=60. Карьера: винрейт 61,95%, средний урон 1841. ' +
    'Сессия: боёв 10, винрейт 60%, средний урон 2000. Отвечай по-русски.';
  assert.equal(
    Pm228.validateAiLongText(
      'Сессия сильнее карьеры, держи темп среднего урона сессии 2000 и позицию, винрейт сессии 60% при 10 боях сессии.',
      prompt,
      'ru',
    ).ok,
    false,
  );
  assert.equal(
    Pm228.validateAiLongText(
      'Ты выиграл все бои сессии при среднем уроне сессии 2000 и винрейте сессии 60%, держи первую линию.',
      prompt,
      'ru',
    ).ok,
    false,
  );
  assert.equal(
    Pm228.validateAiLongText(
      'Винрейт сессии 60% ниже карьерного 61,95%, средний урон сессии 2000 выше карьерного 1841 при 10 боях сессии, держи первую линию и темп.',
      prompt,
      'ru',
    ).ok,
    true,
  );
});

test('LI04: cleanAiText снимает спойлер/цитату/таблицу/курсив/сноску', () => {
  const core4 = read(path.join(ROOT, 'main-core4-230.js'));
  const src = core4.slice(core4.indexOf('function cleanAiText'), core4.indexOf('// KP03'));
  const clean = new Function(src + '; return cleanAiText;')();
  assert.equal(clean('||спойлер|| средний урон 2000'), 'спойлер средний урон 2000');
  assert.equal(clean('> цитата средний урон 2000'), 'цитата средний урон 2000');
  assert.equal(clean('| урон | 2000 |'), 'урон 2000');
  assert.equal(clean('_курсив_ средний урон 2000'), 'курсив средний урон 2000');
  assert.equal(clean('[текст][1] средний урон 2000'), 'текст средний урон 2000');
  assert.equal(clean('Совет **жир** 2000'), 'Совет жир 2000');
});

test('LI05/LI06: шлюз 402 и breaker web', () => {
  assert.ok(main.includes('const cappedSec = noteGatewayRetry(body)'));
  assert.ok(webBlitz.includes('aiChainBreaker') && webBlitz.includes('aiChainStepWeb'));
  assert.ok(webBlitz.includes('res.status === 401 || res.status === 403')); // Ф31: шлюз 401/403
  assert.ok(read(path.join(ROOT, 'section-p6-main.js')).includes('402'));
});

test('LI07/LI08/LI11: очереди, подписи кэшей, неизвестный урон', () => {
  const reset = main.slice(
    main.indexOf('function resetAiSessionWatcher()'),
    main.indexOf('let aiSessionEventQueue'),
  );
  assert.ok(
    reset.includes('aiSessionEventQueue') &&
      reset.includes('aiAnalyzeQueue') &&
      reset.includes('clearTimeout'),
  );
  assert.ok(main.includes('aiCoachContentSig()') && webBlitz.includes('aiCoachContentSigWeb()'));
  assert.ok(main.includes("(sesNow.damage != null ? sesNow.damage : '—')"));
});

test('LI09/LI10: watcher разворот/серия, runChain таймаут и след', async () => {
  const AiMax = require(path.join(ROOT, 'ai-max230.js'));
  let t = 0;
  const w = AiMax.createSessionWatcher({ cooldownMs: 120000, now: () => t });
  const kinds = [];
  [
    true,
    true,
    true,
    true,
    true,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    true,
  ].forEach((win, i) => {
    t = i * 1000;
    for (const e of w.observe({ id: i + 1, win, tank: 'T' }))
      if (e.kind === 'trend') kinds.push(e.direction);
  });
  assert.deepEqual(kinds, ['down', 'up']);
  let cont = true;
  const res = await AiMax.runChain(
    [
      {
        id: 'gemini',
        run: async () => {
          cont = false;
          throw Object.assign(new Error('x'), { reason: 'network' });
        },
      },
      { id: 'pollinations', run: async () => 'текст' },
      { id: 'gateway', run: async () => 'текст' },
      { id: 'local', run: async () => 'локальный разбор по правилам с цифрой 2000' },
    ],
    { shouldContinue: () => cont, deadlineMs: 5000 },
  );
  assert.equal(res.attempts.length, 4);
});

test('seeded negative: заведомо неверное ожидание честно падает', () => {
  const Ota = require(path.join(ROOT, 'ota-max230.js'));
  assert.throws(() => assert.equal(Ota.compareVersions('2.2.9', '2.3.0') > 0, true));
});
