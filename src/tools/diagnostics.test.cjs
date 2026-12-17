// Blitz Stats — тесты самодиагностики и автоотчётов (2.2.6).
// Запуск: node --test tools/diagnostics.test.cjs (минимум 3 прогона)
// Проверяет ЖИВОЙ модуль src-build/diagnostics.js. Моки: fetch,
// checkApiKey, fs, время — только инжектом; сеть и Electron не нужны.
// Никаких реальных ключей: все секреты в тестах — выдуманные,
// в отчёт попадают только формат и факт маскировки, не значения.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Diag = requireHere('../diagnostics.js');

// Выдуманные секреты ТОЛЬКО для тестов (не реальные данные).
const FAKE_WG_KEY = 'FAKE-KEY-WG-TEST-0001';
const FAKE_AI_KEY = 'FAKE-KEY-AI-1';
const FAKE_LIC_KEY = 'ABCD-EFGH-IJKL-MNOP';
const FAKE_BS_KEY = 'BS-FAKE-KEY-TEST-0001';
const FAKE_EMAIL = 'player@example.com';
const FAKE_UUID = '11111111-2222-3333-4444-555555555555';
const FAKE_PATH = 'C:\\Users\\TestPlayer\\AppData\\Roaming\\Blitz Stats\\error.log';
const INSTALL_ID = crypto.createHash('sha256').update('test-install').digest('hex');

const FIXED_NOW = new Date('2026-12-11T11:40:00.000Z');
const nowFn = () => new Date(FIXED_NOW.getTime());

function okFetchText(map) {
  // Самый длинный ключ — первым: '/latest.yml.sig' должен совпасть
  // раньше '/latest.yml', иначе подпись «притворится» самим каналом.
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  return async (url) => {
    const hit = keys.find((k) => url.indexOf(k) !== -1);
    if (!hit) return { ok: false, status: 404, text: '' };
    return map[hit];
  };
}

function baseDeps(over) {
  return Object.assign(
    {
      now: nowFn,
      fetchText: okFetchText({
        '/596244581.json': {
          ok: true,
          status: 200,
          text: JSON.stringify({ updated_at: '2026-12-11T03:00:00Z' }),
        },
        '/latest.yml': {
          ok: true,
          status: 200,
          text:
            'version: 2.2.6\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.6/BlitzStats-Setup-2.2.6.exe\n    sha512: ' +
            'A'.repeat(86) +
            '==\nsha512: ' +
            'A'.repeat(86) +
            '==\n', // HG03-230: структурно целый канал нашего репозитория
        },
        // JH11-230: подпись — канонический base64 64 байт (86 символов +
        // '=='); 'deadbeef' — мусор и честно даёт warn, не здоровый канал.
        '/latest.yml.sig': { ok: true, status: 200, text: 'A'.repeat(86) + '==' },
        '/health': { ok: true, status: 200, text: '{"ok":true}' }, // ПР п.7: здоровье — GET /health, не /report
      }),
      hasApiKey: true,
      checkApiKey: async () => ({ ok: true, kind: 'ok', message: 'Ключ действителен.' }),
      lastRefresh: { ok: true, at: '2026-12-11T11:38:00.000Z' },
      accountId: 596244581,
      snapshotBaseUrl:
        'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots',
      cacheStat: () => ({ exists: true, mtimeMs: FIXED_NOW.getTime() - 60000 }),
      updateBaseUrl: 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main',
      licenseState: () => ({ activated: false, trialExpired: false, trialDaysLeft: 2 }),
      offlineFiles: [
        { path: '/app/assets/offline/data/averages.pb', label: 'averages.pb' },
        { path: '/app/assets/offline/tanks/big/609.webp', label: 'иконка танка' },
      ],
      existsSync: () => true,
      statSync: () => ({ size: 123, isDirectory: () => false }), // HG06-230
      readdirSync: () => ['x'],
      widgetState: () => ({ enabled: false, alive: false }),
      reportUrl: 'https://example.com/report',
      uiSelfCheck: async () => ({
        buttons: 42,
        tabs: 6,
        disabled: [],
        missing: [],
        dead: [],
        unchecked: [],
        settingsButtons: 32,
        handlerAlive: true,
      }), // пакет 2: покрытие кнопок настроек
      layoutProbe: async () => ({
        status: 'ok',
        counts: { overlaps: 0, clipped: 0, clippedSevere: 0, smallTargets: 0, lowContrast: 0 },
        issues: [],
      }),
      dataValidation: () => ({ ok: true, violations: [], hasData: true }),
      anomalyDetection: () => ({ ok: true, anomalies: [], points: 28 }),
      integrityCheck: async () => ({
        status: 'ok',
        detail: 'Проверено файлов: 2725 из 2725 — все на месте.',
      }),
      // ПSKILL1-230: SAC инъекцией, тест не зависит от реестра машины.
      sacState: () => ({ status: 'ok', state: 'off', detail: 'SAC выключен.', action: '' }),
      // Секции подсистем (интеграция 2.3.0): здоровая фикстура обязана
      // передавать состояния — отсутствующий dep честно даёт «не доказано»
      // и warn, а не базовый ok.
      screenshotState: () => ({
        enabled: true,
        lastCaptureOk: true,
        lastCaptureAt: '2026-12-11T11:35:00.000Z',
        message: 'ok',
        ocrRead: true,
        ocrReadAt: '2026-12-11T11:35:00.000Z',
      }),
      integrityState: () => ({
        manifestMissing: false,
        badCount: 0,
        repairAvailable: false,
        rollbackAvailable: true,
      }),
      dataQualityState: () => ({
        sourceOfficial: true,
        snapshotAt: '2026-12-11T03:00:00.000Z',
        impossibleCount: 0,
        foreignCache: false,
        refreshIntervalMs: 5000,
        lastRefreshAt: '2026-12-11T11:39:30.000Z',
      }),
      updateState: () => ({
        version: '2.2.6',
        channel: 'stable',
        availableVersion: null,
        signatureOk: true,
        deltaAvailable: true,
        resumeAvailable: true,
        fallbackFull: true,
        lastCheckAt: '2026-12-11T11:00:00.000Z',
        lastMessage: 'У вас последняя версия',
        installFailed: false,
      }),
      reportState: () => ({
        enabled: true,
        queued: 0,
        lastAckId: 'ack-1',
        lastAckAt: '2026-12-11T11:30:00.000Z',
      }),
    },
    over || {},
  );
}

test('все проверки зелёные, когда всё в порядке', async () => {
  const r = await Diag.runDiagnostics(baseDeps());
  assert.equal(r.checks.length, 21); // + smart-app-control, + memory (P1 A-G6)
  assert.equal(r.checks.find((c) => c.id === 'integrity').status, 'ok');
  // Живая диагностика: widget skip = unknown, пульс не зелёный.
  assert.equal(r.worst, 'unknown');
  for (const c of r.checks) assert.ok(['ok', 'skip'].includes(c.status), c.id + ' = ' + c.status);
  const wg = r.checks.find((c) => c.id === 'wg-api');
  assert.equal(wg.status, 'ok');
  assert.equal(r.checks.find((c) => c.id === 'widget').status, 'skip');
});

test('нет ключа WG — предупреждение, а не провал', async () => {
  const r = await Diag.runDiagnostics(baseDeps({ hasApiKey: false }));
  assert.equal(r.checks.find((c) => c.id === 'wg-api').status, 'warn');
  assert.equal(r.worst, 'warn');
});

test('неверный ключ WG — провал проверки', async () => {
  const r = await Diag.runDiagnostics(
    baseDeps({
      hasApiKey: true,
      lastRefresh: null,
      checkApiKey: async () => ({
        ok: false,
        kind: 'bad-key',
        message: 'Ключ неверный или отозван.',
      }),
    }),
  );
  const wg = r.checks.find((c) => c.id === 'wg-api');
  assert.equal(wg.status, 'fail');
  assert.match(wg.detail, /неверный/);
  assert.equal(r.worst, 'fail');
});

test('устаревший снимок — предупреждение', async () => {
  const r = await Diag.runDiagnostics(
    baseDeps({
      fetchText: okFetchText({
        '/596244581.json': {
          ok: true,
          status: 200,
          text: JSON.stringify({ updated_at: '2026-12-05T03:00:00Z' }),
        },
        '/latest.yml': { ok: true, status: 200, text: 'version: 2.2.6\n' },
        '/latest.yml.sig': { ok: true, status: 200, text: 'x' },
      }),
    }),
  );
  assert.equal(r.checks.find((c) => c.id === 'snapshots').status, 'warn');
});

test('нет аккаунта — снимок пропускается', async () => {
  const r = await Diag.runDiagnostics(baseDeps({ accountId: null }));
  assert.equal(r.checks.find((c) => c.id === 'snapshots').status, 'skip');
});

test('канал без подписи — предупреждение; канал мёртв — провал', async () => {
  const noSig = await Diag.runDiagnostics(
    baseDeps({
      fetchText: okFetchText({
        '/596244581.json': {
          ok: true,
          status: 200,
          text: JSON.stringify({ updated_at: '2026-12-11T03:00:00Z' }),
        },
        '/latest.yml': {
          ok: true,
          status: 200,
          text:
            'version: 2.2.6\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.6/BlitzStats-Setup-2.2.6.exe\n    sha512: ' +
            'A'.repeat(86) +
            '==\n',
        },
        '/latest.yml.sig': { ok: false, status: 404, text: '' },
      }),
    }),
  );
  assert.equal(noSig.checks.find((c) => c.id === 'update-channel').status, 'warn');
  const dead = await Diag.runDiagnostics(
    baseDeps({
      fetchText: async () => ({ ok: false, status: 0, text: '' }),
    }),
  );
  assert.equal(dead.checks.find((c) => c.id === 'update-channel').status, 'fail');
});

test('пробный период закончился — провал лицензии; PRO — ок', async () => {
  const expired = await Diag.runDiagnostics(
    baseDeps({
      licenseState: () => ({ activated: false, trialExpired: true, trialDaysLeft: 0 }),
    }),
  );
  assert.equal(expired.checks.find((c) => c.id === 'licence').status, 'fail');
  const pro = await Diag.runDiagnostics(
    baseDeps({
      // Здоровый PRO по контракту секции: привязка, seat, revoke-check и
      // grace переданы; голый activated:true честно не даёт ok.
      licenseState: () => ({
        activated: true,
        trialExpired: false,
        trialDaysLeft: 0,
        keyDaysLeft: 300,
        hwidBound: true,
        resetsLeft: 2,
        seatUsed: 1,
        seatLimit: 1,
        revokedCheck: 'ok',
        offlineGraceUntil: '2026-12-25T00:00:00.000Z',
        lastOnlineCheckAt: '2026-12-11T11:30:00.000Z',
      }),
    }),
  );
  assert.equal(pro.checks.find((c) => c.id === 'licence').status, 'ok');
});

test('не хватает офлайн-файлов — предупреждение', async () => {
  const r = await Diag.runDiagnostics(
    baseDeps({
      existsSync: (p) => p.indexOf('averages.pb') !== -1,
    }),
  );
  assert.equal(r.checks.find((c) => c.id === 'offline-assets').status, 'warn');
});

test('виджет включён и жив — ок; не отвечает — предупреждение', async () => {
  const alive = await Diag.runDiagnostics(
    baseDeps({ widgetState: () => ({ enabled: true, alive: true }) }),
  );
  assert.equal(alive.checks.find((c) => c.id === 'widget').status, 'ok');
  const dead = await Diag.runDiagnostics(
    baseDeps({ widgetState: () => ({ enabled: true, alive: false }) }),
  );
  assert.equal(dead.checks.find((c) => c.id === 'widget').status, 'warn');
});

test('интернет: 405 — warn (приём не доказан, ПМ п.8); сети нет — провал', async () => {
  const r = await Diag.runDiagnostics(
    baseDeps({ fetchText: async () => ({ ok: false, status: 405, text: '' }) }),
  );
  assert.equal(r.checks.find((c) => c.id === 'internet').status, 'warn');
  const noNet = await Diag.runDiagnostics(
    baseDeps({
      fetchText: async () => ({ ok: false, status: 0, text: '' }),
    }),
  );
  assert.equal(noNet.checks.find((c) => c.id === 'internet').status, 'fail');
  assert.equal(noNet.worst, 'fail');
  const noUrl = await Diag.runDiagnostics(baseDeps({ reportUrl: '' }));
  assert.equal(noUrl.checks.find((c) => c.id === 'internet').status, 'skip');
});

test('кнопки и вкладки: мёртвых нет — ок; нет элементов — провал; окно не готово — пропуск', async () => {
  const r = await Diag.runDiagnostics(baseDeps());
  assert.equal(r.checks.find((c) => c.id === 'ui').status, 'ok');
  const missing = await Diag.runDiagnostics(
    baseDeps({
      uiSelfCheck: async () => ({
        buttons: 10,
        tabs: 5,
        disabled: [],
        missing: ['btnRefresh', 'tab:keys'],
      }),
    }),
  );
  assert.equal(missing.checks.find((c) => c.id === 'ui').status, 'fail');
  const dis = await Diag.runDiagnostics(
    baseDeps({
      uiSelfCheck: async () => ({ buttons: 40, tabs: 6, disabled: ['btnRefresh'], missing: [] }),
    }),
  );
  assert.equal(dis.checks.find((c) => c.id === 'ui').status, 'warn');
  const notReady = await Diag.runDiagnostics(baseDeps({ uiSelfCheck: async () => null }));
  assert.equal(notReady.checks.find((c) => c.id === 'ui').status, 'skip');
});

test('раскладка/цифры/аномалии: 11–13 проверки диагностики (2.2.7, +целостность 6в)', async () => {
  const r = await Diag.runDiagnostics(baseDeps());
  assert.deepEqual(
    r.checks.slice(10).map((c) => c.id),
    [
      'ui',
      'layout',
      'data',
      'anomalies',
      'wg-fields',
      'ai',
      'ai-gateway',
      'replay-ocr',
      'store',
      'smart-app-control',
      'memory',
    ],
  ); // +smart-app-control ПSKILL1-230
  assert.equal(r.checks[10].status, 'ok');
  assert.equal(r.checks[11].status, 'ok');
  assert.equal(r.checks[12].status, 'ok');

  const bad = await Diag.runDiagnostics(
    baseDeps({
      layoutProbe: async () => ({
        status: 'fail',
        counts: { overlaps: 1, clipped: 1, clippedSevere: 1, smallTargets: 0, lowContrast: 0 },
        issues: [
          {
            scope: 'widget',
            kind: 'overlap',
            label: 'div.w-item × div.w-item',
            detail: 'наложение 20×40 px',
          },
        ],
      }),
      dataValidation: () => ({
        ok: false,
        hasData: true,
        violations: [
          {
            code: 'bad-percent',
            path: 'career.winrate',
            message: 'career.winrate: процент вне 0–100',
          },
        ],
      }),
      anomalyDetection: () => ({
        ok: false,
        points: 28,
        anomalies: [{ code: 'robust-outlier', message: 'Аномалия: боёв в день = 400' }],
      }),
    }),
  );
  assert.equal(bad.checks.find((c) => c.id === 'layout').status, 'fail');
  assert.match(bad.checks.find((c) => c.id === 'layout').detail, /виджет/);
  assert.equal(bad.checks.find((c) => c.id === 'data').status, 'fail');
  assert.equal(bad.checks.find((c) => c.id === 'anomalies').status, 'warn');
  assert.equal(bad.worst, 'fail');

  const noData = await Diag.runDiagnostics(
    baseDeps({
      dataValidation: () => ({ ok: true, violations: [], hasData: false }),
      anomalyDetection: () => ({ ok: true, anomalies: [], points: 3 }),
    }),
  );
  assert.equal(noData.checks.find((c) => c.id === 'data').status, 'skip');
  assert.equal(noData.checks.find((c) => c.id === 'anomalies').status, 'skip');
});

test('worstStatus: fail важнее warn, warn важнее unknown, unknown никогда не зелёный', () => {
  // П24BK-NH07: ok без checkedAt — не зелень; свежая дата — ok.
  const fresh = new Date().toISOString();
  assert.equal(Diag.worstStatus([{ status: 'skip' }]), 'unknown');
  assert.equal(
    Diag.worstStatus([{ status: 'ok', checkedAt: fresh }, { status: 'skip' }]),
    'unknown',
  );
  assert.equal(Diag.worstStatus([{ status: 'ok' }]), 'unknown');
  assert.equal(Diag.worstStatus([{ status: 'ok', checkedAt: fresh }]), 'ok');
  assert.equal(Diag.worstStatus([{ status: 'ok', checkedAt: fresh }, { status: 'warn' }]), 'warn');
  assert.equal(Diag.worstStatus([{ status: 'warn' }, { status: 'fail' }]), 'fail');
});

test('чистка: ни один секрет не выживает в отчёте', () => {
  const dirty = [
    'key=' + FAKE_WG_KEY,
    'application_id=' + FAKE_WG_KEY,
    'aiKey: ' + FAKE_AI_KEY,
    'лицензия ' + FAKE_LIC_KEY,
    'ключ ' + FAKE_BS_KEY,
    'почта ' + FAKE_EMAIL,
    'машина ' + FAKE_UUID,
    'Authorization: Bearer abcdef123456',
    'путь ' + FAKE_PATH,
    'домашний /home/TestPlayer/.config',
    'hex ' + 'abcdef0123456789' + 'abcdef0123456789',
  ].join('\n');
  const clean = Diag.scrubText(dirty, [FAKE_WG_KEY, FAKE_AI_KEY]);
  for (const secret of [
    FAKE_WG_KEY,
    FAKE_AI_KEY,
    FAKE_LIC_KEY,
    FAKE_BS_KEY,
    FAKE_EMAIL,
    FAKE_UUID,
    'TestPlayer',
    'abcdef123456',
  ]) {
    assert.ok(!clean.includes(secret), 'утёк секрет: ' + secret);
  }
  assert.match(clean, /\[скрыто: ключ\]/);
  assert.match(clean, /\[скрыто: email\]/);
  assert.match(clean, /\[скрыто: id устройства\]/);
  assert.match(clean, /\[пользователь\]/);
});

test('buildReport: рабочий отчёт валиден, отчёт об ошибке чистит лог', () => {
  const run = {
    ranAt: FIXED_NOW.toISOString(),
    checks: [
      {
        id: 'wg-api',
        title: 'Wargaming API',
        status: 'ok',
        detail: 'Всё хорошо.',
        checkedAt: FIXED_NOW.toISOString(),
      },
    ],
    worst: 'ok',
  };
  const work = Diag.buildReport({
    kind: 'work',
    version: '2.2.6',
    platform: 'win32',
    arch: 'x64',
    installId: INSTALL_ID,
    diagnostics: run.checks,
    counters: { battlesSeen: 5, refreshes: 10, errors: 0, uptimeSec: 600 },
    liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(work.ok, true, JSON.stringify(work.problems));
  assert.equal(work.report.kind, 'work');
  assert.equal(work.report.installId, INSTALL_ID);
  assert.equal(work.report.error, undefined);

  const err = Diag.buildReport({
    kind: 'error',
    version: '2.2.6',
    platform: 'win32',
    arch: 'x64',
    installId: INSTALL_ID,
    error: {
      name: 'TypeError',
      message: 'fail with key ' + FAKE_WG_KEY,
      stack: 'at foo (' + FAKE_PATH + ')',
    },
    diagnostics: run.checks,
    counters: { battlesSeen: 5, refreshes: 10, errors: 1, uptimeSec: 600 },
    logTail: ['ERROR boom ' + FAKE_EMAIL, 'INFO ok'],
    liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(err.ok, true, JSON.stringify(err.problems));
  const body = JSON.stringify(err.report);
  for (const secret of [FAKE_WG_KEY, FAKE_EMAIL, 'TestPlayer'])
    assert.ok(!body.includes(secret), 'утёк секрет: ' + secret);
  assert.equal(err.report.logTail.length, 2);
});

test('validateReport отклоняет мусор', () => {
  assert.deepEqual(Diag.validateReport({ kind: 'error' }), [
    'app',
    'version',
    'platform',
    'installId',
    'sentAt',
    'diagnostics',
    'counters',
    'error',
  ]);
  // JH30-230: validateReport — строгий гейт ГОТОВОГО отчёта: все четыре
  // счётчика обязательны (safe-integer >= 0). {} допустим только на входе
  // buildReport, который нормализует его в четыре нуля (saneCounter);
  // в готовом отчёте {} — обрезанный/битый отчёт, а не «нули». Поэтому
  // фикстура валидной формы несёт четыре нуля, а {} — явный негативный кейс.
  const emptyWork = {
    kind: 'work',
    app: 'blitz-stats',
    version: '2.2.6',
    platform: 'win32',
    installId: INSTALL_ID,
    sentAt: FIXED_NOW.toISOString(),
    diagnostics: [],
    counters: { battlesSeen: 0, refreshes: 0, errors: 0, uptimeSec: 0 },
  };
  assert.deepEqual(Diag.validateReport(emptyWork), ['work.empty']); // GM18
  for (const badCounters of [
    {},
    { battlesSeen: 0, refreshes: 0, errors: 0 }, // нет uptimeSec
    { battlesSeen: 0, refreshes: 0, errors: -1, uptimeSec: 0 },
    { battlesSeen: 0, refreshes: 0, errors: 0.5, uptimeSec: 0 },
  ]) {
    assert.ok(
      Diag.validateReport(Object.assign({}, emptyWork, { counters: badCounters })).includes(
        'counters.values',
      ),
      'counters должен отклоняться: ' + JSON.stringify(badCounters),
    );
  }
  assert.ok(
    Diag.validateReport(Object.assign({}, emptyWork, { installId: 'not-a-hash' })).includes(
      'installId',
    ),
  );
});

test('очередь: максимум 20, неудача сохраняет, успех очищает', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-queue-'));
  const file = path.join(dir, 'reports-queue.json');
  const q = new Diag.ReportQueue({ filePath: file });
  // Пакет 6б: разные error-отчёты (work в очереди теперь только один,
  // дубли по отпечатку заменяются — отдельные тесты ниже).
  for (let i = 0; i < 21; i += 1) {
    q.enqueue({
      kind: 'error',
      // KW01-230: маркер — схемное поле counters, вне-схемное n очередь режет.
      counters: { battlesSeen: i },
      // Фаза31: 'x'×16 скраббер честно режет как секретоподобную
      // строку и очередь такой отчёт не принимает — сообщения
      // различаем словами, а не длиной x-строки.
      error: {
        name: 'Error',
        message:
          'ошибка ' +
          [
            'альфа',
            'бета',
            'гамма',
            'дельта',
            'эпсилон',
            'дзета',
            'эта',
            'тета',
            'йота',
            'каппа',
            'лямбда',
            'мю',
            'ню',
            'кси',
            'омикрон',
            'пи',
            'ро',
            'сигма',
            'тау',
            'ипсилон',
            'фи',
          ][i],
        stack: '',
      },
    });
  }
  assert.equal(q.size(), 20);
  assert.equal(q.items[0].counters.battlesSeen, 1); // самый старый вытеснен
  // Временная неудача останавливает flush на первом же отчёте:
  // один POST, а не двадцать (пакет 6б).
  let failCalls = 0;
  const r1 = await q.flush(async () => {
    failCalls += 1;
    return false;
  });
  assert.equal(r1.sent, 0);
  assert.equal(r1.kept, 20);
  assert.equal(r1.failed, true);
  assert.equal(failCalls, 1);
  const r3 = await q.flush(async () => true);
  assert.equal(r3.sent, 20);
  assert.equal(r3.kept, 0);
  assert.equal(r3.failed, false);
  assert.equal(q.size(), 0);
  // Файл пережил перезагрузку процесса: новый экземпляр видит очередь.
  q.enqueue({
    kind: 'error',
    app: 'blitz-stats',
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    installId: INSTALL_ID,
    sentAt: new Date().toISOString(),
    diagnostics: [],
    counters: {},
    error: { message: 'persist' },
    logTail: [],
  }); // лишнее поле n строгая схема отбрасывает при загрузке
  const q2 = new Diag.ReportQueue({ filePath: file });
  assert.equal(q2.size(), 1);
  assert.equal(q2.items[0].error.message, 'persist');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('отчёт больше лимита урезается или отклоняется', () => {
  const big = Diag.buildReport({
    kind: 'error',
    version: '2.2.6',
    platform: 'win32',
    installId: INSTALL_ID,
    error: { name: 'Error', message: 'x'.repeat(5000), stack: 'y'.repeat(20000) },
    diagnostics: [],
    counters: {},
    logTail: Array.from({ length: 50 }, () => 'z'.repeat(2000)),
  });
  // Либо ужался до лимита, либо честно отклонён — но никогда не «ок» сверх лимита.
  if (big.ok)
    assert.ok(Buffer.byteLength(JSON.stringify(big.report), 'utf8') <= Diag.MAX_REPORT_BYTES);
  else assert.ok(big.problems.includes('too-big'));
});

test('masteryDiag: включается в отчёт и чистится от секретов', () => {
  const diag = {
    ver: '2.2.6',
    at: FIXED_NOW.toISOString(),
    ok: true,
    cached: false,
    entries: 3,
    withMark: 2,
    e75: 4,
    e75stats: 0,
    failedBatches: 0,
    retriedNoFields: false,
    rateLimited: false,
    shape: 'массив: tank_id,account_id,achievements [+achievements]',
    batches: [{ n: 3, ok: true, entries: 3, unreturned: 0, error: null }],
    // Грязное поле: в ошибке мог оказаться URL с ключом.
    error: 'request failed application_id=' + FAKE_WG_KEY,
  };
  const r = Diag.buildReport({
    kind: 'work',
    version: '2.2.6',
    platform: 'win32',
    installId: INSTALL_ID,
    diagnostics: [],
    counters: {},
    masteryDiag: diag,
    liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.report.masteryDiag.e75, 4);
  assert.equal(
    r.report.masteryDiag.shape,
    'массив: tank_id,account_id,achievements [+achievements]',
  );
  assert.ok(!JSON.stringify(r.report).includes(FAKE_WG_KEY), 'ключ утёк через masteryDiag');
});

test('masteryDiag: слишком большая — урезается, потом выбрасывается', () => {
  const big = {
    ver: '2.2.6',
    at: FIXED_NOW.toISOString(),
    ok: true,
    cached: false,
    entries: 1,
    withMark: 1,
    e75: 0,
    e75stats: null,
    failedBatches: 0,
    retriedNoFields: false,
    rateLimited: false,
    shape: 'x'.repeat(9000),
    batches: [{ n: 1, ok: true, entries: 1, unreturned: 0, error: 'y'.repeat(9000) }],
    error: null,
  };
  const r = Diag.buildReport({
    kind: 'work',
    version: '2.2.6',
    platform: 'win32',
    installId: INSTALL_ID,
    diagnostics: [],
    counters: {},
    masteryDiag: big,
  });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  // После урезания batches и shape поле либо ужалось, либо исчезло —
  // но отчёт валиден и в лимите.
  assert.ok(Buffer.byteLength(JSON.stringify(r.report), 'utf8') <= Diag.MAX_REPORT_BYTES);
  // Пакет 2: allowlist режет строки по лимитам приёмника (shape/error
  // <= 512), поэтому поле влезает в 8 КиБ без потери batches.
  if (r.report.masteryDiag) {
    assert.ok(Buffer.byteLength(JSON.stringify(r.report.masteryDiag), 'utf8') <= 8 * 1024);
    assert.ok((r.report.masteryDiag.shape || '').length <= 512);
    for (const b of r.report.masteryDiag.batches || []) assert.ok((b.error || '').length <= 512);
  }
});

test('validateReport: masteryDiag — только объект или null', () => {
  // JH30-230: база — валидная форма готового отчёта (четыре счётчика),
  // иначе counters.values маскирует именно masteryDiag-проверки ниже.
  const base = {
    kind: 'work',
    app: 'blitz-stats',
    version: '2.2.6',
    platform: 'win32',
    installId: INSTALL_ID,
    sentAt: FIXED_NOW.toISOString(),
    diagnostics: [],
    counters: { battlesSeen: 0, refreshes: 0, errors: 0, uptimeSec: 0 },
  };
  assert.deepEqual(Diag.validateReport(Object.assign({}, base, { masteryDiag: { e75: 4 } })), []);
  assert.deepEqual(Diag.validateReport(Object.assign({}, base, { masteryDiag: null })), [
    'work.empty',
  ]); // GM18
  assert.ok(
    Diag.validateReport(Object.assign({}, base, { masteryDiag: 'e75=4' })).includes('masteryDiag'),
  );
});

test('D3: снимок — причина честная: HTTP-статус против таймаута против сети', async () => {
  const snapDetail = async (snapResult) => {
    const r = await Diag.runDiagnostics(
      baseDeps({
        fetchText: okFetchText({
          '/596244581.json': snapResult,
          '/latest.yml': { ok: true, status: 200, text: 'version: 2.2.6\n' },
          '/latest.yml.sig': { ok: true, status: 200, text: 'x' },
          '/health': { ok: true, status: 200, text: '{"ok":true}' }, // ПР п.7: здоровье — GET /health, не /report
        }),
      }),
    );
    const c = r.checks.find((x) => x.id === 'snapshots');
    assert.equal(c.status, 'warn');
    return c.detail;
  };
  const http = await snapDetail({ ok: false, status: 404, text: '', error: null });
  assert.match(http, /HTTP 404/, http);
  assert.doesNotMatch(http, /таймаут|сеть недоступна/);
  const timeout = await snapDetail({ ok: false, status: 0, text: '', error: 'timeout' });
  assert.match(timeout, /таймаут/, timeout);
  assert.doesNotMatch(timeout, /HTTP/);
  const network = await snapDetail({ ok: false, status: 0, text: '', error: 'network' });
  assert.match(network, /сеть недоступна/, network);
  // Старый fetchText без поля error (status 0) — честно «сеть», не молчание.
  const legacy = await snapDetail({ ok: false, status: 0, text: '' });
  assert.match(legacy, /сеть недоступна/, legacy);
  // Сигнатура стабильна: одна причина — один и тот же текст detail
  // (дедуп приёмника), разные причины — разный текст.
  assert.equal(await snapDetail({ ok: false, status: 404, text: '', error: null }), http);
  assert.equal(await snapDetail({ ok: false, status: 0, text: '', error: 'timeout' }), timeout);
  assert.notEqual(http, timeout);
  assert.notEqual(timeout, network);
});

test('D3: канал обновлений — причина тоже не глотается', async () => {
  const chan = async (ymlResult) => {
    const r = await Diag.runDiagnostics(
      baseDeps({
        fetchText: okFetchText({
          '/596244581.json': {
            ok: true,
            status: 200,
            text: JSON.stringify({ updated_at: '2026-12-11T03:00:00Z' }),
          },
          '/latest.yml': ymlResult,
          '/health': { ok: true, status: 200, text: '{"ok":true}' }, // ПР п.7: здоровье — GET /health, не /report
        }),
      }),
    );
    return r.checks.find((x) => x.id === 'update-channel');
  };
  const http = await chan({ ok: false, status: 503, text: '', error: null });
  assert.equal(http.status, 'fail');
  assert.match(http.detail, /HTTP 503/, http.detail);
  const timeout = await chan({ ok: false, status: 0, text: '', error: 'timeout' });
  assert.equal(timeout.status, 'fail');
  assert.match(timeout.detail, /таймаут/, timeout.detail);
});

// ---------- Пакет 6б: дедупликация error-отчётов (находка 03:26) ----------

function fakeClock(startMs) {
  let t = startMs || 0;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

test('6б отпечаток: числа/кавычки/пути/строки не плодят «новые» ошибки', () => {
  const a = {
    name: 'TypeError',
    message: "Cannot read 'winrate' of 12345",
    stack: 'TypeError: x\n    at render (C:\\Users\\Player\\app\\renderer\\index.html:100:5)',
  };
  const b = {
    name: 'TypeError',
    message: "Cannot read 'damage' of 999",
    stack: 'TypeError: x\n    at render (C:\\Users\\Other\\app\\renderer\\index.html:250:9)',
  };
  assert.equal(Diag.errorFingerprint(a), Diag.errorFingerprint(b));
  // Другой тип, другое сообщение, другой верхний фрейм — разные ошибки.
  assert.notEqual(Diag.errorFingerprint(a), Diag.errorFingerprint({ ...a, name: 'RangeError' }));
  assert.notEqual(
    Diag.errorFingerprint(a),
    Diag.errorFingerprint({ ...a, message: 'совсем другая ошибка' }),
  );
  assert.notEqual(
    Diag.errorFingerprint(a),
    Diag.errorFingerprint({ ...a, stack: 'TypeError: x\n    at refresh (C:\\app\\main.js:1:1)' }),
  );
  // Секрет в сообщении не влияет на отпечаток и не нужен для него.
  const s1 = { name: 'Error', message: 'fail application_id=' + FAKE_WG_KEY, stack: '' };
  const s2 = { name: 'Error', message: 'fail application_id=OTHER-KEY-VALUE-9999', stack: '' };
  assert.equal(Diag.errorFingerprint(s1, [FAKE_WG_KEY]), Diag.errorFingerprint(s2));
});

test('6б дедупер: 100 одинаковых — 1 отправка, 99 подавлено; после часа снова со счётчиком', () => {
  const clock = fakeClock(1000000);
  const d = new Diag.ErrorReportDeduper({ now: clock.now });
  const err = { name: 'TypeError', message: 'render boom 1', stack: 'at render (index.html:1:1)' };
  let sends = 0;
  for (let i = 0; i < 100; i += 1) {
    // Числа в сообщении меняются — отпечаток тот же.
    const r = d.consider({ ...err, message: 'render boom ' + i });
    if (r.send) sends += 1;
  }
  assert.equal(sends, 1);
  assert.equal(d.stats().suppressedTotal, 99);
  // Разные ошибки не глушатся.
  assert.equal(d.consider({ name: 'Error', message: 'другая', stack: '' }).send, true);
  // Через час повтор уходит снова и несёт счётчик подавленных.
  clock.advance(Diag.ERROR_DEDUP_WINDOW_MS + 1);
  const again = d.consider(err);
  assert.equal(again.send, true);
  assert.equal(again.repeats, 99);
});

test('6б дедупер: глобальный кап 10/час; fatal обходит кап и окно', () => {
  const clock = fakeClock(0);
  const d = new Diag.ErrorReportDeduper({ now: clock.now });
  for (let i = 0; i < Diag.ERROR_REPORT_MAX_PER_HOUR; i += 1) {
    assert.equal(
      d.consider({ name: 'Error', message: 'ошибка ' + 'y'.repeat(i + 1), stack: '' }).send,
      true,
    );
  }
  const capped = d.consider({ name: 'Error', message: 'одиннадцатая distinct', stack: '' });
  assert.equal(capped.send, false);
  assert.equal(capped.reason, 'cap');
  // Настоящий краш проходит сразу, даже при исчерпанном капе.
  const crash = d.consider(
    { name: 'Error', message: 'одиннадцатая distinct', stack: '' },
    { fatal: true },
  );
  assert.equal(crash.send, true);
  assert.equal(crash.repeats, 1);
  // Кап освобождается через час.
  clock.advance(Diag.ERROR_DEDUP_WINDOW_MS + 1);
  assert.equal(d.consider({ name: 'Error', message: 'новая после часа', stack: '' }).send, true);
});

test('6б гейт flush: backoff 1→2→4 мин, успех сбрасывает, Retry-After уважается', () => {
  const clock = fakeClock(0);
  const g = new Diag.ReportFlushGate({ now: clock.now });
  assert.equal(g.canFlush(), true);
  assert.equal(g.noteFailure(), 60000); // нет Retry-After — свой backoff
  assert.equal(g.canFlush(), false);
  clock.advance(60000);
  assert.equal(g.canFlush(), true);
  assert.equal(g.noteFailure(null), 120000);
  assert.equal(g.noteFailure(null), 240000);
  // DQ-F07-230: явный Retry-After: 0 — повтор сразу, как в outbox.
  const g0 = new Diag.ReportFlushGate({ now: clock.now });
  assert.equal(g0.noteFailure(0), 0);
  assert.equal(g0.canFlush(), true);
  g.noteSuccess();
  assert.equal(g.canFlush(), true);
  assert.equal(g.noteFailure(10 * 60 * 1000), 10 * 60 * 1000);
});

test('6б error.log: одинаковая строка раз в минуту с ×N, FATAL всегда, сводка по истечении', () => {
  const clock = fakeClock(0);
  const sup = new Diag.LogRepeatSuppressor({ now: clock.now });
  let writes = 0;
  for (let i = 0; i < 100; i += 1) {
    if (sup.consider('ERROR', 'widget heartbeat miss #' + i).write) writes += 1;
  }
  assert.equal(writes, 1);
  // Другая строка пишется, FATAL пишется всегда.
  assert.equal(sup.consider('ERROR', 'другая ошибка').write, true);
  assert.equal(sup.consider('FATAL', 'widget heartbeat miss #5').write, true);
  // После минуты сводка несёт полный счётчик.
  clock.advance(Diag.ERROR_LOG_REPEAT_MS + 1);
  const summaries = sup.flushExpired();
  const hb = summaries.find((x) => x.msg.indexOf('heartbeat') !== -1);
  assert.equal(hb.total, 100);
  assert.equal(hb.suppressed, 99);
  // Следующее появление после окна — запись с пометкой о подавленных.
  const sup2 = new Diag.LogRepeatSuppressor({ now: clock.now });
  sup2.consider('ERROR', 'boom');
  sup2.consider('ERROR', 'boom');
  sup2.consider('ERROR', 'boom');
  clock.advance(Diag.ERROR_LOG_REPEAT_MS + 1);
  const next = sup2.consider('ERROR', 'boom');
  assert.equal(next.write, true);
  assert.equal(next.suppressed, 2);
});

test('6б очередь: work только последний, error-дубль по отпечатку заменяется', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-dedup-'));
  const q = new Diag.ReportQueue({ filePath: path.join(dir, 'reports-queue.json') });
  // KD05-230: work вне схемы приёмника в очередь не ставится (400);
  // валидные work — только последний.
  assert.equal(q.enqueue({ kind: 'work', n: 1 }), false);
  const work = (n) =>
    Diag.buildReport({
      kind: 'work',
      version: '2.3.0',
      platform: 'win32',
      installId: INSTALL_ID,
      diagnostics: [{ id: 'cache', title: 'Кэш', status: 'ok', detail: 'n=' + n, checkedAt: '' }],
      counters: { battlesSeen: n },
    }).report;
  q.enqueue(work(1));
  q.enqueue(work(2));
  assert.equal(q.size(), 1);
  assert.equal(q.items[0].diagnostics[0].detail, 'n=2');
  q.enqueue({
    kind: 'error',
    counters: { battlesSeen: 1 },
    error: { name: 'Error', message: 'boom 1', stack: '' },
  });
  q.enqueue({
    kind: 'error',
    counters: { battlesSeen: 2 },
    error: { name: 'Error', message: 'boom 2 [повторов подавлено: 5]', stack: '' },
  });
  assert.equal(q.size(), 2); // work + один error (дубль заменён свежим)
  assert.equal(q.items.find((x) => x.kind === 'error').counters.battlesSeen, 2);
  // Постоянный отказ (400) выбрасывает только этот отчёт, очередь идёт дальше.
  const r = await q.flush(async (item) =>
    item.kind === 'work' ? { ok: false, status: 400 } : { ok: true, status: 200 },
  );
  assert.equal(r.dropped, 1);
  assert.equal(r.sent, 1);
  assert.equal(r.kept, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('6б конвейер: 100 одинаковых ошибок — 1 POST + счётчик; разные доставляются', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-pipe-'));
  const clock = fakeClock(5000000);
  let posts = 0;
  const posted = [];
  let errorCount = 0;
  const pipeline = Diag.createErrorReportPipeline({
    deduper: new Diag.ErrorReportDeduper({ now: clock.now }),
    gate: new Diag.ReportFlushGate({ now: clock.now }),
    queue: new Diag.ReportQueue({ filePath: path.join(dir, 'reports-queue.json') }),
    isEnabled: () => true,
    onErrorCount: () => {
      errorCount += 1;
    },
    buildReport: async (err, o) => {
      const built = Diag.buildReport({
        kind: 'error',
        version: '2.2.7',
        platform: 'win32',
        arch: 'x64',
        installId: INSTALL_ID,
        error: { name: err.name, message: err.message, stack: err.stack || '' },
        errorRepeats: o.repeats,
        diagnostics: [],
        counters: { errors: errorCount },
      });
      return built.ok ? built.report : null;
    },
    sendReport: async (report) => {
      posts += 1;
      posted.push(report);
      return { ok: true, status: 200 };
    },
  });
  const err = { name: 'TypeError', message: 'render boom', stack: 'at render (index.html:1:1)' };
  // Шторм, включая параллельные вызовы.
  await Promise.all(Array.from({ length: 100 }, () => pipeline.reportError(err)));
  assert.equal(posts, 1, '100 одинаковых ошибок должны дать ровно 1 POST');
  assert.equal(errorCount, 100);
  assert.equal(pipeline.deduper.stats().suppressedTotal, 99);
  assert.equal(pipeline.queue.size(), 0);
  // Схема приёмника строгая: никаких новых полей в отчёте.
  assert.deepEqual(Object.keys(posted[0].error).sort(), ['message', 'name', 'stack']);
  assert.deepEqual(Object.keys(posted[0].counters).sort(), [
    'battlesSeen',
    'errors',
    'refreshes',
    'uptimeSec',
  ]);
  // Разные ошибки доставляются сразу.
  await pipeline.reportError({ name: 'Error', message: 'совсем другая', stack: '' });
  assert.equal(posts, 2);
  // Через час та же ошибка уходит снова со счётчиком подавленных в message.
  clock.advance(Diag.ERROR_DEDUP_WINDOW_MS + 1);
  await pipeline.reportError(err);
  assert.equal(posts, 3);
  assert.match(posted[2].error.message, /повторов подавлено: 99/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('6б конвейер: сбой отправки не вызывает шторм ретраев', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-pipe-fail-'));
  const clock = fakeClock(0);
  let posts = 0;
  let receiverUp = false;
  const scheduled = [];
  const pipeline = Diag.createErrorReportPipeline({
    deduper: new Diag.ErrorReportDeduper({ now: clock.now }),
    gate: new Diag.ReportFlushGate({ now: clock.now }),
    queue: new Diag.ReportQueue({ filePath: path.join(dir, 'reports-queue.json') }),
    isEnabled: () => true,
    scheduleFlush: (delay) => scheduled.push(delay),
    buildReport: async (err, o) => {
      const built = Diag.buildReport({
        kind: 'error',
        version: '2.2.7',
        platform: 'win32',
        arch: 'x64',
        installId: INSTALL_ID,
        error: { name: err.name, message: err.message, stack: '' },
        errorRepeats: o.repeats,
        diagnostics: [],
        counters: {},
      });
      return built.ok ? built.report : null;
    },
    sendReport: async () => {
      posts += 1;
      return receiverUp ? { ok: true, status: 200 } : { ok: false, status: 429 };
    },
  });
  const err = { name: 'Error', message: 'boom', stack: '' };
  await pipeline.reportError(err);
  assert.equal(posts, 1); // первая попытка
  assert.equal(pipeline.queue.size(), 1);
  // 50 повторов + новые distinct ошибки внутри backoff: ни одного POST.
  for (let i = 0; i < 50; i += 1) await pipeline.reportError(err);
  await pipeline.reportError({ name: 'Error', message: 'другая ошибка', stack: '' });
  await pipeline.flushQueue();
  assert.equal(posts, 1, 'внутри backoff ретраев быть не должно');
  assert.equal(pipeline.queue.size(), 2);
  assert.ok(scheduled.length >= 1, 'повтор flush запланирован таймером');
  // Backoff истёк, приёмник всё ещё мёртв: ровно одна попытка, не все queued.
  clock.advance(60000);
  await pipeline.flushQueue();
  assert.equal(posts, 2);
  assert.equal(pipeline.queue.size(), 2);
  // Приёмник ожил, backoff истёк: очередь уходит целиком.
  receiverUp = true;
  clock.advance(120000);
  const r = await pipeline.flushQueue();
  assert.equal(r.sent, 2);
  assert.equal(pipeline.queue.size(), 0);
  assert.equal(posts, 4);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('6б конвейер: выключенная отправка — ни отчётов, ни POST', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-pipe-off-'));
  let posts = 0;
  const pipeline = Diag.createErrorReportPipeline({
    queue: new Diag.ReportQueue({ filePath: path.join(dir, 'reports-queue.json') }),
    isEnabled: () => false,
    buildReport: async () => {
      throw new Error('не должна вызываться');
    },
    sendReport: async () => {
      posts += 1;
      return { ok: true };
    },
  });
  const r = await pipeline.reportError({ name: 'Error', message: 'boom', stack: '' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'disabled');
  assert.equal(posts, 0);
  assert.equal(pipeline.queue.size(), 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('KW-230: scrub новых форм, allowlist очереди, buildReport fallback/getter', async () => {
  const sec = 'FAKESECRET99';
  for (const form of [
    'signature=' + sec,
    'salt=' + sec,
    'x-signature: ' + sec,
    'client_assertion=' + sec,
    'webhook=https://example.com/hook/' + sec,
    '-----BEGIN PRIVATE KEY-----\nFAKEPEMBODY123\n-----END PRIVATE KEY-----',
  ]) {
    assert.ok(!Diag.scrubText(form).includes(sec), form);
    assert.ok(!Diag.scrubText(form).includes('FAKEPEMBODY123'), form);
  }
  const q = new Diag.ReportQueue({});
  assert.equal(
    q.enqueue({ kind: 'error', error: { message: 'boom' }, pin: '9876', csrf: sec }),
    false,
  );
  assert.equal(q.size(), 0);
  const base = {
    kind: 'error',
    version: 'dev',
    platform: '',
    installId: INSTALL_ID,
    diagnostics: [],
    counters: {
      get battlesSeen() {
        throw new Error('g');
      },
      refreshes: 1,
      errors: 1,
      uptimeSec: 1,
    },
    error: {
      name: 'Error',
      get message() {
        throw new Error('g');
      },
      stack: '',
    },
  };
  const built = Diag.buildReport(base);
  assert.equal(built.ok, true);
  assert.equal(built.report.version, '0.0.0');
  assert.equal(built.report.platform, 'unknown');
  const sup = new Diag.LogRepeatSuppressor({});
  assert.doesNotThrow(() =>
    sup.consider('ERROR', {
      toString() {
        throw new Error('x');
      },
    }),
  );
  const arr = [1, 2];
  Object.defineProperty(arr, '1', {
    get() {
      throw new Error('ag');
    },
  });
  assert.doesNotThrow(() => Diag.scrubObject(arr));
  assert.doesNotThrow(() =>
    Diag.errorFingerprint({
      get name() {
        throw new Error('ng');
      },
      message: 'x',
    }),
  );
});
