// Тесты пакета П4 (раздел А4, п.53–87). Свежий store с дефолтами —
// первая фаза: тур показывается, бета выкл, секретов в бэкапе нет.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const A4 = require('../section-a4.js');
const SectionA = require('../section-a.js');

test('п.63/64 свежий store: тур виден, бета выкл на stable', () => {
  assert.equal(A4.tourShouldShow({}), true);
  assert.equal(A4.tourShouldShow({ tourDone: true }), false);
  assert.equal(A4.effectiveBetaChannel({}, '2.2.7'), false);
  assert.equal(A4.effectiveBetaChannel({ betaChannel: false }, '2.2.8-beta.1', true), true);
  assert.equal(A4.effectiveBetaChannel({ betaChannelChoice: 'stable' }, '2.2.8-beta.1'), false);
  assert.equal(A4.effectiveBetaChannel({ betaChannelChoice: 'beta' }, '2.2.7', true), true);
  assert.equal(A4.betaChannelFileName(true, 'win32', 'x64'), 'beta.yml');
  assert.equal(A4.betaChannelFileName(false, 'linux', 'arm64'), 'latest-linux-arm64.yml');
});

test('п.53 схемы WG: фикстуры валидны, дрейф ловится', () => {
  for (const kind of ['accountInfo', 'accountList', 'tanksStats', 'encyclopediaVehicles']) {
    assert.equal(A4.validateWgResponse(kind, A4.WG_FIXTURES[kind]).ok, true, kind);
  }
  assert.equal(A4.validateWgResponse('accountInfo', A4.WG_FIXTURES.wgError).wgError, true);
  const bad = JSON.parse(JSON.stringify(A4.WG_FIXTURES.accountInfo));
  bad.data[100000001].statistics.all.wins = 99999;
  assert.equal(A4.validateWgResponse('accountInfo', bad).ok, false);
  const mom = JSON.parse(JSON.stringify(A4.WG_FIXTURES.tanksStats));
  mom.data[100000001][0].mark_of_mastery = 9;
  assert.equal(A4.validateWgResponse('tanksStats', mom).ok, false);
  const missing = JSON.parse(JSON.stringify(A4.WG_FIXTURES.accountInfo));
  delete missing.data[100000001].statistics.all.battles;
  assert.equal(A4.validateWgResponse('accountInfo', missing).ok, false);
});

test('п.54/87 хаос-матрица и chaosFetch', async () => {
  assert.deepEqual(
    A4.CHAOS_SCENARIOS.map((s) => s.id),
    ['timeout', 'http-429', 'http-500', 'bad-json', 'offline', 'slow-drip', 'wg-error'],
  );
  const ok = async () => ({ status: 200, body: '{}' });
  assert.equal((await A4.chaosFetch(ok, 'http-500')('x')).status, 500);
  assert.equal((await A4.chaosFetch(ok, 'http-429')('x')).headers['retry-after'], '5');
  await assert.rejects(A4.chaosFetch(ok, 'offline')('x'), /socket hang up/);
  const bad = await A4.chaosFetch(ok, 'bad-json')('x');
  assert.throws(() => JSON.parse(bad.body));
});

test('п.55 IPC-контракт: каждый handle в реестре, каждый invoke существует', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const p6main = fs.readFileSync(path.join(root, 'section-p6-main.js'), 'utf8'); // П6: handle в модуле проводки
  const w230 = fs.readFileSync(path.join(root, 'wiring230.js'), 'utf8'); // 2.3.0: карточки PNG в wiring
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const handles = [
    ...(main + p6main + w230).matchAll(/ipcMain\.(?:handle|on)\(\s*'([^']+)'/g),
    // ПCG7-230: карточки регистрируются через registerChannel (повторяемая регистрация).
    ...w230.matchAll(/registerChannel\(\s*'([^']+)'/g),
  ].map((m) => m[1]);
  const invokes = [...preload.matchAll(/invokeWithTimeout\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(handles.length >= 110, 'каналов: ' + handles.length);
  const pushChannels = [...preload.matchAll(/onEvent\(\s*'([^']+)'/g)].map((m) => m[1]);
  const registry = A4.buildIpcRegistry(handles, pushChannels);
  const flat = Object.values(registry).flat();
  for (const h of new Set(handles)) assert.ok(flat.includes(h), 'нет в реестре: ' + h);
  for (const inv of new Set(invokes)) assert.ok(handles.includes(inv), 'invoke без handle: ' + inv);
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'ipc-registry.json'), 'utf8'));
  assert.deepEqual(saved, registry);
});

test('п.57 чейнджлог — один источник, синхронизация с версией', () => {
  const root = path.join(__dirname, '..');
  const changelog = JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(A4.changelogCheck(changelog, pkg.version).ok, true);
  assert.equal(A4.changelogCheck([{ version: '1.0.0', items: [] }], '2.0.0').ok, false);
});

test('п.58 lockfile: чужие хосты и http ловятся', () => {
  const good = {
    packages: {
      '': {},
      'node_modules/x': {
        resolved: 'https://registry.npmjs.org/x/-/x.tgz',
        integrity: 'sha512-' + 'A'.repeat(86) + '==',
      },
    },
  };
  assert.equal(A4.lockfileCheck(good).ok, true);
  const bad = { packages: { 'node_modules/y': { resolved: 'http://evil.example/y.tgz' } } };
  const r = A4.lockfileCheck(bad);
  assert.equal(r.ok, false);
  assert.ok(r.problems.length >= 2);
  const root = path.join(__dirname, '..');
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const real = A4.lockfileCheck(lock);
  assert.equal(real.ok, true, real.problems.slice(0, 5).join('; '));
});

test('п.62 карточка аккаунта: свои цифры, пустая честно, XSS экранируется', () => {
  const d = A4.accountCardData({
    nickname: '<script>x</script>',
    career: {
      regularBattles: 1000,
      wins: 600,
      winrate: 60,
      avgDamage: 1800,
      hitRate: 83,
      survival: 45,
    },
    session: { battles: 5, winrate: 60, avgDamage: 2000 },
  });
  assert.equal(d.empty, false);
  const svg = A4.renderAccountCardSvg(d);
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('60,00%')); // Ф31
  assert.equal(A4.accountCardData({}).empty, true);
  // ПРЕЗ-230 (H17 vs AT10): regular=0 при total>0 — «Боёв» показывает
  // total (не ложный 0), регулярные метрики честно «—» без смешения
  // знаменателей; regular>0 — regular как знаменатель WR рядом.
  const ratedOnly = A4.accountCardData({
    nickname: 'N',
    career: { regularBattles: 0, totalBattles: 150, winrate: 61.95, avgDamage: 1800 },
  });
  assert.equal(ratedOnly.rows[0].value, '150');
  assert.equal(ratedOnly.rows[1].value, '—');
  assert.equal(ratedOnly.empty, false);
  const mixed = A4.accountCardData({
    nickname: 'N',
    career: { regularBattles: 100, wins: 60, totalBattles: 150, winrate: 60, avgDamage: 1800 },
  });
  assert.equal(mixed.rows[0].value, '100');
  assert.equal(mixed.rows[1].value, '60,00%');
});

test('п.67 OCR-клиент: ответ, падение воркера, фолбэк', async () => {
  const { EventEmitter } = require('node:events');
  function fakeChild(behavior) {
    const c = new EventEmitter();
    c.postMessage = (msg) => {
      if (behavior === 'ok') c.emit('message', { id: msg.id, ok: true, result: { names: ['a'] } });
      if (behavior === 'exit') c.emit('exit', 1);
    };
    c.kill = () => {};
    return c;
  }
  const okClient = A4.createOcrClient({ fork: () => fakeChild('ok'), scriptPath: 'x' });
  assert.deepEqual(await okClient.recognize('i.png', []), { names: ['a'] });
  const fbClient = A4.createOcrClient({
    fork: () => fakeChild('exit'),
    scriptPath: 'x',
    fallback: async () => ({ names: ['fallback'] }),
  });
  assert.deepEqual(await fbClient.recognize('i.png', []), { names: ['fallback'] });
  const noFork = A4.createOcrClient({ fork: null, fallback: async () => ({ names: [] }) });
  assert.deepEqual(await noFork.recognize('i.png', []), { names: [] });
});

test('п.68 настройки: без секретов, битый файл не ломает, откат чистый', () => {
  const store = {
    settings: {
      theme: 'emblem',
      apiKey: 'SECRET1',
      aiKey: 'SECRET2',
      license: { key: 'SECRET3' },
      betaChannel: true,
    },
    session: { battles: 3 },
    sessionBattles: [{ tank: 'IS-7' }],
    goals: [{ id: 1 }],
    dailyGoals: { targetBattles: 10 },
    watchlist: [{ account_id: 1 }],
  };
  const backup = A4.buildSettingsBackup(store, '2.2.8');
  const text = JSON.stringify(backup);
  assert.ok(!text.includes('SECRET'), 'секрет утёк в бэкап');
  const parsed = A4.parseSettingsBackup(text);
  assert.equal(parsed.ok, true);
  const applied = A4.applySettingsBackup(
    { settings: { theme: 'dark', apiKey: 'CURRENT' }, session: null },
    parsed,
  );
  assert.equal(applied.ok, true);
  assert.equal(applied.store.settings.theme, 'emblem');
  assert.equal(applied.store.settings.apiKey, 'CURRENT', 'текущий ключ не затирается');
  assert.equal(A4.parseSettingsBackup('{битый').ok, false);
  assert.equal(A4.parseSettingsBackup('{"kind":"other"}').ok, false);
  assert.equal(A4.applySettingsBackup(store, { ok: false }).ok, false);
});

test('п.72 бенчмарк: медиана и вердикт', () => {
  assert.equal(A4.median([3, 1, 2]), 2);
  assert.equal(A4.median([1, 2, 3, 4]), 2.5);
  assert.equal(A4.benchVerdict([100, 110, 90], 120).ok, true);
  assert.equal(A4.benchVerdict([200, 210, 190], 120).ok, false);
});

test('п.73/75 обратная связь, голосование, справка', () => {
  assert.equal(A4.validateFeedback({ kind: 'bug', text: 'виджет мигает' }).ok, true);
  assert.equal(A4.validateFeedback({ kind: 'bug', text: '' }).ok, false);
  assert.equal(A4.validateFeedback({ kind: 'vote', vote: 'widget' }).ok, true);
  assert.equal(A4.validateFeedback({ kind: 'vote', vote: 'nope' }).ok, false);
  assert.ok(A4.searchHelp('виджет').length >= 1);
  assert.equal(A4.searchHelp('').length, A4.HELP_ARTICLES.length);
  for (const a of A4.HELP_ARTICLES) assert.ok(!/https?:\/\//.test(a.text), a.id);
});

test('п.80 deep-link: белый список и валидация', () => {
  assert.deepEqual(A4.parseDeepLink('blitz-stats://tab/session'), {
    action: 'tab',
    tab: 'session',
  });
  assert.deepEqual(A4.parseDeepLink('blitz-stats://tank/12345'), { action: 'tank', tankId: 12345 });
  assert.deepEqual(A4.parseDeepLink('blitz-stats://widget'), { action: 'widget' });
  assert.equal(A4.parseDeepLink('blitz-stats://tab/../../etc'), null);
  assert.equal(A4.parseDeepLink('blitz-stats://tank/abc'), null);
  assert.equal(A4.parseDeepLink('https://example.com/tab/session'), null);
  assert.equal(A4.parseDeepLink('blitz-stats://run?cmd=calc'), null);
  assert.deepEqual(A4.deepLinkFromArgv(['app.exe', 'blitz-stats://tab/vehicles']), {
    action: 'tab',
    tab: 'vehicles',
  });
});

test('п.81 сезонные квесты поверх своих цифр', () => {
  const winter = A4.seasonalQuests(
    { sessionBattles: 30, sessionWins: 10 },
    new Date('2026-12-12T12:00:00'),
  );
  assert.equal(winter.season.id, 'winter');
  assert.equal(winter.quests[0].done, true);
  assert.equal(winter.quests[1].done, false);
  assert.equal(A4.seasonOf(new Date('2026-07-01T12:00:00')).id, 'summer');
});

test('п.82 i18n-линт словарей П1 + псевдо-локализация 340px', () => {
  const r = A4.i18nLint(SectionA.I18N, 'ru');
  assert.equal(r.ok, true, r.problems.join('; '));
  assert.equal(A4.i18nLint({ ru: { a: 'А' }, en: {} }, 'ru').ok, false);
  const rows = A4.pseudoOverflow(['Статистика', 'Очень длинная подпись виджета сессии'], 340, 7);
  assert.equal(rows[0].overflow, false);
  assert.ok(rows[1].pseudo.length > rows[1].text.length);
});

test('п.71 мок WG API: фикстуры по HTTP + хаос-режимы', async () => {
  const { createWgMock } = require('./wg-mock.cjs');
  const mock = createWgMock();
  const base = await mock.listen();
  try {
    const info = await (await fetch(base + '/wotb/account/info/?account_id=100000001')).json();
    assert.equal(A4.validateWgResponse('accountInfo', info).ok, true);
    const tanks = await (await fetch(base + '/wotb/tanks/stats/?account_id=100000001')).json();
    assert.equal(A4.validateWgResponse('tanksStats', tanks).ok, true);
    mock.setChaos('http-500');
    assert.equal((await fetch(base + '/wotb/account/info/')).status, 500);
    mock.setChaos('bad-json');
    const badText = await (await fetch(base + '/wotb/account/info/')).text();
    assert.throws(() => JSON.parse(badText));
    mock.setChaos(null);
    assert.equal((await fetch(base + '/wotb/unknown/')).status, 404);
  } finally {
    await mock.close();
  }
});

test('п.69 уведомления: click зарегистрирован и фокусирует нужную вкладку', () => {
  const { EventEmitter } = require('node:events');
  class FakeNotification extends EventEmitter {
    static isSupported() {
      return true;
    }
    constructor(opts) {
      super();
      this.opts = opts;
      FakeNotification.last = this;
    }
    show() {
      this.shown = true;
    }
  }
  const clicks = [];
  const notify = A4.createNotifier({
    Notification: FakeNotification,
    onClick: (tab) => clicks.push(tab),
  });
  const n = notify({ title: 't', body: 'b' }, 'session');
  assert.equal(n.shown, true);
  n.emit('click');
  assert.deepEqual(clicks, ['session']);
  // Все 4 OS-уведомления main.js идут через osNotify, прямых new нет.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.equal((main.match(/new Notification\(/g) || []).length, 0);
  assert.ok((main.match(/osNotify\(/g) || []).length >= 5); // определение + 4 вызова
});

test('свежий профиль: онбординг/тур не блокируют интерфейс модалкой', () => {
  const A13 = require('../section-a13.js');
  // Свежий store с дефолтами: онбординг предлагается.
  assert.equal(A13.onboardingState({}, null).show, true);
  const ui =
    fs.readFileSync(path.join(__dirname, '..', 'renderer', 'section-a4-ui.js'), 'utf8') +
    fs.readFileSync(path.join(__dirname, '..', 'renderer', 'section-a4-screens.js'), 'utf8');
  // Автопоказ при старте — только необязательная плашка снизу,
  // настройки и вкладки кликабельны сразу; модалка — по клику.
  const auto = ui.slice(ui.indexOf('// Тур — один раз'));
  assert.ok(auto.includes('showInvite('), 'автопоказ должен быть плашкой');
  assert.ok(!auto.includes('if (s?.account) showTour();'), 'тур не открывается сам модалкой');
  assert.ok(ui.includes("bar.id = 'a4Invite'"));
  assert.ok(ui.includes('bottom:72px'), 'плашка не перекрывает весь экран и нижние контролы');
  assert.ok(ui.includes('pointer-events:none'), 'плашка не блокирует клики по интерфейсу');
  // Закрытие модалки любым способом завершает онбординг/тур навсегда.
  assert.ok(
    ui.includes("modal('Добро пожаловать в Blitz Stats', markOnboardingDone, { hideClose: true })"),
  );
  assert.ok(ui.includes("modal('Знакомство с Blitz Stats', markTourDone, { hideClose: true })"));
  assert.ok(ui.includes('if (cb && !silent) cb();'));
});

test('П23ID234 идентичность настроек сверена с аккаунтом файла: экспорт, свежий и свой импорт', () => {
  const store = {
    account: { account_id: 222, nickname: 'Second', region: 'eu' },
    settings: { nickname: 'First', region: 'asia', searchRegion: 'na', theme: 'classic' },
  };
  const backup = A4.buildSettingsBackup(store, '2.3.4');
  assert.equal(backup.settings.nickname, 'Second', 'экспорт: ник приведён к аккаунту');
  assert.equal(backup.settings.region, 'eu', 'экспорт: регион приведён к аккаунту');
  assert.equal(backup.settings.searchRegion, 'eu', 'экспорт: регион поиска приведён');
  assert.ok(
    (backup.exportWarnings || []).some((w) => w.includes('идентичность')),
    'экспорт: приведение названо предупреждением',
  );
  // Битый файл: чужая идентичность внутри настроек при аккаунте файла.
  const bad = JSON.parse(JSON.stringify(backup));
  bad.settings.nickname = 'First';
  bad.settings.region = 'asia';
  bad.settings.searchRegion = 'na';
  const fresh = A4.applySettingsBackup(
    { settings: {} },
    A4.parseSettingsBackup(JSON.stringify(bad)),
  );
  assert.equal(fresh.ok, true);
  assert.equal(fresh.store.account.nickname, 'Second');
  assert.equal(fresh.store.settings.nickname, 'Second', 'свежий импорт: чужой ник не лёг');
  assert.equal(fresh.store.settings.region, 'eu', 'свежий импорт: чужой регион не лёг');
  assert.ok(
    fresh.skipped.some(
      (x) => x.field === 'nickname' && x.reason.includes('не совпадает с аккаунтом файла'),
    ),
    'свежий импорт: пропуск назван честно поименно',
  );
  const own = A4.applySettingsBackup(
    {
      account: { account_id: 222, nickname: 'Second', region: 'eu' },
      settings: { nickname: 'Second', region: 'eu' },
    },
    A4.parseSettingsBackup(JSON.stringify(bad)),
  );
  assert.equal(own.store.settings.nickname, 'Second', 'свой импорт: чужой ник не лёг');
  assert.equal(own.store.settings.region, 'eu', 'свой импорт: чужой регион не лёг');
  assert.ok(
    !own.skipped.some((x) => x.reason.includes('чужого аккаунта')),
    'свой импорт: причина не врёт про чужой файл',
  );
});
