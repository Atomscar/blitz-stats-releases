'use strict';
/* QC 23 Dec 2026 12:19 CET: история боёв (120 дней) и архив сессий
 * сбрасывались при смене аккаунта, но в архив аккаунта не писались —
 * возврат первого аккаунта молча и безвозвратно терял их, вместе с
 * отметками празднований, рекордами боя, лентой реплеев и журналом
 * экономики OCR. Ремонт: невосстановимые разделы истории
 * архивируются и возвращаются по паре «идентификатор и регион» в
 * отдельной карте historySectionsByAccount; полный проход канона
 * сброса поименно — каждый раздел либо архивируется, либо назван
 * производным с источником пересборки, либо намеренным сбросом.
 * Изоляция не нарушается, явная очистка гасит карту целиком. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const HISTORY = [
  'battleHistory',
  'sessionArchive',
  'celebrated',
  'maxBattleDamage',
  'maxBattleFrags',
  'maxBattleXp',
  'replayFeed',
  'replayArchive',
  'replayQuarantine',
  'replayStreamSources',
  'ocrEconomy',
  'expectedSamples',
  'masteryByTank',
  'replayMasteryByTank',
  'replayMasteryMeta',
  'lastBattle',
];

const history = (tag, id) => ({
  battleHistory: [
    { at: '2026-12-22T10:00:00Z', accountId: id, region: 'eu', result: 'win', damage: 2000 },
    // Чужая запись внутри своего раздела под чужим владельцем не архивируется.
    { at: '2026-12-22T11:00:00Z', accountId: 999, region: 'eu', result: 'loss', damage: 1 },
  ],
  sessionArchive: [{ accountId: id, region: 'eu', battles: 10, wins: 6, tag }],
  celebrated: { ['tank-' + tag]: 1 },
  maxBattleDamage: tag === 'a' ? 5000 : 3000,
  maxBattleFrags: tag === 'a' ? 5 : 3,
  maxBattleXp: tag === 'a' ? 1500 : 900,
  replayFeed: [{ accountId: id, region: 'eu', arenaId: tag === 'a' ? 42 : 43 }],
  replayArchive: [{ accountId: id, region: 'eu', arenaId: tag === 'a' ? 52 : 53 }],
  replayQuarantine: [{ accountId: id, name: 'broken-' + tag, hash: 'h' + tag }],
  replayStreamSources: { ['hash-' + tag]: { path: 'replays/' + tag, name: tag } },
  ocrEconomy: [{ accountId: id, region: 'eu', credits: tag === 'a' ? 100 : 50 }],
  expectedSamples: [{ tankId: 1, battles: tag === 'a' ? 100 : 50, wins: 55 }],
  masteryByTank: { 100: { m: tag === 'a' ? 4 : 3, at: '2026-12-22T00:00:00Z' } },
  replayMasteryByTank: { 100: tag === 'a' ? 4 : 3 },
  replayMasteryMeta: { accountId: id, region: 'eu', at: '2026-12-22T00:00:00Z' },
  lastBattle: { id: tag, at: '2026-12-22T10:00:00Z', battles: 1, damage: 2000, win: true },
});
const expected = (tag, id) => {
  const h = history(tag, id);
  h.battleHistory = h.battleHistory.slice(0, 1); // чужая запись отфильтрована
  return h;
};
const empty = {
  battleHistory: [],
  sessionArchive: [],
  celebrated: {},
  maxBattleDamage: 0,
  maxBattleFrags: 0,
  maxBattleXp: 0,
  replayFeed: [],
  replayArchive: [],
  replayQuarantine: [],
  replayStreamSources: {},
  ocrEconomy: [],
  expectedSamples: [],
  masteryByTank: {},
  replayMasteryByTank: {},
  replayMasteryMeta: null,
  lastBattle: null,
};
const pick = (s) => Object.fromEntries(HISTORY.map((f) => [f, s[f]]));

function roundtrip(ps, pm, label) {
  assert.deepEqual(ps.HISTORY_SECTIONS232, HISTORY, label + ': список разделов истории');
  const store = {
    account: { account_id: 111, region: 'eu', nickname: 'A' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    snapshots: [{ date: '2026-12-22', accountId: 111, region: 'eu', battles: 100, wins: 60 }],
    goals: [{ id: 'g1', title: 'Цель A' }],
    ...history('a', 111),
  };
  // Смена 111/eu -> 222/eu: прежнее в архив, у второго пусто (изоляция).
  assert.equal(ps.archiveAccount(store, 111, 'eu'), true, label + ': архив первого');
  pm.resetAccountScoped(store, 222, 'eu');
  store.account = { account_id: 222, region: 'eu', nickname: 'B' };
  ps.restoreAccount(store, 222, 'eu');
  assert.deepEqual(pick(store), empty, label + ': второй получил чужую историю');
  Object.assign(store, history('b', 222));
  // Возврат 222 -> 111: история первого вернулась целиком поименно.
  assert.equal(ps.archiveAccount(store, 222, 'eu'), true, label + ': архив второго');
  pm.resetAccountScoped(store, 111, 'eu');
  store.account = { account_id: 111, region: 'eu', nickname: 'A' };
  assert.equal(ps.restoreAccount(store, 111, 'eu'), true, label + ': возврат первого');
  assert.deepEqual(pick(store), expected('a', 111), label + ': история первого не вернулась');
  // И второй раз туда-обратно: история второго тоже цела.
  assert.equal(ps.archiveAccount(store, 111, 'eu'), true, label + ': повторный архив первого');
  pm.resetAccountScoped(store, 222, 'eu');
  store.account = { account_id: 222, region: 'eu', nickname: 'B' };
  ps.restoreAccount(store, 222, 'eu');
  assert.deepEqual(pick(store), expected('b', 222), label + ': история второго не вернулась');
  // Тот же идентификатор, другой регион — чужая пара, пусто;
  // архив na европейскую запись не затирает.
  assert.equal(ps.archiveAccount(store, 222, 'eu'), true, label + ': архив eu второго');
  pm.resetAccountScoped(store, 222, 'na');
  store.account = { account_id: 222, region: 'na', nickname: 'B' };
  ps.restoreAccount(store, 222, 'na');
  assert.deepEqual(pick(store), empty, label + ': регион na получил историю eu');
  assert.equal(ps.archiveAccount(store, 222, 'na'), true, label + ': архив na');
  pm.resetAccountScoped(store, 222, 'eu');
  store.account = { account_id: 222, region: 'eu', nickname: 'B' };
  ps.restoreAccount(store, 222, 'eu');
  assert.deepEqual(pick(store), expected('b', 222), label + ': eu затёрт архивом na');
  // Неподтверждённый текущий владелец архив не перезаписывает.
  const foreign = {
    account: { account_id: 333, region: 'eu' },
    accountScopedOwnerId: 333,
    accountScopedOwnerRegion: 'eu',
    snapshots: [],
    snapshotsByAccount: store.snapshotsByAccount,
    userSectionsByAccount: store.userSectionsByAccount,
    historySectionsByAccount: store.historySectionsByAccount,
    ...history('b', 333),
  };
  ps.archiveAccount(foreign, 111, 'eu');
  const back = {
    snapshots: [],
    snapshotsByAccount: store.snapshotsByAccount,
    userSectionsByAccount: store.userSectionsByAccount,
    historySectionsByAccount: store.historySectionsByAccount,
    ...empty,
  };
  ps.restoreAccount(back, 111, 'eu');
  assert.deepEqual(pick(back), expected('a', 111), label + ': чужая история перезаписала архив');
  return store;
}

test('QC 12:19: история боёв и архив сессий переживают смену аккаунта туда-обратно', () => {
  roundtrip(
    require(path.join(SRC, 'ps228.js')),
    require(path.join(SRC, 'pm228.js')),
    'настольное дерево',
  );
  const mirror = test.mirrorRoot(ROOT);
  if (mirror && fs.existsSync(path.join(mirror, 'src', 'ps228.js')))
    roundtrip(
      require(path.join(mirror, 'src', 'ps228.js')),
      require(path.join(mirror, 'src', 'pm228.js')),
      'зеркало',
    );
});

test('QC 12:19: полный проход канона сброса поименно, без неклассифицированных', () => {
  const ps = require(path.join(SRC, 'ps228.js'));
  const pm = require(path.join(SRC, 'pm228.js'));
  const canon = Object.keys(pm.ACCOUNT_SCOPED_FIELDS);
  const fate = ps.ACCOUNT_SECTION_FATE232;
  assert.ok(fate && typeof fate === 'object', 'нет карты судьбы разделов');
  // Каждый раздел канона классифицирован ровно один раз, лишних нет.
  assert.deepEqual(
    Object.keys(fate).sort(),
    canon.slice().sort(),
    'судьба разделов не покрывает канон поименно',
  );
  for (const f of canon) {
    const [kind, reason] = fate[f] || [];
    assert.ok(
      ['history', 'archive', 'derived', 'intentional'].includes(kind),
      f + ': неизвестная судьба ' + kind,
    );
    assert.ok(typeof reason === 'string' && reason.length > 10, f + ': нет причины поименно');
  }
  // Разделы истории из карты совпадают со списком архива поименно.
  assert.deepEqual(
    canon.filter((f) => fate[f][0] === 'history').sort(),
    HISTORY.slice().sort(),
    'карта судьбы и список архива истории разошлись',
  );
  // seeded: новый раздел канона без судьбы краснит детектор поименно.
  const missing = [...canon, 'seededSection232'].filter((f) => !(f in fate));
  assert.deepEqual(missing, ['seededSection232'], 'seeded: раздел без судьбы не назван');
  // Комментарий-ложь прежнего ремонта убран: остальные разделы не
  // названы все производными.
  const psSrc = fs.readFileSync(path.join(SRC, 'ps228.js'), 'utf8');
  assert.ok(!psSrc.includes('остальные разделы канона — производные'), 'ложный комментарий жив');
});

test('QC 12:19: явная очистка и выход гасят карту истории, смена ключа архивирует', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const seg = (from, to) => {
    const a = main.indexOf(from);
    const b = main.indexOf(to, a + 1);
    assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
    return main.slice(a, b);
  };
  const needle = "setStoreField('historySectionsByAccount', {})";
  for (const [name, s] of [
    ['clear', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['logout', seg('async function wgLogout()', 'function wgAuthState()')],
  ]) {
    assert.ok(s.includes(needle), name + ': карта истории не гасится');
    assert.equal(s.replace(needle, '').includes(needle), false, name + ' seeded');
  }
  // Смена ключа архивирует прежнего владельца и карту сохраняет, как
  // снимки и пользовательские разделы: возврат того же аккаунта
  // вернёт историю; активные разделы при этом очищены.
  const key = seg('keyChanged = true;', 'if (typeof s.gpuSafeMode');
  assert.ok(key.includes('Ps228.archiveAccount(store'), 'key: прежний владелец не архивируется');
  assert.ok(!key.includes(needle), 'key: карта истории стёрта вместо архива');
  assert.ok(!key.includes("setStoreField('snapshotsByAccount', {})"), 'key: архив снимков стёрт');
  // Обычная смена аккаунта карту не стирает.
  const sel = seg('async function selectAccount', 'async function fetchAchSections');
  assert.ok(!sel.includes(needle), 'смена аккаунта карту истории не стирает');
  // Карта зарегистрирована: дефолт store, списки слияния/копии,
  // капы и защита от неизвестных полей.
  assert.ok(main.includes('historySectionsByAccount: {}'), 'дефолт store без карты истории');
  for (const l of main
    .split('\n')
    .filter((x) => x.includes('ACCOUNT_BOUND_SECTIONS =') || x.includes('const boundZDH =')))
    assert.ok(l.includes("'historySectionsByAccount'"), 'список слияния без карты истории');
  const store230 = fs.readFileSync(path.join(SRC, 'main-store230.js'), 'utf8');
  assert.ok(store230.includes('historySectionsByAccount:'), 'кап секции карты истории не назван');
  const core230 = fs.readFileSync(path.join(SRC, 'main-core230.js'), 'utf8');
  assert.ok(core230.includes("'historySectionsByAccount'"), 'защита карты истории не названа');
});

test('QC 12:19: сайт в паритете — архив и возврат на обоих путях, очистка гасит', () => {
  const webPath = path.join(ROOT, '..', 'blitz-stats-web', 'web-blitz.js');
  if (!fs.existsSync(webPath)) return;
  const web = fs.readFileSync(webPath, 'utf8');
  assert.match(web, /П23HS232/, 'сайт без канона разделов истории');
  for (const f of HISTORY) assert.ok(web.includes("'" + f + "'"), 'сайт без ' + f);
  assert.ok(
    (web.match(/archiveHistorySectionsWeb\(/g) || []).length >= 3,
    'сайт: архив истории не на обоих путях',
  );
  assert.ok(
    (web.match(/restoreHistorySectionsWeb\(/g) || []).length >= 3,
    'сайт: возврат истории не на обоих путях',
  );
  // Возврат стоит после перезаписей истории/рекордов в обоих путях
  // смены, иначе восстановленное затрут пустыми значениями.
  const archiveCalls = [...web.matchAll(/archiveHistorySectionsWeb\(store\.account\)/g)].map(
    (m) => m.index,
  );
  assert.equal(archiveCalls.length, 2, 'сайт: архив истории не на обоих путях смены');
  for (const at of archiveCalls) {
    const seg = web.slice(at, at + 9000);
    const restoreAt = seg.indexOf('restoreHistorySectionsWeb(acc)');
    assert.ok(restoreAt > 0, 'сайт: в пути смены нет возврата истории');
    assert.ok(
      seg.lastIndexOf('store.battleHistory = [];', restoreAt) >= 0,
      'сайт: возврат истории до перезаписи журнала в пути смены',
    );
    assert.ok(
      seg.indexOf('store.battleHistory = [];', restoreAt) === -1,
      'сайт: журнал перезаписывают после возврата истории',
    );
  }
  const reset = web.slice(
    web.indexOf('function resetAccountState()'),
    web.indexOf('// ---------- Публичный интерфейс'),
  );
  assert.ok(
    reset.includes('store.historySectionsByAccount = {}'),
    'сайт: очистка не гасит историю',
  );
  assert.equal(
    reset.replace('store.historySectionsByAccount = {}', '').includes('historySectionsByAccount'),
    false,
    'сайт seeded очистка',
  );
  const backup = fs.readFileSync(
    path.join(ROOT, '..', 'blitz-stats-web', 'blitz-store-backup.js'),
    'utf8',
  );
  assert.ok(backup.includes("'historySectionsByAccount'"), 'сайт: слияние копии без карты истории');
});

test('QC 12:19: seeded — без карты истории возврат пуст поименно', () => {
  const ps = require(path.join(SRC, 'ps228.js'));
  const pm = require(path.join(SRC, 'pm228.js'));
  const store = roundtrip(ps, pm, 'seeded-база');
  // Подсаженная прежняя форма: карты истории нет, снимки и цели
  // возвращаются, история — нет (прежний дефект поименно).
  delete store.historySectionsByAccount;
  pm.resetAccountScoped(store, 999, 'eu');
  store.account = { account_id: 999, region: 'eu' };
  ps.restoreAccount(store, 111, 'eu');
  assert.deepEqual(pick(store), empty, 'seeded: без карты истории возврат пуст');
});
