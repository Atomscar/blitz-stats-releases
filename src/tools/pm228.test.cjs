// ПМ 2.2.8: мега-аудит пп.2–9, clamp'ы П5, находки 07:26 и 07:46.
// Свежие дефолты первой фазой; известные значения для цифр.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Pm = require('../pm228.js');
const Integrity = require('../integrity.js');
const Diagnostics = require('../diagnostics.js');
const A4 = require('../section-a4.js');
const { createReplayWatcher } = require('../section-a12-watch.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('п.2 account reset: чужие поля очищены, свои и legacy усыновлены', () => {
  const store = {
    account: { account_id: 111 },
    careerFloor: { accountId: 111, regularBattles: 29209 },
    battleHistory: [{ battles: 1 }],
    masteryByTank: { 1: { m: 4 } },
    snapshots: [{ date: '2026-12-01', accountId: 111 }],
    replayFeed: [{ arenaId: 1 }],
    achievements: { accountId: 111, list: [] },
    serverSnapshots: { accountId: 111, snapshots: {} },
  };
  const r = Pm.resetAccountScoped(store, 222);
  assert.ok(r.changed && r.cleared.includes('careerFloor'));
  assert.strictEqual(store.careerFloor, null);
  assert.deepStrictEqual(store.battleHistory, []);
  assert.deepStrictEqual(store.masteryByTank, {});
  assert.strictEqual(store.accountScopedOwnerId, 222);
  // Тот же аккаунт повторно — ничего не трогаем.
  store.battleHistory = [{ battles: 1 }];
  store.account = { account_id: 222 };
  assert.strictEqual(Pm.resetAccountScoped(store, 222).changed, false);
  assert.strictEqual(store.battleHistory.length, 1);
  // П21UNM232 legacy без владельца и без доказательства: не усыновление и не
  // стирание — карантин поименно, поля у нового владельца пустые.
  const legacy = {
    account: null,
    battleHistory: [{ battles: 1 }],
    careerFloor: { accountId: 999 },
  };
  const adopted = Pm.resetAccountScoped(legacy, 222);
  assert.strictEqual(adopted.adopted, false);
  assert.deepStrictEqual(legacy.battleHistory, []);
  assert.strictEqual(legacy.careerFloor, null);
  assert.ok(adopted.quarantined.includes('battleHistory'));
  assert.strictEqual(
    legacy.accountScopedQuarantine232.entries[0].fields.battleHistory[0].battles,
    1,
  );
});

test('п.3 averages: round-trip одной схемы, legacy читается, bundled не вытесняет live', () => {
  const compact = { time: '2026-12-01T00:00:00.000Z', tanks: { 1: { mu: { b: 100 } } } };
  const t0 = Date.parse(compact.time);
  const written = Pm.writeAveragesCache(compact, t0, 'live'); // Ф31: реальное время
  assert.deepStrictEqual(Object.keys(written).sort(), ['data', 'fetchedAt', 'from', 'time']);
  const read = Pm.normalizeAveragesCache(written);
  assert.deepStrictEqual(read.data, compact.tanks);
  const legacy = Pm.normalizeAveragesCache({
    time: compact.time,
    tanks: compact.tanks,
    fetchedAt: 5,
  });
  assert.deepStrictEqual(legacy.data, compact.tanks);
  assert.ok(Pm.averagesCacheFresh(written, t0 + 6 * 24 * 3600 * 1000));
  assert.strictEqual(Pm.averagesCacheFresh(written, t0 + 8 * 24 * 3600 * 1000), null);
  const bundled = Pm.writeAveragesCache(compact, t0, 'bundled');
  assert.strictEqual(Pm.averagesCacheFresh(bundled, t0 + 2 * 3600 * 1000), null);
  assert.strictEqual(Pm.bundledMayReplace(written, '2026-11-01T00:00:00.000Z'), false);
  assert.strictEqual(Pm.bundledMayReplace(written, '2026-12-02T00:00:00.000Z'), true);
  assert.strictEqual(Pm.bundledMayReplace(null, compact.time), true);
});

test('п.4 пустой тик: повторный без save/broadcast, материальный — с ними', () => {
  const now = 1000000;
  assert.deepStrictEqual(
    Pm.emptyTickAction(
      { wasSkipped: true, hadError: false, wasOffline: false, lastBroadcastAt: now - 1000 },
      now,
    ),
    { save: false, broadcast: false, material: false },
  );
  assert.ok(Pm.emptyTickAction({ wasSkipped: false, lastBroadcastAt: now }, now).broadcast);
  assert.ok(
    Pm.emptyTickAction({ wasSkipped: true, hadError: true, lastBroadcastAt: now }, now).save,
  );
  assert.ok(Pm.emptyTickAction({ wasSkipped: true, lastBroadcastAt: now - 61000 }, now).broadcast);
});

test('clamp: известные значения и противоречие вместо подрезки', () => {
  const ok = Pm.deltaView(
    { battles: 29221, wins: 18103, damage: 53800000 },
    { battles: 29209, wins: 18095, damage: 53780000 },
  );
  assert.deepStrictEqual(
    [ok.battles, ok.wins, ok.damage, ok.winrate, ok.avgDamage, ok.contradiction],
    [12, 8, 20000, 66.66666666666667, 1667, false], // Ф31: полная точность,
  );
  // ПCZ5: 59,996% не округляется до 60,00 и не пересекает границу цвета.
  assert.strictEqual(
    Pm.deltaView({ battles: 25000, wins: 14999, damage: 0 }, { battles: 0, wins: 0, damage: 0 })
      .winrate,
    59.996,
  );
  const bad = Pm.deltaView(
    { battles: 100, wins: 90, damage: 10 },
    { battles: 98, wins: 80, damage: 20 },
  );
  assert.strictEqual(bad.wins, null); // 10 побед на 2 боя — не 2 и не 500%
  assert.strictEqual(bad.winrate, null);
  assert.strictEqual(bad.damage, null);
  assert.ok(bad.contradiction && bad.note);
  const fallen = Pm.deltaView({ battles: 90, wins: 50 }, { battles: 100, wins: 60 });
  assert.strictEqual(fallen.battles, null);
  assert.ok(fallen.contradiction);
  assert.strictEqual(Pm.honestPct(61, 100).value, 61);
  assert.strictEqual(Pm.honestPct(101, 100).value, null);
  assert.ok(Pm.honestPct(101, 100).contradiction);
});

test('п.5 валидатор ИИ: цифры из данных проходят, выдуманные и URL — нет', () => {
  const prompt =
    'Карьера: боёв 29209, винрейт 61.95%, средний урон 1841. Сессия: 12 боёв, винрейт 66.67%, урон 1950.';
  assert.ok(
    Pm.validateAiLongText(
      'Сессия 12 боёв, винрейт 66,67% выше карьеры 61,95%. Урон 1950 против 1841, разница 109.',
      prompt,
    ).ok,
  );
  const bad = Pm.validateAiLongText(
    'Винрейт 99.99%, урон 7777, смотри https://example.com',
    prompt,
  );
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.badNumbers.includes('99.99'));
});

test('grounding внутри validateAiLongText: чужая карьера и перевёрнутый исход — отказ', () => {
  const prompt =
    'ФАКТ: карьера_всего_боёв=39071; карьера_обычных_боёв=29209; сессия_боёв=2; сессия_побед=0; сессия_поражений=2; сессия_урон_сумма=5157; сессия_средний_урон=2579. Карьера: боёв 29209, винрейт 61.95%, средний урон 1841.';
  // 287 — бои танка из промпта под ярлыком карьеры: отказ, не показ.
  const alien = Pm.validateAiLongText(
    'Карьера: 287 боёв при винрейте 61,95% и среднем уроне 1841 — держи этот темп в следующих боях и дальше.',
    prompt + ' Танк: 287 боёв.',
  );
  assert.strictEqual(alien.ok, false);
  assert.ok(alien.reasons.some((r) => r.includes('карьеры')));
  // Поражения сессии названы победами: отказ.
  const flipped = Pm.validateAiLongText(
    'Сессия: 2 боя, последние бои — победы с суммарным уроном 5157 при среднем уроне 2579, винрейт карьеры 61,95%.',
    prompt,
  );
  assert.strictEqual(flipped.ok, false);
  // Честный текст со своими цифрами проходит (анти-вакуум).
  const honest = Pm.validateAiLongText(
    'Средний урон 1 841 при винрейте 61,95% — держи этот уровень в следующих боях, это твой реальный уровень игры сейчас.', // Ф31
    prompt,
  );
  assert.strictEqual(honest.ok, true, honest.reasons.join(';'));
});

test('07:26 CSV: BOM, запятая, анти-формула, кавычки', () => {
  const csv = Pm.buildCsv([
    ['Винрейт', 61.95],
    ['=cmd', 'a"b'],
    ['+7', -3],
  ]);
  const bytes = Buffer.from(csv, 'utf8');
  assert.deepStrictEqual([bytes[0], bytes[1], bytes[2]], [0xef, 0xbb, 0xbf]);
  assert.ok(csv.includes('"61,95"'));
  assert.ok(!csv.includes('61.95'));
  assert.ok(csv.includes('"\'=cmd"'));
  assert.ok(csv.includes('"a""b"'));
});

test('07:26 импорт: consent и мусор не применяются, честный skipped', () => {
  const cur = {
    betaChannel: false,
    autostart: false,
    errorReporting: false,
    refreshIntervalMs: 1000,
    widgetOpacity: 0.92,
    nickname: 'Mine',
    region: 'eu',
    theme: 'emblem',
  };
  const r = Pm.sanitizeImportedSettings(
    {
      betaChannel: true,
      autostart: true,
      errorReporting: true,
      analyticsOptIn: true,
      refreshIntervalMs: 0,
      widgetOpacity: 'мусор',
      nickname: { evil: 1 },
      region: 'xx',
      theme: 'hangar',
      unknownField: 1,
    },
    cur,
  );
  assert.strictEqual(r.settings.betaChannel, false);
  assert.strictEqual(r.settings.autostart, false);
  assert.strictEqual(r.settings.errorReporting, false);
  assert.strictEqual(r.settings.refreshIntervalMs, 0); // Ф31: ручной режим импортом
  assert.strictEqual(r.settings.widgetOpacity, 0.92);
  assert.strictEqual(r.settings.nickname, 'Mine');
  assert.strictEqual(r.settings.region, 'eu');
  assert.strictEqual(r.settings.theme, 'hangar');
  assert.ok(r.skipped.length >= 8);
  // Через section-a4 целиком, секреты текущего store сохраняются.
  const applied = A4.applySettingsBackup(
    { settings: Object.assign({ apiKey: 'KEEP' }, cur) },
    A4.parseSettingsBackup(
      JSON.stringify({
        kind: 'blitz-stats-settings-backup',
        version: 1,
        settings: { betaChannel: true, apiKey: 'EVIL', theme: 'aurora' },
      }),
    ),
  );
  assert.strictEqual(applied.store.settings.betaChannel, false);
  assert.strictEqual(applied.store.settings.apiKey, 'KEEP');
  assert.strictEqual(applied.store.settings.theme, 'aurora');
  assert.ok(applied.skipped.some((x) => x.field === 'betaChannel'));
});

test('п.6 extra-only: integrityDetail warn, не fail', () => {
  const detail = Integrity.integrityDetail({
    mode: 'full',
    checkedAt: new Date().toISOString(), // Ф31: режим и дата
    signature: { ok: true },
    bad: [],
    extra: ['junk.txt'],
    total: 10,
    checked: 10,
  });
  assert.strictEqual(detail.status, 'warn');
});

test('п.7 staged repair: реверификация ловит подмену пути и хэша', async () => {
  const crypto = require('node:crypto');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-pm228-'));
  const appDir = path.join(root, 'app');
  const staging = path.join(root, 'staging');
  fs.mkdirSync(path.join(staging, 'apply'), { recursive: true });
  fs.mkdirSync(appDir, { recursive: true });
  const data = Buffer.from('new exe bytes');
  const sha = Integrity.sha256Buffer(data);
  const manifest = {
    app: 'blitz-stats',
    kind: 'integrity-manifest',
    version: '2.2.8',
    files: Object.fromEntries(
      [
        'Blitz Stats.exe',
        'resources/app.asar',
        'resources/app.asar/main.js',
        'resources/app.asar/preload.js',
        'resources/app.asar/diagnostics.js',
        'resources/app.asar/integrity.js',
        'resources/app.asar/package.json',
        'resources/app.asar/renderer/index.html',
        'resources/app.asar/renderer/toast.html',
        'resources/app-update.yml',
      ].map((rel) => [rel, { size: data.length, sha256: sha }]),
    ), // Ф31: ключевые файлы манифеста
  };
  const bytes = Integrity.serializeManifest(manifest);
  const sig = Integrity.signManifest(bytes, priv);
  fs.writeFileSync(path.join(staging, 'apply', 'Blitz Stats.exe'), data);
  const plan = {
    version: '2.2.8',
    files: [
      {
        from: path.join(staging, 'apply', 'Blitz Stats.exe'),
        to: path.join(appDir, 'Blitz Stats.exe'),
        rel: 'Blitz Stats.exe',
        sha256: sha,
        size: data.length,
      },
    ],
  };
  fs.writeFileSync(path.join(staging, 'repair-plan.json'), JSON.stringify(plan));
  const opts = {
    appVersion: '2.2.8',
    appDir,
    manifest,
    manifestBytes: bytes,
    signatureB64: sig,
    publicKeyPem: pub,
  };
  const v1 = await Integrity.verifyStagedRepairPlan(staging, opts);
  assert.ok(v1.ok, v1.reason); // Ф31
  // Подмена цели вне каталога установки.
  plan.files[0].to = path.join(root, 'evil.exe');
  fs.writeFileSync(path.join(staging, 'repair-plan.json'), JSON.stringify(plan));
  assert.strictEqual((await Integrity.verifyStagedRepairPlan(staging, opts)).ok, false);
  // Подмена staged-файла после подготовки.
  plan.files[0].to = path.join(appDir, 'Blitz Stats.exe');
  fs.writeFileSync(path.join(staging, 'repair-plan.json'), JSON.stringify(plan));
  fs.writeFileSync(path.join(staging, 'apply', 'Blitz Stats.exe'), 'tampered!!!!!!');
  assert.strictEqual((await Integrity.verifyStagedRepairPlan(staging, opts)).ok, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('п.8 диагностика: статусы приёмника, scrub, таймаут проверки', async () => {
  // JH07-230: /health 200 сам по себе ok не даёт — нужна подтверждённая
  // доставка (reportState с ack), как в pr228/diagnostics. Без dep
  // секция честно «доставка не доказана» и ok понижается до warn
  // (негативный кейс ниже); фикстура без reportState устарела.
  const base = {
    hasApiKey: false,
    reportUrl: 'https://example.invalid/report',
    reportState: () => ({
      enabled: true,
      queued: 0,
      lastAckId: 'ack-1',
      lastAckAt: '2026-12-12T06:30:00Z',
    }),
  };
  const run = (status, over) =>
    Diagnostics.runDiagnostics(
      Object.assign({}, base, over || {}, {
        fetchText: async () => ({
          ok: status === 200,
          status,
          text: status === 200 ? '{"ok":true}' : '',
        }), // ПДОВ230: 200 без ok=true здоровье не доказывает
      }),
    );
  const internet = (r) => r.checks.find((c) => c.id === 'internet');
  assert.strictEqual(internet(await run(200)).status, 'ok');
  assert.strictEqual(internet(await run(405)).status, 'warn');
  assert.strictEqual(internet(await run(500)).status, 'fail');
  assert.strictEqual(internet(await run(403)).status, 'fail');
  // Негативный кейс JH07: тот же /health 200, но reportState не
  // передан — доставка не доказана, internet обязан быть warn, не ok.
  const noReport = internet(await run(200, { reportState: undefined }));
  assert.strictEqual(noReport.status, 'warn');
  assert.match(noReport.detail, /не доказан/);
  const scrubbed = Diagnostics.scrubText(
    'analyticsKey=abc123 token=xyz cookie=zzz Basic dXNlcg== discordClientId=42',
    [],
  );
  assert.ok(
    !scrubbed.includes('abc123') && !scrubbed.includes('xyz') && !scrubbed.includes('dXNlcg'),
  );
  const report = Diagnostics.buildReport({
    kind: 'work',
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    installId: 'a'.repeat(64),
    diagnostics: [
      { id: 'cache', title: 'token=secretvalue', status: 'ok', detail: 'ok', checkedAt: '' },
    ],
    counters: {},
  });
  assert.ok(!report.report.diagnostics[0].title.includes('secretvalue'));
  const slow = await Diagnostics.runDiagnostics({
    hasApiKey: false,
    deadlineMs: 300,
    uiSelfCheck: () => new Promise((r) => setTimeout(() => r({ buttons: 1 }), 5000)),
  });
  assert.strictEqual(slow.checks.find((c) => c.id === 'ui').status, 'fail');
});

test('07:46 watcher: очередь, начальный скан, стабильность, retry, самовосстановление', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-watch-'));
  fs.writeFileSync(path.join(dir, 'old.wotbreplay'), 'old');
  const delivered = [];
  let failFirst = true;
  const w = createReplayWatcher({
    fs,
    debounceMs: 20,
    stableMs: 30,
    retryMs: 30,
    onFiles: (names) => {
      delivered.push(...names);
      if (failFirst && names.includes('a.wotbreplay')) {
        failFirst = false;
        return { failed: ['a.wotbreplay'] };
      }
      return { failed: [] };
    },
  });
  assert.strictEqual(w.start(dir).state, 'watching');
  await sleep(250);
  assert.ok(delivered.includes('old.wotbreplay'), 'начальный скан: ' + delivered);
  fs.writeFileSync(path.join(dir, 'a.wotbreplay'), 'a');
  fs.writeFileSync(path.join(dir, 'b.wotbreplay'), 'b');
  await sleep(600);
  assert.ok(delivered.includes('b.wotbreplay'));
  assert.ok(
    delivered.filter((n) => n === 'a.wotbreplay').length >= 2,
    'retry после fail: ' + delivered,
  );
  w.stop();
  // Папка появилась позже — watcher оживает сам.
  const late = path.join(dir, 'late');
  const w2 = createReplayWatcher({
    fs,
    debounceMs: 10,
    stableMs: 10,
    retryMs: 30,
    onFiles: () => ({ failed: [] }),
  });
  assert.strictEqual(w2.start(late).state, 'missing');
  fs.mkdirSync(late);
  await sleep(300);
  assert.strictEqual(w2.status().state, 'watching');
  w2.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ПХОТ229: импорт горячих клавиш валидируется тем же validateAccelerator', () => {
  const comma = Pm.sanitizeImportedSettings({ widgetHotkey: 'Ctrl+Shift+B' }, {}); // Ф31;
  assert.deepStrictEqual(comma.applied, ['widgetHotkey']);
  assert.strictEqual(comma.settings.widgetHotkey, 'CommandOrControl+Shift+B');
  for (const bad of ['Shift+B', 'Cmd+Shift+B', 'Foo+Bar', 'Ctrl+Shift+Foo']) {
    const r = Pm.sanitizeImportedSettings({ widgetHotkey: bad }, {});
    assert.deepStrictEqual(r.applied, [], bad);
    assert.strictEqual(r.skipped.length, 1, bad);
    assert.strictEqual(r.settings.widgetHotkey, undefined, bad);
  }
  const off = Pm.sanitizeImportedSettings(
    { widgetHotkey: '' },
    { widgetHotkey: 'CommandOrControl+Shift+B' },
  );
  assert.deepStrictEqual(off.applied, ['widgetHotkey']);
  assert.strictEqual(off.settings.widgetHotkey, '');
});
