// Детектор P3 контроля качества 23 Dec 2026 03:49 CET: скалярные метки
// свежести и повтора прежнего аккаунта (время последнего запроса, время
// последних хороших данных, последняя ошибка, время повтора и счётчик
// попыток) гаснут на всех трёх явных путях — очистка аккаунта, выход из
// Wargaming и смена ключа, — вместе с живым таймером повтора, троттлом
// запроса и флагом офлайна в памяти. Полный проход класса: все скалярные
// метки канона аккаунтно-связанных секций на тех же трёх путях поименно
// (включая метки серверных снимков на смене ключа). На сайте тот же набор
// уже гасит ACCOUNT_SCOPED_FIELDS_WEB в resetAccountState — сверка поименно.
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
  path.join(SRC, '..', '..', 'blitz-stats-web');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const seg = (from, to) => {
  const a = main.indexOf(from);
  const b = main.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return main.slice(a, b);
};
const paths = () => [
  ['clear-account', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
  ['wgLogout', seg('async function wgLogout()', 'function wgAuthState()')],
  ['keyChanged', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode')],
];
// пять меток находки поименно с их пустыми значениями канона
const FIVE = [
  "setStoreField('lastFetchAt', null)",
  "setStoreField('lastGoodDataAt', null)",
  "setStoreField('lastApiError', null)",
  "setStoreField('refreshRetryAt', null)",
  "setStoreField('refreshRetryAttempt', 0)",
];
const MEMORY = ['clearStatsRetry()', 'lastApiFetch = 0', 'wgOffline = false'];
// остальные скалярные метки канона: имя поля обязано стоять в пути
const SCALARS = [
  'lastBattleTime',
  'lastBattleTimeCheckedAt',
  'lastServerSnapsFetchAt',
  'serverSnapsStatus',
  'achMetaAt',
  'achSectionsAt',
  'achSectionsFailUntil',
  'lastMasteryDiag',
  'sessionSnapshot',
];

test('П23FR232 пять меток свежести и память повтора гаснут на трёх явных путях', () => {
  for (const [name, s] of paths()) {
    for (const needle of [...FIVE, ...MEMORY]) {
      assert.ok(s.includes(needle), name + ': метка переживает явную очистку — ' + needle);
      // seeded: удаление очистки краснит проверку поименно
      assert.strictEqual(
        s.replace(needle, '').includes(needle) &&
          [...FIVE, ...MEMORY].every((x) => s.replace(needle, '').includes(x)),
        false,
        name + ' seeded ' + needle,
      );
    }
  }
});

test('П23FR232 полный проход: скалярные метки канона на трёх путях поименно', () => {
  for (const [name, s] of paths()) {
    for (const f of SCALARS) {
      assert.ok(s.includes("'" + f + "'"), name + ': скалярная метка канона вне очистки — ' + f);
    }
  }
  // канон pm228 несёт пять меток теми же пустыми значениями
  const Pm = require(path.join(SRC, 'pm228.js'));
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.lastFetchAt, null);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.lastGoodDataAt, null);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.lastApiError, null);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.refreshRetryAt, null);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.refreshRetryAttempt, 0);
});

test('П23FR232 поведение: смена владельца гасит seeded-метки, свежесть не врёт', () => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  const Fresh = require(path.join(SRC, 'freshness230.js'));
  const now = Date.now();
  const seeded = () => ({
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    lastFetchAt: new Date(now - 60000).toISOString(),
    lastGoodDataAt: now - 60000,
    lastApiError: { messageRu: 'сеть', kind: 'network', retryable: true },
    refreshRetryAt: new Date(now + 240000).toISOString(),
    refreshRetryAttempt: 3,
  });
  // seeded-метка хороших данных при пустом аккаунте заявляет показанные данные
  const lie = Fresh.freshnessView({
    now,
    lastGoodDataAt: now - 60000,
    refreshIntervalMs: 300000,
  });
  assert.ok(JSON.stringify(lie).includes('показаны данные от'), 'seeded проба свежести');
  // тот же владелец метки не теряет
  const own = seeded();
  Pm.resetAccountScoped(own, 111, 'eu');
  assert.strictEqual(own.refreshRetryAttempt, 3);
  // смена владельца гасит все пять поименно
  const st = seeded();
  const res = Pm.resetAccountScoped(st, 222, 'eu');
  for (const f of ['lastFetchAt', 'lastGoodDataAt', 'lastApiError', 'refreshRetryAt']) {
    assert.ok(res.cleared.includes(f), 'смена владельца не чистит ' + f);
    assert.strictEqual(st[f], null, f);
  }
  assert.strictEqual(st.refreshRetryAttempt, 0);
  // после очистки свежесть показанных данных не заявляет
  const honest = Fresh.freshnessView({
    now,
    lastGoodDataAt: st.lastGoodDataAt,
    lastFetchAt: st.lastFetchAt,
    refreshIntervalMs: 300000,
  });
  assert.ok(!JSON.stringify(honest).includes('показаны данные от'), 'свежесть после очистки');
});

test('П23FR232 сайт: resetAccountState гасит пять меток каноном поименно', (t) => {
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const a = web.indexOf('ACCOUNT_SCOPED_FIELDS_WEB');
  const b = web.indexOf('function clearAccountScopedWeb', a + 1);
  assert.ok(a >= 0 && b > a, 'web канон не найден');
  const canon = web.slice(a, b);
  for (const x of [
    'lastApiError: null',
    'refreshRetryAt: null',
    'refreshRetryAttempt: 0',
    'lastGoodDataAt: null',
    'lastFetchAt: null',
  ]) {
    assert.ok(canon.includes(x), 'web канон без ' + x);
    assert.strictEqual(canon.replace(x, '').includes(x), false, 'web seeded ' + x);
  }
  const reset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  assert.ok(reset.includes('clearAccountScopedWeb()'), 'web reset применяет канон');
});
