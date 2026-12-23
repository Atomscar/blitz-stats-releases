// П22ISO232: канон явной очистки аккаунта. Живой вид техники, карты по
// аккаунтам (полы карьеры, квесты) и живые карты турниров/сырого сезона
// не переживают явную очистку, выход и смену ключа; обычная смена
// аккаунта историю прежнего сохраняет. Свежий store, дефолты.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web'); // П22TOP232 зеркало на уровень глубже
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const core = require(path.join(SRC, 'career-floor-core.js'));
const floor = require(path.join(SRC, 'career-floor.js'));

const seg = (from, to) => {
  const a = main.indexOf(from);
  const b = main.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return main.slice(a, b);
};
const NEED = [
  'vehiclesView = null',
  'vehiclesError = null',
  'lastVehiclesFetch = 0',
  "setStoreField('careerFloorByAccount', {})",
  'store.settings.questsByAccount = {}',
  'store.settings.questsUnlocked = {}',
  'CareerFloor.clearLoadedCareerMaps232()',
];
const checkSeg = (s, need) => need.every((x) => s.includes(x));

test('П22ISO232 явная очистка/выход/смена ключа гасят вид, карты и живые карты', () => {
  const clear = seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'");
  const logout = seg('async function wgLogout()', 'function wgAuthState()');
  const key = seg('keyChanged = true;', 'if (typeof s.gpuSafeMode');
  for (const [name, s] of [
    ['clear', clear],
    ['logout', logout],
    ['key', key],
  ]) {
    assert.ok(checkSeg(s, NEED), name + ': нет полного канона очистки');
    // seeded: удаление любого пункта канона краснит проверку поименно
    for (const x of NEED)
      assert.strictEqual(checkSeg(s.replace(x, ''), NEED), false, name + ' seeded ' + x);
  }
});

test('П22ISO232 импорт гасит живые карты, обычная смена аккаунта историю сохраняет', () => {
  const imp = seg('П27EW-VO11', 'resetWatchlistView()');
  assert.ok(imp.includes('CareerFloor.clearLoadedCareerMaps232()'));
  assert.ok(imp.includes('vehiclesView = null'));
  const sel = seg('async function selectAccount', 'async function fetchAchSections');
  assert.ok(sel.includes('vehiclesView = null'));
  assert.ok(!sel.includes('clearLoadedCareerMaps232'), 'смена аккаунта живые карты не стирает');
  assert.ok(!sel.includes("setStoreField('careerFloorByAccount', {})"));
  assert.ok(!sel.includes('store.settings.questsByAccount = {}'));
});

test('П22ISO232 живые карты: очистка даёт пустой ответ тому же аккаунту', () => {
  core.noteLoadedTournaments(424242, 'eu', 2969);
  core.noteRawRatedSeason(424242, 'eu', 6893, 4000);
  assert.strictEqual(core.loadedTournaments(424242, 'eu'), 2969);
  assert.deepStrictEqual(core.rawRatedSeason(424242, 'eu'), { battles: 6893, wins: 4000 });
  floor.clearLoadedCareerMaps232();
  assert.strictEqual(core.loadedTournaments(424242, 'eu'), null);
  assert.strictEqual(core.rawRatedSeason(424242, 'eu'), null);
});

test('П22ISO232 канон слияния/пригодности копии: карта полов в списках exe и web', (t) => {
  const bound = main
    .split('\n')
    .filter((l) => l.includes('ACCOUNT_BOUND_SECTIONS =') || l.includes('const boundZDH ='));
  assert.strictEqual(bound.length, 2);
  for (const l of bound) {
    assert.ok(
      l.includes(
        "'snapshotsByAccount', 'userSectionsByAccount', 'historySectionsByAccount', 'careerFloorByAccount', 'careerFloor'",
      ), // П23USL232 карта разделов в каноне слияния поименно
      'exe канон без карты полов',
    );
    assert.strictEqual(
      l.replace("'careerFloorByAccount', ", '').includes('careerFloorByAccount'),
      false,
      'seeded',
    );
  }
  if (!fs.existsSync(path.join(WEB, 'blitz-store-backup.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const webBackup = fs.readFileSync(path.join(WEB, 'blitz-store-backup.js'), 'utf8');
  assert.ok(
    webBackup.includes(
      "'snapshotsByAccount', 'userSectionsByAccount', 'historySectionsByAccount', 'careerFloorByAccount', 'careerFloor'",
    ), // П23USL232 как exe
    'web канон без карты полов',
  );
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const reset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  for (const x of [
    'store.snapshotsByAccount = {}',
    'store.userSectionsByAccount = {}', // П23USL232 явная очистка гасит разделы
    'store.careerFloorByAccount = {}',
    'store.settings.questsByAccount = {}',
    'store.settings.questsUnlocked = {}',
  ]) {
    assert.ok(reset.includes(x), 'web reset без ' + x);
    assert.strictEqual(reset.replace(x, '').includes(x), false, 'seeded web ' + x);
  }
  const scoped = web.slice(
    web.indexOf('function clearAccountScopedWeb'),
    web.indexOf('function quarantineUnmarkedScopedWeb'),
  );
  assert.ok(!scoped.includes('questsByAccount'), 'web смена аккаунта карту квестов сохраняет');
});

test('DH1158D22-ZMR01 канон полей аккаунта целиком в списках слияния и пригодности копии', (t) => {
  const canon = Object.keys(require(path.join(SRC, 'pm228.js')).ACCOUNT_SCOPED_FIELDS);
  const companions = [
    'recentNicks',
    'recentNicknames',
    'achMetaRegion',
    'achMetaAt',
    'achMetaLang',
    'achSectionsRegion',
    'achSectionsAt',
    'achSectionsLang',
    'achSectionsFailKey',
    'achSectionsFailUntil',
  ]; // спутники сами данные копии не доказывают (ZEO), в пригодности исключены поименно
  const listOf = (src, name) => {
    const m = src.match(new RegExp(name + '\\s*=\\s*\\[(.*?)\\];', 's'));
    assert.ok(m, 'список не найден: ' + name);
    return [...m[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]);
  };
  const missing = (fields, list, excl) =>
    fields.filter((f) => !list.includes(f) && !(excl || []).includes(f));
  const merge = listOf(main, 'ACCOUNT_BOUND_SECTIONS');
  const bak = listOf(main, 'boundZDH');
  assert.deepStrictEqual(missing(canon, merge), [], 'exe слияние без полей канона');
  assert.deepStrictEqual(missing(canon, bak, companions), [], 'exe пригодность без полей канона');
  // seeded: новое поле канона без списка краснит детектор поименно
  assert.deepStrictEqual(missing([...canon, 'seededField232'], merge), ['seededField232']);
  assert.deepStrictEqual(missing([...canon, 'seededField232'], bak, companions), [
    'seededField232',
  ]);
  for (const f of [
    'sessionSnapshot',
    'lastApiError',
    'refreshRetryAt',
    'refreshRetryAttempt',
    'lastGoodDataAt',
    'lastFetchAt',
  ]) {
    assert.ok(merge.includes(f) && bak.includes(f), 'шестёрка канона: ' + f);
  }
  if (!fs.existsSync(path.join(WEB, 'blitz-store-backup.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const webBackupSrc = fs.readFileSync(path.join(WEB, 'blitz-store-backup.js'), 'utf8');
  const webMerge = listOf(webBackupSrc, 'ACCOUNT_BOUND_SECTIONS');
  assert.deepStrictEqual(missing(canon, webMerge), [], 'web слияние без полей канона');
  assert.deepStrictEqual(missing([...canon, 'seededField232'], webMerge), ['seededField232']);
  // явная пустота времени последнего запроса того же аккаунта не воскресает
  const B = require(path.join(WEB, 'blitz-store-backup.js'));
  const acc = { account_id: 424242, nickname: 'Probe', region: 'eu' };
  const bakStore = {
    schemaVersion: 1,
    settings: { nickname: 'Probe', region: 'eu' },
    account: acc,
    career: { accountId: 424242, regularBattles: 100, wins: 50 },
    lastFetchAt: '2026-12-20T00:00:00.000Z',
    sessionSnapshot: { baseBattles: 90 },
    storeRev: 1000,
  };
  const primStore = {
    schemaVersion: 1,
    settings: { nickname: 'Probe', region: 'eu' },
    account: acc,
    career: { accountId: 424242, regularBattles: 101, wins: 51 },
    lastFetchAt: null,
    sessionSnapshot: null,
    storeRev: 2000,
  };
  const merged = B.loadWithBackup(JSON.stringify(primStore), JSON.stringify(bakStore));
  assert.strictEqual(merged.store.lastFetchAt, null, 'явная пустота lastFetchAt уважается');
  assert.strictEqual(merged.store.sessionSnapshot, null, 'явная пустота sessionSnapshot уважается');
  // скалярная метка свежести — данные для пригодности копии
  assert.strictEqual(
    B.canWriteBackup(
      JSON.stringify({
        schemaVersion: 1,
        settings: { theme: 'dark' },
        lastFetchAt: new Date().toISOString(),
      }),
    ),
    true,
  );
});

test('П22ES232 сэмплы expected: канон, seeded чужой сэмпл не переживает смену владельца', () => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  const W = require(path.join(SRC, 'section-a13-wn8.js'));
  assert.deepStrictEqual(Pm.ACCOUNT_SCOPED_FIELDS.expectedSamples, []);
  // явные пути поименно + seeded: удаление очистки краснит проверку
  const paths = [
    [
      'clear',
      seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'"),
      "'expectedSamples'",
    ],
    [
      'logout',
      seg('async function wgLogout()', 'function wgAuthState()'),
      "setStoreField('expectedSamples', [])",
    ],
    ['key', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode'), "'expectedSamples'"],
  ];
  for (const [name, s, needle] of paths) {
    assert.ok(s.includes(needle), name + ': сэмплы expected не чистятся');
    assert.strictEqual(s.replace(needle, '').includes(needle), false, name + ' seeded');
  }
  const own = {
    tankId: 1,
    battles: 100,
    wins: 55,
    damageTotal: 150000,
    frags: 100,
    spotted: 100,
    droppedCapture: 50,
  };
  const foreign = {
    tankId: 1,
    accountId: 999,
    battles: 10000,
    wins: 5000,
    damage: 15000000,
    frags: 10000,
    spotted: 10000,
    droppedCapture: 5000,
  };
  const tableOf = (store) => W.buildExpectedTable(W.samplesFromStore(store)).tanks['1'];
  const seeded = () => ({
    account: { account_id: 42, region: 'eu' },
    accountScopedOwnerId: 42,
    accountScopedOwnerRegion: 'eu',
    topTanks: [own],
    expectedSamples: [foreign],
  });
  // обычный перезапуск того же владельца сэмплы не теряет (данные владельца)
  assert.deepStrictEqual([tableOf(seeded()).players, tableOf(seeded()).battles], [2, 10100]);
  // читатель без доказанного владельца seeded-сэмплу не доверяет
  for (const mutate of [
    (st) => {
      delete st.accountScopedOwnerId;
    },
    (st) => {
      st.accountScopedOwnerId = 43;
    },
    (st) => {
      st.accountScopedOwnerRegion = 'na';
    },
    (st) => {
      st.account = null;
    },
  ]) {
    const st = seeded();
    mutate(st);
    assert.deepStrictEqual([tableOf(st).players, tableOf(st).battles], [1, 100]);
  }
  // смена аккаунта: канон чистит, таблица следующего — только его танки
  const st = seeded();
  const res = Pm.resetAccountScoped(st, 43, 'eu');
  assert.ok(res.cleared.includes('expectedSamples'), 'смена владельца не чистит сэмплы');
  assert.deepStrictEqual(st.expectedSamples, []);
  st.account = { account_id: 43, region: 'eu' };
  st.topTanks = [own];
  assert.deepStrictEqual([tableOf(st).players, tableOf(st).battles], [1, 100]);
  // неизвестный владелец: сэмплы в карантин поименно, не усыновление по чужому id
  const unmarked = { topTanks: [], expectedSamples: [foreign] };
  const q = Pm.resetAccountScoped(unmarked, 43, 'eu');
  assert.ok(q.quarantined.includes('expectedSamples'), 'немеченые сэмплы не в карантине');
  assert.deepStrictEqual(unmarked.expectedSamples, []);
});

test('П22LBT232 метка лёгкой проверки: канон, смена владельца, карантин, явные пути', () => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.lastBattleTimeCheckedAt, null);
  const seeded = () => ({
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    lastBattleTimeCheckedAt: 1766400000000,
  });
  // тот же владелец метку не теряет
  const own = seeded();
  Pm.resetAccountScoped(own, 111, 'eu');
  assert.strictEqual(own.lastBattleTimeCheckedAt, 1766400000000);
  // смена владельца чистит поименно (seeded: до ремонта значение переживало)
  const st = seeded();
  const res = Pm.resetAccountScoped(st, 222, 'eu');
  assert.ok(res.cleared.includes('lastBattleTimeCheckedAt'), 'смена владельца не чистит метку');
  assert.strictEqual(st.lastBattleTimeCheckedAt, null);
  // немеченый владелец: метка в карантин поименно, не усыновление
  const unmarked = { lastBattleTimeCheckedAt: 1766400000000 };
  const q = Pm.resetAccountScoped(unmarked, 222, 'eu');
  assert.ok(q.quarantined.includes('lastBattleTimeCheckedAt'), 'немеченая метка не в карантине');
  assert.strictEqual(unmarked.lastBattleTimeCheckedAt, null);
  // явные пути поименно + seeded: удаление очистки краснит проверку
  const needle = "setStoreField('lastBattleTimeCheckedAt', null)";
  for (const [name, s] of [
    ['clear', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['logout', seg('async function wgLogout()', 'function wgAuthState()')],
    ['key', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode')],
  ]) {
    assert.ok(s.includes(needle), name + ': метка проверки не чистится');
    assert.strictEqual(s.replace(needle, '').includes(needle), false, name + ' seeded');
  }
  // списки слияния и пригодности копии несут поле канона (как lastFetchAt)
  const boundLines = main
    .split('\n')
    .filter((l) => l.includes('ACCOUNT_BOUND_SECTIONS =') || l.includes('const boundZDH ='));
  assert.strictEqual(boundLines.length, 2);
  for (const l of boundLines) {
    assert.ok(l.includes("'lastFetchAt', 'lastBattleTimeCheckedAt'"), 'список без метки проверки');
    assert.strictEqual(
      l.replace(", 'lastBattleTimeCheckedAt'", '').includes("'lastBattleTimeCheckedAt'"),
      false,
      'seeded список',
    );
  }
});

test('П22TOP232 выход гасит поколения топа и сессии, перезагрузка сверяет владельца', (t) => {
  const logout = seg('async function wgLogout()', 'function wgAuthState()');
  const reload = seg('async function reloadTopTanks()', '// 2.1.9: account/info');
  const clear = seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'");
  const key = seg('keyChanged = true;', 'if (typeof s.gpuSafeMode');
  // выход тем же правилом, что очистка и смена ключа: все три поколения
  for (const [name, s] of [
    ['clear', clear],
    ['logout', logout],
    ['key', key],
  ]) {
    for (const g of ['accountGen', 'sessionGen', 'topTanksGen']) {
      const hit = s.includes(g + '++') || s.includes('++' + g);
      assert.ok(hit, name + ': поколение ' + g + ' не гасится');
    }
  }
  // seeded: удаление гашения топа/сессии из выхода краснит проверку поименно
  const gensOf = (s) => ['sessionGen++', 'topTanksGen++'].every((g) => s.includes(g));
  assert.ok(gensOf(logout), 'logout: нет гашения сессии и топа');
  for (const g of ['sessionGen++', 'topTanksGen++'])
    assert.strictEqual(gensOf(logout.replace(g, '')), false, 'logout seeded ' + g);
  // перезагрузка: владелец захвачен до ожидания, после — поколение и личность
  const need = [
    'const acc = store.account; const accGen = accountGen;',
    'await fetchTopTanks(acc, k.key, gen)',
    'accGen !== accountGen',
    'Number(store.account.account_id) !== Number(acc.account_id)',
    "replace(/^com$/, 'na')",
    'gen !== topTanksGen',
  ];
  for (const x of need) {
    assert.ok(reload.includes(x), 'reload без ' + x);
    assert.strictEqual(reload.replace(x, '').includes(x), false, 'reload seeded ' + x);
  }
  // страж стоит до записи топа, обычная перезагрузка без выхода пишет как раньше
  assert.ok(
    reload.indexOf('accGen !== accountGen') < reload.indexOf("setStoreField('topTanks', next)"),
  );
  assert.ok(reload.includes("setStoreField('topTanks', next)"));
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const wReload = web.slice(
    web.indexOf('async function reloadTopTanks()'),
    web.indexOf('// 2.1.8.7: резервная база имён танков'),
  );
  const wReset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  // выход web идёт через resetAccountState: accountGen и topTanksGen гасятся
  assert.ok(
    wReset.includes('accountGen++') && wReset.includes('topTanksGen++'),
    'web reset поколения',
  );
  for (const x of [
    'const acc = store.account; const accGen = accountGen;',
    'accGen !== accountGen',
    'Number(store.account.account_id) !== Number(acc.account_id)',
  ]) {
    assert.ok(wReload.includes(x), 'web reload без ' + x);
    assert.strictEqual(wReload.replace(x, '').includes(x), false, 'web reload seeded ' + x);
  }
  assert.ok(wReload.indexOf('accGen !== accountGen') < wReload.indexOf('store.topTanks = next'));
});

test('П23DP232 обратный паритет: разделы слияния вне канона — только намеренные исключения', (t) => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  const canon = Object.keys(Pm.ACCOUNT_SCOPED_FIELDS);
  const listOf = (src, name) => {
    const m = src.match(new RegExp(name + '\\s*=\\s*\\[(.*?)\\];', 's'));
    assert.ok(m, 'список не найден: ' + name);
    return [...m[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]);
  };
  // Намеренные исключения поименно: recentNicknames — настройки,
  // карты ключуются парой «аккаунт и регион» и переживают смену.
  // П23RN234: recentNicks теперь в каноне и гаснет всеми путями.
  const EXCEPTIONS = [
    'recentNicknames',
    'snapshotsByAccount',
    'userSectionsByAccount', // П23USL232 лёгкие разделы вне предела снимков, ключ — пара ID+регион
    'historySectionsByAccount', // П23HS232 история аккаунтов, ключ — пара ID+регион
    'careerFloorByAccount',
  ];
  const extra = (list) => list.filter((f) => !canon.includes(f));
  assert.deepStrictEqual(
    extra(listOf(main, 'ACCOUNT_BOUND_SECTIONS')),
    EXCEPTIONS,
    'exe слияние: раздел вне канона без причины',
  );
  assert.deepStrictEqual(
    extra(listOf(main, 'boundZDH')),
    [
      'snapshotsByAccount',
      'userSectionsByAccount',
      'historySectionsByAccount',
      'careerFloorByAccount',
    ],
    'exe пригодность: раздел вне канона без причины',
  );
  // seeded: новый раздел слияния без канона и без исключения краснит поименно
  assert.deepStrictEqual(extra([...listOf(main, 'ACCOUNT_BOUND_SECTIONS'), 'seededSection232']), [
    ...EXCEPTIONS,
    'seededSection232',
  ]);
  // карьера и прогресс дня — в каноне поименно, не исключения
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.career, null, 'карьера вне канона сброса');
  assert.strictEqual(
    Pm.ACCOUNT_SCOPED_FIELDS.dailyProgress,
    null,
    'прогресс дня вне канона сброса',
  );
  // проба: смена известного владельца гасит карьеру и прогресс дня
  const s1 = {
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    career: { accountId: 111, regularBattles: 100 },
    dailyProgress: { battles: 5, wins: 3 },
    battleHistory: [{ accountId: 111 }],
  };
  Pm.resetAccountScoped(s1, 222, 'eu');
  assert.strictEqual(s1.career, null, 'карьера прежнего пережила смену владельца');
  assert.strictEqual(s1.dailyProgress, null, 'прогресс дня прежнего пережил смену владельца');
  // проба: неизвестный владелец — карьера и прогресс дня в карантин, не новому
  const s2 = {
    career: { regularBattles: 100 },
    dailyProgress: { battles: 5 },
    battleHistory: [{ battles: 1 }],
  };
  const r2 = Pm.resetAccountScoped(s2, 222, 'eu');
  assert.strictEqual(s2.career, null, 'карьера без метки не карантинирована');
  assert.strictEqual(s2.dailyProgress, null, 'прогресс дня без метки не карантинирован');
  assert.ok(
    r2.quarantined.includes('career') && r2.quarantined.includes('dailyProgress'),
    'карантин без карьеры/прогресса поименно',
  );
  // тот же владелец свою карьеру и прогресс не теряет
  const s3 = {
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    career: { accountId: 111, regularBattles: 100 },
    dailyProgress: { battles: 5 },
  };
  Pm.resetAccountScoped(s3, 111, 'eu');
  assert.strictEqual(s3.career.regularBattles, 100, 'тот же владелец потерял карьеру');
  assert.strictEqual(s3.dailyProgress.battles, 5, 'тот же владелец потерял прогресс дня');
  // явные пути поименно гасят прогресс дня (карьера уже гасилась)
  for (const [name, s] of [
    ['clear', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['logout', seg('async function wgLogout()', 'function wgAuthState()')],
    ['key', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode')],
  ]) {
    assert.ok(
      s.includes("setStoreField('dailyProgress', null)"),
      name + ': прогресс дня не гасится',
    );
    assert.strictEqual(
      s
        .replace("setStoreField('dailyProgress', null)", '')
        .includes("setStoreField('dailyProgress', null)"),
      false,
      name + ' seeded dailyProgress',
    );
  }
  if (!fs.existsSync(path.join(WEB, 'blitz-store-backup.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const webMerge = listOf(
    fs.readFileSync(path.join(WEB, 'blitz-store-backup.js'), 'utf8'),
    'ACCOUNT_BOUND_SECTIONS',
  );
  // web: те же исключения; aiPollinationsLastAt с П23AB234 в каноне exe
  assert.deepStrictEqual(
    webMerge.filter((f) => !canon.includes(f)),
    [
      'snapshotsByAccount',
      'userSectionsByAccount', // П23USL232 как exe
      'historySectionsByAccount', // П23HS232 как exe
      'careerFloorByAccount',
      'recentNicknames',
    ],
    'web слияние: раздел вне канона без причины',
  );
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const webCanon = web.slice(
    web.indexOf('const ACCOUNT_SCOPED_FIELDS_WEB'),
    web.indexOf('function clearAccountScopedWeb'),
  );
  assert.ok(/\bcareer: null/.test(webCanon), 'web канон без карьеры');
  assert.ok(/\bdailyProgress: null/.test(webCanon), 'web канон без прогресса дня');
});

test('П23QK232 карантин немаркированных данных гасится явной очисткой, выходом и сменой ключа', (t) => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  // Проба на настоящем модуле сброса: карантин создан, живые поля очищены.
  const st = {
    battleHistory: [{ battles: 1 }],
    goals: [{ id: 1 }],
    career: { regularBattles: 100 },
  };
  const r = Pm.resetAccountScoped(st, 222, 'eu');
  assert.ok(r.quarantined.includes('battleHistory'), 'карантин не создан пробой');
  assert.strictEqual(st.accountScopedQuarantine232.entries.length, 1);
  assert.deepStrictEqual(st.battleHistory, []);
  // Карантин вне канона смены аккаунта поименно: обычная смена его не
  // стирает (паритет web clearAccountScopedWeb), гасят только явные пути.
  assert.ok(
    !Object.hasOwn(Pm.ACCOUNT_SCOPED_FIELDS, 'accountScopedQuarantine232'),
    'карантин в каноне смены аккаунта — обычная смена сотрёт его молча',
  );
  const needle = "setStoreField('accountScopedQuarantine232', null)";
  for (const [name, s] of [
    ['clear', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['logout', seg('async function wgLogout()', 'function wgAuthState()')],
    ['key', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode')],
  ]) {
    assert.ok(s.includes(needle), name + ': карантин немаркированных данных не гасится');
    assert.strictEqual(s.replace(needle, '').includes(needle), false, name + ' seeded карантин');
  }
  // Обычная смена аккаунта карантин сохраняет, как сайт.
  const sel = seg('async function selectAccount', 'async function fetchAchSections');
  assert.ok(!sel.includes(needle), 'смена аккаунта карантин не стирает');
  // Полное удаление данных сносит папку целиком — карантин с хранилищем.
  const del = seg("ipcMain.handle('delete-all-data'", "ipcMain.handle('set-daily-goals'");
  assert.ok(
    del.includes('fs.rmSync(path.join(dir, name), { recursive: true, force: true })'),
    'delete-all-data: папка данных не сносится целиком',
  );
  assert.strictEqual(
    del
      .replace('fs.rmSync(path.join(dir, name), { recursive: true, force: true })', '')
      .includes('fs.rmSync(path.join(dir, name)'),
    false,
    'delete-all-data seeded',
  );
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const wReset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  const wNeedle = 'store.accountScopedQuarantine232 = null';
  assert.ok(wReset.includes(wNeedle), 'web явный сброс карантин не гасит');
  assert.strictEqual(wReset.replace(wNeedle, '').includes(wNeedle), false, 'web seeded карантин');
  const wScoped = web.slice(
    web.indexOf('function clearAccountScopedWeb'),
    web.indexOf('function quarantineUnmarkedScopedWeb'),
  );
  assert.ok(!wScoped.includes(wNeedle), 'web смена аккаунта карантин не стирает');
});

test('П23WG234 очистка аккаунта гасит и отзывает токен Wargaming, prolongate сверяет владельца', () => {
  const clear = seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'");
  for (const x of [
    "setStoreField('wgAuth', null)",
    'authProlongateAbortZEZ.abort()',
    "'/wot/auth/logout/'",
    "session.fromPartition('wg-auth').clearStorageData()",
  ]) {
    assert.ok(clear.includes(x), 'clear-account без ' + x);
    assert.strictEqual(clear.replace(x, '').includes(x), false, 'seeded ' + x);
  }
  const prolong = seg('async function maybeProlongateToken()', 'function wgAuthAppId()');
  assert.ok(
    prolong.includes('String(store.account.account_id) !== String(a.account_id)'),
    'prolongate без сверки владельца токена с текущим аккаунтом',
  );
});

test('П23OWN234 паритет сбросов памяти: очистка, выход и смена ключа поименно', () => {
  const segOf = (text, from, to) => {
    const a = text.indexOf(from);
    assert.ok(a >= 0, 'сегмент не найден: ' + from);
    return text.slice(a, text.indexOf(to, a));
  };
  const check = (text) => {
    const paths = {
      очистка: segOf(text, "ipcMain.handle('clear-account'", "ipcMain.handle('wg-logout'"),
      выход: segOf(text, 'async function wgLogout()', "ipcMain.handle('clear-account'"),
      'смена ключа': segOf(text, 'store.settings.apiKey = nk', 'typeof s.gpuSafeMode'),
    };
    for (const [name, seg] of Object.entries(paths)) {
      assert.ok(seg.includes('resetCopyRegistry230()'), name + ': реестр копирования не сброшен');
      assert.ok(seg.includes('diagAccountChanged()'), name + ': метка диагностики не зовётся');
      assert.ok(seg.includes('authProlongateAbortZEZ.abort()'), name + ': продление не отменено');
      assert.ok(seg.includes('/wot/auth/logout/'), name + ': токен не отзывается на сервере');
      assert.ok(seg.includes("fromPartition('wg-auth')"), name + ': партиция входа не чистится');
    }
  };
  check(main);
  assert.throws(
    () =>
      check(
        main.replace(
          'async function wgLogout() { diagAccountChanged();',
          'async function wgLogout() {',
        ),
      ),
    /выход: метка диагностики/,
  );
});
