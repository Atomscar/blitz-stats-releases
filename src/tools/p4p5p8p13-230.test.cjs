'use strict';
// 2.3.0 П4+П5+П8+П13+wiring: п.21,44,49,29,104,111,114,54 + проводка
// session230/coach230/health230/session-state + зеркало хоткеев.
// Запуск: node --test tools/p4p5p8p13-230.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Obs = require('../obs-overlay.js');
const Outbox = require('../report-outbox.js');
const Ipc = require('../ipc-validate.js');
const Upd = require('../update-plan.js');
const Wiring = require('../wiring230.js');
const Diagnostics = require('../diagnostics.js');
const P1 = require('../renderer/p1-features.js');
const SectionA4 = require('../section-a4.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz230-'));
}
function workReport(extra) {
  const built = Diagnostics.buildReport(
    Object.assign(
      {
        kind: 'work',
        version: '2.2.9',
        platform: 'win32',
        arch: 'x64',
        installId: 'a'.repeat(64),
        diagnostics: [{ id: 'cache', title: 'Кэш', status: 'ok', detail: 'ок', checkedAt: 'x' }],
        counters: { battlesSeen: 3, refreshes: 5, errors: 0, uptimeSec: 60 },
      },
      extra || {},
    ),
  );
  assert.equal(built.ok, true, JSON.stringify(built.problems));
  return built.report;
}
function errorReport(message) {
  const built = Diagnostics.buildReport({
    kind: 'error',
    version: '2.2.9',
    platform: 'win32',
    arch: 'x64',
    installId: 'b'.repeat(64),
    error: { name: 'Error', message, stack: 'Error: x\n at f (main.js:1:1)' },
    diagnostics: [],
    counters: {},
    logTail: ['строка лога'],
  });
  assert.equal(built.ok, true, JSON.stringify(built.problems));
  return built.report;
}

// ---------- п.21 алерты ----------
test('п.21: рекорд урона, серия и веха — алерты с известными значениями', () => {
  const rows = [
    { win: true, damage: 1000, frags: 1, tank: 'ИС-7' },
    { win: true, damage: 1500, frags: 2, tank: 'ИС-7' },
    { win: true, damage: 2500, frags: 2, tank: 'ИС-7' },
  ];
  const alerts = Obs.streamAlerts(rows, { careerAvgDamage: 1800 });
  const rec = alerts.find((a) => a.type === 'record');
  assert.ok(rec && rec.value === 2500 && /Рекорд/.test(rec.title));
  const streak = alerts.find((a) => a.type === 'winstreak');
  assert.ok(streak && streak.value === 3);
  assert.equal(
    Obs.freshAlerts(alerts, [rec.key]).some((a) => a.key === rec.key),
    false,
  );
  assert.deepEqual(Obs.streamAlerts([]), []);
  // Рекорд не объявляется по первому бою (нет прежнего максимума).
  assert.equal(Obs.streamAlerts([{ win: true, damage: 9000 }]).length, 0);
});

// ---------- п.49 карточка боя ----------
test('п.49: карточка боя из реплея, отсутствующее — «—», не 0; XSS экранирован', () => {
  const data = Obs.battleCardData(
    {
      result: 'win',
      tankName: '<script>ИС-7</script>',
      map: 'Химки',
      damage: 3200,
      frags: 4,
      assisted: null,
      blocked: 800,
      xp: 1200,
      credits: 55000,
      survived: true,
      mastery: 4,
    },
    { nickname: 'Player' },
  );
  assert.equal(data.result, 'Победа');
  assert.equal(data.assisted, null);
  const svg = Obs.renderBattleCardSvg(data);
  assert.ok(svg.includes('3 200') || svg.includes('3 200'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('Мастер'));
  assert.equal(Obs.battleCardData(null).empty, true);
  assert.ok(Obs.renderBattleCardSvg({ empty: true }).includes('Боя пока нет'));
});

// ---------- п.44 OBS loopback ----------
test('п.44: Host-allowlist и токен', () => {
  assert.equal(Obs.hostAllowed('127.0.0.1:17321'), true);
  assert.equal(Obs.hostAllowed('localhost'), true);
  assert.equal(Obs.hostAllowed('[::1]:17321'), true);
  assert.equal(Obs.hostAllowed('evil.example.com'), false);
  assert.equal(Obs.hostAllowed('127.0.0.1.evil.com'), false);
  assert.equal(Obs.hostAllowed(''), false);
  const t = Obs.generateToken();
  assert.equal(Obs.tokenOk(t, t), true);
  assert.equal(Obs.tokenOk('x'.repeat(t.length), t), false);
  assert.equal(Obs.tokenOk('', t), false);
});

test('п.44: сервер только loopback+токен, состояние — белый список без секретов', async () => {
  const token = Obs.generateToken();
  const overlay = Obs.createObsOverlay({
    token,
    port: 0,
    getState: () => ({
      nickname: 'Player',
      apiKey: 'SECRET-KEY',
      session: { battles: 10, wins: 7, avgDamage: 2000 },
      lastBattle: { win: true, tank: 'ИС-7', damage: 2500, frags: 3, apiKey: 'SECRET' },
      alerts: [{ key: 'k1', type: 'record', title: 'Рекорд!', text: '2500' }],
    }),
  });
  const st = await overlay.start();
  assert.equal(st.running, true);
  assert.ok(st.url.startsWith('http://127.0.0.1:'));
  try {
    const noToken = await fetch('http://127.0.0.1:' + st.port + '/state.json');
    assert.equal(noToken.status, 403);
    // fetch запрещает подмену Host — сырой http.request (DNS-rebinding сценарий).
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = require('node:http').request(
        {
          host: '127.0.0.1',
          port: st.port,
          path: '/state.json?token=' + token,
          headers: { Host: 'evil.example.com' },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);
    const ok = await fetch(st.url.replace('/?', '/state.json?'));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.session.winrate, 70);
    assert.equal(body.alerts[0].title, 'Рекорд!');
    assert.ok(!JSON.stringify(body).includes('SECRET'));
    const page = await fetch(st.url);
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes('Blitz Stats'));
    const post = await fetch(st.url, { method: 'POST' });
    assert.equal(post.status, 405);
  } finally {
    await overlay.stop();
  }
  assert.equal(overlay.status().running, false);
});

// ---------- п.29 профиль одной кнопкой ----------
test('п.29: настройки в экспорт-пакете, секреты вырезаны, старый пакет импортируется', () => {
  const store = {
    settings: { theme: 'emblem', apiKey: 'WG-SECRET', obsToken: 'OBS-SECRET', widgetScale: 1.2 },
    session: null,
    sessionBattles: [],
    goals: [],
    dailyGoals: null,
    watchlist: [],
    widgetView: 'session',
    widgetPos: { x: 10, y: 20 },
    widgetPosByDisplay: {},
  };
  const backup = SectionA4.buildSettingsBackup(store, '2.2.9');
  const bundle = P1.buildExportBundle({
    appVersion: '2.2.9',
    account: { account_id: 42, nickname: 'Player', region: 'eu' },
    settingsBackup: backup,
  });
  const text = JSON.stringify(bundle);
  assert.ok(!text.includes('WG-SECRET') && !text.includes('OBS-SECRET'));
  const v = P1.validateImportBundle(bundle);
  assert.equal(v.ok, true);
  assert.equal(v.data.settingsBackup.settings.theme, 'emblem');
  assert.equal(v.data.settingsBackup.widgetLayout.widgetView, 'session');
  // Применение тем же путём, что main: секреты текущего ПК сохраняются.
  const cur = {
    settings: { apiKey: 'CURRENT', theme: 'classic' },
    session: null,
    goals: [],
    watchlist: [],
  };
  const applied = SectionA4.applySettingsBackup(cur, {
    ok: true,
    doc: {
      settings: v.data.settingsBackup.settings,
      session: null,
      sessionBattles: [],
      goals: [],
      dailyGoals: null,
      watchlist: [],
      widgetLayout: v.data.settingsBackup.widgetLayout,
    },
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.store.settings.apiKey, 'CURRENT');
  assert.equal(applied.store.widgetView, 'session');
  // Старый пакет без настроек — как раньше.
  const old = P1.validateImportBundle(P1.buildExportBundle({ account: null }));
  assert.equal(old.ok, true);
  assert.equal(old.data.settingsBackup, null);
});

// ---------- п.104 план обновления ----------
test('п.104: игра/лимит откладывают авто, ручное не блокируется, диск блокирует честно', () => {
  assert.equal(Upd.updateDownloadPlan({ gameRunning: true }).action, 'defer');
  assert.equal(Upd.updateDownloadPlan({ gameRunning: true, manual: true }).action, 'download');
  assert.equal(
    Upd.updateDownloadPlan({ gameRunning: true, deferDuringGame: false }).action,
    'download',
  );
  assert.equal(Upd.updateDownloadPlan({ metered: true }).reason, 'metered-connection');
  const disk = Upd.updateDownloadPlan({
    manual: true,
    downloadBytes: 150 * 1048576,
    freeDiskBytes: 100 * 1048576,
  });
  assert.equal(disk.action, 'blocked');
  assert.ok(disk.neededBytes > disk.freeDiskBytes);
  assert.equal(
    Upd.updateDownloadPlan({ downloadBytes: null, freeDiskBytes: null }).action,
    'download',
  );
  assert.equal(Upd.updateCheckPlan({ gameRunning: true }).action, 'check');
});

// ---------- п.111 outbox ----------
test('п.111: outbox переживает перезапуск, idempotency дедуплицирует, legacy мигрирует', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'reports-queue.json');
  // Legacy-формат: массив голых отчётов.
  fs.writeFileSync(file, JSON.stringify([errorReport('старая ошибка')]));
  const box = new Outbox.ReportOutbox({ filePath: file });
  assert.equal(box.size(), 1);
  const rep = errorReport('новая ошибка');
  assert.equal(box.enqueue(rep), true);
  assert.equal(box.enqueue(rep), true); // тот же idempotency-ключ
  assert.equal(box.size(), 2);
  // Перезапуск: новый экземпляр читает тот же файл.
  const box2 = new Outbox.ReportOutbox({ filePath: file });
  assert.equal(box2.size(), 2);
  const sentKeys = [];
  const res = await box2.flush(async (_report, meta) => {
    sentKeys.push(meta.idempotencyKey);
    return { ok: true, status: 200 };
  });
  assert.equal(res.sent, 2);
  assert.equal(box2.size(), 0);
  assert.ok(sentKeys.every((k) => /^[0-9a-f]{64}$/.test(k)));
  assert.equal(new Set(sentKeys).size, 2);
  // Ключ не зависит от sentAt.
  const a = workReport();
  const b = Object.assign({}, a, { sentAt: new Date(Date.now() + 60000).toISOString() });
  assert.equal(Outbox.idempotencyKey(a), Outbox.idempotencyKey(b));
});

test('п.111: backoff по записи, постоянный отказ выбрасывает только свой отчёт', async () => {
  const dir = tmpDir();
  let now = 1000000;
  const box = new Outbox.ReportOutbox({
    filePath: path.join(dir, 'q.json'),
    now: () => now,
  });
  box.enqueue(errorReport('первая'));
  box.enqueue(errorReport('вторая'));
  let calls = 0;
  const res = await box.flush(async () => {
    calls++;
    return { ok: false, status: 503 };
  });
  assert.equal(res.failed, true);
  assert.equal(calls, 1); // остановился на первой
  assert.equal(box.summary().maxAttempts, 1);
  // До nextRetryAt запись пропускается без попытки.
  calls = 0;
  await box.flush(async () => {
    calls++;
    return { ok: true };
  });
  assert.equal(calls, 1); // вторая ушла, первая ждёт backoff
  now += Outbox.BACKOFF_BASE_MS + 1;
  const res2 = await box.flush(async () => ({ ok: false, status: 400 }));
  assert.equal(res2.dropped, 1);
  assert.equal(box.size(), 0);
});

// ---------- п.114 предпросмотр/качество ----------
test('п.114: предпросмотр без секретов, полнота и метрики качества', () => {
  const rep = errorReport('что-то упало');
  const pv = Outbox.reportPreview(rep);
  assert.equal(pv.kind, 'error');
  assert.equal(pv.version, '2.2.9');
  assert.equal(pv.valid, true);
  assert.ok(pv.completeness >= 80);
  assert.ok(!JSON.stringify(pv).includes('b'.repeat(64))); // хэш installId не показываем
  const stats = Outbox.reportQualityStats([rep, workReport()]);
  assert.equal(stats.reports, 2);
  assert.equal(stats.validShare, 100);
  assert.equal(Outbox.reportQualityStats([]), null);
  assert.equal(Outbox.reportPreview(null), null);
});

// ---------- п.54 IPC-валидаторы ----------
test('п.54: валидаторы покрывают весь реестр, битый payload отклоняется', () => {
  const registry = JSON.parse(read('tools/ipc-registry.json'));
  const flat = [...new Set(Object.values(registry).flat())].sort(); // ПDU2-230: двунаправленные — дважды в реестре
  assert.deepEqual(Object.keys(Ipc.IPC_SPECS).sort(), flat);
  assert.equal(Ipc.validateIpcPayload('get-state', []).ok, true);
  assert.equal(Ipc.validateIpcPayload('save-settings', [{ theme: 'emblem' }]).ok, true);
  assert.equal(Ipc.validateIpcPayload('save-settings', ['строка']).ok, false);
  assert.equal(Ipc.validateIpcPayload('get-tank-profile', [7169]).ok, true);
  assert.equal(Ipc.validateIpcPayload('get-tank-profile', ['../../etc']).ok, false);
  assert.equal(Ipc.validateIpcPayload('search-players', ['nick', 'xx']).ok, false);
  assert.equal(Ipc.validateIpcPayload('search-players', ['nick', 'eu']).ok, true);
  assert.equal(Ipc.validateIpcPayload('send-error-report', ['x'.repeat(9000)]).ok, false);
  assert.equal(Ipc.validateIpcPayload('нет-такого-канала', []).ok, false);
  assert.equal(Ipc.validateIpcPayload('battle-card-png', [{ mode: 'copy' }]).ok, true);
  assert.equal(Ipc.validateIpcPayload('widget-pong', [42]).ok, true);
  assert.equal(Ipc.validateIpcPayload('widget-pong', ['42']).ok, false);
});

// ---------- wiring ----------
function fakeStore() {
  return {
    schemaVersion: 1,
    settings: { nickname: 'Player' },
    account: { account_id: 42, nickname: 'Player', region: 'eu' },
    career: { regularBattles: 100, wins: 60, damageDealt: 180000, xp: 90000, avgDamage: 1800 },
    session: { startedAt: new Date(Date.now() - 3600000).toISOString() },
    sessionBattles: [
      { win: true, damage: 2000, tank: 'ИС-7', at: new Date().toISOString() },
      { win: true, damage: 2200, tank: 'ИС-7', at: new Date().toISOString() },
      { win: true, damage: 2600, tank: 'ИС-7', at: new Date().toISOString() },
    ],
    replayFeed: [
      {
        arenaId: 1,
        result: 'win',
        damage: 2600,
        frags: 3,
        xp: 1200,
        credits: 50000,
        assisted: 400,
        blocked: 700,
        tankId: 7169,
        tankName: 'ИС-7',
        ts: Date.now(),
      },
    ],
    dailyGoals: { targetBattles: 10, targetWinrate: 55 },
    masteryByTank: {},
    healthHistory230: [],
  };
}

test('wiring: payload session230/coach230/health230/автомат/OBS/план одним объектом', () => {
  const store = fakeStore();
  const w = Wiring.createWiring230({
    getStore: () => store,
    saveStore: () => {},
    sessionStats: () => ({ battles: 3, wins: 3, winrate: 100, avgDamage: 2267 }),
    gameRunning: () => false,
    freeDiskBytes: () => 10 * 1024 * 1048576,
    outboxSummary: () => ({ queued: 0, errors: 0, work: 0, maxAttempts: 0 }),
    outboxReports: () => [],
  });
  const p = w.payload([{ id: 'cache', status: 'ok' }]);
  assert.equal(p.replaySummary.battles, 1);
  assert.equal(p.replaySummary.assist.total, 400);
  assert.ok(p.apiVsReplay);
  assert.ok(p.coachPlan && p.coachPlan.battles === 3);
  assert.ok(Array.isArray(p.battleClusters));
  assert.ok(p.alerts.some((a) => a.type === 'winstreak'));
  assert.equal(p.health.storeShape.ok, true);
  assert.equal(p.health.unknownTags.replays, 1);
  assert.equal(p.sessionState.state, 'unknown');
  assert.equal(p.obs.enabled, false);
  assert.equal(p.updatePlan.action, 'download');
  // Автомат: hangar подтверждается мгновенно при высокой уверенности.
  w.observe('hangar', 0.95, Date.now());
  assert.equal(w.payload([]).sessionState.state, 'hangar');
  // Диагностика без токена/URL OBS.
  const diag = w.diagExtra([]);
  assert.ok(!JSON.stringify(diag).includes('token'));
  assert.equal(diag.obs.running, false);
});

test('wiring: история здоровья по дням пишется в store один раз на день', () => {
  const store = fakeStore();
  let saves = 0;
  const w = Wiring.createWiring230({
    getStore: () => store,
    saveStore: () => saves++,
    sessionStats: () => ({}),
  });
  const result = { worst: 'ok', checks: [{ id: 'cache', status: 'ok' }] };
  assert.equal(w.noteDiagnostics(result), true);
  assert.equal(store.healthHistory230.length, 1);
  assert.equal(w.noteDiagnostics(result), false);
  assert.equal(saves, 1);
});

test('wiring: OBS включается настройкой, токен генерируется и не уходит в диагностику', async () => {
  const store = fakeStore();
  const w = Wiring.createWiring230({
    getStore: () => store,
    saveStore: () => {},
    sessionStats: () => ({ battles: 3, wins: 3, winrate: 100, avgDamage: 2267 }),
  });
  w.applySettings({ obsOverlayEnabled: true, obsPort: 0 });
  // obsPort 0 невалиден для настройки -> фиксированный порт или свободный fallback.
  const st = await w.syncObs();
  assert.equal(st.enabled, true);
  assert.equal(st.running, true);
  assert.ok(typeof store.settings.obsToken === 'string' && store.settings.obsToken.length >= 32);
  assert.ok(!JSON.stringify(w.diagExtra([])).includes(store.settings.obsToken));
  w.applySettings({ obsOverlayEnabled: false });
  const st2 = await w.syncObs();
  assert.equal(st2.running, false);
});

// ---------- зеркало хоткеев + main wiring (статически) ----------
test('зеркало хоткеев: NumLock/медиа захват, AltGr сильный, кнопка Выключить, fmtHotkey Plus', () => {
  const html = read('renderer/index.html');
  assert.ok(html.includes("NumLock:'NumLock'"));
  assert.ok(html.includes("MediaTrackNext:'MediaNextTrack'"));
  assert.ok(html.includes("AudioVolumeMute:'VolumeMute'"));
  assert.ok(html.includes("parts.includes('AltGr')"));
  assert.ok(html.includes('id="btnClearHotkey"'));
  assert.ok(html.includes("case 'btnClearHotkey'"));
  assert.ok(html.includes("plus:'+'")); // Ф31: fmtHotkey ключи в нижнем регистре (DH2124D16-ZIZ02)
});

test('main: wiring подключён, новые модули в build.files, версия не изменена', () => {
  const main = read('main.js');
  // ОПТ230: ipc-validate/report-outbox подключены через lazyRequire
  // (прокси, require при первом обращении — прецедент pack5b/autostart),
  // поэтому иглы — точная lazy-форма, а не require: проверка та же по
  // строгости, eager-require вернул бы модули на стартовый путь.
  for (const needle of [
    "require('./wiring230.js')",
    "lazyRequire('./ipc-validate.js')",
    "lazyRequire('./report-outbox.js')",
    'wiring230().payload(',
    'wiring230().diagExtra(',
    'wiring230().noteDiagnostics(',
    'wiring230().syncObs()',
    'wiring230().registerCardIpc(',
    'IpcValidate.validateIpcPayload(channel, args)',
    'settingsBackup: SectionA4.buildSettingsBackup(__acc ? store :', // Ф31: бэкап ограничен владельцем аккаунта (DH1429-IN02)
  ]) {
    assert.ok(main.includes(needle), needle);
  }
  const pkg = JSON.parse(read('package.json'));
  for (const name of [
    'obs-overlay.js',
    'report-outbox.js',
    'ipc-validate.js',
    'update-plan.js',
    'wiring230.js',
    'widget-countup.js',
    'session230.js',
    'coach230.js',
    'health230.js',
    'session-state.js',
  ]) {
    assert.ok(pkg.build.files.includes(name), name + ' в build.files');
  }
  // Единый источник версии: первая запись changelog.json, не число.
  assert.equal(pkg.version, JSON.parse(read('changelog.json'))[0].version);
  const preload = read('preload.js');
  assert.ok(preload.includes('battleCardPng'));
});

test('ratchet: main не вырос, widget-layout ≤600 после выноса', () => {
  const count = (f) => read(f).split('\n').length - (read(f).endsWith('\n') ? 1 : 0);
  const ratchetBaseline = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    count('main.js') <= ratchetBaseline.grandfathered['main.js'],
    'main.js ' + count('main.js'),
  );
  assert.ok(
    count('widget-layout.js') <= capFor('widget-layout.js', 600),
    'widget-layout ' + count('widget-layout.js'),
  ); // фаза32
  // obs-overlay распилен порцией 5 (obs-alerts.js): общий кап ≤600,
  // записи в grandfathered больше нет.
  assert.ok(
    count('obs-overlay.js') <= capFor('obs-overlay.js', 600),
    'obs-overlay.js ' + count('obs-overlay.js'),
  ); // фаза32
  assert.ok(
    ratchetBaseline.grandfathered['obs-overlay.js'] === undefined ||
      ratchetBaseline.grandfathered['obs-overlay.js'] > 600,
    'grandfathered только для >600: obs-overlay.js',
  ); // фаза32
  for (const f of ['report-outbox.js', 'ipc-validate.js', 'update-plan.js', 'widget-countup.js']) {
    assert.ok(count(f) <= capFor(f, 600), f + ' ' + count(f));
  }
  // wiring230 распилен порцией 10 (wiring-obs230.js): общий кап
  // ≤600, записи в grandfathered больше нет.
  assert.ok(
    count('wiring230.js') <= capFor('wiring230.js', 600),
    'wiring230.js ' + count('wiring230.js'),
  );
  assert.ok(
    ratchetBaseline.grandfathered['wiring230.js'] === undefined ||
      ratchetBaseline.grandfathered['wiring230.js'] > 600,
    'grandfathered только для >600: wiring230.js',
  ); // фаза32
  const wl = require('../widget-layout.js');
  assert.deepEqual(
    wl.PRESETS.map((x) => x.id),
    ['standard', 'compact', 'session', 'stream', 'minimum'],
  );
  assert.equal(wl.countUpText('1 000', '2 000', 1), '2 000');
});
