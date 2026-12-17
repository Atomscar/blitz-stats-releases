// П8 А13 (п.152–156): OCR-попап, онбординг, бэкап раскладки, own-WN8.
// Свежий store с дефолтами — первой фазой (урок 2.2.6 №2).
const test = require('node:test');
const assert = require('node:assert');
const A13 = require('../section-a13.js');
const { createA13 } = require('../section-a13-main.js');
const SectionA4 = require('../section-a4.js');

function freshStore() {
  return {
    settings: { nickname: '', tourDone: false, ocrResultPopup: false, onboardingDone: false },
    account: null,
    topTanks: [],
    preliminaryBattles: [],
    expectedSamples: [],
  };
}

test('152: свежий store — захват экрана выключен по умолчанию', () => {
  const d = A13.captureDecision(
    { enabled: freshStore().settings.ocrResultPopup, gameRunning: true },
    Date.now(),
  );
  assert.strictEqual(d.capture, false);
  assert.match(d.reason, /выключено/);
});

test('152: детект экрана результатов — результат+цифры, иначе честно нет', () => {
  const good = A13.parseResultScreen(
    'Победа\nИС-7\nУрон 3200 Фраги 3 Опыт 1100 Кредиты 45000\nМедали: Воин',
    { knownTankNames: ['ИС-7', 'E 75'] },
  );
  assert.strictEqual(good.isResult, true);
  assert.strictEqual(good.win, true);
  assert.strictEqual(good.damage, 3200);
  assert.strictEqual(good.frags, 3);
  assert.strictEqual(good.xp, 1100);
  assert.strictEqual(good.credits, 45000);
  assert.strictEqual(good.tank, 'ИС-7');
  assert.deepStrictEqual(good.medals, ['Воин']);
  assert.strictEqual(good.preliminary, true);
  const chat = A13.parseResultScreen('победа будет за нами, урон поехали');
  assert.strictEqual(chat.isResult, false);
  const empty = A13.detectResultScreen('');
  assert.strictEqual(empty.isResult, false);
  assert.match(empty.reason, /не распознан/);
});

test('152: предварительная запись не мутирует официальную статистику', () => {
  const parsed = A13.parseResultScreen('Поражение Урон 900 Фраги 0 Опыт 300 Кредиты 8000');
  const entry = A13.buildPreliminaryEntry(parsed, '2026-12-12T07:00:00.000Z');
  assert.strictEqual(entry.preliminary, true);
  assert.strictEqual(entry.status, 'preliminary');
  assert.strictEqual(entry.source, 'ocr-preliminary');
  assert.strictEqual(A13.buildPreliminaryEntry({ isResult: false }), null);
});

test('152: сверка с API — API побеждает, расхождение помечено', () => {
  const entry = A13.buildPreliminaryEntry(
    A13.parseResultScreen('Победа Урон 3200 Фраги 3 Опыт 1100 Кредиты 45000'),
  );
  const ok = A13.reconcilePreliminary(entry, { win: true, damage: 3200, frags: 3, xp: 1100 });
  assert.strictEqual(ok.status, 'confirmed');
  assert.strictEqual(ok.final.preliminary, false);
  const bad = A13.reconcilePreliminary(entry, { win: true, damage: 3100, frags: 3, xp: 1100 });
  assert.strictEqual(bad.status, 'mismatch');
  assert.strictEqual(bad.final.damage, 3100); // итог — API, не OCR
  assert.strictEqual(bad.final.ocr.damage, 3200);
  // AO55: неподтверждённые API кредиты помечены в diffs (api: null).
  assert.deepStrictEqual(bad.diffs, [
    { field: 'damage', ocr: 3200, api: 3100 },
    { field: 'credits', ocr: 45000, api: null },
  ]);
});

test('152: сервис — попап сразу, дедуп, кулдаун, кадр удалён', async () => {
  const store = freshStore();
  store.settings.ocrResultPopup = true;
  store.topTanks = [{ tankId: 1, name: 'ИС-7', battles: 10 }];
  let toast = null;
  let unlinked = false;
  const svc = createA13({
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    isGameRunning: () => true,
    knownTankNames: () => ['ИС-7'],
    thumbnailSize: () => ({ width: 1920, height: 1080 }),
    tmpImagePath: () => '/tmp/a13-test.png',
    fs: {
      writeFileSync: () => {},
      unlinkSync: () => {
        unlinked = true;
      },
    },
    desktopCapturer: {
      getSources: async () => [
        {
          name: 'World of Tanks Blitz',
          thumbnail: {
            isEmpty: () => false,
            toBitmap: () => {
              const b = Buffer.alloc(1600 * 1000 * 4);
              for (let i = 0; i < b.length; i += 4) {
                const v = (i / 4) % 200;
                b[i] = v;
                b[i + 1] = 255 - v;
                b[i + 2] = v / 2;
                b[i + 3] = 255;
              }
              return b;
            },
            toPNG: () =>
              Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
                'base64',
              ),
          },
        }, // Ф31
      ],
    },
    ocrRecognizeText: async () => ({
      text: 'Победа ИС-7 Урон 3200 Фраги 3 Опыт 1100 Кредиты 45000 Медали Воин',
      confidence: 90, // П26DS-SZ04: контракт движка — уверенность задана
    }),
    showBattleToast: (data) => {
      toast = data;
    },
    log: () => {},
  });
  const t0 = Date.parse('2026-12-12T07:00:00.000Z'); // ПDJ2-230: не 1970
  const r1 = await svc.captureOnce(t0);
  assert.strictEqual(r1.ok, true, r1.reason);
  assert.strictEqual(toast.preliminary, true);
  assert.strictEqual(toast.damage, 3200);
  assert.strictEqual(store.preliminaryBattles.length, 1);
  assert.strictEqual(unlinked, true);
  const r2 = await svc.captureOnce(t0 + 5000); // кулдаун
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(store.preliminaryBattles.length, 1);
  const rec = svc.reconcileApiBattle({
    at: new Date(t0 + 60000).toISOString(),
    win: true,
    damage: 3200,
    frags: 3,
    xp: 1100,
    battles: 1,
  });
  assert.strictEqual(rec.status, 'confirmed');
  assert.strictEqual(store.preliminaryBattles[0].status, 'confirmed');
  svc.stop();
});

test('152: сервис — выключенный тоггл не снимает экран', async () => {
  const store = freshStore();
  let captured = false;
  const svc = createA13({
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    isGameRunning: () => true,
    desktopCapturer: {
      getSources: async () => {
        captured = true;
        return [];
      },
    },
    log: () => {},
  });
  const r = await svc.captureOnce();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(captured, false);
  svc.syncTimer();
  assert.strictEqual(svc.timerRunning(), false);
});

test('153: онбординг — свежий store 3 шага, пропуск честный, без демо', () => {
  const s = freshStore();
  assert.deepStrictEqual(A13.onboardingState(s.settings, s.account).step, 'nickname');
  s.settings.nickname = 'Player_1';
  assert.strictEqual(A13.onboardingState(s.settings, null).step, 'stats');
  // Аккаунт подтянулся во время онбординга (onboardingStarted) — шаг виджета.
  s.settings.onboardingStarted = true;
  assert.strictEqual(
    A13.onboardingState(s.settings, { account_id: 5, nickname: 'Player_1' }).step,
    'widget',
  );
  s.settings.onboardingDone = true;
  assert.strictEqual(A13.onboardingState(s.settings, null).show, false);
  const nick = A13.normalizeOnboardingNickname('  Player_1 ');
  assert.strictEqual(nick.ok, true);
  assert.strictEqual(nick.nickname, 'Player_1');
  assert.strictEqual(A13.normalizeOnboardingNickname('x').ok, false);
});

test('154: бэкап — раскладка виджета в экспорте, секретов нет, старый файл жив', () => {
  const store = {
    settings: { apiKey: 'SECRET-KEY', widgetRows: [{ id: 'winrate', on: true }] },
    widgetView: 'session',
    widgetPos: { x: 10, y: 20 },
    widgetPosByDisplay: { 1: { x: 1, y: 2 } },
  };
  const backup = SectionA4.buildSettingsBackup(store, '2.2.8');
  assert.strictEqual(JSON.stringify(backup).includes('SECRET-KEY'), false);
  assert.strictEqual(backup.widgetLayout.widgetView, 'session');
  assert.deepStrictEqual(backup.widgetLayout.widgetPos, { x: 10, y: 20 });
  const parsed = SectionA4.parseSettingsBackup(JSON.stringify(backup));
  const applied = SectionA4.applySettingsBackup({ settings: { apiKey: 'KEEP' } }, parsed);
  assert.strictEqual(applied.ok, true);
  assert.strictEqual(applied.store.settings.apiKey, 'KEEP');
  assert.strictEqual(applied.store.widgetView, 'session');
  assert.ok(applied.applied.includes('widgetLayout'));
  // Старый файл без widgetLayout и битый файл настройки не ломают.
  const old = SectionA4.parseSettingsBackup(
    JSON.stringify({
      kind: 'blitz-stats-settings-backup',
      version: 1,
      settings: { theme: 'emblem' },
    }),
  );
  assert.strictEqual(old.ok, true);
  assert.strictEqual(old.doc.widgetLayout, null);
  assert.strictEqual(SectionA4.parseSettingsBackup('{битый').ok, false);
});

test('155: WN8 на известных значениях — равные средние дают 1565', () => {
  const avg = { damage: 1500, frags: 1, spotted: 1, droppedCapture: 0.5, winrate: 0.55 };
  assert.strictEqual(Math.round(A13.wn8FromAverages(avg, avg)), 1565);
  // Двойной урон при прочих равных — строго выше; нет поля — null («—»).
  const dbl = A13.wn8FromAverages({ ...avg, damage: 3000 }, avg);
  assert.ok(dbl > 1565);
  assert.strictEqual(A13.wn8FromAverages({ damage: 1500 }, avg), null);
  assert.strictEqual(A13.wn8FromAverages(avg, { ...avg, spotted: 0 }), null);
});

test('155: своя таблица — мала выборка: приблизительный и WN8 «—»', () => {
  const one = A13.buildExpectedTable([
    {
      tankId: 1,
      accountId: 42,
      battles: 500,
      wins: 300,
      damage: 900000,
      frags: 500,
      spotted: 500,
      droppedCapture: 250,
    },
  ]);
  assert.strictEqual(one.totalPlayers, 1);
  assert.strictEqual(one.approximate, true);
  assert.strictEqual(one.usable, false);
  const r = A13.wn8ForTankOwn(
    {
      tankId: 1,
      battles: 500,
      wins: 300,
      damage: 900000,
      frags: 500,
      spotted: 500,
      droppedCapture: 250,
    },
    one,
  );
  assert.strictEqual(r.wn8, null); // WN8 по себе не показываем
  assert.match(r.reason, /выборка мала/);
});

test('155: своя таблица — достаточная выборка считает WN8, нет танка — «—»', () => {
  const samples = [];
  for (let i = 0; i < 40; i++)
    samples.push({
      tankId: 1,
      accountId: i,
      battles: 100,
      wins: 55,
      damage: 150000,
      frags: 100,
      spotted: 100,
      droppedCapture: 50,
    });
  const table = A13.buildExpectedTable(samples);
  assert.strictEqual(table.usable, true);
  assert.strictEqual(table.approximate, false);
  assert.strictEqual(table.tanks['1'].expected.damage, 1500);
  assert.strictEqual(table.tanks['1'].expected.winrate, 55);
  const r = A13.wn8ForTankOwn(
    {
      tankId: 1,
      battles: 100,
      wins: 55,
      damage: 150000,
      frags: 100,
      spotted: 100,
      droppedCapture: 50,
    },
    table,
  );
  assert.strictEqual(r.wn8, 1565);
  const missing = A13.wn8ForTankOwn(
    {
      tankId: 999,
      battles: 100,
      wins: 55,
      damage: 150000,
      frags: 100,
      spotted: 100,
      droppedCapture: 50,
    },
    table,
  );
  assert.strictEqual(missing.wn8, null);
  // Мало боёв на танк в выборке — expected нет.
  const small = A13.buildExpectedTable(samples.map((s) => ({ ...s, tankId: 2, battles: 2 })));
  assert.strictEqual(small.tanks['2'].expected, null);
});

// ---------- ПА13: находки глубокого анализа 12 Dec 08:06 CET ----------

test('ПА13 п.1: ветеран после обновления — без онбординга и тура', () => {
  // Старый профиль: аккаунт+ник есть, новых флагов нет (дефолт false).
  const v = A13.onboardingState(
    { nickname: 'Veteran_1', onboardingDone: false, tourDone: false },
    { account_id: 596244581, nickname: 'Veteran_1' },
  );
  assert.strictEqual(v.show, false);
  assert.strictEqual(v.veteran, true);
  // Данные без аккаунта (карьера/история) — тоже существующий профиль.
  const v2 = A13.onboardingState({ nickname: 'Veteran_1' }, null, {
    career: { regularBattles: 39071 },
  });
  assert.strictEqual(v2.show, false);
  // Свежий store с дефолтами — онбординг как в П8.
  const f = freshStore();
  assert.strictEqual(A13.onboardingState(f.settings, f.account).step, 'nickname');
});

test('ПА13 п.1: миграция ветерана в state() одноразовая, настройки целы', () => {
  const store = freshStore();
  store.settings.nickname = 'Veteran_1';
  store.settings.theme = 'emblem';
  store.account = { account_id: 5, nickname: 'Veteran_1' };
  let saves = 0;
  const svc = createA13({
    getStore: () => store,
    saveStore: () => saves++,
    broadcast: () => {},
    log: () => {},
  });
  assert.strictEqual(svc.state().onboarding.show, false);
  assert.strictEqual(store.settings.onboardingDone, true);
  assert.strictEqual(store.settings.theme, 'emblem');
  svc.state();
  assert.strictEqual(saves, 1); // второй раз миграция не срабатывает
});

function prelimStore(atIso, extra) {
  const store = freshStore();
  store.preliminaryBattles = [
    Object.assign(
      {
        at: atIso,
        status: 'preliminary',
        preliminary: true,
        win: true,
        damage: 2000,
        frags: 2,
        xp: 1000,
        credits: 50000,
        tank: 'IS-7',
        medals: [],
      },
      extra || {},
    ),
  ];
  return store;
}
function svcFor(store) {
  return createA13({
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    log: () => {},
  });
}

test('ПА13 п.2: старая запись expired, очередь не смещается', () => {
  const now = Date.now();
  const store = prelimStore(new Date(now - 7 * 24 * 3600 * 1000).toISOString());
  const r = svcFor(store).reconcileApiBattle({
    at: new Date(now).toISOString(),
    battles: 1,
    damage: 500,
    wins: 0,
    frags: 0,
    xp: 300,
    tank: '',
  });
  assert.strictEqual(r, null);
  assert.strictEqual(store.preliminaryBattles[0].status, 'expired');
  // Следующий свежий бой сверяется со своей записью, а не со старой.
  store.preliminaryBattles.push({
    at: new Date(now).toISOString(),
    status: 'preliminary',
    preliminary: true,
    win: false,
    damage: 500,
    frags: 0,
    xp: 300,
    credits: null,
    tank: null,
    medals: [],
  });
  const r2 = svcFor(store).reconcileApiBattle({
    at: new Date(now + 60000).toISOString(),
    battles: 1,
    damage: 500,
    wins: 0,
    frags: 0,
    xp: 300,
    tank: '',
  });
  assert.strictEqual(r2.status, 'confirmed');
  assert.strictEqual(store.preliminaryBattles[1].status, 'confirmed');
});

test('ПА13 п.2: k>1 закрывает запись expired без ложного mismatch', () => {
  const now = Date.now();
  const store = prelimStore(new Date(now - 5 * 60000).toISOString());
  const r = svcFor(store).reconcileApiBattle({
    at: new Date(now).toISOString(),
    battles: 3,
    damage: 6000,
    wins: 2,
    frags: 6,
    xp: 3000,
    tank: '',
  });
  assert.strictEqual(r.status, 'expired');
  assert.deepStrictEqual(r.diffs, []);
  assert.strictEqual(store.preliminaryBattles[0].status, 'expired');
});

test('ПА13 п.2: пара по танку — чужой танк не сверяется', () => {
  const now = Date.now();
  const store = prelimStore(new Date(now - 60000).toISOString());
  const r = svcFor(store).reconcileApiBattle({
    at: new Date(now).toISOString(),
    battles: 1,
    damage: 2000,
    wins: 1,
    frags: 2,
    xp: 1000,
    tank: 'E 75',
  });
  assert.strictEqual(r, null);
  assert.strictEqual(store.preliminaryBattles[0].status, 'preliminary'); // ждёт свой бой до TTL
});

test('ПА13 п.3: win из wins, кредиты и танк в diffs', () => {
  const entry = { win: true, damage: 2000, frags: 2, xp: 1000, credits: 50000, tank: 'IS-7' };
  const r = A13.reconcilePreliminary(entry, {
    battles: 1,
    wins: 0,
    damage: 2000,
    frags: 2,
    xp: 1000,
    credits: 40000,
    tank: 'E 75',
  });
  const fields = r.diffs.map((d) => d.field).sort();
  assert.deepStrictEqual(fields, ['credits', 'tank', 'win']);
  assert.strictEqual(r.status, 'mismatch');
  // k>1: победа из агрегата не выводится.
  assert.strictEqual(A13.apiWin({ battles: 3, wins: 2 }), null);
  assert.strictEqual(A13.apiWin({ battles: 1, wins: 1 }), true);
  assert.strictEqual(A13.apiWin({ win: false, battles: 1, wins: 1 }), false);
});

test('ПА13 п.4: spotted — знаменатель только бои с полем, покрытие ≥80%', () => {
  // Покрытие 90%: 900 боёв с полем (1,0/бой) + 100 без поля → 1,0, не 0,9.
  // Минимум 5 игроков: 900 боёв с полем — пятью сэмплами по 180.
  const okRows = [0, 1, 2, 3, 4].map((i) => ({
    tankId: 1,
    accountId: 1001 + i,
    battles: 180,
    wins: 90,
    damage: 180000,
    frags: 180,
    spotted: 180,
    droppedCapture: 90,
  }));
  okRows.push({ tankId: 1, accountId: 1006, battles: 100, wins: 50, damage: 100000, frags: 100 });
  const ok = A13.buildExpectedTable(okRows);
  assert.strictEqual(ok.tanks['1'].expected.spotted, 1);
  assert.strictEqual(ok.tanks['1'].expected.droppedCapture, 0.5);
  // Покрытие 10% — expected не публикуется («—»), а не 0,1.
  const badRows = [
    {
      tankId: 1,
      accountId: 1001,
      battles: 100,
      wins: 50,
      damage: 100000,
      frags: 100,
      spotted: 100,
      droppedCapture: 50,
    },
  ];
  for (let i = 0; i < 5; i++)
    badRows.push({
      tankId: 1,
      accountId: 1002 + i,
      battles: 180,
      wins: 90,
      damage: 180000,
      frags: 180,
    });
  const bad = A13.buildExpectedTable(badRows);
  assert.strictEqual(bad.tanks['1'].expected, null);
  assert.match(bad.tanks['1'].reason, /не по всем боям/);
});

test('ПА13 п.5: дедуп сэмплов по (accountId,tankId), max бои побеждает', () => {
  const dup = [];
  for (let p = 0; p < 5; p++)
    for (let i = 0; i < 3; i++)
      dup.push({
        tankId: 2,
        accountId: 2000 + p,
        battles: 10,
        wins: 5,
        damage: 10000,
        frags: 10,
        spotted: 10,
        droppedCapture: 5,
      });
  const table = A13.buildExpectedTable(dup);
  assert.strictEqual(table.tanks['2'].battles, 50);
  assert.strictEqual(table.tanks['2'].expected, null);
  // Более свежий агрегат того же игрока заменяет старый, не суммируется.
  const dd = A13.dedupeSamples([
    { tankId: 1, accountId: 1001, battles: 100 },
    { tankId: 1, accountId: 1001, battles: 150 },
    { tankId: 1, accountId: 1002, battles: 100 },
  ]);
  assert.strictEqual(dd.length, 2);
  assert.strictEqual(dd.find((s) => s.accountId === 1001).battles, 150);
});

test('ПА13 п.6: parseMedals не двоит, «Медаль» не медаль', () => {
  assert.deepStrictEqual(A13.parseMedals('Медали: Танкист-снайпер'), ['Танкист-снайпер']);
  assert.deepStrictEqual(A13.parseMedals('Снайпер и Воин'), ['Снайпер', 'Воин']);
  assert.deepStrictEqual(A13.parseMedals('медаль за бой получена'), []);
});

test('ПА13 п.6: источник захвата по display_id, чужой экран не снимаем', () => {
  const mk = (id) => ({ display_id: id, thumbnail: { isEmpty: () => false } });
  const sources = [mk('1'), mk('2')];
  assert.strictEqual(A13.pickCaptureSource(sources, '2').display_id, '2');
  assert.strictEqual(A13.pickCaptureSource(sources, '9'), null);
  assert.strictEqual(A13.pickCaptureSource(sources, null), null);
  assert.strictEqual(A13.pickCaptureSource([mk('1')], null).display_id, '1');
  assert.strictEqual(
    A13.frameSignature(Buffer.from([1, 2, 3])),
    A13.frameSignature(Buffer.from([1, 2, 3])),
  );
  assert.notStrictEqual(
    A13.frameSignature(Buffer.from([1, 2, 3])),
    A13.frameSignature(Buffer.from([1, 2, 4])),
  );
});

test('ПА13 п.6: неизменный кадр пропускает OCR, tmp после краша чистится', async () => {
  const store = freshStore();
  store.settings.ocrResultPopup = true;
  let ocrCalls = 0;
  const removed = [];
  const svc = createA13({
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    isGameRunning: () => true,
    knownTankNames: () => [],
    thumbnailSize: () => ({ width: 1600, height: 1000 }),
    gameDisplayId: () => '2',
    tmpDir: () => '/tmp/a13user',
    tmpImagePath: () => '/tmp/a13user/ocr-result-screen-1-abc.png',
    fs: {
      writeFileSync: () => {},
      unlinkSync: (p) => removed.push(p),
      readdirSync: () => ['ocr-result-screen.png', 'ocr-result-screen-9-x.png', 'store.json'],
    },
    desktopCapturer: {
      getSources: async () => [
        {
          display_id: '1',
          thumbnail: {
            isEmpty: () => false,
            toPNG: () => Buffer.from('a'),
            toBitmap: () => Buffer.from([9]),
          },
        },
        {
          display_id: '2',
          thumbnail: {
            isEmpty: () => false,
            toPNG: () => Buffer.from('b'),
            toBitmap: () => Buffer.from([1, 2, 3]),
          },
        },
      ],
    },
    ocrRecognizeText: async () => {
      ocrCalls++;
      return { text: 'ангар, боя нет' };
    },
    log: () => {},
  });
  // Cleanup при старте: оба временных скриншота удалены, store.json цел.
  assert.ok(removed.includes('/tmp/a13user/ocr-result-screen.png'));
  assert.ok(removed.includes('/tmp/a13user/ocr-result-screen-9-x.png'));
  assert.ok(!removed.some((p) => p.includes('store.json')));
  const r1 = await svc.captureOnce(2000000);
  assert.strictEqual(r1.reason, 'not-result');
  assert.strictEqual(ocrCalls, 1);
  const r2 = await svc.captureOnce(2005000);
  assert.strictEqual(r2.reason, 'unchanged-frame');
  assert.strictEqual(ocrCalls, 1); // второй раз OCR не гонялся
  svc.stop();
});

test('ПРЕЗ-230 AO41: T-34 не совпадает внутри T-34-85', () => {
  assert.strictEqual(A13.parseTankName('играл на T-34-85', ['T-34']), null);
  assert.strictEqual(A13.parseTankName('играл на T-34', ['T-34']), 'T-34');
  assert.strictEqual(A13.parseTankName('играл на T-34-85', ['T-34', 'T-34-85']), 'T-34-85');
});
