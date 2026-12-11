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
const FAKE_WG_KEY = '0123456789abcdef0123456789abcdef';
const FAKE_AI_KEY = 'sk-test-aaaaaaaaaaaaaaaaaaaaaaaa';
const FAKE_LIC_KEY = 'ABCD-EFGH-IJKL-MNOP';
const FAKE_BS_KEY = 'BS-TESTKEY-1234-ABCD';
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
  return Object.assign({
    now: nowFn,
    fetchText: okFetchText({
      '/596244581.json': { ok: true, status: 200, text: JSON.stringify({ updated_at: '2026-12-11T03:00:00Z' }) },
      '/latest.yml': { ok: true, status: 200, text: 'version: 2.2.6\nfiles:\n  - url: https://example.com/x.exe\n' },
      '/latest.yml.sig': { ok: true, status: 200, text: 'deadbeef' },
    }),
    hasApiKey: true,
    checkApiKey: async () => ({ ok: true, kind: 'ok', message: 'Ключ действителен.' }),
    lastRefresh: { ok: true, at: '2026-12-11T11:38:00.000Z' },
    accountId: 596244581,
    snapshotBaseUrl: 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots',
    cacheStat: () => ({ exists: true, mtimeMs: FIXED_NOW.getTime() - 60000 }),
    updateBaseUrl: 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main',
    licenseState: () => ({ activated: false, trialExpired: false, trialDaysLeft: 2 }),
    offlineFiles: [
      { path: '/app/assets/offline/data/averages.pb', label: 'averages.pb' },
      { path: '/app/assets/offline/tanks/big/609.webp', label: 'иконка танка' },
    ],
    existsSync: () => true,
    widgetState: () => ({ enabled: false, alive: false }),
  }, over || {});
}

test('все проверки зелёные, когда всё в порядке', async () => {
  const r = await Diag.runDiagnostics(baseDeps());
  assert.equal(r.checks.length, 7);
  assert.equal(r.worst, 'ok');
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
  const r = await Diag.runDiagnostics(baseDeps({
    hasApiKey: true,
    lastRefresh: null,
    checkApiKey: async () => ({ ok: false, kind: 'bad-key', message: 'Ключ неверный или отозван.' }),
  }));
  const wg = r.checks.find((c) => c.id === 'wg-api');
  assert.equal(wg.status, 'fail');
  assert.match(wg.detail, /неверный/);
  assert.equal(r.worst, 'fail');
});

test('устаревший снимок — предупреждение', async () => {
  const r = await Diag.runDiagnostics(baseDeps({
    fetchText: okFetchText({
      '/596244581.json': { ok: true, status: 200, text: JSON.stringify({ updated_at: '2026-12-05T03:00:00Z' }) },
      '/latest.yml': { ok: true, status: 200, text: 'version: 2.2.6\n' },
      '/latest.yml.sig': { ok: true, status: 200, text: 'x' },
    }),
  }));
  assert.equal(r.checks.find((c) => c.id === 'snapshots').status, 'warn');
});

test('нет аккаунта — снимок пропускается', async () => {
  const r = await Diag.runDiagnostics(baseDeps({ accountId: null }));
  assert.equal(r.checks.find((c) => c.id === 'snapshots').status, 'skip');
});

test('канал без подписи — предупреждение; канал мёртв — провал', async () => {
  const noSig = await Diag.runDiagnostics(baseDeps({
    fetchText: okFetchText({
      '/596244581.json': { ok: true, status: 200, text: JSON.stringify({ updated_at: '2026-12-11T03:00:00Z' }) },
      '/latest.yml': { ok: true, status: 200, text: 'version: 2.2.6\n' },
      '/latest.yml.sig': { ok: false, status: 404, text: '' },
    }),
  }));
  assert.equal(noSig.checks.find((c) => c.id === 'update-channel').status, 'warn');
  const dead = await Diag.runDiagnostics(baseDeps({
    fetchText: async () => ({ ok: false, status: 0, text: '' }),
  }));
  assert.equal(dead.checks.find((c) => c.id === 'update-channel').status, 'fail');
});

test('пробный период закончился — провал лицензии; PRO — ок', async () => {
  const expired = await Diag.runDiagnostics(baseDeps({
    licenseState: () => ({ activated: false, trialExpired: true, trialDaysLeft: 0 }),
  }));
  assert.equal(expired.checks.find((c) => c.id === 'licence').status, 'fail');
  const pro = await Diag.runDiagnostics(baseDeps({
    licenseState: () => ({ activated: true, trialExpired: false, trialDaysLeft: 0 }),
  }));
  assert.equal(pro.checks.find((c) => c.id === 'licence').status, 'ok');
});

test('не хватает офлайн-файлов — предупреждение', async () => {
  const r = await Diag.runDiagnostics(baseDeps({
    existsSync: (p) => p.indexOf('averages.pb') !== -1,
  }));
  assert.equal(r.checks.find((c) => c.id === 'offline-assets').status, 'warn');
});

test('виджет включён и жив — ок; не отвечает — предупреждение', async () => {
  const alive = await Diag.runDiagnostics(baseDeps({ widgetState: () => ({ enabled: true, alive: true }) }));
  assert.equal(alive.checks.find((c) => c.id === 'widget').status, 'ok');
  const dead = await Diag.runDiagnostics(baseDeps({ widgetState: () => ({ enabled: true, alive: false }) }));
  assert.equal(dead.checks.find((c) => c.id === 'widget').status, 'warn');
});

test('worstStatus: fail важнее warn, warn важнее ok, skip не считается', () => {
  assert.equal(Diag.worstStatus([{ status: 'skip' }]), 'unknown');
  assert.equal(Diag.worstStatus([{ status: 'ok' }, { status: 'skip' }]), 'ok');
  assert.equal(Diag.worstStatus([{ status: 'ok' }, { status: 'warn' }]), 'warn');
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
    'hex ' + 'abcdef0123456789abcdef0123456789',
  ].join('\n');
  const clean = Diag.scrubText(dirty, [FAKE_WG_KEY, FAKE_AI_KEY]);
  for (const secret of [FAKE_WG_KEY, FAKE_AI_KEY, FAKE_LIC_KEY, FAKE_BS_KEY, FAKE_EMAIL, FAKE_UUID, 'TestPlayer', 'abcdef123456']) {
    assert.ok(!clean.includes(secret), 'утёк секрет: ' + secret);
  }
  assert.match(clean, /\[скрыто: ключ\]/);
  assert.match(clean, /\[скрыто: email\]/);
  assert.match(clean, /\[скрыто: id устройства\]/);
  assert.match(clean, /\[пользователь\]/);
});

test('buildReport: рабочий отчёт валиден, отчёт об ошибке чистит лог', () => {
  const run = { ranAt: FIXED_NOW.toISOString(), checks: [{ id: 'wg-api', title: 'Wargaming API', status: 'ok', detail: 'Всё хорошо.', checkedAt: FIXED_NOW.toISOString() }], worst: 'ok' };
  const work = Diag.buildReport({
    kind: 'work', version: '2.2.6', platform: 'win32', arch: 'x64', installId: INSTALL_ID,
    diagnostics: run.checks, counters: { battlesSeen: 5, refreshes: 10, errors: 0, uptimeSec: 600 },
    liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(work.ok, true, JSON.stringify(work.problems));
  assert.equal(work.report.kind, 'work');
  assert.equal(work.report.installId, INSTALL_ID);
  assert.equal(work.report.error, undefined);

  const err = Diag.buildReport({
    kind: 'error', version: '2.2.6', platform: 'win32', arch: 'x64', installId: INSTALL_ID,
    error: { name: 'TypeError', message: 'fail with key ' + FAKE_WG_KEY, stack: 'at foo (' + FAKE_PATH + ')' },
    diagnostics: run.checks, counters: { battlesSeen: 5, refreshes: 10, errors: 1, uptimeSec: 600 },
    logTail: ['ERROR boom ' + FAKE_EMAIL, 'INFO ok'],
    liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(err.ok, true, JSON.stringify(err.problems));
  const body = JSON.stringify(err.report);
  for (const secret of [FAKE_WG_KEY, FAKE_EMAIL, 'TestPlayer']) assert.ok(!body.includes(secret), 'утёк секрет: ' + secret);
  assert.equal(err.report.logTail.length, 2);
});

test('validateReport отклоняет мусор', () => {
  assert.deepEqual(Diag.validateReport({ kind: 'error' }), ['app', 'version', 'platform', 'installId', 'sentAt', 'diagnostics', 'counters', 'error']);
  assert.deepEqual(Diag.validateReport({
    kind: 'work', app: 'blitz-stats', version: '2.2.6', platform: 'win32', installId: INSTALL_ID,
    sentAt: FIXED_NOW.toISOString(), diagnostics: [], counters: {},
  }), []);
  assert.ok(Diag.validateReport({
    kind: 'work', app: 'blitz-stats', version: '2.2.6', platform: 'win32', installId: 'not-a-hash',
    sentAt: FIXED_NOW.toISOString(), diagnostics: [], counters: {},
  }).includes('installId'));
});

test('очередь: максимум 20, неудача сохраняет, успех очищает', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-diag-queue-'));
  const file = path.join(dir, 'reports-queue.json');
  const q = new Diag.ReportQueue({ filePath: file });
  for (let i = 0; i < 21; i += 1) q.enqueue({ kind: 'work', n: i });
  assert.equal(q.size(), 20);
  assert.equal(q.items[0].n, 1); // самый старый вытеснен
  const r1 = await q.flush(async () => false);
  assert.deepEqual(r1, { sent: 0, kept: 20 });
  let calls = 0;
  const r2 = await q.flush(async () => { calls += 1; return calls % 2 === 1; });
  assert.equal(r2.sent, 10);
  assert.equal(r2.kept, 10);
  const r3 = await q.flush(async () => true);
  assert.deepEqual(r3, { sent: 10, kept: 0 });
  assert.equal(q.size(), 0);
  // Файл пережил перезагрузку процесса: новый экземпляр видит очередь.
  q.enqueue({ kind: 'error', n: 99 });
  const q2 = new Diag.ReportQueue({ filePath: file });
  assert.equal(q2.size(), 1);
  assert.equal(q2.items[0].n, 99);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('отчёт больше лимита урезается или отклоняется', () => {
  const big = Diag.buildReport({
    kind: 'error', version: '2.2.6', platform: 'win32', installId: INSTALL_ID,
    error: { name: 'Error', message: 'x'.repeat(5000), stack: 'y'.repeat(20000) },
    diagnostics: [], counters: {}, logTail: Array.from({ length: 50 }, () => 'z'.repeat(2000)),
  });
  // Либо ужался до лимита, либо честно отклонён — но никогда не «ок» сверх лимита.
  if (big.ok) assert.ok(Buffer.byteLength(JSON.stringify(big.report), 'utf8') <= Diag.MAX_REPORT_BYTES);
  else assert.ok(big.problems.includes('too-big'));
});

test('masteryDiag: включается в отчёт и чистится от секретов', () => {
  const diag = {
    ver: '2.2.6', at: FIXED_NOW.toISOString(), ok: true, cached: false,
    entries: 3, withMark: 2, e75: 4, e75stats: 0, failedBatches: 0,
    retriedNoFields: false, rateLimited: false,
    shape: 'массив: tank_id,account_id,achievements [+achievements]',
    batches: [{ n: 3, ok: true, entries: 3, unreturned: 0, error: null }],
    // Грязное поле: в ошибке мог оказаться URL с ключом.
    error: 'request failed application_id=' + FAKE_WG_KEY,
  };
  const r = Diag.buildReport({
    kind: 'work', version: '2.2.6', platform: 'win32', installId: INSTALL_ID,
    diagnostics: [], counters: {}, masteryDiag: diag, liveSecrets: [FAKE_WG_KEY],
  });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.report.masteryDiag.e75, 4);
  assert.equal(r.report.masteryDiag.shape, 'массив: tank_id,account_id,achievements [+achievements]');
  assert.ok(!JSON.stringify(r.report).includes(FAKE_WG_KEY), 'ключ утёк через masteryDiag');
});

test('masteryDiag: слишком большая — урезается, потом выбрасывается', () => {
  const big = {
    ver: '2.2.6', at: FIXED_NOW.toISOString(), ok: true, cached: false,
    entries: 1, withMark: 1, e75: 0, e75stats: null, failedBatches: 0,
    retriedNoFields: false, rateLimited: false,
    shape: 'x'.repeat(9000),
    batches: [{ n: 1, ok: true, entries: 1, unreturned: 0, error: 'y'.repeat(9000) }],
    error: null,
  };
  const r = Diag.buildReport({
    kind: 'work', version: '2.2.6', platform: 'win32', installId: INSTALL_ID,
    diagnostics: [], counters: {}, masteryDiag: big,
  });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  // После урезания batches и shape поле либо ужалось, либо исчезло —
  // но отчёт валиден и в лимите.
  assert.ok(Buffer.byteLength(JSON.stringify(r.report), 'utf8') <= Diag.MAX_REPORT_BYTES);
  if (r.report.masteryDiag) assert.equal(r.report.masteryDiag.batches, undefined);
});

test('validateReport: masteryDiag — только объект или null', () => {
  const base = {
    kind: 'work', app: 'blitz-stats', version: '2.2.6', platform: 'win32', installId: INSTALL_ID,
    sentAt: FIXED_NOW.toISOString(), diagnostics: [], counters: {},
  };
  assert.deepEqual(Diag.validateReport(Object.assign({}, base, { masteryDiag: { e75: 4 } })), []);
  assert.deepEqual(Diag.validateReport(Object.assign({}, base, { masteryDiag: null })), []);
  assert.ok(Diag.validateReport(Object.assign({}, base, { masteryDiag: 'e75=4' })).includes('masteryDiag'));
});
