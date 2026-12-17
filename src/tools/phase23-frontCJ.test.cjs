// phase23-frontCJ.test.cjs — ремонт DH1326-HF/HG/HH (фаза 23, фронт CJ).
// 22 дефекта поименно: HF01–HF08, HG01–HG07, HH01–HH07. Proof-файлы
// hidden_files/test-frontDH-{HF,HG,HH}-1326-230.js — полный набор
// утверждений; здесь unit-закрепление классов в дереве exe (+web чтение).
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const EXE = path.join(__dirname, '..');
const WEB = path.join(os.homedir(), 'workspace/blitz-stats-web');
const Pm = require('../pm228.js');
const PS = require('../ps228.js');
const PT = require('../period-tanks230.js');
const UA = require('../update-attempts230.js');
const D = require('../diagnostics.js');
const pmCore = require('../pm228-core.js');
const core = require('../main-core230.js');
const pd = require('../renderer/pd228.js');

function slice(file, a, b) {
  const s = fs.readFileSync(file, 'utf8');
  const i = s.indexOf(a);
  const j = s.indexOf(b, i);
  assert.ok(i >= 0 && j > i, 'фрагмент ' + a);
  return s.slice(i, j);
}
function exeSession(store) {
  const code = slice(
    path.join(EXE, 'main.js'),
    'function sessionStats()',
    '\nfunction dailyProgress()',
  );
  return new Function(
    'store',
    'Pm228',
    'saveStore',
    'sessionMetricBase',
    code + ';return sessionStats;',
  )(
    store,
    Pm,
    () => {},
    () => ({}),
  )();
}
function webSession(store) {
  const code = slice(
    path.join(WEB, 'web-blitz.js'),
    'function sessionStats()',
    '// ---------- База дня',
  );
  // Ф31: sessionStats зовёт honestPctWeb/honestRatio2Web из того же файла.
  const helpers =
    slice(path.join(WEB, 'web-blitz.js'), 'function honestPctWeb', '// ПDH1049D15-YR06') +
    slice(path.join(WEB, 'web-blitz.js'), 'function honestRatio2Web', 'function compareVersions');
  return new Function('store', 'saveStore', helpers + code + ';return sessionStats;')(
    store,
    () => {},
  )();
}
const career102 = { regularBattles: 102, wins: 51, damageDealt: 204000 };

test('HF01-HF03: сессия не смешивает источники, частичная база и журнал 0 боёв — «—»', () => {
  const mixed = exeSession({
    session: {
      battles: 10,
      wins: 9,
      damage: 30000,
      baseBattles: 100,
      baseWins: 50,
      baseDamage: 200000,
    },
    career: { ...career102 },
    account: { account_id: 1 },
    settings: {},
  });
  assert.equal(mixed.contradiction, true);
  assert.equal(mixed.winrate, null);
  assert.equal(mixed.avgDamage, null);
  const partial = () => ({
    session: { battles: 0, wins: 0, damage: 0, baseBattles: 100, baseWins: null, baseDamage: null },
    career: { ...career102 },
    account: { account_id: 1 },
    settings: {},
  });
  assert.equal(webSession(partial()).wins, null);
  assert.equal(webSession(partial()).damage, null);
  assert.equal(exeSession(partial()).winrate, null);
  assert.equal(exeSession(partial()).avgDamage, null);
  const stale0 = () => ({
    session: {
      battles: 0,
      wins: 9,
      damage: 30000,
      baseBattles: 100,
      baseWins: 50,
      baseDamage: 200000,
    },
    career: { ...career102 },
    account: { account_id: 1 },
    settings: {},
  });
  assert.equal(webSession(stale0()).wins, null);
  assert.equal(exeSession(stale0()).avgDamage, null);
  // Контроль целого: согласованная сессия прежняя.
  const ok = exeSession({
    session: {
      battles: 2,
      wins: 1,
      damage: 4000,
      baseBattles: 100,
      baseWins: 50,
      baseDamage: 200000,
    },
    career: { ...career102 },
    account: { account_id: 1 },
    settings: {},
  });
  assert.deepEqual([ok.battles, ok.winrate, ok.avgDamage], [2, 50, 2000]);
});

test('HF04-HF06: период без базы, невозможная база дня, склейка конца дня', () => {
  const noBase = PT.perTankPeriod(
    { '2026-11-14': { 2: { b: 100, w: 50, d: 200000 } } },
    [{ tankId: 1, name: 'A', battles: 500, wins: 250, damageTotal: 1000000 }],
    30,
    '2026-12-14',
  );
  assert.equal(noBase.rows.length, 0);
  const badBase = PS.ensureDailyBase(
    {
      date: '2026-12-14',
      accountId: 1,
      battles: 100,
      wins: 50,
      damage: 200000,
      survived: 999,
      shots: 10,
      hits: 999,
    },
    { regularBattles: 105, wins: 53, damageDealt: 210000, survived: 1000, shots: 20, hits: 1000 },
    '2026-12-14',
    1,
    {},
  );
  assert.equal(badBase.base.survived, null);
  assert.equal(badBase.base.hits, null);
  assert.equal(badBase.base.battles, 100); // день не потерян пересевом
  const merged = PS.mergeDay(
    {
      date: '2026-12-13',
      regularBattles: 100,
      wins: 50,
      damageDealt: 200000,
      kind: 'start',
      accountId: 1,
      shots: 10,
      hits: 10,
      endBattles: 100,
      endWins: 50,
      endDamage: 200000,
      endShots: 10,
      endHits: 10,
    },
    {
      date: '2026-12-13',
      regularBattles: 100,
      wins: 50,
      damageDealt: 200000,
      kind: 'start',
      accountId: 1,
      shots: 100,
      hits: 0,
      endBattles: 101,
      endWins: 50,
      endDamage: 202000,
      endShots: 100,
      endHits: 0,
    },
  );
  assert.equal(merged.endHits, null);
  assert.equal(merged.endShots, null);
});

test('HF07-HF08: epoch-секунды web не стирают сессию; покрытие трекинга по полям', () => {
  const code = slice(
    path.join(WEB, 'web-blitz.js'),
    'function sessionResetDayKeyWeb',
    '\nfunction getState()',
  );
  const store = {
    session: { startedAt: Math.floor(Date.now() / 1000), battles: 3 },
    sessionBattles: [{ tank: 'A' }],
    career: { regularBattles: 103, wins: 52, damageDealt: 206000 },
    settings: { sessionAutoResetHour: 6 },
  };
  const reset = new Function(
    'store',
    'saveStore',
    'captureSessionTanksBase',
    'sessionTanksView',
    'sessionTanksError',
    'lastSessionTanksFetch',
    code + ';return maybeResetSessionOnGameDayChange;',
  )(
    store,
    () => {},
    () => {},
    null,
    null,
    0,
  )();
  assert.equal(reset, false);
  assert.equal(store.session.battles, 3);
  const main = fs.readFileSync(path.join(EXE, 'main.js'), 'utf8');
  assert.match(main, /statsCoverage\[k\] = \(statsCoverage\[k\] \|\| 0\) \+ b/);
  assert.match(
    main,
    /statsCoverage\[k\] \|\| 0\) !== totalStats\.statsBattles\) delete totalStats\[k\]/,
  );
});

test('HG01-HG02: журнал completed противоречит доказательствам — не полная успешная', () => {
  const now = Date.now();
  const last = (patch) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-hg-'));
    const file = path.join(dir, 'update-attempts.json');
    const attempt = Object.assign(
      {
        attemptId: 'attempt-abcdef0123456789',
        fromVersion: '2.2.9',
        toVersion: '2.3.0',
        mode: 'full',
        phase: 'completed',
        outcome: 'completed',
        installKind: 'full',
        startedAt: now - 1000,
        updatedAt: now,
        finishedAt: now,
        // П24BM-NM03: контроль полной успешной — с маркером и целостностью.
        installerPhase: 'completed',
        installerExitCode: 0,
        signatureOk: true, // Ф31: доказательство completed поименно
        integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false },
        events: [{ phase: 'completed', at: now }],
      },
      patch,
    );
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, attempts: [attempt] }));
    return UA.createJournal({ filePath: file }).lastAttempt();
  };
  assert.match(UA.summaryText(last({})), /полная успешная/); // контроль
  for (const patch of [
    { installKind: 'partial' },
    { installKind: 'not-installed' },
    { installKind: 'unknown' },
    { installerExitCode: 1 },
    { installerPhase: 'failed' },
    { phase: 'checking' },
  ]) {
    const a = last(patch);
    assert.ok(
      !(a.outcome === 'completed' && /полная успешная/.test(UA.summaryText(a))),
      JSON.stringify(patch),
    );
  }
});

test('HG03-HG07: канал exe/web структурно, ассеты целиком, офлайн не пуст, ack чист', async () => {
  const sha = 'A'.repeat(86) + '==';
  const goodUrl =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe';
  const yml = (url, extra) =>
    'version: 2.3.0\nfiles:\n  - url: ' + url + '\n    sha512: ' + sha + '\n' + (extra || '');
  const exeChannel = async (text) => {
    const r = await D.runDiagnostics({
      updateBaseUrl: 'https://example.test/ch',
      updateState: () => ({
        version: '2.3.0',
        channel: 'stable',
        availableVersion: '2.3.0',
        signatureOk: true,
        deltaAvailable: true,
        resumeAvailable: true,
        fallbackFull: true,
        lastCheckAt: new Date().toISOString(),
        lastAttempt: null,
      }),
      fetchText: async (u) =>
        u.endsWith('.sig') ? { ok: true, status: 200, text: sha } : { ok: true, status: 200, text },
    });
    return (r.checks || r).find((c) => c.id === 'update-channel');
  };
  assert.equal((await exeChannel(yml(goodUrl))).status, 'ok');
  assert.notEqual((await exeChannel('version: 2.3.0\n')).status, 'ok');
  assert.notEqual((await exeChannel(yml(goodUrl, 'stagingPercentage: 0\n'))).status, 'ok');
  const W = require(path.join(WEB, 'diagnostics-web.js'));
  const fetchBody = (body) => async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'text/yaml' },
    text: async () => body,
  });
  assert.equal((await W.checkUpdateChannel(fetchBody(yml(goodUrl)), {})).status, 'ok');
  assert.notEqual(
    (await W.checkUpdateChannel(fetchBody(yml(goodUrl.replace(/2\.3\.0/g, '2.2.9'))), {})).status,
    'ok',
  );
  assert.notEqual(
    (
      await W.checkUpdateChannel(
        fetchBody(yml(goodUrl.replace('Atomscar/blitz-stats-releases', 'evil/x'))),
        {},
      )
    ).status,
    'ok',
  );
  assert.notEqual(
    (await W.checkUpdateChannel(fetchBody(yml(goodUrl, 'stagingPercentage: 0\n')), {})).status,
    'ok',
  );
  // HG05: все скрипты index.html в списке checkAssets.
  const indexHtml = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const diagSrc = fs.readFileSync(path.join(WEB, 'diagnostics-web.js'), 'utf8');
  const listLine = diagSrc.match(/'web-blitz web-features[\s\S]*?assets\/fonts\.css'/)[0];
  const scripts = [...indexHtml.matchAll(/src="([^"]+\.js)(?:\?[^"]*)?"/g)].map((m) => m[1]);
  assert.deepEqual(
    scripts.filter((s) => !listLine.includes(s.replace(/\.min\.js$/, '').replace(/\.js$/, ''))),
    [],
  );
  // HG06: пустой файл/каталог.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-off-'));
  const emptyFile = path.join(dir, 'averages.pb');
  fs.writeFileSync(emptyFile, '');
  const emptyDir = path.join(dir, 'backgrounds');
  fs.mkdirSync(emptyDir);
  const off = await D.runDiagnostics({
    offlineFiles: [
      { path: emptyFile, label: 'averages.pb' },
      { path: emptyDir, label: 'фоны' },
    ],
    existsSync: (p) => fs.existsSync(p),
  });
  assert.notEqual((off.checks || off).find((c) => c.id === 'offline-assets').status, 'ok');
  // HG07: ack с мусорным id.
  const m = new Map();
  const storage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
  const ack = await W.sendReport(
    { kind: 'work', version: '2.3.0', diagnostics: [], counters: {} },
    {
      enabled: true,
      storage,
      endpoint: 'https://example.test/report',
      fetchFn: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ ok: true, id: '!!!' }),
      }),
    },
  );
  assert.notEqual(ack.sent, true);
});

test('HH01-HH04: импорт exe — пол масштаба, одна правда пар, пустой текст очищает', () => {
  assert.ok(
    !(
      pmCore.sanitizeImportedSettings({ widgetScale: 0.5 }, { widgetScale: 1 }).settings
        .widgetScale === 0.5
    ),
  );
  const bg1 = pmCore.sanitizeImportedSettings(
    { animatedBg: true, bgFxVariant: 'off' },
    { animatedBg: false, bgFxVariant: 'off' },
  );
  assert.equal(bg1.settings.animatedBg, bg1.settings.bgFxVariant !== 'off');
  const bg2 = pmCore.sanitizeImportedSettings(
    { animatedBg: false, bgFxVariant: 'fire' },
    { animatedBg: false, bgFxVariant: 'off' },
  );
  assert.equal(bg2.settings.animatedBg, bg2.settings.bgFxVariant !== 'off');
  const th1 = pmCore.sanitizeImportedSettings(
    { uiTheme: 'light', colorScheme: 'dark' },
    { uiTheme: 'premium', colorScheme: 'dark' },
  );
  assert.ok(!(th1.settings.uiTheme === 'light' && th1.settings.colorScheme === 'dark'));
  const th2 = pmCore.sanitizeImportedSettings(
    { uiTheme: 'premium', colorScheme: 'light' },
    { uiTheme: 'premium', colorScheme: 'dark' },
  );
  assert.ok(!(th2.settings.uiTheme !== 'light' && th2.settings.colorScheme === 'light'));
  const cleared = pmCore.sanitizeImportedSettings(
    { replayDir: '', aiModel: '', widgetDisplay: '' },
    { replayDir: 'C:/old', aiModel: 'old', widgetDisplay: 'old' },
  );
  assert.deepEqual(
    [cleared.settings.replayDir, cleared.settings.aiModel, cleared.settings.widgetDisplay],
    ['C:/old', '', ''], // Ф31: replayDir только руками, импорт не трогает
  );
});

test('HH05-HH07: web-импорт видов, валидация загрузки, сброс без мёртвых ключей', () => {
  const src = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const a = src.indexOf('function sanitizeImportedSettings');
  const b = src.indexOf('function importStats', a);
  const webImport = new Function(
    'SOUND_VARIANTS',
    'INTERVAL_OPTIONS',
    'normalizeIntervalMsWeb',
    'THEME_VALUES_WEB',
    'BGFX_VARIANTS',
    'WIDGET_ROW_IDS_WEB',
    src.slice(a, b) + '; return sanitizeImportedSettings;',
  )(
    ['off', 'standard'],
    [5000, 30000, 60000],
    (v) => v,
    ['battle', 'emblem'],
    ['off', 'fire'],
    ['winrate', 'damage'],
  );
  const inp = {
    widgetViewsEnabled: {
      main: true,
      session: false,
      career: true,
      mini: true,
      tanks: true,
      pre: true,
      post: true,
    },
  };
  assert.equal(
    webImport(inp, { theme: 'battle', refreshIntervalMs: 60000, sound: 'off' }).widgetViewsEnabled
      .session,
    false,
  );
  const migrated = core.migrateStore({
    schemaVersion: 1,
    settings: { nickname: 'a b\u202e', aiModel: 'x\u202ey' },
  });
  assert.notEqual(migrated.settings.nickname, 'a b\u202e');
  assert.notEqual(migrated.settings.aiModel, 'x\u202ey');
  const reset = pd.resetWidgetSettings({
    settings: { widgetOnboarded: true, widgetScale: 1.5 },
    account: { nickname: 'x' },
    session: { battles: 3 },
  });
  assert.ok(!('widgetHoverDim' in reset.store.settings));
  assert.ok(!('widgetHoverDimLevel' in reset.store.settings));
  assert.equal(reset.store.settings.widgetOnboarded, true);
});

test('seeded negative: заведомо ложное утверждение ловится', () => {
  assert.equal(2 + 2 === 5, false);
});
